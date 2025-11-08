package handlers

import (
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"path"
	"strings"
	"time"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/IDS-Company/Ascents-Dialog/backend/internal/sharelinks"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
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

	// Log share link creation
	slog.Info("share link created",
		"event", "sharelink.created",
		"user_id", userID,
		"team_id", video.TeamID,
		"sharelink_id", sl.ID,
		"resource_type", "video",
		"resource_id", id,
	)

	// Increment share count for the video
	if err := h.DB.Model(&models.Video{}).Where("id = ?", id).UpdateColumn("shares", gorm.Expr("shares + 1")).Error; err != nil {
		// Log error but don't fail the request since share link was created
		c.Error(err)
	}

	c.JSON(http.StatusCreated, sl)
}

// ListVideoShares godoc
//
//	@Summary	List all share links for a video (uploader or project owner)
//	@Description	Returns all share links for the video, created by any team member. Share links are global per resource.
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

	// Returns all share links for this video (global, not user-specific)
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

	// Log share link creation
	userID := c.GetString("user.subject")
	slog.Info("share link created",
		"event", "sharelink.created",
		"user_id", userID,
		"team_id", project.TeamID,
		"sharelink_id", sl.ID,
		"resource_type", "project",
		"resource_id", slug,
	)

	c.JSON(http.StatusCreated, sl)
}

// ListProjectShares godoc
//
//	@Summary	List all share links for a project (owner only)
//	@Description	Returns all share links for the project, created by any team member. Share links are global per resource.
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

	// Returns all share links for this project (global, not user-specific)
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

	// Log share link revocation
	slog.Info("share link revoked",
		"event", "sharelink.revoked",
		"user_id", userID,
		"team_id", teamID,
		"sharelink_id", sl.ID,
		"resource_type", sl.ResourceType,
	)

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

	// Log share link access
	ipAddress := c.ClientIP()
	slog.Info("share link accessed",
		"event", "sharelink.accessed",
		"sharelink_id", sl.ID,
		"resource_type", "video",
		"resource_id", sl.ResourceID,
		"ip_address", ipAddress,
	)

	var v models.Video
	if err := h.DB.First(&v, "id = ?", sl.ResourceID).Error; err != nil {
		respondError(c, http.StatusNotFound, "not found")
		return
	}

	// Fetch project info
	var project models.Project
	projectName := ""
	if err := h.DB.Where("slug = ? AND team_id = ?", v.ProjectSlug, sl.TeamID).First(&project).Error; err == nil {
		projectName = project.Name
	}

	// Fetch team info
	var team models.Team
	teamName := ""
	if err := h.DB.Select("id", "name").First(&team, "id = ?", sl.TeamID).Error; err == nil {
		teamName = team.Name
	}

	// Fetch uploader info
	var uploader models.User
	uploaderName := ""
	var avatarURL *string
	if v.UploadedByID != nil {
		if err := h.DB.Select("id", "name", "email").First(&uploader, "id = ?", *v.UploadedByID).Error; err == nil {
			uploaderName = uploader.Name
			avatarURL = gravatarURL(uploader.Email)
		}
	}

	response := SharedVideoDetailResponse{
		ID:              v.ID,
		Title:           v.Title,
		Description:     v.Description,
		Summary:         v.Summary,
		SummaryProvider: v.SummaryProvider,
		ProjectSlug:     v.ProjectSlug,
		ProjectName:     projectName,
		TeamName:        teamName,
		UploaderName:    uploaderName,
		UploaderAvatar:  avatarURL,
		State:           string(v.State),
		CreatedAt:       v.CreatedAt.Format(time.RFC3339),
		Duration:        nil, // Duration not stored yet
		Views:           v.Views,
		Comments:        v.CommentsN,
		Shares:          v.Shares,
	}
	response.Metrics.Views = v.Views
	response.Sources.ThumbnailURL = h.apiURL("/share/" + id + "/video/thumbnail")
	response.Sources.StreamURL = h.apiURL("/share/" + id + "/video/stream")
	response.Sources.DownloadURL = h.apiURL("/share/" + id + "/video/download")
	if v.SummaryGeneratedAt != nil {
		formatted := v.SummaryGeneratedAt.UTC().Format(time.RFC3339)
		response.SummaryGeneratedAt = &formatted
	}

	c.JSON(http.StatusOK, response)
}

