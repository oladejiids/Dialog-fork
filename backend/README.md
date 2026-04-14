# Ascents Dialog - Backend

Go backend service for Ascents Dialog video collaboration platform.

## 🚀 Quick Start

```bash
# Copy environment template
cp .env.example .env

# Edit .env with your configuration
# (Database, storage, API keys, etc.)

# Install dependencies
go mod download

# Run the server
go run .

# Or build and run
go build -o backend .
./backend
```

The server will start on `http://localhost:8080` (or the port specified in `PORT` env variable).

## 🏗️ Tech Stack

- **Go 1.24+** - Programming language
- **Gin** - HTTP web framework
- **GORM** - ORM for database operations
- **PostgreSQL** - Primary database (SQLite supported for development)
- **Swagger** - API documentation
- **Hanko** - Passkey-based authentication
- **slog** - Structured logging with custom pretty handler

## 📁 Project Structure

```
backend/
├── main.go                 # Application entry point
├── internal/
│   ├── auth/              # Authentication (Hanko integration)
│   ├── buckets/           # Storage abstraction (Local/S3/GCS)
│   ├── config/            # Configuration and validation
│   ├── db/                # Database setup and migrations
│   ├── handlers/          # HTTP request handlers
│   │   ├── auth.go
│   │   ├── projects.go
│   │   ├── videos.go
│   │   ├── teams.go
│   │   ├── tasks.go
│   │   ├── sharelinks.go
│   │   ├── notifications.go
│   │   └── activity.go
│   ├── models/            # Data models (GORM)
│   │   ├── user.go
│   │   ├── team.go
│   │   ├── project.go
│   │   ├── video.go
│   │   ├── task.go
│   │   ├── sharelink.go
│   │   └── notification.go
│   ├── router/            # API routes and middleware
│   │   ├── router.go
│   │   ├── team_scope.go
│   │   └── activity_middleware.go
│   ├── sharelinks/        # Share link logic
│   ├── tcache/            # Team-based caching
│   ├── plogger/           # Pretty logging (slog handler)
│   └── workers/           # Background workers
│       ├── video_worker.go
│       ├── video_recovery.go
│       ├── caption_worker.go
│       ├── summary_worker.go
│       ├── transcode_worker.go
│       └── transcode_backfill.go
├── docs/                  # Swagger documentation
│   ├── docs.go
│   ├── swagger.json
│   └── swagger.yaml
└── data/                  # Local storage (gitignored)
    └── storage/
```

## 🔧 Configuration

### Essential Environment Variables

```env
# Server
PORT=8080
API_BASE_URL=http://localhost:8080

# Database
DATABASE_URL=postgres://user:password@localhost:5432/ascents_dialog
# Or for SQLite: sqlite://./data/app.db

# Authentication (Hanko)
HANKO_API_URL=https://your-hanko-instance.hanko.io

# Storage Provider (local, s3, or gcp)
STORAGE_PROVIDER=local
LOCAL_STORAGE_ROOT=./data/storage

# Logging (json, compact, or pretty)
LOG_FORMAT=pretty
LOG_LEVEL=info

# Super Admin (optional)
SUPER_ADMIN_USER_ID=your-hanko-user-id
```

### Storage Configuration

#### Local Storage
```env
STORAGE_PROVIDER=local
LOCAL_STORAGE_ROOT=./data/storage
```

#### Amazon S3
```env
STORAGE_PROVIDER=s3
S3_BUCKET=your-bucket
S3_REGION=us-east-1
AWS_ACCESS_KEY_ID=AKIA...
AWS_SECRET_ACCESS_KEY=...
```

#### Google Cloud Storage
```env
STORAGE_PROVIDER=gcp
GCP_BUCKET=your-bucket
GCP_CREDENTIALS_FILE=gcp.json
```

See [`internal/buckets/GCP_Buckets_note.md`](internal/buckets/GCP_Buckets_note.md) for GCS setup details.

### Video Transcoding

