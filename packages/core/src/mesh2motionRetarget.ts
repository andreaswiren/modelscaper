import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

export interface Mesh2MotionClipMeta {
  file: string;
  url: string;
  loop: boolean;
  speed: number;
  stripHorizontalRootMotion?: boolean;
}

export interface RetargetOptions {
  clipName?: string;
  stripHorizontalRootMotion?: boolean;
  /** Optional yaw alignment override (radians) if source and target face different directions */
  facingYawOffsetRad?: number;
  /** Whether to align A-pose target arms to Mesh2Motion T-pose rest directions (default true) */
  alignLimbRestPose?: boolean;
  /** Optional target hips rest local position map for exact scaled root translation */
  targetRestLocalPositions?: Map<THREE.Object3D, THREE.Vector3>;
  /** Optional target hips rest world position map */
  targetRestWorldPositions?: Map<THREE.Object3D, THREE.Vector3>;
  /** Optional inverse world matrix of target hips parent in targetRoot identity space */
  targetHipsParentWorldMatrixInv?: THREE.Matrix4;
  /** Optional target hips rest Y height in targetRoot space */
  targetHipsRestY?: number;
}

export interface TargetRigRestSnapshot {
  signature: string;
  targetRoot: THREE.Object3D;
  targetBones: THREE.Object3D[];
  targetRestWorldQuats: Map<THREE.Object3D, THREE.Quaternion>;
  targetRestLocalQuats: Map<THREE.Object3D, THREE.Quaternion>;
  targetRestParentWorldQuats: Map<THREE.Object3D, THREE.Quaternion>;
  targetRestLocalPositions: Map<THREE.Object3D, THREE.Vector3>;
  targetRestWorldPositions: Map<THREE.Object3D, THREE.Vector3>;
  targetHipsBone: THREE.Object3D | null;
  targetHipsParentWorldMatrixInv: THREE.Matrix4;
  targetHipsRestY: number;
}

export interface RetargetResult {
  clip: THREE.AnimationClip;
  mappedBoneCount: number;
  mappedPairs: Array<{ source: string; target: string }>;
  hipsHeightScale: number;
}

export const MESH2MOTION_BASE_URL = '/animations/mesh2motion';

export const MESH2MOTION_CORE_PRELOAD_CLIPS: readonly string[] = [
  'idle',
  'walk',
  'run',
  'sprint',
  'jump_running',
  'jump_standing',
  'long_fall',
  'slide',
  'roll',
  'crouch_idle',
  'ledge_climb_up',
  'sword_slash_r',
  'celebrate'
];

