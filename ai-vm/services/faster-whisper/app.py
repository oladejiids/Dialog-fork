import asyncio
import json
import math
import os
import tempfile
import time
from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional

import numpy as np
from fastapi import FastAPI, File, Form, Header, HTTPException, UploadFile, WebSocket, WebSocketDisconnect
from fastapi.responses import JSONResponse, PlainTextResponse
from faster_whisper import WhisperModel

app = FastAPI(title="Dialog Faster Whisper Service", version="1.0.0")

STT_MODE = os.getenv("STT_MODE", "batch").strip().lower()
STT_MODEL = os.getenv("STT_MODEL", "large-v3").strip()
STT_LANGUAGE = os.getenv("STT_LANGUAGE", "").strip() or None
STT_BEAM_SIZE = int(os.getenv("STT_BEAM_SIZE", "5"))
STT_VAD_FILTER = os.getenv("STT_VAD_FILTER", "true").strip().lower() == "true"
STT_API_KEY = os.getenv("STT_API_KEY", "").strip()
STT_DEVICE = os.getenv("STT_DEVICE", "cuda").strip()
STT_COMPUTE_TYPE = os.getenv("STT_COMPUTE_TYPE", "float16").strip()
HF_TOKEN = os.getenv("HF_TOKEN", "").strip()

# Live profile controls.
STT_SILENCE_MS = int(os.getenv("STT_SILENCE_MS", "450"))
STT_MIN_SPEECH_MS = int(os.getenv("STT_MIN_SPEECH_MS", "250"))
STT_RMS_THRESHOLD = int(os.getenv("STT_RMS_THRESHOLD", "450"))
STT_MAX_SEGMENT_SECONDS = int(os.getenv("STT_MAX_SEGMENT_SECONDS", "20"))
STT_LIVE_NO_SPEECH_THRESHOLD = float(os.getenv("STT_LIVE_NO_SPEECH_THRESHOLD", "0.60"))
STT_LIVE_AVG_LOGPROB_THRESHOLD = float(os.getenv("STT_LIVE_AVG_LOGPROB_THRESHOLD", "-1.20"))
STT_LIVE_COMPRESSION_RATIO_THRESHOLD = float(os.getenv("STT_LIVE_COMPRESSION_RATIO_THRESHOLD", "2.40"))
STT_LIVE_MIN_TEXT_CHARS = int(os.getenv("STT_LIVE_MIN_TEXT_CHARS", "3"))
STT_LIVE_SUSPICIOUS_SHORT_PHRASES = {
    phrase.strip().lower()
    for phrase in os.getenv(
        "STT_LIVE_SUSPICIOUS_SHORT_PHRASES",
        "thank you,thanks,bye,bye bye,ok,okay",
    ).split(",")
    if phrase.strip()
}
TARGET_SAMPLE_RATE = 16000

if HF_TOKEN:
    os.environ["HF_TOKEN"] = HF_TOKEN
    os.environ["HUGGING_FACE_HUB_TOKEN"] = HF_TOKEN


def _require_auth(authorization: Optional[str]) -> None:
    if not STT_API_KEY:
        return

    expected = f"Bearer {STT_API_KEY}"
    if (authorization or "").strip() != expected:
        raise HTTPException(status_code=401, detail="invalid transcription token")


def _build_segment_response(segments: List[Dict[str, Any]]) -> Dict[str, Any]:
    text = " ".join([segment["text"] for segment in segments]).strip()
    duration = max((segment["end"] for segment in segments), default=0.0)
    return {
        "task": "transcribe",
        "language": segments[0]["language"] if segments else (STT_LANGUAGE or "en"),
        "duration": duration,
        "segments": segments,
        "words": [],
        "text": text,
    }


def _safe_float(value: Any, default: float = 0.0) -> float:
    try:
        return float(value)
    except (TypeError, ValueError):
        return default


def _estimate_confidence(avg_logprob: float, no_speech_prob: float) -> float:
    base = math.exp(max(min(avg_logprob, 0.0), -5.0))
    adjusted = base * (1.0 - max(0.0, min(no_speech_prob, 1.0)))
    return max(0.0, min(adjusted, 1.0))


