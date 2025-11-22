package workers

import (
	"context"
	"fmt"
	"log/slog"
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

// transcodeVideoMock is a mock implementation for testing.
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

	if err := w.persistTranscodeResults(teamID, videoID, versions, total, nil, completedAt); err != nil {
		return err
	}

	slog.Info("Mock transcoding completed", "video_id", videoID, "team_id", teamID, "renditions", len(versions))
	return nil
}

// getQualityProfile returns the resolution and bitrate settings for a given quality string.
func (w *VideoWorker) getQualityProfile(quality string) (width int, height int, videoBitrate int, audioBitrate int) {
	quality = strings.ToLower(strings.TrimSpace(quality))

	switch quality {
	case "1080p":
		return 1920, 1080, 3500, 128 // 3500 kbps video (30% reduction from 5000 for AV1 efficiency), 128 kbps audio
	case "720p":
		return 1280, 720, 1500, 128 // 1500 kbps video (30% reduction from 2500 for AV1 efficiency), 128 kbps audio
	case "480p":
		return 854, 480, 600, 96 // 600 kbps video (30% reduction from 1000 for AV1 efficiency), 96 kbps audio
	case "360p":
		return 640, 360, 350, 96 // 350 kbps video (30% reduction from 600 for AV1 efficiency), 96 kbps audio
	default:
		// Default to 720p if unknown quality
		return 1280, 720, 1500, 128
	}
}
