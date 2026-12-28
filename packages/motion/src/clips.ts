import type { ClipVariant, RigFamily } from '@modelscaper/schema';
import type { QuadrupedRigHandle, RiggedCharacterHandle } from '@modelscaper/core';

export type ClipGroup =
  | 'ground_movement'
  | 'low_movement'
  | 'jumping'
  | 'ledge'
  | 'ladder'
  | 'sword'
  | 'bow'
  | 'rifle'
  | 'crawling_armed'
  | 'hits'
  | 'death'
  | 'combat_lab'
  | 'general'
  | 'quadruped';

export interface ClipEventMarker {
  timeNorm: number;
  type: 'footstep_l' | 'footstep_r' | 'hit_start' | 'hit_end' | 'projectile_release' | 'sound';
  label: string;
}

export interface ClipDefinition {
  id: string;
  name: string;
  group: ClipGroup;
  family: RigFamily;
  durationSec: number;
  loop: boolean;
  tags: string[];
  requiredGear?: 'sword' | 'greatsword' | 'bow' | 'rifle' | 'staff';
  cancelWindowNorm?: [number, number];
  events: ClipEventMarker[];
  source: string;
  license: string;
}

export const PHASE1_HUMANOID_CLIPS: ClipDefinition[] = [
  // Ground movement
  { id: 'idle', name: 'Idle Breathing', group: 'ground_movement', family: 'biped_plantigrade', durationSec: 2.4, loop: true, tags: ['locomotion', 'idle'], events: [], source: 'ModelScaper Procedural', license: 'MIT' },
  { id: 'walk', name: 'Walk Forward', group: 'ground_movement', family: 'biped_plantigrade', durationSec: 1.05, loop: true, tags: ['locomotion', 'walk'], events: [{ timeNorm: 0.25, type: 'footstep_l', label: 'Left Foot' }, { timeNorm: 0.75, type: 'footstep_r', label: 'Right Foot' }], source: 'ModelScaper Procedural', license: 'MIT' },
  { id: 'jog', name: 'Jog Forward', group: 'ground_movement', family: 'biped_plantigrade', durationSec: 0.78, loop: true, tags: ['locomotion', 'jog'], events: [{ timeNorm: 0.25, type: 'footstep_l', label: 'Left Foot' }, { timeNorm: 0.75, type: 'footstep_r', label: 'Right Foot' }], source: 'ModelScaper Procedural', license: 'MIT' },
  { id: 'run', name: 'Run Forward', group: 'ground_movement', family: 'biped_plantigrade', durationSec: 0.64, loop: true, tags: ['locomotion', 'run'], events: [{ timeNorm: 0.22, type: 'footstep_l', label: 'Left Foot' }, { timeNorm: 0.72, type: 'footstep_r', label: 'Right Foot' }], source: 'ModelScaper Procedural', license: 'MIT' },
  { id: 'sprint', name: 'Sprint Full Speed', group: 'ground_movement', family: 'biped_plantigrade', durationSec: 0.5, loop: true, tags: ['locomotion', 'sprint'], events: [{ timeNorm: 0.2, type: 'footstep_l', label: 'Left Foot' }, { timeNorm: 0.7, type: 'footstep_r', label: 'Right Foot' }], source: 'ModelScaper Procedural', license: 'MIT' },
  { id: 'walk_back', name: 'Walk Backwards', group: 'ground_movement', family: 'biped_plantigrade', durationSec: 1.1, loop: true, tags: ['locomotion', 'back'], events: [], source: 'ModelScaper Procedural', license: 'MIT' },
  { id: 'strafe_l', name: 'Strafe Left', group: 'ground_movement', family: 'biped_plantigrade', durationSec: 0.75, loop: true, tags: ['locomotion', 'strafe'], events: [], source: 'ModelScaper Procedural', license: 'MIT' },
  { id: 'strafe_r', name: 'Strafe Right', group: 'ground_movement', family: 'biped_plantigrade', durationSec: 0.75, loop: true, tags: ['locomotion', 'strafe'], events: [], source: 'ModelScaper Procedural', license: 'MIT' },
  { id: 'pivot_180', name: 'Pivot Turn 180', group: 'ground_movement', family: 'biped_plantigrade', durationSec: 0.65, loop: true, tags: ['locomotion', 'turn'], events: [], source: 'ModelScaper Procedural', license: 'MIT' },
  // Low movement
  { id: 'crouch_idle', name: 'Crouch Idle', group: 'low_movement', family: 'biped_plantigrade', durationSec: 2.0, loop: true, tags: ['low', 'crouch'], events: [], source: 'ModelScaper Procedural', license: 'MIT' },
  { id: 'crouch_walk', name: 'Crouch Walk', group: 'low_movement', family: 'biped_plantigrade', durationSec: 1.0, loop: true, tags: ['low', 'crouch'], events: [], source: 'ModelScaper Procedural', license: 'MIT' },
  { id: 'prone_idle', name: 'Prone Idle', group: 'low_movement', family: 'biped_plantigrade', durationSec: 2.0, loop: true, tags: ['low', 'prone'], events: [], source: 'ModelScaper Procedural', license: 'MIT' },
  { id: 'crawl_fwd', name: 'Crawl Forward', group: 'low_movement', family: 'biped_plantigrade', durationSec: 1.15, loop: true, tags: ['low', 'crawl'], events: [], source: 'ModelScaper Procedural', license: 'MIT' },
  { id: 'roll', name: 'Dodge Roll', group: 'low_movement', family: 'biped_plantigrade', durationSec: 0.75, loop: true, tags: ['low', 'dodge'], events: [], source: 'ModelScaper Procedural', license: 'MIT' },
  { id: 'slide', name: 'Tactical Slide (Fluid Run → Slide)', group: 'low_movement', family: 'biped_plantigrade', durationSec: 2.3, loop: true, tags: ['low', 'slide', 'transition', 'run'], events: [{ timeNorm: 0.34, type: 'sound', label: 'Slide Entry' }, { timeNorm: 0.78, type: 'footstep_r', label: 'Push-Up Recovery' }], source: 'ModelScaper Procedural', license: 'MIT' },
  { id: 'walk_to_slide', name: 'Walk to Slide (Fluid Transition)', group: 'low_movement', family: 'biped_plantigrade', durationSec: 2.55, loop: true, tags: ['low', 'slide', 'walk', 'transition'], events: [{ timeNorm: 0.34, type: 'sound', label: 'Slide Entry' }, { timeNorm: 0.78, type: 'footstep_r', label: 'Recovery Step' }], source: 'ModelScaper Procedural', license: 'MIT' },
  // Jumping
  { id: 'jump_standing', name: 'Standing Jump Cycle', group: 'jumping', family: 'biped_plantigrade', durationSec: 1.05, loop: true, tags: ['jump', 'air'], events: [{ timeNorm: 0.85, type: 'footstep_l', label: 'Land' }], source: 'ModelScaper Procedural', license: 'MIT' },
  { id: 'jump_running', name: 'Running Leap', group: 'jumping', family: 'biped_plantigrade', durationSec: 0.95, loop: true, tags: ['jump', 'run'], events: [], source: 'ModelScaper Procedural', license: 'MIT' },
  { id: 'long_fall', name: 'Long Air Fall', group: 'jumping', family: 'biped_plantigrade', durationSec: 0.85, loop: true, tags: ['jump', 'fall'], events: [], source: 'ModelScaper Procedural', license: 'MIT' },
  // Ledge
  { id: 'ledge_hang', name: 'Ledge Hang & Shimmy', group: 'ledge', family: 'biped_plantigrade', durationSec: 1.4, loop: true, tags: ['ledge', 'climb'], events: [], source: 'ModelScaper Procedural', license: 'MIT' },
  { id: 'ledge_climb_up', name: 'Ledge Climb Up', group: 'ledge', family: 'biped_plantigrade', durationSec: 1.2, loop: true, tags: ['ledge', 'climb'], events: [], source: 'ModelScaper Procedural', license: 'MIT' },
  // Ladder
  { id: 'ladder_climb_up', name: 'Ladder Climb Up', group: 'ladder', family: 'biped_plantigrade', durationSec: 1.1, loop: true, tags: ['ladder', 'climb'], events: [], source: 'ModelScaper Procedural', license: 'MIT' },
  { id: 'ladder_slide_down', name: 'Ladder Slide Down', group: 'ladder', family: 'biped_plantigrade', durationSec: 0.85, loop: true, tags: ['ladder'], events: [], source: 'ModelScaper Procedural', license: 'MIT' },
  // Sword
  { id: 'sword_slash_r', name: 'Sword Slash Right', group: 'sword', family: 'biped_plantigrade', durationSec: 0.72, loop: true, tags: ['combat', 'sword'], requiredGear: 'sword', cancelWindowNorm: [0.65, 1.0], events: [{ timeNorm: 0.3, type: 'hit_start', label: 'Blade Active' }, { timeNorm: 0.58, type: 'hit_end', label: 'Blade End' }], source: 'ModelScaper Procedural', license: 'MIT' },
  { id: 'sword_overhead', name: 'Sword Overhead Cleave', group: 'sword', family: 'biped_plantigrade', durationSec: 0.88, loop: true, tags: ['combat', 'sword'], requiredGear: 'sword', cancelWindowNorm: [0.7, 1.0], events: [{ timeNorm: 0.35, type: 'hit_start', label: 'Cleave Hit' }, { timeNorm: 0.62, type: 'hit_end', label: 'Recovery' }], source: 'ModelScaper Procedural', license: 'MIT' },
  { id: 'sword_combo_3', name: 'Sword 3-Hit Combo', group: 'sword', family: 'biped_plantigrade', durationSec: 1.85, loop: true, tags: ['combat', 'combo'], requiredGear: 'sword', events: [{ timeNorm: 0.2, type: 'hit_start', label: 'Hit 1' }, { timeNorm: 0.5, type: 'hit_start', label: 'Hit 2' }, { timeNorm: 0.8, type: 'hit_start', label: 'Hit 3' }], source: 'ModelScaper Procedural', license: 'MIT' },
  { id: 'sword_block', name: 'Sword Guard & Parry', group: 'sword', family: 'biped_plantigrade', durationSec: 1.2, loop: true, tags: ['combat', 'block'], requiredGear: 'sword', events: [], source: 'ModelScaper Procedural', license: 'MIT' },
  // Bow
  { id: 'bow_draw_release', name: 'Bow Draw, Aim & Release', group: 'bow', family: 'biped_plantigrade', durationSec: 1.5, loop: true, tags: ['combat', 'bow', 'ranged'], requiredGear: 'bow', events: [{ timeNorm: 0.68, type: 'projectile_release', label: 'Arrow Release' }], source: 'ModelScaper Procedural', license: 'MIT' },
  // Rifle & Run-and-Gun
  { id: 'rifle_aim_fire', name: 'Rifle Aim & Recoil Fire', group: 'rifle', family: 'biped_plantigrade', durationSec: 1.1, loop: true, tags: ['combat', 'rifle', 'ranged', 'shoot'], requiredGear: 'rifle', events: [{ timeNorm: 0.35, type: 'projectile_release', label: 'Muzzle Flash' }], source: 'ModelScaper Procedural', license: 'MIT' },
  { id: 'run_shoot', name: 'Run & Shoot (Layered)', group: 'rifle', family: 'biped_plantigrade', durationSec: 0.83, loop: true, tags: ['combat', 'rifle', 'ranged', 'run', 'shoot'], requiredGear: 'rifle', events: [{ timeNorm: 0.22, type: 'footstep_l', label: 'Left Foot' }, { timeNorm: 0.35, type: 'projectile_release', label: 'Muzzle Flash' }, { timeNorm: 0.72, type: 'footstep_r', label: 'Right Foot' }], source: 'ModelScaper Layered', license: 'MIT' },
  { id: 'sprint_shoot', name: 'Sprint & Shoot (Layered)', group: 'rifle', family: 'biped_plantigrade', durationSec: 0.79, loop: true, tags: ['combat', 'rifle', 'ranged', 'sprint', 'shoot'], requiredGear: 'rifle', events: [{ timeNorm: 0.2, type: 'footstep_l', label: 'Left Foot' }, { timeNorm: 0.4, type: 'projectile_release', label: 'Muzzle Flash' }, { timeNorm: 0.7, type: 'footstep_r', label: 'Right Foot' }], source: 'ModelScaper Layered', license: 'MIT' },
  { id: 'walk_shoot', name: 'Walk & Shoot (Layered)', group: 'rifle', family: 'biped_plantigrade', durationSec: 1.05, loop: true, tags: ['combat', 'rifle', 'ranged', 'walk', 'shoot'], requiredGear: 'rifle', events: [{ timeNorm: 0.25, type: 'footstep_l', label: 'Left Foot' }, { timeNorm: 0.35, type: 'projectile_release', label: 'Muzzle Flash' }, { timeNorm: 0.75, type: 'footstep_r', label: 'Right Foot' }], source: 'ModelScaper Layered', license: 'MIT' },
  { id: 'jump_shoot', name: 'Jump & Shoot (Mid-Air)', group: 'rifle', family: 'biped_plantigrade', durationSec: 0.95, loop: true, tags: ['combat', 'rifle', 'ranged', 'jump', 'shoot'], requiredGear: 'rifle', events: [{ timeNorm: 0.35, type: 'projectile_release', label: 'Air Shot' }], source: 'ModelScaper Layered', license: 'MIT' },
  { id: 'slide_shoot', name: 'Slide & Shoot (Low Fire)', group: 'rifle', family: 'biped_plantigrade', durationSec: 1.0, loop: true, tags: ['combat', 'rifle', 'ranged', 'slide', 'shoot'], requiredGear: 'rifle', events: [{ timeNorm: 0.35, type: 'projectile_release', label: 'Slide Shot' }], source: 'ModelScaper Layered', license: 'MIT' },
  { id: 'rifle_reload', name: 'Rifle Magazine Reload', group: 'rifle', family: 'biped_plantigrade', durationSec: 1.65, loop: true, tags: ['combat', 'rifle'], requiredGear: 'rifle', events: [{ timeNorm: 0.5, type: 'sound', label: 'Mag Click' }], source: 'ModelScaper Procedural', license: 'MIT' },
  // Crawling armed
  { id: 'crawl_rifle_fire', name: 'Prone Crawl & Rifle Fire', group: 'crawling_armed', family: 'biped_plantigrade', durationSec: 1.4, loop: true, tags: ['crawl', 'rifle', 'armed'], requiredGear: 'rifle', events: [{ timeNorm: 0.65, type: 'projectile_release', label: 'Prone Shot' }], source: 'ModelScaper Procedural', license: 'MIT' },
  { id: 'crawl_sword', name: 'Armed Crawl (Sword)', group: 'crawling_armed', family: 'biped_plantigrade', durationSec: 1.25, loop: true, tags: ['crawl', 'sword'], requiredGear: 'sword', events: [], source: 'ModelScaper Procedural', license: 'MIT' },
  // Combat Lab extras
  { id: 'two_hand_heavy', name: 'Two-Hand Heavy Greatsword Sweep', group: 'combat_lab', family: 'biped_plantigrade', durationSec: 1.25, loop: true, tags: ['combat', 'two_hand'], requiredGear: 'greatsword', events: [{ timeNorm: 0.42, type: 'hit_start', label: 'Heavy Arc' }, { timeNorm: 0.72, type: 'hit_end', label: 'End Arc' }], source: 'ModelScaper Procedural', license: 'MIT' },
  { id: 'throw_overhand', name: 'Overhand Throw with Arc', group: 'combat_lab', family: 'biped_plantigrade', durationSec: 1.05, loop: true, tags: ['combat', 'throw'], events: [{ timeNorm: 0.48, type: 'projectile_release', label: 'Release Object' }], source: 'ModelScaper Procedural', license: 'MIT' },
  { id: 'spell_charged_cast', name: 'Charged Arcane Spell Cast', group: 'combat_lab', family: 'biped_plantigrade', durationSec: 1.9, loop: true, tags: ['combat', 'magic', 'spell'], requiredGear: 'staff', events: [{ timeNorm: 0.72, type: 'projectile_release', label: 'Spell Release' }], source: 'ModelScaper Procedural', license: 'MIT' },
  // Hits & Reactions
  { id: 'hit_front_heavy', name: 'Heavy Hit Front (Stagger)', group: 'hits', family: 'biped_plantigrade', durationSec: 0.85, loop: true, tags: ['hit', 'stagger'], events: [], source: 'ModelScaper Procedural', license: 'MIT' },
  { id: 'hit_shoulder_run', name: 'Shoulder Hit While Running', group: 'hits', family: 'biped_plantigrade', durationSec: 0.8, loop: true, tags: ['hit', 'active_ragdoll'], events: [], source: 'ModelScaper Procedural', license: 'MIT' },
  { id: 'stumble_recover', name: 'Trip Stumble & Recovery Step', group: 'hits', family: 'biped_plantigrade', durationSec: 1.1, loop: true, tags: ['hit', 'balance'], events: [], source: 'ModelScaper Procedural', license: 'MIT' },
  { id: 'knockdown_getup', name: 'Knockdown & Get Up (Front)', group: 'hits', family: 'biped_plantigrade', durationSec: 2.2, loop: true, tags: ['hit', 'getup'], events: [], source: 'ModelScaper Procedural', license: 'MIT' },
  // Death
  { id: 'death_backward', name: 'Death Collapse Backward', group: 'death', family: 'biped_plantigrade', durationSec: 1.5, loop: false, tags: ['death'], events: [], source: 'ModelScaper Procedural', license: 'MIT' },
  { id: 'death_ragdoll', name: 'Ragdoll Impact Collapse', group: 'death', family: 'biped_plantigrade', durationSec: 1.6, loop: false, tags: ['death', 'ragdoll'], events: [], source: 'ModelScaper Procedural', license: 'MIT' },
  // General
  { id: 'wave', name: 'Friendly Wave', group: 'general', family: 'biped_plantigrade', durationSec: 1.5, loop: true, tags: ['general', 'social'], events: [], source: 'ModelScaper Procedural', license: 'MIT' },
  { id: 'talk_gesture', name: 'Talking with Hand Gestures', group: 'general', family: 'biped_plantigrade', durationSec: 2.0, loop: true, tags: ['general', 'speech'], events: [], source: 'ModelScaper Procedural', license: 'MIT' },
  { id: 'push_object', name: 'Push Heavy Object', group: 'general', family: 'biped_plantigrade', durationSec: 1.1, loop: true, tags: ['general', 'interact'], events: [], source: 'ModelScaper Procedural', license: 'MIT' },
  { id: 'swim', name: 'Breaststroke Swim', group: 'general', family: 'biped_plantigrade', durationSec: 1.35, loop: true, tags: ['general', 'swim'], events: [], source: 'ModelScaper Procedural', license: 'MIT' }
];

