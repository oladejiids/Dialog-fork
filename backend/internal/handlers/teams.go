package handlers

import (
	"bytes"
	"crypto/rand"
	"fmt"
	"image"
	_ "image/jpeg"
	_ "image/png"
	"io"
	"log/slog"
	"math/big"
	"net/http"
	"path"
	"strings"
	"time"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/config"
	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

// loadTeamBrand returns the team display name and its uploaded logo bytes
// (PNG/JPEG) for use in PDF exports. Any failure returns empty values — the
// caller can proceed without branding.
func (h *Handler) loadTeamBrand(c *gin.Context, teamID string) (string, []byte, string) {
	var team models.Team
	if err := h.DB.First(&team, "id = ?", teamID).Error; err != nil {
		return "", nil, ""
	}
	if team.LogoStorageKey == "" {
		return team.Name, nil, ""
	}
	rc, _, _, err := h.Store.Get(c.Request.Context(), team.LogoStorageKey)
	if err != nil {
		return team.Name, nil, ""
	}
	defer rc.Close()
	data, err := io.ReadAll(rc)
	if err != nil {
		return team.Name, nil, ""
	}
	return team.Name, data, team.LogoContentType
}

// teamDTO builds the wire-format Team response from a models.Team, computing
// the logo URL when a logo has been uploaded.
func (h *Handler) teamDTO(t models.Team) Team {
	dto := Team{
		ID:        t.ID,
		Name:      t.Name,
		Icon:      t.Icon,
		Type:      t.Type,
		CreatedAt: t.CreatedAt.Format(time.RFC3339),
		UpdatedAt: t.UpdatedAt.Format(time.RFC3339),
	}
	if strings.TrimSpace(t.LogoStorageKey) != "" {
		dto.LogoURL = h.apiURL("/teams/" + t.ID + "/logo")
	}
	return dto
}

// ListTeamMembers godoc
//
//	@Summary	List team members
//	@Tags		teams
//	@Produce	json
//	@Param		teamId	path		string	true	"Team ID"
//	@Success	200		{array}		ProjectMember
//	@Failure	500		{object}	ErrorEnvelope
//	@Router		/teams/{teamId}/members [get]
func (h *Handler) ListTeamMembers(c *gin.Context) {
	teamID := c.Param("teamId")
	search := strings.ToLower(strings.TrimSpace(c.Query("q")))
	var members []models.TeamMember
	q := h.DB.Where("team_id = ?", teamID)
	if search != "" {
		like := "%" + search + "%"
		q = q.Where("LOWER(COALESCE(name, '')) LIKE ? OR LOWER(COALESCE(email, '')) LIKE ? OR LOWER(COALESCE(user_id, '')) LIKE ?", like, like, like)
	}
	if err := q.Find(&members).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}

	// Get video counts for each member
	type VideoCountResult struct {
		UploadedByID string
		Count        int64
	}
	var videoCounts []VideoCountResult
	h.DB.Model(&models.Video{}).
		Select("uploaded_by_id, COUNT(*) as count").
		Where("team_id = ? AND uploaded_by_id IS NOT NULL", teamID).
		Group("uploaded_by_id").
		Scan(&videoCounts)

	// Create a map for quick lookup
	countMap := make(map[string]int)
	for _, vc := range videoCounts {
		countMap[vc.UploadedByID] = int(vc.Count)
	}

	// Get last authed times for each member
	type LastAuthedResult struct {
		ID           string
		LastAuthedAt *time.Time
	}
	var lastAuthedTimes []LastAuthedResult
	h.DB.Model(&models.User{}).
		Select("id, last_authed_at").
		Where("id IN ?", func() []string {
			ids := make([]string, len(members))
			for i, m := range members {
				ids[i] = m.UserID
			}
			return ids
		}()).
		Scan(&lastAuthedTimes)

	// Create a map for quick lookup
	lastSeenMap := make(map[string]*time.Time)
	for _, lat := range lastAuthedTimes {
		lastSeenMap[lat.ID] = lat.LastAuthedAt
	}

	out := make([]TeamMemberItem, 0, len(members))
	for _, m := range members {
		if m.Name == "" || m.Name == m.Email {
			name := h.getUserName(m.UserID)
			if name != "" {
				m.Name = name
			}
		}
		item := TeamMemberItem{
			UserID:     m.UserID,
			Email:      m.Email,
			Name:       m.Name,
			Role:       m.Role,
			AvatarURL:  gravatarURL(m.Email),
			VideoCount: countMap[m.UserID],
		}
		if m.WorkMode != nil {
			workMode := string(*m.WorkMode)
			item.WorkMode = &workMode
		}
		item.BasePayoutOverride = m.BasePayoutOverride
		if m.ServiceTier != nil {
			serviceTier := string(*m.ServiceTier)
			item.ServiceTier = &serviceTier
		}
		item.MonthlyRate = m.MonthlyRate
		if m.PaySchedule != nil {
			paySchedule := string(*m.PaySchedule)
			item.PaySchedule = &paySchedule
		}
		if lastSeen := lastSeenMap[m.UserID]; lastSeen != nil {
			formatted := lastSeen.Format(time.RFC3339)
			item.LastSeenAt = &formatted
		}
		out = append(out, item)
	}
	c.JSON(http.StatusOK, out)
}

