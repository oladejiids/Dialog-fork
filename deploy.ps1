# Ascents Dialog - Unified GCP Deployment Script for Windows
# =========================================================
# This script builds and deploys the application to a GCP VM instance
# using Docker Compose. Works native on Windows.

param (
    [string]$Instance = "ascents-dialog",
    [string]$Zone = "us-central1-a",
    [string]$DeployDir = "/opt/dialog",
    [string]$Stage = "", # Options: check, package, transfer
    [switch]$Help
)

# Stop on errors
$ErrorActionPreference = "Stop"

if ($Help) {
    Write-Host "Usage: .\deploy.ps1 [OPTIONS]"
    Write-Host ""
    Write-Host "Options:"
    Write-Host "  -Instance NAME    GCP VM instance name (default: ascents-dialog)"
    Write-Host "  -Zone ZONE        GCP zone (default: us-central1-a)"
    Write-Host "  -DeployDir PATH   Deployment directory on VM (default: /opt/dialog)"
    Write-Host "  -Stage STAGE      Stop after a specific stage (check, package, transfer)"
    Write-Host "  -Help             Show this help message"
    Write-Host ""
    Write-Host "Environment Variables:"
    Write-Host "  USE_IAP_TUNNEL    Set to 'true' to use IAP tunneling (default: false)"
    exit 0
}

# IAP Tunneling Configuration
$UseIapTunnel = if ($env:USE_IAP_TUNNEL) { $env:USE_IAP_TUNNEL } else { "false" }

# ============================================
# HELPER FUNCTIONS
# ============================================

function Log-Info ($Message) {
    Write-Host "[INFO] $Message" -ForegroundColor Green
}

function Log-Warn ($Message) {
    Write-Host "[WARN] $Message" -ForegroundColor Yellow
}

function Log-Error ($Message) {
    Write-Host "[ERROR] $Message" -ForegroundColor Red
}

function New-TemporaryDirectory {
    $parent = [System.IO.Path]::GetTempPath()
    $name = [System.Guid]::NewGuid().ToString()
    $path = Join-Path $parent $name
    New-Item -ItemType Directory -Path $path | Out-Null
    return $path
}

# ============================================
# DEPLOYMENT STEPS
# ============================================

function Check-Prerequisites {
    Log-Info "Checking prerequisites..."
    
    if (-not (Get-Command gcloud -ErrorAction SilentlyContinue)) {
        Log-Error "gcloud CLI not found. Please install it first."
        exit 1
    }
    
    if (-not (Get-Command tar -ErrorAction SilentlyContinue)) {
        Log-Error "tar not found. Please install it first."
        exit 1
    }
    
    Log-Info "Prerequisites check passed."
}

