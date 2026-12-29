import * as THREE from 'three';
import type {
  AssetSpec,
  BodyMeasurements,
  HumanoitHairStyle,
  HumanoitRigProfile,
  HumanoitSpec,
  StyleConfig
} from '@modelscaper/schema';
import type { FacialLandmarkMetrics } from './facialMorphs';
import type { GearAnchorSet } from './gear';
import { attachOutlineIfNeeded, getToonGradientTexture } from './styles';

// ============================================================================
// A. FACE LANDMARK SCULPTING & 3D MARKERS (Humanoit Face -> Sculpt -> Markers)
// ============================================================================

export const HUMANOIT_SCULPT_MORPH_NAMES = [
  'h_noseLength',
  'h_noseBridge',
  'h_jawWidth',
  'h_chinLength',
  'h_cheekbones',
  'h_browRidge',
  'h_lipFullness'
] as const;

export type HumanoitSculptMorphName = (typeof HUMANOIT_SCULPT_MORPH_NAMES)[number];

export interface HumanoitFaceSculptSynthResult {
  morphMeshes: THREE.Mesh[];
  metrics: FacialLandmarkMetrics | null;
  added: boolean;
}

/** Smooth cubic Hermite falloff: 1 at d=0, 0 at d>=1 */
function smoothFalloff(d: number): number {
  if (d >= 1) return 0;
  if (d <= 0) return 1;
  const t = 1 - d;
  return t * t * (3 - 2 * t);
}

/** Smooth ellipsoid radial weight in canonical normalized root space */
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
  const dx = (px - cx) / Math.max(1e-5, rx);
  const dy = (py - cy) / Math.max(1e-5, ry);
  const dz = (pz - cz) / Math.max(1e-5, rz);
  return smoothFalloff(Math.sqrt(dx * dx + dy * dy + dz * dz));
}

/**
 * Fallback head-space landmark detector so models that already ship embedded blendshapes
 * (e.g. Google GNM v4 where `synthesizeFacialMorphTargets` returns `metrics: null`)
 * still receive accurate anatomical Humanoit face-sculpt morphs and 3D landmark markers.
 */
function detectHumanoitHeadMetrics(
  root: THREE.Object3D,
  modelRoot: THREE.Object3D
): FacialLandmarkMetrics | null {
  root.updateMatrixWorld(true);
  const rootBox = new THREE.Box3().setFromObject(modelRoot);
  if (rootBox.isEmpty()) return null;

  const rootInv = root.matrixWorld.clone().invert();
  const minPt = rootBox.min.clone().applyMatrix4(rootInv);
  const maxPt = rootBox.max.clone().applyMatrix4(rootInv);
  const totalH = Math.max(0.1, maxPt.y - minPt.y);
  const isHeadOnly = totalH < 0.75;
  const minHeadY = isHeadOnly ? minPt.y + totalH * 0.08 : minPt.y + totalH * 0.81;

  const headCoords: number[] = [];
  const vTmp = new THREE.Vector3();

  modelRoot.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    const posAttr = node.geometry?.attributes?.position as THREE.BufferAttribute | undefined;
    if (!posAttr) return;
    const toRoot = new THREE.Matrix4().multiplyMatrices(rootInv, node.matrixWorld);
    for (let i = 0; i < posAttr.count; i++) {
      vTmp.fromBufferAttribute(posAttr, i).applyMatrix4(toRoot);
      if (vTmp.y >= minHeadY) {
        headCoords.push(vTmp.x, vTmp.y, vTmp.z);
      }
    }
  });

  const vertCount = headCoords.length / 3;
  if (vertCount < 40) return null;

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  for (let i = 0; i < vertCount; i++) {
    const x = headCoords[i * 3];
    const y = headCoords[i * 3 + 1];
    const z = headCoords[i * 3 + 2];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }

  const rawSpanY = maxY - minY;
  if (!Number.isFinite(minY) || rawSpanY < 0.05) return null;

  const headCenterX = (minX + maxX) * 0.5;
  const crownY = maxY;
  const numSlices = 28;
  const sliceMaxZ = new Float32Array(numSlices).fill(-Infinity);
  const midlineHalfBand = Math.max(0.015, (maxX - minX) * 0.14);

  for (let i = 0; i < vertCount; i++) {
    const x = headCoords[i * 3];
    const y = headCoords[i * 3 + 1];
    const z = headCoords[i * 3 + 2];
    const idx = Math.min(numSlices - 1, Math.max(0, Math.floor(((y - minY) / rawSpanY) * numSlices)));
    if (Math.abs(x - headCenterX) <= midlineHalfBand && z > sliceMaxZ[idx]) {
      sliceMaxZ[idx] = z;
    }
  }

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

  let chinSlice = 0;
  const chinZThreshold = faceFrontZ - Math.max(0.028, (maxZ - minZ) * 0.26);
  for (let s = noseSlice - 1; s >= 0; s--) {
    if (sliceMaxZ[s] < chinZThreshold) {
      chinSlice = Math.min(noseSlice - 1, s + 1);
      break;
    }
  }

  let chinY = minY + (chinSlice / numSlices) * rawSpanY;
  let headHeight = crownY - chinY;
  if (headHeight < rawSpanY * 0.55) {
    headHeight = rawSpanY * 0.78;
    chinY = crownY - headHeight;
  }

  let faceMinX = Infinity;
  let faceMaxX = -Infinity;
  let faceMinZ = Infinity;
  for (let i = 0; i < vertCount; i++) {
    const x = headCoords[i * 3];
    const y = headCoords[i * 3 + 1];
    const z = headCoords[i * 3 + 2];
    if (y < chinY + headHeight * 0.12 || y > crownY - headHeight * 0.08) continue;
    if (x < faceMinX) faceMinX = x;
    if (x > faceMaxX) faceMaxX = x;
    if (z < faceMinZ) faceMinZ = z;
  }

  const headWidth = Number.isFinite(faceMaxX - faceMinX)
    ? Math.max(0.08, faceMaxX - faceMinX)
    : Math.max(0.08, maxX - minX);
  const headDepth = Number.isFinite(faceFrontZ - faceMinZ)
    ? Math.max(0.08, faceFrontZ - faceMinZ)
    : Math.max(0.08, maxZ - minZ);
  const headCenterZ = faceFrontZ - headDepth * 0.5;

  const eyeY = THREE.MathUtils.clamp(noseY + headHeight * 0.16, chinY + headHeight * 0.48, chinY + headHeight * 0.62);
  const browY = eyeY + headHeight * 0.105;
  const mouthY = THREE.MathUtils.clamp(
    chinY + (noseY - chinY) * 0.52,
    chinY + headHeight * 0.15,
    chinY + headHeight * 0.28
  );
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
 * Appends the 7 bidirectional anatomical Humanoit face-sculpt morph targets
 * (`h_noseLength`, `h_noseBridge`, `h_jawWidth`, `h_chinLength`, `h_cheekbones`,
 * `h_browRidge`, `h_lipFullness`) onto the head mesh(es), preserving any existing
 * facial expression blendshapes (`blink`, `smile`, `jawOpen`, GNM ARKit morphs, etc.).
 *
 * Negative weights (`[-1..0)`) sculpt inward/shorter/narrower; positive weights (`(0..+1]`)
 * sculpt outward/longer/fuller in real time on the GPU.
 */
export function ensureHumanoitFaceSculptMorphs(
  root: THREE.Object3D,
  modelRoot: THREE.Object3D,
  metrics: FacialLandmarkMetrics | null
): HumanoitFaceSculptSynthResult {
  root.updateMatrixWorld(true);
  const resolvedMetrics = metrics ?? detectHumanoitHeadMetrics(root, modelRoot);
  if (!resolvedMetrics) {
    return { morphMeshes: [], metrics: null, added: false };
  }

  const {
    headCenterX: cx,
    chinY,
    crownY,
    headHeight: hh,
    headWidth: hw,
    headDepth: hd,
    faceFrontZ: fz,
    headCenterZ: cz,
    eyeY,
    eyeSepX,
    browY,
    noseY,
    mouthY
  } = resolvedMetrics;

  const rootInv = root.matrixWorld.clone().invert();
  const morphMeshes: THREE.Mesh[] = [];
  let addedAny = false;

  const vTmp = new THREE.Vector3();
  const dRoot = new THREE.Vector3();

  modelRoot.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    const geom = node.geometry;
    const posAttr = geom?.attributes?.position as THREE.BufferAttribute | undefined;
    if (!posAttr || posAttr.count < 24) return;

    // If already installed on this mesh, collect and skip re-synthesis
    if (node.morphTargetDictionary && node.morphTargetDictionary.h_noseLength !== undefined) {
      morphMeshes.push(node);
      return;
    }

    const toRoot = new THREE.Matrix4().multiplyMatrices(rootInv, node.matrixWorld);
    const invToRoot = toRoot.clone().invert();
    const invLin = new THREE.Matrix3().setFromMatrix4(invToRoot);

    const vCount = posAttr.count;
    const rootVerts = new Float32Array(vCount * 3);
    let hasFaceVerts = false;

    for (let i = 0; i < vCount; i++) {
      vTmp.fromBufferAttribute(posAttr, i).applyMatrix4(toRoot);
      rootVerts[i * 3] = vTmp.x;
      rootVerts[i * 3 + 1] = vTmp.y;
      rootVerts[i * 3 + 2] = vTmp.z;
      if (vTmp.y >= chinY - hh * 0.14 && vTmp.y <= crownY + hh * 0.05 && vTmp.z >= cz - hd * 0.08) {
        hasFaceVerts = true;
      }
    }

    if (!hasFaceVerts) return;

    const targetBuffers: Record<HumanoitSculptMorphName, Float32Array> = {
      h_noseLength: new Float32Array(vCount * 3),
      h_noseBridge: new Float32Array(vCount * 3),
      h_jawWidth: new Float32Array(vCount * 3),
      h_chinLength: new Float32Array(vCount * 3),
      h_cheekbones: new Float32Array(vCount * 3),
      h_browRidge: new Float32Array(vCount * 3),
      h_lipFullness: new Float32Array(vCount * 3)
    };

    const addDelta = (name: HumanoitSculptMorphName, vertIdx: number, dx: number, dy: number, dz: number) => {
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
    const bridgeMidY = (noseY + eyeY) * 0.52;
    const jawAngleY = chinY + hh * 0.20;
    const jawAngleZ = cz + hd * 0.14;
    const cheekY = noseY + hh * 0.055;
    const cheekZ = fz - hd * 0.13;

    for (let i = 0; i < vCount; i++) {
      const px = rootVerts[i * 3];
      const py = rootVerts[i * 3 + 1];
      const pz = rootVerts[i * 3 + 2];

      if (py < chinY - hh * 0.16 || py > crownY + hh * 0.04) continue;
      if (pz < cz - hd * 0.14) continue;

      const relX = px - cx;
      const absRelX = Math.abs(relX);
      const sideSign = relX >= 0 ? 1 : -1;

      // Front-hemisphere mask (jaw & cheekbones reach further back than lips/nose)
      const anteriorMask = THREE.MathUtils.clamp((pz - (cz - hd * 0.02)) / (hd * 0.24), 0, 1);
      const jawLatMask = THREE.MathUtils.clamp((pz - (cz - hd * 0.14)) / (hd * 0.24), 0, 1);

      // 1. NOSE LENGTH: Projects nasal tip & lower dorsum forward (+Z) and slightly downward (-Y)
      {
        const wTip = ellipWeight(px, py, pz, cx, noseY, fz - hd * 0.015, hw * 0.15, hh * 0.115, hd * 0.22) * anteriorMask;
        if (wTip > 0) {
          addDelta('h_noseLength', i, 0, -hh * 0.028 * wTip, hd * 0.105 * wTip);
        }
      }

      // 2. NOSE BRIDGE: Widens nasal bridge laterally (+-X) & raises dorsal profile (+Z)
      {
        const wBridge =
          ellipWeight(px, py, pz, cx, bridgeMidY, fz - hd * 0.035, hw * 0.165, hh * 0.145, hd * 0.22) * anteriorMask;
        if (wBridge > 0) {
          const spreadFactor = Math.min(1, absRelX / Math.max(1e-4, hw * 0.095));
          addDelta(
            'h_noseBridge',
            i,
            sideSign * hw * 0.058 * spreadFactor * wBridge,
            0,
            hd * 0.054 * wBridge
          );
        }
      }

      // 3. JAW WIDTH: Sculpts mandibular gonial angles laterally (+-X) & subtly fuller
      {
        const wJawL = ellipWeight(px, py, pz, cx + hw * 0.36, jawAngleY, jawAngleZ, hw * 0.26, hh * 0.21, hd * 0.32);
        const wJawR = ellipWeight(px, py, pz, cx - hw * 0.36, jawAngleY, jawAngleZ, hw * 0.26, hh * 0.21, hd * 0.32);
        const wJaw = Math.max(wJawL, wJawR) * jawLatMask;
        if (wJaw > 0) {
          addDelta('h_jawWidth', i, sideSign * hw * 0.096 * wJaw, -hh * 0.014 * wJaw, hd * 0.018 * wJaw);
        }
      }

      // 4. CHIN LENGTH: Extends/shortens mental protuberance vertically (-Y for +1) & forward (+Z)
      {
        const wChin =
          ellipWeight(px, py, pz, cx, chinY + hh * 0.055, fz - hd * 0.055, hw * 0.25, hh * 0.145, hd * 0.28) *
          anteriorMask;
        if (wChin > 0) {
          addDelta('h_chinLength', i, 0, -hh * 0.088 * wChin, hd * 0.052 * wChin);
        }
      }

      // 5. CHEEKBONES: Sculpts zygomatic arch projection laterally (+-X), forward (+Z), and lifted (+Y)
      {
        const wCheekL = ellipWeight(px, py, pz, cx + hw * 0.33, cheekY, cheekZ, hw * 0.22, hh * 0.145, hd * 0.26);
        const wCheekR = ellipWeight(px, py, pz, cx - hw * 0.33, cheekY, cheekZ, hw * 0.22, hh * 0.145, hd * 0.26);
        const wCheek = Math.max(wCheekL, wCheekR) * jawLatMask;
        if (wCheek > 0) {
          addDelta('h_cheekbones', i, sideSign * hw * 0.072 * wCheek, hh * 0.022 * wCheek, hd * 0.064 * wCheek);
        }
      }

      // 6. BROW RIDGE: Projects supraorbital arches & glabella forward (+Z) with subtle brow overhang
      {
        const wBrowL = ellipWeight(px, py, pz, eyeLX, browY, fz - hd * 0.045, hw * 0.21, hh * 0.085, hd * 0.22);
        const wBrowR = ellipWeight(px, py, pz, eyeRX, browY, fz - hd * 0.045, hw * 0.21, hh * 0.085, hd * 0.22);
        const wGlabella = ellipWeight(px, py, pz, cx, browY - hh * 0.01, fz - hd * 0.03, hw * 0.15, hh * 0.075, hd * 0.22);
        const wBrow = Math.max(wBrowL, wBrowR, wGlabella) * anteriorMask;
        if (wBrow > 0) {
          addDelta('h_browRidge', i, 0, -hh * 0.016 * wBrow, hd * 0.076 * wBrow);
        }
      }

      // 7. LIP FULLNESS: Plumps upper & lower vermilion lips forward (+Z) & rolls edges outward (+-Y)
      {
        const wUpperLip =
          ellipWeight(px, py, pz, cx, mouthY + hh * 0.024, fz - hd * 0.02, hw * 0.185, hh * 0.052, hd * 0.20) *
          anteriorMask;
        const wLowerLip =
          ellipWeight(px, py, pz, cx, mouthY - hh * 0.024, fz - hd * 0.022, hw * 0.18, hh * 0.055, hd * 0.20) *
          anteriorMask;
        if (wUpperLip > 0) {
          addDelta('h_lipFullness', i, 0, hh * 0.024 * wUpperLip, hd * 0.066 * wUpperLip);
        }
        if (wLowerLip > 0) {
          addDelta('h_lipFullness', i, 0, -hh * 0.026 * wLowerLip, hd * 0.068 * wLowerLip);
        }
      }
    }

    const existingPosAttrs = geom.morphAttributes.position ? [...geom.morphAttributes.position] : [];
    const hasExistingMorphs = existingPosAttrs.length > 0;
    if (!hasExistingMorphs) {
      geom.morphTargetsRelative = true;
    }
    const isRelative = Boolean(geom.morphTargetsRelative);

    // Preserve pre-existing dictionary & live influence weights before appending
    const prevDict: Record<string, number> = node.morphTargetDictionary ? { ...node.morphTargetDictionary } : {};
    const prevInfluences: number[] = node.morphTargetInfluences
      ? [...node.morphTargetInfluences]
      : new Array(existingPosAttrs.length).fill(0);
    while (prevInfluences.length < existingPosAttrs.length) {
      prevInfluences.push(0);
    }

    const existingNormalAttrs = geom.morphAttributes.normal ? [...geom.morphAttributes.normal] : null;
    const normAttr = geom.attributes.normal as THREE.BufferAttribute | undefined;
    const existingColorAttrs = geom.morphAttributes.color ? [...geom.morphAttributes.color] : null;
    const colorAttr = geom.attributes.color as THREE.BufferAttribute | undefined;

    const targetNames: string[] = Array.isArray(geom.userData.targetNames)
      ? [...(geom.userData.targetNames as string[])]
      : Object.keys(prevDict).sort((a, b) => (prevDict[a] ?? 0) - (prevDict[b] ?? 0));
    while (targetNames.length < existingPosAttrs.length) {
      targetNames.push(existingPosAttrs[targetNames.length]?.name || `morph_${targetNames.length}`);
    }

    for (const morphName of HUMANOIT_SCULPT_MORPH_NAMES) {
      const deltaArr = targetBuffers[morphName];
      let finalPosArr: Float32Array;
      if (isRelative) {
        finalPosArr = deltaArr;
      } else {
        // Absolute morph target geometry: store basePosition + delta
        finalPosArr = new Float32Array(vCount * 3);
        for (let i = 0; i < vCount; i++) {
          finalPosArr[i * 3] = posAttr.getX(i) + deltaArr[i * 3];
          finalPosArr[i * 3 + 1] = posAttr.getY(i) + deltaArr[i * 3 + 1];
          finalPosArr[i * 3 + 2] = posAttr.getZ(i) + deltaArr[i * 3 + 2];
        }
      }

      const newIdx = existingPosAttrs.length;
      const attr = new THREE.BufferAttribute(finalPosArr, 3);
      attr.name = morphName;
      existingPosAttrs.push(attr);

      // Keep morphAttributes.normal / color aligned in length if the GLB shipped them
      if (existingNormalAttrs) {
        const nBuf = new Float32Array(vCount * 3);
        if (!isRelative && normAttr) {
          for (let i = 0; i < vCount; i++) {
            nBuf[i * 3] = normAttr.getX(i);
            nBuf[i * 3 + 1] = normAttr.getY(i);
            nBuf[i * 3 + 2] = normAttr.getZ(i);
          }
        }
        const nAttr = new THREE.BufferAttribute(nBuf, 3);
        nAttr.name = morphName;
        existingNormalAttrs.push(nAttr);
      }

      if (existingColorAttrs && colorAttr) {
        const itemSize = colorAttr.itemSize;
        const cBuf = new Float32Array(vCount * itemSize);
        if (!isRelative) {
          for (let i = 0; i < vCount; i++) {
            for (let c = 0; c < itemSize; c++) {
              cBuf[i * itemSize + c] = colorAttr.getComponent(i, c);
            }
          }
        }
        const cAttr = new THREE.BufferAttribute(cBuf, itemSize);
        cAttr.name = morphName;
        existingColorAttrs.push(cAttr);
      }

      prevDict[morphName] = newIdx;
      prevInfluences.push(0);
      targetNames.push(morphName);
    }

    geom.morphAttributes.position = existingPosAttrs;
    if (existingNormalAttrs) geom.morphAttributes.normal = existingNormalAttrs;
    if (existingColorAttrs) geom.morphAttributes.color = existingColorAttrs;
    geom.userData.targetNames = targetNames;

    node.morphTargetDictionary = prevDict;
    node.morphTargetInfluences = prevInfluences;

    const mats = Array.isArray(node.material) ? node.material : [node.material];
    for (const mat of mats) {
      if (mat) mat.needsUpdate = true;
    }

    morphMeshes.push(node);
    addedAny = true;
  });

  return {
    morphMeshes,
    metrics: resolvedMetrics,
    added: addedAny
  };
}

/** Alias matching Humanoit studio terminology */
export const synthesizeHumanoitFaceSculptMorphs = ensureHumanoitFaceSculptMorphs;

