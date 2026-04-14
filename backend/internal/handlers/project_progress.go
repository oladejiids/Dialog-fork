package handlers

import (
	"encoding/json"
	"errors"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/gin-gonic/gin"
	"gorm.io/gorm"
)

var allowedVerticalStates = map[string]bool{
	"On Track": true,
	"At Risk":  true,
	"Blocked":  true,
	"Done":     true,
}

type milestoneTaskPayload struct {
	TaskID     uint   `json:"taskId"`
	TaskNumber int64  `json:"taskNumber"`
	Title      string `json:"title"`
	State      string `json:"state"`
}

type milestonePayload struct {
	ID                uint                   `json:"id"`
	Name              string                 `json:"name"`
	Description       string                 `json:"description"`
	OrderIndex        int                    `json:"orderIndex"`
	RequiredTasks     []milestoneTaskPayload `json:"requiredTasks"`
	TotalRequired     int                    `json:"totalRequired"`
	CompletedRequired int                    `json:"completedRequired"`
	IsCompleted       bool                   `json:"isCompleted"`
	ProgressPercent   float64                `json:"progressPercent"`
}

type workstreamPayload struct {
	ID         uint   `json:"id"`
	Name       string `json:"name"`
	OrderIndex int    `json:"orderIndex"`
}

func (h *Handler) ListProjectMilestones(c *gin.Context) {
	slug := strings.TrimSpace(c.Param("slug"))
	project, ok := h.ensureProjectPermission(c, slug, false)
	if !ok {
		return
	}

	payloads, _, _, err := h.buildMilestonePayloads(project.TeamID, slug)
	if err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}

	c.JSON(http.StatusOK, gin.H{"items": payloads})
}

func (h *Handler) ListProjectWorkstreams(c *gin.Context) {
	slug := strings.TrimSpace(c.Param("slug"))
	project, ok := h.ensureProjectPermission(c, slug, false)
	if !ok {
		return
	}

	var items []models.ProjectWorkstream
	if err := h.DB.Where("team_id = ? AND project_slug = ?", project.TeamID, slug).Order("order_index ASC, id ASC").Find(&items).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}

	out := make([]workstreamPayload, 0, len(items))
	for _, item := range items {
		out = append(out, workstreamPayload{
			ID:         item.ID,
			Name:       item.Name,
			OrderIndex: item.OrderIndex,
		})
	}
	c.JSON(http.StatusOK, gin.H{"items": out})
}

