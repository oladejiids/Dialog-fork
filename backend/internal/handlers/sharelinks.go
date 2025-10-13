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
	"gorm.io/gorm"
)

// CreateVideoShare godoc
//
//	@Summary	Create share link for a video (owner or video uploader)
//	@Tags		sharelinks
//	@Accept		json
//	@Produce	json
//	@Param		id	path		string	true	"Video ID"
//	@Success	201	{object}	ShareLink
//	@Failure	403	{object}	ErrorEnvelope
//	@Failure	404	{object}	ErrorEnvelope
//	@Failure	500	{object}	ErrorEnvelope
//	@Router		/videos/{id}/sharelinks [post]
func (h *Handler) CreateVideoShare(c *gin.Context) {
	id := c.Param("id")
	by := currentUserID(c)
	teamID := c.GetString("team.id")
	userID := c.GetString("user.subject")

	if userID == "" {
		respondError(c, http.StatusUnauthorized, "missing user")
		return
	}

	// Validate video belongs to team
	var video models.Video
	if err := h.DB.First(&video, "id = ? AND team_id = ?", id, teamID).Error; err != nil {
		if err == gorm.ErrRecordNotFound {
			respondError(c, http.StatusNotFound, "video not found")
		} else {
			respondError(c, http.StatusInternalServerError, "db error")
		}
		return
	}

	// Check if user is the uploader or a project owner
	isUploader := video.UploadedByID != nil && *video.UploadedByID == userID

	var isOwner bool
	if !isUploader {
		// Check if user is project owner
		var member models.ProjectMember
		if err := h.DB.Select("role").First(&member, "project_slug = ? AND user_id = ?", video.ProjectSlug, userID).Error; err == nil {
			isOwner = strings.EqualFold(member.Role, "owner")
		}
	}

	if !isUploader && !isOwner {
		respondError(c, http.StatusForbidden, "only video uploader or project owner can create share links")
		return
	}

	sl, err := sharelinks.Create(c, h.DB, video.TeamID, "video", id, &by)
	if err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}

	// Increment share count for the video
	if err := h.DB.Model(&models.Video{}).Where("id = ?", id).UpdateColumn("shares", gorm.Expr("shares + 1")).Error; err != nil {
		// Log error but don't fail the request since share link was created
		c.Error(err)
	}

	c.JSON(http.StatusCreated, sl)
}

// ListVideoShares godoc
//
//	@Summary	List share links for a video (uploader or project owner)
//	@Tags		sharelinks
//	@Produce	json
//	@Param		id	path		string	true	"Video ID"
//	@Success	200	{array}		ShareLink
//	@Failure	403	{object}	ErrorEnvelope
//	@Failure	404	{object}	ErrorEnvelope
//	@Failure	500	{object}	ErrorEnvelope
//	@Router		/videos/{id}/sharelinks [get]
func (h *Handler) ListVideoShares(c *gin.Context) {
	id := c.Param("id")
	teamID := c.GetString("team.id")
	userID := c.GetString("user.subject")

	if userID == "" {
		respondError(c, http.StatusUnauthorized, "missing user")
		return
	}

	// Validate video belongs to team
	var video models.Video
	if err := h.DB.First(&video, "id = ? AND team_id = ?", id, teamID).Error; err != nil {
		if err == gorm.ErrRecordNotFound {
			respondError(c, http.StatusNotFound, "video not found")
		} else {
			respondError(c, http.StatusInternalServerError, "db error")
		}
		return
	}

	// Check if user is the uploader or a project owner
	isUploader := video.UploadedByID != nil && *video.UploadedByID == userID

	var isOwner bool
	if !isUploader {
		// Check if user is project owner
		var member models.ProjectMember
		if err := h.DB.Select("role").First(&member, "project_slug = ? AND user_id = ?", video.ProjectSlug, userID).Error; err == nil {
			isOwner = strings.EqualFold(member.Role, "owner")
		}
	}

	if !isUploader && !isOwner {
		respondError(c, http.StatusForbidden, "only video uploader or project owner can list share links")
		return
	}

	items, err := sharelinks.List(c, h.DB, video.TeamID, "video", id)
	if err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}
	c.JSON(http.StatusOK, items)
}

// CreateProjectShare godoc
//
//	@Summary	Create share link for a project (owner only)
//	@Tags		sharelinks
//	@Accept		json
//	@Produce	json
//	@Param		slug	path		string	true	"Project slug"
//	@Success	201		{object}	ShareLink
//	@Failure	403		{object}	ErrorEnvelope
//	@Failure	404		{object}	ErrorEnvelope
//	@Failure	500		{object}	ErrorEnvelope
//	@Router		/projects/{slug}/sharelinks [post]
func (h *Handler) CreateProjectShare(c *gin.Context) {
	slug := c.Param("slug")
	by := currentUserID(c)

	// Validate project belongs to team and user is owner
	project, ok := h.ensureProjectPermission(c, slug, true)
	if !ok {
		return
	}

	sl, err := sharelinks.Create(c, h.DB, project.TeamID, "project", slug, &by)
	if err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}
	c.JSON(http.StatusCreated, sl)
}

