package handlers

import (
	"net/http"

	"log/slog"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

var validBroadcastTypes = map[string]bool{
	"Decision": true,
	"Request":  true,
	"Idea":     true,
	"Question": true,
}

// ListBroadcasts returns team-scoped broadcast messages, paginated, newest first.
func (h *Handler) ListBroadcasts(c *gin.Context) {
	teamID := c.GetString("team.id")
	limit := parseLimit(c, 20, 100)
	offset := parseOffset(c)

	var total int64
	h.DB.Model(&models.BroadcastMessage{}).Where("team_id = ?", teamID).Count(&total)

	var messages []models.BroadcastMessage
	if err := h.DB.Where("team_id = ?", teamID).
		Order("created_at DESC").
		Limit(limit).Offset(offset).
		Find(&messages).Error; err != nil {
		slog.Error("failed to list broadcasts", "error", err)
		respondError(c, http.StatusInternalServerError, "failed to fetch broadcasts")
		return
	}

	c.JSON(http.StatusOK, gin.H{"items": messages, "total": total})
}

// CreateBroadcast creates a new broadcast message.
func (h *Handler) CreateBroadcast(c *gin.Context) {
	teamID := c.GetString("team.id")
	userID := currentUserID(c)

	var req struct {
		Content         string `json:"content" binding:"required"`
		Type            string `json:"type" binding:"required"`
		RelatedItem     string `json:"relatedItem"`
		RelatedItemIcon string `json:"relatedItemIcon"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		respondError(c, http.StatusBadRequest, "content and type are required")
		return
	}

	if !validBroadcastTypes[req.Type] {
		respondError(c, http.StatusBadRequest, "type must be Decision, Request, Idea, or Question")
		return
	}

	// Look up user for name and avatar
	var user models.User
	if err := h.DB.Where("id = ?", userID).First(&user).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "failed to look up user")
		return
	}

	var avatarUrl string
	if user.AvatarURL != nil {
		avatarUrl = *user.AvatarURL
	}
	cachedLinkPreviews, hasMissingLinkPreviews := h.resolveLinkPreviewsFromCache(c.Request.Context(), req.Content)

	msg := models.BroadcastMessage{
		TeamID:          teamID,
		AuthorID:        userID,
		AuthorName:      user.Name,
		AuthorAvatarUrl: avatarUrl,
		Content:         req.Content,
		LinkPreviews:    cachedLinkPreviews,
		Type:            models.BroadcastMessageType(req.Type),
		RelatedItem:     req.RelatedItem,
		RelatedItemIcon: req.RelatedItemIcon,
	}

	if err := h.DB.Create(&msg).Error; err != nil {
		slog.Error("failed to create broadcast", "error", err)
		respondError(c, http.StatusInternalServerError, "failed to create broadcast")
		return
	}

	if hasMissingLinkPreviews {
		h.asyncEnrichBroadcastMessageLinkPreviews(msg.ID.String(), msg.Content, msg.LinkPreviews)
	}

	c.JSON(http.StatusCreated, msg)
}

// GetBroadcast returns a single broadcast message with all its replies.
func (h *Handler) GetBroadcast(c *gin.Context) {
	teamID := c.GetString("team.id")
	id := c.Param("id")

	var msg models.BroadcastMessage
	if err := h.DB.Where("id = ? AND team_id = ?", id, teamID).
		Preload("Replies", func(db *gorm.DB) *gorm.DB {
			return db.Order("created_at ASC")
		}).
		First(&msg).Error; err != nil {
		if err == gorm.ErrRecordNotFound {
			respondError(c, http.StatusNotFound, "broadcast not found")
			return
		}
		slog.Error("failed to get broadcast", "error", err)
		respondError(c, http.StatusInternalServerError, "failed to get broadcast")
		return
	}

	c.JSON(http.StatusOK, msg)
}

// AddBroadcastReply adds a reply to a broadcast message.
func (h *Handler) AddBroadcastReply(c *gin.Context) {
	teamID := c.GetString("team.id")
	userID := currentUserID(c)
	broadcastID := c.Param("id")

	var req struct {
		Content string `json:"content" binding:"required"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		respondError(c, http.StatusBadRequest, "content is required")
		return
	}

	// Verify broadcast exists in team
	var msg models.BroadcastMessage
	if err := h.DB.Where("id = ? AND team_id = ?", broadcastID, teamID).First(&msg).Error; err != nil {
		if err == gorm.ErrRecordNotFound {
			respondError(c, http.StatusNotFound, "broadcast not found")
			return
		}
		respondError(c, http.StatusInternalServerError, "failed to verify broadcast")
		return
	}

	// Look up user
	var user models.User
	if err := h.DB.Where("id = ?", userID).First(&user).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "failed to look up user")
		return
	}

	var replyAvatar string
	if user.AvatarURL != nil {
		replyAvatar = *user.AvatarURL
	}
	cachedLinkPreviews, hasMissingLinkPreviews := h.resolveLinkPreviewsFromCache(c.Request.Context(), req.Content)

	reply := models.BroadcastReply{
		BroadcastID:     msg.ID,
		AuthorID:        userID,
		AuthorName:      user.Name,
		AuthorAvatarUrl: replyAvatar,
		Content:         req.Content,
		LinkPreviews:    cachedLinkPreviews,
	}

	// Create reply and increment count in a transaction
	if err := h.DB.Transaction(func(tx *gorm.DB) error {
		if err := tx.Create(&reply).Error; err != nil {
			return err
		}
		return tx.Model(&models.BroadcastMessage{}).
			Where("id = ?", msg.ID).
			UpdateColumn("reply_count", gorm.Expr("reply_count + 1")).Error
	}); err != nil {
		slog.Error("failed to add broadcast reply", "error", err)
		respondError(c, http.StatusInternalServerError, "failed to add reply")
		return
	}

	if hasMissingLinkPreviews {
		h.asyncEnrichBroadcastReplyLinkPreviews(reply.ID.String(), reply.Content, reply.LinkPreviews)
	}

	c.JSON(http.StatusCreated, reply)
}

// CloseBroadcast toggles the closed state of a broadcast message.
func (h *Handler) CloseBroadcast(c *gin.Context) {
	teamID := c.GetString("team.id")
	userID := currentUserID(c)
	broadcastID := c.Param("id")

	var req struct {
		IsClosed bool `json:"isClosed"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		respondError(c, http.StatusBadRequest, "isClosed is required")
		return
	}

	// Verify broadcast exists in team and user is author
	var msg models.BroadcastMessage
	if err := h.DB.Where("id = ? AND team_id = ?", broadcastID, teamID).First(&msg).Error; err != nil {
		if err == gorm.ErrRecordNotFound {
			respondError(c, http.StatusNotFound, "broadcast not found")
			return
		}
		respondError(c, http.StatusInternalServerError, "failed to verify broadcast")
		return
	}

	if msg.AuthorID != userID {
		respondError(c, http.StatusForbidden, "only the author can close a broadcast")
		return
	}

	if err := h.DB.Model(&msg).Update("is_closed", req.IsClosed).Error; err != nil {
		slog.Error("failed to close broadcast", "error", err)
		respondError(c, http.StatusInternalServerError, "failed to update broadcast")
		return
	}

	c.JSON(http.StatusOK, gin.H{"id": msg.ID, "isClosed": req.IsClosed})
}
