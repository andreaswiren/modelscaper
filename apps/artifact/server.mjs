import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { createAuthService } from './auth/routes.mjs';
import {
  getHeadlessCliStatus,
  runHeadlessCliChat,
  fetchLiveModelsForProvider,
  handleAiOAuthAndSkillsRequest,
  startCliOAuthAutoRefreshLoop
} from './auth/aiGateway.mjs';
import {
  SCULTA_GEAR_RECIPES,
  SCULTA_SHOWCASE_PRESETS,
  buildScultaGearScript
} from '../../workers/sculta/gearRecipes.mjs';

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, '../..');
const DIST_DIR = path.resolve(__dirname, 'dist');
const GENERATED_DIR = path.resolve(process.env.GENERATED_DIR || path.join(__dirname, 'public/generated'));
const BUILTIN_GENERATED_DIR = path.resolve(
  process.env.BUILTIN_GENERATED_DIR || path.join(REPO_ROOT, 'builtin-generated')
);
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const PUBLIC_URL = (process.env.PUBLIC_URL || 'https://modelscaper.lab60.andreaswiren.se').replace(/\/$/, '');
const MCP_UPSTREAM_URL = (process.env.MCP_UPSTREAM_URL || 'http://mcp:3001').replace(/\/$/, '');
const SCULTA_UPSTREAM_URL = (process.env.SCULTA_UPSTREAM_URL || 'http://127.0.0.1:3002').replace(/\/$/, '');
const GNM_PYTHON = process.env.GNM_PYTHON || path.join(REPO_ROOT, '.venv-gnm/bin/python');
const GNM_SCRIPT = process.env.GNM_SCRIPT || path.join(REPO_ROOT, 'workers/gnm/gnm_service.py');

let scultaHealthCache = { checkedAt: 0, available: false, version: null, workers: 0 };

async function probeScultaHealth(timeoutMs = 1200, force = false) {
  const now = Date.now();
  if (!force && now - scultaHealthCache.checkedAt < 10_000) {
    return scultaHealthCache;
  }
  try {
    const res = await fetch(`${SCULTA_UPSTREAM_URL}/health`, {
      signal: AbortSignal.timeout(timeoutMs)
    });
    if (res.ok) {
      const json = await res.json();
      scultaHealthCache = {
        checkedAt: now,
        available: true,
        version: json?.version || null,
        workers: Number(json?.workers || 0)
      };
      return scultaHealthCache;
    }
  } catch {
    // Sculta microservice offline or unreachable
  }
  scultaHealthCache = { checkedAt: now, available: false, version: null, workers: 0 };
  return scultaHealthCache;
}

fs.mkdirSync(GENERATED_DIR, { recursive: true });

// Seed pre-warmed built-in Google GNM V4 GLBs & metadata into GENERATED_DIR on boot if absent
if (fs.existsSync(BUILTIN_GENERATED_DIR)) {
  try {
    for (const file of fs.readdirSync(BUILTIN_GENERATED_DIR)) {
      const src = path.join(BUILTIN_GENERATED_DIR, file);
      const dst = path.join(GENERATED_DIR, file);
      if (fs.statSync(src).isFile() && !fs.existsSync(dst)) {
        fs.copyFileSync(src, dst);
      }
    }
  } catch (err) {
    console.warn('[modelscaper-studio] Warning seeding builtin-generated assets:', err.message);
  }
}

const authService = createAuthService({
  publicUrl: PUBLIC_URL,
  repoRoot: REPO_ROOT
});

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.wasm': 'application/wasm',
  '.woff2': 'font/woff2'
};

const MAX_BODY_BYTES = 2 * 1024 * 1024; // 2 MB cap prevents oversized payload memory exhaustion

