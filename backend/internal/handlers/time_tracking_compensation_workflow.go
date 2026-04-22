package handlers

import (
	"bytes"
	"encoding/csv"
	"errors"
	"fmt"
	"math"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/config"
	"github.com/IDS-Company/Ascents-Dialog/backend/internal/handlers/pdfstyle"
	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/gorm"
)

func (h *Handler) notifyTeamManagers(teamID string, nType models.NotificationType, title, message, link, actorID string) {
	var managerIDs []string
	if err := h.DB.Model(&models.TeamMember{}).
		Where("team_id = ? AND LOWER(role) IN ?", teamID, []string{"owner", "admin"}).
		Pluck("user_id", &managerIDs).Error; err != nil {
		return
	}
	seen := make(map[string]struct{}, len(managerIDs))
	for _, userID := range managerIDs {
		userID = strings.TrimSpace(userID)
		if userID == "" {
			continue
		}
		if _, ok := seen[userID]; ok {
			continue
		}
		seen[userID] = struct{}{}
		h.createCompNotification(userID, nType, title, message, link, actorID)
	}
}

// PatchCompensationCycleDecision applies manager final-amount decisions for a cycle member.
// PATCH /teams/:teamId/compensation/weekly/decision
func (h *Handler) PatchCompensationCycleDecision(c *gin.Context) {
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
		CycleStart         string   `json:"cycleStart"`
		UserID             string   `json:"userId"`
		ManagerFinalAmount *float64 `json:"managerFinalAmount"`
		DecisionReason     *string  `json:"decisionReason"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		respondError(c, http.StatusBadRequest, "invalid request")
		return
	}
	req.CycleStart = strings.TrimSpace(req.CycleStart)
	req.UserID = strings.TrimSpace(req.UserID)
	if req.CycleStart == "" || req.UserID == "" {
		respondError(c, http.StatusBadRequest, "cycleStart and userId are required")
		return
	}
	if req.ManagerFinalAmount != nil && *req.ManagerFinalAmount < 0 {
		respondError(c, http.StatusBadRequest, "managerFinalAmount must be >= 0")
		return
	}

	if _, err := h.buildWeeklyCompensation(teamID, req.CycleStart, ""); err != nil {
		respondError(c, http.StatusBadRequest, "invalid cycleStart")
		return
	}

	var cycle models.TeamCompensationCycle
	if err := h.DB.Where("team_id = ? AND cycle_start = ?", teamID, req.CycleStart).First(&cycle).Error; err != nil {
		respondError(c, http.StatusNotFound, "cycle not found")
		return
	}

	var cm models.TeamCompensationCycleMember
	if err := h.DB.Where("cycle_id = ? AND user_id = ?", cycle.ID, req.UserID).First(&cm).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			respondError(c, http.StatusNotFound, "cycle member not found")
			return
		}
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}

	now := time.Now()
	actorID := currentUserID(c)
	updates := map[string]any{
		"manager_final_amount": req.ManagerFinalAmount,
		"decision_reason":      req.DecisionReason,
		"decision_by_id":       actorID,
		"decision_at":          now,
	}
	if err := h.DB.Model(&models.TeamCompensationCycleMember{}).Where("id = ?", cm.ID).Updates(updates).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "could not update decision")
		return
	}
	cm.ManagerFinalAmount = req.ManagerFinalAmount
	cm.DecisionReason = req.DecisionReason
	cm.DecisionByID = &actorID
	cm.DecisionAt = &now

	if req.ManagerFinalAmount != nil && math.Abs(*req.ManagerFinalAmount-cm.ManagerDefaultAmount) > 0.005 {
		h.createCompNotification(req.UserID, models.NotificationTypeCompManagerOverride, "Compensation decision updated", "Management updated your payable amount for the cycle.", "/activity/feed", actorID)
	}

	c.JSON(http.StatusOK, cm)
}

// ApproveCompensationCycle marks cycle as manager-approved and generates invoice drafts.
// POST /teams/:teamId/compensation/weekly/approve
func (h *Handler) ApproveCompensationCycle(c *gin.Context) {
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
		CycleStart string `json:"cycleStart"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		respondError(c, http.StatusBadRequest, "invalid request")
		return
	}
	req.CycleStart = strings.TrimSpace(req.CycleStart)
	if req.CycleStart == "" {
		respondError(c, http.StatusBadRequest, "cycleStart is required")
		return
	}

	payload, err := h.buildWeeklyCompensation(teamID, req.CycleStart, "")
	if err != nil {
		respondError(c, http.StatusBadRequest, "invalid cycleStart")
		return
	}
	settings, err := h.getOrCreateCompensationSettings(teamID)
	if err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}

	var cycle models.TeamCompensationCycle
	if err := h.DB.Where("team_id = ? AND cycle_start = ?", teamID, req.CycleStart).First(&cycle).Error; err != nil {
		respondError(c, http.StatusNotFound, "cycle not found")
		return
	}

	var cycleMembers []models.TeamCompensationCycleMember
	if err := h.DB.Where("cycle_id = ?", cycle.ID).Find(&cycleMembers).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}
	if len(cycleMembers) == 0 {
		respondError(c, http.StatusBadRequest, "cycle has no member rows")
		return
	}

	var pairCycles []models.TeamCompensationCycle
	if err := h.DB.Where("team_id = ? AND pair_index = ?", teamID, cycle.PairIndex).Order("cycle_start ASC").Find(&pairCycles).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}
	pairCycleIDs := make([]uint, 0, len(pairCycles))
	for _, pc := range pairCycles {
		pairCycleIDs = append(pairCycleIDs, pc.ID)
	}

	pairMembersByUser := map[string][]models.TeamCompensationCycleMember{}
	if len(pairCycleIDs) > 0 {
		var pairRows []models.TeamCompensationCycleMember
		if err := h.DB.Where("cycle_id IN ?", pairCycleIDs).Find(&pairRows).Error; err != nil {
			respondError(c, http.StatusInternalServerError, "db error")
			return
		}
		for _, row := range pairRows {
			pairMembersByUser[row.UserID] = append(pairMembersByUser[row.UserID], row)
		}
	}

	type teamMemberSchedule struct {
		UserID      string
		PaySchedule *models.TeamMemberPaySchedule
	}
	var schedules []teamMemberSchedule
	if err := h.DB.Model(&models.TeamMember{}).Select("user_id, pay_schedule").Where("team_id = ?", teamID).Scan(&schedules).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}
	payScheduleByUser := make(map[string]models.TeamMemberPaySchedule, len(schedules))
	for _, sch := range schedules {
		if sch.PaySchedule != nil {
			payScheduleByUser[sch.UserID] = *sch.PaySchedule
		}
	}

	now := time.Now()
	actorID := currentUserID(c)
	approvedCount := 0
	for _, cm := range cycleMembers {
		paySchedule := models.TeamMemberPayScheduleBiWeekly
		if cm.PaySchedule != "" {
			if normalized, ok := normalizePaySchedule(cm.PaySchedule); ok && normalized != nil {
				paySchedule = *normalized
			}
		} else if schedule, ok := payScheduleByUser[cm.UserID]; ok {
			paySchedule = schedule
		}
		if paySchedule == models.TeamMemberPayScheduleMonthly && cycle.CycleOrdinal%2 == 0 {
			// First cycle in a monthly pair accrues only; invoice is generated on the second cycle.
			continue
		}

		rollupRows := []models.TeamCompensationCycleMember{cm}
		coverageStart := cycle.CycleStart
		coverageEnd := cycle.CycleEnd
		if paySchedule == models.TeamMemberPayScheduleMonthly {
			if pairRows, ok := pairMembersByUser[cm.UserID]; ok && len(pairRows) > 0 {
				rollupRows = pairRows
			}
			if len(pairCycles) > 0 {
				coverageStart = pairCycles[0].CycleStart
				coverageEnd = pairCycles[len(pairCycles)-1].CycleEnd
			}
		}

		sort.SliceStable(rollupRows, func(i, j int) bool {
			return rollupRows[i].CycleID < rollupRows[j].CycleID
		})

		fullTierAmount := 0.0
		suggestedProratedAmount := 0.0
		managerDefaultAmount := 0.0
		projectDeliverableAmount := 0.0
		approvedSessionSeconds := int64(0)
		approvedVideoBonusSeconds := int64(0)
		approvedVideoSummaries := 0
		targetHours := 0.0
		minimumVideos := 0
		total := 0.0
		lastServiceTier := cm.ServiceTier
		for _, row := range rollupRows {
			fullTierAmount += row.FullTierAmount
			suggestedProratedAmount += row.SuggestedProratedAmount
			managerDefaultAmount += row.ManagerDefaultAmount
			projectDeliverableAmount += row.ProjectDeliverableAmount
			approvedSessionSeconds += row.ApprovedSessionSeconds
			approvedVideoBonusSeconds += row.ApprovedVideoBonusSeconds
			approvedVideoSummaries += row.ApprovedVideoSummaries
			targetHours += row.TargetHours
			minimumVideos += row.MinimumVideos
			if row.ManagerFinalAmount != nil {
				total += *row.ManagerFinalAmount
			} else {
				total += row.ManagerDefaultAmount
			}
			if strings.TrimSpace(row.ServiceTier) != "" {
				lastServiceTier = row.ServiceTier
			}
		}

		compensatedHours := float64(approvedSessionSeconds+approvedVideoBonusSeconds) / 3600
		hoursRatio := 1.0
		if targetHours > 0 {
			hoursRatio = compensatedHours / targetHours
			if hoursRatio > 1 {
				hoursRatio = 1
			}
		}
		videoRatio := 1.0
		// Proration is hours-only; keep legacy video fields as informational compatibility values.
		videoRatio = hoursRatio
		suggestedRatio := hoursRatio
		lineDescription := "Bi-weekly cycle compensation"
		if paySchedule == models.TeamMemberPayScheduleMonthly {
			lineDescription = "Monthly (2-cycle) compensation"
		}

		var invoice models.TeamInvoiceDraft
		err := h.DB.Where("team_id = ? AND cycle_id = ? AND user_id = ?", teamID, cycle.ID, cm.UserID).First(&invoice).Error
		if errors.Is(err, gorm.ErrRecordNotFound) {
			invoice = models.TeamInvoiceDraft{
				ID:           uuid.NewString(),
				TeamID:       teamID,
				UserID:       cm.UserID,
				CycleID:      cycle.ID,
				CycleStart:   coverageStart,
				CycleEnd:     coverageEnd,
				PaySchedule:  string(paySchedule),
				Status:       models.TeamInvoiceStatusManagerApproved,
				CurrencyCode: settings.CurrencyCode,
				TotalAmount:  total,
				ApprovedByID: &actorID,
				ApprovedAt:   &now,
			}
			if err := h.DB.Create(&invoice).Error; err != nil {
				respondError(c, http.StatusInternalServerError, "could not create invoice")
				return
			}
		} else if err != nil {
			respondError(c, http.StatusInternalServerError, "db error")
			return
		} else {
			if err := h.DB.Model(&models.TeamInvoiceDraft{}).Where("id = ?", invoice.ID).Updates(map[string]any{
				"status":         models.TeamInvoiceStatusManagerApproved,
				"cycle_start":    coverageStart,
				"cycle_end":      coverageEnd,
				"pay_schedule":   string(paySchedule),
				"currency_code":  settings.CurrencyCode,
				"total_amount":   total,
				"approved_by_id": actorID,
				"approved_at":    now,
			}).Error; err != nil {
				respondError(c, http.StatusInternalServerError, "could not update invoice")
				return
			}
		}

		var line models.TeamInvoiceLine
		err = h.DB.Where("invoice_id = ? AND user_id = ?", invoice.ID, cm.UserID).First(&line).Error
		if errors.Is(err, gorm.ErrRecordNotFound) {
			line = models.TeamInvoiceLine{
				InvoiceID:                 invoice.ID,
				TeamID:                    teamID,
				UserID:                    cm.UserID,
				ServiceTier:               lastServiceTier,
				Description:               lineDescription,
				ApprovedSessionSeconds:    approvedSessionSeconds,
				ApprovedVideoBonusSeconds: approvedVideoBonusSeconds,
				CompensatedHours:          compensatedHours,
				TargetHours:               targetHours,
				MinimumVideos:             minimumVideos,
				HoursRatio:                hoursRatio,
				VideoRatio:                videoRatio,
				SuggestedRatio:            suggestedRatio,
				FullTierAmount:            fullTierAmount,
				SuggestedProratedAmount:   suggestedProratedAmount,
				ManagerFinalAmount:        total,
				ProjectDeliverableAmount:  projectDeliverableAmount,
				TotalAmount:               total,
			}
			if err := h.DB.Create(&line).Error; err != nil {
				respondError(c, http.StatusInternalServerError, "could not create invoice line")
				return
			}
		} else if err != nil {
			respondError(c, http.StatusInternalServerError, "db error")
			return
		} else {
			if err := h.DB.Model(&models.TeamInvoiceLine{}).Where("id = ?", line.ID).Updates(map[string]any{
				"service_tier":                 lastServiceTier,
				"description":                  lineDescription,
				"approved_session_seconds":     approvedSessionSeconds,
				"approved_video_bonus_seconds": approvedVideoBonusSeconds,
				"compensated_hours":            compensatedHours,
				"target_hours":                 targetHours,
				"minimum_videos":               minimumVideos,
				"hours_ratio":                  hoursRatio,
				"video_ratio":                  videoRatio,
				"suggested_ratio":              suggestedRatio,
				"full_tier_amount":             fullTierAmount,
				"suggested_prorated_amount":    suggestedProratedAmount,
				"manager_final_amount":         total,
				"project_deliverable_amount":   projectDeliverableAmount,
				"total_amount":                 total,
			}).Error; err != nil {
				respondError(c, http.StatusInternalServerError, "could not update invoice line")
				return
			}
		}

		approvedCount++
		h.createCompNotification(cm.UserID, models.NotificationTypeCompManagerApproved, "Invoice draft approved", "Your compensation draft is approved and ready for your acceptance.", "/activity/feed", actorID)
	}

	if err := h.DB.Model(&models.TeamCompensationCycle{}).Where("id = ?", cycle.ID).Update("status", models.TeamCompensationCycleStatusManagerApproved).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "could not update cycle")
		return
	}
	h.notifyTeamManagers(teamID, models.NotificationTypeCompCycleReady, "Cycle ready", "A compensation cycle has been prepared for review.", "/activity/feed", actorID)

	c.JSON(http.StatusOK, gin.H{
		"teamId":        teamID,
		"cycleStart":    req.CycleStart,
		"approvedCount": approvedCount,
		"summary":       payload["summary"],
	})
}

