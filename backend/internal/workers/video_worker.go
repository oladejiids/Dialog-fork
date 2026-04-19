package workers

import (
	"bytes"
	"context"
	"crypto/sha256"
	"crypto/tls"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"image/jpeg"
	"image/png"
	"io"
	"log/slog"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/7fffffff/ffthumb"
	"github.com/IDS-Company/Ascents-Dialog/backend/internal/buckets"
	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/nfnt/resize"
	openai "github.com/sashabaranov/go-openai"
	"gorm.io/gorm"
)

// VideoWorker handles video processing tasks
type VideoWorker struct {
	db                                 *gorm.DB
	store                              buckets.ObjectStore
	openAIAPIKey                       string
	openAIBaseURL                      string
	openAIClient                       *openai.Client // Reusable HTTP client to prevent connection pool multiplication
	transcriptProvider                 string
	summaryProvider                    string
	summaryModel                       string
	transcodeProvider                  string
	transcodeTargetResolutions         []string
	transcodePollInterval              time.Duration
	transcodeMaxRetries                int
	transcodeRetryDelay                time.Duration
	transcodeBackfillEnabled           bool
	transcodeBackgroundBackfillEnabled bool
	transcodeBackfillBatchSize         int
	transcodeStaleThreshold            time.Duration
	transcodeRequeueCooldown           time.Duration
	transcodeCleanupEnabled            bool
	transcodeLocation                  string
	gcpBucket                          string
	gcpCredentialsJSON                 []byte
	gcpTranscoderProject               string
	skipInfoProcessing                 bool
	processingSlots                    chan struct{}                 // Semaphore to limit concurrent video processing
	transcodeSlots                     chan struct{}                 // Semaphore to limit concurrent transcode jobs
	cancelFuncs                        map[string]context.CancelFunc // Map of videoID to cancel functions
	cancelMutex                        sync.RWMutex                  // Protects cancelFuncs map
	backfillQueueTimes                 map[string]time.Time
	backfillMutex                      sync.Mutex
	updateInfoFn                       func(context.Context, string, string, string, string) error
	generateTranscriptFn               func(context.Context, string, string, string, string) error
	generateSummaryFn                  func(context.Context, string, string, string, string) error
}

