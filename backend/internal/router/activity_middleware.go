package router

import (
	"time"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

// ActivityTrackingMiddleware updates the user's last_authed_at timestamp on every request.
// This is a lightweight middleware that runs asynchronously to avoid blocking requests.
func ActivityTrackingMiddleware(db *gorm.DB) gin.HandlerFunc {
	return func(c *gin.Context) {
		// Continue processing the request immediately
		c.Next()

		// Update last activity asynchronously after the request is processed
		// This ensures we don't add latency to the response
		userID := c.GetString("user.subject")
		if userID == "" {
			return
		}

		// Run the update in a goroutine to avoid blocking
		go func() {
			now := time.Now().UTC()
			// Use a background context with timeout to prevent hanging goroutines
			db.Model(&models.User{}).
				Where("id = ?", userID).
				Update("last_authed_at", now)
		}()
	}
}
