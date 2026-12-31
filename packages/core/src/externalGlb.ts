import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import type { AssetSpec, GearSlots } from '@modelscaper/schema';
import { attachFullGearLoadout, type GearAnchorSet, type MeasuredBodyProfile } from './gear';
import {
  captureTargetRigRestSnapshot,
  getMesh2MotionClipKey,
  loadAndRetargetMesh2MotionClip,
  MESH2MOTION_CORE_PRELOAD_CLIPS,
  resolveMesh2MotionClipMeta,
  type Mesh2MotionClipMeta,
  type TargetRigRestSnapshot
} from './mesh2motionRetarget';
import {
  analyzeExternalGlbMesh,
  autoRigStaticHumanoidGlb,
  type ExternalMeshDiagnostics,
  type ExternalRigSource
} from './autoRigger';
import { synthesizeFacialMorphTargets } from './facialMorphs';
import {
  applyHumanoitFaceSculpt,
  attachHumanoitGarments,
  buildHumanoitHairGroom,
  buildHumanoitLandmarkMarkers,
  ensureHumanoitFaceSculptMorphs,
  resolveAssetHumanoitSpec
} from './humanoitStudio';

export interface BonePoseOverride {
  rotDeg: [number, number, number];
  posOffset?: [number, number, number];
}

export interface ExternalGlbCharacterHandle {
  url: string;
  root: THREE.Group;
  modelRoot: THREE.Object3D;
  mixer: THREE.AnimationMixer | null;
  clips: THREE.AnimationClip[];
  bones: Record<string, THREE.Object3D>;
  morphTargetNames: string[];
  isHeadOnly: boolean;
  rigSource: ExternalRigSource;
  diagnostics: ExternalMeshDiagnostics;
  anchors: GearAnchorSet;
  rigSnapshot: TargetRigRestSnapshot | null;
  syncAnchorsToBones: () => void;
  setActiveClip: (clipId: string, fadeDuration?: number) => void;
  registerCustomClip: (
    clipId: string,
    clip: THREE.AnimationClip,
    opts?: { loop?: boolean; speed?: number }
  ) => void;
  bakePackClips: (clipIds: string[]) => Promise<THREE.AnimationClip[]>;
  updateAnimation: (dt: number, clipId: string, timeSec: number, speed: number, playing: boolean) => void;
  sampleClipAtTime: (clipId: string, timeSec: number) => void;
  applyProceduralMixamoPose: (clipId: string, timeSec: number) => void;
  applyFacialExpression: (expression: string, blinkAmount: number, jawOpen: number) => void;
  applyEyeLookAt: (worldTarget: THREE.Vector3) => void;
  setBonePoseOverrides: (overrides: Record<string, BonePoseOverride>) => void;
  rebuildGear: (spec: AssetSpec) => void;
  setWireframe: (enabled: boolean) => void;
}

type GearBoneSlot = Exclude<keyof GearAnchorSet, 'bodyProfile'>;

const BONE_PATTERNS: Record<GearBoneSlot, RegExp[]> = {
  head: [/mixamorig:?head$/i, /^head$/i],
  chest: [/mixamorig:?spine2$/i, /upper.?chest/i, /chest/i, /spine1/i, /spine_03/i],
  back: [/mixamorig:?spine2$/i, /upper.?chest/i, /chest/i, /spine_03/i],
  hips: [/mixamorig:?hips$/i, /^hips$/i, /pelvis/i],
  shoulderL: [/mixamorig:?leftarm$/i, /upperarm.?l/i, /left.?arm/i],
  shoulderR: [/mixamorig:?rightarm$/i, /upperarm.?r/i, /right.?arm/i],
  wristL: [/mixamorig:?lefthand$/i, /hand.?l$/i],
  wristR: [/mixamorig:?righthand$/i, /hand.?r$/i],
  handL: [/mixamorig:?lefthand$/i, /hand.?l$/i],
  handR: [/mixamorig:?righthand$/i, /hand.?r$/i],
  thighL: [/mixamorig:?leftupleg$/i, /thigh.?l/i, /left.?thigh/i],
  thighR: [/mixamorig:?rightupleg$/i, /thigh.?r/i, /right.?thigh/i],
  kneeL: [/mixamorig:?leftleg$/i, /calf.?l/i, /left.?shin/i],
  kneeR: [/mixamorig:?rightleg$/i, /calf.?r/i, /right.?shin/i],
  ankleL: [/mixamorig:?leftfoot$/i, /foot.?l$/i],
  ankleR: [/mixamorig:?rightfoot$/i, /foot.?r$/i]
};

/** In-memory binary cache so switching gear/styles NEVER re-fetches large Tripo3D GLBs */
const glbBufferCache = new Map<string, ArrayBuffer>();

const _parentQuat = new THREE.Quaternion();
const _invParentQuat = new THREE.Quaternion();
const _rootQuat = new THREE.Quaternion();
const _worldAxis = new THREE.Vector3();
const _worldDelta = new THREE.Quaternion();
const _localDelta = new THREE.Quaternion();
const _axisX = new THREE.Vector3(1, 0, 0);
const _axisY = new THREE.Vector3(0, 1, 0);
const _axisZ = new THREE.Vector3(0, 0, 1);

/**
 * Rotates a bone around a character-root-space axis (independent of Mixamo/Unity/UE local bind rolls
 * AND invariant to character yaw in Play Mode / 2D Side-Scroller!).
 */
function rotateBoneCharAxis(
  bone: THREE.Object3D,
  rootObj: THREE.Object3D,
  charAxis: THREE.Vector3,
  radians: number
): void {
  if (!bone.parent || Math.abs(radians) < 1e-5) return;
  rootObj.getWorldQuaternion(_rootQuat);
  _worldAxis.copy(charAxis).applyQuaternion(_rootQuat).normalize();
  bone.parent.getWorldQuaternion(_parentQuat);
  _invParentQuat.copy(_parentQuat).invert();
  _worldDelta.setFromAxisAngle(_worldAxis, radians);
  // localQuat' = inv(P) * worldDelta * P * localQuat
  _localDelta.copy(_invParentQuat).multiply(_worldDelta).multiply(_parentQuat);
  bone.quaternion.premultiply(_localDelta);
}

/**
 * Loads a Tripo3D or user-imported GLB model, normalizes it to Y-up / +Z forward / metre scale,
 * discovers Mixamo/Tripo/Unity/UE skeleton bones, auto-aligns facing to +Z forward, captures an exact
 * rest-pose snapshot, preloads & retargets CC0 Mesh2Motion animations via world-space quaternion retargeting
 * with smooth crossfading, and syncs clean 1.0-metre-space gear sockets on every frame.
 */
