package db

import (
	"fmt"
	"os"
	"strings"
	"time"

	"log/slog"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/plogger"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

// Provide a small interface to plug different SQL drivers without hard-coding one.
// Use DATABASE_URL for Postgres (postgres://...) or fall back to SQLite file ./data/app.db
// The actual driver import and open happens in openDB via build tags in drivers.go.

// Connect opens the database connection and returns a gorm.DB configured with sane defaults.
func Connect() (*gorm.DB, error) {
	dsn := os.Getenv("DATABASE_URL")
	if strings.TrimSpace(dsn) == "" {
		// Default to local sqlite file if not provided
		// Note: will create ./data if missing
		_ = os.MkdirAll("data", 0o755)
		dsn = "sqlite://data/app.db"
	}

	// Set pretty slog as default
	slog.SetDefault(plogger.NewDefault())

	gormLogger := logger.New(slog.NewLogLogger(slog.Default().Handler(), slog.LevelInfo), logger.Config{
		SlowThreshold:             200 * time.Millisecond,
		LogLevel:                  logger.Warn,
		IgnoreRecordNotFoundError: true,
		Colorful:                  true,
	})

	db, err := openDB(dsn, &gorm.Config{Logger: gormLogger})
	if err != nil {
		return nil, fmt.Errorf("open db: %w", err)
	}

	return db, nil
}
