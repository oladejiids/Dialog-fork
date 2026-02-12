package handlers

import (
	"fmt"
	"net/http"
	"sort"
	"strconv"
	"time"

	"log/slog"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

// ---------- Response types ----------

type presenceMember struct {
	ID             string  `json:"id"`
	Name           string  `json:"name"`
	AvatarUrl      string  `json:"avatarUrl"`
	Location       string  `json:"location"`
	IsOnline       bool    `json:"isOnline"`
	Latitude       float64 `json:"latitude"`
	Longitude      float64 `json:"longitude"`
	SessionName    string  `json:"sessionName"`
	TotalWorkedSec int64   `json:"totalWorkedSec"`
	Sessions       int     `json:"sessions"`
}

type homeMeetingParticipant struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	AvatarUrl string `json:"avatarUrl"`
	Location  string `json:"location"`
}

type homeMeeting struct {
	ID           string                   `json:"id"`
	Title        string                   `json:"title"`
	ScheduledAt  string                   `json:"scheduledAt"`
	EndTime      string                   `json:"endTime,omitempty"`
	Timezone     string                   `json:"timezone,omitempty"`
	Participants []homeMeetingParticipant  `json:"participants"`
	IsActive     bool                     `json:"isActive"`
	MeetingCode  string                   `json:"meetingCode"`
}

type homeReflection struct {
	ID       string `json:"id"`
	UserID   string `json:"userId"`
	UserName string `json:"userName"`
	AvatarUrl string `json:"avatarUrl"`
	Date     string `json:"date"`
}

type homeReflectionDay struct {
	Date        string           `json:"date"`
	Reflections []homeReflection `json:"reflections"`
}

type homeActivity struct {
	ID            string    `json:"id"`
	UserID        string    `json:"userId"`
	UserName      string    `json:"userName"`
	UserAvatarUrl string    `json:"userAvatarUrl"`
	Action        string    `json:"action"`
	Detail        string    `json:"detail"`
	CreatedAt     time.Time `json:"createdAt"`
}

// ---------- Handlers ----------

