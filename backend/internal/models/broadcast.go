package models

import (
	"time"

	"github.com/google/uuid"
	"gorm.io/gorm"
)

type BroadcastMessageType string

const (
	BroadcastTypeDecision BroadcastMessageType = "Decision"
	BroadcastTypeRequest  BroadcastMessageType = "Request"
	BroadcastTypeIdea     BroadcastMessageType = "Idea"
	BroadcastTypeQuestion BroadcastMessageType = "Question"
)

type BroadcastMessage struct {
	ID              uuid.UUID            `gorm:"type:char(36);primary_key" json:"id"`
	TeamID          string               `gorm:"type:char(36);not null;index" json:"teamId"`
	AuthorID        string               `gorm:"type:char(36);not null" json:"authorId"`
	AuthorName      string               `gorm:"size:255" json:"authorName"`
	AuthorAvatarUrl string               `gorm:"size:1024" json:"authorAvatarUrl"`
	Content         string               `gorm:"type:text;not null" json:"content"`
	LinkPreviews    []LinkPreview        `gorm:"type:json;serializer:json" json:"linkPreviews,omitempty"`
	Type            BroadcastMessageType `gorm:"size:20;not null" json:"type"`
	RelatedItem     string               `gorm:"size:255" json:"relatedItem"`
	RelatedItemIcon string               `gorm:"size:50" json:"relatedItemIcon"`
	IsClosed        bool                 `gorm:"default:false" json:"isClosed"`
	ReplyCount      int                  `gorm:"default:0" json:"replyCount"`
	CreatedAt       time.Time            `gorm:"autoCreateTime" json:"createdAt"`
	UpdatedAt       time.Time            `gorm:"autoUpdateTime" json:"updatedAt"`

	Replies []BroadcastReply `gorm:"foreignKey:BroadcastID;constraint:OnDelete:CASCADE" json:"replies,omitempty"`
}

func (b *BroadcastMessage) BeforeCreate(tx *gorm.DB) error {
	if b.ID == uuid.Nil {
		b.ID = uuid.New()
	}
	return nil
}

type BroadcastReply struct {
	ID              uuid.UUID     `gorm:"type:char(36);primary_key" json:"id"`
	BroadcastID     uuid.UUID     `gorm:"type:char(36);not null;index" json:"broadcastId"`
	AuthorID        string        `gorm:"type:char(36);not null" json:"authorId"`
	AuthorName      string        `gorm:"size:255" json:"authorName"`
	AuthorAvatarUrl string        `gorm:"size:1024" json:"authorAvatarUrl"`
	Content         string        `gorm:"type:text;not null" json:"content"`
	LinkPreviews    []LinkPreview `gorm:"type:json;serializer:json" json:"linkPreviews,omitempty"`
	CreatedAt       time.Time     `gorm:"autoCreateTime" json:"createdAt"`
}

func (r *BroadcastReply) BeforeCreate(tx *gorm.DB) error {
	if r.ID == uuid.Nil {
		r.ID = uuid.New()
	}
	return nil
}
