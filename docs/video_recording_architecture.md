# Video Recording & Processing Architecture

**Version:** 1.0  
**Last Updated:** December 2025

---

## Overview

This document describes the unified video recording and processing architecture for Ascents Dialog. The system handles two video sources—**LiveKit Recordings** and **Manual Uploads**—through a single, optimized pipeline that eliminates redundant file operations.

### Key Features
- **Zero-copy architecture**: LiveKit writes directly to final storage location
- **Unified processing**: Both recording types use identical processing pipeline
- **Real-time processing**: Video processing begins immediately after recording ends
- **Context-aware summaries**: AI summaries include chat history from calls

---

## System Architecture

```mermaid
graph TB
    subgraph Sources
        A1[LiveKit Recording]
        A2[Manual Upload]
    end
    
    subgraph Storage["Object Storage (GCS/S3)"]
        B[videos/teamID/videoID.mp4]
    end
    
    subgraph Processing["Video Worker Pipeline"]
        C1[Thumbnail Generation]
        C2[Transcoding]
        C3[Transcript Generation]
        C4[AI Summary with Chat Context]
    end
    
    subgraph Database
        D1[(Video Record)]
        D2[(Call Recording)]
        D3[(Chat Messages)]
    end
    
    A1 -->|Direct Write| B
    A2 -->|Multipart Upload| B
    
    B --> Processing
    
    Processing --> D1
    D2 -.->|Context| C4
    D3 -.->|Context| C4
    
    D1 -->|Ready| E[Video Available to Users]
```

---

## Recording Flow

### 1. Start Recording

```mermaid
sequenceDiagram
    participant U as User
    participant F as Frontend
    participant B as Backend
    participant LK as LiveKit
    participant DB as Database
    participant S as Object Storage
    
    U->>F: Click "Start Recording"
    F->>B: POST /calls/:id/recording/start
    
    rect rgb(240, 250, 255)
        Note over B: Pre-create Video Record
        B->>B: Generate VideoID (UUID)
        B->>DB: Create Video (status=recording)
        B->>DB: Create CallRecording (linked to VideoID)
    end
    
    B->>LK: StartEgress(output=videos/teamID/videoID.mp4)
    LK-->>B: Egress Started (egress_id)
    B->>DB: Store egress_id
    B-->>F: Recording Started
    
    Note over LK,S: LiveKit streams directly to final path
    LK->>S: Write videos/teamID/videoID.mp4
```

### 2. Stop Recording & Processing

```mermaid
sequenceDiagram
    participant U as User
    participant B as Backend
    participant LK as LiveKit
    participant DB as Database
    participant W as VideoWorker
    
    U->>B: POST /calls/:id/recording/stop
    B->>LK: StopEgress(egress_id)
    LK-->>B: Stopping...
    
    Note over LK: Finalize recording
    LK->>B: Webhook: EGRESS_ENDED
    
    rect rgb(240, 255, 240)
        Note over B,DB: Webhook Handler
        B->>DB: Lookup CallRecording (by egress_id)
        B->>DB: Lookup Video (by VideoID)
        B->>DB: Update Video (status=processing, size, duration)
    end
    
    B->>W: ProcessVideo(videoID, teamID)
    
    activate W
    W->>W: Generate Thumbnail
    W->>W: Transcode to Multiple Qualities
    W->>W: Generate Transcript
    W->>DB: Fetch Chat Messages
    W->>W: Generate AI Summary (with chat context)
    W->>DB: Update Video (status=ready)
    deactivate W
    
    B-->>U: Video Ready
```

---

## Video Processing Pipeline

All videos, regardless of source, go through the same processing pipeline:

```mermaid
graph LR
    A[Video File] --> B[Thumbnail Generation]
    B --> C[Transcoding]
    C --> D[Transcript Generation]
    D --> E{Has Call Context?}
    E -->|Yes| F[AI Summary + Chat]
    E -->|No| G[AI Summary]
    F --> H[Video Ready]
    G --> H
    
    style F fill:#e1f5e1
    style G fill:#fff4e1
```

### Processing Steps

1. **Thumbnail Generation**
   - Extracts frame at 10% of video duration
   - Generates JPEG thumbnail
   - Stores in `thumbnails/{videoID}.jpg`

