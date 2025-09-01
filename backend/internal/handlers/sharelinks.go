package handlers

import (
	"net/http"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/IDS-Company/Ascents-Dialog/backend/internal/sharelinks"
	"github.com/gin-gonic/gin"
)

// POST /videos/:id/sharelinks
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

// GET /videos/:id/sharelinks
func (h *Handler) ListVideoShares(c *gin.Context) {
	id := c.Param("id")
	items, err := sharelinks.List(c, h.DB, "video", id)
	if err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}
	c.JSON(http.StatusOK, items)
}

// POST /projects/:slug/sharelinks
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

// GET /projects/:slug/sharelinks
func (h *Handler) ListProjectShares(c *gin.Context) {
	slug := c.Param("slug")
	items, err := sharelinks.List(c, h.DB, "project", slug)
	if err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}
	c.JSON(http.StatusOK, items)
}

// DELETE /sharelinks/:id
func (h *Handler) RevokeShare(c *gin.Context) {
	id := c.Param("id")
	if err := sharelinks.Revoke(c, h.DB, id); err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}
	c.Status(http.StatusNoContent)
}

// GET /share/:id/video (public)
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

// GET /share/:id/videos (public, for project)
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
