# GCP GPU VM Setup Guide — AI Services Stack

> **Three independent AI microservices on a single A100 40GB VM (~$575/mo)**
>
> - **Qwen3.5-27B-FP8** (LLM) → OpenAI-compatible chat/completions API via SGLang — 8-bit precision, near-lossless quality
> - **Faster Whisper** (STT) → Audio transcription API — GPU-accelerated for live captions
> - **Kokoro** (TTS) → Text-to-speech API — CPU-based
>
> Each runs in its own container, on its own port, callable independently.

---

## Architecture

```
┌─────────────────────────────────────────────────────────────┐
│              GCP VM (a2-highgpu-1g)                         │
│              A100 40GB · 12 vCPU · 85GB RAM                 │
│                                                              │
│  ┌──────────────┐  ┌─────────────┐  ┌─────────────┐        │
│  │Qwen3.5-27B   │  │Faster Whisp.│  │   Kokoro    │        │
│  │  FP8 (SGLang)│  │   (STT)     │  │   (TTS)     │        │
│  │  :30000/v1   │  │  :8001      │  │  :8002/v1   │        │
│  │  ~29GB GPU   │  │  ~3GB GPU   │  │  CPU only   │        │
│  └──────────────┘  └─────────────┘  └─────────────┘        │
│                          │                                   │
│              ┌───────────┴───────────┐                      │
│              │   Nginx Reverse Proxy  │                      │
│              │       :80              │                      │
│              │                        │                      │
│              │  /llm/*  → :30000     │                      │
│              │  /stt/*  → :8001      │                      │
│              │  /tts/*  → :8002      │                      │
│              └────────────────────────┘                      │
└─────────────────────────────────────────────────────────────┘
                           │
            ┌──────────────┼──────────────┐
            │              │              │
     Your Platform    Agent VM       Future Services
     (AI SDK agent)  (LiveKit STT)
```

**VRAM Budget (actual measured):**

| Service | Model | VRAM |
|---------|-------|------|
| Qwen3.5-27B-FP8 | `Qwen/Qwen3.5-27B-FP8` | ~29GB |
| Faster Whisper (GPU) | `distil-large-v3` | ~3GB |
| Kokoro TTS | CPU only | 0GB |
| **Total** | | **~32GB / 40GB ✅** |

~8GB free for KV cache — supports ~23K context tokens.

**Monthly Cost: ~$575** ($540 VM + $34 disk)

---

## Step 1 — Prerequisites

Before you start, make sure you have:

1. **A GCP project with billing enabled**
2. **GPU quota** — you need NVIDIA A100 quota in your target region.
   - Go to: `IAM & Admin → Quotas`
   - Filter by: `Service: Compute Engine API` then search `NVIDIA A100`
   - If the region you need shows 0 quota, check the box → Edit Quotas → request 1
   - Justification: *"Running AI inference services (LLM, STT, TTS) on A100. Need 1 GPU."*
3. **`gcloud` CLI** installed locally, OR use **Cloud Shell** (terminal icon top-right in GCP Console)
4. **A VPC network** — check at `VPC network → VPC networks`. Note the network and subnet names.
5. **Hugging Face account** (free) — create a token at https://huggingface.co/settings/tokens

---

## Step 2 — Create the VM

Run this from your local terminal or Cloud Shell (single line — safe to paste):

```bash
gcloud compute instances create ai-services --project=ascents-445918 --zone=us-central1-a --machine-type=a2-highgpu-1g --boot-disk-size=300GB --boot-disk-type=pd-ssd --image-family=common-cu128-ubuntu-2204-nvidia-570 --image-project=deeplearning-platform-release --maintenance-policy=TERMINATE --metadata="install-nvidia-driver=True" --tags=ai-services --scopes="compute-ro,storage-ro,logging-write,monitoring-write" --network=ascents-network2 --subnet=ascents-network2
```

> **Customize for your setup:** Replace `ascents-445918` with your project ID, `ascents-network2` with your network/subnet names, and `us-central1-a` with your preferred zone.

**What you're getting:**
- `a2-highgpu-1g` — 1× NVIDIA A100 40GB, 12 vCPUs, 85GB RAM
- `300GB SSD` — room for models (~29GB Qwen FP8 + ~3GB Whisper + ~1GB Kokoro + OS)
- Ubuntu 22.04 with NVIDIA driver 570, CUDA 12.8
- `TERMINATE` maintenance — GPU VMs can't live-migrate, so GCP stops the VM instead (rare)

