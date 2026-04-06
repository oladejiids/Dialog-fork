package models

import (
	"time"

	"github.com/google/uuid"
	"gorm.io/gorm"
)

// APIKey represents a user-generated API key for MCP and service-to-service access
type APIKey struct {
	ID         uuid.UUID  `gorm:"type:char(36);primary_key" json:"id"`
	UserID     string     `gorm:"type:char(36);not null;index:idx_api_keys_user" json:"userId"`
	TeamID     string     `gorm:"type:char(36);not null;index:idx_api_keys_team" json:"teamId"`
	Name       string     `gorm:"size:255;not null" json:"name"`
	KeyHash    string     `gorm:"size:255;not null;uniqueIndex:idx_api_keys_hash" json:"-"`
	CreatedAt  time.Time  `gorm:"not null" json:"createdAt"`
	LastUsedAt *time.Time `json:"lastUsedAt,omitempty"`

	// Relations
	User *User `gorm:"foreignKey:UserID;references:ID;constraint:OnUpdate:CASCADE,OnDelete:CASCADE;" json:"-"`
	Team *Team `gorm:"foreignKey:TeamID;references:ID;constraint:OnUpdate:CASCADE,OnDelete:CASCADE;" json:"-"`
}

// APICallLog represents a logged API call made with an API key
type APICallLog struct {
	ID         uuid.UUID `gorm:"type:char(36);primary_key" json:"id"`
	APIKeyID   uuid.UUID `gorm:"type:char(36);not null;index:idx_api_logs_key" json:"apiKeyId"`
	Endpoint   string    `gorm:"size:512;not null" json:"endpoint"`
	Method     string    `gorm:"size:10;not null" json:"method"`
	StatusCode int       `json:"statusCode"`
	Timestamp  time.Time `gorm:"not null;index:idx_api_logs_timestamp" json:"timestamp"`

	// Relations
	APIKey *APIKey `gorm:"foreignKey:APIKeyID;references:ID;constraint:OnUpdate:CASCADE,OnDelete:CASCADE;" json:"-"`
}

// BeforeCreate hooks
func (a *APIKey) BeforeCreate(tx *gorm.DB) error {
	if a.ID == uuid.Nil {
		a.ID = uuid.New()
	}
	return nil
}

func (l *APICallLog) BeforeCreate(tx *gorm.DB) error {
	if l.ID == uuid.Nil {
		l.ID = uuid.New()
	}
	return nil
}
