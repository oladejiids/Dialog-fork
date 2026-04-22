package handlers

import (
	"bytes"
	"encoding/csv"
	"fmt"
	"math"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/handlers/pdfstyle"
	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/gin-gonic/gin"
	"gorm.io/gorm/clause"
)

const defaultWeeklyReportHistoryPageSize int = 52

type weeklyTaskRow struct {
	SessionID   string
	TaskID      uint
	ProjectSlug string
	TaskNumber  int64
	TaskTitle   string
	State       string
	Progress    int
}

type weeklyInternalMeetingRow struct {
	CallID               string
	MeetingCode          *string
	Title                string
	ProjectSlug          string
	TotalDurationSeconds int64
}

type weeklyReportTaskItem struct {
	TaskID      uint   `json:"taskId,omitempty"`
	ProjectSlug string `json:"projectSlug,omitempty"`
	TaskNumber  int64  `json:"taskNumber,omitempty"`
	TaskTitle   string `json:"taskTitle,omitempty"`
	State       string `json:"state,omitempty"`
	Progress    int    `json:"progress"`
	Completed   bool   `json:"completed"`
}

type weeklyReportSessionItem struct {
	SessionID             string     `json:"sessionId"`
	LocalDate             string     `json:"localDate"`
	SessionNumber         int        `json:"sessionNumber"`
	StartTime             time.Time  `json:"startTime"`
	EndTime               *time.Time `json:"endTime,omitempty"`
	DurationSeconds       int64      `json:"durationSeconds"`
	ApprovedCappedSeconds int64      `json:"approvedCappedSeconds"`
	ReviewStatus          string     `json:"reviewStatus"`
	HardBlock             bool       `json:"hardBlock"`
	VideoID               *string    `json:"videoId,omitempty"`
	VideoProjectSlug      *string    `json:"videoProjectSlug,omitempty"`
	VideoDurationSeconds  *float64   `json:"videoDurationSeconds,omitempty"`
	VideoBonusSeconds     int64      `json:"videoBonusSeconds"`
	MeetingLink           *string    `json:"meetingLink,omitempty"`
}

type weeklyReportInternalMeetingItem struct {
	CallID          string     `json:"callId"`
	MeetingCode     *string    `json:"meetingCode,omitempty"`
	Title           string     `json:"title"`
	ProjectSlug     string     `json:"projectSlug"`
	StartedAt       *time.Time `json:"startedAt,omitempty"`
	DurationSeconds int64      `json:"durationSeconds"`
}

type weeklyReportMeetingStats struct {
	InternalCount           int                               `json:"internalCount"`
	InternalDurationSeconds int64                             `json:"internalDurationSeconds"`
	InternalItems           []weeklyReportInternalMeetingItem `json:"internalItems"`
	ExternalCount           int                               `json:"externalCount"`
	ExternalMeetingLinks    []string                          `json:"externalMeetingLinks"`
	TotalCount              int                               `json:"totalCount"`
}

type weeklyReportMember struct {
	UserID                     string                    `json:"userId"`
	Name                       string                    `json:"name"`
	Email                      string                    `json:"email"`
	Role                       string                    `json:"role"`
	WorkMode                   *string                   `json:"workMode,omitempty"`
	BasePayoutOverride         *float64                  `json:"basePayoutOverride,omitempty"`
	Status                     string                    `json:"status"`
	TargetHours                *float64                  `json:"targetHours,omitempty"`
	EffectiveBasePayout        *float64                  `json:"effectiveBasePayout,omitempty"`
	CurrencyCode               string                    `json:"currencyCode"`
	ApprovedSessionSeconds     int64                     `json:"approvedSessionSeconds"`
	ApprovedVideoBonusSeconds  int64                     `json:"approvedVideoBonusSeconds"`
	CompensatedSeconds         int64                     `json:"compensatedSeconds"`
	ApprovedSessionHours       float64                   `json:"approvedSessionHours"`
	ApprovedVideoBonusHours    float64                   `json:"approvedVideoBonusHours"`
	CompensatedHours           float64                   `json:"compensatedHours"`
	CompensatedMinutes         float64                   `json:"compensatedMinutes"`
	PayoutRatio                *float64                  `json:"payoutRatio,omitempty"`
	ProbablePayout             *float64                  `json:"probablePayout,omitempty"`
	TotalSessionSeconds        int64                     `json:"totalSessionSeconds"`
	TotalSessionHours          float64                   `json:"totalSessionHours"`
	SessionsTotal              int                       `json:"sessionsTotal"`
	SessionsApproved           int                       `json:"sessionsApproved"`
	SessionsNotApproved        int                       `json:"sessionsNotApproved"`
	SessionsPending            int                       `json:"sessionsPending"`
	SessionsChangesRequested   int                       `json:"sessionsChangesRequested"`
	SessionsDiscussionRequired int                       `json:"sessionsDiscussionRequired"`
	ProjectsInvolved           []string                  `json:"projectsInvolved"`
	TasksWorkedOn              []weeklyReportTaskItem    `json:"tasksWorkedOn"`
	TasksCompleted             []weeklyReportTaskItem    `json:"tasksCompleted"`
	Meetings                   weeklyReportMeetingStats  `json:"meetings"`
	SessionDetails             []weeklyReportSessionItem `json:"sessionDetails"`
}

type weeklyReportResponse struct {
	TeamID       string               `json:"teamId"`
	WeekStart    string               `json:"weekStart"`
	WeekEnd      string               `json:"weekEnd"`
	Timezone     string               `json:"timezone"`
	CurrencyCode string               `json:"currencyCode"`
	GeneratedAt  time.Time            `json:"generatedAt"`
	Members      []weeklyReportMember `json:"members"`
	Summary      gin.H                `json:"summary"`
}

