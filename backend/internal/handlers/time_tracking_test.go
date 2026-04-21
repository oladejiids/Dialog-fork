package handlers

import (
	"bytes"
	"encoding/json"
	"math"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/gin-gonic/gin"
)

func TestUpdateSessionTargetsSpecificTaskAndLogsActivity(t *testing.T) {
	db, h, r := setup(t)

	user := models.User{
		ID:    "user-1",
		Name:  "Test User",
		Email: "user@example.com",
	}
	if err := db.Create(&user).Error; err != nil {
		t.Fatalf("create user: %v", err)
	}

	session := models.Session{
		UserID:        user.ID,
		TeamID:        "team-1",
		StartTime:     time.Now().Add(-2 * time.Hour),
		LastActiveAt:  time.Now().Add(-1 * time.Hour),
		Status:        models.SessionStatusPaused,
		SessionNumber: 1,
		LocalDate:     "2026-04-06",
	}
	if err := db.Create(&session).Error; err != nil {
		t.Fatalf("create session: %v", err)
	}

	task1 := models.Task{
		TeamID:      "team-1",
		ProjectSlug: "proj",
		Number:      1,
		Title:       "Task One",
		State:       "In Progress",
		Progress:    10,
		CreatedBy:   user.ID,
	}
	task2 := models.Task{
		TeamID:      "team-1",
		ProjectSlug: "proj",
		Number:      2,
		Title:       "Task Two",
		State:       "In Progress",
		Progress:    20,
		CreatedBy:   user.ID,
	}
	if err := db.Create(&task1).Error; err != nil {
		t.Fatalf("create task1: %v", err)
	}
	if err := db.Create(&task2).Error; err != nil {
		t.Fatalf("create task2: %v", err)
	}

	sessionTask1 := models.SessionTask{
		SessionID:   session.ID,
		TaskID:      task1.ID,
		ProjectSlug: "proj",
		TaskNumber:  1,
		TaskTitle:   task1.Title,
		Progress:    10,
		State:       "In Progress",
		UserName:    user.Name,
	}
	sessionTask2 := models.SessionTask{
		SessionID:   session.ID,
		TaskID:      task2.ID,
		ProjectSlug: "proj",
		TaskNumber:  2,
		TaskTitle:   task2.Title,
		Progress:    20,
		State:       "In Progress",
		UserName:    user.Name,
	}
	if err := db.Create(&sessionTask1).Error; err != nil {
		t.Fatalf("create sessionTask1: %v", err)
	}
	if err := db.Create(&sessionTask2).Error; err != nil {
		t.Fatalf("create sessionTask2: %v", err)
	}

	r.PATCH("/sessions/:id/update", func(c *gin.Context) {
		c.Set("user.subject", user.ID)
		c.Set("user.name", user.Name)
		c.Set("user.email", user.Email)
		h.UpdateSession(c)
	})

	body := map[string]any{
		"updateType":    "progress",
		"sessionTaskID": sessionTask1.ID,
		"progress":      55,
	}
	payload, _ := json.Marshal(body)

	w := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodPatch, "/sessions/"+session.ID.String()+"/update", bytes.NewReader(payload))
	req.Header.Set("Content-Type", "application/json")
	r.ServeHTTP(w, req)

	if w.Code != http.StatusNoContent {
		t.Fatalf("expected 204, got %d: %s", w.Code, w.Body.String())
	}

	var updatedTask1 models.Task
	var updatedTask2 models.Task
	if err := db.First(&updatedTask1, task1.ID).Error; err != nil {
		t.Fatalf("load task1: %v", err)
	}
	if err := db.First(&updatedTask2, task2.ID).Error; err != nil {
		t.Fatalf("load task2: %v", err)
	}
	if updatedTask1.Progress != 55 {
		t.Fatalf("expected task1 progress 55, got %d", updatedTask1.Progress)
	}
	if updatedTask2.Progress != 20 {
		t.Fatalf("expected task2 progress unchanged at 20, got %d", updatedTask2.Progress)
	}

	var updatedSessionTask1 models.SessionTask
	var updatedSessionTask2 models.SessionTask
	if err := db.First(&updatedSessionTask1, sessionTask1.ID).Error; err != nil {
		t.Fatalf("load sessionTask1: %v", err)
	}
	if err := db.First(&updatedSessionTask2, sessionTask2.ID).Error; err != nil {
		t.Fatalf("load sessionTask2: %v", err)
	}
	if updatedSessionTask1.Progress != 55 {
		t.Fatalf("expected sessionTask1 progress 55, got %d", updatedSessionTask1.Progress)
	}
	if updatedSessionTask2.Progress != 20 {
		t.Fatalf("expected sessionTask2 progress unchanged at 20, got %d", updatedSessionTask2.Progress)
	}

	var activities []models.TaskActivity
	if err := db.Where("task_id = ?", task1.ID).Order("created_at asc").Find(&activities).Error; err != nil {
		t.Fatalf("load task activities: %v", err)
	}
	if len(activities) != 1 {
		t.Fatalf("expected 1 activity entry for task1, got %d", len(activities))
	}
	if activities[0].Type != models.TaskActivityTypeProgressUpdated {
		t.Fatalf("expected progress_updated activity, got %s", activities[0].Type)
	}
	if activities[0].OldValue != "10%" || activities[0].NewValue != "55%" {
		t.Fatalf("unexpected progress activity values old=%q new=%q", activities[0].OldValue, activities[0].NewValue)
	}
}

func TestUpdateSessionSwitchTaskSetsInProgressAndLogsActivity(t *testing.T) {
	db, h, r := setup(t)

	user := models.User{
		ID:    "user-switch-1",
		Name:  "Switch User",
		Email: "switch@example.com",
	}
	if err := db.Create(&user).Error; err != nil {
		t.Fatalf("create user: %v", err)
	}

	session := models.Session{
		UserID:        user.ID,
		TeamID:        "team-switch-1",
		StartTime:     time.Now().Add(-2 * time.Hour),
		LastActiveAt:  time.Now().Add(-1 * time.Hour),
		Status:        models.SessionStatusPaused,
		SessionNumber: 1,
		LocalDate:     "2026-04-10",
	}
	if err := db.Create(&session).Error; err != nil {
		t.Fatalf("create session: %v", err)
	}

	currentTask := models.Task{
		TeamID:      "team-switch-1",
		ProjectSlug: "proj",
		Number:      1,
		Title:       "Current Task",
		State:       "In Progress",
		Progress:    30,
		CreatedBy:   user.ID,
	}
	switchTask := models.Task{
		TeamID:      "team-switch-1",
		ProjectSlug: "proj",
		Number:      2,
		Title:       "Switch Target",
		State:       "Todo",
		Progress:    0,
		CreatedBy:   user.ID,
	}
	if err := db.Create(&currentTask).Error; err != nil {
		t.Fatalf("create current task: %v", err)
	}
	if err := db.Create(&switchTask).Error; err != nil {
		t.Fatalf("create switch task: %v", err)
	}

	sessionTask := models.SessionTask{
		SessionID:   session.ID,
		TaskID:      currentTask.ID,
		ProjectSlug: currentTask.ProjectSlug,
		TaskNumber:  currentTask.Number,
		TaskTitle:   currentTask.Title,
		Progress:    currentTask.Progress,
		State:       currentTask.State,
		UserName:    user.Name,
	}
	if err := db.Create(&sessionTask).Error; err != nil {
		t.Fatalf("create session task: %v", err)
	}

	r.PATCH("/sessions/:id/update", func(c *gin.Context) {
		c.Set("user.subject", user.ID)
		c.Set("user.name", user.Name)
		c.Set("user.email", user.Email)
		h.UpdateSession(c)
	})

	body := map[string]any{
		"updateType":  "text",
		"content":     "switching task",
		"newTaskID":   switchTask.ID,
		"projectSlug": switchTask.ProjectSlug,
		"taskNumber":  switchTask.Number,
	}
	payload, _ := json.Marshal(body)

	w := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodPatch, "/sessions/"+session.ID.String()+"/update", bytes.NewReader(payload))
	req.Header.Set("Content-Type", "application/json")
	r.ServeHTTP(w, req)

	if w.Code != http.StatusNoContent {
		t.Fatalf("expected 204, got %d: %s", w.Code, w.Body.String())
	}

	var updatedSwitchTask models.Task
	if err := db.First(&updatedSwitchTask, switchTask.ID).Error; err != nil {
		t.Fatalf("load switched task: %v", err)
	}
	if updatedSwitchTask.State != "In Progress" {
		t.Fatalf("expected switched task state In Progress, got %q", updatedSwitchTask.State)
	}

	var appendedSessionTask models.SessionTask
	if err := db.Where("session_id = ? AND task_id = ?", session.ID, switchTask.ID).Order("id desc").First(&appendedSessionTask).Error; err != nil {
		t.Fatalf("load appended session task: %v", err)
	}
	if appendedSessionTask.State != "In Progress" {
		t.Fatalf("expected appended session task state In Progress, got %q", appendedSessionTask.State)
	}

	var activities []models.TaskActivity
	if err := db.Where("task_id = ?", switchTask.ID).Order("created_at asc").Find(&activities).Error; err != nil {
		t.Fatalf("load task activities: %v", err)
	}
	if len(activities) != 1 {
		t.Fatalf("expected 1 activity entry for switch task, got %d", len(activities))
	}
	if activities[0].Type != models.TaskActivityTypeStateChanged {
		t.Fatalf("expected state_changed activity, got %s", activities[0].Type)
	}
	if activities[0].OldValue != "Todo" || activities[0].NewValue != "In Progress" {
		t.Fatalf("unexpected state activity values old=%q new=%q", activities[0].OldValue, activities[0].NewValue)
	}
}

