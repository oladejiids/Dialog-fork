package handlers

import (
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/config"
	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

const approvedSessionMaxSeconds int64 = 8100

func normalizeSessionReviewStatus(raw string) (models.SessionReviewStatus, bool) {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case string(models.SessionReviewStatusPending):
		return models.SessionReviewStatusPending, true
	case string(models.SessionReviewStatusApproved):
		return models.SessionReviewStatusApproved, true
	case string(models.SessionReviewStatusChangesRequested):
		return models.SessionReviewStatusChangesRequested, true
	case string(models.SessionReviewStatusDiscussionRequired):
		return models.SessionReviewStatusDiscussionRequired, true
	default:
		return "", false
	}
}

func normalizeTeamWorkMode(raw string) (*models.TeamMemberWorkMode, bool) {
	mode := strings.ToLower(strings.TrimSpace(raw))
	switch mode {
	case "":
		return nil, true
	case string(models.TeamMemberWorkModePartTime):
		m := models.TeamMemberWorkModePartTime
		return &m, true
	case string(models.TeamMemberWorkModeFullTime):
		m := models.TeamMemberWorkModeFullTime
		return &m, true
	default:
		return nil, false
	}
}

func (h *Handler) requireTeamOwnerOrAdmin(c *gin.Context, teamID string) bool {
	uid := currentUserID(c)
	if uid == "" {
		respondError(c, http.StatusUnauthorized, "missing user")
		return false
	}
	if config.IsSuperAdmin(uid) {
		return true
	}

	email := strings.TrimSpace(c.GetString("user.email"))
	var count int64
	q := h.DB.Model(&models.TeamMember{}).
		Where("team_id = ? AND LOWER(role) IN ?", teamID, []string{"owner", "admin"})
	if email != "" {
		q = q.Where("(user_id = ? OR email = ?)", uid, email)
	} else {
		q = q.Where("user_id = ?", uid)
	}

	if err := q.Count(&count).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return false
	}
	if count == 0 {
		respondError(c, http.StatusForbidden, "forbidden")
		return false
	}
	return true
}

// ReviewSession updates approval state for a session reflection.
// POST /sessions/:id/review
func (h *Handler) ReviewSession(c *gin.Context) {
	sessionID := c.Param("id")
	teamID := c.GetString("team.id")
	reviewerID := currentUserID(c)

	if !h.requireTeamOwnerOrAdmin(c, teamID) {
		return
	}

	var req struct {
		Status    string `json:"status" binding:"required"`
		HardBlock *bool  `json:"hardBlock"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		respondError(c, http.StatusBadRequest, "invalid request")
		return
	}

	status, ok := normalizeSessionReviewStatus(req.Status)
	if !ok {
		respondError(c, http.StatusBadRequest, "invalid review status")
		return
	}

	var reflection models.SessionReflection
	err := h.DB.Transaction(func(tx *gorm.DB) error {
		var session models.Session
		if err := tx.Where("id = ?", sessionID).First(&session).Error; err != nil {
			return err
		}
		if session.TeamID != teamID {
			return gorm.ErrRecordNotFound
		}

		if err := tx.Where("session_id = ?", session.ID).First(&reflection).Error; err != nil {
			return err
		}

		now := time.Now()
		reflection.ReviewStatus = status
		reflection.ReviewedByID = &reviewerID
		reflection.ReviewedAt = &now
		if req.HardBlock != nil {
			reflection.HardBlock = *req.HardBlock
		}

		return tx.Save(&reflection).Error
	})

	if err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			respondError(c, http.StatusNotFound, "session reflection not found")
			return
		}
		respondError(c, http.StatusInternalServerError, "could not review session reflection")
		return
	}

	c.JSON(http.StatusOK, reflection)
}

// UpdateTeamMemberWorkMode sets or clears compensation work mode for a member.
// PATCH /teams/:teamId/members/:userId/work-mode
func (h *Handler) UpdateTeamMemberWorkMode(c *gin.Context) {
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
		WorkMode *string `json:"workMode"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		respondError(c, http.StatusBadRequest, "invalid request")
		return
	}

	modeRaw := ""
	if req.WorkMode != nil {
		modeRaw = *req.WorkMode
	}
	mode, ok := normalizeTeamWorkMode(modeRaw)
	if !ok {
		respondError(c, http.StatusBadRequest, "invalid work mode")
		return
	}

	var member models.TeamMember
	if err := h.DB.Where("team_id = ? AND user_id = ?", teamID, userID).First(&member).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			respondError(c, http.StatusNotFound, "team member not found")
		} else {
			respondError(c, http.StatusInternalServerError, "db error")
		}
		return
	}

	if err := h.DB.Model(&models.TeamMember{}).
		Where("team_id = ? AND user_id = ?", teamID, userID).
		Update("work_mode", mode).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "could not update work mode")
		return
	}

	member.WorkMode = mode
	c.JSON(http.StatusOK, member)
}

