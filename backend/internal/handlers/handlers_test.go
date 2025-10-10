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
	if err := db.AutoMigrate(&models.User{}, &models.Project{}, &models.ProjectMember{}, &models.Video{}, &models.VideoView{}, &models.Comment{}, &models.CaptionTrack{}, &models.ShareLink{}); err != nil {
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
