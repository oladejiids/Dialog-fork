package handlers

import (
	"bufio"
	"crypto/md5"
	"encoding/base64"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"os"
	"path"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"syscall"
	"time"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/buckets"
	"github.com/IDS-Company/Ascents-Dialog/backend/internal/config"
	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/gorm"
)

var mentionRegex = regexp.MustCompile(`(?m)(^|[\s])@([\w.\-_]{1,32})`)

// generateGravatarURL generates a Gravatar URL from an email address
func generateGravatarURL(email string) *string {
	normalized := strings.TrimSpace(strings.ToLower(email))
	if normalized == "" || normalized == "user@example.com" {
		return nil
	}
	sum := md5.Sum([]byte(normalized))
	url := fmt.Sprintf("https://www.gravatar.com/avatar/%x?d=identicon", sum)
	return &url
}

// ListVideos godoc
//
//	@Summary		List videos
//	@Description	Returns recent videos with optional filters.
//	@Tags			videos
//	@Produce		json
//	@Param			q			query		string	false	"Full text search on title"
//	@Param			projectSlug	query		string	false	"Filter by project slug"
//	@Param			reflectionTaskProjectSlug	query		string	false	"Filter reflection videos by linked task project slug"
//	@Param			mine		query		bool	false	"Filter to only videos uploaded by current user"
//	@Param			uploadedById	query	string	false	"Filter by uploader user ID"
//	@Param			date		query		string	false	"Filter to videos created on date (YYYY-MM-DD)"
//	@Param			from		query		string	false	"Created at from (RFC3339)"
//	@Param			to			query		string	false	"Created at to (RFC3339)"
//	@Param			limit		query		int		false	"Max items (default 50, max 200)"
//	@Success		200			{array}		VideoSummary
//	@Failure		500			{object}	ErrorEnvelope
//	@Router			/videos [get]
func (h *Handler) ListVideos(c *gin.Context) {
	var items []models.Video
	limit := parseLimit(c, 50, 200)
	offset := parseOffset(c)
	q := strings.TrimSpace(c.Query("q"))
	teamID := c.GetString("team.id")
	uploadedByID := strings.TrimSpace(c.Query("uploadedById"))
	dateParam := strings.TrimSpace(c.Query("date"))
	var dayStart time.Time
	var dayEnd time.Time
	haveDateFilter := false
	if dateParam != "" {
		parsed, err := time.Parse("2006-01-02", dateParam)
		if err != nil {
			respondError(c, http.StatusBadRequest, "invalid date parameter")
			return
		}
		dayStart = parsed
		dayEnd = parsed.Add(24 * time.Hour)
		haveDateFilter = true
	}

	projectSlug := strings.TrimSpace(c.Query("projectSlug"))
	reflectionTaskProjectSlug := strings.TrimSpace(c.Query("reflectionTaskProjectSlug"))
	userID := c.GetString("user.subject")

	var isGuest bool
	if projectSlug != "" && userID != "" {
		role, err := h.getUserProjectRole(c, projectSlug)
		if err == nil {
			isGuest = role == "guest"
		}
	}

	// Build base query for counting
	countTx := h.DB.Model(&models.Video{}).Where("videos.team_id = ?", teamID).Where("videos.state != ?", models.VideoStateRecording)

	if projectSlug != "" {
		if isGuest {
			countTx = countTx.
				Joins("INNER JOIN call_recordings cr ON videos.id = cr.video_id").
				Joins("INNER JOIN calls c ON cr.call_id = c.id").
				Joins("INNER JOIN call_participants cp ON c.id = cp.call_id").
				Where("videos.project_slug = ?", projectSlug).
				Where("cp.user_id = ? AND cp.user_id IS NOT NULL", userID).
				Where("videos.source = ?", models.VideoSourceRecording)
		} else {
			countTx = countTx.Where("videos.project_slug = ?", projectSlug)
		}
	}
	if reflectionTaskProjectSlug != "" {
		countTx = countTx.Where(`
			EXISTS (
				SELECT 1
				FROM session_reflections sr
				INNER JOIN session_tasks st ON st.session_id = sr.session_id
				WHERE sr.video_id = videos.id
					AND st.project_slug = ?
			)
		`, reflectionTaskProjectSlug)
	}
	if uploadedByID != "" {
		countTx = countTx.Where("videos.uploaded_by_id = ?", uploadedByID)
	}
	if mine := c.Query("mine"); mine == "true" {
		userID, exists := c.Get("user.subject")
		if exists {
			uid := userID.(string)
			countTx = countTx.Where("videos.uploaded_by_id = ?", uid)
		}
	}
	if q != "" {
		countTx = countTx.Where("LOWER(videos.title) LIKE ?", "%"+strings.ToLower(q)+"%")
	}
	if f := parseTime(c, "from"); f != nil {
		countTx = countTx.Where("videos.created_at >= ?", *f)
	}
	if t := parseTime(c, "to"); t != nil {
		countTx = countTx.Where("videos.created_at <= ?", *t)
	}
	if haveDateFilter {
		countTx = countTx.Where("videos.created_at >= ? AND videos.created_at < ?", dayStart, dayEnd)
	}

	// Get total count
	var total int64
	if err := countTx.Count(&total).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}

	// Build query with pagination
	tx := h.DB.Model(&models.Video{}).Where("videos.team_id = ?", teamID).Where("videos.state != ?", models.VideoStateRecording).Order("videos.created_at DESC")
	if limit > 0 {
		tx = tx.Limit(limit).Offset(offset)
	}

	if projectSlug != "" {
		if isGuest {
			tx = tx.
				Joins("INNER JOIN call_recordings cr ON videos.id = cr.video_id").
				Joins("INNER JOIN calls c ON cr.call_id = c.id").
				Joins("INNER JOIN call_participants cp ON c.id = cp.call_id").
				Where("videos.project_slug = ?", projectSlug).
				Where("cp.user_id = ? AND cp.user_id IS NOT NULL", userID).
				Where("videos.source = ?", models.VideoSourceRecording).
				Distinct()
		} else {
			tx = tx.Where("videos.project_slug = ?", projectSlug)
		}
	}
	if reflectionTaskProjectSlug != "" {
		tx = tx.Where(`
			EXISTS (
				SELECT 1
				FROM session_reflections sr
				INNER JOIN session_tasks st ON st.session_id = sr.session_id
				WHERE sr.video_id = videos.id
					AND st.project_slug = ?
			)
		`, reflectionTaskProjectSlug)
	}
	if uploadedByID != "" {
		tx = tx.Where("videos.uploaded_by_id = ?", uploadedByID)
	}
	if mine := c.Query("mine"); mine == "true" {
		userID, exists := c.Get("user.subject")
		if exists {
			uid := userID.(string)
			tx = tx.Where("videos.uploaded_by_id = ?", uid)
		}
	}
	if q != "" {
		tx = tx.Where("LOWER(videos.title) LIKE ?", "%"+strings.ToLower(q)+"%")
	}
	if f := parseTime(c, "from"); f != nil {
		tx = tx.Where("videos.created_at >= ?", *f)
	}
	if t := parseTime(c, "to"); t != nil {
		tx = tx.Where("videos.created_at <= ?", *t)
	}
	if haveDateFilter {
		tx = tx.Where("videos.created_at >= ? AND videos.created_at < ?", dayStart, dayEnd)
	}
	if err := tx.Find(&items).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}
	// Enrich with projectName, uploader info, and ensure thumbnailUrl is populated
	// Collect unique project slugs and uploader IDs
	slugs := make(map[string]struct{}, len(items))
	uploaderIDs := make(map[string]struct{})
	for _, v := range items {
		if v.ProjectSlug != "" {
			slugs[v.ProjectSlug] = struct{}{}
		}
		if v.UploadedByID != nil && *v.UploadedByID != "" {
			uploaderIDs[*v.UploadedByID] = struct{}{}
		}
	}
	names := map[string]string{}
	if len(slugs) > 0 {
		// Build slice of slugs
		in := make([]string, 0, len(slugs))
		for s := range slugs {
			in = append(in, s)
		}
		var ps []models.Project
		if err := h.DB.Select("slug", "name").Where("team_id = ? AND slug IN ?", teamID, in).Find(&ps).Error; err == nil {
			for _, p := range ps {
				names[p.Slug] = p.Name
			}
		}
	}

	uploaderNames := map[string]string{}
	uploaderAvatars := map[string]*string{}
	if len(uploaderIDs) > 0 {
		idList := make([]string, 0, len(uploaderIDs))
		for id := range uploaderIDs {
			idList = append(idList, id)
		}
		var members []models.TeamMember
		if err := h.DB.Where("team_id = ? AND user_id IN ?", teamID, idList).Find(&members).Error; err == nil {
			for _, m := range members {
				if strings.TrimSpace(m.Name) != "" {
					uploaderNames[m.UserID] = m.Name
				}
				// TeamMember does not store avatars; keep map for future use if added
			}
		}
		var users []models.User
		if err := h.DB.Where("id IN ?", idList).Find(&users).Error; err == nil {
			for _, u := range users {
				if strings.TrimSpace(u.Name) != "" {
					uploaderNames[u.ID] = u.Name
				}
				if u.AvatarURL != nil {
					uploaderAvatars[u.ID] = u.AvatarURL
				}
			}
		}
	}
	out := make([]gin.H, 0, len(items))
	for _, v := range items {
		thumb := v.ThumbnailURL
		if thumb == nil || *thumb == "" {
			t := defaultThumbDataURL
			thumb = &t
		}
		uploaderID := ""
		var uploaderName string
		var uploaderAvatar *string
		if v.UploadedByID != nil {
			uploaderID = *v.UploadedByID
			uploaderName = uploaderNames[uploaderID]
			uploaderAvatar = uploaderAvatars[uploaderID]
		}
		// Format duration as MM:SS
		duration := ""
		if v.DurationSec != nil && *v.DurationSec > 0 {
			minutes := int(*v.DurationSec) / 60
			seconds := int(*v.DurationSec) % 60
			duration = fmt.Sprintf("%02d:%02d", minutes, seconds)
		}
		out = append(out, gin.H{
			"id":               v.ID,
			"title":            v.Title,
			"projectSlug":      v.ProjectSlug,
			"projectName":      names[v.ProjectSlug],
			"state":            string(v.State),
			"createdAt":        v.CreatedAt,
			"thumbnailUrl":     thumb,
			"views":            v.Views,
			"comments":         v.CommentsN,
			"shares":           v.Shares,
			"duration":         duration,
			"uploadedById":     uploaderID,
			"uploadedBy":       uploaderName,
			"uploadedByAvatar": uploaderAvatar,
		})
	}
	c.JSON(http.StatusOK, gin.H{
		"items":  out,
		"total":  total,
		"limit":  limit,
		"offset": offset,
	})
}

// ListProjectVideos godoc
//
//	@Summary	List videos for a project
//	@Tags		videos
//	@Produce	json
//	@Param		slug	path		string	true	"Project slug"
//	@Success	200		{array}		VideoSummary
//	@Failure	500		{object}	ErrorEnvelope
//	@Router		/projects/{slug}/videos [get]
func (h *Handler) ListProjectVideos(c *gin.Context) {
	c.Request.URL.RawQuery = c.Request.URL.RawQuery + "&projectSlug=" + c.Param("slug")
	h.ListVideos(c)
}

