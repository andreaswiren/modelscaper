import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { createAuthService } from './auth/routes.mjs';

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
const GNM_PYTHON = process.env.GNM_PYTHON || path.join(REPO_ROOT, '.venv-gnm/bin/python');
const GNM_SCRIPT = process.env.GNM_SCRIPT || path.join(REPO_ROOT, 'workers/gnm/gnm_service.py');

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

async function proxyToMcp(req, res, pathname, search) {
  try {
    const targetPath = pathname === '/mcp' || pathname === '/mcp/' ? '/mcp' : pathname.replace(/^\/mcp/, '') || '/mcp';
    const targetUrl = `${MCP_UPSTREAM_URL}${targetPath}${search}`;
    const bodyBuf = req.method === 'GET' || req.method === 'HEAD' ? undefined : await readBodyBuffer(req);
    const upstream = await fetch(targetUrl, {
      method: req.method,
      headers: {
        ...(req.headers['content-type'] ? { 'Content-Type': String(req.headers['content-type']) } : {}),
        ...(req.headers.authorization ? { Authorization: String(req.headers.authorization) } : {})
      },
      body: bodyBuf && bodyBuf.length > 0 ? bodyBuf : undefined
    });
    const outBuf = Buffer.from(await upstream.arrayBuffer());
    res.statusCode = upstream.status;
    res.setHeader('Content-Type', upstream.headers.get('content-type') || 'application/json; charset=utf-8');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.end(outBuf);
  } catch (err) {
    sendJson(res, 502, { error: `MCP upstream unavailable: ${err.message}` });
  }
}

