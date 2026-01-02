package handlers

import (
	"net/http"
	"time"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

// GetCallChat returns the chat history for a specific call
// @Summary      Get Chat History
// @Description  Retrieves all chat messages for a call
// @Tags         Chat
// @Accept       json
// @Produce      json
// @Param        id   path      string  true  "Call ID"
// @Success      200  {array}   models.ChatMessage
// @Failure      400  {object}  map[string]interface{}
// @Failure      404  {object}  map[string]interface{}
// @Router       /calls/{id}/chat [get]
func (h *Handler) GetCallChat(c *gin.Context) {
	callID := c.Param("id")
	if callID == "" {
		respondError(c, http.StatusBadRequest, "call ID required")
		return
	}

	// Verify call exists and resolve ID
	call, err := resolveCallID(h.DB, callID)
	if err != nil {
		respondError(c, http.StatusNotFound, "call not found")
		return
	}
	// Use resolved UUID for message query
	callID = call.ID.String()

	// Fetch messages with preloaded ReplyTo
	var messages []models.ChatMessage
	if err := h.DB.Where("call_id = ?", callID).
		Preload("ReplyTo").
		Order("created_at asc").
		Find(&messages).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "failed to fetch chat history")
		return
	}

	c.JSON(http.StatusOK, messages)
}

// PostCallChatMessage saves a new chat message
// @Summary      Send Chat Message
// @Description  Saves a chat message to the database
// @Tags         Chat
// @Accept       json
// @Produce      json
// @Param        id    path      string  true  "Call ID"
// @Param        body  body      object  true  "Message Content"
// @Success      200   {object}  models.ChatMessage
// @Failure      400   {object}  map[string]interface{}
// @Router       /calls/{id}/chat [post]
func (h *Handler) PostCallChatMessage(c *gin.Context) {
	callID := c.Param("id")
	if callID == "" {
		respondError(c, http.StatusBadRequest, "call ID required")
		return
	}

	var req struct {
		ID                 string     `json:"id"`
		Text               string     `json:"text"`
		ReplyToID          *uuid.UUID `json:"replyToId"`
		SenderNameOverride string     `json:"senderName"`
	}

	if err := c.ShouldBindJSON(&req); err != nil {
		respondError(c, http.StatusBadRequest, "invalid request body")
		return
	}

	if req.Text == "" {
		respondError(c, http.StatusBadRequest, "text cannot be empty")
		return
	}

	userIDStr, isAuthenticated := c.Get("user.subject")
	if !isAuthenticated {
		respondError(c, http.StatusUnauthorized, "Authentication required")
		return
	}

	if len(req.Text) > 1000 {
		respondError(c, http.StatusBadRequest, "Message too long (max 1000 characters)")
		return
	}

	var userID *uuid.UUID
	var senderName string
	var senderIdentity string

	if userIDStrVal, ok := userIDStr.(string); ok {
		uID, err := uuid.Parse(userIDStrVal)
		if err == nil {
			userID = &uID
			var user models.User
			if err := h.DB.First(&user, "id = ?", uID).Error; err == nil {
				senderName = user.Name
				senderIdentity = user.ID
			} else {
				senderName = "User"
				senderIdentity = uID.String()
			}
		}
	}

	if req.SenderNameOverride != "" {
		senderName = req.SenderNameOverride
	}

	// Resolve call ID
	call, err := resolveCallID(h.DB, callID)
	if err != nil {
		respondError(c, http.StatusNotFound, "call not found")
		return
	}
	parsedCallID := call.ID

	var messageID uuid.UUID
	if req.ID != "" {
		if parsedID, err := uuid.Parse(req.ID); err == nil {
			messageID = parsedID
		}
	}

	msg := models.ChatMessage{
		CallID:         parsedCallID,
		UserID:         userID,
		SenderName:     senderName,
		SenderIdentity: senderIdentity,
		Text:           req.Text,
		ReplyToID:      req.ReplyToID,
		CreatedAt:      time.Now(),
	}
	if messageID != uuid.Nil {
		msg.ID = messageID
	}

	if err := h.DB.Create(&msg).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "failed to save message")
		return
	}

	c.JSON(http.StatusOK, msg)
}
