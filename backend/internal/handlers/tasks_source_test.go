package handlers

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strconv"
	"testing"
	"time"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

func seedTaskSourceFixture(t *testing.T, db *gorm.DB, teamID, userID, projectSlug string) {
	t.Helper()

	team := models.Team{ID: teamID, Name: "Team"}
	if err := db.Create(&team).Error; err != nil {
		t.Fatalf("create team: %v", err)
	}

	user := models.User{ID: userID, Email: "member@example.com", Name: "Member User"}
	if err := db.Create(&user).Error; err != nil {
		t.Fatalf("create user: %v", err)
	}

	project := models.Project{Slug: projectSlug, TeamID: teamID, Name: "Project"}
	if err := db.Create(&project).Error; err != nil {
		t.Fatalf("create project: %v", err)
	}

	member := models.ProjectMember{ProjectSlug: projectSlug, UserID: userID, Role: "member"}
	if err := db.Create(&member).Error; err != nil {
		t.Fatalf("create project member: %v", err)
	}
}

func addTaskSourceTestRoutes(r *gin.Engine, h *Handler, teamID, userID string) {
	withAuth := func(c *gin.Context) {
		c.Set("team.id", teamID)
		c.Set("user.subject", userID)
		c.Set("user.name", "Member User")
		c.Set("user.email", "member@example.com")
		c.Next()
	}
	r.POST("/tasks", withAuth, h.CreateTask)
	r.GET("/projects/:slug/tasks/:number", withAuth, h.GetTaskByNumber)
}

func TestCreateTask_WithMeetingSourceMetadata(t *testing.T) {
	db, h, r := setup(t)
	teamID := "team-task-source"
	userID := "user-task-source"
	projectSlug := "proj-source"
	seedTaskSourceFixture(t, db, teamID, userID, projectSlug)
	addTaskSourceTestRoutes(r, h, teamID, userID)

	meetingTimestamp := time.Now().UTC().Truncate(time.Second).Format(time.RFC3339)
	body := map[string]any{
		"title":       "Follow up on meeting decisions",
		"projectSlug": projectSlug,
		"state":       "Todo",
		"progress":    0,
		"source": map[string]any{
			"type":             "meeting",
			"meetingCode":      "123-456-789",
			"meetingTitle":     "Weekly Product Sync",
			"meetingTimestamp": meetingTimestamp,
		},
	}
	payload, _ := json.Marshal(body)

	createRec := httptest.NewRecorder()
	createReq := httptest.NewRequest(http.MethodPost, "/tasks", bytes.NewReader(payload))
	createReq.Header.Set("Content-Type", "application/json")
	r.ServeHTTP(createRec, createReq)
	if createRec.Code != http.StatusCreated {
		t.Fatalf("create status=%d body=%s", createRec.Code, createRec.Body.String())
	}

	var created TaskPayload
	if err := json.Unmarshal(createRec.Body.Bytes(), &created); err != nil {
		t.Fatalf("unmarshal create response: %v", err)
	}
	if created.Source == nil {
		t.Fatalf("expected source in create response")
	}
	if created.Source.Type != "meeting" {
		t.Fatalf("expected source.type=meeting, got %q", created.Source.Type)
	}
	if created.Source.MeetingCode != "123-456-789" {
		t.Fatalf("expected source.meetingCode, got %q", created.Source.MeetingCode)
	}
	if created.Source.MeetingTitle != "Weekly Product Sync" {
		t.Fatalf("expected source.meetingTitle, got %q", created.Source.MeetingTitle)
	}

	var persisted models.Task
	if err := db.First(&persisted, "id = ?", created.ID).Error; err != nil {
		t.Fatalf("load persisted task: %v", err)
	}
	if persisted.SourceType == nil || *persisted.SourceType != "meeting" {
		t.Fatalf("expected persisted source type meeting, got %#v", persisted.SourceType)
	}
	if persisted.SourceMeetingCode == nil || *persisted.SourceMeetingCode != "123-456-789" {
		t.Fatalf("expected persisted source meeting code, got %#v", persisted.SourceMeetingCode)
	}
	if persisted.SourceMeetingTitle == nil || *persisted.SourceMeetingTitle != "Weekly Product Sync" {
		t.Fatalf("expected persisted source meeting title, got %#v", persisted.SourceMeetingTitle)
	}
	if persisted.SourceMeetingTimestamp == nil {
		t.Fatalf("expected persisted meeting timestamp")
	}

	getRec := httptest.NewRecorder()
	getReq := httptest.NewRequest(
		http.MethodGet,
		"/projects/"+projectSlug+"/tasks/"+strconv.FormatInt(created.Number, 10),
		nil,
	)
	r.ServeHTTP(getRec, getReq)
	if getRec.Code != http.StatusOK {
		t.Fatalf("get status=%d body=%s", getRec.Code, getRec.Body.String())
	}

	var detail TaskPayload
	if err := json.Unmarshal(getRec.Body.Bytes(), &detail); err != nil {
		t.Fatalf("unmarshal detail response: %v", err)
	}
	if detail.Source == nil {
		t.Fatalf("expected source in detail response")
	}
	if detail.Source.MeetingCode != "123-456-789" {
		t.Fatalf("expected detail meetingCode, got %q", detail.Source.MeetingCode)
	}
}

func TestCreateTask_WithoutSourceMetadata(t *testing.T) {
	db, h, r := setup(t)
	teamID := "team-no-source"
	userID := "user-no-source"
	projectSlug := "proj-no-source"
	seedTaskSourceFixture(t, db, teamID, userID, projectSlug)
	addTaskSourceTestRoutes(r, h, teamID, userID)

	body := map[string]any{
		"title":       "Task without source",
		"projectSlug": projectSlug,
		"state":       "Todo",
		"progress":    0,
	}
	payload, _ := json.Marshal(body)

	createRec := httptest.NewRecorder()
	createReq := httptest.NewRequest(http.MethodPost, "/tasks", bytes.NewReader(payload))
	createReq.Header.Set("Content-Type", "application/json")
	r.ServeHTTP(createRec, createReq)
	if createRec.Code != http.StatusCreated {
		t.Fatalf("create status=%d body=%s", createRec.Code, createRec.Body.String())
	}

	var created TaskPayload
	if err := json.Unmarshal(createRec.Body.Bytes(), &created); err != nil {
		t.Fatalf("unmarshal create response: %v", err)
	}
	if created.Source != nil {
		t.Fatalf("expected nil source for task without metadata")
	}

	var persisted models.Task
	if err := db.First(&persisted, "id = ?", created.ID).Error; err != nil {
		t.Fatalf("load persisted task: %v", err)
	}
	if persisted.SourceType != nil || persisted.SourceMeetingCode != nil || persisted.SourceMeetingTitle != nil || persisted.SourceMeetingTimestamp != nil {
		t.Fatalf("expected persisted source fields to be nil")
	}
}
