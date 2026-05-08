package handlers

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

func TestCompensationCycleDecisionApproveAndAcceptFlow(t *testing.T) {
	db, h, r := setup(t)

	teamID := uuid.NewString()
	managerID := uuid.NewString()
	managerEmail := "manager@example.com"
	cycleStart := "2026-04-06"
	partMode := models.TeamMemberWorkModePartTime

	if err := db.Create(&models.User{ID: managerID, Name: "Manager", Email: managerEmail}).Error; err != nil {
		t.Fatalf("create user: %v", err)
	}
	if err := db.Create(&models.TeamMember{
		TeamID:   teamID,
		UserID:   managerID,
		Email:    managerEmail,
		Name:     "Manager",
		Role:     "owner",
		WorkMode: &partMode,
	}).Error; err != nil {
		t.Fatalf("create team member: %v", err)
	}

	endedAt := time.Now().Add(-1 * time.Hour)
	session := models.Session{
		UserID:           managerID,
		TeamID:           teamID,
		StartTime:        time.Now().Add(-2 * time.Hour),
		LastActiveAt:     time.Now().Add(-90 * time.Minute),
		EndTime:          &endedAt,
		TotalDurationSec: 3600,
		Status:           models.SessionStatusEnded,
		SessionNumber:    1,
		LocalDate:        "2026-04-08",
	}
	if err := db.Create(&session).Error; err != nil {
		t.Fatalf("create session: %v", err)
	}
	videoID := uuid.NewString()
	if err := db.Create(&models.SessionReflection{
		SessionID:    session.ID,
		VideoID:      &videoID,
		ReviewStatus: models.SessionReviewStatusApproved,
	}).Error; err != nil {
		t.Fatalf("create reflection: %v", err)
	}

	withManagerContext := func(c *gin.Context) {
		c.Set("user.subject", managerID)
		c.Set("user.email", managerEmail)
		c.Set("team.id", teamID)
	}
	r.PATCH("/teams/:teamId/compensation/weekly/decision", func(c *gin.Context) {
		withManagerContext(c)
		h.PatchCompensationCycleDecision(c)
	})
	r.POST("/teams/:teamId/compensation/weekly/approve", func(c *gin.Context) {
		withManagerContext(c)
		h.ApproveCompensationCycle(c)
	})
	r.GET("/teams/:teamId/invoices", func(c *gin.Context) {
		withManagerContext(c)
		h.ListCompensationInvoices(c)
	})
	r.POST("/teams/:teamId/invoices/:invoiceId/accept", func(c *gin.Context) {
		withManagerContext(c)
		h.AcceptCompensationInvoice(c)
	})

	decisionPayload, _ := json.Marshal(map[string]any{
		"cycleStart":         cycleStart,
		"userId":             managerID,
		"managerFinalAmount": 700.0,
		"decisionReason":     "Manual override after review",
	})
	decisionResp := httptest.NewRecorder()
	decisionReq := httptest.NewRequest(http.MethodPatch, "/teams/"+teamID+"/compensation/weekly/decision", bytes.NewReader(decisionPayload))
	decisionReq.Header.Set("Content-Type", "application/json")
	r.ServeHTTP(decisionResp, decisionReq)
	if decisionResp.Code != http.StatusOK {
		t.Fatalf("expected 200 on decision patch, got %d: %s", decisionResp.Code, decisionResp.Body.String())
	}

	approvePayload, _ := json.Marshal(map[string]any{"cycleStart": cycleStart})
	approveResp := httptest.NewRecorder()
	approveReq := httptest.NewRequest(http.MethodPost, "/teams/"+teamID+"/compensation/weekly/approve", bytes.NewReader(approvePayload))
	approveReq.Header.Set("Content-Type", "application/json")
	r.ServeHTTP(approveResp, approveReq)
	if approveResp.Code != http.StatusOK {
		t.Fatalf("expected 200 on cycle approve, got %d: %s", approveResp.Code, approveResp.Body.String())
	}

	invoicesResp := httptest.NewRecorder()
	invoicesReq := httptest.NewRequest(http.MethodGet, "/teams/"+teamID+"/invoices?cycleStart="+cycleStart, nil)
	r.ServeHTTP(invoicesResp, invoicesReq)
	if invoicesResp.Code != http.StatusOK {
		t.Fatalf("expected 200 on list invoices, got %d: %s", invoicesResp.Code, invoicesResp.Body.String())
	}

	var invoicesPayload struct {
		Items []struct {
			Invoice struct {
				ID     string `json:"id"`
				Status string `json:"status"`
			} `json:"invoice"`
		} `json:"items"`
	}
	if err := json.Unmarshal(invoicesResp.Body.Bytes(), &invoicesPayload); err != nil {
		t.Fatalf("unmarshal invoices: %v", err)
	}
	if len(invoicesPayload.Items) != 1 {
		t.Fatalf("expected 1 invoice, got %d", len(invoicesPayload.Items))
	}
	invoiceID := invoicesPayload.Items[0].Invoice.ID
	if invoicesPayload.Items[0].Invoice.Status != string(models.TeamInvoiceStatusManagerApproved) {
		t.Fatalf("expected manager_approved invoice, got %s", invoicesPayload.Items[0].Invoice.Status)
	}

	acceptResp := httptest.NewRecorder()
	acceptReq := httptest.NewRequest(http.MethodPost, "/teams/"+teamID+"/invoices/"+invoiceID+"/accept", nil)
	r.ServeHTTP(acceptResp, acceptReq)
	if acceptResp.Code != http.StatusNoContent {
		t.Fatalf("expected 204 on invoice accept, got %d: %s", acceptResp.Code, acceptResp.Body.String())
	}

	var accepted models.TeamInvoiceDraft
	if err := db.Where("id = ?", invoiceID).First(&accepted).Error; err != nil {
		t.Fatalf("load accepted invoice: %v", err)
	}
	if accepted.Status != models.TeamInvoiceStatusContractorAccepted {
		t.Fatalf("expected accepted invoice status, got %s", accepted.Status)
	}

	var cycle models.TeamCompensationCycle
	if err := db.Where("team_id = ? AND cycle_start = ?", teamID, cycleStart).First(&cycle).Error; err != nil {
		t.Fatalf("load cycle: %v", err)
	}
	if cycle.Status != models.TeamCompensationCycleStatusContractorAccepted {
		t.Fatalf("expected contractor_accepted cycle status, got %s", cycle.Status)
	}

	var overrideNotifications int64
	if err := db.Model(&models.Notification{}).
		Where("user_id = ? AND type = ?", managerID, models.NotificationTypeCompManagerOverride).
		Count(&overrideNotifications).Error; err != nil {
		t.Fatalf("count manager override notifications: %v", err)
	}
	if overrideNotifications == 0 {
		t.Fatalf("expected at least one manager override notification")
	}
}

