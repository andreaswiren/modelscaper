import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { AssetSpec } from '@modelscaper/schema';
import { attachFullGearLoadout, type GearAnchorSet } from './gear';

export interface ExternalGlbCharacterHandle {
  root: THREE.Group;
  modelRoot: THREE.Object3D;
  mixer: THREE.AnimationMixer | null;
  clips: THREE.AnimationClip[];
  bones: Record<string, THREE.Object3D>;
  anchors: GearAnchorSet;
  rebuildGear: (spec: AssetSpec) => void;
  setWireframe: (enabled: boolean) => void;
}

const BONE_PATTERNS: Record<keyof GearAnchorSet, RegExp[]> = {
  head: [/head/i],
  chest: [/spine.?2|chest|upper.?chest|torso/i],
  back: [/spine.?2|chest|upper.?chest/i],
  hips: [/hips|pelvis|root/i],
  shoulderL: [/left.?arm|upperarm.?l|left.?shoulder|l_upperarm/i],
  shoulderR: [/right.?arm|upperarm.?r|right.?shoulder|r_upperarm/i],
  wristL: [/left.?hand|hand.?l|l_hand|left.?forearm/i],
  wristR: [/right.?hand|hand.?r|r_hand|right.?forearm/i],
  handL: [/left.?hand|hand.?l|l_hand/i],
  handR: [/right.?hand|hand.?r|r_hand/i],
  kneeL: [/left.?leg|calf.?l|l_calf|left.?shin/i],
  kneeR: [/right.?leg|calf.?r|r_calf|right.?shin/i],
  ankleL: [/left.?foot|foot.?l|l_foot/i],
  ankleR: [/right.?foot|foot.?r|r_foot/i]
};

/**
 * Loads a Tripo3D or user-imported GLB model, normalizes it to Y-up / +Z forward / metre scale,
 * discovers skeleton bones or synthesizes anatomical socket anchors, and mounts ModelScaper gear
 * (armor, clothes, backpacks, gloves, belts, shoes, weapons) directly onto it.
 */
export async function loadAndFitExternalGlb(url: string, spec: AssetSpec): Promise<ExternalGlbCharacterHandle> {
  const loader = new GLTFLoader();
  const gltf = await loader.loadAsync(url);
  const root = new THREE.Group();
  root.name = `external_glb_${spec.id}`;

  const modelRoot = gltf.scene;
  modelRoot.traverse((node) => {
    if (node instanceof THREE.Mesh) {
      node.castShadow = true;
      node.receiveShadow = true;
    }
  });

  // Normalize bounding box to target height (metres), grounded at Y=0, centered on X/Z
  const box = new THREE.Box3().setFromObject(modelRoot);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  const targetH = spec.measurements.heightM || 1.75;
  const scaleFactor = size.y > 0.001 ? targetH / size.y : 1.0;
  modelRoot.scale.multiplyScalar(scaleFactor);
  modelRoot.position.set(-center.x * scaleFactor, -box.min.y * scaleFactor, -center.z * scaleFactor);
  root.add(modelRoot);

  // Discover existing skeleton bones (if Tripo3D auto-rigged or Mixamo/UE/Unity/Godot rigged)
  const bones: Record<string, THREE.Object3D> = {};
  const foundBones: THREE.Object3D[] = [];
  modelRoot.traverse((node) => {
    if (node instanceof THREE.Bone || /bone|mixamorig|biped|spine|head|hand|foot/i.test(node.name)) {
      bones[node.name] = node;
      foundBones.push(node);
    }
  });

  // Build normalized anatomical fallback anchors (or attach to discovered bones!)
  const h = targetH;
  const s = h / 1.75;
  const makeAnchor = (name: string, x: number, y: number, z: number): THREE.Group => {
    const a = new THREE.Group();
    a.name = `anchor_${name}`;
    a.position.set(x, y, z);
    root.add(a);
    return a;
  };

  const resolveAnchor = (slot: keyof GearAnchorSet, fallbackPos: [number, number, number]): THREE.Object3D => {
    const patterns = BONE_PATTERNS[slot];
    for (const pat of patterns) {
      const match = foundBones.find((b) => pat.test(b.name));
      if (match) {
        const socket = new THREE.Group();
        socket.name = `bone_socket_${slot}`;
        if (slot === 'back') socket.position.set(0, 0, -0.14 * s);
        match.add(socket);
        return socket;
      }
    }
    return makeAnchor(slot, ...fallbackPos);
  };

  const anchors: GearAnchorSet = {
    head: resolveAnchor('head', [0, h * 0.9, 0]),
    chest: resolveAnchor('chest', [0, h * 0.72, 0]),
    back: resolveAnchor('back', [0, h * 0.72, -0.16 * s]),
    hips: resolveAnchor('hips', [0, h * 0.52, 0]),
    shoulderL: resolveAnchor('shoulderL', [0.22 * s, h * 0.81, 0]),
    shoulderR: resolveAnchor('shoulderR', [-0.22 * s, h * 0.81, 0]),
    wristL: resolveAnchor('wristL', [0.34 * s, h * 0.52, 0.04 * s]),
    wristR: resolveAnchor('wristR', [-0.34 * s, h * 0.52, 0.04 * s]),
    handL: resolveAnchor('handL', [0.36 * s, h * 0.49, 0.07 * s]),
    handR: resolveAnchor('handR', [-0.36 * s, h * 0.49, 0.07 * s]),
    kneeL: resolveAnchor('kneeL', [0.11 * s, h * 0.28, 0]),
    kneeR: resolveAnchor('kneeR', [-0.11 * s, h * 0.28, 0]),
    ankleL: resolveAnchor('ankleL', [0.11 * s, 0.06 * s, 0.02 * s]),
    ankleR: resolveAnchor('ankleR', [-0.11 * s, 0.06 * s, 0.02 * s])
  };

  let mountedGearGroups: THREE.Group[] = [];
  const rebuildGear = (currentSpec: AssetSpec) => {
    for (const grp of mountedGearGroups) {
      grp.parent?.remove(grp);
    }
    mountedGearGroups = [];
    const built = attachFullGearLoadout(anchors, currentSpec.gear, currentSpec.style, s, true);
    mountedGearGroups = built.groups;
  };
  rebuildGear(spec);

  let mixer: THREE.AnimationMixer | null = null;
  if (gltf.animations && gltf.animations.length > 0) {
    mixer = new THREE.AnimationMixer(modelRoot);
    mixer.clipAction(gltf.animations[0]).play();
  }

  return {
    root,
    modelRoot,
    mixer,
    clips: gltf.animations ?? [],
    bones,
    anchors,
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
