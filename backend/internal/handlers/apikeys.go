package handlers

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"math/big"
	"net/http"
	"time"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

const apiKeyChars = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"

// generateAPIKey creates a new API key with format: asc_live_{32 random chars}
func generateAPIKey() (string, error) {
	const keyLength = 32
	result := make([]byte, keyLength)

	for i := 0; i < keyLength; i++ {
		num, err := rand.Int(rand.Reader, big.NewInt(int64(len(apiKeyChars))))
		if err != nil {
			return "", err
		}
		result[i] = apiKeyChars[num.Int64()]
	}

	return "asc_live_" + string(result), nil
}

// hashAPIKey hashes an API key using SHA-256
func hashAPIKey(key string) string {
	hasher := sha256.New()
	hasher.Write([]byte(key))
	return hex.EncodeToString(hasher.Sum(nil))
}

// CreateAPIKey generates a new API key for service-to-service access.
func (h *Handler) CreateAPIKey(c *gin.Context) {
	userID, _ := c.Get("user.id")
	teamID, _ := c.Get("team.id")

	var req struct {
		Name string `json:"name" binding:"required"`
	}

	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Name is required"})
		return
	}

	// Generate new key
	apiKey, err := generateAPIKey()
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to generate API key"})
		return
	}

	// Hash for storage
	keyHash := hashAPIKey(apiKey)

	// Create database record
	apiKeyModel := models.APIKey{
		UserID:    userID.(string),
		TeamID:    teamID.(string),
		Name:      req.Name,
		KeyHash:   keyHash,
		CreatedAt: time.Now(),
	}

	if err := h.DB.Create(&apiKeyModel).Error; err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to create API key"})
		return
	}

	// Return the key (only time it's shown in full)
	c.JSON(http.StatusCreated, gin.H{
		"key":       apiKey,
		"id":        apiKeyModel.ID,
		"name":      apiKeyModel.Name,
		"createdAt": apiKeyModel.CreatedAt,
	})
}

// ListAPIKeys returns all API keys for the current user.
func (h *Handler) ListAPIKeys(c *gin.Context) {
	userID, _ := c.Get("user.id")

	var keys []models.APIKey
	if err := h.DB.Where("user_id = ?", userID).Order("created_at DESC").Find(&keys).Error; err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to fetch API keys"})
		return
	}

	c.JSON(http.StatusOK, keys)
}

// DeleteAPIKey deletes an API key by ID.
func (h *Handler) DeleteAPIKey(c *gin.Context) {
	userID, _ := c.Get("user.id")
	keyID := c.Param("id")

	keyUUID, err := uuid.Parse(keyID)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid key ID"})
		return
	}

	// Delete only if owned by user
	result := h.DB.Where("id = ? AND user_id = ?", keyUUID, userID).Delete(&models.APIKey{})
	if result.Error != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to delete API key"})
		return
	}

	if result.RowsAffected == 0 {
		c.JSON(http.StatusNotFound, gin.H{"error": "API key not found"})
		return
	}

	c.Status(http.StatusNoContent)
}

// GetAPIKeyLogs returns API call logs for a specific API key.
func (h *Handler) GetAPIKeyLogs(c *gin.Context) {
	userID, _ := c.Get("user.id")
	keyID := c.Param("id")

	keyUUID, err := uuid.Parse(keyID)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": "Invalid key ID"})
		return
	}

	// Verify key belongs to user
	var apiKey models.APIKey
	if err := h.DB.Where("id = ? AND user_id = ?", keyUUID, userID).First(&apiKey).Error; err != nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "API key not found"})
		return
	}

	// Get logs
	limit := 100
	offset := 0
	if l, ok := c.GetQuery("limit"); ok {
		fmt.Sscanf(l, "%d", &limit)
	}
	if o, ok := c.GetQuery("offset"); ok {
		fmt.Sscanf(o, "%d", &offset)
	}

	var logs []models.APICallLog
	if err := h.DB.Where("api_key_id = ?", keyUUID).
		Order("timestamp DESC").
		Limit(limit).
		Offset(offset).
		Find(&logs).Error; err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": "Failed to fetch logs"})
		return
	}

	c.JSON(http.StatusOK, logs)
}
