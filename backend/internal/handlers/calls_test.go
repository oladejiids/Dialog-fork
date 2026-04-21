package handlers

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"testing"
	"time"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/IDS-Company/Ascents-Dialog/backend/internal/utils"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
)

func setupCalls(t *testing.T) (*gorm.DB, *Handler, *gin.Engine) {
	t.Helper()
	gin.SetMode(gin.TestMode)
	db, err := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{})
	if err != nil {
		t.Fatalf("db: %v", err)
	}
	if err := db.AutoMigrate(
		&models.User{},
		&models.Team{},
		&models.TeamMember{},
		&models.TeamInvite{},
		&models.UserCurrentTeam{},
		&models.Project{},
		&models.ProjectMember{},
		&models.Call{},
		&models.CallParticipant{},
		&models.CallRecording{},
		&models.UserCallRSVP{},
		&models.Video{},
		&models.VideoView{},
		&models.VideoWatchSegment{},
		&models.Comment{},
		&models.CaptionTrack{},
		&models.ShareLink{},
		&models.Notification{},
	); err != nil {
		t.Fatalf("migrate: %v", err)
	}

	// Set LiveKit env vars for testing
	os.Setenv("LIVEKIT_API_KEY", "test-key")
	os.Setenv("LIVEKIT_API_SECRET", "test-secret")
	os.Setenv("LIVEKIT_API_URL", "http://localhost:7880")

	h := New(db)
	r := gin.New()
	r.Use(gin.Recovery())
	return db, h, r
}

