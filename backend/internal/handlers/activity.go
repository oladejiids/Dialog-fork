package handlers

import (
	"fmt"
	"net/http"
	"time"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

// ActivityHeatmap godoc
//
//	@Summary		Get team activity heatmap data
//	@Description	Returns upload and view counts per user per day for the current month.
//	@Tags			me
//	@Produce		json
//	@Success		200	{object}	ActivityHeatmapResponse
//	@Failure		500	{object}	ErrorEnvelope
//	@Router			/me/activity-heatmap [get]
func (h *Handler) ActivityHeatmap(c *gin.Context) {
	teamID := c.GetString("team.id")

	// Get year and month from query params, default to current month
	now := time.Now()
	year := now.Year()
	month := int(now.Month())

	if yearParam := c.Query("year"); yearParam != "" {
		if y, err := time.Parse("2006", yearParam); err == nil {
			year = y.Year()
		}
	}

	if monthParam := c.Query("month"); monthParam != "" {
		if m, err := time.Parse("1", monthParam); err == nil {
			month = int(m.Month())
		}
	}

	// Get month boundaries
	firstDay := time.Date(year, time.Month(month), 1, 0, 0, 0, 0, time.UTC)
	lastDay := firstDay.AddDate(0, 1, 0).Add(-time.Second)

	// Get all team members
	var members []models.TeamMember
	if err := h.DB.Where("team_id = ?", teamID).Find(&members).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}

	// Build response structure
	type DayData struct {
		Uploads int `json:"uploads"`
		Views   int `json:"views"`
	}

	type UserActivity struct {
		UserID     string          `json:"userId"`
		Name       string          `json:"name"`
		Email      string          `json:"email"`
		Avatar     string          `json:"avatarUrl,omitempty"`
		LastSeenAt *string         `json:"lastSeenAt,omitempty"`
		DayData    map[int]DayData `json:"dayData"` // day of month -> counts
	}

	// Build user ID list for batch queries
	userIDs := make([]string, len(members))
	for i, member := range members {
		userIDs[i] = member.UserID
	}

	// Batch fetch all user avatars
	var users []models.User
	h.DB.Select("id, avatar_url, last_authed_at").Where("id IN ?", userIDs).Find(&users)
	avatarMap := make(map[string]string)
	lastSeenMap := make(map[string]*time.Time)
	for _, user := range users {
		if user.AvatarURL != nil {
			avatarMap[user.ID] = *user.AvatarURL
		}
		lastSeenMap[user.ID] = user.LastAuthedAt
	}

	// Detect database type and use appropriate date extraction function
	dbName := h.DB.Dialector.Name()
	var uploadDaySQL, viewDaySQL string
	if dbName == "postgres" {
		uploadDaySQL = "EXTRACT(DAY FROM created_at)::INTEGER as day"
		viewDaySQL = "EXTRACT(DAY FROM video_views.created_at)::INTEGER as day"
	} else {
		// SQLite
		uploadDaySQL = "CAST(strftime('%d', created_at) AS INTEGER) as day"
		viewDaySQL = "CAST(strftime('%d', video_views.created_at) AS INTEGER) as day"
	}

	// Batch fetch all upload counts for the team
	type UserDayCount struct {
		UserID string
		Day    int
		Count  int64
	}
	var uploadResults []UserDayCount
	h.DB.Model(&models.Video{}).
		Select("uploaded_by_id as user_id, "+uploadDaySQL+", COUNT(*) as count").
		Where("team_id = ? AND uploaded_by_id IN ? AND created_at >= ? AND created_at <= ?",
			teamID, userIDs, firstDay, lastDay).
		Group("uploaded_by_id, day").
		Scan(&uploadResults)

	// Batch fetch all view counts for the team
	var viewResults []UserDayCount
	h.DB.Table("video_views").
		Select("video_views.user_id, "+viewDaySQL+", COUNT(*) as count").
		Joins("JOIN videos ON video_views.video_id = videos.id").
		Where("videos.team_id = ? AND video_views.user_id IN ? AND video_views.created_at >= ? AND video_views.created_at <= ?",
			teamID, userIDs, firstDay, lastDay).
		Group("video_views.user_id, day").
		Scan(&viewResults)

	// Build response structure
	response := make([]UserActivity, 0, len(members))
	for _, member := range members {
		userActivity := UserActivity{
			UserID:  member.UserID,
			Name:    member.Name,
			Email:   member.Email,
			Avatar:  avatarMap[member.UserID],
			DayData: make(map[int]DayData),
		}
		if lastSeen := lastSeenMap[member.UserID]; lastSeen != nil {
			formatted := lastSeen.Format(time.RFC3339)
			userActivity.LastSeenAt = &formatted
		}

		// Populate upload data
		for _, result := range uploadResults {
			if result.UserID == member.UserID {
				day := result.Day
				if dayData, exists := userActivity.DayData[day]; exists {
					dayData.Uploads = int(result.Count)
					userActivity.DayData[day] = dayData
				} else {
					userActivity.DayData[day] = DayData{Uploads: int(result.Count), Views: 0}
				}
			}
		}

		// Populate view data
		for _, result := range viewResults {
			if result.UserID == member.UserID {
				day := result.Day
				if dayData, exists := userActivity.DayData[day]; exists {
					dayData.Views = int(result.Count)
					userActivity.DayData[day] = dayData
				} else {
					userActivity.DayData[day] = DayData{Uploads: 0, Views: int(result.Count)}
				}
			}
		}

		response = append(response, userActivity)
	}

	c.JSON(http.StatusOK, gin.H{
		"year":  year,
		"month": month,
		"users": response,
	})
}