// GetHomePresence returns team members who GM'd today with location/session data.
func (h *Handler) GetHomePresence(c *gin.Context) {
	teamID := c.GetString("team.id")

	// Step 1: Get all team member user IDs
	var memberIDs []string
	if err := h.DB.Model(&models.TeamMember{}).
		Where("team_id = ?", teamID).
		Pluck("user_id", &memberIDs).Error; err != nil {
		slog.Error("home presence: failed to get team members", "error", err)
		respondError(c, http.StatusInternalServerError, "failed to get team members")
		return
	}

	if len(memberIDs) == 0 {
		c.JSON(http.StatusOK, []presenceMember{})
		return
	}

	// Step 2: Find team members with an open day (end_of_day_at IS NULL).
	// This is timezone-agnostic — the client sets local_date, so we don't
	// compare against server time. An open day means the user GM'd and
	// hasn't ended their day yet.
	var dayStats []models.DayStats
	if err := h.DB.Where("user_id IN ? AND end_of_day_at IS NULL", memberIDs).
		Order("good_morning_at DESC").
		Find(&dayStats).Error; err != nil {
		slog.Error("home presence: failed to get day stats", "error", err)
		respondError(c, http.StatusInternalServerError, "failed to get day stats")
		return
	}

	// Build map: userID -> DayStats (keep latest per user)
	dayStatsMap := make(map[string]models.DayStats, len(dayStats))
	for _, ds := range dayStats {
		if _, exists := dayStatsMap[ds.UserID]; !exists {
			dayStatsMap[ds.UserID] = ds
		}
	}

	// Step 2b: Also find any team members with active/paused sessions right
	// now, even if their DayStats wasn't captured above (edge case safety).
	var activeSessions []models.Session
	if err := h.DB.Where("user_id IN ? AND team_id = ? AND status IN ?",
		memberIDs, teamID, []string{"active", "paused"}).
		Order("start_time DESC").
		Find(&activeSessions).Error; err != nil {
		slog.Warn("home presence: failed to get active sessions", "error", err)
	}
	for _, s := range activeSessions {
		if _, exists := dayStatsMap[s.UserID]; !exists {
			// Synthesise a minimal DayStats so the user appears in the list
			dayStatsMap[s.UserID] = models.DayStats{
				UserID:    s.UserID,
				LocalDate: s.LocalDate,
			}
		}
	}

	if len(dayStatsMap) == 0 {
		c.JSON(http.StatusOK, []presenceMember{})
		return
	}

	var gmUserIDs []string
	for uid := range dayStatsMap {
		gmUserIDs = append(gmUserIDs, uid)
	}

	// Step 3: Get latest session per user (use the local_date from their
	// DayStats so the query matches exactly what the client sent).
	// Collect all relevant local dates.
	localDates := make(map[string]bool)
	for _, ds := range dayStatsMap {
		localDates[ds.LocalDate] = true
	}
	var dateList []string
	for d := range localDates {
		dateList = append(dateList, d)
	}

	var sessions []models.Session
	if err := h.DB.Where("user_id IN ? AND team_id = ? AND local_date IN ?", gmUserIDs, teamID, dateList).
		Order("start_time DESC").
		Find(&sessions).Error; err != nil {
		slog.Error("home presence: failed to get sessions", "error", err)
		respondError(c, http.StatusInternalServerError, "failed to get sessions")
		return
	}

	// Keep only the latest session per user
	latestSession := make(map[string]models.Session, len(gmUserIDs))
	for _, s := range sessions {
		uid := s.UserID
		if _, exists := latestSession[uid]; !exists {
			latestSession[uid] = s
		}
	}

	// Step 4: Get first SessionTask for each latest session (for sessionName)
	var sessionIDs []uuid.UUID
	for _, s := range latestSession {
		sessionIDs = append(sessionIDs, s.ID)
	}

	sessionTaskMap := make(map[uuid.UUID]string) // sessionID -> taskTitle
	if len(sessionIDs) > 0 {
		var tasks []models.SessionTask
		if err := h.DB.Where("session_id IN ?", sessionIDs).
			Order("created_at ASC").
			Find(&tasks).Error; err == nil {
			for _, t := range tasks {
				if _, exists := sessionTaskMap[t.SessionID]; !exists {
					sessionTaskMap[t.SessionID] = t.TaskTitle
				}
			}
		}
	}

	// Step 5: Load user info
	var users []models.User
	if err := h.DB.Where("id IN ?", gmUserIDs).Find(&users).Error; err != nil {
		slog.Error("home presence: failed to get users", "error", err)
		respondError(c, http.StatusInternalServerError, "failed to get users")
		return
	}

	userMap := make(map[string]models.User, len(users))
	for _, u := range users {
		userMap[u.ID] = u
	}

	// Step 6: Build response
	result := make([]presenceMember, 0, len(gmUserIDs))
	for _, uid := range gmUserIDs {
		user, ok := userMap[uid]
		if !ok {
			continue
		}
		ds := dayStatsMap[uid]

		member := presenceMember{
			ID:             uid,
			Name:           user.Name,
			TotalWorkedSec: ds.TotalWorkedSec,
			Sessions:       ds.TotalSessions,
		}

		if user.AvatarURL != nil {
			member.AvatarUrl = *user.AvatarURL
		}

		if sess, ok := latestSession[uid]; ok {
			member.Location = sess.LocationName
			member.Latitude = sess.LocationLat
			member.Longitude = sess.LocationLng
			member.IsOnline = sess.Status == models.SessionStatusActive || sess.Status == models.SessionStatusPaused
			member.SessionName = sessionTaskMap[sess.ID]
		}

		result = append(result, member)
	}

	c.JSON(http.StatusOK, result)
}

