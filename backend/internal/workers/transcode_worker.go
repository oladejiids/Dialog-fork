package workers

import (
	"bytes"
	"context"
	"fmt"
	"io"
	"log/slog"
	"os"
	"os/exec"
	"path"
	"path/filepath"
	"strings"
	"time"

	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
)

const defaultTranscodeProvider = "ffmpeg"

// transcodeVideo delegates to the configured transcoding provider.
func (w *VideoWorker) transcodeVideo(ctx context.Context, videoID, teamID, videoPath, tmpDir string) error {
	if w.transcodeSlots != nil {
		w.transcodeSlots <- struct{}{}
		defer func() { <-w.transcodeSlots }()
	}

	provider := w.transcodeProvider
	if provider == "" {
		provider = defaultTranscodeProvider
	}

	maxAttempts := w.transcodeMaxRetries
	if maxAttempts < 1 {
		maxAttempts = 1
	}

	var lastErr error
	for attempt := 1; attempt <= maxAttempts; attempt++ {
		slog.Info("Dispatching video transcoding", "video_id", videoID, "team_id", teamID, "provider", provider, "target_resolutions", w.transcodeTargetResolutions, "attempt", attempt, "max_attempts", maxAttempts)

		switch provider {
		case "gcp":
			lastErr = w.transcodeVideoGCP(ctx, videoID, teamID, videoPath, tmpDir)
		case "ffmpeg":
			lastErr = w.transcodeVideoFFmpeg(ctx, videoID, teamID, videoPath, tmpDir)
		case "mock":
			lastErr = w.transcodeVideoMock(ctx, videoID, teamID)
		case "skip", "noop", "none":
			slog.Info("Skipping video transcoding for provider", "provider", provider, "video_id", videoID, "team_id", teamID)
			return nil
		default:
			slog.Warn("Unknown transcode provider, falling back to default", "requested_provider", provider, "default_provider", defaultTranscodeProvider)
			lastErr = w.transcodeVideoFFmpeg(ctx, videoID, teamID, videoPath, tmpDir)
		}

		if lastErr == nil {
			if attempt > 1 {
				slog.Info("Video transcoding succeeded after retries", "video_id", videoID, "team_id", teamID, "attempts", attempt)
			}
			return nil
		}

		slog.Warn("Video transcoding attempt failed", "video_id", videoID, "team_id", teamID, "attempt", attempt, "max_attempts", maxAttempts, "error", lastErr)

		if attempt == maxAttempts {
			break
		}

		delay := w.transcodeRetryDelay
		if delay > 0 {
			select {
			case <-ctx.Done():
				return ctx.Err()
			case <-time.After(delay):
			}
		}
	}

	return fmt.Errorf("transcoding failed after %d attempt(s): %w", maxAttempts, lastErr)
}

// transcodeVideoFFmpeg transcodes uploaded videos locally using FFmpeg.
func (w *VideoWorker) transcodeVideoFFmpeg(ctx context.Context, videoID, teamID, videoPath, tmpDir string) error {
	logger := slog.With("video_id", videoID, "team_id", teamID, "provider", "ffmpeg")
	logger.Info("Starting FFmpeg transcoding", "target_resolutions", w.transcodeTargetResolutions)

	qualities := w.normalizedQualities()
	if len(qualities) == 0 {
		return fmt.Errorf("no ffmpeg transcode qualities configured")
	}

	jobID := fmt.Sprintf("ffmpeg-%s", videoID)
	w.setTranscodeJobStatus(teamID, videoID, jobID, nil)

	versions := make(map[string]models.TranscodedVersion, len(qualities))
	var totalBytes int64

	for _, quality := range qualities {
		if err := ctx.Err(); err != nil {
			w.setTranscodeJobStatus(teamID, videoID, jobID, err)
			return err
		}

		width, height, videoBitrate, audioBitrate := w.getQualityProfile(quality)
		outputPath := filepath.Join(tmpDir, fmt.Sprintf("%s.mp4", quality))

		logger.Info("Transcoding quality", "quality", quality, "target_width", width, "target_height", height, "video_bitrate_kbps", videoBitrate, "audio_bitrate_kbps", audioBitrate)

		job := ffmpegJob{
			InputPath:        videoPath,
			OutputPath:       outputPath,
			Width:            width,
			Height:           height,
			VideoBitrateKbps: videoBitrate,
			AudioBitrateKbps: audioBitrate,
		}

		if err := runFFmpegTranscode(ctx, job); err != nil {
			w.setTranscodeJobStatus(teamID, videoID, jobID, err)
			return fmt.Errorf("ffmpeg transcode %s: %w", quality, err)
		}

		file, err := os.Open(outputPath)
		if err != nil {
			w.setTranscodeJobStatus(teamID, videoID, jobID, err)
			return fmt.Errorf("open transcoded output %s: %w", quality, err)
		}

		info, err := file.Stat()
		if err != nil {
			file.Close()
			w.setTranscodeJobStatus(teamID, videoID, jobID, err)
			return fmt.Errorf("stat transcoded output %s: %w", quality, err)
		}

		size := info.Size()
		key := path.Join("transcoded_videos", teamID, videoID, fmt.Sprintf("%s.mp4", quality))

		if err := w.store.Put(ctx, key, file, size, "video/mp4"); err != nil {
			file.Close()
			w.setTranscodeJobStatus(teamID, videoID, jobID, err)
			return fmt.Errorf("upload transcoded rendition %s: %w", quality, err)
		}
		file.Close()

		if err := os.Remove(outputPath); err != nil {
			logger.Warn("Failed to remove temporary transcoded file", "path", outputPath, "error", err)
		}

		versions[quality] = models.TranscodedVersion{
			Key:           key,
			Resolution:    quality,
			Width:         width,
			Height:        height,
			Bitrate:       videoBitrate,
			FileSizeBytes: size,
			CreatedAt:     time.Now().UTC().Format(time.RFC3339),
		}
		totalBytes += size
	}

	if len(versions) == 0 {
		return fmt.Errorf("ffmpeg transcoder produced no renditions")
	}

	completedAt := time.Now().UTC()
	if err := w.persistTranscodeResults(teamID, videoID, "ffmpeg", jobID, versions, totalBytes, completedAt); err != nil {
		w.setTranscodeJobStatus(teamID, videoID, jobID, err)
		return err
	}

	w.setTranscodeJobStatus(teamID, videoID, jobID, nil)
	logger.Info("FFmpeg transcoding completed", "video_id", videoID, "team_id", teamID, "renditions", len(versions), "bytes", totalBytes)
	return nil
}

