package services

import (
	"crypto/rand"
	"encoding/json"
	"fmt"
	"log/slog"
	"math/big"
	"time"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/google/uuid"
	"gorm.io/gorm"
)

type OrganizerTransferService struct {
	DB      *gorm.DB
	LiveKit *LiveKitService
}

func NewOrganizerTransferService(db *gorm.DB, liveKit *LiveKitService) *OrganizerTransferService {
	return &OrganizerTransferService{
		DB:      db,
		LiveKit: liveKit,
	}
}

// TransferOrganizer picks a new organizer for the given call from active participants.
func (s *OrganizerTransferService) TransferOrganizer(call *models.Call, reason string) error {
	participants, err := s.LiveKit.ListParticipants(call.RoomName)
	if err != nil {
		return fmt.Errorf("failed to list participants: %w", err)
	}

	var eligibleCandidates []string // User IDs (identities)

	for _, p := range participants {
		if isBot(p.Identity) {
			continue
		}
		// Skip current organizer to avoid re-assignment loop
		if call.OrganizerUserID != nil && p.Identity == call.OrganizerUserID.String() {
			continue
		}
		eligibleCandidates = append(eligibleCandidates, p.Identity)
	}

	if len(eligibleCandidates) == 0 {
		return fmt.Errorf("no eligible participants found for transfer")
	}

	// Select a random candidate securely
	n, err := rand.Int(rand.Reader, big.NewInt(int64(len(eligibleCandidates))))
	if err != nil {
		// Fallback to first candidate on rare entropy failure
		n = big.NewInt(0)
	}
	newOrganizerIDStr := eligibleCandidates[n.Int64()]

	newOrganizerID, err := uuid.Parse(newOrganizerIDStr)
	if err != nil {
		return fmt.Errorf("failed to parse selected user id %s: %w", newOrganizerIDStr, err)
	}

	return s.DB.Transaction(func(tx *gorm.DB) error {
		assignment := models.OrganizerAssignment{
			UserID:     newOrganizerID,
			AssignedAt: time.Now(),
			Reason:     reason,
		}

		// Refetch call to ensure concurrent safety during history update
		var freshCall models.Call
		if err := tx.First(&freshCall, "id = ?", call.ID).Error; err != nil {
			return err
		}

		freshCall.OrganizerUserID = &newOrganizerID
		freshCall.OrganizerHistory = append(freshCall.OrganizerHistory, assignment)

		if err := tx.Save(&freshCall).Error; err != nil {
			return err
		}

		slog.Info("Transferred organizer role",
			"call_id", call.ID,
			"new_organizer", newOrganizerID,
			"reason", reason)

		go s.notifyNewOrganizer(call.RoomName, newOrganizerIDStr)

		return nil
	})
}

func (s *OrganizerTransferService) notifyNewOrganizer(roomName, userID string) {
	message := map[string]interface{}{
		"type":    "organizer_transferred",
		"userId":  userID,
		"message": "You are now the meeting organizer",
	}

	data, err := json.Marshal(message)
	if err != nil {
		slog.Error("Failed to marshal notification", "error", err)
		return
	}

	// Publish to room; clients filter by userId
	if err := s.LiveKit.PublishData(roomName, data); err != nil {
		slog.Error("Failed to send organizer notification", "error", err)
	}
}

func isBot(identity string) bool {
	return len(identity) > 4 && (identity[:4] == "bot-" || (len(identity) > 14 && identity[:14] == "recording-bot-"))
}
