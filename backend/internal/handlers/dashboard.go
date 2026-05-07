package handlers

// Accountability Dashboard aggregation endpoints (Wave 1).
//
// The dashboard reuses the weekly compensation builder
// (buildWeeklyCompensation) as its source of truth for per-member rows. It
// adds three things on top: aggregate KPIs, per-member project + lead
// metadata, and a per-cycle trend across the last N completed cycles. All
// endpoints are gated by requireTeamOwnerOrAdmin to match the existing
// compensation flow.

import (
	"net/http"
	"strconv"
	"strings"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/gin-gonic/gin"
)

type dashboardKPIs struct {
	TotalPayrollUSD       float64  `json:"totalPayrollUsd"`
	AverageCompliancePct  float64  `json:"averageCompliancePct"`
	HighRiskCount         int      `json:"highRiskCount"`
	AverageQualityScore   *float64 `json:"averageQualityScore,omitempty"` // populated in Wave 3
	EligibleMemberCount   int      `json:"eligibleMemberCount"`
	AssignedMemberCount   int      `json:"assignedMemberCount"`
	TotalApprovedVideos   int      `json:"totalApprovedVideos"`
	TotalCompensatedHours float64  `json:"totalCompensatedHours"`
}

type dashboardProjectLead struct {
	ProjectSlug string  `json:"projectSlug"`
	ProjectName string  `json:"projectName"`
	LeadID      *string `json:"leadId,omitempty"`
	LeadName    *string `json:"leadName,omitempty"`
}

type dashboardTrendPoint struct {
	CycleStart       string  `json:"cycleStart"`
	CycleEnd         string  `json:"cycleEnd"`
	TotalPayroll     float64 `json:"totalPayroll"`
	AvgCompliancePct float64 `json:"avgCompliancePct"`
	MemberCount      int     `json:"memberCount"`
}

const dashboardDefaultTrendCycles = 6
const dashboardMaxTrendCycles = 26

// GetDashboardOverview returns the combined Accountability Dashboard payload
// for a single cycle: aggregate KPIs, per-member rows (reused from the
// weekly compensation pipeline), per-member project + lead lookups, and a
// trend across the last N cycles.
//
// GET /teams/:teamId/dashboard?weekStart=YYYY-MM-DD&trendCycles=6
func (h *Handler) GetDashboardOverview(c *gin.Context) {
	teamID := c.Param("teamId")
	selectedTeamID := c.GetString("team.id")
	if selectedTeamID != "" && selectedTeamID != teamID {
		respondError(c, http.StatusForbidden, "forbidden")
		return
	}
	if !h.requireTeamOwnerOrAdmin(c, teamID) {
		return
	}

	weekStart := strings.TrimSpace(c.Query("weekStart"))
	if weekStart == "" {
		respondError(c, http.StatusBadRequest, "weekStart is required")
		return
	}
	if _, _, _, err := cycleWindow(weekStart); err != nil {
		respondError(c, http.StatusBadRequest, "invalid weekStart format")
		return
	}

	trendCycles := dashboardDefaultTrendCycles
	if raw := strings.TrimSpace(c.Query("trendCycles")); raw != "" {
		if n, err := strconv.Atoi(raw); err == nil && n > 0 {
			trendCycles = n
		}
	}
	if trendCycles > dashboardMaxTrendCycles {
		trendCycles = dashboardMaxTrendCycles
	}

	weekly, err := h.buildWeeklyCompensation(teamID, weekStart, "")
	if err != nil {
		respondError(c, http.StatusInternalServerError, "db error calculating dashboard")
		return
	}

	kpis := computeDashboardKPIs(weekly)

	leads, err := h.dashboardProjectLeads(teamID)
	if err != nil {
		respondError(c, http.StatusInternalServerError, "db error loading project leads")
		return
	}

	trend, err := h.dashboardTrend(teamID, weekStart, trendCycles)
	if err != nil {
		respondError(c, http.StatusInternalServerError, "db error loading trend")
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"kpis":         kpis,
		"weekly":       weekly,
		"projectLeads": leads,
		"trend":        trend,
	})
}

