package workers

import (
	"context"
	"log/slog"
	"os"
	"strings"
	"time"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/buckets"
	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"gorm.io/gorm"
)

// VideoRecoveryService recovers failed or stuck video processing jobs.
type VideoRecoveryService struct {
	db          *gorm.DB
	videoWorker *VideoWorker
}

// StartRecoveryService initializes and starts the recovery service.
func StartRecoveryService(ctx context.Context, db *gorm.DB) {
	store := buckets.NewFromEnv()
	videoWorker := NewVideoWorker(db, store)

	service := &VideoRecoveryService{
		db:          db,
		videoWorker: videoWorker,
	}

	go service.loop(ctx)
}

func (s *VideoRecoveryService) loop(ctx context.Context) {
	slog.Info("Video Recovery Service started")

	// Run immediately on startup
	s.recoverVideos(ctx)

	// Run every 2 minutes
	ticker := time.NewTicker(2 * time.Minute)
	defer ticker.Stop()

	for {
		select {
		case <-ctx.Done():
			slog.Info("Video Recovery Service stopping")
			return
		case <-ticker.C:
			s.recoverVideos(ctx)
		}
	}
}

func (s *VideoRecoveryService) recoverVideos(ctx context.Context) {
	slog.Info("Running video recovery cycle")
	s.findStuckVideos(ctx)
	s.findFailedVideos(ctx)
}

func (s *VideoRecoveryService) findStuckVideos(ctx context.Context) {
	var stuckVideos []models.Video
	// Videos stuck in processing for more than 1 minute
	// TODO: Increase to 30m in production
	threshold := time.Now().Add(-1 * time.Minute)

	if err := s.db.Where("state = ? AND updated_at < ?", models.VideoStateProcessing, threshold).Find(&stuckVideos).Error; err != nil {
		slog.Error("Recovery: Failed to query stuck videos", "error", err)
		return
	}

	if len(stuckVideos) > 0 {
		slog.Info("Recovery: Found stuck videos", "count", len(stuckVideos))
		for _, video := range stuckVideos {
			slog.Info("Recovery: Retrying stuck video processing", "video_id", video.ID, "team_id", video.TeamID)
			s.videoWorker.ProcessVideo(video.ID, video.TeamID)
		}
	}
}

func (s *VideoRecoveryService) findFailedVideos(ctx context.Context) {
	var failedVideos []models.Video
	// Videos stuck in processing for over 10 minutes with no thumbnail (abandoned uploads)
	threshold := time.Now().Add(-10 * time.Minute)

	if err := s.db.Where("state = ? AND created_at < ? AND (thumbnail_url IS NULL OR thumbnail_url = '' OR thumbnail_url LIKE '/api/v1/videos/%/thumbnail')",
		models.VideoStateProcessing, threshold).Find(&failedVideos).Error; err != nil {
		slog.Error("Recovery: Failed to query failed uploads", "error", err)
		return
	}

	if len(failedVideos) > 0 {
		slog.Info("Recovery: Found potentially failed uploads", "count", len(failedVideos))

		// Check if cleanup is disabled via environment variable
		skipCleanup := strings.ToLower(strings.TrimSpace(os.Getenv("SKIP_CLEANUP"))) == "true"

		for _, video := range failedVideos {
			if skipCleanup {
				slog.Warn("Recovery: Skipping deletion of failed upload (SKIP_CLEANUP=true)", "video_id", video.ID)
				continue
			}

			// Delete failed video from database and storage
			slog.Info("Recovery: Deleting failed upload", "video_id", video.ID, "team_id", video.TeamID)
			if err := s.db.Delete(&video).Error; err != nil {
				slog.Error("Recovery: Failed to delete video from database", "video_id", video.ID, "error", err)
			}
		}
	}
}
