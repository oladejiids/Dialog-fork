package models

import "time"

type CompensationCycleAmountMode string

const (
	CompensationCycleAmountModeMonthlyDiv2 CompensationCycleAmountMode = "monthly_div_2"
	CompensationCycleAmountModeDayProrata  CompensationCycleAmountMode = "day_prorata"
)

type TeamCompensationCycleStatus string

const (
	TeamCompensationCycleStatusOpen               TeamCompensationCycleStatus = "open"
	TeamCompensationCycleStatusManagerApproved    TeamCompensationCycleStatus = "manager_approved"
	TeamCompensationCycleStatusContractorAccepted TeamCompensationCycleStatus = "contractor_accepted"
)

type TeamInvoiceStatus string

const (
	TeamInvoiceStatusDraft              TeamInvoiceStatus = "draft"
	TeamInvoiceStatusManagerApproved    TeamInvoiceStatus = "manager_approved"
	TeamInvoiceStatusContractorAccepted TeamInvoiceStatus = "contractor_accepted"
)

type TeamCompensationSettings struct {
	ID                        uint      `gorm:"primaryKey" json:"id"`
	TeamID                    string    `gorm:"size:36;not null;uniqueIndex" json:"teamId"`
	PartTimeTargetHours       float64   `gorm:"not null;default:26" json:"partTimeTargetHours"`
	FullTimeTargetHours       float64   `gorm:"not null;default:72" json:"fullTimeTargetHours"`
	PartTimeMinApprovedVideos int       `gorm:"not null;default:13" json:"partTimeMinApprovedVideos"`
	FullTimeMinApprovedVideos int       `gorm:"not null;default:36" json:"fullTimeMinApprovedVideos"`
	PartTimeBasePayout        float64   `gorm:"not null;default:1500" json:"partTimeBasePayout"`
	FullTimeBasePayout        float64   `gorm:"not null;default:3000" json:"fullTimeBasePayout"`
	T1MonthlyRate             float64   `gorm:"not null;default:1500" json:"t1MonthlyRate"`
	T2MonthlyRate             float64   `gorm:"not null;default:2000" json:"t2MonthlyRate"`
	T3MonthlyRate             float64   `gorm:"not null;default:2500" json:"t3MonthlyRate"`
	T4MonthlyRate             float64   `gorm:"not null;default:3000" json:"t4MonthlyRate"`
	T5MonthlyRate             float64   `gorm:"not null;default:3500" json:"t5MonthlyRate"`
	T6MonthlyRate             float64   `gorm:"not null;default:4000" json:"t6MonthlyRate"`
	T7MonthlyRate             float64   `gorm:"not null;default:4500" json:"t7MonthlyRate"`
	T8MonthlyRate             float64   `gorm:"not null;default:5000" json:"t8MonthlyRate"`
	CurrencyCode              string    `gorm:"size:8;not null;default:'USD'" json:"currencyCode"`
	VideoBonusCapSeconds      int64     `gorm:"not null;default:3600" json:"videoBonusCapSeconds"`
	TeamTimezone              string    `gorm:"size:64;not null;default:'Europe/Paris'" json:"teamTimezone"`
	CycleAnchorDate           string    `gorm:"size:10;not null;default:'2026-01-05'" json:"cycleAnchorDate"`
	CycleAmountMode           string    `gorm:"size:32;not null;default:'monthly_div_2'" json:"cycleAmountMode"`
	ShowProbableAsTooltip     bool      `gorm:"not null;default:true" json:"showProbableAsTooltip"`
	CreatedAt                 time.Time `json:"createdAt"`
	UpdatedAt                 time.Time `json:"updatedAt"`
}

type TeamWeeklyReportRun struct {
	ID        uint      `gorm:"primaryKey" json:"id"`
	TeamID    string    `gorm:"size:36;not null;uniqueIndex:idx_team_weekly_report_run,priority:1" json:"teamId"`
	WeekStart string    `gorm:"size:10;not null;uniqueIndex:idx_team_weekly_report_run,priority:2" json:"weekStart"`
	CreatedAt time.Time `json:"createdAt"`
	UpdatedAt time.Time `json:"updatedAt"`
}

type TeamCompensationCycle struct {
	ID           uint                        `gorm:"primaryKey" json:"id"`
	TeamID       string                      `gorm:"size:36;not null;uniqueIndex:idx_team_comp_cycle,priority:1" json:"teamId"`
	CycleStart   string                      `gorm:"size:10;not null;uniqueIndex:idx_team_comp_cycle,priority:2" json:"cycleStart"`
	CycleEnd     string                      `gorm:"size:10;not null" json:"cycleEnd"`
	CycleOrdinal int                         `gorm:"not null;default:0" json:"cycleOrdinal"`
	PairIndex    int                         `gorm:"not null;default:0;index" json:"pairIndex"`
	Timezone     string                      `gorm:"size:64;not null" json:"timezone"`
	AmountMode   CompensationCycleAmountMode `gorm:"size:32;not null;default:'monthly_div_2'" json:"amountMode"`
	CurrencyCode string                      `gorm:"size:8;not null;default:'USD'" json:"currencyCode"`
	Status       TeamCompensationCycleStatus `gorm:"size:32;not null;default:'open'" json:"status"`
	GeneratedAt  time.Time                   `json:"generatedAt"`
	CreatedAt    time.Time                   `json:"createdAt"`
	UpdatedAt    time.Time                   `json:"updatedAt"`
}