// GetCallActivities retrieves all activities for a call
// @Summary Get call activities
// @Description Retrieve all user activities for a specific call
// @Tags Activity
// @Accept json
// @Produce json
// @Param call_id path string true "Call ID"
// @Success 200 {array} models.CallActivity
// @Failure 400 {object} ErrorEnvelope
// @Failure 404 {object} ErrorEnvelope
// @Router /calls/{id}/activities [get]
func (h *Handler) GetCallActivities(c *gin.Context) {
	callID, err := extractUUID(c.Param("id"))
	if err != nil {
		respondError(c, http.StatusBadRequest, "Invalid call ID")
		return
	}

	activities, err := h.ActivityService.GetCallActivities(callID)
	if err != nil {
		respondError(c, http.StatusInternalServerError, "Failed to fetch activities")
		return
	}

	c.JSON(http.StatusOK, activities)
}

// GetCallParticipationSummary retrieves participation summary for a call
// @Summary Get participation summary
// @Description Retrieve participation summary for all users in a call
// @Tags Activity
// @Accept json
// @Produce json
// @Param call_id path string true "Call ID"
// @Success 200 {array} models.CallParticipationSummary
// @Failure 400 {object} ErrorEnvelope
// @Failure 404 {object} ErrorEnvelope
// @Router /calls/{id}/participation [get]
func (h *Handler) GetCallParticipationSummary(c *gin.Context) {
	callID, err := extractUUID(c.Param("id"))
	if err != nil {
		respondError(c, http.StatusBadRequest, "Invalid call ID")
		return
	}

	summary, err := h.ActivityService.GetParticipationSummary(callID)
	if err != nil {
		respondError(c, http.StatusInternalServerError, "Failed to fetch participation summary")
		return
	}

	c.JSON(http.StatusOK, summary)
}

// RecalculateCallDurations manually triggers duration calculation for a call
// @Summary Recalculate device durations
// @Description Manually trigger duration calculation for mic, camera, and screen share
// @Tags Activity
// @Accept json
// @Produce json
// @Param id path string true "Call ID"
// @Success 200 {object} map[string]interface{}
// @Failure 400 {object} ErrorEnvelope
// @Router /calls/{id}/activities/recalculate-durations [post]
func (h *Handler) RecalculateCallDurations(c *gin.Context) {
	callID, err := extractUUID(c.Param("id"))
	if err != nil {
		respondError(c, http.StatusBadRequest, "Invalid call ID")
		return
	}

	if err := h.ActivityService.CalculateCallDurations(callID); err != nil {
		respondError(c, http.StatusInternalServerError, "Failed to calculate durations")
		return
	}

	c.JSON(http.StatusOK, gin.H{"success": true, "message": "Durations recalculated successfully"})
}

