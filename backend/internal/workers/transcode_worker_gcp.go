package workers

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"os"
	"path"
	"path/filepath"
	"strings"
	"sync"
	"time"

	transcoder "cloud.google.com/go/video/transcoder/apiv1"
	transcoderpb "cloud.google.com/go/video/transcoder/apiv1/transcoderpb"
	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"golang.org/x/sync/errgroup"
	"google.golang.org/api/option"
	"google.golang.org/protobuf/types/known/durationpb"
)

// transcodeVideoGCP submits a job to Google Cloud Transcoder and waits for completion.
// After GCP produces H.264/AAC MP4 renditions, downloads them locally and packages into CMAF
// format with DASH/HLS manifests using FFmpeg, matching the FFmpeg transcoder output.
func (w *VideoWorker) transcodeVideoGCP(ctx context.Context, videoID, teamID, videoPath, tmpDir string) error {
	const provider = "gcp"

	_ = videoPath // Not used - GCP reads from GCS

	if len(w.gcpCredentialsJSON) == 0 || w.gcpTranscoderProject == "" {
		return fmt.Errorf("gcp transcoder credentials are not configured")
	}
	if strings.TrimSpace(w.gcpBucket) == "" {
		return fmt.Errorf("gcp transcoder bucket is not configured")
	}

	qualities := w.normalizedQualities()
	if len(qualities) == 0 {
		return fmt.Errorf("no transcoding qualities configured")
	}

	client, err := transcoder.NewClient(ctx, option.WithCredentialsJSON(w.gcpCredentialsJSON))
	if err != nil {
		return fmt.Errorf("create GCP transcoder client: %w", err)
	}
	defer client.Close()

	inputKey := fmt.Sprintf("videos/%s/%s", teamID, videoID)
	inputURI := fmt.Sprintf("gs://%s/%s", w.gcpBucket, inputKey)
	outputURI := fmt.Sprintf("gs://%s/%s/", w.gcpBucket, path.Join("transcoded_videos", teamID, videoID))

	parent := fmt.Sprintf("projects/%s/locations/%s", w.gcpTranscoderProject, w.transcodeLocation)

	jobConfig := w.buildGCPJobConfig(qualities)
	job := &transcoderpb.Job{
		InputUri:  inputURI,
		OutputUri: outputURI,
		JobConfig: &transcoderpb.Job_Config{Config: jobConfig},
		Labels: map[string]string{
			"team_id":  sanitizeTranscoderLabel(teamID),
			"video_id": sanitizeTranscoderLabel(videoID),
		},
	}

	req := &transcoderpb.CreateJobRequest{
		Parent: parent,
		Job:    job,
	}

	createdJob, err := client.CreateJob(ctx, req)
	if err != nil {
		w.setTranscodeJobStatus(teamID, videoID, "", err)
		return fmt.Errorf("create GCP transcoder job: %w", err)
	}

	jobName := createdJob.GetName()
	w.setTranscodeJobStatus(teamID, videoID, jobName, nil)

	completedJob, err := w.waitForGCPJob(ctx, client, jobName)
	if err != nil {
		w.setTranscodeJobStatus(teamID, videoID, jobName, err)
		return fmt.Errorf("gcp transcoder job failed: %w", err)
	}

	completedAt := time.Now().UTC()
	if ts := completedJob.GetEndTime(); ts != nil {
		completedAt = ts.AsTime().UTC()
	}

	// Collect metadata about GCP-produced renditions
	versions, totalBytes, collectErr := w.collectGCPRenditions(ctx, teamID, videoID, qualities, completedAt)
	if collectErr != nil {
		w.setTranscodeJobStatus(teamID, videoID, jobName, collectErr)
		return collectErr
	}

	// Download GCP renditions locally for CMAF packaging
	slog.Info("Downloading GCP renditions for CMAF packaging", "video_id", videoID, "team_id", teamID, "qualities", qualities)
	renditionFiles, downloadErr := w.downloadGCPRenditions(ctx, teamID, videoID, qualities, tmpDir)
	if downloadErr != nil {
		w.setTranscodeJobStatus(teamID, videoID, jobName, downloadErr)
		return fmt.Errorf("download GCP renditions: %w", downloadErr)
	}
	defer func() {
		for _, filePath := range renditionFiles {
			if filePath == "" {
				continue
			}
			if err := os.Remove(filePath); err != nil && !os.IsNotExist(err) {
				slog.Debug("cleanup downloaded rendition", "path", filePath, "error", err)
			}
		}
	}()

	// Build adaptive streaming packages (DASH/HLS) from downloaded renditions
	slog.Info("Building CMAF packages from GCP renditions", "video_id", videoID, "team_id", teamID)
	manifests, adaptiveBytes, manifestErr := w.buildAdaptiveStreamingPackages(ctx, videoID, teamID, tmpDir, qualities, renditionFiles)
	if manifestErr != nil {
		w.setTranscodeJobStatus(teamID, videoID, jobName, manifestErr)
		return fmt.Errorf("build adaptive streaming packages: %w", manifestErr)
	}
	totalBytes += adaptiveBytes

	// Persist all results including manifests
	if err := w.persistTranscodeResults(ctx, teamID, videoID, versions, totalBytes, manifests, completedAt); err != nil {
		w.setTranscodeJobStatus(teamID, videoID, jobName, err)
		return err
	}

	w.setTranscodeJobStatus(teamID, videoID, jobName, nil)
	slog.Info("GCP transcoding completed with CMAF packaging", "video_id", videoID, "team_id", teamID, "job", jobName, "renditions", len(versions), "total_bytes", totalBytes)
	return nil
}

