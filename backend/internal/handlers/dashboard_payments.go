package handlers

// Payment Tracker endpoint for the Accountability Dashboard (Wave 2).
//
// Returns one audit row per assigned team member for the active cycle:
//
//   - contractActive       — derived from TeamMember.ServiceTier presence
//   - complianceMet        — suggestedRatio >= 0.90 (matches the Compliant
//     threshold used by the dashboard compliance badge)
//   - deliverablesComplete — InferredAcceptedDeliverables > 0 OR (for non-
//     PROJECT tiers) approvedVideoSummaries >= minimumVideos
//   - qualityReviewed      — placeholder false until task quality lands in
//     Wave 3; the field stays in the response so the frontend keeps the
//     column slot
//   - blockersResolved     — true unless the cycle has any session
//     reflection still in 'discussion_required' / 'changes_requested'
//   - leadApproved         — invoice draft status is manager_approved or
//     contractor_accepted (existing approval workflow)
//   - paymentStatus        — derived from the invoice draft's status, or
//     "pending_review" if there's no draft yet (cycle not approved)
//
// The endpoint is gated by requireTeamOwnerOrAdmin to match the rest of the
// dashboard surface.

import (
	"net/http"
	"strings"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/gin-gonic/gin"
)

type paymentTrackerRow struct {
	UserID                string  `json:"userId"`
	Name                  string  `json:"name"`
	Email                 string  `json:"email"`
	ServiceTier           *string `json:"serviceTier,omitempty"`
	ContractActive        bool    `json:"contractActive"`
	ComplianceMet         bool    `json:"complianceMet"`
	CompliancePct         int     `json:"compliancePct"`
	DeliverablesComplete  bool    `json:"deliverablesComplete"`
	QualityReviewed       bool    `json:"qualityReviewed"`
	BlockersResolved      bool    `json:"blockersResolved"`
	LeadApproved          bool    `json:"leadApproved"`
	PaymentStatus         string  `json:"paymentStatus"` // pending_review | approved | accepted | not_eligible
	SuggestedAmount       float64 `json:"suggestedAmount"`
	ManagerFinalAmount    *float64 `json:"managerFinalAmount,omitempty"`
	InvoiceID             *string `json:"invoiceId,omitempty"`
	InvoiceNumber         *string `json:"invoiceNumber,omitempty"`
	InvoiceStatus         *string `json:"invoiceStatus,omitempty"`
}

const paymentComplianceMetThreshold = 0.90

