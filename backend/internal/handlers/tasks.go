package handlers

import (
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"strconv"
	"strings"
	"time"

	"sort"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

type TaskPayload struct {
	ID              uint                  `json:"id"`
	TeamID          string                `json:"teamId"`
	ProjectSlug     string                `json:"projectSlug"`
	Subproject      *string               `json:"subproject,omitempty"`
	Number          int64                 `json:"number"`
	Title           string                `json:"title"`
	Description     string                `json:"description,omitempty"`
	State           string                `json:"state"`
	Progress        int                   `json:"progress"`
	Tags            []string              `json:"tags"`
	DueDate         *time.Time            `json:"dueDate,omitempty"`
	ParentTaskID    *uint                 `json:"parentTaskId,omitempty"`
	ParentNumber    *int64                `json:"parentNumber,omitempty"`
	Assignees       []models.TaskAssignee `json:"assignees"`
	CreatedBy       string                `json:"createdBy"`
	CreatedByName   string                `json:"createdByName"`
	Permalink       string                `json:"permalink"`
	Source          *TaskSourcePayload    `json:"source,omitempty"`
	CreatedAt       time.Time             `json:"createdAt"`
	UpdatedAt       time.Time             `json:"updatedAt"`
	Dependencies    []int64               `json:"dependencies,omitempty"`
	DependencyTasks []TaskPayload         `json:"dependencyTasks,omitempty"`
	Children        []TaskPayload         `json:"children,omitempty"`
}

type TaskSourcePayload struct {
	Type             string     `json:"type"`
	MeetingCode      string     `json:"meetingCode,omitempty"`
	MeetingTitle     string     `json:"meetingTitle,omitempty"`
	MeetingTimestamp *time.Time `json:"meetingTimestamp,omitempty"`
	ChatArea         string     `json:"chatArea,omitempty"`
	Scope            string     `json:"scope,omitempty"`
	ContextID        string     `json:"contextId,omitempty"`
	ContextTitle     string     `json:"contextTitle,omitempty"`
	ItemID           string     `json:"itemId,omitempty"`
	Preview          string     `json:"preview,omitempty"`
	CapturedAt       *time.Time `json:"capturedAt,omitempty"`
}

type TaskSourceCreateRequest struct {
	Type             string  `json:"type"`
	MeetingCode      string  `json:"meetingCode"`
	MeetingTitle     string  `json:"meetingTitle"`
	MeetingTimestamp *string `json:"meetingTimestamp"`
	ChatArea         string  `json:"chatArea"`
	Scope            string  `json:"scope"`
	ContextID        string  `json:"contextId"`
	ContextTitle     string  `json:"contextTitle"`
	ItemID           *string `json:"itemId"`
	Preview          *string `json:"preview"`
	CapturedAt       *string `json:"capturedAt"`
}

var defaultTaskStates = []models.TaskStatePreset{
	{Name: "Backlog", Color: "slate"},
	{Name: "Todo", Color: "blue"},
	{Name: "In Progress", Color: "amber"},
	{Name: "Review", Color: "purple"},
	{Name: "Blocked", Color: "red"},
	{Name: "Done", Color: "green"},
}

func (h *Handler) getUserName(userID string) string {
	var user models.User
	err := h.DB.Where("id = ?", userID).First(&user).Error
	if err != nil {
		return ""
	}
	return user.Name
}

func (h *Handler) toTaskPayload(task models.Task, parentNumber *int64, depIDsMap map[uint][]uint, depTasksMap map[uint]models.Task) TaskPayload {
	var tags []string
	if len(task.Tags) > 0 {
		_ = json.Unmarshal(task.Tags, &tags)
	}
	permalink := h.apiURL("projects/" + task.ProjectSlug + "/tasks/" + strconv.FormatInt(task.Number, 10))

	var depNumbers []int64
	var depPayloads []TaskPayload

	if depIDsMap != nil && depTasksMap != nil {
		if ids, ok := depIDsMap[task.ID]; ok {
			for _, id := range ids {
				if t, ok := depTasksMap[id]; ok {
					depNumbers = append(depNumbers, t.Number)
					depPayloads = append(depPayloads, TaskPayload{
						ID:          t.ID,
						TeamID:      t.TeamID,
						ProjectSlug: t.ProjectSlug,
						Number:      t.Number,
						Title:       t.Title,
						State:       t.State,
						Progress:    t.Progress,
						Source:      buildTaskSourcePayload(t),
						CreatedAt:   t.CreatedAt,
						UpdatedAt:   t.UpdatedAt,
					})
				}
			}
		}
	} else {
		// Fallback to N+1 if no pre-fetched data provided
		depNumbers = h.fetchTaskDependencyNumbers(task.ID)
		depPayloads = h.fetchTaskDependencies(task.ID)
	}

	return TaskPayload{
		ID:              task.ID,
		TeamID:          task.TeamID,
		ProjectSlug:     task.ProjectSlug,
		Subproject:      task.Subproject,
		Number:          task.Number,
		Title:           task.Title,
		Description:     task.Description,
		State:           task.State,
		Progress:        task.Progress,
		Tags:            tags,
		DueDate:         task.DueDate,
		ParentTaskID:    task.ParentTaskID,
		ParentNumber:    parentNumber,
		Assignees:       task.Assignees,
		CreatedBy:       task.CreatedBy,
		CreatedByName:   task.CreatedByName,
		Permalink:       permalink,
		Source:          buildTaskSourcePayload(task),
		CreatedAt:       task.CreatedAt,
		UpdatedAt:       task.UpdatedAt,
		Dependencies:    depNumbers,
		DependencyTasks: depPayloads,
	}
}

func (h *Handler) fetchTaskDependencies(taskID uint) []TaskPayload {
	var depTasks []models.Task
	h.DB.Table("task_dependencies").
		Select("tasks.*").
		Joins("JOIN tasks ON tasks.id = task_dependencies.depends_on_task_id").
		Where("task_dependencies.task_id = ?", taskID).
		Find(&depTasks)

	payloads := make([]TaskPayload, 0, len(depTasks))
	for _, t := range depTasks {
		// For dependencies, we don't want to recursively fetch their dependencies or children
		// We'll just provide the basic fields
		payloads = append(payloads, TaskPayload{
			ID:          t.ID,
			TeamID:      t.TeamID,
			ProjectSlug: t.ProjectSlug,
			Number:      t.Number,
			Title:       t.Title,
			State:       t.State,
			Progress:    t.Progress,
			Source:      buildTaskSourcePayload(t),
			CreatedAt:   t.CreatedAt,
			UpdatedAt:   t.UpdatedAt,
		})
	}
	return payloads
}

func (h *Handler) fetchTaskDependencyNumbers(taskID uint) []int64 {
	var numbers []int64
	h.DB.Table("task_dependencies").
		Select("tasks.number").
		Joins("JOIN tasks ON tasks.id = task_dependencies.depends_on_task_id").
		Where("task_dependencies.task_id = ?", taskID).
		Scan(&numbers)
	if numbers == nil {
		return []int64{}
	}
	return numbers
}

func normalizeProgress(p int) int {
	if p < 0 {
		return 0
	}
	if p > 100 {
		return 100
	}
	return p
}

func parseTags(tags []string) ([]byte, error) {
	clean := make([]string, 0, len(tags))
	for _, t := range tags {
		trimmed := strings.TrimSpace(t)
		if trimmed != "" {
			clean = append(clean, trimmed)
		}
	}
	if len(clean) == 0 {
		return json.Marshal([]string{})
	}
	return json.Marshal(clean)
}

func parseDateOnlyOrRFC3339(value string) (*time.Time, error) {
	trimmed := strings.TrimSpace(value)
	if trimmed == "" {
		return nil, nil
	}
	if len(trimmed) <= len("2006-01-02") {
		if t, err := time.Parse("2006-01-02", trimmed); err == nil {
			tt := time.Date(t.Year(), t.Month(), t.Day(), 0, 0, 0, 0, time.UTC)
			return &tt, nil
		}
	}
	if t, err := time.Parse(time.RFC3339, trimmed); err == nil {
		tt := time.Date(t.Year(), t.Month(), t.Day(), 0, 0, 0, 0, time.UTC)
		return &tt, nil
	}
	return nil, errors.New("invalid date")
}

func parseTaskSourceTimestamp(value *string) (*time.Time, error) {
	if value == nil {
		return nil, nil
	}
	trimmed := strings.TrimSpace(*value)
	if trimmed == "" {
		return nil, nil
	}
	if parsed, err := time.Parse(time.RFC3339, trimmed); err == nil {
		return &parsed, nil
	}
	if parsed, err := parseDateOnlyOrRFC3339(trimmed); err == nil {
		return parsed, nil
	}
	return nil, errors.New("invalid source timestamp")
}

func buildTaskSourcePayload(task models.Task) *TaskSourcePayload {
	if task.SourceType == nil {
		return nil
	}
	sourceType := strings.ToLower(strings.TrimSpace(*task.SourceType))
	if sourceType == "" {
		return nil
	}

	payload := &TaskSourcePayload{
		Type: sourceType,
	}
	if sourceType == "meeting" {
		if task.SourceMeetingCode != nil {
			payload.MeetingCode = *task.SourceMeetingCode
		}
		if task.SourceMeetingTitle != nil {
			payload.MeetingTitle = *task.SourceMeetingTitle
		}
		payload.MeetingTimestamp = task.SourceMeetingTimestamp
	}
	if sourceType == "chat" {
		if task.SourceChatArea != nil {
			payload.ChatArea = *task.SourceChatArea
		}
		if task.SourceChatScope != nil {
			payload.Scope = *task.SourceChatScope
		}
		if task.SourceContextID != nil {
			payload.ContextID = *task.SourceContextID
		}
		if task.SourceContextTitle != nil {
			payload.ContextTitle = *task.SourceContextTitle
		}
		if task.SourceItemID != nil {
			payload.ItemID = *task.SourceItemID
		}
		if task.SourcePreview != nil {
			payload.Preview = *task.SourcePreview
		}
		payload.CapturedAt = task.SourceCapturedAt
	}
	return payload
}

// ListTasks returns tasks for the current team with optional filters.
func (h *Handler) ListTasks(c *gin.Context) {
	teamID := c.GetString("team.id")
	projectSlug := strings.TrimSpace(c.Query("project"))
	subproject := strings.TrimSpace(c.Query("subproject"))
	states := c.QueryArray("state")
	tags := c.QueryArray("tag")
	assignees := c.QueryArray("assignee")
	q := strings.TrimSpace(c.Query("q"))
	parentNumberStr := strings.TrimSpace(c.Query("parentNumber"))
	includeChildren := strings.EqualFold(strings.TrimSpace(c.Query("includeChildren")), "true")
	sortQuery := strings.TrimSpace(c.Query("sort"))
	directionQuery := strings.ToLower(strings.TrimSpace(c.Query("direction")))

	var dueFrom *time.Time
	if raw := strings.TrimSpace(c.Query("dueFrom")); raw != "" {
		if t, err := parseDateOnlyOrRFC3339(raw); err == nil {
			dueFrom = t
		}
	}
	var dueTo *time.Time
	if raw := strings.TrimSpace(c.Query("dueTo")); raw != "" {
		if t, err := parseDateOnlyOrRFC3339(raw); err == nil {
			dueTo = t
		}
	}

	progressMin := 0
	progressMax := 100
	if v := strings.TrimSpace(c.Query("progressMin")); v != "" {
		if n, err := strconv.Atoi(v); err == nil {
			progressMin = normalizeProgress(n)
		}
	}
	if v := strings.TrimSpace(c.Query("progressMax")); v != "" {
		if n, err := strconv.Atoi(v); err == nil {
			progressMax = normalizeProgress(n)
		}
	}
	if progressMax < progressMin {
		progressMax = progressMin
	}

	limit := parseLimit(c, 50, 200)
	offset := parseOffset(c)

	accessibleSlugs, isUnrestricted, err := h.getUserAccessibleProjectSlugs(c)
	if err != nil {
		respondError(c, http.StatusInternalServerError, "permission check failed")
		return
	}

	base := h.DB.Model(&models.Task{}).Where("team_id = ?", teamID)
	if !isUnrestricted {
		if projectSlug != "" {
			accessible := false
			for _, s := range accessibleSlugs {
				if s == projectSlug {
					accessible = true
					break
				}
			}
			if !accessible {
				c.JSON(http.StatusOK, gin.H{
					"items":  []TaskPayload{},
					"total":  0,
					"limit":  limit,
					"offset": offset,
				})
				return
			}
			base = base.Where("project_slug = ?", projectSlug)
		} else {
			if len(accessibleSlugs) == 0 {
				c.JSON(http.StatusOK, gin.H{
					"items":  []TaskPayload{},
					"total":  0,
					"limit":  limit,
					"offset": offset,
				})
				return
			}
			base = base.Where("project_slug IN ?", accessibleSlugs)
		}
	} else if projectSlug != "" {
		base = base.Where("project_slug = ?", projectSlug)
	}
	if subproject != "" {
		base = base.Where("subproject = ?", subproject)
	}
	if parentNumberStr != "" {
		num, err := strconv.ParseInt(parentNumberStr, 10, 64)
		if err != nil {
			respondError(c, http.StatusBadRequest, "invalid parentNumber")
			return
		}
		var parent models.Task
		if err := h.DB.First(&parent, "team_id = ? AND project_slug = ? AND number = ?", teamID, projectSlug, num).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				respondError(c, http.StatusNotFound, "parent task not found")
				return
			}
			respondError(c, http.StatusInternalServerError, "db error")
			return
		}
		base = base.Where("parent_task_id = ?", parent.ID)
	}
	if len(states) > 0 {
		base = base.Where("state IN ?", states)
	}
	if len(tags) > 0 {
		for _, t := range tags {
			base = base.Where("tags LIKE ?", "%\""+t+"\"%")
		}
	}
	base = base.Where("progress >= ? AND progress <= ?", progressMin, progressMax)
	if dueFrom != nil {
		base = base.Where("due_date >= ?", dueFrom)
	}
	if dueTo != nil {
		base = base.Where("due_date <= ?", dueTo)
	}
	if q != "" {
		like := "%" + strings.ToLower(q) + "%"
		base = base.Where("LOWER(title) LIKE ? OR LOWER(description) LIKE ?", like, like)
	}
	if len(assignees) > 0 {
		base = base.Joins("JOIN task_assignees ta ON ta.task_id = tasks.id").Where("ta.user_id IN ?", assignees).Distinct()
	}

	// Sorting
	sortKey := strings.ToLower(sortQuery)
	if directionQuery != "asc" {
		directionQuery = "desc"
	}
	orderColumns := make([]string, 0, 3)
	switch sortKey {
	case "number":
		orderColumns = append(orderColumns, "tasks.number "+strings.ToUpper(directionQuery))
	case "title":
		orderColumns = append(orderColumns, "LOWER(tasks.title) "+strings.ToUpper(directionQuery))
	case "state":
		orderColumns = append(orderColumns, "LOWER(tasks.state) "+strings.ToUpper(directionQuery))
	case "progress":
		orderColumns = append(orderColumns, "tasks.progress "+strings.ToUpper(directionQuery))
	case "updatedat", "updated_at":
		orderColumns = append(orderColumns, "tasks.updated_at "+strings.ToUpper(directionQuery))
	case "createdat", "created_at":
		orderColumns = append(orderColumns, "tasks.created_at "+strings.ToUpper(directionQuery))
	case "duedate", "due_date":
		if directionQuery == "asc" {
			orderColumns = append(orderColumns, "CASE WHEN tasks.due_date IS NULL THEN 1 ELSE 0 END ASC", "tasks.due_date ASC")
		} else {
			orderColumns = append(orderColumns, "CASE WHEN tasks.due_date IS NULL THEN 0 ELSE 1 END ASC", "tasks.due_date DESC")
		}
	default:
		orderColumns = append(orderColumns, "tasks.updated_at DESC")
	}
	orderColumns = append(orderColumns, "tasks.number ASC")
	for _, clause := range orderColumns {
		base = base.Order(clause)
	}

	// When including children, only count and fetch root-level tasks
	if includeChildren {
		base = base.Where("parent_task_id IS NULL")
	}

	// Count
	var total int64
	if err := base.Count(&total).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}

	var tasks []models.Task
	if err := base.Preload("Assignees").Limit(limit).Offset(offset).Find(&tasks).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}

	// If asked for children, fetch full descendant tree of the matched tasks
	if includeChildren && len(tasks) > 0 {
		rootIDs := make([]uint, 0, len(tasks))
		seen := make(map[uint]bool)
		for _, t := range tasks {
			rootIDs = append(rootIDs, t.ID)
			seen[t.ID] = true
		}
		if descendants, err := h.fetchDescendants(teamID, rootIDs, seen); err == nil {
			tasks = append(tasks, descendants...)
		} else {
			slog.Error("failed to fetch descendants", "err", err)
		}
	}

	// Build parent number lookup
	idToNumber := make(map[uint]int64, len(tasks))
	parentIDs := make([]uint, 0)
	for _, t := range tasks {
		idToNumber[t.ID] = t.Number
		if t.ParentTaskID != nil {
			parentIDs = append(parentIDs, *t.ParentTaskID)
		}
	}
	if len(parentIDs) > 0 {
		var parents []struct {
			ID     uint
			Number int64
		}
		if err := h.DB.Model(&models.Task{}).Select("id, number").Where("id IN ?", parentIDs).Find(&parents).Error; err == nil {
			for _, p := range parents {
				idToNumber[p.ID] = p.Number
			}
		}
	}

	idToPayload := make(map[uint]*TaskPayload, len(tasks))
	for _, t := range tasks {
		var pn *int64
		if t.ParentTaskID != nil {
			if num, ok := idToNumber[*t.ParentTaskID]; ok {
				pn = &num
			}
		}
		payload := h.toTaskPayload(t, pn, nil, nil)
		idToPayload[t.ID] = &payload
	}

	if includeChildren {
		// Build parent-child relationships
		for _, payload := range idToPayload {
			if payload.ParentTaskID != nil {
				if parentPayload, ok := idToPayload[*payload.ParentTaskID]; ok {
					parentPayload.Children = append(parentPayload.Children, *payload)
				}
			}
		}

		// Collect only root tasks (no parent)
		rootPayloads := make([]TaskPayload, 0)
		for _, t := range tasks {
			if t.ParentTaskID == nil {
				if payload, ok := idToPayload[t.ID]; ok {
					rootPayloads = append(rootPayloads, *payload)
				}
			}
		}

		c.JSON(http.StatusOK, gin.H{
			"items":  rootPayloads,
			"total":  total,
			"limit":  limit,
			"offset": offset,
		})
		return
	}

	// Without children, return flat list
	orderedPayloads := make([]TaskPayload, 0, len(tasks))
	for _, t := range tasks {
		if payload, ok := idToPayload[t.ID]; ok {
			orderedPayloads = append(orderedPayloads, *payload)
		}
	}

	c.JSON(http.StatusOK, gin.H{
		"items":  orderedPayloads,
		"total":  total,
		"limit":  limit,
		"offset": offset,
	})
}

