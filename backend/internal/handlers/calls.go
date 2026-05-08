package handlers

import (
	"crypto/rand"
	"encoding/json"
	"fmt"
	"log/slog"
	"math/big"
	"net/http"
	"strings"
	"time"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/IDS-Company/Ascents-Dialog/backend/internal/services"
	"github.com/IDS-Company/Ascents-Dialog/backend/internal/sharelinks"
	"github.com/IDS-Company/Ascents-Dialog/backend/internal/utils"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/livekit/protocol/livekit"
	"gorm.io/gorm"
)

// GenerateMeetingCode produces a unique meeting code for a future call without creating the record.
func (h *Handler) GenerateMeetingCode(c *gin.Context) {
	code, err := h.uniqueMeetingCode()
	if err != nil {
		respondError(c, http.StatusInternalServerError, "Failed to generate meeting code")
		return
	}

	c.JSON(http.StatusOK, gin.H{"meetingCode": code})
}

func (h *Handler) uniqueMeetingCode() (string, error) {
	for {
		code := utils.GenerateMeetingCode()
		var count int64
		if err := h.DB.Model(&models.Call{}).Where("meeting_code = ?", code).Count(&count).Error; err != nil {
			return "", err
		}
		if count == 0 {
			return code, nil
		}
	}
}

func (h *Handler) resolveCallTeamID(call *models.Call) (string, error) {
	if call == nil {
		return "", fmt.Errorf("call is nil")
	}
	if call.TeamID != nil && *call.TeamID != uuid.Nil {
		return call.TeamID.String(), nil
	}
	if call.ProjectSlug == "" {
		return "", fmt.Errorf("call missing project slug")
	}

	// Legacy fallback: older calls may not have team_id populated.
	var project models.Project
	if err := h.DB.Select("team_id").Where("slug = ?", call.ProjectSlug).First(&project).Error; err != nil {
		return "", err
	}
	teamUUID, err := uuid.Parse(project.TeamID)
	if err != nil {
		return "", err
	}
	call.TeamID = &teamUUID
	return project.TeamID, nil
}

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
		ProjectSlug        string     `json:"projectSlug" binding:"required"`
		Title              string     `json:"title" binding:"required"`
		Description        string     `json:"description"`
		ScheduledStartTime *time.Time `json:"scheduledStartTime"`
		ScheduledEndTime   *time.Time `json:"scheduledEndTime"`
		Timezone           string     `json:"timezone"`
		RecurrenceRule     string     `json:"recurrenceRule"`
		RecurrenceEndDate  *time.Time `json:"recurrenceEndDate"`
		InvitedUserIDs     []string   `json:"invitedUserIds"`
		InviteWholeTeam    bool       `json:"inviteWholeTeam"`
		Location           string     `json:"location"`
		MeetingCode        string     `json:"meetingCode"`
	}

	if err := c.ShouldBindJSON(&req); err != nil {
		respondError(c, http.StatusBadRequest, err.Error())
		return
	}

	projectSlug := strings.TrimSpace(req.ProjectSlug)
	if projectSlug == "" {
		respondError(c, http.StatusBadRequest, "Project is required")
		return
	}
	teamID := c.GetString("team.id")
	if teamID == "" {
		respondError(c, http.StatusUnauthorized, "team not found")
		return
	}

	// Validate scheduled times if provided
	if req.ScheduledStartTime != nil && req.ScheduledEndTime != nil {
		if req.ScheduledEndTime.Before(*req.ScheduledStartTime) {
			respondError(c, http.StatusBadRequest, "Scheduled end time must be after start time")
			return
		}
	}

	// Validate Project Slug existence
	var project models.Project
	if err := h.DB.Select("slug, team_id").Where("team_id = ? AND slug = ?", teamID, projectSlug).First(&project).Error; err != nil {
		if err == gorm.ErrRecordNotFound {
			respondError(c, http.StatusBadRequest, "Invalid project slug")
		} else {
			slog.Error("failed to validate project slug", "err", err)
			respondError(c, http.StatusInternalServerError, "Failed to validate project")
		}
		return
	}

	userID := uuid.New()
	if userIDStr, exists := c.Get("user.subject"); exists {
		if parsed, err := uuid.Parse(userIDStr.(string)); err == nil {
			userID = parsed
		}
	}

	// Use provided meeting code if unique, otherwise generate one
	meetingCode := strings.TrimSpace(req.MeetingCode)
	if meetingCode != "" {
		var count int64
		if err := h.DB.Model(&models.Call{}).Where("meeting_code = ?", meetingCode).Count(&count).Error; err != nil {
			slog.Error("failed to check meeting code uniqueness", "err", err)
			respondError(c, http.StatusInternalServerError, "Failed to generate meeting")
			return
		}
		if count > 0 {
			respondError(c, http.StatusConflict, "Meeting code already exists, please try again")
			return
		}
	} else {
		var err error
		meetingCode, err = h.uniqueMeetingCode()
		if err != nil {
			slog.Error("failed to generate meeting code", "err", err)
			respondError(c, http.StatusInternalServerError, "Failed to generate meeting")
			return
		}
	}

	call := &models.Call{
		ProjectSlug:        projectSlug,
		RoomName:           uuid.New().String(),
		MeetingCode:        meetingCode,
		Title:              req.Title,
		Description:        req.Description,
		Location:           strings.TrimSpace(req.Location),
		Status:             "scheduled",
		GuestsAllowed:      true, // Allow guests by default
		ScheduledStartTime: req.ScheduledStartTime,
		ScheduledEndTime:   req.ScheduledEndTime,
		Timezone:           req.Timezone,
		RecurrenceRule:     req.RecurrenceRule,
		RecurrenceEndDate:  req.RecurrenceEndDate,
		InvitedUserIDs:     req.InvitedUserIDs,
		InviteWholeTeam:    req.InviteWholeTeam,
		CreatedBy:          &userID,
	}

	if teamUUID, err := uuid.Parse(project.TeamID); err == nil {
		call.TeamID = &teamUUID
	}

	if err := h.DB.Create(call).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "Failed to create call")
		return
	}

	// Remember location for quick reuse
	if call.Location != "" && userID != uuid.Nil {
		if err := h.recordUserLocation(userID, call.Location); err != nil {
			slog.Warn("failed to record user location", "err", err)
		}
	}

	// Resolve team members if inviteWholeTeam is true
	invitedUserIDs, err := h.ResolveTeamMembersForCall(call)
	if err != nil {
		slog.Error("failed to resolve team members", "error", err, "call_id", call.ID)
		// Continue anyway, use explicit invites only
		invitedUserIDs = req.InvitedUserIDs
	}

	// Create RSVP records for all invited users (including resolved team members)
	if len(invitedUserIDs) > 0 {
		if err := h.CreateRSVPsForCall(call.ID, invitedUserIDs); err != nil {
			slog.Error("failed to create RSVP records", "error", err, "call_id", call.ID)
		}
	}

	// Generate recurring instances if this is a recurring call
	if req.RecurrenceRule != "" {
		if err := h.GenerateRecurringCallInstances(call); err != nil {
			slog.Error("failed to generate recurring instances", "error", err, "call_id", call.ID)
			// Don't fail the request, just log the error
		}
	}

	// Return full call object so clients get recurrence and scheduling details
	c.JSON(http.StatusCreated, call)
}

