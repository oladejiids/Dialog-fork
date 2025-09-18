package main

import (
	"os"
	"strings"

	"log/slog"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/db"
	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/IDS-Company/Ascents-Dialog/backend/internal/plogger"
	"github.com/IDS-Company/Ascents-Dialog/backend/internal/router"
	"github.com/joho/godotenv"
)

//	@title			Ascents Dialog API
//	@version		1.0
//	@description	This is the API documentation for the Ascents Dialog backend service.
//	@termsOfService	http://swagger.io/terms/

//	@contact.name	Luigi Pizzolito
//	@contact.url	http://ascents.ai
//	@contact.email	luigi.pizzolito@hotmail.com

// @host		localhost:8080
// @BasePath	/api/v1
// @schemes	http
func main() {
	// Load .env if present
	_ = godotenv.Load()

	// Configure pretty slog across the app with LOG_LEVEL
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
	slog.SetDefault(plogger.New(os.Stdout, &plogger.Options{Level: lvl, TimeFormat: "15:04:05"}))

	dbase, err := db.Connect()
	if err != nil {
		slog.Error("failed to connect db", "err", err)
		os.Exit(1)
	}

	// Auto-migrate minimal schema
	if err := dbase.AutoMigrate(
		&models.User{},
		&models.Team{},
		&models.TeamMember{},
		&models.UserCurrentTeam{},
		&models.TeamInvite{},
		&models.Project{},
		&models.ProjectMember{},
		&models.Video{},
		&models.Comment{},
		&models.CaptionTrack{},
		&models.ShareLink{},
	); err != nil {
		slog.Error("auto migrate", "err", err)
		os.Exit(1)
	}

	r := router.New(dbase)
	port := os.Getenv("PORT")
	if port == "" {
		port = "8080"
	}
	if err := r.Run(":" + port); err != nil {
		slog.Error("server", "err", err)
		os.Exit(1)
	}
}
