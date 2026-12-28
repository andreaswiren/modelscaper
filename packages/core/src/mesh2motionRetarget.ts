import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

export type Mesh2MotionCompositeSpec =
  | {
      kind: 'layered_upper';
      lowerClipId: string;
      upperClipId: string;
      spineBlendWeight?: number;
      upperPitchRad?: number;
    }
  | {
      kind: 'fluid_slide';
      mode: 'enter' | 'exit' | 'run_cycle' | 'walk_cycle';
      approachClipId: string;
      crouchClipId: string;
      slideClipId: string;
      durationSec: number;
    };

export interface Mesh2MotionClipMeta {
  /** Canonical cache & action key (defaults to `file` for raw GLB clips) */
  key?: string;
  file: string;
  url: string;
  loop: boolean;
  speed: number;
  stripHorizontalRootMotion?: boolean;
  /** Optional locomotion phase-sync group so switching e.g. run <-> run_shoot keeps exact leg phase */
  syncGroup?: 'walk' | 'run' | 'sprint' | 'jump' | 'slide_hold';
  /** Optional synthesized composite clip built from cached Mesh2Motion base clips */
  composite?: Mesh2MotionCompositeSpec;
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
  'crouch_idle',
  'crouch_walk',
  'slide_hold',
  'slide_enter',
  'slide_exit',
  'slide',
  'roll',
  'rifle_aim_fire',
  'run_shoot',
  'sprint_shoot',
  'walk_shoot',
  'jump_shoot',
  'slide_shoot',
  'ledge_climb_up',
  'sword_slash_r',
  'celebrate'
];