export const PHASE1_QUADRUPED_CLIPS: ClipDefinition[] = [
  { id: 'quad_idle', name: 'Wolf Idle & Pant', group: 'quadruped', family: 'quadruped_canine', durationSec: 2.2, loop: true, tags: ['animal', 'idle'], events: [], source: 'ModelScaper Procedural', license: 'MIT' },
  { id: 'quad_walk', name: 'Wolf Walk (4-Beat)', group: 'quadruped', family: 'quadruped_canine', durationSec: 1.1, loop: true, tags: ['animal', 'walk'], events: [], source: 'ModelScaper Procedural', license: 'MIT' },
  { id: 'quad_trot', name: 'Wolf Trot (Diagonal)', group: 'quadruped', family: 'quadruped_canine', durationSec: 0.78, loop: true, tags: ['animal', 'trot'], events: [], source: 'ModelScaper Procedural', license: 'MIT' },
  { id: 'quad_gallop', name: 'Wolf Gallop Sprint', group: 'quadruped', family: 'quadruped_canine', durationSec: 0.56, loop: true, tags: ['animal', 'gallop'], events: [], source: 'ModelScaper Procedural', license: 'MIT' },
  { id: 'quad_pounce', name: 'Wolf Bite & Pounce', group: 'quadruped', family: 'quadruped_canine', durationSec: 1.0, loop: true, tags: ['animal', 'attack'], events: [{ timeNorm: 0.45, type: 'hit_start', label: 'Bite' }], source: 'ModelScaper Procedural', license: 'MIT' },
  { id: 'quad_howl', name: 'Wolf Howl Call', group: 'quadruped', family: 'quadruped_canine', durationSec: 2.1, loop: true, tags: ['animal', 'call'], events: [], source: 'ModelScaper Procedural', license: 'MIT' },
  { id: 'quad_sit', name: 'Wolf Sit & Tail Wag', group: 'quadruped', family: 'quadruped_canine', durationSec: 2.0, loop: true, tags: ['animal', 'sit'], events: [], source: 'ModelScaper Procedural', license: 'MIT' },
  { id: 'quad_death', name: 'Wolf Side Collapse', group: 'quadruped', family: 'quadruped_canine', durationSec: 1.4, loop: false, tags: ['animal', 'death'], events: [], source: 'ModelScaper Procedural', license: 'MIT' }
];

