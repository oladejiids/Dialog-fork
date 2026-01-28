package models

import (
	"time"

	"github.com/google/uuid"
	"gorm.io/gorm"
)

// Transcript represents a complete transcription session for a call
type Transcript struct {
	ID            uuid.UUID  `gorm:"type:char(36);primary_key" json:"id"`
	CallID        uuid.UUID  `gorm:"type:char(36);not null;index" json:"callId"`
	Status        string     `gorm:"size:20;not null;default:'active';index" json:"status"`
	Language      string     `gorm:"size:10;default:'en'" json:"language"`
	StartedAt     time.Time  `gorm:"not null;default:CURRENT_TIMESTAMP" json:"startedAt"`
	CompletedAt   *time.Time `json:"completedAt,omitempty"`
	TotalSegments int        `gorm:"default:0" json:"totalSegments"`
	TotalWords    int        `gorm:"default:0" json:"totalWords"`
	CreatedAt     time.Time  `gorm:"autoCreateTime" json:"createdAt"`
	UpdatedAt     time.Time  `gorm:"autoUpdateTime" json:"updatedAt"`

	// Relations
	Call     *Call                `gorm:"foreignKey:CallID;references:ID;constraint:OnDelete:CASCADE;" json:"call,omitempty"`
	Segments []TranscriptSegment  `gorm:"foreignKey:TranscriptID" json:"segments,omitempty"`
	Speakers []TranscriptSpeaker  `gorm:"foreignKey:TranscriptID" json:"speakers,omitempty"`
}

// TranscriptSegment represents a single utterance in the transcript
type TranscriptSegment struct {
	ID                  uuid.UUID  `gorm:"type:char(36);primary_key" json:"id"`
	TranscriptID        uuid.UUID  `gorm:"type:char(36);not null;index" json:"transcriptId"`
	CallID              uuid.UUID  `gorm:"type:char(36);not null;index" json:"callId"`
	UserID              *uuid.UUID `gorm:"type:char(36);index" json:"userId,omitempty"`
	ParticipantIdentity *string    `gorm:"size:255;index" json:"participantIdentity,omitempty"`
	SpeakerID           *string    `gorm:"size:100" json:"speakerId,omitempty"`
	SpeakerName         *string    `gorm:"size:255" json:"speakerName,omitempty"`
	Text                string     `gorm:"type:text;not null" json:"text"`
	StartTimeMs         int64      `gorm:"not null;index" json:"startTimeMs"`
	EndTimeMs           int64      `gorm:"not null;index" json:"endTimeMs"`
	DurationMs          int64      `gorm:"not null" json:"durationMs"`
	Confidence          *float64   `json:"confidence,omitempty"`
	IsFinal             bool       `gorm:"default:true" json:"isFinal"`
	Words               *string    `gorm:"type:text" json:"words,omitempty"`
	SequenceNumber      int        `gorm:"not null;index" json:"sequenceNumber"`
	CreatedAt           time.Time  `gorm:"autoCreateTime" json:"createdAt"`

	// Relations
	Transcript *Transcript `gorm:"foreignKey:TranscriptID;references:ID;constraint:OnDelete:CASCADE;" json:"transcript,omitempty"`
	Call       *Call       `gorm:"foreignKey:CallID;references:ID;constraint:OnDelete:CASCADE;" json:"call,omitempty"`
	User       *User       `gorm:"foreignKey:UserID;references:ID;constraint:OnDelete:SET NULL;" json:"user,omitempty"`
}

// TranscriptSpeaker maps STT speaker IDs to actual participants
type TranscriptSpeaker struct {
	ID                  uuid.UUID  `gorm:"type:char(36);primary_key" json:"id"`
	TranscriptID        uuid.UUID  `gorm:"type:char(36);not null;index" json:"transcriptId"`
	SpeakerID           string     `gorm:"size:100;not null" json:"speakerId"`
	UserID              *uuid.UUID `gorm:"type:char(36)" json:"userId,omitempty"`
	ParticipantIdentity *string    `gorm:"size:255" json:"participantIdentity,omitempty"`
	ParticipantName     *string    `gorm:"size:255" json:"participantName,omitempty"`
	TotalSegments       int        `gorm:"default:0" json:"totalSegments"`
	TotalDurationMs     int64      `gorm:"default:0" json:"totalDurationMs"`
	FirstSpokeAtMs      *int64     `json:"firstSpokeAtMs,omitempty"`
	LastSpokeAtMs       *int64     `json:"lastSpokeAtMs,omitempty"`
	MappingConfidence   float64    `gorm:"default:0.0" json:"mappingConfidence"`
	CreatedAt           time.Time  `gorm:"autoCreateTime" json:"createdAt"`
	UpdatedAt           time.Time  `gorm:"autoUpdateTime" json:"updatedAt"`

	// Relations
	Transcript *Transcript `gorm:"foreignKey:TranscriptID;references:ID;constraint:OnDelete:CASCADE;" json:"transcript,omitempty"`
	User       *User       `gorm:"foreignKey:UserID;references:ID;constraint:OnDelete:SET NULL;" json:"user,omitempty"`
}

// BeforeCreate hooks
func (t *Transcript) BeforeCreate(tx *gorm.DB) error {
	if t.ID == uuid.Nil {
		t.ID = uuid.New()
	}
	return nil
}

func (ts *TranscriptSegment) BeforeCreate(tx *gorm.DB) error {
	if ts.ID == uuid.Nil {
		ts.ID = uuid.New()
	}
	return nil
}

func (tsp *TranscriptSpeaker) BeforeCreate(tx *gorm.DB) error {
	if tsp.ID == uuid.Nil {
		tsp.ID = uuid.New()
	}
	return nil
}