func TestAcceptCompensationInvoiceRequiresManagerApproval(t *testing.T) {
	db, h, r := setup(t)

	teamID := uuid.NewString()
	userID := uuid.NewString()
	userEmail := "contractor@example.com"

	if err := db.Create(&models.User{ID: userID, Name: "Contractor", Email: userEmail}).Error; err != nil {
		t.Fatalf("create user: %v", err)
	}
	if err := db.Create(&models.TeamMember{
		TeamID: teamID,
		UserID: userID,
		Email:  userEmail,
		Name:   "Contractor",
		Role:   "member",
	}).Error; err != nil {
		t.Fatalf("create team member: %v", err)
	}

	cycle := models.TeamCompensationCycle{
		TeamID:       teamID,
		CycleStart:   "2026-04-06",
		CycleEnd:     "2026-04-19",
		Timezone:     "Europe/Paris",
		AmountMode:   models.CompensationCycleAmountModeMonthlyDiv2,
		CurrencyCode: "USD",
		Status:       models.TeamCompensationCycleStatusOpen,
		GeneratedAt:  time.Now(),
	}
	if err := db.Create(&cycle).Error; err != nil {
		t.Fatalf("create cycle: %v", err)
	}
	invoice := models.TeamInvoiceDraft{
		ID:           uuid.NewString(),
		TeamID:       teamID,
		UserID:       userID,
		CycleID:      cycle.ID,
		CycleStart:   cycle.CycleStart,
		CycleEnd:     cycle.CycleEnd,
		Status:       models.TeamInvoiceStatusDraft,
		CurrencyCode: "USD",
		TotalAmount:  100,
	}
	if err := db.Create(&invoice).Error; err != nil {
		t.Fatalf("create invoice: %v", err)
	}

	r.POST("/teams/:teamId/invoices/:invoiceId/accept", func(c *gin.Context) {
		c.Set("user.subject", userID)
		c.Set("user.email", userEmail)
		c.Set("team.id", teamID)
		h.AcceptCompensationInvoice(c)
	})

	resp := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodPost, "/teams/"+teamID+"/invoices/"+invoice.ID+"/accept", nil)
	r.ServeHTTP(resp, req)
	if resp.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 when invoice is not manager-approved, got %d: %s", resp.Code, resp.Body.String())
	}
}

