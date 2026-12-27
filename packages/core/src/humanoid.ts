import * as THREE from 'three';
import type { AssetSpec, ExpressionId, HandPoseId, StyleConfig } from '@modelscaper/schema';
import { attachOutlineIfNeeded, createStyledMaterial, PHASE1_LOOKS } from './styles';
import { clampJointRadians } from './jointLimits';

export interface RiggedCharacterHandle {
  root: THREE.Group;
  bones: Record<string, THREE.Object3D>;
  sockets: Record<string, THREE.Object3D>;
  faceParts: {
    eyeL: THREE.Object3D;
    eyeR: THREE.Object3D;
    eyelidL: THREE.Mesh;
    eyelidR: THREE.Mesh;
    browL: THREE.Mesh;
    browR: THREE.Mesh;
    mouth: THREE.Mesh;
    jaw: THREE.Object3D;
  };
  fingerBones: {
    left: THREE.Object3D[][];
    right: THREE.Object3D[][];
  };
  toeBones: {
    left: THREE.Object3D[];
    right: THREE.Object3D[];
  };
  gearGroups: Record<string, THREE.Object3D>;
  weaponRefs: {
    sword?: THREE.Object3D;
    bow?: THREE.Object3D;
    bowString?: THREE.Line;
    arrow?: THREE.Object3D;
    rifle?: THREE.Object3D;
    staff?: THREE.Object3D;
    shield?: THREE.Object3D;
    hitTrailMesh?: THREE.Mesh;
  };
  weightColorMeshes: THREE.Mesh[];
  applyExpression: (expr: ExpressionId, blinkAmount?: number, jawOpen?: number, mouthWidth?: number) => void;
  applyHandPose: (side: 'left' | 'right', pose: HandPoseId, curlOverride?: number, spreadOverride?: number) => void;
  applyToeFlex: (leftDeg: number, rightDeg: number, spread?: number) => void;
  applyEyeLookAt: (worldTarget: THREE.Vector3) => void;
  applyJointRotation: (bone: string, rx: number, ry: number, rz: number) => void;
  setWeightView: (enabled: boolean) => void;
  setWireframe: (enabled: boolean) => void;
}

export const HAND_POSE_PRESETS: Record<HandPoseId, { curl: number; indexCurl: number; thumbCurl: number; spread: number }> = {
  relaxed: { curl: 0.35, indexCurl: 0.25, thumbCurl: 0.25, spread: 0.12 },
  fist: { curl: 1.0, indexCurl: 1.0, thumbCurl: 0.9, spread: 0.0 },
  flat: { curl: 0.02, indexCurl: 0.02, thumbCurl: 0.05, spread: 0.04 },
  point: { curl: 0.95, indexCurl: 0.04, thumbCurl: 0.65, spread: 0.05 },
  pinch: { curl: 0.45, indexCurl: 0.72, thumbCurl: 0.75, spread: 0.15 },
  hook: { curl: 0.78, indexCurl: 0.78, thumbCurl: 0.2, spread: 0.06 },
  spread: { curl: 0.05, indexCurl: 0.05, thumbCurl: 0.08, spread: 0.48 },
  thumbs_up: { curl: 0.98, indexCurl: 0.98, thumbCurl: -0.35, spread: 0.05 },
  sword_grip: { curl: 0.88, indexCurl: 0.82, thumbCurl: 0.72, spread: 0.04 },
  two_hand_grip: { curl: 0.9, indexCurl: 0.85, thumbCurl: 0.78, spread: 0.03 },
  bow_grip: { curl: 0.72, indexCurl: 0.65, thumbCurl: 0.5, spread: 0.1 },
  staff_grip: { curl: 0.8, indexCurl: 0.76, thumbCurl: 0.65, spread: 0.06 },
  shield_grip: { curl: 0.92, indexCurl: 0.9, thumbCurl: 0.75, spread: 0.02 },
  ledge_grip: { curl: 0.85, indexCurl: 0.85, thumbCurl: 0.35, spread: 0.18 }
};

