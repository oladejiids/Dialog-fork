package handlers

import (
	"log/slog"
	"net/http"
	"strings"
	"time"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

type LiveKitEgressWebhook struct {
	Event     string                 `json:"event"`
	EgressID  string                 `json:"egress_id"`
	RoomID    string                 `json:"room_id"`
	Status    string                 `json:"status"`
	File      *LiveKitEgressFile     `json:"file,omitempty"`
	Stream    *LiveKitEgressStream   `json:"stream,omitempty"`
	Segments  []LiveKitEgressSegment `json:"segments,omitempty"`
	Error     string                 `json:"error,omitempty"`
	StartedAt int64                  `json:"started_at"`
	EndedAt   int64                  `json:"ended_at"`
}

type LiveKitEgressFile struct {
	Location string `json:"location"`
	Size     int64  `json:"size"`
}

type LiveKitEgressStream struct {
	URL string `json:"url"`
}

type LiveKitEgressSegment struct {
	Location string `json:"location"`
	Size     int64  `json:"size"`
}

func (h *Handler) HandleLiveKitWebhook(c *gin.Context) {
	slog.Info("Webhook endpoint hit", "method", c.Request.Method, "path", c.Request.URL.Path, "content_type", c.ContentType())
	
	var webhook LiveKitEgressWebhook
	if err := c.ShouldBindJSON(&webhook); err != nil {
		slog.Error("Failed to parse webhook payload", "error", err)
		c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid webhook payload"})
		return
	}

	slog.Info("Received LiveKit webhook", "event", webhook.Event, "egress_id", webhook.EgressID, "status", webhook.Status, "room_id", webhook.RoomID)

	if webhook.Event != "egress_ended" {
		slog.Info("Ignoring webhook event", "event", webhook.Event, "egress_id", webhook.EgressID)
		c.JSON(http.StatusOK, gin.H{"message": "Event ignored"})
		return
	}

	var recording models.CallRecording
	if err := h.DB.Where("egress_id = ?", webhook.EgressID).First(&recording).Error; err != nil {
		if err == gorm.ErrRecordNotFound {
			slog.Warn("Recording not found for egress", "egress_id", webhook.EgressID)
			c.JSON(http.StatusOK, gin.H{"message": "Recording not found"})
			return
		}
		slog.Error("Failed to fetch recording", "error", err, "egress_id", webhook.EgressID)
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to fetch recording"})
		return
	}

	if webhook.Status == "EGRESS_COMPLETE" {
		storagePath := ""
		if webhook.File != nil && webhook.File.Location != "" {
			storagePath = extractPathFromGCSURI(webhook.File.Location)
			slog.Info("Extracted storage path from file", "egress_id", webhook.EgressID, "file_location", webhook.File.Location, "storage_path", storagePath, "file_size", webhook.File.Size)
		} else if len(webhook.Segments) > 0 && webhook.Segments[0].Location != "" {
			storagePath = extractPathFromGCSURI(webhook.Segments[0].Location)
			slog.Info("Extracted storage path from segment", "egress_id", webhook.EgressID, "segment_location", webhook.Segments[0].Location, "storage_path", storagePath, "segment_size", webhook.Segments[0].Size)
		} else {
			slog.Warn("No file or segments in webhook", "egress_id", webhook.EgressID, "file", webhook.File, "segments_count", len(webhook.Segments))
		}

		if storagePath == "" {
			slog.Error("No storage path in webhook", "egress_id", webhook.EgressID, "file", webhook.File, "segments", webhook.Segments)
			recording.Status = "failed"
			h.DB.Save(&recording)
			c.JSON(http.StatusOK, gin.H{"message": "No storage path found"})
			return
		}

		now := time.Now()
		recording.Status = "completed"
		recording.StoragePath = storagePath
		recording.CompletedAt = &now

		if err := h.DB.Save(&recording).Error; err != nil {
			slog.Error("Failed to update recording", "error", err, "recording_id", recording.ID)
			c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to update recording"})
			return
		}

		slog.Info("Recording completed, triggering copy worker", "recording_id", recording.ID, "storage_path", storagePath)

		if h.RecordingCopyWorker != nil {
			h.RecordingCopyWorker.CopyRecording(recording.ID)
		} else {
			slog.Warn("Recording copy worker not initialized")
		}

		c.JSON(http.StatusOK, gin.H{"message": "Webhook processed"})
	} else if webhook.Status == "EGRESS_FAILED" || webhook.Status == "EGRESS_ABORTED" {
		slog.Error("Recording failed",
			"egress_id", webhook.EgressID,
			"status", webhook.Status,
			"error", webhook.Error,
			"recording_id", recording.ID,
			"room_id", webhook.RoomID,
			"started_at", webhook.StartedAt,
			"ended_at", webhook.EndedAt)

		recording.Status = "failed"
		if err := h.DB.Save(&recording).Error; err != nil {
			slog.Error("Failed to update recording status", "error", err, "recording_id", recording.ID)
		}
		c.JSON(http.StatusOK, gin.H{"message": "Recording failed"})
	} else {
		slog.Info("Unknown egress status", "status", webhook.Status, "egress_id", webhook.EgressID)
		c.JSON(http.StatusOK, gin.H{"message": "Unknown status"})
	}
}

func extractPathFromGCSURI(uri string) string {
	if strings.HasPrefix(uri, "gs://") {
		parts := strings.SplitN(strings.TrimPrefix(uri, "gs://"), "/", 2)
		if len(parts) == 2 {
			return parts[1]
		}
	}
	if strings.HasPrefix(uri, "s3://") {
		parts := strings.SplitN(strings.TrimPrefix(uri, "s3://"), "/", 2)
		if len(parts) == 2 {
			return parts[1]
		}
	}
	return uri
}
