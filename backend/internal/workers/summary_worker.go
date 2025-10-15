package workers

import (
	"bufio"
	"context"
	"fmt"
	"io"
	"log/slog"
	"strconv"
	"strings"
)

const defaultSummaryProvider = "openai"

// generateSummary delegates to the configured summary provider.
func (w *VideoWorker) generateSummary(ctx context.Context, videoID, teamID, videoPath, tmpDir string) error {
	_ = videoPath
	_ = tmpDir
	provider := strings.ToLower(strings.TrimSpace(w.summaryProvider))
	if provider == "" {
		provider = defaultSummaryProvider
	}

	slog.Info("Dispatching summary generation", "video_id", videoID, "team_id", teamID, "provider", provider)

	switch provider {
	case "openai":
		return w.generateSummaryOpenAI(ctx, videoID, teamID)
	case "skip", "noop", "none", "mock":
		slog.Info("Skipping summary generation for provider", "provider", provider, "video_id", videoID, "team_id", teamID)
		return nil
	default:
		slog.Warn("Unknown summary provider, falling back to default", "requested_provider", provider, "default_provider", defaultSummaryProvider)
		return w.generateSummaryOpenAI(ctx, videoID, teamID)
	}
}

// loadTranscriptPlainText loads the previously generated transcript and returns its plain text content.
func (w *VideoWorker) loadTranscriptPlainText(ctx context.Context, teamID, videoID string) (string, error) {
	vttKey := fmt.Sprintf("captions/%s/%s.vtt", teamID, videoID)

	rc, _, _, err := w.store.Get(ctx, vttKey)
	if err != nil {
		return "", fmt.Errorf("failed to read transcript file: %w", err)
	}
	defer rc.Close()

	text, err := extractPlainTextFromVTT(rc)
	if err != nil {
		return "", err
	}

	return text, nil
}

// extractPlainTextFromVTT parses a WebVTT file and extracts the plain text transcript.
func extractPlainTextFromVTT(reader io.Reader) (string, error) {
	scanner := bufio.NewScanner(reader)
	buf := make([]byte, 0, 64*1024)
	scanner.Buffer(buf, 4*1024*1024)

	var textBuilder strings.Builder
	var current strings.Builder
	firstLine := true

	flushSegment := func() {
		if current.Len() == 0 {
			return
		}
		if textBuilder.Len() > 0 {
			textBuilder.WriteString(" ")
		}
		textBuilder.WriteString(current.String())
		current.Reset()
	}

	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())

		if firstLine {
			firstLine = false
			if strings.HasPrefix(strings.ToUpper(line), "WEBVTT") {
				continue
			}
		}

		if line == "" {
			flushSegment()
			continue
		}

		if strings.Contains(line, "-->") {
			flushSegment()
			continue
		}

		if _, err := strconv.Atoi(line); err == nil {
			continue
		}
		if strings.HasPrefix(strings.ToUpper(line), "NOTE") {
			continue
		}

		if current.Len() > 0 {
			current.WriteString(" ")
		}
		current.WriteString(line)
	}

	flushSegment()

	if err := scanner.Err(); err != nil {
		return "", fmt.Errorf("failed to scan transcript: %w", err)
	}

	return strings.TrimSpace(textBuilder.String()), nil
}
