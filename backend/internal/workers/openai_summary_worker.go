package workers

import (
	"context"
	"fmt"
	"log/slog"
	"regexp"
	"strings"
	"time"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	openai "github.com/sashabaranov/go-openai"
)

const (
	// Single-shot summary threshold. Transcripts at or below this length go
	// straight into the existing single-call summarization path. Larger ones
	// route through map-reduce so we never silently lose content from long
	// meetings (4+ hour calls are not unusual on this team).
	singleShotMaxChars = 25000

	// Map-reduce chunk parameters. Each chunk is sized so prompt + thinking +
	// section-summary output fits comfortably inside the LLM's max-model-len
	// (16K tokens on Qwen3.5-9B). 25K chars ≈ ~6.5K tokens of transcript.
	chunkTargetChars  = 25000
	chunkOverlapChars = 1000

	// Hard ceiling on transcript length we'll attempt to summarize. ~12 hours
	// of meeting at typical speaking rates. Anything longer gets truncated at
	// this cap to bound worst-case wall-clock and GPU usage.
	maxTotalChars = 1_000_000

	// Output token budgets per call. Reasoning + visible content share the
	// same budget when --reasoning-parser qwen3 is active, so these caps must
	// cover BOTH together. Reasoning is variable but typically 1500-3500
	// tokens for summary tasks; content is ~1000-2500 tokens. We've been
	// burned by 4000 → mid-sentence cutoff (a 24-min meeting summary ended
	// literally on the word "The"), so set generously.
	mapMaxTokens    = 3500 // chunk extraction: room for both reasoning + structured bullets
	reduceMaxTokens = 6000 // final summary: room for full reasoning + 4-5 fully-formed sections
)

var (
	reThinkTags = regexp.MustCompile(`(?is)<think>.*?</think>|<thinking>.*?</thinking>`)
	reThinkCode = regexp.MustCompile("(?is)```(?:thinking|reasoning)\\s*.*?```")
)