// NewVideoWorker creates a new video worker instance
func NewVideoWorker(db *gorm.DB, store buckets.ObjectStore) *VideoWorker {
	provider := strings.ToLower(os.Getenv("TRANSCRIPT_PROVIDER"))
	if provider == "" {
		provider = "openai"
	}

	summaryProvider := strings.ToLower(os.Getenv("SUMMARY_PROVIDER"))
	if summaryProvider == "" {
		summaryProvider = "openai"
	}

	summaryModel := strings.TrimSpace(os.Getenv("SUMMARY_MODEL"))
	if summaryModel == "" {
		summaryModel = "gpt-4o-mini"
	}

	transcodeProvider := strings.ToLower(os.Getenv("TRANSCODE_PROVIDER"))
	if transcodeProvider == "" {
		transcodeProvider = "ffmpeg"
	}

	// Parse transcode target resolutions from ENV (comma-separated)
	transcodeTargetResolutionsEnv := strings.TrimSpace(os.Getenv("TRANSCODE_TARGET_RESOLUTIONS"))
	var transcodeTargetResolutions []string
	if transcodeTargetResolutionsEnv != "" {
		for _, q := range strings.Split(transcodeTargetResolutionsEnv, ",") {
			if trimmed := strings.TrimSpace(q); trimmed != "" {
				transcodeTargetResolutions = append(transcodeTargetResolutions, trimmed)
			}
		}
	}
	if len(transcodeTargetResolutions) == 0 {
		// Default resolutions if none specified
		transcodeTargetResolutions = []string{"1080p", "720p", "480p"}
	}

	transcodePollInterval := 15 * time.Second
	if v := strings.TrimSpace(os.Getenv("TRANSCODE_POLL_INTERVAL_SECONDS")); v != "" {
		if parsed, err := strconv.Atoi(v); err == nil && parsed > 0 {
			transcodePollInterval = time.Duration(parsed) * time.Second
		}
	}

	transcodeMaxRetries := 3
	if v := strings.TrimSpace(os.Getenv("TRANSCODE_MAX_RETRIES")); v != "" {
		if parsed, err := strconv.Atoi(v); err == nil && parsed >= 0 {
			transcodeMaxRetries = parsed
		}
	}

	transcodeRetryDelay := 30 * time.Second
	if v := strings.TrimSpace(os.Getenv("TRANSCODE_RETRY_DELAY_SECONDS")); v != "" {
		if parsed, err := strconv.Atoi(v); err == nil && parsed >= 0 {
			transcodeRetryDelay = time.Duration(parsed) * time.Second
		}
	}

	transcodeBackfillEnabled := true
	if v := strings.TrimSpace(os.Getenv("TRANSCODE_BACKFILL_ENABLED")); v != "" {
		switch strings.ToLower(v) {
		case "0", "false", "no", "off":
			transcodeBackfillEnabled = false
		case "1", "true", "yes", "on":
			transcodeBackfillEnabled = true
		}
	}

	transcodeBackgroundBackfillEnabled := false
	if v := strings.TrimSpace(os.Getenv("TRANSCODE_BACKGROUND_BACKFILL_ENABLED")); v != "" {
		switch strings.ToLower(v) {
		case "0", "false", "no", "off":
			transcodeBackgroundBackfillEnabled = false
		case "1", "true", "yes", "on":
			transcodeBackgroundBackfillEnabled = true
		}
	}

	transcodeBackfillBatchSize := 6
	if v := strings.TrimSpace(os.Getenv("TRANSCODE_BACKFILL_BATCH_SIZE")); v != "" {
		if parsed, err := strconv.Atoi(v); err == nil && parsed > 0 {
			transcodeBackfillBatchSize = parsed
		}
	}

	transcodeCleanupEnabled := true
	if v := strings.TrimSpace(os.Getenv("TRANSCODE_CLEANUP_ENABLED")); v != "" {
		switch strings.ToLower(v) {
		case "0", "false", "no", "off":
			transcodeCleanupEnabled = false
		case "1", "true", "yes", "on":
			transcodeCleanupEnabled = true
		}
	}

	transcodeStaleThreshold := 60 * time.Minute
	if v := strings.TrimSpace(os.Getenv("TRANSCODE_STALE_TRANSCODING_THRESHOLD_MINUTES")); v != "" {
		if parsed, err := strconv.Atoi(v); err == nil && parsed > 0 {
			transcodeStaleThreshold = time.Duration(parsed) * time.Minute
		}
	}

	transcodeRequeueCooldown := 15 * time.Minute
	if v := strings.TrimSpace(os.Getenv("TRANSCODE_BACKFILL_REQUEUE_COOLDOWN_SECONDS")); v != "" {
		if parsed, err := strconv.Atoi(v); err == nil && parsed >= 0 {
			transcodeRequeueCooldown = time.Duration(parsed) * time.Second
		}
	}

	transcodeLocation := strings.TrimSpace(os.Getenv("TRANSCODE_LOCATION"))
	if transcodeLocation == "" {
		transcodeLocation = "us-central1"
	}

	gcpBucket := strings.TrimSpace(os.Getenv("GCP_BUCKET"))
	if gcpBucket == "" {
		gcpBucket = strings.TrimSpace(os.Getenv("S3_BUCKET"))
	}

	var (
		gcpCredentialsJSON   []byte
		gcpTranscoderProject string
	)
	gcpCredentialsPath := strings.TrimSpace(os.Getenv("GCP_CREDENTIALS_FILE"))
	if gcpCredentialsPath == "" {
		gcpCredentialsPath = strings.TrimSpace(os.Getenv("GOOGLE_APPLICATION_CREDENTIALS"))
	}
	if gcpCredentialsPath != "" {
		if data, err := os.ReadFile(gcpCredentialsPath); err != nil {
			slog.Warn("video worker: unable to read GCP credentials", "path", gcpCredentialsPath, "error", err)
		} else {
			gcpCredentialsJSON = data
			var meta struct {
				ProjectID string `json:"project_id"`
			}
			if err := json.Unmarshal(data, &meta); err != nil {
				slog.Warn("video worker: unable to parse GCP credentials", "path", gcpCredentialsPath, "error", err)
			} else {
				gcpTranscoderProject = strings.TrimSpace(meta.ProjectID)
			}
		}
	}

	skipInfo := strings.EqualFold(strings.TrimSpace(os.Getenv("VIDEO_WORKER_SKIP_INFO")), "true")

	// Configure maximum concurrent video processing jobs
	maxConcurrentJobs := 3 // Safe default for 8GB RAM systems
	if envMax := os.Getenv("MAX_CONCURRENT_VIDEO_PROCESSING"); envMax != "" {
		if parsed, err := strconv.Atoi(envMax); err == nil && parsed > 0 {
			maxConcurrentJobs = parsed
		}
	}

	maxConcurrentTranscodes := 1
	if envMax := os.Getenv("MAX_CONCURRENT_TRANSCODES"); envMax != "" {
		if parsed, err := strconv.Atoi(envMax); err == nil && parsed > 0 {
			maxConcurrentTranscodes = parsed
		}
	}

	// Initialize OpenAI client once to reuse HTTP connection pool
	var openAIClient *openai.Client
	apiKey := strings.TrimSpace(os.Getenv("OPENAI_API_KEY"))
	openAIBaseURL := strings.TrimSpace(os.Getenv("OPENAI_BASE_URL"))
	if apiKey != "" {
		// Create HTTP client with explicit TLS 1.2+ configuration
		// This fixes "tls: protocol version not supported" errors
		httpClient := &http.Client{
			Transport: &http.Transport{
				TLSClientConfig: &tls.Config{
					MinVersion: tls.VersionTLS12,
				},
			},
		}

		config := buildOpenAIClientConfig(apiKey, openAIBaseURL, httpClient)
		openAIClient = openai.NewClientWithConfig(config)
	}

	slog.Info("video worker initialized",
		"max_concurrent_jobs", maxConcurrentJobs,
		"max_concurrent_transcodes", maxConcurrentTranscodes,
		"transcript_provider", provider,
		"summary_provider", summaryProvider,
		"transcode_provider", transcodeProvider,
		"transcode_target_resolutions", transcodeTargetResolutions,
		"transcode_poll_interval", transcodePollInterval,
		"transcode_max_retries", transcodeMaxRetries,
		"transcode_backfill_enabled", transcodeBackfillEnabled,
		"transcode_background_backfill_enabled", transcodeBackgroundBackfillEnabled,
		"transcode_backfill_batch_size", transcodeBackfillBatchSize,
		"transcode_stale_threshold", transcodeStaleThreshold,
		"transcode_requeue_cooldown", transcodeRequeueCooldown,
		"transcode_cleanup_enabled", transcodeCleanupEnabled,
		"transcode_location", transcodeLocation,
		"openai_base_url", openAIBaseURL)

	worker := &VideoWorker{
		db:                                 db,
		store:                              store,
		openAIAPIKey:                       apiKey,
		openAIBaseURL:                      openAIBaseURL,
		openAIClient:                       openAIClient,
		transcriptProvider:                 provider,
		summaryProvider:                    summaryProvider,
		summaryModel:                       summaryModel,
		transcodeProvider:                  transcodeProvider,
		transcodeTargetResolutions:         transcodeTargetResolutions,
		transcodePollInterval:              transcodePollInterval,
		transcodeMaxRetries:                transcodeMaxRetries,
		transcodeRetryDelay:                transcodeRetryDelay,
		transcodeBackfillEnabled:           transcodeBackfillEnabled,
		transcodeBackgroundBackfillEnabled: transcodeBackgroundBackfillEnabled,
		transcodeBackfillBatchSize:         transcodeBackfillBatchSize,
		transcodeStaleThreshold:            transcodeStaleThreshold,
		transcodeRequeueCooldown:           transcodeRequeueCooldown,
		transcodeCleanupEnabled:            transcodeCleanupEnabled,
		transcodeLocation:                  transcodeLocation,
		gcpBucket:                          gcpBucket,
		gcpCredentialsJSON:                 gcpCredentialsJSON,
		gcpTranscoderProject:               gcpTranscoderProject,
		skipInfoProcessing:                 skipInfo,
		processingSlots:                    make(chan struct{}, maxConcurrentJobs),
		transcodeSlots:                     make(chan struct{}, maxConcurrentTranscodes),
		cancelFuncs:                        make(map[string]context.CancelFunc),
		backfillQueueTimes:                 make(map[string]time.Time),
	}
	worker.updateInfoFn = worker.updateInfo
	worker.generateTranscriptFn = worker.generateTranscript
	worker.generateSummaryFn = worker.generateSummary
	return worker
}

