package workers

import (
	"context"
	"log/slog"
	"time"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/buckets"
	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"gorm.io/gorm"
)

// StartRecoveryService initializes a video worker and starts the recovery service.
// It scans for stuck videos on startup and then every 30 minutes.
// This should be called from main.go on application startup.
func StartRecoveryService(ctx context.Context, db *gorm.DB) {
	store := buckets.NewFromEnv()
	worker := NewVideoWorker(db, store)
	worker.startRecoveryService(ctx)
}

// startRecoveryService starts the video recovery service that runs on startup and every 30 minutes.
// It scans for videos stuck in processing state and retries them.
func (w *VideoWorker) startRecoveryService(ctx context.Context) {
	slog.Info("Starting video recovery service")

	// Run immediately on startup
	w.recoverStuckVideos(ctx)

	// Then run every 30 minutes
	ticker := time.NewTicker(30 * time.Minute)
	go func() {
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				slog.Info("Video recovery service shutting down")
				return
			case <-ticker.C:
				w.recoverStuckVideos(ctx)
			}
		}
	}()
}

// recoverStuckVideos finds and retries videos that are stuck in processing state.
func (w *VideoWorker) recoverStuckVideos(ctx context.Context) {
	slog.Info("Scanning for stuck videos in processing state")

	stuckVideos, err := w.findStuckVideos(ctx)
	if err != nil {
		slog.Error("Failed to find stuck videos", "error", err)
		return
	}

	if len(stuckVideos) == 0 {
		slog.Info("No stuck videos found")
		return
	}

	slog.Info("Found stuck videos", "count", len(stuckVideos))

	for _, video := range stuckVideos {
		w.retryVideoProcessing(ctx, video)
	}
}

// findStuckVideos queries the database for videos in processing state that have been stuck for too long.
// A video is considered stuck if it has been in processing state for more than 30 minutes.
func (w *VideoWorker) findStuckVideos(ctx context.Context) ([]models.Video, error) {
	var videos []models.Video

	// Find videos that are:
	// 1. In processing state
	// 2. Updated more than 30 minutes ago (indicating they're stuck)
	stuckThreshold := time.Now().Add(-30 * time.Minute)

	if err := w.db.WithContext(ctx).Where("state = ? AND updated_at < ?", models.VideoStateProcessing, stuckThreshold).Find(&videos).Error; err != nil {
		return nil, err
	}

	slog.Info("Query completed",
		"state", models.VideoStateProcessing,
		"threshold", stuckThreshold.Format(time.RFC3339),
		"found", len(videos))

	return videos, nil
}

// retryVideoProcessing retries processing a stuck video.
func (w *VideoWorker) retryVideoProcessing(ctx context.Context, video models.Video) {
	logger := slog.With("video_id", video.ID, "team_id", video.TeamID, "title", video.Title)

	logger.Info("Retrying stuck video processing",
		"state", video.State,
		"created_at", video.CreatedAt,
		"updated_at", video.UpdatedAt)

	// Check if video file exists in storage
	videoKey := "videos/" + video.TeamID + "/" + video.ID

	_, _, _, err := w.store.Get(ctx, videoKey)
	if err != nil {
		logger.Error("Video file not found in storage, cannot retry", "error", err, "key", videoKey)

		// Video file is missing, leave it in processing state as it might be a temporary storage issue
		// An admin can manually delete or fix these videos
		logger.Warn("Skipping video with missing source file")
		return
	}

	logger.Info("Video file found, restarting processing")

	// Restart the processing
	w.ProcessVideo(video.ID, video.TeamID)
}

// RecoverAllProcessingVideos is a convenience function that can be called manually to recover all processing videos.
// This is useful for administrative tasks or testing.
func (w *VideoWorker) RecoverAllProcessingVideos() error {
	ctx := context.Background()
	w.recoverStuckVideos(ctx)
	return nil
}
