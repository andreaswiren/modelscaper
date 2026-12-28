import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const execFileAsync = promisify(execFile);

interface ScultaPresetLike {
  id: string;
  name: string;
  category: string;
  description: string;
  code: string;
}

interface ScultaRecipesModuleLike {
  SCULTA_GEAR_RECIPES: Record<string, (opts?: Record<string, unknown>) => string>;
  SCULTA_SHOWCASE_PRESETS: ScultaPresetLike[];
  buildScultaGearScript: (
    slot: string,
    item: string,
    opts?: { primary?: string; accent?: string; metal?: string; side?: string }
  ) => { key: string; code: string } | null;
}

function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8').trim();
        resolve(raw ? (JSON.parse(raw) as Record<string, unknown>) : {});
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(body));
}

function serveGeneratedFile(
  req: IncomingMessage,
  res: ServerResponse,
  generatedDir: string,
  rawName: string
): void {
  const safeName = path.basename(rawName).replace(/[^a-zA-Z0-9._-]/g, '');
  const filePath = path.join(generatedDir, safeName);
  if (!safeName || !fs.existsSync(filePath)) {
    sendJson(res, 404, { error: 'Generated asset not found' });
    return;
  }
  const stat = fs.statSync(filePath);
  res.statusCode = 200;
  res.setHeader(
    'Content-Type',
    safeName.endsWith('.json') ? 'application/json' : 'application/octet-stream'
  );
  res.setHeader('Content-Length', String(stat.size));
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  res.end(fs.readFileSync(filePath));
}

function readBodyBuffer(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function getClientIp(req: IncomingMessage): string {
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) {
    return xff.split(',')[0].trim().slice(0, 128);
  }
  return String(req.socket?.remoteAddress || 'unknown').slice(0, 128);
}

function parseJsonOrPreview(text: string): unknown {
  if (!text) return null;
  const trimmed = text.trim();
  if (!trimmed) return null;
  try {
    return JSON.parse(trimmed);
  } catch {
    return { raw: trimmed.slice(0, 2000) };
  }
}

interface AuthResult {
  authenticated?: boolean;
  user?: { id?: string; username?: string } | null;
}

interface TelemetryServiceLike {
  recordAuditEvent: (event: Record<string, unknown>) => number;
  emitStudioEvent: (event: Record<string, unknown>) => { id: number; matchedProfiles: number };
}

interface AuthServiceLike {
  telemetry: TelemetryServiceLike;
  handleAuthRequest: (
    req: IncomingMessage,
    res: ServerResponse,
    helpers: { readJsonBody: typeof readJsonBody; sendJson: typeof sendJson; urlObj: URL }
  ) => Promise<boolean>;
  requireAuth: (
    req: IncomingMessage,
    res: ServerResponse,
    opts?: { minRole?: string; scope?: string | null }
  ) => AuthResult | null;
}

function recordProxyTelemetry(
  authService: AuthServiceLike,
  opts: {
    req: IncomingMessage;
    auth: AuthResult | null;
    pathname: string;
    category: string;
    successEventType: string;
    triggerNotificationsOnSuccess?: boolean;
    statusCode: number;
    startedAt: number;
    requestPayload?: unknown;
    responsePayload?: unknown;
    title?: string;
    message?: string;
  }
): void {
  const method = (opts.req.method || 'GET').toUpperCase();
  const isError = Number(opts.statusCode) >= 400;
  const eventType = isError ? 'api_error' : opts.successEventType;
  const severity = isError ? 'error' : 'info';
  const durationMs = Date.now() - opts.startedAt;
  const actorUserId = opts.auth?.user?.id || null;
  const actorUsername = opts.auth?.user?.username || 'anonymous';
  const ip = getClientIp(opts.req);
  const respObj =
    opts.responsePayload && typeof opts.responsePayload === 'object'
      ? (opts.responsePayload as Record<string, unknown>)
      : null;
  const errorDetail = isError
    ? String(respObj?.error || respObj?.message || `HTTP ${opts.statusCode}`)
    : '';
  const resolvedTitle = isError
    ? `API / Provider Error (${method} ${opts.pathname})`
    : opts.title || `${method} ${opts.pathname}`;
  const resolvedMessage = isError
    ? `${method} ${opts.pathname} returned HTTP ${opts.statusCode}${errorDetail ? `: ${errorDetail}` : ''}`
    : opts.message || `${method} ${opts.pathname} completed (${opts.statusCode}) in ${durationMs}ms`;

  const event = {
    eventType,
    category: opts.category,
    severity,
    title: resolvedTitle,
    message: resolvedMessage,
    actorUserId,
    actorUsername,
    method,
    path: opts.pathname,
    statusCode: opts.statusCode,
    durationMs,
    requestPayload: opts.requestPayload ?? null,
    responsePayload: opts.responsePayload ?? null,
    ip
  };

  if (isError || opts.triggerNotificationsOnSuccess) {
    authService.telemetry.emitStudioEvent(event);
  } else {
    authService.telemetry.recordAuditEvent(event);
  }
}

