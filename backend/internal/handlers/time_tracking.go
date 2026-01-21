package handlers

import (
	"errors"
	"net/http"
	"time"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/gin-gonic/gin"
	"gorm.io/datatypes"
	"gorm.io/gorm"
)

// StartMyDay initializes the user's day
// POST /me/start-day
func (h *Handler) StartMyDay(c *gin.Context) {
	userID := c.GetString("user.subject")
	var req struct {
		LocalDate string `json:"localDate" binding:"required"` // YYYY-MM-DD
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		respondError(c, http.StatusBadRequest, "invalid request")
		return
	}

	var stats models.DayStats
	err := h.DB.Where("user_id = ? AND local_date = ?", userID, req.LocalDate).First(&stats).Error
	if err == nil {
		c.JSON(http.StatusOK, stats)
		return
	}

	if !errors.Is(err, gorm.ErrRecordNotFound) {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}

	stats = models.DayStats{
		UserID:        userID,
		LocalDate:     req.LocalDate,
		GoodMorningAt: time.Now(),
	}

	if err := h.DB.Create(&stats).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "could not start day")
		return
	}

	c.JSON(http.StatusCreated, stats)
}

// EndMyDay marks the end of the user's day
// POST /me/end-day
func (h *Handler) EndMyDay(c *gin.Context) {
	userID := c.GetString("user.subject")
	var req struct {
		LocalDate string `json:"localDate" binding:"required"` // YYYY-MM-DD
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		respondError(c, http.StatusBadRequest, "invalid request")
		return
	}

	var stats models.DayStats
	if err := h.DB.Where("user_id = ? AND local_date = ?", userID, req.LocalDate).First(&stats).Error; err != nil {
		respondError(c, http.StatusNotFound, "day not started")
		return
	}

	now := time.Now()
	stats.EndOfDayAt = &now

	if err := h.DB.Save(&stats).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "could not end day")
		return
	}

	c.JSON(http.StatusOK, stats)
}

