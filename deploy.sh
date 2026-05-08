#!/bin/bash

# ============================================
# Ascents Dialog - Unified GCP Deployment Script
# ============================================
# This script builds and deploys the application to a GCP VM instance
# using Docker Compose. Works on both Mac and Linux.
# Auto-detects the operating system and applies appropriate settings.

set -e  # Exit on any error

# ============================================
# CONFIGURATION
# ============================================

# IAP Tunneling Configuration
# Set to "true" to use IAP tunneling for gcloud commands (--tunnel-through-iap)
# Set to "false" to connect directly without IAP tunneling
# Can be overridden via environment variable: USE_IAP_TUNNEL=false ./deploy.sh
USE_IAP_TUNNEL="${USE_IAP_TUNNEL:-false}"

# Default configuration (can be overridden by args)
VM_INSTANCE="${VM_INSTANCE:-dialog-vm}"
VM_ZONE="${VM_ZONE:-us-central1-a}"
DEPLOY_DIR="/opt/dialog"
FORCE_OS=""  # Can be set via --os flag
STOP_AFTER=""  # Control for step-by-step execution
WITH_ENV=false  # Whether to deploy .env.prod files

# Discord deploy notifications — defaults are baked in for convenience.
# If DISCORD_DEPLOY_WEBHOOK is exported in the environment, that value wins
# (rotation only requires updating the env var, not editing this file).
# The webhook URL is a credential: anyone who can read this script can
# post to the configured channel. If that's a problem, unset the default
# below and set DISCORD_DEPLOY_WEBHOOK only in the deploy environment.
: "${DISCORD_DEPLOY_WEBHOOK:=https://discord.com/api/webhooks/1501723051958730914/rM3TfWhqj6vlvOp0s-lcel9zWMKUdiD4wkpgu0MdNXM4oyGY-egsJ4QYmrZ0OpuZ0Z5Y}"
: "${DISCORD_DEPLOY_PING_ROLES:=672134676756037662,672135599414575139}"
export DISCORD_DEPLOY_WEBHOOK DISCORD_DEPLOY_PING_ROLES

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

# ============================================
# FUNCTIONS
# ============================================

log_info() {
    echo -e "${GREEN}[INFO]${NC} $1"
}

log_warn() {
    echo -e "${YELLOW}[WARN]${NC} $1"
}

log_error() {
    echo -e "${RED}[ERROR]${NC} $1"
}

# notify_discord posts a message to a Discord channel via webhook.
#
# Reads:
#   DISCORD_DEPLOY_WEBHOOK     — the channel webhook URL (required to fire)
#   DISCORD_DEPLOY_PING_ROLES  — optional comma-separated Discord role IDs.
#                                When set, each ID is prepended to the
#                                message as `<@&ROLE_ID>` and the payload's
#                                `allowed_mentions.roles` is restricted to
#                                that exact list — defends against the
#                                webhook getting abused for @everyone
#                                pings if a message body ever included one.
#
# Messages must avoid embedded `"` and `\` (we control the call sites).
notify_discord() {
    local message="$1"
    if [ -z "$DISCORD_DEPLOY_WEBHOOK" ]; then
        return 0
    fi
    if ! command -v curl &> /dev/null; then
        log_warn "curl not found; skipping Discord notification"
        return 0
    fi

    # Build the role-mention prefix and JSON role-id list.
    local mentions=""
    local roles_json="[]"
    if [ -n "$DISCORD_DEPLOY_PING_ROLES" ]; then
        local IFS_BACKUP="$IFS"
        IFS=','
        local role_id
        local first=1
        roles_json=""
        for role_id in $DISCORD_DEPLOY_PING_ROLES; do
            # Trim whitespace per id.
            role_id="${role_id#"${role_id%%[![:space:]]*}"}"
            role_id="${role_id%"${role_id##*[![:space:]]}"}"
            if [ -z "$role_id" ]; then
                continue
            fi
            mentions+="<@&${role_id}> "
            if [ "$first" -eq 1 ]; then
                roles_json="\"${role_id}\""
                first=0
            else
                roles_json+=",\"${role_id}\""
            fi
        done
        IFS="$IFS_BACKUP"
        roles_json="[${roles_json}]"
    fi

    local body
    if [ -n "$mentions" ]; then
        body="${mentions}${message}"
    else
        body="$message"
    fi

    local payload="{\"content\":\"${body}\",\"allowed_mentions\":{\"parse\":[],\"roles\":${roles_json}}}"

    # Write the payload to a temp file and POST with --data-binary @file.
    # Passing the JSON inline via `-d "$payload"` corrupts non-ASCII bytes
    # (emoji + em-dash) on some curl builds — notably curl-on-Windows
    # under Git Bash — so Discord rejects the body as invalid JSON. Going
    # via a file preserves the raw UTF-8 bytes regardless of host.
    local tmp_payload
    tmp_payload="$(mktemp 2>/dev/null || mktemp -t discord-deploy-payload)"
    printf '%s' "$payload" > "$tmp_payload"

    if ! curl -fsS -X POST -H "Content-Type: application/json; charset=utf-8" \
        --data-binary "@${tmp_payload}" \
        "$DISCORD_DEPLOY_WEBHOOK" >/dev/null 2>&1; then
        log_warn "Discord notification failed (non-fatal)"
    fi
    rm -f "$tmp_payload"
}

detect_os() {
    if [ -n "$FORCE_OS" ]; then
        echo "$FORCE_OS"
    else
        case "$(uname -s)" in
            Darwin)
                echo "mac"
                ;;
            Linux)
                echo "linux"
                ;;
            *)
                log_warn "Unknown OS detected: $(uname -s). Defaulting to Linux behavior."
                echo "linux"
                ;;
        esac
    fi
}

