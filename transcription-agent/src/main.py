import logging
import os
import socket
import sys
from .config import settings
from .agent import entrypoint
from livekit.agents import cli, WorkerOptions

logging.basicConfig(
    level=getattr(logging, settings.log_level.upper()),
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s',
    handlers=[
        logging.StreamHandler(sys.stdout)
    ]
)

logger = logging.getLogger(__name__)

def main():
    """Start the LiveKit agent worker"""
    instance_id = os.getenv("HOSTNAME", socket.gethostname())
    logger.info(f"[INSTANCE:{instance_id}] Starting LiveKit Transcription Agent")
    logger.info(f"[INSTANCE:{instance_id}] LiveKit URL: {settings.livekit_url}")
    logger.info(f"[INSTANCE:{instance_id}] STT Provider: {settings.stt_provider}")
    logger.info(f"[INSTANCE:{instance_id}] Backend Webhook: {settings.backend_webhook_url}")
    logger.info(f"[INSTANCE:{instance_id}] Diarization: {settings.enable_diarization}")
    
    # Get agent_name from environment variable or use default
    agent_name = os.getenv("TRANSCRIPTION_AGENT_NAME", "transcription-agent")
    print(f"[DEBUG] Starting agent with agent_name: '{agent_name}' (from TRANSCRIPTION_AGENT_NAME env var)")
    logger.info(f"[INSTANCE:{instance_id}] Agent name: '{agent_name}' (explicit dispatch enabled)")
    
    if not agent_name or agent_name.strip() == "":
        print("[WARNING] agent_name is empty! Explicit dispatch will not work. Set TRANSCRIPTION_AGENT_NAME env var.")
        logger.warning("agent_name is empty! Explicit dispatch will not work. Set TRANSCRIPTION_AGENT_NAME env var.")
        agent_name = "transcription-agent"
        print(f"[DEBUG] Using fallback agent_name: '{agent_name}'")
        logger.info(f"Using fallback agent_name: '{agent_name}'")
    
    print(f"[DEBUG] Final agent_name being passed to WorkerOptions: '{agent_name}'")
    
    cli.run_app(
        WorkerOptions(
            entrypoint_fnc=entrypoint,
            agent_name=agent_name,
        )
    )

if __name__ == "__main__":
    main()
