package workers

import (
	"context"
	"encoding/json"
	"fmt"
	"log/slog"
	"path"
	"strings"
	"time"

	transcoder "cloud.google.com/go/video/transcoder/apiv1"
	transcoderpb "cloud.google.com/go/video/transcoder/apiv1/transcoderpb"
	"github.com/IDS-Company/Ascents-Dialog/backend/internal/models"
	"google.golang.org/api/option"
	"gorm.io/gorm"
)

// transcodeVideoGCP submits a job to Google Cloud Transcoder and waits for completion.
func (w *VideoWorker) transcodeVideoGCP(ctx context.Context, videoID, teamID, videoPath, tmpDir string) error { //nolint:revive,staticcheck // tmpDir unused until FFmpeg fallback is implemented
	const provider = "gcp"

	_ = videoPath
	_ = tmpDir

	if len(w.gcpCredentialsJSON) == 0 || w.gcpTranscoderProject == "" {
		return fmt.Errorf("gcp transcoder credentials are not configured")
	}
	if strings.TrimSpace(w.gcpBucket) == "" {
		return fmt.Errorf("gcp transcoder bucket is not configured")
	}

	w.bumpTranscodeAttempt(teamID, videoID, provider)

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
	outputURI := fmt.Sprintf("gs://%s/%s", w.gcpBucket, path.Join("transcoded_videos", teamID, videoID))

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

	versions, totalBytes, collectErr := w.collectGCPRenditions(ctx, teamID, videoID, qualities, completedAt)
	if collectErr != nil {
		w.setTranscodeJobStatus(teamID, videoID, jobName, collectErr)
		return collectErr
	}

	if err := w.persistTranscodeResults(teamID, videoID, provider, jobName, versions, totalBytes, completedAt); err != nil {
		return err
	}

	w.setTranscodeJobStatus(teamID, videoID, jobName, nil)
	slog.Info("GCP transcoding completed", "video_id", videoID, "team_id", teamID, "job", jobName, "renditions", len(versions))
	return nil
}

func (w *VideoWorker) waitForGCPJob(ctx context.Context, client *transcoder.Client, jobName string) (*transcoderpb.Job, error) {
	poll := w.transcodePollInterval
	if poll <= 0 {
		poll = 15 * time.Second
	}

	for {
		job, err := client.GetJob(ctx, &transcoderpb.GetJobRequest{Name: jobName})
		if err != nil {
			return nil, fmt.Errorf("get job status: %w", err)
		}

		switch job.GetState() {
		case transcoderpb.Job_SUCCEEDED:
			return job, nil
		case transcoderpb.Job_FAILED:
			reason := "unknown failure"
			if st := job.GetError(); st != nil && strings.TrimSpace(st.GetMessage()) != "" {
				reason = strings.TrimSpace(st.GetMessage())
			}
			return nil, fmt.Errorf("%s", reason)
		case transcoderpb.Job_PENDING, transcoderpb.Job_RUNNING:
			select {
			case <-ctx.Done():
				return nil, ctx.Err()
			case <-time.After(poll):
			}
		default:
			select {
			case <-ctx.Done():
				return nil, ctx.Err()
			case <-time.After(poll):
			}
		}
	}
}

func (w *VideoWorker) collectGCPRenditions(ctx context.Context, teamID, videoID string, qualities []string, completedAt time.Time) (map[string]models.TranscodedVersion, int64, error) {
	versions := make(map[string]models.TranscodedVersion)
	var total int64
	completedAtISO := completedAt.UTC().Format(time.RFC3339)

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
			Width:         width,
			Height:        height,
			Bitrate:       bitrate,
			FileSizeBytes: size,
			CreatedAt:     completedAtISO,
		}
		total += size
	}

	if len(versions) == 0 {
		return nil, 0, fmt.Errorf("gcp transcoder produced no renditions for video %s", videoID)
	}

	return versions, total, nil
}

func (w *VideoWorker) persistTranscodeResults(teamID, videoID, provider, jobName string, versions map[string]models.TranscodedVersion, totalBytes int64, completedAt time.Time) error {
	serialized, err := json.Marshal(versions)
	if err != nil {
		return fmt.Errorf("marshal transcode versions: %w", err)
	}

	updates := map[string]any{
		"transcoded_versions":    string(serialized),
		"transcoded_bytes":       totalBytes,
		"transcode_provider":     provider,
		"transcode_job_id":       jobName,
		"transcode_completed_at": completedAt,
		"transcode_last_error":   nil,
	}

	if err := w.db.Model(&models.Video{}).
		Where("id = ? AND team_id = ?", videoID, teamID).
		Updates(updates).Error; err != nil {
		return fmt.Errorf("update video transcoding metadata: %w", err)
	}

	return nil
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
								Profile:      "high",
								WidthPixels:  int32(width),
								HeightPixels: int32(height),
								FrameRate:    30,
								BitrateBps:   int32(videoBitrate * 1000),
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

func (w *VideoWorker) bumpTranscodeAttempt(teamID, videoID, provider string) {
	if err := w.db.Model(&models.Video{}).
		Where("id = ? AND team_id = ?", videoID, teamID).
		Updates(map[string]any{
			"transcode_provider": provider,
			"transcode_attempts": gorm.Expr("COALESCE(transcode_attempts,0)+1"),
		}).Error; err != nil {
		slog.Warn("video worker: failed to track transcode attempt", "video_id", videoID, "team_id", teamID, "error", err)
	}
}

func (w *VideoWorker) setTranscodeJobStatus(teamID, videoID, jobID string, lastErr error) {
	updates := map[string]any{}
	if jobID != "" {
		updates["transcode_job_id"] = jobID
	}
	if lastErr != nil {
		updates["transcode_last_error"] = lastErr.Error()
	} else {
		updates["transcode_last_error"] = nil
	}

	if len(updates) == 0 {
		return
	}

	if err := w.db.Model(&models.Video{}).
		Where("id = ? AND team_id = ?", videoID, teamID).
		Updates(updates).Error; err != nil {
		slog.Warn("video worker: failed to update transcode status", "video_id", videoID, "team_id", teamID, "error", err)
	}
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