// ListCompensationInvoices lists cycle invoices (manager sees all; members see own).
// GET /teams/:teamId/invoices?cycleStart=YYYY-MM-DD
func (h *Handler) ListCompensationInvoices(c *gin.Context) {
	teamID := c.Param("teamId")
	selectedTeamID := c.GetString("team.id")
	if selectedTeamID != "" && selectedTeamID != teamID {
		respondError(c, http.StatusForbidden, "forbidden")
		return
	}

	userID := currentUserID(c)
	isManager := h.requireTeamOwnerOrAdminNoReply(c, teamID)
	cycleStart := strings.TrimSpace(c.Query("cycleStart"))
	search := strings.ToLower(strings.TrimSpace(c.Query("q")))

	q := h.DB.Model(&models.TeamInvoiceDraft{}).Where("team_id = ?", teamID)
	if cycleStart != "" {
		q = q.Where("cycle_start = ?", cycleStart)
	}
	if !isManager {
		q = q.Where("user_id = ?", userID)
	}
	var invoices []models.TeamInvoiceDraft
	if err := q.Order("created_at DESC").Find(&invoices).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}
	if search != "" && len(invoices) > 0 {
		userIDs := make([]string, 0, len(invoices))
		seen := make(map[string]struct{}, len(invoices))
		for _, inv := range invoices {
			if _, ok := seen[inv.UserID]; ok {
				continue
			}
			seen[inv.UserID] = struct{}{}
			userIDs = append(userIDs, inv.UserID)
		}
		type userLite struct {
			UserID string
			Name   string
			Email  string
		}
		var users []userLite
		_ = h.DB.Model(&models.TeamMember{}).
			Select("user_id, name, email").
			Where("team_id = ? AND user_id IN ?", teamID, userIDs).
			Scan(&users).Error
		metaByUser := map[string]userLite{}
		for _, u := range users {
			metaByUser[u.UserID] = u
		}

		filtered := make([]models.TeamInvoiceDraft, 0, len(invoices))
		for _, inv := range invoices {
			meta := metaByUser[inv.UserID]
			if strings.Contains(strings.ToLower(inv.ID), search) ||
				strings.Contains(strings.ToLower(inv.UserID), search) ||
				strings.Contains(strings.ToLower(meta.Name), search) ||
				strings.Contains(strings.ToLower(meta.Email), search) {
				filtered = append(filtered, inv)
			}
		}
		invoices = filtered
	}
	ids := make([]string, 0, len(invoices))
	for _, inv := range invoices {
		ids = append(ids, inv.ID)
	}
	linesByInvoice := make(map[string][]models.TeamInvoiceLine, len(ids))
	if len(ids) > 0 {
		var lines []models.TeamInvoiceLine
		if err := h.DB.Where("invoice_id IN ?", ids).Find(&lines).Error; err != nil {
			respondError(c, http.StatusInternalServerError, "db error")
			return
		}
		for _, line := range lines {
			linesByInvoice[line.InvoiceID] = append(linesByInvoice[line.InvoiceID], line)
		}
	}

	items := make([]gin.H, 0, len(invoices))
	for _, inv := range invoices {
		items = append(items, gin.H{
			"invoice": inv,
			"lines":   linesByInvoice[inv.ID],
		})
	}
	c.JSON(http.StatusOK, gin.H{"items": items})
}

