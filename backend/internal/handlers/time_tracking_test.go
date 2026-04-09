package handlers

import (
	"bytes"
	"encoding/json"
	"math"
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
	if math.Abs(*part.TargetHours-13) > 0.0001 {
		t.Fatalf("expected part-time target 13h, got %.4f", *part.TargetHours)
	}
	if math.Abs(*part.ApprovedHours-2.25) > 0.0001 {
		t.Fatalf("expected part-time approved 2.25h (capped), got %.4f", *part.ApprovedHours)
	}

	full := byUser[fullTimeID]
	if full.Status != "eligible" || full.PayoutRatio == nil {
		t.Fatalf("expected eligible full-time member with payout ratio")
	}
	if *full.PayoutRatio != 1 {
		t.Fatalf("expected full-time payout capped at 1.0, got %.4f", *full.PayoutRatio)
	}

	unset := byUser[unsetID]
	if unset.Status != "excluded_work_mode_unset" {
		t.Fatalf("expected unset mode member to be excluded, got %s", unset.Status)
	}
}

func strPtrTT(v string) *string {
	return &v
}
