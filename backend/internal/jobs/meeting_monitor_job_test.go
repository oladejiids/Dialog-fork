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

func TestFindTimedOutEmptyCalls_UsesStartedAtFallbackAndLastEmptyAtPriority(t *testing.T) {
	db := openJobsTestDB(t)
	job := &MeetingMonitorJob{DB: db}

	now := time.Now().UTC().Truncate(time.Second)
	cutoff := now.Add(-emptyRoomAutoEndTimeout)
	createdOld := cutoff.Add(-2 * time.Hour)

	startedRecent := cutoff.Add(10 * time.Minute) // not timed out
	startedOld := cutoff.Add(-2 * time.Minute)    // timed out
	lastEmptyOld := cutoff.Add(-1 * time.Minute)  // timed out

	notTimedOut := createCallForJobsTest(t, db, jobsTestCall{
		Status:                 "active",
		CreatedAt:              createdOld,
		StartedAt:              &startedRecent,
		ActiveParticipantCount: 0,
	})
	timedOutByStartedAt := createCallForJobsTest(t, db, jobsTestCall{
		Status:                 "active",
		CreatedAt:              createdOld,
		StartedAt:              &startedOld,
		ActiveParticipantCount: 0,
	})
	timedOutByLastEmpty := createCallForJobsTest(t, db, jobsTestCall{
		Status:                 "active",
		CreatedAt:              createdOld,
		StartedAt:              &startedRecent,
		LastEmptyAt:            &lastEmptyOld,
		ActiveParticipantCount: 0,
	})
	timedOutLegacy := createCallForJobsTest(t, db, jobsTestCall{
		Status:                 "active",
		CreatedAt:              cutoff.Add(-30 * time.Minute),
		ActiveParticipantCount: 0,
	})
	nonEmpty := createCallForJobsTest(t, db, jobsTestCall{
		Status:                 "active",
		CreatedAt:              createdOld,
		StartedAt:              &startedOld,
		ActiveParticipantCount: 2,
	})
	scheduled := createCallForJobsTest(t, db, jobsTestCall{
		Status:                 "scheduled",
		CreatedAt:              createdOld,
		StartedAt:              &startedOld,
		ActiveParticipantCount: 0,
	})

	calls, err := job.findTimedOutEmptyCalls(cutoff)
	if err != nil {
		t.Fatalf("findTimedOutEmptyCalls returned error: %v", err)
	}

	got := callIDSet(calls)
	mustContainCall(t, got, timedOutByStartedAt.ID)
	mustContainCall(t, got, timedOutByLastEmpty.ID)
	mustContainCall(t, got, timedOutLegacy.ID)
	mustNotContainCall(t, got, notTimedOut.ID)
	mustNotContainCall(t, got, nonEmpty.ID)
	mustNotContainCall(t, got, scheduled.ID)
}

func TestFindCallsPastOrganizerTransferGrace_UsesStartedAtFallback(t *testing.T) {
	db := openJobsTestDB(t)
	job := &MeetingMonitorJob{DB: db}

	now := time.Now().UTC().Truncate(time.Second)
	cutoff := now.Add(-organizerTransferGraceTime)
	createdOld := cutoff.Add(-2 * time.Hour)
	organizer := uuid.New()

	startedRecent := cutoff.Add(2 * time.Minute) // not timed out
	startedOld := cutoff.Add(-1 * time.Minute)   // timed out

	notTimedOut := createCallForJobsTest(t, db, jobsTestCall{
		Status:                 "active",
		CreatedAt:              createdOld,
		StartedAt:              &startedRecent,
		OrganizerUserID:        &organizer,
		ActiveParticipantCount: 3,
	})
	timedOutByStartedAt := createCallForJobsTest(t, db, jobsTestCall{
		Status:                 "active",
		CreatedAt:              createdOld,
		StartedAt:              &startedOld,
		OrganizerUserID:        &organizer,
		ActiveParticipantCount: 3,
	})
	timedOutLegacy := createCallForJobsTest(t, db, jobsTestCall{
		Status:                 "active",
		CreatedAt:              cutoff.Add(-10 * time.Minute),
		OrganizerUserID:        &organizer,
		ActiveParticipantCount: 3,
	})
	missingOrganizer := createCallForJobsTest(t, db, jobsTestCall{
		Status:                 "active",
		CreatedAt:              createdOld,
		StartedAt:              &startedOld,
		ActiveParticipantCount: 3,
	})
	inactive := createCallForJobsTest(t, db, jobsTestCall{
		Status:                 "ended",
		CreatedAt:              createdOld,
		StartedAt:              &startedOld,
		OrganizerUserID:        &organizer,
		ActiveParticipantCount: 3,
	})

	calls, err := job.findCallsPastOrganizerTransferGrace(cutoff)
	if err != nil {
		t.Fatalf("findCallsPastOrganizerTransferGrace returned error: %v", err)
	}

	got := callIDSet(calls)
	mustContainCall(t, got, timedOutByStartedAt.ID)
	mustContainCall(t, got, timedOutLegacy.ID)
	mustNotContainCall(t, got, notTimedOut.ID)
	mustNotContainCall(t, got, missingOrganizer.ID)
	mustNotContainCall(t, got, inactive.ID)
}

type jobsTestCall struct {
	Status                 string
	CreatedAt              time.Time
	StartedAt              *time.Time
	LastEmptyAt            *time.Time
	OrganizerUserID        *uuid.UUID
	ActiveParticipantCount int
}

func openJobsTestDB(t *testing.T) *gorm.DB {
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

func createCallForJobsTest(t *testing.T, db *gorm.DB, input jobsTestCall) models.Call {
	t.Helper()

	status := input.Status
	if status == "" {
		status = "active"
	}
	meetingCode := "mc" + uuid.NewString()[:8]
	roomName := "room-" + uuid.NewString()
	projectSlug := "proj-" + uuid.NewString()[:8]
	title := "Test Call " + uuid.NewString()[:6]

	call := models.Call{
		ProjectSlug:            projectSlug,
		RoomName:               roomName,
		MeetingCode:            meetingCode,
		Title:                  title,
		Status:                 status,
		StartedAt:              input.StartedAt,
		LastEmptyAt:            input.LastEmptyAt,
		OrganizerUserID:        input.OrganizerUserID,
		ActiveParticipantCount: input.ActiveParticipantCount,
	}

	if err := db.Create(&call).Error; err != nil {
		t.Fatalf("create call: %v", err)
	}

	if !input.CreatedAt.IsZero() {
		if err := db.Model(&models.Call{}).Where("id = ?", call.ID).Update("created_at", input.CreatedAt).Error; err != nil {
			t.Fatalf("update created_at: %v", err)
		}
	}

	return call
}

func callIDSet(calls []models.Call) map[uuid.UUID]struct{} {
	ids := make(map[uuid.UUID]struct{}, len(calls))
	for _, call := range calls {
		ids[call.ID] = struct{}{}
	}
	return ids
}

func mustContainCall(t *testing.T, set map[uuid.UUID]struct{}, id uuid.UUID) {
	t.Helper()
	if _, ok := set[id]; !ok {
		t.Fatalf("expected call %s to be included", id)
	}
}

func mustNotContainCall(t *testing.T, set map[uuid.UUID]struct{}, id uuid.UUID) {
	t.Helper()
	if _, ok := set[id]; ok {
		t.Fatalf("expected call %s to be excluded", id)
	}
}