check_prerequisites() {
    local os_type=$(detect_os)
    log_info "Checking prerequisites (detected OS: $os_type)..."
    
    if ! command -v gcloud &> /dev/null; then
        if [ "$os_type" = "mac" ]; then
            log_error "gcloud CLI not found. Please install it first (e.g., brew install --cask google-cloud-sdk)."
        else
            log_error "gcloud CLI not found. Please install it first."
        fi
        exit 1
    fi
    
    if ! command -v tar &> /dev/null; then
        log_error "tar not found. Please install it first."
        exit 1
    fi
    
    log_info "Prerequisites check passed."
}

create_tarball() {
    local os_type=$(detect_os)
    log_info "Creating deployment tarball..." >&2

    # Create a temporary directory for the tarball
    TEMP_DIR=$(mktemp -d)
    TARBALL="$TEMP_DIR/dialog-deploy.tar.gz"

    # If --with-env, prepare .env.prod files as .env in a staging dir
    local env_staging=""
    if [ "$WITH_ENV" = true ]; then
        env_staging="$TEMP_DIR/env-staging"
        mkdir -p "$env_staging"

        # Copy .env.prod files as .env into staging
        local missing_envs=()
        if [ -f .env.prod ]; then
            cp .env.prod "$env_staging/root.env"
        else
            missing_envs+=("root .env.prod")
        fi
        if [ -f backend/.env.prod ]; then
            cp backend/.env.prod "$env_staging/backend.env"
        else
            missing_envs+=("backend/.env.prod")
        fi
        if [ -f frontend/.env.prod ]; then
            cp frontend/.env.prod "$env_staging/frontend.env"
        else
            missing_envs+=("frontend/.env.prod")
        fi
        if [ -f transcription-agent/.env.prod ]; then
            cp transcription-agent/.env.prod "$env_staging/transcription-agent.env"
        else
            missing_envs+=("transcription-agent/.env.prod")
        fi
        if [ -f agent-service/.env.prod ]; then
            cp agent-service/.env.prod "$env_staging/agent-service.env"
        else
            log_warn "agent-service/.env.prod not found, skipping" >&2
        fi

        if [ ${#missing_envs[@]} -gt 0 ]; then
            log_error "Missing .env.prod files: ${missing_envs[*]}"
            log_error "Run with --with-env only after creating .env.prod files."
            log_error "To pull from VM: gcloud compute scp ${VM_INSTANCE}:/opt/dialog/.env .env.prod --zone=${VM_ZONE}"
            exit 1
        fi

        log_info "Including .env.prod files in deployment" >&2
    else
        log_info "Skipping .env files (use --with-env to include .env.prod files)" >&2
    fi

    # Build tar command with OS-specific settings
    # Create uncompressed first so we can append env files if needed
    local TAR_UNCOMPRESSED="${TARBALL%.gz}"
    local tar_cmd="tar -cf \"$TAR_UNCOMPRESSED\""

    # On Mac, use COPYFILE_DISABLE to prevent macOS metadata files (._ files)
    # which can cause issues when extracted on Linux
    if [ "$os_type" = "mac" ]; then
        tar_cmd="COPYFILE_DISABLE=1 tar -cf \"$TAR_UNCOMPRESSED\""
        log_info "Using Mac-specific tar settings (COPYFILE_DISABLE=1)" >&2
    fi

    # Create tarball excluding unnecessary files
    # .env files are always excluded from source dirs — only deployed via --with-env
    eval $tar_cmd \
        --exclude='node_modules' \
        --exclude='backend/backend' \
        --exclude='backend/*.upx' \
        --exclude='backend/data' \
        --exclude='backend/logs' \
        --exclude='.git' \
        --exclude='.gitignore' \
        --exclude='*.log' \
        --exclude='*.dump' \
        --exclude='release.tar.gz' \
        --exclude='frontend/dist' \
        --exclude='frontend/.vite' \
        --exclude='*.tmp' \
        --exclude='*.swp' \
        --exclude='.DS_Store' \
        --exclude='__pycache__' \
        --exclude='.pytest_cache' \
        --exclude='venv' \
        --exclude='.env' \
        --exclude='.env.local' \
        --exclude='.env.prod' \
        --exclude='.env.vm' \
        --exclude='gcp.env' \
        --exclude='.coso' \
        -C . \
        backend \
        frontend \
        nginx \
        livekit \
        transcription-agent \
        agent-service \
        docker-compose.yml \
        .env.example \
        README.md \
        Makefile

    # If --with-env, append the .env.prod files (renamed to .env) into the tarball
    if [ "$WITH_ENV" = true ] && [ -n "$env_staging" ]; then
        if [ -f "$env_staging/root.env" ]; then
            cp "$env_staging/root.env" "$env_staging/.env"
            tar -rf "$TAR_UNCOMPRESSED" -C "$env_staging" .env
            rm "$env_staging/.env"
        fi
        for svc in backend frontend transcription-agent agent-service; do
            if [ -f "$env_staging/${svc}.env" ]; then
                mkdir -p "$env_staging/$svc"
                cp "$env_staging/${svc}.env" "$env_staging/$svc/.env"
                tar -rf "$TAR_UNCOMPRESSED" -C "$env_staging" "$svc/.env"
            fi
        done
    fi

    # Compress the tarball
    gzip -f "$TAR_UNCOMPRESSED"

    log_info "Tarball created: $TARBALL ($(du -h $TARBALL | cut -f1))" >&2
    echo "$TARBALL"
}

transfer_files() {
    local tarball=$1
    log_info "Transferring files to VM: $VM_INSTANCE..."
    
    # Build IAP tunnel flag if enabled
    local iap_flag=""
    if [ "$USE_IAP_TUNNEL" = "true" ]; then
        iap_flag="--tunnel-through-iap"
        log_info "Using IAP tunneling for file transfer"
    fi
    
    # Transfer tarball to VM (includes .env and livekit/update_ip.sh)
    gcloud compute scp "$tarball" \
        "${VM_INSTANCE}:/tmp/dialog-deploy.tar.gz" \
        --zone="$VM_ZONE" \
        --compress \
        $iap_flag
    
    log_info "Files transferred successfully."
}

deploy_on_vm() {
    log_info "Deploying on VM..."
    
    # Build IAP tunnel flag if enabled
    local iap_flag=""
    if [ "$USE_IAP_TUNNEL" = "true" ]; then
        iap_flag="--tunnel-through-iap"
        log_info "Using IAP tunneling for SSH connection"
    fi

    # Fix permissionns
    gcloud compute ssh "$VM_INSTANCE" --zone="$VM_ZONE" $iap_flag --command="
        sudo setfacl -R -m u:luigipizzolito:rwx /opt/dialog/
        sudo setfacl -R -m u:francis:rwx /opt/dialog/
    "
    
    # Execute deployment commands on VM
    gcloud compute ssh "$VM_INSTANCE" --zone="$VM_ZONE" $iap_flag --command="
        set -e
        
        echo '=== Creating deployment directory ==='
        sudo mkdir -p $DEPLOY_DIR
        sudo chown \$(whoami):\$(whoami) $DEPLOY_DIR
        
        echo '=== Extracting files ==='
        cd $DEPLOY_DIR
        sudo tar -xzf /tmp/dialog-deploy.tar.gz --overwrite --no-same-owner --no-same-permissions
        sudo chown -R \$(whoami):\$(whoami) $DEPLOY_DIR
        rm /tmp/dialog-deploy.tar.gz
        
        echo '=== Files extracted ==='
        
        echo '=== Checking Docker installation ==='
        if ! command -v docker &> /dev/null; then
            echo 'Docker not found. Installing Docker...'
            curl -fsSL https://get.docker.com -o get-docker.sh
            sudo sh get-docker.sh
            sudo usermod -aG docker \$(whoami)
            rm get-docker.sh
            echo 'Docker installed. You may need to log out and back in.'
        fi
        
        echo '=== Checking Docker Compose installation ==='
        if ! command -v docker-compose &> /dev/null && ! docker compose version &> /dev/null; then
            echo 'Docker Compose not found. Installing...'
            sudo curl -L \"https://github.com/docker/compose/releases/latest/download/docker-compose-\$(uname -s)-\$(uname -m)\" -o /usr/local/bin/docker-compose
            sudo chmod +x /usr/local/bin/docker-compose
        fi
        
        echo '=== Creating required directories ==='
        mkdir -p $DEPLOY_DIR/livekit/caddy_data
        mkdir -p $DEPLOY_DIR/backend/logs
        mkdir -p $DEPLOY_DIR/nginx/logs
        
        echo '=== Setting up cleanup script ==='
        chmod +x $DEPLOY_DIR/backend/scripts/cleanup-tmp.sh
        sudo cp $DEPLOY_DIR/backend/scripts/cleanup-tmp.sh /usr/local/bin/cleanup-tmp.sh
        
        echo '=== Installing hourly cron job for /tmp cleanup ==='
        # Check if cron job already exists
        if ! sudo crontab -l 2>/dev/null | grep -q 'cleanup-tmp.sh'; then
            # Use heredoc to safely pass cron line without expansion
            (sudo crontab -l 2>/dev/null || true; cat << 'CRONEOF'
0 * * * * /usr/local/bin/cleanup-tmp.sh >> /var/log/cleanup-tmp.log 2>&1
CRONEOF
) | sudo crontab -
            echo 'Cron job installed successfully'
        else
            echo 'Cron job already exists, skipping installation'
        fi
        
        echo '=== Stopping existing containers ==='
        sudo docker compose down || true
        
        echo '=== Fixing Windows line endings (CRLF -> LF) ==='
        find $DEPLOY_DIR -name '*.sh' -exec sed -i 's/\r$//' {} +
        find $DEPLOY_DIR -name 'Makefile' -exec sed -i 's/\r$//' {} +
        find $DEPLOY_DIR -name 'Dockerfile' -exec sed -i 's/\r$//' {} +
        find $DEPLOY_DIR -name '.env' -exec sed -i 's/\r$//' {} +

        echo '=== Substituting environment variables in LiveKit configs ==='
        if [ -f $DEPLOY_DIR/livekit/substitute_env.sh ]; then
            cd $DEPLOY_DIR
            chmod +x livekit/substitute_env.sh
            ./livekit/substitute_env.sh
        else
            echo 'WARNING: substitute_env.sh not found, skipping env substitution'
        fi
        
        echo '=== Updating TURN server IP in caddy.yaml ==='
        if [ -f $DEPLOY_DIR/livekit/update_ip.sh ]; then
            cd $DEPLOY_DIR
            chmod +x livekit/update_ip.sh
            ./livekit/update_ip.sh
        else
            echo 'WARNING: update_ip.sh not found in tarball, skipping IP update'
        fi
        
        echo '=== Building and starting containers ==='
        cd $DEPLOY_DIR
        # echo 'Building containers without cache...'

        sudo docker compose up -d --build

        # sudo docker compose build --no-cache
        sudo docker compose up -d
        
        echo '=== Ensuring single transcription-agent instance ==='
        # Scale transcription-agent to exactly 1 instance
        sudo docker compose up -d --scale transcription-agent=1 transcription-agent || true
        
        echo '=== Stopping any extra transcription-agent instances ==='
        # Stop any additional instances that might have been started
        sudo docker compose ps --services | grep -q transcription-agent && \
            sudo docker compose ps transcription-agent | tail -n +2 | awk '{print \$1}' | tail -n +2 | \
            xargs -r sudo docker stop 2>/dev/null || true
        
        echo '=== Checking container status ==='
        sudo docker compose ps
        
        echo '=== Verifying transcription-agent instance count ==='
        AGENT_COUNT=\$(sudo docker compose ps transcription-agent 2>/dev/null | grep -c 'Up' || echo '0')
        echo 'Found' \$AGENT_COUNT 'transcription-agent instances'
        if [ "\$AGENT_COUNT" -gt 1 ]; then
            echo 'WARNING: Multiple instances detected. Stopping extras...'
            sudo docker compose ps transcription-agent | tail -n +2 | awk '{print \$1}' | tail -n +2 | \
                head -n -\$((\$AGENT_COUNT - 1)) | xargs -r sudo docker stop 2>/dev/null || true
            echo 'Extra instances stopped'
        fi
        
        echo '=== Deployment completed successfully ==='
        echo 'Application is running at: http://\$(curl -s ifconfig.me)'
        echo 'To view logs: sudo docker compose logs -f'
    "
    
    log_info "Deployment completed!"
}

cleanup() {
    local exit_code=$?
    # If we already announced the update was starting and the deploy did not finish cleanly,
    # tell the channel — otherwise users see the "going down" message and never hear back.
    if [ "$DEPLOY_ANNOUNCED" = "true" ] && [ "$DEPLOY_SUCCEEDED" != "true" ]; then
        notify_discord "⚠️ Dialog deploy failed — service may still be down. Investigating."
    fi
    if [ -n "$TEMP_DIR" ] && [ -d "$TEMP_DIR" ]; then
        log_info "Cleaning up temporary files..."
        rm -rf "$TEMP_DIR"
    fi
    return $exit_code
}

show_usage() {
    cat << EOF
Usage: $0 [OPTIONS]

Deploy Ascents Dialog to GCP VM using Docker Compose.
Cross-platform script that works on both Mac and Linux.
Auto-detects operating system and applies appropriate settings.

Options:
    -i, --instance NAME    GCP VM instance name (default: $VM_INSTANCE)
    -z, --zone ZONE        GCP zone (default: $VM_ZONE)
    -d, --dir PATH         Deployment directory on VM (default: $DEPLOY_DIR)
    -e, --with-env         Include .env.prod files in deployment (overwrites VM .env files)
    -o, --os OS            Force OS detection (mac|linux). Auto-detected if not specified.
    -s, --stage STAGE      Stop after a specific stage (check, package, transfer)
    -h, --help             Show this help message

Stages:
    check       Run prerequisites check only
    package     Run checks and create tarball
    transfer    Run checks, packaging, and file transfer (no deployment)

Environment Variables:
    USE_IAP_TUNNEL          Set to "true" to use IAP tunneling (default: false)
    DISCORD_DEPLOY_WEBHOOK  Discord channel webhook URL. When set, the script
                            posts "going down" / "back up" / "failed" updates
                            to the channel during deployment. Leave unset to
                            disable. Notification failures never abort deploy.
    DISCORD_DEPLOY_PING_ROLES  Optional comma-separated Discord role IDs to
                            ping with each post. Each ID is rendered as
                            <@&ROLE_ID> in the message body, and the
                            webhook payload's allowed_mentions.roles is
                            restricted to that exact list (so no @everyone
                            slips through if a future message ever included
                            one).

Examples:
    $0                                     # Deploy code only (no env changes)
    $0 --with-env                          # Deploy code + .env.prod files
    $0 --instance my-vm --zone us-east1-b
    $0 --stage package                     # Only create the tarball

Env file management:
    By default, .env files on the VM are NOT touched. To update env vars:
    1. Edit the relevant .env.prod file locally (e.g., frontend/.env.prod)
    2. Run: $0 --with-env

    .env.prod files: .env.prod, backend/.env.prod, frontend/.env.prod,
                     transcription-agent/.env.prod, agent-service/.env.prod

Before running:
    1. Ensure you have gcloud CLI installed and authenticated
    2. Ensure .env.prod files exist if using --with-env

EOF
}

# ============================================
# MAIN SCRIPT
# ============================================

# Parse command line arguments
while [[ $# -gt 0 ]]; do
    case $1 in
        -i|--instance)
            VM_INSTANCE="$2"
            shift 2
            ;;
        -z|--zone)
            VM_ZONE="$2"
            shift 2
            ;;
        -d|--dir)
            DEPLOY_DIR="$2"
            shift 2
            ;;
        -o|--os)
            FORCE_OS="$2"
            if [ "$FORCE_OS" != "mac" ] && [ "$FORCE_OS" != "linux" ]; then
                log_error "Invalid OS: $FORCE_OS. Must be 'mac' or 'linux'."
                exit 1
            fi
            shift 2
            ;;
        -e|--with-env)
            WITH_ENV=true
            shift
            ;;
        -s|--stage)
            STOP_AFTER="$2"
            shift 2
            ;;
        -h|--help)
            show_usage
            exit 0
            ;;
        *)
            log_error "Unknown option: $1"
            show_usage
            exit 1
            ;;
    esac
