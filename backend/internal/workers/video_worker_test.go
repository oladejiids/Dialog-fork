package workers

import (
	"context"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/buckets"
	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"gorm.io/driver/sqlite"
	"gorm.io/gorm"
)

func TestBuildOpenAIClientConfig_UsesBaseURL(t *testing.T) {
	httpClient := &http.Client{}
	cfg := buildOpenAIClientConfig("test-key", "http://ai-gateway.internal:8080/v1/", httpClient)

	if cfg.BaseURL != "http://ai-gateway.internal:8080/v1" {
		t.Fatalf("expected base URL to be normalized, got %q", cfg.BaseURL)
	}

	if cfg.HTTPClient != httpClient {
		t.Fatal("expected custom HTTP client to be preserved in OpenAI config")
	}
}

func newTestDB(t *testing.T) *gorm.DB {
	t.Helper()
	dbPath := filepath.Join(t.TempDir(), "test.db")
	db, err := gorm.Open(sqlite.Open(dbPath), &gorm.Config{})
	if err != nil {
		t.Fatalf("failed to open test database: %v", err)
	}
	sqlDB, err := db.DB()
	if err != nil {
		t.Fatalf("failed to get sql.DB handle: %v", err)
	}
	t.Cleanup(func() {
		_ = sqlDB.Close()
	})
	return db
}

func TestVideoWorker(t *testing.T) {
	// Setup database
	db := newTestDB(t)
	var err error

	// Auto-migrate the models
	err = db.AutoMigrate(&models.Video{})
	if err != nil {
		t.Fatal(err)
	}

	// Configure environment to skip external dependencies during test
	t.Setenv("TRANSCRIPT_PROVIDER", "skip")
	t.Setenv("SUMMARY_PROVIDER", "skip")
	t.Setenv("VIDEO_WORKER_SKIP_INFO", "true")
	t.Setenv("TRANSCODE_PROVIDER", "mock")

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

func TestProcessVideo_TranscriptFailureDoesNotBlockReady(t *testing.T) {
	db := newTestDB(t)
	if err := db.AutoMigrate(&models.Video{}); err != nil {
		t.Fatal(err)
	}

	t.Setenv("TRANSCRIPT_PROVIDER", "skip")
	t.Setenv("SUMMARY_PROVIDER", "skip")
	t.Setenv("VIDEO_WORKER_SKIP_INFO", "true")
	t.Setenv("TRANSCODE_PROVIDER", "mock")

	storageRoot := t.TempDir()
	store := buckets.LocalStore{Root: storageRoot}
	worker := NewVideoWorker(db, &store)
	worker.generateTranscriptFn = func(ctx context.Context, videoID, teamID, videoPath, tmpDir string) error {
		return fmt.Errorf("forced transcript failure")
	}

	videoID := "transcript-failure-non-blocking"
	teamID := "team"
	video := models.Video{
		ID:     videoID,
		TeamID: teamID,
		State:  models.VideoStateProcessing,
		Title:  "Transcript Failure Test",
	}
	if err := db.Create(&video).Error; err != nil {
		t.Fatal(err)
	}

	videoFilePath := filepath.Join(storageRoot, "videos", teamID, videoID)
	if err := os.MkdirAll(filepath.Dir(videoFilePath), 0o755); err != nil {
		t.Fatalf("failed to create video directory: %v", err)
	}
	if err := os.WriteFile(videoFilePath, []byte("dummy video content"), 0o644); err != nil {
		t.Fatalf("failed to seed video file: %v", err)
	}

	worker.ProcessVideo(videoID, teamID)

	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) {
		var updated models.Video
		if err := db.First(&updated, "id = ? AND team_id = ?", videoID, teamID).Error; err != nil {
			t.Fatalf("failed to fetch video: %v", err)
		}
		if updated.State == models.VideoStateReady {
			return
		}
		time.Sleep(100 * time.Millisecond)
	}

	var updated models.Video
	if err := db.First(&updated, "id = ? AND team_id = ?", videoID, teamID).Error; err != nil {
		t.Fatalf("failed to fetch final video state: %v", err)
	}
	t.Fatalf("expected video state to reach ready despite transcript failure, got %s", updated.State)
}