#### Local FFmpeg
```env
TRANSCODE_PROVIDER=ffmpeg
TRANSCODE_TARGET_RESOLUTIONS=1080p,720p,480p
MAX_CONCURRENT_TRANSCODES=1
```

#### Google Cloud Transcoder
```env
TRANSCODE_PROVIDER=gcp
TRANSCODE_TARGET_RESOLUTIONS=1080p,720p,480p
GCP_CREDENTIALS_FILE=gcp.json
TRANSCODE_LOCATION=us-central1
```

#### Transcoding Options
```env
TRANSCODE_MAX_RETRIES=3
TRANSCODE_RETRY_DELAY_SECONDS=30
TRANSCODE_POLL_INTERVAL_SECONDS=15
```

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
OPENAI_BASE_URL=https://api.openai.com/v1
SUMMARY_MODEL=gpt-4o-mini
```

For self-hosted OpenAI-compatible services (vLLM gateway, etc.), set:

```env
OPENAI_BASE_URL=http://<ai-vm-private-ip>:8080/v1
OPENAI_API_KEY=<gateway-token>
SUMMARY_MODEL=Qwen/Qwen3.5-9B
```

## 🛠️ Development

### Running Tests

```bash
# Run all tests
go test ./...

# Run with verbose output
go test ./... -v

# Run with coverage
go test ./... -cover

# Test specific package
go test ./internal/handlers -v
```

### Database Migrations

GORM auto-migrates models on startup. Models are defined in `internal/models/` and registered in `internal/db/db.go`:

```go
db.AutoMigrate(
    &models.User{},
    &models.Team{},
    &models.Project{},
    &models.Video{},
    &models.Task{},
    // ... other models
)
```

### API Documentation

Swagger documentation is automatically generated and available at:
- **Swagger UI**: `http://localhost:8080/swagger/index.html`

To regenerate Swagger docs after API changes:

```bash
go install github.com/swaggo/swag/cmd/swag@latest
swag init
```

### Hot Reload Development

