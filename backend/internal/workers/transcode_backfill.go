package workers

import (
	"context"
	"fmt"
	"log/slog"
	"strings"
	"time"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
)

// recoverMissingTranscodes scans for ready videos that never finished transcoding and
// queues transcode-only jobs for them in a capped background batch.
func (w *VideoWorker) recoverMissingTranscodes(ctx context.Context) {
	if !w.transcodeBackfillEnabled || !w.transcodeBackgroundBackfillEnabled {
		return
	}

	limit := w.transcodeBackfillBatchSize
	if limit <= 0 {
		limit = 1
	}

	backlog, err := w.findVideosForTranscodeBackfill(ctx, limit)
	if err != nil {
		slog.Error("Failed to find videos missing transcode", "error", err)
		return
	}

	if len(backlog) == 0 {
		return
	}

	queued := 0
	for _, video := range backlog {
		if !w.videoNeedsBackfill(video) {
			continue
		}
		if w.queueTranscodeOnly(video.ID, video.TeamID, "background-backfill") {
			queued++
		}
		if queued >= limit {
			break
		}
	}

	if queued > 0 {
		slog.Info("Scheduled transcode backfill batch", "queued", queued, "limit", limit)
	}
}

// QueueOnDemandTranscodeBackfill queues transcode-only recovery for a single video when needed.
func (w *VideoWorker) QueueOnDemandTranscodeBackfill(video models.Video) bool {
	if !w.shouldQueueOnDemandTranscodeBackfill(video, time.Now().UTC()) {
		return false
	}
	return w.queueTranscodeOnly(video.ID, video.TeamID, "on-demand-open")
}

func (w *VideoWorker) shouldQueueOnDemandTranscodeBackfill(video models.Video, now time.Time) bool {
	if !w.videoNeedsBackfill(video) {
		return false
	}

	if video.State == models.VideoStateTranscoding {
		staleThreshold := w.transcodeStaleThreshold
		if staleThreshold <= 0 {
			staleThreshold = 60 * time.Minute
		}
		if video.UpdatedAt.After(now.Add(-staleThreshold)) {
			slog.Debug("Skipping on-demand transcode backfill for active transcoding video",
				"video_id", video.ID,
				"team_id", video.TeamID,
				"updated_at", video.UpdatedAt,
				"stale_threshold", staleThreshold,
			)
			return false
		}
	}

	return true
}

func (w *VideoWorker) queueTranscodeOnly(videoID, teamID, reason string) bool {
	if !w.transcodeBackfillEnabled {
		return false
	}
	if strings.TrimSpace(videoID) == "" || strings.TrimSpace(teamID) == "" {
		return false
	}
	if w.isProcessing(videoID) {
		slog.Debug("Skipping transcode queue while in-flight", "video_id", videoID, "team_id", teamID, "reason", reason)
		return false
	}

	now := time.Now().UTC()
	key := fmt.Sprintf("%s/%s", teamID, videoID)

	w.backfillMutex.Lock()
	lastQueuedAt, seen := w.backfillQueueTimes[key]
	if seen && w.transcodeRequeueCooldown > 0 && now.Sub(lastQueuedAt) < w.transcodeRequeueCooldown {
		w.backfillMutex.Unlock()
		slog.Debug("Skipping transcode queue due to cooldown",
			"video_id", videoID,
			"team_id", teamID,
			"reason", reason,
			"cooldown", w.transcodeRequeueCooldown,
			"last_queued_at", lastQueuedAt,
		)
		return false
	}
	w.backfillQueueTimes[key] = now
	w.backfillMutex.Unlock()

	stateCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if err := w.updateVideoState(stateCtx, videoID, teamID, models.VideoStateTranscoding); err != nil {
		slog.Warn("Failed to pre-mark video as transcoding before queue", "video_id", videoID, "team_id", teamID, "reason", reason, "error", err)
	}

	slog.Info("Scheduling transcode-only job", "video_id", videoID, "team_id", teamID, "reason", reason)
	w.ProcessTranscodeOnly(videoID, teamID)
	return true
}

func (w *VideoWorker) videoNeedsBackfill(video models.Video) bool {
	switch video.State {
	case models.VideoStateReady, models.VideoStateTranscoding:
	default:
		return false
	}

	if len(video.TranscodedVersions) == 0 {
		return true
	}

	for _, version := range video.TranscodedVersions {
		codec := strings.ToLower(strings.TrimSpace(version.Codec))
		if codec == "h264" || strings.Contains(codec, "avc") {
			return false
		}
	}

	// Any non-empty rendition set without explicit H.264 metadata is treated as incompatible until repaired.
	return true
}

func (w *VideoWorker) findVideosForTranscodeBackfill(ctx context.Context, limit int) ([]models.Video, error) {
	if limit <= 0 {
		limit = 1
	}

	candidates := make([]models.Video, 0, limit*2)

	var staleTranscoding []models.Video
	staleThreshold := time.Now().UTC().Add(-w.transcodeStaleThreshold)
	if err := w.db.WithContext(ctx).
		Where("state = ? AND updated_at < ?", models.VideoStateTranscoding, staleThreshold).
		Order("updated_at ASC").
		Limit(limit).
		Find(&staleTranscoding).Error; err != nil {
		return nil, err
	}
	candidates = append(candidates, staleTranscoding...)

	var readyVideos []models.Video
	if err := w.db.WithContext(ctx).
		Where("state = ?", models.VideoStateReady).
		Order("created_at ASC").
		Limit(limit * 2).
		Find(&readyVideos).Error; err != nil {
		return nil, err
	}
	candidates = append(candidates, readyVideos...)

	filtered := make([]models.Video, 0, limit)
	seen := make(map[string]struct{})
	for _, video := range candidates {
		if len(filtered) >= limit {
			break
		}
		if _, exists := seen[video.ID]; exists {
			continue
		}
		seen[video.ID] = struct{}{}
		if !w.videoNeedsBackfill(video) {
			continue
		}
		filtered = append(filtered, video)
	}

	return filtered, nil
}
