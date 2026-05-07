package handlers

// PATCH /projects/:slug/lead — set or clear a project's lead.
//
// In the Accountability Dashboard model, "departments" are projects, and a
// project's lead is the user that everyone in that project reports to. This
// endpoint mutates Project.LeadID after validating that the proposed lead
// is a member of the same team.
//
// Authorization mirrors the existing UpdateProject handler: the caller
// must have project-owner permission on the project (via
// ensureProjectPermission with requireOwner=true).

import (
	"net/http"
	"strings"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/gin-gonic/gin"
)

func (h *Handler) PatchProjectLead(c *gin.Context) {
	project, ok := h.ensureProjectPermission(c, c.Param("slug"), true)
	if !ok {
		return
	}

	var body struct {
		LeadID *string `json:"leadId"` // null/empty clears the lead
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		respondError(c, http.StatusBadRequest, "invalid JSON")
		return
	}

	var leadID *string
	if body.LeadID != nil {
		trimmed := strings.TrimSpace(*body.LeadID)
		if trimmed != "" {
			// The lead must be a current member of the same team — otherwise
			// the dashboard's "reporting manager" lookup would point at
			// somebody who can't actually act on the report.
			var count int64
			if err := h.DB.Model(&models.TeamMember{}).
				Where("team_id = ? AND user_id = ?", project.TeamID, trimmed).
				Count(&count).Error; err != nil {
				respondError(c, http.StatusInternalServerError, "db error verifying lead")
				return
			}
			if count == 0 {
				respondError(c, http.StatusBadRequest, "lead must be a member of this team")
				return
			}
			leadID = &trimmed
		}
	}

	updates := map[string]any{"lead_id": leadID}
	if err := h.DB.Model(&models.Project{}).
		Where("team_id = ? AND slug = ?", project.TeamID, project.Slug).
		Updates(updates).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error saving project lead")
		return
	}

	var refreshed models.Project
	if err := h.DB.Where("team_id = ? AND slug = ?", project.TeamID, project.Slug).First(&refreshed).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error reloading project")
		return
	}
	c.JSON(http.StatusOK, refreshed)
}
