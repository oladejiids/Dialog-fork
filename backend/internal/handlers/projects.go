package handlers

import (
	"bytes"
	"encoding/json"
	"errors"
	"image"
	"image/jpeg"
	"image/png"
	"io"
	"log/slog"
	"net/http"
	"path"
	"strings"
	"time"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/gin-gonic/gin"
	"github.com/nfnt/resize"
	"gorm.io/gorm"
)

// ListProjects godoc
//
//	@Summary		List projects
//	@Description	Returns all projects optionally filtered by search query q.
//	@Tags			projects
//	@Produce		json
//	@Param			q	query		string	false	"Search substring (case-insensitive)"
//	@Success		200	{array}		Project
//	@Failure		500	{object}	ErrorEnvelope
//	@Router			/projects [get]
func (h *Handler) ListProjects(c *gin.Context) {
	var items []models.Project
	limit := parseLimit(c, 50, 200)
	offset := parseOffset(c)
	q := strings.TrimSpace(c.Query("q"))
	teamID := c.GetString("team.id")

	// Build base query for counting
	countTx := h.DB.Model(&models.Project{}).Where("team_id = ?", teamID)
	if q != "" {
		countTx = countTx.Where("LOWER(name) LIKE ? OR LOWER(description) LIKE ?", "%"+strings.ToLower(q)+"%", "%"+strings.ToLower(q)+"%")
	}

	// Get total count
	var total int64
	if err := countTx.Count(&total).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}

	// Build query with pagination
	tx := h.DB.Where("team_id = ?", teamID).Order("created_at DESC")
	if limit > 0 {
		tx = tx.Limit(limit).Offset(offset)
	}
	if q != "" {
		tx = tx.Where("LOWER(name) LIKE ? OR LOWER(description) LIKE ?", "%"+strings.ToLower(q)+"%", "%"+strings.ToLower(q)+"%")
	}
	if err := tx.Find(&items).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}

	// Load members for each project to determine ownership
	projectSlugs := make([]string, len(items))
	for i, p := range items {
		projectSlugs[i] = p.Slug
	}

	var members []models.ProjectMember
	if err := h.DB.Where("team_id = ? AND project_slug IN ?", teamID, projectSlugs).Find(&members).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}

	// Group members by project and find owners
	memberMap := make(map[string][]models.ProjectMember)
	for _, m := range members {
		memberMap[m.ProjectSlug] = append(memberMap[m.ProjectSlug], m)
	}

	// Add owner info to response
	result := make([]ListMyProjectsItem, len(items))
	for i, p := range items {
		item := ListMyProjectsItem{
			Slug:         p.Slug,
			Name:         p.Name,
			Description:  p.Description,
			Icon:         p.Icon,
			ThumbnailURL: p.ThumbnailURL,
			VideosCount:  p.VideosCount,
			CreatedAt:    p.CreatedAt.Format(time.RFC3339),
			UpdatedAt:    p.UpdatedAt.Format(time.RFC3339),
			OwnerID:      "",
			OwnerName:    "",
		}
		if projectMembers, exists := memberMap[p.Slug]; exists {
			for _, m := range projectMembers {
				if m.Role == "owner" {
					item.OwnerID = m.UserID
					ownerName := strings.TrimSpace(m.Name)
					if ownerName == "" || strings.EqualFold(ownerName, m.Email) {
						if resolved := strings.TrimSpace(h.getUserName(m.UserID)); resolved != "" {
							ownerName = resolved
						}
					}
					if ownerName == "" {
						ownerName = strings.TrimSpace(m.Email)
					}
					item.OwnerName = ownerName
					break
				}
			}
		}
		result[i] = item
	}

	c.JSON(http.StatusOK, gin.H{
		"items":  result,
		"total":  total,
		"limit":  limit,
		"offset": offset,
	})
}

// CreateProject godoc
//
//	@Summary	Create a project
//	@Tags		projects
//	@Accept		json
//	@Produce	json
//	@Param		request	body		CreateProjectRequest	true	"Project payload"
//	@Success	201		{object}	Project
//	@Failure	400		{object}	ErrorEnvelope
//	@Failure	500		{object}	ErrorEnvelope
//	@Router		/projects [post]
func (h *Handler) CreateProject(c *gin.Context) {
	var req struct {
		Name         string  `json:"name"`
		Description  *string `json:"description"`
		Icon         *string `json:"icon"`
		ThumbnailURL *string `json:"thumbnailUrl"`
	}
	if err := c.ShouldBindJSON(&req); err != nil || strings.TrimSpace(req.Name) == "" {
		respondError(c, http.StatusBadRequest, "invalid request")
		return
	}

	// Debug logging
	slog.Info("Creating project", "name", req.Name, "name_len", len(req.Name))

	slug := slugify(req.Name)
	slog.Info("Generated slug", "slug", slug, "slug_len", len(slug))

	p := models.Project{Slug: slug, Name: strings.TrimSpace(req.Name), Description: req.Description, TeamID: c.GetString("team.id")}
	slog.Info("Created project struct", "p.Slug", p.Slug, "p.Name", p.Name)
	if req.Icon != nil {
		p.Icon = req.Icon
	}
	if req.ThumbnailURL != nil {
		p.ThumbnailURL = req.ThumbnailURL
	}
	if err := h.DB.Create(&p).Error; err != nil {
		respondError(c, http.StatusBadRequest, "could not create project")
		return
	}

	slog.Info("Saved project to database", "p.Slug", p.Slug, "p.Name", p.Name)

	// Add creator as owner member
	userID := c.GetString("user.subject")
	if userID != "" {
		pm := models.ProjectMember{
			TeamID:      p.TeamID,
			ProjectSlug: p.Slug,
			UserID:      userID,
			Email:       c.GetString("user.email"),
			Name:        c.GetString("user.name"),
			Role:        "owner",
		}
		if err := h.DB.Create(&pm).Error; err != nil {
			// Log error but don't fail the project creation
			// The user can still access the project through team ownership
		}
	}

	// Log project creation
	teamID := c.GetString("team.id")
	slog.Info("project created",
		"event", "project.created",
		"user_id", userID,
		"team_id", teamID,
		"project_slug", p.Slug,
		"project_name", p.Name,
	)

	c.JSON(http.StatusCreated, p)
}