export const MESH2MOTION_CLIP_REGISTRY: Record<string, Mesh2MotionClipMeta> = {
  idle: { file: 'idle-subtle.glb', url: `${MESH2MOTION_BASE_URL}/idle-subtle.glb`, loop: true, speed: 1.0, stripHorizontalRootMotion: true },
  idle_look: { file: 'idle-subtle.glb', url: `${MESH2MOTION_BASE_URL}/idle-subtle.glb`, loop: true, speed: 1.0, stripHorizontalRootMotion: true },
  walk: { file: 'walk.glb', url: `${MESH2MOTION_BASE_URL}/walk.glb`, loop: true, speed: 1.15, stripHorizontalRootMotion: true },
  walk_female: { file: 'walk-female.glb', url: `${MESH2MOTION_BASE_URL}/walk-female.glb`, loop: true, speed: 1.1, stripHorizontalRootMotion: true },
  walk_stealth: { file: 'walk-stealth.glb', url: `${MESH2MOTION_BASE_URL}/walk-stealth.glb`, loop: true, speed: 1.1, stripHorizontalRootMotion: true },
  walk_back: { file: 'walk-backwards.glb', url: `${MESH2MOTION_BASE_URL}/walk-backwards.glb`, loop: true, speed: 1.05, stripHorizontalRootMotion: true },
  jog: { file: 'jog.glb', url: `${MESH2MOTION_BASE_URL}/jog.glb`, loop: true, speed: 1.05, stripHorizontalRootMotion: true },
  run: { file: 'run-female.glb', url: `${MESH2MOTION_BASE_URL}/run-female.glb`, loop: true, speed: 1.05, stripHorizontalRootMotion: true },
  sprint: { file: 'sprint.glb', url: `${MESH2MOTION_BASE_URL}/sprint.glb`, loop: true, speed: 1.12, stripHorizontalRootMotion: true },
  strafe_l: { file: 'strafe-left.glb', url: `${MESH2MOTION_BASE_URL}/strafe-left.glb`, loop: true, speed: 1.05, stripHorizontalRootMotion: true },
  strafe_r: { file: 'strafe-right.glb', url: `${MESH2MOTION_BASE_URL}/strafe-right.glb`, loop: true, speed: 1.05, stripHorizontalRootMotion: true },
  pivot_180: { file: 'turn-right-180.glb', url: `${MESH2MOTION_BASE_URL}/turn-right-180.glb`, loop: true, speed: 1.5, stripHorizontalRootMotion: true },

  crouch_idle: { file: 'crouch-idle.glb', url: `${MESH2MOTION_BASE_URL}/crouch-idle.glb`, loop: true, speed: 1.0, stripHorizontalRootMotion: true },
  crouch_walk: { file: 'crouch-walk.glb', url: `${MESH2MOTION_BASE_URL}/crouch-walk.glb`, loop: true, speed: 1.2, stripHorizontalRootMotion: true },
  prone_idle: { file: 'crawl.glb', url: `${MESH2MOTION_BASE_URL}/crawl.glb`, loop: true, speed: 0.25, stripHorizontalRootMotion: true },
  crawl_fwd: { file: 'crawl.glb', url: `${MESH2MOTION_BASE_URL}/crawl.glb`, loop: true, speed: 1.15, stripHorizontalRootMotion: true },
  crawl_rifle_fire: { file: 'crawl.glb', url: `${MESH2MOTION_BASE_URL}/crawl.glb`, loop: true, speed: 0.9, stripHorizontalRootMotion: true },
  crawl_sword: { file: 'crawl.glb', url: `${MESH2MOTION_BASE_URL}/crawl.glb`, loop: true, speed: 1.0, stripHorizontalRootMotion: true },
  roll: { file: 'roll.glb', url: `${MESH2MOTION_BASE_URL}/roll.glb`, loop: true, speed: 1.45, stripHorizontalRootMotion: true },
  land_roll: { file: 'roll.glb', url: `${MESH2MOTION_BASE_URL}/roll.glb`, loop: true, speed: 1.5, stripHorizontalRootMotion: true },
  slide: { file: 'slide.glb', url: `${MESH2MOTION_BASE_URL}/slide.glb`, loop: true, speed: 1.25, stripHorizontalRootMotion: true },

  jump_standing: { file: 'jump-start.glb', url: `${MESH2MOTION_BASE_URL}/jump-start.glb`, loop: true, speed: 1.25, stripHorizontalRootMotion: true },
  jump_running: { file: 'jump-running.glb', url: `${MESH2MOTION_BASE_URL}/jump-running.glb`, loop: true, speed: 1.15, stripHorizontalRootMotion: true },
  jump_air: { file: 'jump-air.glb', url: `${MESH2MOTION_BASE_URL}/jump-air.glb`, loop: true, speed: 1.1, stripHorizontalRootMotion: true },
  jump_land: { file: 'jump-land.glb', url: `${MESH2MOTION_BASE_URL}/jump-land.glb`, loop: true, speed: 1.25, stripHorizontalRootMotion: true },
  land_three_point: { file: 'land-three-point.glb', url: `${MESH2MOTION_BASE_URL}/land-three-point.glb`, loop: true, speed: 1.2, stripHorizontalRootMotion: true },
  long_fall: { file: 'freefall.glb', url: `${MESH2MOTION_BASE_URL}/freefall.glb`, loop: true, speed: 1.1, stripHorizontalRootMotion: true },

  ledge_hang: { file: 'ledge-hang.glb', url: `${MESH2MOTION_BASE_URL}/ledge-hang.glb`, loop: true, speed: 1.0, stripHorizontalRootMotion: true },
  ledge_climb_up: { file: 'ledge-climb-up.glb', url: `${MESH2MOTION_BASE_URL}/ledge-climb-up.glb`, loop: true, speed: 1.5, stripHorizontalRootMotion: true },
  ladder_climb_up: { file: 'climb-ladder.glb', url: `${MESH2MOTION_BASE_URL}/climb-ladder.glb`, loop: true, speed: 1.35, stripHorizontalRootMotion: true },
  ladder_slide_down: { file: 'ladder-idle.glb', url: `${MESH2MOTION_BASE_URL}/ladder-idle.glb`, loop: true, speed: 1.0, stripHorizontalRootMotion: true },
  ladder_idle: { file: 'ladder-idle.glb', url: `${MESH2MOTION_BASE_URL}/ladder-idle.glb`, loop: true, speed: 1.0, stripHorizontalRootMotion: true },
  wall_slide: { file: 'wall-run.glb', url: `${MESH2MOTION_BASE_URL}/wall-run.glb`, loop: true, speed: 1.0, stripHorizontalRootMotion: true },
  wall_run: { file: 'wall-run.glb', url: `${MESH2MOTION_BASE_URL}/wall-run.glb`, loop: true, speed: 1.1, stripHorizontalRootMotion: true },

  sword_slash_r: { file: 'sword-attack.glb', url: `${MESH2MOTION_BASE_URL}/sword-attack.glb`, loop: true, speed: 1.35, stripHorizontalRootMotion: true },
  sword_overhead: { file: 'two-handed-overhead-slam.glb', url: `${MESH2MOTION_BASE_URL}/two-handed-overhead-slam.glb`, loop: true, speed: 1.25, stripHorizontalRootMotion: true },
  sword_combo_3: { file: 'sword-regular-combo.glb', url: `${MESH2MOTION_BASE_URL}/sword-regular-combo.glb`, loop: true, speed: 1.25, stripHorizontalRootMotion: true },
  sword_block: { file: 'sword-block.glb', url: `${MESH2MOTION_BASE_URL}/sword-block.glb`, loop: true, speed: 1.0, stripHorizontalRootMotion: true },
  weapon_block: { file: 'weapon-block.glb', url: `${MESH2MOTION_BASE_URL}/weapon-block.glb`, loop: true, speed: 1.0, stripHorizontalRootMotion: true },
  two_hand_heavy: { file: 'two-handed-horizontal-swing.glb', url: `${MESH2MOTION_BASE_URL}/two-handed-horizontal-swing.glb`, loop: true, speed: 1.2, stripHorizontalRootMotion: true },
  bow_draw_release: { file: 'bow-release.glb', url: `${MESH2MOTION_BASE_URL}/bow-release.glb`, loop: true, speed: 1.0, stripHorizontalRootMotion: true },
  rifle_aim_fire: { file: 'rifle-fire.glb', url: `${MESH2MOTION_BASE_URL}/rifle-fire.glb`, loop: true, speed: 1.15, stripHorizontalRootMotion: true },
  rifle_reload: { file: 'rifle-reload.glb', url: `${MESH2MOTION_BASE_URL}/rifle-reload.glb`, loop: true, speed: 1.2, stripHorizontalRootMotion: true },
  throw_overhand: { file: 'overhandthrow.glb', url: `${MESH2MOTION_BASE_URL}/overhandthrow.glb`, loop: true, speed: 1.15, stripHorizontalRootMotion: true },
  spell_charged_cast: { file: 'spell-simple-shoot.glb', url: `${MESH2MOTION_BASE_URL}/spell-simple-shoot.glb`, loop: true, speed: 0.95, stripHorizontalRootMotion: true },

  hit_front_heavy: { file: 'hit-chest.glb', url: `${MESH2MOTION_BASE_URL}/hit-chest.glb`, loop: true, speed: 0.9, stripHorizontalRootMotion: true },
  hit_shoulder_run: { file: 'hit-chest.glb', url: `${MESH2MOTION_BASE_URL}/hit-chest.glb`, loop: true, speed: 1.0, stripHorizontalRootMotion: true },
  hit_stagger: { file: 'hit-chest.glb', url: `${MESH2MOTION_BASE_URL}/hit-chest.glb`, loop: true, speed: 0.9, stripHorizontalRootMotion: true },
  stumble_recover: { file: 'hit-chest.glb', url: `${MESH2MOTION_BASE_URL}/hit-chest.glb`, loop: true, speed: 0.85, stripHorizontalRootMotion: true },
  knockdown_getup: { file: 'laytoidle.glb', url: `${MESH2MOTION_BASE_URL}/laytoidle.glb`, loop: true, speed: 1.0, stripHorizontalRootMotion: true },
  death: { file: 'death-a.glb', url: `${MESH2MOTION_BASE_URL}/death-a.glb`, loop: false, speed: 1.25, stripHorizontalRootMotion: true },
  death_backward: { file: 'death-a.glb', url: `${MESH2MOTION_BASE_URL}/death-a.glb`, loop: false, speed: 1.25, stripHorizontalRootMotion: true },
  death_ragdoll: { file: 'death-a.glb', url: `${MESH2MOTION_BASE_URL}/death-a.glb`, loop: false, speed: 1.3, stripHorizontalRootMotion: true },

  wave: { file: 'greeting.glb', url: `${MESH2MOTION_BASE_URL}/greeting.glb`, loop: true, speed: 1.25, stripHorizontalRootMotion: true },
  talk_gesture: { file: 'idle-talking.glb', url: `${MESH2MOTION_BASE_URL}/idle-talking.glb`, loop: true, speed: 1.15, stripHorizontalRootMotion: true },
  push_object: { file: 'push.glb', url: `${MESH2MOTION_BASE_URL}/push.glb`, loop: true, speed: 1.25, stripHorizontalRootMotion: true },
  swim: { file: 'swim-fwd.glb', url: `${MESH2MOTION_BASE_URL}/swim-fwd.glb`, loop: true, speed: 1.1, stripHorizontalRootMotion: true },
  celebrate: { file: 'victory.glb', url: `${MESH2MOTION_BASE_URL}/victory.glb`, loop: true, speed: 1.05, stripHorizontalRootMotion: true },
  victory: { file: 'victory.glb', url: `${MESH2MOTION_BASE_URL}/victory.glb`, loop: true, speed: 1.05, stripHorizontalRootMotion: true },
  victory_fist_pump: { file: 'victory-fist-pump.glb', url: `${MESH2MOTION_BASE_URL}/victory-fist-pump.glb`, loop: true, speed: 1.1, stripHorizontalRootMotion: true },
  dance: { file: 'dance-simple.glb', url: `${MESH2MOTION_BASE_URL}/dance-simple.glb`, loop: true, speed: 1.05, stripHorizontalRootMotion: true }
};

