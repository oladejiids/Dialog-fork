package handlers

import (
	"fmt"
	"io"
	"net/http"
	"path"
	"strings"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/IDS-Company/Ascents-Dialog/backend/internal/sharelinks"
	"github.com/gin-gonic/gin"
)

// CreateVideoShare godoc
//
//	@Summary	Create share link for a video
//	@Tags		sharelinks
//	@Produce	json
//	@Param		id	path		string	true	"Video ID"
//	@Success	201	{object}	ShareLink
//	@Failure	500	{object}	ErrorEnvelope
//	@Router		/videos/{id}/sharelinks [post]
func (h *Handler) CreateVideoShare(c *gin.Context) {
	id := c.Param("id")
	by := currentUserID(c)
	// Validate video belongs to team
	var v models.Video
	if err := h.DB.Select("id").First(&v, "id = ? AND team_id = ?", id, c.GetString("team.id")).Error; err != nil {
		respondError(c, http.StatusNotFound, "video not found")
		return
	}
	sl, err := sharelinks.Create(c, h.DB, c.GetString("team.id"), "video", id, &by)
	if err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}
	c.JSON(http.StatusCreated, sl)
}

// ListVideoShares godoc
//
//	@Summary	List share links for a video
//	@Tags		sharelinks
//	@Produce	json
//	@Param		id	path		string	true	"Video ID"
//	@Success	200	{array}		ShareLink
//	@Failure	500	{object}	ErrorEnvelope
//	@Router		/videos/{id}/sharelinks [get]
func (h *Handler) ListVideoShares(c *gin.Context) {
	id := c.Param("id")
	// Validate video belongs to team
	var v models.Video
	if err := h.DB.Select("id").First(&v, "id = ? AND team_id = ?", id, c.GetString("team.id")).Error; err != nil {
		respondError(c, http.StatusNotFound, "video not found")
		return
	}
	items, err := sharelinks.List(c, h.DB, c.GetString("team.id"), "video", id)
	if err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}
	c.JSON(http.StatusOK, items)
}

// CreateProjectShare godoc
//
//	@Summary	Create share link for a project
//	@Tags		sharelinks
//	@Produce	json
//	@Param		slug	path		string	true	"Project slug"
//	@Success	201		{object}	ShareLink
//	@Failure	500		{object}	ErrorEnvelope
//	@Router		/projects/{slug}/sharelinks [post]
func (h *Handler) CreateProjectShare(c *gin.Context) {
	slug := c.Param("slug")
	by := currentUserID(c)
	// Validate project belongs to team
	var p models.Project
	if err := h.DB.Select("slug").First(&p, "slug = ? AND team_id = ?", slug, c.GetString("team.id")).Error; err != nil {
		respondError(c, http.StatusNotFound, "project not found")
		return
	}
	sl, err := sharelinks.Create(c, h.DB, c.GetString("team.id"), "project", slug, &by)
	if err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}
	c.JSON(http.StatusCreated, sl)
}

// ListProjectShares godoc
//
//	@Summary	List share links for a project
//	@Tags		sharelinks
//	@Produce	json
//	@Param		slug	path		string	true	"Project slug"
//	@Success	200		{array}		ShareLink
//	@Failure	500		{object}	ErrorEnvelope
//	@Router		/projects/{slug}/sharelinks [get]
func (h *Handler) ListProjectShares(c *gin.Context) {
	slug := c.Param("slug")
	// Validate project belongs to team
	var p models.Project
	if err := h.DB.Select("slug").First(&p, "slug = ? AND team_id = ?", slug, c.GetString("team.id")).Error; err != nil {
		respondError(c, http.StatusNotFound, "project not found")
		return
	}
	items, err := sharelinks.List(c, h.DB, c.GetString("team.id"), "project", slug)
	if err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}
	c.JSON(http.StatusOK, items)
}

// RevokeShare godoc
//
//	@Summary	Revoke a share link
//	@Tags		sharelinks
//	@Param		id	path		string	true	"Share link ID"
//	@Success	204	{string}	string	"No Content"
//	@Failure	500	{object}	ErrorEnvelope
//	@Router		/sharelinks/{id} [delete]
func (h *Handler) RevokeShare(c *gin.Context) {
	id := c.Param("id")
	if err := sharelinks.Revoke(c, h.DB, id); err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}
	c.Status(http.StatusNoContent)
}

