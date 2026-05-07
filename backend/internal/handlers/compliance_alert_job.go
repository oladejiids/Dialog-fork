package handlers

// Compliance alert job — Wave 3.
//
// Background ticker that scans the active pay cycle for each team and
// fires an in-app Dialog notification the first time a member's compliance
// ratio drops below the configured threshold. The job is idempotent per
// (user, cycle, alertKey) via a row in compliance_alert_logs so the daily
// scan never spams the same person twice for the same breach.
//
// Notifications are in-app only. The user themselves and any project leads
// they report to (Project.LeadID via ProjectMember) get a
// NotificationTypeComplianceBreach. There is intentionally no Discord
// channel ping here — dashboard-side alerts stay inside Dialog so the
// accountability surface and the deploy-channel surface remain distinct.
//
// Runs as a long-lived goroutine that ticks every hour and acts when the
// local hour matches DASHBOARD_COMPLIANCE_ALERT_HOUR (default 9).

import (
	"context"
	"fmt"
	"log/slog"
	"os"
	"strconv"
	"strings"
	"time"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/google/uuid"
)

const (
	complianceAlertDefaultHour      = 9
	complianceAlertDefaultThreshold = 0.80
	complianceAlertKey              = "below_threshold"
)

// StartComplianceAlertJob spawns the background goroutine. main.go calls
// this once during boot, after handlers.New(db).
func (h *Handler) StartComplianceAlertJob(ctx context.Context) {
	go h.complianceAlertLoop(ctx)
}

func (h *Handler) complianceAlertLoop(ctx context.Context) {
	ticker := time.NewTicker(1 * time.Hour)
	defer ticker.Stop()

	for {
		select {
		case <-ctx.Done():
			return
		case now := <-ticker.C:
			if now.Hour() != complianceAlertHour() {
				continue
			}
			h.runComplianceAlertScan(now)
		}
	}
}

func (h *Handler) runComplianceAlertScan(now time.Time) {
	threshold := complianceAlertThreshold()

	var teams []models.Team
	if err := h.DB.Find(&teams).Error; err != nil {
		slog.Warn("compliance alert: failed to enumerate teams", "error", err)
		return
	}

	for _, team := range teams {
		if err := h.scanTeamForComplianceAlerts(team.ID, threshold, now); err != nil {
			slog.Warn("compliance alert scan failed", "teamId", team.ID, "error", err)
		}
	}
}

func (h *Handler) scanTeamForComplianceAlerts(teamID string, threshold float64, now time.Time) error {
	// Locate the active cycle: the most recent cycle whose start <= today.
	settings, err := h.getOrCreateCompensationSettings(teamID)
	if err != nil {
		return err
	}
	weekStart := currentCycleStartFor(settings, now)
	cycle, err := h.getOrCreateCompensationCycle(teamID, weekStart, settings)
	if err != nil {
		return err
	}

	var members []models.TeamCompensationCycleMember
	if err := h.DB.Where("cycle_id = ?", cycle.ID).Find(&members).Error; err != nil {
		return err
	}

	for _, m := range members {
		if m.ServiceTier == "" || m.ServiceTier == string(models.TeamMemberServiceTierProject) {
			// Unassigned tiers + project tiers don't have a sustained-cadence
			// commitment to compare against, so we skip them.
			continue
		}
		if m.SuggestedRatio >= threshold {
			continue
		}

		// Dedupe per (user, cycle, alertKey).
		var existing int64
		err := h.DB.Model(&models.ComplianceAlertLog{}).
			Where("user_id = ? AND cycle_id = ? AND alert_key = ?", m.UserID, cycle.ID, complianceAlertKey).
			Count(&existing).Error
		if err != nil {
			slog.Warn("compliance alert dedupe check failed", "userId", m.UserID, "error", err)
			continue
		}
		if existing > 0 {
			continue
		}

		h.fireComplianceAlert(teamID, m, cycle.CycleStart, cycle.CycleEnd, threshold)

		_ = h.DB.Create(&models.ComplianceAlertLog{
			ID:        uuid.NewString(),
			TeamID:    teamID,
			UserID:    m.UserID,
			CycleID:   cycle.ID,
			AlertKey:  complianceAlertKey,
			CreatedAt: now,
		}).Error
	}
	return nil
}