func (w *VideoWorker) waitForGCPJob(ctx context.Context, client *transcoder.Client, jobName string) (*transcoderpb.Job, error) {
	poll := w.transcodePollInterval
	if poll <= 0 {
		poll = 15 * time.Second
	}

	slog.Info("Starting GCP transcode job polling", "job", jobName, "poll_interval", poll)

	// Immediate first check
	job, err := client.GetJob(ctx, &transcoderpb.GetJobRequest{Name: jobName})
	if err != nil {
		slog.Error("Failed to get GCP transcode job status", "job", jobName, "error", err)
		return nil, fmt.Errorf("get job status: %w", err)
	}
	if isJobDone(job.GetState()) {
		return handleJobCompletion(job, jobName)
	}

	ticker := time.NewTicker(poll)
	defer ticker.Stop()

	for {
		select {
		case <-ctx.Done():
			slog.Warn("GCP transcode job polling cancelled", "job", jobName, "error", ctx.Err())
			return nil, ctx.Err()
		case <-ticker.C:
			job, err := client.GetJob(ctx, &transcoderpb.GetJobRequest{Name: jobName})
			if err != nil {
				slog.Error("Failed to get GCP transcode job status", "job", jobName, "error", err)
				return nil, fmt.Errorf("get job status: %w", err)
			}

			if isJobDone(job.GetState()) {
				return handleJobCompletion(job, jobName)
			}

			slog.Debug("GCP transcode job in progress",
				"job", jobName,
				"state", job.GetState().String())
		}
	}
}

func isJobDone(state transcoderpb.Job_ProcessingState) bool {
	return state == transcoderpb.Job_SUCCEEDED || state == transcoderpb.Job_FAILED
}

func handleJobCompletion(job *transcoderpb.Job, jobName string) (*transcoderpb.Job, error) {
	state := job.GetState()
	if state == transcoderpb.Job_SUCCEEDED {
		slog.Info("GCP transcode job succeeded", "job", jobName)
		return job, nil
	}

	reason := "unknown failure"
	if st := job.GetError(); st != nil && strings.TrimSpace(st.GetMessage()) != "" {
		reason = strings.TrimSpace(st.GetMessage())
	}
	slog.Error("GCP transcode job failed", "job", jobName, "reason", reason)
	return nil, fmt.Errorf("%s", reason)
}

func (w *VideoWorker) collectGCPRenditions(ctx context.Context, teamID, videoID string, qualities []string, completedAt time.Time) (map[string]models.TranscodedVersion, int64, error) {
	versions := make(map[string]models.TranscodedVersion)
	var total int64
	createdAt := completedAt.Format(time.RFC3339)

	for _, quality := range qualities {
		key := path.Join("transcoded_videos", teamID, videoID, fmt.Sprintf("%s.mp4", quality))
		size, err := w.store.GetObjectSize(ctx, key)
		if err != nil {
			slog.Warn("transcode gcp: rendition missing", "video_id", videoID, "team_id", teamID, "quality", quality, "error", err)
			continue
		}
		width, height, bitrate, _ := w.getQualityProfile(quality)
		versions[quality] = models.TranscodedVersion{
			Key:           key,
			Resolution:    quality,
			Codec:         "h264",
			Width:         width,
			Height:        height,
			Bitrate:       bitrate,
			FileSizeBytes: size,
			CreatedAt:     createdAt,
		}
		total += size
	}

	if len(versions) == 0 {
		return nil, 0, fmt.Errorf("gcp transcoder produced no renditions for video %s", videoID)
	}

	return versions, total, nil
}

