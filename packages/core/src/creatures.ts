import * as THREE from 'three';
import type { StyleConfig } from '@modelscaper/schema';
import { attachOutlineIfNeeded, createStyledMaterial } from './styles';

export type UniversalCreatureKind = 'bird' | 'dragon' | 'spider' | 'fish' | 'horse' | 'robot';
export type CreatureClipMode = 'idle' | 'move' | 'attack';

export interface CreatureRigHandle {
  root: THREE.Group;
  bones: Record<string, THREE.Object3D>;
  update: (timeSec: number, clipMode?: CreatureClipMode) => void;
  setWireframe: (enabled: boolean) => void;
}

interface PartOpts {
  metalness?: number;
  roughness?: number;
  emissive?: string;
  emissiveIntensity?: number;
  outline?: boolean;
  doubleSided?: boolean;
  opacity?: number;
}

function createBuilderContext(style: StyleConfig) {
  const meshes: THREE.Mesh[] = [];
  const matCache = new Map<string, THREE.Material>();

  const getMat = (hex: string, opts: PartOpts = {}): THREE.Material => {
    const key = [
      hex,
      opts.metalness ?? '',
      opts.roughness ?? '',
      opts.emissive ?? '',
      opts.emissiveIntensity ?? '',
      opts.doubleSided ? '2s' : '1s',
      opts.opacity ?? 1
    ].join('|');
    const cached = matCache.get(key);
    if (cached) return cached;

    const mat = createStyledMaterial(hex, style, {
      metalness: opts.metalness,
      roughness: opts.roughness,
      emissive: opts.emissive,
      emissiveIntensity: opts.emissiveIntensity
    });
    if (opts.doubleSided) {
      mat.side = THREE.DoubleSide;
    }
    if (opts.opacity !== undefined && opts.opacity < 1) {
      mat.transparent = true;
      mat.opacity = opts.opacity;
    }
    matCache.set(key, mat);
    return mat;
  };

  const mk = (geo: THREE.BufferGeometry, hex: string, opts: PartOpts = {}): THREE.Mesh => {
    const mat = getMat(hex, opts);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    if (opts.outline !== false) {
      attachOutlineIfNeeded(mesh, style);
    }
    meshes.push(mesh);
    return mesh;
  };

  const setWireframe = (enabled: boolean) => {
    for (const m of meshes) {
      const mat = m.material as THREE.MeshStandardMaterial | THREE.MeshToonMaterial;
      if ('wireframe' in mat) mat.wireframe = enabled;
      for (const child of m.children) {
        if (child.userData.isOutline) child.visible = !enabled;
      }
    }
  };

  const stepTime = (timeSec: number): number =>
    style.steppedFps > 0 ? Math.floor(timeSec * style.steppedFps) / style.steppedFps : timeSec;

  return { mk, meshes, setWireframe, stepTime };
}

function createMembraneGeometry(points: [number, number, number][]): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  const vertices: number[] = [];
  for (let i = 1; i < points.length - 1; i++) {
    vertices.push(...points[0], ...points[i], ...points[i + 1]);
  }
  geo.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geo.computeVertexNormals();
  return geo;
}

/**
 * 1. BIRD — Golden Eagle / Hawk with flapping articulated wings, tail feathers, hooked beak & talons.
 * Grounded cleanly at Y=0 when perched (idle), lifts into soaring flight during move.
 */
export function buildBirdRig(style: StyleConfig, scale = 1): CreatureRigHandle {
  const root = new THREE.Group();
  root.name = 'creature_bird';
  const bones: Record<string, THREE.Object3D> = {};
  const { mk, setWireframe, stepTime } = createBuilderContext(style);

  const featherPrimary = '#78350f';
  const featherMid = '#92400e';
  const featherLight = '#f8fafc';
  const featherTip = '#1e293b';
  const beakGold = '#eab308';

  const body = new THREE.Group();
  body.name = 'body';
  body.position.set(0, 0.56, 0);
  root.add(body);
  bones.body = body;

  // Streamlined avian torso + keeled breast
  const torso = mk(new THREE.SphereGeometry(0.22, 14, 12), featherPrimary, { roughness: 0.78 });
  torso.scale.set(0.92, 0.96, 1.55);
  body.add(torso);

  const breast = mk(new THREE.SphereGeometry(0.18, 12, 10), featherMid, { roughness: 0.78 });
  breast.scale.set(0.9, 0.88, 1.15);
  breast.position.set(0, -0.04, 0.14);
  body.add(breast);

  // Neck & Head
  const neck = new THREE.Group();
  neck.name = 'neck';
  neck.position.set(0, 0.14, 0.28);
  body.add(neck);
  bones.neck = neck;

  const neckFeathers = mk(new THREE.CylinderGeometry(0.085, 0.125, 0.2, 10), featherLight, { roughness: 0.75 });
  neckFeathers.position.set(0, 0.08, 0.04);
  neckFeathers.rotation.x = 0.28;
  neck.add(neckFeathers);

  const head = new THREE.Group();
  head.name = 'head';
  head.position.set(0, 0.19, 0.09);
  neck.add(head);
  bones.head = head;

  const skull = mk(new THREE.SphereGeometry(0.115, 12, 10), featherLight, { roughness: 0.72 });
  skull.scale.set(0.94, 0.9, 1.18);
  head.add(skull);

  // Crown crest feathers
  for (let i = 0; i < 3; i++) {
    const crest = mk(new THREE.ConeGeometry(0.028, 0.11, 5), featherLight, { roughness: 0.76 });
    crest.position.set((i - 1) * 0.03, 0.08, -0.07);
    crest.rotation.x = -0.95;
    head.add(crest);
  }

  // Fierce eyes + brow ridges
  for (const side of [-1, 1]) {
    const eye = mk(new THREE.SphereGeometry(0.024, 8, 8), '#f59e0b', {
      roughness: 0.25,
      emissive: '#d97706',
      emissiveIntensity: 0.25
    });
    eye.position.set(side * 0.075, 0.025, 0.07);
    head.add(eye);

    const pupil = mk(new THREE.SphereGeometry(0.012, 6, 6), '#09090b', { roughness: 0.1, outline: false });
    pupil.position.set(side * 0.089, 0.026, 0.082);
    head.add(pupil);

    const brow = mk(new THREE.BoxGeometry(0.045, 0.018, 0.06), featherLight, { roughness: 0.78 });
    brow.position.set(side * 0.068, 0.052, 0.07);
    brow.rotation.z = side * -0.22;
    head.add(brow);
  }

  // Hooked eagle beak (upper + articulated lower)
  const beakUpper = mk(new THREE.ConeGeometry(0.048, 0.16, 6), beakGold, { roughness: 0.38, metalness: 0.12 });
  beakUpper.rotation.x = Math.PI * 0.56;
  beakUpper.position.set(0, 0.005, 0.175);
  head.add(beakUpper);

  const beakHook = mk(new THREE.ConeGeometry(0.025, 0.085, 5), '#ca8a04', { roughness: 0.35 });
  beakHook.rotation.x = Math.PI * 0.92;
  beakHook.position.set(0, -0.03, 0.245);
  head.add(beakHook);

  const jaw = new THREE.Group();
  jaw.name = 'jaw';
  jaw.position.set(0, -0.028, 0.1);
  head.add(jaw);
  bones.jaw = jaw;
  const beakLower = mk(new THREE.ConeGeometry(0.032, 0.11, 5), '#ca8a04', { roughness: 0.42 });
  beakLower.rotation.x = Math.PI * 0.5;
  beakLower.position.set(0, -0.01, 0.055);
  jaw.add(beakLower);

  // Fan of tail feathers
  const tail = new THREE.Group();
  tail.name = 'tail';
  tail.position.set(0, -0.02, -0.31);
  body.add(tail);
  bones.tail = tail;

  for (let i = -2; i <= 2; i++) {
    const feather = mk(
      new THREE.BoxGeometry(0.075, 0.014, 0.42),
      Math.abs(i) === 2 ? featherTip : featherLight,
      { roughness: 0.78 }
    );
    const yaw = i * 0.17;
    feather.rotation.y = yaw;
    feather.position.set(Math.sin(yaw) * 0.18, -Math.abs(i) * 0.006, -0.2);
    tail.add(feather);
  }

  // Articulated 3-segment Wings (Left & Right)
  for (const side of [-1, 1]) {
    const tag = side === -1 ? 'l' : 'r';

    const shoulder = new THREE.Group();
    shoulder.name = `wing_${tag}_shoulder`;
    shoulder.position.set(side * 0.18, 0.08, 0.06);
    body.add(shoulder);
    bones[shoulder.name] = shoulder;

    const upperArm = mk(new THREE.BoxGeometry(0.36, 0.055, 0.22), featherPrimary, { roughness: 0.78 });
    upperArm.position.set(side * 0.17, 0, -0.02);
    shoulder.add(upperArm);

    const elbow = new THREE.Group();
    elbow.name = `wing_${tag}_elbow`;
    elbow.position.set(side * 0.34, 0, 0);
    shoulder.add(elbow);
    bones[elbow.name] = elbow;

    const foreArm = mk(new THREE.BoxGeometry(0.38, 0.042, 0.2), featherMid, { roughness: 0.78 });
    foreArm.position.set(side * 0.18, 0, -0.03);
    elbow.add(foreArm);

    // Secondary feathers trailing off forearm
    for (let f = 0; f < 4; f++) {
      const sec = mk(new THREE.BoxGeometry(0.085, 0.014, 0.28), featherPrimary, { roughness: 0.8 });
      sec.position.set(side * (0.05 + f * 0.095), -0.008, -0.17);
      elbow.add(sec);
    }

    const wrist = new THREE.Group();
    wrist.name = `wing_${tag}_wrist`;
    wrist.position.set(side * 0.36, 0, 0.01);
    elbow.add(wrist);
    bones[wrist.name] = wrist;

    // 5 fanned primary flight feathers
    for (let p = 0; p < 5; p++) {
      const len = 0.44 - p * 0.045;
      const prim = mk(new THREE.BoxGeometry(len, 0.014, 0.072), featherTip, { roughness: 0.76 });
      const spread = -0.1 - p * 0.16;
      prim.rotation.y = side * spread;
      prim.position.set(side * (len * 0.46 * Math.cos(spread)), -p * 0.004, -0.04 - p * 0.048);
      wrist.add(prim);
    }
  }

  // Articulated Legs & Talons resting at Y = 0
  // body.y = 0.56 -> legUpper at -0.14 (y=0.42) -> legLower at -0.18 (y=0.24) -> foot at -0.21 (y=0.03, sole at Y=0)
  for (const side of [-1, 1]) {
    const tag = side === -1 ? 'l' : 'r';

    const legUpper = new THREE.Group();
    legUpper.name = `leg_${tag}_upper`;
    legUpper.position.set(side * 0.11, -0.14, 0.02);
    body.add(legUpper);
    bones[legUpper.name] = legUpper;

    const thigh = mk(new THREE.CapsuleGeometry(0.052, 0.12, 5, 8), featherPrimary, { roughness: 0.8 });
    thigh.position.set(0, -0.08, 0);
    legUpper.add(thigh);

    const legLower = new THREE.Group();
    legLower.name = `leg_${tag}_lower`;
    legLower.position.set(0, -0.18, 0);
    legUpper.add(legLower);
    bones[legLower.name] = legLower;

    const tarsus = mk(new THREE.CylinderGeometry(0.02, 0.018, 0.21, 7), beakGold, { roughness: 0.5 });
    tarsus.position.set(0, -0.105, 0);
    legLower.add(tarsus);

    const foot = new THREE.Group();
    foot.name = `foot_${tag}`;
    foot.position.set(0, -0.21, 0);
    legLower.add(foot);
    bones[foot.name] = foot;

    // 3 forward talons + 1 rear hallux resting cleanly at Y=0
    for (const a of [-0.42, 0, 0.42]) {
      const toe = mk(new THREE.CylinderGeometry(0.011, 0.008, 0.11, 6), beakGold, { roughness: 0.5 });
      toe.rotation.x = Math.PI / 2;
      toe.rotation.z = -a;
      toe.position.set(Math.sin(a) * 0.052, -0.016, Math.cos(a) * 0.052);
      foot.add(toe);

      const claw = mk(new THREE.ConeGeometry(0.009, 0.045, 5), featherTip, { roughness: 0.35 });
      claw.rotation.x = Math.PI * 0.72;
      claw.position.set(Math.sin(a) * 0.11, -0.022, Math.cos(a) * 0.11);
      foot.add(claw);
    }
    const backToe = mk(new THREE.CylinderGeometry(0.01, 0.008, 0.08, 6), beakGold, { roughness: 0.5 });
    backToe.rotation.x = Math.PI / 2;
    backToe.position.set(0, -0.016, -0.04);
    foot.add(backToe);
  }

  root.scale.setScalar(scale);

  const update = (timeSec: number, clipMode: CreatureClipMode = 'idle') => {
    const t = stepTime(timeSec);
    const wlS = bones.wing_l_shoulder;
    const wlE = bones.wing_l_elbow;
    const wlW = bones.wing_l_wrist;
    const wrS = bones.wing_r_shoulder;
    const wrE = bones.wing_r_elbow;
    const wrW = bones.wing_r_wrist;
    const llU = bones.leg_l_upper;
    const lrU = bones.leg_r_upper;
    const llL = bones.leg_l_lower;
    const lrL = bones.leg_r_lower;

    if (clipMode === 'idle') {
      // Perched cleanly at Y=0, alert head scan, neatly folded wings
      body.position.set(0, 0.56 + Math.sin(t * 2.4) * 0.012, 0);
      body.rotation.set(-0.22 + Math.sin(t * 2.4) * 0.02, 0, 0);

      neck.rotation.set(0.2, Math.sin(t * 1.1) * 0.25, 0);
      head.rotation.set(Math.sin(t * 1.7) * 0.06, Math.sin(t * 0.9) * 0.35, Math.sin(t * 1.3) * 0.08);
      jaw.rotation.x = 0;

      // Folded wings tucked snugly against body
      const twitch = Math.sin(t * 3.1) * 0.03;
      wlS.rotation.set(0.25, 1.02, -0.82 + twitch);
      wlE.rotation.set(0, -1.65, 0.25);
      wlW.rotation.set(0, 0.95, 0);

      wrS.rotation.set(0.25, -1.02, 0.82 - twitch);
      wrE.rotation.set(0, 1.65, -0.25);
      wrW.rotation.set(0, -0.95, 0);

      tail.rotation.set(-0.28 + Math.sin(t * 2.4) * 0.04, 0, 0);
      llU.rotation.set(0.22, 0, 0);
      lrU.rotation.set(0.22, 0, 0);
      llL.rotation.set(0, 0, 0);
      lrL.rotation.set(0, 0, 0);
    } else if (clipMode === 'move') {
      // Majestic flapping flight
      const flap = t * 6.2;
      body.position.set(0, 0.95 + Math.sin(flap - 0.5) * 0.13, 0);
      body.rotation.set(0.18 + Math.cos(flap) * 0.07, 0, Math.sin(t * 1.8) * 0.08);

      neck.rotation.set(-0.18, 0, 0);
      head.rotation.set(-0.08, Math.sin(t * 1.8) * 0.1, 0);
      jaw.rotation.x = 0.04;

      const sAngle = Math.sin(flap) * 0.72 + 0.12;
      const eAngle = Math.sin(flap - 0.55) * 0.48;
      const wAngle = Math.sin(flap - 1.1) * 0.35;

      wlS.rotation.set(0.08, -0.1, -sAngle);
      wlE.rotation.set(0, 0.08, -eAngle);
      wlW.rotation.set(0, 0.06, -wAngle);

      wrS.rotation.set(0.08, 0.1, sAngle);
      wrE.rotation.set(0, -0.08, eAngle);
      wrW.rotation.set(0, -0.06, wAngle);

      tail.rotation.set(0.06 + Math.sin(flap) * 0.1, 0, 0);
      // Legs tucked sleekly back in flight
      llU.rotation.set(-1.15, 0, 0);
      lrU.rotation.set(-1.15, 0, 0);
      llL.rotation.set(0.4, 0, 0);
      lrL.rotation.set(0.4, 0, 0);
    } else {
      // Attack: fierce swoop / talon & beak strike
      const strike = t * 8.5;
      body.position.set(0, 0.78 + Math.sin(strike) * 0.12, Math.sin(strike) * 0.18);
      body.rotation.set(-0.35 + Math.sin(strike) * 0.24, 0, 0);

      neck.rotation.set(0.28 + Math.sin(strike) * 0.18, 0, 0);
      head.rotation.set(0.1, 0, 0);
      jaw.rotation.x = 0.25 + Math.max(0, Math.sin(strike)) * 0.35;

      const flare = 0.55 + Math.sin(strike) * 0.52;
      wlS.rotation.set(-0.2, -0.15, -flare);
      wlE.rotation.set(0, 0.15, -0.25);
      wlW.rotation.set(0, 0.1, -0.2);

      wrS.rotation.set(-0.2, 0.15, flare);
      wrE.rotation.set(0, -0.15, 0.25);
      wrW.rotation.set(0, -0.1, 0.2);

      tail.rotation.set(-0.35, 0, 0);
      llU.rotation.set(0.75 + Math.sin(strike) * 0.45, 0, 0);
      lrU.rotation.set(0.75 + Math.sin(strike + 0.6) * 0.45, 0, 0);
      llL.rotation.set(-0.45, 0, 0);
      lrL.rotation.set(-0.45, 0, 0);
    }
  };

  update(0, 'idle');
  return { root, bones, update, setWireframe };
}

