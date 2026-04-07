package handlers

import (
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"io"
	"mime"
	"net/http"
	"path"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/buckets"
	"github.com/IDS-Company/Ascents-Dialog/backend/internal/config"
	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/IDS-Company/Ascents-Dialog/backend/internal/sharelinks"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/gorm"
)

const (
	maxAttachmentSizeBytes  = 25 * 1024 * 1024
	maxAttachmentLinkPerReq = 5
	shareFileTokenTTL       = 5 * time.Minute
)

var blockedFileExtensions = map[string]bool{
	".bat":  true,
	".cmd":  true,
	".com":  true,
	".cpl":  true,
	".exe":  true,
	".js":   true,
	".jse":  true,
	".msi":  true,
	".ps1":  true,
	".psm1": true,
	".scr":  true,
	".sh":   true,
	".vbs":  true,
}

func isPreviewableMime(m string) bool {
	m = strings.ToLower(strings.TrimSpace(m))
	return strings.HasPrefix(m, "image/") ||
		strings.HasPrefix(m, "video/") ||
		strings.HasPrefix(m, "audio/") ||
		m == "application/pdf" ||
		strings.HasPrefix(m, "text/")
}

func sanitizeFileName(name string) string {
	trimmed := strings.TrimSpace(name)
	if trimmed == "" {
		return "file"
	}
	trimmed = strings.ReplaceAll(trimmed, "\\", "_")
	trimmed = strings.ReplaceAll(trimmed, "/", "_")
	trimmed = strings.ReplaceAll(trimmed, "..", "_")
	return trimmed
}

func validateAttachmentInput(name, mimeType string, size int64) error {
	if size <= 0 {
		return fmt.Errorf("size must be greater than zero")
	}
	if size > maxAttachmentSizeBytes {
		return fmt.Errorf("file exceeds 25MB limit")
	}
	ext := strings.ToLower(filepath.Ext(name))
	if blockedFileExtensions[ext] {
		return fmt.Errorf("file type is blocked")
	}
	if strings.TrimSpace(mimeType) == "" {
		return fmt.Errorf("mime type is required")
	}
	return nil
}

