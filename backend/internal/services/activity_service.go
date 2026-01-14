package services

import (
	"encoding/json"
	"fmt"
	"log/slog"
	"strings"
	"time"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/google/uuid"
	"gorm.io/gorm"
)

type ActivityService struct {
	DB *gorm.DB
}

func NewActivityService(db *gorm.DB) *ActivityService {
	return &ActivityService{DB: db}
}

func (s *ActivityService) LogActivity(callID, userID uuid.UUID, activityType models.ActivityType, details *models.ActivityDetails) error {
	return s.LogActivityWithIdempotency(callID, userID, activityType, details, "")
}

func (s *ActivityService) LogActivityWithIdempotency(callID, userID uuid.UUID, activityType models.ActivityType, details *models.ActivityDetails, idempotencyKey string) error {
	var detailsJSON string
	if details != nil {
		data, err := json.Marshal(details)
		if err != nil {
			slog.Error("Failed to marshal activity details", "err", err)
			return fmt.Errorf("marshal activity details: %w", err)
		}
		detailsJSON = string(data)
	}

	// Convert empty string to nil for database
	var idempotencyKeyPtr *string
	if idempotencyKey != "" {
		idempotencyKeyPtr = &idempotencyKey
	}

	activity := &models.CallActivity{
		CallID:         callID,
		UserID:         userID,
		ActivityType:   activityType,
		Timestamp:      time.Now(),
		Details:        detailsJSON,
		IdempotencyKey: idempotencyKeyPtr,
	}

	if err := s.DB.Create(activity).Error; err != nil {
		// Check if it's a duplicate key error (idempotency constraint)
		if strings.Contains(err.Error(), "duplicate key") || strings.Contains(err.Error(), "UNIQUE constraint") {
			slog.Info("Duplicate activity detected", "type", activityType)
			return nil // Return success for idempotent operations
		}
		slog.Error("Failed to create activity", "err", err, "type", activityType)
		return fmt.Errorf("create activity: %w", err)
	}

	return nil
}

func (s *ActivityService) LogDeviceSwitch(req models.DeviceSwitchRequest) error {
	return s.LogDeviceSwitchWithIdempotency(req)
}

func (s *ActivityService) LogDeviceSwitchWithIdempotency(req models.DeviceSwitchRequest) error {
	activityType, err := s.getActivityTypeForDevice(req.DeviceType)
	if err != nil {
		slog.Error("Invalid device type", "err", err, "deviceType", req.DeviceType)
		return err
	}

	details := &models.ActivityDetails{
		From:     req.FromDevice.ID,
		To:       req.ToDevice.ID,
		FromName: req.FromDevice.Name,
		ToName:   req.ToDevice.Name,
	}

	return s.LogActivityWithIdempotency(req.CallID, req.UserID, activityType, details, req.IdempotencyKey)
}

func (s *ActivityService) LogDeviceToggle(req models.DeviceToggleRequest) error {
	activityType, err := s.getActivityTypeForDevice(req.DeviceType)
	if err != nil {
		return err
	}

	state := "disabled"
	if req.Action == models.ToggleActionEnable {
		state = "enabled"
	}

	details := &models.ActivityDetails{
		State:      state,
		DeviceID:   req.Device.ID,
		DeviceName: req.Device.Name,
	}

	return s.LogActivity(req.CallID, req.UserID, activityType, details)
}

func (s *ActivityService) getActivityTypeForDevice(deviceType models.DeviceType) (models.ActivityType, error) {
	switch deviceType {
	case models.DeviceTypeMicrophone:
		return models.ActivityTypeMicChange, nil
	case models.DeviceTypeSpeaker:
		return models.ActivityTypeSpeakerChange, nil
	case models.DeviceTypeCamera:
		return models.ActivityTypeCameraChange, nil
	default:
		return "", fmt.Errorf("unknown device type: %d", deviceType)
	}
}

