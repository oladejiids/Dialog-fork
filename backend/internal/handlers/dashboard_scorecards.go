package handlers

// Staff Scorecards endpoint — Wave 3.
//
// Composite per-member score for the active cycle, weighted per the
// accountability_dashboard_plan.docx:
//
//	Final = Dialog 20% + Task 20% + Quality 25% + Impact 25% + Comm 10%
//
// Each component is normalised to 0–100. Quality + Impact roll up from
// Task.QualityScore / ImpactScore over tasks completed inside the cycle.
// Comm is hardcoded to 100 in Wave 3 (manager-assessed; the input UI lands
// in Wave 4). Anything missing (no tier, no scored tasks, no comp data)
// degrades the component to 0 rather than blocking the endpoint.

import (
	"net/http"
	"strings"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/gin-gonic/gin"
)

type scorecardRow struct {
	UserID            string  `json:"userId"`
	Name              string  `json:"name"`
	Email             string  `json:"email"`
	ServiceTier       *string `json:"serviceTier,omitempty"`
	DialogPct         float64 `json:"dialogPct"`
	TaskPct           float64 `json:"taskPct"`
	QualityScore      float64 `json:"qualityScore"` // 0–5 average
	ImpactScore       float64 `json:"impactScore"`  // 0–5 average
	CommScore         float64 `json:"commScore"`    // 0–100 manager-assessed (Wave 3 default 100)
	FinalScore        float64 `json:"finalScore"`
	Interpretation    string  `json:"interpretation"`     // Strong / Stable / Risk / Review
	RecommendedAction string  `json:"recommendedAction"`  // Retain / Monitor / PIP / Contract review
	ScoredTaskCount   int     `json:"scoredTaskCount"`
}

const scorecardDefaultCommScore = 100.0

// GetDashboardScorecards returns the composite scorecard rows for a cycle.
// GET /teams/:teamId/dashboard/scorecards?weekStart=YYYY-MM-DD
func (h *Handler) GetDashboardScorecards(c *gin.Context) {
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
	cycleStartT, _, cycleEndStr, err := cycleWindow(weekStart)
	if err != nil {
		respondError(c, http.StatusBadRequest, "invalid weekStart format")
		return
	}
	cycleStartStr := cycleStartT.Format("2006-01-02")

	settings, err := h.getOrCreateCompensationSettings(teamID)
	if err != nil {
		respondError(c, http.StatusInternalServerError, "db error loading settings")
		return
	}
	cycle, err := h.getOrCreateCompensationCycle(teamID, weekStart, settings)
	if err != nil {
		respondError(c, http.StatusInternalServerError, "db error loading cycle")
		return
	}

	var cycleMembers []models.TeamCompensationCycleMember
	if err := h.DB.Where("cycle_id = ?", cycle.ID).Find(&cycleMembers).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error loading cycle members")
		return
	}

	var teamMembers []models.TeamMember
	if err := h.DB.Where("team_id = ?", teamID).Find(&teamMembers).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error loading team members")
		return
	}
	tmByUser := make(map[string]models.TeamMember, len(teamMembers))
	for _, m := range teamMembers {
		tmByUser[m.UserID] = m
	}

	rows := make([]scorecardRow, 0, len(cycleMembers))
	for _, cm := range cycleMembers {
		tm := tmByUser[cm.UserID]

		dialogPct := cm.SuggestedRatio * 100
		if dialogPct > 100 {
			dialogPct = 100
		}

		taskPct := 0.0
		if cm.OutputTarget > 0 {
			taskPct = float64(cm.OutputAchieved) / float64(cm.OutputTarget) * 100
			if taskPct > 100 {
				taskPct = 100
			}
		}

		quality, impact, scoredCount, err := h.cycleQualityImpactAverages(teamID, cm.UserID, cycleStartStr, cycleEndStr)
		if err != nil {
			respondError(c, http.StatusInternalServerError, "db error computing scores")
			return
		}

		final := (dialogPct * 0.20) +
			(taskPct * 0.20) +
			((quality / 5.0) * 100 * 0.25) +
			((impact / 5.0) * 100 * 0.25) +
			(scorecardDefaultCommScore * 0.10)

		var serviceTierPtr *string
		if cm.ServiceTier != "" {
			s := cm.ServiceTier
			serviceTierPtr = &s
		}

		rows = append(rows, scorecardRow{
			UserID:            cm.UserID,
			Name:              tm.Name,
			Email:             tm.Email,
			ServiceTier:       serviceTierPtr,
			DialogPct:         dialogPct,
			TaskPct:           taskPct,
			QualityScore:      quality,
			ImpactScore:       impact,
			CommScore:         scorecardDefaultCommScore,
			FinalScore:        final,
			Interpretation:    scoreInterpretation(final),
			RecommendedAction: scoreRecommendedAction(final),
			ScoredTaskCount:   scoredCount,
		})
	}

	c.JSON(http.StatusOK, gin.H{
		"teamId":     teamID,
		"cycleStart": cycle.CycleStart,
		"cycleEnd":   cycle.CycleEnd,
		"items":      rows,
	})
}

// cycleQualityImpactAverages averages scored tasks for a user inside the
// cycle window. Returns (avgQuality, avgImpact, scoredCount, err).
func (h *Handler) cycleQualityImpactAverages(teamID, userID, cycleStart, cycleEnd string) (float64, float64, int, error) {
	type row struct {
		QualityScore *int
		ImpactScore  *int
	}
	var rows []row
	err := h.DB.
		Table("tasks AS t").
		Select("t.quality_score, t.impact_score").
		Joins("JOIN task_assignees AS ta ON ta.task_id = t.id").
		Where("t.team_id = ? AND ta.user_id = ?", teamID, userID).
		Where("t.scored_at IS NOT NULL").
		Where("t.scored_at >= ? AND t.scored_at <= ?", cycleStart+" 00:00:00", cycleEnd+" 23:59:59").
		Scan(&rows).Error
	if err != nil {
		return 0, 0, 0, err
	}
	qSum := 0
	qCount := 0
	iSum := 0
	iCount := 0
	for _, r := range rows {
		if r.QualityScore != nil {
			qSum += *r.QualityScore
			qCount++
		}
		if r.ImpactScore != nil {
			iSum += *r.ImpactScore
			iCount++
		}
	}
	q := 0.0
	if qCount > 0 {
		q = float64(qSum) / float64(qCount)
	}
	im := 0.0
	if iCount > 0 {
		im = float64(iSum) / float64(iCount)
	}
	scoredCount := qCount
	if iCount > scoredCount {
		scoredCount = iCount
	}
	return q, im, scoredCount, nil
}

func scoreInterpretation(final float64) string {
	switch {
	case final >= 85:
		return "Strong contributor"
	case final >= 70:
		return "Stable performer"
	case final >= 55:
		return "Performance risk"
	default:
		return "Contract review required"
	}
}

func scoreRecommendedAction(final float64) string {
	switch {
	case final >= 85:
		return "Retain"
	case final >= 70:
		return "Monitor"
	case final >= 55:
		return "PIP discussion"
	default:
		return "Contract review"
	}
}
