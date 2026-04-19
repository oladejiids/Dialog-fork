package workers

import (
	"context"
	"fmt"
	"io"
	"log/slog"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"

	speech "cloud.google.com/go/speech/apiv1"
	"cloud.google.com/go/speech/apiv1/speechpb"
	"cloud.google.com/go/storage"
	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/google/uuid"
	"google.golang.org/api/option"
)

// generateTranscriptGoogle generates a transcript using Google Cloud Speech-to-Text API.
// Always extracts audio using ffmpeg for consistency and efficiency, then uploads to GCS.
func (w *VideoWorker) generateTranscriptGoogle(ctx context.Context, videoID, teamID, videoPath, tmpDir string) error {
	googleCredsPath := os.Getenv("GOOGLE_APPLICATION_CREDENTIALS")
	if googleCredsPath == "" {
		slog.Warn("GOOGLE_APPLICATION_CREDENTIALS not set, skipping Google transcript", "video_id", videoID)
		return nil
	}

	// Get GCS bucket for temp audio upload
	gcsBucket := os.Getenv("GOOGLE_STT_BUCKET")
	if gcsBucket == "" {
		gcsBucket = os.Getenv("S3_BUCKET") // Fallback to main bucket if no separate temp bucket
	}
	if gcsBucket == "" {
		return fmt.Errorf("GOOGLE_STT_BUCKET or S3_BUCKET must be configured for Google Speech-to-Text")
	}

	slog.Info("Generating transcript with Google Speech-to-Text", "video_id", videoID, "team_id", teamID)

	// Check if video has audio stream first
	checkCmd := exec.Command("ffprobe", "-v", "error", "-select_streams", "a:0", "-show_entries", "stream=codec_type", "-of", "default=noprint_wrappers=1:nokey=1", videoPath)
	checkOutput, err := checkCmd.CombinedOutput()
	if err != nil {
		return fmt.Errorf("failed to probe audio stream with ffprobe: %w (output=%s)", err, strings.TrimSpace(string(checkOutput)))
	}
	if strings.TrimSpace(string(checkOutput)) == "" {
		slog.Info("Video has no audio stream, creating placeholder caption track", "video_id", videoID)
		if placeholderErr := w.ensureNoAudioCaptionPlaceholder(ctx, videoID, teamID); placeholderErr != nil {
			return fmt.Errorf("failed to create no-audio caption placeholder: %w", placeholderErr)
		}
		return nil
	}

	// Extract audio from video to OGG Opus (efficient and well-supported)
	audioPath := filepath.Join(tmpDir, "audio.ogg")
	cmd := exec.Command("ffmpeg",
		"-i", videoPath,
		"-vn",                // No video
		"-acodec", "libopus", // Opus codec
		"-ar", "16000", // 16kHz sample rate
		"-ac", "1", // Mono
		"-b:a", "16k", // 16kbps bitrate (efficient for speech)
		"-y", audioPath)

	if output, err := cmd.CombinedOutput(); err != nil {
		slog.Error("Failed to extract audio", "error", err, "output", string(output))
		return fmt.Errorf("failed to extract audio: %w", err)
	}

	audioInfo, err := os.Stat(audioPath)
	if err != nil {
		return fmt.Errorf("failed to stat audio file: %w", err)
	}
	slog.Info("Audio extracted successfully", "video_id", videoID, "size_mb", float64(audioInfo.Size())/(1024*1024))

	// Upload audio to GCS for transcription using GCS client
	tempAudioKey := fmt.Sprintf("temp-audio/%s/%s.ogg", teamID, uuid.New().String())

	// Create GCS client
	gcsClient, err := storage.NewClient(ctx, option.WithCredentialsFile(googleCredsPath))
	if err != nil {
		return fmt.Errorf("failed to create GCS client: %w", err)
	}
	defer gcsClient.Close()

	// Upload to GCS
	slog.Info("Uploading audio to GCS for transcription", "video_id", videoID, "key", tempAudioKey, "bucket", gcsBucket)
	bucket := gcsClient.Bucket(gcsBucket)
	obj := bucket.Object(tempAudioKey)
	writer := obj.NewWriter(ctx)
	writer.ContentType = "audio/ogg"

	audioFile, err := os.Open(audioPath)
	if err != nil {
		return fmt.Errorf("failed to open audio file: %w", err)
	}
	defer audioFile.Close()

	if _, err := io.Copy(writer, audioFile); err != nil {
		writer.Close()
		return fmt.Errorf("failed to upload audio to GCS: %w", err)
	}

	if err := writer.Close(); err != nil {
		return fmt.Errorf("failed to finalize GCS upload: %w", err)
	}

	// Build GCS URI
	gcsURI := fmt.Sprintf("gs://%s/%s", gcsBucket, tempAudioKey)
	slog.Info("Audio uploaded, starting transcription", "video_id", videoID, "gcs_uri", gcsURI)

	// Transcribe using GCS URI with OGG Opus encoding
	err = w.transcribeFromGCS(ctx, videoID, teamID, gcsURI)

	// Clean up temp audio file from GCS
	if cleanupErr := obj.Delete(ctx); cleanupErr != nil {
		slog.Warn("Failed to clean up temp audio file", "video_id", videoID, "key", tempAudioKey, "error", cleanupErr)
	}

	return err
}

