#!/bin/bash

# Script to run nginx with the custom config for Ascents-Dialog proxy
# This sets up nginx to proxy API requests to backend (port 8080) and frontend (port 5173) on port 80

# Path to nginx config (relative to script location)
CONFIG_FILE="$(dirname "$0")/nginx.conf"

# Check if nginx is installed
if ! command -v nginx &> /dev/null; then
    echo "Error: nginx is not installed. Please install nginx first."
    echo "On Ubuntu/Debian: sudo apt install nginx"
    echo "On CentOS/RHEL: sudo yum install nginx"
    exit 1
fi

# Check if config file exists
if [ ! -f "$CONFIG_FILE" ]; then
    echo "Error: nginx.conf not found at $CONFIG_FILE"
    exit 1
fi

# Note about port 80 requiring root
echo "Note: Running nginx on port 80 requires root privileges."
echo "If you encounter permission errors, run this script with sudo: sudo $0"
echo ""

# Run nginx with the config
echo "Starting nginx with config: $CONFIG_FILE"
nginx -c "$CONFIG_FILE"

# Check if nginx started successfully
if [ $? -eq 0 ]; then
    echo "nginx started successfully."
    echo "To stop: nginx -s stop"
    echo "To reload config: nginx -s reload"
    echo "To check status: ps aux | grep nginx"
else
    echo "Failed to start nginx. Check the error messages above."
    exit 1
fi