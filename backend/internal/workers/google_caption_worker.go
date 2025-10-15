package workers

import (
	"context"
	"fmt"
	"log/slog"
)

// generateTranscriptGoogle is a placeholder for Google transcription provider.
func (w *VideoWorker) generateTranscriptGoogle(ctx context.Context, videoID, teamID, videoPath, tmpDir string) error {
	slog.Warn("Google transcript provider is not implemented", "video_id", videoID, "team_id", teamID)
	return fmt.Errorf("google transcript provider not implemented")
}