func buildOpenAIClientConfig(apiKey, baseURL string, httpClient *http.Client) openai.ClientConfig {
	config := openai.DefaultConfig(apiKey)
	if trimmedBaseURL := strings.TrimRight(strings.TrimSpace(baseURL), "/"); trimmedBaseURL != "" {
		config.BaseURL = trimmedBaseURL
	}
	if httpClient != nil {
		config.HTTPClient = httpClient
	}
	return config
}

// ProcessVideo starts processing a video in a goroutine
func (w *VideoWorker) ProcessVideo(videoID, teamID string) {
	go func() {
		logger := slog.With("video_id", videoID, "team_id", teamID)

		// Check if video is already being processed
		w.cancelMutex.RLock()
		_, alreadyProcessing := w.cancelFuncs[videoID]
		w.cancelMutex.RUnlock()

		if alreadyProcessing {
			logger.Info("Video already being processed, skipping duplicate request")
			return
		}

		// Acquire a processing slot with timeout (non-blocking)
		slotAcquired := false
		releaseProcessingSlot := func() {
			if slotAcquired {
				<-w.processingSlots
				slotAcquired = false
			}
		}
		select {
		case w.processingSlots <- struct{}{}:
			slotAcquired = true
		case <-time.After(5 * time.Second):
			logger.Warn("Failed to acquire processing slot within timeout, all slots may be busy")
			return
		}

		// Ensure slot is always released, even on panic
		defer func() {
			releaseProcessingSlot()
			if r := recover(); r != nil {
				logger.Error("Panic in video processing, slot released", "panic", r)
			}
		}()

		// Create a cancellable context with overall timeout (2 hours max)
		ctx, cancel := context.WithTimeout(context.Background(), 2*time.Hour)
		defer cancel()

		// Register the cancel function so we can cancel this job if the video is deleted
		w.cancelMutex.Lock()
		w.cancelFuncs[videoID] = cancel
		w.cancelMutex.Unlock()

		// Clean up the cancel function when done
		defer func() {
			w.cancelMutex.Lock()
			delete(w.cancelFuncs, videoID)
			w.cancelMutex.Unlock()
		}()

		logger.Info("Starting video processing")

		// Check if context already cancelled (timeout or cancellation)
		if ctx.Err() != nil {
			logger.Info("Video processing cancelled before starting", "reason", ctx.Err())
			return
		}

		tmpDir, err := os.MkdirTemp("", "video_process_"+videoID)
		if err != nil {
			logger.Error("Failed to create processing directory", "error", err)
			return
		}
		defer func() {
			if err := os.RemoveAll(tmpDir); err != nil {
				logger.Warn("Failed to clean up processing directory", "error", err, "path", tmpDir)
			}
		}()

		videoPath := filepath.Join(tmpDir, "video.mp4")
		if err := w.downloadVideo(ctx, teamID, videoID, videoPath); err != nil {
			logger.Error("Failed to download video", "error", err)
			return
		}

		// Verify file exists and has content
		if stat, err := os.Stat(videoPath); err != nil {
			logger.Error("Downloaded video file missing", "error", err, "path", videoPath)
			return
		} else {
			logger.Info("Video downloaded for processing", "path", videoPath, "size_bytes", stat.Size())
		}

		// Check if context was cancelled (video deleted during download)
		if ctx.Err() != nil {
			logger.Info("Video processing cancelled during download", "reason", ctx.Err())
			return
		}

		// Extract and store duration immediately (before other processing)
		// This happens on the ORIGINAL uploaded video, not transcoded versions
		duration, err := w.extractDuration(videoPath)
		if err != nil {
			logger.Warn("Failed to extract duration from original video", "error", err, "video_path", videoPath)
		} else if duration != nil {
			// Store duration using raw SQL to avoid updating updated_at
			query := `UPDATE videos SET duration_sec = ? WHERE id = ? AND team_id = ?`
			if err := w.db.Exec(query, *duration, videoID, teamID).Error; err != nil {
				logger.Error("Failed to update video duration", "error", err)
			} else {
				logger.Info("Video duration extracted and updated from original upload", "duration_sec", *duration)
			}
		} else {
			logger.Warn("Duration extraction returned nil (no duration metadata in file)", "video_path", videoPath)
		}

		// Check if context was cancelled
		if ctx.Err() != nil {
			logger.Info("Video processing cancelled after duration extraction", "reason", ctx.Err())
			return
		}

		// Step 1: Update info (metadata and thumbnail)
		if w.skipInfoProcessing {
			logger.Info("Skipping video info update due to configuration", "env", "VIDEO_WORKER_SKIP_INFO")
		} else {
			updateInfo := w.updateInfoFn
			if updateInfo == nil {
				updateInfo = w.updateInfo
			}

			if err := updateInfo(ctx, videoID, teamID, videoPath, tmpDir); err != nil {
				if isTerminalMediaStreamError(err) {
					fp := errorFingerprint(err)
					logger.Error("Terminal media validation failure; marking video as failed",
						"error", err,
						"error_fingerprint", fp,
						"terminal", true,
					)
					if stateErr := w.updateVideoState(ctx, videoID, teamID, models.VideoStateFailed); stateErr != nil {
						logger.Error("Failed to mark video as failed after terminal media validation error",
							"error", stateErr,
							"error_fingerprint", fp,
						)
					}
					return
				}
				logger.Error("Failed to update info", "error", err)
				return
			}
			logger.Info("Info update completed")
		}

		// Check if context was cancelled
		if ctx.Err() != nil {
			logger.Info("Video processing cancelled after info update", "reason", ctx.Err())
			return
		}

		// Step 2: Generate transcript
		transcriptGenerator := w.generateTranscriptFn
		if transcriptGenerator == nil {
			transcriptGenerator = w.generateTranscript
		}
		if err := transcriptGenerator(ctx, videoID, teamID, videoPath, tmpDir); err != nil {
			logger.Error("Failed to generate transcript", "error", err)
		} else {
			logger.Info("Transcript generation completed")
		}

		// Check if context was cancelled
		if ctx.Err() != nil {
			logger.Info("Video processing cancelled after transcript generation", "reason", ctx.Err())
			return
		}

		// Step 3: Generate summary
		summaryGenerator := w.generateSummaryFn
		if summaryGenerator == nil {
			summaryGenerator = w.generateSummary
		}
		if err := summaryGenerator(ctx, videoID, teamID, videoPath, tmpDir); err != nil {
			logger.Error("Failed to generate summary", "error", err)
		} else {
			logger.Info("Summary generation completed")
		}

		// Check if context was cancelled
		if ctx.Err() != nil {
			logger.Info("Video processing cancelled after summary generation", "reason", ctx.Err())
			return
		}

		// Free preprocessing capacity before entering the transcode queue.
		// Transcode concurrency is controlled separately by transcodeSlots.
		releaseProcessingSlot()

		// Step 4: Transcode video to multiple qualities
		// Update state to transcoding before starting
		if err := w.updateVideoState(ctx, videoID, teamID, models.VideoStateTranscoding); err != nil {
			logger.Error("Failed to update video state to transcoding", "error", err)
			return
		}

		if err := w.transcodeVideo(ctx, videoID, teamID, videoPath, tmpDir); err != nil {
			logger.Error("Failed to transcode video", "error", err)
			// Continue to ready state even if transcoding fails
		} else {
			logger.Info("Video transcoding completed")
		}

		// Check if context was cancelled
		if ctx.Err() != nil {
			logger.Info("Video processing cancelled after transcoding", "reason", ctx.Err())
			return
		}

		// Step 5: Update video state to ready
		if err := w.updateVideoState(ctx, videoID, teamID, models.VideoStateReady); err != nil {
			logger.Error("Failed to update video state", "error", err)
			return
		}
		logger.Info("Video processing completed successfully")
	}()
}

