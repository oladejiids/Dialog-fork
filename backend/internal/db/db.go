package db

import (
	"fmt"
	"os"
	"strings"
	"time"

	"log/slog"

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
		if os.Getenv("LOCAL_TESTING") == "true" {
			// Default to local postgres for testing
			dsn = "postgres://postgres:password@localhost:5434/ascents_dialog?sslmode=disable"
		} else {
			return nil, fmt.Errorf("DATABASE_URL environment variable is required")
		}
	}

	// Use the already configured slog default logger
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

	// Configure connection pool to prevent memory leaks
	sqlDB, err := db.DB()
	if err != nil {
		return nil, fmt.Errorf("get sql.DB: %w", err)
	}

	// Connection pool settings to prevent excessive memory usage
	// These limits are crucial for preventing OOM issues
	sqlDB.SetMaxOpenConns(25)                 // Maximum number of open connections to the database
	sqlDB.SetMaxIdleConns(5)                  // Maximum number of idle connections in the pool
	sqlDB.SetConnMaxLifetime(5 * time.Minute) // Maximum lifetime of a connection
	sqlDB.SetConnMaxIdleTime(1 * time.Minute) // Maximum idle time before closing

	slog.Info("database connection pool configured",
		"max_open_conns", 25,
		"max_idle_conns", 5,
		"conn_max_lifetime", "5m",
		"conn_max_idle_time", "1m")

	return db, nil
}
