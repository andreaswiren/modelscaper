import * as THREE from 'three';

export type ExternalRigSource = 'embedded' | 'auto_rigged' | 'none';

export interface ExternalMeshDiagnostics {
  rigSource: ExternalRigSource;
  boneCount: number;
  hasMixamoMap: boolean;
  isTPoseDetected: boolean;
  armElevationDeg: number;
  triangleCount: number;
  vertexCount: number;
  heightM: number;
  widthM: number;
  depthM: number;
  symmetryScore: number; // 0..1 left-right X symmetry score
  watertightHint: boolean;
}

export interface AutoRigOptions {
  rigFamily?: string;
}

export interface AutoRigResult {
  rigged: boolean;
  boneCount: number;
  skinnedMeshes: THREE.SkinnedMesh[];
  bones: THREE.Bone[];
  rootBone: THREE.Bone | null;
  isTPoseDetected: boolean;
  armElevationDeg: number;
  summary: string;
}

const BONE_IDX = {
  HIPS: 0,
  SPINE: 1,
  SPINE1: 2,
  SPINE2: 3,
  NECK: 4,
  HEAD: 5,
  LEFT_SHOULDER: 6,
  LEFT_ARM: 7,
  LEFT_FOREARM: 8,
  LEFT_HAND: 9,
  RIGHT_SHOULDER: 10,
  RIGHT_ARM: 11,
  RIGHT_FOREARM: 12,
  RIGHT_HAND: 13,
  LEFT_UPLEG: 14,
  LEFT_LEG: 15,
  LEFT_FOOT: 16,
  LEFT_TOEBASE: 17,
  RIGHT_UPLEG: 18,
  RIGHT_LEG: 19,
  RIGHT_FOOT: 20,
  RIGHT_TOEBASE: 21
} as const;

const BONE_NAMES: readonly string[] = [
  'mixamorigHips',
  'mixamorigSpine',
  'mixamorigSpine1',
  'mixamorigSpine2',
  'mixamorigNeck',
  'mixamorigHead',
  'mixamorigLeftShoulder',
  'mixamorigLeftArm',
  'mixamorigLeftForeArm',
  'mixamorigLeftHand',
  'mixamorigRightShoulder',
  'mixamorigRightArm',
  'mixamorigRightForeArm',
  'mixamorigRightHand',
  'mixamorigLeftUpLeg',
  'mixamorigLeftLeg',
  'mixamorigLeftFoot',
  'mixamorigLeftToeBase',
  'mixamorigRightUpLeg',
  'mixamorigRightLeg',
  'mixamorigRightFoot',
  'mixamorigRightToeBase'
];

const BONE_PARENTS: readonly number[] = [
  -1, // Hips
  BONE_IDX.HIPS, // Spine
  BONE_IDX.SPINE, // Spine1
  BONE_IDX.SPINE1, // Spine2
  BONE_IDX.SPINE2, // Neck
  BONE_IDX.NECK, // Head
  BONE_IDX.SPINE2, // LeftShoulder
  BONE_IDX.LEFT_SHOULDER, // LeftArm
  BONE_IDX.LEFT_ARM, // LeftForeArm
  BONE_IDX.LEFT_FOREARM, // LeftHand
  BONE_IDX.SPINE2, // RightShoulder
  BONE_IDX.RIGHT_SHOULDER, // RightArm
  BONE_IDX.RIGHT_ARM, // RightForeArm
  BONE_IDX.RIGHT_FOREARM, // RightHand
  BONE_IDX.HIPS, // LeftUpLeg
  BONE_IDX.LEFT_UPLEG, // LeftLeg
  BONE_IDX.LEFT_LEG, // LeftFoot
  BONE_IDX.LEFT_FOOT, // LeftToeBase
  BONE_IDX.HIPS, // RightUpLeg
  BONE_IDX.RIGHT_UPLEG, // RightLeg
  BONE_IDX.RIGHT_LEG, // RightFoot
  BONE_IDX.RIGHT_FOOT // RightToeBase
];

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  if (Math.abs(edge1 - edge0) < 1e-8) return x >= edge1 ? 1 : 0;
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Distance from point (px, py, pz) to segment A->B (where D = B - A and lenSq = |D|^2) */
function pointToSegmentDist(
  px: number,
  py: number,
  pz: number,
  ax: number,
  ay: number,
  az: number,
  dx: number,
  dy: number,
  dz: number,
  lenSq: number
): number {
  const vx = px - ax;
  const vy = py - ay;
  const vz = pz - az;
  let t = 0;
  if (lenSq > 1e-12) {
    t = (vx * dx + vy * dy + vz * dz) / lenSq;
    if (t < 0) t = 0;
    else if (t > 1) t = 1;
  }
  const ex = vx - dx * t;
  const ey = vy - dy * t;
  const ez = vz - dz * t;
  return Math.sqrt(ex * ex + ey * ey + ez * ez);
}

interface PoseAndBoundsAnalysis {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  width: number;
  height: number;
  depth: number;
  cx: number;
  cz: number;
  isTPoseDetected: boolean;
  armElevationDeg: number;
  shoulderX: number;
  shoulderY: number;
  shoulderZ: number;
  elbowX: number;
  elbowY: number;
  elbowZ: number;
  wristX: number;
  wristY: number;
  wristZ: number;
  handLen: number;
  crotchY: number;
  torsoZ: number;
  hipLegX: number;
  kneeLegX: number;
  ankleLegX: number;
  legZ: number;
  ankleZ: number;
  toeForward: number;
}

function hasCoreMixamoBoneMap(bones: THREE.Object3D[]): boolean {
  if (bones.length < 7) return false;
  let hasHips = false;
  let hasSpine = false;
  let hasHead = false;
  let hasLeftArm = false;
  let hasRightArm = false;
  let hasLeftUpLeg = false;
  let hasRightUpLeg = false;

  for (const b of bones) {
    const n = b.name;
    if (!hasHips && /mixamorig:?hips$|^hips$|^pelvis$|def.?hips/i.test(n)) hasHips = true;
    if (!hasSpine && /mixamorig:?spine\d*$|^spine|spine_0?1|upper.?chest|chest/i.test(n)) hasSpine = true;
    if (!hasHead && /mixamorig:?head$|^head$|def.?head/i.test(n)) hasHead = true;
    if (!hasLeftArm && /mixamorig:?leftarm$|upperarm.?l$|left.?upper.?arm|arm.?l$/i.test(n)) hasLeftArm = true;
    if (!hasRightArm && /mixamorig:?rightarm$|upperarm.?r$|right.?upper.?arm|arm.?r$/i.test(n)) hasRightArm = true;
    if (!hasLeftUpLeg && /mixamorig:?leftupleg$|thigh.?l$|left.?thigh|upleg.?l$/i.test(n)) hasLeftUpLeg = true;
    if (!hasRightUpLeg && /mixamorig:?rightupleg$|thigh.?r$|right.?thigh|upleg.?r$/i.test(n)) hasRightUpLeg = true;
  }

  return hasHips && hasSpine && hasHead && hasLeftArm && hasRightArm && hasLeftUpLeg && hasRightUpLeg;
}

/**
 * Analyzes an arbitrary flat array of xyz coordinates (in either world space or modelRoot local space)
 * to extract exact anatomical landmarks, T-pose/A-pose arm elevation, and crotch/leg geometry.
 */
