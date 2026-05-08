package handlers

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"testing"
	"time"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/gin-gonic/gin"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
)

func setupFullHandlersTest(t *testing.T) (*gorm.DB, *Handler, *gin.Engine) {
	t.Helper()
	gin.SetMode(gin.TestMode)
	db, err := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{})
	if err != nil {
		t.Fatalf("db: %v", err)
	}
	if err := db.AutoMigrate(
		&models.Team{},
		&models.TeamMember{},
		&models.TeamInvite{},
		&models.User{},
		&models.UserCurrentTeam{},
		&models.Project{},
		&models.ProjectMember{},
		&models.Video{},
		&models.ShareLink{},
		&models.Task{},
		&models.TaskAssignee{},
		&models.TaskDependency{},
		&models.TaskSequence{},
		&models.TaskStatePreset{},
		&models.TaskActivity{},
	); err != nil {
		t.Fatalf("migrate: %v", err)
	}
	// Set LiveKit env vars for testing
	os.Setenv("LIVEKIT_API_KEY", "test-key")
	os.Setenv("LIVEKIT_API_SECRET", "test-secret")
	os.Setenv("LIVEKIT_API_URL", "http://localhost:7880")
	h := New(db)
	r := gin.New()
	r.Use(gin.Recovery())
	return db, h, r
}

func TestListMyTeams_ReturnsTeamsForUser(t *testing.T) {
	db, h, r := setupFullHandlersTest(t)
	userID := "user-1"

	teams := []models.Team{
		{ID: "team-1", Name: "Alpha"},
		{ID: "team-2", Name: "Beta"},
	}
	for _, team := range teams {
		if err := db.Create(&team).Error; err != nil {
			t.Fatalf("seed team: %v", err)
		}
	}
	if err := db.Create(&models.TeamMember{TeamID: "team-1", UserID: userID, Role: "owner"}).Error; err != nil {
		t.Fatalf("seed owner: %v", err)
	}
	if err := db.Create(&models.TeamMember{TeamID: "team-2", UserID: userID, Role: "member"}).Error; err != nil {
		t.Fatalf("seed member: %v", err)
	}

	r.Use(func(c *gin.Context) {
		c.Set("user.subject", userID)
		c.Next()
	})
	r.GET("/teams", h.ListMyTeams)

	req := httptest.NewRequest(http.MethodGet, "/teams", nil)
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("status=%d body=%s", w.Code, w.Body.String())
	}

	var resp []map[string]any
	if err := json.Unmarshal(w.Body.Bytes(), &resp); err != nil {
		t.Fatalf("unmarshal: %v", err)
	}
	if len(resp) != 2 {
		t.Fatalf("expected 2 teams, got %d", len(resp))
	}
	names := map[string]bool{}
	for _, item := range resp {
		if name, ok := item["name"].(string); ok {
			names[name] = true
		}
	}
	if !names["Alpha"] || !names["Beta"] {
		t.Fatalf("missing teams: %v", names)
	}
}

