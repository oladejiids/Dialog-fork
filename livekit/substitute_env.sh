#!/usr/bin/env bash
# Substitute environment variables in LiveKit YAML config files
# This script reads .env and replaces ${VAR} placeholders with actual values

set -e

if [ ! -f .env ]; then
    echo "Error: .env file not found"
    exit 1
fi

echo "Loading environment variables from .env..."

# Source the .env file safely (supports inline comments and spaces)
set -a
# shellcheck disable=SC1091
. ./.env
set +a

# Check required variables
if [ -z "$LIVEKIT_API_KEY" ] || [ -z "$LIVEKIT_API_SECRET" ]; then
    echo "Error: LIVEKIT_API_KEY or LIVEKIT_API_SECRET not found in .env"
    exit 1
fi

echo "Substituting variables in livekit/livekit.yaml..."
# Replace ALL instances of ${LIVEKIT_API_KEY} and ${LIVEKIT_API_SECRET} in livekit.yaml
# Using | as delimiter to avoid issues with special characters
sed -i.bak \
    -e "s|\${LIVEKIT_API_KEY}|$LIVEKIT_API_KEY|g" \
    -e "s|\${LIVEKIT_API_SECRET}|$LIVEKIT_API_SECRET|g" \
    livekit/livekit.yaml

echo "Substituting variables in livekit/egress.yaml..."
# Replace ALL instances in egress.yaml
# Using | as delimiter to avoid issues with special characters
sed -i.bak \
    -e "s|\${LIVEKIT_API_KEY}|$LIVEKIT_API_KEY|g" \
    -e "s|\${LIVEKIT_API_SECRET}|$LIVEKIT_API_SECRET|g" \
    livekit/egress.yaml

echo "Environment variable substitution completed successfully"
echo "API Key: $LIVEKIT_API_KEY"
