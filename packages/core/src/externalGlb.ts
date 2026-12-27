import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { AssetSpec } from '@modelscaper/schema';
import { attachFullGearLoadout, type GearAnchorSet } from './gear';

export interface ExternalGlbCharacterHandle {
  url: string;
  root: THREE.Group;
  modelRoot: THREE.Object3D;
  mixer: THREE.AnimationMixer | null;
  clips: THREE.AnimationClip[];
  bones: Record<string, THREE.Object3D>;
  morphTargetNames: string[];
  isHeadOnly: boolean;
  anchors: GearAnchorSet;
  syncAnchorsToBones: () => void;
  applyProceduralMixamoPose: (clipId: string, timeSec: number) => void;
  applyFacialExpression: (expression: string, blinkAmount: number, jawOpen: number) => void;
  rebuildGear: (spec: AssetSpec) => void;
  setWireframe: (enabled: boolean) => void;
}

const BONE_PATTERNS: Record<keyof GearAnchorSet, RegExp[]> = {
  head: [/mixamorig:?head$/i, /^head$/i],
  chest: [/mixamorig:?spine2$/i, /upper.?chest/i, /chest/i, /spine1/i],
  back: [/mixamorig:?spine2$/i, /upper.?chest/i, /chest/i],
  hips: [/mixamorig:?hips$/i, /^hips$/i, /pelvis/i],
  shoulderL: [/mixamorig:?leftarm$/i, /upperarm.?l/i, /left.?arm/i],
  shoulderR: [/mixamorig:?rightarm$/i, /upperarm.?r/i, /right.?arm/i],
  wristL: [/mixamorig:?lefthand$/i, /hand.?l$/i],
  wristR: [/mixamorig:?righthand$/i, /hand.?r$/i],
  handL: [/mixamorig:?lefthand$/i, /hand.?l$/i],
  handR: [/mixamorig:?righthand$/i, /hand.?r$/i],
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
 * discovers Mixamo/Tripo/Unity/UE skeleton bones, auto-aligns facing to +Z forward, relaxes T/A-pose
 * using character-space quaternion deltas, and syncs clean 1.0-metre-space gear sockets on every frame.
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

  const copyBuf = arrayBuffer.slice(0);
  const loader = new GLTFLoader();
  const gltf = await new Promise<{ scene: THREE.Group; animations: THREE.AnimationClip[] }>((resolve, reject) => {
    loader.parse(copyBuf, '', resolve, reject);
  });

  const root = new THREE.Group();
  root.name = `external_glb_${spec.id}`;

  const modelRoot = gltf.scene;
  const morphMeshes: THREE.Mesh[] = [];
  const morphNameSet = new Set<string>();
  const bones: Record<string, THREE.Object3D> = {};
  const restQuats = new Map<THREE.Object3D, THREE.Quaternion>();
  const foundBones: THREE.Object3D[] = [];

  modelRoot.traverse((node) => {
    if (node instanceof THREE.Mesh) {
      node.castShadow = true;
      node.receiveShadow = true;
      if (node.morphTargetDictionary && node.morphTargetInfluences) {
        morphMeshes.push(node);
        for (const name of Object.keys(node.morphTargetDictionary)) {
          morphNameSet.add(name);
        }
      }
    }
    if (node instanceof THREE.Bone || /mixamorig|bone|spine|head|hand|foot|arm|leg/i.test(node.name)) {
      bones[node.name] = node;
      restQuats.set(node, node.quaternion.clone());
      foundBones.push(node);
    }
  });

  const findBone = (pat: RegExp) => foundBones.find((b) => pat.test(b.name));
  const mBones = {
    hips: findBone(/mixamorig:?hips$/i),
    spine: findBone(/mixamorig:?spine$/i),
    spine2: findBone(/mixamorig:?spine2$/i),
    head: findBone(/mixamorig:?head$/i),
    armL: findBone(/mixamorig:?leftarm$/i),
    armR: findBone(/mixamorig:?rightarm$/i),
    foreArmL: findBone(/mixamorig:?leftforearm$/i),
    foreArmR: findBone(/mixamorig:?rightforearm$/i),
    upLegL: findBone(/mixamorig:?leftupleg$/i),
    upLegR: findBone(/mixamorig:?rightupleg$/i),
    legL: findBone(/mixamorig:?leftleg$/i),
    legR: findBone(/mixamorig:?rightleg$/i)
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

  // Measure each GLB's actual bind-pose arm angle from straight down (-Y) so T-pose & A-pose
  // models both relax smoothly to a natural ~16 deg resting angle without ever clipping into hips!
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

  const applyProceduralMixamoPose = (clipId: string, timeSec: number) => {
    if (!mBones.armL && !mBones.armR) return;
    // Restore exact bind quaternions first
    for (const b of Object.values(mBones)) {
      if (!b) continue;
      const q = restQuats.get(b);
      if (q) b.quaternion.copy(q);
    }
    root.updateMatrixWorld(true);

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

    if (clipId === 'walk' || clipId === 'jog' || clipId === 'run' || clipId === 'sprint') {
      const freq = clipId === 'sprint' ? 10.5 : clipId === 'run' ? 8.2 : 5.4;
      const amp = clipId === 'sprint' ? 0.68 : clipId === 'run' ? 0.52 : 0.34;
      const s = Math.sin(timeSec * freq);
      const c = Math.cos(timeSec * freq);
      if (mBones.spine) rotateBoneCharAxis(mBones.spine, root, _axisX, clipId === 'sprint' ? 0.25 : 0.12);
      if (mBones.upLegL) rotateBoneCharAxis(mBones.upLegL, root, _axisX, -s * amp);
      if (mBones.upLegR) rotateBoneCharAxis(mBones.upLegR, root, _axisX, s * amp);
      root.updateMatrixWorld(true);
      if (mBones.legL) rotateBoneCharAxis(mBones.legL, root, _axisX, Math.max(0.05, c) * amp * 1.15);
      if (mBones.legR) rotateBoneCharAxis(mBones.legR, root, _axisX, Math.max(0.05, -c) * amp * 1.15);
      if (mBones.armL) rotateBoneCharAxis(mBones.armL, root, _axisX, s * amp * 0.9);
      if (mBones.armR) rotateBoneCharAxis(mBones.armR, root, _axisX, -s * amp * 0.9);
    } else if (clipId === 'slide') {
      if (mBones.hips) rotateBoneCharAxis(mBones.hips, root, _axisX, -0.62);
      if (mBones.upLegL) rotateBoneCharAxis(mBones.upLegL, root, _axisX, -0.5);
      if (mBones.upLegR) rotateBoneCharAxis(mBones.upLegR, root, _axisX, -0.95);
      root.updateMatrixWorld(true);
      if (mBones.legR) rotateBoneCharAxis(mBones.legR, root, _axisX, 1.4);
    } else if (clipId === 'jump_running' || clipId === 'jump_standing' || clipId === 'long_fall') {
      if (mBones.upLegL) rotateBoneCharAxis(mBones.upLegL, root, _axisX, -0.65);
      if (mBones.upLegR) rotateBoneCharAxis(mBones.upLegR, root, _axisX, -0.3);
      root.updateMatrixWorld(true);
      if (mBones.legL) rotateBoneCharAxis(mBones.legL, root, _axisX, 1.15);
      if (mBones.legR) rotateBoneCharAxis(mBones.legR, root, _axisX, 0.85);
      if (mBones.armL) rotateBoneCharAxis(mBones.armL, root, _axisZ, 0.65);
      if (mBones.armR) rotateBoneCharAxis(mBones.armR, root, _axisZ, -0.65);
    } else if (clipId.includes('sword') || clipId.includes('two_hand')) {
      const sw = Math.sin(timeSec * 5.2);
      if (mBones.armR) {
        rotateBoneCharAxis(mBones.armR, root, _axisX, -1.1 - sw * 0.7);
        rotateBoneCharAxis(mBones.armR, root, _axisY, sw * 0.55);
      }
      if (mBones.spine2) rotateBoneCharAxis(mBones.spine2, root, _axisY, -sw * 0.35);
    } else if (clipId === 'roll') {
      if (mBones.hips) rotateBoneCharAxis(mBones.hips, root, _axisX, (timeSec * 5) % (Math.PI * 2));
    }
    root.updateMatrixWorld(true);
  };

  applyProceduralMixamoPose(spec.activeClipId || 'idle', 0);

  const h = targetH;
  const s = h / 1.75;
  const boneBindings: { anchor: THREE.Group; bone: THREE.Object3D; offset: THREE.Vector3 }[] = [];

  const makeSlotAnchor = (
    slot: keyof GearAnchorSet,
    fallbackPos: [number, number, number],
    worldOffset: [number, number, number] = [0, 0, 0]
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
        localInRoot.y + worldOffset[1],
        localInRoot.z + worldOffset[2]
      );
      boneBindings.push({ anchor, bone: matchedBone, offset: new THREE.Vector3(...worldOffset) });
    } else {
      anchor.position.set(...fallbackPos);
    }
    return anchor;
  };

  const anchors: GearAnchorSet = {
    head: makeSlotAnchor('head', [0, h * 0.9, 0], [0, 0.05 * s, 0]),
    chest: makeSlotAnchor('chest', [0, h * 0.72, 0], [0, 0.01 * s, 0]),
    back: makeSlotAnchor('back', [0, h * 0.72, -0.09 * s], [0, 0.02 * s, -0.09 * s]),
    hips: makeSlotAnchor('hips', [0, h * 0.52, 0], [0, 0.01 * s, 0]),
    shoulderL: makeSlotAnchor('shoulderL', [0.2 * s, h * 0.81, 0], [0.02 * s, 0.03 * s, 0]),
    shoulderR: makeSlotAnchor('shoulderR', [-0.2 * s, h * 0.81, 0], [-0.02 * s, 0.03 * s, 0]),
    wristL: makeSlotAnchor('wristL', [0.24 * s, h * 0.52, 0.04 * s], [0, 0.01 * s, 0]),
    wristR: makeSlotAnchor('wristR', [-0.24 * s, h * 0.52, 0.04 * s], [0, 0.01 * s, 0]),
    handL: makeSlotAnchor('handL', [0.25 * s, h * 0.49, 0.06 * s], [0.01 * s, -0.02 * s, 0.04 * s]),
    handR: makeSlotAnchor('handR', [-0.25 * s, h * 0.49, 0.06 * s], [-0.01 * s, -0.02 * s, 0.04 * s]),
    kneeL: makeSlotAnchor('kneeL', [0.1 * s, h * 0.28, 0], [0, 0, 0]),
    kneeR: makeSlotAnchor('kneeR', [-0.1 * s, h * 0.28, 0], [0, 0, 0]),
    ankleL: makeSlotAnchor('ankleL', [0.1 * s, 0.06 * s, 0.05 * s], [0, -0.01 * s, 0.035 * s]),
    ankleR: makeSlotAnchor('ankleR', [-0.1 * s, 0.06 * s, 0.05 * s], [0, -0.01 * s, 0.035 * s])
  };

  const tmpVec = new THREE.Vector3();
  const syncAnchorsToBones = () => {
    root.updateMatrixWorld(true);
    for (const binding of boneBindings) {
      binding.bone.getWorldPosition(tmpVec);
      root.worldToLocal(tmpVec);
      binding.anchor.position.copy(tmpVec).add(binding.offset);
    }
  };

  let mountedGearGroups: THREE.Group[] = [];
  const rebuildGear = (currentSpec: AssetSpec) => {
    for (const grp of mountedGearGroups) {
      grp.parent?.remove(grp);
    }
    mountedGearGroups = [];
    if (isHeadOnly) return;
    const built = attachFullGearLoadout(anchors, currentSpec.gear, currentSpec.style, s, true);
    mountedGearGroups = built.groups;
    syncAnchorsToBones();
  };
  rebuildGear(spec);

  const applyFacialExpression = (expression: string, blinkAmount: number, jawOpen: number) => {
    if (morphMeshes.length === 0) return;
    const weights: Record<string, number> = {
      happy: 0,
      sad: 0,
      angry: 0,
      surprised: 0,
      jawOpen: Math.max(0, Math.min(1, jawOpen)),
      blink: Math.max(0, Math.min(1, blinkAmount))
    };

    switch (expression) {
      case 'happy':
        weights.happy = 0.92;
        break;
      case 'sad':
        weights.sad = 0.9;
        break;
      case 'angry':
        weights.angry = 0.92;
        break;
      case 'surprised':
        weights.surprised = 0.95;
        weights.jawOpen = Math.max(weights.jawOpen, 0.45);
        break;
      case 'scared':
        weights.surprised = 0.72;
        weights.sad = 0.42;
        weights.jawOpen = Math.max(weights.jawOpen, 0.35);
        break;
      case 'disgusted':
        weights.angry = 0.58;
        weights.sad = 0.35;
        break;
      case 'confused':
        weights.surprised = 0.35;
        weights.angry = 0.3;
        break;
      case 'smirk':
        weights.happy = 0.48;
        break;
      case 'pain':
        weights.angry = 0.65;
        weights.sad = 0.5;
        weights.blink = Math.max(weights.blink, 0.65);
        weights.jawOpen = Math.max(weights.jawOpen, 0.32);
        break;
      case 'asleep':
        weights.blink = 1.0;
        break;
      case 'tired':
        weights.blink = Math.max(weights.blink, 0.52);
        weights.sad = 0.35;
        break;
      case 'talking':
        weights.happy = 0.15;
        weights.jawOpen = Math.max(weights.jawOpen, 0.25);
        break;
      default:
        break;
    }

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

  let mixer: THREE.AnimationMixer | null = null;
  if (gltf.animations && gltf.animations.length > 0) {
    mixer = new THREE.AnimationMixer(modelRoot);
    mixer.clipAction(gltf.animations[0]).play();
  }

  return {
    url,
    root,
    modelRoot,
    mixer,
    clips: gltf.animations ?? [],
    bones,
    morphTargetNames: Array.from(morphNameSet),
    isHeadOnly,
    anchors,
    syncAnchorsToBones,
    applyProceduralMixamoPose,
    applyFacialExpression,
    rebuildGear,
    setWireframe(enabled: boolean) {
      root.traverse((node) => {
        if (node instanceof THREE.Mesh && node.material && 'wireframe' in node.material) {
          (node.material as THREE.MeshStandardMaterial).wireframe = enabled;
        }
      });
    }
  };
}
