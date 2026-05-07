package router

import (
	"log"
	"net/http"
	"os"

	"log/slog"
	"time"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/auth"
	"github.com/IDS-Company/Ascents-Dialog/backend/internal/config"
	"github.com/IDS-Company/Ascents-Dialog/backend/internal/handlers"
	"github.com/IDS-Company/Ascents-Dialog/backend/internal/middleware"
	"github.com/gin-contrib/cors"
	"github.com/gin-gonic/gin"
	"gorm.io/gorm"

	_ "github.com/IDS-Company/Ascents-Dialog/backend/docs" // swag init generates docs.go in this package
	swaggerFiles "github.com/swaggo/files"
	ginSwagger "github.com/swaggo/gin-swagger"
)

// New creates a Gin engine with all routes registered.
func New(db *gorm.DB) *gin.Engine {
	r := gin.New()
	r.Use(gin.Recovery())

	// Get CORS origins using utility function
	corsOrigins := config.GetCORSOrigins()

	r.Use(cors.New(cors.Config{
		AllowOrigins:     corsOrigins,
		AllowMethods:     []string{"GET", "POST", "PUT", "DELETE", "OPTIONS", "PATCH"},
		AllowHeaders:     []string{"Origin", "Content-Type", "Authorization", "X-Requested-With"},
		AllowCredentials: true,
		MaxAge:           12 * 3600, // 12 hours
	}))
	r.Use(func(c *gin.Context) {
		start := time.Now()
		c.Next()
		dur := time.Since(start)

		// Skip logging health check requests (Docker healthcheck hits this frequently)
		if c.Request.URL.Path == config.APIBasePath()+"/health" {
			return
		}

		slog.Info("http",
			"method", c.Request.Method,
			"path", c.Request.URL.Path,
			"status", c.Writer.Status(),
			"dur", dur.String(),
			"ip", c.ClientIP(),
		)
	})

	apiBase := config.APIBasePath()
	api := r.Group(apiBase)
	h := handlers.New(db)
	h.APIBasePath = apiBase

	// Public metadata responder for external crawlers.
	r.GET("/share/:id", h.ShareMeta)
	r.HEAD("/share/:id", h.ShareMeta)

	// Health check endpoint (no auth required)
	api.GET("/health", HealthCheck)
	api.GET("/integrations/discord/install/callback", h.DiscordInstallCallback)
	api.GET("/integrations/discord/link/callback", h.DiscordLinkCallback)

	// Swagger docs under /api/v1
	api.GET("/swagger/*any", ginSwagger.WrapHandler(swaggerFiles.Handler))

	// Auth (Hanko-based; no legacy token exchange)

	// Initialize Hanko validator from env
	hankoURL := os.Getenv("HANKO_API_URL")
	var validator auth.SessionValidator
	if hankoURL != "" {
		validator = auth.NewHankoSessionValidator(hankoURL)
	} else {
		log.Fatalf("HANKO_API_URL not set; cannot start")
	}

	// Protected routes accept either API key OR Hanko cookie
	protected := api.Group("")
	protected.Use(middleware.OrAuthMiddleware(validator, db))
	protected.Use(TeamScopeMiddleware(db, apiBase))
	protected.Use(ActivityTrackingMiddleware(db)) // Track user activity on all authenticated requests

	// Me
	protected.GET("/auth/me", h.Me)
	protected.GET("/users/me", h.Me) // Alias for frontend compatibility
	protected.POST("/users/search", h.SearchUsers)
	protected.GET("/me/locations", h.ListMyLocations)
	protected.GET("/calls/meeting-code", h.GenerateMeetingCode)
	protected.POST("/auth/logout", func(c *gin.Context) { c.Status(http.StatusNoContent) })
	protected.POST("/auth/complete-signup", h.CompleteSignup)
	protected.GET("/me/quota", h.Quota)
	protected.GET("/me/projects", h.MyProjects)
	protected.GET("/me/activity-heatmap", h.ActivityHeatmap)
	protected.POST("/me/start-day", h.StartMyDay)
	protected.POST("/me/end-day", h.EndMyDay)
	protected.GET("/me/day-stats", h.GetMyDayStats)
	protected.DELETE("/me/day-activity", h.WipeDayActivity)
	protected.GET("/me/team-tracking", h.GetTeamActivityTracking)

	// Projects
	protected.GET("/projects", h.ListProjects)
	protected.POST("/projects", h.CreateProject)
	protected.GET("/projects/:slug", h.GetProject)
	protected.GET("/projects/:slug/info", h.GetProjectInfo)
	protected.PATCH("/projects/:slug", h.UpdateProject)
	protected.DELETE("/projects/:slug", h.DeleteProject)
	// Project thumbnails
	protected.POST("/projects/:slug/thumbnail", h.UploadProjectThumbnail)
	protected.GET("/projects/:slug/thumbnail", h.GetProjectThumbnail)
	// Tasks
	protected.GET("/tasks", h.ListTasks)
	protected.POST("/tasks", h.CreateTask)
	protected.PATCH("/tasks/bulk", h.BulkUpdateTasks)
	protected.GET("/projects/:slug/tasks", h.ListProjectTasks)
	protected.GET("/projects/:slug/tasks/:number", h.GetTaskByNumber)
	protected.PATCH("/projects/:slug/tasks/:number", h.UpdateTaskByNumber)
	protected.DELETE("/projects/:slug/tasks/:number", h.DeleteTaskByNumber)
	protected.GET("/projects/:slug/tasks/:number/activity", h.ListTaskActivity)
	protected.GET("/projects/:slug/tasks/:number/reflection-videos", h.GetTaskReflectionVideos)
	protected.POST("/projects/:slug/tasks/:number/comments", h.AddTaskComment)
	protected.GET("/projects/:slug/tasks/states", h.ListTaskStates)
	protected.PUT("/projects/:slug/tasks/states", h.UpsertTaskStates)
	// Project spec workspace
	protected.GET("/projects/:slug/spec", h.GetProjectSpec)
	protected.PUT("/projects/:slug/spec", h.UpsertProjectSpec)
	protected.GET("/projects/:slug/spec/versions", h.ListProjectSpecVersions)
	protected.POST("/projects/:slug/spec/versions/:versionId/restore", h.RestoreProjectSpecVersion)
	protected.GET("/projects/:slug/milestones", h.ListProjectMilestones)
	protected.PUT("/projects/:slug/milestones", h.UpsertProjectMilestones)
	protected.GET("/projects/:slug/workstreams", h.ListProjectWorkstreams)
	protected.PUT("/projects/:slug/workstreams", h.UpsertProjectWorkstreams)
	protected.POST("/projects/progress-snapshots", h.GetProjectProgressSnapshots)
	protected.POST("/projects/:slug/vertical-states/confirm", h.ConfirmProjectVerticalState)
	protected.GET("/projects/:slug/vertical-states/history", h.ListProjectVerticalStateHistory)

	// Project members
	protected.GET("/projects/:slug/members", h.ListMembers)
	protected.POST("/projects/:slug/members", h.AddMembers)
	protected.DELETE("/projects/:slug/members/:userId", h.RemoveMember)
	protected.POST("/projects/:slug/join", h.JoinProject)
	protected.POST("/projects/:slug/leave", h.LeaveProject)
	protected.POST("/projects/:slug/transfer-ownership", h.TransferOwnership)

	// Teams
	protected.GET("/teams", h.ListMyTeams)
	protected.POST("/teams", h.CreateTeam)
	protected.PATCH("/teams/:teamId", h.UpdateTeam)
	protected.POST("/teams/:teamId/logo", h.UploadTeamLogo)
	protected.GET("/teams/:teamId/logo", h.GetTeamLogo)
	protected.DELETE("/teams/:teamId", h.DeleteTeam)
	protected.POST("/teams/:teamId/members", h.InviteTeamMembers)
	protected.DELETE("/teams/:teamId/members/:userId", h.RemoveTeamMember)
	protected.PATCH("/teams/:teamId/members/:userId/role", h.UpdateTeamMemberRole)
	protected.POST("/teams/switch", h.SwitchTeam)
	protected.GET("/teams/info/:code", h.GetTeamInfoByCode)
	protected.GET("/teams/invitecode/:teamId", h.GenerateInviteCode)
	protected.POST("/teams/join/:code", h.JoinTeam)
	protected.GET("/teams/:teamId/members", h.ListTeamMembers)
	protected.PATCH("/teams/:teamId/members/:userId/work-mode", h.UpdateTeamMemberWorkMode)
	protected.PATCH("/teams/:teamId/members/:userId/compensation", h.PatchTeamMemberCompensation)
	protected.GET("/teams/:teamId/compensation/settings", h.GetTeamCompensationSettings)
	protected.PATCH("/teams/:teamId/compensation/settings", h.PatchTeamCompensationSettings)
	protected.GET("/teams/:teamId/compensation/weekly", h.GetWeeklyCompensation)
	protected.PATCH("/teams/:teamId/compensation/weekly/decision", h.PatchCompensationCycleDecision)
	protected.POST("/teams/:teamId/compensation/weekly/approve", h.ApproveCompensationCycle)
	protected.GET("/teams/:teamId/invoices", h.ListCompensationInvoices)
	protected.GET("/teams/:teamId/invoices/:invoiceId/export", h.ExportCompensationInvoice)
	protected.POST("/teams/:teamId/invoices/:invoiceId/accept", h.AcceptCompensationInvoice)
	protected.GET("/teams/:teamId/compensation/weekly/financial-report", h.ExportCycleFinancialReport)
	protected.GET("/teams/:teamId/compensation/project-deliverables", h.GetProjectTierDeliverables)
	protected.POST("/teams/:teamId/compensation/project-deliverables", h.UpsertProjectTierDeliverable)
	protected.GET("/teams/:teamId/compensation/rescope-logs", h.ListTierRescopeLogs)
	protected.POST("/teams/:teamId/compensation/rescope-logs", h.CreateTierRescopeLog)

	// Accountability Dashboard
	protected.GET("/teams/:teamId/dashboard", h.GetDashboardOverview)
	protected.GET("/teams/:teamId/dashboard/payments", h.GetDashboardPayments)
	protected.GET("/teams/:teamId/dashboard/scorecards", h.GetDashboardScorecards)
	protected.PATCH("/teams/:teamId/dashboard/scorecards/:userId/comm", h.PatchScorecardComm)
	protected.PATCH("/projects/:slug/lead", h.PatchProjectLead)
	protected.PATCH("/me/billing-profile", h.PatchUserBillingProfile)
	protected.GET("/me/billing-profile", h.GetUserBillingProfile)
	protected.PATCH("/teams/:teamId/billing-profile", h.PatchTeamBillingProfile)
	protected.GET("/teams/:teamId/billing-profile", h.GetTeamBillingProfile)
	// Leave tracker
	protected.GET("/me/leave", h.ListMyLeave)
	protected.POST("/me/leave", h.CreateMyLeave)
	protected.PATCH("/me/leave/:id", h.PatchMyLeave)
	protected.GET("/teams/:teamId/leave", h.ListTeamLeave)
	protected.PATCH("/teams/:teamId/leave/:id/decision", h.PatchTeamLeaveDecision)
	// Dashboard registers (Wave 4)
	protected.GET("/teams/:teamId/risks", h.ListRiskLogs)
	protected.POST("/teams/:teamId/risks", h.CreateRiskLog)
	protected.PATCH("/teams/:teamId/risks/:id", h.PatchRiskLog)
	protected.DELETE("/teams/:teamId/risks/:id", h.DeleteRiskLog)
	protected.GET("/teams/:teamId/tools", h.ListToolSubscriptions)
	protected.POST("/teams/:teamId/tools", h.CreateToolSubscription)
	protected.PATCH("/teams/:teamId/tools/:id", h.PatchToolSubscription)
	protected.DELETE("/teams/:teamId/tools/:id", h.DeleteToolSubscription)
	protected.GET("/teams/:teamId/contracts", h.ListContracts)
	protected.POST("/teams/:teamId/contracts", h.CreateContract)
	protected.PATCH("/teams/:teamId/contracts/:id", h.PatchContract)
	protected.DELETE("/teams/:teamId/contracts/:id", h.DeleteContract)
	protected.GET("/teams/:teamId/dashboard/export.xlsx", h.GetDashboardExportXLSX)

	protected.GET("/teams/:teamId/reports/weekly", h.GetWeeklyReport)
	protected.GET("/teams/:teamId/reports/weekly/history", h.GetWeeklyReportHistory)
	protected.GET("/teams/:teamId/reports/weekly/export", h.ExportWeeklyReport)
	protected.GET("/teams/:teamId/reflections/review-queue", h.GetReflectionReviewQueue)
	protected.GET("/teams/:teamId/activity", h.GetTeamActivity)
	protected.GET("/users/:userId/activity", h.GetUserActivityDetail)
	protected.GET("/users/:userId/reflection-days", h.GetUserReflectionDays)
	protected.GET("/users/:userId/stats", h.GetUserStats)

	// Videos
	protected.GET("/projects/:slug/videos", h.ListProjectVideos)
	protected.GET("/videos", h.ListVideos)
	protected.POST("/videos", h.CreateVideo)
	protected.GET("/videos/:id", h.GetVideo)
	protected.PATCH("/videos/:id", h.UpdateVideo)
	protected.PATCH("/videos/:id/move", h.MoveVideo)
	protected.DELETE("/videos/:id", h.DeleteVideo)

	// Time Tracking Sessions
	protected.POST("/sessions/start", h.StartSession)
	protected.POST("/sessions/:id/pause", h.PauseSession)
	protected.POST("/sessions/:id/resume", h.ResumeSession)
	protected.PATCH("/sessions/:id/update", h.UpdateSession)
	protected.POST("/sessions/:id/end", h.EndSession)
	protected.POST("/sessions/:id/reflect", h.ReflectSession)
	protected.POST("/sessions/:id/cancel-reflection", h.CancelPendingReflection)
	protected.POST("/sessions/:id/review", h.ReviewSession)
	// Reflection video tasks
	protected.GET("/videos/:id/reflection-tasks", h.GetReflectionTasks)
	protected.POST("/videos/:id/reflection-tasks", h.AddReflectionTask)
	protected.PATCH("/videos/:id/reflection-tasks/:taskId", h.UpdateReflectionTask)
	protected.DELETE("/videos/:id/reflection-tasks/:taskId", h.UnlinkReflectionTask)
	// Video share links
	protected.POST("/videos/:id/sharelinks", h.CreateVideoShare)
	protected.GET("/videos/:id/sharelinks", h.ListVideoShares)

	// Revoke share link
	protected.DELETE("/sharelinks/:id", h.RevokeShare)

	// Uploads
	protected.POST("/videos/:id/uploads/multipart/initiate", h.InitiateMultipart)
	protected.POST("/videos/:id/uploads/multipart/parts", h.MultipartParts)
	protected.POST("/videos/:id/uploads/multipart/complete", h.CompleteMultipart)
	protected.POST("/videos/:id/uploads/multipart/abort", h.AbortMultipart)
	protected.PUT("/uploads/parts/:uploadId/:partNumber", h.UploadPart)
	protected.GET("/uploads/parts/:uploadId/:partNumber", h.GetPart)
	// Files / attachments
	protected.POST("/files", h.CreateFile)
	protected.GET("/files", h.ListFiles)
	protected.GET("/files/:id", h.GetFile)
	protected.DELETE("/files/:id", h.DeleteFile)
	protected.GET("/files/:id/links", h.GetFileLinks)
	protected.GET("/files/:id/download", h.DownloadFile)
	protected.GET("/files/:id/preview", h.PreviewFile)
	protected.POST("/files/:id/uploads/multipart/initiate", h.InitiateFileMultipart)
	protected.POST("/files/:id/uploads/multipart/parts", h.FileMultipartParts)
	protected.POST("/files/:id/uploads/multipart/complete", h.CompleteFileMultipart)
	protected.POST("/files/:id/uploads/multipart/abort", h.AbortFileMultipart)
	protected.POST("/contexts/:type/:id/files", h.AddContextFiles)
	protected.GET("/contexts/:type/:id/files", h.ListContextFiles)
	protected.DELETE("/contexts/:type/:id/files/:fileId", h.RemoveContextFile)

	// Status
	protected.GET("/videos/:id/status", h.VideoStatus)

	// Streaming and download (protected)
	protected.GET("/videos/:id/stream", h.StreamVideo)
	protected.HEAD("/videos/:id/stream", h.StreamVideo)
	protected.GET("/videos/:id/stream/:quality", h.StreamVideo)
	protected.HEAD("/videos/:id/stream/:quality", h.StreamVideo)
	protected.GET("/videos/:id/stream/cmaf/*asset", h.StreamAdaptiveAsset)
	protected.HEAD("/videos/:id/stream/cmaf/*asset", h.StreamAdaptiveAsset)
	protected.GET("/videos/:id/download", h.DownloadVideo)
	protected.GET("/videos/:id/download/:quality", h.DownloadVideo)
	protected.GET("/videos/:id/thumbnail", h.Thumbnail)

	// Interactions
	protected.POST("/videos/:id/views", h.RegisterView)
	protected.GET("/videos/:id/watch-segments", h.ListWatchSegments)
	protected.POST("/videos/:id/watch-segments", h.TrackWatchSegments)
	protected.POST("/videos/:id/watch-session", h.TrackSession)

	// Comments
	protected.GET("/videos/:id/comments", h.ListComments)
	protected.POST("/videos/:id/comments", h.AddComment)
	protected.DELETE("/videos/:id/comments/:commentId", h.DeleteComment)

	// Captions
	protected.GET("/videos/:id/captions", h.ListCaptions)
	protected.GET("/videos/:id/captions/:trackId/file", h.GetCaptionFile)

	// Transcript
	protected.GET("/videos/:id/transcript", h.GetTranscript)

	// Notifications
	protected.GET("/notifications", h.ListNotifications)
	protected.GET("/notifications/unread-count", h.GetUnreadCount)
	protected.PATCH("/notifications/:id/read", h.MarkNotificationRead)
	protected.PATCH("/notifications/:id/unread", h.MarkNotificationUnread)
	protected.POST("/notifications/read-all", h.MarkAllNotificationsRead)

	// Home dashboard
	protected.GET("/home/presence", h.GetHomePresence)
	protected.GET("/home/pulse", h.GetHomePulse)
	protected.GET("/home/reflections", h.GetHomeReflections)
	protected.GET("/home/meetings", h.GetHomeMeetings)
	protected.GET("/home/activities", h.GetHomeActivities)

	// Broadcasts
	protected.GET("/broadcasts", h.ListBroadcasts)
	protected.POST("/broadcasts", h.CreateBroadcast)
	protected.GET("/broadcasts/:id", h.GetBroadcast)
	protected.POST("/broadcasts/:id/replies", h.AddBroadcastReply)
	protected.PATCH("/broadcasts/:id/close", h.CloseBroadcast)

	// Discord integration (account linking + server install)
	protected.GET("/integrations/discord/install/url", h.DiscordInstallURL)
	protected.GET("/integrations/discord/link/url", h.DiscordLinkURL)
	protected.POST("/integrations/discord/link/start", h.DiscordLinkStart)
	protected.GET("/integrations/discord/link/status", h.DiscordLinkStatus)
	protected.GET("/integrations/discord/status", h.DiscordIntegrationStatus)
	protected.DELETE("/integrations/discord/link", h.DiscordLinkDelete)
	protected.POST("/integrations/discord/connect", h.DiscordConnectTeam)
	protected.GET("/integrations/discord/time-converter/settings", h.DiscordTimeConverterGetSettings)
	protected.PATCH("/integrations/discord/time-converter/settings", h.DiscordTimeConverterPatchSettings)
	protected.GET("/integrations/discord/time-converter/me", h.DiscordTimeConverterGetMe)
	protected.PATCH("/integrations/discord/time-converter/me", h.DiscordTimeConverterPatchMe)
	protected.DELETE("/integrations/discord/time-converter/me", h.DiscordTimeConverterDeleteMe)

	// API Keys management
	protected.POST("/api-keys", h.CreateAPIKey)
	protected.GET("/api-keys", h.ListAPIKeys)
	protected.DELETE("/api-keys/:id", h.DeleteAPIKey)
	protected.GET("/api-keys/:id/logs", h.GetAPIKeyLogs)

	// Link previews
	protected.POST("/link-previews/resolve", h.ResolveLinkPreviews)

	// Public share links (no auth required)
	api.GET("/share/:id/info", h.ShareGetInfo)
	api.GET("/share/:id/video", h.ShareGetVideo)
	api.GET("/share/:id/video/captions", h.ShareGetCaptions)
	api.GET("/share/:id/video/captions/:trackId/file", h.ShareGetCaptionFile)
	api.GET("/share/:id/video/transcript", h.ShareGetTranscript)
	api.GET("/share/:id/video/comments", h.ShareGetComments)
	api.GET("/share/:id/video/thumbnail", h.ShareVideoThumbnail)
	api.GET("/share/:id/video/stream", h.ShareVideoStream)
	api.HEAD("/share/:id/video/stream", h.ShareVideoStream)
	api.GET("/share/:id/video/stream/cmaf/*asset", h.ShareVideoStreamCMAF)
	api.HEAD("/share/:id/video/stream/cmaf/*asset", h.ShareVideoStreamCMAF)
	api.GET("/share/:id/video/download", h.ShareVideoDownload)
	// Anonymous watch tracking via share links
	api.POST("/share/:id/watch-segments", h.ShareTrackWatchSegments)
	api.POST("/share/:id/watch-session", h.ShareTrackSession)
	api.GET("/share/:id/files/:fileId", h.ShareFileAccess)

	// LiveKit Calls
	protected.GET("/calls/active", h.GetActiveCalls)
	protected.GET("/calls/scheduled", h.GetScheduledCalls)
	protected.GET("/calls", h.ListCalls)
	protected.POST("/calls", h.CreateCall)
	protected.PATCH("/calls/:id", h.UpdateCall)
	protected.DELETE("/calls/:id", h.DeleteCall)
	protected.GET("/calls/:id/rsvp", h.GetCallRSVP)
	protected.PATCH("/calls/:id/rsvp", h.UpdateCallRSVP)
	// Public endpoint to get team invite code from meeting code
	// Must be registered before /calls/:id routes to avoid route conflict
	api.GET("/calls/team-invite-code/:meetingCode", h.GetTeamInviteCodeByMeetingCode)
	// Public endpoint for recording bot (no auth required)
	api.POST("/calls/:id/join-bot", h.JoinCallBot)

	// Call management (authenticated only)
	protected.POST("/calls/:id/join", h.JoinCall)
	protected.POST("/calls/:id/end", h.EndCall)
	protected.POST("/calls/:id/recording/start", h.StartRecording)
	protected.POST("/calls/:id/recording/stop", h.StopRecording)
	protected.GET("/calls/recordings/status", h.GetRecordingStatus)
	protected.GET("/calls/:id/recordings", h.GetCallRecordings)
	protected.GET("/calls/:id/recordings/:recordingId/stream", h.GetRecordingStream)
	protected.POST("/calls/:id/recordings/:recordingId/upload", h.UploadRecordingToProject)
	protected.GET("/calls/:id/participants", h.GetCallParticipants)
	protected.GET("/calls/:id/active-participants", h.GetActiveCallParticipants)
	protected.POST("/calls/:id/sharelinks", h.CreateCallShare)

	// Call activity tracking
	protected.GET("/calls/:id/activities", h.GetCallActivities)
	protected.GET("/calls/:id/participation", h.GetCallParticipationSummary)
	protected.GET("/calls/:id/users/:user_id/activities", h.GetUserCallActivities)
	protected.POST("/calls/:id/activities", h.LogActivityFromFrontend)
	protected.POST("/calls/:id/activities/recalculate-durations", h.RecalculateCallDurations)

	// Hand raise and emoji reactions
	protected.POST("/calls/:id/hand-raise", h.UpdateHandRaise)
	protected.POST("/calls/:id/emoji-reaction", h.SendEmojiReaction)

	// Optional auth routes (allow both authenticated users and guests)
	rateLimiter := middleware.NewRateLimiter()
	optionalAuth := api.Group("")
	optionalAuth.Use(auth.OptionalMiddleware(validator))
	optionalAuth.Use(rateLimiter.GuestRateLimitMiddleware(60)) // 60 req/min for guests
	optionalAuth.Use(middleware.GuestActivityTracking())

	// Routes that allow guests (before signup) to view basic call info
	optionalAuth.GET("/calls/:id", h.GetCall)

	// Chat endpoints (authenticated only)
	protected.GET("/calls/:id/chat", h.GetCallChat)
	protected.POST("/calls/:id/chat", h.PostCallChatMessage)

	// Public share endpoint for calls
	api.GET("/share/:id/call", h.GetCallShareInfo)

	// LiveKit webhook (no auth required - LiveKit will call this)
	api.POST("/webhooks/livekit/egress", h.HandleLiveKitWebhook)

	// Transcription webhook (no auth required - Python agent will call this)
	api.POST("/webhooks/livekit/transcripts", h.HandleTranscriptWebhook)
	api.POST("/webhooks/livekit/transcripts/lock/acquire", h.AcquireTranscriptionLock)
	api.POST("/webhooks/livekit/transcripts/lock/release", h.ReleaseTranscriptionLock)

	// Transcript routes (authenticated)
	protected.GET("/calls/:id/transcript", h.GetCallTranscript)
	protected.GET("/calls/:id/transcript/export", h.ExportCallTranscript)

	return r
}

// HealthCheck godoc
// @Summary Health check endpoint
// @Description Returns the health status of the API server
// @Tags system
// @Produce json
// @Success 200 {object} map[string]string "status: ok"
// @Router /health [get]
func HealthCheck(c *gin.Context) {
	c.JSON(http.StatusOK, gin.H{"status": "ok"})
}
