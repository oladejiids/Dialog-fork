# Real-Time Transcription Research
## Google Meet, Zoom, and LiveKit Implementation Guide

## Executive Summary

This document provides comprehensive research on how Google Meet and Zoom implement real-time transcription, and how to achieve similar functionality using LiveKit for the Ascents Dialog application.

---

## 1. How Google Meet Implements Transcripts

### 1.1 Built-in Live Captions
- **Real-time Display**: Google Meet provides automated live captions that display spoken words as text in real-time during meetings
- **Accessibility Focus**: Primarily designed for accessibility and following conversations
- **Limitations**: 
  - Captions are NOT saved when meetings are recorded
  - Accuracy varies based on audio quality, accents, and technical terms
  - No post-meeting transcript download (without third-party tools)

### 1.2 Technical Implementation (Inferred)
- **Speech-to-Text Engine**: Uses Google's Cloud Speech-to-Text API
- **Real-time Processing**: Processes audio streams in near real-time (typically 1-3 second delay)
- **Speaker Identification**: Associates transcript segments with speaking participants
- **Display Method**: Overlays captions on video feed or displays in side panel

### 1.3 Third-Party Integrations
- **Otter.ai**: Chrome extension that joins meetings and provides real-time transcription with post-meeting summaries
- **Tactiq**: Chrome extension offering real-time transcriptions and AI-generated meeting insights
- **Transcript Buddy**: Provides downloadable transcripts as Word documents

---

## 2. How Zoom Implements Transcripts

### 2.1 Built-in Live Transcription
- **Availability**: Available to all users, including free accounts (since October 2021)
- **Activation**: Host enables "Live Transcript" → "Enable Auto-Transcription" during meeting
- **Display Options**:
  - Real-time subtitles overlaid on video
  - Side panel with full transcript
  - Participants can toggle visibility
- **Post-Meeting**: Transcripts can be saved and downloaded after meeting ends

### 2.2 Technical Implementation (Inferred)
- **Speech-to-Text**: Uses Zoom's proprietary transcription service (likely powered by third-party STT)
- **Real-time Processing**: Similar to Google Meet, processes audio with 1-3 second latency
- **Speaker Diarization**: Identifies and labels different speakers
- **Storage**: Transcripts stored on Zoom servers, accessible post-meeting

### 2.3 Manual Captioning Option
- **Higher Accuracy**: Supports manual captioning for critical meetings
- **Third-Party Services**: Can integrate professional captioning services
- **Use Cases**: Legal proceedings, accessibility requirements, high-stakes meetings

### 2.4 Third-Party Integrations
- **Otter.ai OtterPilot**: Automatically joins Zoom meetings, transcribes, and provides summaries
- **Tactiq**: Real-time transcriptions with AI-powered insights
- **Transcript Buddy**: Unlimited free transcriptions with Word export

---

## 3. LiveKit Transcription Implementation Approaches

### 3.1 Architecture Overview

LiveKit does NOT have built-in transcription like Google Meet or Zoom. However, there are several approaches to implement real-time transcription:

```
┌─────────────────────────────────────────────────────────────┐
│                    LiveKit Room                             │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐     │
│  │ Participant 1│  │ Participant 2│  │ Participant 3│     │
│  │ Audio Track  │  │ Audio Track  │  │ Audio Track  │     │
│  └──────┬───────┘  └──────┬───────┘  └──────┬───────┘     │
│         │                 │                 │              │
└─────────┼─────────────────┼─────────────────┼──────────────┘
          │                 │                 │
          └─────────────────┼─────────────────┘
                            │
          ┌─────────────────▼─────────────────┐
          │     Transcription Service          │
          │  (Webhook Handler / Egress / SDK)   │
          └─────────────────┬─────────────────┘
                            │
          ┌─────────────────▼─────────────────┐
          │   Speech-to-Text API                │
          │  (Deepgram / AssemblyAI / Google)   │
          └─────────────────┬─────────────────┘
                            │
          ┌─────────────────▼─────────────────┐
          │   Transcript Storage & Delivery    │
          │  (Database / WebSocket / Data Msg) │
          └─────────────────────────────────────┘
```

### 3.2 Approach 1: LiveKit Webhooks + External STT Service

**How It Works:**
1. LiveKit sends webhook events when audio tracks are published
2. Backend receives webhook, subscribes to audio track
3. Audio stream forwarded to Speech-to-Text service (Deepgram, AssemblyAI, Google Cloud STT)
4. Transcription results sent back to participants via LiveKit data channel or WebSocket

**Pros:**
- Real-time processing
- Works with any STT service
- Scalable architecture
- Can process all participants simultaneously

