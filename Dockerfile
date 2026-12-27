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

RUN pnpm --filter @modelscaper/artifact build

# Target 1: Hardened ModelScaper Studio Web App + API/MCP Gateway (Node.js 26.15.1 LTS, non-root)
FROM node:26.15.1-trixie-slim AS studio
WORKDIR /app
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000 \
    GENERATED_DIR=/data/generated \
    PUBLIC_URL=https://modelscaper.lab60.andreaswiren.se \
    MCP_UPSTREAM_URL=http://mcp:3001

RUN apt-get update && apt-get upgrade -y --no-install-recommends && rm -rf /var/lib/apt/lists/* \
  && mkdir -p /data/generated \
  && chown -R node:node /app /data/generated

COPY --chown=node:node --from=builder /app/apps/artifact/dist ./apps/artifact/dist
COPY --chown=node:node --from=builder /app/apps/artifact/server.mjs ./apps/artifact/server.mjs

USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "apps/artifact/server.mjs"]

# Target 2: Hardened ModelScaper 33-Tool MCP HTTP Server (Node.js 26.15.1 LTS, native TS, non-root)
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

USER node
EXPOSE 3001
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3001/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "apps/mcp/src/server.ts", "--http", "--port", "3001"]
