package handlers

import (
	"encoding/base64"
	"io"
	"net/http"
	"os"
	"path"
	"strings"
	"time"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

// GET /videos
func (h *Handler) ListVideos(c *gin.Context) {
	var items []models.Video
	limit := parseLimit(c, 50, 200)
	q := strings.TrimSpace(c.Query("q"))
	tx := h.DB.Limit(limit).Order("created_at DESC")
	if ps := strings.TrimSpace(c.Query("projectSlug")); ps != "" {
		tx = tx.Where("project_slug = ?", ps)
	}
	if q != "" {
		tx = tx.Where("LOWER(title) LIKE ?", "%"+strings.ToLower(q)+"%")
	}
	if f := parseTime(c, "from"); f != nil {
		tx = tx.Where("created_at >= ?", *f)
	}
	if t := parseTime(c, "to"); t != nil {
		tx = tx.Where("created_at <= ?", *t)
	}
	if err := tx.Find(&items).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}
	// Enrich with projectName and ensure thumbnailUrl is populated
	// Collect unique project slugs
	slugs := make(map[string]struct{}, len(items))
	for _, v := range items {
		if v.ProjectSlug != "" {
			slugs[v.ProjectSlug] = struct{}{}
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
		if err := h.DB.Select("slug", "name").Where("slug IN ?", in).Find(&ps).Error; err == nil {
			for _, p := range ps {
				names[p.Slug] = p.Name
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
		out = append(out, gin.H{
			"id":           v.ID,
			"title":        v.Title,
			"projectSlug":  v.ProjectSlug,
			"projectName":  names[v.ProjectSlug],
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

// GET /projects/:slug/videos
func (h *Handler) ListProjectVideos(c *gin.Context) {
	c.Request.URL.RawQuery = c.Request.URL.RawQuery + "&projectSlug=" + c.Param("slug")
	h.ListVideos(c)
}

// POST /videos - create video and initiate upload
func (h *Handler) CreateVideo(c *gin.Context) {
	var req struct {
		Title       string  `json:"title"`
		ProjectSlug string  `json:"projectSlug"`
		Description *string `json:"description"`
	}
	if err := c.ShouldBindJSON(&req); err != nil || strings.TrimSpace(req.Title) == "" || strings.TrimSpace(req.ProjectSlug) == "" {
		respondError(c, http.StatusBadRequest, "invalid request")
		return
	}
	v := models.Video{ID: uuid.NewString(), Title: strings.TrimSpace(req.Title), ProjectSlug: req.ProjectSlug, Description: req.Description, State: models.VideoStateProcessing}
	if err := h.DB.Create(&v).Error; err != nil {
		respondError(c, http.StatusBadRequest, "could not create video")
		return
	}
	c.JSON(http.StatusCreated, gin.H{
		"id":     v.ID,
		"state":  string(v.State),
		"upload": gin.H{"type": "multipart", "initiateUrl": "/api/videos/" + v.ID + "/uploads/multipart/initiate"},
	})
}

// GET /videos/:id
func (h *Handler) GetVideo(c *gin.Context) {
	var v models.Video
	if err := h.DB.First(&v, "id = ?", c.Param("id")).Error; err != nil {
		respondError(c, http.StatusNotFound, "video not found")
		return
	}
	// sources placeholders
	c.JSON(http.StatusOK, gin.H{
		"id": v.ID, "title": v.Title, "description": v.Description,
		"projectSlug": v.ProjectSlug, "state": string(v.State),
		"createdAt": v.CreatedAt, "updatedAt": v.UpdatedAt,
		"thumbnailUrl": "/api/videos/" + v.ID + "/thumbnail",
		"views":        v.Views, "comments": v.CommentsN, "shares": v.Shares,
		"metrics": gin.H{"views": v.Views, "comments": v.CommentsN, "shares": v.Shares},
		"sources": gin.H{"streamUrl": "/api/videos/" + v.ID + "/stream", "downloadUrl": "/api/videos/" + v.ID + "/download"},
	})
}

// PATCH /videos/:id
func (h *Handler) UpdateVideo(c *gin.Context) {
	var v models.Video
	if err := h.DB.First(&v, "id = ?", c.Param("id")).Error; err != nil {
		respondError(c, http.StatusNotFound, "video not found")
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
	if body.Title != nil {
		v.Title = *body.Title
	}
	if body.Description != nil {
		v.Description = body.Description
	}
	if body.ProjectSlug != nil {
		v.ProjectSlug = *body.ProjectSlug
	}
	if err := h.DB.Save(&v).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "update failed")
		return
	}
	h.GetVideo(c)
}

// DELETE /videos/:id
func (h *Handler) DeleteVideo(c *gin.Context) {
	if err := h.DB.Delete(&models.Video{}, "id = ?", c.Param("id")).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "delete failed")
		return
	}
	c.Status(http.StatusNoContent)
}

// Uploads multipart
func (h *Handler) InitiateMultipart(c *gin.Context) {
	c.JSON(http.StatusOK, gin.H{"uploadId": "mock-upload"})
}
func (h *Handler) MultipartParts(c *gin.Context) {
	var req struct {
		UploadId string `json:"uploadId"`
		Parts    []int  `json:"parts"`
	}
	if err := c.ShouldBindJSON(&req); err != nil || req.UploadId == "" || len(req.Parts) == 0 {
		respondError(c, http.StatusBadRequest, "invalid request")
		return
	}
	out := make([]gin.H, 0, len(req.Parts))
	for _, pn := range req.Parts {
		out = append(out, gin.H{"partNumber": pn, "url": "https://upload.mock/part", "headers": gin.H{"x-mock": "1"}})
	}
	c.JSON(http.StatusOK, gin.H{"parts": out})
}
func (h *Handler) CompleteMultipart(c *gin.Context) {
	var req struct {
		UploadId string `json:"uploadId"`
	}
	if err := c.ShouldBindJSON(&req); err != nil || req.UploadId == "" {
		respondError(c, http.StatusBadRequest, "invalid request")
		return
	}
	c.JSON(http.StatusOK, gin.H{"id": c.Param("id"), "state": string(models.VideoStateProcessing)})
}
func (h *Handler) AbortMultipart(c *gin.Context) { c.Status(http.StatusNoContent) }

// Status
func (h *Handler) VideoStatus(c *gin.Context) {
	c.JSON(http.StatusOK, gin.H{"id": c.Param("id"), "state": string(models.VideoStateProcessing), "progress": 0.0, "stage": "queued"})
}

// Views
func (h *Handler) RegisterView(c *gin.Context) { c.JSON(http.StatusAccepted, gin.H{"ack": true}) }

// Comments
func (h *Handler) ListComments(c *gin.Context) {
	var cs []models.Comment
	if err := h.DB.Where("video_id = ?", c.Param("id")).Order("created_at ASC").Find(&cs).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}
	out := make([]gin.H, 0, len(cs))
	for _, cm := range cs {
		out = append(out, gin.H{"id": cm.ID, "text": cm.Text, "createdAt": cm.CreatedAt, "user": gin.H{"id": cm.UserID}})
	}
	c.JSON(http.StatusOK, out)
}

func (h *Handler) AddComment(c *gin.Context) {
	var req struct {
		Text string `json:"text"`
	}
	if err := c.ShouldBindJSON(&req); err != nil || strings.TrimSpace(req.Text) == "" {
		respondError(c, http.StatusBadRequest, "invalid request")
		return
	}
	cm := models.Comment{ID: uuid.NewString(), VideoID: c.Param("id"), UserID: "", Text: strings.TrimSpace(req.Text), CreatedAt: time.Now().UTC()}
	if err := h.DB.Create(&cm).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}
	c.JSON(http.StatusCreated, gin.H{"id": cm.ID, "text": cm.Text, "createdAt": cm.CreatedAt, "user": gin.H{"id": cm.UserID}})
}

func (h *Handler) DeleteComment(c *gin.Context) {
	if err := h.DB.Delete(&models.Comment{}, "id = ? AND video_id = ?", c.Param("commentId"), c.Param("id")).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "delete failed")
		return
	}
	c.Status(http.StatusNoContent)
}

