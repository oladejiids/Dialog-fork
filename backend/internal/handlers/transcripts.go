package handlers

import (
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"strings"
	"time"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/IDS-Company/Ascents-Dialog/backend/internal/services"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/gorm"
)

type TranscriptWebhookPayload struct {
	CallID       string                     `json:"call_id"`
	TranscriptID string                     `json:"transcript_id"`
	Event        string                     `json:"event"`
	Segment      *TranscriptSegmentPayload  `json:"segment,omitempty"`
	Segments     []TranscriptSegmentPayload `json:"segments,omitempty"`
	Error        string                     `json:"error,omitempty"`
}

type TranscriptSegmentPayload struct {
	ParticipantIdentity *string  `json:"participant_identity,omitempty"`
	SpeakerID           *string  `json:"speaker_id,omitempty"`
	SpeakerName         *string  `json:"speaker_name,omitempty"`
	Text                string   `json:"text"`
	StartTimeMs         int64    `json:"start_time_ms"`
	EndTimeMs           int64    `json:"end_time_ms"`
	Confidence          *float64 `json:"confidence,omitempty"`
	IsFinal             bool     `json:"is_final"`
	Words               *string  `json:"words,omitempty"`
}

// @Summary Receive transcript webhook from transcription agent
// @Description Webhook endpoint to receive real-time transcription data from Python agent
// @Tags Transcripts
// @Accept json
// @Produce json
// @Param payload body TranscriptWebhookPayload true "Transcript webhook payload"
// @Success 200 {object} map[string]string
// @Failure 400 {object} ErrorEnvelope
// @Failure 404 {object} ErrorEnvelope
// @Failure 500 {object} ErrorEnvelope
// @Router /webhooks/livekit/transcripts [post]
func (h *Handler) HandleTranscriptWebhook(c *gin.Context) {
	// Verify webhook secret if configured
	expectedSecret := os.Getenv("TRANSCRIPTION_WEBHOOK_SECRET")
	if expectedSecret != "" {
		receivedSecret := c.GetHeader("X-Webhook-Secret")
		if receivedSecret != expectedSecret {
			slog.Warn("Transcript webhook secret mismatch",
				"ip", c.ClientIP(),
				"received", receivedSecret != "",
				"expected_set", expectedSecret != "")
			respondError(c, http.StatusUnauthorized, "Unauthorized")
			return
		}
	}

	var payload TranscriptWebhookPayload

	if err := c.ShouldBindJSON(&payload); err != nil {
		slog.Error("Failed to parse transcript webhook", "error", err)
		respondError(c, http.StatusBadRequest, "Invalid payload")
		return
	}

	slog.Info("Received transcript webhook",
		"event", payload.Event,
		"call_id", payload.CallID,
		"transcript_id", payload.TranscriptID)

	switch payload.Event {
	case "started":
		h.handleTranscriptStarted(c, &payload)
	case "segment":
		h.handleTranscriptSegment(c, &payload)
	case "segments":
		h.handleTranscriptSegmentsBatch(c, &payload)
	case "completed":
		h.handleTranscriptCompleted(c, &payload)
	case "error":
		h.handleTranscriptError(c, &payload)
	default:
		slog.Warn("Unknown transcript event", "event", payload.Event)
		c.JSON(http.StatusOK, gin.H{"message": "Unknown event"})
	}
}

