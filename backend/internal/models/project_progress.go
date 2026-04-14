package models

import "time"

type ProjectMilestone struct {
	ID          uint   `gorm:"primaryKey" json:"id"`
	TeamID      string `gorm:"size:36;not null;index:idx_milestone_team_project,priority:1" json:"teamId"`
	ProjectSlug string `gorm:"size:255;not null;index:idx_milestone_team_project,priority:2" json:"projectSlug"`
	Name        string `gorm:"size:255;not null" json:"name"`
	Description string `gorm:"type:text" json:"description"`
	OrderIndex  int    `gorm:"not null;default:0;index" json:"orderIndex"`

	RequiredTasks []ProjectMilestoneTask `gorm:"foreignKey:MilestoneID;constraint:OnUpdate:CASCADE,OnDelete:CASCADE" json:"requiredTasks,omitempty"`
	CreatedAt     time.Time              `json:"createdAt"`
	UpdatedAt     time.Time              `json:"updatedAt"`
}

type ProjectMilestoneTask struct {
	ID          uint   `gorm:"primaryKey" json:"id"`
	TeamID      string `gorm:"size:36;not null;index:idx_milestone_task_team_project,priority:1" json:"teamId"`
	ProjectSlug string `gorm:"size:255;not null;index:idx_milestone_task_team_project,priority:2" json:"projectSlug"`
	MilestoneID uint   `gorm:"not null;index" json:"milestoneId"`
	TaskID      uint   `gorm:"not null;index" json:"taskId"`
	TaskNumber  int64  `gorm:"not null" json:"taskNumber"`

	CreatedAt time.Time `json:"createdAt"`
	UpdatedAt time.Time `json:"updatedAt"`
}

type ProjectWorkstream struct {
	ID          uint   `gorm:"primaryKey" json:"id"`
	TeamID      string `gorm:"size:36;not null;uniqueIndex:idx_workstream_team_project_name,priority:1;index:idx_workstream_team_project_order,priority:1" json:"teamId"`
	ProjectSlug string `gorm:"size:255;not null;uniqueIndex:idx_workstream_team_project_name,priority:2;index:idx_workstream_team_project_order,priority:2" json:"projectSlug"`
	Name        string `gorm:"size:255;not null;uniqueIndex:idx_workstream_team_project_name,priority:3" json:"name"`
	OrderIndex  int    `gorm:"not null;default:0;index:idx_workstream_team_project_order,priority:3" json:"orderIndex"`

	CreatedAt time.Time `json:"createdAt"`
	UpdatedAt time.Time `json:"updatedAt"`
}

type ProjectVerticalState struct {
	ID          uint   `gorm:"primaryKey" json:"id"`
	TeamID      string `gorm:"size:36;not null;uniqueIndex:idx_vertical_state_team_project_vertical,priority:1" json:"teamId"`
	ProjectSlug string `gorm:"size:255;not null;uniqueIndex:idx_vertical_state_team_project_vertical,priority:2" json:"projectSlug"`
	Vertical    string `gorm:"size:255;not null;uniqueIndex:idx_vertical_state_team_project_vertical,priority:3" json:"vertical"`

	DerivedState          string  `gorm:"size:32;not null;default:'On Track'" json:"derivedState"`
	DerivedNextTaskNumber *int64  `json:"derivedNextTaskNumber,omitempty"`
	DerivedNextTaskTitle  *string `gorm:"size:255" json:"derivedNextTaskTitle,omitempty"`
	DerivedOwnerUserID    *string `gorm:"size:36" json:"derivedOwnerUserId,omitempty"`
	DerivedBlockerNote    *string `gorm:"type:text" json:"derivedBlockerNote,omitempty"`

	ConfirmedState      *string    `gorm:"size:32" json:"confirmedState,omitempty"`
	ConfirmedNextAction *string    `gorm:"type:text" json:"confirmedNextAction,omitempty"`
	ConfirmedOwnerUser  *string    `gorm:"size:36" json:"confirmedOwnerUser,omitempty"`
	ConfirmedBlocker    *string    `gorm:"type:text" json:"confirmedBlocker,omitempty"`
	LastConfirmedBy     *string    `gorm:"size:36" json:"lastConfirmedBy,omitempty"`
	LastConfirmedAt     *time.Time `json:"lastConfirmedAt,omitempty"`
	LastDerivedAt       *time.Time `json:"lastDerivedAt,omitempty"`

	CreatedAt time.Time `json:"createdAt"`
	UpdatedAt time.Time `json:"updatedAt"`
}

type ProjectVerticalStateLog struct {
	ID          uint   `gorm:"primaryKey" json:"id"`
	TeamID      string `gorm:"size:36;not null;index:idx_vertical_log_team_project_vertical,priority:1" json:"teamId"`
	ProjectSlug string `gorm:"size:255;not null;index:idx_vertical_log_team_project_vertical,priority:2" json:"projectSlug"`
	Vertical    string `gorm:"size:255;not null;index:idx_vertical_log_team_project_vertical,priority:3" json:"vertical"`

	Source         string  `gorm:"size:16;not null;default:'auto'" json:"source"` // auto|manual
	OldState       *string `gorm:"size:32" json:"oldState,omitempty"`
	NewState       string  `gorm:"size:32;not null" json:"newState"`
	NextTaskNumber *int64  `json:"nextTaskNumber,omitempty"`
	Note           *string `gorm:"type:text" json:"note,omitempty"`
	ActorUserID    *string `gorm:"size:36" json:"actorUserId,omitempty"`

	CreatedAt time.Time `gorm:"index" json:"createdAt"`
}