func (s *ActivityService) LogJoin(callID, userID uuid.UUID) error {
	if err := s.LogActivity(callID, userID, models.ActivityTypeJoin, nil); err != nil {
		slog.Error("Failed to log join activity", "err", err)
		return err
	}

	if err := s.updateParticipationOnJoin(callID, userID); err != nil {
		slog.Error("Failed to update participation on join", "err", err)
		return err
	}

	return nil
}

func (s *ActivityService) LogLeave(callID, userID uuid.UUID) error {
	if err := s.LogActivity(callID, userID, models.ActivityTypeLeave, nil); err != nil {
		slog.Error("Failed to log leave activity", "err", err)
		return err
	}

	if err := s.updateParticipationOnLeave(callID, userID); err != nil {
		slog.Error("Failed to update participation on leave", "err", err)
		return err
	}

	return nil
}

func (s *ActivityService) updateParticipationOnJoin(callID, userID uuid.UUID) error {
	var summary models.CallParticipationSummary

	err := s.DB.Where("call_id = ? AND user_id = ?", callID, userID).First(&summary).Error
	if err == gorm.ErrRecordNotFound {
		now := time.Now()
		summary = models.CallParticipationSummary{
			CallID:      callID,
			UserID:      userID,
			FirstJoinAt: &now,
			JoinCount:   1,
		}
		return s.DB.Create(&summary).Error
	}

	if err != nil {
		return fmt.Errorf("fetch participation summary: %w", err)
	}

	summary.JoinCount++
	summary.UpdatedAt = time.Now()

	return s.DB.Save(&summary).Error
}

func (s *ActivityService) updateParticipationOnLeave(callID, userID uuid.UUID) error {
	var summary models.CallParticipationSummary

	if err := s.DB.Where("call_id = ? AND user_id = ?", callID, userID).First(&summary).Error; err != nil {
		return fmt.Errorf("fetch participation summary: %w", err)
	}

	now := time.Now()
	summary.LastLeaveAt = &now

	var lastJoin models.CallActivity
	err := s.DB.Where("call_id = ? AND user_id = ? AND activity_type = ?",
		callID, userID, models.ActivityTypeJoin).
		Order("timestamp DESC").
		First(&lastJoin).Error

	if err == nil {
		duration := int(now.Sub(lastJoin.Timestamp).Seconds())
		summary.TotalDurationSeconds += duration
	}

	summary.UpdatedAt = time.Now()

	return s.DB.Save(&summary).Error
}

func (s *ActivityService) GetCallActivities(callID uuid.UUID) ([]models.CallActivity, error) {
	var activities []models.CallActivity
	err := s.DB.Where("call_id = ?", callID).Order("timestamp ASC").Find(&activities).Error
	if err != nil {
		return nil, fmt.Errorf("fetch call activities: %w", err)
	}
	return activities, nil
}

func (s *ActivityService) GetUserActivities(callID, userID uuid.UUID) ([]models.CallActivity, error) {
	var activities []models.CallActivity
	err := s.DB.Where("call_id = ? AND user_id = ?", callID, userID).
		Order("timestamp ASC").
		Find(&activities).Error
	if err != nil {
		return nil, fmt.Errorf("fetch user activities: %w", err)
	}
	return activities, nil
}

func (s *ActivityService) GetParticipationSummary(callID uuid.UUID) ([]models.CallParticipationSummary, error) {
	var summaries []models.CallParticipationSummary
	err := s.DB.Where("call_id = ?", callID).Find(&summaries).Error
	if err != nil {
		return nil, fmt.Errorf("fetch participation summary: %w", err)
	}
	return summaries, nil
}

// CalculateCallDurations calculates mic, camera, and screen share durations for all participants
// This should be called when a call ends
func (s *ActivityService) CalculateCallDurations(callID uuid.UUID) error {
	// Get all participants for this call
	var summaries []models.CallParticipationSummary
	if err := s.DB.Where("call_id = ?", callID).Find(&summaries).Error; err != nil {
		return fmt.Errorf("fetch participation summaries: %w", err)
	}

	for _, summary := range summaries {
		if err := s.calculateUserDurations(callID, summary.UserID); err != nil {
			slog.Error("Failed to calculate durations for user", "err", err, "userID", summary.UserID)
			// Continue with other users even if one fails
			continue
		}
	}

	return nil
}

