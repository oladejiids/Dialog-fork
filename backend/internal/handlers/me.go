package handlers

import (
	"net/http"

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

	// Calculate total storage used: originals + transcoded bytes
	var result struct {
		OriginalBytes   *int64
		TranscodedBytes *int64
	}
	if err := h.DB.Model(&models.Video{}).
		Select("SUM(file_size_bytes) as original_bytes, SUM(transcoded_bytes) as transcoded_bytes").
		Where("team_id = ?", teamID).
		Scan(&result).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}

	storageBytesUsed := int64(0)
	if result.OriginalBytes != nil {
		storageBytesUsed += *result.OriginalBytes
	}
	if result.TranscodedBytes != nil {
		storageBytesUsed += *result.TranscodedBytes
	}

	transcodedBytesUsed := int64(0)
	if result.TranscodedBytes != nil {
		transcodedBytesUsed = *result.TranscodedBytes
	}

	c.JSON(http.StatusOK, gin.H{
		"storageBytesUsed":    storageBytesUsed,
		"storageBytesLimit":   h.StorageLimit,
		"transcodedBytesUsed": transcodedBytesUsed,
		"videosCount":         videosCount,
		"videosLimit":         h.VideosLimit,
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
	teamID := c.GetString("team.id")

	accessibleSlugs, isUnrestricted, err := h.getUserAccessibleProjectSlugs(c)
	if err != nil {
		respondError(c, http.StatusInternalServerError, "permission check failed")
		return
	}

	var projects []models.Project

	// Super admin or team owner sees all projects in the team
	if isUnrestricted {
		if err := h.DB.Where("team_id = ?", teamID).Order("created_at DESC").Find(&projects).Error; err != nil {
			respondError(c, http.StatusInternalServerError, "db error")
			return
		}
		c.JSON(http.StatusOK, projects)
		return
	}

	// Regular users: Get projects by accessible slugs and team
	if len(accessibleSlugs) > 0 {
		if err := h.DB.Where("slug IN ? AND team_id = ?", accessibleSlugs, teamID).
			Order("created_at DESC").
			Find(&projects).Error; err != nil {
			respondError(c, http.StatusInternalServerError, "db error")
			return
		}
	}

	c.JSON(http.StatusOK, projects)
}
