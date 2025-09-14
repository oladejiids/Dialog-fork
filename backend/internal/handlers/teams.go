package handlers

import (
	"net/http"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/gin-gonic/gin"
)

// ListTeamMembers godoc
// @Summary List team members
// @Tags teams
// @Produce json
// @Param teamId path string true "Team ID"
// @Success 200 {array} ProjectMember
// @Failure 500 {object} ErrorEnvelope
// @Router /teams/{teamId}/members [get]
func (h *Handler) ListTeamMembers(c *gin.Context) {
	teamID := c.Param("teamId")
	var members []models.TeamMember
	if err := h.DB.Where("team_id = ?", teamID).Find(&members).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}
	out := make([]gin.H, 0, len(members))
	for _, m := range members {
		out = append(out, gin.H{"userId": m.UserID, "email": m.Email, "name": m.Name, "role": m.Role})
	}
	c.JSON(http.StatusOK, out)
}
