package models

import (
	"time"

	"github.com/google/uuid"
)

type Call struct {
	ID        uuid.UUID  `gorm:"type:uuid;primary_key;default:gen_random_uuid()" json:"id"`
	ProjectSlug string     `gorm:"index;not null" json:"projectSlug"`
	RoomName  string     `gorm:"unique;not null" json:"roomName"`
	Title     string     `gorm:"not null" json:"title"`
	Status    string     `gorm:"default:'scheduled';index" json:"status"`
	StartedAt *time.Time `json:"startedAt,omitempty"`
	EndedAt   *time.Time `json:"endedAt,omitempty"`
	CreatedBy uuid.UUID  `gorm:"type:uuid" json:"createdBy"`
	CreatedAt time.Time  `gorm:"default:CURRENT_TIMESTAMP" json:"createdAt"`
}

type CallParticipant struct {
	ID                  uuid.UUID  `gorm:"type:uuid;primary_key;default:gen_random_uuid()" json:"id"`
	CallID              uuid.UUID  `gorm:"type:uuid;not null;index" json:"callId"`
	UserID              *uuid.UUID `gorm:"type:uuid" json:"userId,omitempty"`
	ParticipantIdentity string     `gorm:"not null" json:"participantIdentity"`
	DisplayName         string     `gorm:"not null" json:"displayName"`
	JoinedAt            time.Time  `gorm:"default:CURRENT_TIMESTAMP" json:"joinedAt"`
	LeftAt              *time.Time `json:"leftAt,omitempty"`
}

type CallRecording struct {
	ID          uuid.UUID  `gorm:"type:uuid;primary_key;default:gen_random_uuid()" json:"id"`
	CallID      uuid.UUID  `gorm:"type:uuid;not null" json:"callId"`
	Call        Call       `gorm:"foreignKey:CallID;references:ID;constraint:OnDelete:CASCADE;" json:"-"`
	EgressID    string     `gorm:"unique;not null" json:"egressId"`
	StoragePath string     `json:"storagePath"`
	Status      string     `gorm:"default:'processing'" json:"status"`
	VideoID     *string    `gorm:"type:char(36)" json:"videoId,omitempty"`
	Video       *Video     `gorm:"foreignKey:VideoID;references:ID;constraint:OnDelete:CASCADE;" json:"-"`
	TeamID      string     `gorm:"type:char(36)" json:"teamId"`
	CreatedAt   time.Time  `gorm:"default:CURRENT_TIMESTAMP" json:"createdAt"`
	CompletedAt *time.Time `json:"completedAt,omitempty"`
}

