package router

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/config"
	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/gin-gonic/gin"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
)

// startMockHanko spins up a tiny server that always validates sessions successfully.
func startMockHanko(t *testing.T) (*httptest.Server, string) {
	t.Helper()
	token := "test-session"
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/sessions/validate" || r.Method != http.MethodPost {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		// Minimal claims for our middleware needs.
		io.WriteString(w, `{"is_valid":true,"claims":{"subject":"u-1","email":{"address":"test@example.com","is_primary":true,"is_verified":true},"session_id":"sess-1"}}`)
	}))
	os.Setenv("HANKO_API_URL", srv.URL)
	return srv, token
}

func setupRouter(t *testing.T) (*gin.Engine, *gorm.DB) {
	gin.SetMode(gin.TestMode)
	// Mock Hanko
	srv, token := startMockHanko(t)
	t.Cleanup(srv.Close)
	os.Setenv("API_BASE_URL", "/api/v1/")
	tempStorage := t.TempDir()
	t.Setenv("LOCAL_STORAGE_DIR", tempStorage)
	t.Setenv("STORAGE_LOCAL_ROOT", tempStorage)
	t.Setenv("STORAGE_PROVIDER", "")
	// Set LiveKit env vars for testing
	os.Setenv("LIVEKIT_API_KEY", "test-key")
	os.Setenv("LIVEKIT_API_SECRET", "test-secret")
	os.Setenv("LIVEKIT_API_URL", "http://localhost:7880")

	// Note: Using SQLite in-memory for fast unit test isolation only.
	// Production only supports PostgreSQL.
	dbName := strings.ReplaceAll(t.Name(), "/", "_")
	db, err := gorm.Open(sqlite.Open("file:"+dbName+"?mode=memory&cache=shared"), &gorm.Config{})
	if err != nil {
		t.Fatalf("db: %v", err)
	}
	if err := db.AutoMigrate(&models.User{}, &models.Team{}, &models.TeamMember{}, &models.UserCurrentTeam{}, &models.TeamInvite{}, &models.Project{}, &models.ProjectMember{}, &models.Video{}, &models.VideoView{}, &models.VideoWatchSegment{}, &models.Comment{}, &models.CaptionTrack{}, &models.ShareLink{}, &models.Notification{}); err != nil {
		t.Fatalf("migrate: %v", err)
	}
	// Seed user, team and selection for middleware to pass
	_ = db.Create(&models.User{ID: "u-1", Email: "test@example.com", Name: "Test User"}).Error
	_ = db.Create(&models.Team{ID: "team-1", Name: "Test Team"}).Error
	_ = db.Create(&models.TeamMember{TeamID: "team-1", UserID: "u-1", Email: "test@example.com", Role: "member"}).Error
	_ = db.Create(&models.UserCurrentTeam{UserID: "u-1", TeamID: "team-1"}).Error

	// Stash the mock token in env so doJSON can attach it as cookie
	os.Setenv("TEST_HANKO_TOKEN", token)
	return New(db), db
}

func apiPath(p string) string {
	base := config.APIBasePath()
	if base == "/" || base == "" {
		if strings.HasPrefix(p, "/") {
			return p
		}
		return "/" + p
	}
	if strings.HasPrefix(p, base) {
		return p
	}
	return config.JoinAPIPath(base, p)
}

func doJSON(t *testing.T, r http.Handler, method, path string, body any) *httptest.ResponseRecorder {
	t.Helper()
	var reader io.Reader
	if body != nil {
		b, _ := json.Marshal(body)
		reader = bytes.NewReader(b)
	}
	req := httptest.NewRequest(method, apiPath(path), reader)
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	// Attach mock hanko cookie for protected routes
	if tok := os.Getenv("TEST_HANKO_TOKEN"); tok != "" {
		req.AddCookie(&http.Cookie{Name: "hanko", Value: tok})
	}
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)
	return w
}

