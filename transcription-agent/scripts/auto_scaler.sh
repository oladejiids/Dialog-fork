#!/bin/bash
# Auto-scaling script for transcription agents
# Monitors load and automatically scales agent instances up/down

set -e

# Configuration
COMPOSE_FILE=${COMPOSE_FILE:-docker-compose.yml}
AGENT_SERVICE="transcription-agent"
MIN_INSTANCES=${MIN_INSTANCES:-1}      # Minimum instances (always running)
MAX_INSTANCES=${MAX_INSTANCES:-10}     # Maximum instances
TARGET_ROOMS_PER_INSTANCE=${TARGET_ROOMS_PER_INSTANCE:-15}  # Target rooms per agent
SCALE_UP_THRESHOLD=${SCALE_UP_THRESHOLD:-0.8}   # Scale up when utilization > 80%
SCALE_DOWN_THRESHOLD=${SCALE_DOWN_THRESHOLD:-0.5} # Scale down when utilization < 50%
CHECK_INTERVAL=${CHECK_INTERVAL:-60}   # Check every 60 seconds
COOLDOWN_PERIOD=${COOLDOWN_PERIOD:-300} # 5 minutes cooldown between scaling actions

# State tracking
LAST_SCALE_TIME=0
CURRENT_INSTANCES=0

# Colors
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
RED='\033[0;31m'
BLUE='\033[0;34m'
NC='\033[0m'

log() {
    echo "[$(date '+%Y-%m-%d %H:%M:%S')] $1"
}

get_active_room_count() {
    # Method 1: Query backend API (if available)
    if [ -n "$BACKEND_API_URL" ]; then
        local response=$(curl -s "${BACKEND_API_URL}/api/v1/calls/active-count" 2>/dev/null)
        if [ -n "$response" ]; then
            # Try to parse JSON if jq is available
            if command -v jq &> /dev/null; then
                local count=$(echo "$response" | jq -r '.count // 0' 2>/dev/null)
                if [ -n "$count" ] && [ "$count" != "null" ] && [ "$count" != "0" ]; then
                    echo "$count"
                    return
                fi
            fi
            # Fallback: try to extract number from response
            local count=$(echo "$response" | grep -oE '[0-9]+' | head -1)
            if [ -n "$count" ]; then
                echo "$count"
                return
            fi
        fi
    fi
    
    # Method 2: Count active Redis locks (transcription locks)
    if command -v redis-cli &> /dev/null; then
        redis-cli -h ${REDIS_HOST:-172.17.0.1} -p ${REDIS_PORT:-6379} \
            KEYS "transcription:lock:*" 2>/dev/null | wc -l | tr -d ' '
        return
    fi
    
    # Method 3: Count active agent jobs from LiveKit (if API available)
    if [ -n "$LIVEKIT_API_URL" ] && [ -n "$LIVEKIT_API_KEY" ] && [ -n "$LIVEKIT_API_SECRET" ]; then
        curl -s -X GET \
            "${LIVEKIT_API_URL}/twirp/livekit.RoomService/ListRooms" \
            -H "Authorization: Bearer $(generate_livekit_token)" \
            2>/dev/null | jq '.rooms | length' 2>/dev/null || echo "0"
        return
    fi
    
    # Fallback: Count from agent logs (less accurate)
    docker-compose -f "$COMPOSE_FILE" logs --tail=100 "$AGENT_SERVICE" 2>/dev/null | \
        grep -c "Agent joining room" || echo "0"
}

get_current_instances() {
    docker-compose -f "$COMPOSE_FILE" ps -q "$AGENT_SERVICE" 2>/dev/null | wc -l | tr -d ' '
}

calculate_target_instances() {
    local active_rooms=$1
    local current_instances=$2
    
    # Calculate based on target rooms per instance
    local target_by_rooms=$(( (active_rooms + TARGET_ROOMS_PER_INSTANCE - 1) / TARGET_ROOMS_PER_INSTANCE ))
    
    # Ensure within min/max bounds
    if [ $target_by_rooms -lt $MIN_INSTANCES ]; then
        target_by_rooms=$MIN_INSTANCES
    fi
    if [ $target_by_rooms -gt $MAX_INSTANCES ]; then
        target_by_rooms=$MAX_INSTANCES
    fi
    
    echo $target_by_rooms
}

should_scale() {
    local current_time=$(date +%s)
    local time_since_last_scale=$((current_time - LAST_SCALE_TIME))
    
    if [ $time_since_last_scale -lt $COOLDOWN_PERIOD ]; then
        return 1  # Still in cooldown
    fi
    
    return 0  # Can scale
}