func (h *Handler) handleTranscriptStarted(c *gin.Context, payload *TranscriptWebhookPayload) {
	// The call_id from the agent is actually the room_name (UUID)
	// We need to look up the call by room_name, not by id
	var call models.Call
	if err := h.DB.Where("room_name = ?", payload.CallID).First(&call).Error; err != nil {
		slog.Error("Call not found for transcript", "room_name", payload.CallID, "error", err)
		respondError(c, http.StatusNotFound, "Call not found")
		return
	}

	callID := call.ID

	// Use the transcript_id from the agent if it's a valid UUID
	transcriptID, err := uuid.Parse(payload.TranscriptID)
	if err != nil {
		slog.Error("Invalid transcript ID from agent", "transcript_id", payload.TranscriptID, "error", err)
		respondError(c, http.StatusBadRequest, "Invalid transcript ID")
		return
	}

	// Check if transcript already exists (in case of reconnection)
	var existingTranscript models.Transcript
	if err := h.DB.Where("id = ?", transcriptID).First(&existingTranscript).Error; err == nil {
		// Transcript already exists, just update the call reference and ensure it's active
		if err := h.DB.Model(&models.Call{}).
			Where("id = ?", callID).
			Update("transcript_id", transcriptID).Error; err != nil {
			slog.Error("Failed to update call with transcript_id", "error", err)
		}
		// Update transcript status to active if it was completed/failed
		if existingTranscript.Status != "active" {
			h.DB.Model(&existingTranscript).Update("status", "active")
		}
		slog.Info("Transcript already exists, reusing", "transcript_id", transcriptID, "call_id", payload.CallID)
		c.JSON(http.StatusOK, gin.H{
			"message":       "Transcript started",
			"transcript_id": transcriptID,
		})
		return
	}

	// Create new transcript with the agent's transcript_id
	transcriptService := h.getTranscriptService()
	transcript, err := transcriptService.StartTranscriptWithID(callID, transcriptID, "en")
	if err != nil {
		slog.Error("Failed to start transcript", "error", err)
		respondError(c, http.StatusInternalServerError, "Failed to start transcript")
		return
	}

	slog.Info("Transcript started", "transcript_id", transcript.ID, "call_id", payload.CallID)
	c.JSON(http.StatusOK, gin.H{
		"message":       "Transcript started",
		"transcript_id": transcript.ID,
	})
}

func (h *Handler) handleTranscriptSegment(c *gin.Context, payload *TranscriptWebhookPayload) {
	if payload.Segment == nil {
		respondError(c, http.StatusBadRequest, "Missing segment data")
		return
	}

	transcriptID, err := uuid.Parse(payload.TranscriptID)
	if err != nil {
		slog.Error("Invalid transcript ID", "transcript_id", payload.TranscriptID)
		respondError(c, http.StatusBadRequest, "Invalid transcript ID")
		return
	}

	// Look up call by room_name (payload.CallID is actually room_name)
	var call models.Call
	if err := h.DB.Where("room_name = ?", payload.CallID).First(&call).Error; err != nil {
		slog.Error("Call not found", "room_name", payload.CallID, "error", err)
		respondError(c, http.StatusNotFound, "Call not found")
		return
	}
	callID := call.ID

	var maxSeq int
	h.DB.Model(&models.TranscriptSegment{}).
		Where("transcript_id = ?", transcriptID).
		Select("COALESCE(MAX(sequence_number), 0)").
		Scan(&maxSeq)

	segment := &models.TranscriptSegment{
		TranscriptID:        transcriptID,
		CallID:              callID,
		ParticipantIdentity: payload.Segment.ParticipantIdentity,
		SpeakerID:           payload.Segment.SpeakerID,
		SpeakerName:         payload.Segment.SpeakerName,
		Text:                payload.Segment.Text,
		StartTimeMs:         payload.Segment.StartTimeMs,
		EndTimeMs:           payload.Segment.EndTimeMs,
		DurationMs:          payload.Segment.EndTimeMs - payload.Segment.StartTimeMs,
		Confidence:          payload.Segment.Confidence,
		IsFinal:             payload.Segment.IsFinal,
		Words:               payload.Segment.Words,
		SequenceNumber:      maxSeq + 1,
	}

	transcriptService := h.getTranscriptService()
	if err := transcriptService.AddSegment(c.Request.Context(), segment); err != nil {
		slog.Error("Failed to add transcript segment", "error", err)
		respondError(c, http.StatusInternalServerError, "Failed to add segment")
		return
	}

	// Broadcast transcript segment to all participants via LiveKit Data Channel
	if h.LiveKit != nil {
		transcriptData := map[string]interface{}{
			"type":           "transcript",
			"id":             fmt.Sprintf("transcript-%s", segment.ID.String()),
			"segmentId":      segment.ID.String(),
			"text":           segment.Text,
			"speakerName":    segment.SpeakerName,
			"startTimeMs":    segment.StartTimeMs,
			"endTimeMs":      segment.EndTimeMs,
			"sequenceNumber": segment.SequenceNumber,
			"isFinal":        segment.IsFinal,
			"createdAt":      segment.CreatedAt.Format(time.RFC3339),
		}
		if segment.ParticipantIdentity != nil {
			transcriptData["participantIdentity"] = *segment.ParticipantIdentity
		}
		if segment.Confidence != nil {
			transcriptData["confidence"] = *segment.Confidence
		}
		if segment.UserID != nil {
			transcriptData["userId"] = segment.UserID.String()
		}

		payload, err := json.Marshal(transcriptData)
		if err != nil {
			slog.Error("Failed to marshal transcript segment", "error", err)
		} else {
			textPreview := segment.Text
			if len(textPreview) > 30 {
				textPreview = textPreview[:30] + "..."
			}
			slog.Debug("Broadcasting transcript segment via LiveKit",
				"room", call.RoomName,
				"segment_id", segment.ID,
				"virtual_id", transcriptData["id"],
				"text", textPreview,
				"start_time_ms", segment.StartTimeMs,
				"sequence", segment.SequenceNumber,
			)
			if err := h.LiveKit.PublishData(call.RoomName, payload); err != nil {
				slog.Warn("Failed to broadcast transcript segment", "error", err, "room", call.RoomName)
			}
		}
	}

	slog.Debug("Transcript segment added",
		"transcript_id", payload.TranscriptID,
		"sequence", segment.SequenceNumber,
		"speaker", segment.SpeakerName)

	c.JSON(http.StatusOK, gin.H{"message": "Segment added"})
}