function modelscaperServerPlugin(): Plugin {
  const repoRoot = path.resolve(import.meta.dirname, '../..');
  const generatedDir = path.resolve(import.meta.dirname, 'public/generated');
  const gnmPython = path.join(repoRoot, '.venv-gnm/bin/python');
  const gnmScript = path.join(repoRoot, 'workers/gnm/gnm_service.py');
  const mcpUpstreamUrl = (process.env.MCP_UPSTREAM_URL || 'http://127.0.0.1:8787').replace(/\/$/, '');
  const scultaUpstreamUrl = (process.env.SCULTA_UPSTREAM_URL || 'http://127.0.0.1:3002').replace(/\/$/, '');
  let authServicePromise: Promise<AuthServiceLike> | null = null;
  let scultaRecipesPromise: Promise<ScultaRecipesModuleLike> | null = null;

  const getAuthService = (): Promise<AuthServiceLike> => {
    if (!authServicePromise) {
      // @ts-expect-error ESM .mjs runtime module loaded directly in Vite dev server
      authServicePromise = import('./auth/routes.mjs').then((mod: { createAuthService: (o: unknown) => unknown }) =>
        mod.createAuthService({ publicUrl: 'http://localhost:5173', repoRoot })
      ) as Promise<AuthServiceLike>;
    }
    return authServicePromise;
  };

  const getScultaRecipes = (): Promise<ScultaRecipesModuleLike> => {
    if (!scultaRecipesPromise) {
      const recipesPath = path.resolve(repoRoot, 'workers/sculta/gearRecipes.mjs');
      scultaRecipesPromise = import(recipesPath) as Promise<ScultaRecipesModuleLike>;
    }
    return scultaRecipesPromise;
  };

  return {
    name: 'modelscaper-server-proxy',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (!req.url) return next();
        const urlObj = new URL(req.url, 'http://localhost:5173');
        const pathname = urlObj.pathname;

        // 0. Authentication, Passkeys, TOTP 2FA, PAT Tokens, Telemetry Audit & Notification routes
        if (
          pathname.startsWith('/api/auth/') ||
          pathname === '/api/auth' ||
          pathname.startsWith('/api/admin/') ||
          pathname === '/api/admin' ||
          pathname === '/api/events' ||
          pathname === '/api/notifications/feed'
        ) {
          try {
            const authService = await getAuthService();
            const handled = await authService.handleAuthRequest(req, res, { readJsonBody, sendJson, urlObj });
            if (handled) return;
          } catch (err) {
            return sendJson(res, 500, { error: (err as Error).message });
          }
        }

        // 0.5 Proxy /mcp to MCP HTTP service (protected by session or Bearer PAT with mcp:call scope)
        if (pathname === '/mcp' || pathname.startsWith('/mcp/')) {
          if (req.method === 'OPTIONS') {
            res.statusCode = 204;
            res.setHeader('Access-Control-Allow-Origin', '*');
            res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
            res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
            res.end();
            return;
          }
          const startedAt = Date.now();
          const authService = await getAuthService();
          const auth = authService.requireAuth(req, res, { minRole: 'viewer', scope: 'mcp:call' });
          if (!auth) return;
          let reqPayload: unknown = null;
          try {
            const targetPath =
              pathname === '/mcp' || pathname === '/mcp/' ? '/mcp' : pathname.replace(/^\/mcp/, '') || '/mcp';
            const targetUrl = `${mcpUpstreamUrl}${targetPath}${urlObj.search}`;
            const bodyBuf = req.method === 'GET' || req.method === 'HEAD' ? undefined : await readBodyBuffer(req);
            if (bodyBuf && bodyBuf.length > 0) {
              reqPayload = parseJsonOrPreview(bodyBuf.toString('utf8'));
            }
            const upstream = await fetch(targetUrl, {
              method: req.method,
              headers: {
                ...(req.headers['content-type'] ? { 'Content-Type': String(req.headers['content-type']) } : {}),
                ...(req.headers.authorization ? { Authorization: String(req.headers.authorization) } : {})
              },
              body: bodyBuf && bodyBuf.length > 0 ? new Uint8Array(bodyBuf) : undefined
            });
            const outBuf = Buffer.from(await upstream.arrayBuffer());
            recordProxyTelemetry(authService, {
              req,
              auth,
              pathname,
              category: 'mcp',
              successEventType: 'mcp_call',
              statusCode: upstream.status,
              startedAt,
              requestPayload: reqPayload,
              responsePayload: parseJsonOrPreview(outBuf.toString('utf8'))
            });
            res.statusCode = upstream.status;
            res.setHeader('Content-Type', upstream.headers.get('content-type') || 'application/json; charset=utf-8');
            res.setHeader('Access-Control-Allow-Origin', '*');
            res.end(outBuf);
            return;
          } catch (err) {
            const errBody = { error: `MCP upstream unavailable: ${(err as Error).message}` };
            recordProxyTelemetry(authService, {
              req,
              auth,
              pathname,
              category: 'mcp',
              successEventType: 'mcp_call',
              statusCode: 502,
              startedAt,
              requestPayload: reqPayload,
              responsePayload: errBody
            });
            return sendJson(res, 502, errBody);
          }
        }

        // 1. Neutral local generated GLB / JSON asset server (supports GET & HEAD)
        if (pathname.startsWith('/local-assets/') && (req.method === 'GET' || req.method === 'HEAD')) {
          const authService = await getAuthService();
          if (!authService.requireAuth(req, res, { minRole: 'viewer', scope: 'studio:read' })) return;
          serveGeneratedFile(req, res, generatedDir, pathname.slice('/local-assets/'.length));
          return;
        }

        // 2. Google GNM local parametric generator proxy (Apache 2.0, CPU NumPy)
        if (pathname.startsWith('/api/providers/gnm')) {
          const startedAt = Date.now();
          const authService = await getAuthService();
          const isMutation = req.method === 'POST';
          const auth = authService.requireAuth(req, res, {
            minRole: isMutation ? 'creator' : 'viewer',
            scope: isMutation ? 'studio:write' : 'studio:read'
          });
          if (!auth) return;

          const subPath = pathname.replace('/api/providers/gnm', '');
          let reqBody: Record<string, unknown> | null = null;
          try {
            if (req.method === 'GET' && subPath === '/status') {
              const bodyCached = fs.existsSync(path.join(generatedDir, 'gnm-body-v4.glb'));
              const headCached = fs.existsSync(path.join(generatedDir, 'gnm-head-v4.glb'));
              const available = fs.existsSync(gnmPython) && fs.existsSync(gnmScript);
              let meta: unknown = null;
              const metaPath = path.join(generatedDir, 'gnm-meta.json');
              if (fs.existsSync(metaPath)) {
                try {
                  meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
                } catch {
                  meta = null;
                }
              }
              const respBody = { available, bodyCached, headCached, meta };
              recordProxyTelemetry(authService, {
                req,
                auth,
                pathname,
                category: 'provider',
                successEventType: 'provider_status',
                statusCode: 200,
                startedAt,
                responsePayload: respBody
              });
              return sendJson(res, 200, respBody);
            }

            if ((req.method === 'GET' || req.method === 'HEAD') && subPath.startsWith('/asset/')) {
              const assetName = subPath.slice('/asset/'.length);
              recordProxyTelemetry(authService, {
                req,
                auth,
                pathname,
                category: 'provider',
                successEventType: 'asset_download',
                statusCode: 200,
                startedAt,
                requestPayload: { assetName }
              });
              serveGeneratedFile(req, res, generatedDir, assetName);
              return;
            }

            if (req.method === 'POST' && subPath === '/generate') {
              if (!fs.existsSync(gnmPython) || !fs.existsSync(gnmScript)) {
                const errBody = { error: 'Local Google GNM Python environment is not installed.' };
                recordProxyTelemetry(authService, {
                  req,
                  auth,
                  pathname,
                  category: 'provider',
                  successEventType: 'asset_generated',
                  statusCode: 503,
                  startedAt,
                  responsePayload: errBody
                });
                return sendJson(res, 503, errBody);
              }
              const body = await readJsonBody(req);
              reqBody = body;
              const variant = body.variant === 'head' ? 'head' : 'body';
              const seed = Math.max(0, Math.min(999999, Math.round(Number(body.seed ?? 42))));
              const heightScale = Math.max(0.7, Math.min(1.35, Number(body.heightScale ?? 1.0)));
              const validExpressions = new Set(['neutral', 'happy', 'sad', 'angry', 'surprised', 'jawOpen', 'blink']);
              const expression = validExpressions.has(String(body.expression ?? 'neutral'))
                ? String(body.expression)
                : 'neutral';

              fs.mkdirSync(generatedDir, { recursive: true });
              const outName = `gnm-${variant}-s${seed}-${expression}.glb`;
              const outPath = path.join(generatedDir, outName);

              const t0 = Date.now();
              const { stdout } = await execFileAsync(
                gnmPython,
                [
                  gnmScript,
                  '--variant',
                  variant,
                  '--seed',
                  String(seed),
                  '--heightScale',
                  heightScale.toFixed(3),
                  '--expression',
                  expression,
                  '--out',
                  outPath
                ],
                { cwd: repoRoot, timeout: 45_000, maxBuffer: 4 * 1024 * 1024 }
              );
              const elapsedMs = Date.now() - t0;
              let parsed: Record<string, unknown> = {};
              try {
                parsed = JSON.parse(stdout.trim()) as Record<string, unknown>;
              } catch {
                parsed = {};
              }
              const respBody = {
                ...parsed,
                variant,
                seed,
                heightScale,
                expression,
                elapsedMs,
                glbUrl: `/local-assets/${outName}`
              };
              recordProxyTelemetry(authService, {
                req,
                auth,
                pathname,
                category: 'provider',
                successEventType: 'asset_generated',
                triggerNotificationsOnSuccess: true,
                statusCode: 200,
                startedAt,
                requestPayload: reqBody,
                responsePayload: respBody,
                title: `GNM ${variant} Generated`,
                message: `Generated GNM ${variant} (seed ${seed}, ${expression}) in ${elapsedMs}ms`
              });
              return sendJson(res, 200, respBody);
            }

            const errBody = { error: 'Unknown GNM route' };
            recordProxyTelemetry(authService, {
              req,
              auth,
              pathname,
              category: 'provider',
              successEventType: 'provider_request',
              statusCode: 404,
              startedAt,
              responsePayload: errBody
            });
            return sendJson(res, 404, errBody);
          } catch (err) {
            const errBody = { error: (err as Error).message };
            recordProxyTelemetry(authService, {
              req,
              auth,
              pathname,
              category: 'provider',
              successEventType: 'asset_generated',
              statusCode: 500,
              startedAt,
              requestPayload: reqBody,
              responsePayload: errBody
            });
            return sendJson(res, 500, errBody);
          }
        }

        // 2.5 Sculta v0.5.1 local CAD/CSG microservice proxy (GPL-3.0 separate process)
        if (pathname.startsWith('/api/providers/sculta')) {
          const startedAt = Date.now();
          const authService = await getAuthService();
          const isMutation = req.method === 'POST';
          const auth = authService.requireAuth(req, res, {
            minRole: isMutation ? 'creator' : 'viewer',
            scope: isMutation ? 'studio:write' : 'studio:read'
          });
          if (!auth) return;

          const subPath = pathname.replace('/api/providers/sculta', '');
          let reqPayload: Record<string, unknown> | null = null;
          try {
            const scultaRecipes = await getScultaRecipes();

            if (req.method === 'GET' && subPath === '/status') {
              let available = false;
              let version: string | null = null;
              let workers = 0;
              try {
                const probeRes = await fetch(`${scultaUpstreamUrl}/health`, {
                  signal: AbortSignal.timeout(2000)
                });
                if (probeRes.ok) {
                  const probeJson = (await probeRes.json()) as { version?: string; workers?: number };
                  available = true;
                  version = probeJson.version ?? null;
                  workers = Number(probeJson.workers ?? 0);
                }
              } catch {
                // Sculta microservice offline or unreachable
              }

              const recipes = Object.keys(scultaRecipes.SCULTA_GEAR_RECIPES);
              const presets = scultaRecipes.SCULTA_SHOWCASE_PRESETS;
              const respBody = {
                available,
                version,
                workers,
                license: 'GPL-3.0 (separate process)',
                repo: 'https://github.com/wrong-nebula/sculta',
                recipes,
                presets
              };
              recordProxyTelemetry(authService, {
                req,
                auth,
                pathname,
                category: 'provider',
                successEventType: 'provider_status',
                statusCode: 200,
                startedAt,
                responsePayload: {
                  available,
                  version,
                  workers,
                  recipeCount: recipes.length,
                  presetCount: presets.length
                }
              });
              return sendJson(res, 200, respBody);
            }

            if ((req.method === 'GET' || req.method === 'HEAD') && subPath.startsWith('/gear/')) {
              const parts = subPath
                .slice('/gear/'.length)
                .split('/')
                .filter(Boolean)
                .map((s) => decodeURIComponent(s));
              const slot = parts[0] || '';
              const item = parts[1] || '';
              const opts = {
                primary: urlObj.searchParams.get('primary') || undefined,
                accent: urlObj.searchParams.get('accent') || undefined,
                metal: urlObj.searchParams.get('metal') || undefined,
                side: urlObj.searchParams.get('side') || undefined
              };
              reqPayload = { slot, item, ...opts };

              const built = scultaRecipes.buildScultaGearScript(slot, item, opts);
              if (!built) {
                const errBody = { error: `Unknown Sculta gear recipe: ${slot}:${item}` };
                recordProxyTelemetry(authService, {
                  req,
                  auth,
                  pathname,
                  category: 'provider',
                  successEventType: 'provider_request',
                  statusCode: 404,
                  startedAt,
                  requestPayload: reqPayload,
                  responsePayload: errBody
                });
                return sendJson(res, 404, errBody);
              }

              const hash = crypto.createHash('sha256').update(built.code).digest('hex').slice(0, 24);
              const glbPath = path.join(generatedDir, `sculta-gear-${hash}.glb`);
              const metaPath = path.join(generatedDir, `sculta-gear-${hash}.json`);

              if (fs.existsSync(glbPath)) {
                let meta: Record<string, unknown> = {};
                if (fs.existsSync(metaPath)) {
                  try {
                    meta = JSON.parse(fs.readFileSync(metaPath, 'utf8')) as Record<string, unknown>;
                  } catch {
                    meta = {};
                  }
                }
                const stat = fs.statSync(glbPath);
                res.statusCode = 200;
                res.setHeader('Content-Type', 'model/gltf-binary');
                res.setHeader('Content-Length', String(stat.size));
                res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
                res.setHeader('X-Sculta-Cache', 'hit');
                if (meta.verts != null) res.setHeader('X-Sculta-Verts', String(meta.verts));
                if (meta.faces != null) res.setHeader('X-Sculta-Faces', String(meta.faces));
                if (meta.watertight != null) res.setHeader('X-Sculta-Watertight', String(meta.watertight));
                if (meta.execMs != null) res.setHeader('X-Sculta-Exec-Ms', String(meta.execMs));
                recordProxyTelemetry(authService, {
                  req,
                  auth,
                  pathname,
                  category: 'provider',
                  successEventType: 'asset_download',
                  statusCode: 200,
                  startedAt,
                  requestPayload: reqPayload,
                  responsePayload: { cached: true, key: built.key, bytes: stat.size, ...meta }
                });
                if (req.method === 'HEAD') {
                  res.end();
                  return;
                }
                res.end(fs.readFileSync(glbPath));
                return;
              }

              const upstream = await fetch(`${scultaUpstreamUrl}/v1/eval`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ code: built.code, format: 'glb', strict: false, unit: 'm' }),
                signal: AbortSignal.timeout(20_000)
              });
              const outBuf = Buffer.from(await upstream.arrayBuffer());
              if (!upstream.ok) {
                const errBody = parseJsonOrPreview(outBuf.toString('utf8')) || {
                  error: `Sculta eval failed (${upstream.status})`
                };
                recordProxyTelemetry(authService, {
                  req,
                  auth,
                  pathname,
                  category: 'provider',
                  successEventType: 'asset_generated',
                  statusCode: upstream.status,
                  startedAt,
                  requestPayload: reqPayload,
                  responsePayload: errBody
                });
                return sendJson(res, upstream.status, errBody);
              }

              const verts = upstream.headers.get('x-sculta-verts') || '0';
              const faces = upstream.headers.get('x-sculta-faces') || '0';
              const watertight = upstream.headers.get('x-sculta-watertight') || 'false';
              const execMs = upstream.headers.get('x-sculta-exec-ms') || '0';

              fs.mkdirSync(generatedDir, { recursive: true });
              fs.writeFileSync(glbPath, outBuf);
              fs.writeFileSync(
                metaPath,
                JSON.stringify({
                  key: built.key,
                  verts: Number(verts),
                  faces: Number(faces),
                  watertight: watertight === 'true',
                  execMs: Number(execMs)
                })
              );

              recordProxyTelemetry(authService, {
                req,
                auth,
                pathname,
                category: 'provider',
                successEventType: 'asset_generated',
                statusCode: 200,
                startedAt,
                requestPayload: reqPayload,
                responsePayload: {
                  cached: false,
                  key: built.key,
                  bytes: outBuf.length,
                  verts: Number(verts),
                  faces: Number(faces),
                  watertight: watertight === 'true',
                  execMs: Number(execMs)
                }
              });

              res.statusCode = 200;
              res.setHeader('Content-Type', 'model/gltf-binary');
              res.setHeader('Content-Length', String(outBuf.length));
              res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
              res.setHeader('X-Sculta-Cache', 'miss');
              res.setHeader('X-Sculta-Verts', verts);
              res.setHeader('X-Sculta-Faces', faces);
              res.setHeader('X-Sculta-Watertight', watertight);
              res.setHeader('X-Sculta-Exec-Ms', execMs);
              if (req.method === 'HEAD') {
                res.end();
                return;
              }
              res.end(outBuf);
              return;
            }

            if (req.method === 'POST' && subPath === '/eval') {
              const body = await readJsonBody(req);
              const code = String(body.code || '').trim();
              const allowedFormats = new Set(['glb', 'stl', '3mf', 'svg', 'png']);
              const format = allowedFormats.has(String(body.format || 'glb').toLowerCase())
                ? String(body.format || 'glb').toLowerCase()
                : 'glb';
              const unit = ['m', 'cm', 'mm', 'um', 'in', 'ft'].includes(String(body.unit || 'm'))
                ? String(body.unit || 'm')
                : 'm';
              const strict = body.strict === true;
              const download = body.download === true;
              const safeName =
                String(body.name || 'sculta-part')
                  .trim()
                  .replace(/[^a-zA-Z0-9._-]+/g, '_')
                  .slice(0, 64) || 'sculta-part';

              reqPayload = {
                name: safeName,
                format,
                unit,
                strict,
                download,
                codeChars: code.length,
                codePreview: code.slice(0, 240)
              };

              if (!code) {
                const errBody = { error: 'Sculta-Pipe code is required.' };
                recordProxyTelemetry(authService, {
                  req,
                  auth,
                  pathname,
                  category: 'provider',
                  successEventType: 'asset_generated',
                  statusCode: 400,
                  startedAt,
                  requestPayload: reqPayload,
                  responsePayload: errBody
                });
                return sendJson(res, 400, errBody);
              }

              const t0 = Date.now();
              const upstream = await fetch(`${scultaUpstreamUrl}/v1/eval`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ code, format, strict, unit }),
                signal: AbortSignal.timeout(30_000)
              });
              const elapsedMs = Date.now() - t0;
              const outBuf = Buffer.from(await upstream.arrayBuffer());

              if (!upstream.ok) {
                const errBody = parseJsonOrPreview(outBuf.toString('utf8')) || {
                  error: `Sculta eval returned HTTP ${upstream.status}`
                };
                recordProxyTelemetry(authService, {
                  req,
                  auth,
                  pathname,
                  category: 'provider',
                  successEventType: 'asset_generated',
                  statusCode: upstream.status,
                  startedAt,
                  requestPayload: reqPayload,
                  responsePayload: errBody
                });
                return sendJson(res, upstream.status, errBody);
              }

              const verts = Number(upstream.headers.get('x-sculta-verts') || 0);
              const faces = Number(upstream.headers.get('x-sculta-faces') || 0);
              const watertight = upstream.headers.get('x-sculta-watertight') === 'true';
              const execMs = Number(upstream.headers.get('x-sculta-exec-ms') || elapsedMs);

              const hash = crypto
                .createHash('sha256')
                .update(`${format}:${unit}:${strict}:${code}`)
                .digest('hex')
                .slice(0, 24);
              fs.mkdirSync(generatedDir, { recursive: true });
              const outName = `sculta-custom-${hash}.${format}`;
              fs.writeFileSync(path.join(generatedDir, outName), outBuf);

              const glbUrl = format === 'glb' ? `/local-assets/${outName}` : null;
              const assetUrl = `/local-assets/${outName}`;

              const summaryPayload = {
                ok: true,
                glbUrl,
                assetUrl,
                format,
                name: safeName,
                verts,
                faces,
                watertight,
                elapsedMs,
                execMs,
                bytes: outBuf.length
              };

              recordProxyTelemetry(authService, {
                req,
                auth,
                pathname,
                category: 'provider',
                successEventType: 'asset_generated',
                triggerNotificationsOnSuccess: true,
                statusCode: 200,
                startedAt,
                requestPayload: reqPayload,
                responsePayload: summaryPayload,
                title: `Sculta ${format.toUpperCase()} Forged`,
                message: `Forged "${safeName}" (${verts} verts, ${faces} faces, ${watertight ? 'watertight' : 'open'}) in ${elapsedMs}ms`
              });

              if (download) {
                res.statusCode = 200;
                res.setHeader('Content-Type', upstream.headers.get('content-type') || 'application/octet-stream');
                res.setHeader('Content-Length', String(outBuf.length));
                res.setHeader('Content-Disposition', `attachment; filename="${safeName}.${format}"`);
                res.setHeader('X-Sculta-Verts', String(verts));
                res.setHeader('X-Sculta-Faces', String(faces));
                res.setHeader('X-Sculta-Watertight', String(watertight));
                res.setHeader('X-Sculta-Exec-Ms', String(execMs));
                res.end(outBuf);
                return;
              }

              return sendJson(res, 200, summaryPayload);
            }

            const errBody = { error: 'Unknown Sculta proxy route' };
            recordProxyTelemetry(authService, {
              req,
              auth,
              pathname,
              category: 'provider',
              successEventType: 'provider_request',
              statusCode: 404,
              startedAt,
              responsePayload: errBody
            });
            return sendJson(res, 404, errBody);
          } catch (err) {
            const errBody = { error: `Sculta upstream unavailable: ${(err as Error).message}` };
            recordProxyTelemetry(authService, {
              req,
              auth,
              pathname,
              category: 'provider',
              successEventType: 'asset_generated',
              statusCode: 502,
              startedAt,
              requestPayload: reqPayload,
              responsePayload: errBody
            });
            return sendJson(res, 502, errBody);
          }
        }

        // 3a. Frozen Vendored AI Skills & CLI OAuth / Auto-Refresh + Headless CLI / SDK + Live Models
        if (pathname.startsWith('/api/ai/skills') || pathname.startsWith('/api/ai/oauth')) {
          const authService = await getAuthService();
          const gatewayPath = path.resolve(__dirname, 'auth/aiGateway.mjs');
          const mod = (await import(gatewayPath)) as {
            handleAiOAuthAndSkillsRequest: (
              r: IncomingMessage,
              s: ServerResponse,
              ctx: Record<string, unknown>
            ) => Promise<boolean>;
          };
          const handled = await mod.handleAiOAuthAndSkillsRequest(req, res, {
            pathname,
            authService,
            readJsonBody,
            sendJson,
            recordTelemetry: (opts: Record<string, unknown>) =>
              recordProxyTelemetry(authService, opts as Parameters<typeof recordProxyTelemetry>[1]),
            repoRoot
          });
          if (handled) return;
        }

        if (pathname === '/api/ai/cli/status' && req.method === 'GET') {
          const authService = await getAuthService();
          const auth = authService.requireAuth(req, res, { minRole: 'viewer', scope: 'studio:read' });
          if (!auth) return;
          try {
            const gatewayPath = path.resolve(__dirname, 'auth/aiGateway.mjs');
            const mod = (await import(gatewayPath)) as {
              getHeadlessCliStatus: (force?: boolean) => Promise<unknown>;
            };
            const status = await mod.getHeadlessCliStatus(urlObj.searchParams.get('refresh') === '1');
            return sendJson(res, 200, status);
          } catch (err) {
            return sendJson(res, 500, { error: `CLI status error: ${(err as Error).message}` });
          }
        }

        if (pathname === '/api/ai/cli/chat' && req.method === 'POST') {
          const startedAt = Date.now();
          const authService = await getAuthService();
          const auth = authService.requireAuth(req, res, { minRole: 'reviewer', scope: 'studio:write' });
          if (!auth) return;
          let reqBody: Record<string, unknown> | null = null;
          try {
            const body = await readJsonBody(req);
            reqBody = body;
            const gatewayPath = path.resolve(__dirname, 'auth/aiGateway.mjs');
            const mod = (await import(gatewayPath)) as {
              runHeadlessCliChat: (b: Record<string, unknown>, opts: { repoRoot: string }) => Promise<Record<string, unknown>>;
            };
            const result = await mod.runHeadlessCliChat(body, { repoRoot });
            recordProxyTelemetry(authService, {
              req,
              auth,
              pathname,
              category: 'ai',
              successEventType: 'ai_chat',
              statusCode: 200,
              startedAt,
              requestPayload: reqBody,
              responsePayload: {
                providerId: result.providerId,
                model: result.model,
                runner: result.runner,
                usage: result.usage,
                latencyMs: result.latencyMs
              }
            });
            return sendJson(res, 200, result);
          } catch (err) {
            const code = Number((err as { statusCode?: number }).statusCode) || 502;
            const errBody = { error: (err as Error).message };
            recordProxyTelemetry(authService, {
              req,
              auth,
              pathname,
              category: 'ai',
              successEventType: 'ai_chat',
              statusCode: code,
              startedAt,
              requestPayload: reqBody,
              responsePayload: errBody
            });
            return sendJson(res, code, errBody);
          }
        }

        if (pathname === '/api/ai/models' && req.method === 'POST') {
          const startedAt = Date.now();
          const authService = await getAuthService();
          const auth = authService.requireAuth(req, res, { minRole: 'viewer', scope: 'studio:read' });
          if (!auth) return;
          let reqBody: Record<string, unknown> | null = null;
          try {
            const body = await readJsonBody(req);
            reqBody = body;
            const gatewayPath = path.resolve(__dirname, 'auth/aiGateway.mjs');
            const mod = (await import(gatewayPath)) as {
              fetchLiveModelsForProvider: (b: Record<string, unknown>) => Promise<{ ok: boolean; source?: string; models?: unknown[] }>;
            };
            const result = await mod.fetchLiveModelsForProvider(body);
            recordProxyTelemetry(authService, {
              req,
              auth,
              pathname,
              category: 'ai',
              successEventType: 'provider_status',
              statusCode: 200,
              startedAt,
              requestPayload: reqBody,
              responsePayload: { ok: result.ok, source: result.source, count: result.models?.length ?? 0 }
            });
            return sendJson(res, 200, result);
          } catch (err) {
            const errBody = { ok: false, error: (err as Error).message, models: [] };
            recordProxyTelemetry(authService, {
              req,
              auth,
              pathname,
              category: 'ai',
              successEventType: 'provider_status',
              statusCode: 502,
              startedAt,
              requestPayload: reqBody,
              responsePayload: errBody
            });
            return sendJson(res, 502, errBody);
          }
        }

        // 3. Server-side CORS proxy for LLM AI Providers (Anthropic, OpenAI, GitHub Copilot, OpenRouter)
        if (pathname === '/api/ai/chat' && req.method === 'POST') {
          const startedAt = Date.now();
          const authService = await getAuthService();
          const auth = authService.requireAuth(req, res, { minRole: 'reviewer', scope: 'studio:write' });
          if (!auth) return;
          let reqBody: Record<string, unknown> | null = null;
          try {
            const body = await readJsonBody(req);
            reqBody = body;
            const targetUrl = String(body.url || '');
            if (!targetUrl.startsWith('https://')) {
              const errBody = { error: 'Only https:// LLM endpoints are permitted.' };
              recordProxyTelemetry(authService, {
                req,
                auth,
                pathname,
                category: 'ai',
                successEventType: 'ai_chat',
                statusCode: 400,
                startedAt,
                requestPayload: reqBody,
                responsePayload: errBody
              });
              return sendJson(res, 400, errBody);
            }
            const headers = (body.headers && typeof body.headers === 'object'
              ? body.headers
              : {}) as Record<string, string>;
            const upstream = await fetch(targetUrl, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                ...headers
              },
              body: JSON.stringify(body.payload ?? {})
            });
            const text = await upstream.text();
            recordProxyTelemetry(authService, {
              req,
              auth,
              pathname,
              category: 'ai',
              successEventType: 'ai_chat',
              statusCode: upstream.status,
              startedAt,
              requestPayload: reqBody,
              responsePayload: parseJsonOrPreview(text)
            });
            res.statusCode = upstream.status;
            res.setHeader('Content-Type', upstream.headers.get('content-type') || 'application/json');
            res.end(text);
            return;
          } catch (err) {
            const errBody = { error: `AI proxy error: ${(err as Error).message}` };
            recordProxyTelemetry(authService, {
              req,
              auth,
              pathname,
              category: 'ai',
              successEventType: 'ai_chat',
              statusCode: 502,
              startedAt,
              requestPayload: reqBody,
              responsePayload: errBody
            });
            return sendJson(res, 502, errBody);
          }
        }

        // 4. Tripo3D v3 Proxy (accepts Settings X-Tripo-Api-Key header or server TRIPO3D_API_KEY env var)
        if (!pathname.startsWith('/api/providers/tripo3d')) {
          return next();
        }
        const tripoStartedAt = Date.now();
        const authService = await getAuthService();
        const isMutation = req.method === 'POST';
        const auth = authService.requireAuth(req, res, {
          minRole: isMutation ? 'creator' : 'viewer',
          scope: isMutation ? 'studio:write' : 'studio:read'
        });
        if (!auth) return;

        const headerKey = typeof req.headers['x-tripo-api-key'] === 'string' ? req.headers['x-tripo-api-key'].trim() : '';
        const envKey = (process.env.TRIPO3D_API_KEY || process.env.TRIPO_API_KEY || '').trim();
        const apiKey = headerKey || envKey;
        const keySource = headerKey ? 'settings' : envKey ? 'server_env' : 'none';
        const ALLOWED_TRIPO_BASES = new Set(['https://openapi.tripo3d.ai/v3', 'https://openapi.tripo3d.com/v3']);
        const headerBase =
          typeof req.headers['x-tripo-base-url'] === 'string'
            ? req.headers['x-tripo-base-url'].trim().replace(/\/$/, '')
            : '';
        const baseUrl = ALLOWED_TRIPO_BASES.has(headerBase)
          ? headerBase
          : (process.env.TRIPO3D_BASE_URL || 'https://openapi.tripo3d.ai/v3').replace(/\/$/, '');
        const subPath = pathname.replace('/api/providers/tripo3d', '');
        let reqBody: Record<string, unknown> | null = null;

        try {
          if (req.method === 'GET' && subPath === '/status') {
            if (!apiKey) {
              const respBody = { configured: false, keySource: 'none', baseUrl, balance: null, balanceError: null };
              recordProxyTelemetry(authService, {
                req,
                auth,
                pathname,
                category: 'provider',
                successEventType: 'provider_status',
                statusCode: 200,
                startedAt: tripoStartedAt,
                responsePayload: respBody
              });
              return sendJson(res, 200, respBody);
            }
            let balance: unknown = null;
            let balanceError: string | null = null;
            try {
              const accRes = await fetch(`${baseUrl}/account/balance`, {
                headers: { Authorization: `Bearer ${apiKey}` },
                signal: AbortSignal.timeout(8000)
              });
              if (accRes.ok) {
                balance = await accRes.json();
              } else if (accRes.status === 401 || accRes.status === 403) {
                balanceError = `Authentication failed (HTTP ${accRes.status})`;
              }
            } catch {
              // ignore transient account balance lookup error
            }
            const respBody = { configured: true, keySource, baseUrl, balance, balanceError };
            recordProxyTelemetry(authService, {
              req,
              auth,
              pathname,
              category: 'provider',
              successEventType: 'provider_status',
              statusCode: 200,
              startedAt: tripoStartedAt,
              responsePayload: respBody
            });
            return sendJson(res, 200, respBody);
          }

          if ((req.method === 'GET' || req.method === 'HEAD') && subPath.startsWith('/asset/')) {
            const assetName = subPath.slice('/asset/'.length);
            recordProxyTelemetry(authService, {
              req,
              auth,
              pathname,
              category: 'provider',
              successEventType: 'asset_download',
              statusCode: 200,
              startedAt: tripoStartedAt,
              requestPayload: { assetName }
            });
            serveGeneratedFile(req, res, generatedDir, assetName);
            return;
          }

          if (!apiKey) {
            const errBody = { error: 'TRIPO3D_API_KEY is not configured on the server yet.' };
            recordProxyTelemetry(authService, {
              req,
              auth,
              pathname,
              category: 'provider',
              successEventType: 'provider_request',
              statusCode: 401,
              startedAt: tripoStartedAt,
              responsePayload: errBody
            });
            return sendJson(res, 401, errBody);
          }

          if (req.method === 'POST' && subPath === '/generate') {
            const body = await readJsonBody(req);
            reqBody = body;
            if (body.approved !== true) {
              const errBody = { error: 'APPROVAL_REQUIRED: Paid Tripo3D generation requires explicit user approval.' };
              recordProxyTelemetry(authService, {
                req,
                auth,
                pathname,
                category: 'provider',
                successEventType: 'asset_generated',
                statusCode: 403,
                startedAt: tripoStartedAt,
                requestPayload: reqBody,
                responsePayload: errBody
              });
              return sendJson(res, 403, errBody);
            }
            const prompt = String(body.prompt || '').trim();
            if (!prompt) {
              const errBody = { error: 'Prompt is required.' };
              recordProxyTelemetry(authService, {
                req,
                auth,
                pathname,
                category: 'provider',
                successEventType: 'asset_generated',
                statusCode: 400,
                startedAt: tripoStartedAt,
                requestPayload: reqBody,
                responsePayload: errBody
              });
              return sendJson(res, 400, errBody);
            }
            const model = String(body.model || 'v3.1-20260211');
            const payload: Record<string, unknown> = {
              prompt,
              model,
              texture: body.texture !== false,
              pbr: body.pbr !== false
            };
            if (body.face_limit) payload.face_limit = Number(body.face_limit);

            const upstream = await fetch(`${baseUrl}/generation/text-to-model`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${apiKey}`
              },
              body: JSON.stringify(payload)
            });
            const json = await upstream.json();
            recordProxyTelemetry(authService, {
              req,
              auth,
              pathname,
              category: 'provider',
              successEventType: 'asset_generated',
              triggerNotificationsOnSuccess: true,
              statusCode: upstream.status,
              startedAt: tripoStartedAt,
              requestPayload: payload,
              responsePayload: json,
              title: 'Tripo3D Generation Submitted',
              message: `Submitted Tripo3D generation (${model}) for "${prompt.slice(0, 80)}"`
            });
            return sendJson(res, upstream.status, json);
          }

          if (req.method === 'POST' && subPath === '/rig-check') {
            const body = await readJsonBody(req);
            reqBody = body;
            const upstream = await fetch(`${baseUrl}/animations/rig-check`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${apiKey}`
              },
              body: JSON.stringify({ input: body.taskId })
            });
            const json = await upstream.json();
            recordProxyTelemetry(authService, {
              req,
              auth,
              pathname,
              category: 'provider',
              successEventType: 'provider_request',
              statusCode: upstream.status,
              startedAt: tripoStartedAt,
              requestPayload: reqBody,
              responsePayload: json
            });
            return sendJson(res, upstream.status, json);
          }

          if (req.method === 'POST' && subPath === '/rig') {
            const body = await readJsonBody(req);
            reqBody = body;
            if (body.approved !== true) {
              const errBody = { error: 'APPROVAL_REQUIRED: Paid Tripo3D rigging requires explicit approval.' };
              recordProxyTelemetry(authService, {
                req,
                auth,
                pathname,
                category: 'provider',
                successEventType: 'rig_done',
                statusCode: 403,
                startedAt: tripoStartedAt,
                requestPayload: reqBody,
                responsePayload: errBody
              });
              return sendJson(res, 403, errBody);
            }
            const upstream = await fetch(`${baseUrl}/animations/rig`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${apiKey}`
              },
              body: JSON.stringify({
                input: body.taskId,
                rig_type: body.rigType || 'biped',
                model: body.model || 'v3.0-20260909',
                spec: body.spec || 'mixamo'
              })
            });
            const json = await upstream.json();
            recordProxyTelemetry(authService, {
              req,
              auth,
              pathname,
              category: 'provider',
              successEventType: 'rig_done',
              triggerNotificationsOnSuccess: true,
              statusCode: upstream.status,
              startedAt: tripoStartedAt,
              requestPayload: reqBody,
              responsePayload: json,
              title: 'Tripo3D Auto-Rig Submitted',
              message: `Submitted Tripo3D auto-rig (${String(body.rigType || 'biped')}) for task ${String(body.taskId || 'unknown')}`
            });
            return sendJson(res, upstream.status, json);
          }

          if (req.method === 'GET' && subPath.startsWith('/tasks/')) {
            const taskId = subPath.slice('/tasks/'.length).replace(/[^a-zA-Z0-9_-]/g, '');
            const upstream = await fetch(`${baseUrl}/tasks/${encodeURIComponent(taskId)}`, {
              headers: { Authorization: `Bearer ${apiKey}` }
            });
            const json = (await upstream.json()) as {
              data?: {
                status?: string;
                progress?: number;
                credits_consumed?: number;
                output?: { model_url?: string; pbr_model?: string; model?: string; riggable?: boolean; rig_type?: string };
              };
            };

            let localGlbUrl: string | null = null;
            const remoteUrl = json.data?.output?.model_url || json.data?.output?.pbr_model || json.data?.output?.model;
            if (json.data?.status === 'success' && remoteUrl && remoteUrl.startsWith('https://')) {
              fs.mkdirSync(generatedDir, { recursive: true });
              const outFile = path.join(generatedDir, `${taskId}.glb`);
              if (!fs.existsSync(outFile)) {
                const dl = await fetch(remoteUrl);
                if (dl.ok) {
                  const buf = Buffer.from(await dl.arrayBuffer());
                  fs.writeFileSync(outFile, buf);
                }
              }
              if (fs.existsSync(outFile)) {
                localGlbUrl = `/local-assets/${taskId}.glb`;
              }
            }

            const respBody = {
              ...json,
              localGlbUrl
            };
            const isDone = json.data?.status === 'success';
            recordProxyTelemetry(authService, {
              req,
              auth,
              pathname,
              category: 'provider',
              successEventType: isDone ? 'asset_generated' : 'provider_task_poll',
              triggerNotificationsOnSuccess: isDone,
              statusCode: upstream.status,
              startedAt: tripoStartedAt,
              requestPayload: { taskId },
              responsePayload: respBody,
              title: isDone ? 'Tripo3D Asset Ready' : '',
              message: isDone ? `Tripo3D task ${taskId} completed (${localGlbUrl || 'remote'})` : ''
            });
            return sendJson(res, upstream.status, respBody);
          }

          const errBody = { error: 'Unknown Tripo3D proxy route' };
          recordProxyTelemetry(authService, {
            req,
            auth,
            pathname,
            category: 'provider',
            successEventType: 'provider_request',
            statusCode: 404,
            startedAt: tripoStartedAt,
            responsePayload: errBody
          });
          return sendJson(res, 404, errBody);
        } catch (err) {
          const errBody = { error: (err as Error).message };
          recordProxyTelemetry(authService, {
            req,
            auth,
            pathname,
            category: 'provider',
            successEventType: 'provider_request',
            statusCode: 500,
            startedAt: tripoStartedAt,
            requestPayload: reqBody,
            responsePayload: errBody
          });
          return sendJson(res, 500, errBody);
        }
      });
    }
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), modelscaperServerPlugin()],
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, 'src')
    }
  },
  server: {
    port: 5173,
    host: '0.0.0.0',
    strictPort: true
  },
  optimizeDeps: {
    include: ['three']
  }
});
