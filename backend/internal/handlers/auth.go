package handlers

import (
	"crypto/md5"
	"errors"
	"fmt"
	"net/http"
	"strings"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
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
			attachTeam(c, h.DB, teamID, resp)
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
		attachTeam(c, h.DB, teamID, resp)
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

func attachTeam(c *gin.Context, db *gorm.DB, teamID string, resp gin.H) {
	var team models.Team
	if err := db.First(&team, "id = ?", teamID).Error; err == nil {
		resp["team"] = gin.H{
			"id":   team.ID,
			"name": team.Name,
			"icon": team.Icon,
			"type": team.Type,
		}
	}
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