// dashboardProjectLeads returns a map keyed by userID listing each project
// the user belongs to (via ProjectMember) along with that project's lead, if
// set. Used by the People Cost Ledger to surface "reporting manager" without
// a separate model.
func (h *Handler) dashboardProjectLeads(teamID string) (map[string][]dashboardProjectLead, error) {
	type row struct {
		UserID      string
		ProjectSlug string
		ProjectName string
		LeadID      *string
		LeadName    *string
	}
	var rows []row
	err := h.DB.
		Table("project_members AS pm").
		Select(`pm.user_id AS user_id,
			pm.project_slug AS project_slug,
			COALESCE(p.name, pm.project_slug) AS project_name,
			p.lead_id AS lead_id,
			lead.name AS lead_name`).
		Joins("LEFT JOIN projects AS p ON p.team_id = pm.team_id AND p.slug = pm.project_slug").
		Joins("LEFT JOIN users AS lead ON lead.id = p.lead_id").
		Where("pm.team_id = ?", teamID).
		Scan(&rows).Error
	if err != nil {
		return nil, err
	}
	out := make(map[string][]dashboardProjectLead, len(rows))
	for _, r := range rows {
		out[r.UserID] = append(out[r.UserID], dashboardProjectLead{
			ProjectSlug: r.ProjectSlug,
			ProjectName: r.ProjectName,
			LeadID:      r.LeadID,
			LeadName:    r.LeadName,
		})
	}
	return out, nil
}

// dashboardTrend aggregates the last N completed cycles for the team into
// per-cycle totals. Rows come from already-persisted
// TeamCompensationCycleMember records (buildWeeklyCompensation persists
// them). The current cycle is included if it has been viewed at least once.
func (h *Handler) dashboardTrend(teamID, currentCycleStart string, n int) ([]dashboardTrendPoint, error) {
	if n <= 0 {
		return []dashboardTrendPoint{}, nil
	}

	// Pull the last N cycles up to and including the current one (by start
	// date), newest first.
	var cycles []models.TeamCompensationCycle
	err := h.DB.
		Where("team_id = ? AND cycle_start <= ?", teamID, currentCycleStart).
		Order("cycle_start DESC").
		Limit(n).
		Find(&cycles).Error
	if err != nil {
		return nil, err
	}
	if len(cycles) == 0 {
		return []dashboardTrendPoint{}, nil
	}

	cycleIDs := make([]uint, 0, len(cycles))
	for _, c := range cycles {
		cycleIDs = append(cycleIDs, c.ID)
	}

	type aggRow struct {
		CycleID      uint
		TotalPayroll float64
		AvgRatio     float64 // average suggestedRatio across members in the cycle
		MemberCount  int
	}
	var aggs []aggRow
	err = h.DB.
		Table("team_compensation_cycle_members").
		Select(`cycle_id,
			COALESCE(SUM(suggested_prorated_amount), 0) AS total_payroll,
			COALESCE(AVG(suggested_ratio), 0) AS avg_ratio,
			COUNT(*) AS member_count`).
		Where("cycle_id IN ?", cycleIDs).
		Group("cycle_id").
		Scan(&aggs).Error
	if err != nil {
		return nil, err
	}
	byCycle := make(map[uint]aggRow, len(aggs))
	for _, a := range aggs {
		byCycle[a.CycleID] = a
	}

	// Build the response in chronological order (oldest → newest) so charts
	// can render left-to-right without re-sorting.
	out := make([]dashboardTrendPoint, 0, len(cycles))
	for i := len(cycles) - 1; i >= 0; i-- {
		c := cycles[i]
		a := byCycle[c.ID]
		out = append(out, dashboardTrendPoint{
			CycleStart:       c.CycleStart,
			CycleEnd:         c.CycleEnd,
			TotalPayroll:     a.TotalPayroll,
			AvgCompliancePct: a.AvgRatio * 100,
			MemberCount:      a.MemberCount,
		})
	}
	return out, nil
}