/**
 * Canonical mapping from Mesh2Motion source bone names to normalized lookup aliases
 * covering Mixamo (with/without prefix), Tripo3D, Mesh2Motion/UE Mannequin, Unity Humanoid, and Rigify.
 */
const SOURCE_TO_TARGET_ALIASES: Record<string, string[]> = {
  // Torso
  pelvis: ['hips', 'pelvis', 'defhips', 'bip01pelvis', 'roothips'],
  spine_01: ['spine', 'spine01', 'spine1', 'defspine', 'lowerback', 'torso'],
  spine_02: ['spine1', 'spine02', 'chest', 'defspine001', 'defspine002'],
  spine_03: ['spine2', 'spine03', 'upperchest', 'defspine003', 'chest'],
  neck_01: ['neck', 'neck01', 'defneck', 'neck1'],
  head: ['head', 'defhead'],

  // Left Arm
  clavicle_l: ['leftshoulder', 'claviclel', 'shoulderl', 'defshoulderl', 'lclavicle', 'leftclavicle'],
  upperarm_l: ['leftarm', 'upperarml', 'leftupperarm', 'defupperarml', 'lupperarm', 'arml'],
  lowerarm_l: ['leftforearm', 'lowerarml', 'leftlowerarm', 'forearml', 'defforearml', 'lforearm'],
  hand_l: ['lefthand', 'handl', 'defhandl', 'lhand', 'leftwrist'],

  // Right Arm
  clavicle_r: ['rightshoulder', 'clavicler', 'shoulderr', 'defshoulderr', 'rclavicle', 'rightclavicle'],
  upperarm_r: ['rightarm', 'upperarmr', 'rightupperarm', 'defupperarmr', 'rupperarm', 'armr'],
  lowerarm_r: ['rightforearm', 'lowerarmr', 'rightlowerarm', 'forearmr', 'defforearmr', 'rforearm'],
  hand_r: ['righthand', 'handr', 'defhandr', 'rhand', 'rightwrist'],

  // Left Leg
  thigh_l: ['leftupleg', 'thighl', 'leftthigh', 'leftupperleg', 'defthighl', 'lthigh', 'uplegl'],
  calf_l: ['leftleg', 'calfl', 'leftcalf', 'leftlowerleg', 'shinl', 'defshinl', 'lcalf', 'legl'],
  foot_l: ['leftfoot', 'footl', 'deffootl', 'lfoot', 'leftankle'],
  ball_l: ['lefttoebase', 'balll', 'lefttoe', 'lefttoes', 'toel', 'deftoel', 'ltoe'],

  // Right Leg
  thigh_r: ['rightupleg', 'thighr', 'rightthigh', 'rightupperleg', 'defthighr', 'rthigh', 'uplegr'],
  calf_r: ['rightleg', 'calfr', 'rightcalf', 'rightlowerleg', 'shinr', 'defshinr', 'rcalf', 'legr'],
  foot_r: ['rightfoot', 'footr', 'deffootr', 'rfoot', 'rightankle'],
  ball_r: ['righttoebase', 'ballr', 'righttoe', 'righttoes', 'toer', 'deftoer', 'rtoe'],

  // Fingers (Left)
  thumb_01_l: ['lefthandthumb1', 'thumb01l', 'leftthumbproximal'],
  thumb_02_l: ['lefthandthumb2', 'thumb02l', 'leftthumbintermediate'],
  thumb_03_l: ['lefthandthumb3', 'thumb03l', 'leftthumbdistal'],
  index_01_l: ['lefthandindex1', 'index01l', 'leftindexproximal'],
  index_02_l: ['lefthandindex2', 'index02l', 'leftindexintermediate'],
  index_03_l: ['lefthandindex3', 'index03l', 'leftindexdistal'],
  middle_01_l: ['lefthandmiddle1', 'middle01l', 'leftmiddleproximal'],
  middle_02_l: ['lefthandmiddle2', 'middle02l', 'leftmiddleintermediate'],
  middle_03_l: ['lefthandmiddle3', 'middle03l', 'leftmiddledistal'],
  ring_01_l: ['lefthandring1', 'ring01l', 'leftringproximal'],
  ring_02_l: ['lefthandring2', 'ring02l', 'leftringintermediate'],
  ring_03_l: ['lefthandring3', 'ring03l', 'leftringdistal'],
  pinky_01_l: ['lefthandpinky1', 'pinky01l', 'leftlittleproximal'],
  pinky_02_l: ['lefthandpinky2', 'pinky02l', 'leftlittleintermediate'],
  pinky_03_l: ['lefthandpinky3', 'pinky03l', 'leftlittledistal'],

  // Fingers (Right)
  thumb_01_r: ['righthandthumb1', 'thumb01r', 'rightthumbproximal'],
  thumb_02_r: ['righthandthumb2', 'thumb02r', 'rightthumbintermediate'],
  thumb_03_r: ['righthandthumb3', 'thumb03r', 'rightthumbdistal'],
  index_01_r: ['righthandindex1', 'index01r', 'rightindexproximal'],
  index_02_r: ['righthandindex2', 'index02r', 'rightindexintermediate'],
  index_03_r: ['righthandindex3', 'index03r', 'rightindexdistal'],
  middle_01_r: ['righthandmiddle1', 'middle01r', 'rightmiddleproximal'],
  middle_02_r: ['righthandmiddle2', 'middle02r', 'rightmiddleintermediate'],
  middle_03_r: ['righthandmiddle3', 'middle03r', 'rightmiddledistal'],
  ring_01_r: ['righthandring1', 'ring01r', 'rightringproximal'],
  ring_02_r: ['righthandring2', 'ring02r', 'rightringintermediate'],
  ring_03_r: ['righthandring3', 'ring03r', 'rightringdistal'],
  pinky_01_r: ['righthandpinky1', 'pinky01r', 'rightlittleproximal'],
  pinky_02_r: ['righthandpinky2', 'pinky02r', 'rightlittleintermediate'],
  pinky_03_r: ['righthandpinky3', 'pinky03r', 'rightlittledistal']
};