/**
 * 2. DRAGON — Winged quadruped dragon with horned head, breathing jaw, flapping bat wings,
 * 4 articulated legs & spiked tail. Grounded cleanly at Y=0.
 */
export function buildDragonRig(style: StyleConfig, scale = 1): CreatureRigHandle {
  const root = new THREE.Group();
  root.name = 'creature_dragon';
  const bones: Record<string, THREE.Object3D> = {};
  const { mk, setWireframe, stepTime } = createBuilderContext(style);

  const scalePrimary = '#991b1b';
  const scaleDark = '#7f1d1d';
  const bellyGold = '#d97706';
  const hornBone = '#fef3c7';
  const wingMembrane = '#450a0a';
  const fireGlow = '#f97316';

  const pelvis = new THREE.Group();
  pelvis.name = 'pelvis';
  pelvis.position.set(0, 0.91, -0.42);
  root.add(pelvis);
  bones.pelvis = pelvis;

  const hipMesh = mk(new THREE.CapsuleGeometry(0.24, 0.44, 6, 10), scalePrimary, { roughness: 0.62 });
  hipMesh.rotation.x = Math.PI / 2;
  pelvis.add(hipMesh);

  const spine = new THREE.Group();
  spine.name = 'spine';
  spine.position.set(0, 0.05, 0.34);
  pelvis.add(spine);
  bones.spine = spine;

  const chest = new THREE.Group();
  chest.name = 'chest';
  chest.position.set(0, 0.06, 0.34);
  spine.add(chest);
  bones.chest = chest;

  const ribcage = mk(new THREE.CapsuleGeometry(0.3, 0.52, 6, 12), scalePrimary, { roughness: 0.6 });
  ribcage.rotation.x = Math.PI / 2;
  ribcage.position.set(0, 0.02, 0.08);
  chest.add(ribcage);

  // Armored golden belly scutes
  for (let i = 0; i < 4; i++) {
    const scute = mk(new THREE.BoxGeometry(0.36 - i * 0.02, 0.08, 0.16), bellyGold, {
      roughness: 0.48,
      metalness: 0.15
    });
    scute.position.set(0, -0.22, -0.2 + i * 0.19);
    chest.add(scute);
  }

  // Dorsal spine spikes along back
  for (let i = 0; i < 5; i++) {
    const dorsal = mk(new THREE.ConeGeometry(0.045, 0.19, 5), hornBone, { roughness: 0.45 });
    dorsal.position.set(0, 0.31, -0.22 + i * 0.16);
    dorsal.rotation.x = -0.35;
    chest.add(dorsal);
  }

  // Articulated 2-segment S-curve Neck + Horned Head + Breathing Jaw
  const neck1 = new THREE.Group();
  neck1.name = 'neck_1';
  neck1.position.set(0, 0.16, 0.38);
  chest.add(neck1);
  bones.neck_1 = neck1;

  const neck1Mesh = mk(new THREE.CapsuleGeometry(0.15, 0.34, 6, 10), scalePrimary, { roughness: 0.62 });
  neck1Mesh.rotation.x = 0.52;
  neck1Mesh.position.set(0, 0.16, 0.14);
  neck1.add(neck1Mesh);

  const neck2 = new THREE.Group();
  neck2.name = 'neck_2';
  neck2.position.set(0, 0.33, 0.27);
  neck1.add(neck2);
  bones.neck_2 = neck2;

  const neck2Mesh = mk(new THREE.CapsuleGeometry(0.125, 0.3, 6, 10), scalePrimary, { roughness: 0.62 });
  neck2Mesh.rotation.x = 0.22;
  neck2Mesh.position.set(0, 0.16, 0.08);
  neck2.add(neck2Mesh);

  const neckSpine = mk(new THREE.ConeGeometry(0.038, 0.15, 5), hornBone, { roughness: 0.45 });
  neckSpine.position.set(0, 0.18, -0.04);
  neckSpine.rotation.x = -0.7;
  neck2.add(neckSpine);

  const head = new THREE.Group();
  head.name = 'head';
  head.position.set(0, 0.32, 0.16);
  neck2.add(head);
  bones.head = head;

  const cranium = mk(new THREE.BoxGeometry(0.26, 0.21, 0.32), scaleDark, { roughness: 0.56 });
  head.add(cranium);

  const upperSnout = mk(new THREE.BoxGeometry(0.19, 0.13, 0.36), scalePrimary, { roughness: 0.58 });
  upperSnout.position.set(0, -0.02, 0.28);
  head.add(upperSnout);

  const noseHorn = mk(new THREE.ConeGeometry(0.032, 0.12, 5), hornBone, { roughness: 0.42 });
  noseHorn.position.set(0, 0.08, 0.41);
  noseHorn.rotation.x = 0.35;
  head.add(noseHorn);

  // Swept-back twin horns, cheek spikes & glowing magma eyes
  for (const side of [-1, 1]) {
    const hornBase = mk(new THREE.ConeGeometry(0.048, 0.44, 6), hornBone, { roughness: 0.42 });
    hornBase.position.set(side * 0.11, 0.18, -0.18);
    hornBase.rotation.set(-0.98, side * 0.18, side * -0.25);
    head.add(hornBase);

    const cheekSpike = mk(new THREE.ConeGeometry(0.03, 0.16, 5), hornBone, { roughness: 0.45 });
    cheekSpike.position.set(side * 0.15, -0.03, -0.06);
    cheekSpike.rotation.set(-0.7, 0, side * -0.8);
    head.add(cheekSpike);

    const eye = mk(new THREE.SphereGeometry(0.035, 8, 8), fireGlow, {
      emissive: fireGlow,
      emissiveIntensity: 0.95,
      roughness: 0.2
    });
    eye.position.set(side * 0.125, 0.04, 0.1);
    head.add(eye);

    const fang = mk(new THREE.ConeGeometry(0.016, 0.075, 4), hornBone, { roughness: 0.35 });
    fang.rotation.x = Math.PI;
    fang.position.set(side * 0.07, -0.1, 0.38);
    head.add(fang);
  }

  // Articulated Jaw + Glowing Inner Fire Ember
  const jaw = new THREE.Group();
  jaw.name = 'jaw';
  jaw.position.set(0, -0.09, 0.06);
  head.add(jaw);
  bones.jaw = jaw;

  const lowerJaw = mk(new THREE.BoxGeometry(0.16, 0.075, 0.36), bellyGold, { roughness: 0.55 });
  lowerJaw.position.set(0, -0.02, 0.2);
  jaw.add(lowerJaw);

  const fireThroat = mk(new THREE.SphereGeometry(0.07, 8, 8), '#fde047', {
    emissive: fireGlow,
    emissiveIntensity: 1.2,
    outline: false
  });
  fireThroat.position.set(0, 0.02, 0.12);
  jaw.add(fireThroat);
  bones.fire_ember = fireThroat;

  // Bat-like Articulated Dragon Wings (Left & Right)
  for (const side of [-1, 1]) {
    const tag = side === -1 ? 'l' : 'r';

    const wShoulder = new THREE.Group();
    wShoulder.name = `wing_${tag}_shoulder`;
    wShoulder.position.set(side * 0.25, 0.22, 0.16);
    chest.add(wShoulder);
    bones[wShoulder.name] = wShoulder;

    const wArm = mk(new THREE.CylinderGeometry(0.042, 0.052, 0.62, 7), scaleDark, { roughness: 0.62 });
    wArm.rotation.z = side * -Math.PI / 2;
    wArm.position.set(side * 0.31, 0, 0);
    wShoulder.add(wArm);

    // Inner wing membrane attached to upper arm
    const innerMem = mk(
      createMembraneGeometry([
        [0, 0, 0],
        [side * 0.62, 0, 0],
        [side * 0.52, -0.05, -0.68],
        [0, -0.14, -0.52]
      ]),
      wingMembrane,
      { roughness: 0.72, doubleSided: true, outline: false }
    );
    wShoulder.add(innerMem);

    const wElbow = new THREE.Group();
    wElbow.name = `wing_${tag}_elbow`;
    wElbow.position.set(side * 0.62, 0, 0);
    wShoulder.add(wElbow);
    bones[wElbow.name] = wElbow;

    const wFore = mk(new THREE.CylinderGeometry(0.032, 0.04, 0.66, 7), scaleDark, { roughness: 0.62 });
    wFore.rotation.z = side * -Math.PI / 2;
    wFore.position.set(side * 0.33, 0, 0.04);
    wElbow.add(wFore);

    // Wing thumb claw spur
    const wingClaw = mk(new THREE.ConeGeometry(0.024, 0.14, 5), hornBone, { roughness: 0.4 });
    wingClaw.rotation.x = 0.5;
    wingClaw.position.set(side * 0.66, 0.04, 0.1);
    wElbow.add(wingClaw);

    const wHand = new THREE.Group();
    wHand.name = `wing_${tag}_hand`;
    wHand.position.set(side * 0.66, 0, 0.06);
    wElbow.add(wHand);
    bones[wHand.name] = wHand;

    // 3 radiating finger spars + taut bat membrane panels
    const fingerTips: [number, number, number][] = [
      [side * 0.88, 0.05, -0.12],
      [side * 0.62, -0.04, -0.62],
      [side * 0.12, -0.08, -0.84],
      [-side * 0.45, -0.06, -0.74]
    ];

    for (let f = 0; f < 3; f++) {
      const tip = fingerTips[f];
      const len = Math.hypot(tip[0], tip[1], tip[2]);
      const spar = mk(new THREE.CylinderGeometry(0.015, 0.024, len, 6), scaleDark, { roughness: 0.6 });
      const dir = new THREE.Vector3(tip[0], tip[1], tip[2]).normalize();
      spar.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
      spar.position.set(tip[0] * 0.5, tip[1] * 0.5, tip[2] * 0.5);
      wHand.add(spar);

      const nextTip = fingerTips[f + 1];
      const panel = mk(
        createMembraneGeometry([[0, 0, 0], tip, nextTip]),
        wingMembrane,
        { roughness: 0.72, doubleSided: true, outline: false }
      );
      wHand.add(panel);
    }
  }

  // 4 Articulated Quadruped Legs grounded precisely at Y = 0
  // Front leg parent = chest (world y = 0.99); Rear leg parent = pelvis (world y = 0.88)
  const buildDragonLeg = (key: string, parent: THREE.Object3D, x: number, yOff: number, z: number, upperLen: number, lowerLen: number) => {
    const upper = new THREE.Group();
    upper.name = `${key}_upper`;
    upper.position.set(x, yOff, z);
    parent.add(upper);
    bones[upper.name] = upper;

    const uMesh = mk(new THREE.CapsuleGeometry(0.095, upperLen - 0.1, 6, 10), scalePrimary, { roughness: 0.62 });
    uMesh.position.y = -upperLen * 0.5;
    upper.add(uMesh);

    const lower = new THREE.Group();
    lower.name = `${key}_lower`;
    lower.position.set(0, -upperLen, 0);
    upper.add(lower);
    bones[lower.name] = lower;

    const lMesh = mk(new THREE.CapsuleGeometry(0.072, lowerLen - 0.08, 6, 10), scaleDark, { roughness: 0.62 });
    lMesh.position.y = -lowerLen * 0.5;
    lower.add(lMesh);

    const foot = new THREE.Group();
    foot.name = `${key}_foot`;
    foot.position.set(0, -lowerLen, 0);
    lower.add(foot);
    bones[foot.name] = foot;

    const pad = mk(new THREE.BoxGeometry(0.16, 0.07, 0.2), scaleDark, { roughness: 0.65 });
    pad.position.set(0, 0.035, 0.04);
    foot.add(pad);

    for (const c of [-0.055, 0, 0.055]) {
      const claw = mk(new THREE.ConeGeometry(0.018, 0.09, 5), hornBone, { roughness: 0.4 });
      claw.rotation.x = Math.PI * 0.45;
      claw.position.set(c, 0.036, 0.16);
      foot.add(claw);
    }
  };

  // Chest is at y = 0.88 + 0.05 + 0.06 = 0.99 -> yOff = -0.11 -> hip at 0.88 -> upper 0.45 + lower 0.43 = 0.88 => Y=0!
  buildDragonLeg('fl', chest, -0.26, -0.11, 0.22, 0.45, 0.43);
  buildDragonLeg('fr', chest, 0.26, -0.11, 0.22, 0.45, 0.43);
  // Pelvis is at y = 0.88 -> yOff = -0.06 -> hip at 0.82 -> upper 0.43 + lower 0.39 = 0.82 => Y=0!
  buildDragonLeg('bl', pelvis, -0.24, -0.06, -0.1, 0.43, 0.39);
  buildDragonLeg('br', pelvis, 0.24, -0.06, -0.1, 0.43, 0.39);

  // 4-Segment Spiked Tail
  let tailParent: THREE.Object3D = pelvis;
  const tailRadii = [0.15, 0.115, 0.08, 0.045];
  const tailLens = [0.42, 0.4, 0.38, 0.36];
  for (let i = 0; i < 4; i++) {
    const seg = new THREE.Group();
    seg.name = `tail_${i + 1}`;
    seg.position.set(0, i === 0 ? 0.02 : -0.04, i === 0 ? -0.34 : -tailLens[i - 1]);
    tailParent.add(seg);
    bones[seg.name] = seg;

    const segMesh = mk(
      new THREE.CylinderGeometry(tailRadii[i] * 0.72, tailRadii[i], tailLens[i], 8),
      scalePrimary,
      { roughness: 0.62 }
    );
    segMesh.rotation.x = Math.PI / 2;
    segMesh.position.z = -tailLens[i] * 0.5;
    seg.add(segMesh);

    const spike = mk(new THREE.ConeGeometry(0.035 - i * 0.005, 0.14 - i * 0.02, 5), hornBone, { roughness: 0.45 });
    spike.position.set(0, tailRadii[i] + 0.04, -tailLens[i] * 0.5);
    spike.rotation.x = -0.4;
    seg.add(spike);

    if (i === 3) {
      // Spade/arrowhead tail blade
      const blade = mk(new THREE.ConeGeometry(0.13, 0.34, 4), scaleDark, { roughness: 0.5 });
      blade.scale.set(1.2, 1, 0.35);
      blade.rotation.x = -Math.PI / 2;
      blade.position.set(0, 0, -tailLens[i] - 0.12);
      seg.add(blade);
    }

    tailParent = seg;
  }

  root.scale.setScalar(scale);

  const update = (timeSec: number, clipMode: CreatureClipMode = 'idle') => {
    const t = stepTime(timeSec);

    if (clipMode === 'idle') {
      pelvis.position.set(0, 0.91 + Math.sin(t * 2.0) * 0.018, -0.42);
      pelvis.rotation.set(0, 0, 0);
      spine.rotation.set(Math.sin(t * 2.0) * 0.025, 0, 0);
      chest.rotation.set(Math.sin(t * 2.0) * 0.03, 0, 0);

      neck1.rotation.set(-0.08 + Math.sin(t * 1.4) * 0.05, Math.sin(t * 0.8) * 0.1, 0);
      neck2.rotation.set(0.05, Math.sin(t * 0.8) * 0.12, 0);
      head.rotation.set(0.04, Math.sin(t * 0.8) * 0.14, 0);
      jaw.rotation.x = 0.06 + Math.sin(t * 2.0) * 0.04;

      // Wings poised back & breathing gently
      const wBreath = Math.sin(t * 2.0) * 0.06;
      bones.wing_l_shoulder.rotation.set(0.15, 0.52, -0.58 + wBreath);
      bones.wing_l_elbow.rotation.set(0, -0.45, 0.42);
      bones.wing_l_hand.rotation.set(0, -0.25, 0.2);

      bones.wing_r_shoulder.rotation.set(0.15, -0.52, 0.58 - wBreath);
      bones.wing_r_elbow.rotation.set(0, 0.45, -0.42);
      bones.wing_r_hand.rotation.set(0, 0.25, -0.2);

      for (const leg of ['fl', 'fr', 'bl', 'br']) {
        bones[`${leg}_upper`].rotation.x = 0;
        bones[`${leg}_lower`].rotation.x = 0;
      }

      for (let i = 1; i <= 4; i++) {
        bones[`tail_${i}`].rotation.y = Math.sin(t * 1.8 - i * 0.6) * (0.14 + i * 0.05);
        bones[`tail_${i}`].rotation.x = -0.06 + Math.cos(t * 1.4 - i * 0.5) * 0.03;
      }
    } else if (clipMode === 'move') {
      const cycle = t * 4.8;
      pelvis.position.set(0, 0.91 + Math.abs(Math.sin(cycle)) * 0.05, -0.42);
      pelvis.rotation.set(Math.sin(cycle) * 0.05, 0, Math.cos(cycle) * 0.04);
      spine.rotation.set(Math.cos(cycle) * 0.05, Math.sin(cycle) * 0.06, 0);
      chest.rotation.set(0.04, -Math.sin(cycle) * 0.06, 0);

      neck1.rotation.set(0.12, Math.sin(cycle) * 0.08, 0);
      neck2.rotation.set(-0.08, 0, 0);
      head.rotation.set(-0.04, 0, 0);
      jaw.rotation.x = 0.14 + Math.sin(cycle * 2) * 0.05;

      // Diagonal quadruped walk + powerful wing flap
      const legPhase: Record<string, number> = { fl: 0, br: 0.2, fr: Math.PI, bl: Math.PI + 0.2 };
      for (const [leg, ph] of Object.entries(legPhase)) {
        const s = Math.sin(cycle + ph);
        const lift = Math.max(0, Math.cos(cycle + ph));
        bones[`${leg}_upper`].rotation.x = s * 0.42;
        bones[`${leg}_lower`].rotation.x = lift * 0.45;
      }

      const flap = Math.sin(cycle) * 0.55;
      bones.wing_l_shoulder.rotation.set(0.08, 0.12, -0.25 - flap);
      bones.wing_l_elbow.rotation.set(0, -0.15, -Math.sin(cycle - 0.5) * 0.32);
      bones.wing_l_hand.rotation.set(0, -0.1, -Math.sin(cycle - 1.0) * 0.25);

      bones.wing_r_shoulder.rotation.set(0.08, -0.12, 0.25 + flap);
      bones.wing_r_elbow.rotation.set(0, 0.15, Math.sin(cycle - 0.5) * 0.32);
      bones.wing_r_hand.rotation.set(0, 0.1, Math.sin(cycle - 1.0) * 0.25);

      for (let i = 1; i <= 4; i++) {
        bones[`tail_${i}`].rotation.y = Math.sin(cycle - i * 0.65) * 0.22;
        bones[`tail_${i}`].rotation.x = 0.02;
      }
    } else {
      // Attack: Fire-breathing roar!
      const roar = t * 3.8;
      const surge = Math.sin(roar) * 0.5 + 0.5;
      pelvis.position.set(0, 0.91 + surge * 0.06, -0.42);
      pelvis.rotation.set(-0.12 * surge, 0, 0);
      spine.rotation.set(-0.18 * surge, 0, 0);
      chest.rotation.set(-0.16 * surge, 0, 0);

      neck1.rotation.set(-0.22 + Math.sin(roar) * 0.28, Math.sin(roar * 1.5) * 0.12, 0);
      neck2.rotation.set(0.18 + Math.sin(roar) * 0.15, 0, 0);
      head.rotation.set(0.1, Math.sin(roar * 2.2) * 0.15, 0);
      jaw.rotation.x = 0.12 + surge * 0.58;

      const emberScale = 0.8 + surge * 0.85;
      bones.fire_ember.scale.setScalar(emberScale);

      // Threatening wide wing flare
      bones.wing_l_shoulder.rotation.set(-0.18, -0.1, -0.68 - surge * 0.32);
      bones.wing_l_elbow.rotation.set(0, 0.1, -0.15);
      bones.wing_l_hand.rotation.set(0, 0.05, -0.1);

      bones.wing_r_shoulder.rotation.set(-0.18, 0.1, 0.68 + surge * 0.32);
      bones.wing_r_elbow.rotation.set(0, -0.1, 0.15);
      bones.wing_r_hand.rotation.set(0, -0.05, 0.1);

      bones.fl_upper.rotation.x = -0.25 * surge;
      bones.fr_upper.rotation.x = -0.25 * surge;
      bones.fl_lower.rotation.x = 0.25 * surge;
      bones.fr_lower.rotation.x = 0.25 * surge;
      bones.bl_upper.rotation.x = 0.12 * surge;
      bones.br_upper.rotation.x = 0.12 * surge;

      for (let i = 1; i <= 4; i++) {
        bones[`tail_${i}`].rotation.y = Math.sin(t * 5.2 - i * 0.7) * 0.32;
      }
    }
  };

  update(0, 'idle');
  return { root, bones, update, setWireframe };
}

