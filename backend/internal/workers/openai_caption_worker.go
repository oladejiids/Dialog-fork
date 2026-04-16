package workers

import (
	"context"
	"fmt"
	"log/slog"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"github.com/google/uuid"
	openai "github.com/sashabaranov/go-openai"
)

// generateTranscriptOpenAI generates a transcript for the video using OpenAI Whisper.
func (w *VideoWorker) generateTranscriptOpenAI(ctx context.Context, videoID, teamID, videoPath, tmpDir string) error {
	if w.openAIAPIKey == "" {
		slog.Warn("OpenAI API key not configured, skipping transcript generation", "video_id", videoID)
		return nil
	}

	slog.Info("Generating transcript with OpenAI", "video_id", videoID, "team_id", teamID, "video_path", videoPath)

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

	audioPath := filepath.Join(tmpDir, "audio.webm")
	cmd := exec.Command("ffmpeg", "-i", videoPath, "-vn", "-c:a", "libopus", "-b:a", "16k", "-ac", "1", "-ar", "16000", "-y", audioPath)
	if output, err := cmd.CombinedOutput(); err != nil {
		slog.Error("Failed to extract audio", "error", err, "output", string(output))
		return fmt.Errorf("failed to extract audio: %w", err)
	}

	audioInfo, err := os.Stat(audioPath)
	if err != nil {
		return fmt.Errorf("failed to stat audio file: %w", err)
	}
	slog.Info("Audio extracted successfully", "video_id", videoID, "size_mb", float64(audioInfo.Size())/(1024*1024))

	audioFile, err := os.Open(audioPath)
	if err != nil {
		return fmt.Errorf("failed to open audio file: %w", err)
	}
	defer audioFile.Close()

	// Reuse the initialized OpenAI client to avoid creating new HTTP connection pools
	if w.openAIClient == nil {
		return fmt.Errorf("OpenAI client not initialized")
	}

	const maxFileSize = 24 * 1024 * 1024 // 24MB to be safe under 25MB limit
	const chunkDuration = 1200           // 20 minutes in seconds

	var finalResp openai.AudioResponse

	if audioInfo.Size() <= maxFileSize {
		resp, err := w.callWhisperWithRetry(ctx, audioPath, videoID)
		if err != nil {
			return err
		}
		finalResp = *resp
	} else {
		slog.Info("Audio file too large, splitting into chunks", "video_id", videoID, "size_mb", float64(audioInfo.Size())/(1024*1024))
		chunksDir := filepath.Join(tmpDir, "chunks")
		if err := os.MkdirAll(chunksDir, 0755); err != nil {
			return fmt.Errorf("failed to create chunks directory: %w", err)
		}

		// Split audio into chunks using ffmpeg
		// -f segment splits the file, -segment_time specifies the length
		// -c copy is fast but might be inaccurate for some formats; libopus in webm is usually fine with it
		cmd := exec.Command("ffmpeg", "-i", audioPath, "-f", "segment", "-segment_time", fmt.Sprintf("%d", chunkDuration), "-c", "copy", filepath.Join(chunksDir, "chunk_%03d.webm"))
		if output, err := cmd.CombinedOutput(); err != nil {
			slog.Error("Failed to split audio", "error", err, "output", string(output))
			return fmt.Errorf("failed to split audio: %w", err)
		}

		chunkFiles, err := filepath.Glob(filepath.Join(chunksDir, "chunk_*.webm"))
		if err != nil || len(chunkFiles) == 0 {
			return fmt.Errorf("failed to find audio chunks: %w", err)
		}

		var totalDuration float64
		for i, chunkPath := range chunkFiles {
			slog.Info("Processing audio chunk", "video_id", videoID, "chunk", i, "total_chunks", len(chunkFiles))
			resp, err := w.callWhisperWithRetry(ctx, chunkPath, videoID)
			if err != nil {
				return fmt.Errorf("failed to process chunk %d: %w", i, err)
			}

			// Adjust timestamps and append segments
			for _, segment := range resp.Segments {
				segment.Start += totalDuration
				segment.End += totalDuration
				finalResp.Segments = append(finalResp.Segments, segment)
			}

			// Use the chunk's duration to offset the next chunk's segments
			// If Whisper doesn't return duration per chunk reliably, we'd need ffprobe
			if resp.Duration > 0 {
				totalDuration += resp.Duration
			} else {
				// Fallback to extraction duration if possible, or skip (though it might cause overlap)
				slog.Warn("Whisper did not return duration for chunk", "video_id", videoID, "chunk", i)
				// We could use ffprobe here if needed
			}

			if i == 0 {
				finalResp.Language = resp.Language
			}
		}
		finalResp.Duration = totalDuration
	}

	slog.Info("Whisper transcription completed",
		"video_id", videoID,
		"language", finalResp.Language,
		"duration", finalResp.Duration,
		"segments", len(finalResp.Segments))

	vttContent := w.convertToWebVTTOpenAI(finalResp)

	vttKey := fmt.Sprintf("captions/%s/%s.vtt", teamID, videoID)
	vttReader := strings.NewReader(vttContent)
	if err := w.store.Put(ctx, vttKey, vttReader, int64(len(vttContent)), "text/vtt"); err != nil {
		return fmt.Errorf("failed to upload VTT file: %w", err)
	}

	captionID := uuid.New().String()
	languageLabel := w.getLanguageLabel(finalResp.Language)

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
		Lang:     finalResp.Language,
		Label:    &languageLabel,
		URL:      fmt.Sprintf("/api/v1/videos/%s/captions/%s/file", videoID, captionID),
		FileUUID: &captionID,
	}

	if err := w.db.Create(&caption).Error; err != nil {
		return fmt.Errorf("failed to save caption track: %w", err)
	}

	slog.Info("Transcript saved successfully", "video_id", videoID, "language", finalResp.Language, "caption_id", captionID)
	return nil
}

