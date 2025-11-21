package workers

import (
	"context"
	"log/slog"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
)

const transcodeBackfillBatchSize = 25

// recoverMissingTranscodes scans for ready videos that never finished transcoding and
// queues transcode-only jobs for them.
func (w *VideoWorker) recoverMissingTranscodes(ctx context.Context) {
	backlog, err := w.findVideosMissingTranscode(ctx, transcodeBackfillBatchSize)
	if err != nil {
		slog.Error("Failed to find videos missing transcode", "error", err)
		return
	}

	if len(backlog) == 0 {
		slog.Info("No videos missing transcode found during recovery scan")
		return
	}

	slog.Info("Queuing videos missing transcode", "count", len(backlog))
	for _, video := range backlog {
		if w.isProcessing(video.ID) {
			slog.Info("Skipping duplicate transcode backfill while job in-flight", "video_id", video.ID)
			continue
		}
		slog.Info("Scheduling transcode backfill", "video_id", video.ID, "team_id", video.TeamID)
		w.ProcessTranscodeOnly(video.ID, video.TeamID)
	}
}

// findVideosMissingTranscode returns ready videos that do not have any transcoded renditions.
func (w *VideoWorker) findVideosMissingTranscode(ctx context.Context, limit int) ([]models.Video, error) {
	var videos []models.Video

	query := w.db.WithContext(ctx).
		Where("state = ?", models.VideoStateReady).
		Where("transcode_completed_at IS NULL").
		Where("transcode_job_id IS NULL OR transcode_job_id = '' OR (transcode_last_error IS NOT NULL AND transcode_last_error != '')")

	if limit > 0 {
		query = query.Limit(limit)
	}

	if err := query.Order("created_at ASC").Find(&videos).Error; err != nil {
		return nil, err
	}

	// Filter in Go to ensure we only retry videos that still have no renditions.
	filtered := videos[:0]
	for _, video := range videos {
		if len(video.TranscodedVersions) > 0 {
			continue
		}
		filtered = append(filtered, video)
	}

	return filtered, nil
}
