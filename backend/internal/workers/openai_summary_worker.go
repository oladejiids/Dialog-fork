package workers

import (
	"context"
	"fmt"
	"log/slog"
	"strings"
	"time"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	openai "github.com/sashabaranov/go-openai"
)

const maxSummaryCharacters = 20000

// generateSummaryOpenAI generates an AI summary for the video using OpenAI chat completions.
func (w *VideoWorker) generateSummaryOpenAI(ctx context.Context, videoID, teamID string) error {
	if strings.TrimSpace(w.openAIAPIKey) == "" {
		slog.Warn("OpenAI API key not configured, skipping summary generation", "video_id", videoID)
		return nil
	}

	transcriptText, err := w.loadTranscriptPlainText(ctx, teamID, videoID)
	if err != nil {
		slog.Warn("Skipping summary generation because transcript is unavailable", "video_id", videoID, "team_id", teamID, "error", err)
		return nil
	}

	transcriptText = strings.TrimSpace(transcriptText)
	if transcriptText == "" {
		slog.Warn("Transcript empty, skipping summary generation", "video_id", videoID)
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

	// Reuse the initialized OpenAI client to avoid creating new HTTP connection pools
	if w.openAIClient == nil {
		return fmt.Errorf("OpenAI client not initialized")
	}

	model := strings.TrimSpace(w.summaryModel)
	if model == "" {
		model = "gpt-4o-mini"
	}

	messages := []openai.ChatCompletionMessage{
		{
			Role:    openai.ChatMessageRoleSystem,
			Content: "You are an expert assistant summarizing work video recordings. Focus on the content, key discussions, and outcomes rather than attributing everything to a single individual. Identify speakers by name only if explicitly mentioned in the transcript. For unnamed speakers, use descriptive terms like 'a team member,' 'the presenter,' or 'participants' based on context. Maintain a collaborative, objective tone that reflects team efforts. Use Markdown formatting extensively (bold, italic, code blocks, emoji, lists) to enhance readability and visual hierarchy. Never mention 'transcript' or 'transcription' in your response.",
		},
		{
			Role: openai.ChatMessageRoleUser,
			Content: fmt.Sprintf(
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
					"3. **Formatting & Style Rules:**\n"+
					"   - The overview should NOT repeat details from the topic sections—it provides broader context and strategic direction\n"+
					"   - Topic sections should NOT repeat information between 'Progress Made' and 'Still Needed' subsections\n"+
					"   - Choose section titles and emojis that accurately reflect the content\n"+
					"   - Group related topics together (don't create separate sections for closely related items)\n"+
					"   - If a topic has no action items, omit the 'Still Needed' subsection entirely\n"+
					"   - Focus on outcomes, decisions, and technical details—avoid vague language\n"+
					"   - Never mention 'transcript' or 'transcription'\n\n"+
					"**Note:** This video was uploaded by %s, but they may not be the only or primary contributor. Base all attribution on the actual content of the recording, not assumptions about the uploader's role.\n\n"+
					"Content to summarize:\n%s",
				uploaderDisplay, inputText,
			),
		},
	}

	apiCtx, cancel := context.WithTimeout(ctx, 2*time.Minute)
	defer cancel()

	startTime := time.Now()
	slog.Info("Calling OpenAI for summary", "video_id", videoID, "model", model, "characters", len(inputText))

	resp, err := w.openAIClient.CreateChatCompletion(apiCtx, openai.ChatCompletionRequest{
		Model:       model,
		Messages:    messages,
		Temperature: 0.3,
		MaxTokens:   800,
	})
	if err != nil {
		return fmt.Errorf("openai summary completion failed: %w", err)
	}

	if len(resp.Choices) == 0 {
		return fmt.Errorf("openai summary completion returned no choices")
	}

	summary := strings.TrimSpace(resp.Choices[0].Message.Content)
	if summary == "" {
		return fmt.Errorf("openai summary completion returned empty content")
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