// CreateVideo godoc
//
//	@Summary	Create video and initiate upload
//	@Tags		videos
//	@Accept		json
//	@Produce	json
//	@Param		request	body		CreateVideoRequest	true	"Video payload"
//	@Success	201		{object}	CreateVideoResponse
//	@Failure	401	{object}	ErrorEnvelope
//	@Failure	403	{object}	ErrorEnvelope
//	@Failure	400		{object}	ErrorEnvelope
//	@Failure	500		{object}	ErrorEnvelope
//	@Router		/videos [post]
func (h *Handler) CreateVideo(c *gin.Context) {
	var req struct {
		Title       string   `json:"title"`
		ProjectSlug string   `json:"projectSlug"`
		Description *string  `json:"description"`
		Duration    *float64 `json:"duration"` // Duration in seconds (optional, for recorded videos)
	}
	if err := c.ShouldBindJSON(&req); err != nil || strings.TrimSpace(req.Title) == "" || strings.TrimSpace(req.ProjectSlug) == "" {
		respondError(c, http.StatusBadRequest, "invalid request")
		return
	}

	teamID := c.GetString("team.id")
	userID := currentUserID(c)

	// Auto-create "reflections" project if it doesn't exist
	if req.ProjectSlug == "reflections" {
		var p models.Project
		if err := h.DB.First(&p, "slug = ? AND team_id = ?", req.ProjectSlug, teamID).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				// Create the project
				p = models.Project{
					Slug:   "reflections",
					Name:   "Reflections",
					TeamID: teamID,
				}
				if err := h.DB.Create(&p).Error; err != nil {
					respondError(c, http.StatusInternalServerError, "could not create reflections project")
					return
				}

				// If no owners copied, add current user as owner
				if userID != "" {
					pm := models.ProjectMember{
						TeamID:      p.TeamID,
						ProjectSlug: p.Slug,
						UserID:      userID,
						Email:       c.GetString("user.email"),
						Name:        c.GetString("user.name"),
						Role:        "owner",
					}
					h.DB.Create(&pm)
				}

				slog.Info("auto-created reflections project", "team_id", teamID)
			} else {
				respondError(c, http.StatusInternalServerError, "db error checking project")
				return
			}
		} else {
			// Project exists, ensure current user is a member
			if userID != "" {
				var pm models.ProjectMember
				if err := h.DB.Where("team_id = ? AND project_slug = ? AND user_id = ?", p.TeamID, p.Slug, userID).First(&pm).Error; err != nil {
					if errors.Is(err, gorm.ErrRecordNotFound) {
						// User not a member, add them
						newPm := models.ProjectMember{
							TeamID:      p.TeamID,
							ProjectSlug: p.Slug,
							UserID:      userID,
							Email:       c.GetString("user.email"),
							Name:        c.GetString("user.name"),
							Role:        "member",
						}
						if err := h.DB.Create(&newPm).Error; err != nil {
							slog.Warn("Failed to auto-add user to reflections project", "error", err, "user_id", userID)
						} else {
							slog.Info("auto-added user to reflections project", "user_id", userID, "project", p.Slug)
						}
					}
				}
			}
		}
	}

	proj, ok := h.ensureProjectPermission(c, req.ProjectSlug, false)
	if !ok {
		return
	}
	// Check quota
	var videosCount int64
	if err := h.DB.Model(&models.Video{}).Where("team_id = ?", teamID).Count(&videosCount).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}
	if videosCount >= h.VideosLimit {
		respondError(c, http.StatusForbidden, "video quota exceeded")
		return
	}
	uploaderID := userID
	var uploadedByPtr *string
	if strings.TrimSpace(uploaderID) != "" {
		uploaderID = strings.TrimSpace(uploaderID)
		uploadedByPtr = &uploaderID
	}
	v := models.Video{ID: uuid.NewString(), Title: strings.TrimSpace(req.Title), ProjectSlug: req.ProjectSlug, Description: req.Description, State: models.VideoStateProcessing, Source: models.VideoSourceUpload, TeamID: proj.TeamID, UploadedByID: uploadedByPtr, DurationSec: req.Duration}
	if err := h.DB.Create(&v).Error; err != nil {
		respondError(c, http.StatusBadRequest, "could not create video")
		return
	}

	// Update project's UpdatedAt timestamp and increment VideosCount
	if err := h.DB.Model(&models.Project{}).
		Where("slug = ? AND team_id = ?", req.ProjectSlug, proj.TeamID).
		Updates(map[string]interface{}{
			"updated_at":   time.Now(),
			"videos_count": gorm.Expr("videos_count + 1"),
		}).Error; err != nil {
		// Log error but don't fail the video creation
		slog.Warn("Failed to update project stats", "error", err, "project_slug", req.ProjectSlug)
	}

	// Log video creation
	slog.Info("video created",
		"event", "video.created",
		"user_id", uploaderID,
		"team_id", proj.TeamID,
		"project_slug", req.ProjectSlug,
		"video_id", v.ID,
		"video_title", v.Title,
	)

	response := CreateVideoResponse{
		ID:    v.ID,
		State: string(v.State),
	}
	response.Upload.Type = "multipart"
	response.Upload.InitiateURL = h.apiURL("/videos/" + v.ID + "/uploads/multipart/initiate")

	c.JSON(http.StatusCreated, response)
}

