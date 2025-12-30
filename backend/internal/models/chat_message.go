package models

import (
	"time"

	"github.com/google/uuid"
	"gorm.io/gorm"
)

type ChatMessage struct {
	ID     uuid.UUID  `gorm:"type:char(36);primary_key" json:"id"`
	CallID uuid.UUID  `gorm:"type:char(36);not null;index" json:"callId"`
	UserID *uuid.UUID `gorm:"type:char(36);index" json:"userId,omitempty"`

	// Guest tracking (for messages before signup)
	GuestID *string `gorm:"type:char(36);index" json:"guestId,omitempty"`

	SenderName     string     `gorm:"not null" json:"senderName"`
	SenderIdentity string     `gorm:"not null" json:"senderIdentity"`
	Text           string     `gorm:"type:text;not null" json:"text"`
	IsBot          bool       `gorm:"default:false" json:"isBot"`
	ReplyToID      *uuid.UUID `gorm:"type:char(36);index" json:"replyToId,omitempty"`
	CreatedAt      time.Time  `gorm:"autoCreateTime;index" json:"createdAt"`

	// Associations
	ReplyTo *ChatMessage `gorm:"foreignKey:ReplyToID" json:"replyTo,omitempty"`
}

// BeforeCreate hook to generate UUID for new records
func (cm *ChatMessage) BeforeCreate(tx *gorm.DB) error {
	if cm.ID == uuid.Nil {
		cm.ID = uuid.New()
	}
	return nil
}