// StartSession starts a new session
// POST /sessions/start
func (h *Handler) StartSession(c *gin.Context) {
	userID := c.GetString("user.subject")
	teamID := c.GetString("team.id")
	var req struct {
		LocalDate    string  `json:"localDate" binding:"required"`
		LocationName string  `json:"locationName"`
		Lat          float64 `json:"lat"`
		Lng          float64 `json:"lng"`
		TaskID       uint    `json:"taskId"`
		ProjectSlug  string  `json:"projectSlug"`
		TaskNumber   int64   `json:"taskNumber"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		respondError(c, http.StatusBadRequest, "invalid request")
		return
	}

	// Ensure day is started
	var stats models.DayStats
	if err := h.DB.Where("user_id = ? AND local_date = ?", userID, req.LocalDate).First(&stats).Error; err != nil {
		// Auto-start day if not started?
		// User said "start my day" button reveals popover, so day should be started.
		respondError(c, http.StatusBadRequest, "day not started")
		return
	}

	// Check for active session
	var active models.Session
	if err := h.DB.Where("user_id = ? AND status IN ?", userID, []string{string(models.SessionStatusActive), string(models.SessionStatusPaused)}).First(&active).Error; err == nil {
		respondError(c, http.StatusBadRequest, "already have an active or paused session")
		return
	}

	sessionNumber := stats.TotalSessions + 1
	now := time.Now()

	session := models.Session{
		UserID:        userID,
		TeamID:        teamID,
		StartTime:     now,
		LastActiveAt:  now,
		Status:        models.SessionStatusActive,
		LocationName:  req.LocationName,
		LocationLat:   req.Lat,
		LocationLng:   req.Lng,
		SessionNumber: sessionNumber,
		LocalDate:     req.LocalDate,
	}

	err := h.DB.Transaction(func(tx *gorm.DB) error {
		if err := tx.Create(&session).Error; err != nil {
			return err
		}

		if req.TaskID != 0 {
			var task models.Task
			if err := tx.Select("title", "progress", "state").First(&task, req.TaskID).Error; err == nil {
				st := models.SessionTask{
					SessionID:   session.ID,
					TaskID:      req.TaskID,
					ProjectSlug: req.ProjectSlug,
					TaskNumber:  req.TaskNumber,
					TaskTitle:   task.Title,
					Progress:    task.Progress,
					State:       task.State,
					UserName:    h.getUserName(userID),
				}
				if err := tx.Create(&st).Error; err != nil {
					return err
				}
			}
		}

		// Update day stats
		stats.TotalSessions = sessionNumber
		if err := tx.Save(&stats).Error; err != nil {
			return err
		}

		return nil
	})

	if err != nil {
		respondError(c, http.StatusInternalServerError, "could not start session")
		return
	}

	c.JSON(http.StatusCreated, session)
}

// PauseSession pauses an active session
// POST /sessions/:id/pause
func (h *Handler) PauseSession(c *gin.Context) {
	sessionID := c.Param("id")
	userID := c.GetString("user.subject")

	var session models.Session
	if err := h.DB.Where("id = ? AND user_id = ?", sessionID, userID).First(&session).Error; err != nil {
		respondError(c, http.StatusNotFound, "session not found")
		return
	}

	if session.Status != models.SessionStatusActive {
		respondError(c, http.StatusBadRequest, "session is not active")
		return
	}

	now := time.Now()
	duration := int64(now.Sub(session.LastActiveAt).Seconds())

	err := h.DB.Transaction(func(tx *gorm.DB) error {
		session.TotalDurationSec += duration
		session.Status = models.SessionStatusPaused
		session.PausedAt = &now

		if err := tx.Save(&session).Error; err != nil {
			return err
		}

		// Also update the last SessionTask
		var lastTask models.SessionTask
		if err := tx.Where("session_id = ?", session.ID).Order("created_at desc").First(&lastTask).Error; err == nil {
			lastTask.DurationSeconds += duration
			if err := tx.Save(&lastTask).Error; err != nil {
				return err
			}
		}

		return nil
	})

	if err != nil {
		respondError(c, http.StatusInternalServerError, "could not pause session")
		return
	}

	c.JSON(http.StatusOK, session)
}

// ResumeSession resumes a paused session
// POST /sessions/:id/resume
func (h *Handler) ResumeSession(c *gin.Context) {
	sessionID := c.Param("id")
	userID := c.GetString("user.subject")

	var session models.Session
	if err := h.DB.Where("id = ? AND user_id = ?", sessionID, userID).First(&session).Error; err != nil {
		respondError(c, http.StatusNotFound, "session not found")
		return
	}

	if session.Status != models.SessionStatusPaused {
		respondError(c, http.StatusBadRequest, "session is not paused")
		return
	}

	session.Status = models.SessionStatusActive
	session.LastActiveAt = time.Now() // Reset active chunk anchor
	session.PausedAt = nil

	if err := h.DB.Save(&session).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "could not resume session")
		return
	}

	c.JSON(http.StatusOK, session)
}

// UpdateSession adds a progress update or switches tasks
// PATCH /sessions/:id/update
func (h *Handler) UpdateSession(c *gin.Context) {
	sessionID := c.Param("id")
	userID := c.GetString("user.subject")

	var req struct {
		UpdateType          string  `json:"updateType"` // text, audio, video
		Content             string  `json:"content"`
		VideoID             *string `json:"videoId"`
		Progress            int     `json:"progress"`
		State               string  `json:"state"`
		NewTaskID           uint    `json:"newTaskID"`
		RemoveSessionTaskID uint    `json:"removeSessionTaskID"`
		ProjectSlug         string  `json:"projectSlug"`
		TaskNumber          int64   `json:"taskNumber"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		respondError(c, http.StatusBadRequest, "invalid request")
		return
	}

	var session models.Session
	if err := h.DB.Where("id = ? AND user_id = ?", sessionID, userID).First(&session).Error; err != nil {
		respondError(c, http.StatusNotFound, "session not found")
		return
	}

	err := h.DB.Transaction(func(tx *gorm.DB) error {
		now := time.Now()

		if req.Content != "" || req.VideoID != nil {
			update := models.SessionUpdate{
				SessionID:  session.ID,
				UpdateType: req.UpdateType,
				Content:    req.Content,
				VideoID:    req.VideoID,
			}
			if err := tx.Create(&update).Error; err != nil {
				return err
			}
		}

		var lastTask models.SessionTask
		hasLastTask := tx.Where("session_id = ?", session.ID).Order("created_at desc").First(&lastTask).Error == nil

		// 1. Update progress and state if provided
		if (req.Progress != 0 || req.State != "") && hasLastTask {
			taskUpdates := make(map[string]interface{})
			if req.Progress != 0 {
				lastTask.Progress = req.Progress
				taskUpdates["progress"] = req.Progress
			}
			if req.State != "" {
				lastTask.State = req.State
				taskUpdates["state"] = req.State
			}

			// Update the overall task
			if err := tx.Model(&models.Task{}).Where("id = ?", lastTask.TaskID).Updates(taskUpdates).Error; err != nil {
				return err
			}
		}

		// 2. Handle task switch or just update duration of current task
		if hasLastTask && session.Status == models.SessionStatusActive {
			duration := int64(now.Sub(session.LastActiveAt).Seconds())
			lastTask.DurationSeconds += duration
			session.TotalDurationSec += duration
			session.LastActiveAt = now

			if err := tx.Save(&session).Error; err != nil {
				return err
			}
			if err := tx.Save(&lastTask).Error; err != nil {
				return err
			}
		} else if hasLastTask && req.Progress != 0 {
			// Just save progress if not active (duration already accounted for when paused)
			if err := tx.Save(&lastTask).Error; err != nil {
				return err
			}
		}

		// 3. Create new task if switching
		if req.NewTaskID != 0 {
			var task models.Task
			if err := tx.Select("title", "progress", "state").First(&task, req.NewTaskID).Error; err == nil {
				st := models.SessionTask{
					SessionID:   session.ID,
					TaskID:      req.NewTaskID,
					ProjectSlug: req.ProjectSlug,
					TaskNumber:  req.TaskNumber,
					TaskTitle:   task.Title,
					Progress:    task.Progress,
					State:       task.State,
					UserName:    h.getUserName(userID),
				}
				if err := tx.Create(&st).Error; err != nil {
					return err
				}
			}
		}

		// 4. Handle task removal
		if req.RemoveSessionTaskID != 0 {
			if err := tx.Where("id = ? AND session_id = ?", req.RemoveSessionTaskID, session.ID).Delete(&models.SessionTask{}).Error; err != nil {
				return err
			}
		}

		return nil
	})

	if err != nil {
		respondError(c, http.StatusInternalServerError, "could not update session")
		return
	}

	c.Status(http.StatusNoContent)
}