// ListProjectTasks is a convenience wrapper for project-scoped listing.
func (h *Handler) ListProjectTasks(c *gin.Context) {
	c.Request.URL.RawQuery = c.Request.URL.RawQuery + "&project=" + c.Param("slug")
	h.ListTasks(c)
}

// CreateTask creates a new task with per-project numbering.
func (h *Handler) CreateTask(c *gin.Context) {
	var body struct {
		Title            string                   `json:"title"`
		Description      string                   `json:"description"`
		ProjectSlug      string                   `json:"projectSlug"`
		Subproject       *string                  `json:"subproject"`
		State            string                   `json:"state"`
		Progress         int                      `json:"progress"`
		Tags             []string                 `json:"tags"`
		DueDate          *string                  `json:"dueDate"`
		Assignees        []string                 `json:"assignees"`
		ParentTaskID     *uint                    `json:"parentTaskId"`
		ParentTaskNumber *int64                   `json:"parentTaskNumber"`
		Dependencies     []int64                  `json:"dependencies"`
		Source           *TaskSourceCreateRequest `json:"source"`
	}
	if err := c.ShouldBindJSON(&body); err != nil || strings.TrimSpace(body.Title) == "" || strings.TrimSpace(body.ProjectSlug) == "" {
		respondError(c, http.StatusBadRequest, "invalid request")
		return
	}

	// Permission: must be member of project
	if _, ok := h.ensureProjectPermission(c, body.ProjectSlug, false); !ok {
		return
	}

	teamID := c.GetString("team.id")
	dueTime := (*time.Time)(nil)
	if body.DueDate != nil {
		if t, err := parseDateOnlyOrRFC3339(*body.DueDate); err == nil {
			dueTime = t
		}
	}
	var sourceType *string
	var sourceMeetingCode *string
	var sourceMeetingTitle *string
	var sourceMeetingTimestamp *time.Time
	var sourceChatArea *string
	var sourceChatScope *string
	var sourceContextID *string
	var sourceContextTitle *string
	var sourceItemID *string
	var sourcePreview *string
	var sourceCapturedAt *time.Time
	if body.Source != nil {
		sourceTypeValue := strings.ToLower(strings.TrimSpace(body.Source.Type))
		switch sourceTypeValue {
		case "meeting":
			meetingCode := strings.TrimSpace(body.Source.MeetingCode)
			meetingTitle := strings.TrimSpace(body.Source.MeetingTitle)
			if meetingCode == "" || meetingTitle == "" {
				respondError(c, http.StatusBadRequest, "meeting source requires meetingCode and meetingTitle")
				return
			}
			parsedSourceTimestamp, err := parseTaskSourceTimestamp(body.Source.MeetingTimestamp)
			if err != nil {
				respondError(c, http.StatusBadRequest, "invalid source meetingTimestamp")
				return
			}
			sourceType = &sourceTypeValue
			sourceMeetingCode = &meetingCode
			sourceMeetingTitle = &meetingTitle
			sourceMeetingTimestamp = parsedSourceTimestamp
		case "chat":
			chatArea := strings.ToLower(strings.TrimSpace(body.Source.ChatArea))
			scope := strings.ToLower(strings.TrimSpace(body.Source.Scope))
			contextID := strings.TrimSpace(body.Source.ContextID)
			contextTitle := strings.TrimSpace(body.Source.ContextTitle)
			if chatArea == "" || scope == "" || contextID == "" || contextTitle == "" {
				respondError(c, http.StatusBadRequest, "chat source requires chatArea, scope, contextId, and contextTitle")
				return
			}
			if scope != "thread" && scope != "message" {
				respondError(c, http.StatusBadRequest, "chat source scope must be thread or message")
				return
			}
			parsedCapturedAt, err := parseTaskSourceTimestamp(body.Source.CapturedAt)
			if err != nil {
				respondError(c, http.StatusBadRequest, "invalid source capturedAt")
				return
			}
			var itemID *string
			if body.Source.ItemID != nil {
				trimmed := strings.TrimSpace(*body.Source.ItemID)
				if trimmed != "" {
					itemID = &trimmed
				}
			}
			var preview *string
			if body.Source.Preview != nil {
				trimmed := strings.TrimSpace(*body.Source.Preview)
				if trimmed != "" {
					if len(trimmed) > 500 {
						trimmed = trimmed[:500]
					}
					preview = &trimmed
				}
			}
			sourceType = &sourceTypeValue
			sourceChatArea = &chatArea
			sourceChatScope = &scope
			sourceContextID = &contextID
			sourceContextTitle = &contextTitle
			sourceItemID = itemID
			sourcePreview = preview
			sourceCapturedAt = parsedCapturedAt
		default:
			respondError(c, http.StatusBadRequest, "source type must be meeting or chat")
			return
		}
	}
	validSubproject, err := h.validateProjectWorkstream(teamID, strings.TrimSpace(body.ProjectSlug), body.Subproject)
	if err != nil {
		if strings.Contains(strings.ToLower(err.Error()), "unknown workstream") {
			respondError(c, http.StatusBadRequest, "subproject must match a defined project workstream")
			return
		}
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}

	var parentNumber *int64
	if body.ParentTaskNumber != nil {
		var parent models.Task
		if err := h.DB.First(&parent, "team_id = ? AND project_slug = ? AND number = ?", teamID, body.ProjectSlug, *body.ParentTaskNumber).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				respondError(c, http.StatusNotFound, "parent task not found")
				return
			}
			respondError(c, http.StatusInternalServerError, "db error")
			return
		}
		body.ParentTaskID = &parent.ID
		parentNumber = &parent.Number
	}
	if body.ParentTaskID != nil && parentNumber == nil {
		var parent models.Task
		if err := h.DB.Select("id, number, project_slug, team_id").First(&parent, "id = ?", *body.ParentTaskID).Error; err != nil {
			respondError(c, http.StatusBadRequest, "invalid parent task")
			return
		}
		if parent.TeamID != teamID || parent.ProjectSlug != strings.TrimSpace(body.ProjectSlug) {
			respondError(c, http.StatusBadRequest, "parent task must belong to same project")
			return
		}
		parentNumber = &parent.Number
	}

	tagsJSON, err := parseTags(body.Tags)
	if err != nil {
		respondError(c, http.StatusBadRequest, "invalid tags")
		return
	}

	// Validate assignees are team members
	validAssignees := make([]models.TaskAssignee, 0, len(body.Assignees))
	if len(body.Assignees) > 0 {
		var members []models.TeamMember
		if err := h.DB.Where("team_id = ? AND user_id IN ?", teamID, body.Assignees).Find(&members).Error; err != nil {
			respondError(c, http.StatusInternalServerError, "db error")
			return
		}
		memberMap := make(map[string]models.TeamMember)
		for _, m := range members {
			memberMap[m.UserID] = m
		}
		for _, id := range body.Assignees {
			if m, ok := memberMap[id]; ok {
				validAssignees = append(validAssignees, models.TaskAssignee{
					UserID:     m.UserID,
					UserName:   m.Name,
					UserEmail:  m.Email,
					AssignedAt: time.Now(),
				})
			}
		}
	}

	userID := c.GetString("user.subject")
	createdByName := c.GetString("user.name")
	createdByEmail := c.GetString("user.email")

	if createdByName == "" {
		createdByName = h.getUserName(userID)
	}

	task := models.Task{
		TeamID:      teamID,
		ProjectSlug: strings.TrimSpace(body.ProjectSlug),
		Subproject:  validSubproject,
		Title:       strings.TrimSpace(body.Title),
		Description: strings.TrimSpace(body.Description),
		State:       strings.TrimSpace(body.State),
		Progress: func() int {
			if strings.TrimSpace(body.State) == "Done" {
				return 100
			}
			return normalizeProgress(body.Progress)
		}(),
		Tags:                   tagsJSON,
		DueDate:                dueTime,
		ParentTaskID:           body.ParentTaskID,
		SourceType:             sourceType,
		SourceMeetingCode:      sourceMeetingCode,
		SourceMeetingTitle:     sourceMeetingTitle,
		SourceMeetingTimestamp: sourceMeetingTimestamp,
		SourceChatArea:         sourceChatArea,
		SourceChatScope:        sourceChatScope,
		SourceContextID:        sourceContextID,
		SourceContextTitle:     sourceContextTitle,
		SourceItemID:           sourceItemID,
		SourcePreview:          sourcePreview,
		SourceCapturedAt:       sourceCapturedAt,
		CreatedBy:              userID,
		CreatedByName:          createdByName,
		CreatedByEmail:         createdByEmail,
	}

	err = h.DB.Transaction(func(tx *gorm.DB) error {
		// Lock or create task sequence row
		var seq models.TaskSequence
		if err := tx.Clauses(clause.Locking{Strength: "UPDATE"}).Where("team_id = ? AND project_slug = ?", teamID, task.ProjectSlug).First(&seq).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				seq = models.TaskSequence{TeamID: teamID, ProjectSlug: task.ProjectSlug, NextNumber: 1}
				if err := tx.Create(&seq).Error; err != nil {
					return err
				}
			} else {
				return err
			}
		}

		task.Number = seq.NextNumber
		seq.NextNumber++
		if err := tx.Save(&seq).Error; err != nil {
			return err
		}

		if err := tx.Create(&task).Error; err != nil {
			return err
		}

		// Log activity
		userAvatar := ""
		var user models.User
		tx.Select("avatar_url").First(&user, "id = ?", userID)
		if user.AvatarURL != nil {
			userAvatar = *user.AvatarURL
		}
		if err := h.logTaskActivity(tx, task.ID, userID, createdByName, createdByEmail, userAvatar, models.TaskActivityTypeCreated, "", "", ""); err != nil {
			return err
		}

		for _, a := range validAssignees {
			a.TaskID = task.ID
			if err := tx.Create(&a).Error; err != nil {
				return err
			}
		}

		if len(body.Dependencies) > 0 {
			var depTasks []models.Task
			if err := tx.Where("team_id = ? AND project_slug = ? AND number IN ?", teamID, task.ProjectSlug, body.Dependencies).Find(&depTasks).Error; err != nil {
				return err
			}
			for _, dt := range depTasks {
				dep := models.TaskDependency{
					TeamID:          teamID,
					ProjectSlug:     task.ProjectSlug,
					TaskID:          task.ID,
					DependsOnTaskID: dt.ID,
				}
				if err := tx.Create(&dep).Error; err != nil {
					return err
				}
			}
		}

		return nil
	})

	if err != nil {
		respondError(c, http.StatusInternalServerError, "could not create task")
		return
	}

	// Notify assignees (after transaction commit)
	for _, a := range validAssignees {
		h.createTaskNotification(task.ID, task.Number, a.UserID, userID, createdByName, task.Title, task.ProjectSlug, models.NotificationTypeTaskAssigned)
	}

	if err := h.DB.Preload("Assignees").First(&task, task.ID).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}

	if err := h.recalculateProjectVerticalStates(teamID, task.ProjectSlug); err != nil {
		slog.Warn("failed to recalculate vertical states after task creation", "team_id", teamID, "project_slug", task.ProjectSlug, "error", err)
	}

	c.JSON(http.StatusCreated, h.toTaskPayload(task, parentNumber, nil, nil))
}

