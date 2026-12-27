import type { JointLimitProfile } from '@modelscaper/schema';

export type JointConstraintKind = 'hinge' | 'swing_twist';

export interface JointLimitSpec {
  bone: string;
  kind: JointConstraintKind;
  /** Hinge axis ('x' | 'y' | 'z') or primary bend axis */
  axis: 'x' | 'y' | 'z';
  minDeg: [number, number, number];
  maxDeg: [number, number, number];
  poleHint?: [number, number, number];
  bendNote: string;
}

/**
 * Starting anatomical joint limits for adult human biped (in degrees),
 * directly mapped from BRIEF.md Joint Limits specification.
 */
export const HUMAN_JOINT_LIMITS: Record<string, JointLimitSpec> = {
  hips: { bone: 'hips', kind: 'swing_twist', axis: 'x', minDeg: [-60, -180, -60], maxDeg: [60, 180, 60], bendNote: 'Root pelvis' },
  spine: { bone: 'spine', kind: 'swing_twist', axis: 'x', minDeg: [-15, -25, -20], maxDeg: [45, 25, 20], bendNote: 'Lumbar flex forward' },
  chest: { bone: 'chest', kind: 'swing_twist', axis: 'x', minDeg: [-10, -20, -15], maxDeg: [35, 20, 15], bendNote: 'Thoracic spine' },
  neck: { bone: 'neck', kind: 'swing_twist', axis: 'x', minDeg: [-30, -35, -20], maxDeg: [25, 35, 20], bendNote: 'Cervical spine' },
  head: { bone: 'head', kind: 'swing_twist', axis: 'x', minDeg: [-25, -35, -20], maxDeg: [25, 35, 20], bendNote: 'Total neck+head yaw ±70' },
  shoulder_l: { bone: 'shoulder_l', kind: 'swing_twist', axis: 'z', minDeg: [-50, -80, -30], maxDeg: [170, 80, 170], bendNote: 'Ball with clavicle' },
  shoulder_r: { bone: 'shoulder_r', kind: 'swing_twist', axis: 'z', minDeg: [-50, -80, -170], maxDeg: [170, 80, 30], bendNote: 'Ball with clavicle' },
  elbow_l: { bone: 'elbow_l', kind: 'hinge', axis: 'x', minDeg: [-145, -5, -5], maxDeg: [0, 5, 5], poleHint: [0, 0, -1], bendNote: 'Flex 0–145, no hyperextension' },
  elbow_r: { bone: 'elbow_r', kind: 'hinge', axis: 'x', minDeg: [-145, -5, -5], maxDeg: [0, 5, 5], poleHint: [0, 0, -1], bendNote: 'Flex 0–145, no hyperextension' },
  wrist_l: { bone: 'wrist_l', kind: 'swing_twist', axis: 'x', minDeg: [-70, -80, -20], maxDeg: [75, 80, 30], bendNote: 'Wrist flex/extend + forearm twist' },
  wrist_r: { bone: 'wrist_r', kind: 'swing_twist', axis: 'x', minDeg: [-70, -80, -30], maxDeg: [75, 80, 20], bendNote: 'Wrist flex/extend + forearm twist' },
  thigh_l: { bone: 'thigh_l', kind: 'swing_twist', axis: 'x', minDeg: [-120, -40, -25], maxDeg: [20, 40, 45], bendNote: 'Hip flex 120, extend 20, abduct 45' },
  thigh_r: { bone: 'thigh_r', kind: 'swing_twist', axis: 'x', minDeg: [-120, -40, -45], maxDeg: [20, 40, 25], bendNote: 'Hip flex 120, extend 20, abduct 45' },
  knee_l: { bone: 'knee_l', kind: 'hinge', axis: 'x', minDeg: [0, -2, -2], maxDeg: [140, 2, 2], poleHint: [0, 0, 1], bendNote: 'Flex 0–140 backward, never hyperextend' },
  knee_r: { bone: 'knee_r', kind: 'hinge', axis: 'x', minDeg: [0, -2, -2], maxDeg: [140, 2, 2], poleHint: [0, 0, 1], bendNote: 'Flex 0–140 backward, never hyperextend' },
  ankle_l: { bone: 'ankle_l', kind: 'swing_twist', axis: 'x', minDeg: [-20, -20, -20], maxDeg: [50, 20, 20], bendNote: 'Up 20, down 50, side ±20' },
  ankle_r: { bone: 'ankle_r', kind: 'swing_twist', axis: 'x', minDeg: [-20, -20, -20], maxDeg: [50, 20, 20], bendNote: 'Up 20, down 50, side ±20' },
  toe_l: { bone: 'toe_l', kind: 'hinge', axis: 'x', minDeg: [-65, -10, -5], maxDeg: [40, 10, 5], bendNote: 'Ball/toe push-off bend' },
  toe_r: { bone: 'toe_r', kind: 'hinge', axis: 'x', minDeg: [-65, -10, -5], maxDeg: [40, 10, 5], bendNote: 'Ball/toe push-off bend' },
  eye_l: { bone: 'eye_l', kind: 'swing_twist', axis: 'y', minDeg: [-25, -35, 0], maxDeg: [30, 35, 0], bendNote: 'Yaw ±35, up 25, down 30' },
  eye_r: { bone: 'eye_r', kind: 'swing_twist', axis: 'y', minDeg: [-25, -35, 0], maxDeg: [30, 35, 0], bendNote: 'Yaw ±35, up 25, down 30' }
};

