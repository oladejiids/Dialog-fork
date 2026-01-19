#!/bin/bash
# Check a specific stuck video
# Usage: ./check_stuck_video.sh VIDEO_ID

VIDEO_ID=$1

if [ -z "$VIDEO_ID" ]; then
    echo "Usage: $0 VIDEO_ID"
    echo "Example: $0 abc123-def456-ghi789"
    exit 1
fi

echo "=========================================="
echo "Checking Video: $VIDEO_ID"
echo "=========================================="
echo ""

# 1. Get video details from database
echo "1. Video Details from Database:"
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
    EXTRACT(EPOCH FROM (NOW() - updated_at)) / 60 as minutes_since_update,
    EXTRACT(EPOCH FROM (NOW() - created_at)) / 60 as minutes_since_creation,
    file_size_bytes,
    duration_sec,
    thumbnail_url
FROM videos 
WHERE id = '$VIDEO_ID';
"
echo ""

# 2. Check backend logs for this video
echo "2. Backend Logs for Video (last 50 lines):"
echo "-----------------------------------"
docker logs dialog-backend 2>&1 | grep "$VIDEO_ID" | tail -50
echo ""

# 3. Check if video file exists in storage
echo "3. Checking Video File in Storage:"
echo "-----------------------------------"
TEAM_ID=$(docker exec dialog-postgres psql -U postgres -d ascents_dialog -t -c "SELECT team_id FROM videos WHERE id = '$VIDEO_ID';" | xargs)
if [ ! -z "$TEAM_ID" ]; then
    echo "Team ID: $TEAM_ID"
    echo "Expected storage path: videos/$TEAM_ID/$VIDEO_ID"
    echo "Note: Check storage bucket manually or via backend API"
else
    echo "Could not find team_id for video"
fi
echo ""

# 4. Check for associated recording (if source is recording)
echo "4. Checking Associated Recording (if applicable):"
echo "-----------------------------------"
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
WHERE video_id = '$VIDEO_ID';
"
echo ""

# 5. Check for transcript status
echo "5. Checking Transcript Status:"
echo "-----------------------------------"
docker exec dialog-postgres psql -U postgres -d ascents_dialog -c "
SELECT 
    id,
    video_id,
    provider,
    status,
    created_at,
    updated_at
FROM transcripts
WHERE video_id = '$VIDEO_ID'
ORDER BY created_at DESC
LIMIT 5;
"
echo ""

echo "=========================================="
echo "Analysis Complete"
echo "=========================================="
