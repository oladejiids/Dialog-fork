# Ascents Dialog

<div align="center">

**A modern video collaboration platform for teams**

[![Go Version](https://img.shields.io/badge/Go-1.24+-00ADD8?style=flat&logo=go)](https://go.dev/)
[![React](https://img.shields.io/badge/React-19.1-61DAFB?style=flat&logo=react)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178C6?style=flat&logo=typescript)](https://www.typescriptlang.org/)
[![License](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)

</div>

---

## 📖 Overview

Ascents Dialog is a comprehensive video management and collaboration platform designed for teams. It enables secure video uploads, processing, sharing, and collaboration with features like automated captioning, AI-powered summaries, and granular access controls.

### ✨ Key Features

- 🎥 **Video Management**: Upload, process, and organize videos within team projects
  - Project thumbnail uploads with cloud storage
  - Video metadata extraction and duration calculation
  - Built-in screen recording to capture and upload walkthroughs directly from the browser
- 🎬 **Multi-Quality Transcoding**: Automatic video transcoding to multiple quality levels
  - Configurable target resolutions (1080p, 720p, 480p, 360p)
  - AV1 codec encoding for superior compression and quality
  - Storage quota tracking for transcoded content per team
- 📡 **Adaptive Streaming**: Professional-grade video delivery with HLS/DASH support
  - CMAF packaging for cross-platform compatibility
  - Quality selector in video player with seamless switching
  - Automatic fallback to progressive download when adaptive streaming unavailable
- 📊 **Viewer Analytics**: Live watch-activity timeline per viewer with merged segments, playback-speed labels, and seekable bars
  - Anonymous viewer tracking via share links with IP-based identification
  - Real-time segment tracking with immediate flush on user interactions
  - Consolidated metrics based on actual watch segments for accurate engagement data
- 🔐 **Team-Based Access Control**: Secure team workspaces with role-based permissions
  - Admin and member roles with granular permissions
  - Super admin mode for cross-team management
  - Project-level ownership controls and member management
- 🎬 **Automated Processing**: Automatic thumbnail generation and video metadata extraction
  - Resilient video pipeline with deterministic state transitions (processing → transcoding → ready)
  - Automatic retry with configurable attempts and delays
  - Background recovery for failed uploads and interrupted processing
- 📝 **AI-Powered Features**:
  - Automated caption generation (Google Cloud Speech-to-Text / OpenAI Whisper)
  - AI-generated video summaries (OpenAI GPT)
- � **Smart Sharing**: Generate shareable links with QR codes and expiration controls
  - Public video and project sharing with branded pages
  - Team branding and uploader attribution on shared content
  - Shareable link management with analytics
- 💾 **Flexible Storage**: Support for local storage, Amazon S3, and Google Cloud Storage
  - Multipart upload support for large files
  - Signed URLs for secure content delivery
- 🎨 **Modern UI**: Beautiful, responsive interface with dark mode support
  - Responsive video player with transcript sync
  - Drag-and-drop file uploads
- 🔄 **Real-Time Processing**: Background workers for video processing and recovery
- 🎯 **Smart Filtering**: "My Videos" page for personal uploads, separate from team-wide video views
- 👤 **User Attribution**: Video uploader information displayed on all video cards with avatar and name
- ✅ **Task Management**: Full-featured task system with drag-and-drop organization
  - Project-based task organization with CRUD operations
  - Parent-child task relationships (max 1 level subtasks)
  - Drag-and-drop reordering and task hierarchy management
  - Progress states: todo, in-progress, done
  - Enhanced drop target detection for intuitive UX

---

## 🏗️ Architecture

```
┌─────────────────────────────────────────────────────────┐
│                    Frontend (React)                      │
│  Vite • React Router • TailwindCSS • shadcn/ui          │
└────────────────────┬────────────────────────────────────┘
                     │ REST API
┌────────────────────▼────────────────────────────────────┐
│                  Backend (Go/Gin)                        │
│  Gin • GORM • Swagger • Background Workers              │
├─────────────────────────────────────────────────────────┤
│  Authentication: Hanko (Passkey-based)                  │
├─────────────────────────────────────────────────────────┤
│  Storage: Local / S3 / GCS (with multipart uploads)    │
├─────────────────────────────────────────────────────────┤
│  Transcoding: FFmpeg (local) / Google Cloud Transcoder  │
├─────────────────────────────────────────────────────────┤
│  AI Services: OpenAI / Google Cloud Speech              │
├─────────────────────────────────────────────────────────┤
│  Real-Time: LiveKit (WebRTC, TURN, Egress)             │
├─────────────────────────────────────────────────────────┤
│  Database: PostgreSQL / SQLite                          │
├─────────────────────────────────────────────────────────┤
│  Reverse Proxy: Nginx + Caddy (Layer 4 SNI routing)    │
├─────────────────────────────────────────────────────────┤
│  Deployment: Docker Compose with health checks          │
└─────────────────────────────────────────────────────────┘
```

---

## 🚀 Quick Start

### Prerequisites

- **Go** 1.24 or higher
- **Node.js** 18+ and npm
- **PostgreSQL** (recommended) or SQLite for development
- **FFmpeg** (for video processing and transcoding)
  - Required for local transcoding provider
  - Must include SVT-AV1 encoder for AV1 output
  - Required for CMAF packaging (HLS/DASH manifests)

### 1. Clone the Repository

```bash
git clone https://github.com/IDS-Company/Ascents-Dialog.git
cd Ascents-Dialog
```

### 2. Backend Setup

```bash
cd backend

# Copy environment template and configure
cp .env.example .env

# Install dependencies
go mod download

# Run database migrations (automatic on first run)

# Start the backend server
go run .
```

The backend will start on `http://localhost:8080`

#### Essential Environment Variables

```env
# Database
DATABASE_URL=postgres://user:password@localhost:5432/ascents_dialog
# or for SQLite: sqlite://./data/app.db

# Authentication (Hanko)
HANKO_API_URL=https://your-hanko-instance.hanko.io

# Storage Provider (local, s3, or gcp)
STORAGE_PROVIDER=local
# LOCAL_STORAGE_ROOT=./data/storage

# For S3:
# S3_BUCKET=your-bucket
# S3_REGION=us-east-1
# AWS_ACCESS_KEY_ID=...
# AWS_SECRET_ACCESS_KEY=...

# For GCP:
# GCP_BUCKET=your-bucket
# GCP_CREDENTIALS_FILE=gcp.json

# Transcoding (Optional - defaults to ffmpeg)
TRANSCODE_PROVIDER=ffmpeg  # or: gcp, skip
TRANSCODE_TARGET_RESOLUTIONS=1080p,720p,480p
# TRANSCODE_MAX_RETRIES=3
# TRANSCODE_RETRY_DELAY_SECONDS=30

# AI Services (Optional)
TRANSCRIPT_PROVIDER=skip  # or: google, openai
SUMMARY_PROVIDER=skip     # or: openai
# OPENAI_API_KEY=sk-...
# GOOGLE_APPLICATION_CREDENTIALS=gcp.json

# Super Admin (Optional)
# SUPER_ADMIN_USER_ID=your-hanko-user-id

# Server
PORT=8080
API_BASE_URL=http://localhost:8080  # Used for signed URLs
```

### 3. Frontend Setup

```bash
cd frontend

# Copy environment template and configure
cp .env.example .env

# Install dependencies
npm install

# Start development server
npm run dev
```

The frontend will start on `http://localhost:5173`

### 3.5 Local Dev with Private AI VM (IAP Tunnel)

If you are using the self-hosted AI stack on GCP (private VM), run local backend/frontend against it through an IAP tunnel.

1. Update `backend/.env`:

```env
OPENAI_BASE_URL=http://127.0.0.1:18080/v1
OPENAI_API_KEY=<ai_gateway_token>
TRANSCRIPT_PROVIDER=openai
SUMMARY_PROVIDER=openai
SUMMARY_MODEL=Qwen/Qwen3.5-9B
```

2. Keep this tunnel running in a separate terminal:

```bash
gcloud compute start-iap-tunnel <AI_VM_NAME> 8080 \
  --local-host-port=localhost:18080 \
  --zone=<AI_VM_ZONE> \
  --project=<PROJECT_ID>
```

3. Run local services:

```bash
make run-backend
make run-frontend
```

4. Ensure `frontend/.env` points to local backend API:

```env
VITE_API_BASE_URL=http://localhost:8080/api/v1/
```

### 4. Access the Application

Open your browser and navigate to `http://localhost:5173`

---

## 📦 Project Structure

```
Ascents-Dialog/
├── backend/                    # Go backend service
│   ├── main.go                # Application entry point
│   ├── internal/
│   │   ├── auth/              # Hanko authentication
│   │   ├── buckets/           # Storage abstraction (Local/S3/GCS)
│   │   ├── config/            # Configuration management
│   │   ├── db/                # Database setup and migrations
│   │   ├── handlers/          # HTTP request handlers
│   │   ├── models/            # Data models (GORM)
│   │   ├── router/            # API routes and middleware
│   │   ├── sharelinks/        # Share link generation logic
│   │   ├── tcache/            # Team-based caching
│   │   └── workers/           # Background workers
│   │       ├── video_worker.go        # Video processing
│   │       ├── video_recovery.go      # Failed upload detection
│   │       └── caption_worker.go      # AI captioning
│   ├── docs/                  # Swagger API documentation
│   └── data/                  # Local storage and SQLite DB
│
├── frontend/                   # React frontend application
│   ├── src/
│   │   ├── components/
│   │   │   ├── pages/         # Page components
│   │   │   ├── partials/      # Reusable sections
│   │   │   └── ui/            # shadcn/ui components
│   │   ├── context/           # React context providers
│   │   ├── hooks/             # Custom React hooks
│   │   ├── lib/               # Utilities and API client
│   │   └── assets/            # Static assets
│   └── public/                # Public static files
│
├── docs/                       # Documentation and diagrams
│   └── puml/                  # PlantUML architecture diagrams
│
└── README.md                   # This file
```

---

## 🛠️ Development

### Backend Development

```bash
cd backend

# Run tests
go test ./...

# Run specific tests
go test ./internal/handlers -v

# Build for production
go build -o backend .

# Run with hot reload (using air or similar)
air

# Generate/update Swagger docs
go run github.com/swaggo/swag/cmd/swag@latest init
```

### Frontend Development

```bash
cd frontend

# Run development server
npm run dev

# Type checking
npm run build

# Lint code
npm run lint

# Build for production
npm run build
```

### API Documentation

When the backend is running, access the Swagger documentation at:

- **Swagger UI**: `http://localhost:8080/swagger/index.html`

### Database Migrations

GORM auto-migrates models on startup. For manual control:

```go
// In backend/internal/db/db.go
db.AutoMigrate(
    &models.User{},
    &models.Team{},
    &models.Video{},
    // ... other models
)
```

---

## 🎯 Core Features

### Video Upload & Processing

- **Multipart Uploads**: Large files supported via chunked uploads
- **Automatic Processing**:
  - Thumbnail generation at 1-second mark
  - Duration extraction
  - Metadata parsing
- **Storage Flexibility**: Local filesystem, S3, or GCS
- **Recovery Service**: Automatic detection and cleanup of failed uploads
- **Browser Screen Recording**: Capture screen-share sessions in-app and upload instantly without external tools

### Video Transcoding & Streaming

- **Multi-Quality Transcoding**: Automatic encoding to multiple resolutions
  - Configurable target resolutions via `TRANSCODE_TARGET_RESOLUTIONS` (e.g., 1080p, 720p, 480p)
  - AV1 codec for efficient compression with FFmpeg (local)
  - VP9 codec with Google Cloud Transcoder (managed)
  - Source resolution filtering to avoid upscaling
- **Adaptive Streaming**: Professional HLS/DASH delivery
  - CMAF packaging for cross-platform compatibility
  - Automatic manifest generation (master.m3u8 / stream.mpd)
  - Seamless quality switching in video player
  - Fallback to progressive MP4 download
- **Provider Abstraction**: Pluggable transcoding backends
  - `ffmpeg`: Local transcoding (development/small deployments)
  - `gcp`: Google Cloud Transcoder (production/scalable)
  - `skip`: Bypass transcoding for testing
- **Resilient Pipeline**: Fault-tolerant processing workflow
  - Deterministic state machine (processing → transcoding → ready)
  - Configurable retry attempts and delays
  - Idempotent job submission with checkpointing
  - Dead-letter handling for manual intervention

### Team & Project Management

- **Team Workspaces**: Isolated environments for different teams
- **Projects**: Organize videos within team projects with custom thumbnails
- **Invitations**: Email-based team invitations with expiration
- **Role-Based Access**: Team admin and member roles
- **Super Admin Mode**: Cross-team management capabilities for platform administrators
  - Override permissions to manage any project
  - Visual indicators when operating in override mode
  - Audit logging for super admin actions

### AI-Powered Features

#### Automated Captioning

- **Providers**: Google Cloud Speech-to-Text or OpenAI Whisper
- **Multi-language Support**: Automatic language detection
- **VTT Output**: WebVTT format for web video players

#### Video Summaries

- **OpenAI Integration**: GPT-powered video summaries from transcripts
- **Contextual Summaries**: Timestamp-aware content analysis

### Viewer Analytics

- **Watch Activity Timeline**: Visualize every viewer's progress across the full video duration with automatic segment merging
- **Playback Speed Insights**: Color-coded bars and inline labels reveal how fast each segment was watched
- **Interactive Seeking**: Jump straight to moments of interest by clicking anywhere on a viewer's timeline band
- **Anonymous Tracking**: Track anonymous viewers via share links with IP-based identification
  - Anonymous viewers displayed with "?" avatar and "Via Share Link" badge
  - Separate tracking for authenticated and anonymous viewers
  - Real-time analytics with immediate segment flushing
- **Accurate Metrics**: All view counts based on actual watch segments for precise engagement data
  - Total viewers, 24-hour viewers, and 7-day viewers
  - Consolidated metrics across authenticated and anonymous viewers

### Sharing & Collaboration

- **Share Links**: Generate secure links with:
  - Custom expiration dates
  - QR code generation for easy mobile sharing
  - Unique shareable IDs
  - Anonymous viewer tracking with watch analytics
  - Password protection (planned)
- **Public Sharing**: Share videos and entire projects outside team with granular controls
  - Branded share pages with team logo and information
  - Uploader attribution and metadata
  - Anonymous access to shared content with full tracking
  - Full video player with transcripts on shared pages
- **Project Sharing**: Share entire projects with all videos
  - Video list view with thumbnails and uploader information
  - Individual video detail pages within shared projects
  - Consistent branding across all shared pages
- **Embed Support**: Embeddable video player (planned)

---

## 🔧 Configuration

### Storage Providers

#### Local Storage

```env
STORAGE_PROVIDER=local
LOCAL_STORAGE_ROOT=./data/storage
```

#### Amazon S3

```env
STORAGE_PROVIDER=s3
S3_BUCKET=your-bucket-name
S3_REGION=us-east-1
AWS_ACCESS_KEY_ID=AKIA...
AWS_SECRET_ACCESS_KEY=...
```

#### Google Cloud Storage

```env
STORAGE_PROVIDER=gcp
GCP_BUCKET=your-bucket-name
GCP_CREDENTIALS_FILE=gcp.json
```

See [`backend/internal/buckets/GCP_Buckets_note.md`](backend/internal/buckets/GCP_Buckets_note.md) for detailed GCS setup instructions.

### Authentication

Ascents Dialog uses [Hanko](https://www.hanko.io/) for passwordless authentication with passkeys.

```env
HANKO_API_URL=https://your-tenant.hanko.io
```

Configure your Hanko instance and update the API URL in both backend `.env` and frontend code.

### AI Services

#### Google Cloud Speech-to-Text

```env
TRANSCRIPT_PROVIDER=google
GOOGLE_APPLICATION_CREDENTIALS=gcp.json
```

#### OpenAI (Whisper + GPT)

```env
TRANSCRIPT_PROVIDER=openai
SUMMARY_PROVIDER=openai
OPENAI_API_KEY=sk-...
```

### Video Transcoding

#### Local FFmpeg (Default)

```env
TRANSCODE_PROVIDER=ffmpeg
TRANSCODE_TARGET_RESOLUTIONS=1080p,720p,480p
# Optional: Limit concurrent transcode jobs (default: 1)
MAX_CONCURRENT_TRANSCODES=1
```

#### Google Cloud Transcoder (Production)

```env
TRANSCODE_PROVIDER=gcp
TRANSCODE_TARGET_RESOLUTIONS=1080p,720p,480p
GCP_CREDENTIALS_FILE=gcp.json
GCP_BUCKET=your-bucket-name
# Optional: GCP Transcoder location (default: us-central1)
TRANSCODE_LOCATION=us-central1
```

#### Transcoding Options

```env
# Retry configuration
TRANSCODE_MAX_RETRIES=3              # Max retry attempts (default: 3)
TRANSCODE_RETRY_DELAY_SECONDS=30     # Delay between retries (default: 30)

# GCP-specific polling
TRANSCODE_POLL_INTERVAL_SECONDS=15   # Job status poll interval (default: 15)

# Skip transcoding entirely (testing)
TRANSCODE_PROVIDER=skip
```

---

## 🚢 Deployment

### Docker Deployment (Recommended)

The entire application stack is containerized with Docker Compose, including:

- **Application Services**: PostgreSQL, Go Backend, Vite Frontend, Nginx reverse proxy
- **LiveKit Services**: Caddy (Layer 4 SNI proxy), Redis, LiveKit Server, LiveKit Egress
- **Health Checks**: Automated dependency management with health checks
- **External Network**: Uses `ascents-network` for service communication

```bash
# Build and start all services
docker-compose up -d --build

# View logs
docker-compose logs -f

# Stop all services
docker-compose down
```

#### GCP Deployment

Automated deployment script for Google Cloud Platform:

```bash
# Deploy to GCP VM (requires gcloud CLI)
./deploy.sh

# Deploy through IAP tunnel (recommended for private-only VM access)
USE_IAP_TUNNEL=true ./deploy.sh --with-env --os linux \
  --instance <DIALOG_VM_NAME> \
  --zone <DIALOG_VM_ZONE>

# The script will:
# - Create tarball with all required files
# - Transfer to GCP VM via gcloud compute scp
# - Install Docker if needed
# - Substitute environment variables in configs
# - Update TURN server IP for WebRTC
# - Build and start all containers
```

#### Configuration Files

- `docker-compose.yml`: Multi-service orchestration with health checks
- `.env`: Root-level environment variables (POSTGRES credentials, LiveKit keys)
- `backend/.env`: Backend configuration (API keys, storage, transcoding)
- `nginx/nginx.conf`: Reverse proxy configuration
- `livekit/*.yaml`: LiveKit server, egress, and Caddy configurations

#### Environment Variable Substitution

LiveKit configurations use placeholders that are automatically substituted:

```bash
# Run manually if needed
cd livekit
./substitute_env.sh
```

#### Dynamic IP Updates

Update TURN server IP for WebRTC NAT traversal:

```bash
cd livekit
./update_ip.sh
```

### Manual Deployment

1. **Build Frontend**:

```bash
cd frontend
npm run build
# Output in dist/
```

2. **Build Backend**:

```bash
cd backend
go build -o backend .
```

3. **Deploy**:
   - Serve frontend static files via nginx or CDN
   - Run backend binary with environment variables
   - Configure reverse proxy (nginx/Caddy) for API

### Release Scripts

```bash
# Create release tarball
./compress_release.sh

# Extract and deploy
./extract_release.sh
```

---

## 🧪 Testing

### Backend Tests

```bash
cd backend
go test ./... -v

# Run with coverage
go test ./... -cover

# Test specific package
go test ./internal/handlers -v
```

### Frontend Tests

```bash
cd frontend
npm run test  # If test script is configured
```

---

## 🔐 Security

- **Authentication**: Passkey-based (WebAuthn) via Hanko
- **Team Isolation**: Strict team-based access control with middleware enforcement
- **Permission System**: Multi-level permission checking
  - Team membership validation
  - Project-level permissions
  - Super admin override capability with audit logging
- **Input Validation**: Request validation and sanitization
- **CORS**: Configurable CORS policies
- **Signed URLs**: Time-limited signed URLs for storage access
- **SQL Injection Protection**: Parameterized queries via GORM
- **Composite Primary Keys**: Database-level integrity for team-scoped resources

---

## 📊 Performance

- **Caching**: Team-based in-memory cache (tcache)
- **Background Processing**: Async video processing workers
- **Concurrent Transcoding**: Configurable limits to prevent resource exhaustion
- **Adaptive Streaming**: Efficient bandwidth usage with quality auto-selection
- **Multipart Uploads**: Efficient large file handling
- **Database Indexing**: Optimized queries with proper indexes
- **Recovery Service**: Automatic cleanup of failed uploads every 30 minutes

---

## 🤝 Contributing

We welcome contributions! Please follow these guidelines:

1. Fork the repository
2. Create a feature branch (`git checkout -b feature/amazing-feature`)
3. Commit your changes (`git commit -m 'Add amazing feature'`)
4. Push to the branch (`git push origin feature/amazing-feature`)
5. Open a Pull Request

### Development Guidelines

- Follow Go best practices and `gofmt` formatting
- Use TypeScript and follow ESLint rules
- Write tests for new features
- Update documentation as needed
- Keep commits atomic and well-described

---

## 📝 License

This project is licensed under the MIT License - see the [LICENSE](LICENSE) file for details.

---

## 📝 Changelog

### v0.41b - December 10, 2025

#### 🐳 Docker Deployment & Infrastructure

- **Complete Docker Containerization**: Multi-service Docker Compose setup
  - Services: PostgreSQL, Go Backend, Vite Frontend, Nginx reverse proxy
  - Health checks for service orchestration (postgres, backend health endpoint)
  - Named volumes for data persistence and caching
  - Custom container naming with `dialog-` prefix
- **Production Logging**: Compact single-line log format for Docker environments
  - Configurable via `LOG_FORMAT` environment variable (json, compact, pretty)
  - Health check logging filter to reduce noise
  - Dual logging: file output + Docker stdout/stderr
- **Health Check Endpoint**: `/api/v1/health` with Swagger documentation
- **External Network**: `ascents-network` for cross-stack communication

#### 📡 LiveKit Real-Time Communication

- **Full LiveKit Integration**: WebRTC infrastructure for real-time features
  - LiveKit Server (port 7880) for WebRTC signaling
  - LiveKit Egress for recording and streaming
  - Redis for LiveKit coordination
  - TURN server (port 5349 TLS, 3478 UDP) for NAT traversal
- **Caddy Layer 4 Proxy**: SNI-based routing for multiple domains
  - `turn.ascents.ai` → TURN server
  - `livekit.ascents.ai` → LiveKit server
  - `dialog.ascents.ai` → Nginx (application)
  - Automatic Let's Encrypt TLS certificates
- **Dynamic IP Detection**: Automatic external IP updates for TURN server
  - Uses GCP metadata service with fallbacks
  - Updates Caddy configuration on deployment

#### 🚀 Deployment Automation

- **GCP Deployment Script**: Automated deployment to Google Cloud VMs
  - Tarball creation with all required files
  - Transfer via `gcloud compute scp/ssh`
  - Automatic Docker installation if missing
  - Environment variable substitution in LiveKit configs
  - Automated container building and startup
- **Configuration Management**: Production-ready environment handling
  - `.env` files included in deployment
  - Automatic substitution of LiveKit API keys
  - Network configuration with external Docker network

#### ✅ Task Management System

- **Complete Task CRUD**: Full task management with backend and frontend
  - Task handlers and models with database integration
  - Project-based task organization
  - API client and TypeScript types
- **Drag-and-Drop Interface**: Intuitive task organization
  - Reorder tasks within projects
  - Create parent-child relationships
  - Unparent subtasks via drag-and-drop
  - Enhanced drop target detection
- **Task Features**:
  - Maximum subtask depth of 1 level
  - Progress state management (todo, in-progress, done)
  - New UI components: Badge, Checkbox, TagInput, Textarea
  - Updated Radix UI packages

#### 🛠️ Technical Improvements

- Multi-stage Dockerfile builds for optimized images
- Backend and nginx log directories mounted to host
- Proper dependency chains with health check conditions
- Configurable nginx port via `NGINX_PORT` environment variable
- Fixed database connection logger initialization
- TypeScript compilation error fixes (dnd-kit, react-countdown, hls.js)

---

### v0.4.0 - November 28, 2025

#### 🎯 New Features

- **Multi-Quality Video Transcoding**: Automatic encoding to multiple resolutions for optimal playback
  - Configurable target resolutions (1080p, 720p, 480p, 360p) via `TRANSCODE_TARGET_RESOLUTIONS`
  - AV1 codec encoding with FFmpeg for superior compression efficiency
  - VP9 codec support with Google Cloud Transcoder for managed scalability
  - Source resolution filtering to prevent unnecessary upscaling
- **Adaptive Streaming (HLS/DASH)**: Professional-grade video delivery
  - CMAF packaging for cross-platform compatibility (iOS, Android, Web)
  - Automatic manifest generation (master.m3u8 for HLS, stream.mpd for DASH)
  - Quality selector in video player with seamless quality switching
  - Intelligent fallback to progressive MP4 download when adaptive streaming unavailable
- **Google Cloud Transcoder Integration**: Managed transcoding service for production deployments
  - Automatic job submission and polling with configurable intervals
  - VP9 codec output with AAC audio packaging
  - Direct integration with GCS bucket storage
- **Resilient Video Pipeline**: Fault-tolerant processing workflow
  - Deterministic state machine: processing → transcoding → ready
  - Configurable retry attempts (`TRANSCODE_MAX_RETRIES`) and delays (`TRANSCODE_RETRY_DELAY_SECONDS`)
  - Idempotent job submission with checkpointing for restart safety
  - Transcoding backfill for videos uploaded before transcoding was enabled

#### ⚡ Performance Improvements

- **Concurrent Transcoding Control**: Configurable limits for transcoding jobs
  - `MAX_CONCURRENT_TRANSCODES` environment variable to prevent resource exhaustion
  - Semaphore-based slot management for both FFmpeg and GCP providers
- **Storage Quota Tracking**: Accurate tracking of transcoded content
  - `TranscodedBytes` field tracking storage usage per video
  - Team-level quota accounting for transcoded content

#### 🛠️ Technical Changes

- Added `TranscodedVersions` map to Video model storing resolution → version metadata
- Added `StreamManifests` JSON field for HLS/DASH manifest references
- New `transcode_worker.go` with provider abstraction (ffmpeg, gcp, mock, skip)
- New `transcode_worker_ffmpeg.go` with AV1 encoding and CMAF packaging
- New `transcode_worker_gcp.go` with Google Cloud Transcoder integration
- New `transcode_backfill.go` for retroactive transcoding of existing videos
- Updated video processing pipeline with transcoding state transitions
- New API endpoints for serving adaptive streaming assets
- Frontend quality selector with adaptive streaming support

---

### v0.3.0 - November 10, 2025

#### 🎯 New Features

- **Anonymous Viewer Tracking**: Full analytics support for viewers accessing videos via share links
  - IP-based identification displayed as "Anonymous (IP address)"
  - Separate tracking endpoints for anonymous viewers
  - Watch segments and session tracking for non-authenticated users
  - "Via Share Link" badge in analytics dashboard
- **My Videos Filtering**: Dedicated page showing only videos uploaded by current user
  - `mine=true` API parameter for personal video filtering
  - Home page continues to show all team videos
- **Video Uploader Display**: All video cards now show uploader name and avatar
  - Consistent attribution across home page, project views, and listings

#### 🐛 Bug Fixes

- **Project Member Management**: Fixed transfer ownership button appearing for non-owners
  - Removed incorrect super admin override in member listing UI
  - Transfer ownership now only visible to actual project owners
- **Video Metrics Consistency**: Unified view counting system
  - All metrics now based on watch segments for accuracy
  - Fixed discrepancy between view count and watcher list
  - Metrics display simplified: Total Viewers, Last 24 Hours, Last 7 Days
- **Sidebar Project Icons**: Fixed calendar icon not displaying
  - Corrected icon key mapping to match project picker
  - All 49 project icons now render correctly in sidebar

#### ⚡ Performance Improvements

- **Real-time Analytics**: Immediate segment flushing on user interactions
  - Segments sent on pause, seek, and playback rate changes
  - Reduced latency for watch activity updates
  - Applies to both authenticated and anonymous viewers

#### 🛠️ Technical Changes

- Added `AnonymousViewerID` and `ShareLinkID` fields to `VideoWatchSegment` model
- New public endpoints: `POST /share/:id/watch-segments` and `POST /share/:id/watch-session`
- Enhanced `useVideoWatchTracker` hook with share link support
- Updated metrics calculation to use `COUNT(DISTINCT COALESCE(user_id, anonymous_viewer_id))`
- Swagger documentation regenerated with new endpoints

---

### v0.2d - November 8, 2025

#### 🎨 UI/UX Enhancements

- Refined watch-activity cards to match metrics styling while keeping a compact, scrollable layout for large viewer lists.
- Added per-viewer session counts ahead of the "Last watched" label for quick context.

#### 📊 Watch Analytics

- Fixed timeline scaling to lock against the canonical video duration and avoid bar resizing as new data streams in.
- Merged overlapping segments into continuous bands and enabled precise seeking by clicking anywhere within a segment.
- Inline speed labels now render directly in each segment, keeping multi-speed sessions readable.

#### 🛠️ Tracking Reliability

- Prevented skipped ranges from being recorded as watched by cutting segments on seeks, pauses, and rate changes.
- Halted new segment uploads once a viewer's merged coverage spans the full video, reducing redundant requests.

#### ✨ New Feature

- Introduced in-browser screen-share recording so teams can capture and upload walkthroughs without leaving the site.

---

## �🙏 Acknowledgments

- [Gin Web Framework](https://gin-gonic.com/)
- [GORM](https://gorm.io/)
- [React](https://react.dev/)
- [Vite](https://vitejs.dev/)
- [shadcn/ui](https://ui.shadcn.com/)
- [Hanko](https://www.hanko.io/)
- [Radix UI](https://www.radix-ui.com/)
- [Tailwind CSS](https://tailwindcss.com/)

---

## 📞 Support

For questions, issues, or feature requests:

- Open an issue on [GitHub](https://github.com/IDS-Company/Ascents-Dialog/issues)
- Contact the development team

---

<div align="center">

**Built with ❤️ by the IDS Company team**

[Documentation](docs/) • [API Reference](http://localhost:8080/swagger/index.html) • [Contributing](#-contributing)

</div>