// GetHomePulse returns org pulse stats for today.
func (h *Handler) GetHomePulse(c *gin.Context) {
	teamID := c.GetString("team.id")
	projectSlug := c.Query("project")

	now := time.Now()
	todayStart := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, now.Location())
	tomorrowStart := todayStart.AddDate(0, 0, 1)

	// Tasks created today
	var tasksCreated int64
	q := h.DB.Model(&models.Task{}).
		Where("team_id = ? AND created_at >= ? AND created_at < ?", teamID, todayStart, tomorrowStart)
	if projectSlug != "" && projectSlug != "all" {
		q = q.Where("project_slug = ?", projectSlug)
	}
	q.Count(&tasksCreated)

	// Tasks completed today (state = 'Done')
	var tasksCompleted int64
	q2 := h.DB.Model(&models.Task{}).
		Where("team_id = ? AND state = ? AND updated_at >= ? AND updated_at < ?", teamID, "Done", todayStart, tomorrowStart)
	if projectSlug != "" && projectSlug != "all" {
		q2 = q2.Where("project_slug = ?", projectSlug)
	}
	q2.Count(&tasksCompleted)

	// Active meetings
	var activeMeetings int64
	q3 := h.DB.Model(&models.Call{}).
		Joins("JOIN projects ON calls.project_slug = projects.slug").
		Where("projects.team_id = ? AND calls.status = ?", teamID, "active")
	if projectSlug != "" && projectSlug != "all" {
		q3 = q3.Where("calls.project_slug = ?", projectSlug)
	}
	q3.Count(&activeMeetings)

	c.JSON(http.StatusOK, gin.H{
		"tasksCreated":   tasksCreated,
		"tasksCompleted": tasksCompleted,
		"activeMeetings": activeMeetings,
	})
}

// GetHomeReflections returns reflection calendar data grouped by date.
func (h *Handler) GetHomeReflections(c *gin.Context) {
	teamID := c.GetString("team.id")

	days := 28
	if d := c.Query("days"); d != "" {
		if n, err := strconv.Atoi(d); err == nil && n > 0 && n <= 90 {
			days = n
		}
	}

	cutoff := time.Now().AddDate(0, 0, -days).Format("2006-01-02")

	type reflectionRow struct {
		SessionID string  `gorm:"column:session_id"`
		UserID    string  `gorm:"column:user_id"`
		UserName  string  `gorm:"column:user_name"`
		AvatarUrl *string `gorm:"column:avatar_url"`
		LocalDate string  `gorm:"column:local_date"`
	}

	var rows []reflectionRow
	if err := h.DB.Table("session_reflections").
		Select("session_reflections.session_id, sessions.user_id, users.name as user_name, users.avatar_url, sessions.local_date").
		Joins("JOIN sessions ON sessions.id = session_reflections.session_id").
		Joins("JOIN users ON users.id = sessions.user_id").
		Where("sessions.team_id = ? AND sessions.local_date >= ?", teamID, cutoff).
		Order("sessions.local_date ASC, session_reflections.created_at ASC").
		Find(&rows).Error; err != nil {
		slog.Error("home reflections: query failed", "error", err)
		respondError(c, http.StatusInternalServerError, "failed to get reflections")
		return
	}

	// Group by date
	dayMap := make(map[string][]homeReflection)
	var orderedDates []string
	for _, r := range rows {
		if _, exists := dayMap[r.LocalDate]; !exists {
			orderedDates = append(orderedDates, r.LocalDate)
		}
		avatarUrl := ""
		if r.AvatarUrl != nil {
			avatarUrl = *r.AvatarUrl
		}
		dayMap[r.LocalDate] = append(dayMap[r.LocalDate], homeReflection{
			ID:        r.SessionID,
			UserID:    r.UserID,
			UserName:  r.UserName,
			AvatarUrl: avatarUrl,
			Date:      r.LocalDate,
		})
	}

	result := make([]homeReflectionDay, 0, len(orderedDates))
	for _, date := range orderedDates {
		result = append(result, homeReflectionDay{
			Date:        date,
			Reflections: dayMap[date],
		})
	}

	c.JSON(http.StatusOK, result)
}