// generateSummaryOpenAI generates an AI summary for the video using OpenAI chat completions.
func (w *VideoWorker) generateSummaryOpenAI(ctx context.Context, videoID, teamID string) error {
	if strings.TrimSpace(w.openAIAPIKey) == "" {
		slog.Warn("OpenAI API key not configured, skipping summary generation", "video_id", videoID)
		return nil
	}

	transcriptText, err := w.loadTranscriptPlainText(ctx, teamID, videoID)
	if err != nil {
		slog.Warn("Skipping summary generation because transcript is unavailable", "video_id", videoID, "team_id", teamID, "error", err)
		if placeholderErr := w.persistSummaryPlaceholder(videoID, teamID, placeholderSummaryNoTranscript); placeholderErr != nil {
			return fmt.Errorf("failed to persist transcript-unavailable placeholder summary: %w", placeholderErr)
		}
		return nil
	}

	transcriptText = strings.TrimSpace(transcriptText)
	if transcriptText == "" {
		slog.Warn("Transcript empty, skipping summary generation", "video_id", videoID)
		if placeholderErr := w.persistSummaryPlaceholder(videoID, teamID, placeholderSummaryNoTranscript); placeholderErr != nil {
			return fmt.Errorf("failed to persist empty-transcript placeholder summary: %w", placeholderErr)
		}
		return nil
	}

	if transcriptLooksLikeNoAudioPlaceholder(transcriptText) {
		slog.Info("Detected no-audio transcript placeholder, persisting no-audio summary placeholder", "video_id", videoID, "team_id", teamID)
		if placeholderErr := w.persistSummaryPlaceholder(videoID, teamID, placeholderSummaryNoAudio); placeholderErr != nil {
			return fmt.Errorf("failed to persist no-audio placeholder summary: %w", placeholderErr)
		}
		return nil
	}

	// Cap absurdly long transcripts at 1M chars (≈12 hr) to bound worst-case
	// processing time. Anything inside that ceiling will be summarized fully
	// via map-reduce; only the existing single-call path uses the lower
	// singleShotMaxChars threshold.
	inputText := truncateText(transcriptText, maxTotalChars)

	uploaderDisplay := "the uploader"
	var video models.Video
	if err := w.db.Preload("UploadedBy").First(&video, "id = ? AND team_id = ?", videoID, teamID).Error; err != nil {
		slog.Warn("Failed to load video metadata for summary context", "video_id", videoID, "team_id", teamID, "error", err)
	} else {
		if video.UploadedBy != nil {
			if name := strings.TrimSpace(video.UploadedBy.Name); name != "" {
				uploaderDisplay = name
			}
		}
		if uploaderDisplay == "the uploader" && video.UploadedByID != nil {
			if id := strings.TrimSpace(*video.UploadedByID); id != "" {
				uploaderDisplay = id
			}
		}
	}

	// Fetch chat history if this video is from a call recording
	var chatHistoryBuilder strings.Builder
	var callRecording models.CallRecording

	if err := w.db.Where("video_id = ? AND team_id = ?", videoID, teamID).First(&callRecording).Error; err == nil {
		if callRecording.VideoID != nil {
			var comments []models.Comment
			if err := w.db.Where("video_id = ? AND comment_type = ?", *callRecording.VideoID, "chat").
				Preload("Author").
				Order("created_at asc").
				Find(&comments).Error; err == nil && len(comments) > 0 {
				chatHistoryBuilder.WriteString("\n\nDetailed Chat Log:\n")
				for _, comment := range comments {
					timestamp := comment.CreatedAt.Format("15:04")
					authorName := comment.Author.Name
					if authorName == "" {
						authorName = "Unknown"
					}
					chatHistoryBuilder.WriteString(fmt.Sprintf("[%s] %s: %s\n", timestamp, authorName, comment.Text))
				}
			}
		}
	}

	chatLog := chatHistoryBuilder.String()

	// Reuse the initialized OpenAI client to avoid creating new HTTP connection pools
	if w.openAIClient == nil {
		return fmt.Errorf("OpenAI client not initialized")
	}

	model := strings.TrimSpace(w.summaryModel)
	if model == "" {
		model = "gpt-4o-mini"
	}

	startTime := time.Now()
	useMapReduce := len(inputText) > singleShotMaxChars
	slog.Info("Calling OpenAI for summary",
		"video_id", videoID,
		"model", model,
		"transcript_chars", len(inputText),
		"chat_chars", len(chatLog),
		"map_reduce", useMapReduce,
	)

	var summary string
	if !useMapReduce {
		summary, err = w.summarizeSingleShot(ctx, model, inputText, chatLog, uploaderDisplay)
	} else {
		summary, err = w.summarizeMapReduce(ctx, videoID, model, inputText, chatLog, uploaderDisplay)
	}
	if err != nil {
		return err
	}

	elapsed := time.Since(startTime)
	slog.Info("Summary generated",
		"video_id", videoID,
		"provider", "openai",
		"elapsed_seconds", elapsed.Seconds(),
		"summary_length", len(summary),
		"map_reduce", useMapReduce,
	)

	provider := w.summaryProvider
	if provider == "" {
		provider = defaultSummaryProvider
	}

	now := time.Now()
	summaryCopy := summary
	providerCopy := provider

	// Update DB without updating updated_at
	query := `UPDATE videos SET summary = ?, summary_provider = ?, summary_generated_at = ? WHERE id = ? AND team_id = ?`
	if err := w.db.Exec(query, summaryCopy, providerCopy, now, videoID, teamID).Error; err != nil {
		return fmt.Errorf("failed to persist summary: %w", err)
	}

	return nil
}

func truncateText(input string, maxChars int) string {
	if len(input) <= maxChars {
		return input
	}
	// Attempt to cut at sentence boundary near limit
	truncated := input[:maxChars]
	if idx := strings.LastIndexAny(truncated, ".!?\n"); idx > maxChars-500 {
		return strings.TrimSpace(truncated[:idx+1])
	}
	return strings.TrimSpace(truncated)
}

