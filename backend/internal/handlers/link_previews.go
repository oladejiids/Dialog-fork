package handlers

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"net/http"
	"strings"
	"time"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/gin-gonic/gin"
)

const defaultMaxLinkPreviewsPerMessage = 3

func (h *Handler) resolveLinkPreviewsFromCache(ctx context.Context, text string) (models.LinkPreviews, bool) {
	if !h.LinkPreviewsEnabled || h.LinkPreviewService == nil {
		return nil, false
	}
	previews, hasMissing, err := h.LinkPreviewService.ResolveTextFromCache(ctx, text)
	if err != nil {
		slog.Warn("link preview cache resolve failed", "error", err)
		return nil, false
	}
	return models.LinkPreviews(previews), hasMissing
}

func (h *Handler) asyncEnrichCommentLinkPreviews(commentID string, text string, existing models.LinkPreviews) {
	if !h.LinkPreviewsEnabled || h.LinkPreviewService == nil || strings.TrimSpace(text) == "" || strings.TrimSpace(commentID) == "" {
		return
	}
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 12*time.Second)
		defer cancel()

		fresh, err := h.LinkPreviewService.ResolveText(ctx, text)
		if err != nil || len(fresh) == 0 {
			return
		}

		merged := mergeLinkPreviews(existing, models.LinkPreviews(fresh), defaultMaxLinkPreviewsPerMessage)
		if linkPreviewsEqual(existing, merged) {
			return
		}

		if err := h.persistLinkPreviewsSnapshot(&models.Comment{}, "id = ?", commentID, merged); err != nil {
			slog.Debug("failed to update comment link previews", "comment_id", commentID, "error", err)
		}
	}()
}

func (h *Handler) asyncEnrichTaskActivityLinkPreviews(activityID uint, text string, existing models.LinkPreviews) {
	if !h.LinkPreviewsEnabled || h.LinkPreviewService == nil || strings.TrimSpace(text) == "" || activityID == 0 {
		return
	}
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 12*time.Second)
		defer cancel()

		fresh, err := h.LinkPreviewService.ResolveText(ctx, text)
		if err != nil || len(fresh) == 0 {
			return
		}

		merged := mergeLinkPreviews(existing, models.LinkPreviews(fresh), defaultMaxLinkPreviewsPerMessage)
		if linkPreviewsEqual(existing, merged) {
			return
		}

		if err := h.persistLinkPreviewsSnapshot(&models.TaskActivity{}, "id = ?", activityID, merged); err != nil {
			slog.Debug("failed to update task activity link previews", "activity_id", activityID, "error", err)
		}
	}()
}

func (h *Handler) asyncEnrichBroadcastMessageLinkPreviews(messageID string, text string, existing models.LinkPreviews) {
	if !h.LinkPreviewsEnabled || h.LinkPreviewService == nil || strings.TrimSpace(text) == "" || strings.TrimSpace(messageID) == "" {
		return
	}
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 12*time.Second)
		defer cancel()

		fresh, err := h.LinkPreviewService.ResolveText(ctx, text)
		if err != nil || len(fresh) == 0 {
			return
		}

		merged := mergeLinkPreviews(existing, models.LinkPreviews(fresh), defaultMaxLinkPreviewsPerMessage)
		if linkPreviewsEqual(existing, merged) {
			return
		}

		if err := h.persistLinkPreviewsSnapshot(&models.BroadcastMessage{}, "id = ?", messageID, merged); err != nil {
			slog.Debug("failed to update broadcast link previews", "broadcast_id", messageID, "error", err)
		}
	}()
}

func (h *Handler) asyncEnrichBroadcastReplyLinkPreviews(replyID string, text string, existing models.LinkPreviews) {
	if !h.LinkPreviewsEnabled || h.LinkPreviewService == nil || strings.TrimSpace(text) == "" || strings.TrimSpace(replyID) == "" {
		return
	}
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 12*time.Second)
		defer cancel()

		fresh, err := h.LinkPreviewService.ResolveText(ctx, text)
		if err != nil || len(fresh) == 0 {
			return
		}

		merged := mergeLinkPreviews(existing, models.LinkPreviews(fresh), defaultMaxLinkPreviewsPerMessage)
		if linkPreviewsEqual(existing, merged) {
			return
		}

		if err := h.persistLinkPreviewsSnapshot(&models.BroadcastReply{}, "id = ?", replyID, merged); err != nil {
			slog.Debug("failed to update broadcast reply link previews", "reply_id", replyID, "error", err)
		}
	}()
}