func isTerminalMediaStreamError(err error) bool {
	if err == nil {
		return false
	}

	lower := strings.ToLower(strings.TrimSpace(err.Error()))
	if lower == "" {
		return false
	}

	terminalSnippets := []string{
		"does not contain any stream",
		"output file #0 does not contain any stream",
		"failed to generate thumbnail",
		"cannot find a matching stream",
	}

	if !strings.Contains(lower, "stream") {
		return false
	}

	for _, snippet := range terminalSnippets {
		if strings.Contains(lower, snippet) {
			return true
		}
	}
	return false
}

func errorFingerprint(err error) string {
	if err == nil {
		return "none"
	}
	sum := sha256.Sum256([]byte(strings.TrimSpace(err.Error())))
	return hex.EncodeToString(sum[:8])
}

// ProcessTranscodeOnly re-runs just the transcoding stage for an existing video.
// This is used by recovery routines to backfill renditions for older uploads.
func (w *VideoWorker) ProcessTranscodeOnly(videoID, teamID string) {
	go func() {
		w.processingSlots <- struct{}{}
		defer func() {
			<-w.processingSlots
		}()

		ctx, cancel := context.WithCancel(context.Background())
		defer cancel()

		w.cancelMutex.Lock()
		w.cancelFuncs[videoID] = cancel
		w.cancelMutex.Unlock()

		defer func() {
			w.cancelMutex.Lock()
			delete(w.cancelFuncs, videoID)
			w.cancelMutex.Unlock()
		}()

		logger := slog.With("video_id", videoID, "team_id", teamID)
		logger.Info("Starting transcode-only job")

		if err := w.db.WithContext(ctx).
			Model(&models.Video{}).
			Where("id = ? AND team_id = ?", videoID, teamID).
			Update("state", models.VideoStateTranscoding).Error; err != nil {
			logger.Error("Failed to update video state to transcoding", "error", err)
			return
		}

		tmpDir, err := os.MkdirTemp("", "video_transcode_"+videoID)
		if err != nil {
			logger.Error("Failed to create transcode temp directory", "error", err)
			return
		}
		defer func() {
			if err := os.RemoveAll(tmpDir); err != nil {
				logger.Warn("Failed to clean up transcode temp directory", "error", err, "path", tmpDir)
			}
		}()

		videoPath := filepath.Join(tmpDir, "video.mp4")
		if err := w.downloadVideo(ctx, teamID, videoID, videoPath); err != nil {
			logger.Error("Failed to download video for transcode-only job", "error", err)
			return
		}

		if ctx.Err() != nil {
			logger.Info("Transcode-only job cancelled after download", "reason", ctx.Err())
			return
		}

		if err := w.transcodeVideo(ctx, videoID, teamID, videoPath, tmpDir); err != nil {
			logger.Error("Transcode-only job failed", "error", err)
			if stateErr := w.db.WithContext(ctx).
				Model(&models.Video{}).
				Where("id = ? AND team_id = ?", videoID, teamID).
				Update("state", models.VideoStateReady).Error; stateErr != nil {
				logger.Error("Failed to update video state after transcode-only failure", "error", stateErr)
			}
			return
		}

		if ctx.Err() != nil {
			logger.Info("Transcode-only job cancelled after transcoding", "reason", ctx.Err())
			return
		}

		if err := w.db.WithContext(ctx).
			Model(&models.Video{}).
			Where("id = ? AND team_id = ?", videoID, teamID).
			Update("state", models.VideoStateReady).Error; err != nil {
			logger.Error("Failed to update video state to ready", "error", err)
			return
		}

		logger.Info("Transcode-only job completed successfully")
	}()
}