func TestGetDayStatsIncludesCarryOverPendingReflection(t *testing.T) {
	db, h, r := setup(t)

	userID := "user-carryover"
	if err := db.Create(&models.User{ID: userID, Name: "Carry Over"}).Error; err != nil {
		t.Fatalf("create user: %v", err)
	}

	today := "2026-04-07"
	yesterday := "2026-04-06"

	if err := db.Create(&models.DayStats{
		UserID:        userID,
		LocalDate:     yesterday,
		GoodMorningAt: time.Now().Add(-30 * time.Hour),
		TotalSessions: 1,
	}).Error; err != nil {
		t.Fatalf("create yesterday stats: %v", err)
	}
	if err := db.Create(&models.DayStats{
		UserID:        userID,
		LocalDate:     today,
		GoodMorningAt: time.Now().Add(-1 * time.Hour),
		TotalSessions: 0,
	}).Error; err != nil {
		t.Fatalf("create today stats: %v", err)
	}

	endedAt := time.Now().Add(-20 * time.Hour)
	session := models.Session{
		UserID:           userID,
		TeamID:           "team-1",
		StartTime:        time.Now().Add(-22 * time.Hour),
		LastActiveAt:     time.Now().Add(-21 * time.Hour),
		EndTime:          &endedAt,
		TotalDurationSec: 3600,
		Status:           models.SessionStatusEnded,
		SessionNumber:    1,
		LocalDate:        yesterday,
	}
	if err := db.Create(&session).Error; err != nil {
		t.Fatalf("create session: %v", err)
	}

	r.GET("/me/day-stats", func(c *gin.Context) {
		c.Set("user.subject", userID)
		h.GetMyDayStats(c)
	})

	w := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "/me/day-stats?date="+today, nil)
	r.ServeHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", w.Code, w.Body.String())
	}

	var resp struct {
		PendingReflections []models.Session `json:"pendingReflections"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &resp); err != nil {
		t.Fatalf("unmarshal response: %v", err)
	}

	if len(resp.PendingReflections) == 0 {
		t.Fatalf("expected carry-over pending reflection, got none")
	}
	if resp.PendingReflections[0].ID != session.ID {
		t.Fatalf("expected pending reflection session %s, got %s", session.ID, resp.PendingReflections[0].ID)
	}
}

func TestGetDayStatsReturnsMultiplePendingReflectionsAcrossDates(t *testing.T) {
	db, h, r := setup(t)

	userID := "user-pending-list"
	if err := db.Create(&models.User{ID: userID, Name: "Pending List"}).Error; err != nil {
		t.Fatalf("create user: %v", err)
	}

	today := "2026-04-09"
	if err := db.Create(&models.DayStats{
		UserID:        userID,
		LocalDate:     today,
		GoodMorningAt: time.Now().Add(-1 * time.Hour),
		TotalSessions: 0,
	}).Error; err != nil {
		t.Fatalf("create today stats: %v", err)
	}

	firstEndedAt := time.Now().Add(-48 * time.Hour)
	first := models.Session{
		UserID:           userID,
		TeamID:           "team-1",
		StartTime:        time.Now().Add(-49 * time.Hour),
		LastActiveAt:     time.Now().Add(-49*time.Hour + 20*time.Minute),
		EndTime:          &firstEndedAt,
		TotalDurationSec: 1200,
		Status:           models.SessionStatusEnded,
		SessionNumber:    2,
		LocalDate:        "2026-04-07",
	}
	if err := db.Create(&first).Error; err != nil {
		t.Fatalf("create first session: %v", err)
	}

	secondEndedAt := time.Now().Add(-24 * time.Hour)
	second := models.Session{
		UserID:           userID,
		TeamID:           "team-1",
		StartTime:        time.Now().Add(-25 * time.Hour),
		LastActiveAt:     time.Now().Add(-25*time.Hour + 15*time.Minute),
		EndTime:          &secondEndedAt,
		TotalDurationSec: 900,
		Status:           models.SessionStatusEnded,
		SessionNumber:    1,
		LocalDate:        "2026-04-08",
	}
	if err := db.Create(&second).Error; err != nil {
		t.Fatalf("create second session: %v", err)
	}

	r.GET("/me/day-stats", func(c *gin.Context) {
		c.Set("user.subject", userID)
		h.GetMyDayStats(c)
	})

	w := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "/me/day-stats?date="+today, nil)
	r.ServeHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", w.Code, w.Body.String())
	}

	var resp struct {
		PendingReflections []models.Session `json:"pendingReflections"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &resp); err != nil {
		t.Fatalf("unmarshal response: %v", err)
	}

	if len(resp.PendingReflections) < 2 {
		t.Fatalf("expected at least 2 pending reflections, got %d", len(resp.PendingReflections))
	}

	foundFirst := false
	foundSecond := false
	for _, s := range resp.PendingReflections {
		if s.ID == first.ID {
			foundFirst = true
		}
		if s.ID == second.ID {
			foundSecond = true
		}
	}
	if !foundFirst || !foundSecond {
		t.Fatalf("expected both pending sessions to be returned; foundFirst=%v foundSecond=%v", foundFirst, foundSecond)
	}
}

