import asyncio
import logging
import os
import re
import socket
import uuid
from typing import Optional, Dict, Set, Tuple
from datetime import datetime
from urllib.parse import urljoin

import aiohttp
from livekit import rtc
from livekit.agents import AutoSubscribe, JobContext, WorkerOptions, cli
from livekit.agents.stt import SpeechEventType
from livekit.plugins import deepgram

from .config import settings
from .webhook_client import WebhookClient
from .speaker_mapper import SpeakerMapper

logger = logging.getLogger(__name__)

def get_agent_instance_id() -> str:
    """Get unique identifier for this agent instance (hostname or container ID)"""
    hostname = socket.gethostname()
    container_id = os.getenv("HOSTNAME", hostname)
    return container_id

class TranscriptionAgent:
    """LiveKit agent that transcribes room audio with speaker diarization"""
    
    def __init__(self, ctx: JobContext):
        self.ctx = ctx
        self.room = ctx.room
        self.call_id: Optional[str] = None
        self.transcript_id: str = str(uuid.uuid4())
        self.webhook_client: Optional[WebhookClient] = None
        self.speaker_mapper = SpeakerMapper()
        self.meeting_start_time: Optional[datetime] = None
        self.active_transcriptions = set()  # Track active transcription tasks
        self.is_shutting_down = False  # Flag to signal shutdown
        self.track_to_participant: Dict[str, str] = {}  # Map track SID to participant identity
        self.agent_identity: Optional[str] = None  # Consistent identity for this agent
        self.lock_id: Optional[str] = None  # Lock ID from backend
        self.instance_id: str = get_agent_instance_id()  # Unique instance identifier
        self.recent_participant_transcripts: Dict[Tuple[str, str], int] = {}
        self.recent_global_transcripts: Dict[str, int] = {}
        self.short_phrase_last_seen: Dict[str, int] = {}
        self.suspicious_short_phrases: Set[str] = self._parse_short_phrase_blocklist(
            settings.live_caption_suspicious_short_phrases
        )

    def _parse_short_phrase_blocklist(self, raw: str) -> Set[str]:
        phrases = set()
        for phrase in (raw or "").split(","):
            normalized = self._normalize_transcript_text(phrase)
            if normalized:
                phrases.add(normalized)
        return phrases
    
    def _shutdown_transcriptions(self):
        """Immediately cancel all active transcriptions"""
        if self.is_shutting_down:
            return
        self.is_shutting_down = True
        if self.active_transcriptions:
            logger.info(f"Cancelling {len(self.active_transcriptions)} active transcriptions...")
            for task in self.active_transcriptions:
                task.cancel()
    
    async def _has_existing_transcription_agent(self) -> bool:
        """Check if another transcription agent is already in the room"""
        try:
            # Wait a brief moment for room connection to stabilize
            await asyncio.sleep(0.5)
            
            local_identity = self.room.local_participant.identity if self.room.local_participant else None
            
            # Check remote participants for other transcription agents
            # LiveKit assigns identities like "agent-AJ_..." for agents
            transcription_agent_count = 0
            for participant in self.room.remote_participants.values():
                # Skip if this is us
                if participant.identity == local_identity:
                    continue
                
                # Check if participant is a transcription agent
                # LiveKit assigns identities like "agent-AJ_..." for agents dispatched with agent_name
                # Also check for the old pattern "transcription-agent-..." for backwards compatibility
                is_transcription_agent = (
                    participant.identity.startswith("agent-AJ_") or
                    participant.identity.startswith("transcription-agent-") or
                    participant.identity == f"transcription-agent-{self.room.name}"
                )
                
                if is_transcription_agent:
                    transcription_agent_count += 1
                    logger.warning(
                        f"Found existing transcription agent in room: {participant.name} ({participant.identity})"
                    )
            
            if transcription_agent_count > 0:
                logger.warning(
                    f"Room {self.room.name} already has {transcription_agent_count} transcription agent(s), "
                    f"exiting to prevent duplicate transcription"
                )
                return True
            
            return False
        except Exception as e:
            logger.error(f"Error checking for existing transcription agents: {e}", exc_info=True)
            # On error, allow the agent to proceed (fail open) to avoid blocking transcription
            return False
    
    async def _acquire_lock(self) -> bool:
        """Acquire distributed lock from backend to prevent duplicate agents"""
        try:
            # Extract base URL from webhook URL
            webhook_url = settings.backend_webhook_url
            # Remove /webhooks/livekit/transcripts if present
            if "/webhooks/livekit/transcripts" in webhook_url:
                base_url = webhook_url.rsplit("/webhooks/livekit/transcripts", 1)[0]
            else:
                base_url = webhook_url.rsplit("/webhooks", 1)[0]
            lock_url = urljoin(base_url.rstrip("/") + "/", "webhooks/livekit/transcripts/lock/acquire")
            logger.debug(f"Lock URL: {lock_url} (from webhook URL: {webhook_url})")
            
            # Use consistent identity pattern (already set in start())
            payload = {
                "call_id": self.call_id,
                "room_name": self.room.name,
                "agent_identity": self.agent_identity,
            }
            
            headers = {"Content-Type": "application/json"}
            if settings.backend_webhook_secret:
                headers["X-Webhook-Secret"] = settings.backend_webhook_secret
            
            async with aiohttp.ClientSession() as session:
                async with session.post(lock_url, json=payload, headers=headers, timeout=aiohttp.ClientTimeout(total=10)) as resp:
                    if resp.status == 200:
                        data = await resp.json()
                        self.lock_id = data.get("lock_id")
                        logger.info(
                            f"[INSTANCE:{self.instance_id}] Acquired transcription lock for room {self.room.name}: {self.lock_id}"
                        )
                        return True
                    elif resp.status == 409:
                        data = await resp.json()
                        existing_agent = data.get("existing_agent", "unknown")
                        logger.warning(
                            f"[INSTANCE:{self.instance_id}] Transcription lock for room {self.room.name} "
                            f"already held by {existing_agent}, exiting"
                        )
                        return False
                    else:
                        error_text = await resp.text()
                        logger.error(f"[INSTANCE:{self.instance_id}] Failed to acquire lock: {resp.status} - {error_text}")
                        # Fail open - allow transcription to proceed if lock service is down
                        return True
        except Exception as e:
            logger.error(f"Error acquiring transcription lock: {e}", exc_info=True)
            # Fail open - allow transcription to proceed if lock service is unavailable
            return True
    
    async def _release_lock(self):
        """Release distributed lock when transcription is complete"""
        if not self.lock_id or not self.agent_identity:
            return
        
        try:
            webhook_url = settings.backend_webhook_url
            base_url = webhook_url.rsplit("/webhooks", 1)[0]
            lock_url = urljoin(base_url, "/webhooks/livekit/transcripts/lock/release")
            
            payload = {
                "call_id": self.call_id,
                "room_name": self.room.name,
                "agent_identity": self.agent_identity,
                "lock_id": self.lock_id,
            }
            
            headers = {"Content-Type": "application/json"}
            if settings.backend_webhook_secret:
                headers["X-Webhook-Secret"] = settings.backend_webhook_secret
            
            async with aiohttp.ClientSession() as session:
                async with session.post(lock_url, json=payload, headers=headers, timeout=aiohttp.ClientTimeout(total=5)) as resp:
                    if resp.status == 200:
                        logger.info(f"Released transcription lock: {self.lock_id}")
                    else:
                        error_text = await resp.text()
                        logger.warning(f"Failed to release lock: {resp.status} - {error_text}")
        except Exception as e:
            logger.error(f"Error releasing transcription lock: {e}", exc_info=True)
    
    async def start(self):
        """Main entry point for the agent"""
        logger.info(f"[INSTANCE:{self.instance_id}] Agent joining room: {self.room.name}")
        
        # Room name is the call ID (UUID format)
        self.call_id = self.room.name
        
        # Set agent identity using consistent pattern: transcription-agent-{room_name}
        # This is used for lock acquisition and duplicate detection
        # Note: LiveKit may assign a different identity, but we use this pattern for our lock mechanism
        self.agent_identity = f"transcription-agent-{self.room.name}"
        
        # Get the actual identity assigned by LiveKit (for logging)
        actual_identity = self.room.local_participant.identity if self.room.local_participant else "unknown"
        logger.info(
            f"[INSTANCE:{self.instance_id}] Agent identity: {actual_identity} "
            f"(lock identity: {self.agent_identity}, room: {self.room.name})"
        )
        
        # Check for existing transcription agents in the room (using consistent identity)
        if await self._has_existing_transcription_agent():
            logger.warning(
                f"[INSTANCE:{self.instance_id}] Another transcription agent already exists in room {self.room.name}, "
                f"exiting to prevent duplicates"
            )
            return
        
        # Acquire distributed lock to prevent duplicate agents
        if not await self._acquire_lock():
            logger.warning(
                f"[INSTANCE:{self.instance_id}] Failed to acquire transcription lock for room {self.room.name}, exiting"
            )
            return
        
        logger.info(
            f"[INSTANCE:{self.instance_id}] Successfully acquired lock for room {self.room.name} "
            f"(lock_id: {self.lock_id})"
        )
        
        self.meeting_start_time = datetime.now()
        
        self.webhook_client = WebhookClient(
            webhook_url=settings.backend_webhook_url,
            secret=settings.backend_webhook_secret
        )
        
        async with self.webhook_client:
            await self.webhook_client.send_started(self.call_id, self.transcript_id)
            
            try:
                self.room.on("participant_connected", self._on_participant_joined)
                self.room.on("participant_disconnected", self._on_participant_left)
                
                for participant in self.room.remote_participants.values():
                    self._register_participant(participant)
                
                await self._transcribe()
                
            except Exception as e:
                logger.error(f"Agent error: {e}", exc_info=True)
                await self.webhook_client.send_error(
                    self.call_id,
                    self.transcript_id,
                    str(e)
                )
            finally:
                await self.webhook_client.send_completed(self.call_id, self.transcript_id)
                await self._release_lock()
                logger.info(f"[INSTANCE:{self.instance_id}] Transcription completed for room: {self.room.name}")
    
    def _register_participant(self, participant: rtc.Participant):
        """Register a participant for speaker mapping"""
        if participant.identity.startswith("recording-bot-") or \
           participant.identity.startswith("bot-"):
            logger.debug(f"Ignoring bot participant: {participant.identity}")
            return
        
        join_time_ms = int((datetime.now() - self.meeting_start_time).total_seconds() * 1000)
        
        self.speaker_mapper.add_participant(
            identity=participant.identity,
            name=participant.name or participant.identity,
            join_time_ms=join_time_ms
        )
    
    def _on_participant_joined(self, participant: rtc.RemoteParticipant):
        """Handle participant joining"""
        logger.info(f"Participant joined: {participant.name} ({participant.identity})")
        self._register_participant(participant)
    
    def _on_participant_left(self, participant: rtc.RemoteParticipant):
        """Handle participant leaving"""
        logger.info(f"Participant left: {participant.name} ({participant.identity})")
        self.speaker_mapper.remove_participant(participant.identity)
    
    async def _transcribe(self):
        """Start the transcription process"""
        
        if settings.stt_provider == "deepgram":
            # Default Deepgram configuration (optimized for accuracy)
            stt_options = {
                "api_key": settings.deepgram_api_key,
                "language": settings.language,
                "detect_language": False,
                "interim_results": True,
                "punctuate": True,
                "smart_format": True,
                "enable_diarization": settings.enable_diarization,
                "model": settings.deepgram_model or "nova-2-general",  # Best accuracy model
                "endpointing_ms": 25,  # Milliseconds of silence to end utterance
                "filler_words": True,  # Include filler words for natural transcripts
                "profanity_filter": False,  # Don't filter profanity by default
            }
            stt = deepgram.STT(**stt_options)
        elif settings.stt_provider == "speechmatics":
            from livekit.plugins import speechmatics
            stt = speechmatics.STT(
                api_key=settings.speechmatics_api_key,
                language=settings.language,
                enable_diarization=settings.enable_diarization,
            )
        elif settings.stt_provider == "assemblyai":
            from livekit.plugins import assemblyai
            stt = assemblyai.STT(
                api_key=settings.assemblyai_api_key,
                language_code=settings.language,
            )
        elif settings.stt_provider == "faster_whisper":
            from .faster_whisper_stt import FasterWhisperSTT
            if not settings.faster_whisper_url:
                raise ValueError("FASTER_WHISPER_URL is required when STT_PROVIDER=faster_whisper")
            stt = FasterWhisperSTT(
                url=settings.faster_whisper_url,
                api_key=settings.faster_whisper_api_key,
                language=settings.language,
            )
        else:
            raise ValueError(f"Unknown STT provider: {settings.stt_provider}")
        
        logger.info(f"Starting {settings.stt_provider} transcription with diarization={settings.enable_diarization}")
        
        # Set up event handler for new track subscriptions
        # Note: LiveKit requires synchronous callbacks, so we use asyncio.create_task inside
        def on_track_subscribed(track: rtc.Track, publication: rtc.RemoteTrackPublication, participant: rtc.RemoteParticipant):
            if track.kind == rtc.TrackKind.KIND_AUDIO:
                logger.info(f"New audio track subscribed: {track.sid} from {participant.identity}")
                # Store track to participant mapping
                self.track_to_participant[track.sid] = participant.identity
                # Start transcription task concurrently
                task = asyncio.create_task(
                    self._transcribe_track(
                        track,
                        stt,
                        participant.identity,
                        participant.name or participant.identity,
                    )
                )
                self.active_transcriptions.add(task)
                task.add_done_callback(self.active_transcriptions.discard)
        
        self.room.on("track_subscribed", on_track_subscribed)
        
        # Process existing tracks that are already subscribed
        for participant in self.room.remote_participants.values():
            for publication in participant.track_publications.values():
                if publication.kind == rtc.TrackKind.KIND_AUDIO and publication.track is not None:
                    track = publication.track
                    logger.info(f"Processing existing audio track: {track.sid} from {participant.identity}")
                    # Store track to participant mapping
                    self.track_to_participant[track.sid] = participant.identity
                    # Start transcription task concurrently
                    task = asyncio.create_task(
                        self._transcribe_track(
                            track,
                            stt,
                            participant.identity,
                            participant.name or participant.identity,
                        )
                    )
                    self.active_transcriptions.add(task)
                    task.add_done_callback(self.active_transcriptions.discard)
        
        # Keep the agent running to handle new tracks
        # Monitor room connection state and handle disconnection
        disconnected = asyncio.Event()
        
        def on_disconnected(reason: str):
            logger.info(f"Room disconnected: {reason}")
            self._shutdown_transcriptions()
            disconnected.set()
        
        self.room.on("disconnected", on_disconnected)
        
        # Monitor connection state in a loop as backup (in case disconnect event doesn't fire)
        async def monitor_connection():
            last_state = self.room.connection_state
            while not self.is_shutting_down:
                await asyncio.sleep(0.5)  # Check every 500ms
                try:
                    current_state = self.room.connection_state
                    if current_state != last_state:
                        logger.debug(f"Connection state changed: {last_state} -> {current_state}")
                        last_state = current_state
                    # Check for disconnected state (CONN_DISCONNECTED = 0)
                    if current_state == rtc.ConnectionState.CONN_DISCONNECTED:
                        logger.info("Detected disconnected state via polling")
                        self._shutdown_transcriptions()
                        disconnected.set()
                        break
                except Exception as e:
                    logger.debug(f"Error checking connection state: {e}")
                    # If we can't check state, assume disconnected
                    self._shutdown_transcriptions()
                    disconnected.set()
                    break
        
        monitor_task = asyncio.create_task(monitor_connection())
        
        try:
            # Wait until room disconnects
            await disconnected.wait()
        except Exception as e:
            logger.error(f"Error waiting for room disconnect: {e}", exc_info=True)
            self._shutdown_transcriptions()
        finally:
            monitor_task.cancel()
            try:
                await monitor_task
            except asyncio.CancelledError:
                pass
            
            # Wait very briefly for cancellations (max 0.5 seconds)
            if self.active_transcriptions:
                try:
                    await asyncio.wait_for(
                        asyncio.gather(*self.active_transcriptions, return_exceptions=True),
                        timeout=0.5  # Max 0.5 seconds for cleanup
                    )
                except (asyncio.TimeoutError, Exception):
                    pass  # Ignore errors, just continue shutdown
    
    async def _transcribe_track(
        self,
        track: rtc.AudioTrack,
        stt,
        participant_identity: str,
        participant_name: str,
    ):
        """Transcribe a single audio track"""
        
        logger.info(f"Transcribing track: {track.sid} for participant {participant_identity}")
        
        # Create STT stream (no arguments)
        stt_stream = stt.stream()
        
        # Create audio stream from track
        audio_stream = rtc.AudioStream(track)
        
        # Task to handle transcription events
        async def handle_stt_events():
            try:
                async for event in stt_stream:
                    if self.is_shutting_down:
                        break
                    await self._handle_transcript_event(event, track, participant_identity, participant_name)
            except asyncio.CancelledError:
                logger.debug(f"STT event handler cancelled for track {track.sid}")
                raise
            except Exception as e:
                logger.error(f"Error in STT event handler for track {track.sid}: {e}", exc_info=True)
            finally:
                try:
                    await stt_stream.aclose()
                except Exception as e:
                    logger.debug(f"Error closing STT stream: {e}")
        
        # Start task to handle STT events
        stt_task = asyncio.create_task(handle_stt_events())
        
        try:
            # Feed audio frames into the STT stream
            async for audio_event in audio_stream:
                if self.is_shutting_down:
                    logger.info(f"Shutting down, stopping audio feed for track {track.sid}")
                    break
                stt_stream.push_frame(audio_event.frame)
            
            # Signal end of input
            stt_stream.end_input()
            
            # Wait for STT task to finish processing remaining events (with short timeout)
            try:
                await asyncio.wait_for(stt_task, timeout=2.0)
            except asyncio.TimeoutError:
                logger.debug(f"STT task for track {track.sid} did not complete within timeout, cancelling")
                stt_task.cancel()
                try:
                    await asyncio.wait_for(stt_task, timeout=0.5)
                except (asyncio.TimeoutError, asyncio.CancelledError):
                    pass
        except asyncio.CancelledError:
            logger.info(f"Transcription task for track {track.sid} was cancelled")
            stt_stream.end_input()
            stt_task.cancel()
            try:
                await stt_task
            except asyncio.CancelledError:
                pass
            raise
        except Exception as e:
            logger.error(f"Error transcribing track {track.sid}: {e}", exc_info=True)
            stt_stream.end_input()
            try:
                await asyncio.wait_for(stt_task, timeout=2.0)
            except (asyncio.TimeoutError, asyncio.CancelledError):
                stt_task.cancel()
    
    def _is_valid_transcript(self, text: str, alternative) -> bool:
        """Validate transcript quality before sending"""
        if settings.stt_provider == "faster_whisper":
            confidence_threshold = settings.live_caption_confidence_threshold
        else:
            confidence_threshold = settings.deepgram_confidence_threshold or 0.3
        
        # Check confidence threshold
        confidence = getattr(alternative, 'confidence', None)
        if confidence is not None and confidence < confidence_threshold:
            logger.debug(f"Transcript rejected: confidence {confidence:.2f} below threshold {confidence_threshold}")
            return False
        
        words = text.strip().split()
        word_count = len(words)

        # Filter out very short transcripts that are likely noise
        if len(text.strip()) < 2:
            return False

        if word_count == 1 and len(words[0]) <= 2 and settings.stt_provider == "faster_whisper":
            return False
        
        # Filter out transcripts that are mostly punctuation or special characters
        alphanumeric_ratio = sum(c.isalnum() or c.isspace() for c in text) / len(text) if text else 0
        if alphanumeric_ratio < 0.5:
            logger.debug(f"Transcript rejected: too many special characters (ratio: {alphanumeric_ratio:.2f})")
            return False

        avg_logprob = getattr(alternative, "avg_logprob", None)
        if avg_logprob is not None and avg_logprob <= -1.20:
            logger.debug(f"Transcript rejected: avg_logprob too low ({avg_logprob:.2f})")
            return False

        no_speech_prob = getattr(alternative, "no_speech_prob", None)
        if no_speech_prob is not None and no_speech_prob >= 0.60 and word_count <= 4:
            logger.debug(f"Transcript rejected: high no_speech_prob ({no_speech_prob:.2f}) for short text")
            return False

        compression_ratio = getattr(alternative, "compression_ratio", None)
        if compression_ratio is not None and compression_ratio >= 2.4 and word_count <= 8:
            logger.debug(f"Transcript rejected: high compression_ratio ({compression_ratio:.2f})")
            return False

        duration_sec = getattr(alternative, "duration_sec", None)
        if duration_sec is not None and duration_sec <= 0.35 and word_count <= 2:
            logger.debug(f"Transcript rejected: too short duration ({duration_sec:.2f}s) for short text")
            return False
        
        # Filter out common transcription errors (repeated characters, gibberish patterns)
        if self._looks_like_gibberish(text):
            logger.debug(f"Transcript rejected: appears to be gibberish: {text[:50]}")
            return False
        
        return True
    
    def _looks_like_gibberish(self, text: str) -> bool:
        """Check if text looks like transcription errors/gibberish"""
        # Check for excessive repeated characters (e.g., "aaaa", "mmmm")
        if re.search(r'(.)\1{4,}', text.lower()):
            return True
        
        # Check for excessive single-character "words"
        words = text.split()
        if len(words) > 3:
            single_char_words = sum(1 for w in words if len(w) == 1 and w.isalpha())
            if single_char_words / len(words) > 0.5:
                return True
        
        return False

    def _normalize_transcript_text(self, text: str) -> str:
        normalized = re.sub(r"[^\w\s]", " ", (text or "").lower())
        normalized = re.sub(r"\s+", " ", normalized).strip()
        return normalized

    def _prune_recent_transcript_state(self, now_ms: int) -> None:
        participant_keep_ms = max(settings.live_caption_duplicate_window_ms * 3, 10000)
        global_keep_ms = max(settings.live_caption_global_duplicate_window_ms * 3, 10000)
        short_keep_ms = max(settings.live_caption_short_phrase_block_window_ms * 2, 10000)

        self.recent_participant_transcripts = {
            key: ts
            for key, ts in self.recent_participant_transcripts.items()
            if now_ms - ts <= participant_keep_ms
        }
        self.recent_global_transcripts = {
            key: ts
            for key, ts in self.recent_global_transcripts.items()
            if now_ms - ts <= global_keep_ms
        }
        self.short_phrase_last_seen = {
            key: ts
            for key, ts in self.short_phrase_last_seen.items()
            if now_ms - ts <= short_keep_ms
        }

    def _is_duplicate_or_silence_hallucination(
        self,
        text: str,
        participant_identity: str,
        now_ms: int,
    ) -> bool:
        normalized = self._normalize_transcript_text(text)
        if not normalized:
            return True

        words = normalized.split()
        participant_key = (participant_identity, normalized)
        last_participant_ts = self.recent_participant_transcripts.get(participant_key)
        if (
            last_participant_ts is not None
            and now_ms - last_participant_ts <= settings.live_caption_duplicate_window_ms
        ):
            return True

        if len(words) <= max(settings.live_caption_max_words_for_global_dedupe, 1):
            last_global_ts = self.recent_global_transcripts.get(normalized)
            if (
                last_global_ts is not None
                and now_ms - last_global_ts <= settings.live_caption_global_duplicate_window_ms
            ):
                return True

        if len(words) <= 3 and normalized in self.suspicious_short_phrases:
            last_short_ts = self.short_phrase_last_seen.get(normalized)
            if (
                last_short_ts is not None
                and now_ms - last_short_ts <= settings.live_caption_short_phrase_block_window_ms
            ):
                return True
            self.short_phrase_last_seen[normalized] = now_ms

        self.recent_participant_transcripts[participant_key] = now_ms
        if len(words) <= max(settings.live_caption_max_words_for_global_dedupe, 1):
            self.recent_global_transcripts[normalized] = now_ms

        self._prune_recent_transcript_state(now_ms)
        return False
    
    async def _handle_transcript_event(self, event, track, participant_identity: str, participant_name: str):
        """Process a transcript event from STT"""
        
        # Handle different event types
        if event.type == SpeechEventType.INTERIM_TRANSCRIPT:
            logger.debug(f"Interim: {event.alternatives[0].text}")
            return
        
        if event.type != SpeechEventType.FINAL_TRANSCRIPT:
            # Ignore other event types (START_OF_SPEECH, END_OF_SPEECH, etc.)
            return
        
        if not event.alternatives or not event.alternatives[0].text.strip():
            return
        
        alternative = event.alternatives[0]
        text = alternative.text.strip()
        
        # Filter out obviously incorrect or low-quality transcripts
        if not self._is_valid_transcript(text, alternative):
            logger.debug(f"Filtered out low-quality transcript: {text[:50]}...")
            return
        
        now = datetime.now()
        elapsed_ms = int((now - self.meeting_start_time).total_seconds() * 1000)

        if self._is_duplicate_or_silence_hallucination(text, participant_identity, elapsed_ms):
            logger.debug(f"Filtered duplicate/silence transcript: {text[:50]}...")
            return
        
        speaker_id = getattr(event, 'speaker_id', None) or \
                    getattr(alternative, 'speaker', None) or \
                    f"speaker_{track.sid}"
        
        word_count = len(text.split())
        estimated_duration_ms = word_count * 300
        start_time_ms = elapsed_ms - estimated_duration_ms
        end_time_ms = elapsed_ms
        
        # Use the participant identity from the track (most reliable)
        mapped_participant_identity, mapped_speaker_name = self.speaker_mapper.map_speaker(
            speaker_id=speaker_id,
            timestamp_ms=start_time_ms,
            participant_identity=participant_identity,  # Pass the actual participant identity
            participant_name=participant_name,
        )

        if not mapped_participant_identity:
            mapped_participant_identity = participant_identity
        if not mapped_speaker_name:
            mapped_speaker_name = participant_name or participant_identity
        
        logger.info(f"[{mapped_speaker_name}] {text}")
        
        await self.webhook_client.send_segment(
            call_id=self.call_id,
            transcript_id=self.transcript_id,
            text=text,
            start_time_ms=start_time_ms,
            end_time_ms=end_time_ms,
            speaker_id=speaker_id,
            speaker_name=mapped_speaker_name,
            participant_identity=mapped_participant_identity,
            confidence=getattr(alternative, 'confidence', None),
            is_final=True,
        )


async def entrypoint(ctx: JobContext):
    """Entry point for LiveKit agent worker"""
    logger.info(f"Connecting to room: {ctx.room.name}")
    
    # Connect to the room first
    await ctx.connect(auto_subscribe=AutoSubscribe.AUDIO_ONLY)
    
    # After connection, we can access the assigned identity
    # LiveKit assigns an identity when dispatching the agent
    # We'll use a consistent pattern based on room name for our lock mechanism
    agent = TranscriptionAgent(ctx)
    await agent.start()


if __name__ == "__main__":
    import os
    agent_name = os.getenv("TRANSCRIPTION_AGENT_NAME", "transcription-agent")
    print(f"[DEBUG] Starting agent with agent_name: '{agent_name}' (from TRANSCRIPTION_AGENT_NAME env var)")
    logger.info(f"Starting agent with agent_name: '{agent_name}' (from TRANSCRIPTION_AGENT_NAME env var)")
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
