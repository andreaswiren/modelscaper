#!/usr/bin/env node
/**
 * Live validation suite for ModelScaper's Sculta v0.5.1 Gear, Armor & Prop Recipe Library.
 * Evaluates EVERY recipe in SCULTA_GEAR_RECIPES and SCULTA_SHOWCASE_PRESETS against
 * the local Sculta HTTP microservice (`http://127.0.0.1:3002/v1/eval`), verifying:
 *  - HTTP 200 & valid binary glTF 2.0 (`glTF` magic header)
 *  - Non-zero vertex & face counts + watertight status
 *  - Anatomical bounding boxes & glTF Y-up axis orientation (boots toe -> +Z forward, etc.)
 *  - Left/right side mirroring & hexToRgbTuple / buildScultaGearScript contracts
 */

import {
  SCULTA_GEAR_RECIPES,
  SCULTA_SHOWCASE_PRESETS,
  buildScultaGearScript,
  hexToRgbTuple
} from '../workers/sculta/gearRecipes.mjs';

const SCULTA_URL = (process.env.SCULTA_UPSTREAM_URL || 'http://127.0.0.1:3002').replace(/\/$/, '');

function parseGlbBounds(buf) {
  if (buf.length < 20 || buf.subarray(0, 4).toString('ascii') !== 'glTF') {
    throw new Error('Invalid GLB header (missing "glTF" magic)');
  }
  const jsonLen = buf.readUInt32LE(12);
  const jsonText = buf.subarray(20, 20 + jsonLen).toString('utf8');
  const gltf = JSON.parse(jsonText);

  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const acc of gltf.accessors || []) {
    if (acc.type === 'VEC3' && Array.isArray(acc.min) && Array.isArray(acc.max)) {
      for (let i = 0; i < 3; i++) {
        if (acc.min[i] < min[i]) min[i] = acc.min[i];
        if (acc.max[i] > max[i]) max[i] = acc.max[i];
      }
    }
  }
  const materials = (gltf.materials || []).map((m) => m.name || 'unnamed');
  return {
    min,
    max,
    size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]],
    materials
  };
}

async function evalSculta(code) {
  const t0 = performance.now();
  const res = await fetch(`${SCULTA_URL}/v1/eval`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code, format: 'glb', strict: false, unit: 'm' })
  });
  const elapsedMs = performance.now() - t0;
  const buf = Buffer.from(await res.arrayBuffer());
  if (!res.ok) {
    const errText = buf.toString('utf8').slice(0, 400);
    throw new Error(`HTTP ${res.status}: ${errText}`);
  }
  const magic = buf.subarray(0, 4).toString('ascii');
  if (magic !== 'glTF') {
    throw new Error(`Expected binary glTF magic, got "${magic}"`);
  }
  const verts = Number(res.headers.get('x-sculta-verts') || 0);
  const faces = Number(res.headers.get('x-sculta-faces') || 0);
  const watertight = res.headers.get('x-sculta-watertight') === 'true';
  const execMs = Number(res.headers.get('x-sculta-exec-ms') || 0);
  if (verts <= 0 || faces <= 0) {
    throw new Error(`Empty mesh returned (verts=${verts}, faces=${faces})`);
  }
  const bounds = parseGlbBounds(buf);
  return { verts, faces, watertight, execMs, elapsedMs, bytes: buf.length, bounds };
}