// downloadGCPRenditions downloads H.264 MP4 renditions from GCS to local tmpDir for CMAF packaging.
// Returns a map of quality -> local file path.
func (w *VideoWorker) downloadGCPRenditions(ctx context.Context, teamID, videoID string, qualities []string, tmpDir string) (map[string]string, error) {
	renditionFiles := make(map[string]string, len(qualities))
	var mu sync.Mutex

	g, ctx := errgroup.WithContext(ctx)

	for _, quality := range qualities {
		quality := quality // capture loop variable
		g.Go(func() error {
			// GCS key for this rendition
			key := path.Join("transcoded_videos", teamID, videoID, fmt.Sprintf("%s.mp4", quality))

			// Local destination path
			localPath := filepath.Join(tmpDir, fmt.Sprintf("%s.mp4", quality))

			// Download from storage
			slog.Debug("Downloading GCP rendition", "quality", quality, "key", key, "local_path", localPath)
			reader, size, _, err := w.store.Get(ctx, key)
			if err != nil {
				return fmt.Errorf("get rendition %s from storage: %w", quality, err)
			}
			defer reader.Close()

			// Create local file
			outFile, err := os.Create(localPath)
			if err != nil {
				return fmt.Errorf("create local file for %s: %w", quality, err)
			}

			// Copy data
			copied, err := io.Copy(outFile, reader)
			outFile.Close()
			if err != nil {
				os.Remove(localPath)
				return fmt.Errorf("download rendition %s: %w", quality, err)
			}

			if size > 0 && copied != size {
				os.Remove(localPath)
				return fmt.Errorf("incomplete download for %s: expected %d bytes, got %d", quality, size, copied)
			}

			mu.Lock()
			renditionFiles[quality] = localPath
			mu.Unlock()

			slog.Debug("Downloaded GCP rendition", "quality", quality, "bytes", copied)
			return nil
		})
	}

	if err := g.Wait(); err != nil {
		return nil, err
	}

	if len(renditionFiles) == 0 {
		return nil, fmt.Errorf("no renditions downloaded")
	}

	return renditionFiles, nil
}

func (w *VideoWorker) persistTranscodeResults(ctx context.Context, teamID, videoID string, versions map[string]models.TranscodedVersion, totalBytes int64, manifests *models.StreamManifests, completedAt time.Time) error {
	var previous models.Video
	if err := w.db.WithContext(ctx).
		Select("id", "team_id", "transcoded_versions", "stream_manifests").
		Where("id = ? AND team_id = ?", videoID, teamID).
		First(&previous).Error; err != nil {
		return fmt.Errorf("load previous transcode metadata: %w", err)
	}

	for k, v := range versions {
		v.CreatedAt = completedAt.Format(time.RFC3339)
		versions[k] = v
	}

	serialized, err := json.Marshal(versions)
	if err != nil {
		return fmt.Errorf("marshal transcode versions: %w", err)
	}

	updates := map[string]any{
		"transcoded_versions": string(serialized),
		"transcoded_bytes":    totalBytes,
	}

	if manifests != nil {
		createdAt := completedAt.Format(time.RFC3339)
		if manifests.HLS != nil {
			manifests.HLS.CreatedAt = createdAt
		}
		if manifests.DASH != nil {
			manifests.DASH.CreatedAt = createdAt
		}
		manifestBytes, err := json.Marshal(manifests)
		if err != nil {
			return fmt.Errorf("marshal stream manifests: %w", err)
		}
		updates["stream_manifests"] = string(manifestBytes)
	}

	if err := w.db.WithContext(ctx).Model(&models.Video{}).
		Where("id = ? AND team_id = ?", videoID, teamID).
		Updates(updates).Error; err != nil {
		return fmt.Errorf("update video transcoding metadata: %w", err)
	}

	if w.transcodeCleanupEnabled {
		w.cleanupObsoleteTranscodeAssets(ctx, teamID, videoID, previous.TranscodedVersions, previous.StreamManifests, versions, manifests)
	}

	return nil
}