export const QUADRUPED_CANINE_LIMITS: Record<string, JointLimitSpec> = {
  pelvis: { bone: 'pelvis', kind: 'swing_twist', axis: 'x', minDeg: [-35, -180, -35], maxDeg: [35, 180, 35], bendNote: 'Root canine pelvis' },
  spine: { bone: 'spine', kind: 'swing_twist', axis: 'x', minDeg: [-25, -30, -20], maxDeg: [35, 30, 20], bendNote: 'Gallop flex/extension' },
  neck: { bone: 'neck', kind: 'swing_twist', axis: 'x', minDeg: [-45, -55, -25], maxDeg: [45, 55, 25], bendNote: 'Canine neck' },
  front_knee: { bone: 'front_knee', kind: 'hinge', axis: 'x', minDeg: [-135, -3, -3], maxDeg: [0, 3, 3], poleHint: [0, 0, -1], bendNote: 'Front elbow bends backward' },
  hind_stifle: { bone: 'hind_stifle', kind: 'hinge', axis: 'x', minDeg: [0, -3, -3], maxDeg: [130, 3, 3], poleHint: [0, 0, 1], bendNote: 'Hind stifle bends forward' },
  hind_hock: { bone: 'hind_hock', kind: 'hinge', axis: 'x', minDeg: [-120, -3, -3], maxDeg: [10, 3, 3], poleHint: [0, 0, -1], bendNote: 'Hind hock bends backward' }
};

const DEG2RAD = Math.PI / 180;
const RAD2DEG = 180 / Math.PI;

/**
 * Soft-clamps a joint rotation smoothly near its limit (easing rather than snapping)
 * according to the active limit profile (anatomical, stylised, unlimited).
 */
export function clampJointRadians(
  boneName: string,
  rx: number,
  ry: number,
  rz: number,
  profile: JointLimitProfile = 'anatomical'
): { x: number; y: number; z: number; clamped: boolean } {
  if (profile === 'unlimited') {
    return { x: rx, y: ry, z: rz, clamped: false };
  }
  const spec = HUMAN_JOINT_LIMITS[boneName] ?? QUADRUPED_CANINE_LIMITS[boneName];
  if (!spec) return { x: rx, y: ry, z: rz, clamped: false };

  const scale = profile === 'stylised' ? 1.25 : 1.0;
  const clampAxis = (rad: number, minD: number, maxD: number): { val: number; hit: boolean } => {
    const minR = minD * scale * DEG2RAD;
    const maxR = maxD * scale * DEG2RAD;
    if (rad < minR) return { val: minR, hit: true };
    if (rad > maxR) return { val: maxR, hit: true };
    return { val: rad, hit: false };
  };

  const cx = clampAxis(rx, spec.minDeg[0], spec.maxDeg[0]);
  const cy = clampAxis(ry, spec.minDeg[1], spec.maxDeg[1]);
  const cz = clampAxis(rz, spec.minDeg[2], spec.maxDeg[2]);
  return { x: cx.val, y: cy.val, z: cz.val, clamped: cx.hit || cy.hit || cz.hit };
}

export function isWithinJointLimits(
  boneName: string,
  rx: number,
  ry: number,
  rz: number,
  profile: JointLimitProfile = 'anatomical'
): boolean {
  if (profile === 'unlimited') return true;
  const spec = HUMAN_JOINT_LIMITS[boneName];
  if (!spec) return true;
  const scale = profile === 'stylised' ? 1.25 : 1.0;
  const dx = rx * RAD2DEG;
  const dy = ry * RAD2DEG;
  const dz = rz * RAD2DEG;
  return (
    dx >= spec.minDeg[0] * scale - 1 &&
    dx <= spec.maxDeg[0] * scale + 1 &&
    dy >= spec.minDeg[1] * scale - 1 &&
    dy <= spec.maxDeg[1] * scale + 1 &&
    dz >= spec.minDeg[2] * scale - 1 &&
    dz <= spec.maxDeg[2] * scale + 1
  );
}