// GetTaskByNumber fetches a task by project slug and number.
func (h *Handler) GetTaskByNumber(c *gin.Context) {
	projectSlug := c.Param("slug")
	teamID := c.GetString("team.id")
	numberStr := c.Param("number")
	number, err := strconv.ParseInt(numberStr, 10, 64)
	if err != nil {
		respondError(c, http.StatusBadRequest, "invalid number")
		return
	}

	var task models.Task
	if err := h.DB.Preload("Assignees").First(&task, "project_slug = ? AND number = ? AND team_id = ?", projectSlug, number, teamID).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			respondError(c, http.StatusNotFound, "task not found")
			return
		}
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}

	// Fetch all descendants to build the children tree
	allTasks := []models.Task{task}
	seen := map[uint]bool{task.ID: true}
	if descendants, err := h.fetchDescendants(teamID, []uint{task.ID}, seen); err == nil {
		allTasks = append(allTasks, descendants...)
	}

	// Group children by parent ID for tree building
	childrenMap := make(map[uint][]models.Task)
	for _, t := range allTasks {
		if t.ParentTaskID != nil {
			childrenMap[*t.ParentTaskID] = append(childrenMap[*t.ParentTaskID], t)
		}
	}

	// Pre-fetch all dependencies for the entire tree to avoid N+1
	allIDs := make([]uint, 0, len(allTasks))
	for _, t := range allTasks {
		allIDs = append(allIDs, t.ID)
	}

	type depRow struct {
		TaskID          uint
		DependsOnTaskID uint
	}
	var relations []depRow
	h.DB.Table("task_dependencies").Where("task_id IN ?", allIDs).Find(&relations)

	depIDsMap := make(map[uint][]uint)
	allDepIDs := make(map[uint]bool)
	for _, r := range relations {
		depIDsMap[r.TaskID] = append(depIDsMap[r.TaskID], r.DependsOnTaskID)
		allDepIDs[r.DependsOnTaskID] = true
	}

	depTasksMap := make(map[uint]models.Task)
	// Check what tasks we already have in allTasks
	for _, t := range allTasks {
		if allDepIDs[t.ID] {
			depTasksMap[t.ID] = t
		}
	}

	// Fetch missing dependency tasks
	var missingIDs []uint
	for id := range allDepIDs {
		if _, ok := depTasksMap[id]; !ok {
			missingIDs = append(missingIDs, id)
		}
	}
	if len(missingIDs) > 0 {
		var missingTasks []models.Task
		h.DB.Preload("Assignees").Where("id IN ?", missingIDs).Find(&missingTasks)
		for _, t := range missingTasks {
			depTasksMap[t.ID] = t
		}
	}

	var buildPayload func(t models.Task, pn *int64) TaskPayload
	buildPayload = func(t models.Task, pn *int64) TaskPayload {
		payload := h.toTaskPayload(t, pn, depIDsMap, depTasksMap)
		if children, ok := childrenMap[t.ID]; ok {
			for _, child := range children {
				cp := buildPayload(child, &t.Number)
				payload.Children = append(payload.Children, cp)
			}
		}
		return payload
	}

	var rootParentNumber *int64
	if task.ParentTaskID != nil {
		var parent models.Task
		if err := h.DB.Select("number").First(&parent, "id = ?", *task.ParentTaskID).Error; err == nil {
			rootParentNumber = &parent.Number
		}
	}

	c.JSON(http.StatusOK, buildPayload(task, rootParentNumber))
}

