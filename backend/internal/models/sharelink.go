package models

import "time"

type ShareLink struct {
	ID           string     `gorm:"primaryKey" json:"id"`
	TeamID       string     `gorm:"type:char(36);index;not null" json:"teamId"`
	Team         Team       `gorm:"foreignKey:TeamID;references:ID;constraint:OnUpdate:CASCADE,OnDelete:CASCADE;" json:"-"`
	ResourceType string     `json:"resourceType"` // "project" | "video"
	ResourceID   string     `json:"resourceId"`   // project slug or video id
	CreatedBy    *string    `json:"createdBy"`
	CreatedAt    time.Time  `json:"createdAt"`
	RevokedAt    *time.Time `json:"revokedAt,omitempty"`
	ViewCount    int64      `gorm:"default:0;not null" json:"viewCount"`
	LastViewedAt *time.Time `json:"lastViewedAt,omitempty"`
}