function Create-Tarball {
    Log-Info "Creating deployment tarball..."
    
    if (-not (Test-Path .env)) {
        Log-Error ".env file not found! Please create one before deploying."
        exit 1
    }
    
    $global:TEMP_DIR = New-TemporaryDirectory
    $global:TARBALL_FILE = Join-Path $global:TEMP_DIR "ascents-dialog-deploy.tar.gz"
    
    # Exclude patterns mirroring deploy.sh
    $excludes = @(
        "node_modules", "backend/backend", "backend/*.upx", "backend/data", 
        "backend/logs", ".git", ".gitignore", "*.log", "*.dump", 
        "release.tar.gz", "frontend/dist", "frontend/.vite", "*.tmp", 
        "*.swp", ".DS_Store", "__pycache__", ".pytest_cache", 
        ".env.local", ".env.prod", "gcp.env", ".coso"
    )
    
    $tar_cmd = "tar -czf `"$global:TARBALL_FILE`""
    foreach ($ex in $excludes) {
        $tar_cmd += " --exclude='$ex'"
    }
    $tar_cmd += " -C . backend frontend nginx livekit docker-compose.yml .env .env.example README.md"
    
    Invoke-Expression $tar_cmd
    
    $size = (Get-Item $global:TARBALL_FILE).Length / 1MB
    Log-Info ("Tarball created: $global:TARBALL_FILE ({0:N2} MB)" -f $size)
    return $global:TARBALL_FILE
}

function Transfer-Files ($Tarball) {
    Log-Info "Transferring files to VM: $Instance..."
    
    $iap_flag = ""
    if ($UseIapTunnel -eq "true") {
        $iap_flag = "--tunnel-through-iap"
        Log-Info "Using IAP tunneling for file transfer"
    }
    
    gcloud compute scp "$Tarball" "${Instance}:/tmp/ascents-dialog-deploy.tar.gz" --zone="$Zone" --compress $iap_flag
    
    Log-Info "Files transferred successfully."
}

function Deploy-On-VM {
    Log-Info "Deploying on VM..."
    
    $iap_flag = ""
    if ($UseIapTunnel -eq "true") {
        $iap_flag = "--tunnel-through-iap"
        Log-Info "Using IAP tunneling for SSH connection"
    }
    
    # Multi-line bash command to execute on the Linux VM
    $deploy_script = @"
        set -e
        
        echo '=== Creating deployment directory ==='
        sudo mkdir -p $DeployDir
        sudo chown \$(whoami):\$(whoami) $DeployDir
        
        echo '=== Extracting files ==='
        cd $DeployDir
        tar -xzf /tmp/ascents-dialog-deploy.tar.gz --overwrite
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
            sudo curl -L "https://github.com/docker/compose/releases/latest/download/docker-compose-\$(uname -s)-\$(uname -m)" -o /usr/local/bin/docker-compose
            sudo chmod +x /usr/local/bin/docker-compose
        fi
        
        echo '=== Creating required directories ==='
        mkdir -p $DeployDir/livekit/caddy_data
        mkdir -p $DeployDir/backend/logs
        mkdir -p $DeployDir/nginx/logs
        
        echo '=== Stopping existing containers ==='
        sudo docker compose down || true
        
        echo '=== Substituting environment variables in LiveKit configs ==='
        if [ -f $DeployDir/livekit/substitute_env.sh ]; then
            cd $DeployDir
            chmod +x livekit/substitute_env.sh
            ./livekit/substitute_env.sh
        else
            echo 'WARNING: substitute_env.sh not found, skipping env substitution'
        fi
        
        echo '=== Updating TURN server IP in caddy.yaml ==='
        if [ -f $DeployDir/livekit/update_ip.sh ]; then
            cd $DeployDir
            chmod +x livekit/update_ip.sh
            ./livekit/update_ip.sh
        else
            echo 'WARNING: update_ip.sh not found in tarball, skipping IP update'
        fi
        
        echo '=== Building and starting containers ==='
        cd $DeployDir
        echo 'Building containers without cache...'
        sudo docker compose build --no-cache
        sudo docker compose up -d
        
        echo '=== Checking container status ==='
        sudo docker compose ps
        
        echo '=== Deployment completed successfully ==='
        echo "Application is running at: http://\$(curl -s ifconfig.me)"
        echo 'To view logs: sudo docker compose logs -f'
"@

    gcloud compute ssh "$Instance" --zone="$Zone" $iap_flag --command="$deploy_script"
    
    Log-Info "Deployment completed!"
}

# ============================================
# MAIN EXECUTION
# ============================================

Log-Info "Ascents Dialog Deployment for Windows"

Check-Prerequisites
if ($Stage -eq "check") {
    Log-Info "Stage 'check' completed. Exiting."
    exit 0
}

$tarball = Create-Tarball
try {
    if ($Stage -eq "package") {
        Log-Info "Stage 'package' completed."
        Log-Info "Tarball available at: $tarball"
        # In package mode, we don't delete the temp dir immediately so the user can see it
        # or we could move it to current dir, but following deploy.sh behavior
        return
    }

    Transfer-Files $tarball
    if ($Stage -eq "transfer") {
        Log-Info "Stage 'transfer' completed. Files uploaded to VM."
        return
    }

    Deploy-On-VM
}
finally {
    if ($Stage -ne "package" -and (Test-Path $global:TEMP_DIR)) {
        Log-Info "Cleaning up temporary files..."
        Remove-Item -Recurse -Force $global:TEMP_DIR
    }
}

Log-Info "=========================================="
Log-Info "Deployment completed successfully!"
Log-Info "=========================================="
Log-Info ""
Log-Info "Next steps:"
Log-Info "1. SSH to VM: gcloud compute ssh $Instance --zone=$Zone"
Log-Info "2. Check logs: cd $DeployDir && docker compose logs -f"
Log-Info "3. Configure .env file if using .env.example"
Log-Info ""
Log-Warn "Remember to configure your firewall rules to allow HTTP/HTTPS traffic!"
