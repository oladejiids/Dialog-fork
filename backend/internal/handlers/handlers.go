package handlers

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/buckets"
	"github.com/IDS-Company/Ascents-Dialog/backend/internal/config"
	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/IDS-Company/Ascents-Dialog/backend/internal/services"
	"github.com/IDS-Company/Ascents-Dialog/backend/internal/tcache"
	"github.com/IDS-Company/Ascents-Dialog/backend/internal/workers"
	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"gorm.io/gorm"
)

type Handler struct {
	DB                  *gorm.DB
	ThumbCache          *tcache.Cache
	Store               buckets.ObjectStore
	ThumbMaxAge         string
	StorageLimit        int64
	VideosLimit         int64
	VideoWorker         *workers.VideoWorker
	DurationWorker      *workers.DurationWorker
	APIBasePath         string
	LiveKit             *services.LiveKitService
	ActivityService     *services.ActivityService
	RedisLockService    *services.RedisLockService
	LinkPreviewService  *services.LinkPreviewService
	LinkPreviewsEnabled bool

	// Throttling for transcription agent dispatches
	DispatchMu        sync.Mutex
	PendingDispatches map[string]time.Time

	// Test hooks for LiveKit side effects in recording flows.
	LiveKitStartRecordingFn func(roomName string, recordingType string, callID string, teamID string, videoID string) (string, error)
	LiveKitStopRecordingFn  func(egressID string) error
	LiveKitPublishDataFn    func(room string, data []byte) error

	DiscordGateway *discordGatewayRuntime
}

func New(db *gorm.DB) *Handler {
	h := &Handler{DB: db, APIBasePath: config.APIBasePath()}
	// Defaults: local storage at ./data and 32MB cache with 5m TTL
	maxBytes := 32 * 1024 * 1024
	if v := strings.TrimSpace(os.Getenv("THUMBNAIL_CACHE_MAX_BYTES")); v != "" {
		if n, err := strconv.Atoi(v); err == nil && n > 0 {
			maxBytes = n
		}
	}
	ttl := 5 * time.Minute
	if v := strings.TrimSpace(os.Getenv("THUMBNAIL_CACHE_TTL")); v != "" {
		if d, err := time.ParseDuration(v); err == nil {
			ttl = d
		}
	}
	h.ThumbMaxAge = strings.TrimSpace(os.Getenv("THUMBNAIL_CACHE_CONTROL"))
	if h.ThumbMaxAge == "" {
		h.ThumbMaxAge = "public, max-age=300"
	}
	h.ThumbCache = tcache.New(maxBytes, ttl)

	// Quota defaults (per-team). Override with STORAGE_BYTES_LIMIT / VIDEOS_LIMIT.
	// Tiered per-team quotas are planned; until then these defaults apply to all teams.
	h.StorageLimit = 107374182400 // 100GB
	if v := strings.TrimSpace(os.Getenv("STORAGE_BYTES_LIMIT")); v != "" {
		if n, err := strconv.ParseInt(v, 10, 64); err == nil && n > 0 {
			h.StorageLimit = n
		}
	}
	h.VideosLimit = 10000
	if v := strings.TrimSpace(os.Getenv("VIDEOS_LIMIT")); v != "" {
		if n, err := strconv.ParseInt(v, 10, 64); err == nil && n > 0 {
			h.VideosLimit = n
		}
	}

	h.Store = buckets.NewFromEnv()
	h.VideoWorker = workers.NewVideoWorker(db, h.Store)

	lkService, err := services.NewLiveKitService()
	if err != nil {
		panic(fmt.Sprintf("Failed to initialize LiveKit service: %v", err))
	}
	h.LiveKit = lkService

	h.ActivityService = services.NewActivityService(db)

	h.LinkPreviewsEnabled = !strings.EqualFold(strings.TrimSpace(os.Getenv("LINK_PREVIEWS_ENABLED")), "false")
	if h.LinkPreviewsEnabled {
		h.LinkPreviewService = services.NewLinkPreviewService(db, nil)
	}

	// Initialize Redis lock service (optional - fails gracefully if Redis unavailable)
	redisLockService, err := services.NewRedisLockService()
	if err != nil {
		slog.Warn("Failed to initialize Redis lock service, falling back to database locks", "error", err)
		h.RedisLockService = nil
	} else {
		h.RedisLockService = redisLockService
	}

	// Initialize and start duration calculation worker
	h.DurationWorker = workers.NewDurationWorker(h.ActivityService, 2) // 2 concurrent workers
	h.DurationWorker.Start()

	h.PendingDispatches = make(map[string]time.Time)
	h.startDiscordGatewayRuntime()

	// Accountability Dashboard threshold-alert ticker. Uses
	// context.Background since handler lifetime matches the process; the
	// job exits when the goroutine is reaped on shutdown.
	h.StartComplianceAlertJob(context.Background())

	return h
}

