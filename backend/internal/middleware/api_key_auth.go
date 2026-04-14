package middleware

import (
	"crypto/sha256"
	"encoding/hex"
	"log/slog"
	"net/http"
	"strings"
	"time"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/gorm"
)

// APIKeyAuthMiddleware validates API key from Authorization header.
// Format: Authorization: Bearer asc_live_{32 random chars}
// Sets userID and teamID in context for downstream handlers.
func APIKeyAuthMiddleware(db *gorm.DB) gin.HandlerFunc {
	return func(c *gin.Context) {
		authHeader := c.GetHeader("Authorization")
		if authHeader == "" {
			c.JSON(http.StatusUnauthorized, gin.H{"error": "Missing Authorization header"})
			c.Abort()
			return
		}

		// Check format: "Bearer asc_live_..."
		parts := strings.SplitN(authHeader, " ", 2)
		if len(parts) != 2 || parts[0] != "Bearer" {
			c.JSON(http.StatusUnauthorized, gin.H{"error": "Invalid Authorization header format"})
			c.Abort()
			return
		}

		apiKeyRaw := parts[1]

		// Validate key format
		if !strings.HasPrefix(apiKeyRaw, "asc_live_") {
			c.JSON(http.StatusUnauthorized, gin.H{"error": "Invalid API key format"})
			c.Abort()
			return
		}

		// Hash the key
		hasher := sha256.New()
		hasher.Write([]byte(apiKeyRaw))
		keyHash := hex.EncodeToString(hasher.Sum(nil))

		// Look up in database
		var apiKey models.APIKey
		if err := db.Where("key_hash = ?", keyHash).First(&apiKey).Error; err != nil {
			if err == gorm.ErrRecordNotFound {
				c.JSON(http.StatusUnauthorized, gin.H{"error": "Invalid API key"})
			} else {
				slog.Error("API key lookup failed", "err", err)
				c.JSON(http.StatusInternalServerError, gin.H{"error": "Authentication error"})
			}
			c.Abort()
			return
		}

		// Update last used timestamp (async)
		go func() {
			now := time.Now()
			db.Model(&models.APIKey{}).Where("id = ?", apiKey.ID).Update("last_used_at", now)
		}()

		// Set user context (mimic Hanko middleware format)
		c.Set("auth", true)
		c.Set("user.subject", apiKey.UserID)
		c.Set("apiKeyID", apiKey.ID)

		// SECURITY: Force team context based on API key's team
		// This prevents users from accessing different teams by switching in the UI
		// The API key is locked to its original team
		c.Set("user.id", apiKey.UserID)
		c.Set("team.id", apiKey.TeamID)
		c.Set("apikey.team_locked", true) // Flag to skip TeamScope team lookup

		// Look up user record for name/email context
		var user models.User
		if err := db.First(&user, "id = ?", apiKey.UserID).Error; err == nil {
			c.Set("user.name", user.Name)
			c.Set("user.email", user.Email)
		}

		// Agent attribution: if X-Agent-Proposal-ID header is present,
		// override display name to "Dialog AI" and set proposal context
		if proposalID := c.GetHeader("X-Agent-Proposal-ID"); proposalID != "" {
			c.Set("agent.proposalId", proposalID)
			c.Set("user.name", "Dialog AI")
			c.Set("user.email", "ai@dialog.app")
		}

		// Log the API call (async)
		go logAPICall(db, apiKey.ID, c.Request.Method, c.Request.URL.Path)

		c.Next()

		// Update log with status code after request completes
		go updateAPICallStatus(db, c.Request.URL.Path, c.Writer.Status())
	}
}

func logAPICall(db *gorm.DB, keyID uuid.UUID, method, endpoint string) {
	log := models.APICallLog{
		APIKeyID:  keyID,
		Endpoint:  endpoint,
		Method:    method,
		Timestamp: time.Now(),
	}
	if err := db.Create(&log).Error; err != nil {
		slog.Error("Failed to log API call", "err", err)
	}
}

func updateAPICallStatus(db *gorm.DB, endpoint string, statusCode int) {
	// Update the most recent log entry for this endpoint with the status code
	db.Model(&models.APICallLog{}).
		Where("endpoint = ?", endpoint).
		Order("timestamp DESC").
		Limit(1).
		Update("status_code", statusCode)
}
