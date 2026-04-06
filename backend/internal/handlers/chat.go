package handlers

import (
	"fmt"
	"log/slog"
	"net/http"
	"sort"
	"time"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/gorm"
)

func truncateString(s string, maxLen int) string {
	if len(s) <= maxLen {
		return s
	}
	return s[:maxLen] + "..."
}

func countByType(comments []models.Comment, commentType string) int {
	count := 0
	for _, c := range comments {
		if c.CommentType == commentType {
			count++
		}
	}
	return count
}

func min(a, b int) int {
	if a < b {
		return a
	}
	return b
}

// GetCallChat returns the chat history for a specific call as Comments
// @Summary      Get Chat History
// @Description  Retrieves all chat messages and transcript segments for a call as Comments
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
		Preload("TranscriptSegment").
		Order("created_at ASC").
		Find(&comments).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "failed to fetch chat history")
		return
	}

	var transcript models.Transcript
	if err := h.DB.Where("call_id = ?", call.ID).
		Preload("Segments", func(db *gorm.DB) *gorm.DB {
			return db.Order("sequence_number ASC")
		}).
		First(&transcript).Error; err == nil {
		slog.Debug("Loading transcript segments",
			"call_id", call.ID,
			"segment_count", len(transcript.Segments),
		)
		for _, segment := range transcript.Segments {
			mappedComment := h.transcriptSegmentToComment(&segment, *recording.VideoID)

			if segment.UserID != nil && mappedComment.Author.ID == "" {
				var user models.User
				if err := h.DB.First(&user, "id = ?", segment.UserID).Error; err == nil {
					mappedComment.Author = user
				}
			}

			slog.Debug("Mapped transcript segment to comment",
				"segment_id", segment.ID,
				"comment_id", mappedComment.ID,
				"text", truncateString(segment.Text, 30),
				"timestamp_sec", mappedComment.TimestampSec,
				"created_at", segment.CreatedAt,
			)

			comments = append(comments, mappedComment)
		}
	} else {
		slog.Debug("No transcript found for call", "call_id", call.ID, "error", err)
	}

	slog.Debug("Before sorting",
		"total_comments", len(comments),
		"chat_count", countByType(comments, "chat"),
		"transcript_count", countByType(comments, "transcript"),
	)

	sort.Slice(comments, func(i, j int) bool {
		// Sort strictly by CreatedAt (when created) for all message types
		// This ensures chronological order regardless of type (chat, transcript, reply)
		timeI := float64(comments[i].CreatedAt.Unix())
		timeJ := float64(comments[j].CreatedAt.Unix())

		// Debug logging for sorting issues
		if timeI > 0 && timeJ > 0 {
			diff := timeI - timeJ
			if diff < 0 && diff > -10 || diff > 0 && diff < 10 {
				slog.Debug("Chat sorting comparison",
					"i_id", comments[i].ID,
					"i_type", comments[i].CommentType,
					"i_time", timeI,
					"i_text", truncateString(comments[i].Text, 30),
					"j_id", comments[j].ID,
					"j_type", comments[j].CommentType,
					"j_time", timeJ,
					"j_text", truncateString(comments[j].Text, 30),
					"diff", diff,
					"result", timeI < timeJ,
				)
			}
		}

		return timeI < timeJ
	})

	slog.Debug("After sorting",
		"total_comments", len(comments),
		"first_5", comments[:min(5, len(comments))],
	)

	c.JSON(http.StatusOK, comments)
}

func (h *Handler) transcriptSegmentToComment(segment *models.TranscriptSegment, videoID string) models.Comment {
	timestampSec := float64(segment.StartTimeMs) / 1000.0

	var authorID string
	var author models.User

	if segment.UserID != nil {
		authorID = segment.UserID.String()
	} else {
		authorID = "00000000-0000-0000-0000-000000000000"
		if segment.SpeakerName != nil {
			author = models.User{
				ID:   authorID,
				Name: *segment.SpeakerName,
			}
		}
	}

	comment := models.Comment{
		ID:           fmt.Sprintf("transcript-%s", segment.ID.String()),
		VideoID:      videoID,
		AuthorID:     authorID,
		Text:         segment.Text,
		TimestampSec: &timestampSec,
		CommentType:  "transcript",
		CreatedAt:    segment.CreatedAt,
	}

	if author.ID != "" {
		comment.Author = author
	}

	return comment
}