// Captions
func (h *Handler) ListCaptions(c *gin.Context) {
	var tracks []models.CaptionTrack
	if err := h.DB.Where("video_id = ?", c.Param("id")).Find(&tracks).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}
	c.JSON(http.StatusOK, tracks)
}

func (h *Handler) UploadCaption(c *gin.Context) {
	// Accept multipart file but don't persist yet
	_, _, err := c.Request.FormFile("file")
	if err != nil {
		respondError(c, http.StatusBadRequest, "missing file")
		return
	}
	lang := c.PostForm("lang")
	label := c.PostForm("label")
	tr := models.CaptionTrack{ID: uuid.NewString(), VideoID: c.Param("id"), Lang: lang}
	if label != "" {
		tr.Label = &label
	}
	url := "/public/captions/" + tr.ID + ".vtt"
	tr.URL = url
	if err := h.DB.Create(&tr).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}
	c.JSON(http.StatusCreated, tr)
}

func (h *Handler) DeleteCaption(c *gin.Context) {
	if err := h.DB.Delete(&models.CaptionTrack{}, "id = ? AND video_id = ?", c.Param("trackId"), c.Param("id")).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "delete failed")
		return
	}
	c.Status(http.StatusNoContent)
}

// Transcript
func (h *Handler) GetTranscript(c *gin.Context) {
	c.JSON(http.StatusOK, gin.H{"text": "", "segments": []gin.H{}})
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

// GET /videos/:id/thumbnail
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