export async function loadAndFitExternalGlb(url: string, spec: AssetSpec): Promise<ExternalGlbCharacterHandle> {
  let arrayBuffer = glbBufferCache.get(url);
  if (!arrayBuffer) {
    let res = await fetch(url);
    if (!res.ok && res.status !== 404) {
      await new Promise((r) => setTimeout(r, 350));
      res = await fetch(url);
    }
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} fetching GLB from ${url}`);
    }
    arrayBuffer = await res.arrayBuffer();
    glbBufferCache.set(url, arrayBuffer);
  }

  await Promise.resolve(MeshoptDecoder.ready);
  const copyBuf = arrayBuffer.slice(0);
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const gltf = await new Promise<{ scene: THREE.Group; animations: THREE.AnimationClip[] }>((resolve, reject) => {
    loader.parse(copyBuf, '', resolve, reject);
  });

  const root = new THREE.Group();
  root.name = `external_glb_${spec.id}`;

  const modelRoot = gltf.scene;
  const morphMeshes: THREE.Mesh[] = [];
  const skinnedMeshes: THREE.SkinnedMesh[] = [];
  const morphNameSet = new Set<string>();
  const bones: Record<string, THREE.Object3D> = {};
  const restQuats = new Map<THREE.Object3D, THREE.Quaternion>();
  const restPositions = new Map<THREE.Object3D, THREE.Vector3>();
  const foundBones: THREE.Object3D[] = [];

  modelRoot.traverse((node) => {
    if (node instanceof THREE.Mesh) {
      node.castShadow = true;
      node.receiveShadow = true;
      if (node instanceof THREE.SkinnedMesh) {
        node.frustumCulled = false;
        skinnedMeshes.push(node);
      }
      if (node.morphTargetDictionary && node.morphTargetInfluences) {
        morphMeshes.push(node);
        for (const name of Object.keys(node.morphTargetDictionary)) {
          morphNameSet.add(name);
        }
      }
    }
    if (node instanceof THREE.Bone || (!(node instanceof THREE.Mesh) && /mixamorig|bone|spine|head|hand|foot|arm|leg/i.test(node.name))) {
      bones[node.name] = node;
      restQuats.set(node, node.quaternion.clone());
      restPositions.set(node, node.position.clone());
      foundBones.push(node);
    }
  });

  // Auto-rig static unrigged T-pose / A-pose humanoid GLBs (0 bones, 0 SkinnedMeshes)
  let rigSource: ExternalRigSource = foundBones.length > 0 ? 'embedded' : 'none';
  if (foundBones.length === 0 && skinnedMeshes.length === 0 && !/head|face|bust/i.test(url)) {
    const catStr = String(spec.category ?? '');
    const rigStr = String(spec.rigFamily ?? '');
    const isHumanoidSpec =
      spec.category === 'character_humanoid' ||
      spec.rigFamily === 'biped_plantigrade' ||
      spec.rigFamily === 'biped_digitigrade' ||
      /humanoid|character|biped/i.test(catStr) ||
      /humanoid|biped/i.test(rigStr);

    let hasTallBipedalProportions = false;
    if (!isHumanoidSpec) {
      modelRoot.updateMatrixWorld(true);
      const preRigBox = new THREE.Box3().setFromObject(modelRoot);
      const preRigSize = new THREE.Vector3();
      preRigBox.getSize(preRigSize);
      const maxHoriz = Math.max(preRigSize.x, preRigSize.z);
      hasTallBipedalProportions =
        preRigSize.y > 1e-4 && maxHoriz > 1e-4 && preRigSize.y / maxHoriz >= 0.75;
    }

    if (isHumanoidSpec || hasTallBipedalProportions) {
      const autoRig = autoRigStaticHumanoidGlb(modelRoot, { rigFamily: spec.rigFamily });
      if (autoRig.rigged) {
        rigSource = 'auto_rigged';
        skinnedMeshes.length = 0;
        skinnedMeshes.push(...autoRig.skinnedMeshes);
        morphMeshes.length = 0;
        for (const sm of autoRig.skinnedMeshes) {
          if (sm.morphTargetDictionary && sm.morphTargetInfluences) {
            morphMeshes.push(sm);
          }
        }
        for (const bone of autoRig.bones) {
          bones[bone.name] = bone;
          restQuats.set(bone, bone.quaternion.clone());
          restPositions.set(bone, bone.position.clone());
          foundBones.push(bone);
        }
      }
    }
  }

  const findBone = (pat: RegExp) => foundBones.find((b) => pat.test(b.name));
  const mBones = {
    hips: findBone(/mixamorig:?hips$|^hips$|^pelvis$/i),
    spine: findBone(/mixamorig:?spine$|^spine$|spine_01/i),
    spine1: findBone(/mixamorig:?spine1$|spine_02/i),
    spine2: findBone(/mixamorig:?spine2$|spine_03|upper.?chest/i),
    neck: findBone(/mixamorig:?neck$|^neck$/i),
    head: findBone(/mixamorig:?head$|^head$/i),
    armL: findBone(/mixamorig:?leftarm$|upperarm_l/i),
    armR: findBone(/mixamorig:?rightarm$|upperarm_r/i),
    foreArmL: findBone(/mixamorig:?leftforearm$|lowerarm_l/i),
    foreArmR: findBone(/mixamorig:?rightforearm$|lowerarm_r/i),
    handL: findBone(/mixamorig:?lefthand$|hand.?l$/i),
    handR: findBone(/mixamorig:?righthand$|hand.?r$/i),
    middle1L: findBone(/mixamorig:?lefthandmiddle1$|middle.?0?1.?l$/i),
    middle1R: findBone(/mixamorig:?righthandmiddle1$|middle.?0?1.?r$/i),
    upLegL: findBone(/mixamorig:?leftupleg$|thigh_l/i),
    upLegR: findBone(/mixamorig:?rightupleg$|thigh_r/i),
    legL: findBone(/mixamorig:?leftleg$|calf_l/i),
    legR: findBone(/mixamorig:?rightleg$|calf_r/i),
    footL: findBone(/mixamorig:?leftfoot$|foot.?l$/i),
    footR: findBone(/mixamorig:?rightfoot$|foot.?r$/i),
    toeBaseL: findBone(/mixamorig:?lefttoebase$|left.?toe(?!.?end)|ball_l/i),
    toeBaseR: findBone(/mixamorig:?righttoebase$|right.?toe(?!.?end)|ball_r/i),
    toeEndL: findBone(/mixamorig:?lefttoe.?end$|left.?toe.?end/i),
    toeEndR: findBone(/mixamorig:?righttoe.?end$|right.?toe.?end/i)
  };

  // Auto-align character forward axis to +Z (LeftArm at +X, RightArm at -X)
  modelRoot.updateMatrixWorld(true);
  if (mBones.armL && mBones.armR) {
    const pL = new THREE.Vector3();
    const pR = new THREE.Vector3();
    mBones.armL.getWorldPosition(pL);
    mBones.armR.getWorldPosition(pR);
    const shoulderVec = pL.sub(pR);
    shoulderVec.y = 0;
    if (shoulderVec.lengthSq() > 1e-5) {
      const rawYaw = Math.atan2(shoulderVec.z, shoulderVec.x);
      const snapped = Math.round(rawYaw / (Math.PI / 2)) * (Math.PI / 2);
      const yawFix = Math.abs(rawYaw - snapped) < 0.45 ? snapped : rawYaw;
      if (Math.abs(yawFix) > 0.01) {
        modelRoot.rotation.y += yawFix;
      }
    }
  }

  // Normalize bounding box to target height (metres), grounded at Y=0, centered on X/Z
  modelRoot.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(modelRoot);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  const isHeadOnly = /gnm[-_]head/i.test(url) || (size.y > 0.05 && size.y < 0.6 && morphMeshes.length > 0);
  const targetH = isHeadOnly ? 0.64 : (spec.measurements.heightM || 1.75);
  const scaleFactor = size.y > 0.001 ? targetH / size.y : 1.0;
  modelRoot.scale.multiplyScalar(scaleFactor);
  if (isHeadOnly) {
    // Frame GNM Head cleanly at eye level (~1.05m)
    modelRoot.position.set(-center.x * scaleFactor, 0.72 - box.min.y * scaleFactor, -center.z * scaleFactor);
  } else {
    modelRoot.position.set(-center.x * scaleFactor, -box.min.y * scaleFactor, -center.z * scaleFactor);
  }
  root.add(modelRoot);
  root.updateMatrixWorld(true);

  const diagnostics = analyzeExternalGlbMesh(root, foundBones, rigSource);

  // Synthesize GPU facial morph targets on humanoids lacking embedded blendshapes (e.g. Tripo3D Base Humans)
  let facialMetrics: ReturnType<typeof synthesizeFacialMorphTargets>['metrics'] = null;
  if (morphMeshes.length === 0 && (isHeadOnly || Boolean(mBones.head) || foundBones.length >= 10)) {
    const synth = synthesizeFacialMorphTargets(root, modelRoot, mBones.head, mBones.neck, isHeadOnly);
    if (synth.synthesized) {
      morphMeshes.push(...synth.morphMeshes);
      for (const mn of synth.morphTargetNames) morphNameSet.add(mn);
      facialMetrics = synth.metrics;
    }
  }

  // Synthesize Humanoit 7-landmark bidirectional face-sculpt morphs (works on both Tripo3D & GNM v4!)
  if (isHeadOnly || Boolean(mBones.head) || foundBones.length >= 10) {
    const hSculpt = ensureHumanoitFaceSculptMorphs(root, modelRoot, facialMetrics);
    if (hSculpt.metrics && !facialMetrics) {
      facialMetrics = hSculpt.metrics;
    }
    for (const hm of hSculpt.morphMeshes) {
      if (!morphMeshes.includes(hm)) morphMeshes.push(hm);
      if (hm.morphTargetDictionary) {
        for (const k of Object.keys(hm.morphTargetDictionary)) morphNameSet.add(k);
      }
    }
  }

  // CRITICAL: Capture pristine bind-pose rest snapshot, inverse root-space bone quaternions,
  // and exact anatomical MeasuredBodyProfile BEFORE any procedural pose or animation runs!
  const isHumanoidRig = !isHeadOnly && foundBones.length >= 10 && Boolean(mBones.hips);
  const rigSnapshot: TargetRigRestSnapshot | null = isHumanoidRig
    ? captureTargetRigRestSnapshot(root, foundBones, url)
    : null;

  const h = targetH;
  const s = h / 1.75;
  const invRestBoneRootQuats = new Map<THREE.Object3D, THREE.Quaternion>();
  {
    const bindRootQ = new THREE.Quaternion();
    root.getWorldQuaternion(bindRootQ);
    const bindRootInvQ = bindRootQ.clone().invert();
    const bindBoneQ = new THREE.Quaternion();
    for (const b of foundBones) {
      b.getWorldQuaternion(bindBoneQ);
      const restRootQ = bindRootInvQ.clone().multiply(bindBoneQ).normalize();
      invRestBoneRootQuats.set(b, restRootQ.invert());
    }
  }

  const getBindRootPos = (bone?: THREE.Object3D): THREE.Vector3 | null => {
    if (!bone) return null;
    const wp = new THREE.Vector3();
    bone.getWorldPosition(wp);
    return root.worldToLocal(wp);
  };

  const normalizedBox = new THREE.Box3().setFromObject(modelRoot);
  const modelTopY = Number.isFinite(normalizedBox.max.y) ? normalizedBox.max.y : targetH;

  const pHips = getBindRootPos(mBones.hips);
  const pNeck = getBindRootPos(mBones.neck);
  const pHead = getBindRootPos(mBones.head);
  const pArmL = getBindRootPos(mBones.armL);
  const pArmR = getBindRootPos(mBones.armR);
  const pForeL = getBindRootPos(mBones.foreArmL);
  const pForeR = getBindRootPos(mBones.foreArmR);
  const pHandL = getBindRootPos(mBones.handL);
  const pHandR = getBindRootPos(mBones.handR);
  const pUpLegL = getBindRootPos(mBones.upLegL);
  const pUpLegR = getBindRootPos(mBones.upLegR);
  const pLegL = getBindRootPos(mBones.legL);
  const pLegR = getBindRootPos(mBones.legR);
  const pFootL = getBindRootPos(mBones.footL);
  const pFootR = getBindRootPos(mBones.footR);
  const pToeBaseL = getBindRootPos(mBones.toeBaseL);
  const pToeBaseR = getBindRootPos(mBones.toeBaseR);
  const pToeEndL = getBindRootPos(mBones.toeEndL);
  const pToeEndR = getBindRootPos(mBones.toeEndR);

  const avgSegmentLen = (
    a1: THREE.Vector3 | null,
    b1: THREE.Vector3 | null,
    a2: THREE.Vector3 | null,
    b2: THREE.Vector3 | null,
    fallback: number
  ): number => {
    const vals: number[] = [];
    if (a1 && b1) vals.push(a1.distanceTo(b1));
    if (a2 && b2) vals.push(a2.distanceTo(b2));
    return vals.length > 0 ? vals.reduce((acc, v) => acc + v, 0) / vals.length : fallback;
  };

  const rawShoulderSpan = pArmL && pArmR ? pArmL.distanceTo(pArmR) : 0.38 * s;
  const shoulderSpan = THREE.MathUtils.clamp(rawShoulderSpan, 0.24 * s, 0.54 * s);
  const rawTorsoHeight = pNeck && pHips ? pNeck.y - pHips.y : 0.50 * s;
  const torsoHeight = THREE.MathUtils.clamp(rawTorsoHeight, 0.38 * s, 0.64 * s);
  const rawHipWidth = pUpLegL && pUpLegR ? Math.abs(pUpLegL.x - pUpLegR.x) + 0.14 * s : 0.33 * s;
  const hipWidth = THREE.MathUtils.clamp(rawHipWidth, 0.24 * s, 0.46 * s);
  const headHeight = pHead ? THREE.MathUtils.clamp(modelTopY - pHead.y, 0.19 * s, 0.24 * s) : 0.215 * s;
  const thighLen = THREE.MathUtils.clamp(avgSegmentLen(pUpLegL, pLegL, pUpLegR, pLegR, 0.41 * s), 0.28 * s, 0.54 * s);
  const shinLen = THREE.MathUtils.clamp(avgSegmentLen(pLegL, pFootL, pLegR, pFootR, 0.40 * s), 0.26 * s, 0.52 * s);
  const foreArmLen = THREE.MathUtils.clamp(avgSegmentLen(pForeL, pHandL, pForeR, pHandR, 0.25 * s), 0.18 * s, 0.34 * s);

  const footLens: number[] = [];
  if (pFootL && pToeEndL) {
    footLens.push(Math.hypot(pToeEndL.x - pFootL.x, pToeEndL.z - pFootL.z) + 0.048 * s);
  } else if (pFootL && pToeBaseL) {
    footLens.push(Math.hypot(pToeBaseL.x - pFootL.x, pToeBaseL.z - pFootL.z) * 1.62 + 0.048 * s);
  }
  if (pFootR && pToeEndR) {
    footLens.push(Math.hypot(pToeEndR.x - pFootR.x, pToeEndR.z - pFootR.z) + 0.048 * s);
  } else if (pFootR && pToeBaseR) {
    footLens.push(Math.hypot(pToeBaseR.x - pFootR.x, pToeBaseR.z - pFootR.z) * 1.62 + 0.048 * s);
  }
  const footLen = THREE.MathUtils.clamp(
    footLens.length > 0 ? footLens.reduce((acc, v) => acc + v, 0) / footLens.length : 0.265 * s,
    0.20 * s,
    0.34 * s
  );

  const ankleYs: number[] = [];
  if (pFootL) ankleYs.push(pFootL.y);
  if (pFootR) ankleYs.push(pFootR.y);
  const ankleHeight = THREE.MathUtils.clamp(
    ankleYs.length > 0 ? ankleYs.reduce((acc, v) => acc + v, 0) / ankleYs.length : 0.085 * s,
    0.045 * s,
    0.165 * s
  );

  const computeFootElev = (footPos: THREE.Vector3 | null, toePos: THREE.Vector3 | null): number => {
    if (!footPos || !toePos) return 0;
    const horiz = Math.hypot(toePos.x - footPos.x, toePos.z - footPos.z);
    if (horiz < 1e-4) return 0;
    return Math.atan2(toePos.y - footPos.y, horiz);
  };
  const restFootElevL = computeFootElev(pFootL, pToeBaseL);
  const restFootElevR = computeFootElev(pFootR, pToeBaseR);

  const bodyProfile: MeasuredBodyProfile = {
    scale: s,
    shoulderSpan,
    torsoHeight,
    chestWidth: shoulderSpan * 0.88,
    chestDepth: shoulderSpan * 0.64,
    hipWidth,
    headHeight,
    headRadius: headHeight * 0.50,
    thighLen,
    shinLen,
    footLen,
    ankleHeight,
    foreArmLen
  };

  // ---------------------------------------------------------------------------
  // Precompute per-triangle dominant bone & bind-pose centroid Y on SkinnedMeshes
  // for mathematically clip-proof gear body-part masking (footwear/torso/legs/helm)
  // ---------------------------------------------------------------------------
  interface SkinnedMaskEntry {
    mesh: THREE.SkinnedMesh;
    origIndices: Uint16Array | Uint32Array;
    isUint32: boolean;
    triBoneNames: string[];
    triCentroidY: Float32Array;
    triForearmT: Float32Array;
    isMasked: boolean;
  }

  const skinnedMaskEntries: SkinnedMaskEntry[] = [];
  if (!isHeadOnly && skinnedMeshes.length > 0) {
    const rootInvMat = root.matrixWorld.clone().invert();
    const meshToRoot = new THREE.Matrix4();
    const vA = new THREE.Vector3();
    const vB = new THREE.Vector3();
    const vC = new THREE.Vector3();
    const vCent = new THREE.Vector3();
    const faVecL = pForeL && pHandL ? pForeL.clone().sub(pHandL) : null;
    const faLenSqL = faVecL ? Math.max(1e-6, faVecL.lengthSq()) : 1;
    const faVecR = pForeR && pHandR ? pForeR.clone().sub(pHandR) : null;
    const faLenSqR = faVecR ? Math.max(1e-6, faVecR.lengthSq()) : 1;

    for (const sm of skinnedMeshes) {
      const geo = sm.geometry;
      const skBones = sm.skeleton?.bones;
      if (!geo || !skBones || skBones.length === 0 || geo.groups.length > 0) continue;
      const posAttr = geo.attributes.position;
      const sIdxAttr = geo.attributes.skinIndex;
      const sWgtAttr = geo.attributes.skinWeight;
      if (!posAttr || !sIdxAttr || !sWgtAttr) continue;

      let origIndices: Uint16Array | Uint32Array;
      let isUint32 = false;
      if (geo.index) {
        const arr = geo.index.array;
        if (arr instanceof Uint32Array) {
          origIndices = new Uint32Array(arr);
          isUint32 = true;
        } else {
          origIndices = new Uint16Array(arr);
        }
      } else {
        isUint32 = posAttr.count > 65535;
        origIndices = isUint32 ? new Uint32Array(posAttr.count) : new Uint16Array(posAttr.count);
        for (let i = 0; i < posAttr.count; i++) origIndices[i] = i;
      }

      const triCount = Math.floor(origIndices.length / 3);
      const triBoneNames = new Array<string>(triCount);
      const triCentroidY = new Float32Array(triCount);
      const triForearmT = new Float32Array(triCount);
      triForearmT.fill(-1);
      const boneWeights = new Float32Array(skBones.length);
      const touched = new Int32Array(12);
      meshToRoot.copy(rootInvMat).multiply(sm.matrixWorld);

      for (let t = 0; t < triCount; t++) {
        const a = origIndices[t * 3];
        const b = origIndices[t * 3 + 1];
        const c = origIndices[t * 3 + 2];
        let touchedCount = 0;

        for (let vIdx = 0; vIdx < 3; vIdx++) {
          const vi = vIdx === 0 ? a : vIdx === 1 ? b : c;
          for (let k = 0; k < 4; k++) {
            const w = sWgtAttr.getComponent(vi, k);
            if (w > 0) {
              const bi = Math.round(sIdxAttr.getComponent(vi, k));
              if (bi >= 0 && bi < skBones.length) {
                if (boneWeights[bi] === 0 && touchedCount < 12) {
                  touched[touchedCount++] = bi;
                }
                boneWeights[bi] += w;
              }
            }
          }
        }

        let bestBi = 0;
        let bestW = -1;
        for (let i = 0; i < touchedCount; i++) {
          const bi = touched[i];
          const w = boneWeights[bi];
          if (w > bestW) {
            bestW = w;
            bestBi = bi;
          }
          boneWeights[bi] = 0;
        }
        const bName = skBones[bestBi]?.name ?? '';
        triBoneNames[t] = bName;

        vA.fromBufferAttribute(posAttr, a).applyMatrix4(meshToRoot);
        vB.fromBufferAttribute(posAttr, b).applyMatrix4(meshToRoot);
        vC.fromBufferAttribute(posAttr, c).applyMatrix4(meshToRoot);
        vCent.copy(vA).add(vB).add(vC).multiplyScalar(1 / 3);
        triCentroidY[t] = vCent.y;

        if (/leftforearm|forearm_l|left.?lower.?arm/i.test(bName) && faVecL && pHandL) {
          triForearmT[t] = vCent.sub(pHandL).dot(faVecL) / faLenSqL;
        } else if (/rightforearm|forearm_r|right.?lower.?arm/i.test(bName) && faVecR && pHandR) {
          triForearmT[t] = vCent.sub(pHandR).dot(faVecR) / faLenSqR;
        }
      }

      skinnedMaskEntries.push({
        mesh: sm,
        origIndices,
        isUint32,
        triBoneNames,
        triCentroidY,
        triForearmT,
        isMasked: false
      });
    }
  }

  // ---------------------------------------------------------------------------
  // Exact Geometric Palm-Normal 40-Bone Finger Fist Grip & Right-Hand Fist Basis
  // MUST be built here in pristine normalized bind pose BEFORE any arm-drop pose!
  // ---------------------------------------------------------------------------
  type FingerName = 'thumb' | 'index' | 'middle' | 'ring' | 'pinky';
  interface FingerJointRig {
    bone: THREE.Object3D;
    finger: FingerName;
    phalanx: 0 | 1 | 2;
    restLocalQuat: THREE.Quaternion;
    localCurlAxis: THREE.Vector3;
  }
  interface HandGeometryBasis {
    handFwd: THREE.Vector3;
    knuckleSpan: THREE.Vector3;
    palmNormal: THREE.Vector3;
    entries: FingerJointRig[];
  }

  const buildHandFingerRig = (side: 'left' | 'right'): HandGeometryBasis => {
    const entries: FingerJointRig[] = [];
    const prefix = side === 'left' ? 'left' : 'right';
    const sideSign = side === 'left' ? 1 : -1;
    const fingerNames: FingerName[] = ['thumb', 'index', 'middle', 'ring', 'pinky'];

    const handBone = side === 'left' ? mBones.handL : mBones.handR;
    const idx1Bone = findBone(new RegExp(`mixamorig:?${prefix}handindex1$|^${prefix}.*index.?0?1$`, 'i'));
    const mid1Bone = side === 'left' ? mBones.middle1L : mBones.middle1R;
    const pnk1Bone = findBone(new RegExp(`mixamorig:?${prefix}handpinky1$|^${prefix}.*pinky.?0?1$`, 'i'));

    const pHandBind = getBindRootPos(handBone);
    const pIdx1Bind = getBindRootPos(idx1Bone);
    const pMid1Bind = getBindRootPos(mid1Bone);
    const pPnk1Bind = getBindRootPos(pnk1Bone);

    const handFwd =
      pHandBind && pMid1Bind && pMid1Bind.distanceToSquared(pHandBind) > 1e-7
        ? pMid1Bind.clone().sub(pHandBind).normalize()
        : new THREE.Vector3(sideSign, 0, 0);
    const knuckleSpan =
      pIdx1Bind && pPnk1Bind && pIdx1Bind.distanceToSquared(pPnk1Bind) > 1e-7
        ? pIdx1Bind.clone().sub(pPnk1Bind).normalize()
        : new THREE.Vector3(0, 0, 1);
    const palmNormal =
      side === 'left'
        ? new THREE.Vector3().crossVectors(handFwd, knuckleSpan)
        : new THREE.Vector3().crossVectors(knuckleSpan, handFwd);
    if (palmNormal.lengthSq() < 1e-6) {
      palmNormal.set(0, -1, 0);
    } else {
      palmNormal.normalize();
      if (palmNormal.y > 0) palmNormal.negate();
    }

    const thumbTargetInward = palmNormal
      .clone()
      .multiplyScalar(0.22)
      .addScaledVector(knuckleSpan, -0.85)
      .addScaledVector(handFwd, 0.45)
      .normalize();

    const pCur = new THREE.Vector3();
    const pNext = new THREE.Vector3();
    const pPrev = new THREE.Vector3();
    const dirRoot = new THREE.Vector3();
    const curlAxisRoot = new THREE.Vector3();

    for (const fName of fingerNames) {
      const chain: Array<THREE.Object3D | undefined> = [
        findBone(new RegExp(`mixamorig:?${prefix}hand${fName}1$|^${prefix}.*${fName}.?0?1$`, 'i')),
        findBone(new RegExp(`mixamorig:?${prefix}hand${fName}2$|^${prefix}.*${fName}.?0?2$`, 'i')),
        findBone(new RegExp(`mixamorig:?${prefix}hand${fName}3$|^${prefix}.*${fName}.?0?3$`, 'i')),
        findBone(new RegExp(`mixamorig:?${prefix}hand${fName}4$|^${prefix}.*${fName}.?0?4$`, 'i'))
      ];
      for (let ph = 0; ph < 3; ph++) {
        const bone = chain[ph];
        if (!bone) continue;
        const restLocalQuat = restQuats.get(bone)?.clone() ?? bone.quaternion.clone();
        const invRest = invRestBoneRootQuats.get(bone);
        if (!invRest) continue;

        bone.getWorldPosition(pCur);
        root.worldToLocal(pCur);
        const child = chain[ph + 1] ?? bone.children.find((c) => c instanceof THREE.Bone);
        if (child) {
          child.getWorldPosition(pNext);
          root.worldToLocal(pNext);
          dirRoot.subVectors(pNext, pCur);
        } else if (ph > 0 && chain[ph - 1]) {
          chain[ph - 1]!.getWorldPosition(pPrev);
          root.worldToLocal(pPrev);
          dirRoot.subVectors(pCur, pPrev);
        } else {
          dirRoot.copy(handFwd);
        }
        if (dirRoot.lengthSq() < 1e-7) dirRoot.copy(handFwd);
        dirRoot.normalize();

        const targetInward = fName === 'thumb' ? thumbTargetInward : palmNormal;
        curlAxisRoot.crossVectors(dirRoot, targetInward);
        if (curlAxisRoot.lengthSq() < 1e-5) {
          curlAxisRoot.copy(knuckleSpan);
          if (side === 'left') curlAxisRoot.negate();
        } else {
          curlAxisRoot.normalize();
        }
        const localCurlAxis = curlAxisRoot.clone().applyQuaternion(invRest).normalize();
        entries.push({
          bone,
          finger: fName,
          phalanx: ph as 0 | 1 | 2,
          restLocalQuat,
          localCurlAxis
        });
      }
    }
    return { handFwd, knuckleSpan, palmNormal, entries };
  };

  const handRigL = buildHandFingerRig('left');
  const handRigR = buildHandFingerRig('right');
  const fingerRigL = handRigL.entries;
  const fingerRigR = handRigR.entries;
  const palmNormalL = handRigL.palmNormal;
  const palmNormalR = handRigR.palmNormal;

  // Build exact right-hand fist-grip basis quaternion in pristine bind pose:
  // +Z points along pinky->index knuckle span angled slightly downward (+handFwd) and outward (-palmNormal),
  // +Y aligns with palmNormalR, +X = Y x Z aligns with cutting edge / crossguard!
  const meleeFistBasisQ = (() => {
    const zGrip = handRigR.knuckleSpan
      .clone()
      .multiplyScalar(0.92)
      .addScaledVector(handRigR.handFwd, 0.36)
      .addScaledVector(handRigR.palmNormal, -0.14)
      .normalize();
    const yGrip = new THREE.Vector3().crossVectors(zGrip, handRigR.handFwd);
    if (yGrip.lengthSq() < 1e-6) {
      yGrip.copy(handRigR.palmNormal);
    } else {
      yGrip.normalize();
      if (yGrip.dot(handRigR.palmNormal) < 0) yGrip.negate();
    }
    const xGrip = new THREE.Vector3().crossVectors(yGrip, zGrip).normalize();
    const basis = new THREE.Matrix4().makeBasis(xGrip, yGrip, zGrip);
    return new THREE.Quaternion().setFromRotationMatrix(basis).normalize();
  })();

  const meleeFistBasisQL = (() => {
    const zGrip = handRigL.knuckleSpan
      .clone()
      .multiplyScalar(0.92)
      .addScaledVector(handRigL.handFwd, 0.36)
      .addScaledVector(handRigL.palmNormal, -0.14)
      .normalize();
    const yGrip = new THREE.Vector3().crossVectors(handRigL.handFwd, zGrip);
    if (yGrip.lengthSq() < 1e-6) {
      yGrip.copy(handRigL.palmNormal);
    } else {
      yGrip.normalize();
      if (yGrip.dot(handRigL.palmNormal) < 0) yGrip.negate();
    }
    const xGrip = new THREE.Vector3().crossVectors(yGrip, zGrip).normalize();
    const basis = new THREE.Matrix4().makeBasis(xGrip, yGrip, zGrip);
    return new THREE.Quaternion().setFromRotationMatrix(basis).normalize();
  })();

  // Measure each GLB's actual bind-pose arm angle from straight down (-Y) for offline procedural fallback
  const measureArmDropDelta = (arm?: THREE.Object3D, foreArm?: THREE.Object3D, fallback = 0.72): number => {
    if (!arm || !foreArm) return fallback;
    const pArm = new THREE.Vector3();
    const pFore = new THREE.Vector3();
    arm.getWorldPosition(pArm);
    foreArm.getWorldPosition(pFore);
    const dir = pFore.sub(pArm);
    if (dir.lengthSq() < 1e-6) return fallback;
    dir.normalize();
    const down = new THREE.Vector3(0, -1, 0);
    const angleFromDown = Math.acos(THREE.MathUtils.clamp(dir.dot(down), -1, 1));
    const targetRestAngle = 0.28; // ~16 degrees from vertical
    return Math.max(0, Math.min(1.25, angleFromDown - targetRestAngle));
  };
  const restArmDropL = measureArmDropDelta(mBones.armL, mBones.foreArmL, 0.75);
  const restArmDropR = measureArmDropDelta(mBones.armR, mBones.foreArmR, 0.75);

  const restoreRestPose = () => {
    for (const b of foundBones) {
      const q = restQuats.get(b);
      if (q) b.quaternion.copy(q);
      const p = restPositions.get(b);
      if (p) b.position.copy(p);
    }
    root.updateMatrixWorld(true);
  };

  const applyProceduralMixamoPose = (clipId: string, timeSec: number) => {
    restoreRestPose();
    if (!mBones.armL && !mBones.armR) return;

    const breath = Math.sin(timeSec * 2.2) * 0.022;

    // Character-space arm lowering: Left arm (+X) rotates -Z down, Right arm (-X) rotates +Z down!
    if (mBones.armL) {
      rotateBoneCharAxis(mBones.armL, root, _axisZ, -(restArmDropL + breath));
      rotateBoneCharAxis(mBones.armL, root, _axisX, 0.06);
    }
    if (mBones.armR) {
      rotateBoneCharAxis(mBones.armR, root, _axisZ, restArmDropR + breath);
      rotateBoneCharAxis(mBones.armR, root, _axisX, 0.06);
    }
    root.updateMatrixWorld(true);
    if (mBones.foreArmL) rotateBoneCharAxis(mBones.foreArmL, root, _axisX, -0.14);
    if (mBones.foreArmR) rotateBoneCharAxis(mBones.foreArmR, root, _axisX, -0.16);
    if (mBones.head) rotateBoneCharAxis(mBones.head, root, _axisY, Math.sin(timeSec * 0.9) * 0.09);

    const isLocomotion =
      clipId === 'walk' ||
      clipId === 'jog' ||
      clipId === 'run' ||
      clipId === 'sprint' ||
      clipId === 'walk_shoot' ||
      clipId === 'run_shoot' ||
      clipId === 'sprint_shoot';
    const isShooting =
      clipId === 'rifle_aim_fire' ||
      clipId === 'walk_shoot' ||
      clipId === 'run_shoot' ||
      clipId === 'sprint_shoot' ||
      clipId === 'jump_shoot' ||
      clipId === 'slide_shoot';

    if (isLocomotion) {
      const isSprint = clipId.startsWith('sprint');
      const isRun = clipId.startsWith('run') || clipId === 'jog';
      const freq = isSprint ? 10.5 : isRun ? 8.2 : 5.4;
      const amp = isSprint ? 0.68 : isRun ? 0.52 : 0.34;
      const s = Math.sin(timeSec * freq);
      const c = Math.cos(timeSec * freq);
      if (mBones.spine) rotateBoneCharAxis(mBones.spine, root, _axisX, isSprint ? 0.22 : 0.1);
      if (mBones.upLegL) rotateBoneCharAxis(mBones.upLegL, root, _axisX, -s * amp);
      if (mBones.upLegR) rotateBoneCharAxis(mBones.upLegR, root, _axisX, s * amp);
      root.updateMatrixWorld(true);
      if (mBones.legL) rotateBoneCharAxis(mBones.legL, root, _axisX, Math.max(0.05, c) * amp * 1.15);
      if (mBones.legR) rotateBoneCharAxis(mBones.legR, root, _axisX, Math.max(0.05, -c) * amp * 1.15);
      if (!isShooting) {
        if (mBones.armL) rotateBoneCharAxis(mBones.armL, root, _axisX, s * amp * 0.9);
        if (mBones.armR) rotateBoneCharAxis(mBones.armR, root, _axisX, -s * amp * 0.9);
      }
    } else if (
      clipId === 'slide' ||
      clipId === 'slide_hold' ||
      clipId === 'slide_enter' ||
      clipId === 'slide_exit' ||
      clipId === 'slide_shoot' ||
      clipId === 'walk_to_slide'
    ) {
      let slideWeight = 1;
      if (clipId === 'slide_enter') {
        const u = Math.min(1, Math.max(0, timeSec / 0.4));
        slideWeight = u * u * (3 - 2 * u);
      } else if (clipId === 'slide_exit') {
        const u = Math.min(1, Math.max(0, timeSec / 0.42));
        slideWeight = 1 - u * u * (3 - 2 * u);
      } else if (clipId === 'slide' || clipId === 'walk_to_slide') {
        const dur = clipId === 'walk_to_slide' ? 2.55 : 2.3;
        const u = ((timeSec % dur) + dur) % dur / dur;
        if (u < 0.28 || u >= 0.9) slideWeight = 0;
        else if (u < 0.46) {
          const e = (u - 0.28) / 0.18;
          slideWeight = e * e * (3 - 2 * e);
        } else if (u < 0.72) slideWeight = 1;
        else {
          const e = (u - 0.72) / 0.18;
          slideWeight = 1 - e * e * (3 - 2 * e);
        }
      }
      if (slideWeight < 0.99) {
        const freq = clipId === 'walk_to_slide' ? 5.4 : 8.2;
        const amp = (clipId === 'walk_to_slide' ? 0.34 : 0.52) * (1 - slideWeight);
        const s = Math.sin(timeSec * freq);
        if (mBones.upLegL) rotateBoneCharAxis(mBones.upLegL, root, _axisX, -s * amp);
        if (mBones.upLegR) rotateBoneCharAxis(mBones.upLegR, root, _axisX, s * amp);
      }
      if (mBones.hips) rotateBoneCharAxis(mBones.hips, root, _axisX, -0.62 * slideWeight);
      if (mBones.upLegL) rotateBoneCharAxis(mBones.upLegL, root, _axisX, -0.5 * slideWeight);
      if (mBones.upLegR) rotateBoneCharAxis(mBones.upLegR, root, _axisX, -0.95 * slideWeight);
      root.updateMatrixWorld(true);
      if (mBones.legR) rotateBoneCharAxis(mBones.legR, root, _axisX, 1.4 * slideWeight);
    } else if (clipId === 'jump_running' || clipId === 'jump_standing' || clipId === 'long_fall' || clipId === 'jump_shoot') {
      if (mBones.upLegL) rotateBoneCharAxis(mBones.upLegL, root, _axisX, -0.65);
      if (mBones.upLegR) rotateBoneCharAxis(mBones.upLegR, root, _axisX, -0.3);
      root.updateMatrixWorld(true);
      if (mBones.legL) rotateBoneCharAxis(mBones.legL, root, _axisX, 1.15);
      if (mBones.legR) rotateBoneCharAxis(mBones.legR, root, _axisX, 0.85);
      if (!isShooting) {
        if (mBones.armL) rotateBoneCharAxis(mBones.armL, root, _axisZ, 0.65);
        if (mBones.armR) rotateBoneCharAxis(mBones.armR, root, _axisZ, -0.65);
      }
    } else if (clipId.includes('sword') || clipId.includes('two_hand')) {
      const sw = Math.sin(timeSec * 5.2);
      if (mBones.armR) {
        rotateBoneCharAxis(mBones.armR, root, _axisX, -1.1 - sw * 0.7);
        rotateBoneCharAxis(mBones.armR, root, _axisY, sw * 0.55);
      }
      if (mBones.spine2) rotateBoneCharAxis(mBones.spine2, root, _axisY, -sw * 0.35);
    } else if (clipId === 'roll' || clipId === 'land_roll') {
      if (mBones.hips) rotateBoneCharAxis(mBones.hips, root, _axisX, (timeSec * 5) % (Math.PI * 2));
    }

    if (isShooting) {
      const recoil = Math.max(0, Math.sin(timeSec * 14.0)) * 0.14;
      if (mBones.spine2) rotateBoneCharAxis(mBones.spine2, root, _axisY, 0.22);
      if (mBones.armR) {
        rotateBoneCharAxis(mBones.armR, root, _axisX, -1.25 - recoil);
        rotateBoneCharAxis(mBones.armR, root, _axisY, 0.2);
      }
      if (mBones.armL) {
        rotateBoneCharAxis(mBones.armL, root, _axisX, -1.32 - recoil * 0.6);
        rotateBoneCharAxis(mBones.armL, root, _axisY, -0.4);
      }
      root.updateMatrixWorld(true);
      if (mBones.foreArmR) rotateBoneCharAxis(mBones.foreArmR, root, _axisX, -0.65);
      if (mBones.foreArmL) rotateBoneCharAxis(mBones.foreArmL, root, _axisX, -0.85);
    }
    root.updateMatrixWorld(true);
  };

  // Apply relaxed initial pose immediately while Mesh2Motion clips finish their ~40ms async fetch
  applyProceduralMixamoPose(spec.activeClipId || 'idle', 0);

  // ---------------------------------------------------------------------------
  // Retargeted CC0 Mesh2Motion AnimationMixer & phase-locked crossfade controller
  // (NEVER plays Tripo3D's useless embedded dummy T-pose clip!)
  // ---------------------------------------------------------------------------
  const mixer: THREE.AnimationMixer | null = isHumanoidRig ? new THREE.AnimationMixer(modelRoot) : null;
  const retargetedClips: THREE.AnimationClip[] = [];
  const loadedActionsByKey = new Map<string, { action: THREE.AnimationAction; clip: THREE.AnimationClip; meta: Mesh2MotionClipMeta }>();
  const pendingByKey = new Map<string, Promise<void>>();

  const customClipKeys = new Set<string>();
  const resolveEffectiveKey = (clipId: string): string => {
    if (customClipKeys.has(clipId) && loadedActionsByKey.has(clipId)) return clipId;
    return getMesh2MotionClipKey(resolveMesh2MotionClipMeta(clipId));
  };

  let requestedClipId = spec.activeClipId || 'idle';
  let requestedKey = resolveEffectiveKey(requestedClipId);
  let activeKey: string | null = null;
  let activeAction: THREE.AnimationAction | null = null;
  let activeMeta: Mesh2MotionClipMeta | null = null;
  let activeClip: THREE.AnimationClip | null = null;
  let pendingFadeDuration = 0.16;

  const computeSmartFadeDuration = (
    fromKey: string | null,
    fromMeta: Mesh2MotionClipMeta | null,
    toKey: string,
    toMeta: Mesh2MotionClipMeta,
    fallbackFade: number
  ): number => {
    if (fromMeta?.syncGroup && toMeta.syncGroup && fromMeta.syncGroup === toMeta.syncGroup) {
      // Phase-locked locomotion <-> shoot blend: crisp 0.10s arm raise/lower with zero leg hitch
      return 0.1;
    }
    if (toKey === 'slide_enter' || fromKey === 'slide_enter') return 0.11;
    if (toKey === 'slide_exit' || fromKey === 'slide_exit') return 0.12;
    if (toKey === 'slide_hold' && fromKey !== 'slide_enter' && fromKey !== 'slide_shoot') {
      // Smooth cushion if anything enters slide_hold directly without slide_enter
      return 0.26;
    }
    if (fromKey === 'slide_hold' && toKey !== 'slide_exit' && toKey !== 'slide_shoot') {
      return 0.26;
    }
    return fallbackFade;
  };

  const activateLoadedKey = (key: string, fadeDuration: number) => {
    const entry = loadedActionsByKey.get(key);
    if (!entry || !mixer) return;
    if (activeKey === key && activeAction === entry.action) return;

    const next = entry.action;
    next.enabled = true;
    next.setLoop(entry.meta.loop ? THREE.LoopRepeat : THREE.LoopOnce, entry.meta.loop ? Infinity : 1);
    next.clampWhenFinished = !entry.meta.loop;
    next.setEffectiveWeight(1);
    next.setEffectiveTimeScale(entry.meta.speed);

    if (activeAction && activeAction !== next) {
      const smartFade = computeSmartFadeDuration(activeKey, activeMeta, key, entry.meta, fadeDuration);
      next.reset();
      // Preserve exact leg stride phase when toggling shooting overlays on the same locomotion cycle
      if (
        activeMeta?.syncGroup &&
        entry.meta.syncGroup &&
        activeMeta.syncGroup === entry.meta.syncGroup &&
        activeClip &&
        activeClip.duration > 0.01 &&
        entry.clip.duration > 0.01
      ) {
        const durA = activeClip.duration;
        const prevNorm = (((activeAction.time % durA) + durA) % durA) / durA;
        next.time = prevNorm * entry.clip.duration;
      }
      next.play();
      activeAction.crossFadeTo(next, Math.max(0.04, smartFade), false);
    } else {
      // Transitioning from procedural fallback into first retargeted clip: reset bones & base snapshot cleanly first!
      restoreRestPose();
      snapshotBaseAnimBones();
      next.reset().play();
    }

    activeKey = key;
    activeAction = next;
    activeMeta = entry.meta;
    activeClip = entry.clip;
  };

  const registerCustomClip = (
    clipId: string,
    clip: THREE.AnimationClip,
    opts?: { loop?: boolean; speed?: number }
  ) => {
    if (!mixer) return;
    const prev = loadedActionsByKey.get(clipId);
    if (prev) {
      prev.action.stop();
      mixer.uncacheClip(prev.clip);
      if (activeKey === clipId) {
        activeKey = null;
        activeAction = null;
        activeMeta = null;
        activeClip = null;
      }
    }
    const named = clip.clone();
    named.name = clipId;
    const meta: Mesh2MotionClipMeta = {
      key: clipId,
      file: `${clipId}.kimodo`,
      url: '',
      loop: opts?.loop ?? true,
      speed: opts?.speed ?? 1.0,
      stripHorizontalRootMotion: true
    };
    const action = mixer.clipAction(named);
    customClipKeys.add(clipId);
    loadedActionsByKey.set(clipId, { action, clip: named, meta });
    const existingIdx = retargetedClips.findIndex((c) => c.name === clipId);
    if (existingIdx >= 0) retargetedClips[existingIdx] = named;
    else retargetedClips.push(named);
    if (requestedClipId === clipId) {
      requestedKey = clipId;
      activateLoadedKey(clipId, 0.14);
    }
  };

  const ensureClipLoaded = (clipId: string): Promise<void> => {
    if (!mixer) return Promise.resolve();
    if (customClipKeys.has(clipId) && loadedActionsByKey.has(clipId)) return Promise.resolve();
    if (!rigSnapshot) return Promise.resolve();
    const meta = resolveMesh2MotionClipMeta(clipId);
    const clipKey = getMesh2MotionClipKey(meta);
    if (loadedActionsByKey.has(clipKey)) return Promise.resolve();

    let inflight = pendingByKey.get(clipKey);
    if (!inflight) {
      inflight = loadAndRetargetMesh2MotionClip(clipId, rigSnapshot)
        .then((loaded) => {
          if (!loaded || !mixer) return;
          const action = mixer.clipAction(loaded.clip);
          loadedActionsByKey.set(clipKey, { action, clip: loaded.clip, meta: loaded.meta });
          retargetedClips.push(loaded.clip);
          // If this is the currently requested clip, immediately crossfade into it!
          if (requestedKey === clipKey) {
            activateLoadedKey(clipKey, pendingFadeDuration);
          }
        })
        .catch(() => {
          // Offline / SSR fallback handled gracefully via procedural pose
        })
        .finally(() => {
          pendingByKey.delete(clipKey);
        });
      pendingByKey.set(clipKey, inflight);
    }
    return inflight;
  };

  const bakePackClips = async (clipIds: string[]): Promise<THREE.AnimationClip[]> => {
    const uniqueIds = Array.from(new Set(clipIds.filter(Boolean)));
    const baked: THREE.AnimationClip[] = [];
    for (const cid of uniqueIds) {
      if (customClipKeys.has(cid) && loadedActionsByKey.has(cid)) {
        const cloned = loadedActionsByKey.get(cid)!.clip.clone();
        cloned.name = cid;
        baked.push(cloned);
        continue;
      }
      await ensureClipLoaded(cid);
      const key = resolveEffectiveKey(cid);
      const entry = loadedActionsByKey.get(key);
      if (entry) {
        const cloned = entry.clip.clone();
        cloned.name = cid;
        baked.push(cloned);
      }
    }
    return baked;
  };

  const setActiveClip = (clipId: string, fadeDuration = 0.16) => {
    const nextId = clipId || 'idle';
    const clipKey = resolveEffectiveKey(nextId);
    requestedClipId = nextId;
    requestedKey = clipKey;
    pendingFadeDuration = fadeDuration;

    if (loadedActionsByKey.has(clipKey)) {
      activateLoadedKey(clipKey, fadeDuration);
    } else {
      void ensureClipLoaded(nextId);
    }
  };

  const baseModelRootY = modelRoot.position.y;
  let currentGroundLift = 0;
  const _groundTmp = new THREE.Vector3();

  // Dynamic Foot-Plant Auto-Grounding Solver:
  // Ensures planted feet/boots NEVER sink below Y = 0.000 on Stride, Studio, 2D Run, or Dungeon floors
  // while smoothly damping across grounded <-> airborne transitions so vertical arcs never pop!
  const applyAutoGroundLift = (clipId: string, dt?: number) => {
    if (isHeadOnly || !isHumanoidRig) return;
    const isAirborneClip = /jump|fall|roll|flip/i.test(clipId || '');
    let targetLift = 0;

    modelRoot.position.y = baseModelRootY;
    if (!isAirborneClip) {
      root.updateMatrixWorld(true);
      const bindFootY = bodyProfile.ankleHeight;
      let minDeficit = 0;
      const checkBone = (bone: THREE.Object3D | undefined, floorMinY: number) => {
        if (!bone) return;
        bone.getWorldPosition(_groundTmp);
        root.worldToLocal(_groundTmp);
        const deficit = floorMinY - _groundTmp.y;
        if (deficit > minDeficit) minDeficit = deficit;
      };

      checkBone(mBones.footL, bindFootY + 0.008 * s);
      checkBone(mBones.footR, bindFootY + 0.008 * s);
      checkBone(mBones.toeBaseL, 0.022 * s);
      checkBone(mBones.toeBaseR, 0.022 * s);
      targetLift = THREE.MathUtils.clamp(minDeficit, 0, 0.16 * s);
    }

    if (dt !== undefined && dt > 0) {
      const alpha = 1 - Math.exp(-22 * Math.min(0.05, dt));
      currentGroundLift = THREE.MathUtils.lerp(currentGroundLift, targetLift, alpha);
      if (Math.abs(currentGroundLift - targetLift) < 1e-4) currentGroundLift = targetLift;
    } else {
      currentGroundLift = targetLift;
    }

    if (Math.abs(currentGroundLift) > 1e-4) {
      modelRoot.position.y = baseModelRootY + currentGroundLift;
      root.updateMatrixWorld(true);
    }
  };

  // Manual Interactive Bone Pose Overrides (additive char-space rotation + local position offset)
  let manualBoneOverrides: Record<string, BonePoseOverride> = {};
  const baseAnimBoneQuats = new Map<THREE.Object3D, THREE.Quaternion>();
  const baseAnimBonePos = new Map<THREE.Object3D, THREE.Vector3>();
  const _overrideEuler = new THREE.Euler(0, 0, 0, 'XYZ');
  const _overrideQuat = new THREE.Quaternion();

  const snapshotBaseAnimBones = () => {
    for (const b of foundBones) {
      let q = baseAnimBoneQuats.get(b);
      if (!q) {
        q = new THREE.Quaternion();
        baseAnimBoneQuats.set(b, q);
      }
      q.copy(b.quaternion);
      let p = baseAnimBonePos.get(b);
      if (!p) {
        p = new THREE.Vector3();
        baseAnimBonePos.set(b, p);
      }
      p.copy(b.position);
    }
  };
  snapshotBaseAnimBones();

  const applyManualBoneOverrides = () => {
    const entries = Object.entries(manualBoneOverrides);
    for (const b of foundBones) {
      const q = baseAnimBoneQuats.get(b);
      if (q) b.quaternion.copy(q);
      const p = baseAnimBonePos.get(b);
      if (p) b.position.copy(p);
    }
    if (entries.length === 0) return;
    root.updateMatrixWorld(true);
    const invModelScale = 1 / Math.max(1e-4, modelRoot.scale.x || 1);
    for (const [bName, ov] of entries) {
      const bone = bones[bName];
      if (!bone || !ov) continue;
      const [rx, ry, rz] = ov.rotDeg;
      if (Math.abs(rx) > 0.01 || Math.abs(ry) > 0.01 || Math.abs(rz) > 0.01) {
        _overrideEuler.set(
          THREE.MathUtils.degToRad(rx),
          THREE.MathUtils.degToRad(ry),
          THREE.MathUtils.degToRad(rz),
          'XYZ'
        );
        _overrideQuat.setFromEuler(_overrideEuler);
        bone.quaternion.multiply(_overrideQuat);
      }
      if (ov.posOffset) {
        const [px, py, pz] = ov.posOffset;
        if (Math.abs(px) > 1e-4 || Math.abs(py) > 1e-4 || Math.abs(pz) > 1e-4) {
          bone.position.x += px * invModelScale;
          bone.position.y += py * invModelScale;
          bone.position.z += pz * invModelScale;
        }
      }
    }
    root.updateMatrixWorld(true);
  };

  const preFaceHeadQ = new THREE.Quaternion();
  const preFaceNeckQ = new THREE.Quaternion();
  const snapshotPreFaceHeadPose = () => {
    if (mBones.head) preFaceHeadQ.copy(mBones.head.quaternion);
    if (mBones.neck) preFaceNeckQ.copy(mBones.neck.quaternion);
  };
  snapshotPreFaceHeadPose();

  const setBonePoseOverrides = (overrides: Record<string, BonePoseOverride>) => {
    manualBoneOverrides = { ...overrides };
    applyManualBoneOverrides();
    snapshotPreFaceHeadPose();
    syncAnchorsToBones();
  };

  const baseAnimForeArmRQ = new THREE.Quaternion();
  const baseAnimHandRQ = new THREE.Quaternion();
  let hasBaseAnimArmR = false;
  const snapshotRightArmBasePose = () => {
    if (mBones.foreArmR) baseAnimForeArmRQ.copy(mBones.foreArmR.quaternion);
    if (mBones.handR) baseAnimHandRQ.copy(mBones.handR.quaternion);
    hasBaseAnimArmR = Boolean(mBones.foreArmR && mBones.handR);
    snapshotPreFaceHeadPose();
  };
  snapshotRightArmBasePose();

  // Restore clean post-mixer (pre-manual-override, pre-facial, pre-finger-curl) bone transforms before mixer.update():
  // - Keyed bones stay coherent with THREE.PropertyMixer's accu0===accu1 dirty check (zero T-pose flicker on jumps/falls!)
  // - Un-keyed bones (fingers, shoulders, leaf/twist bones) revert to rest pose (zero override spin accumulation in Skel!)
  const restoreBaseAnimBonesWithoutMatrixUpdate = () => {
    for (const b of foundBones) {
      const q = baseAnimBoneQuats.get(b) ?? restQuats.get(b);
      if (q) b.quaternion.copy(q);
      const p = baseAnimBonePos.get(b) ?? restPositions.get(b);
      if (p) b.position.copy(p);
    }
  };

  const updateAnimation = (dt: number, clipId: string, timeSec: number, speed: number, playing: boolean) => {
    const safeSpeed = Number.isFinite(speed) && speed > 0 ? speed : 1;
    const targetId = clipId || 'idle';
    const targetKey = resolveEffectiveKey(targetId);

    if (targetKey !== requestedKey || targetId !== requestedClipId) {
      setActiveClip(targetId, 0.16);
    }

    if (mixer && activeAction && activeMeta && activeClip) {
      restoreBaseAnimBonesWithoutMatrixUpdate();
      const rate = activeMeta.speed * safeSpeed;
      activeAction.setEffectiveTimeScale(rate);
      if (playing) {
        mixer.update(Math.min(0.08, Math.max(0, dt)));
      } else {
        // Exact scrubbing / paused evaluation
        const dur = Math.max(0.01, activeClip.duration);
        const scaledT = Math.max(0, timeSec * rate);
        activeAction.time = activeMeta.loop ? scaledT % dur : Math.min(dur, scaledT);
        mixer.update(0);
      }
      root.updateMatrixWorld(true);
    } else {
      // Fallback only during the brief initial fetch (<150ms) or when offline/non-humanoid
      applyProceduralMixamoPose(targetId, timeSec * safeSpeed);
    }
    snapshotBaseAnimBones();
    applyManualBoneOverrides();
    applyAutoGroundLift(targetId, playing ? dt : undefined);
    snapshotRightArmBasePose();
  };

  const sampleClipAtTime = (clipId: string, timeSec: number) => {
    const targetId = clipId || 'idle';
    const clipKey = resolveEffectiveKey(targetId);
    const entry = loadedActionsByKey.get(clipKey);
    if (mixer && entry) {
      restoreBaseAnimBonesWithoutMatrixUpdate();
      activateLoadedKey(clipKey, 0);
      const dur = Math.max(0.01, entry.clip.duration);
      const scaledT = Math.max(0, timeSec * entry.meta.speed);
      entry.action.time = entry.meta.loop ? scaledT % dur : Math.min(dur, scaledT);
      mixer.update(0);
      root.updateMatrixWorld(true);
    } else {
      applyProceduralMixamoPose(targetId, timeSec);
    }
    snapshotBaseAnimBones();
    applyManualBoneOverrides();
    applyAutoGroundLift(targetId);
    snapshotRightArmBasePose();
  };

  // Preload active clip immediately + core locomotion/parkour/combat clips asynchronously
  if (isHumanoidRig && typeof fetch === 'function') {
    const initialClip = spec.activeClipId || 'idle';
    setActiveClip(initialClip, 0.12);
    void ensureClipLoaded(initialClip).then(() => {
      for (const cid of MESH2MOTION_CORE_PRELOAD_CLIPS) {
        void ensureClipLoaded(cid);
      }
    });
  }

  // ---------------------------------------------------------------------------
  // Gear anchor measurement & frame-synchronized 3D bone/segment tracking
  // ---------------------------------------------------------------------------
  type AnchorSyncMode = 'bone_delta' | 'shoulder_damped' | 'segment_down' | 'segment_up' | 'foot_grounded';

  interface BoneBinding {
    anchor: THREE.Group;
    bone: THREE.Object3D;
    mode: AnchorSyncMode;
    offset: THREE.Vector3;
    midpointBone?: THREE.Object3D;
    midpointAlpha?: number;
    alignTargetBone?: THREE.Object3D;
    forwardHintBone?: THREE.Object3D;
    parentRefBone?: THREE.Object3D;
    dampWeight?: number;
    bindAnkleY?: number;
    restFootElev?: number;
  }
  const boneBindings: BoneBinding[] = [];

  const makeSlotAnchor = (
    slot: GearBoneSlot,
    fallbackPos: [number, number, number],
    worldOffset: [number, number, number] = [0, 0, 0],
    extra: {
      mode?: AnchorSyncMode;
      midpointBone?: THREE.Object3D;
      midpointAlpha?: number;
      alignTargetBone?: THREE.Object3D;
      forwardHintBone?: THREE.Object3D;
      parentRefBone?: THREE.Object3D;
      dampWeight?: number;
      bindAnkleY?: number;
      restFootElev?: number;
    } = {}
  ): THREE.Group => {
    const anchor = new THREE.Group();
    anchor.name = `gear_anchor_${slot}`;
    root.add(anchor);

    const patterns = BONE_PATTERNS[slot];
    let matchedBone: THREE.Object3D | undefined;
    for (const pat of patterns) {
      matchedBone = foundBones.find((b) => pat.test(b.name));
      if (matchedBone) break;
    }

    if (matchedBone) {
      const worldPos = new THREE.Vector3();
      matchedBone.getWorldPosition(worldPos);
      const localInRoot = root.worldToLocal(worldPos.clone());
      anchor.position.set(
        localInRoot.x + worldOffset[0],
        extra.bindAnkleY !== undefined ? Math.max(extra.bindAnkleY, localInRoot.y + worldOffset[1]) : localInRoot.y + worldOffset[1],
        localInRoot.z + worldOffset[2]
      );
      boneBindings.push({
        anchor,
        bone: matchedBone,
        mode: extra.mode ?? 'bone_delta',
        offset: new THREE.Vector3(...worldOffset),
        midpointBone: extra.midpointBone,
        midpointAlpha: extra.midpointAlpha,
        alignTargetBone: extra.alignTargetBone,
        forwardHintBone: extra.forwardHintBone,
        parentRefBone: extra.parentRefBone,
        dampWeight: extra.dampWeight,
        bindAnkleY: extra.bindAnkleY,
        restFootElev: extra.restFootElev
      });
    } else {
      anchor.position.set(...fallbackPos);
    }
    return anchor;
  };

  const anchors: GearAnchorSet = {
    head: makeSlotAnchor('head', [0, h * 0.88, 0], [0, 0, 0], { mode: 'bone_delta' }),
    chest: makeSlotAnchor('chest', [0, h * 0.69, 0], [0, 0, 0], {
      mode: 'bone_delta',
      midpointBone: mBones.spine1
    }),
    back: makeSlotAnchor('back', [0, h * 0.72, -bodyProfile.chestDepth * 0.38], [0, 0.02 * s, -bodyProfile.chestDepth * 0.38], {
      mode: 'bone_delta'
    }),
    hips: makeSlotAnchor('hips', [0, h * 0.53, 0], [0, 0, 0], { mode: 'bone_delta' }),
    shoulderL: makeSlotAnchor('shoulderL', [bodyProfile.shoulderSpan * 0.5, h * 0.80, 0], [0, 0, 0], {
      mode: 'shoulder_damped',
      parentRefBone: mBones.spine2,
      dampWeight: 0.44
    }),
    shoulderR: makeSlotAnchor('shoulderR', [-bodyProfile.shoulderSpan * 0.5, h * 0.80, 0], [0, 0, 0], {
      mode: 'shoulder_damped',
      parentRefBone: mBones.spine2,
      dampWeight: 0.44
    }),
    wristL: makeSlotAnchor('wristL', [0.24 * s, h * 0.52, 0.04 * s], [0, 0, 0], {
      mode: 'segment_up',
      alignTargetBone: mBones.foreArmL
    }),
    wristR: makeSlotAnchor('wristR', [-0.24 * s, h * 0.52, 0.04 * s], [0, 0, 0], {
      mode: 'segment_up',
      alignTargetBone: mBones.foreArmR
    }),
    handL: makeSlotAnchor(
      'handL',
      [0.25 * s, h * 0.49, 0.06 * s],
      [palmNormalL.x * 0.024 * s, palmNormalL.y * 0.024 * s, palmNormalL.z * 0.024 * s],
      {
        mode: 'bone_delta',
        midpointBone: mBones.middle1L,
        midpointAlpha: 0.56
      }
    ),
    handR: makeSlotAnchor(
      'handR',
      [-0.25 * s, h * 0.49, 0.06 * s],
      [palmNormalR.x * 0.024 * s, palmNormalR.y * 0.024 * s, palmNormalR.z * 0.024 * s],
      {
        mode: 'bone_delta',
        midpointBone: mBones.middle1R,
        midpointAlpha: 0.56
      }
    ),
    thighL: makeSlotAnchor('thighL', [0.1 * s, h * 0.52, 0], [0, 0, 0], {
      mode: 'segment_down',
      alignTargetBone: mBones.legL
    }),
    thighR: makeSlotAnchor('thighR', [-0.1 * s, h * 0.52, 0], [0, 0, 0], {
      mode: 'segment_down',
      alignTargetBone: mBones.legR
    }),
    kneeL: makeSlotAnchor('kneeL', [0.1 * s, h * 0.29, 0], [0, 0, 0], {
      mode: 'segment_down',
      alignTargetBone: mBones.footL,
      forwardHintBone: mBones.toeBaseL
    }),
    kneeR: makeSlotAnchor('kneeR', [-0.1 * s, h * 0.29, 0], [0, 0, 0], {
      mode: 'segment_down',
      alignTargetBone: mBones.footR,
      forwardHintBone: mBones.toeBaseR
    }),
    ankleL: makeSlotAnchor('ankleL', [0.09 * s, bodyProfile.ankleHeight, 0], [0, 0, 0], {
      mode: 'foot_grounded',
      alignTargetBone: mBones.toeBaseL,
      bindAnkleY: bodyProfile.ankleHeight,
      restFootElev: restFootElevL
    }),
    ankleR: makeSlotAnchor('ankleR', [-0.09 * s, bodyProfile.ankleHeight, 0], [0, 0, 0], {
      mode: 'foot_grounded',
      alignTargetBone: mBones.toeBaseR,
      bindAnkleY: bodyProfile.ankleHeight,
      restFootElev: restFootElevR
    }),
    bodyProfile
  };

  type FingerCurlMap = Record<FingerName, [number, number, number]>;
  const HAND_CURL_PRESETS: Record<string, FingerCurlMap> = {
    open: {
      thumb: [0.04, 0.04, 0.02],
      index: [0.02, 0.02, 0.02],
      middle: [0.02, 0.02, 0.02],
      ring: [0.03, 0.03, 0.02],
      pinky: [0.04, 0.04, 0.02]
    },
    relaxed: {
      thumb: [0.16, 0.18, 0.10],
      index: [0.22, 0.28, 0.16],
      middle: [0.28, 0.34, 0.20],
      ring: [0.34, 0.40, 0.24],
      pinky: [0.40, 0.44, 0.28]
    },
    fist: {
      thumb: [0.46, 0.56, 0.36],
      index: [0.88, 0.98, 0.74],
      middle: [0.92, 1.02, 0.76],
      ring: [0.94, 1.02, 0.76],
      pinky: [0.90, 0.98, 0.72]
    },
    sword_grip: {
      thumb: [0.44, 0.54, 0.36],
      index: [0.78, 0.90, 0.66],
      middle: [0.84, 0.96, 0.70],
      ring: [0.88, 0.98, 0.72],
      pinky: [0.84, 0.94, 0.68]
    },
    two_hand_grip: {
      thumb: [0.42, 0.52, 0.34],
      index: [0.76, 0.88, 0.64],
      middle: [0.82, 0.94, 0.68],
      ring: [0.86, 0.96, 0.70],
      pinky: [0.82, 0.92, 0.66]
    },
    rifle_grip: {
      thumb: [0.44, 0.52, 0.32],
      index: [0.36, 0.46, 0.28],
      middle: [0.84, 0.94, 0.68],
      ring: [0.88, 0.96, 0.70],
      pinky: [0.84, 0.92, 0.66]
    },
    bow_grip: {
      thumb: [0.40, 0.48, 0.30],
      index: [0.74, 0.84, 0.62],
      middle: [0.80, 0.90, 0.66],
      ring: [0.84, 0.92, 0.68],
      pinky: [0.80, 0.88, 0.64]
    },
    staff_grip: {
      thumb: [0.42, 0.50, 0.34],
      index: [0.76, 0.88, 0.64],
      middle: [0.82, 0.92, 0.68],
      ring: [0.84, 0.94, 0.70],
      pinky: [0.80, 0.90, 0.66]
    },
    shield_grip: {
      thumb: [0.42, 0.52, 0.34],
      index: [0.80, 0.92, 0.66],
      middle: [0.86, 0.96, 0.70],
      ring: [0.88, 0.98, 0.70],
      pinky: [0.84, 0.92, 0.66]
    },
    point: {
      thumb: [0.42, 0.48, 0.30],
      index: [0.04, 0.04, 0.02],
      middle: [0.88, 0.98, 0.70],
      ring: [0.90, 1.00, 0.72],
      pinky: [0.88, 0.96, 0.68]
    },
    peace: {
      thumb: [0.44, 0.52, 0.32],
      index: [0.04, 0.04, 0.02],
      middle: [0.04, 0.04, 0.02],
      ring: [0.88, 0.98, 0.70],
      pinky: [0.88, 0.96, 0.68]
    },
    thumbs_up: {
      thumb: [-0.15, -0.05, 0.02],
      index: [0.88, 0.98, 0.72],
      middle: [0.92, 1.00, 0.74],
      ring: [0.94, 1.02, 0.74],
      pinky: [0.90, 0.98, 0.70]
    }
  };

  let currentMainHand: string = spec.gear?.mainHand ?? 'none';
  let currentOffHand: string = spec.gear?.offHand ?? 'none';
  let currentGloves: string = spec.gear?.gloves ?? 'none';
  let currentHandPoseL: string = spec.handPoseLeft ?? 'relaxed';
  let currentHandPoseR: string = spec.handPoseRight ?? 'relaxed';

  const resolveEffectiveHandPose = (side: 'left' | 'right'): string => {
    if (side === 'right') {
      if (currentMainHand === 'rifle') return 'rifle_grip';
      if (currentMainHand === 'staff') return 'staff_grip';
      if (currentMainHand === 'greatsword') return 'two_hand_grip';
      if (
        currentMainHand === 'sword' ||
        currentMainHand === 'battle_axe' ||
        currentMainHand === 'war_hammer' ||
        currentMainHand === 'dagger'
      ) {
        return 'sword_grip';
      }
      return currentHandPoseR || 'relaxed';
    }
    if (currentMainHand === 'bow' || currentMainHand === 'rifle') return 'bow_grip';
    if (currentOffHand && currentOffHand !== 'none') return 'shield_grip';
    return currentHandPoseL || 'relaxed';
  };

  const _fingerCurlQ = new THREE.Quaternion();
  const applyHandFingerPoses = () => {
    const applyRig = (rig: FingerJointRig[], poseName: string) => {
      if (rig.length === 0) return;
      const preset = HAND_CURL_PRESETS[poseName] ?? HAND_CURL_PRESETS.relaxed;
      for (let i = 0; i < rig.length; i++) {
        const j = rig[i];
        const angle = preset[j.finger][j.phalanx];
        _fingerCurlQ.setFromAxisAngle(j.localCurlAxis, angle);
        j.bone.quaternion.copy(j.restLocalQuat).multiply(_fingerCurlQ);
        const ov = manualBoneOverrides[j.bone.name];
        if (ov) {
          const [rx, ry, rz] = ov.rotDeg;
          if (Math.abs(rx) > 0.01 || Math.abs(ry) > 0.01 || Math.abs(rz) > 0.01) {
            _overrideEuler.set(
              THREE.MathUtils.degToRad(rx),
              THREE.MathUtils.degToRad(ry),
              THREE.MathUtils.degToRad(rz),
              'XYZ'
            );
            _overrideQuat.setFromEuler(_overrideEuler);
            j.bone.quaternion.multiply(_overrideQuat);
          }
        }
      }
    };
    applyRig(fingerRigL, resolveEffectiveHandPose('left'));
    applyRig(fingerRigR, resolveEffectiveHandPose('right'));
  };

  // Pre-allocated scratch math objects (zero per-frame GC allocations)
  const tmpPos = new THREE.Vector3();
  const tmpMid = new THREE.Vector3();
  const tmpTarget = new THREE.Vector3();
  const tmpOffset = new THREE.Vector3();
  const tmpUp = new THREE.Vector3();
  const tmpFwd = new THREE.Vector3();
  const tmpToe = new THREE.Vector3();
  const tmpX = new THREE.Vector3();
  const tmpZ = new THREE.Vector3();
  const tmpBasis = new THREE.Matrix4();
  const tmpRootQ = new THREE.Quaternion();
  const tmpRootInvQ = new THREE.Quaternion();
  const tmpBoneQ = new THREE.Quaternion();
  const tmpDeltaQ = new THREE.Quaternion();
  const tmpRefQ = new THREE.Quaternion();
  const tmpRelQ = new THREE.Quaternion();
  const tmpYawQ = new THREE.Quaternion();
  const tmpHipsDeltaQ = new THREE.Quaternion();
  const _identityQ = new THREE.Quaternion();

  const computeBoneDeltaRootQuat = (bone: THREE.Object3D, out: THREE.Quaternion): THREE.Quaternion => {
    const invRest = invRestBoneRootQuats.get(bone);
    if (!invRest) return out.identity();
    bone.getWorldQuaternion(tmpBoneQ);
    // deltaQ = (rootInvQ * boneWorldQ) * inv(restBoneRootQ)
    return out.copy(tmpRootInvQ).multiply(tmpBoneQ).multiply(invRest).normalize();
  };

  const _rifleCarryDir = new THREE.Vector3(-0.08, -0.32, 0.94).normalize();
  // +21 deg outward laterally (-X on right hand) + forward (+Z) so Arcane Staff clears the Wizard Hat brim completely!
  const _staffCarryDir = new THREE.Vector3(-0.36, 0.91, 0.20).normalize();
  const _staffForwardHint = new THREE.Vector3(0, 0, 1);
  const _rifleRecoilUp = new THREE.Vector3(0, 1, 0);
  const _carryBasisQ = new THREE.Quaternion();

  const _meleeForeArmAxis = new THREE.Vector3();
  const syncAnchorsToBones = () => {
    const isRifleEquipped = currentMainHand === 'rifle';
    const isStaffEquipped = currentMainHand === 'staff';
    const isMeleeEquipped =
      currentMainHand === 'sword' ||
      currentMainHand === 'greatsword' ||
      currentMainHand === 'battle_axe' ||
      currentMainHand === 'war_hammer' ||
      currentMainHand === 'dagger';
    const hasEnclosedHandArmor =
      currentGloves === 'steel_gauntlets' ||
      currentGloves === 'leather_gloves' ||
      currentGloves === 'cyber_gloves';

    // Natural anatomical right-hand supination when gripping melee weapons:
    // Idle/locomotion animations hang palms backward (thumb inward +X), which aims a sword across the thighs.
    // Rotating foreArmR (+0.50 rad) + handR (+0.68 rad) around the live forearm axis turns the thumb forward (+Z)
    // and palm inward (+X) so fist + blade carry naturally forward & slightly downward-outward!
    if (hasBaseAnimArmR && mBones.foreArmR && mBones.handR) {
      mBones.foreArmR.quaternion.copy(baseAnimForeArmRQ);
      mBones.handR.quaternion.copy(baseAnimHandRQ);
      if (isMeleeEquipped) {
        root.updateMatrixWorld(true);
        mBones.foreArmR.getWorldPosition(tmpPos);
        mBones.handR.getWorldPosition(tmpTarget);
        root.worldToLocal(tmpPos);
        root.worldToLocal(tmpTarget);
        _meleeForeArmAxis.subVectors(tmpTarget, tmpPos);
        if (_meleeForeArmAxis.lengthSq() > 1e-5) {
          _meleeForeArmAxis.normalize();
          // Keep elbow twist gentle (+0.16 rad) so LBS elbow skin never pinches,
          // and apply the remaining supination (+0.96 rad) on handR (hidden inside vambrace/gauntlet)
          rotateBoneCharAxis(mBones.foreArmR, root, _meleeForeArmAxis, 0.16);
          root.updateMatrixWorld(true);
          rotateBoneCharAxis(mBones.handR, root, _meleeForeArmAxis, 0.96);
        }
      }
    }

    // Apply articulated 40-bone finger weapon-grip curls before updating world matrices & palm anchors
    applyHandFingerPoses();
    root.updateMatrixWorld(true);
    root.getWorldQuaternion(tmpRootQ);
    tmpRootInvQ.copy(tmpRootQ).invert();

    if (mBones.hips) {
      computeBoneDeltaRootQuat(mBones.hips, tmpHipsDeltaQ);
    } else {
      tmpHipsDeltaQ.identity();
    }

    const isRifleAimClip =
      isRifleEquipped && /rifle|shoot|fire/i.test(requestedClipId);

    for (const binding of boneBindings) {
      binding.bone.getWorldPosition(tmpPos);
      root.worldToLocal(tmpPos);

      if (binding.midpointBone) {
        binding.midpointBone.getWorldPosition(tmpMid);
        root.worldToLocal(tmpMid);
        tmpPos.lerp(tmpMid, binding.midpointAlpha ?? 0.5);
      }

      // Two-hand rifle socket alignment: lock barrel directly from trigger hand (handR) -> support hand (handL)!
      if (isRifleEquipped && binding.anchor.name === 'gear_anchor_handR') {
        if (isRifleAimClip && mBones.handL) {
          mBones.handL.getWorldPosition(tmpTarget);
          root.worldToLocal(tmpTarget);
          tmpZ.subVectors(tmpTarget, tmpPos);
          if (tmpZ.lengthSq() > 1e-4) {
            tmpZ.normalize();
            tmpX.crossVectors(_rifleRecoilUp, tmpZ);
            if (tmpX.lengthSq() < 1e-5) tmpX.set(1, 0, 0);
            else tmpX.normalize();
            tmpUp.crossVectors(tmpZ, tmpX).normalize();
            tmpBasis.makeBasis(tmpX, tmpUp, tmpZ);
            binding.anchor.quaternion.setFromRotationMatrix(tmpBasis);
            // Seat pistol grip cleanly in right palm with cheek-weld clearance (+0.012m fwd) & slide knee clearance
            const isSlideShoot = requestedKey === 'slide_shoot';
            const upOff = (isSlideShoot ? 0.062 : 0.03) * s;
            const fwdOff = (isSlideShoot ? 0.01 : 0.008) * s;
            binding.anchor.position.copy(tmpPos).addScaledVector(tmpUp, upOff).addScaledVector(tmpZ, fwdOff);
            continue;
          }
        }
        // Tactical low-ready carry blended cleanly with live handR orientation
        computeBoneDeltaRootQuat(binding.bone, tmpDeltaQ);
        tmpZ.copy(_rifleCarryDir);
        tmpX.crossVectors(_rifleRecoilUp, tmpZ).normalize();
        tmpUp.crossVectors(tmpZ, tmpX).normalize();
        tmpBasis.makeBasis(tmpX, tmpUp, tmpZ);
        _carryBasisQ.setFromRotationMatrix(tmpBasis);
        tmpRefQ.copy(tmpHipsDeltaQ).multiply(_carryBasisQ).normalize();
        tmpRelQ.copy(tmpDeltaQ).multiply(meleeFistBasisQ).normalize();
        binding.anchor.quaternion.copy(tmpRefQ).slerp(tmpRelQ, 0.35).normalize();
        tmpOffset.copy(binding.offset).applyQuaternion(tmpDeltaQ);
        binding.anchor.position.copy(tmpPos).add(tmpOffset);
        continue;
      }

      // Arcane Staff upright carry: seated inside right palm, angled +12 deg outward laterally to clear Wizard Hat
      if (isStaffEquipped && binding.anchor.name === 'gear_anchor_handR') {
        computeBoneDeltaRootQuat(binding.bone, tmpDeltaQ);
        tmpZ.copy(_staffCarryDir);
        tmpX.crossVectors(_staffForwardHint, tmpZ).normalize();
        tmpUp.crossVectors(tmpZ, tmpX).normalize();
        tmpBasis.makeBasis(tmpX, tmpUp, tmpZ);
        _carryBasisQ.setFromRotationMatrix(tmpBasis);
        binding.anchor.quaternion.copy(tmpHipsDeltaQ).multiply(_carryBasisQ).normalize();
        tmpOffset.copy(palmNormalR).multiplyScalar(0.022 * s).applyQuaternion(tmpDeltaQ);
        binding.anchor.position.copy(tmpPos).add(tmpOffset);
        continue;
      }

      // True 1:1 hand-locked melee weapons & sculpted armored right gauntlet fist across ALL clips!
      if ((isMeleeEquipped || hasEnclosedHandArmor) && binding.anchor.name === 'gear_anchor_handR') {
        computeBoneDeltaRootQuat(binding.bone, tmpDeltaQ);
        binding.anchor.quaternion.copy(tmpDeltaQ).multiply(meleeFistBasisQ).normalize();
        tmpOffset.copy(binding.offset).applyQuaternion(tmpDeltaQ);
        binding.anchor.position.copy(tmpPos).add(tmpOffset);
        continue;
      }

      // True 1:1 hand-locked sculpted armored left gauntlet fist across ALL clips!
      if (hasEnclosedHandArmor && binding.anchor.name === 'gear_anchor_handL') {
        computeBoneDeltaRootQuat(binding.bone, tmpDeltaQ);
        binding.anchor.quaternion.copy(tmpDeltaQ).multiply(meleeFistBasisQL).normalize();
        tmpOffset.copy(binding.offset).applyQuaternion(tmpDeltaQ);
        binding.anchor.position.copy(tmpPos).add(tmpOffset);
        continue;
      }

      if (binding.mode === 'bone_delta') {
        computeBoneDeltaRootQuat(binding.bone, tmpDeltaQ);
        binding.anchor.quaternion.copy(tmpDeltaQ);
        tmpOffset.copy(binding.offset).applyQuaternion(tmpDeltaQ);
        binding.anchor.position.copy(tmpPos).add(tmpOffset);
      } else if (binding.mode === 'shoulder_damped') {
        computeBoneDeltaRootQuat(binding.bone, tmpDeltaQ);
        if (binding.parentRefBone) {
          computeBoneDeltaRootQuat(binding.parentRefBone, tmpRefQ);
          // Follow upper chest 100%, damp arm-swing relative to chest so pauldrons never flip sideways
          tmpRelQ.copy(tmpRefQ).invert().multiply(tmpDeltaQ).normalize();
          const w = binding.dampWeight ?? 0.44;
          tmpRelQ.slerp(_identityQ, 1 - w);
          tmpDeltaQ.copy(tmpRefQ).multiply(tmpRelQ).normalize();
        }
        binding.anchor.quaternion.copy(tmpDeltaQ);
        tmpOffset.copy(binding.offset).applyQuaternion(tmpDeltaQ);
        binding.anchor.position.copy(tmpPos).add(tmpOffset);
      } else if (binding.mode === 'segment_down') {
        binding.anchor.position.copy(tmpPos).add(binding.offset);
        if (binding.alignTargetBone) {
          binding.alignTargetBone.getWorldPosition(tmpTarget);
          root.worldToLocal(tmpTarget);
          // -Y points from bone -> targetBone, so +Y points from targetBone -> bone
          tmpUp.subVectors(tmpPos, tmpTarget);
          if (tmpUp.lengthSq() > 1e-6) {
            tmpUp.normalize();
            tmpFwd.copy(_axisZ).applyQuaternion(tmpHipsDeltaQ);
            if (binding.forwardHintBone) {
              binding.forwardHintBone.getWorldPosition(tmpToe);
              root.worldToLocal(tmpToe);
              tmpToe.sub(tmpTarget);
              tmpToe.y *= 0.35;
              if (tmpToe.lengthSq() > 1e-5) {
                tmpToe.normalize();
                tmpFwd.lerp(tmpToe, 0.65).normalize();
              }
            }
            tmpX.crossVectors(tmpUp, tmpFwd);
            if (tmpX.lengthSq() < 1e-5) {
              tmpX.crossVectors(tmpUp, _axisX);
            }
            tmpX.normalize();
            tmpZ.crossVectors(tmpX, tmpUp).normalize();
            tmpBasis.makeBasis(tmpX, tmpUp, tmpZ);
            binding.anchor.quaternion.setFromRotationMatrix(tmpBasis);
          }
        }
      } else if (binding.mode === 'segment_up') {
        binding.anchor.position.copy(tmpPos).add(binding.offset);
        if (binding.alignTargetBone) {
          binding.alignTargetBone.getWorldPosition(tmpTarget);
          root.worldToLocal(tmpTarget);
          // +Y points from hand -> foreArm
          tmpUp.subVectors(tmpTarget, tmpPos);
          if (tmpUp.lengthSq() > 1e-6) {
            tmpUp.normalize();
            computeBoneDeltaRootQuat(binding.bone, tmpDeltaQ);
            tmpFwd.copy(_axisZ).applyQuaternion(tmpDeltaQ);
            tmpX.crossVectors(tmpUp, tmpFwd);
            if (tmpX.lengthSq() < 1e-5) {
              const fallbackRef = Math.abs(tmpUp.z) > 0.94 ? _axisX : _axisZ;
              tmpX.crossVectors(tmpUp, fallbackRef);
            }
            tmpX.normalize();
            tmpZ.crossVectors(tmpX, tmpUp).normalize();
            tmpBasis.makeBasis(tmpX, tmpUp, tmpZ);
            binding.anchor.quaternion.setFromRotationMatrix(tmpBasis);
          }
        }
      } else if (binding.mode === 'foot_grounded') {
        const bindY = binding.bindAnkleY ?? bodyProfile.ankleHeight;
        // Soft floor clamp so grounded boot soles never sink below Y = 0
        binding.anchor.position.set(tmpPos.x, Math.max(bindY, tmpPos.y), tmpPos.z);

        // True 1:1 full-3D bone_delta tracking from mBones.footL/R:
        // Gently level 35% toward yaw-only horizontal when planted on the floor,
        // and transition smoothly to 100% exact 3D bone rotation as soon as the foot lifts!
        computeBoneDeltaRootQuat(binding.bone, tmpDeltaQ);
        if (tmpPos.y < bindY + 0.04 * s) {
          tmpFwd.copy(_axisZ).applyQuaternion(tmpDeltaQ);
          tmpFwd.y = 0;
          if (tmpFwd.lengthSq() > 1e-5) {
            const yaw = Math.atan2(tmpFwd.x, tmpFwd.z);
            tmpYawQ.setFromAxisAngle(_axisY, yaw);
            const liftT = THREE.MathUtils.smoothstep(tmpPos.y, bindY + 0.025 * s, bindY + 0.04 * s);
            const levelWeight = 0.35 * (1 - liftT);
            if (levelWeight > 1e-4) {
              tmpDeltaQ.slerp(tmpYawQ, levelWeight).normalize();
            }
          }
        }
        binding.anchor.quaternion.copy(tmpDeltaQ);
      }
    }
  };

  // Precomputed anatomical height landmarks for per-bone body-part masking
  const maskNeckY = pNeck ? pNeck.y : h * 0.83;
  const maskFootLY = pFootL ? pFootL.y : bodyProfile.ankleHeight;
  const maskFootRY = pFootR ? pFootR.y : bodyProfile.ankleHeight;
  const maskLegLY = pLegL ? pLegL.y : h * 0.29;
  const maskLegRY = pLegR ? pLegR.y : h * 0.29;
  const maskUpLegLY = pUpLegL ? pUpLegL.y : h * 0.52;
  const maskUpLegRY = pUpLegR ? pUpLegR.y : h * 0.52;

  const applyBodyGearMask = (gear: GearSlots | undefined, hSpec?: ReturnType<typeof resolveAssetHumanoitSpec>) => {
    if (isHeadOnly || skinnedMaskEntries.length === 0) return;

    const hActive = Boolean(hSpec?.enabled);
    const hasHumanoitFullLegs = Boolean(hActive && hSpec?.garment.bottom === 'tailored_trousers');

    const isGearUnarmored =
      !gear ||
      (gear.head === 'none' &&
        gear.shoulders === 'none' &&
        gear.torso === 'none' &&
        gear.back === 'none' &&
        !gear.cape &&
        gear.gloves === 'none' &&
        gear.belt === 'none' &&
        gear.footwear === 'barefoot' &&
        gear.mainHand === 'none' &&
        gear.offHand === 'none' &&
        gear.legs === 'trousers');

    const maskFoot = Boolean(gear && gear.footwear !== 'barefoot');
    const maskTorso = Boolean(gear && gear.torso !== 'none');
    const maskForearms = Boolean(gear && gear.gloves !== 'none');
    const maskHands = Boolean(
      gear &&
        (gear.gloves === 'steel_gauntlets' ||
          gear.gloves === 'leather_gloves' ||
          gear.gloves === 'cyber_gloves')
    );
    const maskLegs = Boolean(
      hasHumanoitFullLegs ||
        (gear &&
          !isGearUnarmored &&
          (gear.legs === 'plate_greaves' ||
            gear.legs === 'leather_leggings' ||
            gear.legs === 'cargo_pants' ||
            gear.legs === 'trousers'))
    );
    const maskHead = Boolean(gear && gear.head === 'helm');

    const anyMask = maskFoot || maskTorso || maskForearms || maskHands || maskLegs || maskHead;
    if (!anyMask) {
      for (const entry of skinnedMaskEntries) {
        if (entry.isMasked) {
          entry.mesh.geometry.setIndex(new THREE.BufferAttribute(entry.origIndices, 1));
          entry.isMasked = false;
        }
      }
      return;
    }

    const maskHipsY = pHips ? pHips.y : h * 0.53;
    const torsoMinY = maskHipsY + 0.045 * s;
    const torsoMaxY = maskNeckY - 0.045 * s;
    const headMinY = maskNeckY + 0.04 * s;
    const shinLMinY = maskFootLY + 0.04 * s;
    const shinLMaxY = maskLegLY - 0.04 * s;
    const shinRMinY = maskFootRY + 0.04 * s;
    const shinRMaxY = maskLegRY - 0.04 * s;
    const thighLMinY = maskLegLY + 0.04 * s;
    const thighLMaxY = maskUpLegLY - 0.06 * s;
    const thighRMinY = maskLegRY + 0.04 * s;
    const thighRMaxY = maskUpLegRY - 0.06 * s;

    for (const entry of skinnedMaskEntries) {
      const orig = entry.origIndices;
      const triCount = entry.triBoneNames.length;
      const out = entry.isUint32 ? new Uint32Array(orig.length) : new Uint16Array(orig.length);
      let outLen = 0;

      for (let t = 0; t < triCount; t++) {
        const bName = entry.triBoneNames[t];
        const cy = entry.triCentroidY[t];
        const faT = entry.triForearmT[t];
        let hide = false;

        if (maskFoot && /foot|toe/i.test(bName)) {
          hide = true;
        } else if (maskHands && /hand|thumb|index|middle|ring|pinky/i.test(bName)) {
          hide = true;
        } else if (maskForearms && faT >= -0.22 && faT <= 0.84) {
          hide = true;
        } else if (maskTorso && /spine$|spine1$|spine2$|chest/i.test(bName) && cy >= torsoMinY && cy <= torsoMaxY) {
          hide = true;
        } else if (maskHead && /head$|headtop/i.test(bName) && cy >= headMinY) {
          hide = true;
        } else if (maskLegs) {
          if (/leftleg$|calf_l|left.?shin/i.test(bName) && cy >= shinLMinY && cy <= shinLMaxY) {
            hide = true;
          } else if (/rightleg$|calf_r|right.?shin/i.test(bName) && cy >= shinRMinY && cy <= shinRMaxY) {
            hide = true;
          } else if (/leftupleg$|thigh_l|left.?thigh/i.test(bName) && cy >= thighLMinY && cy <= thighLMaxY) {
            hide = true;
          } else if (/rightupleg$|thigh_r|right.?thigh/i.test(bName) && cy >= thighRMinY && cy <= thighRMaxY) {
            hide = true;
          }
        }

        if (!hide) {
          const base = t * 3;
          out[outLen++] = orig[base];
          out[outLen++] = orig[base + 1];
          out[outLen++] = orig[base + 2];
        }
      }

      const trimmed = out.slice(0, outLen);
      entry.mesh.geometry.setIndex(new THREE.BufferAttribute(trimmed, 1));
      entry.isMasked = outLen < orig.length;
    }
  };

  let mountedGearGroups: THREE.Group[] = [];
  let mountedHumanoitGroups: THREE.Group[] = [];
  const rebuildGear = (currentSpec: AssetSpec) => {
    currentMainHand = currentSpec.gear?.mainHand ?? 'none';
    currentOffHand = currentSpec.gear?.offHand ?? 'none';
    currentGloves = currentSpec.gear?.gloves ?? 'none';
    currentHandPoseL = currentSpec.handPoseLeft ?? 'relaxed';
    currentHandPoseR = currentSpec.handPoseRight ?? 'relaxed';
    for (const grp of mountedGearGroups) {
      grp.parent?.remove(grp);
    }
    mountedGearGroups = [];
    for (const grp of mountedHumanoitGroups) {
      grp.parent?.remove(grp);
    }
    mountedHumanoitGroups = [];

    const hSpec = resolveAssetHumanoitSpec(currentSpec);
    const ageFactor = hSpec.enabled ? THREE.MathUtils.clamp((hSpec.ageYears - 28) / 57, -0.25, 1.0) : 0;
    const effectiveSculpt = hSpec.enabled
      ? {
          noseLength: THREE.MathUtils.clamp(hSpec.faceSculpt.noseLength + ageFactor * 0.16, -1, 1),
          noseBridge: THREE.MathUtils.clamp(hSpec.faceSculpt.noseBridge + ageFactor * 0.12, -1, 1),
          jawWidth: THREE.MathUtils.clamp(hSpec.faceSculpt.jawWidth + ageFactor * 0.14, -1, 1),
          chinLength: THREE.MathUtils.clamp(hSpec.faceSculpt.chinLength + ageFactor * 0.1, -1, 1),
          cheekbones: THREE.MathUtils.clamp(hSpec.faceSculpt.cheekbones - ageFactor * 0.18, -1, 1),
          browRidge: THREE.MathUtils.clamp(hSpec.faceSculpt.browRidge + ageFactor * 0.22, -1, 1),
          lipFullness: THREE.MathUtils.clamp(hSpec.faceSculpt.lipFullness - ageFactor * 0.2, -1, 1)
        }
      : {
          noseLength: 0,
          noseBridge: 0,
          jawWidth: 0,
          chinLength: 0,
          cheekbones: 0,
          browRidge: 0,
          lipFullness: 0
        };
    if (morphMeshes.length > 0) {
      applyHumanoitFaceSculpt(morphMeshes, effectiveSculpt);
    }

    if (hSpec.enabled && hSpec.showLandmarks && facialMetrics) {
      const markers = buildHumanoitLandmarkMarkers(facialMetrics);
      root.add(markers);
      mountedHumanoitGroups.push(markers);
    }

    if (isHeadOnly) {
      if (hSpec.enabled && hSpec.hair.style !== 'none') {
        const hairGrp = buildHumanoitHairGroom(hSpec.hair, currentSpec.style, {
          headRadius: 0.115,
          crownOffsetY: 1.08
        });
        root.add(hairGrp);
        mountedHumanoitGroups.push(hairGrp);
      }
      return;
    }

    applyBodyGearMask(currentSpec.gear, hSpec);
    const built = attachFullGearLoadout(anchors, currentSpec.gear, currentSpec.style, s, true);
    mountedGearGroups = built.groups;

    if (hSpec.enabled) {
      if (hSpec.hair.style !== 'none' && currentSpec.gear?.head !== 'helm') {
        const hairGrp = buildHumanoitHairGroom(hSpec.hair, currentSpec.style, {
          headRadius: bodyProfile.headRadius,
          crownOffsetY: bodyProfile.headHeight * 0.52
        });
        (anchors.head ?? root).add(hairGrp);
        mountedHumanoitGroups.push(hairGrp);
      }
      const garments = attachHumanoitGarments(
        anchors,
        hSpec.garment,
        currentSpec.style,
        currentSpec.measurements,
        true
      );
      mountedHumanoitGroups.push(...garments);
    }

    syncAnchorsToBones();
  };
  rebuildGear(spec);

  let exprHeadPitch = 0;
  let exprHeadRoll = 0;
  let lastGazeYaw = 0;
  let lastGazePitch = 0;
  const _gazeLocalTarget = new THREE.Vector3();

  const applyFacialHeadAndNeckAttitude = () => {
    const headName = mBones.head?.name;
    const neckName = mBones.neck?.name;
    const headOverridden = Boolean(headName && manualBoneOverrides[headName]);
    const neckOverridden = Boolean(neckName && manualBoneOverrides[neckName]);

    const totalYaw = lastGazeYaw;
    const totalPitch = lastGazePitch + exprHeadPitch;
    const totalRoll = exprHeadRoll;

    if (mBones.neck && !neckOverridden) {
      mBones.neck.quaternion.copy(preFaceNeckQ);
      if (Math.abs(totalYaw) > 1e-4) rotateBoneCharAxis(mBones.neck, root, _axisY, totalYaw * 0.34);
      if (Math.abs(totalPitch) > 1e-4) rotateBoneCharAxis(mBones.neck, root, _axisX, totalPitch * 0.32);
      if (Math.abs(totalRoll) > 1e-4) rotateBoneCharAxis(mBones.neck, root, _axisZ, totalRoll * 0.3);
    }
    if (mBones.head && !headOverridden) {
      mBones.head.quaternion.copy(preFaceHeadQ);
      if (Math.abs(totalYaw) > 1e-4) rotateBoneCharAxis(mBones.head, root, _axisY, totalYaw * 0.66);
      if (Math.abs(totalPitch) > 1e-4) rotateBoneCharAxis(mBones.head, root, _axisX, totalPitch * 0.68);
      if (Math.abs(totalRoll) > 1e-4) rotateBoneCharAxis(mBones.head, root, _axisZ, totalRoll * 0.7);
    }
    if (mBones.neck || mBones.head) {
      root.updateMatrixWorld(true);
    }
  };

  const setMorphWeights = (weights: Record<string, number>) => {
    for (const mesh of morphMeshes) {
      const dict = mesh.morphTargetDictionary;
      const infl = mesh.morphTargetInfluences;
      if (!dict || !infl) continue;
      for (const [key, val] of Object.entries(weights)) {
        const idx = dict[key];
        if (idx !== undefined && idx < infl.length) {
          infl[idx] = val;
        }
      }
    }
  };

  const applyFacialExpression = (expression: string, blinkAmount: number, jawOpen: number) => {
    const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
    const weights: Record<string, number> = {
      // GNM v4 native morphs
      happy: 0,
      sad: 0,
      angry: 0,
      surprised: 0,
      // Synthesized anatomical morphs (Tripo3D & custom humanoids)
      eyeWide: 0,
      squint: 0,
      browUp: 0,
      browDown: 0,
      browSad: 0,
      smile: 0,
      frown: 0,
      smirk: 0,
      sneer: 0,
      mouthPucker: 0,
      // Shared morphs
      jawOpen: clamp01(jawOpen),
      blink: clamp01(blinkAmount)
    };

    exprHeadPitch = 0;
    exprHeadRoll = 0;

    switch (expression) {
      case 'happy':
        weights.happy = 0.95;
        weights.smile = 1.0;
        weights.browUp = 0.35;
        weights.squint = 0.25;
        weights.jawOpen = Math.max(weights.jawOpen, 0.22);
        exprHeadPitch = -0.04;
        exprHeadRoll = 0.04;
        break;
      case 'sad':
        weights.sad = 0.95;
        weights.browSad = 1.0;
        weights.frown = 1.0;
        weights.blink = Math.max(weights.blink, 0.28);
        exprHeadPitch = 0.14;
        exprHeadRoll = -0.06;
        break;
      case 'angry':
        weights.angry = 0.95;
        weights.browDown = 1.0;
        weights.squint = 0.72;
        weights.frown = 0.58;
        weights.sneer = 0.25;
        weights.jawOpen = Math.max(weights.jawOpen, 0.2);
        exprHeadPitch = 0.1;
        break;
      case 'afraid':
      case 'scared':
        weights.surprised = 0.78;
        weights.sad = 0.45;
        weights.browSad = 0.85;
        weights.browUp = 0.55;
        weights.eyeWide = 1.0;
        weights.frown = 0.42;
        weights.jawOpen = Math.max(weights.jawOpen, 0.62);
        exprHeadPitch = -0.08;
        exprHeadRoll = 0.05;
        break;
      case 'surprised':
        weights.surprised = 1.0;
        weights.browUp = 1.0;
        weights.eyeWide = 1.0;
        weights.mouthPucker = 0.75;
        weights.jawOpen = Math.max(weights.jawOpen, 0.78);
        exprHeadPitch = -0.1;
        break;
      case 'disgusted':
        weights.angry = 0.62;
        weights.sad = 0.35;
        weights.sneer = 0.85;
        weights.squint = 0.78;
        weights.browDown = 0.7;
        weights.frown = 0.45;
        exprHeadPitch = -0.05;
        exprHeadRoll = -0.09;
        break;
      case 'pain':
        weights.angry = 0.68;
        weights.sad = 0.58;
        weights.browSad = 0.95;
        weights.squint = 0.92;
        weights.blink = Math.max(weights.blink, 0.7);
        weights.frown = 0.52;
        weights.sneer = 0.14;
        weights.jawOpen = Math.max(weights.jawOpen, 0.48);
        exprHeadPitch = 0.09;
        exprHeadRoll = 0.1;
        break;
      case 'effort':
        weights.angry = 0.75;
        weights.browDown = 0.95;
        weights.squint = 0.88;
        weights.sneer = 0.28;
        weights.frown = 0.42;
        weights.jawOpen = Math.max(weights.jawOpen, 0.42);
        exprHeadPitch = 0.08;
        break;
      case 'smirk':
        weights.happy = 0.52;
        weights.smirk = 1.0;
        weights.squint = 0.18;
        exprHeadPitch = -0.04;
        exprHeadRoll = -0.08;
        break;
      case 'focused':
        weights.angry = 0.45;
        weights.browDown = 0.82;
        weights.squint = 0.58;
        exprHeadPitch = 0.07;
        break;
      case 'tired':
        weights.blink = Math.max(weights.blink, 0.64);
        weights.sad = 0.38;
        weights.browSad = 0.42;
        weights.frown = 0.35;
        weights.jawOpen = Math.max(weights.jawOpen, 0.12);
        exprHeadPitch = 0.15;
        exprHeadRoll = 0.05;
        break;
      case 'dead':
      case 'asleep':
        weights.blink = 1.0;
        weights.sad = 0.25;
        weights.jawOpen = Math.max(weights.jawOpen, expression === 'dead' ? 0.42 : 0.06);
        exprHeadPitch = expression === 'dead' ? 0.24 : 0.18;
        exprHeadRoll = expression === 'dead' ? 0.16 : 0.08;
        break;
      case 'confused':
        weights.surprised = 0.42;
        weights.angry = 0.34;
        weights.browSad = 0.6;
        weights.smirk = 0.35;
        exprHeadRoll = 0.12;
        break;
      case 'talking':
        weights.happy = 0.18;
        weights.smile = 0.22;
        weights.jawOpen = Math.max(weights.jawOpen, 0.32);
        break;
      default:
        break;
    }

    if (morphMeshes.length > 0) {
      setMorphWeights(weights);
    }
    applyFacialHeadAndNeckAttitude();
  };

  const applyEyeLookAt = (worldTarget: THREE.Vector3) => {
    _gazeLocalTarget.copy(worldTarget);
    root.worldToLocal(_gazeLocalTarget);
    const eyeY = facialMetrics ? facialMetrics.eyeY : (isHeadOnly ? 1.06 : targetH * 0.92);
    const dx = _gazeLocalTarget.x;
    const dy = _gazeLocalTarget.y - eyeY;
    const dz = Math.max(0.45, _gazeLocalTarget.z);

    // Compute natural gaze angles (+X is character's left -> positive yaw turns head/eyes left)
    const rawYaw = Math.atan2(dx, dz);
    const rawPitch = -Math.atan2(dy, dz);
    const eyeYawNorm = THREE.MathUtils.clamp(rawYaw / 0.55, -1, 1);
    const eyePitchNorm = THREE.MathUtils.clamp(-rawPitch / 0.42, -1, 1);

    if (morphMeshes.length > 0) {
      setMorphWeights({
        eyeLookLeft: eyeYawNorm > 0 ? eyeYawNorm : 0,
        eyeLookRight: eyeYawNorm < 0 ? -eyeYawNorm : 0,
        eyeLookUp: eyePitchNorm > 0 ? eyePitchNorm : 0,
        eyeLookDown: eyePitchNorm < 0 ? -eyePitchNorm : 0
      });
    }

    // Subtle natural head & neck follow so Eye Gaze X/Y is unmistakably alive at every camera distance
    lastGazeYaw = THREE.MathUtils.clamp(rawYaw * 0.58, -0.44, 0.44);
    lastGazePitch = THREE.MathUtils.clamp(rawPitch * 0.45, -0.24, 0.24);
    applyFacialHeadAndNeckAttitude();
  };

  return {
    url,
    root,
    modelRoot,
    mixer,
    clips: retargetedClips,
    bones,
    morphTargetNames: Array.from(morphNameSet),
    isHeadOnly,
    rigSource,
    diagnostics,
    anchors,
    rigSnapshot,
    syncAnchorsToBones,
    setActiveClip,
    registerCustomClip,
    bakePackClips,
    updateAnimation,
    sampleClipAtTime,
    applyProceduralMixamoPose,
    applyFacialExpression,
    applyEyeLookAt,
    rebuildGear,
    setBonePoseOverrides,
    setWireframe(enabled: boolean) {
      root.traverse((node) => {
        if (node instanceof THREE.Mesh && node.material && 'wireframe' in node.material) {
          (node.material as THREE.MeshStandardMaterial).wireframe = enabled;
        }
      });
    }
  };
}