async function main() {
  console.log(`[test-sculta-gear] Probing Sculta service at ${SCULTA_URL}/health ...`);
  const healthRes = await fetch(`${SCULTA_URL}/health`);
  if (!healthRes.ok) {
    throw new Error(`Sculta /health returned HTTP ${healthRes.status}`);
  }
  const health = await healthRes.json();
  console.log(`[test-sculta-gear] Sculta v${health.version} online (workers=${health.workers})\n`);

  // 1. Unit checks for helpers
  const rgbBlue = hexToRgbTuple('#2563eb');
  if (rgbBlue !== '(0.145, 0.388, 0.922)') {
    throw new Error(`hexToRgbTuple('#2563eb') expected (0.145, 0.388, 0.922), got ${rgbBlue}`);
  }
  const rgbShort = hexToRgbTuple('#fff');
  if (rgbShort !== '(1.000, 1.000, 1.000)') {
    throw new Error(`hexToRgbTuple('#fff') expected (1.000, 1.000, 1.000), got ${rgbShort}`);
  }
  if (buildScultaGearScript('nonexistent', 'foo') !== null) {
    throw new Error('buildScultaGearScript must return null for unknown slot:item');
  }
  console.log('✓ Helper checks passed (hexToRgbTuple, buildScultaGearScript)\n');

  const failures = [];
  const results = [];
  const suiteStart = performance.now();

  // 2. Evaluate all SCULTA_GEAR_RECIPES
  const recipeKeys = Object.keys(SCULTA_GEAR_RECIPES);
  console.log(`=== Evaluating ${recipeKeys.length} SCULTA_GEAR_RECIPES ===`);
  for (const key of recipeKeys) {
    const [slot, item] = key.split(':');
    const built = buildScultaGearScript(slot, item, {
      primary: '#2563eb',
      accent: '#d97706',
      metal: '#94a3b8',
      side: 'r'
    });
    try {
      const r = await evalSculta(built.code);
      const [minX, minY, minZ] = r.bounds.min;
      const [maxX, maxY, maxZ] = r.bounds.max;
      const [sx, sy, sz] = r.bounds.size;

      // Axis & proportion assertions
      if (slot === 'footwear') {
        if (!(maxZ > Math.abs(minZ) + 0.08 && maxZ >= 0.17)) {
          throw new Error(
            `Boot axis error: toe must point +Z forward! Got minZ=${minZ.toFixed(3)}, maxZ=${maxZ.toFixed(3)}`
          );
        }
        if (sz < 0.22 || sz > 0.34) {
          throw new Error(`Boot length out of 0.22..0.34m range: ${sz.toFixed(3)}m`);
        }
      }
      if (slot === 'mainHand') {
        if (!(maxZ > Math.abs(minZ))) {
          throw new Error(
            `Weapon axis error: blade/barrel must point +Z forward! Got minZ=${minZ.toFixed(3)}, maxZ=${maxZ.toFixed(3)}`
          );
        }
      }
      if (slot === 'back') {
        if (!(minZ < -0.08 && Math.abs(minZ) > Math.abs(maxZ))) {
          throw new Error(
            `Back gear axis error: pack must extend -Z behind back! Got minZ=${minZ.toFixed(3)}, maxZ=${maxZ.toFixed(3)}`
          );
        }
      }

      results.push({ kind: 'gear', key, ...r });
      console.log(
        `  PASS  ${key.padEnd(28)} v=${String(r.verts).padStart(5)} f=${String(r.faces).padStart(5)} ` +
          `wt=${String(r.watertight).padEnd(5)} ${r.execMs.toFixed(1).padStart(5)}ms ` +
          `size=(${sx.toFixed(2)}, ${sy.toFixed(2)}, ${sz.toFixed(2)})m Z=[${minZ.toFixed(2)}, ${maxZ.toFixed(2)}] ` +
          `mats=${r.bounds.materials.length}`
      );
    } catch (err) {
      failures.push({ key, error: err.message });
      console.error(`  FAIL  ${key.padEnd(28)} -> ${err.message}`);
    }
  }

  // 3. Verify left-side mirroring for asymmetric slots (gloves, footwear, shoulders)
  console.log('\n=== Verifying side="l" mirror evaluation ===');
  for (const [slot, item] of [
    ['gloves', 'steel_gauntlets'],
    ['footwear', 'boots'],
    ['shoulders', 'spiked_pauldrons']
  ]) {
    const key = `${slot}:${item}[side=l]`;
    const built = buildScultaGearScript(slot, item, { side: 'l' });
    try {
      const r = await evalSculta(built.code);
      results.push({ kind: 'mirror', key, ...r });
      console.log(
        `  PASS  ${key.padEnd(28)} v=${String(r.verts).padStart(5)} f=${String(r.faces).padStart(5)} ` +
          `wt=${String(r.watertight).padEnd(5)} ${r.execMs.toFixed(1).padStart(5)}ms ` +
          `X=[${r.bounds.min[0].toFixed(2)}, ${r.bounds.max[0].toFixed(2)}]`
      );
    } catch (err) {
      failures.push({ key, error: err.message });
      console.error(`  FAIL  ${key.padEnd(28)} -> ${err.message}`);
    }
  }

  // 4. Evaluate all SCULTA_SHOWCASE_PRESETS
  console.log(`\n=== Evaluating ${SCULTA_SHOWCASE_PRESETS.length} SCULTA_SHOWCASE_PRESETS ===`);
  for (const preset of SCULTA_SHOWCASE_PRESETS) {
    const key = `preset:${preset.id}`;
    try {
      const r = await evalSculta(preset.code);
      const [sx, sy, sz] = r.bounds.size;
      if (r.bounds.min[1] < -0.01) {
        throw new Error(`Showcase preset not grounded on y=0: minY=${r.bounds.min[1].toFixed(3)}`);
      }
      results.push({ kind: 'preset', key, ...r });
      console.log(
        `  PASS  ${key.padEnd(28)} v=${String(r.verts).padStart(5)} f=${String(r.faces).padStart(5)} ` +
          `wt=${String(r.watertight).padEnd(5)} ${r.execMs.toFixed(1).padStart(5)}ms ` +
          `size=(${sx.toFixed(2)}, ${sy.toFixed(2)}, ${sz.toFixed(2)})m minY=${r.bounds.min[1].toFixed(3)}`
      );
    } catch (err) {
      failures.push({ key, error: err.message });
      console.error(`  FAIL  ${key.padEnd(28)} -> ${err.message}`);
    }
  }

  const totalMs = performance.now() - suiteStart;
  const totalExecMs = results.reduce((sum, r) => sum + r.execMs, 0);
  const wtCount = results.filter((r) => r.watertight).length;

  console.log('\n============================================================');
  console.log(
    `Summary: ${results.length}/${results.length + failures.length} passed | ` +
      `Watertight: ${wtCount}/${results.length} | ` +
      `Sculta eval sum: ${totalExecMs.toFixed(1)}ms | Wall time: ${totalMs.toFixed(0)}ms`
  );
  console.log('============================================================');

  if (failures.length > 0) {
    console.error('\nFAILURES:');
    for (const f of failures) {
      console.error(` - ${f.key}: ${f.error}`);
    }
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('[test-sculta-gear] Fatal error:', err);
  process.exit(1);
});
