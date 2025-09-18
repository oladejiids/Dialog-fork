package models

import "time"

// UserCurrentTeam stores the selected team for a user to scope requests.
// Primary key is UserID; switching teams updates this single row.
type UserCurrentTeam struct {
	UserID    string    `gorm:"type:char(36);primaryKey" json:"userId"`
	TeamID    string    `gorm:"type:char(36);not null" json:"teamId"`
	UpdatedAt time.Time `json:"updatedAt"`
}
