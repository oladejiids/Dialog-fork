package handlers_test

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/handlers"
	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/IDS-Company/Ascents-Dialog/backend/internal/router"
	"github.com/IDS-Company/Ascents-Dialog/backend/internal/sharelinks"
	"github.com/gin-gonic/gin"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
)

func newTestRouter(t *testing.T) *gin.Engine {
	t.Helper()
	db, err := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{})
	if err != nil {
		t.Fatalf("db: %v", err)
	}
	if err := db.AutoMigrate(&models.Video{}, &models.ShareLink{}); err != nil {
		t.Fatalf("migrate: %v", err)
	}
	// Seed a video
	v := &models.Video{ID: "vid-1", Title: "Hello", ProjectSlug: "proj-1"}
	if err := db.Create(v).Error; err != nil {
		t.Fatalf("seed video: %v", err)
	}
	// Seed share link for this video
	if _, err := sharelinks.Create(context.Background(), db, "video", v.ID, nil); err != nil {
		t.Fatalf("seed sl: %v", err)
	}
	// Build router using the in-memory DB
	// ensure handlers are referenced to avoid import pruning
	_ = handlers.New
	r := router.New(db)
	return r
}

func TestShareResolveVideo_Public(t *testing.T) {
	r := newTestRouter(t)
	// First list sharelinks to get ID
	req1 := httptest.NewRequest("GET", "/api/videos/vid-1/sharelinks", nil)
	w1 := httptest.NewRecorder()
	r.ServeHTTP(w1, req1)
	if w1.Code != http.StatusOK {
		t.Fatalf("list code: %d", w1.Code)
	}
	var links []models.ShareLink
	if err := json.Unmarshal(w1.Body.Bytes(), &links); err != nil {
		t.Fatalf("json: %v", err)
	}
	if len(links) == 0 {
		t.Fatalf("expected at least one link")
	}
	id := links[0].ID

	// Resolve publicly
	req2 := httptest.NewRequest("GET", "/api/share/"+id+"/video", nil)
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
