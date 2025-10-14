package workers

import (
	"bytes"
	"context"
	"fmt"
	"image/jpeg"
	"image/png"
	"io"
	"log/slog"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/7fffffff/ffthumb"
	"github.com/IDS-Company/Ascents-Dialog/backend/internal/buckets"
	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/google/uuid"
	"github.com/nfnt/resize"
	openai "github.com/sashabaranov/go-openai"
	"gorm.io/gorm"
)

// VideoWorker handles video processing tasks
type VideoWorker struct {
	db           *gorm.DB
	store        buckets.ObjectStore
	openAIAPIKey string
}

// NewVideoWorker creates a new video worker instance
func NewVideoWorker(db *gorm.DB, store buckets.ObjectStore) *VideoWorker {
	return &VideoWorker{
		db:           db,
		store:        store,
		openAIAPIKey: os.Getenv("OPENAI_API_KEY"),
	}
}

// ProcessVideo starts processing a video in a goroutine
func (w *VideoWorker) ProcessVideo(videoID, teamID string) {
	go func() {
		ctx := context.Background()
		logger := slog.With("video_id", videoID, "team_id", teamID)

		logger.Info("Starting video processing")

		// Step 1: Update info (metadata and thumbnail)
		if err := w.updateInfo(ctx, videoID, teamID); err != nil {
			logger.Error("Failed to update info", "error", err)
			return
		}
		logger.Info("Info update completed")

		// Step 2: Generate transcript
		if err := w.generateTranscript(ctx, videoID, teamID); err != nil {
			logger.Error("Failed to generate transcript", "error", err)
			return
		}
		logger.Info("Transcript generation completed")

		// Step 3: Generate summary
		if err := w.generateSummary(ctx, videoID, teamID); err != nil {
			logger.Error("Failed to generate summary", "error", err)
			return
		}
		logger.Info("Summary generation completed")

		// Step 4: Update video state to ready
		if err := w.updateVideoState(ctx, videoID, teamID, models.VideoStateReady); err != nil {
			logger.Error("Failed to update video state", "error", err)
			return
		}
		logger.Info("Video processing completed successfully")
	}()
}

