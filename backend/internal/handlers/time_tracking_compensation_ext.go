package handlers

import (
	"errors"
	"fmt"
	"math"
	"net/http"
	"sort"
	"strings"
	"time"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

const (
	defaultPartTimeTargetHours  float64 = 26
	defaultFullTimeTargetHours  float64 = 72
	defaultPartTimeBasePayout   float64 = 1500
	defaultFullTimeBasePayout   float64 = 3000
	defaultCurrencyCode         string  = "USD"
	defaultVideoBonusCapSeconds int64   = 3600
)

type weeklySessionRow struct {
	SessionID        string
	LocalDate        string
	SessionNumber    int
	StartTime        time.Time
	EndTime          *time.Time
	TotalDurationSec int64
	ReviewStatus     string
	HardBlock        bool
	VideoID          *string
	VideoProjectSlug *string
	VideoDurationSec *float64
	MeetingLink      *string
}

type weeklyCompensationMember struct {
	UserID                    string   `json:"userId"`
	Name                      string   `json:"name"`
	Email                     string   `json:"email"`
	Role                      string   `json:"role"`
	WorkMode                  *string  `json:"workMode,omitempty"`
	BasePayoutOverride        *float64 `json:"basePayoutOverride,omitempty"`
	Status                    string   `json:"status"`
	TargetHours               *float64 `json:"targetHours,omitempty"`
	ApprovedSessionSeconds    int64    `json:"approvedSessionSeconds"`
	ApprovedVideoBonusSeconds int64    `json:"approvedVideoBonusSeconds"`
	ApprovedSessionHours      *float64 `json:"approvedSessionHours,omitempty"`
	ApprovedVideoBonusHours   *float64 `json:"approvedVideoBonusHours,omitempty"`
	CompensatedHours          *float64 `json:"compensatedHours,omitempty"`
	ApprovedHours             *float64 `json:"approvedHours,omitempty"`
	PayoutRatio               *float64 `json:"payoutRatio,omitempty"`
	EffectiveBasePayout       *float64 `json:"effectiveBasePayout,omitempty"`
	ProbablePayout            *float64 `json:"probablePayout,omitempty"`
	CurrencyCode              string   `json:"currencyCode"`
}

func normalizeCurrencyCode(raw string) (string, bool) {
	code := strings.ToUpper(strings.TrimSpace(raw))
	if len(code) != 3 {
		return "", false
	}
	for _, r := range code {
		if r < 'A' || r > 'Z' {
			return "", false
		}
	}
	return code, true
}

func parseWeekWindow(weekStartStr string) (time.Time, time.Time, string, error) {
	weekStart, err := time.Parse("2006-01-02", strings.TrimSpace(weekStartStr))
	if err != nil {
		return time.Time{}, time.Time{}, "", err
	}
	weekEndExclusive := weekStart.AddDate(0, 0, 7)
	weekEnd := weekStart.AddDate(0, 0, 6).Format("2006-01-02")
	return weekStart, weekEndExclusive, weekEnd, nil
}

func defaultCompensationSettings(teamID string) models.TeamCompensationSettings {
	return models.TeamCompensationSettings{
		TeamID:               teamID,
		PartTimeTargetHours:  defaultPartTimeTargetHours,
		FullTimeTargetHours:  defaultFullTimeTargetHours,
		PartTimeBasePayout:   defaultPartTimeBasePayout,
		FullTimeBasePayout:   defaultFullTimeBasePayout,
		CurrencyCode:         defaultCurrencyCode,
		VideoBonusCapSeconds: defaultVideoBonusCapSeconds,
	}
}

func sanitizeCompensationSettings(settings *models.TeamCompensationSettings) bool {
	changed := false
	if settings.PartTimeTargetHours <= 0 {
		settings.PartTimeTargetHours = defaultPartTimeTargetHours
		changed = true
	}
	if settings.FullTimeTargetHours <= 0 {
		settings.FullTimeTargetHours = defaultFullTimeTargetHours
		changed = true
	}
	if settings.PartTimeBasePayout < 0 {
		settings.PartTimeBasePayout = defaultPartTimeBasePayout
		changed = true
	}
	if settings.FullTimeBasePayout < 0 {
		settings.FullTimeBasePayout = defaultFullTimeBasePayout
		changed = true
	}
	code, ok := normalizeCurrencyCode(settings.CurrencyCode)
	if !ok {
		settings.CurrencyCode = defaultCurrencyCode
		changed = true
	} else if code != settings.CurrencyCode {
		settings.CurrencyCode = code
		changed = true
	}
	if settings.VideoBonusCapSeconds < 0 {
		settings.VideoBonusCapSeconds = defaultVideoBonusCapSeconds
		changed = true
	}
	return changed
}

func (h *Handler) getOrCreateCompensationSettings(teamID string) (models.TeamCompensationSettings, error) {
	var settings models.TeamCompensationSettings
	err := h.DB.Where("team_id = ?", teamID).First(&settings).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		settings = defaultCompensationSettings(teamID)
		if err := h.DB.Create(&settings).Error; err != nil {
			return models.TeamCompensationSettings{}, err
		}
		return settings, nil
	}
	if err != nil {
		return models.TeamCompensationSettings{}, err
	}

	if sanitizeCompensationSettings(&settings) {
		if err := h.DB.Save(&settings).Error; err != nil {
			return models.TeamCompensationSettings{}, err
		}
	}
	return settings, nil
}