def _compute_live_metrics(transcript: Dict[str, Any]) -> Dict[str, float]:
    segments = transcript.get("segments", []) or []
    if not segments:
        return {
            "avg_logprob": -5.0,
            "compression_ratio": 0.0,
            "no_speech_prob": 1.0,
            "duration_sec": 0.0,
            "confidence": 0.0,
        }

    avg_logprob_values = [_safe_float(seg.get("avg_logprob"), -5.0) for seg in segments]
    compression_values = [_safe_float(seg.get("compression_ratio"), 0.0) for seg in segments]
    no_speech_values = [_safe_float(seg.get("no_speech_prob"), 1.0) for seg in segments]
    starts = [_safe_float(seg.get("start"), 0.0) for seg in segments]
    ends = [_safe_float(seg.get("end"), 0.0) for seg in segments]

    avg_logprob = sum(avg_logprob_values) / max(len(avg_logprob_values), 1)
    compression_ratio = max(compression_values) if compression_values else 0.0
    no_speech_prob = max(no_speech_values) if no_speech_values else 1.0
    duration_sec = max(0.0, max(ends, default=0.0) - min(starts, default=0.0))
    confidence = _estimate_confidence(avg_logprob, no_speech_prob)

    return {
        "avg_logprob": avg_logprob,
        "compression_ratio": compression_ratio,
        "no_speech_prob": no_speech_prob,
        "duration_sec": duration_sec,
        "confidence": confidence,
    }


def _normalize_text(text: str) -> str:
    lowered = (text or "").lower()
    lowered = "".join(ch if (ch.isalnum() or ch.isspace()) else " " for ch in lowered)
    return " ".join(lowered.split()).strip()


def _should_emit_live_transcript(text: str, metrics: Dict[str, float]) -> bool:
    normalized = _normalize_text(text)
    if len(normalized) < STT_LIVE_MIN_TEXT_CHARS:
        return False

    words = normalized.split()
    word_count = len(words)
    if word_count == 0:
        return False

    if metrics["avg_logprob"] <= STT_LIVE_AVG_LOGPROB_THRESHOLD and word_count <= 10:
        return False
    if metrics["compression_ratio"] >= STT_LIVE_COMPRESSION_RATIO_THRESHOLD and word_count <= 10:
        return False
    if metrics["no_speech_prob"] >= STT_LIVE_NO_SPEECH_THRESHOLD and word_count <= 5:
        return False
    if metrics["duration_sec"] <= 0.30 and word_count <= 2:
        return False

    if word_count <= 3 and normalized in STT_LIVE_SUSPICIOUS_SHORT_PHRASES:
        if metrics["no_speech_prob"] >= 0.35 or metrics["avg_logprob"] <= -0.80:
            return False

    return True


def _format_timestamp(seconds: float, for_srt: bool) -> str:
    milliseconds = int(round(seconds * 1000))
    hours = milliseconds // 3600000
    minutes = (milliseconds % 3600000) // 60000
    secs = (milliseconds % 60000) // 1000
    millis = milliseconds % 1000
    separator = "," if for_srt else "."
    return f"{hours:02d}:{minutes:02d}:{secs:02d}{separator}{millis:03d}"


def _to_srt(segments: List[Dict[str, Any]]) -> str:
    lines: List[str] = []
    for index, segment in enumerate(segments, start=1):
        lines.append(str(index))
        lines.append(f"{_format_timestamp(segment['start'], True)} --> {_format_timestamp(segment['end'], True)}")
        lines.append(segment["text"])
        lines.append("")
    return "\n".join(lines).strip() + "\n"


def _to_vtt(segments: List[Dict[str, Any]]) -> str:
    lines: List[str] = ["WEBVTT", ""]
    for segment in segments:
        lines.append(f"{_format_timestamp(segment['start'], False)} --> {_format_timestamp(segment['end'], False)}")
        lines.append(segment["text"])
        lines.append("")
    return "\n".join(lines).strip() + "\n"


