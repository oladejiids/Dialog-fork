#!/bin/bash

# ============================================
# Ascents Dialog - Mac -> GCP Deployment Script
# ============================================
# This script builds and deploys the application to a GCP VM instance
# using Docker Compose. It is intended to be run from a MacOS local machine.
# The logic is identical to deploy.sh but maintained separately for MacOS users.

set -e  # Exit on any error

# ============================================
# CONFIGURATION
# ============================================

# GCP VM configuration
VM_INSTANCE="ascents-dialog"
VM_ZONE="us-central1-a"
DEPLOY_DIR="/opt/dialog"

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

check_prerequisites() {
    log_info "Checking prerequisites..."
    
    if ! command -v gcloud &> /dev/null; then
        log_error "gcloud CLI not found. Please install it first (e.g., brew install --cask google-cloud-sdk)."
        exit 1
    fi
    
    # Mac usually has 'tar' installed by default (bsdtar), which works fine.
    if ! command -v tar &> /dev/null; then
        log_error "tar not found. Please install it first."
        exit 1
    fi
    
    log_info "Prerequisites check passed."
}

create_tarball() {
    log_info "Creating deployment tarball..." >&2
    
    if [ ! -f .env ]; then
        log_error ".env file not found! Please create one before deploying."
        exit 1
    fi
    
    # Create a temporary directory for the tarball
    TEMP_DIR=$(mktemp -d)
    TARBALL="$TEMP_DIR/ascents-dialog-deploy.tar.gz"
    
    # Create tarball excluding unnecessary files
    # NOTE: .env files are INCLUDED for production deployment
    # COPYFILE_DISABLE=1 prevents exclusion of macOS metadata (._ files) which cause issues on Linux
    COPYFILE_DISABLE=1 tar -czf "$TARBALL" \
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
        --exclude='.env.local' \
        --exclude='.env.prod' \
        --exclude='gcp.env' \
        --exclude='.coso' \
        -C . \
        backend \
        frontend \
        nginx \
        livekit \
        docker-compose.yml \
        .env \
        .env.example \
        README.md
    
    log_info "Tarball created: $TARBALL ($(du -h $TARBALL | cut -f1))" >&2
    echo "$TARBALL"
}

transfer_files() {
    local tarball=$1
    log_info "Transferring files to VM: $VM_INSTANCE..."
    
    # Transfer tarball to VM (includes .env and livekit/update_ip.sh)
    gcloud compute scp "$tarball" \
        "${VM_INSTANCE}:/tmp/ascents-dialog-deploy.tar.gz" \
        --zone="$VM_ZONE" \
        --compress
    
    log_info "Files transferred successfully."
}

deploy_on_vm() {
    log_info "Deploying on VM..."
    
    # Execute deployment commands on VM
    # The remote VM is Linux, so standard Linux commands apply there.
    gcloud compute ssh "$VM_INSTANCE" --zone="$VM_ZONE" --command="
        set -e
        
        echo '=== Creating deployment directory ==='
        sudo mkdir -p $DEPLOY_DIR
        sudo chown -R \$(whoami):\$(whoami) $DEPLOY_DIR
        
        echo '=== Extracting files ==='
        cd $DEPLOY_DIR
        tar -xzf /tmp/ascents-dialog-deploy.tar.gz
        rm /tmp/ascents-dialog-deploy.tar.gz
        
        echo '=== Production .env file extracted from tarball ==='
        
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
        
        echo '=== Stopping existing containers ==='
        sudo docker compose down || true
        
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
        sudo docker compose up -d --build
        
        echo '=== Checking container status ==='
        sudo docker compose ps
        
        echo '=== Deployment completed successfully ==='
        echo 'Application is running at: http://\$(curl -s ifconfig.me)'
        echo 'To view logs: sudo docker compose logs -f'
    "
    
    log_info "Deployment completed!"
}

cleanup() {
    if [ -n "$TEMP_DIR" ] && [ -d "$TEMP_DIR" ]; then
        log_info "Cleaning up temporary files..."
        rm -rf "$TEMP_DIR"
    fi
}

# Default configuration
VM_INSTANCE="ascents-dialog"
VM_ZONE="us-central1-a"
DEPLOY_DIR="/opt/dialog"
STOP_AFTER=""  # Control for step-by-step execution

# ... (colors)

# ... (functions)

show_usage() {
    cat << EOF
Usage: $0 [OPTIONS]

Deploy Ascents Dialog to GCP VM using Docker Compose (Run from Mac).
Enhanced with step-by-step verification stages.

Options:
    -i, --instance NAME    GCP VM instance name (default: $VM_INSTANCE)
    -z, --zone ZONE        GCP zone (default: $VM_ZONE)
    -d, --dir PATH         Deployment directory on VM (default: $DEPLOY_DIR)
    -s, --stage STAGE      Stop after a specific stage (check, package, transfer)
    -h, --help             Show this help message

Stages:
    check       Run prerequisites check only
    package     Run checks and create tarball
    transfer    Run checks, packaging, and file transfer (no deployment)

Example:
    $0 --stage package     # Only create the tarball
    $0 --instance my-vm    # Full deployment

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

log_info "Configuration:"
log_info "  Instance: $VM_INSTANCE ($VM_ZONE)"
log_info "  Target:   $DEPLOY_DIR"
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

deploy_on_vm

log_info "=========================================="
log_info "Deployment completed successfully!"
log_info "=========================================="
log_info ""
log_info "Next steps:"
log_info "1. SSH to VM: gcloud compute ssh $VM_INSTANCE --zone=$VM_ZONE"
log_info "2. Check logs: cd $DEPLOY_DIR && docker compose logs -f"
log_info "3. Configure .env file if using .env.example"
log_info ""
log_warn "Remember to configure your firewall rules to allow HTTP/HTTPS traffic!"