// EndSession marks the session as ended
// POST /sessions/:id/end
func (h *Handler) EndSession(c *gin.Context) {
	sessionID := c.Param("id")
	userID := c.GetString("user.subject")

	var session models.Session
	if err := h.DB.Where("id = ? AND user_id = ?", sessionID, userID).First(&session).Error; err != nil {
		respondError(c, http.StatusNotFound, "session not found")
		return
	}

	if session.Status == models.SessionStatusEnded {
		respondError(c, http.StatusBadRequest, "session already ended")
		return
	}

	now := time.Now()
	var duration int64
	if session.Status == models.SessionStatusActive {
		duration = int64(now.Sub(session.LastActiveAt).Seconds())
	}

	// Enforce minimum session duration of 2 hours
	totalDuration := session.TotalDurationSec + duration
	const minDurationSec = 2 * 3600
	if totalDuration < minDurationSec {
		respondError(c, http.StatusBadRequest, "session must be at least 2 hours long before ending")
		return
	}

	err := h.DB.Transaction(func(tx *gorm.DB) error {
		if session.Status == models.SessionStatusActive {
			session.TotalDurationSec += duration
		}

		session.Status = models.SessionStatusEnded
		session.EndTime = &now

		if err := tx.Save(&session).Error; err != nil {
			return err
		}

		// Also update the last SessionTask if we were active
		if duration > 0 {
			var lastTask models.SessionTask
			if err := tx.Where("session_id = ?", session.ID).Order("created_at desc").First(&lastTask).Error; err == nil {
				lastTask.DurationSeconds += duration
				if err := tx.Save(&lastTask).Error; err != nil {
					return err
				}
			}
		}

		// Update day stats total duration
		var stats models.DayStats
		if err := tx.Where("user_id = ? AND local_date = ?", userID, session.LocalDate).First(&stats).Error; err == nil {
			stats.TotalWorkedSec += session.TotalDurationSec
			if err := tx.Save(&stats).Error; err != nil {
				return err
			}
		}

		return nil
	})

	if err != nil {
		respondError(c, http.StatusInternalServerError, "could not end session")
		return
	}

	// Preload associations before returning
	if err := h.DB.Preload("Tasks").Preload("Updates").Preload("Reflection").First(&session, "id = ?", session.ID).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error preloading session")
		return
	}

	c.JSON(http.StatusOK, session)
}

