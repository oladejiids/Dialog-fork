# Resilient Video Pipeline Plan

## Objectives
- Guarantee reliable ingestion and playback of captured sessions with deterministic processing states (`processing → transcoding → ready`).
- Support multiple MP4 renditions driven by `TRANSCODE_TARGET_RESOLUTIONS` (values like `1080p,720p,480p`) while keeping per-team storage quotas accurate.
- Integrate Google Cloud Transcoder as the managed provider, backed by our existing service-account JSON at `backend/gcp.json`.
- Keep the pipeline observable, restart-safe, and tolerant of provider or network failures.

## Current Baseline (Nov 2025)
- Upload worker stores originals at `videos/{teamID}/{videoID}/source` and emits `video.processing` jobs.
- `transcode_worker` runs on the FFmpeg provider stub; `Video.TranscodedVersions` map is persisted but never populated.
- Frontend quality selector reads `VITE_VIDEO_TARGET_RESOLUTIONS` (values like `1080p,720p,480p`) to display available variants once backend supplies metadata.
- Storage quota logic only counts original uploads.

## Target Architecture
1. **Stateful orchestration**: `video_worker` owns lifecycle transitions, enqueuing provider-specific jobs and updating DB states.
2. **Provider abstraction**: `transcode_worker` dispatches to either `ffmpeg` (local dev) or `gcp` (production) via a `Transcoder` interface.
3. **Managed transcoding**: GCP Transcoder jobs pull input from `gs://{bucket}/videos/{team}/{video}/source/*` and emit MP4 renditions into `gs://{bucket}/transcoded_videos/{team}/{video}/{resolution}/` (single bucket, distinct prefixes for roles).
4. **Metadata + quotas**: Once outputs land, worker records bitrate, byte size, duration per rendition and increments the owning team’s quota counters.
5. **Delivery assets**: No manifests needed initially; clients request the MP4 rendition directly via signed URLs with byte-range support from `/transcoded_videos/...` paths.
6. **Observability**: Central logging (Plogger) + metrics for queue depth, job statuses, and error classes; alerts when a video is stuck > N minutes.

## Pipeline Walkthrough
1. **Ingest**
   - Upload API writes source file, records initial `processing` state, creates `VideoUpload` record (size, mime, duration guess).
   - A `video_processing` job is enqueued with references to team/video IDs.
2. **Pre-processing**
   - Worker probes metadata via FFprobe (or Transcoder inspection) to determine duration, aspect ratio, key frame interval hints.
   - Worker expands desired renditions from `TRANSCODE_TARGET_RESOLUTIONS`, filtering by source resolution to avoid upscaling.
3. **Job Submission**
   - For provider `gcp`, worker loads credentials from `backend/gcp.json`, instantiates `transcoder.NewClient(ctx, option.WithCredentialsJSON(...))`.
   - Builds `Job` with `InputUri`, `OutputUri`, `ElementaryStreams`, and `MuxStreams` that produce MP4 outputs only, tagging job name as `teams/{teamID}/videos/{videoID}/{timestamp}` for traceability.
   - Persists DB state to `transcoding` with `TranscodingProviderJobID` for later reconciliation.
4. **Monitoring & Retries**
   - Poll job via `projects.locations.jobs.get` (exponential backoff). If job succeeds, emit `video.transcode.completed` job; on failure, log + mark attempt, requeue with jitter (max retries configurable by `TRANSCODE_MAX_RETRIES`).
   - Transient errors (HTTP 5xx, quota) are retried; fatal errors (unsupported codec) mark video `failed` with surfaced reason.
5. **Output Harvesting**
   - After success, worker lists `gs://.../transcoded_videos/{team}/{video}/**` to capture all variants.
   - For each rendition folder, compute:
     - `sizeBytes` via GCS metadata.
     - `averageBitrate` using manifest or `job.outputDetails`.
     - `duration` fallback to source duration.
   - Update `Video.TranscodedVersions[resolution]` with metadata and finalize state `ready`.
   - Increment `Team.Usage.TranscodedBytes` (new column) and include in quota checks.
6. **Delivery**
   - Signed URLs (or CDN fronting the same bucket) expose direct MP4 files per resolution; clients rely on HTTP byte ranges for scrubbing.
   - Frontend fetches `/api/videos/:id/streams` to get rendition metadata + URLs, populating quality selector.

## Resilience & Recovery
- **Idempotent jobs**: Job submission stores `jobName`; retries first check if job already exists before creating new one.
- **Checkpointing**: Each worker step updates DB fields (`lastCheckedAt`, `lastJobState`) to allow resuming after restart.
- **Dead-letter queue**: After max retries, send payload to `video_transcode_dlq` for manual intervention.
- **Storage consistency**: Outputs are written to staging folder first, then moved into `/transcoded_videos/...` atomically to avoid partial reads.

## Configuration & Secrets
- `TRANSCODE_PROVIDER=ffmpeg|gcp|skip` (re-uses existing flag, default ffmpeg for local).
- `TRANSCODE_TARGET_RESOLUTIONS=1080p,720p,480p` (descending list; backend filters out values higher than source).
- `TRANSCODE_POLL_INTERVAL_SECONDS` (single knob for status checks, defaults sensibly when unset).
- `TRANSCODE_MAX_RETRIES` and `TRANSCODE_RETRY_DELAY_SECONDS` control the limited retry loop that only surfaces failures via logs.
- `GCP_BUCKET` and `GCP_CREDENTIALS_FILE` (already present) are reused for both uploads (`/videos/...`) and renditions (`/transcoded_videos/...`).
- `TRANSCODE_LOCATION` (optional, default `us-central1`) picks the Transcoder regional endpoint when using provider `gcp`.

## Observability & Tooling
- Structured logs keyed by `team_id`, `video_id`, `job_id`, `provider`.
- Metrics: `transcode_job_duration`, `transcode_failures_total`, `transcode_bytes_total` by resolution.
- Optional tracing span around the full pipeline with annotations for external API calls.
- Emit explicit log entries when a video transitions to `ready` or `failed`, including retry counts governed by `TRANSCODE_MAX_RETRIES` / `TRANSCODE_RETRY_DELAY_SECONDS`.

## Confirmed Decisions (Nov 21, 2025)
1. **Bucket strategy**: Single bucket with prefixes; keep uploads under `/videos/` and renditions under `/transcoded_videos/{team}/{video}/{resolution}/`.
2. **Delivery format**: Serve MP4 files directly with HTTP byte-range support; no HLS/DASH manifests required for MVP.
3. **Quota accounting**: Transcoded bytes count toward the same team quota (tracked via new `TranscodedBytes` counter).
4. **Notifications & retries**: Surface outcomes through structured logs only; expose ENV knobs for retry counts/intervals instead of external alerts.

## Immediate Next Steps
1. Implement `gcpTranscoder` client wrapper with credential loading + job builder helpers.
2. Extend DB models/migrations for provider job IDs, retry counters, and quota columns.
3. Flesh out `transcode_worker` to handle provider fan-out, polling, and metadata persistence.
4. Add API surface for frontend to fetch rendition metadata + signed URLs.
5. Update infra/README with GCP setup steps (API enablement, IAM roles, bucket lifecycle rules).
