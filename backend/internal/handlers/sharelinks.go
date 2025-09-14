package handlers

import (
	"net/http"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/IDS-Company/Ascents-Dialog/backend/internal/sharelinks"
	"github.com/gin-gonic/gin"
)

// CreateVideoShare godoc
// @Summary Create share link for a video
// @Tags sharelinks
// @Produce json
// @Param id path string true "Video ID"
// @Success 201 {object} ShareLink
// @Failure 500 {object} ErrorEnvelope
// @Router /videos/{id}/sharelinks [post]
func (h *Handler) CreateVideoShare(c *gin.Context) {
	id := c.Param("id")
	by := currentUserID(c)
	sl, err := sharelinks.Create(c, h.DB, "video", id, &by)
	if err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}
	c.JSON(http.StatusCreated, sl)
}

// ListVideoShares godoc
// @Summary List share links for a video
// @Tags sharelinks
// @Produce json
// @Param id path string true "Video ID"
// @Success 200 {array} ShareLink
// @Failure 500 {object} ErrorEnvelope
// @Router /videos/{id}/sharelinks [get]
func (h *Handler) ListVideoShares(c *gin.Context) {
	id := c.Param("id")
	items, err := sharelinks.List(c, h.DB, "video", id)
	if err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}
	c.JSON(http.StatusOK, items)
}

// CreateProjectShare godoc
// @Summary Create share link for a project
// @Tags sharelinks
// @Produce json
// @Param slug path string true "Project slug"
// @Success 201 {object} ShareLink
// @Failure 500 {object} ErrorEnvelope
// @Router /projects/{slug}/sharelinks [post]
func (h *Handler) CreateProjectShare(c *gin.Context) {
	slug := c.Param("slug")
	by := currentUserID(c)
	sl, err := sharelinks.Create(c, h.DB, "project", slug, &by)
	if err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}
	c.JSON(http.StatusCreated, sl)
}

// ListProjectShares godoc
// @Summary List share links for a project
// @Tags sharelinks
// @Produce json
// @Param slug path string true "Project slug"
// @Success 200 {array} ShareLink
// @Failure 500 {object} ErrorEnvelope
// @Router /projects/{slug}/sharelinks [get]
func (h *Handler) ListProjectShares(c *gin.Context) {
	slug := c.Param("slug")
	items, err := sharelinks.List(c, h.DB, "project", slug)
	if err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}
	c.JSON(http.StatusOK, items)
}

// RevokeShare godoc
// @Summary Revoke a share link
// @Tags sharelinks
// @Param id path string true "Share link ID"
// @Success 204 {string} string "No Content"
// @Failure 500 {object} ErrorEnvelope
// @Router /sharelinks/{id} [delete]
func (h *Handler) RevokeShare(c *gin.Context) {
	id := c.Param("id")
	if err := sharelinks.Revoke(c, h.DB, id); err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}
	c.Status(http.StatusNoContent)
}

// ShareGetVideo godoc
// @Summary Resolve a video share link (public)
// @Tags public
// @Produce json
// @Param id path string true "Share link ID"
// @Success 200 {object} VideoDetail
// @Failure 404 {object} ErrorEnvelope
// @Router /share/{id}/video [get]
func (h *Handler) ShareGetVideo(c *gin.Context) {
	id := c.Param("id")
	sl, err := sharelinks.Resolve(c, h.DB, id)
	if err != nil || sl.ResourceType != "video" {
		respondError(c, http.StatusNotFound, "not found")
		return
	}
	var v models.Video
	if err := h.DB.First(&v, "id = ?", sl.ResourceID).Error; err != nil {
		respondError(c, http.StatusNotFound, "not found")
		return
	}
	c.JSON(http.StatusOK, gin.H{
		"id": v.ID, "title": v.Title, "description": v.Description,
		"projectSlug": v.ProjectSlug, "state": string(v.State),
		"createdAt": v.CreatedAt, "updatedAt": v.UpdatedAt,
		"thumbnailUrl": "/api/videos/" + v.ID + "/thumbnail",
		"sources":      gin.H{"streamUrl": "/api/videos/" + v.ID + "/stream", "downloadUrl": "/api/videos/" + v.ID + "/download"},
	})
}

// ShareProjectVideos godoc
// @Summary Resolve a project share link and list videos (public)
// @Tags public
// @Produce json
// @Param id path string true "Share link ID"
// @Success 200 {array} VideoSummary
// @Failure 404 {object} ErrorEnvelope
// @Router /share/{id}/videos [get]
func (h *Handler) ShareProjectVideos(c *gin.Context) {
	id := c.Param("id")
	sl, err := sharelinks.Resolve(c, h.DB, id)
	if err != nil || sl.ResourceType != "project" {
		respondError(c, http.StatusNotFound, "not found")
		return
	}
	var items []models.Video
	if err := h.DB.Where("project_slug = ?", sl.ResourceID).Order("created_at DESC").Find(&items).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}
	// Lookup project name
	var proj models.Project
	_ = h.DB.Select("slug", "name").First(&proj, "slug = ?", sl.ResourceID).Error
	out := make([]gin.H, 0, len(items))
	for _, v := range items {
		thumb := v.ThumbnailURL
		if thumb == nil || *thumb == "" {
			t := defaultThumbDataURL
			thumb = &t
		}
		out = append(out, gin.H{
			"id":           v.ID,
			"title":        v.Title,
			"projectSlug":  v.ProjectSlug,
			"projectName":  proj.Name,
			"state":        string(v.State),
			"createdAt":    v.CreatedAt,
			"thumbnailUrl": thumb,
			"views":        v.Views,
			"comments":     v.CommentsN,
			"shares":       v.Shares,
		})
	}
	c.JSON(http.StatusOK, out)
}
