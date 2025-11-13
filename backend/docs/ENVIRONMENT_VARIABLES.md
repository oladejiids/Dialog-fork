# Environment Variables Reference

## Quick Summary

This document lists all environment variables used by the Ascents Dialog backend, organized by category.

## 🚨 New Variables Added for Memory Leak Fixes

| Variable | Default | Purpose | Added |
|----------|---------|---------|-------|
| `MAX_CONCURRENT_VIDEO_PROCESSING` | `3` | Limit concurrent video processing to prevent OOM | ✅ 2025-11-13 |
| `GOMEMLIMIT` | _(none)_ | Go runtime soft memory limit (e.g., `6GiB`) | 📝 Recommended |

## 📋 Complete Variable List

### Server Configuration

| Variable | Type | Default | Description |
|----------|------|---------|-------------|
| `PORT` | string | `8080` | HTTP server port |
| `API_BASE_URL` | string | `/api/v1/` | Base URL for API (used in response links) |
| `CORS_ORIGINS` | string | _(none)_ | Comma-separated allowed CORS origins |

### Logging

| Variable | Type | Default | Description |
|----------|------|---------|-------------|
| `LOG_FORMAT` | enum | `pretty` | Log format: `pretty` or `json` |
| `LOG_LEVEL` | enum | `info` | Log level: `debug`, `info`, `warn`, `error` |

### Database

| Variable | Type | Default | Description |
|----------|------|---------|-------------|
| `DATABASE_URL` | string | `sqlite://data/app.db` | Database connection string |

**Note:** Connection pool settings are now **hardcoded** in `internal/db/db.go`:
- `SetMaxOpenConns(25)` - Maximum 25 concurrent connections
- `SetMaxIdleConns(5)` - Keep 5 idle connections
- `SetConnMaxLifetime(5m)` - Connection lifetime
- `SetConnMaxIdleTime(1m)` - Idle connection timeout

### Authentication

| Variable | Type | Default | Description |
|----------|------|---------|-------------|
| `HANKO_API_URL` | string | _(required)_ | Hanko authentication service URL |
| `SUPER_ADMIN_USER_ID` | string | _(none)_ | User ID with full admin access to all projects |

### Storage Configuration

| Variable | Type | Default | Description |
|----------|------|---------|-------------|
| `STORAGE_PROVIDER` | enum | `local` | Storage backend: `local`, `s3`, or `gcp` |

#### Local Storage (`STORAGE_PROVIDER=local`)

| Variable | Type | Default | Description |
|----------|------|---------|-------------|
| `LOCAL_STORAGE_DIR` | string | `./data/storage` | Local filesystem storage directory |
| `STORAGE_LOCAL_ROOT` | string | _(fallback)_ | Alternative to `LOCAL_STORAGE_DIR` |

#### AWS S3 / S3-Compatible (`STORAGE_PROVIDER=s3`)

| Variable | Type | Default | Description |
|----------|------|---------|-------------|
| `S3_BUCKET` | string | _(required)_ | S3 bucket name |
| `S3_ENDPOINT` | string | `https://s3.amazonaws.com` | S3 endpoint URL |
| `S3_ACCESS_KEY_ID` | string | _(required)_ | AWS access key ID |
| `S3_SECRET_ACCESS_KEY` | string | _(required)_ | AWS secret access key |
| `S3_REGION` | string | `us-east-1` | AWS region |
| `S3_FORCE_PATH_STYLE` | boolean | `false` | Use path-style URLs (needed for MinIO) |

#### Google Cloud Storage (`STORAGE_PROVIDER=gcp`)

| Variable | Type | Default | Description |
|----------|------|---------|-------------|
| `GCP_BUCKET` | string | _(required)_ | GCP bucket name |
| `GCP_CREDENTIALS_FILE` | string | _(required)_ | Path to service account JSON key |
| `GOOGLE_APPLICATION_CREDENTIALS` | string | _(fallback)_ | Alternative to `GCP_CREDENTIALS_FILE` |

### Video Processing - Concurrency ⚠️ CRITICAL

| Variable | Type | Default | Description |
|----------|------|---------|-------------|
| `MAX_CONCURRENT_VIDEO_PROCESSING` | integer | `3` | **NEW** Maximum concurrent video processing jobs |
| `VIDEO_WORKER_SKIP_INFO` | boolean | `false` | Skip FFmpeg processing (for testing) |

**Memory Impact:**
- Default `3`: ~1.5-2.5GB max (safe for 8GB RAM)
- Value `5`: ~2.5-3.5GB max (safe for 16GB RAM)
- Value `10`: ~5-7GB max (safe for 32GB RAM)

### Video Processing - Transcription

| Variable | Type | Default | Description |
|----------|------|---------|-------------|
| `TRANSCRIPT_PROVIDER` | enum | `openai` | Transcript provider: `openai` or `google` |
| `OPENAI_API_KEY` | string | _(required for OpenAI)_ | OpenAI API key for Whisper |
| `GOOGLE_APPLICATION_CREDENTIALS` | string | _(required for Google)_ | Path to Google credentials JSON |
| `GOOGLE_STT_BUCKET` | string | _(falls back to `S3_BUCKET`)_ | Temporary bucket for Google STT |

### Video Processing - Summarization

