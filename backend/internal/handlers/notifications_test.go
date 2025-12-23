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
	"github.com/google/uuid"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
)

func setupNotifications(t *testing.T) (*gorm.DB, *Handler, *gin.Engine) {
	t.Helper()
	gin.SetMode(gin.TestMode)
	db, err := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{})
	if err != nil {
		t.Fatalf("db: %v", err)
	}
	if err := db.AutoMigrate(&models.User{}, &models.Team{}, &models.TeamMember{}, &models.Project{}, &models.Video{}, &models.Comment{}, &models.Notification{}); err != nil {
		t.Fatalf("migrate: %v", err)
	}
	// Skip LiveKit initialization by setting env vars
	os.Setenv("LIVEKIT_API_KEY", "test-key")
	os.Setenv("LIVEKIT_API_SECRET", "test-secret")
	os.Setenv("LIVEKIT_API_URL", "http://localhost:7880")
	defer os.Unsetenv("LIVEKIT_API_KEY")
	defer os.Unsetenv("LIVEKIT_API_SECRET")
	defer os.Unsetenv("LIVEKIT_API_URL")
	h := New(db)
	r := gin.New()
	r.Use(gin.Recovery())
	return db, h, r
}

func strPtr(s string) *string {
	return &s
}

func TestListNotifications(t *testing.T) {
	db, h, r := setupNotifications(t)

	// Create test user
	user := models.User{
		ID:    "user-notif-list",
		Name:  "Test User",
		Email: "notif@test.com",
	}
	if err := db.Create(&user).Error; err != nil {
		t.Fatal(err)
	}

	// Create notifications
	notifs := []models.Notification{
		{
			ID:      uuid.NewString(),
			UserID:  user.ID,
			Type:    models.NotificationTypeComment,
			Title:   "New comment",
			Message: "Someone commented on your video",
			LinkURL: strPtr("/projects/test/video1"),
			Read:    false,
		},
		{
			ID:      uuid.NewString(),
			UserID:  user.ID,
			Type:    models.NotificationTypeComment,
			Title:   "Another comment",
			Message: "Another comment on your video",
			LinkURL: strPtr("/projects/test/video2"),
			Read:    true,
		},
	}
	for _, n := range notifs {
		if err := db.Create(&n).Error; err != nil {
			t.Fatal(err)
		}
	}

	// Setup router with user context
	r.Use(func(c *gin.Context) {
		c.Set("user.subject", user.ID)
		c.Next()
	})
	r.GET("/notifications", h.ListNotifications)

	// Test: List all notifications
	w := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "/notifications", nil)
	r.ServeHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("expected 200 status, got %d: %s", w.Code, w.Body.String())
	}

	var result []models.Notification
	if err := json.Unmarshal(w.Body.Bytes(), &result); err != nil {
		t.Fatalf("failed to parse response: %v", err)
	}

	if len(result) != 2 {
		t.Fatalf("expected 2 notifications, got %d", len(result))
	}

	// Test: List only unread notifications
	w = httptest.NewRecorder()
	req = httptest.NewRequest(http.MethodGet, "/notifications?unread=true", nil)
	r.ServeHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("expected 200 status, got %d: %s", w.Code, w.Body.String())
	}

	if err := json.Unmarshal(w.Body.Bytes(), &result); err != nil {
		t.Fatalf("failed to parse response: %v", err)
	}

	if len(result) != 1 {
		t.Fatalf("expected 1 unread notification, got %d", len(result))
	}

	if result[0].Read {
		t.Error("expected notification to be unread")
	}
}