The disk size warning is harmless — the OS auto-resizes to use all 300GB.

---

## Step 3 — SSH In and Verify

```bash
gcloud compute ssh ai-services --project=ascents-445918 --zone=us-central1-a
```

Once you're in, verify the GPU:

```bash
nvidia-smi
```

You should see `NVIDIA A100-SXM4-40GB` with `40960MiB` of memory.

---

## Step 4 — Install Docker + NVIDIA Container Toolkit

Run these commands **one at a time** (Cloud Shell can cut multi-line pastes):

**Install Docker prerequisites:**
```bash
sudo apt-get update && sudo apt-get install -y ca-certificates curl gnupg
```

**Add Docker's official GPG key and repo:**
```bash
sudo install -m 0755 -d /etc/apt/keyrings
```

```bash
curl -fsSL https://download.docker.com/linux/ubuntu/gpg | sudo gpg --dearmor -o /etc/apt/keyrings/docker.gpg
```

```bash
echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] https://download.docker.com/linux/ubuntu $(lsb_release -cs) stable" | sudo tee /etc/apt/sources.list.d/docker.list
```

**Install Docker:**
```bash
sudo apt-get update && sudo apt-get install -y docker-ce docker-ce-cli containerd.io docker-compose-plugin
```

**Add NVIDIA container toolkit GPG key:**
```bash
curl -fsSL https://nvidia.github.io/libnvidia-container/gpgkey | sudo gpg --dearmor -o /usr/share/keyrings/nvidia-container-toolkit-keyring.gpg
```

**Add NVIDIA container toolkit repo:**
```bash
curl -s -L https://nvidia.github.io/libnvidia-container/stable/deb/nvidia-container-toolkit.list | sed 's#deb https://#deb [signed-by=/usr/share/keyrings/nvidia-container-toolkit-keyring.gpg] https://#g' | sudo tee /etc/apt/sources.list.d/nvidia-container-toolkit.list
```

**Install NVIDIA container toolkit:**
```bash
sudo apt-get update && sudo apt-get install -y nvidia-container-toolkit
```

**Configure Docker to use NVIDIA runtime:**
```bash
sudo nvidia-ctk runtime configure --runtime=docker && sudo systemctl restart docker
```

**Let your user run Docker without sudo:**
```bash
sudo usermod -aG docker $USER && newgrp docker
```

**Verify Docker can see the GPU:**
```bash
docker run --rm --gpus all nvidia/cuda:12.4.0-base-ubuntu22.04 nvidia-smi
```

If that shows the A100 GPU, you're good to go.

---

## Step 5 — Create the Project Files

```bash
mkdir -p ~/ai-services/{whisper,nginx}
cd ~/ai-services
```

### 5.1 — `.env`

```bash
cat > .env << 'EOF'
# Hugging Face token (needed to download models)
HF_TOKEN=hf_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx

# Shared API key for all services
# Generate one: openssl rand -hex 32
API_KEY=your-secret-api-key-here
EOF
```

**Fill in your actual values:**
```bash
# Generate a random API key and print it
openssl rand -hex 32
# Copy the output, then edit .env:
nano .env
# Paste your HF token from https://huggingface.co/settings/tokens
# Paste the generated API key
# Save: Ctrl+O, Enter, Ctrl+X
```

### 5.2 — `docker-compose.yml`

