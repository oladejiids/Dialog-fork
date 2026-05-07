package handlers

// Concurrency test for the invoice-number allocator.
//
// allocateInvoiceNumber bumps a per-(team, year) sequence under a row
// lock; under concurrent invoice generation it must never hand out the
// same "YYYY-NNN" string twice. This test fires a burst of allocations
// against a single (team, year) and asserts uniqueness + monotonicity.

import (
	"sync"
	"testing"
	"time"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
)

func TestAllocateInvoiceNumberHandsOutUniqueOrdinals(t *testing.T) {
	// SQLite :memory: keeps a separate database per pool connection, so
	// goroutine-driven transactions can land in different in-memory DBs and
	// see "no such table". Pinning to a single open connection makes the
	// pool effectively serial — which is what the allocator's row-lock
	// semantics rely on anyway.
	db, err := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{})
	if err != nil {
		t.Fatalf("open sqlite: %v", err)
	}
	if sqlDB, err := db.DB(); err == nil {
		sqlDB.SetMaxOpenConns(1)
	}
	if err := db.AutoMigrate(&models.TeamInvoiceDraft{}, &models.TeamInvoiceNumberSequence{}); err != nil {
		t.Fatalf("migrate: %v", err)
	}

	h := &Handler{DB: db}
	teamID := "team-allocator"
	issueDate := time.Date(2026, time.May, 7, 0, 0, 0, 0, time.UTC)

	const concurrency = 16
	const perWorker = 3
	results := make(chan string, concurrency*perWorker)
	errs := make(chan error, concurrency*perWorker)

	var wg sync.WaitGroup
	wg.Add(concurrency)
	for i := 0; i < concurrency; i++ {
		go func() {
			defer wg.Done()
			for j := 0; j < perWorker; j++ {
				num, allocErr := h.allocateInvoiceNumber(teamID, issueDate)
				if allocErr != nil {
					errs <- allocErr
					return
				}
				results <- num
			}
		}()
	}
	wg.Wait()
	close(results)
	close(errs)

	for err := range errs {
		t.Fatalf("allocate error: %v", err)
	}

	seen := make(map[string]struct{}, concurrency*perWorker)
	for num := range results {
		if _, dupe := seen[num]; dupe {
			t.Fatalf("invoice number %q allocated twice", num)
		}
		seen[num] = struct{}{}
	}
	if len(seen) != concurrency*perWorker {
		t.Fatalf("expected %d unique numbers, got %d", concurrency*perWorker, len(seen))
	}

	// Sequence row should reflect the next ordinal as N+1.
	var seq models.TeamInvoiceNumberSequence
	if err := db.Where("team_id = ? AND year = ?", teamID, 2026).First(&seq).Error; err != nil {
		t.Fatalf("load sequence: %v", err)
	}
	if want := concurrency*perWorker + 1; seq.NextOrdinal != want {
		t.Fatalf("expected NextOrdinal=%d, got %d", want, seq.NextOrdinal)
	}
}

// TestAllocateInvoiceNumberSkipsExistingDrafts confirms that if a draft
// already holds an ordinal (e.g. seeded from a manual import), the
// allocator skips past it instead of returning a duplicate.
func TestAllocateInvoiceNumberSkipsExistingDrafts(t *testing.T) {
	db, err := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{})
	if err != nil {
		t.Fatalf("open sqlite: %v", err)
	}
	if err := db.AutoMigrate(&models.TeamInvoiceDraft{}, &models.TeamInvoiceNumberSequence{}); err != nil {
		t.Fatalf("migrate: %v", err)
	}

	teamID := "team-skip"
	// Seed a draft that occupies "2026-001" with the sequence still pointed at 1.
	preset := "2026-001"
	if err := db.Create(&models.TeamInvoiceDraft{
		ID:            "draft-existing",
		TeamID:        teamID,
		UserID:        "user-1",
		CycleID:       1,
		CycleStart:    "2026-04-21",
		CycleEnd:      "2026-05-04",
		Status:        models.TeamInvoiceStatusManagerApproved,
		CurrencyCode:  "USD",
		InvoiceNumber: &preset,
	}).Error; err != nil {
		t.Fatalf("seed draft: %v", err)
	}

	h := &Handler{DB: db}
	got, err := h.allocateInvoiceNumber(teamID, time.Date(2026, time.May, 7, 0, 0, 0, 0, time.UTC))
	if err != nil {
		t.Fatalf("allocate: %v", err)
	}
	if got == preset {
		t.Fatalf("allocator returned the already-assigned number %q", got)
	}
	if got != "2026-002" {
		t.Fatalf("expected 2026-002 after skipping seeded 2026-001, got %q", got)
	}
}
