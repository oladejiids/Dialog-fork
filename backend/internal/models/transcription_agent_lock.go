package models

import (
	"time"

	"github.com/google/uuid"
	"gorm.io/gorm"
)

// TranscriptionAgentLock prevents multiple transcription agents from working on the same call
type TranscriptionAgentLock struct {
	ID              uuid.UUID `gorm:"type:char(36);primary_key" json:"id"`
	CallID          uuid.UUID `gorm:"type:char(36);not null;uniqueIndex;index" json:"callId"`
	RoomName        string    `gorm:"size:255;not null;uniqueIndex;index" json:"roomName"`
	AgentIdentity   string    `gorm:"size:255;not null" json:"agentIdentity"`
	AcquiredAt      time.Time `gorm:"not null;index" json:"acquiredAt"`
	ExpiresAt       time.Time `gorm:"not null;index" json:"expiresAt"`
	ReleasedAt      *time.Time `gorm:"index" json:"releasedAt,omitempty"`
	CreatedAt       time.Time `gorm:"autoCreateTime" json:"createdAt"`
	UpdatedAt       time.Time `gorm:"autoUpdateTime" json:"updatedAt"`

	// Relations
	Call *Call `gorm:"foreignKey:CallID;references:ID;constraint:OnDelete:CASCADE;" json:"call,omitempty"`
}

// BeforeCreate hook
func (t *TranscriptionAgentLock) BeforeCreate(tx *gorm.DB) error {
	if t.ID == uuid.Nil {
		t.ID = uuid.New()
	}
	return nil
}

// IsExpired checks if the lock has expired
func (t *TranscriptionAgentLock) IsExpired() bool {
	return time.Now().After(t.ExpiresAt)
}

// IsActive checks if the lock is currently active (not released and not expired)
func (t *TranscriptionAgentLock) IsActive() bool {
	return t.ReleasedAt == nil && !t.IsExpired()
}
