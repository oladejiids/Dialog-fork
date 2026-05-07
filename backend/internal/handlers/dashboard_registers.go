package handlers

// Dashboard "registers" — Wave 4.
//
// Three small CRUD surfaces driven by manual entry:
//
//   /teams/:teamId/risks                       — Risk & Escalation log
//   /teams/:teamId/tools                       — Tools & Overhead inventory
//   /teams/:teamId/contracts                   — Contract Tracker entries
//
// Pattern is identical for all three: list, create, patch, delete; gated
// to team owner/admin via requireTeamOwnerOrAdmin. Lists are sorted
// newest-first by CreatedAt and ignore archived entries unless ?includeArchived=1.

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

// ─── Risk & Escalation log ────────────────────────────────────────────

// ListRiskLogs lists risk entries for a team.
// GET /teams/:teamId/risks
func (h *Handler) ListRiskLogs(c *gin.Context) {
	teamID := c.Param("teamId")
	if !h.dashboardManagerGate(c, teamID) {
		return
	}
	var items []models.RiskLog
	if err := h.DB.Where("team_id = ?", teamID).Order("created_at DESC").Find(&items).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}
	c.JSON(http.StatusOK, gin.H{"items": items})
}

// CreateRiskLog appends a new risk entry.
// POST /teams/:teamId/risks
func (h *Handler) CreateRiskLog(c *gin.Context) {
	teamID := c.Param("teamId")
	if !h.dashboardManagerGate(c, teamID) {
		return
	}
	var body models.RiskLog
	if err := c.ShouldBindJSON(&body); err != nil {
		respondError(c, http.StatusBadRequest, "invalid JSON")
		return
	}
	body.ID = uuid.NewString()
	body.TeamID = teamID
	body.RaisedByID = currentUserID(c)
	if body.Status == "" {
		body.Status = models.RiskStatusOpen
	}
	if strings.TrimSpace(string(body.Severity)) == "" {
		body.Severity = models.RiskSeverityMedium
	}
	if strings.TrimSpace(string(body.Category)) == "" {
		body.Category = models.RiskCategoryOther
	}
	if strings.TrimSpace(body.EntityType) == "" || strings.TrimSpace(body.EntityID) == "" {
		respondError(c, http.StatusBadRequest, "entityType and entityId are required")
		return
	}
	if strings.TrimSpace(body.Issue) == "" {
		respondError(c, http.StatusBadRequest, "issue is required")
		return
	}
	if err := h.DB.Create(&body).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}
	c.JSON(http.StatusCreated, body)
}

// PatchRiskLog updates a risk entry.
// PATCH /teams/:teamId/risks/:id
func (h *Handler) PatchRiskLog(c *gin.Context) {
	teamID := c.Param("teamId")
	if !h.dashboardManagerGate(c, teamID) {
		return
	}
	id := c.Param("id")
	var body map[string]any
	if err := c.ShouldBindJSON(&body); err != nil {
		respondError(c, http.StatusBadRequest, "invalid JSON")
		return
	}
	allowed := map[string]bool{
		"category": true, "severity": true, "issue": true,
		"evidence": true, "actionRequired": true, "ownerUserId": true,
		"dueDate": true, "status": true, "resolutionNotes": true,
		"entityLabel": true,
	}
	updates := map[string]any{}
	for k, v := range body {
		if allowed[k] {
			updates[colNameForRisk(k)] = v
		}
	}
	if len(updates) == 0 {
		c.Status(http.StatusNoContent)
		return
	}
	res := h.DB.Model(&models.RiskLog{}).Where("id = ? AND team_id = ?", id, teamID).Updates(updates)
	if res.Error != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}
	if res.RowsAffected == 0 {
		respondError(c, http.StatusNotFound, "risk not found")
		return
	}
	var refreshed models.RiskLog
	_ = h.DB.Where("id = ?", id).First(&refreshed).Error
	c.JSON(http.StatusOK, refreshed)
}

// DeleteRiskLog removes a risk entry.
// DELETE /teams/:teamId/risks/:id
func (h *Handler) DeleteRiskLog(c *gin.Context) {
	teamID := c.Param("teamId")
	if !h.dashboardManagerGate(c, teamID) {
		return
	}
	id := c.Param("id")
	if err := h.DB.Where("id = ? AND team_id = ?", id, teamID).Delete(&models.RiskLog{}).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}
	c.Status(http.StatusNoContent)
}