func (h *Handler) ensureWeeklyReportRun(teamID, weekStart string) error {
	run := models.TeamWeeklyReportRun{
		TeamID:    teamID,
		WeekStart: weekStart,
	}
	return h.DB.Clauses(clause.OnConflict{
		Columns: []clause.Column{
			{Name: "team_id"},
			{Name: "week_start"},
		},
		DoNothing: true,
	}).Create(&run).Error
}

func (h *Handler) fetchWeeklyTaskRows(teamID, userID, weekStartStr, weekEndStr string) ([]weeklyTaskRow, error) {
	rows := make([]weeklyTaskRow, 0)
	err := h.DB.Table("session_tasks").
		Select(`
			session_tasks.session_id AS session_id,
			session_tasks.task_id AS task_id,
			session_tasks.project_slug AS project_slug,
			session_tasks.task_number AS task_number,
			session_tasks.task_title AS task_title,
			session_tasks.state AS state,
			session_tasks.progress AS progress
		`).
		Joins("JOIN sessions ON sessions.id = session_tasks.session_id").
		Where("sessions.team_id = ? AND sessions.user_id = ? AND sessions.status = ? AND sessions.local_date >= ? AND sessions.local_date <= ?",
			teamID,
			userID,
			string(models.SessionStatusEnded),
			weekStartStr,
			weekEndStr,
		).
		Scan(&rows).Error
	return rows, err
}

func (h *Handler) fetchWeeklyInternalMeetings(teamID, userID string, weekStart, weekEndExclusive time.Time) ([]weeklyInternalMeetingRow, error) {
	rows := make([]weeklyInternalMeetingRow, 0)
	err := h.DB.Table("call_participation_summaries").
		Select(`
			call_participation_summaries.call_id AS call_id,
			calls.meeting_code AS meeting_code,
			calls.title AS title,
			calls.project_slug AS project_slug,
			call_participation_summaries.total_duration_seconds AS total_duration_seconds
		`).
		Joins("JOIN calls ON calls.id = call_participation_summaries.call_id").
		Where("calls.team_id = ? AND call_participation_summaries.user_id = ? AND COALESCE(calls.started_at, calls.created_at) >= ? AND COALESCE(calls.started_at, calls.created_at) < ?",
			teamID,
			userID,
			weekStart,
			weekEndExclusive,
		).
		Scan(&rows).Error
	return rows, err
}

func isNonApprovedStatus(status string) bool {
	switch status {
	case string(models.SessionReviewStatusPending), string(models.SessionReviewStatusChangesRequested), string(models.SessionReviewStatusDiscussionRequired):
		return true
	default:
		return false
	}
}