func (h *Handler) handleTranscriptSegmentsBatch(c *gin.Context, payload *TranscriptWebhookPayload) {
	if len(payload.Segments) == 0 {
		respondError(c, http.StatusBadRequest, "No segments provided")
		return
	}

	transcriptID, err := uuid.Parse(payload.TranscriptID)
	if err != nil {
		slog.Error("Invalid transcript ID", "transcript_id", payload.TranscriptID)
		respondError(c, http.StatusBadRequest, "Invalid transcript ID")
		return
	}

	// Look up call by room_name (payload.CallID is actually room_name)
	var call models.Call
	if err := h.DB.Where("room_name = ?", payload.CallID).First(&call).Error; err != nil {
		slog.Error("Call not found", "room_name", payload.CallID, "error", err)
		respondError(c, http.StatusNotFound, "Call not found")
		return
	}
	callID := call.ID

	var maxSeq int
	h.DB.Model(&models.TranscriptSegment{}).
		Where("transcript_id = ?", transcriptID).
		Select("COALESCE(MAX(sequence_number), 0)").
		Scan(&maxSeq)

	segments := make([]models.TranscriptSegment, len(payload.Segments))
	for i, seg := range payload.Segments {
		segments[i] = models.TranscriptSegment{
			TranscriptID:        transcriptID,
			CallID:              callID,
			ParticipantIdentity: seg.ParticipantIdentity,
			SpeakerID:           seg.SpeakerID,
			SpeakerName:         seg.SpeakerName,
			Text:                seg.Text,
			StartTimeMs:         seg.StartTimeMs,
			EndTimeMs:           seg.EndTimeMs,
			DurationMs:          seg.EndTimeMs - seg.StartTimeMs,
			Confidence:          seg.Confidence,
			IsFinal:             seg.IsFinal,
			Words:               seg.Words,
			SequenceNumber:      maxSeq + i + 1,
		}
	}

	transcriptService := h.getTranscriptService()
	if err := transcriptService.AddSegmentsBatch(c.Request.Context(), segments); err != nil {
		slog.Error("Failed to add transcript segments batch", "error", err)
		respondError(c, http.StatusInternalServerError, "Failed to add segments")
		return
	}

	slog.Info("Transcript segments batch added",
		"transcript_id", payload.TranscriptID,
		"count", len(segments))

	c.JSON(http.StatusOK, gin.H{
		"message": "Segments added",
		"count":   len(segments),
	})
}

