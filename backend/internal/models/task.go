package models

import (
	"time"

	"gorm.io/datatypes"
)

// Task represents a work item tracked per project with per-project numbering.
type Task struct {
	ID                     uint           `gorm:"primaryKey" json:"id"`
	TeamID                 string         `gorm:"size:36;index;not null" json:"teamId"`
	ProjectSlug            string         `gorm:"size:255;not null;index:idx_task_project_number,priority:1" json:"projectSlug"`
	Subproject             *string        `gorm:"size:255;index" json:"subproject,omitempty"`
	Number                 int64          `gorm:"not null;index:idx_task_project_number,priority:2" json:"number"`
	Title                  string         `gorm:"size:255;not null" json:"title"`
	Description            string         `gorm:"type:text" json:"description,omitempty"`
	State                  string         `gorm:"size:32;index" json:"state"`
	Progress               int            `gorm:"not null;default:0" json:"progress"`
	Tags                   datatypes.JSON `gorm:"type:json" json:"tags,omitempty"`
	DueDate                *time.Time     `gorm:"index" json:"dueDate,omitempty"`
	ParentTaskID           *uint          `gorm:"index" json:"parentTaskId,omitempty"`
	SourceType             *string        `gorm:"size:32;index" json:"sourceType,omitempty"`
	SourceMeetingCode      *string        `gorm:"size:32" json:"sourceMeetingCode,omitempty"`
	SourceMeetingTitle     *string        `gorm:"size:255" json:"sourceMeetingTitle,omitempty"`
	SourceMeetingTimestamp *time.Time     `json:"sourceMeetingTimestamp,omitempty"`
	SourceChatArea         *string        `gorm:"size:64" json:"sourceChatArea,omitempty"`
	SourceChatScope        *string        `gorm:"size:32" json:"sourceChatScope,omitempty"`
	SourceContextID        *string        `gorm:"size:64" json:"sourceContextId,omitempty"`
	SourceContextTitle     *string        `gorm:"size:255" json:"sourceContextTitle,omitempty"`
	SourceItemID           *string        `gorm:"size:64" json:"sourceItemId,omitempty"`
	SourcePreview          *string        `gorm:"size:500" json:"sourcePreview,omitempty"`
	SourceCapturedAt       *time.Time     `json:"sourceCapturedAt,omitempty"`
	CreatedBy              string         `gorm:"size:36;index" json:"createdBy"`
	CreatedByName          string         `gorm:"size:255" json:"createdByName"`
	CreatedByEmail         string         `gorm:"size:255" json:"createdByEmail"`

	// Manager-assigned scoring used by the Accountability Dashboard.
	// QualityScore + ImpactScore are 1–5 (nil until reviewed). PVS is
	// derived per row as (Quality × Impact / hours-spent) on read; the
	// dashboard aggregates per user per cycle.
	QualityScore *int       `gorm:"index" json:"qualityScore,omitempty"`
	ImpactScore  *int       `gorm:"index" json:"impactScore,omitempty"`
	ScoredByID   *string    `gorm:"size:36" json:"scoredById,omitempty"`
	ScoredAt     *time.Time `json:"scoredAt,omitempty"`

	Assignees []TaskAssignee `gorm:"foreignKey:TaskID;constraint:OnUpdate:CASCADE,OnDelete:CASCADE" json:"assignees"`
	Children  []Task         `gorm:"foreignKey:ParentTaskID;constraint:OnUpdate:CASCADE,OnDelete:SET NULL" json:"children,omitempty"`

	CreatedAt time.Time `json:"createdAt"`
	UpdatedAt time.Time `json:"updatedAt"`
}

// TaskAssignee is a join table between tasks and users.
type TaskAssignee struct {
	TaskID     uint      `gorm:"primaryKey" json:"taskId"`
	UserID     string    `gorm:"size:36;primaryKey" json:"userId"`
	UserName   string    `gorm:"size:255" json:"userName"`
	UserEmail  string    `gorm:"size:255" json:"userEmail"`
	AssignedAt time.Time `json:"assignedAt"`
}

// TaskDependency represents a link where one task depends on another.
type TaskDependency struct {
	ID              uint      `gorm:"primaryKey" json:"id"`
	TeamID          string    `gorm:"size:36;index;not null" json:"teamId"`
	ProjectSlug     string    `gorm:"size:255;not null;index:idx_task_dep_proj" json:"projectSlug"`
	TaskID          uint      `gorm:"not null;index:idx_task_dep_task;constraint:OnUpdate:CASCADE,OnDelete:CASCADE" json:"taskId"`             // The task that HAS the dependency
	DependsOnTaskID uint      `gorm:"not null;index:idx_task_dep_depends;constraint:OnUpdate:CASCADE,OnDelete:CASCADE" json:"dependsOnTaskID"` // The task that MUST be done first
	CreatedAt       time.Time `json:"createdAt"`
}

// TaskSequence stores the next issue-style number per project.
type TaskSequence struct {
	ID          uint      `gorm:"primaryKey" json:"id"`
	TeamID      string    `gorm:"size:36;not null;uniqueIndex:idx_task_seq_team_project,priority:1" json:"teamId"`
	ProjectSlug string    `gorm:"size:255;not null;uniqueIndex:idx_task_seq_team_project,priority:2" json:"projectSlug"`
	NextNumber  int64     `gorm:"not null;default:1" json:"nextNumber"`
	CreatedAt   time.Time `json:"createdAt"`
	UpdatedAt   time.Time `json:"updatedAt"`
}

// TaskStatePreset stores per-project allowed states (tag style).
type TaskStatePreset struct {
	ID          uint      `gorm:"primaryKey" json:"id"`
	TeamID      string    `gorm:"size:36;not null;uniqueIndex:idx_task_state_team_project_name,priority:1" json:"teamId"`
	ProjectSlug string    `gorm:"size:255;not null;uniqueIndex:idx_task_state_team_project_name,priority:2" json:"projectSlug"`
	Name        string    `gorm:"size:64;not null;uniqueIndex:idx_task_state_team_project_name,priority:3" json:"name"`
	Color       string    `gorm:"size:32;not null;default:'slate'" json:"color"`
	CreatedAt   time.Time `json:"createdAt"`
	UpdatedAt   time.Time `json:"updatedAt"`
}
