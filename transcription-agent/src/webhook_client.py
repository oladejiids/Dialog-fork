import aiohttp
import logging
from typing import Optional, Dict, Any, List

logger = logging.getLogger(__name__)

class WebhookClient:
    """Sends transcript data to Go backend"""
    
    def __init__(self, webhook_url: str, secret: Optional[str] = None):
        self.webhook_url = webhook_url
        self.secret = secret
        self.session: Optional[aiohttp.ClientSession] = None
        
    async def __aenter__(self):
        self.session = aiohttp.ClientSession()
        return self
        
    async def __aexit__(self, exc_type, exc_val, exc_tb):
        if self.session:
            await self.session.close()
    
    async def send_started(self, call_id: str, transcript_id: str):
        """Notify backend that transcription started"""
        payload = {
            "call_id": call_id,
            "transcript_id": transcript_id,
            "event": "started",
        }
        await self._send(payload)
    
    async def send_segment(
        self,
        call_id: str,
        transcript_id: str,
        text: str,
        start_time_ms: int,
        end_time_ms: int,
        speaker_id: Optional[str] = None,
        speaker_name: Optional[str] = None,
        participant_identity: Optional[str] = None,
        confidence: Optional[float] = None,
        is_final: bool = True,
        words: Optional[str] = None,
    ):
        """Send a single transcript segment"""
        payload = {
            "call_id": call_id,
            "transcript_id": transcript_id,
            "event": "segment",
            "segment": {
                "text": text,
                "start_time_ms": start_time_ms,
                "end_time_ms": end_time_ms,
                "speaker_id": speaker_id,
                "speaker_name": speaker_name,
                "participant_identity": participant_identity,
                "confidence": confidence,
                "is_final": is_final,
                "words": words,
            }
        }
        await self._send(payload)
    
    async def send_segments_batch(
        self,
        call_id: str,
        transcript_id: str,
        segments: List[Dict[str, Any]]
    ):
        """Send multiple segments in batch"""
        payload = {
            "call_id": call_id,
            "transcript_id": transcript_id,
            "event": "segments",
            "segments": segments
        }
        await self._send(payload)
    
    async def send_completed(self, call_id: str, transcript_id: str):
        """Notify backend that transcription completed"""
        payload = {
            "call_id": call_id,
            "transcript_id": transcript_id,
            "event": "completed",
        }
        await self._send(payload)
    
    async def send_error(self, call_id: str, transcript_id: str, error: str):
        """Notify backend of transcription error"""
        payload = {
            "call_id": call_id,
            "transcript_id": transcript_id,
            "event": "error",
            "error": error,
        }
        await self._send(payload)
    
    async def _send(self, payload: Dict[str, Any]):
        """Internal method to send HTTP request"""
        if not self.session:
            logger.error("Session not initialized. Use 'async with' context manager.")
            return
        
        headers = {"Content-Type": "application/json"}
        if self.secret:
            headers["X-Webhook-Secret"] = self.secret
        
        try:
            async with self.session.post(
                self.webhook_url,
                json=payload,
                headers=headers,
                timeout=aiohttp.ClientTimeout(total=10)
            ) as response:
                if response.status != 200:
                    error_text = await response.text()
                    logger.error(
                        f"Webhook failed: {response.status} - {error_text}",
                        extra={"payload": payload}
                    )
                else:
                    logger.debug(f"Webhook sent successfully: {payload.get('event')}")
        except Exception as e:
            logger.error(f"Failed to send webhook: {e}", exc_info=True)
