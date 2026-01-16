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

	session := models.Session{
		UserID:        userID,
		TeamID:        teamID,
		StartTime:     time.Now(),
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
			var taskTitle string
			var task models.Task
			if err := tx.Select("title").First(&task, req.TaskID).Error; err == nil {
				taskTitle = task.Title
			}

			st := models.SessionTask{
				SessionID:   session.ID,
				TaskID:      req.TaskID,
				ProjectSlug: req.ProjectSlug,
				TaskNumber:  req.TaskNumber,
				TaskTitle:   taskTitle,
				UserName:    h.getUserName(userID),
			}
			if err := tx.Create(&st).Error; err != nil {
				return err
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
	duration := int64(now.Sub(session.StartTime).Seconds())
	session.TotalDurationSec += duration
	session.Status = models.SessionStatusPaused
	session.PausedAt = &now

	if err := h.DB.Save(&session).Error; err != nil {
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
	session.StartTime = time.Now() // Reset start time to now to track next active chunk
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
		UpdateType  string  `json:"updateType"` // text, audio, video
		Content     string  `json:"content"`
		VideoID     *string `json:"videoId"`
		NewTaskID   uint    `json:"newTaskID"`
		ProjectSlug string  `json:"projectSlug"`
		TaskNumber  int64   `json:"taskNumber"`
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

		if req.NewTaskID != 0 {
			var taskTitle string
			var task models.Task
			if err := tx.Select("title").First(&task, req.NewTaskID).Error; err == nil {
				taskTitle = task.Title
			}

			st := models.SessionTask{
				SessionID:   session.ID,
				TaskID:      req.NewTaskID,
				ProjectSlug: req.ProjectSlug,
				TaskNumber:  req.TaskNumber,
				TaskTitle:   taskTitle,
				UserName:    h.getUserName(userID),
			}
			if err := tx.Create(&st).Error; err != nil {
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
	if session.Status == models.SessionStatusActive {
		duration := int64(now.Sub(session.StartTime).Seconds())
		session.TotalDurationSec += duration
	}

	session.Status = models.SessionStatusEnded
	session.EndTime = &now

	err := h.DB.Transaction(func(tx *gorm.DB) error {
		if err := tx.Save(&session).Error; err != nil {
			return err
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

	c.JSON(http.StatusOK, gin.H{
		"stats":    stats,
		"sessions": sessions,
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
