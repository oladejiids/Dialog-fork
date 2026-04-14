package models

import "time"

type FileAssetState string

const (
	FileAssetStatePending FileAssetState = "pending"
	FileAssetStateReady   FileAssetState = "ready"
	FileAssetStateFailed  FileAssetState = "failed"
)

type FileAsset struct {
	ID          string         `gorm:"type:char(36);primaryKey" json:"id"`
	TeamID      string         `gorm:"type:char(36);not null;index:idx_file_assets_team_created,priority:1;index:idx_file_assets_team_project,priority:1;index:idx_file_assets_team_uploader,priority:1" json:"teamId"`
	ProjectSlug *string        `gorm:"size:255;index:idx_file_assets_team_project,priority:2" json:"projectSlug,omitempty"`
	Name        string         `gorm:"size:512;not null" json:"name"`
	MimeType    string         `gorm:"size:255;not null;index" json:"mimeType"`
	SizeBytes   int64          `gorm:"not null;default:0" json:"sizeBytes"`
	StorageKey  string         `gorm:"size:1024;not null;uniqueIndex" json:"storageKey"`
	Checksum    *string        `gorm:"size:128" json:"checksum,omitempty"`
	State       FileAssetState `gorm:"size:16;not null;default:'pending';index" json:"state"`
	Previewable bool           `gorm:"not null;default:false;index" json:"previewable"`
	UploadedBy  *string        `gorm:"type:char(36);index:idx_file_assets_team_uploader,priority:2" json:"uploadedBy,omitempty"`
	CreatedAt   time.Time      `gorm:"index:idx_file_assets_team_created,priority:2" json:"createdAt"`
	UpdatedAt   time.Time      `json:"updatedAt"`
}

type FileLink struct {
	ID          string    `gorm:"type:char(36);primaryKey" json:"id"`
	FileID      string    `gorm:"type:char(36);not null;index:idx_file_links_file" json:"fileId"`
	File        FileAsset `gorm:"foreignKey:FileID;references:ID;constraint:OnUpdate:CASCADE,OnDelete:CASCADE;" json:"-"`
	ContextType string    `gorm:"size:64;not null;index:idx_file_links_context,priority:1" json:"contextType"`
	ContextID   string    `gorm:"size:255;not null;index:idx_file_links_context,priority:2" json:"contextId"`
	AttachedBy  *string   `gorm:"type:char(36);index" json:"attachedBy,omitempty"`
	Caption     *string   `gorm:"type:text" json:"caption,omitempty"`
	CreatedAt   time.Time `gorm:"index" json:"createdAt"`
}

type FileShareToken struct {
	ID        string     `gorm:"type:char(36);primaryKey" json:"id"`
	ShareID   string     `gorm:"type:char(36);not null;index:idx_file_share_tokens_share_file,priority:1" json:"shareId"`
	FileID    string     `gorm:"type:char(36);not null;index:idx_file_share_tokens_share_file,priority:2" json:"fileId"`
	Token     string     `gorm:"size:128;not null;uniqueIndex" json:"token"`
	ExpiresAt time.Time  `gorm:"index" json:"expiresAt"`
	CreatedAt time.Time  `json:"createdAt"`
	UsedAt    *time.Time `json:"usedAt,omitempty"`
}