func (h *Handler) requireTeamOwnerOrAdminNoReply(c *gin.Context, teamID string) bool {
	uid := currentUserID(c)
	if uid == "" {
		return false
	}
	var count int64
	email := strings.TrimSpace(c.GetString("user.email"))
	q := h.DB.Model(&models.TeamMember{}).
		Where("team_id = ? AND LOWER(role) IN ?", teamID, []string{"owner", "admin"})
	if email != "" {
		q = q.Where("(user_id = ? OR email = ?)", uid, email)
	} else {
		q = q.Where("user_id = ?", uid)
	}
	_ = q.Count(&count).Error
	return count > 0
}

// AcceptCompensationInvoice allows a contractor to accept their manager-approved invoice.
// POST /teams/:teamId/invoices/:invoiceId/accept
func (h *Handler) AcceptCompensationInvoice(c *gin.Context) {
	teamID := c.Param("teamId")
	invoiceID := c.Param("invoiceId")
	selectedTeamID := c.GetString("team.id")
	if selectedTeamID != "" && selectedTeamID != teamID {
		respondError(c, http.StatusForbidden, "forbidden")
		return
	}
	userID := currentUserID(c)
	if strings.TrimSpace(userID) == "" {
		respondError(c, http.StatusUnauthorized, "missing user")
		return
	}

	var invoice models.TeamInvoiceDraft
	if err := h.DB.Where("id = ? AND team_id = ?", invoiceID, teamID).First(&invoice).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			respondError(c, http.StatusNotFound, "invoice not found")
		} else {
			respondError(c, http.StatusInternalServerError, "db error")
		}
		return
	}
	if invoice.UserID != userID {
		respondError(c, http.StatusForbidden, "forbidden")
		return
	}
	if invoice.Status != models.TeamInvoiceStatusManagerApproved {
		respondError(c, http.StatusBadRequest, "invoice is not manager-approved")
		return
	}

	now := time.Now()
	if err := h.DB.Model(&models.TeamInvoiceDraft{}).Where("id = ?", invoice.ID).Updates(map[string]any{
		"status":         models.TeamInvoiceStatusContractorAccepted,
		"accepted_by_id": userID,
		"accepted_at":    now,
	}).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "could not accept invoice")
		return
	}

	var remaining int64
	_ = h.DB.Model(&models.TeamInvoiceDraft{}).
		Where("cycle_id = ? AND status <> ?", invoice.CycleID, models.TeamInvoiceStatusContractorAccepted).
		Count(&remaining).Error
	if remaining == 0 {
		_ = h.DB.Model(&models.TeamCompensationCycle{}).Where("id = ?", invoice.CycleID).Update("status", models.TeamCompensationCycleStatusContractorAccepted).Error
	}

	h.notifyTeamManagers(teamID, models.NotificationTypeCompContractorAccepted, "Invoice accepted", "A contractor accepted their compensation invoice draft.", "/activity/feed", userID)
	c.Status(http.StatusNoContent)
}