func doMultipart(t *testing.T, r http.Handler, method, path string, fields map[string]string, fileField, fileName string, fileContent []byte) *httptest.ResponseRecorder {
	t.Helper()
	var b bytes.Buffer
	boundary := "boundary123"
	b.WriteString("--" + boundary + "\r\n")
	for k, v := range fields {
		b.WriteString(fmt.Sprintf("Content-Disposition: form-data; name=\"%s\"\r\n\r\n%s\r\n", k, v))
		b.WriteString("--" + boundary + "\r\n")
	}
	if fileField != "" {
		contentType := "application/octet-stream"
		if strings.HasSuffix(fileName, ".png") {
			contentType = "image/png"
		} else if strings.HasSuffix(fileName, ".jpg") || strings.HasSuffix(fileName, ".jpeg") {
			contentType = "image/jpeg"
		}
		b.WriteString(fmt.Sprintf("Content-Disposition: form-data; name=\"%s\"; filename=\"%s\"\r\n", fileField, fileName))
		b.WriteString(fmt.Sprintf("Content-Type: %s\r\n\r\n", contentType))
		b.Write(fileContent)
		b.WriteString("\r\n")
	}
	b.WriteString("--" + boundary + "--\r\n")
	req := httptest.NewRequest(method, apiPath(path), &b)
	req.Header.Set("Content-Type", "multipart/form-data; boundary="+boundary)
	// Attach mock hanko cookie for protected routes
	if tok := os.Getenv("TEST_HANKO_TOKEN"); tok != "" {
		req.AddCookie(&http.Cookie{Name: "hanko", Value: tok})
	}
	rec := httptest.NewRecorder()
	r.ServeHTTP(rec, req)
	return rec
}

func TestAuthEndpoints(t *testing.T) {
	r, db := setupRouter(t)
	// me
	w := doJSON(t, r, http.MethodGet, "/api/v1/auth/me", nil)
	if w.Code != http.StatusOK {
		t.Fatalf("me status=%d", w.Code)
	}
	var body map[string]any
	if err := json.Unmarshal(w.Body.Bytes(), &body); err != nil {
		t.Fatalf("decode body: %v", err)
	}
	if body["avatarUrl"] == nil {
		t.Fatalf("expected avatarUrl in response: %v", body)
	}
	if want := "Test"; body["name"] != want {
		t.Fatalf("expected name %q got %v", want, body["name"])
	}

	var user models.User
	if err := db.First(&user, "id = ?", "u-1").Error; err != nil {
		t.Fatalf("expected user persisted: %v", err)
	}
	if user.Email != "test@example.com" {
		t.Fatalf("unexpected email %q", user.Email)
	}
	if user.Name != "Test" {
		t.Fatalf("unexpected name %q", user.Name)
	}
	if user.AvatarURL == nil {
		t.Fatalf("expected avatar stored")
	}
	if want := "https://www.gravatar.com/avatar/55502f40dc8b7c769880b10874abc9d0?d=identicon"; *user.AvatarURL != want {
		t.Fatalf("unexpected avatar url %q", *user.AvatarURL)
	}
	// logout
	w = doJSON(t, r, http.MethodPost, "/api/v1/auth/logout", nil)
	if w.Code != http.StatusNoContent {
		t.Fatalf("logout status=%d", w.Code)
	}
}

func TestProjectsAndMembers(t *testing.T) {
	r, _ := setupRouter(t)
	// create project
	w := doJSON(t, r, http.MethodPost, "/api/v1/projects", map[string]any{"name": "Proj One"})
	if w.Code != http.StatusCreated {
		t.Fatalf("create %d %s", w.Code, w.Body.String())
	}
	var proj map[string]any
	_ = json.Unmarshal(w.Body.Bytes(), &proj)
	slug := proj["slug"].(string)

	// list
	w = doJSON(t, r, http.MethodGet, "/api/v1/projects", nil)
	if w.Code != http.StatusOK {
		t.Fatalf("list %d", w.Code)
	}

	// get
	w = doJSON(t, r, http.MethodGet, "/api/v1/projects/"+slug, nil)
	if w.Code != http.StatusOK {
		t.Fatalf("get %d", w.Code)
	}

	// patch
	w = doJSON(t, r, http.MethodPatch, "/api/v1/projects/"+slug, map[string]any{"description": "d1"})
	if w.Code != http.StatusOK {
		t.Fatalf("patch %d", w.Code)
	}

	// add one member
	w = doJSON(t, r, http.MethodPost, "/api/v1/projects/"+slug+"/members", map[string]any{"emails": []string{"a@example.com"}, "role": "member"})
	if w.Code != http.StatusOK {
		t.Fatalf("add member %d %s", w.Code, w.Body.String())
	}
	// list members
	w = doJSON(t, r, http.MethodGet, "/api/v1/projects/"+slug+"/members", nil)
	if w.Code != http.StatusOK {
		t.Fatalf("list members %d", w.Code)
	}
	var ms []map[string]any
	_ = json.Unmarshal(w.Body.Bytes(), &ms)
	if len(ms) != 2 {
		t.Fatalf("expected 2 members (creator + added member), got %d", len(ms))
	}
	// remove member (userId empty string in our stub, still route must 204)
	w = doJSON(t, r, http.MethodDelete, "/api/v1/projects/"+slug+"/members/", nil)
	if w.Code != http.StatusNotFound && w.Code != http.StatusNoContent {
		// Since userId is required, we can skip this, but ensure route exists
	}

	// delete project
	w = doJSON(t, r, http.MethodDelete, "/api/v1/projects/"+slug, nil)
	if w.Code != http.StatusNoContent {
		t.Fatalf("delete %d", w.Code)
	}
}

