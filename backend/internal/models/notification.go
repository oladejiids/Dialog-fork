package models

import "time"

type NotificationType string

const (
	NotificationTypeComment NotificationType = "comment"
	// Future notification types can be added here
	// NotificationTypeMention NotificationType = "mention"
	// NotificationTypeShare   NotificationType = "share"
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
	VideoID   *string `gorm:"type:char(36);index" json:"videoId,omitempty"`
	CommentID *string `gorm:"type:char(36);index" json:"commentId,omitempty"`
	ActorID   *string `gorm:"type:char(36)" json:"actorId,omitempty"` // User who triggered the notification
	Actor     *User   `gorm:"foreignKey:ActorID;references:ID;constraint:OnUpdate:CASCADE,OnDelete:SET NULL;" json:"actor,omitempty"`
}

func (Notification) TableName() string {
	return "notifications"
}