export const ALL_CLIPS: ClipDefinition[] = [...PHASE1_HUMANOID_CLIPS, ...PHASE1_QUADRUPED_CLIPS];

export interface ImpactImpulseState {
  active: boolean;
  timeRemaining: number;
  duration: number;
  part: 'shoulder' | 'chest' | 'legs' | 'full_fall';
  directionX: number;
  directionZ: number;
  force: number;
}

/**
 * Evaluates the current humanoid clip + ClipVariant modifiers + active impact overlay,
 * strictly respecting joint limits via character.applyJointRotation.
 */
export function evaluateHumanoidPose(
  char: RiggedCharacterHandle,
  clipId: string,
  timeSec: number,
  variant: Partial<ClipVariant> = {},
  impact?: ImpactImpulseState,
  baseHipY = 0.92
): { hitTrailOpacity: number } {
  const speed = variant.speed ?? 1;
  const stride = variant.strideLength ?? 1;
  const armSpread = variant.armSpread ?? 1;
  const posture = variant.posture ?? 0;
  const energy = variant.energy ?? 1;
  const mirror = variant.mirror ? -1 : 1;

  const clip = PHASE1_HUMANOID_CLIPS.find((c) => c.id === clipId) ?? PHASE1_HUMANOID_CLIPS[0];
  const rawT = timeSec * speed;
  const norm = clip.loop ? (rawT % clip.durationSec) / clip.durationSec : Math.min(1, rawT / clip.durationSec);
  const phase = norm * Math.PI * 2;

  const set = (bone: string, rx: number, ry: number, rz: number) => {
    const mappedBone =
      mirror < 0
        ? bone.endsWith('_l')
          ? `${bone.slice(0, -2)}_r`
          : bone.endsWith('_r')
            ? `${bone.slice(0, -2)}_l`
            : bone
        : bone;
    char.applyJointRotation(mappedBone, rx, ry * mirror, rz * mirror);
  };

  // Reset hip offset
  let hipY = baseHipY;
  let hipRotX = posture * 0.25;
  let hipRotY = 0;
  let hipRotZ = 0;
  let hitTrailOpacity = 0;

  // Defaults
  set('spine', posture * 0.22, 0, 0);
  set('chest', 0.04, 0, 0);
  set('neck', 0, 0, 0);
  set('head', 0, 0, 0);
  set('shoulder_l', 0.05, 0, 0.14 * armSpread);
  set('shoulder_r', 0.05, 0, -0.14 * armSpread);
  set('elbow_l', -0.22, 0, 0);
  set('elbow_r', -0.22, 0, 0);
  set('wrist_l', 0, 0, 0);
  set('wrist_r', 0, 0, 0);
  set('thigh_l', 0, 0, 0.03);
  set('thigh_r', 0, 0, -0.03);
  set('knee_l', 0.06, 0, 0);
  set('knee_r', 0.06, 0, 0);
  set('ankle_l', 0, 0, 0);
  set('ankle_r', 0, 0, 0);

  if (clipId === 'idle') {
    const breath = Math.sin(phase) * 0.04 * energy;
    hipY = baseHipY + breath * 0.25;
    set('chest', 0.03 + breath, Math.sin(phase * 0.5) * 0.05, 0);
    set('shoulder_l', 0.06 + breath, 0, 0.16 * armSpread);
    set('shoulder_r', 0.06 + breath, 0, -0.16 * armSpread);
    set('elbow_l', -0.28, 0, 0);
    set('elbow_r', -0.32, 0, 0);
  } else if (clipId === 'walk' || clipId === 'jog' || clipId === 'run' || clipId === 'sprint' || clipId === 'walk_back') {
    const dir = clipId === 'walk_back' ? -1 : 1;
    const amp = (clipId === 'sprint' ? 1.05 : clipId === 'run' ? 0.85 : clipId === 'jog' ? 0.65 : 0.45) * stride * energy;
    const lean = clipId === 'sprint' ? 0.34 : clipId === 'run' ? 0.22 : clipId === 'jog' ? 0.14 : 0.05;
    const s = Math.sin(phase) * dir;
    const c = Math.cos(phase);
    hipY = baseHipY - 0.05 * amp + Math.abs(Math.sin(phase)) * 0.07 * amp;
    hipRotY = s * 0.16;
    set('spine', lean + posture * 0.2, -s * 0.14, 0);
    set('chest', lean * 0.5, -s * 0.18, 0);
    set('thigh_l', -s * amp, 0, 0.03);
    set('thigh_r', s * amp, 0, -0.03);
    set('knee_l', Math.max(0.05, (c * 0.6 + 0.55) * amp * 1.15), 0, 0);
    set('knee_r', Math.max(0.05, (-c * 0.6 + 0.55) * amp * 1.15), 0, 0);
    set('ankle_l', -s * 0.25, 0, 0);
    set('ankle_r', s * 0.25, 0, 0);
    set('shoulder_l', s * amp * 0.9, 0, 0.18 * armSpread);
    set('shoulder_r', -s * amp * 0.9, 0, -0.18 * armSpread);
    set('elbow_l', -(0.45 + Math.max(0, -s) * 0.75 * amp), 0, 0);
    set('elbow_r', -(0.45 + Math.max(0, s) * 0.75 * amp), 0, 0);
  } else if (clipId === 'strafe_l' || clipId === 'strafe_r') {
    const sign = clipId === 'strafe_l' ? 1 : -1;
    const s = Math.sin(phase);
    hipY = baseHipY - 0.08 + Math.abs(s) * 0.04;
    set('spine', 0.16, sign * 0.22, -sign * 0.08);
    set('thigh_l', -0.22, 0, 0.22 + s * 0.35);
    set('thigh_r', -0.22, 0, -0.22 - s * 0.35);
    set('knee_l', 0.45 + Math.max(0, s) * 0.4, 0, 0);
    set('knee_r', 0.45 + Math.max(0, -s) * 0.4, 0, 0);
    set('shoulder_l', -0.5, 0, 0.25);
    set('shoulder_r', -0.5, 0, -0.25);
    set('elbow_l', -1.1, 0, 0);
    set('elbow_r', -1.1, 0, 0);
  } else if (clipId === 'pivot_180') {
    hipRotY = Math.sin(phase * 0.5) * Math.PI;
    hipY = baseHipY - 0.12 * Math.abs(Math.sin(phase));
    set('knee_l', 0.5, 0, 0);
    set('knee_r', 0.5, 0, 0);
    set('shoulder_l', -0.35, 0, 0.45);
    set('shoulder_r', -0.35, 0, -0.45);
  } else if (clipId === 'crouch_idle' || clipId === 'crouch_walk') {
    const s = clipId === 'crouch_walk' ? Math.sin(phase) * 0.45 : Math.sin(phase) * 0.04;
    hipY = baseHipY * 0.62;
    set('spine', 0.38, -s * 0.2, 0);
    set('thigh_l', -1.05 - s, 0, 0.14);
    set('thigh_r', -1.05 + s, 0, -0.14);
    set('knee_l', 1.65, 0, 0);
    set('knee_r', 1.65, 0, 0);
    set('ankle_l', -0.45, 0, 0);
    set('ankle_r', -0.45, 0, 0);
    set('shoulder_l', -0.2 + s * 0.5, 0, 0.25);
    set('shoulder_r', -0.2 - s * 0.5, 0, -0.25);
    set('elbow_l', -1.25, 0, 0);
    set('elbow_r', -1.25, 0, 0);
  } else if (clipId === 'prone_idle' || clipId === 'crawl_fwd' || clipId === 'crawl_rifle_fire' || clipId === 'crawl_sword') {
    const s = clipId === 'prone_idle' ? 0 : Math.sin(phase) * 0.55;
    hipY = 0.16;
    hipRotX = Math.PI * 0.48;
    set('spine', -0.18, s * 0.15, 0);
    set('neck', -0.55, 0, 0);
    set('head', -0.35, 0, 0);
    if (clipId === 'crawl_rifle_fire') {
      const recoil = Math.max(0, Math.sin(phase * 3)) * 0.18;
      set('shoulder_r', -1.25 - recoil, 0.2, -0.2);
      set('elbow_r', -1.3, 0, 0);
      set('shoulder_l', -1.45, -0.35, 0.2);
      set('elbow_l', -0.95, 0, 0);
    } else {
      set('shoulder_l', -1.8 + s * 0.7, 0, 0.45);
      set('shoulder_r', -1.8 - s * 0.7, 0, -0.45);
      set('elbow_l', -1.15, 0, 0);
      set('elbow_r', -1.15, 0, 0);
    }
    set('thigh_l', 0.15 - s * 0.45, 0, 0.28);
    set('thigh_r', 0.15 + s * 0.45, 0, -0.28);
    set('knee_l', 0.45 + Math.max(0, s) * 0.85, 0, 0);
    set('knee_r', 0.45 + Math.max(0, -s) * 0.85, 0, 0);
  } else if (clipId === 'roll') {
    hipRotX = norm * Math.PI * 2;
    hipY = 0.42 + Math.sin(norm * Math.PI) * 0.2;
    set('spine', 0.75, 0, 0);
    set('thigh_l', -1.4, 0, 0.1);
    set('thigh_r', -1.4, 0, -0.1);
    set('knee_l', 2.0, 0, 0);
    set('knee_r', 2.0, 0, 0);
    set('shoulder_l', -1.1, 0, 0.3);
    set('shoulder_r', -1.1, 0, -0.3);
    set('elbow_l', -1.5, 0, 0);
    set('elbow_r', -1.5, 0, 0);
  } else if (
    clipId === 'slide' ||
    clipId === 'walk_to_slide' ||
    clipId === 'slide_hold' ||
    clipId === 'slide_enter' ||
    clipId === 'slide_exit' ||
    clipId === 'slide_shoot'
  ) {
    // Fluid multi-phase walk/run -> crouch-dip -> low slide -> push-up recovery
    let slideW = 1;
    let crouchDip = 0;
    if (clipId === 'slide_enter') {
      const u = Math.min(1, rawT / 0.4);
      slideW = u * u * (3 - 2 * u);
      crouchDip = Math.sin(u * Math.PI) * 0.55;
    } else if (clipId === 'slide_exit') {
      const u = Math.min(1, rawT / 0.42);
      slideW = 1 - u * u * (3 - 2 * u);
      crouchDip = Math.sin(u * Math.PI) * 0.58;
    } else if (clipId === 'slide' || clipId === 'walk_to_slide') {
      if (norm < 0.28 || norm >= 0.9) {
        slideW = 0;
      } else if (norm < 0.46) {
        const e = (norm - 0.28) / 0.18;
        slideW = e * e * (3 - 2 * e);
        crouchDip = Math.sin(e * Math.PI) * 0.55;
      } else if (norm < 0.72) {
        slideW = 1;
      } else {
        const e = (norm - 0.72) / 0.18;
        slideW = 1 - e * e * (3 - 2 * e);
        crouchDip = Math.sin(e * Math.PI) * 0.58;
      }
    }

    const runW = Math.max(0, 1 - slideW);
    const runAmp = (clipId === 'walk_to_slide' ? 0.45 : 0.82) * stride * energy;
    const stridePhase = phase * (clipId === 'walk_to_slide' ? 2.4 : 3.4);
    const rs = Math.sin(stridePhase);
    const rc = Math.cos(stridePhase);

    const runHipY = baseHipY - 0.05 * runAmp + Math.abs(rs) * 0.06 * runAmp;
    hipY = runHipY * runW + 0.34 * slideW - crouchDip * 0.22;
    hipRotX = -0.68 * slideW + crouchDip * 0.14;
    hipRotY = rs * 0.14 * runW;

    set('spine', 0.2 * runW + crouchDip * 0.32 - 0.05 * slideW, -rs * 0.12 * runW, 0);
    set('thigh_l', -rs * runAmp * runW - 0.65 * slideW - crouchDip * 0.45, 0, 0.03 * runW + 0.12 * slideW);
    set('thigh_r', rs * runAmp * runW - 1.2 * slideW - crouchDip * 0.45, 0, -0.03 * runW - 0.2 * slideW);
    set('knee_l', Math.max(0.05, (rc * 0.6 + 0.55) * runAmp * 1.15) * runW + 0.18 * slideW + crouchDip * 0.85, 0, 0);
    set('knee_r', Math.max(0.05, (-rc * 0.6 + 0.55) * runAmp * 1.15) * runW + 1.85 * slideW + crouchDip * 0.85, 0, 0);

    if (clipId === 'slide_shoot') {
      const recoil = Math.max(0, Math.sin(phase * 3)) * 0.15;
      set('chest', 0.24 - recoil * 0.4, 0.22, 0);
      set('shoulder_r', -1.25 - recoil, 0.22, -0.18);
      set('elbow_r', -1.35, 0, 0);
      set('shoulder_l', -1.4, -0.42, 0.24);
      set('elbow_l', -1.0, 0, 0);
    } else {
      set('shoulder_l', rs * runAmp * 0.85 * runW + 0.45 * slideW, 0, 0.18 * armSpread * runW + 0.55 * slideW);
      set('shoulder_r', -rs * runAmp * 0.85 * runW - 0.4 * slideW, 0, -0.18 * armSpread * runW - 0.45 * slideW);
      set('elbow_l', -(0.45 + Math.max(0, -rs) * 0.65 * runAmp) * runW - 0.25 * slideW, 0, 0);
      set('elbow_r', -(0.45 + Math.max(0, rs) * 0.65 * runAmp) * runW - 0.25 * slideW, 0, 0);
    }
  } else if (clipId === 'jump_standing' || clipId === 'jump_running' || clipId === 'long_fall' || clipId === 'jump_shoot') {
    const air = clipId === 'long_fall' ? 1 : Math.sin(norm * Math.PI);
    hipY = baseHipY + air * 0.72;
    set('spine', 0.18, 0, 0);
    set('thigh_l', -0.75 * air, 0, 0.1);
    set('thigh_r', -0.45 * air, 0, -0.1);
    set('knee_l', 1.35 * air + 0.15, 0, 0);
    set('knee_r', 0.9 * air + 0.15, 0, 0);
    if (clipId === 'jump_shoot') {
      const recoil = Math.max(0, Math.sin(phase * 3)) * 0.15;
      set('chest', 0.08 - recoil * 0.4, 0.24, 0);
      set('shoulder_r', -1.32 - recoil, 0.22, -0.18);
      set('elbow_r', -1.45, 0, 0);
      set('shoulder_l', -1.48, -0.45, 0.25);
      set('elbow_l', -1.05, 0, 0);
    } else {
      set('shoulder_l', -1.9 * air, 0, 0.55 * air);
      set('shoulder_r', -1.75 * air, 0, -0.55 * air);
      set('elbow_l', -0.55, 0, 0);
      set('elbow_r', -0.55, 0, 0);
    }
  } else if (clipId === 'ledge_hang' || clipId === 'ledge_climb_up' || clipId === 'ladder_climb_up' || clipId === 'ladder_slide_down') {
    const s = Math.sin(phase);
    const climb = clipId === 'ledge_climb_up' ? norm : 0;
    hipY = baseHipY + (clipId === 'ledge_hang' ? 0.3 : climb * 0.75);
    set('shoulder_l', -2.55 + s * (clipId === 'ladder_climb_up' ? 0.45 : 0.12), 0, 0.25);
    set('shoulder_r', -2.55 - s * (clipId === 'ladder_climb_up' ? 0.45 : 0.12), 0, -0.25);
    set('elbow_l', -0.45 - Math.max(0, -s) * 0.85, 0, 0);
    set('elbow_r', -0.45 - Math.max(0, s) * 0.85, 0, 0);
    set('thigh_l', -0.45 + s * 0.45, 0, 0.12);
    set('thigh_r', -0.45 - s * 0.45, 0, -0.12);
    set('knee_l', 0.8 + Math.max(0, s) * 0.75, 0, 0);
    set('knee_r', 0.8 + Math.max(0, -s) * 0.75, 0, 0);
  } else if (clipId === 'sword_slash_r' || clipId === 'sword_overhead' || clipId === 'sword_combo_3' || clipId === 'two_hand_heavy') {
    const swing = Math.sin(phase);
    const windup = Math.cos(phase);
    hipY = baseHipY - 0.08;
    hipRotY = -swing * 0.58;
    set('spine', 0.18, -swing * 0.42, 0);
    set('chest', 0.12, -swing * 0.48, 0);
    if (clipId === 'sword_overhead') {
      set('shoulder_r', -2.2 + Math.max(0, swing) * 2.45, 0, -0.22);
      set('elbow_r', -0.35, 0, 0);
    } else if (clipId === 'two_hand_heavy') {
      set('shoulder_r', -1.25 - windup * 0.65, -swing * 0.9, -0.45);
      set('shoulder_l', -1.25 - windup * 0.65, -swing * 0.9, 0.55);
      set('elbow_r', -0.55, 0, 0);
      set('elbow_l', -0.75, 0, 0);
    } else {
      set('shoulder_r', -1.15 - windup * 0.5, -swing * 1.1, -0.65);
      set('elbow_r', -0.45 - Math.max(0, -swing) * 0.6, 0, 0);
      set('shoulder_l', -0.45, 0.3, 0.42);
      set('elbow_l', -0.95, 0, 0);
    }
    set('thigh_l', -0.32, 0, 0.18);
    set('thigh_r', 0.2, 0, -0.18);
    set('knee_l', 0.45, 0, 0);
    set('knee_r', 0.25, 0, 0);
    hitTrailOpacity = norm > 0.25 && norm < 0.7 ? 0.55 : 0.0;
  } else if (clipId === 'sword_block') {
    hipY = baseHipY - 0.1;
    set('spine', 0.12, -0.25, 0);
    set('shoulder_r', -1.25, 0.65, -0.35);
    set('elbow_r', -1.35, 0, 0);
    set('shoulder_l', -1.1, -0.55, 0.35);
    set('elbow_l', -1.25, 0, 0);
    set('thigh_l', -0.35, 0, 0.18);
    set('knee_l', 0.55, 0, 0);
    set('knee_r', 0.45, 0, 0);
  } else if (clipId === 'bow_draw_release') {
    const draw = norm < 0.65 ? norm / 0.65 : Math.max(0, 1 - (norm - 0.65) * 4);
    hipRotY = -0.75;
    set('chest', 0.04, 0.45, 0);
    set('head', 0, 0.3, 0);
    set('shoulder_l', -1.48, 0.2, 0.15);
    set('elbow_l', -0.08, 0, 0);
    set('shoulder_r', -1.45, -0.65 - draw * 0.55, -0.35);
    set('elbow_r', -1.65 * draw - 0.4, 0, 0);
    if (char.weaponRefs.bowString) {
      const pos = char.weaponRefs.bowString.geometry.attributes.position;
      pos.setZ(1, -0.08 - draw * 0.42);
      pos.needsUpdate = true;
    }
    if (char.weaponRefs.arrow) {
      char.weaponRefs.arrow.position.z = norm > 0.68 ? 0.25 + (norm - 0.68) * 9.0 : 0.25 - draw * 0.35;
    }
  } else if (clipId === 'rifle_aim_fire' || clipId === 'rifle_reload') {
    hipY = baseHipY - 0.08;
    hipRotY = -0.32;
    const recoil = clipId === 'rifle_aim_fire' ? Math.max(0, Math.sin(phase * 3)) * 0.16 : 0;
    const reloadShift = clipId === 'rifle_reload' ? Math.sin(phase) * 0.45 : 0;
    set('chest', 0.08 - recoil * 0.5, 0.25, 0);
    set('shoulder_r', -1.32 - recoil, 0.22, -0.18);
    set('elbow_r', -1.45, 0, 0);
    set('shoulder_l', -1.48 + reloadShift, -0.45, 0.25);
    set('elbow_l', -1.05 - Math.abs(reloadShift) * 0.6, 0, 0);
    set('thigh_l', -0.25, 0, 0.14);
    set('knee_l', 0.38, 0, 0);
    set('knee_r', 0.32, 0, 0);
  } else if (clipId === 'walk_shoot' || clipId === 'run_shoot' || clipId === 'sprint_shoot') {
    // Layered locomotion lower-body + stabilized aimed upper-body firing with recoil
    const amp = (clipId === 'sprint_shoot' ? 1.02 : clipId === 'run_shoot' ? 0.84 : 0.48) * stride * energy;
    const lean = clipId === 'sprint_shoot' ? 0.24 : clipId === 'run_shoot' ? 0.16 : 0.06;
    const s = Math.sin(phase);
    const c = Math.cos(phase);
    const recoil = Math.max(0, Math.sin(phase * 2.5)) * 0.16;
    hipY = baseHipY - 0.06 * amp + Math.abs(s) * 0.065 * amp;
    hipRotY = s * 0.14;
    set('spine', lean + posture * 0.18, -s * 0.12, 0);
    set('chest', 0.08 + lean * 0.35 - recoil * 0.45, 0.22 - s * 0.06, 0);
    set('head', -lean * 0.35, -0.1, 0);
    set('thigh_l', -s * amp, 0, 0.03);
    set('thigh_r', s * amp, 0, -0.03);
    set('knee_l', Math.max(0.05, (c * 0.6 + 0.55) * amp * 1.15), 0, 0);
    set('knee_r', Math.max(0.05, (-c * 0.6 + 0.55) * amp * 1.15), 0, 0);
    set('ankle_l', -s * 0.25, 0, 0);
    set('ankle_r', s * 0.25, 0, 0);
    set('shoulder_r', -1.32 - recoil, 0.22, -0.18);
    set('elbow_r', -1.45, 0, 0);
    set('shoulder_l', -1.48 - recoil * 0.5, -0.45, 0.25);
    set('elbow_l', -1.05, 0, 0);
  } else if (clipId === 'throw_overhand') {
    const throwArc = Math.sin(phase);
    hipRotY = -throwArc * 0.65;
    set('shoulder_r', -2.4 + Math.max(0, throwArc) * 2.5, 0, -0.35);
    set('elbow_r', -0.95 + Math.max(0, throwArc) * 0.85, 0, 0);
    set('shoulder_l', -0.8, 0.4, 0.4);
  } else if (clipId === 'spell_charged_cast') {
    const gather = norm < 0.7 ? Math.sin(norm * Math.PI * 6) * 0.12 : 0;
    const release = norm >= 0.7 ? (norm - 0.7) / 0.3 : 0;
    hipY = baseHipY + (norm < 0.7 ? 0.04 : -0.06);
    set('chest', -0.1 + release * 0.32, 0, 0);
    set('shoulder_l', -1.55 - gather + release * 0.1, -0.2, 0.45 - release * 0.25);
    set('shoulder_r', -1.55 + gather + release * 0.1, 0.2, -0.45 + release * 0.25);
    set('elbow_l', -1.05 + release * 0.9, 0, 0);
    set('elbow_r', -1.05 + release * 0.9, 0, 0);
  } else if (clipId === 'hit_front_heavy' || clipId === 'hit_shoulder_run' || clipId === 'stumble_recover') {
    const hit = Math.sin(norm * Math.PI);
    hipY = baseHipY - hit * 0.14;
    hipRotX = -hit * 0.38;
    set('spine', -hit * 0.45, hit * 0.4, 0);
    set('head', -hit * 0.5, 0, 0);
    set('shoulder_l', -0.4 - hit * 0.9, 0, 0.55);
    set('shoulder_r', -0.4 - hit * 1.1, 0, -0.65);
    set('thigh_l', -0.35 * hit, 0, 0.15);
    set('knee_l', 0.65 * hit, 0, 0);
    set('knee_r', 0.45 * hit, 0, 0);
  } else if (clipId === 'knockdown_getup') {
    const down = norm < 0.45 ? norm / 0.45 : Math.max(0, 1 - (norm - 0.55) / 0.45);
    hipY = baseHipY * (1 - down * 0.82);
    hipRotX = down * -Math.PI * 0.48;
    set('shoulder_l', -down * 1.1, 0, 0.6 * down);
    set('shoulder_r', -down * 1.1, 0, -0.6 * down);
    set('knee_l', down * 0.7, 0, 0);
    set('knee_r', down * 0.5, 0, 0);
  } else if (clipId === 'death_backward' || clipId === 'death_ragdoll') {
    const fall = Math.min(1, norm * 1.35);
    hipY = baseHipY * (1 - fall * 0.86);
    hipRotX = -fall * Math.PI * 0.49;
    hipRotZ = clipId === 'death_ragdoll' ? fall * 0.35 : 0;
    set('shoulder_l', -fall * 0.6, 0, 0.95 * fall);
    set('shoulder_r', -fall * 0.8, 0, -0.85 * fall);
    set('elbow_l', -0.6 * fall, 0, 0);
    set('elbow_r', -0.9 * fall, 0, 0);
    set('knee_l', 0.4 * fall, 0, 0);
    set('knee_r', 0.25 * fall, 0, 0);
  } else if (clipId === 'wave') {
    set('shoulder_r', -2.35, 0, -0.55);
    set('elbow_r', -0.95 - Math.sin(phase * 2) * 0.45, 0, 0);
    set('head', 0, 0.15, Math.sin(phase) * 0.08);
  } else if (clipId === 'talk_gesture') {
    const g = Math.sin(phase);
    const g2 = Math.cos(phase * 1.5);
    set('head', g2 * 0.12, g * 0.18, g * 0.08);
    set('shoulder_l', -0.65 + g * 0.25, 0.2, 0.35);
    set('shoulder_r', -0.7 - g2 * 0.3, -0.2, -0.35);
    set('elbow_l', -1.35 + g * 0.3, 0, 0);
    set('elbow_r', -1.25 - g2 * 0.35, 0, 0);
  } else if (clipId === 'push_object') {
    const s = Math.sin(phase) * 0.35;
    hipY = baseHipY - 0.12;
    set('spine', 0.42, 0, 0);
    set('shoulder_l', -1.4, 0, 0.15);
    set('shoulder_r', -1.4, 0, -0.15);
    set('elbow_l', -0.35, 0, 0);
    set('elbow_r', -0.35, 0, 0);
    set('thigh_l', -0.55 + s, 0, 0.08);
    set('thigh_r', -0.55 - s, 0, -0.08);
    set('knee_l', 0.85, 0, 0);
    set('knee_r', 0.85, 0, 0);
  } else if (clipId === 'swim') {
    const s = Math.sin(phase);
    hipY = baseHipY * 0.85;
    hipRotX = Math.PI * 0.42;
    set('shoulder_l', -1.9 + s * 0.65, 0, 0.75 + Math.cos(phase) * 0.55);
    set('shoulder_r', -1.9 + s * 0.65, 0, -0.75 - Math.cos(phase) * 0.55);
    set('thigh_l', 0.2 + s * 0.45, 0, 0.25);
    set('thigh_r', 0.2 - s * 0.45, 0, -0.25);
    set('knee_l', 0.4 + Math.max(0, -s) * 0.75, 0, 0);
    set('knee_r', 0.4 + Math.max(0, s) * 0.75, 0, 0);
  }

  // Active-ragdoll / Impact Impulse Overlay (additive on top of running/idle!)
  if (impact && impact.active && impact.timeRemaining > 0) {
    const k = Math.sin((impact.timeRemaining / impact.duration) * Math.PI);
    const f = Math.min(1.5, impact.force);
    if (impact.part === 'shoulder') {
      char.bones.chest.rotation.y += k * 0.65 * f * (impact.directionX >= 0 ? 1 : -1);
      char.bones.shoulder_r.rotation.z -= k * 0.85 * f;
    } else if (impact.part === 'chest') {
      hipRotX -= k * 0.45 * f * impact.directionZ;
      char.bones.spine.rotation.x -= k * 0.55 * f;
      char.bones.head.rotation.x -= k * 0.45 * f;
    } else if (impact.part === 'legs') {
      hipY -= k * 0.28 * f;
      hipRotX += k * 0.55 * f;
    } else if (impact.part === 'full_fall') {
      hipY = baseHipY * (1 - k * 0.82);
      hipRotX = -k * Math.PI * 0.47;
      hipRotZ = k * 0.32 * (impact.directionX >= 0 ? 1 : -1);
    }
  }

  char.bones.hips.position.y = hipY;
  char.bones.hips.rotation.set(hipRotX, hipRotY, hipRotZ);

  if (char.weaponRefs.hitTrailMesh) {
    const mat = char.weaponRefs.hitTrailMesh.material as { opacity: number };
    mat.opacity = hitTrailOpacity;
  }

  return { hitTrailOpacity };
}

