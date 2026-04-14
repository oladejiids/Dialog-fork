package handlers_test

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/config"
	"github.com/IDS-Company/Ascents-Dialog/backend/internal/handlers"
	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/IDS-Company/Ascents-Dialog/backend/internal/router"
	"github.com/IDS-Company/Ascents-Dialog/backend/internal/sharelinks"
	"github.com/gin-gonic/gin"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
)

func newTestRouter(t *testing.T) (*gin.Engine, *gorm.DB, string, string) {
	t.Helper()
	t.Setenv("HANKO_API_URL", "http://localhost")
	t.Setenv("API_BASE_URL", "/api/v1/")
	storageRoot := t.TempDir()
	t.Setenv("STORAGE_PROVIDER", "")
	t.Setenv("LOCAL_STORAGE_DIR", storageRoot)
	db, err := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{})
	if err != nil {
		t.Fatalf("db: %v", err)
	}
	if err := db.AutoMigrate(&models.Video{}, &models.Project{}, &models.ShareLink{}); err != nil {
		t.Fatalf("migrate: %v", err)
	}
	// Seed a video
	v := &models.Video{ID: "vid-1", Title: "Hello", ProjectSlug: "proj-1", TeamID: "team-1"}
	if err := db.Create(v).Error; err != nil {
		t.Fatalf("seed video: %v", err)
	}
	// Seed a project (for completeness if handlers query it for name)
	p := &models.Project{Slug: "proj-1", Name: "Project One", TeamID: "team-1"}
	if err := db.Create(p).Error; err != nil {
		t.Fatalf("seed project: %v", err)
	}
	// Seed share link for this video
	sl, err := sharelinks.Create(context.Background(), db, "team-1", "video", v.ID, nil)
	if err != nil {
		t.Fatalf("seed sl: %v", err)
	}
	// Build router using the in-memory DB
	// ensure handlers are referenced to avoid import pruning
	_ = handlers.New
	r := router.New(db)
	return r, db, sl.ID, storageRoot
}

func TestShareResolveVideo_Public(t *testing.T) {
	r, _, id, _ := newTestRouter(t)

	// Resolve publicly
	path := config.JoinAPIPath(config.APIBasePath(), "/share/"+id+"/video")
	req2 := httptest.NewRequest("GET", path, nil)
	w2 := httptest.NewRecorder()
	r.ServeHTTP(w2, req2)
	if w2.Code != http.StatusOK {
		t.Fatalf("resolve code: %d body=%s", w2.Code, w2.Body.String())
	}
	// Spot check JSON has id and title
	var resp map[string]any
	if err := json.Unmarshal(w2.Body.Bytes(), &resp); err != nil {
		t.Fatalf("json2: %v", err)
	}
	if resp["id"] != "vid-1" || resp["title"] != "Hello" {
		t.Fatalf("unexpected resp: %#v", resp)
	}
}

func TestShareVideoStream_FallsBackToMP4Key(t *testing.T) {
	r, _, id, storageRoot := newTestRouter(t)

	videoPath := filepath.Join(storageRoot, "videos", "team-1", "vid-1.mp4")
	if err := os.MkdirAll(filepath.Dir(videoPath), 0o755); err != nil {
		t.Fatalf("mkdir: %v", err)
	}
	if err := os.WriteFile(videoPath, []byte("video-bytes"), 0o644); err != nil {
		t.Fatalf("write video: %v", err)
	}

	path := config.JoinAPIPath(config.APIBasePath(), "/share/"+id+"/video/stream")
	req := httptest.NewRequest(http.MethodGet, path, nil)
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("stream code: %d body=%s", w.Code, w.Body.String())
	}
	if got := w.Body.String(); got != "video-bytes" {
		t.Fatalf("unexpected stream body: %q", got)
	}
}

func TestShareVideoDownload_FallsBackToMP4Key(t *testing.T) {
	r, _, id, storageRoot := newTestRouter(t)

	videoPath := filepath.Join(storageRoot, "videos", "team-1", "vid-1.mp4")
	if err := os.MkdirAll(filepath.Dir(videoPath), 0o755); err != nil {
		t.Fatalf("mkdir: %v", err)
	}
	if err := os.WriteFile(videoPath, []byte("video-download"), 0o644); err != nil {
		t.Fatalf("write video: %v", err)
	}

	path := config.JoinAPIPath(config.APIBasePath(), "/share/"+id+"/video/download")
	req := httptest.NewRequest(http.MethodGet, path, nil)
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("download code: %d body=%s", w.Code, w.Body.String())
	}
	if got := w.Body.String(); got != "video-download" {
		t.Fatalf("unexpected download body: %q", got)
	}
}