// ShareGetVideo godoc
//
//	@Summary	Resolve a video share link (public)
//	@Tags		public
//	@Produce	json
//	@Param		id	path		string	true	"Share link ID"
//	@Success	200	{object}	VideoDetail
//	@Failure	404	{object}	ErrorEnvelope
//	@Router		/share/{id}/video [get]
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
	uploaderID := ""
	var uploaderName string
	var uploaderAvatar *string
	if v.UploadedByID != nil && *v.UploadedByID != "" {
		uploaderID = *v.UploadedByID
		var member models.TeamMember
		if err := h.DB.Where("team_id = ? AND user_id = ?", sl.TeamID, uploaderID).First(&member).Error; err == nil {
			if strings.TrimSpace(member.Name) != "" {
				uploaderName = member.Name
			}
		}
		var user models.User
		if err := h.DB.First(&user, "id = ?", uploaderID).Error; err == nil {
			if strings.TrimSpace(user.Name) != "" {
				uploaderName = user.Name
			}
			uploaderAvatar = user.AvatarURL
		}
	}
	c.JSON(http.StatusOK, gin.H{
		"id": v.ID, "title": v.Title, "description": v.Description,
		"projectSlug": v.ProjectSlug, "state": string(v.State),
		"createdAt": v.CreatedAt, "updatedAt": v.UpdatedAt,
		"thumbnailUrl":     "/api/v1/share/" + id + "/video/thumbnail",
		"sources":          gin.H{"streamUrl": "/api/v1/share/" + id + "/video/stream", "downloadUrl": "/api/v1/share/" + id + "/video/download"},
		"uploadedById":     uploaderID,
		"uploadedBy":       uploaderName,
		"uploadedByAvatar": uploaderAvatar,
	})
}

// ShareProjectVideos godoc
//
//	@Summary	Resolve a project share link and list videos (public)
//	@Tags		public
//	@Produce	json
//	@Param		id	path		string	true	"Share link ID"
//	@Success	200	{array}		PublicVideoSummary
//	@Failure	404	{object}	ErrorEnvelope
//	@Router		/share/{id}/videos [get]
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
		uploaderID := ""
		var uploaderName string
		var uploaderAvatar *string
		if v.UploadedByID != nil && *v.UploadedByID != "" {
			uploaderID = *v.UploadedByID
			var member models.TeamMember
			if err := h.DB.Where("team_id = ? AND user_id = ?", sl.TeamID, uploaderID).First(&member).Error; err == nil {
				if strings.TrimSpace(member.Name) != "" {
					uploaderName = member.Name
				}
			}
			var user models.User
			if err := h.DB.First(&user, "id = ?", uploaderID).Error; err == nil {
				if strings.TrimSpace(user.Name) != "" {
					uploaderName = user.Name
				}
				uploaderAvatar = user.AvatarURL
			}
		}
		out = append(out, gin.H{
			"id":               v.ID,
			"title":            v.Title,
			"projectSlug":      v.ProjectSlug,
			"projectName":      proj.Name,
			"state":            string(v.State),
			"createdAt":        v.CreatedAt,
			"thumbnailUrl":     "/api/v1/share/" + id + "/videos/" + v.ID + "/thumbnail",
			"views":            v.Views,
			"comments":         v.CommentsN,
			"shares":           v.Shares,
			"sources":          gin.H{"streamUrl": "/api/v1/share/" + id + "/videos/" + v.ID + "/stream", "downloadUrl": "/api/v1/share/" + id + "/videos/" + v.ID + "/download"},
			"uploadedById":     uploaderID,
			"uploadedBy":       uploaderName,
			"uploadedByAvatar": uploaderAvatar,
		})
	}
	c.JSON(http.StatusOK, out)
}

