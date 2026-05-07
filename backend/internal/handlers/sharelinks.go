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
		if err := h.DB.Select("role").First(&member, "team_id = ? AND project_slug = ? AND user_id = ?", teamID, video.ProjectSlug, userID).Error; err == nil {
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
		if err := h.DB.Select("role").First(&member, "team_id = ? AND project_slug = ? AND user_id = ?", teamID, video.ProjectSlug, userID).Error; err == nil {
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

// RevokeShare godoc
//
//	@Summary	Revoke a video share link (uploader or project owner, team-scoped)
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

	// Only video share links are supported
	if sl.ResourceType != "video" {
		respondError(c, http.StatusBadRequest, "only video share links can be revoked")
		return
	}

	// Ensure user has permission to revoke
	// Video uploader or project owner can revoke video share links
	var video models.Video
	if err := h.DB.First(&video, "id = ? AND team_id = ?", sl.ResourceID, teamID).Error; err != nil {
		respondError(c, http.StatusNotFound, "video not found")
		return
	}

	isUploader := video.UploadedByID != nil && *video.UploadedByID == userID

	var isOwner bool
	if !isUploader {
		var member models.ProjectMember
		if err := h.DB.Select("role").First(&member, "team_id = ? AND project_slug = ? AND user_id = ?", teamID, video.ProjectSlug, userID).Error; err == nil {
			isOwner = strings.EqualFold(member.Role, "owner")
		}
	}

	if !isUploader && !isOwner {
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
		"resource_type", "video",
	)

	// Decrement share count for videos when revoking
	if err := h.DB.Model(&models.Video{}).Where("id = ? AND shares > 0", sl.ResourceID).UpdateColumn("shares", gorm.Expr("shares - 1")).Error; err != nil {
		// Log error but don't fail the request since share link was revoked
		c.Error(err)
	}

	c.Status(http.StatusNoContent)
}

// ShareGetInfo godoc
//
//	@Summary	Get video share link metadata (public)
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

	// Only video share links are supported
	if sl.ResourceType != "video" {
		respondError(c, http.StatusNotFound, "not found")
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

	// Fetch the project slug
	var video models.Video
	if err := h.DB.Where("id = ?", sl.ResourceID).First(&video).Error; err == nil {
		response["projectSlug"] = video.ProjectSlug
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

	if h.VideoWorker != nil {
		if queued := h.VideoWorker.QueueOnDemandTranscodeBackfill(v); queued {
			v.State = models.VideoStateTranscoding
		}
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
	if v.StreamManifests != nil {
		if v.StreamManifests.HLS != nil {
			url := h.apiURL("/share/" + id + "/video/stream/cmaf/master.m3u8")
			response.Sources.HLSManifestURL = &url
		}
		if v.StreamManifests.DASH != nil {
			url := h.apiURL("/share/" + id + "/video/stream/cmaf/stream.mpd")
			response.Sources.DASHManifestURL = &url
		}
	}
	if v.SummaryGeneratedAt != nil {
		formatted := v.SummaryGeneratedAt.UTC().Format(time.RFC3339)
		response.SummaryGeneratedAt = &formatted
	}

	c.JSON(http.StatusOK, response)
}

// ShareGetCaptions godoc
//
//	@Summary	List caption tracks for a shared video (public)
//	@Tags		public
//	@Produce	json
//	@Param		id	path	string	true	"Share link ID"
//	@Success	200	{array}		CaptionTrack
//	@Failure	404	{object}	ErrorEnvelope
//	@Failure	410	{object}	ErrorEnvelope
//	@Router		/share/{id}/video/captions [get]
func (h *Handler) ShareGetCaptions(c *gin.Context) {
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

	c.JSON(http.StatusOK, tracks)
}

// ShareGetCaptionFile godoc
//
//	@Summary	Get caption file content via share link (public)
//	@Tags		public
//	@Produce	text/vtt
//	@Param		id		path		string	true	"Share link ID"
//	@Param		trackId	path		string	true	"Track ID"
//	@Success	200		{string}	string	"VTT file content"
//	@Failure	404		{object}	ErrorEnvelope
//	@Failure	410		{object}	ErrorEnvelope
//	@Failure	500		{object}	ErrorEnvelope
//	@Router		/share/{id}/video/captions/{trackId}/file [get]
func (h *Handler) ShareGetCaptionFile(c *gin.Context) {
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

	// Get the caption track
	var track models.CaptionTrack
	if err := h.DB.First(&track, "id = ? AND video_id = ?", c.Param("trackId"), sl.ResourceID).Error; err != nil {
		respondError(c, http.StatusNotFound, "caption track not found")
		return
	}

	// Check if the track has a stored file
	if track.FileUUID == nil {
		respondError(c, http.StatusNotFound, "caption file not found")
		return
	}

	// Retrieve the file from storage
	// Files are stored as: captions/{teamID}/{videoID}.vtt
	key := fmt.Sprintf("captions/%s/%s.vtt", sl.TeamID, sl.ResourceID)
	rc, size, _, err := h.Store.Get(c.Request.Context(), key)
	if err != nil {
		respondError(c, http.StatusNotFound, "caption file not found in storage")
		return
	}
	defer rc.Close()

	// Serve the file
	c.Header("Content-Type", "text/vtt")
	c.Header("Content-Length", fmt.Sprintf("%d", size))
	c.Header("Cache-Control", "public, max-age=3600")

	if _, err := io.Copy(c.Writer, rc); err != nil {
		// Error already sent headers, can't respond with error
		return
	}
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

// ShareGetComments godoc
//
//	@Summary	Get video comments via share link (public, read-only)
//	@Tags		public
//	@Produce	json
//	@Param		id	path	string	true	"Share link ID"
//	@Success	200	{array}		CommentItem
//	@Failure	404	{object}	ErrorEnvelope
//	@Failure	410	{object}	ErrorEnvelope
//	@Router		/share/{id}/video/comments [get]
func (h *Handler) ShareGetComments(c *gin.Context) {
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

	var cs []models.Comment
	if err := h.DB.Preload("Author").Where("video_id = ?", sl.ResourceID).Order("created_at ASC").Find(&cs).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}

	out := make([]CommentItem, 0, len(cs))
	for _, cm := range cs {
		avatarURL := cm.Author.AvatarURL
		if avatarURL == nil || *avatarURL == "" {
			avatarURL = generateGravatarURL(cm.Author.Email)
		}
		out = append(out, CommentItem{
			ID:           cm.ID,
			Text:         cm.Text,
			LinkPreviews: cm.LinkPreviews,
			CreatedAt:    cm.CreatedAt.Format(time.RFC3339),
			TimestampSec: cm.TimestampSec,
			Author: CommentAuthor{
				ID:        cm.AuthorID,
				Name:      cm.Author.Name,
				AvatarURL: avatarURL,
			},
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
	// Keep parity with authenticated stream/download endpoints:
	// some recordings are stored as "<id>.mp4" (LiveKit egress) instead of "<id>".
	if _, err := h.Store.GetObjectSize(c.Request.Context(), key); err != nil {
		mp4Key := key + ".mp4"
		if _, err := h.Store.GetObjectSize(c.Request.Context(), mp4Key); err == nil {
			key = mp4Key
		}
	}
	h.streamStoredVideo(c, key, filename)
}

// ShareVideoStreamCMAF godoc
//
//	@Summary	Stream adaptive HLS/DASH assets via share link
//	@Tags		public
//	@Produce	octet-stream
//	@Param		id		path	string	true	"Share link ID"
//	@Param		asset	path	string	true	"Adaptive asset path"
//	@Success	200	{string}	binary	"Asset bytes"
//	@Success	206	{string}	binary	"Asset bytes (partial)"
//	@Failure	404	{object}	ErrorEnvelope
//	@Router		/share/{id}/video/stream/cmaf/{asset} [get]
//	@Router		/share/{id}/video/stream/cmaf/{asset} [head]
func (h *Handler) ShareVideoStreamCMAF(c *gin.Context) {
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

	asset := c.Param("asset")
	h.serveAdaptiveAsset(c, v.StreamManifests, asset)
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
	// Keep parity with authenticated stream/download endpoints:
	// some recordings are stored as "<id>.mp4" (LiveKit egress) instead of "<id>".
	if _, err := h.Store.GetObjectSize(c.Request.Context(), key); err != nil {
		mp4Key := key + ".mp4"
		if _, err := h.Store.GetObjectSize(c.Request.Context(), mp4Key); err == nil {
			key = mp4Key
		}
	}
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
