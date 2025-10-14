package router

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/handlers"
	"github.com/gin-gonic/gin"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
)

func setupTestDB(t *testing.T) *gorm.DB {
	db, err := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{})
	if err != nil {
		t.Fatalf("db: %v", err)
	}
	return db
}

func TestRouter_HealthAuthMe(t *testing.T) {
	gin.SetMode(gin.TestMode)
	db := setupTestDB(t)
	// Ensure handlers use a temp storage directory so tests don't create ./data in repo
	tempStorage := t.TempDir()
	t.Setenv("LOCAL_STORAGE_DIR", tempStorage)
	t.Setenv("STORAGE_LOCAL_ROOT", tempStorage)
	t.Setenv("STORAGE_PROVIDER", "")
	r := gin.New()
	r.Use(gin.Recovery())
	api := r.Group("/api")
	h := handlers.New(db)
	api.GET("/auth/me", h.Me)

	req := httptest.NewRequest(http.MethodGet, "/api/auth/me", nil)
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)
	if w.Code != http.StatusOK {
		t.Fatalf("status: %d body=%s", w.Code, w.Body.String())
	}
	var body map[string]any
	if err := json.Unmarshal(w.Body.Bytes(), &body); err != nil {
		t.Fatalf("json: %v", err)
	}
	if body["email"] == nil {
		t.Fatalf("expected email in body: %v", body)
	}
}
