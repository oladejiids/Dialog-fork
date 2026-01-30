#!/bin/bash
# Cleanup old /tmp files and directories
# Removes all top-level files and directories in /tmp created over 1 day ago
# This is run hourly via cron to prevent /tmp from filling up

set -e

echo "[$(date '+%Y-%m-%d %H:%M:%S')] Starting /tmp cleanup..."

# Remove files older than 1 day
REMOVED_FILES=$(find /tmp -maxdepth 1 -type f -mtime +1 -delete -print | wc -l)
if [ "$REMOVED_FILES" -gt 0 ]; then
    echo "[$(date '+%Y-%m-%d %H:%M:%S')] Removed $REMOVED_FILES old files from /tmp"
fi

# Remove directories older than 1 day
REMOVED_DIRS=$(find /tmp -maxdepth 1 -type d -mtime +1 -delete -print | wc -l)
if [ "$REMOVED_DIRS" -gt 0 ]; then
    echo "[$(date '+%Y-%m-%d %H:%M:%S')] Removed $REMOVED_DIRS old directories from /tmp"
fi

echo "[$(date '+%Y-%m-%d %H:%M:%S')] /tmp cleanup completed"

# TODO: also clean npm cache and other temp locations if needed
