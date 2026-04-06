package handlers

import (
	"testing"
	"time"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/IDS-Company/Ascents-Dialog/backend/internal/utils"
	"github.com/google/uuid"
)

func TestEndCallWhenRoomIsEmptyEndsActiveCall(t *testing.T) {
	db, h, _ := setupCalls(t)

	// Avoid external LiveKit calls during this focused unit test.
	h.LiveKit = nil

	call := models.Call{
		ID:          uuid.New(),
		ProjectSlug: "test-project",
		RoomName:    uuid.NewString(),
		MeetingCode: utils.GenerateMeetingCode(),
		Title:       "Room Empty Test",
		Status:      "active",
		CreatedAt:   time.Now().UTC().Add(-5 * time.Minute),
	}
	if err := db.Create(&call).Error; err != nil {
		t.Fatalf("create call: %v", err)
	}

	h.endCallWhenRoomIsEmpty(call.ID, call.RoomName)

	var updated models.Call
	if err := db.First(&updated, "id = ?", call.ID).Error; err != nil {
		t.Fatalf("fetch updated call: %v", err)
	}

	if updated.Status != "ended" {
		t.Fatalf("expected status ended, got %s", updated.Status)
	}
	if updated.EndedAt == nil {
		t.Fatal("expected ended_at to be set")
	}
}

func TestEndCallWhenRoomIsEmptySkipsNonActiveCall(t *testing.T) {
	db, h, _ := setupCalls(t)

	// Avoid external LiveKit calls during this focused unit test.
	h.LiveKit = nil

	call := models.Call{
		ID:          uuid.New(),
		ProjectSlug: "test-project",
		RoomName:    uuid.NewString(),
		MeetingCode: utils.GenerateMeetingCode(),
		Title:       "Scheduled Call",
		Status:      "scheduled",
		CreatedAt:   time.Now().UTC(),
	}
	if err := db.Create(&call).Error; err != nil {
		t.Fatalf("create call: %v", err)
	}

	h.endCallWhenRoomIsEmpty(call.ID, call.RoomName)

	var unchanged models.Call
	if err := db.First(&unchanged, "id = ?", call.ID).Error; err != nil {
		t.Fatalf("fetch unchanged call: %v", err)
	}

	if unchanged.Status != "scheduled" {
		t.Fatalf("expected status scheduled, got %s", unchanged.Status)
	}
	if unchanged.EndedAt != nil {
		t.Fatal("expected ended_at to remain nil for non-active call")
	}
}
