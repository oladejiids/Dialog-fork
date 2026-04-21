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
	"github.com/google/uuid"
)

func TestCompensationSettingsDefaultsAndPatch(t *testing.T) {
	db, h, r := setup(t)

	teamID := uuid.NewString()
	ownerID := uuid.NewString()

	if err := db.Create(&models.User{ID: ownerID, Name: "Owner", Email: "owner@example.com"}).Error; err != nil {
		t.Fatalf("create owner user: %v", err)
	}
	if err := db.Create(&models.TeamMember{
		TeamID: teamID, UserID: ownerID, Email: "owner@example.com", Name: "Owner", Role: "owner",
	}).Error; err != nil {
		t.Fatalf("create owner member: %v", err)
	}

	r.GET("/teams/:teamId/compensation/settings", func(c *gin.Context) {
		c.Set("user.subject", ownerID)
		c.Set("user.email", "owner@example.com")
		c.Set("team.id", teamID)
		h.GetTeamCompensationSettings(c)
	})
	r.PATCH("/teams/:teamId/compensation/settings", func(c *gin.Context) {
		c.Set("user.subject", ownerID)
		c.Set("user.email", "owner@example.com")
		c.Set("team.id", teamID)
		h.PatchTeamCompensationSettings(c)
	})

	getResp := httptest.NewRecorder()
	getReq := httptest.NewRequest(http.MethodGet, "/teams/"+teamID+"/compensation/settings", nil)
	r.ServeHTTP(getResp, getReq)
	if getResp.Code != http.StatusOK {
		t.Fatalf("expected 200 on get settings, got %d: %s", getResp.Code, getResp.Body.String())
	}

	var initial models.TeamCompensationSettings
	if err := json.Unmarshal(getResp.Body.Bytes(), &initial); err != nil {
		t.Fatalf("unmarshal initial settings: %v", err)
	}
	if initial.PartTimeTargetHours != 26 || initial.FullTimeTargetHours != 72 {
		t.Fatalf("unexpected default targets: %+v", initial)
	}
	if initial.PartTimeMinApprovedVideos != 13 || initial.FullTimeMinApprovedVideos != 36 {
		t.Fatalf("unexpected default video minimums: %+v", initial)
	}
	if initial.PartTimeBasePayout != 1500 || initial.FullTimeBasePayout != 3000 {
		t.Fatalf("unexpected default payouts: %+v", initial)
	}
	if initial.CurrencyCode != "USD" || initial.VideoBonusCapSeconds != 3600 {
		t.Fatalf("unexpected default currency/video cap: %+v", initial)
	}
	if initial.CycleAnchorDate != "2026-01-05" {
		t.Fatalf("unexpected default cycle anchor date: %s", initial.CycleAnchorDate)
	}

	patchBody := map[string]any{
		"partTimeTargetHours":       30.0,
		"fullTimeTargetHours":       80.0,
		"partTimeMinApprovedVideos": 14,
		"fullTimeMinApprovedVideos": 38,
		"cycleAnchorDate":           "2026-01-05",
		"partTimeBasePayout":        1800.0,
		"fullTimeBasePayout":        3500.0,
		"currencyCode":              "eur",
		"videoBonusCapSeconds":      1200,
	}
	payload, _ := json.Marshal(patchBody)
	patchResp := httptest.NewRecorder()
	patchReq := httptest.NewRequest(http.MethodPatch, "/teams/"+teamID+"/compensation/settings", bytes.NewReader(payload))
	patchReq.Header.Set("Content-Type", "application/json")
	r.ServeHTTP(patchResp, patchReq)
	if patchResp.Code != http.StatusOK {
		t.Fatalf("expected 200 on patch settings, got %d: %s", patchResp.Code, patchResp.Body.String())
	}

	var updated models.TeamCompensationSettings
	if err := json.Unmarshal(patchResp.Body.Bytes(), &updated); err != nil {
		t.Fatalf("unmarshal updated settings: %v", err)
	}
	if updated.PartTimeTargetHours != 30 || updated.FullTimeTargetHours != 80 {
		t.Fatalf("unexpected updated targets: %+v", updated)
	}
	if updated.PartTimeMinApprovedVideos != 14 || updated.FullTimeMinApprovedVideos != 38 {
		t.Fatalf("unexpected updated video minimums: %+v", updated)
	}
	if updated.PartTimeBasePayout != 1800 || updated.FullTimeBasePayout != 3500 {
		t.Fatalf("unexpected updated payouts: %+v", updated)
	}
	if updated.CurrencyCode != "EUR" || updated.VideoBonusCapSeconds != 1200 {
		t.Fatalf("unexpected updated currency/video cap: %+v", updated)
	}
}

