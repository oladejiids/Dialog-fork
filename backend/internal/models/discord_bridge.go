package models

import (
	"time"

	"github.com/google/uuid"
	"gorm.io/gorm"
)

const (
	DiscordLinkStatusPending = "pending"
	DiscordLinkStatusLinked  = "linked"
)

const (
	DiscordTimezoneSourceManual         = "manual"
	DiscordTimezoneSourceDialogInferred = "dialog_inferred"
	DiscordTimezoneSourceDefault        = "default"
	DiscordTimezoneSourceFallback       = "fallback"
)

type DiscordUserLink struct {
	ID               string     `gorm:"type:char(36);primaryKey" json:"id"`
	TeamID           string     `gorm:"type:char(36);index:idx_discord_user_link_unique,unique;not null" json:"teamId"`
	UserID           string     `gorm:"type:char(36);index:idx_discord_user_link_unique,unique;not null" json:"userId"`
	DiscordUserID    *string    `gorm:"size:64;index" json:"discordUserId,omitempty"`
	DiscordUsername  *string    `gorm:"size:255" json:"discordUsername,omitempty"`
	DiscordAvatarURL *string    `gorm:"size:1024" json:"discordAvatarUrl,omitempty"`
	Status           string     `gorm:"size:32;not null;default:'pending'" json:"status"`
	Scopes           []string   `gorm:"type:json;serializer:json" json:"scopes,omitempty"`
	LinkedAt         *time.Time `json:"linkedAt,omitempty"`
	LastSyncedAt     *time.Time `json:"lastSyncedAt,omitempty"`
	OAuthState       *string    `gorm:"size:255" json:"-"`
	OAuthNonce       *string    `gorm:"size:255" json:"-"`
	CreatedAt        time.Time  `json:"createdAt"`
	UpdatedAt        time.Time  `json:"updatedAt"`
}

func (d *DiscordUserLink) BeforeCreate(tx *gorm.DB) error {
	if d.ID == "" {
		d.ID = uuid.NewString()
	}
	if d.Status == "" {
		d.Status = DiscordLinkStatusPending
	}
	return nil
}

type DiscordTeamIntegration struct {
	ID                string     `gorm:"type:char(36);primaryKey" json:"id"`
	TeamID            string     `gorm:"type:char(36);uniqueIndex;not null" json:"teamId"`
	DiscordServerID   string     `gorm:"size:64;index;not null" json:"discordServerId"`
	DiscordServerName *string    `gorm:"size:255" json:"discordServerName,omitempty"`
	Status            string     `gorm:"size:32;not null;default:'connected'" json:"status"`
	BotInstalled      bool       `gorm:"default:false" json:"botInstalled"`
	AppID             *string    `gorm:"size:64" json:"appId,omitempty"`
	BotUserID         *string    `gorm:"size:64" json:"botUserId,omitempty"`
	Permissions       *string    `gorm:"size:255" json:"permissions,omitempty"`
	ConnectedBy       string     `gorm:"type:char(36);not null" json:"connectedBy"`
	ConnectedAt       *time.Time `json:"connectedAt,omitempty"`
	InstallState      *string    `gorm:"size:255" json:"-"`
	InstallNonce      *string    `gorm:"size:255" json:"-"`
	CreatedAt         time.Time  `json:"createdAt"`
	UpdatedAt         time.Time  `json:"updatedAt"`
}

func (d *DiscordTeamIntegration) BeforeCreate(tx *gorm.DB) error {
	if d.ID == "" {
		d.ID = uuid.NewString()
	}
	if d.Status == "" {
		d.Status = "connected"
	}
	return nil
}

type DiscordOAuthState struct {
	ID        string     `gorm:"type:char(36);primaryKey" json:"id"`
	State     string     `gorm:"size:255;uniqueIndex;not null" json:"state"`
	Purpose   string     `gorm:"size:64;index;not null" json:"purpose"` // install | link
	TeamID    *string    `gorm:"type:char(36);index" json:"teamId,omitempty"`
	UserID    *string    `gorm:"type:char(36);index" json:"userId,omitempty"`
	Nonce     string     `gorm:"size:255;not null" json:"nonce"`
	ExpiresAt time.Time  `gorm:"index;not null" json:"expiresAt"`
	UsedAt    *time.Time `gorm:"index" json:"usedAt,omitempty"`
	CreatedAt time.Time  `json:"createdAt"`
}