// ListMyTeams godoc
//
//	@Summary	List teams for current user
//	@Tags		teams
//	@Produce	json
//	@Success	200	{array}		ListMyTeamsItem
//	@Failure	500	{object}	ErrorEnvelope
//	@Router		/teams [get]
func (h *Handler) ListMyTeams(c *gin.Context) {
	uid := currentUserID(c)
	var teams []models.Team

	// Super admin sees all teams
	if config.IsSuperAdmin(uid) {
		if err := h.DB.
			Model(&models.Team{}).
			Order("teams.name ASC").
			Find(&teams).Error; err != nil {
			respondError(c, http.StatusInternalServerError, "db error")
			return
		}
	} else {
		// Regular users only see teams they're members of
		if err := h.DB.
			Model(&models.Team{}).
			Joins("JOIN team_members tm ON tm.team_id = teams.id").
			Where("tm.user_id = ?", uid).
			Order("teams.name ASC").
			Find(&teams).Error; err != nil {
			respondError(c, http.StatusInternalServerError, "db error")
			return
		}
	}

	out := make([]Team, 0, len(teams))
	for _, t := range teams {
		out = append(out, h.teamDTO(t))
	}
	c.JSON(http.StatusOK, out)
}

// UpdateTeam godoc
//
//	@Summary	Edit team properties
//	@Tags		teams
//	@Accept		json
//	@Produce	json
//	@Param		teamId	path		string				true	"Team ID"
//	@Param		request	body		UpdateTeamRequest	true	"Team update payload"
//	@Success	200		{object}	CreateTeamResponse
//	@Failure	400		{object}	ErrorEnvelope
//	@Failure	403		{object}	ErrorEnvelope
//	@Failure	404		{object}	ErrorEnvelope
//	@Failure	500		{object}	ErrorEnvelope
//	@Router		/teams/{teamId} [patch]
func (h *Handler) UpdateTeam(c *gin.Context) {
	teamID := c.Param("teamId")

	// Only owners can edit team properties
	uid := currentUserID(c)
	emailAny, _ := c.Get("user.email")
	email, _ := emailAny.(string)
	var cnt int64
	q := h.DB.Model(&models.TeamMember{}).Where("team_id = ? AND role = 'owner'", teamID)
	if email != "" {
		q = q.Where("(user_id = ? OR email = ?)", uid, email)
	} else {
		q = q.Where("user_id = ?", uid)
	}
	if err := q.Count(&cnt).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}
	if cnt == 0 {
		respondError(c, http.StatusForbidden, "forbidden")
		return
	}

	var team models.Team
	if err := h.DB.First(&team, "id = ?", teamID).Error; err != nil {
		respondError(c, http.StatusNotFound, "team not found")
		return
	}

	var body struct {
		Name    *string `json:"name"`
		Icon    *string `json:"icon"`
		Type    *string `json:"type"`
		LogoURL *string `json:"logoUrl"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		respondError(c, http.StatusBadRequest, "invalid request")
		return
	}

	if body.Name != nil {
		n := strings.TrimSpace(*body.Name)
		if n == "" {
			respondError(c, http.StatusBadRequest, "name cannot be empty")
			return
		}
		team.Name = n
	}
	if body.Icon != nil {
		team.Icon = strings.TrimSpace(*body.Icon)
	}
	if body.Type != nil {
		team.Type = strings.TrimSpace(*body.Type)
	}
	// Only an empty string is accepted here — it clears the uploaded logo.
	// New logos are set via POST /teams/:teamId/logo which writes the storage
	// key directly. A non-empty logoUrl is ignored (not supported as external).
	clearLogo := false
	if body.LogoURL != nil && strings.TrimSpace(*body.LogoURL) == "" && team.LogoStorageKey != "" {
		clearLogo = true
	}

	// Track changes for audit log
	changes := make(map[string]any)
	if body.Name != nil {
		changes["name"] = team.Name
	}
	if body.Icon != nil {
		changes["icon"] = team.Icon
	}
	if body.Type != nil {
		changes["type"] = team.Type
	}
	if clearLogo {
		changes["logo"] = "cleared"
		oldKey := team.LogoStorageKey
		team.LogoStorageKey = ""
		team.LogoContentType = ""
		// Best-effort removal from object storage — don't block the update.
		if h.Store != nil && oldKey != "" {
			_ = h.Store.Delete(c.Request.Context(), oldKey)
		}
	}

	if err := h.DB.Save(&team).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}

	// Log team update
	if len(changes) > 0 {
		attrs := []any{
			"event", "team.updated",
			"user_id", uid,
			"team_id", team.ID,
			"team_name", team.Name,
		}
		for k, v := range changes {
			attrs = append(attrs, "change."+k, v)
		}
		slog.Info("team updated", attrs...)
	}

	c.JSON(http.StatusOK, h.teamDTO(team))
}

// CreateTeam godoc
//
//	@Summary	Create a team
//	@Tags		teams
//	@Accept		json
//	@Produce	json
//	@Param		request	body		CreateTeamRequest	true	"Team payload"
//	@Success	201		{object}	CreateTeamResponse
//	@Failure	400		{object}	ErrorEnvelope
//	@Failure	500		{object}	ErrorEnvelope
//	@Router		/teams [post]
func (h *Handler) CreateTeam(c *gin.Context) {
	var body struct {
		Name string `json:"name"`
		Icon string `json:"icon"`
		Type string `json:"type"`
	}
	if err := c.ShouldBindJSON(&body); err != nil || strings.TrimSpace(body.Name) == "" {
		respondError(c, http.StatusBadRequest, "invalid request")
		return
	}
	t := models.Team{ID: uuid.NewString(), Name: strings.TrimSpace(body.Name), Icon: strings.TrimSpace(body.Icon), Type: strings.TrimSpace(body.Type)}
	if err := h.DB.Create(&t).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}
	uid := currentUserID(c)
	emailAny, _ := c.Get("user.email")
	email, _ := emailAny.(string)
	nameAny, _ := c.Get("user.name")
	name, _ := nameAny.(string)
	if name == "" {
		name = email // fallback to email if name not available
	}
	// Add creator as owner
	_ = h.DB.Create(&models.TeamMember{TeamID: t.ID, UserID: uid, Email: email, Name: name, Role: "owner"}).Error

	// Bootstrap reflections project for every new team.
	reflectionsProject := models.Project{
		TeamID: t.ID,
		Slug:   "reflections",
		Name:   "Reflections",
	}
	if err := h.DB.Clauses(clause.OnConflict{
		Columns:   []clause.Column{{Name: "team_id"}, {Name: "slug"}},
		DoNothing: true,
	}).Create(&reflectionsProject).Error; err != nil {
		slog.Warn("failed to bootstrap reflections project", "team_id", t.ID, "error", err)
	} else if uid != "" {
		reflectionsMember := models.ProjectMember{
			TeamID:      t.ID,
			ProjectSlug: "reflections",
			UserID:      uid,
			Email:       email,
			Name:        name,
			Role:        "owner",
		}
		if err := h.DB.Clauses(clause.OnConflict{
			Columns:   []clause.Column{{Name: "team_id"}, {Name: "project_slug"}, {Name: "user_id"}},
			DoNothing: true,
		}).Create(&reflectionsMember).Error; err != nil {
			slog.Warn("failed to bootstrap reflections project owner", "team_id", t.ID, "user_id", uid, "error", err)
		}
	}

	// Log team creation
	slog.Info("team created",
		"event", "team.created",
		"user_id", uid,
		"team_id", t.ID,
		"team_name", t.Name,
	)

	c.JSON(http.StatusCreated, h.teamDTO(t))
}

// InviteTeamMembers godoc
//
//	@Summary	Add members to a team directly
//	@Tags		teams
//	@Accept		json
//	@Produce	json
//	@Param		teamId	path		string						true	"Team ID"
//	@Param		request	body		InviteTeamMembersRequest	true	"Add members payload"
//	@Success	200		{object}	AddTeamMembersResponse
//	@Failure	400		{object}	ErrorEnvelope
//	@Failure	403		{object}	ErrorEnvelope
//	@Failure	500		{object}	ErrorEnvelope
//	@Router		/teams/{teamId}/members [post]
func (h *Handler) InviteTeamMembers(c *gin.Context) {
	var body struct {
		UserIds []string `json:"userIds"`
		Role    string   `json:"role"`
	}
	if err := c.ShouldBindJSON(&body); err != nil || len(body.UserIds) == 0 {
		respondError(c, http.StatusBadRequest, "invalid request")
		return
	}
	if body.Role == "" {
		body.Role = "member"
	}
	teamID := c.Param("teamId")

	// Only owners can add members
	uid := currentUserID(c)
	emailAny, _ := c.Get("user.email")
	email, _ := emailAny.(string)
	var cnt int64
	q := h.DB.Model(&models.TeamMember{}).Where("team_id = ? AND role = 'owner'", teamID)
	if email != "" {
		q = q.Where("(user_id = ? OR email = ?)", uid, email)
	} else {
		q = q.Where("user_id = ?", uid)
	}
	if err := q.Count(&cnt).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}
	if cnt == 0 {
		respondError(c, http.StatusForbidden, "forbidden")
		return
	}

	added := []AddTeamMembersItem{}
	skipped := []SkippedTeamMemberItem{}
	// Directly add members
	for _, userId := range body.UserIds {
		tm := models.TeamMember{
			TeamID:  teamID,
			UserID:  userId,
			Email:   "", // Can be filled if needed
			Name:    "",
			Role:    body.Role,
			AddedAt: time.Now().UTC(),
		}
		if err := h.DB.Clauses(clause.OnConflict{
			Columns:   []clause.Column{{Name: "team_id"}, {Name: "user_id"}},
			DoNothing: true,
		}).Create(&tm).Error; err != nil {
			skipped = append(skipped, SkippedTeamMemberItem{UserID: userId, Reason: "db"})
			continue
		}
		added = append(added, AddTeamMembersItem{UserID: userId, Role: body.Role})
		// Log member addition
		slog.Info("team member added",
			"event", "team.member.added",
			"user_id", uid,
			"team_id", teamID,
			"member_user_id", userId,
			"member_email", tm.Email,
			"role", body.Role,
		)
	}
	c.JSON(http.StatusOK, AddTeamMembersResponse{Added: added, Skipped: skipped})
}

// SwitchTeam godoc
//
//	@Summary		Switch current team
//	@Description	Sets the user's active team to scope subsequent requests.
//	@Tags			teams
//	@Accept			json
//	@Produce		json
//	@Param			request	body		SwitchTeamRequest	true	"Switch payload"
//	@Success		200		{object}	SwitchTeamResponse
//	@Failure		400		{object}	ErrorEnvelope
//	@Failure		500		{object}	ErrorEnvelope
//	@Router			/teams/switch [post]
func (h *Handler) SwitchTeam(c *gin.Context) {
	var body struct {
		TeamID string `json:"teamId"`
	}
	if err := c.ShouldBindJSON(&body); err != nil || strings.TrimSpace(body.TeamID) == "" {
		respondError(c, http.StatusBadRequest, "invalid request")
		return
	}
	uid := currentUserID(c)
	// Validate team exists
	var team models.Team
	if err := h.DB.First(&team, "id = ?", body.TeamID).Error; err != nil {
		respondError(c, http.StatusBadRequest, "team not found")
		return
	}
	// Validate membership (by user ID or email), unless super admin
	if !config.IsSuperAdmin(uid) {
		emailAny, _ := c.Get("user.email")
		email, _ := emailAny.(string)
		var cnt int64
		// Build condition: team_id must match AND (user_id matches OR email matches when available)
		q := h.DB.Model(&models.TeamMember{}).Where("team_id = ?", body.TeamID)
		if email != "" {
			q = q.Where("(user_id = ? OR email = ?)", uid, email)
		} else {
			q = q.Where("user_id = ?", uid)
		}
		if err := q.Count(&cnt).Error; err != nil {
			respondError(c, http.StatusInternalServerError, "db error")
			return
		}
		if cnt == 0 {
			respondError(c, http.StatusForbidden, "not a member of team")
			return
		}
	}

	// Get current team before switching (for audit log)
	var currentTeam models.UserCurrentTeam
	h.DB.First(&currentTeam, "user_id = ?", uid)
	fromTeamID := currentTeam.TeamID

	rec := models.UserCurrentTeam{UserID: uid, TeamID: body.TeamID}
	if err := h.DB.Clauses(clause.OnConflict{
		Columns:   []clause.Column{{Name: "user_id"}},
		DoUpdates: clause.AssignmentColumns([]string{"team_id", "updated_at"}),
	}).Create(&rec).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}

	// Log team switch
	slog.Info("team switched",
		"event", "team.switched",
		"user_id", uid,
		"from_team_id", fromTeamID,
		"to_team_id", body.TeamID,
	)

	c.JSON(http.StatusOK, h.teamDTO(team))
}

// JoinTeam godoc
//
//	@Summary	Join a team using 4-digit code (role derived from invite)
//	@Tags		teams
//	@Accept		json
//	@Produce	json
//	@Param		code		path		string	true	"4-digit invite code"
//	@Param		meetingCode	body		string	false	"Optional meeting code to auto-join project"
//	@Success	200			{object}	JoinTeamResponse
//	@Failure	400			{object}	ErrorEnvelope
//	@Failure	404			{object}	ErrorEnvelope
//	@Failure	409			{object}	ErrorEnvelope
//	@Failure	410			{object}	ErrorEnvelope
//	@Router		/teams/join/{code} [post]
func (h *Handler) JoinTeam(c *gin.Context) {
	code := strings.TrimSpace(c.Param("code"))
	if len(code) != 4 {
		respondError(c, http.StatusBadRequest, "invalid code")
		return
	}
	for _, r := range code {
		if r < '0' || r > '9' {
			respondError(c, http.StatusBadRequest, "invalid code")
			return
		}
	}

	var reqBody struct {
		MeetingCode string `json:"meetingCode"`
	}
	if err := c.ShouldBindJSON(&reqBody); err != nil {
		reqBody.MeetingCode = ""
	}

	// Cleanup expired invites opportunistically
	_ = h.DB.Where("expires_at < ?", time.Now().UTC()).Delete(&models.TeamInvite{}).Error

	var inv models.TeamInvite
	if err := h.DB.First(&inv, "token = ?", code).Error; err != nil {
		respondError(c, http.StatusNotFound, "invite not found")
		return
	}
	// Check expiry
	if time.Now().UTC().After(inv.ExpiresAt) {
		// hard delete expired
		_ = h.DB.Delete(&models.TeamInvite{}, "id = ?", inv.ID).Error
		respondError(c, http.StatusGone, "invite expired")
		return
	}

	inviteRole := normalizeInviteRole(inv.Role)
	if inviteRole != inv.Role {
		// Normalize legacy/unknown roles to member for forward compatibility.
		if err := h.DB.Model(&models.TeamInvite{}).Where("id = ?", inv.ID).Update("role", inviteRole).Error; err != nil {
			slog.Warn("failed to normalize invite role", "inviteId", inv.ID, "err", err)
		} else {
			inv.Role = inviteRole
		}
	}

	uid := currentUserID(c)
	emailAny, _ := c.Get("user.email")
	email, _ := emailAny.(string)
	nameAny, _ := c.Get("user.name")
	name, _ := nameAny.(string)
	if name == "" {
		name = email // fallback
	}

	// Check if already a member
	var existing models.TeamMember
	if err := h.DB.First(&existing, "team_id = ? AND user_id = ?", inv.TeamID, uid).Error; err == nil {
		// Upgrade-only behavior: guest can be promoted to member via member invite.
		existingRole := strings.ToLower(strings.TrimSpace(existing.Role))
		if existingRole == "guest" && inviteRole == "member" {
			if err := h.DB.Model(&models.TeamMember{}).
				Where("team_id = ? AND user_id = ?", existing.TeamID, existing.UserID).
				Update("role", "member").Error; err != nil {
				respondError(c, http.StatusInternalServerError, "failed to upgrade membership")
				return
			}

			slog.Info("team member role upgraded via invite",
				"event", "team.member.upgraded",
				"user_id", uid,
				"team_id", inv.TeamID,
				"from_role", "guest",
				"to_role", "member",
				"invite_code", code,
			)
		} else {
			respondError(c, http.StatusConflict, "already a member of this team")
			return
		}
	} else if err != gorm.ErrRecordNotFound {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}

	if existing.UserID == "" {
		// New membership from invite role
		tm := models.TeamMember{
			TeamID:  inv.TeamID,
			UserID:  uid,
			Email:   email,
			Name:    name,
			Role:    inviteRole,
			AddedAt: time.Now().UTC(),
		}
		if err := h.DB.Create(&tm).Error; err != nil {
			respondError(c, http.StatusInternalServerError, err.Error())
			return
		}

		// Log team join
		slog.Info("team joined",
			"event", "team.joined",
			"user_id", uid,
			"team_id", inv.TeamID,
			"invite_code", code,
			"role", inviteRole,
		)
	}

	// Refresh selected team after successful join/upgrade.
	rec := models.UserCurrentTeam{
		UserID: uid,
		TeamID: inv.TeamID,
	}
	if err := h.DB.Clauses(clause.OnConflict{
		Columns:   []clause.Column{{Name: "user_id"}},
		DoUpdates: clause.AssignmentColumns([]string{"team_id", "updated_at"}),
	}).Create(&rec).Error; err != nil {
		slog.Warn("failed to switch current team after join", "userId", uid, "teamId", inv.TeamID, "err", err)
	}

	// Auto-join project if meeting code provided (for guest users)
	if reqBody.MeetingCode != "" {
		var call models.Call
		if err := h.DB.Where("meeting_code = ?", reqBody.MeetingCode).First(&call).Error; err == nil {
			if call.ProjectSlug != "" {
				projectTeamID := inv.TeamID
				if call.TeamID != nil {
					projectTeamID = call.TeamID.String()
				}

				var existingPM models.ProjectMember
				err := h.DB.Where("team_id = ? AND project_slug = ? AND user_id = ?", projectTeamID, call.ProjectSlug, uid).First(&existingPM).Error

				if err == gorm.ErrRecordNotFound {
					pm := models.ProjectMember{
						TeamID:      projectTeamID,
						ProjectSlug: call.ProjectSlug,
						UserID:      uid,
						Email:       email,
						Name:        name,
						Role:        "guest",
					}
					if err := h.DB.Create(&pm).Error; err != nil {
						slog.Warn("failed to auto-join project",
							"err", err,
							"projectSlug", call.ProjectSlug,
							"userId", uid,
							"meetingCode", reqBody.MeetingCode)
					} else {
						slog.Info("auto-joined user to project",
							"userId", uid,
							"projectSlug", call.ProjectSlug,
							"meetingCode", reqBody.MeetingCode,
							"role", "guest")
					}
				}
			}
		} else {
			slog.Warn("meeting code not found for auto-join",
				"meetingCode", reqBody.MeetingCode,
				"userId", uid)
		}
	}

	// Load full team to return
	var team models.Team
	if err := h.DB.First(&team, "id = ?", inv.TeamID).Error; err != nil {
		respondError(c, http.StatusInternalServerError, err.Error())
		return
	}
	c.JSON(http.StatusOK, h.teamDTO(team))
}

// GetTeamInfoByCode godoc
//
//	@Summary	Get team info by invite code
//	@Tags		teams
//	@Produce	json
//	@Param		code	path		string	true	"4-digit invite code"
//	@Success	200		{object}	JoinTeamResponse
//	@Failure	400		{object}	ErrorEnvelope
//	@Failure	404		{object}	ErrorEnvelope
//	@Failure	410		{object}	ErrorEnvelope
//	@Router		/teams/info/{code} [get]
func (h *Handler) GetTeamInfoByCode(c *gin.Context) {
	code := strings.TrimSpace(c.Param("code"))
	if len(code) != 4 {
		respondError(c, http.StatusBadRequest, "invalid code")
		return
	}
	for _, r := range code {
		if r < '0' || r > '9' {
			respondError(c, http.StatusBadRequest, "invalid code")
			return
		}
	}
	// Cleanup expired invites opportunistically
	_ = h.DB.Where("expires_at < ?", time.Now().UTC()).Delete(&models.TeamInvite{}).Error

	var inv models.TeamInvite
	if err := h.DB.First(&inv, "token = ?", code).Error; err != nil {
		respondError(c, http.StatusNotFound, "invite not found")
		return
	}
	// Check expiry
	if time.Now().UTC().After(inv.ExpiresAt) {
		// hard delete expired
		_ = h.DB.Delete(&models.TeamInvite{}, "id = ?", inv.ID).Error
		respondError(c, http.StatusGone, "invite expired")
		return
	}
	// Load full team to return
	var team models.Team
	if err := h.DB.First(&team, "id = ?", inv.TeamID).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}
	c.JSON(http.StatusOK, TeamInfoResponse{
		Name: team.Name,
		Icon: team.Icon,
		Type: team.Type,
	})
}

// GenerateInviteCode godoc
//
//	@Summary	Generate or get existing member invite code for a specific team
//	@Tags		teams
//	@Produce	json
//	@Param		teamId	path		string	true	"Team ID"
//	@Success	200		{object}	map[string]string
//	@Failure	400		{object}	ErrorEnvelope
//	@Failure	500		{object}	ErrorEnvelope
//	@Router		/teams/invitecode/{teamId} [get]
func (h *Handler) GenerateInviteCode(c *gin.Context) {
	teamID := c.Param("teamId")
	if teamID == "" {
		respondError(c, http.StatusBadRequest, "team ID required")
		return
	}

	// Check for existing active member-intent invite.
	var inv models.TeamInvite
	if err := h.DB.
		Where("team_id = ? AND expires_at > ? AND (role = ? OR role = '' OR role IS NULL)",
			teamID, time.Now().UTC(), "member").
		Order("created_at DESC").
		First(&inv).Error; err == nil {
		// Normalize legacy blank role to member and reuse token.
		if strings.TrimSpace(strings.ToLower(inv.Role)) != "member" {
			_ = h.DB.Model(&models.TeamInvite{}).Where("id = ?", inv.ID).Update("role", "member").Error
		}
		c.JSON(http.StatusOK, GetTeamInviteCodeResponse{Code: inv.Token})
		return
	}

	// Generate new code
	var token string
	for i := 0; i < 10; i++ {
		n, _ := rand.Int(rand.Reader, big.NewInt(10000))
		token = fmt.Sprintf("%04d", n.Int64())
		var cnt int64
		// Avoid active (non-expired) duplicates
		if err := h.DB.Model(&models.TeamInvite{}).
			Where("token = ? AND expires_at > ?", token, time.Now().UTC()).
			Count(&cnt).Error; err == nil && cnt == 0 {
			break
		}
	}

	// Create new invite
	inv = models.TeamInvite{
		ID:        uuid.NewString(),
		TeamID:    teamID,
		Token:     token,
		Email:     "",
		Role:      "member",
		InvitedBy: nil,
		CreatedAt: time.Now().UTC(),
		ExpiresAt: time.Now().UTC().Add(24 * time.Hour),
	}
	if err := h.DB.Create(&inv).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}

	// Log invite creation
	uid := currentUserID(c)
	slog.Info("team invite created",
		"event", "team.invite.created",
		"user_id", uid,
		"team_id", teamID,
		"invite_code", token,
		"expires_at", inv.ExpiresAt.Format(time.RFC3339),
	)

	c.JSON(http.StatusOK, GetTeamInviteCodeResponse{Code: token})
}

func normalizeInviteRole(raw string) string {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case "guest":
		return "guest"
	case "member":
		return "member"
	default:
		return "member"
	}
}

func normalizeTeamMemberRole(raw string) (string, bool) {
	switch strings.ToLower(strings.TrimSpace(raw)) {
	case "member":
		return "member", true
	case "admin":
		return "admin", true
	default:
		return "", false
	}
}

// UpdateTeamMemberRole godoc
//
//	@Summary	Update a team member role
//	@Tags		teams
//	@Accept		json
//	@Produce	json
//	@Param		teamId	path		string	true	"Team ID"
//	@Param		userId	path		string	true	"User ID"
//	@Param		request	body		object	true	"Role update payload"
//	@Success	200		{object}	TeamMemberItem
//	@Failure	400		{object}	ErrorEnvelope
//	@Failure	403		{object}	ErrorEnvelope
//	@Failure	404		{object}	ErrorEnvelope
//	@Failure	500		{object}	ErrorEnvelope
//	@Router		/teams/{teamId}/members/{userId}/role [patch]
func (h *Handler) UpdateTeamMemberRole(c *gin.Context) {
	teamID := strings.TrimSpace(c.Param("teamId"))
	targetUserID := strings.TrimSpace(c.Param("userId"))
	if teamID == "" || targetUserID == "" {
		respondError(c, http.StatusBadRequest, "invalid request")
		return
	}

	uid := currentUserID(c)
	if uid == "" {
		respondError(c, http.StatusUnauthorized, "missing user")
		return
	}

	emailAny, _ := c.Get("user.email")
	email, _ := emailAny.(string)
	var cnt int64
	q := h.DB.Model(&models.TeamMember{}).Where("team_id = ? AND role = 'owner'", teamID)
	if email != "" {
		q = q.Where("(user_id = ? OR email = ?)", uid, email)
	} else {
		q = q.Where("user_id = ?", uid)
	}
	if err := q.Count(&cnt).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}
	if cnt == 0 {
		respondError(c, http.StatusForbidden, "forbidden")
		return
	}

	var body struct {
		Role string `json:"role"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		respondError(c, http.StatusBadRequest, "invalid request")
		return
	}
	nextRole, ok := normalizeTeamMemberRole(body.Role)
	if !ok {
		respondError(c, http.StatusBadRequest, "invalid role")
		return
	}

	var member models.TeamMember
	if err := h.DB.Where("team_id = ? AND user_id = ?", teamID, targetUserID).First(&member).Error; err != nil {
		if err == gorm.ErrRecordNotFound {
			respondError(c, http.StatusNotFound, "member not found")
			return
		}
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}

	if strings.EqualFold(member.Role, "owner") {
		respondError(c, http.StatusBadRequest, "cannot change owner role")
		return
	}

	if err := h.DB.Model(&models.TeamMember{}).
		Where("team_id = ? AND user_id = ?", teamID, targetUserID).
		Update("role", nextRole).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}
	member.Role = nextRole

	item := TeamMemberItem{
		UserID:     member.UserID,
		Email:      member.Email,
		Name:       member.Name,
		Role:       member.Role,
		AvatarURL:  gravatarURL(member.Email),
		VideoCount: 0,
	}
	if member.WorkMode != nil {
		workMode := string(*member.WorkMode)
		item.WorkMode = &workMode
	}
	item.BasePayoutOverride = member.BasePayoutOverride
	if member.ServiceTier != nil {
		serviceTier := string(*member.ServiceTier)
		item.ServiceTier = &serviceTier
	}
	item.MonthlyRate = member.MonthlyRate
	if member.PaySchedule != nil {
		paySchedule := string(*member.PaySchedule)
		item.PaySchedule = &paySchedule
	}

	c.JSON(http.StatusOK, item)
}

