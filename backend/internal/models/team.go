package models

import "time"

type TeamMemberWorkMode string

const (
	TeamMemberWorkModePartTime TeamMemberWorkMode = "part_time"
	TeamMemberWorkModeFullTime TeamMemberWorkMode = "full_time"
)

type Team struct {
	ID   string `gorm:"type:char(36);primaryKey" json:"id"`
	Name string `gorm:"size:255;not null" json:"name"`
	// Icon is a short text identifier for an emoji or icon name (e.g., "briefcase", ":rocket:")
	Icon string `gorm:"size:64" json:"icon"`
	// Type is a short text describing the team category (e.g., "company", "project", "class")
	Type      string    `gorm:"size:64" json:"type"`
	CreatedAt time.Time `json:"createdAt"`
	UpdatedAt time.Time `json:"updatedAt"`
	// Relations
	Members []TeamMember `gorm:"foreignKey:TeamID;references:ID;constraint:OnUpdate:CASCADE,OnDelete:CASCADE;" json:"-"`
	Invites []TeamInvite `gorm:"foreignKey:TeamID;references:ID;constraint:OnUpdate:CASCADE,OnDelete:CASCADE;" json:"-"`
}

type TeamMember struct {
	TeamID             string              `gorm:"uniqueIndex:idx_team_member_team_user;size:36;not null" json:"teamId"`
	UserID             string              `gorm:"uniqueIndex:idx_team_member_team_user;size:36" json:"userId"`
	Email              string              `gorm:"size:255" json:"email"`
	Name               string              `gorm:"size:255" json:"name"`
	Role               string              `gorm:"size:50" json:"role"`
	WorkMode           *TeamMemberWorkMode `gorm:"size:20" json:"workMode,omitempty"`
	BasePayoutOverride *float64            `gorm:"type:decimal(12,2)" json:"basePayoutOverride,omitempty"`
	AddedAt            time.Time           `json:"addedAt"`
}