func (h *Handler) handleTranscriptCompleted(c *gin.Context, payload *TranscriptWebhookPayload) {
	transcriptID, err := uuid.Parse(payload.TranscriptID)
	if err != nil {
		slog.Error("Invalid transcript ID", "transcript_id", payload.TranscriptID)
		respondError(c, http.StatusBadRequest, "Invalid transcript ID")
		return
	}

	transcriptService := h.getTranscriptService()
	if err := transcriptService.CompleteTranscript(transcriptID); err != nil {
		slog.Error("Failed to complete transcript", "error", err)
		respondError(c, http.StatusInternalServerError, "Failed to complete transcript")
		return
	}

	slog.Info("Transcript completed", "transcript_id", payload.TranscriptID)
	c.JSON(http.StatusOK, gin.H{"message": "Transcript completed"})
}

func (h *Handler) handleTranscriptError(c *gin.Context, payload *TranscriptWebhookPayload) {
	slog.Error("Transcript error reported",
		"transcript_id", payload.TranscriptID,
		"error", payload.Error)

	transcriptID, err := uuid.Parse(payload.TranscriptID)
	if err == nil {
		h.DB.Model(&models.Transcript{}).
			Where("id = ?", transcriptID).
			Updates(map[string]interface{}{
				"status":     "failed",
				"updated_at": time.Now(),
			})
	}

	c.JSON(http.StatusOK, gin.H{"message": "Error logged"})
}

// @Summary Get call transcript
// @Description Retrieve the complete transcript for a call including all segments
// @Tags Transcripts
// @Accept json
// @Produce json
// @Param id path string true "Call ID"
// @Success 200 {object} models.Transcript
// @Failure 404 {object} ErrorEnvelope
// @Failure 500 {object} ErrorEnvelope
// @Router /calls/{id}/transcript [get]
func (h *Handler) GetCallTranscript(c *gin.Context) {
	callID, err := uuid.Parse(c.Param("id"))
	if err != nil {
		respondError(c, http.StatusBadRequest, "Invalid call ID")
		return
	}

	transcriptService := h.getTranscriptService()
	transcript, err := transcriptService.GetCallTranscript(callID)
	if err != nil {
		if err == gorm.ErrRecordNotFound {
			respondError(c, http.StatusNotFound, "Transcript not found")
			return
		}
		slog.Error("Failed to get transcript", "error", err)
		respondError(c, http.StatusInternalServerError, "Failed to get transcript")
		return
	}

	c.JSON(http.StatusOK, transcript)
}

// @Summary Export call transcript
// @Description Export transcript in various formats (text, srt, json)
// @Tags Transcripts
// @Accept json
// @Produce plain
// @Param id path string true "Call ID"
// @Param format query string false "Export format (text, srt, json)" default(text)
// @Success 200 {string} string "Transcript content"
// @Failure 400 {object} ErrorEnvelope
// @Failure 404 {object} ErrorEnvelope
// @Failure 500 {object} ErrorEnvelope
// @Router /calls/{id}/transcript/export [get]
func (h *Handler) ExportCallTranscript(c *gin.Context) {
	callID, err := uuid.Parse(c.Param("id"))
	if err != nil {
		respondError(c, http.StatusBadRequest, "Invalid call ID")
		return
	}

	format := c.DefaultQuery("format", "text")

	transcriptService := h.getTranscriptService()
	transcript, err := transcriptService.GetCallTranscript(callID)
	if err != nil {
		if err == gorm.ErrRecordNotFound {
			respondError(c, http.StatusNotFound, "Transcript not found")
			return
		}
		slog.Error("Failed to get transcript", "error", err)
		respondError(c, http.StatusInternalServerError, "Failed to get transcript")
		return
	}

	var output string
	var contentType string
	var filename string

	switch format {
	case "srt":
		output, err = transcriptService.ExportAsSRT(transcript.ID)
		contentType = "text/plain"
		filename = fmt.Sprintf("transcript_%s.srt", callID)
	case "text":
		output, err = transcriptService.ExportAsText(transcript.ID)
		contentType = "text/plain"
		filename = fmt.Sprintf("transcript_%s.txt", callID)
	case "json":
		c.JSON(http.StatusOK, transcript)
		return
	default:
		respondError(c, http.StatusBadRequest, "Invalid format")
		return
	}

	if err != nil {
		slog.Error("Failed to export transcript", "error", err, "format", format)
		respondError(c, http.StatusInternalServerError, "Failed to export transcript")
		return
	}

	c.Header("Content-Type", contentType)
	c.Header("Content-Disposition", fmt.Sprintf("attachment; filename=%s", filename))
	c.String(http.StatusOK, output)
}