function analyzeHumanoidPointCloud(coords: Float32Array, vertexCount: number): PoseAndBoundsAnalysis {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  for (let i = 0; i < vertexCount; i++) {
    const o = i * 3;
    const x = coords[o];
    const y = coords[o + 1];
    const z = coords[o + 2];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }

  if (!Number.isFinite(minX) || vertexCount === 0) {
    return {
      minX: 0,
      maxX: 0,
      minY: 0,
      maxY: 0,
      minZ: 0,
      maxZ: 0,
      width: 0,
      height: 0,
      depth: 0,
      cx: 0,
      cz: 0,
      isTPoseDetected: false,
      armElevationDeg: 0,
      shoulderX: 0,
      shoulderY: 0,
      shoulderZ: 0,
      elbowX: 0,
      elbowY: 0,
      elbowZ: 0,
      wristX: 0,
      wristY: 0,
      wristZ: 0,
      handLen: 0,
      crotchY: 0,
      torsoZ: 0,
      hipLegX: 0,
      kneeLegX: 0,
      ankleLegX: 0,
      legZ: 0,
      ankleZ: 0,
      toeForward: 0
    };
  }

  const width = maxX - minX;
  const height = maxY - minY;
  const depth = maxZ - minZ;
  const invH = height > 1e-6 ? 1 / height : 1;
  const cx = (minX + maxX) * 0.5;
  const cz = (minZ + maxZ) * 0.5;

  // Pass 2: Core torso Z, crotch split bands, upper-body wings, legs, and feet
  let torsoZSum = 0;
  let torsoZCount = 0;

  // 20 horizontal bands across yn in [0.36, 0.56) for crotch split detection
  const CROTCH_BANDS = 20;
  const crotchCenterCounts = new Int32Array(CROTCH_BANDS);
  const crotchThighCounts = new Int32Array(CROTCH_BANDS);

  // Upper wing radial profile (|x - cx| / h)
  let maxWingAx = 0;
  let innerShoulderYSum = 0;
  let innerShoulderZSum = 0;
  let innerShoulderCount = 0;

  let tPoseWingCount = 0;
  let totalWingCount = 0;

  // Leg X/Z accumulators
  let upperLegAbsXSum = 0;
  let upperLegZSum = 0;
  let upperLegCount = 0;
  let ankleAbsXSum = 0;
  let ankleZSum = 0;
  let ankleCount = 0;
  let footMaxZ = -Infinity;

  for (let i = 0; i < vertexCount; i++) {
    const o = i * 3;
    const x = coords[o];
    const y = coords[o + 1];
    const z = coords[o + 2];
    const yn = (y - minY) * invH;
    const ax = Math.abs(x - cx) * invH;

    // Core torso Z
    if (yn >= 0.48 && yn <= 0.80 && ax < 0.11) {
      torsoZSum += z;
      torsoZCount++;
    }

    // Crotch split bands: yn in [0.36, 0.56)
    if (yn >= 0.36 && yn < 0.56) {
      const band = Math.min(CROTCH_BANDS - 1, Math.floor(((yn - 0.36) / 0.20) * CROTCH_BANDS));
      if (ax < 0.022) {
        crotchCenterCounts[band]++;
      } else if (ax >= 0.035 && ax <= 0.16) {
        crotchThighCounts[band]++;
      }
    }

    // Wing vertices (upper body outstretched arms)
    if (yn >= 0.32 && yn <= 0.92 && ax > 0.16) {
      if (ax > maxWingAx) maxWingAx = ax;
      totalWingCount++;
      if (yn >= 0.68 && yn <= 0.88) {
        tPoseWingCount++;
      }
      if (ax >= 0.16 && ax <= 0.23 && yn >= 0.68 && yn <= 0.88) {
        innerShoulderYSum += y;
        innerShoulderZSum += z;
        innerShoulderCount++;
      }
    }

    // Upper thigh & ankle geometry
    if (yn >= 0.30 && yn <= 0.46 && ax >= 0.015 && ax <= 0.17) {
      upperLegAbsXSum += ax;
      upperLegZSum += z;
      upperLegCount++;
    }
    if (yn >= 0.04 && yn <= 0.14 && ax >= 0.015 && ax <= 0.19) {
      ankleAbsXSum += ax;
      ankleZSum += z;
      ankleCount++;
    }
    if (yn <= 0.065 && ax <= 0.20) {
      if (z > footMaxZ) footMaxZ = z;
    }
  }

  const torsoZ = torsoZCount > 0 ? torsoZSum / torsoZCount : cz;

  // Detect crotch split Y by scanning upward for where the central gap closes
  let crotchYn = 0.475;
  let foundGapBelow = false;
  for (let b = 0; b < CROTCH_BANDS; b++) {
    const c = crotchCenterCounts[b];
    const t = crotchThighCounts[b];
    if (t >= 4 && c <= Math.max(1, t * 0.08)) {
      foundGapBelow = true;
    } else if (foundGapBelow && c >= Math.max(3, t * 0.14)) {
      // Confirm next band also has pelvis vertices if available
      const nextOk =
        b + 1 >= CROTCH_BANDS ||
        crotchCenterCounts[b + 1] >= Math.max(2, crotchThighCounts[b + 1] * 0.10);
      if (nextOk) {
        crotchYn = 0.36 + ((b + 0.5) / CROTCH_BANDS) * 0.20;
        break;
      }
    }
  }
  crotchYn = clamp(crotchYn, 0.42, 0.53);
  const crotchY = minY + crotchYn * height;

  // Shoulder & outer/mid wing coordinates (Pass 3 if wing vertices exist)
  const shoulderXNorm = clamp(maxWingAx > 0.26 ? 0.125 : 0.115, 0.095, 0.155);
  const shoulderX = shoulderXNorm * height;

  let shoulderYn = 0.815;
  let shoulderZ = torsoZ;
  if (innerShoulderCount >= 6) {
    shoulderYn = clamp((innerShoulderYSum / innerShoulderCount - minY) * invH, 0.76, 0.86);
    shoulderZ = innerShoulderZSum / innerShoulderCount;
  }
  const shoulderY = minY + shoulderYn * height;

  let elbowX = shoulderX + 0.155 * height;
  let elbowY = shoulderY - 0.04 * height;
  let elbowZ = shoulderZ - 0.01 * height;
  let wristX = shoulderX + 0.30 * height;
  let wristY = shoulderY - 0.08 * height;
  let wristZ = shoulderZ;
  let handLen = 0.085 * height;
  let armElevationDeg = -45;
  let isTPoseDetected = false;

  if (maxWingAx > 0.21 && totalWingCount >= 12) {
    const outerThresh = Math.max(0.19, maxWingAx * 0.80);
    const midLo = lerp(shoulderXNorm, maxWingAx, 0.36);
    const midHi = lerp(shoulderXNorm, maxWingAx, 0.60);

    let outerXSum = 0;
    let outerYSum = 0;
    let outerZSum = 0;
    let outerCount = 0;

    let midYSum = 0;
    let midZSum = 0;
    let midCount = 0;

    for (let i = 0; i < vertexCount; i++) {
      const o = i * 3;
      const x = coords[o];
      const y = coords[o + 1];
      const z = coords[o + 2];
      const yn = (y - minY) * invH;
      if (yn < 0.30 || yn > 0.94) continue;
      const ax = Math.abs(x - cx) * invH;
      if (ax >= outerThresh) {
        outerXSum += ax;
        outerYSum += y;
        outerZSum += z;
        outerCount++;
      } else if (ax >= midLo && ax <= midHi) {
        midYSum += y;
        midZSum += z;
        midCount++;
      }
    }

    const tipAx = outerCount > 0 ? Math.max(outerXSum / outerCount, maxWingAx * 0.90) : maxWingAx;
    const tipX = tipAx * height;
    const tipY = outerCount > 0 ? clamp(outerYSum / outerCount, minY + 0.34 * height, minY + 0.92 * height) : shoulderY;
    const tipZ = outerCount > 0 ? outerZSum / outerCount : shoulderZ;

    const armVecX = Math.max(0.05 * height, tipX - shoulderX);
    const armVecY = tipY - shoulderY;
    const armVecZ = tipZ - shoulderZ;
    const fullArmLen = Math.hypot(armVecX, armVecY, armVecZ);

    // Wrist sits ~82% along shoulder->fingertip (hand is ~18% of total arm reach)
    handLen = clamp(fullArmLen * 0.18, 0.06 * height, 0.115 * height);
    const wristFrac = clamp((fullArmLen - handLen) / Math.max(1e-6, fullArmLen), 0.72, 0.88);

    wristX = shoulderX + armVecX * wristFrac;
    wristY = shoulderY + armVecY * wristFrac;
    wristZ = shoulderZ + armVecZ * wristFrac;

    // Elbow at ~47% along shoulder->wrist, blended gently with measured mid-wing height/depth
    const linElbowX = lerp(shoulderX, wristX, 0.47);
    const linElbowY = lerp(shoulderY, wristY, 0.47);
    const linElbowZ = lerp(shoulderZ, wristZ, 0.47);
    elbowX = linElbowX;
    if (midCount >= 8) {
      const measMidY = clamp(midYSum / midCount, Math.min(shoulderY, wristY) - 0.05 * height, Math.max(shoulderY, wristY) + 0.05 * height);
      const measMidZ = midZSum / midCount;
      elbowY = lerp(linElbowY, measMidY, 0.55);
      elbowZ = lerp(linElbowZ, measMidZ, 0.55);
    } else {
      elbowY = linElbowY;
      elbowZ = linElbowZ;
    }

    const rawElev = (Math.atan2(wristY - shoulderY, Math.max(1e-5, wristX - shoulderX)) * 180) / Math.PI;
    armElevationDeg = Math.round(rawElev * 10) / 10;

    const widthToHeight = width * invH;
    const tPoseWingRatio = totalWingCount > 0 ? tPoseWingCount / totalWingCount : 0;
    isTPoseDetected =
      widthToHeight > 0.55 && tPoseWingRatio >= 0.35 && armElevationDeg >= -20 && armElevationDeg <= 22;
  } else {
    // Narrow arms-at-sides pose fallback
    const droopRad = (-62 * Math.PI) / 180;
    const upperLen = 0.175 * height;
    const lowerLen = 0.155 * height;
    elbowX = shoulderX + Math.cos(droopRad) * upperLen;
    elbowY = shoulderY + Math.sin(droopRad) * upperLen;
    elbowZ = shoulderZ - 0.01 * height;
    wristX = elbowX + Math.cos(droopRad - 0.1) * lowerLen;
    wristY = elbowY + Math.sin(droopRad - 0.1) * lowerLen;
    wristZ = shoulderZ + 0.015 * height;
    armElevationDeg = -62;
    isTPoseDetected = false;
  }

  const rawHipLegX = upperLegCount >= 8 ? (upperLegAbsXSum / upperLegCount) * height : 0.068 * height;
  const hipLegX = clamp(rawHipLegX, 0.045 * height, 0.095 * height);
  const rawAnkleLegX = ankleCount >= 6 ? (ankleAbsXSum / ankleCount) * height : hipLegX;
  const ankleLegX = clamp(rawAnkleLegX, 0.045 * height, 0.135 * height);
  const kneeLegX = lerp(hipLegX, ankleLegX, 0.5);

  const legZ = upperLegCount >= 8 ? upperLegZSum / upperLegCount : torsoZ;
  const ankleZ = ankleCount >= 6 ? ankleZSum / ankleCount : legZ;
  const measuredToeFwd = Number.isFinite(footMaxZ) ? (footMaxZ - ankleZ) * 0.65 : 0.075 * height;
  const toeForward = clamp(measuredToeFwd, 0.055 * height, 0.105 * height);

  return {
    minX,
    maxX,
    minY,
    maxY,
    minZ,
    maxZ,
    width,
    height,
    depth,
    cx,
    cz,
    isTPoseDetected,
    armElevationDeg,
    shoulderX,
    shoulderY,
    shoulderZ,
    elbowX,
    elbowY,
    elbowZ,
    wristX,
    wristY,
    wristZ,
    handLen,
    crotchY,
    torsoZ,
    hipLegX,
    kneeLegX,
    ankleLegX,
    legZ,
    ankleZ,
    toeForward
  };
}

