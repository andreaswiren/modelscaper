# Headless Blender 5.2 LTS worker image (Debian glibc — never Alpine)
FROM debian:bookworm-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates curl xz-utils libgl1 libxi6 libxrender1 libxkbcommon0 libsm6 libice6 \
    && rm -rf /var/lib/apt/lists/*

# Non-root user for hardened execution
RUN useradd -m -u 10001 blenderworker
USER blenderworker
WORKDIR /app

COPY worker.py /app/worker.py

# Note: Mount or bake official Blender 5.2 LTS tarball at /opt/blender before running in Phase 2.
ENTRYPOINT ["python3", "/app/worker.py"]
