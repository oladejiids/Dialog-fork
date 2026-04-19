"""
Faster Whisper STT provider — WebSocket streaming mode.

Opens a persistent WebSocket to the self-hosted Faster Whisper server.
Audio frames are forwarded in real-time. The server runs VAD (voice activity
detection) and returns transcripts when speech segments naturally end.

Audio flow:
  LiveKit AudioFrame → push_frame() → WebSocket → Server VAD → transcribe → JSON result

Latency: ~0.8-1.2s (speech pause detection + GPU inference)
vs ~3s with the HTTP chunking approach.
"""

import asyncio
import json
import logging
from dataclasses import dataclass, field
from typing import Optional

import aiohttp
from livekit.agents.stt import SpeechEventType

logger = logging.getLogger(__name__)


@dataclass
class SpeechAlternative:
    """Compatible with livekit.agents.stt.SpeechData"""
    text: str
    confidence: float = 0.0
    language: str = ""
    avg_logprob: float = 0.0
    no_speech_prob: float = 0.0
    compression_ratio: float = 0.0
    duration_sec: float = 0.0


@dataclass
class SpeechEvent:
    """Compatible with livekit.agents.stt.SpeechEvent"""
    type: SpeechEventType
    alternatives: list = field(default_factory=list)


class FasterWhisperSTT:
    """
    STT provider that streams audio over WebSocket to a self-hosted
    Faster Whisper server with server-side VAD.

    Drop-in replacement for deepgram.STT / assemblyai.STT etc.
    """

    def __init__(
        self,
        *,
        url: str,
        api_key: Optional[str] = None,
        language: str = "en",
    ):
        self.url = url.rstrip("/")
        self.api_key = api_key
        self.language = language

    def stream(self) -> "FasterWhisperStream":
        return FasterWhisperStream(
            url=self.url,
            api_key=self.api_key,
            language=self.language,
        )


