import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const execFileAsync = promisify(execFile);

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

function modelscaperServerPlugin(): Plugin {
  const repoRoot = path.resolve(import.meta.dirname, '../..');
  const generatedDir = path.resolve(import.meta.dirname, 'public/generated');
  const gnmPython = path.join(repoRoot, '.venv-gnm/bin/python');
  const gnmScript = path.join(repoRoot, 'workers/gnm/gnm_service.py');
  let authServicePromise: Promise<{
    handleAuthRequest: (
      req: IncomingMessage,
      res: ServerResponse,
      helpers: { readJsonBody: typeof readJsonBody; sendJson: typeof sendJson; urlObj: URL }
    ) => Promise<boolean>;
    requireAuth: (
      req: IncomingMessage,
      res: ServerResponse,
      opts?: { minRole?: string; scope?: string | null }
    ) => unknown;
  }> | null = null;

  const getAuthService = () => {
    if (!authServicePromise) {
      // @ts-expect-error ESM .mjs runtime module loaded directly in Vite dev server
      authServicePromise = import('./auth/routes.mjs').then((mod: { createAuthService: (o: unknown) => unknown }) =>
        mod.createAuthService({ publicUrl: 'http://localhost:5173', repoRoot })
      ) as typeof authServicePromise;
    }
    return authServicePromise!;
  };

  return {
    name: 'modelscaper-server-proxy',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (!req.url) return next();
        const urlObj = new URL(req.url, 'http://localhost:5173');
        const pathname = urlObj.pathname;

        // 0. Authentication, Passkeys, TOTP 2FA, PAT Tokens & Admin RBAC routes
        if (
          pathname.startsWith('/api/auth/') ||
          pathname === '/api/auth' ||
          pathname.startsWith('/api/admin/') ||
          pathname === '/api/admin'
        ) {
          try {
            const auth = await getAuthService();
            const handled = await auth.handleAuthRequest(req, res, { readJsonBody, sendJson, urlObj });
            if (handled) return;
          } catch (err) {
            return sendJson(res, 500, { error: (err as Error).message });
          }
        }

        // 1. Neutral local generated GLB / JSON asset server (supports GET & HEAD)
        if (pathname.startsWith('/local-assets/') && (req.method === 'GET' || req.method === 'HEAD')) {
          const auth = await getAuthService();
          if (!auth.requireAuth(req, res, { minRole: 'viewer', scope: 'studio:read' })) return;
          serveGeneratedFile(req, res, generatedDir, pathname.slice('/local-assets/'.length));
          return;
        }

        // 2. Google GNM local parametric generator proxy (Apache 2.0, CPU NumPy)
        if (pathname.startsWith('/api/providers/gnm')) {
          const auth = await getAuthService();
          const isMutation = req.method === 'POST';
          if (
            !auth.requireAuth(req, res, {
              minRole: isMutation ? 'creator' : 'viewer',
              scope: isMutation ? 'studio:write' : 'studio:read'
            })
          ) {
            return;
          }
          const subPath = pathname.replace('/api/providers/gnm', '');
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
              return sendJson(res, 200, { available, bodyCached, headCached, meta });
            }

            if ((req.method === 'GET' || req.method === 'HEAD') && subPath.startsWith('/asset/')) {
              serveGeneratedFile(req, res, generatedDir, subPath.slice('/asset/'.length));
              return;
            }

            if (req.method === 'POST' && subPath === '/generate') {
              if (!fs.existsSync(gnmPython) || !fs.existsSync(gnmScript)) {
                return sendJson(res, 503, { error: 'Local Google GNM Python environment is not installed.' });
              }
              const body = await readJsonBody(req);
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
              return sendJson(res, 200, {
                ...parsed,
                variant,
                seed,
                heightScale,
                expression,
                elapsedMs,
                glbUrl: `/local-assets/${outName}`
              });
            }

            return sendJson(res, 404, { error: 'Unknown GNM route' });
          } catch (err) {
            return sendJson(res, 500, { error: (err as Error).message });
          }
        }

        // 3. Server-side CORS proxy for LLM AI Providers (Anthropic, OpenAI, GitHub Copilot, OpenRouter)
        if (pathname === '/api/ai/chat' && req.method === 'POST') {
          const auth = await getAuthService();
          if (!auth.requireAuth(req, res, { minRole: 'reviewer', scope: 'studio:write' })) return;
          try {
            const body = await readJsonBody(req);
            const targetUrl = String(body.url || '');
            if (!targetUrl.startsWith('https://')) {
              return sendJson(res, 400, { error: 'Only https:// LLM endpoints are permitted.' });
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
            res.statusCode = upstream.status;
            res.setHeader('Content-Type', upstream.headers.get('content-type') || 'application/json');
            res.end(text);
            return;
          } catch (err) {
            return sendJson(res, 502, { error: `AI proxy error: ${(err as Error).message}` });
          }
        }

        // 4. Tripo3D v3 Proxy
        if (!pathname.startsWith('/api/providers/tripo3d')) {
          return next();
        }
        {
          const auth = await getAuthService();
          const isMutation = req.method === 'POST';
          if (
            !auth.requireAuth(req, res, {
              minRole: isMutation ? 'creator' : 'viewer',
              scope: isMutation ? 'studio:write' : 'studio:read'
            })
          ) {
            return;
          }
        }

        const apiKey = process.env.TRIPO3D_API_KEY || process.env.TRIPO_API_KEY || '';
        const baseUrl = (process.env.TRIPO3D_BASE_URL || 'https://openapi.tripo3d.ai/v3').replace(/\/$/, '');
        const subPath = pathname.replace('/api/providers/tripo3d', '');

        try {
          if (req.method === 'GET' && subPath === '/status') {
            if (!apiKey) {
              return sendJson(res, 200, { configured: false, baseUrl, balance: null });
            }
            let balance: unknown = null;
            try {
              const accRes = await fetch(`${baseUrl}/account/balance`, {
                headers: { Authorization: `Bearer ${apiKey}` }
              });
              if (accRes.ok) {
                balance = await accRes.json();
              }
            } catch {
              // ignore transient account balance lookup error
            }
            return sendJson(res, 200, { configured: true, baseUrl, balance });
          }

          if ((req.method === 'GET' || req.method === 'HEAD') && subPath.startsWith('/asset/')) {
            serveGeneratedFile(req, res, generatedDir, subPath.slice('/asset/'.length));
            return;
          }

          if (!apiKey) {
            return sendJson(res, 401, {
              error: 'TRIPO3D_API_KEY is not configured on the server yet.'
            });
          }

          if (req.method === 'POST' && subPath === '/generate') {
            const body = await readJsonBody(req);
            if (body.approved !== true) {
              return sendJson(res, 403, {
                error: 'APPROVAL_REQUIRED: Paid Tripo3D generation requires explicit user approval.'
              });
            }
            const prompt = String(body.prompt || '').trim();
            if (!prompt) {
              return sendJson(res, 400, { error: 'Prompt is required.' });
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
            return sendJson(res, upstream.status, json);
          }

          if (req.method === 'POST' && subPath === '/rig-check') {
            const body = await readJsonBody(req);
            const upstream = await fetch(`${baseUrl}/animations/rig-check`, {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${apiKey}`
              },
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
            return sendJson(res, upstream.status, await upstream.json());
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

            return sendJson(res, upstream.status, {
              ...json,
              localGlbUrl
            });
          }

          return sendJson(res, 404, { error: 'Unknown Tripo3D proxy route' });
        } catch (err) {
          return sendJson(res, 500, { error: (err as Error).message });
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
