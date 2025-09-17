package handlers

import (
	"net/http"

	"github.com/gin-gonic/gin"
)

// Me godoc
// @Summary Get current user profile (mock)
// @Description Returns the authenticated user profile from Hanko claims if available; otherwise mock.
// @Tags auth
// @Produce json
// @Success 200 {object} User
// @Router /auth/me [get]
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
	c.JSON(http.StatusOK, gin.H{
		"id":    id,
		"email": email,
		"name":  name, // optional; add lookups later
	})
}