func (h *Handler) UpsertProjectWorkstreams(c *gin.Context) {
	slug := strings.TrimSpace(c.Param("slug"))
	project, ok := h.ensureProjectPermission(c, slug, true)
	if !ok {
		return
	}

	var body struct {
		Items []struct {
			Name       string `json:"name"`
			OrderIndex int    `json:"orderIndex"`
		} `json:"items"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		respondError(c, http.StatusBadRequest, "invalid request")
		return
	}

	nextRows := make([]models.ProjectWorkstream, 0, len(body.Items))
	seen := make(map[string]bool)
	for idx, item := range body.Items {
		name := strings.TrimSpace(item.Name)
		if name == "" {
			continue
		}
		key := strings.ToLower(name)
		if seen[key] {
			continue
		}
		seen[key] = true
		order := item.OrderIndex
		if order == 0 {
			order = idx + 1
		}
		nextRows = append(nextRows, models.ProjectWorkstream{
			TeamID:      project.TeamID,
			ProjectSlug: slug,
			Name:        name,
			OrderIndex:  order,
		})
	}

	if err := h.DB.Transaction(func(tx *gorm.DB) error {
		if err := tx.Where("team_id = ? AND project_slug = ?", project.TeamID, slug).Delete(&models.ProjectWorkstream{}).Error; err != nil {
			return err
		}
		if len(nextRows) == 0 {
			return nil
		}
		return tx.Create(&nextRows).Error
	}); err != nil {
		respondError(c, http.StatusInternalServerError, "could not save workstreams")
		return
	}

	if err := h.recalculateProjectVerticalStates(project.TeamID, slug); err != nil {
		respondError(c, http.StatusInternalServerError, "could not recalculate workstream states")
		return
	}

	var items []models.ProjectWorkstream
	if err := h.DB.Where("team_id = ? AND project_slug = ?", project.TeamID, slug).Order("order_index ASC, id ASC").Find(&items).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}
	out := make([]workstreamPayload, 0, len(items))
	for _, item := range items {
		out = append(out, workstreamPayload{
			ID:         item.ID,
			Name:       item.Name,
			OrderIndex: item.OrderIndex,
		})
	}
	c.JSON(http.StatusOK, gin.H{"items": out})
}

func (h *Handler) UpsertProjectMilestones(c *gin.Context) {
	slug := strings.TrimSpace(c.Param("slug"))
	project, ok := h.ensureProjectPermission(c, slug, true)
	if !ok {
		return
	}

	var body struct {
		Items []struct {
			Name                string  `json:"name"`
			Description         string  `json:"description"`
			OrderIndex          int     `json:"orderIndex"`
			RequiredTaskNumbers []int64 `json:"requiredTaskNumbers"`
		} `json:"items"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		respondError(c, http.StatusBadRequest, "invalid request")
		return
	}

	// Gather all required numbers and validate they exist in the project.
	requiredNumbers := make(map[int64]bool)
	for _, item := range body.Items {
		for _, n := range item.RequiredTaskNumbers {
			if n > 0 {
				requiredNumbers[n] = true
			}
		}
	}

	taskByNumber := make(map[int64]models.Task)
	if len(requiredNumbers) > 0 {
		numbers := make([]int64, 0, len(requiredNumbers))
		for n := range requiredNumbers {
			numbers = append(numbers, n)
		}
		var tasks []models.Task
		if err := h.DB.Where("team_id = ? AND project_slug = ? AND number IN ?", project.TeamID, slug, numbers).Find(&tasks).Error; err != nil {
			respondError(c, http.StatusInternalServerError, "db error")
			return
		}
		for _, t := range tasks {
			taskByNumber[t.Number] = t
		}
		missing := make([]string, 0)
		for _, n := range numbers {
			if _, ok := taskByNumber[n]; !ok {
				missing = append(missing, "#"+strconv.FormatInt(n, 10))
			}
		}
		if len(missing) > 0 {
			respondError(c, http.StatusBadRequest, "unknown required task numbers: "+strings.Join(missing, ", "))
			return
		}
	}

	err := h.DB.Transaction(func(tx *gorm.DB) error {
		if err := tx.Where("team_id = ? AND project_slug = ?", project.TeamID, slug).Delete(&models.ProjectMilestoneTask{}).Error; err != nil {
			return err
		}
		if err := tx.Where("team_id = ? AND project_slug = ?", project.TeamID, slug).Delete(&models.ProjectMilestone{}).Error; err != nil {
			return err
		}

		for idx, item := range body.Items {
			name := strings.TrimSpace(item.Name)
			if name == "" {
				continue
			}
			description := strings.TrimSpace(item.Description)
			orderIndex := item.OrderIndex
			if orderIndex == 0 {
				orderIndex = idx + 1
			}
			milestone := models.ProjectMilestone{
				TeamID:      project.TeamID,
				ProjectSlug: slug,
				Name:        name,
				Description: description,
				OrderIndex:  orderIndex,
			}
			if err := tx.Create(&milestone).Error; err != nil {
				return err
			}

			seenTask := make(map[uint]bool)
			for _, number := range item.RequiredTaskNumbers {
				task, ok := taskByNumber[number]
				if !ok {
					continue
				}
				if seenTask[task.ID] {
					continue
				}
				seenTask[task.ID] = true
				row := models.ProjectMilestoneTask{
					TeamID:      project.TeamID,
					ProjectSlug: slug,
					MilestoneID: milestone.ID,
					TaskID:      task.ID,
					TaskNumber:  task.Number,
				}
				if err := tx.Create(&row).Error; err != nil {
					return err
				}
			}
		}
		return nil
	})
	if err != nil {
		respondError(c, http.StatusInternalServerError, "could not save milestones")
		return
	}

	payloads, _, _, err := h.buildMilestonePayloads(project.TeamID, slug)
	if err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}
	c.JSON(http.StatusOK, gin.H{"items": payloads})
}