2. **Transcoding**
   - Creates multiple quality versions (1080p, 720p, 480p)
   - Generates HLS/DASH manifests for adaptive streaming
   - Optimizes for web playback

3. **Transcript Generation**
   - Uses Whisper API for speech-to-text
   - Generates VTT caption files
   - Stores in `captions/{teamID}/{videoID}.vtt`

4. **AI Summary**
   - Analyzes transcript for key points
   - **For recordings**: Includes chat message context
   - Generates structured summary with timestamps
   - Stores in `Video.summary` field

---

## Architecture Benefits

| Aspect | Benefit |
|--------|---------|
| **Processing Speed** | Immediate processing after recording ends |
| **Storage Efficiency** | Direct write to final location, no duplicates |
| **I/O Operations** | Optimized single-write approach |
| **Code Simplicity** | Unified pipeline for all video sources |

---

## Webhook Integration

### Endpoint
```
POST /webhooks/livekit/egress
```

### Event Handling

```mermaid
graph TD
    A[Webhook Received] --> B{Event Type?}
    B -->|egress_ended| C{Status?}
    B -->|Other| Z[Ignore]
    
    C -->|COMPLETE| D[Lookup CallRecording]
    C -->|FAILED| E[Mark as Failed]
    C -->|ABORTED| E
    
    D --> F{Has VideoID?}
    F -->|Yes| G[Update Video Metadata]
    F -->|No| H[Log Warning - Legacy Flow]
    
    G --> I[Set status=processing]
    I --> J[Trigger VideoWorker]
    
    style G fill:#e1f5e1
    style H fill:#ffe1e1
```

### Webhook Payload Processing

1. **Validation**: Verify webhook signature and payload structure
2. **Lookup**: Find `CallRecording` by `egress_id`
3. **Metadata Update**: Extract file size, duration from payload
4. **State Transition**: Move video from `recording` → `processing`
5. **Worker Trigger**: Invoke `VideoWorker.ProcessVideo()`

---

## Data Models

### Video Record
```go
type Video struct {
    ID              string
    TeamID          string
    ProjectSlug     string
    Title           string
    State           VideoState  // recording, processing, ready, failed
    Source          VideoSource // recording, upload
    FileSizeBytes   *int64
    DurationSec     *float64
    Summary         *string
    UploadedByID    *string
    CreatedAt       time.Time
}
```

### Call Recording
```go
type CallRecording struct {
    ID          string
    CallID      string
    TeamID      string
    VideoID     *string  // Link to Video record
    EgressID    string   // LiveKit egress identifier
    Status      string
    StartedAt   time.Time
    EndedAt     *time.Time
}
```

---

## Storage Structure

```
Object Storage (GCS/S3)
├── videos/
│   └── {teamID}/
│       └── {videoID}.mp4              # Original video
├── thumbnails/
│   └── {videoID}.jpg                  # Video thumbnail
├── captions/
│   └── {teamID}/
│       └── {videoID}.vtt              # Transcript captions
└── transcoded/
    └── {teamID}/
        └── {videoID}/
            ├── 1080p.mp4
            ├── 720p.mp4
            ├── 480p.mp4
            ├── master.m3u8            # HLS manifest
            └── stream.mpd             # DASH manifest
```

---

## API Endpoints

### Recording Management
```
POST   /calls/:id/recording/start     # Start recording
POST   /calls/:id/recording/stop      # Stop recording
GET    /calls/:id/recordings          # List recordings
GET    /calls/recordings/status       # Check egress status
```

### Video Access
```
GET    /videos/:id                    # Get video details
GET    /videos/:id/stream             # Stream video
GET    /videos/:id/stream/:quality    # Stream specific quality
GET    /videos/:id/thumbnail          # Get thumbnail
GET    /videos/:id/transcript         # Get transcript
```

### Webhooks
```
POST   /webhooks/livekit/egress       # LiveKit webhook handler
```

---

## Configuration

### Environment Variables

```bash
# LiveKit Configuration
LIVEKIT_API_URL=https://your-livekit-server.com
LIVEKIT_API_KEY=your-api-key
LIVEKIT_API_SECRET=your-api-secret

# Recording type: "room_composite" or "web"
# - "room_composite": Records grid of participants (default)
# - "web": Records web page view (Google Meet style, requires LIVEKIT_BOT_URL)
LIVEKIT_RECORDING_TYPE=room_composite

# Bot URL for web egress recording (required if LIVEKIT_RECORDING_TYPE=web)
# This is the URL LiveKit will load to record the meeting
# Example: https://your-domain.com 
LIVEKIT_BOT_URL=

```