/** Limb bone -> direct child bone pairs used to detect T-pose vs A-pose rest differences */
const LIMB_DIRECTION_CHILD: Record<string, string> = {
  upperarm_l: 'lowerarm_l',
  lowerarm_l: 'hand_l',
  upperarm_r: 'lowerarm_r',
  lowerarm_r: 'hand_r'
};

export function normalizeBoneLookupKey(name: string): string {
  return name
    .replace(/^mixamorig\d*:?/i, '')
    .replace(/^armature\|/i, '')
    .replace(/^bip0\d\s*/i, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function getNodeDepth(node: THREE.Object3D, stopAt?: THREE.Object3D): number {
  let d = 0;
  let cur = node.parent;
  while (cur && cur !== stopAt) {
    d++;
    cur = cur.parent;
  }
  return d;
}

/**
 * Resolves Mesh2Motion source bones onto a target humanoid skeleton (Mixamo, Tripo3D, UE, Unity, Rigify).
 * Returns a Map from target bone Object3D -> source bone Object3D.
 */
export function mapMesh2MotionBones(
  sourceBones: THREE.Object3D[],
  targetBones: THREE.Object3D[]
): Map<THREE.Object3D, THREE.Object3D> {
  const sourceByName = new Map<string, THREE.Object3D>();
  for (const sb of sourceBones) {
    sourceByName.set(sb.name.toLowerCase(), sb);
  }

  const targetByKey = new Map<string, THREE.Object3D>();
  for (const tb of targetBones) {
    const key = normalizeBoneLookupKey(tb.name);
    if (!targetByKey.has(key)) {
      targetByKey.set(key, tb);
    }
  }

  const result = new Map<THREE.Object3D, THREE.Object3D>();
  const usedTargets = new Set<THREE.Object3D>();

  for (const [srcName, aliases] of Object.entries(SOURCE_TO_TARGET_ALIASES)) {
    const srcBone = sourceByName.get(srcName);
    if (!srcBone) continue;

    // 1. Exact source name match first (for Mesh2Motion/UE targets)
    const exactKey = normalizeBoneLookupKey(srcName);
    let matchedTarget = targetByKey.get(exactKey);
    if (matchedTarget && usedTargets.has(matchedTarget)) matchedTarget = undefined;

    // 2. Alias table match in priority order (handles Mixamo spine/spine1/spine2 without collision!)
    if (!matchedTarget) {
      for (const alias of aliases) {
        const cand = targetByKey.get(alias);
        if (cand && !usedTargets.has(cand)) {
          matchedTarget = cand;
          break;
        }
      }
    }

    if (matchedTarget) {
      usedTargets.add(matchedTarget);
      result.set(matchedTarget, srcBone);
    }
  }

  return result;
}

/**
 * Captures an immutable rest-pose snapshot of the target rig in `targetRoot` identity space.
 * MUST be called once right after model normalization (scale + facing yaw), BEFORE any animation runs!
 */
export function captureTargetRigRestSnapshot(
  targetRoot: THREE.Object3D,
  targetBones: THREE.Object3D[],
  rigId = 'rig'
): TargetRigRestSnapshot {
  // Temporarily zero targetRoot transform so rest world quaternions are in pure character-root space (+Z fwd, +Y up)
  const savedPos = targetRoot.position.clone();
  const savedQuat = targetRoot.quaternion.clone();
  const savedScale = targetRoot.scale.clone();

  targetRoot.position.set(0, 0, 0);
  targetRoot.quaternion.identity();
  targetRoot.scale.set(1, 1, 1);
  targetRoot.updateMatrixWorld(true);

  const targetRestWorldQuats = new Map<THREE.Object3D, THREE.Quaternion>();
  const targetRestLocalQuats = new Map<THREE.Object3D, THREE.Quaternion>();
  const targetRestParentWorldQuats = new Map<THREE.Object3D, THREE.Quaternion>();
  const targetRestLocalPositions = new Map<THREE.Object3D, THREE.Vector3>();
  const targetRestWorldPositions = new Map<THREE.Object3D, THREE.Vector3>();

  for (const b of targetBones) {
    const wq = new THREE.Quaternion();
    const wp = new THREE.Vector3();
    const pwq = new THREE.Quaternion();
    b.getWorldQuaternion(wq);
    b.getWorldPosition(wp);
    if (b.parent) {
      b.parent.getWorldQuaternion(pwq);
    }
    targetRestWorldQuats.set(b, wq);
    targetRestLocalQuats.set(b, b.quaternion.clone());
    targetRestParentWorldQuats.set(b, pwq);
    targetRestLocalPositions.set(b, b.position.clone());
    targetRestWorldPositions.set(b, wp);
  }

  // Locate target hips/pelvis bone
  const targetHipsBone =
    targetBones.find((b) => {
      const k = normalizeBoneLookupKey(b.name);
      return k === 'hips' || k === 'pelvis' || k === 'defhips';
    }) ?? null;

  const targetHipsParentWorldMatrixInv = new THREE.Matrix4();
  let targetHipsRestY = 0.92;
  if (targetHipsBone) {
    targetHipsRestY = targetRestWorldPositions.get(targetHipsBone)?.y ?? 0.92;
    if (targetHipsBone.parent) {
      targetHipsBone.parent.updateMatrixWorld(true);
      targetHipsParentWorldMatrixInv.copy(targetHipsBone.parent.matrixWorld).invert();
    }
  }

  // Restore targetRoot transform
  targetRoot.position.copy(savedPos);
  targetRoot.quaternion.copy(savedQuat);
  targetRoot.scale.copy(savedScale);
  targetRoot.updateMatrixWorld(true);

  const boneSig = targetBones
    .slice(0, 24)
    .map((b) => b.name)
    .join('|');
  const signature = `${rigId}:${targetBones.length}:${targetHipsRestY.toFixed(3)}:${boneSig}`;

  return {
    signature,
    targetRoot,
    targetBones,
    targetRestWorldQuats,
    targetRestLocalQuats,
    targetRestParentWorldQuats,
    targetRestLocalPositions,
    targetRestWorldPositions,
    targetHipsBone,
    targetHipsParentWorldMatrixInv,
    targetHipsRestY
  };
}

/**
 * Mathematically exact world-space rest-pose quaternion retargeter from a Mesh2Motion source GLB
 * onto any Mixamo / Tripo3D / Unity / UE / Rigify humanoid skeleton.
 *
 * For every mapped bone B at every keyframe t:
 *   D_world(B, t)     = Q_src_anim_world(S, t) * inv(Q_src_rest_world(S))
 *   Q_tgt_world(B, t) = Q_yaw * D_world(B, t) * inv(Q_yaw) * Q_pose_align(B) * Q_tgt_rest_world(B)
 *   Q_tgt_local(B, t) = inv(Q_tgt_parent_anim_world(B, t)) * Q_tgt_world(B, t)
 *
 * Evaluated top-down in parent-before-child order, with unmapped intermediate bones preserving
 * their exact local rest rotations and quaternion hemisphere continuity enforced across keyframes.
 */
export function retargetMesh2MotionClip(
  sourceScene: THREE.Object3D,
  sourceClip: THREE.AnimationClip,
  targetRoot: THREE.Object3D,
  targetBones: THREE.Object3D[],
  targetRestWorldQuats: Map<THREE.Object3D, THREE.Quaternion>,
  targetRestLocalQuats: Map<THREE.Object3D, THREE.Quaternion>,
  targetRestParentWorldQuats: Map<THREE.Object3D, THREE.Quaternion>,
  options: RetargetOptions = {}
): RetargetResult {
  const stripHorizontalRootMotion = options.stripHorizontalRootMotion ?? true;
  const alignLimbRestPose = options.alignLimbRestPose ?? true;
  const facingYaw = options.facingYawOffsetRad ?? 0;

  // 1. Collect all source bones and snapshot their rest world transforms before mixer runs
  const sourceBones: THREE.Object3D[] = [];
  const sourceBoneByName = new Map<string, THREE.Object3D>();
  const sourceRestLocalPos = new Map<THREE.Object3D, THREE.Vector3>();
  const sourceRestLocalQuat = new Map<THREE.Object3D, THREE.Quaternion>();
  const sourceRestLocalScale = new Map<THREE.Object3D, THREE.Vector3>();
  const sourceRestWorldQuat = new Map<THREE.Object3D, THREE.Quaternion>();
  const sourceRestWorldQuatInv = new Map<THREE.Object3D, THREE.Quaternion>();
  const sourceRestWorldPos = new Map<THREE.Object3D, THREE.Vector3>();

  sourceScene.updateMatrixWorld(true);
  sourceScene.traverse((node) => {
    if ((node as THREE.Bone).isBone || node.type === 'Bone') {
      sourceBones.push(node);
      sourceBoneByName.set(node.name.toLowerCase(), node);
      sourceRestLocalPos.set(node, node.position.clone());
      sourceRestLocalQuat.set(node, node.quaternion.clone());
      sourceRestLocalScale.set(node, node.scale.clone());
      const wq = new THREE.Quaternion();
      const wp = new THREE.Vector3();
      node.getWorldQuaternion(wq);
      node.getWorldPosition(wp);
      sourceRestWorldQuat.set(node, wq);
      sourceRestWorldQuatInv.set(node, wq.clone().invert());
      sourceRestWorldPos.set(node, wp);
    }
  });

  // 2. Map target bones -> source bones
  const targetToSource = mapMesh2MotionBones(sourceBones, targetBones);
  const sourceToTarget = new Map<THREE.Object3D, THREE.Object3D>();
  for (const [tb, sb] of targetToSource) {
    sourceToTarget.set(sb, tb);
  }

  // 3. Optional T-pose vs A-pose rest-direction pre-alignment for arms
  //    (Identity for Tripo3D/Mixamo T-pose rigs where rest arm angle differs < 8 deg from Mesh2Motion T-pose;
  //     automatically lifts A-pose target rest arms into T-pose reference so arms never clip into hips!)
  const poseAlignQuats = new Map<THREE.Object3D, THREE.Quaternion>();
  if (alignLimbRestPose && options.targetRestWorldPositions) {
    for (const [srcParentName, srcChildName] of Object.entries(LIMB_DIRECTION_CHILD)) {
      const srcP = sourceBoneByName.get(srcParentName);
      const srcC = sourceBoneByName.get(srcChildName);
      if (!srcP || !srcC) continue;
      const tgtP = sourceToTarget.get(srcP);
      const tgtC = sourceToTarget.get(srcC);
      if (!tgtP || !tgtC) continue;

      const sp0 = sourceRestWorldPos.get(srcP);
      const sp1 = sourceRestWorldPos.get(srcC);
      const tp0 = options.targetRestWorldPositions.get(tgtP);
      const tp1 = options.targetRestWorldPositions.get(tgtC);
      if (!sp0 || !sp1 || !tp0 || !tp1) continue;

      const vSrc = sp1.clone().sub(sp0);
      const vTgt = tp1.clone().sub(tp0);
      if (vSrc.lengthSq() < 1e-6 || vTgt.lengthSq() < 1e-6) continue;
      vSrc.normalize();
      vTgt.normalize();
      const angle = Math.acos(THREE.MathUtils.clamp(vTgt.dot(vSrc), -1, 1));
      if (angle > 0.14 && angle < 1.35) {
        const qAlign = new THREE.Quaternion().setFromUnitVectors(vTgt, vSrc);
        poseAlignQuats.set(tgtP, qAlign);
      }
    }
  }

  // 4. Sort ALL target bones in topological parent-before-child order so parent animated world quats
  //    are always ready before children (even across unmapped intermediate bones!)
  const sortedTargetBones = [...targetBones].sort(
    (a, b) => getNodeDepth(a, targetRoot) - getNodeDepth(b, targetRoot)
  );
  const targetBoneSet = new Set<THREE.Object3D>(targetBones);

  // 5. Collect unified sorted keyframe timestamps from the source clip
  const rawTimes: number[] = [0];
  for (const track of sourceClip.tracks) {
    for (let i = 0; i < track.times.length; i++) {
      rawTimes.push(track.times[i]);
    }
  }
  if (sourceClip.duration > 0) rawTimes.push(sourceClip.duration);
  rawTimes.sort((a, b) => a - b);

  const times: number[] = [];
  for (const t of rawTimes) {
    if (times.length === 0 || t - times[times.length - 1] > 1e-4) {
      times.push(t);
    }
  }
  if (times.length === 1) {
    times.push(Math.max(0.033, sourceClip.duration || 0.033));
  }

  const numFrames = times.length;
  const timesArray = Float32Array.from(times);

  // Allocate per-mapped-bone quaternion buffers
  const mappedTargets = sortedTargetBones.filter((tb) => targetToSource.has(tb));
  const quatBuffers = new Map<THREE.Object3D, Float32Array>();
  const prevLocalQuat = new Map<THREE.Object3D, THREE.Quaternion>();
  for (const tb of mappedTargets) {
    quatBuffers.set(tb, new Float32Array(numFrames * 4));
  }

  // Hips position track setup
  const srcPelvis = sourceBoneByName.get('pelvis') ?? null;
  const tgtHips = srcPelvis ? sourceToTarget.get(srcPelvis) ?? null : null;
  const srcPelvisRestPos = srcPelvis ? sourceRestWorldPos.get(srcPelvis) ?? new THREE.Vector3(0, 0.917, 0) : new THREE.Vector3(0, 0.917, 0);
  const tgtHipsRestWorldPos =
    (tgtHips && options.targetRestWorldPositions?.get(tgtHips)) ?? new THREE.Vector3(0, options.targetHipsRestY ?? 0.92, 0);
  const tgtHipsRestY = options.targetHipsRestY ?? tgtHipsRestWorldPos.y ?? 0.92;
  const srcPelvisRestY = Math.max(0.1, srcPelvisRestPos.y);
  const hipsHeightScale = tgtHipsRestY / srcPelvisRestY;
  const hipsPosValues = tgtHips ? new Float32Array(numFrames * 3) : null;
  const rawPelvisWorldDeltas: THREE.Vector3[] = [];

  // Precompute facing yaw conjugator if needed
  const qYaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), facingYaw);
  const qYawInv = qYaw.clone().invert();
  const hasYawFix = Math.abs(facingYaw) > 1e-4;

  // 6. Evaluate the source animation at every keyframe using a temporary AnimationMixer
  const sourceMixer = new THREE.AnimationMixer(sourceScene);
  const sourceAction = sourceMixer.clipAction(sourceClip);
  sourceAction.play();

  const tmpSrcAnimWorldQuat = new THREE.Quaternion();
  const tmpDeltaWorld = new THREE.Quaternion();
  const tmpTgtWorldQuat = new THREE.Quaternion();
  const tmpParentWorldQuat = new THREE.Quaternion();
  const tmpParentWorldQuatInv = new THREE.Quaternion();
  const tmpLocalQuat = new THREE.Quaternion();
  const tmpSrcPelvisWorldPos = new THREE.Vector3();
  const animWorldQuats = new Map<THREE.Object3D, THREE.Quaternion>();

  for (let f = 0; f < numFrames; f++) {
    const t = times[f];
    sourceMixer.setTime(t);
    sourceScene.updateMatrixWorld(true);
    animWorldQuats.clear();

    for (const tb of sortedTargetBones) {
      // Determine parent's animated world quaternion in targetRoot identity space
      if (tb.parent && animWorldQuats.has(tb.parent)) {
        tmpParentWorldQuat.copy(animWorldQuats.get(tb.parent)!);
      } else {
        const restParentQ = targetRestParentWorldQuats.get(tb);
        if (restParentQ) {
          tmpParentWorldQuat.copy(restParentQ);
        } else {
          tmpParentWorldQuat.identity();
        }
      }

      const sb = targetToSource.get(tb);
      if (!sb) {
        // Unmapped intermediate bone: keep exact rest local rotation propagated under animated parent
        const restLocalQ = targetRestLocalQuats.get(tb) ?? tb.quaternion;
        const wq = tmpParentWorldQuat.clone().multiply(restLocalQ).normalize();
        animWorldQuats.set(tb, wq);
        continue;
      }

      sb.getWorldQuaternion(tmpSrcAnimWorldQuat);
      const srcRestInv = sourceRestWorldQuatInv.get(sb)!;
      // World-space rotation delta from source rest pose
      tmpDeltaWorld.copy(tmpSrcAnimWorldQuat).multiply(srcRestInv).normalize();
      if (hasYawFix) {
        tmpDeltaWorld.premultiply(qYaw).multiply(qYawInv).normalize();
      }

      const tgtRestWorld = targetRestWorldQuats.get(tb)!;
      const qAlign = poseAlignQuats.get(tb);
      if (qAlign) {
        tmpTgtWorldQuat.copy(tmpDeltaWorld).multiply(qAlign).multiply(tgtRestWorld).normalize();
      } else {
        tmpTgtWorldQuat.copy(tmpDeltaWorld).multiply(tgtRestWorld).normalize();
      }

      // Convert target world quaternion to local quaternion under animated parent
      tmpParentWorldQuatInv.copy(tmpParentWorldQuat).invert();
      tmpLocalQuat.copy(tmpParentWorldQuatInv).multiply(tmpTgtWorldQuat).normalize();

      // Guard against NaN (defensive)
      if (!Number.isFinite(tmpLocalQuat.x) || !Number.isFinite(tmpLocalQuat.y) || !Number.isFinite(tmpLocalQuat.z) || !Number.isFinite(tmpLocalQuat.w)) {
        tmpLocalQuat.copy(targetRestLocalQuats.get(tb) ?? new THREE.Quaternion());
      }

      // Enforce quaternion hemisphere continuity for artifact-free SLERP interpolation
      const prev = prevLocalQuat.get(tb);
      if (prev && prev.dot(tmpLocalQuat) < 0) {
        tmpLocalQuat.set(-tmpLocalQuat.x, -tmpLocalQuat.y, -tmpLocalQuat.z, -tmpLocalQuat.w);
      }
      if (!prev) {
        prevLocalQuat.set(tb, tmpLocalQuat.clone());
      } else {
        prev.copy(tmpLocalQuat);
      }

      const buf = quatBuffers.get(tb)!;
      const o = f * 4;
      buf[o] = tmpLocalQuat.x;
      buf[o + 1] = tmpLocalQuat.y;
      buf[o + 2] = tmpLocalQuat.z;
      buf[o + 3] = tmpLocalQuat.w;

      animWorldQuats.set(tb, tmpTgtWorldQuat.clone());
    }

    if (srcPelvis && tgtHips) {
      srcPelvis.getWorldPosition(tmpSrcPelvisWorldPos);
      rawPelvisWorldDeltas.push(tmpSrcPelvisWorldPos.clone().sub(srcPelvisRestPos));
    }
  }

  // 7. Build scaled hips position track (keeping vertical Y motion & subtle cyclic lateral sway, stripping drift)
  if (tgtHips && hipsPosValues && rawPelvisWorldDeltas.length === numFrames) {
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const d of rawPelvisWorldDeltas) {
      if (d.x < minX) minX = d.x;
      if (d.x > maxX) maxX = d.x;
      if (d.z < minZ) minZ = d.z;
      if (d.z > maxZ) maxZ = d.z;
    }
    const firstD = rawPelvisWorldDeltas[0];
    const lastD = rawPelvisWorldDeltas[numFrames - 1];
    const keepSubtleX = !stripHorizontalRootMotion || (maxX - minX < 0.22 && Math.abs(lastD.x - firstD.x) < 0.12);
    const keepSubtleZ = !stripHorizontalRootMotion;
    const meanX = (minX + maxX) * 0.5;

    const parentInv =
      options.targetHipsParentWorldMatrixInv ??
      (tgtHips.parent ? tgtHips.parent.matrixWorld.clone().invert() : new THREE.Matrix4());
    const worldP = new THREE.Vector3();
    const localP = new THREE.Vector3();

    for (let f = 0; f < numFrames; f++) {
      const d = rawPelvisWorldDeltas[f];
      const dx = keepSubtleX ? (stripHorizontalRootMotion ? (d.x - meanX) : d.x) * hipsHeightScale : 0;
      const dy = d.y * hipsHeightScale;
      const dz = keepSubtleZ ? d.z * hipsHeightScale : 0;

      worldP.set(
        tgtHipsRestWorldPos.x + dx,
        Math.max(0.16 * tgtHipsRestY, tgtHipsRestWorldPos.y + dy),
        tgtHipsRestWorldPos.z + dz
      );
      localP.copy(worldP).applyMatrix4(parentInv);

      const o = f * 3;
      hipsPosValues[o] = Number.isFinite(localP.x) ? localP.x : 0;
      hipsPosValues[o + 1] = Number.isFinite(localP.y) ? localP.y : 0;
      hipsPosValues[o + 2] = Number.isFinite(localP.z) ? localP.z : 0;
    }
  }

  // 8. Restore source scene back to clean rest pose so cached source scenes can be reused safely
  sourceMixer.stopAllAction();
  for (const sb of sourceBones) {
    sb.position.copy(sourceRestLocalPos.get(sb)!);
    sb.quaternion.copy(sourceRestLocalQuat.get(sb)!);
    sb.scale.copy(sourceRestLocalScale.get(sb)!);
  }
  sourceScene.updateMatrixWorld(true);

  // 9. Assemble Three.js KeyframeTracks
  const tracks: THREE.KeyframeTrack[] = [];
  if (tgtHips && hipsPosValues) {
    tracks.push(new THREE.VectorKeyframeTrack(`${tgtHips.name}.position`, timesArray, hipsPosValues));
  }
  for (const tb of mappedTargets) {
    const buf = quatBuffers.get(tb)!;
    tracks.push(new THREE.QuaternionKeyframeTrack(`${tb.name}.quaternion`, timesArray, buf));
  }

  const mappedPairs = mappedTargets.map((tb) => ({
    source: targetToSource.get(tb)!.name,
    target: tb.name
  }));

  const clip = new THREE.AnimationClip(
    options.clipName ?? sourceClip.name ?? 'retargeted_clip',
    sourceClip.duration,
    tracks
  );

  // Keep targetBoneSet referenced cleanly for any downstream inspection
  void targetBoneSet;

  return {
    clip,
    mappedBoneCount: mappedPairs.length,
    mappedPairs,
    hipsHeightScale
  };
}

