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
	"github.com/google/uuid"
)

func TestCompleteSignup_CreatesGuestTeamMembershipAndCurrentTeam(t *testing.T) {
	db, h, r := setupCalls(t)

	teamID := uuid.New()
	project := models.Project{
		Slug:   "signup-proj-guest",
		Name:   "Signup Guest Project",
		TeamID: teamID.String(),
	}
	call := models.Call{
		ProjectSlug: project.Slug,
		RoomName:    "signup-room-guest",
		MeetingCode: "111-222-333",
		Title:       "Signup Guest Meeting",
		Status:      "scheduled",
		TeamID:      &teamID,
	}

	if err := db.Create(&models.Team{ID: teamID.String(), Name: "Signup Team"}).Error; err != nil {
		t.Fatalf("seed team: %v", err)
	}
	if err := db.Create(&project).Error; err != nil {
		t.Fatalf("seed project: %v", err)
	}
	if err := db.Create(&call).Error; err != nil {
		t.Fatalf("seed call: %v", err)
	}

	userID := uuid.New().String()
	r.Use(func(c *gin.Context) {
		c.Set("user.subject", userID)
		c.Set("user.email", "newguest@example.com")
		c.Set("user.name", "New Guest")
		c.Next()
	})
	r.POST("/auth/complete-signup", h.CompleteSignup)

	body := map[string]any{
		"inviteCode": call.MeetingCode,
		"isGuest":    true,
	}
	payload, _ := json.Marshal(body)
	req := httptest.NewRequest(http.MethodPost, "/auth/complete-signup", bytes.NewReader(payload))
	req.Header.Set("Content-Type", "application/json")
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusCreated {
		t.Fatalf("status=%d body=%s", w.Code, w.Body.String())
	}

	var user models.User
	if err := db.First(&user, "id = ?", userID).Error; err != nil {
		t.Fatalf("user should exist: %v", err)
	}

	var tm models.TeamMember
	if err := db.First(&tm, "team_id = ? AND user_id = ?", teamID.String(), userID).Error; err != nil {
		t.Fatalf("team membership should exist: %v", err)
	}
	if tm.Role != "guest" {
		t.Fatalf("expected team role guest, got %q", tm.Role)
	}

	var pm models.ProjectMember
	if err := db.First(&pm, "team_id = ? AND project_slug = ? AND user_id = ?", teamID.String(), project.Slug, userID).Error; err != nil {
		t.Fatalf("project membership should exist: %v", err)
	}
	if pm.Role != "guest" {
		t.Fatalf("expected project role guest, got %q", pm.Role)
	}

	var current models.UserCurrentTeam
	if err := db.First(&current, "user_id = ?", userID).Error; err != nil {
		t.Fatalf("current team should exist: %v", err)
	}
	if current.TeamID != teamID.String() {
		t.Fatalf("expected current team %q, got %q", teamID.String(), current.TeamID)
	}
}

func TestCompleteSignup_DoesNotDowngradeExistingMemberTeamRole(t *testing.T) {
	db, h, r := setupCalls(t)

	teamID := uuid.New()
	project := models.Project{
		Slug:   "signup-proj-existing-member",
		Name:   "Signup Existing Member Project",
		TeamID: teamID.String(),
	}
	call := models.Call{
		ProjectSlug: project.Slug,
		RoomName:    "signup-room-existing-member",
		MeetingCode: "444-555-666",
		Title:       "Signup Existing Member Meeting",
		Status:      "scheduled",
		TeamID:      &teamID,
	}

	if err := db.Create(&models.Team{ID: teamID.String(), Name: "Existing Team"}).Error; err != nil {
		t.Fatalf("seed team: %v", err)
	}
	if err := db.Create(&project).Error; err != nil {
		t.Fatalf("seed project: %v", err)
	}
	if err := db.Create(&call).Error; err != nil {
		t.Fatalf("seed call: %v", err)
	}

	userID := uuid.New().String()
	now := time.Now().UTC()
	if err := db.Create(&models.User{
		ID:           userID,
		Email:        "member@example.com",
		Name:         "Existing Member",
		LastAuthedAt: &now,
		CreatedAt:    now,
		UpdatedAt:    now,
	}).Error; err != nil {
		t.Fatalf("seed user: %v", err)
	}
	if err := db.Create(&models.TeamMember{
		TeamID:  teamID.String(),
		UserID:  userID,
		Email:   "member@example.com",
		Name:    "Existing Member",
		Role:    "member",
		AddedAt: now,
	}).Error; err != nil {
		t.Fatalf("seed team member: %v", err)
	}

	r.Use(func(c *gin.Context) {
		c.Set("user.subject", userID)
		c.Set("user.email", "member@example.com")
		c.Set("user.name", "Existing Member")
		c.Next()
	})
	r.POST("/auth/complete-signup", h.CompleteSignup)

	body := map[string]any{
		"inviteCode": call.MeetingCode,
		"isGuest":    true,
	}
	payload, _ := json.Marshal(body)
	req := httptest.NewRequest(http.MethodPost, "/auth/complete-signup", bytes.NewReader(payload))
	req.Header.Set("Content-Type", "application/json")
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("status=%d body=%s", w.Code, w.Body.String())
	}

	var tm models.TeamMember
	if err := db.First(&tm, "team_id = ? AND user_id = ?", teamID.String(), userID).Error; err != nil {
		t.Fatalf("team membership should exist: %v", err)
	}
	if tm.Role != "member" {
		t.Fatalf("expected existing role member to remain unchanged, got %q", tm.Role)
	}

	var current models.UserCurrentTeam
	if err := db.First(&current, "user_id = ?", userID).Error; err != nil {
		t.Fatalf("current team should exist: %v", err)
	}
	if current.TeamID != teamID.String() {
		t.Fatalf("expected current team %q, got %q", teamID.String(), current.TeamID)
	}
}