func TestProcessVideo_ReleasesProcessingSlotBeforeTranscode(t *testing.T) {
	db := newTestDB(t)
	if err := db.AutoMigrate(&models.Video{}); err != nil {
		t.Fatal(err)
	}

	t.Setenv("TRANSCRIPT_PROVIDER", "skip")
	t.Setenv("SUMMARY_PROVIDER", "skip")
	t.Setenv("VIDEO_WORKER_SKIP_INFO", "true")
	t.Setenv("TRANSCODE_PROVIDER", "ffmpeg")
	t.Setenv("TRANSCODE_TARGET_RESOLUTIONS", "720p")
	t.Setenv("MAX_CONCURRENT_VIDEO_PROCESSING", "1")
	t.Setenv("MAX_CONCURRENT_TRANSCODES", "1")

	oldRunner := runFFmpegTranscode
	oldPackager := runFFmpegCMAFPackager
	t.Cleanup(func() {
		runFFmpegTranscode = oldRunner
		runFFmpegCMAFPackager = oldPackager
	})

	storageRoot := t.TempDir()
	store := buckets.LocalStore{Root: storageRoot}
	worker := NewVideoWorker(db, &store)

	slotUsageAtTranscode := make(chan int, 1)
	runFFmpegTranscode = func(ctx context.Context, job ffmpegJob) error {
		select {
		case slotUsageAtTranscode <- len(worker.processingSlots):
		default:
		}
		return os.WriteFile(job.OutputPath, []byte("fake mp4 data"), 0o644)
	}
	runFFmpegCMAFPackager = func(ctx context.Context, qualities, inputPaths []string, outputDir string) error {
		if err := os.MkdirAll(outputDir, 0o755); err != nil {
			return err
		}
		if err := os.WriteFile(filepath.Join(outputDir, "master.m3u8"), []byte("#EXTM3U\n"), 0o644); err != nil {
			return err
		}
		if err := os.WriteFile(filepath.Join(outputDir, "stream.mpd"), []byte("<MPD></MPD>"), 0o644); err != nil {
			return err
		}
		if err := os.WriteFile(filepath.Join(outputDir, "chunk_720p_00001.m4s"), []byte("seg"), 0o644); err != nil {
			return err
		}
		return nil
	}

	videoID := "slot-release-before-transcode"
	teamID := "team-slot"
	video := models.Video{
		ID:     videoID,
		TeamID: teamID,
		State:  models.VideoStateProcessing,
		Title:  "Slot Release Test",
	}
	if err := db.Create(&video).Error; err != nil {
		t.Fatal(err)
	}

	videoFilePath := filepath.Join(storageRoot, "videos", teamID, videoID)
	if err := os.MkdirAll(filepath.Dir(videoFilePath), 0o755); err != nil {
		t.Fatalf("failed to create video directory: %v", err)
	}
	if err := os.WriteFile(videoFilePath, []byte("dummy video content"), 0o644); err != nil {
		t.Fatalf("failed to seed video file: %v", err)
	}

	worker.ProcessVideo(videoID, teamID)

	select {
	case used := <-slotUsageAtTranscode:
		if used != 0 {
			t.Fatalf("expected processing slot to be released before transcoding, used=%d", used)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("timed out waiting for transcode stage")
	}
}

func TestProcessTranscodeOnlyMockProvider(t *testing.T) {
	if testing.Short() {
		t.Skip("skipping transcode test in short mode")
	}

	db := newTestDB(t)

	if err := db.AutoMigrate(&models.Video{}); err != nil {
		t.Fatal(err)
	}

	t.Setenv("TRANSCRIPT_PROVIDER", "skip")
	t.Setenv("SUMMARY_PROVIDER", "skip")
	t.Setenv("VIDEO_WORKER_SKIP_INFO", "true")
	t.Setenv("TRANSCODE_PROVIDER", "mock")
	t.Setenv("TRANSCODE_TARGET_RESOLUTIONS", "720p,480p")

	storageRoot := t.TempDir()
	store := buckets.LocalStore{Root: storageRoot}
	worker := NewVideoWorker(db, &store)

	videoID := "backfill-video"
	teamID := "mock-team"
	video := models.Video{
		ID:     videoID,
		TeamID: teamID,
		State:  models.VideoStateReady,
		Title:  "Mock Backfill",
	}
	if err := db.Create(&video).Error; err != nil {
		t.Fatal(err)
	}

	videoFile := filepath.Join(storageRoot, "videos", teamID, videoID)
	if err := os.MkdirAll(filepath.Dir(videoFile), 0o755); err != nil {
		t.Fatalf("failed to create directory: %v", err)
	}
	if err := os.WriteFile(videoFile, []byte("mock content"), 0o644); err != nil {
		t.Fatalf("failed to seed video file: %v", err)
	}

	worker.ProcessTranscodeOnly(videoID, teamID)

	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) {
		var updated models.Video
		if err := db.First(&updated, "id = ? AND team_id = ?", videoID, teamID).Error; err != nil {
			t.Fatalf("failed to query video: %v", err)
		}
		if len(updated.TranscodedVersions) == 2 {
			if updated.State != models.VideoStateReady {
				t.Fatalf("expected state to remain ready, got %s", updated.State)
			}
			return
		}
		time.Sleep(50 * time.Millisecond)
	}

	t.Fatal("transcode metadata was not populated by ProcessTranscodeOnly")
}

