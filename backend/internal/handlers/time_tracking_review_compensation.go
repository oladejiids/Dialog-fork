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
	if _, _, _, err := parseWeekWindow(weekStartStr); err != nil {
		respondError(c, http.StatusBadRequest, "invalid weekStart format")
		return
	}

	search := strings.TrimSpace(c.Query("q"))
	payload, err := h.buildWeeklyCompensation(teamID, weekStartStr, search)
	if err != nil {
		respondError(c, http.StatusInternalServerError, "db error calculating compensation")
		return
	}
	c.JSON(http.StatusOK, payload)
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