export const MESH2MOTION_CLIP_REGISTRY: Record<string, Mesh2MotionClipMeta> = {
  idle: { file: 'idle-subtle.glb', url: `${MESH2MOTION_BASE_URL}/idle-subtle.glb`, loop: true, speed: 1.0, stripHorizontalRootMotion: true },
  idle_look: { file: 'idle-subtle.glb', url: `${MESH2MOTION_BASE_URL}/idle-subtle.glb`, loop: true, speed: 1.0, stripHorizontalRootMotion: true },
  walk: { file: 'walk.glb', url: `${MESH2MOTION_BASE_URL}/walk.glb`, loop: true, speed: 1.15, stripHorizontalRootMotion: true, syncGroup: 'walk' },
  walk_female: { file: 'walk-female.glb', url: `${MESH2MOTION_BASE_URL}/walk-female.glb`, loop: true, speed: 1.1, stripHorizontalRootMotion: true, syncGroup: 'walk' },
  walk_stealth: { file: 'walk-stealth.glb', url: `${MESH2MOTION_BASE_URL}/walk-stealth.glb`, loop: true, speed: 1.1, stripHorizontalRootMotion: true, syncGroup: 'walk' },
  walk_back: { file: 'walk-backwards.glb', url: `${MESH2MOTION_BASE_URL}/walk-backwards.glb`, loop: true, speed: 1.05, stripHorizontalRootMotion: true },
  jog: { file: 'jog.glb', url: `${MESH2MOTION_BASE_URL}/jog.glb`, loop: true, speed: 1.05, stripHorizontalRootMotion: true, syncGroup: 'run' },
  run: { file: 'run-female.glb', url: `${MESH2MOTION_BASE_URL}/run-female.glb`, loop: true, speed: 1.05, stripHorizontalRootMotion: true, syncGroup: 'run' },
  sprint: { file: 'sprint.glb', url: `${MESH2MOTION_BASE_URL}/sprint.glb`, loop: true, speed: 1.12, stripHorizontalRootMotion: true, syncGroup: 'sprint' },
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

  // Fluid Slide Suite: raw hold + biomechanical crouch-dip enter/exit + full Studio preview cycles
  slide_hold: {
    key: 'slide_hold',
    file: 'slide.glb',
    url: `${MESH2MOTION_BASE_URL}/slide.glb`,
    loop: true,
    speed: 1.25,
    stripHorizontalRootMotion: true,
    syncGroup: 'slide_hold'
  },
  slide_enter: {
    key: 'slide_enter',
    file: 'slide.glb',
    url: `${MESH2MOTION_BASE_URL}/slide.glb`,
    loop: false,
    speed: 1.0,
    stripHorizontalRootMotion: true,
    composite: {
      kind: 'fluid_slide',
      mode: 'enter',
      approachClipId: 'run',
      crouchClipId: 'crouch_walk',
      slideClipId: 'slide_hold',
      durationSec: 0.4
    }
  },
  slide_exit: {
    key: 'slide_exit',
    file: 'slide.glb',
    url: `${MESH2MOTION_BASE_URL}/slide.glb`,
    loop: false,
    speed: 1.0,
    stripHorizontalRootMotion: true,
    composite: {
      kind: 'fluid_slide',
      mode: 'exit',
      approachClipId: 'run',
      crouchClipId: 'crouch_walk',
      slideClipId: 'slide_hold',
      durationSec: 0.42
    }
  },
  slide: {
    key: 'slide_fluid_cycle',
    file: 'slide.glb',
    url: `${MESH2MOTION_BASE_URL}/slide.glb`,
    loop: true,
    speed: 1.0,
    stripHorizontalRootMotion: true,
    composite: {
      kind: 'fluid_slide',
      mode: 'run_cycle',
      approachClipId: 'run',
      crouchClipId: 'crouch_walk',
      slideClipId: 'slide_hold',
      durationSec: 2.3
    }
  },
  walk_to_slide: {
    key: 'walk_to_slide_cycle',
    file: 'slide.glb',
    url: `${MESH2MOTION_BASE_URL}/slide.glb`,
    loop: true,
    speed: 1.0,
    stripHorizontalRootMotion: true,
    composite: {
      kind: 'fluid_slide',
      mode: 'walk_cycle',
      approachClipId: 'walk',
      crouchClipId: 'crouch_walk',
      slideClipId: 'slide_hold',
      durationSec: 2.55
    }
  },

  jump_standing: { file: 'jump-start.glb', url: `${MESH2MOTION_BASE_URL}/jump-start.glb`, loop: true, speed: 1.25, stripHorizontalRootMotion: true },
  jump_running: { file: 'jump-running.glb', url: `${MESH2MOTION_BASE_URL}/jump-running.glb`, loop: true, speed: 1.15, stripHorizontalRootMotion: true, syncGroup: 'jump' },
  jump_air: { file: 'jump-air.glb', url: `${MESH2MOTION_BASE_URL}/jump-air.glb`, loop: true, speed: 1.1, stripHorizontalRootMotion: true, syncGroup: 'jump' },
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

  // Layered Run-and-Gun / Locomotion + Stabilized Upper-Body Shooting Clips
  walk_shoot: {
    key: 'walk_shoot',
    file: 'walk.glb',
    url: `${MESH2MOTION_BASE_URL}/walk.glb`,
    loop: true,
    speed: 1.15,
    stripHorizontalRootMotion: true,
    syncGroup: 'walk',
    composite: {
      kind: 'layered_upper',
      lowerClipId: 'walk',
      upperClipId: 'rifle_aim_fire',
      spineBlendWeight: 0.62,
      upperPitchRad: 0.02
    }
  },
  run_shoot: {
    key: 'run_shoot',
    file: 'run-female.glb',
    url: `${MESH2MOTION_BASE_URL}/run-female.glb`,
    loop: true,
    speed: 1.05,
    stripHorizontalRootMotion: true,
    syncGroup: 'run',
    composite: {
      kind: 'layered_upper',
      lowerClipId: 'run',
      upperClipId: 'rifle_aim_fire',
      spineBlendWeight: 0.62,
      upperPitchRad: 0.05
    }
  },
  sprint_shoot: {
    key: 'sprint_shoot',
    file: 'sprint.glb',
    url: `${MESH2MOTION_BASE_URL}/sprint.glb`,
    loop: true,
    speed: 1.12,
    stripHorizontalRootMotion: true,
    syncGroup: 'sprint',
    composite: {
      kind: 'layered_upper',
      lowerClipId: 'sprint',
      upperClipId: 'rifle_aim_fire',
      spineBlendWeight: 0.64,
      upperPitchRad: 0.09
    }
  },
  jump_shoot: {
    key: 'jump_shoot',
    file: 'jump-running.glb',
    url: `${MESH2MOTION_BASE_URL}/jump-running.glb`,
    loop: true,
    speed: 1.15,
    stripHorizontalRootMotion: true,
    syncGroup: 'jump',
    composite: {
      kind: 'layered_upper',
      lowerClipId: 'jump_running',
      upperClipId: 'rifle_aim_fire',
      spineBlendWeight: 0.65,
      upperPitchRad: 0.04
    }
  },
  slide_shoot: {
    key: 'slide_shoot',
    file: 'slide.glb',
    url: `${MESH2MOTION_BASE_URL}/slide.glb`,
    loop: true,
    speed: 1.25,
    stripHorizontalRootMotion: true,
    syncGroup: 'slide_hold',
    composite: {
      kind: 'layered_upper',
      lowerClipId: 'slide_hold',
      upperClipId: 'rifle_aim_fire',
      spineBlendWeight: 0.34,
      upperPitchRad: -0.2
    }
  },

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

interface IndexedClipTracks {
  duration: number;
  hipsPosTrack: THREE.VectorKeyframeTrack | null;
  quatByBone: Map<string, THREE.QuaternionKeyframeTrack>;
}

function indexClipTracks(clip: THREE.AnimationClip, hipsBoneName?: string | null): IndexedClipTracks {
  let hipsPosTrack: THREE.VectorKeyframeTrack | null = null;
  const quatByBone = new Map<string, THREE.QuaternionKeyframeTrack>();
  for (const track of clip.tracks) {
    const dotIdx = track.name.lastIndexOf('.');
    if (dotIdx < 0) continue;
    const boneName = track.name.slice(0, dotIdx);
    const prop = track.name.slice(dotIdx + 1);
    if (prop === 'quaternion' && track instanceof THREE.QuaternionKeyframeTrack) {
      quatByBone.set(boneName, track);
    } else if (prop === 'position' && track instanceof THREE.VectorKeyframeTrack) {
      if (!hipsBoneName || boneName === hipsBoneName) {
        hipsPosTrack = track;
      }
    }
  }
  return { duration: Math.max(0.01, clip.duration), hipsPosTrack, quatByBone };
}

function findBracket(times: ArrayLike<number>, t: number): { i0: number; i1: number; alpha: number } {
  const n = times.length;
  if (n <= 1) return { i0: 0, i1: 0, alpha: 0 };
  if (t <= times[0]) return { i0: 0, i1: 0, alpha: 0 };
  if (t >= times[n - 1]) return { i0: n - 1, i1: n - 1, alpha: 0 };
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (times[mid] <= t) lo = mid;
    else hi = mid;
  }
  const span = times[hi] - times[lo];
  const alpha = span > 1e-6 ? (t - times[lo]) / span : 0;
  return { i0: lo, i1: hi, alpha };
}

