package handlers

import (
	"fmt"
	"log/slog"
	"net/http"
	"strings"
	"time"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/IDS-Company/Ascents-Dialog/backend/internal/sharelinks"
	"github.com/IDS-Company/Ascents-Dialog/backend/internal/utils"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/gorm"
)

// CreateCall creates a new video call
// @Summary Create a new video call
// @Tags calls
// @Accept json
// @Produce json
// @Param request body CreateCallRequest true "Call details"
// @Success 201 {object} models.Call
// @Failure 400 {object} map[string]string
// @Failure 500 {object} map[string]string
// @Router /calls [post]
func (h *Handler) CreateCall(c *gin.Context) {
	var req struct {
		ProjectSlug string `json:"projectSlug"`
		Title       string `json:"title" binding:"required"`
	}

	if err := c.ShouldBindJSON(&req); err != nil {
		respondError(c, http.StatusBadRequest, err.Error())
		return
	}

	// Validate Project Slug existence
	if req.ProjectSlug != "" {
		var project models.Project
		if err := h.DB.Select("slug").Where("slug = ?", req.ProjectSlug).First(&project).Error; err != nil {
			if err == gorm.ErrRecordNotFound {
				respondError(c, http.StatusBadRequest, "Invalid project slug")
			} else {
				slog.Error("failed to validate project slug", "err", err)
				respondError(c, http.StatusInternalServerError, "Failed to validate project")
			}
			return
		}
	}

	userID := uuid.New()
	if userIDStr, exists := c.Get("user.subject"); exists {
		if parsed, err := uuid.Parse(userIDStr.(string)); err == nil {
			userID = parsed
		}
	}

	// Generate unique meeting code
	var meetingCode string
	for {
		meetingCode = utils.GenerateMeetingCode()
		var count int64
		if err := h.DB.Model(&models.Call{}).Where("meeting_code = ?", meetingCode).Count(&count).Error; err != nil {
			slog.Error("failed to check meeting code uniqueness", "err", err)
			respondError(c, http.StatusInternalServerError, "Failed to generate meeting")
			return
		}
		if count == 0 {
			break
		}
	}

	call := &models.Call{
		ProjectSlug: req.ProjectSlug,
		RoomName:    uuid.New().String(),
		MeetingCode: meetingCode,
		Title:       req.Title,
		Status:      "scheduled",
		CreatedBy:   &userID,
	}

	if err := h.DB.Create(call).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "Failed to create call")
		return
	}

	// Ensure UUID is properly serialized as string with hyphens
	response := gin.H{
		"id":          call.ID.String(),
		"projectSlug": call.ProjectSlug,
		"roomName":    call.RoomName,
		"meetingCode": call.MeetingCode,
		"title":       call.Title,
		"status":      call.Status,
		"createdBy":   utils.UUIDPtrToString(call.CreatedBy),
		"createdAt":   call.CreatedAt,
	}
	if call.StartedAt != nil {
		response["startedAt"] = call.StartedAt
	}
	if call.EndedAt != nil {
		response["endedAt"] = call.EndedAt
	}

	c.JSON(http.StatusCreated, response)
}

// GetCall retrieves a call by ID
// @Summary Get call details
// @Tags calls
// @Produce json
// @Param id path string true "Call ID"
// @Success 200 {object} models.Call
// @Failure 404 {object} map[string]string
// @Router /calls/{id} [get]
func (h *Handler) GetCall(c *gin.Context) {
	callID := c.Param("id")

	var call models.Call
	var err error

	// Try parsing as UUID first
	if callUUID, parseErr := uuid.Parse(callID); parseErr == nil {
		err = h.DB.Where("id = ?", callUUID).First(&call).Error
	} else {
		// If not UUID, try as Meeting Code
		// Strip dashes for loose comparison if strictly numeric in DB, but we store with dashes (xxx-xxx-xxx) 
		// based on utils implementation.
		err = h.DB.Where("meeting_code = ?", callID).First(&call).Error
	}

	if err != nil {
		if err == gorm.ErrRecordNotFound {
			respondError(c, http.StatusNotFound, "Call not found")
		} else {
			slog.Error("failed to fetch call", "err", err, "callID", callID)
			respondError(c, http.StatusInternalServerError, "Failed to fetch call")
		}
		return
	}

	// Check for active recording
	var activeRecording models.CallRecording
	if err := h.DB.Select("id, egress_id").Where("call_id = ? AND status = ?", call.ID, "processing").First(&activeRecording).Error; err == nil {
		call.IsRecordingActive = true
		call.ActiveRecordingEgressID = activeRecording.EgressID
	}

	c.JSON(http.StatusOK, call)
}