| Variable | Type | Default | Description |
|----------|------|---------|-------------|
| `SUMMARY_PROVIDER` | enum | `openai` | Summary provider (only `openai` supported) |
| `SUMMARY_MODEL` | string | `gpt-4o-mini` | OpenAI model: `gpt-4o-mini`, `gpt-4o`, `gpt-4-turbo` |

### Video Recovery Service (Auto-Configured)

**These values are hardcoded** in `internal/workers/video_recovery.go`:

| Setting | Value | Location | Description |
|---------|-------|----------|-------------|
| Scan interval | `2 hours` | Line 30 | How often to scan for stuck videos |
| Stuck threshold | `30 minutes` | Line 91 | Videos in "processing" >30min are stuck |
| Failed threshold | `5 minutes` | Line 115 | Videos without thumbnail >5min are failed |

**No environment variables needed** - these are compile-time constants. To customize, edit the source file.

### Thumbnail Cache 🖼️

| Variable | Type | Default | Description |
|----------|------|---------|-------------|
| `THUMBNAIL_CACHE_MAX_BYTES` | integer | `33554432` | Max cache size in bytes (32MB default) |
| `THUMBNAIL_CACHE_TTL` | duration | `5m` | Cache entry time-to-live |
| `THUMBNAIL_CACHE_CONTROL` | string | `public, max-age=300` | HTTP Cache-Control header |

**Recommendations:**
- Low traffic: 32MB (default)
- Medium traffic: 64MB (`67108864`)
- High traffic: 128MB (`134217728`)

### Quota Limits 📊

| Variable | Type | Default | Description |
|----------|------|---------|-------------|
| `STORAGE_BYTES_LIMIT` | integer | `10737418240` | Max storage per team (10GB default) |
| `VIDEOS_LIMIT` | integer | `1000` | Max videos per team |

### Go Runtime (Memory Management) 🧠

| Variable | Type | Default | Description |
|----------|------|---------|-------------|
| `GOMEMLIMIT` | string | _(none)_ | **RECOMMENDED** Soft memory limit (e.g., `6GiB`) |
| `GOGC` | integer | `100` | GC target percentage (lower = more aggressive GC) |

**Recommendations:**
- 8GB RAM: `GOMEMLIMIT=6GiB`
- 16GB RAM: `GOMEMLIMIT=14GiB`
- 32GB RAM: `GOMEMLIMIT=28GiB`

### Development / Testing 🧪

| Variable | Type | Default | Description |
|----------|------|---------|-------------|
| `TEST_HANKO_TOKEN` | string | _(none)_ | Authentication token for integration tests |

## 🔍 Memory Monitoring (No Config Needed)

pprof endpoints are automatically enabled at `/debug/pprof/` via `import _ "net/http/pprof"` in `main.go`.

**Usage:**
```bash
# Heap profile
go tool pprof http://localhost:8080/debug/pprof/heap

# Goroutine count
curl http://localhost:8080/debug/pprof/goroutine?debug=1 | head -20

# CPU profile (30 seconds)
go tool pprof http://localhost:8080/debug/pprof/profile?seconds=30

# Memory allocations
go tool pprof http://localhost:8080/debug/pprof/allocs

# Interactive web UI
go tool pprof -http=:8081 http://localhost:8080/debug/pprof/heap

# Monitoring script
./monitor.sh 300  # Monitor for 5 minutes
```

## 📝 Migration from Old .env

If you have an existing `.env` file, add these new variables:

```bash
# CRITICAL: Add these to prevent OOM-kills
MAX_CONCURRENT_VIDEO_PROCESSING=3
GOMEMLIMIT=6GiB

# OPTIONAL: Adjust thumbnail cache if needed
THUMBNAIL_CACHE_MAX_BYTES=33554432
THUMBNAIL_CACHE_TTL=5m
```

All other variables remain the same. The database connection pool is now automatically configured in code (no env vars needed).

## ✅ Production Deployment Checklist

**Required:**
- ✓ `DATABASE_URL` → PostgreSQL connection string
- ✓ `HANKO_API_URL` → Authentication service
- ✓ `STORAGE_PROVIDER` + credentials → File storage
- ✓ `OPENAI_API_KEY` → If using transcription
- ✓ `MAX_CONCURRENT_VIDEO_PROCESSING` → Based on RAM
- ✓ `GOMEMLIMIT` → ~75% of available RAM
- ✓ `LOG_FORMAT=json` → Production logging
- ✓ `LOG_LEVEL=info` → Appropriate log level
- ✓ `CORS_ORIGINS` → Specific allowed domains
- ✓ `API_BASE_URL` → Public API URL

**Recommended:**
- ✓ Increase `THUMBNAIL_CACHE_MAX_BYTES` for high traffic
- ✓ Adjust `STORAGE_BYTES_LIMIT` and `VIDEOS_LIMIT` per needs
- ✓ Set up monitoring for `/debug/pprof/heap`
- ✓ Monitor memory: `watch -n 1 'ps aux | grep backend'`
- ✓ Check OOM kills: `dmesg | grep -i oom`

## 📚 See Also

- `.env.example` - Template with all variables and comments
- `docs/QUICKSTART-MEMORY-FIX.md` - Quick deployment guide
- `docs/MEMORY_LEAK_FIXES.md` - Detailed implementation guide
- `.env.memory-optimized.example` - Memory-focused configuration reference
