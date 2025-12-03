package workers

import (
	"context"
	"fmt"
	"log/slog"
	"time"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/buckets"
	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/google/uuid"
	"gorm.io/gorm"
)

type RecordingCopyWorker struct {
	db    *gorm.DB
	store buckets.ObjectStore
}

func NewRecordingCopyWorker(db *gorm.DB, store buckets.ObjectStore) *RecordingCopyWorker {
	return &RecordingCopyWorker{
		db:    db,
		store: store,
	}
}

func (w *RecordingCopyWorker) CopyRecording(recordingID uuid.UUID) {
	go func() {
		logger := slog.With("recording_id", recordingID)

		var recording models.CallRecording
		if err := w.db.Where("id = ?", recordingID).First(&recording).Error; err != nil {
			if err == gorm.ErrRecordNotFound {
				logger.Error("Recording not found")
				return
			}
			logger.Error("Failed to fetch recording", "error", err)
			return
		}

		if recording.CopyStatus == "completed" {
			logger.Info("Recording already copied")
			return
		}

		if recording.StoragePath == "" {
			logger.Error("Recording storage path is empty")
			w.updateCopyStatus(recordingID, "failed", "Storage path is empty")
			return
		}

		teamID := recording.TeamID
		if teamID == "" {
			logger.Error("Recording has no team ID", "recording_id", recordingID)
			w.updateCopyStatus(recordingID, "failed", "Recording has no team ID")
			return
		}

		videoID := uuid.New().String()
		if recording.VideoID != nil && *recording.VideoID != "" {
			videoID = *recording.VideoID
		}

		targetKey := fmt.Sprintf("videos/%s/%s", teamID, videoID)
		sourceKey := recording.StoragePath

		logger.Info("Starting server-side copy", "source", sourceKey, "target", targetKey)

		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Minute)
		defer cancel()

		if err := w.store.Copy(ctx, sourceKey, targetKey); err != nil {
			logger.Error("Failed to copy recording", "error", err, "source", sourceKey, "target", targetKey)
			w.updateCopyStatus(recordingID, "failed", fmt.Sprintf("Copy failed: %v", err))
			return
		}

		logger.Info("Recording copied successfully", "target", targetKey)

		recording.StoragePath = targetKey
		recording.CopyStatus = "completed"
		videoIDPtr := videoID
		recording.VideoID = &videoIDPtr

		if err := w.db.Save(&recording).Error; err != nil {
			logger.Error("Failed to update recording", "error", err)
			return
		}

		logger.Info("Recording copy completed", "video_id", videoID)
	}()
}

func (w *RecordingCopyWorker) updateCopyStatus(recordingID uuid.UUID, status, errorMsg string) {
	recording := models.CallRecording{
		ID:         recordingID,
		CopyStatus: status,
	}
	if err := w.db.Model(&recording).Update("copy_status", status).Error; err != nil {
		slog.Error("Failed to update copy status", "error", err, "recording_id", recordingID, "status", status)
	}
	if errorMsg != "" {
		slog.Error("Recording copy error", "recording_id", recordingID, "error", errorMsg)
	}
}