// @Summary	Remove a member from a team
// @Tags		teams
// @Produce	json
// @Param		teamId	path		string	true	"Team ID"
// @Param		userId	path		string	true	"User ID to remove"
// @Success	204		{string}	string	"No Content"
// @Failure	403		{object}	ErrorEnvelope
// @Failure	404		{object}	ErrorEnvelope
// @Failure	500		{object}	ErrorEnvelope
// @Router		/teams/{teamId}/members/{userId} [delete]
func (h *Handler) RemoveTeamMember(c *gin.Context) {
	teamID := c.Param("teamId")
	targetUserID := c.Param("userId")

	// Allow self-removal; otherwise require owner
	uid := currentUserID(c)
	if uid != targetUserID {
		emailAny, _ := c.Get("user.email")
		email, _ := emailAny.(string)
		var cnt int64
		q := h.DB.Model(&models.TeamMember{}).Where("team_id = ? AND role = 'owner'", teamID)
		if email != "" {
			q = q.Where("(user_id = ? OR email = ?)", uid, email)
		} else {
			q = q.Where("user_id = ?", uid)
		}
		if err := q.Count(&cnt).Error; err != nil {
			respondError(c, http.StatusInternalServerError, "db error")
			return
		}
		if cnt == 0 {
			respondError(c, http.StatusForbidden, "forbidden")
			return
		}
	}

	// Ensure membership exists
	var tm models.TeamMember
	if err := h.DB.First(&tm, "team_id = ? AND user_id = ?", teamID, targetUserID).Error; err != nil {
		respondError(c, http.StatusNotFound, "member not found")
		return
	}

	if err := h.DB.Where("team_id = ? AND user_id = ?", tm.TeamID, tm.UserID).Delete(&models.TeamMember{}).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}

	// Log member removal
	slog.Info("team member removed",
		"event", "team.member.removed",
		"user_id", uid,
		"team_id", teamID,
		"member_user_id", targetUserID,
	)

	// If the removed member had this team selected, clear selection
	_ = h.DB.Where("user_id = ? AND team_id = ?", targetUserID, teamID).Delete(&models.UserCurrentTeam{}).Error

	c.Status(http.StatusNoContent)
}