```bash
cat > docker-compose.yml << 'COMPOSE'
services:

  # ─────────────────────────────────────────────────────
  # SERVICE 1: Qwen3.5-27B-FP8 via SGLang
  # OpenAI-compatible API at :30000/v1
  # ─────────────────────────────────────────────────────
  qwen:
    image: lmsysorg/sglang:latest
    container_name: qwen35-27b
    restart: unless-stopped
    ports:
      - "30000:30000"
    volumes:
      - huggingface-cache:/root/.cache/huggingface
    environment:
      - HF_TOKEN=${HF_TOKEN}
    deploy:
      resources:
        reservations:
          devices:
            - driver: nvidia
              count: 1
              capabilities: [gpu]
    ipc: host
    command: >
      python3 -m sglang.launch_server
      --model-path Qwen/Qwen3.5-27B-FP8
      --port 30000
      --host 0.0.0.0
      --context-length 16384
      --mem-fraction-static 0.85
      --reasoning-parser qwen3
      --tool-call-parser qwen3_coder
      --api-key ${API_KEY}
    healthcheck:
      test: ["CMD", "curl", "-f", "http://localhost:30000/health"]
      interval: 30s
      timeout: 10s
      retries: 5
      start_period: 600s

  # ─────────────────────────────────────────────────────
  # SERVICE 2: Faster Whisper (STT) — GPU accelerated
  # REST API at :8001
  # ─────────────────────────────────────────────────────
  whisper:
    build:
      context: ./whisper
      dockerfile: Dockerfile
    container_name: faster-whisper-stt
    restart: unless-stopped
    ports:
      - "8001:8001"
    volumes:
      - whisper-cache:/root/.cache
    deploy:
      resources:
        reservations:
          devices:
            - driver: nvidia
              count: 1
              capabilities: [gpu]
    ipc: host
    environment:
      - API_KEY=${API_KEY}
    healthcheck:
      test: ["CMD", "curl", "-f", "http://localhost:8001/health"]
      interval: 30s
      timeout: 10s
      retries: 3
      start_period: 180s

  # ─────────────────────────────────────────────────────
  # SERVICE 3: Kokoro TTS (CPU)
  # OpenAI-compatible TTS API at :8002/v1
  # ─────────────────────────────────────────────────────
  kokoro:
    image: ghcr.io/remsky/kokoro-fastapi-cpu:v0.2.2
    container_name: kokoro-tts
    restart: unless-stopped
    ports:
      - "8002:8880"
    environment:
      - KOKORO_API_KEY=${API_KEY}
    healthcheck:
      test: ["CMD", "curl", "-f", "http://localhost:8880/health"]
      interval: 30s
      timeout: 10s
      retries: 3
    # Kokoro runs on CPU only — no GPU reservation

  # ─────────────────────────────────────────────────────
  # NGINX: Reverse proxy
  # ─────────────────────────────────────────────────────
  nginx:
    image: nginx:alpine
    container_name: nginx-proxy
    restart: unless-stopped
    ports:
      - "80:80"
    volumes:
      - ./nginx/nginx.conf:/etc/nginx/nginx.conf:ro
    depends_on:
      - qwen
      - whisper
      - kokoro

volumes:
  huggingface-cache:
  whisper-cache:
COMPOSE
```

### 5.3 — Faster Whisper Dockerfile

```bash
cat > whisper/Dockerfile << 'DOCKERFILE'
FROM nvidia/cuda:12.4.0-runtime-ubuntu22.04

RUN apt-get update && apt-get install -y \
    python3 python3-pip curl ffmpeg \
    && rm -rf /var/lib/apt/lists/*

RUN pip3 install \
    faster-whisper \
    fastapi \
    uvicorn \
    python-multipart

COPY server.py /app/server.py
WORKDIR /app

EXPOSE 8001
CMD ["python3", "-m", "uvicorn", "server:app", "--host", "0.0.0.0", "--port", "8001"]
DOCKERFILE
```

> **Note:** Must use `runtime` image, not `base` — the base image is missing cuBLAS which Whisper needs for GPU inference.

### 5.4 — Faster Whisper Server

