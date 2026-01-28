package models

import (
	"time"

	"github.com/google/uuid"
	"gorm.io/gorm"
)

type ActivityType string

const (
	ActivityTypeJoin             ActivityType = "join"
	ActivityTypeLeave            ActivityType = "leave"
	ActivityTypeMicChange        ActivityType = "mic_change"
	ActivityTypeSpeakerChange    ActivityType = "speaker_change"
	ActivityTypeCameraChange     ActivityType = "camera_change"
	ActivityTypeCaptionChange    ActivityType = "caption_change"
	ActivityTypeScreenShareStart ActivityType = "screen_share_start"
	ActivityTypeScreenShareStop  ActivityType = "screen_share_stop"
	ActivityTypeHandRaise        ActivityType = "hand_raise"
	ActivityTypeHandLower        ActivityType = "hand_lower"
	ActivityTypeEmojiReaction    ActivityType = "emoji_reaction"
)

type DeviceType int

const (
	DeviceTypeMicrophone DeviceType = iota
	DeviceTypeSpeaker
	DeviceTypeCamera
)

type ToggleAction int

const (
	ToggleActionDisable ToggleAction = iota
	ToggleActionEnable
)

type CallActivity struct {
	ID             uuid.UUID    `gorm:"type:char(36);primary_key" json:"id"`
	CallID         uuid.UUID    `gorm:"type:char(36);not null;index" json:"callId"`
	UserID         uuid.UUID    `gorm:"type:char(36);not null;index" json:"userId"`
	ActivityType   ActivityType `gorm:"not null;index" json:"activityType"`
	Timestamp      time.Time    `gorm:"not null;index" json:"timestamp"`
	Details        string       `gorm:"type:text" json:"details"`
	IdempotencyKey *string      `gorm:"type:varchar(255);uniqueIndex:,where:idempotency_key IS NOT NULL AND idempotency_key != ''" json:"idempotencyKey,omitempty"` // Prevent duplicates (partial unique index)
	CreatedAt      time.Time    `gorm:"autoCreateTime" json:"createdAt"`
}

func (ca *CallActivity) BeforeCreate(tx *gorm.DB) error {
	if ca.ID == uuid.Nil {
		ca.ID = uuid.New()
	}
	if ca.Timestamp.IsZero() {
		ca.Timestamp = time.Now()
	}
	return nil
}

type ActivityDetails struct {
	From       string `json:"from,omitempty"`
	To         string `json:"to,omitempty"`
	FromName   string `json:"fromName,omitempty"`
	ToName     string `json:"toName,omitempty"`
	State      string `json:"state,omitempty"`
	DeviceID   string `json:"deviceId,omitempty"`
	DeviceName string `json:"deviceName,omitempty"`
	Emoji      string `json:"emoji,omitempty"`
	Message    string `json:"message,omitempty"`
}

type CallParticipationSummary struct {
	ID                           uuid.UUID  `gorm:"type:char(36);primary_key" json:"id"`
	CallID                       uuid.UUID  `gorm:"type:char(36);not null;uniqueIndex:idx_call_user" json:"callId"`
	UserID                       uuid.UUID  `gorm:"type:char(36);not null;uniqueIndex:idx_call_user" json:"userId"`
	FirstJoinAt                  *time.Time `json:"firstJoinAt,omitempty"`
	LastLeaveAt                  *time.Time `json:"lastLeaveAt,omitempty"`
	TotalDurationSeconds         int        `gorm:"default:0" json:"totalDurationSeconds"`
	JoinCount                    int        `gorm:"default:0" json:"joinCount"`
	MicEnabledDurationSeconds    int        `gorm:"default:0" json:"micEnabledDurationSeconds"`
	CameraEnabledDurationSeconds int        `gorm:"default:0" json:"cameraEnabledDurationSeconds"`
	ScreenShareDurationSeconds   int        `gorm:"default:0" json:"screenShareDurationSeconds"`
	CreatedAt                    time.Time  `gorm:"autoCreateTime" json:"createdAt"`
	UpdatedAt                    time.Time  `gorm:"autoUpdateTime" json:"updatedAt"`
}

func (cps *CallParticipationSummary) BeforeCreate(tx *gorm.DB) error {
	if cps.ID == uuid.Nil {
		cps.ID = uuid.New()
	}
	return nil
}

type Device struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

type DeviceToggleRequest struct {
	CallID     uuid.UUID
	UserID     uuid.UUID
	DeviceType DeviceType
	Action     ToggleAction
	Device     Device
}

type DeviceSwitchRequest struct {
	CallID         uuid.UUID
	UserID         uuid.UUID
	DeviceType     DeviceType
	FromDevice     Device
	ToDevice       Device
	IdempotencyKey string
}