// JoinCallBot handles joining a LiveKit call as a recording bot (no auth required)
// @Summary Join a call as recording bot
// @Tags calls
// @Accept json
// @Produce json
// @Param id path string true "Call ID"
// @Param body body object true "Join request"
// @Success 200 {object} map[string]interface{}
// @Failure 400 {object} map[string]string
// @Failure 404 {object} map[string]string
// @Failure 500 {object} map[string]string
// @Router /calls/{id}/join-bot [post]
func (h *Handler) JoinCallBot(c *gin.Context) {
	var req struct {
		DisplayName string `json:"displayName"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		req.DisplayName = "Recording Bot"
	}

	callID := c.Param("id")

	var call models.Call
	var err error

	// Try parsing as UUID first
	if callUUID, parseErr := uuid.Parse(callID); parseErr == nil {
		err = h.DB.Where("id = ?", callUUID).First(&call).Error
	} else {
		// Try as Meeting Code
		err = h.DB.Where("meeting_code = ?", callID).First(&call).Error
	}

	if err != nil {
		if err == gorm.ErrRecordNotFound {
			respondError(c, http.StatusNotFound, "Call not found")
		} else {
			slog.Error("failed to fetch call", "err", err, "callID", callID)
			respondError(c, http.StatusInternalServerError, "Failed to fetch call")
		}
		return
	}

	if h.LiveKit == nil {
		respondError(c, http.StatusInternalServerError, "LiveKit service not configured")
		return
	}

	participantID := fmt.Sprintf("recording-bot-%s", uuid.New().String())

	token, err := h.LiveKit.GenerateRecordingBotToken(
		call.RoomName,
		participantID,
		req.DisplayName,
	)
	if err != nil {
		slog.Error("failed to generate recording bot token", "err", err, "callID", callID)
		respondError(c, http.StatusInternalServerError, "Failed to generate recording bot token")
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"token":     token,
		"serverUrl": h.LiveKit.GetServerURL(),
		"roomName":  call.RoomName,
		"callId":    call.ID,
	})
}

// JoinCall generates a token for a participant to join the call
// @Summary Join a video call
// @Tags calls
// @Accept json
// @Produce json
// @Param id path string true "Call ID"
// @Param request body JoinCallRequest true "Participant details"
// @Success 200 {object} JoinCallResponse
// @Failure 400 {object} map[string]string
// @Failure 404 {object} map[string]string
// @Failure 500 {object} map[string]string
// @Router /calls/{id}/join [post]
func (h *Handler) JoinCall(c *gin.Context) {
    var req struct {
		DisplayName string `json:"displayName"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		req.DisplayName = "Participant"
	}

	callID := c.Param("id")

	var call models.Call
	var err error

	// Try parsing as UUID first
	if callUUID, parseErr := uuid.Parse(callID); parseErr == nil {
		err = h.DB.Where("id = ?", callUUID).First(&call).Error
	} else {
		// Try as Meeting Code
		err = h.DB.Where("meeting_code = ?", callID).First(&call).Error
	}

	if err != nil {
		if err == gorm.ErrRecordNotFound {
			respondError(c, http.StatusNotFound, "Call not found")
		} else {
			slog.Error("failed to fetch call", "err", err, "callID", callID)
			respondError(c, http.StatusInternalServerError, "Failed to fetch call")
		}
		return
	}

	if call.Status == "scheduled" {
		now := time.Now()
		call.Status = "active"
		call.StartedAt = &now
		if err := h.DB.Save(&call).Error; err != nil {
			respondError(c, http.StatusInternalServerError, "Failed to update call status")
			return
		}
	}

	if h.LiveKit == nil {
		respondError(c, http.StatusInternalServerError, "LiveKit service not configured")
		return
	}

	// Regular participant token generation
	participantID := uuid.New().String()

	token, err := h.LiveKit.GenerateToken(
		call.RoomName,
		participantID,
		req.DisplayName,
	)
	if err != nil {
		respondError(c, http.StatusInternalServerError, "Failed to generate token")
		return
	}

	userID := uuid.New()
	var userIDPtr *uuid.UUID
	if userIDStr, exists := c.Get("user.subject"); exists {
		if parsed, err := uuid.Parse(userIDStr.(string)); err == nil {
			userID = parsed
			userIDPtr = &userID
		}
	}

	participant := &models.CallParticipant{
		CallID:              call.ID,
		ParticipantIdentity: participantID,
		DisplayName:         req.DisplayName,
		UserID:              userIDPtr,
	}
	if err := h.DB.Create(participant).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "Failed to create participant")
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"token":     token,
		"serverUrl": h.LiveKit.GetServerURL(),
		"roomName":  call.RoomName,
		"callId":    call.ID,
	})
}

