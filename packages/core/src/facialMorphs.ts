import * as THREE from 'three';

export interface FacialLandmarkMetrics {
  headCenterX: number;
  chinY: number;
  crownY: number;
  headHeight: number;
  headWidth: number;
  headDepth: number;
  faceFrontZ: number;
  headCenterZ: number;
  eyeY: number;
  eyeSepX: number;
  browY: number;
  noseY: number;
  mouthY: number;
  jawHingeY: number;
  jawHingeZ: number;
}

export interface SynthesizedFacialResult {
  morphMeshes: THREE.Mesh[];
  morphTargetNames: string[];
  metrics: FacialLandmarkMetrics | null;
  synthesized: boolean;
}

export const SYNTH_MORPH_NAMES = [
  'blink',
  'eyeWide',
  'squint',
  'browUp',
  'browDown',
  'browSad',
  'smile',
  'frown',
  'smirk',
  'sneer',
  'jawOpen',
  'mouthPucker',
  'eyeLookLeft',
  'eyeLookRight',
  'eyeLookUp',
  'eyeLookDown'
] as const;

export type SynthMorphName = (typeof SYNTH_MORPH_NAMES)[number];

/** Smooth cubic Hermite falloff: 1 at d=0, 0 at d>=1 */
function smoothFalloff(d: number): number {
  if (d >= 1) return 0;
  if (d <= 0) return 1;
  const t = 1 - d;
  return t * t * (3 - 2 * t);
}

/** Smooth ellipsoid radial weight in canonical head space */
function ellipWeight(
  px: number,
  py: number,
  pz: number,
  cx: number,
  cy: number,
  cz: number,
  rx: number,
  ry: number,
  rz: number
): number {
  const dx = (px - cx) / rx;
  const dy = (py - cy) / ry;
  const dz = (pz - cz) / rz;
  const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
  return smoothFalloff(d);
}

/**
 * Computes canonical head-space facial landmarks directly from the mesh's head vertices
 * (after root normalization: +Y up, +Z forward, +X anatomical left, metres).
 */
