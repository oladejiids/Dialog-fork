package workers

import (
	"testing"
	"time"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/buckets"
	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
)

func TestVideoWorker(t *testing.T) {
	// Setup in-memory database
	db, err := gorm.Open(sqlite.Open(":memory:"), &gorm.Config{})
	if err != nil {
		t.Fatal(err)
	}

	// Auto-migrate the models
	err = db.AutoMigrate(&models.Video{})
	if err != nil {
		t.Fatal(err)
	}

	// Create a temporary storage for testing
	store := buckets.LocalStore{Root: "/tmp/test-storage"}

	// Create video worker
	worker := NewVideoWorker(db, &store)

	// Create a test video
	videoID := "test-video-id"
	teamID := "test-team-id"

	video := models.Video{
		ID:     videoID,
		TeamID: teamID,
		State:  models.VideoStateProcessing,
		Title:  "Test Video",
	}
	err = db.Create(&video).Error
	if err != nil {
		t.Fatal(err)
	}

	// Start processing
	worker.ProcessVideo(videoID, teamID)

	// Wait for video processing to complete (should take about 16 seconds total)
	time.Sleep(18 * time.Second)

	// Check that video state was updated to ready
	var updatedVideo models.Video
	err = db.First(&updatedVideo, "id = ? AND team_id = ?", videoID, teamID).Error
	if err != nil {
		t.Fatal(err)
	}

	if updatedVideo.State != models.VideoStateReady {
		t.Errorf("Expected video state to be %s, got %s", models.VideoStateReady, updatedVideo.State)
	}
}