func (h *Handler) persistLinkPreviewsSnapshot(model any, whereClause string, whereArg any, previews models.LinkPreviews) error {
	payload, err := marshalLinkPreviewsArray(previews)
	if err != nil {
		return fmt.Errorf("marshal link previews: %w", err)
	}
	return h.DB.Model(model).Where(whereClause, whereArg).UpdateColumn("link_previews", string(payload)).Error
}

func marshalLinkPreviewsArray(previews models.LinkPreviews) ([]byte, error) {
	normalized := previews
	if normalized == nil {
		normalized = models.LinkPreviews{}
	}
	return json.Marshal([]models.LinkPreview(normalized))
}

func mergeLinkPreviews(existing models.LinkPreviews, fresh models.LinkPreviews, max int) models.LinkPreviews {
	if max <= 0 {
		return nil
	}
	if len(existing) == 0 && len(fresh) == 0 {
		return nil
	}

	out := make(models.LinkPreviews, 0, max)
	seen := make(map[string]struct{}, max)

	appendPreview := func(preview models.LinkPreview) {
		if len(out) >= max {
			return
		}
		key := strings.TrimSpace(preview.NormalizedURL)
		if key == "" {
			key = strings.TrimSpace(preview.URL)
		}
		if key == "" {
			return
		}
		if _, exists := seen[key]; exists {
			return
		}
		seen[key] = struct{}{}
		out = append(out, preview)
	}

	for _, preview := range fresh {
		appendPreview(preview)
	}
	for _, preview := range existing {
		appendPreview(preview)
	}
	return out
}

func linkPreviewsEqual(a models.LinkPreviews, b models.LinkPreviews) bool {
	if len(a) != len(b) {
		return false
	}
	for i := range a {
		if strings.TrimSpace(a[i].NormalizedURL) != strings.TrimSpace(b[i].NormalizedURL) {
			return false
		}
		if strings.TrimSpace(a[i].URL) != strings.TrimSpace(b[i].URL) {
			return false
		}
		if trimPtrString(a[i].Title) != trimPtrString(b[i].Title) {
			return false
		}
		if trimPtrString(a[i].Description) != trimPtrString(b[i].Description) {
			return false
		}
		if trimPtrString(a[i].SiteName) != trimPtrString(b[i].SiteName) {
			return false
		}
		if trimPtrString(a[i].ThumbnailURL) != trimPtrString(b[i].ThumbnailURL) {
			return false
		}
		if trimPtrString(a[i].FaviconURL) != trimPtrString(b[i].FaviconURL) {
			return false
		}
		if trimPtrString(a[i].ContentType) != trimPtrString(b[i].ContentType) {
			return false
		}
		if trimPtrString(a[i].Provider) != trimPtrString(b[i].Provider) {
			return false
		}
	}
	return true
}

func trimPtrString(value *string) string {
	if value == nil {
		return ""
	}
	return strings.TrimSpace(*value)
}

// ResolveLinkPreviews resolves URL metadata for near-real-time unfurl previews.
func (h *Handler) ResolveLinkPreviews(c *gin.Context) {
	if !h.LinkPreviewsEnabled || h.LinkPreviewService == nil {
		c.JSON(http.StatusOK, gin.H{"items": []models.LinkPreview{}})
		return
	}

	var req struct {
		Text string   `json:"text"`
		URLs []string `json:"urls"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		respondError(c, http.StatusBadRequest, "invalid request body")
		return
	}

	var all models.LinkPreviews

	if strings.TrimSpace(req.Text) != "" {
		ctx, cancel := context.WithTimeout(c.Request.Context(), 6*time.Second)
		previews, err := h.LinkPreviewService.ResolveText(ctx, req.Text)
		cancel()
		if err == nil {
			all = append(all, previews...)
		}
	}

	if len(req.URLs) > 0 {
		ctx, cancel := context.WithTimeout(c.Request.Context(), 6*time.Second)
		previews, err := h.LinkPreviewService.ResolveURLs(ctx, req.URLs)
		cancel()
		if err == nil {
			all = append(all, previews...)
		}
	}

	merged := mergeLinkPreviews(nil, all, defaultMaxLinkPreviewsPerMessage)
	c.JSON(http.StatusOK, gin.H{"items": merged})
}