/**
 * Estimates left-right X symmetry score in [0..1] from up to 1500 sampled world-space vertices.
 * Uses a 3D spatial hash grid for fast O(N) nearest-mirror lookup.
 */
function computeSymmetryScore(
  sampleCoords: Float32Array,
  sampleCount: number,
  cx: number,
  height: number
): number {
  if (sampleCount < 12 || height < 1e-5) return 0;

  const cellSize = Math.max(1e-4, height * 0.055);
  const invCell = 1 / cellSize;
  const grid = new Map<string, number[]>();

  let leftCount = 0;
  let rightCount = 0;

  for (let i = 0; i < sampleCount; i++) {
    const o = i * 3;
    const x = sampleCoords[o];
    const y = sampleCoords[o + 1];
    const z = sampleCoords[o + 2];
    if (x >= cx) leftCount++;
    else rightCount++;

    const gx = Math.floor(x * invCell);
    const gy = Math.floor(y * invCell);
    const gz = Math.floor(z * invCell);
    const key = `${gx},${gy},${gz}`;
    let bucket = grid.get(key);
    if (!bucket) {
      bucket = [];
      grid.set(key, bucket);
    }
    bucket.push(i);
  }

  let totalNormDist = 0;
  const maxSearchDist = height * 0.18;
  const maxSearchDistSq = maxSearchDist * maxSearchDist;

  for (let i = 0; i < sampleCount; i++) {
    const o = i * 3;
    const mx = 2 * cx - sampleCoords[o];
    const my = sampleCoords[o + 1];
    const mz = sampleCoords[o + 2];

    const gx = Math.floor(mx * invCell);
    const gy = Math.floor(my * invCell);
    const gz = Math.floor(mz * invCell);

    let bestDistSq = maxSearchDistSq;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dz = -1; dz <= 1; dz++) {
          const bucket = grid.get(`${gx + dx},${gy + dy},${gz + dz}`);
          if (!bucket) continue;
          for (let j = 0; j < bucket.length; j++) {
            const idx = bucket[j] * 3;
            const ex = sampleCoords[idx] - mx;
            const ey = sampleCoords[idx + 1] - my;
            const ez = sampleCoords[idx + 2] - mz;
            const dSq = ex * ex + ey * ey + ez * ez;
            if (dSq < bestDistSq) bestDistSq = dSq;
          }
        }
      }
    }
    totalNormDist += Math.sqrt(bestDistSq) / height;
  }

  const avgNormDist = totalNormDist / sampleCount;
  const mirrorMatch = clamp(1 - avgNormDist / 0.13, 0, 1);
  const balance = 1 - Math.abs(leftCount - rightCount) / sampleCount;
  return Math.round(clamp(mirrorMatch * 0.8 + balance * 0.2, 0, 1) * 1000) / 1000;
}

/**
 * Fast heuristic check for closed/watertight geometry on indexed meshes.
 * Counts undirected edge incidences up to 35k triangles (tolerating minor UV seam splits).
 */
