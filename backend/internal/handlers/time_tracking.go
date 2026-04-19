package handlers

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"strings"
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

	err := h.DB.Transaction(func(tx *gorm.DB) error {
		// Auto-end any previous active days
		if err := h.autoEndActiveDays(userID, tx); err != nil {
			return err
		}

		var stats models.DayStats
		err := tx.Where("user_id = ? AND local_date = ?", userID, req.LocalDate).First(&stats).Error
		if err == nil {
			return nil // Already started
		}

		if !errors.Is(err, gorm.ErrRecordNotFound) {
			return err
		}

		stats = models.DayStats{
			UserID:        userID,
			LocalDate:     req.LocalDate,
			GoodMorningAt: time.Now(),
		}

		return tx.Create(&stats).Error
	})

	if err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}

	var stats models.DayStats
	h.DB.Where("user_id = ? AND local_date = ?", userID, req.LocalDate).First(&stats)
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

	err := h.DB.Transaction(func(tx *gorm.DB) error {
		var stats models.DayStats
		if err := tx.Where("user_id = ? AND local_date = ?", userID, req.LocalDate).First(&stats).Error; err != nil {
			return err
		}

		now := time.Now()
		stats.EndOfDayAt = &now

		if err := tx.Save(&stats).Error; err != nil {
			return err
		}

		// Also end any active/paused sessions for this day
		var sessions []models.Session
		if err := tx.Where("user_id = ? AND local_date = ? AND status IN ?", userID, req.LocalDate, []string{string(models.SessionStatusActive), string(models.SessionStatusPaused)}).Find(&sessions).Error; err == nil {
			for i := range sessions {
				if err := h.endSessionInternal(tx, &sessions[i], now); err != nil {
					return err
				}
			}
		}

		return nil
	})

	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			respondError(c, http.StatusNotFound, "day not started")
		} else {
			respondError(c, http.StatusInternalServerError, "could not end day")
		}
		return
	}

	var stats models.DayStats
	h.DB.Where("user_id = ? AND local_date = ?", userID, req.LocalDate).First(&stats)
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
		Timezone     string  `json:"timezone"`
		TaskID       uint    `json:"taskId"`
		ProjectSlug  string  `json:"projectSlug"`
		TaskNumber   int64   `json:"taskNumber"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		respondError(c, http.StatusBadRequest, "invalid request")
		return
	}

	errAlreadyActive := errors.New("already active session")
	errPendingReflection := errors.New("pending reflection")
	errRequestedTaskNotFound := errors.New("requested task not found")

	// Normalize cross-day rollover first so stale active/paused sessions from
	// previous dates are not left invisible to today's day-stats view.
	if err := h.DB.Transaction(func(tx *gorm.DB) error {
		var active models.Session
		if err := tx.Where("user_id = ? AND status IN ?", userID, []string{
			string(models.SessionStatusActive),
			string(models.SessionStatusPaused),
		}).Order("start_time DESC").First(&active).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return nil
			}
			return err
		}

		shouldAutoCloseForRollover := active.LocalDate != "" && req.LocalDate != "" && req.LocalDate > active.LocalDate
		if !shouldAutoCloseForRollover {
			return errAlreadyActive
		}

		return h.endSessionInternal(tx, &active, time.Now())
	}); err != nil {
		switch {
		case errors.Is(err, errAlreadyActive):
			respondError(c, http.StatusBadRequest, "already have an active or paused session")
		default:
			respondError(c, http.StatusInternalServerError, "could not start session")
		}
		return
	}

	var session models.Session
	err := h.DB.Transaction(func(tx *gorm.DB) error {
		now := time.Now()

		var active models.Session
		if err := tx.Where("user_id = ? AND status IN ?", userID, []string{
			string(models.SessionStatusActive),
			string(models.SessionStatusPaused),
		}).First(&active).Error; err == nil {
			return errAlreadyActive
		} else if !errors.Is(err, gorm.ErrRecordNotFound) {
			return err
		}

		var unresolvedCount int64
		if err := tx.Model(&models.Session{}).
			Joins("LEFT JOIN session_reflections ON session_reflections.session_id = sessions.id").
			Where("sessions.user_id = ? AND sessions.team_id = ? AND sessions.status = ? AND session_reflections.session_id IS NULL",
				userID, teamID, string(models.SessionStatusEnded)).
			Count(&unresolvedCount).Error; err != nil {
			return err
		}
		if unresolvedCount > 0 {
			return errPendingReflection
		}

		var openDays []models.DayStats
		if err := tx.Where("user_id = ? AND end_of_day_at IS NULL", userID).Find(&openDays).Error; err != nil {
			return err
		}
		for i := range openDays {
			if openDays[i].LocalDate != req.LocalDate {
				openDays[i].EndOfDayAt = &now
				if err := tx.Save(&openDays[i]).Error; err != nil {
					return err
				}
			}
		}

		var stats models.DayStats
		if err := tx.Where("user_id = ? AND local_date = ?", userID, req.LocalDate).First(&stats).Error; err != nil {
			if !errors.Is(err, gorm.ErrRecordNotFound) {
				return err
			}
			stats = models.DayStats{
				UserID:        userID,
				LocalDate:     req.LocalDate,
				GoodMorningAt: now,
			}
			if err := tx.Create(&stats).Error; err != nil {
				return err
			}
		} else if stats.EndOfDayAt != nil {
			stats.EndOfDayAt = nil
			if err := tx.Save(&stats).Error; err != nil {
				return err
			}
		}

		var maxSessionNumber int
		if err := tx.Model(&models.Session{}).
			Where("user_id = ? AND local_date = ?", userID, req.LocalDate).
			Select("COALESCE(MAX(session_number), 0)").
			Scan(&maxSessionNumber).Error; err != nil {
			return err
		}
		sessionNumber := maxSessionNumber + 1

		session = models.Session{
			UserID:        userID,
			TeamID:        teamID,
			StartTime:     now,
			LastActiveAt:  now,
			Status:        models.SessionStatusActive,
			LocationName:  req.LocationName,
			LocationLat:   req.Lat,
			LocationLng:   req.Lng,
			Timezone:      req.Timezone,
			SessionNumber: sessionNumber,
			LocalDate:     req.LocalDate,
		}
		if err := tx.Create(&session).Error; err != nil {
			return err
		}

		if req.TaskID != 0 {
			var task models.Task
			if err := tx.Select("title", "progress", "state").First(&task, req.TaskID).Error; err != nil {
				if errors.Is(err, gorm.ErrRecordNotFound) {
					return errRequestedTaskNotFound
				}
				return err
			}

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

		stats.TotalSessions = sessionNumber
		return tx.Save(&stats).Error
	})

	if err != nil {
		switch {
		case errors.Is(err, errAlreadyActive):
			respondError(c, http.StatusBadRequest, "already have an active or paused session")
		case errors.Is(err, errPendingReflection):
			respondError(c, http.StatusBadRequest, "pending reflection must be completed before starting a new session")
		case errors.Is(err, errRequestedTaskNotFound):
			respondError(c, http.StatusBadRequest, "selected task was not found")
		default:
			respondError(c, http.StatusInternalServerError, "could not start session")
		}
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
		Progress            *int    `json:"progress"`
		State               string  `json:"state"`
		SessionTaskID       uint    `json:"sessionTaskID"`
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

	actorName := c.GetString("user.name")
	actorEmail := c.GetString("user.email")
	actorAvatar := ""
	var actor models.User
	if err := h.DB.Select("name", "email", "avatar_url").Where("id = ?", userID).First(&actor).Error; err == nil {
		if actorName == "" {
			actorName = actor.Name
		}
		if actorEmail == "" {
			actorEmail = actor.Email
		}
		if actor.AvatarURL != nil {
			actorAvatar = *actor.AvatarURL
		}
	}
	if actorName == "" {
		actorName = h.getUserName(userID)
	}

	errSessionTaskNotFound := errors.New("session task not found")
	errNoTaskToUpdate := errors.New("session has no task to update")
	errNewTaskNotFound := errors.New("new task not found")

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

		var targetTask models.SessionTask
		hasTargetTask := false
		if req.SessionTaskID != 0 {
			if err := tx.Where("id = ? AND session_id = ?", req.SessionTaskID, session.ID).First(&targetTask).Error; err != nil {
				if errors.Is(err, gorm.ErrRecordNotFound) {
					return errSessionTaskNotFound
				}
				return err
			}
			hasTargetTask = true
		} else if hasLastTask {
			targetTask = lastTask
			hasTargetTask = true
		}

		// 1. Update progress and state if provided
		if req.Progress != nil || req.State != "" {
			if !hasTargetTask {
				// Allow a switch payload to proceed even if there is no current task yet.
				if req.NewTaskID == 0 {
					return errNoTaskToUpdate
				}
			} else {
				oldProgress := targetTask.Progress
				oldState := targetTask.State
				taskUpdates := make(map[string]interface{})
				if req.Progress != nil {
					targetTask.Progress = normalizeProgress(*req.Progress)
					taskUpdates["progress"] = targetTask.Progress
				}
				if req.State != "" {
					targetTask.State = req.State
					taskUpdates["state"] = req.State
				}

				if len(taskUpdates) > 0 {
					// Update the overall task
					if err := tx.Model(&models.Task{}).Where("id = ?", targetTask.TaskID).Updates(taskUpdates).Error; err != nil {
						return err
					}
					if err := tx.Save(&targetTask).Error; err != nil {
						return err
					}

					if req.Progress != nil && targetTask.Progress != oldProgress {
						if err := h.logTaskActivity(
							tx,
							targetTask.TaskID,
							userID,
							actorName,
							actorEmail,
							actorAvatar,
							models.TaskActivityTypeProgressUpdated,
							fmt.Sprintf("%d%%", oldProgress),
							fmt.Sprintf("%d%%", targetTask.Progress),
							"",
						); err != nil {
							return err
						}
					}

					if req.State != "" && targetTask.State != oldState {
						if err := h.logTaskActivity(
							tx,
							targetTask.TaskID,
							userID,
							actorName,
							actorEmail,
							actorAvatar,
							models.TaskActivityTypeStateChanged,
							oldState,
							targetTask.State,
							"",
						); err != nil {
							return err
						}
					}
				}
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
		}

		// 3. Create new task if switching
		if req.NewTaskID != 0 {
			var task models.Task
			if err := tx.Select("id", "title", "progress", "state").First(&task, req.NewTaskID).Error; err != nil {
				if errors.Is(err, gorm.ErrRecordNotFound) {
					return errNewTaskNotFound
				}
				return err
			}

			targetState := "In Progress"
			switchState := task.State
			if !strings.EqualFold(strings.TrimSpace(task.State), targetState) {
				if err := tx.Model(&models.Task{}).Where("id = ?", task.ID).Update("state", targetState).Error; err != nil {
					return err
				}
				if err := h.logTaskActivity(
					tx,
					task.ID,
					userID,
					actorName,
					actorEmail,
					actorAvatar,
					models.TaskActivityTypeStateChanged,
					task.State,
					targetState,
					"",
				); err != nil {
					return err
				}
				switchState = targetState
			}

			st := models.SessionTask{
				SessionID:   session.ID,
				TaskID:      req.NewTaskID,
				ProjectSlug: req.ProjectSlug,
				TaskNumber:  req.TaskNumber,
				TaskTitle:   task.Title,
				Progress:    task.Progress,
				State:       switchState,
				UserName:    h.getUserName(userID),
			}
			if err := tx.Create(&st).Error; err != nil {
				return err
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
		if errors.Is(err, errSessionTaskNotFound) {
			respondError(c, http.StatusNotFound, "session task not found")
			return
		}
		if errors.Is(err, errNoTaskToUpdate) {
			respondError(c, http.StatusBadRequest, "session has no current task; switch to or add a task first")
			return
		}
		if errors.Is(err, errNewTaskNotFound) {
			respondError(c, http.StatusBadRequest, "selected task was not found")
			return
		}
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

	err := h.DB.Transaction(func(tx *gorm.DB) error {
		return h.endSessionInternal(tx, &session, now)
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
	if session.Status != models.SessionStatusEnded {
		respondError(c, http.StatusBadRequest, "session must be ended before reflection")
		return
	}

	var existing models.SessionReflection
	if err := h.DB.Where("session_id = ?", session.ID).First(&existing).Error; err != nil && !errors.Is(err, gorm.ErrRecordNotFound) {
		respondError(c, http.StatusInternalServerError, "could not load reflection")
		return
	}

	videoID := req.VideoID
	if (videoID == nil || *videoID == "") && existing.VideoID != nil && *existing.VideoID != "" {
		videoID = existing.VideoID
	}
	if videoID == nil || *videoID == "" {
		respondError(c, http.StatusBadRequest, "reflection video is required")
		return
	}

	blocker := models.BlockerStatus(req.Blocker)
	if blocker == "" {
		blocker = models.BlockerStatusNone
	}

	reflection := models.SessionReflection{
		SessionID:          session.ID,
		VideoID:            videoID,
		AudioURL:           req.AudioURL,
		TextSummary:        req.TextSummary,
		Collaborators:      req.Collaborators,
		Blocker:            blocker,
		BlockerDescription: req.BlockerDescription,
		WaitingOnMemberID:  req.WaitingOnMemberID,
		MeetingLink:        req.MeetingLink,
		ReviewStatus:       models.SessionReviewStatusPending,
		ReviewedByID:       nil,
		ReviewedAt:         nil,
		HardBlock:          false,
	}

	if err := h.DB.Save(&reflection).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "could not save reflection")
		return
	}

	c.JSON(http.StatusCreated, reflection)
}

// CancelPendingReflection nullifies an unresolved ended session so it no longer blocks work.
// POST /sessions/:id/cancel-reflection
func (h *Handler) CancelPendingReflection(c *gin.Context) {
	sessionID := c.Param("id")
	userID := c.GetString("user.subject")

	errSessionNotCancelable := errors.New("session not cancelable")

	err := h.DB.Transaction(func(tx *gorm.DB) error {
		var session models.Session
		if err := tx.Where("id = ? AND user_id = ?", sessionID, userID).First(&session).Error; err != nil {
			return err
		}

		if session.Status != models.SessionStatusEnded {
			return errSessionNotCancelable
		}

		var existingReflectionCount int64
		if err := tx.Model(&models.SessionReflection{}).
			Where("session_id = ?", session.ID).
			Count(&existingReflectionCount).Error; err != nil {
			return err
		}
		if existingReflectionCount > 0 {
			return errSessionNotCancelable
		}

		if err := tx.Where("session_id = ?", session.ID).Delete(&models.SessionTask{}).Error; err != nil {
			return err
		}
		if err := tx.Where("session_id = ?", session.ID).Delete(&models.SessionUpdate{}).Error; err != nil {
			return err
		}
		if err := tx.Where("session_id = ?", session.ID).Delete(&models.SessionReflection{}).Error; err != nil {
			return err
		}
		if err := tx.Delete(&session).Error; err != nil {
			return err
		}

		var stats models.DayStats
		if err := tx.Where("user_id = ? AND local_date = ?", userID, session.LocalDate).First(&stats).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return nil
			}
			return err
		}

		stats.TotalWorkedSec -= session.TotalDurationSec
		if stats.TotalWorkedSec < 0 {
			stats.TotalWorkedSec = 0
		}

		var maxSessionNumber int
		if err := tx.Model(&models.Session{}).
			Where("user_id = ? AND local_date = ?", userID, session.LocalDate).
			Select("COALESCE(MAX(session_number), 0)").
			Scan(&maxSessionNumber).Error; err != nil {
			return err
		}
		stats.TotalSessions = maxSessionNumber

		return tx.Save(&stats).Error
	})

	if err != nil {
		switch {
		case errors.Is(err, gorm.ErrRecordNotFound):
			respondError(c, http.StatusNotFound, "session not found")
		case errors.Is(err, errSessionNotCancelable):
			respondError(c, http.StatusBadRequest, "only unresolved ended sessions can be canceled")
		default:
			respondError(c, http.StatusInternalServerError, "could not cancel session reflection")
		}
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"canceled":  true,
		"sessionId": sessionID,
	})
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

	loadPendingReflections := func() ([]models.Session, error) {
		var pending []models.Session
		err := h.DB.Preload("Tasks").Preload("Updates").Preload("Reflection").
			Joins("LEFT JOIN session_reflections ON session_reflections.session_id = sessions.id").
			Where("sessions.user_id = ? AND sessions.status = ? AND session_reflections.session_id IS NULL",
				userID, string(models.SessionStatusEnded)).
			Order("sessions.start_time DESC").
			Limit(100).
			Find(&pending).Error
		return pending, err
	}

	var stats models.DayStats
	if err := h.DB.Where("user_id = ? AND local_date = ?", userID, date).First(&stats).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			pendingReflections, err := loadPendingReflections()
			if err != nil {
				respondError(c, http.StatusInternalServerError, "db error fetching pending reflections")
				return
			}

			h.enrichSessionsWithCollaborators(pendingReflections)
			c.JSON(http.StatusOK, gin.H{
				"stats":              nil,
				"sessions":           []models.Session{},
				"pendingReflections": pendingReflections,
			})
			return
		} else {
			respondError(c, http.StatusInternalServerError, "db error")
			return
		}
	}

	var sessions []models.Session
	if err := h.DB.Preload("Tasks").Preload("Updates").Preload("Reflection").
		Where("user_id = ? AND local_date = ?", userID, date).
		Order("session_number ASC").Find(&sessions).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error fetching sessions")
		return
	}

	h.enrichSessionsWithCollaborators(sessions)

	pendingReflections, err := loadPendingReflections()
	if err != nil {
		respondError(c, http.StatusInternalServerError, "db error fetching pending reflections")
		return
	}
	h.enrichSessionsWithCollaborators(pendingReflections)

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

	h.enrichSessionsWithCollaborators(sessions)

	c.JSON(http.StatusOK, sessions)
}

// GetUserReflectionDays returns recent dates where a user has saved reflections.
// GET /users/:userId/reflection-days
func (h *Handler) GetUserReflectionDays(c *gin.Context) {
	userID := c.Param("userId")
	limit := 180
	if raw := c.Query("limit"); raw != "" {
		parsed, err := strconv.Atoi(raw)
		if err != nil {
			respondError(c, http.StatusBadRequest, "invalid limit")
			return
		}
		if parsed > 0 {
			limit = parsed
		}
	}
	if limit > 365 {
		limit = 365
	}

	type reflectionDay struct {
		LocalDate       string `json:"localDate"`
		ReflectionCount int64  `json:"reflectionCount"`
		SessionCount    int64  `json:"sessionCount"`
	}

	var days []reflectionDay
	if err := h.DB.Table("sessions").
		Select("sessions.local_date, COUNT(session_reflections.session_id) as reflection_count, COUNT(DISTINCT sessions.id) as session_count").
		Joins("JOIN session_reflections ON session_reflections.session_id = sessions.id").
		Where("sessions.user_id = ? AND sessions.status = ?", userID, string(models.SessionStatusEnded)).
		Group("sessions.local_date").
		Order("sessions.local_date DESC").
		Limit(limit).
		Scan(&days).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}

	c.JSON(http.StatusOK, gin.H{"days": days})
}

func (h *Handler) enrichSessionsWithCollaborators(sessions []models.Session) {
	collabIDsMap := make(map[string]bool)
	for _, s := range sessions {
		if s.Reflection != nil {
			if len(s.Reflection.Collaborators) > 0 {
				var ids []string
				if err := json.Unmarshal(s.Reflection.Collaborators, &ids); err == nil {
					for _, id := range ids {
						collabIDsMap[id] = true
					}
				}
			}
			if s.Reflection.WaitingOnMemberID != nil && *s.Reflection.WaitingOnMemberID != "" {
				collabIDsMap[*s.Reflection.WaitingOnMemberID] = true
			}
		}
	}

	if len(collabIDsMap) == 0 {
		return
	}

	var ids []string
	for id := range collabIDsMap {
		ids = append(ids, id)
	}

	var users []models.User
	if err := h.DB.Where("id IN ?", ids).Find(&users).Error; err != nil {
		return
	}

	userMap := make(map[string]models.User)
	for _, u := range users {
		userMap[u.ID] = u
	}

	for i := range sessions {
		if sessions[i].Reflection != nil {
			if len(sessions[i].Reflection.Collaborators) > 0 {
				var ids []string
				if err := json.Unmarshal(sessions[i].Reflection.Collaborators, &ids); err == nil {
					for _, id := range ids {
						if u, ok := userMap[id]; ok {
							sessions[i].Reflection.CollaboratorDetails = append(sessions[i].Reflection.CollaboratorDetails, u)
						}
					}
				}
			}
			if sessions[i].Reflection.WaitingOnMemberID != nil && *sessions[i].Reflection.WaitingOnMemberID != "" {
				if u, ok := userMap[*sessions[i].Reflection.WaitingOnMemberID]; ok {
					sessions[i].Reflection.WaitingOnMemberDetails = &u
				}
			}
		}
	}
}

func (h *Handler) endSessionInternal(tx *gorm.DB, session *models.Session, now time.Time) error {
	if session.Status == models.SessionStatusEnded {
		return nil
	}

	var duration int64
	if session.Status == models.SessionStatusActive {
		duration = int64(now.Sub(session.LastActiveAt).Seconds())
		session.TotalDurationSec += duration
	}

	session.Status = models.SessionStatusEnded
	session.EndTime = &now

	if err := tx.Save(session).Error; err != nil {
		return err
	}

	// Update last SessionTask if active
	if duration > 0 {
		var lastTask models.SessionTask
		if err := tx.Where("session_id = ?", session.ID).Order("created_at desc").First(&lastTask).Error; err == nil {
			lastTask.DurationSeconds += duration
			if err := tx.Save(&lastTask).Error; err != nil {
				return err
			}
		}
	}

	// Update day stats
	var stats models.DayStats
	if err := tx.Where("user_id = ? AND local_date = ?", session.UserID, session.LocalDate).First(&stats).Error; err == nil {
		stats.TotalWorkedSec += session.TotalDurationSec
		if err := tx.Save(&stats).Error; err != nil {
			return err
		}
	}

	return nil
}

func (h *Handler) autoEndActiveDays(userID string, tx *gorm.DB) error {
	var activeStats []models.DayStats
	if err := tx.Where("user_id = ? AND end_of_day_at IS NULL", userID).Find(&activeStats).Error; err != nil {
		return err
	}

	now := time.Now()
	for i := range activeStats {
		activeStats[i].EndOfDayAt = &now
		if err := tx.Save(&activeStats[i]).Error; err != nil {
			return err
		}

		// Also end any active/paused sessions for this day
		var sessions []models.Session
		if err := tx.Where("user_id = ? AND local_date = ? AND status IN ?", userID, activeStats[i].LocalDate, []string{string(models.SessionStatusActive), string(models.SessionStatusPaused)}).Find(&sessions).Error; err == nil {
			for j := range sessions {
				if err := h.endSessionInternal(tx, &sessions[j], now); err != nil {
					return err
				}
			}
		}
	}
	return nil
}

func (h *Handler) cleanupStaleDays(userID string, tx *gorm.DB) error {
	var staleStats []models.DayStats
	// Find days started more than 24 hours ago that haven't ended
	if err := tx.Where("user_id = ? AND end_of_day_at IS NULL AND good_morning_at < ?", userID, time.Now().Add(-24*time.Hour)).Find(&staleStats).Error; err != nil {
		return err
	}

	now := time.Now()
	for i := range staleStats {
		staleStats[i].EndOfDayAt = &now
		if err := tx.Save(&staleStats[i]).Error; err != nil {
			return err
		}

		// Also end any active/paused sessions for this day
		var sessions []models.Session
		if err := tx.Where("user_id = ? AND local_date = ? AND status IN ?", userID, staleStats[i].LocalDate, []string{string(models.SessionStatusActive), string(models.SessionStatusPaused)}).Find(&sessions).Error; err == nil {
			for j := range sessions {
				if err := h.endSessionInternal(tx, &sessions[j], now); err != nil {
					return err
				}
			}
		}
	}
	return nil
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

// GetTeamActivityTracking returns detailed time tracking data for all team members
// GET /me/team-tracking
func (h *Handler) GetTeamActivityTracking(c *gin.Context) {
	teamID := c.GetString("team.id")

	// Get current month boundaries
	now := time.Now()
	year, month, _ := now.Date()
	firstOfMonth := time.Date(year, month, 1, 0, 0, 0, 0, time.UTC)
	lastOfMonth := firstOfMonth.AddDate(0, 1, 0).Add(-time.Second)

	// Fetch team members
	var members []models.TeamMember
	if err := h.DB.Where("team_id = ?", teamID).Find(&members).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}

	userIDs := make([]string, len(members))
	for i, m := range members {
		userIDs[i] = m.UserID
	}

	// Fetch users (for avatars and last authed)
	var users []models.User
	h.DB.Where("id IN ?", userIDs).Find(&users)
	userBaseMap := make(map[string]models.User)
	for _, u := range users {
		userBaseMap[u.ID] = u
	}

	// Fetch active/paused sessions
	var activeSessions []models.Session
	h.DB.Where("user_id IN ? AND status IN ?", userIDs, []string{"active", "paused"}).Find(&activeSessions)
	sessionMap := make(map[string]models.Session)
	for _, s := range activeSessions {
		sessionMap[s.UserID] = s
	}

	// Fetch DayStats for the current month
	var allStats []models.DayStats
	h.DB.Where("user_id IN ? AND local_date >= ? AND local_date <= ?",
		userIDs, firstOfMonth.Format("2006-01-02"), lastOfMonth.Format("2006-01-02")).
		Find(&allStats)

	// Fetch Upload counts per day per user for the month
	type UserDayCount struct {
		UserID string
		Day    int
		Count  int64
	}

	dbName := h.DB.Dialector.Name()
	var uploadDaySQL, viewDaySQL string
	if dbName == "postgres" {
		uploadDaySQL = "EXTRACT(DAY FROM created_at)::INTEGER as day"
		viewDaySQL = "EXTRACT(DAY FROM video_views.created_at)::INTEGER as day"
	} else {
		uploadDaySQL = "CAST(strftime('%d', created_at) AS INTEGER) as day"
		viewDaySQL = "CAST(strftime('%d', video_views.created_at) AS INTEGER) as day"
	}

	var uploadResults []UserDayCount
	h.DB.Model(&models.Video{}).
		Select("uploaded_by_id as user_id, "+uploadDaySQL+", COUNT(*) as count").
		Where("team_id = ? AND uploaded_by_id IN ? AND created_at >= ? AND created_at <= ?",
			teamID, userIDs, firstOfMonth, lastOfMonth).
		Group("user_id, day").
		Scan(&uploadResults)

	var viewResults []UserDayCount
	h.DB.Table("video_views").
		Select("video_views.user_id, "+viewDaySQL+", COUNT(*) as count").
		Joins("JOIN videos ON video_views.video_id = videos.id").
		Where("videos.team_id = ? AND video_views.user_id IN ? AND video_views.created_at >= ? AND video_views.created_at <= ?",
			teamID, userIDs, firstOfMonth, lastOfMonth).
		Group("video_views.user_id, day").
		Scan(&viewResults)

	// Fetch last ended session for each user to determine offline lastActiveAt
	type LastSession struct {
		UserID  string
		EndTime *time.Time
	}
	var lastSessions []LastSession
	h.DB.Model(&models.Session{}).
		Select("user_id, MAX(end_time) as end_time").
		Where("user_id IN ? AND status = 'ended'", userIDs).
		Group("user_id").
		Scan(&lastSessions)
	lastSessionMap := make(map[string]*time.Time)
	for _, ls := range lastSessions {
		lastSessionMap[ls.UserID] = ls.EndTime
	}

	// Fetch users currently in active calls
	type ActiveParticipant struct {
		UserID string
	}
	var activeMeetingParticipants []ActiveParticipant
	h.DB.Table("call_participants").
		Select("call_participants.user_id").
		Joins("JOIN calls ON call_participants.call_id = calls.id").
		Where("calls.status = 'active' AND call_participants.left_at IS NULL AND call_participants.user_id IN ?", userIDs).
		Scan(&activeMeetingParticipants)

	inMeetingMap := make(map[string]bool)
	for _, ap := range activeMeetingParticipants {
		inMeetingMap[ap.UserID] = true
	}

	// Build response structures
	type DayTrackingInfo struct {
		TotalWorkedSec int64      `json:"totalWorkedSec"`
		Sessions       int        `json:"sessions"`
		Uploads        int        `json:"uploads"`
		Views          int        `json:"views"`
		GMTime         *time.Time `json:"gmTime"`
		EndOfDayAt     *time.Time `json:"endOfDayAt"`
	}

	type UserTrackingInfo struct {
		UserID       string                  `json:"userId"`
		Name         string                  `json:"name"`
		AvatarURL    string                  `json:"avatarUrl"`
		Status       string                  `json:"status"` // active, paused, offline
		InMeeting    bool                    `json:"inMeeting"`
		LastActiveAt *time.Time              `json:"lastActiveAt"`
		MonthlyStats map[int]DayTrackingInfo `json:"monthlyStats"`
	}

	response := make([]UserTrackingInfo, 0, len(members))
	for _, member := range members {
		u := userBaseMap[member.UserID]
		avatar := ""
		if u.AvatarURL != nil {
			avatar = *u.AvatarURL
		}

		name := member.Name
		if member.Name == member.Email {
			name = h.getUserName(member.UserID)
		}

		info := UserTrackingInfo{
			UserID:       member.UserID,
			Name:         name,
			AvatarURL:    avatar,
			InMeeting:    inMeetingMap[member.UserID],
			MonthlyStats: make(map[int]DayTrackingInfo),
		}

		// Status and LastActiveAt
		if s, active := sessionMap[member.UserID]; active {
			info.Status = string(s.Status)
			info.LastActiveAt = &now // Ongoing or paused is considered active "nowish" for the card
		} else {
			info.Status = "offline"
			lastActive := u.LastAuthedAt
			if lastEnd := lastSessionMap[member.UserID]; lastEnd != nil {
				if lastActive == nil || lastEnd.After(*lastActive) {
					lastActive = lastEnd
				}
			}
			info.LastActiveAt = lastActive
		}

		// Populate monthly stats from DayStats
		for _, stat := range allStats {
			if stat.UserID == member.UserID {
				t, _ := time.Parse("2006-01-02", stat.LocalDate)
				day := t.Day()
				dInfo := info.MonthlyStats[day]
				dInfo.TotalWorkedSec = stat.TotalWorkedSec
				dInfo.Sessions = stat.TotalSessions
				dInfo.GMTime = &stat.GoodMorningAt
				dInfo.EndOfDayAt = stat.EndOfDayAt
				info.MonthlyStats[day] = dInfo
			}
		}

		// Add current session duration to today's stats if active
		todayStr := now.Format("2006-01-02")
		if s, active := sessionMap[member.UserID]; active && s.LocalDate == todayStr {
			day := now.Day()
			dInfo := info.MonthlyStats[day]

			duration := int64(0)
			if s.Status == models.SessionStatusActive {
				duration = int64(now.Sub(s.LastActiveAt).Seconds())
			}
			dInfo.TotalWorkedSec += (s.TotalDurationSec + duration)
			// TotalSessions is already updated in DB when session starts
			info.MonthlyStats[day] = dInfo
		}

		// Populate uploads
		for _, res := range uploadResults {
			if res.UserID == member.UserID {
				dInfo := info.MonthlyStats[res.Day]
				dInfo.Uploads = int(res.Count)
				info.MonthlyStats[res.Day] = dInfo
			}
		}

		// Populate views
		for _, res := range viewResults {
			if res.UserID == member.UserID {
				dInfo := info.MonthlyStats[res.Day]
				dInfo.Views = int(res.Count)
				info.MonthlyStats[res.Day] = dInfo
			}
		}

		response = append(response, info)
	}

	c.JSON(http.StatusOK, gin.H{
		"year":  year,
		"month": month,
		"users": response,
	})
}

// GetUserStats returns summary stats for a user (Today, Week, Month, All Time)
// GET /users/:userId/stats
func (h *Handler) GetUserStats(c *gin.Context) {
	userId := c.Param("userId")
	dateStr := c.Query("date") // YYYY-MM-DD
	if dateStr == "" {
		dateStr = time.Now().Format("2006-01-02")
	}

	targetDate, err := time.Parse("2006-01-02", dateStr)
	if err != nil {
		respondError(c, http.StatusBadRequest, "invalid date format")
		return
	}

	// Calculate boundaries
	startOfWeek := targetDate.AddDate(0, 0, -int(targetDate.Weekday()))
	lastWeekStart := startOfWeek.AddDate(0, 0, -7)
	lastWeekEnd := startOfWeek.Add(-time.Second)

	startOfMonth := time.Date(targetDate.Year(), targetDate.Month(), 1, 0, 0, 0, 0, time.UTC)
	lastMonthStart := startOfMonth.AddDate(0, -1, 0)
	lastMonthEnd := startOfMonth.Add(-time.Second)

	var stats struct {
		Today struct {
			TotalSeconds int64 `json:"totalSeconds"`
			Sessions     int   `json:"sessions"`
			Target       int   `json:"target"`
		} `json:"today"`
		ThisWeek struct {
			TotalSeconds int64   `json:"totalSeconds"`
			LastWeek     int64   `json:"lastWeekSeconds"`
			VsLastWeek   float64 `json:"vsLastWeek"`
		} `json:"thisWeek"`
		ThisMonth struct {
			TotalSeconds int64   `json:"totalSeconds"`
			LastMonth    int64   `json:"lastMonthSeconds"`
			VsLastMonth  float64 `json:"vsLastMonth"`
		} `json:"thisMonth"`
		AllTime struct {
			TotalSeconds int64 `json:"totalSeconds"`
		} `json:"allTime"`
	}

	stats.Today.Target = 4 // Default target

	// Query DayStats
	var todayStats models.DayStats
	h.DB.Where("user_id = ? AND local_date = ?", userId, dateStr).First(&todayStats)
	stats.Today.TotalSeconds = todayStats.TotalWorkedSec
	stats.Today.Sessions = todayStats.TotalSessions

	// This Week
	h.DB.Model(&models.DayStats{}).
		Where("user_id = ? AND local_date >= ? AND local_date <= ?",
			userId, startOfWeek.Format("2006-01-02"), targetDate.Format("2006-01-02")).
		Select("COALESCE(SUM(total_worked_sec), 0)").Scan(&stats.ThisWeek.TotalSeconds)

	h.DB.Model(&models.DayStats{}).
		Where("user_id = ? AND local_date >= ? AND local_date <= ?",
			userId, lastWeekStart.Format("2006-01-02"), lastWeekEnd.Format("2006-01-02")).
		Select("COALESCE(SUM(total_worked_sec), 0)").Scan(&stats.ThisWeek.LastWeek)

	if stats.ThisWeek.LastWeek > 0 {
		stats.ThisWeek.VsLastWeek = float64(stats.ThisWeek.TotalSeconds-stats.ThisWeek.LastWeek) / float64(stats.ThisWeek.LastWeek) * 100
	}

	// This Month
	h.DB.Model(&models.DayStats{}).
		Where("user_id = ? AND local_date >= ? AND local_date <= ?",
			userId, startOfMonth.Format("2006-01-02"), targetDate.Format("2006-01-02")).
		Select("COALESCE(SUM(total_worked_sec), 0)").Scan(&stats.ThisMonth.TotalSeconds)

	h.DB.Model(&models.DayStats{}).
		Where("user_id = ? AND local_date >= ? AND local_date <= ?",
			userId, lastMonthStart.Format("2006-01-02"), lastMonthEnd.Format("2006-01-02")).
		Select("COALESCE(SUM(total_worked_sec), 0)").Scan(&stats.ThisMonth.LastMonth)

	if stats.ThisMonth.LastMonth > 0 {
		stats.ThisMonth.VsLastMonth = float64(stats.ThisMonth.TotalSeconds-stats.ThisMonth.LastMonth) / float64(stats.ThisMonth.LastMonth) * 100
	}

	// All Time
	h.DB.Model(&models.DayStats{}).
		Where("user_id = ?", userId).
		Select("SUM(total_worked_sec)").Scan(&stats.AllTime.TotalSeconds)

	c.JSON(http.StatusOK, stats)
}

// GetReflectionTasks returns tasks associated with the session that owns this reflection video
// GET /videos/:id/reflection-tasks
func (h *Handler) GetReflectionTasks(c *gin.Context) {
	videoID := c.Param("id")

	var reflection models.SessionReflection
	if err := h.DB.Where("video_id = ?", videoID).First(&reflection).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			c.JSON(http.StatusOK, []models.SessionTask{})
			return
		}
		respondError(c, http.StatusInternalServerError, "db error fetching reflection")
		return
	}

	var tasks []models.SessionTask
	if err := h.DB.Where("session_id = ?", reflection.SessionID).Order("created_at asc").Find(&tasks).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error fetching tasks")
		return
	}

	c.JSON(http.StatusOK, tasks)
}

// AddReflectionTask links an existing task to the reflection session
// POST /videos/:id/reflection-tasks
func (h *Handler) AddReflectionTask(c *gin.Context) {
	videoID := c.Param("id")
	userID := c.GetString("user.subject")

	var req struct {
		TaskID      uint   `json:"taskId" binding:"required"`
		ProjectSlug string `json:"projectSlug" binding:"required"`
		TaskNumber  int64  `json:"taskNumber" binding:"required"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		respondError(c, http.StatusBadRequest, "invalid request")
		return
	}

	var reflection models.SessionReflection
	if err := h.DB.Where("video_id = ?", videoID).First(&reflection).Error; err != nil {
		respondError(c, http.StatusNotFound, "reflection not found")
		return
	}

	var task models.Task
	if err := h.DB.Select("title", "progress", "state").First(&task, req.TaskID).Error; err != nil {
		respondError(c, http.StatusNotFound, "task not found")
		return
	}

	st := models.SessionTask{
		SessionID:   reflection.SessionID,
		TaskID:      req.TaskID,
		ProjectSlug: req.ProjectSlug,
		TaskNumber:  req.TaskNumber,
		TaskTitle:   task.Title,
		Progress:    task.Progress,
		State:       task.State,
		UserName:    h.getUserName(userID),
	}

	if err := h.DB.Create(&st).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "could not add task to reflection")
		return
	}

	c.JSON(http.StatusCreated, st)
}

