package handlers

import (
	"net/http"
	"time"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/gin-gonic/gin"
)

// ActivityHeatmap godoc
//
//	@Summary		Get team activity heatmap data
//	@Description	Returns upload and view counts per user per day for the current month.
//	@Tags			me
//	@Produce		json
//	@Success		200	{object}	ActivityHeatmapResponse
//	@Failure		500	{object}	ErrorEnvelope
//	@Router			/me/activity-heatmap [get]
func (h *Handler) ActivityHeatmap(c *gin.Context) {
	teamID := c.GetString("team.id")

	// Get year and month from query params, default to current month
	now := time.Now()
	year := now.Year()
	month := int(now.Month())

	if yearParam := c.Query("year"); yearParam != "" {
		if y, err := time.Parse("2006", yearParam); err == nil {
			year = y.Year()
		}
	}

	if monthParam := c.Query("month"); monthParam != "" {
		if m, err := time.Parse("1", monthParam); err == nil {
			month = int(m.Month())
		}
	}

	// Get month boundaries
	firstDay := time.Date(year, time.Month(month), 1, 0, 0, 0, 0, time.UTC)
	lastDay := firstDay.AddDate(0, 1, 0).Add(-time.Second)

	// Get all team members
	var members []models.TeamMember
	if err := h.DB.Where("team_id = ?", teamID).Find(&members).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}

	// Build response structure
	type DayData struct {
		Uploads int `json:"uploads"`
		Views   int `json:"views"`
	}

	type UserActivity struct {
		UserID  string          `json:"userId"`
		Name    string          `json:"name"`
		Email   string          `json:"email"`
		Avatar  string          `json:"avatarUrl,omitempty"`
		DayData map[int]DayData `json:"dayData"` // day of month -> counts
	}

	// Build user ID list for batch queries
	userIDs := make([]string, len(members))
	userMap := make(map[string]models.TeamMember)
	for i, member := range members {
		userIDs[i] = member.UserID
		userMap[member.UserID] = member
	}

	// Batch fetch all user avatars
	var users []models.User
	h.DB.Select("id, avatar_url").Where("id IN ?", userIDs).Find(&users)
	avatarMap := make(map[string]string)
	for _, user := range users {
		if user.AvatarURL != nil {
			avatarMap[user.ID] = *user.AvatarURL
		}
	}

	// Batch fetch all upload counts for the team
	type UserDayCount struct {
		UserID string
		Day    int
		Count  int64
	}
	var uploadResults []UserDayCount
	h.DB.Model(&models.Video{}).
		Select("uploaded_by_id as user_id, CAST(strftime('%d', created_at) AS INTEGER) as day, COUNT(*) as count").
		Where("team_id = ? AND uploaded_by_id IN ? AND created_at >= ? AND created_at <= ?",
			teamID, userIDs, firstDay, lastDay).
		Group("uploaded_by_id, day").
		Scan(&uploadResults)

	// Batch fetch all view counts for the team
	var viewResults []UserDayCount
	h.DB.Table("video_views").
		Select("video_views.user_id, CAST(strftime('%d', video_views.created_at) AS INTEGER) as day, COUNT(*) as count").
		Joins("JOIN videos ON video_views.video_id = videos.id").
		Where("videos.team_id = ? AND video_views.user_id IN ? AND video_views.created_at >= ? AND video_views.created_at <= ?",
			teamID, userIDs, firstDay, lastDay).
		Group("video_views.user_id, day").
		Scan(&viewResults)

	// Build response structure
	response := make([]UserActivity, 0, len(members))
	for _, member := range members {
		userActivity := UserActivity{
			UserID:  member.UserID,
			Name:    member.Name,
			Email:   member.Email,
			Avatar:  avatarMap[member.UserID],
			DayData: make(map[int]DayData),
		}

		// Populate upload data
		for _, result := range uploadResults {
			if result.UserID == member.UserID {
				day := result.Day
				if dayData, exists := userActivity.DayData[day]; exists {
					dayData.Uploads = int(result.Count)
					userActivity.DayData[day] = dayData
				} else {
					userActivity.DayData[day] = DayData{Uploads: int(result.Count), Views: 0}
				}
			}
		}

		// Populate view data
		for _, result := range viewResults {
			if result.UserID == member.UserID {
				day := result.Day
				if dayData, exists := userActivity.DayData[day]; exists {
					dayData.Views = int(result.Count)
					userActivity.DayData[day] = dayData
				} else {
					userActivity.DayData[day] = DayData{Uploads: 0, Views: int(result.Count)}
				}
			}
		}

		response = append(response, userActivity)
	}

	c.JSON(http.StatusOK, gin.H{
		"year":  year,
		"month": month,
		"users": response,
	})
}