func (h *Handler) fireComplianceAlert(teamID string, m models.TeamCompensationCycleMember, cycleStart, cycleEnd string, threshold float64) {
	pct := int(m.SuggestedRatio * 100)
	thresholdPct := int(threshold * 100)
	memberName := m.UserID
	var member models.TeamMember
	if err := h.DB.Where("team_id = ? AND user_id = ?", teamID, m.UserID).First(&member).Error; err == nil {
		if strings.TrimSpace(member.Name) != "" {
			memberName = member.Name
		}
	}

	title := "Dialog compliance below threshold"
	cycleLabel := cycleStart + " → " + cycleEnd
	memberMsg := fmt.Sprintf(
		"You're at %d%% for cycle %s — below the %d%% threshold. Submit any pending updates before the cycle closes.",
		pct, cycleLabel, thresholdPct,
	)
	link := "/dashboard?weekStart=" + cycleStart

	// Notify the user themselves.
	h.createCompNotification(m.UserID, models.NotificationTypeComplianceBreach, title, memberMsg, link, "")

	// Notify project leads of the user's projects (their "reporting managers"
	// in the dashboard model).
	leadIDs := h.userProjectLeadIDs(teamID, m.UserID)
	managerMsg := fmt.Sprintf(
		"%s is at %d%% compliance for cycle %s — below the %d%% threshold.",
		memberName, pct, cycleLabel, thresholdPct,
	)
	for _, leadID := range leadIDs {
		if leadID == "" || leadID == m.UserID {
			continue
		}
		h.createCompNotification(leadID, models.NotificationTypeComplianceBreach, title, managerMsg, link, "")
	}
}

func (h *Handler) userProjectLeadIDs(teamID, userID string) []string {
	type row struct{ LeadID *string }
	var rows []row
	err := h.DB.
		Table("project_members AS pm").
		Joins("JOIN projects AS p ON p.team_id = pm.team_id AND p.slug = pm.project_slug").
		Where("pm.team_id = ? AND pm.user_id = ?", teamID, userID).
		Select("p.lead_id AS lead_id").
		Scan(&rows).Error
	if err != nil {
		return nil
	}
	seen := make(map[string]struct{}, len(rows))
	out := make([]string, 0, len(rows))
	for _, r := range rows {
		if r.LeadID == nil {
			continue
		}
		id := strings.TrimSpace(*r.LeadID)
		if id == "" {
			continue
		}
		if _, ok := seen[id]; ok {
			continue
		}
		seen[id] = struct{}{}
		out = append(out, id)
	}
	return out
}

func complianceAlertHour() int {
	if raw := strings.TrimSpace(os.Getenv("DASHBOARD_COMPLIANCE_ALERT_HOUR")); raw != "" {
		if n, err := strconv.Atoi(raw); err == nil && n >= 0 && n < 24 {
			return n
		}
	}
	return complianceAlertDefaultHour
}

func complianceAlertThreshold() float64 {
	if raw := strings.TrimSpace(os.Getenv("DASHBOARD_COMPLIANCE_ALERT_THRESHOLD")); raw != "" {
		if v, err := strconv.ParseFloat(raw, 64); err == nil && v > 0 && v <= 1 {
			return v
		}
	}
	return complianceAlertDefaultThreshold
}

// currentCycleStartFor returns the YYYY-MM-DD start date of the cycle that
// includes `now`, anchored on the team's CycleAnchorDate (default 2026-01-05)
// with a 14-day stride. Mirrors cycleOrdinalFromAnchor in
// time_tracking_compensation_ext.go.
func currentCycleStartFor(settings models.TeamCompensationSettings, now time.Time) string {
	anchor, err := time.Parse("2006-01-02", strings.TrimSpace(settings.CycleAnchorDate))
	if err != nil {
		// Fall back to the previous Monday so we at least land on a valid
		// week boundary if the team setting is malformed.
		days := int(now.Weekday())
		if days == 0 {
			days = 7
		}
		return now.AddDate(0, 0, -(days - 1)).Format("2006-01-02")
	}
	if now.Before(anchor) {
		return anchor.Format("2006-01-02")
	}
	diff := int(now.Sub(anchor).Hours() / 24)
	ordinal := diff / 14
	return anchor.AddDate(0, 0, ordinal*14).Format("2006-01-02")
}
