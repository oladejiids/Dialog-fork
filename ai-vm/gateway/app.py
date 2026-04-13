import asyncio
import os
from typing import Dict

import httpx
import websockets
from fastapi import FastAPI, HTTPException, Request, Response, WebSocket
from starlette.websockets import WebSocketDisconnect

app = FastAPI(title="Dialog AI Gateway", version="1.0.0")

AI_GATEWAY_API_KEY = os.getenv("AI_GATEWAY_API_KEY", "").strip()
LLM_BASE_URL = os.getenv("LLM_BASE_URL", "http://llm-service:8000").rstrip("/")
STT_BATCH_BASE_URL = os.getenv("STT_BATCH_BASE_URL", "http://stt-batch:8001").rstrip("/")
STT_LIVE_WS_URL = os.getenv("STT_LIVE_WS_URL", "ws://stt-live:8002/ws/transcribe")
PROXY_TIMEOUT_SECONDS = float(os.getenv("PROXY_TIMEOUT_SECONDS", "1800"))

HOP_BY_HOP_HEADERS = {
    "connection",
    "keep-alive",
    "proxy-authenticate",
    "proxy-authorization",
    "te",
    "trailer",
    "transfer-encoding",
    "upgrade",
    "content-length",
}


def _check_auth(authorization: str) -> None:
    if not AI_GATEWAY_API_KEY:
        return

    expected = f"Bearer {AI_GATEWAY_API_KEY}"
    if authorization.strip() != expected:
        raise HTTPException(status_code=401, detail="invalid gateway token")


def _filtered_response_headers(headers: httpx.Headers) -> Dict[str, str]:
    filtered: Dict[str, str] = {}
    for key, value in headers.items():
        if key.lower() in HOP_BY_HOP_HEADERS:
            continue
        filtered[key] = value
    return filtered


async def _proxy_request(request: Request, upstream_url: str) -> Response:
    authorization = request.headers.get("authorization", "")
    _check_auth(authorization)

    body = await request.body()
    headers: Dict[str, str] = {}
    content_type = request.headers.get("content-type")
    if content_type:
        headers["content-type"] = content_type
    if authorization:
        headers["authorization"] = authorization

    timeout = httpx.Timeout(PROXY_TIMEOUT_SECONDS)
    async with httpx.AsyncClient(timeout=timeout) as client:
        upstream_response = await client.request(
            request.method,
            upstream_url,
            content=body,
            headers=headers,
        )

    return Response(
        content=upstream_response.content,
        status_code=upstream_response.status_code,
        headers=_filtered_response_headers(upstream_response.headers),
    )


@app.get("/health")
async def health() -> dict:
    return {"status": "ok"}


@app.post("/v1/chat/completions")
async def chat_completions(request: Request) -> Response:
    return await _proxy_request(request, f"{LLM_BASE_URL}/v1/chat/completions")


@app.post("/v1/audio/transcriptions")
async def audio_transcriptions(request: Request) -> Response:
    return await _proxy_request(request, f"{STT_BATCH_BASE_URL}/v1/audio/transcriptions")


@app.websocket("/ws/transcribe")
async def ws_transcribe(client_ws: WebSocket) -> None:
    authorization = client_ws.headers.get("authorization", "")
    try:
        _check_auth(authorization)
    except HTTPException:
        await client_ws.close(code=1008)
        return

    await client_ws.accept()

    try:
        async with websockets.connect(
            STT_LIVE_WS_URL,
            extra_headers={"Authorization": authorization} if authorization else None,
            max_size=None,
        ) as upstream_ws:
            async def client_to_upstream() -> None:
                while True:
                    message = await client_ws.receive()
                    message_type = message.get("type")

                    if message_type == "websocket.disconnect":
                        await upstream_ws.close()
                        return

                    text_payload = message.get("text")
                    if text_payload is not None:
                        await upstream_ws.send(text_payload)
                        continue

                    binary_payload = message.get("bytes")
                    if binary_payload is not None:
                        await upstream_ws.send(binary_payload)

            async def upstream_to_client() -> None:
                async for upstream_message in upstream_ws:
                    if isinstance(upstream_message, bytes):
                        await client_ws.send_bytes(upstream_message)
                    else:
                        await client_ws.send_text(upstream_message)

            await asyncio.gather(client_to_upstream(), upstream_to_client())
    except WebSocketDisconnect:
        return
    except Exception:
        try:
            await client_ws.close(code=1011)
        except Exception:
            pass
