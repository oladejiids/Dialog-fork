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

func setup(t *testing.T) (*gorm.DB, *Handler, *gin.Engine) {
	t.Helper()
	gin.SetMode(gin.TestMode)
	// Note: Using SQLite in-memory for fast unit test isolation only.
	// Production only supports PostgreSQL.
	db, err := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{})
	if err != nil {
		t.Fatalf("db: %v", err)
	}
	if err := db.AutoMigrate(&models.User{}, &models.Team{}, &models.TeamMember{}, &models.TeamCompensationSettings{}, &models.TeamWeeklyReportRun{}, &models.TeamCompensationCycle{}, &models.TeamCompensationCycleMember{}, &models.TeamInvoiceDraft{}, &models.TeamInvoiceLine{}, &models.TeamInvoiceNumberSequence{}, &models.TeamProjectTierDeliverable{}, &models.TeamTierRescopeLog{}, &models.Project{}, &models.ProjectMember{}, &models.Video{}, &models.VideoView{}, &models.VideoWatchSegment{}, &models.Comment{}, &models.CaptionTrack{}, &models.ShareLink{}, &models.Notification{}, &models.Task{}, &models.TaskAssignee{}, &models.TaskActivity{}, &models.TaskDependency{}, &models.TaskSequence{}, &models.TaskStatePreset{}, &models.Session{}, &models.DayStats{}, &models.SessionTask{}, &models.SessionUpdate{}, &models.SessionReflection{}, &models.Call{}, &models.CallParticipant{}, &models.CallParticipationSummary{}, &models.CycleCommScore{}); err != nil {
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

func TestProjectsCRUD(t *testing.T) {
	_, h, r := setup(t)
	r.Use(func(c *gin.Context) {
		c.Set("team.id", "test-team")
		c.Set("user.subject", "test-user")
		c.Next()
	})
	r.POST("/projects", h.CreateProject)
	r.GET("/projects", h.ListProjects)

	// Create
	body := map[string]any{"name": "My Project"}
	b, _ := json.Marshal(body)
	w := httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodPost, "/projects", bytes.NewReader(b)))
	if w.Code != http.StatusCreated {
		t.Fatalf("create status: %d body=%s", w.Code, w.Body.String())
	}

	// List
	w = httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/projects", nil))
	if w.Code != http.StatusOK {
		t.Fatalf("list status: %d", w.Code)
	}
}

func TestVideosListEmpty(t *testing.T) {
	_, h, r := setup(t)
	r.GET("/videos", h.ListVideos)
	w := httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/videos", nil))
	if w.Code != http.StatusOK {
		t.Fatalf("status: %d", w.Code)
	}
}