// GetVideo godoc
//
//	@Summary	Get video details
//	@Tags		videos
//	@Produce	json
//	@Param		id	path		string	true	"Video ID"
//	@Success	200	{object}	VideoDetail
//	@Failure	404	{object}	ErrorEnvelope
//	@Router		/videos/{id} [get]
func (h *Handler) GetVideo(c *gin.Context) {
	var v models.Video
	if err := h.DB.First(&v, "id = ? AND team_id = ?", c.Param("id"), c.GetString("team.id")).Error; err != nil {
		respondError(c, http.StatusNotFound, "video not found")
		return
	}

	if h.VideoWorker != nil {
		if queued := h.VideoWorker.QueueOnDemandTranscodeBackfill(v); queued {
			v.State = models.VideoStateTranscoding
		}
	}

	uploaderID := ""
	var uploaderName string
	var uploaderAvatar *string
	if v.UploadedByID != nil && *v.UploadedByID != "" {
		uploaderID = *v.UploadedByID
		var member models.TeamMember
		if err := h.DB.Where("team_id = ? AND user_id = ?", c.GetString("team.id"), uploaderID).First(&member).Error; err == nil {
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

	// Calculate detailed metrics from video_views table
	// This ensures consistency with the Views field which is also based on video_views

	// Total views (same as v.Views, but we query for consistency with other metrics)
	var totalViews int64
	h.DB.Model(&models.VideoView{}).
		Where("video_id = ?", v.ID).
		Count(&totalViews)

	// Count unique viewers (distinct users/IPs)
	var uniqueViewers int64
	h.DB.Model(&models.VideoView{}).
		Where("video_id = ?", v.ID).
		Select("COUNT(DISTINCT COALESCE(user_id, ip_address))").
		Row().Scan(&uniqueViewers)

	// Recent views (last 24 hours)
	oneDayAgo := time.Now().Add(-24 * time.Hour)
	var recentViews int64
	h.DB.Model(&models.VideoView{}).
		Where("video_id = ? AND created_at > ?", v.ID, oneDayAgo).
		Count(&recentViews)

	// Weekly views (last 7 days)
	oneWeekAgo := time.Now().Add(-7 * 24 * time.Hour)
	var weeklyViews int64
	h.DB.Model(&models.VideoView{}).
		Where("video_id = ? AND created_at > ?", v.ID, oneWeekAgo).
		Count(&weeklyViews)

	// Build typed response
	var uploaderIDPtr *string
	if uploaderID != "" {
		uploaderIDPtr = &uploaderID
	}
	var uploaderNamePtr *string
	if uploaderName != "" {
		uploaderNamePtr = &uploaderName
	}

	// Format duration as HH:MM:SS or MM:SS
	var durationPtr *string
	if v.DurationSec != nil && *v.DurationSec > 0 {
		totalSeconds := int(*v.DurationSec)
		hours := totalSeconds / 3600
		minutes := (totalSeconds % 3600) / 60
		seconds := totalSeconds % 60
		var formatted string
		if hours > 0 {
			formatted = fmt.Sprintf("%d:%02d:%02d", hours, minutes, seconds)
		} else {
			formatted = fmt.Sprintf("%02d:%02d", minutes, seconds)
		}
		durationPtr = &formatted
	}

	response := VideoDetailResponse{
		ID:               v.ID,
		Title:            v.Title,
		Description:      v.Description,
		Summary:          v.Summary,
		SummaryProvider:  v.SummaryProvider,
		ProjectSlug:      v.ProjectSlug,
		ProjectName:      "", // Not loaded in this endpoint
		State:            string(v.State),
		CreatedAt:        v.CreatedAt.Format(time.RFC3339),
		UpdatedAt:        v.UpdatedAt.Format(time.RFC3339),
		ThumbnailURL:     h.apiURL("/videos/" + v.ID + "/thumbnail"),
		Duration:         durationPtr,
		Views:            v.Views,
		Comments:         v.CommentsN,
		Shares:           v.Shares,
		UploadedByID:     uploaderIDPtr,
		UploadedBy:       uploaderNamePtr,
		UploadedByAvatar: uploaderAvatar,
		Processing:       v.State == models.VideoStateProcessing,
		StreamURL:        h.apiURL("/videos/" + v.ID + "/stream"),
		DownloadURL:      h.apiURL("/videos/" + v.ID + "/download"),
	}
	response.Metrics.TotalViews = totalViews
	response.Metrics.UniqueViewers = uniqueViewers
	response.Metrics.RecentViews = recentViews
	response.Metrics.WeeklyViews = weeklyViews
	response.Sources.StreamURL = h.apiURL("/videos/" + v.ID + "/stream")
	response.Sources.DownloadURL = h.apiURL("/videos/" + v.ID + "/download")
	if manifests := v.StreamManifests; manifests != nil {
		if manifests.HLS != nil {
			url := h.apiURL("/videos/" + v.ID + "/stream/cmaf/master.m3u8")
			response.Sources.HLSManifestURL = &url
		}
		if manifests.DASH != nil {
			url := h.apiURL("/videos/" + v.ID + "/stream/cmaf/stream.mpd")
			response.Sources.DASHManifestURL = &url
		}
	}

	// Add available quality versions if transcoded versions exist
	if len(v.TranscodedVersions) > 0 {
		response.AvailableQualities = make(map[string]VideoQualityInfo)
		// Always include original
		response.AvailableQualities["original"] = VideoQualityInfo{
			StreamURL:   h.apiURL("/videos/" + v.ID + "/stream/original"),
			DownloadURL: h.apiURL("/videos/" + v.ID + "/download/original"),
			Resolution:  "original",
		}
		// Add transcoded versions
		for quality, version := range v.TranscodedVersions {
			response.AvailableQualities[quality] = VideoQualityInfo{
				StreamURL:     h.apiURL("/videos/" + v.ID + "/stream/" + quality),
				DownloadURL:   h.apiURL("/videos/" + v.ID + "/download/" + quality),
				Resolution:    version.Resolution,
				Codec:         version.Codec,
				Width:         version.Width,
				Height:        version.Height,
				Bitrate:       version.Bitrate,
				FileSizeBytes: version.FileSizeBytes,
			}
		}
	}

	if v.SummaryGeneratedAt != nil {
		formatted := v.SummaryGeneratedAt.UTC().Format(time.RFC3339)
		response.SummaryGeneratedAt = &formatted
	}

	c.JSON(http.StatusOK, response)
}

// UpdateVideo godoc
//
//	@Summary	Update video metadata
//	@Tags		videos
//	@Accept		json
//	@Produce	json
//	@Param		id		path		string					true	"Video ID"
//	@Param		request	body		map[string]interface{}	true	"Updatable fields (title, description, projectSlug)"
//	@Success	200		{object}	VideoDetail
//	@Failure	401	{object}	ErrorEnvelope
//	@Failure	403	{object}	ErrorEnvelope
//	@Failure	400		{object}	ErrorEnvelope
//	@Failure	404		{object}	ErrorEnvelope
//	@Failure	500		{object}	ErrorEnvelope
//	@Router		/videos/{id} [patch]
func (h *Handler) UpdateVideo(c *gin.Context) {
	v, ok := h.ensureVideoWritePermission(c, c.Param("id"))
	if !ok {
		return
	}
	var body struct {
		Title       *string `json:"title"`
		Description *string `json:"description"`
		ProjectSlug *string `json:"projectSlug"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		respondError(c, http.StatusBadRequest, "invalid body")
		return
	}

	// Track changes for audit log
	changes := make(map[string]any)

	if body.Title != nil {
		v.Title = *body.Title
		changes["title"] = *body.Title
	}
	if body.Description != nil {
		v.Description = body.Description
		changes["description"] = *body.Description
	}
	if body.ProjectSlug != nil {
		if _, ok := h.ensureProjectPermission(c, *body.ProjectSlug, false); !ok {
			return
		}
		v.ProjectSlug = *body.ProjectSlug
		changes["projectSlug"] = *body.ProjectSlug
	}
	if err := h.DB.Save(v).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "update failed")
		return
	}

	// Update project's UpdatedAt timestamp if changes were made
	if len(changes) > 0 {
		if err := h.DB.Model(&models.Project{}).Where("slug = ? AND team_id = ?", v.ProjectSlug, v.TeamID).Update("updated_at", time.Now()).Error; err != nil {
			// Log error but don't fail the video update
			slog.Warn("Failed to update project timestamp", "error", err, "project_slug", v.ProjectSlug)
		}
	}

	// Log video update
	if len(changes) > 0 {
		userID := currentUserID(c)
		attrs := []any{
			"event", "video.updated",
			"user_id", userID,
			"team_id", v.TeamID,
			"project_slug", v.ProjectSlug,
			"video_id", v.ID,
		}
		for k, val := range changes {
			attrs = append(attrs, "change."+k, val)
		}
		slog.Info("video updated", attrs...)
	}

	h.GetVideo(c)
}

// MoveVideo godoc
//
//	@Summary	Move video to a different project
//	@Description	Moves a video from its current project to a new project within the same team. Updates project statistics accordingly.
//	@Tags		videos
//	@Accept		json
//	@Produce	json
//	@Param		id		path		string	true	"Video ID"
//	@Param		request	body		object{projectSlug=string}	true	"New project slug"
//	@Success	200		{object}	VideoDetail
//	@Failure	400		{object}	ErrorEnvelope
//	@Failure	401		{object}	ErrorEnvelope
//	@Failure	403		{object}	ErrorEnvelope
//	@Failure	404		{object}	ErrorEnvelope
//	@Failure	500		{object}	ErrorEnvelope
//	@Router		/videos/{id}/move [patch]
func (h *Handler) MoveVideo(c *gin.Context) {
	v, ok := h.ensureVideoWritePermission(c, c.Param("id"))
	if !ok {
		return
	}

	var body struct {
		ProjectSlug string `json:"projectSlug" binding:"required"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		respondError(c, http.StatusBadRequest, "projectSlug is required")
		return
	}

	// Validate the new project slug
	newProjectSlug := strings.TrimSpace(body.ProjectSlug)
	if newProjectSlug == "" {
		respondError(c, http.StatusBadRequest, "projectSlug cannot be empty")
		return
	}

	// Check if it's the same project
	if newProjectSlug == v.ProjectSlug {
		respondError(c, http.StatusBadRequest, "video is already in this project")
		return
	}

	// Verify user has write permission to the new project
	newProject, ok := h.ensureProjectPermission(c, newProjectSlug, false)
	if !ok {
		return
	}

	// Ensure both projects are in the same team
	if newProject.TeamID != v.TeamID {
		respondError(c, http.StatusBadRequest, "cannot move video to a project in a different team")
		return
	}

	oldProjectSlug := v.ProjectSlug

	// Start a transaction to ensure data consistency
	tx := h.DB.Begin()
	defer func() {
		if r := recover(); r != nil {
			tx.Rollback()
		}
	}()

	// Update the video's project
	v.ProjectSlug = newProjectSlug
	if err := tx.Save(v).Error; err != nil {
		tx.Rollback()
		respondError(c, http.StatusInternalServerError, "failed to move video")
		return
	}

	// Update old project statistics
	oldProjectUpdates := map[string]interface{}{
		"updated_at":   time.Now(),
		"videos_count": gorm.Expr("CASE WHEN videos_count > 0 THEN videos_count - 1 ELSE 0 END"),
	}

	// Subtract duration from old project if video is ready
	if v.State == models.VideoStateReady && v.DurationSec != nil && *v.DurationSec > 0 {
		oldProjectUpdates["total_duration_sec"] = gorm.Expr("CASE WHEN total_duration_sec - ? < 0 THEN 0 ELSE total_duration_sec - ? END", *v.DurationSec, *v.DurationSec)
	}

	if err := tx.Model(&models.Project{}).
		Where("slug = ? AND team_id = ?", oldProjectSlug, v.TeamID).
		Updates(oldProjectUpdates).Error; err != nil {
		tx.Rollback()
		slog.Error("Failed to update old project stats", "error", err, "project_slug", oldProjectSlug)
		respondError(c, http.StatusInternalServerError, "failed to update old project")
		return
	}

	// Update new project statistics
	newProjectUpdates := map[string]interface{}{
		"updated_at":   time.Now(),
		"videos_count": gorm.Expr("videos_count + 1"),
	}

	// Add duration to new project if video is ready
	if v.State == models.VideoStateReady && v.DurationSec != nil && *v.DurationSec > 0 {
		newProjectUpdates["total_duration_sec"] = gorm.Expr("COALESCE(total_duration_sec, 0) + ?", *v.DurationSec)
	}

	if err := tx.Model(&models.Project{}).
		Where("slug = ? AND team_id = ?", newProjectSlug, v.TeamID).
		Updates(newProjectUpdates).Error; err != nil {
		tx.Rollback()
		slog.Error("Failed to update new project stats", "error", err, "project_slug", newProjectSlug)
		respondError(c, http.StatusInternalServerError, "failed to update new project")
		return
	}

	// Commit the transaction
	if err := tx.Commit().Error; err != nil {
		respondError(c, http.StatusInternalServerError, "failed to commit transaction")
		return
	}

	// Log the move operation
	userID := currentUserID(c)
	slog.Info("video moved",
		"event", "video.moved",
		"user_id", userID,
		"team_id", v.TeamID,
		"video_id", v.ID,
		"old_project_slug", oldProjectSlug,
		"new_project_slug", newProjectSlug,
	)

	h.GetVideo(c)
}

// DeleteVideo godoc
//
//	@Summary	Delete a video
//	@Tags		videos
//	@Param		id	path		string	true	"Video ID"
//	@Success	204	{string}	string	"No Content"
//	@Failure	401	{object}	ErrorEnvelope
//	@Failure	403	{object}	ErrorEnvelope
//	@Failure	404	{object}	ErrorEnvelope
//	@Failure	500	{object}	ErrorEnvelope
//	@Router		/videos/{id} [delete]
func (h *Handler) DeleteVideo(c *gin.Context) {
	// Get the video and check team membership (but don't require owner yet)
	v, ok := h.ensureVideoPermission(c, c.Param("id"), false)
	if !ok {
		return
	}

	// Check if user can delete
	userID := c.GetString("user.subject")
	canDelete := false

	// Check if user is super admin
	if config.IsSuperAdmin(userID) {
		canDelete = true
	}

	// Check if user is the uploader (all users can delete their own videos)
	if !canDelete && v.UploadedByID != nil && *v.UploadedByID == userID {
		canDelete = true
	}

	if !canDelete {
		respondError(c, http.StatusForbidden, "you can only delete videos you uploaded")
		return
	}

	// If the video is currently being processed, cancel the processing job
	if v.State == models.VideoStateProcessing {
		if h.VideoWorker.CancelVideo(v.ID) {
			slog.Info("Cancelled video processing job", "video_id", v.ID)
		}
	}

	// Delete associated share links
	if err := h.DB.Delete(&models.ShareLink{}, "resource_type = ? AND resource_id = ?", "video", v.ID).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "delete share links failed")
		return
	}
	// Delete associated Call if this video is a recording (Cascade Delete Parent Call)
	if v.Source == models.VideoSourceRecording {
		var recording models.CallRecording
		if err := h.DB.Where("video_id = ?", v.ID).First(&recording).Error; err == nil {
			// Found a recording linked to this video, delete the Call Log
			if err := h.DB.Delete(&models.Call{}, "id = ?", recording.CallID).Error; err != nil {
				slog.Warn("Failed to delete associated call log", "error", err, "call_id", recording.CallID)
			} else {
				slog.Info("Deleted associated call log", "call_id", recording.CallID)
			}
		}
	}

	// Delete thumbnail from storage
	thumbnailKey := fmt.Sprintf("thumbnails/%s.jpg", v.ID)
	if err := h.Store.Delete(c.Request.Context(), thumbnailKey); err != nil {
		// Log error but don't fail the video deletion
		slog.Warn("Failed to delete thumbnail from storage", "error", err, "video_id", v.ID, "thumbnail_key", thumbnailKey)
	}

	// Delete caption files from storage (current format)
	captionKey := fmt.Sprintf("captions/%s/%s.vtt", v.TeamID, v.ID)
	if err := h.Store.Delete(c.Request.Context(), captionKey); err != nil {
		slog.Warn("Failed to delete caption file from storage", "error", err, "video_id", v.ID, "caption_key", captionKey)
	}

	// Attempt to delete any legacy caption files that might remain
	var captionTracks []models.CaptionTrack
	if err := h.DB.Where("video_id = ?", v.ID).Find(&captionTracks).Error; err != nil {
		slog.Warn("Failed to list caption tracks for deletion", "error", err, "video_id", v.ID)
	} else {
		for _, track := range captionTracks {
			if track.FileUUID == nil {
				continue
			}
			legacyKey := fmt.Sprintf("captions/%s/%s.vtt", v.ID, *track.FileUUID)
			if err := h.Store.Delete(c.Request.Context(), legacyKey); err != nil {
				slog.Debug("Legacy caption file not found", "video_id", v.ID, "caption_key", legacyKey, "error", err)
			}
		}
	}
	if err := h.DB.Delete(&models.Video{}, "id = ? AND team_id = ?", v.ID, v.TeamID).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "delete failed")
		return
	}

	// Update project's UpdatedAt timestamp, decrement VideosCount, and subtract duration
	updates := map[string]interface{}{
		"updated_at":   time.Now(),
		"videos_count": gorm.Expr("videos_count - 1"),
	}

	// Only subtract duration if the video was in ready state (meaning it was successfully processed)
	// We only add duration when video becomes ready, so we should only subtract it for ready videos
	if v.State == models.VideoStateReady && v.DurationSec != nil && *v.DurationSec > 0 {
		updates["total_duration_sec"] = gorm.Expr("CASE WHEN total_duration_sec - ? < 0 THEN 0 ELSE total_duration_sec - ? END", *v.DurationSec, *v.DurationSec)
	}

	if err := h.DB.Model(&models.Project{}).
		Where("slug = ? AND team_id = ? AND videos_count > 0", v.ProjectSlug, v.TeamID).
		Updates(updates).Error; err != nil {
		// Log error but don't fail the video deletion
		slog.Warn("Failed to update project stats", "error", err, "project_slug", v.ProjectSlug)
	}

	// Log video deletion
	slog.Info("video deleted",
		"event", "video.deleted",
		"user_id", userID,
		"team_id", v.TeamID,
		"project_slug", v.ProjectSlug,
		"video_id", v.ID,
	)

	c.Status(http.StatusNoContent)
}

// InitiateMultipart godoc
//
//	@Summary	Initiate multipart upload
//	@Tags		uploads
//	@Produce	json
//	@Param		id	path		string	true	"Video ID"
//	@Success	200	{object}	InitiateMultipartResponse
//	@Failure	401	{object}	ErrorEnvelope
//	@Failure	403	{object}	ErrorEnvelope
//	@Failure	404	{object}	ErrorEnvelope
//	@Router		/videos/{id}/uploads/multipart/initiate [post]
func (h *Handler) InitiateMultipart(c *gin.Context) {
	if _, ok := h.ensureVideoWritePermission(c, c.Param("id")); !ok {
		return
	}

	// Generate storage key for the video
	key := fmt.Sprintf("videos/%s/%s", c.GetString("team.id"), c.Param("id"))

	uploadID, err := h.Store.InitiateMultipartUpload(c.Request.Context(), key)
	if err != nil {
		slog.Error("failed to initiate multipart upload", "err", err, "video_id", c.Param("id"))
		respondError(c, http.StatusInternalServerError, "failed to initiate upload")
		return
	}

	c.JSON(http.StatusOK, InitiateMultipartResponse{UploadID: uploadID})
}