/**
 * Applies the 7 bidirectional Humanoit face-sculpt weights (`[-1..+1]`) onto `morphMeshes`.
 */
export function applyHumanoitFaceSculpt(
  morphMeshes: THREE.Mesh[],
  sculpt: HumanoitSpec['faceSculpt']
): void {
  const weights: Record<HumanoitSculptMorphName, number> = {
    h_noseLength: THREE.MathUtils.clamp(sculpt.noseLength ?? 0, -1, 1),
    h_noseBridge: THREE.MathUtils.clamp(sculpt.noseBridge ?? 0, -1, 1),
    h_jawWidth: THREE.MathUtils.clamp(sculpt.jawWidth ?? 0, -1, 1),
    h_chinLength: THREE.MathUtils.clamp(sculpt.chinLength ?? 0, -1, 1),
    h_cheekbones: THREE.MathUtils.clamp(sculpt.cheekbones ?? 0, -1, 1),
    h_browRidge: THREE.MathUtils.clamp(sculpt.browRidge ?? 0, -1, 1),
    h_lipFullness: THREE.MathUtils.clamp(sculpt.lipFullness ?? 0, -1, 1)
  };

  for (const mesh of morphMeshes) {
    const dict = mesh.morphTargetDictionary;
    const infl = mesh.morphTargetInfluences;
    if (!dict || !infl) continue;
    for (const name of HUMANOIT_SCULPT_MORPH_NAMES) {
      const idx = dict[name];
      if (idx !== undefined && idx >= 0 && idx < infl.length) {
        infl[idx] = weights[name];
      }
    }
  }
}

/**
 * Builds a toggleable 3D overlay of crisp glowing cyan & amber sculpting marker pins
 * matching Humanoit's `Face -> Sculpt -> Markers` viewport overlay (`castShadow = false`).
 */
export function buildHumanoitLandmarkMarkers(metrics: FacialLandmarkMetrics): THREE.Group {
  const group = new THREE.Group();
  group.name = 'humanoit_landmark_markers';
  group.userData.isHumanoitMarkers = true;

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
    mouthY
  } = metrics;

  const pinScale = Math.max(0.0042, hh * 0.022);
  const stemLen = pinScale * 2.1;

  const cyanMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color('#22d3ee'),
    transparent: true,
    opacity: 0.94
  });
  const amberMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color('#f59e0b'),
    transparent: true,
    opacity: 0.96
  });
  const haloCyanMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color('#67e8f9'),
    transparent: true,
    opacity: 0.45,
    side: THREE.DoubleSide
  });
  const haloAmberMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color('#fcd34d'),
    transparent: true,
    opacity: 0.48,
    side: THREE.DoubleSide
  });

  const diamondGeo = new THREE.OctahedronGeometry(pinScale, 0);
  const stemGeo = new THREE.CylinderGeometry(pinScale * 0.16, pinScale * 0.16, stemLen, 6);
  const ringGeo = new THREE.RingGeometry(pinScale * 0.95, pinScale * 1.42, 16);

  interface MarkerDef {
    id: string;
    pos: [number, number, number];
    normal: [number, number, number];
    tone: 'cyan' | 'amber';
  }

  const bridgeY = (noseY + eyeY) * 0.52;
  const cheekY = noseY + hh * 0.055;
  const cheekZ = fz - hd * 0.12;
  const jawY = chinY + hh * 0.20;
  const jawZ = cz + hd * 0.14;

  const markers: MarkerDef[] = [
    { id: 'nose_tip', pos: [cx, noseY, fz + pinScale * 0.4], normal: [0, 0.05, 1], tone: 'amber' },
    { id: 'nose_bridge', pos: [cx, bridgeY, fz - hd * 0.025], normal: [0, 0.18, 1], tone: 'cyan' },
    { id: 'brow_glabella', pos: [cx, browY, fz - hd * 0.03], normal: [0, 0.12, 1], tone: 'amber' },
    { id: 'brow_l', pos: [cx + eyeSepX * 0.98, browY + hh * 0.01, fz - hd * 0.055], normal: [0.25, 0.15, 0.95], tone: 'cyan' },
    { id: 'brow_r', pos: [cx - eyeSepX * 0.98, browY + hh * 0.01, fz - hd * 0.055], normal: [-0.25, 0.15, 0.95], tone: 'cyan' },
    { id: 'cheekbone_l', pos: [cx + hw * 0.34, cheekY, cheekZ], normal: [0.68, 0.16, 0.72], tone: 'cyan' },
    { id: 'cheekbone_r', pos: [cx - hw * 0.34, cheekY, cheekZ], normal: [-0.68, 0.16, 0.72], tone: 'cyan' },
    { id: 'lip_center', pos: [cx, mouthY, fz - hd * 0.015], normal: [0, 0, 1], tone: 'amber' },
    { id: 'chin_tip', pos: [cx, chinY + hh * 0.045, fz - hd * 0.048], normal: [0, -0.32, 0.94], tone: 'amber' },
    { id: 'jaw_angle_l', pos: [cx + hw * 0.38, jawY, jawZ], normal: [0.86, -0.22, 0.46], tone: 'cyan' },
    { id: 'jaw_angle_r', pos: [cx - hw * 0.38, jawY, jawZ], normal: [-0.86, -0.22, 0.46], tone: 'cyan' }
  ];

  const upAxis = new THREE.Vector3(0, 1, 0);
  const zAxis = new THREE.Vector3(0, 0, 1);

  for (const m of markers) {
    const pinGroup = new THREE.Group();
    pinGroup.name = `humanoit_pin_${m.id}`;
    const nVec = new THREE.Vector3(...m.normal).normalize();
    const baseVec = new THREE.Vector3(...m.pos);

    const headMat = m.tone === 'amber' ? amberMat : cyanMat;
    const ringMat = m.tone === 'amber' ? haloAmberMat : haloCyanMat;

    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.copy(baseVec).addScaledVector(nVec, pinScale * 0.25);
    ring.quaternion.setFromUnitVectors(zAxis, nVec);
    ring.castShadow = false;
    ring.receiveShadow = false;

    const stem = new THREE.Mesh(stemGeo, headMat);
    stem.position.copy(baseVec).addScaledVector(nVec, stemLen * 0.5 + pinScale * 0.25);
    stem.quaternion.setFromUnitVectors(upAxis, nVec);
    stem.castShadow = false;
    stem.receiveShadow = false;

    const tip = new THREE.Mesh(diamondGeo, headMat);
    tip.position.copy(baseVec).addScaledVector(nVec, stemLen + pinScale * 0.55);
    tip.quaternion.setFromUnitVectors(upAxis, nVec);
    tip.castShadow = false;
    tip.receiveShadow = false;

    pinGroup.add(ring, stem, tip);
    group.add(pinGroup);
  }

  // Subtle anatomical contour guide lines connecting brow -> cheekbone -> jaw -> chin
  const guideMat = new THREE.LineBasicMaterial({
    color: new THREE.Color('#38bdf8'),
    transparent: true,
    opacity: 0.42
  });

  const buildContourLine = (pts: Array<[number, number, number]>) => {
    const lineGeo = new THREE.BufferGeometry().setFromPoints(
      pts.map(([x, y, z]) => new THREE.Vector3(x, y, z))
    );
    const line = new THREE.Line(lineGeo, guideMat);
    line.castShadow = false;
    line.receiveShadow = false;
    group.add(line);
  };

  // Sagittal midline (brow -> bridge -> nose tip -> lip -> chin)
  buildContourLine([
    [cx, browY, fz - hd * 0.025],
    [cx, bridgeY, fz - hd * 0.02],
    [cx, noseY, fz + pinScale * 0.45],
    [cx, mouthY, fz - hd * 0.01],
    [cx, chinY + hh * 0.045, fz - hd * 0.044]
  ]);

  // Bilateral zygomatic-mandibular contour arcs
  for (const s of [1, -1]) {
    buildContourLine([
      [cx + s * eyeSepX * 0.98, browY + hh * 0.01, fz - hd * 0.05],
      [cx + s * hw * 0.34, cheekY, cheekZ + pinScale * 0.3],
      [cx + s * hw * 0.38, jawY, jawZ + pinScale * 0.3],
      [cx, chinY + hh * 0.045, fz - hd * 0.044]
    ]);
  }

  group.castShadow = false;
  group.receiveShadow = false;
  return group;
}

// ============================================================================
// B. STRAND & LOCK HAIR GROOMING (Adapted from Humanoit MIT GroomLab curl math)
// ============================================================================

export interface HumanoitHairHeadDimensions {
  headWidth?: number;
  headHeight?: number;
  headDepth?: number;
  headScale?: number;
  headRadius?: number;
  crownOffsetY?: number;
}

interface CurlProfile {
  turns: number;
  amplitude: number;
  flatten: number;
  onset: number;
  tipFlick: number;
  phaseJitter: number;
}

const CURL_PROFILES: Record<HumanoitSpec['hair']['curlPreset'], CurlProfile> = {
  blowout: { turns: 0.65, amplitude: 0.16, flatten: 0.25, onset: 0.35, tipFlick: 0.85, phaseJitter: 0.18 },
  hollywood: { turns: 1.85, amplitude: 0.34, flatten: 0.32, onset: 0.22, tipFlick: 0.45, phaseJitter: 0.14 },
  beach: { turns: 2.35, amplitude: 0.30, flatten: 0.48, onset: 0.18, tipFlick: 0.20, phaseJitter: 0.72 },
  ringlets: { turns: 3.65, amplitude: 0.42, flatten: 0.92, onset: 0.14, tipFlick: 0.15, phaseJitter: 0.55 },
  coils: { turns: 6.20, amplitude: 0.46, flatten: 0.96, onset: 0.08, tipFlick: 0.10, phaseJitter: 0.85 }
};

function isToonLook(look: StyleConfig['look']): boolean {
  return look === 'anime' || look === 'cartoon' || look === 'cel_shaded' || look === 'manga';
}

function adjustColorForMangaOrSoft(col: THREE.Color, look: StyleConfig['look']): THREE.Color {
  const out = col.clone();
  if (look === 'manga') {
    const lum = out.r * 0.299 + out.g * 0.587 + out.b * 0.114;
    const q = lum > 0.6 ? 0.94 : lum > 0.32 ? 0.68 : 0.16;
    out.setRGB(q, q, q);
  } else if (look === 'soft') {
    out.lerp(new THREE.Color('#f8f0f4'), 0.22);
  }
  return out;
}

/**
 * Ensures lock control points drape cleanly outside the skull, forehead, face, and neck
 * when mounted at `anchors.head` (where local `(0, 0, 0)` is the head bone pivot).
 */
function pushOutsideHeadCollider(
  pt: THREE.Vector3,
  rx: number,
  ry: number,
  rz: number,
  centerY: number,
  centerZ: number,
  clearance: number
): void {
  // 1. Cranium & face ellipsoid repulsion
  const ex = rx + clearance;
  const ey = ry + clearance;
  const ez = rz + clearance;
  const dx = pt.x / ex;
  const dy = (pt.y - centerY) / ey;
  const dz = (pt.z - centerZ) / ez;
  const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
  if (d < 1.0 && d > 1e-5) {
    const inv = 1.0 / d;
    pt.x = dx * inv * ex;
    pt.y = centerY + dy * inv * ey;
    pt.z = centerZ + dz * inv * ez;
  }

  // 2. Keep locks clear of the central facial mask (eyes/nose/mouth corridor) below brow line
  const browThresholdY = centerY + ry * 0.28;
  const chinBottomY = centerY - ry * 0.98;
  if (pt.y < browThresholdY && pt.y > chinBottomY && pt.z > centerZ + rz * 0.18) {
    const faceHalfW = rx * 0.76;
    if (Math.abs(pt.x) < faceHalfW) {
      const pushSide = pt.x >= 0 ? 1 : -1;
      const blend = smoothFalloff(Math.abs(pt.x) / faceHalfW);
      pt.x += pushSide * (faceHalfW - Math.abs(pt.x) + clearance * 0.6) * blend;
    }
  }

  // 3. Neck & upper shoulder cylinder clearance below skull base
  if (pt.y < centerY - ry * 0.55) {
    const neckR = rx * 0.64 + clearance + Math.max(0, (centerY - ry * 0.65 - pt.y) * 0.36);
    const neckZ = centerZ - rz * 0.08;
    const nx = pt.x;
    const nz = pt.z - neckZ;
    const nr = Math.hypot(nx, nz);
    if (nr < neckR && nr > 1e-5) {
      pt.x = (nx / nr) * neckR;
      pt.z = neckZ + (nz / nr) * neckR;
    }
  }
}

interface LockRecipe {
  /** Azimuth around cranium: 0 = +Z front forehead, +PI/2 = +X left temple, +-PI = -Z occipital back */
  azimuth: number;
  /** Polar angle from crown: 0 = top crown, PI/2 = equator */
  polar: number;
  /** Total draped arc length in metres */
  arcLength: number;
  /** Root half-width of ribbon lock in metres */
  width: number;
  /** Root thickness ratio relative to width (0.35 = flat ribbon, 0.85 = round lock) */
  thicknessRatio: number;
  /** Lateral sweep bias (e.g. side-part sweep across forehead) */
  sweepTangential: number;
  /** Outward loft / volume lift at lock root-to-mid */
  loft: number;
  /** Per-lock curl multiplier (0.25 for sleek bangs, 1.0 for main locks) */
  curlScale: number;
  /** Custom origin override (used for high-ponytail cascade locks) */
  customRoot?: THREE.Vector3;
  /** Custom initial direction override */
  customDir?: THREE.Vector3;
}

/**
 * Generates a high-craft multi-lock 3D hair groom (`THREE.Group`) adapted from
 * Humanoit's MIT GroomLab helical lock mathematics (`lock-curl.js` & `short-cuts.js`).
 *
 * Coordinate convention: attaches directly to `anchors.head`, where `(0, 0, 0)` is
 * the head bone pivot, `+Y` points to the crown (`+headHeight`), `+Z` is face forward,
 * and `+X` is anatomical left.
 */