async function handleRequest(req, res) {
  const urlObj = new URL(req.url || '/', `http://localhost:${PORT}`);
  const pathname = urlObj.pathname;

  // Healthcheck (public)
  if ((req.method === 'GET' || req.method === 'HEAD') && pathname === '/health') {
    if (req.method === 'HEAD') {
      res.statusCode = 200;
      res.end();
      return;
    }
    const authPub = authService.getPublicAuthState(req);
    return sendJson(res, 200, {
      ok: true,
      service: 'modelscaper-studio',
      nodeVersion: process.version,
      publicUrl: PUBLIC_URL,
      tripoConfigured: Boolean(process.env.TRIPO3D_API_KEY || process.env.TRIPO_API_KEY),
      gnmAvailable: fs.existsSync(GNM_PYTHON) && fs.existsSync(GNM_SCRIPT),
      gnmBodyCached: fs.existsSync(path.join(GENERATED_DIR, 'gnm-body-v4.glb')),
      gnmHeadCached: fs.existsSync(path.join(GENERATED_DIR, 'gnm-head-v4.glb')),
      authEnabled: authPub.requireLogin,
      authSetupRequired: authPub.setupRequired
    });
  }

  // Auth, Passkeys, TOTP 2FA, PAT Tokens, Roles, Settings & Audit routes
  if (pathname.startsWith('/api/auth/') || pathname === '/api/auth' || pathname.startsWith('/api/admin/') || pathname === '/api/admin') {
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
    return proxyToMcp(req, res, pathname, urlObj.search);
  }

  // Local generated GLB / JSON assets (protected by session or Bearer PAT)
  if (pathname.startsWith('/local-assets/') && (req.method === 'GET' || req.method === 'HEAD')) {
    const auth = authService.requireAuth(req, res, { minRole: 'viewer', scope: 'studio:read' });
    if (!auth) return;
    return serveGeneratedFile(req, res, pathname.slice('/local-assets/'.length));
  }

  // Built-in Google GNM local parametric generator (no external API key required)
  if (pathname.startsWith('/api/providers/gnm')) {
    const subPath = pathname.replace('/api/providers/gnm', '');
    const isMutation = req.method === 'POST';
    const auth = authService.requireAuth(req, res, {
      minRole: isMutation ? 'creator' : 'viewer',
      scope: isMutation ? 'studio:write' : 'studio:read'
    });
    if (!auth) return;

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
        return sendJson(res, 200, { available, bodyCached, headCached, meta });
      }
      if ((req.method === 'GET' || req.method === 'HEAD') && subPath.startsWith('/asset/')) {
        return serveGeneratedFile(req, res, subPath.slice('/asset/'.length));
      }
      if (req.method === 'POST' && subPath === '/generate') {
        if (!fs.existsSync(GNM_PYTHON) || !fs.existsSync(GNM_SCRIPT)) {
          return sendJson(res, 503, { error: 'Built-in Google GNM Python environment is not installed in this container.' });
        }
        const body = await readJsonBody(req);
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
        return sendJson(res, 200, { ...parsed, variant, seed, heightScale, expression, elapsedMs, glbUrl: `/local-assets/${outName}` });
      }
      return sendJson(res, 404, { error: 'Unknown GNM route' });
    } catch (err) {
      return sendJson(res, 500, { error: err.message });
    }
  }

  // Server-side CORS proxy for LLM AI Providers
  if (pathname === '/api/ai/chat' && req.method === 'POST') {
    const auth = authService.requireAuth(req, res, { minRole: 'reviewer', scope: 'studio:write' });
    if (!auth) return;
    try {
      const body = await readJsonBody(req);
      const targetUrl = String(body.url || '');
      if (!targetUrl.startsWith('https://')) {
        return sendJson(res, 400, { error: 'Only https:// LLM endpoints are permitted.' });
      }
      const headers = body.headers && typeof body.headers === 'object' ? body.headers : {};
      const upstream = await fetch(targetUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify(body.payload ?? {})
      });
      const text = await upstream.text();
      res.statusCode = upstream.status;
      res.setHeader('Content-Type', upstream.headers.get('content-type') || 'application/json');
      res.end(text);
      return;
    } catch (err) {
      return sendJson(res, 502, { error: `AI proxy error: ${err.message}` });
    }
  }

  // Tripo3D v3 proxy
  if (pathname.startsWith('/api/providers/tripo3d')) {
    const isMutation = req.method === 'POST';
    const auth = authService.requireAuth(req, res, {
      minRole: isMutation ? 'creator' : 'viewer',
      scope: isMutation ? 'studio:write' : 'studio:read'
    });
    if (!auth) return;

    const apiKey = process.env.TRIPO3D_API_KEY || process.env.TRIPO_API_KEY || '';
    const baseUrl = (process.env.TRIPO3D_BASE_URL || 'https://openapi.tripo3d.ai/v3').replace(/\/$/, '');
    const subPath = pathname.replace('/api/providers/tripo3d', '');

    try {
      if (req.method === 'GET' && subPath === '/status') {
        if (!apiKey) {
          return sendJson(res, 200, { configured: false, baseUrl, balance: null });
        }
        let balance = null;
        try {
          const accRes = await fetch(`${baseUrl}/account/balance`, {
            headers: { Authorization: `Bearer ${apiKey}` }
          });
          if (accRes.ok) balance = await accRes.json();
        } catch {
          // ignore transient account balance lookup error
        }
        return sendJson(res, 200, { configured: true, baseUrl, balance });
      }

      if ((req.method === 'GET' || req.method === 'HEAD') && subPath.startsWith('/asset/')) {
        return serveGeneratedFile(req, res, subPath.slice('/asset/'.length));
      }

      if (!apiKey) {
        return sendJson(res, 401, { error: 'TRIPO3D_API_KEY is not configured on the server yet.' });
      }

      if (req.method === 'POST' && subPath === '/generate') {
        const body = await readJsonBody(req);
        if (body.approved !== true) {
          return sendJson(res, 403, { error: 'APPROVAL_REQUIRED: Paid Tripo3D generation requires explicit user approval.' });
        }
        const prompt = String(body.prompt || '').trim();
        if (!prompt) return sendJson(res, 400, { error: 'Prompt is required.' });
        const payload = {
          prompt,
          model: String(body.model || 'v3.1-20260211'),
          texture: body.texture !== false,
          pbr: body.pbr !== false
        };
        if (body.face_limit) payload.face_limit = Number(body.face_limit);
        const upstream = await fetch(`${baseUrl}/generation/text-to-model`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
          body: JSON.stringify(payload)
        });
        return sendJson(res, upstream.status, await upstream.json());
      }

      if (req.method === 'POST' && subPath === '/rig-check') {
        const body = await readJsonBody(req);
        const upstream = await fetch(`${baseUrl}/animations/rig-check`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
          body: JSON.stringify({ input: body.taskId })
        });
        return sendJson(res, upstream.status, await upstream.json());
      }

      if (req.method === 'POST' && subPath === '/rig') {
        const body = await readJsonBody(req);
        if (body.approved !== true) {
          return sendJson(res, 403, { error: 'APPROVAL_REQUIRED: Paid Tripo3D rigging requires explicit approval.' });
        }
        const upstream = await fetch(`${baseUrl}/animations/rig`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
          body: JSON.stringify({
            input: body.taskId,
            rig_type: body.rigType || 'biped',
            model: body.model || 'v3.0-20260909',
            spec: body.spec || 'mixamo'
          })
        });
        return sendJson(res, upstream.status, await upstream.json());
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
        return sendJson(res, upstream.status, { ...json, localGlbUrl });
      }

      return sendJson(res, 404, { error: 'Unknown Tripo3D proxy route' });
    } catch (err) {
      return sendJson(res, 500, { error: err.message });
    }
  }

  // Dynamic PUBLIC_URL injection for /llms.txt (public)
  if ((req.method === 'GET' || req.method === 'HEAD') && pathname === '/llms.txt') {
    const llmsPath = path.join(DIST_DIR, 'llms.txt');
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

  // Static file serving from apps/artifact/dist + SPA fallback
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return sendJson(res, 405, { error: 'Method not allowed' });
  }

  const normalized = path.posix.normalize(pathname).replace(/^(\.\.[/\\])+/, '');
  let filePath = path.join(DIST_DIR, normalized === '/' ? 'index.html' : normalized);
  if (!filePath.startsWith(DIST_DIR) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    filePath = path.join(DIST_DIR, 'index.html');
  }
  if (!fs.existsSync(filePath)) {
    return sendJson(res, 500, { error: 'Built studio bundle not found in apps/artifact/dist.' });
  }

  const ext = path.extname(filePath).toLowerCase();
  const stat = fs.statSync(filePath);
  res.statusCode = 200;
  res.setHeader('Content-Type', MIME_TYPES[ext] || 'application/octet-stream');
  res.setHeader('Content-Length', String(stat.size));
  res.setHeader(
    'Cache-Control',
    filePath.includes(`${path.sep}assets${path.sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache'
  );
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  fs.createReadStream(filePath).pipe(res);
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

server.listen(PORT, HOST, () => {
  console.log(`[modelscaper-studio] listening on http://${HOST}:${PORT} (node ${process.version}, public: ${PUBLIC_URL})`);
});

for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => {
    console.log(`[modelscaper-studio] received ${signal}, closing gracefully...`);
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 5000).unref();
  });
}