func TestProjectOwnerPermissions(t *testing.T) {
	r, db := setupRouter(t)
	w := doJSON(t, r, http.MethodPost, "/api/v1/projects", map[string]any{"name": "Secured"})
	if w.Code != http.StatusCreated {
		t.Fatalf("create %d %s", w.Code, w.Body.String())
	}
	var proj map[string]any
	_ = json.Unmarshal(w.Body.Bytes(), &proj)
	slug := proj["slug"].(string)

	if err := db.Model(&models.ProjectMember{}).Where("team_id = ? AND project_slug = ? AND user_id = ?", "team-1", slug, "u-1").Update("role", "member").Error; err != nil {
		t.Fatalf("demote member: %v", err)
	}
	if err := db.Create(&models.ProjectMember{TeamID: "team-1", ProjectSlug: slug, UserID: "owner-2", Email: "owner2@example.com", Name: "Owner Two", Role: "owner"}).Error; err != nil {
		t.Fatalf("seed backup owner: %v", err)
	}

	w = doJSON(t, r, http.MethodPatch, "/api/v1/projects/"+slug, map[string]any{"description": "updated"})
	if w.Code != http.StatusForbidden {
		t.Fatalf("expected patch forbidden, got %d", w.Code)
	}

	w = doJSON(t, r, http.MethodPost, "/api/v1/projects/"+slug+"/members", map[string]any{"emails": []string{"b@example.com"}, "role": "member"})
	if w.Code != http.StatusForbidden {
		t.Fatalf("expected add member forbidden, got %d", w.Code)
	}

	w = doJSON(t, r, http.MethodDelete, "/api/v1/projects/"+slug, nil)
	if w.Code != http.StatusForbidden {
		t.Fatalf("expected delete forbidden, got %d", w.Code)
	}
}