// ListProjectShares godoc
//
//	@Summary	List share links for a project (owner only)
//	@Tags		sharelinks
//	@Produce	json
//	@Param		slug	path		string	true	"Project slug"
//	@Success	200		{array}		ShareLink
//	@Failure	403		{object}	ErrorEnvelope
//	@Failure	404		{object}	ErrorEnvelope
//	@Failure	500		{object}	ErrorEnvelope
//	@Router		/projects/{slug}/sharelinks [get]
func (h *Handler) ListProjectShares(c *gin.Context) {
	slug := c.Param("slug")

	// Validate project belongs to team and user is owner
	project, ok := h.ensureProjectPermission(c, slug, true)
	if !ok {
		return
	}

	items, err := sharelinks.List(c, h.DB, project.TeamID, "project", slug)
	if err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}
	c.JSON(http.StatusOK, items)
}

// RevokeShare godoc
//
//	@Summary	Revoke a share link (uploader or project owner, team-scoped)
//	@Tags		sharelinks
//	@Param		id	path		string	true	"Share link ID"
//	@Success	204	{string}	string	"No Content"
//	@Failure	403	{object}	ErrorEnvelope
//	@Failure	404	{object}	ErrorEnvelope
//	@Failure	500	{object}	ErrorEnvelope
//	@Router		/sharelinks/{id} [delete]
func (h *Handler) RevokeShare(c *gin.Context) {
	id := c.Param("id")
	teamID := c.GetString("team.id")
	userID := c.GetString("user.subject")

	if userID == "" {
		respondError(c, http.StatusUnauthorized, "missing user")
		return
	}

	// Get the share link to validate team ownership and check resource permissions
	var sl models.ShareLink
	if err := h.DB.First(&sl, "id = ? AND team_id = ?", id, teamID).Error; err != nil {
		if err == gorm.ErrRecordNotFound {
			respondError(c, http.StatusNotFound, "share link not found")
		} else {
			respondError(c, http.StatusInternalServerError, "db error")
		}
		return
	}

	// Ensure user has permission to revoke
	var canRevoke bool
	if sl.ResourceType == "project" {
		// Only project owners can revoke project share links
		var member models.ProjectMember
		if err := h.DB.Select("role").First(&member, "project_slug = ? AND user_id = ?", sl.ResourceID, userID).Error; err == nil {
			canRevoke = strings.EqualFold(member.Role, "owner")
		}
	} else if sl.ResourceType == "video" {
		// Video uploader or project owner can revoke video share links
		var video models.Video
		if err := h.DB.First(&video, "id = ? AND team_id = ?", sl.ResourceID, teamID).Error; err == nil {
			isUploader := video.UploadedByID != nil && *video.UploadedByID == userID

			var isOwner bool
			if !isUploader {
				var member models.ProjectMember
				if err := h.DB.Select("role").First(&member, "project_slug = ? AND user_id = ?", video.ProjectSlug, userID).Error; err == nil {
					isOwner = strings.EqualFold(member.Role, "owner")
				}
			}

			canRevoke = isUploader || isOwner
		}
	}

	if !canRevoke {
		respondError(c, http.StatusForbidden, "insufficient permissions to revoke this share link")
		return
	}

	if err := sharelinks.RevokeByID(c, h.DB, id, teamID); err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}

	// Decrement share count for videos when revoking
	if sl.ResourceType == "video" {
		if err := h.DB.Model(&models.Video{}).Where("id = ? AND shares > 0", sl.ResourceID).UpdateColumn("shares", gorm.Expr("shares - 1")).Error; err != nil {
			// Log error but don't fail the request since share link was revoked
			c.Error(err)
		}
	}

	c.Status(http.StatusNoContent)
}

