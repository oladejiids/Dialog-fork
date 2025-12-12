package main

import (
	"log/slog"
	"os"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/config"
	"github.com/IDS-Company/Ascents-Dialog/backend/internal/db"
	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/IDS-Company/Ascents-Dialog/backend/internal/utils"
	"github.com/joho/godotenv"
)

func main() {
	// Load environment variables
	if err := godotenv.Load("../../.env"); err != nil {
		slog.Warn("No .env file found, using system environment variables")
	}

	// Validate config logic if needed, but db.Connect handles defaults
	if err := config.ValidateConfig(); err != nil {
		slog.Warn("Config validation warning", "err", err)
	}

	// Connect to Database
	database, err := db.Connect()
	if err != nil {
		slog.Error("Failed to connect to database", "err", err)
		os.Exit(1)
	}

	slog.Info("Starting backfill of meeting codes...")

	// Find calls with empty meeting codes
	var calls []models.Call
	if err := database.Where("meeting_code = ? OR meeting_code IS NULL", "").Find(&calls).Error; err != nil {
		slog.Error("Failed to fetch legacy calls", "err", err)
		os.Exit(1)
	}

	if len(calls) == 0 {
		slog.Info("No calls with missing meeting codes found. Migration complete.")
		return
	}

	slog.Info("Found calls to update", "count", len(calls))

	updatedCount := 0
	for _, call := range calls {
		// Generate a unique code
		var meetingCode string
		for {
			meetingCode = utils.GenerateMeetingCode()
			var count int64
			if err := database.Model(&models.Call{}).Where("meeting_code = ?", meetingCode).Count(&count).Error; err != nil {
				slog.Error("Failed to check code uniqueness", "err", err)
				continue
			}
			if count == 0 {
				break
			}
		}

		// Update the call
		call.MeetingCode = meetingCode
		if err := database.Save(&call).Error; err != nil {
			slog.Error("Failed to update call", "id", call.ID, "err", err)
		} else {
			updatedCount++
			if updatedCount%10 == 0 {
				slog.Info("Progress", "updated", updatedCount)
			}
		}
	}

	slog.Info("Backfill complete", "updated_total", updatedCount)
}