func TestGetUnreadCount(t *testing.T) {
	db, h, r := setupNotifications(t)

	// Create test user
	user := models.User{
		ID:    "user-unread-count",
		Name:  "Test User",
		Email: "count@test.com",
	}
	if err := db.Create(&user).Error; err != nil {
		t.Fatal(err)
	}

	// Create notifications (3 unread, 2 read)
	for i := 0; i < 5; i++ {
		notif := models.Notification{
			ID:      uuid.NewString(),
			UserID:  user.ID,
			Type:    models.NotificationTypeComment,
			Title:   "Test notification",
			Message: "Test message",
			LinkURL: strPtr("/test"),
			Read:    i >= 3, // First 3 are unread
		}
		if err := db.Create(&notif).Error; err != nil {
			t.Fatal(err)
		}
	}

	// Setup router with user context
	r.Use(func(c *gin.Context) {
		c.Set("user.subject", user.ID)
		c.Next()
	})
	r.GET("/notifications/unread-count", h.GetUnreadCount)

	w := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "/notifications/unread-count", nil)
	r.ServeHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("expected 200 status, got %d: %s", w.Code, w.Body.String())
	}

	var result map[string]int64
	if err := json.Unmarshal(w.Body.Bytes(), &result); err != nil {
		t.Fatalf("failed to parse response: %v", err)
	}

	if result["count"] != 3 {
		t.Fatalf("expected unread count of 3, got %d", result["count"])
	}
}

func TestMarkNotificationRead(t *testing.T) {
	db, h, r := setupNotifications(t)

	// Create test user
	user := models.User{
		ID:    "user-mark-read",
		Name:  "Test User",
		Email: "read@test.com",
	}
	if err := db.Create(&user).Error; err != nil {
		t.Fatal(err)
	}

	// Create unread notification
	notif := models.Notification{
		ID:      uuid.NewString(),
		UserID:  user.ID,
		Type:    models.NotificationTypeComment,
		Title:   "Test notification",
		Message: "Test message",
		LinkURL: strPtr("/test"),
		Read:    false,
	}
	if err := db.Create(&notif).Error; err != nil {
		t.Fatal(err)
	}

	// Setup router with user context
	r.Use(func(c *gin.Context) {
		c.Set("user.subject", user.ID)
		c.Next()
	})
	r.PATCH("/notifications/:id/read", h.MarkNotificationRead)

	w := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodPatch, "/notifications/"+notif.ID+"/read", nil)
	r.ServeHTTP(w, req)

	if w.Code != http.StatusNoContent {
		t.Fatalf("expected 204 status, got %d: %s", w.Code, w.Body.String())
	}

	// Verify notification is marked as read
	var updated models.Notification
	if err := db.First(&updated, "id = ?", notif.ID).Error; err != nil {
		t.Fatal(err)
	}

	if !updated.Read {
		t.Error("expected notification to be marked as read")
	}

	if updated.ReadAt == nil {
		t.Error("expected ReadAt to be set")
	}
}

func TestMarkNotificationUnread(t *testing.T) {
	db, h, r := setupNotifications(t)

	// Create test user
	user := models.User{
		ID:    "user-mark-unread",
		Name:  "Test User",
		Email: "unread@test.com",
	}
	if err := db.Create(&user).Error; err != nil {
		t.Fatal(err)
	}

	// Create read notification
	now := time.Now()
	notif := models.Notification{
		ID:      uuid.NewString(),
		UserID:  user.ID,
		Type:    models.NotificationTypeComment,
		Title:   "Test notification",
		Message: "Test message",
		LinkURL: strPtr("/test"),
		Read:    true,
		ReadAt:  &now,
	}
	if err := db.Create(&notif).Error; err != nil {
		t.Fatal(err)
	}

	// Setup router with user context
	r.Use(func(c *gin.Context) {
		c.Set("user.subject", user.ID)
		c.Next()
	})
	r.PATCH("/notifications/:id/unread", h.MarkNotificationUnread)

	w := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodPatch, "/notifications/"+notif.ID+"/unread", nil)
	r.ServeHTTP(w, req)

	if w.Code != http.StatusNoContent {
		t.Fatalf("expected 204 status, got %d: %s", w.Code, w.Body.String())
	}

	// Verify notification is marked as unread
	var updated models.Notification
	if err := db.First(&updated, "id = ?", notif.ID).Error; err != nil {
		t.Fatal(err)
	}

	if updated.Read {
		t.Error("expected notification to be marked as unread")
	}

	if updated.ReadAt != nil {
		t.Error("expected ReadAt to be nil")
	}
}