// GetProject godoc
//
//	@Summary	Get a project
//	@Tags		projects
//	@Produce	json
//	@Param		slug	path		string	true	"Project slug"
//	@Success	200		{object}	Project
//	@Failure	404		{object}	ErrorEnvelope
//	@Router		/projects/{slug} [get]
func (h *Handler) GetProject(c *gin.Context) {
	var p models.Project
	if err := h.DB.First(&p, "slug = ? AND team_id = ?", c.Param("slug"), c.GetString("team.id")).Error; err != nil {
		respondError(c, http.StatusNotFound, "project not found")
		return
	}
	c.JSON(http.StatusOK, p)
}

// GetProjectInfo godoc
//
//	@Summary	Get project team info (for auto-switching)
//	@Description	Returns team information for a project without requiring the user to be on that team. Used for automatic team switching.
//	@Tags		projects
//	@Produce	json
//	@Param		slug	path		string	true	"Project slug"
//	@Success	200		{object}	object{teamId=string,projectSlug=string,projectName=string,isMember=boolean}
//	@Failure	404		{object}	ErrorEnvelope
//	@Router		/projects/{slug}/info [get]
func (h *Handler) GetProjectInfo(c *gin.Context) {
	slug := c.Param("slug")
	userID := c.GetString("user.subject")
	activeTeamID := c.GetString("team.id")

	slog.Info("[GetProjectInfo] Request", "slug", slug, "userID", userID)

	// Find ALL projects with this slug (could be in multiple teams)
	var projects []models.Project
	if err := h.DB.Where("slug = ?", slug).Find(&projects).Error; err != nil {
		slog.Warn("[GetProjectInfo] DB error", "error", err)
		respondError(c, http.StatusNotFound, "project not found")
		return
	}

	if len(projects) == 0 {
		slog.Warn("[GetProjectInfo] No projects found", "slug", slug)
		respondError(c, http.StatusNotFound, "project not found")
		return
	}

	slog.Info("[GetProjectInfo] Found projects", "count", len(projects), "slug", slug)

	// Check which projects the user is a team member of
	var userTeams []models.TeamMember
	if userID != "" {
		h.DB.Where("user_id = ?", userID).Find(&userTeams)
	}

	userTeamIDs := make(map[string]bool)
	for _, tm := range userTeams {
		userTeamIDs[tm.TeamID] = true
	}

	slog.Info("[GetProjectInfo] User team memberships", "teamCount", len(userTeams), "teamIDs", userTeamIDs)

	// Prefer the currently selected team when possible.
	if activeTeamID != "" {
		for _, p := range projects {
			if p.TeamID == activeTeamID {
				_, isMember := userTeamIDs[p.TeamID]
				slog.Info("[GetProjectInfo] Matched active team", "teamID", p.TeamID, "projectSlug", p.Slug, "isMember", isMember)
				c.JSON(http.StatusOK, ProjectInfoResponse{
					TeamID:      p.TeamID,
					ProjectSlug: p.Slug,
					ProjectName: p.Name,
					IsMember:    isMember,
				})
				return
			}
		}
	}

	// Find the first project where user is a team member
	for _, p := range projects {
		if userTeamIDs[p.TeamID] {
			slog.Info("[GetProjectInfo] User IS member", "teamID", p.TeamID, "projectSlug", p.Slug)
			c.JSON(http.StatusOK, ProjectInfoResponse{
				TeamID:      p.TeamID,
				ProjectSlug: p.Slug,
				ProjectName: p.Name,
				IsMember:    true,
			})
			return
		}
	}

	// User is not a member of any team that has this project
	// Return the first project found
	p := projects[0]
	slog.Info("[GetProjectInfo] User is NOT member", "teamID", p.TeamID, "projectSlug", p.Slug)
	c.JSON(http.StatusOK, ProjectInfoResponse{
		TeamID:      p.TeamID,
		ProjectSlug: p.Slug,
		ProjectName: p.Name,
		IsMember:    false,
	})
}