// updateInfo updates additional video information
func (w *VideoWorker) updateInfo(ctx context.Context, videoID, teamID, videoPath, tmpDir string) error {
	slog.Info("Updating video info", "video_id", videoID, "team_id", teamID, "video_path", videoPath, "tmp_dir", tmpDir)

	// Extract metadata with ffprobe
	duration, err := w.extractDuration(videoPath)
	if err != nil {
		slog.Warn("Failed to extract duration", "error", err)
		duration = nil
	}

	thumbnailer := ffthumb.Thumbnailer{Num: 8}
	thumbnailer.LookupExec()
	if thumbnailer.FFmpegPath == "" || thumbnailer.FFprobePath == "" {
		return fmt.Errorf("failed to locate ffmpeg/ffprobe executables")
	}

	thumbCtx, cancel := context.WithTimeout(ctx, 30*time.Second)
	defer cancel()

	var thumbPNG bytes.Buffer
	if err := thumbnailer.WriteThumbnail(thumbCtx, &thumbPNG, videoPath); err != nil {
		return fmt.Errorf("failed to generate thumbnail: %w", err)
	}

	img, err := png.Decode(bytes.NewReader(thumbPNG.Bytes()))
	if err != nil {
		return fmt.Errorf("failed to decode generated thumbnail: %w", err)
	}

	// Resize thumbnail to 480p (854x480) maintaining aspect ratio
	// We'll resize so the height is 480px, maintaining aspect ratio
	resizedImg := resize.Resize(0, 480, img, resize.Lanczos3)

	var thumbJPEG bytes.Buffer
	if err := jpeg.Encode(&thumbJPEG, resizedImg, &jpeg.Options{Quality: 90}); err != nil {
		return fmt.Errorf("failed to encode thumbnail as jpeg: %w", err)
	}

	thumbBytes := thumbJPEG.Bytes()
	thumbKey := fmt.Sprintf("thumbnails/%s.jpg", videoID)
	if err := w.store.Put(ctx, thumbKey, bytes.NewReader(thumbBytes), int64(len(thumbBytes)), "image/jpeg"); err != nil {
		return fmt.Errorf("failed to upload thumbnail: %w", err)
	}

	// Update DB without updating updated_at
	query := `UPDATE videos SET thumbnail_url = ?, duration_sec = ? WHERE id = ? AND team_id = ?`
	if duration != nil {
		if err := w.db.Exec(query, "/api/v1/videos/"+videoID+"/thumbnail", *duration, videoID, teamID).Error; err != nil {
			return fmt.Errorf("failed to update video: %w", err)
		}
	} else {
		query = `UPDATE videos SET thumbnail_url = ? WHERE id = ? AND team_id = ?`
		if err := w.db.Exec(query, "/api/v1/videos/"+videoID+"/thumbnail", videoID, teamID).Error; err != nil {
			return fmt.Errorf("failed to update video: %w", err)
		}
	}

	// Note: We don't update project's total_duration_sec here because we only want to
	// count videos that successfully complete processing. The duration will be added
	// when the video state is set to 'ready' in finalizeVideoProcessing.

	slog.Info("Video info updated", "video_id", videoID, "duration", duration)
	return nil
}