func taskCompleted(state string, progress int) bool {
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

func (h *Handler) buildWeeklyReport(teamID, weekStartStr string) (*weeklyReportResponse, error) {
	weekStart, weekEndExclusive, weekEndStr, err := parseWeekWindow(weekStartStr)
	if err != nil {
		return nil, err
	}
	if err := h.ensureWeeklyReportRun(teamID, weekStartStr); err != nil {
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

	reportMembers := make([]weeklyReportMember, 0, len(members))
	eligibleUsers := 0
	excludedUsers := 0
	totalCompensatedHours := 0.0
	totalProbablePayout := 0.0
	totalApprovedSessions := 0
	totalNotApprovedSessions := 0
	totalInternalMeetingSeconds := int64(0)
	totalExternalMeetings := 0

	for _, member := range members {
		sessionRows, err := h.fetchWeeklySessionRows(teamID, member.UserID, weekStartStr, weekEndStr)
		if err != nil {
			return nil, err
		}
		taskRows, err := h.fetchWeeklyTaskRows(teamID, member.UserID, weekStartStr, weekEndStr)
		if err != nil {
			return nil, err
		}
		internalMeetings, err := h.fetchWeeklyInternalMeetings(teamID, member.UserID, weekStart, weekEndExclusive)
		if err != nil {
			return nil, err
		}

		status, targetHours, _, effectiveBasePayout, approvedSessionSeconds, approvedVideoBonusSeconds, compensatedHoursPtr, _, _, _, payoutRatio, probablePayout :=
			calculateCompensationForMember(member.WorkMode, member.BasePayoutOverride, settings, sessionRows)

		projectsSet := make(map[string]struct{})
		taskMap := make(map[string]weeklyReportTaskItem)
		for _, row := range taskRows {
			if strings.TrimSpace(row.ProjectSlug) != "" {
				projectsSet[row.ProjectSlug] = struct{}{}
			}
			key := fmt.Sprintf("%d:%s:%d:%s", row.TaskID, row.ProjectSlug, row.TaskNumber, strings.TrimSpace(row.TaskTitle))
			item, ok := taskMap[key]
			if !ok {
				item = weeklyReportTaskItem{
					TaskID:      row.TaskID,
					ProjectSlug: row.ProjectSlug,
					TaskNumber:  row.TaskNumber,
					TaskTitle:   row.TaskTitle,
					State:       row.State,
					Progress:    row.Progress,
					Completed:   taskCompleted(row.State, row.Progress),
				}
			} else {
				if row.Progress > item.Progress {
					item.Progress = row.Progress
				}
				if taskCompleted(row.State, row.Progress) {
					item.Completed = true
					item.State = row.State
				}
			}
			taskMap[key] = item
		}

		tasksWorkedOn := make([]weeklyReportTaskItem, 0, len(taskMap))
		tasksCompleted := make([]weeklyReportTaskItem, 0)
		for _, item := range taskMap {
			tasksWorkedOn = append(tasksWorkedOn, item)
			if item.Completed {
				tasksCompleted = append(tasksCompleted, item)
			}
		}
		sort.SliceStable(tasksWorkedOn, func(i, j int) bool {
			if tasksWorkedOn[i].ProjectSlug == tasksWorkedOn[j].ProjectSlug {
				return tasksWorkedOn[i].TaskNumber < tasksWorkedOn[j].TaskNumber
			}
			return tasksWorkedOn[i].ProjectSlug < tasksWorkedOn[j].ProjectSlug
		})
		sort.SliceStable(tasksCompleted, func(i, j int) bool {
			if tasksCompleted[i].ProjectSlug == tasksCompleted[j].ProjectSlug {
				return tasksCompleted[i].TaskNumber < tasksCompleted[j].TaskNumber
			}
			return tasksCompleted[i].ProjectSlug < tasksCompleted[j].ProjectSlug
		})

		projectsInvolved := make([]string, 0, len(projectsSet))
		for projectSlug := range projectsSet {
			projectsInvolved = append(projectsInvolved, projectSlug)
		}
		sort.Strings(projectsInvolved)

		externalMeetingSet := make(map[string]struct{})
		totalSessionSeconds := int64(0)
		sessionsTotal := len(sessionRows)
		sessionsApproved := 0
		sessionsNotApproved := 0
		sessionsPending := 0
		sessionsChangesRequested := 0
		sessionsDiscussionRequired := 0
		sessionDetails := make([]weeklyReportSessionItem, 0, len(sessionRows))

		for _, row := range sessionRows {
			totalSessionSeconds += row.TotalDurationSec
			reviewStatus := strings.TrimSpace(row.ReviewStatus)
			if _, ok := normalizeSessionReviewStatus(reviewStatus); !ok {
				reviewStatus = string(models.SessionReviewStatusPending)
			}

			approvedCappedSeconds := int64(0)
			videoBonusSeconds := int64(0)
			if reviewStatus == string(models.SessionReviewStatusApproved) {
				sessionsApproved++
				approvedCappedSeconds = minInt64(row.TotalDurationSec, approvedSessionMaxSeconds)
				if row.VideoDurationSec != nil {
					videoBonusSeconds = int64(math.Round(*row.VideoDurationSec))
					if videoBonusSeconds < 0 {
						videoBonusSeconds = 0
					}
					if settings.VideoBonusCapSeconds >= 0 && videoBonusSeconds > settings.VideoBonusCapSeconds {
						videoBonusSeconds = settings.VideoBonusCapSeconds
					}
				}
			} else if isNonApprovedStatus(reviewStatus) {
				sessionsNotApproved++
				switch reviewStatus {
				case string(models.SessionReviewStatusPending):
					sessionsPending++
				case string(models.SessionReviewStatusChangesRequested):
					sessionsChangesRequested++
				case string(models.SessionReviewStatusDiscussionRequired):
					sessionsDiscussionRequired++
				}
			}

			if row.MeetingLink != nil {
				link := strings.TrimSpace(*row.MeetingLink)
				if link != "" {
					externalMeetingSet[link] = struct{}{}
				}
			}

			sessionDetails = append(sessionDetails, weeklyReportSessionItem{
				SessionID:             row.SessionID,
				LocalDate:             row.LocalDate,
				SessionNumber:         row.SessionNumber,
				StartTime:             row.StartTime,
				EndTime:               row.EndTime,
				DurationSeconds:       row.TotalDurationSec,
				ApprovedCappedSeconds: approvedCappedSeconds,
				ReviewStatus:          reviewStatus,
				HardBlock:             row.HardBlock,
				VideoID:               row.VideoID,
				VideoProjectSlug:      row.VideoProjectSlug,
				VideoDurationSeconds:  row.VideoDurationSec,
				VideoBonusSeconds:     videoBonusSeconds,
				MeetingLink:           row.MeetingLink,
			})
		}

		internalMeetingMap := make(map[string]weeklyReportInternalMeetingItem)
		internalMeetingDurationSeconds := int64(0)
		for _, meeting := range internalMeetings {
			callID := strings.TrimSpace(meeting.CallID)
			if callID == "" {
				continue
			}
			item, exists := internalMeetingMap[callID]
			if !exists {
				item = weeklyReportInternalMeetingItem{
					CallID:      callID,
					MeetingCode: meeting.MeetingCode,
					Title:       meeting.Title,
					ProjectSlug: meeting.ProjectSlug,
				}
			}
			item.DurationSeconds += meeting.TotalDurationSeconds
			internalMeetingMap[callID] = item
			internalMeetingDurationSeconds += meeting.TotalDurationSeconds
		}
		internalMeetingItems := make([]weeklyReportInternalMeetingItem, 0, len(internalMeetingMap))
		for _, item := range internalMeetingMap {
			internalMeetingItems = append(internalMeetingItems, item)
		}
		sort.SliceStable(internalMeetingItems, func(i, j int) bool {
			if internalMeetingItems[i].ProjectSlug == internalMeetingItems[j].ProjectSlug {
				return strings.TrimSpace(internalMeetingItems[i].CallID) < strings.TrimSpace(internalMeetingItems[j].CallID)
			}
			return strings.TrimSpace(internalMeetingItems[i].ProjectSlug) < strings.TrimSpace(internalMeetingItems[j].ProjectSlug)
		})

		externalMeetingLinks := make([]string, 0, len(externalMeetingSet))
		for link := range externalMeetingSet {
			externalMeetingLinks = append(externalMeetingLinks, link)
		}
		sort.Strings(externalMeetingLinks)

		compensatedSeconds := approvedSessionSeconds + approvedVideoBonusSeconds
		compensatedHours := 0.0
		if compensatedHoursPtr != nil {
			compensatedHours = *compensatedHoursPtr
		}

		memberPayload := weeklyReportMember{
			UserID:                     member.UserID,
			Name:                       member.Name,
			Email:                      member.Email,
			Role:                       member.Role,
			WorkMode:                   nil,
			BasePayoutOverride:         member.BasePayoutOverride,
			Status:                     status,
			TargetHours:                targetHours,
			EffectiveBasePayout:        effectiveBasePayout,
			CurrencyCode:               settings.CurrencyCode,
			ApprovedSessionSeconds:     approvedSessionSeconds,
			ApprovedVideoBonusSeconds:  approvedVideoBonusSeconds,
			CompensatedSeconds:         compensatedSeconds,
			ApprovedSessionHours:       float64(approvedSessionSeconds) / 3600,
			ApprovedVideoBonusHours:    float64(approvedVideoBonusSeconds) / 3600,
			CompensatedHours:           compensatedHours,
			CompensatedMinutes:         float64(compensatedSeconds) / 60,
			PayoutRatio:                payoutRatio,
			ProbablePayout:             probablePayout,
			TotalSessionSeconds:        totalSessionSeconds,
			TotalSessionHours:          float64(totalSessionSeconds) / 3600,
			SessionsTotal:              sessionsTotal,
			SessionsApproved:           sessionsApproved,
			SessionsNotApproved:        sessionsNotApproved,
			SessionsPending:            sessionsPending,
			SessionsChangesRequested:   sessionsChangesRequested,
			SessionsDiscussionRequired: sessionsDiscussionRequired,
			ProjectsInvolved:           projectsInvolved,
			TasksWorkedOn:              tasksWorkedOn,
			TasksCompleted:             tasksCompleted,
			Meetings: weeklyReportMeetingStats{
				InternalCount:           len(internalMeetingItems),
				InternalDurationSeconds: internalMeetingDurationSeconds,
				InternalItems:           internalMeetingItems,
				ExternalCount:           len(externalMeetingLinks),
				ExternalMeetingLinks:    externalMeetingLinks,
				TotalCount:              len(internalMeetingItems) + len(externalMeetingLinks),
			},
			SessionDetails: sessionDetails,
		}
		if member.WorkMode != nil {
			mode := string(*member.WorkMode)
			memberPayload.WorkMode = &mode
		}

		if status == "eligible" {
			eligibleUsers++
			totalCompensatedHours += compensatedHours
			if probablePayout != nil {
				totalProbablePayout += *probablePayout
			}
		} else {
			excludedUsers++
		}
		totalApprovedSessions += sessionsApproved
		totalNotApprovedSessions += sessionsNotApproved
		totalInternalMeetingSeconds += internalMeetingDurationSeconds
		totalExternalMeetings += len(externalMeetingLinks)

		reportMembers = append(reportMembers, memberPayload)
	}

	return &weeklyReportResponse{
		TeamID:       teamID,
		WeekStart:    weekStartStr,
		WeekEnd:      weekEndStr,
		Timezone:     "Europe/Paris",
		CurrencyCode: settings.CurrencyCode,
		GeneratedAt:  time.Now(),
		Members:      reportMembers,
		Summary: gin.H{
			"eligibleUsers":            eligibleUsers,
			"excludedUsers":            excludedUsers,
			"memberCount":              len(reportMembers),
			"totalCompensatedHours":    totalCompensatedHours,
			"totalProbablePayout":      totalProbablePayout,
			"currencyCode":             settings.CurrencyCode,
			"totalApprovedSessions":    totalApprovedSessions,
			"totalNotApprovedSessions": totalNotApprovedSessions,
			"internalMeetingSeconds":   totalInternalMeetingSeconds,
			"externalMeetings":         totalExternalMeetings,
		},
	}, nil
}

// GetWeeklyReport returns detailed weekly team report.
// GET /teams/:teamId/reports/weekly?weekStart=YYYY-MM-DD
func (h *Handler) GetWeeklyReport(c *gin.Context) {
	teamID := c.Param("teamId")
	selectedTeamID := c.GetString("team.id")
	if selectedTeamID != "" && selectedTeamID != teamID {
		respondError(c, http.StatusForbidden, "forbidden")
		return
	}
	if !h.requireTeamOwnerOrAdmin(c, teamID) {
		return
	}

	weekStartStr := strings.TrimSpace(c.Query("weekStart"))
	if weekStartStr == "" {
		respondError(c, http.StatusBadRequest, "weekStart is required")
		return
	}
	report, err := h.buildWeeklyReport(teamID, weekStartStr)
	if err != nil {
		respondError(c, http.StatusBadRequest, "invalid weekStart format")
		return
	}
	c.JSON(http.StatusOK, report)
}

// GetWeeklyReportHistory returns generated weekly report history entries.
// GET /teams/:teamId/reports/weekly/history
func (h *Handler) GetWeeklyReportHistory(c *gin.Context) {
	teamID := c.Param("teamId")
	selectedTeamID := c.GetString("team.id")
	if selectedTeamID != "" && selectedTeamID != teamID {
		respondError(c, http.StatusForbidden, "forbidden")
		return
	}
	if !h.requireTeamOwnerOrAdmin(c, teamID) {
		return
	}

	limit := defaultWeeklyReportHistoryPageSize
	if raw := strings.TrimSpace(c.Query("limit")); raw != "" {
		parsed, err := strconv.Atoi(raw)
		if err != nil || parsed <= 0 {
			respondError(c, http.StatusBadRequest, "invalid limit")
			return
		}
		if parsed > 260 {
			parsed = 260
		}
		limit = parsed
	}

	var total int64
	if err := h.DB.Model(&models.TeamWeeklyReportRun{}).Where("team_id = ?", teamID).Count(&total).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}
	var runs []models.TeamWeeklyReportRun
	if err := h.DB.Where("team_id = ?", teamID).Order("week_start DESC").Limit(limit).Find(&runs).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"teamId": teamID,
		"items":  runs,
		"total":  total,
		"limit":  limit,
	})
}

