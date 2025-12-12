package jobs

import (
	"log/slog"
	"time"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/IDS-Company/Ascents-Dialog/backend/internal/services"
	"gorm.io/gorm"
)

type MeetingMonitorJob struct {
	DB               *gorm.DB
	LiveKit          *services.LiveKitService
	OrganizerService *services.OrganizerTransferService
}

func NewMeetingMonitorJob(db *gorm.DB, lk *services.LiveKitService, orgService *services.OrganizerTransferService) *MeetingMonitorJob {
	return &MeetingMonitorJob{
		DB:               db,
		LiveKit:          lk,
		OrganizerService: orgService,
	}
}

func (j *MeetingMonitorJob) Start() {
	ticker := time.NewTicker(1 * time.Minute)
	go func() {
		for range ticker.C {
			j.runChecks()
		}
	}()
}

func (j *MeetingMonitorJob) runChecks() {
	j.checkEmptyRoomTimeouts()
	j.checkOrganizerTransfers()
	j.checkSafetyNets()
}

// checkEmptyRoomTimeouts handles "Normal End" (all humans left > 5m) and "Abandoned" (never joined > 5m)
func (j *MeetingMonitorJob) checkEmptyRoomTimeouts() {
	var calls []models.Call
	timeout := time.Now().Add(-5 * time.Minute)

	// Logic: Active calls where:
	// 1. LastEmptyAt is set AND older than 5 mins
	// 2. OR LastEmptyAt is NULL (never joined) AND CreatedAt older than 5 mins AND ActiveParticipantCount == 0
	
	err := j.DB.Where("status = 'active' AND active_participant_count = 0 AND ((last_empty_at IS NOT NULL AND last_empty_at < ?) OR (last_empty_at IS NULL AND created_at < ?))", timeout, timeout).Find(&calls).Error
	
	if err != nil {
		slog.Error("Job: Failed to fetch calls for timeout check", "error", err)
		return
	}

	for _, call := range calls {
		slog.Info("Job: Closing empty/abandoned call", "call_id", call.ID, "room", call.RoomName)
		j.endCall(&call, "empty_timeout")
	}
}

// checkOrganizerTransfers handles missing organizer logic
func (j *MeetingMonitorJob) checkOrganizerTransfers() {
	var calls []models.Call
	gracePeriod := time.Now().Add(-5 * time.Minute)

	// Criteria: Active, has organizer assigned, created > 5 mins ago
	// Note: We don't have a specific "last organizer seen" time, so we rely on current presence check
	// This runs every minute, so effectively it transfers if they are absent when we check
	if err := j.DB.Where("status = 'active' AND organizer_user_id IS NOT NULL AND created_at < ?", gracePeriod).Find(&calls).Error; err != nil {
		slog.Error("Job: Failed to fetch calls for transfer check", "error", err)
		return
	}

	for _, call := range calls {
		// Optimization: Check ActiveParticipantCount first. If 0, no one to transfer to.
		if call.ActiveParticipantCount == 0 {
			continue
		}

		// Check if organizer is currently in the room
		if j.isOrganizerPresent(&call) {
			continue
		}

		// Organizer is MISSING. Trigger transfer.
		slog.Info("Job: Organizer absent, attempting transfer", "call_id", call.ID)
		if err := j.OrganizerService.TransferOrganizer(&call, "transfer_timeout"); err != nil {
			slog.Warn("Job: Failed to transfer organizer", "call_id", call.ID, "error", err)
		}
	}
}

// checkSafetyNets handles zombie calls (> 12 hours)
func (j *MeetingMonitorJob) checkSafetyNets() {
	timeout := time.Now().Add(-12 * time.Hour)
	var calls []models.Call
	if err := j.DB.Where("status = 'active' AND created_at < ?", timeout).Find(&calls).Error; err != nil {
		slog.Error("Job: Failed to fetch zombie calls", "error", err)
		return
	}

	for _, call := range calls {
		slog.Warn("Job: Force closing zombie call", "call_id", call.ID, "duration", time.Since(call.CreatedAt))
		j.endCall(&call, "zombie_safety_limit")
	}
}

func (j *MeetingMonitorJob) endCall(call *models.Call, reason string) {
	// 1. Stop Recording if Active
	var recording models.CallRecording
	if err := j.DB.Where("call_id = ? AND status = 'active'", call.ID).First(&recording).Error; err == nil {
		slog.Info("Job: Stopping recording for ended call", "egress_id", recording.EgressID)
		if err := j.LiveKit.StopRecording(recording.EgressID); err != nil {
			slog.Error("Job: Failed to stop recording", "error", err)
		}
		// DB update will happen via webhook 'egress_ended', but we can mark locally too if needed
	}

	// 2. Update Call Status
	now := time.Now()
	// Use Select/Updates to only update status and end time, avoiding unique constraint violation
	// if MeetingCode is empty/zero-value in the struct but exists in DB or if duplicates exist.
	if err := j.DB.Model(call).Select("Status", "EndedAt").Updates(map[string]interface{}{
		"Status":  "completed",
		"EndedAt": &now,
	}).Error; err != nil {
		slog.Error("Job: Failed to update call status", "error", err)
	}
}

func (j *MeetingMonitorJob) isOrganizerPresent(call *models.Call) bool {
	if call.OrganizerUserID == nil {
		return false
	}
	
	participants, err := j.LiveKit.ListParticipants(call.RoomName)
	if err != nil {
		slog.Error("Job: Failed to list participants", "error", err)
		return true // Fail safe: assume present to avoid accidental transfer loop
	}

	targetID := call.OrganizerUserID.String()
	for _, p := range participants {
		if p.Identity == targetID {
			return true
		}
	}
	return false
}