// UpsertProjectTierDeliverable creates a project-tier deliverable entry.
// POST /teams/:teamId/compensation/project-deliverables
func (h *Handler) UpsertProjectTierDeliverable(c *gin.Context) {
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
		ID           *uint   `json:"id"`
		UserID       string  `json:"userId"`
		CycleStart   string  `json:"cycleStart"`
		Title        string  `json:"title"`
		Description  *string `json:"description"`
		FixedFee     float64 `json:"fixedFee"`
		CurrencyCode *string `json:"currencyCode"`
		Status       *string `json:"status"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		respondError(c, http.StatusBadRequest, "invalid request")
		return
	}
	req.UserID = strings.TrimSpace(req.UserID)
	req.CycleStart = strings.TrimSpace(req.CycleStart)
	req.Title = strings.TrimSpace(req.Title)
	if req.UserID == "" || req.CycleStart == "" || req.Title == "" {
		respondError(c, http.StatusBadRequest, "userId, cycleStart and title are required")
		return
	}
	if req.FixedFee < 0 {
		respondError(c, http.StatusBadRequest, "fixedFee must be >= 0")
		return
	}
	if _, _, _, err := cycleWindow(req.CycleStart); err != nil {
		respondError(c, http.StatusBadRequest, "invalid cycleStart")
		return
	}
	settings, err := h.getOrCreateCompensationSettings(teamID)
	if err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}
	currency := settings.CurrencyCode
	if req.CurrencyCode != nil {
		if code, ok := normalizeCurrencyCode(*req.CurrencyCode); ok {
			currency = code
		} else {
			respondError(c, http.StatusBadRequest, "invalid currencyCode")
			return
		}
	}
	status := "pending"
	if req.Status != nil {
		status = strings.ToLower(strings.TrimSpace(*req.Status))
	}
	if status != "pending" && status != "accepted" && status != "rejected" {
		respondError(c, http.StatusBadRequest, "status must be pending|accepted|rejected")
		return
	}

	var item models.TeamProjectTierDeliverable
	if req.ID != nil && *req.ID > 0 {
		if err := h.DB.Where("id = ? AND team_id = ?", *req.ID, teamID).First(&item).Error; err != nil {
			respondError(c, http.StatusNotFound, "deliverable not found")
			return
		}
	} else {
		item = models.TeamProjectTierDeliverable{
			TeamID: teamID,
			UserID: req.UserID,
		}
	}

	item.UserID = req.UserID
	item.CycleStart = req.CycleStart
	item.Title = req.Title
	item.Description = req.Description
	item.FixedFee = req.FixedFee
	item.CurrencyCode = currency
	item.Status = status
	if status == "accepted" {
		actor := currentUserID(c)
		item.AcceptedByID = &actor
		now := time.Now()
		item.AcceptedAt = &now
	} else {
		item.AcceptedByID = nil
		item.AcceptedAt = nil
	}

	if item.ID == 0 {
		if err := h.DB.Create(&item).Error; err != nil {
			respondError(c, http.StatusInternalServerError, "could not create deliverable")
			return
		}
	} else {
		if err := h.DB.Save(&item).Error; err != nil {
			respondError(c, http.StatusInternalServerError, "could not update deliverable")
			return
		}
	}
	c.JSON(http.StatusOK, item)
}

// GetProjectTierDeliverables lists project-tier deliverables for a cycle.
// GET /teams/:teamId/compensation/project-deliverables?cycleStart=YYYY-MM-DD
func (h *Handler) GetProjectTierDeliverables(c *gin.Context) {
	teamID := c.Param("teamId")
	selectedTeamID := c.GetString("team.id")
	if selectedTeamID != "" && selectedTeamID != teamID {
		respondError(c, http.StatusForbidden, "forbidden")
		return
	}
	if !h.requireTeamOwnerOrAdmin(c, teamID) {
		return
	}
	cycleStart := strings.TrimSpace(c.Query("cycleStart"))
	q := h.DB.Where("team_id = ?", teamID)
	if cycleStart != "" {
		q = q.Where("cycle_start = ?", cycleStart)
	}
	var items []models.TeamProjectTierDeliverable
	if err := q.Order("created_at DESC").Find(&items).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}
	c.JSON(http.StatusOK, gin.H{"items": items})
}

// CreateTierRescopeLog records basic re-scoping logs.
// POST /teams/:teamId/compensation/rescope-logs
func (h *Handler) CreateTierRescopeLog(c *gin.Context) {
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
		UserID   string  `json:"userId"`
		FromTier *string `json:"fromTier"`
		ToTier   *string `json:"toTier"`
		Action   string  `json:"action"`
		Reason   *string `json:"reason"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		respondError(c, http.StatusBadRequest, "invalid request")
		return
	}
	req.UserID = strings.TrimSpace(req.UserID)
	if req.UserID == "" {
		respondError(c, http.StatusBadRequest, "userId is required")
		return
	}
	action := strings.ToLower(strings.TrimSpace(req.Action))
	if action == "" {
		action = "proposed"
	}
	item := models.TeamTierRescopeLog{
		TeamID:       teamID,
		UserID:       req.UserID,
		FromTier:     req.FromTier,
		ToTier:       req.ToTier,
		Action:       action,
		Reason:       req.Reason,
		ProposedByID: currentUserID(c),
	}
	if err := h.DB.Create(&item).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}
	c.JSON(http.StatusCreated, item)
}

// ListTierRescopeLogs returns re-scoping logs.
// GET /teams/:teamId/compensation/rescope-logs
func (h *Handler) ListTierRescopeLogs(c *gin.Context) {
	teamID := c.Param("teamId")
	selectedTeamID := c.GetString("team.id")
	if selectedTeamID != "" && selectedTeamID != teamID {
		respondError(c, http.StatusForbidden, "forbidden")
		return
	}
	if !h.requireTeamOwnerOrAdmin(c, teamID) {
		return
	}
	var items []models.TeamTierRescopeLog
	if err := h.DB.Where("team_id = ?", teamID).Order("created_at DESC").Limit(200).Find(&items).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}
	c.JSON(http.StatusOK, gin.H{"items": items})
}

func formatHours(seconds int64) float64 {
	return float64(seconds) / 3600
}

func finalAmountOrDefault(member weeklyCompensationMember) float64 {
	if member.ManagerFinalAmount != nil {
		return *member.ManagerFinalAmount
	}
	return member.ManagerDefaultAmount
}