func (h *Handler) GetProjectProgressSnapshots(c *gin.Context) {
	teamID := c.GetString("team.id")
	if teamID == "" {
		respondError(c, http.StatusUnauthorized, "missing team")
		return
	}

	var body struct {
		ProjectSlugs []string `json:"projectSlugs"`
	}
	_ = c.ShouldBindJSON(&body)

	accessible, unrestricted, err := h.getUserAccessibleProjectSlugs(c)
	if err != nil {
		respondError(c, http.StatusInternalServerError, "permission check failed")
		return
	}

	allowed := make(map[string]bool)
	for _, s := range accessible {
		allowed[s] = true
	}

	projectSlugs := make([]string, 0)
	if len(body.ProjectSlugs) > 0 {
		for _, slug := range body.ProjectSlugs {
			trimmed := strings.TrimSpace(slug)
			if trimmed == "" {
				continue
			}
			if unrestricted || allowed[trimmed] {
				projectSlugs = append(projectSlugs, trimmed)
			}
		}
	} else if unrestricted {
		if err := h.DB.Model(&models.Project{}).Where("team_id = ?", teamID).Order("created_at DESC").Pluck("slug", &projectSlugs).Error; err != nil {
			respondError(c, http.StatusInternalServerError, "db error")
			return
		}
	} else {
		projectSlugs = append(projectSlugs, accessible...)
	}

	// Deduplicate while preserving order.
	seen := make(map[string]bool)
	ordered := make([]string, 0, len(projectSlugs))
	for _, slug := range projectSlugs {
		if slug == "" || seen[slug] {
			continue
		}
		seen[slug] = true
		ordered = append(ordered, slug)
	}

	items := make([]gin.H, 0, len(ordered))
	for _, slug := range ordered {
		snapshot, err := h.buildProjectProgressSnapshot(teamID, slug)
		if err != nil {
			respondError(c, http.StatusInternalServerError, "failed to build progress snapshots")
			return
		}
		items = append(items, snapshot)
	}

	c.JSON(http.StatusOK, gin.H{"items": items})
}