// UpdateTaskByNumber partially updates a task fields including state/progress.
func (h *Handler) UpdateTaskByNumber(c *gin.Context) {
	projectSlug := c.Param("slug")
	teamID := c.GetString("team.id")
	numberStr := c.Param("number")
	number, err := strconv.ParseInt(numberStr, 10, 64)
	if err != nil {
		respondError(c, http.StatusBadRequest, "invalid number")
		return
	}

	if _, ok := h.ensureProjectPermission(c, projectSlug, false); !ok {
		return
	}

	var task models.Task
	if err := h.DB.Preload("Assignees").First(&task, "project_slug = ? AND number = ? AND team_id = ?", projectSlug, number, teamID).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			respondError(c, http.StatusNotFound, "task not found")
			return
		}
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}

	// For activity logging, capture old state
	oldTask := task
	// Also need old dependencies
	var oldDeps []models.Task
	h.DB.Table("task_dependencies").
		Joins("JOIN tasks ON tasks.id = task_dependencies.depends_on_task_id").
		Where("task_dependencies.task_id = ?", task.ID).
		Select("tasks.*").
		Find(&oldDeps)

	var body struct {
		Title            *string  `json:"title"`
		Description      *string  `json:"description"`
		State            *string  `json:"state"`
		Progress         *int     `json:"progress"`
		Tags             []string `json:"tags"`
		DueDate          *string  `json:"dueDate"`
		Assignees        []string `json:"assignees"`
		Subproject       *string  `json:"subproject"`
		ParentTaskID     *uint    `json:"parentTaskId"`
		ParentTaskNumber *int64   `json:"parentTaskNumber"`
		Dependencies     []int64  `json:"dependencies"`
		// Accountability Dashboard scoring (manager-only).
		// Either field can be cleared by sending null. Values must be 1–5
		// when present.
		QualityScore *int `json:"qualityScore"`
		ImpactScore  *int `json:"impactScore"`
	}
	if err := c.ShouldBindJSON(&body); err != nil {
		respondError(c, http.StatusBadRequest, "invalid request")
		return
	}

	updates := make(map[string]any)

	// Quality + impact scoring is manager-only. ensureProjectPermission with
	// requireOwner=false above already established that the caller has
	// project access; the team-level role check ensures they're a manager
	// before saving the score fields.
	if body.QualityScore != nil || body.ImpactScore != nil {
		if !h.requireTeamOwnerOrAdminNoReply(c, teamID) {
			respondError(c, http.StatusForbidden, "scoring tasks requires team owner or admin")
			return
		}
		now := time.Now()
		actor := currentUserID(c)
		if body.QualityScore != nil {
			q := *body.QualityScore
			if q < 1 || q > 5 {
				respondError(c, http.StatusBadRequest, "qualityScore must be 1–5")
				return
			}
			updates["quality_score"] = q
		}
		if body.ImpactScore != nil {
			impact := *body.ImpactScore
			if impact < 1 || impact > 5 {
				respondError(c, http.StatusBadRequest, "impactScore must be 1–5")
				return
			}
			updates["impact_score"] = impact
		}
		updates["scored_by_id"] = actor
		updates["scored_at"] = now
	}

	if body.Title != nil {
		task.Title = strings.TrimSpace(*body.Title)
		updates["title"] = task.Title
	}
	if body.Description != nil {
		task.Description = strings.TrimSpace(*body.Description)
		updates["description"] = task.Description
	}
	if body.State != nil {
		newState := strings.TrimSpace(*body.State)
		if newState == "Done" {
			// Check dependencies
			var unfinishedCount int64
			h.DB.Table("task_dependencies").
				Joins("JOIN tasks ON tasks.id = task_dependencies.depends_on_task_id").
				Where("task_dependencies.task_id = ? AND tasks.state != ?", task.ID, "Done").
				Count(&unfinishedCount)

			if unfinishedCount > 0 {
				respondError(c, http.StatusBadRequest, "cannot mark task as Done: unfinished dependencies exist")
				return
			}
		}
		task.State = newState
		updates["state"] = task.State
		if newState == "Done" {
			task.Progress = 100
			updates["progress"] = 100
		}
	}
	if body.Progress != nil {
		task.Progress = normalizeProgress(*body.Progress)
		updates["progress"] = task.Progress
	}
	if body.Subproject != nil {
		validSubproject, err := h.validateProjectWorkstream(teamID, projectSlug, body.Subproject)
		if err != nil {
			if strings.Contains(strings.ToLower(err.Error()), "unknown workstream") {
				respondError(c, http.StatusBadRequest, "subproject must match a defined project workstream")
				return
			}
			respondError(c, http.StatusInternalServerError, "db error")
			return
		}
		if validSubproject == nil {
			task.Subproject = nil
			updates["subproject"] = nil
		} else {
			task.Subproject = validSubproject
			updates["subproject"] = *validSubproject
		}
	}

	var parentNumber *int64
	if body.ParentTaskNumber != nil {
		if *body.ParentTaskNumber == 0 {
			task.ParentTaskID = nil
			updates["parent_task_id"] = nil
		} else {
			var parent models.Task
			if err := h.DB.First(&parent, "team_id = ? AND project_slug = ? AND number = ?", teamID, projectSlug, *body.ParentTaskNumber).Error; err != nil {
				respondError(c, http.StatusBadRequest, "invalid parent task number")
				return
			}
			if parent.ID == task.ID {
				respondError(c, http.StatusBadRequest, "task cannot be its own parent")
				return
			}
			task.ParentTaskID = &parent.ID
			updates["parent_task_id"] = parent.ID
			parentNumber = &parent.Number
		}
	}
	if body.ParentTaskID != nil && body.ParentTaskNumber == nil {
		if *body.ParentTaskID == 0 {
			task.ParentTaskID = nil
			updates["parent_task_id"] = nil
		} else {
			var parent models.Task
			if err := h.DB.Select("id, number, project_slug, team_id").First(&parent, "id = ?", *body.ParentTaskID).Error; err != nil {
				respondError(c, http.StatusBadRequest, "invalid parent task id")
				return
			}
			if parent.TeamID != teamID || parent.ProjectSlug != projectSlug {
				respondError(c, http.StatusBadRequest, "parent must be in same project")
				return
			}
			if parent.ID == task.ID {
				respondError(c, http.StatusBadRequest, "task cannot be its own parent")
				return
			}
			task.ParentTaskID = &parent.ID
			updates["parent_task_id"] = parent.ID
			parentNumber = &parent.Number
		}
	}

	if body.DueDate != nil {
		if strings.TrimSpace(*body.DueDate) == "" {
			task.DueDate = nil
			updates["due_date"] = nil
		} else if t, err := parseDateOnlyOrRFC3339(*body.DueDate); err == nil {
			task.DueDate = t
			updates["due_date"] = t
		}
	}

	if body.Tags != nil {
		tagsJSON, err := parseTags(body.Tags)
		if err != nil {
			respondError(c, http.StatusBadRequest, "invalid tags")
			return
		}
		task.Tags = tagsJSON
		updates["tags"] = tagsJSON
	}

	if body.Assignees != nil {
		var members []models.TeamMember
		if err := h.DB.Where("team_id = ? AND user_id IN ?", teamID, body.Assignees).Find(&members).Error; err != nil {
			respondError(c, http.StatusInternalServerError, "db error")
			return
		}
		memberMap := make(map[string]models.TeamMember)
		for _, m := range members {
			memberMap[m.UserID] = m
		}

		// Replace assignees transactionally
		err := h.DB.Transaction(func(tx *gorm.DB) error {
			if err := tx.Where("task_id = ?", task.ID).Delete(&models.TaskAssignee{}).Error; err != nil {
				return err
			}
			for _, id := range body.Assignees {
				if m, ok := memberMap[id]; ok {
					if err := tx.Create(&models.TaskAssignee{
						TaskID:     task.ID,
						UserID:     m.UserID,
						UserName:   m.Name,
						UserEmail:  m.Email,
						AssignedAt: time.Now(),
					}).Error; err != nil {
						return err
					}
				}
			}
			return nil
		})
		if err != nil {
			respondError(c, http.StatusInternalServerError, "could not update assignees")
			return
		}
	}

	if body.Dependencies != nil {
		err := h.DB.Transaction(func(tx *gorm.DB) error {
			if err := tx.Where("task_id = ?", task.ID).Delete(&models.TaskDependency{}).Error; err != nil {
				return err
			}
			if len(body.Dependencies) > 0 {
				var depTasks []models.Task
				if err := tx.Where("team_id = ? AND project_slug = ? AND number IN ?", teamID, projectSlug, body.Dependencies).Find(&depTasks).Error; err != nil {
					return err
				}
				for _, dt := range depTasks {
					dep := models.TaskDependency{
						TeamID:          teamID,
						ProjectSlug:     projectSlug,
						TaskID:          task.ID,
						DependsOnTaskID: dt.ID,
					}
					if err := tx.Create(&dep).Error; err != nil {
						return err
					}
				}
			}
			return nil
		})
		if err != nil {
			respondError(c, http.StatusInternalServerError, "could not update dependencies")
			return
		}
	}

	if len(updates) > 0 {
		if err := h.DB.Model(&task).Updates(updates).Error; err != nil {
			respondError(c, http.StatusInternalServerError, "db error")
			return
		}

		// Log activities for basic fields
		userID := c.GetString("user.subject")
		userName := c.GetString("user.name")
		userEmail := c.GetString("user.email")
		var user models.User
		h.DB.Select("avatar_url").First(&user, "id = ?", userID)
		userAvatar := ""
		if user.AvatarURL != nil {
			userAvatar = *user.AvatarURL
		}

		if userName == "" {
			userName = h.getUserName(userID)
		}

		if body.Title != nil && *body.Title != oldTask.Title {
			h.logTaskActivity(nil, task.ID, userID, userName, userEmail, userAvatar, models.TaskActivityTypeTitleUpdated, oldTask.Title, *body.Title, "")
		}
		if body.Description != nil && *body.Description != oldTask.Description {
			h.logTaskActivity(nil, task.ID, userID, userName, userEmail, userAvatar, models.TaskActivityTypeDescriptionUpdated, "", "", "")
		}
		if body.State != nil && *body.State != oldTask.State {
			h.logTaskActivity(nil, task.ID, userID, userName, userEmail, userAvatar, models.TaskActivityTypeStateChanged, oldTask.State, *body.State, "")
		}
		if body.DueDate != nil {
			// Basic check for due date change
			oldDue := ""
			if oldTask.DueDate != nil {
				oldDue = oldTask.DueDate.Format("2006-01-02")
			}
			newDue := strings.TrimSpace(*body.DueDate)
			if oldDue != newDue {
				h.logTaskActivity(nil, task.ID, userID, userName, userEmail, userAvatar, models.TaskActivityTypeDueDateUpdated, oldDue, newDue, "")
			}
		}

		if body.Progress != nil && *body.Progress != oldTask.Progress {
			h.logTaskActivity(nil, task.ID, userID, userName, userEmail, userAvatar, models.TaskActivityTypeProgressUpdated, fmt.Sprintf("%d%%", oldTask.Progress), fmt.Sprintf("%d%%", task.Progress), "")
		}

		// Log parent change
		if (oldTask.ParentTaskID == nil && task.ParentTaskID != nil) || (oldTask.ParentTaskID != nil && task.ParentTaskID == nil) || (oldTask.ParentTaskID != nil && task.ParentTaskID != nil && *oldTask.ParentTaskID != *task.ParentTaskID) {
			oldParentVal := ""
			if oldTask.ParentTaskID != nil {
				var p models.Task
				if err := h.DB.Select("number").First(&p, "id = ?", *oldTask.ParentTaskID).Error; err == nil {
					oldParentVal = fmt.Sprintf("#%d", p.Number)
				}
			}
			newParentVal := ""
			if task.ParentTaskID != nil {
				var p models.Task
				if err := h.DB.Select("number").First(&p, "id = ?", *task.ParentTaskID).Error; err == nil {
					newParentVal = fmt.Sprintf("#%d", p.Number)
				}
			}
			h.logTaskActivity(nil, task.ID, userID, userName, userEmail, userAvatar, models.TaskActivityTypeParentChanged, oldParentVal, newParentVal, "")
		}
	}

	// Logging for collections (outside the basic updates map check because tags/assignees might be cleared or updated separately)
	userID := c.GetString("user.subject")
	userName := c.GetString("user.name")
	userEmail := c.GetString("user.email")
	var user models.User
	h.DB.Select("avatar_url").First(&user, "id = ?", userID)
	userAvatar := ""
	if user.AvatarURL != nil {
		userAvatar = *user.AvatarURL
	}

	if userName == "" {
		userName = h.getUserName(userID)
	}

	// Tags diff
	if body.Tags != nil {
		var oldTags []string
		if len(oldTask.Tags) > 0 {
			json.Unmarshal(oldTask.Tags, &oldTags)
		}
		newTags := body.Tags

		// Extract priority
		extractPriority := func(tags []string) (string, []string) {
			p := ""
			var remain []string
			for _, t := range tags {
				if strings.HasPrefix(strings.ToLower(t), "priority:") {
					p = strings.TrimPrefix(strings.ToLower(t), "priority:")
				} else {
					remain = append(remain, t)
				}
			}
			return p, remain
		}

		oldPriority, oldRemainingTags := extractPriority(oldTags)
		newPriority, newRemainingTags := extractPriority(newTags)

		if oldPriority != newPriority {
			h.logTaskActivity(nil, task.ID, userID, userName, userEmail, userAvatar, models.TaskActivityTypePriorityUpdated, oldPriority, newPriority, "")
		}

		tagMap := make(map[string]bool)
		for _, t := range oldRemainingTags {
			tagMap[t] = true
		}
		for _, t := range newRemainingTags {
			if !tagMap[t] {
				h.logTaskActivity(nil, task.ID, userID, userName, userEmail, userAvatar, models.TaskActivityTypeTagAdded, "", t, "")
			}
			delete(tagMap, t)
		}
		for t := range tagMap {
			h.logTaskActivity(nil, task.ID, userID, userName, userEmail, userAvatar, models.TaskActivityTypeTagRemoved, t, "", "")
		}
	}

	// Assignees diff
	if body.Assignees != nil {
		oldAssigneeIDs := make(map[string]string) // ID -> Name
		for _, a := range oldTask.Assignees {
			oldAssigneeIDs[a.UserID] = a.UserName
		}
		newAssigneeIDs := make(map[string]bool)
		for _, id := range body.Assignees {
			newAssigneeIDs[id] = true
		}

		// Added
		for id := range newAssigneeIDs {
			if _, exists := oldAssigneeIDs[id]; !exists {
				// Find name
				var u models.User
				if err := h.DB.Select("name").First(&u, "id = ?", id).Error; err == nil {
					h.logTaskActivity(nil, task.ID, userID, userName, userEmail, userAvatar, models.TaskActivityTypeAssigneeAdded, "", u.Name, "")
					// Notify assignee
					h.createTaskNotification(task.ID, task.Number, id, userID, userName, task.Title, projectSlug, models.NotificationTypeTaskAssigned)
				}
			}
		}
		// Removed
		for id := range oldAssigneeIDs {
			if !newAssigneeIDs[id] {
				var u models.User
				if err := h.DB.Select("name").First(&u, "id = ?", id).Error; err == nil {
					h.logTaskActivity(nil, task.ID, userID, userName, userEmail, userAvatar, models.TaskActivityTypeAssigneeRemoved, u.Name, "", "")
				}
			}
		}
	}

	// Dependencies diff
	if body.Dependencies != nil {
		oldDepNums := make(map[int64]bool)
		for _, d := range oldDeps {
			oldDepNums[d.Number] = true
		}
		newDepNums := make(map[int64]bool)
		for _, n := range body.Dependencies {
			newDepNums[n] = true
		}

		for n := range newDepNums {
			if !oldDepNums[n] {
				h.logTaskActivity(nil, task.ID, userID, userName, userEmail, userAvatar, models.TaskActivityTypeDependencyAdded, "", fmt.Sprintf("#%d", n), "")
			}
		}
		for n := range oldDepNums {
			if !newDepNums[n] {
				h.logTaskActivity(nil, task.ID, userID, userName, userEmail, userAvatar, models.TaskActivityTypeDependencyRemoved, fmt.Sprintf("#%d", n), "", "")
			}
		}
	}

	if err := h.DB.Preload("Assignees").First(&task, task.ID).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}
	if parentNumber == nil && task.ParentTaskID != nil {
		var parent models.Task
		if err := h.DB.Select("number").First(&parent, "id = ?", *task.ParentTaskID).Error; err == nil {
			parentNumber = &parent.Number
		}
	}

	if err := h.recalculateProjectVerticalStates(teamID, projectSlug); err != nil {
		slog.Warn("failed to recalculate vertical states after task update", "team_id", teamID, "project_slug", projectSlug, "error", err)
	}

	c.JSON(http.StatusOK, h.toTaskPayload(task, parentNumber, nil, nil))
}