// GetUserCallActivities retrieves activities for a specific user in a call
// @Summary Get user activities in call
// @Description Retrieve all activities for a specific user in a call
// @Tags Activity
// @Accept json
// @Produce json
// @Param call_id path string true "Call ID"
// @Param user_id path string true "User ID"
// @Success 200 {array} models.CallActivity
// @Failure 400 {object} ErrorEnvelope
// @Failure 404 {object} ErrorEnvelope
// @Router /calls/{id}/users/{user_id}/activities [get]
func (h *Handler) GetUserCallActivities(c *gin.Context) {
	callID, err := extractUUID(c.Param("id"))
	if err != nil {
		respondError(c, http.StatusBadRequest, "Invalid call ID")
		return
	}

	userID, err := extractUUID(c.Param("user_id"))
	if err != nil {
		respondError(c, http.StatusBadRequest, "Invalid user ID")
		return
	}

	activities, err := h.ActivityService.GetUserActivities(callID, userID)
	if err != nil {
		respondError(c, http.StatusInternalServerError, "Failed to fetch user activities")
		return
	}

	c.JSON(http.StatusOK, activities)
}

// Unified activity logging request
type LogActivityAPIRequest struct {
	ActivityType   string          `json:"activityType" binding:"required"` // "device_switch", "speaker_toggle", "mic_toggle", "camera_toggle", "caption_toggle"
	Action         string          `json:"action,omitempty"`                // For toggles: "mute"/"unmute", "enable"/"disable"
	DeviceType     string          `json:"deviceType,omitempty"`            // "microphone", "speaker", "camera"
	DeviceID       string          `json:"deviceId,omitempty"`
	DeviceName     string          `json:"deviceName,omitempty"`
	FromDevice     DeviceAPIObject `json:"fromDevice,omitempty"`     // For device switches
	ToDevice       DeviceAPIObject `json:"toDevice,omitempty"`       // For device switches
	IdempotencyKey string          `json:"idempotencyKey,omitempty"` // Prevent duplicate activities
}

type DeviceAPIObject struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

// LogActivityFromFrontend handles all activity logging from frontend
// @Summary Log user activity
// @Description Record user activities like device switches, speaker toggles, etc.
// @Tags Activity
// @Accept json
// @Produce json
// @Param id path string true "Call ID"
// @Param request body LogActivityAPIRequest true "Activity details"
// @Success 200 {object} map[string]interface{}
// @Router /calls/{id}/activities [post]
func (h *Handler) LogActivityFromFrontend(c *gin.Context) {
	callID, err := extractUUID(c.Param("id"))
	if err != nil {
		respondError(c, http.StatusBadRequest, "Invalid call ID")
		return
	}

	userIDStr := c.GetString("user.subject")
	userID, err := extractUUID(userIDStr)
	if err != nil {
		respondError(c, http.StatusUnauthorized, "Invalid user ID")
		return
	}

	var apiReq LogActivityAPIRequest
	if err := c.ShouldBindJSON(&apiReq); err != nil {
		respondError(c, http.StatusBadRequest, "Invalid request")
		return
	}

	// Check for duplicate using idempotency key
	if apiReq.IdempotencyKey != "" {
		var existing models.CallActivity
		err := h.DB.Where("idempotency_key = ?", apiReq.IdempotencyKey).First(&existing).Error
		if err == nil {
			c.JSON(http.StatusOK, gin.H{"success": true, "duplicate": true, "activityId": existing.ID})
			return
		}
	}

	switch apiReq.ActivityType {
	case "device_switch":
		if err := h.handleDeviceSwitch(callID, userID, &apiReq); err != nil {
			respondError(c, http.StatusInternalServerError, err.Error())
			return
		}

	case "speaker_toggle", "mic_toggle", "camera_toggle", "caption_toggle":
		if err := h.handleDeviceToggle(callID, userID, &apiReq); err != nil {
			respondError(c, http.StatusInternalServerError, err.Error())
			return
		}

	default:
		respondError(c, http.StatusBadRequest, fmt.Sprintf("Unknown activity type: %s", apiReq.ActivityType))
		return
	}

	c.JSON(http.StatusOK, gin.H{"success": true})
}

