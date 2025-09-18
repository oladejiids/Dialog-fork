package sharelinks

import (
	"context"
	"testing"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
)

func newTestDB(t *testing.T) *gorm.DB {
	t.Helper()
	db, err := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{})
	if err != nil {
		t.Fatalf("open db: %v", err)
	}
	if err := db.AutoMigrate(&models.ShareLink{}); err != nil {
		t.Fatalf("migrate: %v", err)
	}
	return db
}

func TestCreateListResolveRevoke_Video(t *testing.T) {
	ctx := context.Background()
	db := newTestDB(t)

	// Create
	createdBy := "u1"
	sl, err := Create(ctx, db, "team-1", "video", "vid-123", &createdBy)
	if err != nil {
		t.Fatalf("create: %v", err)
	}
	if sl.ID == "" || sl.ResourceType != "video" || sl.ResourceID != "vid-123" {
		t.Fatalf("unexpected sharelink: %+v", sl)
	}

	// List
	list, err := List(ctx, db, "team-1", "video", "vid-123")
	if err != nil {
		t.Fatalf("list: %v", err)
	}
	if len(list) != 1 {
		t.Fatalf("expected 1 item, got %d", len(list))
	}

	// Resolve
	got, err := Resolve(ctx, db, sl.ID)
	if err != nil {
		t.Fatalf("resolve: %v", err)
	}
	if got.ID != sl.ID {
		t.Fatalf("resolve mismatch: %s != %s", got.ID, sl.ID)
	}

	// Revoke
	if err := Revoke(ctx, db, sl.ID); err != nil {
		t.Fatalf("revoke: %v", err)
	}

	// After revoke: not listed
	list2, err := List(ctx, db, "team-1", "video", "vid-123")
	if err != nil {
		t.Fatalf("list2: %v", err)
	}
	if len(list2) != 0 {
		t.Fatalf("expected 0 items after revoke, got %d", len(list2))
	}

	// After revoke: resolve should fail
	if _, err := Resolve(ctx, db, sl.ID); err == nil {
		t.Fatalf("expected resolve to fail after revoke")
	}
}

func TestCreateMultipleForProject_OrderAndFilter(t *testing.T) {
	ctx := context.Background()
	db := newTestDB(t)

	// Create 2 for project A, 1 for project B
	if _, err := Create(ctx, db, "team-1", "project", "projA", nil); err != nil {
		t.Fatal(err)
	}
	if _, err := Create(ctx, db, "team-1", "project", "projA", nil); err != nil {
		t.Fatal(err)
	}
	if _, err := Create(ctx, db, "team-1", "project", "projB", nil); err != nil {
		t.Fatal(err)
	}
	// Create another team link for same project to ensure team scoping works
	if _, err := Create(ctx, db, "team-2", "project", "projA", nil); err != nil {
		t.Fatal(err)
	}

	// List A
	listA, err := List(ctx, db, "team-1", "project", "projA")
	if err != nil {
		t.Fatal(err)
	}
	if len(listA) != 2 {
		t.Fatalf("want 2, got %d", len(listA))
	}
	// Ensure order desc by createdAt (newest first)
	if listA[0].CreatedAt.Before(listA[1].CreatedAt) {
		t.Fatalf("expected newest first")
	}

	// List B
	listB, err := List(ctx, db, "team-1", "project", "projB")
	if err != nil {
		t.Fatal(err)
	}
	if len(listB) != 1 {
		t.Fatalf("want 1, got %d", len(listB))
	}

	// Ensure team scoping isolates records
	listTeam2, err := List(ctx, db, "team-2", "project", "projA")
	if err != nil {
		t.Fatal(err)
	}
	if len(listTeam2) != 1 {
		t.Fatalf("want 1 for team-2, got %d", len(listTeam2))
	}
}
