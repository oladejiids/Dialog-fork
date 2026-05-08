package handlers

// Compliance + KPI helpers for the Accountability Dashboard (Wave 1).
//
// Compliance status thresholds match the docx plan (Dialog Compliance tab):
//
//	>= 90%  Compliant
//	>= 75%  At risk
//	<  75%  Breach
//
// "High risk" KPI on the executive summary counts members at or below 70%
// suggested ratio (i.e. the people the dashboard would surface for an
// immediate manager check-in).
const (
	dashboardComplianceCompliantPct = 90.0
	dashboardComplianceAtRiskPct    = 75.0
	dashboardHighRiskPct            = 70.0
)

// dashboardComplianceStatus maps a percentage to a human-readable badge
// status. Used both server-side (for the high-risk KPI count) and surfaced
// to the frontend so the badge label stays consistent.
func dashboardComplianceStatus(pct float64) string {
	switch {
	case pct >= dashboardComplianceCompliantPct:
		return "compliant"
	case pct >= dashboardComplianceAtRiskPct:
		return "at_risk"
	default:
		return "breach"
	}
}

// computeDashboardKPIs distills the executive-summary KPI block from a
// weekly compensation payload (the gin.H returned by
// buildWeeklyCompensation). It reads totals from the embedded summary block
// and iterates the typed members slice for averages and risk counts.
//
// AverageQualityScore stays nil until task-level quality scoring lands in
// Wave 3 — leaving the field absent in JSON keeps the frontend forward-
// compatible without a schema migration.
func computeDashboardKPIs(weekly map[string]any) dashboardKPIs {
	kpis := dashboardKPIs{}

	if summaryAny, ok := weekly["summary"]; ok {
		if summary, ok := summaryAny.(map[string]any); ok {
			kpis.TotalPayrollUSD = floatFromAny(summary["totalSuggestedProratedAmount"])
			kpis.EligibleMemberCount = intFromAny(summary["eligibleUsers"])
			kpis.AssignedMemberCount = intFromAny(summary["assignedUsers"])
			kpis.TotalApprovedVideos = intFromAny(summary["totalApprovedVideoSummaries"])
			kpis.TotalCompensatedHours = floatFromAny(summary["totalCompensatedHours"])
		}
	}

	members, _ := weekly["members"].([]weeklyCompensationMember)
	if len(members) == 0 {
		return kpis
	}

	ratioSum := 0.0
	ratioCount := 0
	highRisk := 0
	for _, m := range members {
		// Only count assigned members in the average — unassigned tiers
		// would skew the percentage to zero through no fault of theirs.
		if m.ServiceTier == nil {
			continue
		}
		ratio := 0.0
		if m.SuggestedRatio != nil {
			ratio = *m.SuggestedRatio
		}
		ratioSum += ratio
		ratioCount++
		if ratio*100 <= dashboardHighRiskPct {
			highRisk++
		}
	}

	if ratioCount > 0 {
		kpis.AverageCompliancePct = (ratioSum / float64(ratioCount)) * 100
	}
	kpis.HighRiskCount = highRisk
	return kpis
}

// floatFromAny coerces an any value (likely surfaced from a gin.H or a
// JSON-decoded map) to float64. Returns 0 for unsupported types so the KPI
// block degrades gracefully rather than panicking on shape changes.
func floatFromAny(v any) float64 {
	switch x := v.(type) {
	case float64:
		return x
	case float32:
		return float64(x)
	case int:
		return float64(x)
	case int32:
		return float64(x)
	case int64:
		return float64(x)
	default:
		return 0
	}
}

// intFromAny is the int-flavoured counterpart of floatFromAny.
func intFromAny(v any) int {
	switch x := v.(type) {
	case int:
		return x
	case int32:
		return int(x)
	case int64:
		return int(x)
	case float64:
		return int(x)
	case float32:
		return int(x)
	default:
		return 0
	}
}