func (w *VideoWorker) callWhisperWithRetry(ctx context.Context, audioPath, videoID string) (*openai.AudioResponse, error) {
	var lastErr error
	maxRetries := 3
	startTime := time.Now()

	for attempt := 0; attempt < maxRetries; attempt++ {
		if attempt > 0 {
			slog.Info("Retrying Whisper API call", "video_id", videoID, "attempt", attempt, "error", lastErr)
			select {
			case <-ctx.Done():
				return nil, ctx.Err()
			case <-time.After(time.Duration(attempt) * 5 * time.Second): // Simple backoff
			}
		}

		// Increase timeout to 90 minutes for long videos
		apiCtx, cancel := context.WithTimeout(ctx, 90*time.Minute)
		defer cancel()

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

		resp, err := w.openAIClient.CreateTranscription(apiCtx, openai.AudioRequest{
			Model:    openai.Whisper1,
			FilePath: audioPath,
			Format:   openai.AudioResponseFormatVerboseJSON,
			Language: "",
		})
		close(done)

		if err == nil {
			return &resp, nil
		}

		lastErr = err
		// If it's a 4xx error (other than 429), don't retry
		if strings.Contains(err.Error(), "status code: 4") && !strings.Contains(err.Error(), "429") {
			break
		}
	}

	return nil, fmt.Errorf("whisper API call failed after %d attempts: %w", maxRetries, lastErr)
}

// convertToWebVTTOpenAI converts OpenAI Whisper response to WebVTT format and limits cue length.
func (w *VideoWorker) convertToWebVTTOpenAI(resp openai.AudioResponse) string {
	var vtt strings.Builder
	vtt.WriteString("WEBVTT\n\n")

	const maxSegmentDuration = 5.0

	cueNumber := 1
	for _, segment := range resp.Segments {
		duration := segment.End - segment.Start

		if duration <= maxSegmentDuration {
			startTime := formatVTTTimestampOpenAI(segment.Start)
			endTime := formatVTTTimestampOpenAI(segment.End)

			vtt.WriteString(fmt.Sprintf("%d\n", cueNumber))
			vtt.WriteString(fmt.Sprintf("%s --> %s\n", startTime, endTime))
			vtt.WriteString(strings.TrimSpace(segment.Text))
			vtt.WriteString("\n\n")
			cueNumber++
			continue
		}

		text := strings.TrimSpace(segment.Text)
		words := strings.Fields(text)
		if len(words) == 0 {
			continue
		}

		numChunks := int(duration/maxSegmentDuration) + 1
		wordsPerChunk := len(words) / numChunks
		if wordsPerChunk < 1 {
			wordsPerChunk = 1
		}

		for i := 0; i < len(words); i += wordsPerChunk {
			end := i + wordsPerChunk
			if end > len(words) {
				end = len(words)
			}

			chunkStart := segment.Start + (duration * float64(i) / float64(len(words)))
			chunkEnd := segment.Start + (duration * float64(end) / float64(len(words)))

			startTime := formatVTTTimestampOpenAI(chunkStart)
			endTime := formatVTTTimestampOpenAI(chunkEnd)

			vtt.WriteString(fmt.Sprintf("%d\n", cueNumber))
			vtt.WriteString(fmt.Sprintf("%s --> %s\n", startTime, endTime))
			vtt.WriteString(strings.Join(words[i:end], " "))
			vtt.WriteString("\n\n")
			cueNumber++
		}
	}

	return vtt.String()
}

func formatVTTTimestampOpenAI(seconds float64) string {
	hours := int(seconds) / 3600
	minutes := (int(seconds) % 3600) / 60
	secs := int(seconds) % 60
	millis := int((seconds - float64(int(seconds))) * 1000)

	return fmt.Sprintf("%02d:%02d:%02d.%03d", hours, minutes, secs, millis)
}