const _tmpQA = new THREE.Quaternion();
const _tmpQB = new THREE.Quaternion();
const _tmpVA = new THREE.Vector3();
const _tmpVB = new THREE.Vector3();

function sampleQuatTrack(
  track: THREE.QuaternionKeyframeTrack,
  rawTime: number,
  loop: boolean,
  out: THREE.Quaternion
): THREE.Quaternion {
  const times = track.times;
  const vals = track.values;
  const dur = times.length > 0 ? times[times.length - 1] : 0;
  const t = dur > 1e-6 ? (loop ? ((rawTime % dur) + dur) % dur : Math.max(0, Math.min(dur, rawTime))) : 0;
  const { i0, i1, alpha } = findBracket(times, t);
  const o0 = i0 * 4;
  _tmpQA.set(vals[o0], vals[o0 + 1], vals[o0 + 2], vals[o0 + 3]);
  if (i0 === i1 || alpha <= 1e-5) return out.copy(_tmpQA).normalize();
  const o1 = i1 * 4;
  _tmpQB.set(vals[o1], vals[o1 + 1], vals[o1 + 2], vals[o1 + 3]);
  if (_tmpQA.dot(_tmpQB) < 0) _tmpQB.set(-_tmpQB.x, -_tmpQB.y, -_tmpQB.z, -_tmpQB.w);
  return out.copy(_tmpQA).slerp(_tmpQB, alpha).normalize();
}

function sampleVec3Track(
  track: THREE.VectorKeyframeTrack,
  rawTime: number,
  loop: boolean,
  out: THREE.Vector3
): THREE.Vector3 {
  const times = track.times;
  const vals = track.values;
  const dur = times.length > 0 ? times[times.length - 1] : 0;
  const t = dur > 1e-6 ? (loop ? ((rawTime % dur) + dur) % dur : Math.max(0, Math.min(dur, rawTime))) : 0;
  const { i0, i1, alpha } = findBracket(times, t);
  const o0 = i0 * 3;
  _tmpVA.set(vals[o0], vals[o0 + 1], vals[o0 + 2]);
  if (i0 === i1 || alpha <= 1e-5) return out.copy(_tmpVA);
  const o1 = i1 * 3;
  _tmpVB.set(vals[o1], vals[o1 + 1], vals[o1 + 2]);
  return out.lerpVectors(_tmpVA, _tmpVB, alpha);
}

function evaluateClipWorldQuats(
  indexed: IndexedClipTracks,
  sortedBones: THREE.Object3D[],
  snapshot: TargetRigRestSnapshot,
  timeSec: number,
  loop: boolean,
  outMap: Map<THREE.Object3D, THREE.Quaternion>
): void {
  outMap.clear();
  const tmpLocal = new THREE.Quaternion();
  for (const tb of sortedBones) {
    const parentWQ =
      (tb.parent && outMap.get(tb.parent)) ??
      snapshot.targetRestParentWorldQuats.get(tb);
    const track = indexed.quatByBone.get(tb.name);
    if (track) {
      sampleQuatTrack(track, timeSec, loop, tmpLocal);
    } else {
      tmpLocal.copy(snapshot.targetRestLocalQuats.get(tb) ?? tb.quaternion);
    }
    const wq = parentWQ ? parentWQ.clone().multiply(tmpLocal).normalize() : tmpLocal.clone().normalize();
    outMap.set(tb, wq);
  }
}

