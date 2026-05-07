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

const maxSummaryCharacters = 20000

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

	inputText := truncateText(transcriptText, maxSummaryCharacters)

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

	// Build prompt dynamically based on whether chat exists
	var chatInstruction string
	if chatLog != "" {
		chatInstruction = "3. **Chat Highlights:** Add a section '## 💬 Chat Highlights'. Summarize any important links, questions answered, or decisions made in the chat that aren't fully covered in the transcript. Ignore routine greetings or dropped calls.\n\n"
	} else {
		chatInstruction = ""
	}

	systemPrompt := "You are an expert assistant summarizing work video recordings. Focus on the content, key discussions, and outcomes rather than attributing everything to a single individual. Identify speakers by name only if explicitly mentioned in the transcript. For unnamed speakers, use descriptive terms like 'a team member,' 'the presenter,' or 'participants' based on context. Maintain a collaborative, objective tone that reflects team efforts. Use Markdown formatting extensively (bold, italic, code blocks, emoji, lists) to enhance readability and visual hierarchy. Never mention 'transcript' or 'transcription' in your response. Return only the final summary, never your internal reasoning, chain-of-thought, analysis, or planning."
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
			"Content to summarize:\n%s\n%s",
		chatInstruction, uploaderDisplay, inputText, chatLog,
	)
	messages := []openai.ChatCompletionMessage{
		{
			Role:    openai.ChatMessageRoleSystem,
			Content: systemPrompt,
		},
		{
			Role:    openai.ChatMessageRoleUser,
			Content: userPrompt,
		},
	}

	// Allow longer summary timeout when thinking is enabled (reasoning + content together).
	apiCtx, cancel := context.WithTimeout(ctx, 5*time.Minute)
	defer cancel()

	startTime := time.Now()
	slog.Info("Calling OpenAI for summary", "video_id", videoID, "model", model, "transcript_chars", len(inputText), "chat_chars", len(chatLog))

	req := openai.ChatCompletionRequest{
		Model:       model,
		Messages:    messages,
		Temperature: 0.3,
		// Thinking-enabled Qwen needs headroom for both reasoning AND the final summary.
		// Reasoning typically uses 500-2500 tokens; the visible summary is ~500-1500.
		// 4000 leaves comfortable margin; vLLM stops naturally well before this for most calls.
		MaxTokens: 4000,
	}
	if isQwenModel(model) {
		// Qwen 3.x supports hybrid thinking. Leaving thinking ENABLED because vLLM is configured
		// with --reasoning-parser qwen3, which routes the <think>...</think> block to the
		// response's separate `reasoning` field instead of leaking into `content`. The backend
		// reads only `content`, so the visible summary is unaffected by reasoning text — and
		// the model gets the quality lift from explicit chain-of-thought.
		req.ChatTemplateKwargs = map[string]any{"enable_thinking": true}
	}

	resp, err := w.openAIClient.CreateChatCompletion(apiCtx, req)
	if err != nil {
		return fmt.Errorf("openai summary completion failed: %w", err)
	}

	if len(resp.Choices) == 0 {
		return fmt.Errorf("openai summary completion returned no choices")
	}

	summary := sanitizeSummaryOutput(resp.Choices[0].Message.Content)
	if summary == "" {
		return fmt.Errorf("openai summary completion returned empty content")
	}
	if looksLikeReasoningLeak(summary) {
		return fmt.Errorf("openai summary completion returned reasoning text instead of final summary")
	}

	elapsed := time.Since(startTime)
	slog.Info("Summary generated", "video_id", videoID, "provider", "openai", "elapsed_seconds", elapsed.Seconds(), "summary_length", len(summary))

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