// MultipartParts godoc
//
//	@Summary	Get signed URLs for multipart parts
//	@Tags		uploads
//	@Accept		json
//	@Produce	json
//	@Param		id		path		string					true	"Video ID"
//	@Param		request	body		MultipartPartsRequest	true	"Upload parts request"
//	@Success	200		{object}	MultipartPartsResponse
//	@Failure	401	{object}	ErrorEnvelope
//	@Failure	403	{object}	ErrorEnvelope
//	@Failure	404	{object}	ErrorEnvelope
//	@Failure	400		{object}	ErrorEnvelope
//	@Router		/videos/{id}/uploads/multipart/parts [post]
func (h *Handler) MultipartParts(c *gin.Context) {
	if _, ok := h.ensureVideoWritePermission(c, c.Param("id")); !ok {
		return
	}
	var req struct {
		UploadId string `json:"uploadId"`
		Parts    []int  `json:"parts"`
	}
	if err := c.ShouldBindJSON(&req); err != nil || req.UploadId == "" || len(req.Parts) == 0 {
		respondError(c, http.StatusBadRequest, "invalid request")
		return
	}

	key := fmt.Sprintf("videos/%s/%s", c.GetString("team.id"), c.Param("id"))
	partURLs, err := h.Store.GetMultipartUploadParts(c.Request.Context(), key, req.UploadId, req.Parts)
	if err != nil {
		slog.Error("failed to get multipart upload parts", "err", err, "video_id", c.Param("id"))
		respondError(c, http.StatusInternalServerError, "failed to get upload parts")
		return
	}

	parts := make([]MultipartPart, 0, len(partURLs))
	for _, part := range partURLs {
		parts = append(parts, MultipartPart{
			PartNumber: part.PartNumber,
			URL:        part.URL,
			Headers:    part.Headers,
		})
	}
	c.JSON(http.StatusOK, MultipartPartsResponse{Parts: parts})
}

// CompleteMultipart godoc
//
//	@Summary	Complete multipart upload
//	@Tags		uploads
//	@Accept		json
//	@Produce	json
//	@Param		id		path		string						true	"Video ID"
//	@Param		request	body		CompleteMultipartRequest	true	"Completion request"
//	@Success	200		{object}	CompleteMultipartResponse
//	@Failure	401	{object}	ErrorEnvelope
//	@Failure	403	{object}	ErrorEnvelope
//	@Failure	404	{object}	ErrorEnvelope
//	@Failure	400		{object}	ErrorEnvelope
//	@Router		/videos/{id}/uploads/multipart/complete [post]
func (h *Handler) CompleteMultipart(c *gin.Context) {
	if _, ok := h.ensureVideoWritePermission(c, c.Param("id")); !ok {
		return
	}
	var req struct {
		UploadId string `json:"uploadId"`
		Parts    []struct {
			PartNumber int    `json:"partNumber"`
			ETag       string `json:"eTag"`
		} `json:"parts"`
	}
	if err := c.ShouldBindJSON(&req); err != nil || req.UploadId == "" || len(req.Parts) == 0 {
		respondError(c, http.StatusBadRequest, "invalid request")
		return
	}

	key := fmt.Sprintf("videos/%s/%s", c.GetString("team.id"), c.Param("id"))
	var parts []buckets.PartInfo
	for _, p := range req.Parts {
		parts = append(parts, buckets.PartInfo{
			PartNumber: p.PartNumber,
			ETag:       p.ETag,
		})
	}

	if err := h.Store.CompleteMultipartUpload(c.Request.Context(), key, req.UploadId, parts); err != nil {
		slog.Error("failed to complete multipart upload", "err", err, "video_id", c.Param("id"))
		respondError(c, http.StatusInternalServerError, "failed to complete upload")
		return
	}

	// Get the file size after upload completion
	fileSize, err := h.Store.GetObjectSize(c.Request.Context(), key)
	if err != nil {
		slog.Warn("failed to get uploaded video file size", "err", err, "video_id", c.Param("id"))
		// Don't fail the request if we can't get file size, just log it
		fileSize = 0
	}

	// Update video state to processing and store file size
	updates := map[string]interface{}{
		"state": models.VideoStateProcessing,
	}
	if fileSize > 0 {
		updates["file_size_bytes"] = fileSize
		slog.Info("video file size captured", "video_id", c.Param("id"), "file_size_bytes", fileSize)
	}

	if err := h.DB.Model(&models.Video{}).Where("id = ? AND team_id = ?", c.Param("id"), c.GetString("team.id")).Updates(updates).Error; err != nil {
		slog.Error("failed to update video state", "err", err, "video_id", c.Param("id"))
		// Don't fail the request, just log the error
	}

	// Log upload completion
	var video models.Video
	if err := h.DB.First(&video, "id = ?", c.Param("id")).Error; err == nil {
		userID := currentUserID(c)
		slog.Info("video upload complete",
			"event", "video.upload.complete",
			"user_id", userID,
			"team_id", video.TeamID,
			"project_slug", video.ProjectSlug,
			"video_id", video.ID,
		)
	}

	// Start video processing worker
	h.VideoWorker.ProcessVideo(c.Param("id"), c.GetString("team.id"))

	c.JSON(http.StatusOK, CompleteMultipartResponse{
		ID:    c.Param("id"),
		State: string(models.VideoStateProcessing),
	})
}

// AbortMultipart godoc
//
//	@Summary	Abort multipart upload
//	@Tags		uploads
//	@Param		id	path		string	true	"Video ID"
//	@Success	204	{string}	string	"No Content"
//	@Failure	401	{object}	ErrorEnvelope
//	@Failure	403	{object}	ErrorEnvelope
//	@Failure	404	{object}	ErrorEnvelope
//	@Router		/videos/{id}/uploads/multipart/abort [post]
func (h *Handler) AbortMultipart(c *gin.Context) {
	if _, ok := h.ensureVideoWritePermission(c, c.Param("id")); !ok {
		return
	}

	// For abort, we need the upload ID from the request body
	var req struct {
		UploadId string `json:"uploadId"`
	}
	if err := c.ShouldBindJSON(&req); err != nil || req.UploadId == "" {
		respondError(c, http.StatusBadRequest, "invalid request")
		return
	}

	key := fmt.Sprintf("videos/%s/%s", c.GetString("team.id"), c.Param("id"))
	if err := h.Store.AbortMultipartUpload(c.Request.Context(), key, req.UploadId); err != nil {
		slog.Error("failed to abort multipart upload", "err", err, "video_id", c.Param("id"))
		respondError(c, http.StatusInternalServerError, "failed to abort upload")
		return
	}

	c.Status(http.StatusNoContent)
}

// VideoStatus godoc
//
//	@Summary	Get video processing status
//	@Tags		videos
//	@Produce	json
//	@Param		id	path		string	true	"Video ID"
//	@Success	200	{object}	VideoStatus
//	@Router		/videos/{id}/status [get]
func (h *Handler) VideoStatus(c *gin.Context) {
	// 404 if video not in current team
	var v models.Video
	if err := h.DB.Select("id, state, created_at").First(&v, "id = ? AND team_id = ?", c.Param("id"), c.GetString("team.id")).Error; err != nil {
		respondError(c, http.StatusNotFound, "video not found")
		return
	}

	// Simulate processing progress based on time since creation
	var progress float64
	var stage string

	switch v.State {
	case models.VideoStateReady:
		progress = 100.0
		stage = "completed"
	case models.VideoStateProcessing:
		// Simple simulation: progress increases over time
		elapsed := time.Since(v.CreatedAt)
		if elapsed < time.Minute {
			progress = 10.0
			stage = "uploading"
		} else if elapsed < 2*time.Minute {
			progress = 30.0
			stage = "transcoding"
		} else if elapsed < 3*time.Minute {
			progress = 70.0
			stage = "generating_thumbnail"
		} else {
			// Mark as ready after 3 minutes for demo purposes
			h.DB.Model(&v).Update("state", models.VideoStateReady)
			progress = 100.0
			stage = "completed"
		}
	default:
		progress = 0.0
		stage = "queued"
	}

	c.JSON(http.StatusOK, VideoStatus{
		ID:       v.ID,
		State:    string(v.State),
		Progress: progress,
		Stage:    stage,
	})
}

// RegisterView godoc
//
//	@Summary	Register a view
//	@Description Persists a view event for analytics; deduplicates by user/IP within 1 hour
//	@Tags		videos
//	@Produce	json
//	@Param		id	path		string	true	"Video ID"
//	@Success	204
//	@Failure	404	{object}	ErrorEnvelope
//	@Failure	500	{object}	ErrorEnvelope
//	@Security	Bearer
//	@Router		/videos/{id}/views [post]
func (h *Handler) RegisterView(c *gin.Context) {
	videoID := c.Param("id")
	teamID := c.GetString("team.id")

	var video models.Video
	if err := h.DB.Where("id = ? AND team_id = ?", videoID, teamID).First(&video).Error; err != nil {
		if err == gorm.ErrRecordNotFound {
			respondError(c, http.StatusNotFound, "video not found")
		} else {
			respondError(c, http.StatusInternalServerError, "db error")
		}
		return
	}

	userID, exists := c.Get("user.subject")
	var userIDPtr *string
	if exists {
		uid := userID.(string)
		userIDPtr = &uid
	}

	ipAddress := c.ClientIP()
	userAgent := c.Request.UserAgent()

	// Deduplicate: don't count if same user/IP viewed within last hour
	oneHourAgo := time.Now().Add(-1 * time.Hour)
	var existingView models.VideoView
	query := h.DB.Where("video_id = ? AND created_at > ?", videoID, oneHourAgo)
	if userIDPtr != nil {
		query = query.Where("user_id = ?", *userIDPtr)
	} else {
		query = query.Where("ip_address = ?", ipAddress)
	}

	if err := query.First(&existingView).Error; err == nil {
		// Recent view found, don't duplicate
		c.Status(http.StatusNoContent)
		return
	}

	view := models.VideoView{
		ID:        uuid.NewString(),
		VideoID:   videoID,
		UserID:    userIDPtr,
		IPAddress: ipAddress,
		UserAgent: userAgent,
		CreatedAt: time.Now(),
	}

	if err := h.DB.Create(&view).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "failed to record view")
		return
	}

	// Increment the cached view count on the video
	h.DB.Model(&models.Video{}).Where("id = ?", videoID).Update("views", gorm.Expr("views + 1"))

	c.Status(http.StatusNoContent)
}

// TrackWatchSegmentRequest represents a single watch segment
type TrackWatchSegmentRequest struct {
	SessionID     string  `json:"sessionId" binding:"required"`
	StartTime     float64 `json:"startTime" binding:"min=0"`
	EndTime       float64 `json:"endTime" binding:"required,gtfield=StartTime"`
	PlaybackSpeed float64 `json:"playbackSpeed" binding:"required,min=0.1,max=10"`
	ShareLinkID   *string `json:"shareLinkId,omitempty"` // For anonymous tracking via share links
}

// TrackSessionRequest represents a session heartbeat without segment data
type TrackSessionRequest struct {
	SessionID   string  `json:"sessionId" binding:"required"`
	ShareLinkID *string `json:"shareLinkId,omitempty"` // For anonymous tracking via share links
}

// VideoWatchSegmentResponse represents a recorded watch segment in API responses
type VideoWatchSegmentResponse struct {
	SessionID     string    `json:"sessionId"`
	StartTime     float64   `json:"startTime"`
	EndTime       float64   `json:"endTime"`
	PlaybackSpeed float64   `json:"playbackSpeed"`
	Duration      float64   `json:"duration"`
	CreatedAt     time.Time `json:"createdAt"`
}

