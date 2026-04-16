package jobs

import (
	"log/slog"
	"strings"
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

const (
	emptyRoomAutoEndTimeout    = 15 * time.Minute
	organizerTransferGraceTime = 5 * time.Minute
)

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

func (j *MeetingMonitorJob) checkEmptyRoomTimeouts() {
	timeout := time.Now().Add(-emptyRoomAutoEndTimeout)
	calls, err := j.findTimedOutEmptyCalls(timeout)
	if err != nil {
		slog.Error("Job: Failed to fetch calls for timeout check", "error", err)
		return
	}

	for _, call := range calls {
		isActuallyEmpty, err := j.verifyRoomIsEmpty(&call)
		if err != nil {
			slog.Warn("Job: Failed to verify room state, skipping closure", "call_id", call.ID, "room", call.RoomName, "error", err)
			continue
		}

		if !isActuallyEmpty {
			slog.Info("Job: Room has participants, skipping closure despite DB state",
				"call_id", call.ID,
				"room", call.RoomName,
				"db_count", call.ActiveParticipantCount)
			participants, err := j.LiveKit.ListParticipants(call.RoomName)
			if err == nil {
				humanCount := 0
				for _, p := range participants {
					if !services.IsAutomatedParticipantIdentity(p.Identity) {
						humanCount++
					}
				}
				j.DB.Model(&call).Updates(map[string]interface{}{
					"active_participant_count": humanCount,
					"last_empty_at":            nil,
				})
			}
			continue
		}

		slog.Info("Job: Closing empty/abandoned call",
			"call_id", call.ID,
			"room", call.RoomName,
			"last_empty_at", call.LastEmptyAt,
			"created_at", call.CreatedAt)
		j.endCall(&call, "empty_timeout")
	}
}

func (j *MeetingMonitorJob) checkOrganizerTransfers() {
	gracePeriod := time.Now().Add(-organizerTransferGraceTime)
	calls, err := j.findCallsPastOrganizerTransferGrace(gracePeriod)
	if err != nil {
		slog.Error("Job: Failed to fetch calls for transfer check", "error", err)
		return
	}

	for _, call := range calls {
		if call.ActiveParticipantCount == 0 {
			continue
		}

		if j.isOrganizerPresent(&call) {
			continue
		}

		slog.Info("Job: Organizer absent, attempting transfer", "call_id", call.ID)
		if err := j.OrganizerService.TransferOrganizer(&call, "transfer_timeout"); err != nil {
			slog.Warn("Job: Failed to transfer organizer", "call_id", call.ID, "error", err)
		}
	}
}

func (j *MeetingMonitorJob) findTimedOutEmptyCalls(timeout time.Time) ([]models.Call, error) {
	var calls []models.Call
	err := j.DB.Where("status = 'active' AND active_participant_count = 0 AND ((last_empty_at IS NOT NULL AND last_empty_at < ?) OR (last_empty_at IS NULL AND COALESCE(started_at, created_at) < ?))", timeout, timeout).Find(&calls).Error
	return calls, err
}

func (j *MeetingMonitorJob) findCallsPastOrganizerTransferGrace(gracePeriod time.Time) ([]models.Call, error) {
	var calls []models.Call
	err := j.DB.Where("status = 'active' AND organizer_user_id IS NOT NULL AND COALESCE(started_at, created_at) < ?", gracePeriod).Find(&calls).Error
	return calls, err
}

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
	// Stop any active recordings before ending the call
	var recording models.CallRecording
	if err := j.DB.Where("call_id = ? AND status = ?", call.ID, "processing").First(&recording).Error; err == nil {
		slog.Info("Job: Stopping recording for abandoned call",
			"call_id", call.ID,
			"egress_id", recording.EgressID,
			"reason", reason)

		if j.LiveKit != nil && recording.EgressID != "" {
			if err := j.LiveKit.StopRecording(recording.EgressID); err != nil {
				slog.Error("Job: Failed to stop recording",
					"call_id", call.ID,
					"egress_id", recording.EgressID,
					"error", err)
			} else {
				// Give recording time to stop gracefully
				time.Sleep(2 * time.Second)
			}
		}
	}

	// Delete the LiveKit room to force disconnect any remaining connections (like recording bots)
	if j.LiveKit != nil {
		if err := j.LiveKit.DeleteRoom(call.RoomName); err != nil {
			if !strings.Contains(err.Error(), "room not found") && !strings.Contains(err.Error(), "Room could not be found") {
				slog.Error("Job: Failed to delete room",
					"call_id", call.ID,
					"room", call.RoomName,
					"error", err)
			}
		}
	}

	// Update call status to ended
	now := time.Now()
	if err := j.DB.Model(call).Select("Status", "EndedAt").Updates(map[string]interface{}{
		"Status":  "ended",
		"EndedAt": &now,
	}).Error; err != nil {
		slog.Error("Job: Failed to update call status",
			"call_id", call.ID,
			"error", err)
	}

	slog.Info("Job: Successfully ended abandoned call",
		"call_id", call.ID,
		"room", call.RoomName,
		"reason", reason,
		"duration", time.Since(call.CreatedAt))
}

func (j *MeetingMonitorJob) isOrganizerPresent(call *models.Call) bool {
	if call.OrganizerUserID == nil {
		return false
	}

	participants, err := j.LiveKit.ListParticipants(call.RoomName)
	if err != nil {
		slog.Error("Job: Failed to list participants", "error", err)
		return true
	}

	targetID := call.OrganizerUserID.String()
	for _, p := range participants {
		if p.Identity == targetID {
			return true
		}
	}
	return false
}

func (j *MeetingMonitorJob) verifyRoomIsEmpty(call *models.Call) (bool, error) {
	participants, err := j.LiveKit.ListParticipants(call.RoomName)
	if err != nil {
		// Check if room doesn't exist - this means call is definitely empty (and should be ended)
		isRoomNotFound := strings.Contains(err.Error(), "room not found") ||
			strings.Contains(err.Error(), "Room could not be found") ||
			strings.Contains(err.Error(), "requested room does not exist")

		if isRoomNotFound {
			slog.Info("Job: Room doesn't exist in LiveKit, treating as empty",
				"call_id", call.ID,
				"room", call.RoomName)
			return true, nil // Room doesn't exist = empty = should be ended
		}

		// Other errors (network, timeout) - return error to skip this call for now
		return false, err
	}

	humanCount := 0
	for _, p := range participants {
		if !services.IsAutomatedParticipantIdentity(p.Identity) {
			humanCount++
		}
	}

	return humanCount == 0, nil
}
