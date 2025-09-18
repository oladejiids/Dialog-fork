package models

import "time"

// UserCurrentTeam stores the selected team for a user to scope requests.
// Primary key is UserID; switching teams updates this single row.
type UserCurrentTeam struct {
	UserID    string    `gorm:"type:char(36);primaryKey" json:"userId"`
	TeamID    string    `gorm:"type:char(36);not null" json:"teamId"`
	UpdatedAt time.Time `json:"updatedAt"`
	// Relations for referential integrity and cascades
	User User `gorm:"foreignKey:UserID;references:ID;constraint:OnUpdate:CASCADE,OnDelete:CASCADE;" json:"-"`
	Team Team `gorm:"foreignKey:TeamID;references:ID;constraint:OnUpdate:CASCADE,OnDelete:CASCADE;" json:"-"`
}