// VideoWatchUser represents watcher metadata in API responses
type VideoWatchUser struct {
	ID        string  `json:"id"`
	Name      string  `json:"name"`
	AvatarURL *string `json:"avatarUrl,omitempty"`
}

// VideoWatchEntry aggregates watcher details and their segments
type VideoWatchEntry struct {
	User          VideoWatchUser              `json:"user"`
	Segments      []VideoWatchSegmentResponse `json:"segments"`
	LastWatchedAt time.Time                   `json:"lastWatchedAt"`
}

// VideoWatchersResponse envelopes watch activity payloads
type VideoWatchersResponse struct {
	Watchers []VideoWatchEntry `json:"watchers"`
}

// TrackWatchSegments godoc
//
//	@Summary	Track video watch segments
//	@Description Records detailed playback information including start/end times and playback speed
//	@Tags		videos
//	@Accept		json
//	@Produce	json
//	@Param		id		path		string						true	"Video ID"
//	@Param		segments	body		[]TrackWatchSegmentRequest	true	"Watch segments"
//	@Success	204
//	@Failure	400	{object}	ErrorEnvelope
//	@Failure	404	{object}	ErrorEnvelope
//	@Failure	500	{object}	ErrorEnvelope
//	@Security	Bearer
//	@Router		/videos/{id}/watch-segments [post]
func (h *Handler) TrackWatchSegments(c *gin.Context) {
	videoID := c.Param("id")
	teamID := c.GetString("team.id")

	// Verify video exists and user has access
	var video models.Video
	if err := h.DB.Where("id = ? AND team_id = ?", videoID, teamID).First(&video).Error; err != nil {
		if err == gorm.ErrRecordNotFound {
			respondError(c, http.StatusNotFound, "video not found")
		} else {
			respondError(c, http.StatusInternalServerError, "db error")
		}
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

	userID, exists := c.Get("user.subject")
	var userIDPtr *string
	if exists {
		uid := userID.(string)
		userIDPtr = &uid
	}

	// Batch insert all segments
	watchSegments := make([]models.VideoWatchSegment, 0, len(segments))
	now := time.Now()

	for _, seg := range segments {
		duration := (seg.EndTime - seg.StartTime) / seg.PlaybackSpeed
		watchSegments = append(watchSegments, models.VideoWatchSegment{
			ID:            uuid.NewString(),
			VideoID:       videoID,
			UserID:        userIDPtr,
			SessionID:     seg.SessionID,
			StartTime:     seg.StartTime,
			EndTime:       seg.EndTime,
			PlaybackSpeed: seg.PlaybackSpeed,
			Duration:      duration,
			CreatedAt:     now,
		})
	}

	if err := h.DB.Create(&watchSegments).Error; err != nil {
		slog.Error("failed to save watch segments", "video_id", videoID, "error", err)
		respondError(c, http.StatusInternalServerError, "failed to record watch segments")
		return
	}

	slog.Info("watch segments recorded",
		"video_id", videoID,
		"user_id", userIDPtr,
		"segment_count", len(segments),
	)

	c.Status(http.StatusNoContent)
}

// TrackSession godoc
//
//	@Summary	Track video watch session without segments
//	@Description Updates last watched timestamp for a session when video is already fully watched
//	@Tags		videos
//	@Accept		json
//	@Produce	json
//	@Param		id		path		string					true	"Video ID"
//	@Param		session	body		TrackSessionRequest		true	"Session info"
//	@Success	204
//	@Failure	400	{object}	ErrorEnvelope
//	@Failure	404	{object}	ErrorEnvelope
//	@Failure	500	{object}	ErrorEnvelope
//	@Security	Bearer
//	@Router		/videos/{id}/watch-session [post]
func (h *Handler) TrackSession(c *gin.Context) {
	videoID := c.Param("id")
	teamID := c.GetString("team.id")

	// Verify video exists and user has access
	var video models.Video
	if err := h.DB.Where("id = ? AND team_id = ?", videoID, teamID).First(&video).Error; err != nil {
		if err == gorm.ErrRecordNotFound {
			respondError(c, http.StatusNotFound, "video not found")
		} else {
			respondError(c, http.StatusInternalServerError, "db error")
		}
		return
	}

	var req TrackSessionRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		respondError(c, http.StatusBadRequest, "invalid request: "+err.Error())
		return
	}

	userID, exists := c.Get("user.subject")
	if !exists {
		respondError(c, http.StatusUnauthorized, "user not authenticated")
		return
	}

	uid := userID.(string)

	// Update the most recent segment with this session ID to refresh last watched time
	// This ensures session count and last watched are tracked without new segments
	result := h.DB.Model(&models.VideoWatchSegment{}).
		Where("video_id = ? AND user_id = ? AND session_id = ?", videoID, uid, req.SessionID).
		Order("created_at DESC").
		Limit(1).
		Update("created_at", time.Now())

	if result.Error != nil {
		slog.Error("failed to update session timestamp", "video_id", videoID, "session_id", req.SessionID, "error", result.Error)
		respondError(c, http.StatusInternalServerError, "failed to update session")
		return
	}

	slog.Info("session timestamp updated",
		"video_id", videoID,
		"user_id", uid,
		"session_id", req.SessionID,
	)

	c.Status(http.StatusNoContent)
}

// ListWatchSegments godoc
//
//	@Summary	List recorded watch segments for a video
//	@Description	Returns watch activity grouped by user with segment boundaries and playback speeds.
//	@Tags		videos
//	@Produce	json
//	@Param		id	path	string	true	"Video ID"
//	@Success	200	{object}	VideoWatchersResponse
//	@Failure	404	{object}	ErrorEnvelope
//	@Failure	500	{object}	ErrorEnvelope
//	@Security	Bearer
//	@Router		/videos/{id}/watch-segments [get]
func (h *Handler) ListWatchSegments(c *gin.Context) {
	video, ok := h.ensureVideoPermission(c, c.Param("id"), false)
	if !ok {
		return
	}

	var segments []models.VideoWatchSegment
	if err := h.DB.Where("video_id = ? AND (user_id IS NOT NULL OR anonymous_viewer_id IS NOT NULL)", video.ID).
		Order("created_at ASC").
		Find(&segments).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}

	if len(segments) == 0 {
		c.JSON(http.StatusOK, VideoWatchersResponse{Watchers: []VideoWatchEntry{}})
		return
	}

	// Separate authenticated users and anonymous viewers
	userSegments := make(map[string][]models.VideoWatchSegment)
	anonymousSegments := make(map[string][]models.VideoWatchSegment)
	userIDs := make([]string, 0)
	seenUsers := make(map[string]struct{})
	seenAnon := make(map[string]struct{})

	for _, seg := range segments {
		if seg.UserID != nil && *seg.UserID != "" {
			uid := *seg.UserID
			userSegments[uid] = append(userSegments[uid], seg)
			if _, exists := seenUsers[uid]; !exists {
				seenUsers[uid] = struct{}{}
				userIDs = append(userIDs, uid)
			}
		} else if seg.AnonymousViewerID != nil && *seg.AnonymousViewerID != "" {
			anonID := *seg.AnonymousViewerID
			anonymousSegments[anonID] = append(anonymousSegments[anonID], seg)
			if _, exists := seenAnon[anonID]; !exists {
				seenAnon[anonID] = struct{}{}
			}
		}
	}

	watchers := make([]VideoWatchEntry, 0)

	// Process authenticated users
	if len(userIDs) > 0 {
		var users []models.User
		if err := h.DB.Where("id IN ?", userIDs).Find(&users).Error; err != nil {
			respondError(c, http.StatusInternalServerError, "failed to load users")
			return
		}

		userInfo := make(map[string]models.User, len(users))
		for _, u := range users {
			userInfo[u.ID] = u
		}

		for uid, segs := range userSegments {
			info, ok := userInfo[uid]
			if !ok {
				// User might have been removed; skip but continue processing others
				continue
			}

			segmentResponses := make([]VideoWatchSegmentResponse, 0, len(segs))
			for _, seg := range segs {
				segmentResponses = append(segmentResponses, VideoWatchSegmentResponse{
					SessionID:     seg.SessionID,
					StartTime:     seg.StartTime,
					EndTime:       seg.EndTime,
					PlaybackSpeed: seg.PlaybackSpeed,
					Duration:      seg.Duration,
					CreatedAt:     seg.CreatedAt,
				})
			}

			name := strings.TrimSpace(info.Name)
			if name == "" {
				name = strings.TrimSpace(info.Email)
				if name == "" {
					name = "Unknown User"
				}
			}

			avatar := info.AvatarURL
			if avatar == nil || *avatar == "" {
				avatar = generateGravatarURL(info.Email)
			}

			watchers = append(watchers, VideoWatchEntry{
				User: VideoWatchUser{
					ID:        info.ID,
					Name:      name,
					AvatarURL: avatar,
				},
				Segments:      segmentResponses,
				LastWatchedAt: segs[len(segs)-1].CreatedAt,
			})
		}
	}

	// Process anonymous viewers
	for anonID, segs := range anonymousSegments {
		segmentResponses := make([]VideoWatchSegmentResponse, 0, len(segs))
		for _, seg := range segs {
			segmentResponses = append(segmentResponses, VideoWatchSegmentResponse{
				SessionID:     seg.SessionID,
				StartTime:     seg.StartTime,
				EndTime:       seg.EndTime,
				PlaybackSpeed: seg.PlaybackSpeed,
				Duration:      seg.Duration,
				CreatedAt:     seg.CreatedAt,
			})
		}

		watchers = append(watchers, VideoWatchEntry{
			User: VideoWatchUser{
				ID:        "",
				Name:      anonID,
				AvatarURL: nil,
			},
			Segments:      segmentResponses,
			LastWatchedAt: segs[len(segs)-1].CreatedAt,
		})
	}

	sort.SliceStable(watchers, func(i, j int) bool {
		return watchers[i].LastWatchedAt.After(watchers[j].LastWatchedAt)
	})

	c.JSON(http.StatusOK, VideoWatchersResponse{Watchers: watchers})
}

// ListComments godoc
//
//	@Summary	List comments for a video
//	@Tags		comments
//	@Produce	json
//	@Param		id	path		string	true	"Video ID"
//	@Success	200	{array}		map[string]interface{}
//	@Failure	404	{object}	ErrorEnvelope
//	@Failure	500	{object}	ErrorEnvelope
//	@Security	Bearer
//	@Router		/videos/{id}/comments [get]
func (h *Handler) ListComments(c *gin.Context) {
	if _, ok := h.ensureVideoPermission(c, c.Param("id"), false); !ok {
		return
	}
	videoID := c.Param("id")
	commentType := c.Query("type")

	query := h.DB.Preload("Author").Where("video_id = ?", videoID)

	if commentType != "" && commentType != "all" {
		query = query.Where("comment_type = ?", commentType)
	} else {
		query = query.Where("comment_type IN (?, ?)", "user", "chat")
	}

	var comments []models.Comment
	if err := query.Order("created_at ASC").Find(&comments).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}

	itemsByID := make(map[string]*CommentItem, len(comments))
	items := make([]CommentItem, 0, len(comments))
	for _, cm := range comments {
		itm := h.commentToItem(cm)
		itm.Replies = nil
		items = append(items, itm)
		itemsByID[itm.ID] = &items[len(items)-1]
	}

	children := make(map[string][]CommentItem)
	roots := make([]CommentItem, 0)
	for idx, cm := range comments {
		itm := items[idx]
		if cm.ParentCommentID == nil {
			roots = append(roots, itm)
		} else {
			children[*cm.ParentCommentID] = append(children[*cm.ParentCommentID], itm)
		}
	}

	var attachChildren func(CommentItem) CommentItem
	attachChildren = func(node CommentItem) CommentItem {
		if kids, ok := children[node.ID]; ok {
			for i := range kids {
				kids[i] = attachChildren(kids[i])
			}
			node.Replies = kids
		}
		return node
	}

	out := make([]CommentItem, 0, len(roots))
	for i := range roots {
		out = append(out, attachChildren(roots[i]))
	}

	c.JSON(http.StatusOK, out)
}