func colNameForRisk(field string) string {
	switch field {
	case "actionRequired":
		return "action_required"
	case "ownerUserId":
		return "owner_user_id"
	case "dueDate":
		return "due_date"
	case "resolutionNotes":
		return "resolution_notes"
	case "entityLabel":
		return "entity_label"
	default:
		return field
	}
}

// ─── Tools & Overhead ────────────────────────────────────────────────

// ListToolSubscriptions returns the team's tool inventory.
// GET /teams/:teamId/tools
func (h *Handler) ListToolSubscriptions(c *gin.Context) {
	teamID := c.Param("teamId")
	if !h.dashboardManagerGate(c, teamID) {
		return
	}
	includeArchived := strings.TrimSpace(c.Query("includeArchived")) == "1"
	q := h.DB.Where("team_id = ?", teamID)
	if !includeArchived {
		q = q.Where("archived_at IS NULL")
	}
	var items []models.ToolSubscription
	if err := q.Order("name ASC").Find(&items).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}
	c.JSON(http.StatusOK, gin.H{"items": items})
}

// CreateToolSubscription appends a new tool entry.
// POST /teams/:teamId/tools
func (h *Handler) CreateToolSubscription(c *gin.Context) {
	teamID := c.Param("teamId")
	if !h.dashboardManagerGate(c, teamID) {
		return
	}
	var body models.ToolSubscription
	if err := c.ShouldBindJSON(&body); err != nil {
		respondError(c, http.StatusBadRequest, "invalid JSON")
		return
	}
	if strings.TrimSpace(body.Name) == "" {
		respondError(c, http.StatusBadRequest, "name is required")
		return
	}
	if body.Seats <= 0 {
		body.Seats = 1
	}
	if strings.TrimSpace(body.CurrencyCode) == "" {
		body.CurrencyCode = "USD"
	}
	body.ID = uuid.NewString()
	body.TeamID = teamID
	body.CreatedBy = currentUserID(c)
	if err := h.DB.Create(&body).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}
	c.JSON(http.StatusCreated, body)
}

// PatchToolSubscription updates a tool entry.
// PATCH /teams/:teamId/tools/:id
func (h *Handler) PatchToolSubscription(c *gin.Context) {
	teamID := c.Param("teamId")
	if !h.dashboardManagerGate(c, teamID) {
		return
	}
	id := c.Param("id")
	var body map[string]any
	if err := c.ShouldBindJSON(&body); err != nil {
		respondError(c, http.StatusBadRequest, "invalid JSON")
		return
	}
	allowed := map[string]string{
		"name":                  "name",
		"category":              "category",
		"monthlyCost":           "monthly_cost",
		"currencyCode":          "currency_code",
		"seats":                 "seats",
		"projects":              "projects",
		"businessJustification": "business_justification",
		"renewalDate":           "renewal_date",
		"usageRating":           "usage_rating",
		"recommendedAction":     "recommended_action",
		"archivedAt":            "archived_at",
	}
	updates := map[string]any{}
	for k, v := range body {
		if col, ok := allowed[k]; ok {
			updates[col] = v
		}
	}
	if len(updates) == 0 {
		c.Status(http.StatusNoContent)
		return
	}
	res := h.DB.Model(&models.ToolSubscription{}).Where("id = ? AND team_id = ?", id, teamID).Updates(updates)
	if res.Error != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}
	if res.RowsAffected == 0 {
		respondError(c, http.StatusNotFound, "tool not found")
		return
	}
	var refreshed models.ToolSubscription
	_ = h.DB.Where("id = ?", id).First(&refreshed).Error
	c.JSON(http.StatusOK, refreshed)
}

// DeleteToolSubscription archives a tool entry (soft-delete).
// DELETE /teams/:teamId/tools/:id
func (h *Handler) DeleteToolSubscription(c *gin.Context) {
	teamID := c.Param("teamId")
	if !h.dashboardManagerGate(c, teamID) {
		return
	}
	id := c.Param("id")
	now := time.Now()
	res := h.DB.Model(&models.ToolSubscription{}).
		Where("id = ? AND team_id = ?", id, teamID).
		Update("archived_at", now)
	if res.Error != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}
	if res.RowsAffected == 0 {
		respondError(c, http.StatusNotFound, "tool not found")
		return
	}
	c.Status(http.StatusNoContent)
}

// ─── Contract Tracker ────────────────────────────────────────────────

// ListContracts returns the team's contract entries.
// GET /teams/:teamId/contracts
func (h *Handler) ListContracts(c *gin.Context) {
	teamID := c.Param("teamId")
	if !h.dashboardManagerGate(c, teamID) {
		return
	}
	var items []models.ContractRecord
	if err := h.DB.Where("team_id = ?", teamID).Order("start_date DESC").Find(&items).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}
	c.JSON(http.StatusOK, gin.H{"items": items})
}

