package workers

import (
	"context"
	"testing"
	"time"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
)

func TestFindStuckVideos_DoesNotRetryFailed(t *testing.T) {
	db := newTestDB(t)
	if err := db.AutoMigrate(&models.Video{}); err != nil {
		t.Fatal(err)
	}

	thresholdTime := time.Now().UTC().Add(-2 * time.Hour)

	processing := models.Video{
		ID:        "processing-stuck",
		TeamID:    "team-recovery",
		State:     models.VideoStateProcessing,
		Title:     "Processing Stuck",
		CreatedAt: thresholdTime,
		UpdatedAt: thresholdTime,
	}
	if err := db.Create(&processing).Error; err != nil {
		t.Fatal(err)
	}

	failed := models.Video{
		ID:        "failed-terminal",
		TeamID:    "team-recovery",
		State:     models.VideoStateFailed,
		Title:     "Failed Terminal",
		CreatedAt: thresholdTime,
		UpdatedAt: thresholdTime,
	}
	if err := db.Create(&failed).Error; err != nil {
		t.Fatal(err)
	}

	var queued []string
	service := &VideoRecoveryService{
		db: db,
		processVideo: func(videoID, teamID string) {
			queued = append(queued, videoID+"::"+teamID)
		},
	}

	service.findStuckVideos(context.Background())

	if len(queued) != 1 {
		t.Fatalf("expected exactly one retried video, got %d (%v)", len(queued), queued)
	}
	if queued[0] != "processing-stuck::team-recovery" {
		t.Fatalf("unexpected retried video: %v", queued[0])
	}
}