// EndCall ends an active call
// @Summary End a video call
// @Tags calls
// @Produce json
// @Param id path string true "Call ID"
// @Success 200 {object} map[string]string
// @Failure 404 {object} map[string]string
// @Router /calls/{id}/end [post]
func (h *Handler) EndCall(c *gin.Context) {
	callID := c.Param("id")

	var call models.Call
	if callUUID, parseErr := uuid.Parse(callID); parseErr == nil {
		if err := h.DB.Where("id = ?", callUUID).First(&call).Error; err != nil {
			if err == gorm.ErrRecordNotFound {
				respondError(c, http.StatusNotFound, "Call not found")
			} else {
				slog.Error("failed to fetch call", "err", err, "callID", callID)
				respondError(c, http.StatusInternalServerError, "Failed to fetch call")
			}
			return
		}
	} else {
		// Try by Meeting Code
		if err := h.DB.Where("meeting_code = ?", callID).First(&call).Error; err != nil {
			if err == gorm.ErrRecordNotFound {
				respondError(c, http.StatusNotFound, "Call not found")
			} else {
				slog.Error("failed to fetch call", "err", err, "callID", callID)
				respondError(c, http.StatusInternalServerError, "Failed to fetch call")
			}
			return
		}
	}

	now := time.Now()
	call.Status = "ended"
	call.EndedAt = &now
	if err := h.DB.Save(&call).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "Failed to update call status")
		return
	}

	if h.LiveKit != nil {
		// Stop all recordings
		var activeRecordings []models.CallRecording
		if err := h.DB.Where("call_id = ? AND status = ?", call.ID, "processing").Find(&activeRecordings).Error; err == nil {
			for _, recording := range activeRecordings {
				if err := h.LiveKit.StopRecording(recording.EgressID); err != nil {
					slog.Error("failed to auto-stop recording on call end", "err", err, "egress_id", recording.EgressID)
				} else {
					recording.Status = "processing"
					h.DB.Save(&recording)
				}
			}
		}
		
		// Delete the room to kick all participants
		if err := h.LiveKit.DeleteRoom(call.RoomName); err != nil {
			slog.Error("failed to delete room on call end (might already be closed)", "err", err, "room", call.RoomName)
		}
	}

	c.JSON(http.StatusOK, gin.H{"message": "Call ended successfully"})
}

// StartRecording starts recording the call
// @Summary Start recording a call (organizer only)
// @Tags calls
// @Accept json
// @Produce json
// @Param id path string true "Call ID"
// @Param request body StartRecordingRequest false "Recording options (optional)"
// @Success 200 {object} map[string]string
// @Failure 403 {object} map[string]string "Only organizer can start recording"
// @Failure 409 {object} map[string]string "Recording already exists"
// @Failure 404 {object} map[string]string
// @Failure 500 {object} map[string]string
// @Router /calls/{id}/recording/start [post]
func (h *Handler) StartRecording(c *gin.Context) {
	callID := c.Param("id")

	var call models.Call
	if callUUID, parseErr := uuid.Parse(callID); parseErr == nil {
		if err := h.DB.Where("id = ?", callUUID).First(&call).Error; err != nil {
			if err == gorm.ErrRecordNotFound {
				respondError(c, http.StatusNotFound, "Call not found")
			} else {
				slog.Error("failed to fetch call", "err", err, "callID", callID)
				respondError(c, http.StatusInternalServerError, "Failed to fetch call")
			}
			return
		}
	} else {
		if err := h.DB.Where("meeting_code = ?", callID).First(&call).Error; err != nil {
			if err == gorm.ErrRecordNotFound {
				respondError(c, http.StatusNotFound, "Call not found")
			} else {
				slog.Error("failed to fetch call", "err", err, "callID", callID)
				respondError(c, http.StatusInternalServerError, "Failed to fetch call")
			}
			return
		}
	}
	callUUID := call.ID

	userID := uuid.New()
	if userIDStr, exists := c.Get("user.subject"); exists {
		if parsed, err := uuid.Parse(userIDStr.(string)); err == nil {
			userID = parsed
		}
	} else {
		respondError(c, http.StatusUnauthorized, "Authentication required")
		return
	}

	if call.CreatedBy == nil || *call.CreatedBy != userID {
		respondError(c, http.StatusForbidden, "Only the call organizer can start recording")
		return
	}

	var existingRecording models.CallRecording
	if err := h.DB.Where("call_id = ? AND status IN (?, ?)", callUUID, "processing", "completed").First(&existingRecording).Error; err == nil {
		c.JSON(http.StatusConflict, gin.H{
			"error":       "Recording already exists for this call",
			"recordingId": existingRecording.ID,
			"status":      existingRecording.Status,
		})
		return
	}

	if h.LiveKit == nil {
		respondError(c, http.StatusInternalServerError, "LiveKit service not configured")
		return
	}

	teamID := c.GetString("team.id")
	if teamID == "" {
		respondError(c, http.StatusUnauthorized, "team not found")
		return
	}

	videoID := uuid.New().String()

	// Ensure call has a project slug
	if call.ProjectSlug == "" {
		respondError(c, http.StatusBadRequest, "Project required for this call to start recording")
		return
	}

	uidStr := userID.String()

	video := models.Video{
		ID:           videoID,
		TeamID:       teamID,
		Title:        call.Title,
		ProjectSlug:  call.ProjectSlug,
		State:        models.VideoStateRecording,
		Source:       models.VideoSourceRecording,
		UploadedByID: &uidStr,
		CreatedAt:    time.Now(),
		UpdatedAt:    time.Now(),
	}

	if err := h.DB.Create(&video).Error; err != nil {
		slog.Error("Failed to pre-create video record", "error", err)
		respondError(c, http.StatusInternalServerError, "Failed to initialize recording")
		return
	}

	// Use MeetingCode for the bot URL if available, otherwise fallback to ID
    // The user requested that the bot link should use the meeting code.
	botCallID := call.MeetingCode
	if botCallID == "" {
		botCallID = call.ID.String()
	}

	egressID, err := h.LiveKit.StartRecording(call.RoomName, "", botCallID, teamID, videoID)
	if err != nil {
		slog.Error("Failed to start LiveKit recording", "error", err)
		// Cleanup video record if recording failed to start
		h.DB.Delete(&video)
		respondError(c, http.StatusInternalServerError, "Failed to start recording")
		return
	}

	recording := models.CallRecording{
		CallID:   call.ID,
		EgressID: egressID,
		Status:   "processing",
		TeamID:   teamID,
		VideoID:  &videoID,
	}
	if err := h.DB.Create(&recording).Error; err != nil {
		slog.Error("failed to create recording record", "err", err, "call_id", callID, "egress_id", egressID)
		respondError(c, http.StatusInternalServerError, "Failed to create recording record")
		return
	}

	// Broadcast recording started event to all participants
	if h.LiveKit != nil {
		payload := []byte(`{"type": "recording", "status": "started"}`)
		if err := h.LiveKit.PublishData(call.RoomName, payload); err != nil {
			slog.Error("failed to broadcast recording started event", "err", err, "room_name", call.RoomName)
		}
	}

	c.JSON(http.StatusOK, gin.H{
		"egressId":    egressID,
		"recordingId": recording.ID,
		"videoId":     videoID,
	})
}

