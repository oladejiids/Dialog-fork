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
// It scans for failed uploads and stuck processing videos.
func (w *VideoWorker) startRecoveryService(ctx context.Context) {
	slog.Info("Starting video recovery service")

	// Run immediately on startup
	w.recoverVideos(ctx)
	w.recoverMissingTranscodes(ctx)

	// Then run every 2 hours
	ticker := time.NewTicker(2 * time.Hour)
	go func() {
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				slog.Info("Video recovery service shutting down")
				return
			case <-ticker.C:
				w.recoverVideos(ctx)
				w.recoverMissingTranscodes(ctx)
			}
		}
	}()
}

// recoverVideos finds and handles both failed uploads and stuck processing videos.
func (w *VideoWorker) recoverVideos(ctx context.Context) {
	slog.Info("Scanning for failed uploads and stuck processing videos")

	failedVideos, err := w.findFailedVideos(ctx)
	if err != nil {
		slog.Error("Failed to find failed videos", "error", err)
		return
	}

	if len(failedVideos) > 0 {
		slog.Info("Found failed videos", "count", len(failedVideos))
		for _, video := range failedVideos {
			w.handleFailedUpload(ctx, video)
		}
	}

	stuckVideos, err := w.findStuckVideos(ctx)
	if err != nil {
		slog.Error("Failed to find stuck videos", "error", err)
		return
	}

	if len(stuckVideos) > 0 {
		slog.Info("Found stuck videos", "count", len(stuckVideos))
		for _, video := range stuckVideos {
			w.retryVideoProcessing(ctx, video)
		}
	}

	if len(failedVideos) == 0 && len(stuckVideos) == 0 {
		slog.Info("No failed or stuck videos found")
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

	slog.Info("Query completed for stuck videos",
		"state", models.VideoStateProcessing,
		"threshold", stuckThreshold.Format(time.RFC3339),
		"found", len(videos))

	return videos, nil
}

// findFailedVideos queries the database for videos that are failed uploads.
// A video is considered a failed upload if it has been in processing state for more than 5 minutes
// and has the placeholder thumbnail.
func (w *VideoWorker) findFailedVideos(ctx context.Context) ([]models.Video, error) {
	var videos []models.Video

	// Find videos that are:
	// 1. In processing state
	// 2. Missing a real thumbnail (null/empty/placeholder)
	// 3. Created more than 5 minutes ago
	failedThreshold := time.Now().Add(-5 * time.Minute)
	placeholderThumbnail := "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR4nGNgYAAAAAMAASsJTYQAAAAASUVORK5CYII="

	if err := w.db.WithContext(ctx).
		Where("state = ? AND created_at < ? AND (thumbnail_url IS NULL OR thumbnail_url = '' OR thumbnail_url = ?)",
			models.VideoStateProcessing, failedThreshold, placeholderThumbnail).
		Find(&videos).Error; err != nil {
		return nil, err
	}

	slog.Info("Query completed for failed videos",
		"state", models.VideoStateProcessing,
		"thumbnail_criteria", "nil|empty|placeholder",
		"threshold", failedThreshold.Format(time.RFC3339),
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

// handleFailedUpload marks a video as failed upload and deletes its DB entry.
func (w *VideoWorker) handleFailedUpload(ctx context.Context, video models.Video) {
	logger := slog.With("video_id", video.ID, "team_id", video.TeamID, "title", video.Title)

	logger.Warn("Marking video as failed upload due to no thumbnail and deleting DB entry")

	// Update state to failed
	if err := w.db.WithContext(ctx).Model(&models.Video{}).Where("id = ? AND team_id = ?", video.ID, video.TeamID).Update("state", models.VideoStateFailed).Error; err != nil {
		logger.Error("Failed to update video state to failed", "error", err)
		return
	}

	// Delete the video record
	if err := w.db.WithContext(ctx).Delete(&video).Error; err != nil {
		logger.Error("Failed to delete video record", "error", err)
		return
	}

	// Update project stats - decrement videos_count since the upload failed
	// Note: We don't need to update duration since failed uploads never had a duration set
	if err := w.db.WithContext(ctx).Model(&models.Project{}).
		Where("slug = ? AND team_id = ? AND videos_count > 0", video.ProjectSlug, video.TeamID).
		Update("videos_count", gorm.Expr("videos_count - 1")).Error; err != nil {
		logger.Warn("Failed to update project stats after failed upload cleanup", "error", err, "project_slug", video.ProjectSlug)
	}

	logger.Info("Successfully marked video as failed upload and deleted")
}

// RecoverAllProcessingVideos is a convenience function that can be called manually to recover all processing videos.
// This is useful for administrative tasks or testing.
func (w *VideoWorker) RecoverAllProcessingVideos() error {
	ctx := context.Background()
	w.recoverVideos(ctx)
	return nil
}