func (h *Handler) ConfirmProjectVerticalState(c *gin.Context) {
	slug := strings.TrimSpace(c.Param("slug"))
	project, ok := h.ensureProjectPermission(c, slug, false)
	if !ok {
		return
	}

	var body struct {
		Vertical          string  `json:"vertical"`
		State             *string `json:"state"`
		NextAction        *string `json:"nextAction"`
		BlockerNote       *string `json:"blockerNote"`
		OwnerUserID       *string `json:"ownerUserId"`
		ClearConfirmation bool    `json:"clearConfirmation"`
	}
	if err := c.ShouldBindJSON(&body); err != nil || strings.TrimSpace(body.Vertical) == "" {
		respondError(c, http.StatusBadRequest, "invalid request")
		return
	}

	vertical := strings.TrimSpace(body.Vertical)
	userID := currentUserID(c)
	now := time.Now().UTC()

	var out models.ProjectVerticalState
	err := h.DB.Transaction(func(tx *gorm.DB) error {
		var state models.ProjectVerticalState
		err := tx.Where("team_id = ? AND project_slug = ? AND vertical = ?", project.TeamID, slug, vertical).First(&state).Error
		if err != nil {
			if !errors.Is(err, gorm.ErrRecordNotFound) {
				return err
			}
			derived := "On Track"
			state = models.ProjectVerticalState{
				TeamID:       project.TeamID,
				ProjectSlug:  slug,
				Vertical:     vertical,
				DerivedState: derived,
			}
			if err := tx.Create(&state).Error; err != nil {
				return err
			}
		}

		oldEffective := effectiveVerticalState(&state)
		updates := make(map[string]any)
		if body.ClearConfirmation {
			updates["confirmed_state"] = nil
			updates["confirmed_next_action"] = nil
			updates["confirmed_owner_user"] = nil
			updates["confirmed_blocker"] = nil
		} else {
			if body.State != nil {
				trimmed := strings.TrimSpace(*body.State)
				if trimmed == "" {
					updates["confirmed_state"] = nil
				} else {
					normalized := normalizeVerticalState(trimmed)
					if !allowedVerticalStates[normalized] {
						return errors.New("invalid vertical state")
					}
					updates["confirmed_state"] = normalized
				}
			}
			if body.NextAction != nil {
				trimmed := strings.TrimSpace(*body.NextAction)
				if trimmed == "" {
					updates["confirmed_next_action"] = nil
				} else {
					updates["confirmed_next_action"] = trimmed
				}
			}
			if body.OwnerUserID != nil {
				trimmed := strings.TrimSpace(*body.OwnerUserID)
				if trimmed == "" {
					updates["confirmed_owner_user"] = nil
				} else {
					updates["confirmed_owner_user"] = trimmed
				}
			}
			if body.BlockerNote != nil {
				trimmed := strings.TrimSpace(*body.BlockerNote)
				if trimmed == "" {
					updates["confirmed_blocker"] = nil
				} else {
					updates["confirmed_blocker"] = trimmed
				}
			}
		}

		updates["last_confirmed_by"] = userID
		updates["last_confirmed_at"] = now

		if err := tx.Model(&state).Updates(updates).Error; err != nil {
			return err
		}
		if err := tx.Where("id = ?", state.ID).First(&state).Error; err != nil {
			return err
		}

		newEffective := effectiveVerticalState(&state)
		if oldEffective != newEffective || body.NextAction != nil || body.BlockerNote != nil || body.OwnerUserID != nil || body.ClearConfirmation {
			log := models.ProjectVerticalStateLog{
				TeamID:      project.TeamID,
				ProjectSlug: slug,
				Vertical:    vertical,
				Source:      "manual",
				NewState:    newEffective,
				ActorUserID: &userID,
			}
			if oldEffective != "" {
				old := oldEffective
				log.OldState = &old
			}
			if body.NextAction != nil {
				trimmed := strings.TrimSpace(*body.NextAction)
				if trimmed != "" {
					log.Note = &trimmed
				}
			} else if body.BlockerNote != nil {
				trimmed := strings.TrimSpace(*body.BlockerNote)
				if trimmed != "" {
					log.Note = &trimmed
				}
			}
			if state.DerivedNextTaskNumber != nil {
				log.NextTaskNumber = state.DerivedNextTaskNumber
			}
			if err := tx.Create(&log).Error; err != nil {
				return err
			}
		}

		out = state
		return nil
	})

	if err != nil {
		if strings.Contains(strings.ToLower(err.Error()), "invalid vertical state") {
			respondError(c, http.StatusBadRequest, "state must be one of: On Track, At Risk, Blocked, Done")
			return
		}
		respondError(c, http.StatusInternalServerError, "could not confirm vertical state")
		return
	}

	c.JSON(http.StatusOK, h.verticalStateToPayload(out))
}

func (h *Handler) ListProjectVerticalStateHistory(c *gin.Context) {
	slug := strings.TrimSpace(c.Param("slug"))
	project, ok := h.ensureProjectPermission(c, slug, false)
	if !ok {
		return
	}

	limit := parseLimit(c, 50, 200)
	offset := parseOffset(c)
	verticalFilter := strings.TrimSpace(c.Query("vertical"))

	tx := h.DB.Model(&models.ProjectVerticalStateLog{}).Where("team_id = ? AND project_slug = ?", project.TeamID, slug)
	if verticalFilter != "" {
		tx = tx.Where("vertical = ?", verticalFilter)
	}

	var total int64
	if err := tx.Count(&total).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}

	var items []models.ProjectVerticalStateLog
	if err := tx.Order("created_at DESC").Limit(limit).Offset(offset).Find(&items).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"items":  items,
		"total":  total,
		"limit":  limit,
		"offset": offset,
	})
}

