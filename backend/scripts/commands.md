# Video Processing Diagnostic Commands

## Video ID: `061d3730-3f2e-43ef-8b93-22df06f295fe`
**Title:** GW update- 15th  
**Project:** End-of-day-summaries

---

## 🔴 CRITICAL ISSUE DETECTED

**Problem:** Recovery service is retrying, but processing never starts. This suggests:
- All processing slots are full (blocked by other videos)
- Processing goroutines are stuck and not releasing slots
- Need to check concurrent processing limits

**Run these commands FIRST to diagnose:**

### 0. Check How Many Videos Are Currently Processing
```bash
docker exec dialog-postgres psql -U postgres -d ascents_dialog -c "
SELECT 
    COUNT(*) as currently_processing,
    MIN(updated_at) as oldest_processing,
    MAX(updated_at) as newest_processing,
    EXTRACT(EPOCH FROM (NOW() - MIN(updated_at))) / 60 as oldest_minutes_stuck
FROM videos 
WHERE state = 'processing';"
```

### 0.1. Check All Processing Videos (to see if slots are blocked)
```bash
docker exec dialog-postgres psql -U postgres -d ascents_dialog -c "
SELECT 
    id,
    title,
    state,
    source,
    created_at,
    updated_at,
    EXTRACT(EPOCH FROM (NOW() - updated_at)) / 60 as minutes_stuck
FROM videos 
WHERE state = 'processing'
ORDER BY updated_at ASC;"
```

### 0.2. Check MAX_CONCURRENT_VIDEO_PROCESSING Setting
```bash
docker exec dialog-backend env | grep MAX_CONCURRENT_VIDEO_PROCESSING
```

### 0.3. Check for "Starting video processing" Logs (should see these if slots are available)
```bash
docker logs dialog-backend --tail 1000 2>&1 | grep "Starting video processing" | tail -20
```

### 0.4. Check for Processing Errors That Might Be Blocking Slots
```bash
docker logs dialog-backend --tail 2000 2>&1 | grep -iE "(Failed to download|Failed to create processing directory|Failed to extract duration|Failed to update info|Failed to generate transcript)" | tail -30
```

### 0.5. Check Recent Video Processing Activity (Last Hour)
```bash
docker logs dialog-backend --since 1h 2>&1 | grep -iE "(Starting video processing|Video processing completed|Failed to)" | tail -50
```

---

## Quick Start - Run These First

### 1. Check This Specific Video Status
```bash
docker exec dialog-postgres psql -U postgres -d ascents_dialog -c "
SELECT 
    id,
    title,
    state,
    source,
    team_id,
    project_slug,
    created_at,
    updated_at,
    EXTRACT(EPOCH FROM (NOW() - updated_at)) / 60 as minutes_stuck,
    EXTRACT(EPOCH FROM (NOW() - created_at)) / 60 as minutes_since_creation,
    file_size_bytes,
    duration_sec,
    thumbnail_url
FROM videos 
WHERE id = '061d3730-3f2e-43ef-8b93-22df06f295fe';"
```

### 2. Check Backend Logs for This Video
```bash
docker logs dialog-backend 2>&1 | grep "061d3730-3f2e-43ef-8b93-22df06f295fe" | tail -100
```

### 3. Check Environment Variables
```bash
docker exec dialog-backend env | grep -E "(TRANSCRIPT_PROVIDER|OPENAI_API_KEY|TRANSCRIPTION_AGENT|MAX_CONCURRENT|VIDEO_WORKER|S3_BUCKET|GCP_BUCKET|TRANSCODE)" | sort
```

---

## Detailed Investigation Commands

### 4. Check Associated Recording (if source is recording)
```bash
docker exec dialog-postgres psql -U postgres -d ascents_dialog -c "
SELECT 
    id,
    call_id,
    video_id,
    status,
    storage_path,
    created_at,
    updated_at
FROM call_recordings
WHERE video_id = '061d3730-3f2e-43ef-8b93-22df06f295fe';"
```

### 5. Check Transcript Status
```bash
docker exec dialog-postgres psql -U postgres -d ascents_dialog -c "
SELECT 
    id,
    video_id,
    provider,
    status,
    created_at,
    updated_at
FROM transcripts
WHERE video_id = '061d3730-3f2e-43ef-8b93-22df06f295fe'
ORDER BY created_at DESC
LIMIT 5;"
```

