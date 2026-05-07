package models

import "time"

type TeamMemberWorkMode string

const (
	TeamMemberWorkModePartTime TeamMemberWorkMode = "part_time"
	TeamMemberWorkModeFullTime TeamMemberWorkMode = "full_time"
)

type TeamMemberServiceTier string

const (
	TeamMemberServiceTierT1      TeamMemberServiceTier = "T1"
	TeamMemberServiceTierT2      TeamMemberServiceTier = "T2"
	TeamMemberServiceTierT3      TeamMemberServiceTier = "T3"
	TeamMemberServiceTierT4      TeamMemberServiceTier = "T4"
	TeamMemberServiceTierT5      TeamMemberServiceTier = "T5"
	TeamMemberServiceTierT6      TeamMemberServiceTier = "T6"
	TeamMemberServiceTierT7      TeamMemberServiceTier = "T7"
	TeamMemberServiceTierT8      TeamMemberServiceTier = "T8"
	TeamMemberServiceTierProject TeamMemberServiceTier = "PROJECT"
)

type TeamMemberPaySchedule string

const (
	TeamMemberPayScheduleBiWeekly TeamMemberPaySchedule = "biweekly"
	TeamMemberPayScheduleMonthly  TeamMemberPaySchedule = "monthly"
)

type Team struct {
	ID   string `gorm:"type:char(36);primaryKey" json:"id"`
	Name string `gorm:"size:255;not null" json:"name"`
	// Icon is a short text identifier for an emoji or icon name (e.g., "briefcase", ":rocket:")
	Icon string `gorm:"size:64" json:"icon"`
	// Type is a short text describing the team category (e.g., "company", "project", "class")
	Type string `gorm:"size:64" json:"type"`
	// LogoStorageKey is the bucket key of an uploaded logo image (PNG or JPEG).
	// Empty when no logo has been uploaded.
	LogoStorageKey string `gorm:"size:512" json:"-"`
	// LogoContentType is the MIME type of the stored logo (e.g., "image/png").
	LogoContentType string `gorm:"size:64" json:"-"`

	// Billing profile — populates the BILL TO block of invoices generated
	// by this team. Optional; when missing, the invoice falls back to the
	// team's display name + a placeholder note.
	BillingAddress *string `gorm:"type:text" json:"billingAddress,omitempty"`
	LicenseNumber  *string `gorm:"size:128" json:"licenseNumber,omitempty"` // company registration / trade-license number (printed below the BILL TO address)

	CreatedAt time.Time `json:"createdAt"`
	UpdatedAt time.Time `json:"updatedAt"`
	// Relations
	Members []TeamMember `gorm:"foreignKey:TeamID;references:ID;constraint:OnUpdate:CASCADE,OnDelete:CASCADE;" json:"-"`
	Invites []TeamInvite `gorm:"foreignKey:TeamID;references:ID;constraint:OnUpdate:CASCADE,OnDelete:CASCADE;" json:"-"`
}

type TeamMember struct {
	TeamID             string                 `gorm:"uniqueIndex:idx_team_member_team_user;size:36;not null" json:"teamId"`
	UserID             string                 `gorm:"uniqueIndex:idx_team_member_team_user;size:36" json:"userId"`
	Email              string                 `gorm:"size:255" json:"email"`
	Name               string                 `gorm:"size:255" json:"name"`
	Role               string                 `gorm:"size:50" json:"role"`
	WorkMode           *TeamMemberWorkMode    `gorm:"size:20" json:"workMode,omitempty"`
	BasePayoutOverride *float64               `gorm:"type:decimal(12,2)" json:"basePayoutOverride,omitempty"`
	ServiceTier        *TeamMemberServiceTier `gorm:"size:16;index" json:"serviceTier,omitempty"`
	MonthlyRate        *float64               `gorm:"type:decimal(12,2)" json:"monthlyRate,omitempty"`
	PaySchedule        *TeamMemberPaySchedule `gorm:"size:20;index" json:"paySchedule,omitempty"`
	AddedAt            time.Time              `json:"addedAt"`
}
