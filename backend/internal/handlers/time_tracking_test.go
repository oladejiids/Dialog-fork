package handlers

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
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