### 6. Check All Processing Videos (to see if it's a widespread issue)
```bash
docker exec dialog-postgres psql -U postgres -d ascents_dialog -c "
SELECT 
    id,
    title,
    state,
    source,
    team_id,
    project_slug,
    created_at,
    updated_at,
    EXTRACT(EPOCH FROM (NOW() - updated_at)) / 60 as minutes_stuck
FROM videos 
WHERE state = 'processing'
ORDER BY updated_at ASC
LIMIT 20;"
```

### 7. Check Video Worker Activity (Recent Processing Attempts)
```bash
docker logs dialog-backend --tail 500 2>&1 | grep -iE "(Starting video processing|Video processing completed|Failed to download|Failed to generate transcript|Failed to transcode|Failed to update info)" | tail -30
```

### 8. Check for Specific Errors in Logs
```bash
docker logs dialog-backend --tail 1000 2>&1 | grep -iE "(error|failed|061d3730-3f2e-43ef-8b93-22df06f295fe)" | tail -50
```

### 9. Check Recovery Service Activity
```bash
docker logs dialog-backend --tail 500 2>&1 | grep -iE "(Recovery|recover|stuck video|Retrying stuck|061d3730-3f2e-43ef-8b93-22df06f295fe)" | tail -20
```

### 10. Check Transcription Agent Status (if using transcription_agent provider)
```bash
# Check if transcription agent container exists
docker ps | grep transcription

# If exists, check its logs
docker logs $(docker ps --filter "name=transcription" --format "{{.ID}}") --tail 50 2>&1 | grep -iE "(error|failed|061d3730-3f2e-43ef-8b93-22df06f295fe)"
```

### 11. Check System Resources
```bash
# CPU and Memory usage
docker stats --no-stream dialog-backend

# Disk space
df -h /
```

### 12. Check Video File Storage Path
```bash
# First get the team_id
TEAM_ID=$(docker exec dialog-postgres psql -U postgres -d ascents_dialog -t -c "SELECT team_id FROM videos WHERE id = '061d3730-3f2e-43ef-8b93-22df06f295fe';" | xargs)

echo "Team ID: $TEAM_ID"
echo "Expected storage path: videos/$TEAM_ID/061d3730-3f2e-43ef-8b93-22df06f295fe"
echo "For recordings: videos/$TEAM_ID/061d3730-3f2e-43ef-8b93-22df06f295fe.mp4"
```

---

## Advanced Diagnostic Commands

### 13. Check Video Processing Timeline (All Events)
```bash
docker logs dialog-backend 2>&1 | grep "061d3730-3f2e-43ef-8b93-22df06f295fe" | grep -iE "(Starting|completed|failed|error|downloaded|transcript|summary|transcode|state)" | tail -50
```

### 14. Check for Download Failures
```bash
docker logs dialog-backend 2>&1 | grep "061d3730-3f2e-43ef-8b93-22df06f295fe" | grep -iE "(download|Failed to download|Video downloaded)" | tail -20
```

### 15. Check for Transcript Generation Issues
```bash
docker logs dialog-backend 2>&1 | grep "061d3730-3f2e-43ef-8b93-22df06f295fe" | grep -iE "(transcript|Failed to generate transcript|Transcript generation)" | tail -20
```

### 16. Check for Transcoding Issues
```bash
docker logs dialog-backend 2>&1 | grep "061d3730-3f2e-43ef-8b93-22df06f295fe" | grep -iE "(transcode|Failed to transcode|Video transcoding)" | tail -20
```

### 17. Check Video State History (if you have an audit table)
```bash
docker exec dialog-postgres psql -U postgres -d ascents_dialog -c "
SELECT 
    v.id,
    v.title,
    v.state,
    v.source,
    v.created_at,
    v.updated_at,
    CASE 
        WHEN v.state = 'processing' AND v.updated_at < NOW() - INTERVAL '10 minutes' THEN 'STUCK'
        WHEN v.state = 'processing' THEN 'IN_PROGRESS'
        ELSE 'OK'
    END as status
FROM videos v
WHERE v.id = '061d3730-3f2e-43ef-8b93-22df06f295fe';"
```

### 18. Check Concurrent Processing Slots
```bash
# Check how many videos are currently being processed
docker exec dialog-postgres psql -U postgres -d ascents_dialog -c "
SELECT COUNT(*) as currently_processing
FROM videos 
WHERE state = 'processing' 
AND updated_at > NOW() - INTERVAL '5 minutes';"
```

### 19. Check Max Concurrent Processing Setting
```bash
docker exec dialog-backend env | grep MAX_CONCURRENT_VIDEO_PROCESSING
```

