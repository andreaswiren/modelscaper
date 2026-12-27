#!/usr/bin/env node
/**
 * End-to-end verification suite for:
 *  1. CC0 Mesh2Motion human animation pack & manifest integrity
 *  2. Mathematically exact world-space rest-pose quaternion retargeting
 *     onto both Tripo3D rigged GLBs (tripo-base-male-rigged.glb & tripo-base-female-rigged.glb)
 *  3. Anatomical sanity checks at mid-clip keyframes (Head > Hips > Feet, arms hang down naturally
 *     rather than twisted upward/inverted, legs swing cleanly along +Z/-Z, slide drops hips low)
 *  4. 36m Stride Obstacle Course auto-run trajectory & manual collision/height continuity
 */

// Node shims for Three.js GLTFLoader parsing textured Tripo3D GLBs headless
globalThis.self = globalThis;
if (typeof globalThis.createImageBitmap !== 'function') {
  globalThis.createImageBitmap = async () => ({ width: 1, height: 1, close() {} });
}

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const ANIM_DIR = path.join(ROOT, 'apps/artifact/public/animations/mesh2motion');
const MODEL_DIR = path.join(ROOT, 'apps/artifact/public/models');

// Bundle the actual TS sources cleanly via workspace esbuild so plain `node scripts/test-mesh2motion-retarget.mjs` works
const pnpmDir = path.join(ROOT, 'node_modules/.pnpm');
const esbuildDir = fs.readdirSync(pnpmDir).find((d) => d.startsWith('esbuild@'));
if (!esbuildDir) throw new Error('esbuild not found in node_modules/.pnpm');
const esbuild = createRequire(import.meta.url)(path.join(pnpmDir, esbuildDir, 'node_modules/esbuild'));
const tmpBundle = path.join(os.tmpdir(), `m2m_test_core_${process.pid}.mjs`);
await esbuild.build({
  stdin: {
    contents: `
      import * as THREE from 'three';
      export { THREE };
      export { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
      export { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
      export { captureTargetRigRestSnapshot, retargetMesh2MotionClipFromSnapshot, parseMesh2MotionGlbBuffer } from './packages/core/src/mesh2motionRetarget.ts';
      export { buildStrideObstacleCourse, sampleCourseGroundAndObstacles, STRIDE_COURSE_METRICS } from './packages/core/src/obstacleCourse.ts';
    `,
    resolveDir: ROOT,
    loader: 'ts'
  },
  bundle: true,
  format: 'esm',
  platform: 'node',
  nodePaths: [path.join(ROOT, 'packages/core/node_modules')],
  outfile: tmpBundle
});
const coreMod = await import(pathToFileURL(tmpBundle).href);
const {
  THREE,
  GLTFLoader,
  MeshoptDecoder,
  captureTargetRigRestSnapshot,
  retargetMesh2MotionClipFromSnapshot,
  parseMesh2MotionGlbBuffer,
  buildStrideObstacleCourse,
  sampleCourseGroundAndObstacles,
  STRIDE_COURSE_METRICS
} = coreMod;
try { fs.unlinkSync(tmpBundle); } catch {}

await MeshoptDecoder.ready;

async function loadTargetTripoRig(glbPath) {
  const buf = fs.readFileSync(glbPath);
  const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const gltf = await new Promise((resolve, reject) => loader.parse(ab, '', resolve, reject));

  const root = new THREE.Group();
  const modelRoot = gltf.scene;
  const foundBones = [];
  modelRoot.traverse((n) => {
    if (n.isBone || /mixamorig|bone|spine|head|hand|foot|arm|leg/i.test(n.name)) {
      foundBones.push(n);
    }
  });

  // Perform the exact same +Z facing alignment & 1.75m normalization as externalGlb.ts
  const armL = foundBones.find((b) => /mixamorig:?leftarm$/i.test(b.name));
  const armR = foundBones.find((b) => /mixamorig:?rightarm$/i.test(b.name));
  modelRoot.updateMatrixWorld(true);
  if (armL && armR) {
    const pL = new THREE.Vector3();
    const pR = new THREE.Vector3();
    armL.getWorldPosition(pL);
    armR.getWorldPosition(pR);
    const shoulderVec = pL.sub(pR);
    shoulderVec.y = 0;
    if (shoulderVec.lengthSq() > 1e-5) {
      const rawYaw = Math.atan2(shoulderVec.z, shoulderVec.x);
      const snapped = Math.round(rawYaw / (Math.PI / 2)) * (Math.PI / 2);
      const yawFix = Math.abs(rawYaw - snapped) < 0.45 ? snapped : rawYaw;
      if (Math.abs(yawFix) > 0.01) modelRoot.rotation.y += yawFix;
    }
  }

  modelRoot.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(modelRoot);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);
  const scaleFactor = 1.75 / size.y;
  modelRoot.scale.multiplyScalar(scaleFactor);
  modelRoot.position.set(-center.x * scaleFactor, -box.min.y * scaleFactor, -center.z * scaleFactor);
  root.add(modelRoot);
  root.updateMatrixWorld(true);

  const snapshot = captureTargetRigRestSnapshot(root, foundBones, path.basename(glbPath));
  return { root, modelRoot, foundBones, snapshot };
}