func summarizeCycleMembers(members []weeklyCompensationMember) gin.H {
	summary := gin.H{
		"memberCount":                len(members),
		"totalApprovedSessionHours":  0.0,
		"totalApprovedVideoHours":    0.0,
		"totalCompensatedHours":      0.0,
		"totalFullTierAmount":        0.0,
		"totalSuggestedAmount":       0.0,
		"totalManagerDefaultAmount":  0.0,
		"totalManagerFinalAmount":    0.0,
		"totalVarianceAmount":        0.0,
		"totalApprovedVideos":        0,
		"totalAcceptedDeliverables":  0,
		"invoiceEligibleMemberCount": 0,
	}
	for _, member := range members {
		summary["totalApprovedSessionHours"] = summary["totalApprovedSessionHours"].(float64) + formatHours(member.ApprovedSessionSeconds)
		summary["totalApprovedVideoHours"] = summary["totalApprovedVideoHours"].(float64) + formatHours(member.ApprovedVideoBonusSeconds)
		if member.CompensatedHours != nil {
			summary["totalCompensatedHours"] = summary["totalCompensatedHours"].(float64) + *member.CompensatedHours
		}
		summary["totalFullTierAmount"] = summary["totalFullTierAmount"].(float64) + member.FullTierAmount
		summary["totalSuggestedAmount"] = summary["totalSuggestedAmount"].(float64) + member.SuggestedProratedAmount
		summary["totalManagerDefaultAmount"] = summary["totalManagerDefaultAmount"].(float64) + member.ManagerDefaultAmount
		summary["totalManagerFinalAmount"] = summary["totalManagerFinalAmount"].(float64) + finalAmountOrDefault(member)
		summary["totalVarianceAmount"] = summary["totalVarianceAmount"].(float64) + member.VarianceAmount
		summary["totalApprovedVideos"] = summary["totalApprovedVideos"].(int) + member.ApprovedVideoSummaries
		summary["totalAcceptedDeliverables"] = summary["totalAcceptedDeliverables"].(int) + member.InferredAcceptedDeliverables
		if member.InvoiceGenerationEligible {
			summary["invoiceEligibleMemberCount"] = summary["invoiceEligibleMemberCount"].(int) + 1
		}
	}
	return summary
}

func renderInvoiceCSV(invoice models.TeamInvoiceDraft, memberName, memberEmail string, lines []models.TeamInvoiceLine) ([]byte, error) {
	buf := &bytes.Buffer{}
	writer := csv.NewWriter(buf)
	defer writer.Flush()

	header := []string{
		"invoiceId",
		"teamId",
		"userId",
		"name",
		"email",
		"paySchedule",
		"cycleStart",
		"cycleEnd",
		"invoiceStatus",
		"currencyCode",
		"lineDescription",
		"serviceTier",
		"approvedSessionHours",
		"approvedVideoBonusHours",
		"compensatedHours",
		"targetHours",
		"minimumVideos",
		"hoursRatio",
		"videoRatio",
		"suggestedRatio",
		"fullTierAmount",
		"suggestedProratedAmount",
		"managerFinalAmount",
		"projectDeliverableAmount",
		"lineTotalAmount",
		"invoiceTotalAmount",
	}
	if err := writer.Write(header); err != nil {
		return nil, err
	}
	for _, line := range lines {
		row := []string{
			invoice.ID,
			invoice.TeamID,
			invoice.UserID,
			memberName,
			memberEmail,
			invoice.PaySchedule,
			invoice.CycleStart,
			invoice.CycleEnd,
			string(invoice.Status),
			invoice.CurrencyCode,
			line.Description,
			line.ServiceTier,
			fmt.Sprintf("%.2f", formatHours(line.ApprovedSessionSeconds)),
			fmt.Sprintf("%.2f", formatHours(line.ApprovedVideoBonusSeconds)),
			fmt.Sprintf("%.2f", line.CompensatedHours),
			fmt.Sprintf("%.2f", line.TargetHours),
			strconv.Itoa(line.MinimumVideos),
			fmt.Sprintf("%.4f", line.HoursRatio),
			fmt.Sprintf("%.4f", line.VideoRatio),
			fmt.Sprintf("%.4f", line.SuggestedRatio),
			fmt.Sprintf("%.2f", line.FullTierAmount),
			fmt.Sprintf("%.2f", line.SuggestedProratedAmount),
			fmt.Sprintf("%.2f", line.ManagerFinalAmount),
			fmt.Sprintf("%.2f", line.ProjectDeliverableAmount),
			fmt.Sprintf("%.2f", line.TotalAmount),
			fmt.Sprintf("%.2f", invoice.TotalAmount),
		}
		if err := writer.Write(row); err != nil {
			return nil, err
		}
	}
	writer.Flush()
	return buf.Bytes(), writer.Error()
}

// renderInvoicePDF produces a branded compensation invoice. teamName is shown
// on the cover and running header; logoBytes may be nil.
func renderInvoicePDF(invoice models.TeamInvoiceDraft, memberName, memberEmail, teamName string, lines []models.TeamInvoiceLine, logoBytes []byte, logoContentType string) ([]byte, error) {
	brand := strings.TrimSpace(teamName)
	if brand == "" {
		brand = invoice.TeamID
	}
	doc := pdfstyle.New("Compensation Invoice", brand)
	doc.SetLogo(logoBytes, logoContentType)

	doc.AddPage()
	subtitle := memberName
	if strings.TrimSpace(memberEmail) != "" {
		subtitle = fmt.Sprintf("%s · %s", memberName, memberEmail)
	}
	doc.Cover(
		"Compensation Invoice",
		subtitle,
		[]pdfstyle.KV{
			{Label: "Invoice", Value: invoice.ID},
			{Label: "Cycle", Value: fmt.Sprintf("%s → %s", invoice.CycleStart, invoice.CycleEnd)},
			{Label: "Pay schedule", Value: invoice.PaySchedule},
			{Label: "Status", Value: strings.ToUpper(string(invoice.Status))},
			{Label: "Currency", Value: invoice.CurrencyCode},
			{Label: "Total", Value: pdfstyle.FormatCurrency(invoice.CurrencyCode, invoice.TotalAmount)},
		},
	)

	doc.SectionTitle("Line items")

	rows := make([][]string, 0, len(lines))
	var totalSessionH, totalVideoH, totalCompH, totalAmount float64
	for _, line := range lines {
		sessionH := formatHours(line.ApprovedSessionSeconds)
		videoH := formatHours(line.ApprovedVideoBonusSeconds)
		totalSessionH += sessionH
		totalVideoH += videoH
		totalCompH += line.CompensatedHours
		totalAmount += line.TotalAmount
		rows = append(rows, []string{
			line.Description,
			line.ServiceTier,
			pdfstyle.FormatHours(sessionH),
			pdfstyle.FormatHours(videoH),
			pdfstyle.FormatHours(line.CompensatedHours),
			pdfstyle.FormatPercent(line.SuggestedRatio),
			pdfstyle.FormatCurrency(invoice.CurrencyCode, line.ManagerFinalAmount),
			pdfstyle.FormatCurrency(invoice.CurrencyCode, line.TotalAmount),
		})
	}
	if len(rows) == 0 {
		rows = append(rows, []string{"No line items", "—", "—", "—", "—", "—", "—", pdfstyle.FormatCurrency(invoice.CurrencyCode, 0)})
	}

	doc.Table(pdfstyle.TableConfig{
		Columns: []pdfstyle.Column{
			{Header: "Description", Width: 48, MaxChars: 28},
			{Header: "Tier", Width: 14, MaxChars: 8, Align: pdfstyle.AlignCenter},
			{Header: "Session h", Width: 20, Align: pdfstyle.AlignRight},
			{Header: "Video h", Width: 18, Align: pdfstyle.AlignRight},
			{Header: "Comp h", Width: 18, Align: pdfstyle.AlignRight},
			{Header: "Ratio", Width: 14, Align: pdfstyle.AlignRight},
			{Header: "Amount", Width: 22, Align: pdfstyle.AlignRight},
			{Header: "Total", Width: 20, Align: pdfstyle.AlignRight},
		},
		Rows: rows,
		Footer: []string{
			fmt.Sprintf("%d line%s", len(lines), plural(len(lines))),
			"",
			pdfstyle.FormatHours(totalSessionH),
			pdfstyle.FormatHours(totalVideoH),
			pdfstyle.FormatHours(totalCompH),
			"",
			"",
			pdfstyle.FormatCurrency(invoice.CurrencyCode, totalAmount),
		},
	})

	return doc.Bytes()
}