// AddComment godoc
//
//	@Summary	Add a comment to a video
//	@Tags		comments
//	@Accept		json
//	@Produce	json
//	@Param		id		path		string					true	"Video ID"
//	@Param		request	body		CommentRequest			true	"Comment payload"
//	@Success	201		{object}	map[string]interface{}
//	@Failure	400		{object}	ErrorEnvelope
//	@Failure	404		{object}	ErrorEnvelope
//	@Failure	500		{object}	ErrorEnvelope
//	@Security	Bearer
//	@Router		/videos/{id}/comments [post]
func (h *Handler) AddComment(c *gin.Context) {
	if _, ok := h.ensureVideoPermission(c, c.Param("id"), false); !ok {
		return
	}
	var req struct {
		Text            string   `json:"text"`
		TimestampSec    *float64 `json:"timestampSec,omitempty"`
		ParentCommentID *string  `json:"parentCommentId,omitempty"`
	}
	if err := c.ShouldBindJSON(&req); err != nil || strings.TrimSpace(req.Text) == "" {
		respondError(c, http.StatusBadRequest, "invalid request")
		return
	}
	userID, exists := c.Get("user.subject")
	if !exists {
		respondError(c, http.StatusUnauthorized, "user not authenticated")
		return
	}
	uid := userID.(string)
	trimmedText := strings.TrimSpace(req.Text)
	cachedLinkPreviews, hasMissingLinkPreviews := h.resolveLinkPreviewsFromCache(c.Request.Context(), trimmedText)

	cm := models.Comment{
		ID:              uuid.NewString(),
		VideoID:         c.Param("id"),
		AuthorID:        uid,
		Text:            trimmedText,
		LinkPreviews:    cachedLinkPreviews,
		TimestampSec:    req.TimestampSec,
		ParentCommentID: req.ParentCommentID,
		CommentType:     "user",
		CreatedAt:       time.Now().UTC(),
	}
	if err := h.DB.Create(&cm).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}

	// Only increment comment count for top-level comments (not replies)
	if req.ParentCommentID == nil {
		h.DB.Model(&models.Video{}).Where("id = ?", c.Param("id")).Update("comments_n", gorm.Expr("comments_n + 1"))
	}

	// Log comment creation
	teamID := c.GetString("team.id")
	slog.Info("comment created",
		"event", "comment.created",
		"user_id", uid,
		"team_id", teamID,
		"video_id", c.Param("id"),
		"comment_id", cm.ID,
		"parent_comment_id", req.ParentCommentID,
		"comment_length", len(cm.Text),
	)

	// Load the author for response
	if err := h.DB.Preload("Author").First(&cm, "id = ?", cm.ID).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}

	notifiedUsers := make(map[string]struct{})

	// Get video info for notifications
	var video models.Video
	if err := h.DB.Where("id = ?", c.Param("id")).First(&video).Error; err == nil {
		if req.ParentCommentID == nil {
			// Top-level comment: notify video owner
			if video.UploadedByID != nil && *video.UploadedByID != uid {
				h.createCommentNotification(
					video.ID,
					cm.ID,
					*video.UploadedByID,
					uid,
					cm.Author.Name,
					video.Title,
					video.ProjectSlug,
				)
				notifiedUsers[*video.UploadedByID] = struct{}{}
			}
		} else {
			// Reply: notify the parent comment author
			var parentComment models.Comment
			if err := h.DB.Preload("Author").First(&parentComment, "id = ?", req.ParentCommentID).Error; err == nil {
				// Notify parent comment author if they're not the one replying
				if parentComment.AuthorID != uid {
					h.createCommentNotification(
						video.ID,
						cm.ID,
						parentComment.AuthorID,
						uid,
						cm.Author.Name,
						video.Title,
						video.ProjectSlug,
					)
					notifiedUsers[parentComment.AuthorID] = struct{}{}
				}
			}
		}

		mentionNames := extractMentionNames(cm.Text)
		if len(mentionNames) > 0 {
			mentionedIDs := h.resolveMentionedUserIDs(video.TeamID, mentionNames)
			recipients := make([]string, 0, len(mentionedIDs))
			for _, userID := range mentionedIDs {
				if userID == uid {
					continue
				}
				if _, already := notifiedUsers[userID]; already {
					continue
				}
				recipients = append(recipients, userID)
			}

			if len(recipients) > 0 {
				h.createMentionNotifications(video.ID, cm.ID, recipients, uid, cm.Author.Name, video.Title, video.ProjectSlug)
			}
		}
	}

	response := h.commentToItem(cm)
	if hasMissingLinkPreviews {
		h.asyncEnrichCommentLinkPreviews(cm.ID, cm.Text, cm.LinkPreviews)
	}

	c.JSON(http.StatusCreated, response)
}

func extractMentionNames(text string) []string {
	matches := mentionRegex.FindAllStringSubmatch(text, -1)
	if len(matches) == 0 {
		return nil
	}

	seen := make(map[string]struct{})
	mentions := make([]string, 0, len(matches))

	for _, match := range matches {
		if len(match) < 3 {
			continue
		}
		// Treat underscores as spaces for name resolution
		name := strings.ReplaceAll(match[2], "_", " ")
		name = strings.TrimSpace(name)
		if name == "" {
			continue
		}
		key := strings.ToLower(name)
		if _, ok := seen[key]; ok {
			continue
		}
		seen[key] = struct{}{}
		mentions = append(mentions, name)
	}

	return mentions
}

func (h *Handler) resolveMentionedUserIDs(teamID string, mentionNames []string) []string {
	if len(mentionNames) == 0 {
		return nil
	}

	type mentionCandidate struct {
		UserID string
		Name   string
	}

	var candidates []mentionCandidate
	if err := h.DB.Table("team_members tm").
		Select("tm.user_id as user_id, COALESCE(NULLIF(u.name, ''), tm.name) as name").
		Joins("LEFT JOIN users u ON u.id = tm.user_id").
		Where("tm.team_id = ? AND tm.user_id IS NOT NULL", teamID).
		Find(&candidates).Error; err != nil {
		slog.Warn("failed to load team members for mentions", "error", err, "team_id", teamID)
		return nil
	}

	nameToIDs := make(map[string][]string)
	for _, c := range candidates {
		if c.UserID == "" || strings.TrimSpace(c.Name) == "" {
			continue
		}
		key := strings.ToLower(strings.TrimSpace(c.Name))
		nameToIDs[key] = append(nameToIDs[key], c.UserID)
	}

	seenIDs := make(map[string]struct{})
	result := make([]string, 0, len(mentionNames))

	for _, mention := range mentionNames {
		key := strings.ToLower(strings.TrimSpace(mention))
		if ids, ok := nameToIDs[key]; ok {
			for _, id := range ids {
				if id == "" {
					continue
				}
				if _, already := seenIDs[id]; already {
					continue
				}
				seenIDs[id] = struct{}{}
				result = append(result, id)
			}
		}
	}

	return result
}

// commentToItem converts a Comment model to a CommentItem for API responses
func (h *Handler) commentToItem(cm models.Comment) CommentItem {
	avatarURL := cm.Author.AvatarURL
	if avatarURL == nil || *avatarURL == "" {
		avatarURL = generateGravatarURL(cm.Author.Email)
	}
	return CommentItem{
		ID:              cm.ID,
		Text:            cm.Text,
		LinkPreviews:    cm.LinkPreviews,
		CreatedAt:       cm.CreatedAt.Format(time.RFC3339),
		TimestampSec:    cm.TimestampSec,
		ParentCommentID: cm.ParentCommentID,
		Author: CommentAuthor{
			ID:        cm.AuthorID,
			Name:      cm.Author.Name,
			AvatarURL: avatarURL,
		},
		Replies: []CommentItem{},
	}
}

// DeleteComment godoc
//
//	@Summary	Delete a comment
//	@Tags		comments
//	@Param		id			path		string	true	"Video ID"
//	@Param		commentId	path		string	true	"Comment ID"
//	@Success	204			{string}	string	"No Content"
//	@Failure	500			{object}	ErrorEnvelope
//	@Router		/videos/{id}/comments/{commentId} [delete]
func (h *Handler) DeleteComment(c *gin.Context) {
	if _, ok := h.ensureVideoPermission(c, c.Param("id"), false); !ok {
		return
	}
	if err := h.DB.Delete(&models.Comment{}, "id = ? AND video_id = ?", c.Param("commentId"), c.Param("id")).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "delete failed")
		return
	}

	// Log comment deletion
	userID := currentUserID(c)
	teamID := c.GetString("team.id")
	slog.Info("comment deleted",
		"event", "comment.deleted",
		"user_id", userID,
		"team_id", teamID,
		"video_id", c.Param("id"),
		"comment_id", c.Param("commentId"),
	)

	// Decrement the cached comment count on the video (ensure it doesn't go below 0)
	h.DB.Model(&models.Video{}).
		Where("id = ? AND comments_n > 0", c.Param("id")).
		Update("comments_n", gorm.Expr("comments_n - 1"))

	c.Status(http.StatusNoContent)
}

// ListCaptions godoc
//
//	@Summary	List caption tracks for a video
//	@Tags		captions
//	@Produce	json
//	@Param		id	path		string	true	"Video ID"
//	@Success	200	{array}		CaptionTrack
//	@Failure	500	{object}	ErrorEnvelope
//	@Router		/videos/{id}/captions [get]
func (h *Handler) ListCaptions(c *gin.Context) {
	// Ensure video belongs to team
	var v models.Video
	if err := h.DB.Select("id").First(&v, "id = ? AND team_id = ?", c.Param("id"), c.GetString("team.id")).Error; err != nil {
		respondError(c, http.StatusNotFound, "video not found")
		return
	}
	var tracks []models.CaptionTrack
	if err := h.DB.Where("video_id = ?", c.Param("id")).Find(&tracks).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}
	c.JSON(http.StatusOK, tracks)
}

