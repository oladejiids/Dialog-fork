#!/usr/bin/env bash
# Update TURN server IP in caddy.yaml with the VM's external public IP address
# This only updates the TURN server (port 5349), not other services

# Try to get external IP from GCP metadata service first
ip=$(curl -s -H "Metadata-Flavor: Google" http://metadata.google.internal/computeMetadata/v1/instance/network-interfaces/0/access-configs/0/external-ip 2>/dev/null)

# Fallback to other methods if GCP metadata doesn't work
if [ -z "$ip" ]; then
    echo "GCP metadata not available, trying public IP detection services..."
    ip=$(curl -s ifconfig.me || curl -s icanhazip.com || curl -s ipecho.net/plain)
fi

if [ -z "$ip" ]; then
    echo "Error: Could not detect external IP address"
    exit 1
fi

echo "Detected external IP: $ip"

# Update ONLY the TURN server IP (port 5349) in caddy.yaml
# This matches the original LiveKit script behavior
sed -i.bak -r "s/\\\"(.+)(\:5349)/\\\"$ip\2/" livekit/caddy.yaml

echo "Updated TURN server in caddy.yaml with IP: $ip"