// UpdateCall updates a scheduled call
// @Summary Update a scheduled call
// @Tags calls
// @Accept json
// @Produce json
// @Param id path string true "Call ID"
// @Param request body object true "Update fields"
// @Success 200 {object} models.Call
// @Failure 400 {object} map[string]string
// @Failure 403 {object} map[string]string
// @Failure 404 {object} map[string]string
// @Failure 500 {object} map[string]string
// @Router /calls/{id} [patch]
func (h *Handler) UpdateCall(c *gin.Context) {
	callID := c.Param("id")

	var call models.Call
	var err error

	if callUUID, parseErr := uuid.Parse(callID); parseErr == nil {
		err = h.DB.Where("id = ?", callUUID).First(&call).Error
	} else {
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

	// Check permission: only creator can update
	userID := uuid.Nil
	if userIDStr, exists := c.Get("user.subject"); exists {
		if parsed, err := uuid.Parse(userIDStr.(string)); err == nil {
			userID = parsed
		}
	}

	if call.CreatedBy == nil || *call.CreatedBy != userID {
		respondError(c, http.StatusForbidden, "Only the call creator can update it")
		return
	}

	var req struct {
		Title              *string    `json:"title"`
		Description        *string    `json:"description"`
		ProjectSlug        *string    `json:"projectSlug"`
		ScheduledStartTime *time.Time `json:"scheduledStartTime"`
		ScheduledEndTime   *time.Time `json:"scheduledEndTime"`
		Timezone           *string    `json:"timezone"`
		RecurrenceRule     *string    `json:"recurrenceRule"`
		RecurrenceEndDate  *time.Time `json:"recurrenceEndDate"`
		InvitedUserIDs     *[]string  `json:"invitedUserIds"`
		InviteWholeTeam    *bool      `json:"inviteWholeTeam"`
		Location           *string    `json:"location"`
	}

	if err := c.ShouldBindJSON(&req); err != nil {
		respondError(c, http.StatusBadRequest, err.Error())
		return
	}

	// Validate scheduled times if both provided
	if req.ScheduledStartTime != nil && req.ScheduledEndTime != nil {
		if req.ScheduledEndTime.Before(*req.ScheduledStartTime) {
			respondError(c, http.StatusBadRequest, "Scheduled end time must be after start time")
			return
		}
	}

	if req.ProjectSlug != nil {
		trimmedProject := strings.TrimSpace(*req.ProjectSlug)
		if trimmedProject == "" {
			respondError(c, http.StatusBadRequest, "Project is required")
			return
		}
		callTeamID := c.GetString("team.id")
		if call.TeamID != nil {
			callTeamID = call.TeamID.String()
		}
		if callTeamID == "" {
			respondError(c, http.StatusUnauthorized, "team not found")
			return
		}

		var project models.Project
		if err := h.DB.Select("slug").Where("team_id = ? AND slug = ?", callTeamID, trimmedProject).First(&project).Error; err != nil {
			if err == gorm.ErrRecordNotFound {
				respondError(c, http.StatusBadRequest, "Invalid project slug")
			} else {
				slog.Error("failed to validate project slug", "err", err)
				respondError(c, http.StatusInternalServerError, "Failed to validate project")
			}
			return
		}

		*req.ProjectSlug = trimmedProject
	}

	// Build update map
	updates := make(map[string]interface{})
	if req.Title != nil {
		updates["title"] = *req.Title
	}
	if req.Description != nil {
		updates["description"] = *req.Description
	}
	if req.ProjectSlug != nil {
		updates["project_slug"] = *req.ProjectSlug
	}
	if req.ScheduledStartTime != nil {
		updates["scheduled_start_time"] = *req.ScheduledStartTime
	}
	if req.ScheduledEndTime != nil {
		updates["scheduled_end_time"] = *req.ScheduledEndTime
	}
	if req.Timezone != nil {
		updates["timezone"] = *req.Timezone
	}
	if req.RecurrenceRule != nil {
		updates["recurrence_rule"] = *req.RecurrenceRule
	}
	if req.RecurrenceEndDate != nil {
		updates["recurrence_end_date"] = *req.RecurrenceEndDate
	}
	if req.InvitedUserIDs != nil {
		updates["invited_user_ids"] = *req.InvitedUserIDs
	}
	if req.InviteWholeTeam != nil {
		updates["invite_whole_team"] = *req.InviteWholeTeam
	}
	if req.Location != nil {
		updates["location"] = strings.TrimSpace(*req.Location)
	}

	if err := h.DB.Model(&call).Updates(updates).Error; err != nil {
		slog.Error("failed to update call", "err", err, "callID", callID)
		respondError(c, http.StatusInternalServerError, "Failed to update call")
		return
	}

	if req.Location != nil && call.CreatedBy != nil && *call.CreatedBy != uuid.Nil {
		if err := h.recordUserLocation(*call.CreatedBy, strings.TrimSpace(*req.Location)); err != nil {
			slog.Warn("failed to record user location on update", "err", err, "callID", callID)
		}
	}

	// Fetch updated call
	if err := h.DB.Where("id = ?", call.ID).First(&call).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "Failed to fetch updated call")
		return
	}

	c.JSON(http.StatusOK, call)
}

