package handlers

import (
	"fmt"
	"net/http"
	"time"

	"log/slog"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

// ListNotifications godoc
//
//	@Summary	List user notifications
//	@Tags		notifications
//	@Produce	json
//	@Param		unread	query		boolean	false	"Filter to unread only"
//	@Param		limit	query		int		false	"Limit results"
//	@Success	200		{array}		models.Notification
//	@Failure	500		{object}	ErrorEnvelope
//	@Router		/notifications [get]
func (h *Handler) ListNotifications(c *gin.Context) {
	userID := currentUserID(c)
	unreadOnly := c.Query("unread") == "true"
	limit := parseLimit(c, 20, 100)

	query := h.DB.Where("user_id = ?", userID).Order("created_at DESC").Limit(limit)
	if unreadOnly {
		query = query.Where("read = ?", false)
	}

	var notifications []models.Notification
	if err := query.Preload("Actor").Find(&notifications).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "failed to fetch notifications")
		return
	}

	c.JSON(http.StatusOK, notifications)
}

// MarkNotificationRead godoc
//
//	@Summary	Mark notification as read
//	@Tags		notifications
//	@Param		id	path		string	true	"Notification ID"
//	@Success	204
//	@Failure	404	{object}	ErrorEnvelope
//	@Failure	500	{object}	ErrorEnvelope
//	@Router		/notifications/{id}/read [patch]
func (h *Handler) MarkNotificationRead(c *gin.Context) {
	userID := currentUserID(c)
	notificationID := c.Param("id")

	now := time.Now()
	result := h.DB.Model(&models.Notification{}).
		Where("id = ? AND user_id = ?", notificationID, userID).
		Updates(map[string]interface{}{
			"read":    true,
			"read_at": now,
		})

	if result.Error != nil {
		respondError(c, http.StatusInternalServerError, "failed to mark notification as read")
		return
	}

	if result.RowsAffected == 0 {
		respondError(c, http.StatusNotFound, "notification not found")
		return
	}

	c.Status(http.StatusNoContent)
}

// MarkNotificationUnread godoc
//
//	@Summary	Mark notification as unread
//	@Tags		notifications
//	@Param		id	path		string	true	"Notification ID"
//	@Success	204
//	@Failure	404	{object}	ErrorEnvelope
//	@Failure	500	{object}	ErrorEnvelope
//	@Router		/notifications/{id}/unread [patch]
func (h *Handler) MarkNotificationUnread(c *gin.Context) {
	userID := currentUserID(c)
	notificationID := c.Param("id")

	result := h.DB.Model(&models.Notification{}).
		Where("id = ? AND user_id = ?", notificationID, userID).
		Updates(map[string]interface{}{
			"read":    false,
			"read_at": nil,
		})

	if result.Error != nil {
		respondError(c, http.StatusInternalServerError, "failed to mark notification as unread")
		return
	}

	if result.RowsAffected == 0 {
		respondError(c, http.StatusNotFound, "notification not found")
		return
	}

	c.Status(http.StatusNoContent)
}

// MarkAllNotificationsRead godoc
//
//	@Summary	Mark all notifications as read
//	@Tags		notifications
//	@Success	204
//	@Failure	500	{object}	ErrorEnvelope
//	@Router		/notifications/read-all [post]
func (h *Handler) MarkAllNotificationsRead(c *gin.Context) {
	userID := currentUserID(c)
	now := time.Now()

	if err := h.DB.Model(&models.Notification{}).
		Where("user_id = ? AND read = ?", userID, false).
		Updates(map[string]interface{}{
			"read":    true,
			"read_at": now,
		}).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "failed to mark notifications as read")
		return
	}

	c.Status(http.StatusNoContent)
}

// GetUnreadCount godoc
//
//	@Summary	Get unread notification count
//	@Tags		notifications
//	@Produce	json
//	@Success	200	{object}	map[string]int64
//	@Failure	500	{object}	ErrorEnvelope
//	@Router		/notifications/unread-count [get]
func (h *Handler) GetUnreadCount(c *gin.Context) {
	userID := currentUserID(c)
	var count int64

	if err := h.DB.Model(&models.Notification{}).
		Where("user_id = ? AND read = ?", userID, false).
		Count(&count).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "failed to count notifications")
		return
	}

	c.JSON(http.StatusOK, gin.H{"count": count})
}