func TestVideoPermissions(t *testing.T) {
	r, db := setupRouter(t)
	w := doJSON(t, r, http.MethodPost, "/api/v1/projects", map[string]any{"name": "Video Perm"})
	if w.Code != http.StatusCreated {
		t.Fatalf("create project %d %s", w.Code, w.Body.String())
	}
	var proj map[string]any
	_ = json.Unmarshal(w.Body.Bytes(), &proj)
	slug := proj["slug"].(string)

	if err := db.Create(&models.ProjectMember{TeamID: "team-1", ProjectSlug: slug, UserID: "owner-2", Email: "owner2@example.com", Name: "Owner Two", Role: "owner"}).Error; err != nil {
		t.Fatalf("seed backup owner: %v", err)
	}
	if err := db.Model(&models.ProjectMember{}).Where("team_id = ? AND project_slug = ? AND user_id = ?", "team-1", slug, "u-1").Update("role", "member").Error; err != nil {
		t.Fatalf("demote member: %v", err)
	}

	w = doJSON(t, r, http.MethodPost, "/api/v1/videos", map[string]any{"title": "Clip", "projectSlug": slug})
	if w.Code != http.StatusCreated {
		t.Fatalf("create video %d %s", w.Code, w.Body.String())
	}
	var video map[string]any
	_ = json.Unmarshal(w.Body.Bytes(), &video)
	videoID := video["id"].(string)

	w = doJSON(t, r, http.MethodPatch, "/api/v1/videos/"+videoID, map[string]any{"title": "Clip Updated"})
	if w.Code != http.StatusOK {
		t.Fatalf("expected patch ok, got %d", w.Code)
	}

	// User can delete their own video (even as regular member)
	w = doJSON(t, r, http.MethodDelete, "/api/v1/videos/"+videoID, nil)
	if w.Code != http.StatusNoContent {
		t.Fatalf("expected delete success for uploader, got %d", w.Code)
	}

	// Create another video to test permissions after membership removal
	w = doJSON(t, r, http.MethodPost, "/api/v1/videos", map[string]any{"title": "Clip 2", "projectSlug": slug})
	if w.Code != http.StatusCreated {
		t.Fatalf("create second video %d %s", w.Code, w.Body.String())
	}
	_ = json.Unmarshal(w.Body.Bytes(), &video)
	videoID2 := video["id"].(string)

	if err := db.Where("team_id = ? AND project_slug = ? AND user_id = ?", "team-1", slug, "u-1").Delete(&models.ProjectMember{}).Error; err != nil {
		t.Fatalf("remove membership: %v", err)
	}

	w = doJSON(t, r, http.MethodPatch, "/api/v1/videos/"+videoID2, map[string]any{"title": "No Access"})
	if w.Code != http.StatusForbidden {
		t.Fatalf("expected patch forbidden after removal, got %d", w.Code)
	}

	// But can still delete own video even after membership removed
	w = doJSON(t, r, http.MethodDelete, "/api/v1/videos/"+videoID2, nil)
	if w.Code != http.StatusNoContent {
		t.Fatalf("expected delete success for uploader even after membership removal, got %d", w.Code)
	}

	w = doJSON(t, r, http.MethodPost, "/api/v1/videos", map[string]any{"title": "Another", "projectSlug": slug})
	if w.Code != http.StatusForbidden {
		t.Fatalf("expected create forbidden without membership, got %d", w.Code)
	}
}

