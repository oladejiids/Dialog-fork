package models

import (
	"time"

	"github.com/google/uuid"
)

type ChatMessage struct {
	ID             uuid.UUID    `gorm:"type:uuid;primary_key;default:gen_random_uuid()" json:"id"`
	CallID         uuid.UUID    `gorm:"type:uuid;not null;index" json:"callId"`
	UserID         *uuid.UUID   `gorm:"type:uuid;index" json:"userId,omitempty"`
	SenderName     string       `gorm:"not null" json:"senderName"`
	SenderIdentity string       `gorm:"not null" json:"senderIdentity"`
	Text           string       `gorm:"type:text;not null" json:"text"`
	IsBot          bool         `gorm:"default:false" json:"isBot"`
	ReplyToID      *uuid.UUID   `gorm:"type:uuid;index" json:"replyToId,omitempty"`
	CreatedAt      time.Time    `gorm:"default:CURRENT_TIMESTAMP;index" json:"createdAt"`

	// Associations
	ReplyTo *ChatMessage `gorm:"foreignKey:ReplyToID" json:"replyTo,omitempty"`
}