func TestInviteTeamMembers_AddsMembersWhenOwner(t *testing.T) {
	db, h, r := setupFullHandlersTest(t)
	teamID := "team-1"
	ownerID := "owner-1"

	if err := db.Create(&models.Team{ID: teamID, Name: "Owners"}).Error; err != nil {
		t.Fatalf("seed team: %v", err)
	}
	if err := db.Create(&models.TeamMember{TeamID: teamID, UserID: ownerID, Email: "owner@example.com", Role: "owner"}).Error; err != nil {
		t.Fatalf("seed owner: %v", err)
	}

	r.Use(func(c *gin.Context) {
		c.Set("user.subject", ownerID)
		c.Set("user.email", "owner@example.com")
		c.Next()
	})
	r.POST("/teams/:teamId/members", h.InviteTeamMembers)

	body := map[string]any{"userIds": []string{"member-1"}, "role": "member"}
	payload, _ := json.Marshal(body)
	req := httptest.NewRequest(http.MethodPost, "/teams/"+teamID+"/members", bytes.NewReader(payload))
	req.Header.Set("Content-Type", "application/json")
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("status=%d body=%s", w.Code, w.Body.String())
	}

	var resp struct {
		Added []struct {
			UserID string `json:"userId"`
			Role   string `json:"role"`
		} `json:"added"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &resp); err != nil {
		t.Fatalf("unmarshal: %v", err)
	}
	if len(resp.Added) != 1 || resp.Added[0].UserID != "member-1" {
		t.Fatalf("unexpected response: %+v", resp)
	}

	var member models.TeamMember
	if err := db.First(&member, "team_id = ? AND user_id = ?", teamID, "member-1").Error; err != nil {
		t.Fatalf("member not inserted: %v", err)
	}
	if member.Role != "member" {
		t.Fatalf("unexpected role: %s", member.Role)
	}
}

func TestInviteTeamMembers_RequiresOwnerRole(t *testing.T) {
	db, h, r := setupFullHandlersTest(t)
	teamID := "team-1"
	userID := "member-1"

	if err := db.Create(&models.Team{ID: teamID, Name: "Owners"}).Error; err != nil {
		t.Fatalf("seed team: %v", err)
	}
	if err := db.Create(&models.TeamMember{TeamID: teamID, UserID: userID, Email: "member@example.com", Role: "member"}).Error; err != nil {
		t.Fatalf("seed member: %v", err)
	}

	r.Use(func(c *gin.Context) {
		c.Set("user.subject", userID)
		c.Set("user.email", "member@example.com")
		c.Next()
	})
	r.POST("/teams/:teamId/members", h.InviteTeamMembers)

	body := map[string]any{"userIds": []string{"candidate-1"}}
	payload, _ := json.Marshal(body)
	req := httptest.NewRequest(http.MethodPost, "/teams/"+teamID+"/members", bytes.NewReader(payload))
	req.Header.Set("Content-Type", "application/json")
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusForbidden {
		t.Fatalf("expected 403, got %d", w.Code)
	}

	var count int64
	if err := db.Model(&models.TeamMember{}).Where("team_id = ? AND user_id = ?", teamID, "candidate-1").Count(&count).Error; err != nil {
		t.Fatalf("count members: %v", err)
	}
	if count != 0 {
		t.Fatalf("unexpected member inserted")
	}
}

func TestGenerateInviteCode_ReusesActiveToken(t *testing.T) {
	_, h, r := setupFullHandlersTest(t)
	teamID := "team-42"

	if err := h.DB.Create(&models.Team{ID: teamID, Name: "Integration"}).Error; err != nil {
		t.Fatalf("seed team: %v", err)
	}

	r.Use(func(c *gin.Context) {
		c.Set("user.subject", "owner")
		c.Next()
	})
	r.GET("/teams/invitecode/:teamId", h.GenerateInviteCode)

	req := httptest.NewRequest(http.MethodGet, "/teams/invitecode/"+teamID, nil)
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)
	if w.Code != http.StatusOK {
		t.Fatalf("first status=%d body=%s", w.Code, w.Body.String())
	}
	var first GetTeamInviteCodeResponse
	if err := json.Unmarshal(w.Body.Bytes(), &first); err != nil {
		t.Fatalf("unmarshal first: %v", err)
	}
	if first.Code == "" {
		t.Fatalf("expected code")
	}

	req2 := httptest.NewRequest(http.MethodGet, "/teams/invitecode/"+teamID, nil)
	w2 := httptest.NewRecorder()
	r.ServeHTTP(w2, req2)
	if w2.Code != http.StatusOK {
		t.Fatalf("second status=%d body=%s", w2.Code, w2.Body.String())
	}
	var second GetTeamInviteCodeResponse
	if err := json.Unmarshal(w2.Body.Bytes(), &second); err != nil {
		t.Fatalf("unmarshal second: %v", err)
	}
	if second.Code != first.Code {
		t.Fatalf("expected same code, got %q vs %q", second.Code, first.Code)
	}

	var count int64
	if err := h.DB.Model(&models.TeamInvite{}).Where("team_id = ?", teamID).Count(&count).Error; err != nil {
		t.Fatalf("count invites: %v", err)
	}
	if count != 1 {
		t.Fatalf("expected single invite, got %d", count)
	}

	var inv models.TeamInvite
	if err := h.DB.First(&inv, "team_id = ? AND token = ?", teamID, first.Code).Error; err != nil {
		t.Fatalf("load invite: %v", err)
	}
	if inv.Role != "member" {
		t.Fatalf("expected invite role member, got %q", inv.Role)
	}
}

func TestJoinTeam_UpgradesGuestToMemberViaMemberInvite(t *testing.T) {
	db, h, r := setupFullHandlersTest(t)
	teamID := "team-upgrade"
	userID := "user-guest"

	if err := db.Create(&models.Team{ID: teamID, Name: "Upgrade Team"}).Error; err != nil {
		t.Fatalf("seed team: %v", err)
	}
	if err := db.Create(&models.TeamMember{
		TeamID:  teamID,
		UserID:  userID,
		Email:   "guest@example.com",
		Name:    "Guest User",
		Role:    "guest",
		AddedAt: time.Now().UTC(),
	}).Error; err != nil {
		t.Fatalf("seed team member: %v", err)
	}
	if err := db.Create(&models.TeamInvite{
		ID:        "invite-member-upgrade",
		TeamID:    teamID,
		Email:     "",
		Role:      "member",
		Token:     "1234",
		CreatedAt: time.Now().UTC(),
		ExpiresAt: time.Now().UTC().Add(2 * time.Hour),
	}).Error; err != nil {
		t.Fatalf("seed team invite: %v", err)
	}

	r.Use(func(c *gin.Context) {
		c.Set("user.subject", userID)
		c.Set("user.email", "guest@example.com")
		c.Set("user.name", "Guest User")
		c.Next()
	})
	r.POST("/teams/join/:code", h.JoinTeam)

	req := httptest.NewRequest(http.MethodPost, "/teams/join/1234", bytes.NewReader([]byte(`{}`)))
	req.Header.Set("Content-Type", "application/json")
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("status=%d body=%s", w.Code, w.Body.String())
	}

	var member models.TeamMember
	if err := db.First(&member, "team_id = ? AND user_id = ?", teamID, userID).Error; err != nil {
		t.Fatalf("load member: %v", err)
	}
	if member.Role != "member" {
		t.Fatalf("expected upgraded role member, got %q", member.Role)
	}
}

func TestJoinTeam_BlankInviteRoleDefaultsToMember(t *testing.T) {
	db, h, r := setupFullHandlersTest(t)
	teamID := "team-legacy-invite"
	userID := "new-user"

	if err := db.Create(&models.Team{ID: teamID, Name: "Legacy Team"}).Error; err != nil {
		t.Fatalf("seed team: %v", err)
	}
	if err := db.Create(&models.TeamInvite{
		ID:        "invite-legacy-blank-role",
		TeamID:    teamID,
		Email:     "",
		Role:      "",
		Token:     "5678",
		CreatedAt: time.Now().UTC(),
		ExpiresAt: time.Now().UTC().Add(2 * time.Hour),
	}).Error; err != nil {
		t.Fatalf("seed team invite: %v", err)
	}

	r.Use(func(c *gin.Context) {
		c.Set("user.subject", userID)
		c.Set("user.email", "newuser@example.com")
		c.Set("user.name", "New User")
		c.Next()
	})
	r.POST("/teams/join/:code", h.JoinTeam)

	req := httptest.NewRequest(http.MethodPost, "/teams/join/5678", bytes.NewReader([]byte(`{}`)))
	req.Header.Set("Content-Type", "application/json")
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("status=%d body=%s", w.Code, w.Body.String())
	}

	var member models.TeamMember
	if err := db.First(&member, "team_id = ? AND user_id = ?", teamID, userID).Error; err != nil {
		t.Fatalf("load member: %v", err)
	}
	if member.Role != "member" {
		t.Fatalf("expected member role for legacy blank invite, got %q", member.Role)
	}

	var invite models.TeamInvite
	if err := db.First(&invite, "id = ?", "invite-legacy-blank-role").Error; err != nil {
		t.Fatalf("reload invite: %v", err)
	}
	if invite.Role != "member" {
		t.Fatalf("expected normalized invite role member, got %q", invite.Role)
	}
}

func TestRevokeShare_VideoUploaderAllowed(t *testing.T) {
	db, h, r := setupFullHandlersTest(t)
	teamID := "team-1"
	projectSlug := "proj-alpha"
	uploaderID := "uploader-1"

	if err := db.Create(&models.Project{TeamID: teamID, Slug: projectSlug, Name: "Alpha"}).Error; err != nil {
		t.Fatalf("seed project: %v", err)
	}
	if err := db.Create(&models.ProjectMember{TeamID: teamID, ProjectSlug: projectSlug, UserID: uploaderID, Role: "member"}).Error; err != nil {
		t.Fatalf("seed membership: %v", err)
	}
	video := models.Video{TeamID: teamID, ID: "vid-1", Title: "Clip", ProjectSlug: projectSlug, UploadedByID: &uploaderID, State: models.VideoStateReady}
	if err := db.Create(&video).Error; err != nil {
		t.Fatalf("seed video: %v", err)
	}
	if err := db.Create(&models.ShareLink{ID: "sl-video", TeamID: teamID, ResourceType: "video", ResourceID: video.ID}).Error; err != nil {
		t.Fatalf("seed share link: %v", err)
	}

	r.Use(func(c *gin.Context) {
		c.Set("team.id", teamID)
		c.Set("user.subject", uploaderID)
		c.Next()
	})
	r.DELETE("/sharelinks/:id", h.RevokeShare)

	req := httptest.NewRequest(http.MethodDelete, "/sharelinks/sl-video", nil)
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusNoContent {
		t.Fatalf("expected 204, got %d body=%s", w.Code, w.Body.String())
	}

	var sl models.ShareLink
	if err := db.First(&sl, "id = ?", "sl-video").Error; err != nil {
		t.Fatalf("load share link: %v", err)
	}
	if sl.RevokedAt == nil {
		t.Fatalf("share link not revoked")
	}
}

func TestCreateVideoShare_AllowsProjectOwner(t *testing.T) {
	db, h, r := setupFullHandlersTest(t)
	teamID := "team-1"
	projectSlug := "proj-alpha"
	ownerID := "owner-1"
	uploaderID := "uploader-1"

	if err := db.Create(&models.Project{TeamID: teamID, Slug: projectSlug, Name: "Alpha"}).Error; err != nil {
		t.Fatalf("seed project: %v", err)
	}
	if err := db.Create(&models.ProjectMember{TeamID: teamID, ProjectSlug: projectSlug, UserID: ownerID, Role: "owner"}).Error; err != nil {
		t.Fatalf("seed owner: %v", err)
	}
	video := models.Video{TeamID: teamID, ID: "vid-1", Title: "Clip", ProjectSlug: projectSlug, UploadedByID: &uploaderID, State: models.VideoStateReady}
	if err := db.Create(&video).Error; err != nil {
		t.Fatalf("seed video: %v", err)
	}

	r.Use(func(c *gin.Context) {
		c.Set("team.id", teamID)
		c.Set("user.subject", ownerID)
		c.Next()
	})
	r.POST("/videos/:id/sharelinks", h.CreateVideoShare)

	req := httptest.NewRequest(http.MethodPost, "/videos/"+video.ID+"/sharelinks", nil)
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusCreated {
		t.Fatalf("expected 201, got %d body=%s", w.Code, w.Body.String())
	}

	var count int64
	if err := db.Model(&models.ShareLink{}).Where("resource_type = ? AND resource_id = ?", "video", video.ID).Count(&count).Error; err != nil {
		t.Fatalf("count share links: %v", err)
	}
	if count != 1 {
		t.Fatalf("expected 1 share link, got %d", count)
	}
}

func TestCreateVideoShare_ForbidsNonOwnerNonUploader(t *testing.T) {
	db, h, r := setupFullHandlersTest(t)
	teamID := "team-1"
	projectSlug := "proj-alpha"
	ownerID := "owner-1"
	memberID := "member-1"

	if err := db.Create(&models.Project{TeamID: teamID, Slug: projectSlug, Name: "Alpha"}).Error; err != nil {
		t.Fatalf("seed project: %v", err)
	}
	if err := db.Create(&models.ProjectMember{TeamID: teamID, ProjectSlug: projectSlug, UserID: ownerID, Role: "owner"}).Error; err != nil {
		t.Fatalf("seed owner: %v", err)
	}
	if err := db.Create(&models.ProjectMember{TeamID: teamID, ProjectSlug: projectSlug, UserID: memberID, Role: "member"}).Error; err != nil {
		t.Fatalf("seed member: %v", err)
	}
	if err := db.Create(&models.TeamMember{TeamID: teamID, UserID: memberID, Role: "member"}).Error; err != nil {
		t.Fatalf("seed team member: %v", err)
	}
	video := models.Video{TeamID: teamID, ID: "vid-1", Title: "Clip", ProjectSlug: projectSlug, UploadedByID: &ownerID, State: models.VideoStateReady}
	if err := db.Create(&video).Error; err != nil {
		t.Fatalf("seed video: %v", err)
	}

	r.Use(func(c *gin.Context) {
		c.Set("team.id", teamID)
		c.Set("user.subject", memberID)
		c.Next()
	})
	r.POST("/videos/:id/sharelinks", h.CreateVideoShare)

	req := httptest.NewRequest(http.MethodPost, "/videos/"+video.ID+"/sharelinks", nil)
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusForbidden {
		t.Fatalf("expected 403, got %d", w.Code)
	}

	var count int64
	if err := db.Model(&models.ShareLink{}).Where("resource_type = ?", "video").Count(&count).Error; err != nil {
		t.Fatalf("count share links: %v", err)
	}
	if count != 0 {
		t.Fatalf("unexpected share link created")
	}
}