// DeleteTaskByNumber removes a task and its assignees.
func (h *Handler) DeleteTaskByNumber(c *gin.Context) {
	projectSlug := c.Param("slug")
	teamID := c.GetString("team.id")
	numberStr := c.Param("number")
	number, err := strconv.ParseInt(numberStr, 10, 64)
	if err != nil {
		respondError(c, http.StatusBadRequest, "invalid number")
		return
	}

	if _, ok := h.ensureProjectPermission(c, projectSlug, false); !ok {
		return
	}

	var task models.Task
	if err := h.DB.First(&task, "project_slug = ? AND number = ? AND team_id = ?", projectSlug, number, teamID).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			respondError(c, http.StatusNotFound, "task not found")
			return
		}
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}

	err = h.DB.Transaction(func(tx *gorm.DB) error {
		// Delete related data that might not be cascaded at DB level
		if err := tx.Where("task_id = ?", task.ID).Delete(&models.TaskActivity{}).Error; err != nil {
			return err
		}
		if err := tx.Where("task_id = ?", task.ID).Delete(&models.SessionTask{}).Error; err != nil {
			return err
		}
		if err := tx.Where("task_id = ?", task.ID).Delete(&models.Notification{}).Error; err != nil {
			return err
		}
		// Dependencies are cascaded in model now, but manual cleanup ensures it works even without migration
		if err := tx.Where("task_id = ? OR depends_on_task_id = ?", task.ID, task.ID).Delete(&models.TaskDependency{}).Error; err != nil {
			return err
		}

		// Finally delete the task
		if err := tx.Delete(&task).Error; err != nil {
			return err
		}
		return nil
	})

	if err != nil {
		respondError(c, http.StatusInternalServerError, "could not delete task")
		return
	}

	if err := h.recalculateProjectVerticalStates(teamID, projectSlug); err != nil {
		slog.Warn("failed to recalculate vertical states after task delete", "team_id", teamID, "project_slug", projectSlug, "error", err)
	}

	c.Status(http.StatusNoContent)
}

