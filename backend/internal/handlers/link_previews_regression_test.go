package handlers

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/gorm"
)

func TestLegacyObjectLinkPreviewsDoNot500AcrossReadSurfaces(t *testing.T) {
	t.Run("video comments list", func(t *testing.T) {
		db, h, r := setup(t)
		r.Use(func(c *gin.Context) {
			c.Set("team.id", "team-comments")
			c.Next()
		})
		r.GET("/videos/:id/comments", h.ListComments)

		seedVideoContext(t, db, "team-comments", "proj-comments", "video-comments", "user-comments")
		if err := db.Exec(
			`INSERT INTO comments (id, video_id, author_id, text, link_previews, comment_type, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
			"comment-1", "video-comments", "user-comments", "check this", `{"url":"https://example.com","normalizedUrl":"https://example.com"}`, "user", time.Now().UTC(),
		).Error; err != nil {
			t.Fatalf("insert comment: %v", err)
		}

		w := httptest.NewRecorder()
		r.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/videos/video-comments/comments", nil))
		if w.Code != http.StatusOK {
			t.Fatalf("status: %d body=%s", w.Code, w.Body.String())
		}

		var payload []map[string]any
		if err := json.Unmarshal(w.Body.Bytes(), &payload); err != nil {
			t.Fatalf("unmarshal: %v", err)
		}
		if len(payload) != 1 {
			t.Fatalf("expected one comment, got %d", len(payload))
		}
		assertJSONArrayField(t, payload[0], "linkPreviews")
	})

	t.Run("call chat list", func(t *testing.T) {
		db, h, r := setup(t)
		if err := db.AutoMigrate(&models.Call{}, &models.CallRecording{}); err != nil {
			t.Fatalf("migrate call models: %v", err)
		}
		r.GET("/calls/:id/chat", h.GetCallChat)

		seedVideoContext(t, db, "team-chat", "proj-chat", "video-chat", "user-chat")

		callID := uuid.New()
		call := models.Call{
			ID:          callID,
			ProjectSlug: "proj-chat",
			RoomName:    "room-chat",
			Title:       "Call Chat",
		}
		if err := db.Create(&call).Error; err != nil {
			t.Fatalf("create call: %v", err)
		}

		videoID := "video-chat"
		recording := models.CallRecording{
			CallID:   callID,
			VideoID:  &videoID,
			TeamID:   "team-chat",
			Status:   "processing",
			EgressID: "egress-chat",
		}
		if err := db.Create(&recording).Error; err != nil {
			t.Fatalf("create recording: %v", err)
		}

		if err := db.Exec(
			`INSERT INTO comments (id, video_id, author_id, text, link_previews, comment_type, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
			"chat-comment-1", "video-chat", "user-chat", "chat link", `{"url":"https://chat.example","normalizedUrl":"https://chat.example"}`, "chat", time.Now().UTC(),
		).Error; err != nil {
			t.Fatalf("insert chat comment: %v", err)
		}

		w := httptest.NewRecorder()
		r.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/calls/"+callID.String()+"/chat", nil))
		if w.Code != http.StatusOK {
			t.Fatalf("status: %d body=%s", w.Code, w.Body.String())
		}

		var payload []map[string]any
		if err := json.Unmarshal(w.Body.Bytes(), &payload); err != nil {
			t.Fatalf("unmarshal: %v", err)
		}
		if len(payload) != 1 {
			t.Fatalf("expected one chat item, got %d", len(payload))
		}
		assertJSONArrayField(t, payload[0], "linkPreviews")
	})

	t.Run("task activity list", func(t *testing.T) {
		db, h, r := setup(t)
		r.Use(func(c *gin.Context) {
			c.Set("team.id", "team-task")
			c.Next()
		})
		r.GET("/projects/:slug/tasks/:number/activity", h.ListTaskActivity)

		task := models.Task{
			TeamID:      "team-task",
			ProjectSlug: "proj-task",
			Number:      42,
			Title:       "Task",
			State:       "Todo",
			Progress:    0,
		}
		if err := db.Create(&task).Error; err != nil {
			t.Fatalf("create task: %v", err)
		}

		if err := db.Exec(
			`INSERT INTO task_activities (id, task_id, user_id, type, comment_body, link_previews, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
			1, task.ID, "user-task", string(models.TaskActivityTypeCommentAdded), "task link", `{"url":"https://task.example","normalizedUrl":"https://task.example"}`, time.Now().UTC(),
		).Error; err != nil {
			t.Fatalf("insert task activity: %v", err)
		}

		w := httptest.NewRecorder()
		r.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/projects/proj-task/tasks/42/activity", nil))
		if w.Code != http.StatusOK {
			t.Fatalf("status: %d body=%s", w.Code, w.Body.String())
		}

		var payload map[string]any
		if err := json.Unmarshal(w.Body.Bytes(), &payload); err != nil {
			t.Fatalf("unmarshal: %v", err)
		}
		items, ok := payload["items"].([]any)
		if !ok || len(items) != 1 {
			t.Fatalf("expected one activity item, got %#v", payload["items"])
		}
		item, ok := items[0].(map[string]any)
		if !ok {
			t.Fatalf("expected object item, got %#v", items[0])
		}
		assertJSONArrayField(t, item, "linkPreviews")
	})

	t.Run("broadcast list and get", func(t *testing.T) {
		db, h, r := setup(t)
		if err := db.AutoMigrate(&models.BroadcastMessage{}, &models.BroadcastReply{}); err != nil {
			t.Fatalf("migrate broadcast models: %v", err)
		}
		r.Use(func(c *gin.Context) {
			c.Set("team.id", "team-broadcast")
			c.Next()
		})
		r.GET("/broadcasts", h.ListBroadcasts)
		r.GET("/broadcasts/:id", h.GetBroadcast)

		msgID := uuid.New().String()
		if err := db.Exec(
			`INSERT INTO broadcast_messages (id, team_id, author_id, content, link_previews, type, is_closed, reply_count, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			msgID, "team-broadcast", "user-broadcast", "broadcast link", `{"url":"https://broadcast.example","normalizedUrl":"https://broadcast.example"}`, "Decision", false, 1, time.Now().UTC(), time.Now().UTC(),
		).Error; err != nil {
			t.Fatalf("insert broadcast message: %v", err)
		}

		replyID := uuid.New().String()
		if err := db.Exec(
			`INSERT INTO broadcast_replies (id, broadcast_id, author_id, content, link_previews, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
			replyID, msgID, "user-broadcast", "reply link", `{"url":"https://reply.example","normalizedUrl":"https://reply.example"}`, time.Now().UTC(),
		).Error; err != nil {
			t.Fatalf("insert broadcast reply: %v", err)
		}

		listW := httptest.NewRecorder()
		r.ServeHTTP(listW, httptest.NewRequest(http.MethodGet, "/broadcasts", nil))
		if listW.Code != http.StatusOK {
			t.Fatalf("list status: %d body=%s", listW.Code, listW.Body.String())
		}

		var listPayload map[string]any
		if err := json.Unmarshal(listW.Body.Bytes(), &listPayload); err != nil {
			t.Fatalf("unmarshal list: %v", err)
		}
		listItems, ok := listPayload["items"].([]any)
		if !ok || len(listItems) != 1 {
			t.Fatalf("expected one broadcast item, got %#v", listPayload["items"])
		}
		listItem, ok := listItems[0].(map[string]any)
		if !ok {
			t.Fatalf("expected object item, got %#v", listItems[0])
		}
		assertJSONArrayField(t, listItem, "linkPreviews")

		getW := httptest.NewRecorder()
		r.ServeHTTP(getW, httptest.NewRequest(http.MethodGet, "/broadcasts/"+msgID, nil))
		if getW.Code != http.StatusOK {
			t.Fatalf("get status: %d body=%s", getW.Code, getW.Body.String())
		}

		var getPayload map[string]any
		if err := json.Unmarshal(getW.Body.Bytes(), &getPayload); err != nil {
			t.Fatalf("unmarshal get: %v", err)
		}
		assertJSONArrayField(t, getPayload, "linkPreviews")

		replies, ok := getPayload["replies"].([]any)
		if !ok || len(replies) != 1 {
			t.Fatalf("expected one reply, got %#v", getPayload["replies"])
		}
		reply, ok := replies[0].(map[string]any)
		if !ok {
			t.Fatalf("expected reply object, got %#v", replies[0])
		}
		assertJSONArrayField(t, reply, "linkPreviews")
	})
}

func seedVideoContext(t *testing.T, db *gorm.DB, teamID, projectSlug, videoID, userID string) {
	t.Helper()
	team := models.Team{ID: teamID, Name: "Team " + teamID}
	if err := db.Create(&team).Error; err != nil {
		t.Fatalf("create team: %v", err)
	}
	project := models.Project{Slug: projectSlug, TeamID: teamID, Name: "Project " + projectSlug}
	if err := db.Create(&project).Error; err != nil {
		t.Fatalf("create project: %v", err)
	}
	user := models.User{ID: userID, Name: "User " + userID, Email: userID + "@example.com"}
	if err := db.Create(&user).Error; err != nil {
		t.Fatalf("create user: %v", err)
	}
	video := models.Video{
		ID:           videoID,
		TeamID:       teamID,
		ProjectSlug:  projectSlug,
		Title:        "Video " + videoID,
		State:        models.VideoStateReady,
		UploadedByID: &userID,
	}
	if err := db.Create(&video).Error; err != nil {
		t.Fatalf("create video: %v", err)
	}
}

func assertJSONArrayField(t *testing.T, obj map[string]any, field string) {
	t.Helper()
	value, exists := obj[field]
	if !exists {
		t.Fatalf("missing %s in %#v", field, obj)
	}
	if _, ok := value.([]any); !ok {
		t.Fatalf("expected %s to be array, got %#v", field, value)
	}
}