// transcribeFromGCS performs transcription using a GCS URI with OGG Opus encoding.
func (w *VideoWorker) transcribeFromGCS(ctx context.Context, videoID, teamID, gcsURI string) error {
	googleCredsPath := os.Getenv("GOOGLE_APPLICATION_CREDENTIALS")

	client, err := speech.NewClient(ctx, option.WithCredentialsFile(googleCredsPath))
	if err != nil {
		return fmt.Errorf("failed to create Speech client: %w", err)
	}
	defer client.Close()

	slog.Info("Starting Google Speech-to-Text long-running operation",
		"video_id", videoID,
		"gcs_uri", gcsURI,
		"encoding", "OGG_OPUS")
	startTime := time.Now()

	// Create long-running recognize request with OGG Opus encoding
	req := &speechpb.LongRunningRecognizeRequest{
		Config: &speechpb.RecognitionConfig{
			Encoding:        speechpb.RecognitionConfig_OGG_OPUS,
			SampleRateHertz: 16000,
			// Language detection: provide multiple language codes to detect from
			// Note: Using default model (not "video") because video model doesn't support AlternativeLanguageCodes
			LanguageCode:               "en-US", // Primary/fallback language
			AlternativeLanguageCodes:   []string{"es-ES", "pt-BR", "fr-FR", "de-DE", "it-IT", "ja-JP", "ko-KR", "zh-CN"},
			EnableAutomaticPunctuation: true,
			EnableWordTimeOffsets:      true,
			// Model: "video" - not using because it doesn't support multi-language detection
			// Enable speaker diarization to identify different speakers
			DiarizationConfig: &speechpb.SpeakerDiarizationConfig{
				EnableSpeakerDiarization: true,
				MinSpeakerCount:          1,
				MaxSpeakerCount:          6,
			},
		},
		Audio: &speechpb.RecognitionAudio{
			AudioSource: &speechpb.RecognitionAudio_Uri{
				Uri: gcsURI,
			},
		},
	}

	op, err := client.LongRunningRecognize(ctx, req)
	if err != nil {
		return fmt.Errorf("failed to start long-running recognize: %w", err)
	}

	// Monitor progress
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
				slog.Info("Still waiting for Google Speech-to-Text", "video_id", videoID, "elapsed_seconds", elapsed.Seconds())
			}
		}
	}()

	resp, err := op.Wait(ctx)
	close(done)

	elapsed := time.Since(startTime)
	if err != nil {
		slog.Error("Google Speech-to-Text failed", "error", err, "elapsed_seconds", elapsed.Seconds())
		return fmt.Errorf("transcription failed: %w", err)
	}

	slog.Info("Google Speech-to-Text completed",
		"video_id", videoID,
		"results", len(resp.Results),
		"elapsed_seconds", elapsed.Seconds())

	return w.saveGoogleTranscript(ctx, videoID, teamID, resp)
}