// GetDashboardPayments returns the per-member payment audit for a cycle.
// GET /teams/:teamId/dashboard/payments?weekStart=YYYY-MM-DD
func (h *Handler) GetDashboardPayments(c *gin.Context) {
	teamID := c.Param("teamId")
	selectedTeamID := c.GetString("team.id")
	if selectedTeamID != "" && selectedTeamID != teamID {
		respondError(c, http.StatusForbidden, "forbidden")
		return
	}
	if !h.requireTeamOwnerOrAdmin(c, teamID) {
		return
	}

	weekStart := strings.TrimSpace(c.Query("weekStart"))
	if weekStart == "" {
		respondError(c, http.StatusBadRequest, "weekStart is required")
		return
	}
	if _, _, _, err := cycleWindow(weekStart); err != nil {
		respondError(c, http.StatusBadRequest, "invalid weekStart format")
		return
	}

	settings, err := h.getOrCreateCompensationSettings(teamID)
	if err != nil {
		respondError(c, http.StatusInternalServerError, "db error loading settings")
		return
	}
	cycle, err := h.getOrCreateCompensationCycle(teamID, weekStart, settings)
	if err != nil {
		respondError(c, http.StatusInternalServerError, "db error loading cycle")
		return
	}

	var members []models.TeamCompensationCycleMember
	if err := h.DB.Where("cycle_id = ?", cycle.ID).Find(&members).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error loading cycle members")
		return
	}

	// Index invoice drafts and team-member metadata by user id for O(1)
	// lookups while we build the response.
	var drafts []models.TeamInvoiceDraft
	if err := h.DB.Where("cycle_id = ?", cycle.ID).Find(&drafts).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error loading invoice drafts")
		return
	}
	draftByUser := make(map[string]models.TeamInvoiceDraft, len(drafts))
	for _, d := range drafts {
		draftByUser[d.UserID] = d
	}

	var teamMembers []models.TeamMember
	if err := h.DB.Where("team_id = ?", teamID).Find(&teamMembers).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error loading team members")
		return
	}
	tmByUser := make(map[string]models.TeamMember, len(teamMembers))
	for _, m := range teamMembers {
		tmByUser[m.UserID] = m
	}

	rows := make([]paymentTrackerRow, 0, len(members))
	for _, cm := range members {
		tm := tmByUser[cm.UserID]

		ratio := cm.SuggestedRatio
		minVideos := cm.MinimumVideos
		isProjectTier := cm.ServiceTier == string(models.TeamMemberServiceTierProject)

		deliverablesComplete := false
		switch {
		case isProjectTier:
			deliverablesComplete = cm.InferredAcceptedDeliverables > 0
		case minVideos > 0:
			deliverablesComplete = cm.ApprovedVideoSummaries >= minVideos
		}

		blockersResolved, err := h.cycleBlockersResolved(teamID, cm.UserID, cycle.CycleStart, cycle.CycleEnd)
		if err != nil {
			respondError(c, http.StatusInternalServerError, "db error loading blockers")
			return
		}

		paymentStatus := "pending_review"
		var invoiceID, invoiceNumber, invoiceStatus *string
		leadApproved := false
		if d, ok := draftByUser[cm.UserID]; ok {
			id, status := d.ID, string(d.Status)
			invoiceID = &id
			invoiceStatus = &status
			invoiceNumber = d.InvoiceNumber
			switch d.Status {
			case models.TeamInvoiceStatusManagerApproved:
				paymentStatus = "approved"
				leadApproved = true
			case models.TeamInvoiceStatusContractorAccepted:
				paymentStatus = "accepted"
				leadApproved = true
			default:
				paymentStatus = "pending_review"
			}
		}
		if cm.ServiceTier == "" {
			paymentStatus = "not_eligible"
		}

		serviceTier := cm.ServiceTier
		var serviceTierPtr *string
		if serviceTier != "" {
			s := serviceTier
			serviceTierPtr = &s
		}

		var managerFinalPtr *float64
		if d, ok := draftByUser[cm.UserID]; ok && d.TotalAmount > 0 {
			amount := d.TotalAmount
			managerFinalPtr = &amount
		}

		rows = append(rows, paymentTrackerRow{
			UserID:               cm.UserID,
			Name:                 tm.Name,
			Email:                tm.Email,
			ServiceTier:          serviceTierPtr,
			ContractActive:       tm.ServiceTier != nil,
			ComplianceMet:        ratio >= paymentComplianceMetThreshold,
			CompliancePct:        int(ratio * 100),
			DeliverablesComplete: deliverablesComplete,
			QualityReviewed:      false, // populated in Wave 3
			BlockersResolved:     blockersResolved,
			LeadApproved:         leadApproved,
			PaymentStatus:        paymentStatus,
			SuggestedAmount:      cm.SuggestedProratedAmount,
			ManagerFinalAmount:   managerFinalPtr,
			InvoiceID:            invoiceID,
			InvoiceNumber:        invoiceNumber,
			InvoiceStatus:        invoiceStatus,
		})
	}

	c.JSON(http.StatusOK, gin.H{
		"teamId":     teamID,
		"cycleStart": cycle.CycleStart,
		"cycleEnd":   cycle.CycleEnd,
		"items":      rows,
	})
}

// cycleBlockersResolved returns false if the user has any session
// reflection in the given cycle whose review status indicates an unresolved
// issue (changes_requested, discussion_required). Approved or pending
// reflections do not count as blocking.
func (h *Handler) cycleBlockersResolved(teamID, userID, cycleStart, cycleEnd string) (bool, error) {
	var unresolved int64
	err := h.DB.
		Table("session_reflections AS sr").
		Joins("JOIN sessions AS s ON s.id = sr.session_id").
		Where("s.team_id = ? AND s.user_id = ? AND s.local_date >= ? AND s.local_date <= ?",
			teamID, userID, cycleStart, cycleEnd).
		Where("sr.review_status IN ?", []string{
			string(models.SessionReviewStatusChangesRequested),
			string(models.SessionReviewStatusDiscussionRequired),
		}).
		Count(&unresolved).Error
	if err != nil {
		return false, err
	}
	return unresolved == 0, nil
}