// StopRecording stops recording the call
// @Summary Stop recording a call (organizer only)
// @Tags calls
// @Produce json
// @Param id path string true "Call ID"
// @Param egressId query string true "Egress ID"
// @Success 200 {object} map[string]string
// @Failure 403 {object} map[string]string "Only organizer can stop recording"
// @Failure 400 {object} map[string]string
// @Failure 500 {object} map[string]string
// @Router /calls/{id}/recording/stop [post]
func (h *Handler) StopRecording(c *gin.Context) {
	callID := c.Param("id")

	var call models.Call
	if callUUID, parseErr := uuid.Parse(callID); parseErr == nil {
		if err := h.DB.Where("id = ?", callUUID).First(&call).Error; err != nil {
			if err == gorm.ErrRecordNotFound {
				respondError(c, http.StatusNotFound, "Call not found")
			} else {
				slog.Error("failed to fetch call", "err", err, "callID", callID)
				respondError(c, http.StatusInternalServerError, "Failed to fetch call")
			}
			return
		}
	} else {
		if err := h.DB.Where("meeting_code = ?", callID).First(&call).Error; err != nil {
			if err == gorm.ErrRecordNotFound {
				respondError(c, http.StatusNotFound, "Call not found")
			} else {
				slog.Error("failed to fetch call", "err", err, "callID", callID)
				respondError(c, http.StatusInternalServerError, "Failed to fetch call")
			}
			return
		}
	}
	callUUID := call.ID

	egressID := c.Query("egressId")
	if egressID == "" {
		respondError(c, http.StatusBadRequest, "Egress ID is required")
		return
	}

	userID := uuid.New()
	if userIDStr, exists := c.Get("user.subject"); exists {
		if parsed, err := uuid.Parse(userIDStr.(string)); err == nil {
			userID = parsed
		}
	} else {
		respondError(c, http.StatusUnauthorized, "Authentication required")
		return
	}

	if call.CreatedBy == nil || *call.CreatedBy != userID {
		respondError(c, http.StatusForbidden, "Only the call organizer can stop recording")
		return
	}

	var recording models.CallRecording
	if err := h.DB.Where("egress_id = ? AND call_id = ?", egressID, callUUID).First(&recording).Error; err != nil {
		if err == gorm.ErrRecordNotFound {
			respondError(c, http.StatusNotFound, "Recording not found")
		} else {
			respondError(c, http.StatusInternalServerError, "Failed to fetch recording")
		}
		return
	}

	if h.LiveKit == nil {
		respondError(c, http.StatusInternalServerError, "LiveKit service not configured")
		return
	}

	if err := h.LiveKit.StopRecording(egressID); err != nil {
		slog.Error("failed to stop recording", "err", err, "call_id", callID, "egress_id", egressID)
		respondError(c, http.StatusInternalServerError, fmt.Sprintf("Failed to stop recording: %v", err))
		return
	}

	recording.Status = "processing"
	if err := h.DB.Save(&recording).Error; err != nil {
		slog.Error("failed to update recording status", "err", err)
	}

	c.JSON(http.StatusOK, gin.H{"message": "Recording stopped"})

	// Broadcast recording stopped event
	if h.LiveKit != nil {
		payload := []byte(`{"type": "recording", "status": "stopped"}`)
		if err := h.LiveKit.PublishData(call.RoomName, payload); err != nil {
			slog.Error("failed to broadcast recording stopped event", "err", err, "room_name", call.RoomName)
		}
	}
}