// ShareGetTranscript godoc
//
//	@Summary	Resolve a video transcript via share link (public)
//	@Tags		public
//	@Produce	json
//	@Param		id	path	string	true	"Share link ID"
//	@Success	200	{object}	TranscriptResponse
//	@Failure	404	{object}	ErrorEnvelope
//	@Failure	410	{object}	ErrorEnvelope
//	@Router		/share/{id}/video/transcript [get]
func (h *Handler) ShareGetTranscript(c *gin.Context) {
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

	var tracks []models.CaptionTrack
	if err := h.DB.Where("video_id = ?", sl.ResourceID).Find(&tracks).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}

	if len(tracks) == 0 {
		c.JSON(http.StatusOK, TranscriptResponse{Text: "", Segments: []TranscriptSegment{}})
		return
	}

	var selected *models.CaptionTrack
	for i := range tracks {
		if tracks[i].FileUUID != nil {
			selected = &tracks[i]
			break
		}
	}

	if selected == nil {
		c.JSON(http.StatusOK, TranscriptResponse{Text: "", Segments: []TranscriptSegment{}})
		return
	}

	key := path.Join("captions", sl.TeamID, sl.ResourceID+".vtt")
	rc, _, _, err := h.Store.Get(c.Request.Context(), key)
	if err != nil {
		c.JSON(http.StatusOK, TranscriptResponse{Text: "", Segments: []TranscriptSegment{}})
		return
	}
	defer rc.Close()

	text, segments, err := parseVTTToTranscript(rc)
	if err != nil {
		respondError(c, http.StatusInternalServerError, "failed to parse caption file")
		return
	}

	c.JSON(http.StatusOK, TranscriptResponse{
		Text:     text,
		Segments: segments,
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

	// Lookup project and team names
	var proj models.Project
	_ = h.DB.Select("slug", "name").First(&proj, "slug = ?", sl.ResourceID).Error

	var team models.Team
	teamName := ""
	if err := h.DB.Select("id", "name").First(&team, "id = ?", sl.TeamID).Error; err == nil {
		teamName = team.Name
	}

	type SharedVideoItem struct {
		ID            string  `json:"id"`
		Title         string  `json:"title"`
		ProjectSlug   string  `json:"projectSlug"`
		ProjectName   string  `json:"projectName"`
		TeamName      string  `json:"teamName"`
		UploaderID    *string `json:"uploaderId,omitempty"`
		UploaderName  string  `json:"uploaderName"`
		UploaderEmail string  `json:"uploaderEmail"`
		AvatarURL     *string `json:"avatarUrl,omitempty"`
		State         string  `json:"state"`
		CreatedAt     string  `json:"createdAt"`
		Duration      *string `json:"duration,omitempty"`
		Views         int64   `json:"views"`
		Comments      int64   `json:"comments"`
		Shares        int64   `json:"shares"`
		Sources       struct {
			ThumbnailURL string `json:"thumbnailUrl"`
			StreamURL    string `json:"streamUrl"`
			DownloadURL  string `json:"downloadUrl"`
		} `json:"sources"`
	}

	out := make([]SharedVideoItem, 0, len(items))
	for _, v := range items {
		// Fetch uploader info
		var uploader models.User
		uploaderName := "Unknown"
		uploaderEmail := ""
		var avatarURL *string
		if v.UploadedByID != nil {
			if err := h.DB.Select("id", "name", "email").First(&uploader, "id = ?", *v.UploadedByID).Error; err == nil {
				uploaderName = uploader.Name
				uploaderEmail = uploader.Email
				avatarURL = gravatarURL(uploader.Email)
			}
		}

		item := SharedVideoItem{
			ID:            v.ID,
			Title:         v.Title,
			ProjectSlug:   v.ProjectSlug,
			ProjectName:   proj.Name,
			TeamName:      teamName,
			UploaderID:    v.UploadedByID,
			UploaderName:  uploaderName,
			UploaderEmail: uploaderEmail,
			AvatarURL:     avatarURL,
			State:         string(v.State),
			CreatedAt:     v.CreatedAt.Format(time.RFC3339),
			Duration:      nil,
			Views:         v.Views,
			Comments:      v.CommentsN,
			Shares:        v.Shares,
		}
		item.Sources.ThumbnailURL = h.apiURL("/share/" + id + "/videos/" + v.ID + "/thumbnail")
		item.Sources.StreamURL = h.apiURL("/share/" + id + "/videos/" + v.ID + "/stream")
		item.Sources.DownloadURL = h.apiURL("/share/" + id + "/videos/" + v.ID + "/download")
		out = append(out, item)
	}
	c.JSON(http.StatusOK, out)
}

// ShareProjectVideoDetail godoc
//
//	@Summary	Get detailed info for a specific video in a shared project (public)
//	@Tags		public
//	@Produce	json
//	@Param		id		path		string	true	"Share link ID"
//	@Param		videoId	path		string	true	"Video ID"
//	@Success	200		{object}	VideoDetail
//	@Failure	404		{object}	ErrorEnvelope
//	@Failure	410		{object}	ErrorEnvelope
//	@Router		/share/{id}/videos/{videoId} [get]
func (h *Handler) ShareProjectVideoDetail(c *gin.Context) {
	id := c.Param("id")
	videoID := c.Param("videoId")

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
		c.Error(err)
	}

	// Log access
	slog.Info("share link accessed",
		"event", "sharelink.accessed",
		"sharelink_id", sl.ID,
		"resource_type", "project",
		"resource_id", sl.ResourceID,
		"video_id", videoID,
		"ip_address", c.ClientIP(),
	)

	// Fetch the video and verify it belongs to the shared project
	var v models.Video
	if err := h.DB.Where("id = ? AND project_slug = ? AND team_id = ?", videoID, sl.ResourceID, sl.TeamID).First(&v).Error; err != nil {
		respondError(c, http.StatusNotFound, "video not found in this project")
		return
	}

	// Fetch project info
	var project models.Project
	projectName := ""
	if err := h.DB.Where("slug = ? AND team_id = ?", v.ProjectSlug, sl.TeamID).First(&project).Error; err == nil {
		projectName = project.Name
	}

	response := SharedVideoDetailResponse{
		ID:              v.ID,
		Title:           v.Title,
		Description:     v.Description,
		Summary:         v.Summary,
		SummaryProvider: v.SummaryProvider,
		ProjectSlug:     v.ProjectSlug,
		ProjectName:     projectName,
		State:           string(v.State),
		CreatedAt:       v.CreatedAt.Format(time.RFC3339),
		Duration:        nil,
		Views:           v.Views,
		Comments:        v.CommentsN,
		Shares:          v.Shares,
	}
	response.Metrics.Views = v.Views
	response.Sources.ThumbnailURL = h.apiURL("/share/" + id + "/videos/" + videoID + "/thumbnail")
	response.Sources.StreamURL = h.apiURL("/share/" + id + "/videos/" + videoID + "/stream")
	response.Sources.DownloadURL = h.apiURL("/share/" + id + "/videos/" + videoID + "/download")

	if v.SummaryGeneratedAt != nil {
		formatted := v.SummaryGeneratedAt.UTC().Format(time.RFC3339)
		response.SummaryGeneratedAt = &formatted
	}

	c.JSON(http.StatusOK, response)
}