```bash
cat > whisper/server.py << 'PYSERVER'
import os
import tempfile
import time
from fastapi import FastAPI, UploadFile, File, Header, HTTPException, Query
from fastapi.responses import JSONResponse
from faster_whisper import WhisperModel

app = FastAPI(title="Faster Whisper STT Service")

API_KEY = os.environ.get("API_KEY", "")

model = None

@app.on_event("startup")
def load_model():
    global model
    print("Loading Whisper distil-large-v3 model on GPU...")
    model = WhisperModel(
        "distil-large-v3",
        device="cuda",
        compute_type="float16"
    )
    print("Model loaded!")

@app.get("/health")
def health():
    return {"status": "ok", "model": "distil-large-v3", "device": "cuda"}

@app.post("/transcribe")
async def transcribe(
    file: UploadFile = File(...),
    language: str = Query(None, description="Language code, e.g. 'en'. Auto-detect if omitted."),
    authorization: str = Header(None)
):
    if API_KEY:
        token = (authorization or "").replace("Bearer ", "")
        if token != API_KEY:
            raise HTTPException(status_code=401, detail="Invalid API key")

    suffix = os.path.splitext(file.filename or ".wav")[1]
    with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as tmp:
        content = await file.read()
        tmp.write(content)
        tmp_path = tmp.name

    try:
        start = time.time()

        segments, info = model.transcribe(
            tmp_path,
            language=language,
            beam_size=5,
            vad_filter=True,
            vad_parameters=dict(
                min_silence_duration_ms=500
            )
        )

        result_segments = []
        full_text = []
        for seg in segments:
            result_segments.append({
                "start": round(seg.start, 2),
                "end": round(seg.end, 2),
                "text": seg.text.strip()
            })
            full_text.append(seg.text.strip())

        elapsed = round(time.time() - start, 2)

        return JSONResponse({
            "text": " ".join(full_text),
            "segments": result_segments,
            "language": info.language,
            "language_probability": round(info.language_probability, 2),
            "duration_seconds": round(info.duration, 2),
            "processing_seconds": elapsed
        })

    finally:
        os.unlink(tmp_path)


@app.post("/transcribe/stream")
async def transcribe_stream(
    file: UploadFile = File(...),
    language: str = Query(None),
    authorization: str = Header(None)
):
    """Same as /transcribe but streams segments as NDJSON."""
    from fastapi.responses import StreamingResponse
    import json

    if API_KEY:
        token = (authorization or "").replace("Bearer ", "")
        if token != API_KEY:
            raise HTTPException(status_code=401, detail="Invalid API key")

    suffix = os.path.splitext(file.filename or ".wav")[1]
    with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as tmp:
        content = await file.read()
        tmp.write(content)
        tmp_path = tmp.name

    def generate():
        try:
            segments, info = model.transcribe(
                tmp_path, language=language,
                beam_size=5, vad_filter=True
            )
            for seg in segments:
                yield json.dumps({
                    "start": round(seg.start, 2),
                    "end": round(seg.end, 2),
                    "text": seg.text.strip()
                }) + "\n"
        finally:
            os.unlink(tmp_path)

    return StreamingResponse(generate(), media_type="application/x-ndjson")
PYSERVER
```

### 5.5 — Nginx Config

```bash
cat > nginx/nginx.conf << 'NGINX'
events {
    worker_connections 1024;
}

http {
    client_max_body_size 100M;

    proxy_read_timeout 300s;
    proxy_send_timeout 300s;
    proxy_connect_timeout 10s;

    upstream qwen {
        server qwen:30000;
    }

    upstream whisper {
        server whisper:8001;
    }

    upstream kokoro {
        server kokoro:8880;
    }

    server {
        listen 80;

        # LLM — POST http://<IP>/llm/v1/chat/completions
        location /llm/ {
            proxy_pass http://qwen/;
            proxy_set_header Host $host;
            proxy_set_header X-Real-IP $remote_addr;

            # SSE streaming support
            proxy_buffering off;
            proxy_cache off;
            proxy_set_header Connection '';
            proxy_http_version 1.1;
            chunked_transfer_encoding off;
        }

        # STT — POST http://<IP>/stt/transcribe
        location /stt/ {
            proxy_pass http://whisper/;
            proxy_set_header Host $host;
            proxy_set_header X-Real-IP $remote_addr;
        }

        # TTS — POST http://<IP>/tts/v1/audio/speech
        location /tts/ {
            proxy_pass http://kokoro/;
            proxy_set_header Host $host;
            proxy_set_header X-Real-IP $remote_addr;
        }

        # Health check
        location /health {
            return 200 '{"status": "ok"}';
            add_header Content-Type application/json;
        }
    }
}
NGINX
```

---

## Step 6 — Launch Everything

```bash
cd ~/ai-services
docker compose up -d
```

Watch logs (Ctrl+C to exit, services keep running):
```bash
docker compose logs -f
```

**First-run timeline:**
1. **Kokoro** — starts in ~30 seconds
2. **Whisper** — downloads `distil-large-v3` (~3GB), starts in ~2-3 minutes
3. **Qwen3.5-27B-FP8** — downloads model (~29GB), loads weights (~80s), captures CUDA graphs (~2-3 min). Total ~15-20 minutes first run.

Wait for all services to show healthy:
```bash
docker compose ps
```

Expected output:
```
NAME                 STATUS
qwen35-27b          Up (healthy)
faster-whisper-stt   Up (healthy)
kokoro-tts           Up (healthy)
nginx-proxy          Up
```

If Qwen takes a while, check the logs — it downloads the model on first run:
```bash
docker compose logs -f qwen
```

