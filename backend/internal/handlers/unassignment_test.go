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

func TestUpdateTask_Unassignment(t *testing.T) {
	db, h, r := setupFullHandlersTest(t)
	teamID := "team-1"
	projectSlug := "proj-1"
	userID := "user-1"

	db.Create(&models.Team{ID: teamID, Name: "Team 1"})
	db.Create(&models.TeamMember{TeamID: teamID, UserID: userID, Role: "owner"})
	db.Create(&models.Project{TeamID: teamID, Slug: projectSlug, Name: "Project 1"})
	db.Create(&models.ProjectMember{ProjectSlug: projectSlug, UserID: userID, Role: "owner"})
	db.Create(&models.Task{TeamID: teamID, ProjectSlug: projectSlug, Number: 1, Title: "Task 1", State: "Todo"})
	db.Create(&models.TaskAssignee{TaskID: 1, UserID: userID, UserName: "User 1"})

	r.Use(func(c *gin.Context) {
		c.Set("team.id", teamID)
		c.Set("user.subject", userID)
		c.Next()
	})
	r.PATCH("/projects/:slug/tasks/:number", h.UpdateTaskByNumber)

	// Verify initially assigned
	var count int64
	db.Model(&models.TaskAssignee{}).Where("task_id = ?", 1).Count(&count)
	if count != 1 {
		t.Fatalf("expected 1 assignee, got %d", count)
	}

	// Unassign
	body := map[string]any{"assignees": []string{}}
	b, _ := json.Marshal(body)
	w := httptest.NewRecorder()

	// Create a new router for this request because the one from setupFullHandlersTest might have different paths
	r2 := gin.New()
	r2.Use(func(c *gin.Context) {
		c.Set("team.id", teamID)
		c.Set("user.subject", userID)
		c.Next()
	})
	r2.PATCH("/projects/:slug/tasks/:number", h.UpdateTaskByNumber)
	r2.ServeHTTP(w, httptest.NewRequest(http.MethodPatch, "/projects/"+projectSlug+"/tasks/1", bytes.NewReader(b)))

	if w.Code != http.StatusOK {
		t.Fatalf("status=%d body=%s", w.Code, w.Body.String())
	}

	// Verify unassigned
	db.Model(&models.TaskAssignee{}).Where("task_id = ?", 1).Count(&count)
	if count != 0 {
		t.Fatalf("expected 0 assignees after unassignment, got %d", count)
	}
}
