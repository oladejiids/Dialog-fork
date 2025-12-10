package handlers

import (
	"bytes"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"os"
	"strings"
	"time"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/gin-gonic/gin"
	"github.com/livekit/protocol/auth"
	"github.com/livekit/protocol/webhook"
	"gorm.io/gorm"
)

type LiveKitEgressWebhook struct {
	Event      string             `json:"event"`
	EgressInfo *LiveKitEgressInfo `json:"egressInfo"`
	Room       *LiveKitRoom       `json:"room,omitempty"`
}

type LiveKitEgressInfo struct {
	EgressID  string                 `json:"egressId"`
	RoomID    string                 `json:"roomId"`
	Status    string                 `json:"status"`
	File      *LiveKitEgressFile     `json:"file,omitempty"`
	Stream    *LiveKitEgressStream   `json:"stream,omitempty"`
	Segments  []LiveKitEgressSegment `json:"segments,omitempty"`
	Error     string                 `json:"error,omitempty"`
	StartedAt int64                  `json:"startedAt,string"`
	EndedAt   int64                  `json:"endedAt,string"`
}

type LiveKitRoom struct {
	Name string `json:"name"`
	SID  string `json:"sid"`
}

type LiveKitEgressFile struct {
	Location string `json:"location"`
	Size     int64  `json:"size,string"`
}

type LiveKitEgressStream struct {
	URL string `json:"url"`
}

type LiveKitEgressSegment struct {
	Location string `json:"location"`
	Size     int64  `json:"size,string"`
}

func (h *Handler) HandleLiveKitWebhook(c *gin.Context) {
	

	body, err := io.ReadAll(c.Request.Body)
	if err != nil {
		slog.Error("Failed to read webhook body", "error", err)
		c.JSON(http.StatusBadRequest, gin.H{"error": "Failed to read request body"})
		return
	}
	c.Request.Body = io.NopCloser(bytes.NewBuffer(body))
	
	authHeader := c.GetHeader("Authorization")
	

	apiKey := os.Getenv("LIVEKIT_API_KEY")
	apiSecret := os.Getenv("LIVEKIT_API_SECRET")
	
	if apiKey == "" || apiSecret == "" {
		slog.Error("LIVEKIT_API_KEY or LIVEKIT_API_SECRET not configured")
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Server configuration error"})
		return
	}
	

	authProvider := auth.NewSimpleKeyProvider(apiKey, apiSecret)
	event, err := webhook.ReceiveWebhookEvent(c.Request, authProvider)
	if err != nil {
		slog.Warn("Webhook authentication failed",
			"error", err,
			"ip", c.ClientIP(),
			"auth_header_prefix", authHeader[:min(30, len(authHeader))])
		c.JSON(http.StatusUnauthorized, gin.H{"error": "Unauthorized"})
		return
	}
	

	

	var webhookData LiveKitEgressWebhook
	if err := json.Unmarshal(body, &webhookData); err != nil {
		slog.Error("Failed to parse webhook payload", "error", err)
		c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid webhook payload"})
		return
	}

	egressID := ""
	status := ""

	if webhookData.EgressInfo != nil {
		egressID = webhookData.EgressInfo.EgressID
		status = webhookData.EgressInfo.Status
	}



	if webhookData.Event != "egress_ended" {
		slog.Info("Ignoring webhook event (not egress_ended)", "event", webhookData.Event)
		c.JSON(http.StatusOK, gin.H{"message": "Event ignored"})
		return
	}

	if webhookData.EgressInfo == nil {
		slog.Error("Received egress_ended but EgressInfo is nil")
		c.JSON(http.StatusBadRequest, gin.H{"error": "Missing egressInfo"})
		return
	}

	var recording models.CallRecording
	if err := h.DB.Where("egress_id = ?", egressID).First(&recording).Error; err != nil {
		if err == gorm.ErrRecordNotFound {
		slog.Warn("Recording not found in DB", "egress_id", egressID)
			c.JSON(http.StatusOK, gin.H{"message": "Recording not found"})
			return
		}
		slog.Error("DB error fetching recording", "error", err, "egress_id", egressID)
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to fetch recording"})
		return
	}
	slog.Info("Recording found", "recording_id", recording.ID, "video_id", recording.VideoID)

	if status == "EGRESS_COMPLETE" {
		storagePath := ""
		info := webhookData.EgressInfo
		
		if info.File != nil && info.File.Location != "" {
			storagePath = extractPathFromGCSURI(info.File.Location)
		} else if len(info.Segments) > 0 && info.Segments[0].Location != "" {
			storagePath = extractPathFromGCSURI(info.Segments[0].Location)
		} else {
			slog.Warn("No file/segment location found in webhook")
		}

		if storagePath == "" {
			slog.Error("Create failed: No storage path derived")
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
			slog.Error("Failed to update recording status", "error", err)
			c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to update recording"})
			return
		}

		// Zero-copy flow: process video if VideoID is linked
		if recording.VideoID != nil && *recording.VideoID != "" {
			var video models.Video
			if err := h.DB.First(&video, "id = ?", *recording.VideoID).Error; err != nil {
				slog.Error("Failed to find video record", "error", err, "video_id", *recording.VideoID)
			} else {
				video.State = models.VideoStateProcessing
				
				if info.File != nil {
					size := info.File.Size
					video.FileSizeBytes = &size
				}
				
				if info.EndedAt > info.StartedAt {
					durationNs := info.EndedAt - info.StartedAt
					duration := float64(durationNs) / 1e9
					video.DurationSec = &duration
				}
				
				if err := h.DB.Save(&video).Error; err != nil {
					slog.Error("Failed to update video state", "error", err)
				} else {
					h.VideoWorker.ProcessVideo(video.ID, recording.TeamID)
				}
			}
		}

		c.JSON(http.StatusOK, gin.H{"message": "Webhook processed"})
	} else if status == "EGRESS_FAILED" || status == "EGRESS_ABORTED" {
		slog.Error("Webhook reported FAILURE", "status", status, "error", webhookData.EgressInfo.Error)
		recording.Status = "failed"
		h.DB.Save(&recording)
		c.JSON(http.StatusOK, gin.H{"message": "Recording failed"})
	} else {
		slog.Info("Unhandled status", "status", status)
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
