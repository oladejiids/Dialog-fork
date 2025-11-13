#!/bin/bash

# Memory Leak Monitoring Script
# Usage: ./monitor.sh [duration_in_seconds]
# Example: ./monitor.sh 300  # Monitor for 5 minutes

DURATION=${1:-60}  # Default 60 seconds
INTERVAL=2
BACKEND_PORT=${BACKEND_PORT:-8080}

echo "🔍 Backend Memory Monitor"
echo "========================="
echo "Duration: ${DURATION}s | Interval: ${INTERVAL}s"
echo ""

END_TIME=$(($(date +%s) + DURATION))

echo "Timestamp,Memory_MB,CPU_%,Goroutines,DB_Conns,Processing_Jobs"

while [ $(date +%s) -lt $END_TIME ]; do
    TIMESTAMP=$(date +%H:%M:%S)
    
    # Get process memory (in MB) and CPU usage
    PROC_INFO=$(ps aux | grep backend | grep -v grep | grep -v monitor | head -n 1)
    if [ -z "$PROC_INFO" ]; then
        echo "$TIMESTAMP,BACKEND_NOT_RUNNING"
        sleep $INTERVAL
        continue
    fi
    
    MEMORY_KB=$(echo "$PROC_INFO" | awk '{print $6}')
    MEMORY_MB=$((MEMORY_KB / 1024))
    CPU_PERCENT=$(echo "$PROC_INFO" | awk '{print $3}')
    
    # Get goroutine count from pprof
    GOROUTINES=$(curl -s http://localhost:${BACKEND_PORT}/debug/pprof/goroutine?debug=1 2>/dev/null | head -n 1 | grep -oP 'goroutine profile: total \K\d+' || echo "N/A")
    
    # Try to get database connections (requires psql and DATABASE_URL)
    DB_CONNS="N/A"
    if command -v psql &> /dev/null && [ ! -z "$DATABASE_URL" ]; then
        DB_CONNS=$(psql "$DATABASE_URL" -t -c "SELECT count(*) FROM pg_stat_activity WHERE datname=current_database();" 2>/dev/null | xargs || echo "N/A")
    fi
    
    # Estimate processing jobs (goroutines - baseline ~30)
    if [ "$GOROUTINES" != "N/A" ]; then
        BASELINE=30
        PROCESSING_JOBS=$(( (GOROUTINES - BASELINE) / 10 ))  # Rough estimate
        [ $PROCESSING_JOBS -lt 0 ] && PROCESSING_JOBS=0
    else
        PROCESSING_JOBS="N/A"
    fi
    
    # Color coding
    if [ "$MEMORY_MB" -gt 6000 ]; then
        COLOR="\033[0;31m"  # Red
    elif [ "$MEMORY_MB" -gt 4000 ]; then
        COLOR="\033[0;33m"  # Yellow
    else
        COLOR="\033[0;32m"  # Green
    fi
    RESET="\033[0m"
    
    echo -e "${COLOR}${TIMESTAMP},${MEMORY_MB},${CPU_PERCENT},${GOROUTINES},${DB_CONNS},${PROCESSING_JOBS}${RESET}"
    
    sleep $INTERVAL
done

echo ""
echo "✅ Monitoring complete"