func (h *Handler) apiURL(path string) string {
	return config.JoinAPIPath(h.APIBasePath, path)
}

func respondError(c *gin.Context, code int, msg string) {
	c.JSON(code, gin.H{"error": gin.H{"code": http.StatusText(code), "message": msg}})
}

func parseLimit(c *gin.Context, def, max int) int {
	s := c.Query("limit")
	if s == "" {
		return def
	}
	n, err := strconv.Atoi(s)
	if err != nil || n <= 0 {
		return def
	}
	if n > max {
		return max
	}
	return n
}

func parseOffset(c *gin.Context) int {
	s := c.Query("offset")
	if s == "" {
		return 0
	}
	n, err := strconv.Atoi(s)
	if err != nil || n < 0 {
		return 0
	}
	return n
}

func parseTime(c *gin.Context, key string) *time.Time {
	v := strings.TrimSpace(c.Query(key))
	if v == "" {
		return nil
	}
	t, err := time.Parse(time.RFC3339, v)
	if err != nil {
		return nil
	}
	return &t
}

func slugify(s string) string {
	s = strings.TrimSpace(strings.ToLower(s))
	s = strings.ReplaceAll(s, " ", "-")
	// keep only [a-z0-9-]
	out := make([]rune, 0, len(s))
	for _, r := range s {
		switch {
		case r >= 'a' && r <= 'z', r >= '0' && r <= '9', r == '-':
			out = append(out, r)
		default:
			// skip
		}
	}
	return strings.Trim(strings.ReplaceAll(string(out), "--", "-"), "-")
}

// currentUserID mocks extracting the user id from auth; replace with real auth.
func currentUserID(c *gin.Context) string {
	if v, ok := c.Get("user.subject"); ok {
		if s, ok2 := v.(string); ok2 && s != "" {
			return s
		}
	}
	return "00000000-0000-0000-0000-000000000000"
}

func (h *Handler) ensureProjectPermission(c *gin.Context, slug string, requireOwner bool) (*models.Project, bool) {
	teamID := c.GetString("team.id")
	userID := c.GetString("user.subject")
	if userID == "" {
		respondError(c, http.StatusUnauthorized, "missing user")
		return nil, false
	}

	var project models.Project
	if err := h.DB.First(&project, "slug = ? AND team_id = ?", slug, teamID).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			respondError(c, http.StatusNotFound, "project not found")
		} else {
			respondError(c, http.StatusInternalServerError, "db error")
		}
		return nil, false
	}

	// Check if user is super admin - they have all permissions
	if config.IsSuperAdmin(userID) {
		return &project, true
	}

	var member models.ProjectMember
	if err := h.DB.Select("role").First(&member, "team_id = ? AND project_slug = ? AND user_id = ?", teamID, slug, userID).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			respondError(c, http.StatusForbidden, "not a project member")
		} else {
			respondError(c, http.StatusInternalServerError, "permission check failed")
		}
		return nil, false
	}

	if requireOwner && !strings.EqualFold(member.Role, "owner") {
		respondError(c, http.StatusForbidden, "owner role required")
		return nil, false
	}

	return &project, true
}

func (h *Handler) ensureVideoPermission(c *gin.Context, videoID string, requireOwner bool) (*models.Video, bool) {
	teamID := c.GetString("team.id")
	var video models.Video
	if err := h.DB.First(&video, "id = ? AND team_id = ?", videoID, teamID).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			respondError(c, http.StatusNotFound, "video not found")
		} else {
			respondError(c, http.StatusInternalServerError, "db error")
		}
		return nil, false
	}

	// All team members can access videos (for viewing, streaming, etc.)
	// Project membership is only required for owner-level operations
	if requireOwner {
		if strings.TrimSpace(video.ProjectSlug) != "" {
			if _, ok := h.ensureProjectPermission(c, video.ProjectSlug, true); !ok {
				return nil, false
			}
		} else {
			respondError(c, http.StatusForbidden, "owner role required")
			return nil, false
		}
	}

	return &video, true
}

// ensureVideoWritePermission checks if the user has write access to a video (requires project membership, but not owner role)
func (h *Handler) ensureVideoWritePermission(c *gin.Context, videoID string) (*models.Video, bool) {
	teamID := c.GetString("team.id")
	var video models.Video
	if err := h.DB.First(&video, "id = ? AND team_id = ?", videoID, teamID).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			respondError(c, http.StatusNotFound, "video not found")
		} else {
			respondError(c, http.StatusInternalServerError, "db error")
		}
		return nil, false
	}

	// Write operations require project membership (but not owner role)
	if strings.TrimSpace(video.ProjectSlug) != "" {
		if _, ok := h.ensureProjectPermission(c, video.ProjectSlug, false); !ok {
			return nil, false
		}
	}

	return &video, true
}

