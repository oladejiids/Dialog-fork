# Ascents Dialog — Full Tech Stack Documentation

> Generated from the `main` branch on 2026-03-11.

---

## Table of Contents

1. [Architecture Overview](#1-architecture-overview)
2. [Backend (Go)](#2-backend-go)
3. [Frontend (React)](#3-frontend-react)
4. [Transcription Agent (Python)](#4-transcription-agent-python)
5. [Agent Service (TypeScript)](#5-agent-service-typescript)
6. [MCP Server (TypeScript)](#6-mcp-server-typescript)
7. [Infrastructure & Deployment](#7-infrastructure--deployment)
8. [LiveKit (Real-Time Communication)](#8-livekit-real-time-communication)
9. [External Services & Integrations](#9-external-services--integrations)
10. [Environment Variables Reference](#10-environment-variables-reference)
11. [Developer Tooling](#11-developer-tooling)

---

## 1. Architecture Overview

Ascents Dialog is a multi-service collaboration platform for video conferencing, async video, task management, time tracking, and team communication.

```
┌─────────────────────────────────────────────────────────────────┐
│                        GCP VM Instance                          │
│                      (/opt/dialog via deploy.sh)                │
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│   [Caddy L4] ── SNI routing ──┬── dialog.ascents.ai → Nginx    │
│                                ├── livekit.ascents.ai → LiveKit │
│                                └── turn.ascents.ai → TURN       │
│                                                                 │
│   [Nginx :8081] ── reverse proxy ──┬── /api/v1/* → Backend      │
│                                     └── /* → Frontend (SPA)     │
│                                                                 │
│   [Backend :8080]  Go/Gin REST API                              │
│        ├── PostgreSQL :5432  (GORM ORM)                         │
│        ├── Redis :6379  (locks, caching)                        │
│        ├── S3/GCS/Local  (object storage)                       │
│        └── LiveKit SDK  (room mgmt, tokens)                     │
│                                                                 │
│   [Frontend :80]  React SPA (Vite build → nginx:alpine)         │
│                                                                 │
│   [LiveKit Server :7880]  WebRTC SFU                            │
│   [Egress]  Recording & media export                            │
│   [Transcription Agent]  Python, real-time STT                  │
│   [Agent Service :3001]  LLM-powered transcript analysis        │
│                                                                 │
└─────────────────────────────────────────────────────────────────┘
```

**Service count:** 9 Docker containers (caddy, redis, livekit, egress, postgres, nginx, backend, frontend, transcription-agent) + optional agent-service.

---

## 2. Backend (Go)

### 2.1 Language & Runtime

| Item | Value |
|------|-------|
| Language | Go 1.24.6 |
| Web Framework | Gin v1.10.1 |
| ORM | GORM v1.30.0 |
| Database | PostgreSQL 15 |
| Default Port | 8080 |

### 2.2 Direct Dependencies

| Package | Version | Purpose |
|---------|---------|---------|
| `gin-gonic/gin` | 1.10.1 | HTTP framework & router |
| `gin-contrib/cors` | 1.7.6 | CORS middleware |
| `gorm.io/gorm` | 1.30.0 | ORM |
| `gorm.io/driver/postgres` | 1.5.9 | PostgreSQL driver |
| `gorm.io/datatypes` | 1.2.7 | JSON, array column types |
| `google/uuid` | 1.6.0 | UUID generation |
| `joho/godotenv` | 1.5.1 | .env file loading |
| `swaggo/swag` | 1.16.6 | Swagger doc generation |
| `swaggo/gin-swagger` | 1.6.1 | Swagger UI endpoint |
| `livekit/server-sdk-go/v2` | 2.12.8 | LiveKit room/token management |
| `livekit/protocol` | 1.43.2 | LiveKit protocol definitions |
| `sashabaranov/go-openai` | 1.41.2 | OpenAI API (Whisper, GPT) |
| `cloud.google.com/go/speech` | 1.28.1 | Google Cloud Speech-to-Text |
| `cloud.google.com/go/storage` | 1.57.0 | Google Cloud Storage |
| `cloud.google.com/go/video` | 1.27.1 | Google Cloud Video Transcoder |
| `minio/minio-go/v7` | 7.0.74 | S3-compatible storage |
| `redis/go-redis/v9` | 9.17.2 | Redis client |
| `7fffffff/ffthumb` | — | FFmpeg thumbnail extraction |
| `nfnt/resize` | — | Image resizing |
| `golang.org/x/sync` | 0.17.0 | Concurrency utilities |

Notable indirect deps: OpenTelemetry (tracing/metrics), Protobuf, Pion WebRTC stack, Prometheus client.

### 2.3 Middleware Stack

Applied in order on protected routes:

1. **Recovery** — panic recovery
2. **CORS** — configurable origins, credentials enabled, 12h max-age
3. **HTTP Logger** — method, path, status, duration, IP
4. **OrAuthMiddleware** — API key (Bearer `asc_live_*`) OR Hanko cookie
5. **TeamScopeMiddleware** — validates team membership, sets `team.id`
6. **ActivityTrackingMiddleware** — logs authenticated user activity

Guest routes use `OptionalMiddleware` + rate limiting (60 req/min).

### 2.4 Authentication

| Method | Mechanism | Details |
|--------|-----------|---------|
| Primary | **Hanko Passwordless** | Cookie-based (`hanko`), validated against `HANKO_API_URL/sessions/validate` |
| Secondary | **API Keys** | `Bearer asc_live_{32 chars}`, SHA-256 hashed in DB, team-locked |
| Authorization | **Team Scope** | Every protected request scoped to user's active team |
| Super Admin | **Config** | `SUPER_ADMIN_USER_ID` bypasses membership checks |

### 2.5 Data Models (21 core)

**User & Teams:** User, Team, TeamMember, TeamInvite, UserCurrentTeam, APIKey, APICallLog

**Videos:** Video (states: recording → processing → transcoding → ready/failed), VideoView, VideoWatchSegment

**Projects:** Project (slug PK), ProjectMember

**Tasks:** Task (team/project/number composite key), TaskAssignee, TaskSequence, TaskStatePreset, TaskDependency, TaskActivity

**Communication:** Comment, CaptionTrack, ShareLink, BroadcastMessage, BroadcastReply, Notification

**Calls/LiveKit:** Call (meetingCode, room management), CallParticipant, CallRecording, UserCallRSVP, CallActivity, CallParticipationSummary

**Time Tracking:** Session (active/paused/ended), SessionTask, SessionUpdate, SessionReflection, DayStats

**Transcription:** Transcript, TranscriptSegment, TranscriptSpeaker, TranscriptionAgentLock

**Geo:** UserLocation, LocationPoint

All models use UUID string primary keys with `BeforeCreate` hooks.

### 2.6 API Routes

27 handler files covering:

| Domain | Key Endpoints |
|--------|---------------|
| Auth/Profile | `GET /auth/me`, `POST /auth/complete-signup`, `POST /auth/logout` |
| Projects | Full CRUD, members, thumbnails, join/leave, transfer |
| Tasks | CRUD by project+number, bulk ops, states, activity, comments |
| Teams | CRUD, invites, switch, join by code, activity |
| Videos | CRUD, multipart upload, streaming (HLS/DASH), thumbnails, comments, captions, share links, watch tracking |
| Calls | CRUD, scheduled/active, RSVP, join/end, recording start/stop, participants, chat, transcripts, reactions |
| Time Tracking | Start/pause/resume/end sessions, reflections, day stats |
| Home | Presence, pulse, reflections, meetings, activities |
| Broadcasts | CRUD, replies, close |
| Activity | Heatmaps, day stats, team tracking |
| Notifications | List, unread count, mark read |
| Share Links | Public video/call access (no auth) |
| Webhooks | LiveKit egress, transcription, distributed locks |
| Swagger | `GET /swagger/*` (auto-generated OpenAPI docs) |

### 2.7 Background Jobs & Workers

**Jobs (ticker-based goroutines):**

| Job | Interval | Purpose |
|-----|----------|---------|
| SessionMonitorJob | 1 min | Sends reminders at 2h, caps sessions at 2h15m |
| ScheduledCallActivator | — | Promotes scheduled calls to active at start time |
| MeetingMonitorJob | — | Monitors LiveKit rooms, handles organizer transfers |
| cleanupExpiredInvites | 1 hour | Removes expired team invitations |

**Workers (async processing):**

| Worker | Purpose |
|--------|---------|
| video_worker | Video processing orchestration |
| transcode_worker | Transcoding dispatch (FFmpeg or GCP) |
| transcode_worker_ffmpeg | Local FFmpeg transcoding (1080p/720p/480p) |
| transcode_worker_gcp | Google Cloud Transcoder |
| caption_worker | Caption generation dispatch |
| openai_caption_worker | OpenAI Whisper captions |
| google_caption_worker | Google Speech-to-Text captions |
| summary_worker | AI-powered video summaries |
| duration_worker | Extract video duration via ffprobe |
| video_recovery | Recover stuck videos (startup + every 30 min) |

### 2.8 Services Layer

| Service | Purpose |
|---------|---------|
| LiveKitService | Token generation (24h validity), room management |
| OrganizerTransferService | Automatic organizer reassignment |
| ActivityService | User activity logging and presence |
| RedisLockService | Distributed locking for transcription |
| TranscriptService | Transcript CRUD, speaker mapping |

### 2.9 Database Configuration

- **Connection pool:** 25 max open, 5 max idle, 5m max lifetime, 1m idle timeout
- **Auto-migration:** All 21 models on startup
- **Slow query threshold:** 200ms
- **Logging:** slog integration (structured)

### 2.10 API Documentation

- **Tool:** Swaggo (auto-generated from Go comments)
- **Endpoint:** `/api/v1/swagger/`
- **API Version:** 0.38
- **Base Path:** `/api/v1`

### 2.11 Testing

17 test files using Go's standard `testing` package (no external framework). Coverage includes router endpoints, permissions, configuration validation, workers, caching, and share links.

### 2.12 Startup Sequence

1. Load `.env.local` (if `LOCAL_TESTING=true`) or `.env`
2. Configure structured logging (slog — pretty/json/compact)
3. Validate required config (`config.ValidateConfig()`)
4. Connect to PostgreSQL + auto-migrate
5. Start background jobs (invites cleanup, video recovery, call activator, session monitor, meeting monitor)
6. Initialize services (LiveKit, OrganizerTransfer)
7. Create Gin router
8. Listen on PORT (default 8080)
9. Graceful shutdown on SIGINT/SIGTERM

---

## 3. Frontend (React)

### 3.1 Core Stack

| Item | Value |
|------|-------|
| Framework | React 19.1.1 |
| Build Tool | Vite 7.1.2 |
| Language | TypeScript 5.8.3 |
| Styling | TailwindCSS 4.1.12 |
| Component Library | shadcn/ui (Radix UI primitives) |
| Routing | React Router 7.8.2 |
| Package Manager | pnpm |
| Linting | ESLint 9 + typescript-eslint |

### 3.2 Production Dependencies

| Category | Packages |
|----------|----------|
| **UI Primitives** | 14 `@radix-ui/*` packages (dialog, dropdown, tabs, tooltip, avatar, checkbox, select, switch, etc.) |
| **Icons** | lucide-react 0.542.0 |
| **Animations** | framer-motion 12.23.25, tw-animate-css |
| **Theming** | next-themes 0.4.6 (light/dark mode) |
| **Command Palette** | cmdk 1.1.1 |
| **Toasts** | sonner 2.0.7 |
| **Video Players** | @vidstack/react 1.12.13, plyr-react 5.3.0, hls.js 1.5.7, dashjs 4.7.3 |
| **WebRTC** | livekit-client 2.16.0 |
| **Maps** | mapbox-gl 3.18.1, react-map-gl 8.1.0, leaflet 1.9.4, react-leaflet 5.0.0 |
| **Drag & Drop** | @dnd-kit/core 6.3.1, @dnd-kit/sortable 10.0.0 |
| **Flow Diagrams** | @xyflow/react 12.10.0 |
| **Auth** | @teamhanko/hanko-elements 2.1.1 |
| **HTTP** | axios 1.11.0 |
| **Dates** | date-fns 4.1.0, react-day-picker 9.13.0 |
| **Markdown** | react-markdown 10.1.0, remark-gfm 4.0.1 |
| **QR Codes** | qrcode 1.5.4 |
| **Media Recording** | react-media-recorder 1.7.2 |
| **Utilities** | clsx, class-variance-authority, tailwind-merge, ua-parser-js, react-countdown |

### 3.3 Build Configuration (vite.config.ts)

- **Path alias:** `@` → `./src`
- **Code splitting** (manual chunks):
  - `react-vendor`: react, react-dom, react-router-dom
  - `hanko-vendor`: @teamhanko/hanko-elements
  - `radix-vendor`: all Radix UI components
  - `utils-vendor`: axios, qrcode, sonner, clsx, tailwind-merge
  - `mapbox-vendor`: mapbox-gl
- **Dev proxy:** `/api` → `http://localhost:8080`
- **Allowed hosts:** `dialog.ascents.ai`, ngrok tunnel

### 3.4 State Management

React Context API (no Redux/Zustand). Three providers nested in order:

| Context | Purpose |
|---------|---------|
| **AuthContext** | User auth state, profile (localStorage-persisted), Hanko SDK integration, session events, 401 handling |
| **CallContext** | LiveKit room state, media controls, participant management, data channel messages, session conflict detection |
| **DialogContext** | Global alert/confirm/prompt dialogs with promise-based API |

### 3.5 Routing (React Router v7)

**Unauthenticated routes:** `/`, `/login`, `/signup`, `/auth/callback`, `/share/:id`, `/shared/video/:shareId`, `/shared/call/:shareId`, `/invite/:invitecode`, `/live-call/:meetingCode`

**Authenticated routes (with sidebar + header):**

| Route | Page |
|-------|------|
| `/` | Home dashboard |
| `/videos`, `/my`, `/all` | Video galleries |
| `/projects`, `/projects/:slug` | Project management |
| `/calendar` | Meeting scheduler |
| `/tasks`, `/tasks/:projectSlug/:taskNumber` | Task board |
| `/users`, `/users/:userId` | Team directory |
| `/activity`, `/activity/feed` | Activity & analytics |
| `/calls`, `/calls/active`, `/calls/:meetingCode` | Call management |
| `/settings` | User preferences |

All page components use `React.lazy()` with Suspense for code splitting.

### 3.6 API Layer

- **`lib/api.ts`**: Core `apiRequest<T>()` typed fetch wrapper — auto credentials, JSON parsing, error extraction
- **`lib/home-api.ts`**: Home dashboard endpoints
- **`lib/tasks-api.ts`**: Task CRUD
- **`lib/api/time-tracking.ts`**: Session management
- **`lib/fetch-interceptor.ts`**: Global 401 → LOGOUT_EVENT dispatch

### 3.7 Custom Hooks (16)

| Hook | Purpose |
|------|---------|
| use-mobile | Responsive breakpoint detection |
| use-screen-recorder | Local screen recording |
| use-multipart-upload | Chunked video uploads |
| use-video-watch-tracker | Watch time analytics |
| use-video-detail | Video metadata & interactions |
| use-share-links | Share link generation |
| use-browser-notifications | Browser Notification API |
| use-require-auth | Auth-gated access |
| use-livekit | LiveKit room join wrapper |
| use-call-controls | Media control handlers |
| use-device-manager | Camera/mic enumeration |
| use-device-detection | OS/browser detection |
| use-custom-room | Custom room logic |
| useGuestOnboarding | Guest user flow |
| use-streaming-video-source | Stream source management |
| use-video-meta-tags | SEO metadata |

### 3.8 LiveKit Components

| Component | Purpose |
|-----------|---------|
| custom-video-conference | Main video grid with screen share |
| custom-control-bar | Recording, mute, video, settings |
| chat-overlay | In-call messaging |
| bot-chat-overlay | Recording bot UI |
| device-selector-menu | Camera/mic picker |
| reaction-bar | Emoji reactions |

### 3.9 Styling

- **TailwindCSS v4** with `@tailwindcss/vite` plugin
- **Color system:** oklch() with CSS custom properties
- **Themes:** Light + dark mode via `next-themes`
- **shadcn/ui:** 33 reusable components
- **Custom animations:** countdown-pulse, video comment markers
- **Mobile support:** safe area insets

### 3.10 Audio Assets

6 sound effect files in `/public/assets/sounds/` (join, leave, alert, message, pop, share) managed via `lib/sounds.ts` with Audio API wrapper.

---

## 4. Transcription Agent (Python)

### 4.1 Stack

| Item | Value |
|------|-------|
| Language | Python 3.11 |
| Framework | LiveKit Agents SDK 0.8.0+ |
| HTTP | FastAPI + Uvicorn, aiohttp |
| Config | Pydantic Settings 2.0+ |
| Default STT | Deepgram (nova-2-general) |

### 4.2 Dependencies

| Package | Version | Purpose |
|---------|---------|---------|
| livekit | ≥0.15.0 | LiveKit client SDK |
| livekit-agents | ≥0.8.0 | Agent framework |
| livekit-plugins-deepgram | ≥0.6.0 | Deepgram STT integration |
| livekit-plugins-speechmatics | — | Speechmatics alternative |
| livekit-plugins-assemblyai | — | AssemblyAI alternative |
| aiohttp | ≥3.9.0 | Async HTTP client |
| fastapi | ≥0.108.0 | HTTP API (health, etc.) |
| uvicorn | ≥0.25.0 | ASGI server |
| pydantic | ≥2.5.0 | Data validation |
| pydantic-settings | ≥2.0.0 | Environment config |
| redis | ≥5.0.0 | State management |

### 4.3 Source Files

| File | Purpose |
|------|---------|
| `main.py` | Entrypoint, WorkerOptions setup |
| `config.py` | Pydantic settings (env vars) |
| `agent.py` | Agent entry function |
| `webhook_client.py` | Backend webhook communication |
| `speaker_mapper.py` | Speaker diarization |
| `faster_whisper_stt.py` | Local Whisper STT fallback |

### 4.4 STT Provider Comparison

| Provider | Cost/hour | Notes |
|----------|-----------|-------|
| Deepgram | ~$0.0125 | Recommended, nova-2-general |
| Speechmatics | ~$0.03-0.06 | Alternative |
| AssemblyAI | ~$0.90 | Expensive alternative |

### 4.5 Docker

- **Base:** python:3.11-slim-bookworm
- **System deps:** gcc, g++, libc6-dev, libstdc++6, curl, wget
- **Resource limits:** 1 CPU, 512MB memory
- **Bridge network** (allows horizontal scaling)
- **Entrypoint:** `python -m src.main start`

---

## 5. Agent Service (TypeScript)

### 5.1 Stack

| Item | Value |
|------|-------|
| Runtime | Node.js |
| Framework | Express |
| AI SDK | Vercel AI SDK (`ai` + `@ai-sdk/anthropic` + `@ai-sdk/openai`) |
| Validation | Zod |
| Default Port | 3001 |

### 5.2 API Endpoints

| Endpoint | Purpose |
|----------|---------|
| `GET /health` | Health check |
| `POST /analyze` | Analyze transcript → return proposals |
| `POST /analyze-broadcasts` | Analyze broadcasts → proposals + replies |
| `POST /execute` | Execute approved proposal action |
| `POST /chat` | Chat about proposal, optional update |

### 5.3 LLM Providers

| Provider | Model |
|----------|-------|
| Anthropic | claude-sonnet-4-20250514 |
| OpenAI | gpt-4o |

Swap via `LLM_PROVIDER` env var. Tools defined with Zod schemas for type-safe tool calling. Defense-in-depth Zod validation on proposal execution.

### 5.4 Architecture

- `analyzer.js` — Transcript analysis with LLM tool calling
- `executor.js` — Proposal execution with Zod validation
- `broadcast-analyzer.js` — Broadcast/message analysis
- `chat.js` — Chat-based proposal refinement
- `tools.js` — Zod schema definitions
- `model.js` — LLM provider selection
- `prompts.js` — System prompts

**Conditional startup:** Only runs if `AGENT_SERVICE_URL` is set in the backend.

---

## 6. MCP Server (TypeScript)

| Item | Value |
|------|-------|
| SDK | `@modelcontextprotocol/sdk` (MCP v1) |
| Transport | stdio |
| Purpose | IDE/REPL integration for Dialog data |

Modules: `index.js` (stdio transport), `api-client.js` (backend API communication). Configured via `API_BASE_URL` and `API_KEY`.

---

## 7. Infrastructure & Deployment

### 7.1 Docker Compose Services

| Service | Image | Network | Purpose |
|---------|-------|---------|---------|
| caddy | livekit/caddyl4 | host | L4 load balancer, TLS, SNI routing |
| redis | redis:7-alpine | host | Sessions, locks, LiveKit state |
| livekit | livekit/livekit-server:latest | host | WebRTC SFU |
| egress | livekit/egress:latest | host | Recording & media export |
| postgres | postgres:15 | bridge | Primary database |
| nginx | nginx:alpine | bridge | Reverse proxy, caching |
| backend | Custom (Go) | bridge | REST API |
| frontend | Custom (React → nginx) | bridge | SPA serving |
| transcription-agent | Custom (Python) | bridge | Real-time STT |

### 7.2 Dockerfiles

**Backend:** `golang:1.24-alpine` (build) → `debian:bookworm-slim` (runtime, includes ffmpeg + curl)

**Frontend:** `node:20-alpine` (build, `npm ci` + `npm run build`) → `nginx:alpine` (runtime, SPA routing)

**Transcription Agent:** `python:3.11-slim-bookworm` (gcc, LiveKit wheels)

### 7.3 Nginx Configuration

| Route | Behavior |
|-------|----------|
| `/api/v1/videos/*/stream` | Streaming proxy, byte-range, 7d cache, 600s timeout |
| `/api/v1/videos/*/thumbnail` | 7d cache, 10s timeout |
| `/api/v1/videos/*/transcript` | 1h cache |
| `/api/v1/*` | No cache, 1GB max body, 300s timeout |
| `/*` | Frontend SPA, WebSocket upgrade support |

Two proxy caches: `stream_cache` (100MB, 7d) + `api_cache` (10MB, 1h). Gzip level 6 enabled.

### 7.4 Caddy L4 (TLS & SNI Routing)

| SNI | Target |
|-----|--------|
| `dialog.ascents.ai:443` | nginx :8081 |
| `livekit.ascents.ai:443` | LiveKit :7880 |
| `turn.ascents.ai:443` | TURN :5349 |

Auto-provisioned TLS certificates.

### 7.5 Deployment

**Target:** Google Cloud Platform VMs

**Script:** `deploy.sh` (520+ lines)
- Auto-detects Mac vs Linux
- Creates tarball (excludes node_modules, .git, builds)
- Transfers via `gcloud scp` (IAP tunnel support)
- Extracts to `/opt/dialog`
- Runs `docker compose up --build -d`
- Sets up hourly `/tmp` cleanup cron
- Optional `--with-env` flag for .env.prod deployment

**Default config:** VM `ascents-dialog` in `us-central1-a`.

**PowerShell variant:** `deploy.ps1` for Windows deployment.

### 7.6 Local Development

**`start_local.sh`:**
- Starts PostgreSQL on port 5434 (docker-compose.local-db.yml)
- Launches backend with Air (hot-reload) in new terminal
- Launches frontend with Vite dev server in new terminal
- Multi-terminal emulator support (gnome, konsole, xfce4, kitty, alacritty)

**`docker-compose.local-db.yml`:** Postgres 15 + transcription-agent only (for LiveKit Cloud testing).

### 7.7 Monitoring

- **pprof:** Built-in at `/debug/pprof/` (heap, goroutine, CPU profile, allocs)
- **Health checks:** All Docker services have health checks configured
- **Logging:** Structured slog (pretty/json/compact formats)
- **No CI/CD pipelines** currently configured (no `.github/workflows/`)

---

## 8. LiveKit (Real-Time Communication)

### 8.1 Server Configuration

| Setting | Value |
|---------|-------|
| Main port | 7880 |
| TCP RTC port | 7881 |
| UDP range | 50000-60000 |
| TURN TLS | turn.ascents.ai:5349 |
| TURN UDP | :3478 |
| Redis backend | localhost:6379 |
| Webhook URL | `https://dialog.ascents.ai/api/v1/webhooks/livekit/egress` |

### 8.2 Egress (Recording)

- Redis backend for state
- WebSocket URL: `wss://livekit.ascents.ai`
- Requires `CAP_SYS_ADMIN` capability
- Recording types: room_composite, web

### 8.3 Features Used

- Room creation and management
- Access token generation (24h validity)
- Participant events (join, leave, track publish/unpublish)
- Screen sharing with adaptive streaming (VP9, DTX, RED)
- Data channels (recording status, call end, organizer transfer)
- Egress webhooks for recording lifecycle
- Real-time transcription agent integration
- RSVP and scheduling
- Emoji reactions and hand raising
- In-call chat

---

## 9. External Services & Integrations

| Service | Purpose | Config Keys |
|---------|---------|-------------|
| **Hanko** | Passwordless auth (passkeys) | `HANKO_API_URL` |
| **LiveKit** | WebRTC video/audio calls | `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`, `LIVEKIT_API_URL` |
| **Deepgram** | Primary STT provider | `DEEPGRAM_API_KEY` |
| **OpenAI** | Whisper (captions), GPT (summaries) | `OPENAI_API_KEY` |
| **Google Cloud Speech** | Alternative STT | `GOOGLE_APPLICATION_CREDENTIALS` |
| **Google Cloud Storage** | Video/media object storage | `GCP_CREDENTIALS_FILE` |
| **Google Cloud Transcoder** | Cloud video transcoding | (via GCP credentials) |
| **S3/MinIO** | Alternative object storage | `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` |
| **Anthropic** | LLM for agent proposals | `ANTHROPIC_API_KEY` |
| **Mapbox** | Interactive globe/map (spatial awareness) | `VITE_MAPBOX_TOKEN` |
| **Redis** | Distributed locks, caching | `REDIS_URL` |

### Storage Provider Abstraction

Backend supports pluggable storage via `STORAGE_PROVIDER`:
- `local` — filesystem
- `s3` — S3/MinIO compatible
- `gcp` — Google Cloud Storage

### Transcription/Summary Provider Abstraction

- `TRANSCRIPT_PROVIDER`: openai | google | skip
- `SUMMARY_PROVIDER`: openai | skip
- `TRANSCODE_PROVIDER`: ffmpeg | gcp | skip

---

## 10. Environment Variables Reference

### Backend (`backend/.env.example`)

| Variable | Default | Description |
|----------|---------|-------------|
| `PORT` | 8080 | HTTP server port |
| `DATABASE_URL` | — | PostgreSQL connection string |
| `HANKO_API_URL` | — | Hanko auth service URL |
| `SUPER_ADMIN_USER_ID` | — | Super admin user UUID |
| `STORAGE_PROVIDER` | local | local / s3 / gcp |
| `TRANSCRIPT_PROVIDER` | — | openai / google / skip |
| `SUMMARY_PROVIDER` | — | openai / skip |
| `SUMMARY_MODEL` | gpt-4o-mini | OpenAI model for summaries |
| `TRANSCODE_PROVIDER` | — | ffmpeg / gcp / skip |
| `TRANSCODE_TARGET_RESOLUTIONS` | 1080p,720p,480p | Target transcode resolutions |
| `MAX_CONCURRENT_VIDEO_PROCESSING` | 3 | Video processing parallelism |
| `MAX_CONCURRENT_TRANSCODES` | 1 | Transcode parallelism |
| `LIVEKIT_API_URL` | — | LiveKit server URL |
| `LIVEKIT_API_KEY` | — | LiveKit API key |
| `LIVEKIT_API_SECRET` | — | LiveKit API secret |
| `LIVEKIT_RECORDING_TYPE` | room_composite | room_composite / web |
| `REDIS_URL` | redis://localhost:6379 | Redis connection |
| `GOMEMLIMIT` | 6GiB | Go memory soft limit |
| `THUMBNAIL_CACHE_MAX_BYTES` | 32MB | In-memory thumbnail cache |
| `THUMBNAIL_CACHE_TTL` | 5m | Thumbnail cache TTL |
| `STORAGE_BYTES_LIMIT` | 10GB | Per-team storage quota |
| `VIDEOS_LIMIT` | 1000 | Per-team video limit |
| `LOG_FORMAT` | pretty | pretty / json / compact |
| `LOG_LEVEL` | info | debug / info / warn / error |
| `CORS_ORIGINS` | — | Allowed CORS origins |

### Frontend (`frontend/.env.example`)

| Variable | Default | Description |
|----------|---------|-------------|
| `VITE_HANKO_API_URL` | — | Hanko auth URL |
| `VITE_API_BASE_URL` | /api/v1/ | Backend API base |
| `VITE_UPLOAD_CONCURRENCY` | 4 | Parallel upload chunks |
| `VITE_VIDEO_STREAM_CHUNK_SIZE` | 4MB | Upload chunk size |
| `VITE_VIDEO_TARGET_RESOLUTIONS` | 1080p,720p,480p,original | Available resolutions |
| `VITE_MAPBOX_TOKEN` | — | Mapbox API key |
| `VITE_SUPER_ADMIN_USER_ID` | — | Admin UUID (optional) |

### Transcription Agent (`transcription-agent/.env.local.example`)

| Variable | Default | Description |
|----------|---------|-------------|
| `LIVEKIT_URL` | — | LiveKit WebSocket URL |
| `LIVEKIT_API_KEY` | — | LiveKit API key |
| `LIVEKIT_API_SECRET` | — | LiveKit API secret |
| `STT_PROVIDER` | deepgram | deepgram / speechmatics / assemblyai |
| `DEEPGRAM_API_KEY` | — | Deepgram API key |
| `DEEPGRAM_MODEL` | nova-2-general | Deepgram model |
| `DEEPGRAM_CONFIDENCE_THRESHOLD` | 0.3 | Min confidence |
| `DEEPGRAM_ENDPOINTING_MS` | 25 | Silence endpointing |
| `BACKEND_WEBHOOK_URL` | — | Backend webhook endpoint |
| `BACKEND_WEBHOOK_SECRET` | — | Webhook auth secret |
| `LANGUAGE` | — | Transcription language |
| `ENABLE_DIARIZATION` | — | Speaker diarization toggle |

### Agent Service

| Variable | Default | Description |
|----------|---------|-------------|
| `LLM_PROVIDER` | anthropic | anthropic / openai |
| `LLM_MODEL` | claude-sonnet-4-20250514 | LLM model ID |
| `ANTHROPIC_API_KEY` | — | Anthropic API key |
| `OPENAI_API_KEY` | — | OpenAI API key |
| `API_BASE_URL` | — | Backend API endpoint |
| `AGENT_API_KEY` | — | Agent auth key |
| `AGENT_SERVICE_PORT` | 3001 | Service port |

---

## 11. Developer Tooling

### Makefile Commands

| Command | Action |
|---------|--------|
| `make local-test` | Start local dev (Postgres + backend + frontend) |
| `make run-backend` | Start Go backend on :8080 |
| `make run-frontend` | Start Vite dev server on :5173 |
| `make run` | Backend + frontend in parallel |
| `make swagger` | Regenerate Swagger docs (`swag init`) |
| `make fmt` | Format backend (go fmt) + frontend (eslint) |
| `make build-frontend` | Vite production build |
| `make install-frontend` | `npm ci` |
| `make deploy` | Run deploy.sh |

### Utility Scripts

| Script | Purpose |
|--------|---------|
| `start_local.sh` | Full local dev environment setup |
| `sync_git.sh` | Fast-forward all branches to tracking remotes |
| `deploy.sh` | GCP VM deployment (Mac/Linux) |
| `deploy.ps1` | GCP VM deployment (Windows) |
| `livekit/substitute_env.sh` | Inject env vars into LiveKit YAML |
| `livekit/update_ip.sh` | Update TURN server external IP |

### Version Control

- **`.gitattributes`:** Forces LF line endings for `.sh`, Dockerfile, Makefile, `*.yaml`, `*.yml`
- **`.gitignore`:** Excludes node_modules, dist, .env files, build artifacts, IDE configs, Python caches, release tarballs

---

## Summary Table

| Layer | Technology | Version |
|-------|-----------|---------|
| **Backend** | Go + Gin + GORM | Go 1.24.6, Gin 1.10.1, GORM 1.30.0 |
| **Frontend** | React + Vite + TailwindCSS + shadcn/ui | React 19.1.1, Vite 7.1.2, TW 4.1.12 |
| **Database** | PostgreSQL | 15 |
| **Cache/Locks** | Redis | 7 (Alpine) |
| **WebRTC** | LiveKit (self-hosted) | Latest |
| **STT** | Deepgram (primary) | nova-2-general |
| **AI/LLM** | OpenAI + Anthropic (via Vercel AI SDK) | GPT-4o, Claude Sonnet 4 |
| **Auth** | Hanko (passwordless/passkeys) | 2.1.1 (frontend SDK) |
| **Storage** | S3/GCS/Local (pluggable) | MinIO 7.0.74 |
| **Maps** | Mapbox GL | 3.18.1 |
| **Reverse Proxy** | Nginx + Caddy L4 | Alpine |
| **Containers** | Docker Compose | — |
| **Cloud** | Google Cloud Platform | — |
| **Transcription Agent** | Python + LiveKit Agents SDK | Python 3.11, SDK 0.8.0+ |
| **Agent Service** | Node.js + Express + Vercel AI SDK | — |
| **MCP Server** | TypeScript + MCP SDK | stdio transport |
