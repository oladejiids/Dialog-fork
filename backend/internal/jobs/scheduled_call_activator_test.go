package jobs

import (
	"fmt"
	"testing"
	"time"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/google/uuid"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
)

func TestScheduledCallActivator_ActivateDueCallsSetsStartedAndLastEmptyAt(t *testing.T) {
	db := openScheduledActivatorTestDB(t)
	activator := NewScheduledCallActivator(db)

	now := time.Now().Truncate(time.Second)
	dueStart := now.Add(-2 * time.Minute)
	futureStart := now.Add(10 * time.Minute)

	dueCall := createScheduledCallForActivatorTest(t, db, dueStart)
	futureCall := createScheduledCallForActivatorTest(t, db, futureStart)

	activator.activateDueCalls()

	var due models.Call
	if err := db.First(&due, "id = ?", dueCall.ID).Error; err != nil {
		t.Fatalf("fetch due call: %v", err)
	}
	if due.Status != "active" {
		t.Fatalf("expected due call to be active, got %q", due.Status)
	}
	if due.StartedAt == nil {
		t.Fatal("expected due call started_at to be set")
	}
	if due.LastEmptyAt == nil {
		t.Fatal("expected due call last_empty_at to be set")
	}
	if due.StartedAt.Unix() != dueStart.Unix() {
		t.Fatalf("expected started_at to match scheduled start, got %s want %s", due.StartedAt, dueStart)
	}
	if due.LastEmptyAt.Unix() != due.StartedAt.Unix() {
		t.Fatalf("expected last_empty_at to match started_at, got %s and %s", due.LastEmptyAt, due.StartedAt)
	}

	var future models.Call
	if err := db.First(&future, "id = ?", futureCall.ID).Error; err != nil {
		t.Fatalf("fetch future call: %v", err)
	}
	if future.Status != "scheduled" {
		t.Fatalf("expected future call to remain scheduled, got %q", future.Status)
	}
	if future.StartedAt != nil {
		t.Fatalf("expected future call started_at to remain nil, got %s", future.StartedAt)
	}
	if future.LastEmptyAt != nil {
		t.Fatalf("expected future call last_empty_at to remain nil, got %s", future.LastEmptyAt)
	}
}

func openScheduledActivatorTestDB(t *testing.T) *gorm.DB {
	t.Helper()

	dsn := fmt.Sprintf("file:%s?mode=memory&cache=shared", uuid.NewString())
	db, err := gorm.Open(sqlite.Open(dsn), &gorm.Config{})
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	if err := db.AutoMigrate(&models.Call{}); err != nil {
		t.Fatalf("migrate db: %v", err)
	}
	return db
}

func createScheduledCallForActivatorTest(t *testing.T, db *gorm.DB, scheduledStart time.Time) models.Call {
	t.Helper()

	call := models.Call{
		ProjectSlug:        "proj-" + uuid.NewString()[:8],
		RoomName:           "room-" + uuid.NewString(),
		MeetingCode:        "mc" + uuid.NewString()[:8],
		Title:              "Scheduled Test " + uuid.NewString()[:6],
		Status:             "scheduled",
		ScheduledStartTime: &scheduledStart,
	}
	if err := db.Create(&call).Error; err != nil {
		t.Fatalf("create call: %v", err)
	}
	return call
}