// GetCaptionFile godoc
//
//	@Summary	Get caption file content
//	@Tags		captions
//	@Produce	text/vtt
//	@Param		id		path		string	true	"Video ID"
//	@Param		trackId	path		string	true	"Track ID"
//	@Success	200		{string}	string	"VTT file content"
//	@Failure	404		{object}	ErrorEnvelope
//	@Failure	500		{object}	ErrorEnvelope
//	@Router		/videos/{id}/captions/{trackId}/file [get]
func (h *Handler) GetCaptionFile(c *gin.Context) {
	// Ensure video belongs to team
	var v models.Video
	if err := h.DB.Select("id").First(&v, "id = ? AND team_id = ?", c.Param("id"), c.GetString("team.id")).Error; err != nil {
		respondError(c, http.StatusNotFound, "video not found")
		return
	}

	// Get the caption track
	var track models.CaptionTrack
	if err := h.DB.First(&track, "id = ? AND video_id = ?", c.Param("trackId"), c.Param("id")).Error; err != nil {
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
	key := fmt.Sprintf("captions/%s/%s.vtt", c.GetString("team.id"), c.Param("id"))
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

// GetTranscript godoc
//
//	@Summary	Get transcript derived from caption files
//	@Tags		transcript
//	@Produce	json
//	@Param		id	path		string	true	"Video ID"
//	@Success	200	{object}	Transcript
//	@Failure	404	{object}	ErrorEnvelope
//	@Failure	500	{object}	ErrorEnvelope
//	@Router		/videos/{id}/transcript [get]
func (h *Handler) GetTranscript(c *gin.Context) {
	// Ensure video belongs to team
	var v models.Video
	if err := h.DB.Select("id").First(&v, "id = ? AND team_id = ?", c.Param("id"), c.GetString("team.id")).Error; err != nil {
		respondError(c, http.StatusNotFound, "video not found")
		return
	}

	// Get all caption tracks for this video
	var tracks []models.CaptionTrack
	if err := h.DB.Where("video_id = ?", c.Param("id")).Find(&tracks).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}

	// If no captions exist, return empty transcript
	if len(tracks) == 0 {
		c.JSON(http.StatusOK, TranscriptResponse{Text: "", Segments: []TranscriptSegment{}})
		return
	}

	// Use the first available caption track with a file
	var selectedTrack *models.CaptionTrack
	for i := range tracks {
		if tracks[i].FileUUID != nil {
			selectedTrack = &tracks[i]
			break
		}
	}

	if selectedTrack == nil {
		c.JSON(http.StatusOK, TranscriptResponse{Text: "", Segments: []TranscriptSegment{}})
		return
	}

	// Retrieve the caption file from storage (same location as caption download)
	key := path.Join("captions", c.GetString("team.id"), c.Param("id")+".vtt")
	rc, _, _, err := h.Store.Get(c.Request.Context(), key)
	if err != nil {
		c.JSON(http.StatusOK, TranscriptResponse{Text: "", Segments: []TranscriptSegment{}})
		return
	}
	defer rc.Close()

	// Parse VTT and extract plain text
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

// parseVTTToTranscript parses a WebVTT file and extracts plain text transcript and segments
func parseVTTToTranscript(reader io.Reader) (string, []TranscriptSegment, error) {
	var textBuilder strings.Builder
	var segments []TranscriptSegment

	scanner := bufio.NewScanner(reader)

	// Skip the WEBVTT header
	if scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if !strings.HasPrefix(line, "WEBVTT") {
			return "", nil, fmt.Errorf("invalid VTT file: missing WEBVTT header")
		}
	}

	var currentStart, currentEnd string
	var currentText strings.Builder

	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())

		// Skip empty lines
		if line == "" {
			// If we have accumulated text, add it as a segment
			if currentStart != "" && currentEnd != "" && currentText.Len() > 0 {
				text := currentText.String()
				segments = append(segments, TranscriptSegment{
					Start: currentStart,
					End:   currentEnd,
					Text:  text,
				})
				textBuilder.WriteString(text)
				textBuilder.WriteString(" ")

				currentStart = ""
				currentEnd = ""
				currentText.Reset()
			}
			continue
		}

		// Check if it's a timestamp line (contains -->)
		if strings.Contains(line, "-->") {
			parts := strings.Split(line, "-->")
			if len(parts) == 2 {
				currentStart = strings.TrimSpace(parts[0])
				currentEnd = strings.TrimSpace(parts[1])
			}
			continue
		}

		// Skip cue identifiers (numeric lines or NOTE lines)
		if _, err := strconv.Atoi(line); err == nil {
			continue
		}
		if strings.HasPrefix(line, "NOTE") {
			continue
		}

		// This is caption text
		if currentText.Len() > 0 {
			currentText.WriteString(" ")
		}

		// Remove HTML-like tags from VTT (e.g., <v Speaker>, <i>, etc.)
		cleanLine := removeVTTTags(line)
		currentText.WriteString(cleanLine)
	}

	// Add the last segment if exists
	if currentStart != "" && currentEnd != "" && currentText.Len() > 0 {
		text := currentText.String()
		segments = append(segments, TranscriptSegment{
			Start: currentStart,
			End:   currentEnd,
			Text:  text,
		})
		textBuilder.WriteString(text)
	}

	if err := scanner.Err(); err != nil {
		return "", nil, err
	}

	return strings.TrimSpace(textBuilder.String()), segments, nil
}

// removeVTTTags removes WebVTT markup tags from text
func removeVTTTags(text string) string {
	// Simple regex-free approach: remove anything between < and >
	var result strings.Builder
	inTag := false

	for _, ch := range text {
		if ch == '<' {
			inTag = true
			continue
		}
		if ch == '>' {
			inTag = false
			continue
		}
		if !inTag {
			result.WriteRune(ch)
		}
	}

	return result.String()
}

// util
// UUIDs are generated using google/uuid

var defaultThumbBytes []byte
var defaultThumbDataURL string
var defaultThumbContentType string

func init() {
	// Try to load a fallback image from assets/thumbnail.jpg; if missing, use embedded 1x1 PNG
	if data, err := os.ReadFile("assets/thumbnail.jpg"); err == nil && len(data) > 0 {
		defaultThumbBytes = data
		defaultThumbContentType = "image/jpeg"
		defaultThumbDataURL = "data:" + defaultThumbContentType + ";base64," + base64.StdEncoding.EncodeToString(data)
		return
	}
	// Embedded 1x1 transparent PNG
	s := "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR4nGNgYAAAAAMAASsJTYQAAAAASUVORK5CYII="
	b, _ := base64.StdEncoding.DecodeString(s)
	defaultThumbBytes = b
	defaultThumbContentType = "image/png"
	defaultThumbDataURL = "data:" + defaultThumbContentType + ";base64," + s
}

// Thumbnail godoc
//
//	@Summary	Get video thumbnail image
//	@Tags		videos
//	@Produce	octet-stream
//	@Param		id	path		string	true	"Video ID"
//	@Success	200	{string}	binary	"Image bytes"
//	@Failure	500	{object}	ErrorEnvelope
//	@Router		/videos/{id}/thumbnail [get]
func (h *Handler) Thumbnail(c *gin.Context) {
	id := c.Param("id")
	key := path.Join("thumbnails", id+".jpg")
	if b, ok := h.ThumbCache.Get(key); ok {
		c.Header("Cache-Control", h.ThumbMaxAge)
		c.Data(http.StatusOK, "image/jpeg", b)
		return
	}
	rc, _, lastMod, err := h.Store.Get(c.Request.Context(), key)
	if err != nil {
		// fallback placeholder (configured default image)
		h.ThumbCache.Set(key, defaultThumbBytes)
		c.Header("Cache-Control", h.ThumbMaxAge)
		c.Data(http.StatusOK, defaultThumbContentType, defaultThumbBytes)
		return
	}
	defer rc.Close()
	data, err := io.ReadAll(rc)
	if err != nil {
		respondError(c, http.StatusInternalServerError, "read error")
		return
	}
	// detect content type via sniffing first bytes
	ctype := http.DetectContentType(data)
	if !strings.HasPrefix(ctype, "image/") {
		ctype = "image/jpeg"
	}
	h.ThumbCache.Set(key, data)
	if lastMod != "" {
		c.Header("Last-Modified", lastMod)
	}
	c.Header("Cache-Control", h.ThumbMaxAge)
	c.Data(http.StatusOK, ctype, data)
}

// UploadPart godoc
//
//	@Summary	Upload a multipart part (for local storage)
//	@Tags		uploads
//	@Accept		octet-stream
//	@Param		uploadId	path		string	true	"Upload ID"
//	@Param		partNumber	path		int		true	"Part number"
//	@Success	200			{string}	string	"OK"
//	@Failure	400			{object}	ErrorEnvelope
//	@Failure	500			{object}	ErrorEnvelope
//	@Router		/uploads/parts/{uploadId}/{partNumber} [put]
func (h *Handler) UploadPart(c *gin.Context) {
	uploadID := c.Param("uploadId")
	partNumberStr := c.Param("partNumber")

	partNumber, err := strconv.Atoi(partNumberStr)
	if err != nil {
		respondError(c, http.StatusBadRequest, "invalid part number")
		return
	}

	// For local storage, we need to save the part to the temporary directory
	// We assume local storage for this endpoint
	localStore, ok := h.Store.(*buckets.LocalStore)
	if !ok {
		respondError(c, http.StatusInternalServerError, "endpoint only supported for local storage")
		return
	}

	tempDir := path.Join(localStore.Root, ".uploads", uploadID)
	partPath := path.Join(tempDir, fmt.Sprintf("part-%d", partNumber))

	// Ensure the temp directory exists
	if err := os.MkdirAll(tempDir, 0755); err != nil {
		respondError(c, http.StatusInternalServerError, "failed to create temp directory")
		return
	}

	// Read the request body and save it to the part file
	body, err := io.ReadAll(c.Request.Body)
	if err != nil {
		respondError(c, http.StatusInternalServerError, "failed to read request body")
		return
	}

	if err := os.WriteFile(partPath, body, 0644); err != nil {
		respondError(c, http.StatusInternalServerError, "failed to save part")
		return
	}

	// Calculate MD5 hash for ETag (S3-compatible)
	hash := md5.Sum(body)
	etag := fmt.Sprintf("\"%x\"", hash)

	c.Header("ETag", etag)
	c.JSON(http.StatusOK, UploadPartResponse{Message: "part uploaded"})
}

// GetPart godoc
//
//	@Summary	Get a multipart part (for local storage)
//	@Tags		uploads
//	@Produce	octet-stream
//	@Param		uploadId	path		string	true	"Upload ID"
//	@Param		partNumber	path		int		true	"Part number"
//	@Success	200			{string}	binary	"Part data"
//	@Failure	400			{object}	ErrorEnvelope
//	@Failure	404			{object}	ErrorEnvelope
//	@Router		/uploads/parts/{uploadId}/{partNumber} [get]
func (h *Handler) GetPart(c *gin.Context) {
	uploadID := c.Param("uploadId")
	partNumberStr := c.Param("partNumber")

	partNumber, err := strconv.Atoi(partNumberStr)
	if err != nil {
		respondError(c, http.StatusBadRequest, "invalid part number")
		return
	}

	// For local storage, read the part from the temporary directory
	localStore, ok := h.Store.(*buckets.LocalStore)
	if !ok {
		respondError(c, http.StatusInternalServerError, "endpoint only supported for local storage")
		return
	}

	tempDir := path.Join(localStore.Root, ".uploads", uploadID)
	partPath := path.Join(tempDir, fmt.Sprintf("part-%d", partNumber))

	data, err := os.ReadFile(partPath)
	if err != nil {
		if os.IsNotExist(err) {
			respondError(c, http.StatusNotFound, "part not found")
		} else {
			respondError(c, http.StatusInternalServerError, "failed to read part")
		}
		return
	}

	c.Data(http.StatusOK, "application/octet-stream", data)
}

// StreamVideo godoc
//
//	@Summary	Stream a video file (original or transcoded quality)
//	@Tags		videos
//	@Produce	octet-stream
//	@Param		id		path	string	true	"Video ID"
//	@Param		quality	path	string	false	"Quality (e.g., 1080p, 720p, 480p, original)"
//	@Success	200	{string}	binary	"Video bytes"
//	@Success	206	{string}	binary	"Partial video bytes"
//	@Failure	401	{object}	ErrorEnvelope
//	@Failure	403	{object}	ErrorEnvelope
//	@Failure	404	{object}	ErrorEnvelope
//	@Router		/videos/{id}/stream [get]
//	@Router		/videos/{id}/stream [head]
//	@Router		/videos/{id}/stream/{quality} [get]
//	@Router		/videos/{id}/stream/{quality} [head]
func (h *Handler) StreamVideo(c *gin.Context) {
	video, ok := h.ensureVideoPermission(c, c.Param("id"), false)
	if !ok {
		return
	}

	// Check if a quality parameter was provided
	quality := strings.TrimSpace(c.Param("quality"))

	// Default to original if no quality specified or "original" requested
	key := fmt.Sprintf("videos/%s/%s", video.TeamID, video.ID)

	// If quality is specified and not "original", look for transcoded version
	if quality != "" && quality != "original" {
		if video.TranscodedVersions != nil {
			if version, exists := video.TranscodedVersions[quality]; exists {
				// Use the transcoded version key
				key = version.Key
			} else {
				// Quality not found, return 404
				respondError(c, http.StatusNotFound, fmt.Sprintf("quality '%s' not available", quality))
				return
			}
		} else {
			// No transcoded versions available, return 404
			respondError(c, http.StatusNotFound, fmt.Sprintf("quality '%s' not available", quality))
			return
		}
	}

	// FALLBACK: Check if file exists at extracted key. If not, try appending .mp4 (LiveKit format).
	// This handles the discrepancy between legacy manual uploads (no extension) and LiveKit egress (.mp4)
	if _, err := h.Store.GetObjectSize(c.Request.Context(), key); err != nil {
		mp4Key := key + ".mp4"
		// If the .mp4 version exists, use that key instead
		if _, err := h.Store.GetObjectSize(c.Request.Context(), mp4Key); err == nil {
			key = mp4Key
		}
	}

	filename := video.ID + ".mp4"
	if t := strings.TrimSpace(video.Title); t != "" {
		base := slugify(t)
		if base != "" {
			filename = base + ".mp4"
		}
	}
	h.streamStoredVideo(c, key, filename)
}