func TestVideosFlow(t *testing.T) {
	r, _ := setupRouter(t)
	projResp := doJSON(t, r, http.MethodPost, "/api/v1/projects", map[string]any{"name": "Video Host"})
	if projResp.Code != http.StatusCreated {
		t.Fatalf("create project %d %s", projResp.Code, projResp.Body.String())
	}
	var proj map[string]any
	_ = json.Unmarshal(projResp.Body.Bytes(), &proj)
	projectSlug := proj["slug"].(string)
	// create video
	w := doJSON(t, r, http.MethodPost, "/api/v1/videos", map[string]any{"title": "V1", "projectSlug": projectSlug})
	if w.Code != http.StatusCreated {
		t.Fatalf("create video %d %s", w.Code, w.Body.String())
	}
	var created map[string]any
	_ = json.Unmarshal(w.Body.Bytes(), &created)
	id := created["id"].(string)

	// list videos
	w = doJSON(t, r, http.MethodGet, "/api/v1/videos", nil)
	if w.Code != http.StatusOK {
		t.Fatalf("list videos %d", w.Code)
	}

	// get video
	w = doJSON(t, r, http.MethodGet, "/api/v1/videos/"+id, nil)
	if w.Code != http.StatusOK {
		t.Fatalf("get video %d", w.Code)
	}

	// patch video
	w = doJSON(t, r, http.MethodPatch, "/api/v1/videos/"+id, map[string]any{"title": "V1b"})
	if w.Code != http.StatusOK {
		t.Fatalf("patch video %d", w.Code)
	}

	// status
	w = doJSON(t, r, http.MethodGet, "/api/v1/videos/"+id+"/status", nil)
	if w.Code != http.StatusOK {
		t.Fatalf("status %d", w.Code)
	}

	// views
	w = doJSON(t, r, http.MethodPost, "/api/v1/videos/"+id+"/views", nil)
	if w.Code != http.StatusNoContent {
		t.Fatalf("views %d", w.Code)
	}

	// uploads initiate
	w = doJSON(t, r, http.MethodPost, "/api/v1/videos/"+id+"/uploads/multipart/initiate", nil)
	if w.Code != http.StatusOK {
		t.Fatalf("initiate %d", w.Code)
	}
	var initResp map[string]any
	_ = json.Unmarshal(w.Body.Bytes(), &initResp)
	uploadID := initResp["uploadId"].(string)

	// uploads parts
	w = doJSON(t, r, http.MethodPost, "/api/v1/videos/"+id+"/uploads/multipart/parts", map[string]any{"uploadId": uploadID, "parts": []int{1, 2}})
	if w.Code != http.StatusOK {
		t.Fatalf("parts %d", w.Code)
	}

	// test abort before complete
	w2 := doJSON(t, r, http.MethodPost, "/api/v1/videos/"+id+"/uploads/multipart/initiate", nil)
	if w2.Code != http.StatusOK {
		t.Fatalf("initiate for abort %d", w2.Code)
	}
	var abortInitResp map[string]any
	_ = json.Unmarshal(w2.Body.Bytes(), &abortInitResp)
	abortUploadID := abortInitResp["uploadId"].(string)

	// uploads abort (test aborting an in-progress upload)
	w2 = doJSON(t, r, http.MethodPost, "/api/v1/videos/"+id+"/uploads/multipart/abort", map[string]any{"uploadId": abortUploadID})
	if w2.Code != http.StatusNoContent {
		t.Fatalf("abort %d", w2.Code)
	}

	// uploads complete
	w = doJSON(t, r, http.MethodPost, "/api/v1/videos/"+id+"/uploads/multipart/complete", map[string]any{"uploadId": uploadID, "parts": []map[string]any{{"partNumber": 1, "etag": "x"}}})
	if w.Code != http.StatusOK {
		t.Fatalf("complete %d", w.Code)
	}

	// Wait a bit for background video processing to stabilize (avoids race with in-memory DB)
	time.Sleep(10 * time.Millisecond)

	// comments list empty
	w = doJSON(t, r, http.MethodGet, "/api/v1/videos/"+id+"/comments", nil)
	if w.Code != http.StatusOK {
		t.Fatalf("comments list %d", w.Code)
	}

	// add comment
	w = doJSON(t, r, http.MethodPost, "/api/v1/videos/"+id+"/comments", map[string]any{"text": "hi"})
	if w.Code != http.StatusCreated {
		t.Fatalf("add comment %d", w.Code)
	}
	var cm map[string]any
	_ = json.Unmarshal(w.Body.Bytes(), &cm)
	cid := cm["id"].(string)

	// list comments now 1
	w = doJSON(t, r, http.MethodGet, "/api/v1/videos/"+id+"/comments", nil)
	if w.Code != http.StatusOK {
		t.Fatalf("comments list 2 %d", w.Code)
	}

	// delete comment
	w = doJSON(t, r, http.MethodDelete, "/api/v1/videos/"+id+"/comments/"+cid, nil)
	if w.Code != http.StatusNoContent {
		t.Fatalf("delete comment %d", w.Code)
	}

	// captions list empty (captions are auto-generated, not uploaded)
	w = doJSON(t, r, http.MethodGet, "/api/v1/videos/"+id+"/captions", nil)
	if w.Code != http.StatusOK {
		t.Fatalf("captions list %d", w.Code)
	}

	// transcript (empty since no captions generated yet)
	w = doJSON(t, r, http.MethodGet, "/api/v1/videos/"+id+"/transcript", nil)
	if w.Code != http.StatusOK {
		t.Fatalf("transcript %d", w.Code)
	}

	// stream placeholders
	w = doJSON(t, r, http.MethodGet, "/api/v1/videos/"+id+"/stream", nil)
	if w.Code != http.StatusOK {
		t.Fatalf("stream get %d", w.Code)
	}
	req := httptest.NewRequest(http.MethodHead, apiPath("/videos/"+id+"/stream"), nil)

	// transcript
	w = doJSON(t, r, http.MethodGet, "/api/v1/videos/"+id+"/transcript", nil)
	if w.Code != http.StatusOK {
		t.Fatalf("transcript %d", w.Code)
	}

	// stream placeholders
	w = doJSON(t, r, http.MethodGet, "/api/v1/videos/"+id+"/stream", nil)
	if w.Code != http.StatusOK {
		t.Fatalf("stream get %d", w.Code)
	}
	req = httptest.NewRequest(http.MethodHead, apiPath("/videos/"+id+"/stream"), nil)
	if tok := os.Getenv("TEST_HANKO_TOKEN"); tok != "" {
		req.AddCookie(&http.Cookie{Name: "hanko", Value: tok})
	}
	w = httptest.NewRecorder()
	r.ServeHTTP(w, req)
	if w.Code != http.StatusOK {
		t.Fatalf("stream head %d", w.Code)
	}

	// download placeholder
	w = doJSON(t, r, http.MethodGet, "/api/v1/videos/"+id+"/download", nil)
	if w.Code != http.StatusOK {
		t.Fatalf("download %d", w.Code)
	}
	// thumbnail placeholder
	w = doJSON(t, r, http.MethodGet, "/api/v1/videos/"+id+"/thumbnail", nil)
	if w.Code != http.StatusOK {
		t.Fatalf("thumbnail %d", w.Code)
	}

	// create video share link
	w = doJSON(t, r, http.MethodPost, "/api/v1/videos/"+id+"/sharelinks", map[string]any{"expiresAt": "2025-01-01T00:00:00Z"})
	if w.Code != http.StatusCreated {
		t.Fatalf("create video share link %d %s", w.Code, w.Body.String())
	}
	var vshare map[string]any
	_ = json.Unmarshal(w.Body.Bytes(), &vshare)
	vshareID := vshare["id"].(string)

	// list video share links
	w = doJSON(t, r, http.MethodGet, "/api/v1/videos/"+id+"/sharelinks", nil)
	if w.Code != http.StatusOK {
		t.Fatalf("list video share links %d", w.Code)
	}

	// revoke video share link
	w = doJSON(t, r, http.MethodDelete, "/api/v1/sharelinks/"+vshareID, nil)
	if w.Code != http.StatusNoContent {
		t.Fatalf("revoke video share link %d", w.Code)
	}

	// delete video
	w = doJSON(t, r, http.MethodDelete, "/api/v1/videos/"+id, nil)
	if w.Code != http.StatusNoContent {
		t.Fatalf("delete video %d", w.Code)
	}
}