export function buildHumanoitHairGroom(
  hair: HumanoitSpec['hair'],
  style: StyleConfig,
  dims: HumanoitHairHeadDimensions = {}
): THREE.Group {
  const group = new THREE.Group();
  group.name = 'humanoit_hair_groom';
  group.userData.isHumanoitHair = true;

  if (!hair || hair.style === 'none') {
    return group;
  }

  const s = dims.headScale ?? 1.0;
  const hh = dims.headHeight ?? (dims.headRadius ? dims.headRadius * 1.96 : 0.215 * s);
  const hw = dims.headWidth ?? hh * 0.75;
  const hd = dims.headDepth ?? hh * 0.88;

  // Cranium ellipsoid dimensions in `anchors.head` local space
  const rx = hw * 0.515;
  const ry = hh * 0.505;
  const rz = hd * 0.515;
  const centerY = hh * 0.525;
  const centerZ = -hd * 0.035;

  const lengthMult = THREE.MathUtils.clamp(hair.length ?? 1.0, 0.4, 1.8);
  const volumeMult = THREE.MathUtils.clamp(hair.volume ?? 1.0, 0.5, 1.6);
  const streakRatio = THREE.MathUtils.clamp(hair.streakRatio ?? 0.0, 0, 0.6);
  const curlCfg = CURL_PROFILES[hair.curlPreset] ?? CURL_PROFILES.hollywood;

  const rootCol = adjustColorForMangaOrSoft(new THREE.Color(hair.baseColor || '#3b271c'), style.look);
  const tipCol = adjustColorForMangaOrSoft(new THREE.Color(hair.tipColor || '#6b442a'), style.look);
  const streakCol = adjustColorForMangaOrSoft(new THREE.Color(hair.streakColor || '#8b5cf6'), style.look);
  const shadowRootCol = rootCol.clone().multiplyScalar(0.76);

  const createHairMaterial = (roughness = 0.36): THREE.Material => {
    if (isToonLook(style.look)) {
      return new THREE.MeshToonMaterial({
        vertexColors: true,
        gradientMap: getToonGradientTexture(style.shadeSteps)
      });
    }
    const sheenTint = tipCol.clone().lerp(new THREE.Color('#ffffff'), 0.38);
    return new THREE.MeshPhysicalMaterial({
      vertexColors: true,
      roughness: style.look === 'soft' ? Math.min(0.88, roughness + 0.25) : roughness,
      metalness: 0.04,
      sheen: 0.88,
      sheenRoughness: 0.26,
      sheenColor: sheenTint,
      clearcoat: style.look === 'soft' ? 0.04 : 0.16,
      clearcoatRoughness: 0.34
    });
  };

  // --------------------------------------------------------------------------
  // 1. Contoured Scalp Cap (spares front face below forehead hairline)
  // --------------------------------------------------------------------------
  const isBuzz = hair.style === 'buzz_cut';
  const isCrew = hair.style === 'crew_cut';
  const capExpand = isBuzz ? 1.018 : isCrew ? 1.028 : 1.035 + (volumeMult - 1) * 0.035;
  const capGeo = new THREE.SphereGeometry(1, 28, 20);
  const capPos = capGeo.attributes.position as THREE.BufferAttribute;
  const capColors = new Float32Array(capPos.count * 3);
  const cTmp = new THREE.Color();

  for (let i = 0; i < capPos.count; i++) {
    const ux = capPos.getX(i);
    const uy = capPos.getY(i);
    const uz = capPos.getZ(i);

    // Hairline contour: high on forehead (+Z), dips slightly at sideburns (+-X), low at nape (-Z)
    const frontFactor = Math.max(0, uz);
    const sideTemple = Math.max(0, Math.abs(ux) - 0.55) * (uz > -0.1 ? 1 : 0);
    const minUnitY = -0.52 + frontFactor * 0.94 - sideTemple * 0.22;

    let cy = uy;
    let rScale = capExpand;
    if (cy < minUnitY) {
      // Tuck under cranial surface cleanly behind hairline so zero scalp pokes onto forehead/eyes
      cy = minUnitY;
      rScale = 0.94;
    } else if (isCrew && uy > 0.35) {
      // Subtle flat-top/textured crown lift on crew cut
      cy += (uy - 0.35) * 0.16 * volumeMult;
    }

    capPos.setXYZ(
      i,
      ux * rx * rScale,
      centerY + cy * ry * rScale,
      centerZ + uz * rz * rScale
    );

    const crownT = THREE.MathUtils.clamp((uy + 0.4) / 1.4, 0, 1);
    cTmp.copy(shadowRootCol).lerp(rootCol, crownT * 0.85);
    if (isBuzz) {
      cTmp.lerp(tipCol, crownT * 0.35);
    }
    capColors[i * 3] = cTmp.r;
    capColors[i * 3 + 1] = cTmp.g;
    capColors[i * 3 + 2] = cTmp.b;
  }
  capGeo.setAttribute('color', new THREE.BufferAttribute(capColors, 3));
  capGeo.computeVertexNormals();

  const capMesh = new THREE.Mesh(capGeo, createHairMaterial(isBuzz ? 0.68 : 0.44));
  capMesh.name = 'humanoit_scalp_cap';
  capMesh.castShadow = true;
  capMesh.receiveShadow = true;
  attachOutlineIfNeeded(capMesh, style);
  group.add(capMesh);

  // --------------------------------------------------------------------------
  // 2. Assemble Style-Specific Lock Recipes (28 - 60 locks)
  // --------------------------------------------------------------------------
  const recipes: LockRecipe[] = [];
  const baseWidth = hh * 0.088 * THREE.MathUtils.lerp(0.85, 1.22, (volumeMult - 0.5) / 1.1);

  const pushRing = (
    count: number,
    azStart: number,
    azEnd: number,
    polar: number,
    lenH: number,
    opts: Partial<Omit<LockRecipe, 'azimuth' | 'polar' | 'arcLength'>> = {}
  ) => {
    for (let i = 0; i < count; i++) {
      const t = count === 1 ? 0.5 : i / (count - 1);
      const az = THREE.MathUtils.lerp(azStart, azEnd, t);
      const jitter = Math.sin(i * 12.9898 + polar * 78.233) * 0.04;
      recipes.push({
        azimuth: az + jitter,
        polar: polar + jitter * 0.4,
        arcLength: hh * lenH * lengthMult,
        width: opts.width ?? baseWidth,
        thicknessRatio: opts.thicknessRatio ?? 0.44,
        sweepTangential: opts.sweepTangential ?? 0,
        loft: (opts.loft ?? 0.24) * volumeMult,
        curlScale: opts.curlScale ?? 1.0
      });
    }
  };

  const hairStyle: HumanoitHairStyle = hair.style;

  if (hairStyle === 'buzz_cut') {
    // 52 micro-cropped directional crown & fade tufts
    pushRing(14, -Math.PI * 0.85, Math.PI * 0.85, 0.26, 0.14, {
      width: baseWidth * 0.46,
      thicknessRatio: 0.65,
      loft: 0.11,
      curlScale: 0.15
    });
    pushRing(20, -Math.PI * 0.92, Math.PI * 0.92, 0.52, 0.13, {
      width: baseWidth * 0.44,
      thicknessRatio: 0.65,
      loft: 0.09,
      curlScale: 0.12
    });
    pushRing(18, -Math.PI, -Math.PI * 0.36, 0.78, 0.11, {
      width: baseWidth * 0.40,
      thicknessRatio: 0.6,
      loft: 0.07,
      curlScale: 0.1
    });
    pushRing(6, Math.PI * 0.36, Math.PI * 0.95, 0.78, 0.11, {
      width: baseWidth * 0.40,
      thicknessRatio: 0.6,
      loft: 0.07,
      curlScale: 0.1
    });
  } else if (hairStyle === 'crew_cut') {
    // 46 textured short forward-swept crop locks (`short-cuts.js`)
    pushRing(9, -0.52, 0.52, 0.58, 0.34, {
      width: baseWidth * 0.68,
      loft: 0.24,
      sweepTangential: 0.14,
      curlScale: 0.25
    });
    pushRing(14, -Math.PI * 0.85, Math.PI * 0.85, 0.32, 0.32, {
      width: baseWidth * 0.72,
      loft: 0.26,
      sweepTangential: 0.1,
      curlScale: 0.28
    });
    pushRing(14, -Math.PI * 0.95, -0.68, 0.66, 0.24, {
      width: baseWidth * 0.62,
      loft: 0.15,
      curlScale: 0.18
    });
    pushRing(11, 0.68, Math.PI * 0.95, 0.66, 0.24, {
      width: baseWidth * 0.62,
      loft: 0.15,
      curlScale: 0.18
    });
  } else if (hairStyle === 'side_part') {
    // Classic side-parted swept quiff & tapered sides (38 locks)
    pushRing(8, -0.46, 0.58, 0.54, 0.62, {
      width: baseWidth * 0.88,
      loft: 0.34,
      sweepTangential: 0.55,
      curlScale: 0.38
    });
    pushRing(12, -Math.PI * 0.82, Math.PI * 0.82, 0.32, 0.68, {
      width: baseWidth * 0.92,
      loft: 0.30,
      sweepTangential: 0.34,
      curlScale: 0.45
    });
    pushRing(10, 0.62, Math.PI * 0.95, 0.68, 0.58, {
      width: baseWidth * 0.84,
      loft: 0.20,
      sweepTangential: 0.18,
      curlScale: 0.42
    });
    pushRing(10, -Math.PI * 0.95, -0.58, 0.68, 0.46, {
      width: baseWidth * 0.78,
      loft: 0.16,
      sweepTangential: -0.12,
      curlScale: 0.32
    });
  } else if (hairStyle === 'textured_bob') {
    // Chin/jaw-length contoured A-line bob with side-swept fringe (44 locks)
    pushRing(7, -0.42, 0.52, 0.52, 0.82, {
      width: baseWidth * 0.92,
      loft: 0.24,
      sweepTangential: 0.46,
      curlScale: 0.35
    });
    pushRing(15, 0.56, Math.PI * 1.44, 0.38, 1.12, {
      width: baseWidth * 1.04,
      loft: 0.28,
      curlScale: 0.55
    });
    pushRing(22, 0.52, Math.PI * 1.48, 0.68, 0.98, {
      width: baseWidth * 0.98,
      loft: 0.22,
      curlScale: 0.50
    });
  } else if (hairStyle === 'anime_locks') {
    // Sculpted anime bang clumps + long temple face-framing locks + layered crown spikes (42 locks)
    pushRing(7, -0.44, 0.44, 0.50, 0.76, {
      width: baseWidth * 0.96,
      thicknessRatio: 0.56,
      loft: 0.28,
      sweepTangential: 0.12,
      curlScale: 0.22
    });
    // Signature twin long temple framing side-locks
    for (const side of [1, -1]) {
      recipes.push({
        azimuth: side * 0.66,
        polar: 0.60,
        arcLength: hh * 1.62 * lengthMult,
        width: baseWidth * 1.08,
        thicknessRatio: 0.54,
        sweepTangential: -side * 0.08,
        loft: 0.24 * volumeMult,
        curlScale: 0.32
      });
      recipes.push({
        azimuth: side * 0.82,
        polar: 0.64,
        arcLength: hh * 1.46 * lengthMult,
        width: baseWidth * 0.98,
        thicknessRatio: 0.52,
        sweepTangential: -side * 0.05,
        loft: 0.26 * volumeMult,
        curlScale: 0.35
      });
    }
    pushRing(13, 0.68, Math.PI * 1.32, 0.28, 1.38, {
      width: baseWidth * 1.14,
      thicknessRatio: 0.55,
      loft: 0.38,
      curlScale: 0.45
    });
    pushRing(18, 0.88, Math.PI * 1.12, 0.66, 1.54, {
      width: baseWidth * 1.10,
      thicknessRatio: 0.52,
      loft: 0.30,
      curlScale: 0.52
    });
  } else if (hairStyle === 'high_ponytail') {
    // Sleek swept-back crown layers + high occipital hair tie + 28 cascading ponytail locks
    const tiePos = new THREE.Vector3(0, centerY + ry * 0.58, centerZ - rz * 1.06);

    // Sculpted ponytail elastic/satin cuff + metallic charm ring
    const tieMat = isToonLook(style.look)
      ? new THREE.MeshToonMaterial({
          color: streakCol,
          gradientMap: getToonGradientTexture(style.shadeSteps)
        })
      : new THREE.MeshStandardMaterial({
          color: streakCol,
          roughness: 0.32,
          metalness: 0.18
        });
    const tieTorus = new THREE.Mesh(
      new THREE.TorusGeometry(hh * 0.105, hh * 0.028, 10, 20),
      tieMat
    );
    tieTorus.position.copy(tiePos);
    tieTorus.rotation.x = Math.PI * 0.36;
    tieTorus.castShadow = true;
    tieTorus.receiveShadow = true;
    attachOutlineIfNeeded(tieTorus, style);
    group.add(tieTorus);

    // Twin sleek temple tendrils framing the cheekbones
    for (const side of [1, -1]) {
      recipes.push({
        azimuth: side * 0.58,
        polar: 0.58,
        arcLength: hh * 1.02 * lengthMult,
        width: baseWidth * 0.72,
        thicknessRatio: 0.48,
        sweepTangential: -side * 0.14,
        loft: 0.18 * volumeMult,
        curlScale: 0.65
      });
    }

    // Swept-back crown sleek surface locks converging toward tie
    pushRing(12, -Math.PI * 0.72, Math.PI * 0.72, 0.42, 0.62, {
      width: baseWidth * 0.88,
      loft: 0.16,
      curlScale: 0.18
    });

    // Cascading ponytail plume locks bursting from tiePos
    const tailCount = 28;
    for (let i = 0; i < tailCount; i++) {
      const ringT = i / tailCount;
      const phi = ringT * Math.PI * 2;
      const layer = i % 3; // 0 = inner core, 1 = mid plume, 2 = outer fountain
      const radial = hh * (0.028 + layer * 0.024);
      const origin = tiePos.clone().add(
        new THREE.Vector3(
          Math.cos(phi) * radial,
          Math.sin(phi) * radial * 0.85,
          -hh * 0.015
        )
      );
      const dir = new THREE.Vector3(
        Math.cos(phi) * (0.22 + layer * 0.14) * volumeMult,
        0.32 + Math.sin(phi) * 0.18 + layer * 0.08,
        -0.88 - layer * 0.08
      ).normalize();

      recipes.push({
        azimuth: Math.PI,
        polar: 0.5,
        arcLength: hh * (1.42 + layer * 0.18) * lengthMult,
        width: baseWidth * (0.86 + layer * 0.1),
        thicknessRatio: 0.52,
        sweepTangential: Math.sin(phi) * 0.08,
        loft: (0.28 + layer * 0.08) * volumeMult,
        curlScale: 1.0,
        customRoot: origin,
        customDir: dir
      });
    }
  } else if (hairStyle === 'ringlets') {
    // 50 defined helical spiral ringlets surrounding crown, temples, and nape
    pushRing(8, -0.46, 0.46, 0.50, 0.86, {
      width: baseWidth * 0.78,
      thicknessRatio: 0.76,
      loft: 0.28,
      sweepTangential: 0.24,
      curlScale: 0.85
    });
    pushRing(18, 0.48, Math.PI * 1.52, 0.34, 1.48, {
      width: baseWidth * 0.86,
      thicknessRatio: 0.82,
      loft: 0.34,
      curlScale: 1.22
    });
    pushRing(24, 0.52, Math.PI * 1.48, 0.68, 1.42, {
      width: baseWidth * 0.84,
      thicknessRatio: 0.80,
      loft: 0.28,
      curlScale: 1.18
    });
  } else if (hairStyle === 'hollywood_curls') {
    // Deep glamorous side part + 44 synchronized retro S-wave tumbling locks
    pushRing(8, -0.35, 0.65, 0.50, 1.22, {
      width: baseWidth * 1.06,
      thicknessRatio: 0.42,
      loft: 0.34,
      sweepTangential: 0.58,
      curlScale: 0.92
    });
    pushRing(16, 0.52, Math.PI * 1.48, 0.34, 1.66, {
      width: baseWidth * 1.12,
      thicknessRatio: 0.44,
      loft: 0.34,
      sweepTangential: 0.16,
      curlScale: 1.08
    });
    pushRing(20, 0.56, Math.PI * 1.44, 0.68, 1.58, {
      width: baseWidth * 1.08,
      thicknessRatio: 0.44,
      loft: 0.26,
      curlScale: 1.05
    });
  } else {
    // 'layered_waves' (default signature Humanoit wavy shoulder-length groom, 44 locks)
    pushRing(8, -0.44, 0.54, 0.52, 1.05, {
      width: baseWidth * 0.96,
      thicknessRatio: 0.45,
      loft: 0.28,
      sweepTangential: 0.44,
      curlScale: 0.68
    });
    pushRing(16, 0.50, Math.PI * 1.50, 0.34, 1.56, {
      width: baseWidth * 1.06,
      thicknessRatio: 0.46,
      loft: 0.32,
      curlScale: 0.95
    });
    pushRing(20, 0.54, Math.PI * 1.46, 0.68, 1.48, {
      width: baseWidth * 1.02,
      thicknessRatio: 0.46,
      loft: 0.24,
      curlScale: 0.92
    });
  }

  // --------------------------------------------------------------------------
  // 3. Build Merged Tapered Ribbon-Tube Geometry for All Sculpted Hair Locks
  // --------------------------------------------------------------------------
  const radialSegs = 6;
  const tubularSegs = isBuzz ? 6 : isCrew ? 9 : 16;

  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  let vertexOffset = 0;

  const gravityDir = new THREE.Vector3(0, -1, 0);
  const upWorld = new THREE.Vector3(0, 1, 0);

  for (let lockIdx = 0; lockIdx < recipes.length; lockIdx++) {
    const rec = recipes[lockIdx];
    const sinP = Math.sin(rec.polar);
    const cosP = Math.cos(rec.polar);
    const sinA = Math.sin(rec.azimuth);
    const cosA = Math.cos(rec.azimuth);

    // Surface normal on unit sphere
    const surfDir = rec.customDir
      ? rec.customDir.clone()
      : new THREE.Vector3(sinP * sinA, cosP, sinP * cosA).normalize();

    const rootPos = rec.customRoot
      ? rec.customRoot.clone()
      : new THREE.Vector3(
          rx * 0.99 * sinP * sinA,
          centerY + ry * 0.99 * cosP,
          centerZ + rz * 0.99 * sinP * cosA
        );

    // Horizontal tangent around cranium (+azimuth direction) & downward meridian tangent
    const azTangent = new THREE.Vector3(cosA, 0, -sinA).normalize();
    const downMeridian = new THREE.Vector3(cosP * sinA, -Math.max(0.28, sinP), cosP * cosA).normalize();
    // Scalp-hugging launch vector: flows outward-and-downward along skull instead of shooting upward
    const launchDir = downMeridian
      .clone()
      .multiplyScalar(isBuzz || isCrew ? 0.35 : 0.92)
      .addScaledVector(surfDir, isBuzz || isCrew ? 0.65 : 0.22 + rec.loft * 0.42)
      .addScaledVector(azTangent, rec.sweepTangential * 0.72)
      .addScaledVector(gravityDir, isBuzz || isCrew ? 0.08 : 0.42)
      .normalize();

    // Deterministic golden-ratio phase & streak assignment
    const lockHash = (lockIdx * 0.618033988749895) % 1;
    const isStreakLock = streakRatio > 0.001 && lockHash < streakRatio;
    const phase = lockHash * Math.PI * 2 * curlCfg.phaseJitter + (hairStyle === 'hollywood_curls' ? rec.azimuth * 0.6 : 0);

    const effectiveTurns =
      (hairStyle === 'ringlets' ? Math.max(curlCfg.turns, 3.4) : curlCfg.turns) * rec.curlScale;
    const effectiveAmp =
      hh * 0.092 * curlCfg.amplitude * rec.curlScale * THREE.MathUtils.lerp(0.8, 1.2, (volumeMult - 0.5) / 1.1);

    // Sample backbone control points for CatmullRomCurve3
    const ctrlCount = isBuzz ? 4 : 8;
    const ctrlPts: THREE.Vector3[] = [rootPos.clone()];
    const curPos = rootPos.clone();
    const stepLen = rec.arcLength / (ctrlCount - 1);

    // Orthonormal curl basis perpendicular to primary drape direction
    const curlAxisA = azTangent.clone();
    const curlAxisB = new THREE.Vector3().crossVectors(surfDir, curlAxisA).normalize();

    for (let sIdx = 1; sIdx < ctrlCount; sIdx++) {
      const t = sIdx / (ctrlCount - 1);
      // Smooth gravity bend: flows cleanly downward along head & shoulders
      const gravityWeight = isBuzz || isCrew ? t * 0.35 : 0.48 + Math.pow(t, 0.72) * 1.95;
      const backDrift = rec.customRoot ? -0.16 * (1 - t) : Math.cos(rec.azimuth) < 0.2 ? -0.09 : 0.01;

      const stepDir = launchDir
        .clone()
        .multiplyScalar(Math.max(0.10, 0.92 - t * 0.68))
        .addScaledVector(gravityDir, gravityWeight)
        .add(new THREE.Vector3(0, 0, backDrift))
        .normalize();

      curPos.addScaledVector(stepDir, stepLen);

      const pt = curPos.clone();

      // Helical GroomLab curl displacement (`lock-curl.js`)
      if (t > curlCfg.onset && effectiveAmp > 1e-4) {
        const u = (t - curlCfg.onset) / Math.max(0.05, 1 - curlCfg.onset);
        const env = Math.sin(Math.min(1, u * 1.35) * Math.PI * 0.5) * (1 - 0.18 * u * u);
        const theta = u * effectiveTurns * Math.PI * 2 + phase;
        const offA = Math.cos(theta) * effectiveAmp * env;
        const offB = Math.sin(theta) * effectiveAmp * curlCfg.flatten * env;
        pt.addScaledVector(curlAxisA, offA);
        pt.addScaledVector(curlAxisB, offB);
      }

      // Outward/inward blowout tip flick
      if (curlCfg.tipFlick > 0.2 && t > 0.68 && !isBuzz && !isCrew) {
        const flickT = (t - 0.68) / 0.32;
        const flickSign = hairStyle === 'textured_bob' ? -1 : 1;
        pt.addScaledVector(surfDir, flickSign * flickT * flickT * hh * 0.055 * curlCfg.tipFlick);
      }

      // Collision repulsion against skull, forehead, face, and neck
      const clearance = hh * (0.018 + Math.min(0.032, t * 0.03));
      pushOutsideHeadCollider(pt, rx, ry, rz, centerY, centerZ, clearance);

      ctrlPts.push(pt);
    }

    const curve = new THREE.CatmullRomCurve3(ctrlPts, false, 'centripetal', 0.5);
    const sampledPts = curve.getSpacedPoints(tubularSegs);

    // Parallel-transport ribbon frames along sampledPts so locks never twist-snap!
    let prevT = sampledPts[1].clone().sub(sampledPts[0]).normalize();
    if (prevT.lengthSq() < 1e-8) prevT.set(0, -1, 0);

    // Align ribbon flat face tangent to skull surface at the root
    const rootOutward = rootPos
      .clone()
      .sub(new THREE.Vector3(0, centerY, centerZ))
      .normalize();
    if (rootOutward.lengthSq() < 1e-6) rootOutward.copy(upWorld);
    let normalVec = rootOutward
      .clone()
      .addScaledVector(prevT, -rootOutward.dot(prevT))
      .normalize();
    if (normalVec.lengthSq() < 1e-6) {
      normalVec = new THREE.Vector3().crossVectors(prevT, azTangent).normalize();
    }
    if (normalVec.lengthSq() < 1e-6) {
      normalVec.set(0, 0, 1);
    }
    let binormalVec = new THREE.Vector3().crossVectors(prevT, normalVec).normalize();

    const rotQ = new THREE.Quaternion();

    for (let ringIdx = 0; ringIdx <= tubularSegs; ringIdx++) {
      const t = ringIdx / tubularSegs;
      const center = sampledPts[ringIdx];

      let curT: THREE.Vector3;
      if (ringIdx < tubularSegs) {
        curT = sampledPts[ringIdx + 1].clone().sub(center).normalize();
      } else {
        curT = center.clone().sub(sampledPts[ringIdx - 1]).normalize();
      }
      if (curT.lengthSq() < 1e-8) curT = prevT.clone();

      if (ringIdx > 0) {
        rotQ.setFromUnitVectors(prevT, curT);
        normalVec.applyQuaternion(rotQ).normalize();
        binormalVec.crossVectors(curT, normalVec).normalize();
        prevT.copy(curT);
      }

      // Root-to-mid swell -> fine pointed tip taper profile
      const rootRamp = THREE.MathUtils.clamp(t / 0.14, 0.52, 1.0);
      const midSwell = 1.0 + Math.sin(t * Math.PI) * 0.22 * volumeMult;
      const tipTaper = Math.pow(Math.max(0, 1 - t), 0.72);
      const wRadius = Math.max(0.00025, rec.width * 0.5 * rootRamp * midSwell * tipTaper);
      const hRadius = Math.max(0.00018, wRadius * rec.thicknessRatio);

      // Smooth root -> tip (or root -> streak) vertex color gradient
      const rootBlend = THREE.MathUtils.clamp(t * 1.25, 0, 1);
      if (isStreakLock) {
        const streakMask = THREE.MathUtils.smoothstep(t, 0.08, 0.48);
        cTmp.copy(shadowRootCol).lerp(rootCol, Math.min(1, t * 2.2)).lerp(streakCol, streakMask);
      } else {
        cTmp.copy(shadowRootCol).lerp(rootCol, Math.min(1, t * 2.6)).lerp(tipCol, rootBlend * 0.92);
      }

      for (let rIdx = 0; rIdx < radialSegs; rIdx++) {
        const phi = (rIdx / radialSegs) * Math.PI * 2;
        const cosPhi = Math.cos(phi);
        const sinPhi = Math.sin(phi);
        // Subtle diamond/crowned lock ridge on outer dorsal face (sinPhi > 0)
        const ridgeBoost = sinPhi > 0 ? 1.0 + 0.22 * Math.pow(sinPhi, 2) : 0.86;

        const vx = center.x + binormalVec.x * cosPhi * wRadius + normalVec.x * sinPhi * hRadius * ridgeBoost;
        const vy = center.y + binormalVec.y * cosPhi * wRadius + normalVec.y * sinPhi * hRadius * ridgeBoost;
        const vz = center.z + binormalVec.z * cosPhi * wRadius + normalVec.z * sinPhi * hRadius * ridgeBoost;

        positions.push(vx, vy, vz);
        // Slight highlight brightening on outer dorsal ridge vertices
        const highlight = sinPhi > 0 ? 1 + 0.08 * sinPhi : 0.94;
        colors.push(
          Math.min(1, cTmp.r * highlight),
          Math.min(1, cTmp.g * highlight),
          Math.min(1, cTmp.b * highlight)
        );
      }
    }

    // Stitch triangle strip rings along this lock
    for (let ringIdx = 0; ringIdx < tubularSegs; ringIdx++) {
      const rowA = vertexOffset + ringIdx * radialSegs;
      const rowB = vertexOffset + (ringIdx + 1) * radialSegs;
      for (let rIdx = 0; rIdx < radialSegs; rIdx++) {
        const nextR = (rIdx + 1) % radialSegs;
        const a0 = rowA + rIdx;
        const a1 = rowA + nextR;
        const b0 = rowB + rIdx;
        const b1 = rowB + nextR;
        indices.push(a0, b0, a1);
        indices.push(a1, b0, b1);
      }
    }

    // Cap root ring cleanly
    const rootCenterIdx = vertexOffset;
    for (let rIdx = 1; rIdx < radialSegs - 1; rIdx++) {
      indices.push(rootCenterIdx, rootCenterIdx + rIdx, rootCenterIdx + rIdx + 1);
    }

    vertexOffset += (tubularSegs + 1) * radialSegs;
  }

  if (positions.length > 0) {
    const locksGeo = new THREE.BufferGeometry();
    locksGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    locksGeo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    locksGeo.setIndex(indices);
    locksGeo.computeVertexNormals();

    const locksMesh = new THREE.Mesh(locksGeo, createHairMaterial(0.34));
    locksMesh.name = 'humanoit_hair_locks';
    locksMesh.castShadow = true;
    locksMesh.receiveShadow = true;
    attachOutlineIfNeeded(locksMesh, style);
    group.add(locksMesh);
  }

  return group;
}