/**
 * 3. SPIDER — Giant Octopod Arachnid with cephalothorax, bulbous abdomen, 8 articulated
 * multi-segment walking legs & glowing eye cluster. Grounded cleanly at Y=0.
 */
export function buildSpiderRig(style: StyleConfig, scale = 1): CreatureRigHandle {
  const root = new THREE.Group();
  root.name = 'creature_spider';
  const bones: Record<string, THREE.Object3D> = {};
  const { mk, setWireframe, stepTime } = createBuilderContext(style);

  const chitinDark = '#0f172a';
  const chitinMid = '#1e293b';
  const accentRed = '#dc2626';
  const eyeGlow = '#ef4444';
  const venomGreen = '#22c55e';

  const bodyY = 0.54;
  const body = new THREE.Group();
  body.name = 'body';
  body.position.set(0, bodyY, 0.08);
  root.add(body);
  bones.body = body;

  // Cephalothorax (armored prosoma)
  const cephalo = mk(new THREE.SphereGeometry(0.24, 12, 10), chitinMid, { roughness: 0.38, metalness: 0.22 });
  cephalo.scale.set(1.05, 0.76, 1.18);
  body.add(cephalo);

  // Bulbous articulated abdomen
  const abdomen = new THREE.Group();
  abdomen.name = 'abdomen';
  abdomen.position.set(0, 0.05, -0.26);
  body.add(abdomen);
  bones.abdomen = abdomen;

  const abdMesh = mk(new THREE.SphereGeometry(0.38, 14, 12), chitinDark, { roughness: 0.34, metalness: 0.25 });
  abdMesh.scale.set(1.02, 0.88, 1.32);
  abdMesh.position.set(0, 0.04, -0.34);
  abdomen.add(abdMesh);

  // Crimson widow markings on abdomen
  for (let i = 0; i < 3; i++) {
    const mark = mk(new THREE.OctahedronGeometry(0.085 - i * 0.015, 0), accentRed, {
      roughness: 0.4,
      emissive: '#991b1b',
      emissiveIntensity: 0.35
    });
    mark.scale.set(1.25, 0.3, 1.0);
    mark.position.set(0, 0.34 - i * 0.03, -0.18 - i * 0.18);
    abdomen.add(mark);
  }

  // Spinnerets at rear tip
  for (const side of [-1, 1]) {
    const spin = mk(new THREE.ConeGeometry(0.032, 0.1, 6), chitinMid, { roughness: 0.5 });
    spin.rotation.x = -Math.PI * 0.55;
    spin.position.set(side * 0.05, -0.02, -0.84);
    abdomen.add(spin);
  }

  // 8 Glowing Red Arachnid Eyes
  const eyeCoords: [number, number, number, number][] = [
    [-0.055, 0.05, 0.265, 0.034],
    [0.055, 0.05, 0.265, 0.034],
    [-0.115, 0.04, 0.24, 0.024],
    [0.115, 0.04, 0.24, 0.024],
    [-0.085, 0.095, 0.23, 0.02],
    [0.085, 0.095, 0.23, 0.02],
    [-0.155, 0.075, 0.19, 0.018],
    [0.155, 0.075, 0.19, 0.018]
  ];
  for (const [ex, ey, ez, er] of eyeCoords) {
    const eye = mk(new THREE.SphereGeometry(er, 7, 7), eyeGlow, {
      emissive: eyeGlow,
      emissiveIntensity: 1.15,
      roughness: 0.15
    });
    eye.position.set(ex, ey, ez);
    body.add(eye);
  }

  // Articulated Chelicerae Fangs & Pedipalps
  for (const side of [-1, 1]) {
    const tag = side === -1 ? 'l' : 'r';

    const fang = new THREE.Group();
    fang.name = `fang_${tag}`;
    fang.position.set(side * 0.068, -0.055, 0.25);
    body.add(fang);
    bones[fang.name] = fang;

    const chel = mk(new THREE.CapsuleGeometry(0.036, 0.09, 5, 8), chitinDark, { roughness: 0.42 });
    chel.position.set(0, -0.05, 0.02);
    fang.add(chel);

    const tip = mk(new THREE.ConeGeometry(0.022, 0.11, 5), venomGreen, {
      emissive: venomGreen,
      emissiveIntensity: 0.55,
      roughness: 0.25
    });
    tip.rotation.x = Math.PI * 0.92;
    tip.rotation.z = side * 0.25;
    tip.position.set(-side * 0.015, -0.14, 0.03);
    fang.add(tip);

    const palp = new THREE.Group();
    palp.name = `pedipalp_${tag}`;
    palp.position.set(side * 0.15, -0.04, 0.21);
    body.add(palp);
    bones[palp.name] = palp;

    const pSeg = mk(new THREE.CapsuleGeometry(0.024, 0.18, 5, 7), chitinMid, { roughness: 0.48 });
    pSeg.rotation.x = Math.PI * 0.36;
    pSeg.position.set(side * 0.04, -0.04, 0.11);
    palp.add(pSeg);
  }

  // 8 Multi-Jointed Articulated Legs (4 per side)
  // Geometry math: coxa at y = -0.02 (world y = 0.50).
  // Femur length 0.52 pitched UP by +0.62 rad -> rise = +0.52 * sin(0.62) = +0.302 -> knee at world y = 0.802.
  // Tibia+tarsus length 0.84 pitched DOWN by -1.27 rad -> drop = 0.84 * sin(1.27) = 0.802 -> tip at world Y = 0.00!
  const legYaws = [0.68, 0.22, -0.24, -0.7];
  const legZs = [0.16, 0.06, -0.04, -0.14];
  const femurLen = 0.52;
  const tibiaLen = 0.84;

  for (const side of [-1, 1]) {
    const tag = side === -1 ? 'l' : 'r';
    for (let i = 0; i < 4; i++) {
      const coxa = new THREE.Group();
      coxa.name = `leg_${tag}${i}_coxa`;
      coxa.position.set(side * 0.21, -0.02, legZs[i]);
      coxa.rotation.y = side * legYaws[i];
      body.add(coxa);
      bones[coxa.name] = coxa;

      const femur = new THREE.Group();
      femur.name = `leg_${tag}${i}_femur`;
      femur.rotation.z = side * 0.62; // rises upward & outward
      coxa.add(femur);
      bones[femur.name] = femur;

      const fMesh = mk(new THREE.CapsuleGeometry(0.036, femurLen - 0.06, 5, 8), chitinMid, {
        roughness: 0.42,
        metalness: 0.2
      });
      fMesh.rotation.z = side * -Math.PI / 2;
      fMesh.position.set(side * femurLen * 0.5, 0, 0);
      femur.add(fMesh);

      // Knee joint cap
      const kneeCap = mk(new THREE.SphereGeometry(0.044, 7, 7), accentRed, { roughness: 0.4 });
      kneeCap.position.set(side * femurLen, 0, 0);
      femur.add(kneeCap);

      const tibia = new THREE.Group();
      tibia.name = `leg_${tag}${i}_tibia`;
      tibia.position.set(side * femurLen, 0, 0);
      // Relative to femur (+0.62), rotate down by -1.89 so world angle is -1.27 rad
      tibia.rotation.z = side * -1.89;
      femur.add(tibia);
      bones[tibia.name] = tibia;

      const tMesh = mk(new THREE.CylinderGeometry(0.028, 0.011, tibiaLen, 7), chitinDark, {
        roughness: 0.4,
        metalness: 0.22
      });
      tMesh.rotation.z = side * Math.PI / 2;
      tMesh.position.set(side * tibiaLen * 0.5, 0, 0);
      tibia.add(tMesh);
    }
  }

  root.scale.setScalar(scale);

  const update = (timeSec: number, clipMode: CreatureClipMode = 'idle') => {
    const t = stepTime(timeSec);

    if (clipMode === 'idle') {
      const breath = Math.sin(t * 2.5);
      body.position.set(0, bodyY + breath * 0.022, 0.08);
      body.rotation.set(breath * 0.025, 0, 0);
      abdomen.rotation.x = breath * 0.045;

      bones.fang_l.rotation.z = 0.08 + Math.sin(t * 3.8) * 0.08;
      bones.fang_r.rotation.z = -0.08 - Math.sin(t * 3.8) * 0.08;
      bones.pedipalp_l.rotation.x = Math.sin(t * 4.2) * 0.15;
      bones.pedipalp_r.rotation.x = Math.cos(t * 4.2) * 0.15;

      for (const side of [-1, 1]) {
        const tag = side === -1 ? 'l' : 'r';
        for (let i = 0; i < 4; i++) {
          bones[`leg_${tag}${i}_coxa`].rotation.y = side * legYaws[i];
          bones[`leg_${tag}${i}_femur`].rotation.z = side * (0.62 - breath * 0.035);
          bones[`leg_${tag}${i}_tibia`].rotation.z = side * (-1.89 + breath * 0.05);
        }
      }
    } else if (clipMode === 'move') {
      // Authentic alternating tetrapod arachnid scuttle
      const speed = t * 7.8;
      body.position.set(0, bodyY + Math.sin(speed * 2) * 0.025, 0.08);
      body.rotation.set(0.04, Math.sin(speed) * 0.05, Math.cos(speed) * 0.04);
      abdomen.rotation.y = -Math.sin(speed) * 0.08;

      bones.fang_l.rotation.z = 0.1 + Math.sin(speed) * 0.1;
      bones.fang_r.rotation.z = -0.1 - Math.sin(speed) * 0.1;
      bones.pedipalp_l.rotation.x = Math.sin(speed) * 0.22;
      bones.pedipalp_r.rotation.x = -Math.sin(speed) * 0.22;

      for (const side of [-1, 1]) {
        const tag = side === -1 ? 'l' : 'r';
        for (let i = 0; i < 4; i++) {
          // Alternating group A (L0, R1, L2, R3) vs B (R0, L1, R2, L3)
          const isGroupA = (i + (side === 1 ? 1 : 0)) % 2 === 0;
          const phase = speed + (isGroupA ? 0 : Math.PI) + i * 0.25;
          const swing = Math.sin(phase);
          const lift = Math.max(0, Math.cos(phase));

          bones[`leg_${tag}${i}_coxa`].rotation.y = side * (legYaws[i] + swing * 0.24);
          bones[`leg_${tag}${i}_femur`].rotation.z = side * (0.62 + lift * 0.34);
          bones[`leg_${tag}${i}_tibia`].rotation.z = side * (-1.89 - lift * 0.22);
        }
      }
    } else {
      // Attack: menacing rear-up + front leg slash & fang lunge
      const strike = t * 5.2;
      const rear = Math.sin(strike) * 0.5 + 0.5;
      body.position.set(0, bodyY + 0.08 + rear * 0.1, 0.08 + Math.sin(strike) * 0.16);
      body.rotation.set(-0.36 * rear, 0, 0);
      abdomen.rotation.x = 0.18 * rear;

      bones.fang_l.rotation.set(-0.35 * rear, 0, 0.32 * rear);
      bones.fang_r.rotation.set(-0.35 * rear, 0, -0.32 * rear);
      bones.pedipalp_l.rotation.x = -0.5 * rear;
      bones.pedipalp_r.rotation.x = -0.5 * rear;

      for (const side of [-1, 1]) {
        const tag = side === -1 ? 'l' : 'r';
        // Front pair rears high and slashes
        bones[`leg_${tag}0_coxa`].rotation.y = side * (legYaws[0] + 0.35 * rear);
        bones[`leg_${tag}0_femur`].rotation.z = side * (0.62 + 0.78 * rear);
        bones[`leg_${tag}0_tibia`].rotation.z = side * (-1.89 + 0.65 * rear);

        // Remaining 6 legs brace against ground
        for (let i = 1; i < 4; i++) {
          bones[`leg_${tag}${i}_coxa`].rotation.y = side * legYaws[i];
          bones[`leg_${tag}${i}_femur`].rotation.z = side * (0.62 - 0.12 * rear);
          bones[`leg_${tag}${i}_tibia`].rotation.z = side * (-1.89 + 0.12 * rear);
        }
      }
    }
  };

  update(0, 'idle');
  return { root, bones, update, setWireframe };
}

