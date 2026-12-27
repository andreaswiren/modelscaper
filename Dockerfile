# syntax=docker/dockerfile:1.7

# Pin latest Node.js v26 LTS (Lithium) secure release (26.15.1: fixes Dec 17 JSON.parse CVE + Dec 9 OpenSSL 3.5.10/HTTP2/TLS CVEs)
FROM node:26.15.1-trixie-slim AS base
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN npm install -g pnpm@12.31.0
WORKDIR /app

FROM base AS builder
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml tsconfig.base.json ./
COPY packages/schema/package.json packages/schema/
COPY packages/providers/package.json packages/providers/
COPY packages/core/package.json packages/core/
COPY packages/motion/package.json packages/motion/
COPY packages/export/package.json packages/export/
COPY packages/assistant/package.json packages/assistant/
COPY apps/artifact/package.json apps/artifact/
COPY apps/mcp/package.json apps/mcp/

RUN pnpm install --frozen-lockfile

COPY packages ./packages
COPY apps ./apps
COPY workers/sculta/gearRecipes.mjs ./workers/sculta/gearRecipes.mjs

RUN pnpm --filter @modelscaper/artifact build

# Minimal runtime server deps for Studio auth + GitHub Copilot SDK (SQLite & scrypt/AES/TOTP are native Node 26 built-ins)
FROM node:26.15.1-trixie-slim AS studio-server-deps
WORKDIR /deps
RUN printf '{"name":"modelscaper-studio-runtime","private":true,"type":"module","dependencies":{"@simplewebauthn/server":"14.2.1","qrcode":"1.5.4","@github/copilot-sdk":"1.0.34"}}\n' > package.json \
  && npm install --omit=dev --ignore-scripts --no-audit --no-fund