// GetHomeMeetings returns active + upcoming meetings with enriched participant data.
func (h *Handler) GetHomeMeetings(c *gin.Context) {
	teamID := c.GetString("team.id")
	now := time.Now()
	weekLater := now.AddDate(0, 0, 7)
	// Use 2-day window for session location lookup to avoid timezone mismatches
	yesterday := now.AddDate(0, 0, -1).Format("2006-01-02")
	today := now.Format("2006-01-02")

	// 1. Active calls
	var activeCalls []models.Call
	if err := h.DB.
		Joins("JOIN projects ON calls.project_slug = projects.slug").
		Where("projects.team_id = ? AND calls.status = ?", teamID, "active").
		Order("calls.started_at DESC").
		Find(&activeCalls).Error; err != nil {
		slog.Error("home meetings: failed to get active calls", "error", err)
		respondError(c, http.StatusInternalServerError, "failed to get meetings")
		return
	}

	// 2. Scheduled calls (next 7 days)
	var scheduledCalls []models.Call
	if err := h.DB.
		Joins("JOIN projects ON calls.project_slug = projects.slug").
		Where("projects.team_id = ? AND calls.status = ? AND calls.scheduled_start_time BETWEEN ? AND ?",
			teamID, "scheduled", now, weekLater).
		Order("calls.scheduled_start_time ASC").
		Find(&scheduledCalls).Error; err != nil {
		slog.Error("home meetings: failed to get scheduled calls", "error", err)
		respondError(c, http.StatusInternalServerError, "failed to get meetings")
		return
	}

	// Collect all call IDs to batch-load participants
	allCalls := append(activeCalls, scheduledCalls...)
	var activeCallIDs []uuid.UUID
	for _, call := range activeCalls {
		activeCallIDs = append(activeCallIDs, call.ID)
	}

	// 3. Get current participants for active calls (left_at IS NULL)
	callParticipantsMap := make(map[uuid.UUID][]models.CallParticipant)
	if len(activeCallIDs) > 0 {
		var participants []models.CallParticipant
		if err := h.DB.Where("call_id IN ? AND left_at IS NULL", activeCallIDs).
			Find(&participants).Error; err == nil {
			for _, p := range participants {
				callParticipantsMap[p.CallID] = append(callParticipantsMap[p.CallID], p)
			}
		}
	}

	// 4. Collect all user IDs for enrichment
	userIDSet := make(map[string]bool)
	for _, participants := range callParticipantsMap {
		for _, p := range participants {
			if p.UserID != nil {
				userIDSet[p.UserID.String()] = true
			}
		}
	}
	for _, call := range scheduledCalls {
		for _, uid := range call.InvitedUserIDs {
			userIDSet[uid] = true
		}
	}

	var allUserIDs []string
	for uid := range userIDSet {
		allUserIDs = append(allUserIDs, uid)
	}

	// 5. Load user info + latest session location for all involved users
	userMap := make(map[string]models.User)
	userLocationMap := make(map[string]string)
	if len(allUserIDs) > 0 {
		var users []models.User
		if err := h.DB.Where("id IN ?", allUserIDs).Find(&users).Error; err == nil {
			for _, u := range users {
				userMap[u.ID] = u
			}
		}

		// Get latest session location per user (2-day window for timezone safety)
		var sessions []models.Session
		if err := h.DB.Where("user_id IN ? AND team_id = ? AND local_date IN ?", allUserIDs, teamID, []string{yesterday, today}).
			Order("start_time DESC").
			Find(&sessions).Error; err == nil {
			for _, s := range sessions {
				if _, exists := userLocationMap[s.UserID]; !exists && s.LocationName != "" {
					userLocationMap[s.UserID] = s.LocationName
				}
			}
		}
	}

	// Helper to build participant list from user IDs
	buildParticipants := func(userIDs []string) []homeMeetingParticipant {
		result := make([]homeMeetingParticipant, 0, len(userIDs))
		for _, uid := range userIDs {
			user, ok := userMap[uid]
			if !ok {
				continue
			}
			p := homeMeetingParticipant{
				ID:       uid,
				Name:     user.Name,
				Location: userLocationMap[uid],
			}
			if user.AvatarURL != nil {
				p.AvatarUrl = *user.AvatarURL
			}
			result = append(result, p)
		}
		return result
	}

	// 6. Build response
	results := make([]homeMeeting, 0, len(allCalls))
	for _, call := range allCalls {
		m := homeMeeting{
			ID:          call.ID.String(),
			Title:       call.Title,
			MeetingCode: call.MeetingCode,
			Timezone:    call.Timezone,
			IsActive:    call.Status == "active",
		}

		if call.ScheduledStartTime != nil {
			m.ScheduledAt = call.ScheduledStartTime.Format(time.RFC3339)
		} else if call.StartedAt != nil {
			m.ScheduledAt = call.StartedAt.Format(time.RFC3339)
		}
		if call.ScheduledEndTime != nil {
			m.EndTime = call.ScheduledEndTime.Format(time.RFC3339)
		}

		if call.Status == "active" {
			// Use current participants from LiveKit/DB
			var pUserIDs []string
			for _, p := range callParticipantsMap[call.ID] {
				if p.UserID != nil {
					pUserIDs = append(pUserIDs, p.UserID.String())
				}
			}
			m.Participants = buildParticipants(pUserIDs)
		} else {
			// Use invited user IDs for scheduled calls
			m.Participants = buildParticipants(call.InvitedUserIDs)
		}

		if m.Participants == nil {
			m.Participants = []homeMeetingParticipant{}
		}

		results = append(results, m)
	}

	c.JSON(http.StatusOK, results)
}

