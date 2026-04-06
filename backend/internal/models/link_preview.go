package models

import "time"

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