func TestGetUserReflectionDaysReturnsUniqueDates(t *testing.T) {
	db, h, r := setup(t)

	userID := "user-reflection-days"
	if err := db.Create(&models.User{ID: userID, Name: "Reflection Days"}).Error; err != nil {
		t.Fatalf("create user: %v", err)
	}

	dayOne := "2026-04-08"
	dayTwo := "2026-04-07"
	endedAtOne := time.Now().Add(-20 * time.Hour)
	endedAtTwo := time.Now().Add(-44 * time.Hour)

	s1 := models.Session{
		UserID:           userID,
		TeamID:           "team-1",
		StartTime:        time.Now().Add(-22 * time.Hour),
		LastActiveAt:     time.Now().Add(-22*time.Hour + 20*time.Minute),
		EndTime:          &endedAtOne,
		TotalDurationSec: 1200,
		Status:           models.SessionStatusEnded,
		SessionNumber:    1,
		LocalDate:        dayOne,
	}
	if err := db.Create(&s1).Error; err != nil {
		t.Fatalf("create session s1: %v", err)
	}
	ref1 := models.SessionReflection{SessionID: s1.ID, ReviewStatus: models.SessionReviewStatusPending}
	if err := db.Create(&ref1).Error; err != nil {
		t.Fatalf("create reflection ref1: %v", err)
	}

	s2 := models.Session{
		UserID:           userID,
		TeamID:           "team-1",
		StartTime:        time.Now().Add(-21 * time.Hour),
		LastActiveAt:     time.Now().Add(-21*time.Hour + 15*time.Minute),
		EndTime:          &endedAtOne,
		TotalDurationSec: 900,
		Status:           models.SessionStatusEnded,
		SessionNumber:    2,
		LocalDate:        dayOne,
	}
	if err := db.Create(&s2).Error; err != nil {
		t.Fatalf("create session s2: %v", err)
	}
	ref2 := models.SessionReflection{SessionID: s2.ID, ReviewStatus: models.SessionReviewStatusPending}
	if err := db.Create(&ref2).Error; err != nil {
		t.Fatalf("create reflection ref2: %v", err)
	}

	s3 := models.Session{
		UserID:           userID,
		TeamID:           "team-1",
		StartTime:        time.Now().Add(-46 * time.Hour),
		LastActiveAt:     time.Now().Add(-46*time.Hour + 30*time.Minute),
		EndTime:          &endedAtTwo,
		TotalDurationSec: 1800,
		Status:           models.SessionStatusEnded,
		SessionNumber:    1,
		LocalDate:        dayTwo,
	}
	if err := db.Create(&s3).Error; err != nil {
		t.Fatalf("create session s3: %v", err)
	}
	ref3 := models.SessionReflection{SessionID: s3.ID, ReviewStatus: models.SessionReviewStatusPending}
	if err := db.Create(&ref3).Error; err != nil {
		t.Fatalf("create reflection ref3: %v", err)
	}

	r.GET("/users/:userId/reflection-days", h.GetUserReflectionDays)

	w := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "/users/"+userID+"/reflection-days?limit=10", nil)
	r.ServeHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", w.Code, w.Body.String())
	}

	var resp struct {
		Days []struct {
			LocalDate       string `json:"localDate"`
			ReflectionCount int64  `json:"reflectionCount"`
			SessionCount    int64  `json:"sessionCount"`
		} `json:"days"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &resp); err != nil {
		t.Fatalf("unmarshal response: %v", err)
	}

	if len(resp.Days) != 2 {
		t.Fatalf("expected 2 unique reflection days, got %d", len(resp.Days))
	}
	if resp.Days[0].LocalDate != dayOne {
		t.Fatalf("expected latest day %s first, got %s", dayOne, resp.Days[0].LocalDate)
	}
	if resp.Days[0].ReflectionCount != 2 || resp.Days[0].SessionCount != 2 {
		t.Fatalf("expected day %s counts to be 2/2, got %d/%d", dayOne, resp.Days[0].ReflectionCount, resp.Days[0].SessionCount)
	}
	if resp.Days[1].LocalDate != dayTwo {
		t.Fatalf("expected second day %s, got %s", dayTwo, resp.Days[1].LocalDate)
	}
}

func TestUpdateSessionAllowsSwitchWhenNoCurrentTask(t *testing.T) {
	db, h, r := setup(t)

	user := models.User{
		ID:    "user-switch-no-task",
		Name:  "Switch User",
		Email: "switch@example.com",
	}
	if err := db.Create(&user).Error; err != nil {
		t.Fatalf("create user: %v", err)
	}

	session := models.Session{
		UserID:        user.ID,
		TeamID:        "team-1",
		StartTime:     time.Now().Add(-30 * time.Minute),
		LastActiveAt:  time.Now().Add(-5 * time.Minute),
		Status:        models.SessionStatusActive,
		SessionNumber: 1,
		LocalDate:     "2026-04-09",
	}
	if err := db.Create(&session).Error; err != nil {
		t.Fatalf("create session: %v", err)
	}

	task := models.Task{
		TeamID:      "team-1",
		ProjectSlug: "proj",
		Number:      11,
		Title:       "Switched Task",
		State:       "Todo",
		Progress:    0,
		CreatedBy:   user.ID,
	}
	if err := db.Create(&task).Error; err != nil {
		t.Fatalf("create task: %v", err)
	}

	r.PATCH("/sessions/:id/update", func(c *gin.Context) {
		c.Set("user.subject", user.ID)
		c.Set("user.name", user.Name)
		c.Set("user.email", user.Email)
		h.UpdateSession(c)
	})

	body := map[string]any{
		"updateType":  "text",
		"content":     "Switching to a task",
		"progress":    30, // old payloads may still include this even with no current task
		"state":       "In Progress",
		"newTaskID":   task.ID,
		"projectSlug": "proj",
		"taskNumber":  task.Number,
	}
	payload, _ := json.Marshal(body)

	w := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodPatch, "/sessions/"+session.ID.String()+"/update", bytes.NewReader(payload))
	req.Header.Set("Content-Type", "application/json")
	r.ServeHTTP(w, req)

	if w.Code != http.StatusNoContent {
		t.Fatalf("expected 204, got %d: %s", w.Code, w.Body.String())
	}

	var sessionTasks []models.SessionTask
	if err := db.Where("session_id = ?", session.ID).Find(&sessionTasks).Error; err != nil {
		t.Fatalf("load session tasks: %v", err)
	}
	if len(sessionTasks) != 1 {
		t.Fatalf("expected 1 session task after switch, got %d", len(sessionTasks))
	}
	if sessionTasks[0].TaskID != task.ID {
		t.Fatalf("expected switched task id %d, got %d", task.ID, sessionTasks[0].TaskID)
	}
}

func TestEndSessionAllowsEarlyEnd(t *testing.T) {
	db, h, r := setup(t)

	userID := "user-early-end"
	if err := db.Create(&models.User{ID: userID, Name: "Early End"}).Error; err != nil {
		t.Fatalf("create user: %v", err)
	}

	start := time.Now().Add(-10 * time.Minute)
	session := models.Session{
		UserID:        userID,
		TeamID:        "team-early",
		StartTime:     start,
		LastActiveAt:  start,
		Status:        models.SessionStatusActive,
		SessionNumber: 1,
		LocalDate:     "2026-04-09",
	}
	if err := db.Create(&session).Error; err != nil {
		t.Fatalf("create session: %v", err)
	}

	r.POST("/sessions/:id/end", func(c *gin.Context) {
		c.Set("user.subject", userID)
		h.EndSession(c)
	})

	w := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodPost, "/sessions/"+session.ID.String()+"/end", nil)
	r.ServeHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", w.Code, w.Body.String())
	}

	var updated models.Session
	if err := db.Where("id = ?", session.ID).First(&updated).Error; err != nil {
		t.Fatalf("load updated session: %v", err)
	}
	if updated.Status != models.SessionStatusEnded {
		t.Fatalf("expected session ended, got %s", updated.Status)
	}
}

func TestStartSessionMidnightRolloverStartsSessionOneForNewDate(t *testing.T) {
	db, h, r := setup(t)

	userID := "user-rollover"
	teamID := "team-rollover"
	if err := db.Create(&models.User{ID: userID, Name: "Rollover"}).Error; err != nil {
		t.Fatalf("create user: %v", err)
	}

	yesterday := "2026-04-08"
	today := "2026-04-09"
	if err := db.Create(&models.DayStats{
		UserID:        userID,
		LocalDate:     yesterday,
		GoodMorningAt: time.Now().Add(-6 * time.Hour),
		TotalSessions: 3,
	}).Error; err != nil {
		t.Fatalf("create yesterday stats: %v", err)
	}

	r.POST("/sessions/start", func(c *gin.Context) {
		c.Set("user.subject", userID)
		c.Set("team.id", teamID)
		h.StartSession(c)
	})

	body := map[string]any{
		"localDate": today,
		"timezone":  "Africa/Nairobi",
	}
	payload, _ := json.Marshal(body)
	w := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodPost, "/sessions/start", bytes.NewReader(payload))
	req.Header.Set("Content-Type", "application/json")
	r.ServeHTTP(w, req)

	if w.Code != http.StatusCreated {
		t.Fatalf("expected 201, got %d: %s", w.Code, w.Body.String())
	}

	var created models.Session
	if err := json.Unmarshal(w.Body.Bytes(), &created); err != nil {
		t.Fatalf("unmarshal session: %v", err)
	}
	if created.LocalDate != today {
		t.Fatalf("expected session date %s, got %s", today, created.LocalDate)
	}
	if created.SessionNumber != 1 {
		t.Fatalf("expected session number 1 for new date, got %d", created.SessionNumber)
	}

	var oldStats models.DayStats
	if err := db.Where("user_id = ? AND local_date = ?", userID, yesterday).First(&oldStats).Error; err != nil {
		t.Fatalf("load old stats: %v", err)
	}
	if oldStats.EndOfDayAt == nil {
		t.Fatalf("expected previous day to be auto-closed during rollover")
	}

	var newStats models.DayStats
	if err := db.Where("user_id = ? AND local_date = ?", userID, today).First(&newStats).Error; err != nil {
		t.Fatalf("load new stats: %v", err)
	}
	if newStats.TotalSessions != 1 {
		t.Fatalf("expected new day total sessions=1, got %d", newStats.TotalSessions)
	}
}

func TestStartSessionAutoClosesPreviousDayPausedSessionBeforeApplyingReflectionGate(t *testing.T) {
	db, h, r := setup(t)

	userID := "user-rollover-paused"
	teamID := "team-rollover-paused"
	if err := db.Create(&models.User{ID: userID, Name: "Rollover Paused"}).Error; err != nil {
		t.Fatalf("create user: %v", err)
	}

	yesterday := "2026-04-08"
	today := "2026-04-09"
	startedAt := time.Now().Add(-3 * time.Hour)
	pausedAt := time.Now().Add(-2 * time.Hour)
	paused := models.Session{
		UserID:           userID,
		TeamID:           teamID,
		StartTime:        startedAt,
		LastActiveAt:     startedAt,
		PausedAt:         &pausedAt,
		TotalDurationSec: 1800,
		Status:           models.SessionStatusPaused,
		SessionNumber:    3,
		LocalDate:        yesterday,
	}
	if err := db.Create(&paused).Error; err != nil {
		t.Fatalf("create paused session: %v", err)
	}

	if err := db.Create(&models.DayStats{
		UserID:        userID,
		LocalDate:     yesterday,
		GoodMorningAt: time.Now().Add(-8 * time.Hour),
		TotalSessions: 3,
	}).Error; err != nil {
		t.Fatalf("create previous day stats: %v", err)
	}

	r.POST("/sessions/start", func(c *gin.Context) {
		c.Set("user.subject", userID)
		c.Set("team.id", teamID)
		h.StartSession(c)
	})

	body := map[string]any{
		"localDate": today,
		"timezone":  "Africa/Nairobi",
	}
	payload, _ := json.Marshal(body)
	w := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodPost, "/sessions/start", bytes.NewReader(payload))
	req.Header.Set("Content-Type", "application/json")
	r.ServeHTTP(w, req)

	if w.Code != http.StatusBadRequest {
		t.Fatalf("expected 400, got %d: %s", w.Code, w.Body.String())
	}
	if !strings.Contains(w.Body.String(), "pending reflection") {
		t.Fatalf("expected pending reflection error after auto-close, got: %s", w.Body.String())
	}

	var updatedPaused models.Session
	if err := db.Where("id = ?", paused.ID).First(&updatedPaused).Error; err != nil {
		t.Fatalf("load paused session: %v", err)
	}
	if updatedPaused.Status != models.SessionStatusEnded {
		t.Fatalf("expected previous-day paused session to be ended, got %s", updatedPaused.Status)
	}
	if updatedPaused.EndTime == nil {
		t.Fatalf("expected previous-day paused session to get an end time")
	}
}

func TestStartSessionBlockedWhenPendingReflectionExists(t *testing.T) {
	db, h, r := setup(t)

	userID := "user-pending-reflection"
	teamID := "team-pending-reflection"
	if err := db.Create(&models.User{ID: userID, Name: "Pending Reflection"}).Error; err != nil {
		t.Fatalf("create user: %v", err)
	}

	endedAt := time.Now().Add(-2 * time.Hour)
	endedSession := models.Session{
		UserID:           userID,
		TeamID:           teamID,
		StartTime:        time.Now().Add(-3 * time.Hour),
		LastActiveAt:     time.Now().Add(-2*time.Hour - 30*time.Minute),
		EndTime:          &endedAt,
		TotalDurationSec: 1800,
		Status:           models.SessionStatusEnded,
		SessionNumber:    1,
		LocalDate:        "2026-04-08",
	}
	if err := db.Create(&endedSession).Error; err != nil {
		t.Fatalf("create ended session: %v", err)
	}

	r.POST("/sessions/start", func(c *gin.Context) {
		c.Set("user.subject", userID)
		c.Set("team.id", teamID)
		h.StartSession(c)
	})

	body := map[string]any{
		"localDate": "2026-04-09",
		"timezone":  "Africa/Nairobi",
	}
	payload, _ := json.Marshal(body)
	w := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodPost, "/sessions/start", bytes.NewReader(payload))
	req.Header.Set("Content-Type", "application/json")
	r.ServeHTTP(w, req)

	if w.Code != http.StatusBadRequest {
		t.Fatalf("expected 400, got %d: %s", w.Code, w.Body.String())
	}
}

func TestCancelPendingReflectionNullifiesSessionAndUnblocksStart(t *testing.T) {
	db, h, r := setup(t)

	userID := "user-cancel-pending"
	teamID := "team-cancel-pending"
	if err := db.Create(&models.User{ID: userID, Name: "Cancel Pending"}).Error; err != nil {
		t.Fatalf("create user: %v", err)
	}

	localDate := "2026-04-09"
	keptEndedAt := time.Now().Add(-5 * time.Hour)
	keptSession := models.Session{
		UserID:           userID,
		TeamID:           teamID,
		StartTime:        time.Now().Add(-6 * time.Hour),
		LastActiveAt:     time.Now().Add(-5*time.Hour - 30*time.Minute),
		EndTime:          &keptEndedAt,
		TotalDurationSec: 900,
		Status:           models.SessionStatusEnded,
		SessionNumber:    1,
		LocalDate:        localDate,
	}
	if err := db.Create(&keptSession).Error; err != nil {
		t.Fatalf("create kept session: %v", err)
	}
	if err := db.Create(&models.SessionReflection{
		SessionID:    keptSession.ID,
		VideoID:      strPtrTT("vid-keep"),
		ReviewStatus: models.SessionReviewStatusPending,
	}).Error; err != nil {
		t.Fatalf("create kept reflection: %v", err)
	}

	staleEndedAt := time.Now().Add(-2 * time.Hour)
	staleSession := models.Session{
		UserID:           userID,
		TeamID:           teamID,
		StartTime:        time.Now().Add(-3 * time.Hour),
		LastActiveAt:     time.Now().Add(-2*time.Hour - 30*time.Minute),
		EndTime:          &staleEndedAt,
		TotalDurationSec: 1800,
		Status:           models.SessionStatusEnded,
		SessionNumber:    2,
		LocalDate:        localDate,
	}
	if err := db.Create(&staleSession).Error; err != nil {
		t.Fatalf("create stale session: %v", err)
	}
	if err := db.Create(&models.SessionTask{
		SessionID:       staleSession.ID,
		TaskID:          1,
		ProjectSlug:     "proj",
		TaskNumber:      1,
		TaskTitle:       "Stale task",
		Progress:        10,
		State:           "Todo",
		DurationSeconds: 1800,
		UserName:        "Cancel Pending",
	}).Error; err != nil {
		t.Fatalf("create stale session task: %v", err)
	}
	if err := db.Create(&models.SessionUpdate{
		SessionID:  staleSession.ID,
		UpdateType: "text",
		Content:    "stale update",
	}).Error; err != nil {
		t.Fatalf("create stale session update: %v", err)
	}

	if err := db.Create(&models.DayStats{
		UserID:         userID,
		LocalDate:      localDate,
		GoodMorningAt:  time.Now().Add(-8 * time.Hour),
		TotalSessions:  2,
		TotalWorkedSec: 2700,
	}).Error; err != nil {
		t.Fatalf("create stats: %v", err)
	}

	r.POST("/sessions/:id/cancel-reflection", func(c *gin.Context) {
		c.Set("user.subject", userID)
		h.CancelPendingReflection(c)
	})
	r.POST("/sessions/start", func(c *gin.Context) {
		c.Set("user.subject", userID)
		c.Set("team.id", teamID)
		h.StartSession(c)
	})

	cancelResp := httptest.NewRecorder()
	cancelReq := httptest.NewRequest(http.MethodPost, "/sessions/"+staleSession.ID.String()+"/cancel-reflection", nil)
	r.ServeHTTP(cancelResp, cancelReq)
	if cancelResp.Code != http.StatusOK {
		t.Fatalf("expected 200 cancel, got %d: %s", cancelResp.Code, cancelResp.Body.String())
	}

	var staleReload models.Session
	if err := db.Where("id = ?", staleSession.ID).First(&staleReload).Error; err == nil {
		t.Fatalf("expected stale session to be deleted")
	}

	var staleTaskCount int64
	if err := db.Model(&models.SessionTask{}).Where("session_id = ?", staleSession.ID).Count(&staleTaskCount).Error; err != nil {
		t.Fatalf("count stale session tasks: %v", err)
	}
	if staleTaskCount != 0 {
		t.Fatalf("expected stale session tasks deleted, got %d", staleTaskCount)
	}

	var staleUpdateCount int64
	if err := db.Model(&models.SessionUpdate{}).Where("session_id = ?", staleSession.ID).Count(&staleUpdateCount).Error; err != nil {
		t.Fatalf("count stale session updates: %v", err)
	}
	if staleUpdateCount != 0 {
		t.Fatalf("expected stale session updates deleted, got %d", staleUpdateCount)
	}

	var updatedStats models.DayStats
	if err := db.Where("user_id = ? AND local_date = ?", userID, localDate).First(&updatedStats).Error; err != nil {
		t.Fatalf("load updated stats: %v", err)
	}
	if updatedStats.TotalWorkedSec != 900 {
		t.Fatalf("expected worked seconds 900 after nullify, got %d", updatedStats.TotalWorkedSec)
	}
	if updatedStats.TotalSessions != 1 {
		t.Fatalf("expected total sessions recalculated to 1, got %d", updatedStats.TotalSessions)
	}

	startBody := map[string]any{
		"localDate": "2026-04-10",
		"timezone":  "Africa/Nairobi",
	}
	startPayload, _ := json.Marshal(startBody)
	startResp := httptest.NewRecorder()
	startReq := httptest.NewRequest(http.MethodPost, "/sessions/start", bytes.NewReader(startPayload))
	startReq.Header.Set("Content-Type", "application/json")
	r.ServeHTTP(startResp, startReq)
	if startResp.Code != http.StatusCreated {
		t.Fatalf("expected start to succeed after cancel, got %d: %s", startResp.Code, startResp.Body.String())
	}
}

func TestCancelPendingReflectionRejectsResolvedSession(t *testing.T) {
	db, h, r := setup(t)

	userID := "user-cancel-resolved"
	teamID := "team-cancel-resolved"
	if err := db.Create(&models.User{ID: userID, Name: "Cancel Resolved"}).Error; err != nil {
		t.Fatalf("create user: %v", err)
	}

	endedAt := time.Now().Add(-2 * time.Hour)
	session := models.Session{
		UserID:           userID,
		TeamID:           teamID,
		StartTime:        time.Now().Add(-3 * time.Hour),
		LastActiveAt:     time.Now().Add(-2*time.Hour - 30*time.Minute),
		EndTime:          &endedAt,
		TotalDurationSec: 600,
		Status:           models.SessionStatusEnded,
		SessionNumber:    1,
		LocalDate:        "2026-04-09",
	}
	if err := db.Create(&session).Error; err != nil {
		t.Fatalf("create session: %v", err)
	}
	if err := db.Create(&models.SessionReflection{
		SessionID:    session.ID,
		VideoID:      strPtrTT("vid-resolved"),
		ReviewStatus: models.SessionReviewStatusPending,
	}).Error; err != nil {
		t.Fatalf("create reflection: %v", err)
	}

	r.POST("/sessions/:id/cancel-reflection", func(c *gin.Context) {
		c.Set("user.subject", userID)
		h.CancelPendingReflection(c)
	})

	w := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodPost, "/sessions/"+session.ID.String()+"/cancel-reflection", nil)
	r.ServeHTTP(w, req)

	if w.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 for resolved session cancel, got %d: %s", w.Code, w.Body.String())
	}
}

func TestGetDayStatsNoFallbackToPreviousDay(t *testing.T) {
	db, h, r := setup(t)

	userID := "user-no-fallback"
	if err := db.Create(&models.User{ID: userID, Name: "No Fallback"}).Error; err != nil {
		t.Fatalf("create user: %v", err)
	}

	if err := db.Create(&models.DayStats{
		UserID:        userID,
		LocalDate:     "2026-04-08",
		GoodMorningAt: time.Now().Add(-10 * time.Hour),
	}).Error; err != nil {
		t.Fatalf("create yesterday stats: %v", err)
	}

	r.GET("/me/day-stats", func(c *gin.Context) {
		c.Set("user.subject", userID)
		h.GetMyDayStats(c)
	})

	w := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "/me/day-stats?date=2026-04-09", nil)
	r.ServeHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", w.Code, w.Body.String())
	}

	var resp struct {
		Stats    *models.DayStats `json:"stats"`
		Sessions []models.Session `json:"sessions"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &resp); err != nil {
		t.Fatalf("unmarshal response: %v", err)
	}
	if resp.Stats != nil {
		t.Fatalf("expected nil stats for requested date with no data")
	}
	if len(resp.Sessions) != 0 {
		t.Fatalf("expected no sessions for requested date, got %d", len(resp.Sessions))
	}
}