func plural(n int) string {
	if n == 1 {
		return ""
	}
	return "s"
}

func renderCycleFinancialCSV(teamID, cycleStart, cycleEnd string, members []weeklyCompensationMember) ([]byte, error) {
	buf := &bytes.Buffer{}
	writer := csv.NewWriter(buf)
	defer writer.Flush()

	header := []string{
		"teamId",
		"cycleStart",
		"cycleEnd",
		"userId",
		"name",
		"email",
		"serviceTier",
		"paySchedule",
		"status",
		"approvedSessionHours",
		"approvedVideoBonusHours",
		"compensatedHours",
		"targetHours",
		"minimumVideos",
		"approvedVideoSummaries",
		"hoursRatio",
		"videoRatio",
		"suggestedRatio",
		"fullTierAmount",
		"suggestedProratedAmount",
		"managerDefaultAmount",
		"managerFinalAmount",
		"varianceAmount",
		"projectDeliverableAmount",
		"invoiceGenerationEligible",
		"inferredAcceptedDeliverables",
		"decisionReason",
	}
	if err := writer.Write(header); err != nil {
		return nil, err
	}
	for _, member := range members {
		targetHours := ""
		if member.TargetHours != nil {
			targetHours = fmt.Sprintf("%.2f", *member.TargetHours)
		}
		compensatedHours := ""
		if member.CompensatedHours != nil {
			compensatedHours = fmt.Sprintf("%.2f", *member.CompensatedHours)
		}
		hoursRatio := ""
		if member.HoursRatio != nil {
			hoursRatio = fmt.Sprintf("%.4f", *member.HoursRatio)
		}
		videoRatio := ""
		if member.VideoRatio != nil {
			videoRatio = fmt.Sprintf("%.4f", *member.VideoRatio)
		}
		suggestedRatio := ""
		if member.SuggestedRatio != nil {
			suggestedRatio = fmt.Sprintf("%.4f", *member.SuggestedRatio)
		}
		paySchedule := ""
		if member.PaySchedule != nil {
			paySchedule = *member.PaySchedule
		}
		serviceTier := ""
		if member.ServiceTier != nil {
			serviceTier = *member.ServiceTier
		}
		decisionReason := ""
		if member.DecisionReason != nil {
			decisionReason = strings.TrimSpace(*member.DecisionReason)
		}
		row := []string{
			teamID,
			cycleStart,
			cycleEnd,
			member.UserID,
			member.Name,
			member.Email,
			serviceTier,
			paySchedule,
			member.Status,
			fmt.Sprintf("%.2f", formatHours(member.ApprovedSessionSeconds)),
			fmt.Sprintf("%.2f", formatHours(member.ApprovedVideoBonusSeconds)),
			compensatedHours,
			targetHours,
			strconv.Itoa(member.MinimumVideos),
			strconv.Itoa(member.ApprovedVideoSummaries),
			hoursRatio,
			videoRatio,
			suggestedRatio,
			fmt.Sprintf("%.2f", member.FullTierAmount),
			fmt.Sprintf("%.2f", member.SuggestedProratedAmount),
			fmt.Sprintf("%.2f", member.ManagerDefaultAmount),
			fmt.Sprintf("%.2f", finalAmountOrDefault(member)),
			fmt.Sprintf("%.2f", member.VarianceAmount),
			fmt.Sprintf("%.2f", member.ProjectDeliverableAmount),
			strconv.FormatBool(member.InvoiceGenerationEligible),
			strconv.Itoa(member.InferredAcceptedDeliverables),
			decisionReason,
		}
		if err := writer.Write(row); err != nil {
			return nil, err
		}
	}
	writer.Flush()
	return buf.Bytes(), writer.Error()
}