// UpdateReflectionTask updates progress/state of a linked task
// PATCH /videos/:id/reflection-tasks/:taskId
func (h *Handler) UpdateReflectionTask(c *gin.Context) {
	videoID := c.Param("id")
	sessionTaskID := c.Param("taskId") // This is the ID of the SessionTask record

	var req struct {
		Progress int    `json:"progress"`
		State    string `json:"state"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		respondError(c, http.StatusBadRequest, "invalid request")
		return
	}

	var reflection models.SessionReflection
	if err := h.DB.Where("video_id = ?", videoID).First(&reflection).Error; err != nil {
		respondError(c, http.StatusNotFound, "reflection not found")
		return
	}

	var st models.SessionTask
	if err := h.DB.Where("id = ? AND session_id = ?", sessionTaskID, reflection.SessionID).First(&st).Error; err != nil {
		respondError(c, http.StatusNotFound, "task not found in this reflection")
		return
	}

	err := h.DB.Transaction(func(tx *gorm.DB) error {
		updates := make(map[string]interface{})
		if req.Progress != 0 {
			st.Progress = req.Progress
			updates["progress"] = req.Progress
		}
		if req.State != "" {
			st.State = req.State
			updates["state"] = req.State
		}

		if len(updates) > 0 {
			if err := tx.Save(&st).Error; err != nil {
				return err
			}
			// Also update the main task
			if err := tx.Model(&models.Task{}).Where("id = ?", st.TaskID).Updates(updates).Error; err != nil {
				return err
			}
		}
		return nil
	})

	if err != nil {
		respondError(c, http.StatusInternalServerError, "could not update task")
		return
	}

	c.JSON(http.StatusOK, st)
}

// UnlinkReflectionTask removes a task from the reflection session
// DELETE /videos/:id/reflection-tasks/:taskId
func (h *Handler) UnlinkReflectionTask(c *gin.Context) {
	videoID := c.Param("id")
	sessionTaskID := c.Param("taskId")

	var reflection models.SessionReflection
	if err := h.DB.Where("video_id = ?", videoID).First(&reflection).Error; err != nil {
		respondError(c, http.StatusNotFound, "reflection not found")
		return
	}

	if err := h.DB.Where("id = ? AND session_id = ?", sessionTaskID, reflection.SessionID).Delete(&models.SessionTask{}).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "could not unlink task")
		return
	}

	c.Status(http.StatusNoContent)
}
