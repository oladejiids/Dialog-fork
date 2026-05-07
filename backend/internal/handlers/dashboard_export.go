package handlers

// Excel export — Wave 4.
//
// GET /teams/:teamId/dashboard/export.xlsx?weekStart=YYYY-MM-DD
//
// Bundles every dashboard table into a single XLSX with one sheet per
// section (People, Compliance, Payments, Scorecards, Leave, Risks, Tools,
// Contracts) so managers can hand a stakeholder a single file. Reuses the
// same data sources as the on-screen tables so figures stay consistent.

import (
	"fmt"
	"net/http"
	"strings"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/gin-gonic/gin"
	"github.com/xuri/excelize/v2"
)

// GetDashboardExportXLSX produces the multi-sheet workbook.
func (h *Handler) GetDashboardExportXLSX(c *gin.Context) {
	teamID := c.Param("teamId")
	if !h.dashboardManagerGate(c, teamID) {
		return
	}
	weekStart := strings.TrimSpace(c.Query("weekStart"))
	if weekStart == "" {
		respondError(c, http.StatusBadRequest, "weekStart is required")
		return
	}
	cycleStartT, _, cycleEndStr, err := cycleWindow(weekStart)
	if err != nil {
		respondError(c, http.StatusBadRequest, "invalid weekStart format")
		return
	}
	cycleStartStr := cycleStartT.Format("2006-01-02")

	weekly, err := h.buildWeeklyCompensation(teamID, weekStart, "")
	if err != nil {
		respondError(c, http.StatusInternalServerError, "db error loading weekly")
		return
	}
	members, _ := weekly["members"].([]weeklyCompensationMember)

	f := excelize.NewFile()
	defer func() { _ = f.Close() }()

	// People sheet (one row per member)
	{
		const sheet = "People"
		_, _ = f.NewSheet(sheet)
		writeXLSXHeader(f, sheet, []string{
			"User ID", "Name", "Email", "Tier", "Work Mode", "Monthly Rate",
			"Target Hrs", "Actual Hrs", "Compliance %", "Suggested Payout",
		})
		for i, m := range members {
			row := i + 2
			tier := derefStringPtr(m.ServiceTier)
			workMode := derefStringPtr(m.WorkMode)
			ratio := derefFloatPtr(m.SuggestedRatio) * 100
			hours := derefFloatPtr(m.CompensatedHours)
			rate := derefFloatPtr(m.MonthlyRate)
			target := derefFloatPtr(m.TargetHours)
			_ = f.SetSheetRow(sheet, fmt.Sprintf("A%d", row), &[]any{
				m.UserID, m.Name, m.Email, tier, workMode, rate,
				target, hours, ratio, m.SuggestedProratedAmount,
			})
		}
	}

	// Compliance sheet
	{
		const sheet = "Compliance"
		_, _ = f.NewSheet(sheet)
		writeXLSXHeader(f, sheet, []string{
			"Name", "Email", "Tier", "Expected Videos", "Submitted", "Missing", "Compliance %",
		})
		for i, m := range members {
			row := i + 2
			expected := m.MinimumVideos
			submitted := m.ApprovedVideoSummaries
			missing := expected - submitted
			if missing < 0 {
				missing = 0
			}
			ratio := derefFloatPtr(m.SuggestedRatio) * 100
			_ = f.SetSheetRow(sheet, fmt.Sprintf("A%d", row), &[]any{
				m.Name, m.Email, derefStringPtr(m.ServiceTier), expected, submitted, missing, ratio,
			})
		}
	}

	// Payments sheet
	{
		const sheet = "Payments"
		_, _ = f.NewSheet(sheet)
		writeXLSXHeader(f, sheet, []string{
			"Name", "Tier", "Contract Active", "Compliance Met", "Compliance %",
			"Deliverables Complete", "Blockers Resolved", "Lead Approved",
			"Suggested Amount", "Payment Status", "Invoice Number",
		})
		// Reload payment-tracker rows by walking the cycle members + drafts
		// rather than calling the HTTP handler so we keep this self-contained.
		settings, err := h.getOrCreateCompensationSettings(teamID)
		if err == nil {
			cycle, err := h.getOrCreateCompensationCycle(teamID, weekStart, settings)
			if err == nil {
				var cycleMembers []models.TeamCompensationCycleMember
				_ = h.DB.Where("cycle_id = ?", cycle.ID).Find(&cycleMembers).Error
				var drafts []models.TeamInvoiceDraft
				_ = h.DB.Where("cycle_id = ?", cycle.ID).Find(&drafts).Error
				draftByUser := map[string]models.TeamInvoiceDraft{}
				for _, d := range drafts {
					draftByUser[d.UserID] = d
				}
				teamMembers := []models.TeamMember{}
				_ = h.DB.Where("team_id = ?", teamID).Find(&teamMembers).Error
				tmByUser := map[string]models.TeamMember{}
				for _, tm := range teamMembers {
					tmByUser[tm.UserID] = tm
				}
				for i, cm := range cycleMembers {
					row := i + 2
					tm := tmByUser[cm.UserID]
					ratio := cm.SuggestedRatio
					complianceMet := ratio >= paymentComplianceMetThreshold
					blockers, _ := h.cycleBlockersResolved(teamID, cm.UserID, cycle.CycleStart, cycle.CycleEnd)
					deliverablesComplete := false
					if cm.ServiceTier == string(models.TeamMemberServiceTierProject) {
						deliverablesComplete = cm.InferredAcceptedDeliverables > 0
					} else if cm.MinimumVideos > 0 {
						deliverablesComplete = cm.ApprovedVideoSummaries >= cm.MinimumVideos
					}
					leadApproved := false
					paymentStatus := "pending_review"
					invoiceNumber := ""
					if d, ok := draftByUser[cm.UserID]; ok {
						if d.InvoiceNumber != nil {
							invoiceNumber = *d.InvoiceNumber
						}
						switch d.Status {
						case models.TeamInvoiceStatusManagerApproved:
							leadApproved = true
							paymentStatus = "approved"
						case models.TeamInvoiceStatusContractorAccepted:
							leadApproved = true
							paymentStatus = "accepted"
						}
					}
					if cm.ServiceTier == "" {
						paymentStatus = "not_eligible"
					}
					_ = f.SetSheetRow(sheet, fmt.Sprintf("A%d", row), &[]any{
						tm.Name, cm.ServiceTier, cm.ServiceTier != "", complianceMet, int(ratio * 100),
						deliverablesComplete, blockers, leadApproved,
						cm.SuggestedProratedAmount, paymentStatus, invoiceNumber,
					})
				}
			}
		}
	}

	// Scorecards sheet
	{
		const sheet = "Scorecards"
		_, _ = f.NewSheet(sheet)
		writeXLSXHeader(f, sheet, []string{
			"Name", "Tier", "Dialog %", "Tasks %", "Quality (avg)", "Impact (avg)", "Comm", "Final Score", "Action",
		})
		settings, err := h.getOrCreateCompensationSettings(teamID)
		if err == nil {
			cycle, err := h.getOrCreateCompensationCycle(teamID, weekStart, settings)
			if err == nil {
				var cycleMembers []models.TeamCompensationCycleMember
				_ = h.DB.Where("cycle_id = ?", cycle.ID).Find(&cycleMembers).Error
				teamMembers := []models.TeamMember{}
				_ = h.DB.Where("team_id = ?", teamID).Find(&teamMembers).Error
				tmByUser := map[string]models.TeamMember{}
				for _, tm := range teamMembers {
					tmByUser[tm.UserID] = tm
				}
				for i, cm := range cycleMembers {
					row := i + 2
					tm := tmByUser[cm.UserID]
					quality, impact, _, _ := h.cycleQualityImpactAverages(teamID, cm.UserID, cycleStartStr, cycleEndStr)
					dialog := cm.SuggestedRatio * 100
					if dialog > 100 {
						dialog = 100
					}
					tasks := 0.0
					if cm.OutputTarget > 0 {
						tasks = float64(cm.OutputAchieved) / float64(cm.OutputTarget) * 100
						if tasks > 100 {
							tasks = 100
						}
					}
					final := dialog*0.20 + tasks*0.20 + (quality/5)*100*0.25 + (impact/5)*100*0.25 + scorecardDefaultCommScore*0.10
					_ = f.SetSheetRow(sheet, fmt.Sprintf("A%d", row), &[]any{
						tm.Name, cm.ServiceTier, dialog, tasks, quality, impact, scorecardDefaultCommScore, final, scoreRecommendedAction(final),
					})
				}
			}
		}
	}

	// Leave sheet
	{
		const sheet = "Leave"
		_, _ = f.NewSheet(sheet)
		writeXLSXHeader(f, sheet, []string{"User ID", "Type", "Start", "End", "Status", "Reason"})
		var leaves []models.UserLeave
		_ = h.DB.Where("team_id = ?", teamID).Order("start_date DESC").Find(&leaves).Error
		for i, l := range leaves {
			row := i + 2
			reason := ""
			if l.Reason != nil {
				reason = *l.Reason
			}
			_ = f.SetSheetRow(sheet, fmt.Sprintf("A%d", row), &[]any{
				l.UserID, string(l.Type), l.StartDate, l.EndDate, string(l.Status), reason,
			})
		}
	}

	// Risks sheet
	{
		const sheet = "Risks"
		_, _ = f.NewSheet(sheet)
		writeXLSXHeader(f, sheet, []string{"Entity", "Category", "Severity", "Status", "Issue", "Action Required", "Due Date"})
		var risks []models.RiskLog
		_ = h.DB.Where("team_id = ?", teamID).Order("created_at DESC").Find(&risks).Error
		for i, r := range risks {
			row := i + 2
			action := ""
			if r.ActionRequired != nil {
				action = *r.ActionRequired
			}
			due := ""
			if r.DueDate != nil {
				due = *r.DueDate
			}
			label := r.EntityLabel
			if label == "" {
				label = r.EntityID
			}
			_ = f.SetSheetRow(sheet, fmt.Sprintf("A%d", row), &[]any{
				label, string(r.Category), string(r.Severity), string(r.Status), r.Issue, action, due,
			})
		}
	}

	// Tools sheet
	{
		const sheet = "Tools"
		_, _ = f.NewSheet(sheet)
		writeXLSXHeader(f, sheet, []string{"Name", "Category", "Monthly Cost", "Currency", "Seats", "Renewal", "Usage", "Action"})
		var tools []models.ToolSubscription
		_ = h.DB.Where("team_id = ? AND archived_at IS NULL", teamID).Order("name ASC").Find(&tools).Error
		for i, t := range tools {
			row := i + 2
			category := ""
			if t.Category != nil {
				category = *t.Category
			}
			renewal := ""
			if t.RenewalDate != nil {
				renewal = *t.RenewalDate
			}
			usage := ""
			if t.UsageRating != nil {
				usage = *t.UsageRating
			}
			action := ""
			if t.RecommendedAction != nil {
				action = *t.RecommendedAction
			}
			_ = f.SetSheetRow(sheet, fmt.Sprintf("A%d", row), &[]any{
				t.Name, category, t.MonthlyCost, t.CurrencyCode, t.Seats, renewal, usage, action,
			})
		}
	}

	// Contracts sheet
	{
		const sheet = "Contracts"
		_, _ = f.NewSheet(sheet)
		writeXLSXHeader(f, sheet, []string{"User ID", "Type", "Start", "End", "Notice (days)", "Status", "Payment Terms"})
		var contracts []models.ContractRecord
		_ = h.DB.Where("team_id = ?", teamID).Order("start_date DESC").Find(&contracts).Error
		for i, ct := range contracts {
			row := i + 2
			endDate := ""
			if ct.EndDate != nil {
				endDate = *ct.EndDate
			}
			payTerms := ""
			if ct.PaymentTerms != nil {
				payTerms = *ct.PaymentTerms
			}
			_ = f.SetSheetRow(sheet, fmt.Sprintf("A%d", row), &[]any{
				ct.UserID, ct.ContractType, ct.StartDate, endDate, ct.NoticePeriodDays, ct.Status, payTerms,
			})
		}
	}

	// Drop the auto-created "Sheet1" so the workbook opens on People.
	if idx, _ := f.GetSheetIndex("Sheet1"); idx >= 0 {
		_ = f.DeleteSheet("Sheet1")
	}
	if peopleIdx, err := f.GetSheetIndex("People"); err == nil && peopleIdx >= 0 {
		f.SetActiveSheet(peopleIdx)
	}

	c.Header("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
	c.Header("Content-Disposition", fmt.Sprintf("attachment; filename=%q", "dashboard_"+weekStart+".xlsx"))
	if err := f.Write(c.Writer); err != nil {
		// Headers are already flushed; can't switch to JSON error here.
		return
	}
}

func writeXLSXHeader(f *excelize.File, sheet string, headers []string) {
	for i, h := range headers {
		col, err := excelize.ColumnNumberToName(i + 1)
		if err != nil {
			continue
		}
		_ = f.SetCellValue(sheet, col+"1", h)
	}
}

func derefStringPtr(p *string) string {
	if p == nil {
		return ""
	}
	return *p
}

func derefFloatPtr(p *float64) float64 {
	if p == nil {
		return 0
	}
	return *p
}