// renderCycleFinancialPDF produces a branded cycle-wide financial report.
// teamName is shown on the cover; logoBytes may be nil.
func renderCycleFinancialPDF(teamID, teamName, cycleStart, cycleEnd, currencyCode string, managerView bool, members []weeklyCompensationMember, logoBytes []byte, logoContentType string) ([]byte, error) {
	brand := strings.TrimSpace(teamName)
	if brand == "" {
		brand = teamID
	}
	doc := pdfstyle.New("Cycle Financial Report", brand)
	doc.SetLogo(logoBytes, logoContentType)

	scope := "Member view"
	if managerView {
		scope = "Manager view"
	}
	summary := summarizeCycleMembers(members)

	doc.AddPage()
	doc.Cover(
		"Cycle Financial Report",
		brand,
		[]pdfstyle.KV{
			{Label: "Cycle", Value: fmt.Sprintf("%s → %s", cycleStart, cycleEnd)},
			{Label: "Scope", Value: scope},
			{Label: "Currency", Value: currencyCode},
		},
	)

	// KPI grid
	doc.SectionTitle("Summary")
	doc.KeyValueGrid([]pdfstyle.KV{
		{Label: "Members", Value: fmt.Sprintf("%v", summary["memberCount"])},
		{Label: "Invoice eligible", Value: fmt.Sprintf("%v", summary["invoiceEligibleMemberCount"])},
		{Label: "Approved videos", Value: fmt.Sprintf("%v", summary["totalApprovedVideos"])},
		{Label: "Session hours", Value: pdfstyle.FormatHours(asFloat(summary["totalApprovedSessionHours"]))},
		{Label: "Video hours", Value: pdfstyle.FormatHours(asFloat(summary["totalApprovedVideoHours"]))},
		{Label: "Compensated hours", Value: pdfstyle.FormatHours(asFloat(summary["totalCompensatedHours"]))},
		{Label: "Full tier total", Value: pdfstyle.FormatCurrency(currencyCode, asFloat(summary["totalFullTierAmount"]))},
		{Label: "Suggested total", Value: pdfstyle.FormatCurrency(currencyCode, asFloat(summary["totalSuggestedAmount"]))},
		{Label: "Manager final total", Value: pdfstyle.FormatCurrency(currencyCode, asFloat(summary["totalManagerFinalAmount"]))},
		{Label: "Manager default total", Value: pdfstyle.FormatCurrency(currencyCode, asFloat(summary["totalManagerDefaultAmount"]))},
		{Label: "Variance total", Value: pdfstyle.FormatCurrency(currencyCode, asFloat(summary["totalVarianceAmount"]))},
		{Label: "Accepted deliverables", Value: fmt.Sprintf("%v", summary["totalAcceptedDeliverables"])},
	}, 3)

	// Per-member payout breakdown table
	doc.SectionTitle("Per-member payouts")
	memberRows := make([][]string, 0, len(members))
	var totalFinal float64
	for _, member := range members {
		tier := "—"
		if member.ServiceTier != nil && strings.TrimSpace(*member.ServiceTier) != "" {
			tier = strings.TrimSpace(*member.ServiceTier)
		}
		ratioStr := "—"
		if member.SuggestedRatio != nil {
			ratioStr = pdfstyle.FormatPercent(*member.SuggestedRatio)
		}
		compHours := 0.0
		if member.CompensatedHours != nil {
			compHours = *member.CompensatedHours
		}
		final := finalAmountOrDefault(member)
		totalFinal += final
		memberRows = append(memberRows, []string{
			member.Name,
			tier,
			member.Status,
			pdfstyle.FormatHours(compHours),
			ratioStr,
			pdfstyle.FormatCurrency(member.CurrencyCode, member.SuggestedProratedAmount),
			pdfstyle.FormatCurrency(member.CurrencyCode, final),
		})
	}
	if len(memberRows) == 0 {
		memberRows = append(memberRows, []string{"—", "—", "No members", "—", "—", "—", "—"})
	}
	doc.Table(pdfstyle.TableConfig{
		Columns: []pdfstyle.Column{
			{Header: "Member", Width: 44, MaxChars: 26},
			{Header: "Tier", Width: 14, Align: pdfstyle.AlignCenter},
			{Header: "Status", Width: 24, MaxChars: 14},
			{Header: "Comp h", Width: 20, Align: pdfstyle.AlignRight},
			{Header: "Ratio", Width: 16, Align: pdfstyle.AlignRight},
			{Header: "Suggested", Width: 26, Align: pdfstyle.AlignRight},
			{Header: "Final", Width: 30, Align: pdfstyle.AlignRight},
		},
		Rows: memberRows,
		Footer: []string{
			fmt.Sprintf("%d member%s", len(members), plural(len(members))),
			"", "", "", "", "Total",
			pdfstyle.FormatCurrency(currencyCode, totalFinal),
		},
	})

	// Per-member detail pages
	for _, member := range members {
		doc.AddPage()

		tier := "unset"
		if member.ServiceTier != nil && strings.TrimSpace(*member.ServiceTier) != "" {
			tier = strings.TrimSpace(*member.ServiceTier)
		}
		paySchedule := "biweekly"
		if member.PaySchedule != nil && strings.TrimSpace(*member.PaySchedule) != "" {
			paySchedule = strings.TrimSpace(*member.PaySchedule)
		}
		eligible := "No"
		if member.InvoiceGenerationEligible {
			eligible = "Yes"
		}
		doc.Cover(
			member.Name,
			member.Email,
			[]pdfstyle.KV{
				{Label: "Tier", Value: tier},
				{Label: "Pay schedule", Value: paySchedule},
				{Label: "Status", Value: member.Status},
				{Label: "Invoice eligible", Value: eligible},
				{Label: "Currency", Value: member.CurrencyCode},
			},
		)

		targetHours := 0.0
		if member.TargetHours != nil {
			targetHours = *member.TargetHours
		}
		compensatedHours := 0.0
		if member.CompensatedHours != nil {
			compensatedHours = *member.CompensatedHours
		}
		hoursRatio := 0.0
		if member.HoursRatio != nil {
			hoursRatio = *member.HoursRatio
		}
		suggestedRatio := 0.0
		if member.SuggestedRatio != nil {
			suggestedRatio = *member.SuggestedRatio
		}

		doc.SectionTitle("Allocation & ratios")
		doc.KeyValueGrid([]pdfstyle.KV{
			{Label: "Session hours", Value: pdfstyle.FormatHours(formatHours(member.ApprovedSessionSeconds))},
			{Label: "Video hours", Value: pdfstyle.FormatHours(formatHours(member.ApprovedVideoBonusSeconds))},
			{Label: "Compensated", Value: pdfstyle.FormatHours(compensatedHours)},
			{Label: "Target", Value: pdfstyle.FormatHours(targetHours)},
			{Label: "Hours ratio", Value: pdfstyle.FormatPercent(hoursRatio)},
			{Label: "Suggested ratio", Value: pdfstyle.FormatPercent(suggestedRatio)},
			{Label: "Approved videos", Value: fmt.Sprintf("%d", member.ApprovedVideoSummaries)},
			{Label: "Legacy video target", Value: fmt.Sprintf("%d", member.MinimumVideos)},
			{Label: "Accepted deliverables", Value: fmt.Sprintf("%d", member.InferredAcceptedDeliverables)},
		}, 3)

		doc.SectionTitle("Payout components")
		managerFinal := finalAmountOrDefault(member)
		doc.Table(pdfstyle.TableConfig{
			Columns: []pdfstyle.Column{
				{Header: "Component", Width: 100, MaxChars: 60},
				{Header: "Amount", Width: 64, Align: pdfstyle.AlignRight},
			},
			Rows: [][]string{
				{"Full tier amount", pdfstyle.FormatCurrency(member.CurrencyCode, member.FullTierAmount)},
				{"Suggested prorated amount", pdfstyle.FormatCurrency(member.CurrencyCode, member.SuggestedProratedAmount)},
				{"Manager default amount", pdfstyle.FormatCurrency(member.CurrencyCode, member.ManagerDefaultAmount)},
				{"Manager final amount", pdfstyle.FormatCurrency(member.CurrencyCode, managerFinal)},
				{"Variance amount", pdfstyle.FormatCurrency(member.CurrencyCode, member.VarianceAmount)},
				{"Project deliverable amount", pdfstyle.FormatCurrency(member.CurrencyCode, member.ProjectDeliverableAmount)},
			},
		})

		if member.DecisionReason != nil && strings.TrimSpace(*member.DecisionReason) != "" {
			doc.Callout("Decision reason", strings.TrimSpace(*member.DecisionReason), pdfstyle.ToneInfo)
		}
	}

	return doc.Bytes()
}