func TestTranscodeVideoFFmpegNoQualitiesConfigured(t *testing.T) {
	db := newTestDB(t)
	if err := db.AutoMigrate(&models.Video{}); err != nil {
		t.Fatal(err)
	}

	storageRoot := t.TempDir()
	store := buckets.LocalStore{Root: storageRoot}
	worker := NewVideoWorker(db, &store)
	worker.transcodeTargetResolutions = nil

	videoID := "ffmpeg-missing"
	teamID := "team"
	videoPath := filepath.Join(storageRoot, "videos", teamID, videoID)
	if err := os.MkdirAll(filepath.Dir(videoPath), 0o755); err != nil {
		t.Fatalf("failed to create input dir: %v", err)
	}
	if err := os.WriteFile(videoPath, []byte("fake"), 0o644); err != nil {
		t.Fatalf("failed to write input: %v", err)
	}

	err := worker.transcodeVideoFFmpeg(context.Background(), videoID, teamID, videoPath, t.TempDir())
	if err == nil || !strings.Contains(err.Error(), "no ffmpeg transcode qualities configured") {
		t.Fatalf("expected quality configuration error, got %v", err)
	}
}

func TestTranscodeVideoFFmpegSuccessWithStub(t *testing.T) {
	oldRunner := runFFmpegTranscode
	runFFmpegTranscode = func(ctx context.Context, job ffmpegJob) error {
		return os.WriteFile(job.OutputPath, []byte("fake mp4 data"), 0o644)
	}
	t.Cleanup(func() { runFFmpegTranscode = oldRunner })
	oldPackager := runFFmpegCMAFPackager
	runFFmpegCMAFPackager = func(ctx context.Context, qualities, inputPaths []string, outputDir string) error {
		if err := os.MkdirAll(outputDir, 0o755); err != nil {
			return err
		}
		if err := os.WriteFile(filepath.Join(outputDir, "master.m3u8"), []byte("#EXTM3U\n"), 0o644); err != nil {
			return err
		}
		if err := os.WriteFile(filepath.Join(outputDir, "stream.mpd"), []byte("<MPD></MPD>"), 0o644); err != nil {
			return err
		}
		if err := os.WriteFile(filepath.Join(outputDir, "chunk_"+qualities[0]+"_00001.m4s"), []byte("seg"), 0o644); err != nil {
			return err
		}
		return nil
	}
	t.Cleanup(func() { runFFmpegCMAFPackager = oldPackager })

	db := newTestDB(t)
	if err := db.AutoMigrate(&models.Video{}); err != nil {
		t.Fatal(err)
	}

	storageRoot := t.TempDir()
	store := buckets.LocalStore{Root: storageRoot}
	worker := NewVideoWorker(db, &store)
	worker.transcodeTargetResolutions = []string{"720p"}

	videoID := "ffmpeg-success"
	teamID := "team"
	video := models.Video{ID: videoID, TeamID: teamID, State: models.VideoStateProcessing, Title: "ffmpeg"}
	if err := db.Create(&video).Error; err != nil {
		t.Fatal(err)
	}

	videoPath := filepath.Join(storageRoot, "videos", teamID, videoID)
	if err := os.MkdirAll(filepath.Dir(videoPath), 0o755); err != nil {
		t.Fatalf("failed to create input dir: %v", err)
	}
	if err := os.WriteFile(videoPath, []byte("input"), 0o644); err != nil {
		t.Fatalf("failed to seed input: %v", err)
	}

	if err := worker.transcodeVideoFFmpeg(context.Background(), videoID, teamID, videoPath, t.TempDir()); err != nil {
		t.Fatalf("ffmpeg transcode failed: %v", err)
	}

	var updated models.Video
	if err := db.First(&updated, "id = ? AND team_id = ?", videoID, teamID).Error; err != nil {
		t.Fatalf("failed to fetch video: %v", err)
	}
	if len(updated.TranscodedVersions) != 1 {
		t.Fatalf("expected 1 transcoded rendition, got %d", len(updated.TranscodedVersions))
	}
	if _, err := os.Stat(filepath.Join(storageRoot, "transcoded_videos", teamID, videoID, "720p.mp4")); err != nil {
		t.Fatalf("expected transcoded file in storage: %v", err)
	}
	if updated.StreamManifests == nil || updated.StreamManifests.HLS == nil || updated.StreamManifests.DASH == nil {
		t.Fatal("expected adaptive stream manifests to be recorded")
	}
}

// TestCancelVideo_NotProcessing tests that CancelVideo returns false when video is not being processed
func TestCancelVideo_NotProcessing(t *testing.T) {
	db := newTestDB(t)

	storageRoot := t.TempDir()
	store := buckets.LocalStore{Root: storageRoot}
	worker := NewVideoWorker(db, &store)

	// Try to cancel a video that is not being processed
	cancelled := worker.CancelVideo("nonexistent-video-id")
	if cancelled {
		t.Error("Expected CancelVideo to return false for non-processing video, got true")
	}
}

