package handlers

import (
	"net/http"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/gin-gonic/gin"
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
	id := "00000000-0000-0000-0000-000000000000"
	if v, ok := c.Get("user.subject"); ok {
		if s, ok2 := v.(string); ok2 && s != "" {
			id = s
		}
	}
	email := "user@example.com"
	if v, ok := c.Get("user.email"); ok {
		if s, ok2 := v.(string); ok2 && s != "" {
			email = s
		}
	}
	name := ""
	if v, ok := c.Get("user.name"); ok {
		if s, ok2 := v.(string); ok2 {
			name = s
		}
	}
	teamID := c.GetString("team.id")
	resp := gin.H{
		"id":    id,
		"email": email,
		"name":  name, // optional; add lookups later
	}
	if teamID != "" {
		var team models.Team
		if err := h.DB.First(&team, "id = ?", teamID).Error; err == nil {
			resp["team"] = gin.H{
				"id":   team.ID,
				"name": team.Name,
				"icon": team.Icon,
				"type": team.Type,
				// "createdAt": team.CreatedAt,
				// "updatedAt": team.UpdatedAt,
			}
		}
	}
	c.JSON(http.StatusOK, resp)
}
