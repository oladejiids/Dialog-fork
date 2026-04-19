# LiveKit Transcription Agent

A Python service that provides real-time transcription with speaker diarization for LiveKit meetings.

## Features

- Real-time speech-to-text transcription
- Speaker diarization (identifies who is speaking)
- Support for multiple STT providers (Faster Whisper, Deepgram, Speechmatics, AssemblyAI)
- Automatic room joining when meetings start
- Direct integration with Go backend via webhooks

## Setup

### Configuration

The agent is configured via environment variables in the main `docker-compose.yml`:

- `LIVEKIT_URL`: LiveKit server URL
- `LIVEKIT_API_KEY`: LiveKit API key
- `LIVEKIT_API_SECRET`: LiveKit API secret
- `STT_PROVIDER`: Speech-to-text provider (`faster_whisper`, `deepgram`, `speechmatics`, `assemblyai`)
- `FASTER_WHISPER_URL`: Base URL for self-hosted Faster Whisper gateway (if using `faster_whisper`)
- `FASTER_WHISPER_API_KEY`: Gateway bearer token (if using `faster_whisper`)
- `DEEPGRAM_API_KEY`: Deepgram API key (if using Deepgram)
- `BACKEND_WEBHOOK_URL`: Go backend webhook URL
- `BACKEND_WEBHOOK_SECRET`: Webhook authentication secret
- `LANGUAGE`: Transcription language (default: en)
- `ENABLE_DIARIZATION`: Enable speaker diarization (default: true)
- `LIVE_CAPTION_CONFIDENCE_THRESHOLD`: Minimum confidence for live captions (default: `0.35`)
- `LIVE_CAPTION_DUPLICATE_WINDOW_MS`: Per-speaker duplicate suppression window (default: `5000`)
- `LIVE_CAPTION_GLOBAL_DUPLICATE_WINDOW_MS`: Global duplicate suppression window for short lines (default: `3000`)
- `LIVE_CAPTION_SUSPICIOUS_SHORT_PHRASES`: Comma-separated short phrases aggressively suppressed when repeated (default includes `thank you`, `bye`, `ok`)

### Running

The agent runs as part of the main docker-compose stack:

```bash
docker-compose up -d transcription-agent
```

### Logs

View agent logs:

```bash
docker-compose logs -f transcription-agent
```

## Architecture

```
LiveKit Meeting → Python Agent → STT Provider (Faster Whisper / Deepgram / etc.) → Go Backend Webhook → PostgreSQL
```

1. Agent automatically joins LiveKit rooms when meetings start
2. Audio streams are sent to the STT provider
3. Transcripts with speaker identification are sent to the Go backend
4. Backend stores transcripts in PostgreSQL for later retrieval

## Development

### Local Testing

```bash
cd transcription-agent
python -m venv venv
source venv/bin/activate  # or venv\Scripts\activate on Windows
pip install -r requirements.txt
python -m src.main
```

### Testing with a Meeting

1. Start a meeting in the application
2. The agent will automatically join
3. Speak into your microphone
4. View transcripts via the API: `GET /api/v1/calls/{id}/transcript`

## STT Provider Costs

- **Faster Whisper (self-hosted)**: GPU VM cost only (no per-minute API billing)
- **Deepgram**: ~$0.0125/hour (recommended)
- **Speechmatics**: ~$0.03-0.06/hour
- **AssemblyAI**: ~$0.90/hour

## Troubleshooting

### Agent not joining rooms

- Check LiveKit credentials are correct
- Verify LiveKit server is running
- Check agent logs for errors

### No transcripts appearing

- Verify STT provider API key is valid
- Check webhook URL is accessible from agent
- Ensure backend webhook endpoint is working

### Poor speaker diarization

- Ensure participants have distinct voices
- Check audio quality
- Verify diarization is enabled in config
