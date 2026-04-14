package jobs

import (
	"encoding/json"
	"fmt"
	"log/slog"
	"strings"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"gorm.io/gorm"
)

type LinkPreviewBackfillResult struct {
	UpdatedRows int
	InvalidRows int
}

type linkPreviewBackfillTarget struct {
	Table    string
	IDColumn string
}

var linkPreviewBackfillTargets = []linkPreviewBackfillTarget{
	{Table: "comments", IDColumn: "id"},
	{Table: "task_activities", IDColumn: "id"},
	{Table: "broadcast_messages", IDColumn: "id"},
	{Table: "broadcast_replies", IDColumn: "id"},
}

// NormalizeLegacyLinkPreviewSnapshots rewrites object-shaped link_previews values to arrays.
// It is safe to run repeatedly on startup.
func NormalizeLegacyLinkPreviewSnapshots(db *gorm.DB) (LinkPreviewBackfillResult, error) {
	result := LinkPreviewBackfillResult{}

	for _, target := range linkPreviewBackfillTargets {
		updated, invalid, err := normalizeLinkPreviewTable(db, target)
		if err != nil {
			return result, err
		}
		result.UpdatedRows += updated
		result.InvalidRows += invalid
	}

	if result.UpdatedRows > 0 || result.InvalidRows > 0 {
		slog.Info("normalized legacy link previews",
			"updated_rows", result.UpdatedRows,
			"invalid_rows", result.InvalidRows,
		)
	}

	return result, nil
}

func normalizeLinkPreviewTable(db *gorm.DB, target linkPreviewBackfillTarget) (int, int, error) {
	rows, err := db.Table(target.Table).
		Select(target.IDColumn, "link_previews").
		Rows()
	if err != nil {
		return 0, 0, fmt.Errorf("query %s: %w", target.Table, err)
	}
	defer rows.Close()

	type pendingUpdate struct {
		ID         any
		Normalized any
		Invalid    bool
	}
	updates := make([]pendingUpdate, 0)

	for rows.Next() {
		var id any
		var raw any
		if err := rows.Scan(&id, &raw); err != nil {
			return 0, 0, fmt.Errorf("scan %s: %w", target.Table, err)
		}

		normalized, needsUpdate, isInvalid := normalizeRawLinkPreviews(raw)
		if !needsUpdate {
			continue
		}
		updates = append(updates, pendingUpdate{
			ID:         id,
			Normalized: normalized,
			Invalid:    isInvalid,
		})
	}

	if err := rows.Err(); err != nil {
		return 0, 0, fmt.Errorf("iterate %s: %w", target.Table, err)
	}
	if err := rows.Close(); err != nil {
		return 0, 0, fmt.Errorf("close rows %s: %w", target.Table, err)
	}

	updated := 0
	invalid := 0
	for _, update := range updates {
		if err := db.Table(target.Table).
			Where(target.IDColumn+" = ?", update.ID).
			UpdateColumn("link_previews", update.Normalized).Error; err != nil {
			return updated, invalid, fmt.Errorf("update %s id=%v: %w", target.Table, update.ID, err)
		}
		updated++
		if update.Invalid {
			invalid++
			slog.Warn("invalid link_previews JSON reset to null", "table", target.Table, "id", update.ID)
		}
	}

	return updated, invalid, nil
}

func normalizeRawLinkPreviews(raw any) (normalized any, needsUpdate bool, invalid bool) {
	if raw == nil {
		return nil, false, false
	}

	var text string
	switch value := raw.(type) {
	case []byte:
		text = string(value)
	case string:
		text = value
	default:
		return nil, true, true
	}

	trimmed := strings.TrimSpace(text)
	if trimmed == "" || strings.EqualFold(trimmed, "null") {
		return nil, false, false
	}

	switch trimmed[0] {
	case '[':
		var previews []models.LinkPreview
		if err := json.Unmarshal([]byte(trimmed), &previews); err != nil {
			return nil, true, true
		}
		return nil, false, false
	case '{':
		var preview models.LinkPreview
		if err := json.Unmarshal([]byte(trimmed), &preview); err != nil {
			return nil, true, true
		}
		payload, err := json.Marshal([]models.LinkPreview{preview})
		if err != nil {
			return nil, true, true
		}
		return string(payload), true, false
	default:
		return nil, true, true
	}
}