// ============================================================================
// C. PATTERN-BASED DRAPED GARMENTS & 2D SEWING PATTERN PREVIEW
// ============================================================================

type FabricWeave = HumanoitSpec['garment']['fabricWeave'];

const fabricWeaveTextureCache = new Map<FabricWeave, THREE.DataTexture>();

/**
 * Generates a cached procedural micro-weave bump/roughness `THREE.DataTexture`
 * for `'wool_knit'`, `'twill'`, `'silk_satin'`, `'cotton'`, and `'denim'`.
 */
export function getHumanoitFabricWeaveTexture(weave: FabricWeave): THREE.DataTexture {
  const cached = fabricWeaveTextureCache.get(weave);
  if (cached) return cached;

  const size = 64;
  const data = new Uint8Array(size * size * 4);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let hVal = 128;
      if (weave === 'wool_knit') {
        // V-shaped stockinette knit stitch columns + horizontal purl ridges
        const colPhase = (x % 8) / 8;
        const vOffset = Math.abs(colPhase - 0.5) * 6;
        const stitchWave = Math.sin(((y + vOffset) / 6) * Math.PI * 2);
        const ribCol = Math.sin((colPhase * Math.PI * 2));
        hVal = Math.round(128 + stitchWave * 54 + ribCol * 36);
      } else if (weave === 'twill') {
        // Crisp 45-degree 2/2 diagonal twill wales
        const diag = (x + y) % 6;
        const wale = diag < 3 ? 168 : 92;
        const microThread = ((x * 3 + y) % 2) * 14;
        hVal = wale + microThread - 7;
      } else if (weave === 'silk_satin') {
        // Lustrous long-float satin warp filaments
        const warp = Math.sin((x / size) * Math.PI * 16) * 14;
        const weft = ((y + x * 2) % 5 === 0 ? -12 : 4);
        hVal = Math.round(134 + warp + weft);
      } else if (weave === 'denim') {
        // Pronounced 3x1 diagonal warp/weft denim slub weave
        const diag = (x + y * 2) % 7;
        const slub = Math.sin(y * 0.43 + x * 0.11) * 22;
        hVal = Math.round((diag < 4 ? 166 : 86) + slub);
      } else {
        // 'cotton' balanced 1x1 plain basket micro-weave
        const over = (Math.floor(x / 2) + Math.floor(y / 2)) % 2 === 0;
        const dome = Math.sin(((x % 2) + 0.5) * Math.PI * 0.5) * Math.sin(((y % 2) + 0.5) * Math.PI * 0.5);
        hVal = Math.round((over ? 148 : 106) + dome * 16);
      }

      const clamped = Math.max(0, Math.min(255, hVal));
      const idx = (y * size + x) * 4;
      data[idx] = clamped;
      data[idx + 1] = clamped;
      data[idx + 2] = clamped;
      data[idx + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(7, 7);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;

  fabricWeaveTextureCache.set(weave, tex);
  return tex;
}

const WEAVE_PBR_PARAMS: Record<
  FabricWeave,
  { roughness: number; bumpScale: number; sheen: number; sheenRoughness: number; metalness: number }
> = {
  wool_knit: { roughness: 0.86, bumpScale: 0.0085, sheen: 0.65, sheenRoughness: 0.78, metalness: 0.02 },
  twill: { roughness: 0.68, bumpScale: 0.0045, sheen: 0.42, sheenRoughness: 0.55, metalness: 0.03 },
  silk_satin: { roughness: 0.28, bumpScale: 0.0016, sheen: 0.92, sheenRoughness: 0.22, metalness: 0.08 },
  cotton: { roughness: 0.76, bumpScale: 0.0036, sheen: 0.35, sheenRoughness: 0.68, metalness: 0.02 },
  denim: { roughness: 0.82, bumpScale: 0.0065, sheen: 0.30, sheenRoughness: 0.72, metalness: 0.03 }
};

function createGarmentMaterial(
  hex: string,
  weave: FabricWeave,
  style: StyleConfig,
  opts: { doubleSide?: boolean; repeatU?: number; repeatV?: number } = {}
): THREE.Material {
  const baseCol = adjustColorForMangaOrSoft(new THREE.Color(hex), style.look);
  const side = opts.doubleSide ? THREE.DoubleSide : THREE.FrontSide;

  if (isToonLook(style.look)) {
    return new THREE.MeshToonMaterial({
      color: baseCol,
      gradientMap: getToonGradientTexture(style.shadeSteps),
      side
    });
  }

  const pbr = WEAVE_PBR_PARAMS[weave] ?? WEAVE_PBR_PARAMS.wool_knit;
  const tex = getHumanoitFabricWeaveTexture(weave);

  const sheenCol = baseCol.clone().lerp(new THREE.Color('#ffffff'), 0.32);
  return new THREE.MeshPhysicalMaterial({
    color: baseCol,
    roughness: style.look === 'soft' ? Math.min(0.94, pbr.roughness + 0.14) : pbr.roughness,
    metalness: pbr.metalness,
    bumpMap: tex,
    bumpScale: pbr.bumpScale,
    sheen: pbr.sheen,
    sheenRoughness: pbr.sheenRoughness,
    sheenColor: sheenCol,
    side
  });
}

/**
 * Builds a parametric elliptical draped tube/shell with custom radial cross-section profile,
 * front/back asymmetry (`frontBiasZ`), knit/pleat radial modulation, and clean UVs.
 */
function buildDrapedShellGeometry(opts: {
  radialSegs: number;
  heightSegs: number;
  yMin: number;
  yMax: number;
  sampleProfile: (
    v: number,
    theta: number
  ) => { rx: number; rz: number; centerZ?: number; radialOffset?: number; tangentOffset?: number; yOffset?: number };
}): THREE.BufferGeometry {
  const { radialSegs, heightSegs, yMin, yMax, sampleProfile } = opts;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iy = 0; iy <= heightSegs; iy++) {
    const v = iy / heightSegs; // 0 = bottom (yMin), 1 = top (yMax)
    const baseY = THREE.MathUtils.lerp(yMin, yMax, v);

    for (let ix = 0; ix <= radialSegs; ix++) {
      const u = ix / radialSegs;
      const theta = u * Math.PI * 2; // 0 = +Z front, +PI/2 = +X left, PI = -Z back
      const sinT = Math.sin(theta);
      const cosT = Math.cos(theta);

      const p = sampleProfile(v, theta);
      const rOff = p.radialOffset ?? 0;
      const tOff = p.tangentOffset ?? 0;
      const cz = p.centerZ ?? 0;
      const dy = p.yOffset ?? 0;

      // Point on ellipse + radial normal offset + tangential pleat cant
      const x = (p.rx + rOff) * sinT + tOff * cosT;
      const z = cz + (p.rz + rOff) * cosT - tOff * sinT;
      const y = baseY + dy;

      positions.push(x, y, z);
      uvs.push(u * 3, v * 2);
    }
  }

  const stride = radialSegs + 1;
  for (let iy = 0; iy < heightSegs; iy++) {
    for (let ix = 0; ix < radialSegs; ix++) {
      const a = iy * stride + ix;
      const b = a + 1;
      const c = (iy + 1) * stride + ix;
      const d = c + 1;
      indices.push(a, b, c);
      indices.push(b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

interface DerivedGarmentFit {
  scale: number;
  chestWidth: number;
  chestDepth: number;
  waistWidth: number;
  hipWidth: number;
  torsoLength: number;
  thighRadius: number;
  shinRadius: number;
  thighLen: number;
  shinLen: number;
  neckRadius: number;
  shoulderSpan: number;
}

function resolveGarmentFit(
  anchors: GearAnchorSet,
  measurementsOrScale?: Partial<BodyMeasurements> | number
): DerivedGarmentFit {
  const bp = anchors.bodyProfile;
  const meas = typeof measurementsOrScale === 'object' && measurementsOrScale !== null ? measurementsOrScale : undefined;
  const explicitScale =
    typeof measurementsOrScale === 'number'
      ? measurementsOrScale
      : meas?.heightM
        ? meas.heightM / 1.75
        : undefined;

  const scale = bp?.scale ?? explicitScale ?? 1.0;
  const shoulderSpan = bp?.shoulderSpan ?? (meas?.shoulderWidthM ? meas.shoulderWidthM * 0.84 : 0.38 * scale);
  const chestFromMeas = meas?.chestM ? meas.chestM / Math.PI : 0;
  const waistFromMeas = meas?.waistM ? meas.waistM / Math.PI : 0;
  const hipFromMeas = meas?.hipsM ? meas.hipsM / Math.PI : 0;

  // Generous skin-clearance floors guarantee zero skin clipping across Male, Female, GNM & Procedural bodies
  const chestWidth = Math.max(0.335 * scale, bp?.chestWidth ?? 0.335 * scale, chestFromMeas * 1.04);
  const chestDepth = Math.max(0.265 * scale, bp?.chestDepth ?? 0.255 * scale, chestFromMeas * 0.82);
  const hipWidth = Math.max(0.345 * scale, bp?.hipWidth ?? 0.34 * scale, hipFromMeas * 1.06);
  const waistWidth = Math.max(0.285 * scale, Math.min(chestWidth * 0.92, waistFromMeas > 0 ? waistFromMeas * 1.06 : chestWidth * 0.84));
  const torsoLength = bp?.torsoHeight ?? 0.50 * scale;
  const thighLen = bp?.thighLen ?? 0.41 * scale;
  const shinLen = bp?.shinLen ?? 0.40 * scale;
  const thighRadius = Math.max(0.112 * scale, hipWidth * 0.31);
  const shinRadius = Math.max(0.084 * scale, thighRadius * 0.76);
  const neckRadius = Math.max(0.064 * scale, (bp?.headRadius ?? 0.108 * scale) * 0.60);

  return {
    scale,
    chestWidth,
    chestDepth,
    waistWidth,
    hipWidth,
    torsoLength,
    thighRadius,
    shinRadius,
    thighLen,
    shinLen,
    neckRadius,
    shoulderSpan
  };
}

/**
 * Builds and mounts Humanoit's parametric 3D pattern-draped garments & accessories
 * onto `GearAnchorSet` (`chest`, `hips`, `shoulderL/R`, `thighL/R`, `kneeL/R`, `head`)
 * with full shadow casting/receiving and zero skin clipping.
 */
export function attachHumanoitGarments(
  anchors: GearAnchorSet,
  garment: HumanoitSpec['garment'],
  style: StyleConfig,
  measurementsOrScale?: Partial<BodyMeasurements> | number,
  isExternalGlbArg?: boolean
): THREE.Group[] {
  const mountedGroups: THREE.Group[] = [];
  if (!garment) return mountedGroups;

  const isExternal = isExternalGlbArg ?? Boolean(anchors.bodyProfile);
  const fit = resolveGarmentFit(anchors, measurementsOrScale);
  const s = fit.scale;

  const topHex = garment.topColor || '#1e293b';
  const bottomHex = garment.bottomColor || '#334155';
  const accentHex = garment.accentColor || '#38bdf8';
  const weave = garment.fabricWeave || 'wool_knit';

  const registerGroup = (parent: THREE.Object3D | undefined, g: THREE.Group) => {
    if (!parent) return;
    g.userData.isHumanoitGarment = true;
    g.userData.isGearGroup = true;
    parent.add(g);
    mountedGroups.push(g);
  };

  const makeFabricMesh = (
    geo: THREE.BufferGeometry,
    colorHex: string,
    fabricOverride?: FabricWeave,
    doubleSide = true
  ): THREE.Mesh => {
    const mat = createGarmentMaterial(colorHex, fabricOverride ?? weave, style, { doubleSide });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    if (!doubleSide) {
      attachOutlineIfNeeded(mesh, style);
    }
    return mesh;
  };

  // Vertical chest anchor offset: external GLB `anchors.chest` is centered on upper spine,
  // whereas procedural humanoid `bones.chest` pivots from lower ribcage (`+0.145 * s`).
  const chestYBase = isExternal ? -0.015 * s : 0.145 * s;
  const chestRx = fit.chestWidth * 0.495;
  const chestRz = fit.chestDepth * 0.525;
  const waistRx = fit.waistWidth * 0.49;
  const waistRz = fit.chestDepth * 0.465;

  // ==========================================================================
  // 1. TOP GARMENTS (`foldover_sweater`, `tailored_jacket`, `fitted_crop`, `draped_tunic`)
  // ==========================================================================
  if (garment.top !== 'none' && anchors.chest) {
    const topGroup = new THREE.Group();
    topGroup.name = `humanoit_top_${garment.top}`;

    if (garment.top === 'foldover_sweater') {
      // Tailored ribbed knit sweater bodice with horizontal & vertical rib modulation + hem cuff
      const bodiceGeo = buildDrapedShellGeometry({
        radialSegs: 44,
        heightSegs: 26,
        yMin: chestYBase - 0.195 * s,
        yMax: chestYBase + 0.150 * s,
        sampleProfile: (v, theta) => {
          // v=0: ribbed waist cuff, v=0.62: full bust/chest, v=1.0: boat-neck foldover collar
          const cuffPinch = v < 0.14 ? THREE.MathUtils.lerp(0.94, 1.0, v / 0.14) : 1.0;
          const topTaper = v > 0.78 ? THREE.MathUtils.lerp(1.0, 0.90, (v - 0.78) / 0.22) : 1.0;
          const bustSwell = Math.sin(Math.min(1, v * 1.12) * Math.PI * 0.78);
          const rx = THREE.MathUtils.lerp(waistRx, chestRx * 1.02, bustSwell) * cuffPinch * topTaper;
          const rz = THREE.MathUtils.lerp(waistRz, chestRz * 1.03, bustSwell) * cuffPinch * topTaper;
          const ribCols = Math.cos(theta * 24) * 0.0024 * s * (v < 0.14 ? 1.5 : 0.8);
          const knitRows = Math.sin(v * Math.PI * 22) * 0.0015 * s;
          const bustForward = Math.max(0, Math.cos(theta)) * Math.sin(v * Math.PI) * 0.009 * s;
          return {
            rx,
            rz,
            centerZ: 0.004 * s + bustForward * 0.45,
            radialOffset: ribCols + knitRows + bustForward * 0.45
          };
        }
      });
      topGroup.add(makeFabricMesh(bodiceGeo, topHex, weave, true));

      // Fitted boat-neck foldover knit collar hugging the upper chest & clavicles
      const collarGeo = buildDrapedShellGeometry({
        radialSegs: 44,
        heightSegs: 12,
        yMin: chestYBase + 0.095 * s,
        yMax: chestYBase + 0.168 * s,
        sampleProfile: (v, theta) => {
          const puff = Math.sin(v * Math.PI) * 0.013 * s;
          const topInward = v > 0.65 ? THREE.MathUtils.lerp(1.0, 0.82, (v - 0.65) / 0.35) : 1.0;
          const shoulderFlare = Math.pow(Math.abs(Math.sin(theta)), 1.6) * 0.016 * s;
          const frontDip = -Math.cos(theta) * 0.010 * s;
          const rib = Math.cos(theta * 28) * 0.0022 * s;
          return {
            rx: (chestRx * 0.94 + shoulderFlare + puff) * topInward,
            rz: (chestRz * 0.90 + puff) * topInward,
            centerZ: 0.004 * s,
            radialOffset: rib,
            yOffset: frontDip
          };
        }
      });
      topGroup.add(makeFabricMesh(collarGeo, topHex, 'wool_knit', true));

      // Ribbed bottom waist hem accent trim band
      const hemGeo = new THREE.TorusGeometry(waistRx * 0.95, 0.0095 * s, 8, 36);
      const hemMesh = makeFabricMesh(hemGeo, accentHex, 'wool_knit', false);
      hemMesh.rotation.x = Math.PI / 2;
      hemMesh.scale.set(1.0, waistRz / Math.max(1e-4, waistRx), 1.0);
      hemMesh.position.set(0, chestYBase - 0.192 * s, 0.004 * s);
      topGroup.add(hemMesh);
    } else if (garment.top === 'tailored_jacket') {
      // Structured tailored lapel jacket with waist suppression & crisp peplum flare
      const jacketGeo = buildDrapedShellGeometry({
        radialSegs: 44,
        heightSegs: 26,
        yMin: chestYBase - 0.225 * s,
        yMax: chestYBase + 0.172 * s,
        sampleProfile: (v, theta) => {
          // v=0: lower hip flare, v=0.35: tailored waist nip, v=0.78: structured chest, v=1: collar
          const waistNip = 1.0 - 0.10 * Math.exp(-Math.pow((v - 0.34) / 0.22, 2));
          const baseRx = THREE.MathUtils.lerp(waistRx * 1.12, chestRx * 1.11, Math.pow(v, 0.65)) * waistNip;
          const baseRz = THREE.MathUtils.lerp(waistRz * 1.10, chestRz * 1.10, Math.pow(v, 0.65)) * waistNip;
          // V-neck lapel opening carve-in at upper front
          const frontSeam = v > 0.56 && Math.abs(theta) < 0.32 ? -0.006 * s : 0;
          return {
            rx: baseRx,
            rz: baseRz,
            centerZ: 0.006 * s,
            radialOffset: frontSeam
          };
        }
      });
      topGroup.add(makeFabricMesh(jacketGeo, topHex, weave, true));

      // Notched V-lapels + upright tailored collar band
      const collarStandGeo = new THREE.TorusGeometry(fit.neckRadius * 1.42, 0.016 * s, 8, 28, Math.PI * 1.45);
      const collarStand = makeFabricMesh(collarStandGeo, accentHex, 'twill', false);
      collarStand.rotation.x = Math.PI / 2;
      collarStand.rotation.z = Math.PI * 0.775;
      collarStand.position.set(0, chestYBase + 0.168 * s, 0.0);
      topGroup.add(collarStand);

      for (const side of [1, -1]) {
        const lapelGeo = new THREE.BoxGeometry(0.046 * s, 0.165 * s, 0.012 * s);
        const lapel = makeFabricMesh(lapelGeo, accentHex, 'silk_satin', false);
        lapel.position.set(side * 0.044 * s, chestYBase + 0.082 * s, chestRz * 1.10 + 0.008 * s);
        lapel.rotation.z = -side * 0.24;
        lapel.rotation.x = -0.10;
        topGroup.add(lapel);

        // Tailored welt pocket trim
        const pocketGeo = new THREE.BoxGeometry(0.058 * s, 0.012 * s, 0.010 * s);
        const pocket = makeFabricMesh(pocketGeo, accentHex, weave, false);
        pocket.position.set(side * 0.086 * s, chestYBase - 0.125 * s, waistRz * 1.02 + 0.010 * s);
        pocket.rotation.y = side * 0.34;
        topGroup.add(pocket);
      }

      // Metallic front placket buttons
      const buttonMat = isToonLook(style.look)
        ? new THREE.MeshToonMaterial({
            color: new THREE.Color('#e2e8f0'),
            gradientMap: getToonGradientTexture(style.shadeSteps)
          })
        : new THREE.MeshStandardMaterial({
            color: new THREE.Color('#e2e8f0'),
            metalness: 0.88,
            roughness: 0.22
          });
      const btnGeo = new THREE.CylinderGeometry(0.0075 * s, 0.0075 * s, 0.005 * s, 12);
      for (let b = 0; b < 3; b++) {
        const btn = new THREE.Mesh(btnGeo, buttonMat);
        btn.rotation.x = Math.PI / 2;
        btn.position.set(0.006 * s, chestYBase - (0.01 + b * 0.058) * s, waistRz * 1.07 + 0.012 * s);
        btn.castShadow = true;
        topGroup.add(btn);
      }
    } else if (garment.top === 'fitted_crop') {
      // Athletic contoured crop top hugging chest to upper ribcage + contrasting underbust band
      const cropGeo = buildDrapedShellGeometry({
        radialSegs: 40,
        heightSegs: 18,
        yMin: chestYBase - 0.038 * s,
        yMax: chestYBase + 0.156 * s,
        sampleProfile: (v, theta) => {
          const bustContour = Math.sin(v * Math.PI * 0.88);
          const rx = THREE.MathUtils.lerp(waistRx * 0.99, chestRx * 1.04, bustContour);
          const rz = THREE.MathUtils.lerp(waistRz * 0.99, chestRz * 1.06, bustContour);
          // Scoop front & athletic racerback dip at neckline
          const scoopDip = v > 0.72 ? -Math.pow((v - 0.72) / 0.28, 1.4) * Math.abs(Math.cos(theta)) * 0.028 * s : 0;
          const bustForward = Math.max(0, Math.cos(theta)) * bustContour * 0.012 * s;
          return {
            rx,
            rz,
            centerZ: 0.006 * s + bustForward * 0.5,
            radialOffset: bustForward * 0.5,
            yOffset: scoopDip
          };
        }
      });
      topGroup.add(makeFabricMesh(cropGeo, topHex, weave, true));

      // Contrasting elastic underbust hem band
      const bandGeo = buildDrapedShellGeometry({
        radialSegs: 40,
        heightSegs: 4,
        yMin: chestYBase - 0.062 * s,
        yMax: chestYBase - 0.036 * s,
        sampleProfile: () => ({
          rx: waistRx * 0.995,
          rz: waistRz * 0.995,
          centerZ: 0.006 * s
        })
      });
      topGroup.add(makeFabricMesh(bandGeo, accentHex, weave, true));
    } else if (garment.top === 'draped_tunic') {
      // Belted pleated fabric tunic with vertical sinusoidal drape folds & cinched waist sash
      const tunicGeo = buildDrapedShellGeometry({
        radialSegs: 48,
        heightSegs: 28,
        yMin: chestYBase - 0.255 * s,
        yMax: chestYBase + 0.168 * s,
        sampleProfile: (v, theta) => {
          // Cinched at waist (v ~ 0.34), flaring gracefully into pleated tunic skirt below & draped bodice above
          const cinch = 1.0 - 0.12 * Math.exp(-Math.pow((v - 0.34) / 0.14, 2));
          const lowerFlare = v < 0.34 ? (0.34 - v) * 0.22 * s : 0;
          const rx = (THREE.MathUtils.lerp(waistRx * 1.08, chestRx * 1.07, Math.min(1, v * 1.25)) + lowerFlare) * cinch;
          const rz = (THREE.MathUtils.lerp(waistRz * 1.08, chestRz * 1.07, Math.min(1, v * 1.25)) + lowerFlare * 0.9) * cinch;
          // Soft vertical pleated drape folds blooming away from the waist sash
          const foldAmp = (0.003 + Math.abs(v - 0.34) * 0.016) * s;
          const folds = Math.sin(theta * 14) * foldAmp;
          return {
            rx,
            rz,
            centerZ: 0.006 * s,
            radialOffset: folds
          };
        }
      });
      topGroup.add(makeFabricMesh(tunicGeo, topHex, weave, true));

      // Cinched waist sash belt + metallic clasp
      const sashY = chestYBase - 0.112 * s;
      const sashGeo = buildDrapedShellGeometry({
        radialSegs: 40,
        heightSegs: 5,
        yMin: sashY - 0.024 * s,
        yMax: sashY + 0.024 * s,
        sampleProfile: (v) => ({
          rx: waistRx * 1.02 + Math.sin(v * Math.PI) * 0.004 * s,
          rz: waistRz * 1.02 + Math.sin(v * Math.PI) * 0.004 * s,
          centerZ: 0.006 * s
        })
      });
      topGroup.add(makeFabricMesh(sashGeo, accentHex, 'silk_satin', true));
    }

    registerGroup(anchors.chest, topGroup);

    // Fitted upper sleeves / shoulder caps for sweater, jacket & tunic
    if (garment.top === 'foldover_sweater' || garment.top === 'tailored_jacket' || garment.top === 'draped_tunic') {
      const sleeveLen = garment.top === 'draped_tunic' ? 0.13 * s : 0.185 * s;
      const sleeveR = Math.max(0.068 * s, fit.shoulderSpan * 0.185);
      for (const [sign, side, shAnchor] of [
        [1, 'l', anchors.shoulderL],
        [-1, 'r', anchors.shoulderR]
      ] as const) {
        if (!shAnchor) continue;
        const sg = new THREE.Group();
        sg.name = `humanoit_sleeve_${side}`;

        const sleeveGeo = buildDrapedShellGeometry({
          radialSegs: 20,
          heightSegs: 10,
          yMin: -sleeveLen,
          yMax: 0.038 * s,
          sampleProfile: (v, theta) => {
            const taper = THREE.MathUtils.lerp(0.86, 1.06, v);
            const rib = garment.top === 'foldover_sweater' ? Math.cos(theta * 14) * 0.0022 * s : 0;
            return {
              rx: sleeveR * taper,
              rz: sleeveR * 0.96 * taper,
              radialOffset: rib
            };
          }
        });
        const sleeveMesh = makeFabricMesh(sleeveGeo, topHex, weave, true);
        sleeveMesh.position.set(sign * 0.022 * s, 0.012 * s, 0);
        sleeveMesh.rotation.z = -sign * (isExternal ? 0.52 : 0.18);
        sg.add(sleeveMesh);

        // Contrasting cuff piping
        const cuffGeo = new THREE.TorusGeometry(sleeveR * 0.87, 0.0075 * s, 8, 20);
        const cuffMesh = makeFabricMesh(
          cuffGeo,
          garment.top === 'tailored_jacket' ? accentHex : topHex,
          weave,
          false
        );
        cuffMesh.rotation.x = Math.PI / 2;
        cuffMesh.position.set(0, -sleeveLen, 0);
        sleeveMesh.add(cuffMesh);

        registerGroup(shAnchor, sg);
      }
    }
  }

  // ==========================================================================
  // 2. BOTTOM GARMENTS (`knife_pleated_skirt`, `tailored_trousers`, `athletic_shorts`)
  // ==========================================================================
  const hipRx = fit.hipWidth * 0.56;
  const hipRz = Math.max(0.152 * s, fit.chestDepth * 0.64);
  const hipWaistRx = Math.max(waistRx * 0.98, hipRx * 0.86);
  const hipWaistRz = Math.max(waistRz * 0.98, hipRz * 0.86);

  if (garment.bottom === 'knife_pleated_skirt' && anchors.hips) {
    const skirtGroup = new THREE.Group();
    skirtGroup.name = 'humanoit_knife_pleated_skirt';

    const pleatCount = THREE.MathUtils.clamp(Math.round(garment.pleatCount ?? 16), 8, 32);
    const pleatDepthNorm = THREE.MathUtils.clamp(garment.pleatDepth ?? 0.45, 0.1, 1.0);
    const skirtLen = THREE.MathUtils.clamp(garment.skirtLength ?? 0.42, 0.24, 0.72) * s;
    const skirtFlare = THREE.MathUtils.clamp(garment.skirtFlare ?? 0.28, 0.05, 0.65);

    const waistTopY = (isExternal ? 0.075 : 0.065) * s;
    const waistBotY = waistTopY - 0.048 * s;
    const hemY = waistBotY - skirtLen;

    // (a) Fitted high-waistband yoke with subtle side buckle accent
    const waistbandGeo = buildDrapedShellGeometry({
      radialSegs: 48,
      heightSegs: 5,
      yMin: waistBotY,
      yMax: waistTopY,
      sampleProfile: (v) => ({
        rx: THREE.MathUtils.lerp(hipWaistRx * 1.02, hipWaistRx, v),
        rz: THREE.MathUtils.lerp(hipWaistRz * 1.02, hipWaistRz, v),
        centerZ: -0.004 * s
      })
    });
    skirtGroup.add(makeFabricMesh(waistbandGeo, bottomHex, weave, true));

    // (b) Inner modest shorts/liner enclosure so low camera angles never reveal bare base underwear
    const linerGeo = buildDrapedShellGeometry({
      radialSegs: 28,
      heightSegs: 8,
      yMin: -0.145 * s,
      yMax: waistBotY + 0.01 * s,
      sampleProfile: (v) => {
        const pinch = v < 0.2 ? THREE.MathUtils.lerp(0.32, 0.96, v / 0.2) : 1.0;
        return {
          rx: hipRx * 0.96 * pinch,
          rz: hipRz * 0.95 * pinch,
          centerZ: -0.006 * s
        };
      }
    });
    const darkLinerHex = new THREE.Color(bottomHex).multiplyScalar(0.62).getStyle();
    skirtGroup.add(makeFabricMesh(linerGeo, darkLinerHex, 'cotton', true));

    // (c) Authentic Parametric Knife-Pleated Skirt (`pleated-skirt.js` sawtooth fold geometry!)
    // Use 7 azimuthal subdivisions per pleat so each flat outer pleat face & crisp tucked knife-return crease resolves sharply!
    const segsPerPleat = 7;
    const radialSegs = pleatCount * segsPerPleat;
    const heightSegs = 22;
    const maxAmplitude = (0.010 + pleatDepthNorm * 0.028) * s;

    const evaluateSkirtProfile = (v: number, theta: number) => {
      // Notice v=0 is hem (bottom), v=1 is waistBotY (top)!
      const drop = 1 - v; // 0 at waist, 1 at hem
      // Hip curve swell over upper 35% of skirt + smooth A-line flare down to hem
      const hipCurve = Math.sin(Math.min(1, drop / 0.42) * Math.PI * 0.5);
      const baseRx = THREE.MathUtils.lerp(hipWaistRx * 1.02, hipRx * 1.06, hipCurve) + drop * skirtFlare * skirtLen * 0.95;
      const baseRz = THREE.MathUtils.lerp(hipWaistRz * 1.02, hipRz * 1.06, hipCurve) + drop * skirtFlare * skirtLen * 0.88;

      // Asymmetric knife-pleat sawtooth wave:
      // phase in [0, 1): [0 .. 0.74] = smooth outer pressed pleat face, [0.74 .. 1.0] = sharp folded-under knife return!
      const rawPhase = ((theta / (Math.PI * 2)) * pleatCount) % 1;
      const phase = rawPhase < 0 ? rawPhase + 1 : rawPhase;
      const kneeSplit = 0.74;

      let saw: number;
      let cant: number;
      if (phase < kneeSplit) {
        const u = phase / kneeSplit;
        saw = -0.35 + 1.35 * u; // outer flat face rises toward crisp knife edge (+1.0)
        cant = u * 0.35;
      } else {
        const u = (phase - kneeSplit) / (1 - kneeSplit);
        // Smooth-yet-crisp knife return tucking under the adjacent pleat
        const sCurve = u * u * (3 - 2 * u);
        saw = 1.0 - 1.35 * sCurve;
        cant = (1 - sCurve) * 0.35 - sCurve * 0.55;
      }

      // Stitched down flat near waistband (drop < 0.14), blooming smoothly to full knife pleats at hem
      const stitchRelease = THREE.MathUtils.lerp(0.14, 1.0, Math.pow(drop, 0.78));
      const radialOffset = saw * maxAmplitude * stitchRelease;
      const tangentOffset = cant * maxAmplitude * 0.85 * stitchRelease;

      return {
        rx: baseRx,
        rz: baseRz,
        centerZ: -0.004 * s,
        radialOffset,
        tangentOffset
      };
    };

    const skirtGeo = buildDrapedShellGeometry({
      radialSegs,
      heightSegs,
      yMin: hemY,
      yMax: waistBotY + 0.004 * s,
      sampleProfile: evaluateSkirtProfile
    });
    skirtGroup.add(makeFabricMesh(skirtGeo, bottomHex, weave, true));

    // (d) Crisp contrasting varsity/pleat accent stripe ribbon near the lower skirt hem!
    const stripeBotV = 0.08;
    const stripeTopV = 0.145;
    const stripeGeo = buildDrapedShellGeometry({
      radialSegs,
      heightSegs: 3,
      yMin: THREE.MathUtils.lerp(hemY, waistBotY, stripeBotV),
      yMax: THREE.MathUtils.lerp(hemY, waistBotY, stripeTopV),
      sampleProfile: (localV, theta) => {
        const globalV = THREE.MathUtils.lerp(stripeBotV, stripeTopV, localV);
        const prof = evaluateSkirtProfile(globalV, theta);
        return {
          ...prof,
          radialOffset: (prof.radialOffset ?? 0) + 0.0016 * s
        };
      }
    });
    skirtGroup.add(makeFabricMesh(stripeGeo, accentHex, weave, true));

    registerGroup(anchors.hips, skirtGroup);
  } else if (garment.bottom === 'tailored_trousers') {
    // 1. Pleated high-waist tailored pelvis block on anchors.hips
    if (anchors.hips) {
      const pelvisGroup = new THREE.Group();
      pelvisGroup.name = 'humanoit_trousers_pelvis';

      const pelvisGeo = buildDrapedShellGeometry({
        radialSegs: 40,
        heightSegs: 14,
        yMin: -0.155 * s,
        yMax: 0.085 * s,
        sampleProfile: (v, theta) => {
          const crotchTaper = v < 0.18 ? THREE.MathUtils.lerp(0.38, 0.96, v / 0.18) : 1.0;
          const hipSwell = Math.sin(Math.min(1, v * 1.15) * Math.PI * 0.78);
          const rx = THREE.MathUtils.lerp(hipRx * 0.96, hipRx * 1.06, hipSwell) * crotchTaper;
          const rz = THREE.MathUtils.lerp(hipRz * 0.96, hipRz * 1.06, hipSwell) * crotchTaper;
          // Front trouser darts/pleats
          const frontPleats = Math.cos(theta) > 0.45 ? Math.cos(theta * 10) * 0.003 * s * v : 0;
          return {
            rx,
            rz,
            centerZ: -0.006 * s,
            radialOffset: frontPleats
          };
        }
      });
      pelvisGroup.add(makeFabricMesh(pelvisGeo, bottomHex, weave, true));

      // Tailored waistband with accent belt trim
      const beltGeo = buildDrapedShellGeometry({
        radialSegs: 36,
        heightSegs: 4,
        yMin: 0.058 * s,
        yMax: 0.092 * s,
        sampleProfile: () => ({
          rx: hipWaistRx * 1.03,
          rz: hipWaistRz * 1.03,
          centerZ: -0.006 * s
        })
      });
      pelvisGroup.add(makeFabricMesh(beltGeo, accentHex, 'twill', true));

      registerGroup(anchors.hips, pelvisGroup);
    }

    // 2. Front-creased upper trouser legs on thighL / thighR
    for (const [side, thAnchor] of [
      ['l', anchors.thighL],
      ['r', anchors.thighR]
    ] as const) {
      if (!thAnchor) continue;
      const tg = new THREE.Group();
      tg.name = `humanoit_trousers_thigh_${side}`;

      const upperGeo = buildDrapedShellGeometry({
        radialSegs: 26,
        heightSegs: 12,
        yMin: -fit.thighLen * 1.04,
        yMax: 0.025 * s,
        sampleProfile: (v, theta) => {
          const r = THREE.MathUtils.lerp(fit.thighRadius * 0.92, fit.thighRadius * 1.12, v);
          // Pressed front & back tailor's crease ridge
          const crease = Math.pow(Math.abs(Math.cos(theta)), 6) * 0.0065 * s;
          return {
            rx: r * 0.98,
            rz: r * 1.04,
            centerZ: 0.003 * s,
            radialOffset: crease
          };
        }
      });
      tg.add(makeFabricMesh(upperGeo, bottomHex, weave, true));
      registerGroup(thAnchor, tg);
    }

    // 3. Lower trouser legs + turned-up ankle cuffs on kneeL / kneeR
    for (const [side, knAnchor] of [
      ['l', anchors.kneeL],
      ['r', anchors.kneeR]
    ] as const) {
      if (!knAnchor) continue;
      const kg = new THREE.Group();
      kg.name = `humanoit_trousers_shin_${side}`;

      const lowerGeo = buildDrapedShellGeometry({
        radialSegs: 24,
        heightSegs: 12,
        yMin: -fit.shinLen * 0.90,
        yMax: 0.035 * s,
        sampleProfile: (v, theta) => {
          const r = THREE.MathUtils.lerp(fit.shinRadius * 0.94, fit.shinRadius * 1.12, v);
          const crease = Math.pow(Math.abs(Math.cos(theta)), 6) * 0.0055 * s;
          const cuffFlare = v < 0.12 ? 0.0045 * s : 0;
          return {
            rx: r * 0.98 + cuffFlare,
            rz: r * 1.08 + cuffFlare,
            centerZ: -0.010 * s,
            radialOffset: crease
          };
        }
      });
      kg.add(makeFabricMesh(lowerGeo, bottomHex, weave, true));
      registerGroup(knAnchor, kg);
    }
  } else if (garment.bottom === 'athletic_shorts') {
    // High-waist athletic shorts block + contrasting side-piped thigh cuffs
    if (anchors.hips) {
      const shortsPelvis = new THREE.Group();
      shortsPelvis.name = 'humanoit_shorts_pelvis';

      const pelvisGeo = buildDrapedShellGeometry({
        radialSegs: 36,
        heightSegs: 12,
        yMin: -0.152 * s,
        yMax: 0.082 * s,
        sampleProfile: (v) => {
          const crotchTaper = v < 0.18 ? THREE.MathUtils.lerp(0.38, 0.96, v / 0.18) : 1.0;
          return {
            rx: hipRx * 1.04 * crotchTaper,
            rz: hipRz * 1.04 * crotchTaper,
            centerZ: -0.006 * s
          };
        }
      });
      shortsPelvis.add(makeFabricMesh(pelvisGeo, bottomHex, weave, true));

      const elasticBandGeo = buildDrapedShellGeometry({
        radialSegs: 36,
        heightSegs: 4,
        yMin: 0.052 * s,
        yMax: 0.086 * s,
        sampleProfile: (v, theta) => ({
          rx: hipWaistRx * 1.03,
          rz: hipWaistRz * 1.03,
          centerZ: -0.006 * s,
          radialOffset: Math.cos(theta * 32) * 0.0018 * s * Math.sin(v * Math.PI)
        })
      });
      shortsPelvis.add(makeFabricMesh(elasticBandGeo, accentHex, weave, true));

      registerGroup(anchors.hips, shortsPelvis);
    }

    for (const [sign, side, thAnchor] of [
      [1, 'l', anchors.thighL],
      [-1, 'r', anchors.thighR]
    ] as const) {
      if (!thAnchor) continue;
      const sg = new THREE.Group();
      sg.name = `humanoit_shorts_thigh_${side}`;
      const cuffBotY = -fit.thighLen * 0.44;

      const legGeo = buildDrapedShellGeometry({
        radialSegs: 26,
        heightSegs: 8,
        yMin: cuffBotY,
        yMax: 0.02 * s,
        sampleProfile: (v, theta) => {
          // Dolphin-hem athletic curve rising slightly at outer lateral seam
          const outerArch = Math.max(0, sign * Math.sin(theta)) * (1 - v) * 0.022 * s;
          const r = THREE.MathUtils.lerp(fit.thighRadius * 1.04, fit.thighRadius * 1.12, v);
          return {
            rx: r * 1.0,
            rz: r * 1.05,
            centerZ: 0.003 * s,
            yOffset: outerArch
          };
        }
      });
      sg.add(makeFabricMesh(legGeo, bottomHex, weave, true));

      // Contrasting bottom piping ring
      const pipeGeo = new THREE.TorusGeometry(fit.thighRadius * 1.05, 0.0065 * s, 8, 24);
      const pipeMesh = makeFabricMesh(pipeGeo, accentHex, 'cotton', false);
      pipeMesh.rotation.x = Math.PI / 2;
      pipeMesh.rotation.y = -sign * 0.14;
      pipeMesh.position.set(0, cuffBotY + 0.008 * s, 0.003 * s);
      sg.add(pipeMesh);

      registerGroup(thAnchor, sg);
    }
  }

  // ==========================================================================
  // 3. SIGNATURE ACCESSORIES (`knee_ribbon_bow`, `silver_choker`)
  // ==========================================================================
  if (garment.accessory === 'knee_ribbon_bow' && anchors.kneeL) {
    const bowGroup = new THREE.Group();
    bowGroup.name = 'humanoit_knee_ribbon_bow';

    const bandY = 0.042 * s;
    const bandRx = fit.shinRadius * 1.08;
    const bandRz = fit.shinRadius * 1.14;

    // Satin leg garter band above left knee
    const bandGeo = buildDrapedShellGeometry({
      radialSegs: 28,
      heightSegs: 4,
      yMin: bandY - 0.014 * s,
      yMax: bandY + 0.014 * s,
      sampleProfile: (v) => ({
        rx: bandRx + Math.sin(v * Math.PI) * 0.0025 * s,
        rz: bandRz + Math.sin(v * Math.PI) * 0.0025 * s,
        centerZ: -0.004 * s
      })
    });
    bowGroup.add(makeFabricMesh(bandGeo, accentHex, 'silk_satin', true));

    // Position the tied bow knot on the outer-front left thigh/knee (+X, +Z)
    const bowPivot = new THREE.Group();
    const bowAngle = Math.PI * 0.34; // outer-front 60 deg
    bowPivot.position.set(
      Math.sin(bowAngle) * (bandRx + 0.005 * s),
      bandY,
      -0.004 * s + Math.cos(bowAngle) * (bandRz + 0.005 * s)
    );
    bowPivot.rotation.y = bowAngle;

    // Central satin knot pillow
    const knotGeo = new THREE.SphereGeometry(0.014 * s, 12, 10);
    knotGeo.scale(0.95, 0.85, 0.72);
    bowPivot.add(makeFabricMesh(knotGeo, accentHex, 'silk_satin', false));

    // Twin sculpted 3D satin bow loops + twin trailing swallowtail ribbon tails
    for (const side of [1, -1]) {
      const loopCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(side * 0.028 * s, 0.018 * s, 0.010 * s),
        new THREE.Vector3(side * 0.048 * s, 0.005 * s, 0.014 * s),
        new THREE.Vector3(side * 0.030 * s, -0.014 * s, 0.008 * s),
        new THREE.Vector3(0, -0.002 * s, 0)
      ]);
      const loopGeo = new THREE.TubeGeometry(loopCurve, 18, 0.0075 * s, 8, false);
      loopGeo.scale(1.0, 1.35, 0.52);
      bowPivot.add(makeFabricMesh(loopGeo, accentHex, 'silk_satin', false));

      const tailCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(side * 0.005 * s, -0.006 * s, 0.003 * s),
        new THREE.Vector3(side * 0.018 * s, -0.042 * s, 0.012 * s),
        new THREE.Vector3(side * 0.028 * s, -0.082 * s, 0.008 * s),
        new THREE.Vector3(side * 0.024 * s, -0.118 * s, 0.015 * s)
      ]);
      const tailGeo = new THREE.TubeGeometry(tailCurve, 14, 0.0062 * s, 6, false);
      tailGeo.scale(1.25, 1.0, 0.35);
      bowPivot.add(makeFabricMesh(tailGeo, accentHex, 'silk_satin', false));
    }

    bowGroup.add(bowPivot);
    registerGroup(anchors.kneeL, bowGroup);
  } else if (garment.accessory === 'silver_choker') {
    const targetAnchor = anchors.head ?? anchors.chest;
    if (targetAnchor) {
      const chokerGroup = new THREE.Group();
      chokerGroup.name = 'humanoit_silver_choker';
      const onHead = targetAnchor === anchors.head;
      const chokerY = onHead ? -0.016 * s : chestYBase + 0.188 * s;
      const chokerZ = onHead ? -0.010 * s : 0.0;
      const rNeck = fit.neckRadius * 1.06;

      const silverMat = isToonLook(style.look)
        ? new THREE.MeshToonMaterial({
            color: new THREE.Color('#e2e8f0'),
            gradientMap: getToonGradientTexture(style.shadeSteps)
          })
        : new THREE.MeshStandardMaterial({
            color: new THREE.Color('#e2e8f0'),
            metalness: 0.94,
            roughness: 0.15
          });

      const band = new THREE.Mesh(
        new THREE.TorusGeometry(rNeck, 0.0055 * s, 10, 32),
        silverMat
      );
      band.rotation.x = Math.PI / 2;
      band.scale.set(0.96, 1.04, 1);
      band.position.set(0, chokerY, chokerZ);
      band.castShadow = true;
      band.receiveShadow = true;
      attachOutlineIfNeeded(band, style);
      chokerGroup.add(band);

      const jumpRing = new THREE.Mesh(
        new THREE.TorusGeometry(0.0065 * s, 0.0018 * s, 8, 16),
        silverMat
      );
      jumpRing.position.set(0, chokerY - 0.007 * s, chokerZ + rNeck * 1.05);
      jumpRing.castShadow = true;
      chokerGroup.add(jumpRing);

      const gemMat = isToonLook(style.look)
        ? new THREE.MeshToonMaterial({
            color: new THREE.Color(accentHex),
            emissive: new THREE.Color(accentHex),
            emissiveIntensity: 0.35,
            gradientMap: getToonGradientTexture(style.shadeSteps)
          })
        : new THREE.MeshPhysicalMaterial({
            color: new THREE.Color(accentHex),
            emissive: new THREE.Color(accentHex),
            emissiveIntensity: 0.25,
            metalness: 0.12,
            roughness: 0.08,
            clearcoat: 1.0,
            clearcoatRoughness: 0.05
          });
      const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.0115 * s, 0), gemMat);
      gem.scale.set(0.82, 1.28, 0.62);
      gem.position.set(0, chokerY - 0.021 * s, chokerZ + rNeck * 1.06);
      gem.castShadow = true;
      attachOutlineIfNeeded(gem, style);
      chokerGroup.add(gem);

      registerGroup(targetAnchor, chokerGroup);
    }
  }

  return mountedGroups;
}