// StreamAdaptiveAsset godoc
//
//	@Summary	Stream adaptive streaming manifests or segments (HLS/DASH)
//	@Tags		videos
//	@Produce	octet-stream
//	@Param		id		path	string	true	"Video ID"
//	@Param		asset	path	string	true	"Adaptive asset path (e.g., master.m3u8, stream.mpd, chunk.m4s)"
//	@Success	200	{string}	binary	"Asset bytes"
//	@Success	206	{string}	binary	"Asset bytes (partial)"
//	@Failure	400	{object}	ErrorEnvelope
//	@Failure	401	{object}	ErrorEnvelope
//	@Failure	403	{object}	ErrorEnvelope
//	@Failure	404	{object}	ErrorEnvelope
//	@Router		/videos/{id}/stream/cmaf/{asset} [get]
//	@Router		/videos/{id}/stream/cmaf/{asset} [head]
func (h *Handler) StreamAdaptiveAsset(c *gin.Context) {
	video, ok := h.ensureVideoPermission(c, c.Param("id"), false)
	if !ok {
		return
	}

	asset := c.Param("asset")
	h.serveAdaptiveAsset(c, video.StreamManifests, asset)
}

// DownloadVideo godoc
//
//	@Summary	Download a video file (original or transcoded quality)
//	@Tags		videos
//	@Produce	octet-stream
//	@Param		id		path	string	true	"Video ID"
//	@Param		quality	path	string	false	"Quality (e.g., 1080p, 720p, 480p, original)"
//	@Success	200	{string}	binary	"Video bytes"
//	@Failure	401	{object}	ErrorEnvelope
//	@Failure	403	{object}	ErrorEnvelope
//	@Failure	404	{object}	ErrorEnvelope
//	@Router		/videos/{id}/download [get]
//	@Router		/videos/{id}/download/{quality} [get]
func (h *Handler) DownloadVideo(c *gin.Context) {
	video, ok := h.ensureVideoPermission(c, c.Param("id"), false)
	if !ok {
		return
	}

	// Check if a quality parameter was provided
	quality := strings.TrimSpace(c.Param("quality"))

	// Default to original if no quality specified or "original" requested
	key := fmt.Sprintf("videos/%s/%s", video.TeamID, video.ID)

	// If quality is specified and not "original", look for transcoded version
	if quality != "" && quality != "original" {
		if video.TranscodedVersions != nil {
			if version, exists := video.TranscodedVersions[quality]; exists {
				// Use the transcoded version key
				key = version.Key
			} else {
				// Quality not found, return 404
				respondError(c, http.StatusNotFound, fmt.Sprintf("quality '%s' not available", quality))
				return
			}
		} else {
			// No transcoded versions available, return 404
			respondError(c, http.StatusNotFound, fmt.Sprintf("quality '%s' not available", quality))
			return
		}
	}

	// FALLBACK: Check if file exists at extracted key. If not, try appending .mp4 (LiveKit format).
	if _, err := h.Store.GetObjectSize(c.Request.Context(), key); err != nil {
		mp4Key := key + ".mp4"
		if _, err := h.Store.GetObjectSize(c.Request.Context(), mp4Key); err == nil {
			key = mp4Key
		}
	}

	filename := video.ID + ".mp4"
	if t := strings.TrimSpace(video.Title); t != "" {
		base := slugify(t)
		if base != "" {
			filename = base + ".mp4"
		}
	}
	h.sendStoredDownload(c, key, filename, "video/mp4")
}

func (h *Handler) streamStoredVideo(c *gin.Context, key, filename string) {
	rangeHeader := c.GetHeader("Range")

	// If no range header, stream the whole file
	if rangeHeader == "" {
		rc, size, lastMod, err := h.Store.Get(c.Request.Context(), key)
		if err != nil {
			slog.Warn("stream video: media not found", "key", key, "err", err)
			respondError(c, http.StatusNotFound, "video media not found")
			return
		}
		defer rc.Close()

		contentType := guessVideoContentType(filename)
		if lastMod != "" {
			c.Header("Last-Modified", lastMod)
		}
		c.Header("Accept-Ranges", "bytes")
		c.Header("Content-Type", contentType)
		c.Header("Content-Length", strconv.FormatInt(size, 10))
		c.Status(http.StatusOK)

		if c.Request.Method == http.MethodHead {
			return
		}

		if _, err := io.Copy(c.Writer, rc); err != nil {
			// Check if the error is due to client disconnecting (expected behavior)
			if errors.Is(err, syscall.EPIPE) || errors.Is(err, syscall.ECONNRESET) {
				return
			}
			slog.Warn("stream video: copy failed", "key", key, "err", err)
		}
		return
	}

	// Parse the range header
	rc, size, lastMod, err := h.Store.Get(c.Request.Context(), key)
	if err != nil {
		slog.Warn("stream video: media not found", "key", key, "err", err)
		respondError(c, http.StatusNotFound, "video media not found")
		return
	}

	start, end, err := parseByteRange(rangeHeader, size)
	if err != nil {
		rc.Close() // Clean up before error response
		c.Header("Accept-Ranges", "bytes")
		respondError(c, http.StatusRequestedRangeNotSatisfiable, "invalid range")
		return
	}

	contentLength := end - start + 1
	var reader io.Reader
	var finalRC io.ReadCloser

	// Check if the reader supports seeking (local files, S3)
	if seeker, ok := rc.(io.ReadSeeker); ok {
		if _, err := seeker.Seek(start, io.SeekStart); err != nil {
			rc.Close()
			slog.Warn("stream video: seek failed", "key", key, "err", err)
			respondError(c, http.StatusInternalServerError, "seek failed")
			return
		}
		reader = io.LimitReader(seeker, contentLength)
		finalRC = rc
	} else {
		// For GCS and other non-seekable stores, use GetRange
		rc.Close() // Close the full-file reader
		rangeRC, _, rangeMod, err := h.Store.GetRange(c.Request.Context(), key, start, contentLength)
		if err != nil {
			slog.Warn("stream video: range request failed", "key", key, "err", err)
			respondError(c, http.StatusInternalServerError, "range request failed")
			return
		}
		reader = rangeRC
		finalRC = rangeRC
		lastMod = rangeMod // Use the last modified from range request
	}
	defer finalRC.Close()

	contentType := guessVideoContentType(filename)
	if lastMod != "" {
		c.Header("Last-Modified", lastMod)
	}
	c.Header("Accept-Ranges", "bytes")
	c.Header("Content-Type", contentType)
	c.Header("Content-Length", strconv.FormatInt(contentLength, 10))
	c.Header("Content-Range", fmt.Sprintf("bytes %d-%d/%d", start, end, size))
	c.Status(http.StatusPartialContent)

	if c.Request.Method == http.MethodHead {
		return
	}

	if _, err := io.Copy(c.Writer, reader); err != nil {
		// Check if the error is due to client disconnecting (expected behavior)
		if errors.Is(err, syscall.EPIPE) || errors.Is(err, syscall.ECONNRESET) {
			return
		}
		slog.Warn("stream video: copy failed", "key", key, "err", err)
	}
}

func (h *Handler) sendStoredDownload(c *gin.Context, key, filename, contentType string) {
	rc, size, lastMod, err := h.Store.Get(c.Request.Context(), key)
	if err != nil {
		slog.Warn("download video: media not found", "key", key, "err", err)
		respondError(c, http.StatusNotFound, "video media not found")
		return
	}
	defer rc.Close()

	if lastMod != "" {
		c.Header("Last-Modified", lastMod)
	}
	c.Header("Content-Type", contentType)
	c.Header("Content-Disposition", fmt.Sprintf("attachment; filename=\"%s\"", filename))
	c.Header("Content-Length", strconv.FormatInt(size, 10))

	c.Status(http.StatusOK)
	if _, err := io.Copy(c.Writer, rc); err != nil {
		slog.Warn("download video: copy failed", "key", key, "err", err)
	}
}

func parseByteRange(header string, size int64) (int64, int64, error) {
	if size <= 0 {
		return 0, 0, fmt.Errorf("invalid size")
	}
	header = strings.TrimSpace(header)
	if !strings.HasPrefix(strings.ToLower(header), "bytes=") {
		return 0, 0, fmt.Errorf("unsupported range")
	}
	spec := strings.TrimSpace(strings.TrimPrefix(header, "bytes="))
	parts := strings.Split(spec, ",")
	if len(parts) == 0 {
		return 0, 0, fmt.Errorf("invalid range")
	}
	rangeSpec := strings.TrimSpace(parts[0])
	if rangeSpec == "" {
		return 0, 0, fmt.Errorf("invalid range")
	}
	segs := strings.Split(rangeSpec, "-")
	if len(segs) != 2 {
		return 0, 0, fmt.Errorf("invalid range")
	}
	var start, end int64
	var err error
	if segs[0] == "" {
		// suffix range
		length, err := strconv.ParseInt(segs[1], 10, 64)
		if err != nil || length <= 0 {
			return 0, 0, fmt.Errorf("invalid range")
		}
		if length > size {
			length = size
		}
		start = size - length
		end = size - 1
	} else {
		start, err = strconv.ParseInt(segs[0], 10, 64)
		if err != nil || start < 0 {
			return 0, 0, fmt.Errorf("invalid range")
		}
		if segs[1] == "" {
			end = size - 1
		} else {
			end, err = strconv.ParseInt(segs[1], 10, 64)
			if err != nil || end < start {
				return 0, 0, fmt.Errorf("invalid range")
			}
		}
	}
	if start >= size {
		return 0, 0, fmt.Errorf("range unsatisfied")
	}
	if end >= size {
		end = size - 1
	}
	return start, end, nil
}

func guessVideoContentType(filename string) string {
	ext := strings.ToLower(path.Ext(filename))
	switch ext {
	case ".m3u8":
		return "application/vnd.apple.mpegurl"
	case ".mpd":
		return "application/dash+xml"
	case ".m4s":
		return "video/iso.segment"
	case ".mp4":
		return "video/mp4"
	case ".webm":
		return "video/webm"
	case ".mov":
		return "video/quicktime"
	default:
		return "application/octet-stream"
	}
}

func (h *Handler) serveAdaptiveAsset(c *gin.Context, manifests *models.StreamManifests, assetParam string) {
	if manifests == nil || strings.TrimSpace(manifests.BaseKey) == "" {
		respondError(c, http.StatusNotFound, "adaptive streaming not available")
		return
	}

	normalized, err := sanitizeAdaptiveAssetPath(assetParam)
	if err != nil {
		respondError(c, http.StatusBadRequest, "invalid adaptive asset path")
		return
	}

	key := path.Join(manifests.BaseKey, normalized)
	filename := path.Base(normalized)
	h.streamStoredVideo(c, key, filename)
}

func sanitizeAdaptiveAssetPath(asset string) (string, error) {
	cleaned := strings.TrimSpace(strings.TrimPrefix(asset, "/"))
	cleaned = strings.ReplaceAll(cleaned, "\\", "/")
	if cleaned == "" {
		return "", fmt.Errorf("asset missing")
	}

	parts := strings.Split(cleaned, "/")
	for _, part := range parts {
		if part == "" || part == "." {
			continue
		}
		if part == ".." {
			return "", fmt.Errorf("path traversal detected")
		}
	}

	normalized := path.Clean(cleaned)
	if normalized == "." || normalized == "" {
		return "", fmt.Errorf("invalid asset path")
	}
	if !allowedAdaptiveExtension(normalized) {
		return "", fmt.Errorf("unsupported asset type")
	}
	return normalized, nil
}

func allowedAdaptiveExtension(name string) bool {
	ext := strings.ToLower(path.Ext(name))
	switch ext {
	case ".m3u8", ".mpd", ".m4s":
		return true
	default:
		return false
	}
}
