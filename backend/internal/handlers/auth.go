package handlers

import (
	"net/http"
	"time"

	"github.com/gin-gonic/gin"
)

// POST /auth/exchange-google-token
func (h *Handler) ExchangeGoogleToken(c *gin.Context) {
	var req struct {
		GoogleAccessToken string `json:"googleAccessToken"`
	}
	if err := c.ShouldBindJSON(&req); err != nil || req.GoogleAccessToken == "" {
		respondError(c, http.StatusBadRequest, "invalid request")
		return
	}
	// TODO: verify with Google and issue JWT
	c.JSON(http.StatusOK, gin.H{
		"token":     "mock-jwt",
		"expiresAt": time.Now().Add(24 * time.Hour).UTC().Format(time.RFC3339),
		"user": gin.H{
			"id":    "00000000-0000-0000-0000-000000000000",
			"email": "user@example.com",
			"name":  "Example User",
		},
	})
}

// GET /auth/me
func (h *Handler) Me(c *gin.Context) {
	// TODO: read from auth context
	c.JSON(http.StatusOK, gin.H{
		"id":    "00000000-0000-0000-0000-000000000000",
		"email": "user@example.com",
		"name":  "Example User",
	})
}