func floatPtr(v float64) *float64 {
	return &v
}

func minInt64(a, b int64) int64 {
	if a < b {
		return a
	}
	return b
}

func (h *Handler) fetchWeeklySessionRows(teamID, userID, weekStartStr, weekEndStr string) ([]weeklySessionRow, error) {
	rows := make([]weeklySessionRow, 0)
	err := h.DB.Table("sessions").
		Select(`
			sessions.id AS session_id,
			sessions.local_date AS local_date,
			sessions.session_number AS session_number,
			sessions.start_time AS start_time,
			sessions.end_time AS end_time,
			sessions.total_duration_sec AS total_duration_sec,
			COALESCE(session_reflections.review_status, 'pending') AS review_status,
			COALESCE(session_reflections.hard_block, false) AS hard_block,
			session_reflections.video_id AS video_id,
			videos.project_slug AS video_project_slug,
			videos.duration_sec AS video_duration_sec,
			session_reflections.meeting_link AS meeting_link
		`).
		Joins("LEFT JOIN session_reflections ON session_reflections.session_id = sessions.id").
		Joins("LEFT JOIN videos ON videos.id = session_reflections.video_id").
		Where("sessions.team_id = ? AND sessions.user_id = ? AND sessions.status = ? AND sessions.local_date >= ? AND sessions.local_date <= ?",
			teamID,
			userID,
			string(models.SessionStatusEnded),
			weekStartStr,
			weekEndStr,
		).
		Order("sessions.local_date ASC, sessions.session_number ASC, sessions.start_time ASC").
		Scan(&rows).Error
	return rows, err
}

func calculateCompensationForMember(
	workMode *models.TeamMemberWorkMode,
	basePayoutOverride *float64,
	settings models.TeamCompensationSettings,
	sessionRows []weeklySessionRow,
) (
	status string,
	targetHours *float64,
	effectiveBasePayout *float64,
	approvedSessionSeconds int64,
	approvedVideoBonusSeconds int64,
	compensatedHours *float64,
	payoutRatio *float64,
	probablePayout *float64,
) {
	if workMode == nil {
		return "excluded_work_mode_unset", nil, nil, 0, 0, nil, nil, nil
	}

	var target float64
	var base float64
	switch *workMode {
	case models.TeamMemberWorkModePartTime:
		target = settings.PartTimeTargetHours
		base = settings.PartTimeBasePayout
	case models.TeamMemberWorkModeFullTime:
		target = settings.FullTimeTargetHours
		base = settings.FullTimeBasePayout
	default:
		return "excluded_work_mode_unset", nil, nil, 0, 0, nil, nil, nil
	}

	if basePayoutOverride != nil {
		override := *basePayoutOverride
		if override >= 0 {
			base = override
		}
	}

	for _, row := range sessionRows {
		if row.ReviewStatus != string(models.SessionReviewStatusApproved) {
			continue
		}
		approvedSessionSeconds += minInt64(row.TotalDurationSec, approvedSessionMaxSeconds)
		if row.VideoDurationSec != nil {
			videoSeconds := int64(math.Round(*row.VideoDurationSec))
			if videoSeconds < 0 {
				videoSeconds = 0
			}
			capSeconds := settings.VideoBonusCapSeconds
			if capSeconds >= 0 && videoSeconds > capSeconds {
				videoSeconds = capSeconds
			}
			approvedVideoBonusSeconds += videoSeconds
		}
	}

	compHours := float64(approvedSessionSeconds+approvedVideoBonusSeconds) / 3600
	ratio := 0.0
	if target > 0 {
		ratio = compHours / target
		if ratio > 1 {
			ratio = 1
		}
	}
	payout := base * ratio
	return "eligible", floatPtr(target), floatPtr(base), approvedSessionSeconds, approvedVideoBonusSeconds, floatPtr(compHours), floatPtr(ratio), floatPtr(payout)
}