export interface HumanoitPatternPanel {
  id: string;
  label: string;
  pathD: string;
  seamPathD: string;
  pleatLines: Array<{ x1: number; y1: number; x2: number; y2: number }>;
  fill: string;
}

export interface HumanoitPatternPreview {
  width: number;
  height: number;
  panels: HumanoitPatternPanel[];
}

function fmtSvg(n: number): string {
  return Number(n.toFixed(1)).toString();
}

function polygonPath(pts: Array<[number, number]>): string {
  if (pts.length === 0) return '';
  const [first, ...rest] = pts;
  return `M ${fmtSvg(first[0])} ${fmtSvg(first[1])} ${rest.map(([x, y]) => `L ${fmtSvg(x)} ${fmtSvg(y)}`).join(' ')} Z`;
}

function insetQuadOrPoly(pts: Array<[number, number]>, inset: number): string {
  if (pts.length < 3) return '';
  let cx = 0;
  let cy = 0;
  for (const [x, y] of pts) {
    cx += x;
    cy += y;
  }
  cx /= pts.length;
  cy /= pts.length;

  const shrunk: Array<[number, number]> = pts.map(([x, y]) => {
    const dx = x - cx;
    const dy = y - cy;
    const len = Math.hypot(dx, dy);
    if (len <= inset + 1) return [x, y];
    const ratio = (len - inset) / len;
    return [cx + dx * ratio, cy + dy * ratio];
  });
  return polygonPath(shrunk);
}

