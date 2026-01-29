package middleware

import (
	"log/slog"
	"time"

	"github.com/gin-gonic/gin"
)

// GuestActivityTracking logs guest actions for security auditing
func GuestActivityTracking() gin.HandlerFunc {
	return func(c *gin.Context) {
		// Only track guests
		if _, isAuth := c.Get("user.subject"); isAuth {
			c.Next()
			return
		}

		start := time.Now()
		guestIP := c.ClientIP()
		guestUA := c.Request.UserAgent()

		c.Next()

		// Log guest activity
		slog.Info("guest_activity",
			"ip", guestIP,
			"user_agent", guestUA,
			"method", c.Request.Method,
			"path", c.Request.URL.Path,
			"status", c.Writer.Status(),
			"duration", time.Since(start).String(),
			"call_id", c.Param("id"),
		)
	}
}