func (h *Handler) CreateFile(c *gin.Context) {
	var req struct {
		Name        string  `json:"name"`
		MimeType    string  `json:"mimeType"`
		SizeBytes   int64   `json:"sizeBytes"`
		ProjectSlug *string `json:"projectSlug"`
		Checksum    *string `json:"checksum"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		respondError(c, http.StatusBadRequest, "invalid request")
		return
	}

	name := sanitizeFileName(req.Name)
	mimeType := strings.TrimSpace(req.MimeType)
	if err := validateAttachmentInput(name, mimeType, req.SizeBytes); err != nil {
		respondError(c, http.StatusBadRequest, err.Error())
		return
	}

	teamID := c.GetString("team.id")
	userID := currentUserID(c)

	var projectSlugPtr *string
	if req.ProjectSlug != nil && strings.TrimSpace(*req.ProjectSlug) != "" {
		slug := strings.TrimSpace(*req.ProjectSlug)
		if _, ok := h.ensureProjectPermission(c, slug, false); !ok {
			return
		}
		projectSlugPtr = &slug
	}

	fileID := uuid.NewString()
	storageKey := path.Join("files", teamID, fileID, name)
	file := models.FileAsset{
		ID:          fileID,
		TeamID:      teamID,
		ProjectSlug: projectSlugPtr,
		Name:        name,
		MimeType:    mimeType,
		SizeBytes:   req.SizeBytes,
		StorageKey:  storageKey,
		Checksum:    req.Checksum,
		Previewable: isPreviewableMime(mimeType),
		State:       models.FileAssetStatePending,
		UploadedBy:  &userID,
	}

	if err := h.DB.Create(&file).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "failed to create file")
		return
	}

	c.JSON(http.StatusCreated, gin.H{
		"id":          file.ID,
		"name":        file.Name,
		"mimeType":    file.MimeType,
		"sizeBytes":   file.SizeBytes,
		"state":       file.State,
		"previewable": file.Previewable,
		"upload": gin.H{
			"type":        "multipart",
			"initiateUrl": h.apiURL("/files/" + file.ID + "/uploads/multipart/initiate"),
		},
	})
}

func (h *Handler) InitiateFileMultipart(c *gin.Context) {
	file, ok := h.ensureFileWritePermission(c, c.Param("id"))
	if !ok {
		return
	}
	uploadID, err := h.Store.InitiateMultipartUpload(c.Request.Context(), file.StorageKey)
	if err != nil {
		respondError(c, http.StatusInternalServerError, "failed to initiate upload")
		return
	}
	c.JSON(http.StatusOK, InitiateMultipartResponse{UploadID: uploadID})
}

func (h *Handler) FileMultipartParts(c *gin.Context) {
	file, ok := h.ensureFileWritePermission(c, c.Param("id"))
	if !ok {
		return
	}
	var req MultipartPartsRequest
	if err := c.ShouldBindJSON(&req); err != nil || req.UploadID == "" || len(req.Parts) == 0 {
		respondError(c, http.StatusBadRequest, "invalid request")
		return
	}
	partURLs, err := h.Store.GetMultipartUploadParts(c.Request.Context(), file.StorageKey, req.UploadID, req.Parts)
	if err != nil {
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

func (h *Handler) CompleteFileMultipart(c *gin.Context) {
	file, ok := h.ensureFileWritePermission(c, c.Param("id"))
	if !ok {
		return
	}
	var req CompleteMultipartRequest
	if err := c.ShouldBindJSON(&req); err != nil || req.UploadID == "" || len(req.Parts) == 0 {
		respondError(c, http.StatusBadRequest, "invalid request")
		return
	}
	parts := make([]buckets.PartInfo, 0, len(req.Parts))
	for _, p := range req.Parts {
		parts = append(parts, buckets.PartInfo{PartNumber: p.PartNumber, ETag: p.ETag})
	}
	if err := h.Store.CompleteMultipartUpload(c.Request.Context(), file.StorageKey, req.UploadID, parts); err != nil {
		respondError(c, http.StatusInternalServerError, "failed to complete upload")
		return
	}

	size, err := h.Store.GetObjectSize(c.Request.Context(), file.StorageKey)
	if err != nil {
		size = file.SizeBytes
	}
	updates := map[string]any{
		"state":      models.FileAssetStateReady,
		"size_bytes": size,
	}
	if err := h.DB.Model(&models.FileAsset{}).Where("id = ? AND team_id = ?", file.ID, c.GetString("team.id")).Updates(updates).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "failed to finalize file")
		return
	}
	c.JSON(http.StatusOK, gin.H{"id": file.ID, "state": models.FileAssetStateReady, "sizeBytes": size})
}

func (h *Handler) AbortFileMultipart(c *gin.Context) {
	file, ok := h.ensureFileWritePermission(c, c.Param("id"))
	if !ok {
		return
	}
	var req struct {
		UploadID string `json:"uploadId"`
	}
	if err := c.ShouldBindJSON(&req); err != nil || req.UploadID == "" {
		respondError(c, http.StatusBadRequest, "invalid request")
		return
	}
	if err := h.Store.AbortMultipartUpload(c.Request.Context(), file.StorageKey, req.UploadID); err != nil {
		respondError(c, http.StatusInternalServerError, "failed to abort upload")
		return
	}
	c.Status(http.StatusNoContent)
}

func (h *Handler) ListFiles(c *gin.Context) {
	teamID := c.GetString("team.id")
	limit := parseLimit(c, 50, 200)
	offset := parseOffset(c)
	projectFilterRaw := strings.TrimSpace(c.Query("project"))
	contextType := strings.TrimSpace(c.Query("contextType"))
	contextID := strings.TrimSpace(c.Query("contextId"))
	uploader := strings.TrimSpace(c.Query("uploader"))
	mimeType := strings.TrimSpace(c.Query("mime"))
	q := strings.TrimSpace(c.Query("q"))
	dateFrom := strings.TrimSpace(c.Query("dateFrom"))
	dateTo := strings.TrimSpace(c.Query("dateTo"))
	parseDate := func(value string, endOfDay bool) (time.Time, bool) {
		if value == "" {
			return time.Time{}, false
		}
		if parsed, err := time.Parse(time.RFC3339, value); err == nil {
			return parsed.UTC(), true
		}
		if parsed, err := time.Parse("2006-01-02", value); err == nil {
			if endOfDay {
				parsed = parsed.Add(23*time.Hour + 59*time.Minute + 59*time.Second)
			}
			return parsed.UTC(), true
		}
		return time.Time{}, false
	}

	parseCSV := func(value string) []string {
		if value == "" {
			return nil
		}
		seen := make(map[string]struct{})
		out := make([]string, 0, 8)
		for _, part := range strings.Split(value, ",") {
			trimmed := strings.TrimSpace(part)
			if trimmed == "" {
				continue
			}
			if _, exists := seen[trimmed]; exists {
				continue
			}
			seen[trimmed] = struct{}{}
			out = append(out, trimmed)
		}
		return out
	}

	accessibleSlugs, _, err := h.getUserAccessibleProjectSlugs(c)
	if err != nil {
		respondError(c, http.StatusInternalServerError, "permission check failed")
		return
	}
	accessibleSet := make(map[string]struct{}, len(accessibleSlugs))
	for _, slug := range accessibleSlugs {
		accessibleSet[slug] = struct{}{}
	}
	requestedProjects := parseCSV(projectFilterRaw)
	effectiveProjects := requestedProjects
	if len(effectiveProjects) == 0 {
		effectiveProjects = accessibleSlugs
	} else {
		for _, slug := range effectiveProjects {
			if _, ok := accessibleSet[slug]; !ok {
				respondError(c, http.StatusForbidden, "not a project member")
				return
			}
		}
	}

	if len(effectiveProjects) == 0 {
		c.JSON(http.StatusOK, gin.H{"items": []models.FileAsset{}, "total": 0, "limit": limit, "offset": offset})
		return
	}

	tx := h.DB.Model(&models.FileAsset{}).Where("team_id = ?", teamID).Order("created_at DESC")
	tx = tx.Where("project_slug IN ?", effectiveProjects)
	if uploader != "" {
		tx = tx.Where("uploaded_by = ?", uploader)
	}
	if mimeType != "" {
		tx = tx.Where("mime_type = ?", mimeType)
	}
	if q != "" {
		tx = tx.Where("LOWER(name) LIKE ?", "%"+strings.ToLower(q)+"%")
	}
	if from, ok := parseDate(dateFrom, false); ok {
		tx = tx.Where("created_at >= ?", from)
	}
	if to, ok := parseDate(dateTo, true); ok {
		tx = tx.Where("created_at <= ?", to)
	}
	if contextType != "" || contextID != "" {
		tx = tx.Joins("JOIN file_links fl ON fl.file_id = file_assets.id")
		if contextType != "" {
			tx = tx.Where("fl.context_type = ?", contextType)
		}
		if contextID != "" {
			tx = tx.Where("fl.context_id = ?", contextID)
		}
		tx = tx.Distinct()
	}

	var total int64
	if err := tx.Count(&total).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}

	var files []models.FileAsset
	if err := tx.Limit(limit).Offset(offset).Find(&files).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}
	c.JSON(http.StatusOK, gin.H{"items": files, "total": total, "limit": limit, "offset": offset})
}

func (h *Handler) DeleteFile(c *gin.Context) {
	file, ok := h.ensureFileWritePermission(c, c.Param("id"))
	if !ok {
		return
	}

	if err := h.Store.Delete(c.Request.Context(), file.StorageKey); err != nil {
		// Keep going so metadata does not remain orphaned if object already missing.
	}

	if err := h.DB.Where("id = ? AND team_id = ?", file.ID, c.GetString("team.id")).Delete(&models.FileAsset{}).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "failed to delete file")
		return
	}
	c.Status(http.StatusNoContent)
}

func (h *Handler) GetFileLinks(c *gin.Context) {
	file, ok := h.ensureFileReadPermission(c, c.Param("id"))
	if !ok {
		return
	}
	type linkDetail struct {
		ID          string    `json:"id"`
		ContextType string    `json:"contextType"`
		ContextID   string    `json:"contextId"`
		Caption     *string   `json:"caption,omitempty"`
		CreatedAt   time.Time `json:"createdAt"`
		ViewPath    string    `json:"viewPath,omitempty"`
		ViewLabel   string    `json:"viewLabel,omitempty"`
		ProjectSlug *string   `json:"projectSlug,omitempty"`
	}

	var links []models.FileLink
	if err := h.DB.Where("file_id = ?", file.ID).Order("created_at DESC").Find(&links).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "failed to load file links")
		return
	}

	out := make([]linkDetail, 0, len(links))
	for _, link := range links {
		detail := linkDetail{
			ID:          link.ID,
			ContextType: link.ContextType,
			ContextID:   link.ContextID,
			Caption:     link.Caption,
			CreatedAt:   link.CreatedAt,
		}

		switch link.ContextType {
		case "project":
			detail.ViewPath = "/projects/" + link.ContextID
			detail.ViewLabel = "Project"
			detail.ProjectSlug = &link.ContextID
		case "project_spec":
			detail.ViewPath = "/projects/" + link.ContextID + "/spec"
			detail.ViewLabel = "Spec Workspace"
			detail.ProjectSlug = &link.ContextID
		case "task":
			var task models.Task
			if err := h.DB.Select("project_slug, number").First(&task, "id = ? AND team_id = ?", link.ContextID, c.GetString("team.id")).Error; err == nil {
				num := strconv.FormatInt(task.Number, 10)
				detail.ViewPath = "/tasks/" + task.ProjectSlug + "/" + num
				detail.ViewLabel = "Task"
				detail.ProjectSlug = &task.ProjectSlug
			}
		case "task_comment":
			var activity models.TaskActivity
			if err := h.DB.Select("task_id").First(&activity, "id = ?", link.ContextID).Error; err == nil {
				var task models.Task
				if err := h.DB.Select("project_slug, number").First(&task, "id = ? AND team_id = ?", activity.TaskID, c.GetString("team.id")).Error; err == nil {
					num := strconv.FormatInt(task.Number, 10)
					detail.ViewPath = "/tasks/" + task.ProjectSlug + "/" + num
					detail.ViewLabel = "Task Comment"
					detail.ProjectSlug = &task.ProjectSlug
				}
			}
		case "broadcast":
			detail.ViewPath = "/"
			detail.ViewLabel = "Broadcast"
		case "broadcast_reply":
			detail.ViewPath = "/"
			detail.ViewLabel = "Broadcast Reply"
		case "call", "meeting", "call_chat":
			detail.ViewPath = "/live-call/" + link.ContextID
			detail.ViewLabel = "Meeting"
		case "video":
			var video models.Video
			if err := h.DB.Select("id, project_slug").First(&video, "id = ? AND team_id = ?", link.ContextID, c.GetString("team.id")).Error; err == nil {
				detail.ViewPath = "/projects/" + video.ProjectSlug + "/" + video.ID
				detail.ViewLabel = "Video"
				detail.ProjectSlug = &video.ProjectSlug
			}
		}

		out = append(out, detail)
	}

	c.JSON(http.StatusOK, gin.H{"items": out})
}

func (h *Handler) GetFile(c *gin.Context) {
	file, ok := h.ensureFileReadPermission(c, c.Param("id"))
	if !ok {
		return
	}
	c.JSON(http.StatusOK, file)
}

func (h *Handler) DownloadFile(c *gin.Context) {
	file, ok := h.ensureFileReadPermission(c, c.Param("id"))
	if !ok {
		return
	}
	h.sendStoredDownload(c, file.StorageKey, file.Name, file.MimeType)
}

func (h *Handler) PreviewFile(c *gin.Context) {
	file, ok := h.ensureFileReadPermission(c, c.Param("id"))
	if !ok {
		return
	}
	if !file.Previewable {
		respondError(c, http.StatusBadRequest, "preview is not available for this file type")
		return
	}
	rc, size, lastMod, err := h.Store.Get(c.Request.Context(), file.StorageKey)
	if err != nil {
		respondError(c, http.StatusNotFound, "file content not found")
		return
	}
	defer rc.Close()
	if lastMod != "" {
		c.Header("Last-Modified", lastMod)
	}
	c.Header("Content-Type", file.MimeType)
	c.Header("Content-Disposition", fmt.Sprintf("inline; filename=\"%s\"", file.Name))
	c.Header("Content-Length", strconv.FormatInt(size, 10))
	c.Status(http.StatusOK)
	if _, err := io.Copy(c.Writer, rc); err != nil {
		return
	}
}

func (h *Handler) AddContextFiles(c *gin.Context) {
	contextType := strings.TrimSpace(c.Param("type"))
	contextID := strings.TrimSpace(c.Param("id"))
	projectSlug, ok := h.ensureContextPermission(c, contextType, contextID)
	if !ok {
		return
	}

	var req struct {
		FileIDs []string `json:"fileIds"`
		Caption *string  `json:"caption"`
	}
	if err := c.ShouldBindJSON(&req); err != nil || len(req.FileIDs) == 0 {
		respondError(c, http.StatusBadRequest, "invalid request")
		return
	}
	if len(req.FileIDs) > maxAttachmentLinkPerReq {
		respondError(c, http.StatusBadRequest, "max 5 files per action")
		return
	}

	teamID := c.GetString("team.id")
	userID := currentUserID(c)
	created := make([]models.FileLink, 0, len(req.FileIDs))
	err := h.DB.Transaction(func(tx *gorm.DB) error {
		for _, fileID := range req.FileIDs {
			var file models.FileAsset
			if err := tx.First(&file, "id = ? AND team_id = ?", fileID, teamID).Error; err != nil {
				return fmt.Errorf("file not found: %s", fileID)
			}
			if projectSlug != nil && file.ProjectSlug != nil && *projectSlug != *file.ProjectSlug {
				return fmt.Errorf("file project mismatch")
			}
			link := models.FileLink{
				ID:          uuid.NewString(),
				FileID:      file.ID,
				ContextType: contextType,
				ContextID:   contextID,
				AttachedBy:  &userID,
				Caption:     req.Caption,
			}
			if err := tx.Where("file_id = ? AND context_type = ? AND context_id = ?", file.ID, contextType, contextID).FirstOrCreate(&link).Error; err != nil {
				return err
			}
			created = append(created, link)
		}
		return nil
	})
	if err != nil {
		respondError(c, http.StatusBadRequest, err.Error())
		return
	}
	c.JSON(http.StatusCreated, gin.H{"items": created})
}

func (h *Handler) ListContextFiles(c *gin.Context) {
	contextType := strings.TrimSpace(c.Param("type"))
	contextID := strings.TrimSpace(c.Param("id"))
	_, ok := h.ensureContextPermission(c, contextType, contextID)
	if !ok {
		return
	}
	type item struct {
		models.FileLink
		File models.FileAsset `json:"file"`
	}
	var links []models.FileLink
	if err := h.DB.Preload("File").Where("context_type = ? AND context_id = ?", contextType, contextID).Order("created_at DESC").Find(&links).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}
	out := make([]item, 0, len(links))
	for _, link := range links {
		out = append(out, item{FileLink: link, File: link.File})
	}
	c.JSON(http.StatusOK, gin.H{"items": out})
}

func (h *Handler) RemoveContextFile(c *gin.Context) {
	contextType := strings.TrimSpace(c.Param("type"))
	contextID := strings.TrimSpace(c.Param("id"))
	fileID := strings.TrimSpace(c.Param("fileId"))
	_, ok := h.ensureContextPermission(c, contextType, contextID)
	if !ok {
		return
	}
	if err := h.DB.Where("context_type = ? AND context_id = ? AND file_id = ?", contextType, contextID, fileID).Delete(&models.FileLink{}).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}
	c.Status(http.StatusNoContent)
}

func (h *Handler) ShareFileAccess(c *gin.Context) {
	shareID := strings.TrimSpace(c.Param("id"))
	fileID := strings.TrimSpace(c.Param("fileId"))
	sl, err := sharelinks.Resolve(c, h.DB, shareID)
	if err != nil {
		respondError(c, http.StatusNotFound, "share link not found")
		return
	}

	var file models.FileAsset
	if err := h.DB.First(&file, "id = ? AND team_id = ?", fileID, sl.TeamID).Error; err != nil {
		respondError(c, http.StatusNotFound, "file not found")
		return
	}

	if !h.canShareLinkAccessFile(sl, fileID) {
		respondError(c, http.StatusForbidden, "file is not available in this share context")
		return
	}

	token := strings.TrimSpace(c.Query("token"))
	if token == "" {
		tokenValue, expiresAt, err := h.issueFileShareToken(sl.ID, fileID)
		if err != nil {
			respondError(c, http.StatusInternalServerError, "failed to issue token")
			return
		}
		url := c.Request.URL.Path + "?token=" + tokenValue
		if strings.EqualFold(c.Query("download"), "1") {
			url += "&download=1"
		}
		c.JSON(http.StatusOK, gin.H{
			"downloadUrl": h.apiURL(url),
			"expiresAt":   expiresAt.Format(time.RFC3339),
		})
		return
	}

	if ok := h.validateFileShareToken(sl.ID, fileID, token); !ok {
		respondError(c, http.StatusUnauthorized, "invalid or expired token")
		return
	}

	disposition := "inline"
	if strings.EqualFold(c.Query("download"), "1") || !file.Previewable {
		disposition = "attachment"
	}

	rc, size, lastMod, err := h.Store.Get(c.Request.Context(), file.StorageKey)
	if err != nil {
		respondError(c, http.StatusNotFound, "file content not found")
		return
	}
	defer rc.Close()

	if lastMod != "" {
		c.Header("Last-Modified", lastMod)
	}
	c.Header("Content-Type", file.MimeType)
	c.Header("Content-Disposition", fmt.Sprintf("%s; filename=\"%s\"", disposition, file.Name))
	c.Header("Content-Length", strconv.FormatInt(size, 10))
	c.Status(http.StatusOK)
	_, _ = io.Copy(c.Writer, rc)
}

func (h *Handler) ensureFileReadPermission(c *gin.Context, fileID string) (*models.FileAsset, bool) {
	teamID := c.GetString("team.id")
	var file models.FileAsset
	if err := h.DB.First(&file, "id = ? AND team_id = ?", fileID, teamID).Error; err != nil {
		respondError(c, http.StatusNotFound, "file not found")
		return nil, false
	}
	return &file, true
}

func (h *Handler) ensureFileWritePermission(c *gin.Context, fileID string) (*models.FileAsset, bool) {
	file, ok := h.ensureFileReadPermission(c, fileID)
	if !ok {
		return nil, false
	}
	userID := currentUserID(c)
	if file.UploadedBy != nil && *file.UploadedBy != userID && !config.IsSuperAdmin(userID) {
		respondError(c, http.StatusForbidden, "only uploader can modify this file")
		return nil, false
	}
	return file, true
}

func (h *Handler) ensureContextPermission(c *gin.Context, contextType, contextID string) (*string, bool) {
	switch contextType {
	case "project", "project_spec":
		if _, ok := h.ensureProjectPermission(c, contextID, false); !ok {
			return nil, false
		}
		return &contextID, true
	case "task":
		var task models.Task
		if err := h.DB.First(&task, "id = ? AND team_id = ?", contextID, c.GetString("team.id")).Error; err != nil {
			respondError(c, http.StatusNotFound, "task not found")
			return nil, false
		}
		if _, ok := h.ensureProjectPermission(c, task.ProjectSlug, false); !ok {
			return nil, false
		}
		return &task.ProjectSlug, true
	case "task_comment":
		var activity models.TaskActivity
		if err := h.DB.First(&activity, "id = ?", contextID).Error; err != nil {
			respondError(c, http.StatusNotFound, "task activity not found")
			return nil, false
		}
		var task models.Task
		if err := h.DB.First(&task, "id = ? AND team_id = ?", activity.TaskID, c.GetString("team.id")).Error; err != nil {
			respondError(c, http.StatusNotFound, "task not found")
			return nil, false
		}
		if _, ok := h.ensureProjectPermission(c, task.ProjectSlug, false); !ok {
			return nil, false
		}
		return &task.ProjectSlug, true
	case "broadcast":
		var msg models.BroadcastMessage
		if err := h.DB.First(&msg, "id = ? AND team_id = ?", contextID, c.GetString("team.id")).Error; err != nil {
			respondError(c, http.StatusNotFound, "broadcast not found")
			return nil, false
		}
		return nil, true
	case "broadcast_reply":
		var reply models.BroadcastReply
		if err := h.DB.First(&reply, "id = ?", contextID).Error; err != nil {
			respondError(c, http.StatusNotFound, "broadcast reply not found")
			return nil, false
		}
		var msg models.BroadcastMessage
		if err := h.DB.First(&msg, "id = ? AND team_id = ?", reply.BroadcastID, c.GetString("team.id")).Error; err != nil {
			respondError(c, http.StatusNotFound, "broadcast not found")
			return nil, false
		}
		return nil, true
	case "call", "meeting", "call_chat":
		call, err := resolveCallID(h.DB, contextID)
		if err != nil {
			respondError(c, http.StatusNotFound, "call not found")
			return nil, false
		}
		if call.TeamID != nil && call.TeamID.String() != c.GetString("team.id") {
			respondError(c, http.StatusForbidden, "forbidden")
			return nil, false
		}
		projectSlug := strings.TrimSpace(call.ProjectSlug)
		if projectSlug != "" {
			if _, ok := h.ensureProjectPermission(c, projectSlug, false); !ok {
				return nil, false
			}
			return &projectSlug, true
		}
		return nil, true
	case "video":
		video, ok := h.ensureVideoPermission(c, contextID, false)
		if !ok {
			return nil, false
		}
		return &video.ProjectSlug, true
	default:
		respondError(c, http.StatusBadRequest, "unsupported context type")
		return nil, false
	}
}

func (h *Handler) canShareLinkAccessFile(sl *models.ShareLink, fileID string) bool {
	var count int64
	switch sl.ResourceType {
	case "project":
		h.DB.Model(&models.FileLink{}).Where("file_id = ? AND context_type IN ? AND context_id = ?", fileID, []string{"project", "project_spec"}, sl.ResourceID).Count(&count)
		return count > 0
	case "call":
		h.DB.Model(&models.FileLink{}).Where("file_id = ? AND context_type IN ? AND context_id = ?", fileID, []string{"call", "meeting", "call_chat"}, sl.ResourceID).Count(&count)
		return count > 0
	case "video":
		h.DB.Model(&models.FileLink{}).Where("file_id = ? AND context_type = ? AND context_id = ?", fileID, "video", sl.ResourceID).Count(&count)
		return count > 0
	default:
		return false
	}
}

func (h *Handler) issueFileShareToken(shareID, fileID string) (string, time.Time, error) {
	buf := make([]byte, 16)
	if _, err := rand.Read(buf); err != nil {
		return "", time.Time{}, err
	}
	tokenValue := hex.EncodeToString(buf)
	expiresAt := time.Now().UTC().Add(shareFileTokenTTL)
	token := models.FileShareToken{
		ID:        uuid.NewString(),
		ShareID:   shareID,
		FileID:    fileID,
		Token:     tokenValue,
		ExpiresAt: expiresAt,
	}
	if err := h.DB.Create(&token).Error; err != nil {
		return "", time.Time{}, err
	}
	return tokenValue, expiresAt, nil
}

func (h *Handler) validateFileShareToken(shareID, fileID, tokenValue string) bool {
	var token models.FileShareToken
	if err := h.DB.First(&token, "share_id = ? AND file_id = ? AND token = ? AND expires_at > ?", shareID, fileID, tokenValue, time.Now().UTC()).Error; err != nil {
		return false
	}
	now := time.Now().UTC()
	h.DB.Model(&models.FileShareToken{}).Where("id = ?", token.ID).Update("used_at", &now)
	return true
}

func guessMimeTypeFromName(name, fallback string) string {
	m := strings.TrimSpace(fallback)
	if m != "" {
		return m
	}
	ext := strings.ToLower(filepath.Ext(name))
	if ext == "" {
		return "application/octet-stream"
	}
	if detected := mime.TypeByExtension(ext); detected != "" {
		return detected
	}
	return "application/octet-stream"
}