func TestProjectTierDeliverableIncludedInCycleCompensation(t *testing.T) {
	db, h, r := setup(t)

	teamID := uuid.NewString()
	ownerID := uuid.NewString()
	memberID := uuid.NewString()
	ownerEmail := "owner-project@example.com"
	cycleStart := "2026-04-06"
	projectTier := models.TeamMemberServiceTierProject

	users := []models.User{
		{ID: ownerID, Name: "Owner", Email: ownerEmail},
		{ID: memberID, Name: "Project Member", Email: "project-member@example.com"},
	}
	for _, u := range users {
		user := u
		if err := db.Create(&user).Error; err != nil {
			t.Fatalf("create user %s: %v", u.ID, err)
		}
	}

	members := []models.TeamMember{
		{TeamID: teamID, UserID: ownerID, Email: ownerEmail, Name: "Owner", Role: "owner"},
		{
			TeamID:      teamID,
			UserID:      memberID,
			Email:       "project-member@example.com",
			Name:        "Project Member",
			Role:        "member",
			ServiceTier: &projectTier,
		},
	}
	for _, m := range members {
		member := m
		if err := db.Create(&member).Error; err != nil {
			t.Fatalf("create member %s: %v", member.UserID, err)
		}
	}

	withOwnerContext := func(c *gin.Context) {
		c.Set("user.subject", ownerID)
		c.Set("user.email", ownerEmail)
		c.Set("team.id", teamID)
	}
	r.POST("/teams/:teamId/compensation/project-deliverables", func(c *gin.Context) {
		withOwnerContext(c)
		h.UpsertProjectTierDeliverable(c)
	})
	r.GET("/teams/:teamId/compensation/weekly", func(c *gin.Context) {
		withOwnerContext(c)
		h.GetWeeklyCompensation(c)
	})

	deliverablePayload, _ := json.Marshal(map[string]any{
		"userId":     memberID,
		"cycleStart": cycleStart,
		"title":      "One-off cinematic polish",
		"fixedFee":   420.0,
		"status":     "accepted",
	})
	deliverableResp := httptest.NewRecorder()
	deliverableReq := httptest.NewRequest(http.MethodPost, "/teams/"+teamID+"/compensation/project-deliverables", bytes.NewReader(deliverablePayload))
	deliverableReq.Header.Set("Content-Type", "application/json")
	r.ServeHTTP(deliverableResp, deliverableReq)
	if deliverableResp.Code != http.StatusOK {
		t.Fatalf("expected 200 on deliverable upsert, got %d: %s", deliverableResp.Code, deliverableResp.Body.String())
	}

	weeklyResp := httptest.NewRecorder()
	weeklyReq := httptest.NewRequest(http.MethodGet, "/teams/"+teamID+"/compensation/weekly?weekStart="+cycleStart, nil)
	r.ServeHTTP(weeklyResp, weeklyReq)
	if weeklyResp.Code != http.StatusOK {
		t.Fatalf("expected 200 on weekly compensation, got %d: %s", weeklyResp.Code, weeklyResp.Body.String())
	}

	var weeklyPayload struct {
		Members []struct {
			UserID                   string  `json:"userId"`
			FullTierAmount           float64 `json:"fullTierAmount"`
			SuggestedProratedAmount  float64 `json:"suggestedProratedAmount"`
			ManagerDefaultAmount     float64 `json:"managerDefaultAmount"`
			ProjectDeliverableAmount float64 `json:"projectDeliverableAmount"`
		} `json:"members"`
	}
	if err := json.Unmarshal(weeklyResp.Body.Bytes(), &weeklyPayload); err != nil {
		t.Fatalf("unmarshal weekly compensation: %v", err)
	}

	found := false
	for _, member := range weeklyPayload.Members {
		if member.UserID != memberID {
			continue
		}
		found = true
		if member.FullTierAmount != 0 {
			t.Fatalf("expected fullTierAmount 0 for project member, got %.2f", member.FullTierAmount)
		}
		if member.ProjectDeliverableAmount != 420 {
			t.Fatalf("expected projectDeliverableAmount 420, got %.2f", member.ProjectDeliverableAmount)
		}
		if member.SuggestedProratedAmount != 420 {
			t.Fatalf("expected suggestedProratedAmount 420, got %.2f", member.SuggestedProratedAmount)
		}
		if member.ManagerDefaultAmount != 420 {
			t.Fatalf("expected managerDefaultAmount 420, got %.2f", member.ManagerDefaultAmount)
		}
	}
	if !found {
		t.Fatalf("project member not found in weekly compensation response")
	}
}