func (h *Handler) getUserProjectRole(c *gin.Context, slug string) (string, error) {
	teamID := c.GetString("team.id")
	if teamID == "" {
		return "", errors.New("team not set")
	}

	userID := c.GetString("user.subject")
	if userID == "" {
		return "", errors.New("missing user")
	}

	if config.IsSuperAdmin(userID) {
		return "owner", nil
	}

	var member models.ProjectMember
	if err := h.DB.Select("role").First(&member, "team_id = ? AND project_slug = ? AND user_id = ?", teamID, slug, userID).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return "", errors.New("not a project member")
		}
		return "", err
	}

	return strings.ToLower(member.Role), nil
}

// getUserAccessibleProjectSlugs returns the list of project slugs the current user can access within the active team.
// It also returns a boolean indicating if the user has unrestricted access (Super Admin or Team Owner).
func (h *Handler) getUserAccessibleProjectSlugs(c *gin.Context) ([]string, bool, error) {
	uid := currentUserID(c)
	teamID := c.GetString("team.id")
	if teamID == "" {
		return nil, false, errors.New("team not set")
	}

	// Check if user is a team owner
	var teamMember models.TeamMember
	isTeamOwner := h.DB.Where("team_id = ? AND user_id = ? AND role = ?", teamID, uid, "owner").First(&teamMember).Error == nil

	// Super admin or team owner sees all projects in the team
	if config.IsSuperAdmin(uid) || isTeamOwner {
		var slugs []string
		if err := h.DB.Model(&models.Project{}).Where("team_id = ?", teamID).Pluck("slug", &slugs).Error; err != nil {
			return nil, false, err
		}
		return slugs, true, nil
	}

	// Regular users: Get project slugs where user is a member
	var memberSlugs []string
	if err := h.DB.Model(&models.ProjectMember{}).
		Where("team_id = ? AND user_id = ?", teamID, uid).
		Pluck("project_slug", &memberSlugs).Error; err != nil {
		return nil, false, err
	}

	// Filter slugs to only those that exist in the current team
	if len(memberSlugs) > 0 {
		var teamSlugs []string
		if err := h.DB.Model(&models.Project{}).
			Where("slug IN ? AND team_id = ?", memberSlugs, teamID).
			Pluck("slug", &teamSlugs).Error; err != nil {
			return nil, false, err
		}
		return teamSlugs, false, nil
	}

	return []string{}, false, nil
}

func extractUUID(s string) (uuid.UUID, error) {
	return uuid.Parse(s)
}

func (h *Handler) startLiveKitRecording(roomName string, recordingType string, callID string, teamID string, videoID string) (string, error) {
	if h.LiveKitStartRecordingFn != nil {
		return h.LiveKitStartRecordingFn(roomName, recordingType, callID, teamID, videoID)
	}
	if h.LiveKit == nil {
		return "", errors.New("LiveKit service not configured")
	}
	return h.LiveKit.StartRecording(roomName, recordingType, callID, teamID, videoID)
}

func (h *Handler) stopLiveKitRecording(egressID string) error {
	if h.LiveKitStopRecordingFn != nil {
		return h.LiveKitStopRecordingFn(egressID)
	}
	if h.LiveKit == nil {
		return errors.New("LiveKit service not configured")
	}
	return h.LiveKit.StopRecording(egressID)
}

func (h *Handler) publishLiveKitData(room string, data []byte) error {
	if h.LiveKitPublishDataFn != nil {
		return h.LiveKitPublishDataFn(room, data)
	}
	if h.LiveKit == nil {
		return errors.New("LiveKit service not configured")
	}
	return h.LiveKit.PublishData(room, data)
}

func (h *Handler) logTaskActivity(tx *gorm.DB, taskID uint, userID, userName, userEmail, userAvatar string, activityType models.TaskActivityType, oldValue, newValue, comment string) error {
	activity := models.TaskActivity{
		TaskID:      taskID,
		UserID:      userID,
		UserName:    userName,
		UserEmail:   userEmail,
		UserAvatar:  userAvatar,
		Type:        activityType,
		OldValue:    oldValue,
		NewValue:    newValue,
		CommentBody: comment,
	}
	if tx != nil {
		return tx.Create(&activity).Error
	}
	return h.DB.Create(&activity).Error
}