// GetWeeklyCompensation returns approved-hours payout ratios for team members.
// GET /teams/:teamId/compensation/weekly?weekStart=YYYY-MM-DD
func (h *Handler) GetWeeklyCompensation(c *gin.Context) {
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

	weekStart, err := time.Parse("2006-01-02", weekStartStr)
	if err != nil {
		respondError(c, http.StatusBadRequest, "invalid weekStart format")
		return
	}
	weekEndStr := weekStart.AddDate(0, 0, 6).Format("2006-01-02")

	var members []models.TeamMember
	if err := h.DB.Where("team_id = ?", teamID).Find(&members).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error fetching team members")
		return
	}

	type memberComp struct {
		UserID        string   `json:"userId"`
		Name          string   `json:"name"`
		Email         string   `json:"email"`
		Role          string   `json:"role"`
		WorkMode      *string  `json:"workMode,omitempty"`
		Status        string   `json:"status"`
		TargetHours   *float64 `json:"targetHours,omitempty"`
		ApprovedHours *float64 `json:"approvedHours,omitempty"`
		PayoutRatio   *float64 `json:"payoutRatio,omitempty"`
	}

	responseMembers := make([]memberComp, 0, len(members))
	eligibleUsers := 0
	excludedUsers := 0
	totalTargetHours := 0.0
	totalApprovedHours := 0.0

	for _, member := range members {
		item := memberComp{
			UserID: member.UserID,
			Name:   member.Name,
			Email:  member.Email,
			Role:   member.Role,
		}

		if member.WorkMode == nil {
			item.Status = "excluded_work_mode_unset"
			excludedUsers++
			responseMembers = append(responseMembers, item)
			continue
		}

		workMode := string(*member.WorkMode)
		item.WorkMode = &workMode

		targetHours := 0.0
		switch *member.WorkMode {
		case models.TeamMemberWorkModePartTime:
			targetHours = 13
		case models.TeamMemberWorkModeFullTime:
			targetHours = 36
		default:
			item.Status = "excluded_work_mode_unset"
			excludedUsers++
			responseMembers = append(responseMembers, item)
			continue
		}

		var approvedSeconds int64
		if err := h.DB.Model(&models.Session{}).
			Select("COALESCE(SUM(CASE WHEN sessions.total_duration_sec > ? THEN ? ELSE sessions.total_duration_sec END), 0)", approvedSessionMaxSeconds, approvedSessionMaxSeconds).
			Joins("JOIN session_reflections ON session_reflections.session_id = sessions.id").
			Where("sessions.team_id = ? AND sessions.user_id = ? AND sessions.status = ? AND sessions.local_date >= ? AND sessions.local_date <= ? AND session_reflections.review_status = ?",
				teamID,
				member.UserID,
				string(models.SessionStatusEnded),
				weekStartStr,
				weekEndStr,
				string(models.SessionReviewStatusApproved),
			).
			Scan(&approvedSeconds).Error; err != nil {
			respondError(c, http.StatusInternalServerError, "db error calculating compensation")
			return
		}

		approvedHours := float64(approvedSeconds) / 3600
		payoutRatio := 0.0
		if targetHours > 0 {
			payoutRatio = approvedHours / targetHours
			if payoutRatio > 1 {
				payoutRatio = 1
			}
		}

		item.Status = "eligible"
		item.TargetHours = &targetHours
		item.ApprovedHours = &approvedHours
		item.PayoutRatio = &payoutRatio

		eligibleUsers++
		totalTargetHours += targetHours
		totalApprovedHours += approvedHours
		responseMembers = append(responseMembers, item)
	}

	c.JSON(http.StatusOK, gin.H{
		"teamId":    teamID,
		"weekStart": weekStartStr,
		"weekEnd":   weekEndStr,
		"members":   responseMembers,
		"summary": gin.H{
			"eligibleUsers":      eligibleUsers,
			"excludedUsers":      excludedUsers,
			"totalTargetHours":   totalTargetHours,
			"totalApprovedHours": totalApprovedHours,
		},
	})
}

