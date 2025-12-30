package models

import (
	"time"

	"github.com/google/uuid"
	"gorm.io/datatypes"
	"gorm.io/gorm"
)

type OrganizerAssignment struct {
	UserID     uuid.UUID `json:"userId"`
	AssignedAt time.Time `json:"assignedAt"`
	Reason     string    `json:"reason"` // "initial", "transfer_timeout", "transfer_left"
}

type Call struct {
	ID                      uuid.UUID                                `gorm:"type:char(36);primary_key" json:"id"`
	ProjectSlug             string                                   `gorm:"index;not null" json:"projectSlug"`
	RoomName                string                                   `gorm:"unique;not null" json:"roomName"`
	MeetingCode             string                                   `gorm:"unique;index;size:20" json:"meetingCode"`
	Title                   string                                   `gorm:"not null" json:"title"`
	Description             string                                   `gorm:"type:text" json:"description,omitempty"`
	Status                  string                                   `gorm:"default:'scheduled';index" json:"status"`
	ScheduledStartTime      *time.Time                               `gorm:"index" json:"scheduledStartTime,omitempty"`
	ScheduledEndTime        *time.Time                               `json:"scheduledEndTime,omitempty"`
	Timezone                string                                   `gorm:"size:100" json:"timezone,omitempty"`
	RecurrenceRule          string                                   `gorm:"type:text" json:"recurrenceRule,omitempty"`
	RecurrenceEndDate       *time.Time                               `json:"recurrenceEndDate,omitempty"`
	Location                string                                   `gorm:"size:255" json:"location,omitempty"`
	ParentCallID            *uuid.UUID                               `gorm:"type:char(36);index" json:"parentCallId,omitempty"`
	InvitedUserIDs          datatypes.JSONSlice[string]              `gorm:"type:text" json:"invitedUserIds,omitempty" swaggertype:"array,string"`
	InviteWholeTeam         bool                                     `gorm:"default:false" json:"inviteWholeTeam"`

	// Guest access controls
	GuestsAllowed bool       `gorm:"default:false" json:"guestsAllowed"`
	Visibility    string     `gorm:"default:'team';size:20" json:"visibility"` // "public", "team", "private"
	TeamID        *uuid.UUID `gorm:"type:char(36);index" json:"teamId,omitempty"`

	StartedAt               *time.Time                               `json:"startedAt,omitempty"`
	EndedAt                 *time.Time                               `json:"endedAt,omitempty"`
	CreatedBy               *uuid.UUID                               `gorm:"type:char(36)" json:"createdBy"`
	CreatedAt               time.Time                                `gorm:"autoCreateTime" json:"createdAt"`
	UpdatedAt               time.Time                                `gorm:"autoUpdateTime" json:"updatedAt"`
	OrganizerUserID         *uuid.UUID                               `gorm:"type:char(36)" json:"organizerUserId"`
	OrganizerHistory        datatypes.JSONSlice[OrganizerAssignment] `gorm:"type:text" json:"organizerHistory" swaggerignore:"true"`
	ActiveParticipantCount  int                                      `gorm:"default:0" json:"activeParticipantCount"`
	LastEmptyAt             *time.Time                               `gorm:"index" json:"lastEmptyAt,omitempty"`
	IsRecordingActive       bool                                     `json:"isRecordingActive" gorm:"-"`
	ActiveRecordingEgressID string                                   `json:"activeRecordingEgressId" gorm:"-"`
}

// BeforeCreate hook to generate UUID for new records
func (c *Call) BeforeCreate(tx *gorm.DB) error {
	if c.ID == uuid.Nil {
		c.ID = uuid.New()
	}
	return nil
}

type CallParticipant struct {
	ID                  uuid.UUID  `gorm:"type:char(36);primary_key" json:"id"`
	CallID              uuid.UUID  `gorm:"type:char(36);not null;index" json:"callId"`
	UserID              *uuid.UUID `gorm:"type:char(36)" json:"userId,omitempty"`
	ParticipantIdentity string     `gorm:"not null" json:"participantIdentity"`
	DisplayName         string     `gorm:"not null" json:"displayName"`
	JoinedAt            time.Time  `gorm:"autoCreateTime" json:"joinedAt"`
	LeftAt              *time.Time `json:"leftAt,omitempty"`
}

// BeforeCreate hook to generate UUID for new records
func (cp *CallParticipant) BeforeCreate(tx *gorm.DB) error {
	if cp.ID == uuid.Nil {
		cp.ID = uuid.New()
	}
	return nil
}

type CallRecording struct {
	ID          uuid.UUID  `gorm:"type:char(36);primary_key" json:"id"`
	CallID      uuid.UUID  `gorm:"type:char(36);not null" json:"callId"`
	Call        Call       `gorm:"foreignKey:CallID;references:ID;constraint:OnDelete:CASCADE;" json:"-"`
	EgressID    string     `gorm:"unique;not null" json:"egressId"`
	StoragePath string     `json:"storagePath"`
	Status      string     `gorm:"default:'processing'" json:"status"`
	VideoID     *string    `gorm:"type:char(36)" json:"videoId,omitempty"`
	Video       *Video     `gorm:"foreignKey:VideoID;references:ID;constraint:OnDelete:CASCADE;" json:"-"`
	TeamID      string     `gorm:"type:char(36)" json:"teamId"`
	CreatedAt   time.Time  `gorm:"autoCreateTime" json:"createdAt"`
	CompletedAt *time.Time `json:"completedAt,omitempty"`
}

// BeforeCreate hook to generate UUID for new records
func (cr *CallRecording) BeforeCreate(tx *gorm.DB) error {
	if cr.ID == uuid.Nil {
		cr.ID = uuid.New()
	}
	return nil
}

type UserCallRSVP struct {
	ID        uuid.UUID `gorm:"type:char(36);primary_key" json:"id"`
	CallID    uuid.UUID `gorm:"type:char(36);not null;index" json:"callId"`
	Call      Call      `gorm:"foreignKey:CallID;references:ID;constraint:OnDelete:CASCADE;" json:"-"`
	UserID    uuid.UUID `gorm:"type:char(36);not null;index" json:"userId"`
	Status    string    `gorm:"default:'awaiting';index" json:"status"` // 'accepted', 'declined', 'tentative', 'awaiting'
	CreatedAt time.Time `gorm:"autoCreateTime" json:"createdAt"`
	UpdatedAt time.Time `gorm:"autoUpdateTime" json:"updatedAt"`
}

// BeforeCreate hook to generate UUID for new records
func (r *UserCallRSVP) BeforeCreate(tx *gorm.DB) error {
	if r.ID == uuid.Nil {
		r.ID = uuid.New()
	}
	return nil
}