// DeleteCall deletes a scheduled call
// @Summary Delete a scheduled call
// @Tags calls
// @Param id path string true "Call ID"
// @Success 204
// @Failure 403 {object} map[string]string
// @Failure 404 {object} map[string]string
// @Failure 500 {object} map[string]string
// @Router /calls/{id} [delete]
func (h *Handler) DeleteCall(c *gin.Context) {
	callID := c.Param("id")

	var call models.Call
	var err error

	if callUUID, parseErr := uuid.Parse(callID); parseErr == nil {
		err = h.DB.Where("id = ?", callUUID).First(&call).Error
	} else {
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

	// Check permission: only creator can delete
	userID := uuid.Nil
	if userIDStr, exists := c.Get("user.subject"); exists {
		if parsed, err := uuid.Parse(userIDStr.(string)); err == nil {
			userID = parsed
		}
	}

	if call.CreatedBy == nil || *call.CreatedBy != userID {
		respondError(c, http.StatusForbidden, "Only the call creator can delete it")
		return
	}

	if err := h.DB.Delete(&call).Error; err != nil {
		slog.Error("failed to delete call", "err", err, "callID", callID)
		respondError(c, http.StatusInternalServerError, "Failed to delete call")
		return
	}

	c.Status(http.StatusNoContent)
}

// GetCall retrieves a call by identifier (meeting code or UUID)
// @Summary Get call details
// @Description Accepts either a meeting code (primary identifier, e.g., "113-375-485") or UUID (for backward compatibility)
// @Tags calls
// @Produce json
// @Param id path string true "Call identifier (meeting code or UUID)"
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

	// Check if user is authenticated
	_, isAuthenticated := c.Get("user.subject")

	if !isAuthenticated {
		// Guest user → Return minimal data only
		c.JSON(http.StatusOK, gin.H{
			"meetingCode":   call.MeetingCode, // Primary identifier
			"id":            call.ID.String(), // UUID for backward compatibility
			"title":         call.Title,
			"status":        call.Status,
			"roomName":      call.RoomName,
			"guestsAllowed": call.GuestsAllowed,
		})
		return
	}

	// Authenticated user → Return full data with recording status
	if call.Status == "ended" || call.Status == "completed" {
		c.JSON(http.StatusOK, call)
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

	call, err := resolveCallID(h.DB, callID)
	if err != nil {
		if err == gorm.ErrRecordNotFound {
			respondError(c, http.StatusNotFound, "Call not found")
		} else {
			slog.Error("failed to fetch call", "err", err, "callID", callID)
			respondError(c, http.StatusInternalServerError, "Failed to fetch call")
		}
		return
	}

	if call.Status == "ended" || call.Status == "completed" {
		respondError(c, http.StatusGone, "This meeting has ended")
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
		"token":       token,
		"serverUrl":   h.LiveKit.GetServerURL(),
		"roomName":    call.RoomName,
		"meetingCode": call.MeetingCode,
		"callIdUuid":  call.ID.String(),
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

	call, err := resolveCallID(h.DB, callID)
	if err != nil {
		if err == gorm.ErrRecordNotFound {
			respondError(c, http.StatusNotFound, "Call not found")
		} else {
			slog.Error("failed to fetch call", "err", err, "callID", callID)
			respondError(c, http.StatusInternalServerError, "Failed to fetch call")
		}
		return
	}

	if call.Status == "ended" || call.Status == "completed" {
		respondError(c, http.StatusGone, "This meeting has ended")
		return
	}

	// Check authentication status
	userIDStr, isAuthenticated := c.Get("user.subject")

	// Always require authentication
	if !isAuthenticated {
		respondError(c, http.StatusUnauthorized,
			"Authentication required. Please sign in to join.")
		return
	}

	// Check project membership (guest, member, or owner role)
	userID, err := uuid.Parse(userIDStr.(string))
	if err != nil {
		respondError(c, http.StatusBadRequest, "Invalid user ID")
		return
	}

	var projectMember models.ProjectMember
	autoJoinedProject := false
	callTeamID, err := h.resolveCallTeamID(call)
	if err != nil {
		slog.Error("call missing TeamID even before membership lookup", "callID", call.ID, "projectSlug", call.ProjectSlug, "err", err)
		respondError(c, http.StatusInternalServerError, "Failed to resolve call team")
		return
	}

	err = h.DB.Where("team_id = ? AND project_slug = ? AND user_id = ?", callTeamID, call.ProjectSlug, userID.String()).
		First(&projectMember).Error

	if err != nil {
		if err == gorm.ErrRecordNotFound {
			// User is not a project member - check team membership
			var tm models.TeamMember
			err := h.DB.Where("team_id = ? AND user_id = ?", callTeamID, userID.String()).First(&tm).Error

			if err != nil {
				if err == gorm.ErrRecordNotFound {
					// User is not a team member - auto-add as guest
					userEmail := c.GetString("user.email")
					userName := c.GetString("user.name")
					if userName == "" {
						userName = userEmail
					}

					// Add to team as guest
					tm = models.TeamMember{
						UserID:  userID.String(),
						TeamID:  callTeamID,
						Email:   userEmail,
						Name:    userName,
						Role:    "guest",
						AddedAt: time.Now(),
					}

					if err := h.DB.Create(&tm).Error; err != nil {
						slog.Error("failed to auto-add user to team", "err", err, "teamId", callTeamID, "userId", userID)
						respondError(c, http.StatusInternalServerError, "failed to join team")
						return
					}

					slog.Info("auto-added user to team as guest via call",
						"userId", userID,
						"teamId", callTeamID,
						"meetingCode", call.MeetingCode)
				} else {
					slog.Error("failed to check team membership", "err", err, "teamId", callTeamID, "userId", userID)
					respondError(c, http.StatusInternalServerError, "Failed to check team membership")
					return
				}
			}

			// Determine project role based on team role
			projectRole := "member" // Default for team members and owners
			if strings.ToLower(tm.Role) == "guest" {
				projectRole = "guest"
			}

			// Create project membership automatically
			projectMember = models.ProjectMember{
				TeamID:      callTeamID,
				ProjectSlug: call.ProjectSlug,
				UserID:      userID.String(),
				Email:       tm.Email,
				Name:        tm.Name,
				Role:        projectRole,
			}

			if err := h.DB.Create(&projectMember).Error; err != nil {
				slog.Error("failed to auto-join project", "err", err, "projectSlug", call.ProjectSlug, "userId", userID)
				respondError(c, http.StatusInternalServerError, "failed to join project")
				return
			}

			autoJoinedProject = true

			slog.Info("auto-joined user to project via call",
				"userId", userID,
				"projectSlug", call.ProjectSlug,
				"teamRole", tm.Role,
				"projectRole", projectRole,
				"meetingCode", call.MeetingCode)
		} else {
			slog.Error("failed to check project membership", "err", err, "projectSlug", call.ProjectSlug, "userId", userID)
			respondError(c, http.StatusInternalServerError, "Failed to check project membership")
			return
		}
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

	participantID := userID.String()

	if participants, err := h.LiveKit.ListParticipants(call.RoomName); err == nil {
		for _, p := range participants {
			if p.Identity == participantID && p.State == livekit.ParticipantInfo_ACTIVE {
				if c.Query("force") != "true" {
					c.JSON(http.StatusConflict, gin.H{
						"error": "You are already in this call in another tab or device",
						"code":  "USER_ALREADY_IN_CALL",
					})
					return
				}

				slog.Info("forcing new session for user", "user_id", userID, "call_id", callID)
				if err := h.LiveKit.RemoveParticipant(call.RoomName, participantID); err != nil {
					slog.Warn("failed to remove existing participant", "err", err, "participant_id", participantID)
				}

				// Wait for participant to actually leave (up to 2 seconds)
				deadline := time.Now().Add(2 * time.Second)
				participantRemoved := false

				for time.Now().Before(deadline) {
					participants, err := h.LiveKit.ListParticipants(call.RoomName)
					if err != nil {
						if strings.Contains(err.Error(), "room not found") || strings.Contains(err.Error(), "Room could not be found") {
							participantRemoved = true
							break
						}
						slog.Error("failed to list participants during force check", "err", err)
						break
					}

					found := false
					for _, p := range participants {
						if p.Identity == participantID && p.State == livekit.ParticipantInfo_ACTIVE {
							found = true
							break
						}
					}

					if !found {
						participantRemoved = true
						break
					}

					time.Sleep(200 * time.Millisecond)
				}

				if !participantRemoved {
					slog.Error("timeout waiting for participant to leave", "identity", participantID)
					c.JSON(http.StatusConflict, gin.H{
						"error": "Failed to clear previous session. Please try again.",
						"code":  "SESSION_CLEAR_TIMEOUT",
					})
					return
				}

				break
			}
		}
	}

	token, err := h.LiveKit.GenerateToken(
		call.RoomName,
		participantID,
		req.DisplayName,
	)
	if err != nil {
		respondError(c, http.StatusInternalServerError, "Failed to generate token")
		return
	}

	participant := &models.CallParticipant{
		CallID:              call.ID,
		ParticipantIdentity: participantID,
		DisplayName:         req.DisplayName,
		UserID:              &userID,
	}
	if err := h.DB.Create(participant).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "Failed to create participant")
		return
	}

	response := gin.H{
		"token":         token,
		"serverUrl":     h.LiveKit.GetServerURL(),
		"roomName":      call.RoomName,
		"meetingCode":   call.MeetingCode,
		"callIdUuid":    call.ID.String(),
		"participantId": participantID,
		"projectRole":   projectMember.Role,
		"projectSlug":   call.ProjectSlug,
	}

	// Include project info if user was auto-joined
	if autoJoinedProject {
		var project models.Project
		if err := h.DB.Where("team_id = ? AND slug = ?", callTeamID, call.ProjectSlug).First(&project).Error; err == nil {
			response["autoJoinedProject"] = true
			response["projectName"] = project.Name
		}
	}

	c.JSON(http.StatusOK, response)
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

	call, err := resolveCallID(h.DB, callID)
	if err != nil {
		if err == gorm.ErrRecordNotFound {
			respondError(c, http.StatusNotFound, "Call not found")
		} else {
			slog.Error("failed to fetch call", "err", err, "callID", callID)
			respondError(c, http.StatusInternalServerError, "Failed to fetch call")
		}
		return
	}

	// Stop any active recordings BEFORE terminating the call
	// This ensures recording stops before "meeting ended" screen appears
	var activeRecording models.CallRecording
	if err := h.DB.Where("call_id = ? AND status = ?", call.ID, "processing").First(&activeRecording).Error; err == nil {
		if h.LiveKit != nil && activeRecording.EgressID != "" {
			if err := h.LiveKit.StopRecording(activeRecording.EgressID); err != nil {
				slog.Error("failed to stop recording before ending call", "err", err, "egress_id", activeRecording.EgressID)
			} else {
				// Wait for recording to fully stop
				time.Sleep(2 * time.Second)

				// Broadcast recording stopped event
				recordingMsg := map[string]interface{}{
					"type":     "recording",
					"status":   "stopped",
					"egressId": activeRecording.EgressID,
				}
				payload, err := json.Marshal(recordingMsg)
				if err != nil {
					slog.Error("failed to marshal recording stopped message", "err", err)
					payload = []byte(`{"type": "recording", "status": "stopped"}`)
				}
				if err := h.LiveKit.PublishData(call.RoomName, payload); err != nil {
					slog.Error("failed to broadcast recording stopped event", "err", err, "room_name", call.RoomName)
				}

				// Give clients time to receive the message
				time.Sleep(1 * time.Second)
			}
		}
	}

	// Use terminateCall helper which handles everything
	if err := h.terminateCall(call, "", "", "host_ended"); err != nil {
		slog.Error("failed to terminate call", "err", err)
		// We still return success as the user intent is fulfilled (call is marked ended)
	}

	c.JSON(http.StatusOK, gin.H{"message": "Call ended successfully"})
}

// StartRecording starts recording the call
// @Summary Start recording a call (members and owners only)
// @Tags calls
// @Accept json
// @Produce json
// @Param id path string true "Call ID"
// @Param request body StartRecordingRequest false "Recording options (optional)"
// @Success 200 {object} map[string]string
// @Failure 403 {object} map[string]string "Only members and owners can start recording (guests cannot)"
// @Failure 409 {object} map[string]string "Recording already in progress"
// @Failure 404 {object} map[string]string
// @Failure 500 {object} map[string]string
// @Router /calls/{id}/recording/start [post]
func (h *Handler) StartRecording(c *gin.Context) {
	callID := c.Param("id")

	call, err := resolveCallID(h.DB, callID)
	if err != nil {
		if err == gorm.ErrRecordNotFound {
			respondError(c, http.StatusNotFound, "Call not found")
		} else {
			slog.Error("failed to fetch call", "err", err, "callID", callID)
			respondError(c, http.StatusInternalServerError, "Failed to fetch call")
		}
		return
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

	// Check user's project role (only members and owners can record, not guests)
	callTeamID, err := h.resolveCallTeamID(call)
	if err != nil {
		respondError(c, http.StatusInternalServerError, "Failed to resolve call team")
		return
	}

	var projectMember models.ProjectMember
	if err := h.DB.Where("team_id = ? AND project_slug = ? AND user_id = ?", callTeamID, call.ProjectSlug, userID.String()).
		First(&projectMember).Error; err != nil {
		respondError(c, http.StatusForbidden, "You must be a project member to start recording")
		return
	}

	if strings.ToLower(projectMember.Role) == "guest" {
		respondError(c, http.StatusForbidden, "Guests cannot start recording")
		return
	}

	var existingRecording models.CallRecording
	if err := h.DB.Where("call_id = ? AND status = ?", callUUID, "processing").First(&existingRecording).Error; err == nil {
		c.JSON(http.StatusConflict, gin.H{
			"error":       "Recording already in progress for this call",
			"recordingId": existingRecording.ID,
			"status":      existingRecording.Status,
		})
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

	egressID, err := h.startLiveKitRecording(call.RoomName, "", botCallID, teamID, videoID)
	if err != nil {
		// The LiveKit egress SDK call returned an error, but in some cases (gRPC timeout,
		// transient network blip, response parse failure) LiveKit has actually accepted
		// the request and is recording. We've seen this manifest as orphan MP4 files in
		// GCS with no DB linkage — recording done, but never visible in Dialog.
		//
		// To make the system self-heal, persist a placeholder CallRecording with status
		// "sdk_failed" and keep the video row alive. The video_recovery service polls
		// videos in "recording" state, checks for the expected GCS path, and if the file
		// exists it transitions the video to "processing" and runs the full pipeline.
		// If the file never appears in GCS (true failure), recovery cleans up the row
		// after maxAttempts (~13 min).
		slog.Error("Failed to start LiveKit recording", "error", err, "video_id", videoID, "call_id", callID)
		placeholder := models.CallRecording{
			CallID:   call.ID,
			EgressID: "PENDING-" + videoID,
			Status:   "sdk_failed",
			TeamID:   teamID,
			VideoID:  &videoID,
		}
		if dbErr := h.DB.Create(&placeholder).Error; dbErr != nil {
			slog.Error("Failed to persist sdk_failed recording placeholder; falling back to video deletion",
				"err", dbErr, "video_id", videoID)
			h.DB.Delete(&video)
		}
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

	// Broadcast recording starting event to all participants.
	// "started" is sent later only when egress is actually active.
	recordingMsg := map[string]interface{}{
		"type":     "recording",
		"status":   "starting",
		"egressId": egressID,
	}
	payload, err := json.Marshal(recordingMsg)
	if err != nil {
		slog.Error("failed to marshal recording starting message", "err", err)
		payload = []byte(`{"type": "recording", "status": "starting"}`)
	}
	if err := h.publishLiveKitData(call.RoomName, payload); err != nil {
		slog.Error("failed to broadcast recording starting event", "err", err, "room_name", call.RoomName)
	}

	c.JSON(http.StatusOK, gin.H{
		"egressId":    egressID,
		"recordingId": recording.ID,
		"videoId":     videoID,
	})
}

// StopRecording stops recording for the call but keeps the meeting active
// @Summary Stop recording a call (members and owners only)
// @Tags calls
// @Produce json
// @Param id path string true "Call ID"
// @Param egressId query string true "Egress ID"
// @Success 200 {object} map[string]string
// @Failure 403 {object} map[string]string "Only members and owners can stop recording (guests cannot)"
// @Failure 400 {object} map[string]string
// @Failure 500 {object} map[string]string
// @Router /calls/{id}/recording/stop [post]
func (h *Handler) StopRecording(c *gin.Context) {
	callID := c.Param("id")

	call, err := resolveCallID(h.DB, callID)
	if err != nil {
		if err == gorm.ErrRecordNotFound {
			respondError(c, http.StatusNotFound, "Call not found")
		} else {
			slog.Error("failed to fetch call", "err", err, "callID", callID)
			respondError(c, http.StatusInternalServerError, "Failed to fetch call")
		}
		return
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

	// Check user's project role (only members and owners can stop recording, not guests)
	callTeamID, err := h.resolveCallTeamID(call)
	if err != nil {
		respondError(c, http.StatusInternalServerError, "Failed to resolve call team")
		return
	}

	var projectMember models.ProjectMember
	if err := h.DB.Where("team_id = ? AND project_slug = ? AND user_id = ?", callTeamID, call.ProjectSlug, userID.String()).
		First(&projectMember).Error; err != nil {
		respondError(c, http.StatusForbidden, "You must be a project member to stop recording")
		return
	}

	if strings.ToLower(projectMember.Role) == "guest" {
		respondError(c, http.StatusForbidden, "Guests cannot stop recording")
		return
	}

	// Find the specific recording for this call (scoped by both egress_id AND call_id)
	// This ensures we only stop recordings belonging to this call, not other active calls
	var recording models.CallRecording
	if err := h.DB.Where("egress_id = ? AND call_id = ?", egressID, callUUID).First(&recording).Error; err != nil {
		if err == gorm.ErrRecordNotFound {
			respondError(c, http.StatusNotFound, "Recording not found")
		} else {
			respondError(c, http.StatusInternalServerError, "Failed to fetch recording")
		}
		return
	}

	// Stop recording only; meeting should continue running.
	if err := h.stopLiveKitRecording(egressID); err != nil {
		errMsg := strings.ToLower(err.Error())
		alreadyFinalized := strings.Contains(errMsg, "failed_precondition") ||
			strings.Contains(errMsg, "cannot be stopped") ||
			strings.Contains(errMsg, "egress_failed") ||
			strings.Contains(errMsg, "egress_aborted") ||
			strings.Contains(errMsg, "egress_complete")

		if !alreadyFinalized {
			slog.Error("failed to stop recording", "err", err, "call_id", callID, "egress_id", egressID)
			respondError(c, http.StatusInternalServerError, "Failed to stop recording")
			return
		}

		// If egress already finalized, return success so UI is not stuck retrying.
		// Try to classify final state for persistence.
		finalStatus := "stopped"
		if h.LiveKit != nil {
			if info, statusErr := h.LiveKit.GetEgressStatus(egressID); statusErr == nil && info != nil {
				if info.Status == livekit.EgressStatus_EGRESS_FAILED || info.Status == livekit.EgressStatus_EGRESS_ABORTED {
					finalStatus = "failed"
				}
			}
		}
		recording.Status = finalStatus
		if saveErr := h.DB.Save(&recording).Error; saveErr != nil {
			slog.Error("failed to persist finalized recording status", "err", saveErr, "recording_id", recording.ID, "status", finalStatus)
		}

		slog.Warn("recording already finalized before stop request",
			"call_id", callID,
			"egress_id", egressID,
			"status", finalStatus,
			"error", err)

		c.JSON(http.StatusOK, gin.H{
			"message": "Recording already finalized",
			"status":  finalStatus,
		})
		return
	}

	// Mark as stopped immediately so:
	// 1) GetCall no longer reports recording active
	// 2) users can start another recording session right away
	// The egress_ended webhook will later finalize it to completed/failed.
	recording.Status = "stopped"
	if err := h.DB.Save(&recording).Error; err != nil {
		slog.Error("failed to update recording status", "err", err)
	}

	recordingMsg := map[string]interface{}{
		"type":     "recording",
		"status":   "stopped",
		"egressId": egressID,
	}
	payload, err := json.Marshal(recordingMsg)
	if err != nil {
		slog.Error("failed to marshal recording stopped message", "err", err)
		payload = []byte(`{"type": "recording", "status": "stopped"}`)
	}
	if err := h.publishLiveKitData(call.RoomName, payload); err != nil {
		slog.Error("failed to broadcast recording stopped event", "err", err, "room_name", call.RoomName)
	}

	c.JSON(http.StatusOK, gin.H{
		"message": "Recording stopped; meeting continues",
	})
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

	call, err := resolveCallID(h.DB, callID)
	if err != nil {
		respondError(c, http.StatusNotFound, "Call not found")
		return
	}
	callUUID := call.ID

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
	if err := h.DB.Where("team_id = ?", teamID).
		Or("team_id IS NULL AND project_slug IN (SELECT slug FROM projects WHERE team_id = ?)", teamID).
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
	Participants int       `json:"participants"`
}

// GetActiveCalls retrieves all active calls with live participant counts from LiveKit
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

	var calls []models.Call
	err := h.DB.
		Where("calls.team_id = ?", teamID).
		Where("calls.status = ?", "active").
		Order("calls.started_at DESC").
		Find(&calls).Error

	if err != nil {
		slog.Error("failed to fetch active calls", "error", err)
		respondError(c, http.StatusInternalServerError, "Failed to fetch active calls")
		return
	}

	var results []ActiveCallResponse
	for _, call := range calls {
		participants, err := h.LiveKit.ListParticipants(call.RoomName)
		if err != nil {
			// Check if error is "room not found" - this means call is not truly active
			isRoomNotFound := strings.Contains(err.Error(), "room not found") ||
				strings.Contains(err.Error(), "Room could not be found") ||
				strings.Contains(err.Error(), "requested room does not exist")

			if isRoomNotFound {
				// Room doesn't exist in LiveKit but DB says active - sync issue!
				slog.Warn("Call marked as active in DB but room doesn't exist in LiveKit - auto-fixing",
					"call_id", call.ID,
					"room", call.RoomName,
					"duration", time.Since(call.CreatedAt))

				// Auto-fix: Mark call as ended to sync DB with LiveKit reality
				now := time.Now()
				if err := h.DB.Model(&call).Updates(map[string]interface{}{
					"status":   "ended",
					"ended_at": &now,
				}).Error; err != nil {
					slog.Error("Failed to auto-fix zombie call status",
						"call_id", call.ID,
						"error", err)
				}

				// Don't include in active calls list
				continue
			}

			// Other errors (network, timeout, etc.) - include call but use DB count
			slog.Warn("Failed to get live participants from LiveKit, using DB count",
				"call_id", call.ID,
				"room", call.RoomName,
				"error", err)

			results = append(results, ActiveCallResponse{
				ID:           call.ID.String(),
				MeetingCode:  call.MeetingCode,
				RoomName:     call.RoomName,
				ProjectSlug:  call.ProjectSlug,
				Title:        call.Title,
				StartedAt:    *call.StartedAt,
				Participants: call.ActiveParticipantCount,
			})
			continue
		}

		humanCount := 0
		for _, p := range participants {
			if !services.IsAutomatedParticipantIdentity(p.Identity) {
				humanCount++
			}
		}

		slog.Debug("Fetched live participant count",
			"call_id", call.ID,
			"room", call.RoomName,
			"live_count", humanCount,
			"db_count", call.ActiveParticipantCount)

		// Show all active meetings regardless of participant count
		// Call is truly active: exists in both DB and LiveKit
		results = append(results, ActiveCallResponse{
			ID:           call.ID.String(),
			MeetingCode:  call.MeetingCode,
			RoomName:     call.RoomName,
			ProjectSlug:  call.ProjectSlug,
			Title:        call.Title,
			StartedAt:    *call.StartedAt,
			Participants: humanCount,
		})
	}

	c.JSON(http.StatusOK, results)
}

type ActiveParticipantResponse struct {
	UserID      *string `json:"userId,omitempty"`
	DisplayName string  `json:"displayName"`
	Identity    string  `json:"identity"`
}

// GetActiveCallParticipants retrieves current participants in a call from LiveKit
// @Summary Get active call participants
// @Tags calls
// @Produce json
// @Param id path string true "Call ID or meeting code"
// @Success 200 {array} ActiveParticipantResponse
// @Failure 401 {object} map[string]string
// @Failure 404 {object} map[string]string
// @Failure 500 {object} map[string]string
// @Router /calls/{id}/active-participants [get]
func (h *Handler) GetActiveCallParticipants(c *gin.Context) {
	callID := c.Param("id")

	call, err := resolveCallID(h.DB, callID)
	if err != nil {
		respondError(c, http.StatusNotFound, "Call not found")
		return
	}

	if call.Status != "active" {
		respondError(c, http.StatusBadRequest, "Call is not active")
		return
	}

	participants, err := h.LiveKit.ListParticipants(call.RoomName)
	if err != nil {
		slog.Error("failed to list participants from LiveKit", "error", err, "room", call.RoomName)
		respondError(c, http.StatusInternalServerError, "Failed to fetch participants")
		return
	}

	var results []ActiveParticipantResponse
	for _, p := range participants {
		if services.IsAutomatedParticipantIdentity(p.Identity) {
			continue
		}

		result := ActiveParticipantResponse{
			DisplayName: p.Name,
			Identity:    p.Identity,
		}

		if p.Identity != "" {
			userIDStr := p.Identity
			result.UserID = &userIDStr
		}

		results = append(results, result)
	}

	c.JSON(http.StatusOK, results)
}

// GetScheduledCalls retrieves scheduled calls for the calendar within a date range
// @Summary Get scheduled calls for calendar
// @Tags calls
// @Produce json
// @Param from query string true "Start date (ISO 8601)"
// @Param to query string true "End date (ISO 8601)"
// @Success 200 {array} ScheduledCallResponse
// @Failure 400 {object} map[string]string
// @Failure 401 {object} map[string]string
// @Failure 500 {object} map[string]string
// @Router /calls/scheduled [get]
func (h *Handler) GetScheduledCalls(c *gin.Context) {
	teamID := c.GetString("team.id")
	if teamID == "" {
		respondError(c, http.StatusUnauthorized, "team not found")
		return
	}

	fromStr := c.Query("from")
	toStr := c.Query("to")

	if fromStr == "" || toStr == "" {
		respondError(c, http.StatusBadRequest, "from and to query parameters are required")
		return
	}

	from, err := time.Parse(time.RFC3339, fromStr)
	if err != nil {
		respondError(c, http.StatusBadRequest, "invalid from date format")
		return
	}

	to, err := time.Parse(time.RFC3339, toStr)
	if err != nil {
		respondError(c, http.StatusBadRequest, "invalid to date format")
		return
	}

	var calls []models.Call

	// Query calls that are scheduled within the date range OR are currently active
	// Include calls from projects in the user's team
	err = h.DB.
		Where("calls.team_id = ?", teamID).
		Where("(calls.scheduled_start_time BETWEEN ? AND ? OR calls.status = ?)", from, to, "active").
		Order("calls.scheduled_start_time ASC").
		Find(&calls).Error

	if err != nil {
		slog.Error("failed to fetch scheduled calls", "error", err)
		respondError(c, http.StatusInternalServerError, "Failed to fetch scheduled calls")
		return
	}

	// Enrich calls with attendee and organizer information
	response := make([]ScheduledCallResponse, len(calls))
	for i, call := range calls {
		response[i] = ScheduledCallResponse{
			ID:                   call.ID.String(),
			Title:                call.Title,
			ProjectSlug:          call.ProjectSlug,
			MeetingCode:          call.MeetingCode,
			CreatedAt:            call.CreatedAt.Format(time.RFC3339),
			RecurrenceExceptions: []string{},
		}

		if call.Description != "" {
			response[i].Description = &call.Description
		}
		if call.ScheduledStartTime != nil {
			startStr := call.ScheduledStartTime.Format(time.RFC3339)
			response[i].ScheduledStartTime = &startStr
		}
		if call.ScheduledEndTime != nil {
			endStr := call.ScheduledEndTime.Format(time.RFC3339)
			response[i].ScheduledEndTime = &endStr
		}
		if call.Timezone != "" {
			response[i].Timezone = &call.Timezone
		}
		if call.CreatedBy != nil {
			createdByStr := call.CreatedBy.String()
			response[i].CreatedBy = &createdByStr
		}
		if call.Location != "" {
			response[i].Location = &call.Location
		}
		if call.RecurrenceRule != "" {
			response[i].RecurrenceRule = &call.RecurrenceRule
		}
		if call.RecurrenceEndDate != nil {
			endDateStr := call.RecurrenceEndDate.Format(time.RFC3339)
			response[i].RecurrenceEndDate = &endDateStr
		}

		// Fetch organizer name
		if call.CreatedBy != nil {
			var creator models.User
			if err := h.DB.Select("name").Where("id = ?", call.CreatedBy).First(&creator).Error; err == nil {
				response[i].OrganizerName = &creator.Name
			}
		}

		// Fetch attendees with RSVP status
		var rsvps []models.UserCallRSVP
		if err := h.DB.Where("call_id = ?", call.ID).Find(&rsvps).Error; err == nil {
			userIDs := make([]string, len(rsvps))
			for j, rsvp := range rsvps {
				userIDs[j] = rsvp.UserID.String()
			}

			if len(userIDs) > 0 {
				var users []models.User
				if err := h.DB.Where("id IN ?", userIDs).Find(&users).Error; err == nil {
					userMap := make(map[string]models.User)
					for _, user := range users {
						userMap[user.ID] = user
					}

					attendees := make([]CallAttendee, 0, len(rsvps))
					for _, rsvp := range rsvps {
						rsvpUserIDStr := rsvp.UserID.String()
						if user, ok := userMap[rsvpUserIDStr]; ok {
							attendee := CallAttendee{
								ID:    user.ID,
								Email: user.Email,
								Name:  user.Name,
							}
							if user.AvatarURL != nil {
								attendee.Avatar = user.AvatarURL
							}
							if rsvp.Status != "" {
								attendee.RsvpStatus = &rsvp.Status
							}
							// Set role: organizer if creator, otherwise attendee
							if call.CreatedBy != nil && user.ID == call.CreatedBy.String() {
								role := "organizer"
								attendee.Role = &role
							} else {
								role := "attendee"
								attendee.Role = &role
							}
							attendees = append(attendees, attendee)
						}
					}
					response[i].Attendees = attendees
				}
			}
		}
	}

	c.JSON(http.StatusOK, response)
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

	call, err := resolveCallID(h.DB, callID)
	if err != nil {
		if err == gorm.ErrRecordNotFound {
			respondError(c, http.StatusNotFound, "Call not found")
		} else {
			slog.Error("failed to fetch call", "err", err, "callID", callID)
			respondError(c, http.StatusInternalServerError, "Failed to fetch call")
		}
		return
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
		"meetingCode": call.MeetingCode,
		"id":          call.ID.String(),
		"title":       call.Title,
		"status":      call.Status,
		"createdAt":   call.CreatedAt,
		"startedAt":   call.StartedAt,
		"endedAt":     call.EndedAt,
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

	call, err := resolveCallID(h.DB, callID)
	if err != nil {
		if err == gorm.ErrRecordNotFound {
			respondError(c, http.StatusNotFound, "Call not found")
		} else {
			slog.Error("failed to fetch call", "err", err, "callID", callID)
			respondError(c, http.StatusInternalServerError, "Failed to fetch call")
		}
		return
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

	call, err := resolveCallID(h.DB, callID)
	if err != nil {
		if err == gorm.ErrRecordNotFound {
			respondError(c, http.StatusNotFound, "Call not found")
		} else {
			slog.Error("failed to fetch call", "err", err, "callID", callID)
			respondError(c, http.StatusInternalServerError, "Failed to fetch call")
		}
		return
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

	call, err := resolveCallID(h.DB, callID)
	if err != nil {
		if err == gorm.ErrRecordNotFound {
			respondError(c, http.StatusNotFound, "Call not found")
		} else {
			slog.Error("failed to fetch call", "err", err, "callID", callID)
			respondError(c, http.StatusInternalServerError, "Failed to fetch call")
		}
		return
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

// terminateCall handles the logic for ending a call:
// 1. Updates DB status to "ended"
// 2. Deletes the room (kicking all participants) - this effectively stops recordings too
// 3. Explicitly cleans up recordings in DB/LiveKit for correctness
func (h *Handler) terminateCall(call *models.Call, videoID string, projectSlug string, reason string) error {
	now := time.Now()
	call.Status = "ended"
	call.EndedAt = &now
	if err := h.DB.Save(call).Error; err != nil {
		return fmt.Errorf("failed to update call status: %w", err)
	}

	// Queue duration calculation as a background job
	// This prevents blocking call termination and provides retry logic
	if h.DurationWorker != nil {
		h.DurationWorker.QueueCalculation(call.ID)
	} else {
		slog.Warn("DurationWorker not initialized, skipping duration calculation", "callID", call.ID)
	}

	if h.LiveKit != nil {
		// Broadcast "call_ended" event to all participants
		// Include videoId and projectSlug if available so frontend can navigate to the project
		if strings.TrimSpace(reason) == "" {
			reason = "host_ended"
		}
		callEndedData := map[string]interface{}{
			"type":   "call_ended",
			"reason": reason,
		}
		if videoID != "" {
			callEndedData["videoId"] = videoID
		}
		if projectSlug != "" {
			callEndedData["projectSlug"] = projectSlug
		}
		payload, err := json.Marshal(callEndedData)
		if err != nil {
			slog.Error("failed to marshal call_ended payload", "err", err)
			payload = []byte(fmt.Sprintf(`{"type":"call_ended","reason":"%s"}`, reason))
		}
		if err := h.LiveKit.PublishData(call.RoomName, payload); err != nil {
			slog.Error("failed to broadcast call_ended event", "err", err, "room", call.RoomName)
		}

		// Give clients a moment to receive the message before cutting the connection
		time.Sleep(1 * time.Second)

		// Delete the room *first* to kick all participants immediately
		// This provides the most responsive UX.
		// We treat room not found as success (already closed)
		if err := h.LiveKit.DeleteRoom(call.RoomName); err != nil {
			if !strings.Contains(err.Error(), "room not found") && !strings.Contains(err.Error(), "Room could not be found") {
				slog.Error("failed to delete room on call end", "err", err, "room", call.RoomName)
				// We continue to cleanup recordings even if room delete fails (though it might be what stops them)
			}
		}

		// Cleanup active recordings for THIS call only (scoped by call_id)
		// We do this after kicking users so they don't wait for Egress API
		// Note: This only affects recordings for the current call, not other active calls
		var activeRecordings []models.CallRecording
		if err := h.DB.Where("call_id = ? AND status = ?", call.ID, "processing").Find(&activeRecordings).Error; err == nil && len(activeRecordings) > 0 {
			for _, recording := range activeRecordings {
				// We attempt to stop them explicitly, but deleting the room should have triggered it.
				// We run this to ensure we get the correct status/cleanup.
				go func(rec models.CallRecording) {
					if err := h.LiveKit.StopRecording(rec.EgressID); err != nil {
						slog.Error("failed to explicit-stop recording on call end", "err", err, "egress_id", rec.EgressID)
					}
				}(recording)

				// Update DB status immediately
				recording.Status = "processing"
				h.DB.Save(&recording)
			}
		}
	}
	return nil
}

// GetCallRSVP retrieves RSVP statuses for a call
// @Summary Get RSVP statuses for a call
// @Tags calls
// @Accept json
// @Produce json
// @Param id path string true "Call ID"
// @Success 200 {array} models.UserCallRSVP
// @Failure 404 {object} map[string]string
// @Router /calls/:id/rsvp [get]
func (h *Handler) GetCallRSVP(c *gin.Context) {
	callID := c.Param("id")

	// Try UUID first, then fallback to meeting code
	var call models.Call
	if err := h.DB.Where("id = ? OR meeting_code = ?", callID, callID).First(&call).Error; err != nil {
		respondError(c, http.StatusNotFound, "Call not found")
		return
	}

	var rsvps []models.UserCallRSVP
	if err := h.DB.Where("call_id = ?", call.ID).Find(&rsvps).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "Failed to fetch RSVP data")
		return
	}

	c.JSON(http.StatusOK, rsvps)
}

// UpdateCallRSVP updates RSVP status for a user on a call
// @Summary Update RSVP status for a call
// @Tags calls
// @Accept json
// @Produce json
// @Param id path string true "Call ID"
// @Param request body object{status=string} true "RSVP status (accepted, declined, tentative, awaiting)"
// @Success 200 {object} models.UserCallRSVP
// @Failure 400 {object} map[string]string
// @Failure 404 {object} map[string]string
// @Router /calls/:id/rsvp [patch]
func (h *Handler) UpdateCallRSVP(c *gin.Context) {
	var req struct {
		Status string `json:"status" binding:"required,oneof=accepted declined tentative awaiting"`
	}

	if err := c.ShouldBindJSON(&req); err != nil {
		respondError(c, http.StatusBadRequest, err.Error())
		return
	}

	userID := c.GetString("user_id")
	if userID == "" {
		respondError(c, http.StatusUnauthorized, "User not authenticated")
		return
	}

	callID := c.Param("id")
	userUUID, err := uuid.Parse(userID)
	if err != nil {
		respondError(c, http.StatusBadRequest, "Invalid user ID")
		return
	}

	// Find the call
	var call models.Call
	if err := h.DB.Where("id = ? OR meeting_code = ?", callID, callID).First(&call).Error; err != nil {
		respondError(c, http.StatusNotFound, "Call not found")
		return
	}

	// Check if user is invited
	isInvited := false

	// Check if user is in invited list
	if len(call.InvitedUserIDs) > 0 {
		for _, invitedID := range call.InvitedUserIDs {
			if invitedID == userID {
				isInvited = true
				break
			}
		}
	}

	// Check if user is creator
	if call.CreatedBy != nil && call.CreatedBy.String() == userID {
		isInvited = true
	}

	// Check if whole team was invited (allow any team member)
	if call.InviteWholeTeam && !isInvited {
		// Verify user is in the same team
		var userTeam models.User
		if err := h.DB.Where("id = ?", userUUID).First(&userTeam).Error; err == nil {
			// User exists, assume same team for now (would need team validation in real app)
			isInvited = true
		}
	}

	if !isInvited {
		respondError(c, http.StatusForbidden, "User is not invited to this call")
		return
	}

	// Find or create RSVP record
	var rsvp models.UserCallRSVP
	result := h.DB.Where("call_id = ? AND user_id = ?", call.ID, userUUID).First(&rsvp)

	if result.Error == gorm.ErrRecordNotFound {
		// Create new RSVP
		rsvp = models.UserCallRSVP{
			CallID: call.ID,
			UserID: userUUID,
			Status: req.Status,
		}
		if err := h.DB.Create(&rsvp).Error; err != nil {
			respondError(c, http.StatusInternalServerError, "Failed to create RSVP")
			return
		}
	} else if result.Error != nil {
		respondError(c, http.StatusInternalServerError, "Failed to fetch RSVP")
		return
	} else {
		// Update existing RSVP
		if err := h.DB.Model(&rsvp).Update("status", req.Status).Error; err != nil {
			respondError(c, http.StatusInternalServerError, "Failed to update RSVP")
			return
		}
	}

	c.JSON(http.StatusOK, rsvp)
}

// GenerateRecurringCallInstances generates Call instances for recurring meetings
// This is called when a recurring call is created
func (h *Handler) GenerateRecurringCallInstances(parentCall *models.Call) error {
	if parentCall.RecurrenceRule == "" || parentCall.ScheduledStartTime == nil {
		return nil // Not a recurring call
	}

	// Get team members if whole team is invited
	var invitedUserIDs []string
	if parentCall.InviteWholeTeam {
		// Will be resolved at call start time to include all team members then
		invitedUserIDs = []string{} // Empty initially, resolved at execution
	} else {
		invitedUserIDs = parentCall.InvitedUserIDs
	}

	// Generate instances for the next 2 years or until recurrence end date
	instances, err := utils.GenerateRecurrenceInstances(
		*parentCall.ScheduledStartTime,
		parentCall.RecurrenceRule,
		parentCall.RecurrenceEndDate,
	)
	if err != nil {
		return fmt.Errorf("failed to generate recurrence instances: %w", err)
	}

	// Skip the first instance (it's the parent call)
	for i := 1; i < len(instances); i++ {
		startTime := instances[i]
		duration := time.Hour // Default 1 hour
		if parentCall.ScheduledEndTime != nil {
			duration = parentCall.ScheduledEndTime.Sub(*parentCall.ScheduledStartTime)
		}
		endTime := startTime.Add(duration)

		// Create instance call with unique ID
		instanceID := uuid.New()
		instanceCall := models.Call{
			ID:                 instanceID,
			ProjectSlug:        parentCall.ProjectSlug,
			Title:              parentCall.Title,
			Description:        parentCall.Description,
			Status:             "scheduled",
			ScheduledStartTime: &startTime,
			ScheduledEndTime:   &endTime,
			Timezone:           parentCall.Timezone,
			ParentCallID:       &parentCall.ID,
			InvitedUserIDs:     invitedUserIDs,
			InviteWholeTeam:    parentCall.InviteWholeTeam,
			CreatedBy:          parentCall.CreatedBy,
		}

		// Generate unique meeting code and room name
		instanceCall.MeetingCode = utils.GenerateMeetingCode()
		instanceCall.RoomName = fmt.Sprintf("call_%s", instanceID.String())

		if err := h.DB.Create(&instanceCall).Error; err != nil {
			slog.Error("failed to create recurring call instance", "error", err, "parent_id", parentCall.ID)
			continue // Continue creating other instances even if one fails
		}

		// Create RSVP records for invited users
		for _, userID := range invitedUserIDs {
			userUUID, err := uuid.Parse(userID)
			if err != nil {
				continue
			}

			rsvp := models.UserCallRSVP{
				CallID: instanceCall.ID,
				UserID: userUUID,
				Status: "awaiting",
			}
			h.DB.Create(&rsvp)
		}
	}

	return nil
}

// ResolveTeamMembersForCall expands inviteWholeTeam to actual user IDs
// This should be called at call start time to include all current team members
func (h *Handler) ResolveTeamMembersForCall(call *models.Call) ([]string, error) {
	// Start with explicitly invited users
	invitedUserIDs := call.InvitedUserIDs

	if call.InviteWholeTeam {
		// Get the creator's team
		if call.CreatedBy == nil {
			return invitedUserIDs, nil
		}

		var userCurrentTeam models.UserCurrentTeam
		if err := h.DB.Where("user_id = ?", call.CreatedBy.String()).First(&userCurrentTeam).Error; err != nil {
			slog.Warn("could not find team for user", "user_id", call.CreatedBy.String())
			return invitedUserIDs, nil
		}

		// Get all members of this team
		var teamMembers []models.UserCurrentTeam
		if err := h.DB.Where("team_id = ?", userCurrentTeam.TeamID).Find(&teamMembers).Error; err != nil {
			slog.Error("failed to fetch team members", "error", err, "team_id", userCurrentTeam.TeamID)
			return invitedUserIDs, nil
		}

		// Add all team members to invited list (avoiding duplicates)
		memberSet := make(map[string]bool)
		for _, id := range invitedUserIDs {
			memberSet[id] = true
		}

		for _, member := range teamMembers {
			memberSet[member.UserID] = true
		}

		// Convert back to slice
		invitedUserIDs = make([]string, 0, len(memberSet))
		for userID := range memberSet {
			invitedUserIDs = append(invitedUserIDs, userID)
		}
	}

	return invitedUserIDs, nil
}

// CreateRSVPsForCall creates RSVP records for all invited users on a call
// Called after creating a call or when adding/inviting users
func (h *Handler) CreateRSVPsForCall(callID uuid.UUID, userIDs []string) error {
	for _, userID := range userIDs {
		userUUID, err := uuid.Parse(userID)
		if err != nil {
			continue
		}

		// Check if RSVP already exists
		var existingRSVP models.UserCallRSVP
		result := h.DB.Where("call_id = ? AND user_id = ?", callID, userUUID).First(&existingRSVP)

		if result.Error == gorm.ErrRecordNotFound {
			rsvp := models.UserCallRSVP{
				CallID: callID,
				UserID: userUUID,
				Status: "awaiting",
			}
			if err := h.DB.Create(&rsvp).Error; err != nil {
				slog.Error("failed to create RSVP record", "error", err, "call_id", callID, "user_id", userID)
			}
		}
	}

	return nil

}

// GetTeamInviteCodeByMeetingCode godoc
// @Summary Get guest invite code for a meeting
// @Description Returns/creates a 4-digit guest-intent team invite code for the organization that owns the meeting
// @Tags calls
// @Produce json
// @Param meetingCode path string true "Meeting code (e.g., 123-456-789)"
// @Success 200 {object} map[string]string
// @Failure 404 {object} ErrorEnvelope
// @Failure 400 {object} ErrorEnvelope
// @Failure 500 {object} ErrorEnvelope
// @Router /calls/team-invite-code/{meetingCode} [get]
func (h *Handler) GetTeamInviteCodeByMeetingCode(c *gin.Context) {
	meetingCode := c.Param("meetingCode")

	var call models.Call
	if err := h.DB.Where("meeting_code = ?", meetingCode).First(&call).Error; err != nil {
		if err == gorm.ErrRecordNotFound {
			respondError(c, http.StatusNotFound, "Meeting not found")
		} else {
			slog.Error("failed to find meeting", "err", err, "meetingCode", meetingCode)
			respondError(c, http.StatusInternalServerError, "Failed to find meeting")
		}
		return
	}

	// Get team from project (call is linked to project, project is linked to team)
	if call.ProjectSlug == "" {
		respondError(c, http.StatusBadRequest, "Meeting not associated with a project")
		return
	}

	var project models.Project
	callTeamID, err := h.resolveCallTeamID(&call)
	if err != nil {
		respondError(c, http.StatusInternalServerError, "Failed to resolve call team")
		return
	}
	if err := h.DB.Where("team_id = ? AND slug = ?", callTeamID, call.ProjectSlug).First(&project).Error; err != nil {
		if err == gorm.ErrRecordNotFound {
			respondError(c, http.StatusNotFound, "Project not found")
		} else {
			slog.Error("failed to find project", "err", err, "projectSlug", call.ProjectSlug)
			respondError(c, http.StatusInternalServerError, "Failed to find project")
		}
		return
	}

	teamID := project.TeamID
	if teamID == "" {
		respondError(c, http.StatusBadRequest, "Project not associated with a team")
		return
	}

	var invite models.TeamInvite
	err = h.DB.Where("team_id = ? AND expires_at > ? AND role = ?", teamID, time.Now().UTC(), "guest").
		Order("created_at DESC").
		First(&invite).Error

	if err != nil {
		if err == gorm.ErrRecordNotFound {
			token := generate4DigitCode(h.DB)
			invite = models.TeamInvite{
				ID:        uuid.NewString(),
				TeamID:    teamID,
				Token:     token,
				Email:     "",
				Role:      "guest",
				InvitedBy: nil,
				CreatedAt: time.Now().UTC(),
				ExpiresAt: time.Now().UTC().Add(24 * time.Hour),
			}
			if err := h.DB.Create(&invite).Error; err != nil {
				slog.Error("failed to generate invite code", "err", err, "teamId", teamID)
				respondError(c, http.StatusInternalServerError, "Failed to generate invite code")
				return
			}
		} else {
			slog.Error("failed to get invite code", "err", err, "teamId", teamID)
			respondError(c, http.StatusInternalServerError, "Failed to get invite code")
			return
		}
	}

	c.JSON(http.StatusOK, gin.H{
		"teamInviteCode": invite.Token,
		"teamId":         teamID,
		"projectSlug":    call.ProjectSlug,
	})
}

func generate4DigitCode(db *gorm.DB) string {
	var token string
	for i := 0; i < 10; i++ {
		n, _ := rand.Int(rand.Reader, big.NewInt(10000))
		token = fmt.Sprintf("%04d", n.Int64())
		var cnt int64
		if err := db.Model(&models.TeamInvite{}).
			Where("token = ? AND expires_at > ?", token, time.Now().UTC()).
			Count(&cnt).Error; err == nil && cnt == 0 {
			break
		}
	}
	return token
}

// UpdateHandRaise handles raising and lowering hand during a call
// @Summary      Update Hand Raise Status
// @Description  Raises or lowers hand during a live call
// @Tags         Calls
// @Accept       json
// @Produce      json
// @Param        id   path      string  true  "Call ID"
// @Param        body body      object  true  "Hand raise status"
// @Success      200  {object}  map[string]interface{}
// @Failure      400  {object}  map[string]interface{}
// @Failure      401  {object}  map[string]interface{}
// @Failure      404  {object}  map[string]interface{}
// @Failure      500  {object}  map[string]interface{}
// @Router       /calls/{id}/hand-raise [post]
func (h *Handler) UpdateHandRaise(c *gin.Context) {
	callID, userID, err := h.validateCallAndUser(c)
	if err != nil {
		return
	}

	var req struct {
		Raised *bool `json:"raised" binding:"required"`
	}

	if err := c.ShouldBindJSON(&req); err != nil {
		respondError(c, http.StatusBadRequest, "Invalid request body")
		return
	}

	if req.Raised == nil {
		respondError(c, http.StatusBadRequest, "raised field is required")
		return
	}

	if *req.Raised {
		if err := h.ActivityService.LogHandRaise(callID, userID); err != nil {
			slog.Error("Failed to log hand raise", "err", err, "callID", callID, "userID", userID)
			respondError(c, http.StatusInternalServerError, "Failed to log hand raise")
			return
		}
		c.JSON(http.StatusOK, gin.H{"success": true, "raised": true})
	} else {
		if err := h.ActivityService.LogHandLower(callID, userID); err != nil {
			slog.Error("Failed to log hand lower", "err", err, "callID", callID, "userID", userID)
			respondError(c, http.StatusInternalServerError, "Failed to log hand lower")
			return
		}
		c.JSON(http.StatusOK, gin.H{"success": true, "raised": false})
	}
}

// SendEmojiReaction logs when a user sends an emoji reaction during a call
// @Summary      Send Emoji Reaction
// @Description  Logs when a user sends an emoji reaction during a live call
// @Tags         Calls
// @Accept       json
// @Produce      json
// @Param        id   path      string  true  "Call ID"
// @Param        body body      object  true  "Emoji Data"
// @Success      200  {object}  map[string]interface{}
// @Failure      400  {object}  map[string]interface{}
// @Failure      401  {object}  map[string]interface{}
// @Failure      404  {object}  map[string]interface{}
// @Failure      500  {object}  map[string]interface{}
// @Router       /calls/{id}/emoji-reaction [post]
func (h *Handler) SendEmojiReaction(c *gin.Context) {
	callID, userID, err := h.validateCallAndUser(c)
	if err != nil {
		return
	}

	var req struct {
		Emoji string `json:"emoji" binding:"required"`
	}

	if err := c.ShouldBindJSON(&req); err != nil {
		respondError(c, http.StatusBadRequest, "Invalid request body")
		return
	}

	if req.Emoji == "" {
		respondError(c, http.StatusBadRequest, "Emoji is required")
		return
	}

	if err := h.ActivityService.LogEmojiReaction(callID, userID, req.Emoji); err != nil {
		slog.Error("Failed to log emoji reaction", "err", err, "callID", callID, "userID", userID, "emoji", req.Emoji)
		respondError(c, http.StatusInternalServerError, "Failed to log emoji reaction")
		return
	}

	c.JSON(http.StatusOK, gin.H{"success": true, "emoji": req.Emoji})
}

// validateCallAndUser validates call ID and user authentication
func (h *Handler) validateCallAndUser(c *gin.Context) (uuid.UUID, uuid.UUID, error) {
	callIDStr := c.Param("id")
	if callIDStr == "" {
		respondError(c, http.StatusBadRequest, "call ID required")
		return uuid.Nil, uuid.Nil, fmt.Errorf("call ID required")
	}

	var call models.Call
	var err error

	if callUUID, parseErr := uuid.Parse(callIDStr); parseErr == nil {
		err = h.DB.Where("id = ?", callUUID).First(&call).Error
	} else {
		err = h.DB.Where("meeting_code = ?", callIDStr).First(&call).Error
	}

	if err != nil {
		if err == gorm.ErrRecordNotFound {
			respondError(c, http.StatusNotFound, "call not found")
		} else {
			slog.Error("failed to fetch call", "err", err, "callID", callIDStr)
			respondError(c, http.StatusInternalServerError, "Failed to fetch call")
		}
		return uuid.Nil, uuid.Nil, err
	}

	userIDStr, isAuthenticated := c.Get("user.subject")
	if !isAuthenticated {
		respondError(c, http.StatusUnauthorized, "Authentication required")
		return uuid.Nil, uuid.Nil, fmt.Errorf("authentication required")
	}

	userID, err := uuid.Parse(userIDStr.(string))
	if err != nil {
		respondError(c, http.StatusBadRequest, "Invalid user ID")
		return uuid.Nil, uuid.Nil, err
	}

	return call.ID, userID, nil
}