function makePart(
  geometry: THREE.BufferGeometry,
  hex: string,
  style: StyleConfig,
  opts: { metalness?: number; roughness?: number; emissive?: string; emissiveIntensity?: number } = {},
  weightGroupColor = '#38bdf8'
): THREE.Mesh {
  const mat = createStyledMaterial(hex, style, opts);
  const mesh = new THREE.Mesh(geometry, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.userData.originalMaterial = mat;
  mesh.userData.weightGroupColor = weightGroupColor;
  attachOutlineIfNeeded(mesh, style);
  return mesh;
}

function getSegmentsForDetail(detailLevel: AssetSpec['style']['detailLevel'], triangleTarget: number): number {
  const base = detailLevel === 'hero' ? 12 : detailLevel === 'standard' ? 9 : 6;
  if (triangleTarget <= 2500) return Math.max(5, Math.round(base * 0.55));
  if (triangleTarget <= 8000) return Math.max(7, Math.round(base * 0.78));
  if (triangleTarget >= 35000) return Math.min(24, Math.round(base * 1.6));
  return base;
}

export function buildHumanoidCharacter(spec: AssetSpec): RiggedCharacterHandle {
  const root = new THREE.Group();
  root.name = `humanoid_${spec.id}`;
  const bones: Record<string, THREE.Object3D> = {};
  const sockets: Record<string, THREE.Object3D> = {};
  const gearGroups: Record<string, THREE.Object3D> = {};
  const weightColorMeshes: THREE.Mesh[] = [];

  const style = spec.style;
  const lookMeta = PHASE1_LOOKS.find((l) => l.id === style.look) ?? PHASE1_LOOKS[0];
  const seg = getSegmentsForDetail(style.detailLevel, spec.triangleTarget);

  const isChibi = style.proportions === 'chibi';
  const isHeroic = style.proportions === 'heroic';
  const heightScale = (spec.measurements.heightM || 1.75) / 1.75;
  const shoulderScale = (spec.measurements.shoulderWidthM || 0.46) / 0.46;

  const legLen = (isChibi ? 0.48 : 0.86) * heightScale;
  const torsoLen = (isChibi ? 0.36 : 0.56) * heightScale;
  const headRadius = (isChibi ? 0.21 : 0.118) * heightScale;
  const shoulderHalf = (isChibi ? 0.155 : isHeroic ? 0.215 : 0.18) * shoulderScale * heightScale;
  const upperArmLen = (isChibi ? 0.17 : 0.29) * heightScale;
  const lowerArmLen = (isChibi ? 0.15 : 0.26) * heightScale;
  const upperLegLen = legLen * 0.51;
  const lowerLegLen = legLen * 0.49;

  const skinHex = '#eab696';
  const tunicHex = spec.gear.torso === 'exo_vest' ? '#334155' : spec.gear.torso === 'cuirass' ? '#64748b' : '#2563eb';
  const pantsHex = '#1e293b';
  const bootHex = '#452b1c';
  const hairHex = style.look === 'anime' ? '#3b2868' : style.look === 'cartoon' ? '#b45309' : '#2c1e16';

  const registerMesh = (m: THREE.Mesh) => {
    weightColorMeshes.push(m);
    return m;
  };

  // HIPS (Root of articulated skeleton, Y-up, +Z forward)
  const hips = new THREE.Group();
  hips.name = 'hips';
  hips.position.set(0, legLen + 0.06, 0);
  root.add(hips);
  bones.hips = hips;

  const pelvisMesh = registerMesh(
    makePart(new THREE.CapsuleGeometry(0.115 * shoulderScale, 0.06, Math.max(4, seg / 2), seg), pantsHex, style, { roughness: 0.7 }, '#f97316')
  );
  pelvisMesh.rotation.z = Math.PI / 2;
  hips.add(pelvisMesh);

  // SPINE & CHEST
  const spine = new THREE.Group();
  spine.name = 'spine';
  spine.position.set(0, 0.08 * heightScale, 0);
  hips.add(spine);
  bones.spine = spine;

  const abdomenMesh = registerMesh(
    makePart(new THREE.CylinderGeometry(0.115 * shoulderScale, 0.105 * shoulderScale, torsoLen * 0.45, seg), tunicHex, style, { roughness: 0.65 }, '#22c55e')
  );
  abdomenMesh.position.y = torsoLen * 0.22;
  spine.add(abdomenMesh);

  const chest = new THREE.Group();
  chest.name = 'chest';
  chest.position.set(0, torsoLen * 0.46, 0);
  spine.add(chest);
  bones.chest = chest;

  const chestMesh = registerMesh(
    makePart(
      new THREE.CylinderGeometry(0.145 * shoulderScale * (isHeroic ? 1.15 : 1), 0.115 * shoulderScale, torsoLen * 0.56, seg),
      tunicHex,
      style,
      { roughness: spec.gear.torso === 'cuirass' ? 0.3 : 0.62, metalness: spec.gear.torso === 'cuirass' ? 0.72 : 0.08 },
      '#3b82f6'
    )
  );
  chestMesh.position.y = torsoLen * 0.28;
  chest.add(chestMesh);

  // Back socket & cape
  const backSocket = new THREE.Group();
  backSocket.name = 'socket_back';
  backSocket.position.set(0, torsoLen * 0.38, -0.14);
  chest.add(backSocket);
  sockets.back = backSocket;

  if (spec.gear.cape) {
    const capeGroup = new THREE.Group();
    const capeMesh = registerMesh(
      makePart(new THREE.BoxGeometry(0.38 * shoulderScale, torsoLen * 1.45, 0.025), '#991b1b', style, { roughness: 0.85 }, '#ef4444')
    );
    capeMesh.position.set(0, -torsoLen * 0.62, -0.05);
    capeMesh.rotation.x = 0.14;
    capeGroup.add(capeMesh);
    backSocket.add(capeGroup);
    gearGroups.cape = capeGroup;
  }

  // NECK & HEAD
  const neck = new THREE.Group();
  neck.name = 'neck';
  neck.position.set(0, torsoLen * 0.58, 0);
  chest.add(neck);
  bones.neck = neck;

  const neckMesh = registerMesh(
    makePart(new THREE.CylinderGeometry(0.045, 0.055, 0.09 * heightScale, Math.max(8, seg)), skinHex, style, { roughness: 0.58 }, '#a855f7')
  );
  neckMesh.position.y = 0.045 * heightScale;
  neck.add(neckMesh);

  const head = new THREE.Group();
  head.name = 'head';
  head.position.set(0, 0.09 * heightScale, 0);
  neck.add(head);
  bones.head = head;

  const headSocket = new THREE.Group();
  headSocket.name = 'socket_head';
  headSocket.position.set(0, headRadius * 1.2, 0);
  head.add(headSocket);
  sockets.head = headSocket;

  const headGeo = new THREE.SphereGeometry(headRadius, seg, seg);
  headGeo.scale(0.92, style.look === 'anime' ? 1.04 : 1.08, 0.96);
  const headMesh = registerMesh(makePart(headGeo, skinHex, style, { roughness: 0.55 }, '#ec4899'));
  headMesh.position.y = headRadius * 0.95;
  head.add(headMesh);

  // Style-reactive hair geometry (Anime clumps, Cartoon sculpt, Realistic crown, Soft bob)
  const hairGroup = new THREE.Group();
  hairGroup.position.set(0, headRadius * 1.05, -headRadius * 0.08);
  head.add(hairGroup);

  const crown = registerMesh(
    makePart(new THREE.SphereGeometry(headRadius * 1.04, seg, seg, 0, Math.PI * 2, 0, Math.PI * 0.62), hairHex, style, { roughness: 0.45 }, '#f43f5e')
  );
  hairGroup.add(crown);

  if (lookMeta.hairStyle === 'anime_clumps' || lookMeta.hairStyle === 'manga_ink') {
    for (let i = -2; i <= 2; i++) {
      const spike = registerMesh(
        makePart(new THREE.ConeGeometry(headRadius * 0.22, headRadius * 0.85, 6), hairHex, style, { roughness: 0.35 }, '#f43f5e')
      );
      spike.position.set(i * headRadius * 0.3, headRadius * 0.25, headRadius * 0.88 - Math.abs(i) * 0.02);
      spike.rotation.x = Math.PI * 0.82;
      spike.rotation.z = -i * 0.16;
      hairGroup.add(spike);
    }
    // Anime specular highlight band
    const band = makePart(
      new THREE.TorusGeometry(headRadius * 0.88, headRadius * 0.04, 6, 16, Math.PI * 0.65),
      '#e9d5ff',
      style,
      { emissive: '#c084fc', emissiveIntensity: 0.35 }
    );
    band.rotation.x = Math.PI * 0.44;
    band.rotation.z = Math.PI * 0.18;
    band.position.set(0, headRadius * 0.42, headRadius * 0.16);
    hairGroup.add(band);
  } else if (lookMeta.hairStyle === 'cartoon_sculpt') {
    const pompadour = registerMesh(
      makePart(new THREE.CapsuleGeometry(headRadius * 0.45, headRadius * 0.6, 6, 12), hairHex, style, { roughness: 0.5 }, '#f43f5e')
    );
    pompadour.rotation.z = Math.PI / 2;
    pompadour.position.set(0, headRadius * 0.85, headRadius * 0.42);
    hairGroup.add(pompadour);
  }

  // Helmet / Hood / Visor gear
  if (spec.gear.head !== 'none') {
    const headGear = new THREE.Group();
    if (spec.gear.head === 'helm') {
      const helm = registerMesh(
        makePart(new THREE.SphereGeometry(headRadius * 1.15, seg, seg, 0, Math.PI * 2, 0, Math.PI * 0.58), '#94a3b8', style, { metalness: 0.82, roughness: 0.25 })
      );
      helm.position.y = headRadius * 1.05;
      headGear.add(helm);
    } else if (spec.gear.head === 'visor') {
      const visor = registerMesh(
        makePart(new THREE.BoxGeometry(headRadius * 1.65, headRadius * 0.42, headRadius * 0.65), '#06b6d4', style, { metalness: 0.7, roughness: 0.15, emissive: '#0891b2', emissiveIntensity: 0.45 })
      );
      visor.position.set(0, headRadius * 1.02, headRadius * 0.75);
      headGear.add(visor);
    } else if (spec.gear.head === 'hood') {
      const hood = registerMesh(
        makePart(new THREE.ConeGeometry(headRadius * 1.38, headRadius * 2.1, seg), '#1e3a8a', style, { roughness: 0.85 })
      );
      hood.position.set(0, headRadius * 1.25, -headRadius * 0.12);
      hood.rotation.x = -0.25;
      headGear.add(hood);
    }
    head.add(headGear);
    gearGroups.head = headGear;
  }

  // EYES (separate bones, style-scaled) + EYELIDS + BROWS + JAW/MOUTH
  const eyeScale = lookMeta.eyeScaleMultiplier * style.eyeScale;
  const eyeRadius = headRadius * 0.155 * Math.min(1.8, eyeScale);
  const eyeOffsetX = headRadius * 0.34;
  const eyeY = headRadius * 1.02;
  const eyeZ = headRadius * 0.82;

  const buildEye = (side: -1 | 1) => {
    const eyePivot = new THREE.Group();
    eyePivot.name = side < 0 ? 'eye_r' : 'eye_l';
    eyePivot.position.set(side * eyeOffsetX, eyeY, eyeZ);
    head.add(eyePivot);

    const sclera = makePart(new THREE.SphereGeometry(eyeRadius, 12, 12), '#ffffff', style, { roughness: 0.15 });
    eyePivot.add(sclera);

    const irisColor = style.look === 'anime' ? '#38bdf8' : style.look === 'manga' ? '#18181b' : '#2563eb';
    const iris = makePart(new THREE.SphereGeometry(eyeRadius * 0.62, 10, 10), irisColor, style, { roughness: 0.1 });
    iris.position.z = eyeRadius * 0.56;
    eyePivot.add(iris);

    const pupil = makePart(new THREE.SphereGeometry(eyeRadius * 0.32, 8, 8), '#09090b', style, { roughness: 0.05 });
    pupil.position.z = eyeRadius * 0.85;
    eyePivot.add(pupil);

    // Highlight catchlight for anime/cartoon eyes
    const catchlight = new THREE.Mesh(
      new THREE.SphereGeometry(eyeRadius * 0.16, 6, 6),
      new THREE.MeshBasicMaterial({ color: '#ffffff' })
    );
    catchlight.position.set(eyeRadius * 0.22, eyeRadius * 0.24, eyeRadius * 0.96);
    eyePivot.add(catchlight);

    const lid = makePart(
      new THREE.SphereGeometry(eyeRadius * 1.12, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.52),
      skinHex,
      style,
      { roughness: 0.6 }
    );
    lid.position.set(side * eyeOffsetX, eyeY + eyeRadius * 0.08, eyeZ);
    lid.rotation.x = -0.75; // open by default
    head.add(lid);

    const brow = makePart(new THREE.BoxGeometry(eyeRadius * 2.1, eyeRadius * 0.34, eyeRadius * 0.35), hairHex, style, { roughness: 0.7 });
    brow.position.set(side * eyeOffsetX, eyeY + eyeRadius * 1.45, eyeZ + eyeRadius * 0.25);
    head.add(brow);

    return { eyePivot, lid, brow };
  };

  const leftEyeBuilt = buildEye(1);
  const rightEyeBuilt = buildEye(-1);
  bones.eye_l = leftEyeBuilt.eyePivot;
  bones.eye_r = rightEyeBuilt.eyePivot;

  // Nose (subtle in anime, sculpted in realistic)
  const noseSize = style.look === 'anime' ? headRadius * 0.06 : headRadius * 0.11;
  const nose = makePart(new THREE.ConeGeometry(noseSize, noseSize * 2.2, 6), skinHex, style, { roughness: 0.6 });
  nose.position.set(0, headRadius * 0.82, headRadius * 0.95);
  nose.rotation.x = Math.PI * 0.42;
  head.add(nose);

  // Jaw & Mouth
  const jaw = new THREE.Group();
  jaw.name = 'jaw';
  jaw.position.set(0, headRadius * 0.56, headRadius * 0.85);
  head.add(jaw);
  bones.jaw = jaw;

  const mouth = makePart(new THREE.BoxGeometry(headRadius * 0.44, headRadius * 0.1, headRadius * 0.12), '#9f1239', style, { roughness: 0.45 });
  jaw.add(mouth);

  // ARMS + HANDS + FINGERS (hero: 5 fingers x 3 joints; standard: 5 fingers x 2 joints; crowd: 1 hand joint)
  const fingerBones = { left: [] as THREE.Object3D[][], right: [] as THREE.Object3D[][] };

  const buildArm = (side: 'left' | 'right') => {
    const sign = side === 'left' ? 1 : -1;
    const suffix = side === 'left' ? 'l' : 'r';

    const shoulder = new THREE.Group();
    shoulder.name = `shoulder_${suffix}`;
    shoulder.position.set(sign * shoulderHalf, torsoLen * 0.47, 0);
    chest.add(shoulder);
    bones[`shoulder_${suffix}`] = shoulder;

    const deltoid = registerMesh(
      makePart(new THREE.SphereGeometry(0.062 * heightScale, Math.max(8, seg), Math.max(6, Math.round(seg * 0.75))), tunicHex, style, { roughness: 0.62 }, '#06b6d4')
    );
    shoulder.add(deltoid);

    const upperArmMesh = registerMesh(
      makePart(new THREE.CapsuleGeometry(0.048 * heightScale, upperArmLen * 0.72, 5, seg), tunicHex, style, { roughness: 0.65 }, '#06b6d4')
    );
    upperArmMesh.position.y = -upperArmLen * 0.5;
    shoulder.add(upperArmMesh);

    const elbow = new THREE.Group();
    elbow.name = `elbow_${suffix}`;
    elbow.position.set(0, -upperArmLen, 0);
    shoulder.add(elbow);
    bones[`elbow_${suffix}`] = elbow;

    const lowerArmMesh = registerMesh(
      makePart(new THREE.CapsuleGeometry(0.04 * heightScale, lowerArmLen * 0.72, 6, seg), skinHex, style, { roughness: 0.55 }, '#14b8a6')
    );
    lowerArmMesh.position.y = -lowerArmLen * 0.5;
    elbow.add(lowerArmMesh);

    const wrist = new THREE.Group();
    wrist.name = `wrist_${suffix}`;
    wrist.position.set(0, -lowerArmLen, 0);
    elbow.add(wrist);
    bones[`wrist_${suffix}`] = wrist;

    const palm = registerMesh(
      makePart(new THREE.BoxGeometry(0.075 * heightScale, 0.085 * heightScale, 0.032 * heightScale), skinHex, style, { roughness: 0.55 }, '#eab308')
    );
    palm.position.y = -0.042 * heightScale;
    wrist.add(palm);

    // Hand socket for weapons & shields
    const handSocket = new THREE.Group();
    handSocket.name = `socket_hand_${suffix}`;
    handSocket.position.set(0, -0.068 * heightScale, 0.035 * heightScale);
    wrist.add(handSocket);
    sockets[`hand_${suffix}`] = handSocket;

    // Articulated fingers (5 digits: thumb + 4 fingers)
    const jointsPerFinger = style.detailLevel === 'hero' ? 3 : style.detailLevel === 'standard' ? 2 : 0;
    const handChains: THREE.Object3D[][] = [];
    if (jointsPerFinger > 0) {
      for (let f = 0; f < 5; f++) {
        const isThumb = f === 0;
        const chain: THREE.Object3D[] = [];
        let parent: THREE.Object3D = wrist;
        const baseX = isThumb ? -sign * 0.042 * heightScale : (f - 2.5) * 0.019 * heightScale;
        const baseY = isThumb ? -0.035 * heightScale : -0.082 * heightScale;
        const segLen = (isThumb ? 0.022 : 0.024) * heightScale;

        for (let j = 0; j < jointsPerFinger; j++) {
          const joint = new THREE.Group();
          joint.name = `finger_${suffix}_${f}_${j}`;
          joint.position.set(j === 0 ? baseX : 0, j === 0 ? baseY : -segLen, j === 0 && isThumb ? 0.015 : 0);
          if (j === 0 && isThumb) joint.rotation.z = -sign * 0.45;
          parent.add(joint);

          const phalanx = makePart(
            new THREE.CapsuleGeometry(0.0075 * heightScale, segLen * 0.65, 4, 6),
            skinHex,
            style,
            { roughness: 0.55 },
            '#facc15'
          );
          phalanx.position.y = -segLen * 0.5;
          joint.add(phalanx);

          chain.push(joint);
          parent = joint;
        }
        handChains.push(chain);
      }
    }
    fingerBones[side] = handChains;
  };

  buildArm('left');
  buildArm('right');

  // LEGS + FEET + TOES
  const toeBones = { left: [] as THREE.Object3D[], right: [] as THREE.Object3D[] };

  const buildLeg = (side: 'left' | 'right') => {
    const sign = side === 'left' ? 1 : -1;
    const suffix = side === 'left' ? 'l' : 'r';

    const thigh = new THREE.Group();
    thigh.name = `thigh_${suffix}`;
    thigh.position.set(sign * 0.105 * shoulderScale, -0.03, 0);
    hips.add(thigh);
    bones[`thigh_${suffix}`] = thigh;

    const thighMesh = registerMesh(
      makePart(new THREE.CapsuleGeometry(0.068 * heightScale, upperLegLen * 0.72, 6, seg), pantsHex, style, { roughness: 0.7 }, '#6366f1')
    );
    thighMesh.position.y = -upperLegLen * 0.5;
    thigh.add(thighMesh);

    const knee = new THREE.Group();
    knee.name = `knee_${suffix}`;
    knee.position.set(0, -upperLegLen, 0);
    thigh.add(knee);
    bones[`knee_${suffix}`] = knee;

    const shinMesh = registerMesh(
      makePart(
        new THREE.CapsuleGeometry(0.052 * heightScale, lowerLegLen * 0.72, 6, seg),
        spec.gear.footwear === 'greaves' ? '#94a3b8' : pantsHex,
        style,
        { roughness: spec.gear.footwear === 'greaves' ? 0.3 : 0.7, metalness: spec.gear.footwear === 'greaves' ? 0.75 : 0.05 },
        '#8b5cf6'
      )
    );
    shinMesh.position.y = -lowerLegLen * 0.5;
    knee.add(shinMesh);

    const ankle = new THREE.Group();
    ankle.name = `ankle_${suffix}`;
    ankle.position.set(0, -lowerLegLen, 0);
    knee.add(ankle);
    bones[`ankle_${suffix}`] = ankle;

    const footColor = spec.gear.footwear === 'barefoot' ? skinHex : spec.gear.footwear === 'greaves' ? '#64748b' : bootHex;
    const footMesh = registerMesh(
      makePart(new THREE.BoxGeometry(0.088 * heightScale, 0.062 * heightScale, 0.17 * heightScale), footColor, style, { roughness: 0.65 }, '#ec4899')
    );
    footMesh.position.set(0, -0.03 * heightScale, 0.045 * heightScale);
    ankle.add(footMesh);

    const toeGroup = new THREE.Group();
    toeGroup.name = `toe_${suffix}`;
    toeGroup.position.set(0, -0.04 * heightScale, 0.13 * heightScale);
    ankle.add(toeGroup);
    bones[`toe_${suffix}`] = toeGroup;

    if (style.detailLevel === 'hero' && spec.gear.footwear === 'barefoot') {
      for (let t = 0; t < 5; t++) {
        const toePivot = new THREE.Group();
        toePivot.position.set((t - 2) * 0.017 * heightScale, 0, 0);
        const toeMesh = makePart(
          new THREE.CapsuleGeometry((t === 0 ? 0.009 : 0.0065) * heightScale, 0.025 * heightScale, 4, 6),
          skinHex,
          style,
          { roughness: 0.55 }
        );
        toeMesh.rotation.x = Math.PI / 2;
        toeMesh.position.z = 0.018 * heightScale;
        toePivot.add(toeMesh);
        toeGroup.add(toePivot);
        toeBones[side].push(toePivot);
      }
    } else {
      const toeCap = makePart(new THREE.BoxGeometry(0.084 * heightScale, 0.042 * heightScale, 0.068 * heightScale), footColor, style, { roughness: 0.6 });
      toeCap.position.set(0, 0.005, 0.032 * heightScale);
      toeGroup.add(toeCap);
      toeBones[side].push(toeGroup);
    }
  };

  buildLeg('left');
  buildLeg('right');

  // WEAPONS & OFF-HAND GEAR IN SOCKETS
  const weaponRefs: RiggedCharacterHandle['weaponRefs'] = {};
  const mainSocket = sockets.hand_r;
  const offSocket = sockets.hand_l;

  if (spec.gear.mainHand === 'sword' || spec.gear.mainHand === 'greatsword') {
    const isGreat = spec.gear.mainHand === 'greatsword';
    const swordGroup = new THREE.Group();
    const bladeLen = isGreat ? 1.25 : 0.85;
    const handle = makePart(new THREE.CylinderGeometry(0.016, 0.016, isGreat ? 0.3 : 0.2, 8), '#5c3a21', style, { roughness: 0.8 });
    handle.rotation.x = Math.PI / 2;
    const guard = makePart(new THREE.BoxGeometry(isGreat ? 0.28 : 0.18, 0.035, 0.035), '#d97706', style, { metalness: 0.8, roughness: 0.25 });
    guard.position.z = isGreat ? 0.15 : 0.1;
    const blade = makePart(new THREE.BoxGeometry(isGreat ? 0.085 : 0.055, 0.016, bladeLen), '#e2e8f0', style, { metalness: 0.88, roughness: 0.18 });
    blade.position.z = (isGreat ? 0.15 : 0.1) + bladeLen * 0.5;
    // Swept hit-volume ribbon (shown during attacks)
    const trailMat = new THREE.MeshBasicMaterial({ color: '#38bdf8', transparent: true, opacity: 0.0, side: THREE.DoubleSide });
    const trail = new THREE.Mesh(new THREE.PlaneGeometry(0.32, bladeLen), trailMat);
    trail.position.set(0, 0.08, blade.position.z);
    trail.rotation.x = Math.PI / 2;
    swordGroup.add(handle, guard, blade, trail);
    mainSocket.add(swordGroup);
    weaponRefs.sword = swordGroup;
    weaponRefs.hitTrailMesh = trail;
  } else if (spec.gear.mainHand === 'bow') {
    const bowGroup = new THREE.Group();
    const bowArc = makePart(new THREE.TorusGeometry(0.58, 0.02, 8, 20, Math.PI * 1.1), '#92400e', style, { roughness: 0.65 });
    bowArc.rotation.z = -Math.PI * 0.55;
    bowArc.rotation.y = Math.PI / 2;
    bowGroup.add(bowArc);
    const stringPts = [new THREE.Vector3(0, 0.56, 0), new THREE.Vector3(0, 0, -0.08), new THREE.Vector3(0, -0.56, 0)];
    const stringGeo = new THREE.BufferGeometry().setFromPoints(stringPts);
    const bowString = new THREE.Line(stringGeo, new THREE.LineBasicMaterial({ color: '#f8fafc' }));
    bowGroup.add(bowString);
    const arrow = makePart(new THREE.CylinderGeometry(0.006, 0.006, 0.72, 6), '#cbd5e1', style, { metalness: 0.5 });
    arrow.rotation.x = Math.PI / 2;
    arrow.position.z = 0.25;
    bowGroup.add(arrow);
    offSocket.add(bowGroup);
    weaponRefs.bow = bowGroup;
    weaponRefs.bowString = bowString;
    weaponRefs.arrow = arrow;
  } else if (spec.gear.mainHand === 'rifle') {
    const rifleGroup = new THREE.Group();
    const body = makePart(new THREE.BoxGeometry(0.055, 0.095, 0.58), '#334155', style, { metalness: 0.6, roughness: 0.35 });
    body.position.z = 0.22;
    const barrel = makePart(new THREE.CylinderGeometry(0.015, 0.015, 0.42, 8), '#0f172a', style, { metalness: 0.85, roughness: 0.25 });
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.02, 0.64);
    const mag = makePart(new THREE.BoxGeometry(0.036, 0.16, 0.075), '#1e293b', style, { metalness: 0.5 });
    mag.position.set(0, -0.1, 0.28);
    mag.rotation.x = 0.2;
    rifleGroup.add(body, barrel, mag);
    mainSocket.add(rifleGroup);
    weaponRefs.rifle = rifleGroup;
  } else if (spec.gear.mainHand === 'staff') {
    const staffGroup = new THREE.Group();
    const pole = makePart(new THREE.CylinderGeometry(0.018, 0.022, 1.85, 8), '#78350f', style, { roughness: 0.75 });
    pole.rotation.x = Math.PI / 2;
    pole.position.z = 0.35;
    const orb = makePart(new THREE.IcosahedronGeometry(0.085, 1), '#a855f7', style, { emissive: '#9333ea', emissiveIntensity: 0.9, roughness: 0.1 });
    orb.position.z = 1.32;
    staffGroup.add(pole, orb);
    mainSocket.add(staffGroup);
    weaponRefs.staff = staffGroup;
  }

  if (spec.gear.offHand === 'shield') {
    const shield = makePart(new THREE.CylinderGeometry(0.32, 0.28, 0.045, 12), '#1d4ed8', style, { metalness: 0.65, roughness: 0.3 });
    shield.rotation.x = Math.PI / 2;
    shield.position.set(0.04, 0, 0.06);
    offSocket.add(shield);
    weaponRefs.shield = shield;
  } else if (spec.gear.offHand === 'torch') {
    const torchGroup = new THREE.Group();
    const stick = makePart(new THREE.CylinderGeometry(0.018, 0.014, 0.42, 8), '#78350f', style);
    const flame = makePart(new THREE.ConeGeometry(0.055, 0.14, 8), '#fb923c', style, { emissive: '#f97316', emissiveIntensity: 1.4 });
    flame.position.y = 0.25;
    torchGroup.add(stick, flame);
    offSocket.add(torchGroup);
  }

  const faceParts = {
    eyeL: leftEyeBuilt.eyePivot,
    eyeR: rightEyeBuilt.eyePivot,
    eyelidL: leftEyeBuilt.lid,
    eyelidR: rightEyeBuilt.lid,
    browL: leftEyeBuilt.brow,
    browR: rightEyeBuilt.brow,
    mouth,
    jaw
  };

  const applyExpression = (expr: ExpressionId, blinkAmount = 0, jawOpen = 0, mouthWidth = 1) => {
    let lidPitch = -0.75;
    let browZ = 0;
    let browYOffset = 0;
    let mouthScaleX = 1.0;
    let mouthScaleY = 1.0;
    let mouthCurveZ = 0;

    switch (expr) {
      case 'happy':
        browYOffset = 0.008;
        mouthScaleX = 1.38;
        mouthScaleY = 1.4;
        break;
      case 'sad':
        browZ = 0.28;
        browYOffset = -0.004;
        mouthScaleX = 0.8;
        break;
      case 'angry':
        browZ = -0.36;
        browYOffset = -0.01;
        lidPitch = -0.45;
        mouthScaleX = 1.15;
        mouthScaleY = 0.85;
        break;
      case 'afraid':
        browZ = 0.24;
        browYOffset = 0.014;
        lidPitch = -0.95;
        mouthScaleX = 0.85;
        mouthScaleY = 2.1;
        break;
      case 'surprised':
        browYOffset = 0.018;
        lidPitch = -1.0;
        mouthScaleX = 0.72;
        mouthScaleY = 2.6;
        break;
      case 'disgusted':
        browZ = -0.25;
        lidPitch = -0.35;
        mouthScaleX = 0.9;
        mouthCurveZ = 0.22;
        break;
      case 'pain':
        browZ = 0.3;
        lidPitch = -0.15;
        mouthScaleX = 1.3;
        mouthScaleY = 1.9;
        break;
      case 'effort':
        browZ = -0.3;
        lidPitch = -0.35;
        mouthScaleX = 1.35;
        mouthScaleY = 1.45;
        break;
      case 'smirk':
        browZ = -0.12;
        mouthCurveZ = 0.28;
        mouthScaleX = 1.15;
        break;
      case 'focused':
        browZ = -0.2;
        lidPitch = -0.5;
        break;
      case 'tired':
        lidPitch = -0.25;
        browYOffset = -0.008;
        break;
      case 'dead':
        lidPitch = 0.12;
        mouthScaleY = 1.8;
        break;
      default:
        break;
    }

    const finalLid = THREE.MathUtils.lerp(lidPitch, 0.12, Math.max(0, Math.min(1, blinkAmount)));
    faceParts.eyelidL.rotation.x = finalLid;
    faceParts.eyelidR.rotation.x = finalLid;
    faceParts.browL.rotation.z = -browZ;
    faceParts.browR.rotation.z = browZ;
    faceParts.browL.position.y = eyeY + eyeRadius * 1.45 + browYOffset;
    faceParts.browR.position.y = eyeY + eyeRadius * 1.45 + browYOffset;

    const speechY = 1 + jawOpen * 3.1;
    faceParts.mouth.scale.set(mouthScaleX * mouthWidth, Math.max(0.55, mouthScaleY * speechY), 1);
    faceParts.mouth.rotation.z = mouthCurveZ;
    faceParts.jaw.position.y = headRadius * 0.56 - jawOpen * headRadius * 0.12;
  };

  const applyHandPose = (side: 'left' | 'right', pose: HandPoseId, curlOverride?: number, spreadOverride?: number) => {
    const preset = HAND_POSE_PRESETS[pose] ?? HAND_POSE_PRESETS.relaxed;
    const chains = fingerBones[side];
    const sign = side === 'left' ? 1 : -1;
    for (let f = 0; f < chains.length; f++) {
      const chain = chains[f];
      const isThumb = f === 0;
      const isIndex = f === 1;
      const baseCurl = curlOverride ?? (isThumb ? preset.thumbCurl : isIndex ? preset.indexCurl : preset.curl);
      const spread = spreadOverride ?? preset.spread;

      chain.forEach((joint, j) => {
        if (isThumb) {
          joint.rotation.x = baseCurl * (j === 0 ? 0.55 : 0.85);
          if (j === 0) joint.rotation.z = -sign * (0.45 - baseCurl * 0.35);
        } else {
          // Anatomical finger joint limits (90 / 100 / 75 deg)
          const maxAngles = [1.57, 1.74, 1.31];
          joint.rotation.x = Math.max(-0.08, Math.min(maxAngles[j] ?? 1.3, baseCurl * (maxAngles[j] ?? 1.3)));
          if (j === 0) {
            joint.rotation.z = (f - 2.5) * spread * 0.42;
          }
        }
      });
    }
  };

  const applyToeFlex = (leftDeg: number, rightDeg: number, spread = 0) => {
    const lRad = THREE.MathUtils.degToRad(Math.max(-65, Math.min(40, leftDeg)));
    const rRad = THREE.MathUtils.degToRad(Math.max(-65, Math.min(40, rightDeg)));
    toeBones.left.forEach((t, idx) => {
      t.rotation.x = lRad;
      if (toeBones.left.length > 1) t.rotation.y = (idx - 2) * spread * 0.15;
    });
    toeBones.right.forEach((t, idx) => {
      t.rotation.x = rRad;
      if (toeBones.right.length > 1) t.rotation.y = (idx - 2) * spread * 0.15;
    });
  };

  const applyEyeLookAt = (worldTarget: THREE.Vector3) => {
    const localTarget = head.worldToLocal(worldTarget.clone());
    const yaw = THREE.MathUtils.clamp(Math.atan2(localTarget.x, Math.max(0.25, localTarget.z)), -0.61, 0.61);
    const pitch = THREE.MathUtils.clamp(-Math.atan2(localTarget.y - eyeY, Math.max(0.25, localTarget.z)), -0.44, 0.52);
    // Subtle vergence for near targets
    const dist = Math.max(0.4, localTarget.length());
    const vergence = THREE.MathUtils.clamp(0.06 / dist, 0, 0.12);
    faceParts.eyeL.rotation.set(pitch, yaw - vergence, 0);
    faceParts.eyeR.rotation.set(pitch, yaw + vergence, 0);
  };

  const applyJointRotation = (bone: string, rx: number, ry: number, rz: number) => {
    const target = bones[bone];
    if (!target) return;
    const clamped = clampJointRadians(bone, rx, ry, rz, spec.jointLimitProfile);
    target.rotation.set(clamped.x, clamped.y, clamped.z);
  };

  const setWeightView = (enabled: boolean) => {
    for (const mesh of weightColorMeshes) {
      if (enabled) {
        mesh.material = new THREE.MeshBasicMaterial({ color: mesh.userData.weightGroupColor || '#38bdf8' });
      } else if (mesh.userData.originalMaterial) {
        mesh.material = mesh.userData.originalMaterial;
      }
    }
  };

  const setWireframe = (enabled: boolean) => {
    for (const mesh of weightColorMeshes) {
      const mat = mesh.material as THREE.MeshStandardMaterial | THREE.MeshToonMaterial;
      if ('wireframe' in mat) mat.wireframe = enabled;
    }
  };

  applyExpression(spec.expression);
  applyHandPose('left', spec.handPoseLeft);
  applyHandPose('right', spec.handPoseRight);

  return {
    root,
    bones,
    sockets,
    faceParts,
    fingerBones,
    toeBones,
    gearGroups,
    weaponRefs,
    weightColorMeshes,
    applyExpression,
    applyHandPose,
    applyToeFlex,
    applyEyeLookAt,
    applyJointRotation,
    setWeightView,
    setWireframe
  };
}