// generateTranscript generates a transcript for the video using OpenAI Whisper
func (w *VideoWorker) generateTranscript(ctx context.Context, videoID, teamID string) error {
	slog.Info("Generating transcript", "video_id", videoID, "team_id", teamID)

	// Check if API key is configured
	if w.openAIAPIKey == "" {
		slog.Warn("OpenAI API key not configured, skipping transcript generation", "video_id", videoID)
		return nil
	}

	// Create temporary directory for processing
	tmpDir, err := os.MkdirTemp("", "transcript_"+videoID)
	if err != nil {
		return fmt.Errorf("failed to create temp dir: %w", err)
	}
	defer os.RemoveAll(tmpDir)

	// Download video from storage
	slog.Info("Downloading video from storage", "video_id", videoID)
	videoKey := fmt.Sprintf("videos/%s/%s", teamID, videoID)
	videoPath := filepath.Join(tmpDir, "video.mp4")

	rc, _, _, err := w.store.Get(ctx, videoKey)
	if err != nil {
		return fmt.Errorf("failed to get video: %w", err)
	}
	defer rc.Close()

	videoFile, err := os.Create(videoPath)
	if err != nil {
		return fmt.Errorf("failed to create video file: %w", err)
	}

	if _, err := io.Copy(videoFile, rc); err != nil {
		videoFile.Close()
		return fmt.Errorf("failed to download video: %w", err)
	}
	videoFile.Close()
	slog.Info("Video downloaded successfully", "video_id", videoID, "path", videoPath)

	// Extract audio from video using ffmpeg
	slog.Info("Extracting audio from video", "video_id", videoID)
	audioPath := filepath.Join(tmpDir, "audio.mp3")
	cmd := exec.Command("ffmpeg", "-i", videoPath, "-vn", "-acodec", "libmp3lame", "-y", audioPath)
	if output, err := cmd.CombinedOutput(); err != nil {
		slog.Error("Failed to extract audio", "error", err, "output", string(output))
		return fmt.Errorf("failed to extract audio: %w", err)
	}

	// Check audio file size
	audioInfo, err := os.Stat(audioPath)
	if err != nil {
		return fmt.Errorf("failed to stat audio file: %w", err)
	}
	slog.Info("Audio extracted successfully", "video_id", videoID, "size_mb", float64(audioInfo.Size())/(1024*1024))

	// Open audio file for upload to OpenAI
	audioFile, err := os.Open(audioPath)
	if err != nil {
		return fmt.Errorf("failed to open audio file: %w", err)
	}
	defer audioFile.Close()

	// Initialize OpenAI client
	client := openai.NewClient(w.openAIAPIKey)

	// Create a context with timeout for the API call
	// Whisper can take a while for longer videos - give it 10 minutes max
	apiCtx, cancel := context.WithTimeout(ctx, 10*time.Minute)
	defer cancel()

	// Call Whisper API with verbose_json response format for timestamps
	slog.Info("Calling OpenAI Whisper API", "video_id", videoID, "audio_size_mb", float64(audioInfo.Size())/(1024*1024))
	startTime := time.Now()

	// Start a goroutine to log progress every 30 seconds
	done := make(chan struct{})
	go func() {
		ticker := time.NewTicker(30 * time.Second)
		defer ticker.Stop()
		for {
			select {
			case <-done:
				return
			case <-ticker.C:
				elapsed := time.Since(startTime)
				slog.Info("Still waiting for Whisper API response", "video_id", videoID, "elapsed_seconds", elapsed.Seconds())
			}
		}
	}()

	resp, err := client.CreateTranscription(apiCtx, openai.AudioRequest{
		Model:    openai.Whisper1,
		FilePath: audioPath,
		Format:   openai.AudioResponseFormatVerboseJSON,
		Language: "", // Auto-detect language
	})

	// Stop the progress logging goroutine
	close(done)

	elapsed := time.Since(startTime)

	if err != nil {
		slog.Error("Whisper API call failed", "error", err, "elapsed_seconds", elapsed.Seconds())
		return fmt.Errorf("failed to create transcription: %w", err)
	}

	slog.Info("Whisper transcription completed",
		"video_id", videoID,
		"language", resp.Language,
		"duration", resp.Duration,
		"segments", len(resp.Segments),
		"elapsed_seconds", elapsed.Seconds())

	// Convert to WebVTT format
	slog.Info("Converting to WebVTT format", "video_id", videoID)
	vttContent := w.convertToWebVTT(resp)

	// Save VTT file to storage
	slog.Info("Uploading VTT to storage", "video_id", videoID)
	vttKey := fmt.Sprintf("captions/%s/%s.vtt", teamID, videoID)
	vttReader := strings.NewReader(vttContent)
	if err := w.store.Put(ctx, vttKey, vttReader, int64(len(vttContent)), "text/vtt"); err != nil {
		return fmt.Errorf("failed to upload VTT file: %w", err)
	}

	// Create caption track in database
	slog.Info("Saving caption track to database", "video_id", videoID)
	captionID := uuid.New().String()
	languageLabel := w.getLanguageLabel(resp.Language)

	caption := models.CaptionTrack{
		ID:       captionID,
		VideoID:  videoID,
		Lang:     resp.Language,
		Label:    &languageLabel,
		URL:      fmt.Sprintf("/api/v1/videos/%s/captions/%s/file", videoID, captionID),
		FileUUID: &captionID,
	}

	if err := w.db.Create(&caption).Error; err != nil {
		return fmt.Errorf("failed to save caption track: %w", err)
	}

	slog.Info("Transcript saved successfully", "video_id", videoID, "language", resp.Language, "caption_id", captionID)
	return nil
}

// convertToWebVTT converts OpenAI Whisper response to WebVTT format
// Splits long segments into shorter chunks for better readability
func (w *VideoWorker) convertToWebVTT(resp openai.AudioResponse) string {
	var vtt strings.Builder
	vtt.WriteString("WEBVTT\n\n")

	const maxSegmentDuration = 5.0 // Maximum 5 seconds per caption

	cueNumber := 1
	for _, segment := range resp.Segments {
		duration := segment.End - segment.Start

		// If segment is short enough, use it as-is
		if duration <= maxSegmentDuration {
			startTime := formatVTTTimestamp(segment.Start)
			endTime := formatVTTTimestamp(segment.End)

			vtt.WriteString(fmt.Sprintf("%d\n", cueNumber))
			vtt.WriteString(fmt.Sprintf("%s --> %s\n", startTime, endTime))
			vtt.WriteString(strings.TrimSpace(segment.Text))
			vtt.WriteString("\n\n")
			cueNumber++
			continue
		}

		// Split long segment into chunks
		text := strings.TrimSpace(segment.Text)
		words := strings.Fields(text)
		if len(words) == 0 {
			continue
		}

		// Calculate how many chunks we need
		numChunks := int(duration/maxSegmentDuration) + 1
		wordsPerChunk := len(words) / numChunks
		if wordsPerChunk < 1 {
			wordsPerChunk = 1
		}

		// Create chunks
		for i := 0; i < len(words); i += wordsPerChunk {
			end := i + wordsPerChunk
			if end > len(words) {
				end = len(words)
			}

			// Calculate proportional timing for this chunk
			chunkStart := segment.Start + (duration * float64(i) / float64(len(words)))
			chunkEnd := segment.Start + (duration * float64(end) / float64(len(words)))

			startTime := formatVTTTimestamp(chunkStart)
			endTime := formatVTTTimestamp(chunkEnd)

			vtt.WriteString(fmt.Sprintf("%d\n", cueNumber))
			vtt.WriteString(fmt.Sprintf("%s --> %s\n", startTime, endTime))
			vtt.WriteString(strings.Join(words[i:end], " "))
			vtt.WriteString("\n\n")
			cueNumber++
		}
	}

	return vtt.String()
}

