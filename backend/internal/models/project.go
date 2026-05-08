package models

import "time"

type Project struct {
	TeamID           string    `gorm:"primaryKey;uniqueIndex:idx_project_team_slug;type:char(36);not null" json:"teamId"`
	Slug             string    `gorm:"primaryKey;uniqueIndex:idx_project_team_slug;type:text" json:"slug"`
	Name             string    `gorm:"size:255;not null" json:"name"`
	Description      *string   `gorm:"type:text" json:"description,omitempty"`
	Icon             *string   `gorm:"size:255" json:"icon,omitempty"`
	ThumbnailURL     *string   `gorm:"size:1024" json:"thumbnailUrl,omitempty"`
	VideosCount      int64     `gorm:"not null;default:0" json:"videosCount"`
	TotalDurationSec *float64  `gorm:"default:0" json:"totalDurationSec,omitempty"`
	// LeadID points to the project's lead (a User who is also a TeamMember of this team).
	// Used by the Accountability Dashboard as the user's "reporting manager" for their projects.
	LeadID    *string   `gorm:"type:char(36);index" json:"leadId,omitempty"`
	CreatedAt time.Time `json:"createdAt"`
	UpdatedAt time.Time `json:"updatedAt"`
	// Team relation for potential cascades when a team is deleted
	Team    Team            `gorm:"foreignKey:TeamID;references:ID;constraint:OnUpdate:CASCADE,OnDelete:CASCADE;" json:"-"`
	Members []ProjectMember `gorm:"foreignKey:TeamID,ProjectSlug;references:TeamID,Slug;constraint:OnUpdate:CASCADE,OnDelete:CASCADE;" json:"-"`
	Videos  []Video         `gorm:"foreignKey:TeamID,ProjectSlug;references:TeamID,Slug;constraint:OnUpdate:CASCADE,OnDelete:CASCADE;" json:"-"`
}

type ProjectMember struct {
	ID          uint   `gorm:"primaryKey;autoIncrement" json:"id"`
	TeamID      string `gorm:"type:char(36);not null;uniqueIndex:idx_project_member_team_slug_user,priority:1;index:idx_project_members_team_slug,priority:1" json:"teamId"`
	ProjectSlug string `gorm:"size:255;not null;uniqueIndex:idx_project_member_team_slug_user,priority:2;index:idx_project_members_team_slug,priority:2" json:"projectSlug"`
	UserID      string `gorm:"type:char(36);uniqueIndex:idx_project_member_team_slug_user,priority:3" json:"userId"`
	Role        string `gorm:"size:32;not null;default:member" json:"role"`
	// Denormalized for faster member lists
	Email string `gorm:"size:255;not null" json:"email"`
	Name  string `gorm:"size:255;not null" json:"name"`
}