// CreateContract appends a new contract entry.
// POST /teams/:teamId/contracts
func (h *Handler) CreateContract(c *gin.Context) {
	teamID := c.Param("teamId")
	if !h.dashboardManagerGate(c, teamID) {
		return
	}
	var body models.ContractRecord
	if err := c.ShouldBindJSON(&body); err != nil {
		respondError(c, http.StatusBadRequest, "invalid JSON")
		return
	}
	if strings.TrimSpace(body.UserID) == "" {
		respondError(c, http.StatusBadRequest, "userId is required")
		return
	}
	if strings.TrimSpace(body.ContractType) == "" {
		body.ContractType = "Contractor"
	}
	if strings.TrimSpace(body.StartDate) == "" {
		respondError(c, http.StatusBadRequest, "startDate is required")
		return
	}
	if _, err := time.Parse("2006-01-02", body.StartDate); err != nil {
		respondError(c, http.StatusBadRequest, "startDate must be YYYY-MM-DD")
		return
	}
	if body.EndDate != nil && *body.EndDate != "" {
		if _, err := time.Parse("2006-01-02", *body.EndDate); err != nil {
			respondError(c, http.StatusBadRequest, "endDate must be YYYY-MM-DD")
			return
		}
	}
	if body.NoticePeriodDays <= 0 {
		body.NoticePeriodDays = 14
	}
	if strings.TrimSpace(body.Status) == "" {
		body.Status = "active"
	}
	body.ID = uuid.NewString()
	body.TeamID = teamID
	body.CreatedBy = currentUserID(c)
	if err := h.DB.Create(&body).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}
	c.JSON(http.StatusCreated, body)
}

// PatchContract updates a contract entry.
// PATCH /teams/:teamId/contracts/:id
func (h *Handler) PatchContract(c *gin.Context) {
	teamID := c.Param("teamId")
	if !h.dashboardManagerGate(c, teamID) {
		return
	}
	id := c.Param("id")
	var body map[string]any
	if err := c.ShouldBindJSON(&body); err != nil {
		respondError(c, http.StatusBadRequest, "invalid JSON")
		return
	}
	allowed := map[string]string{
		"contractType":      "contract_type",
		"startDate":         "start_date",
		"endDate":           "end_date",
		"noticePeriodDays":  "notice_period_days",
		"scopeOfWork":       "scope_of_work",
		"paymentTerms":      "payment_terms",
		"dialogRequirement": "dialog_requirement",
		"complianceNotes":   "compliance_notes",
		"status":            "status",
	}
	updates := map[string]any{}
	for k, v := range body {
		if col, ok := allowed[k]; ok {
			updates[col] = v
		}
	}
	if len(updates) == 0 {
		c.Status(http.StatusNoContent)
		return
	}
	res := h.DB.Model(&models.ContractRecord{}).Where("id = ? AND team_id = ?", id, teamID).Updates(updates)
	if res.Error != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}
	if res.RowsAffected == 0 {
		respondError(c, http.StatusNotFound, "contract not found")
		return
	}
	var refreshed models.ContractRecord
	_ = h.DB.Where("id = ?", id).First(&refreshed).Error
	c.JSON(http.StatusOK, refreshed)
}

// DeleteContract removes a contract entry.
// DELETE /teams/:teamId/contracts/:id
func (h *Handler) DeleteContract(c *gin.Context) {
	teamID := c.Param("teamId")
	if !h.dashboardManagerGate(c, teamID) {
		return
	}
	id := c.Param("id")
	res := h.DB.Where("id = ? AND team_id = ?", id, teamID).Delete(&models.ContractRecord{})
	if res.Error != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}
	if res.RowsAffected == 0 {
		respondError(c, http.StatusNotFound, "contract not found")
		return
	}
	c.Status(http.StatusNoContent)
}

// dashboardManagerGate centralises the team-scope + role check used by all
// three register endpoints. Returns false (and writes the response) on
// failure so the caller can `return` directly.
func (h *Handler) dashboardManagerGate(c *gin.Context, teamID string) bool {
	selectedTeamID := c.GetString("team.id")
	if selectedTeamID != "" && selectedTeamID != teamID {
		respondError(c, http.StatusForbidden, "forbidden")
		return false
	}
	if !h.requireTeamOwnerOrAdmin(c, teamID) {
		return false
	}
	return true
}

// silence unused import linters when builds drop a path.
var _ = errors.New
var _ = gorm.ErrRecordNotFound
