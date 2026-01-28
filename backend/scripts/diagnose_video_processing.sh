#!/bin/bash
# Video Processing Diagnostic Script for Production
# Run this on the production server to diagnose stuck video processing

set -e

echo "=========================================="
echo "Video Processing Diagnostic Tool"
echo "=========================================="
echo ""

# 1. Check Environment Variables
echo "1. Checking Environment Variables..."
echo "-----------------------------------"
docker exec dialog-backend env | grep -E "(TRANSCRIPT_PROVIDER|OPENAI_API_KEY|TRANSCRIPTION_AGENT|MAX_CONCURRENT|VIDEO_WORKER|S3_BUCKET|GCP_BUCKET|TRANSCODE)" | sort
echo ""

# 2. Check Backend Logs for Processing Errors
echo "2. Checking Backend Logs for Processing Errors (last 100 lines)..."
echo "-----------------------------------"
docker logs dialog-backend --tail 100 2>&1 | grep -iE "(error|failed|processing|video_id)" | tail -50
echo ""

# 3. Find Videos Stuck in Processing State
echo "3. Finding Videos Stuck in Processing State..."
echo "-----------------------------------"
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
LIMIT 20;
"
echo ""

# 4. Check Specific Video Processing Status
echo "4. To check a specific video, run:"
echo "-----------------------------------"
echo "docker exec dialog-postgres psql -U postgres -d dialog -c \"SELECT id, title, state, source, created_at, updated_at FROM videos WHERE id = 'VIDEO_ID_HERE';\""
echo ""

# 5. Check Backend Logs for Specific Video
echo "5. To check logs for a specific video, run:"
echo "-----------------------------------"
echo "docker logs dialog-backend 2>&1 | grep 'VIDEO_ID_HERE' | tail -50"
echo ""

# 6. Check Video Worker Activity
echo "6. Checking Recent Video Worker Activity..."
echo "-----------------------------------"
docker logs dialog-backend --tail 500 2>&1 | grep -iE "(Starting video processing|Video processing completed|Failed to|video_id)" | tail -30
echo ""

# 7. Check for Transcription Agent Issues
echo "7. Checking Transcription Agent Status..."
echo "-----------------------------------"
if docker ps | grep -q transcription; then
    echo "Transcription agent container is running"
    docker logs $(docker ps --filter "name=transcription" --format "{{.ID}}") --tail 50 2>&1 | grep -iE "(error|failed|processing)" | tail -20
else
    echo "WARNING: Transcription agent container not found"
fi
echo ""

# 8. Check Database for Processing Videos
echo "8. Detailed Processing Video Analysis..."
echo "-----------------------------------"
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
    EXTRACT(EPOCH FROM (NOW() - v.updated_at)) / 60 as minutes_stuck,
    CASE 
        WHEN v.source = 'recording' THEN 'Recording'
        WHEN v.source = 'upload' THEN 'Upload'
        ELSE 'Unknown'
    END as video_type
FROM videos v
WHERE v.state = 'processing'
ORDER BY v.updated_at ASC;
"
echo ""

# 9. Check Storage Access
echo "9. Testing Storage Access (checking if videos exist)..."
echo "-----------------------------------"
echo "Note: This requires checking object store. Run manually:"
echo "docker exec dialog-backend /bin/sh -c 'echo \"Check if video files exist in storage\"'"
echo ""

# 10. Check System Resources
echo "10. Checking System Resources..."
echo "-----------------------------------"
echo "CPU and Memory:"
docker stats --no-stream dialog-backend | tail -1
echo ""
echo "Disk Space:"
df -h / | tail -1
echo ""

# 11. Check for Recovery Service Activity
echo "11. Checking Video Recovery Service Activity..."
echo "-----------------------------------"
docker logs dialog-backend --tail 500 2>&1 | grep -iE "(Recovery|recover|stuck video)" | tail -20
echo ""

echo "=========================================="
echo "Diagnostic Complete"
echo "=========================================="
echo ""
echo "Next Steps:"
echo "1. If videos are stuck, check the specific video_id in logs"
echo "2. Verify environment variables are set correctly"
echo "3. Check if transcription agent is running (if using transcription_agent provider)"
echo "4. Check storage bucket access"
echo "5. Review error messages in backend logs"