/** Convenience wrapper taking a TargetRigRestSnapshot */
export function retargetMesh2MotionClipFromSnapshot(
  sourceScene: THREE.Object3D,
  sourceClip: THREE.AnimationClip,
  snapshot: TargetRigRestSnapshot,
  options: Omit<
    RetargetOptions,
    'targetRestLocalPositions' | 'targetRestWorldPositions' | 'targetHipsParentWorldMatrixInv' | 'targetHipsRestY'
  > = {}
): RetargetResult {
  return retargetMesh2MotionClip(
    sourceScene,
    sourceClip,
    snapshot.targetRoot,
    snapshot.targetBones,
    snapshot.targetRestWorldQuats,
    snapshot.targetRestLocalQuats,
    snapshot.targetRestParentWorldQuats,
    {
      ...options,
      targetRestLocalPositions: snapshot.targetRestLocalPositions,
      targetRestWorldPositions: snapshot.targetRestWorldPositions,
      targetHipsParentWorldMatrixInv: snapshot.targetHipsParentWorldMatrixInv,
      targetHipsRestY: snapshot.targetHipsRestY
    }
  );
}

// ---------------------------------------------------------------------------
// Global in-memory caches for parsed Mesh2Motion GLBs & retargeted clips
// ---------------------------------------------------------------------------