// fetchDescendants walks the task tree depth-first to return all children for the given roots.
func (h *Handler) fetchDescendants(teamID string, rootIDs []uint, seen map[uint]bool) ([]models.Task, error) {
	frontier := append([]uint(nil), rootIDs...)
	var all []models.Task
	for len(frontier) > 0 {
		var children []models.Task
		if err := h.DB.Preload("Assignees").Where("team_id = ? AND parent_task_id IN ?", teamID, frontier).Find(&children).Error; err != nil {
			return nil, err
		}
		frontier = frontier[:0]
		for _, child := range children {
			if seen[child.ID] {
				continue
			}
			seen[child.ID] = true
			all = append(all, child)
			frontier = append(frontier, child.ID)
		}
	}
	return all, nil
}

// BulkUpdateTasks applies the same set of updates to multiple tasks at once.
func (h *Handler) BulkUpdateTasks(c *gin.Context) {
	teamID := c.GetString("team.id")
	var body struct {
		Items []struct {
			ProjectSlug string `json:"projectSlug"`
			Number      int64  `json:"number"`
		} `json:"items"`
		State      *string  `json:"state"`
		Progress   *int     `json:"progress"`
		Tags       []string `json:"tags"`
		DueDate    *string  `json:"dueDate"`
		Assignees  []string `json:"assignees"`
		Subproject *string  `json:"subproject"`
	}
	if err := c.ShouldBindJSON(&body); err != nil || len(body.Items) == 0 {
		respondError(c, http.StatusBadRequest, "invalid request")
		return
	}

	var tagsJSON []byte
	if body.Tags != nil {
		var err error
		tagsJSON, err = parseTags(body.Tags)
		if err != nil {
			respondError(c, http.StatusBadRequest, "invalid tags")
			return
		}
	}

	var duePtr *time.Time
	if body.DueDate != nil {
		if t, err := parseDateOnlyOrRFC3339(*body.DueDate); err == nil {
			duePtr = t
		}
	}

	progressVal := 0
	if body.Progress != nil {
		progressVal = normalizeProgress(*body.Progress)
	}

	// Validate assignees once
	validAssignees := make(map[string]models.TeamMember)
	if len(body.Assignees) > 0 {
		var members []models.TeamMember
		if err := h.DB.Where("team_id = ? AND user_id IN ?", teamID, body.Assignees).Find(&members).Error; err != nil {
			respondError(c, http.StatusInternalServerError, "db error")
			return
		}
		for _, m := range members {
			validAssignees[m.UserID] = m
		}
	}

	// Cache project permission checks
	projectAccess := make(map[string]bool)
	projectsTouched := make(map[string]bool)
	updated := make([]TaskPayload, 0, len(body.Items))

	for _, item := range body.Items {
		if item.ProjectSlug == "" || item.Number <= 0 {
			continue
		}
		if _, ok := projectAccess[item.ProjectSlug]; !ok {
			if _, ok := h.ensureProjectPermission(c, item.ProjectSlug, false); !ok {
				return
			}
			projectAccess[item.ProjectSlug] = true
		}
		projectsTouched[item.ProjectSlug] = true

		var task models.Task
		if err := h.DB.Preload("Assignees").First(&task, "team_id = ? AND project_slug = ? AND number = ?", teamID, item.ProjectSlug, item.Number).Error; err != nil {
			continue
		}

		oldTaskState := task.State
		oldTaskProgress := task.Progress
		updates := make(map[string]any)
		if body.State != nil {
			task.State = strings.TrimSpace(*body.State)
			updates["state"] = task.State
			if task.State == "Done" {
				task.Progress = 100
				updates["progress"] = 100
			}
		}
		if body.Progress != nil {
			task.Progress = progressVal
			updates["progress"] = task.Progress
		}
		if body.Subproject != nil {
			validSubproject, err := h.validateProjectWorkstream(teamID, item.ProjectSlug, body.Subproject)
			if err != nil {
				if strings.Contains(strings.ToLower(err.Error()), "unknown workstream") {
					respondError(c, http.StatusBadRequest, "subproject must match a defined project workstream")
					return
				}
				respondError(c, http.StatusInternalServerError, "db error")
				return
			}
			if validSubproject == nil {
				task.Subproject = nil
				updates["subproject"] = nil
			} else {
				task.Subproject = validSubproject
				updates["subproject"] = *validSubproject
			}
		}
		if body.DueDate != nil {
			task.DueDate = duePtr
			updates["due_date"] = duePtr
		}
		if body.Tags != nil {
			task.Tags = tagsJSON
			updates["tags"] = tagsJSON
		}

		if len(updates) > 0 {
			if err := h.DB.Model(&task).Updates(updates).Error; err != nil {
				respondError(c, http.StatusInternalServerError, "db error")
				return
			}

			// Log activity for bulk updates
			userID := c.GetString("user.subject")
			userName := c.GetString("user.name")
			userEmail := c.GetString("user.email")
			var user models.User
			h.DB.Select("avatar_url").First(&user, "id = ?", userID)
			userAvatar := ""
			if user.AvatarURL != nil {
				userAvatar = *user.AvatarURL
			}
			if userName == "" {
				userName = h.getUserName(userID)
			}

			if body.State != nil && task.State != oldTaskState {
				h.logTaskActivity(nil, task.ID, userID, userName, userEmail, userAvatar, models.TaskActivityTypeStateChanged, oldTaskState, task.State, "")
			}
			if body.Progress != nil && task.Progress != oldTaskProgress {
				h.logTaskActivity(nil, task.ID, userID, userName, userEmail, userAvatar, models.TaskActivityTypeProgressUpdated, fmt.Sprintf("%d%%", oldTaskProgress), fmt.Sprintf("%d%%", task.Progress), "")
			}
		}

		if body.Assignees != nil {
			if err := h.DB.Transaction(func(tx *gorm.DB) error {
				if err := tx.Where("task_id = ?", task.ID).Delete(&models.TaskAssignee{}).Error; err != nil {
					return err
				}
				for _, id := range body.Assignees {
					if m, ok := validAssignees[id]; ok {
						if err := tx.Create(&models.TaskAssignee{
							TaskID:     task.ID,
							UserID:     m.UserID,
							UserName:   m.Name,
							UserEmail:  m.Email,
							AssignedAt: time.Now(),
						}).Error; err != nil {
							return err
						}
					}
				}
				return nil
			}); err != nil {
				respondError(c, http.StatusInternalServerError, "could not update assignees")
				return
			}
		}

		if err := h.DB.Preload("Assignees").First(&task, task.ID).Error; err == nil {
			payload := h.toTaskPayload(task, nil, nil, nil)
			updated = append(updated, payload)
		}
	}

	for slug := range projectsTouched {
		if err := h.recalculateProjectVerticalStates(teamID, slug); err != nil {
			slog.Warn("failed to recalculate vertical states after bulk task update", "team_id", teamID, "project_slug", slug, "error", err)
		}
	}

	c.JSON(http.StatusOK, gin.H{"items": updated})
}