function detectFacialLandmarks(
  headVertsRoot: Float32Array,
  vertCount: number,
  minHeadY: number
): FacialLandmarkMetrics | null {
  if (vertCount < 40) return null;

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  for (let i = 0; i < vertCount; i++) {
    const x = headVertsRoot[i * 3];
    const y = headVertsRoot[i * 3 + 1];
    const z = headVertsRoot[i * 3 + 2];
    if (y < minHeadY) continue;
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }

  if (!Number.isFinite(minY) || maxY - minY < 0.05) return null;

  const headCenterX = (minX + maxX) * 0.5;
  const rawSpanY = maxY - minY;
  const crownY = maxY;

  // Profile the midline (+Z max) across vertical slices to pinpoint exact chin drop-off & nose tip
  const numSlices = 28;
  const sliceMaxZ = new Float32Array(numSlices).fill(-Infinity);
  const sliceMinX = new Float32Array(numSlices).fill(Infinity);
  const sliceMaxX = new Float32Array(numSlices).fill(-Infinity);
  const sliceCount = new Int32Array(numSlices);

  const midlineHalfBand = Math.max(0.015, (maxX - minX) * 0.14);

  for (let i = 0; i < vertCount; i++) {
    const x = headVertsRoot[i * 3];
    const y = headVertsRoot[i * 3 + 1];
    const z = headVertsRoot[i * 3 + 2];
    if (y < minY || y > maxY) continue;
    const idx = Math.min(numSlices - 1, Math.max(0, Math.floor(((y - minY) / rawSpanY) * numSlices)));
    sliceCount[idx]++;
    if (x < sliceMinX[idx]) sliceMinX[idx] = x;
    if (x > sliceMaxX[idx]) sliceMaxX[idx] = x;
    if (Math.abs(x - headCenterX) <= midlineHalfBand && z > sliceMaxZ[idx]) {
      sliceMaxZ[idx] = z;
    }
  }

  // Find nose tip: maximum +Z protrusion along the midline in the middle 20%..80% of the head region
  let noseSlice = Math.floor(numSlices * 0.45);
  let bestNoseZ = -Infinity;
  for (let s = Math.floor(numSlices * 0.2); s <= Math.floor(numSlices * 0.78); s++) {
    if (sliceMaxZ[s] > bestNoseZ) {
      bestNoseZ = sliceMaxZ[s];
      noseSlice = s;
    }
  }

  const noseY = minY + ((noseSlice + 0.5) / numSlices) * rawSpanY;
  const faceFrontZ = Number.isFinite(bestNoseZ) ? bestNoseZ : maxZ;

  // Find chin bottom: scan downward from noseSlice until midline +Z drops sharply into the neck
  let chinSlice = 0;
  const chinZThreshold = faceFrontZ - Math.max(0.028, (maxZ - minZ) * 0.26);
  for (let s = noseSlice - 1; s >= 0; s--) {
    if (sliceMaxZ[s] < chinZThreshold) {
      chinSlice = Math.min(noseSlice - 1, s + 1);
      break;
    }
  }
  const detectedChinY = minY + (chinSlice / numSlices) * rawSpanY;

  // Clamp anatomical head height cleanly (for standard humans ~0.18m..0.28m at 1.75m height)
  let chinY = detectedChinY;
  let headHeight = crownY - chinY;
  if (headHeight < rawSpanY * 0.55) {
    headHeight = rawSpanY * 0.78;
    chinY = crownY - headHeight;
  }

  // Compute clean face width (excluding shoulders that might sneak into lower slices)
  let faceMinX = Infinity;
  let faceMaxX = -Infinity;
  let faceMinZ = Infinity;
  for (let i = 0; i < vertCount; i++) {
    const x = headVertsRoot[i * 3];
    const y = headVertsRoot[i * 3 + 1];
    const z = headVertsRoot[i * 3 + 2];
    if (y < chinY + headHeight * 0.12 || y > crownY - headHeight * 0.08) continue;
    if (x < faceMinX) faceMinX = x;
    if (x > faceMaxX) faceMaxX = x;
    if (z < faceMinZ) faceMinZ = z;
  }

  const headWidth = Number.isFinite(faceMaxX - faceMinX) ? Math.max(0.08, faceMaxX - faceMinX) : Math.max(0.08, maxX - minX);
  const headDepth = Number.isFinite(faceFrontZ - faceMinZ) ? Math.max(0.08, faceFrontZ - faceMinZ) : Math.max(0.08, maxZ - minZ);
  const headCenterZ = faceFrontZ - headDepth * 0.5;

  // Canonical human facial proportions anchored to real detected chinY, noseY, crownY:
  // On Tripo3D male/female (height 1.75m): chin=1.505m, nose=1.59m, eyes=1.63m, brows=1.655m, mouth=1.55m
  const eyeY = THREE.MathUtils.clamp(noseY + headHeight * 0.16, chinY + headHeight * 0.48, chinY + headHeight * 0.62);
  const browY = eyeY + headHeight * 0.105;
  const mouthY = THREE.MathUtils.clamp(chinY + (noseY - chinY) * 0.52, chinY + headHeight * 0.15, chinY + headHeight * 0.28);
  const eyeSepX = headWidth * 0.195;
  const jawHingeY = chinY + headHeight * 0.42;
  const jawHingeZ = headCenterZ + headDepth * 0.06;

  return {
    headCenterX,
    chinY,
    crownY,
    headHeight,
    headWidth,
    headDepth,
    faceFrontZ,
    headCenterZ,
    eyeY,
    eyeSepX,
    browY,
    noseY,
    mouthY,
    jawHingeY,
    jawHingeZ
  };
}

/**
 * Synthesizes real GPU-accelerated Three.js morph targets directly onto any external GLB humanoid
 * (such as Tripo3D Male/Female Base or auto-rigged T-pose models) that has 0 embedded blendshapes.
 *
 * Works regardless of raw GLB axis orientation or scale because all landmark zones are evaluated
 * in canonical normalized `root` space (+Y up, +Z forward, +X left) and transformed back into each
 * mesh's exact local geometry coordinate frame.
 */