func TestMarkAllNotificationsRead(t *testing.T) {
	db, h, r := setupNotifications(t)

	// Create test user
	user := models.User{
		ID:    "user-mark-all-read",
		Name:  "Test User",
		Email: "markall@test.com",
	}
	if err := db.Create(&user).Error; err != nil {
		t.Fatal(err)
	}

	// Create multiple unread notifications
	for i := 0; i < 5; i++ {
		notif := models.Notification{
			ID:      uuid.NewString(),
			UserID:  user.ID,
			Type:    models.NotificationTypeComment,
			Title:   "Test notification",
			Message: "Test message",
			LinkURL: strPtr("/test"),
			Read:    false,
		}
		if err := db.Create(&notif).Error; err != nil {
			t.Fatal(err)
		}
	}

	// Setup router with user context
	r.Use(func(c *gin.Context) {
		c.Set("user.subject", user.ID)
		c.Next()
	})
	r.POST("/notifications/read-all", h.MarkAllNotificationsRead)

	w := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodPost, "/notifications/read-all", nil)
	r.ServeHTTP(w, req)

	if w.Code != http.StatusNoContent {
		t.Fatalf("expected 204 status, got %d: %s", w.Code, w.Body.String())
	}

	// Verify all notifications are marked as read
	var unreadCount int64
	if err := db.Model(&models.Notification{}).Where("user_id = ? AND read = ?", user.ID, false).Count(&unreadCount).Error; err != nil {
		t.Fatal(err)
	}

	if unreadCount != 0 {
		t.Fatalf("expected 0 unread notifications, got %d", unreadCount)
	}
}

func TestCreateCommentNotification(t *testing.T) {
	db, h, _ := setupNotifications(t)

	// Create test users
	owner := models.User{
		ID:    "owner-notif",
		Name:  "Video Owner",
		Email: "owner@test.com",
	}
	if err := db.Create(&owner).Error; err != nil {
		t.Fatal(err)
	}

	commenter := models.User{
		ID:    "commenter-notif",
		Name:  "Commenter",
		Email: "commenter@test.com",
	}
	if err := db.Create(&commenter).Error; err != nil {
		t.Fatal(err)
	}

	// Create team and project
	team := models.Team{
		ID:   "team-notif",
		Name: "Test Team",
	}
	if err := db.Create(&team).Error; err != nil {
		t.Fatal(err)
	}

	project := models.Project{
		Slug:   "test-project",
		TeamID: team.ID,
		Name:   "Test Project",
	}
	if err := db.Create(&project).Error; err != nil {
		t.Fatal(err)
	}

	// Create video
	video := models.Video{
		ID:          "video-notif",
		TeamID:      team.ID,
		ProjectSlug: project.Slug,
		Title:       "Test Video",
		State:       models.VideoStateReady,
	}
	if err := db.Create(&video).Error; err != nil {
		t.Fatal(err)
	}

	// Create comment
	comment := models.Comment{
		VideoID:  video.ID,
		AuthorID: commenter.ID,
		Text:     "Great video!",
	}
	if err := db.Create(&comment).Error; err != nil {
		t.Fatal(err)
	}

	// Create notification using the helper
	h.createCommentNotification(video.ID, comment.ID, owner.ID, commenter.ID, commenter.Name, video.Title, project.Slug)

	// Verify notification was created
	var notif models.Notification
	if err := db.Where("user_id = ? AND video_id = ? AND comment_id = ?", owner.ID, video.ID, comment.ID).First(&notif).Error; err != nil {
		t.Fatalf("notification not found: %v", err)
	}

	if notif.Type != models.NotificationTypeComment {
		t.Errorf("expected type %s, got %s", models.NotificationTypeComment, notif.Type)
	}

	if notif.ActorID == nil || *notif.ActorID != commenter.ID {
		t.Errorf("expected actor ID %s, got %v", commenter.ID, notif.ActorID)
	}

	if notif.Read {
		t.Error("expected notification to be unread")
	}

	expectedURL := "/projects/" + project.Slug + "/" + video.ID + "?commentId=" + comment.ID
	if notif.LinkURL == nil || *notif.LinkURL != expectedURL {
		t.Errorf("expected link URL %s, got %v", expectedURL, notif.LinkURL)
	}
}