done

# Trap cleanup on exit
trap cleanup EXIT

# Detect OS and log it
DETECTED_OS=$(detect_os)
log_info "Detected OS: $DETECTED_OS"
if [ -n "$FORCE_OS" ]; then
    log_info "Using forced OS: $FORCE_OS"
fi

log_info "Configuration:"
log_info "  Instance: $VM_INSTANCE ($VM_ZONE)"
log_info "  Target:   $DEPLOY_DIR"
log_info "  IAP Tunnel: $USE_IAP_TUNNEL"
log_info "  Deploy env: $WITH_ENV"
if [ -n "$STOP_AFTER" ]; then
    log_info "  Stage:    Stop after '$STOP_AFTER'"
fi

# Run deployment steps
check_prerequisites
if [ "$STOP_AFTER" == "check" ]; then
    log_info "Stage 'check' completed. Exiting."
    exit 0
fi

TARBALL=$(create_tarball)
if [ "$STOP_AFTER" == "package" ]; then
    log_info "Stage 'package' completed."
    log_info "Tarball available at: $TARBALL"
    # Prevent cleanup of the file we just said is available
    TEMP_DIR=""
    exit 0
fi

transfer_files "$TARBALL"
if [ "$STOP_AFTER" == "transfer" ]; then
    log_info "Stage 'transfer' completed. Files uploaded to VM."
    exit 0
fi

notify_discord "🚧 Dialog is going through an update — service may be briefly unavailable."
DEPLOY_ANNOUNCED=true

deploy_on_vm

DEPLOY_SUCCEEDED=true
notify_discord "✅ Dialog update complete — service is back online."

log_info "=========================================="
log_info "Deployment completed successfully!"
log_info "=========================================="
log_info ""
log_info "Next steps:"
log_info "1. SSH to VM: gcloud compute ssh $VM_INSTANCE --zone=$VM_ZONE"
log_info "2. Check logs: cd $DEPLOY_DIR && sudo docker compose logs -f"
log_info ""
if [ "$WITH_ENV" = false ]; then
    log_info "Note: .env files were NOT deployed. Use --with-env to include .env.prod files."
fi
