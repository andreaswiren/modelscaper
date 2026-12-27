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
  for (let i = 0; i < 140; i++) {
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
  console.log(`Saved ${path.basename(dest)} (${(buf.length / 1024).toFixed(1)} KB)`);
  return buf.length;
}

async function generateBaseHuman({ id, label, prompt }) {
  console.log(`\n=== Starting ${label} ===`);
  const gen = await api('POST', '/generation/text-to-model', {
    prompt,
    model: 'v3.1-20260211',
    texture: true,
    pbr: true,
    face_limit: 28000
  });
  const genTaskId = gen.data?.task_id;
  if (!genTaskId) throw new Error(`No task_id returned for ${id}`);
  console.log(`[${id}] text-to-model task: ${genTaskId}`);

  const genDone = await pollTask(genTaskId, `${id}:mesh`);
  const meshUrl = genDone.output?.model_url || genDone.output?.pbr_model || genDone.output?.model;
  const meshFile = `tripo-base-${id}-mesh.glb`;
  let meshBytes = 0;
  if (meshUrl) {
    meshBytes = await downloadFile(meshUrl, path.join(OUT_DIR, meshFile));
  }

  let rigTaskId = null;
  let rigDone = null;
  let riggedBytes = 0;
  let riggable = true;
  const riggedFile = `tripo-base-${id}-rigged.glb`;

  try {
    const rc = await api('POST', '/animations/rig-check', { input: genTaskId });
    const rcId = rc.data?.task_id;
    if (rcId) {
      const rcDone = await pollTask(rcId, `${id}:rig-check`);
      riggable = rcDone.output?.riggable !== false;
      console.log(`[${id}] rig-check:`, JSON.stringify(rcDone.output));
    }
  } catch (err) {
    console.warn(`[${id}] rig-check warning:`, err.message);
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
      console.log(`[${id}] auto-rig task: ${rigTaskId}`);
      rigDone = await pollTask(rigTaskId, `${id}:rig`);
      const rigUrl = rigDone.output?.model_url || rigDone.output?.model || rigDone.output?.pbr_model;
      if (rigUrl) {
        riggedBytes = await downloadFile(rigUrl, path.join(OUT_DIR, riggedFile));
      }
    } catch (err) {
      console.warn(`[${id}] auto-rig warning:`, err.message);
    }
  }

  return {
    id,
    label,
    prompt,
    model: 'v3.1-20260211',
    genTaskId,
    rigTaskId,
    riggable,
    meshGlbUrl: meshBytes > 0 ? `/local-assets/${meshFile}` : null,
    riggedGlbUrl: riggedBytes > 0 ? `/local-assets/${riggedFile}` : null,
    meshBytes,
    riggedBytes,
    creditsConsumedGen: genDone.credits_consumed ?? null,
    creditsConsumedRig: rigDone?.credits_consumed ?? null
  };
}

async function main() {
  const beforeBal = await api('GET', '/account/balance');
  console.log('Tripo3D balance before:', JSON.stringify(beforeBal.data));

  const specs = [
    {
      id: 'male',
      label: 'Tripo3D Male Base (No Hair, Briefs)',
      prompt:
        'Realistic anatomical 3D game character base mesh of an athletic adult male standing upright in a symmetrical neutral A-pose facing forward, completely bald head with no hair and clean-shaven face, wearing only simple fitted dark gray athletic briefs underwear, barefoot, arms straight angled 40 degrees away from torso with open palms, feet slightly apart, clean neutral skin PBR textures, game-ready character creator mannequin topology, no weapons, no props, no shoes, no pedestal'
    },
    {
      id: 'female',
      label: 'Tripo3D Female Base (No Hair, Bra & Briefs)',
      prompt:
        'Realistic anatomical 3D game character base mesh of an athletic adult female standing upright in a symmetrical neutral A-pose facing forward, completely bald head with no hair, wearing only simple fitted dark gray athletic sports bra and matching briefs underwear, barefoot, arms straight angled 40 degrees away from torso with open palms, feet slightly apart, clean neutral skin PBR textures, game-ready character creator mannequin topology, no weapons, no props, no shoes, no pedestal'
    }
  ];

  const [male, female] = await Promise.all(specs.map(generateBaseHuman));

  const afterBal = await api('GET', '/account/balance');
  console.log('Tripo3D balance after:', JSON.stringify(afterBal.data));

  const meta = {
    generatedAt: new Date().toISOString(),
    provider: 'tripo3d',
    balanceBefore: beforeBal.data?.balance ?? null,
    balanceAfter: afterBal.data?.balance ?? null,
    totalCreditsSpent:
      typeof beforeBal.data?.balance === 'number' && typeof afterBal.data?.balance === 'number'
        ? beforeBal.data.balance - afterBal.data.balance
        : null,
    male,
    female
  };

  fs.writeFileSync(path.join(OUT_DIR, 'tripo-base-humans-meta.json'), JSON.stringify(meta, null, 2));
  console.log('\nALL DONE:', JSON.stringify(meta, null, 2));
}

main().catch((err) => {
  console.error('FATAL:', err.message);
  process.exit(1);
});