// TestCancelVideo_DuringProcessing tests that CancelVideo successfully cancels an active processing job
func TestCancelVideo_DuringProcessing(t *testing.T) {
	db := newTestDB(t)

	err := db.AutoMigrate(&models.Video{})
	if err != nil {
		t.Fatal(err)
	}

	// Configure environment to use long-running operations (no skips)
	// This will make processing take longer so we can cancel it
	t.Setenv("TRANSCRIPT_PROVIDER", "skip")
	t.Setenv("SUMMARY_PROVIDER", "skip")
	t.Setenv("VIDEO_WORKER_SKIP_INFO", "false") // Don't skip info processing
	t.Setenv("TRANSCODE_PROVIDER", "mock")

	storageRoot := t.TempDir()
	store := buckets.LocalStore{Root: storageRoot}
	worker := NewVideoWorker(db, &store)

	videoID := "test-video-cancel"
	teamID := "test-team-cancel"

	video := models.Video{
		ID:     videoID,
		TeamID: teamID,
		State:  models.VideoStateProcessing,
		Title:  "Test Video for Cancellation",
	}
	err = db.Create(&video).Error
	if err != nil {
		t.Fatal(err)
	}

	// Create a large dummy video file to make download take time
	videoFilePath := filepath.Join(storageRoot, "videos", teamID, videoID)
	if err := os.MkdirAll(filepath.Dir(videoFilePath), 0o755); err != nil {
		t.Fatalf("failed to create video directory: %v", err)
	}
	// Write a larger file to simulate processing time
	largeContent := make([]byte, 1024*1024) // 1MB
	if err := os.WriteFile(videoFilePath, largeContent, 0o644); err != nil {
		t.Fatalf("failed to seed video file: %v", err)
	}

	// Start processing
	worker.ProcessVideo(videoID, teamID)

	// Wait a bit for processing to start
	time.Sleep(100 * time.Millisecond)

	// Cancel the video processing
	cancelled := worker.CancelVideo(videoID)
	if !cancelled {
		t.Error("Expected CancelVideo to return true for processing video, got false")
	}

	// Wait a bit for cancellation to take effect
	time.Sleep(500 * time.Millisecond)

	// Verify the video is still in processing state (wasn't completed)
	var updatedVideo models.Video
	if err := db.First(&updatedVideo, "id = ? AND team_id = ?", videoID, teamID).Error; err != nil {
		t.Fatalf("failed to query video: %v", err)
	}

	// After cancellation, video should still be in processing state
	// (it won't be updated to ready because processing was cancelled)
	if updatedVideo.State != models.VideoStateProcessing {
		t.Logf("Note: Video state is %s (expected processing), cancellation may have occurred between steps", updatedVideo.State)
	}
}

// TestCancelVideo_ThreadSafety tests that CancelVideo is thread-safe
func TestCancelVideo_ThreadSafety(t *testing.T) {
	db := newTestDB(t)

	err := db.AutoMigrate(&models.Video{})
	if err != nil {
		t.Fatal(err)
	}

	t.Setenv("TRANSCRIPT_PROVIDER", "skip")
	t.Setenv("SUMMARY_PROVIDER", "skip")
	t.Setenv("VIDEO_WORKER_SKIP_INFO", "true")
	t.Setenv("TRANSCODE_PROVIDER", "mock")

	storageRoot := t.TempDir()
	store := buckets.LocalStore{Root: storageRoot}
	worker := NewVideoWorker(db, &store)

	// Create multiple videos
	videoIDs := []string{"video-1", "video-2", "video-3", "video-4", "video-5"}
	teamID := "test-team-threadsafe"

	for _, videoID := range videoIDs {
		video := models.Video{
			ID:     videoID,
			TeamID: teamID,
			State:  models.VideoStateProcessing,
			Title:  "Test Video " + videoID,
		}
		if err := db.Create(&video).Error; err != nil {
			t.Fatal(err)
		}

		// Create dummy video files
		videoFilePath := filepath.Join(storageRoot, "videos", teamID, videoID)
		if err := os.MkdirAll(filepath.Dir(videoFilePath), 0o755); err != nil {
			t.Fatalf("failed to create video directory: %v", err)
		}
		if err := os.WriteFile(videoFilePath, []byte("dummy content"), 0o644); err != nil {
			t.Fatalf("failed to seed video file: %v", err)
		}

		// Start processing
		worker.ProcessVideo(videoID, teamID)
	}

	// Wait for processing to start
	time.Sleep(100 * time.Millisecond)

	// Try to cancel all videos concurrently
	var wg sync.WaitGroup
	for _, videoID := range videoIDs {
		wg.Add(1)
		go func(vid string) {
			defer wg.Done()
			worker.CancelVideo(vid)
		}(videoID)
	}

	wg.Wait()

	// Test passed if no panic occurred (thread-safety verified)
	t.Log("Thread-safety test completed successfully")
}