// DeleteTeam godoc
//
//	@Summary	Delete a team
//	@Tags		teams
//	@Produce	json
//	@Param		teamId	path		string	true	"Team ID"
//	@Success	204		{string}	string	"No Content"
//	@Failure	403		{object}	ErrorEnvelope
//	@Failure	404		{object}	ErrorEnvelope
//	@Failure	500		{object}	ErrorEnvelope
//	@Router		/teams/{teamId} [delete]
func (h *Handler) DeleteTeam(c *gin.Context) {
	teamID := c.Param("teamId")

	// Only owners can delete teams
	uid := currentUserID(c)
	emailAny, _ := c.Get("user.email")
	email, _ := emailAny.(string)
	var cnt int64
	q := h.DB.Model(&models.TeamMember{}).Where("team_id = ? AND role = 'owner'", teamID)
	if email != "" {
		q = q.Where("(user_id = ? OR email = ?)", uid, email)
	} else {
		q = q.Where("user_id = ?", uid)
	}
	if err := q.Count(&cnt).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}
	if cnt == 0 {
		respondError(c, http.StatusForbidden, "forbidden")
		return
	}

	// Verify team exists
	var team models.Team
	if err := h.DB.First(&team, "id = ?", teamID).Error; err != nil {
		respondError(c, http.StatusNotFound, "team not found")
		return
	}

	// Delete all related data in correct order
	// Delete team members
	if err := h.DB.Where("team_id = ?", teamID).Delete(&models.TeamMember{}).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}

	// Delete user current team selections
	if err := h.DB.Where("team_id = ?", teamID).Delete(&models.UserCurrentTeam{}).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}

	// Delete team invites
	if err := h.DB.Where("team_id = ?", teamID).Delete(&models.TeamInvite{}).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}

	// Delete projects (this will cascade to videos)
	if err := h.DB.Where("team_id = ?", teamID).Delete(&models.Project{}).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}

	// Finally delete the team
	if err := h.DB.Delete(&team).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}

	// Log team deletion
	slog.Info("team deleted",
		"event", "team.deleted",
		"user_id", uid,
		"team_id", team.ID,
		"team_name", team.Name,
	)

	c.Status(http.StatusNoContent)
}