func sanitizeSummaryOutput(raw string) string {
	summary := strings.TrimSpace(raw)
	if summary == "" {
		return ""
	}

	summary = reThinkTags.ReplaceAllString(summary, "")
	summary = reThinkCode.ReplaceAllString(summary, "")
	summary = strings.TrimSpace(summary)

	// If model leaked planning text before the real answer, keep only the first markdown section.
	if idx := strings.Index(summary, "## "); idx > 0 {
		prefix := strings.ToLower(strings.TrimSpace(summary[:idx]))
		if strings.Contains(prefix, "thinking process") || strings.Contains(prefix, "analysis") || strings.Contains(prefix, "drafting the summary") {
			summary = strings.TrimSpace(summary[idx:])
		}
	}

	return strings.TrimSpace(summary)
}

func looksLikeReasoningLeak(summary string) bool {
	lower := strings.ToLower(strings.TrimSpace(summary))
	if lower == "" {
		return true
	}
	if strings.Contains(lower, "<think>") || strings.Contains(lower, "</think>") {
		return true
	}
	if strings.Contains(lower, "thinking process:") && !strings.Contains(summary, "## ") {
		return true
	}
	if strings.Contains(lower, "analyze the request") && !strings.Contains(summary, "## ") {
		return true
	}
	return false
}

func isQwenModel(model string) bool {
	return strings.Contains(strings.ToLower(strings.TrimSpace(model)), "qwen")
}

// summarizeSingleShot is the fast path for transcripts that fit in one LLM call.
// Same prompt, same output format, same hybrid-thinking behavior as before — no
// regression for the common short-meeting case.
func (w *VideoWorker) summarizeSingleShot(ctx context.Context, model, transcript, chatLog, uploaderDisplay string) (string, error) {
	systemPrompt, userPrompt := buildFinalSummaryPrompts(transcript, chatLog, uploaderDisplay, false)
	return w.callSummaryChat(ctx, model, systemPrompt, userPrompt, reduceMaxTokens, "single-shot")
}

// summarizeMapReduce splits a long transcript into manageable chunks, extracts
// structured bullets from each, then combines those bullets through the same
// final-summary prompt the single-shot path uses. Sequential per-chunk calls
// because vLLM is configured with max-num-seqs=2 and we want predictable
// scheduling on a 24 GB L4 shared with two Whisper services.
func (w *VideoWorker) summarizeMapReduce(ctx context.Context, videoID, model, transcript, chatLog, uploaderDisplay string) (string, error) {
	chunks := splitTranscriptIntoChunks(transcript, chunkTargetChars, chunkOverlapChars)
	if len(chunks) == 0 {
		return "", fmt.Errorf("map-reduce splitter produced no chunks for %d-char transcript", len(transcript))
	}

	slog.Info("Map-reduce summarization starting",
		"video_id", videoID,
		"chunks", len(chunks),
		"transcript_chars", len(transcript),
	)

	chunkSummaries := make([]string, 0, len(chunks))
	for i, chunk := range chunks {
		chunkStart := time.Now()
		chunkSummary, err := w.summarizeMapChunk(ctx, model, chunk, i+1, len(chunks))
		if err != nil {
			// Don't abort the whole summary on a single chunk failure — keep
			// going so we still produce a partial summary from the rest.
			slog.Warn("Map-reduce: chunk summarization failed; continuing without it",
				"video_id", videoID,
				"chunk", i+1,
				"of", len(chunks),
				"error", err,
			)
			continue
		}
		slog.Info("Map-reduce: chunk summarized",
			"video_id", videoID,
			"chunk", i+1,
			"of", len(chunks),
			"chunk_chars", len(chunk),
			"summary_chars", len(chunkSummary),
			"elapsed_seconds", time.Since(chunkStart).Seconds(),
		)
		chunkSummaries = append(chunkSummaries, fmt.Sprintf("### Section %d of %d\n%s", i+1, len(chunks), chunkSummary))
	}

	if len(chunkSummaries) == 0 {
		return "", fmt.Errorf("all %d map-reduce chunks failed to summarize", len(chunks))
	}

	combined := strings.Join(chunkSummaries, "\n\n")
	systemPrompt, userPrompt := buildFinalSummaryPrompts(combined, chatLog, uploaderDisplay, true)
	return w.callSummaryChat(ctx, model, systemPrompt, userPrompt, reduceMaxTokens, "reduce")
}

