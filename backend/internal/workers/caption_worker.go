package workers

import (
	"context"
	"log/slog"
	"strings"
)

const defaultTranscriptProvider = "openai"

// generateTranscript delegates to the configured transcription provider.
func (w *VideoWorker) generateTranscript(ctx context.Context, videoID, teamID, videoPath, tmpDir string) error {
	provider := w.transcriptProvider
	if provider == "" {
		provider = defaultTranscriptProvider
	}

	slog.Info("Dispatching transcript generation", "video_id", videoID, "team_id", teamID, "provider", provider)

	switch provider {
	case "openai":
		return w.generateTranscriptOpenAI(ctx, videoID, teamID, videoPath, tmpDir)
	case "google":
		return w.generateTranscriptGoogle(ctx, videoID, teamID, videoPath, tmpDir)
	case "skip", "noop", "none", "mock":
		slog.Info("Skipping transcript generation for provider", "provider", provider, "video_id", videoID, "team_id", teamID)
		return nil
	default:
		slog.Warn("Unknown transcript provider, falling back to default", "requested_provider", provider, "default_provider", defaultTranscriptProvider)
		return w.generateTranscriptOpenAI(ctx, videoID, teamID, videoPath, tmpDir)
	}
}

// getLanguageLabel returns a human-readable language label
func (w *VideoWorker) getLanguageLabel(langCode string) string {
	languageMap := map[string]string{
		"en": "English",
		"es": "Spanish",
		"fr": "French",
		"de": "German",
		"it": "Italian",
		"pt": "Portuguese",
		"ru": "Russian",
		"ja": "Japanese",
		"ko": "Korean",
		"zh": "Chinese",
		"ar": "Arabic",
		"hi": "Hindi",
		"nl": "Dutch",
		"pl": "Polish",
		"sv": "Swedish",
		"no": "Norwegian",
		"da": "Danish",
		"fi": "Finnish",
		"tr": "Turkish",
		"cs": "Czech",
		"el": "Greek",
		"he": "Hebrew",
		"id": "Indonesian",
		"ms": "Malay",
		"th": "Thai",
		"vi": "Vietnamese",
		"uk": "Ukrainian",
		"ro": "Romanian",
		"hu": "Hungarian",
		"bg": "Bulgarian",
		"hr": "Croatian",
		"sk": "Slovak",
		"sl": "Slovenian",
	}

	if label, ok := languageMap[langCode]; ok {
		return label
	}
	return strings.ToUpper(langCode)
}