// UpdateProject godoc
//
//	@Summary	Update a project
//	@Tags		projects
//	@Accept		json
//	@Produce	json
//	@Param		slug	path		string					true	"Project slug"
//	@Param		request	body		UpdateProjectRequest	true	"Fields to update"
//	@Success	200		{object}	Project
//	@Failure	401	{object}	ErrorEnvelope
//	@Failure	403	{object}	ErrorEnvelope
//	@Failure	400		{object}	ErrorEnvelope
//	@Failure	404		{object}	ErrorEnvelope
//	@Failure	500		{object}	ErrorEnvelope
//	@Router		/projects/{slug} [patch]
func (h *Handler) UpdateProject(c *gin.Context) {
	p, ok := h.ensureProjectPermission(c, c.Param("slug"), true)
	if !ok {
		return
	}

	// Read the raw request body
	bodyBytes, err := io.ReadAll(c.Request.Body)
	if err != nil {
		respondError(c, http.StatusBadRequest, "failed to read request body")
		return
	}

	// Parse as JSON
	var rawBody map[string]interface{}
	if err := json.Unmarshal(bodyBytes, &rawBody); err != nil {
		respondError(c, http.StatusBadRequest, "invalid JSON")
		return
	}

	// Parse into structured body
	var body struct {
		Name         *string `json:"name"`
		Description  *string `json:"description"`
		Icon         *string `json:"icon"`
		ThumbnailURL *string `json:"thumbnailUrl"`
	}
	if err := json.Unmarshal(bodyBytes, &body); err != nil {
		respondError(c, http.StatusBadRequest, "invalid body")
		return
	}

	// Track changes for audit log
	changes := make(map[string]any)
	projectUpdates := make(map[string]any)
	oldSlug := p.Slug
	slugChanged := false

	// Handle thumbnailUrl - check if it was explicitly provided
	if _, hasThumbnail := rawBody["thumbnailUrl"]; hasThumbnail {
		thumbnailVal := rawBody["thumbnailUrl"]
		if thumbnailVal == nil {
			// Explicitly set to null - clear the thumbnail
			p.ThumbnailURL = nil
			changes["thumbnailUrl"] = nil
			projectUpdates["thumbnail_url"] = nil
		} else if strVal, ok := thumbnailVal.(string); ok {
			p.ThumbnailURL = &strVal
			changes["thumbnailUrl"] = strVal
			projectUpdates["thumbnail_url"] = strVal
		}
	}

	if body.Name != nil {
		newSlug := slugify(*body.Name)
		// Check if the new slug conflicts with another project
		var existing models.Project
		if err := h.DB.Where("slug = ? AND team_id = ? AND slug != ?", newSlug, p.TeamID, p.Slug).First(&existing).Error; err == nil {
			// Conflict - don't update slug
			p.Name = *body.Name
			changes["name"] = *body.Name
			projectUpdates["name"] = *body.Name
		} else {
			// No conflict - update both name and slug
			p.Name = *body.Name
			p.Slug = newSlug
			changes["name"] = *body.Name
			changes["slug"] = newSlug
			projectUpdates["name"] = *body.Name
			projectUpdates["slug"] = newSlug
			slugChanged = newSlug != oldSlug
		}
	}
	if body.Description != nil {
		p.Description = body.Description
		changes["description"] = *body.Description
		projectUpdates["description"] = body.Description
	}
	if body.Icon != nil {
		p.Icon = body.Icon
		changes["icon"] = *body.Icon
		projectUpdates["icon"] = *body.Icon
	}

	if len(projectUpdates) > 0 {
		err := h.DB.Transaction(func(tx *gorm.DB) error {
			if slugChanged {
				// Create a replacement row before moving related records to avoid cascading deletes
				newProject := models.Project{
					TeamID:           p.TeamID,
					Slug:             p.Slug,
					Name:             p.Name,
					Description:      p.Description,
					Icon:             p.Icon,
					ThumbnailURL:     p.ThumbnailURL,
					VideosCount:      p.VideosCount,
					TotalDurationSec: p.TotalDurationSec,
					CreatedAt:        p.CreatedAt,
					UpdatedAt:        time.Now(),
				}

				if err := tx.Create(&newProject).Error; err != nil {
					return err
				}

				if err := tx.Model(&models.ProjectMember{}).
					Where("team_id = ? AND project_slug = ?", p.TeamID, oldSlug).
					Update("project_slug", newProject.Slug).Error; err != nil {
					return err
				}
				if err := tx.Model(&models.Video{}).
					Where("team_id = ? AND project_slug = ?", p.TeamID, oldSlug).
					Update("project_slug", newProject.Slug).Error; err != nil {
					return err
				}
				if err := tx.Model(&models.ShareLink{}).
					Where("team_id = ? AND resource_type = ? AND resource_id = ?", p.TeamID, "project", oldSlug).
					Update("resource_id", newProject.Slug).Error; err != nil {
					return err
				}

				if err := tx.Where("slug = ? AND team_id = ?", oldSlug, p.TeamID).Delete(&models.Project{}).Error; err != nil {
					return err
				}

				*p = newProject
				return nil
			}

			if err := tx.Model(&models.Project{}).
				Where("slug = ? AND team_id = ?", oldSlug, p.TeamID).
				Updates(projectUpdates).Error; err != nil {
				return err
			}
			return nil
		})
		if err != nil {
			slog.Error("failed to update project", "slug", oldSlug, "team_id", p.TeamID, "error", err)
			respondError(c, http.StatusInternalServerError, "update failed")
			return
		}

		// Refresh project with latest values (including timestamps)
		if err := h.DB.Where("slug = ? AND team_id = ?", p.Slug, p.TeamID).First(p).Error; err != nil {
			respondError(c, http.StatusInternalServerError, "update failed")
			return
		}
	}

	// Log project update
	if len(changes) > 0 {
		userID := c.GetString("user.subject")
		teamID := c.GetString("team.id")
		attrs := []any{
			"event", "project.updated",
			"user_id", userID,
			"team_id", teamID,
			"project_slug", p.Slug,
		}
		for k, v := range changes {
			attrs = append(attrs, "change."+k, v)
		}
		slog.Info("project updated", attrs...)
	}

	c.JSON(http.StatusOK, p)
}

