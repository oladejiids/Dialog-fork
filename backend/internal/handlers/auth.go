package handlers

import (
	"crypto/md5"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"strings"
	"time"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

// Me godoc
//
//	@Summary		Get current user profile
//	@Description	Returns the authenticated user profile from Hanko claims if available; otherwise mock.
//	@Tags			auth
//	@Produce		json
//	@Success		200	{object}	AuthMeResponse
//	@Router			/auth/me [get]
func (h *Handler) Me(c *gin.Context) {
	subject, hasSubject := contextString(c, "user.subject")
	teamID := c.GetString("team.id")

	if !hasSubject {
		resp := gin.H{
			"id":    "00000000-0000-0000-0000-000000000000",
			"email": "user@example.com",
			"name":  "",
		}
		if teamID != "" {
			attachTeam(c, h.DB, teamID, resp, "", "")
		}
		c.JSON(http.StatusOK, resp)
		return
	}

	rawEmail, _ := contextString(c, "user.email")
	nameHint, _ := contextString(c, "user.name")
	// Canonicalize inputs and derive profile fields.
	email := canonicalEmail(rawEmail, subject)
	displayName := deriveDisplayName(nameHint, email)
	avatar := gravatarURL(email)
	emailVerified, _ := contextBool(c, "user.email_verified")

	user, err := h.upsertUserProfile(subject, email, displayName, avatar)
	if err != nil {
		respondError(c, http.StatusInternalServerError, "failed to persist user profile")
		return
	}

	resp := gin.H{
		"id":            user.ID,
		"email":         user.Email,
		"name":          user.Name,
		"emailVerified": emailVerified,
	}
	if user.AvatarURL != nil && *user.AvatarURL != "" {
		resp["avatarUrl"] = *user.AvatarURL
	}
	if teamID != "" {
		attachTeam(c, h.DB, teamID, resp, user.ID, user.Email)
	}
	c.JSON(http.StatusOK, resp)
}

func (h *Handler) upsertUserProfile(id, email, name string, avatar *string) (*models.User, error) {
	var user models.User
	if err := h.DB.First(&user, "id = ?", id).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			user = models.User{ID: id, Email: email, Name: name, AvatarURL: avatar}
			if err := h.DB.Create(&user).Error; err != nil {
				return nil, err
			}
			return &user, nil
		}
		return nil, err
	}
	dirty := false
	if user.Email != email {
		user.Email = email
		dirty = true
	}
	if user.Name != name {
		user.Name = name
		dirty = true
	}
	if !stringPointersEqual(user.AvatarURL, avatar) {
		user.AvatarURL = avatar
		dirty = true
	}

	if dirty {
		if err := h.DB.Save(&user).Error; err != nil {
			return nil, err
		}
	}
	return &user, nil
}

func attachTeam(_ *gin.Context, db *gorm.DB, teamID string, resp gin.H, userID, email string) {
	var team models.Team
	if err := db.First(&team, "id = ?", teamID).Error; err != nil {
		return
	}
	payload := gin.H{
		"id":   team.ID,
		"name": team.Name,
		"icon": team.Icon,
		"type": team.Type,
	}
	if role := lookupTeamMemberRole(db, teamID, userID, email); role != "" {
		payload["role"] = role
	}
	resp["team"] = payload
}

// lookupTeamMemberRole returns the caller's role in the team (e.g. "owner",
// "admin", "member"). Returns "" when no membership row matches — the
// frontend treats absence as "non-manager".
func lookupTeamMemberRole(db *gorm.DB, teamID, userID, email string) string {
	if teamID == "" {
		return ""
	}
	q := db.Model(&models.TeamMember{}).
		Select("role").
		Where("team_id = ?", teamID)
	switch {
	case userID != "" && email != "":
		q = q.Where("user_id = ? OR email = ?", userID, email)
	case userID != "":
		q = q.Where("user_id = ?", userID)
	case email != "":
		q = q.Where("email = ?", email)
	default:
		return ""
	}
	var role string
	if err := q.Limit(1).Scan(&role).Error; err != nil {
		return ""
	}
	return strings.ToLower(strings.TrimSpace(role))
}

func canonicalEmail(raw, fallbackID string) string {
	email := strings.TrimSpace(strings.ToLower(raw))
	if email != "" {
		return email
	}
	fallbackID = strings.TrimSpace(strings.ToLower(fallbackID))
	if fallbackID == "" {
		return "user@example.com"
	}
	return fallbackID + "@users.local"
}