function estimateWatertightHint(
  meshes: THREE.Mesh[],
  triangleCount: number,
  widthM: number,
  heightM: number,
  depthM: number
): boolean {
  if (triangleCount < 4 || widthM < 1e-4 || heightM < 1e-4 || depthM < 1e-4) return false;
  if (triangleCount > 35000) {
    // Skip heavy edge-table scan on ultra-dense meshes; use non-degenerate closed-volume hint
    return true;
  }

  let totalEdges = 0;
  let boundaryEdges = 0;
  let checkedIndexed = false;

  for (const mesh of meshes) {
    const geo = mesh.geometry;
    const index = geo?.index;
    const pos = geo?.attributes?.position;
    if (!index || !pos || pos.count > 1000000) continue;

    checkedIndexed = true;
    const arr = index.array;
    const triLen = Math.floor(arr.length / 3) * 3;
    const edgeCounts = new Map<number, number>();

    for (let i = 0; i < triLen; i += 3) {
      const a = arr[i];
      const b = arr[i + 1];
      const c = arr[i + 2];

      const k0 = a < b ? a * 1048576 + b : b * 1048576 + a;
      const k1 = b < c ? b * 1048576 + c : c * 1048576 + b;
      const k2 = c < a ? c * 1048576 + a : a * 1048576 + c;

      edgeCounts.set(k0, (edgeCounts.get(k0) ?? 0) + 1);
      edgeCounts.set(k1, (edgeCounts.get(k1) ?? 0) + 1);
      edgeCounts.set(k2, (edgeCounts.get(k2) ?? 0) + 1);
    }

    totalEdges += edgeCounts.size;
    for (const count of edgeCounts.values()) {
      if (count === 1) boundaryEdges++;
    }
  }

  if (!checkedIndexed || totalEdges === 0) {
    return triangleCount >= 12;
  }
  // Allow up to 12% UV-seam split edges on indexed glTF meshes
  return boundaryEdges / totalEdges < 0.12;
}

/**
 * Inspects a loaded external GLB character hierarchy (embedded, auto-rigged, or static) and computes
 * real world-space bounding dimensions, topology stats, Mixamo bone map coverage, symmetry score,
 * watertightness hint, and T-pose / A-pose arm elevation diagnostics.
 */
export function analyzeExternalGlbMesh(
  root: THREE.Object3D,
  bones: THREE.Object3D[],
  rigSource: ExternalRigSource
): ExternalMeshDiagnostics {
  root.updateMatrixWorld(true);

  const meshes: THREE.Mesh[] = [];
  let vertexCount = 0;
  let triangleCount = 0;

  root.traverse((node) => {
    if (node instanceof THREE.Mesh && node.geometry?.attributes?.position) {
      const pos = node.geometry.attributes.position;
      if (pos.count === 0) return;
      meshes.push(node);
      vertexCount += pos.count;
      triangleCount += node.geometry.index
        ? Math.floor(node.geometry.index.count / 3)
        : Math.floor(pos.count / 3);
    }
  });

  // Collect world-space vertices (exact bounds + uniformly strided samples across full mesh)
  const MAX_SYM_SAMPLES = 1500;
  const symStride = Math.max(1, Math.ceil(vertexCount / MAX_SYM_SAMPLES));
  const symCoords = new Float32Array(Math.min(vertexCount, MAX_SYM_SAMPLES) * 3);
  let symCount = 0;

  // For pose analysis, uniformly sample up to 24000 vertices across all meshes
  const MAX_POSE_SAMPLES = 24000;
  const poseStride = Math.max(1, Math.ceil(vertexCount / MAX_POSE_SAMPLES));
  const poseCoords = new Float32Array(Math.min(vertexCount, MAX_POSE_SAMPLES) * 3);
  let poseCount = 0;

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;

  const tmpV = new THREE.Vector3();
  let globalVertIdx = 0;

  for (const mesh of meshes) {
    const pos = mesh.geometry.attributes.position;
    const mat = mesh.matrixWorld;
    const count = pos.count;
    for (let i = 0; i < count; i++, globalVertIdx++) {
      tmpV.fromBufferAttribute(pos, i).applyMatrix4(mat);
      const x = tmpV.x;
      const y = tmpV.y;
      const z = tmpV.z;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;

      if (symCount < MAX_SYM_SAMPLES && globalVertIdx % symStride === 0) {
        const so = symCount * 3;
        symCoords[so] = x;
        symCoords[so + 1] = y;
        symCoords[so + 2] = z;
        symCount++;
      }
      if (poseCount < MAX_POSE_SAMPLES && globalVertIdx % poseStride === 0) {
        const po = poseCount * 3;
        poseCoords[po] = x;
        poseCoords[po + 1] = y;
        poseCoords[po + 2] = z;
        poseCount++;
      }
    }
  }

  const widthM = Number.isFinite(minX) ? maxX - minX : 0;
  const heightM = Number.isFinite(minY) ? maxY - minY : 0;
  const depthM = Number.isFinite(minZ) ? maxZ - minZ : 0;
  const cx = Number.isFinite(minX) ? (minX + maxX) * 0.5 : 0;

  const poseAnalysis = analyzeHumanoidPointCloud(poseCoords, poseCount);
  const symmetryScore = computeSymmetryScore(symCoords, symCount, cx, heightM);
  const watertightHint = estimateWatertightHint(meshes, triangleCount, widthM, heightM, depthM);
  const hasMixamoMap = hasCoreMixamoBoneMap(bones);

  return {
    rigSource,
    boneCount: bones.length,
    hasMixamoMap,
    isTPoseDetected: poseAnalysis.isTPoseDetected,
    armElevationDeg: poseAnalysis.armElevationDeg,
    triangleCount,
    vertexCount,
    heightM: Math.round(heightM * 1000) / 1000,
    widthM: Math.round(widthM * 1000) / 1000,
    depthM: Math.round(depthM * 1000) / 1000,
    symmetryScore,
    watertightHint
  };
}

/**
 * Automatically converts a static unrigged humanoid GLB (T-pose or A-pose, 0 bones, 0 SkinnedMeshes)
 * into a live, animated 22-bone Mixamo-compatible `THREE.SkinnedMesh` character in `modelRoot` local space.
 *
 * Works seamlessly across arbitrary model scales (metres, centimetres, unit-cube) and nested glTF
 * mesh hierarchies, with anatomical region-aware capsule-segment skin weights preventing cross-leg
 * pull and arm-to-ribcage stretch.
 */