function classifyUpperBodyMask(boneName: string): 'lower' | 'lower_spine' | 'upper' {
  const k = normalizeBoneLookupKey(boneName);
  if (k === 'spine' || k === 'spine01' || k === 'defspine' || k === 'lowerback' || k === 'torso') {
    return 'lower_spine';
  }
  if (
    k === 'spine1' ||
    k === 'spine02' ||
    k === 'spine2' ||
    k === 'spine03' ||
    k === 'chest' ||
    k === 'upperchest' ||
    k.startsWith('defspine00') ||
    k.startsWith('neck') ||
    k.startsWith('head') ||
    k.includes('shoulder') ||
    k.includes('clavicle') ||
    k.includes('arm') ||
    k.includes('hand') ||
    k.includes('wrist') ||
    k.includes('thumb') ||
    k.includes('index') ||
    k.includes('middle') ||
    k.includes('ring') ||
    k.includes('pinky') ||
    k.includes('little')
  ) {
    return 'upper';
  }
  return 'lower';
}

function smoothstep01(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / Math.max(1e-6, edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * World-space upper/lower body animation compositor.
 * Preserves 100% lower-body locomotion (hips + legs + feet from `lowerClip`) while locking the
 * upper torso, head, and arms in world space to `upperClip` (e.g. `rifle_aim_fire`) so characters
 * can run, sprint, walk, jump, or slide AND shoot simultaneously without skating or torso wobble.
 */
export function composeLayeredMesh2MotionClip(
  lowerClip: THREE.AnimationClip,
  upperClip: THREE.AnimationClip,
  snapshot: TargetRigRestSnapshot,
  options: {
    clipName: string;
    spineBlendWeight?: number;
    upperPitchRad?: number;
    loop?: boolean;
  }
): THREE.AnimationClip {
  const sortedBones = [...snapshot.targetBones].sort(
    (a, b) => getNodeDepth(a, snapshot.targetRoot) - getNodeDepth(b, snapshot.targetRoot)
  );
  const hipsName = snapshot.targetHipsBone?.name ?? null;
  const lowerIdx = indexClipTracks(lowerClip, hipsName);
  const upperIdx = indexClipTracks(upperClip, hipsName);
  const trackedBones = sortedBones.filter((tb) => lowerIdx.quatByBone.has(tb.name) || upperIdx.quatByBone.has(tb.name));

  const duration = Math.max(0.05, lowerIdx.duration);
  const numFrames = Math.max(20, Math.min(48, Math.round(duration * 30) + 1));
  const times = new Float32Array(numFrames);
  const quatBuffers = new Map<THREE.Object3D, Float32Array>();
  const prevLocal = new Map<THREE.Object3D, THREE.Quaternion>();
  for (const tb of trackedBones) {
    quatBuffers.set(tb, new Float32Array(numFrames * 4));
  }
  const hipsPosBuf = snapshot.targetHipsBone && lowerIdx.hipsPosTrack ? new Float32Array(numFrames * 3) : null;

  const spineW = options.spineBlendWeight ?? 0.62;
  const qPitch =
    options.upperPitchRad && Math.abs(options.upperPitchRad) > 1e-4
      ? new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), options.upperPitchRad)
      : null;

  const lowerWQ = new Map<THREE.Object3D, THREE.Quaternion>();
  const upperWQ = new Map<THREE.Object3D, THREE.Quaternion>();
  const finalWQ = new Map<THREE.Object3D, THREE.Quaternion>();
  const tmpDesired = new THREE.Quaternion();
  const tmpParentInv = new THREE.Quaternion();
  const tmpLocal = new THREE.Quaternion();
  const tmpPos = new THREE.Vector3();
  const isLoop = options.loop ?? true;

  for (let f = 0; f < numFrames; f++) {
    const u = f / (numFrames - 1);
    const t = u * duration;
    times[f] = t;
    const sampleU = isLoop && f === numFrames - 1 ? 0 : u;
    const tLower = sampleU * lowerIdx.duration;
    const tUpper = sampleU * upperIdx.duration;

    evaluateClipWorldQuats(lowerIdx, sortedBones, snapshot, tLower, true, lowerWQ);
    evaluateClipWorldQuats(upperIdx, sortedBones, snapshot, tUpper, true, upperWQ);
    finalWQ.clear();

    for (const tb of sortedBones) {
      const lq = lowerWQ.get(tb)!;
      const uq = upperWQ.get(tb)!;
      const role = classifyUpperBodyMask(tb.name);

      if (role === 'lower') {
        tmpDesired.copy(lq);
      } else if (role === 'lower_spine') {
        tmpDesired.copy(uq);
        if (qPitch) tmpDesired.premultiply(qPitch).normalize();
        if (lq.dot(tmpDesired) < 0) tmpDesired.set(-tmpDesired.x, -tmpDesired.y, -tmpDesired.z, -tmpDesired.w);
        tmpDesired.copy(lq).slerp(tmpDesired, spineW).normalize();
      } else {
        tmpDesired.copy(uq);
        if (qPitch) tmpDesired.premultiply(qPitch).normalize();
      }

      const parentWQ =
        (tb.parent && finalWQ.get(tb.parent)) ??
        snapshot.targetRestParentWorldQuats.get(tb);
      if (parentWQ) {
        tmpParentInv.copy(parentWQ).invert();
        tmpLocal.copy(tmpParentInv).multiply(tmpDesired).normalize();
      } else {
        tmpLocal.copy(tmpDesired).normalize();
      }

      const buf = quatBuffers.get(tb);
      if (buf) {
        const prev = prevLocal.get(tb);
        if (prev && prev.dot(tmpLocal) < 0) {
          tmpLocal.set(-tmpLocal.x, -tmpLocal.y, -tmpLocal.z, -tmpLocal.w);
        }
        if (!prev) prevLocal.set(tb, tmpLocal.clone());
        else prev.copy(tmpLocal);

        const o = f * 4;
        buf[o] = tmpLocal.x;
        buf[o + 1] = tmpLocal.y;
        buf[o + 2] = tmpLocal.z;
        buf[o + 3] = tmpLocal.w;
      }

      finalWQ.set(tb, tmpDesired.clone());
    }

    if (hipsPosBuf && lowerIdx.hipsPosTrack) {
      sampleVec3Track(lowerIdx.hipsPosTrack, tLower, true, tmpPos);
      const o = f * 3;
      hipsPosBuf[o] = tmpPos.x;
      hipsPosBuf[o + 1] = tmpPos.y;
      hipsPosBuf[o + 2] = tmpPos.z;
    }
  }

  const tracks: THREE.KeyframeTrack[] = [];
  if (snapshot.targetHipsBone && hipsPosBuf) {
    tracks.push(new THREE.VectorKeyframeTrack(`${snapshot.targetHipsBone.name}.position`, times, hipsPosBuf));
  }
  for (const tb of trackedBones) {
    tracks.push(new THREE.QuaternionKeyframeTrack(`${tb.name}.quaternion`, times, quatBuffers.get(tb)!));
  }
  return new THREE.AnimationClip(options.clipName, duration, tracks);
}