// ShareVideoThumbnail godoc
//
//	@Summary	Get video thumbnail via share link (public)
//	@Tags		public
//	@Produce	octet-stream
//	@Param		id	path		string	true	"Share link ID"
//	@Success	200	{string}	binary	"Image bytes"
//	@Failure	404	{object}	ErrorEnvelope
//	@Router		/share/{id}/video/thumbnail [get]
func (h *Handler) ShareVideoThumbnail(c *gin.Context) {
	id := c.Param("id")
	sl, err := sharelinks.Resolve(c, h.DB, id)
	if err != nil || sl.ResourceType != "video" {
		respondError(c, http.StatusNotFound, "not found")
		return
	}
	// Reuse Thumbnail logic with resolved video id
	vid := sl.ResourceID
	key := path.Join("thumbnails", vid+".jpg")
	if b, ok := h.ThumbCache.Get(key); ok {
		c.Header("Cache-Control", h.ThumbMaxAge)
		c.Data(http.StatusOK, "image/jpeg", b)
		return
	}
	rc, _, _, err := h.Store.Get(c.Request.Context(), key)
	if err != nil {
		// fallback placeholder
		h.ThumbCache.Set(key, defaultThumbBytes)
		c.Header("Cache-Control", h.ThumbMaxAge)
		c.Data(http.StatusOK, defaultThumbContentType, defaultThumbBytes)
		return
	}
	defer rc.Close()
	buf, _ := io.ReadAll(rc)
	h.ThumbCache.Set(key, buf)
	c.Header("Cache-Control", h.ThumbMaxAge)
	c.Data(http.StatusOK, "image/jpeg", buf)
}

// ShareVideoStream godoc
//
//	@Summary	Stream video via share link
//	@Tags		public
//	@Produce	octet-stream
//	@Param		id	path	string	true	"Share link ID"
//	@Success	200	{string}	binary	"Video bytes"
//	@Success	206	{string}	binary	"Video bytes (partial)"
//	@Failure	404	{object} ErrorEnvelope
//	@Failure	416	{object} ErrorEnvelope
//	@Router		/share/{id}/video/stream [get]
//	@Router		/share/{id}/video/stream [head]
func (h *Handler) ShareVideoStream(c *gin.Context) {
	id := c.Param("id")
	sl, err := sharelinks.Resolve(c, h.DB, id)
	if err != nil || sl.ResourceType != "video" {
		respondError(c, http.StatusNotFound, "not found")
		return
	}
	var v models.Video
	if err := h.DB.First(&v, "id = ? AND team_id = ?", sl.ResourceID, sl.TeamID).Error; err != nil {
		respondError(c, http.StatusNotFound, "not found")
		return
	}
	filename := v.ID + ".mp4"
	if t := strings.TrimSpace(v.Title); t != "" {
		if base := slugify(t); base != "" {
			filename = base + ".mp4"
		}
	}
	key := fmt.Sprintf("videos/%s/%s", sl.TeamID, v.ID)
	h.streamStoredVideo(c, key, filename)
}

// ShareVideoDownload godoc
//
//	@Summary	Download video via share link
//	@Tags		public
//	@Produce	octet-stream
//	@Param		id	path	string	true	"Share link ID"
//	@Success	200	{string}	binary	"Video bytes"
//	@Failure	404	{object} ErrorEnvelope
//	@Router		/share/{id}/video/download [get]
func (h *Handler) ShareVideoDownload(c *gin.Context) {
	id := c.Param("id")
	sl, err := sharelinks.Resolve(c, h.DB, id)
	if err != nil || sl.ResourceType != "video" {
		respondError(c, http.StatusNotFound, "not found")
		return
	}
	var v models.Video
	if err := h.DB.First(&v, "id = ? AND team_id = ?", sl.ResourceID, sl.TeamID).Error; err != nil {
		respondError(c, http.StatusNotFound, "not found")
		return
	}
	filename := v.ID + ".mp4"
	if t := strings.TrimSpace(v.Title); t != "" {
		if base := slugify(t); base != "" {
			filename = base + ".mp4"
		}
	}
	key := fmt.Sprintf("videos/%s/%s", sl.TeamID, v.ID)
	h.sendStoredDownload(c, key, filename, "video/mp4")
}

