package workers

import (
	"context"
	"fmt"
	"log/slog"
	"strings"
	"time"
)

const defaultTranscodeProvider = "ffmpeg"

// transcodeVideo delegates to the configured transcoding provider.
func (w *VideoWorker) transcodeVideo(ctx context.Context, videoID, teamID, videoPath, tmpDir string) error {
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
		case "skip", "noop", "none", "mock":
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

// transcodeVideoFFmpeg transcodes the video to multiple qualities using FFmpeg.
// This function is currently a placeholder for future implementation.
func (w *VideoWorker) transcodeVideoFFmpeg(ctx context.Context, videoID, teamID, videoPath, tmpDir string) error {
	_ = videoPath
	_ = tmpDir

	logger := slog.With("video_id", videoID, "team_id", teamID, "provider", "ffmpeg")
	logger.Info("Starting FFmpeg transcoding", "target_resolutions", w.transcodeTargetResolutions)

	// TODO: Implement FFmpeg transcoding
	// For each resolution in w.transcodeTargetResolutions:
	//   1. Determine output resolution and bitrate based on quality string (e.g., "1080p", "720p", "480p")
	//   2. Use FFmpeg to transcode the video:
	//      - Example: ffmpeg -i input.mp4 -vf scale=1920:1080 -c:v libx264 -b:v 5000k -c:a aac -b:a 128k output_1080p.mp4
	//   3. Upload transcoded file to storage at key: videos/{teamID}/{videoID}/{quality}
	//   4. Calculate file size and other metadata
	//   5. Update video.TranscodedVersions map in database with:
	//      - Key: storage key for this quality
	//      - Resolution: quality string (e.g., "1080p")
	//      - Width: video width in pixels
	//      - Height: video height in pixels
	//      - Bitrate: video bitrate in kbps
	//      - FileSizeBytes: file size in bytes
	//      - CreatedAt: ISO timestamp
	//
	// Example quality profiles:
	//   1080p: 1920x1080, 5000 kbps video, 128 kbps audio
	//   720p:  1280x720,  2500 kbps video, 128 kbps audio
	//   480p:  854x480,   1000 kbps video, 96 kbps audio
	//
	// References:
	//   - FFmpeg scaling: https://trac.ffmpeg.org/wiki/Scaling
	//   - FFmpeg encoding: https://trac.ffmpeg.org/wiki/Encode/H.264
	//   - Context cancellation: Use ctx for timeout and cancellation support

	logger.Info("FFmpeg transcoding placeholder - implementation pending")
	return nil
}

// getQualityProfile returns the resolution and bitrate settings for a given quality string.
// This is a helper function for future FFmpeg implementation.
func (w *VideoWorker) getQualityProfile(quality string) (width int, height int, videoBitrate int, audioBitrate int) {
	quality = strings.ToLower(strings.TrimSpace(quality))

	switch quality {
	case "1080p":
		return 1920, 1080, 5000, 128 // 5000 kbps video, 128 kbps audio
	case "720p":
		return 1280, 720, 2500, 128 // 2500 kbps video, 128 kbps audio
	case "480p":
		return 854, 480, 1000, 96 // 1000 kbps video, 96 kbps audio
	case "360p":
		return 640, 360, 600, 96 // 600 kbps video, 96 kbps audio
	default:
		// Default to 720p if unknown quality
		return 1280, 720, 2500, 128
	}
}