func (h *Handler) buildWeeklyCompensation(teamID, weekStartStr string) (gin.H, error) {
	_, _, weekEndStr, err := parseWeekWindow(weekStartStr)
	if err != nil {
		return nil, err
	}

	settings, err := h.getOrCreateCompensationSettings(teamID)
	if err != nil {
		return nil, err
	}

	var members []models.TeamMember
	if err := h.DB.Where("team_id = ?", teamID).Find(&members).Error; err != nil {
		return nil, err
	}
	sort.SliceStable(members, func(i, j int) bool {
		return strings.ToLower(members[i].Name) < strings.ToLower(members[j].Name)
	})

	responseMembers := make([]weeklyCompensationMember, 0, len(members))
	eligibleUsers := 0
	excludedUsers := 0
	totalTargetHours := 0.0
	totalApprovedSessionHours := 0.0
	totalApprovedVideoBonusHours := 0.0
	totalCompensatedHours := 0.0
	totalProbablePayout := 0.0

	for _, member := range members {
		rows, err := h.fetchWeeklySessionRows(teamID, member.UserID, weekStartStr, weekEndStr)
		if err != nil {
			return nil, err
		}
		status, targetHours, effectiveBasePayout, approvedSessionSeconds, approvedVideoBonusSeconds, compensatedHours, payoutRatio, probablePayout :=
			calculateCompensationForMember(member.WorkMode, member.BasePayoutOverride, settings, rows)

		item := weeklyCompensationMember{
			UserID:                    member.UserID,
			Name:                      member.Name,
			Email:                     member.Email,
			Role:                      member.Role,
			BasePayoutOverride:        member.BasePayoutOverride,
			Status:                    status,
			TargetHours:               targetHours,
			ApprovedSessionSeconds:    approvedSessionSeconds,
			ApprovedVideoBonusSeconds: approvedVideoBonusSeconds,
			PayoutRatio:               payoutRatio,
			EffectiveBasePayout:       effectiveBasePayout,
			ProbablePayout:            probablePayout,
			CurrencyCode:              settings.CurrencyCode,
		}
		if member.WorkMode != nil {
			mode := string(*member.WorkMode)
			item.WorkMode = &mode
		}

		approvedSessionHours := float64(approvedSessionSeconds) / 3600
		approvedVideoBonusHours := float64(approvedVideoBonusSeconds) / 3600
		item.ApprovedSessionHours = floatPtr(approvedSessionHours)
		item.ApprovedVideoBonusHours = floatPtr(approvedVideoBonusHours)
		if compensatedHours != nil {
			item.CompensatedHours = compensatedHours
			item.ApprovedHours = floatPtr(*compensatedHours)
		}

		if status == "eligible" {
			eligibleUsers++
			if targetHours != nil {
				totalTargetHours += *targetHours
			}
			totalApprovedSessionHours += approvedSessionHours
			totalApprovedVideoBonusHours += approvedVideoBonusHours
			if compensatedHours != nil {
				totalCompensatedHours += *compensatedHours
			}
			if probablePayout != nil {
				totalProbablePayout += *probablePayout
			}
		} else {
			excludedUsers++
		}

		responseMembers = append(responseMembers, item)
	}

	return gin.H{
		"teamId":    teamID,
		"weekStart": weekStartStr,
		"weekEnd":   weekEndStr,
		"settings":  settings,
		"members":   responseMembers,
		"summary": gin.H{
			"eligibleUsers":                eligibleUsers,
			"excludedUsers":                excludedUsers,
			"totalTargetHours":             totalTargetHours,
			"totalApprovedSessionHours":    totalApprovedSessionHours,
			"totalApprovedVideoBonusHours": totalApprovedVideoBonusHours,
			"totalCompensatedHours":        totalCompensatedHours,
			"totalApprovedHours":           totalCompensatedHours,
			"totalProbablePayout":          totalProbablePayout,
			"currencyCode":                 settings.CurrencyCode,
		},
	}, nil
}

// GetTeamCompensationSettings returns team-level compensation defaults.
// GET /teams/:teamId/compensation/settings
func (h *Handler) GetTeamCompensationSettings(c *gin.Context) {
	teamID := c.Param("teamId")
	selectedTeamID := c.GetString("team.id")
	if selectedTeamID != "" && selectedTeamID != teamID {
		respondError(c, http.StatusForbidden, "forbidden")
		return
	}
	if !h.requireTeamOwnerOrAdmin(c, teamID) {
		return
	}

	settings, err := h.getOrCreateCompensationSettings(teamID)
	if err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}
	c.JSON(http.StatusOK, settings)
}

