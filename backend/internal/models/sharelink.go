package models

import "time"

type ShareLink struct {
	ID           string     `gorm:"primaryKey" json:"id"`
	ResourceType string     `json:"resourceType"` // "project" | "video"
	ResourceID   string     `json:"resourceId"`   // project slug or video id
	CreatedBy    *string    `json:"createdBy"`
	CreatedAt    time.Time  `json:"createdAt"`
	RevokedAt    *time.Time `json:"revokedAt,omitempty"`
}