func TestWeeklyCompensationIncludesVideoBonusAndOverride(t *testing.T) {
	db, h, r := setup(t)

	teamID := uuid.NewString()
	ownerID := uuid.NewString()
	memberID := uuid.NewString()
	weekStart := "2026-04-06"

	partMode := models.TeamMemberWorkModePartTime
	override := 2000.0

	users := []models.User{
		{ID: ownerID, Name: "Owner", Email: "owner@team.dev"},
		{ID: memberID, Name: "Member", Email: "member@team.dev"},
	}
	for _, user := range users {
		u := user
		if err := db.Create(&u).Error; err != nil {
			t.Fatalf("create user %s: %v", user.ID, err)
		}
	}

	members := []models.TeamMember{
		{TeamID: teamID, UserID: ownerID, Email: "owner@team.dev", Name: "Owner", Role: "owner"},
		{TeamID: teamID, UserID: memberID, Email: "member@team.dev", Name: "Member", Role: "member", WorkMode: &partMode, BasePayoutOverride: &override},
	}
	for _, member := range members {
		m := member
		if err := db.Create(&m).Error; err != nil {
			t.Fatalf("create member %s: %v", m.UserID, err)
		}
	}

	videoID := uuid.NewString()
	videoDuration := 5400.0
	if err := db.Create(&models.Video{
		ID:          videoID,
		TeamID:      teamID,
		Title:       "Reflection",
		ProjectSlug: "reflections",
		State:       models.VideoStateReady,
		DurationSec: &videoDuration,
	}).Error; err != nil {
		t.Fatalf("create video: %v", err)
	}

	endedAt := time.Now().Add(-3 * time.Hour)
	session := models.Session{
		UserID:           memberID,
		TeamID:           teamID,
		StartTime:        time.Now().Add(-4 * time.Hour),
		LastActiveAt:     time.Now().Add(-3 * time.Hour),
		EndTime:          &endedAt,
		TotalDurationSec: 9000,
		Status:           models.SessionStatusEnded,
		SessionNumber:    1,
		LocalDate:        "2026-04-07",
	}
	if err := db.Create(&session).Error; err != nil {
		t.Fatalf("create session: %v", err)
	}

	if err := db.Create(&models.SessionReflection{
		SessionID:    session.ID,
		VideoID:      &videoID,
		ReviewStatus: models.SessionReviewStatusApproved,
	}).Error; err != nil {
		t.Fatalf("create reflection: %v", err)
	}

	r.GET("/teams/:teamId/compensation/weekly", func(c *gin.Context) {
		c.Set("user.subject", ownerID)
		c.Set("user.email", "owner@team.dev")
		c.Set("team.id", teamID)
		h.GetWeeklyCompensation(c)
	})

	resp := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "/teams/"+teamID+"/compensation/weekly?weekStart="+weekStart, nil)
	r.ServeHTTP(resp, req)
	if resp.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d: %s", resp.Code, resp.Body.String())
	}

	var payload struct {
		Members []struct {
			UserID                    string   `json:"userId"`
			Status                    string   `json:"status"`
			TargetHours               *float64 `json:"targetHours"`
			ApprovedSessionSeconds    int64    `json:"approvedSessionSeconds"`
			ApprovedVideoBonusSeconds int64    `json:"approvedVideoBonusSeconds"`
			CompensatedHours          *float64 `json:"compensatedHours"`
			EffectiveBasePayout       *float64 `json:"effectiveBasePayout"`
			ProbablePayout            *float64 `json:"probablePayout"`
		} `json:"members"`
	}
	if err := json.Unmarshal(resp.Body.Bytes(), &payload); err != nil {
		t.Fatalf("unmarshal payload: %v", err)
	}

	var found bool
	for _, member := range payload.Members {
		if member.UserID != memberID {
			continue
		}
		found = true
		if member.Status != "eligible" {
			t.Fatalf("expected eligible status, got %s", member.Status)
		}
		if member.TargetHours == nil || math.Abs(*member.TargetHours-26) > 0.0001 {
			t.Fatalf("expected target 26h, got %+v", member.TargetHours)
		}
		if member.ApprovedSessionSeconds != 8100 {
			t.Fatalf("expected approved session seconds 8100, got %d", member.ApprovedSessionSeconds)
		}
		if member.ApprovedVideoBonusSeconds != 3600 {
			t.Fatalf("expected approved video bonus 3600, got %d", member.ApprovedVideoBonusSeconds)
		}
		if member.CompensatedHours == nil || math.Abs(*member.CompensatedHours-3.25) > 0.0001 {
			t.Fatalf("expected compensated hours 3.25, got %+v", member.CompensatedHours)
		}
		if member.EffectiveBasePayout == nil || math.Abs(*member.EffectiveBasePayout-2000) > 0.0001 {
			t.Fatalf("expected effective base payout 2000, got %+v", member.EffectiveBasePayout)
		}
		if member.ProbablePayout == nil || math.Abs(*member.ProbablePayout-153.8461538462) > 0.0001 {
			t.Fatalf("expected probable payout 153.8462, got %+v", member.ProbablePayout)
		}
	}
	if !found {
		t.Fatalf("target member not found in compensation response")
	}
}