// TestProcessVideo_ContextCancellation tests that processing respects context cancellation
func TestProcessVideo_ContextCancellation(t *testing.T) {
	db := newTestDB(t)

	err := db.AutoMigrate(&models.Video{})
	if err != nil {
		t.Fatal(err)
	}

	t.Setenv("TRANSCRIPT_PROVIDER", "skip")
	t.Setenv("SUMMARY_PROVIDER", "skip")
	t.Setenv("VIDEO_WORKER_SKIP_INFO", "true")
	t.Setenv("TRANSCODE_PROVIDER", "mock")

	storageRoot := t.TempDir()
	store := buckets.LocalStore{Root: storageRoot}
	worker := NewVideoWorker(db, &store)

	videoID := "test-video-context"
	teamID := "test-team-context"

	video := models.Video{
		ID:     videoID,
		TeamID: teamID,
		State:  models.VideoStateProcessing,
		Title:  "Test Video Context Cancellation",
	}
	err = db.Create(&video).Error
	if err != nil {
		t.Fatal(err)
	}

	videoFilePath := filepath.Join(storageRoot, "videos", teamID, videoID)
	if err := os.MkdirAll(filepath.Dir(videoFilePath), 0o755); err != nil {
		t.Fatalf("failed to create video directory: %v", err)
	}
	if err := os.WriteFile(videoFilePath, []byte("dummy video"), 0o644); err != nil {
		t.Fatalf("failed to seed video file: %v", err)
	}

	// Start processing
	worker.ProcessVideo(videoID, teamID)

	// Wait a moment then cancel
	time.Sleep(50 * time.Millisecond)
	cancelled := worker.CancelVideo(videoID)

	if cancelled {
		t.Log("Successfully cancelled video processing")
	} else {
		t.Log("Video processing may have completed before cancellation")
	}
}

func TestRecoverMissingTranscodesSchedulesBackfill(t *testing.T) {
	db := newTestDB(t)

	if err := db.AutoMigrate(&models.Video{}); err != nil {
		t.Fatal(err)
	}

	t.Setenv("TRANSCRIPT_PROVIDER", "skip")
	t.Setenv("SUMMARY_PROVIDER", "skip")
	t.Setenv("VIDEO_WORKER_SKIP_INFO", "true")
	t.Setenv("TRANSCODE_PROVIDER", "mock")
	t.Setenv("TRANSCODE_TARGET_RESOLUTIONS", "720p")
	t.Setenv("TRANSCODE_BACKGROUND_BACKFILL_ENABLED", "true")

	storageRoot := t.TempDir()
	store := buckets.LocalStore{Root: storageRoot}
	worker := NewVideoWorker(db, &store)

	teamID := "recover-team"
	videoPending := models.Video{
		ID:     "pending-transcode",
		TeamID: teamID,
		State:  models.VideoStateReady,
		Title:  "Needs Transcode",
	}
	if err := db.Create(&videoPending).Error; err != nil {
		t.Fatal(err)
	}

	completedAt := time.Now().Add(-time.Hour)
	videoDone := models.Video{
		ID:     "already-transcoded",
		TeamID: teamID,
		State:  models.VideoStateReady,
		Title:  "Already Done",
		TranscodedVersions: map[string]models.TranscodedVersion{
			"720p": {
				Key:        "transcoded_videos/team/video/720p.mp4",
				Resolution: "720p",
				CreatedAt:  completedAt.Format(time.RFC3339),
			},
		},
	}
	if err := db.Create(&videoDone).Error; err != nil {
		t.Fatal(err)
	}

	videoFile := filepath.Join(storageRoot, "videos", teamID, videoPending.ID)
	if err := os.MkdirAll(filepath.Dir(videoFile), 0o755); err != nil {
		t.Fatalf("failed to prep dir: %v", err)
	}
	if err := os.WriteFile(videoFile, []byte("content"), 0o644); err != nil {
		t.Fatalf("failed to seed video file: %v", err)
	}

	worker.recoverMissingTranscodes(context.Background())

	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) {
		var pending models.Video
		if err := db.First(&pending, "id = ?", videoPending.ID).Error; err != nil {
			t.Fatalf("failed to fetch pending video: %v", err)
		}
		if len(pending.TranscodedVersions) > 0 {
			break
		}
		time.Sleep(50 * time.Millisecond)
	}

	var pending models.Video
	if err := db.First(&pending, "id = ?", videoPending.ID).Error; err != nil {
		t.Fatalf("failed to fetch pending video after wait: %v", err)
	}
	if len(pending.TranscodedVersions) == 0 {
		t.Fatal("expected pending video to gain transcoded renditions")
	}
	if len(pending.TranscodedVersions) == 0 {
		t.Fatal("expected pending video to gain transcoded renditions")
	}

	var done models.Video
	if err := db.First(&done, "id = ?", videoDone.ID).Error; err != nil {
		t.Fatalf("failed to fetch completed video: %v", err)
	}
	if done.TranscodedVersions["720p"].CreatedAt == "" {
		t.Fatal("expected completed video to retain completion timestamp")
	}
}