# Built-in Google GNM V4 (Apache 2.0) CPU NumPy runtime + pre-warmed checkpoints & default Body/Head V4 GLBs (zero external API keys required)
FROM node:26.15.1-trixie-slim AS gnm-builder
ENV GNM_CACHE_DIR=/opt/gnm/cache
WORKDIR /opt/gnm
RUN apt-get update \
  && apt-get upgrade -y --no-install-recommends \
  && apt-get install -y --no-install-recommends python3 python3-venv python3-pip git ca-certificates \
  && rm -rf /var/lib/apt/lists/* \
  && git clone --depth 1 https://github.com/google/GNM.git /opt/gnm/repo \
  && rm -rf /opt/gnm/repo/.git \
  && python3 -m venv /opt/gnm/.venv \
  && /opt/gnm/.venv/bin/pip install --no-cache-dir --upgrade pip setuptools wheel \
  && /opt/gnm/.venv/bin/pip install --no-cache-dir \
     numpy scipy "Pillow>=10.1" absl-py "etils[epath,enp]" immutabledict jaxtyping typing_extensions importlib_resources trimesh pygltflib einops \
  && /opt/gnm/.venv/bin/pip install --no-cache-dir --no-deps /opt/gnm/repo \
  && mkdir -p /opt/gnm/cache /opt/gnm/builtin-generated

COPY workers/gnm/gnm_service.py /opt/gnm/gnm_service.py
RUN /opt/gnm/.venv/bin/python /opt/gnm/gnm_service.py --variant all --out-dir /opt/gnm/builtin-generated

# Target 1: Hardened ModelScaper Studio Web App + Built-in Google GNM V4 + Headless Agent CLIs + Audited Skills Repo + Auth DB + API/MCP Gateway (Node.js 26.15.1 LTS, non-root)
FROM node:26.15.1-trixie-slim AS studio
WORKDIR /app
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000 \
    AUTH_DB_PATH=/data/modelscaper.db \
    GENERATED_DIR=/data/generated \
    BUILTIN_GENERATED_DIR=/app/builtin-generated \
    GNM_PYTHON=/opt/gnm/.venv/bin/python \
    GNM_SCRIPT=/app/workers/gnm/gnm_service.py \
    GNM_CACHE_DIR=/opt/gnm/cache \
    CLAUDE_CONFIG_DIR=/data/cli/claude \
    CODEX_HOME=/data/cli/codex \
    COPILOT_HOME=/data/cli/copilot \
    AGY_HOME=/data/cli/agy \
    COPILOT_AUTO_UPDATE=false \
    PUBLIC_URL=https://modelscaper.lab60.andreaswiren.se \
    MCP_UPSTREAM_URL=http://mcp:3001 \
    SCULTA_UPSTREAM_URL=http://sculta:3002

RUN apt-get update \
  && apt-get upgrade -y --no-install-recommends \
  && apt-get install -y --no-install-recommends python3 curl ca-certificates \
  && rm -rf /var/lib/apt/lists/* \
  && npm install -g --no-audit --no-fund @anthropic-ai/claude-code @openai/codex @github/copilot \
  && (curl -fsSL https://antigravity.google/cli/install.sh | HOME=/usr/local bash || true) \
  && if [ -x /usr/local/.local/bin/agy ]; then ln -sf /usr/local/.local/bin/agy /usr/local/bin/agy; fi \
  && mkdir -p /data/generated /data/cli/claude /data/cli/codex /data/cli/copilot /data/cli/agy /data/cli/oauth-vault /app/builtin-generated /app/workers/gnm /app/workers/sculta /app/.agents/skills /opt/gnm \
  && chown -R node:node /app /data /opt/gnm

COPY --chown=node:node --from=gnm-builder /opt/gnm/.venv /opt/gnm/.venv
COPY --chown=node:node --from=gnm-builder /opt/gnm/cache /opt/gnm/cache
COPY --chown=node:node --from=gnm-builder /opt/gnm/builtin-generated ./builtin-generated
COPY --chown=node:node workers/gnm/gnm_service.py ./workers/gnm/gnm_service.py
COPY --chown=node:node workers/sculta/gearRecipes.mjs ./workers/sculta/gearRecipes.mjs
COPY --chown=node:node .agents/skills ./.agents/skills
RUN /opt/gnm/.venv/bin/python -c "import numpy, scipy, PIL, pygltflib, trimesh, gnm.shape.gnm_numpy; print('GNM V4 + Agent Sprite Forge Python runtime OK')"

COPY --chown=node:node --from=studio-server-deps /deps/node_modules ./apps/artifact/node_modules
COPY --chown=node:node --from=builder /app/apps/artifact/dist ./apps/artifact/dist
COPY --chown=node:node --from=builder /app/apps/artifact/server.mjs ./apps/artifact/server.mjs
COPY --chown=node:node --from=builder /app/apps/artifact/auth ./apps/artifact/auth

USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "apps/artifact/server.mjs"]

# Target 2: Hardened ModelScaper 35-Tool MCP HTTP Server (Node.js 26.15.1 LTS, native TS, non-root)
FROM node:26.15.1-trixie-slim AS mcp
WORKDIR /app
ENV NODE_ENV=production \
    MCP_TRANSPORT=http \
    MCP_PORT=3001 \
    PUBLIC_URL=https://modelscaper.lab60.andreaswiren.se

RUN apt-get update && apt-get upgrade -y --no-install-recommends && rm -rf /var/lib/apt/lists/* \
  && chown -R node:node /app

COPY --chown=node:node --from=builder /app/package.json /app/pnpm-workspace.yaml /app/tsconfig.base.json ./
COPY --chown=node:node --from=builder /app/node_modules ./node_modules
COPY --chown=node:node --from=builder /app/packages/schema ./packages/schema
COPY --chown=node:node --from=builder /app/packages/assistant ./packages/assistant
COPY --chown=node:node --from=builder /app/apps/mcp ./apps/mcp
COPY --chown=node:node --from=builder /app/apps/artifact/public/llms.txt ./apps/artifact/public/llms.txt
COPY --chown=node:node .agents/skills ./.agents/skills

USER node
EXPOSE 3001
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3001/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "apps/mcp/src/server.ts", "--http", "--port", "3001"]

# Target 3: Isolated Sculta v0.5.1 (GPL-3.0, https://github.com/wrong-nebula/sculta) Pure-Rust CSG/CAD Sidecar
FROM debian:trixie-slim AS sculta
ARG TARGETARCH
RUN apt-get update \
  && apt-get upgrade -y --no-install-recommends \
  && apt-get install -y --no-install-recommends curl ca-certificates \
  && rm -rf /var/lib/apt/lists/* \
  && case "${TARGETARCH}" in \
       amd64|"") SCULTA_TARGET="x86_64-musl" ;; \
       arm64)    SCULTA_TARGET="aarch64-musl" ;; \
       *)        echo "Unsupported arch: ${TARGETARCH}" && exit 1 ;; \
     esac \
  && curl -fsSL "https://github.com/wrong-nebula/sculta/releases/download/v0.5.1/sculta-server-linux-${SCULTA_TARGET}.tar.gz" \
     | tar -xz -C /usr/local/bin \
  && chmod +x /usr/local/bin/sculta-server \
  && useradd -r -u 10001 -s /usr/sbin/nologin sculta

USER sculta
EXPOSE 3002
HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD curl -fsS http://127.0.0.1:3002/health || exit 1
CMD ["/usr/local/bin/sculta-server", "--bind", "0.0.0.0:3002", "--workers", "4"]
