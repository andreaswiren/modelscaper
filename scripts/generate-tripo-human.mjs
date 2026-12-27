#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

const API_KEY = process.env.TRIPO3D_API_KEY;
const BASE = (process.env.TRIPO3D_BASE_URL || 'https://openapi.tripo3d.ai/v3').replace(/\/$/, '');
const OUT_DIR = path.resolve(process.cwd(), 'apps/artifact/public/generated');

if (!API_KEY) {
  console.error('Missing TRIPO3D_API_KEY in environment');
  process.exit(1);
}

fs.mkdirSync(OUT_DIR, { recursive: true });

async function api(method, route, body) {
  const res = await fetch(`${BASE}${route}`, {
    method,
    headers: {
      Authorization: `Bearer ${API_KEY}`,
      ...(body ? { 'Content-Type': 'application/json' } : {})
    },
    body: body ? JSON.stringify(body) : undefined
  });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = { raw: text };
  }
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} on ${method} ${route}: ${JSON.stringify(json)}`);
  }
  return json;
}

async function pollTask(taskId, label) {
  for (let i = 0; i < 120; i++) {
    const res = await api('GET', `/tasks/${encodeURIComponent(taskId)}`);
    const d = res.data || {};
    console.log(`[${label}] status=${d.status} progress=${d.progress ?? 0}%`);
    if (d.status === 'success') return d;
    if (d.status === 'failed' || d.status === 'cancelled') {
      throw new Error(`${label} failed: ${JSON.stringify(d)}`);
    }
    await new Promise((r) => setTimeout(r, 3000));
  }
  throw new Error(`${label} timed out`);
}

async function downloadFile(url, dest) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Download failed (${res.status}) for ${url}`);
  const buf = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(dest, buf);
  console.log(`Saved ${dest} (${(buf.length / 1024).toFixed(1)} KB)`);
  return buf.length;
}

async function main() {
  const beforeBal = await api('GET', '/account/balance');
  console.log('Balance before:', JSON.stringify(beforeBal.data));

  const prompt =
    'Realistic athletic human adventurer standing upright in clean neutral A-pose facing forward, arms slightly angled away from torso, wearing simple fitted base tunic and trousers so modular armor, backpack, gloves, shoes and weapons can be equipped, game-ready PBR textures, clean topology, no weapons or accessories in hands';

  const gen = await api('POST', '/generation/text-to-model', {
    prompt,
    model: 'v3.1-20260211',
    texture: true,
    pbr: true,
    face_limit: 25000
  });
  const genTaskId = gen.data?.task_id;
  console.log('Submitted text-to-model task:', genTaskId);
  const genDone = await pollTask(genTaskId, 'text-to-model');

  const meshUrl = genDone.output?.model_url || genDone.output?.pbr_model || genDone.output?.model;
  let meshBytes = 0;
  if (meshUrl) {
    meshBytes = await downloadFile(meshUrl, path.join(OUT_DIR, 'tripo-human-mesh.glb'));
  }

  let rigTaskId = null;
  let rigDone = null;
  let riggedBytes = 0;
  let riggable = true;

  try {
    const rc = await api('POST', '/animations/rig-check', { input: genTaskId });
    const rcId = rc.data?.task_id;
    if (rcId) {
      const rcDone = await pollTask(rcId, 'rig-check');
      riggable = rcDone.output?.riggable !== false;
      console.log('Rig-check result:', JSON.stringify(rcDone.output));
    }
  } catch (err) {
    console.warn('Rig-check warning:', err.message);
  }

  if (riggable) {
    try {
      const rig = await api('POST', '/animations/rig', {
        input: genTaskId,
        rig_type: 'biped',
        model: 'v3.0-20260909',
        spec: 'mixamo'
      });
      rigTaskId = rig.data?.task_id;
      console.log('Submitted auto-rig task:', rigTaskId);
      rigDone = await pollTask(rigTaskId, 'auto-rig');
      const rigUrl = rigDone.output?.model_url || rigDone.output?.model || rigDone.output?.pbr_model;
      if (rigUrl) {
        riggedBytes = await downloadFile(rigUrl, path.join(OUT_DIR, 'tripo-human-rigged.glb'));
      }
    } catch (err) {
      console.warn('Auto-rig warning:', err.message);
    }
  }

  const afterBal = await api('GET', '/account/balance');
  console.log('Balance after:', JSON.stringify(afterBal.data));

  const meta = {
    generatedAt: new Date().toISOString(),
    provider: 'tripo3d',
    model: 'v3.1-20260211',
    prompt,
    genTaskId,
    rigTaskId,
    meshGlbUrl: meshBytes > 0 ? '/generated/tripo-human-mesh.glb' : null,
    riggedGlbUrl: riggedBytes > 0 ? '/generated/tripo-human-rigged.glb' : null,
    meshBytes,
    riggedBytes,
    creditsConsumedGen: genDone.credits_consumed ?? null,
    creditsConsumedRig: rigDone?.credits_consumed ?? null,
    balanceBefore: beforeBal.data?.balance ?? null,
    balanceAfter: afterBal.data?.balance ?? null
  };
  fs.writeFileSync(path.join(OUT_DIR, 'tripo-human-meta.json'), JSON.stringify(meta, null, 2));
  console.log('DONE:', JSON.stringify(meta));
}

main().catch((err) => {
  console.error('FATAL:', err.message);
  process.exit(1);
});