func (w *VideoWorker) downloadVideo(ctx context.Context, teamID, videoID, destPath string) error {
	var video models.Video
	if err := w.db.First(&video, "id = ? AND team_id = ?", videoID, teamID).Error; err != nil {
		return fmt.Errorf("failed to fetch video record: %w", err)
	}

	videoKey := fmt.Sprintf("videos/%s/%s", teamID, videoID)

	maxRetries := 5
	retryDelay := 10 * time.Second
	var lastErr error

	for attempt := 1; attempt <= maxRetries; attempt++ {
		rc, _, _, err := w.store.Get(ctx, videoKey)
		if err == nil {
			defer rc.Close()
			return w.copyVideoToFile(rc, destPath)
		}

		if video.Source == models.VideoSourceRecording {
			videoKeyWithExt := videoKey + ".mp4"
			rc, _, _, err2 := w.store.Get(ctx, videoKeyWithExt)
			if err2 == nil {
				slog.Info("Found recording video with .mp4 extension",
					"video_id", videoID,
					"key", videoKeyWithExt,
					"attempt", attempt)
				defer rc.Close()
				return w.copyVideoToFile(rc, destPath)
			}
			lastErr = err2
		} else {
			lastErr = err
		}

		// Check if this is a 404 "object doesn't exist" error - means upload failed
		if strings.Contains(lastErr.Error(), "object doesn't exist") || strings.Contains(lastErr.Error(), "notFound") {
			slog.Error("Video file does not exist in storage - upload must have failed. Deleting video from database",
				"video_id", videoID,
				"team_id", teamID,
				"error", lastErr)

			// Delete the video from the database
			if deleteResult := w.db.Delete(&models.Video{}, "id = ? AND team_id = ?", videoID, teamID); deleteResult.Error != nil {
				slog.Error("Failed to delete video from database after detecting missing upload",
					"video_id", videoID,
					"team_id", teamID,
					"error", deleteResult.Error)
			} else {
				slog.Info("Video successfully deleted from database",
					"video_id", videoID,
					"team_id", teamID,
					"rows_deleted", deleteResult.RowsAffected)
			}

			return fmt.Errorf("video upload failed - file not found in storage at %s", videoKey)
		}

		if attempt == maxRetries {
			if video.Source == models.VideoSourceRecording {
				return fmt.Errorf("failed to get recording video after %d attempts (tried %s and %s): %w",
					maxRetries, videoKey, videoKey+".mp4", lastErr)
			}
			return fmt.Errorf("failed to get uploaded video at %s after %d attempts: %w",
				videoKey, maxRetries, lastErr)
		}

		slog.Warn("Video file not found, retrying",
			"video_id", videoID,
			"attempt", attempt,
			"max_retries", maxRetries,
			"retry_delay", retryDelay,
			"error", lastErr)

		select {
		case <-ctx.Done():
			return fmt.Errorf("download cancelled: %w", ctx.Err())
		case <-time.After(retryDelay):
			retryDelay = time.Duration(float64(retryDelay) * 1.5)
		}
	}

	return fmt.Errorf("unexpected: retry loop completed without success")
}