// isTeamOwner reports whether the current user is a team owner.
func (h *Handler) isTeamOwner(c *gin.Context, teamID string) bool {
	uid := currentUserID(c)
	emailAny, _ := c.Get("user.email")
	email, _ := emailAny.(string)
	var cnt int64
	q := h.DB.Model(&models.TeamMember{}).Where("team_id = ? AND role = 'owner'", teamID)
	if email != "" {
		q = q.Where("(user_id = ? OR email = ?)", uid, email)
	} else {
		q = q.Where("user_id = ?", uid)
	}
	if err := q.Count(&cnt).Error; err != nil {
		return false
	}
	return cnt > 0
}

// UploadTeamLogo godoc
//
//	@Summary	Upload team logo for branded PDF exports
//	@Tags		teams
//	@Accept		multipart/form-data
//	@Produce	json
//	@Param		teamId	path		string	true	"Team ID"
//	@Param		file	formData	file	true	"PNG or JPEG image (max 2MB)"
//	@Success	200		{object}	map[string]string
//	@Failure	400		{object}	ErrorEnvelope
//	@Failure	403		{object}	ErrorEnvelope
//	@Failure	404		{object}	ErrorEnvelope
//	@Failure	500		{object}	ErrorEnvelope
//	@Router		/teams/{teamId}/logo [post]
func (h *Handler) UploadTeamLogo(c *gin.Context) {
	teamID := c.Param("teamId")
	if !h.isTeamOwner(c, teamID) {
		respondError(c, http.StatusForbidden, "forbidden")
		return
	}

	var team models.Team
	if err := h.DB.First(&team, "id = ?", teamID).Error; err != nil {
		respondError(c, http.StatusNotFound, "team not found")
		return
	}

	file, header, err := c.Request.FormFile("file")
	if err != nil {
		respondError(c, http.StatusBadRequest, "no file provided")
		return
	}
	defer file.Close()

	contentType := strings.ToLower(strings.TrimSpace(header.Header.Get("Content-Type")))
	ext := ""
	switch contentType {
	case "image/png":
		ext = "png"
	case "image/jpeg", "image/jpg":
		ext = "jpg"
	default:
		respondError(c, http.StatusBadRequest, "logo must be PNG or JPEG")
		return
	}

	const maxLogoBytes = 2 * 1024 * 1024 // 2MB
	if header.Size > maxLogoBytes {
		respondError(c, http.StatusBadRequest, "logo exceeds 2MB limit")
		return
	}

	data, err := io.ReadAll(io.LimitReader(file, maxLogoBytes+1))
	if err != nil {
		respondError(c, http.StatusInternalServerError, "failed to read upload")
		return
	}
	if int64(len(data)) > maxLogoBytes {
		respondError(c, http.StatusBadRequest, "logo exceeds 2MB limit")
		return
	}

	// Validate the bytes really decode as an image of the claimed format.
	_, format, err := image.Decode(bytes.NewReader(data))
	if err != nil {
		respondError(c, http.StatusBadRequest, "invalid image")
		return
	}
	if (format == "png" && ext != "png") || (format == "jpeg" && ext != "jpg") {
		respondError(c, http.StatusBadRequest, "content type does not match image")
		return
	}

	key := path.Join("team-logos", teamID+"."+ext)
	if err := h.Store.Put(c.Request.Context(), key, bytes.NewReader(data), int64(len(data)), contentType); err != nil {
		slog.Error("failed to store team logo", "error", err, "team_id", teamID)
		respondError(c, http.StatusInternalServerError, "failed to store logo")
		return
	}

	// If a logo with a different extension already existed, delete the old one.
	if team.LogoStorageKey != "" && team.LogoStorageKey != key {
		_ = h.Store.Delete(c.Request.Context(), team.LogoStorageKey)
	}

	team.LogoStorageKey = key
	team.LogoContentType = contentType
	if err := h.DB.Save(&team).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}

	slog.Info("team logo uploaded",
		"event", "team.logo.uploaded",
		"user_id", currentUserID(c),
		"team_id", team.ID,
		"size_bytes", len(data),
	)

	c.JSON(http.StatusOK, gin.H{
		"logoUrl": h.apiURL("/teams/" + team.ID + "/logo"),
	})
}

