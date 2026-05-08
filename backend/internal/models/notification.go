package models

import "time"

type NotificationType string

const (
	NotificationTypeComment                NotificationType = "comment"
	NotificationTypeMention                NotificationType = "mention"
	NotificationTypeTaskAssigned           NotificationType = "task_assigned"
	NotificationTypeTaskComment            NotificationType = "task_comment"
	NotificationTypeTaskMention            NotificationType = "task_mention"
	NotificationTypeSessionReminder        NotificationType = "session_reminder"
	NotificationTypeCompTierUpdated        NotificationType = "comp_tier_updated"
	NotificationTypeCompCycleReady         NotificationType = "comp_cycle_ready"
	NotificationTypeCompManagerApproved    NotificationType = "comp_manager_approved"
	NotificationTypeCompContractorAccepted NotificationType = "comp_contractor_accepted"
	NotificationTypeCompManagerOverride    NotificationType = "comp_manager_override"
	// Accountability Dashboard (Wave 3)
	NotificationTypeComplianceBreach NotificationType = "compliance_breach"
	NotificationTypeLeaveRequested   NotificationType = "leave_requested"
	NotificationTypeLeaveDecided     NotificationType = "leave_decided"
)

// Notification represents a user notification
type Notification struct {
	ID        string           `gorm:"type:char(36);primaryKey" json:"id"`
	UserID    string           `gorm:"type:char(36);index:idx_notifications_user_read,priority:1;index:idx_notifications_user_created,priority:1;not null" json:"userId"`
	User      User             `gorm:"foreignKey:UserID;references:ID;constraint:OnUpdate:CASCADE,OnDelete:CASCADE;" json:"-"`
	Type      NotificationType `gorm:"size:32;not null" json:"type"`
	Title     string           `gorm:"size:255;not null" json:"title"`
	Message   string           `gorm:"type:text;not null" json:"message"`
	LinkURL   *string          `gorm:"size:1024" json:"linkUrl,omitempty"`
	Read      bool             `gorm:"default:false;index:idx_notifications_user_read,priority:2;not null" json:"read"`
	CreatedAt time.Time        `gorm:"index:idx_notifications_user_created,priority:2;not null" json:"createdAt"`
	ReadAt    *time.Time       `json:"readAt,omitempty"`

	// Optional metadata for specific notification types
	VideoID     *string `gorm:"type:char(36);index" json:"videoId,omitempty"`
	CommentID   *string `gorm:"type:char(36);index" json:"commentId,omitempty"`
	TaskID      *uint   `gorm:"index" json:"taskId,omitempty"`
	TaskNumber  *int64  `gorm:"index" json:"taskNumber,omitempty"`
	ProjectSlug *string `gorm:"size:255;index" json:"projectSlug,omitempty"`
	ActorID     *string `gorm:"type:char(36)" json:"actorId,omitempty"` // User who triggered the notification
	Actor       *User   `gorm:"foreignKey:ActorID;references:ID;constraint:OnUpdate:CASCADE,OnDelete:SET NULL;" json:"actor,omitempty"`
}

func (Notification) TableName() string {
	return "notifications"
}