// DeleteProject godoc
//
//	@Summary	Delete a project
//	@Tags		projects
//	@Param		slug	path		string	true	"Project slug"
//	@Success	204		{string}	string	"No Content"
//	@Failure	401	{object}	ErrorEnvelope
//	@Failure	403	{object}	ErrorEnvelope
//	@Failure	404	{object}	ErrorEnvelope
//	@Failure	500		{object}	ErrorEnvelope
//	@Router		/projects/{slug} [delete]
func (h *Handler) DeleteProject(c *gin.Context) {
	slug := c.Param("slug")
	proj, ok := h.ensureProjectPermission(c, slug, true)
	if !ok {
		return
	}

	slog.Info("Deleting project", "slug", slug, "teamID", proj.TeamID)

	// Delete associated share links
	if err := h.DB.Where("team_id = ? AND resource_type = ? AND resource_id = ?", proj.TeamID, "project", slug).Delete(&models.ShareLink{}).Error; err != nil {
		slog.Error("Failed to delete project share links", "slug", slug, "teamID", proj.TeamID, "error", err)
		respondError(c, http.StatusInternalServerError, "delete failed")
		return
	}

	if err := h.DB.Delete(&models.Project{}, "slug = ? AND team_id = ?", slug, proj.TeamID).Error; err != nil {
		slog.Error("Failed to delete project", "slug", slug, "teamID", proj.TeamID, "error", err)
		respondError(c, http.StatusInternalServerError, "delete failed")
		return
	}

	// Log project deletion
	userID := c.GetString("user.subject")
	slog.Info("project deleted",
		"event", "project.deleted",
		"user_id", userID,
		"team_id", proj.TeamID,
		"project_slug", slug,
	)

	slog.Info("Successfully deleted project", "slug", slug, "teamID", proj.TeamID)
	c.Status(http.StatusNoContent)
}

// ListMembers godoc
//
//	@Summary	List project members
//	@Tags		projects
//	@Produce	json
//	@Param		slug	path		string	true	"Project slug"
//	@Success	200		{array}		ProjectMember
//	@Failure	401	{object}	ErrorEnvelope
//	@Failure	403	{object}	ErrorEnvelope
//	@Failure	404	{object}	ErrorEnvelope
//	@Failure	500		{object}	ErrorEnvelope
//	@Router		/projects/{slug}/members [get]
func (h *Handler) ListMembers(c *gin.Context) {
	slug := c.Param("slug")
	teamID := c.GetString("team.id")

	// Ensure project exists and belongs to team (but don't require project membership)
	var project models.Project
	if err := h.DB.First(&project, "slug = ? AND team_id = ?", slug, teamID).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			respondError(c, http.StatusNotFound, "project not found")
		} else {
			respondError(c, http.StatusInternalServerError, "db error")
		}
		return
	}

	var ms []models.ProjectMember
	if err := h.DB.Where("team_id = ? AND project_slug = ?", teamID, slug).Find(&ms).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}
	// shape as in spec
	out := make([]gin.H, 0, len(ms))
	for _, m := range ms {
		if m.Name == "" || m.Name == m.Email {
			name := h.getUserName(m.UserID)
			if name != "" {
				m.Name = name
			}
		}

		payload := gin.H{
			"userId": m.UserID,
			"email":  m.Email,
			"name":   m.Name,
			"role":   m.Role,
		}
		if avatar := gravatarURL(m.Email); avatar != nil && *avatar != "" {
			payload["avatarUrl"] = *avatar
		}
		out = append(out, payload)
	}
	c.JSON(http.StatusOK, out)
}