export function synthesizeFacialMorphTargets(
  root: THREE.Object3D,
  modelRoot: THREE.Object3D,
  headBone?: THREE.Object3D,
  neckBone?: THREE.Object3D,
  isHeadOnly = false
): SynthesizedFacialResult {
  root.updateMatrixWorld(true);

  const existingMorphMeshes: THREE.Mesh[] = [];
  const existingNames = new Set<string>();
  const candidateMeshes: THREE.Mesh[] = [];

  modelRoot.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    if (!node.geometry?.attributes?.position) return;
    if (node.morphTargetDictionary && node.morphTargetInfluences && Object.keys(node.morphTargetDictionary).length > 0) {
      existingMorphMeshes.push(node);
      for (const k of Object.keys(node.morphTargetDictionary)) existingNames.add(k);
    } else {
      candidateMeshes.push(node);
    }
  });

  // If the GLB already ships embedded facial blendshapes (e.g. Google GNM v4), preserve them as-is
  if (existingMorphMeshes.length > 0) {
    return {
      morphMeshes: existingMorphMeshes,
      morphTargetNames: Array.from(existingNames),
      metrics: null,
      synthesized: false
    };
  }

  if (candidateMeshes.length === 0) {
    return { morphMeshes: [], morphTargetNames: [], metrics: null, synthesized: false };
  }

  // Determine vertical threshold above which vertices belong to the head/face
  const rootBox = new THREE.Box3().setFromObject(modelRoot);
  const rootInv = root.matrixWorld.clone().invert();
  const minPt = rootBox.min.clone().applyMatrix4(rootInv);
  const maxPt = rootBox.max.clone().applyMatrix4(rootInv);
  const totalH = Math.max(0.1, maxPt.y - minPt.y);

  let minHeadY = isHeadOnly ? minPt.y : minPt.y + totalH * 0.82;
  if (!isHeadOnly && neckBone) {
    const wp = new THREE.Vector3();
    neckBone.getWorldPosition(wp);
    root.worldToLocal(wp);
    minHeadY = Math.min(minHeadY, wp.y - totalH * 0.01);
  } else if (!isHeadOnly && headBone) {
    const wp = new THREE.Vector3();
    headBone.getWorldPosition(wp);
    root.worldToLocal(wp);
    minHeadY = Math.min(minHeadY, wp.y - totalH * 0.045);
  }

  // Gather all head-region vertices across candidate meshes in canonical `root` space
  const rootSpaceVertsList: Float32Array[] = [];
  const meshToRootMatrices: THREE.Matrix4[] = [];
  const invLinearMatrices: THREE.Matrix3[] = [];
  let totalHeadVerts = 0;

  const vTmp = new THREE.Vector3();
  for (const mesh of candidateMeshes) {
    const posAttr = mesh.geometry.attributes.position as THREE.BufferAttribute;
    const toRoot = new THREE.Matrix4().multiplyMatrices(rootInv, mesh.matrixWorld);
    const invToRoot = toRoot.clone().invert();
    const invLinear = new THREE.Matrix3().setFromMatrix4(invToRoot);

    meshToRootMatrices.push(toRoot);
    invLinearMatrices.push(invLinear);

    const arr = new Float32Array(posAttr.count * 3);
    for (let i = 0; i < posAttr.count; i++) {
      vTmp.fromBufferAttribute(posAttr, i).applyMatrix4(toRoot);
      arr[i * 3] = vTmp.x;
      arr[i * 3 + 1] = vTmp.y;
      arr[i * 3 + 2] = vTmp.z;
      if (vTmp.y >= minHeadY) totalHeadVerts++;
    }
    rootSpaceVertsList.push(arr);
  }

  if (totalHeadVerts < 40) {
    return { morphMeshes: [], morphTargetNames: [], metrics: null, synthesized: false };
  }

  // Merge head vertices into one compact buffer for landmark detection
  const mergedHeadVerts = new Float32Array(totalHeadVerts * 3);
  let writeIdx = 0;
  for (const arr of rootSpaceVertsList) {
    const n = arr.length / 3;
    for (let i = 0; i < n; i++) {
      const y = arr[i * 3 + 1];
      if (y >= minHeadY) {
        mergedHeadVerts[writeIdx * 3] = arr[i * 3];
        mergedHeadVerts[writeIdx * 3 + 1] = y;
        mergedHeadVerts[writeIdx * 3 + 2] = arr[i * 3 + 2];
        writeIdx++;
      }
    }
  }

  const metrics = detectFacialLandmarks(mergedHeadVerts, writeIdx, minHeadY);
  if (!metrics) {
    return { morphMeshes: [], morphTargetNames: [], metrics: null, synthesized: false };
  }

  const {
    headCenterX: cx,
    chinY,
    headHeight: hh,
    headWidth: hw,
    headDepth: hd,
    faceFrontZ: fz,
    headCenterZ: cz,
    eyeY,
    eyeSepX,
    browY,
    noseY,
    mouthY,
    jawHingeY,
    jawHingeZ
  } = metrics;

  const morphMeshes: THREE.Mesh[] = [];
  const dRoot = new THREE.Vector3();

  for (let mIdx = 0; mIdx < candidateMeshes.length; mIdx++) {
    const mesh = candidateMeshes[mIdx];
    const geom = mesh.geometry;
    const posAttr = geom.attributes.position as THREE.BufferAttribute;
    const vCount = posAttr.count;
    const rootVerts = rootSpaceVertsList[mIdx];
    const invLin = invLinearMatrices[mIdx];

    // Check if this mesh actually contains face vertices
    let hasFaceVerts = false;
    for (let i = 0; i < vCount; i++) {
      const y = rootVerts[i * 3 + 1];
      const z = rootVerts[i * 3 + 2];
      if (y >= chinY - hh * 0.12 && z >= cz) {
        hasFaceVerts = true;
        break;
      }
    }
    if (!hasFaceVerts) continue;

    // Allocate relative delta arrays (geometry.morphTargetsRelative = true)
    const targetBuffers: Record<SynthMorphName, Float32Array> = {} as Record<SynthMorphName, Float32Array>;
    for (const name of SYNTH_MORPH_NAMES) {
      targetBuffers[name] = new Float32Array(vCount * 3);
    }

    const addDelta = (name: SynthMorphName, vertIdx: number, dx: number, dy: number, dz: number) => {
      if (Math.abs(dx) < 1e-7 && Math.abs(dy) < 1e-7 && Math.abs(dz) < 1e-7) return;
      dRoot.set(dx, dy, dz).applyMatrix3(invLin);
      const buf = targetBuffers[name];
      const o = vertIdx * 3;
      buf[o] += dRoot.x;
      buf[o + 1] += dRoot.y;
      buf[o + 2] += dRoot.z;
    };

    const eyeLX = cx + eyeSepX;
    const eyeRX = cx - eyeSepX;
    const mouthCornerOffsetX = hw * 0.185;
    const faceZMin = cz + hd * 0.04;

    for (let i = 0; i < vCount; i++) {
      const px = rootVerts[i * 3];
      const py = rootVerts[i * 3 + 1];
      const pz = rootVerts[i * 3 + 2];

      // Strictly skip non-face / back-of-head / body vertices
      if (py < chinY - hh * 0.14 || py > metrics.crownY + 0.01) continue;
      if (pz < faceZMin) continue;

      // Smooth front-facing mask so sides/ears/neck sides blend to zero cleanly
      const frontMask = THREE.MathUtils.clamp((pz - faceZMin) / (hd * 0.22), 0, 1);
      const sideMask = smoothFalloff(Math.abs(px - cx) / (hw * 0.56));
      const mask = frontMask * sideMask;
      if (mask < 1e-4) continue;

      const relX = px - cx;
      const absRelX = Math.abs(relX);
      const sideSign = relX >= 0 ? 1 : -1;

      // 1. BLINK: Upper eyelid slides smoothly down over eye + subtle lower lid rise
      {
        const wUpperL = ellipWeight(px, py, pz, eyeLX, eyeY + hh * 0.036, fz - hd * 0.07, hw * 0.145, hh * 0.058, hd * 0.22);
        const wUpperR = ellipWeight(px, py, pz, eyeRX, eyeY + hh * 0.036, fz - hd * 0.07, hw * 0.145, hh * 0.058, hd * 0.22);
        const wUpper = Math.max(wUpperL, wUpperR) * mask;
        if (wUpper > 0) {
          addDelta('blink', i, 0, -hh * 0.068 * wUpper, hd * 0.022 * wUpper);
        }
        const wLowerL = ellipWeight(px, py, pz, eyeLX, eyeY - hh * 0.036, fz - hd * 0.07, hw * 0.13, hh * 0.042, hd * 0.2);
        const wLowerR = ellipWeight(px, py, pz, eyeRX, eyeY - hh * 0.036, fz - hd * 0.07, hw * 0.13, hh * 0.042, hd * 0.2);
        const wLower = Math.max(wLowerL, wLowerR) * mask;
        if (wLower > 0) {
          addDelta('blink', i, 0, hh * 0.022 * wLower, hd * 0.008 * wLower);
        }
      }

      // 2. EYE WIDE: Upper eyelids lift upward + open sockets wider (surprised / afraid)
      {
        const wL = ellipWeight(px, py, pz, eyeLX, eyeY + hh * 0.038, fz - hd * 0.07, hw * 0.15, hh * 0.06, hd * 0.22);
        const wR = ellipWeight(px, py, pz, eyeRX, eyeY + hh * 0.038, fz - hd * 0.07, hw * 0.15, hh * 0.06, hd * 0.22);
        const w = Math.max(wL, wR) * mask;
        if (w > 0) {
          addDelta('eyeWide', i, 0, hh * 0.052 * w, -hd * 0.012 * w);
        }
      }

      // 3. SQUINT: Lower lids & upper cheeks tighten up, upper lids compress down (angry / pain / focused)
      {
        const wLoL = ellipWeight(px, py, pz, eyeLX, eyeY - hh * 0.04, fz - hd * 0.06, hw * 0.17, hh * 0.068, hd * 0.22);
        const wLoR = ellipWeight(px, py, pz, eyeRX, eyeY - hh * 0.04, fz - hd * 0.06, hw * 0.17, hh * 0.068, hd * 0.22);
        const wLo = Math.max(wLoL, wLoR) * mask;
        if (wLo > 0) {
          addDelta('squint', i, -sideSign * hw * 0.018 * wLo, hh * 0.042 * wLo, hd * 0.016 * wLo);
        }
        const wUpL = ellipWeight(px, py, pz, eyeLX, eyeY + hh * 0.036, fz - hd * 0.07, hw * 0.15, hh * 0.052, hd * 0.2);
        const wUpR = ellipWeight(px, py, pz, eyeRX, eyeY + hh * 0.036, fz - hd * 0.07, hw * 0.15, hh * 0.052, hd * 0.2);
        const wUp = Math.max(wUpL, wUpR) * mask;
        if (wUp > 0) {
          addDelta('squint', i, 0, -hh * 0.034 * wUp, hd * 0.01 * wUp);
        }
      }

      // 4. BROW UP: Both brow arches & lower forehead lift dramatically (surprised / happy / afraid)
      {
        const wBL = ellipWeight(px, py, pz, eyeLX, browY, fz - hd * 0.06, hw * 0.22, hh * 0.09, hd * 0.24);
        const wBR = ellipWeight(px, py, pz, eyeRX, browY, fz - hd * 0.06, hw * 0.22, hh * 0.09, hd * 0.24);
        const w = Math.max(wBL, wBR) * mask;
        if (w > 0) {
          addDelta('browUp', i, 0, hh * 0.088 * w, hd * 0.018 * w);
        }
      }

      // 5. BROW DOWN (FURROW): Inner brows slam sharply down & pinch inward over nose bridge (angry / focused / effort)
      {
        const wInner = ellipWeight(px, py, pz, cx, browY - hh * 0.01, fz - hd * 0.04, hw * 0.26, hh * 0.095, hd * 0.25);
        const wOuterL = ellipWeight(px, py, pz, eyeLX + hw * 0.09, browY + hh * 0.01, fz - hd * 0.08, hw * 0.16, hh * 0.075, hd * 0.22);
        const wOuterR = ellipWeight(px, py, pz, eyeRX - hw * 0.09, browY + hh * 0.01, fz - hd * 0.08, hw * 0.16, hh * 0.075, hd * 0.22);
        const wIn = wInner * mask;
        if (wIn > 0) {
          const pinchX = -sideSign * Math.min(1, absRelX / (hw * 0.16)) * hw * 0.052 * wIn;
          addDelta('browDown', i, pinchX, -hh * 0.085 * wIn, hd * 0.038 * wIn);
        }
        const wOut = Math.max(wOuterL, wOuterR) * mask;
        if (wOut > 0) {
          addDelta('browDown', i, 0, hh * 0.028 * wOut, 0);
        }
      }

      // 6. BROW SAD: Inner brows lift sharply & pinch inward while outer brows droop down (sad / pain / afraid)
      {
        const wIn = ellipWeight(px, py, pz, cx, browY + hh * 0.005, fz - hd * 0.05, hw * 0.19, hh * 0.085, hd * 0.24) * mask;
        if (wIn > 0) {
          const pinchX = -sideSign * Math.min(1, absRelX / (hw * 0.14)) * hw * 0.036 * wIn;
          addDelta('browSad', i, pinchX, hh * 0.078 * wIn, hd * 0.018 * wIn);
        }
        const wOutL = ellipWeight(px, py, pz, eyeLX + hw * 0.11, browY - hh * 0.01, fz - hd * 0.09, hw * 0.15, hh * 0.075, hd * 0.22);
        const wOutR = ellipWeight(px, py, pz, eyeRX - hw * 0.11, browY - hh * 0.01, fz - hd * 0.09, hw * 0.15, hh * 0.075, hd * 0.22);
        const wOut = Math.max(wOutL, wOutR) * mask;
        if (wOut > 0) {
          addDelta('browSad', i, 0, -hh * 0.055 * wOut, 0);
        }
      }

      // 7. SMILE: Mouth corners sweep cleanly upward & outward + cheeks puff warmly
      {
        const wCornerL = ellipWeight(px, py, pz, cx + mouthCornerOffsetX, mouthY, fz - hd * 0.04, hw * 0.19, hh * 0.11, hd * 0.25);
        const wCornerR = ellipWeight(px, py, pz, cx - mouthCornerOffsetX, mouthY, fz - hd * 0.04, hw * 0.19, hh * 0.11, hd * 0.25);
        const wCorner = Math.max(wCornerL, wCornerR) * mask;
        if (wCorner > 0) {
          addDelta('smile', i, sideSign * hw * 0.068 * wCorner, hh * 0.082 * wCorner, -hd * 0.022 * wCorner);
        }
        const wCheekL = ellipWeight(px, py, pz, cx + hw * 0.26, noseY - hh * 0.02, fz - hd * 0.08, hw * 0.19, hh * 0.13, hd * 0.24);
        const wCheekR = ellipWeight(px, py, pz, cx - hw * 0.26, noseY - hh * 0.02, fz - hd * 0.08, hw * 0.19, hh * 0.13, hd * 0.24);
        const wCheek = Math.max(wCheekL, wCheekR) * mask;
        if (wCheek > 0) {
          addDelta('smile', i, sideSign * hw * 0.028 * wCheek, hh * 0.048 * wCheek, hd * 0.045 * wCheek);
        }
      }

      // 8. FROWN: Mouth corners pull strongly downward & slightly inward + chin pad bunches up
      {
        const wCornerL = ellipWeight(px, py, pz, cx + mouthCornerOffsetX, mouthY, fz - hd * 0.04, hw * 0.2, hh * 0.11, hd * 0.25);
        const wCornerR = ellipWeight(px, py, pz, cx - mouthCornerOffsetX, mouthY, fz - hd * 0.04, hw * 0.2, hh * 0.11, hd * 0.25);
        const wCorner = Math.max(wCornerL, wCornerR) * mask;
        if (wCorner > 0) {
          addDelta('frown', i, -sideSign * hw * 0.024 * wCorner, -hh * 0.082 * wCorner, hd * 0.015 * wCorner);
        }
        const wCenterLip = ellipWeight(px, py, pz, cx, mouthY - hh * 0.025, fz - hd * 0.02, hw * 0.16, hh * 0.075, hd * 0.2) * mask;
        if (wCenterLip > 0) {
          addDelta('frown', i, 0, hh * 0.018 * wCenterLip, hd * 0.028 * wCenterLip);
        }
      }

      // 9. SMIRK: Asymmetric one-sided grin (character's left mouth corner + cheek lifts)
      {
        const wCornerL = ellipWeight(px, py, pz, cx + mouthCornerOffsetX, mouthY, fz - hd * 0.04, hw * 0.21, hh * 0.12, hd * 0.25) * mask;
        if (wCornerL > 0) {
          addDelta('smirk', i, hw * 0.074 * wCornerL, hh * 0.088 * wCornerL, -hd * 0.018 * wCornerL);
        }
        const wCheekL = ellipWeight(px, py, pz, cx + hw * 0.24, noseY - hh * 0.03, fz - hd * 0.08, hw * 0.18, hh * 0.12, hd * 0.24) * mask;
        if (wCheekL > 0) {
          addDelta('smirk', i, hw * 0.022 * wCheekL, hh * 0.04 * wCheekL, hd * 0.035 * wCheekL);
        }
        // Subtle opposite brow raise for attitude
        const wBrowR = ellipWeight(px, py, pz, eyeRX, browY, fz - hd * 0.06, hw * 0.2, hh * 0.085, hd * 0.22) * mask;
        if (wBrowR > 0) {
          addDelta('smirk', i, 0, hh * 0.048 * wBrowR, 0);
        }
      }

      // 10. SNEER / DISGUST: Nose bridge wrinkles up + upper lip flares sharply upward
      {
        const wNose = ellipWeight(px, py, pz, cx, noseY + hh * 0.025, fz, hw * 0.2, hh * 0.11, hd * 0.26) * mask;
        if (wNose > 0) {
          addDelta('sneer', i, 0, hh * 0.056 * wNose, hd * 0.028 * wNose);
        }
        const wUpperLip = ellipWeight(px, py, pz, cx + hw * 0.06, mouthY + hh * 0.038, fz - hd * 0.02, hw * 0.2, hh * 0.072, hd * 0.24) * mask;
        if (wUpperLip > 0) {
          addDelta('sneer', i, hw * 0.02 * wUpperLip, hh * 0.068 * wUpperLip, hd * 0.032 * wUpperLip);
        }
      }

      // 11. JAW OPEN: Smooth anatomical jaw-hinge rotation for lower lip, chin, and lower cheeks
      {
        // Only affect lower face below mouth seam (with gentle taper up to cheekbones)
        const belowMouth = THREE.MathUtils.clamp((mouthY + hh * 0.02 - py) / (hh * 0.085), 0, 1);
        const frontJaw = THREE.MathUtils.clamp((pz - (cz - hd * 0.05)) / (hd * 0.35), 0, 1);
        const chinSpan = smoothFalloff(Math.abs(px - cx) / (hw * 0.48));
        const jawW = belowMouth * frontJaw * chinSpan;
        if (jawW > 1e-4) {
          // Rotate around jaw hinge by ~22 degrees downward
          const angle = 0.38 * jawW;
          const ry = py - jawHingeY;
          const rz = pz - jawHingeZ;
          const cosA = Math.cos(angle);
          const sinA = Math.sin(angle);
          // Pitch downward: y' = y*cos - z*sin, z' = y*sin + z*cos (since z is +forward, dropping jaw lowers y and pulls z slightly back)
          const ny = ry * cosA - rz * sinA;
          const nz = ry * sinA + rz * cosA;
          addDelta('jawOpen', i, 0, ny - ry, nz - rz);
        }
        // Subtle upper-lip slight lift so mouth cavity visibly opens wider
        const wUpLip = ellipWeight(px, py, pz, cx, mouthY + hh * 0.032, fz - hd * 0.02, hw * 0.17, hh * 0.045, hd * 0.2) * mask;
        if (wUpLip > 0) {
          addDelta('jawOpen', i, 0, hh * 0.022 * wUpLip, hd * 0.012 * wUpLip);
        }
      }

      // 12. MOUTH PUCKER / O-SHAPE: Mouth corners narrow inward & lips push forward (surprised / afraid)
      {
        const wMouth = ellipWeight(px, py, pz, cx, mouthY, fz - hd * 0.02, hw * 0.26, hh * 0.11, hd * 0.25) * mask;
        if (wMouth > 0) {
          const pullInX = -sideSign * Math.min(1, absRelX / (hw * 0.2)) * hw * 0.068 * wMouth;
          addDelta('mouthPucker', i, pullInX, 0, hd * 0.042 * wMouth);
        }
      }

      // 13-16. EYE GAZE (LEFT / RIGHT / UP / DOWN): Smoothly shifts eyeball & iris surface geometry
      {
        const wEyeL = ellipWeight(px, py, pz, eyeLX, eyeY, fz - hd * 0.07, hw * 0.125, hh * 0.056, hd * 0.18);
        const wEyeR = ellipWeight(px, py, pz, eyeRX, eyeY, fz - hd * 0.07, hw * 0.125, hh * 0.056, hd * 0.18);
        const wEye = Math.max(wEyeL, wEyeR) * mask;
        if (wEye > 0) {
          const shiftX = hw * 0.055 * wEye;
          const shiftY = hh * 0.038 * wEye;
          addDelta('eyeLookLeft', i, shiftX, 0, 0);
          addDelta('eyeLookRight', i, -shiftX, 0, 0);
          addDelta('eyeLookUp', i, 0, shiftY, 0);
          addDelta('eyeLookDown', i, 0, -shiftY, 0);
        }
      }
    }

    // Install morphAttributes on the geometry
    geom.morphTargetsRelative = true;
    const posMorphAttrs: THREE.BufferAttribute[] = [];
    const targetNames: string[] = [];
    for (const name of SYNTH_MORPH_NAMES) {
      const attr = new THREE.BufferAttribute(targetBuffers[name], 3);
      attr.name = name;
      posMorphAttrs.push(attr);
      targetNames.push(name);
    }
    geom.morphAttributes.position = posMorphAttrs;
    geom.userData.targetNames = targetNames;

    // Three.js reads geometry.morphAttributes to rebuild mesh.morphTargetDictionary & morphTargetInfluences
    mesh.updateMorphTargets();
    if (!mesh.morphTargetDictionary) {
      mesh.morphTargetDictionary = {};
    }
    if (!mesh.morphTargetInfluences || mesh.morphTargetInfluences.length !== SYNTH_MORPH_NAMES.length) {
      mesh.morphTargetInfluences = new Array(SYNTH_MORPH_NAMES.length).fill(0);
    }
    for (let k = 0; k < SYNTH_MORPH_NAMES.length; k++) {
      mesh.morphTargetDictionary[SYNTH_MORPH_NAMES[k]] = k;
    }

    // Mark material for shader recompilation with USE_MORPHTARGETS enabled
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const mat of mats) {
      if (mat) mat.needsUpdate = true;
    }

    morphMeshes.push(mesh);
  }

  return {
    morphMeshes,
    morphTargetNames: morphMeshes.length > 0 ? [...SYNTH_MORPH_NAMES] : [],
    metrics,
    synthesized: morphMeshes.length > 0
  };
}