// ListTaskStates returns project-specific state presets (tag style) or defaults.
func (h *Handler) ListTaskStates(c *gin.Context) {
	teamID := c.GetString("team.id")
	slug := c.Param("slug")
	var states []models.TaskStatePreset
	if err := h.DB.Where("team_id = ? AND project_slug = ?", teamID, slug).Order("id ASC").Find(&states).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}
	if len(states) == 0 {
		states = defaultTaskStates
	}
	c.JSON(http.StatusOK, gin.H{"items": states})
}

// UpsertTaskStates replaces state presets for a project.
func (h *Handler) UpsertTaskStates(c *gin.Context) {
	slug := c.Param("slug")
	teamID := c.GetString("team.id")
	if _, ok := h.ensureProjectPermission(c, slug, true); !ok {
		return
	}
	var body struct {
		States []struct {
			Name  string `json:"name"`
			Color string `json:"color"`
		} `json:"states"`
	}
	if err := c.ShouldBindJSON(&body); err != nil || len(body.States) == 0 {
		respondError(c, http.StatusBadRequest, "invalid states payload")
		return
	}

	// Deduplicate by name
	seen := make(map[string]bool)
	newStates := make([]models.TaskStatePreset, 0, len(body.States))
	for _, s := range body.States {
		name := strings.TrimSpace(s.Name)
		if name == "" || seen[strings.ToLower(name)] {
			continue
		}
		color := strings.TrimSpace(s.Color)
		if color == "" {
			color = "slate"
		}
		seen[strings.ToLower(name)] = true
		newStates = append(newStates, models.TaskStatePreset{TeamID: teamID, ProjectSlug: slug, Name: name, Color: color})
	}
	if len(newStates) == 0 {
		respondError(c, http.StatusBadRequest, "no valid states")
		return
	}

	if err := h.DB.Transaction(func(tx *gorm.DB) error {
		if err := tx.Where("team_id = ? AND project_slug = ?", teamID, slug).Delete(&models.TaskStatePreset{}).Error; err != nil {
			return err
		}
		return tx.Create(&newStates).Error
	}); err != nil {
		respondError(c, http.StatusInternalServerError, "could not save states")
		return
	}

	c.JSON(http.StatusOK, gin.H{"items": newStates})
}

