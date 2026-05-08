package models

// Risk & Escalation log — Wave 4.
//
// Manual flag log for the Accountability Dashboard. Captures performance,
// budget, compliance, contract, or legal risks against an entity (a person,
// a project, or a contract) so managers have a single place to track and
// resolve issues across the team.

import "time"

type RiskSeverity string

const (
	RiskSeverityLow      RiskSeverity = "low"
	RiskSeverityMedium   RiskSeverity = "medium"
	RiskSeverityHigh     RiskSeverity = "high"
	RiskSeverityCritical RiskSeverity = "critical"
)

type RiskStatus string

const (
	RiskStatusOpen       RiskStatus = "open"
	RiskStatusMonitoring RiskStatus = "monitoring"
	RiskStatusResolved   RiskStatus = "resolved"
	RiskStatusEscalated  RiskStatus = "escalated"
)

type RiskCategory string

const (
	RiskCategoryPerformance RiskCategory = "performance"
	RiskCategoryBudget      RiskCategory = "budget"
	RiskCategoryCompliance  RiskCategory = "compliance"
	RiskCategoryContract    RiskCategory = "contract"
	RiskCategoryLegal       RiskCategory = "legal"
	RiskCategoryOther       RiskCategory = "other"
)

type RiskLog struct {
	ID              string       `gorm:"size:36;primaryKey" json:"id"`
	TeamID          string       `gorm:"size:36;index;not null" json:"teamId"`
	EntityType      string       `gorm:"size:32;index;not null" json:"entityType"` // user | project | contract
	EntityID        string       `gorm:"size:255;not null" json:"entityId"`        // user.id, project.slug, contract id
	EntityLabel     string       `gorm:"size:255" json:"entityLabel"`              // human-readable name for fast display
	Category        RiskCategory `gorm:"size:32;not null;index" json:"category"`
	Severity        RiskSeverity `gorm:"size:16;not null;index" json:"severity"`
	Issue           string       `gorm:"type:text;not null" json:"issue"`
	Evidence        *string      `gorm:"type:text" json:"evidence,omitempty"`
	ActionRequired  *string      `gorm:"type:text" json:"actionRequired,omitempty"`
	OwnerUserID     *string      `gorm:"size:36;index" json:"ownerUserId,omitempty"`
	DueDate         *string      `gorm:"size:10" json:"dueDate,omitempty"` // YYYY-MM-DD
	Status          RiskStatus   `gorm:"size:16;not null;default:'open';index" json:"status"`
	ResolutionNotes *string      `gorm:"type:text" json:"resolutionNotes,omitempty"`
	RaisedByID      string       `gorm:"size:36;not null" json:"raisedById"`
	CreatedAt       time.Time    `json:"createdAt"`
	UpdatedAt       time.Time    `json:"updatedAt"`
}

// ToolSubscription — Wave 4. Tracks every recurring tool / subscription /
// overhead the team pays for so the dashboard can flag waste (Unused or
// Rarely-used items, upcoming renewals).
type ToolSubscription struct {
	ID                   string     `gorm:"size:36;primaryKey" json:"id"`
	TeamID               string     `gorm:"size:36;index;not null" json:"teamId"`
	Name                 string     `gorm:"size:255;not null" json:"name"`
	Category             *string    `gorm:"size:64" json:"category,omitempty"` // Design / Dev / PM / Comms / Legal / Admin / Other
	MonthlyCost          float64    `gorm:"not null;default:0" json:"monthlyCost"`
	CurrencyCode         string     `gorm:"size:8;not null;default:'USD'" json:"currencyCode"`
	Seats                int        `gorm:"not null;default:1" json:"seats"`
	Projects             *string    `gorm:"type:text" json:"projects,omitempty"`           // free-text comma-separated list
	BusinessJustification *string   `gorm:"type:text" json:"businessJustification,omitempty"`
	RenewalDate          *string    `gorm:"size:10" json:"renewalDate,omitempty"` // YYYY-MM-DD
	UsageRating          *string    `gorm:"size:16" json:"usageRating,omitempty"` // daily / weekly / rarely / unused
	RecommendedAction    *string    `gorm:"size:32" json:"recommendedAction,omitempty"` // keep / review / cancel
	CreatedBy            string     `gorm:"size:36;not null" json:"createdBy"`
	CreatedAt            time.Time  `json:"createdAt"`
	UpdatedAt            time.Time  `json:"updatedAt"`
	ArchivedAt           *time.Time `json:"archivedAt,omitempty"`
}

// ContractRecord — Wave 4. Per-team-member contract tracker. Most fields
// duplicate intent already captured on TeamMember (tier, pay schedule),
// but contracts also track the start/end/renewal/notice/payment-terms
// metadata that doesn't fit on TeamMember itself. One contract per active
// engagement; superseded entries stay in the table as history.
type ContractRecord struct {
	ID                   string     `gorm:"size:36;primaryKey" json:"id"`
	TeamID               string     `gorm:"size:36;index;not null" json:"teamId"`
	UserID               string     `gorm:"size:36;index;not null" json:"userId"`
	ContractType         string     `gorm:"size:32;not null" json:"contractType"` // FTE / Contractor / Vendor
	StartDate            string     `gorm:"size:10;not null" json:"startDate"`     // YYYY-MM-DD
	EndDate              *string    `gorm:"size:10" json:"endDate,omitempty"`      // YYYY-MM-DD or empty for indefinite
	NoticePeriodDays     int        `gorm:"not null;default:14" json:"noticePeriodDays"`
	ScopeOfWork          *string    `gorm:"type:text" json:"scopeOfWork,omitempty"`
	PaymentTerms         *string    `gorm:"size:255" json:"paymentTerms,omitempty"`
	DialogRequirement    *string    `gorm:"size:255" json:"dialogRequirement,omitempty"`
	ComplianceNotes      *string    `gorm:"type:text" json:"complianceNotes,omitempty"`
	Status               string     `gorm:"size:32;not null;default:'active';index" json:"status"` // active / expired / under_review / terminated
	CreatedBy            string     `gorm:"size:36;not null" json:"createdBy"`
	CreatedAt            time.Time  `json:"createdAt"`
	UpdatedAt            time.Time  `json:"updatedAt"`
}
