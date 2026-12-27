import fs from 'node:fs';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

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

function tripoProxyPlugin(): Plugin {
  const generatedDir = path.resolve(__dirname, 'public/generated');

  return {
    name: 'modelscaper-tripo3d-proxy',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (!req.url?.startsWith('/api/providers/tripo3d')) {
          return next();
        }

        const apiKey = process.env.TRIPO3D_API_KEY || process.env.TRIPO_API_KEY || '';
        const baseUrl = (process.env.TRIPO3D_BASE_URL || 'https://openapi.tripo3d.ai/v3').replace(/\/$/, '');
        const urlObj = new URL(req.url, 'http://localhost:5173');
        const subPath = urlObj.pathname.replace('/api/providers/tripo3d', '');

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

          if (req.method === 'GET' && subPath.startsWith('/asset/')) {
            const safeName = path.basename(subPath.slice('/asset/'.length)).replace(/[^a-zA-Z0-9._-]/g, '');
            const filePath = path.join(generatedDir, safeName);
            if (!safeName || !fs.existsSync(filePath)) {
              return sendJson(res, 404, { error: 'Generated asset not found' });
            }
            const buf = fs.readFileSync(filePath);
            res.statusCode = 200;
            res.setHeader('Content-Type', safeName.endsWith('.json') ? 'application/json' : 'application/octet-stream');
            res.setHeader('Content-Length', String(buf.length));
            res.setHeader('Cache-Control', 'no-store');
            res.end(buf);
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
                localGlbUrl = `/api/providers/tripo3d/asset/${taskId}.glb`;
              }
            }

            return sendJson(res, upstream.status, {
              ...json,
              localGlbUrl
            });
          }

          if (req.method === 'GET' && subPath.startsWith('/asset/')) {
            const safeName = path.basename(subPath.slice('/asset/'.length)).replace(/[^a-zA-Z0-9._-]/g, '');
            const filePath = path.join(generatedDir, safeName);
            if (!safeName || !fs.existsSync(filePath)) {
              return sendJson(res, 404, { error: 'Generated asset not found' });
            }
            const buf = fs.readFileSync(filePath);
            res.statusCode = 200;
            res.setHeader('Content-Type', safeName.endsWith('.json') ? 'application/json' : 'application/octet-stream');
            res.setHeader('Content-Length', String(buf.length));
            res.setHeader('Cache-Control', 'no-store');
            res.end(buf);
            return;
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
  plugins: [react(), tripoProxyPlugin()],
  server: {
    port: 5173,
    host: '0.0.0.0',
    strictPort: true
  },
  optimizeDeps: {
    include: ['three']
  }
});