func renderWeeklyReportCSV(report *weeklyReportResponse) ([]byte, error) {
	buf := &bytes.Buffer{}
	writer := csv.NewWriter(buf)
	defer writer.Flush()

	header := []string{
		"weekStart",
		"weekEnd",
		"userId",
		"name",
		"email",
		"role",
		"workMode",
		"status",
		"targetHours",
		"approvedSessionHours",
		"approvedVideoBonusHours",
		"compensatedHours",
		"payoutRatio",
		"probablePayout",
		"currencyCode",
		"sessionsTotal",
		"sessionsApproved",
		"sessionsNotApproved",
		"projectsInvolved",
		"tasksWorkedCount",
		"tasksCompletedCount",
		"internalMeetings",
		"internalMeetingSeconds",
		"internalMeetingItems",
		"externalMeetings",
		"externalMeetingLinks",
		"tasksWorked",
		"tasksCompleted",
		"sessionDetails",
	}
	if err := writer.Write(header); err != nil {
		return nil, err
	}

	for _, member := range report.Members {
		workMode := ""
		if member.WorkMode != nil {
			workMode = *member.WorkMode
		}
		target := ""
		if member.TargetHours != nil {
			target = fmt.Sprintf("%.2f", *member.TargetHours)
		}
		payoutRatio := ""
		if member.PayoutRatio != nil {
			payoutRatio = fmt.Sprintf("%.4f", *member.PayoutRatio)
		}
		probablePayout := ""
		if member.ProbablePayout != nil {
			probablePayout = fmt.Sprintf("%.2f", *member.ProbablePayout)
		}
		tasksWorked := make([]string, 0, len(member.TasksWorkedOn))
		for _, task := range member.TasksWorkedOn {
			label := fmt.Sprintf("%s#%d %s (%d%%,%s)",
				strings.TrimSpace(task.ProjectSlug),
				task.TaskNumber,
				strings.TrimSpace(task.TaskTitle),
				task.Progress,
				strings.TrimSpace(task.State),
			)
			tasksWorked = append(tasksWorked, strings.TrimSpace(label))
		}
		tasksCompleted := make([]string, 0, len(member.TasksCompleted))
		for _, task := range member.TasksCompleted {
			label := fmt.Sprintf("%s#%d %s",
				strings.TrimSpace(task.ProjectSlug),
				task.TaskNumber,
				strings.TrimSpace(task.TaskTitle),
			)
			tasksCompleted = append(tasksCompleted, strings.TrimSpace(label))
		}
		sessionDetails := make([]string, 0, len(member.SessionDetails))
		for _, session := range member.SessionDetails {
			label := fmt.Sprintf("%s S%d status=%s dur=%ds approved=%ds videoBonus=%ds",
				session.LocalDate,
				session.SessionNumber,
				session.ReviewStatus,
				session.DurationSeconds,
				session.ApprovedCappedSeconds,
				session.VideoBonusSeconds,
			)
			if session.MeetingLink != nil && strings.TrimSpace(*session.MeetingLink) != "" {
				label = fmt.Sprintf("%s meeting=%s", label, strings.TrimSpace(*session.MeetingLink))
			}
			if session.VideoID != nil && session.VideoProjectSlug != nil && strings.TrimSpace(*session.VideoProjectSlug) != "" {
				label = fmt.Sprintf("%s video=%s/%s", label, strings.TrimSpace(*session.VideoProjectSlug), strings.TrimSpace(*session.VideoID))
			}
			sessionDetails = append(sessionDetails, strings.TrimSpace(label))
		}
		internalMeetingItems := make([]string, 0, len(member.Meetings.InternalItems))
		for _, meeting := range member.Meetings.InternalItems {
			meetingCode := ""
			if meeting.MeetingCode != nil {
				meetingCode = strings.TrimSpace(*meeting.MeetingCode)
			}
			label := fmt.Sprintf("%s|%s|%s|%ds",
				meetingCode,
				strings.TrimSpace(meeting.ProjectSlug),
				strings.TrimSpace(meeting.Title),
				meeting.DurationSeconds,
			)
			internalMeetingItems = append(internalMeetingItems, strings.TrimSpace(label))
		}

		row := []string{
			report.WeekStart,
			report.WeekEnd,
			member.UserID,
			member.Name,
			member.Email,
			member.Role,
			workMode,
			member.Status,
			target,
			fmt.Sprintf("%.2f", member.ApprovedSessionHours),
			fmt.Sprintf("%.2f", member.ApprovedVideoBonusHours),
			fmt.Sprintf("%.2f", member.CompensatedHours),
			payoutRatio,
			probablePayout,
			member.CurrencyCode,
			strconv.Itoa(member.SessionsTotal),
			strconv.Itoa(member.SessionsApproved),
			strconv.Itoa(member.SessionsNotApproved),
			strings.Join(member.ProjectsInvolved, "|"),
			strconv.Itoa(len(member.TasksWorkedOn)),
			strconv.Itoa(len(member.TasksCompleted)),
			strconv.Itoa(member.Meetings.InternalCount),
			strconv.FormatInt(member.Meetings.InternalDurationSeconds, 10),
			strings.Join(internalMeetingItems, " || "),
			strconv.Itoa(member.Meetings.ExternalCount),
			strings.Join(member.Meetings.ExternalMeetingLinks, "|"),
			strings.Join(tasksWorked, " || "),
			strings.Join(tasksCompleted, " || "),
			strings.Join(sessionDetails, " || "),
		}
		if err := writer.Write(row); err != nil {
			return nil, err
		}
	}
	writer.Flush()
	return buf.Bytes(), writer.Error()
}

