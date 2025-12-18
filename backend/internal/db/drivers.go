package db

import (
	"fmt"
	"strings"

	"gorm.io/driver/postgres"
	"gorm.io/gorm"
)

// openDB selects a GORM driver based on the DSN scheme.
// Supported:
// - postgres://...
func openDB(dsn string, cfg *gorm.Config) (*gorm.DB, error) {
	lower := strings.ToLower(dsn)
	if strings.HasPrefix(lower, "postgres://") || strings.HasPrefix(lower, "postgresql://") {
		return gorm.Open(postgres.Open(dsn), cfg)
	}
	return nil, fmt.Errorf("unsupported database scheme in DSN: %s (only postgres is supported)", dsn)
}
