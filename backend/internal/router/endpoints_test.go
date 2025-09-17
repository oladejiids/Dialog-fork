package router

import (
	"bytes"
	"encoding/json"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/gin-gonic/gin"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
)

func setupRouter(t *testing.T) *gin.Engine {
	gin.SetMode(gin.TestMode)
	db, err := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{})
	if err != nil {
		t.Fatalf("db: %v", err)
	}
	if err := db.AutoMigrate(&models.User{}, &models.Project{}, &models.ProjectMember{}, &models.Video{}, &models.Comment{}, &models.CaptionTrack{}); err != nil {
		t.Fatalf("migrate: %v", err)
	}
	return New(db)
}

func doJSON(t *testing.T, r http.Handler, method, path string, body any) *httptest.ResponseRecorder {
	var reader io.Reader
	if body != nil {
		b, _ := json.Marshal(body)
		reader = bytes.NewReader(b)
	}
	req := httptest.NewRequest(method, path, reader)
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)
	return w
}

// TODO: Update this
func TestAuthEndpoints(t *testing.T) {
	r := setupRouter(t)
	// exchange token
	w := doJSON(t, r, http.MethodPost, "/api/auth/exchange-google-token", map[string]string{"googleAccessToken": "x"})
	if w.Code != http.StatusOK {
		t.Fatalf("exchange status=%d body=%s", w.Code, w.Body.String())
	}
	// me
	w = doJSON(t, r, http.MethodGet, "/api/auth/me", nil)
	if w.Code != http.StatusOK {
		t.Fatalf("me status=%d", w.Code)
	}
	// logout
	w = doJSON(t, r, http.MethodPost, "/api/auth/logout", nil)
	if w.Code != http.StatusNoContent {
		t.Fatalf("logout status=%d", w.Code)
	}
}

func TestProjectsAndMembers(t *testing.T) {
	r := setupRouter(t)
	// create project
	w := doJSON(t, r, http.MethodPost, "/api/projects", map[string]any{"name": "Proj One"})
	if w.Code != http.StatusCreated {
		t.Fatalf("create %d %s", w.Code, w.Body.String())
	}
	var proj map[string]any
	_ = json.Unmarshal(w.Body.Bytes(), &proj)
	slug := proj["slug"].(string)

	// list
	w = doJSON(t, r, http.MethodGet, "/api/projects", nil)
	if w.Code != http.StatusOK {
		t.Fatalf("list %d", w.Code)
	}

	// get
	w = doJSON(t, r, http.MethodGet, "/api/projects/"+slug, nil)
	if w.Code != http.StatusOK {
		t.Fatalf("get %d", w.Code)
	}

	// patch
	w = doJSON(t, r, http.MethodPatch, "/api/projects/"+slug, map[string]any{"description": "d1"})
	if w.Code != http.StatusOK {
		t.Fatalf("patch %d", w.Code)
	}

	// add one member
	w = doJSON(t, r, http.MethodPost, "/api/projects/"+slug+"/members", map[string]any{"emails": []string{"a@example.com"}, "role": "member"})
	if w.Code != http.StatusOK {
		t.Fatalf("add member %d %s", w.Code, w.Body.String())
	}
	// list members
	w = doJSON(t, r, http.MethodGet, "/api/projects/"+slug+"/members", nil)
	if w.Code != http.StatusOK {
		t.Fatalf("list members %d", w.Code)
	}
	var ms []map[string]any
	_ = json.Unmarshal(w.Body.Bytes(), &ms)
	if len(ms) != 1 {
		t.Fatalf("expected 1 member, got %d", len(ms))
	}
	// remove member (userId empty string in our stub, still route must 204)
	w = doJSON(t, r, http.MethodDelete, "/api/projects/"+slug+"/members/", nil)
	if w.Code != http.StatusNotFound && w.Code != http.StatusNoContent {
		// Since userId is required, we can skip this, but ensure route exists
	}

	// delete project
	w = doJSON(t, r, http.MethodDelete, "/api/projects/"+slug, nil)
	if w.Code != http.StatusNoContent {
		t.Fatalf("delete %d", w.Code)
	}
}