// summarizeMapChunk extracts structured bullets from one chunk of a long
// transcript. Output is intentionally lightweight (topics, decisions, action
// items, notable details) so the reduce phase can combine and reformat
// without re-reading raw transcript.
func (w *VideoWorker) summarizeMapChunk(ctx context.Context, model, chunk string, partNumber, totalParts int) (string, error) {
	systemPrompt := "You are an expert at extracting structured information from one section of a longer work meeting transcript. Be concise and factual. Use bullet points only — do NOT produce a final formatted summary, that comes later in a separate step. Identify speakers by name only if explicitly mentioned. Never mention 'transcript' or 'transcription' in your output."
	userPrompt := fmt.Sprintf(
		"This is part %d of %d of a longer meeting. Extract from THIS SECTION ONLY (don't speculate about earlier or later sections):\n\n"+
			"1. **Topics discussed** — bullet list of distinct topics covered, one bullet per topic. Brief.\n"+
			"2. **Decisions made** — bullet list of any clear decisions or conclusions reached.\n"+
			"3. **Action items** — bullet list. Include owner if mentioned, otherwise describe the work.\n"+
			"4. **Notable details** — bullet list of technical specifics: file names, code identifiers, metrics, dates, links.\n\n"+
			"Use Markdown headings (`#### Topics discussed`, etc.). Keep each bullet under 25 words. Don't restructure into themes — that's the reduce step's job. If a category has nothing in this section, omit it entirely.\n\n"+
			"Section content:\n%s",
		partNumber, totalParts, chunk,
	)
	return w.callSummaryChat(ctx, model, systemPrompt, userPrompt, mapMaxTokens, fmt.Sprintf("map-%d/%d", partNumber, totalParts))
}

// callSummaryChat is the single OpenAI-compatible chat-completion entry point
// shared by single-shot, map, and reduce paths. Centralizes the thinking
// kwargs, max tokens budget, sanitize/leak-check, and per-call timeout.
func (w *VideoWorker) callSummaryChat(ctx context.Context, model, systemPrompt, userPrompt string, maxTokens int, phase string) (string, error) {
	if w.openAIClient == nil {
		return "", fmt.Errorf("OpenAI client not initialized")
	}

	// 15-min per-call budget. Thinking-enabled Qwen3.5-9B AWQ on L4 generates
	// at ~20-40 tok/s with the awq_marlin kernel and slower (~8 tok/s) on the
	// stock awq kernel. A worst-case 4000-token completion at 8 tok/s would
	// be 8 minutes; 15 min gives margin against transient slowness without
	// holding the worker pool too long.
	apiCtx, cancel := context.WithTimeout(ctx, 15*time.Minute)
	defer cancel()

	req := openai.ChatCompletionRequest{
		Model: model,
		Messages: []openai.ChatCompletionMessage{
			{Role: openai.ChatMessageRoleSystem, Content: systemPrompt},
			{Role: openai.ChatMessageRoleUser, Content: userPrompt},
		},
		Temperature: 0.3,
		MaxTokens:   maxTokens,
	}
	if isQwenModel(model) {
		// Hybrid thinking: vLLM runs with --reasoning-parser qwen3, so the
		// model's chain-of-thought lives in response.choices[0].message.reasoning
		// and the final answer in .content. We read only .content so reasoning
		// never leaks into the user-visible summary.
		req.ChatTemplateKwargs = map[string]any{"enable_thinking": true}
	}

	resp, err := w.openAIClient.CreateChatCompletion(apiCtx, req)
	if err != nil {
		return "", fmt.Errorf("openai summary completion failed (%s): %w", phase, err)
	}
	if len(resp.Choices) == 0 {
		return "", fmt.Errorf("openai summary completion returned no choices (%s)", phase)
	}

	// Log finish_reason and token usage so we can spot truncations and budget
	// pressure quickly. finish_reason="length" means the model hit MaxTokens
	// and the content is mid-sentence; bump the corresponding *MaxTokens.
	finishReason := string(resp.Choices[0].FinishReason)
	slog.Info("Summary chat completion returned",
		"phase", phase,
		"finish_reason", finishReason,
		"prompt_tokens", resp.Usage.PromptTokens,
		"completion_tokens", resp.Usage.CompletionTokens,
		"total_tokens", resp.Usage.TotalTokens,
		"max_tokens_budget", maxTokens,
	)
	if finishReason == "length" {
		slog.Warn("Summary completion truncated by max_tokens; output will end mid-sentence",
			"phase", phase,
			"completion_tokens", resp.Usage.CompletionTokens,
			"max_tokens_budget", maxTokens,
		)
	}

	out := sanitizeSummaryOutput(resp.Choices[0].Message.Content)
	if out == "" {
		return "", fmt.Errorf("openai summary completion returned empty content (%s)", phase)
	}
	// looksLikeReasoningLeak only applies to the final-summary output — chunk
	// extractions don't follow the "## 📌 Session Overview" heading convention,
	// so the heuristic would false-positive on them. Apply only on reduce/single.
	if phase == "single-shot" || phase == "reduce" {
		if looksLikeReasoningLeak(out) {
			return "", fmt.Errorf("openai summary completion returned reasoning text instead of final summary (%s)", phase)
		}
	}
	return out, nil
}