func (h *Handler) getTranscriptService() *services.TranscriptService {
	return services.NewTranscriptService(h.DB)
}

// resolveLockCallUUID normalizes lock payload call identifiers.
// Some agents send room_name in call_id; resolve via room_name when needed.
func (h *Handler) resolveLockCallUUID(callIDRaw, roomName string) (uuid.UUID, error) {
	if parsed, err := uuid.Parse(callIDRaw); err == nil {
		var call models.Call
		if err := h.DB.Select("id").Where("id = ?", parsed).First(&call).Error; err == nil {
			return call.ID, nil
		}
	}

	if strings.TrimSpace(roomName) != "" {
		var call models.Call
		if err := h.DB.Select("id").Where("room_name = ?", roomName).First(&call).Error; err == nil {
			return call.ID, nil
		}
	}

	return uuid.Nil, fmt.Errorf("call not found for call_id=%q room_name=%q", callIDRaw, roomName)
}

// AcquireTranscriptionLock acquires a lock for a transcription agent to prevent duplicates
// @Summary Acquire transcription agent lock
// @Description Acquires a distributed lock to prevent multiple transcription agents from working on the same call
// @Tags Transcripts
// @Accept json
// @Produce json
// @Param payload body map[string]string true "Lock request (call_id, room_name, agent_identity)"
// @Success 200 {object} map[string]interface{}
// @Failure 400 {object} ErrorEnvelope
// @Failure 409 {object} ErrorEnvelope "Lock already held by another agent"
// @Failure 500 {object} ErrorEnvelope
// @Router /webhooks/livekit/transcripts/lock/acquire [post]
func (h *Handler) AcquireTranscriptionLock(c *gin.Context) {
	expectedSecret := os.Getenv("TRANSCRIPTION_WEBHOOK_SECRET")
	if expectedSecret != "" {
		receivedSecret := c.GetHeader("X-Webhook-Secret")
		if receivedSecret != expectedSecret {
			slog.Warn("Transcription lock acquire secret mismatch",
				"ip", c.ClientIP(),
				"received", receivedSecret != "",
				"expected_set", expectedSecret != "")
			respondError(c, http.StatusUnauthorized, "Unauthorized")
			return
		}
	}

	var req struct {
		CallID        string `json:"call_id" binding:"required"`
		RoomName      string `json:"room_name" binding:"required"`
		AgentIdentity string `json:"agent_identity" binding:"required"`
	}

	if err := c.ShouldBindJSON(&req); err != nil {
		respondError(c, http.StatusBadRequest, fmt.Sprintf("Invalid request: %v", err))
		return
	}

	callUUID, err := h.resolveLockCallUUID(req.CallID, req.RoomName)
	if err != nil {
		slog.Warn("Transcription lock acquire call resolution failed",
			"call_id", req.CallID,
			"room_name", req.RoomName,
			"error", err)
		respondError(c, http.StatusBadRequest, "Invalid call_id or room_name")
		return
	}
	resolvedCallID := callUUID.String()

	// Use Redis lock service if available, otherwise fall back to database
	if h.RedisLockService != nil {
		acquired, err := h.RedisLockService.AcquireTranscriptionLock(
			c.Request.Context(),
			req.RoomName,
			req.AgentIdentity,
			30*time.Minute,
		)

		if err != nil {
			if strings.Contains(err.Error(), "lock held by") {
				existingAgent := strings.TrimPrefix(err.Error(), "lock held by ")
				slog.Warn("Transcription lock already held",
					"call_id", resolvedCallID,
					"room_name", req.RoomName,
					"existing_agent", existingAgent,
					"requesting_agent", req.AgentIdentity)
				c.JSON(http.StatusConflict, gin.H{
					"error":          "Transcription agent lock already held",
					"existing_agent": existingAgent,
				})
				return
			}
			slog.Error("Failed to acquire Redis lock", "error", err)
			respondError(c, http.StatusInternalServerError, "Failed to acquire lock")
			return
		}

		if !acquired {
			c.JSON(http.StatusConflict, gin.H{
				"error": "Transcription agent lock already held",
			})
			return
		}

		slog.Info("Transcription lock acquired (Redis)",
			"call_id", resolvedCallID,
			"room_name", req.RoomName,
			"agent_identity", req.AgentIdentity)

		c.JSON(http.StatusOK, gin.H{
			"acquired":       true,
			"agent_identity": req.AgentIdentity,
		})
		return
	}

	// Fallback to database lock if Redis is unavailable
	now := time.Now()
	if err := h.DB.Where("expires_at < ?", now).Delete(&models.TranscriptionAgentLock{}).Error; err != nil {
		slog.Warn("Failed to clean up expired locks", "error", err)
	}

	var existingLock models.TranscriptionAgentLock
	err = h.DB.Where("call_id = ? AND room_name = ?", callUUID, req.RoomName).
		Where("released_at IS NULL").
		Where("expires_at > ?", now).
		First(&existingLock).Error

	if err == nil {
		if existingLock.AgentIdentity == req.AgentIdentity {
			existingLock.ExpiresAt = time.Now().Add(30 * time.Minute)
			if err := h.DB.Save(&existingLock).Error; err != nil {
				slog.Error("Failed to extend lock", "error", err, "call_id", resolvedCallID)
				respondError(c, http.StatusInternalServerError, "Failed to extend lock")
				return
			}
			c.JSON(http.StatusOK, gin.H{
				"acquired":       true,
				"lock_id":        existingLock.ID.String(),
				"expires_at":     existingLock.ExpiresAt,
				"agent_identity": existingLock.AgentIdentity,
			})
			return
		}

		slog.Warn("Transcription lock already held",
			"call_id", resolvedCallID,
			"room_name", req.RoomName,
			"existing_agent", existingLock.AgentIdentity,
			"requesting_agent", req.AgentIdentity)
		c.JSON(http.StatusConflict, gin.H{
			"error":          "Transcription agent lock already held",
			"existing_agent": existingLock.AgentIdentity,
			"expires_at":     existingLock.ExpiresAt,
		})
		return
	}

	if err != gorm.ErrRecordNotFound {
		slog.Error("Database error checking lock", "error", err, "call_id", resolvedCallID)
		respondError(c, http.StatusInternalServerError, "Database error")
		return
	}

	lock := models.TranscriptionAgentLock{
		CallID:        callUUID,
		RoomName:      req.RoomName,
		AgentIdentity: req.AgentIdentity,
		AcquiredAt:    time.Now(),
		ExpiresAt:     time.Now().Add(30 * time.Minute),
	}

	if err := h.DB.Create(&lock).Error; err != nil {
		slog.Error("Failed to create transcription lock", "error", err, "call_id", resolvedCallID)
		respondError(c, http.StatusInternalServerError, "Failed to acquire lock")
		return
	}

	slog.Info("Transcription lock acquired (database fallback)",
		"call_id", resolvedCallID,
		"room_name", req.RoomName,
		"agent_identity", req.AgentIdentity,
		"lock_id", lock.ID.String())

	c.JSON(http.StatusOK, gin.H{
		"acquired":       true,
		"lock_id":        lock.ID.String(),
		"expires_at":     lock.ExpiresAt,
		"agent_identity": lock.AgentIdentity,
	})
}