Use [air](https://github.com/cosmtrek/air) for hot reloading:

```bash
# Install air
go install github.com/cosmtrek/air@latest

# Run with hot reload
air
```

## 🎯 Core Components

### Handlers
HTTP request handlers in `internal/handlers/`:
- **auth.go**: Authentication and user management
- **projects.go**: Project CRUD and member management
- **videos.go**: Video upload, processing, and metadata
- **teams.go**: Team creation, invitations, and roles
- **tasks.go**: Task management with CRUD operations
- **sharelinks.go**: Shareable link generation
- **notifications.go**: User notifications
- **activity.go**: Activity tracking and analytics

### Models
Database models with GORM in `internal/models/`:
- Composite primary keys for team-scoped resources
- JSON fields for flexible data (transcoded versions, stream manifests)
- Automatic timestamps (CreatedAt, UpdatedAt)
- Soft deletes with DeletedAt

### Workers
Background processing in `internal/workers/`:
- **video_worker.go**: Video processing (thumbnails, metadata)
- **video_recovery.go**: Failed upload detection and cleanup
- **transcode_worker.go**: Multi-quality video transcoding
- **caption_worker.go**: Automated caption generation
- **summary_worker.go**: AI-powered video summaries

### Storage Abstraction
Unified interface in `internal/buckets/`:
- Supports Local filesystem, S3, and GCS
- Multipart upload handling
- Signed URL generation
- Automatic cleanup on deletion

### Authentication
Hanko integration in `internal/auth/`:
- Passkey-based authentication (WebAuthn)
- JWT token validation
- User profile synchronization

### Router
API routing and middleware in `internal/router/`:
- Team-based access control
- Activity tracking middleware
- Health check endpoint
- CORS configuration

## 🐳 Docker

Multi-stage Dockerfile for optimized builds:

```dockerfile
# Build stage
FROM golang:1.24-alpine AS builder
WORKDIR /root/
COPY . .
RUN go build -o backend .

# Runtime stage
FROM alpine:latest
RUN apk --no-cache add ca-certificates
WORKDIR /root/
COPY --from=builder /root/backend .
COPY --from=builder /root/.env .env
EXPOSE 8080
CMD ["./backend"]
```

Build and run:

```bash
docker build -t dialog-backend .
docker run -p 8080:8080 dialog-backend
```

## 🔒 Security

- **Team Isolation**: Strict team-based access control with middleware
- **Permission System**: Multi-level permission checks
- **SQL Injection Protection**: Parameterized queries via GORM
- **Input Validation**: Request validation with struct tags
- **Signed URLs**: Time-limited signed URLs for storage access
- **Composite Primary Keys**: Database-level integrity for team-scoped resources

## ⚡ Performance

- **Team-Based Caching**: In-memory cache (`tcache`) for frequently accessed data
- **Background Workers**: Async processing for video operations
- **Concurrent Processing**: Configurable limits for resource-intensive tasks
- **Database Indexing**: Optimized queries with proper indexes
- **Connection Pooling**: Database connection pool configuration

## 📊 Logging

Structured logging with custom `plogger` (slog handler):

- **Formats**:
  - `json`: Structured JSON logs for production
  - `compact`: Single-line logs with key-value pairs
  - `pretty`: Multi-line colored logs for development
- **Log Levels**: debug, info, warn, error
- **Health Check Filtering**: Skip logging for `/api/v1/health` to reduce noise

Configure via environment:
```env
LOG_FORMAT=compact
LOG_LEVEL=info
```

## 🧪 Testing

Test files are located alongside their respective packages:
- `*_test.go`: Unit tests
- Table-driven tests for comprehensive coverage
- Mock interfaces for external dependencies

Example test structure:
```go
func TestHandlerFunction(t *testing.T) {
    tests := []struct {
        name     string
        input    interface{}
        expected interface{}
    }{
        // test cases
    }
    
    for _, tt := range tests {
        t.Run(tt.name, func(t *testing.T) {
            // test logic
        })
    }
}
```

## 🚢 Production Deployment

### Build for Production

```bash
# Build optimized binary
go build -ldflags="-s -w" -o backend .

# Optional: Compress with UPX
upx --best --lzma backend
```

### Environment Checklist

Before deploying to production:
- ✅ Set `DATABASE_URL` to production database
- ✅ Configure `STORAGE_PROVIDER` (S3 or GCS recommended)
- ✅ Set `API_BASE_URL` to production domain
- ✅ Configure `HANKO_API_URL` with production instance
- ✅ Set `LOG_FORMAT=compact` or `LOG_FORMAT=json`
- ✅ Set `LOG_LEVEL=info` (avoid debug in production)
- ✅ Configure AI service API keys if using
- ✅ Set up CORS allowed origins
- ✅ Configure transcoding provider
- ✅ Set `SUPER_ADMIN_USER_ID` if needed

### Docker Compose

Full stack deployment with docker-compose (from root directory):

```bash
docker-compose up -d --build
```

See root `docker-compose.yml` for complete service configuration.

## 📝 API Routes

Main API endpoints (see Swagger for complete documentation):

- **Auth**: `/api/v1/auth/*`
- **Users**: `/api/v1/users/*`
- **Teams**: `/api/v1/teams/*`
- **Projects**: `/api/v1/teams/:teamId/projects/*`
- **Videos**: `/api/v1/teams/:teamId/projects/:projectId/videos/*`
- **Tasks**: `/api/v1/teams/:teamId/projects/:projectId/tasks/*`
- **Share Links**: `/api/v1/teams/:teamId/sharelinks/*`
- **Public Share**: `/api/v1/share/:id/*`
- **Notifications**: `/api/v1/notifications/*`
- **Activity**: `/api/v1/activity/*`
- **Health**: `/api/v1/health`

## 🤝 Contributing

When adding new features:
1. Add models to `internal/models/`
2. Create handlers in `internal/handlers/`
3. Register routes in `internal/router/router.go`
4. Add Swagger comments to handlers
5. Write tests in `*_test.go` files
6. Run `swag init` to update API docs
7. Update this README if needed

## 📝 License

MIT License - see root LICENSE file for details.