// ExportCompensationInvoice exports invoice detail as PDF or CSV.
// GET /teams/:teamId/invoices/:invoiceId/export?format=pdf|csv
func (h *Handler) ExportCompensationInvoice(c *gin.Context) {
	teamID := c.Param("teamId")
	invoiceID := strings.TrimSpace(c.Param("invoiceId"))
	selectedTeamID := c.GetString("team.id")
	if selectedTeamID != "" && selectedTeamID != teamID {
		respondError(c, http.StatusForbidden, "forbidden")
		return
	}
	if invoiceID == "" {
		respondError(c, http.StatusBadRequest, "invoiceId is required")
		return
	}

	var invoice models.TeamInvoiceDraft
	if err := h.DB.Where("id = ? AND team_id = ?", invoiceID, teamID).First(&invoice).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			respondError(c, http.StatusNotFound, "invoice not found")
			return
		}
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}

	uid := currentUserID(c)
	isManager := config.IsSuperAdmin(uid) || h.requireTeamOwnerOrAdminNoReply(c, teamID)
	if !isManager && strings.TrimSpace(invoice.UserID) != strings.TrimSpace(uid) {
		respondError(c, http.StatusForbidden, "forbidden")
		return
	}

	var lines []models.TeamInvoiceLine
	if err := h.DB.Where("invoice_id = ?", invoice.ID).Order("id ASC").Find(&lines).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}

	memberName := invoice.UserID
	memberEmail := ""
	var member models.TeamMember
	if err := h.DB.Where("team_id = ? AND user_id = ?", teamID, invoice.UserID).First(&member).Error; err == nil {
		if strings.TrimSpace(member.Name) != "" {
			memberName = strings.TrimSpace(member.Name)
		}
		memberEmail = strings.TrimSpace(member.Email)
	}

	format := strings.ToLower(strings.TrimSpace(c.DefaultQuery("format", "pdf")))
	switch format {
	case "csv":
		content, err := renderInvoiceCSV(invoice, memberName, memberEmail, lines)
		if err != nil {
			respondError(c, http.StatusInternalServerError, "could not render invoice csv")
			return
		}
		filename := fmt.Sprintf("invoice_%s.csv", invoice.ID)
		c.Header("Content-Type", "text/csv; charset=utf-8")
		c.Header("Content-Disposition", fmt.Sprintf("attachment; filename=%q", filename))
		c.Data(http.StatusOK, "text/csv; charset=utf-8", content)
		return
	case "pdf":
		teamName, logoBytes, logoCT := h.loadTeamBrand(c, teamID)
		content, err := renderInvoicePDF(invoice, memberName, memberEmail, teamName, lines, logoBytes, logoCT)
		if err != nil {
			respondError(c, http.StatusInternalServerError, "could not render invoice pdf")
			return
		}
		filename := fmt.Sprintf("invoice_%s.pdf", invoice.ID)
		c.Header("Content-Type", "application/pdf")
		c.Header("Content-Disposition", fmt.Sprintf("attachment; filename=%q", filename))
		c.Data(http.StatusOK, "application/pdf", content)
		return
	default:
		respondError(c, http.StatusBadRequest, "format must be pdf or csv")
	}
}

// ExportCycleFinancialReport exports payable cycle report as PDF or CSV.
// GET /teams/:teamId/compensation/weekly/financial-report?weekStart=YYYY-MM-DD&format=pdf|csv&q=
func (h *Handler) ExportCycleFinancialReport(c *gin.Context) {
	teamID := c.Param("teamId")
	selectedTeamID := c.GetString("team.id")
	if selectedTeamID != "" && selectedTeamID != teamID {
		respondError(c, http.StatusForbidden, "forbidden")
		return
	}

	weekStart := strings.TrimSpace(c.Query("weekStart"))
	if weekStart == "" {
		respondError(c, http.StatusBadRequest, "weekStart is required")
		return
	}
	if _, _, _, err := cycleWindow(weekStart); err != nil {
		respondError(c, http.StatusBadRequest, "invalid weekStart")
		return
	}
	search := strings.TrimSpace(c.Query("q"))
	uid := currentUserID(c)
	if uid == "" {
		respondError(c, http.StatusUnauthorized, "missing user")
		return
	}
	userEmail := strings.TrimSpace(c.GetString("user.email"))
	isManager := config.IsSuperAdmin(uid) || h.requireTeamOwnerOrAdminNoReply(c, teamID)
	if !isManager {
		var memberCount int64
		q := h.DB.Model(&models.TeamMember{}).Where("team_id = ?", teamID)
		if userEmail != "" {
			q = q.Where("(user_id = ? OR email = ?)", uid, userEmail)
		} else {
			q = q.Where("user_id = ?", uid)
		}
		if err := q.Count(&memberCount).Error; err != nil {
			respondError(c, http.StatusInternalServerError, "db error")
			return
		}
		if memberCount == 0 {
			respondError(c, http.StatusForbidden, "forbidden")
			return
		}
	}

	serverSearch := search
	if !isManager {
		serverSearch = ""
	}
	payload, err := h.buildWeeklyCompensation(teamID, weekStart, serverSearch)
	if err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}
	members, ok := payload["members"].([]weeklyCompensationMember)
	if !ok {
		respondError(c, http.StatusInternalServerError, "invalid report payload")
		return
	}
	cycleEnd, _ := payload["cycleEnd"].(string)
	settings, _ := payload["settings"].(models.TeamCompensationSettings)

	if !isManager {
		filtered := make([]weeklyCompensationMember, 0, 1)
		for _, member := range members {
			if member.UserID == uid {
				filtered = append(filtered, member)
				break
			}
		}
		members = filtered
	}
	sort.SliceStable(members, func(i, j int) bool {
		return strings.ToLower(members[i].Name) < strings.ToLower(members[j].Name)
	})

	format := strings.ToLower(strings.TrimSpace(c.DefaultQuery("format", "pdf")))
	switch format {
	case "csv":
		content, err := renderCycleFinancialCSV(teamID, weekStart, cycleEnd, members)
		if err != nil {
			respondError(c, http.StatusInternalServerError, "could not render cycle report csv")
			return
		}
		filename := fmt.Sprintf("cycle_financial_%s.csv", weekStart)
		c.Header("Content-Type", "text/csv; charset=utf-8")
		c.Header("Content-Disposition", fmt.Sprintf("attachment; filename=%q", filename))
		c.Data(http.StatusOK, "text/csv; charset=utf-8", content)
		return
	case "pdf":
		teamName, logoBytes, logoCT := h.loadTeamBrand(c, teamID)
		content, err := renderCycleFinancialPDF(teamID, teamName, weekStart, cycleEnd, settings.CurrencyCode, isManager, members, logoBytes, logoCT)
		if err != nil {
			respondError(c, http.StatusInternalServerError, "could not render cycle report pdf")
			return
		}
		filename := fmt.Sprintf("cycle_financial_%s.pdf", weekStart)
		c.Header("Content-Type", "application/pdf")
		c.Header("Content-Disposition", fmt.Sprintf("attachment; filename=%q", filename))
		c.Data(http.StatusOK, "application/pdf", content)
		return
	default:
		respondError(c, http.StatusBadRequest, "format must be pdf or csv")
	}
}
