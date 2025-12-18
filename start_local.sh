#!/bin/bash
set -e

# Set LOCAL_TESTING environment variable
export LOCAL_TESTING=true
export ENV_FILE=.env

# Array to store PIDs of background processes
PIDS=()

# Cleanup function to kill background processes on exit
cleanup() {
    echo "Stopping background processes..."
    for pid in "${PIDS[@]}"; do
        kill "$pid" 2>/dev/null || true
    done
}

# Trap exit signals
trap cleanup SIGINT SIGTERM EXIT

echo "Starting local testing environment..."

# Start local database
if [ "$(sudo docker ps -q -f name=ascents_local_postgres)" ]; then
    echo "Local PostgreSQL is already running."
else
    echo "Starting local PostgreSQL on port 5434..."
    sudo docker compose -f docker-compose.local-db.yml up -d
fi

echo "Local DB is running on port 5434."

# Function to open a new terminal
open_terminal() {
    local title="$1"
    local command="$2"
    local pid=""
    
    if command -v gnome-terminal &> /dev/null; then
        # Try to use --wait if available to block until window closes, allowing us to track PID
        gnome-terminal --title="$title" --wait -- bash -c "$command; exec bash" &
        pid=$!
    elif command -v konsole &> /dev/null; then
        konsole --new-tab --title "$title" -e bash -c "$command; exec bash" &
        pid=$!
    elif command -v xfce4-terminal &> /dev/null; then
        xfce4-terminal --title="$title" --disable-server --command="bash -c '$command; exec bash'" &
        pid=$!
    elif command -v kitty &> /dev/null; then
        kitty --title "$title" bash -c "$command; exec bash" &
        pid=$!
    elif command -v alacritty &> /dev/null; then
        alacritty --title "$title" -e bash -c "$command; exec bash" &
        pid=$!
    elif command -v x-terminal-emulator &> /dev/null; then
        x-terminal-emulator -e bash -c "$command; exec bash" &
        pid=$!
    else
        echo "Could not detect terminal emulator. Please run manually:"
        echo "  $title: $command"
    fi

    if [ -n "$pid" ]; then
        PIDS+=("$pid")
    fi
}

echo "Starting Backend (Air) in new terminal..."
open_terminal "Backend" "cd backend && LOCAL_TESTING=true air"

echo "Starting Frontend (Vite) in new terminal..."
open_terminal "Frontend" "cd frontend && npm run dev"

echo "Development environment running. Press Ctrl+C to stop."
wait