export function evaluateQuadrupedPose(
  quad: QuadrupedRigHandle,
  clipId: string,
  timeSec: number,
  speed = 1
): void {
  const clip = PHASE1_QUADRUPED_CLIPS.find((c) => c.id === clipId) ?? PHASE1_QUADRUPED_CLIPS[0];
  const norm = clip.loop ? ((timeSec * speed) % clip.durationSec) / clip.durationSec : Math.min(1, (timeSec * speed) / clip.durationSec);
  const p = norm * Math.PI * 2;
  const b = quad.bones;

  // Reset
  b.pelvis.position.y = 0.72;
  b.pelvis.rotation.set(0, 0, 0);
  b.spine.rotation.set(0, 0, 0);
  b.neck.rotation.set(0, 0, 0);
  b.head.rotation.set(0, 0, 0);
  b.jaw.rotation.set(0, 0, 0);
  b.tail_1.rotation.set(0, Math.sin(p) * 0.25, 0);
  b.tail_2.rotation.set(0, Math.sin(p - 0.6) * 0.35, 0);

  if (clipId === 'quad_idle') {
    b.pelvis.position.y = 0.72 + Math.sin(p) * 0.015;
    b.head.rotation.y = Math.sin(p * 0.5) * 0.22;
    b.jaw.rotation.x = 0.1 + Math.abs(Math.sin(p * 2)) * 0.15;
    b.fl_upper.rotation.x = 0;
    b.fr_upper.rotation.x = 0;
    b.bl_upper.rotation.x = 0;
    b.br_upper.rotation.x = 0;
    b.fl_lower.rotation.x = 0;
    b.fr_lower.rotation.x = 0;
    b.bl_lower.rotation.x = 0;
    b.br_lower.rotation.x = 0;
  } else if (clipId === 'quad_walk' || clipId === 'quad_trot') {
    const amp = clipId === 'quad_trot' ? 0.65 : 0.42;
    const off = clipId === 'quad_trot' ? Math.PI : Math.PI * 0.5;
    b.pelvis.position.y = 0.72 + Math.abs(Math.sin(p)) * 0.04;
    b.fl_upper.rotation.x = Math.sin(p) * amp;
    b.br_upper.rotation.x = Math.sin(p) * amp;
    b.fr_upper.rotation.x = Math.sin(p + off) * amp;
    b.bl_upper.rotation.x = Math.sin(p + off) * amp;
    b.fl_lower.rotation.x = -Math.max(0, Math.cos(p)) * amp * 0.9;
    b.fr_lower.rotation.x = -Math.max(0, Math.cos(p + off)) * amp * 0.9;
    b.bl_lower.rotation.x = Math.max(0, Math.cos(p + off)) * amp * 0.9;
    b.br_lower.rotation.x = Math.max(0, Math.cos(p)) * amp * 0.9;
  } else if (clipId === 'quad_gallop') {
    b.pelvis.position.y = 0.74 + Math.sin(p) * 0.12;
    b.spine.rotation.x = Math.cos(p) * 0.34;
    b.fl_upper.rotation.x = Math.sin(p) * 0.95;
    b.fr_upper.rotation.x = Math.sin(p + 0.3) * 0.95;
    b.bl_upper.rotation.x = Math.sin(p + Math.PI) * 0.95;
    b.br_upper.rotation.x = Math.sin(p + Math.PI + 0.3) * 0.95;
  } else if (clipId === 'quad_pounce') {
    const leap = Math.sin(norm * Math.PI);
    b.pelvis.position.y = 0.72 + leap * 0.55;
    b.pelvis.rotation.x = -leap * 0.35;
    b.jaw.rotation.x = leap * 0.65;
    b.fl_upper.rotation.x = -leap * 1.1;
    b.fr_upper.rotation.x = -leap * 1.1;
    b.bl_upper.rotation.x = leap * 0.95;
    b.br_upper.rotation.x = leap * 0.95;
  } else if (clipId === 'quad_howl') {
    b.neck.rotation.x = -0.75;
    b.head.rotation.x = -0.45;
    b.jaw.rotation.x = 0.35 + Math.sin(p * 2) * 0.12;
  } else if (clipId === 'quad_sit') {
    b.pelvis.position.y = 0.42;
    b.pelvis.rotation.x = -0.58;
    b.bl_upper.rotation.x = -1.1;
    b.br_upper.rotation.x = -1.1;
    b.bl_lower.rotation.x = 1.45;
    b.br_lower.rotation.x = 1.45;
    b.fl_upper.rotation.x = 0.52;
    b.fr_upper.rotation.x = 0.52;
    b.tail_1.rotation.y = Math.sin(p * 3) * 0.55;
  } else if (clipId === 'quad_death') {
    b.pelvis.position.y = 0.72 * (1 - norm * 0.72);
    b.pelvis.rotation.z = norm * Math.PI * 0.48;
  }
}
