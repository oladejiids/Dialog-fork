package models

import (
	"bytes"
	"database/sql/driver"
	"encoding/json"
	"fmt"
	"strings"
	"time"
)

// LinkPreview stores a snapshot of metadata for a URL rendered with a message/comment.
type LinkPreview struct {
	URL           string     `json:"url"`
	NormalizedURL string     `json:"normalizedUrl"`
	Title         *string    `json:"title,omitempty"`
	Description   *string    `json:"description,omitempty"`
	SiteName      *string    `json:"siteName,omitempty"`
	ThumbnailURL  *string    `json:"thumbnailUrl,omitempty"`
	FaviconURL    *string    `json:"faviconUrl,omitempty"`
	ContentType   *string    `json:"contentType,omitempty"`
	Provider      *string    `json:"provider,omitempty"`
	FetchedAt     *time.Time `json:"fetchedAt,omitempty"`
	ExpiresAt     *time.Time `json:"expiresAt,omitempty"`
}

// LinkPreviews is a tolerant JSON wrapper for message/comment link preview snapshots.
// It accepts: null, [], [objects...], or a single object (normalized to one-element array).
type LinkPreviews []LinkPreview

func (lp LinkPreviews) MarshalJSON() ([]byte, error) {
	if lp == nil {
		return []byte("null"), nil
	}
	return json.Marshal([]LinkPreview(lp))
}

func (lp *LinkPreviews) UnmarshalJSON(data []byte) error {
	if lp == nil {
		return fmt.Errorf("link previews target is nil")
	}

	trimmed := bytes.TrimSpace(data)
	if len(trimmed) == 0 || bytes.Equal(trimmed, []byte("null")) {
		*lp = nil
		return nil
	}

	switch trimmed[0] {
	case '[':
		var arr []LinkPreview
		if err := json.Unmarshal(trimmed, &arr); err != nil {
			return err
		}
		*lp = LinkPreviews(arr)
		return nil
	case '{':
		var single LinkPreview
		if err := json.Unmarshal(trimmed, &single); err != nil {
			return err
		}
		*lp = LinkPreviews{single}
		return nil
	default:
		return fmt.Errorf("unsupported link previews json shape")
	}
}

func (lp *LinkPreviews) Scan(value any) error {
	if lp == nil {
		return fmt.Errorf("link previews target is nil")
	}
	if value == nil {
		*lp = nil
		return nil
	}

	switch v := value.(type) {
	case []byte:
		raw := strings.TrimSpace(string(v))
		if raw == "" {
			*lp = nil
			return nil
		}
		return lp.UnmarshalJSON([]byte(raw))
	case string:
		raw := strings.TrimSpace(v)
		if raw == "" {
			*lp = nil
			return nil
		}
		return lp.UnmarshalJSON([]byte(raw))
	default:
		return fmt.Errorf("unsupported link previews scan type %T", value)
	}
}

func (lp LinkPreviews) Value() (driver.Value, error) {
	if lp == nil {
		return nil, nil
	}
	encoded, err := lp.MarshalJSON()
	if err != nil {
		return nil, err
	}
	return string(encoded), nil
}

// URLPreviewCache is a normalized URL-level cache for preview metadata.
type URLPreviewCache struct {
	NormalizedURL string    `gorm:"type:text;primaryKey" json:"normalizedUrl"`
	URL           string    `gorm:"type:text;not null" json:"url"`
	Title         *string   `gorm:"type:text" json:"title,omitempty"`
	Description   *string   `gorm:"type:text" json:"description,omitempty"`
	SiteName      *string   `gorm:"type:text" json:"siteName,omitempty"`
	ThumbnailURL  *string   `gorm:"type:text" json:"thumbnailUrl,omitempty"`
	FaviconURL    *string   `gorm:"type:text" json:"faviconUrl,omitempty"`
	ContentType   *string   `gorm:"type:text" json:"contentType,omitempty"`
	Provider      *string   `gorm:"type:text" json:"provider,omitempty"`
	Status        string    `gorm:"size:32;not null;default:'ok';index" json:"status"`
	Error         *string   `gorm:"type:text" json:"error,omitempty"`
	FetchedAt     time.Time `gorm:"not null;index" json:"fetchedAt"`
	ExpiresAt     time.Time `gorm:"not null;index" json:"expiresAt"`
	CreatedAt     time.Time `json:"createdAt"`
	UpdatedAt     time.Time `json:"updatedAt"`
}