func TestNotificationPermissions(t *testing.T) {
	db, h, r := setupNotifications(t)

	// Create two test users
	user1 := models.User{
		ID:    "user1-perm",
		Name:  "User 1",
		Email: "user1@test.com",
	}
	if err := db.Create(&user1).Error; err != nil {
		t.Fatal(err)
	}

	user2 := models.User{
		ID:    "user2-perm",
		Name:  "User 2",
		Email: "user2@test.com",
	}
	if err := db.Create(&user2).Error; err != nil {
		t.Fatal(err)
	}

	// Create notification for user1
	notif := models.Notification{
		ID:      uuid.NewString(),
		UserID:  user1.ID,
		Type:    models.NotificationTypeComment,
		Title:   "Test notification",
		Message: "Test message",
		LinkURL: strPtr("/test"),
		Read:    false,
	}
	if err := db.Create(&notif).Error; err != nil {
		t.Fatal(err)
	}

	// Setup router with user2 context (trying to access user1's notification)
	r.Use(func(c *gin.Context) {
		c.Set("user.subject", user2.ID)
		c.Next()
	})
	r.PATCH("/notifications/:id/read", h.MarkNotificationRead)

	// Try to mark user1's notification as read while logged in as user2
	w := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodPatch, "/notifications/"+notif.ID+"/read", nil)
	r.ServeHTTP(w, req)

	if w.Code != http.StatusNotFound {
		t.Fatalf("expected 404 status (notification not found), got %d: %s", w.Code, w.Body.String())
	}

	// Verify notification was NOT marked as read
	var unchanged models.Notification
	if err := db.First(&unchanged, "id = ?", notif.ID).Error; err != nil {
		t.Fatal(err)
	}

	if unchanged.Read {
		t.Error("notification should not have been marked as read by unauthorized user")
	}
}

func TestNotificationWithMissingVideo(t *testing.T) {
	db, h, r := setupNotifications(t)

	// Create test user (owner)
	owner := models.User{
		ID:    "owner-missing-video",
		Name:  "Video Owner",
		Email: "owner@test.com",
	}
	if err := db.Create(&owner).Error; err != nil {
		t.Fatal(err)
	}

	// Create commenter
	commenter := models.User{
		ID:    "commenter-missing",
		Name:  "Commenter",
		Email: "commenter@test.com",
	}
	if err := db.Create(&commenter).Error; err != nil {
		t.Fatal(err)
	}

	// Create team and project
	team := models.Team{
		ID:   "team-missing",
		Name: "Test Team",
	}
	if err := db.Create(&team).Error; err != nil {
		t.Fatal(err)
	}

	project := models.Project{
		Slug:   "test-project-missing",
		TeamID: team.ID,
		Name:   "Test Project",
	}
	if err := db.Create(&project).Error; err != nil {
		t.Fatal(err)
	}

	// Create video but assign to commenter (not owner) to simulate uploaded_by != current user
	video := models.Video{
		ID:           "video-missing",
		TeamID:       team.ID,
		ProjectSlug:  project.Slug,
		Title:        "Test Video",
		State:        models.VideoStateReady,
		UploadedByID: &owner.ID,
	}
	if err := db.Create(&video).Error; err != nil {
		t.Fatal(err)
	}

	// Create comment
	commentContent := bytes.NewBufferString(`{"text": "Test comment"}`)

	// Setup router
	r.Use(func(c *gin.Context) {
		c.Set("user.subject", commenter.ID)
		c.Set("team.id", team.ID)
		c.Next()
	})
	r.POST("/videos/:id/comments", h.AddComment)

	w := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodPost, "/videos/"+video.ID+"/comments", commentContent)
	req.Header.Set("Content-Type", "application/json")
	r.ServeHTTP(w, req)

	if w.Code != http.StatusCreated {
		t.Fatalf("expected 201 status, got %d: %s", w.Code, w.Body.String())
	}

	// Verify notification was created for the owner
	var notif models.Notification
	if err := db.Where("user_id = ? AND video_id = ?", owner.ID, video.ID).First(&notif).Error; err != nil {
		t.Fatalf("notification should have been created: %v", err)
	}

	if notif.ActorID == nil || *notif.ActorID != commenter.ID {
		t.Errorf("expected actor ID %s, got %v", commenter.ID, notif.ActorID)
	}
}

