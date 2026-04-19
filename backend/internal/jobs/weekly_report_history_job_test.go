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

func TestWeeklyReportHistoryJobRunDueCreatesPreviousWeekEntriesOnce(t *testing.T) {
	db := openWeeklyReportHistoryJobTestDB(t)

	teams := []models.Team{
		{ID: uuid.NewString(), Name: "Team A"},
		{ID: uuid.NewString(), Name: "Team B"},
	}
	for _, team := range teams {
		tm := team
		if err := db.Create(&tm).Error; err != nil {
			t.Fatalf("create team %s: %v", team.ID, err)
		}
	}

	job := NewWeeklyReportHistoryJob(db)
	loc, err := time.LoadLocation("Europe/Paris")
	if err != nil {
		t.Fatalf("load Europe/Paris: %v", err)
	}
	job.location = loc

	mondayBeforeWindow := time.Date(2026, 4, 13, 0, 4, 0, 0, loc)
	job.runDue(mondayBeforeWindow)

	var initialCount int64
	if err := db.Model(&models.TeamWeeklyReportRun{}).Count(&initialCount).Error; err != nil {
		t.Fatalf("count initial runs: %v", err)
	}
	if initialCount != 0 {
		t.Fatalf("expected no entries before 00:05, got %d", initialCount)
	}

	mondayAtWindow := time.Date(2026, 4, 13, 0, 5, 0, 0, loc)
	job.runDue(mondayAtWindow)

	var runs []models.TeamWeeklyReportRun
	if err := db.Order("team_id ASC").Find(&runs).Error; err != nil {
		t.Fatalf("load runs: %v", err)
	}
	if len(runs) != 2 {
		t.Fatalf("expected 2 runs after first due tick, got %d", len(runs))
	}
	for _, run := range runs {
		if run.WeekStart != "2026-04-06" {
			t.Fatalf("expected previous week start 2026-04-06, got %s", run.WeekStart)
		}
	}

	mondayAfterWindow := time.Date(2026, 4, 13, 0, 6, 0, 0, loc)
	job.runDue(mondayAfterWindow)

	var finalCount int64
	if err := db.Model(&models.TeamWeeklyReportRun{}).Count(&finalCount).Error; err != nil {
		t.Fatalf("count final runs: %v", err)
	}
	if finalCount != 2 {
		t.Fatalf("expected no duplicate entries, got %d", finalCount)
	}
}

func openWeeklyReportHistoryJobTestDB(t *testing.T) *gorm.DB {
	t.Helper()

	dsn := fmt.Sprintf("file:%s?mode=memory&cache=shared", uuid.NewString())
	db, err := gorm.Open(sqlite.Open(dsn), &gorm.Config{})
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	if err := db.AutoMigrate(&models.Team{}, &models.TeamWeeklyReportRun{}); err != nil {
		t.Fatalf("migrate db: %v", err)
	}
	return db
}