// GetCallParticipants retrieves all participants for a call
// @Summary Get call participants
// @Tags calls
// @Produce json
// @Param id path string true "Call ID"
// @Success 200 {array} models.CallParticipant
// @Failure 404 {object} map[string]string
// @Router /calls/{id}/participants [get]
func (h *Handler) GetCallParticipants(c *gin.Context) {
	callID := c.Param("id")

	var callUUID uuid.UUID
	var call models.Call
	if parsedUUID, parseErr := uuid.Parse(callID); parseErr == nil {
		callUUID = parsedUUID
	} else {
		if err := h.DB.Select("id").First(&call, "meeting_code = ?", callID).Error; err != nil {
			respondError(c, http.StatusNotFound, "Call not found")
			return
		}
		callUUID = call.ID
	}

	var participants []models.CallParticipant
	if err := h.DB.Where("call_id = ?", callUUID).Find(&participants).Error; err != nil {
		respondError(c, http.StatusNotFound, "No participants found")
		return
	}

	c.JSON(http.StatusOK, participants)
}

// ListCalls retrieves calls for the authenticated user's team
// @Summary List calls
// @Tags calls
// @Produce json
// @Success 200 {array} models.Call
// @Failure 401 {object} map[string]string
// @Failure 500 {object} map[string]string
// @Router /calls [get]
func (h *Handler) ListCalls(c *gin.Context) {
	teamID := c.GetString("team.id")
	if teamID == "" {
		respondError(c, http.StatusUnauthorized, "team not found")
		return
	}

	var calls []models.Call
	if err := h.DB.Where("project_slug IN (SELECT slug FROM projects WHERE team_id = ?)", teamID).
		Order("created_at DESC").
		Limit(10).
		Find(&calls).Error; err != nil {
		slog.Error("failed to fetch calls", "error", err)
		respondError(c, http.StatusInternalServerError, "Failed to fetch calls")
		return
	}

	c.JSON(http.StatusOK, calls)
}

type ActiveCallResponse struct {
	ID           string    `json:"id"`
	MeetingCode  string    `json:"meetingCode"`
	RoomName     string    `json:"roomName"`
	ProjectSlug  string    `json:"projectSlug"`
	Title        string    `json:"title"`
	StartedAt    time.Time `json:"startedAt"`
	Participants int64     `json:"participants"`
}

// GetActiveCalls retrieves all active calls with human participants
// @Summary Get active calls
// @Tags calls
// @Produce json
// @Success 200 {array} ActiveCallResponse
// @Failure 401 {object} map[string]string
// @Failure 500 {object} map[string]string
// @Router /calls/active [get]
func (h *Handler) GetActiveCalls(c *gin.Context) {
	teamID := c.GetString("team.id")
	if teamID == "" {
		respondError(c, http.StatusUnauthorized, "team not found")
		return
	}

	var results []ActiveCallResponse

	// Query for active calls in the team's projects
	// Join with participants to count only humans (exclude 'recording-bot-%')
	// Filter for calls that are 'active' AND have at least one human participant
	err := h.DB.Table("calls").
		Select("calls.id, calls.meeting_code, calls.room_name, calls.project_slug, calls.title, calls.started_at, COUNT(call_participants.id) as participants").
		Joins("JOIN projects ON calls.project_slug = projects.slug").
		Joins("JOIN call_participants ON call_participants.call_id = calls.id").
		Where("projects.team_id = ?", teamID).
		Where("calls.status = ?", "active").
		Where("call_participants.left_at IS NULL").
		Where("call_participants.participant_identity NOT LIKE ?", "recording-bot-%").
		Where("call_participants.participant_identity NOT LIKE ?", "bot-%").
		Group("calls.id").
		Having("COUNT(call_participants.id) > 0").
		Order("calls.started_at DESC").
		Scan(&results).Error

	if err != nil {
		slog.Error("failed to fetch active calls", "error", err)
		respondError(c, http.StatusInternalServerError, "Failed to fetch active calls")
		return
	}

	c.JSON(http.StatusOK, results)
}

