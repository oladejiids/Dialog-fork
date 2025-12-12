# Build stage
FROM golang:1.24-alpine AS builder

WORKDIR /app

# Install build dependencies
RUN apk add --no-cache git ca-certificates

# Copy go mod files
COPY go.mod go.sum ./

# Download dependencies
RUN go mod download

# Copy source code
COPY . .

# Build the binary
RUN CGO_ENABLED=0 GOOS=linux go build -a -installsuffix cgo -o main .

# Final stage - use Debian base for full ffmpeg support
FROM debian:bookworm-slim

# Install ca-certificates, ffmpeg, and curl for health checks
RUN apt-get update && \
    apt-get install -y --no-install-recommends \
    ca-certificates \
    ffmpeg \
    curl \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /root/

# Copy the binary from builder stage
COPY --from=builder /app/main .

# Copy env file
COPY --from=builder /app/.env ./

# Copy config files if they exist (gcp.json is optional)
COPY --from=builder /app/gcp.jso[n] ./

# Expose port 8080
EXPOSE 8080

# Run the binary
CMD ["./main"]