export function autoRigStaticHumanoidGlb(
  modelRoot: THREE.Object3D,
  _options?: AutoRigOptions
): AutoRigResult {
  let hasExistingSkinned = false;
  const staticMeshes: THREE.Mesh[] = [];

  modelRoot.traverse((node) => {
    if (node instanceof THREE.SkinnedMesh) {
      hasExistingSkinned = true;
    } else if (node instanceof THREE.Mesh && node.geometry?.attributes?.position) {
      if (node.geometry.attributes.position.count > 0) {
        staticMeshes.push(node);
      }
    }
  });

  if (hasExistingSkinned || staticMeshes.length === 0) {
    return {
      rigged: false,
      boneCount: 0,
      skinnedMeshes: [],
      bones: [],
      rootBone: null,
      isTPoseDetected: false,
      armElevationDeg: 0,
      summary: hasExistingSkinned
        ? 'Skipped auto-rigging: model already contains SkinnedMesh(es).'
        : 'Skipped auto-rigging: no static meshes found.'
    };
  }

  let totalVerts = 0;
  for (const mesh of staticMeshes) {
    totalVerts += mesh.geometry.attributes.position.count;
  }

  if (totalVerts === 0) {
    return {
      rigged: false,
      boneCount: 0,
      skinnedMeshes: [],
      bones: [],
      rootBone: null,
      isTPoseDetected: false,
      armElevationDeg: 0,
      summary: 'Skipped auto-rigging: static meshes have 0 vertices.'
    };
  }

  // Transform all static vertices into modelRoot local space (and auto-correct +-90° / 180° yaw if wingspan is along Z or character faces -Z!)
  const allCoords = new Float32Array(totalVerts * 3);
  const meshVertOffsets = new Int32Array(staticMeshes.length);
  const tmpV = new THREE.Vector3();

  const populateAllCoords = () => {
    modelRoot.updateMatrixWorld(true);
    const invRoot = modelRoot.matrixWorld.clone().invert();
    let cursor = 0;
    for (let m = 0; m < staticMeshes.length; m++) {
      meshVertOffsets[m] = cursor;
      const m2r = new THREE.Matrix4().multiplyMatrices(invRoot, staticMeshes[m].matrixWorld);
      const posAttr = staticMeshes[m].geometry.attributes.position;
      const count = posAttr.count;
      for (let i = 0; i < count; i++, cursor++) {
        tmpV.fromBufferAttribute(posAttr, i).applyMatrix4(m2r);
        const o = cursor * 3;
        allCoords[o] = tmpV.x;
        allCoords[o + 1] = tmpV.y;
        allCoords[o + 2] = tmpV.z;
      }
    }
  };

  populateAllCoords();

  // Check if static T-pose / A-pose mesh arrived facing +X, -X, or -Z (common in raw Tripo3D / Meshy unrigged GLBs)
  {
    let bMinY = Infinity;
    let bMaxY = -Infinity;
    for (let i = 0; i < totalVerts; i++) {
      const y = allCoords[i * 3 + 1];
      if (y < bMinY) bMinY = y;
      if (y > bMaxY) bMaxY = y;
    }
    const rawH = bMaxY - bMinY;
    if (rawH > 1e-5) {
      let uMinX = Infinity;
      let uMaxX = -Infinity;
      let uMinZ = Infinity;
      let uMaxZ = -Infinity;
      let footSumX = 0;
      let footSumZ = 0;
      let footN = 0;
      let shinSumX = 0;
      let shinSumZ = 0;
      let shinN = 0;

      for (let i = 0; i < totalVerts; i++) {
        const o = i * 3;
        const x = allCoords[o];
        const yn = (allCoords[o + 1] - bMinY) / rawH;
        const z = allCoords[o + 2];
        if (yn >= 0.36 && yn <= 0.88) {
          if (x < uMinX) uMinX = x;
          if (x > uMaxX) uMaxX = x;
          if (z < uMinZ) uMinZ = z;
          if (z > uMaxZ) uMaxZ = z;
        }
        if (yn <= 0.085) {
          footSumX += x;
          footSumZ += z;
          footN++;
        } else if (yn >= 0.12 && yn <= 0.24) {
          shinSumX += x;
          shinSumZ += z;
          shinN++;
        }
      }

      const upperSpanX = uMaxX - uMinX;
      const upperSpanZ = uMaxZ - uMinZ;
      let yawAlign = 0;

      if (Number.isFinite(upperSpanX) && Number.isFinite(upperSpanZ) && upperSpanZ > upperSpanX * 1.18) {
        // Arms/shoulders extend along Z instead of X -> character faces +X or -X
        const toeDeltaX =
          footN > 4 && shinN > 4 ? footSumX / footN - shinSumX / shinN : 0;
        // Facing +X (toes protrude toward +X) -> rotate -90° around Y so +X maps to +Z and anatomical left (-Z) maps to +X
        yawAlign = toeDeltaX >= -0.002 * rawH ? -Math.PI / 2 : Math.PI / 2;
      } else if (footN > 4 && shinN > 4) {
        const toeDeltaZ = footSumZ / footN - shinSumZ / shinN;
        if (toeDeltaZ < -0.014 * rawH) {
          // Arms along X, but toes clearly point -Z -> rotate 180° around Y so character faces +Z
          yawAlign = Math.PI;
        }
      }

      if (Math.abs(yawAlign) > 0.01) {
        const rotMat = new THREE.Matrix4().makeRotationY(yawAlign);
        for (const child of modelRoot.children) {
          child.applyMatrix4(rotMat);
        }
        populateAllCoords();
      }
    }
  }

  const info = analyzeHumanoidPointCloud(allCoords, totalVerts);
  const h = info.height;
  if (h < 1e-5) {
    return {
      rigged: false,
      boneCount: 0,
      skinnedMeshes: [],
      bones: [],
      rootBone: null,
      isTPoseDetected: false,
      armElevationDeg: 0,
      summary: 'Skipped auto-rigging: degenerate mesh height.'
    };
  }

  // ---------------------------------------------------------------------------
  // 1. Place all 22 Mixamo joints in modelRoot local space (+Y up, +Z forward, +X left, -X right)
  // ---------------------------------------------------------------------------
  const cx = info.cx;
  const minY = info.minY;
  const maxY = info.maxY;
  const crotchY = info.crotchY;
  const hipsY = minY + clamp((crotchY - minY) / h + 0.045, 0.48, 0.56) * h;
  const shoulderY = info.shoulderY;
  const neckY = minY + clamp((shoulderY - minY) / h + 0.035, 0.82, 0.88) * h;
  const headY = minY + clamp((neckY - minY) / h + 0.048, 0.87, 0.93) * h;

  const spineY = lerp(hipsY, neckY, 0.25);
  const spine1Y = lerp(hipsY, neckY, 0.52);
  const spine2Y = lerp(hipsY, neckY, 0.78);
  const torsoZ = info.torsoZ;

  const kneeY = minY + 0.275 * h;
  const ankleY = minY + 0.052 * h;
  const toeY = minY + 0.015 * h;
  const upLegY = hipsY - 0.02 * h;

  const jx = new Float64Array(22);
  const jy = new Float64Array(22);
  const jz = new Float64Array(22);

  const setJoint = (idx: number, x: number, y: number, z: number) => {
    jx[idx] = x;
    jy[idx] = y;
    jz[idx] = z;
  };

  // Spine & Head chain
  setJoint(BONE_IDX.HIPS, cx, hipsY, torsoZ);
  setJoint(BONE_IDX.SPINE, cx, spineY, torsoZ);
  setJoint(BONE_IDX.SPINE1, cx, spine1Y, torsoZ);
  setJoint(BONE_IDX.SPINE2, cx, spine2Y, torsoZ);
  setJoint(BONE_IDX.NECK, cx, neckY, torsoZ);
  setJoint(BONE_IDX.HEAD, cx, headY, torsoZ);

  // Left Arm (+X in Mixamo +Z forward space)
  setJoint(BONE_IDX.LEFT_SHOULDER, cx + info.shoulderX * 0.42, shoulderY - 0.01 * h, info.shoulderZ);
  setJoint(BONE_IDX.LEFT_ARM, cx + info.shoulderX, shoulderY, info.shoulderZ);
  setJoint(BONE_IDX.LEFT_FOREARM, cx + info.elbowX, info.elbowY, info.elbowZ);
  setJoint(BONE_IDX.LEFT_HAND, cx + info.wristX, info.wristY, info.wristZ);

  // Right Arm (-X in Mixamo +Z forward space)
  setJoint(BONE_IDX.RIGHT_SHOULDER, cx - info.shoulderX * 0.42, shoulderY - 0.01 * h, info.shoulderZ);
  setJoint(BONE_IDX.RIGHT_ARM, cx - info.shoulderX, shoulderY, info.shoulderZ);
  setJoint(BONE_IDX.RIGHT_FOREARM, cx - info.elbowX, info.elbowY, info.elbowZ);
  setJoint(BONE_IDX.RIGHT_HAND, cx - info.wristX, info.wristY, info.wristZ);

  // Left Leg (+X)
  setJoint(BONE_IDX.LEFT_UPLEG, cx + info.hipLegX, upLegY, info.legZ);
  setJoint(BONE_IDX.LEFT_LEG, cx + info.kneeLegX, kneeY, info.legZ + 0.008 * h);
  setJoint(BONE_IDX.LEFT_FOOT, cx + info.ankleLegX, ankleY, info.ankleZ);
  setJoint(BONE_IDX.LEFT_TOEBASE, cx + info.ankleLegX, toeY, info.ankleZ + info.toeForward);

  // Right Leg (-X)
  setJoint(BONE_IDX.RIGHT_UPLEG, cx - info.hipLegX, upLegY, info.legZ);
  setJoint(BONE_IDX.RIGHT_LEG, cx - info.kneeLegX, kneeY, info.legZ + 0.008 * h);
  setJoint(BONE_IDX.RIGHT_FOOT, cx - info.ankleLegX, ankleY, info.ankleZ);
  setJoint(BONE_IDX.RIGHT_TOEBASE, cx - info.ankleLegX, toeY, info.ankleZ + info.toeForward);

  // Build THREE.Bone hierarchy with local offsets relative to parent bone
  const bones: THREE.Bone[] = new Array(22);
  for (let i = 0; i < 22; i++) {
    const bone = new THREE.Bone();
    bone.name = BONE_NAMES[i];
    bones[i] = bone;
  }
  for (let i = 0; i < 22; i++) {
    const pIdx = BONE_PARENTS[i];
    if (pIdx < 0) {
      bones[i].position.set(jx[i], jy[i], jz[i]);
    } else {
      bones[i].position.set(jx[i] - jx[pIdx], jy[i] - jy[pIdx], jz[i] - jz[pIdx]);
      bones[pIdx].add(bones[i]);
    }
  }
  const rootBone = bones[BONE_IDX.HIPS];

  // ---------------------------------------------------------------------------
  // 2. Build 22 anatomical capsule segments (A -> B) in modelRoot local space
  // ---------------------------------------------------------------------------
  const segAx = new Float64Array(22);
  const segAy = new Float64Array(22);
  const segAz = new Float64Array(22);
  const segDx = new Float64Array(22);
  const segDy = new Float64Array(22);
  const segDz = new Float64Array(22);
  const segLenSq = new Float64Array(22);

  const setSeg = (idx: number, ax: number, ay: number, az: number, bx: number, by: number, bz: number) => {
    segAx[idx] = ax;
    segAy[idx] = ay;
    segAz[idx] = az;
    const dx = bx - ax;
    const dy = by - ay;
    const dz = bz - az;
    segDx[idx] = dx;
    segDy[idx] = dy;
    segDz[idx] = dz;
    segLenSq[idx] = dx * dx + dy * dy + dz * dz;
  };

  const setSegJoints = (idx: number, aIdx: number, bIdx: number) => {
    setSeg(idx, jx[aIdx], jy[aIdx], jz[aIdx], jx[bIdx], jy[bIdx], jz[bIdx]);
  };

  // Spine/Head segments
  setSeg(BONE_IDX.HIPS, cx, hipsY - 0.03 * h, torsoZ, cx, spineY, torsoZ);
  setSegJoints(BONE_IDX.SPINE, BONE_IDX.SPINE, BONE_IDX.SPINE1);
  setSegJoints(BONE_IDX.SPINE1, BONE_IDX.SPINE1, BONE_IDX.SPINE2);
  setSegJoints(BONE_IDX.SPINE2, BONE_IDX.SPINE2, BONE_IDX.NECK);
  setSegJoints(BONE_IDX.NECK, BONE_IDX.NECK, BONE_IDX.HEAD);
  setSeg(BONE_IDX.HEAD, cx, headY, torsoZ, cx, Math.max(headY + 0.04 * h, maxY - 0.015 * h), torsoZ);

  // Left Arm segments (hand extends along forearm->hand direction by handLen)
  setSegJoints(BONE_IDX.LEFT_SHOULDER, BONE_IDX.LEFT_SHOULDER, BONE_IDX.LEFT_ARM);
  setSegJoints(BONE_IDX.LEFT_ARM, BONE_IDX.LEFT_ARM, BONE_IDX.LEFT_FOREARM);
  setSegJoints(BONE_IDX.LEFT_FOREARM, BONE_IDX.LEFT_FOREARM, BONE_IDX.LEFT_HAND);
  {
    const fdx = jx[BONE_IDX.LEFT_HAND] - jx[BONE_IDX.LEFT_FOREARM];
    const fdy = jy[BONE_IDX.LEFT_HAND] - jy[BONE_IDX.LEFT_FOREARM];
    const fdz = jz[BONE_IDX.LEFT_HAND] - jz[BONE_IDX.LEFT_FOREARM];
    const fLen = Math.max(1e-6, Math.hypot(fdx, fdy, fdz));
    const hs = info.handLen / fLen;
    setSeg(
      BONE_IDX.LEFT_HAND,
      jx[BONE_IDX.LEFT_HAND],
      jy[BONE_IDX.LEFT_HAND],
      jz[BONE_IDX.LEFT_HAND],
      jx[BONE_IDX.LEFT_HAND] + fdx * hs,
      jy[BONE_IDX.LEFT_HAND] + fdy * hs,
      jz[BONE_IDX.LEFT_HAND] + fdz * hs
    );
  }

  // Right Arm segments
  setSegJoints(BONE_IDX.RIGHT_SHOULDER, BONE_IDX.RIGHT_SHOULDER, BONE_IDX.RIGHT_ARM);
  setSegJoints(BONE_IDX.RIGHT_ARM, BONE_IDX.RIGHT_ARM, BONE_IDX.RIGHT_FOREARM);
  setSegJoints(BONE_IDX.RIGHT_FOREARM, BONE_IDX.RIGHT_FOREARM, BONE_IDX.RIGHT_HAND);
  {
    const fdx = jx[BONE_IDX.RIGHT_HAND] - jx[BONE_IDX.RIGHT_FOREARM];
    const fdy = jy[BONE_IDX.RIGHT_HAND] - jy[BONE_IDX.RIGHT_FOREARM];
    const fdz = jz[BONE_IDX.RIGHT_HAND] - jz[BONE_IDX.RIGHT_FOREARM];
    const fLen = Math.max(1e-6, Math.hypot(fdx, fdy, fdz));
    const hs = info.handLen / fLen;
    setSeg(
      BONE_IDX.RIGHT_HAND,
      jx[BONE_IDX.RIGHT_HAND],
      jy[BONE_IDX.RIGHT_HAND],
      jz[BONE_IDX.RIGHT_HAND],
      jx[BONE_IDX.RIGHT_HAND] + fdx * hs,
      jy[BONE_IDX.RIGHT_HAND] + fdy * hs,
      jz[BONE_IDX.RIGHT_HAND] + fdz * hs
    );
  }

  // Left Leg segments
  setSegJoints(BONE_IDX.LEFT_UPLEG, BONE_IDX.LEFT_UPLEG, BONE_IDX.LEFT_LEG);
  setSegJoints(BONE_IDX.LEFT_LEG, BONE_IDX.LEFT_LEG, BONE_IDX.LEFT_FOOT);
  setSegJoints(BONE_IDX.LEFT_FOOT, BONE_IDX.LEFT_FOOT, BONE_IDX.LEFT_TOEBASE);
  setSeg(
    BONE_IDX.LEFT_TOEBASE,
    jx[BONE_IDX.LEFT_TOEBASE],
    jy[BONE_IDX.LEFT_TOEBASE],
    jz[BONE_IDX.LEFT_TOEBASE],
    jx[BONE_IDX.LEFT_TOEBASE],
    jy[BONE_IDX.LEFT_TOEBASE],
    jz[BONE_IDX.LEFT_TOEBASE] + 0.045 * h
  );

  // Right Leg segments
  setSegJoints(BONE_IDX.RIGHT_UPLEG, BONE_IDX.RIGHT_UPLEG, BONE_IDX.RIGHT_LEG);
  setSegJoints(BONE_IDX.RIGHT_LEG, BONE_IDX.RIGHT_LEG, BONE_IDX.RIGHT_FOOT);
  setSegJoints(BONE_IDX.RIGHT_FOOT, BONE_IDX.RIGHT_FOOT, BONE_IDX.RIGHT_TOEBASE);
  setSeg(
    BONE_IDX.RIGHT_TOEBASE,
    jx[BONE_IDX.RIGHT_TOEBASE],
    jy[BONE_IDX.RIGHT_TOEBASE],
    jz[BONE_IDX.RIGHT_TOEBASE],
    jx[BONE_IDX.RIGHT_TOEBASE],
    jy[BONE_IDX.RIGHT_TOEBASE],
    jz[BONE_IDX.RIGHT_TOEBASE] + 0.045 * h
  );

  // ---------------------------------------------------------------------------
  // 3. Compute region-aware capsule-segment top-4 skin weights per static mesh
  // ---------------------------------------------------------------------------
  const softness = 0.008 * h;
  const eps = Math.pow(0.016 * h, 3.5);
  const shoulderX = info.shoulderX;
  const armpitY = shoulderY - 0.068 * h;
  const elbowAbsX = info.elbowX;
  const armMinY = Math.min(info.wristY, minY + 0.28 * h) - 0.08 * h;

  const segDist = (bIdx: number, px: number, py: number, pz: number): number =>
    pointToSegmentDist(
      px,
      py,
      pz,
      segAx[bIdx],
      segAy[bIdx],
      segAz[bIdx],
      segDx[bIdx],
      segDy[bIdx],
      segDz[bIdx],
      segLenSq[bIdx]
    );

  const skinnedMeshes: THREE.SkinnedMesh[] = [];

  for (let m = 0; m < staticMeshes.length; m++) {
    const srcMesh = staticMeshes[m];
    const geo = srcMesh.geometry.clone();
    const vertCount = geo.attributes.position.count;
    const baseOffset = meshVertOffsets[m];

    const skinIndices = new Uint16Array(vertCount * 4);
    const skinWeights = new Float32Array(vertCount * 4);

    // Top-4 scratch registers (zero heap allocation inside vertex loop!)
    let i0 = 0;
    let i1 = 0;
    let i2 = 0;
    let i3 = 0;
    let w0 = 0;
    let w1 = 0;
    let w2 = 0;
    let w3 = 0;

    const addCandidate = (bIdx: number, px: number, py: number, pz: number, scale = 1.0) => {
      if (scale <= 1e-5) return;
      const d = segDist(bIdx, px, py, pz) + softness;
      const d2 = d * d;
      const w = scale / (d2 * d * Math.sqrt(d) + eps);
      if (w > w0) {
        w3 = w2;
        i3 = i2;
        w2 = w1;
        i2 = i1;
        w1 = w0;
        i1 = i0;
        w0 = w;
        i0 = bIdx;
      } else if (w > w1) {
        w3 = w2;
        i3 = i2;
        w2 = w1;
        i2 = i1;
        w1 = w;
        i1 = bIdx;
      } else if (w > w2) {
        w3 = w2;
        i3 = i2;
        w2 = w;
        i2 = bIdx;
      } else if (w > w3) {
        w3 = w;
        i3 = bIdx;
      }
    };

    for (let v = 0; v < vertCount; v++) {
      const co = (baseOffset + v) * 3;
      const px = allCoords[co];
      const py = allCoords[co + 1];
      const pz = allCoords[co + 2];

      const relX = px - cx;
      const ax = Math.abs(relX);

      i0 = 0;
      i1 = 0;
      i2 = 0;
      i3 = 0;
      w0 = 0;
      w1 = 0;
      w2 = 0;
      w3 = 0;

      // Region 1: Head & Neck (keeps shoulders/arms from stretching jaw/ears; supports large stylized heads)
      const isHeadCrown = py >= headY - 0.012 * h && ax < shoulderX * 1.45;
      const isNeckCore = py >= neckY - 0.012 * h && ax < shoulderX * 0.68;

      if (isHeadCrown || isNeckCore) {
        const spine2Fade = 1 - smoothstep(neckY - 0.015 * h, headY + 0.005 * h, py);
        if (spine2Fade > 0.01) addCandidate(BONE_IDX.SPINE2, px, py, pz, spine2Fade * 0.6);
        addCandidate(BONE_IDX.NECK, px, py, pz, 1.0);
        addCandidate(BONE_IDX.HEAD, px, py, pz, 1.0);
      } else {
        // Check if vertex belongs to Left Arm (+X) or Right Arm (-X)
        const torsoWallX = py >= armpitY ? shoulderX * 0.86 : shoulderX * 0.78;
        let classifiedAsArm = false;

        if (ax > torsoWallX && py >= armMinY) {
          const isLeft = relX >= 0;
          const bShoulder = isLeft ? BONE_IDX.LEFT_SHOULDER : BONE_IDX.RIGHT_SHOULDER;
          const bArm = isLeft ? BONE_IDX.LEFT_ARM : BONE_IDX.RIGHT_ARM;
          const bForeArm = isLeft ? BONE_IDX.LEFT_FOREARM : BONE_IDX.RIGHT_FOREARM;
          const bHand = isLeft ? BONE_IDX.LEFT_HAND : BONE_IDX.RIGHT_HAND;

          const dArm = Math.min(
            segDist(bArm, px, py, pz),
            segDist(bForeArm, px, py, pz),
            segDist(bHand, px, py, pz)
          );

          // Compare distance to arm chain vs torso/leg core so A-pose hands never stick to hips/thighs
          // and T-pose cloaks/skirts at waist height never get pulled by arms!
          const dCore = Math.min(
            segDist(BONE_IDX.HIPS, px, py, pz),
            segDist(BONE_IDX.SPINE, px, py, pz),
            segDist(BONE_IDX.SPINE1, px, py, pz),
            segDist(BONE_IDX.SPINE2, px, py, pz),
            segDist(isLeft ? BONE_IDX.LEFT_UPLEG : BONE_IDX.RIGHT_UPLEG, px, py, pz)
          );

          const isClearUpperArm = ax > shoulderX * 0.96 && py >= armpitY - 0.03 * h;
          const isCloserToArm = dArm < dCore * 1.02;

          if (isClearUpperArm || isCloserToArm) {
            classifiedAsArm = true;
            // Smooth shoulder/deltoid blend near torso wall; pure arm chain further out!
            const spine2Blend =
              (1 - smoothstep(shoulderX * 0.84, shoulderX * 1.15, ax)) *
              smoothstep(armpitY - 0.04 * h, shoulderY, py);
            if (spine2Blend > 0.01) {
              addCandidate(BONE_IDX.SPINE2, px, py, pz, spine2Blend * 0.75);
            }
            const clavBlend = 1 - smoothstep(shoulderX * 0.95, elbowAbsX, ax);
            if (clavBlend > 0.01) {
              addCandidate(bShoulder, px, py, pz, clavBlend);
            }
            addCandidate(bArm, px, py, pz, 1.0);
            addCandidate(bForeArm, px, py, pz, 1.0);
            addCandidate(bHand, px, py, pz, 1.0);
          }
        }

        if (!classifiedAsArm) {
          if (py < crotchY) {
            // Region 4: Strictly separated Left (+X) vs Right (-X) Legs!
            const isLeft = relX >= 0;
            const hipsFade = smoothstep(crotchY - 0.075 * h, crotchY, py);
            if (hipsFade > 0.01) {
              addCandidate(BONE_IDX.HIPS, px, py, pz, hipsFade * 0.7);
            }
            if (isLeft) {
              addCandidate(BONE_IDX.LEFT_UPLEG, px, py, pz, 1.0);
              addCandidate(BONE_IDX.LEFT_LEG, px, py, pz, 1.0);
              addCandidate(BONE_IDX.LEFT_FOOT, px, py, pz, 1.0);
              addCandidate(BONE_IDX.LEFT_TOEBASE, px, py, pz, 1.0);
            } else {
              addCandidate(BONE_IDX.RIGHT_UPLEG, px, py, pz, 1.0);
              addCandidate(BONE_IDX.RIGHT_LEG, px, py, pz, 1.0);
              addCandidate(BONE_IDX.RIGHT_FOOT, px, py, pz, 1.0);
              addCandidate(BONE_IDX.RIGHT_TOEBASE, px, py, pz, 1.0);
            }
          } else {
            // Region 5: Core Torso & Pelvis (arm bones strictly excluded from ribcage/waist!)
            addCandidate(BONE_IDX.HIPS, px, py, pz, 1.0);
            addCandidate(BONE_IDX.SPINE, px, py, pz, 1.0);
            addCandidate(BONE_IDX.SPINE1, px, py, pz, 1.0);
            addCandidate(BONE_IDX.SPINE2, px, py, pz, 1.0);

            if (py > spine2Y - 0.02 * h) {
              const neckFade = smoothstep(spine2Y - 0.01 * h, neckY, py);
              addCandidate(BONE_IDX.NECK, px, py, pz, neckFade);
            }

            // Smooth clavicle / shoulder crease blend on upper outer chest only
            if (py > armpitY - 0.02 * h && ax > shoulderX * 0.25) {
              const upperFade = smoothstep(armpitY - 0.02 * h, shoulderY, py);
              const lateralFade = smoothstep(shoulderX * 0.25, shoulderX * 0.82, ax);
              const clavScale = upperFade * lateralFade;
              if (relX >= 0) {
                addCandidate(BONE_IDX.LEFT_SHOULDER, px, py, pz, clavScale);
                if (ax > shoulderX * 0.68) {
                  addCandidate(
                    BONE_IDX.LEFT_ARM,
                    px,
                    py,
                    pz,
                    upperFade * smoothstep(shoulderX * 0.68, shoulderX * 0.95, ax) * 0.65
                  );
                }
              } else {
                addCandidate(BONE_IDX.RIGHT_SHOULDER, px, py, pz, clavScale);
                if (ax > shoulderX * 0.68) {
                  addCandidate(
                    BONE_IDX.RIGHT_ARM,
                    px,
                    py,
                    pz,
                    upperFade * smoothstep(shoulderX * 0.68, shoulderX * 0.95, ax) * 0.65
                  );
                }
              }
            }

            // Smooth pelvis-to-thigh crease (strictly same-side leg only!)
            if (py < spineY + 0.02 * h) {
              const hipCreaseFade = 1 - smoothstep(crotchY, hipsY + 0.045 * h, py);
              if (hipCreaseFade > 0.01) {
                if (relX >= 0) {
                  addCandidate(BONE_IDX.LEFT_UPLEG, px, py, pz, hipCreaseFade * 0.85);
                } else {
                  addCandidate(BONE_IDX.RIGHT_UPLEG, px, py, pz, hipCreaseFade * 0.85);
                }
              }
            }
          }
        }
      }

      // Normalize top-4 weights strictly to sum = 1.0
      const wSum = w0 + w1 + w2 + w3;
      const out = v * 4;
      if (wSum > 1e-12) {
        const invSum = 1 / wSum;
        skinIndices[out] = i0;
        skinIndices[out + 1] = w1 > 0 ? i1 : 0;
        skinIndices[out + 2] = w2 > 0 ? i2 : 0;
        skinIndices[out + 3] = w3 > 0 ? i3 : 0;
        skinWeights[out] = w0 * invSum;
        skinWeights[out + 1] = w1 * invSum;
        skinWeights[out + 2] = w2 * invSum;
        skinWeights[out + 3] = w3 * invSum;
      } else {
        skinIndices[out] = BONE_IDX.HIPS;
        skinWeights[out] = 1.0;
      }
    }

    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4));
    geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4));

    const skinnedMesh = new THREE.SkinnedMesh(geo, srcMesh.material);
    skinnedMesh.name = srcMesh.name;
    skinnedMesh.position.copy(srcMesh.position);
    skinnedMesh.quaternion.copy(srcMesh.quaternion);
    skinnedMesh.scale.copy(srcMesh.scale);
    skinnedMesh.castShadow = srcMesh.castShadow;
    skinnedMesh.receiveShadow = srcMesh.receiveShadow;
    skinnedMesh.visible = srcMesh.visible;
    skinnedMesh.renderOrder = srcMesh.renderOrder;
    skinnedMesh.frustumCulled = false;
    skinnedMesh.userData = { ...srcMesh.userData, autoRigged: true };

    if (srcMesh.morphTargetDictionary && srcMesh.morphTargetInfluences) {
      skinnedMesh.morphTargetDictionary = { ...srcMesh.morphTargetDictionary };
      skinnedMesh.morphTargetInfluences = [...srcMesh.morphTargetInfluences];
    }

    const parent = srcMesh.parent;
    if (parent) {
      const childIdx = parent.children.indexOf(srcMesh);
      parent.add(skinnedMesh);
      if (childIdx >= 0 && childIdx < parent.children.length - 1) {
        // Keep exact original child order
        parent.children.pop();
        parent.children.splice(childIdx, 0, skinnedMesh);
      }
      parent.remove(srcMesh);
    }

    skinnedMeshes.push(skinnedMesh);
  }

  // ---------------------------------------------------------------------------
  // 4. Attach rootBone to modelRoot, compute bind-pose inverses, and bind all SkinnedMeshes
  // ---------------------------------------------------------------------------
  modelRoot.add(rootBone);
  modelRoot.updateMatrixWorld(true);

  const skeleton = new THREE.Skeleton(bones);
  skeleton.calculateInverses();

  for (const sm of skinnedMeshes) {
    sm.bind(skeleton, sm.matrixWorld.clone());
  }

  const poseLabel = info.isTPoseDetected ? 'T-pose' : `A-pose (${info.armElevationDeg}°)`;
  const summary = `Auto-rigged ${skinnedMeshes.length} static mesh${skinnedMeshes.length === 1 ? '' : 'es'} (${totalVerts.toLocaleString()} verts) with 22 Mixamo bones (${poseLabel}).`;

  return {
    rigged: true,
    boneCount: bones.length,
    skinnedMeshes,
    bones,
    rootBone,
    isTPoseDetected: info.isTPoseDetected,
    armElevationDeg: info.armElevationDeg,
    summary
  };
}
