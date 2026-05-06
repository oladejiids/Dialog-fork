package workers

import (
	"context"
	"fmt"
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
	db           *gorm.DB
	videoWorker  *VideoWorker
	processVideo func(videoID, teamID string)
}

// deleteVideoIfNotFound deletes a video record if the original file is not found,
// respecting the SKIP_CLEANUP environment variable. This is the single source of truth
// for video deletion across all recovery functions.
func (s *VideoRecoveryService) deleteVideoIfNotFound(ctx context.Context, video *models.Video) {
	_ = ctx
	skipCleanup := strings.ToLower(strings.TrimSpace(os.Getenv("SKIP_CLEANUP"))) == "true"

	if skipCleanup {
		slog.Warn("Recovery: Skipping deletion of video (SKIP_CLEANUP=true)",
			"video_id", video.ID,
			"team_id", video.TeamID,
			"source", video.Source)
		return
	}

	slog.Info("Recovery: Deleting video (original file does not exist)",
		"video_id", video.ID,
		"team_id", video.TeamID,
		"source", video.Source)

	if err := s.db.Delete(video).Error; err != nil {
		slog.Error("Recovery: Failed to delete video from database",
			"video_id", video.ID,
			"error", err)
	}
}

// StartRecoveryService initializes and starts the recovery service.
func StartRecoveryService(ctx context.Context, db *gorm.DB) {
	store := buckets.NewFromEnv()
	videoWorker := NewVideoWorker(db, store)

	service := &VideoRecoveryService{
		db:          db,
		videoWorker: videoWorker,
		processVideo: func(videoID, teamID string) {
			videoWorker.ProcessVideo(videoID, teamID)
		},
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
	s.findStuckRecordings(ctx)
	s.videoWorker.recoverMissingTranscodes(ctx)
}

func (s *VideoRecoveryService) findStuckVideos(ctx context.Context) {
	var stuckVideos []models.Video

	// Videos stuck in processing for more than 90 minutes
	threshold := time.Now().Add(-90 * time.Minute)

	_ = ctx
	if err := s.db.Where("state = ? AND updated_at < ?", models.VideoStateProcessing, threshold).Find(&stuckVideos).Error; err != nil {
		slog.Error("Recovery: Failed to query stuck videos", "error", err)
		return
	}

	if len(stuckVideos) > 0 {
		slog.Info("Recovery: Found stuck videos", "count", len(stuckVideos))
		for _, video := range stuckVideos {
			// Check if video is actually stuck (not just processing normally)
			minutesStuck := time.Since(video.UpdatedAt).Minutes()
			slog.Info("Recovery: Retrying stuck video processing",
				"video_id", video.ID,
				"team_id", video.TeamID,
				"minutes_stuck", minutesStuck)
			s.queueVideoProcessing(video.ID, video.TeamID)
		}
	}
}

func (s *VideoRecoveryService) findFailedVideos(ctx context.Context) {
	var failedVideos []models.Video

	recordingThreshold := time.Now().Add(-30 * time.Minute)
	uploadThreshold := time.Now().Add(-10 * time.Minute)

	recordings := []models.Video{}
	if err := s.db.Where("state = ? AND created_at < ? AND source = ? AND (thumbnail_url IS NULL OR thumbnail_url = '' OR thumbnail_url LIKE '/api/v1/videos/%/thumbnail')",
		models.VideoStateProcessing, recordingThreshold, models.VideoSourceRecording).Find(&recordings).Error; err != nil {
		slog.Error("Recovery: Failed to query failed recordings", "error", err)
	} else {
		failedVideos = append(failedVideos, recordings...)
	}

	uploads := []models.Video{}
	if err := s.db.Where("state = ? AND created_at < ? AND source = ? AND (thumbnail_url IS NULL OR thumbnail_url = '' OR thumbnail_url LIKE '/api/v1/videos/%/thumbnail')",
		models.VideoStateProcessing, uploadThreshold, models.VideoSourceUpload).Find(&uploads).Error; err != nil {
		slog.Error("Recovery: Failed to query failed uploads", "error", err)
	} else {
		failedVideos = append(failedVideos, uploads...)
	}

	if len(failedVideos) == 0 {
		return
	}

	slog.Info("Recovery: Found potentially failed videos", "count", len(failedVideos))

	store := buckets.NewFromEnv()

	for _, video := range failedVideos {
		videoKey := fmt.Sprintf("videos/%s/%s", video.TeamID, video.ID)
		if video.Source == models.VideoSourceRecording {
			videoKey += ".mp4"
		}

		exists, err := store.FileExists(ctx, videoKey)
		if err != nil {
			slog.Warn("Recovery: Failed to check file existence",
				"error", err,
				"video_id", video.ID,
				"key", videoKey)
			continue
		}

		if exists {
			slog.Info("Recovery: File exists, retrying processing",
				"video_id", video.ID,
				"team_id", video.TeamID,
				"source", video.Source,
				"key", videoKey)

			s.queueVideoProcessing(video.ID, video.TeamID)
			continue
		}

		s.deleteVideoIfNotFound(ctx, &video)
	}
}

func (s *VideoRecoveryService) findStuckRecordings(ctx context.Context) {
	var stuckRecordings []models.Video
	// Videos stuck in "recording" state for more than 5 minutes
	// This gives LiveKit time to upload the file
	threshold := time.Now().Add(-5 * time.Minute)

	if err := s.db.Where("state = ? AND source = ? AND created_at < ?",
		models.VideoStateRecording, models.VideoSourceRecording, threshold).Find(&stuckRecordings).Error; err != nil {
		slog.Error("Recovery: Failed to query stuck recordings", "error", err)
		return
	}

	if len(stuckRecordings) == 0 {
		return
	}

	slog.Info("Recovery: Found videos stuck in recording state", "count", len(stuckRecordings))

	store := buckets.NewFromEnv()
	maxAttempts := 4
	attemptInterval := 2 * time.Minute

	for _, video := range stuckRecordings {
		// Get the associated CallRecording to find storage path and check if recording has ended
		var recording models.CallRecording
		if err := s.db.Where("video_id = ?", video.ID).First(&recording).Error; err != nil {
			slog.Warn("Recovery: No recording found for video",
				"video_id", video.ID,
				"error", err)
			continue
		}

		// Only process if recording has ended
		// Don't process videos while recording is still in progress
		if recording.Status == "processing" {
			slog.Debug("Recovery: Recording still in progress, skipping",
				"video_id", video.ID,
				"recording_status", recording.Status)
			continue
		}

		// If recording failed, mark video as failed too
		if recording.Status == "failed" {
			slog.Info("Recovery: Recording failed, marking video as failed",
				"video_id", video.ID,
				"recording_status", recording.Status)
			if err := s.db.Model(&video).Update("state", models.VideoStateFailed).Error; err != nil {
				slog.Error("Recovery: Failed to mark video as failed",
					"error", err,
					"video_id", video.ID)
			}
			continue
		}

		// If recording doesn't have storage path yet, it means webhook hasn't arrived
		// Check both the recording's storage path and the expected video path
		possiblePaths := []string{}
		if recording.StoragePath != "" {
			possiblePaths = append(possiblePaths, recording.StoragePath)
		}
		// Also check the expected video path (videos/{teamID}/{videoID}.mp4)
		expectedPath := fmt.Sprintf("videos/%s/%s.mp4", video.TeamID, video.ID)
		possiblePaths = append(possiblePaths, expectedPath)

		fileFound := false
		var foundPath string

		for _, path := range possiblePaths {
			exists, err := store.FileExists(ctx, path)
			if err != nil {
				slog.Warn("Recovery: Failed to check file existence",
					"error", err,
					"video_id", video.ID,
					"path", path)
				continue
			}

			if exists {
				fileFound = true
				foundPath = path
				break
			}
		}

		if fileFound {
			slog.Info("Recovery: File found for stuck recording, transitioning to processing",
				"video_id", video.ID,
				"team_id", video.TeamID,
				"path", foundPath,
				"recording_status", recording.Status)

			// Update recording storage path if it wasn't set, and clear the sdk_failed
			// marker if this recording was salvaged after a StartRecording SDK error
			// (the egress actually ran on LiveKit's side and the file landed in GCS).
			needsSave := false
			if recording.StoragePath == "" {
				recording.StoragePath = foundPath
				needsSave = true
			}
			if recording.Status == "sdk_failed" {
				recording.Status = "completed"
				now := time.Now()
				recording.CompletedAt = &now
				needsSave = true
			}
			if needsSave {
				if err := s.db.Save(&recording).Error; err != nil {
					slog.Error("Recovery: Failed to update recording during salvage",
						"error", err,
						"video_id", video.ID)
				}
			}

			// Transition to processing and start processing
			if err := s.db.Model(&video).Update("state", models.VideoStateProcessing).Error; err != nil {
				slog.Error("Recovery: Failed to update video state to processing",
					"error", err,
					"video_id", video.ID)
				continue
			}

			s.queueVideoProcessing(video.ID, video.TeamID)
			continue
		}

		// File not found - check if we've been trying for too long
		// Calculate how many recovery cycles we've been checking (after initial 5 min wait)
		timeSinceCreation := time.Since(video.CreatedAt)
		initialWaitTime := 5 * time.Minute
		maxWaitTime := initialWaitTime + (attemptInterval * time.Duration(maxAttempts))

		// If video is older than max wait time, mark as failed
		if timeSinceCreation >= maxWaitTime {
			slog.Warn("Recovery: File not found after multiple attempts, deleting video",
				"video_id", video.ID,
				"team_id", video.TeamID,
				"time_since_creation", timeSinceCreation,
				"max_wait_time", maxWaitTime)

			s.deleteVideoIfNotFound(ctx, &video)
		} else {
			// Update UpdatedAt to track that we checked this cycle
			now := time.Now()
			if err := s.db.Model(&video).Update("updated_at", now).Error; err != nil {
				slog.Warn("Recovery: Failed to update video timestamp",
					"error", err,
					"video_id", video.ID)
			} else {
				cyclesChecked := int((timeSinceCreation - initialWaitTime) / attemptInterval)
				slog.Info("Recovery: File not found yet, will retry in next cycle",
					"video_id", video.ID,
					"time_since_creation", timeSinceCreation,
					"cycles_checked", cyclesChecked,
					"max_attempts", maxAttempts)
			}
		}
	}
}

func (s *VideoRecoveryService) queueVideoProcessing(videoID, teamID string) {
	if s.processVideo != nil {
		s.processVideo(videoID, teamID)
		return
	}
	if s.videoWorker != nil {
		s.videoWorker.ProcessVideo(videoID, teamID)
	}
}