// AddMembers godoc
//
//	@Summary	Add members to a project
//	@Tags		projects
//	@Accept		json
//	@Produce	json
//	@Param		slug	path		string						true	"Project slug"
//	@Param		request	body		AddProjectMembersRequest	true	"Members payload"
//	@Success	200		{object}	AddProjectMembersResponse
//	@Failure	401	{object}	ErrorEnvelope
//	@Failure	403	{object}	ErrorEnvelope
//	@Failure	400		{object}	ErrorEnvelope
//	@Failure	404	{object}	ErrorEnvelope
//	@Failure	500		{object}	ErrorEnvelope
//	@Router		/projects/{slug}/members [post]
func (h *Handler) AddMembers(c *gin.Context) {
	slug := c.Param("slug")
	teamID := c.GetString("team.id")
	userID := c.GetString("user.subject")
	if userID == "" {
		respondError(c, http.StatusUnauthorized, "missing user")
		return
	}

	var project models.Project
	if err := h.DB.First(&project, "slug = ? AND team_id = ?", slug, teamID).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			respondError(c, http.StatusNotFound, "project not found")
		} else {
			respondError(c, http.StatusInternalServerError, "db error")
		}
		return
	}
	var body struct {
		Emails  []string `json:"emails,omitempty"`
		UserIDs []string `json:"userIds,omitempty"`
		Role    string   `json:"role"`
	}
	if err := c.ShouldBindJSON(&body); err != nil || (len(body.Emails) == 0 && len(body.UserIDs) == 0) {
		respondError(c, http.StatusBadRequest, "invalid request")
		return
	}
	if body.Role == "" {
		body.Role = "member"
	}

	teamID = project.TeamID

	// Resolve requester membership details to support self-join for team members
	var requesterTeamMember models.TeamMember
	tmErr := h.DB.Where("team_id = ? AND user_id = ?", teamID, userID).First(&requesterTeamMember).Error
	if tmErr != nil {
		userEmail := c.GetString("user.email")
		if userEmail != "" {
			tmErr = h.DB.Where("team_id = ? AND email = ?", teamID, userEmail).First(&requesterTeamMember).Error
		}
		if tmErr != nil {
			respondError(c, http.StatusForbidden, "not a team member")
			return
		}
	}
	if requesterTeamMember.UserID == "" {
		requesterTeamMember.UserID = userID
	}
	if requesterTeamMember.Email == "" {
		requesterTeamMember.Email = c.GetString("user.email")
	}

	var requesterProjectMember models.ProjectMember
	pmErr := h.DB.Select("role").Where("team_id = ? AND project_slug = ? AND user_id = ?", teamID, slug, userID).First(&requesterProjectMember).Error
	isProjectOwner := pmErr == nil && strings.EqualFold(requesterProjectMember.Role, "owner")

	selfEmails := map[string]struct{}{}
	if requesterTeamMember.Email != "" {
		selfEmails[strings.ToLower(requesterTeamMember.Email)] = struct{}{}
	}
	if email := c.GetString("user.email"); email != "" {
		selfEmails[strings.ToLower(email)] = struct{}{}
	}

	selfIDsOnly := true
	for _, id := range body.UserIDs {
		if id != userID {
			selfIDsOnly = false
			break
		}
	}
	selfEmailsOnly := true
	for _, e := range body.Emails {
		if _, ok := selfEmails[strings.ToLower(e)]; !ok {
			selfEmailsOnly = false
			break
		}
	}
	isSelfRequest := (len(body.UserIDs) > 0 || len(body.Emails) > 0) && selfIDsOnly && selfEmailsOnly

	if !isProjectOwner && !isSelfRequest {
		respondError(c, http.StatusForbidden, "owner role required")
		return
	}

	added := []ProjectMemberAddedItem{}
	skipped := []ProjectMemberSkippedItem{}

	// Handle user IDs directly
	for _, userID := range body.UserIDs {

		// Check if already a member (by user ID)
		var existing models.ProjectMember
		if err := h.DB.Where("team_id = ? AND project_slug = ? AND user_id = ?", teamID, slug, userID).First(&existing).Error; err == nil {
			skipped = append(skipped, ProjectMemberSkippedItem{UserID: userID, Reason: "already_member"})
			continue
		}

		// Get user details from team members
		var tm models.TeamMember
		if err := h.DB.Where("team_id = ? AND user_id = ?", teamID, userID).First(&tm).Error; err != nil {
			skipped = append(skipped, ProjectMemberSkippedItem{UserID: userID, Reason: "not_team_member"})
			continue
		}

		pm := models.ProjectMember{
			TeamID:      teamID,
			ProjectSlug: slug,
			UserID:      userID,
			Email:       tm.Email,
			Name:        tm.Name,
			Role:        body.Role,
		}
		if err := h.DB.Create(&pm).Error; err != nil {
			skipped = append(skipped, ProjectMemberSkippedItem{UserID: userID, Reason: "db"})
			continue
		}
		added = append(added, ProjectMemberAddedItem{UserID: pm.UserID, Email: pm.Email})
		// Log member addition
		currentUserID := c.GetString("user.subject")
		slog.Info("project member added",
			"event", "project.member.added",
			"user_id", currentUserID,
			"team_id", teamID,
			"project_slug", project.Slug,
			"member_email", tm.Email,
			"role", body.Role,
		)
	}

	// Handle emails (for inviting new users or resolving to existing)
	for _, e := range body.Emails {
		// Check if already invited/member by email
		var existing models.ProjectMember
		if err := h.DB.Where("team_id = ? AND project_slug = ? AND email = ?", teamID, slug, e).First(&existing).Error; err == nil {
			skipped = append(skipped, ProjectMemberSkippedItem{Email: e, Reason: "already_invited"})
			continue
		}

		// Try to resolve email to existing user
		var user models.User
		userID := ""
		name := e
		if err := h.DB.Where("email = ?", e).First(&user).Error; err == nil {
			userID = user.ID
			name = user.Name
			// Check if already member by userId
			if err := h.DB.Where("team_id = ? AND project_slug = ? AND user_id = ?", teamID, slug, userID).First(&existing).Error; err == nil {
				skipped = append(skipped, ProjectMemberSkippedItem{Email: e, Reason: "already_member"})
				continue
			}
			// Check if user is team member
			var tm models.TeamMember
			if err := h.DB.Where("team_id = ? AND user_id = ?", teamID, userID).First(&tm).Error; err != nil {
				skipped = append(skipped, ProjectMemberSkippedItem{Email: e, Reason: "user_not_team_member"})
				continue
			}
		}

		pm := models.ProjectMember{
			TeamID:      teamID,
			ProjectSlug: slug,
			UserID:      userID,
			Email:       e,
			Name:        name,
			Role:        body.Role,
		}
		if err := h.DB.Create(&pm).Error; err != nil {
			skipped = append(skipped, ProjectMemberSkippedItem{Email: e, Reason: "db"})
			continue
		}
		added = append(added, ProjectMemberAddedItem{UserID: pm.UserID, Email: pm.Email})
		// Log member addition
		currentUserID := c.GetString("user.subject")
		slog.Info("project member added",
			"event", "project.member.added",
			"user_id", currentUserID,
			"team_id", teamID,
			"project_slug", project.Slug,
			"member_email", e,
			"role", body.Role,
		)
	}

	c.JSON(http.StatusOK, AddProjectMembersResponseTyped{Added: added, Skipped: skipped})
}

