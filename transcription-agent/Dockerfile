FROM python:3.11-slim-bookworm

WORKDIR /app

RUN apt-get update && apt-get install -y \
    gcc \
    g++ \
    libc6-dev \
    libstdc++6 \
    libgcc-s1 \
    libglib2.0-0 \
    curl \
    wget \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt .

# Install livekit first with pre-built wheel (if available) to get the .so file
# Force reinstall to ensure we get the binary wheel, not a source build
RUN pip install --no-cache-dir --upgrade pip setuptools wheel && \
    pip install --no-cache-dir --only-binary :all: livekit || \
    pip install --no-cache-dir livekit

# Install remaining requirements
RUN pip install --no-cache-dir -r requirements.txt

# Copy and run script to download FFI library if missing
COPY download_ffi.py /tmp/download_ffi.py
RUN python /tmp/download_ffi.py || echo "FFI download script completed (may have failed, but continuing)"

COPY src/ ./src/

EXPOSE 8080

CMD ["python", "-m", "src.main", "start"]