func TestCreateMentionNotifications(t *testing.T) {
	db, h, _ := setupNotifications(t)

	actor := models.User{ID: "actor-mention", Name: "Actor", Email: "actor@test.com"}
	target := models.User{ID: "target-mention", Name: "Mentioned", Email: "target@test.com"}
	if err := db.Create(&actor).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Create(&target).Error; err != nil {
		t.Fatal(err)
	}

	team := models.Team{ID: "team-mention", Name: "Test Team"}
	if err := db.Create(&team).Error; err != nil {
		t.Fatal(err)
	}

	project := models.Project{Slug: "project-mention", TeamID: team.ID, Name: "Test Project"}
	if err := db.Create(&project).Error; err != nil {
		t.Fatal(err)
	}

	video := models.Video{ID: "video-mention", TeamID: team.ID, ProjectSlug: project.Slug, Title: "Test Video", State: models.VideoStateReady}
	if err := db.Create(&video).Error; err != nil {
		t.Fatal(err)
	}

	commentID := uuid.NewString()
	h.createMentionNotifications(video.ID, commentID, []string{target.ID}, actor.ID, actor.Name, video.Title, project.Slug)

	var notif models.Notification
	if err := db.Where("user_id = ? AND comment_id = ?", target.ID, commentID).First(&notif).Error; err != nil {
		t.Fatalf("mention notification not created: %v", err)
	}

	if notif.Type != models.NotificationTypeMention {
		t.Fatalf("expected mention type, got %s", notif.Type)
	}

	if notif.ActorID == nil || *notif.ActorID != actor.ID {
		t.Fatalf("expected actor %s, got %v", actor.ID, notif.ActorID)
	}

	expectedURL := "/projects/" + project.Slug + "/" + video.ID + "?commentId=" + commentID
	if notif.LinkURL == nil || *notif.LinkURL != expectedURL {
		t.Fatalf("expected link URL %s, got %v", expectedURL, notif.LinkURL)
	}
}

func TestResolveMentionedUserIDs(t *testing.T) {
	db, h, _ := setupNotifications(t)

	team := models.Team{ID: "team-resolve", Name: "Team"}
	if err := db.Create(&team).Error; err != nil {
		t.Fatal(err)
	}

	user1 := models.User{ID: "user-alice", Name: "Alice", Email: "alice@test.com"}
	user2 := models.User{ID: "user-bob", Name: "Bob", Email: "bob@test.com"}
	if err := db.Create(&user1).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Create(&user2).Error; err != nil {
		t.Fatal(err)
	}

	members := []models.TeamMember{
		{TeamID: team.ID, UserID: user1.ID, Name: "Alice"},
		{TeamID: team.ID, UserID: user2.ID, Name: "Bob"},
	}
	for _, m := range members {
		if err := db.Create(&m).Error; err != nil {
			t.Fatal(err)
		}
	}

	ids := h.resolveMentionedUserIDs(team.ID, []string{"alice", "bob", "ALICE"})
	expected := map[string]struct{}{user1.ID: {}, user2.ID: {}}

	if len(ids) != len(expected) {
		t.Fatalf("expected %d ids, got %d", len(expected), len(ids))
	}

	for _, id := range ids {
		if _, ok := expected[id]; !ok {
			t.Fatalf("unexpected id %s", id)
		}
		delete(expected, id)
	}

	if len(expected) != 0 {
		t.Fatalf("missing expected ids: %v", expected)
	}
}
