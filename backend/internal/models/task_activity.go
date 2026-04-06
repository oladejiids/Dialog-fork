package models

import (
	"time"
)

type TaskActivityType string

const (
	TaskActivityTypeCreated            TaskActivityType = "task_created"
	TaskActivityTypeStateChanged       TaskActivityType = "state_changed"
	TaskActivityTypeTitleUpdated       TaskActivityType = "title_updated"
	TaskActivityTypeDescriptionUpdated TaskActivityType = "description_updated"
	TaskActivityTypePriorityUpdated    TaskActivityType = "priority_updated"
	TaskActivityTypeAssigneeAdded      TaskActivityType = "assignee_added"
	TaskActivityTypeAssigneeRemoved    TaskActivityType = "assignee_removed"
	TaskActivityTypeCommentAdded       TaskActivityType = "comment_added"
	TaskActivityTypeTagAdded           TaskActivityType = "tag_added"
	TaskActivityTypeTagRemoved         TaskActivityType = "tag_removed"
	TaskActivityTypeDueDateUpdated     TaskActivityType = "due_date_updated"
	TaskActivityTypeParentChanged      TaskActivityType = "parent_changed"
	TaskActivityTypeDependencyAdded    TaskActivityType = "dependency_added"
	TaskActivityTypeDependencyRemoved  TaskActivityType = "dependency_removed"
	TaskActivityTypeProgressUpdated    TaskActivityType = "progress_updated"
)

type TaskActivity struct {
	ID           uint             `gorm:"primaryKey" json:"id"`
	TaskID       uint             `gorm:"not null;index" json:"taskId"`
	UserID       string           `gorm:"size:36;not null;index" json:"userId"`
	UserName     string           `gorm:"size:255" json:"userName"`
	UserEmail    string           `gorm:"size:255" json:"userEmail"`
	UserAvatar   string           `gorm:"size:255" json:"userAvatar"`
	Type         TaskActivityType `gorm:"size:64;not null;index" json:"type"`
	OldValue     string           `gorm:"type:text" json:"oldValue,omitempty"`
	NewValue     string           `gorm:"type:text" json:"newValue,omitempty"`
	CommentBody  string           `gorm:"type:text" json:"commentBody,omitempty"`
	LinkPreviews []LinkPreview    `gorm:"type:json;serializer:json" json:"linkPreviews,omitempty"`
	CreatedAt    time.Time        `gorm:"autoCreateTime;index" json:"createdAt"`
}
