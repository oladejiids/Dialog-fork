package models

import (
	"time"

	"github.com/google/uuid"
	"gorm.io/datatypes"
	"gorm.io/gorm"
)

type SessionStatus string

const (
	SessionStatusActive SessionStatus = "active"
	SessionStatusPaused SessionStatus = "paused"
	SessionStatusEnded  SessionStatus = "ended"
)

type BlockerStatus string

const (
	BlockerStatusNone         BlockerStatus = "none"
	BlockerStatusWaitingFor   BlockerStatus = "waiting_for_someone"
	BlockerStatusWaitingOnDev BlockerStatus = "waiting_on_dev_feedback"
	BlockerStatusNeedDesign   BlockerStatus = "need_design_review"
	BlockerStatusOther        BlockerStatus = "other"
)

type SessionReviewStatus string

const (
	SessionReviewStatusPending            SessionReviewStatus = "pending"
	SessionReviewStatusApproved           SessionReviewStatus = "approved"
	SessionReviewStatusChangesRequested   SessionReviewStatus = "changes_requested"
	SessionReviewStatusDiscussionRequired SessionReviewStatus = "discussion_required"
)

type Session struct {
	ID               uuid.UUID     `gorm:"type:char(36);primary_key" json:"id"`
	UserID           string        `gorm:"type:char(36);not null;index" json:"userId"`
	TeamID           string        `gorm:"type:char(36);not null;index" json:"teamId"`
	StartTime        time.Time     `gorm:"not null" json:"startTime"`
	LastActiveAt     time.Time     `gorm:"not null" json:"lastActiveAt"`
	EndTime          *time.Time    `json:"endTime,omitempty"`
	PausedAt         *time.Time    `json:"pausedAt,omitempty"`
	TotalDurationSec int64         `gorm:"not null;default:0" json:"totalDurationSeconds"`
	Status           SessionStatus `gorm:"size:20;not null;default:'active'" json:"status"`
	LocationName     string        `gorm:"size:255" json:"locationName"`
	LocationLat      float64       `gorm:"type:decimal(10,8)" json:"locationLat"`
	LocationLng      float64       `gorm:"type:decimal(11,8)" json:"locationLng"`
	SessionNumber    int           `gorm:"not null" json:"sessionNumber"`
	LocalDate        string        `gorm:"size:10;index;not null" json:"localDate"` // YYYY-MM-DD
	ReminderSent     bool          `gorm:"not null;default:false" json:"reminderSent"`
	Timezone         string        `gorm:"size:50" json:"timezone"`

	Tasks      []SessionTask      `gorm:"foreignKey:SessionID;constraint:OnUpdate:CASCADE,OnDelete:CASCADE" json:"tasks"`
	Updates    []SessionUpdate    `gorm:"foreignKey:SessionID;constraint:OnUpdate:CASCADE,OnDelete:CASCADE" json:"updates"`
	Reflection *SessionReflection `gorm:"foreignKey:SessionID" json:"reflection,omitempty"`
}

func (s *Session) BeforeCreate(tx *gorm.DB) error {
	if s.ID == uuid.Nil {
		s.ID = uuid.New()
	}
	return nil
}

type SessionTask struct {
	ID              uint      `gorm:"primaryKey" json:"id"`
	SessionID       uuid.UUID `gorm:"type:char(36);index;not null" json:"sessionId"`
	TaskID          uint      `gorm:"index;not null" json:"taskId"`
	ProjectSlug     string    `gorm:"size:255;not null" json:"projectSlug"`
	TaskNumber      int64     `gorm:"not null" json:"taskNumber"`
	TaskTitle       string    `gorm:"size:255" json:"taskTitle"`
	Progress        int       `gorm:"not null;default:0" json:"progress"`
	State           string    `gorm:"size:32" json:"state"`
	DurationSeconds int64     `gorm:"not null;default:0" json:"durationSeconds"`
	UserName        string    `gorm:"size:255" json:"userName"`
	CreatedAt       time.Time `json:"createdAt"`
}

type SessionUpdate struct {
	ID         uint      `gorm:"primaryKey" json:"id"`
	SessionID  uuid.UUID `gorm:"type:char(36);index;not null" json:"sessionId"`
	UpdateType string    `gorm:"size:20;not null" json:"updateType"` // text, audio, video
	Content    string    `gorm:"type:text" json:"content"`
	VideoID    *string   `gorm:"size:36" json:"videoID,omitempty"`
	CreatedAt  time.Time `json:"createdAt"`
}

type SessionReflection struct {
	SessionID          uuid.UUID           `gorm:"type:char(36);primaryKey" json:"sessionId"`
	VideoID            *string             `gorm:"size:36" json:"videoId,omitempty"`
	AudioURL           *string             `gorm:"size:1024" json:"audioUrl,omitempty"`
	TextSummary        *string             `gorm:"type:text" json:"textSummary,omitempty"`
	Collaborators      datatypes.JSON      `gorm:"type:json" json:"collaborators,omitempty"`
	Blocker            BlockerStatus       `gorm:"size:50;not null;default:'none'" json:"blocker"`
	BlockerDescription *string             `gorm:"type:text" json:"blockerDescription,omitempty"`
	WaitingOnMemberID  *string             `gorm:"size:36" json:"waitingOnMemberId,omitempty"`
	MeetingLink        *string             `gorm:"size:1024" json:"meetingLink,omitempty"`
	ReviewStatus       SessionReviewStatus `gorm:"size:30;not null;default:'pending'" json:"reviewStatus"`
	ReviewedByID       *string             `gorm:"size:36" json:"reviewedById,omitempty"`
	ReviewedAt         *time.Time          `json:"reviewedAt,omitempty"`
	HardBlock          bool                `gorm:"not null;default:false" json:"hardBlock"`
	CreatedAt          time.Time           `json:"createdAt"`

	CollaboratorDetails    []User `gorm:"-" json:"collaboratorDetails,omitempty"`
	WaitingOnMemberDetails *User  `gorm:"-" json:"waitingOnMemberDetails,omitempty"`
}

type DayStats struct {
	ID             uint       `gorm:"primaryKey" json:"id"`
	UserID         string     `gorm:"type:char(36);not null;index:idx_day_stats_user_date,priority:1" json:"userId"`
	LocalDate      string     `gorm:"size:10;not null;index:idx_day_stats_user_date,priority:2" json:"localDate"` // YYYY-MM-DD
	GoodMorningAt  time.Time  `gorm:"not null" json:"goodMorningAt"`
	EndOfDayAt     *time.Time `json:"endOfDayAt,omitempty"`
	TotalSessions  int        `gorm:"not null;default:0" json:"totalSessions"`
	TotalWorkedSec int64      `gorm:"not null;default:0" json:"totalWorkedSeconds"`
	CreatedAt      time.Time  `json:"createdAt"`
	UpdatedAt      time.Time  `json:"updatedAt"`
}