Look for `Server is ready` to confirm it's up.

---

## Step 7 — Test Each Service

Replace `YOUR_API_KEY` with the API key from your `.env` file.

### 7.1 — Test LLM (Qwen3.5-27B)

```bash
curl http://localhost/llm/v1/chat/completions -H "Content-Type: application/json" -H "Authorization: Bearer YOUR_API_KEY" -d '{"model": "Qwen/Qwen3.5-27B-FP8", "messages": [{"role": "user", "content": "Say hello in 3 languages"}], "max_tokens": 256}'
```

### 7.2 — Test STT (Faster Whisper)

```bash
sudo apt-get install -y sox
sox -n test.wav synth 3 sine 440 rate 16000
curl -X POST http://localhost/stt/transcribe -H "Authorization: Bearer YOUR_API_KEY" -F "file=@test.wav"
```

### 7.3 — Test TTS (Kokoro)

```bash
curl http://localhost/tts/v1/audio/speech -H "Content-Type: application/json" -H "Authorization: Bearer YOUR_API_KEY" -d '{"model": "kokoro", "input": "Hello, this is a test.", "voice": "af_heart"}' --output test_speech.mp3
ls -la test_speech.mp3
```

---

## Step 8 — Firewall Setup

Choose ONE of these options. Run from your **local terminal** (not the VM).

### Option A: Internal VPC only (recommended)

Your other GCP VMs can reach this VM via internal IP. No internet exposure.

```bash
gcloud compute firewall-rules create allow-ai-internal --project=ascents-445918 --network=ascents-network2 --allow=tcp:80 --source-ranges=10.128.0.0/9 --target-tags=ai-services
```

Find your VM's internal IP:
```bash
gcloud compute instances describe ai-services --project=ascents-445918 --zone=us-central1-a --format="get(networkInterfaces[0].networkIP)"
```

### Option B: Specific external IPs only

```bash
gcloud compute firewall-rules create allow-ai-restricted --project=ascents-445918 --network=ascents-network2 --allow=tcp:80 --source-ranges=YOUR.IP.HERE/32 --target-tags=ai-services
```

### Option C: IAP Tunnel (zero open ports)

From your local machine:
```bash
gcloud compute ssh ai-services --project=ascents-445918 --zone=us-central1-a -- -L 8080:localhost:80
```
Then access at `http://localhost:8080`.

---

## Step 9 — Use From Your Platform

Replace `<INTERNAL_IP>` with the IP from Step 8.

### From TypeScript (AI SDK / Vercel AI SDK)

```typescript
import { createOpenAI } from '@ai-sdk/openai';
import { generateText } from 'ai';

const qwen = createOpenAI({
  baseURL: 'http://<INTERNAL_IP>/llm/v1',
  apiKey: 'YOUR_API_KEY',
});

const result = await generateText({
  model: qwen('Qwen/Qwen3.5-27B-FP8'),
  prompt: 'Summarize this customer ticket...',
});
```

### From Python (OpenAI SDK)

```python
from openai import OpenAI

# LLM
client = OpenAI(
    base_url="http://<INTERNAL_IP>/llm/v1",
    api_key="YOUR_API_KEY"
)
response = client.chat.completions.create(
    model="Qwen/Qwen3.5-27B-FP8",
    messages=[{"role": "user", "content": "Hello"}]
)

# TTS
tts_client = OpenAI(
    base_url="http://<INTERNAL_IP>/tts/v1",
    api_key="YOUR_API_KEY"
)
speech = tts_client.audio.speech.create(
    model="kokoro",
    input="Your report is ready.",
    voice="af_heart"
)
speech.stream_to_file("output.mp3")
```

### STT from any language

```bash
curl -X POST http://<INTERNAL_IP>/stt/transcribe -H "Authorization: Bearer YOUR_API_KEY" -F "file=@recording.wav" -F "language=en"
```

---

## Operations Cheatsheet

```bash
# ── Status ───────────────────────────────────────
docker compose ps                    # service status
docker stats                         # live CPU/memory
nvidia-smi                           # GPU memory usage

# ── Logs ─────────────────────────────────────────
docker compose logs -f qwen          # LLM logs
docker compose logs -f whisper       # STT logs
docker compose logs -f kokoro        # TTS logs

# ── Restart a single service ─────────────────────
docker compose restart whisper

# ── Update a service ─────────────────────────────
docker compose pull qwen             # pull latest SGLang image
docker compose up -d qwen            # recreate with new image

# ── Stop everything ──────────────────────────────
docker compose down

# ── Nuclear reset (removes cached models too) ────
docker compose down -v
```

