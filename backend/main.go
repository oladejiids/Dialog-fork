package main

import (
	"context"
	_ "net/http/pprof" // Enable pprof endpoints for memory profiling
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"log/slog"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/config"
	"github.com/IDS-Company/Ascents-Dialog/backend/internal/db"
	"github.com/IDS-Company/Ascents-Dialog/backend/internal/handlers"
	"github.com/IDS-Company/Ascents-Dialog/backend/internal/jobs"
	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/IDS-Company/Ascents-Dialog/backend/internal/plogger"
	"github.com/IDS-Company/Ascents-Dialog/backend/internal/router"
	"github.com/IDS-Company/Ascents-Dialog/backend/internal/services"
	"github.com/IDS-Company/Ascents-Dialog/backend/internal/workers"
	"github.com/joho/godotenv"
	"gorm.io/gorm"
)

//@title			Ascents Dialog API
//@version			0.38
//@description		This is the API documentation for the Ascents Dialog backend service.
//@termsOfService	http://swagger.io/terms/

//@contact.name		Luigi Pizzolito
//@contact.url		http://ascents.ai
//@contact.email	luigi.pizzolito@hotmail.com

// @host			dialog.ascents.ai
// @BasePath		/api/v1

// cleanupExpiredInvites runs in a goroutine to periodically delete expired team invites.
func cleanupExpiredInvites(ctx context.Context, db *gorm.DB) {
	ticker := time.NewTicker(1 * time.Hour)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			slog.Info("stopping cleanup of expired invites")
			return
		case <-ticker.C:
			result := db.Where("expires_at < ? AND accepted_at IS NULL", time.Now()).Delete(&models.TeamInvite{})
			if result.Error != nil {
				slog.Error("failed to cleanup expired invites", "err", result.Error)
			} else if result.RowsAffected > 0 {
				slog.Info("cleaned up expired invites", "count", result.RowsAffected)
			}
		}
	}
}