func TestReviewAndWeeklyCompensationEndpoints(t *testing.T) {
	db, h, r := setup(t)

	teamID := "team-comp"
	ownerID := "owner-comp"
	partTimeID := "part-comp"
	fullTimeID := "full-comp"
	unsetID := "unset-comp"

	if err := db.Create(&models.User{ID: ownerID, Name: "Owner", Email: "owner@team.dev"}).Error; err != nil {
		t.Fatalf("create owner: %v", err)
	}
	if err := db.Create(&models.User{ID: partTimeID, Name: "Part", Email: "part@team.dev"}).Error; err != nil {
		t.Fatalf("create part-time user: %v", err)
	}
	if err := db.Create(&models.User{ID: fullTimeID, Name: "Full", Email: "full@team.dev"}).Error; err != nil {
		t.Fatalf("create full-time user: %v", err)
	}
	if err := db.Create(&models.User{ID: unsetID, Name: "Unset", Email: "unset@team.dev"}).Error; err != nil {
		t.Fatalf("create unset user: %v", err)
	}

	partMode := models.TeamMemberWorkModePartTime
	fullMode := models.TeamMemberWorkModeFullTime
	members := []models.TeamMember{
		{TeamID: teamID, UserID: ownerID, Email: "owner@team.dev", Name: "Owner", Role: "owner"},
		{TeamID: teamID, UserID: partTimeID, Email: "part@team.dev", Name: "Part", Role: "member", WorkMode: &partMode},
		{TeamID: teamID, UserID: fullTimeID, Email: "full@team.dev", Name: "Full", Role: "member", WorkMode: &fullMode},
		{TeamID: teamID, UserID: unsetID, Email: "unset@team.dev", Name: "Unset", Role: "member"},
	}
	for _, m := range members {
		member := m
		if err := db.Create(&member).Error; err != nil {
			t.Fatalf("create team member %s: %v", member.UserID, err)
		}
	}

	weekDate := "2026-04-08"

	partSession := models.Session{
		UserID:           partTimeID,
		TeamID:           teamID,
		StartTime:        time.Now().Add(-4 * time.Hour),
		LastActiveAt:     time.Now().Add(-3 * time.Hour),
		TotalDurationSec: 9000, // capped to 8100 for payout calculations
		Status:           models.SessionStatusEnded,
		SessionNumber:    1,
		LocalDate:        weekDate,
	}
	if err := db.Create(&partSession).Error; err != nil {
		t.Fatalf("create part session: %v", err)
	}

	for i := 0; i < 16; i++ {
		s := models.Session{
			UserID:           fullTimeID,
			TeamID:           teamID,
			StartTime:        time.Now().Add(-time.Duration(10+i) * time.Hour),
			LastActiveAt:     time.Now().Add(-time.Duration(9+i) * time.Hour),
			TotalDurationSec: 8100,
			Status:           models.SessionStatusEnded,
			SessionNumber:    i + 1,
			LocalDate:        weekDate,
		}
		if err := db.Create(&s).Error; err != nil {
			t.Fatalf("create full-time session %d: %v", i, err)
		}
		ref := models.SessionReflection{
			SessionID:    s.ID,
			VideoID:      strPtrTT("vid-full-" + time.Now().Format("150405.000")),
			ReviewStatus: models.SessionReviewStatusApproved,
		}
		if err := db.Create(&ref).Error; err != nil {
			t.Fatalf("create full-time reflection %d: %v", i, err)
		}
	}

	reflection := models.SessionReflection{
		SessionID:    partSession.ID,
		VideoID:      strPtrTT("vid-part"),
		ReviewStatus: models.SessionReviewStatusPending,
	}
	if err := db.Create(&reflection).Error; err != nil {
		t.Fatalf("create reflection: %v", err)
	}

	r.POST("/sessions/:id/review", func(c *gin.Context) {
		c.Set("user.subject", ownerID)
		c.Set("user.email", "owner@team.dev")
		c.Set("team.id", teamID)
		h.ReviewSession(c)
	})
	r.GET("/teams/:teamId/compensation/weekly", func(c *gin.Context) {
		c.Set("user.subject", ownerID)
		c.Set("user.email", "owner@team.dev")
		c.Set("team.id", teamID)
		h.GetWeeklyCompensation(c)
	})

	reviewBody := map[string]any{
		"status":    "approved",
		"hardBlock": false,
	}
	reviewPayload, _ := json.Marshal(reviewBody)
	reviewResp := httptest.NewRecorder()
	reviewReq := httptest.NewRequest(http.MethodPost, "/sessions/"+partSession.ID.String()+"/review", bytes.NewReader(reviewPayload))
	reviewReq.Header.Set("Content-Type", "application/json")
	r.ServeHTTP(reviewResp, reviewReq)
	if reviewResp.Code != http.StatusOK {
		t.Fatalf("expected 200 on review, got %d: %s", reviewResp.Code, reviewResp.Body.String())
	}

	compResp := httptest.NewRecorder()
	compReq := httptest.NewRequest(http.MethodGet, "/teams/"+teamID+"/compensation/weekly?weekStart=2026-04-06", nil)
	r.ServeHTTP(compResp, compReq)
	if compResp.Code != http.StatusOK {
		t.Fatalf("expected 200 on compensation, got %d: %s", compResp.Code, compResp.Body.String())
	}

	var payload struct {
		Members []struct {
			UserID        string   `json:"userId"`
			Status        string   `json:"status"`
			PayoutRatio   *float64 `json:"payoutRatio"`
			ApprovedHours *float64 `json:"approvedHours"`
			TargetHours   *float64 `json:"targetHours"`
		} `json:"members"`
	}
	if err := json.Unmarshal(compResp.Body.Bytes(), &payload); err != nil {
		t.Fatalf("unmarshal compensation: %v", err)
	}

	byUser := make(map[string]struct {
		Status        string
		PayoutRatio   *float64
		ApprovedHours *float64
		TargetHours   *float64
	})
	for _, m := range payload.Members {
		byUser[m.UserID] = struct {
			Status        string
			PayoutRatio   *float64
			ApprovedHours *float64
			TargetHours   *float64
		}{
			Status:        m.Status,
			PayoutRatio:   m.PayoutRatio,
			ApprovedHours: m.ApprovedHours,
			TargetHours:   m.TargetHours,
		}
	}

	part := byUser[partTimeID]
	if part.Status != "eligible" || part.PayoutRatio == nil || part.ApprovedHours == nil || part.TargetHours == nil {
		t.Fatalf("expected eligible part-time member with payout fields")
	}
	if math.Abs(*part.TargetHours-26) > 0.0001 {
		t.Fatalf("expected part-time target 26h, got %.4f", *part.TargetHours)
	}
	if math.Abs(*part.ApprovedHours-2.25) > 0.0001 {
		t.Fatalf("expected part-time approved 2.25h (capped), got %.4f", *part.ApprovedHours)
	}

	full := byUser[fullTimeID]
	if full.Status != "eligible" || full.PayoutRatio == nil {
		t.Fatalf("expected eligible full-time member with payout ratio")
	}
	expectedFullRatio := 16.0 / 36.0 // min(hours=0.5, videos=16/36)
	if math.Abs(*full.PayoutRatio-expectedFullRatio) > 0.0001 {
		t.Fatalf("expected full-time payout ratio %.4f, got %.4f", expectedFullRatio, *full.PayoutRatio)
	}

	unset := byUser[unsetID]
	if unset.Status != "excluded_work_mode_unset" {
		t.Fatalf("expected unset mode member to be excluded, got %s", unset.Status)
	}
}