// Helper function to create a notification
func (h *Handler) createNotification(notification *models.Notification) error {
	if err := h.DB.Create(notification).Error; err != nil {
		slog.Warn("Failed to create notification", "error", err, "type", notification.Type)
		return err
	}
	return nil
}

// Helper function to create comment notification
func (h *Handler) createCommentNotification(videoID, commentID, videoOwnerID, actorID, actorName, videoTitle, projectSlug string) {
	if videoOwnerID == actorID {
		// Don't notify if commenter is the video owner
		return
	}

	linkURL := fmt.Sprintf("/projects/%s/%s?commentId=%s", projectSlug, videoID, commentID)
	notification := &models.Notification{
		ID:        uuid.NewString(),
		UserID:    videoOwnerID,
		Type:      models.NotificationTypeComment,
		Title:     "New comment on your video",
		Message:   fmt.Sprintf("%s commented on \"%s\"", actorName, videoTitle),
		LinkURL:   &linkURL,
		Read:      false,
		CreatedAt: time.Now(),
		VideoID:   &videoID,
		CommentID: &commentID,
		ActorID:   &actorID,
	}

	h.createNotification(notification)
}

// Helper function to create mention notifications
func (h *Handler) createMentionNotifications(videoID, commentID string, recipientIDs []string, actorID, actorName, videoTitle, projectSlug string) {
	if len(recipientIDs) == 0 {
		return
	}

	linkURL := fmt.Sprintf("/projects/%s/%s?commentId=%s", projectSlug, videoID, commentID)
	now := time.Now()

	for _, userID := range recipientIDs {
		if userID == actorID {
			continue
		}

		notification := &models.Notification{
			ID:        uuid.NewString(),
			UserID:    userID,
			Type:      models.NotificationTypeMention,
			Title:     "You were mentioned in a comment",
			Message:   fmt.Sprintf("%s mentioned you on \"%s\"", actorName, videoTitle),
			LinkURL:   &linkURL,
			Read:      false,
			CreatedAt: now,
			VideoID:   &videoID,
			CommentID: &commentID,
			ActorID:   &actorID,
		}

		h.createNotification(notification)
	}
}

// Helper function to create task notification
func (h *Handler) createTaskNotification(taskID uint, taskNumber int64, userID, actorID, actorName, taskTitle, projectSlug string, notifType models.NotificationType) {
	if userID == actorID {
		return
	}

	var title, message string
	linkURL := fmt.Sprintf("/tasks/%s/%d", projectSlug, taskNumber)

	switch notifType {
	case models.NotificationTypeTaskAssigned:
		title = "Assigned to task"
		message = fmt.Sprintf("%s assigned you to \"%s\"", actorName, taskTitle)
	case models.NotificationTypeTaskComment:
		title = "New comment on task"
		message = fmt.Sprintf("%s commented on \"%s\"", actorName, taskTitle)
	case models.NotificationTypeTaskMention:
		title = "You were mentioned in a task"
		message = fmt.Sprintf("%s mentioned you in \"%s\"", actorName, taskTitle)
	default:
		return
	}

	notification := &models.Notification{
		ID:          uuid.NewString(),
		UserID:      userID,
		Type:        notifType,
		Title:       title,
		Message:     message,
		LinkURL:     &linkURL,
		Read:        false,
		CreatedAt:   time.Now(),
		TaskID:      &taskID,
		TaskNumber:  &taskNumber,
		ProjectSlug: &projectSlug,
		ActorID:     &actorID,
	}

	h.createNotification(notification)
}

// Helper function to create task mention notifications
func (h *Handler) createTaskMentionNotifications(taskID uint, taskNumber int64, recipientIDs []string, actorID, actorName, taskTitle, projectSlug string) {
	for _, userID := range recipientIDs {
		h.createTaskNotification(taskID, taskNumber, userID, actorID, actorName, taskTitle, projectSlug, models.NotificationTypeTaskMention)
	}
}
