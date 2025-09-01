package db

import (
	"os"
	"testing"
)

func TestConnect_SQLiteMemory(t *testing.T) {
	t.Setenv("DATABASE_URL", ":memory:")
	dbase, err := Connect()
	if err != nil {
		t.Fatalf("connect: %v", err)
	}
	sqlDB, err := dbase.DB()
	if err != nil {
		t.Fatalf("raw db: %v", err)
	}
	if err := sqlDB.Ping(); err != nil {
		t.Fatalf("ping: %v", err)
	}
	// Cleanup temporary data dir if created
	_ = os.RemoveAll("data")
}
