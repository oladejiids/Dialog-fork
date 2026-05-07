package handlers

// User leave (sick / vacation / personal) endpoints — Wave 3.
//
// Routes:
//   GET    /me/leave                                 — list calling user's leave entries (any team)
//   POST   /me/leave                                 — create a leave request for the calling user
//   PATCH  /me/leave/:id                             — cancel or update one of your own pending requests
//   GET    /teams/:teamId/leave                      — list all team leave (manager view)
//   PATCH  /teams/:teamId/leave/:id/decision         — approve or deny a leave request (manager)
//
// Notifications:
//   - On request, team managers get NotificationTypeLeaveRequested
//   - On decision, the requester gets NotificationTypeLeaveDecided
//
// Approved leave entries are read by buildExpectedVideosForCycle in the
// dashboard compliance helper to deduct days from the expected output.

import (
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/gorm"
)

// ListMyLeave returns the calling user's leave entries.
// GET /me/leave?teamId=...
func (h *Handler) ListMyLeave(c *gin.Context) {
	userID := currentUserID(c)
	if userID == "" {
		respondError(c, http.StatusUnauthorized, "unauthorized")
		return
	}
	teamID := strings.TrimSpace(c.Query("teamId"))
	if teamID == "" {
		teamID = c.GetString("team.id")
	}
	q := h.DB.Where("user_id = ?", userID)
	if teamID != "" {
		q = q.Where("team_id = ?", teamID)
	}
	var leaves []models.UserLeave
	if err := q.Order("start_date DESC").Find(&leaves).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}
	c.JSON(http.StatusOK, gin.H{"items": leaves})
}

// CreateMyLeave creates a leave request for the calling user.
// POST /me/leave
func (h *Handler) CreateMyLeave(c *gin.Context) {
	userID := currentUserID(c)
	if userID == "" {
		respondError(c, http.StatusUnauthorized, "unauthorized")
		return
	}

	var body struct {
		TeamID    string                `json:"teamId"`
		Type      models.UserLeaveType  `json:"type"`
		StartDate string                `json:"startDate"`
		EndDate   string                `json:"endDate"`
		Reason    *string               `json:"reason,omitempty"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		respondError(c, http.StatusBadRequest, "invalid JSON")
		return
	}
	teamID := strings.TrimSpace(body.TeamID)
	if teamID == "" {
		teamID = c.GetString("team.id")
	}
	if teamID == "" {
		respondError(c, http.StatusBadRequest, "teamId is required")
		return
	}
	if !validLeaveType(body.Type) {
		respondError(c, http.StatusBadRequest, "type must be sick|vacation|personal|other")
		return
	}
	if _, err := time.Parse("2006-01-02", body.StartDate); err != nil {
		respondError(c, http.StatusBadRequest, "startDate must be YYYY-MM-DD")
		return
	}
	if _, err := time.Parse("2006-01-02", body.EndDate); err != nil {
		respondError(c, http.StatusBadRequest, "endDate must be YYYY-MM-DD")
		return
	}
	if body.EndDate < body.StartDate {
		respondError(c, http.StatusBadRequest, "endDate must be on or after startDate")
		return
	}

	// Confirm the user is actually a member of the team they're requesting
	// against — keeps the leave list scoped to real engagements.
	var memberCount int64
	if err := h.DB.Model(&models.TeamMember{}).
		Where("team_id = ? AND user_id = ?", teamID, userID).
		Count(&memberCount).Error; err != nil || memberCount == 0 {
		respondError(c, http.StatusForbidden, "not a member of this team")
		return
	}

	leave := models.UserLeave{
		ID:        uuid.NewString(),
		TeamID:    teamID,
		UserID:    userID,
		Type:      body.Type,
		StartDate: body.StartDate,
		EndDate:   body.EndDate,
		Status:    models.UserLeaveStatusRequested,
		Reason:    body.Reason,
	}
	if err := h.DB.Create(&leave).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "could not create leave request")
		return
	}

	// Notify the team's managers so they can approve/deny.
	link := "/dashboard"
	title := "Leave request submitted"
	requesterName := userID
	var member models.TeamMember
	if err := h.DB.Where("team_id = ? AND user_id = ?", teamID, userID).First(&member).Error; err == nil {
		if strings.TrimSpace(member.Name) != "" {
			requesterName = member.Name
		}
	}
	message := requesterName + " requested " + string(body.Type) + " leave for " + body.StartDate + " → " + body.EndDate
	h.notifyTeamManagers(teamID, models.NotificationTypeLeaveRequested, title, message, link, userID)

	c.JSON(http.StatusCreated, leave)
}

// PatchMyLeave lets the requester cancel or edit their own pending request.
// PATCH /me/leave/:id
func (h *Handler) PatchMyLeave(c *gin.Context) {
	userID := currentUserID(c)
	if userID == "" {
		respondError(c, http.StatusUnauthorized, "unauthorized")
		return
	}
	id := strings.TrimSpace(c.Param("id"))
	if id == "" {
		respondError(c, http.StatusBadRequest, "id required")
		return
	}

	var body struct {
		Status    *models.UserLeaveStatus `json:"status,omitempty"`
		StartDate *string                 `json:"startDate,omitempty"`
		EndDate   *string                 `json:"endDate,omitempty"`
		Reason    *string                 `json:"reason,omitempty"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		respondError(c, http.StatusBadRequest, "invalid JSON")
		return
	}

	var leave models.UserLeave
	if err := h.DB.Where("id = ? AND user_id = ?", id, userID).First(&leave).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			respondError(c, http.StatusNotFound, "leave not found")
			return
		}
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}

	updates := map[string]any{}
	if body.Status != nil {
		// Self-service can only cancel; managers approve/deny via the team route.
		if *body.Status != models.UserLeaveStatusCancelled {
			respondError(c, http.StatusForbidden, "only the cancelled status can be set on your own leave")
			return
		}
		updates["status"] = *body.Status
	}
	if body.StartDate != nil {
		if _, err := time.Parse("2006-01-02", *body.StartDate); err != nil {
			respondError(c, http.StatusBadRequest, "startDate must be YYYY-MM-DD")
			return
		}
		updates["start_date"] = *body.StartDate
	}
	if body.EndDate != nil {
		if _, err := time.Parse("2006-01-02", *body.EndDate); err != nil {
			respondError(c, http.StatusBadRequest, "endDate must be YYYY-MM-DD")
			return
		}
		updates["end_date"] = *body.EndDate
	}
	if body.Reason != nil {
		trim := strings.TrimSpace(*body.Reason)
		if trim == "" {
			updates["reason"] = gorm.Expr("NULL")
		} else {
			updates["reason"] = trim
		}
	}
	if len(updates) == 0 {
		c.JSON(http.StatusOK, leave)
		return
	}
	if err := h.DB.Model(&models.UserLeave{}).Where("id = ?", id).Updates(updates).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "could not update leave")
		return
	}
	if err := h.DB.Where("id = ?", id).First(&leave).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}
	c.JSON(http.StatusOK, leave)
}