func (h *Handler) buildProjectProgressSnapshot(teamID, projectSlug string) (gin.H, error) {
	milestones, completedRequired, totalRequired, err := h.buildMilestonePayloads(teamID, projectSlug)
	if err != nil {
		return nil, err
	}

	workstreams, err := h.listProjectWorkstreams(teamID, projectSlug)
	if err != nil {
		return nil, err
	}

	progressMode := "milestone"
	overallProgress := 0.0
	if totalRequired > 0 {
		overallProgress = (float64(completedRequired) / float64(totalRequired)) * 100
	} else {
		progressMode = "average"
		var avg struct {
			Progress float64
		}
		if err := h.DB.Model(&models.Task{}).
			Select("COALESCE(AVG(progress), 0) as progress").
			Where("team_id = ? AND project_slug = ?", teamID, projectSlug).
			Scan(&avg).Error; err != nil {
			return nil, err
		}
		overallProgress = avg.Progress
	}

	if err := h.recalculateProjectVerticalStates(teamID, projectSlug); err != nil {
		return nil, err
	}

	var states []models.ProjectVerticalState
	if err := h.DB.Where("team_id = ? AND project_slug = ?", teamID, projectSlug).Order("vertical ASC").Find(&states).Error; err != nil {
		return nil, err
	}

	verticalCards := make([]gin.H, 0, len(states))
	for _, s := range states {
		verticalCards = append(verticalCards, h.verticalStateToPayload(s))
	}

	return gin.H{
		"projectSlug":            projectSlug,
		"progressMode":           progressMode,
		"overallProgressPercent": overallProgress,
		"completedRequired":      completedRequired,
		"totalRequired":          totalRequired,
		"milestones":             milestones,
		"workstreams":            workstreams,
		"verticalStates":         verticalCards,
	}, nil
}

func (h *Handler) listProjectWorkstreams(teamID, projectSlug string) ([]workstreamPayload, error) {
	var rows []models.ProjectWorkstream
	if err := h.DB.Where("team_id = ? AND project_slug = ?", teamID, projectSlug).Order("order_index ASC, id ASC").Find(&rows).Error; err != nil {
		return nil, err
	}
	items := make([]workstreamPayload, 0, len(rows))
	for _, row := range rows {
		items = append(items, workstreamPayload{
			ID:         row.ID,
			Name:       row.Name,
			OrderIndex: row.OrderIndex,
		})
	}
	return items, nil
}

func (h *Handler) projectWorkstreamNameSet(teamID, projectSlug string) (map[string]string, error) {
	workstreams, err := h.listProjectWorkstreams(teamID, projectSlug)
	if err != nil {
		return nil, err
	}
	out := make(map[string]string, len(workstreams))
	for _, item := range workstreams {
		trimmed := strings.TrimSpace(item.Name)
		if trimmed == "" {
			continue
		}
		out[strings.ToLower(trimmed)] = trimmed
	}
	return out, nil
}

func (h *Handler) validateProjectWorkstream(teamID, projectSlug string, value *string) (*string, error) {
	if value == nil {
		return nil, nil
	}
	trimmed := strings.TrimSpace(*value)
	if trimmed == "" {
		return nil, nil
	}

	allowed, err := h.projectWorkstreamNameSet(teamID, projectSlug)
	if err != nil {
		return nil, err
	}
	if len(allowed) == 0 {
		return nil, errors.New("unknown workstream")
	}
	if canonical, ok := allowed[strings.ToLower(trimmed)]; ok {
		return &canonical, nil
	}
	return nil, errors.New("unknown workstream")
}