interface ParsedMesh2MotionSource {
  scene: THREE.Group;
  clip: THREE.AnimationClip;
}

const sourceGlbCache = new Map<string, Promise<ParsedMesh2MotionSource | null>>();
const retargetedClipCache = new Map<string, THREE.AnimationClip>();

let meshoptReadyPromise: Promise<void> | null = null;
function ensureMeshoptReady(): Promise<void> {
  if (!meshoptReadyPromise) {
    meshoptReadyPromise = Promise.resolve(MeshoptDecoder.ready).then(() => undefined);
  }
  return meshoptReadyPromise;
}

export function resolveMesh2MotionClipMeta(clipId: string): Mesh2MotionClipMeta {
  const exact = MESH2MOTION_CLIP_REGISTRY[clipId];
  if (exact) return exact;

  const lower = clipId.toLowerCase();
  if (lower.includes('sprint')) return MESH2MOTION_CLIP_REGISTRY.sprint;
  if (lower.includes('run')) return MESH2MOTION_CLIP_REGISTRY.run;
  if (lower.includes('jog')) return MESH2MOTION_CLIP_REGISTRY.jog;
  if (lower.includes('walk')) return MESH2MOTION_CLIP_REGISTRY.walk;
  if (lower.includes('slide')) return MESH2MOTION_CLIP_REGISTRY.slide;
  if (lower.includes('roll')) return MESH2MOTION_CLIP_REGISTRY.roll;
  if (lower.includes('jump')) return MESH2MOTION_CLIP_REGISTRY.jump_running;
  if (lower.includes('fall')) return MESH2MOTION_CLIP_REGISTRY.long_fall;
  if (lower.includes('climb') || lower.includes('ledge')) return MESH2MOTION_CLIP_REGISTRY.ledge_climb_up;
  if (lower.includes('crouch')) return MESH2MOTION_CLIP_REGISTRY.crouch_idle;
  if (lower.includes('crawl') || lower.includes('prone')) return MESH2MOTION_CLIP_REGISTRY.crawl_fwd;
  if (lower.includes('sword') || lower.includes('slash') || lower.includes('attack')) return MESH2MOTION_CLIP_REGISTRY.sword_slash_r;
  if (lower.includes('rifle') || lower.includes('shoot') || lower.includes('fire')) return MESH2MOTION_CLIP_REGISTRY.rifle_aim_fire;
  if (lower.includes('bow')) return MESH2MOTION_CLIP_REGISTRY.bow_draw_release;
  if (lower.includes('spell') || lower.includes('cast')) return MESH2MOTION_CLIP_REGISTRY.spell_charged_cast;
  if (lower.includes('death') || lower.includes('die')) return MESH2MOTION_CLIP_REGISTRY.death;
  if (lower.includes('hit') || lower.includes('stagger')) return MESH2MOTION_CLIP_REGISTRY.hit_stagger;
  if (lower.includes('celebrat') || lower.includes('victor')) return MESH2MOTION_CLIP_REGISTRY.celebrate;
  return MESH2MOTION_CLIP_REGISTRY.idle;
}