func deriveDisplayName(rawName, email string) string {
	name := strings.TrimSpace(rawName)
	if name != "" {
		return name
	}
	localPart := email
	if at := strings.Index(localPart, "@"); at >= 0 {
		localPart = localPart[:at]
	}
	replacer := strings.NewReplacer(".", " ", "_", " ", "-", " ")
	localPart = replacer.Replace(localPart)
	localPart = strings.TrimSpace(localPart)
	if localPart == "" {
		return "User"
	}
	parts := strings.Fields(localPart)
	for i, p := range parts {
		parts[i] = strings.ToUpper(p[:1]) + strings.ToLower(p[1:])
	}
	return strings.Join(parts, " ")
}

func gravatarURL(email string) *string {
	normalized := strings.TrimSpace(strings.ToLower(email))
	if normalized == "" || normalized == "user@example.com" {
		return nil
	}
	sum := md5.Sum([]byte(normalized))
	url := fmt.Sprintf("https://www.gravatar.com/avatar/%x?d=identicon", sum)
	return &url
}

func stringPointersEqual(a, b *string) bool {
	if a == nil && b == nil {
		return true
	}
	if a == nil || b == nil {
		return false
	}
	return *a == *b
}

func contextString(c *gin.Context, key string) (string, bool) {
	if v, ok := c.Get(key); ok {
		if s, ok := v.(string); ok {
			return s, true
		}
	}
	return "", false
}

func contextBool(c *gin.Context, key string) (bool, bool) {
	if v, ok := c.Get(key); ok {
		switch b := v.(type) {
		case bool:
			return b, true
		case *bool:
			if b != nil {
				return *b, true
			}
		}
	}
	return false, false
}