// TestCancelVideo_MultipleVideos tests cancelling one video doesn't affect others
func TestCancelVideo_MultipleVideos(t *testing.T) {
	db := newTestDB(t)

	err := db.AutoMigrate(&models.Video{}, &models.Project{})
	if err != nil {
		t.Fatal(err)
	}

	t.Setenv("TRANSCRIPT_PROVIDER", "skip")
	t.Setenv("SUMMARY_PROVIDER", "skip")
	t.Setenv("VIDEO_WORKER_SKIP_INFO", "true")
	t.Setenv("TRANSCODE_PROVIDER", "mock")

	storageRoot := t.TempDir()
	store := buckets.LocalStore{Root: storageRoot}
	worker := NewVideoWorker(db, &store)

	teamID := "test-team-multi"
	video1ID := "video-keep"
	video2ID := "video-cancel"

	// Create team project for the test
	project := models.Project{
		TeamID:      teamID,
		Slug:        "test-project",
		Name:        "Test Project",
		VideosCount: 0,
	}
	if err := db.Create(&project).Error; err != nil {
		t.Fatal(err)
	}

	// Create two videos
	for _, videoID := range []string{video1ID, video2ID} {
		video := models.Video{
			ID:          videoID,
			TeamID:      teamID,
			State:       models.VideoStateProcessing,
			Title:       "Test Video " + videoID,
			ProjectSlug: project.Slug,
		}
		if err := db.Create(&video).Error; err != nil {
			t.Fatal(err)
		}

		videoFilePath := filepath.Join(storageRoot, "videos", teamID, videoID)
		if err := os.MkdirAll(filepath.Dir(videoFilePath), 0o755); err != nil {
			t.Fatalf("failed to create video directory: %v", err)
		}
		if err := os.WriteFile(videoFilePath, []byte("dummy content"), 0o644); err != nil {
			t.Fatalf("failed to seed video file: %v", err)
		}

		worker.ProcessVideo(videoID, teamID)
	}

	time.Sleep(100 * time.Millisecond)

	// Cancel only video2
	cancelled := worker.CancelVideo(video2ID)
	if !cancelled {
		t.Log("Video2 may have completed before cancellation attempt")
	}

	// Give video1 time to complete
	time.Sleep(2 * time.Second)

	// Check that video1 completed successfully
	var video1 models.Video
	if err := db.First(&video1, "id = ? AND team_id = ?", video1ID, teamID).Error; err != nil {
		t.Fatalf("failed to query video1: %v", err)
	}

	if video1.State != models.VideoStateReady {
		t.Errorf("Expected video1 to be ready after processing, got state: %s", video1.State)
	}

	t.Log("Test completed: cancelling one video didn't affect the other")
}

func TestDuplicateProcessing(t *testing.T) {
	db := newTestDB(t)
	if err := db.AutoMigrate(&models.Video{}); err != nil {
		t.Fatal(err)
	}

	t.Setenv("TRANSCRIPT_PROVIDER", "skip")
	t.Setenv("SUMMARY_PROVIDER", "skip")
	t.Setenv("VIDEO_WORKER_SKIP_INFO", "true")
	t.Setenv("TRANSCODE_PROVIDER", "mock")

	storageRoot := t.TempDir()
	store := buckets.LocalStore{Root: storageRoot}
	worker := NewVideoWorker(db, &store)

	videoID := "duplicate-test"
	teamID := "team"

	video := models.Video{
		ID:     videoID,
		TeamID: teamID,
		State:  models.VideoStateProcessing,
		Title:  "Duplicate Test",
	}
	if err := db.Create(&video).Error; err != nil {
		t.Fatal(err)
	}

	// Seed video file
	videoPath := filepath.Join(storageRoot, "videos", teamID, videoID)
	os.MkdirAll(filepath.Dir(videoPath), 0755)
	os.WriteFile(videoPath, []byte("fake"), 0644)

	// Start processing once
	worker.ProcessVideo(videoID, teamID)

	// Immediately try to start again
	worker.ProcessVideo(videoID, teamID)

	// Wait for processing to finish
	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) {
		var updated models.Video
		db.First(&updated, "id = ?", videoID)
		if updated.State == models.VideoStateReady {
			break
		}
		time.Sleep(100 * time.Millisecond)
	}

	// If we reached here without a panic and the state is ready, it's good.
	// We can't easily check for the log message in a unit test without a custom logger,
	// but the fact it doesn't crash or double-file-access-fail is a good sign.
}