// buildFinalSummaryPrompts assembles the system + user prompts for the final
// summary. When fromChunkSummaries is true, the user prompt explicitly tells
// the model the input is pre-extracted bullets from a multi-section meeting,
// so it knows to combine and dedupe across sections rather than reproduce raw
// transcript content.
func buildFinalSummaryPrompts(content, chatLog, uploaderDisplay string, fromChunkSummaries bool) (string, string) {
	var chatInstruction string
	if chatLog != "" {
		chatInstruction = "3. **Chat Highlights:** Add a section '## 💬 Chat Highlights'. Summarize any important links, questions answered, or decisions made in the chat that aren't fully covered in the transcript. Ignore routine greetings or dropped calls.\n\n"
	}

	systemPrompt := "You are an expert assistant summarizing work video recordings. Focus on the content, key discussions, and outcomes rather than attributing everything to a single individual. Identify speakers by name only if explicitly mentioned in the transcript. For unnamed speakers, use descriptive terms like 'a team member,' 'the presenter,' or 'participants' based on context. Maintain a collaborative, objective tone that reflects team efforts. Use Markdown formatting extensively (bold, italic, code blocks, emoji, lists) to enhance readability and visual hierarchy. Never mention 'transcript' or 'transcription' in your response. Return only the final summary, never your internal reasoning, chain-of-thought, analysis, or planning."

	contentLabel := "Content to summarize:"
	if fromChunkSummaries {
		contentLabel = "Content to summarize (pre-extracted bullet-point extractions from each section of a long meeting; combine, dedupe, and structure into the final format below):"
	}

	userPrompt := fmt.Sprintf(
		"Create a session summary with these requirements:\n\n"+
			"1. **Overview Section (2-3 sentences):** Start with '## 📌 Session Overview' and provide a high-level summary of the session's main themes and outcomes. Focus on what was accomplished overall and the strategic context, not specific details.\n\n"+
			"2. **Topic Sections (2-5 sections):** Organize the content into logical topic areas (e.g., '### 🎨 UI/UX Development', '### 🔌 Backend & API', '### 💡 Planning & Exploration', '### 🐛 Bug Fixes', '### 📊 Performance'). For each section:\n"+
			"   - Use an appropriate emoji (🎨🔌💡🐛📊🔒🎬🚀⚡️🎯, etc.) that matches the topic\n"+
			"   - Include a **'Progress Made'** or **'Discussion Points'** subsection with bullet points highlighting what was covered\n"+
			"   - If there are related action items for this topic, add a **'Still Needed'** or **'Action Required'** subsection with bullet points\n"+
			"   - Use **bold** for technical terms, feature names, or key concepts (e.g., **dark mode**, **API endpoints**, **OTP input**)\n"+
			"   - Use `code formatting` for specific code-related items (e.g., `authentication.tsx`, `POST /api/videos`)\n"+
			"   - Attribute work to specific named speakers when mentioned in the transcript; otherwise use 'the team,' 'a developer,' or similar neutral terms\n"+
			"   - Keep each section concise (3-5 bullets max per subsection)\n"+
			"   - Add a horizontal rule (---) between each major section\n\n"+
			"%s"+ // Dynamic chat instruction - only added when chat exists
			"3. **Formatting & Style Rules:**\n"+
			"   - The overview should NOT repeat details from the topic sections—it provides broader context and strategic direction\n"+
			"   - Topic sections should NOT repeat information between 'Progress Made' and 'Still Needed' subsections\n"+
			"   - Choose section titles and emojis that accurately reflect the content\n"+
			"   - Group related topics together (don't create separate sections for closely related items)\n"+
			"   - If a topic has no action items, omit the 'Still Needed' subsection entirely\n"+
			"   - Focus on outcomes, decisions, and technical details—avoid vague language\n"+
			"   - Never mention 'transcript' or 'transcription'\n\n"+
			"**Output Rule (mandatory):** Output only the final Markdown summary, starting with '## 📌 Session Overview'. Do not include 'Thinking Process', analysis steps, planning notes, or any chain-of-thought.\n\n"+
			"**Note:** This video was uploaded by %s, but they may not be the only or primary contributor. Base all attribution on the actual content of the recording, not assumptions about the uploader's role.\n\n"+
			"%s\n%s\n%s",
		chatInstruction, uploaderDisplay, contentLabel, content, chatLog,
	)
	return systemPrompt, userPrompt
}