def _decode_pcm_to_float32(pcm_bytes: bytes, sample_rate: int, channels: int) -> np.ndarray:
    audio = np.frombuffer(pcm_bytes, dtype=np.int16)
    if audio.size == 0:
        return np.zeros(0, dtype=np.float32)

    if channels > 1:
        trimmed = audio[: (audio.size // channels) * channels]
        audio = trimmed.reshape(-1, channels).mean(axis=1)

    audio = audio.astype(np.float32)
    if sample_rate != TARGET_SAMPLE_RATE and audio.size > 1:
        old_index = np.arange(audio.size, dtype=np.float32)
        new_size = max(1, int(audio.size * TARGET_SAMPLE_RATE / sample_rate))
        new_index = np.linspace(0, audio.size - 1, new_size, dtype=np.float32)
        audio = np.interp(new_index, old_index, audio).astype(np.float32)

    return audio / 32768.0


def _transcribe_audio_input(
    model: WhisperModel,
    audio_input: Any,
    language: Optional[str],
    beam_size: int,
    vad_filter: bool,
) -> Dict[str, Any]:
    try:
        segments_iter, info = model.transcribe(
            audio_input,
            language=language,
            beam_size=beam_size,
            vad_filter=vad_filter,
            condition_on_previous_text=False,
        )
    except ValueError as exc:
        # Faster-Whisper may raise on silent clips when auto language detection has no candidates.
        if "empty sequence" in str(exc).lower():
            return _build_segment_response([])
        raise

    language_out = (getattr(info, "language", None) or language or "en").strip()
    response_segments: List[Dict[str, Any]] = []
    for idx, segment in enumerate(segments_iter):
        text = (segment.text or "").strip()
        if not text:
            continue
        response_segments.append(
            {
                "id": idx,
                "seek": 0,
                "start": float(segment.start),
                "end": float(segment.end),
                "text": text,
                "tokens": [],
                "temperature": 0,
                "avg_logprob": _safe_float(getattr(segment, "avg_logprob", None), -5.0),
                "compression_ratio": _safe_float(getattr(segment, "compression_ratio", None), 0.0),
                "no_speech_prob": _safe_float(getattr(segment, "no_speech_prob", None), 1.0),
                "transient": False,
                "language": language_out,
            }
        )

    return _build_segment_response(response_segments)


@dataclass
class LiveSegmenter:
    sample_rate: int
    channels: int
    rms_threshold: int
    silence_ms: int
    min_speech_ms: int
    max_segment_seconds: int
    active: bool = False
    current_buffer: bytearray = field(default_factory=bytearray)
    speech_started_at: float = 0.0
    last_voice_at: float = 0.0

    def push(self, chunk: bytes) -> List[bytes]:
        if not chunk:
            return []

        now = time.monotonic()
        samples = np.frombuffer(chunk, dtype=np.int16)
        if samples.size == 0:
            return []

        rms = int(math.sqrt(float(np.mean(np.square(samples.astype(np.float32))))))
        voice = rms >= self.rms_threshold

        finalized: List[bytes] = []
        if voice:
            if not self.active:
                self.active = True
                self.current_buffer = bytearray()
                self.speech_started_at = now
            self.current_buffer.extend(chunk)
            self.last_voice_at = now
        elif self.active:
            self.current_buffer.extend(chunk)
            if (now - self.last_voice_at) * 1000 >= self.silence_ms:
                final_chunk = self._finalize()
                if final_chunk:
                    finalized.append(final_chunk)

        if self.active and (now - self.speech_started_at) >= self.max_segment_seconds:
            final_chunk = self._finalize()
            if final_chunk:
                finalized.append(final_chunk)

        return finalized

    def flush(self) -> Optional[bytes]:
        if not self.active:
            return None
        return self._finalize()

    def _finalize(self) -> Optional[bytes]:
        chunk = bytes(self.current_buffer)
        self.active = False
        self.current_buffer = bytearray()

        if not chunk:
            return None

        total_samples = len(chunk) / 2 / max(self.channels, 1)
        duration_ms = (total_samples / max(self.sample_rate, 1)) * 1000
        if duration_ms < self.min_speech_ms:
            return None
        return chunk


@app.on_event("startup")
async def startup() -> None:
    app.state.model = WhisperModel(
        STT_MODEL,
        device=STT_DEVICE,
        compute_type=STT_COMPUTE_TYPE,
    )


@app.get("/health")
async def health() -> Dict[str, Any]:
    return {"status": "ok", "mode": STT_MODE, "model": STT_MODEL}


@app.post("/v1/audio/transcriptions")
async def transcribe_file(
    file: UploadFile = File(...),
    model: str = Form(default="whisper-1"),
    language: Optional[str] = Form(default=None),
    response_format: str = Form(default="verbose_json"),
    authorization: Optional[str] = Header(default=None, alias="Authorization"),
) -> Any:
    del model
    _require_auth(authorization)

    suffix = os.path.splitext(file.filename or "audio")[1] or ".wav"
    with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as temp_file:
        temp_path = temp_file.name
        temp_file.write(await file.read())

    try:
        transcript = await asyncio.to_thread(
            _transcribe_audio_input,
            app.state.model,
            temp_path,
            language or STT_LANGUAGE,
            STT_BEAM_SIZE,
            STT_VAD_FILTER,
        )
    finally:
        try:
            os.remove(temp_path)
        except OSError:
            pass

    segments = transcript.get("segments", [])
    text = transcript.get("text", "")

    fmt = response_format.lower().strip()
    if fmt in ("", "verbose_json"):
        return JSONResponse(transcript)
    if fmt == "json":
        return JSONResponse({"text": text})
    if fmt == "text":
        return PlainTextResponse(text)
    if fmt == "srt":
        return PlainTextResponse(_to_srt(segments))
    if fmt == "vtt":
        return PlainTextResponse(_to_vtt(segments))

    return JSONResponse(transcript)


@app.websocket("/ws/transcribe")
async def ws_transcribe(websocket: WebSocket) -> None:
    try:
        _require_auth(websocket.headers.get("authorization"))
    except HTTPException:
        await websocket.close(code=1008)
        return

    await websocket.accept()

    config_message = await websocket.receive_text()
    try:
        config = json.loads(config_message)
    except json.JSONDecodeError:
        await websocket.close(code=1003)
        return

    sample_rate = int(config.get("sample_rate", 16000))
    channels = int(config.get("channels", 1))
    language = config.get("language") or STT_LANGUAGE

    segmenter = LiveSegmenter(
        sample_rate=sample_rate,
        channels=channels,
        rms_threshold=STT_RMS_THRESHOLD,
        silence_ms=STT_SILENCE_MS,
        min_speech_ms=STT_MIN_SPEECH_MS,
        max_segment_seconds=STT_MAX_SEGMENT_SECONDS,
    )

    async def process_chunk(raw_chunk: bytes) -> None:
        audio = _decode_pcm_to_float32(raw_chunk, sample_rate=sample_rate, channels=channels)
        if audio.size == 0:
            return

        transcript = await asyncio.to_thread(
            _transcribe_audio_input,
            app.state.model,
            audio,
            language,
            STT_BEAM_SIZE,
            False,
        )
        text = transcript.get("text", "").strip()
        if not text:
            return

        metrics = _compute_live_metrics(transcript)
        if not _should_emit_live_transcript(text, metrics):
            return

        await websocket.send_json(
            {
                "text": text,
                "language": transcript.get("language", language or "en"),
                "language_probability": 0.9,
                "confidence": metrics["confidence"],
                "avg_logprob": metrics["avg_logprob"],
                "compression_ratio": metrics["compression_ratio"],
                "no_speech_prob": metrics["no_speech_prob"],
                "duration_sec": metrics["duration_sec"],
            }
        )

    try:
        while True:
            message = await websocket.receive()
            if message.get("type") == "websocket.disconnect":
                break

            binary_data = message.get("bytes")
            if binary_data is None:
                continue

            for finalized in segmenter.push(binary_data):
                await process_chunk(finalized)
    except WebSocketDisconnect:
        pass
    finally:
        leftover = segmenter.flush()
        if leftover:
            try:
                await process_chunk(leftover)
            except Exception:
                pass
