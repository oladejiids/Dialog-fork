package workers

import (
	"bytes"
	"context"
	"fmt"
	"io"
	"io/fs"
	"log/slog"
	"os"
	"os/exec"
	"path"
	"path/filepath"
	"strconv"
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
	renditionFiles := make(map[string]string, len(qualities))
	defer func() {
		for _, filePath := range renditionFiles {
			if filePath == "" {
				continue
			}
			if err := os.Remove(filePath); err != nil && !os.IsNotExist(err) {
				slog.Debug("cleanup transcoded file", "path", filePath, "error", err)
			}
		}
	}()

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

		renditionFiles[quality] = outputPath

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

	manifests, adaptiveBytes, err := w.buildAdaptiveStreamingPackages(ctx, videoID, teamID, tmpDir, qualities, renditionFiles)
	if err != nil {
		w.setTranscodeJobStatus(teamID, videoID, jobID, err)
		return err
	}
	totalBytes += adaptiveBytes

	completedAt := time.Now().UTC()
	if err := w.persistTranscodeResults(teamID, videoID, versions, totalBytes, manifests, completedAt); err != nil {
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

	if err := w.persistTranscodeResults(teamID, videoID, versions, total, nil, completedAt); err != nil {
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
		"-vf", fmt.Sprintf("scale=%d:%d:force_original_aspect_ratio=decrease,pad=%d:%d:(%d-iw)/2:(%d-ih)/2,setsar=1,setdar=16/9,fps=24000/1001", job.Width, job.Height, job.Width, job.Height, job.Width, job.Height),
		"-c:v", "libsvtav1",
		"-preset", "6", // SVT-AV1 preset (0-13, higher = faster but lower quality)
		"-rc", "1", // VBR rate control to enable bitrate settings
		"-b:v", fmt.Sprintf("%dk", job.VideoBitrateKbps),
		"-pix_fmt", "yuv420p10le", // 10-bit for better AV1 quality
		"-g", "120", // GOP size (4 seconds at 30fps)
		"-keyint_min", "120", // Minimum keyframe interval
		"-movflags", "+faststart",
		"-color_range", "tv",
		"-color_primaries", "bt709",
		"-color_trc", "bt709",
		"-colorspace", "bt709",
		"-video_track_timescale", "60000",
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

func (w *VideoWorker) buildAdaptiveStreamingPackages(ctx context.Context, videoID, teamID, tmpDir string, qualities []string, renditionFiles map[string]string) (*models.StreamManifests, int64, error) {
	if len(qualities) == 0 {
		return nil, 0, fmt.Errorf("no qualities available for adaptive streaming")
	}

	orderedPaths := make([]string, 0, len(qualities))
	for _, quality := range qualities {
		filePath := renditionFiles[quality]
		if strings.TrimSpace(filePath) == "" {
			return nil, 0, fmt.Errorf("missing rendition artifact for quality %s", quality)
		}
		absPath, err := filepath.Abs(filePath)
		if err != nil {
			return nil, 0, fmt.Errorf("resolve rendition path %s: %w", filePath, err)
		}
		orderedPaths = append(orderedPaths, absPath)
	}

	cmafDir := filepath.Join(tmpDir, "cmaf")
	if err := os.RemoveAll(cmafDir); err != nil {
		return nil, 0, fmt.Errorf("reset CMAF directory: %w", err)
	}
	if err := os.MkdirAll(cmafDir, 0o755); err != nil {
		return nil, 0, fmt.Errorf("create CMAF directory: %w", err)
	}

	if err := runFFmpegCMAFPackager(ctx, qualities, orderedPaths, cmafDir); err != nil {
		return nil, 0, err
	}

	manifests, uploadedBytes, err := w.uploadCMAFOutputs(ctx, teamID, videoID, cmafDir)
	if err != nil {
		return nil, 0, err
	}

	return manifests, uploadedBytes, nil
}

var runFFmpegCMAFPackager = defaultFFmpegCMAFPackager

func defaultFFmpegCMAFPackager(ctx context.Context, qualities, inputPaths []string, outputDir string) error {
	if len(qualities) != len(inputPaths) {
		return fmt.Errorf("input count mismatch for CMAF packaging")
	}

	args := []string{"-y"}
	for _, filePath := range inputPaths {
		args = append(args, "-i", filePath)
	}

	// Map all video streams from each quality
	videoStreamIdx := 0
	for inputIdx := range qualities {
		args = append(args, "-map", fmt.Sprintf("%d:v:0", inputIdx))
		args = append(args, "-c:v:"+strconv.Itoa(videoStreamIdx), "copy")
		videoStreamIdx++
	}

	// Map only ONE audio stream (from the first/highest quality input)
	// All video qualities share the same audio track
	args = append(args, "-map", "0:a:0")
	args = append(args, "-c:a:0", "copy")

	args = append(args,
		"-f", "dash",
		"-seg_duration", "4",
		"-use_template", "1",
		"-use_timeline", "1",
		"-window_size", "0",
		"-extra_window_size", "0",
		"-remove_at_exit", "0",
		"-init_seg_name", "init_$RepresentationID$.m4s",
		"-media_seg_name", "chunk_$RepresentationID$_$Number%05d$.m4s",
		"-adaptation_sets", "id=0,streams=v id=1,streams=a",
		"-hls_playlist", "1",
		"-hls_master_name", "master.m3u8",
		"stream.mpd",
	)

	cmd := exec.CommandContext(ctx, "ffmpeg", args...)
	cmd.Stdout = io.Discard
	var stderr bytes.Buffer
	cmd.Stderr = &stderr
	cmd.Dir = outputDir

	if err := cmd.Run(); err != nil {
		return fmt.Errorf("ffmpeg CMAF packaging failed: %w: %s", err, strings.TrimSpace(stderr.String()))
	}

	return nil
}

func (w *VideoWorker) uploadCMAFOutputs(ctx context.Context, teamID, videoID, sourceDir string) (*models.StreamManifests, int64, error) {
	baseKey := path.Join("transcoded_videos", teamID, videoID, "cmaf")
	var uploadedBytes int64
	var hlsFound, dashFound bool

	walkErr := filepath.WalkDir(sourceDir, func(entryPath string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if d.IsDir() {
			return nil
		}

		rel, err := filepath.Rel(sourceDir, entryPath)
		if err != nil {
			return err
		}
		rel = filepath.ToSlash(rel)
		key := path.Join(baseKey, rel)

		file, err := os.Open(entryPath)
		if err != nil {
			return err
		}
		info, err := file.Stat()
		if err != nil {
			file.Close()
			return err
		}

		contentType := adaptiveContentType(rel)
		if err := w.store.Put(ctx, key, file, info.Size(), contentType); err != nil {
			file.Close()
			return fmt.Errorf("upload CMAF asset %s: %w", key, err)
		}
		file.Close()

		uploadedBytes += info.Size()
		switch rel {
		case "master.m3u8":
			hlsFound = true
		case "stream.mpd":
			dashFound = true
		}
		return nil
	})
	if walkErr != nil {
		return nil, 0, fmt.Errorf("upload CMAF outputs: %w", walkErr)
	}

	if !hlsFound && !dashFound {
		return nil, 0, fmt.Errorf("adaptive manifests missing for video %s", videoID)
	}

	manifests := &models.StreamManifests{BaseKey: baseKey}
	if hlsFound {
		manifests.HLS = &models.ManifestReference{Key: path.Join(baseKey, "master.m3u8")}
	}
	if dashFound {
		manifests.DASH = &models.ManifestReference{Key: path.Join(baseKey, "stream.mpd")}
	}

	return manifests, uploadedBytes, nil
}

func adaptiveContentType(name string) string {
	ext := strings.ToLower(filepath.Ext(name))
	switch ext {
	case ".m3u8":
		return "application/vnd.apple.mpegurl"
	case ".mpd":
		return "application/dash+xml"
	case ".m4s":
		return "video/iso.segment"
	default:
		return "application/octet-stream"
	}
}