func (h *Handler) buildMilestonePayloads(teamID, projectSlug string) ([]milestonePayload, int, int, error) {
	var milestones []models.ProjectMilestone
	if err := h.DB.Preload("RequiredTasks", func(tx *gorm.DB) *gorm.DB {
		return tx.Order("id ASC")
	}).Where("team_id = ? AND project_slug = ?", teamID, projectSlug).Order("order_index ASC, id ASC").Find(&milestones).Error; err != nil {
		return nil, 0, 0, err
	}

	if len(milestones) == 0 {
		return []milestonePayload{}, 0, 0, nil
	}

	taskIDs := make([]uint, 0)
	seenTaskIDs := make(map[uint]bool)
	for _, milestone := range milestones {
		for _, r := range milestone.RequiredTasks {
			if !seenTaskIDs[r.TaskID] {
				taskIDs = append(taskIDs, r.TaskID)
				seenTaskIDs[r.TaskID] = true
			}
		}
	}

	taskMap := make(map[uint]models.Task)
	if len(taskIDs) > 0 {
		var tasks []models.Task
		if err := h.DB.Where("id IN ?", taskIDs).Find(&tasks).Error; err != nil {
			return nil, 0, 0, err
		}
		for _, task := range tasks {
			taskMap[task.ID] = task
		}
	}

	totalRequired := 0
	completedRequired := 0
	payloads := make([]milestonePayload, 0, len(milestones))
	for _, milestone := range milestones {
		requiredPayloads := make([]milestoneTaskPayload, 0, len(milestone.RequiredTasks))
		milestoneCompleted := 0
		milestoneTotal := len(milestone.RequiredTasks)
		for _, r := range milestone.RequiredTasks {
			task := taskMap[r.TaskID]
			requiredPayloads = append(requiredPayloads, milestoneTaskPayload{
				TaskID:     r.TaskID,
				TaskNumber: r.TaskNumber,
				Title:      task.Title,
				State:      task.State,
			})
			if strings.EqualFold(task.State, "Done") {
				milestoneCompleted++
			}
		}
		totalRequired += milestoneTotal
		completedRequired += milestoneCompleted
		progress := 0.0
		if milestoneTotal > 0 {
			progress = (float64(milestoneCompleted) / float64(milestoneTotal)) * 100
		}
		payloads = append(payloads, milestonePayload{
			ID:                milestone.ID,
			Name:              milestone.Name,
			Description:       milestone.Description,
			OrderIndex:        milestone.OrderIndex,
			RequiredTasks:     requiredPayloads,
			TotalRequired:     milestoneTotal,
			CompletedRequired: milestoneCompleted,
			IsCompleted:       milestoneTotal > 0 && milestoneCompleted == milestoneTotal,
			ProgressPercent:   progress,
		})
	}
	return payloads, completedRequired, totalRequired, nil
}