// CreateCallShare creates a share link for a call
// @Summary Create share link for a call
// @Tags calls
// @Accept json
// @Produce json
// @Param id path string true "Call ID"
// @Success 201 {object} models.ShareLink
// @Failure 404 {object} map[string]string
// @Failure 500 {object} map[string]string
// @Router /calls/{id}/sharelinks [post]
func (h *Handler) CreateCallShare(c *gin.Context) {
	callID := c.Param("id")

	var call models.Call
	if callUUID, parseErr := uuid.Parse(callID); parseErr == nil {
		if err := h.DB.Where("id = ?", callUUID).First(&call).Error; err != nil {
			if err == gorm.ErrRecordNotFound {
				respondError(c, http.StatusNotFound, "Call not found")
			} else {
				slog.Error("failed to fetch call", "err", err, "callID", callID)
				respondError(c, http.StatusInternalServerError, "Failed to fetch call")
			}
			return
		}
	} else {
		if err := h.DB.Where("meeting_code = ?", callID).First(&call).Error; err != nil {
			if err == gorm.ErrRecordNotFound {
				respondError(c, http.StatusNotFound, "Call not found")
			} else {
				slog.Error("failed to fetch call", "err", err, "callID", callID)
				respondError(c, http.StatusInternalServerError, "Failed to fetch call")
			}
			return
		}
	}
	
	teamID := c.GetString("team.id")
	if teamID == "" {
		respondError(c, http.StatusUnauthorized, "team not found")
		return
	}

	userID := uuid.New()
	if userIDStr, exists := c.Get("user.subject"); exists {
		if parsed, err := uuid.Parse(userIDStr.(string)); err == nil {
			userID = parsed
		}
	} else {
		respondError(c, http.StatusUnauthorized, "Authentication required")
		return
	}

	var team models.Team
	if err := h.DB.Where("id = ?", teamID).First(&team).Error; err != nil {
		slog.Error("team not found for share link", "error", err, "team_id", teamID)
		respondError(c, http.StatusBadRequest, "Invalid team")
		return
	}

	by := userID.String()
	sl, err := sharelinks.Create(c, h.DB, teamID, "call", call.ID.String(), &by)
	if err != nil {
		slog.Error("failed to create call share link",
			"error", err,
			"call_id", callID,
			"team_id", teamID,
			"user_id", userID,
		)
		errorMsg := "Failed to create share link"
		if strings.Contains(err.Error(), "foreign key") {
			errorMsg = "Database constraint violation - please contact support"
		} else if strings.Contains(err.Error(), "duplicate") {
			errorMsg = "Share link already exists"
		}
		respondError(c, http.StatusInternalServerError, errorMsg)
		return
	}

	c.JSON(http.StatusCreated, sl)
}

// GetCallShareInfo resolves a share link for a call (public endpoint)
// @Summary Get call info from share link
// @Tags calls
// @Produce json
// @Param id path string true "Share link ID"
// @Success 200 {object} map[string]interface{}
// @Failure 404 {object} map[string]string
// @Router /share/{id}/call [get]
func (h *Handler) GetCallShareInfo(c *gin.Context) {
	shareID := c.Param("id")

	sl, err := sharelinks.Resolve(c, h.DB, shareID)
	if err != nil || sl.ResourceType != "call" {
		respondError(c, http.StatusNotFound, "Share link not found")
		return
	}

	var call models.Call
	if err := h.DB.Where("id = ?", sl.ResourceID).First(&call).Error; err != nil {
		respondError(c, http.StatusNotFound, "Call not found")
		return
	}

	if err := sharelinks.IncrementViewCount(c, h.DB, shareID); err != nil {
		slog.Error("failed to increment share link view count", "error", err)
	}

	c.JSON(http.StatusOK, gin.H{
		"callId":    call.ID,
		"title":     call.Title,
		"status":    call.Status,
		"createdAt": call.CreatedAt,
		"startedAt": call.StartedAt,
		"endedAt":   call.EndedAt,
	})
}

// GetCallRecordings retrieves all recordings for a call
// @Summary Get call recordings
// @Tags calls
// @Produce json
// @Param id path string true "Call ID"
// @Success 200 {array} models.CallRecording
// @Failure 404 {object} map[string]string
// @Router /calls/{id}/recordings [get]
func (h *Handler) GetCallRecordings(c *gin.Context) {
	callID := c.Param("id")

	var call models.Call
	if callUUID, parseErr := uuid.Parse(callID); parseErr == nil {
		if err := h.DB.Where("id = ?", callUUID).First(&call).Error; err != nil {
			if err == gorm.ErrRecordNotFound {
				respondError(c, http.StatusNotFound, "Call not found")
			} else {
				slog.Error("failed to fetch call", "err", err, "callID", callID)
				respondError(c, http.StatusInternalServerError, "Failed to fetch call")
			}
			return
		}
	} else {
		if err := h.DB.Where("meeting_code = ?", callID).First(&call).Error; err != nil {
			if err == gorm.ErrRecordNotFound {
				respondError(c, http.StatusNotFound, "Call not found")
			} else {
				slog.Error("failed to fetch call", "err", err, "callID", callID)
				respondError(c, http.StatusInternalServerError, "Failed to fetch call")
			}
			return
		}
	}
	callUUID := call.ID

	var recordings []models.CallRecording
	if err := h.DB.Where("call_id = ?", callUUID).Order("created_at DESC").Find(&recordings).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "Failed to fetch recordings")
		return
	}

	c.JSON(http.StatusOK, recordings)
}