func TestVideosListFilterByUploaderAndDate(t *testing.T) {
	db, h, r := setup(t)

	r.GET("/videos", func(c *gin.Context) {
		c.Set("team.id", "team-1")
		h.ListVideos(c)
	})

	uploader1 := "uploader-1"
	uploader2 := "uploader-2"

	// Ensure team and project exist for foreign key constraints
	team := models.Team{ID: "team-1", Name: "Test Team"}
	if err := db.Create(&team).Error; err != nil {
		t.Fatalf("create team: %v", err)
	}
	project := models.Project{Slug: "proj-1", TeamID: team.ID, Name: "Project"}
	if err := db.Create(&project).Error; err != nil {
		t.Fatalf("create project: %v", err)
	}

	dayOne := time.Date(2024, time.May, 10, 14, 0, 0, 0, time.UTC)
	dayTwo := time.Date(2024, time.May, 11, 9, 30, 0, 0, time.UTC)

	videos := []models.Video{
		{ID: "vid-1", Title: "Video 1", TeamID: team.ID, ProjectSlug: project.Slug, UploadedByID: &uploader1, State: models.VideoStateReady, CreatedAt: dayOne, UpdatedAt: dayOne},
		{ID: "vid-2", Title: "Video 2", TeamID: team.ID, ProjectSlug: project.Slug, UploadedByID: &uploader1, State: models.VideoStateReady, CreatedAt: dayTwo, UpdatedAt: dayTwo},
		{ID: "vid-3", Title: "Video 3", TeamID: team.ID, ProjectSlug: project.Slug, UploadedByID: &uploader2, State: models.VideoStateReady, CreatedAt: dayOne, UpdatedAt: dayOne},
	}
	for _, v := range videos {
		if err := db.Create(&v).Error; err != nil {
			t.Fatalf("create video %s: %v", v.ID, err)
		}
	}

	req := httptest.NewRequest(http.MethodGet, "/videos?uploadedById="+uploader1+"&date=2024-05-10", nil)
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("status: %d body=%s", w.Code, w.Body.String())
	}

	var resp struct {
		Items []map[string]any `json:"items"`
		Total int64            `json:"total"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &resp); err != nil {
		t.Fatalf("unmarshal: %v", err)
	}

	if len(resp.Items) != 1 {
		t.Fatalf("expected 1 item, got %d", len(resp.Items))
	}
	if resp.Total != 1 {
		t.Fatalf("expected total 1, got %d", resp.Total)
	}
	if resp.Items[0]["id"] != "vid-1" {
		t.Fatalf("expected vid-1, got %v", resp.Items[0]["id"])
	}
}

func TestVideosListFilterByReflectionTaskProjectSlug(t *testing.T) {
	db, h, r := setup(t)

	r.GET("/videos", func(c *gin.Context) {
		c.Set("team.id", "team-reflection-filter")
		h.ListVideos(c)
	})

	team := models.Team{ID: "team-reflection-filter", Name: "Reflection Team"}
	if err := db.Create(&team).Error; err != nil {
		t.Fatalf("create team: %v", err)
	}

	projects := []models.Project{
		{Slug: "reflections", TeamID: team.ID, Name: "Reflections"},
		{Slug: "alpha", TeamID: team.ID, Name: "Alpha"},
		{Slug: "beta", TeamID: team.ID, Name: "Beta"},
	}
	for _, p := range projects {
		if err := db.Create(&p).Error; err != nil {
			t.Fatalf("create project %s: %v", p.Slug, err)
		}
	}

	now := time.Now().UTC()
	videoOne := models.Video{
		ID:          "video-reflection-1",
		Title:       "Reflection One",
		TeamID:      team.ID,
		ProjectSlug: "reflections",
		State:       models.VideoStateReady,
		CreatedAt:   now,
		UpdatedAt:   now,
	}
	videoTwo := models.Video{
		ID:          "video-reflection-2",
		Title:       "Reflection Two",
		TeamID:      team.ID,
		ProjectSlug: "reflections",
		State:       models.VideoStateReady,
		CreatedAt:   now.Add(1 * time.Minute),
		UpdatedAt:   now.Add(1 * time.Minute),
	}
	if err := db.Create(&videoOne).Error; err != nil {
		t.Fatalf("create video one: %v", err)
	}
	if err := db.Create(&videoTwo).Error; err != nil {
		t.Fatalf("create video two: %v", err)
	}

	sessionOneID := uuid.New()
	sessionTwoID := uuid.New()
	sessions := []models.Session{
		{
			ID:               sessionOneID,
			UserID:           "user-1",
			TeamID:           team.ID,
			StartTime:        now.Add(-2 * time.Hour),
			LastActiveAt:     now.Add(-1 * time.Hour),
			TotalDurationSec: 3600,
			Status:           models.SessionStatusEnded,
			SessionNumber:    1,
			LocalDate:        "2026-04-17",
		},
		{
			ID:               sessionTwoID,
			UserID:           "user-2",
			TeamID:           team.ID,
			StartTime:        now.Add(-3 * time.Hour),
			LastActiveAt:     now.Add(-2 * time.Hour),
			TotalDurationSec: 3600,
			Status:           models.SessionStatusEnded,
			SessionNumber:    2,
			LocalDate:        "2026-04-17",
		},
	}
	for _, s := range sessions {
		if err := db.Create(&s).Error; err != nil {
			t.Fatalf("create session %s: %v", s.ID, err)
		}
	}

	reflections := []models.SessionReflection{
		{SessionID: sessionOneID, VideoID: &videoOne.ID, Blocker: models.BlockerStatusNone},
		{SessionID: sessionTwoID, VideoID: &videoTwo.ID, Blocker: models.BlockerStatusNone},
	}
	for _, ref := range reflections {
		if err := db.Create(&ref).Error; err != nil {
			t.Fatalf("create reflection %s: %v", ref.SessionID, err)
		}
	}

	sessionTasks := []models.SessionTask{
		// Two matching alpha tasks on the same session to verify DISTINCT behavior.
		{SessionID: sessionOneID, TaskID: 101, ProjectSlug: "alpha", TaskNumber: 11, TaskTitle: "Alpha Task One", Progress: 10, State: "Todo"},
		{SessionID: sessionOneID, TaskID: 102, ProjectSlug: "alpha", TaskNumber: 12, TaskTitle: "Alpha Task Two", Progress: 40, State: "In Progress"},
		{SessionID: sessionOneID, TaskID: 103, ProjectSlug: "beta", TaskNumber: 13, TaskTitle: "Beta Task", Progress: 70, State: "In Progress"},
		{SessionID: sessionTwoID, TaskID: 201, ProjectSlug: "beta", TaskNumber: 21, TaskTitle: "Beta Only Task", Progress: 20, State: "Todo"},
	}
	for _, st := range sessionTasks {
		if err := db.Create(&st).Error; err != nil {
			t.Fatalf("create session task (session=%s task=%d): %v", st.SessionID, st.TaskID, err)
		}
	}

	req := httptest.NewRequest(
		http.MethodGet,
		"/videos?projectSlug=reflections&reflectionTaskProjectSlug=alpha",
		nil,
	)
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("status: %d body=%s", w.Code, w.Body.String())
	}

	var resp struct {
		Items []map[string]any `json:"items"`
		Total int64            `json:"total"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &resp); err != nil {
		t.Fatalf("unmarshal: %v", err)
	}

	if resp.Total != 1 {
		t.Fatalf("expected total 1, got %d (body=%s)", resp.Total, w.Body.String())
	}
	if len(resp.Items) != 1 {
		t.Fatalf("expected 1 item, got %d (body=%s)", len(resp.Items), w.Body.String())
	}
	if got := resp.Items[0]["id"]; got != videoOne.ID {
		t.Fatalf("expected video id %s, got %v", videoOne.ID, got)
	}
}

