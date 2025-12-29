package handlers

import (
	"errors"
	"io"
	"net/http"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/gin-gonic/gin"
)

// SearchUsers godoc
// @Summary Search for users by username or email
// @Description Search for users by username or email address (used for participant selection)
// @Tags users
// @Produce json
// @Param username query string false "Username to search for"
// @Param email query string false "Email to search for"
// @Param q query string false "General search query (searches username and email)"
// @Success 200 {array} models.User
// @Failure 400 {object} ErrorEnvelope
// @Failure 404 {object} ErrorEnvelope
// @Router /users/search [post]
func (h *Handler) SearchUsers(c *gin.Context) {
	var req struct {
		Username string `json:"username"`
		Email    string `json:"email"`
		Query    string `json:"query"`
	}

	if err := c.ShouldBindJSON(&req); err != nil {
		if !errors.Is(err, io.EOF) {
			respondError(c, http.StatusBadRequest, "invalid search payload")
			return
		}
	}

	// Determine search field and value
	var users []models.User
	var err error

	db := h.DB.Limit(10)

	switch {
	case req.Username != "":
		// Search by username (case-insensitive, LIKE pattern)
		err = db.Where("LOWER(name) LIKE LOWER(?)", "%"+req.Username+"%").Find(&users).Error
	case req.Email != "":
		// Search by email
		err = db.Where("LOWER(email) LIKE LOWER(?)", "%"+req.Email+"%").Find(&users).Error
	case req.Query != "":
		// General search on both name and email
		err = db.Where("LOWER(name) LIKE LOWER(?) OR LOWER(email) LIKE LOWER(?)", "%"+req.Query+"%", "%"+req.Query+"%").Find(&users).Error
	default:
		// No query: return first page ordered by name for initial dropdown
		err = db.Order("LOWER(name)").Find(&users).Error
	}

	if err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}

	c.JSON(http.StatusOK, users)
}