// ShareProjectVideoTranscript godoc
//
//	@Summary	Get video transcript for a video in a shared project (public)
//	@Tags		public
//	@Produce	json
//	@Param		id		path		string	true	"Share link ID"
//	@Param		videoId	path		string	true	"Video ID"
//	@Success	200		{object}	TranscriptResponse
//	@Failure	404		{object}	ErrorEnvelope
//	@Failure	410		{object}	ErrorEnvelope
//	@Router		/share/{id}/videos/{videoId}/transcript [get]
func (h *Handler) ShareProjectVideoTranscript(c *gin.Context) {
	id := c.Param("id")
	videoID := c.Param("videoId")

	sl, err := sharelinks.Resolve(c, h.DB, id)
	if err != nil || sl.ResourceType != "project" {
		if err == gorm.ErrRecordNotFound {
			respondError(c, http.StatusGone, "share link expired or revoked")
		} else {
			respondError(c, http.StatusNotFound, "not found")
		}
		return
	}

	// Verify the video belongs to the shared project
	var v models.Video
	if err := h.DB.Where("id = ? AND project_slug = ? AND team_id = ?", videoID, sl.ResourceID, sl.TeamID).First(&v).Error; err != nil {
		respondError(c, http.StatusNotFound, "video not found in this project")
		return
	}

	var tracks []models.CaptionTrack
	if err := h.DB.Where("video_id = ?", videoID).Find(&tracks).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}

	if len(tracks) == 0 {
		c.JSON(http.StatusOK, TranscriptResponse{Text: "", Segments: []TranscriptSegment{}})
		return
	}

	var selected *models.CaptionTrack
	for i := range tracks {
		if tracks[i].FileUUID != nil {
			selected = &tracks[i]
			break
		}
	}

	if selected == nil {
		c.JSON(http.StatusOK, TranscriptResponse{Text: "", Segments: []TranscriptSegment{}})
		return
	}

	key := path.Join("captions", sl.TeamID, videoID+".vtt")
	rc, _, _, err := h.Store.Get(c.Request.Context(), key)
	if err != nil {
		c.JSON(http.StatusOK, TranscriptResponse{Text: "", Segments: []TranscriptSegment{}})
		return
	}
	defer rc.Close()

	text, segments, err := parseVTTToTranscript(rc)
	if err != nil {
		respondError(c, http.StatusInternalServerError, "failed to parse caption file")
		return
	}

	c.JSON(http.StatusOK, TranscriptResponse{
		Text:     text,
		Segments: segments,
	})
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

