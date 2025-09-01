package handlers

import (
	"net/http"
	"strings"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/gin-gonic/gin"
)

// GET /projects
func (h *Handler) ListProjects(c *gin.Context) {
	var items []models.Project
	q := strings.TrimSpace(c.Query("q"))
	tx := h.DB
	if q != "" {
		tx = tx.Where("LOWER(name) LIKE ? OR LOWER(description) LIKE ?", "%"+strings.ToLower(q)+"%", "%"+strings.ToLower(q)+"%")
	}
	if err := tx.Order("created_at DESC").Find(&items).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}
	c.JSON(http.StatusOK, items)
}

// POST /projects
func (h *Handler) CreateProject(c *gin.Context) {
	var req struct {
		Name        string  `json:"name"`
		Description *string `json:"description"`
	}
	if err := c.ShouldBindJSON(&req); err != nil || strings.TrimSpace(req.Name) == "" {
		respondError(c, http.StatusBadRequest, "invalid request")
		return
	}
	p := models.Project{Slug: slugify(req.Name), Name: strings.TrimSpace(req.Name), Description: req.Description}
	if err := h.DB.Create(&p).Error; err != nil {
		respondError(c, http.StatusBadRequest, "could not create project")
		return
	}
	c.JSON(http.StatusCreated, p)
}

// GET /projects/:slug
func (h *Handler) GetProject(c *gin.Context) {
	var p models.Project
	if err := h.DB.First(&p, "slug = ?", c.Param("slug")).Error; err != nil {
		respondError(c, http.StatusNotFound, "project not found")
		return
	}
	c.JSON(http.StatusOK, p)
}

// PATCH /projects/:slug
func (h *Handler) UpdateProject(c *gin.Context) {
	var p models.Project
	if err := h.DB.First(&p, "slug = ?", c.Param("slug")).Error; err != nil {
		respondError(c, http.StatusNotFound, "project not found")
		return
	}
	var body struct {
		Name         *string `json:"name"`
		Description  *string `json:"description"`
		Icon         *string `json:"icon"`
		ThumbnailURL *string `json:"thumbnailUrl"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		respondError(c, http.StatusBadRequest, "invalid body")
		return
	}
	if body.Name != nil {
		p.Name = *body.Name
	}
	if body.Description != nil {
		p.Description = body.Description
	}
	if body.Icon != nil {
		p.Icon = body.Icon
	}
	if body.ThumbnailURL != nil {
		p.ThumbnailURL = body.ThumbnailURL
	}
	if err := h.DB.Save(&p).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "update failed")
		return
	}
	c.JSON(http.StatusOK, p)
}

// DELETE /projects/:slug
func (h *Handler) DeleteProject(c *gin.Context) {
	if err := h.DB.Delete(&models.Project{}, "slug = ?", c.Param("slug")).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "delete failed")
		return
	}
	c.Status(http.StatusNoContent)
}

// GET /projects/:slug/members
func (h *Handler) ListMembers(c *gin.Context) {
	var ms []models.ProjectMember
	if err := h.DB.Where("project_slug = ?", c.Param("slug")).Find(&ms).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}
	// shape as in spec
	out := make([]gin.H, 0, len(ms))
	for _, m := range ms {
		out = append(out, gin.H{"userId": m.UserID, "email": m.Email, "name": m.Name, "role": m.Role})
	}
	c.JSON(http.StatusOK, out)
}

// POST /projects/:slug/members
func (h *Handler) AddMembers(c *gin.Context) {
	var body struct {
		Emails []string `json:"emails"`
		Role   string   `json:"role"`
	}
	if err := c.ShouldBindJSON(&body); err != nil || len(body.Emails) == 0 {
		respondError(c, http.StatusBadRequest, "invalid request")
		return
	}
	if body.Role == "" {
		body.Role = "member"
	}
	added := []gin.H{}
	skipped := []gin.H{}
	for _, e := range body.Emails {
		pm := models.ProjectMember{ProjectSlug: c.Param("slug"), UserID: "", Email: e, Name: e, Role: body.Role}
		if err := h.DB.Create(&pm).Error; err != nil {
			skipped = append(skipped, gin.H{"email": e, "reason": "db"})
			continue
		}
		added = append(added, gin.H{"userId": pm.UserID, "email": pm.Email})
	}
	c.JSON(http.StatusOK, gin.H{"added": added, "skipped": skipped})
}

// DELETE /projects/:slug/members/:userId
func (h *Handler) RemoveMember(c *gin.Context) {
	if err := h.DB.Delete(&models.ProjectMember{}, "project_slug = ? AND user_id = ?", c.Param("slug"), c.Param("userId")).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "remove failed")
		return
	}
	c.Status(http.StatusNoContent)
}
