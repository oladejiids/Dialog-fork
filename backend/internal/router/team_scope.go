package router

import (
	"net/http"
	"strings"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/config"
	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

// TeamScopeMiddleware ensures the user has a selected team and is a member of it.
// On success, sets "team.id" in the request context.
func TeamScopeMiddleware(db *gorm.DB, apiBase string) gin.HandlerFunc {
	join := func(suffix string) string {
		if !strings.HasPrefix(suffix, "/") {
			suffix = "/" + suffix
		}
		if apiBase == "/" || apiBase == "" {
			return suffix
		}
		return apiBase + suffix
	}
	teamsJoinPrefix := join("/teams/join/")
	authMePath := join("/auth/me")
	teamsPath := join("/teams")
	teamsInfoPrefix := join("/teams/info/")
	teamsSwitchPrefix := join("/teams/switch")
	projectsInfoPrefix := join("/projects/") // For /projects/:slug/info
	return func(c *gin.Context) {
		// Allow team join endpoints regardless of team selection status
		if strings.HasPrefix(c.Request.URL.Path, teamsJoinPrefix) {
			c.Next()
			return
		}

		// Require user from auth middleware
		v, ok := c.Get("user.subject")
		if !ok {
			c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{"error": gin.H{"code": "unauthorized", "message": "missing user"}})
			return
		}
		uid, _ := v.(string)
		if uid == "" {
			c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{"error": gin.H{"code": "unauthorized", "message": "invalid user"}})
			return
		}

		// Store user.id for handlers to use
		c.Set("user.id", uid)

		// SECURITY: If API key auth, team.id is already set and locked to the key's team
		// Skip the team selection lookup to prevent team switching from affecting API access
		if _, isAPIKey := c.Get("apikey.team_locked"); isAPIKey {
			teamIDVal, _ := c.Get("team.id")
			teamID, _ := teamIDVal.(string)

			if !config.IsSuperAdmin(uid) {
				var cnt int64
				if err := db.Model(&models.TeamMember{}).
					Where("team_id = ? AND user_id = ?", teamID, uid).
					Count(&cnt).Error; err != nil {
					c.AbortWithStatusJSON(http.StatusInternalServerError, gin.H{"error": gin.H{"code": "db_error", "message": "failed to verify membership"}})
					return
				}
				if cnt == 0 {
					c.AbortWithStatusJSON(http.StatusForbidden, gin.H{"error": gin.H{"code": "forbidden", "message": "API key's team access denied"}})
					return
				}
			}
			c.Next()
			return
		}

		// Find selected team for user
		var sel models.UserCurrentTeam
		if err := db.First(&sel, "user_id = ?", uid).Error; err != nil {
			if err == gorm.ErrRecordNotFound {
				// Allow /auth/me, /teams (create), /teams/info/*, /teams/switch, and /projects/*/info to proceed without a selected team
				if c.Request.URL.Path == authMePath ||
					c.Request.URL.Path == teamsPath ||
					strings.HasPrefix(c.Request.URL.Path, teamsInfoPrefix) ||
					strings.HasPrefix(c.Request.URL.Path, teamsSwitchPrefix) ||
					(strings.HasPrefix(c.Request.URL.Path, projectsInfoPrefix) && strings.HasSuffix(c.Request.URL.Path, "/info")) {
					c.Next()
					return
				}
				c.AbortWithStatusJSON(http.StatusBadRequest, gin.H{"error": gin.H{"code": "team_not_selected", "message": "no active team selected"}})
				return
			}
			c.AbortWithStatusJSON(http.StatusInternalServerError, gin.H{"error": gin.H{"code": "db_error", "message": "failed to load team selection"}})
			return
		}

		// Verify membership by user ID or (fallback) email match
		// Super admin bypasses membership check
		if !config.IsSuperAdmin(uid) {
			emailVal, _ := c.Get("user.email")
			email, _ := emailVal.(string)

			var cnt int64
			// First, check by user ID
			if err := db.Model(&models.TeamMember{}).
				Where("team_id = ? AND user_id = ?", sel.TeamID, uid).
				Count(&cnt).Error; err != nil {
				c.AbortWithStatusJSON(http.StatusInternalServerError, gin.H{"error": gin.H{"code": "db_error", "message": "failed to verify membership"}})
				return
			}
			// If no row by userId, optionally check by email
			if cnt == 0 && email != "" {
				if err := db.Model(&models.TeamMember{}).
					Where("team_id = ? AND email = ?", sel.TeamID, email).
					Count(&cnt).Error; err != nil {
					c.AbortWithStatusJSON(http.StatusInternalServerError, gin.H{"error": gin.H{"code": "db_error", "message": "failed to verify membership"}})
					return
				}
			}
			if cnt == 0 {
				c.AbortWithStatusJSON(http.StatusForbidden, gin.H{"error": gin.H{"code": "forbidden", "message": "not a member of selected team"}})
				return
			}
		}

		c.Set("team.id", sel.TeamID)
		c.Next()
	}
}