**Cons:**
- Requires webhook infrastructure
- Additional latency (webhook → STT → delivery)
- More complex implementation
- Cost of STT service

**Implementation Steps:**
1. Configure LiveKit webhook endpoint in LiveKit server config
2. Create webhook handler in Go backend
3. Subscribe to audio tracks when `track_published` event received
4. Stream audio to STT service (WebSocket or REST API)
5. Receive transcription segments
6. Broadcast to participants via LiveKit data channel

### 3.3 Approach 2: LiveKit Egress with Transcription

**How It Works:**
1. Start LiveKit egress (recording) with transcription enabled
2. LiveKit processes audio and generates transcript
3. Transcript available via egress API or webhook events
4. Real-time transcript segments delivered via webhooks

**Pros:**
- Integrated with LiveKit recording
- Automatic speaker identification
- Transcript saved with recording
- Less infrastructure needed

**Cons:**
- Requires egress/recording to be active
- May have higher latency
- Limited STT provider options
- Additional cost for egress service

**Implementation Steps:**
1. Start egress with transcription parameters
2. Listen for transcription webhook events
3. Store transcript segments in database
4. Deliver to participants via WebSocket or data channel

### 3.4 Approach 3: Client-Side Transcription (Browser-Based)

**How It Works:**
1. Each participant's browser captures their own audio
2. Browser-based Web Speech API or client-side STT processes audio
3. Transcript segments sent to backend via LiveKit data channel
4. Backend aggregates and broadcasts to all participants

**Pros:**
- No server-side processing cost
- Low latency (client-side processing)
- Privacy-friendly (audio stays in browser)

**Cons:**
- Requires browser permission for microphone
- Less accurate than cloud STT
- Battery/CPU intensive on client
- Inconsistent across browsers/devices

**Implementation Steps:**
1. Use Web Speech API or client-side STT library
2. Process local participant's audio track
3. Send transcript segments via LiveKit data channel
4. Backend aggregates and broadcasts

### 3.5 Approach 4: Hybrid Approach (Recommended)

**How It Works:**
1. Use LiveKit webhooks to detect audio tracks
2. Backend subscribes to audio tracks via LiveKit SDK
3. Stream audio to cloud STT service (Deepgram/AssemblyAI recommended)
4. Receive real-time transcript segments
5. Broadcast via LiveKit data channel to all participants
6. Store transcript in database for post-meeting access

**Why This Approach:**
- Best accuracy (cloud STT)
- Real-time delivery (data channel)
- Scalable (server-side processing)
- Cost-effective (pay per minute of audio)
- Works with existing LiveKit infrastructure

---

## 4. Recommended Implementation: LiveKit + Deepgram/AssemblyAI

### 4.1 Why Deepgram or AssemblyAI?

**Deepgram:**
- Real-time streaming API with WebSocket support
- Low latency (~300ms)
- Speaker diarization built-in
- Competitive pricing
- Excellent Go SDK support

**AssemblyAI:**
- Real-time streaming transcription
- Speaker labels
- Sentiment analysis
- Good documentation
- REST and WebSocket APIs

**Google Cloud Speech-to-Text:**
- High accuracy
- Multiple language support
- More expensive
- Better for batch processing than real-time

### 4.2 Architecture Design

```
┌─────────────────────────────────────────────────────────────┐
│                    Frontend (React)                          │
│  ┌─────────────────────────────────────────────────────┐   │
│  │  LiveKit Room Component                             │   │
│  │  - Audio track published                              │   │
│  │  - Receives transcript via data channel             │   │
│  │  - Displays transcript in UI                        │   │
│  └─────────────────────────────────────────────────────┘   │
└────────────────────────────┬────────────────────────────────┘
                              │
                              │ LiveKit Protocol
                              │
┌─────────────────────────────▼────────────────────────────────┐
│                    LiveKit Server                            │
│  - Manages room and participants                            │
│  - Publishes webhook events                                 │
│  - Routes audio tracks                                      │
└─────────────────────────────┬────────────────────────────────┘
                              │
                              │ Webhook: track_published
                              │
┌─────────────────────────────▼────────────────────────────────┐
│              Go Backend (Webhook Handler)                    │
│  ┌─────────────────────────────────────────────────────┐   │
│  │  1. Receive webhook event                            │   │
│  │  2. Subscribe to audio track via LiveKit SDK         │   │
│  │  3. Stream audio to Deepgram/AssemblyAI             │   │
│  │  4. Receive transcript segments                      │   │
│  │  5. Store in database                                │   │
│  │  6. Broadcast via LiveKit data channel               │   │
│  └─────────────────────────────────────────────────────┘   │
└─────────────────────────────┬────────────────────────────────┘
                              │
                              │ WebSocket/REST API
                              │
┌─────────────────────────────▼────────────────────────────────┐
│         Deepgram / AssemblyAI STT Service                    │
│  - Real-time speech-to-text                                  │
│  - Speaker diarization                                       │
│  - Returns transcript segments                               │
└──────────────────────────────────────────────────────────────┘
```