/**
 * Generates structured 2D Front & Back Sewing Pattern Panel SVG geometry
 * (matching Marvelous Designer / Humanoit's Pattern Editor!) that updates live
 * as body measurements, garment silhouettes, and knife-pleat sliders move.
 */
export function generateHumanoitPatternPreview(
  garment: HumanoitSpec['garment'],
  measurements: BodyMeasurements
): HumanoitPatternPreview {
  const width = 360;
  const height = 224;
  const panels: HumanoitPatternPanel[] = [];

  const chestScale = THREE.MathUtils.clamp((measurements.chestM || 0.96) / 0.96, 0.75, 1.32);
  const waistScale = THREE.MathUtils.clamp((measurements.waistM || 0.80) / 0.80, 0.72, 1.35);
  const hipScale = THREE.MathUtils.clamp((measurements.hipsM || 0.94) / 0.94, 0.75, 1.35);

  const topFill = garment.topColor || '#1e293b';
  const bottomFill = garment.bottomColor || '#334155';
  const accentFill = garment.accentColor || '#38bdf8';

  const hasTop = garment.top !== 'none';
  const hasBottom = garment.bottom !== 'none';

  // --------------------------------------------------------------------------
  // 1. TOP BODICE FRONT & BACK PANELS (upper canvas row, or centered if no bottom)
  // --------------------------------------------------------------------------
  const topRowCy = hasBottom ? 58 : 108;
  if (hasTop) {
    const bodiceHalfW = 28 * chestScale;
    const waistHalfW = 23 * waistScale;
    const bodiceH =
      garment.top === 'fitted_crop'
        ? 42
        : garment.top === 'draped_tunic'
          ? 74
          : garment.top === 'tailored_jacket'
            ? 64
            : 56;

    for (const [idx, label, cx] of [
      [0, 'TOP FRONT', 76],
      [1, 'TOP BACK', 176]
    ] as const) {
      const neckDrop = idx === 0 ? (garment.top === 'tailored_jacket' ? 16 : 9) : 4;
      const neckHalfW = garment.top === 'foldover_sweater' ? 15 : 10;
      const yTop = topRowCy - bodiceH * 0.5;
      const yBot = topRowCy + bodiceH * 0.5;
      const hemHalfW = garment.top === 'draped_tunic' ? waistHalfW * 1.24 : garment.top === 'tailored_jacket' ? waistHalfW * 1.12 : waistHalfW;

      const pts: Array<[number, number]> = [
        [cx - neckHalfW, yTop],
        [cx, yTop + neckDrop],
        [cx + neckHalfW, yTop],
        [cx + bodiceHalfW, yTop + 6],
        [cx + bodiceHalfW * 0.86, yTop + 22],
        [cx + hemHalfW, yBot],
        [cx - hemHalfW, yBot],
        [cx - bodiceHalfW * 0.86, yTop + 22],
        [cx - bodiceHalfW, yTop + 6]
      ];

      const pleatLines: HumanoitPatternPanel['pleatLines'] = [];
      if (garment.top === 'tailored_jacket' && idx === 0) {
        // Center front opening placket + lapel fold darts
        pleatLines.push(
          { x1: cx, y1: yTop + neckDrop, x2: cx, y2: yBot },
          { x1: cx - neckHalfW, y1: yTop, x2: cx - 4, y2: yTop + 26 },
          { x1: cx + neckHalfW, y1: yTop, x2: cx + 4, y2: yTop + 26 }
        );
      } else if (garment.top === 'draped_tunic') {
        for (let k = -2; k <= 2; k++) {
          pleatLines.push({
            x1: cx + k * 6,
            y1: yTop + bodiceH * 0.44,
            x2: cx + k * 8.5,
            y2: yBot - 3
          });
        }
      } else if (garment.top === 'foldover_sweater') {
        for (let k = -2; k <= 2; k++) {
          pleatLines.push({
            x1: cx + k * 7,
            y1: yBot - 9,
            x2: cx + k * 7,
            y2: yBot - 2
          });
        }
      }

      panels.push({
        id: idx === 0 ? 'top_front' : 'top_back',
        label,
        pathD: polygonPath(pts),
        seamPathD: insetQuadOrPoly(pts, 3.2),
        pleatLines,
        fill: topFill
      });
    }

    // Sleeve / Collar auxiliary pattern piece on right column of top row
    if (garment.top === 'foldover_sweater') {
      const cx = 286;
      const pts: Array<[number, number]> = [
        [cx - 44, topRowCy - 16],
        [cx + 44, topRowCy - 16],
        [cx + 48, topRowCy + 14],
        [cx - 48, topRowCy + 14]
      ];
      panels.push({
        id: 'collar_foldover',
        label: 'FOLDOVER COLLAR',
        pathD: polygonPath(pts),
        seamPathD: insetQuadOrPoly(pts, 3),
        pleatLines: [{ x1: cx - 44, y1: topRowCy - 1, x2: cx + 44, y2: topRowCy - 1 }],
        fill: topFill
      });
    } else if (garment.top === 'tailored_jacket' || garment.top === 'draped_tunic') {
      const cx = 286;
      const pts: Array<[number, number]> = [
        [cx - 10, topRowCy - 22],
        [cx + 10, topRowCy - 22],
        [cx + 28, topRowCy - 8],
        [cx + 22, topRowCy + 22],
        [cx - 22, topRowCy + 22],
        [cx - 28, topRowCy - 8]
      ];
      panels.push({
        id: 'sleeve_block',
        label: 'SLEEVE ×2',
        pathD: polygonPath(pts),
        seamPathD: insetQuadOrPoly(pts, 3),
        pleatLines: [{ x1: cx, y1: topRowCy - 20, x2: cx, y2: topRowCy + 20 }],
        fill: topFill
      });
    } else if (garment.top === 'fitted_crop') {
      const cx = 286;
      const pts: Array<[number, number]> = [
        [cx - 40, topRowCy - 8],
        [cx + 40, topRowCy - 8],
        [cx + 40, topRowCy + 8],
        [cx - 40, topRowCy + 8]
      ];
      panels.push({
        id: 'crop_rib_band',
        label: 'HEM BAND',
        pathD: polygonPath(pts),
        seamPathD: insetQuadOrPoly(pts, 2.5),
        pleatLines: [],
        fill: accentFill
      });
    }
  }

  // --------------------------------------------------------------------------
  // 2. BOTTOM PANELS (`knife_pleated_skirt`, `tailored_trousers`, `athletic_shorts`)
  // --------------------------------------------------------------------------
  const botRowCy = hasTop ? 160 : 112;
  if (garment.bottom === 'knife_pleated_skirt') {
    const pleatCount = THREE.MathUtils.clamp(Math.round(garment.pleatCount ?? 16), 8, 32);
    const pleatAllowance = 1 + THREE.MathUtils.clamp(garment.pleatDepth ?? 0.45, 0.1, 1.0) * 0.36;
    const waistHalf = 24 * waistScale * pleatAllowance;
    const skirtH = THREE.MathUtils.lerp(42, 82, ((garment.skirtLength ?? 0.42) - 0.24) / (0.72 - 0.24));
    const flareAdd = THREE.MathUtils.lerp(6, 34, ((garment.skirtFlare ?? 0.28) - 0.05) / (0.65 - 0.05));
    const hemHalf = waistHalf * (hipScale / waistScale) + flareAdd;

    const halfPleats = Math.max(4, Math.round(pleatCount / 2));

    for (const [idx, label, cx] of [
      [0, `SKIRT FRONT (${halfPleats}P)`, 82],
      [1, `SKIRT BACK (${ pleatCount - halfPleats }P)`, 208]
    ] as const) {
      const yTop = botRowCy - skirtH * 0.48;
      const yBot = botRowCy + skirtH * 0.52;

      const pts: Array<[number, number]> = [
        [cx - waistHalf, yTop],
        [cx, yTop + 3.5],
        [cx + waistHalf, yTop],
        [cx + hemHalf, yBot],
        [cx, yBot + 4.5],
        [cx - hemHalf, yBot]
      ];

      const panelPleats = idx === 0 ? halfPleats : pleatCount - halfPleats;
      const pleatLines: HumanoitPatternPanel['pleatLines'] = [];
      for (let p = 1; p < panelPleats; p++) {
        const u = p / panelPleats;
        const topX = THREE.MathUtils.lerp(cx - waistHalf + 3, cx + waistHalf - 3, u);
        const botX = THREE.MathUtils.lerp(cx - hemHalf + 4, cx + hemHalf - 4, u);
        pleatLines.push({
          x1: Number(topX.toFixed(1)),
          y1: Number((yTop + 4).toFixed(1)),
          x2: Number(botX.toFixed(1)),
          y2: Number((yBot - 2).toFixed(1))
        });
      }

      panels.push({
        id: idx === 0 ? 'skirt_front' : 'skirt_back',
        label,
        pathD: polygonPath(pts),
        seamPathD: insetQuadOrPoly(pts, 3.2),
        pleatLines,
        fill: bottomFill
      });
    }

    // Waistband strip
    const wbCx = 314;
    const wbPts: Array<[number, number]> = [
      [wbCx - 30, botRowCy - 28],
      [wbCx - 16, botRowCy - 28],
      [wbCx - 16, botRowCy + 32],
      [wbCx - 30, botRowCy + 32]
    ];
    panels.push({
      id: 'skirt_waistband',
      label: 'WAISTBAND',
      pathD: polygonPath(wbPts),
      seamPathD: insetQuadOrPoly(wbPts, 2.2),
      pleatLines: [],
      fill: accentFill
    });
  } else if (garment.bottom === 'tailored_trousers' || garment.bottom === 'athletic_shorts') {
    const isShorts = garment.bottom === 'athletic_shorts';
    const legH = isShorts ? 44 : 76;
    const topW = 20 * waistScale;
    const hipW = 25 * hipScale;
    const ankleW = isShorts ? 22 * hipScale : 14 * hipScale;

    for (const [idx, label, cx] of [
      [0, isShorts ? 'SHORTS FRONT ×2' : 'TROUSER FRONT ×2', 84],
      [1, isShorts ? 'SHORTS BACK ×2' : 'TROUSER BACK ×2', 206]
    ] as const) {
      const seatExtra = idx === 1 ? 4 : 0;
      const yTop = botRowCy - legH * 0.5;
      const yCrotch = yTop + 24;
      const yBot = botRowCy + legH * 0.5;

      const pts: Array<[number, number]> = [
        [cx - topW, yTop],
        [cx + topW * 0.82, yTop - (idx === 1 ? 3 : 0)],
        [cx + hipW + seatExtra, yCrotch],
        [cx + ankleW, yBot],
        [cx - ankleW * 0.85, yBot],
        [cx - topW * 1.05, yCrotch]
      ];

      panels.push({
        id: idx === 0 ? 'pant_front' : 'pant_back',
        label,
        pathD: polygonPath(pts),
        seamPathD: insetQuadOrPoly(pts, 3),
        pleatLines: isShorts
          ? []
          : [{ x1: cx, y1: yTop + 6, x2: cx + 1, y2: yBot - 4 }],
        fill: bottomFill
      });
    }
  }

  // --------------------------------------------------------------------------
  // 3. ACCESSORY PATTERN PIECE (`knee_ribbon_bow`, `silver_choker`)
  // --------------------------------------------------------------------------
  if (garment.accessory !== 'none') {
    const accCx = 324;
    const accCy = hasBottom ? 162 : 178;
    const isRibbon = garment.accessory === 'knee_ribbon_bow';
    const pts: Array<[number, number]> = isRibbon
      ? [
          [accCx - 20, accCy - 26],
          [accCx + 20, accCy - 26],
          [accCx + 14, accCy],
          [accCx + 22, accCy + 28],
          [accCx, accCy + 20],
          [accCx - 22, accCy + 28],
          [accCx - 14, accCy]
        ]
      : [
          [accCx - 22, accCy - 7],
          [accCx + 22, accCy - 7],
          [accCx + 22, accCy + 7],
          [accCx - 22, accCy + 7]
        ];
    panels.push({
      id: `accessory_${garment.accessory}`,
      label: isRibbon ? 'RIBBON BOW' : 'CHOKER',
      pathD: polygonPath(pts),
      seamPathD: insetQuadOrPoly(pts, 2),
      pleatLines: [],
      fill: accentFill
    });
  }

  // --------------------------------------------------------------------------
  // 4. FALLBACK REFERENCE TORSO SLOPER BLOCK WHEN ALL SLOTS ARE 'none'
  // --------------------------------------------------------------------------
  if (panels.length === 0) {
    for (const [idx, label, cx] of [
      [0, 'SLOPER FRONT (REF)', 112],
      [1, 'SLOPER BACK (REF)', 248]
    ] as const) {
      const bw = 30 * chestScale;
      const ww = 24 * waistScale;
      const hw = 29 * hipScale;
      const pts: Array<[number, number]> = [
        [cx - 11, 44],
        [cx, idx === 0 ? 52 : 47],
        [cx + 11, 44],
        [cx + bw, 52],
        [cx + ww, 114],
        [cx + hw, 174],
        [cx - hw, 174],
        [cx - ww, 114],
        [cx - bw, 52]
      ];
      panels.push({
        id: idx === 0 ? 'sloper_front' : 'sloper_back',
        label,
        pathD: polygonPath(pts),
        seamPathD: insetQuadOrPoly(pts, 3.5),
        pleatLines: [
          { x1: cx - 10, y1: 86, x2: cx - 8, y2: 146 },
          { x1: cx + 10, y1: 86, x2: cx + 8, y2: 146 }
        ],
        fill: '#1e293b'
      });
    }
  }

  return { width, height, panels };
}