func weeklyReportText(report *weeklyReportResponse) string {
	var b strings.Builder
	fmt.Fprintf(&b, "Weekly Team Report\n")
	fmt.Fprintf(&b, "Team: %s\n", report.TeamID)
	fmt.Fprintf(&b, "Week: %s to %s\n", report.WeekStart, report.WeekEnd)
	fmt.Fprintf(&b, "Timezone: %s\n", report.Timezone)
	fmt.Fprintf(&b, "Currency: %s\n", report.CurrencyCode)
	fmt.Fprintf(&b, "Generated: %s\n\n", report.GeneratedAt.Format(time.RFC3339))

	for _, member := range report.Members {
		fmt.Fprintf(&b, "%s (%s)\n", member.Name, member.Email)
		fmt.Fprintf(&b, "Role: %s\n", member.Role)
		if member.WorkMode != nil {
			fmt.Fprintf(&b, "Work Mode: %s\n", *member.WorkMode)
		} else {
			fmt.Fprintf(&b, "Work Mode: unset\n")
		}
		fmt.Fprintf(&b, "Status: %s\n", member.Status)
		fmt.Fprintf(&b, "Sessions: total=%d approved=%d notApproved=%d\n", member.SessionsTotal, member.SessionsApproved, member.SessionsNotApproved)
		fmt.Fprintf(&b, "Approved Session Hours: %.2f\n", member.ApprovedSessionHours)
		fmt.Fprintf(&b, "Approved Video Bonus Hours: %.2f\n", member.ApprovedVideoBonusHours)
		fmt.Fprintf(&b, "Compensated Hours: %.2f\n", member.CompensatedHours)
		if member.ProbablePayout != nil {
			fmt.Fprintf(&b, "Probable Payout: %s %.2f\n", member.CurrencyCode, *member.ProbablePayout)
		}
		fmt.Fprintf(&b, "Projects: %s\n", strings.Join(member.ProjectsInvolved, ", "))
		fmt.Fprintf(&b, "Tasks Worked: %d | Tasks Completed: %d\n", len(member.TasksWorkedOn), len(member.TasksCompleted))
		if len(member.TasksWorkedOn) > 0 {
			fmt.Fprintf(&b, "Task Details:\n")
			for _, task := range member.TasksWorkedOn {
				fmt.Fprintf(
					&b,
					"- %s #%d %s | state=%s progress=%d%% completed=%t\n",
					task.ProjectSlug,
					task.TaskNumber,
					task.TaskTitle,
					task.State,
					task.Progress,
					task.Completed,
				)
			}
		}
		fmt.Fprintf(&b, "Meetings: internal=%d (%ds) external=%d\n", member.Meetings.InternalCount, member.Meetings.InternalDurationSeconds, member.Meetings.ExternalCount)
		if len(member.Meetings.InternalItems) > 0 {
			fmt.Fprintf(&b, "Internal Meetings:\n")
			for _, meeting := range member.Meetings.InternalItems {
				code := ""
				if meeting.MeetingCode != nil {
					code = strings.TrimSpace(*meeting.MeetingCode)
				}
				started := ""
				if meeting.StartedAt != nil {
					started = meeting.StartedAt.Format(time.RFC3339)
				}
				fmt.Fprintf(&b, "- code=%s title=%s project=%s started=%s duration=%ds\n", code, meeting.Title, meeting.ProjectSlug, started, meeting.DurationSeconds)
			}
		}
		if len(member.Meetings.ExternalMeetingLinks) > 0 {
			fmt.Fprintf(&b, "External Meeting Links:\n")
			for _, link := range member.Meetings.ExternalMeetingLinks {
				fmt.Fprintf(&b, "- %s\n", link)
			}
		}
		if len(member.SessionDetails) > 0 {
			fmt.Fprintf(&b, "Session Details:\n")
			for _, session := range member.SessionDetails {
				fmt.Fprintf(
					&b,
					"- %s session=%d status=%s duration=%ds approvedCapped=%ds videoBonus=%ds\n",
					session.LocalDate,
					session.SessionNumber,
					session.ReviewStatus,
					session.DurationSeconds,
					session.ApprovedCappedSeconds,
					session.VideoBonusSeconds,
				)
				if session.MeetingLink != nil && strings.TrimSpace(*session.MeetingLink) != "" {
					fmt.Fprintf(&b, "  meeting=%s\n", strings.TrimSpace(*session.MeetingLink))
				}
				if session.VideoID != nil && session.VideoProjectSlug != nil {
					fmt.Fprintf(&b, "  video=%s/%s\n", strings.TrimSpace(*session.VideoProjectSlug), strings.TrimSpace(*session.VideoID))
				}
			}
		}
		fmt.Fprintf(&b, "\n")
	}
	return b.String()
}

