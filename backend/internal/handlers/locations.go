package handlers

import (
	"net/http"
	"strings"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
)

// ListMyLocations returns recent saved meeting locations for the current user.
func (h *Handler) ListMyLocations(c *gin.Context) {
	userID := uuid.Nil
	if userIDStr, exists := c.Get("user.subject"); exists {
		if parsed, err := uuid.Parse(userIDStr.(string)); err == nil {
			userID = parsed
		}
	}

	if userID == uuid.Nil {
		respondError(c, http.StatusUnauthorized, "unauthorized")
		return
	}

	var locations []models.UserLocation
	if err := h.DB.Where("user_id = ?", userID).Order("created_at DESC").Limit(20).Find(&locations).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "failed to fetch locations")
		return
	}

	// Return only the values to keep payload small
	values := make([]string, 0, len(locations))
	seen := make(map[string]struct{})
	for _, loc := range locations {
		v := strings.TrimSpace(loc.Value)
		if v == "" {
			continue
		}
		if _, exists := seen[v]; exists {
			continue
		}
		seen[v] = struct{}{}
		values = append(values, v)
	}

	c.JSON(http.StatusOK, values)
}

func (h *Handler) recordUserLocation(userID uuid.UUID, value string) error {
	trimmed := strings.TrimSpace(value)
	if trimmed == "" {
		return nil
	}

	loc := models.UserLocation{
		UserID: userID,
		Value:  trimmed,
	}

	return h.DB.FirstOrCreate(&loc, models.UserLocation{UserID: userID, Value: trimmed}).Error
}
