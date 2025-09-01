package models

import "time"

type Team struct {
	ID        string    `gorm:"type:char(36);primaryKey" json:"id"`
	Name      string    `gorm:"size:255;not null" json:"name"`
	CreatedAt time.Time `json:"createdAt"`
	UpdatedAt time.Time `json:"updatedAt"`
}

type TeamMember struct {
	TeamID  string    `gorm:"index;size:36;not null" json:"teamId"`
	UserID  string    `gorm:"size:36" json:"userId"`
	Email   string    `gorm:"size:255" json:"email"`
	Name    string    `gorm:"size:255" json:"name"`
	Role    string    `gorm:"size:50" json:"role"`
	AddedAt time.Time `json:"addedAt"`
}