func TestMonthlyPayScheduleInvoicesOnSecondCycleWithPairAggregation(t *testing.T) {
	db, h, r := setup(t)

	teamID := uuid.NewString()
	ownerID := uuid.NewString()
	memberID := uuid.NewString()
	ownerEmail := "owner-monthly@example.com"
	memberEmail := "member-monthly@example.com"
	cycleOneStart := "2026-04-06"
	cycleTwoStart := "2026-04-20"
	partMode := models.TeamMemberWorkModePartTime
	monthly := models.TeamMemberPayScheduleMonthly
	tier := models.TeamMemberServiceTierT1

	users := []models.User{
		{ID: ownerID, Name: "Owner", Email: ownerEmail},
		{ID: memberID, Name: "Monthly Member", Email: memberEmail},
	}
	for _, u := range users {
		user := u
		if err := db.Create(&user).Error; err != nil {
			t.Fatalf("create user %s: %v", user.ID, err)
		}
	}

	members := []models.TeamMember{
		{TeamID: teamID, UserID: ownerID, Name: "Owner", Email: ownerEmail, Role: "owner"},
		{
			TeamID:      teamID,
			UserID:      memberID,
			Name:        "Monthly Member",
			Email:       memberEmail,
			Role:        "member",
			WorkMode:    &partMode,
			ServiceTier: &tier,
			PaySchedule: &monthly,
		},
	}
	for _, m := range members {
		member := m
		if err := db.Create(&member).Error; err != nil {
			t.Fatalf("create member %s: %v", member.UserID, err)
		}
	}

	createApprovedSession := func(localDate string) {
		endedAt := time.Now().Add(-1 * time.Hour)
		session := models.Session{
			UserID:           memberID,
			TeamID:           teamID,
			StartTime:        time.Now().Add(-2 * time.Hour),
			LastActiveAt:     time.Now().Add(-90 * time.Minute),
			EndTime:          &endedAt,
			TotalDurationSec: 3600,
			Status:           models.SessionStatusEnded,
			SessionNumber:    1,
			LocalDate:        localDate,
		}
		if err := db.Create(&session).Error; err != nil {
			t.Fatalf("create session: %v", err)
		}
		videoID := uuid.NewString()
		if err := db.Create(&models.SessionReflection{
			SessionID:    session.ID,
			VideoID:      &videoID,
			ReviewStatus: models.SessionReviewStatusApproved,
		}).Error; err != nil {
			t.Fatalf("create reflection: %v", err)
		}
	}
	createApprovedSession("2026-04-07")
	createApprovedSession("2026-04-21")

	withOwnerContext := func(c *gin.Context) {
		c.Set("user.subject", ownerID)
		c.Set("user.email", ownerEmail)
		c.Set("team.id", teamID)
	}
	r.POST("/teams/:teamId/compensation/weekly/approve", func(c *gin.Context) {
		withOwnerContext(c)
		h.ApproveCompensationCycle(c)
	})
	r.GET("/teams/:teamId/invoices", func(c *gin.Context) {
		withOwnerContext(c)
		h.ListCompensationInvoices(c)
	})

	approve := func(cycleStart string) {
		payload, _ := json.Marshal(map[string]any{"cycleStart": cycleStart})
		resp := httptest.NewRecorder()
		req := httptest.NewRequest(http.MethodPost, "/teams/"+teamID+"/compensation/weekly/approve", bytes.NewReader(payload))
		req.Header.Set("Content-Type", "application/json")
		r.ServeHTTP(resp, req)
		if resp.Code != http.StatusOK {
			t.Fatalf("approve %s failed: %d %s", cycleStart, resp.Code, resp.Body.String())
		}
	}
	approve(cycleOneStart)

	firstCycleResp := httptest.NewRecorder()
	firstCycleReq := httptest.NewRequest(http.MethodGet, "/teams/"+teamID+"/invoices?cycleStart="+cycleOneStart, nil)
	r.ServeHTTP(firstCycleResp, firstCycleReq)
	if firstCycleResp.Code != http.StatusOK {
		t.Fatalf("list cycle one invoices after first approve failed: %d %s", firstCycleResp.Code, firstCycleResp.Body.String())
	}
	var firstCycleInvoices struct {
		Items []struct {
			Invoice models.TeamInvoiceDraft `json:"invoice"`
		} `json:"items"`
	}
	if err := json.Unmarshal(firstCycleResp.Body.Bytes(), &firstCycleInvoices); err != nil {
		t.Fatalf("unmarshal first cycle invoices: %v", err)
	}
	for _, item := range firstCycleInvoices.Items {
		if item.Invoice.PaySchedule == string(models.TeamMemberPayScheduleMonthly) {
			t.Fatalf("monthly invoice should not be generated on first cycle approval")
		}
	}

	approve(cycleTwoStart)

	listResp := httptest.NewRecorder()
	listReq := httptest.NewRequest(http.MethodGet, "/teams/"+teamID+"/invoices?cycleStart="+cycleOneStart, nil)
	r.ServeHTTP(listResp, listReq)
	if listResp.Code != http.StatusOK {
		t.Fatalf("list cycle one invoices failed: %d %s", listResp.Code, listResp.Body.String())
	}
	var cycleOneInvoices struct {
		Items []struct {
			Invoice models.TeamInvoiceDraft `json:"invoice"`
		} `json:"items"`
	}
	if err := json.Unmarshal(listResp.Body.Bytes(), &cycleOneInvoices); err != nil {
		t.Fatalf("unmarshal cycle one invoices: %v", err)
	}
	listSecondResp := httptest.NewRecorder()
	listSecondReq := httptest.NewRequest(http.MethodGet, "/teams/"+teamID+"/invoices?cycleStart="+cycleTwoStart, nil)
	r.ServeHTTP(listSecondResp, listSecondReq)
	if listSecondResp.Code != http.StatusOK {
		t.Fatalf("list cycle two invoices failed: %d %s", listSecondResp.Code, listSecondResp.Body.String())
	}
	var cycleTwoInvoices struct {
		Items []struct {
			Invoice models.TeamInvoiceDraft `json:"invoice"`
		} `json:"items"`
	}
	if err := json.Unmarshal(listSecondResp.Body.Bytes(), &cycleTwoInvoices); err != nil {
		t.Fatalf("unmarshal cycle two invoices: %v", err)
	}
	if len(cycleTwoInvoices.Items) == 0 {
		t.Fatalf("expected invoices for second cycle")
	}
	var invoice *models.TeamInvoiceDraft
	for _, item := range cycleOneInvoices.Items {
		if item.Invoice.PaySchedule == string(models.TeamMemberPayScheduleMonthly) {
			invoice = &item.Invoice
			break
		}
	}
	if invoice == nil {
		for _, item := range cycleTwoInvoices.Items {
			if item.Invoice.PaySchedule == string(models.TeamMemberPayScheduleMonthly) {
				invoice = &item.Invoice
				break
			}
		}
	}
	if invoice == nil {
		t.Fatalf("expected a monthly invoice after second cycle approval")
	}
	if invoice.CycleStart != cycleOneStart || invoice.CycleEnd != "2026-05-03" {
		t.Fatalf("expected monthly invoice coverage across pair, got %s -> %s", invoice.CycleStart, invoice.CycleEnd)
	}
	if invoice.TotalAmount <= 0 {
		t.Fatalf("expected positive invoice total, got %.2f", invoice.TotalAmount)
	}
}

