package models

import "time"

// TeamInvite tracks pending invitations to join a team.
type TeamInvite struct {
	ID         string     `gorm:"type:char(36);primaryKey" json:"id"`
	TeamID     string     `gorm:"type:char(36);index:idx_team_invites_team_expires,priority:1;not null" json:"teamId"`
	Team       Team       `gorm:"foreignKey:TeamID;references:ID;constraint:OnUpdate:CASCADE,OnDelete:CASCADE;" json:"-"`
	Email      string     `gorm:"size:255;index;not null" json:"email"`
	Role       string     `gorm:"size:32;not null;default:member" json:"role"`
	Token      string     `gorm:"size:64;uniqueIndex;not null" json:"token"`
	InvitedBy  *string    `gorm:"type:char(36)" json:"invitedBy,omitempty"`
	CreatedAt  time.Time  `json:"createdAt"`
	ExpiresAt  time.Time  `gorm:"index:idx_team_invites_team_expires,priority:2" json:"expiresAt"`
	AcceptedAt *time.Time `json:"acceptedAt,omitempty"`
}