// PatchTeamCompensationSettings updates team-level compensation defaults.
// PATCH /teams/:teamId/compensation/settings
func (h *Handler) PatchTeamCompensationSettings(c *gin.Context) {
	teamID := c.Param("teamId")
	selectedTeamID := c.GetString("team.id")
	if selectedTeamID != "" && selectedTeamID != teamID {
		respondError(c, http.StatusForbidden, "forbidden")
		return
	}
	if !h.requireTeamOwnerOrAdmin(c, teamID) {
		return
	}

	var req struct {
		PartTimeTargetHours  *float64 `json:"partTimeTargetHours"`
		FullTimeTargetHours  *float64 `json:"fullTimeTargetHours"`
		PartTimeBasePayout   *float64 `json:"partTimeBasePayout"`
		FullTimeBasePayout   *float64 `json:"fullTimeBasePayout"`
		CurrencyCode         *string  `json:"currencyCode"`
		VideoBonusCapSeconds *int64   `json:"videoBonusCapSeconds"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		respondError(c, http.StatusBadRequest, "invalid request")
		return
	}

	settings, err := h.getOrCreateCompensationSettings(teamID)
	if err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}

	if req.PartTimeTargetHours != nil {
		if *req.PartTimeTargetHours <= 0 {
			respondError(c, http.StatusBadRequest, "partTimeTargetHours must be greater than 0")
			return
		}
		settings.PartTimeTargetHours = *req.PartTimeTargetHours
	}
	if req.FullTimeTargetHours != nil {
		if *req.FullTimeTargetHours <= 0 {
			respondError(c, http.StatusBadRequest, "fullTimeTargetHours must be greater than 0")
			return
		}
		settings.FullTimeTargetHours = *req.FullTimeTargetHours
	}
	if req.PartTimeBasePayout != nil {
		if *req.PartTimeBasePayout < 0 {
			respondError(c, http.StatusBadRequest, "partTimeBasePayout must be >= 0")
			return
		}
		settings.PartTimeBasePayout = *req.PartTimeBasePayout
	}
	if req.FullTimeBasePayout != nil {
		if *req.FullTimeBasePayout < 0 {
			respondError(c, http.StatusBadRequest, "fullTimeBasePayout must be >= 0")
			return
		}
		settings.FullTimeBasePayout = *req.FullTimeBasePayout
	}
	if req.CurrencyCode != nil {
		code, ok := normalizeCurrencyCode(*req.CurrencyCode)
		if !ok {
			respondError(c, http.StatusBadRequest, "currencyCode must be a 3-letter code")
			return
		}
		settings.CurrencyCode = code
	}
	if req.VideoBonusCapSeconds != nil {
		if *req.VideoBonusCapSeconds < 0 {
			respondError(c, http.StatusBadRequest, "videoBonusCapSeconds must be >= 0")
			return
		}
		settings.VideoBonusCapSeconds = *req.VideoBonusCapSeconds
	}

	if err := h.DB.Save(&settings).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "could not update settings")
		return
	}
	c.JSON(http.StatusOK, settings)
}

// PatchTeamMemberCompensation updates per-member compensation overrides.
// PATCH /teams/:teamId/members/:userId/compensation
func (h *Handler) PatchTeamMemberCompensation(c *gin.Context) {
	teamID := c.Param("teamId")
	userID := c.Param("userId")
	selectedTeamID := c.GetString("team.id")
	if selectedTeamID != "" && selectedTeamID != teamID {
		respondError(c, http.StatusForbidden, "forbidden")
		return
	}
	if !h.requireTeamOwnerOrAdmin(c, teamID) {
		return
	}

	var req map[string]*float64
	if err := c.ShouldBindJSON(&req); err != nil {
		respondError(c, http.StatusBadRequest, "invalid request")
		return
	}
	override, provided := req["basePayoutOverride"]
	if !provided {
		respondError(c, http.StatusBadRequest, "basePayoutOverride is required")
		return
	}
	if override != nil && *override < 0 {
		respondError(c, http.StatusBadRequest, "basePayoutOverride must be >= 0")
		return
	}

	var member models.TeamMember
	if err := h.DB.Where("team_id = ? AND user_id = ?", teamID, userID).First(&member).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			respondError(c, http.StatusNotFound, "team member not found")
			return
		}
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}

	if err := h.DB.Model(&models.TeamMember{}).
		Where("team_id = ? AND user_id = ?", teamID, userID).
		Update("base_payout_override", override).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "could not update member compensation")
		return
	}

	member.BasePayoutOverride = override
	c.JSON(http.StatusOK, member)
}

func formatPayoutCurrencyAmount(code string, amount float64) string {
	return fmt.Sprintf("%s %.2f", code, amount)
}