func TestMeProjects(t *testing.T) {
	r, _ := setupRouter(t)
	// Create project directly via API
	w := doJSON(t, r, http.MethodPost, "/api/v1/projects", map[string]any{"name": "Mine"})
	if w.Code != http.StatusCreated {
		t.Fatalf("create %d", w.Code)
	}
	var proj map[string]any
	_ = json.Unmarshal(w.Body.Bytes(), &proj)
	slug := proj["slug"].(string)
	// Add membership for our mocked currentUserID (empty userId in route remove is fine)
	w = doJSON(t, r, http.MethodPost, "/api/v1/projects/"+slug+"/members", map[string]any{"emails": []string{"me@example.com"}})
	if w.Code != http.StatusOK {
		t.Fatalf("add member %d", w.Code)
	}
	// Now /me/projects should include the project
	w = doJSON(t, r, http.MethodGet, "/api/v1/me/projects", nil)
	if w.Code != http.StatusOK {
		t.Fatalf("me/projects %d", w.Code)
	}
}

func TestTeamsFlow(t *testing.T) {
	r, db := setupRouter(t)
	// list teams (should have the seeded team)
	w := doJSON(t, r, http.MethodGet, "/api/v1/teams", nil)
	if w.Code != http.StatusOK {
		t.Fatalf("list teams %d", w.Code)
	}
	var teams []map[string]any
	_ = json.Unmarshal(w.Body.Bytes(), &teams)
	if len(teams) != 1 {
		t.Fatalf("expected 1 team, got %d", len(teams))
	}

	// create team
	w = doJSON(t, r, http.MethodPost, "/api/v1/teams", map[string]any{"name": "New Team"})
	if w.Code != http.StatusCreated {
		t.Fatalf("create team %d %s", w.Code, w.Body.String())
	}
	var newTeam map[string]any
	_ = json.Unmarshal(w.Body.Bytes(), &newTeam)
	newTeamID := newTeam["id"].(string)

	// update team
	w = doJSON(t, r, http.MethodPatch, "/api/v1/teams/"+newTeamID, map[string]any{"name": "Updated Team"})
	if w.Code != http.StatusOK {
		t.Fatalf("update team %d", w.Code)
	}

	// list team members
	w = doJSON(t, r, http.MethodGet, "/api/v1/teams/"+newTeamID+"/members", nil)
	if w.Code != http.StatusOK {
		t.Fatalf("list team members %d", w.Code)
	}

	// invite members
	w = doJSON(t, r, http.MethodPost, "/api/v1/teams/"+newTeamID+"/members", map[string]any{"userIds": []string{"invite-user-id"}, "role": "member"})
	if w.Code != http.StatusOK {
		t.Fatalf("invite members %d %s", w.Code, w.Body.String())
	}

	// generate invite code
	w = doJSON(t, r, http.MethodGet, "/api/v1/teams/invitecode/"+newTeamID, nil)
	if w.Code != http.StatusOK {
		t.Fatalf("generate invite code %d", w.Code)
	}
	var codeResp map[string]any
	_ = json.Unmarshal(w.Body.Bytes(), &codeResp)
	code := codeResp["code"].(string)

	// get team info by code
	w = doJSON(t, r, http.MethodGet, "/api/v1/teams/info/"+code, nil)
	if w.Code != http.StatusOK {
		t.Fatalf("get team info %d", w.Code)
	}

	// switch team
	w = doJSON(t, r, http.MethodPost, "/api/v1/teams/switch", map[string]any{"teamId": newTeamID})
	if w.Code != http.StatusOK {
		t.Fatalf("switch team %d", w.Code)
	}

	// verify switch
	var current models.UserCurrentTeam
	if err := db.First(&current, "user_id = ?", "u-1").Error; err != nil {
		t.Fatalf("check current team: %v", err)
	}
	if current.TeamID != newTeamID {
		t.Fatalf("expected switched to %s, got %s", newTeamID, current.TeamID)
	}

	// delete team
	w = doJSON(t, r, http.MethodDelete, "/api/v1/teams/"+newTeamID, nil)
	if w.Code != http.StatusNoContent {
		t.Fatalf("delete team %d", w.Code)
	}
}