// ============================================================================
// D. GAME-READY BONE-NAME REMAPPER, MEASUREMENTS CSV & .HUMANOIT IMPORTER
// ============================================================================

export type HumanoitCanonicalJoint =
  | 'hips'
  | 'spine'
  | 'chest'
  | 'upperChest'
  | 'neck'
  | 'head'
  | 'leftShoulder'
  | 'leftUpperArm'
  | 'leftLowerArm'
  | 'leftHand'
  | 'rightShoulder'
  | 'rightUpperArm'
  | 'rightLowerArm'
  | 'rightHand'
  | 'leftUpperLeg'
  | 'leftLowerLeg'
  | 'leftFoot'
  | 'leftToes'
  | 'rightUpperLeg'
  | 'rightLowerLeg'
  | 'rightFoot'
  | 'rightToes'
  | 'leftThumb1'
  | 'leftThumb2'
  | 'leftThumb3'
  | 'leftIndex1'
  | 'leftIndex2'
  | 'leftIndex3'
  | 'leftMiddle1'
  | 'leftMiddle2'
  | 'leftMiddle3'
  | 'leftRing1'
  | 'leftRing2'
  | 'leftRing3'
  | 'leftPinky1'
  | 'leftPinky2'
  | 'leftPinky3'
  | 'rightThumb1'
  | 'rightThumb2'
  | 'rightThumb3'
  | 'rightIndex1'
  | 'rightIndex2'
  | 'rightIndex3'
  | 'rightMiddle1'
  | 'rightMiddle2'
  | 'rightMiddle3'
  | 'rightRing1'
  | 'rightRing2'
  | 'rightRing3'
  | 'rightPinky1'
  | 'rightPinky2'
  | 'rightPinky3';

export interface HumanoitRigProfileInfo {
  id: HumanoitRigProfile;
  label: string;
  engineHint: string;
  bones: Record<HumanoitCanonicalJoint, string>;
}

const MIXAMO_BASE_BONES: Record<HumanoitCanonicalJoint, string> = {
  hips: 'Hips',
  spine: 'Spine',
  chest: 'Spine1',
  upperChest: 'Spine2',
  neck: 'Neck',
  head: 'Head',
  leftShoulder: 'LeftShoulder',
  leftUpperArm: 'LeftArm',
  leftLowerArm: 'LeftForeArm',
  leftHand: 'LeftHand',
  rightShoulder: 'RightShoulder',
  rightUpperArm: 'RightArm',
  rightLowerArm: 'RightForeArm',
  rightHand: 'RightHand',
  leftUpperLeg: 'LeftUpLeg',
  leftLowerLeg: 'LeftLeg',
  leftFoot: 'LeftFoot',
  leftToes: 'LeftToeBase',
  rightUpperLeg: 'RightUpLeg',
  rightLowerLeg: 'RightLeg',
  rightFoot: 'RightFoot',
  rightToes: 'RightToeBase',
  leftThumb1: 'LeftHandThumb1',
  leftThumb2: 'LeftHandThumb2',
  leftThumb3: 'LeftHandThumb3',
  leftIndex1: 'LeftHandIndex1',
  leftIndex2: 'LeftHandIndex2',
  leftIndex3: 'LeftHandIndex3',
  leftMiddle1: 'LeftHandMiddle1',
  leftMiddle2: 'LeftHandMiddle2',
  leftMiddle3: 'LeftHandMiddle3',
  leftRing1: 'LeftHandRing1',
  leftRing2: 'LeftHandRing2',
  leftRing3: 'LeftHandRing3',
  leftPinky1: 'LeftHandPinky1',
  leftPinky2: 'LeftHandPinky2',
  leftPinky3: 'LeftHandPinky3',
  rightThumb1: 'RightHandThumb1',
  rightThumb2: 'RightHandThumb2',
  rightThumb3: 'RightHandThumb3',
  rightIndex1: 'RightHandIndex1',
  rightIndex2: 'RightHandIndex2',
  rightIndex3: 'RightHandIndex3',
  rightMiddle1: 'RightHandMiddle1',
  rightMiddle2: 'RightHandMiddle2',
  rightMiddle3: 'RightHandMiddle3',
  rightRing1: 'RightHandRing1',
  rightRing2: 'RightHandRing2',
  rightRing3: 'RightHandRing3',
  rightPinky1: 'RightHandPinky1',
  rightPinky2: 'RightHandPinky2',
  rightPinky3: 'RightHandPinky3'
};

function prefixBoneMap(prefix: string): Record<HumanoitCanonicalJoint, string> {
  const out = {} as Record<HumanoitCanonicalJoint, string>;
  for (const [k, v] of Object.entries(MIXAMO_BASE_BONES) as Array<[HumanoitCanonicalJoint, string]>) {
    out[k] = `${prefix}${v}`;
  }
  return out;
}

/**
 * Exact game skeleton naming profiles matching Humanoit's `src/rig/game.js` & `bone-names.js`.
 */
export const HUMANOIT_RIG_PROFILES: Record<HumanoitRigProfile, HumanoitRigProfileInfo> = {
  mixamo: {
    id: 'mixamo',
    label: 'Mixamo (Standard)',
    engineHint: 'Three.js / WebGL / Blender glTF',
    bones: prefixBoneMap('mixamorig')
  },
  mixamoColon: {
    id: 'mixamoColon',
    label: 'Mixamo (: Colon)',
    engineHint: 'Adobe Mixamo FBX / Maya',
    bones: prefixBoneMap('mixamorig:')
  },
  godot: {
    id: 'godot',
    label: 'Godot 4 Humanoid',
    engineHint: 'Godot 4.x SkeletonProfileHumanoid',
    bones: {
      hips: 'Hips',
      spine: 'Spine',
      chest: 'Chest',
      upperChest: 'UpperChest',
      neck: 'Neck',
      head: 'Head',
      leftShoulder: 'LeftShoulder',
      leftUpperArm: 'LeftUpperArm',
      leftLowerArm: 'LeftLowerArm',
      leftHand: 'LeftHand',
      rightShoulder: 'RightShoulder',
      rightUpperArm: 'RightUpperArm',
      rightLowerArm: 'RightLowerArm',
      rightHand: 'RightHand',
      leftUpperLeg: 'LeftUpperLeg',
      leftLowerLeg: 'LeftLowerLeg',
      leftFoot: 'LeftFoot',
      leftToes: 'LeftToes',
      rightUpperLeg: 'RightUpperLeg',
      rightLowerLeg: 'RightLowerLeg',
      rightFoot: 'RightFoot',
      rightToes: 'RightToes',
      leftThumb1: 'LeftThumbMetacarpal',
      leftThumb2: 'LeftThumbProximal',
      leftThumb3: 'LeftThumbDistal',
      leftIndex1: 'LeftIndexProximal',
      leftIndex2: 'LeftIndexIntermediate',
      leftIndex3: 'LeftIndexDistal',
      leftMiddle1: 'LeftMiddleProximal',
      leftMiddle2: 'LeftMiddleIntermediate',
      leftMiddle3: 'LeftMiddleDistal',
      leftRing1: 'LeftRingProximal',
      leftRing2: 'LeftRingIntermediate',
      leftRing3: 'LeftRingDistal',
      leftPinky1: 'LeftLittleProximal',
      leftPinky2: 'LeftLittleIntermediate',
      leftPinky3: 'LeftLittleDistal',
      rightThumb1: 'RightThumbMetacarpal',
      rightThumb2: 'RightThumbProximal',
      rightThumb3: 'RightThumbDistal',
      rightIndex1: 'RightIndexProximal',
      rightIndex2: 'RightIndexIntermediate',
      rightIndex3: 'RightIndexDistal',
      rightMiddle1: 'RightMiddleProximal',
      rightMiddle2: 'RightMiddleIntermediate',
      rightMiddle3: 'RightMiddleDistal',
      rightRing1: 'RightRingProximal',
      rightRing2: 'RightRingIntermediate',
      rightRing3: 'RightRingDistal',
      rightPinky1: 'RightLittleProximal',
      rightPinky2: 'RightLittleIntermediate',
      rightPinky3: 'RightLittleDistal'
    }
  },
  ue5: {
    id: 'ue5',
    label: 'UE5 Mannequin',
    engineHint: 'Unreal Engine 5 Manny / Quinn IK Retargeter',
    bones: {
      hips: 'pelvis',
      spine: 'spine_01',
      chest: 'spine_03',
      upperChest: 'spine_05',
      neck: 'neck_01',
      head: 'head',
      leftShoulder: 'clavicle_l',
      leftUpperArm: 'upperarm_l',
      leftLowerArm: 'lowerarm_l',
      leftHand: 'hand_l',
      rightShoulder: 'clavicle_r',
      rightUpperArm: 'upperarm_r',
      rightLowerArm: 'lowerarm_r',
      rightHand: 'hand_r',
      leftUpperLeg: 'thigh_l',
      leftLowerLeg: 'calf_l',
      leftFoot: 'foot_l',
      leftToes: 'ball_l',
      rightUpperLeg: 'thigh_r',
      rightLowerLeg: 'calf_r',
      rightFoot: 'foot_r',
      rightToes: 'ball_r',
      leftThumb1: 'thumb_01_l',
      leftThumb2: 'thumb_02_l',
      leftThumb3: 'thumb_03_l',
      leftIndex1: 'index_01_l',
      leftIndex2: 'index_02_l',
      leftIndex3: 'index_03_l',
      leftMiddle1: 'middle_01_l',
      leftMiddle2: 'middle_02_l',
      leftMiddle3: 'middle_03_l',
      leftRing1: 'ring_01_l',
      leftRing2: 'ring_02_l',
      leftRing3: 'ring_03_l',
      leftPinky1: 'pinky_01_l',
      leftPinky2: 'pinky_02_l',
      leftPinky3: 'pinky_03_l',
      rightThumb1: 'thumb_01_r',
      rightThumb2: 'thumb_02_r',
      rightThumb3: 'thumb_03_r',
      rightIndex1: 'index_01_r',
      rightIndex2: 'index_02_r',
      rightIndex3: 'index_03_r',
      rightMiddle1: 'middle_01_r',
      rightMiddle2: 'middle_02_r',
      rightMiddle3: 'middle_03_r',
      rightRing1: 'ring_01_r',
      rightRing2: 'ring_02_r',
      rightRing3: 'ring_03_r',
      rightPinky1: 'pinky_01_r',
      rightPinky2: 'pinky_02_r',
      rightPinky3: 'pinky_03_r'
    }
  },
  unity: {
    id: 'unity',
    label: 'Unity Mecanim',
    engineHint: 'Unity Humanoid Avatar Auto-Configure',
    bones: {
      hips: 'Hips',
      spine: 'Spine',
      chest: 'Chest',
      upperChest: 'UpperChest',
      neck: 'Neck',
      head: 'Head',
      leftShoulder: 'LeftShoulder',
      leftUpperArm: 'LeftUpperArm',
      leftLowerArm: 'LeftLowerArm',
      leftHand: 'LeftHand',
      rightShoulder: 'RightShoulder',
      rightUpperArm: 'RightUpperArm',
      rightLowerArm: 'RightLowerArm',
      rightHand: 'RightHand',
      leftUpperLeg: 'LeftUpperLeg',
      leftLowerLeg: 'LeftLowerLeg',
      leftFoot: 'LeftFoot',
      leftToes: 'LeftToes',
      rightUpperLeg: 'RightUpperLeg',
      rightLowerLeg: 'RightLowerLeg',
      rightFoot: 'RightFoot',
      rightToes: 'RightToes',
      leftThumb1: 'LeftThumbProximal',
      leftThumb2: 'LeftThumbIntermediate',
      leftThumb3: 'LeftThumbDistal',
      leftIndex1: 'LeftIndexProximal',
      leftIndex2: 'LeftIndexIntermediate',
      leftIndex3: 'LeftIndexDistal',
      leftMiddle1: 'LeftMiddleProximal',
      leftMiddle2: 'LeftMiddleIntermediate',
      leftMiddle3: 'LeftMiddleDistal',
      leftRing1: 'LeftRingProximal',
      leftRing2: 'LeftRingIntermediate',
      leftRing3: 'LeftRingDistal',
      leftPinky1: 'LeftLittleProximal',
      leftPinky2: 'LeftLittleIntermediate',
      leftPinky3: 'LeftLittleDistal',
      rightThumb1: 'RightThumbProximal',
      rightThumb2: 'RightThumbIntermediate',
      rightThumb3: 'RightThumbDistal',
      rightIndex1: 'RightIndexProximal',
      rightIndex2: 'RightIndexIntermediate',
      rightIndex3: 'RightIndexDistal',
      rightMiddle1: 'RightMiddleProximal',
      rightMiddle2: 'RightMiddleIntermediate',
      rightMiddle3: 'RightMiddleDistal',
      rightRing1: 'RightRingProximal',
      rightRing2: 'RightRingIntermediate',
      rightRing3: 'RightRingDistal',
      rightPinky1: 'RightLittleProximal',
      rightPinky2: 'RightLittleIntermediate',
      rightPinky3: 'RightLittleDistal'
    }
  }
};

function normalizeBoneKey(raw: string): string {
  return raw
    .replace(/^mixamorig[:_]?/i, '')
    .replace(/^armature[|:/_]/i, '')
    .replace(/[^a-zA-Z0-9]/g, '')
    .toLowerCase();
}

const REVERSE_BONE_LOOKUP: Map<string, HumanoitCanonicalJoint> = (() => {
  const map = new Map<string, HumanoitCanonicalJoint>();
  for (const prof of Object.values(HUMANOIT_RIG_PROFILES)) {
    for (const [canon, targetName] of Object.entries(prof.bones) as Array<[HumanoitCanonicalJoint, string]>) {
      map.set(normalizeBoneKey(targetName), canon);
      map.set(normalizeBoneKey(canon), canon);
    }
  }

  // Additional aliases from ModelScaper Procedural Humanoid, AutoRigger, Blender Rigify & UE4/UE5
  const extraAliases: Record<string, HumanoitCanonicalJoint> = {
    pelvis: 'hips',
    roothips: 'hips',
    spine01: 'spine',
    spine02: 'chest',
    spine1: 'chest',
    spine03: 'chest',
    spine2: 'upperChest',
    spine04: 'upperChest',
    spine05: 'upperChest',
    neck01: 'neck',
    shoulderl: 'leftShoulder',
    claviclel: 'leftShoulder',
    shoulderr: 'rightShoulder',
    clavicler: 'rightShoulder',
    upperarml: 'leftUpperArm',
    arml: 'leftUpperArm',
    upperarmr: 'rightUpperArm',
    armr: 'rightUpperArm',
    forearml: 'leftLowerArm',
    lowerarml: 'leftLowerArm',
    elbow_l: 'leftLowerArm',
    elbowl: 'leftLowerArm',
    forearmr: 'rightLowerArm',
    lowerarmr: 'rightLowerArm',
    elbowr: 'rightLowerArm',
    wristl: 'leftHand',
    handl: 'leftHand',
    wristr: 'rightHand',
    handr: 'rightHand',
    uplegl: 'leftUpperLeg',
    thighl: 'leftUpperLeg',
    uplegr: 'rightUpperLeg',
    thighr: 'rightUpperLeg',
    legl: 'leftLowerLeg',
    kneel: 'leftLowerLeg',
    calfl: 'leftLowerLeg',
    shinl: 'leftLowerLeg',
    legr: 'rightLowerLeg',
    kneer: 'rightLowerLeg',
    calfr: 'rightLowerLeg',
    shinr: 'rightLowerLeg',
    anklel: 'leftFoot',
    footl: 'leftFoot',
    ankler: 'rightFoot',
    footr: 'rightFoot',
    toel: 'leftToes',
    toebasel: 'leftToes',
    balll: 'leftToes',
    toer: 'rightToes',
    toebaser: 'rightToes',
    ballr: 'rightToes',
    // Procedural humanoid finger chains (`finger_l_0_0`..`finger_r_4_2`)
    fingerl00: 'leftThumb1',
    fingerl01: 'leftThumb2',
    fingerl02: 'leftThumb3',
    fingerl10: 'leftIndex1',
    fingerl11: 'leftIndex2',
    fingerl12: 'leftIndex3',
    fingerl20: 'leftMiddle1',
    fingerl21: 'leftMiddle2',
    fingerl22: 'leftMiddle3',
    fingerl30: 'leftRing1',
    fingerl31: 'leftRing2',
    fingerl32: 'leftRing3',
    fingerl40: 'leftPinky1',
    fingerl41: 'leftPinky2',
    fingerl42: 'leftPinky3',
    fingerr00: 'rightThumb1',
    fingerr01: 'rightThumb2',
    fingerr02: 'rightThumb3',
    fingerr10: 'rightIndex1',
    fingerr11: 'rightIndex2',
    fingerr12: 'rightIndex3',
    fingerr20: 'rightMiddle1',
    fingerr21: 'rightMiddle2',
    fingerr22: 'rightMiddle3',
    fingerr30: 'rightRing1',
    fingerr31: 'rightRing2',
    fingerr32: 'rightRing3',
    fingerr40: 'rightPinky1',
    fingerr41: 'rightPinky2',
    fingerr42: 'rightPinky3'
  };

  for (const [alias, canon] of Object.entries(extraAliases)) {
    map.set(normalizeBoneKey(alias), canon);
  }

  return map;
})();

/**
 * Remaps skeleton bone names across any Mixamo, UE5, Godot, Unity, or Procedural hierarchy
 * to the chosen `HumanoitRigProfile`. Stores `userData.originalBoneName` on first pass so
 * repeated profile switches are lossless and non-destructive.
 */
export function remapObjectBoneNames(
  root: THREE.Object3D,
  profile: HumanoitRigProfile
): { renamedCount: number; sampleNames: string[] } {
  const targetMap = HUMANOIT_RIG_PROFILES[profile]?.bones ?? HUMANOIT_RIG_PROFILES.mixamo.bones;
  let renamedCount = 0;
  const sampleNames: string[] = [];

  root.traverse((node) => {
    if (node === root) return;
    if (node instanceof THREE.Mesh || node instanceof THREE.Line || node instanceof THREE.Points) return;
    if (
      node.userData.isGearGroup ||
      node.userData.isHumanoitGarment ||
      node.userData.isHumanoitHair ||
      node.userData.isHumanoitMarkers ||
      node.name.startsWith('gear_anchor_') ||
      node.name.startsWith('socket_')
    ) {
      return;
    }

    const sourceName =
      typeof node.userData.originalBoneName === 'string' && node.userData.originalBoneName
        ? node.userData.originalBoneName
        : node.name;
    if (!sourceName) return;

    const canonical = REVERSE_BONE_LOOKUP.get(normalizeBoneKey(sourceName));
    if (!canonical) return;

    // Only rename real THREE.Bone instances or procedural rig joint groups
    const isBoneLike = node instanceof THREE.Bone || node.type === 'Group' || node.type === 'Object3D';
    if (!isBoneLike) return;

    if (!node.userData.originalBoneName) {
      node.userData.originalBoneName = sourceName;
    }

    const mappedName = targetMap[canonical];
    if (mappedName) {
      node.name = mappedName;
      renamedCount++;
      if (sampleNames.length < 8 && !sampleNames.includes(mappedName)) {
        sampleNames.push(mappedName);
      }
    }
  });

  return { renamedCount, sampleNames };
}

/**
 * Generates Humanoit's downloadable `measurements.csv`
 * (`parameter,target_m,fitted_cm,min_m,max_m` including derived `eye_height`,
 * `arm_span`, `inseam`, `step_length`, and `capsule_radius`).
 */