// calculateUserDurations calculates device durations for a single user
func (s *ActivityService) calculateUserDurations(callID, userID uuid.UUID) error {
	// Get all activities for this user in this call, ordered by timestamp
	var activities []models.CallActivity
	err := s.DB.Where("call_id = ? AND user_id = ?", callID, userID).
		Order("timestamp ASC").
		Find(&activities).Error
	if err != nil {
		return fmt.Errorf("fetch user activities: %w", err)
	}

	// Calculate durations for each device type
	micDuration := s.calculateDeviceDuration(activities, models.ActivityTypeMicChange)
	cameraDuration := s.calculateDeviceDuration(activities, models.ActivityTypeCameraChange)
	screenShareDuration := s.calculateScreenShareDuration(activities)

	// Update the participation summary
	var summary models.CallParticipationSummary
	if err := s.DB.Where("call_id = ? AND user_id = ?", callID, userID).First(&summary).Error; err != nil {
		return fmt.Errorf("fetch participation summary: %w", err)
	}

	// Finalize total duration for users still in call when it ended
	finalTotalDuration := s.calculateFinalTotalDuration(activities, summary.TotalDurationSeconds)

	// Set LastLeaveAt if not already set (user was still in call when it ended)
	if summary.LastLeaveAt == nil && len(activities) > 0 {
		// Use the timestamp of the last activity as the leave time
		lastActivityTime := activities[len(activities)-1].Timestamp
		summary.LastLeaveAt = &lastActivityTime
	}

	summary.MicEnabledDurationSeconds = int(micDuration.Seconds())
	summary.CameraEnabledDurationSeconds = int(cameraDuration.Seconds())
	summary.ScreenShareDurationSeconds = int(screenShareDuration.Seconds())
	summary.TotalDurationSeconds = finalTotalDuration
	summary.UpdatedAt = time.Now()

	if err := s.DB.Save(&summary).Error; err != nil {
		return fmt.Errorf("update participation summary: %w", err)
	}

	slog.Info("Calculated durations for user",
		"userID", userID,
		"totalDuration", finalTotalDuration,
		"micDuration", micDuration.Seconds(),
		"cameraDuration", cameraDuration.Seconds(),
		"screenShareDuration", screenShareDuration.Seconds(),
	)

	return nil
}

// calculateFinalTotalDuration finalizes the total duration, including any unclosed session
func (s *ActivityService) calculateFinalTotalDuration(activities []models.CallActivity, currentTotal int) int {
	// Extract join and leave events
	var joins []time.Time
	var leaves []time.Time

	for _, activity := range activities {
		if activity.ActivityType == models.ActivityTypeJoin {
			joins = append(joins, activity.Timestamp)
		} else if activity.ActivityType == models.ActivityTypeLeave {
			leaves = append(leaves, activity.Timestamp)
		}
	}

	// If no join events, return current total
	if len(joins) == 0 {
		return currentTotal
	}

	// Check if there's an unclosed session (more joins than leaves)
	// This happens when the user is still in the call when it ends
	if len(joins) > len(leaves) {
		lastJoin := joins[len(joins)-1]

		// Find the latest activity timestamp as the end time
		var endTime time.Time
		if len(activities) > 0 {
			endTime = activities[len(activities)-1].Timestamp
		} else {
			endTime = time.Now()
		}

		// If the last leave exists and is after last join, use it as end time
		if len(leaves) > 0 {
			lastLeave := leaves[len(leaves)-1]
			if lastLeave.After(lastJoin) {
				endTime = lastLeave
			}
		}

		// Use current time if no better end time found
		if endTime.Before(lastJoin) {
			endTime = time.Now()
		}

		// Calculate the unclosed session duration
		unclosedDuration := int(endTime.Sub(lastJoin).Seconds())
		if unclosedDuration > 0 {
			return currentTotal + unclosedDuration
		}
	}

	return currentTotal
}