---

## Error Handling

### Recording Failures

| Scenario | Handler Behavior |
|----------|------------------|
| LiveKit egress fails | Mark recording as `failed`, notify user |
| Webhook timeout | Retry mechanism (3 attempts) |
| Storage write error | Log error, mark video as `failed` |
| Processing error | Retry once, then mark as `failed` |

### Recovery Mechanisms

1. **Webhook Retry**: LiveKit retries failed webhooks up to 3 times
2. **Processing Retry**: VideoWorker retries once on transient failures
3. **Automated Recovery**: Background service monitors and recovers stuck videos
4. **Manual Recovery**: Admin can manually trigger processing via API

---

## Video Recovery System

The Video Recovery Service is a background job that automatically detects and recovers videos stuck in processing or failed states.

### Recovery Flow

```mermaid
graph TD
    A[Recovery Service] -->|Every 2 minutes| B[Scan Database]
    
    B --> C{Check Video States}
    
    C -->|Query 1| D[Find Stuck Videos]
    C -->|Query 2| E[Find Failed Uploads]
    
    D -->|state=processing<br/>updated_at > 1min ago| F{Stuck Videos Found?}
    E -->|state=processing<br/>created_at > 10min ago<br/>no thumbnail| G{Failed Videos Found?}
    
    F -->|Yes| H[Verify File Exists]
    F -->|No| I[Continue Monitoring]
    
    H --> J[Retry Processing]
    J -->|Trigger| K[VideoWorker.ProcessVideo]
    
    G -->|Yes| L[Log Warning]
    G -->|No| I
    
    L --> M[Mark for Manual Review]
    
    K --> N[Resume Normal Pipeline]
    N --> O[Thumbnail → Transcode → Transcript → Summary]
    O --> P[Video Ready]
    
    style H fill:#fff4e1
    style J fill:#e1f5e1
    style L fill:#ffe1e1
    style P fill:#e1f5e1
```

### Detection Logic

#### 1. Stuck Video Detection
Videos are considered "stuck" if:
- **State**: `processing`
- **Last Updated**: More than 1 minute ago (configurable)
- **Action**: Automatically retry processing

```go
// Query for stuck videos
WHERE state = 'processing' 
  AND updated_at < NOW() - INTERVAL '1 minute'
```

#### 2. Failed Upload Detection
Videos are considered "failed uploads" if:
- **State**: `processing`
- **Created**: More than 10 minutes ago
- **Thumbnail**: Missing or invalid
- **Action**: Log warning for manual review

```go
// Query for failed uploads
WHERE state = 'processing' 
  AND created_at < NOW() - INTERVAL '10 minutes'
  AND (thumbnail_url IS NULL OR thumbnail_url = '')
```

### Recovery Process

```mermaid
sequenceDiagram
    participant RS as Recovery Service
    participant DB as Database
    participant VW as VideoWorker
    participant S as Storage
    
    loop Every 2 minutes
        RS->>DB: Query stuck videos
        DB-->>RS: Return stuck videos list
        
        alt Videos found
            RS->>RS: Log recovery attempt
            loop For each stuck video
                RS->>VW: ProcessVideo(videoID, teamID)
                activate VW
                VW->>S: Verify file exists
                alt File exists
                    VW->>VW: Resume processing
                    VW->>DB: Update state to ready
                else File missing
                    VW->>DB: Mark as failed
                end
                deactivate VW
            end
        else No stuck videos
            RS->>RS: Continue monitoring
        end
        
        RS->>DB: Query failed uploads
        DB-->>RS: Return failed uploads list
        
        alt Failed uploads found
            RS->>RS: Log warning
            Note over RS: Manual review required
        end
    end
```

### Configuration

The recovery service runs automatically on application startup:

```go
// main.go
ctx := context.Background()
workers.StartRecoveryService(ctx, db)
```

**Timing Configuration:**
- **Check Interval**: Every 2 minutes
- **Stuck Threshold**: 1 minute of inactivity
- **Failed Threshold**: 10 minutes since creation

### Recovery Scenarios