// JoinProject godoc
//
//	@Summary	Join a project (add yourself)
//	@Tags		projects
//	@Produce	json
//	@Param		slug	path		string	true	"Project slug"
//	@Success	200		{object}	map[string]string
//	@Failure	401	{object}	ErrorEnvelope
//	@Failure	403	{object}	ErrorEnvelope
//	@Failure	404	{object}	ErrorEnvelope
//	@Failure	409	{object}	ErrorEnvelope
//	@Failure	500		{object}	ErrorEnvelope
//	@Router		/projects/{slug}/join [post]
func (h *Handler) JoinProject(c *gin.Context) {
	slug := c.Param("slug")
	teamID := c.GetString("team.id")
	userID := c.GetString("user.subject")
	if userID == "" {
		respondError(c, http.StatusUnauthorized, "missing user")
		return
	}

	// Ensure project exists and belongs to team
	var project models.Project
	if err := h.DB.First(&project, "slug = ? AND team_id = ?", slug, teamID).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			respondError(c, http.StatusNotFound, "project not found")
		} else {
			respondError(c, http.StatusInternalServerError, "db error")
		}
		return
	}

	// Check if already a member
	var existing models.ProjectMember
	if err := h.DB.Where("team_id = ? AND project_slug = ? AND user_id = ?", teamID, slug, userID).First(&existing).Error; err == nil {
		respondError(c, http.StatusConflict, "already a member")
		return
	}

	// Get user details from team members
	var tm models.TeamMember
	if err := h.DB.Where("team_id = ? AND user_id = ?", teamID, userID).First(&tm).Error; err != nil {
		respondError(c, http.StatusForbidden, "not a team member")
		return
	}

	// Add as member
	pm := models.ProjectMember{
		TeamID:      teamID,
		ProjectSlug: slug,
		UserID:      userID,
		Email:       tm.Email,
		Name:        tm.Name,
		Role:        "member",
	}
	if err := h.DB.Create(&pm).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "failed to join project")
		return
	}

	// Log join
	slog.Info("user joined project",
		"event", "project.joined",
		"user_id", userID,
		"team_id", teamID,
		"project_slug", slug,
	)

	c.JSON(http.StatusOK, map[string]string{"message": "joined project"})
}

// LeaveProject godoc
//
//	@Summary	Leave a project (remove yourself)
//	@Tags		projects
//	@Param		slug	path		string	true	"Project slug"
//	@Success	204		{string}	string	"No Content"
//	@Failure	401	{object}	ErrorEnvelope
//	@Failure	403	{object}	ErrorEnvelope
//	@Failure	404	{object}	ErrorEnvelope
//	@Failure	500		{object}	ErrorEnvelope
//	@Router		/projects/{slug}/leave [post]
func (h *Handler) LeaveProject(c *gin.Context) {
	slug := c.Param("slug")
	teamID := c.GetString("team.id")
	userID := c.GetString("user.subject")
	if userID == "" {
		respondError(c, http.StatusUnauthorized, "missing user")
		return
	}

	// Ensure project exists and belongs to team
	var project models.Project
	if err := h.DB.First(&project, "slug = ? AND team_id = ?", slug, teamID).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			respondError(c, http.StatusNotFound, "project not found")
		} else {
			respondError(c, http.StatusInternalServerError, "db error")
		}
		return
	}

	// Remove membership
	if err := h.DB.Delete(&models.ProjectMember{}, "team_id = ? AND project_slug = ? AND user_id = ?", teamID, slug, userID).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "failed to leave project")
		return
	}

	// Log leave
	slog.Info("user left project",
		"event", "project.left",
		"user_id", userID,
		"team_id", teamID,
		"project_slug", slug,
	)

	c.Status(http.StatusNoContent)
}