type TeamCompensationCycleMember struct {
	ID                           uint       `gorm:"primaryKey" json:"id"`
	TeamID                       string     `gorm:"size:36;not null;index" json:"teamId"`
	CycleID                      uint       `gorm:"not null;uniqueIndex:idx_team_cycle_member,priority:1" json:"cycleId"`
	UserID                       string     `gorm:"size:36;not null;uniqueIndex:idx_team_cycle_member,priority:2" json:"userId"`
	ServiceTier                  string     `gorm:"size:16" json:"serviceTier"`
	PaySchedule                  string     `gorm:"size:20;not null;default:'biweekly'" json:"paySchedule"`
	MonthlyRate                  float64    `gorm:"not null;default:0" json:"monthlyRate"`
	TargetHours                  float64    `gorm:"not null;default:0" json:"targetHours"`
	MinimumVideos                int        `gorm:"not null;default:0" json:"minimumVideos"`
	ApprovedSessionSeconds       int64      `gorm:"not null;default:0" json:"approvedSessionSeconds"`
	ApprovedVideoBonusSeconds    int64      `gorm:"not null;default:0" json:"approvedVideoBonusSeconds"`
	FullTierAmount               float64    `gorm:"not null;default:0" json:"fullTierAmount"`
	OutputTarget                 int        `gorm:"not null;default:0" json:"outputTarget"`
	OutputAchieved               int        `gorm:"not null;default:0" json:"outputAchieved"`
	OutputRatio                  float64    `gorm:"not null;default:0" json:"outputRatio"`
	HoursRatio                   float64    `gorm:"not null;default:0" json:"hoursRatio"`
	VideoRatio                   float64    `gorm:"not null;default:0" json:"videoRatio"`
	SuggestedRatio               float64    `gorm:"not null;default:0" json:"suggestedRatio"`
	SuggestedProratedAmount      float64    `gorm:"not null;default:0" json:"suggestedProratedAmount"`
	ManagerDefaultAmount         float64    `gorm:"not null;default:0" json:"managerDefaultAmount"`
	ManagerFinalAmount           *float64   `gorm:"type:decimal(12,2)" json:"managerFinalAmount,omitempty"`
	DecisionReason               *string    `gorm:"type:text" json:"decisionReason,omitempty"`
	DecisionByID                 *string    `gorm:"size:36" json:"decisionById,omitempty"`
	DecisionAt                   *time.Time `json:"decisionAt,omitempty"`
	ApprovedVideoSummaries       int        `gorm:"not null;default:0" json:"approvedVideoSummaries"`
	InferredAcceptedDeliverables int        `gorm:"not null;default:0" json:"inferredAcceptedDeliverables"`
	ProjectDeliverableAmount     float64    `gorm:"not null;default:0" json:"projectDeliverableAmount"`
	CreatedAt                    time.Time  `json:"createdAt"`
	UpdatedAt                    time.Time  `json:"updatedAt"`
}

type TeamInvoiceDraft struct {
	ID           string            `gorm:"size:36;primaryKey" json:"id"`
	TeamID       string            `gorm:"size:36;not null;index" json:"teamId"`
	UserID       string            `gorm:"size:36;not null;index" json:"userId"`
	CycleID      uint              `gorm:"not null;index" json:"cycleId"`
	CycleStart   string            `gorm:"size:10;not null;index" json:"cycleStart"`
	CycleEnd     string            `gorm:"size:10;not null" json:"cycleEnd"`
	PaySchedule  string            `gorm:"size:20;not null;default:'biweekly'" json:"paySchedule"`
	Status       TeamInvoiceStatus `gorm:"size:32;not null;default:'draft'" json:"status"`
	CurrencyCode string            `gorm:"size:8;not null;default:'USD'" json:"currencyCode"`
	TotalAmount  float64           `gorm:"not null;default:0" json:"totalAmount"`

	// Invoice numbering & dates — match the contractor invoice template
	// (e.g. "2026-001"). Allocated at draft creation by allocateInvoiceNumber
	// using a per-team sequence. Immutable after assignment.
	InvoiceNumber *string    `gorm:"size:32;index:idx_team_invoice_number,unique" json:"invoiceNumber,omitempty"`
	IssueDate     *time.Time `json:"issueDate,omitempty"`
	DueDate       *time.Time `json:"dueDate,omitempty"`
	PeriodLabel   *string    `gorm:"size:64" json:"periodLabel,omitempty"` // human-readable "Apr 2026" or "Apr 16 – Apr 30, 2026"

	// VAT — populated when the contractor's locale requires it; defaults to 0.
	VatPercent float64 `gorm:"not null;default:0" json:"vatPercent"`
	VatAmount  float64 `gorm:"not null;default:0" json:"vatAmount"`

	ApprovedByID *string    `gorm:"size:36" json:"approvedById,omitempty"`
	ApprovedAt   *time.Time `json:"approvedAt,omitempty"`
	AcceptedByID *string    `gorm:"size:36" json:"acceptedById,omitempty"`
	AcceptedAt   *time.Time `json:"acceptedAt,omitempty"`
	CreatedAt    time.Time  `json:"createdAt"`
	UpdatedAt    time.Time  `json:"updatedAt"`
}