// GetRecordingStatus checks the egress status via LiveKit API
// @Summary Get recording egress status
// @Tags calls
// @Produce json
// @Param egressId query string true "Egress ID"
// @Success 200 {object} map[string]interface{}
// @Failure 400 {object} map[string]string
// @Failure 500 {object} map[string]string
// @Router /calls/recordings/status [get]
func (h *Handler) GetRecordingStatus(c *gin.Context) {
	egressID := c.Query("egressId")
	if egressID == "" {
		respondError(c, http.StatusBadRequest, "Egress ID is required")
		return
	}

	if h.LiveKit == nil {
		respondError(c, http.StatusInternalServerError, "LiveKit service not configured")
		return
	}

	info, err := h.LiveKit.GetEgressStatus(egressID)
	if err != nil {
		slog.Error("failed to get egress status", "err", err, "egress_id", egressID)
		respondError(c, http.StatusInternalServerError, fmt.Sprintf("Failed to get egress status: %v", err))
		return
	}

	response := gin.H{
		"egressId":  info.EgressId,
		"status":    info.Status.String(),
		"roomName":  info.RoomName,
		"startedAt": info.StartedAt,
		"endedAt":   info.EndedAt,
		"error":     info.Error,
	}

	c.JSON(http.StatusOK, response)
}

// GetRecordingStream streams a recording file
// @Summary Stream a recording
// @Tags calls
// @Produce octet-stream
// @Param id path string true "Call ID"
// @Param recordingId path string true "Recording ID"
// @Success 200 {string} binary "Recording bytes"
// @Success 206 {string} binary "Recording bytes (partial)"
// @Failure 404 {object} map[string]string
// @Router /calls/{id}/recordings/{recordingId}/stream [get]
func (h *Handler) GetRecordingStream(c *gin.Context) {
	callID := c.Param("id")
	recordingID := c.Param("recordingId")

	var call models.Call
	if callUUID, parseErr := uuid.Parse(callID); parseErr == nil {
		if err := h.DB.Where("id = ?", callUUID).First(&call).Error; err != nil {
			if err == gorm.ErrRecordNotFound {
				respondError(c, http.StatusNotFound, "Call not found")
			} else {
				slog.Error("failed to fetch call", "err", err, "callID", callID)
				respondError(c, http.StatusInternalServerError, "Failed to fetch call")
			}
			return
		}
	} else {
		if err := h.DB.Where("meeting_code = ?", callID).First(&call).Error; err != nil {
			if err == gorm.ErrRecordNotFound {
				respondError(c, http.StatusNotFound, "Call not found")
			} else {
				slog.Error("failed to fetch call", "err", err, "callID", callID)
				respondError(c, http.StatusInternalServerError, "Failed to fetch call")
			}
			return
		}
	}
	callUUID := call.ID

	recordingUUID, err := uuid.Parse(recordingID)
	if err != nil {
		respondError(c, http.StatusBadRequest, "Invalid recording ID format")
		return
	}

	var recording models.CallRecording
	if err := h.DB.Where("id = ? AND call_id = ?", recordingUUID, callUUID).First(&recording).Error; err != nil {
		if err == gorm.ErrRecordNotFound {
			respondError(c, http.StatusNotFound, "Recording not found")
		} else {
			respondError(c, http.StatusInternalServerError, "Failed to fetch recording")
		}
		return
	}

	if recording.Status != "completed" {
		respondError(c, http.StatusBadRequest, "Recording is not ready yet")
		return
	}



	recordingKey := recording.StoragePath
	if recordingKey == "" {
		recordingKey = fmt.Sprintf("recordings/calls/%s/%s.mp4",
			call.RoomName,
			recording.CreatedAt.Format("2006-01-02_15-04-05"))
	}

	filename := fmt.Sprintf("recording-%s.mp4", recording.ID)
	if call.Title != "" {
		base := slugify(call.Title)
		if base != "" {
			filename = base + "-recording.mp4"
		}
	}

	h.streamStoredVideo(c, recordingKey, filename)
}