// RemoveMember godoc
//
//	@Summary	Remove a project member
//	@Tags		projects
//	@Param		slug	path		string	true	"Project slug"
//	@Param		userId	path		string	true	"User ID"
//	@Success	204		{string}	string	"No Content"
//	@Failure	401	{object}	ErrorEnvelope
//	@Failure	403	{object}	ErrorEnvelope
//	@Failure	404	{object}	ErrorEnvelope
//	@Failure	500		{object}	ErrorEnvelope
//	@Router		/projects/{slug}/members/{userId} [delete]
func (h *Handler) RemoveMember(c *gin.Context) {
	slug := c.Param("slug")
	userID := c.GetString("user.subject")
	teamID := c.GetString("team.id")
	if userID == "" {
		respondError(c, http.StatusUnauthorized, "missing user")
		return
	}

	var project models.Project
	if err := h.DB.First(&project, "slug = ? AND team_id = ?", slug, teamID).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			respondError(c, http.StatusNotFound, "project not found")
		} else {
			respondError(c, http.StatusInternalServerError, "db error")
		}
		return
	}

	targetUserID := c.Param("userId")
	if targetUserID == "" {
		respondError(c, http.StatusBadRequest, "invalid user")
		return
	}

	isSelfRemoval := targetUserID == userID

	var requesterMember models.ProjectMember
	if err := h.DB.Select("role").Where("team_id = ? AND project_slug = ? AND user_id = ?", teamID, slug, userID).First(&requesterMember).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			respondError(c, http.StatusForbidden, "not a project member")
		} else {
			respondError(c, http.StatusInternalServerError, "permission check failed")
		}
		return
	}

	if !isSelfRemoval && !strings.EqualFold(requesterMember.Role, "owner") {
		respondError(c, http.StatusForbidden, "owner role required")
		return
	}

	// Ensure the target membership exists (helpful for self-removal error messaging)
	var targetMember models.ProjectMember
	if err := h.DB.Where("team_id = ? AND project_slug = ? AND user_id = ?", teamID, slug, targetUserID).First(&targetMember).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			respondError(c, http.StatusNotFound, "member not found")
		} else {
			respondError(c, http.StatusInternalServerError, "permission check failed")
		}
		return
	}

	if err := h.DB.Delete(&models.ProjectMember{}, "team_id = ? AND project_slug = ? AND user_id = ?", teamID, slug, targetUserID).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "remove failed")
		return
	}

	slog.Info("project member removed",
		"event", "project.member.removed",
		"user_id", userID,
		"team_id", project.TeamID,
		"project_slug", project.Slug,
		"member_user_id", targetUserID,
		"self", isSelfRemoval,
	)

	c.Status(http.StatusNoContent)
}

// UploadProjectThumbnail godoc
//
//	@Summary	Upload project thumbnail
//	@Tags		projects
//	@Accept		multipart/form-data
//	@Produce	json
//	@Param		slug	path		string	true	"Project slug"
//	@Param		file	formData	file	true	"Image file"
//	@Success	200		{object}	map[string]string
//	@Failure	401	{object}	ErrorEnvelope
//	@Failure	403	{object}	ErrorEnvelope
//	@Failure	400		{object}	ErrorEnvelope
//	@Failure	404		{object}	ErrorEnvelope
//	@Failure	500		{object}	ErrorEnvelope
//	@Router		/projects/{slug}/thumbnail [post]
func (h *Handler) UploadProjectThumbnail(c *gin.Context) {
	slug := c.Param("slug")
	project, ok := h.ensureProjectPermission(c, slug, true)
	if !ok {
		return
	}

	file, header, err := c.Request.FormFile("file")
	if err != nil {
		respondError(c, http.StatusBadRequest, "no file provided")
		return
	}
	defer file.Close()

	// Validate file type
	contentType := header.Header.Get("Content-Type")
	if !strings.HasPrefix(contentType, "image/") {
		respondError(c, http.StatusBadRequest, "file must be an image")
		return
	}

	// Validate file size (max 5MB)
	if header.Size > 5*1024*1024 {
		respondError(c, http.StatusBadRequest, "file too large (max 5MB)")
		return
	}

	// For now, store as data URL (base64 encoded)
	data, err := io.ReadAll(file)
	if err != nil {
		respondError(c, http.StatusInternalServerError, "failed to read file")
		return
	}

	// Decode image
	img, format, err := image.Decode(strings.NewReader(string(data)))
	if err != nil {
		respondError(c, http.StatusBadRequest, "invalid image format")
		return
	}

	// Resize image to max 400x400 pixels while maintaining aspect ratio
	const maxSize = 400
	bounds := img.Bounds()
	width := uint(bounds.Dx())
	height := uint(bounds.Dy())

	var resized image.Image
	if width > maxSize || height > maxSize {
		if width > height {
			resized = resize.Resize(maxSize, 0, img, resize.Lanczos3)
		} else {
			resized = resize.Resize(0, maxSize, img, resize.Lanczos3)
		}
	} else {
		resized = img
	}

	// Encode resized image back to bytes
	var buf bytes.Buffer
	switch format {
	case "jpeg", "jpg":
		err = jpeg.Encode(&buf, resized, &jpeg.Options{Quality: 85})
	case "png":
		err = png.Encode(&buf, resized)
	default:
		// For other formats, encode as JPEG
		err = jpeg.Encode(&buf, resized, &jpeg.Options{Quality: 85})
		contentType = "image/jpeg"
	}
	if err != nil {
		respondError(c, http.StatusInternalServerError, "failed to encode image")
		return
	}

	resizedData := buf.Bytes()

	// Store in bucket instead of data URL
	key := path.Join("project-thumbnails", slug+".jpg")
	reader := bytes.NewReader(resizedData)
	if err := h.Store.Put(c.Request.Context(), key, reader, int64(len(resizedData)), contentType); err != nil {
		slog.Error("failed to store project thumbnail",
			"error", err,
			"project_slug", slug,
			"key", key,
		)
		respondError(c, http.StatusInternalServerError, "failed to store thumbnail")
		return
	}

	thumbnailURL := h.apiURL("projects/" + slug + "/thumbnail")

	// Update project thumbnail URL - use Update to only modify this field
	if err := h.DB.Model(&models.Project{}).Where("slug = ? AND team_id = ?", slug, project.TeamID).Update("thumbnail_url", thumbnailURL).Error; err != nil {
		slog.Error("failed to update project thumbnail",
			"error", err,
			"project_slug", slug,
			"team_id", project.TeamID,
		)
		respondError(c, http.StatusInternalServerError, "failed to update project")
		return
	}

	// Log thumbnail update
	currentUserID := c.GetString("user.subject")
	slog.Info("project thumbnail set",
		"event", "project.thumbnail.set",
		"user_id", currentUserID,
		"team_id", project.TeamID,
		"project_slug", project.Slug,
	)

	c.JSON(http.StatusOK, UploadProjectThumbnailResponse{ThumbnailURL: thumbnailURL})
}

