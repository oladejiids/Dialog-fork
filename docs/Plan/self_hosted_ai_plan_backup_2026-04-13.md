# A100 40GB Self-Hosted AI Cutover (Realtime + Upload Captions + Summaries)

Backup updated: 2026-04-13

## Summary
- One private GCP VM: `a2-highgpu-1g` (A100 40GB), no public IP.
- LLM: `Qwen/Qwen3.5-9B` via vLLM in text-only mode.
- Realtime captions: Faster-Whisper `distil-large-v3` profile (`stt-live`).
- Uploaded video captions: Faster-Whisper `large-v3` profile (`stt-batch`).
- Internal authenticated gateway routes:
  - `/v1/chat/completions` -> vLLM
  - `/v1/audio/transcriptions` -> batch STT
  - `/ws/transcribe` -> live STT

## App Wiring
- Backend:
  - `TRANSCRIPT_PROVIDER=openai`
  - `SUMMARY_PROVIDER=openai`
  - `OPENAI_BASE_URL=http://<AI_VM_PRIVATE_IP>:8080/v1`
  - `OPENAI_API_KEY=<AI_GATEWAY_API_KEY>`
  - `SUMMARY_MODEL=Qwen/Qwen3.5-9B`
- Transcription agent:
  - `STT_PROVIDER=faster_whisper`
  - `FASTER_WHISPER_URL=http://<AI_VM_PRIVATE_IP>:8080`
  - `FASTER_WHISPER_API_KEY=<AI_GATEWAY_API_KEY>`

## Required Security Controls
- AI VM private-only ingress from Dialog VM identity/network tag.
- Admin access via IAP + OS Login.
- Tokens in Secret Manager, no hardcoded secrets in tracked files.
- Rotate exposed/deprecated API keys.

## Re-enable Image/Video Inputs Later
1. Remove `--language-model-only` from vLLM startup.
2. Add `--limit-mm-per-prompt image=2,video=1`.
3. Add `--allowed-local-media-path` only if local media paths are needed.
4. Reduce `--max-num-seqs` to `1` for first multimodal rollout.
5. Send OpenAI multimodal payloads (`type: image_url`, `type: video_url`) from callers.