// ListTeamLeave returns all leave entries for a team. Manager-only.
// GET /teams/:teamId/leave
func (h *Handler) ListTeamLeave(c *gin.Context) {
	teamID := c.Param("teamId")
	selectedTeamID := c.GetString("team.id")
	if selectedTeamID != "" && selectedTeamID != teamID {
		respondError(c, http.StatusForbidden, "forbidden")
		return
	}
	if !h.requireTeamOwnerOrAdmin(c, teamID) {
		return
	}
	var leaves []models.UserLeave
	if err := h.DB.Where("team_id = ?", teamID).Order("start_date DESC").Find(&leaves).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}
	c.JSON(http.StatusOK, gin.H{"items": leaves})
}

// PatchTeamLeaveDecision approves or denies a team leave request.
// PATCH /teams/:teamId/leave/:id/decision
func (h *Handler) PatchTeamLeaveDecision(c *gin.Context) {
	teamID := c.Param("teamId")
	selectedTeamID := c.GetString("team.id")
	if selectedTeamID != "" && selectedTeamID != teamID {
		respondError(c, http.StatusForbidden, "forbidden")
		return
	}
	if !h.requireTeamOwnerOrAdmin(c, teamID) {
		return
	}

	id := strings.TrimSpace(c.Param("id"))
	if id == "" {
		respondError(c, http.StatusBadRequest, "id required")
		return
	}

	var body struct {
		Status models.UserLeaveStatus `json:"status"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		respondError(c, http.StatusBadRequest, "invalid JSON")
		return
	}
	if body.Status != models.UserLeaveStatusApproved && body.Status != models.UserLeaveStatusDenied {
		respondError(c, http.StatusBadRequest, "status must be approved or denied")
		return
	}

	var leave models.UserLeave
	if err := h.DB.Where("id = ? AND team_id = ?", id, teamID).First(&leave).Error; err != nil {
		respondError(c, http.StatusNotFound, "leave not found")
		return
	}

	now := time.Now()
	approver := currentUserID(c)
	updates := map[string]any{
		"status":      body.Status,
		"approved_by": approver,
		"approved_at": now,
	}
	if err := h.DB.Model(&models.UserLeave{}).Where("id = ?", id).Updates(updates).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "could not save decision")
		return
	}

	link := "/dashboard"
	title := "Leave decision"
	message := "Your " + string(leave.Type) + " leave for " + leave.StartDate + " → " + leave.EndDate + " was " + string(body.Status) + "."
	h.createCompNotification(leave.UserID, models.NotificationTypeLeaveDecided, title, message, link, approver)

	if err := h.DB.Where("id = ?", id).First(&leave).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}
	c.JSON(http.StatusOK, leave)
}

func validLeaveType(t models.UserLeaveType) bool {
	switch t {
	case models.UserLeaveTypeSick,
		models.UserLeaveTypeVacation,
		models.UserLeaveTypePersonal,
		models.UserLeaveTypeOther:
		return true
	default:
		return false
	}
}

// approvedLeaveDays counts the number of approved leave days for a given
// user inside a YYYY-MM-DD inclusive range. The Accountability Dashboard
// uses this to scale down expected outputs for the cycle pro-rata.
func (h *Handler) approvedLeaveDays(teamID, userID, cycleStart, cycleEnd string) (int, error) {
	var leaves []models.UserLeave
	err := h.DB.
		Where("team_id = ? AND user_id = ? AND status = ?", teamID, userID, models.UserLeaveStatusApproved).
		Where("end_date >= ? AND start_date <= ?", cycleStart, cycleEnd).
		Find(&leaves).Error
	if err != nil {
		return 0, err
	}
	if len(leaves) == 0 {
		return 0, nil
	}
	cs, err := time.Parse("2006-01-02", cycleStart)
	if err != nil {
		return 0, err
	}
	ce, err := time.Parse("2006-01-02", cycleEnd)
	if err != nil {
		return 0, err
	}
	covered := make(map[string]struct{})
	for _, l := range leaves {
		ls, err1 := time.Parse("2006-01-02", l.StartDate)
		le, err2 := time.Parse("2006-01-02", l.EndDate)
		if err1 != nil || err2 != nil {
			continue
		}
		if ls.Before(cs) {
			ls = cs
		}
		if le.After(ce) {
			le = ce
		}
		for d := ls; !d.After(le); d = d.AddDate(0, 0, 1) {
			covered[d.Format("2006-01-02")] = struct{}{}
		}
	}
	return len(covered), nil
}