// ListTaskActivity returns activity logs and comments for a specific task with pagination.
func (h *Handler) ListTaskActivity(c *gin.Context) {
	projectSlug := c.Param("slug")
	teamID := c.GetString("team.id")
	numberStr := c.Param("number")
	number, err := strconv.ParseInt(numberStr, 10, 64)
	if err != nil {
		respondError(c, http.StatusBadRequest, "invalid number")
		return
	}

	limit, _ := strconv.Atoi(c.DefaultQuery("limit", "0"))
	offset, _ := strconv.Atoi(c.DefaultQuery("offset", "0"))

	var task models.Task
	if err := h.DB.First(&task, "project_slug = ? AND number = ? AND team_id = ?", projectSlug, number, teamID).Error; err != nil {
		respondError(c, http.StatusNotFound, "task not found")
		return
	}

	var total int64
	h.DB.Model(&models.TaskActivity{}).Where("task_id = ?", task.ID).Count(&total)

	var activities []models.TaskActivity
	query := h.DB.Where("task_id = ?", task.ID).Order("created_at DESC")
	if limit > 0 {
		query = query.Limit(limit).Offset(offset)
	}

	if err := query.Find(&activities).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}

	c.JSON(http.StatusOK, gin.H{
		"items": activities,
		"total": total,
	})
}

// AddTaskComment adds a new comment to a task.
func (h *Handler) AddTaskComment(c *gin.Context) {
	projectSlug := c.Param("slug")
	teamID := c.GetString("team.id")
	numberStr := c.Param("number")
	number, err := strconv.ParseInt(numberStr, 10, 64)
	if err != nil {
		respondError(c, http.StatusBadRequest, "invalid number")
		return
	}

	var body struct {
		Comment string `json:"comment"`
	}
	if err := c.ShouldBindJSON(&body); err != nil || strings.TrimSpace(body.Comment) == "" {
		respondError(c, http.StatusBadRequest, "invalid comment")
		return
	}

	var task models.Task
	if err := h.DB.First(&task, "project_slug = ? AND number = ? AND team_id = ?", projectSlug, number, teamID).Error; err != nil {
		respondError(c, http.StatusNotFound, "task not found")
		return
	}

	userID := c.GetString("user.subject")
	userName := c.GetString("user.name")
	userEmail := c.GetString("user.email")

	if userName == "" {
		userName = h.getUserName(userID)
	}

	// Fetch user for avatar
	var user models.User
	h.DB.Select("avatar_url").First(&user, "id = ?", userID)
	userAvatar := ""
	if user.AvatarURL != nil {
		userAvatar = *user.AvatarURL
	}

	cachedLinkPreviews, hasMissingLinkPreviews := h.resolveLinkPreviewsFromCache(c.Request.Context(), body.Comment)

	activity := models.TaskActivity{
		TaskID:       task.ID,
		UserID:       userID,
		UserName:     userName,
		UserEmail:    userEmail,
		UserAvatar:   userAvatar,
		Type:         models.TaskActivityTypeCommentAdded,
		CommentBody:  body.Comment,
		LinkPreviews: cachedLinkPreviews,
	}

	if err := h.DB.Create(&activity).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "could not add comment")
		return
	}

	// Notify for mentions and comments
	mentionNames := extractMentionNames(body.Comment)
	mentionedIDs := h.resolveMentionedUserIDs(teamID, mentionNames)

	// Fetch task assignees
	var assignees []models.TaskAssignee
	h.DB.Where("task_id = ?", task.ID).Find(&assignees)

	// Keep track of notified users to avoid duplicates
	notifiedUsers := make(map[string]struct{})
	for _, id := range mentionedIDs {
		notifiedUsers[id] = struct{}{}
	}

	// Create mention notifications
	h.createTaskMentionNotifications(task.ID, task.Number, mentionedIDs, userID, userName, task.Title, projectSlug)

	// Create comment notifications for assignees (if not already notified via mention)
	for _, assignee := range assignees {
		if _, notified := notifiedUsers[assignee.UserID]; !notified {
			h.createTaskNotification(task.ID, task.Number, assignee.UserID, userID, userName, task.Title, projectSlug, models.NotificationTypeTaskComment)
			notifiedUsers[assignee.UserID] = struct{}{}
		}
	}

	if hasMissingLinkPreviews {
		h.asyncEnrichTaskActivityLinkPreviews(activity.ID, body.Comment, activity.LinkPreviews)
	}

	c.JSON(http.StatusCreated, activity)
}

// GetTaskReflectionVideos returns reflection videos for sessions associated with the task.
func (h *Handler) GetTaskReflectionVideos(c *gin.Context) {
	projectSlug := c.Param("slug")
	teamID := c.GetString("team.id")
	numberStr := c.Param("number")
	number, err := strconv.ParseInt(numberStr, 10, 64)
	if err != nil {
		respondError(c, http.StatusBadRequest, "invalid number")
		return
	}

	var task models.Task
	if err := h.DB.First(&task, "project_slug = ? AND number = ? AND team_id = ?", projectSlug, number, teamID).Error; err != nil {
		respondError(c, http.StatusNotFound, "task not found")
		return
	}

	var sessionIDs []uuid.UUID
	h.DB.Model(&models.SessionTask{}).Where("task_id = ?", task.ID).Pluck("session_id", &sessionIDs)

	if len(sessionIDs) == 0 {
		c.JSON(http.StatusOK, gin.H{"items": []interface{}{}})
		return
	}

	type ReflectionWithVideo struct {
		SessionID uuid.UUID `json:"sessionId"`
		VideoID   string    `json:"videoId"`
		CreatedAt time.Time `json:"createdAt"`
	}

	var reflections []ReflectionWithVideo
	h.DB.Table("session_reflections").
		Select("session_id, video_id, created_at").
		Where("session_id IN ? AND video_id IS NOT NULL", sessionIDs).
		Find(&reflections)

	if len(reflections) == 0 {
		c.JSON(http.StatusOK, gin.H{"items": []interface{}{}})
		return
	}

	videoIDs := make([]string, 0, len(reflections))
	reflectionMap := make(map[string]ReflectionWithVideo)
	for _, r := range reflections {
		videoIDs = append(videoIDs, r.VideoID)
		reflectionMap[r.VideoID] = r
	}

	var videos []models.Video
	if err := h.DB.Where("id IN ?", videoIDs).Find(&videos).Error; err != nil {
		respondError(c, http.StatusInternalServerError, "db error")
		return
	}

	type VideoItem struct {
		ID           string    `json:"id"`
		Title        string    `json:"title"`
		CreatedAt    time.Time `json:"createdAt"`
		ProjectSlug  string    `json:"projectSlug"`
		ThumbnailURL string    `json:"thumbnailUrl"`
	}

	items := make([]VideoItem, 0, len(videos))
	for _, v := range videos {
		date := v.CreatedAt
		if r, ok := reflectionMap[v.ID]; ok {
			date = r.CreatedAt
		}
		items = append(items, VideoItem{
			ID:          v.ID,
			Title:       v.Title,
			CreatedAt:   date,
			ProjectSlug: v.ProjectSlug,
			ThumbnailURL: func() string {
				if v.ThumbnailURL != nil && *v.ThumbnailURL != "" {
					return *v.ThumbnailURL
				}
				return h.apiURL("/videos/" + v.ID + "/thumbnail")
			}(),
		})
	}

	// Sort by date descending
	sort.Slice(items, func(i, j int) bool {
		return items[i].CreatedAt.After(items[j].CreatedAt)
	})

	c.JSON(http.StatusOK, gin.H{"items": items})
}
