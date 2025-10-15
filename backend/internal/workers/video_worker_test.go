package workers

import (
	"os"
	"path/filepath"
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

	// Configure environment to skip external dependencies during test
	t.Setenv("TRANSCRIPT_PROVIDER", "skip")
	t.Setenv("SUMMARY_PROVIDER", "skip")
	t.Setenv("VIDEO_WORKER_SKIP_INFO", "true")

	storageRoot := t.TempDir()

	// Create a temporary storage for testing
	store := buckets.LocalStore{Root: storageRoot}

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

	// Seed a dummy video file in local storage so download succeeds
	videoFilePath := filepath.Join(storageRoot, "videos", teamID, videoID)
	if err := os.MkdirAll(filepath.Dir(videoFilePath), 0o755); err != nil {
		t.Fatalf("failed to create video directory: %v", err)
	}
	if err := os.WriteFile(videoFilePath, []byte("dummy video content"), 0o644); err != nil {
		t.Fatalf("failed to seed video file: %v", err)
	}

	// Start processing
	worker.ProcessVideo(videoID, teamID)

	// Wait for video processing to complete (should be fast with skips)
	deadline := time.Now().Add(5 * time.Second)

	var updatedVideo models.Video
	for {
		if err := db.First(&updatedVideo, "id = ? AND team_id = ?", videoID, teamID).Error; err != nil {
			t.Fatalf("failed to query video: %v", err)
		}
		if updatedVideo.State == models.VideoStateReady {
			break
		}
		if time.Now().After(deadline) {
			t.Fatalf("video state did not reach ready before deadline, current: %s", updatedVideo.State)
		}
		time.Sleep(100 * time.Millisecond)
	}
}
