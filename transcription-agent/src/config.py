import os
from typing import Optional
from pydantic_settings import BaseSettings

class Settings(BaseSettings):
    # Required environment variables
    livekit_url: str
    livekit_api_key: str
    livekit_api_secret: str
    backend_webhook_url: str
    
    # Optional environment variables
    stt_provider: str = "faster_whisper"
    deepgram_api_key: Optional[str] = None
    speechmatics_api_key: Optional[str] = None
    assemblyai_api_key: Optional[str] = None
    backend_webhook_secret: Optional[str] = None
    agent_name: str = "Transcription Bot"
    language: str = "en"
    enable_diarization: bool = True
    redis_url: Optional[str] = None
    log_level: str = "INFO"
    
    # Optional Deepgram accuracy overrides (defaults are in code)
    deepgram_model: Optional[str] = None  # Override default model if needed
    deepgram_confidence_threshold: Optional[float] = None  # Override default threshold if needed

    # Faster Whisper (self-hosted) configuration
    faster_whisper_url: Optional[str] = None  # e.g. http://<VM_IP>/stt
    faster_whisper_api_key: Optional[str] = None
    
    class Config:
        env_file = [".env.local", ".env"]
        case_sensitive = False

settings = Settings()