function getWorldPos(bone) {
  const v = new THREE.Vector3();
  bone.getWorldPosition(v);
  return v;
}

function findBone(bones, re) {
  return bones.find((b) => re.test(b.name));
}

async function run() {
  console.log('=== 1. Verifying CC0 Mesh2Motion Manifest & Bundle ===');
  const manifestPath = path.join(ANIM_DIR, 'manifest.json');
  const licensePath = path.join(ANIM_DIR, 'LICENSE-CC0.md');
  const skeletonPath = path.join(ANIM_DIR, 'skeleton.glb');
  assert.ok(fs.existsSync(manifestPath), 'manifest.json must exist');
  assert.ok(fs.existsSync(licensePath), 'LICENSE-CC0.md must exist');
  assert.ok(fs.existsSync(skeletonPath), 'skeleton.glb must exist');

  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const clipEntries = Object.entries(manifest.clips);
  assert.ok(clipEntries.length >= 40, `Expected >= 40 mapped clips in manifest, got ${clipEntries.length}`);
  const uniqueFiles = new Set();
  for (const [id, entry] of clipEntries) {
    const full = path.join(ANIM_DIR, entry.file);
    assert.ok(fs.existsSync(full), `Missing GLB for clip "${id}": ${entry.file}`);
    uniqueFiles.add(entry.file);
  }
  console.log(`  OK: ${clipEntries.length} ModelScaper clip IDs mapped to ${uniqueFiles.size} unique CC0 GLB files.`);

  console.log('\n=== 2. Testing World-Space Quaternion Retargeting on Tripo3D Male & Female Rigs ===');
  const testClips = [
    { id: 'idle', file: 'idle-subtle.glb', checkArmsDown: true, checkUpright: true },
    { id: 'walk', file: 'walk.glb', checkArmsDown: true, checkUpright: true, checkLegSwing: true },
    { id: 'run', file: 'run-female.glb', checkUpright: true, checkLegSwing: true },
    { id: 'sprint', file: 'sprint.glb', checkUpright: true, checkLegSwing: true },
    { id: 'jump_running', file: 'jump-running.glb', checkUpright: true },
    { id: 'slide', file: 'slide.glb', checkLowSlide: true },
    { id: 'roll', file: 'roll.glb' },
    { id: 'sword_slash_r', file: 'sword-attack.glb', checkUpright: true },
    { id: 'ledge_climb_up', file: 'ledge-climb-up.glb' },
    { id: 'celebrate', file: 'victory.glb', checkUpright: true }
  ];

  // Pre-parse source GLBs once
  const parsedSources = new Map();
  for (const tc of testClips) {
    const buf = fs.readFileSync(path.join(ANIM_DIR, tc.file));
    const parsed = await parseMesh2MotionGlbBuffer(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
    assert.ok(parsed && parsed.clip, `Failed to parse source clip ${tc.file}`);
    parsedSources.set(tc.id, parsed);
  }

  const rigFiles = ['tripo-base-male-rigged.glb', 'tripo-base-female-rigged.glb'];
  const summaryRows = [];

  for (const rigFile of rigFiles) {
    const rig = await loadTargetTripoRig(path.join(MODEL_DIR, rigFile));
    const hips = findBone(rig.foundBones, /mixamorig:?hips$/i);
    const head = findBone(rig.foundBones, /mixamorig:?head$/i);
    const armL = findBone(rig.foundBones, /mixamorig:?leftarm$/i);
    const armR = findBone(rig.foundBones, /mixamorig:?rightarm$/i);
    const handL = findBone(rig.foundBones, /mixamorig:?lefthand$/i);
    const handR = findBone(rig.foundBones, /mixamorig:?righthand$/i);
    const footL = findBone(rig.foundBones, /mixamorig:?leftfoot$/i);
    const footR = findBone(rig.foundBones, /mixamorig:?rightfoot$/i);
    assert.ok(hips && head && armL && armR && handL && handR && footL && footR, `Missing core Mixamo bones on ${rigFile}`);

    let idleHipsY = 0;

    for (const tc of testClips) {
      const src = parsedSources.get(tc.id);
      const res = retargetMesh2MotionClipFromSnapshot(src.scene, src.clip, rig.snapshot, {
        clipName: `rt_${tc.id}`,
        stripHorizontalRootMotion: true
      });

      assert.ok(res.mappedBoneCount >= 18, `Expected >= 18 mapped bones on ${rigFile}/${tc.id}, got ${res.mappedBoneCount}`);

      // Verify ZERO NaN values and unit-length quaternions across ALL keyframes
      let totalQuats = 0;
      for (const track of res.clip.tracks) {
        for (let i = 0; i < track.values.length; i++) {
          assert.ok(Number.isFinite(track.values[i]), `Non-finite value in ${rigFile}/${tc.id} track ${track.name}[${i}]`);
        }
        if (track instanceof THREE.QuaternionKeyframeTrack) {
          for (let i = 0; i < track.values.length; i += 4) {
            const len = Math.hypot(track.values[i], track.values[i + 1], track.values[i + 2], track.values[i + 3]);
            assert.ok(Math.abs(len - 1) < 1e-3, `Non-unit quaternion (len=${len}) in ${rigFile}/${tc.id} ${track.name}`);
            totalQuats++;
          }
        }
      }

      // Apply the retargeted clip with a real AnimationMixer and verify anatomical sanity at mid-clip keyframes
      const mixer = new THREE.AnimationMixer(rig.modelRoot);
      const action = mixer.clipAction(res.clip);
      action.play();

      const midT = res.clip.duration * 0.5;
      mixer.setTime(midT);
      rig.root.updateMatrixWorld(true);

      const pHead = getWorldPos(head);
      const pHips = getWorldPos(hips);
      const pArmL = getWorldPos(armL);
      const pArmR = getWorldPos(armR);
      const pHandL = getWorldPos(handL);
      const pHandR = getWorldPos(handR);
      const pFootL = getWorldPos(footL);
      const pFootR = getWorldPos(footR);

      if (tc.id === 'idle') idleHipsY = pHips.y;

      if (tc.checkUpright) {
        assert.ok(
          pHead.y > pHips.y && pHips.y > pFootL.y && pHips.y > pFootR.y,
          `Anatomical upright failure on ${rigFile}/${tc.id}: headY=${pHead.y.toFixed(3)} hipsY=${pHips.y.toFixed(3)} footLY=${pFootL.y.toFixed(3)} footRY=${pFootR.y.toFixed(3)}`
        );
      }

      if (tc.checkArmsDown) {
        assert.ok(
          pHandL.y < pArmL.y - 0.25 && pHandR.y < pArmR.y - 0.25,
          `Arms did not lower naturally on ${rigFile}/${tc.id}: armLY=${pArmL.y.toFixed(3)} handLY=${pHandL.y.toFixed(3)} armRY=${pArmR.y.toFixed(3)} handRY=${pHandR.y.toFixed(3)}`
        );
      }

      let legSwingZ = 0;
      let legSwingX = 0;
      if (tc.checkLegSwing) {
        let minDZ = Infinity, maxDZ = -Infinity;
        let minDX = Infinity, maxDX = -Infinity;
        const steps = 16;
        for (let s = 0; s <= steps; s++) {
          mixer.setTime((s / steps) * res.clip.duration);
          rig.root.updateMatrixWorld(true);
          const fl = getWorldPos(footL);
          const fr = getWorldPos(footR);
          const dz = fl.z - fr.z;
          const dx = fl.x - fr.x;
          minDZ = Math.min(minDZ, dz);
          maxDZ = Math.max(maxDZ, dz);
          minDX = Math.min(minDX, dx);
          maxDX = Math.max(maxDX, dx);
        }
        legSwingZ = maxDZ - minDZ;
        legSwingX = maxDX - minDX;
        assert.ok(
          legSwingZ > 0.35 && legSwingZ > legSwingX * 1.4,
          `Legs did not swing cleanly forward/back along Z on ${rigFile}/${tc.id}: swingZ=${legSwingZ.toFixed(3)}m swingX=${legSwingX.toFixed(3)}m`
        );
      }

      let minSlideHipsY = pHips.y;
      if (tc.checkLowSlide) {
        for (let s = 0; s <= 12; s++) {
          mixer.setTime((s / 12) * res.clip.duration);
          rig.root.updateMatrixWorld(true);
          minSlideHipsY = Math.min(minSlideHipsY, getWorldPos(hips).y);
        }
        assert.ok(
          minSlideHipsY < idleHipsY - 0.3,
          `Slide hips did not drop sufficiently on ${rigFile}: minSlideHipsY=${minSlideHipsY.toFixed(3)} vs idleHipsY=${idleHipsY.toFixed(3)}`
        );
      }

      mixer.stopAllAction();

      summaryRows.push({
        rig: rigFile.replace('tripo-base-', '').replace('-rigged.glb', ''),
        clip: tc.id,
        mapped: res.mappedBoneCount,
        quats: totalQuats,
        headY: pHead.y.toFixed(2),
        hipsY: (tc.checkLowSlide ? minSlideHipsY : pHips.y).toFixed(2),
        handAvgY: ((pHandL.y + pHandR.y) * 0.5).toFixed(2),
        shAvgY: ((pArmL.y + pArmR.y) * 0.5).toFixed(2),
        footAvgY: ((pFootL.y + pFootR.y) * 0.5).toFixed(2),
        legSwingZ: legSwingZ > 0 ? `${legSwingZ.toFixed(2)}m` : '-'
      });
    }
  }

  console.table(summaryRows);

  console.log('\n=== 3. Verifying 36m Stride Obstacle Course Auto-Run & Manual Collision Physics ===');
  const dummyStyle = {
    look: 'realistic',
    proportions: 'realistic',
    palette: ['#38bdf8', '#1e293b', '#f59e0b'],
    outlineThickness: 0,
    steppedFps: 0
  };
  const course = buildStrideObstacleCourse(dummyStyle);
  assert.equal(course.totalLengthM, 36.0);

  let clearedHurdle1 = false;
  let slidUnderBeam = false;
  let climbedVault = false;
  let climbedRamp = false;
  let stoodOnCatwalk = false;
  let performedRoll = false;
  let clearedHurdle2 = false;
  let celebratedFinish = false;
  let prevRampY = -1;

  for (let i = 0; i <= 300; i++) {
    const t = (i / 300) * course.cycleDurationSec;
    const s = course.sampleAutoRun(t);
    assert.ok(Number.isFinite(s.z) && Number.isFinite(s.y) && s.y >= 0, `Invalid autoRun sample at t=${t}`);

    if (Math.abs(s.z - STRIDE_COURSE_METRICS.hurdle1Z) < 0.25 && s.y > STRIDE_COURSE_METRICS.hurdle1Height + 0.2 && s.clipId === 'jump_running') {
      clearedHurdle1 = true;
    }
    if (s.z >= STRIDE_COURSE_METRICS.lowBeamZMin && s.z <= STRIDE_COURSE_METRICS.lowBeamZMax && s.clipId === 'slide') {
      slidUnderBeam = true;
    }
    if (s.z >= 15.5 && s.z <= 17.0 && Math.abs(s.y - STRIDE_COURSE_METRICS.vaultHeight) < 0.02) {
      climbedVault = true;
    }
    if (s.z >= STRIDE_COURSE_METRICS.rampZStart + 0.2 && s.z <= STRIDE_COURSE_METRICS.rampZEnd - 0.2) {
      assert.ok(s.y >= prevRampY - 1e-4, `Ramp height not monotonic at z=${s.z}: ${s.y} < ${prevRampY}`);
      prevRampY = s.y;
      climbedRamp = true;
    }
    if (s.z >= 24.0 && s.z <= 26.2 && Math.abs(s.y - STRIDE_COURSE_METRICS.catwalkHeight) < 0.02) {
      stoodOnCatwalk = true;
    }
    if (s.clipId === 'roll') performedRoll = true;
    if (Math.abs(s.z - STRIDE_COURSE_METRICS.hurdle2Z) < 0.25 && s.y > STRIDE_COURSE_METRICS.hurdle2Height + 0.2 && s.clipId === 'jump_running') {
      clearedHurdle2 = true;
    }
    if (s.clipId === 'celebrate' && s.z >= STRIDE_COURSE_METRICS.finishArchZ) {
      celebratedFinish = true;
    }
  }

  assert.ok(clearedHurdle1, 'Auto-Run must jump cleanly OVER Hurdle #1');
  assert.ok(slidUnderBeam, 'Auto-Run must slide cleanly UNDER Low Beam');
  assert.ok(climbedVault, 'Auto-Run must climb & stand ON Vault Box');
  assert.ok(climbedRamp, 'Auto-Run must run smoothly UP Angled Ramp');
  assert.ok(stoodOnCatwalk, 'Auto-Run must run ON Elevated Catwalk');
  assert.ok(performedRoll, 'Auto-Run must perform landing Roll');
  assert.ok(clearedHurdle2, 'Auto-Run must jump cleanly OVER Hurdle #2');
  assert.ok(celebratedFinish, 'Auto-Run must celebrate at Finish Arch');

  // Manual collision checks
  const hurdleBlocked = sampleCourseGroundAndObstacles(0, 6.2, 0, 0, false, 0, 5.8);
  assert.equal(hurdleBlocked.blocked, true, 'Manual: ground runner should be blocked by Hurdle #1');
  const hurdleCleared = sampleCourseGroundAndObstacles(0, 6.2, 0.9, 1.0, false, 0, 5.8);
  assert.equal(hurdleCleared.blocked, false, 'Manual: jumping runner should clear Hurdle #1');

  const beamBlockedUpright = sampleCourseGroundAndObstacles(0, 10.6, 0, 0, false, 0, 9.8);
  assert.equal(beamBlockedUpright.blocked, true, 'Manual: upright runner must be blocked by Low Beam');
  const beamClearedSlide = sampleCourseGroundAndObstacles(0, 10.6, 0, 0, true, 0, 9.8);
  assert.equal(beamClearedSlide.blocked, false, 'Manual: sliding runner must pass cleanly under Low Beam');
  assert.equal(beamClearedSlide.underBeam, true, 'Manual: sliding runner should report underBeam=true');

  const vaultBlockedSide = sampleCourseGroundAndObstacles(0, 15.2, 0, 0, false, 0, 14.5);
  assert.equal(vaultBlockedSide.blocked, true, 'Manual: walking into front of Vault Box without jumping should block');
  const vaultStandTop = sampleCourseGroundAndObstacles(0, 16.0, 1.06, -0.2, false, 0, 15.8);
  assert.equal(vaultStandTop.blocked, false, 'Manual: landing on top of Vault Box should succeed');
  assert.equal(vaultStandTop.grounded, true, 'Manual: runner should be grounded on Vault Box');
  assert.ok(Math.abs(vaultStandTop.y - STRIDE_COURSE_METRICS.vaultHeight) < 1e-3, 'Manual: runner Y should match Vault Box height');

  const rampMid = sampleCourseGroundAndObstacles(0, 21.6, 0.68, 0, false, 0, 21.4);
  assert.equal(rampMid.blocked, false, 'Manual: running up ramp should not block');
  assert.equal(rampMid.grounded, true, 'Manual: runner should stay grounded on ramp slope');
  assert.ok(Math.abs(rampMid.y - STRIDE_COURSE_METRICS.catwalkHeight * 0.5) < 0.02, `Manual: ramp midpoint height expected ~0.675, got ${rampMid.y}`);

  const catwalkTop = sampleCourseGroundAndObstacles(0, 25.0, 1.36, 0, false, 0, 24.8);
  assert.equal(catwalkTop.grounded, true);
  assert.ok(Math.abs(catwalkTop.y - STRIDE_COURSE_METRICS.catwalkHeight) < 1e-3);

  const finishSample = sampleCourseGroundAndObstacles(0, 35.0, 0, 0, false, 0, 34.4);
  assert.equal(finishSample.finished, true, 'Manual: crossing z >= 34.5 should mark finished=true');

  console.log('  OK: All 8 Auto-Run parkour stages & all Manual collision/grounding assertions PASSED!');
  console.log('\nALL MESH2MOTION RETARGETING & STRIDE OBSTACLE COURSE TESTS PASSED!');
}

run().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