// renderWeeklyReportPDF produces a branded weekly team report. teamName is
// shown on the cover and in the running header; logoBytes/logoContentType are
// optional — pass nil to render without a logo.
func renderWeeklyReportPDF(report *weeklyReportResponse, teamName string, logoBytes []byte, logoContentType string) ([]byte, error) {
	brand := strings.TrimSpace(teamName)
	if brand == "" {
		brand = report.TeamID
	}
	doc := pdfstyle.New("Weekly Team Report", brand)
	doc.SetLogo(logoBytes, logoContentType)

	doc.AddPage()
	doc.Cover(
		"Weekly Team Report",
		brand,
		[]pdfstyle.KV{
			{Label: "Week", Value: fmt.Sprintf("%s → %s", report.WeekStart, report.WeekEnd)},
			{Label: "Timezone", Value: report.Timezone},
			{Label: "Generated", Value: pdfstyle.FormatDateTime(report.GeneratedAt)},
		},
	)

	// Summary KPI grid
	internalSeconds := asInt64(report.Summary["internalMeetingSeconds"])
	probablePayout := asFloat(report.Summary["totalProbablePayout"])
	doc.SectionTitle("Summary")
	doc.KeyValueGrid([]pdfstyle.KV{
		{Label: "Members", Value: fmt.Sprintf("%v", report.Summary["memberCount"])},
		{Label: "Eligible", Value: fmt.Sprintf("%v", report.Summary["eligibleUsers"])},
		{Label: "Excluded", Value: fmt.Sprintf("%v", report.Summary["excludedUsers"])},
		{Label: "Compensated hours", Value: pdfstyle.FormatHours(asFloat(report.Summary["totalCompensatedHours"]))},
		{Label: "Probable payout", Value: pdfstyle.FormatCurrency(report.CurrencyCode, probablePayout)},
		{Label: "Approved sessions", Value: fmt.Sprintf("%v", report.Summary["totalApprovedSessions"])},
		{Label: "Not approved", Value: fmt.Sprintf("%v", report.Summary["totalNotApprovedSessions"])},
		{Label: "Internal meetings", Value: pdfstyle.FormatDuration(internalSeconds)},
		{Label: "External meetings", Value: fmt.Sprintf("%v", report.Summary["externalMeetings"])},
	}, 3)

	for _, member := range report.Members {
		doc.AddPage()

		// Member heading
		workMode := "—"
		if member.WorkMode != nil && strings.TrimSpace(*member.WorkMode) != "" {
			workMode = *member.WorkMode
		}
		doc.Cover(
			member.Name,
			member.Email,
			[]pdfstyle.KV{
				{Label: "Role", Value: member.Role},
				{Label: "Work mode", Value: workMode},
				{Label: "Status", Value: member.Status},
				{Label: "Sessions", Value: fmt.Sprintf("%d total · %d approved · %d not approved", member.SessionsTotal, member.SessionsApproved, member.SessionsNotApproved)},
				{Label: "Session hours", Value: pdfstyle.FormatHours(member.ApprovedSessionHours)},
				{Label: "Video bonus", Value: pdfstyle.FormatHours(member.ApprovedVideoBonusHours)},
				{Label: "Compensated", Value: pdfstyle.FormatHours(member.CompensatedHours)},
				{Label: "Probable payout", Value: probablePayoutLabel(member.CurrencyCode, member.ProbablePayout)},
			},
		)

		// Internal meetings
		doc.SectionTitle("Internal meetings")
		meetingRows := make([][]string, 0, len(member.Meetings.InternalItems))
		var totalMeetingSecs int64
		for _, item := range member.Meetings.InternalItems {
			code := ""
			if item.MeetingCode != nil {
				code = *item.MeetingCode
			}
			started := "—"
			if item.StartedAt != nil {
				started = pdfstyle.FormatDateTime(*item.StartedAt)
			}
			totalMeetingSecs += item.DurationSeconds
			meetingRows = append(meetingRows, []string{
				code, item.ProjectSlug, item.Title, started, pdfstyle.FormatDuration(item.DurationSeconds),
			})
		}
		if len(meetingRows) == 0 {
			meetingRows = append(meetingRows, []string{"—", "—", "No internal meetings", "—", "0s"})
		}
		doc.Table(pdfstyle.TableConfig{
			Columns: []pdfstyle.Column{
				{Header: "Code", Width: 24, MaxChars: 14},
				{Header: "Project", Width: 28, MaxChars: 18},
				{Header: "Title", Width: 64, MaxChars: 42},
				{Header: "Started", Width: 32, MaxChars: 20},
				{Header: "Duration", Width: 26, Align: pdfstyle.AlignRight},
			},
			Rows: meetingRows,
			Footer: []string{
				"", "", fmt.Sprintf("%d meetings", len(member.Meetings.InternalItems)), "Total",
				pdfstyle.FormatDuration(totalMeetingSecs),
			},
		})

		// Tasks
		doc.SectionTitle("Tasks worked on")
		taskRows := make([][]string, 0, len(member.TasksWorkedOn))
		for _, task := range member.TasksWorkedOn {
			done := "No"
			if task.Completed {
				done = "Yes"
			}
			taskRows = append(taskRows, []string{
				task.ProjectSlug, fmt.Sprintf("#%d", task.TaskNumber), task.TaskTitle, task.State,
				fmt.Sprintf("%d%%", task.Progress), done,
			})
		}
		if len(taskRows) == 0 {
			taskRows = append(taskRows, []string{"—", "—", "No tasks worked", "—", "—", "—"})
		}
		doc.Table(pdfstyle.TableConfig{
			Columns: []pdfstyle.Column{
				{Header: "Project", Width: 28, MaxChars: 18},
				{Header: "Task", Width: 18, Align: pdfstyle.AlignRight},
				{Header: "Title", Width: 78, MaxChars: 52},
				{Header: "State", Width: 24, MaxChars: 14},
				{Header: "Progress", Width: 18, Align: pdfstyle.AlignRight},
				{Header: "Done", Width: 14, Align: pdfstyle.AlignCenter},
			},
			Rows: taskRows,
		})

		// Sessions
		doc.SectionTitle("Session details")
		sessionRows := make([][]string, 0, len(member.SessionDetails))
		var trackedTotal, approvedTotal, videoBonusTotal int64
		for _, session := range member.SessionDetails {
			video := "—"
			if session.VideoID != nil && session.VideoProjectSlug != nil {
				video = *session.VideoProjectSlug + "/" + *session.VideoID
			}
			trackedTotal += session.DurationSeconds
			approvedTotal += session.ApprovedCappedSeconds
			videoBonusTotal += session.VideoBonusSeconds
			sessionRows = append(sessionRows, []string{
				session.LocalDate,
				fmt.Sprintf("%d", session.SessionNumber),
				session.ReviewStatus,
				pdfstyle.FormatDuration(session.DurationSeconds),
				pdfstyle.FormatDuration(session.ApprovedCappedSeconds),
				pdfstyle.FormatDuration(session.VideoBonusSeconds),
				video,
			})
		}
		if len(sessionRows) == 0 {
			sessionRows = append(sessionRows, []string{"—", "—", "No sessions", "—", "—", "—", "—"})
		}
		doc.Table(pdfstyle.TableConfig{
			Columns: []pdfstyle.Column{
				{Header: "Date", Width: 22},
				{Header: "#", Width: 10, Align: pdfstyle.AlignRight},
				{Header: "Status", Width: 32, MaxChars: 18},
				{Header: "Tracked", Width: 22, Align: pdfstyle.AlignRight},
				{Header: "Approved", Width: 22, Align: pdfstyle.AlignRight},
				{Header: "Video bonus", Width: 24, Align: pdfstyle.AlignRight},
				{Header: "Video", Width: 48, MaxChars: 30},
			},
			Rows: sessionRows,
			Footer: []string{
				"", "", fmt.Sprintf("%d sessions", len(member.SessionDetails)),
				pdfstyle.FormatDuration(trackedTotal),
				pdfstyle.FormatDuration(approvedTotal),
				pdfstyle.FormatDuration(videoBonusTotal),
				"",
			},
		})
	}

	return doc.Bytes()
}