### 4.3 Implementation Components

#### 4.3.1 Backend Components

**1. Webhook Handler (`internal/handlers/livekit_webhook.go`)**
```go
// Handles LiveKit webhook events
// - track_published: Subscribe to audio tracks
// - track_unpublished: Unsubscribe from audio tracks
// - participant_left: Clean up transcription sessions
```

**2. Transcription Service (`internal/services/transcription.go`)**
```go
// Manages transcription sessions
// - Connects to Deepgram/AssemblyAI
// - Streams audio from LiveKit tracks
// - Receives and processes transcript segments
// - Stores transcripts in database
```

**3. Transcript Broadcast Service (`internal/services/transcript_broadcast.go`)**
```go
// Broadcasts transcript segments to participants
// - Uses LiveKit data channel
// - Formats transcript messages
// - Handles participant-specific delivery
```

**4. Database Models (`internal/models/transcript.go`)**
```go
// Transcript storage
// - Call ID
// - Participant ID
// - Timestamp
// - Text segment
// - Speaker label
// - Confidence score
```

#### 4.3.2 Frontend Components

**1. Transcript Hook (`frontend/src/hooks/use-transcript.ts`)**
```typescript
// Manages transcript state
// - Listens to LiveKit data channel
// - Updates transcript UI
// - Handles speaker identification
```

**2. Transcript Component (`frontend/src/components/partials/transcript-panel.tsx`)**
```typescript
// UI component for displaying transcript
// - Real-time transcript display
// - Speaker labels
// - Timestamps
// - Scroll to latest
// - Search/filter functionality
```

**3. Transcript Integration (`frontend/src/components/pages/live-call.tsx`)**
```typescript
// Integrates transcript into live call UI
// - Toggle transcript panel
// - Display transcript overlay
// - Sync with video/audio
```

### 4.4 Data Flow

**1. Participant Joins & Publishes Audio:**
```
Participant → LiveKit Room → Audio Track Published
                              ↓
                         Webhook Event
                              ↓
                    Backend Webhook Handler
                              ↓
              Subscribe to Audio Track (LiveKit SDK)
                              ↓
                    Transcription Service
                              ↓
              Stream Audio to Deepgram/AssemblyAI
```

**2. Transcript Generation & Delivery:**
```
Deepgram/AssemblyAI → Transcript Segments
                              ↓
                    Transcription Service
                              ↓
              Store in Database + Format Message
                              ↓
              Broadcast via LiveKit Data Channel
                              ↓
                    All Participants Receive
                              ↓
              Frontend Updates Transcript UI
```

### 4.5 Message Format

**Transcript Segment Message (via LiveKit Data Channel):**
```json
{
  "type": "transcript",
  "callId": "uuid",
  "participantId": "uuid",
  "participantName": "John Doe",
  "text": "Hello, how are you?",
  "timestamp": 1234567890,
  "startTime": 1234567885,
  "endTime": 1234567890,
  "confidence": 0.95,
  "isFinal": true
}
```

---

## 5. Technical Considerations

### 5.1 Latency Optimization
- **Target**: < 2 seconds from speech to transcript display
- **Strategies**:
  - Use WebSocket for STT (not REST)
  - Stream audio in small chunks (100-300ms)
  - Process transcript segments immediately
  - Use LiveKit data channel (low latency)
  - Client-side buffering for smooth display

### 5.2 Accuracy Improvements
- **Audio Quality**:
  - Ensure good microphone quality
  - Noise reduction on client side
  - Echo cancellation
- **STT Configuration**:
  - Language model selection
  - Custom vocabulary (technical terms)
  - Punctuation and capitalization
  - Speaker diarization

### 5.3 Scalability
- **Concurrent Sessions**:
  - One transcription session per participant
  - Connection pooling for STT service
  - Async processing for transcript storage
- **Cost Management**:
  - Only transcribe when enabled
  - Pause transcription when muted
  - Rate limiting for STT API calls

### 5.4 Error Handling
- **STT Service Failures**:
  - Retry logic with exponential backoff
  - Fallback to alternative STT provider
  - Graceful degradation (show error, continue call)
