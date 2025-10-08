package handlers_test

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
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

func newTestRouter(t *testing.T) (*gin.Engine, *gorm.DB, string) {
	t.Helper()
	os.Setenv("HANKO_API_URL", "http://localhost")
	os.Setenv("API_BASE_URL", "/api/v1/")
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
	return r, db, sl.ID
}

func TestShareResolveVideo_Public(t *testing.T) {
	r, _, id := newTestRouter(t)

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