export function buildHumanoitMeasurementsCsv(measurements: BodyMeasurements, name: string): string {
  const h = measurements.heightM || 1.75;
  const shoulder = measurements.shoulderWidthM || 0.46;
  const chest = measurements.chestM || 0.96;
  const waist = measurements.waistM || 0.80;
  const hips = measurements.hipsM || 0.94;
  const arm = measurements.armLengthM || 0.74;
  const leg = measurements.legLengthM || 0.88;
  const hand = measurements.handSizeM || 0.19;
  const foot = measurements.footSizeM || 0.27;
  const headRatio = measurements.headToBodyRatio || 7.5;

  // Derived anthropometric & game-controller capsule parameters (matching Humanoit measurements table)
  const headHeight = h / Math.max(2.5, headRatio);
  const eyeHeight = Math.max(0.25, h - headHeight * 0.48);
  const armSpan = shoulder + arm * 2.0;
  const inseam = leg * 0.91;
  const stepLength = inseam * 0.82;
  const maxTorsoRadius = Math.max(shoulder * 0.52, chest / (Math.PI * 2), hips / (Math.PI * 2));
  const capsuleRadius = Math.max(0.16, Number((maxTorsoRadius * 1.08).toFixed(4)));

  const safeSlug = (name || 'humanoit_character')
    .trim()
    .replace(/[,\r\n"]+/g, ' ')
    .slice(0, 64);

  const rows: Array<[string, number, number, number]> = [
    ['height', h, 0.4, 4.0],
    ['shoulder_width', shoulder, 0.2, 1.2],
    ['chest_circumference', chest, 0.3, 2.0],
    ['waist_circumference', waist, 0.25, 1.8],
    ['hip_circumference', hips, 0.3, 1.9],
    ['arm_length', arm, 0.2, 1.6],
    ['leg_length', leg, 0.2, 2.0],
    ['hand_length', hand, 0.06, 0.4],
    ['foot_length', foot, 0.08, 0.55],
    ['head_height', headHeight, 0.12, 0.55],
    ['eye_height', eyeHeight, 0.35, 3.8],
    ['arm_span', armSpan, 0.5, 4.2],
    ['inseam', inseam, 0.18, 1.85],
    ['step_length', stepLength, 0.15, 1.55],
    ['capsule_radius', capsuleRadius, 0.12, 0.85]
  ];

  const lines = ['parameter,target_m,fitted_cm,min_m,max_m'];
  for (const [param, valM, minM, maxM] of rows) {
    const cm = valM * 100;
    lines.push(`${param},${valM.toFixed(4)},${cm.toFixed(1)},${minM.toFixed(2)},${maxM.toFixed(2)}`);
  }
  // Preserve character label in final mass row metadata without breaking numeric parsers on standard columns
  const weightKg = measurements.weightKg || 74;
  lines.push(`mass_kg_${safeSlug.replace(/[^a-zA-Z0-9_]+/g, '_').toLowerCase()},${weightKg.toFixed(2)},${(weightKg * 100).toFixed(1)},10.00,400.00`);

  return `${lines.join('\n')}\n`;
}

function asRecord(v: unknown): Record<string, unknown> | null {
  return typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

function numInRange(v: unknown, min: number, max: number, autoCmToM = false): number | undefined {
  if (typeof v !== 'number' || !Number.isFinite(v)) return undefined;
  let val = v;
  // Native `.humanoit` project files sometimes store measurements in centimetres (e.g. height: 172)
  if (autoCmToM && val > max * 4 && val <= max * 115) {
    val = val / 100;
  }
  return THREE.MathUtils.clamp(val, min, max);
}

function hexColorOrUndef(v: unknown): string | undefined {
  if (typeof v !== 'string') return undefined;
  const s = v.trim();
  return /^#[0-9a-fA-F]{3,8}$/.test(s) ? s : undefined;
}

const VALID_HAIR_STYLES = new Set<string>([
  'none',
  'layered_waves',
  'anime_locks',
  'textured_bob',
  'side_part',
  'crew_cut',
  'buzz_cut',
  'high_ponytail',
  'hollywood_curls',
  'ringlets'
]);

const VALID_CURL_PRESETS = new Set<string>(['blowout', 'hollywood', 'beach', 'ringlets', 'coils']);
const VALID_TOPS = new Set<string>(['none', 'foldover_sweater', 'tailored_jacket', 'fitted_crop', 'draped_tunic']);
const VALID_BOTTOMS = new Set<string>(['none', 'knife_pleated_skirt', 'tailored_trousers', 'athletic_shorts']);
const VALID_ACCESSORIES = new Set<string>(['none', 'knee_ribbon_bow', 'silver_choker']);
const VALID_WEAVES = new Set<string>(['wool_knit', 'twill', 'silk_satin', 'cotton', 'denim']);
const VALID_RIG_PROFILES = new Set<string>(['mixamo', 'mixamoColon', 'godot', 'ue5', 'unity']);

export type ParsedHumanoitProject = Partial<{
  name: string;
  measurements: Partial<BodyMeasurements>;
  humanoit: Partial<HumanoitSpec>;
}>;

/**
 * Safely parses `.humanoit` JSON project/preset files (both upstream Humanoit Studio JSON
 * and ModelScaper `AssetSpec` / `HumanoitSpec` snapshots) into clean `AssetSpec` overrides.
 */
export function parseHumanoitProjectJson(jsonText: string): ParsedHumanoitProject {
  const parsed: unknown = JSON.parse(jsonText);
  const doc = asRecord(parsed);
  if (!doc) {
    throw new Error('Invalid .humanoit project: expected a JSON object.');
  }

  const result: ParsedHumanoitProject = {};

  const rawName = doc.name ?? asRecord(doc.character)?.name ?? asRecord(doc.meta)?.name;
  if (typeof rawName === 'string' && rawName.trim()) {
    result.name = rawName.trim().slice(0, 80);
  }

  // 1. Measurements (supports ModelScaper keys & upstream Humanoit snake_case / cm keys)
  const measSrc = asRecord(doc.measurements) ?? asRecord(asRecord(doc.body)?.measurements) ?? asRecord(doc.body);
  if (measSrc) {
    const m: Partial<BodyMeasurements> = {};
    const heightM = numInRange(measSrc.heightM ?? measSrc.height ?? measSrc.stature, 0.4, 4.0, true);
    const shoulderWidthM = numInRange(
      measSrc.shoulderWidthM ?? measSrc.shoulder_width ?? measSrc.shoulderWidth ?? measSrc.shoulders,
      0.2,
      1.2,
      true
    );
    const chestM = numInRange(measSrc.chestM ?? measSrc.chest ?? measSrc.chest_circumference, 0.3, 2.0, true);
    const waistM = numInRange(measSrc.waistM ?? measSrc.waist ?? measSrc.waist_circumference, 0.25, 1.8, true);
    const hipsM = numInRange(measSrc.hipsM ?? measSrc.hips ?? measSrc.hip_circumference, 0.3, 1.9, true);
    const armLengthM = numInRange(measSrc.armLengthM ?? measSrc.arm_length ?? measSrc.armLength, 0.2, 1.6, true);
    const legLengthM = numInRange(measSrc.legLengthM ?? measSrc.leg_length ?? measSrc.legLength, 0.2, 2.0, true);
    const handSizeM = numInRange(measSrc.handSizeM ?? measSrc.hand_length, 0.06, 0.4, true);
    const footSizeM = numInRange(measSrc.footSizeM ?? measSrc.foot_length, 0.08, 0.55, true);
    const headToBodyRatio = numInRange(measSrc.headToBodyRatio, 2.5, 9.0, false);
    const weightKg = numInRange(measSrc.weightKg ?? measSrc.weight ?? measSrc.mass_kg, 10, 400, false);

    if (heightM !== undefined) m.heightM = heightM;
    if (shoulderWidthM !== undefined) m.shoulderWidthM = shoulderWidthM;
    if (chestM !== undefined) m.chestM = chestM;
    if (waistM !== undefined) m.waistM = waistM;
    if (hipsM !== undefined) m.hipsM = hipsM;
    if (armLengthM !== undefined) m.armLengthM = armLengthM;
    if (legLengthM !== undefined) m.legLengthM = legLengthM;
    if (handSizeM !== undefined) m.handSizeM = handSizeM;
    if (footSizeM !== undefined) m.footSizeM = footSizeM;
    if (headToBodyRatio !== undefined) m.headToBodyRatio = headToBodyRatio;
    if (weightKg !== undefined) m.weightKg = weightKg;

    if (Object.keys(m).length > 0) {
      result.measurements = m;
    }
  }

  // 2. Humanoit Studio Spec (supports nested `doc.humanoit` or top-level Humanoit sections)
  const hSrc = asRecord(doc.humanoit) ?? doc;
  const hOut: Partial<HumanoitSpec> = { enabled: true };

  // Face sculpt
  const faceSrc = asRecord(hSrc.faceSculpt) ?? asRecord(hSrc.face) ?? asRecord(asRecord(hSrc.sculpt)?.face);
  if (faceSrc) {
    hOut.faceSculpt = {
      noseLength: numInRange(faceSrc.noseLength ?? faceSrc.nose_length, -1, 1) ?? 0,
      noseBridge: numInRange(faceSrc.noseBridge ?? faceSrc.nose_bridge, -1, 1) ?? 0,
      jawWidth: numInRange(faceSrc.jawWidth ?? faceSrc.jaw_width, -1, 1) ?? 0,
      chinLength: numInRange(faceSrc.chinLength ?? faceSrc.chin_length ?? faceSrc.chin, -1, 1) ?? 0,
      cheekbones: numInRange(faceSrc.cheekbones ?? faceSrc.cheek_fullness, -1, 1) ?? 0,
      browRidge: numInRange(faceSrc.browRidge ?? faceSrc.brow_ridge, -1, 1) ?? 0,
      lipFullness: numInRange(faceSrc.lipFullness ?? faceSrc.lip_fullness ?? faceSrc.lips, -1, 1) ?? 0
    };
  }

  // Hair groom
  const hairSrc = asRecord(hSrc.hair) ?? asRecord(hSrc.groom);
  if (hairSrc) {
    const rawStyle = String(hairSrc.style ?? hairSrc.preset ?? '').trim();
    const mappedStyle: HumanoitHairStyle = VALID_HAIR_STYLES.has(rawStyle)
      ? (rawStyle as HumanoitHairStyle)
      : /bob/i.test(rawStyle)
        ? 'textured_bob'
        : /ponytail/i.test(rawStyle)
          ? 'high_ponytail'
          : /anime/i.test(rawStyle)
            ? 'anime_locks'
            : /ringlet/i.test(rawStyle)
              ? 'ringlets'
              : /hollywood/i.test(rawStyle)
                ? 'hollywood_curls'
                : /crew/i.test(rawStyle)
                  ? 'crew_cut'
                  : /buzz/i.test(rawStyle)
                    ? 'buzz_cut'
                    : /part/i.test(rawStyle)
                      ? 'side_part'
                      : rawStyle
                        ? 'layered_waves'
                        : 'none';

    const rawCurl = String(hairSrc.curlPreset ?? hairSrc.curl ?? 'hollywood').trim();
    const curlPreset = (VALID_CURL_PRESETS.has(rawCurl) ? rawCurl : 'hollywood') as HumanoitSpec['hair']['curlPreset'];

    hOut.hair = {
      style: mappedStyle,
      curlPreset,
      length: numInRange(hairSrc.length, 0.4, 1.8) ?? 1.0,
      volume: numInRange(hairSrc.volume, 0.5, 1.6) ?? 1.0,
      baseColor: hexColorOrUndef(hairSrc.baseColor ?? hairSrc.rootColor) ?? '#3b271c',
      tipColor: hexColorOrUndef(hairSrc.tipColor) ?? '#6b442a',
      streakColor: hexColorOrUndef(hairSrc.streakColor) ?? '#8b5cf6',
      streakRatio: numInRange(hairSrc.streakRatio, 0, 0.6) ?? 0.0
    };
  }

  // Pattern garments
  const garmSrc = asRecord(hSrc.garment) ?? asRecord(hSrc.garments) ?? asRecord(hSrc.outfit);
  if (garmSrc) {
    const rawTop = String(garmSrc.top ?? 'none').trim();
    const rawBottom = String(garmSrc.bottom ?? 'none').trim();
    const rawAcc = String(garmSrc.accessory ?? 'none').trim();
    const rawWeave = String(garmSrc.fabricWeave ?? garmSrc.weave ?? 'wool_knit').trim();

    const top = (
      VALID_TOPS.has(rawTop)
        ? rawTop
        : /sweater/i.test(rawTop)
          ? 'foldover_sweater'
          : /jacket/i.test(rawTop)
            ? 'tailored_jacket'
            : /crop/i.test(rawTop)
              ? 'fitted_crop'
              : /tunic/i.test(rawTop)
                ? 'draped_tunic'
                : 'none'
    ) as HumanoitSpec['garment']['top'];

    const bottom = (
      VALID_BOTTOMS.has(rawBottom)
        ? rawBottom
        : /skirt|pleat/i.test(rawBottom)
          ? 'knife_pleated_skirt'
          : /trouser|pant/i.test(rawBottom)
            ? 'tailored_trousers'
            : /short/i.test(rawBottom)
              ? 'athletic_shorts'
              : 'none'
    ) as HumanoitSpec['garment']['bottom'];

    const accessory = (
      VALID_ACCESSORIES.has(rawAcc)
        ? rawAcc
        : /ribbon|bow/i.test(rawAcc)
          ? 'knee_ribbon_bow'
          : /choker/i.test(rawAcc)
            ? 'silver_choker'
            : 'none'
    ) as HumanoitSpec['garment']['accessory'];

    const fabricWeave = (VALID_WEAVES.has(rawWeave) ? rawWeave : 'wool_knit') as FabricWeave;

    hOut.garment = {
      top,
      bottom,
      accessory,
      pleatCount: Math.round(numInRange(garmSrc.pleatCount ?? garmSrc.pleats, 8, 32) ?? 16),
      pleatDepth: numInRange(garmSrc.pleatDepth, 0.1, 1.0) ?? 0.45,
      skirtLength: numInRange(garmSrc.skirtLength, 0.24, 0.72) ?? 0.42,
      skirtFlare: numInRange(garmSrc.skirtFlare, 0.05, 0.65) ?? 0.28,
      topColor: hexColorOrUndef(garmSrc.topColor) ?? '#1e293b',
      bottomColor: hexColorOrUndef(garmSrc.bottomColor) ?? '#334155',
      accentColor: hexColorOrUndef(garmSrc.accentColor) ?? '#38bdf8',
      fabricWeave
    };
  }

  const rawRig = String(hSrc.rigProfile ?? asRecord(hSrc.rig)?.profile ?? '').trim();
  if (VALID_RIG_PROFILES.has(rawRig)) {
    hOut.rigProfile = rawRig as HumanoitRigProfile;
  }
  if (typeof hSrc.showLandmarks === 'boolean') {
    hOut.showLandmarks = hSrc.showLandmarks;
  }
  if (typeof hSrc.companionUrl === 'string' && hSrc.companionUrl.trim()) {
    hOut.companionUrl = hSrc.companionUrl.trim();
  }

  result.humanoit = hOut;
  return result;
}

/**
 * Resolves a normalized `HumanoitSpec` with defaults from an `AssetSpec`.
 */
export function resolveAssetHumanoitSpec(spec: Pick<AssetSpec, 'humanoit'>): HumanoitSpec {
  return {
    enabled: spec.humanoit?.enabled ?? false,
    faceSculpt: {
      noseLength: spec.humanoit?.faceSculpt?.noseLength ?? 0,
      noseBridge: spec.humanoit?.faceSculpt?.noseBridge ?? 0,
      jawWidth: spec.humanoit?.faceSculpt?.jawWidth ?? 0,
      chinLength: spec.humanoit?.faceSculpt?.chinLength ?? 0,
      cheekbones: spec.humanoit?.faceSculpt?.cheekbones ?? 0,
      browRidge: spec.humanoit?.faceSculpt?.browRidge ?? 0,
      lipFullness: spec.humanoit?.faceSculpt?.lipFullness ?? 0
    },
    hair: {
      style: spec.humanoit?.hair?.style ?? 'none',
      curlPreset: spec.humanoit?.hair?.curlPreset ?? 'hollywood',
      length: spec.humanoit?.hair?.length ?? 1.0,
      volume: spec.humanoit?.hair?.volume ?? 1.0,
      baseColor: spec.humanoit?.hair?.baseColor ?? '#3b271c',
      tipColor: spec.humanoit?.hair?.tipColor ?? '#6b442a',
      streakColor: spec.humanoit?.hair?.streakColor ?? '#8b5cf6',
      streakRatio: spec.humanoit?.hair?.streakRatio ?? 0.0
    },
    garment: {
      top: spec.humanoit?.garment?.top ?? 'none',
      bottom: spec.humanoit?.garment?.bottom ?? 'none',
      accessory: spec.humanoit?.garment?.accessory ?? 'none',
      pleatCount: spec.humanoit?.garment?.pleatCount ?? 16,
      pleatDepth: spec.humanoit?.garment?.pleatDepth ?? 0.45,
      skirtLength: spec.humanoit?.garment?.skirtLength ?? 0.42,
      skirtFlare: spec.humanoit?.garment?.skirtFlare ?? 0.28,
      topColor: spec.humanoit?.garment?.topColor ?? '#1e293b',
      bottomColor: spec.humanoit?.garment?.bottomColor ?? '#334155',
      accentColor: spec.humanoit?.garment?.accentColor ?? '#38bdf8',
      fabricWeave: spec.humanoit?.garment?.fabricWeave ?? 'wool_knit'
    },
    bodyTemplate: spec.humanoit?.bodyTemplate ?? 'athletic',
    heightPinned: spec.humanoit?.heightPinned ?? true,
    ageYears: spec.humanoit?.ageYears ?? 28,
    variationSeed: spec.humanoit?.variationSeed ?? 101,
    irisColor: spec.humanoit?.irisColor ?? '#5b7c99',
    nailLength: spec.humanoit?.nailLength ?? 0.15,
    showMeasureGuide: spec.humanoit?.showMeasureGuide ?? false,
    poseFrozen: spec.humanoit?.poseFrozen ?? false,
    rigProfile: spec.humanoit?.rigProfile ?? 'mixamo',
    showLandmarks: spec.humanoit?.showLandmarks ?? false,
    companionUrl: spec.humanoit?.companionUrl ?? 'http://localhost:5848'
  };
}

/**
 * Serializes the active character's measurements, Humanoit sculpt/hair/garment/rig state,
 * hand poses, expression, and wardrobe into an editable `.humanoit` JSON project file.
 */
export function serializeHumanoitProjectJson(spec: AssetSpec): string {
  const h = resolveAssetHumanoitSpec(spec);
  return JSON.stringify(
    {
      format: 'humanoit.project',
      version: '1.4.0',
      generator: 'ModelScaper Studio (Humanoit-compatible)',
      exportedAt: new Date().toISOString(),
      name: spec.name,
      measurements: spec.measurements,
      style: spec.style,
      expression: spec.expression,
      handPoseLeft: spec.handPoseLeft,
      handPoseRight: spec.handPoseRight,
      activeClipId: spec.activeClipId,
      selectedPackClipIds: spec.selectedPackClipIds ?? [],
      humanoit: h,
      gear: spec.gear
    },
    null,
    2
  );
}

/**
 * Generates deterministic seeded body & face variation (Humanoit v1.4 MCP/Editor feature #99),
 * respecting `heightPinned` when true.
 */
export function computeSeededHumanoitVariation(
  seed: number,
  currentMeasurements: BodyMeasurements,
  heightPinned = true
): {
  measurements: BodyMeasurements;
  faceSculpt: HumanoitSpec['faceSculpt'];
} {
  let s = (Math.abs(Math.floor(seed)) || 1) % 2147483647;
  const nextRand = () => {
    s = (s * 48271) % 2147483647;
    return (s - 1) / 2147483646;
  };
  const bip = (amp: number) => Number(((nextRand() * 2 - 1) * amp).toFixed(3));
  const h = heightPinned
    ? currentMeasurements.heightM
    : Number(THREE.MathUtils.clamp(1.72 + bip(0.16), 1.48, 2.02).toFixed(3));
  const hs = h / 1.75;

  return {
    measurements: {
      ...currentMeasurements,
      heightM: h,
      shoulderWidthM: Number(THREE.MathUtils.clamp((0.45 + bip(0.055)) * hs, 0.34, 0.62).toFixed(3)),
      chestM: Number(THREE.MathUtils.clamp((0.95 + bip(0.11)) * hs, 0.74, 1.24).toFixed(3)),
      waistM: Number(THREE.MathUtils.clamp((0.78 + bip(0.10)) * hs, 0.58, 1.12).toFixed(3)),
      hipsM: Number(THREE.MathUtils.clamp((0.94 + bip(0.10)) * hs, 0.76, 1.22).toFixed(3)),
      armLengthM: Number(THREE.MathUtils.clamp((0.74 + bip(0.04)) * hs, 0.56, 0.94).toFixed(3)),
      legLengthM: Number(THREE.MathUtils.clamp((0.88 + bip(0.05)) * hs, 0.68, 1.12).toFixed(3))
    },
    faceSculpt: {
      noseLength: bip(0.55),
      noseBridge: bip(0.5),
      jawWidth: bip(0.6),
      chinLength: bip(0.5),
      cheekbones: bip(0.6),
      browRidge: bip(0.5),
      lipFullness: bip(0.55)
    }
  };
}

