package models

import (
	"time"

	"gorm.io/datatypes"
)

type ProjectSpec struct {
	ID               string         `gorm:"type:char(36);primaryKey" json:"id"`
	TeamID           string         `gorm:"type:char(36);not null;index:idx_project_specs_team_project,priority:1" json:"teamId"`
	ProjectSlug      string         `gorm:"size:255;not null;uniqueIndex:idx_project_specs_team_project,priority:2" json:"projectSlug"`
	Content          datatypes.JSON `gorm:"type:json;not null" json:"content"`
	LastVersion      int64          `gorm:"not null;default:1" json:"lastVersion"`
	LastUpdatedBy    *string        `gorm:"type:char(36)" json:"lastUpdatedBy,omitempty"`
	LastSummary      *string        `gorm:"type:text" json:"lastSummary,omitempty"`
	CreatedAt        time.Time      `json:"createdAt"`
	UpdatedAt        time.Time      `json:"updatedAt"`
}

type ProjectSpecVersion struct {
	ID          string         `gorm:"type:char(36);primaryKey" json:"id"`
	SpecID      string         `gorm:"type:char(36);not null;index:idx_project_spec_versions_spec_version,priority:1" json:"specId"`
	Spec        ProjectSpec    `gorm:"foreignKey:SpecID;references:ID;constraint:OnUpdate:CASCADE,OnDelete:CASCADE;" json:"-"`
	Version     int64          `gorm:"not null;index:idx_project_spec_versions_spec_version,priority:2" json:"version"`
	Content     datatypes.JSON `gorm:"type:json;not null" json:"content"`
	Summary     *string        `gorm:"type:text" json:"summary,omitempty"`
	ChangedBy   *string        `gorm:"type:char(36);index" json:"changedBy,omitempty"`
	CreatedAt   time.Time      `gorm:"index" json:"createdAt"`
}
