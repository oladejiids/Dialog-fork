package jobs

import (
	"context"
	"log/slog"
	"time"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/google/uuid"
	"gorm.io/gorm"
)

const (
	SessionReminderThreshold = 2 * time.Hour
	SessionCapThreshold      = 2*time.Hour + 15*time.Minute
)

// SessionMonitorJob monitors active sessions and sends reminders/enforces caps.
type SessionMonitorJob struct {
	DB *gorm.DB
}

func NewSessionMonitorJob(db *gorm.DB) *SessionMonitorJob {
	return &SessionMonitorJob{DB: db}
}

// Start begins the monitoring loop.
func (j *SessionMonitorJob) Start(ctx context.Context) {
	go j.loop(ctx)
}

func (j *SessionMonitorJob) loop(ctx context.Context) {
	ticker := time.NewTicker(1 * time.Minute)
	defer ticker.Stop()

	// Run immediately on start
	j.checkSessions()

	for {
		select {
		case <-ctx.Done():
			slog.Info("Session monitor job stopping")
			return
		case <-ticker.C:
			j.checkSessions()
		}
	}
}

func (j *SessionMonitorJob) checkSessions() {
	now := time.Now()

	var sessions []models.Session
	// We only care about active or paused sessions
	if err := j.DB.Where("status IN ?", []string{string(models.SessionStatusActive), string(models.SessionStatusPaused)}).Find(&sessions).Error; err != nil {
		slog.Error("SessionMonitor: failed to fetch sessions", "error", err)
		return
	}

	for _, session := range sessions {
		var currentDurationSec int64
		if session.Status == models.SessionStatusActive {
			currentDurationSec = session.TotalDurationSec + int64(now.Sub(session.LastActiveAt).Seconds())
		} else {
			currentDurationSec = session.TotalDurationSec
		}

		duration := time.Duration(currentDurationSec) * time.Second

		// 1. Check for 2-hour reminder
		if duration >= SessionReminderThreshold && !session.ReminderSent {
			j.sendReminder(session)
		}

		// 2. Check for 2-hour 15-minute cap
		if duration >= SessionCapThreshold {
			j.capSession(session, now)
		}
	}
}

func (j *SessionMonitorJob) sendReminder(session models.Session) {
	err := j.DB.Transaction(func(tx *gorm.DB) error {
		// Update session to mark reminder as sent
		if err := tx.Model(&session).Update("reminder_sent", true).Error; err != nil {
			return err
		}

		// Create notification
		notification := &models.Notification{
			ID:        uuid.NewString(),
			UserID:    session.UserID,
			Type:      models.NotificationTypeSessionReminder,
			Title:     "Session Reminder",
			Message:   "Your session has reached the 2-hour mark. Please end and reflect on your session within the next 15 minutes.",
			CreatedAt: time.Now(),
		}

		if err := tx.Create(notification).Error; err != nil {
			return err
		}

		return nil
	})

	if err != nil {
		slog.Error("SessionMonitor: failed to send reminder", "session_id", session.ID, "error", err)
	} else {
		slog.Info("SessionMonitor: sent reminder for session", "session_id", session.ID, "user_id", session.UserID)
	}
}

func (j *SessionMonitorJob) capSession(session models.Session, now time.Time) {
	err := j.DB.Transaction(func(tx *gorm.DB) error {
		var activeDuration int64
		if session.Status == models.SessionStatusActive {
			activeDuration = int64(now.Sub(session.LastActiveAt).Seconds())
			session.TotalDurationSec += activeDuration
		}

		session.Status = models.SessionStatusEnded
		session.EndTime = &now

		if err := tx.Save(&session).Error; err != nil {
			return err
		}

		// Update the last SessionTask if we were active
		if activeDuration > 0 {
			var lastTask models.SessionTask
			if err := tx.Where("session_id = ?", session.ID).Order("created_at desc").First(&lastTask).Error; err == nil {
				lastTask.DurationSeconds += activeDuration
				if err := tx.Save(&lastTask).Error; err != nil {
					return err
				}
			}
		}

		// Update day stats total duration
		var stats models.DayStats
		if err := tx.Where("user_id = ? AND local_date = ?", session.UserID, session.LocalDate).First(&stats).Error; err == nil {
			stats.TotalWorkedSec += session.TotalDurationSec
			if err := tx.Save(&stats).Error; err != nil {
				return err
			}
		}

		notification := &models.Notification{
			ID:        uuid.NewString(),
			UserID:    session.UserID,
			Type:      models.NotificationTypeSessionReminder, // Reusing type or could make a "capped" one
			Title:     "Session Capped",
			Message:   "Your session reached the maximum duration of 2 hours and 15 minutes and has been automatically ended.",
			CreatedAt: time.Now(),
		}

		if err := tx.Create(notification).Error; err != nil {
			return err
		}

		return nil
	})

	if err != nil {
		slog.Error("SessionMonitor: failed to cap session", "session_id", session.ID, "error", err)
	} else {
		slog.Info("SessionMonitor: capped session", "session_id", session.ID, "user_id", session.UserID)
	}
}