func (h *Handler) recalculateProjectVerticalStates(teamID, projectSlug string) error {
	var tasks []models.Task
	if err := h.DB.Preload("Assignees").Where("team_id = ? AND project_slug = ?", teamID, projectSlug).Find(&tasks).Error; err != nil {
		return err
	}

	byVertical := make(map[string][]models.Task)
	for _, task := range tasks {
		if task.Subproject == nil {
			continue
		}
		vertical := strings.TrimSpace(*task.Subproject)
		if vertical == "" {
			continue
		}
		byVertical[vertical] = append(byVertical[vertical], task)
	}

	workstreams, err := h.listProjectWorkstreams(teamID, projectSlug)
	if err != nil {
		return err
	}
	for _, ws := range workstreams {
		name := strings.TrimSpace(ws.Name)
		if name == "" {
			continue
		}
		if _, exists := byVertical[name]; !exists {
			byVertical[name] = []models.Task{}
		}
	}

	var existing []models.ProjectVerticalState
	if err := h.DB.Where("team_id = ? AND project_slug = ?", teamID, projectSlug).Find(&existing).Error; err != nil {
		return err
	}
	existingMap := make(map[string]models.ProjectVerticalState, len(existing))
	for _, row := range existing {
		existingMap[row.Vertical] = row
	}

	now := time.Now().UTC()
	seenVerticals := make(map[string]bool)

	return h.DB.Transaction(func(tx *gorm.DB) error {
		for vertical, group := range byVertical {
			seenVerticals[vertical] = true
			derivedState, nextNum, nextTitle, ownerID, blocker := deriveVerticalState(group)

			existingRow, hasExisting := existingMap[vertical]
			if !hasExisting {
				row := models.ProjectVerticalState{
					TeamID:                teamID,
					ProjectSlug:           projectSlug,
					Vertical:              vertical,
					DerivedState:          derivedState,
					DerivedNextTaskNumber: nextNum,
					DerivedNextTaskTitle:  nextTitle,
					DerivedOwnerUserID:    ownerID,
					DerivedBlockerNote:    blocker,
					LastDerivedAt:         &now,
				}
				if err := tx.Create(&row).Error; err != nil {
					return err
				}
				log := models.ProjectVerticalStateLog{
					TeamID:      teamID,
					ProjectSlug: projectSlug,
					Vertical:    vertical,
					Source:      "auto",
					NewState:    derivedState,
					Note:        blocker,
				}
				log.NextTaskNumber = nextNum
				if err := tx.Create(&log).Error; err != nil {
					return err
				}
				continue
			}

			oldDerived := existingRow.DerivedState
			updates := map[string]any{
				"derived_state":            derivedState,
				"derived_next_task_number": nextNum,
				"derived_next_task_title":  nextTitle,
				"derived_owner_user_id":    ownerID,
				"derived_blocker_note":     blocker,
				"last_derived_at":          now,
			}
			if err := tx.Model(&models.ProjectVerticalState{}).Where("id = ?", existingRow.ID).Updates(updates).Error; err != nil {
				return err
			}

			if oldDerived != derivedState {
				oldCopy := oldDerived
				log := models.ProjectVerticalStateLog{
					TeamID:      teamID,
					ProjectSlug: projectSlug,
					Vertical:    vertical,
					Source:      "auto",
					OldState:    &oldCopy,
					NewState:    derivedState,
					Note:        blocker,
				}
				log.NextTaskNumber = nextNum
				if err := tx.Create(&log).Error; err != nil {
					return err
				}
			}
		}

		for _, row := range existing {
			if !seenVerticals[row.Vertical] {
				if err := tx.Delete(&models.ProjectVerticalState{}, row.ID).Error; err != nil {
					return err
				}
			}
		}

		return nil
	})
}

func deriveVerticalState(tasks []models.Task) (state string, nextTaskNumber *int64, nextTaskTitle *string, ownerUserID *string, blockerNote *string) {
	if len(tasks) == 0 {
		state = "On Track"
		return state, nil, nil, nil, nil
	}

	type candidate struct {
		task     models.Task
		priority int
		dueSort  time.Time
	}

	now := time.Now().UTC()
	today := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, time.UTC)
	hasIncomplete := false
	hasBlocked := false
	hasOverdue := false
	blockedTasks := make([]models.Task, 0)
	candidates := make([]candidate, 0)

	for _, task := range tasks {
		if strings.EqualFold(task.State, "Done") {
			continue
		}
		hasIncomplete = true
		if strings.EqualFold(task.State, "Blocked") {
			hasBlocked = true
			blockedTasks = append(blockedTasks, task)
		} else {
			due := time.Date(9999, 1, 1, 0, 0, 0, 0, time.UTC)
			if task.DueDate != nil {
				due = *task.DueDate
			}
			candidates = append(candidates, candidate{
				task:     task,
				priority: parseTaskPriority(task.Tags),
				dueSort:  due,
			})
		}

		if task.DueDate != nil && task.DueDate.Before(today) {
			hasOverdue = true
		}
	}

	switch {
	case !hasIncomplete:
		state = "Done"
	case hasBlocked:
		state = "Blocked"
	case hasOverdue:
		state = "At Risk"
	default:
		state = "On Track"
	}

	if hasBlocked {
		sort.Slice(blockedTasks, func(i, j int) bool {
			return blockedTasks[i].Number < blockedTasks[j].Number
		})
		if len(blockedTasks) > 0 {
			note := "#" + strconv.FormatInt(blockedTasks[0].Number, 10) + " " + blockedTasks[0].Title
			blockerNote = &note
		}
	}

	sort.Slice(candidates, func(i, j int) bool {
		if candidates[i].priority != candidates[j].priority {
			return candidates[i].priority > candidates[j].priority
		}
		if !candidates[i].dueSort.Equal(candidates[j].dueSort) {
			return candidates[i].dueSort.Before(candidates[j].dueSort)
		}
		if !candidates[i].task.UpdatedAt.Equal(candidates[j].task.UpdatedAt) {
			return candidates[i].task.UpdatedAt.Before(candidates[j].task.UpdatedAt)
		}
		return candidates[i].task.Number < candidates[j].task.Number
	})

	if len(candidates) > 0 {
		num := candidates[0].task.Number
		title := candidates[0].task.Title
		nextTaskNumber = &num
		nextTaskTitle = &title
		if len(candidates[0].task.Assignees) > 0 {
			user := candidates[0].task.Assignees[0].UserID
			ownerUserID = &user
		}
	}

	return state, nextTaskNumber, nextTaskTitle, ownerUserID, blockerNote
}