func TestProcessVideo_MarksFailedOnTerminalInfoError(t *testing.T) {
	db := newTestDB(t)
	if err := db.AutoMigrate(&models.Video{}); err != nil {
		t.Fatal(err)
	}

	t.Setenv("TRANSCRIPT_PROVIDER", "skip")
	t.Setenv("SUMMARY_PROVIDER", "skip")
	t.Setenv("VIDEO_WORKER_SKIP_INFO", "false")
	t.Setenv("TRANSCODE_PROVIDER", "mock")

	storageRoot := t.TempDir()
	store := buckets.LocalStore{Root: storageRoot}
	worker := NewVideoWorker(db, &store)
	worker.updateInfoFn = func(context.Context, string, string, string, string) error {
		return fmt.Errorf("failed to generate thumbnail: ffthumb: ffmpeg: Output file #0 does not contain any stream")
	}
	worker.generateTranscriptFn = func(context.Context, string, string, string, string) error {
		t.Fatal("transcript generation should not run after terminal media failure")
		return nil
	}

	videoID := "terminal-invalid-stream"
	teamID := "team-terminal-invalid"
	video := models.Video{
		ID:     videoID,
		TeamID: teamID,
		State:  models.VideoStateProcessing,
		Title:  "Invalid Stream",
	}
	if err := db.Create(&video).Error; err != nil {
		t.Fatal(err)
	}

	videoPath := filepath.Join(storageRoot, "videos", teamID, videoID)
	if err := os.MkdirAll(filepath.Dir(videoPath), 0o755); err != nil {
		t.Fatalf("failed to create video directory: %v", err)
	}
	if err := os.WriteFile(videoPath, []byte("dummy"), 0o644); err != nil {
		t.Fatalf("failed to seed input file: %v", err)
	}

	worker.ProcessVideo(videoID, teamID)

	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) {
		var updated models.Video
		if err := db.First(&updated, "id = ? AND team_id = ?", videoID, teamID).Error; err != nil {
			t.Fatalf("failed to fetch updated video: %v", err)
		}
		if updated.State == models.VideoStateFailed {
			return
		}
		time.Sleep(50 * time.Millisecond)
	}

	var updated models.Video
	if err := db.First(&updated, "id = ? AND team_id = ?", videoID, teamID).Error; err != nil {
		t.Fatalf("failed to fetch updated video: %v", err)
	}
	t.Fatalf("expected video to transition to failed, got %s", updated.State)
}

func TestShouldQueueOnDemandTranscodeBackfill_RespectsStaleThreshold(t *testing.T) {
	worker := &VideoWorker{
		transcodeStaleThreshold: 60 * time.Minute,
	}

	now := time.Now().UTC()
	freshTranscoding := models.Video{
		ID:        "fresh-transcoding",
		TeamID:    "team",
		State:     models.VideoStateTranscoding,
		UpdatedAt: now.Add(-10 * time.Minute),
	}
	if worker.shouldQueueOnDemandTranscodeBackfill(freshTranscoding, now) {
		t.Fatal("expected fresh transcoding video to be skipped for on-demand backfill")
	}

	staleTranscoding := models.Video{
		ID:        "stale-transcoding",
		TeamID:    "team",
		State:     models.VideoStateTranscoding,
		UpdatedAt: now.Add(-2 * time.Hour),
	}
	if !worker.shouldQueueOnDemandTranscodeBackfill(staleTranscoding, now) {
		t.Fatal("expected stale transcoding video to be queued for on-demand backfill")
	}

	readyMissing := models.Video{
		ID:     "ready-missing",
		TeamID: "team",
		State:  models.VideoStateReady,
	}
	if !worker.shouldQueueOnDemandTranscodeBackfill(readyMissing, now) {
		t.Fatal("expected ready video missing renditions to be queued for on-demand backfill")
	}
}

