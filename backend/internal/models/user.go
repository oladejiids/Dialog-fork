package models

import (
	"time"
)

// User represents an account in the system.
type User struct {
	ID           string     `gorm:"type:char(36);primaryKey" json:"id"`
	Email        string     `gorm:"uniqueIndex;size:255;not null" json:"email"`
	Name         string     `gorm:"size:255;not null" json:"name"`
	AvatarURL    *string    `gorm:"size:1024" json:"avatarUrl,omitempty"`
	LastAuthedAt *time.Time `gorm:"index" json:"lastAuthedAt,omitempty"`
	CreatedAt    time.Time  `json:"createdAt"`
	UpdatedAt    time.Time  `json:"updatedAt"`
}