// TeamInvoiceNumberSequence tracks the next available invoice ordinal per
// (team, year). The pair (team_id, year) is the primary key so the unique
// constraint on TeamInvoiceDraft.InvoiceNumber is naturally enforced —
// allocateInvoiceNumber bumps NextOrdinal under a row lock and formats the
// result as "YYYY-NNN".
type TeamInvoiceNumberSequence struct {
	TeamID      string    `gorm:"size:36;primaryKey" json:"teamId"`
	Year        int       `gorm:"primaryKey" json:"year"`
	NextOrdinal int       `gorm:"not null;default:1" json:"nextOrdinal"`
	CreatedAt   time.Time `json:"createdAt"`
	UpdatedAt   time.Time `json:"updatedAt"`
}

type TeamInvoiceLine struct {
	ID                        uint      `gorm:"primaryKey" json:"id"`
	InvoiceID                 string    `gorm:"size:36;not null;index" json:"invoiceId"`
	TeamID                    string    `gorm:"size:36;not null;index" json:"teamId"`
	UserID                    string    `gorm:"size:36;not null;index" json:"userId"`
	ServiceTier               string    `gorm:"size:16" json:"serviceTier"`
	Description               string    `gorm:"size:255;not null;default:''" json:"description"`
	ApprovedSessionSeconds    int64     `gorm:"not null;default:0" json:"approvedSessionSeconds"`
	ApprovedVideoBonusSeconds int64     `gorm:"not null;default:0" json:"approvedVideoBonusSeconds"`
	CompensatedHours          float64   `gorm:"not null;default:0" json:"compensatedHours"`
	TargetHours               float64   `gorm:"not null;default:0" json:"targetHours"`
	MinimumVideos             int       `gorm:"not null;default:0" json:"minimumVideos"`
	HoursRatio                float64   `gorm:"not null;default:0" json:"hoursRatio"`
	VideoRatio                float64   `gorm:"not null;default:0" json:"videoRatio"`
	SuggestedRatio            float64   `gorm:"not null;default:0" json:"suggestedRatio"`
	FullTierAmount            float64   `gorm:"not null;default:0" json:"fullTierAmount"`
	SuggestedProratedAmount   float64   `gorm:"not null;default:0" json:"suggestedProratedAmount"`
	ManagerFinalAmount        float64   `gorm:"not null;default:0" json:"managerFinalAmount"`
	ProjectDeliverableAmount  float64   `gorm:"not null;default:0" json:"projectDeliverableAmount"`
	TotalAmount               float64   `gorm:"not null;default:0" json:"totalAmount"`
	CreatedAt                 time.Time `json:"createdAt"`
	UpdatedAt                 time.Time `json:"updatedAt"`
}

type TeamProjectTierDeliverable struct {
	ID           uint       `gorm:"primaryKey" json:"id"`
	TeamID       string     `gorm:"size:36;not null;index" json:"teamId"`
	UserID       string     `gorm:"size:36;not null;index" json:"userId"`
	CycleStart   string     `gorm:"size:10;not null;index" json:"cycleStart"`
	Title        string     `gorm:"size:255;not null" json:"title"`
	Description  *string    `gorm:"type:text" json:"description,omitempty"`
	FixedFee     float64    `gorm:"not null;default:0" json:"fixedFee"`
	CurrencyCode string     `gorm:"size:8;not null;default:'USD'" json:"currencyCode"`
	Status       string     `gorm:"size:32;not null;default:'pending'" json:"status"`
	AcceptedByID *string    `gorm:"size:36" json:"acceptedById,omitempty"`
	AcceptedAt   *time.Time `json:"acceptedAt,omitempty"`
	CreatedAt    time.Time  `json:"createdAt"`
	UpdatedAt    time.Time  `json:"updatedAt"`
}

type TeamTierRescopeLog struct {
	ID           uint      `gorm:"primaryKey" json:"id"`
	TeamID       string    `gorm:"size:36;not null;index" json:"teamId"`
	UserID       string    `gorm:"size:36;not null;index" json:"userId"`
	FromTier     *string   `gorm:"size:16" json:"fromTier,omitempty"`
	ToTier       *string   `gorm:"size:16" json:"toTier,omitempty"`
	Action       string    `gorm:"size:32;not null;default:'proposed'" json:"action"`
	Reason       *string   `gorm:"type:text" json:"reason,omitempty"`
	ProposedByID string    `gorm:"size:36;not null;index" json:"proposedById"`
	CreatedAt    time.Time `json:"createdAt"`
}