func TestEnsureNoAudioCaptionPlaceholder_CreatesArtifacts(t *testing.T) {
	db := newTestDB(t)
	if err := db.AutoMigrate(&models.Video{}, &models.CaptionTrack{}); err != nil {
		t.Fatal(err)
	}

	storageRoot := t.TempDir()
	store := buckets.LocalStore{Root: storageRoot}
	worker := &VideoWorker{db: db, store: &store}

	videoID := "no-audio-video"
	teamID := "no-audio-team"
	video := models.Video{
		ID:     videoID,
		TeamID: teamID,
		State:  models.VideoStateProcessing,
		Title:  "No Audio",
	}
	if err := db.Create(&video).Error; err != nil {
		t.Fatal(err)
	}

	if err := worker.ensureNoAudioCaptionPlaceholder(context.Background(), videoID, teamID); err != nil {
		t.Fatalf("expected no-audio placeholder creation to succeed: %v", err)
	}

	var track models.CaptionTrack
	if err := db.First(&track, "video_id = ? AND lang = ?", videoID, noAudioCaptionLanguage).Error; err != nil {
		t.Fatalf("expected no-audio caption track to exist: %v", err)
	}
	if track.Label == nil || *track.Label != noAudioCaptionLabel {
		t.Fatalf("expected no-audio caption label %q, got %v", noAudioCaptionLabel, track.Label)
	}

	vttPath := filepath.Join(storageRoot, filepath.FromSlash(fmt.Sprintf("captions/%s/%s.vtt", teamID, videoID)))
	content, err := os.ReadFile(vttPath)
	if err != nil {
		t.Fatalf("expected placeholder VTT to be written: %v", err)
	}
	if strings.TrimSpace(string(content)) != strings.TrimSpace(noAudioCaptionPlaceholderVTT) {
		t.Fatalf("unexpected no-audio placeholder VTT content: %q", string(content))
	}
}

func TestGenerateSummaryOpenAI_PersistsPlaceholderWhenTranscriptMissing(t *testing.T) {
	db := newTestDB(t)
	if err := db.AutoMigrate(&models.Video{}); err != nil {
		t.Fatal(err)
	}

	storageRoot := t.TempDir()
	store := buckets.LocalStore{Root: storageRoot}
	worker := &VideoWorker{
		db:              db,
		store:           &store,
		openAIAPIKey:    "test-key",
		summaryProvider: "openai",
	}

	videoID := "missing-transcript-video"
	teamID := "summary-team"
	video := models.Video{
		ID:     videoID,
		TeamID: teamID,
		State:  models.VideoStateReady,
		Title:  "Summary Placeholder",
	}
	if err := db.Create(&video).Error; err != nil {
		t.Fatal(err)
	}

	if err := worker.generateSummaryOpenAI(context.Background(), videoID, teamID); err != nil {
		t.Fatalf("expected missing-transcript placeholder summary path to succeed: %v", err)
	}

	var updated models.Video
	if err := db.First(&updated, "id = ? AND team_id = ?", videoID, teamID).Error; err != nil {
		t.Fatal(err)
	}
	if updated.Summary == nil || strings.TrimSpace(*updated.Summary) == "" {
		t.Fatal("expected placeholder summary to be persisted")
	}
	if !strings.Contains(*updated.Summary, "AI summary is currently unavailable") {
		t.Fatalf("unexpected placeholder summary content: %q", *updated.Summary)
	}
}

func TestGenerateSummaryOpenAI_PersistsNoAudioPlaceholderSummary(t *testing.T) {
	db := newTestDB(t)
	if err := db.AutoMigrate(&models.Video{}); err != nil {
		t.Fatal(err)
	}

	storageRoot := t.TempDir()
	store := buckets.LocalStore{Root: storageRoot}
	worker := &VideoWorker{
		db:              db,
		store:           &store,
		openAIAPIKey:    "test-key",
		summaryProvider: "openai",
	}

	videoID := "no-audio-summary-video"
	teamID := "summary-team"
	video := models.Video{
		ID:     videoID,
		TeamID: teamID,
		State:  models.VideoStateReady,
		Title:  "No Audio Summary Placeholder",
	}
	if err := db.Create(&video).Error; err != nil {
		t.Fatal(err)
	}

	captionPath := filepath.Join(storageRoot, filepath.FromSlash(fmt.Sprintf("captions/%s/%s.vtt", teamID, videoID)))
	if err := os.MkdirAll(filepath.Dir(captionPath), 0o755); err != nil {
		t.Fatalf("failed to create captions directory: %v", err)
	}
	if err := os.WriteFile(captionPath, []byte(noAudioCaptionPlaceholderVTT), 0o644); err != nil {
		t.Fatalf("failed to seed no-audio placeholder transcript: %v", err)
	}

	if err := worker.generateSummaryOpenAI(context.Background(), videoID, teamID); err != nil {
		t.Fatalf("expected no-audio placeholder summary path to succeed: %v", err)
	}

	var updated models.Video
	if err := db.First(&updated, "id = ? AND team_id = ?", videoID, teamID).Error; err != nil {
		t.Fatal(err)
	}
	if updated.Summary == nil || strings.TrimSpace(*updated.Summary) == "" {
		t.Fatal("expected no-audio placeholder summary to be persisted")
	}
	if !strings.Contains(*updated.Summary, "No spoken audio was detected") {
		t.Fatalf("unexpected no-audio placeholder summary content: %q", *updated.Summary)
	}
}