### 20. Full Video Details with All Relations
```bash
docker exec dialog-postgres psql -U postgres -d ascents_dialog -c "
SELECT 
    v.id,
    v.title,
    v.state,
    v.source,
    v.team_id,
    v.project_slug,
    v.created_at,
    v.updated_at,
    v.file_size_bytes,
    v.duration_sec,
    v.thumbnail_url,
    cr.status as recording_status,
    cr.storage_path as recording_storage_path,
    t.provider as transcript_provider,
    t.status as transcript_status
FROM videos v
LEFT JOIN call_recordings cr ON cr.video_id = v.id
LEFT JOIN transcripts t ON t.video_id = v.id
WHERE v.id = '061d3730-3f2e-43ef-8b93-22df06f295fe';"
```

---

## Manual Recovery Commands (Use with Caution)

### 21. Manually Trigger Video Processing (if stuck)
```bash
# First, check if video is actually stuck
docker exec dialog-postgres psql -U postgres -d ascents_dialog -c "
SELECT id, state, updated_at, EXTRACT(EPOCH FROM (NOW() - updated_at)) / 60 as minutes_stuck
FROM videos 
WHERE id = '061d3730-3f2e-43ef-8b93-22df06f295fe';"

# If stuck for more than 10 minutes, you can manually trigger recovery
# The recovery service should handle this automatically, but you can check logs:
docker logs dialog-backend --tail 100 2>&1 | grep -i "Recovery.*061d3730-3f2e-43ef-8b93-22df06f295fe"
```

### 22. Check if Video File Exists in Storage
```bash
# Get team_id first
TEAM_ID=$(docker exec dialog-postgres psql -U postgres -d ascents_dialog -t -c "SELECT team_id FROM videos WHERE id = '061d3730-3f2e-43ef-8b93-22df06f295fe';" | xargs)

# Check source type
SOURCE=$(docker exec dialog-postgres psql -U postgres -d ascents_dialog -t -c "SELECT source FROM videos WHERE id = '061d3730-3f2e-43ef-8b93-22df06f295fe';" | xargs)

if [ "$SOURCE" = "recording" ]; then
    echo "Expected path: videos/$TEAM_ID/061d3730-3f2e-43ef-8b93-22df06f295fe.mp4"
else
    echo "Expected path: videos/$TEAM_ID/061d3730-3f2e-43ef-8b93-22df06f295fe"
fi

# Note: You'll need to check the actual storage bucket (S3/GCS) to verify file existence
```

---

## Common Issues and Solutions

### Issue: Video stuck in "processing" state
**Check:**
- Run command #1 to see how long it's been stuck
- Run command #2 to see error messages in logs
- Run command #3 to verify environment variables are set

### Issue: Transcript generation failing
**Check:**
- Run command #3 to verify `TRANSCRIPT_PROVIDER` and `OPENAI_API_KEY` are set
- Run command #10 to check transcription agent status
- Run command #15 to see transcript-specific errors

### Issue: Video download failing
**Check:**
- Run command #14 to see download errors
- Run command #22 to verify file exists in storage
- Check storage bucket credentials

### Issue: Transcoding failing
**Check:**
- Run command #16 to see transcoding errors
- Check `TRANSCODE_PROVIDER` environment variable
- Verify GCP credentials if using GCP transcoding

---

## 🔴 CRITICAL FIX: Stuck Processing Slots

**Current Situation:**
- 2 videos stuck in processing state
- NO "Starting video processing" logs appearing
- Recovery service retries but processing never starts

**Root Cause:** Processing slots are blocked by stuck goroutines that never released their slots.

### Immediate Diagnostic Commands:

#### 23. Check MAX_CONCURRENT_VIDEO_PROCESSING Setting
```bash
docker exec dialog-backend env | grep MAX_CONCURRENT_VIDEO_PROCESSING
```

#### 24. Check for Silent Failures (goroutines dying before logging)
```bash
docker logs dialog-backend --tail 5000 2>&1 | grep -iE "(panic|fatal|goroutine)" | tail -50
```

#### 25. Check if VideoWorker is Initialized
```bash
docker logs dialog-backend 2>&1 | grep -i "video worker initialized" | tail -5
```

#### 26. Check All Recent Processing Attempts
```bash
docker logs dialog-backend --since 2h 2>&1 | grep -iE "(Starting video processing|Recovery.*Retrying|ProcessVideo)" | tail -30
```

#### 27. Check for Errors Right After Recovery Retry (Detailed Logs)
```bash
docker logs dialog-backend --tail 10000 2>&1 | grep -A 5 -B 5 "Recovery: Retrying stuck video processing.*061d3730-3f2e-43ef-8b93-22df06f295fe" | tail -50
```

