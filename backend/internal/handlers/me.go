package handlers

import (
	"net/http"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/gin-gonic/gin"
)

// Quota godoc
//
//	@Summary		Get current user quota usage
//	@Description	Returns storage and video quota usage metrics for the authenticated user (mock values).
//	@Tags			me
//	@Produce		json
//	@Success		200	{object}	QuotaResponse
//	@Router			/me/quota [get]
func (h *Handler) Quota(c *gin.Context) {
	c.JSON(http.StatusOK, gin.H{
		"storageBytesUsed":  0,
		"storageBytesLimit": 10737418240, // 10GB example
		"videosCount":       0,
		"videosLimit":       1000,
	})
}

// MyProjects godoc
//
//	@Summary		List projects for current user
//	@Description	Returns projects the authenticated user is a member of.
//	@Tags			me
//	@Produce		json
//	@Success		200	{array}		Project
//	@Failure		500	{object}	ErrorEnvelope
//	@Router			/me/projects [get]
func (h *Handler) MyProjects(c *gin.Context) {
	uid := currentUserID(c)
	teamID := c.GetString("team.id")
	var projects []models.Project
	// Join ProjectMember -> Project by slug
	if err := h.DB.
		Model(&models.Project{}).
		Joins("JOIN project_members pm ON pm.project_slug = projects.slug").
		Where("pm.user_id = ? AND projects.team_id = ?", uid, teamID).
		Order("projects.created_at DESC").
		Find(&projects).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}
	c.JSON(http.StatusOK, projects)
}
