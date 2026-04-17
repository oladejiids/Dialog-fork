# Dialog Self-Hosted AI Stack (A100 40GB)

This stack deploys the exact cutover target:

- `llm-service` (vLLM + `Qwen/Qwen3.5-9B`, text-only mode)
- `stt-live` (Faster-Whisper, low-latency profile for live captions)
- `stt-batch` (Faster-Whisper, quality profile for uploaded video captions)
- `ai-gateway` (authenticated internal entrypoint)

## 1) Prerequisites

- VM type: `a2-highgpu-1g` (A100 40GB)
- Docker + Docker Compose plugin + NVIDIA container toolkit installed
- VM must be private (no public IP), reachable from Dialog VM via private VPC

## 2) Configure

```bash
cd ai-vm
cp .env.example .env
```

Set:

- `AI_GATEWAY_API_KEY` to a strong token
- `HUGGING_FACE_HUB_TOKEN` to your HF token
- Optional live-caption anti-hallucination tuning:
  - `STT_LIVE_NO_SPEECH_THRESHOLD`
  - `STT_LIVE_AVG_LOGPROB_THRESHOLD`
  - `STT_LIVE_COMPRESSION_RATIO_THRESHOLD`
  - `STT_LIVE_SUSPICIOUS_SHORT_PHRASES`

## 3) Start

```bash
docker compose --env-file .env -f docker-compose.a100.yml up -d --build
```

Gateway health:

```bash
curl -H "Authorization: Bearer $AI_GATEWAY_API_KEY" http://<AI_VM_PRIVATE_IP>:8080/health
```

## 4) App Wiring

Backend (`backend/.env` on Dialog VM):

```env
TRANSCRIPT_PROVIDER=openai
SUMMARY_PROVIDER=openai
OPENAI_BASE_URL=http://<AI_VM_PRIVATE_IP>:8080/v1
OPENAI_API_KEY=<same AI_GATEWAY_API_KEY>
SUMMARY_MODEL=Qwen/Qwen3.5-9B
```

Transcription agent (`transcription-agent/.env`):

```env
STT_PROVIDER=faster_whisper
FASTER_WHISPER_URL=http://<AI_VM_PRIVATE_IP>:8080
FASTER_WHISPER_API_KEY=<same AI_GATEWAY_API_KEY>
```

## 5) Security Baseline

- Keep AI VM ingress private-only (Dialog VM identity/network tag only).
- Store tokens in Secret Manager, not tracked env files.
- Use IAP + OS Login for administration.
- Keep gateway token rotation on a schedule.

## Re-enable Image/Video Inputs Later

1. Remove `--language-model-only` from `llm-service` command.
2. Add:
   - `--limit-mm-per-prompt image=2,video=1`
3. If local media paths are required, add:
   - `--allowed-local-media-path /models/media`
4. Reduce `--max-num-seqs` from `2` to `1` for first multimodal rollout.
5. Send OpenAI multimodal message content (`type: image_url`, `type: video_url`) from callers.