func (w *VideoWorker) transcodeVideoMock(ctx context.Context, videoID, teamID string) error {
	if err := ctx.Err(); err != nil {
		return err
	}

	qualities := w.normalizedQualities()
	if len(qualities) == 0 {
		qualities = []string{"720p"}
	}

	completedAt := time.Now().UTC()
	versions := make(map[string]models.TranscodedVersion, len(qualities))
	var total int64
	createdAt := completedAt.Format(time.RFC3339)

	for _, quality := range qualities {
		width, height, bitrate, _ := w.getQualityProfile(quality)
		fileSize := int64(10 * 1024 * 1024) // 10MB placeholder to keep counts realistic
		key := fmt.Sprintf("transcoded_videos/%s/%s/%s.mp4", teamID, videoID, quality)
		versions[quality] = models.TranscodedVersion{
			Key:           key,
			Resolution:    quality,
			Width:         width,
			Height:        height,
			Bitrate:       bitrate,
			FileSizeBytes: fileSize,
			CreatedAt:     createdAt,
		}
		total += fileSize
	}

	if err := w.persistTranscodeResults(teamID, videoID, "mock", "mock-job", versions, total, completedAt); err != nil {
		return err
	}

	slog.Info("Mock transcoding completed", "video_id", videoID, "team_id", teamID, "renditions", len(versions))
	return nil
}

// getQualityProfile returns the resolution and bitrate settings for a given quality string.
// This is a helper function for future FFmpeg implementation.
func (w *VideoWorker) getQualityProfile(quality string) (width int, height int, videoBitrate int, audioBitrate int) {
	quality = strings.ToLower(strings.TrimSpace(quality))

	switch quality {
	case "1080p":
		return 1920, 1080, 3500, 128 // 3500 kbps video (30% reduction from 5000 for AV1 efficiency), 128 kbps audio
	case "720p":
		return 1280, 720, 1750, 128 // 1750 kbps video (30% reduction from 2500 for AV1 efficiency), 128 kbps audio
	case "480p":
		return 854, 480, 700, 96 // 700 kbps video (30% reduction from 1000 for AV1 efficiency), 96 kbps audio
	case "360p":
		return 640, 360, 420, 96 // 420 kbps video (30% reduction from 600 for AV1 efficiency), 96 kbps audio
	default:
		// Default to 720p if unknown quality
		return 1280, 720, 1750, 128
	}
}

type ffmpegJob struct {
	InputPath        string
	OutputPath       string
	Width            int
	Height           int
	VideoBitrateKbps int
	AudioBitrateKbps int
}

var runFFmpegTranscode = defaultFFmpegTranscode

func defaultFFmpegTranscode(ctx context.Context, job ffmpegJob) error {
	args := []string{
		"-y",
		"-i", job.InputPath,
		"-vf", fmt.Sprintf("scale=%d:%d:force_original_aspect_ratio=decrease,pad=%d:%d:(%d-iw)/2:(%d-ih)/2", job.Width, job.Height, job.Width, job.Height, job.Width, job.Height),
		"-c:v", "libsvtav1",
		"-preset", "6", // SVT-AV1 preset (0-13, higher = faster but lower quality)
		"-crf", "35", // Constant Rate Factor for quality-based encoding
		"-b:v", fmt.Sprintf("%dk", job.VideoBitrateKbps),
		"-maxrate", fmt.Sprintf("%dk", job.VideoBitrateKbps),
		"-bufsize", fmt.Sprintf("%dk", job.VideoBitrateKbps*2),
		"-pix_fmt", "yuv420p10le", // 10-bit for better AV1 quality
		"-g", "120", // GOP size (4 seconds at 30fps)
		"-keyint_min", "120", // Minimum keyframe interval
		"-sc_threshold", "0", // Disable scene change detection for consistent streaming
		"-movflags", "+faststart",
		"-c:a", "aac",
		"-b:a", fmt.Sprintf("%dk", job.AudioBitrateKbps),
		"-ac", "2",
		job.OutputPath,
	}

	cmd := exec.CommandContext(ctx, "ffmpeg", args...)
	cmd.Stdout = io.Discard
	var stderr bytes.Buffer
	cmd.Stderr = &stderr

	if err := cmd.Run(); err != nil {
		return fmt.Errorf("ffmpeg command failed: %w: %s", err, strings.TrimSpace(stderr.String()))
	}

	return nil
}
