package jobs

import (
	"context"
	"log/slog"
	"time"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"gorm.io/gorm"
)

// ScheduledCallActivator promotes scheduled calls to active when their start time arrives.
type ScheduledCallActivator struct {
	DB *gorm.DB
}

func NewScheduledCallActivator(db *gorm.DB) *ScheduledCallActivator {
	return &ScheduledCallActivator{DB: db}
}

// Start begins the activation loop. It runs once immediately and then every minute.
func (a *ScheduledCallActivator) Start(ctx context.Context) {
	go a.loop(ctx)
}

func (a *ScheduledCallActivator) loop(ctx context.Context) {
	ticker := time.NewTicker(1 * time.Minute)
	defer ticker.Stop()

	a.activateDueCalls()

	for {
		select {
		case <-ctx.Done():
			slog.Info("Scheduled call activator stopping")
			return
		case <-ticker.C:
			a.activateDueCalls()
		}
	}
}

func (a *ScheduledCallActivator) activateDueCalls() {
	now := time.Now()

	var calls []models.Call
	if err := a.DB.Where("status = ? AND scheduled_start_time IS NOT NULL AND scheduled_start_time <= ?", "scheduled", now).
		Find(&calls).Error; err != nil {
		slog.Error("Activator: failed to fetch scheduled calls", "error", err)
		return
	}

	for _, call := range calls {
		startedAt := now
		if call.ScheduledStartTime != nil && call.ScheduledStartTime.Before(startedAt) {
			startedAt = *call.ScheduledStartTime
		}

		if err := a.DB.Model(&call).Select("Status", "StartedAt", "LastEmptyAt").Updates(map[string]interface{}{
			"Status":      "active",
			"StartedAt":   startedAt,
			"LastEmptyAt": startedAt,
		}).Error; err != nil {
			slog.Error("Activator: failed to activate call", "call_id", call.ID, "error", err)
			continue
		}

		slog.Info("Activator: activated scheduled call", "call_id", call.ID, "meeting_code", call.MeetingCode)
	}
}