func TestListTeamMembersIncludesWorkMode(t *testing.T) {
	db, h, r := setup(t)

	teamID := "team-members-work-mode"
	partUserID := "part-user"
	fullUserID := "full-user"
	unsetUserID := "unset-user"

	partMode := models.TeamMemberWorkModePartTime
	fullMode := models.TeamMemberWorkModeFullTime

	members := []models.TeamMember{
		{
			TeamID:   teamID,
			UserID:   partUserID,
			Email:    "part@example.com",
			Name:     "Part",
			Role:     "member",
			WorkMode: &partMode,
		},
		{
			TeamID:   teamID,
			UserID:   fullUserID,
			Email:    "full@example.com",
			Name:     "Full",
			Role:     "member",
			WorkMode: &fullMode,
		},
		{
			TeamID: teamID,
			UserID: unsetUserID,
			Email:  "unset@example.com",
			Name:   "Unset",
			Role:   "member",
		},
	}
	for _, m := range members {
		member := m
		if err := db.Create(&member).Error; err != nil {
			t.Fatalf("create member %s: %v", member.UserID, err)
		}
	}

	r.GET("/teams/:teamId/members", h.ListTeamMembers)

	w := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "/teams/"+teamID+"/members", nil)
	r.ServeHTTP(w, req)
	if w.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", w.Code, w.Body.String())
	}

	var resp []struct {
		UserID   string  `json:"userId"`
		WorkMode *string `json:"workMode"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &resp); err != nil {
		t.Fatalf("unmarshal response: %v", err)
	}
	if len(resp) != 3 {
		t.Fatalf("expected 3 members, got %d", len(resp))
	}

	byUser := make(map[string]*string, len(resp))
	for _, item := range resp {
		byUser[item.UserID] = item.WorkMode
	}

	part := byUser[partUserID]
	if part == nil || *part != string(models.TeamMemberWorkModePartTime) {
		t.Fatalf("expected part-time mode for %s, got %v", partUserID, part)
	}
	full := byUser[fullUserID]
	if full == nil || *full != string(models.TeamMemberWorkModeFullTime) {
		t.Fatalf("expected full-time mode for %s, got %v", fullUserID, full)
	}
	unset := byUser[unsetUserID]
	if unset != nil {
		t.Fatalf("expected unset work mode to be omitted, got %v", *unset)
	}
}

func TestReflectionReviewQueueScopePaginationAndAuth(t *testing.T) {
	db, h, r := setup(t)

	teamID := "team-review-queue"
	otherTeamID := "team-review-queue-other"

	ownerID := "owner-review"
	memberID := "member-review"
	aliceID := "alice-review"
	bobID := "bob-review"
	charlieID := "charlie-review"
	otherUserID := "other-review"

	users := []models.User{
		{ID: ownerID, Name: "Owner", Email: "owner@team.dev"},
		{ID: memberID, Name: "Member", Email: "member@team.dev"},
		{ID: aliceID, Name: "Alice", Email: "alice@team.dev"},
		{ID: bobID, Name: "Bob", Email: "bob@team.dev"},
		{ID: charlieID, Name: "Charlie", Email: "charlie@team.dev"},
		{ID: otherUserID, Name: "Other", Email: "other@team.dev"},
	}
	for _, user := range users {
		u := user
		if err := db.Create(&u).Error; err != nil {
			t.Fatalf("create user %s: %v", user.ID, err)
		}
	}

	members := []models.TeamMember{
		{TeamID: teamID, UserID: ownerID, Email: "owner@team.dev", Name: "Owner", Role: "owner"},
		{TeamID: teamID, UserID: memberID, Email: "member@team.dev", Name: "Member", Role: "member"},
		{TeamID: teamID, UserID: aliceID, Email: "alice@team.dev", Name: "Alice", Role: "member"},
		{TeamID: teamID, UserID: bobID, Email: "bob@team.dev", Name: "Bob", Role: "member"},
		{TeamID: teamID, UserID: charlieID, Email: "charlie@team.dev", Name: "Charlie", Role: "member"},
		{TeamID: otherTeamID, UserID: otherUserID, Email: "other@team.dev", Name: "Other", Role: "member"},
	}
	for _, member := range members {
		m := member
		if err := db.Create(&m).Error; err != nil {
			t.Fatalf("create team member %s/%s: %v", m.TeamID, m.UserID, err)
		}
	}

	makeSession := func(userID, team string, localDate string, sessionNumber int, startHour int) models.Session {
		startTime := time.Date(2026, 4, 1, startHour, 0, 0, 0, time.UTC)
		endTime := startTime.Add(45 * time.Minute)
		return models.Session{
			UserID:           userID,
			TeamID:           team,
			StartTime:        startTime,
			LastActiveAt:     startTime.Add(30 * time.Minute),
			EndTime:          &endTime,
			TotalDurationSec: 2700,
			Status:           models.SessionStatusEnded,
			SessionNumber:    sessionNumber,
			LocalDate:        localDate,
		}
	}

	s1 := makeSession(aliceID, teamID, "2026-04-10", 1, 9) // pending
	s2 := makeSession(bobID, teamID, "2026-04-09", 2, 10)  // discussion_required
	s3 := makeSession(charlieID, teamID, "2026-04-09", 1, 11)
	s4 := makeSession(aliceID, teamID, "2026-04-08", 3, 12) // changes_requested
	s5 := makeSession(otherUserID, otherTeamID, "2026-04-11", 1, 8)
	for _, session := range []*models.Session{&s1, &s2, &s3, &s4, &s5} {
		if err := db.Create(session).Error; err != nil {
			t.Fatalf("create session for %s/%s: %v", session.TeamID, session.UserID, err)
		}
	}

	video1 := "vid-pending"
	video2 := "vid-discussion"
	video3 := "vid-approved"
	video4 := "vid-changes"
	video5 := "vid-other"
	reflections := []models.SessionReflection{
		{SessionID: s1.ID, VideoID: &video1, ReviewStatus: models.SessionReviewStatusPending},
		{SessionID: s2.ID, VideoID: &video2, ReviewStatus: models.SessionReviewStatusDiscussionRequired},
		{SessionID: s3.ID, VideoID: &video3, ReviewStatus: models.SessionReviewStatusApproved},
		{SessionID: s4.ID, VideoID: &video4, ReviewStatus: models.SessionReviewStatusChangesRequested},
		{SessionID: s5.ID, VideoID: &video5, ReviewStatus: models.SessionReviewStatusPending},
	}
	for _, reflection := range reflections {
		ref := reflection
		if err := db.Create(&ref).Error; err != nil {
			t.Fatalf("create reflection for session %s: %v", ref.SessionID, err)
		}
	}

	resolveEmail := func(userID string) string {
		switch userID {
		case ownerID:
			return "owner@team.dev"
		case memberID:
			return "member@team.dev"
		case aliceID:
			return "alice@team.dev"
		case bobID:
			return "bob@team.dev"
		case charlieID:
			return "charlie@team.dev"
		default:
			return "unknown@team.dev"
		}
	}

	r.GET("/teams/:teamId/reflections/review-queue", func(c *gin.Context) {
		userID := c.GetHeader("X-User-ID")
		if userID == "" {
			userID = ownerID
		}
		c.Set("user.subject", userID)
		c.Set("user.email", resolveEmail(userID))
		c.Set("team.id", teamID)
		h.GetReflectionReviewQueue(c)
	})

	type reviewQueueResponse struct {
		Items []struct {
			SessionID     string `json:"sessionId"`
			UserID        string `json:"userId"`
			LocalDate     string `json:"localDate"`
			SessionNumber int    `json:"sessionNumber"`
			ReviewStatus  string `json:"reviewStatus"`
		} `json:"items"`
		Total int64 `json:"total"`
	}

	wNeedsReview := httptest.NewRecorder()
	reqNeedsReview := httptest.NewRequest(http.MethodGet, "/teams/"+teamID+"/reflections/review-queue", nil)
	r.ServeHTTP(wNeedsReview, reqNeedsReview)
	if wNeedsReview.Code != http.StatusOK {
		t.Fatalf("expected 200 for needs-review queue, got %d: %s", wNeedsReview.Code, wNeedsReview.Body.String())
	}

	var needsReview reviewQueueResponse
	if err := json.Unmarshal(wNeedsReview.Body.Bytes(), &needsReview); err != nil {
		t.Fatalf("unmarshal needs-review response: %v", err)
	}
	if needsReview.Total != 3 {
		t.Fatalf("expected total=3 needs-review items, got %d", needsReview.Total)
	}
	if len(needsReview.Items) != 3 {
		t.Fatalf("expected 3 needs-review items, got %d", len(needsReview.Items))
	}
	for _, item := range needsReview.Items {
		if item.ReviewStatus == string(models.SessionReviewStatusApproved) {
			t.Fatalf("approved reflections should not appear in needs_review scope")
		}
		if item.UserID == otherUserID {
			t.Fatalf("other team item leaked into queue")
		}
	}
	if needsReview.Items[0].LocalDate != "2026-04-10" {
		t.Fatalf("expected newest local_date first, got %s", needsReview.Items[0].LocalDate)
	}
	if needsReview.Items[1].LocalDate != "2026-04-09" || needsReview.Items[1].SessionNumber != 2 {
		t.Fatalf("expected second item to be 2026-04-09 session #2, got %s #%d", needsReview.Items[1].LocalDate, needsReview.Items[1].SessionNumber)
	}

	wAll := httptest.NewRecorder()
	reqAll := httptest.NewRequest(http.MethodGet, "/teams/"+teamID+"/reflections/review-queue?scope=all", nil)
	r.ServeHTTP(wAll, reqAll)
	if wAll.Code != http.StatusOK {
		t.Fatalf("expected 200 for scope=all queue, got %d: %s", wAll.Code, wAll.Body.String())
	}
	var all reviewQueueResponse
	if err := json.Unmarshal(wAll.Body.Bytes(), &all); err != nil {
		t.Fatalf("unmarshal scope=all response: %v", err)
	}
	if all.Total != 4 {
		t.Fatalf("expected total=4 for scope=all, got %d", all.Total)
	}
	if len(all.Items) != 4 {
		t.Fatalf("expected 4 scope=all items, got %d", len(all.Items))
	}

	wPaged := httptest.NewRecorder()
	reqPaged := httptest.NewRequest(http.MethodGet, "/teams/"+teamID+"/reflections/review-queue?scope=all&limit=1&offset=1", nil)
	r.ServeHTTP(wPaged, reqPaged)
	if wPaged.Code != http.StatusOK {
		t.Fatalf("expected 200 for paged queue, got %d: %s", wPaged.Code, wPaged.Body.String())
	}
	var paged reviewQueueResponse
	if err := json.Unmarshal(wPaged.Body.Bytes(), &paged); err != nil {
		t.Fatalf("unmarshal paged response: %v", err)
	}
	if len(paged.Items) != 1 {
		t.Fatalf("expected 1 paged item, got %d", len(paged.Items))
	}
	if paged.Items[0].SessionID != s2.ID.String() {
		t.Fatalf("expected second sorted item session %s, got %s", s2.ID.String(), paged.Items[0].SessionID)
	}

	wForbidden := httptest.NewRecorder()
	reqForbidden := httptest.NewRequest(http.MethodGet, "/teams/"+teamID+"/reflections/review-queue", nil)
	reqForbidden.Header.Set("X-User-ID", memberID)
	r.ServeHTTP(wForbidden, reqForbidden)
	if wForbidden.Code != http.StatusForbidden {
		t.Fatalf("expected 403 for non-admin member, got %d: %s", wForbidden.Code, wForbidden.Body.String())
	}
}

func TestUpdateTeamMemberWorkModeUpdatesAndClears(t *testing.T) {
	db, h, r := setup(t)

	teamID := "team-work-mode-update"
	ownerID := "owner-work-mode-update"
	targetID := "target-work-mode-update"

	if err := db.Create(&models.User{ID: ownerID, Name: "Owner", Email: "owner@team.dev"}).Error; err != nil {
		t.Fatalf("create owner user: %v", err)
	}
	if err := db.Create(&models.User{ID: targetID, Name: "Target", Email: "target@team.dev"}).Error; err != nil {
		t.Fatalf("create target user: %v", err)
	}

	ownerMember := models.TeamMember{
		TeamID: teamID, UserID: ownerID, Email: "owner@team.dev", Name: "Owner", Role: "owner",
	}
	targetMember := models.TeamMember{
		TeamID: teamID, UserID: targetID, Email: "target@team.dev", Name: "Target", Role: "member",
	}
	if err := db.Create(&ownerMember).Error; err != nil {
		t.Fatalf("create owner member: %v", err)
	}
	if err := db.Create(&targetMember).Error; err != nil {
		t.Fatalf("create target member: %v", err)
	}

	r.PATCH("/teams/:teamId/members/:userId/work-mode", func(c *gin.Context) {
		c.Set("user.subject", ownerID)
		c.Set("user.email", "owner@team.dev")
		c.Set("team.id", teamID)
		h.UpdateTeamMemberWorkMode(c)
	})

	setBody := map[string]any{"workMode": "part_time"}
	setPayload, _ := json.Marshal(setBody)
	setResp := httptest.NewRecorder()
	setReq := httptest.NewRequest(http.MethodPatch, "/teams/"+teamID+"/members/"+targetID+"/work-mode", bytes.NewReader(setPayload))
	setReq.Header.Set("Content-Type", "application/json")
	r.ServeHTTP(setResp, setReq)
	if setResp.Code != http.StatusOK {
		t.Fatalf("expected 200 on set mode, got %d: %s", setResp.Code, setResp.Body.String())
	}

	var afterSet models.TeamMember
	if err := db.Where("team_id = ? AND user_id = ?", teamID, targetID).First(&afterSet).Error; err != nil {
		t.Fatalf("load target member after set: %v", err)
	}
	if afterSet.WorkMode == nil || *afterSet.WorkMode != models.TeamMemberWorkModePartTime {
		t.Fatalf("expected part_time after set, got %v", afterSet.WorkMode)
	}

	clearBody := map[string]any{"workMode": nil}
	clearPayload, _ := json.Marshal(clearBody)
	clearResp := httptest.NewRecorder()
	clearReq := httptest.NewRequest(http.MethodPatch, "/teams/"+teamID+"/members/"+targetID+"/work-mode", bytes.NewReader(clearPayload))
	clearReq.Header.Set("Content-Type", "application/json")
	r.ServeHTTP(clearResp, clearReq)
	if clearResp.Code != http.StatusOK {
		t.Fatalf("expected 200 on clear mode, got %d: %s", clearResp.Code, clearResp.Body.String())
	}

	var afterClear models.TeamMember
	if err := db.Where("team_id = ? AND user_id = ?", teamID, targetID).First(&afterClear).Error; err != nil {
		t.Fatalf("load target member after clear: %v", err)
	}
	if afterClear.WorkMode != nil {
		t.Fatalf("expected nil work mode after clear, got %v", *afterClear.WorkMode)
	}
}

func TestUpdateTeamMemberRoleOwnerCanPromoteAndGuardsApply(t *testing.T) {
	db, h, r := setup(t)
	t.Setenv("SUPER_ADMIN_USER_ID", "super-admin-role-update")

	teamID := "team-role-update"
	ownerID := "owner-role-update"
	adminID := "admin-role-update"
	memberID := "member-role-update"
	otherMemberID := "other-member-role-update"

	users := []models.User{
		{ID: ownerID, Name: "Owner", Email: "owner@team.dev"},
		{ID: adminID, Name: "Admin", Email: "admin@team.dev"},
		{ID: memberID, Name: "Member", Email: "member@team.dev"},
		{ID: otherMemberID, Name: "Other", Email: "other@team.dev"},
	}
	for _, user := range users {
		u := user
		if err := db.Create(&u).Error; err != nil {
			t.Fatalf("create user %s: %v", user.ID, err)
		}
	}

	members := []models.TeamMember{
		{TeamID: teamID, UserID: ownerID, Email: "owner@team.dev", Name: "Owner", Role: "owner"},
		{TeamID: teamID, UserID: adminID, Email: "admin@team.dev", Name: "Admin", Role: "admin"},
		{TeamID: teamID, UserID: memberID, Email: "member@team.dev", Name: "Member", Role: "member"},
		{TeamID: teamID, UserID: otherMemberID, Email: "other@team.dev", Name: "Other", Role: "member"},
	}
	for _, member := range members {
		m := member
		if err := db.Create(&m).Error; err != nil {
			t.Fatalf("create team member %s: %v", m.UserID, err)
		}
	}

	resolveEmail := func(userID string) string {
		switch userID {
		case ownerID:
			return "owner@team.dev"
		case adminID:
			return "admin@team.dev"
		case memberID:
			return "member@team.dev"
		default:
			return "other@team.dev"
		}
	}

	r.PATCH("/teams/:teamId/members/:userId/role", func(c *gin.Context) {
		userID := c.GetHeader("X-User-ID")
		if userID == "" {
			userID = ownerID
		}
		c.Set("user.subject", userID)
		c.Set("user.email", resolveEmail(userID))
		c.Set("team.id", teamID)
		h.UpdateTeamMemberRole(c)
	})

	promoteBody := map[string]any{"role": "admin"}
	promotePayload, _ := json.Marshal(promoteBody)
	promoteResp := httptest.NewRecorder()
	promoteReq := httptest.NewRequest(http.MethodPatch, "/teams/"+teamID+"/members/"+memberID+"/role", bytes.NewReader(promotePayload))
	promoteReq.Header.Set("Content-Type", "application/json")
	r.ServeHTTP(promoteResp, promoteReq)
	if promoteResp.Code != http.StatusOK {
		t.Fatalf("expected 200 on promote, got %d: %s", promoteResp.Code, promoteResp.Body.String())
	}

	var promoted models.TeamMember
	if err := db.Where("team_id = ? AND user_id = ?", teamID, memberID).First(&promoted).Error; err != nil {
		t.Fatalf("load promoted member: %v", err)
	}
	if promoted.Role != "admin" {
		t.Fatalf("expected role admin after promote, got %s", promoted.Role)
	}

	forbiddenBody := map[string]any{"role": "admin"}
	forbiddenPayload, _ := json.Marshal(forbiddenBody)
	forbiddenResp := httptest.NewRecorder()
	forbiddenReq := httptest.NewRequest(http.MethodPatch, "/teams/"+teamID+"/members/"+otherMemberID+"/role", bytes.NewReader(forbiddenPayload))
	forbiddenReq.Header.Set("Content-Type", "application/json")
	forbiddenReq.Header.Set("X-User-ID", adminID)
	r.ServeHTTP(forbiddenResp, forbiddenReq)
	if forbiddenResp.Code != http.StatusForbidden {
		t.Fatalf("expected 403 when non-owner updates role, got %d: %s", forbiddenResp.Code, forbiddenResp.Body.String())
	}

	ownerBody := map[string]any{"role": "member"}
	ownerPayload, _ := json.Marshal(ownerBody)
	ownerResp := httptest.NewRecorder()
	ownerReq := httptest.NewRequest(http.MethodPatch, "/teams/"+teamID+"/members/"+ownerID+"/role", bytes.NewReader(ownerPayload))
	ownerReq.Header.Set("Content-Type", "application/json")
	r.ServeHTTP(ownerResp, ownerReq)
	if ownerResp.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 when changing owner role, got %d: %s", ownerResp.Code, ownerResp.Body.String())
	}

	superAdminBody := map[string]any{"role": "member"}
	superAdminPayload, _ := json.Marshal(superAdminBody)
	superAdminResp := httptest.NewRecorder()
	superAdminReq := httptest.NewRequest(http.MethodPatch, "/teams/"+teamID+"/members/"+adminID+"/role", bytes.NewReader(superAdminPayload))
	superAdminReq.Header.Set("Content-Type", "application/json")
	superAdminReq.Header.Set("X-User-ID", "super-admin-role-update")
	r.ServeHTTP(superAdminResp, superAdminReq)
	if superAdminResp.Code != http.StatusForbidden {
		t.Fatalf("expected 403 when super-admin is not team owner, got %d: %s", superAdminResp.Code, superAdminResp.Body.String())
	}
}

func strPtrTT(v string) *string {
	return &v
}