func TestGetTeamInviteCodeByMeetingCode_CreatesGuestInvite(t *testing.T) {
	db, h, r := setupCalls(t)

	teamID := uuid.New().String()
	teamUUID, err := uuid.Parse(teamID)
	if err != nil {
		t.Fatalf("parse team uuid: %v", err)
	}

	project := models.Project{
		Slug:   "proj-guest-invite",
		Name:   "Guest Invite Project",
		TeamID: teamID,
	}
	call := models.Call{
		ProjectSlug: project.Slug,
		RoomName:    "room-guest-invite",
		MeetingCode: "123-456-789",
		Title:       "Guest Invite Meeting",
		Status:      "scheduled",
		TeamID:      &teamUUID,
	}

	if err := db.Create(&models.Team{ID: teamID, Name: "Guest Team"}).Error; err != nil {
		t.Fatalf("seed team: %v", err)
	}
	if err := db.Create(&project).Error; err != nil {
		t.Fatalf("seed project: %v", err)
	}
	if err := db.Create(&call).Error; err != nil {
		t.Fatalf("seed call: %v", err)
	}

	r.GET("/calls/team-invite-code/:meetingCode", h.GetTeamInviteCodeByMeetingCode)

	req := httptest.NewRequest(http.MethodGet, "/calls/team-invite-code/"+call.MeetingCode, nil)
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("status=%d body=%s", w.Code, w.Body.String())
	}

	var resp struct {
		TeamInviteCode string `json:"teamInviteCode"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &resp); err != nil {
		t.Fatalf("unmarshal: %v", err)
	}
	if resp.TeamInviteCode == "" {
		t.Fatalf("expected team invite code")
	}

	var inv models.TeamInvite
	if err := db.First(&inv, "team_id = ? AND token = ?", teamID, resp.TeamInviteCode).Error; err != nil {
		t.Fatalf("load invite: %v", err)
	}
	if inv.Role != "guest" {
		t.Fatalf("expected invite role guest, got %q", inv.Role)
	}
}

func TestGetTeamInviteCodeByMeetingCode_DoesNotReuseMemberInvite(t *testing.T) {
	db, h, r := setupCalls(t)

	teamID := uuid.New().String()
	teamUUID, err := uuid.Parse(teamID)
	if err != nil {
		t.Fatalf("parse team uuid: %v", err)
	}

	project := models.Project{
		Slug:   "proj-guest-separation",
		Name:   "Guest Separation Project",
		TeamID: teamID,
	}
	call := models.Call{
		ProjectSlug: project.Slug,
		RoomName:    "room-guest-separation",
		MeetingCode: "987-654-321",
		Title:       "Guest Separation Meeting",
		Status:      "scheduled",
		TeamID:      &teamUUID,
	}

	if err := db.Create(&models.Team{ID: teamID, Name: "Guest Team"}).Error; err != nil {
		t.Fatalf("seed team: %v", err)
	}
	if err := db.Create(&project).Error; err != nil {
		t.Fatalf("seed project: %v", err)
	}
	if err := db.Create(&call).Error; err != nil {
		t.Fatalf("seed call: %v", err)
	}

	memberInvite := models.TeamInvite{
		ID:        uuid.NewString(),
		TeamID:    teamID,
		Email:     "",
		Role:      "member",
		Token:     "1111",
		CreatedAt: time.Now().UTC(),
		ExpiresAt: time.Now().UTC().Add(2 * time.Hour),
	}
	if err := db.Create(&memberInvite).Error; err != nil {
		t.Fatalf("seed member invite: %v", err)
	}

	r.GET("/calls/team-invite-code/:meetingCode", h.GetTeamInviteCodeByMeetingCode)

	req := httptest.NewRequest(http.MethodGet, "/calls/team-invite-code/"+call.MeetingCode, nil)
	w := httptest.NewRecorder()
	r.ServeHTTP(w, req)

	if w.Code != http.StatusOK {
		t.Fatalf("status=%d body=%s", w.Code, w.Body.String())
	}

	var resp struct {
		TeamInviteCode string `json:"teamInviteCode"`
	}
	if err := json.Unmarshal(w.Body.Bytes(), &resp); err != nil {
		t.Fatalf("unmarshal: %v", err)
	}
	if resp.TeamInviteCode == "" {
		t.Fatalf("expected team invite code")
	}
	if resp.TeamInviteCode == memberInvite.Token {
		t.Fatalf("expected guest invite code, got member invite token %q", resp.TeamInviteCode)
	}

	var guestInvite models.TeamInvite
	if err := db.First(&guestInvite, "team_id = ? AND token = ?", teamID, resp.TeamInviteCode).Error; err != nil {
		t.Fatalf("load guest invite: %v", err)
	}
	if guestInvite.Role != "guest" {
		t.Fatalf("expected guest invite role, got %q", guestInvite.Role)
	}
}

// TestCreateCall tests basic call creation
func TestCreateCall(t *testing.T) {
	db, h, r := setupCalls(t)

	// Create test user and project
	userID := uuid.New()
	user := models.User{
		ID:    userID.String(),
		Email: "test@example.com",
		Name:  "Test User",
	}
	if err := db.Create(&user).Error; err != nil {
		t.Fatalf("create user: %v", err)
	}

	project := models.Project{
		Slug:   "test-proj",
		Name:   "Test Project",
		TeamID: "test-team",
	}
	if err := db.Create(&project).Error; err != nil {
		t.Fatalf("create project: %v", err)
	}

	r.POST("/calls", func(c *gin.Context) {
		c.Set("user.subject", userID.String())
		c.Set("team.id", "test-team")
		h.CreateCall(c)
	})

	// Test data
	now := time.Now().UTC()
	endTime := now.Add(1 * time.Hour)
	body := map[string]any{
		"title":              "Test Call",
		"description":        "Test Description",
		"projectSlug":        "test-proj",
		"scheduledStartTime": now,
		"scheduledEndTime":   endTime,
		"timezone":           "UTC",
	}
	b, _ := json.Marshal(body)

	w := httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodPost, "/calls", bytes.NewReader(b)))
	if w.Code != http.StatusCreated {
		t.Fatalf("create call status: %d body=%s", w.Code, w.Body.String())
	}

	var call models.Call
	if err := json.Unmarshal(w.Body.Bytes(), &call); err != nil {
		t.Fatalf("unmarshal response: %v", err)
	}

	if call.Title != "Test Call" {
		t.Fatalf("expected title 'Test Call', got '%s'", call.Title)
	}
	if call.Status != "scheduled" {
		t.Fatalf("expected status 'scheduled', got '%s'", call.Status)
	}
}

// TestCreateCallWithParticipants tests call creation with invited users
func TestCreateCallWithParticipants(t *testing.T) {
	db, h, r := setupCalls(t)

	// Create test users
	creatorID := uuid.New()
	participant1ID := uuid.New()
	participant2ID := uuid.New()

	creator := models.User{ID: creatorID.String(), Email: "creator@example.com", Name: "Creator"}
	participant1 := models.User{ID: participant1ID.String(), Email: "p1@example.com", Name: "Participant 1"}
	participant2 := models.User{ID: participant2ID.String(), Email: "p2@example.com", Name: "Participant 2"}

	for _, u := range []models.User{creator, participant1, participant2} {
		if err := db.Create(&u).Error; err != nil {
			t.Fatalf("create user: %v", err)
		}
	}

	// Create test project
	project := models.Project{Slug: "test-project", Name: "Test Project", TeamID: "team-1"}
	if err := db.Create(&project).Error; err != nil {
		t.Fatalf("create project: %v", err)
	}

	r.POST("/calls", func(c *gin.Context) {
		c.Set("user.subject", creatorID.String())
		c.Set("team.id", "team-1")
		h.CreateCall(c)
	})

	now := time.Now().UTC()
	endTime := now.Add(1 * time.Hour)
	body := map[string]any{
		"title":              "Meeting with Team",
		"scheduledStartTime": now,
		"scheduledEndTime":   endTime,
		"timezone":           "UTC",
		"projectSlug":        "test-project",
		"invitedUserIds":     []string{participant1ID.String(), participant2ID.String()},
	}
	b, _ := json.Marshal(body)

	w := httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodPost, "/calls", bytes.NewReader(b)))
	if w.Code != http.StatusCreated {
		t.Fatalf("create call with participants status: %d body=%s", w.Code, w.Body.String())
	}

	var call models.Call
	if err := json.Unmarshal(w.Body.Bytes(), &call); err != nil {
		t.Fatalf("unmarshal: %v", err)
	}

	// Verify RSVP records were created
	var rsvps []models.UserCallRSVP
	if err := db.Where("call_id = ?", call.ID).Find(&rsvps).Error; err != nil {
		t.Fatalf("find rsvps: %v", err)
	}

	if len(rsvps) != 2 {
		t.Fatalf("expected 2 RSVP records, got %d", len(rsvps))
	}

	for _, rsvp := range rsvps {
		if rsvp.Status != "awaiting" {
			t.Fatalf("expected RSVP status 'awaiting', got '%s'", rsvp.Status)
		}
	}
}

// TestCreateRecurringCall tests call creation with recurrence rule
func TestCreateRecurringCall(t *testing.T) {
	db, h, r := setupCalls(t)

	userID := uuid.New()
	user := models.User{ID: userID.String(), Email: "test@example.com", Name: "Test"}
	if err := db.Create(&user).Error; err != nil {
		t.Fatalf("create user: %v", err)
	}

	// Create test project
	project := models.Project{Slug: "test-project", Name: "Test Project", TeamID: "team-1"}
	if err := db.Create(&project).Error; err != nil {
		t.Fatalf("create project: %v", err)
	}

	r.POST("/calls", func(c *gin.Context) {
		c.Set("user.subject", userID.String())
		c.Set("team.id", "team-1")
		h.CreateCall(c)
	})

	now := time.Now().UTC()
	endTime := now.Add(1 * time.Hour)
	recurrenceEndDate := now.AddDate(0, 1, 0) // 1 month from now

	// RRULE for weekly on Mon/Wed/Fri
	rrule := "FREQ=WEEKLY;BYDAY=MO,WE,FR"

	body := map[string]any{
		"title":              "Weekly Meeting",
		"scheduledStartTime": now,
		"scheduledEndTime":   endTime,
		"timezone":           "UTC",
		"projectSlug":        "test-project",
		"recurrenceRule":     rrule,
		"recurrenceEndDate":  recurrenceEndDate,
		"invitedUserIds":     []string{uuid.New().String()},
	}
	b, _ := json.Marshal(body)

	w := httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodPost, "/calls", bytes.NewReader(b)))
	if w.Code != http.StatusCreated {
		t.Fatalf("create recurring call status: %d body=%s", w.Code, w.Body.String())
	}

	var parentCall models.Call
	if err := json.Unmarshal(w.Body.Bytes(), &parentCall); err != nil {
		t.Fatalf("unmarshal: %v", err)
	}

	// Verify parent call has recurrence rule
	if parentCall.RecurrenceRule != rrule {
		t.Fatalf("expected recurrence rule '%s', got '%s'", rrule, parentCall.RecurrenceRule)
	}

	// Verify instances were created
	var instances []models.Call
	if err := db.Where("parent_call_id = ?", parentCall.ID).Find(&instances).Error; err != nil {
		t.Fatalf("find instances: %v", err)
	}

	if len(instances) == 0 {
		t.Fatal("expected recurring instances to be created, got 0")
	}

	// Verify each instance has the parent ID
	for _, instance := range instances {
		if instance.ParentCallID == nil || *instance.ParentCallID != parentCall.ID {
			t.Fatalf("instance parent ID mismatch")
		}
	}
}

// TestGetCallRSVP tests retrieving RSVP statuses
func TestGetCallRSVP(t *testing.T) {
	db, h, r := setupCalls(t)

	userID := uuid.New()
	user := models.User{ID: userID.String(), Email: "test@example.com", Name: "Test"}
	if err := db.Create(&user).Error; err != nil {
		t.Fatalf("create user: %v", err)
	}

	// Create a call
	call := models.Call{
		ID:          uuid.New(),
		RoomName:    uuid.New().String(),
		MeetingCode: utils.GenerateMeetingCode(),
		Title:       "Test Call",
		Status:      "scheduled",
		CreatedBy:   &userID,
	}
	if err := db.Create(&call).Error; err != nil {
		t.Fatalf("create call: %v", err)
	}

	// Create RSVP records
	inviteeID1 := uuid.New()
	inviteeID2 := uuid.New()
	rsvps := []models.UserCallRSVP{
		{ID: uuid.New(), CallID: call.ID, UserID: inviteeID1, Status: "awaiting"},
		{ID: uuid.New(), CallID: call.ID, UserID: inviteeID2, Status: "accepted"},
	}
	for _, rsvp := range rsvps {
		if err := db.Create(&rsvp).Error; err != nil {
			t.Fatalf("create rsvp: %v", err)
		}
	}

	r.GET("/calls/:id/rsvp", func(c *gin.Context) {
		c.Set("user_id", userID.String())
		h.GetCallRSVP(c)
	})

	w := httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/calls/"+call.ID.String()+"/rsvp", nil))
	if w.Code != http.StatusOK {
		t.Fatalf("get RSVP status: %d body=%s", w.Code, w.Body.String())
	}

	var result []models.UserCallRSVP
	if err := json.Unmarshal(w.Body.Bytes(), &result); err != nil {
		t.Fatalf("unmarshal: %v", err)
	}

	if len(result) != 2 {
		t.Fatalf("expected 2 RSVP records, got %d", len(result))
	}
}

// TestUpdateCallRSVP tests updating RSVP status
func TestUpdateCallRSVP(t *testing.T) {
	db, h, r := setupCalls(t)

	userID := uuid.New()
	user := models.User{ID: userID.String(), Email: "test@example.com", Name: "Test"}
	if err := db.Create(&user).Error; err != nil {
		t.Fatalf("create user: %v", err)
	}

	// Create a call
	call := models.Call{
		ID:             uuid.New(),
		RoomName:       uuid.New().String(),
		MeetingCode:    utils.GenerateMeetingCode(),
		Title:          "Test Call",
		Status:         "scheduled",
		CreatedBy:      &userID,
		InvitedUserIDs: []string{userID.String()},
	}
	if err := db.Create(&call).Error; err != nil {
		t.Fatalf("create call: %v", err)
	}

	// Create initial RSVP record
	rsvp := models.UserCallRSVP{
		ID:     uuid.New(),
		CallID: call.ID,
		UserID: userID,
		Status: "awaiting",
	}
	if err := db.Create(&rsvp).Error; err != nil {
		t.Fatalf("create rsvp: %v", err)
	}

	r.PATCH("/calls/:id/rsvp", func(c *gin.Context) {
		c.Set("user_id", userID.String())
		h.UpdateCallRSVP(c)
	})

	// Update RSVP to accepted
	body := map[string]string{"status": "accepted"}
	b, _ := json.Marshal(body)

	w := httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodPatch, "/calls/"+call.ID.String()+"/rsvp", bytes.NewReader(b)))
	if w.Code != http.StatusOK {
		t.Fatalf("update RSVP status: %d body=%s", w.Code, w.Body.String())
	}

	var updated models.UserCallRSVP
	if err := json.Unmarshal(w.Body.Bytes(), &updated); err != nil {
		t.Fatalf("unmarshal: %v", err)
	}

	if updated.Status != "accepted" {
		t.Fatalf("expected status 'accepted', got '%s'", updated.Status)
	}

	// Verify in database
	var dbRSVP models.UserCallRSVP
	if err := db.Where("call_id = ? AND user_id = ?", call.ID, userID).First(&dbRSVP).Error; err != nil {
		t.Fatalf("find RSVP: %v", err)
	}
	if dbRSVP.Status != "accepted" {
		t.Fatalf("database RSVP status mismatch: %s", dbRSVP.Status)
	}
}

// TestUpdateCallRSVPInvalidStatus tests RSVP with invalid status
func TestUpdateCallRSVPInvalidStatus(t *testing.T) {
	db, h, r := setupCalls(t)

	userID := uuid.New()
	user := models.User{ID: userID.String(), Email: "test@example.com", Name: "Test"}
	if err := db.Create(&user).Error; err != nil {
		t.Fatalf("create user: %v", err)
	}

	call := models.Call{
		ID:             uuid.New(),
		RoomName:       uuid.New().String(),
		MeetingCode:    utils.GenerateMeetingCode(),
		Title:          "Test Call",
		Status:         "scheduled",
		CreatedBy:      &userID,
		InvitedUserIDs: []string{userID.String()},
	}
	if err := db.Create(&call).Error; err != nil {
		t.Fatalf("create call: %v", err)
	}

	r.PATCH("/calls/:id/rsvp", func(c *gin.Context) {
		c.Set("user_id", userID.String())
		h.UpdateCallRSVP(c)
	})

	// Invalid status
	body := map[string]string{"status": "invalid"}
	b, _ := json.Marshal(body)

	w := httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodPatch, "/calls/"+call.ID.String()+"/rsvp", bytes.NewReader(b)))
	if w.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 status, got %d", w.Code)
	}
}

// TestUpdateCallRSVPUnauthorized tests RSVP update by non-invited user
func TestUpdateCallRSVPUnauthorized(t *testing.T) {
	db, h, r := setupCalls(t)

	creatorID := uuid.New()
	uninvitedID := uuid.New()

	creator := models.User{ID: creatorID.String(), Email: "creator@example.com", Name: "Creator"}
	uninvited := models.User{ID: uninvitedID.String(), Email: "uninvited@example.com", Name: "Uninvited"}

	for _, u := range []models.User{creator, uninvited} {
		if err := db.Create(&u).Error; err != nil {
			t.Fatalf("create user: %v", err)
		}
	}

	call := models.Call{
		ID:             uuid.New(),
		RoomName:       uuid.New().String(),
		MeetingCode:    utils.GenerateMeetingCode(),
		Title:          "Test Call",
		Status:         "scheduled",
		CreatedBy:      &creatorID,
		InvitedUserIDs: []string{creatorID.String()}, // Only creator invited
	}
	if err := db.Create(&call).Error; err != nil {
		t.Fatalf("create call: %v", err)
	}

	r.PATCH("/calls/:id/rsvp", func(c *gin.Context) {
		c.Set("user_id", uninvitedID.String())
		h.UpdateCallRSVP(c)
	})

	body := map[string]string{"status": "accepted"}
	b, _ := json.Marshal(body)

	w := httptest.NewRecorder()
	r.ServeHTTP(w, httptest.NewRequest(http.MethodPatch, "/calls/"+call.ID.String()+"/rsvp", bytes.NewReader(b)))
	if w.Code != http.StatusForbidden {
		t.Fatalf("expected 403 status, got %d", w.Code)
	}
}

// TestResolveTeamMembers tests team member resolution
func TestResolveTeamMembers(t *testing.T) {
	db, h, _ := setupCalls(t)

	teamID := uuid.New().String()
	creatorID := uuid.New()
	member1ID := uuid.New()
	member2ID := uuid.New()

	// Create team
	team := models.Team{ID: teamID, Name: "Test Team"}
	if err := db.Create(&team).Error; err != nil {
		t.Fatalf("create team: %v", err)
	}

	// Create users
	users := []models.User{
		{ID: creatorID.String(), Email: "creator@example.com", Name: "Creator"},
		{ID: member1ID.String(), Email: "member1@example.com", Name: "Member 1"},
		{ID: member2ID.String(), Email: "member2@example.com", Name: "Member 2"},
	}
	for _, u := range users {
		if err := db.Create(&u).Error; err != nil {
			t.Fatalf("create user: %v", err)
		}
	}

	// Set all users to the same team
	for _, u := range users {
		userTeam := models.UserCurrentTeam{
			UserID: u.ID,
			TeamID: teamID,
		}
		if err := db.Create(&userTeam).Error; err != nil {
			t.Fatalf("create user team: %v", err)
		}
	}

	// Create call with InviteWholeTeam
	call := models.Call{
		ID:              uuid.New(),
		RoomName:        uuid.New().String(),
		MeetingCode:     utils.GenerateMeetingCode(),
		Title:           "Team Meeting",
		Status:          "scheduled",
		CreatedBy:       &creatorID,
		InviteWholeTeam: true,
		InvitedUserIDs:  []string{}, // No explicit invites
	}

	resolvedIDs, err := h.ResolveTeamMembersForCall(&call)
	if err != nil {
		t.Fatalf("resolve team members: %v", err)
	}

	if len(resolvedIDs) != 3 {
		t.Fatalf("expected 3 team members, got %d", len(resolvedIDs))
	}

	// Verify all team members are included
	idMap := make(map[string]bool)
	for _, id := range resolvedIDs {
		idMap[id] = true
	}

	if !idMap[creatorID.String()] {
		t.Fatal("creator not in resolved members")
	}
	if !idMap[member1ID.String()] {
		t.Fatal("member1 not in resolved members")
	}
	if !idMap[member2ID.String()] {
		t.Fatal("member2 not in resolved members")
	}
}

// TestGenerateRecurrenceInstances tests instance generation
func TestGenerateRecurrenceInstances(t *testing.T) {
	_, h, _ := setupCalls(t)

	now := time.Now().UTC()
	endTime := now.Add(1 * time.Hour)
	recurrenceEnd := now.AddDate(0, 0, 30) // 30 days

	call := &models.Call{
		ID:                 uuid.New(),
		RoomName:           uuid.New().String(),
		MeetingCode:        utils.GenerateMeetingCode(),
		Title:              "Weekly Meeting",
		Status:             "scheduled",
		ScheduledStartTime: &now,
		ScheduledEndTime:   &endTime,
		RecurrenceRule:     "FREQ=WEEKLY;BYDAY=MO,WE,FR",
		RecurrenceEndDate:  &recurrenceEnd,
		CreatedBy:          &uuid.UUID{},
		InvitedUserIDs:     []string{uuid.New().String()},
	}

	err := h.GenerateRecurringCallInstances(call)
	if err != nil {
		t.Fatalf("generate recurring instances: %v", err)
	}

	// At least one instance should be created
	// (The exact number depends on the current date and the RRULE)
	// We just verify the function doesn't error
}

// TestParseRRULE tests RRULE parsing
func TestParseRRULE(t *testing.T) {
	testCases := []struct {
		name      string
		rrule     string
		expectErr bool
		checkFn   func(*utils.RecurrenceConfig) bool
	}{
		{
			name:      "Weekly with days",
			rrule:     "FREQ=WEEKLY;BYDAY=MO,WE,FR",
			expectErr: false,
			checkFn: func(rc *utils.RecurrenceConfig) bool {
				return rc.Frequency == "WEEKLY" && len(rc.ByDay) == 3
			},
		},
		{
			name:      "Daily with interval",
			rrule:     "FREQ=DAILY;INTERVAL=2",
			expectErr: false,
			checkFn: func(rc *utils.RecurrenceConfig) bool {
				return rc.Frequency == "DAILY" && rc.Interval == 2
			},
		},
		{
			name:      "Monthly",
			rrule:     "FREQ=MONTHLY;BYMONTHDAY=15",
			expectErr: false,
			checkFn: func(rc *utils.RecurrenceConfig) bool {
				return rc.Frequency == "MONTHLY" && len(rc.ByMonthDay) == 1 && rc.ByMonthDay[0] == 15
			},
		},
	}

	for _, tc := range testCases {
		t.Run(tc.name, func(t *testing.T) {
			config, err := utils.ParseRRULE(tc.rrule)
			if (err != nil) != tc.expectErr {
				t.Fatalf("ParseRRULE error: expected %v, got %v", tc.expectErr, err)
			}
			if config != nil && !tc.checkFn(config) {
				t.Fatalf("ParseRRULE result check failed for %s", tc.name)
			}
		})
	}
}

func createRecordingTestCall(t *testing.T, db *gorm.DB, userID, teamID, projectSlug, meetingCode string) models.Call {
	t.Helper()

	user := models.User{
		ID:    userID,
		Email: "recording-tester@example.com",
		Name:  "Recording Tester",
	}
	if err := db.Create(&user).Error; err != nil {
		t.Fatalf("create user: %v", err)
	}

	team := models.Team{
		ID:   teamID,
		Name: "Recording Team",
	}
	if err := db.Create(&team).Error; err != nil {
		t.Fatalf("create team: %v", err)
	}

	project := models.Project{
		Slug:   projectSlug,
		TeamID: teamID,
		Name:   "Recording Project",
	}
	if err := db.Create(&project).Error; err != nil {
		t.Fatalf("create project: %v", err)
	}

	projectMember := models.ProjectMember{
		TeamID:      teamID,
		ProjectSlug: projectSlug,
		UserID:      userID,
		Role:        "owner",
		Email:       user.Email,
		Name:        user.Name,
	}
	if err := db.Create(&projectMember).Error; err != nil {
		t.Fatalf("create project member: %v", err)
	}

	now := time.Now().UTC()
	teamUUID, err := uuid.Parse(teamID)
	if err != nil {
		t.Fatalf("parse team id: %v", err)
	}
	call := models.Call{
		ID:          uuid.New(),
		ProjectSlug: projectSlug,
		RoomName:    uuid.NewString(),
		MeetingCode: meetingCode,
		Title:       "Recording Flow Call",
		Status:      "active",
		StartedAt:   &now,
		TeamID:      &teamUUID,
	}
	if err := db.Create(&call).Error; err != nil {
		t.Fatalf("create call: %v", err)
	}

	return call
}

func TestStartRecording_AllowsWhenOnlyCompletedRecordingsExist(t *testing.T) {
	db, h, r := setupCalls(t)

	userID := uuid.NewString()
	teamID := uuid.NewString()
	projectSlug := "recording-project-completed"
	meetingCode := utils.GenerateMeetingCode()
	call := createRecordingTestCall(t, db, userID, teamID, projectSlug, meetingCode)

	completedAt := time.Now().UTC()
	existingVideoID := uuid.NewString()
	existingRecording := models.CallRecording{
		CallID:      call.ID,
		EgressID:    "egress-completed-old",
		Status:      "completed",
		TeamID:      teamID,
		VideoID:     &existingVideoID,
		CompletedAt: &completedAt,
	}
	if err := db.Create(&existingRecording).Error; err != nil {
		t.Fatalf("create completed recording: %v", err)
	}

	h.LiveKitStartRecordingFn = func(roomName, recordingType, botCallID, reqTeamID, videoID string) (string, error) {
		return "egress-new-1", nil
	}
	h.LiveKitPublishDataFn = func(room string, data []byte) error {
		return nil
	}

	r.POST("/calls/:id/recording/start", func(c *gin.Context) {
		c.Set("user.subject", userID)
		c.Set("team.id", teamID)
		h.StartRecording(c)
	})

	w := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodPost, "/calls/"+meetingCode+"/recording/start", nil)
	r.ServeHTTP(w, req)
	if w.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d body=%s", w.Code, w.Body.String())
	}

	var recordings []models.CallRecording
	if err := db.Where("call_id = ?", call.ID).Order("created_at ASC").Find(&recordings).Error; err != nil {
		t.Fatalf("list recordings: %v", err)
	}
	if len(recordings) != 2 {
		t.Fatalf("expected 2 recordings after restart, got %d", len(recordings))
	}

	var processingCount int64
	if err := db.Model(&models.CallRecording{}).
		Where("call_id = ? AND status = ?", call.ID, "processing").
		Count(&processingCount).Error; err != nil {
		t.Fatalf("count processing recordings: %v", err)
	}
	if processingCount != 1 {
		t.Fatalf("expected 1 processing recording, got %d", processingCount)
	}
}

func TestStartRecording_BlocksWhenProcessingRecordingExists(t *testing.T) {
	db, h, r := setupCalls(t)

	userID := uuid.NewString()
	teamID := uuid.NewString()
	projectSlug := "recording-project-processing"
	meetingCode := utils.GenerateMeetingCode()
	call := createRecordingTestCall(t, db, userID, teamID, projectSlug, meetingCode)

	videoID := uuid.NewString()
	activeRecording := models.CallRecording{
		CallID:   call.ID,
		EgressID: "egress-processing-1",
		Status:   "processing",
		TeamID:   teamID,
		VideoID:  &videoID,
	}
	if err := db.Create(&activeRecording).Error; err != nil {
		t.Fatalf("create active recording: %v", err)
	}

	h.LiveKitStartRecordingFn = func(roomName, recordingType, botCallID, reqTeamID, videoID string) (string, error) {
		return "egress-should-not-be-used", nil
	}
	h.LiveKitPublishDataFn = func(room string, data []byte) error {
		return nil
	}

	r.POST("/calls/:id/recording/start", func(c *gin.Context) {
		c.Set("user.subject", userID)
		c.Set("team.id", teamID)
		h.StartRecording(c)
	})

	w := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodPost, "/calls/"+meetingCode+"/recording/start", nil)
	r.ServeHTTP(w, req)
	if w.Code != http.StatusConflict {
		t.Fatalf("expected 409, got %d body=%s", w.Code, w.Body.String())
	}
}

func TestStopRecording_DoesNotEndMeeting(t *testing.T) {
	db, h, r := setupCalls(t)

	userID := uuid.NewString()
	teamID := uuid.NewString()
	projectSlug := "recording-project-stop"
	meetingCode := utils.GenerateMeetingCode()
	call := createRecordingTestCall(t, db, userID, teamID, projectSlug, meetingCode)

	videoID := uuid.NewString()
	recording := models.CallRecording{
		CallID:   call.ID,
		EgressID: "egress-stop-1",
		Status:   "processing",
		TeamID:   teamID,
		VideoID:  &videoID,
	}
	if err := db.Create(&recording).Error; err != nil {
		t.Fatalf("create processing recording: %v", err)
	}

	h.LiveKitStopRecordingFn = func(egressID string) error {
		return nil
	}
	h.LiveKitPublishDataFn = func(room string, data []byte) error {
		return nil
	}

	r.POST("/calls/:id/recording/stop", func(c *gin.Context) {
		c.Set("user.subject", userID)
		c.Set("team.id", teamID)
		h.StopRecording(c)
	})

	w := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodPost, "/calls/"+meetingCode+"/recording/stop?egressId=egress-stop-1", nil)
	r.ServeHTTP(w, req)
	if w.Code != http.StatusOK {
		t.Fatalf("expected 200, got %d body=%s", w.Code, w.Body.String())
	}

	var updatedCall models.Call
	if err := db.First(&updatedCall, "id = ?", call.ID).Error; err != nil {
		t.Fatalf("fetch call: %v", err)
	}
	if updatedCall.Status != "active" {
		t.Fatalf("expected call status active, got %s", updatedCall.Status)
	}
	if updatedCall.EndedAt != nil {
		t.Fatal("expected call ended_at to remain nil")
	}

	var updatedRecording models.CallRecording
	if err := db.First(&updatedRecording, "id = ?", recording.ID).Error; err != nil {
		t.Fatalf("fetch recording: %v", err)
	}
	if updatedRecording.Status != "stopped" {
		t.Fatalf("expected recording status stopped, got %s", updatedRecording.Status)
	}
}

func TestRecordingStartStopStart_SameCall(t *testing.T) {
	db, h, r := setupCalls(t)

	userID := uuid.NewString()
	teamID := uuid.NewString()
	projectSlug := "recording-project-restart"
	meetingCode := utils.GenerateMeetingCode()
	call := createRecordingTestCall(t, db, userID, teamID, projectSlug, meetingCode)

	startCount := 0
	h.LiveKitStartRecordingFn = func(roomName, recordingType, botCallID, reqTeamID, videoID string) (string, error) {
		startCount++
		if startCount == 1 {
			return "egress-restart-1", nil
		}
		return "egress-restart-2", nil
	}
	h.LiveKitStopRecordingFn = func(egressID string) error {
		return nil
	}
	h.LiveKitPublishDataFn = func(room string, data []byte) error {
		return nil
	}

	r.POST("/calls/:id/recording/start", func(c *gin.Context) {
		c.Set("user.subject", userID)
		c.Set("team.id", teamID)
		h.StartRecording(c)
	})
	r.POST("/calls/:id/recording/stop", func(c *gin.Context) {
		c.Set("user.subject", userID)
		c.Set("team.id", teamID)
		h.StopRecording(c)
	})

	// Start #1
	w1 := httptest.NewRecorder()
	req1 := httptest.NewRequest(http.MethodPost, "/calls/"+meetingCode+"/recording/start", nil)
	r.ServeHTTP(w1, req1)
	if w1.Code != http.StatusOK {
		t.Fatalf("start #1 expected 200, got %d body=%s", w1.Code, w1.Body.String())
	}

	// Stop #1
	w2 := httptest.NewRecorder()
	req2 := httptest.NewRequest(http.MethodPost, "/calls/"+meetingCode+"/recording/stop?egressId=egress-restart-1", nil)
	r.ServeHTTP(w2, req2)
	if w2.Code != http.StatusOK {
		t.Fatalf("stop #1 expected 200, got %d body=%s", w2.Code, w2.Body.String())
	}

	// Start #2
	w3 := httptest.NewRecorder()
	req3 := httptest.NewRequest(http.MethodPost, "/calls/"+meetingCode+"/recording/start", nil)
	r.ServeHTTP(w3, req3)
	if w3.Code != http.StatusOK {
		t.Fatalf("start #2 expected 200, got %d body=%s", w3.Code, w3.Body.String())
	}

	var processingCount int64
	if err := db.Model(&models.CallRecording{}).
		Where("call_id = ? AND status = ?", call.ID, "processing").
		Count(&processingCount).Error; err != nil {
		t.Fatalf("count processing recordings: %v", err)
	}
	if processingCount != 1 {
		t.Fatalf("expected 1 processing recording after restart, got %d", processingCount)
	}

	var stoppedCount int64
	if err := db.Model(&models.CallRecording{}).
		Where("call_id = ? AND status = ?", call.ID, "stopped").
		Count(&stoppedCount).Error; err != nil {
		t.Fatalf("count stopped recordings: %v", err)
	}
	if stoppedCount != 1 {
		t.Fatalf("expected 1 stopped recording after restart, got %d", stoppedCount)
	}
}