// ReflectSession saves the reflection data for a session
// POST /sessions/:id/reflect
func (h *Handler) ReflectSession(c *gin.Context) {
	sessionID := c.Param("id")
	userID := c.GetString("user.subject")

	var req struct {
		VideoID            *string        `json:"videoId"`
		AudioURL           *string        `json:"audioUrl"`
		TextSummary        *string        `json:"textSummary"`
		Collaborators      datatypes.JSON `json:"collaborators"`
		Blocker            string         `json:"blocker"`
		BlockerDescription *string        `json:"blockerDescription"`
		WaitingOnMemberID  *string        `json:"waitingOnMemberId"`
		MeetingLink        *string        `json:"meetingLink"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		respondError(c, http.StatusBadRequest, "invalid request")
		return
	}

	var session models.Session
	if err := h.DB.Where("id = ? AND user_id = ?", sessionID, userID).First(&session).Error; err != nil {
		respondError(c, http.StatusNotFound, "session not found")
		return
	}

	reflection := models.SessionReflection{
		SessionID:          session.ID,
		VideoID:            req.VideoID,
		AudioURL:           req.AudioURL,
		TextSummary:        req.TextSummary,
		Collaborators:      req.Collaborators,
		Blocker:            models.BlockerStatus(req.Blocker),
		BlockerDescription: req.BlockerDescription,
		WaitingOnMemberID:  req.WaitingOnMemberID,
		MeetingLink:        req.MeetingLink,
	}

	if err := h.DB.Save(&reflection).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "could not save reflection")
		return
	}

	c.JSON(http.StatusCreated, reflection)
}

// GetMyDayStats returns stats for the current day
// GET /me/day-stats
func (h *Handler) GetMyDayStats(c *gin.Context) {
	userID := c.GetString("user.subject")
	date := c.Query("date") // YYYY-MM-DD
	if date == "" {
		respondError(c, http.StatusBadRequest, "date is required")
		return
	}

	var stats models.DayStats
	if err := h.DB.Where("user_id = ? AND local_date = ?", userID, date).First(&stats).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			c.JSON(http.StatusOK, nil)
			return
		}
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}

	var sessions []models.Session
	if err := h.DB.Preload("Tasks").Preload("Updates").Preload("Reflection").
		Where("user_id = ? AND local_date = ?", userID, date).
		Order("session_number ASC").Find(&sessions).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error fetching sessions")
		return
	}

	var pendingReflections []models.Session
	for _, s := range sessions {
		if s.Status == models.SessionStatusEnded && s.Reflection == nil {
			pendingReflections = append(pendingReflections, s)
		}
	}

	c.JSON(http.StatusOK, gin.H{
		"stats":              stats,
		"sessions":           sessions,
		"pendingReflections": pendingReflections,
	})
}

// GetTeamActivity returns the latest activity for all team members
// GET /teams/:teamId/activity
func (h *Handler) GetTeamActivity(c *gin.Context) {
	teamID := c.Param("teamId")
	// Filtering: day, week, month
	period := c.DefaultQuery("period", "day")
	date := c.Query("date") // YYYY-MM-DD for day, start date for others

	// This is a complex query to get latest session for each team member
	// and their aggregate stats for the period.

	var members []models.TeamMember
	if err := h.DB.Where("team_id = ?", teamID).Find(&members).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error fetching members")
		return
	}

	userIDs := make([]string, 0, len(members))
	for _, m := range members {
		userIDs = append(userIDs, m.UserID)
	}

	// Fetch DayStats for the period
	var allStats []models.DayStats
	if period == "day" {
		h.DB.Where("user_id IN ? AND local_date = ?", userIDs, date).Find(&allStats)
	} else if period == "week" {
		// Assuming date is start of week
		startDate, _ := time.Parse("2006-01-02", date)
		endDate := startDate.Add(7 * 24 * time.Hour).Format("2006-01-02")
		h.DB.Where("user_id IN ? AND local_date >= ? AND local_date < ?", userIDs, date, endDate).Find(&allStats)
	} else if period == "month" {
		startDate, _ := time.Parse("2006-01-02", date)
		endDate := startDate.AddDate(0, 1, 0).Format("2006-01-02")
		h.DB.Where("user_id IN ? AND local_date >= ? AND local_date < ?", userIDs, date, endDate).Find(&allStats)
	}

	// Fetch active sessions
	var activeSessions []models.Session
	h.DB.Where("user_id IN ? AND status IN ?", userIDs, []string{"active", "paused"}).Find(&activeSessions)

	// Fetch latest Reflection/Video for each user in the period
	// ... (implementation continues)

	c.JSON(http.StatusOK, gin.H{
		"members": members,
		"stats":   allStats,
		"active":  activeSessions,
	})
}

// GetUserActivityDetail returns detailed sessions for a specific user
// GET /users/:userId/activity
func (h *Handler) GetUserActivityDetail(c *gin.Context) {
	userID := c.Param("userId")
	date := c.Query("date")

	var sessions []models.Session
	if err := h.DB.Preload("Tasks").Preload("Updates").Preload("Reflection").
		Where("user_id = ? AND local_date = ?", userID, date).
		Order("session_number ASC").Find(&sessions).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}

	c.JSON(http.StatusOK, sessions)
}

// WipeDayActivity deletes all sessions and stats for a specific day
// DELETE /me/day-activity
func (h *Handler) WipeDayActivity(c *gin.Context) {
	userID := c.GetString("user.subject")
	date := c.Query("date") // YYYY-MM-DD
	if date == "" {
		respondError(c, http.StatusBadRequest, "date is required")
		return
	}

	err := h.DB.Transaction(func(tx *gorm.DB) error {
		// 1. Delete sessions (cascading will handle SessionTask, SessionUpdate, etc. if set up)
		// We'll explicitly delete related entities just to be safe if GORM cascade isn't fully configured
		var sessions []models.Session
		if err := tx.Where("user_id = ? AND local_date = ?", userID, date).Find(&sessions).Error; err != nil {
			return err
		}

		for _, s := range sessions {
			if err := tx.Where("session_id = ?", s.ID).Delete(&models.SessionTask{}).Error; err != nil {
				return err
			}
			if err := tx.Where("session_id = ?", s.ID).Delete(&models.SessionUpdate{}).Error; err != nil {
				return err
			}
			if err := tx.Where("session_id = ?", s.ID).Delete(&models.SessionReflection{}).Error; err != nil {
				return err
			}
			if err := tx.Delete(&s).Error; err != nil {
				return err
			}
		}

		// 2. Delete DayStats
		if err := tx.Where("user_id = ? AND local_date = ?", userID, date).Delete(&models.DayStats{}).Error; err != nil {
			return err
		}

		return nil
	})

	if err != nil {
		respondError(c, http.StatusInternalServerError, "could not wipe activity")
		return
	}

	c.Status(http.StatusNoContent)
}