/**
 * 4. FISH — Oceanic Reef Shark / Fish with undulating multi-segment spine, dorsal, pectoral & tail fins.
 * Grounded cleanly with lowest fins right above Y=0.
 */
export function buildFishRig(style: StyleConfig, scale = 1): CreatureRigHandle {
  const root = new THREE.Group();
  root.name = 'creature_fish';
  const bones: Record<string, THREE.Object3D> = {};
  const { mk, setWireframe, stepTime } = createBuilderContext(style);

  const skinDorsal = '#334155';
  const skinMid = '#475569';
  const skinBelly = '#e2e8f0';
  const finDark = '#1e293b';

  const baseY = 0.46;
  const bodyHead = new THREE.Group();
  bodyHead.name = 'body_head';
  bodyHead.position.set(0, baseY, 0.25);
  root.add(bodyHead);
  bones.body_head = bodyHead;

  // Hydrodynamic forward body & pointed shark snout
  const frontTorso = mk(new THREE.SphereGeometry(0.27, 14, 12), skinDorsal, { roughness: 0.32, metalness: 0.1 });
  frontTorso.scale.set(0.84, 0.92, 1.85);
  bodyHead.add(frontTorso);

  const belly = mk(new THREE.SphereGeometry(0.24, 12, 10), skinBelly, { roughness: 0.35 });
  belly.scale.set(0.78, 0.62, 1.72);
  belly.position.set(0, -0.09, 0.02);
  bodyHead.add(belly);

  const snout = mk(new THREE.ConeGeometry(0.2, 0.52, 10), skinDorsal, { roughness: 0.32 });
  snout.scale.set(0.92, 0.72, 1);
  snout.rotation.x = Math.PI / 2;
  snout.position.set(0, 0.03, 0.56);
  bodyHead.add(snout);

  // Articulated Shark Jaw + Teeth
  const jaw = new THREE.Group();
  jaw.name = 'jaw';
  jaw.position.set(0, -0.1, 0.28);
  bodyHead.add(jaw);
  bones.jaw = jaw;

  const lowerJaw = mk(new THREE.BoxGeometry(0.22, 0.06, 0.28), skinBelly, { roughness: 0.38 });
  lowerJaw.position.set(0, -0.02, 0.12);
  jaw.add(lowerJaw);

  for (let i = -2; i <= 2; i++) {
    const tooth = mk(new THREE.ConeGeometry(0.015, 0.045, 4), '#f8fafc', { roughness: 0.25 });
    tooth.position.set(i * 0.038, 0.025, 0.21 - Math.abs(i) * 0.025);
    jaw.add(tooth);
  }

  // Eyes & Gill Slits
  for (const side of [-1, 1]) {
    const eye = mk(new THREE.SphereGeometry(0.028, 8, 8), '#09090b', { roughness: 0.1 });
    eye.position.set(side * 0.165, 0.045, 0.42);
    bodyHead.add(eye);

    const eyeRing = mk(new THREE.TorusGeometry(0.03, 0.008, 6, 10), '#f59e0b', { roughness: 0.25, outline: false });
    eyeRing.rotation.y = side * Math.PI * 0.42;
    eyeRing.position.set(side * 0.172, 0.045, 0.42);
    bodyHead.add(eyeRing);

    for (let g = 0; g < 3; g++) {
      const gill = mk(new THREE.BoxGeometry(0.012, 0.11, 0.018), finDark, { roughness: 0.6, outline: false });
      gill.position.set(side * 0.22, -0.01, 0.12 - g * 0.055);
      bodyHead.add(gill);
    }
  }

  // Iconic Swept Dorsal Fin
  const dorsalGeo = createMembraneGeometry([
    [0, 0, 0.14],
    [0, 0.42, -0.18],
    [0, 0, -0.26]
  ]);
  const dorsalFin = mk(dorsalGeo, finDark, { roughness: 0.36, doubleSided: true });
  dorsalFin.position.set(0, 0.22, -0.05);
  bodyHead.add(dorsalFin);

  const dorsalThickness = mk(new THREE.ConeGeometry(0.055, 0.42, 6), skinDorsal, { roughness: 0.35 });
  dorsalThickness.scale.set(0.32, 1, 1.6);
  dorsalThickness.rotation.x = -0.42;
  dorsalThickness.position.set(0, 0.34, -0.08);
  bodyHead.add(dorsalThickness);

  // Sweeping Pectoral Fins (articulated)
  for (const side of [-1, 1]) {
    const tag = side === -1 ? 'l' : 'r';
    const pec = new THREE.Group();
    pec.name = `fin_pec_${tag}`;
    pec.position.set(side * 0.19, -0.13, 0.1);
    bodyHead.add(pec);
    bones[pec.name] = pec;

    const blade = mk(new THREE.BoxGeometry(0.48, 0.025, 0.22), finDark, { roughness: 0.36 });
    blade.rotation.set(0.12, side * 0.38, side * -0.42);
    blade.position.set(side * 0.2, -0.09, -0.08);
    pec.add(blade);
  }

  // Mid Trunk Segment
  const bodyMid = new THREE.Group();
  bodyMid.name = 'body_mid';
  bodyMid.position.set(0, 0, -0.34);
  bodyHead.add(bodyMid);
  bones.body_mid = bodyMid;

  const midMesh = mk(new THREE.CylinderGeometry(0.14, 0.21, 0.56, 12), skinMid, { roughness: 0.34 });
  midMesh.scale.set(0.84, 0.96, 1);
  midMesh.rotation.x = Math.PI / 2;
  midMesh.position.z = -0.24;
  bodyMid.add(midMesh);

  // Pelvic fins (touching near Y = 0.08)
  for (const side of [-1, 1]) {
    const pelvic = mk(new THREE.BoxGeometry(0.2, 0.02, 0.13), finDark, { roughness: 0.4 });
    pelvic.rotation.set(0, side * 0.35, side * -0.5);
    pelvic.position.set(side * 0.14, -0.17, -0.25);
    bodyMid.add(pelvic);
  }

  // Caudal Peduncle Segment
  const bodyTail1 = new THREE.Group();
  bodyTail1.name = 'body_tail1';
  bodyTail1.position.set(0, 0, -0.48);
  bodyMid.add(bodyTail1);
  bones.body_tail1 = bodyTail1;

  const tail1Mesh = mk(new THREE.CylinderGeometry(0.075, 0.135, 0.44, 10), skinMid, { roughness: 0.34 });
  tail1Mesh.scale.set(0.8, 0.95, 1);
  tail1Mesh.rotation.x = Math.PI / 2;
  tail1Mesh.position.z = -0.2;
  bodyTail1.add(tail1Mesh);

  const secondDorsal = mk(new THREE.ConeGeometry(0.045, 0.14, 5), finDark, { roughness: 0.4 });
  secondDorsal.scale.set(0.35, 1, 1.3);
  secondDorsal.rotation.x = -0.45;
  secondDorsal.position.set(0, 0.14, -0.18);
  bodyTail1.add(secondDorsal);

  // Crescent Tail Fin Segment
  const bodyTail2 = new THREE.Group();
  bodyTail2.name = 'body_tail2';
  bodyTail2.position.set(0, 0, -0.4);
  bodyTail1.add(bodyTail2);
  bones.body_tail2 = bodyTail2;

  const upperLobe = mk(new THREE.BoxGeometry(0.032, 0.56, 0.2), finDark, { roughness: 0.36 });
  upperLobe.rotation.x = -0.52;
  upperLobe.position.set(0, 0.2, -0.18);
  bodyTail2.add(upperLobe);

  const lowerLobe = mk(new THREE.BoxGeometry(0.03, 0.38, 0.16), finDark, { roughness: 0.36 });
  lowerLobe.rotation.x = 0.55;
  lowerLobe.position.set(0, -0.14, -0.14);
  bodyTail2.add(lowerLobe);

  root.scale.setScalar(scale);

  const update = (timeSec: number, clipMode: CreatureClipMode = 'idle') => {
    const t = stepTime(timeSec);

    if (clipMode === 'idle') {
      const w = t * 2.8;
      bodyHead.position.set(0, baseY + Math.sin(t * 1.6) * 0.035, 0.25);
      bodyHead.rotation.set(Math.cos(t * 1.6) * 0.03, Math.sin(w) * 0.08, Math.sin(w) * 0.03);
      bodyMid.rotation.y = Math.sin(w - 0.8) * 0.18;
      bodyTail1.rotation.y = Math.sin(w - 1.6) * 0.28;
      bodyTail2.rotation.y = Math.sin(w - 2.4) * 0.38;
      jaw.rotation.x = 0.04 + Math.sin(t * 2.2) * 0.03;

      bones.fin_pec_l.rotation.z = Math.sin(w) * 0.08;
      bones.fin_pec_r.rotation.z = -Math.sin(w) * 0.08;
    } else if (clipMode === 'move') {
      const w = t * 6.0;
      bodyHead.position.set(Math.sin(w) * 0.04, baseY + Math.sin(t * 2.4) * 0.04, 0.25);
      bodyHead.rotation.set(0, Math.sin(w) * 0.13, Math.cos(w) * 0.07);
      bodyMid.rotation.y = Math.sin(w - 0.9) * 0.28;
      bodyTail1.rotation.y = Math.sin(w - 1.8) * 0.42;
      bodyTail2.rotation.y = Math.sin(w - 2.7) * 0.55;
      jaw.rotation.x = 0.08;

      bones.fin_pec_l.rotation.z = Math.sin(w) * 0.14;
      bones.fin_pec_r.rotation.z = -Math.sin(w) * 0.14;
    } else {
      // Attack: lunging bite & violent tail thrash
      const w = t * 9.5;
      const chomp = Math.sin(t * 5.2) * 0.5 + 0.5;
      bodyHead.position.set(0, baseY + 0.04, 0.25 + chomp * 0.24);
      bodyHead.rotation.set(-0.08 * chomp, Math.sin(w) * 0.22, Math.sin(w) * 0.12);
      bodyMid.rotation.y = Math.sin(w - 0.8) * 0.36;
      bodyTail1.rotation.y = Math.sin(w - 1.6) * 0.5;
      bodyTail2.rotation.y = Math.sin(w - 2.4) * 0.62;
      jaw.rotation.x = 0.08 + chomp * 0.55;

      bones.fin_pec_l.rotation.z = -0.25 * chomp;
      bones.fin_pec_r.rotation.z = 0.25 * chomp;
    }
  };

  update(0, 'idle');
  return { root, bones, update, setWireframe };
}