scale_agents() {
    local target_instances=$1
    local current_instances=$2
    
    if [ $target_instances -eq $current_instances ]; then
        return 0  # No scaling needed
    fi
    
    if ! should_scale; then
        log "${YELLOW}Still in cooldown period, skipping scale${NC}"
        return 0
    fi
    
    log "${BLUE}Scaling $AGENT_SERVICE from $current_instances to $target_instances instances${NC}"
    
    if docker-compose -f "$COMPOSE_FILE" up -d --scale "$AGENT_SERVICE=$target_instances"; then
        LAST_SCALE_TIME=$(date +%s)
        CURRENT_INSTANCES=$target_instances
        log "${GREEN}Successfully scaled to $target_instances instances${NC}"
        
        # Wait for instances to stabilize
        sleep 10
        
        # Verify scaling
        local actual_instances=$(get_current_instances)
        if [ $actual_instances -ne $target_instances ]; then
            log "${RED}Warning: Expected $target_instances instances, but found $actual_instances${NC}"
        fi
    else
        log "${RED}Failed to scale agents${NC}"
        return 1
    fi
}

monitor_and_scale() {
    while true; do
        local active_rooms=$(get_active_room_count)
        local current_instances=$(get_current_instances)
        local target_instances=$(calculate_target_instances $active_rooms $current_instances)
        
        local utilization=0
        if [ $current_instances -gt 0 ]; then
            utilization=$(echo "scale=2; $active_rooms / ($current_instances * $TARGET_ROOMS_PER_INSTANCE)" | bc)
        fi
        
        log "${BLUE}Status: $active_rooms active rooms, $current_instances instances, ${utilization}% utilization${NC}"
        log "${BLUE}Target: $target_instances instances${NC}"
        
        # Determine if scaling is needed
        local should_scale_up=false
        local should_scale_down=false
        
        if [ $target_instances -gt $current_instances ]; then
            should_scale_up=true
        elif [ $target_instances -lt $current_instances ]; then
            # Only scale down if utilization is below threshold
            if (( $(echo "$utilization < $SCALE_DOWN_THRESHOLD" | bc -l) )); then
                should_scale_down=true
            fi
        fi
        
        # Also check utilization threshold for scale-up
        if [ $target_instances -eq $current_instances ] && (( $(echo "$utilization > $SCALE_UP_THRESHOLD" | bc -l) )); then
            # Utilization high but target matches current - recalculate with higher target
            local new_target=$((current_instances + 1))
            if [ $new_target -le $MAX_INSTANCES ]; then
                target_instances=$new_target
                should_scale_up=true
            fi
        fi
        
        if [ "$should_scale_up" = true ]; then
            log "${YELLOW}Scaling UP: Target $target_instances > Current $current_instances (or utilization ${utilization} > ${SCALE_UP_THRESHOLD})${NC}"
            scale_agents $target_instances $current_instances
        elif [ "$should_scale_down" = true ]; then
            log "${YELLOW}Scaling DOWN: Target $target_instances < Current $current_instances AND utilization ${utilization} < ${SCALE_DOWN_THRESHOLD}${NC}"
            scale_agents $target_instances $current_instances
        else
            log "${GREEN}No scaling needed${NC}"
        fi
        
        sleep $CHECK_INTERVAL
    done
}

# Main execution
main() {
    log "${GREEN}Starting auto-scaler for $AGENT_SERVICE${NC}"
    log "Configuration:"
    log "  Min instances: $MIN_INSTANCES"
    log "  Max instances: $MAX_INSTANCES"
    log "  Target rooms per instance: $TARGET_ROOMS_PER_INSTANCE"
    log "  Check interval: ${CHECK_INTERVAL}s"
    log "  Cooldown period: ${COOLDOWN_PERIOD}s"
    log ""
    
    # Verify docker-compose file exists
    if [ ! -f "$COMPOSE_FILE" ]; then
        log "${RED}Error: Compose file not found: $COMPOSE_FILE${NC}"
        exit 1
    fi
    
    # Get initial state
    CURRENT_INSTANCES=$(get_current_instances)
    log "Current instances: $CURRENT_INSTANCES"
    
    # Start monitoring loop
    monitor_and_scale
}

# Handle signals
trap 'log "Auto-scaler stopped"; exit 0' SIGINT SIGTERM

# Run main function
main