/**
 * Biomechanical fluid slide synthesizer bridging Walk/Run -> Crouch Dip -> Low Tactical Slide -> Push-Up Recovery.
 * Prevents the jarring upright-to-flat snap by routing center-of-gravity and knee flexion cleanly through
 * an athletic crouch-walk waypoint before settling into `slide_hold` and rising smoothly back into stride.
 */
export function composeFluidSlideClip(
  approachClip: THREE.AnimationClip,
  crouchClip: THREE.AnimationClip,
  slideClip: THREE.AnimationClip,
  snapshot: TargetRigRestSnapshot,
  options: {
    clipName: string;
    mode: 'enter' | 'exit' | 'run_cycle' | 'walk_cycle';
    durationSec: number;
  }
): THREE.AnimationClip {
  const sortedBones = [...snapshot.targetBones].sort(
    (a, b) => getNodeDepth(a, snapshot.targetRoot) - getNodeDepth(b, snapshot.targetRoot)
  );
  const hipsName = snapshot.targetHipsBone?.name ?? null;
  const approachIdx = indexClipTracks(approachClip, hipsName);
  const crouchIdx = indexClipTracks(crouchClip, hipsName);
  const slideIdx = indexClipTracks(slideClip, hipsName);
  const trackedBones = sortedBones.filter(
    (tb) =>
      approachIdx.quatByBone.has(tb.name) ||
      crouchIdx.quatByBone.has(tb.name) ||
      slideIdx.quatByBone.has(tb.name)
  );

  const duration = Math.max(0.15, options.durationSec);
  const isCycle = options.mode === 'run_cycle' || options.mode === 'walk_cycle';
  const numFrames = isCycle ? 69 : 18;
  const times = new Float32Array(numFrames);
  const quatBuffers = new Map<THREE.Object3D, Float32Array>();
  const prevLocal = new Map<THREE.Object3D, THREE.Quaternion>();
  for (const tb of trackedBones) {
    quatBuffers.set(tb, new Float32Array(numFrames * 4));
  }
  const hasHipsPos = Boolean(
    snapshot.targetHipsBone && (approachIdx.hipsPosTrack || crouchIdx.hipsPosTrack || slideIdx.hipsPosTrack)
  );
  const hipsPosBuf = hasHipsPos ? new Float32Array(numFrames * 3) : null;

  const wqApproach = new Map<THREE.Object3D, THREE.Quaternion>();
  const wqCrouch = new Map<THREE.Object3D, THREE.Quaternion>();
  const wqSlide = new Map<THREE.Object3D, THREE.Quaternion>();
  const finalWQ = new Map<THREE.Object3D, THREE.Quaternion>();

  const tmpDesired = new THREE.Quaternion();
  const tmpParentInv = new THREE.Quaternion();
  const tmpLocal = new THREE.Quaternion();
  const tmpPosA = new THREE.Vector3();
  const tmpPosC = new THREE.Vector3();
  const tmpPosS = new THREE.Vector3();
  const restHipsLocal =
    (snapshot.targetHipsBone && snapshot.targetRestLocalPositions.get(snapshot.targetHipsBone)) ??
    new THREE.Vector3();

  const blendThreeQuats = (
    qA: THREE.Quaternion,
    wA: number,
    qC: THREE.Quaternion,
    wC: number,
    qS: THREE.Quaternion,
    wS: number,
    out: THREE.Quaternion
  ): THREE.Quaternion => {
    // Align all 3 quaternions into the hemisphere of the dominant contributor
    const ref = wS >= wA && wS >= wC ? qS : wA >= wC ? qA : qC;
    const sA = ref.dot(qA) < 0 ? -wA : wA;
    const sC = ref.dot(qC) < 0 ? -wC : wC;
    const sS = ref.dot(qS) < 0 ? -wS : wS;
    const x = qA.x * sA + qC.x * sC + qS.x * sS;
    const y = qA.y * sA + qC.y * sC + qS.y * sS;
    const z = qA.z * sA + qC.z * sC + qS.z * sS;
    const w = qA.w * sA + qC.w * sC + qS.w * sS;
    const len = Math.hypot(x, y, z, w);
    if (len < 1e-6) return out.copy(ref);
    return out.set(x / len, y / len, z / len, w / len);
  };

  for (let f = 0; f < numFrames; f++) {
    const u = f / (numFrames - 1);
    const t = u * duration;
    times[f] = t;

    let wA = 0;
    let wC = 0;
    let wS = 0;
    let tA = 0;
    let tC = 0;
    let tS = 0;

    if (options.mode === 'enter') {
      // Staggered athletic stride-to-slide drop-in: lead foot shoots forward while trail knee tucks smoothly
      const sSlide = smoothstep01(0.12, 0.94, u);
      const sCrouch = Math.sin(u * Math.PI) * 0.38 * (1 - smoothstep01(0.56, 0.94, u));
      const sApp = Math.max(0, 1 - sSlide - sCrouch);
      const sum = Math.max(1e-6, sApp + sCrouch + sSlide);
      wA = sApp / sum;
      wC = sCrouch / sum;
      wS = sSlide / sum;
      tA = (0.12 + u * 0.48) * approachIdx.duration;
      tC = (0.04 + u * 0.3) * crouchIdx.duration;
      tS = 0;
    } else if (options.mode === 'exit') {
      // Smooth push-up recovery driving through crouch power-stance cleanly back into running stride
      const sApp = smoothstep01(0.18, 0.96, u);
      const sCrouch = Math.sin(u * Math.PI) * 0.54 * (1 - smoothstep01(0.66, 0.96, u));
      const sSlide = Math.max(0, 1 - sApp - sCrouch);
      const sum = Math.max(1e-6, sApp + sCrouch + sSlide);
      wA = sApp / sum;
      wC = sCrouch / sum;
      wS = sSlide / sum;
      tS = 0;
      tC = (0.42 + u * 0.38) * crouchIdx.duration;
      tA = (0.35 + u * 0.55) * approachIdx.duration;
    } else {
      // Complete seamless Studio cycle: Walk/Run -> Staggered Stride Drop-In -> Low Slide -> Push-Up Recovery -> Walk/Run
      const uWrap = f === numFrames - 1 ? 0 : u;
      if (uWrap < 0.28) {
        wA = 1;
        tA = (uWrap / 0.28) * approachIdx.duration;
      } else if (uWrap < 0.46) {
        const e = (uWrap - 0.28) / 0.18;
        const sSlide = smoothstep01(0.12, 0.94, e);
        const sCrouch = Math.sin(e * Math.PI) * 0.38 * (1 - smoothstep01(0.56, 0.94, e));
        const sApp = Math.max(0, 1 - sSlide - sCrouch);
        const sum = Math.max(1e-6, sApp + sCrouch + sSlide);
        wA = sApp / sum;
        wC = sCrouch / sum;
        wS = sSlide / sum;
        tA = (0.12 + e * 0.44) * approachIdx.duration;
        tC = (0.04 + e * 0.3) * crouchIdx.duration;
        tS = 0;
      } else if (uWrap < 0.72) {
        const e = (uWrap - 0.46) / 0.26;
        wS = 1;
        tS = e * slideIdx.duration * 0.55;
      } else if (uWrap < 0.9) {
        const e = (uWrap - 0.72) / 0.18;
        const sApp = smoothstep01(0.16, 0.96, e);
        const sCrouch = Math.sin(e * Math.PI) * 0.58 * (1 - smoothstep01(0.66, 0.96, e));
        const sSlide = Math.max(0, 1 - sApp - sCrouch);
        const sum = Math.max(1e-6, sApp + sCrouch + sSlide);
        wA = sApp / sum;
        wC = sCrouch / sum;
        wS = sSlide / sum;
        tS = 0.55 * slideIdx.duration;
        tC = (0.42 + e * 0.38) * crouchIdx.duration;
        tA = (0.55 + e * 0.22) * approachIdx.duration;
      } else {
        const e = (uWrap - 0.9) / 0.1;
        wA = 1;
        tA = (0.77 + e * 0.23) * approachIdx.duration;
      }
    }

    evaluateClipWorldQuats(approachIdx, sortedBones, snapshot, tA, true, wqApproach);
    evaluateClipWorldQuats(crouchIdx, sortedBones, snapshot, tC, true, wqCrouch);
    evaluateClipWorldQuats(slideIdx, sortedBones, snapshot, tS, true, wqSlide);
    finalWQ.clear();

    for (const tb of sortedBones) {
      blendThreeQuats(wqApproach.get(tb)!, wA, wqCrouch.get(tb)!, wC, wqSlide.get(tb)!, wS, tmpDesired);

      const parentWQ =
        (tb.parent && finalWQ.get(tb.parent)) ??
        snapshot.targetRestParentWorldQuats.get(tb);
      if (parentWQ) {
        tmpParentInv.copy(parentWQ).invert();
        tmpLocal.copy(tmpParentInv).multiply(tmpDesired).normalize();
      } else {
        tmpLocal.copy(tmpDesired).normalize();
      }

      const buf = quatBuffers.get(tb);
      if (buf) {
        const prev = prevLocal.get(tb);
        if (prev && prev.dot(tmpLocal) < 0) {
          tmpLocal.set(-tmpLocal.x, -tmpLocal.y, -tmpLocal.z, -tmpLocal.w);
        }
        if (!prev) prevLocal.set(tb, tmpLocal.clone());
        else prev.copy(tmpLocal);

        const o = f * 4;
        buf[o] = tmpLocal.x;
        buf[o + 1] = tmpLocal.y;
        buf[o + 2] = tmpLocal.z;
        buf[o + 3] = tmpLocal.w;
      }
      finalWQ.set(tb, tmpDesired.clone());
    }

    if (hipsPosBuf) {
      if (approachIdx.hipsPosTrack) sampleVec3Track(approachIdx.hipsPosTrack, tA, true, tmpPosA);
      else tmpPosA.copy(restHipsLocal);
      if (crouchIdx.hipsPosTrack) sampleVec3Track(crouchIdx.hipsPosTrack, tC, true, tmpPosC);
      else tmpPosC.copy(restHipsLocal);
      if (slideIdx.hipsPosTrack) sampleVec3Track(slideIdx.hipsPosTrack, tS, true, tmpPosS);
      else tmpPosS.copy(restHipsLocal);

      const o = f * 3;
      hipsPosBuf[o] = tmpPosA.x * wA + tmpPosC.x * wC + tmpPosS.x * wS;
      hipsPosBuf[o + 1] = tmpPosA.y * wA + tmpPosC.y * wC + tmpPosS.y * wS;
      hipsPosBuf[o + 2] = tmpPosA.z * wA + tmpPosC.z * wC + tmpPosS.z * wS;
    }
  }

  const tracks: THREE.KeyframeTrack[] = [];
  if (snapshot.targetHipsBone && hipsPosBuf) {
    tracks.push(new THREE.VectorKeyframeTrack(`${snapshot.targetHipsBone.name}.position`, times, hipsPosBuf));
  }
  for (const tb of trackedBones) {
    tracks.push(new THREE.QuaternionKeyframeTrack(`${tb.name}.quaternion`, times, quatBuffers.get(tb)!));
  }
  return new THREE.AnimationClip(options.clipName, duration, tracks);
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

export function getMesh2MotionClipKey(meta: Mesh2MotionClipMeta): string {
  return meta.key ?? meta.file;
}

export function resolveMesh2MotionClipMeta(clipId: string): Mesh2MotionClipMeta {
  const exact = MESH2MOTION_CLIP_REGISTRY[clipId];
  if (exact) return exact;

  const lower = clipId.toLowerCase();
  const wantsShoot = lower.includes('shoot') || lower.includes('fire') || lower.includes('rifle');
  if (wantsShoot) {
    if (lower.includes('sprint')) return MESH2MOTION_CLIP_REGISTRY.sprint_shoot;
    if (lower.includes('run') || lower.includes('jog')) return MESH2MOTION_CLIP_REGISTRY.run_shoot;
    if (lower.includes('walk')) return MESH2MOTION_CLIP_REGISTRY.walk_shoot;
    if (lower.includes('jump')) return MESH2MOTION_CLIP_REGISTRY.jump_shoot;
    if (lower.includes('slide')) return MESH2MOTION_CLIP_REGISTRY.slide_shoot;
    return MESH2MOTION_CLIP_REGISTRY.rifle_aim_fire;
  }
  if (lower.includes('slide_enter')) return MESH2MOTION_CLIP_REGISTRY.slide_enter;
  if (lower.includes('slide_exit')) return MESH2MOTION_CLIP_REGISTRY.slide_exit;
  if (lower.includes('slide_hold')) return MESH2MOTION_CLIP_REGISTRY.slide_hold;
  if (lower.includes('walk') && lower.includes('slide')) return MESH2MOTION_CLIP_REGISTRY.walk_to_slide;
  if (lower.includes('slide')) return MESH2MOTION_CLIP_REGISTRY.slide;
  if (lower.includes('sprint')) return MESH2MOTION_CLIP_REGISTRY.sprint;
  if (lower.includes('run')) return MESH2MOTION_CLIP_REGISTRY.run;
  if (lower.includes('jog')) return MESH2MOTION_CLIP_REGISTRY.jog;
  if (lower.includes('walk')) return MESH2MOTION_CLIP_REGISTRY.walk;
  if (lower.includes('roll')) return MESH2MOTION_CLIP_REGISTRY.roll;
  if (lower.includes('jump')) return MESH2MOTION_CLIP_REGISTRY.jump_running;
  if (lower.includes('fall')) return MESH2MOTION_CLIP_REGISTRY.long_fall;
  if (lower.includes('climb') || lower.includes('ledge')) return MESH2MOTION_CLIP_REGISTRY.ledge_climb_up;
  if (lower.includes('crouch')) return MESH2MOTION_CLIP_REGISTRY.crouch_idle;
  if (lower.includes('crawl') || lower.includes('prone')) return MESH2MOTION_CLIP_REGISTRY.crawl_fwd;
  if (lower.includes('sword') || lower.includes('slash') || lower.includes('attack')) return MESH2MOTION_CLIP_REGISTRY.sword_slash_r;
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
 * Fetches (cached) and retargets a Mesh2Motion CC0 animation clip (including synthesized layered
 * run-and-shoot and biomechanical fluid slide transitions) for a target rig snapshot.
 * Retargeted clips are cached per `(snapshot.signature, clipKey)` so switching clips is < 1ms!
 */
export async function loadAndRetargetMesh2MotionClip(
  clipId: string,
  snapshot: TargetRigRestSnapshot
): Promise<{ clip: THREE.AnimationClip; meta: Mesh2MotionClipMeta } | null> {
  const meta = resolveMesh2MotionClipMeta(clipId);
  const clipKey = getMesh2MotionClipKey(meta);
  const cacheKey = `${snapshot.signature}::${clipKey}`;
  const cached = retargetedClipCache.get(cacheKey);
  if (cached) {
    return { clip: cached, meta };
  }

  if (meta.composite?.kind === 'layered_upper') {
    const spec = meta.composite;
    const [lower, upper] = await Promise.all([
      loadAndRetargetMesh2MotionClip(spec.lowerClipId, snapshot),
      loadAndRetargetMesh2MotionClip(spec.upperClipId, snapshot)
    ]);
    if (!lower || !upper) return lower ?? upper ?? null;
    const composed = composeLayeredMesh2MotionClip(lower.clip, upper.clip, snapshot, {
      clipName: `m2m_${clipKey}`,
      spineBlendWeight: spec.spineBlendWeight,
      upperPitchRad: spec.upperPitchRad,
      loop: meta.loop
    });
    retargetedClipCache.set(cacheKey, composed);
    return { clip: composed, meta };
  }

  if (meta.composite?.kind === 'fluid_slide') {
    const spec = meta.composite;
    const [approach, crouch, slide] = await Promise.all([
      loadAndRetargetMesh2MotionClip(spec.approachClipId, snapshot),
      loadAndRetargetMesh2MotionClip(spec.crouchClipId, snapshot),
      loadAndRetargetMesh2MotionClip(spec.slideClipId, snapshot)
    ]);
    if (!approach || !crouch || !slide) return slide ?? null;
    const composed = composeFluidSlideClip(approach.clip, crouch.clip, slide.clip, snapshot, {
      clipName: `m2m_${clipKey}`,
      mode: spec.mode,
      durationSec: spec.durationSec
    });
    retargetedClipCache.set(cacheKey, composed);
    return { clip: composed, meta };
  }

  const src = await fetchMesh2MotionSource(meta.url);
  if (!src) return null;

  const result = retargetMesh2MotionClipFromSnapshot(src.scene, src.clip, snapshot, {
    clipName: `m2m_${clipKey}`,
    stripHorizontalRootMotion: meta.stripHorizontalRootMotion ?? true
  });
  if (result.mappedBoneCount < 8) {
    return null;
  }

  retargetedClipCache.set(cacheKey, result.clip);
  return { clip: result.clip, meta };
}