export async function parseMesh2MotionGlbBuffer(buffer: ArrayBuffer): Promise<ParsedMesh2MotionSource | null> {
  await ensureMeshoptReady();
  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder);
  const copy = buffer.slice(0);
  const gltf = await new Promise<{ scene: THREE.Group; animations: THREE.AnimationClip[] }>((resolve, reject) => {
    loader.parse(copy, '', resolve, reject);
  });
  const clip = gltf.animations[0];
  if (!clip) return null;
  return { scene: gltf.scene, clip };
}

export async function fetchMesh2MotionSource(url: string): Promise<ParsedMesh2MotionSource | null> {
  let pending = sourceGlbCache.get(url);
  if (!pending) {
    pending = (async () => {
      if (typeof fetch !== 'function') return null;
      try {
        const res = await fetch(url);
        if (!res.ok) return null;
        const ab = await res.arrayBuffer();
        return await parseMesh2MotionGlbBuffer(ab);
      } catch {
        return null;
      }
    })();
    sourceGlbCache.set(url, pending);
  }
  return pending;
}

/**
 * Fetches (cached) and retargets a Mesh2Motion CC0 animation clip for a target rig snapshot.
 * Retargeted clips are cached per `(snapshot.signature, resolvedFile)` so switching clips is < 1ms!
 */
export async function loadAndRetargetMesh2MotionClip(
  clipId: string,
  snapshot: TargetRigRestSnapshot
): Promise<{ clip: THREE.AnimationClip; meta: Mesh2MotionClipMeta } | null> {
  const meta = resolveMesh2MotionClipMeta(clipId);
  const cacheKey = `${snapshot.signature}::${meta.file}`;
  const cached = retargetedClipCache.get(cacheKey);
  if (cached) {
    return { clip: cached, meta };
  }

  const src = await fetchMesh2MotionSource(meta.url);
  if (!src) return null;

  const result = retargetMesh2MotionClipFromSnapshot(src.scene, src.clip, snapshot, {
    clipName: `m2m_${clipId}`,
    stripHorizontalRootMotion: meta.stripHorizontalRootMotion ?? true
  });
  if (result.mappedBoneCount < 8) {
    return null;
  }

  retargetedClipCache.set(cacheKey, result.clip);
  return { clip: result.clip, meta };
}