| Scenario | Detection | Action | Outcome |
|----------|-----------|--------|---------|
| Processing timeout | Updated > 1min ago | Retry processing | Video completes |
| Webhook missed | No state change after recording | Retry processing | Video completes |
| Network interruption | File uploaded but not processed | Retry processing | Video completes |
| Abandoned upload | No file, no thumbnail after 10min | Log warning | Manual cleanup |
| Corrupted file | File exists but processing fails | Mark as failed | User notified |

### Monitoring Recovery

**Log Events:**
```go
"Recovery: Found stuck videos", count=3
"Recovery: Retrying stuck video processing", video_id="abc-123"
"Recovery: Found potentially failed uploads", count=1
"Recovery: Skipping deletion of failed upload", video_id="def-456"
```

**Metrics to Track:**
- Number of videos recovered per day
- Average recovery time
- Failed upload rate
- Recovery success rate

### Best Practices

1. **Monitor Recovery Logs**: Check for recurring stuck videos
2. **Adjust Thresholds**: Tune timing based on typical processing duration
3. **Alert on High Failure Rate**: Set up alerts if recovery attempts exceed threshold
4. **Manual Intervention**: Review failed uploads periodically for cleanup

---

## Performance Metrics

### Typical Processing Times

| Step | Duration | Notes |
|------|----------|-------|
| Recording → Storage | Real-time | Streamed directly |
| Webhook Processing | < 1s | Metadata update only |
| Thumbnail Generation | 2-5s | Depends on video length |
| Transcoding | 0.5-2x video length | Parallel processing |
| Transcript Generation | 0.3x video length | Whisper API |
| AI Summary | 10-30s | Depends on transcript length |
| **Total** | ~1-3x video length | End-to-end |

### Example: 10-minute Recording
- Recording completes: T+0s
- Webhook received: T+1s
- Thumbnail ready: T+5s
- Transcript ready: T+3min
- Summary ready: T+3.5min
- All qualities ready: T+15min
- **Video fully available**: T+15min

---

## Monitoring & Logging

### Key Metrics to Track

1. **Recording Success Rate**: % of recordings that complete successfully
2. **Processing Time**: Average time from recording end to video ready
3. **Webhook Latency**: Time between egress end and webhook receipt
4. **Storage Usage**: Total bytes stored per team
5. **Error Rate**: Failed recordings/processing per day

### Log Events

```go
// Recording lifecycle
"event": "recording.started"
"event": "recording.stopped"
"event": "recording.completed"
"event": "recording.failed"

// Processing lifecycle
"event": "video.processing.started"
"event": "video.thumbnail.generated"
"event": "video.transcoded"
"event": "video.transcript.generated"
"event": "video.summary.generated"
"event": "video.ready"
```

---

## Future Enhancements

1. **Real-time Transcription**: Display live captions during recording
2. **Multi-language Support**: Automatic language detection and translation
3. **Advanced Analytics**: Watch patterns, engagement metrics
4. **Collaborative Editing**: Trim, splice, and annotate recordings
5. **Live Streaming**: Broadcast recordings to external platforms

---

## Support & Troubleshooting

### Common Issues

**Issue**: Recording doesn't appear in video list  
**Solution**: Check webhook logs, verify VideoID was created

**Issue**: Processing stuck in "processing" state  
**Solution**: Check VideoWorker logs, manually trigger processing

**Issue**: Summary doesn't include chat messages  
**Solution**: Verify chat messages exist and are linked to correct CallID

### Debug Queries

```sql
-- Check recording status
SELECT id, status, video_id, egress_id 
FROM call_recordings 
WHERE call_id = 'your-call-id';

-- Check video processing state
SELECT id, title, state, source, created_at 
FROM videos 
WHERE id = 'your-video-id';

-- Check chat messages for context
SELECT COUNT(*) 
FROM call_chat_messages 
WHERE call_id = 'your-call-id';
```

---

## Conclusion

The unified video recording architecture provides a robust, efficient system for handling both live recordings and manual uploads. By eliminating redundant operations and reusing processing logic, the system delivers faster processing times, lower costs, and a better user experience.

For implementation details, see:
- `internal/handlers/calls.go` - Recording handlers
- `internal/handlers/webhook.go` - Webhook processing
- `internal/workers/video_worker.go` - Processing pipeline
- `internal/services/livekit_service.go` - LiveKit integration
