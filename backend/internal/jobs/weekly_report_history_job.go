package jobs

import (
	"context"
	"log/slog"
	"time"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

// WeeklyReportHistoryJob auto-creates weekly report history entries every Monday at 00:05 Europe/Paris.
type WeeklyReportHistoryJob struct {
	DB                  *gorm.DB
	location            *time.Location
	nowFn               func() time.Time
	lastProcessedMonday string
}

func NewWeeklyReportHistoryJob(db *gorm.DB) *WeeklyReportHistoryJob {
	loc, err := time.LoadLocation("Europe/Paris")
	if err != nil {
		slog.Warn("weekly report history job: failed to load Europe/Paris, falling back to UTC", "error", err)
		loc = time.UTC
	}
	return &WeeklyReportHistoryJob{
		DB:       db,
		location: loc,
		nowFn:    time.Now,
	}
}

func (j *WeeklyReportHistoryJob) Start(ctx context.Context) {
	go j.loop(ctx)
}

func (j *WeeklyReportHistoryJob) loop(ctx context.Context) {
	ticker := time.NewTicker(1 * time.Minute)
	defer ticker.Stop()

	j.runDue(j.nowFn())

	for {
		select {
		case <-ctx.Done():
			slog.Info("Weekly report history job stopping")
			return
		case <-ticker.C:
			j.runDue(j.nowFn())
		}
	}
}

func (j *WeeklyReportHistoryJob) runDue(now time.Time) {
	localNow := now.In(j.location)
	if localNow.Weekday() != time.Monday {
		return
	}
	if localNow.Hour() == 0 && localNow.Minute() < 5 {
		return
	}

	currentMonday := startOfWeekMonday(localNow).Format("2006-01-02")
	if j.lastProcessedMonday == currentMonday {
		return
	}

	previousWeekStart := startOfWeekMonday(localNow.AddDate(0, 0, -7)).Format("2006-01-02")
	if err := j.createEntries(previousWeekStart); err != nil {
		slog.Error("weekly report history job: failed to create entries", "error", err, "week_start", previousWeekStart)
		return
	}

	j.lastProcessedMonday = currentMonday
	slog.Info("weekly report history job: ensured weekly entries", "week_start", previousWeekStart)
}

func (j *WeeklyReportHistoryJob) createEntries(weekStart string) error {
	var teamIDs []string
	if err := j.DB.Model(&models.Team{}).Pluck("id", &teamIDs).Error; err != nil {
		return err
	}

	for _, teamID := range teamIDs {
		entry := models.TeamWeeklyReportRun{
			TeamID:    teamID,
			WeekStart: weekStart,
		}
		if err := j.DB.Clauses(clause.OnConflict{
			Columns: []clause.Column{
				{Name: "team_id"},
				{Name: "week_start"},
			},
			DoNothing: true,
		}).Create(&entry).Error; err != nil {
			return err
		}
	}
	return nil
}

func startOfWeekMonday(t time.Time) time.Time {
	weekday := int(t.Weekday())
	if weekday == 0 {
		weekday = 7
	}
	daysSinceMonday := weekday - 1
	base := t.AddDate(0, 0, -daysSinceMonday)
	return time.Date(base.Year(), base.Month(), base.Day(), 0, 0, 0, 0, t.Location())
}