/**
 * 5. HORSE — Hoofed Quadruped Steed with arched neck, layered mane, flowing tail &
 * realistic 4-beat gallop animation. All 4 hooves grounded cleanly at Y=0.
 */
export function buildHorseRig(style: StyleConfig, scale = 1): CreatureRigHandle {
  const root = new THREE.Group();
  root.name = 'creature_horse';
  const bones: Record<string, THREE.Object3D> = {};
  const { mk, setWireframe, stepTime } = createBuilderContext(style);

  const coatPrimary = '#7c2d12';
  const coatHighlight = '#9a3412';
  const maneBlack = '#1c1917';
  const blazeWhite = '#f8fafc';

  const pelvis = new THREE.Group();
  pelvis.name = 'pelvis';
  pelvis.position.set(0, 1.18, -0.44);
  root.add(pelvis);
  bones.pelvis = pelvis;

  // Muscular croup / hindquarters
  const croup = mk(new THREE.SphereGeometry(0.28, 14, 12), coatPrimary, { roughness: 0.65 });
  croup.scale.set(0.94, 0.96, 1.28);
  pelvis.add(croup);

  const spine = new THREE.Group();
  spine.name = 'spine';
  spine.position.set(0, -0.02, 0.36);
  pelvis.add(spine);
  bones.spine = spine;

  const barrel = mk(new THREE.CapsuleGeometry(0.25, 0.58, 6, 12), coatPrimary, { roughness: 0.65 });
  barrel.rotation.x = Math.PI / 2;
  barrel.position.set(0, 0, 0.16);
  spine.add(barrel);

  const chest = new THREE.Group();
  chest.name = 'chest';
  chest.position.set(0, 0.02, 0.44);
  spine.add(chest);
  bones.chest = chest;

  const breast = mk(new THREE.SphereGeometry(0.27, 14, 12), coatHighlight, { roughness: 0.64 });
  breast.scale.set(0.92, 1.02, 1.16);
  chest.add(breast);

  // Arched Equine Neck + Flowing Mane
  const neck = new THREE.Group();
  neck.name = 'neck';
  neck.position.set(0, 0.14, 0.18);
  chest.add(neck);
  bones.neck = neck;

  const neckMesh = mk(new THREE.CylinderGeometry(0.115, 0.19, 0.64, 10), coatPrimary, { roughness: 0.65 });
  neckMesh.rotation.x = 0.42;
  neckMesh.position.set(0, 0.28, 0.14);
  neck.add(neckMesh);

  // Sculpted mane crest along neck back
  for (let i = 0; i < 5; i++) {
    const t = i / 4;
    const tuft = mk(new THREE.BoxGeometry(0.065, 0.15, 0.12), maneBlack, { roughness: 0.8 });
    tuft.position.set(0.03, 0.08 + t * 0.48, -0.02 + t * 0.2);
    tuft.rotation.set(-0.3, 0, -0.15);
    neck.add(tuft);
  }

  // Sculpted Horse Head + Blaze + Ears + Muzzle
  const head = new THREE.Group();
  head.name = 'head';
  head.position.set(0, 0.58, 0.28);
  neck.add(head);
  bones.head = head;

  const cranium = mk(new THREE.BoxGeometry(0.18, 0.2, 0.24), coatPrimary, { roughness: 0.62 });
  head.add(cranium);

  const muzzle = mk(new THREE.BoxGeometry(0.13, 0.14, 0.34), coatHighlight, { roughness: 0.62 });
  muzzle.rotation.x = 0.28;
  muzzle.position.set(0, -0.08, 0.23);
  head.add(muzzle);

  const blaze = mk(new THREE.BoxGeometry(0.05, 0.025, 0.32), blazeWhite, { roughness: 0.65, outline: false });
  blaze.rotation.x = 0.28;
  blaze.position.set(0, 0.005, 0.21);
  head.add(blaze);

  const forelock = mk(new THREE.ConeGeometry(0.045, 0.16, 5), maneBlack, { roughness: 0.8 });
  forelock.rotation.x = 0.65;
  forelock.position.set(0, 0.12, 0.11);
  head.add(forelock);

  for (const side of [-1, 1]) {
    const ear = mk(new THREE.ConeGeometry(0.036, 0.14, 5), coatPrimary, { roughness: 0.65 });
    ear.position.set(side * 0.072, 0.15, -0.04);
    ear.rotation.set(0.15, 0, side * -0.14);
    head.add(ear);
    bones[side === -1 ? 'ear_l' : 'ear_r'] = ear;

    const eye = mk(new THREE.SphereGeometry(0.024, 8, 8), '#09090b', { roughness: 0.12 });
    eye.position.set(side * 0.095, 0.02, 0.06);
    head.add(eye);
  }

  // Flowing 3-Segment Equine Tail
  const tail1 = new THREE.Group();
  tail1.name = 'tail_1';
  tail1.position.set(0, 0.08, -0.34);
  pelvis.add(tail1);
  bones.tail_1 = tail1;

  const t1Mesh = mk(new THREE.CapsuleGeometry(0.06, 0.28, 5, 8), maneBlack, { roughness: 0.82 });
  t1Mesh.rotation.x = 0.38;
  t1Mesh.position.set(0, -0.14, -0.08);
  tail1.add(t1Mesh);

  const tail2 = new THREE.Group();
  tail2.name = 'tail_2';
  tail2.position.set(0, -0.28, -0.14);
  tail1.add(tail2);
  bones.tail_2 = tail2;

  const t2Mesh = mk(new THREE.CapsuleGeometry(0.075, 0.34, 5, 8), maneBlack, { roughness: 0.82 });
  t2Mesh.rotation.x = 0.12;
  t2Mesh.position.set(0, -0.18, -0.03);
  tail2.add(t2Mesh);

  const tail3 = new THREE.Group();
  tail3.name = 'tail_3';
  tail3.position.set(0, -0.36, -0.04);
  tail2.add(tail3);
  bones.tail_3 = tail3;

  const t3Mesh = mk(new THREE.ConeGeometry(0.082, 0.34, 7), maneBlack, { roughness: 0.82 });
  t3Mesh.rotation.x = Math.PI;
  t3Mesh.position.set(0, -0.16, 0);
  tail3.add(t3Mesh);

  // 4 Articulated Equine Legs grounded precisely at Y = 0
  // Pelvis & chest are both at world y = 1.18.
  // Hip/shoulder at yOff = -0.14 -> world y = 1.04.
  // upperLen = 0.48 -> knee at 0.56. lowerLen = 0.44 -> fetlock at 0.12. hoof height = 0.12 => sole at Y = 0!
  const buildHorseLeg = (key: string, parent: THREE.Object3D, x: number, z: number, isHind: boolean) => {
    const upper = new THREE.Group();
    upper.name = `${key}_upper`;
    upper.position.set(x, -0.14, z);
    parent.add(upper);
    bones[upper.name] = upper;

    const uRadius = isHind ? 0.088 : 0.072;
    const uMesh = mk(new THREE.CapsuleGeometry(uRadius, 0.36, 6, 10), coatPrimary, { roughness: 0.65 });
    uMesh.position.y = -0.24;
    upper.add(uMesh);

    const lower = new THREE.Group();
    lower.name = `${key}_lower`;
    lower.position.set(0, -0.48, 0);
    upper.add(lower);
    bones[lower.name] = lower;

    const lMesh = mk(new THREE.CylinderGeometry(0.046, 0.038, 0.44, 8), maneBlack, { roughness: 0.72 });
    lMesh.position.y = -0.22;
    lower.add(lMesh);

    const hoof = new THREE.Group();
    hoof.name = `${key}_hoof`;
    hoof.position.set(0, -0.44, 0);
    lower.add(hoof);
    bones[hoof.name] = hoof;

    const hoofMesh = mk(new THREE.CylinderGeometry(0.046, 0.06, 0.12, 8), '#0c0a09', {
      roughness: 0.4,
      metalness: 0.12
    });
    hoofMesh.position.set(0, -0.06, 0.015);
    hoof.add(hoofMesh);
  };

  buildHorseLeg('fl', chest, -0.18, 0.08, false);
  buildHorseLeg('fr', chest, 0.18, 0.08, false);
  buildHorseLeg('bl', pelvis, -0.18, -0.06, true);
  buildHorseLeg('br', pelvis, 0.18, -0.06, true);

  root.scale.setScalar(scale);

  const update = (timeSec: number, clipMode: CreatureClipMode = 'idle') => {
    const t = stepTime(timeSec);

    if (clipMode === 'idle') {
      pelvis.position.set(0, 1.18 + Math.sin(t * 1.9) * 0.012, -0.44);
      pelvis.rotation.set(0, 0, 0);
      spine.rotation.set(0, 0, 0);
      chest.rotation.set(0, 0, 0);

      neck.rotation.set(Math.sin(t * 1.2) * 0.08, Math.sin(t * 0.7) * 0.1, 0);
      head.rotation.set(0.06 + Math.sin(t * 1.5) * 0.06, Math.sin(t * 0.7) * 0.08, 0);

      bones.ear_l.rotation.z = 0.14 + Math.sin(t * 3.4) * 0.08;
      bones.ear_r.rotation.z = -0.14 - Math.cos(t * 2.9) * 0.08;

      tail1.rotation.set(0.08, 0, Math.sin(t * 2.2) * 0.18);
      tail2.rotation.z = Math.sin(t * 2.2 - 0.6) * 0.22;
      tail3.rotation.z = Math.sin(t * 2.2 - 1.2) * 0.26;

      for (const leg of ['fl', 'fr', 'bl', 'br']) {
        bones[`${leg}_upper`].rotation.x = 0;
        bones[`${leg}_lower`].rotation.x = 0;
        bones[`${leg}_hoof`].rotation.x = 0;
      }
    } else if (clipMode === 'move') {
      // Realistic 4-beat gallop: BL -> BR -> FL -> FR + suspension phase
      const g = t * 7.6;
      const bounce = Math.sin(g) * 0.09;
      pelvis.position.set(0, 1.18 + Math.max(-0.04, bounce), -0.44);
      pelvis.rotation.set(Math.cos(g) * 0.14, 0, 0);
      spine.rotation.set(-Math.cos(g) * 0.11, 0, 0);
      chest.rotation.set(Math.sin(g) * 0.08, 0, 0);

      neck.rotation.set(0.24 + Math.cos(g) * 0.16, 0, 0);
      head.rotation.set(-0.18 - Math.cos(g) * 0.12, 0, 0);

      const phases: Record<string, number> = {
        bl: 0.0,
        br: 0.75,
        fl: Math.PI * 1.05,
        fr: Math.PI * 1.32
      };
      for (const [leg, ph] of Object.entries(phases)) {
        const s = Math.sin(g + ph);
        const fold = Math.max(0, Math.cos(g + ph));
        const isHind = leg.startsWith('b');
        bones[`${leg}_upper`].rotation.x = s * 0.68;
        bones[`${leg}_lower`].rotation.x = isHind ? -fold * 0.62 : fold * 0.85;
        bones[`${leg}_hoof`].rotation.x = fold * 0.3;
      }

      // Flowing tail streaming back in gallop wind
      tail1.rotation.set(0.68 + Math.sin(g) * 0.12, 0, 0);
      tail2.rotation.set(0.28 + Math.sin(g - 0.6) * 0.14, 0, 0);
      tail3.rotation.set(0.18 + Math.sin(g - 1.2) * 0.18, 0, 0);
    } else {
      // Attack: dramatic rear-up & forehoof strike!
      const rear = Math.sin(t * 3.2) * 0.5 + 0.5;
      pelvis.position.set(0, 1.18 - rear * 0.06, -0.44);
      pelvis.rotation.set(-0.68 * rear, 0, 0);
      spine.rotation.set(-0.14 * rear, 0, 0);
      chest.rotation.set(-0.1 * rear, 0, 0);

      neck.rotation.set(0.32 * rear, 0, 0);
      head.rotation.set(0.3 * rear, 0, 0);

      // Hind legs bend slightly to support weight
      bones.bl_upper.rotation.x = 0.58 * rear;
      bones.br_upper.rotation.x = 0.58 * rear;
      bones.bl_lower.rotation.x = -0.35 * rear;
      bones.br_lower.rotation.x = -0.35 * rear;

      // Forelegs slash alternating in air
      const slashL = Math.sin(t * 9.0) * 0.45 * rear;
      const slashR = Math.sin(t * 9.0 + Math.PI) * 0.45 * rear;
      bones.fl_upper.rotation.x = -0.75 * rear + slashL;
      bones.fr_upper.rotation.x = -0.75 * rear + slashR;
      bones.fl_lower.rotation.x = 1.05 * rear;
      bones.fr_lower.rotation.x = 1.05 * rear;

      tail1.rotation.set(0.35 * rear, 0, Math.sin(t * 5) * 0.25);
      tail2.rotation.set(0.1, 0, 0);
      tail3.rotation.set(0.1, 0, 0);
    }
  };

  update(0, 'idle');
  return { root, bones, update, setWireframe };
}

