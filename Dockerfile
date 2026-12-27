# syntax=docker/dockerfile:1.7

FROM node:22-slim AS base
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN npm install -g pnpm@12.21.0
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

# Target 1: ModelScaper Studio Web App + API/MCP Gateway
FROM node:22-slim AS studio
WORKDIR /app
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000 \
    GENERATED_DIR=/data/generated \
    PUBLIC_URL=https://modelscaper.lab60.andreaswiren.se \
    MCP_UPSTREAM_URL=http://mcp:3001

RUN mkdir -p /data/generated
COPY --from=builder /app/apps/artifact/dist ./apps/artifact/dist
COPY --from=builder /app/apps/artifact/server.mjs ./apps/artifact/server.mjs

EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "apps/artifact/server.mjs"]

# Target 2: ModelScaper 33-Tool MCP HTTP Server
FROM builder AS mcp
WORKDIR /app
ENV NODE_ENV=production \
    MCP_TRANSPORT=http \
    MCP_PORT=3001 \
    PUBLIC_URL=https://modelscaper.lab60.andreaswiren.se

EXPOSE 3001
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3001/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "--experimental-strip-types", "apps/mcp/src/server.ts", "--http", "--port", "3001"]