// GetTeamLogo streams the uploaded team logo bytes.
//
//	@Summary	Get the team logo image
//	@Tags		teams
//	@Produce	octet-stream
//	@Param		teamId	path		string	true	"Team ID"
//	@Success	200		{string}	binary	"Image bytes"
//	@Failure	404		{object}	ErrorEnvelope
//	@Router		/teams/{teamId}/logo [get]
func (h *Handler) GetTeamLogo(c *gin.Context) {
	teamID := c.Param("teamId")
	var team models.Team
	if err := h.DB.First(&team, "id = ?", teamID).Error; err != nil {
		respondError(c, http.StatusNotFound, "team not found")
		return
	}
	if team.LogoStorageKey == "" {
		respondError(c, http.StatusNotFound, "no logo")
		return
	}
	rc, _, _, err := h.Store.Get(c.Request.Context(), team.LogoStorageKey)
	if err != nil {
		respondError(c, http.StatusNotFound, "logo not found")
		return
	}
	defer rc.Close()
	data, err := io.ReadAll(rc)
	if err != nil {
		respondError(c, http.StatusInternalServerError, "failed to read logo")
		return
	}
	ct := team.LogoContentType
	if ct == "" {
		ct = "application/octet-stream"
	}
	c.Header("Cache-Control", "private, max-age=300")
	c.Data(http.StatusOK, ct, data)
}