// ShareTrackWatchSegments godoc
//
//	@Summary	Track watch segments for anonymous viewers via share link (public)
//	@Tags		public
//	@Accept		json
//	@Produce	json
//	@Param		id		path		string						true	"Share link ID"
//	@Param		segments	body		[]TrackWatchSegmentRequest	true	"Watch segments"
//	@Success	204
//	@Failure	400	{object}	ErrorEnvelope
//	@Failure	404	{object}	ErrorEnvelope
//	@Failure	500	{object}	ErrorEnvelope
//	@Router		/share/{id}/watch-segments [post]
func (h *Handler) ShareTrackWatchSegments(c *gin.Context) {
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

	// Get video ID based on resource type
	var videoID string
	if sl.ResourceType == "video" {
		videoID = sl.ResourceID
	} else {
		respondError(c, http.StatusBadRequest, "share link is not for a video")
		return
	}

	var segments []TrackWatchSegmentRequest
	if err := c.ShouldBindJSON(&segments); err != nil {
		respondError(c, http.StatusBadRequest, "invalid segments: "+err.Error())
		return
	}

	if len(segments) == 0 {
		c.Status(http.StatusNoContent)
		return
	}

	// Get client IP for anonymous viewer identification
	ipAddress := c.ClientIP()
	anonymousViewerID := fmt.Sprintf("Anonymous (%s)", ipAddress)

	// Batch insert all segments
	watchSegments := make([]models.VideoWatchSegment, 0, len(segments))
	now := time.Now()

	for _, seg := range segments {
		duration := (seg.EndTime - seg.StartTime) / seg.PlaybackSpeed
		watchSegments = append(watchSegments, models.VideoWatchSegment{
			ID:                uuid.NewString(),
			VideoID:           videoID,
			UserID:            nil,
			AnonymousViewerID: &anonymousViewerID,
			ShareLinkID:       &sl.ID,
			SessionID:         seg.SessionID,
			StartTime:         seg.StartTime,
			EndTime:           seg.EndTime,
			PlaybackSpeed:     seg.PlaybackSpeed,
			Duration:          duration,
			CreatedAt:         now,
		})
	}

	if err := h.DB.Create(&watchSegments).Error; err != nil {
		slog.Error("failed to save anonymous watch segments", "video_id", videoID, "share_link_id", sl.ID, "error", err)
		respondError(c, http.StatusInternalServerError, "failed to record watch segments")
		return
	}

	slog.Info("anonymous watch segments recorded",
		"video_id", videoID,
		"share_link_id", sl.ID,
		"ip_address", ipAddress,
		"segment_count", len(segments),
	)

	c.Status(http.StatusNoContent)
}

// ShareTrackSession godoc
//
//	@Summary	Track session heartbeat for anonymous viewers via share link (public)
//	@Tags		public
//	@Accept		json
//	@Produce	json
//	@Param		id		path		string					true	"Share link ID"
//	@Param		session	body		TrackSessionRequest		true	"Session info"
//	@Success	204
//	@Failure	400	{object}	ErrorEnvelope
//	@Failure	404	{object}	ErrorEnvelope
//	@Failure	500	{object}	ErrorEnvelope
//	@Router		/share/{id}/watch-session [post]
func (h *Handler) ShareTrackSession(c *gin.Context) {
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

	// Get video ID based on resource type
	var videoID string
	if sl.ResourceType == "video" {
		videoID = sl.ResourceID
	} else {
		respondError(c, http.StatusBadRequest, "share link is not for a video")
		return
	}

	var req TrackSessionRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		respondError(c, http.StatusBadRequest, "invalid request: "+err.Error())
		return
	}

	// Get client IP for anonymous viewer identification
	ipAddress := c.ClientIP()
	anonymousViewerID := fmt.Sprintf("Anonymous (%s)", ipAddress)

	// Update the most recent segment with this session ID to refresh last watched time
	result := h.DB.Model(&models.VideoWatchSegment{}).
		Where("video_id = ? AND anonymous_viewer_id = ? AND session_id = ? AND share_link_id = ?", 
			videoID, anonymousViewerID, req.SessionID, sl.ID).
		Order("created_at DESC").
		Limit(1).
		Update("created_at", time.Now())

	if result.Error != nil {
		slog.Error("failed to update anonymous session timestamp", 
			"video_id", videoID, 
			"session_id", req.SessionID, 
			"share_link_id", sl.ID,
			"error", result.Error)
		respondError(c, http.StatusInternalServerError, "failed to update session")
		return
	}

	slog.Info("anonymous session timestamp updated",
		"video_id", videoID,
		"share_link_id", sl.ID,
		"ip_address", ipAddress,
		"session_id", req.SessionID,
	)

	c.Status(http.StatusNoContent)
}