// UploadRecordingToProject converts a recording to a Video and uploads it to a project
// @Summary Upload recording to project (organizer only)
// @Tags calls
// @Accept json
// @Produce json
// @Param id path string true "Call ID"
// @Param recordingId path string true "Recording ID"
// @Param request body UploadRecordingRequest true "Upload details"
// @Success 200 {object} models.Video
// @Failure 403 {object} map[string]string "Only organizer can upload recording"
// @Failure 400 {object} map[string]string
// @Failure 404 {object} map[string]string
// @Failure 500 {object} map[string]string
// @Router /calls/{id}/recordings/{recordingId}/upload [post]
func (h *Handler) UploadRecordingToProject(c *gin.Context) {
	callID := c.Param("id")
	recordingID := c.Param("recordingId")

	var call models.Call
	if callUUID, parseErr := uuid.Parse(callID); parseErr == nil {
		if err := h.DB.Where("id = ?", callUUID).First(&call).Error; err != nil {
			if err == gorm.ErrRecordNotFound {
				respondError(c, http.StatusNotFound, "Call not found")
			} else {
				slog.Error("failed to fetch call", "err", err, "callID", callID)
				respondError(c, http.StatusInternalServerError, "Failed to fetch call")
			}
			return
		}
	} else {
		if err := h.DB.Where("meeting_code = ?", callID).First(&call).Error; err != nil {
			if err == gorm.ErrRecordNotFound {
				respondError(c, http.StatusNotFound, "Call not found")
			} else {
				slog.Error("failed to fetch call", "err", err, "callID", callID)
				respondError(c, http.StatusInternalServerError, "Failed to fetch call")
			}
			return
		}
	}
	callUUID := call.ID

	recordingUUID, err := uuid.Parse(recordingID)
	if err != nil {
		respondError(c, http.StatusBadRequest, "Invalid recording ID format")
		return
	}

	userID := uuid.New()
	if userIDStr, exists := c.Get("user.subject"); exists {
		if parsed, err := uuid.Parse(userIDStr.(string)); err == nil {
			userID = parsed
		}
	} else {
		respondError(c, http.StatusUnauthorized, "Authentication required")
		return
	}

	var req struct {
		ProjectSlug string  `json:"projectSlug" binding:"required"`
		Title       string  `json:"title" binding:"required"`
		Description *string `json:"description"`
	}

	if err := c.ShouldBindJSON(&req); err != nil {
		respondError(c, http.StatusBadRequest, err.Error())
		return
	}



	if call.CreatedBy == nil || *call.CreatedBy != userID {
		respondError(c, http.StatusForbidden, "Only the call organizer can upload recording")
		return
	}

	if _, ok := h.ensureProjectPermission(c, req.ProjectSlug, false); !ok {
		return
	}

	var recording models.CallRecording
	if err := h.DB.Where("id = ? AND call_id = ?", recordingUUID, callUUID).First(&recording).Error; err != nil {
		if err == gorm.ErrRecordNotFound {
			respondError(c, http.StatusNotFound, "Recording not found")
		} else {
			respondError(c, http.StatusInternalServerError, "Failed to fetch recording")
		}
		return
	}

	if recording.Status != "completed" {
		respondError(c, http.StatusBadRequest, "Recording is not ready yet")
		return
	}

	teamID := c.GetString("team.id")
	if teamID == "" {
		respondError(c, http.StatusUnauthorized, "team not found")
		return
	}

	videoID := uuid.New().String()
	if recording.VideoID != nil && *recording.VideoID != "" {
		videoID = *recording.VideoID
	}

	userIDStr := userID.String()
	video := &models.Video{
		ID:           videoID,
		TeamID:       teamID,
		ProjectSlug:  req.ProjectSlug,
		Title:        req.Title,
		Description:  req.Description,
		State:        models.VideoStateProcessing,
		UploadedByID: &userIDStr,
	}

	if err := h.DB.Create(video).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "Failed to create video")
		return
	}

	targetKey := fmt.Sprintf("videos/%s/%s", teamID, videoID)

	if recording.StoragePath != targetKey {
		if err := h.Store.Copy(c.Request.Context(), recording.StoragePath, targetKey); err != nil {
			slog.Error("failed to copy recording to video location", "err", err, "source", recording.StoragePath, "target", targetKey)
			respondError(c, http.StatusInternalServerError, "Failed to copy recording")
			return
		}
		recording.StoragePath = targetKey
		if err := h.DB.Save(&recording).Error; err != nil {
			slog.Error("failed to update recording storage path", "err", err)
		}
	}

	recordingSize, err := h.Store.GetObjectSize(c.Request.Context(), targetKey)
	if err != nil {
		slog.Error("failed to get recording size", "err", err, "key", targetKey)
		respondError(c, http.StatusInternalServerError, "Failed to access recording file")
		return
	}

	video.FileSizeBytes = &recordingSize
	if err := h.DB.Save(video).Error; err != nil {
		slog.Error("failed to update video file size", "err", err)
	}

	if h.VideoWorker != nil {
		h.VideoWorker.ProcessVideo(videoID, teamID)
	}

	c.JSON(http.StatusOK, gin.H{
		"videoId":     video.ID,
		"title":       video.Title,
		"state":       string(video.State),
		"recordingId": recording.ID,
		"storagePath": targetKey,
	})
}
