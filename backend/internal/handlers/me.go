package handlers

import (
	"net/http"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/config"
	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/gin-gonic/gin"
)

// Quota godoc
//
//	@Summary		Get current user quota usage
//	@Description	Returns storage and video quota usage metrics for the authenticated user.
//	@Tags			me
//	@Produce		json
//	@Success		200	{object}	QuotaResponse
//	@Router			/me/quota [get]
func (h *Handler) Quota(c *gin.Context) {
	teamID := c.GetString("team.id")
	var videosCount int64
	if err := h.DB.Model(&models.Video{}).Where("team_id = ?", teamID).Count(&videosCount).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}

	// Calculate total storage used by summing file_size_bytes
	var result struct {
		TotalBytes *int64
	}
	if err := h.DB.Model(&models.Video{}).
		Select("SUM(file_size_bytes) as total_bytes").
		Where("team_id = ? AND file_size_bytes IS NOT NULL", teamID).
		Scan(&result).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}

	storageBytesUsed := int64(0)
	if result.TotalBytes != nil {
		storageBytesUsed = *result.TotalBytes
	}

	c.JSON(http.StatusOK, gin.H{
		"storageBytesUsed":  storageBytesUsed,
		"storageBytesLimit": h.StorageLimit,
		"videosCount":       videosCount,
		"videosLimit":       h.VideosLimit,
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

	// Super admin sees all projects in the team
	if config.IsSuperAdmin(uid) {
		if err := h.DB.Where("team_id = ?", teamID).Order("created_at DESC").Find(&projects).Error; err != nil {
			respondError(c, http.StatusInternalServerError, "db error")
			return
		}
		c.JSON(http.StatusOK, projects)
		return
	}

	// Get project slugs where user is a member
	var memberSlugs []string
	if err := h.DB.Model(&models.ProjectMember{}).
		Where("user_id = ?", uid).
		Pluck("project_slug", &memberSlugs).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}

	// Get projects by slugs and team
	if len(memberSlugs) > 0 {
		if err := h.DB.Where("slug IN ? AND team_id = ?", memberSlugs, teamID).
			Order("created_at DESC").
			Find(&projects).Error; err != nil {
			respondError(c, http.StatusInternalServerError, "db error")
			return
		}
	}

	// If no projects found via membership, also include projects where user is team owner
	if len(projects) == 0 {
		var teamOwnerProjects []models.Project
		// Check if user is a team owner
		var teamMember models.TeamMember
		if err := h.DB.Where("team_id = ? AND user_id = ? AND role = ?", teamID, uid, "owner").First(&teamMember).Error; err == nil {
			// User is team owner, return all projects in the team
			if err := h.DB.Where("team_id = ?", teamID).Order("created_at DESC").Find(&teamOwnerProjects).Error; err != nil {
				respondError(c, http.StatusInternalServerError, "db error")
				return
			}
			projects = teamOwnerProjects
		}
	}

	c.JSON(http.StatusOK, projects)
}