// CompleteSignup handles the final step of user signup after Hanko authentication.
// Meeting-code signups receive guest access for both team/project participation.
//
// @Summary Complete user signup with meeting invite
// @Tags auth
// @Accept json
// @Produce json
// @Param request body object true "Signup completion details"
// @Success 201 {object} map[string]interface{}
// @Failure 400 {object} map[string]interface{}
// @Failure 401 {object} map[string]interface{} "Not authenticated with Hanko"
// @Failure 410 {object} map[string]interface{} "Meeting ended - invalid invite"
// @Router /auth/complete-signup [post]
func (h *Handler) CompleteSignup(c *gin.Context) {
	var req struct {
		InviteCode     string  `json:"inviteCode" binding:"required"` // Meeting code
		IsGuest        *bool   `json:"isGuest,omitempty"`             // Optional flag for analytics
		GuestSessionID *string `json:"guestSessionId,omitempty"`      // For data migration
	}

	if err := c.ShouldBindJSON(&req); err != nil {
		respondError(c, http.StatusBadRequest, err.Error())
		return
	}

	// Get Hanko User ID from Context (set by auth.Middleware)
	userIDStr, exists := c.Get("user.subject")
	if !exists {
		respondError(c, http.StatusUnauthorized,
			"Not authenticated. Please complete Hanko signup first.")
		return
	}

	hankoUserID, err := uuid.Parse(userIDStr.(string))
	if err != nil {
		respondError(c, http.StatusBadRequest, "Invalid user ID from Hanko")
		return
	}

	// Get email and name from Hanko claims
	emailStr, _ := c.Get("user.email")
	email := emailStr.(string)

	nameStr, _ := c.Get("user.name")
	name, _ := nameStr.(string)
	if name == "" {
		name = email // Fallback to email if name not provided
	}

	isGuest := req.IsGuest != nil && *req.IsGuest
	slog.Info("complete signup", "hankoUserId", hankoUserID, "email", email, "inviteCode", req.InviteCode, "isGuest", isGuest)

	// Validate Meeting Invite Code
	var call models.Call
	err = h.DB.Where("meeting_code = ?", req.InviteCode).First(&call).Error
	if err != nil {
		if err == gorm.ErrRecordNotFound {
			respondError(c, http.StatusBadRequest, "Invalid invite code")
		} else {
			slog.Error("failed to validate invite", "err", err)
			respondError(c, http.StatusInternalServerError, "Failed to validate invite")
		}
		return
	}

	// Check if meeting is still active (MVP requirement)
	if call.Status == "ended" || call.Status == "completed" {
		respondError(c, http.StatusGone,
			"This invite code is no longer valid. The meeting has ended.")
		return
	}

	// Check if TeamID is set
	if call.TeamID == nil {
		slog.Error("call has no team_id", "callId", call.ID)
		respondError(c, http.StatusInternalServerError, "Call not associated with a team")
		return
	}

	teamID := call.TeamID.String()

	// Check if User Already Exists
	var existingUser models.User
	err = h.DB.Where("id = ?", hankoUserID).First(&existingUser).Error

	if err == nil {
		// User already exists - just add to team if not already member
		slog.Info("user already exists, checking team membership", "userId", hankoUserID)

		var membership models.TeamMember
		err = h.DB.Where("user_id = ? AND team_id = ?", hankoUserID.String(), teamID).
			First(&membership).Error

		if err == gorm.ErrRecordNotFound {
			// Meeting-signup path creates guest team membership by default.
			now := time.Now()
			membership = models.TeamMember{
				UserID:  hankoUserID.String(),
				TeamID:  teamID,
				Email:   email,
				Name:    name,
				Role:    "guest",
				AddedAt: now,
			}
			if err := h.DB.Create(&membership).Error; err != nil {
				slog.Error("failed to add existing user to team", "err", err)
				respondError(c, http.StatusInternalServerError, "Failed to add to team")
				return
			}
			slog.Info("added existing user to team as guest", "userId", hankoUserID, "teamId", call.TeamID)
		} else if err != nil {
			slog.Error("failed to check existing team membership", "err", err)
			respondError(c, http.StatusInternalServerError, "Failed to check team membership")
			return
		} else {
			// Keep owner/member as-is; keep guest as-is. Unknown legacy values are preserved.
			role := strings.ToLower(strings.TrimSpace(membership.Role))
			switch role {
			case "owner", "member", "guest":
				// no-op
			default:
				slog.Warn("unexpected team role during complete signup; leaving unchanged",
					"userId", hankoUserID,
					"teamId", teamID,
					"role", membership.Role)
			}
		}

		if err := h.setCurrentTeam(hankoUserID.String(), teamID); err != nil {
			slog.Error("failed to set current team", "err", err, "userId", hankoUserID, "teamId", teamID)
			respondError(c, http.StatusInternalServerError, "Failed to set active team")
			return
		}

		// Add User to Project with "guest" role (for existing users too)
		if call.ProjectSlug != "" {
			var existingProjectMember models.ProjectMember
			err = h.DB.Where("team_id = ? AND project_slug = ? AND user_id = ?", teamID, call.ProjectSlug, hankoUserID.String()).
				First(&existingProjectMember).Error

			if err != nil {
				if err == gorm.ErrRecordNotFound {
					projectMember := models.ProjectMember{
						TeamID:      teamID,
						ProjectSlug: call.ProjectSlug,
						UserID:      hankoUserID.String(),
						Email:       email,
						Name:        name,
						Role:        "guest",
					}

					if err := h.DB.Create(&projectMember).Error; err != nil {
						slog.Warn("failed to add existing user to project", "err", err,
							"projectSlug", call.ProjectSlug, "userId", hankoUserID)
					} else {
						slog.Info("added existing user to project as guest",
							"userId", hankoUserID,
							"projectSlug", call.ProjectSlug,
							"role", "guest")
					}
				} else {
					slog.Warn("failed to check project membership", "err", err)
				}
			} else {
				if existingProjectMember.Role != "guest" {
					existingProjectMember.Role = "guest"
					if err := h.DB.Save(&existingProjectMember).Error; err != nil {
						slog.Warn("failed to update project member role", "err", err)
					}
				}
			}
		}

		c.JSON(http.StatusOK, gin.H{
			"userId":      existingUser.ID,
			"teamId":      teamID,
			"projectSlug": call.ProjectSlug,
			"role":        "guest",
			"message":     "Added to team and project with guest access",
		})
		return
	}

	// Create New User Record
	if err != gorm.ErrRecordNotFound {
		slog.Error("failed to check user existence", "err", err)
		respondError(c, http.StatusInternalServerError, "Database error")
		return
	}

	slog.Info("creating new user record", "hankoUserId", hankoUserID)

	now := time.Now()
	user := models.User{
		ID:           hankoUserID.String(),
		Email:        email,
		Name:         name,
		LastAuthedAt: &now,
		CreatedAt:    now,
		UpdatedAt:    now,
	}

	if err := h.DB.Create(&user).Error; err != nil {
		slog.Error("failed to create user", "err", err)
		respondError(c, http.StatusInternalServerError, "Failed to create user")
		return
	}

	// Add User to Team as guest for meeting-signup flow.
	membership := models.TeamMember{
		UserID:  hankoUserID.String(),
		TeamID:  teamID,
		Email:   email,
		Name:    name,
		Role:    "guest",
		AddedAt: now,
	}

	if err := h.DB.Create(&membership).Error; err != nil {
		slog.Error("failed to add user to team", "err", err)
		respondError(c, http.StatusInternalServerError, "Failed to join team")
		return
	}

	if err := h.setCurrentTeam(hankoUserID.String(), teamID); err != nil {
		slog.Error("failed to set current team", "err", err, "userId", hankoUserID, "teamId", teamID)
		respondError(c, http.StatusInternalServerError, "Failed to set active team")
		return
	}

	slog.Info("added new user to team as guest", "userId", hankoUserID, "teamId", call.TeamID)

	// Add User to Project with "guest" role
	if call.ProjectSlug != "" {
		var existingProjectMember models.ProjectMember
		err = h.DB.Where("team_id = ? AND project_slug = ? AND user_id = ?", teamID, call.ProjectSlug, hankoUserID.String()).
			First(&existingProjectMember).Error

		if err != nil {
			if err == gorm.ErrRecordNotFound {
				projectMember := models.ProjectMember{
					TeamID:      teamID,
					ProjectSlug: call.ProjectSlug,
					UserID:      hankoUserID.String(),
					Email:       email,
					Name:        name,
					Role:        "guest",
				}

				if err := h.DB.Create(&projectMember).Error; err != nil {
					slog.Warn("failed to add user to project", "err", err,
						"projectSlug", call.ProjectSlug, "userId", hankoUserID)
				} else {
					slog.Info("added user to project as guest",
						"userId", hankoUserID,
						"projectSlug", call.ProjectSlug,
						"role", "guest")
				}
			} else {
				slog.Warn("failed to check project membership", "err", err)
			}
		} else {
			if existingProjectMember.Role != "guest" {
				existingProjectMember.Role = "guest"
				if err := h.DB.Save(&existingProjectMember).Error; err != nil {
					slog.Warn("failed to update project member role", "err", err)
				}
			}
		}
	}

	// Migrate Guest Data (if provided)
	if req.GuestSessionID != nil && *req.GuestSessionID != "" {
		slog.Info("migrating guest data", "guestId", *req.GuestSessionID, "userId", hankoUserID)

		// Migrate chat comments (chat messages are now stored as Comments)
		err := h.DB.Model(&models.Comment{}).
			Where("author_id = ? AND comment_type = ?", *req.GuestSessionID, "chat").
			Updates(map[string]interface{}{
				"author_id": hankoUserID.String(),
			}).Error

		if err != nil {
			slog.Warn("failed to migrate chat messages", "err", err, "guestId", *req.GuestSessionID)
			// Don't fail signup - just log warning
		}

		// Migrate video views
		err = h.DB.Model(&models.VideoView{}).
			Where("guest_id = ?", *req.GuestSessionID).
			Updates(map[string]interface{}{
				"user_id":  hankoUserID.String(),
				"guest_id": nil,
			}).Error

		if err != nil {
			slog.Warn("failed to migrate video views", "err", err, "guestId", *req.GuestSessionID)
		}

		slog.Info("guest data migration complete",
			"guestId", *req.GuestSessionID,
			"userId", hankoUserID.String())
	}

	// Success Response
	c.JSON(http.StatusCreated, gin.H{
		"userId":      user.ID,
		"teamId":      teamID,
		"projectSlug": call.ProjectSlug,
		"role":        "guest",
		"message":     "Account created with guest access to team and project",
	})
}

func (h *Handler) setCurrentTeam(userID, teamID string) error {
	rec := models.UserCurrentTeam{
		UserID:    userID,
		TeamID:    teamID,
		UpdatedAt: time.Now().UTC(),
	}

	return h.DB.Clauses(clause.OnConflict{
		Columns:   []clause.Column{{Name: "user_id"}},
		DoUpdates: clause.AssignmentColumns([]string{"team_id", "updated_at"}),
	}).Create(&rec).Error
}
