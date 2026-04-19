package models

import "time"

type TeamCompensationSettings struct {
	ID                    uint      `gorm:"primaryKey" json:"id"`
	TeamID                string    `gorm:"size:36;not null;uniqueIndex" json:"teamId"`
	PartTimeTargetHours   float64   `gorm:"not null;default:26" json:"partTimeTargetHours"`
	FullTimeTargetHours   float64   `gorm:"not null;default:72" json:"fullTimeTargetHours"`
	PartTimeBasePayout    float64   `gorm:"not null;default:1500" json:"partTimeBasePayout"`
	FullTimeBasePayout    float64   `gorm:"not null;default:3000" json:"fullTimeBasePayout"`
	CurrencyCode          string    `gorm:"size:8;not null;default:'USD'" json:"currencyCode"`
	VideoBonusCapSeconds  int64     `gorm:"not null;default:3600" json:"videoBonusCapSeconds"`
	CreatedAt             time.Time `json:"createdAt"`
	UpdatedAt             time.Time `json:"updatedAt"`
}

type TeamWeeklyReportRun struct {
	ID        uint      `gorm:"primaryKey" json:"id"`
	TeamID    string    `gorm:"size:36;not null;uniqueIndex:idx_team_weekly_report_run,priority:1" json:"teamId"`
	WeekStart string    `gorm:"size:10;not null;uniqueIndex:idx_team_weekly_report_run,priority:2" json:"weekStart"`
	CreatedAt time.Time `json:"createdAt"`
	UpdatedAt time.Time `json:"updatedAt"`
}