func (w *VideoWorker) copyVideoToFile(rc io.ReadCloser, destPath string) error {
	defer rc.Close()

	file, err := os.Create(destPath)
	if err != nil {
		return fmt.Errorf("failed to create video file: %w", err)
	}
	defer file.Close()

	if _, err := io.Copy(file, rc); err != nil {
		return fmt.Errorf("failed to download video: %w", err)
	}

	return nil
}

// extractDuration extracts video duration using ffprobe from the original uploaded video
func (w *VideoWorker) extractDuration(videoPath string) (*float64, error) {
	slog.Debug("Extracting duration from video file", "path", videoPath)

	// Verify file exists before attempting extraction
	if _, err := os.Stat(videoPath); err != nil {
		return nil, fmt.Errorf("video file not accessible: %w", err)
	}

	// Try format duration first
	cmd := exec.Command("ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", videoPath)
	output, err := cmd.Output()
	if err != nil {
		return nil, fmt.Errorf("ffprobe format duration failed: %w", err)
	}
	durStr := strings.TrimSpace(string(output))
	slog.Debug("ffprobe format duration output", "raw_output", durStr)

	// Check if duration is N/A or empty (common with WebM files that lack duration metadata)
	if durStr == "N/A" || durStr == "" {
		slog.Debug("Format duration unavailable, trying stream duration")
		// Try alternative method: get duration from video stream
		cmd = exec.Command("ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=duration", "-of", "default=noprint_wrappers=1:nokey=1", videoPath)
		output, err = cmd.Output()
		if err != nil {
			return nil, fmt.Errorf("failed to extract duration from stream: %w", err)
		}
		durStr = strings.TrimSpace(string(output))
		slog.Debug("ffprobe stream duration output", "raw_output", durStr)

		// If still N/A or empty, return nil (duration will be set from frontend or remain unknown)
		if durStr == "N/A" || durStr == "" {
			return nil, fmt.Errorf("duration not available in video metadata")
		}
	}

	dur, err := strconv.ParseFloat(durStr, 64)
	if err != nil {
		return nil, fmt.Errorf("failed to parse duration '%s': %w", durStr, err)
	}

	slog.Debug("Successfully extracted duration", "duration_seconds", dur)
	return &dur, nil
}