// splitTranscriptIntoChunks divides a long transcript into chunks of approximately
// chunkSize characters, preferring paragraph (\n\n), then sentence (.!?\n), then
// word boundaries. Adjacent chunks share `overlap` characters of trailing context
// to preserve continuity across boundaries (so a topic that spans two chunks
// still has enough context in each chunk for the model to reason about it).
func splitTranscriptIntoChunks(text string, chunkSize, overlap int) []string {
	text = strings.TrimSpace(text)
	if text == "" {
		return nil
	}
	if len(text) <= chunkSize {
		return []string{text}
	}
	if chunkSize <= 0 {
		return []string{text}
	}
	if overlap < 0 {
		overlap = 0
	}
	if overlap >= chunkSize {
		overlap = chunkSize / 4
	}

	var chunks []string
	pos := 0
	// Search window for clean break points near each chunk boundary.
	const lookback = 800

	for pos < len(text) {
		end := pos + chunkSize
		if end >= len(text) {
			tail := strings.TrimSpace(text[pos:])
			if tail != "" {
				chunks = append(chunks, tail)
			}
			break
		}

		// Search for the latest clean break (paragraph > sentence > word) inside
		// the [end-lookback, end] window so chunks end on natural boundaries.
		windowStart := end - lookback
		if windowStart < pos {
			windowStart = pos
		}
		breakAt := -1
		if idx := strings.LastIndex(text[windowStart:end], "\n\n"); idx >= 0 {
			breakAt = windowStart + idx + 2
		} else if idx := strings.LastIndexAny(text[windowStart:end], ".!?\n"); idx >= 0 {
			breakAt = windowStart + idx + 1
		} else if idx := strings.LastIndex(text[windowStart:end], " "); idx >= 0 {
			breakAt = windowStart + idx + 1
		}
		if breakAt <= pos || breakAt > end {
			breakAt = end
		}

		piece := strings.TrimSpace(text[pos:breakAt])
		if piece != "" {
			chunks = append(chunks, piece)
		}

		// Next chunk begins `overlap` characters earlier than where this one ended,
		// to give the model continuity across the seam — but never rewind past
		// where this chunk started.
		next := breakAt - overlap
		if next <= pos {
			next = breakAt
		}
		pos = next
	}
	return chunks
}
