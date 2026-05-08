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

// invoiceDueDays controls the gap between invoice issue and payment due
// date. Aligns with Section 3.2 of the framework agreement (payment within
// 14 days of a correct invoice).
const invoiceDueDays = 14

// formatInvoicePeriodLabel renders a human-readable period for the invoice
// services-rendered table — collapses to a single month when the cycle
// stays inside one month, otherwise shows the date range.
func formatInvoicePeriodLabel(coverageStart, coverageEnd string) string {
	startT, err1 := time.Parse("2006-01-02", strings.TrimSpace(coverageStart))
	endT, err2 := time.Parse("2006-01-02", strings.TrimSpace(coverageEnd))
	if err1 != nil || err2 != nil {
		return coverageStart + " – " + coverageEnd
	}
	if startT.Year() == endT.Year() && startT.Month() == endT.Month() {
		return startT.Format("Jan 2006")
	}
	return startT.Format("Jan 2") + " – " + endT.Format("Jan 2, 2006")
}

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

		// Generate the invoice number + issue/due dates the first time this
		// draft is approved. Idempotent on retry: a draft that already has
		// an InvoiceNumber keeps it.
		issueDate := now
		dueDate := issueDate.AddDate(0, 0, invoiceDueDays)
		periodLabel := formatInvoicePeriodLabel(coverageStart, coverageEnd)

		var invoice models.TeamInvoiceDraft
		err := h.DB.Where("team_id = ? AND cycle_id = ? AND user_id = ?", teamID, cycle.ID, cm.UserID).First(&invoice).Error
		if errors.Is(err, gorm.ErrRecordNotFound) {
			number, allocErr := h.allocateInvoiceNumber(teamID, issueDate)
			if allocErr != nil {
				respondError(c, http.StatusInternalServerError, "could not allocate invoice number")
				return
			}
			invoice = models.TeamInvoiceDraft{
				ID:            uuid.NewString(),
				TeamID:        teamID,
				UserID:        cm.UserID,
				CycleID:       cycle.ID,
				CycleStart:    coverageStart,
				CycleEnd:      coverageEnd,
				PaySchedule:   string(paySchedule),
				Status:        models.TeamInvoiceStatusManagerApproved,
				CurrencyCode:  settings.CurrencyCode,
				TotalAmount:   total,
				InvoiceNumber: &number,
				IssueDate:     &issueDate,
				DueDate:       &dueDate,
				PeriodLabel:   &periodLabel,
				ApprovedByID:  &actorID,
				ApprovedAt:    &now,
			}
			if err := h.DB.Create(&invoice).Error; err != nil {
				respondError(c, http.StatusInternalServerError, "could not create invoice")
				return
			}
		} else if err != nil {
			respondError(c, http.StatusInternalServerError, "db error")
			return
		} else {
			updates := map[string]any{
				"status":         models.TeamInvoiceStatusManagerApproved,
				"cycle_start":    coverageStart,
				"cycle_end":      coverageEnd,
				"pay_schedule":   string(paySchedule),
				"currency_code":  settings.CurrencyCode,
				"total_amount":   total,
				"approved_by_id": actorID,
				"approved_at":    now,
			}
			if invoice.InvoiceNumber == nil || strings.TrimSpace(*invoice.InvoiceNumber) == "" {
				number, allocErr := h.allocateInvoiceNumber(teamID, issueDate)
				if allocErr != nil {
					respondError(c, http.StatusInternalServerError, "could not allocate invoice number")
					return
				}
				updates["invoice_number"] = number
			}
			if invoice.IssueDate == nil {
				updates["issue_date"] = issueDate
			}
			if invoice.DueDate == nil {
				updates["due_date"] = dueDate
			}
			if invoice.PeriodLabel == nil || strings.TrimSpace(*invoice.PeriodLabel) == "" {
				updates["period_label"] = periodLabel
			}
			if err := h.DB.Model(&models.TeamInvoiceDraft{}).Where("id = ?", invoice.ID).Updates(updates).Error; err != nil {
				respondError(c, http.StatusInternalServerError, "could not update invoice")
				return
			}
			// Reload the draft so renderInvoicePDF + downstream logic see the
			// freshly allocated numbering / dates.
			if err := h.DB.Where("id = ?", invoice.ID).First(&invoice).Error; err != nil {
				respondError(c, http.StatusInternalServerError, "db error")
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
// renderInvoicePDF produces the contractor-facing invoice PDF in the layout
// matching the manual template (Invoice #1.pdf): big "INVOICE" heading,
// side-by-side FROM (contractor) / BILL TO (team) blocks, invoice metadata
// row, services-rendered table with subtotal/VAT/total, payment
// instructions, and a signature block.
//
// Contractor + team data come from the User and Team rows; the invoice draft
// supplies the InvoiceNumber, IssueDate, DueDate, PeriodLabel, VAT, and total
// fields populated when the cycle was approved. Falls back to safe
// placeholders when optional fields are nil so the rendered PDF still
// communicates what's missing.
func renderInvoicePDF(invoice models.TeamInvoiceDraft, contractor models.User, team models.Team, lines []models.TeamInvoiceLine, logoBytes []byte, logoContentType string) ([]byte, error) {
	brand := strings.TrimSpace(team.Name)
	if brand == "" {
		brand = invoice.TeamID
	}

	invoiceNumber := "—"
	if invoice.InvoiceNumber != nil && strings.TrimSpace(*invoice.InvoiceNumber) != "" {
		invoiceNumber = *invoice.InvoiceNumber
	}

	doc := pdfstyle.New(fmt.Sprintf("Invoice %s", invoiceNumber), brand)
	doc.SetLogo(logoBytes, logoContentType)
	doc.AddPage()

	pdf := doc.PDF
	pageW, _ := pdf.GetPageSize()
	leftMargin, _, rightMargin, _ := pdf.GetMargins()
	usableW := pageW - leftMargin - rightMargin

	// Heading
	pdf.SetFont("Helvetica", "B", 22)
	pdf.SetTextColor(15, 23, 42)
	pdf.SetXY(leftMargin, pdf.GetY())
	pdf.CellFormat(usableW, 12, "INVOICE", "", 1, "L", false, 0, "")
	pdf.Ln(4)

	// Side-by-side FROM / BILL TO. Each column is half of the usable width.
	colW := usableW / 2
	startY := pdf.GetY()
	from := buildInvoiceFromBlock(contractor)
	to := buildInvoiceToBlock(team)
	endLeftY := drawInvoiceContactBlock(pdf, "FROM", from, leftMargin, startY, colW-4)
	endRightY := drawInvoiceContactBlock(pdf, "BILL TO", to, leftMargin+colW+4, startY, colW-4)
	if endLeftY > endRightY {
		pdf.SetY(endLeftY)
	} else {
		pdf.SetY(endRightY)
	}
	pdf.Ln(6)

	// Invoice metadata row
	doc.Table(pdfstyle.TableConfig{
		Columns: []pdfstyle.Column{
			{Header: "Invoice number", Width: 33, Align: pdfstyle.AlignLeft},
			{Header: "Invoice date", Width: 33, Align: pdfstyle.AlignLeft},
			{Header: "Payment due", Width: 34, Align: pdfstyle.AlignLeft},
		},
		Rows: [][]string{{
			invoiceNumber,
			invoiceFormatDate(invoice.IssueDate),
			invoiceFormatDate(invoice.DueDate),
		}},
	})
	pdf.Ln(2)

	// Services rendered table
	doc.SectionTitle("Services Rendered")
	period := "—"
	if invoice.PeriodLabel != nil && strings.TrimSpace(*invoice.PeriodLabel) != "" {
		period = *invoice.PeriodLabel
	}
	servicesRows := make([][]string, 0, len(lines))
	subtotal := 0.0
	for _, line := range lines {
		desc := line.Description
		if strings.TrimSpace(desc) == "" {
			desc = "Compensation"
		}
		hours := pdfstyle.FormatHours(line.CompensatedHours)
		amount := line.TotalAmount
		subtotal += amount
		servicesRows = append(servicesRows, []string{
			desc,
			period,
			fmt.Sprintf("%s hrs", hours),
			pdfstyle.FormatCurrency(invoice.CurrencyCode, amount),
		})
	}
	if len(servicesRows) == 0 {
		servicesRows = append(servicesRows, []string{
			"No line items recorded for this cycle.",
			period,
			"—",
			pdfstyle.FormatCurrency(invoice.CurrencyCode, 0),
		})
	}

	totalDue := subtotal + invoice.VatAmount
	if invoice.TotalAmount > 0 {
		totalDue = invoice.TotalAmount
	}

	servicesRows = append(servicesRows,
		[]string{"", "", "Subtotal", pdfstyle.FormatCurrency(invoice.CurrencyCode, subtotal)},
		[]string{"", "", "VAT (if applicable)", pdfstyle.FormatCurrency(invoice.CurrencyCode, invoice.VatAmount)},
		[]string{"", "", "Total Due", pdfstyle.FormatCurrency(invoice.CurrencyCode, totalDue)},
	)

	doc.Table(pdfstyle.TableConfig{
		Columns: []pdfstyle.Column{
			{Header: "Description", Width: 48, MaxChars: 36},
			{Header: "Period", Width: 18, Align: pdfstyle.AlignLeft},
			{Header: "Qty / Hrs", Width: 16, Align: pdfstyle.AlignRight},
			{Header: "Amount", Width: 18, Align: pdfstyle.AlignRight},
		},
		Rows: servicesRows,
	})
	pdf.Ln(4)

	// Payment instructions
	doc.SectionTitle("Payment Instructions")
	paymentMethod := defaultStringPtr(contractor.PaymentMethod, "Cryptocurrency (stablecoin)")
	walletAsset := defaultStringPtr(contractor.WalletAsset, "—")
	walletNetwork := defaultStringPtr(contractor.WalletNetwork, "—")
	walletAddress := defaultStringPtr(contractor.WalletAddress, "—")
	doc.Table(pdfstyle.TableConfig{
		Columns: []pdfstyle.Column{
			{Header: "Field", Width: 30, Align: pdfstyle.AlignLeft},
			{Header: "Value", Width: 70, Align: pdfstyle.AlignLeft, MaxChars: 64},
		},
		Rows: [][]string{
			{"Payment Method", paymentMethod},
			{"Asset", walletAsset},
			{"Network", walletNetwork},
			{"Wallet Address", walletAddress},
			{"Amount Payable", fmt.Sprintf(
				"%s — payable in equivalent value of the stablecoin selected above at a 1:1 USD ratio.",
				pdfstyle.FormatCurrency(invoice.CurrencyCode, totalDue),
			)},
		},
	})
	pdf.Ln(8)

	// Signature block — left: signature line + label, right: name + date.
	sigY := pdf.GetY()
	sigW := colW - 4
	sigLineY := sigY + 14
	pdf.SetDrawColor(100, 116, 139)
	pdf.Line(leftMargin, sigLineY, leftMargin+sigW*0.85, sigLineY)
	pdf.SetFont("Helvetica", "", 9)
	pdf.SetTextColor(71, 85, 105)
	pdf.SetXY(leftMargin, sigLineY+1)
	pdf.CellFormat(sigW, 5, "Contractor Signature", "", 0, "L", false, 0, "")

	pdf.SetXY(leftMargin+colW+4, sigY+4)
	pdf.SetFont("Helvetica", "B", 10)
	pdf.SetTextColor(15, 23, 42)
	pdf.CellFormat(colW-4, 5, fmt.Sprintf("Name: %s", strings.TrimSpace(contractor.Name)), "", 1, "L", false, 0, "")
	pdf.SetX(leftMargin + colW + 4)
	pdf.SetFont("Helvetica", "", 10)
	pdf.CellFormat(colW-4, 5, fmt.Sprintf("Date: %s", invoiceFormatDate(invoice.IssueDate)), "", 1, "L", false, 0, "")

	return doc.Bytes()
}

// buildInvoiceFromBlock builds the lines printed under "FROM" — name in
// bold (rendered separately), then address, then contact identifiers.
type invoiceContactBlock struct {
	Bold  string
	Lines []string
}

func buildInvoiceFromBlock(u models.User) invoiceContactBlock {
	out := invoiceContactBlock{Bold: strings.TrimSpace(u.Name)}
	if out.Bold == "" {
		out.Bold = "Contractor"
	}
	if u.BillingAddress != nil {
		out.Lines = append(out.Lines, splitAddressLines(*u.BillingAddress)...)
	}
	if email := strings.TrimSpace(u.Email); email != "" {
		out.Lines = append(out.Lines, email)
	}
	if u.Phone != nil {
		if p := strings.TrimSpace(*u.Phone); p != "" {
			out.Lines = append(out.Lines, p)
		}
	}
	if u.BillingIdentifier != nil {
		if id := strings.TrimSpace(*u.BillingIdentifier); id != "" {
			out.Lines = append(out.Lines, id)
		}
	}
	if u.BillingSocial != nil {
		if h := strings.TrimSpace(*u.BillingSocial); h != "" {
			out.Lines = append(out.Lines, h)
		}
	}
	return out
}

func buildInvoiceToBlock(t models.Team) invoiceContactBlock {
	out := invoiceContactBlock{Bold: strings.TrimSpace(t.Name)}
	if out.Bold == "" {
		out.Bold = "Client"
	}
	if t.BillingAddress != nil {
		out.Lines = append(out.Lines, splitAddressLines(*t.BillingAddress)...)
	}
	if t.LicenseNumber != nil {
		if n := strings.TrimSpace(*t.LicenseNumber); n != "" {
			out.Lines = append(out.Lines, "License No.: "+n)
		}
	}
	return out
}

// splitAddressLines turns a multi-line address string into individual lines
// for the PDF. Treats CR/LF and ";" as separators so users can enter a
// comma- or newline-separated address from the settings UI.
func splitAddressLines(raw string) []string {
	cleaned := strings.ReplaceAll(raw, "\r\n", "\n")
	cleaned = strings.ReplaceAll(cleaned, "\r", "\n")
	cleaned = strings.ReplaceAll(cleaned, ";", "\n")
	parts := strings.Split(cleaned, "\n")
	out := make([]string, 0, len(parts))
	for _, p := range parts {
		if t := strings.TrimSpace(p); t != "" {
			out = append(out, t)
		}
	}
	return out
}

// drawInvoiceContactBlock renders an "FROM" / "BILL TO" column at (x, y)
// and returns the bottom Y after the last line so the caller can advance
// past the taller of the two columns.
func drawInvoiceContactBlock(pdf invoicePDFWriter, label string, block invoiceContactBlock, x, y, width float64) float64 {
	pdf.SetXY(x, y)
	pdf.SetFont("Helvetica", "B", 8)
	pdf.SetTextColor(100, 116, 139)
	pdf.CellFormat(width, 4, strings.ToUpper(label), "", 2, "L", false, 0, "")

	pdf.SetFont("Helvetica", "B", 11)
	pdf.SetTextColor(15, 23, 42)
	pdf.CellFormat(width, 5, block.Bold, "", 2, "L", false, 0, "")

	pdf.SetFont("Helvetica", "", 9)
	pdf.SetTextColor(71, 85, 105)
	for _, line := range block.Lines {
		pdf.CellFormat(width, 4.5, line, "", 2, "L", false, 0, "")
	}
	return pdf.GetY()
}

// invoicePDFWriter is the subset of the gofpdf API we use for the contact
// blocks; declared as a tiny interface so the helpers stay testable and
// don't pull in the full gofpdf surface.
type invoicePDFWriter interface {
	SetXY(x, y float64)
	SetFont(family, style string, size float64)
	SetTextColor(r, g, b int)
	CellFormat(w, h float64, text, border string, ln int, align string, fill bool, link int, linkStr string)
	GetY() float64
}

func invoiceFormatDate(t *time.Time) string {
	if t == nil || t.IsZero() {
		return "—"
	}
	return t.Format("02 Jan 2006")
}

func defaultStringPtr(p *string, fallback string) string {
	if p == nil {
		return fallback
	}
	if v := strings.TrimSpace(*p); v != "" {
		return v
	}
	return fallback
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

	// Pull the contractor user (FROM block) + team (BILL TO block) for the
	// rebuilt invoice template. Both fall back to safe defaults when fields
	// are missing so the PDF still renders something useful.
	var contractor models.User
	if err := h.DB.Where("id = ?", invoice.UserID).First(&contractor).Error; err != nil && !errors.Is(err, gorm.ErrRecordNotFound) {
		respondError(c, http.StatusInternalServerError, "db error loading contractor")
		return
	}
	if strings.TrimSpace(contractor.Name) == "" {
		contractor.Name = memberName
	}
	if strings.TrimSpace(contractor.Email) == "" {
		contractor.Email = memberEmail
	}

	var team models.Team
	if err := h.DB.Where("id = ?", teamID).First(&team).Error; err != nil && !errors.Is(err, gorm.ErrRecordNotFound) {
		respondError(c, http.StatusInternalServerError, "db error loading team")
		return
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
		_, logoBytes, logoCT := h.loadTeamBrand(c, teamID)
		content, err := renderInvoicePDF(invoice, contractor, team, lines, logoBytes, logoCT)
		if err != nil {
			respondError(c, http.StatusInternalServerError, "could not render invoice pdf")
			return
		}
		filename := fmt.Sprintf("invoice_%s.pdf", invoice.ID)
		if invoice.InvoiceNumber != nil && strings.TrimSpace(*invoice.InvoiceNumber) != "" {
			filename = fmt.Sprintf("invoice_%s.pdf", strings.TrimSpace(*invoice.InvoiceNumber))
		}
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