// PostCallChatMessage saves a new chat message as a Comment
// @Summary      Send Chat Message
// @Description  Saves a chat message to the database as a Comment with commentType='chat'. Can reply to regular chat messages or transcript segments.
// @Tags         Chat
// @Accept       json
// @Produce      json
// @Param        id    path      string  true  "Call ID"
// @Param        body  body      object  true  "Message Content (text, replyToId, replyToTranscriptId)"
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
		ID                  string     `json:"id"`
		Text                string     `json:"text"`
		ReplyToID           *uuid.UUID `json:"replyToId"`
		ReplyToTranscriptID *uuid.UUID `json:"replyToTranscriptId"`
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
	recordingErr := h.DB.Where("call_id = ? AND status = ?", call.ID, "processing").
		Order("created_at DESC").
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

	recordingStartTime := recording.CreatedAt
	secs := time.Since(recordingStartTime).Seconds()
	videoTimestampSec = &secs

	commentID := uuid.New().String()
	if req.ID != "" {
		if parsedID, err := uuid.Parse(req.ID); err == nil {
			commentID = parsedID.String()
		}
	}

	if req.ReplyToID != nil && req.ReplyToTranscriptID != nil {
		respondError(c, http.StatusBadRequest, "cannot reply to both comment and transcript")
		return
	}

	cachedLinkPreviews, hasMissingLinkPreviews := h.resolveLinkPreviewsFromCache(c.Request.Context(), req.Text)

	comment := models.Comment{
		ID:           commentID,
		VideoID:      *recording.VideoID,
		AuthorID:     userID.String(),
		Text:         req.Text,
		LinkPreviews: cachedLinkPreviews,
		TimestampSec: videoTimestampSec,
		CommentType:  "chat",
		CreatedAt:    time.Now().UTC(),
	}

	if req.ReplyToID != nil {
		var parentComment models.Comment
		if err := h.DB.Where("id = ?", req.ReplyToID.String()).
			Where("video_id = ?", *recording.VideoID).
			First(&parentComment).Error; err != nil {
			respondError(c, http.StatusBadRequest, "parent comment not found")
			return
		}

		replyIDStr := req.ReplyToID.String()
		comment.ParentCommentID = &replyIDStr
	}

	if req.ReplyToTranscriptID != nil {
		var segment models.TranscriptSegment
		if err := h.DB.Where("id = ?", req.ReplyToTranscriptID).
			Where("call_id = ?", call.ID).
			First(&segment).Error; err != nil {
			respondError(c, http.StatusBadRequest, "transcript segment not found")
			return
		}

		comment.TranscriptSegmentID = req.ReplyToTranscriptID

		virtualParentID := fmt.Sprintf("transcript-%s", segment.ID.String())
		comment.ParentCommentID = &virtualParentID

		// Don't override timestamp - replies should be sorted by when they were created, not when the transcript was spoken
	}

	if err := h.DB.Create(&comment).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "failed to save comment")
		return
	}

	slog.Debug("Chat message created",
		"comment_id", comment.ID,
		"comment_type", comment.CommentType,
		"text", truncateString(comment.Text, 30),
		"timestamp_sec", comment.TimestampSec,
		"created_at", comment.CreatedAt,
		"parent_comment_id", comment.ParentCommentID,
		"transcript_segment_id", comment.TranscriptSegmentID,
	)

	query := h.DB.Preload("Author").Preload("ParentComment")
	if comment.TranscriptSegmentID != nil {
		query = query.Preload("TranscriptSegment")
	}
	if err := query.First(&comment, "id = ?", comment.ID).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "failed to load comment")
		return
	}

	if hasMissingLinkPreviews {
		h.asyncEnrichCommentLinkPreviews(comment.ID, comment.Text, comment.LinkPreviews)
	}

	c.JSON(http.StatusOK, comment)
}