#### 28. Check if VideoWorker ProcessVideo is Being Called (All Logs)
```bash
docker logs dialog-backend --tail 20000 2>&1 | grep -iE "(video_id=061d3730-3f2e-43ef-8b93-22df06f295fe|video_id=20db5f5d-ee57-4712-b9cf-0926585ee94c)" | grep -v "http\|Recovery: File exists\|Recovery: Retrying" | tail -50
```

### Fix: Restart Backend to Clear Stuck Goroutines

**⚠️ WARNING:** This will interrupt any currently running processing, but it's necessary to clear stuck slots.

```bash
# 1. Restart backend
docker restart dialog-backend

# 2. Wait for backend to start (30 seconds)
sleep 30

# 3. Check if processing starts
docker logs dialog-backend --tail 100 2>&1 | grep -iE "(Starting video processing|Recovery.*Retrying|video worker initialized)" | tail -10

# 4. Monitor processing for the stuck videos
docker logs dialog-backend -f 2>&1 | grep -E "(061d3730-3f2e-43ef-8b93-22df06f295fe|20db5f5d-ee57-4712-b9cf-0926585ee94c|Starting video processing)"
```

### Alternative: Increase Concurrent Processing (if restart doesn't work)

If restart doesn't help, temporarily increase the concurrent limit:

```bash
# Check current docker-compose or environment file
# Add or update: MAX_CONCURRENT_VIDEO_PROCESSING=10
# Then restart: docker restart dialog-backend
```

---

## Quick Diagnostic Script

Save this as `check_video.sh` and run: `./check_video.sh 061d3730-3f2e-43ef-8b93-22df06f295fe`

```bash
#!/bin/bash
VIDEO_ID=$1

echo "=== Video Diagnostic for: $VIDEO_ID ==="
echo ""

echo "1. Video Status:"
docker exec dialog-postgres psql -U postgres -d ascents_dialog -c "
SELECT id, title, state, source, created_at, updated_at,
    EXTRACT(EPOCH FROM (NOW() - updated_at)) / 60 as minutes_stuck
FROM videos WHERE id = '$VIDEO_ID';"

echo ""
echo "2. Recent Logs (last 20 lines):"
docker logs dialog-backend 2>&1 | grep "$VIDEO_ID" | tail -20

echo ""
echo "3. Environment Check:"
docker exec dialog-backend env | grep -E "(TRANSCRIPT_PROVIDER|OPENAI_API_KEY|MAX_CONCURRENT)" | head -5
```

---

## Prevention Strategies (Implemented Fixes)

### 1. Panic Recovery
- All goroutines now have panic recovery to ensure slots are always released
- Even if processing panics, the slot will be freed

### 2. Slot Acquisition Timeout
- Slot acquisition now has a 5-second timeout
- If all slots are busy, the goroutine will log a warning and exit instead of blocking forever

### 3. Duplicate Processing Prevention
- Checks if video is already being processed before starting a new goroutine
- Prevents multiple goroutines from processing the same video

### 4. Overall Processing Timeout
- Each video processing job has a 2-hour maximum timeout
- Prevents videos from processing indefinitely

### 5. Improved Recovery Service
- Recovery threshold increased from 1 minute to 30 minutes
- Prevents false positives for videos that are processing normally

### 6. Better Logging
- Logs when slots are unavailable
- Logs when duplicate processing is attempted
- Better visibility into slot usage

## Monitoring Commands

### Check Slot Usage (if monitoring endpoint exists)
```bash
# Check how many videos are currently processing
docker exec dialog-postgres psql -U postgres -d ascents_dialog -c "
SELECT COUNT(*) as currently_processing
FROM videos 
WHERE state = 'processing' 
AND updated_at > NOW() - INTERVAL '5 minutes';"
```

### Monitor for Slot Issues
```bash
# Watch for slot timeout warnings
docker logs dialog-backend -f 2>&1 | grep -iE "(Failed to acquire processing slot|all slots may be busy)"
```

### Check for Duplicate Processing Attempts
```bash
# Watch for duplicate processing attempts
docker logs dialog-backend -f 2>&1 | grep -iE "(already being processed|skipping duplicate)"
```

---

## Notes

- All commands use database: `ascents_dialog`
- Replace `061d3730-3f2e-43ef-8b93-22df06f295fe` with other video IDs as needed
- Logs are from the `dialog-backend` container
- Database is in the `dialog-postgres` container
- Recovery service runs every 2 minutes automatically
- Videos stuck for >30 minutes will be picked up by recovery service
- Processing slots now have timeout protection to prevent infinite blocking