---

## Cost Management — Stop/Start VM

**Stop the VM** (saves ~$540/mo — you only pay for the disk at ~$34/mo):
```bash
gcloud compute instances stop ai-services --project=ascents-445918 --zone=us-central1-a
```

**Start the VM** (services auto-restart via `restart: unless-stopped`):
```bash
gcloud compute instances start ai-services --project=ascents-445918 --zone=us-central1-a
```

After starting, SSH in and verify services come back:
```bash
gcloud compute ssh ai-services --project=ascents-445918 --zone=us-central1-a
cd ~/ai-services && docker compose ps
```

---

## Endpoints Summary

| Service | Endpoint | Protocol |
|---------|----------|----------|
| **LLM** | `http://<IP>/llm/v1/chat/completions` | OpenAI-compatible |
| **LLM** | `http://<IP>/llm/v1/completions` | OpenAI-compatible |
| **STT** | `http://<IP>/stt/transcribe` | Multipart file upload |
| **STT** | `http://<IP>/stt/transcribe/stream` | NDJSON stream |
| **TTS** | `http://<IP>/tts/v1/audio/speech` | OpenAI-compatible |
| **Health** | `http://<IP>/health` | JSON |

All endpoints require `Authorization: Bearer YOUR_API_KEY` header (except `/health`).

---

## Adding Future Services

Add a block to `docker-compose.yml` and a location to `nginx.conf`:

```yaml
# docker-compose.yml — add under services:
  newservice:
    image: some/image:latest
    container_name: newservice
    restart: unless-stopped
    ports:
      - "8003:8003"
```

```nginx
# nginx.conf — add upstream + location:
upstream newservice {
    server newservice:8003;
}
location /newservice/ {
    proxy_pass http://newservice/;
    proxy_set_header Host $host;
}
```

Then:
```bash
docker compose up -d
docker exec nginx-proxy nginx -s reload
```

---

## Troubleshooting

**Qwen won't start / OOM:**
```bash
docker compose logs qwen | tail -50
```
If you see CUDA OOM, reduce context length: change `--context-length 16384` to `--context-length 8192` in docker-compose.yml, or reduce `--mem-fraction-static 0.85` to `0.80`.

**Whisper returns errors:**
```bash
docker compose logs whisper | tail -20
```
Most common: model still downloading. Wait for "Model loaded!" in logs. If you see `libcublas.so.12 not found`, make sure the Dockerfile uses `nvidia/cuda:12.4.0-runtime-ubuntu22.04` (not `-base-`).

**Can't connect from other VMs:**
```bash
gcloud compute firewall-rules list --project=ascents-445918 --filter="name~ai"
curl http://<INTERNAL_IP>/health
```

**502 Bad Gateway from nginx:**
Check that nginx.conf has `server qwen:30000` (not port 8000). SGLang uses port 30000 by default.

**GPU not visible in container:**
```bash
docker info | grep -i runtime
```
Should show `nvidia`. If not:
```bash
sudo nvidia-ctk runtime configure --runtime=docker && sudo systemctl restart docker
```

---

## Why SGLang over vLLM?

Qwen3.5 uses a new hybrid architecture (Gated Delta Networks + MoE) with model type `Qwen3_5ForConditionalGeneration`. As of Feb 2026, vLLM 0.15.1 does not support this architecture. SGLang has native support and is recommended in Qwen's official documentation. SGLang serves an identical OpenAI-compatible API, so no client code changes are needed.

---

## Migration from L4 VM

If you're migrating from the previous L4 setup:

1. **Stop the old VM** to save costs:
   ```bash
   gcloud compute instances stop ai-services-old --project=ascents-445918 --zone=us-central1-a
   ```
2. **No data to migrate** — models are re-downloaded on first run. Just copy your `.env` file values (HF_TOKEN and API_KEY).
3. **Update your platform code** — change the model name from `Qwen/Qwen3-32B-AWQ` to `Qwen/Qwen3.5-27B-FP8` and update the internal IP if it changed.
4. **Delete the old VM** once everything is verified:
   ```bash
   gcloud compute instances delete ai-services-old --project=ascents-445918 --zone=us-central1-a
   ```