func TestFinancialExportEndpointsInvoiceAndCyclePDF(t *testing.T) {
	db, h, r := setup(t)

	teamID := uuid.NewString()
	ownerID := uuid.NewString()
	memberID := uuid.NewString()
	ownerEmail := "owner-export@example.com"
	memberEmail := "member-export@example.com"
	cycleStart := "2026-04-06"
	partMode := models.TeamMemberWorkModePartTime
	biweekly := models.TeamMemberPayScheduleBiWeekly
	tier := models.TeamMemberServiceTierT1

	users := []models.User{
		{ID: ownerID, Name: "Owner", Email: ownerEmail},
		{ID: memberID, Name: "Member", Email: memberEmail},
	}
	for _, u := range users {
		user := u
		if err := db.Create(&user).Error; err != nil {
			t.Fatalf("create user %s: %v", user.ID, err)
		}
	}
	members := []models.TeamMember{
		{TeamID: teamID, UserID: ownerID, Name: "Owner", Email: ownerEmail, Role: "owner"},
		{
			TeamID:      teamID,
			UserID:      memberID,
			Name:        "Member",
			Email:       memberEmail,
			Role:        "member",
			WorkMode:    &partMode,
			ServiceTier: &tier,
			PaySchedule: &biweekly,
		},
	}
	for _, m := range members {
		member := m
		if err := db.Create(&member).Error; err != nil {
			t.Fatalf("create team member %s: %v", member.UserID, err)
		}
	}

	endedAt := time.Now().Add(-1 * time.Hour)
	session := models.Session{
		UserID:           memberID,
		TeamID:           teamID,
		StartTime:        time.Now().Add(-2 * time.Hour),
		LastActiveAt:     time.Now().Add(-90 * time.Minute),
		EndTime:          &endedAt,
		TotalDurationSec: 3600,
		Status:           models.SessionStatusEnded,
		SessionNumber:    1,
		LocalDate:        "2026-04-07",
	}
	if err := db.Create(&session).Error; err != nil {
		t.Fatalf("create session: %v", err)
	}
	videoID := uuid.NewString()
	if err := db.Create(&models.SessionReflection{
		SessionID:    session.ID,
		VideoID:      &videoID,
		ReviewStatus: models.SessionReviewStatusApproved,
	}).Error; err != nil {
		t.Fatalf("create reflection: %v", err)
	}

	withOwnerContext := func(c *gin.Context) {
		c.Set("user.subject", ownerID)
		c.Set("user.email", ownerEmail)
		c.Set("team.id", teamID)
	}
	withMemberContext := func(c *gin.Context) {
		c.Set("user.subject", memberID)
		c.Set("user.email", memberEmail)
		c.Set("team.id", teamID)
	}

	r.POST("/teams/:teamId/compensation/weekly/approve", func(c *gin.Context) { withOwnerContext(c); h.ApproveCompensationCycle(c) })
	r.GET("/teams/:teamId/invoices", func(c *gin.Context) { withOwnerContext(c); h.ListCompensationInvoices(c) })
	r.GET("/teams/:teamId/invoices/:invoiceId/export", func(c *gin.Context) { withOwnerContext(c); h.ExportCompensationInvoice(c) })
	r.GET("/teams/:teamId/compensation/weekly/financial-report", func(c *gin.Context) { withMemberContext(c); h.ExportCycleFinancialReport(c) })

	approvePayload, _ := json.Marshal(map[string]any{"cycleStart": cycleStart})
	approveResp := httptest.NewRecorder()
	approveReq := httptest.NewRequest(http.MethodPost, "/teams/"+teamID+"/compensation/weekly/approve", bytes.NewReader(approvePayload))
	approveReq.Header.Set("Content-Type", "application/json")
	r.ServeHTTP(approveResp, approveReq)
	if approveResp.Code != http.StatusOK {
		t.Fatalf("approve failed: %d %s", approveResp.Code, approveResp.Body.String())
	}

	invoicesResp := httptest.NewRecorder()
	invoicesReq := httptest.NewRequest(http.MethodGet, "/teams/"+teamID+"/invoices?cycleStart="+cycleStart, nil)
	r.ServeHTTP(invoicesResp, invoicesReq)
	if invoicesResp.Code != http.StatusOK {
		t.Fatalf("list invoices failed: %d %s", invoicesResp.Code, invoicesResp.Body.String())
	}
	var invoicesPayload struct {
		Items []struct {
			Invoice models.TeamInvoiceDraft `json:"invoice"`
		} `json:"items"`
	}
	if err := json.Unmarshal(invoicesResp.Body.Bytes(), &invoicesPayload); err != nil {
		t.Fatalf("unmarshal invoices: %v", err)
	}
	if len(invoicesPayload.Items) == 0 {
		t.Fatalf("expected at least one invoice")
	}
	invoiceID := invoicesPayload.Items[0].Invoice.ID

	invoiceExportResp := httptest.NewRecorder()
	invoiceExportReq := httptest.NewRequest(http.MethodGet, "/teams/"+teamID+"/invoices/"+invoiceID+"/export?format=pdf", nil)
	r.ServeHTTP(invoiceExportResp, invoiceExportReq)
	if invoiceExportResp.Code != http.StatusOK {
		t.Fatalf("invoice export failed: %d %s", invoiceExportResp.Code, invoiceExportResp.Body.String())
	}
	if !strings.Contains(invoiceExportResp.Header().Get("Content-Type"), "application/pdf") {
		t.Fatalf("expected pdf content type, got %s", invoiceExportResp.Header().Get("Content-Type"))
	}
	if !strings.HasPrefix(invoiceExportResp.Body.String(), "%PDF-") {
		t.Fatalf("expected pdf payload for invoice export")
	}

	cycleExportResp := httptest.NewRecorder()
	cycleExportReq := httptest.NewRequest(http.MethodGet, "/teams/"+teamID+"/compensation/weekly/financial-report?weekStart="+cycleStart+"&format=pdf", nil)
	r.ServeHTTP(cycleExportResp, cycleExportReq)
	if cycleExportResp.Code != http.StatusOK {
		t.Fatalf("cycle export failed: %d %s", cycleExportResp.Code, cycleExportResp.Body.String())
	}
	if !strings.Contains(cycleExportResp.Header().Get("Content-Type"), "application/pdf") {
		t.Fatalf("expected cycle report pdf content type, got %s", cycleExportResp.Header().Get("Content-Type"))
	}
	if !strings.HasPrefix(cycleExportResp.Body.String(), "%PDF-") {
		t.Fatalf("expected pdf payload for cycle export")
	}
}