function readBodyBuffer(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (c) => {
      total += c.length;
      if (total > MAX_BODY_BYTES) {
        req.destroy();
        reject(new Error('Request body exceeds 2 MB limit'));
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function readJsonBody(req) {
  const buf = await readBodyBuffer(req);
  const raw = buf.toString('utf8').trim();
  return raw ? JSON.parse(raw) : {};
}

function sendJson(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(body));
}

function serveGeneratedFile(req, res, rawName) {
  const safeName = path.basename(rawName).replace(/[^a-zA-Z0-9._-]/g, '');
  const filePath = path.join(GENERATED_DIR, safeName);
  if (!safeName || !fs.existsSync(filePath)) {
    return sendJson(res, 404, { error: 'Generated asset not found' });
  }
  const stat = fs.statSync(filePath);
  res.statusCode = 200;
  res.setHeader(
    'Content-Type',
    safeName.endsWith('.json') ? 'application/json; charset=utf-8' : 'application/octet-stream'
  );
  res.setHeader('Content-Length', String(stat.size));
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  fs.createReadStream(filePath).pipe(res);
}

function getClientIp(req) {
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) {
    return xff.split(',')[0].trim().slice(0, 128);
  }
  return String(req.socket?.remoteAddress || 'unknown').slice(0, 128);
}

function parseJsonOrPreview(text) {
  if (!text) return null;
  const trimmed = String(text).trim();
  if (!trimmed) return null;
  try {
    return JSON.parse(trimmed);
  } catch {
    return { raw: trimmed.slice(0, 2000) };
  }
}

function recordProxyTelemetry({
  req,
  auth,
  pathname,
  category,
  successEventType,
  triggerNotificationsOnSuccess = false,
  statusCode,
  startedAt,
  requestPayload = null,
  responsePayload = null,
  title = '',
  message = ''
}) {
  const method = (req.method || 'GET').toUpperCase();
  const isError = Number(statusCode) >= 400;
  const eventType = isError ? 'api_error' : successEventType;
  const severity = isError ? 'error' : 'info';
  const durationMs = Date.now() - startedAt;
  const actorUserId = auth?.user?.id || null;
  const actorUsername = auth?.user?.username || 'anonymous';
  const ip = getClientIp(req);
  const errorDetail =
    isError && responsePayload && typeof responsePayload === 'object'
      ? responsePayload.error || responsePayload.message || `HTTP ${statusCode}`
      : '';
  const resolvedTitle = isError
    ? `API / Provider Error (${method} ${pathname})`
    : title || `${method} ${pathname}`;
  const resolvedMessage = isError
    ? `${method} ${pathname} returned HTTP ${statusCode}${errorDetail ? `: ${errorDetail}` : ''}`
    : message || `${method} ${pathname} completed (${statusCode}) in ${durationMs}ms`;

  const event = {
    eventType,
    category,
    severity,
    title: resolvedTitle,
    message: resolvedMessage,
    actorUserId,
    actorUsername,
    method,
    path: pathname,
    statusCode,
    durationMs,
    requestPayload,
    responsePayload,
    ip
  };

  if (isError || triggerNotificationsOnSuccess) {
    authService.telemetry.emitStudioEvent(event);
  } else {
    authService.telemetry.recordAuditEvent(event);
  }
}

async function proxyToMcp(req, res, pathname, search, auth) {
  const startedAt = Date.now();
  let reqPayload = null;
  try {
    const targetPath = pathname === '/mcp' || pathname === '/mcp/' ? '/mcp' : pathname.replace(/^\/mcp/, '') || '/mcp';
    const targetUrl = `${MCP_UPSTREAM_URL}${targetPath}${search}`;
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
      body: bodyBuf && bodyBuf.length > 0 ? bodyBuf : undefined
    });
    const outBuf = Buffer.from(await upstream.arrayBuffer());
    const respPayload = parseJsonOrPreview(outBuf.toString('utf8'));
    recordProxyTelemetry({
      req,
      auth,
      pathname,
      category: 'mcp',
      successEventType: 'mcp_call',
      statusCode: upstream.status,
      startedAt,
      requestPayload: reqPayload,
      responsePayload: respPayload
    });
    res.statusCode = upstream.status;
    res.setHeader('Content-Type', upstream.headers.get('content-type') || 'application/json; charset=utf-8');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.end(outBuf);
  } catch (err) {
    const errBody = { error: `MCP upstream unavailable: ${err.message}` };
    recordProxyTelemetry({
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
    sendJson(res, 502, errBody);
  }
}

async function handleRequest(req, res) {
  const urlObj = new URL(req.url || '/', `http://localhost:${PORT}`);
  const pathname = urlObj.pathname;

  function getVaultProviderConfig(adapterId) {
    try {
      const saved = authService.db.getEncryptedStudioConfig('providers');
      if (!Array.isArray(saved)) return { apiKey: '', baseUrl: '' };
      const preferred =
        saved.find((p) => p?.adapterId === adapterId && p?.enabled !== false && String(p?.secrets?.apiKey || '').trim()) ||
        saved.find((p) => p?.adapterId === adapterId && String(p?.secrets?.apiKey || '').trim());
      if (!preferred) return { apiKey: '', baseUrl: '' };
      return {
        apiKey: String(preferred.secrets?.apiKey || '').trim(),
        baseUrl: String(preferred.settings?.regionEndpoint || preferred.baseUrl || '').trim().replace(/\/$/, '')
      };
    } catch {
      return { apiKey: '', baseUrl: '' };
    }
  }

  function getVaultTripoConfig() {
    return getVaultProviderConfig('tripo3d');
  }

  function upsertVaultProviderKey(adapterId, apiKey, baseUrl, actorUsername = 'studio') {
    const cleanKey = String(apiKey || '').trim();
    if (!cleanKey) return false;
    try {
      const existing = authService.db.getEncryptedStudioConfig('providers');
      const now = new Date().toISOString();
      const list = Array.isArray(existing) ? [...existing] : [];
      const idx = list.findIndex((p) => p?.adapterId === adapterId);
      if (idx >= 0) {
        const cur = list[idx];
        if (String(cur?.secrets?.apiKey || '').trim() === cleanKey && cur?.enabled === true) {
          return false;
        }
        list[idx] = {
          ...cur,
          enabled: true,
          baseUrl: baseUrl || cur.baseUrl,
          secrets: { ...(cur.secrets || {}), apiKey: cleanKey },
          updatedAt: now
        };
      } else {
        list.push({
          id: `${adapterId}-default`,
          adapterId,
          displayName: adapterId === 'tripo3d' ? 'Tripo3D (REST v3)' : adapterId === 'meshy' ? 'Meshy.ai (REST v2)' : adapterId,
          enabled: true,
          baseUrl: baseUrl || (adapterId === 'tripo3d' ? 'https://openapi.tripo3d.ai/v3' : 'https://api.meshy.ai/openapi/v2'),
          costPerCreditUsd: adapterId === 'tripo3d' ? 0.01 : 0.02,
          settings: adapterId === 'tripo3d' && baseUrl ? { regionEndpoint: baseUrl } : {},
          secrets: { apiKey: cleanKey },
          createdAt: now,
          updatedAt: now
        });
      }
      authService.db.setEncryptedStudioConfig('providers', list, actorUsername);
      return true;
    } catch {
      return false;
    }
  }

  // Healthcheck (public)
  if ((req.method === 'GET' || req.method === 'HEAD') && pathname === '/health') {
    if (req.method === 'HEAD') {
      res.statusCode = 200;
      res.end();
      return;
    }
    const authPub = authService.getPublicAuthState(req);
    const scultaProbe = await probeScultaHealth(600, false);
    const vaultTripo = getVaultTripoConfig();
    return sendJson(res, 200, {
      ok: true,
      service: 'modelscaper-studio',
      framework: 'nextjs-16.5.3',
      nodeVersion: process.version,
      publicUrl: PUBLIC_URL,
      tripoConfigured: Boolean(process.env.TRIPO3D_API_KEY || process.env.TRIPO_API_KEY || vaultTripo.apiKey),
      scultaAvailable: scultaProbe.available,
      gnmAvailable: fs.existsSync(GNM_PYTHON) && fs.existsSync(GNM_SCRIPT),
      gnmBodyCached: fs.existsSync(path.join(GENERATED_DIR, 'gnm-body-v4.glb')),
      gnmHeadCached: fs.existsSync(path.join(GENERATED_DIR, 'gnm-head-v4.glb')),
      humanoitAvailable: true,
      treegenAvailable: true,
      kimodoAvailable: true,
      authEnabled: authPub.requireLogin,
      authSetupRequired: authPub.setupRequired
    });
  }

  // Auth, Passkeys, TOTP 2FA, PAT Tokens, Roles, Settings, Telemetry Audit & Notification routes
  if (
    pathname.startsWith('/api/auth/') ||
    pathname === '/api/auth' ||
    pathname.startsWith('/api/admin/') ||
    pathname === '/api/admin' ||
    pathname === '/api/events' ||
    pathname === '/api/notifications/feed'
  ) {
    const handled = await authService.handleAuthRequest(req, res, { readJsonBody, sendJson, urlObj });
    if (handled) return;
  }

  // Proxy /mcp to MCP HTTP service (protected by session or Bearer PAT with mcp:call scope)
  if (pathname === '/mcp' || pathname.startsWith('/mcp/')) {
    if (req.method === 'OPTIONS') {
      res.statusCode = 204;
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      res.end();
      return;
    }
    const auth = authService.requireAuth(req, res, { minRole: 'viewer', scope: 'mcp:call' });
    if (!auth) return;
    return proxyToMcp(req, res, pathname, urlObj.search, auth);
  }

  // Local generated GLB / JSON assets (protected by session or Bearer PAT)
  if (pathname.startsWith('/local-assets/') && (req.method === 'GET' || req.method === 'HEAD')) {
    const auth = authService.requireAuth(req, res, { minRole: 'viewer', scope: 'studio:read' });
    if (!auth) return;
    return serveGeneratedFile(req, res, pathname.slice('/local-assets/'.length));
  }

  // Built-in Humanoit Studio status & optional local Companion / Paired Editor probe (MIT code; separate publisher terms for Epic runtime)
  if (pathname === '/api/providers/humanoit/status' && req.method === 'GET') {
    const auth = authService.requireAuth(req, res, { minRole: 'viewer', scope: 'studio:read' });
    if (!auth) return;
    let companionOnline = false;
    const rawTarget = urlObj.searchParams.get('url') || 'http://127.0.0.1:5848';
    try {
      const parsed = new URL(rawTarget);
      if (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 650);
        const r = await fetch(parsed.origin, { method: 'HEAD', signal: ctrl.signal }).catch(() => null);
        clearTimeout(timer);
        companionOnline = Boolean(r && r.status < 500);
      }
    } catch {
      companionOnline = false;
    }
    return sendJson(res, 200, {
      available: true,
      companionOnline,
      version: '1.4.0-mit',
      license: 'MIT (code); Epic MetaHuman runtime assets require separate user EULA consent',
      repo: 'https://github.com/azakhary/humanoit',
      rigProfiles: ['mixamo', 'mixamoColon', 'godot', 'ue5', 'unity']
    });
  }

  // Built-in TreeGen Studio (SamG-Coder/ProcThreeTree v2.31.0, MIT) status
  if (pathname === '/api/providers/treegen/status' && req.method === 'GET') {
    const auth = authService.requireAuth(req, res, { minRole: 'viewer', scope: 'studio:read' });
    if (!auth) return;
    return sendJson(res, 200, {
      available: true,
      version: '2.31.0',
      license: 'MIT',
      repo: 'https://github.com/SamG-Coder/ProcThreeTree',
      presetCount: 2277,
      modes: ['tree', 'rock', 'mineral', 'grass', 'environment']
    });
  }

  // Built-in Google GNM local parametric generator (no external API key required)
  if (pathname.startsWith('/api/providers/gnm')) {
    const startedAt = Date.now();
    const subPath = pathname.replace('/api/providers/gnm', '');
    const isMutation = req.method === 'POST';
    const auth = authService.requireAuth(req, res, {
      minRole: isMutation ? 'creator' : 'viewer',
      scope: isMutation ? 'studio:write' : 'studio:read'
    });
    if (!auth) return;

    let reqBody = null;
    try {
      if (req.method === 'GET' && subPath === '/status') {
        const bodyCached = fs.existsSync(path.join(GENERATED_DIR, 'gnm-body-v4.glb'));
        const headCached = fs.existsSync(path.join(GENERATED_DIR, 'gnm-head-v4.glb'));
        const available = fs.existsSync(GNM_PYTHON) && fs.existsSync(GNM_SCRIPT);
        let meta = null;
        const metaPath = path.join(GENERATED_DIR, 'gnm-meta.json');
        if (fs.existsSync(metaPath)) {
          try {
            meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
          } catch {
            meta = null;
          }
        }
        const respBody = { available, bodyCached, headCached, meta };
        recordProxyTelemetry({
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
        recordProxyTelemetry({
          req,
          auth,
          pathname,
          category: 'provider',
          successEventType: 'asset_download',
          statusCode: 200,
          startedAt,
          requestPayload: { assetName }
        });
        return serveGeneratedFile(req, res, assetName);
      }
      if (req.method === 'POST' && subPath === '/generate') {
        if (!fs.existsSync(GNM_PYTHON) || !fs.existsSync(GNM_SCRIPT)) {
          const errBody = { error: 'Built-in Google GNM Python environment is not installed in this container.' };
          recordProxyTelemetry({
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

        const outName = `gnm-${variant}-s${seed}-${expression}.glb`;
        const outPath = path.join(GENERATED_DIR, outName);
        const t0 = Date.now();
        const { stdout } = await execFileAsync(
          GNM_PYTHON,
          [GNM_SCRIPT, '--variant', variant, '--seed', String(seed), '--heightScale', heightScale.toFixed(3), '--expression', expression, '--out', outPath],
          { cwd: REPO_ROOT, timeout: 45_000, maxBuffer: 4 * 1024 * 1024 }
        );
        const elapsedMs = Date.now() - t0;
        let parsed = {};
        try {
          parsed = JSON.parse(stdout.trim());
        } catch {
          parsed = {};
        }
        const respBody = { ...parsed, variant, seed, heightScale, expression, elapsedMs, glbUrl: `/local-assets/${outName}` };
        recordProxyTelemetry({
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
      recordProxyTelemetry({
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
      const errBody = { error: err.message };
      recordProxyTelemetry({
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

  // Sculta v0.5.1 local CAD/CSG microservice proxy (GPL-3.0 separate process)
  if (pathname.startsWith('/api/providers/sculta')) {
    const startedAt = Date.now();
    const subPath = pathname.replace('/api/providers/sculta', '');
    const isMutation = req.method === 'POST';
    const auth = authService.requireAuth(req, res, {
      minRole: isMutation ? 'creator' : 'viewer',
      scope: isMutation ? 'studio:write' : 'studio:read'
    });
    if (!auth) return;

    let reqPayload = null;
    try {
      if (req.method === 'GET' && subPath === '/status') {
        const probe = await probeScultaHealth(2000, true);
        const respBody = {
          available: probe.available,
          version: probe.version,
          workers: probe.workers,
          license: 'GPL-3.0 (separate process)',
          repo: 'https://github.com/wrong-nebula/sculta',
          recipes: Object.keys(SCULTA_GEAR_RECIPES),
          presets: SCULTA_SHOWCASE_PRESETS
        };
        recordProxyTelemetry({
          req,
          auth,
          pathname,
          category: 'provider',
          successEventType: 'provider_status',
          statusCode: 200,
          startedAt,
          responsePayload: {
            available: probe.available,
            version: probe.version,
            workers: probe.workers,
            recipeCount: respBody.recipes.length,
            presetCount: respBody.presets.length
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

        const built = buildScultaGearScript(slot, item, opts);
        if (!built) {
          const errBody = { error: `Unknown Sculta gear recipe: ${slot}:${item}` };
          recordProxyTelemetry({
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
        const glbName = `sculta-gear-${hash}.glb`;
        const glbPath = path.join(GENERATED_DIR, glbName);
        const metaPath = path.join(GENERATED_DIR, `sculta-gear-${hash}.json`);

        if (fs.existsSync(glbPath)) {
          let meta = {};
          if (fs.existsSync(metaPath)) {
            try {
              meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
            } catch {
              meta = {};
            }
          }
          const stat = fs.statSync(glbPath);
          res.statusCode = 200;
          res.setHeader('Content-Type', 'model/gltf-binary');
          res.setHeader('Content-Length', String(stat.size));
          res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
          res.setHeader('ETag', `"${hash}"`);
          res.setHeader('X-Sculta-Cache', 'hit');
          if (meta.verts != null) res.setHeader('X-Sculta-Verts', String(meta.verts));
          if (meta.faces != null) res.setHeader('X-Sculta-Faces', String(meta.faces));
          if (meta.watertight != null) res.setHeader('X-Sculta-Watertight', String(meta.watertight));
          if (meta.execMs != null) res.setHeader('X-Sculta-Exec-Ms', String(meta.execMs));
          recordProxyTelemetry({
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
          fs.createReadStream(glbPath).pipe(res);
          return;
        }

        const upstream = await fetch(`${SCULTA_UPSTREAM_URL}/v1/eval`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code: built.code, format: 'glb', strict: false, unit: 'm' }),
          signal: AbortSignal.timeout(20_000)
        });
        const outBuf = Buffer.from(await upstream.arrayBuffer());
        if (!upstream.ok) {
          const errBody = parseJsonOrPreview(outBuf.toString('utf8')) || { error: `Sculta eval failed (${upstream.status})` };
          recordProxyTelemetry({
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

        fs.mkdirSync(GENERATED_DIR, { recursive: true });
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

        recordProxyTelemetry({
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
        res.setHeader('ETag', `"${hash}"`);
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
          recordProxyTelemetry({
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
        const upstream = await fetch(`${SCULTA_UPSTREAM_URL}/v1/eval`, {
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
          recordProxyTelemetry({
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
        fs.mkdirSync(GENERATED_DIR, { recursive: true });
        const outName = `sculta-custom-${hash}.${format}`;
        const outPath = path.join(GENERATED_DIR, outName);
        fs.writeFileSync(outPath, outBuf);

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

        recordProxyTelemetry({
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
      recordProxyTelemetry({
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
      const errBody = { error: `Sculta upstream unavailable: ${err.message}` };
      recordProxyTelemetry({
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

  // Frozen Vendored AI Skills Repo & CLI OAuth / Auto-Refresh
  if (pathname.startsWith('/api/ai/skills') || pathname.startsWith('/api/ai/oauth')) {
    const handled = await handleAiOAuthAndSkillsRequest(req, res, {
      pathname,
      authService,
      readJsonBody,
      sendJson,
      recordTelemetry: recordProxyTelemetry,
      repoRoot: REPO_ROOT
    });
    if (handled) return;
  }

  // Headless CLI & Copilot SDK runner status (Claude Code CLI, Codex CLI, GitHub Copilot CLI/SDK, Google Antigravity CLI)
  if (pathname === '/api/ai/cli/status' && req.method === 'GET') {
    const auth = authService.requireAuth(req, res, { minRole: 'viewer', scope: 'studio:read' });
    if (!auth) return;
    try {
      const force = urlObj.searchParams.get('refresh') === '1';
      const status = await getHeadlessCliStatus(force);
      return sendJson(res, 200, status);
    } catch (err) {
      return sendJson(res, 500, { error: `CLI status error: ${err.message}` });
    }
  }

  // Headless CLI & Copilot SDK prompt runner
  if (pathname === '/api/ai/cli/chat' && req.method === 'POST') {
    const startedAt = Date.now();
    const auth = authService.requireAuth(req, res, { minRole: 'reviewer', scope: 'studio:write' });
    if (!auth) return;
    let reqBody = null;
    try {
      const body = await readJsonBody(req);
      reqBody = body;
      const result = await runHeadlessCliChat(body, { repoRoot: REPO_ROOT });
      recordProxyTelemetry({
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
      const code = Number(err.statusCode) || 502;
      const errBody = { error: err.message };
      recordProxyTelemetry({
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

  // Live model catalog discovery proxy (OpenAI, Anthropic, GitHub Models, OpenRouter, Antigravity CLI, Ollama/vLLM)
  if (pathname === '/api/ai/models' && req.method === 'POST') {
    const startedAt = Date.now();
    const auth = authService.requireAuth(req, res, { minRole: 'viewer', scope: 'studio:read' });
    if (!auth) return;
    let reqBody = null;
    try {
      const body = await readJsonBody(req);
      reqBody = body;
      const result = await fetchLiveModelsForProvider(body);
      recordProxyTelemetry({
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
      const errBody = { ok: false, error: err.message, models: [] };
      recordProxyTelemetry({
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

  // Server-side CORS proxy for LLM AI Providers
  if (pathname === '/api/ai/chat' && req.method === 'POST') {
    const startedAt = Date.now();
    const auth = authService.requireAuth(req, res, { minRole: 'reviewer', scope: 'studio:write' });
    if (!auth) return;
    let reqBody = null;
    try {
      const body = await readJsonBody(req);
      reqBody = body;
      const targetUrl = String(body.url || '');
      if (!targetUrl.startsWith('https://')) {
        const errBody = { error: 'Only https:// LLM endpoints are permitted.' };
        recordProxyTelemetry({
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
      const headers = body.headers && typeof body.headers === 'object' ? body.headers : {};
      const upstream = await fetch(targetUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify(body.payload ?? {})
      });
      const text = await upstream.text();
      recordProxyTelemetry({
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
      const errBody = { error: `AI proxy error: ${err.message}` };
      recordProxyTelemetry({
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

  // Tripo3D v3 proxy (accepts Settings X-Tripo-Api-Key header or server TRIPO3D_API_KEY env var)
  if (pathname.startsWith('/api/providers/tripo3d')) {
    const startedAt = Date.now();
    const isMutation = req.method === 'POST';
    const auth = authService.requireAuth(req, res, {
      minRole: isMutation ? 'creator' : 'viewer',
      scope: isMutation ? 'studio:write' : 'studio:read'
    });
    if (!auth) return;

    const headerKey = typeof req.headers['x-tripo-api-key'] === 'string' ? req.headers['x-tripo-api-key'].trim() : '';
    const vaultTripo = getVaultTripoConfig();
    const envKey = (process.env.TRIPO3D_API_KEY || process.env.TRIPO_API_KEY || '').trim();
    const apiKey = headerKey || vaultTripo.apiKey || envKey;
    const keySource = headerKey ? 'settings' : vaultTripo.apiKey ? 'server_vault' : envKey ? 'server_env' : 'none';
    const ALLOWED_TRIPO_BASES = new Set(['https://openapi.tripo3d.ai/v3', 'https://openapi.tripo3d.com/v3']);
    const headerBase =
      typeof req.headers['x-tripo-base-url'] === 'string'
        ? req.headers['x-tripo-base-url'].trim().replace(/\/$/, '')
        : '';
    const baseUrl = ALLOWED_TRIPO_BASES.has(headerBase)
      ? headerBase
      : ALLOWED_TRIPO_BASES.has(vaultTripo.baseUrl)
        ? vaultTripo.baseUrl
        : (process.env.TRIPO3D_BASE_URL || 'https://openapi.tripo3d.ai/v3').replace(/\/$/, '');
    const subPath = pathname.replace('/api/providers/tripo3d', '');
    let reqBody = null;

    try {
      if (req.method === 'GET' && subPath === '/status') {
        if (!apiKey) {
          const respBody = { configured: false, keySource: 'none', baseUrl, balance: null, balanceError: null };
          recordProxyTelemetry({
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
        let balance = null;
        let balanceError = null;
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
        if (headerKey && !balanceError && (!auth.user || ['creator', 'admin'].includes(auth.user.role))) {
          upsertVaultProviderKey('tripo3d', headerKey, baseUrl, auth.user?.username || 'studio');
        }
        const respBody = { configured: true, keySource, baseUrl, balance, balanceError, vaultSynced: Boolean(headerKey && !balanceError) || keySource === 'server_vault' };
        recordProxyTelemetry({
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
        recordProxyTelemetry({
          req,
          auth,
          pathname,
          category: 'provider',
          successEventType: 'asset_download',
          statusCode: 200,
          startedAt,
          requestPayload: { assetName }
        });
        return serveGeneratedFile(req, res, assetName);
      }

      if (!apiKey) {
        const errBody = { error: 'Tripo3D API key is not configured (set it in Settings → 3D & Audio Providers or TRIPO3D_API_KEY env var).' };
        recordProxyTelemetry({
          req,
          auth,
          pathname,
          category: 'provider',
          successEventType: 'provider_request',
          statusCode: 401,
          startedAt,
          responsePayload: errBody
        });
        return sendJson(res, 401, errBody);
      }

      if (req.method === 'POST' && subPath === '/generate') {
        const body = await readJsonBody(req);
        reqBody = body;
        if (body.approved !== true) {
          const errBody = { error: 'APPROVAL_REQUIRED: Paid Tripo3D generation requires explicit user approval.' };
          recordProxyTelemetry({
            req,
            auth,
            pathname,
            category: 'provider',
            successEventType: 'asset_generated',
            statusCode: 403,
            startedAt,
            requestPayload: reqBody,
            responsePayload: errBody
          });
          return sendJson(res, 403, errBody);
        }
        const rawPrompt = String(body.prompt || '').trim();
        if (!rawPrompt) {
          const errBody = { error: 'Prompt is required.' };
          recordProxyTelemetry({
            req,
            auth,
            pathname,
            category: 'provider',
            successEventType: 'asset_generated',
            statusCode: 400,
            startedAt,
            requestPayload: reqBody,
            responsePayload: errBody
          });
          return sendJson(res, 400, errBody);
        }

        // Enforce bare symmetrical T-pose character generation (zero weapons, backpacks, capes, or armor)
        const sanitizeTripoBareCharacterTPosePrompt = (inputPrompt) => {
          const isFemale = /\b(female|woman|girl|heroine|lady|queen|goddess|priestess|witch|sorceress|valkyrie|swordswoman|she)\b/i.test(
            inputPrompt
          );
          let subject = inputPrompt
            .replace(/\b(a|an)\s+endboss\b/gi, 'powerful boss character')
            .replace(
              /\b(wielding|holding|carrying|armed\s+with|equipped\s+with|wearing|dressed\s+in|clad\s+in)\b[^,.]*/gi,
              ' '
            )
            .replace(
              /\b(greatsword|broad\s*sword|long\s*sword|short\s*sword|sword|katana|dagger|knife|blade|war\s*hammer|hammer|mace|flail|battle\s*axe|axe|halberd|spear|pike|lance|shield|buckler|crossbow|longbow|bow|arrows?|quiver|rifle|pistol|shotgun|blaster|gun|staff|scepter|wand|weapon|weapons)\b/gi,
              ' '
            )
            .replace(
              /\b(backpack|rucksack|knapsack|satchel|jetpack|pack|pouch|pouches|bag|cape|cloak|mantle|wings|pauldron|pauldrons|shoulder\s*pads?|cuirass|chest\s*plate|breast\s*plate|plate\s*armor|chain\s*mail|armor|armour|helmet|helm|crown|hat|hood|mask|visor|gauntlets?|gloves?|bracers?|greaves|boots?|shoes?|sandals?|robe|robes|tunic|coat|jacket|trenchcoat|sweater|shirt|skirt|dress|trousers|pants|jeans|belt|holster|scabbard|sheath|accessories|gear)\b/gi,
              ' '
            )
            .replace(
              /\b(a-pose|action\s+pose|dynamic\s+pose|fighting\s+pose|combat\s+stance|running|jumping|crouching|sitting|kneeling|pedestal|turntable|base\s+stand)\b/gi,
              ' '
            )
            .replace(/\s+/g, ' ')
            .replace(/^[\s,.;:-]+|[\s,.;:-]+$/g, '')
            .trim();

          if (!subject || subject.length < 4) {
            subject = isFemale ? 'athletic adult female human character' : 'athletic adult male human character';
          } else if (!/\b(human|character|person|man|woman|male|female|warrior|boss|elf|orc|dwarf|humanoid)\b/i.test(subject)) {
            subject = `${subject} humanoid character`;
          }
          subject = subject.slice(0, 180);

          const baseUnderwear = isFemale
            ? 'plain form-fitting neutral sports bra and briefs base underwear'
            : 'plain form-fitting neutral briefs base underwear';

          return (
            `Full-body bare unarmored ${subject} standing in a strict symmetrical T-pose facing straight forward, ` +
            `two arms stretched straight out horizontally at 90 degrees, empty open hands palms down with five clearly separated fingers on each hand, ` +
            `two straight separated legs with bare feet flat on floor, wearing only ${baseUnderwear}, ` +
            `no weapons, no held objects, no backpack, no cape, no cloak, no armor, no helmet, no gloves, no boots, no loose clothing, ` +
            `clean anatomically accurate humanoid proportions and manifold game-ready topology`
          );
        };

        const enforceBareTPose = body.bareTPose !== false;
        const prompt = enforceBareTPose ? sanitizeTripoBareCharacterTPosePrompt(rawPrompt) : rawPrompt;
        const negativePrompt =
          'weapons, sword, hammer, axe, shield, bow, gun, staff, holding items, backpack, quiver, bag, cape, cloak, wings, ' +
          'armor, pauldrons, helmet, hat, gloves, gauntlets, boots, shoes, robe, coat, skirt, extra arms, multiple arms, four arms, ' +
          'extra hands, extra fingers, six fingers, fused fingers, deformed hands, weird legs, extra legs, fused legs, bent arms, action pose, pedestal, stand';

        // Keep face_limit <= 60,000 (default 28,000) so Tripo /v3/animations/rig (<100k face limit) always succeeds cleanly
        const rawFaceLimit = Number(body.face_limit);
        const safeFaceLimit =
          Number.isFinite(rawFaceLimit) && rawFaceLimit > 0
            ? Math.max(4000, Math.min(60000, Math.round(rawFaceLimit)))
            : 28000;

        const payload = {
          prompt,
          negative_prompt: negativePrompt,
          model: String(body.model || 'v3.1-20260211'),
          texture: body.texture !== false,
          pbr: body.pbr !== false,
          face_limit: safeFaceLimit
        };

        let upstream = await fetch(`${baseUrl}/generation/text-to-model`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
          body: JSON.stringify(payload)
        });
        let respJson = await upstream.json();

        // Fallback if a specific Tripo model variant rejects negative_prompt
        if (upstream.status === 400 && payload.negative_prompt) {
          const fallbackPayload = {
            prompt: payload.prompt,
            model: payload.model,
            texture: payload.texture,
            pbr: payload.pbr,
            face_limit: payload.face_limit
          };
          upstream = await fetch(`${baseUrl}/generation/text-to-model`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
            body: JSON.stringify(fallbackPayload)
          });
          respJson = await upstream.json();
        }

        const enrichedResp =
          respJson && typeof respJson === 'object'
            ? { ...respJson, sanitizedPrompt: prompt, faceLimit: safeFaceLimit, bareTPoseEnforced: enforceBareTPose }
            : respJson;

        recordProxyTelemetry({
          req,
          auth,
          pathname,
          category: 'provider',
          successEventType: 'asset_generated',
          triggerNotificationsOnSuccess: true,
          statusCode: upstream.status,
          startedAt,
          requestPayload: payload,
          responsePayload: enrichedResp,
          title: 'Tripo3D Bare T-Pose Generation Submitted',
          message: `Submitted Tripo3D bare T-pose (${payload.model}, ${safeFaceLimit} faces) for "${rawPrompt.slice(0, 80)}"`
        });
        return sendJson(res, upstream.status, enrichedResp);
      }

      if (req.method === 'POST' && subPath === '/rig-check') {
        const body = await readJsonBody(req);
        reqBody = body;
        const upstream = await fetch(`${baseUrl}/animations/rig-check`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
          body: JSON.stringify({ input: body.taskId })
        });
        const respJson = await upstream.json();
        recordProxyTelemetry({
          req,
          auth,
          pathname,
          category: 'provider',
          successEventType: 'provider_request',
          statusCode: upstream.status,
          startedAt,
          requestPayload: reqBody,
          responsePayload: respJson
        });
        return sendJson(res, upstream.status, respJson);
      }

      if (req.method === 'POST' && subPath === '/rig') {
        const body = await readJsonBody(req);
        reqBody = body;
        if (body.approved !== true) {
          const errBody = { error: 'APPROVAL_REQUIRED: Paid Tripo3D rigging requires explicit approval.' };
          recordProxyTelemetry({
            req,
            auth,
            pathname,
            category: 'provider',
            successEventType: 'rig_done',
            statusCode: 403,
            startedAt,
            requestPayload: reqBody,
            responsePayload: errBody
          });
          return sendJson(res, 403, errBody);
        }
        const baseRigPayload = {
          input: body.taskId,
          rig_type: body.rigType || 'biped',
          spec: body.spec || 'mixamo'
        };
        const requestedRigModel = String(body.model || 'v3.0-20260909');
        const firstRigPayload = {
          ...baseRigPayload,
          model: requestedRigModel
        };

        let upstream = await fetch(`${baseUrl}/animations/rig`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
          body: JSON.stringify(firstRigPayload)
        });
        let respJson = await upstream.json();

        if (!upstream.ok && requestedRigModel !== 'v2.5-20260210') {
          upstream = await fetch(`${baseUrl}/animations/rig`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
            body: JSON.stringify({ ...baseRigPayload, model: 'v2.5-20260210' })
          });
          respJson = await upstream.json();
        }

        recordProxyTelemetry({
          req,
          auth,
          pathname,
          category: 'provider',
          successEventType: 'rig_done',
          triggerNotificationsOnSuccess: true,
          statusCode: upstream.status,
          startedAt,
          requestPayload: reqBody,
          responsePayload: respJson,
          title: 'Tripo3D Auto-Rig Submitted',
          message: `Submitted Tripo3D auto-rig (${body.rigType || 'biped'}) for task ${body.taskId || 'unknown'}`
        });
        return sendJson(res, upstream.status, respJson);
      }

      if (req.method === 'GET' && subPath.startsWith('/tasks/')) {
        const taskId = subPath.slice('/tasks/'.length).replace(/[^a-zA-Z0-9_-]/g, '');
        const upstream = await fetch(`${baseUrl}/tasks/${encodeURIComponent(taskId)}`, {
          headers: { Authorization: `Bearer ${apiKey}` }
        });
        const json = await upstream.json();
        let localGlbUrl = null;
        const remoteUrl = json.data?.output?.model_url || json.data?.output?.pbr_model || json.data?.output?.model;
        if (json.data?.status === 'success' && remoteUrl && remoteUrl.startsWith('https://')) {
          const outFile = path.join(GENERATED_DIR, `${taskId}.glb`);
          if (!fs.existsSync(outFile)) {
            const dl = await fetch(remoteUrl);
            if (dl.ok) fs.writeFileSync(outFile, Buffer.from(await dl.arrayBuffer()));
          }
          if (fs.existsSync(outFile)) localGlbUrl = `/local-assets/${taskId}.glb`;
        }
        const respBody = { ...json, localGlbUrl };
        const isDone = json.data?.status === 'success';
        recordProxyTelemetry({
          req,
          auth,
          pathname,
          category: 'provider',
          successEventType: isDone ? 'asset_generated' : 'provider_task_poll',
          triggerNotificationsOnSuccess: isDone,
          statusCode: upstream.status,
          startedAt,
          requestPayload: { taskId },
          responsePayload: respBody,
          title: isDone ? 'Tripo3D Asset Ready' : '',
          message: isDone ? `Tripo3D task ${taskId} completed (${localGlbUrl || 'remote'})` : ''
        });
        return sendJson(res, upstream.status, respBody);
      }

      if (req.method === 'POST' && subPath === '/retexture') {
        const body = await readJsonBody(req);
        reqBody = body;
        if (body.approved !== true) {
          return sendJson(res, 403, { error: 'APPROVAL_REQUIRED: Paid Tripo3D retexturing requires explicit approval.' });
        }
        const upstream = await fetch(`${baseUrl}/models/texture`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
          body: JSON.stringify({
            input: body.taskId,
            prompt: String(body.prompt || '').trim() || undefined,
            pbr: body.pbr !== false
          })
        });
        const respJson = await upstream.json();
        recordProxyTelemetry({
          req,
          auth,
          pathname,
          category: 'provider',
          successEventType: 'asset_generated',
          statusCode: upstream.status,
          startedAt,
          requestPayload: reqBody,
          responsePayload: respJson,
          title: 'Tripo3D PBR Retexture Submitted',
          message: `Submitted Tripo3D retexture pass for task ${body.taskId || 'unknown'}`
        });
        return sendJson(res, upstream.status, respJson);
      }

      const errBody = { error: 'Unknown Tripo3D proxy route' };
      recordProxyTelemetry({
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
      const errBody = { error: err.message };
      recordProxyTelemetry({
        req,
        auth,
        pathname,
        category: 'provider',
        successEventType: 'provider_request',
        statusCode: 500,
        startedAt,
        requestPayload: reqBody,
        responsePayload: errBody
      });
      return sendJson(res, 500, errBody);
    }
  }

  // Meshy.ai REST v2 proxy (accepts X-Meshy-Api-Key header, encrypted SQLite vault, or MESHY_API_KEY env var)
  if (pathname.startsWith('/api/providers/meshy')) {
    const startedAt = Date.now();
    const isMutation = req.method === 'POST';
    const auth = authService.requireAuth(req, res, {
      minRole: isMutation ? 'creator' : 'viewer',
      scope: isMutation ? 'studio:write' : 'studio:read'
    });
    if (!auth) return;

    const headerKey = typeof req.headers['x-meshy-api-key'] === 'string' ? req.headers['x-meshy-api-key'].trim() : '';
    const vaultMeshy = getVaultProviderConfig('meshy');
    const envKey = (process.env.MESHY_API_KEY || '').trim();
    const apiKey = headerKey || vaultMeshy.apiKey || envKey;
    const keySource = headerKey ? 'settings' : vaultMeshy.apiKey ? 'server_vault' : envKey ? 'server_env' : 'none';
    const baseUrl = 'https://api.meshy.ai/openapi/v2';
    const subPath = pathname.replace('/api/providers/meshy', '');

    try {
      if (req.method === 'GET' && subPath === '/status') {
        if (headerKey && (!auth.user || ['creator', 'admin'].includes(auth.user.role))) {
          upsertVaultProviderKey('meshy', headerKey, baseUrl, auth.user?.username || 'studio');
        }
        return sendJson(res, 200, { configured: Boolean(apiKey), keySource, baseUrl });
      }

      if (!apiKey) {
        return sendJson(res, 401, {
          error: 'Meshy.ai API key is not configured (set it in Settings → 3D & Audio Providers or MESHY_API_KEY env var).'
        });
      }

      if (req.method === 'POST' && subPath === '/generate') {
        const body = await readJsonBody(req);
        if (body.approved !== true) {
          return sendJson(res, 403, { error: 'APPROVAL_REQUIRED: Paid Meshy.ai generation requires explicit user approval.' });
        }
        const prompt = String(body.prompt || '').trim();
        if (!prompt) return sendJson(res, 400, { error: 'Prompt is required.' });
        const payload = {
          mode: body.mode || 'preview',
          prompt,
          art_style: body.artStyle || 'realistic',
          should_remesh: true
        };
        const upstream = await fetch(`${baseUrl}/text-to-3d`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
          body: JSON.stringify(payload)
        });
        const respJson = await upstream.json();
        recordProxyTelemetry({
          req,
          auth,
          pathname,
          category: 'provider',
          successEventType: 'asset_generated',
          triggerNotificationsOnSuccess: true,
          statusCode: upstream.status,
          startedAt,
          requestPayload: payload,
          responsePayload: respJson,
          title: 'Meshy.ai Generation Submitted',
          message: `Submitted Meshy.ai text-to-3d for "${prompt.slice(0, 80)}"`
        });
        return sendJson(res, upstream.status, respJson);
      }

      if (req.method === 'POST' && subPath === '/refine') {
        const body = await readJsonBody(req);
        if (body.approved !== true) {
          return sendJson(res, 403, { error: 'APPROVAL_REQUIRED: Paid Meshy.ai refine requires explicit user approval.' });
        }
        const upstream = await fetch(`${baseUrl}/text-to-3d`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
          body: JSON.stringify({
            mode: 'refine',
            preview_task_id: body.taskId,
            enable_pbr: true,
            texture_prompt: String(body.prompt || '').trim() || undefined
          })
        });
        const respJson = await upstream.json();
        return sendJson(res, upstream.status, respJson);
      }

      if (req.method === 'GET' && subPath.startsWith('/tasks/')) {
        const taskId = subPath.slice('/tasks/'.length).replace(/[^a-zA-Z0-9_-]/g, '');
        const upstream = await fetch(`${baseUrl}/text-to-3d/${encodeURIComponent(taskId)}`, {
          headers: { Authorization: `Bearer ${apiKey}` }
        });
        const json = await upstream.json();
        let localGlbUrl = null;
        const remoteUrl = json.model_urls?.glb;
        if (json.status === 'SUCCEEDED' && typeof remoteUrl === 'string' && remoteUrl.startsWith('https://')) {
          const outFile = path.join(GENERATED_DIR, `meshy-${taskId}.glb`);
          if (!fs.existsSync(outFile)) {
            const dl = await fetch(remoteUrl);
            if (dl.ok) fs.writeFileSync(outFile, Buffer.from(await dl.arrayBuffer()));
          }
          if (fs.existsSync(outFile)) localGlbUrl = `/local-assets/meshy-${taskId}.glb`;
        }
        return sendJson(res, upstream.status, { ...json, localGlbUrl });
      }

      return sendJson(res, 404, { error: 'Unknown Meshy.ai proxy route' });
    } catch (err) {
      return sendJson(res, 500, { error: err.message });
    }
  }

  // NVIDIA Kimodo (nv-tlabs/kimodo · SOMA-RP v1.2) status & optional local/cloud GPU diffusion bridge
  if (pathname.startsWith('/api/providers/kimodo')) {
    const startedAt = Date.now();
    const subPath = pathname.replace('/api/providers/kimodo', '');
    const isMutation = req.method === 'POST';
    const auth = authService.requireAuth(req, res, {
      minRole: isMutation ? 'creator' : 'viewer',
      scope: isMutation ? 'studio:write' : 'studio:read'
    });
    if (!auth) return;

    const rawUpstream = String(
      urlObj.searchParams.get('url') || process.env.KIMODO_UPSTREAM_URL || 'http://127.0.0.1:7860'
    )
      .trim()
      .replace(/\/$/, '');
    const isSafeLocalUpstream = /^http:\/\/(127\.0\.0\.1|localhost):(7860|7861|8000|8088)$/.test(rawUpstream);

    if (req.method === 'GET' && (subPath === '/status' || subPath === '')) {
      let upstreamOnline = false;
      if (isSafeLocalUpstream) {
        try {
          const probe = await fetch(rawUpstream, { method: 'HEAD', signal: AbortSignal.timeout(450) });
          upstreamOnline = probe.ok || probe.status < 500;
        } catch {
          upstreamOnline = false;
        }
      }
      const respBody = {
        available: true,
        builtinCompilerReady: true,
        upstreamOnline,
        upstreamUrl: isSafeLocalUpstream ? rawUpstream : 'http://127.0.0.1:7860',
        defaultModel: 'Kimodo-SOMA-RP-v1.2',
        models: [
          'Kimodo-SOMA-RP-v1.2',
          'Kimodo-SOMA-RP-ArdyRep-v1.2',
          'Kimodo-SOMA-SEED-v1.1',
          'Kimodo-G1-RP-v1',
          'Kimodo-SMPLX-RP-v1'
        ],
        motionLibraryCount: 98,
        license: 'Apache-2.0 / NVIDIA Open Model License'
      };
      recordProxyTelemetry({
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

    if (req.method === 'POST' && subPath === '/generate') {
      const body = await readJsonBody(req);
      const prompt = String(body.prompt || '').trim();
      if (!prompt) {
        return sendJson(res, 400, { error: 'Kimodo motion prompt is required.' });
      }
      const model = String(body.model || 'Kimodo-SOMA-RP-v1.2');
      const durationSec = Math.max(1, Math.min(12, Number(body.durationSec || 4.5)));
      const respBody = {
        ok: true,
        mode: 'builtin_kinematic_compiler',
        model,
        skeleton: model.includes('G1') ? 'Unitree G1' : model.includes('SMPLX') ? 'SMPL-X22' : 'somaskel77',
        prompt,
        durationSec,
        footGroundedMm: 0.0
      };
      recordProxyTelemetry({
        req,
        auth,
        pathname,
        category: 'provider',
        successEventType: 'asset_generated',
        statusCode: 200,
        startedAt,
        requestPayload: { prompt, model, durationSec },
        responsePayload: respBody,
        title: 'NVIDIA Kimodo Motion Synthesized',
        message: `Synthesized ${durationSec}s Kimodo motion (${model}) for "${prompt.slice(0, 72)}"`
      });
      return sendJson(res, 200, respBody);
    }

    return sendJson(res, 404, { error: 'Unknown Kimodo route' });
  }

  // Dynamic PUBLIC_URL injection for /llms.txt (public)
  if ((req.method === 'GET' || req.method === 'HEAD') && pathname === '/llms.txt') {
    const llmsPath = fs.existsSync(path.join(DIST_DIR, 'llms.txt'))
      ? path.join(DIST_DIR, 'llms.txt')
      : path.join(__dirname, 'public', 'llms.txt');
    if (fs.existsSync(llmsPath)) {
      const content = fs
        .readFileSync(llmsPath, 'utf8')
        .replaceAll('http://localhost:5173', PUBLIC_URL)
        .replaceAll('http://localhost:8787/mcp', `${PUBLIC_URL}/mcp`);
      res.statusCode = 200;
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache');
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      res.end(content);
      return;
    }
  }

  // Next.js 16.5.3 custom dev server delegation when running `node server.mjs --dev`
  if (nextDevRequestHandler) {
    return nextDevRequestHandler(req, res);
  }

  // Static file serving from Next.js 16.5.3 apps/artifact/dist + SPA fallback
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return sendJson(res, 405, { error: 'Method not allowed' });
  }

  const normalized = path.posix.normalize(pathname).replace(/^(\.\.[/\\])+/, '');
  let filePath = path.join(DIST_DIR, normalized === '/' ? 'index.html' : normalized);
  if (!filePath.startsWith(DIST_DIR) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    const htmlCandidate = `${filePath}.html`;
    if (htmlCandidate.startsWith(DIST_DIR) && fs.existsSync(htmlCandidate) && !fs.statSync(htmlCandidate).isDirectory()) {
      filePath = htmlCandidate;
    } else {
      filePath = path.join(DIST_DIR, 'index.html');
    }
  }
  if (!fs.existsSync(filePath)) {
    return sendJson(res, 500, { error: 'Built Next.js studio bundle not found in apps/artifact/dist.' });
  }

  const ext = path.extname(filePath).toLowerCase();
  const stat = fs.statSync(filePath);
  res.statusCode = 200;
  res.setHeader('Content-Type', MIME_TYPES[ext] || 'application/octet-stream');
  res.setHeader('Content-Length', String(stat.size));
  const isImmutableAsset =
    filePath.includes(`${path.sep}_next${path.sep}static${path.sep}`) ||
    filePath.includes(`${path.sep}assets${path.sep}`);
  res.setHeader('Cache-Control', isImmutableAsset ? 'public, max-age=31536000, immutable' : 'no-cache');
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  fs.createReadStream(filePath).pipe(res);
}

const IS_NEXT_DEV = process.argv.includes('--dev');
let nextDevRequestHandler = null;

async function startStudioServer() {
  if (IS_NEXT_DEV) {
    const nextMod = await import('next');
    const createNextApp = nextMod.default || nextMod;
    const nextApp = createNextApp({ dev: true, dir: __dirname });
    await nextApp.prepare();
    nextDevRequestHandler = nextApp.getRequestHandler();
  }

  const server = http.createServer((req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(self), geolocation=()');
    void handleRequest(req, res).catch((err) => {
      console.error('[modelscaper-studio] Unhandled error:', err);
      if (!res.headersSent) {
        sendJson(res, 500, { error: 'Internal server error' });
      }
    });
  });

  const stopOAuthRefreshLoop = startCliOAuthAutoRefreshLoop({
    onRefreshError(providerId, message) {
      authService.telemetry.emitStudioEvent({
        eventType: 'api_error',
        category: 'ai',
        severity: 'warning',
        title: `CLI OAuth Auto-Refresh Needs Attention (${providerId})`,
        message: `${message} — Open Settings → AI LLMs & Token Ledger to refresh or re-sign in.`
      });
    }
  });

  server.listen(PORT, HOST, () => {
    console.log(
      `[modelscaper-studio] Next.js 16.5.3 (${IS_NEXT_DEV ? 'dev' : 'prod'}) listening on http://${HOST}:${PORT} (node ${process.version}, public: ${PUBLIC_URL})`
    );
  });

  for (const signal of ['SIGTERM', 'SIGINT']) {
    process.on(signal, () => {
      console.log(`[modelscaper-studio] received ${signal}, closing gracefully...`);
      stopOAuthRefreshLoop();
      server.close(() => process.exit(0));
      setTimeout(() => process.exit(0), 5000).unref();
    });
  }
}

void startStudioServer();