// GetHomeActivities returns an aggregated activity feed from task activity, call activity, and sessions.
func (h *Handler) GetHomeActivities(c *gin.Context) {
	teamID := c.GetString("team.id")
	limit := parseLimit(c, 30, 100)
	cutoff := time.Now().Add(-48 * time.Hour)

	var items []homeActivity

	// Query 1: TaskActivity
	type taskActivityRow struct {
		ID         uint   `gorm:"column:id"`
		UserID     string `gorm:"column:user_id"`
		UserName   string `gorm:"column:user_name"`
		UserAvatar string `gorm:"column:user_avatar"`
		Type       string `gorm:"column:type"`
		NewValue   string `gorm:"column:new_value"`
		TaskTitle  string `gorm:"column:task_title"`
		CreatedAt  time.Time `gorm:"column:created_at"`
	}

	var taskRows []taskActivityRow
	if err := h.DB.Table("task_activities").
		Select("task_activities.id, task_activities.user_id, task_activities.user_name, task_activities.user_avatar, task_activities.type, task_activities.new_value, tasks.title as task_title, task_activities.created_at").
		Joins("JOIN tasks ON task_activities.task_id = tasks.id").
		Where("tasks.team_id = ? AND task_activities.created_at > ?", teamID, cutoff).
		Where("task_activities.type IN ?", []string{"task_created", "state_changed", "comment_added", "assignee_added"}).
		Order("task_activities.created_at DESC").
		Limit(limit).
		Find(&taskRows).Error; err != nil {
		slog.Warn("home activities: task activity query failed", "error", err)
	}

	for _, r := range taskRows {
		var action string
		switch models.TaskActivityType(r.Type) {
		case models.TaskActivityTypeCreated:
			action = "created task"
		case models.TaskActivityTypeStateChanged:
			action = fmt.Sprintf("updated task to %s", r.NewValue)
		case models.TaskActivityTypeCommentAdded:
			action = "commented on"
		case models.TaskActivityTypeAssigneeAdded:
			action = fmt.Sprintf("assigned %s to", r.NewValue)
		default:
			action = "updated"
		}
		items = append(items, homeActivity{
			ID:            fmt.Sprintf("ta-%d", r.ID),
			UserID:        r.UserID,
			UserName:      r.UserName,
			UserAvatarUrl: r.UserAvatar,
			Action:        action,
			Detail:        r.TaskTitle,
			CreatedAt:     r.CreatedAt,
		})
	}

	// Query 2: CallActivity (join/leave only)
	type callActivityRow struct {
		ID           string    `gorm:"column:id"`
		UserID       string    `gorm:"column:user_id"`
		UserName     string    `gorm:"column:user_name"`
		AvatarUrl    *string   `gorm:"column:avatar_url"`
		ActivityType string    `gorm:"column:activity_type"`
		CallTitle    string    `gorm:"column:call_title"`
		Timestamp    time.Time `gorm:"column:timestamp"`
	}

	var callRows []callActivityRow
	if err := h.DB.Table("call_activities").
		Select("call_activities.id, call_activities.user_id, call_activities.activity_type, call_activities.timestamp, calls.title as call_title, users.name as user_name, users.avatar_url").
		Joins("JOIN calls ON call_activities.call_id = calls.id").
		Joins("JOIN projects ON calls.project_slug = projects.slug").
		Joins("JOIN users ON call_activities.user_id = users.id").
		Where("projects.team_id = ? AND call_activities.activity_type IN ? AND call_activities.timestamp > ?",
			teamID, []string{"join", "leave"}, cutoff).
		Order("call_activities.timestamp DESC").
		Limit(limit).
		Find(&callRows).Error; err != nil {
		slog.Warn("home activities: call activity query failed", "error", err)
	}

	for _, r := range callRows {
		action := "joined meeting"
		if r.ActivityType == "leave" {
			action = "left meeting"
		}
		avatarUrl := ""
		if r.AvatarUrl != nil {
			avatarUrl = *r.AvatarUrl
		}
		items = append(items, homeActivity{
			ID:            r.ID,
			UserID:        r.UserID,
			UserName:      r.UserName,
			UserAvatarUrl: avatarUrl,
			Action:        action,
			Detail:        r.CallTitle,
			CreatedAt:     r.Timestamp,
		})
	}

	// Query 3: Session events (started/ended)
	var sessions []models.Session
	if err := h.DB.Where("team_id = ? AND start_time > ?", teamID, cutoff).
		Order("start_time DESC").
		Limit(limit).
		Find(&sessions).Error; err != nil {
		slog.Warn("home activities: session query failed", "error", err)
	}

	// Batch load user info for session events
	if len(sessions) > 0 {
		var sessionUserIDs []string
		for _, s := range sessions {
			sessionUserIDs = append(sessionUserIDs, s.UserID)
		}
		var users []models.User
		userMap := make(map[string]models.User)
		if err := h.DB.Where("id IN ?", sessionUserIDs).Find(&users).Error; err == nil {
			for _, u := range users {
				userMap[u.ID] = u
			}
		}

		for _, s := range sessions {
			user := userMap[s.UserID]
			avatarUrl := ""
			if user.AvatarURL != nil {
				avatarUrl = *user.AvatarURL
			}

			// Session start event
			items = append(items, homeActivity{
				ID:            fmt.Sprintf("ss-%s", s.ID.String()),
				UserID:        s.UserID,
				UserName:      user.Name,
				UserAvatarUrl: avatarUrl,
				Action:        "started a work session",
				Detail:        s.LocationName,
				CreatedAt:     s.StartTime,
			})

			// Session end event (if ended)
			if s.EndTime != nil {
				items = append(items, homeActivity{
					ID:            fmt.Sprintf("se-%s", s.ID.String()),
					UserID:        s.UserID,
					UserName:      user.Name,
					UserAvatarUrl: avatarUrl,
					Action:        "ended a work session",
					Detail:        s.LocationName,
					CreatedAt:     *s.EndTime,
				})
			}
		}
	}

	// Sort all items by CreatedAt DESC
	sort.Slice(items, func(i, j int) bool {
		return items[i].CreatedAt.After(items[j].CreatedAt)
	})

	// Trim to limit
	if len(items) > limit {
		items = items[:limit]
	}

	if items == nil {
		items = []homeActivity{}
	}

	c.JSON(http.StatusOK, items)
}