// formatVTTTimestamp formats seconds to WebVTT timestamp (HH:MM:SS.mmm)
func formatVTTTimestamp(seconds float64) string {
	hours := int(seconds) / 3600
	minutes := (int(seconds) % 3600) / 60
	secs := int(seconds) % 60
	millis := int((seconds - float64(int(seconds))) * 1000)

	return fmt.Sprintf("%02d:%02d:%02d.%03d", hours, minutes, secs, millis)
}

// getLanguageLabel returns a human-readable language label
func (w *VideoWorker) getLanguageLabel(langCode string) string {
	languageMap := map[string]string{
		"en": "English",
		"es": "Spanish",
		"fr": "French",
		"de": "German",
		"it": "Italian",
		"pt": "Portuguese",
		"ru": "Russian",
		"ja": "Japanese",
		"ko": "Korean",
		"zh": "Chinese",
		"ar": "Arabic",
		"hi": "Hindi",
		"nl": "Dutch",
		"pl": "Polish",
		"sv": "Swedish",
		"no": "Norwegian",
		"da": "Danish",
		"fi": "Finnish",
		"tr": "Turkish",
		"cs": "Czech",
		"el": "Greek",
		"he": "Hebrew",
		"id": "Indonesian",
		"ms": "Malay",
		"th": "Thai",
		"vi": "Vietnamese",
		"uk": "Ukrainian",
		"ro": "Romanian",
		"hu": "Hungarian",
		"bg": "Bulgarian",
		"hr": "Croatian",
		"sk": "Slovak",
		"sl": "Slovenian",
	}

	if label, ok := languageMap[langCode]; ok {
		return label
	}
	return strings.ToUpper(langCode)
}

// generateSummary generates an AI summary for the video
func (w *VideoWorker) generateSummary(ctx context.Context, videoID, teamID string) error {
	// TODO: Implement summary generation
	// This would typically involve:
	// 1. Get transcript from previous step
	// 2. Use LLM service (e.g., OpenAI GPT, Anthropic Claude)
	// 3. Generate concise summary
	// 4. Save summary to database

	slog.Info("Generating summary", "video_id", videoID, "team_id", teamID)
	// Placeholder: simulate processing time
	time.Sleep(2 * time.Second)
	return nil
}

// updateInfo updates additional video information
func (w *VideoWorker) updateInfo(ctx context.Context, videoID, teamID string) error {
	slog.Info("Updating video info", "video_id", videoID, "team_id", teamID)

	// Temporary directory for processing
	tmpDir, err := os.MkdirTemp("", "video_process_"+videoID)
	if err != nil {
		return fmt.Errorf("failed to create temp dir: %w", err)
	}
	defer os.RemoveAll(tmpDir)

	videoKey := fmt.Sprintf("videos/%s/%s", teamID, videoID)
	videoPath := filepath.Join(tmpDir, "video.mp4")

	// Download video
	rc, _, _, err := w.store.Get(ctx, videoKey)
	if err != nil {
		return fmt.Errorf("failed to get video: %w", err)
	}
	defer rc.Close()

	videoFile, err := os.Create(videoPath)
	if err != nil {
		return fmt.Errorf("failed to create video file: %w", err)
	}
	defer videoFile.Close()

	if _, err := io.Copy(videoFile, rc); err != nil {
		return fmt.Errorf("failed to download video: %w", err)
	}
	videoFile.Close()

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

	// Update DB
	updates := map[string]interface{}{
		"thumbnail_url": "/api/v1/videos/" + videoID + "/thumbnail",
	}
	if duration != nil {
		updates["duration_sec"] = *duration
	}

	if err := w.db.Model(&models.Video{}).Where("id = ? AND team_id = ?", videoID, teamID).Updates(updates).Error; err != nil {
		return fmt.Errorf("failed to update video: %w", err)
	}

	slog.Info("Video info updated", "video_id", videoID, "duration", duration)
	return nil
}

// extractDuration extracts video duration using ffprobe
func (w *VideoWorker) extractDuration(videoPath string) (*float64, error) {
	cmd := exec.Command("ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", videoPath)
	output, err := cmd.Output()
	if err != nil {
		return nil, err
	}
	durStr := strings.TrimSpace(string(output))
	dur, err := strconv.ParseFloat(durStr, 64)
	if err != nil {
		return nil, err
	}
	return &dur, nil
}

// generateThumbnail generates a thumbnail from the video
// updateVideoState updates the video state in the database
func (w *VideoWorker) updateVideoState(ctx context.Context, videoID, teamID string, state models.VideoState) error {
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