func TestTrackWatchSegments(t *testing.T) {
	db, h, r := setup(t)

	// Create test user and video
	user := &models.User{ID: "test-user-123", Email: "test@example.com"}
	if err := db.Create(user).Error; err != nil {
		t.Fatalf("create user: %v", err)
	}

	video := &models.Video{
		ID:           "test-video-456",
		Title:        "Test Video",
		TeamID:       "test-team",
		ProjectSlug:  "test-project",
		UploadedByID: &user.ID,
	}
	if err := db.Create(video).Error; err != nil {
		t.Fatalf("create video: %v", err)
	}

	// Setup route with middleware that sets user and team
	r.POST("/videos/:id/watch-segments", func(c *gin.Context) {
		c.Set("user.subject", user.ID)
		c.Set("team.id", "test-team")
		h.TrackWatchSegments(c)
	})

	t.Run("success - single segment", func(t *testing.T) {
		segments := []map[string]any{
			{
				"sessionId":     "session-123",
				"startTime":     0.0,
				"endTime":       30.5,
				"playbackSpeed": 1.0,
			},
		}
		body, _ := json.Marshal(segments)
		w := httptest.NewRecorder()
		req := httptest.NewRequest(http.MethodPost, "/videos/test-video-456/watch-segments", bytes.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		r.ServeHTTP(w, req)

		if w.Code != http.StatusNoContent {
			t.Errorf("expected 204, got %d: %s", w.Code, w.Body.String())
		}

		// Verify segment was saved
		var count int64
		db.Model(&models.VideoWatchSegment{}).Where("video_id = ? AND user_id = ?", video.ID, user.ID).Count(&count)
		if count != 1 {
			t.Errorf("expected 1 segment, got %d", count)
		}

		// Verify duration calculation
		var segment models.VideoWatchSegment
		db.Where("video_id = ?", video.ID).First(&segment)
		expectedDuration := 30.5 // (30.5 - 0) / 1.0
		if segment.Duration != expectedDuration {
			t.Errorf("expected duration %.2f, got %.2f", expectedDuration, segment.Duration)
		}
	})

	t.Run("success - multiple segments with different speeds", func(t *testing.T) {
		segments := []map[string]any{
			{
				"sessionId":     "session-456",
				"startTime":     0.0,
				"endTime":       60.0,
				"playbackSpeed": 1.5,
			},
			{
				"sessionId":     "session-456",
				"startTime":     60.0,
				"endTime":       120.0,
				"playbackSpeed": 2.0,
			},
		}
		body, _ := json.Marshal(segments)
		w := httptest.NewRecorder()
		req := httptest.NewRequest(http.MethodPost, "/videos/test-video-456/watch-segments", bytes.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		r.ServeHTTP(w, req)

		if w.Code != http.StatusNoContent {
			t.Errorf("expected 204, got %d: %s", w.Code, w.Body.String())
		}

		// Verify both segments saved
		var savedSegments []models.VideoWatchSegment
		db.Where("video_id = ? AND session_id = ?", video.ID, "session-456").Order("start_time").Find(&savedSegments)
		if len(savedSegments) != 2 {
			t.Fatalf("expected 2 segments, got %d", len(savedSegments))
		}

		// Verify first segment (60s / 1.5 = 40s actual)
		if savedSegments[0].Duration != 40.0 {
			t.Errorf("segment 1: expected duration 40.0, got %.2f", savedSegments[0].Duration)
		}

		// Verify second segment (60s / 2.0 = 30s actual)
		if savedSegments[1].Duration != 30.0 {
			t.Errorf("segment 2: expected duration 30.0, got %.2f", savedSegments[1].Duration)
		}
	})

	t.Run("error - missing sessionId", func(t *testing.T) {
		segments := []map[string]any{
			{
				"startTime":     0.0,
				"endTime":       30.0,
				"playbackSpeed": 1.0,
			},
		}
		body, _ := json.Marshal(segments)
		w := httptest.NewRecorder()
		req := httptest.NewRequest(http.MethodPost, "/videos/test-video-456/watch-segments", bytes.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		r.ServeHTTP(w, req)

		if w.Code != http.StatusBadRequest {
			t.Errorf("expected 400, got %d", w.Code)
		}
	})

	t.Run("error - endTime before startTime", func(t *testing.T) {
		segments := []map[string]any{
			{
				"sessionId":     "session-bad",
				"startTime":     50.0,
				"endTime":       30.0,
				"playbackSpeed": 1.0,
			},
		}
		body, _ := json.Marshal(segments)
		w := httptest.NewRecorder()
		req := httptest.NewRequest(http.MethodPost, "/videos/test-video-456/watch-segments", bytes.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		r.ServeHTTP(w, req)

		if w.Code != http.StatusBadRequest {
			t.Errorf("expected 400, got %d", w.Code)
		}
	})

	t.Run("error - invalid playback speed", func(t *testing.T) {
		segments := []map[string]any{
			{
				"sessionId":     "session-bad",
				"startTime":     0.0,
				"endTime":       30.0,
				"playbackSpeed": 20.0, // Too high
			},
		}
		body, _ := json.Marshal(segments)
		w := httptest.NewRecorder()
		req := httptest.NewRequest(http.MethodPost, "/videos/test-video-456/watch-segments", bytes.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		r.ServeHTTP(w, req)

		if w.Code != http.StatusBadRequest {
			t.Errorf("expected 400, got %d", w.Code)
		}
	})

	t.Run("error - video not found", func(t *testing.T) {
		segments := []map[string]any{
			{
				"sessionId":     "session-123",
				"startTime":     0.0,
				"endTime":       30.0,
				"playbackSpeed": 1.0,
			},
		}
		body, _ := json.Marshal(segments)
		w := httptest.NewRecorder()
		req := httptest.NewRequest(http.MethodPost, "/videos/nonexistent/watch-segments", bytes.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		r.ServeHTTP(w, req)

		if w.Code != http.StatusNotFound {
			t.Errorf("expected 404, got %d", w.Code)
		}
	})

	t.Run("success - anonymous user (no user_id)", func(t *testing.T) {
		// Setup route without user but with team
		r2 := gin.New()
		r2.POST("/videos/:id/watch-segments", func(c *gin.Context) {
			c.Set("team.id", "test-team")
			h.TrackWatchSegments(c)
		})

		segments := []map[string]any{
			{
				"sessionId":     "session-anon",
				"startTime":     0.0,
				"endTime":       15.0,
				"playbackSpeed": 1.0,
			},
		}
		body, _ := json.Marshal(segments)
		w := httptest.NewRecorder()
		req := httptest.NewRequest(http.MethodPost, "/videos/test-video-456/watch-segments", bytes.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		r2.ServeHTTP(w, req)

		if w.Code != http.StatusNoContent {
			t.Errorf("expected 204 for anonymous, got %d: %s", w.Code, w.Body.String())
		}

		// Verify segment saved without user_id
		var segment models.VideoWatchSegment
		db.Where("video_id = ? AND session_id = ?", video.ID, "session-anon").First(&segment)
		if segment.UserID != nil {
			t.Errorf("expected nil user_id for anonymous, got %v", *segment.UserID)
		}
	})
}

// TestDeleteProcessingVideo tests that deleting a processing video cancels the processing job
func TestDeleteProcessingVideo(t *testing.T) {
	db, h, _ := setup(t)

	// Create test user, team, and project
	user := models.User{
		ID:    "user-delete-test",
		Name:  "Test User",
		Email: "delete@test.com",
	}
	if err := db.Create(&user).Error; err != nil {
		t.Fatal(err)
	}

	team := models.Team{
		ID:   "team-delete-test",
		Name: "Test Team",
	}
	if err := db.Create(&team).Error; err != nil {
		t.Fatal(err)
	}

	if err := db.AutoMigrate(&models.TeamMember{}); err != nil {
		t.Fatal(err)
	}

	teamMember := models.TeamMember{
		UserID: user.ID,
		TeamID: team.ID,
		Role:   "owner",
		Email:  user.Email,
		Name:   user.Name,
	}
	if err := db.Create(&teamMember).Error; err != nil {
		t.Fatal(err)
	}

	project := models.Project{
		Slug:        "test-project-delete",
		TeamID:      team.ID,
		Name:        "Test Project",
		VideosCount: 1,
	}
	if err := db.Create(&project).Error; err != nil {
		t.Fatal(err)
	}

	if err := db.AutoMigrate(&models.ProjectMember{}); err != nil {
		t.Fatal(err)
	}

	projectMember := models.ProjectMember{
		TeamID:      team.ID,
		UserID:      user.ID,
		ProjectSlug: project.Slug,
		Role:        "owner",
		Email:       user.Email,
		Name:        user.Name,
	}
	if err := db.Create(&projectMember).Error; err != nil {
		t.Fatal(err)
	}

	// Create a processing video
	videoID := "video-processing-delete"
	video := models.Video{
		ID:           videoID,
		TeamID:       team.ID,
		ProjectSlug:  project.Slug,
		Title:        "Processing Video to Delete",
		State:        models.VideoStateProcessing,
		UploadedByID: &user.ID,
	}
	if err := db.Create(&video).Error; err != nil {
		t.Fatal(err)
	}

	// Setup router with middleware
	r := gin.New()
	r.Use(func(c *gin.Context) {
		c.Set("user.subject", user.ID)
		c.Set("team.id", team.ID)
		c.Next()
	})
	r.DELETE("/videos/:id", h.DeleteVideo)

	// Delete the processing video
	w := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodDelete, "/videos/"+videoID, nil)
	r.ServeHTTP(w, req)

	if w.Code != http.StatusNoContent {
		t.Fatalf("expected 204 status, got %d: %s", w.Code, w.Body.String())
	}

	// Verify video was deleted from database
	var deletedVideo models.Video
	err := db.First(&deletedVideo, "id = ?", videoID).Error
	if err == nil {
		t.Error("expected video to be deleted, but it still exists")
	}

	// Note: We can't directly verify that CancelVideo was called since it's internal,
	// but the test verifies that the deletion succeeds for a processing video
	t.Log("Successfully deleted processing video")
}

// TestDeleteProcessingVideo_UploaderCanDelete tests that video uploader can delete their processing video
func TestDeleteProcessingVideo_UploaderCanDelete(t *testing.T) {
	db, h, _ := setup(t)

	// Create test user and team
	uploaderID := "uploader-user"
	user := models.User{
		ID:    uploaderID,
		Name:  "Uploader User",
		Email: "uploader@test.com",
	}
	if err := db.Create(&user).Error; err != nil {
		t.Fatal(err)
	}

	team := models.Team{
		ID:   "team-uploader-test",
		Name: "Uploader Team",
	}
	if err := db.Create(&team).Error; err != nil {
		t.Fatal(err)
	}

	if err := db.AutoMigrate(&models.TeamMember{}); err != nil {
		t.Fatal(err)
	}

	teamMember := models.TeamMember{
		UserID: uploaderID,
		TeamID: team.ID,
		Role:   "member", // Not owner
		Email:  user.Email,
		Name:   user.Name,
	}
	if err := db.Create(&teamMember).Error; err != nil {
		t.Fatal(err)
	}

	project := models.Project{
		Slug:        "project-uploader-test",
		TeamID:      team.ID,
		Name:        "Test Project",
		VideosCount: 1,
	}
	if err := db.Create(&project).Error; err != nil {
		t.Fatal(err)
	}

	// Create a processing video uploaded by this user
	videoID := "video-uploader-processing"
	video := models.Video{
		ID:           videoID,
		TeamID:       team.ID,
		ProjectSlug:  project.Slug,
		Title:        "Uploader's Processing Video",
		State:        models.VideoStateProcessing,
		UploadedByID: &uploaderID,
	}
	if err := db.Create(&video).Error; err != nil {
		t.Fatal(err)
	}

	// Setup router with middleware
	r := gin.New()
	r.Use(func(c *gin.Context) {
		c.Set("user.subject", uploaderID)
		c.Set("team.id", team.ID)
		c.Next()
	})
	r.DELETE("/videos/:id", h.DeleteVideo)

	// Uploader should be able to delete their own processing video
	w := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodDelete, "/videos/"+videoID, nil)
	r.ServeHTTP(w, req)

	if w.Code != http.StatusNoContent {
		t.Fatalf("expected 204 status for uploader deletion, got %d: %s", w.Code, w.Body.String())
	}

	// Verify video was deleted
	var deletedVideo models.Video
	err := db.First(&deletedVideo, "id = ?", videoID).Error
	if err == nil {
		t.Error("expected video to be deleted by uploader, but it still exists")
	}

	t.Log("Uploader successfully deleted their processing video")
}
