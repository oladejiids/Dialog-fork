package handlers

import (
	"net/http"
	"time"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

// GetCallChat returns the chat history for a specific call as Comments
// @Summary      Get Chat History
// @Description  Retrieves all chat messages for a call as Comments with commentType='chat'
// @Tags         Chat
// @Accept       json
// @Produce      json
// @Param        id   path      string  true  "Call ID"
// @Success      200  {array}   models.Comment
// @Failure      400  {object}  map[string]interface{}
// @Failure      404  {object}  map[string]interface{}
// @Router       /calls/{id}/chat [get]
func (h *Handler) GetCallChat(c *gin.Context) {
	callID := c.Param("id")
	if callID == "" {
		respondError(c, http.StatusBadRequest, "call ID required")
		return
	}

	call, err := resolveCallID(h.DB, callID)
	if err != nil {
		respondError(c, http.StatusNotFound, "call not found")
		return
	}

	var recording models.CallRecording
	if err := h.DB.Where("call_id = ?", call.ID).
		Where("video_id IS NOT NULL").
		First(&recording).Error; err != nil {
		c.JSON(http.StatusOK, []models.Comment{})
		return
	}

	if recording.VideoID == nil {
		c.JSON(http.StatusOK, []models.Comment{})
		return
	}

	var comments []models.Comment
	if err := h.DB.Where("video_id = ?", *recording.VideoID).
		Where("comment_type = ?", "chat").
		Preload("Author").
		Preload("ParentComment").
		Order("created_at ASC").
		Find(&comments).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "failed to fetch chat history")
		return
	}

	c.JSON(http.StatusOK, comments)
}

// PostCallChatMessage saves a new chat message as a Comment
// @Summary      Send Chat Message
// @Description  Saves a chat message to the database as a Comment with commentType='chat'
// @Tags         Chat
// @Accept       json
// @Produce      json
// @Param        id    path      string  true  "Call ID"
// @Param        body  body      object  true  "Message Content"
// @Success      200   {object}  models.Comment
// @Failure      400   {object}  map[string]interface{}
// @Router       /calls/{id}/chat [post]
func (h *Handler) PostCallChatMessage(c *gin.Context) {
	callID := c.Param("id")
	if callID == "" {
		respondError(c, http.StatusBadRequest, "call ID required")
		return
	}

	var req struct {
		ID        string     `json:"id"`
		Text      string     `json:"text"`
		ReplyToID *uuid.UUID `json:"replyToId"`
	}

	if err := c.ShouldBindJSON(&req); err != nil {
		respondError(c, http.StatusBadRequest, "invalid request body")
		return
	}

	if req.Text == "" {
		respondError(c, http.StatusBadRequest, "text cannot be empty")
		return
	}

	if len(req.Text) > 1000 {
		respondError(c, http.StatusBadRequest, "Message too long (max 1000 characters)")
		return
	}

	userIDStr, isAuthenticated := c.Get("user.subject")
	if !isAuthenticated {
		respondError(c, http.StatusUnauthorized, "Authentication required")
		return
	}

	userID, err := uuid.Parse(userIDStr.(string))
	if err != nil {
		respondError(c, http.StatusBadRequest, "Invalid user ID")
		return
	}

	call, err := resolveCallID(h.DB, callID)
	if err != nil {
		respondError(c, http.StatusNotFound, "call not found")
		return
	}

	var recording models.CallRecording
	recordingErr := h.DB.Where("call_id = ? AND status IN (?, ?)", call.ID, "processing", "completed").
		First(&recording).Error

	if recordingErr != nil {
		c.JSON(http.StatusOK, gin.H{
			"message": "Chat not saved - recording not active",
			"saved":   false,
		})
		return
	}

	if recording.VideoID == nil {
		respondError(c, http.StatusBadRequest, "Recording has no video ID")
		return
	}

	var videoTimestampSec *float64

	if recording.Status == "processing" {
		recordingStartTime := recording.CreatedAt
		secs := time.Since(recordingStartTime).Seconds()
		videoTimestampSec = &secs
	} else {
		videoTimestampSec = nil
	}

	commentID := uuid.New().String()
	if req.ID != "" {
		if parsedID, err := uuid.Parse(req.ID); err == nil {
			commentID = parsedID.String()
		}
	}

	comment := models.Comment{
		ID:           commentID,
		VideoID:      *recording.VideoID,
		AuthorID:     userID.String(),
		Text:         req.Text,
		TimestampSec: videoTimestampSec,
		CommentType:  "chat",
		CreatedAt:    time.Now().UTC(),
	}

	if req.ReplyToID != nil {
		replyIDStr := req.ReplyToID.String()
		comment.ParentCommentID = &replyIDStr
	}

	if err := h.DB.Create(&comment).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "failed to save comment")
		return
	}

	if err := h.DB.Preload("Author").First(&comment, "id = ?", comment.ID).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "failed to load comment")
		return
	}

	c.JSON(http.StatusOK, comment)
}