// ReleaseTranscriptionLock releases a lock for a transcription agent
// @Summary Release transcription agent lock
// @Description Releases a distributed lock when transcription is complete
// @Tags Transcripts
// @Accept json
// @Produce json
// @Param payload body map[string]string true "Lock release request (call_id, room_name, agent_identity, lock_id)"
// @Success 200 {object} map[string]string
// @Failure 400 {object} ErrorEnvelope
// @Failure 404 {object} ErrorEnvelope
// @Failure 500 {object} ErrorEnvelope
// @Router /webhooks/livekit/transcripts/lock/release [post]
func (h *Handler) ReleaseTranscriptionLock(c *gin.Context) {
	expectedSecret := os.Getenv("TRANSCRIPTION_WEBHOOK_SECRET")
	if expectedSecret != "" {
		receivedSecret := c.GetHeader("X-Webhook-Secret")
		if receivedSecret != expectedSecret {
			slog.Warn("Transcription lock release secret mismatch",
				"ip", c.ClientIP(),
				"received", receivedSecret != "",
				"expected_set", expectedSecret != "")
			respondError(c, http.StatusUnauthorized, "Unauthorized")
			return
		}
	}

	var req struct {
		CallID        string `json:"call_id" binding:"required"`
		RoomName      string `json:"room_name" binding:"required"`
		AgentIdentity string `json:"agent_identity" binding:"required"`
		LockID        string `json:"lock_id,omitempty"`
	}

	if err := c.ShouldBindJSON(&req); err != nil {
		respondError(c, http.StatusBadRequest, fmt.Sprintf("Invalid request: %v", err))
		return
	}

	callUUID, err := h.resolveLockCallUUID(req.CallID, req.RoomName)
	if err != nil {
		slog.Warn("Transcription lock release call resolution failed",
			"call_id", req.CallID,
			"room_name", req.RoomName,
			"error", err)
		respondError(c, http.StatusBadRequest, "Invalid call_id or room_name")
		return
	}
	resolvedCallID := callUUID.String()

	// Use Redis lock service if available, otherwise fall back to database
	if h.RedisLockService != nil {
		err := h.RedisLockService.ReleaseTranscriptionLock(
			c.Request.Context(),
			req.RoomName,
			req.AgentIdentity,
		)

		if err != nil {
			if strings.Contains(err.Error(), "lock not held by this agent") {
				slog.Warn("Transcription lock not found for release (Redis)",
					"call_id", resolvedCallID,
					"room_name", req.RoomName,
					"agent_identity", req.AgentIdentity)
				c.JSON(http.StatusOK, gin.H{"message": "Lock not found (may already be released)"})
				return
			}
			slog.Error("Failed to release Redis lock", "error", err)
			respondError(c, http.StatusInternalServerError, "Failed to release lock")
			return
		}

		slog.Info("Transcription lock released (Redis)",
			"call_id", resolvedCallID,
			"room_name", req.RoomName,
			"agent_identity", req.AgentIdentity)

		c.JSON(http.StatusOK, gin.H{
			"released": true,
		})
		return
	}

	// Fallback to database lock if Redis is unavailable
	var lock models.TranscriptionAgentLock
	query := h.DB.Where("call_id = ? AND room_name = ? AND agent_identity = ?", callUUID, req.RoomName, req.AgentIdentity)

	if req.LockID != "" {
		lockUUID, err := uuid.Parse(req.LockID)
		if err == nil {
			query = query.Where("id = ?", lockUUID)
		}
	}

	err = query.Where("released_at IS NULL").First(&lock).Error
	if err != nil {
		if err == gorm.ErrRecordNotFound {
			slog.Warn("Transcription lock not found for release (database fallback)",
				"call_id", resolvedCallID,
				"room_name", req.RoomName,
				"agent_identity", req.AgentIdentity)
			c.JSON(http.StatusOK, gin.H{"message": "Lock not found (may already be released)"})
			return
		}
		slog.Error("Database error releasing lock", "error", err, "call_id", resolvedCallID)
		respondError(c, http.StatusInternalServerError, "Database error")
		return
	}

	now := time.Now()
	lock.ReleasedAt = &now
	if err := h.DB.Save(&lock).Error; err != nil {
		slog.Error("Failed to release transcription lock", "error", err, "call_id", resolvedCallID)
		respondError(c, http.StatusInternalServerError, "Failed to release lock")
		return
	}

	slog.Info("Transcription lock released (database fallback)",
		"call_id", resolvedCallID,
		"room_name", req.RoomName,
		"agent_identity", req.AgentIdentity,
		"lock_id", lock.ID.String())

	c.JSON(http.StatusOK, gin.H{
		"released": true,
		"lock_id":  lock.ID.String(),
	})
}