// saveGoogleTranscript converts Google Speech-to-Text response to VTT and saves it.
func (w *VideoWorker) saveGoogleTranscript(ctx context.Context, videoID, teamID string, resp *speechpb.LongRunningRecognizeResponse) error {
	vttContent := w.convertToWebVTTGoogle(resp)

	vttKey := fmt.Sprintf("captions/%s/%s.vtt", teamID, videoID)
	vttReader := strings.NewReader(vttContent)
	if err := w.store.Put(ctx, vttKey, vttReader, int64(len(vttContent)), "text/vtt"); err != nil {
		return fmt.Errorf("failed to upload VTT file: %w", err)
	}

	// Detect language from results
	language := "en"
	if len(resp.Results) > 0 && len(resp.Results[0].Alternatives) > 0 {
		// Google returns language code in the response
		language = "en" // Default, can be enhanced to detect from response
	}

	captionID := uuid.New().String()
	languageLabel := w.getLanguageLabel(language)

	// Verify the video still exists before inserting caption track
	// (video might have been deleted during processing)
	var videoExists bool
	if err := w.db.Model(&models.Video{}).Select("1").Where("id = ? AND team_id = ?", videoID, teamID).Limit(1).Row().Scan(&videoExists); err != nil {
		slog.Warn("Failed to verify video exists before inserting caption", "video_id", videoID, "error", err)
		return fmt.Errorf("failed to verify video exists: %w", err)
	}
	if !videoExists {
		slog.Info("Video was deleted during caption generation, skipping caption track insert", "video_id", videoID)
		return nil // Don't error out - this is expected if user deletes video during processing
	}

	caption := models.CaptionTrack{
		ID:       captionID,
		VideoID:  videoID,
		Lang:     language,
		Label:    &languageLabel,
		URL:      fmt.Sprintf("/api/v1/videos/%s/captions/%s/file", videoID, captionID),
		FileUUID: &captionID,
	}

	if err := w.db.Create(&caption).Error; err != nil {
		return fmt.Errorf("failed to save caption track: %w", err)
	}

	slog.Info("Google transcript saved successfully", "video_id", videoID, "language", language, "caption_id", captionID)
	return nil
}

// convertToWebVTTGoogle converts Google Speech-to-Text response to WebVTT format.
func (w *VideoWorker) convertToWebVTTGoogle(resp *speechpb.LongRunningRecognizeResponse) string {
	var vtt strings.Builder
	vtt.WriteString("WEBVTT\n\n")

	cueNumber := 1
	const maxSegmentDuration = 5.0

	for _, result := range resp.Results {
		if len(result.Alternatives) == 0 {
			continue
		}

		alt := result.Alternatives[0]
		words := alt.Words

		if len(words) == 0 {
			// No word-level timing, use result-level timing
			continue
		}

		// Group words into segments of ~5 seconds
		var currentSegmentWords []*speechpb.WordInfo
		var segmentStart *speechpb.WordInfo

		for _, word := range words {
			if segmentStart == nil {
				segmentStart = word
				currentSegmentWords = []*speechpb.WordInfo{word}
				continue
			}

			// Calculate duration from segment start to current word end
			duration := word.EndTime.AsDuration().Seconds() - segmentStart.StartTime.AsDuration().Seconds()

			if duration > maxSegmentDuration {
				// Emit current segment
				w.emitVTTSegment(&vtt, cueNumber, currentSegmentWords)
				cueNumber++

				// Start new segment
				segmentStart = word
				currentSegmentWords = []*speechpb.WordInfo{word}
			} else {
				currentSegmentWords = append(currentSegmentWords, word)
			}
		}

		// Emit final segment
		if len(currentSegmentWords) > 0 {
			w.emitVTTSegment(&vtt, cueNumber, currentSegmentWords)
			cueNumber++
		}
	}

	return vtt.String()
}

// emitVTTSegment writes a VTT cue from a list of words.
func (w *VideoWorker) emitVTTSegment(vtt *strings.Builder, cueNumber int, words []*speechpb.WordInfo) {
	if len(words) == 0 {
		return
	}

	startTime := formatVTTTimestampGoogle(words[0].StartTime.AsDuration().Seconds())
	endTime := formatVTTTimestampGoogle(words[len(words)-1].EndTime.AsDuration().Seconds())

	var text strings.Builder
	for i, word := range words {
		if i > 0 {
			text.WriteString(" ")
		}
		text.WriteString(word.Word)
	}

	vtt.WriteString(fmt.Sprintf("%d\n", cueNumber))
	vtt.WriteString(fmt.Sprintf("%s --> %s\n", startTime, endTime))
	vtt.WriteString(text.String())
	vtt.WriteString("\n\n")
}

// formatVTTTimestampGoogle formats a timestamp in seconds to VTT format (HH:MM:SS.mmm).
func formatVTTTimestampGoogle(seconds float64) string {
	hours := int(seconds) / 3600
	minutes := (int(seconds) % 3600) / 60
	secs := int(seconds) % 60
	millis := int((seconds - float64(int(seconds))) * 1000)

	return fmt.Sprintf("%02d:%02d:%02d.%03d", hours, minutes, secs, millis)
}