func (s *DiscordOAuthState) BeforeCreate(tx *gorm.DB) error {
	if s.ID == "" {
		s.ID = uuid.NewString()
	}
	return nil
}

type DiscordGatewayEventReceipt struct {
	ID        string    `gorm:"type:char(36);primaryKey" json:"id"`
	TeamID    string    `gorm:"type:char(36);index:idx_discord_gateway_event_unique,unique;not null" json:"teamId"`
	EventKey  string    `gorm:"size:255;index:idx_discord_gateway_event_unique,unique;not null" json:"eventKey"`
	EventType string    `gorm:"size:64;index;not null" json:"eventType"`
	Sequence  int64     `gorm:"index" json:"sequence"`
	CreatedAt time.Time `json:"createdAt"`
}

func (e *DiscordGatewayEventReceipt) BeforeCreate(tx *gorm.DB) error {
	if e.ID == "" {
		e.ID = uuid.NewString()
	}
	return nil
}

type DiscordAuditLog struct {
	ID        string    `gorm:"type:char(36);primaryKey" json:"id"`
	TeamID    string    `gorm:"type:char(36);index;not null" json:"teamId"`
	UserID    *string   `gorm:"type:char(36);index" json:"userId,omitempty"`
	Action    string    `gorm:"size:64;index;not null" json:"action"`
	Status    string    `gorm:"size:32;index;not null" json:"status"`
	Detail    *string   `gorm:"type:text" json:"detail,omitempty"`
	CreatedAt time.Time `json:"createdAt"`
}

func (l *DiscordAuditLog) BeforeCreate(tx *gorm.DB) error {
	if l.ID == "" {
		l.ID = uuid.NewString()
	}
	return nil
}

type DiscordTimeConverterSetting struct {
	ID              string    `gorm:"type:char(36);primaryKey" json:"id"`
	TeamID          string    `gorm:"type:char(36);index:idx_discord_time_converter_setting_unique,unique;not null" json:"teamId"`
	DiscordServerID string    `gorm:"size:64;index:idx_discord_time_converter_setting_unique,unique;not null" json:"discordServerId"`
	Enabled         bool      `gorm:"not null;default:true" json:"enabled"`
	DefaultTimezone string    `gorm:"size:100;not null;default:'UTC'" json:"defaultTimezone"`
	MaxMatches      int       `gorm:"not null;default:3" json:"maxMatches"`
	CreatedBy       string    `gorm:"type:char(36);not null" json:"createdBy"`
	CreatedAt       time.Time `json:"createdAt"`
	UpdatedAt       time.Time `json:"updatedAt"`
}

func (s *DiscordTimeConverterSetting) BeforeCreate(tx *gorm.DB) error {
	if s.ID == "" {
		s.ID = uuid.NewString()
	}
	if s.DefaultTimezone == "" {
		s.DefaultTimezone = "UTC"
	}
	if s.MaxMatches <= 0 {
		s.MaxMatches = 3
	}
	return nil
}

type DiscordUserTimezonePreference struct {
	ID              string    `gorm:"type:char(36);primaryKey" json:"id"`
	TeamID          string    `gorm:"type:char(36);index:idx_discord_user_timezone_pref_unique,unique;not null" json:"teamId"`
	DiscordServerID string    `gorm:"size:64;index:idx_discord_user_timezone_pref_unique,unique;not null" json:"discordServerId"`
	DiscordUserID   string    `gorm:"size:64;index:idx_discord_user_timezone_pref_unique,unique;not null" json:"discordUserId"`
	Timezone        string    `gorm:"size:100;not null" json:"timezone"`
	Source          string    `gorm:"size:32;not null;default:'manual'" json:"source"`
	UpdatedBy       *string   `gorm:"type:char(36)" json:"updatedBy,omitempty"`
	CreatedAt       time.Time `json:"createdAt"`
	UpdatedAt       time.Time `json:"updatedAt"`
}

func (p *DiscordUserTimezonePreference) BeforeCreate(tx *gorm.DB) error {
	if p.ID == "" {
		p.ID = uuid.NewString()
	}
	if p.Source == "" {
		p.Source = DiscordTimezoneSourceManual
	}
	return nil
}