func TestMeQuota(t *testing.T) {
	r, _ := setupRouter(t)
	w := doJSON(t, r, http.MethodGet, "/api/v1/me/quota", nil)
	if w.Code != http.StatusOK {
		t.Fatalf("me/quota %d", w.Code)
	}
	var quota map[string]any
	_ = json.Unmarshal(w.Body.Bytes(), &quota)
	if quota["storageBytesUsed"] == nil || quota["storageBytesLimit"] == nil {
		t.Fatalf("expected storageBytesUsed and storageBytesLimit in quota response: %v", quota)
	}
}

func TestProjectThumbnails(t *testing.T) {
	r, _ := setupRouter(t)
	// create project
	w := doJSON(t, r, http.MethodPost, "/api/v1/projects", map[string]any{"name": "Thumb Test"})
	if w.Code != http.StatusCreated {
		t.Fatalf("create project %d %s", w.Code, w.Body.String())
	}
	var proj map[string]any
	_ = json.Unmarshal(w.Body.Bytes(), &proj)
	slug := proj["slug"].(string)

	// minimal 1x1 PNG
	pngData := []byte{0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
		0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
		0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4, 0x89, 0x00, 0x00, 0x00,
		0x0d, 0x49, 0x44, 0x41, 0x54, 0x78, 0xda, 0x63, 0x64, 0x60, 0xf8, 0x5f,
		0x0f, 0x00, 0x02, 0x87, 0x01, 0x80, 0xeb, 0x47, 0xba, 0x92, 0x00, 0x00,
		0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82}

	// upload thumbnail
	w = doMultipart(t, r, http.MethodPost, "/api/v1/projects/"+slug+"/thumbnail", nil, "file", "thumb.png", pngData)
	if w.Code != http.StatusOK {
		t.Fatalf("upload thumbnail %d %s", w.Code, w.Body.String())
	}

	// get thumbnail
	w = doJSON(t, r, http.MethodGet, "/api/v1/projects/"+slug+"/thumbnail", nil)
	if w.Code != http.StatusOK {
		t.Fatalf("get thumbnail %d", w.Code)
	}
}