// calculateDeviceDuration calculates total enabled duration for a device (mic or camera)
func (s *ActivityService) calculateDeviceDuration(activities []models.CallActivity, activityType models.ActivityType) time.Duration {
	var totalDuration time.Duration
	var enabledAt *time.Time

	if len(activities) == 0 {
		return 0
	}

	for _, activity := range activities {
		if activity.ActivityType != activityType {
			continue
		}

		// Parse details to get state
		var details models.ActivityDetails
		if activity.Details != "" {
			if err := json.Unmarshal([]byte(activity.Details), &details); err != nil {
				slog.Error("Failed to parse activity details", "err", err, "activityID", activity.ID)
				continue
			}
		}

		if details.State == "enabled" {
			// Device was enabled
			enabledAt = &activity.Timestamp
		} else if details.State == "disabled" && enabledAt != nil {
			// Device was disabled, calculate duration since it was enabled
			duration := activity.Timestamp.Sub(*enabledAt)
			if duration > 0 {
				totalDuration += duration
			}
			enabledAt = nil
		}
	}

	// If device is still enabled at the end, calculate duration until meeting end
	if enabledAt != nil {
		// Try to find the last leave event
		var lastLeave models.CallActivity
		err := s.DB.Where("call_id = ? AND user_id = ? AND activity_type = ?",
			activities[0].CallID, activities[0].UserID, models.ActivityTypeLeave).
			Order("timestamp DESC").
			First(&lastLeave).Error

		var endTime time.Time
		if err == nil {
			// User left before meeting ended
			endTime = lastLeave.Timestamp
		} else {
			// User still in call when meeting ended, use last activity timestamp
			endTime = activities[len(activities)-1].Timestamp
		}

		duration := endTime.Sub(*enabledAt)
		if duration > 0 {
			totalDuration += duration
		}
	}

	return totalDuration
}

// calculateScreenShareDuration calculates total screen share duration
func (s *ActivityService) calculateScreenShareDuration(activities []models.CallActivity) time.Duration {
	var totalDuration time.Duration
	var shareStartedAt *time.Time

	if len(activities) == 0 {
		return 0
	}

	for _, activity := range activities {
		if activity.ActivityType == models.ActivityTypeScreenShareStart {
			shareStartedAt = &activity.Timestamp
		} else if activity.ActivityType == models.ActivityTypeScreenShareStop && shareStartedAt != nil {
			duration := activity.Timestamp.Sub(*shareStartedAt)
			if duration > 0 {
				totalDuration += duration
			}
			shareStartedAt = nil
		}
	}

	// If screen share is still active at the end, calculate duration until meeting end
	if shareStartedAt != nil {
		// Try to find the last leave event
		var lastLeave models.CallActivity
		err := s.DB.Where("call_id = ? AND user_id = ? AND activity_type = ?",
			activities[0].CallID, activities[0].UserID, models.ActivityTypeLeave).
			Order("timestamp DESC").
			First(&lastLeave).Error

		var endTime time.Time
		if err == nil {
			// User left before meeting ended
			endTime = lastLeave.Timestamp
		} else {
			// User still in call when meeting ended, use last activity timestamp
			endTime = activities[len(activities)-1].Timestamp
		}

		duration := endTime.Sub(*shareStartedAt)
		if duration > 0 {
			totalDuration += duration
		}
	}

	return totalDuration
}

// LogHandRaise logs when a user raises their hand
func (s *ActivityService) LogHandRaise(callID, userID uuid.UUID) error {
	return s.LogActivity(callID, userID, models.ActivityTypeHandRaise, nil)
}

// LogHandLower logs when a user lowers their hand
func (s *ActivityService) LogHandLower(callID, userID uuid.UUID) error {
	return s.LogActivity(callID, userID, models.ActivityTypeHandLower, nil)
}

// LogEmojiReaction logs when a user sends an emoji reaction
func (s *ActivityService) LogEmojiReaction(callID, userID uuid.UUID, emoji string) error {
	details := &models.ActivityDetails{
		Emoji: emoji,
	}
	return s.LogActivity(callID, userID, models.ActivityTypeEmojiReaction, details)
}
