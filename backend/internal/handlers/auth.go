package handlers

import (
	"net/http"

	"github.com/gin-gonic/gin"
)

// ExchangeGoogleToken godoc
// @Summary Exchange Google OAuth access token for application token (mock)
// @Description Accepts a Google Access Token and returns a mock app session token. In production this would verify the Google token.
// @Tags auth
// @Accept json
// @Produce json
// @Param request body TokenExchangeRequest true "Google token payload"
// @Success 200 {object} TokenExchangeResponse
// @Failure 400 {object} ErrorEnvelope
// @Router /auth/exchange-google-token [post]
func (h *Handler) ExchangeGoogleToken(c *gin.Context) {
	var body struct {
		GoogleAccessToken string `json:"googleAccessToken"`
	}
	if err := c.ShouldBindJSON(&body); err != nil || body.GoogleAccessToken == "" {
		c.JSON(http.StatusBadRequest, gin.H{"error": gin.H{"code": "Bad Request", "message": "googleAccessToken required"}})
		return
	}

	// Return mock token
	c.JSON(http.StatusOK, gin.H{
		"token":     "mock-jwt",
		"expiresAt": "9999-12-31T23:59:59Z",
		"user": gin.H{
			"id":    "00000000-0000-0000-0000-000000000000",
			"email": "user@example.com",
			"name":  "Example User",
		},
	})
}

// Me godoc
// @Summary Get current user profile (mock)
// @Description Returns the mock authenticated user profile.
// @Tags auth
// @Produce json
// @Success 200 {object} User
// @Router /auth/me [get]
func (h *Handler) Me(c *gin.Context) {
	c.JSON(http.StatusOK, gin.H{
		"id":    "00000000-0000-0000-0000-000000000000",
		"email": "user@example.com",
		"name":  "Example User",
	})
}