/**
 * 6. ROBOT — Articulated Sci-Fi Combat Mech with glowing optical visor, chest reactor core,
 * dual shoulder cannons & hydraulic piston limbs. Grounded cleanly at Y=0.
 */
export function buildRobotRig(style: StyleConfig, scale = 1): CreatureRigHandle {
  const root = new THREE.Group();
  root.name = 'creature_robot';
  const bones: Record<string, THREE.Object3D> = {};
  const { mk, setWireframe, stepTime } = createBuilderContext(style);

  const armorLight = '#cbd5e1';
  const armorMid = '#64748b';
  const chassisDark = '#1e293b';
  const hazardAmber = '#f59e0b';
  const reactorCyan = '#38bdf8';

  // Pelvis at Y = 1.02
  const pelvis = new THREE.Group();
  pelvis.name = 'pelvis';
  pelvis.position.set(0, 1.02, 0);
  root.add(pelvis);
  bones.pelvis = pelvis;

  const hipBlock = mk(new THREE.BoxGeometry(0.46, 0.2, 0.3), chassisDark, { metalness: 0.7, roughness: 0.38 });
  pelvis.add(hipBlock);

  const codpiece = mk(new THREE.BoxGeometry(0.18, 0.24, 0.34), armorLight, { metalness: 0.58, roughness: 0.32 });
  codpiece.position.set(0, -0.04, 0.02);
  pelvis.add(codpiece);

  // Articulated Torso + Glowing Chest Reactor Core + Dorsal Thruster Pack
  const torso = new THREE.Group();
  torso.name = 'torso';
  torso.position.set(0, 0.14, 0);
  pelvis.add(torso);
  bones.torso = torso;

  const waistPiston = mk(new THREE.CylinderGeometry(0.14, 0.16, 0.18, 10), chassisDark, {
    metalness: 0.78,
    roughness: 0.32
  });
  waistPiston.position.y = 0.07;
  torso.add(waistPiston);

  const chestBlock = mk(new THREE.BoxGeometry(0.68, 0.48, 0.42), armorLight, { metalness: 0.55, roughness: 0.32 });
  chestBlock.position.set(0, 0.36, 0);
  torso.add(chestBlock);

  const chestBevel = mk(new THREE.BoxGeometry(0.54, 0.26, 0.46), armorMid, { metalness: 0.62, roughness: 0.34 });
  chestBevel.position.set(0, 0.38, 0.02);
  torso.add(chestBevel);

  // Glowing Arc-Reactor Core
  const reactorRing = mk(new THREE.TorusGeometry(0.1, 0.022, 8, 16), hazardAmber, {
    metalness: 0.72,
    roughness: 0.28
  });
  reactorRing.position.set(0, 0.38, 0.25);
  torso.add(reactorRing);

  const reactorCore = mk(new THREE.CylinderGeometry(0.082, 0.082, 0.04, 14), reactorCyan, {
    emissive: reactorCyan,
    emissiveIntensity: 1.35,
    roughness: 0.15
  });
  reactorCore.rotation.x = Math.PI / 2;
  reactorCore.position.set(0, 0.38, 0.245);
  torso.add(reactorCore);
  bones.reactor_core = reactorCore;

  // Back Thruster Pack
  const jetpack = mk(new THREE.BoxGeometry(0.46, 0.38, 0.22), chassisDark, { metalness: 0.72, roughness: 0.38 });
  jetpack.position.set(0, 0.38, -0.28);
  torso.add(jetpack);

  for (const side of [-1, 1]) {
    const nozzle = mk(new THREE.CylinderGeometry(0.055, 0.08, 0.14, 8), armorMid, {
      metalness: 0.8,
      roughness: 0.3
    });
    nozzle.position.set(side * 0.14, 0.16, -0.3);
    torso.add(nozzle);

    const glow = mk(new THREE.CylinderGeometry(0.045, 0.045, 0.03, 8), reactorCyan, {
      emissive: reactorCyan,
      emissiveIntensity: 1.1,
      outline: false
    });
    glow.position.set(side * 0.14, 0.09, -0.3);
    torso.add(glow);
  }

  // Head with Glowing Optical Visor & Antennae
  const head = new THREE.Group();
  head.name = 'head';
  head.position.set(0, 0.64, 0);
  torso.add(head);
  bones.head = head;

  const neckCol = mk(new THREE.CylinderGeometry(0.075, 0.09, 0.12, 8), chassisDark, { metalness: 0.8, roughness: 0.32 });
  neckCol.position.y = 0.03;
  head.add(neckCol);

  const helmet = mk(new THREE.BoxGeometry(0.28, 0.24, 0.3), armorLight, { metalness: 0.56, roughness: 0.3 });
  helmet.position.set(0, 0.18, 0);
  head.add(helmet);

  const visor = mk(new THREE.BoxGeometry(0.25, 0.075, 0.06), reactorCyan, {
    emissive: reactorCyan,
    emissiveIntensity: 1.35,
    roughness: 0.12
  });
  visor.position.set(0, 0.19, 0.145);
  head.add(visor);

  const antenna = mk(new THREE.CylinderGeometry(0.008, 0.012, 0.24, 6), hazardAmber, {
    metalness: 0.7,
    roughness: 0.3
  });
  antenna.position.set(0.14, 0.34, -0.05);
  head.add(antenna);

  // Dual Articulated Shoulder Plasma Cannons
  for (const side of [-1, 1]) {
    const tag = side === -1 ? 'l' : 'r';
    const cannon = new THREE.Group();
    cannon.name = `cannon_${tag}`;
    cannon.position.set(side * 0.36, 0.64, -0.06);
    torso.add(cannon);
    bones[cannon.name] = cannon;

    const mount = mk(new THREE.BoxGeometry(0.14, 0.14, 0.26), chassisDark, { metalness: 0.72, roughness: 0.36 });
    cannon.add(mount);

    const barrel = mk(new THREE.CylinderGeometry(0.042, 0.05, 0.48, 8), armorMid, {
      metalness: 0.82,
      roughness: 0.28
    });
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.02, 0.28);
    cannon.add(barrel);

    const muzzleGlow = mk(new THREE.CylinderGeometry(0.036, 0.036, 0.05, 8), reactorCyan, {
      emissive: reactorCyan,
      emissiveIntensity: 1.2,
      outline: false
    });
    muzzleGlow.rotation.x = Math.PI / 2;
    muzzleGlow.position.set(0, 0.02, 0.52);
    cannon.add(muzzleGlow);
  }

  // Articulated Piston Arms + Pauldrons + Manipulator Claws
  for (const side of [-1, 1]) {
    const tag = side === -1 ? 'l' : 'r';

    const armUpper = new THREE.Group();
    armUpper.name = `arm_${tag}_upper`;
    armUpper.position.set(side * 0.44, 0.48, 0);
    torso.add(armUpper);
    bones[armUpper.name] = armUpper;

    const pauldron = mk(new THREE.BoxGeometry(0.24, 0.22, 0.28), hazardAmber, { metalness: 0.5, roughness: 0.35 });
    pauldron.position.set(side * 0.04, 0.04, 0);
    armUpper.add(pauldron);

    const uPiston = mk(new THREE.CylinderGeometry(0.065, 0.058, 0.32, 8), chassisDark, {
      metalness: 0.78,
      roughness: 0.32
    });
    uPiston.position.y = -0.18;
    armUpper.add(uPiston);

    const armLower = new THREE.Group();
    armLower.name = `arm_${tag}_lower`;
    armLower.position.set(0, -0.35, 0);
    armUpper.add(armLower);
    bones[armLower.name] = armLower;

    const elbowJoint = mk(new THREE.CylinderGeometry(0.062, 0.062, 0.14, 8), armorMid, {
      metalness: 0.75,
      roughness: 0.32
    });
    elbowJoint.rotation.z = Math.PI / 2;
    armLower.add(elbowJoint);

    const gauntlet = mk(new THREE.BoxGeometry(0.15, 0.34, 0.18), armorLight, { metalness: 0.56, roughness: 0.32 });
    gauntlet.position.y = -0.18;
    armLower.add(gauntlet);

    // Mechanical 3-prong manipulator hand
    const hand = new THREE.Group();
    hand.name = `hand_${tag}`;
    hand.position.set(0, -0.38, 0);
    armLower.add(hand);
    bones[hand.name] = hand;

    for (const dx of [-0.045, 0.045]) {
      const prong = mk(new THREE.BoxGeometry(0.028, 0.11, 0.05), chassisDark, { metalness: 0.8, roughness: 0.3 });
      prong.position.set(dx, -0.05, 0.02);
      hand.add(prong);
    }
  }

  // Articulated Hydraulic Legs grounded flush at Y = 0
  // pelvis y = 1.02 -> hip at y = -0.06 (world 0.96) -> knee at -0.44 (world 0.52) -> ankle at -0.42 (world 0.10) -> boot height 0.10 => Y=0!
  for (const side of [-1, 1]) {
    const tag = side === -1 ? 'l' : 'r';

    const legUpper = new THREE.Group();
    legUpper.name = `leg_${tag}_upper`;
    legUpper.position.set(side * 0.2, -0.06, 0);
    pelvis.add(legUpper);
    bones[legUpper.name] = legUpper;

    const thighArmor = mk(new THREE.BoxGeometry(0.19, 0.38, 0.22), armorLight, { metalness: 0.56, roughness: 0.34 });
    thighArmor.position.y = -0.21;
    legUpper.add(thighArmor);

    const thighPiston = mk(new THREE.CylinderGeometry(0.025, 0.025, 0.36, 6), hazardAmber, {
      metalness: 0.72,
      roughness: 0.3
    });
    thighPiston.position.set(side * 0.09, -0.21, -0.08);
    legUpper.add(thighPiston);

    const legLower = new THREE.Group();
    legLower.name = `leg_${tag}_lower`;
    legLower.position.set(0, -0.44, 0);
    legUpper.add(legLower);
    bones[legLower.name] = legLower;

    const kneeGuard = mk(new THREE.BoxGeometry(0.16, 0.14, 0.12), hazardAmber, { metalness: 0.55, roughness: 0.35 });
    kneeGuard.position.set(0, 0.02, 0.11);
    legLower.add(kneeGuard);

    const shin = mk(new THREE.BoxGeometry(0.17, 0.4, 0.21), armorMid, { metalness: 0.65, roughness: 0.34 });
    shin.position.y = -0.21;
    legLower.add(shin);

    const foot = new THREE.Group();
    foot.name = `foot_${tag}`;
    foot.position.set(0, -0.42, 0);
    legLower.add(foot);
    bones[foot.name] = foot;

    const boot = mk(new THREE.BoxGeometry(0.22, 0.1, 0.36), chassisDark, { metalness: 0.72, roughness: 0.38 });
    boot.position.set(0, -0.05, 0.05);
    foot.add(boot);
  }

  root.scale.setScalar(scale);

  const update = (timeSec: number, clipMode: CreatureClipMode = 'idle') => {
    const t = stepTime(timeSec);
    const pulse = 1 + Math.sin(t * 4.5) * 0.08;
    bones.reactor_core.scale.set(pulse, 1, pulse);

    if (clipMode === 'idle') {
      const hum = Math.sin(t * 2.2) * 0.015;
      pelvis.position.set(0, 1.02 + hum, 0);
      pelvis.rotation.set(0, 0, 0);
      torso.rotation.set(0, Math.sin(t * 0.8) * 0.08, 0);
      head.rotation.set(0, Math.sin(t * 1.1) * 0.32, 0);

      bones.cannon_l.rotation.set(-0.08 + Math.sin(t * 1.4) * 0.06, 0, 0);
      bones.cannon_r.rotation.set(-0.08 + Math.cos(t * 1.4) * 0.06, 0, 0);
      bones.cannon_l.position.z = -0.06;
      bones.cannon_r.position.z = -0.06;

      bones.arm_l_upper.rotation.set(0.08, 0, -0.1);
      bones.arm_r_upper.rotation.set(0.08, 0, 0.1);
      bones.arm_l_lower.rotation.x = -0.35;
      bones.arm_r_lower.rotation.x = -0.35;

      bones.leg_l_upper.rotation.x = 0;
      bones.leg_r_upper.rotation.x = 0;
      bones.leg_l_lower.rotation.x = 0;
      bones.leg_r_lower.rotation.x = 0;
      bones.foot_l.rotation.x = 0;
      bones.foot_r.rotation.x = 0;
    } else if (clipMode === 'move') {
      // Heavy mechanical stomp march
      const m = t * 4.6;
      const stepL = Math.sin(m);
      const stepR = Math.sin(m + Math.PI);

      pelvis.position.set(Math.sin(m) * 0.03, 1.02 + Math.abs(Math.cos(m)) * 0.04, 0);
      pelvis.rotation.set(0.05, Math.sin(m) * 0.06, Math.cos(m) * 0.04);
      torso.rotation.set(0.04, -Math.sin(m) * 0.1, 0);
      head.rotation.set(0, Math.sin(m) * 0.08, 0);

      bones.leg_l_upper.rotation.x = -stepL * 0.52;
      bones.leg_r_upper.rotation.x = -stepR * 0.52;
      bones.leg_l_lower.rotation.x = Math.max(0, Math.cos(m)) * 0.68;
      bones.leg_r_lower.rotation.x = Math.max(0, Math.cos(m + Math.PI)) * 0.68;
      bones.foot_l.rotation.x = -bones.leg_l_upper.rotation.x * 0.35;
      bones.foot_r.rotation.x = -bones.leg_r_upper.rotation.x * 0.35;

      bones.arm_l_upper.rotation.x = stepL * 0.45;
      bones.arm_r_upper.rotation.x = stepR * 0.45;
      bones.arm_l_upper.rotation.z = -0.08;
      bones.arm_r_upper.rotation.z = 0.08;
      bones.arm_l_lower.rotation.x = -0.45;
      bones.arm_r_lower.rotation.x = -0.45;

      bones.cannon_l.rotation.x = Math.sin(m * 2) * 0.06;
      bones.cannon_r.rotation.x = Math.sin(m * 2) * 0.06;
      bones.cannon_l.position.z = -0.06;
      bones.cannon_r.position.z = -0.06;
    } else {
      // Attack: Braced plasma cannon barrage + hydraulic punch
      const fire = t * 10.0;
      const recoilL = Math.max(0, Math.sin(fire));
      const recoilR = Math.max(0, Math.sin(fire + Math.PI));

      pelvis.position.set(0, 0.96, 0);
      pelvis.rotation.set(0.06, -0.12, 0);
      torso.rotation.set(0.08, 0.16 + Math.sin(fire * 0.5) * 0.06, 0);
      head.rotation.set(-0.04, -0.06, 0);

      bones.cannon_l.rotation.x = 0.04 - recoilL * 0.14;
      bones.cannon_r.rotation.x = 0.04 - recoilR * 0.14;
      bones.cannon_l.position.z = -0.06 - recoilL * 0.14;
      bones.cannon_r.position.z = -0.06 - recoilR * 0.14;

      bones.arm_r_upper.rotation.set(-1.15 - recoilR * 0.25, 0, 0.12);
      bones.arm_r_lower.rotation.x = -0.25;
      bones.arm_l_upper.rotation.set(-0.65, 0, -0.24);
      bones.arm_l_lower.rotation.x = -0.85;

      // Braced wide stance
      bones.leg_l_upper.rotation.x = -0.22;
      bones.leg_r_upper.rotation.x = 0.18;
      bones.leg_l_lower.rotation.x = 0.28;
      bones.leg_r_lower.rotation.x = 0.14;
    }
  };

  update(0, 'idle');
  return { root, bones, update, setWireframe };
}

export function buildUniversalCreature(
  kind: UniversalCreatureKind,
  style: StyleConfig,
  scale = 1
): CreatureRigHandle {
  switch (kind) {
    case 'bird':
      return buildBirdRig(style, scale);
    case 'dragon':
      return buildDragonRig(style, scale);
    case 'spider':
      return buildSpiderRig(style, scale);
    case 'fish':
      return buildFishRig(style, scale);
    case 'horse':
      return buildHorseRig(style, scale);
    case 'robot':
      return buildRobotRig(style, scale);
  }
}
