package handlers

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/gin-gonic/gin"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
)

func setup(t *testing.T) (*gorm.DB, *Handler, *gin.Engine) {
	t.Helper()
	gin.SetMode(gin.TestMode)
	db, err := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{})
	if err != nil {
		t.Fatalf("db: %v", err)
	}
	if err := db.AutoMigrate(&models.User{}, &models.Project{}, &models.ProjectMember{}, &models.Video{}, &models.VideoView{}, &models.VideoWatchSegment{}, &models.Comment{}, &models.CaptionTrack{}, &models.ShareLink{}); err != nil {
		t.Fatalf("migrate: %v", err)
	}
	h := New(db)
	r := gin.New()
	r.Use(gin.Recovery())
	return db, h, r
}

func TestProjectsCRUD(t *testing.T) {
	_, h, r := setup(t)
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

func TestTrackWatchSegments(t *testing.T) {
	db, h, r := setup(t)
	
	// Create test user and video
	user := &models.User{ID: "test-user-123", Email: "test@example.com"}
	if err := db.Create(user).Error; err != nil {
		t.Fatalf("create user: %v", err)
	}
	
	video := &models.Video{
		ID:          "test-video-456",
		Title:       "Test Video",
		TeamID:      "test-team",
		ProjectSlug: "test-project",
		UploadedByID:  &user.ID,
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