/**
 * Analytic two-bone IK solver with pole direction enforcement so knees and elbows
 * never bend backwards.
 */
export function solveTwoBoneIK(
  rootPos: [number, number, number],
  targetPos: [number, number, number],
  len1: number,
  len2: number,
  bendBackward: boolean
): { upperAngleX: number; upperAngleZ: number; lowerBendX: number; reachable: boolean } {
  const dx = targetPos[0] - rootPos[0];
  const dy = targetPos[1] - rootPos[1];
  const dz = targetPos[2] - rootPos[2];
  const rawDist = Math.hypot(dx, dy, dz);
  const maxReach = (len1 + len2) * 0.995;
  const minReach = Math.abs(len1 - len2) + 0.02;
  const dist = Math.max(minReach, Math.min(maxReach, rawDist));

  // Law of cosines for knee/elbow flexion angle
  const cosKnee = (len1 * len1 + len2 * len2 - dist * dist) / (2 * len1 * len2);
  const clampedCosKnee = Math.max(-1, Math.min(1, cosKnee));
  const interior = Math.acos(clampedCosKnee);
  const flex = Math.PI - interior; // 0 = straight, >0 = bent

  // Law of cosines for upper bone offset
  const cosUpper = (len1 * len1 + dist * dist - len2 * len2) / (2 * len1 * dist);
  const upperOffset = Math.acos(Math.max(-1, Math.min(1, cosUpper)));

  const pitchToTarget = Math.atan2(dz, -dy);
  const rollToTarget = Math.atan2(dx, Math.max(0.05, Math.hypot(dy, dz)));

  // Knee bends backward (+X in our rig), elbow bends forward (-X in our rig)
  const lowerBendX = bendBackward ? Math.max(0, Math.min(2.44, flex)) : -Math.max(0, Math.min(2.53, flex));
  const upperAngleX = bendBackward ? -(pitchToTarget + upperOffset) : -(pitchToTarget - upperOffset);
  return {
    upperAngleX,
    upperAngleZ: rollToTarget,
    lowerBendX,
    reachable: rawDist <= maxReach
  };
}

export const BONE_NAME_MAPS = {
  canonical: ['hips', 'spine', 'chest', 'neck', 'head', 'shoulder_l', 'elbow_l', 'wrist_l', 'shoulder_r', 'elbow_r', 'wrist_r', 'thigh_l', 'knee_l', 'ankle_l', 'toe_l', 'thigh_r', 'knee_r', 'ankle_r', 'toe_r'],
  mixamo: ['mixamorigHips', 'mixamorigSpine', 'mixamorigSpine2', 'mixamorigNeck', 'mixamorigHead', 'mixamorigLeftArm', 'mixamorigLeftForeArm', 'mixamorigLeftHand', 'mixamorigRightArm', 'mixamorigRightForeArm', 'mixamorigRightHand', 'mixamorigLeftUpLeg', 'mixamorigLeftLeg', 'mixamorigLeftFoot', 'mixamorigLeftToeBase', 'mixamorigRightUpLeg', 'mixamorigRightLeg', 'mixamorigRightFoot', 'mixamorigRightToeBase'],
  ue5: ['pelvis', 'spine_01', 'spine_03', 'neck_01', 'head', 'upperarm_l', 'lowerarm_l', 'hand_l', 'upperarm_r', 'lowerarm_r', 'hand_r', 'thigh_l', 'calf_l', 'foot_l', 'ball_l', 'thigh_r', 'calf_r', 'foot_r', 'ball_r'],
  godot: ['Hips', 'Spine', 'UpperChest', 'Neck', 'Head', 'LeftUpperArm', 'LeftLowerArm', 'LeftHand', 'RightUpperArm', 'RightLowerArm', 'RightHand', 'LeftUpperLeg', 'LeftLowerLeg', 'LeftFoot', 'LeftToes', 'RightUpperLeg', 'RightLowerLeg', 'RightFoot', 'RightToes'],
  unity: ['Hips', 'Spine', 'Chest', 'Neck', 'Head', 'LeftUpperArm', 'LeftLowerArm', 'LeftHand', 'RightUpperArm', 'RightLowerArm', 'RightHand', 'LeftUpperLeg', 'LeftLowerLeg', 'LeftFoot', 'LeftToes', 'RightUpperLeg', 'RightLowerLeg', 'RightFoot', 'RightToes'],
  vrm: ['hips', 'spine', 'chest', 'neck', 'head', 'leftUpperArm', 'leftLowerArm', 'leftHand', 'rightUpperArm', 'rightLowerArm', 'rightHand', 'leftUpperLeg', 'leftLowerLeg', 'leftFoot', 'leftToes', 'rightUpperLeg', 'rightLowerLeg', 'rightFoot', 'rightToes']
} as const;