func main() {
	// Check LOCAL_TESTING before loading .env to ensure environment takes precedence
	isLocalTesting := strings.ToLower(strings.TrimSpace(os.Getenv("LOCAL_TESTING"))) == "true"

	// Load .env or .env.local based on LOCAL_TESTING environment variable
	if isLocalTesting {
		if err := godotenv.Load(".env.local"); err != nil {
			slog.Warn("failed to load .env.local, falling back to .env", "err", err)
			_ = godotenv.Load()
		} else {
			slog.Info("loaded .env.local for local testing")
		}
		// Force LOCAL_TESTING to true to ensure .env file didn't override it
		// (although godotenv.Load shouldn't override existing env vars, this is a safety measure)
		os.Setenv("LOCAL_TESTING", "true")
	} else {
		_ = godotenv.Load()
	}

	// Configure logging format based on LOG_FORMAT env variable
	// LOG_FORMAT can be: pretty (default) | json | compact
	logFormat := strings.ToLower(os.Getenv("LOG_FORMAT"))
	if logFormat == "" {
		logFormat = "pretty"
	}
	// Force rebuild for recovery service restore - attempt 2

	// Configure log level
	lvl := slog.LevelInfo
	switch strings.ToLower(os.Getenv("LOG_LEVEL")) {
	case "debug":
		lvl = slog.LevelDebug
	case "warn", "warning":
		lvl = slog.LevelWarn
	case "error", "err":
		lvl = slog.LevelError
	case "info", "":
		lvl = slog.LevelInfo
	}

	// Set up logger based on format
	if logFormat == "json" {
		handler := slog.NewJSONHandler(os.Stdout, &slog.HandlerOptions{Level: lvl})
		slog.SetDefault(slog.New(handler))
	} else if logFormat == "compact" {
		slog.SetDefault(plogger.New(os.Stdout, &plogger.Options{Level: lvl, TimeFormat: "15:04:05", Compact: true}))
	} else {
		slog.SetDefault(plogger.New(os.Stdout, &plogger.Options{Level: lvl, TimeFormat: "15:04:05"}))
	}

	// Validate configuration before starting
	if err := config.ValidateConfig(); err != nil {
		slog.Error("configuration validation failed", "err", err)
		os.Exit(1)
	}
	slog.Info("configuration validated successfully")

	dbase, err := db.Connect()
	if err != nil {
		slog.Error("failed to connect db", "err", err)
		os.Exit(1)
	}

	if err := db.RunProjectTeamScopeMigration(dbase); err != nil {
		slog.Error("project team-scope migration failed", "err", err)
		os.Exit(1)
	}

	// Auto-migrate minimal schema
	if err := dbase.AutoMigrate(
		&models.User{},
		&models.Team{},
		&models.TeamMember{},
		&models.TeamCompensationSettings{},
		&models.TeamWeeklyReportRun{},
		&models.TeamCompensationCycle{},
		&models.TeamCompensationCycleMember{},
		&models.TeamInvoiceDraft{},
		&models.TeamInvoiceLine{},
		&models.TeamInvoiceNumberSequence{},
		&models.UserLeave{},
		&models.ComplianceAlertLog{},
		&models.CycleCommScore{},
		&models.RiskLog{},
		&models.ToolSubscription{},
		&models.ContractRecord{},
		&models.TeamProjectTierDeliverable{},
		&models.TeamTierRescopeLog{},
		&models.UserCurrentTeam{},
		&models.TeamInvite{},
		&models.Project{},
		&models.ProjectMember{},
		&models.Video{},
		&models.VideoView{},
		&models.VideoWatchSegment{},
		&models.Comment{},
		&models.CaptionTrack{},
		&models.ShareLink{},
		&models.Notification{},
		&models.Task{},
		&models.TaskAssignee{},
		&models.TaskSequence{},
		&models.TaskStatePreset{},
		&models.TaskDependency{},
		&models.Call{},
		&models.CallParticipant{},
		&models.CallRecording{},
		&models.UserCallRSVP{},
		&models.UserLocation{},
		&models.CallActivity{},
		&models.CallParticipationSummary{},
		&models.TaskActivity{},
		&models.LocationPoint{},
		&models.Session{},
		&models.SessionTask{},
		&models.SessionUpdate{},
		&models.SessionReflection{},
		&models.DayStats{},
		&models.Transcript{},
		&models.TranscriptSegment{},
		&models.TranscriptSpeaker{},
		&models.TranscriptionAgentLock{},
		&models.BroadcastMessage{},
		&models.BroadcastReply{},
		&models.FileAsset{},
		&models.FileLink{},
		&models.FileShareToken{},
		&models.ProjectSpec{},
		&models.ProjectSpecVersion{},
		&models.ProjectWorkstream{},
		&models.ProjectMilestone{},
		&models.ProjectMilestoneTask{},
		&models.ProjectVerticalState{},
		&models.ProjectVerticalStateLog{},
		&models.URLPreviewCache{},
		&models.APIKey{},
		&models.APICallLog{},
		&models.DiscordUserLink{},
		&models.DiscordTeamIntegration{},
		&models.DiscordOAuthState{},
		&models.DiscordGatewayEventReceipt{},
		&models.DiscordAuditLog{},
		&models.DiscordTimeConverterSetting{},
		&models.DiscordUserTimezonePreference{},
	); err != nil {
		slog.Error("auto migrate", "err", err)
		os.Exit(1)
	}

	if _, err := jobs.NormalizeLegacyLinkPreviewSnapshots(dbase); err != nil {
		slog.Warn("link preview normalization failed", "err", err)
	}

	handlers.LogDiscordConfigSanityCheck()

	// Create context for graceful shutdown
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	// Start cleanup of expired invites
	go cleanupExpiredInvites(ctx, dbase)

	// Start video recovery service (runs on startup and every 30 minutes)
	workers.StartRecoveryService(ctx, dbase)

	// Promote scheduled calls to active when their start time arrives
	callActivator := jobs.NewScheduledCallActivator(dbase)
	callActivator.Start(ctx)
	slog.Info("Scheduled call activator started")

	weeklyReportHistoryJob := jobs.NewWeeklyReportHistoryJob(dbase)
	weeklyReportHistoryJob.Start(ctx)
	slog.Info("Weekly report history job started")
	// turbo
	// Start session monitor job
	sessionMonitor := jobs.NewSessionMonitorJob(dbase)
	sessionMonitor.Start(ctx)
	slog.Info("Session monitor job started")

	// Initialize Services & Jobs
	lkService, err := services.NewLiveKitService()
	if err != nil {
		slog.Error("Failed to initialize LiveKit service", "error", err)
		// We don't exit here to allow other parts of the app to run, but functionality will be degraded
	} else {
		orgService := services.NewOrganizerTransferService(dbase, lkService)
		monitorJob := jobs.NewMeetingMonitorJob(dbase, lkService, orgService)
		monitorJob.Start()
		slog.Info("Meeting monitor job started")
	}

	// Start server in a goroutine
	r := router.New(dbase)

	port := os.Getenv("PORT")
	if port == "" {
		port = "8080"
	}
	serverErr := make(chan error, 1)
	go func() {
		serverErr <- r.Run(":" + port)
	}()

	// Wait for interrupt signal
	sigChan := make(chan os.Signal, 1)
	signal.Notify(sigChan, syscall.SIGINT, syscall.SIGTERM)
	select {
	case sig := <-sigChan:
		slog.Info("received signal, shutting down", "signal", sig)
	case err := <-serverErr:
		slog.Error("server error", "err", err)
	}

	// Cancel context to stop goroutines
	cancel()

	// Give some time for cleanup
	time.Sleep(1 * time.Second)
	slog.Info("shutdown complete")
}
