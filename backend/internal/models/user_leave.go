package models

// UserLeave tracks sick / vacation / personal time off for a team member.
//
// Approved leave days are excluded from the Accountability Dashboard's
// expected-videos and expected-hours calculations for the cycle they fall
// in — the contractor only has to deliver against the days they actually
// worked, not against the days they were on agreed leave.

import "time"

type UserLeaveType string

const (
	UserLeaveTypeSick     UserLeaveType = "sick"
	UserLeaveTypeVacation UserLeaveType = "vacation"
	UserLeaveTypePersonal UserLeaveType = "personal"
	UserLeaveTypeOther    UserLeaveType = "other"
)

type UserLeaveStatus string

const (
	UserLeaveStatusRequested UserLeaveStatus = "requested"
	UserLeaveStatusApproved  UserLeaveStatus = "approved"
	UserLeaveStatusDenied    UserLeaveStatus = "denied"
	UserLeaveStatusCancelled UserLeaveStatus = "cancelled"
)

// UserLeave represents a leave request. Dates are inclusive (YYYY-MM-DD)
// and stored as strings to stay timezone-agnostic — the contract framework
// agreement is explicit that work cadence is the contractor's discretion,
// so leave is captured as calendar days rather than wall-clock seconds.
type UserLeave struct {
	ID         string          `gorm:"size:36;primaryKey" json:"id"`
	TeamID     string          `gorm:"size:36;index;not null" json:"teamId"`
	UserID     string          `gorm:"size:36;index;not null" json:"userId"`
	Type       UserLeaveType   `gorm:"size:32;not null" json:"type"`
	StartDate  string          `gorm:"size:10;not null;index" json:"startDate"` // YYYY-MM-DD inclusive
	EndDate    string          `gorm:"size:10;not null;index" json:"endDate"`   // YYYY-MM-DD inclusive
	Status     UserLeaveStatus `gorm:"size:32;not null;default:'requested';index" json:"status"`
	Reason     *string         `gorm:"type:text" json:"reason,omitempty"`
	ApprovedBy *string         `gorm:"size:36" json:"approvedBy,omitempty"`
	ApprovedAt *time.Time      `json:"approvedAt,omitempty"`
	CreatedAt  time.Time       `json:"createdAt"`
	UpdatedAt  time.Time       `json:"updatedAt"`
}

// ComplianceAlertLog records that the compliance-alert job notified a user
// (and their managers) about a breach in a given cycle, so the daily ticker
// doesn't fire the same alert repeatedly. The (TeamID, UserID, CycleID,
// AlertKey) tuple is unique.
type ComplianceAlertLog struct {
	ID        string    `gorm:"size:36;primaryKey" json:"id"`
	TeamID    string    `gorm:"size:36;index;not null" json:"teamId"`
	UserID    string    `gorm:"size:36;index:idx_compliance_alert_unique,unique;not null" json:"userId"`
	CycleID   uint      `gorm:"index:idx_compliance_alert_unique,unique;not null" json:"cycleId"`
	AlertKey  string    `gorm:"size:64;index:idx_compliance_alert_unique,unique;not null" json:"alertKey"`
	CreatedAt time.Time `json:"createdAt"`
}

// CycleCommScore is the manager-assessed communication / blocker handling
// component of the Staff Scorecard. Stored per (cycle, user) so the score
// can travel with the cycle for historical reporting. Range 0–100; nil
// rows are treated as "not yet scored" by the dashboard handler and
// default to 100 (no penalty) so unscored teams don't get punished.
type CycleCommScore struct {
	ID         string    `gorm:"size:36;primaryKey" json:"id"`
	TeamID     string    `gorm:"size:36;index;not null" json:"teamId"`
	CycleID    uint      `gorm:"index:idx_cycle_comm_score_unique,unique;not null" json:"cycleId"`
	UserID     string    `gorm:"size:36;index:idx_cycle_comm_score_unique,unique;not null" json:"userId"`
	Score      int       `gorm:"not null;default:100" json:"score"`
	ScoredByID string    `gorm:"size:36" json:"scoredById"`
	ScoredAt   time.Time `json:"scoredAt"`
	CreatedAt  time.Time `json:"createdAt"`
	UpdatedAt  time.Time `json:"updatedAt"`
}
