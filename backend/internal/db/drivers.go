package db

import (
	"strings"

	"gorm.io/driver/postgres"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
)

// IsSQLite returns true if the DSN is for SQLite
func IsSQLite(dsn string) bool {
	lower := strings.ToLower(dsn)
	return strings.HasPrefix(lower, "sqlite://") || dsn == ":memory:" ||
		(!strings.HasPrefix(lower, "postgres://") && !strings.HasPrefix(lower, "postgresql://"))
}

// openDB selects a GORM driver based on the DSN scheme.
// Supported:
// - postgres://...
// - sqlite://relative/or/absolute/path.db
func openDB(dsn string, cfg *gorm.Config) (*gorm.DB, error) {
	lower := strings.ToLower(dsn)
	switch {
	case strings.HasPrefix(lower, "postgres://") || strings.HasPrefix(lower, "postgresql://"):
		return gorm.Open(postgres.Open(dsn), cfg)
	case strings.HasPrefix(lower, "sqlite://"):
		// Strip scheme and pass filename to sqlite
		filename := strings.TrimPrefix(dsn, "sqlite://")
		if filename == "" {
			filename = "data/app.db"
		}
		return gorm.Open(sqlite.Open(filename), cfg)
	case dsn == ":memory:":
		return gorm.Open(sqlite.Open(":memory:"), cfg)
	default:
		// Assume sqlite filename if no scheme
		return gorm.Open(sqlite.Open(dsn), cfg)
	}
}