func probablePayoutLabel(currency string, amount *float64) string {
	if amount == nil {
		return "—"
	}
	return pdfstyle.FormatCurrency(currency, *amount)
}

// asFloat coerces gin.H values that may arrive as int / int64 / float64.
func asFloat(v any) float64 {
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

// asInt64 coerces gin.H values that may arrive as int / int64 / float64.
func asInt64(v any) int64 {
	switch x := v.(type) {
	case int64:
		return x
	case int:
		return int64(x)
	case int32:
		return int64(x)
	case float64:
		return int64(x)
	case float32:
		return int64(x)
	default:
		return 0
	}
}

// ExportWeeklyReport exports weekly report in PDF or CSV.
// GET /teams/:teamId/reports/weekly/export?weekStart=YYYY-MM-DD&format=pdf|csv
func (h *Handler) ExportWeeklyReport(c *gin.Context) {
	teamID := c.Param("teamId")
	selectedTeamID := c.GetString("team.id")
	if selectedTeamID != "" && selectedTeamID != teamID {
		respondError(c, http.StatusForbidden, "forbidden")
		return
	}
	if !h.requireTeamOwnerOrAdmin(c, teamID) {
		return
	}

	weekStartStr := strings.TrimSpace(c.Query("weekStart"))
	if weekStartStr == "" {
		respondError(c, http.StatusBadRequest, "weekStart is required")
		return
	}
	format := strings.ToLower(strings.TrimSpace(c.DefaultQuery("format", "pdf")))
	if format != "pdf" && format != "csv" {
		respondError(c, http.StatusBadRequest, "format must be pdf or csv")
		return
	}

	report, err := h.buildWeeklyReport(teamID, weekStartStr)
	if err != nil {
		respondError(c, http.StatusBadRequest, "invalid weekStart format")
		return
	}

	if format == "csv" {
		content, err := renderWeeklyReportCSV(report)
		if err != nil {
			respondError(c, http.StatusInternalServerError, "failed to render csv")
			return
		}
		filename := fmt.Sprintf("weekly_report_%s_%s.csv", teamID, weekStartStr)
		c.Header("Content-Type", "text/csv")
		c.Header("Content-Disposition", fmt.Sprintf("attachment; filename=%s", filename))
		c.Data(http.StatusOK, "text/csv", content)
		return
	}

	teamName, logoBytes, logoCT := h.loadTeamBrand(c, teamID)
	content, err := renderWeeklyReportPDF(report, teamName, logoBytes, logoCT)
	if err != nil {
		respondError(c, http.StatusInternalServerError, "failed to render pdf")
		return
	}
	filename := fmt.Sprintf("weekly_report_%s_%s.pdf", teamID, weekStartStr)
	c.Header("Content-Type", "application/pdf")
	c.Header("Content-Disposition", fmt.Sprintf("attachment; filename=%s", filename))
	c.Data(http.StatusOK, "application/pdf", content)
}