func TestWeeklyReportIncludesMeetingsHistoryAndExport(t *testing.T) {
	db, h, r := setup(t)

	teamID := uuid.NewString()
	ownerID := uuid.NewString()
	memberID := uuid.NewString()
	weekStart := "2026-04-06"
	weekCallStart := time.Date(2026, 4, 7, 9, 0, 0, 0, time.UTC)

	partMode := models.TeamMemberWorkModePartTime

	users := []models.User{
		{ID: ownerID, Name: "Owner", Email: "owner@team.dev"},
		{ID: memberID, Name: "Member", Email: "member@team.dev"},
	}
	for _, user := range users {
		u := user
		if err := db.Create(&u).Error; err != nil {
			t.Fatalf("create user %s: %v", user.ID, err)
		}
	}

	members := []models.TeamMember{
		{TeamID: teamID, UserID: ownerID, Email: "owner@team.dev", Name: "Owner", Role: "owner"},
		{TeamID: teamID, UserID: memberID, Email: "member@team.dev", Name: "Member", Role: "member", WorkMode: &partMode},
	}
	for _, member := range members {
		m := member
		if err := db.Create(&m).Error; err != nil {
			t.Fatalf("create member %s: %v", m.UserID, err)
		}
	}

	task := models.Task{
		TeamID:      teamID,
		ProjectSlug: "engine",
		Number:      10,
		Title:       "Ship weekly improvements",
		State:       "Done",
		Progress:    100,
		CreatedBy:   memberID,
	}
	if err := db.Create(&task).Error; err != nil {
		t.Fatalf("create task: %v", err)
	}

	videoID := uuid.NewString()
	duration := 1800.0
	if err := db.Create(&models.Video{
		ID:          videoID,
		TeamID:      teamID,
		Title:       "Weekly reflection",
		ProjectSlug: "reflections",
		State:       models.VideoStateReady,
		DurationSec: &duration,
	}).Error; err != nil {
		t.Fatalf("create video: %v", err)
	}

	endedAt := time.Now().Add(-2 * time.Hour)
	session := models.Session{
		UserID:           memberID,
		TeamID:           teamID,
		StartTime:        time.Now().Add(-3 * time.Hour),
		LastActiveAt:     time.Now().Add(-2 * time.Hour),
		EndTime:          &endedAt,
		TotalDurationSec: 3600,
		Status:           models.SessionStatusEnded,
		SessionNumber:    1,
		LocalDate:        "2026-04-07",
	}
	if err := db.Create(&session).Error; err != nil {
		t.Fatalf("create session: %v", err)
	}

	if err := db.Create(&models.SessionTask{
		SessionID:   session.ID,
		TaskID:      task.ID,
		ProjectSlug: task.ProjectSlug,
		TaskNumber:  task.Number,
		TaskTitle:   task.Title,
		Progress:    100,
		State:       "Done",
		UserName:    "Member",
	}).Error; err != nil {
		t.Fatalf("create session task: %v", err)
	}

	meetingLink := "https://meet.example.com/external-1"
	if err := db.Create(&models.SessionReflection{
		SessionID:    session.ID,
		VideoID:      &videoID,
		MeetingLink:  &meetingLink,
		ReviewStatus: models.SessionReviewStatusApproved,
	}).Error; err != nil {
		t.Fatalf("create reflection: %v", err)
	}

	teamUUID := uuid.MustParse(teamID)
	call := models.Call{
		ID:          uuid.New(),
		ProjectSlug: "engine",
		RoomName:    "room-" + uuid.NewString(),
		MeetingCode: "INT-ENG-001",
		Title:       "Internal standup",
		Status:      "active",
		TeamID:      &teamUUID,
		CreatedAt:   weekCallStart,
		StartedAt:   &weekCallStart,
	}
	if err := db.Create(&call).Error; err != nil {
		t.Fatalf("create call: %v", err)
	}

	if err := db.Create(&models.CallParticipationSummary{
		CallID:               call.ID,
		UserID:               uuid.MustParse(memberID),
		TotalDurationSeconds: 1800,
		JoinCount:            1,
	}).Error; err != nil {
		t.Fatalf("create participation summary: %v", err)
	}

	withOwnerCtx := func(c *gin.Context) {
		c.Set("user.subject", ownerID)
		c.Set("user.email", "owner@team.dev")
		c.Set("team.id", teamID)
	}

	r.GET("/teams/:teamId/reports/weekly", func(c *gin.Context) { withOwnerCtx(c); h.GetWeeklyReport(c) })
	r.GET("/teams/:teamId/reports/weekly/history", func(c *gin.Context) { withOwnerCtx(c); h.GetWeeklyReportHistory(c) })
	r.GET("/teams/:teamId/reports/weekly/export", func(c *gin.Context) { withOwnerCtx(c); h.ExportWeeklyReport(c) })

	reportResp := httptest.NewRecorder()
	reportReq := httptest.NewRequest(http.MethodGet, "/teams/"+teamID+"/reports/weekly?weekStart="+weekStart, nil)
	r.ServeHTTP(reportResp, reportReq)
	if reportResp.Code != http.StatusOK {
		t.Fatalf("expected 200 report, got %d: %s", reportResp.Code, reportResp.Body.String())
	}

	var reportPayload struct {
		Members []struct {
			UserID   string `json:"userId"`
			Meetings struct {
				InternalCount int `json:"internalCount"`
				ExternalCount int `json:"externalCount"`
				InternalItems []struct {
					CallID      string  `json:"callId"`
					MeetingCode *string `json:"meetingCode"`
					Title       string  `json:"title"`
					ProjectSlug string  `json:"projectSlug"`
				} `json:"internalItems"`
			} `json:"meetings"`
			ProjectsInvolved []string `json:"projectsInvolved"`
			TasksWorkedOn    []any    `json:"tasksWorkedOn"`
			SessionDetails   []struct {
				VideoProjectSlug *string `json:"videoProjectSlug"`
			} `json:"sessionDetails"`
		} `json:"members"`
	}
	if err := json.Unmarshal(reportResp.Body.Bytes(), &reportPayload); err != nil {
		t.Fatalf("unmarshal report: %v", err)
	}

	var memberFound bool
	for _, member := range reportPayload.Members {
		if member.UserID != memberID {
			continue
		}
		memberFound = true
		if member.Meetings.InternalCount != 1 || member.Meetings.ExternalCount != 1 {
			t.Fatalf("expected meetings internal=1 external=1, got %+v", member.Meetings)
		}
		if len(member.Meetings.InternalItems) != 1 {
			t.Fatalf("expected one internal meeting item, got %+v", member.Meetings.InternalItems)
		}
		if member.Meetings.InternalItems[0].MeetingCode == nil || *member.Meetings.InternalItems[0].MeetingCode != "INT-ENG-001" {
			t.Fatalf("expected meeting code INT-ENG-001, got %+v", member.Meetings.InternalItems[0].MeetingCode)
		}
		if len(member.TasksWorkedOn) == 0 {
			t.Fatalf("expected tasks worked on to be present")
		}
		if len(member.ProjectsInvolved) == 0 || member.ProjectsInvolved[0] != "engine" {
			t.Fatalf("expected project engine in report, got %+v", member.ProjectsInvolved)
		}
		if len(member.SessionDetails) == 0 || member.SessionDetails[0].VideoProjectSlug == nil || *member.SessionDetails[0].VideoProjectSlug != "reflections" {
			t.Fatalf("expected videoProjectSlug reflections in session details, got %+v", member.SessionDetails)
		}
	}
	if !memberFound {
		t.Fatalf("member not found in report payload")
	}

	historyResp := httptest.NewRecorder()
	historyReq := httptest.NewRequest(http.MethodGet, "/teams/"+teamID+"/reports/weekly/history", nil)
	r.ServeHTTP(historyResp, historyReq)
	if historyResp.Code != http.StatusOK {
		t.Fatalf("expected 200 history, got %d: %s", historyResp.Code, historyResp.Body.String())
	}
	if !strings.Contains(historyResp.Body.String(), weekStart) {
		t.Fatalf("expected weekStart %s in history response: %s", weekStart, historyResp.Body.String())
	}

	csvResp := httptest.NewRecorder()
	csvReq := httptest.NewRequest(http.MethodGet, "/teams/"+teamID+"/reports/weekly/export?weekStart="+weekStart+"&format=csv", nil)
	r.ServeHTTP(csvResp, csvReq)
	if csvResp.Code != http.StatusOK {
		t.Fatalf("expected 200 csv export, got %d: %s", csvResp.Code, csvResp.Body.String())
	}
	if !strings.Contains(csvResp.Header().Get("Content-Type"), "text/csv") {
		t.Fatalf("expected csv content type, got %s", csvResp.Header().Get("Content-Type"))
	}

	pdfResp := httptest.NewRecorder()
	pdfReq := httptest.NewRequest(http.MethodGet, "/teams/"+teamID+"/reports/weekly/export?weekStart="+weekStart+"&format=pdf", nil)
	r.ServeHTTP(pdfResp, pdfReq)
	if pdfResp.Code != http.StatusOK {
		t.Fatalf("expected 200 pdf export, got %d: %s", pdfResp.Code, pdfResp.Body.String())
	}
	if !strings.Contains(pdfResp.Header().Get("Content-Type"), "application/pdf") {
		t.Fatalf("expected pdf content type, got %s", pdfResp.Header().Get("Content-Type"))
	}
	if !strings.HasPrefix(pdfResp.Body.String(), "%PDF-") {
		t.Fatalf("expected pdf payload prefix, got %q", pdfResp.Body.String()[:minIntTest(5, pdfResp.Body.Len())])
	}
	if strings.Count(pdfResp.Body.String(), "/Type /Page") < 3 {
		t.Fatalf("expected multi-page pdf with summary + per-user pages")
	}
}

func minIntTest(a, b int) int {
	if a < b {
		return a
	}
	return b
}