- **Network Issues**:
  - Buffer transcript segments
  - Queue for delivery when connection restored
  - Show connection status to users

### 5.5 Privacy & Security
- **Data Handling**:
  - Encrypt audio in transit
  - Store transcripts securely
  - GDPR compliance (user consent, deletion)
  - Access control (who can see transcripts)
- **Audio Processing**:
  - Process only when transcription enabled
  - Delete audio after transcription
  - Secure STT API keys

---

## 6. Cost Analysis

### 6.1 STT Service Costs (Approximate)

**Deepgram:**
- Pay-as-you-go: ~$0.0043 per minute
- Real-time streaming included
- Speaker diarization: included

**AssemblyAI:**
- Pay-as-you-go: ~$0.00025 per second (~$0.015 per minute)
- Real-time streaming: included
- Speaker labels: included

**Google Cloud Speech-to-Text:**
- Standard: ~$0.006 per 15 seconds (~$0.024 per minute)
- Enhanced: ~$0.009 per 15 seconds (~$0.036 per minute)
- Streaming: additional cost

### 6.2 Infrastructure Costs
- **LiveKit**: Existing (no additional cost for transcription)
- **Backend Processing**: Minimal (webhook handlers, data channel)
- **Database Storage**: Transcripts are text (minimal storage cost)
- **Bandwidth**: Data channel messages (negligible)

### 6.3 Cost Optimization
- Only transcribe when feature enabled
- Pause when participant muted
- Compress transcript messages
- Archive old transcripts to cold storage

---

## 7. Implementation Roadmap

### Phase 1: Backend Infrastructure (Week 1-2)
1. Set up LiveKit webhook endpoint
2. Create transcription service with Deepgram/AssemblyAI integration
3. Implement transcript storage (database models)
4. Create transcript broadcast service
5. Add API endpoints for transcript retrieval

### Phase 2: Frontend Integration (Week 2-3)
1. Create transcript hook (`use-transcript.ts`)
2. Build transcript panel component
3. Integrate into live call page
4. Add transcript toggle/controls
5. Implement real-time display with auto-scroll

### Phase 3: Polish & Optimization (Week 3-4)
1. Add speaker identification/coloring
2. Implement search/filter functionality
3. Add transcript export (download as text/JSON)
4. Performance optimization
5. Error handling and edge cases
6. Testing with multiple participants

### Phase 4: Advanced Features (Future)
1. Transcript search within call
2. Highlight keywords
3. Sentiment analysis
4. Action item extraction
5. Multi-language support
6. Transcript translation

---

## 8. Comparison: Google Meet vs Zoom vs Our Implementation

| Feature | Google Meet | Zoom | Our Implementation (LiveKit) |
|---------|------------|------|------------------------------|
| Real-time Display | ✅ | ✅ | ✅ |
| Speaker Identification | ✅ | ✅ | ✅ |
| Post-meeting Access | ❌ (not saved) | ✅ | ✅ |
| Accuracy | Good | Good | Excellent (cloud STT) |
| Customization | Limited | Limited | Full control |
| Cost | Included | Included | Pay-per-use |
| Integration | Native | Native | Custom (flexible) |
| Export Options | ❌ | ✅ | ✅ (customizable) |
| Multi-language | ✅ | ✅ | ✅ (via STT service) |

---

## 9. Recommended Next Steps

1. **Choose STT Provider**: Deepgram (recommended) or AssemblyAI
2. **Set up Development Environment**:
   - Get API keys for chosen STT service
   - Configure LiveKit webhook endpoint
   - Set up local testing environment
3. **Implement MVP**:
   - Basic webhook handler
   - Simple transcription service
   - Basic transcript display in UI
4. **Test & Iterate**:
   - Test with multiple participants
   - Measure latency
   - Optimize accuracy
   - Gather user feedback

---

## 10. References & Resources

### LiveKit Documentation
- LiveKit Webhooks: https://docs.livekit.io/guides/webhooks
- LiveKit SDK Go: https://github.com/livekit/server-sdk-go
- LiveKit Data Channel: https://docs.livekit.io/client-sdk-js/features/data-channel

### STT Service Documentation
- Deepgram: https://developers.deepgram.com/
- AssemblyAI: https://www.assemblyai.com/docs
- Google Cloud STT: https://cloud.google.com/speech-to-text/docs

### Related Tools
- Otter.ai: https://otter.ai
- Tactiq: https://tactiq.io
- Transcript Buddy: https://www.icommunetech.com/transcript-buddy

---

**Document Version**: 1.0  
**Last Updated**: 2025-01-XX  
**Author**: Research & Development Team