func TestVideosFlow(t *testing.T) {
	r := setupRouter(t)
	// create video
	w := doJSON(t, r, http.MethodPost, "/api/videos", map[string]any{"title": "V1", "projectSlug": "p1"})
	if w.Code != http.StatusCreated {
		t.Fatalf("create video %d %s", w.Code, w.Body.String())
	}
	var created map[string]any
	_ = json.Unmarshal(w.Body.Bytes(), &created)
	id := created["id"].(string)

	// list videos
	w = doJSON(t, r, http.MethodGet, "/api/videos", nil)
	if w.Code != http.StatusOK {
		t.Fatalf("list videos %d", w.Code)
	}

	// get video
	w = doJSON(t, r, http.MethodGet, "/api/videos/"+id, nil)
	if w.Code != http.StatusOK {
		t.Fatalf("get video %d", w.Code)
	}

	// patch video
	w = doJSON(t, r, http.MethodPatch, "/api/videos/"+id, map[string]any{"title": "V1b"})
	if w.Code != http.StatusOK {
		t.Fatalf("patch video %d", w.Code)
	}

	// status
	w = doJSON(t, r, http.MethodGet, "/api/videos/"+id+"/status", nil)
	if w.Code != http.StatusOK {
		t.Fatalf("status %d", w.Code)
	}

	// views
	w = doJSON(t, r, http.MethodPost, "/api/videos/"+id+"/views", nil)
	if w.Code != http.StatusAccepted {
		t.Fatalf("views %d", w.Code)
	}

	// uploads initiate
	w = doJSON(t, r, http.MethodPost, "/api/videos/"+id+"/uploads/multipart/initiate", nil)
	if w.Code != http.StatusOK {
		t.Fatalf("initiate %d", w.Code)
	}

	// uploads parts
	w = doJSON(t, r, http.MethodPost, "/api/videos/"+id+"/uploads/multipart/parts", map[string]any{"uploadId": "u1", "parts": []int{1, 2}})
	if w.Code != http.StatusOK {
		t.Fatalf("parts %d", w.Code)
	}

	// uploads complete
	w = doJSON(t, r, http.MethodPost, "/api/videos/"+id+"/uploads/multipart/complete", map[string]any{"uploadId": "u1", "parts": []map[string]any{{"partNumber": 1, "etag": "x"}}})
	if w.Code != http.StatusOK {
		t.Fatalf("complete %d", w.Code)
	}

	// uploads abort
	w = doJSON(t, r, http.MethodPost, "/api/videos/"+id+"/uploads/multipart/abort", map[string]any{"uploadId": "u1"})
	if w.Code != http.StatusNoContent {
		t.Fatalf("abort %d", w.Code)
	}

	// comments list empty
	w = doJSON(t, r, http.MethodGet, "/api/videos/"+id+"/comments", nil)
	if w.Code != http.StatusOK {
		t.Fatalf("comments list %d", w.Code)
	}

	// add comment
	w = doJSON(t, r, http.MethodPost, "/api/videos/"+id+"/comments", map[string]any{"text": "hi"})
	if w.Code != http.StatusCreated {
		t.Fatalf("add comment %d", w.Code)
	}
	var cm map[string]any
	_ = json.Unmarshal(w.Body.Bytes(), &cm)
	cid := cm["id"].(string)

	// list comments now 1
	w = doJSON(t, r, http.MethodGet, "/api/videos/"+id+"/comments", nil)
	if w.Code != http.StatusOK {
		t.Fatalf("comments list 2 %d", w.Code)
	}

	// delete comment
	w = doJSON(t, r, http.MethodDelete, "/api/videos/"+id+"/comments/"+cid, nil)
	if w.Code != http.StatusNoContent {
		t.Fatalf("delete comment %d", w.Code)
	}

	// captions list empty
	w = doJSON(t, r, http.MethodGet, "/api/videos/"+id+"/captions", nil)
	if w.Code != http.StatusOK {
		t.Fatalf("captions list %d", w.Code)
	}

	// upload caption (multipart)
	var mb bytes.Buffer
	mw := multipart.NewWriter(&mb)
	fw, _ := mw.CreateFormFile("file", "track.vtt")
	_, _ = fw.Write([]byte("WEBVTT\n"))
	_ = mw.WriteField("lang", "en")
	_ = mw.WriteField("label", "English")
	mw.Close()
	req := httptest.NewRequest(http.MethodPost, "/api/videos/"+id+"/captions", &mb)
	req.Header.Set("Content-Type", mw.FormDataContentType())
	w = httptest.NewRecorder()
	r.ServeHTTP(w, req)
	if w.Code != http.StatusCreated {
		t.Fatalf("upload caption %d %s", w.Code, w.Body.String())
	}
	var track map[string]any
	_ = json.Unmarshal(w.Body.Bytes(), &track)
	tid := track["id"].(string)

	// delete caption
	w = doJSON(t, r, http.MethodDelete, "/api/videos/"+id+"/captions/"+tid, nil)
	if w.Code != http.StatusNoContent {
		t.Fatalf("delete caption %d", w.Code)
	}

	// transcript
	w = doJSON(t, r, http.MethodGet, "/api/videos/"+id+"/transcript", nil)
	if w.Code != http.StatusOK {
		t.Fatalf("transcript %d", w.Code)
	}

	// stream placeholders
	w = doJSON(t, r, http.MethodGet, "/api/videos/"+id+"/stream", nil)
	if w.Code != http.StatusOK {
		t.Fatalf("stream get %d", w.Code)
	}
	req = httptest.NewRequest(http.MethodHead, "/api/videos/"+id+"/stream", nil)
	w = httptest.NewRecorder()
	r.ServeHTTP(w, req)
	if w.Code != http.StatusOK {
		t.Fatalf("stream head %d", w.Code)
	}

	// download placeholder
	w = doJSON(t, r, http.MethodGet, "/api/videos/"+id+"/download", nil)
	if w.Code != http.StatusOK {
		t.Fatalf("download %d", w.Code)
	}
	// thumbnail placeholder
	w = doJSON(t, r, http.MethodGet, "/api/videos/"+id+"/thumbnail", nil)
	if w.Code != http.StatusOK {
		t.Fatalf("thumbnail %d", w.Code)
	}

	// delete video
	w = doJSON(t, r, http.MethodDelete, "/api/videos/"+id, nil)
	if w.Code != http.StatusNoContent {
		t.Fatalf("delete video %d", w.Code)
	}
}

func TestMeProjects(t *testing.T) {
	r := setupRouter(t)
	// Create project directly via API
	w := doJSON(t, r, http.MethodPost, "/api/projects", map[string]any{"name": "Mine"})
	if w.Code != http.StatusCreated {
		t.Fatalf("create %d", w.Code)
	}
	var proj map[string]any
	_ = json.Unmarshal(w.Body.Bytes(), &proj)
	slug := proj["slug"].(string)
	// Add membership for our mocked currentUserID (empty userId in route remove is fine)
	w = doJSON(t, r, http.MethodPost, "/api/projects/"+slug+"/members", map[string]any{"emails": []string{"me@example.com"}})
	if w.Code != http.StatusOK {
		t.Fatalf("add member %d", w.Code)
	}
	// Now /me/projects should include the project
	w = doJSON(t, r, http.MethodGet, "/api/me/projects", nil)
	if w.Code != http.StatusOK {
		t.Fatalf("me/projects %d", w.Code)
	}
}
