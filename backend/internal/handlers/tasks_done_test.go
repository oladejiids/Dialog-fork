package handlers

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/gin-gonic/gin"
)

func TestUpdateTask_DoneProgress(t *testing.T) {
	db, h, r := setupFullHandlersTest(t)
	teamID := "team-1"
	projectSlug := "proj-1"
	userID := "user-1"

	db.Create(&models.Team{ID: teamID, Name: "Team 1"})
	db.Create(&models.TeamMember{TeamID: teamID, UserID: userID, Role: "owner"})
	db.Create(&models.Project{TeamID: teamID, Slug: projectSlug, Name: "Project 1"})
	db.Create(&models.ProjectMember{ProjectSlug: projectSlug, UserID: userID, Role: "owner"})

	// Create a task with 0 progress and Todo state
	task := models.Task{TeamID: teamID, ProjectSlug: projectSlug, Number: 1, Title: "Task 1", State: "Todo", Progress: 0}
	db.Create(&task)

	r.PATCH("/projects/:slug/tasks/:number", h.UpdateTaskByNumber)

	// Update state to Done
	body := map[string]any{"state": "Done"}
	b, _ := json.Marshal(body)
	w := httptest.NewRecorder()

	r2 := gin.New()
	r2.Use(func(c *gin.Context) {
		c.Set("team.id", teamID)
		c.Set("user.subject", userID)
		c.Set("user.name", "Test User")
		c.Set("user.email", "test@example.com")
		c.Next()
	})
	r2.PATCH("/projects/:slug/tasks/:number", h.UpdateTaskByNumber)
	r2.ServeHTTP(w, httptest.NewRequest(http.MethodPatch, "/projects/"+projectSlug+"/tasks/1", bytes.NewReader(b)))

	if w.Code != http.StatusOK {
		t.Fatalf("status=%d body=%s", w.Code, w.Body.String())
	}

	// Verify progress is 100
	var updatedTask models.Task
	db.First(&updatedTask, task.ID)
	if updatedTask.Progress != 100 {
		t.Fatalf("expected progress=100, got %d", updatedTask.Progress)
	}
	if updatedTask.State != "Done" {
		t.Fatalf("expected state=Done, got %s", updatedTask.State)
	}
}

func TestCreateTask_DoneProgress(t *testing.T) {
	db, h, _ := setupFullHandlersTest(t)
	teamID := "team-1"
	projectSlug := "proj-1"
	userID := "user-1"

	db.Create(&models.Team{ID: teamID, Name: "Team 1"})
	db.Create(&models.TeamMember{TeamID: teamID, UserID: userID, Role: "owner"})
	db.Create(&models.Project{TeamID: teamID, Slug: projectSlug, Name: "Project 1"})
	db.Create(&models.ProjectMember{ProjectSlug: projectSlug, UserID: userID, Role: "owner"})

	body := map[string]any{
		"title":       "New Task",
		"projectSlug": projectSlug,
		"state":       "Done",
		"progress":    0, // Explicitly set to 0, should be overridden to 100
	}
	b, _ := json.Marshal(body)
	w := httptest.NewRecorder()

	r := gin.New()
	r.Use(func(c *gin.Context) {
		c.Set("team.id", teamID)
		c.Set("user.subject", userID)
		c.Set("user.name", "Test User")
		c.Set("user.email", "test@example.com")
		c.Next()
	})
	r.POST("/tasks", h.CreateTask)
	r.ServeHTTP(w, httptest.NewRequest(http.MethodPost, "/tasks", bytes.NewReader(b)))

	if w.Code != http.StatusCreated {
		t.Fatalf("status=%d body=%s", w.Code, w.Body.String())
	}

	var createdTask models.Task
	db.First(&createdTask, "title = ?", "New Task")
	if createdTask.Progress != 100 {
		t.Fatalf("expected progress=100, got %d", createdTask.Progress)
	}
}