class FasterWhisperStream:
    """
    Streaming interface over WebSocket to Faster Whisper server.

    Interface contract (matches LiveKit STT plugins):
      - push_frame(frame)           # sync — called from audio feed task
      - async for event in stream   # async iter — consumed by event handler task
      - end_input()                 # sync — signals no more audio
      - await aclose()              # async — cleanup
    """

    def __init__(self, url: str, api_key: Optional[str], language: str):
        self._url = url
        self._api_key = api_key
        self._language = language

        # Async coordination
        self._frame_queue: asyncio.Queue = asyncio.Queue()
        self._event_queue: asyncio.Queue = asyncio.Queue()
        self._input_ended = False
        self._closed = False

        # Connection state
        self._session: Optional[aiohttp.ClientSession] = None
        self._ws: Optional[aiohttp.ClientWebSocketResponse] = None
        self._tasks: list[asyncio.Task] = []
        self._started = False

    def push_frame(self, frame) -> None:
        """Push an audio frame to be sent over WebSocket. Called synchronously."""
        if self._closed or self._input_ended:
            return
        self._frame_queue.put_nowait(frame)

    def end_input(self) -> None:
        """Signal that no more audio frames will be pushed."""
        self._input_ended = True

    def __aiter__(self):
        return self

    async def __anext__(self) -> SpeechEvent:
        if not self._started:
            self._started = True
            self._tasks.append(asyncio.create_task(self._run()))
        event = await self._event_queue.get()
        if event is None:
            raise StopAsyncIteration
        return event

    async def aclose(self) -> None:
        """Clean up WebSocket connection and tasks."""
        self._closed = True
        self._input_ended = True
        for task in self._tasks:
            if not task.done():
                task.cancel()
        for task in self._tasks:
            try:
                await task
            except (asyncio.CancelledError, Exception):
                pass
        if self._ws and not self._ws.closed:
            await self._ws.close()
        if self._session and not self._session.closed:
            await self._session.close()

    # ── Internal ────────────────────────────────────────────────────────

    async def _run(self) -> None:
        """Connect WebSocket and run send/receive loops concurrently."""
        self._session = aiohttp.ClientSession()

        # Build WebSocket URL from HTTP base URL
        ws_url = self._url.replace("http://", "ws://").replace("https://", "wss://")
        ws_url = f"{ws_url}/ws/transcribe"

        headers = {}
        if self._api_key:
            headers["Authorization"] = f"Bearer {self._api_key}"

        try:
            self._ws = await self._session.ws_connect(
                ws_url,
                headers=headers,
            )
            logger.info(f"Connected to Faster Whisper WebSocket: {ws_url}")

            send_task = asyncio.create_task(self._send_loop())
            recv_task = asyncio.create_task(self._receive_loop())
            self._tasks.extend([send_task, recv_task])

            # Wait for both to complete
            await asyncio.gather(send_task, recv_task, return_exceptions=True)

        except aiohttp.WSServerHandshakeError as e:
            logger.error(f"WebSocket handshake failed (check API key?): {e}")
        except aiohttp.ClientError as e:
            logger.error(f"WebSocket connection error: {e}")
        except Exception as e:
            logger.error(f"Faster Whisper WebSocket error: {e}", exc_info=True)
        finally:
            self._event_queue.put_nowait(None)
            if self._ws and not self._ws.closed:
                await self._ws.close()
            if self._session and not self._session.closed:
                await self._session.close()

    async def _send_loop(self) -> None:
        """Forward audio frames to the WebSocket. Sends config on first frame."""
        ws = self._ws
        if ws is None:
            return

        config_sent = False

        try:
            while True:
                # Wait for next frame (with timeout so we can check end_input)
                try:
                    frame = await asyncio.wait_for(
                        self._frame_queue.get(), timeout=0.1
                    )
                except asyncio.TimeoutError:
                    if self._input_ended and self._frame_queue.empty():
                        break
                    continue

                # Send audio format config on first frame
                if not config_sent:
                    config = {
                        "sample_rate": frame.sample_rate,
                        "channels": frame.num_channels,
                        "language": self._language,
                    }
                    await ws.send_json(config)
                    config_sent = True
                    logger.info(
                        f"Faster Whisper: streaming {frame.sample_rate}Hz "
                        f"{frame.num_channels}ch audio"
                    )

                # Send raw PCM audio bytes
                await ws.send_bytes(bytes(frame.data))

        except asyncio.CancelledError:
            raise
        except Exception as e:
            logger.error(f"Error in WebSocket send loop: {e}", exc_info=True)
        finally:
            # Close our end to signal the server we're done
            if ws and not ws.closed:
                await ws.close()

    async def _receive_loop(self) -> None:
        """Receive transcript results from the WebSocket."""
        ws = self._ws
        if ws is None:
            return

        try:
            async for msg in ws:
                if msg.type == aiohttp.WSMsgType.TEXT:
                    data = json.loads(msg.data)
                    text = (data.get("text") or "").strip()
                    if not text:
                        continue

                    event = SpeechEvent(
                        type=SpeechEventType.FINAL_TRANSCRIPT,
                        alternatives=[
                            SpeechAlternative(
                                text=text,
                                confidence=float(data.get("confidence", data.get("language_probability", 0.0))),
                                language=data.get("language", self._language),
                                avg_logprob=float(data.get("avg_logprob", 0.0)),
                                no_speech_prob=float(data.get("no_speech_prob", 0.0)),
                                compression_ratio=float(data.get("compression_ratio", 0.0)),
                                duration_sec=float(data.get("duration_sec", 0.0)),
                            )
                        ],
                    )
                    self._event_queue.put_nowait(event)
                    logger.debug(f'Faster Whisper: "{text}"')

                elif msg.type in (aiohttp.WSMsgType.CLOSED, aiohttp.WSMsgType.ERROR):
                    if msg.type == aiohttp.WSMsgType.ERROR:
                        logger.warning(f"WebSocket error: {ws.exception()}")
                    break

        except asyncio.CancelledError:
            raise
        except Exception as e:
            logger.error(f"Error in WebSocket receive loop: {e}", exc_info=True)