func (h *Handler) handleDeviceSwitch(callID, userID uuid.UUID, apiReq *LogActivityAPIRequest) error {
	if apiReq.DeviceType == "" || apiReq.FromDevice.ID == "" || apiReq.ToDevice.ID == "" {
		return fmt.Errorf("device_switch requires deviceType, fromDevice, and toDevice")
	}

	deviceType, err := parseDeviceType(apiReq.DeviceType)
	if err != nil {
		return fmt.Errorf("invalid device type: %w", err)
	}

	req := models.DeviceSwitchRequest{
		CallID:     callID,
		UserID:     userID,
		DeviceType: deviceType,
		FromDevice: models.Device{
			ID:   apiReq.FromDevice.ID,
			Name: apiReq.FromDevice.Name,
		},
		ToDevice: models.Device{
			ID:   apiReq.ToDevice.ID,
			Name: apiReq.ToDevice.Name,
		},
		IdempotencyKey: apiReq.IdempotencyKey,
	}

	return h.ActivityService.LogDeviceSwitchWithIdempotency(req)
}

func (h *Handler) handleDeviceToggle(callID, userID uuid.UUID, apiReq *LogActivityAPIRequest) error {
	// Handle caption toggle separately (not a device type)
	if apiReq.ActivityType == "caption_toggle" {
		var action models.ToggleAction
		switch apiReq.Action {
		case "disable":
			action = models.ToggleActionDisable
		case "enable":
			action = models.ToggleActionEnable
		default:
			return fmt.Errorf("invalid action for caption toggle: %s (must be enable/disable)", apiReq.Action)
		}

		state := "disabled"
		if action == models.ToggleActionEnable {
			state = "enabled"
		}

		details := &models.ActivityDetails{
			State: state,
		}

		return h.ActivityService.LogActivity(callID, userID, models.ActivityTypeCaptionChange, details)
	}

	// Determine device type from activity type or explicit deviceType field
	var deviceTypeStr string
	switch apiReq.ActivityType {
	case "speaker_toggle":
		deviceTypeStr = "speaker"
	case "mic_toggle":
		deviceTypeStr = "microphone"
	case "camera_toggle":
		deviceTypeStr = "camera"
	default:
		if apiReq.DeviceType != "" {
			deviceTypeStr = apiReq.DeviceType
		} else {
			return fmt.Errorf("cannot determine device type for activity: %s", apiReq.ActivityType)
		}
	}

	deviceType, err := parseDeviceType(deviceTypeStr)
	if err != nil {
		return fmt.Errorf("invalid device type: %w", err)
	}

	// Parse action
	var action models.ToggleAction
	switch apiReq.Action {
	case "mute", "disable":
		action = models.ToggleActionDisable
	case "unmute", "enable":
		action = models.ToggleActionEnable
	default:
		return fmt.Errorf("invalid action: %s (must be mute/unmute or enable/disable)", apiReq.Action)
	}

	req := models.DeviceToggleRequest{
		CallID:     callID,
		UserID:     userID,
		DeviceType: deviceType,
		Action:     action,
		Device: models.Device{
			ID:   apiReq.DeviceID,
			Name: apiReq.DeviceName,
		},
	}

	return h.ActivityService.LogDeviceToggle(req)
}

func parseDeviceType(deviceType string) (models.DeviceType, error) {
	switch deviceType {
	case "microphone":
		return models.DeviceTypeMicrophone, nil
	case "speaker":
		return models.DeviceTypeSpeaker, nil
	case "camera":
		return models.DeviceTypeCamera, nil
	default:
		return 0, fmt.Errorf("unknown device type: %s", deviceType)
	}
}
