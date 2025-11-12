#!/usr/bin/env zsh

# Exit on error
set -e

# Get the directory where the script is located
SCRIPT_DIR="${0:A:h}"
cd "$SCRIPT_DIR"

echo "📂 Working directory: $SCRIPT_DIR"

# Remove old backend executable
if [ -f "backend" ]; then
    echo "🗑️  Removing old backend executable..."
    rm -f backend
fi

# Build without debug symbols, CGO needed for go-sqlite3
echo "🔨 Building backend without debug symbols..."
CGO_ENABLED=1 GOOS=linux GOARCH=amd64 go build -ldflags="-s -w" -trimpath -o backend .

if [ ! -f "backend" ]; then
    echo "❌ Build failed - backend executable not found"
    exit 1
fi

# Show size before compression
SIZE_BEFORE=$(du -h backend | cut -f1)
echo "📦 Binary size before compression: $SIZE_BEFORE"

# Compress with UPX
echo "🗜️  Compressing with UPX..."
if command -v upx &> /dev/null; then
    upx --best --lzma backend
    SIZE_AFTER=$(du -h backend | cut -f1)
    echo "✨ Binary size after compression: $SIZE_AFTER"
else
    echo "⚠️  UPX not found, skipping compression"
    echo "   Install with: brew install upx (macOS) or sudo apt install upx (Linux)"
fi

# Upload to GCP instance
echo "☁️  Uploading to GCP instance..."
gcloud compute scp --tunnel-through-iap ./backend ascents-dialog:/home/luigipizzolito/backend/backend

echo "✅ Build and upload complete!"