func (w *VideoWorker) cleanupObsoleteTranscodeAssets(
	ctx context.Context,
	teamID, videoID string,
	previousVersions map[string]models.TranscodedVersion,
	previousManifests *models.StreamManifests,
	currentVersions map[string]models.TranscodedVersion,
	currentManifests *models.StreamManifests,
) {
	keep := make(map[string]struct{}, len(currentVersions)+2)
	for _, version := range currentVersions {
		key := strings.TrimSpace(version.Key)
		if key != "" {
			keep[key] = struct{}{}
		}
	}
	if currentManifests != nil {
		if currentManifests.HLS != nil {
			if key := strings.TrimSpace(currentManifests.HLS.Key); key != "" {
				keep[key] = struct{}{}
			}
		}
		if currentManifests.DASH != nil {
			if key := strings.TrimSpace(currentManifests.DASH.Key); key != "" {
				keep[key] = struct{}{}
			}
		}
	}

	deleted := 0
	for _, version := range previousVersions {
		key := strings.TrimSpace(version.Key)
		if key == "" {
			continue
		}
		if _, ok := keep[key]; ok {
			continue
		}
		if err := w.store.Delete(ctx, key); err != nil {
			slog.Warn("Failed to delete stale transcoded rendition", "video_id", videoID, "team_id", teamID, "key", key, "error", err)
			continue
		}
		deleted++
	}

	if previousManifests != nil {
		manifestKeys := []string{}
		if previousManifests.HLS != nil {
			manifestKeys = append(manifestKeys, previousManifests.HLS.Key)
		}
		if previousManifests.DASH != nil {
			manifestKeys = append(manifestKeys, previousManifests.DASH.Key)
		}

		for _, key := range manifestKeys {
			cleanKey := strings.TrimSpace(key)
			if cleanKey == "" {
				continue
			}
			if _, ok := keep[cleanKey]; ok {
				continue
			}
			if err := w.store.Delete(ctx, cleanKey); err != nil {
				slog.Warn("Failed to delete stale stream manifest", "video_id", videoID, "team_id", teamID, "key", cleanKey, "error", err)
				continue
			}
			deleted++
		}
	}

	if deleted > 0 {
		slog.Info("Removed obsolete transcoded assets", "video_id", videoID, "team_id", teamID, "deleted", deleted)
	}
}

func (w *VideoWorker) buildGCPJobConfig(qualities []string) *transcoderpb.JobConfig {
	cfg := &transcoderpb.JobConfig{}

	for _, quality := range qualities {
		width, height, videoBitrate, audioBitrate := w.getQualityProfile(quality)

		videoKey := fmt.Sprintf("video-%s", quality)
		audioKey := fmt.Sprintf("audio-%s", quality)

		cfg.ElementaryStreams = append(cfg.ElementaryStreams,
			&transcoderpb.ElementaryStream{
				Key: videoKey,
				ElementaryStream: &transcoderpb.ElementaryStream_VideoStream{
					VideoStream: &transcoderpb.VideoStream{
						CodecSettings: &transcoderpb.VideoStream_H264{
							H264: &transcoderpb.VideoStream_H264CodecSettings{
								Profile:         "high",
								Preset:          "veryfast",
								WidthPixels:     int32(width),
								HeightPixels:    int32(height),
								FrameRate:       30,
								BitrateBps:      int32(videoBitrate * 1000),
								PixelFormat:     "yuv420p",
								RateControlMode: "vbr",
								GopMode: &transcoderpb.VideoStream_H264CodecSettings_GopDuration{
									GopDuration: &durationpb.Duration{Seconds: 2},
								},
							},
						},
					},
				},
			},
			&transcoderpb.ElementaryStream{
				Key: audioKey,
				ElementaryStream: &transcoderpb.ElementaryStream_AudioStream{
					AudioStream: &transcoderpb.AudioStream{
						Codec:           "aac",
						BitrateBps:      int32(audioBitrate * 1000),
						ChannelCount:    2,
						SampleRateHertz: 48000,
					},
				},
			},
		)

		cfg.MuxStreams = append(cfg.MuxStreams,
			&transcoderpb.MuxStream{
				Key:               fmt.Sprintf("mux-%s", quality),
				Container:         "mp4",
				ElementaryStreams: []string{videoKey, audioKey},
				FileName:          fmt.Sprintf("%s.mp4", quality),
			},
		)
	}

	return cfg
}

func (w *VideoWorker) normalizedQualities() []string {
	seen := make(map[string]struct{})
	out := make([]string, 0, len(w.transcodeTargetResolutions))
	for _, quality := range w.transcodeTargetResolutions {
		normalized := strings.ToLower(strings.TrimSpace(quality))
		if normalized == "" {
			continue
		}
		if _, exists := seen[normalized]; exists {
			continue
		}
		seen[normalized] = struct{}{}
		out = append(out, normalized)
	}
	return out
}

func (w *VideoWorker) setTranscodeJobStatus(teamID, videoID, jobID string, lastErr error) {
	// Fields moved to TranscodedVersion, no longer updating video-level fields
}

func sanitizeTranscoderLabel(value string) string {
	value = strings.ToLower(strings.TrimSpace(value))
	if value == "" {
		return "na"
	}
	var b strings.Builder
	b.Grow(len(value))
	for _, r := range value {
		if (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9') || r == '-' || r == '_' {
			b.WriteRune(r)
		}
	}
	sanitized := b.String()
	if sanitized == "" {
		sanitized = "na"
	}
	if len(sanitized) > 63 {
		sanitized = sanitized[:63]
	}
	if sanitized[0] < 'a' || sanitized[0] > 'z' {
		sanitized = "v" + sanitized
		if len(sanitized) > 63 {
			sanitized = sanitized[:63]
		}
	}
	return sanitized
}
