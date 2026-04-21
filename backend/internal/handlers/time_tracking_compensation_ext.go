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
	"github.com/google/uuid"
	"gorm.io/gorm"
)

const (
	defaultPartTimeTargetHours  float64 = 26
	defaultFullTimeTargetHours  float64 = 72
	defaultPartTimeMinVideos    int     = 13
	defaultFullTimeMinVideos    int     = 36
	defaultPartTimeBasePayout   float64 = 1500
	defaultFullTimeBasePayout   float64 = 3000
	defaultCurrencyCode         string  = "USD"
	defaultVideoBonusCapSeconds int64   = 3600
	defaultTeamTimezone         string  = "Europe/Paris"
	defaultCycleAnchorDate      string  = "2026-01-05"
	defaultCycleAmountMode      string  = string(models.CompensationCycleAmountModeMonthlyDiv2)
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
	UserID                       string     `json:"userId"`
	Name                         string     `json:"name"`
	Email                        string     `json:"email"`
	Role                         string     `json:"role"`
	WorkMode                     *string    `json:"workMode,omitempty"`
	BasePayoutOverride           *float64   `json:"basePayoutOverride,omitempty"`
	ServiceTier                  *string    `json:"serviceTier,omitempty"`
	MonthlyRate                  *float64   `json:"monthlyRate,omitempty"`
	PaySchedule                  *string    `json:"paySchedule,omitempty"`
	Status                       string     `json:"status"`
	TargetHours                  *float64   `json:"targetHours,omitempty"`
	MinimumVideos                int        `json:"minimumVideos"`
	ApprovedSessionSeconds       int64      `json:"approvedSessionSeconds"`
	ApprovedVideoBonusSeconds    int64      `json:"approvedVideoBonusSeconds"`
	ApprovedSessionHours         *float64   `json:"approvedSessionHours,omitempty"`
	ApprovedVideoBonusHours      *float64   `json:"approvedVideoBonusHours,omitempty"`
	CompensatedHours             *float64   `json:"compensatedHours,omitempty"`
	ApprovedHours                *float64   `json:"approvedHours,omitempty"`
	PayoutRatio                  *float64   `json:"payoutRatio,omitempty"`
	HoursRatio                   *float64   `json:"hoursRatio,omitempty"`
	VideoRatio                   *float64   `json:"videoRatio,omitempty"`
	SuggestedRatio               *float64   `json:"suggestedRatio,omitempty"`
	EffectiveBasePayout          *float64   `json:"effectiveBasePayout,omitempty"`
	ProbablePayout               *float64   `json:"probablePayout,omitempty"`
	CurrencyCode                 string     `json:"currencyCode"`
	FullTierAmount               float64    `json:"fullTierAmount"`
	SuggestedProratedAmount      float64    `json:"suggestedProratedAmount"`
	ManagerDefaultAmount         float64    `json:"managerDefaultAmount"`
	ManagerFinalAmount           *float64   `json:"managerFinalAmount,omitempty"`
	DecisionReason               *string    `json:"decisionReason,omitempty"`
	DecisionByID                 *string    `json:"decisionById,omitempty"`
	DecisionAt                   *time.Time `json:"decisionAt,omitempty"`
	ApprovedVideoSummaries       int        `json:"approvedVideoSummaries"`
	InferredAcceptedDeliverables int        `json:"inferredAcceptedDeliverables"`
	OutputTarget                 int        `json:"outputTarget"`
	OutputAchieved               int        `json:"outputAchieved"`
	OutputRatio                  float64    `json:"outputRatio"`
	ProjectDeliverableAmount     float64    `json:"projectDeliverableAmount"`
	VarianceAmount               float64    `json:"varianceAmount"`
	InvoiceGenerationEligible    bool       `json:"invoiceGenerationEligible"`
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
		TeamID:                    teamID,
		PartTimeTargetHours:       defaultPartTimeTargetHours,
		FullTimeTargetHours:       defaultFullTimeTargetHours,
		PartTimeMinApprovedVideos: defaultPartTimeMinVideos,
		FullTimeMinApprovedVideos: defaultFullTimeMinVideos,
		PartTimeBasePayout:        defaultPartTimeBasePayout,
		FullTimeBasePayout:        defaultFullTimeBasePayout,
		T1MonthlyRate:             1500,
		T2MonthlyRate:             2000,
		T3MonthlyRate:             2500,
		T4MonthlyRate:             3000,
		T5MonthlyRate:             3500,
		T6MonthlyRate:             4000,
		T7MonthlyRate:             4500,
		T8MonthlyRate:             5000,
		CurrencyCode:              defaultCurrencyCode,
		VideoBonusCapSeconds:      defaultVideoBonusCapSeconds,
		TeamTimezone:              defaultTeamTimezone,
		CycleAnchorDate:           defaultCycleAnchorDate,
		CycleAmountMode:           defaultCycleAmountMode,
		ShowProbableAsTooltip:     true,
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
	if settings.PartTimeMinApprovedVideos <= 0 {
		settings.PartTimeMinApprovedVideos = defaultPartTimeMinVideos
		changed = true
	}
	if settings.FullTimeMinApprovedVideos <= 0 {
		settings.FullTimeMinApprovedVideos = defaultFullTimeMinVideos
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
	if strings.TrimSpace(settings.TeamTimezone) == "" {
		settings.TeamTimezone = defaultTeamTimezone
		changed = true
	}
	if _, err := time.LoadLocation(settings.TeamTimezone); err != nil {
		settings.TeamTimezone = defaultTeamTimezone
		changed = true
	}
	if _, err := time.Parse("2006-01-02", strings.TrimSpace(settings.CycleAnchorDate)); err != nil {
		settings.CycleAnchorDate = defaultCycleAnchorDate
		changed = true
	}
	switch models.CompensationCycleAmountMode(strings.TrimSpace(settings.CycleAmountMode)) {
	case models.CompensationCycleAmountModeMonthlyDiv2, models.CompensationCycleAmountModeDayProrata:
	default:
		settings.CycleAmountMode = defaultCycleAmountMode
		changed = true
	}
	if settings.T1MonthlyRate < 0 {
		settings.T1MonthlyRate = 1500
		changed = true
	}
	if settings.T2MonthlyRate < 0 {
		settings.T2MonthlyRate = 2000
		changed = true
	}
	if settings.T3MonthlyRate < 0 {
		settings.T3MonthlyRate = 2500
		changed = true
	}
	if settings.T4MonthlyRate < 0 {
		settings.T4MonthlyRate = 3000
		changed = true
	}
	if settings.T5MonthlyRate < 0 {
		settings.T5MonthlyRate = 3500
		changed = true
	}
	if settings.T6MonthlyRate < 0 {
		settings.T6MonthlyRate = 4000
		changed = true
	}
	if settings.T7MonthlyRate < 0 {
		settings.T7MonthlyRate = 4500
		changed = true
	}
	if settings.T8MonthlyRate < 0 {
		settings.T8MonthlyRate = 5000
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

func derefFloat(v *float64) float64 {
	if v == nil {
		return 0
	}
	return *v
}

func minInt64(a, b int64) int64 {
	if a < b {
		return a
	}
	return b
}

func normalizeServiceTier(raw string) (*models.TeamMemberServiceTier, bool) {
	tier := strings.ToUpper(strings.TrimSpace(raw))
	switch models.TeamMemberServiceTier(tier) {
	case models.TeamMemberServiceTierT1,
		models.TeamMemberServiceTierT2,
		models.TeamMemberServiceTierT3,
		models.TeamMemberServiceTierT4,
		models.TeamMemberServiceTierT5,
		models.TeamMemberServiceTierT6,
		models.TeamMemberServiceTierT7,
		models.TeamMemberServiceTierT8,
		models.TeamMemberServiceTierProject:
		t := models.TeamMemberServiceTier(tier)
		return &t, true
	default:
		return nil, false
	}
}

func mapWorkModeToTier(workMode *models.TeamMemberWorkMode) *models.TeamMemberServiceTier {
	if workMode == nil {
		return nil
	}
	switch *workMode {
	case models.TeamMemberWorkModePartTime:
		t := models.TeamMemberServiceTierT1
		return &t
	case models.TeamMemberWorkModeFullTime:
		t := models.TeamMemberServiceTierT4
		return &t
	default:
		return nil
	}
}

func mapTierToWorkMode(tier *models.TeamMemberServiceTier) *models.TeamMemberWorkMode {
	if tier == nil {
		return nil
	}
	switch *tier {
	case models.TeamMemberServiceTierT1, models.TeamMemberServiceTierT2, models.TeamMemberServiceTierT3:
		mode := models.TeamMemberWorkModePartTime
		return &mode
	case models.TeamMemberServiceTierT4, models.TeamMemberServiceTierT5, models.TeamMemberServiceTierT6, models.TeamMemberServiceTierT7, models.TeamMemberServiceTierT8:
		mode := models.TeamMemberWorkModeFullTime
		return &mode
	default:
		return nil
	}
}

func normalizePaySchedule(raw string) (*models.TeamMemberPaySchedule, bool) {
	v := strings.ToLower(strings.TrimSpace(raw))
	switch models.TeamMemberPaySchedule(v) {
	case models.TeamMemberPayScheduleBiWeekly, models.TeamMemberPayScheduleMonthly:
		s := models.TeamMemberPaySchedule(v)
		return &s, true
	default:
		return nil, false
	}
}

func isInvoiceGenerationEligible(paySchedule *models.TeamMemberPaySchedule, cycleOrdinal int) bool {
	if paySchedule == nil || *paySchedule == models.TeamMemberPayScheduleBiWeekly {
		return true
	}
	// Monthly schedule means 2-cycle cadence (every second biweekly cycle).
	return cycleOrdinal%2 == 1
}

func tierMonthlyRate(settings models.TeamCompensationSettings, tier *models.TeamMemberServiceTier) float64 {
	if tier == nil {
		return 0
	}
	switch *tier {
	case models.TeamMemberServiceTierT1:
		return settings.T1MonthlyRate
	case models.TeamMemberServiceTierT2:
		return settings.T2MonthlyRate
	case models.TeamMemberServiceTierT3:
		return settings.T3MonthlyRate
	case models.TeamMemberServiceTierT4:
		return settings.T4MonthlyRate
	case models.TeamMemberServiceTierT5:
		return settings.T5MonthlyRate
	case models.TeamMemberServiceTierT6:
		return settings.T6MonthlyRate
	case models.TeamMemberServiceTierT7:
		return settings.T7MonthlyRate
	case models.TeamMemberServiceTierT8:
		return settings.T8MonthlyRate
	default:
		return 0
	}
}

func tierOutputTarget(tier *models.TeamMemberServiceTier) int {
	if tier == nil {
		return 0
	}
	switch *tier {
	case models.TeamMemberServiceTierT1, models.TeamMemberServiceTierT2, models.TeamMemberServiceTierT3:
		return 13
	case models.TeamMemberServiceTierT4, models.TeamMemberServiceTierT5, models.TeamMemberServiceTierT6, models.TeamMemberServiceTierT7, models.TeamMemberServiceTierT8:
		return 36
	default:
		return 0
	}
}

func biWeeklyAmount(monthlyRate float64, mode models.CompensationCycleAmountMode, cycleStart, cycleEnd time.Time) float64 {
	if monthlyRate <= 0 {
		return 0
	}
	if mode != models.CompensationCycleAmountModeDayProrata {
		return monthlyRate / 2
	}

	total := 0.0
	for day := cycleStart; !day.After(cycleEnd); day = day.AddDate(0, 0, 1) {
		daysInMonth := time.Date(day.Year(), day.Month()+1, 0, 0, 0, 0, 0, day.Location()).Day()
		if daysInMonth <= 0 {
			continue
		}
		total += monthlyRate / float64(daysInMonth)
	}
	return total
}

func cycleWindow(cycleStartStr string) (time.Time, time.Time, string, error) {
	cycleStart, err := time.Parse("2006-01-02", strings.TrimSpace(cycleStartStr))
	if err != nil {
		return time.Time{}, time.Time{}, "", err
	}
	cycleEnd := cycleStart.AddDate(0, 0, 13)
	return cycleStart, cycleEnd.AddDate(0, 0, 1), cycleEnd.Format("2006-01-02"), nil
}

func cycleOrdinalFromAnchor(anchorDateStr string, cycleStart time.Time) int {
	anchorDate, err := time.Parse("2006-01-02", strings.TrimSpace(anchorDateStr))
	if err != nil {
		anchorDate, _ = time.Parse("2006-01-02", defaultCycleAnchorDate)
	}
	days := int(cycleStart.Sub(anchorDate).Hours() / 24)
	if days < 0 {
		days = 0
	}
	return days / 14
}

func doneState(state string, progress int) bool {
	if progress >= 100 {
		return true
	}
	switch strings.ToLower(strings.TrimSpace(state)) {
	case "done", "completed", "complete", "closed":
		return true
	default:
		return false
	}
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

func (h *Handler) inferAcceptedDeliverables(teamID, userID, cycleStartStr, cycleEndStr string) (int, error) {
	type row struct {
		TaskID   uint
		State    string
		Progress int
	}
	rows := make([]row, 0)
	if err := h.DB.Table("session_tasks").
		Select("session_tasks.task_id AS task_id, session_tasks.state AS state, session_tasks.progress AS progress").
		Joins("JOIN sessions ON sessions.id = session_tasks.session_id").
		Joins("JOIN session_reflections ON session_reflections.session_id = sessions.id").
		Where("sessions.team_id = ? AND sessions.user_id = ? AND sessions.status = ? AND sessions.local_date >= ? AND sessions.local_date <= ? AND session_reflections.review_status = ?",
			teamID,
			userID,
			string(models.SessionStatusEnded),
			cycleStartStr,
			cycleEndStr,
			string(models.SessionReviewStatusApproved),
		).
		Scan(&rows).Error; err != nil {
		return 0, err
	}
	seen := make(map[uint]struct{})
	count := 0
	for _, r := range rows {
		if r.TaskID == 0 {
			continue
		}
		if !doneState(r.State, r.Progress) {
			continue
		}
		if _, ok := seen[r.TaskID]; ok {
			continue
		}
		seen[r.TaskID] = struct{}{}
		count++
	}
	return count, nil
}

func (h *Handler) acceptedProjectDeliverableAmount(teamID, userID, cycleStartStr string) (float64, error) {
	var total float64
	err := h.DB.Model(&models.TeamProjectTierDeliverable{}).
		Where("team_id = ? AND user_id = ? AND cycle_start = ? AND status = ?", teamID, userID, cycleStartStr, "accepted").
		Select("COALESCE(SUM(fixed_fee), 0)").Scan(&total).Error
	return total, err
}

func (h *Handler) ensureMemberTierBackfill(member *models.TeamMember, settings models.TeamCompensationSettings) error {
	if member == nil {
		return nil
	}
	changed := false
	if member.ServiceTier == nil {
		mapped := mapWorkModeToTier(member.WorkMode)
		if mapped != nil {
			member.ServiceTier = mapped
			changed = true
		}
	}
	if member.MonthlyRate == nil && member.BasePayoutOverride != nil && *member.BasePayoutOverride >= 0 {
		v := *member.BasePayoutOverride
		member.MonthlyRate = &v
		changed = true
	}
	if member.MonthlyRate == nil && member.ServiceTier != nil && *member.ServiceTier != models.TeamMemberServiceTierProject {
		v := tierMonthlyRate(settings, member.ServiceTier)
		member.MonthlyRate = &v
		changed = true
	}
	if member.PaySchedule == nil {
		s := models.TeamMemberPayScheduleBiWeekly
		member.PaySchedule = &s
		changed = true
	}
	if !changed {
		return nil
	}
	return h.DB.Model(&models.TeamMember{}).
		Where("team_id = ? AND user_id = ?", member.TeamID, member.UserID).
		Updates(map[string]any{
			"service_tier": member.ServiceTier,
			"monthly_rate": member.MonthlyRate,
			"pay_schedule": member.PaySchedule,
		}).Error
}

func (h *Handler) getOrCreateCompensationCycle(teamID, cycleStartStr string, settings models.TeamCompensationSettings) (models.TeamCompensationCycle, error) {
	cycleStart, _, cycleEndStr, err := cycleWindow(cycleStartStr)
	if err != nil {
		return models.TeamCompensationCycle{}, err
	}
	cycleOrdinal := cycleOrdinalFromAnchor(settings.CycleAnchorDate, cycleStart)
	pairIndex := (cycleOrdinal / 2) + 1
	var cycle models.TeamCompensationCycle
	err = h.DB.Where("team_id = ? AND cycle_start = ?", teamID, cycleStartStr).First(&cycle).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		cycle = models.TeamCompensationCycle{
			TeamID:       teamID,
			CycleStart:   cycleStartStr,
			CycleEnd:     cycleEndStr,
			CycleOrdinal: cycleOrdinal,
			PairIndex:    pairIndex,
			Timezone:     settings.TeamTimezone,
			AmountMode:   models.CompensationCycleAmountMode(settings.CycleAmountMode),
			CurrencyCode: settings.CurrencyCode,
			Status:       models.TeamCompensationCycleStatusOpen,
			GeneratedAt:  time.Now(),
		}
		if err := h.DB.Create(&cycle).Error; err != nil {
			return models.TeamCompensationCycle{}, err
		}
		return cycle, nil
	}
	if err != nil {
		return models.TeamCompensationCycle{}, err
	}

	updates := map[string]any{}
	if cycle.CycleEnd != cycleEndStr {
		updates["cycle_end"] = cycleEndStr
	}
	if cycle.Timezone != settings.TeamTimezone {
		updates["timezone"] = settings.TeamTimezone
	}
	if cycle.AmountMode != models.CompensationCycleAmountMode(settings.CycleAmountMode) {
		updates["amount_mode"] = models.CompensationCycleAmountMode(settings.CycleAmountMode)
	}
	if cycle.CurrencyCode != settings.CurrencyCode {
		updates["currency_code"] = settings.CurrencyCode
	}
	if cycle.CycleOrdinal != cycleOrdinal {
		updates["cycle_ordinal"] = cycleOrdinal
	}
	if cycle.PairIndex != pairIndex {
		updates["pair_index"] = pairIndex
	}
	if len(updates) > 0 {
		if err := h.DB.Model(&models.TeamCompensationCycle{}).Where("id = ?", cycle.ID).Updates(updates).Error; err != nil {
			return models.TeamCompensationCycle{}, err
		}
		cycle.CycleEnd = cycleEndStr
		cycle.CycleOrdinal = cycleOrdinal
		cycle.PairIndex = pairIndex
		cycle.Timezone = settings.TeamTimezone
		cycle.AmountMode = models.CompensationCycleAmountMode(settings.CycleAmountMode)
		cycle.CurrencyCode = settings.CurrencyCode
	}
	return cycle, nil
}

func (h *Handler) createCompNotification(userID string, nType models.NotificationType, title, message, link string, actorID string) {
	if strings.TrimSpace(userID) == "" {
		return
	}
	linkVal := strings.TrimSpace(link)
	var linkPtr *string
	if linkVal != "" {
		linkPtr = &linkVal
	}
	var actorPtr *string
	if strings.TrimSpace(actorID) != "" {
		actorPtr = &actorID
	}
	_ = h.createNotification(&models.Notification{
		ID:        uuid.NewString(),
		UserID:    userID,
		Type:      nType,
		Title:     title,
		Message:   message,
		LinkURL:   linkPtr,
		Read:      false,
		CreatedAt: time.Now(),
		ActorID:   actorPtr,
	})
}

func calculateCompensationForMember(
	workMode *models.TeamMemberWorkMode,
	basePayoutOverride *float64,
	settings models.TeamCompensationSettings,
	sessionRows []weeklySessionRow,
) (
	status string,
	targetHours *float64,
	minimumVideos int,
	effectiveBasePayout *float64,
	approvedSessionSeconds int64,
	approvedVideoBonusSeconds int64,
	compensatedHours *float64,
	hoursRatio *float64,
	videoRatio *float64,
	suggestedRatio *float64,
	payoutRatio *float64,
	probablePayout *float64,
) {
	if workMode == nil {
		return "excluded_work_mode_unset", nil, 0, nil, 0, 0, nil, nil, nil, nil, nil, nil
	}

	var target float64
	var base float64
	minVideos := 0
	switch *workMode {
	case models.TeamMemberWorkModePartTime:
		target = settings.PartTimeTargetHours
		minVideos = settings.PartTimeMinApprovedVideos
		base = settings.PartTimeBasePayout
	case models.TeamMemberWorkModeFullTime:
		target = settings.FullTimeTargetHours
		minVideos = settings.FullTimeMinApprovedVideos
		base = settings.FullTimeBasePayout
	default:
		return "excluded_work_mode_unset", nil, 0, nil, 0, 0, nil, nil, nil, nil, nil, nil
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

	approvedVideoSummaries := 0
	for _, row := range sessionRows {
		if row.ReviewStatus == string(models.SessionReviewStatusApproved) && row.VideoID != nil && strings.TrimSpace(*row.VideoID) != "" {
			approvedVideoSummaries++
		}
	}

	compHours := float64(approvedSessionSeconds+approvedVideoBonusSeconds) / 3600
	hRatio := 0.0
	if target > 0 {
		hRatio = compHours / target
		if hRatio > 1 {
			hRatio = 1
		}
	}
	vRatio := 1.0
	if minVideos > 0 {
		vRatio = float64(approvedVideoSummaries) / float64(minVideos)
		if vRatio > 1 {
			vRatio = 1
		}
		if vRatio < 0 {
			vRatio = 0
		}
	}
	ratio := math.Min(hRatio, vRatio)
	payout := base * ratio
	return "eligible",
		floatPtr(target),
		minVideos,
		floatPtr(base),
		approvedSessionSeconds,
		approvedVideoBonusSeconds,
		floatPtr(compHours),
		floatPtr(hRatio),
		floatPtr(vRatio),
		floatPtr(ratio),
		floatPtr(ratio),
		floatPtr(payout)
}

func (h *Handler) buildWeeklyCompensation(teamID, weekStartStr, search string) (gin.H, error) {
	cycleStart, cycleEndExclusive, cycleEndStr, err := cycleWindow(weekStartStr)
	if err != nil {
		return nil, err
	}

	settings, err := h.getOrCreateCompensationSettings(teamID)
	if err != nil {
		return nil, err
	}
	cycle, err := h.getOrCreateCompensationCycle(teamID, weekStartStr, settings)
	if err != nil {
		return nil, err
	}

	var members []models.TeamMember
	memberQuery := h.DB.Where("team_id = ?", teamID)
	if search != "" {
		like := "%" + strings.ToLower(strings.TrimSpace(search)) + "%"
		memberQuery = memberQuery.Where("LOWER(COALESCE(name, '')) LIKE ? OR LOWER(COALESCE(email, '')) LIKE ? OR LOWER(COALESCE(user_id, '')) LIKE ?", like, like, like)
	}
	if err := memberQuery.Find(&members).Error; err != nil {
		return nil, err
	}
	sort.SliceStable(members, func(i, j int) bool {
		return strings.ToLower(members[i].Name) < strings.ToLower(members[j].Name)
	})

	responseMembers := make([]weeklyCompensationMember, 0, len(members))
	eligibleUsers := 0
	excludedUsers := 0
	assignedUsers := 0
	unassignedUsers := 0
	totalTargetHours := 0.0
	totalApprovedSessionHours := 0.0
	totalApprovedVideoBonusHours := 0.0
	totalCompensatedHours := 0.0
	totalApprovedHours := 0.0
	totalProbablePayout := 0.0
	totalFullTierAmount := 0.0
	totalSuggestedProratedAmount := 0.0
	totalManagerDefaultAmount := 0.0
	totalManagerFinalAmount := 0.0
	totalVarianceAmount := 0.0
	totalApprovedVideoSummaries := 0
	totalInferredAcceptedDeliverables := 0

	for _, member := range members {
		if err := h.ensureMemberTierBackfill(&member, settings); err != nil {
			return nil, err
		}

		rows, err := h.fetchWeeklySessionRows(teamID, member.UserID, weekStartStr, cycleEndStr)
		if err != nil {
			return nil, err
		}

		approvedSessionSeconds := int64(0)
		approvedVideoBonusSeconds := int64(0)
		approvedVideoSummaries := 0
		for _, row := range rows {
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
			if row.VideoID != nil && strings.TrimSpace(*row.VideoID) != "" {
				approvedVideoSummaries++
			}
		}

		deliverables, err := h.inferAcceptedDeliverables(teamID, member.UserID, weekStartStr, cycleEndStr)
		if err != nil {
			return nil, err
		}
		projectDeliverableAmount, err := h.acceptedProjectDeliverableAmount(teamID, member.UserID, weekStartStr)
		if err != nil {
			return nil, err
		}

		effectiveWorkMode := member.WorkMode
		if effectiveWorkMode == nil {
			effectiveWorkMode = mapTierToWorkMode(member.ServiceTier)
		}
		status, legacyTargetHours, minimumVideos, legacyEffectiveBasePayout, _, _, legacyCompensatedHours, legacyHoursRatio, legacyVideoRatio, legacySuggestedRatio, legacyPayoutRatio, legacyProbablePayout := calculateCompensationForMember(
			effectiveWorkMode,
			member.BasePayoutOverride,
			settings,
			rows,
		)
		if status == "eligible" {
			eligibleUsers++
		} else {
			excludedUsers++
		}

		isAssigned := member.ServiceTier != nil
		outputTarget := minimumVideos
		if member.ServiceTier != nil && *member.ServiceTier == models.TeamMemberServiceTierProject {
			outputTarget = 0
		}
		outputAchieved := approvedVideoSummaries
		outputRatio := 1.0
		if outputTarget > 0 {
			outputRatio = float64(outputAchieved) / float64(outputTarget)
			if outputRatio > 1 {
				outputRatio = 1
			}
			if outputRatio < 0 {
				outputRatio = 0
			}
		}

		monthlyRate := 0.0
		if member.MonthlyRate != nil && *member.MonthlyRate >= 0 {
			monthlyRate = *member.MonthlyRate
		} else {
			monthlyRate = tierMonthlyRate(settings, member.ServiceTier)
		}
		paySchedule := models.TeamMemberPayScheduleBiWeekly
		if member.PaySchedule != nil {
			paySchedule = *member.PaySchedule
		}
		fullTierAmount := biWeeklyAmount(monthlyRate, models.CompensationCycleAmountMode(settings.CycleAmountMode), cycleStart, cycleEndExclusive.AddDate(0, 0, -1))
		suggestedRatioValue := outputRatio
		if legacySuggestedRatio != nil {
			suggestedRatioValue = *legacySuggestedRatio
		}
		suggestedProratedAmount := fullTierAmount*suggestedRatioValue + projectDeliverableAmount
		managerDefaultAmount := fullTierAmount + projectDeliverableAmount
		probablePayout := suggestedProratedAmount
		if legacyProbablePayout != nil {
			probablePayout = *legacyProbablePayout
		}
		invoiceGenerationEligible := isInvoiceGenerationEligible(&paySchedule, cycle.CycleOrdinal)

		var cycleMember models.TeamCompensationCycleMember
		err = h.DB.Where("cycle_id = ? AND user_id = ?", cycle.ID, member.UserID).First(&cycleMember).Error
		if errors.Is(err, gorm.ErrRecordNotFound) {
			cycleMember = models.TeamCompensationCycleMember{
				TeamID:                       teamID,
				CycleID:                      cycle.ID,
				UserID:                       member.UserID,
				ServiceTier:                  "",
				PaySchedule:                  string(paySchedule),
				MonthlyRate:                  monthlyRate,
				TargetHours:                  derefFloat(legacyTargetHours),
				MinimumVideos:                minimumVideos,
				ApprovedSessionSeconds:       approvedSessionSeconds,
				ApprovedVideoBonusSeconds:    approvedVideoBonusSeconds,
				FullTierAmount:               fullTierAmount,
				OutputTarget:                 outputTarget,
				OutputAchieved:               outputAchieved,
				OutputRatio:                  outputRatio,
				HoursRatio:                   derefFloat(legacyHoursRatio),
				VideoRatio:                   derefFloat(legacyVideoRatio),
				SuggestedRatio:               suggestedRatioValue,
				SuggestedProratedAmount:      suggestedProratedAmount,
				ManagerDefaultAmount:         managerDefaultAmount,
				ApprovedVideoSummaries:       approvedVideoSummaries,
				InferredAcceptedDeliverables: deliverables,
				ProjectDeliverableAmount:     projectDeliverableAmount,
			}
			if member.ServiceTier != nil {
				cycleMember.ServiceTier = string(*member.ServiceTier)
			}
			if err := h.DB.Create(&cycleMember).Error; err != nil {
				return nil, err
			}
		} else if err != nil {
			return nil, err
		} else {
			updates := map[string]any{
				"service_tier":                   "",
				"pay_schedule":                   string(paySchedule),
				"monthly_rate":                   monthlyRate,
				"target_hours":                   derefFloat(legacyTargetHours),
				"minimum_videos":                 minimumVideos,
				"approved_session_seconds":       approvedSessionSeconds,
				"approved_video_bonus_seconds":   approvedVideoBonusSeconds,
				"full_tier_amount":               fullTierAmount,
				"output_target":                  outputTarget,
				"output_achieved":                outputAchieved,
				"output_ratio":                   outputRatio,
				"hours_ratio":                    derefFloat(legacyHoursRatio),
				"video_ratio":                    derefFloat(legacyVideoRatio),
				"suggested_ratio":                suggestedRatioValue,
				"suggested_prorated_amount":      suggestedProratedAmount,
				"manager_default_amount":         managerDefaultAmount,
				"approved_video_summaries":       approvedVideoSummaries,
				"inferred_accepted_deliverables": deliverables,
				"project_deliverable_amount":     projectDeliverableAmount,
			}
			if member.ServiceTier != nil {
				updates["service_tier"] = string(*member.ServiceTier)
			}
			if err := h.DB.Model(&models.TeamCompensationCycleMember{}).Where("id = ?", cycleMember.ID).Updates(updates).Error; err != nil {
				return nil, err
			}
			if member.ServiceTier != nil {
				cycleMember.ServiceTier = string(*member.ServiceTier)
			}
			cycleMember.MonthlyRate = monthlyRate
			cycleMember.PaySchedule = string(paySchedule)
			cycleMember.TargetHours = derefFloat(legacyTargetHours)
			cycleMember.MinimumVideos = minimumVideos
			cycleMember.ApprovedSessionSeconds = approvedSessionSeconds
			cycleMember.ApprovedVideoBonusSeconds = approvedVideoBonusSeconds
			cycleMember.FullTierAmount = fullTierAmount
			cycleMember.OutputTarget = outputTarget
			cycleMember.OutputAchieved = outputAchieved
			cycleMember.OutputRatio = outputRatio
			cycleMember.HoursRatio = derefFloat(legacyHoursRatio)
			cycleMember.VideoRatio = derefFloat(legacyVideoRatio)
			cycleMember.SuggestedRatio = suggestedRatioValue
			cycleMember.SuggestedProratedAmount = suggestedProratedAmount
			cycleMember.ManagerDefaultAmount = managerDefaultAmount
			cycleMember.ApprovedVideoSummaries = approvedVideoSummaries
			cycleMember.InferredAcceptedDeliverables = deliverables
			cycleMember.ProjectDeliverableAmount = projectDeliverableAmount
		}

		item := weeklyCompensationMember{
			UserID:                       member.UserID,
			Name:                         member.Name,
			Email:                        member.Email,
			Role:                         member.Role,
			BasePayoutOverride:           member.BasePayoutOverride,
			Status:                       status,
			ApprovedSessionSeconds:       approvedSessionSeconds,
			ApprovedVideoBonusSeconds:    approvedVideoBonusSeconds,
			CurrencyCode:                 settings.CurrencyCode,
			FullTierAmount:               fullTierAmount,
			SuggestedProratedAmount:      suggestedProratedAmount,
			ManagerDefaultAmount:         managerDefaultAmount,
			ManagerFinalAmount:           cycleMember.ManagerFinalAmount,
			DecisionReason:               cycleMember.DecisionReason,
			DecisionByID:                 cycleMember.DecisionByID,
			DecisionAt:                   cycleMember.DecisionAt,
			ApprovedVideoSummaries:       approvedVideoSummaries,
			InferredAcceptedDeliverables: deliverables,
			OutputTarget:                 outputTarget,
			OutputAchieved:               outputAchieved,
			OutputRatio:                  outputRatio,
			ProjectDeliverableAmount:     projectDeliverableAmount,
			MinimumVideos:                minimumVideos,
			VarianceAmount:               managerDefaultAmount - suggestedProratedAmount,
			InvoiceGenerationEligible:    invoiceGenerationEligible,
		}
		if effectiveWorkMode != nil {
			mode := string(*effectiveWorkMode)
			item.WorkMode = &mode
		}
		if member.ServiceTier != nil {
			t := string(*member.ServiceTier)
			item.ServiceTier = &t
		}
		item.MonthlyRate = member.MonthlyRate
		payScheduleText := string(paySchedule)
		item.PaySchedule = &payScheduleText

		approvedSessionHours := float64(approvedSessionSeconds) / 3600
		approvedVideoBonusHours := float64(approvedVideoBonusSeconds) / 3600
		item.ApprovedSessionHours = floatPtr(approvedSessionHours)
		item.ApprovedVideoBonusHours = floatPtr(approvedVideoBonusHours)
		compensatedHours := float64(approvedSessionSeconds+approvedVideoBonusSeconds) / 3600
		item.CompensatedHours = floatPtr(compensatedHours)
		if legacyCompensatedHours != nil {
			item.CompensatedHours = legacyCompensatedHours
		}
		item.ApprovedHours = item.CompensatedHours
		item.PayoutRatio = legacyPayoutRatio
		if item.PayoutRatio == nil {
			item.PayoutRatio = floatPtr(outputRatio)
		}
		item.HoursRatio = legacyHoursRatio
		item.VideoRatio = legacyVideoRatio
		item.SuggestedRatio = legacySuggestedRatio
		if item.HoursRatio == nil {
			item.HoursRatio = floatPtr(outputRatio)
		}
		if item.VideoRatio == nil {
			item.VideoRatio = floatPtr(outputRatio)
		}
		if item.SuggestedRatio == nil {
			item.SuggestedRatio = floatPtr(suggestedRatioValue)
		}
		item.EffectiveBasePayout = legacyEffectiveBasePayout
		if item.EffectiveBasePayout == nil {
			item.EffectiveBasePayout = floatPtr(monthlyRate)
		}
		item.TargetHours = legacyTargetHours
		item.ProbablePayout = &probablePayout

		if item.TargetHours != nil {
			totalTargetHours += *item.TargetHours
		}
		totalApprovedSessionHours += approvedSessionHours
		totalApprovedVideoBonusHours += approvedVideoBonusHours
		if item.CompensatedHours != nil {
			totalCompensatedHours += *item.CompensatedHours
		}
		if item.ApprovedHours != nil {
			totalApprovedHours += *item.ApprovedHours
		}
		if item.ProbablePayout != nil {
			totalProbablePayout += *item.ProbablePayout
		}

		if isAssigned {
			assignedUsers++
			totalFullTierAmount += fullTierAmount + projectDeliverableAmount
			totalSuggestedProratedAmount += suggestedProratedAmount
			totalManagerDefaultAmount += managerDefaultAmount
			totalVarianceAmount += managerDefaultAmount - suggestedProratedAmount
			if cycleMember.ManagerFinalAmount != nil {
				totalManagerFinalAmount += *cycleMember.ManagerFinalAmount
			} else {
				totalManagerFinalAmount += managerDefaultAmount
			}
		} else {
			unassignedUsers++
		}
		totalApprovedVideoSummaries += approvedVideoSummaries
		totalInferredAcceptedDeliverables += deliverables

		responseMembers = append(responseMembers, item)
	}

	return gin.H{
		"teamId":      teamID,
		"weekStart":   weekStartStr,
		"weekEnd":     cycleEndStr,
		"cycleStart":  weekStartStr,
		"cycleEnd":    cycleEndStr,
		"cycleId":     cycle.ID,
		"cycleStatus": cycle.Status,
		"settings":    settings,
		"members":     responseMembers,
		"summary": gin.H{
			"eligibleUsers":                     eligibleUsers,
			"excludedUsers":                     excludedUsers,
			"assignedUsers":                     assignedUsers,
			"unassignedUsers":                   unassignedUsers,
			"totalTargetHours":                  totalTargetHours,
			"totalApprovedSessionHours":         totalApprovedSessionHours,
			"totalApprovedVideoBonusHours":      totalApprovedVideoBonusHours,
			"totalCompensatedHours":             totalCompensatedHours,
			"totalApprovedHours":                totalApprovedHours,
			"totalProbablePayout":               totalProbablePayout,
			"totalFullTierAmount":               totalFullTierAmount,
			"totalSuggestedProratedAmount":      totalSuggestedProratedAmount,
			"totalManagerDefaultAmount":         totalManagerDefaultAmount,
			"totalManagerFinalAmount":           totalManagerFinalAmount,
			"totalVarianceAmount":               totalVarianceAmount,
			"totalApprovedVideoSummaries":       totalApprovedVideoSummaries,
			"totalInferredAcceptedDeliverables": totalInferredAcceptedDeliverables,
			"currencyCode":                      settings.CurrencyCode,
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
		PartTimeTargetHours       *float64 `json:"partTimeTargetHours"`
		FullTimeTargetHours       *float64 `json:"fullTimeTargetHours"`
		PartTimeMinApprovedVideos *int     `json:"partTimeMinApprovedVideos"`
		FullTimeMinApprovedVideos *int     `json:"fullTimeMinApprovedVideos"`
		PartTimeBasePayout        *float64 `json:"partTimeBasePayout"`
		FullTimeBasePayout        *float64 `json:"fullTimeBasePayout"`
		T1MonthlyRate             *float64 `json:"t1MonthlyRate"`
		T2MonthlyRate             *float64 `json:"t2MonthlyRate"`
		T3MonthlyRate             *float64 `json:"t3MonthlyRate"`
		T4MonthlyRate             *float64 `json:"t4MonthlyRate"`
		T5MonthlyRate             *float64 `json:"t5MonthlyRate"`
		T6MonthlyRate             *float64 `json:"t6MonthlyRate"`
		T7MonthlyRate             *float64 `json:"t7MonthlyRate"`
		T8MonthlyRate             *float64 `json:"t8MonthlyRate"`
		CurrencyCode              *string  `json:"currencyCode"`
		VideoBonusCapSeconds      *int64   `json:"videoBonusCapSeconds"`
		TeamTimezone              *string  `json:"teamTimezone"`
		CycleAnchorDate           *string  `json:"cycleAnchorDate"`
		CycleAmountMode           *string  `json:"cycleAmountMode"`
		ShowProbableAsTooltip     *bool    `json:"showProbableAsTooltip"`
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
	if req.PartTimeMinApprovedVideos != nil {
		if *req.PartTimeMinApprovedVideos <= 0 {
			respondError(c, http.StatusBadRequest, "partTimeMinApprovedVideos must be greater than 0")
			return
		}
		settings.PartTimeMinApprovedVideos = *req.PartTimeMinApprovedVideos
	}
	if req.FullTimeMinApprovedVideos != nil {
		if *req.FullTimeMinApprovedVideos <= 0 {
			respondError(c, http.StatusBadRequest, "fullTimeMinApprovedVideos must be greater than 0")
			return
		}
		settings.FullTimeMinApprovedVideos = *req.FullTimeMinApprovedVideos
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
	setTierRate := func(v *float64, target *float64, field string) bool {
		if v == nil {
			return true
		}
		if *v < 0 {
			respondError(c, http.StatusBadRequest, field+" must be >= 0")
			return false
		}
		*target = *v
		return true
	}
	if !setTierRate(req.T1MonthlyRate, &settings.T1MonthlyRate, "t1MonthlyRate") {
		return
	}
	if !setTierRate(req.T2MonthlyRate, &settings.T2MonthlyRate, "t2MonthlyRate") {
		return
	}
	if !setTierRate(req.T3MonthlyRate, &settings.T3MonthlyRate, "t3MonthlyRate") {
		return
	}
	if !setTierRate(req.T4MonthlyRate, &settings.T4MonthlyRate, "t4MonthlyRate") {
		return
	}
	if !setTierRate(req.T5MonthlyRate, &settings.T5MonthlyRate, "t5MonthlyRate") {
		return
	}
	if !setTierRate(req.T6MonthlyRate, &settings.T6MonthlyRate, "t6MonthlyRate") {
		return
	}
	if !setTierRate(req.T7MonthlyRate, &settings.T7MonthlyRate, "t7MonthlyRate") {
		return
	}
	if !setTierRate(req.T8MonthlyRate, &settings.T8MonthlyRate, "t8MonthlyRate") {
		return
	}
	if req.TeamTimezone != nil {
		tz := strings.TrimSpace(*req.TeamTimezone)
		if tz == "" {
			respondError(c, http.StatusBadRequest, "teamTimezone cannot be empty")
			return
		}
		if _, err := time.LoadLocation(tz); err != nil {
			respondError(c, http.StatusBadRequest, "invalid teamTimezone")
			return
		}
		settings.TeamTimezone = tz
	}
	if req.CycleAnchorDate != nil {
		anchor := strings.TrimSpace(*req.CycleAnchorDate)
		if _, err := time.Parse("2006-01-02", anchor); err != nil {
			respondError(c, http.StatusBadRequest, "cycleAnchorDate must be YYYY-MM-DD")
			return
		}
		settings.CycleAnchorDate = anchor
	}
	if req.CycleAmountMode != nil {
		mode := models.CompensationCycleAmountMode(strings.TrimSpace(*req.CycleAmountMode))
		if mode != models.CompensationCycleAmountModeMonthlyDiv2 && mode != models.CompensationCycleAmountModeDayProrata {
			respondError(c, http.StatusBadRequest, "cycleAmountMode must be monthly_div_2 or day_prorata")
			return
		}
		settings.CycleAmountMode = string(mode)
	}
	if req.ShowProbableAsTooltip != nil {
		settings.ShowProbableAsTooltip = *req.ShowProbableAsTooltip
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

	var req struct {
		BasePayoutOverride *float64 `json:"basePayoutOverride"`
		ServiceTier        *string  `json:"serviceTier"`
		MonthlyRate        *float64 `json:"monthlyRate"`
		PaySchedule        *string  `json:"paySchedule"`
		RescopeReason      *string  `json:"rescopeReason"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		respondError(c, http.StatusBadRequest, "invalid request")
		return
	}
	if req.BasePayoutOverride != nil && *req.BasePayoutOverride < 0 {
		respondError(c, http.StatusBadRequest, "basePayoutOverride must be >= 0")
		return
	}
	if req.MonthlyRate != nil && *req.MonthlyRate < 0 {
		respondError(c, http.StatusBadRequest, "monthlyRate must be >= 0")
		return
	}
	var normalizedPaySchedule *models.TeamMemberPaySchedule
	if req.PaySchedule != nil {
		if strings.TrimSpace(*req.PaySchedule) == "" {
			normalizedPaySchedule = nil
		} else {
			s, ok := normalizePaySchedule(*req.PaySchedule)
			if !ok {
				respondError(c, http.StatusBadRequest, "invalid paySchedule")
				return
			}
			normalizedPaySchedule = s
		}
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

	var normalizedTier *models.TeamMemberServiceTier
	if req.ServiceTier != nil {
		if strings.TrimSpace(*req.ServiceTier) == "" {
			normalizedTier = nil
		} else {
			tier, ok := normalizeServiceTier(*req.ServiceTier)
			if !ok {
				respondError(c, http.StatusBadRequest, "invalid serviceTier")
				return
			}
			normalizedTier = tier
		}
	} else {
		normalizedTier = member.ServiceTier
	}

	oldTier := ""
	if member.ServiceTier != nil {
		oldTier = string(*member.ServiceTier)
	}

	updates := map[string]any{}
	if req.BasePayoutOverride != nil {
		updates["base_payout_override"] = req.BasePayoutOverride
		member.BasePayoutOverride = req.BasePayoutOverride
	}
	if req.MonthlyRate != nil {
		updates["monthly_rate"] = req.MonthlyRate
		member.MonthlyRate = req.MonthlyRate
	}
	if req.ServiceTier != nil {
		updates["service_tier"] = normalizedTier
		member.ServiceTier = normalizedTier
	}
	if req.PaySchedule != nil {
		updates["pay_schedule"] = normalizedPaySchedule
		member.PaySchedule = normalizedPaySchedule
	}
	if len(updates) == 0 {
		respondError(c, http.StatusBadRequest, "at least one field is required")
		return
	}

	if err := h.DB.Model(&models.TeamMember{}).
		Where("team_id = ? AND user_id = ?", teamID, userID).
		Updates(updates).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "could not update member compensation")
		return
	}

	newTier := ""
	if normalizedTier != nil {
		newTier = string(*normalizedTier)
	}
	if req.ServiceTier != nil && oldTier != newTier {
		actorID := currentUserID(c)
		reason := req.RescopeReason
		if reason != nil {
			trimmed := strings.TrimSpace(*reason)
			reason = &trimmed
		}
		fromTier := oldTier
		toTier := newTier
		var fromTierPtr *string
		var toTierPtr *string
		if fromTier != "" {
			fromTierPtr = &fromTier
		}
		if toTier != "" {
			toTierPtr = &toTier
		}
		_ = h.DB.Create(&models.TeamTierRescopeLog{
			TeamID:       teamID,
			UserID:       userID,
			FromTier:     fromTierPtr,
			ToTier:       toTierPtr,
			Action:       "applied",
			Reason:       reason,
			ProposedByID: actorID,
		}).Error
		h.createCompNotification(userID, models.NotificationTypeCompTierUpdated, "Engagement tier updated", "Your service tier was updated by management.", "/activity/feed", actorID)
	}

	c.JSON(http.StatusOK, member)
}

func formatPayoutCurrencyAmount(code string, amount float64) string {
	return fmt.Sprintf("%s %.2f", code, amount)
}