// GetProjectThumbnail godoc
//
//	@Summary	Get project thumbnail image
//	@Tags		projects
//	@Produce	octet-stream
//	@Param		slug	path		string	true	"Project slug"
//	@Success	200		{string}	binary	"Image bytes"
//	@Failure	404		{object}	ErrorEnvelope
//	@Failure	500		{object}	ErrorEnvelope
//	@Router		/projects/{slug}/thumbnail [get]
func (h *Handler) GetProjectThumbnail(c *gin.Context) {
	slug := c.Param("slug")

	// Ensure project belongs to team
	var p models.Project
	if err := h.DB.First(&p, "slug = ? AND team_id = ?", slug, c.GetString("team.id")).Error; err != nil {
		respondError(c, http.StatusNotFound, "project not found")
		return
	}

	if p.ThumbnailURL == nil {
		respondError(c, http.StatusNotFound, "no thumbnail")
		return
	}

	// Retrieve from storage bucket
	key := path.Join("project-thumbnails", slug+".jpg")
	rc, _, contentType, err := h.Store.Get(c.Request.Context(), key)
	if err != nil {
		respondError(c, http.StatusNotFound, "thumbnail not found")
		return
	}
	defer rc.Close()

	data, err := io.ReadAll(rc)
	if err != nil {
		respondError(c, http.StatusInternalServerError, "failed to read thumbnail")
		return
	}

	c.Data(http.StatusOK, contentType, data)
}

// TransferOwnershipRequest represents the payload for transferring project ownership
type TransferOwnershipRequest struct {
	NewOwnerUserID string `json:"newOwnerUserId" binding:"required"`
}

// TransferOwnership godoc
//
//	@Summary	Transfer project ownership
//	@Tags		projects
//	@Accept		json
//	@Produce	json
//	@Param		slug	path		string						true	"Project slug"
//	@Param		request	body		TransferOwnershipRequest	true	"Transfer ownership payload"
//	@Success	200		{object}	map[string]string
//	@Failure	400		{object}	ErrorEnvelope
//	@Failure	403		{object}	ErrorEnvelope
//	@Failure	404		{object}	ErrorEnvelope
//	@Failure	500		{object}	ErrorEnvelope
//	@Router		/projects/{slug}/transfer-ownership [post]
func (h *Handler) TransferOwnership(c *gin.Context) {
	slug := c.Param("slug")
	teamID := c.GetString("team.id")
	currentUserID := c.GetString("user.subject")

	// Parse request
	var req TransferOwnershipRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		respondError(c, http.StatusBadRequest, "invalid request")
		return
	}

	// Ensure project exists and belongs to team
	var project models.Project
	if err := h.DB.First(&project, "slug = ? AND team_id = ?", slug, teamID).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			respondError(c, http.StatusNotFound, "project not found")
		} else {
			respondError(c, http.StatusInternalServerError, "db error")
		}
		return
	}

	// Check if current user is the owner
	var currentUserMember models.ProjectMember
	if err := h.DB.Where("team_id = ? AND project_slug = ? AND user_id = ? AND role = ?", teamID, slug, currentUserID, "owner").First(&currentUserMember).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			respondError(c, http.StatusForbidden, "only project owner can transfer ownership")
		} else {
			respondError(c, http.StatusInternalServerError, "db error")
		}
		return
	}

	// Check if new owner is a member of the project
	var newOwnerMember models.ProjectMember
	if err := h.DB.Where("team_id = ? AND project_slug = ? AND user_id = ?", teamID, slug, req.NewOwnerUserID).First(&newOwnerMember).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			respondError(c, http.StatusBadRequest, "new owner must be a project member")
		} else {
			respondError(c, http.StatusInternalServerError, "db error")
		}
		return
	}

	// Start transaction
	err := h.DB.Transaction(func(tx *gorm.DB) error {
		// Demote current owner to member
		if err := tx.Model(&currentUserMember).Update("role", "member").Error; err != nil {
			return err
		}

		// Promote new owner
		if err := tx.Model(&newOwnerMember).Update("role", "owner").Error; err != nil {
			return err
		}

		return nil
	})

	if err != nil {
		respondError(c, http.StatusInternalServerError, "failed to transfer ownership")
		return
	}

	// Log ownership transfer
	slog.Info("project ownership transferred",
		"event", "project.ownership.transferred",
		"previous_owner_id", currentUserID,
		"new_owner_id", req.NewOwnerUserID,
		"team_id", teamID,
		"project_slug", slug,
	)

	c.JSON(http.StatusOK, gin.H{
		"message": "ownership transferred successfully",
	})
}
