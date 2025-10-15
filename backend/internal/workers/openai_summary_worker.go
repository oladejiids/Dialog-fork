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

	client := openai.NewClient(w.openAIAPIKey)

	model := strings.TrimSpace(w.summaryModel)
	if model == "" {
		model = "gpt-4o-mini"
	}

	messages := []openai.ChatCompletionMessage{
		{
			Role: openai.ChatMessageRoleSystem,
			Content: fmt.Sprintf(
				"You are an expert video assistant summarizing a recording uploaded by %s. Refer to %s in third person (e.g., \"%s explains...\") unless the transcript explicitly identifies additional named speakers. When multiple unnamed speakers appear, acknowledge them generically (e.g., \"another speaker\") without inventing names. Do not mention the transcript or that you are summarizing text. Use Markdown formatting when helpful.",
				uploaderDisplay, uploaderDisplay, uploaderDisplay,
			),
		},
		{
			Role: openai.ChatMessageRoleUser,
			Content: fmt.Sprintf(
				"Create a concise update for viewers with these requirements:\n- Provide 3-5 bullet points highlighting key topics, decisions, or actions, referring to %s when describing the primary speaker.\n- Follow with a short paragraph summarizing the main takeaways, again referencing %s.\n- If you detect that the speaker explicitly states tasks they need to complete (for example phrases like \"I need to...\", \"We should...\", \"Let's make sure to...\"), append a Markdown section titled \"Action Items\" containing bullet points for each actionable. Omit this section if no such tasks are present.\n- Be mindful of possible multiple speakers and note their involvement without assigning new names.\n- Never mention the words \"transcript\" or \"transcription\" in your response.\n\nContent to summarize:\n%s",
				uploaderDisplay, uploaderDisplay, inputText,
			),
		},
	}

	apiCtx, cancel := context.WithTimeout(ctx, 2*time.Minute)
	defer cancel()

	startTime := time.Now()
	slog.Info("Calling OpenAI for summary", "video_id", videoID, "model", model, "characters", len(inputText))

	resp, err := client.CreateChatCompletion(apiCtx, openai.ChatCompletionRequest{
		Model:       model,
		Messages:    messages,
		Temperature: 0.2,
		MaxTokens:   512,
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
	updates := map[string]interface{}{
		"summary":              &summaryCopy,
		"summary_provider":     &providerCopy,
		"summary_generated_at": &now,
	}

	if err := w.db.Model(&models.Video{}).Where("id = ? AND team_id = ?", videoID, teamID).Updates(updates).Error; err != nil {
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