// ShareGetInfo godoc
//
//	@Summary	Get share link metadata (public)
//	@Tags		public
//	@Produce	json
//	@Param		id	path		string	true	"Share link ID"
//	@Success	200	{object}	ShareLink
//	@Failure	404	{object}	ErrorEnvelope
//	@Failure	410	{object}	ErrorEnvelope
//	@Router		/share/{id}/info [get]
func (h *Handler) ShareGetInfo(c *gin.Context) {
	id := c.Param("id")
	sl, err := sharelinks.Resolve(c, h.DB, id)
	if err != nil {
		if err == gorm.ErrRecordNotFound {
			respondError(c, http.StatusGone, "share link expired or revoked")
		} else {
			respondError(c, http.StatusNotFound, "not found")
		}
		return
	}

	// Build response with additional metadata
	response := map[string]interface{}{
		"id":           sl.ID,
		"resourceType": sl.ResourceType,
		"resourceId":   sl.ResourceID,
		"teamId":       sl.TeamID,
		"createdBy":    sl.CreatedBy,
		"createdAt":    sl.CreatedAt,
		"revokedAt":    sl.RevokedAt,
		"viewCount":    sl.ViewCount,
		"lastViewedAt": sl.LastViewedAt,
	}

	// If it's a video, fetch the project slug
	if sl.ResourceType == "video" {
		var video models.Video
		if err := h.DB.Where("id = ?", sl.ResourceID).First(&video).Error; err == nil {
			response["projectSlug"] = video.ProjectSlug
		}
	}

	c.JSON(http.StatusOK, response)
}

// ShareGetVideo godoc
//
//	@Summary	Resolve a video share link (public)
//	@Tags		public
//	@Produce	json
//	@Param		id	path		string	true	"Share link ID"
//	@Success	200	{object}	VideoDetail
//	@Failure	404	{object}	ErrorEnvelope
//	@Failure	410	{object}	ErrorEnvelope
//	@Router		/share/{id}/video [get]
func (h *Handler) ShareGetVideo(c *gin.Context) {
	id := c.Param("id")
	sl, err := sharelinks.Resolve(c, h.DB, id)
	if err != nil || sl.ResourceType != "video" {
		if err == gorm.ErrRecordNotFound {
			respondError(c, http.StatusGone, "share link expired or revoked")
		} else {
			respondError(c, http.StatusNotFound, "not found")
		}
		return
	}

	// Track analytics
	if err := sharelinks.IncrementViewCount(c, h.DB, id); err != nil {
		// Log but don't fail the request
		c.Error(err)
	}

	var v models.Video
	if err := h.DB.First(&v, "id = ?", sl.ResourceID).Error; err != nil {
		respondError(c, http.StatusNotFound, "not found")
		return
	}

	// Fetch team info
	var team models.Team
	teamName := ""
	if err := h.DB.First(&team, "id = ?", sl.TeamID).Error; err == nil {
		teamName = team.Name
	}

	// Fetch project info
	var project models.Project
	projectName := ""
	if err := h.DB.Where("slug = ? AND team_id = ?", v.ProjectSlug, sl.TeamID).First(&project).Error; err == nil {
		projectName = project.Name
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
		"thumbnailUrl": h.apiURL("/share/" + id + "/video/thumbnail"),
		"sources": gin.H{
			"streamUrl":   h.apiURL("/share/" + id + "/video/stream"),
			"downloadUrl": h.apiURL("/share/" + id + "/video/download"),
		},
		"uploadedById":     uploaderID,
		"uploadedBy":       uploaderName,
		"uploadedByAvatar": uploaderAvatar,
		"teamName":         teamName,
		"projectName":      projectName,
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
//	@Failure	410	{object}	ErrorEnvelope
//	@Router		/share/{id}/videos [get]
func (h *Handler) ShareProjectVideos(c *gin.Context) {
	id := c.Param("id")
	sl, err := sharelinks.Resolve(c, h.DB, id)
	if err != nil || sl.ResourceType != "project" {
		if err == gorm.ErrRecordNotFound {
			respondError(c, http.StatusGone, "share link expired or revoked")
		} else {
			respondError(c, http.StatusNotFound, "not found")
		}
		return
	}

	// Track analytics
	if err := sharelinks.IncrementViewCount(c, h.DB, id); err != nil {
		// Log but don't fail the request
		c.Error(err)
	}

	var items []models.Video
	if err := h.DB.Where("project_slug = ?", sl.ResourceID).Order("created_at DESC").Find(&items).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}

	// Fetch team info
	var team models.Team
	teamName := ""
	if err := h.DB.First(&team, "id = ?", sl.TeamID).Error; err == nil {
		teamName = team.Name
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
			"id":           v.ID,
			"title":        v.Title,
			"projectSlug":  v.ProjectSlug,
			"projectName":  proj.Name,
			"teamName":     teamName,
			"state":        string(v.State),
			"createdAt":    v.CreatedAt,
			"thumbnailUrl": h.apiURL("/share/" + id + "/videos/" + v.ID + "/thumbnail"),
			"views":        v.Views,
			"comments":     v.CommentsN,
			"shares":       v.Shares,
			"sources": gin.H{
				"streamUrl":   h.apiURL("/share/" + id + "/videos/" + v.ID + "/stream"),
				"downloadUrl": h.apiURL("/share/" + id + "/videos/" + v.ID + "/download"),
			},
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