func parseTaskPriority(rawTags []byte) int {
	if len(rawTags) == 0 {
		return 0
	}
	var tags []string
	if err := json.Unmarshal(rawTags, &tags); err != nil {
		return 0
	}
	for _, t := range tags {
		low := strings.ToLower(strings.TrimSpace(t))
		if strings.HasPrefix(low, "priority:") {
			switch strings.TrimSpace(strings.TrimPrefix(low, "priority:")) {
			case "high":
				return 3
			case "medium":
				return 2
			case "low":
				return 1
			default:
				return 0
			}
		}
	}
	return 0
}

func normalizeVerticalState(value string) string {
	switch strings.ToLower(strings.TrimSpace(value)) {
	case "on track", "on-track", "ontrack":
		return "On Track"
	case "at risk", "at-risk", "atrisk":
		return "At Risk"
	case "blocked":
		return "Blocked"
	case "done":
		return "Done"
	default:
		return strings.TrimSpace(value)
	}
}

func effectiveVerticalState(state *models.ProjectVerticalState) string {
	if state == nil {
		return ""
	}
	if state.ConfirmedState != nil && strings.TrimSpace(*state.ConfirmedState) != "" {
		return *state.ConfirmedState
	}
	return state.DerivedState
}

func (h *Handler) verticalStateToPayload(state models.ProjectVerticalState) gin.H {
	effectiveState := effectiveVerticalState(&state)
	nextAction := ""
	if state.ConfirmedNextAction != nil && strings.TrimSpace(*state.ConfirmedNextAction) != "" {
		nextAction = *state.ConfirmedNextAction
	} else if state.DerivedNextTaskNumber != nil && state.DerivedNextTaskTitle != nil {
		nextAction = "#" + strconv.FormatInt(*state.DerivedNextTaskNumber, 10) + " " + *state.DerivedNextTaskTitle
	}

	owner := ""
	if state.ConfirmedOwnerUser != nil && strings.TrimSpace(*state.ConfirmedOwnerUser) != "" {
		owner = *state.ConfirmedOwnerUser
	} else if state.DerivedOwnerUserID != nil {
		owner = *state.DerivedOwnerUserID
	}

	blocker := ""
	if state.ConfirmedBlocker != nil && strings.TrimSpace(*state.ConfirmedBlocker) != "" {
		blocker = *state.ConfirmedBlocker
	} else if state.DerivedBlockerNote != nil {
		blocker = *state.DerivedBlockerNote
	}

	return gin.H{
		"id":                 state.ID,
		"vertical":           state.Vertical,
		"effectiveState":     effectiveState,
		"derivedState":       state.DerivedState,
		"confirmedState":     state.ConfirmedState,
		"nextAction":         nextAction,
		"ownerUserId":        owner,
		"blockerNote":        blocker,
		"lastConfirmedAt":    state.LastConfirmedAt,
		"lastConfirmedBy":    state.LastConfirmedBy,
		"lastDerivedAt":      state.LastDerivedAt,
		"derivedTaskNumber":  state.DerivedNextTaskNumber,
		"derivedTaskTitle":   state.DerivedNextTaskTitle,
		"derivedOwnerUserId": state.DerivedOwnerUserID,
	}
}