// generateThumbnail generates a thumbnail from the video
// updateVideoState updates the video state in the database
func (w *VideoWorker) updateVideoState(ctx context.Context, videoID, teamID string, state models.VideoState) error {
	_ = ctx // Context reserved for future use (cancellation, timeouts)
	slog.Info("Updating video state", "video_id", videoID, "team_id", teamID, "state", state)

	// Get current state for audit log
	var video models.Video
	var fromState string
	if err := w.db.First(&video, "id = ? AND team_id = ?", videoID, teamID).Error; err == nil {
		fromState = string(video.State)
	}

	result := w.db.Model(&models.Video{}).Where("id = ? AND team_id = ?", videoID, teamID).Update("state", state)

	if result.Error != nil {
		slog.Error("Failed to update video state in database", "error", result.Error, "video_id", videoID, "team_id", teamID)
		return result.Error
	}

	if result.RowsAffected == 0 {
		slog.Warn("No video found to update", "video_id", videoID, "team_id", teamID)
	} else {
		slog.Info("Successfully updated video state", "video_id", videoID, "team_id", teamID, "state", state, "rows_affected", result.RowsAffected)

		// If transitioning to ready state, update project's total duration
		if state == models.VideoStateReady && fromState != string(models.VideoStateReady) {
			if video.DurationSec != nil && *video.DurationSec > 0 {
				if err := w.db.Model(&models.Project{}).
					Where("slug = ? AND team_id = ?", video.ProjectSlug, teamID).
					Update("total_duration_sec", gorm.Expr("COALESCE(total_duration_sec, 0) + ?", *video.DurationSec)).Error; err != nil {
					slog.Warn("Failed to update project total duration", "error", err, "project_slug", video.ProjectSlug, "duration", *video.DurationSec)
				} else {
					slog.Info("Updated project total duration", "project_slug", video.ProjectSlug, "added_duration", *video.DurationSec)
				}
			}
		}

		// Log state change
		if fromState != "" && fromState != string(state) {
			var projectSlug string
			if video.ProjectSlug != "" {
				projectSlug = video.ProjectSlug
			}
			slog.Info("video state changed",
				"event", "video.state.changed",
				"team_id", teamID,
				"project_slug", projectSlug,
				"video_id", videoID,
				"from_state", fromState,
				"to_state", string(state),
			)
		}
	}

	return nil
}

// CancelVideo cancels the processing of a video if it's currently being processed
func (w *VideoWorker) CancelVideo(videoID string) bool {
	w.cancelMutex.RLock()
	cancel, exists := w.cancelFuncs[videoID]
	w.cancelMutex.RUnlock()

	if exists {
		slog.Info("Cancelling video processing", "video_id", videoID)
		cancel()
		return true
	}

	return false
}

func (w *VideoWorker) isProcessing(videoID string) bool {
	w.cancelMutex.RLock()
	defer w.cancelMutex.RUnlock()
	_, exists := w.cancelFuncs[videoID]
	return exists
}

// GetSlotUsage returns the current slot usage statistics
func (w *VideoWorker) GetSlotUsage() (used, total int) {
	total = cap(w.processingSlots)
	used = len(w.processingSlots)
	return used, total
}
