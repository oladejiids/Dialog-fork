# GCP A100 40GB Setup for Self-Hosted Dialog AI

This document mirrors the implementation in [`ai-vm/README.md`](ai-vm/README.md) and [`ai-vm/docker-compose.a100.yml`](ai-vm/docker-compose.a100.yml).

## Target

- One private GCP VM: `a2-highgpu-1g`
- No public IP
- Services on the VM:
  - `llm-service` (vLLM, `Qwen/Qwen3.5-9B`, text-only)
  - `stt-live` (Faster-Whisper `distil-large-v3`)
  - `stt-batch` (Faster-Whisper `large-v3`)
  - `ai-gateway` (auth + routing)

## Quick Steps

1. Provision VM: `a2-highgpu-1g` with NVIDIA drivers and Docker/NVIDIA toolkit.
2. Copy the `ai-vm/` directory to the VM.
3. Configure `ai-vm/.env` from `ai-vm/.env.example`.
4. Start stack:
   - `docker compose --env-file .env -f docker-compose.a100.yml up -d --build`
5. Point Dialog services to gateway private URL:
   - Backend: `OPENAI_BASE_URL=http://<AI_VM_PRIVATE_IP>:8080/v1`
   - Transcription agent: `FASTER_WHISPER_URL=http://<AI_VM_PRIVATE_IP>:8080`

## Security Requirements

- Keep VM private-only ingress from Dialog VM identity/network tag.
- Use Secret Manager for `AI_GATEWAY_API_KEY` and HF token.
- Use IAP + OS Login for SSH/admin.
- Rotate all previously exposed API keys.

## Multimodal Re-enable (Later)

When enabling image/video input in vLLM:

1. Remove `--language-model-only`
2. Add `--limit-mm-per-prompt image=2,video=1`
3. Optionally add `--allowed-local-media-path <path>`
4. Reduce `--max-num-seqs` from `2` to `1` initially