// ShareProjectVideoThumbnail godoc
//
//	@Summary	Get video thumbnail via project share link (public)
//	@Tags		public
//	@Produce	octet-stream
//	@Param		id		path		string	true	"Project share link ID"
//	@Param		videoId	path		string	true	"Video ID"
//	@Success	200		{string}	binary	"Image bytes"
//	@Failure	404		{object}	ErrorEnvelope
//	@Router		/share/{id}/videos/{videoId}/thumbnail [get]
func (h *Handler) ShareProjectVideoThumbnail(c *gin.Context) {
	id := c.Param("id")
	videoID := c.Param("videoId")
	sl, err := sharelinks.Resolve(c, h.DB, id)
	if err != nil || sl.ResourceType != "project" {
		respondError(c, http.StatusNotFound, "not found")
		return
	}
	// Ensure video belongs to the project
	var v models.Video
	if err := h.DB.Select("id").First(&v, "id = ? AND project_slug = ?", videoID, sl.ResourceID).Error; err != nil {
		respondError(c, http.StatusNotFound, "not found")
		return
	}
	key := path.Join("thumbnails", v.ID+".jpg")
	if b, ok := h.ThumbCache.Get(key); ok {
		c.Header("Cache-Control", h.ThumbMaxAge)
		c.Data(http.StatusOK, "image/jpeg", b)
		return
	}
	rc, _, _, err := h.Store.Get(c.Request.Context(), key)
	if err != nil {
		// fallback placeholder
		h.ThumbCache.Set(key, defaultThumbBytes)
		c.Header("Cache-Control", h.ThumbMaxAge)
		c.Data(http.StatusOK, defaultThumbContentType, defaultThumbBytes)
		return
	}
	defer rc.Close()
	buf, _ := io.ReadAll(rc)
	h.ThumbCache.Set(key, buf)
	c.Header("Cache-Control", h.ThumbMaxAge)
	c.Data(http.StatusOK, "image/jpeg", buf)
}

// ShareProjectVideoStream godoc
//
//	@Summary	Stream video via project share link
//	@Tags		public
//	@Produce	octet-stream
//	@Param		id	path	string	true	"Project share link ID"
//	@Param		videoId	path	string	true	"Video ID"
//	@Success	200		{string}	binary	"Video bytes"
//	@Success	206		{string}	binary	"Video bytes (partial)"
//	@Failure	404		{object} ErrorEnvelope
//	@Failure	416		{object} ErrorEnvelope
//	@Router		/share/{id}/videos/{videoId}/stream [get]
//	@Router		/share/{id}/videos/{videoId}/stream [head]
func (h *Handler) ShareProjectVideoStream(c *gin.Context) {
	id := c.Param("id")
	videoID := c.Param("videoId")
	sl, err := sharelinks.Resolve(c, h.DB, id)
	if err != nil || sl.ResourceType != "project" {
		respondError(c, http.StatusNotFound, "not found")
		return
	}
	// Ensure video belongs to the project
	var v models.Video
	if err := h.DB.First(&v, "id = ? AND project_slug = ? AND team_id = ?", videoID, sl.ResourceID, sl.TeamID).Error; err != nil {
		respondError(c, http.StatusNotFound, "not found")
		return
	}
	filename := v.ID + ".mp4"
	if t := strings.TrimSpace(v.Title); t != "" {
		if base := slugify(t); base != "" {
			filename = base + ".mp4"
		}
	}
	key := fmt.Sprintf("videos/%s/%s", sl.TeamID, v.ID)
	h.streamStoredVideo(c, key, filename)
}

// ShareProjectVideoDownload godoc
//
//	@Summary	Download video via project share link
//	@Tags		public
//	@Produce	octet-stream
//	@Param		id	path	string	true	"Project share link ID"
//	@Param		videoId	path	string	true	"Video ID"
//	@Success	200		{string}	binary	"Video bytes"
//	@Failure	404		{object} ErrorEnvelope
//	@Router		/share/{id}/videos/{videoId}/download [get]
func (h *Handler) ShareProjectVideoDownload(c *gin.Context) {
	id := c.Param("id")
	videoID := c.Param("videoId")
	sl, err := sharelinks.Resolve(c, h.DB, id)
	if err != nil || sl.ResourceType != "project" {
		respondError(c, http.StatusNotFound, "not found")
		return
	}
	// Ensure video belongs to the project
	var v models.Video
	if err := h.DB.First(&v, "id = ? AND project_slug = ? AND team_id = ?", videoID, sl.ResourceID, sl.TeamID).Error; err != nil {
		respondError(c, http.StatusNotFound, "not found")
		return
	}
	filename := v.ID + ".mp4"
	if t := strings.TrimSpace(v.Title); t != "" {
		if base := slugify(t); base != "" {
			filename = base + ".mp4"
		}
	}
	key := fmt.Sprintf("videos/%s/%s", sl.TeamID, v.ID)
	h.sendStoredDownload(c, key, filename, "video/mp4")
}