// GetReflectionReviewQueue returns team reflections for owner/admin review workflows.
// GET /teams/:teamId/reflections/review-queue?scope=needs_review|all&limit=50&offset=0
func (h *Handler) GetReflectionReviewQueue(c *gin.Context) {
	teamID := c.Param("teamId")
	selectedTeamID := c.GetString("team.id")
	if selectedTeamID != "" && selectedTeamID != teamID {
		respondError(c, http.StatusForbidden, "forbidden")
		return
	}
	if !h.requireTeamOwnerOrAdmin(c, teamID) {
		return
	}

	scope := strings.ToLower(strings.TrimSpace(c.DefaultQuery("scope", "needs_review")))
	if scope == "" {
		scope = "needs_review"
	}
	if scope != "needs_review" && scope != "all" {
		respondError(c, http.StatusBadRequest, "invalid scope")
		return
	}

	limit := 50
	if raw := strings.TrimSpace(c.Query("limit")); raw != "" {
		parsed, err := strconv.Atoi(raw)
		if err != nil || parsed <= 0 {
			respondError(c, http.StatusBadRequest, "invalid limit")
			return
		}
		limit = parsed
	}
	if limit > 200 {
		limit = 200
	}

	offset := 0
	if raw := strings.TrimSpace(c.Query("offset")); raw != "" {
		parsed, err := strconv.Atoi(raw)
		if err != nil || parsed < 0 {
			respondError(c, http.StatusBadRequest, "invalid offset")
			return
		}
		offset = parsed
	}

	type reviewQueueItem struct {
		SessionID            string     `json:"sessionId"`
		UserID               string     `json:"userId"`
		UserName             string     `json:"userName"`
		UserAvatarURL        *string    `json:"userAvatarUrl,omitempty"`
		LocalDate            string     `json:"localDate"`
		SessionNumber        int        `json:"sessionNumber"`
		StartTime            time.Time  `json:"startTime"`
		EndTime              *time.Time `json:"endTime,omitempty"`
		TotalDurationSeconds int64      `json:"totalDurationSeconds"`
		VideoID              *string    `json:"videoId,omitempty"`
		ReviewStatus         string     `json:"reviewStatus"`
		HardBlock            bool       `json:"hardBlock"`
	}

	buildQuery := func() *gorm.DB {
		return h.DB.Table("session_reflections").
			Select(`
				sessions.id AS session_id,
				sessions.user_id AS user_id,
				COALESCE(NULLIF(team_members.name, ''), NULLIF(users.name, ''), team_members.email, sessions.user_id) AS user_name,
				users.avatar_url AS user_avatar_url,
				sessions.local_date AS local_date,
				sessions.session_number AS session_number,
				sessions.start_time AS start_time,
				sessions.end_time AS end_time,
				sessions.total_duration_sec AS total_duration_seconds,
				session_reflections.video_id AS video_id,
				session_reflections.review_status AS review_status,
				session_reflections.hard_block AS hard_block
			`).
			Joins("JOIN sessions ON sessions.id = session_reflections.session_id").
			Joins("LEFT JOIN team_members ON team_members.team_id = sessions.team_id AND team_members.user_id = sessions.user_id").
			Joins("LEFT JOIN users ON users.id = sessions.user_id").
			Where("sessions.team_id = ?", teamID)
	}

	applyScope := func(q *gorm.DB) *gorm.DB {
		if scope == "needs_review" {
			return q.Where("session_reflections.review_status IN ?", []string{
				string(models.SessionReviewStatusPending),
				string(models.SessionReviewStatusChangesRequested),
				string(models.SessionReviewStatusDiscussionRequired),
			})
		}
		return q
	}

	var total int64
	if err := applyScope(buildQuery()).Count(&total).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}

	items := make([]reviewQueueItem, 0)
	if err := applyScope(buildQuery()).
		Order("sessions.local_date DESC").
		Order("sessions.session_number DESC").
		Order("sessions.start_time DESC").
		Limit(limit).
		Offset(offset).
		Scan(&items).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"items":  items,
		"total":  total,
		"limit":  limit,
		"offset": offset,
	})
}
