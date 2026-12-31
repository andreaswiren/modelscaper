import * as THREE from 'three';
import type { StyleConfig } from '@modelscaper/schema';
import { attachOutlineIfNeeded, createStyledMaterial } from './styles';

export interface CourseStepSample {
  z: number;
  y: number;
  clipId: string;
  zoneLabel: string;
  progressNorm: number;
}

export interface CourseCollisionSample {
  x: number;
  y: number;
  z: number;
  vy: number;
  groundY: number;
  grounded: boolean;
  blocked: boolean;
  underBeam: boolean;
  finished: boolean;
  zoneLabel: string;
}

export interface ObstacleCourseHandle {
  group: THREE.Group;
  totalLengthM: number;
  cycleDurationSec: number;
  sampleAutoRun: (timeSec: number) => CourseStepSample;
  sampleCourseGroundAndObstacles: (
    x: number,
    z: number,
    y: number,
    vy: number,
    crouching: boolean,
    prevX?: number,
    prevZ?: number
  ) => CourseCollisionSample;
}

/** Shared obstacle geometry constants so 3D visuals, auto-run arcs, and manual collisions match to the millimetre */
export const STRIDE_COURSE_METRICS = {
  totalLengthM: 36.0,
  trackHalfWidth: 2.35,
  hurdle1Z: 6.2,
  hurdle1Height: 0.72,
  hurdle1HalfWidth: 1.6,
  lowBeamZMin: 10.2,
  lowBeamZMax: 11.4,
  lowBeamClearanceY: 1.12,
  lowBeamTopY: 2.08,
  lowBeamHalfWidth: 1.9,
  vaultZMin: 15.0,
  vaultZMax: 17.2,
  vaultHeight: 1.05,
  vaultHalfWidth: 1.5,
  rampZStart: 19.8,
  rampZEnd: 23.4,
  catwalkZEnd: 26.6,
  catwalkHeight: 1.35,
  rampHalfWidth: 1.5,
  hurdle2Z: 31.2,
  hurdle2Height: 0.78,
  hurdle2HalfWidth: 1.6,
  finishArchZ: 34.5
} as const;

/**
 * Pure deterministic ground height & obstacle collision solver for Manual Play (WASD + Space + C/Ctrl + Shift).
 * Handles hurdle clearance, low overhead beam slide checks, vault box step-on/blocking, smooth angled ramp slope,
 * elevated catwalk standing height, and finish gate detection.
 */
export function sampleCourseGroundAndObstacles(
  x: number,
  z: number,
  y: number,
  vy: number,
  crouching: boolean,
  prevX = x,
  prevZ = z
): CourseCollisionSample {
  const M = STRIDE_COURSE_METRICS;
  let nextX = THREE.MathUtils.clamp(x, -M.trackHalfWidth, M.trackHalfWidth);
  let nextZ = THREE.MathUtils.clamp(z, -0.8, M.totalLengthM + 0.5);
  let nextY = y;
  let nextVy = vy;
  let blocked = false;
  let underBeam = false;
  let zoneLabel = '1. Sprint Lane';

  const charRadius = 0.24;
  const uprightHeight = 1.68;

  // 1. Hurdle #1 collision (z = 6.2, height = 0.72m)
  if (
    Math.abs(nextX) < M.hurdle1HalfWidth + charRadius &&
    nextZ > M.hurdle1Z - 0.28 &&
    nextZ < M.hurdle1Z + 0.28 &&
    nextY < M.hurdle1Height - 0.1
  ) {
    nextZ = prevZ <= M.hurdle1Z ? Math.min(prevZ, M.hurdle1Z - 0.29) : Math.max(prevZ, M.hurdle1Z + 0.29);
    blocked = true;
    zoneLabel = '2. Hurdle #1 — Press Space to Jump!';
  }

  // 2. Low Overhead Beam collision (z = 10.2..11.4, clearance = 1.12m)
  const inBeamSpan =
    Math.abs(nextX) < M.lowBeamHalfWidth + charRadius &&
    nextZ > M.lowBeamZMin - charRadius &&
    nextZ < M.lowBeamZMax + charRadius;
  if (inBeamSpan) {
    if (crouching && nextY < 0.22) {
      underBeam = true;
      zoneLabel = '3. Low Beam Slide — Clear!';
    } else if (nextY + uprightHeight > M.lowBeamClearanceY && nextY < M.lowBeamTopY - 0.08) {
      // Block upright runner from clipping through overhead beam
      nextZ =
        prevZ <= (M.lowBeamZMin + M.lowBeamZMax) * 0.5
          ? Math.min(prevZ, M.lowBeamZMin - charRadius - 0.02)
          : Math.max(prevZ, M.lowBeamZMax + charRadius + 0.02);
      blocked = true;
      zoneLabel = '3. Low Beam — Hold Ctrl or Press C to Slide!';
    }
  }

  // 3. Vault Box (z = 15.0..17.2, height = 1.05m): jump ONTO top, or blocked at vertical faces
  const inVaultFootprint =
    Math.abs(nextX) < M.vaultHalfWidth + charRadius &&
    nextZ > M.vaultZMin - charRadius &&
    nextZ < M.vaultZMax + charRadius;
  let supportY = 0;

  if (inVaultFootprint) {
    if (nextY >= M.vaultHeight - 0.26) {
      // Cleanly stepping/landing on top of the vault box!
      supportY = Math.max(supportY, M.vaultHeight);
    } else {
      // Solid box side collision
      const prevOutsideZ = prevZ <= M.vaultZMin - charRadius || prevZ >= M.vaultZMax + charRadius;
      if (prevOutsideZ) {
        nextZ = prevZ <= M.vaultZMin ? M.vaultZMin - charRadius - 0.01 : M.vaultZMax + charRadius + 0.01;
      } else {
        nextX = prevX < 0 ? -(M.vaultHalfWidth + charRadius + 0.01) : M.vaultHalfWidth + charRadius + 0.01;
      }
      blocked = true;
      zoneLabel = '4. Vault Box — Press Space to Climb Over!';
    }
  }

  // 4. Smooth Angled Ramp (z = 19.8..23.4 -> 0..1.35m) & Elevated Catwalk (z = 23.4..26.6 -> 1.35m)
  const inRampWidth = Math.abs(nextX) < M.rampHalfWidth + charRadius * 0.6;
  if (inRampWidth && nextZ >= M.rampZStart && nextZ <= M.rampZEnd) {
    const u = (nextZ - M.rampZStart) / (M.rampZEnd - M.rampZStart);
    const rampY = u * M.catwalkHeight;
    if (nextY >= rampY - 0.35) {
      supportY = Math.max(supportY, rampY);
    } else {
      // Approaching from side underneath tall end of ramp
      nextX = prevX < 0 ? -(M.rampHalfWidth + charRadius * 0.6 + 0.02) : M.rampHalfWidth + charRadius * 0.6 + 0.02;
      blocked = true;
    }
  } else if (inRampWidth && nextZ > M.rampZEnd && nextZ <= M.catwalkZEnd) {
    if (nextY >= M.catwalkHeight - 0.35) {
      supportY = Math.max(supportY, M.catwalkHeight);
    } else {
      // Blocked from walking into vertical sides/back wall of elevated catwalk
      const prevBehind = prevZ >= M.catwalkZEnd;
      if (prevBehind) {
        nextZ = M.catwalkZEnd + 0.02;
      } else {
        nextX = prevX < 0 ? -(M.rampHalfWidth + charRadius * 0.6 + 0.02) : M.rampHalfWidth + charRadius * 0.6 + 0.02;
      }
      blocked = true;
    }
  }

  // 5. Hurdle #2 collision (z = 31.2, height = 0.78m)
  if (
    Math.abs(nextX) < M.hurdle2HalfWidth + charRadius &&
    nextZ > M.hurdle2Z - 0.28 &&
    nextZ < M.hurdle2Z + 0.28 &&
    nextY < M.hurdle2Height - 0.1
  ) {
    nextZ = prevZ <= M.hurdle2Z ? Math.min(prevZ, M.hurdle2Z - 0.29) : Math.max(prevZ, M.hurdle2Z + 0.29);
    blocked = true;
    zoneLabel = '7. Hurdle #2 — Press Space to Leap!';
  }

  // Resolve vertical landing / ramp slope snapping (including downhill ramp adhesion across 20-60fps)
  const inRampSpan = inRampWidth && nextZ >= M.rampZStart - 0.15 && nextZ <= M.rampZEnd + 0.15;
  const snapMargin = inRampSpan && nextVy <= 0.15 ? 0.22 : 0.06;
  let grounded = false;
  if (nextY <= supportY + snapMargin && nextVy <= 0.25) {
    nextY = supportY;
    nextVy = 0;
    grounded = true;
  } else if (nextY < supportY) {
    nextY = supportY;
    nextVy = Math.max(0, nextVy);
    grounded = true;
  }

  // Zone label lookup when not displaying a collision prompt
  const finished = nextZ >= M.finishArchZ;
  if (!blocked && !underBeam) {
    if (nextZ < 4.8) zoneLabel = '1. Start Sprint Lane';
    else if (nextZ < 8.4) zoneLabel = '2. Hurdle #1 Leap';
    else if (nextZ < 13.0) zoneLabel = '3. Low Overhead Beam';
    else if (nextZ < 18.4) zoneLabel = '4. Vault Box & Platform';
    else if (nextZ < 23.4) zoneLabel = '5. Angled Speed Ramp';
    else if (nextZ < 27.2) zoneLabel = '6. Elevated Catwalk';
    else if (nextZ < 29.8) zoneLabel = '7. Drop & Roll Pad';
    else if (nextZ < 33.4) zoneLabel = '8. Hurdle #2 Sprint';
    else zoneLabel = '9. Finish Arch — Course Complete!';
  }

  return {
    x: nextX,
    y: nextY,
    z: nextZ,
    vy: nextVy,
    groundY: supportY,
    grounded,
    blocked,
    underBeam,
    finished,
    zoneLabel
  };
}

/**
 * Stride-inspired metered 36m locomotion & parkour obstacle testing course:
 *   0–4.8m   : Start Gate & Sprint Runway
 *   4.8–7.8m : Hurdle #1 (0.72m rail) -> Running Jump Over
 *   8.8–12.6m: Low Overhead Beam (1.12m clearance) -> Tactical Slide Under
 *   14.2–18.5m: Vault Box / Platform (1.05m) -> Ledge Climb / Jump Onto & Over
 *   19.8–26.6m: Smooth Angled Ramp + Elevated Catwalk (1.35m) -> Uphill Sprint
 *   26.6–29.5m: Elevated Drop + Cushioned Roll Landing Pad -> Freefall + Roll
 *   29.8–32.6m: Hurdle #2 (0.78m rail) -> Running Leap Over
 *   33.0–36.0m: Glowing Finish Arch + Victory Podium -> Celebrate!
 */
export function buildStrideObstacleCourse(style: StyleConfig): ObstacleCourseHandle {
  const M = STRIDE_COURSE_METRICS;
  const group = new THREE.Group();
  group.name = 'stride_obstacle_course';

  const mk = (
    geo: THREE.BufferGeometry,
    hex: string,
    opts: { metalness?: number; roughness?: number; emissive?: string; emissiveIntensity?: number } = {}
  ) => {
    const m = new THREE.Mesh(geo, createStyledMaterial(hex, style, opts));
    m.castShadow = true;
    m.receiveShadow = true;
    attachOutlineIfNeeded(m, style);
    return m;
  };

  // Continuous well-lit 38.5m runway deck (z: -1.8 to +36.7, top surface flush at Y=0.000)
  const deck = mk(new THREE.BoxGeometry(5.6, 0.24, 38.5), '#3b4d63', { roughness: 0.8, metalness: 0.08 });
  deck.position.set(0, -0.124, 17.45);
  group.add(deck);

  // Subtle center sprint lane inlay (top flush at Y=0.000 so boot soles rest cleanly on top)
  const laneInlay = mk(new THREE.BoxGeometry(2.6, 0.01, 37.6), '#4a607a', { roughness: 0.76, metalness: 0.06 });
  laneInlay.position.set(0, -0.005, 17.4);
  group.add(laneInlay);

  // Side guide curbs & glowing beacon posts every 6m
  for (const x of [-2.72, 2.72]) {
    const curb = mk(new THREE.BoxGeometry(0.18, 0.16, 38.5), '#334155', { roughness: 0.7 });
    curb.position.set(x, 0.08, 17.45);
    group.add(curb);

    const railGlow = mk(new THREE.BoxGeometry(0.06, 0.04, 38.2), '#0ea5e9', {
      emissive: '#0284c7',
      emissiveIntensity: 0.55
    });
    railGlow.position.set(x * 0.96, 0.17, 17.45);
    group.add(railGlow);
  }

  // Metre ticks every 2m along the runway (flush at Y=+0.001)
  for (let z = 0; z <= 36; z += 2) {
    const major = z % 6 === 0;
    const stripe = mk(new THREE.BoxGeometry(4.8, 0.006, major ? 0.12 : 0.07), major ? '#38bdf8' : '#64748b', {
      emissive: major ? '#0284c7' : undefined,
      emissiveIntensity: major ? 0.65 : 0
    });
    stripe.position.set(0, -0.001, z);
    group.add(stripe);
  }

  // Subtle accent fill lights (kept low so keyLight directional shadows stay deep and high-contrast all 36m)
  const courseLightMid = new THREE.PointLight('#bae6fd', 2.0, 26, 1.6);
  courseLightMid.position.set(0, 5.2, 16.0);
  const courseLightEnd = new THREE.PointLight('#fde68a', 2.0, 24, 1.6);
  courseLightEnd.position.set(0, 5.2, 33.5);
  group.add(courseLightMid, courseLightEnd);

  // START GATE (z = -0.5)
  for (const x of [-2.0, 2.0]) {
    const post = mk(new THREE.BoxGeometry(0.18, 2.75, 0.18), '#0ea5e9', {
      emissive: '#0284c7',
      emissiveIntensity: 0.5
    });
    post.position.set(x, 1.375, -0.5);
    group.add(post);
  }
  const startBanner = mk(new THREE.BoxGeometry(4.2, 0.36, 0.16), '#0284c7', {
    emissive: '#0369a1',
    emissiveIntensity: 0.65
  });
  startBanner.position.set(0, 2.65, -0.5);
  group.add(startBanner);

  // OBSTACLE 1: Hurdle #1 at z = 6.2 (height 0.72m)
  for (const x of [-M.hurdle1HalfWidth, M.hurdle1HalfWidth]) {
    const leg = mk(new THREE.BoxGeometry(0.14, M.hurdle1Height + 0.06, 0.14), '#f59e0b');
    leg.position.set(x, (M.hurdle1Height + 0.06) * 0.5, M.hurdle1Z);
    const foot = mk(new THREE.BoxGeometry(0.16, 0.06, 0.45), '#b45309');
    foot.position.set(x, 0.03, M.hurdle1Z);
    group.add(leg, foot);
  }
  const hurdle1Bar = mk(new THREE.BoxGeometry(M.hurdle1HalfWidth * 2 + 0.16, 0.12, 0.12), '#fbbf24', {
    emissive: '#d97706',
    emissiveIntensity: 0.45
  });
  hurdle1Bar.position.set(0, M.hurdle1Height, M.hurdle1Z);
  group.add(hurdle1Bar);

  // OBSTACLE 2: Low Overhead Slide Beam at z = 10.2..11.4 (clearance = 1.12m)
  const beamCenterZ = (M.lowBeamZMin + M.lowBeamZMax) * 0.5;
  const beamDepth = M.lowBeamZMax - M.lowBeamZMin;
  const beamThick = M.lowBeamTopY - M.lowBeamClearanceY;
  for (const x of [-M.lowBeamHalfWidth, M.lowBeamHalfWidth]) {
    const post = mk(new THREE.BoxGeometry(0.22, M.lowBeamTopY + 0.25, 0.26), '#334155');
    post.position.set(x, (M.lowBeamTopY + 0.25) * 0.5, beamCenterZ);
    group.add(post);
  }
  const slideBeam = mk(new THREE.BoxGeometry(M.lowBeamHalfWidth * 2 + 0.24, beamThick, beamDepth), '#ec4899', {
    emissive: '#be185d',
    emissiveIntensity: 0.35
  });
  slideBeam.position.set(0, M.lowBeamClearanceY + beamThick * 0.5, beamCenterZ);
  const beamClearanceStrip = mk(new THREE.BoxGeometry(M.lowBeamHalfWidth * 2 + 0.26, 0.08, beamDepth + 0.04), '#fbcfe8', {
    emissive: '#f472b6',
    emissiveIntensity: 0.75
  });
  beamClearanceStrip.position.set(0, M.lowBeamClearanceY + 0.04, beamCenterZ);
  // Slide mat beneath the beam (flush at Y=+0.002)
  const slideMat = mk(new THREE.BoxGeometry(2.8, 0.008, 3.6), '#3b0764', {
    emissive: '#701a75',
    emissiveIntensity: 0.25,
    roughness: 0.35
  });
  slideMat.position.set(0, -0.002, beamCenterZ);
  group.add(slideBeam, beamClearanceStrip, slideMat);

  // OBSTACLE 3: Vault Box / Platform at z = 15.0..17.2 (height = 1.05m)
  const vaultDepth = M.vaultZMax - M.vaultZMin;
  const vaultCenterZ = (M.vaultZMin + M.vaultZMax) * 0.5;
  const vaultBox = mk(new THREE.BoxGeometry(M.vaultHalfWidth * 2, M.vaultHeight, vaultDepth), '#059669', {
    roughness: 0.55
  });
  vaultBox.position.set(0, M.vaultHeight * 0.5, vaultCenterZ);
  const vaultTopTrim = mk(new THREE.BoxGeometry(M.vaultHalfWidth * 2 + 0.06, 0.07, vaultDepth + 0.06), '#34d399', {
    emissive: '#10b981',
    emissiveIntensity: 0.55
  });
  vaultTopTrim.position.set(0, M.vaultHeight - 0.02, vaultCenterZ);
  group.add(vaultBox, vaultTopTrim);

  // OBSTACLE 4: Smooth Angled Ramp (z = 19.8..23.4) + Elevated Catwalk (z = 23.4..26.6, h = 1.35m)
  const rampRun = M.rampZEnd - M.rampZStart;
  const rampShape = new THREE.Shape();
  rampShape.moveTo(0, 0);
  rampShape.lineTo(rampRun, 0);
  rampShape.lineTo(rampRun, M.catwalkHeight);
  rampShape.closePath();
  const rampGeo = new THREE.ExtrudeGeometry(rampShape, {
    depth: M.rampHalfWidth * 2,
    bevelEnabled: false
  });
  // ExtrudeGeometry extrudes along +Z from shape (X=run, Y=height); rotate so run aligns with +Z and width aligns with X
  rampGeo.rotateY(-Math.PI / 2);
  rampGeo.translate(M.rampHalfWidth, 0, M.rampZStart);
  const rampMesh = mk(rampGeo, '#475569', { roughness: 0.65 });
  group.add(rampMesh);

  // Glowing side rails along the ramp slope
  const rampSlopeLen = Math.hypot(rampRun, M.catwalkHeight);
  const rampPitch = Math.atan2(M.catwalkHeight, rampRun);
  for (const x of [-M.rampHalfWidth + 0.05, M.rampHalfWidth - 0.05]) {
    const strip = mk(new THREE.BoxGeometry(0.08, 0.05, rampSlopeLen), '#818cf8', {
      emissive: '#6366f1',
      emissiveIntensity: 0.65
    });
    strip.position.set(x, M.catwalkHeight * 0.5 + 0.025, M.rampZStart + rampRun * 0.5);
    strip.rotation.x = -rampPitch;
    group.add(strip);
  }

  // Elevated Catwalk platform
  const catwalkLen = M.catwalkZEnd - M.rampZEnd;
  const catwalkCenterZ = (M.rampZEnd + M.catwalkZEnd) * 0.5;
  const catwalk = mk(new THREE.BoxGeometry(M.rampHalfWidth * 2, M.catwalkHeight, catwalkLen), '#334155', {
    roughness: 0.65
  });
  catwalk.position.set(0, M.catwalkHeight * 0.5, catwalkCenterZ);
  const catwalkTrim = mk(new THREE.BoxGeometry(M.rampHalfWidth * 2 + 0.06, 0.07, catwalkLen + 0.06), '#6366f1', {
    emissive: '#4f46e5',
    emissiveIntensity: 0.6
  });
  catwalkTrim.position.set(0, M.catwalkHeight - 0.02, catwalkCenterZ);
  group.add(catwalk, catwalkTrim);

  // Cushioned Roll Landing Pad (z = 27.6..29.6)
  const rollPad = mk(new THREE.BoxGeometry(3.0, 0.05, 2.2), '#0f766e', {
    emissive: '#14b8a6',
    emissiveIntensity: 0.35,
    roughness: 0.7
  });
  rollPad.position.set(0, 0.025, 28.5);
  group.add(rollPad);

  // OBSTACLE 5: Hurdle #2 at z = 31.2 (height 0.78m)
  for (const x of [-M.hurdle2HalfWidth, M.hurdle2HalfWidth]) {
    const leg = mk(new THREE.BoxGeometry(0.14, M.hurdle2Height + 0.06, 0.14), '#f97316');
    leg.position.set(x, (M.hurdle2Height + 0.06) * 0.5, M.hurdle2Z);
    const foot = mk(new THREE.BoxGeometry(0.16, 0.06, 0.45), '#9a3412');
    foot.position.set(x, 0.03, M.hurdle2Z);
    group.add(leg, foot);
  }
  const hurdle2Bar = mk(new THREE.BoxGeometry(M.hurdle2HalfWidth * 2 + 0.16, 0.12, 0.12), '#fb923c', {
    emissive: '#ea580c',
    emissiveIntensity: 0.5
  });
  hurdle2Bar.position.set(0, M.hurdle2Height, M.hurdle2Z);
  group.add(hurdle2Bar);

  // OBSTACLE 6: Finish Arch (z = 34.5) + Victory Podium Mat (z = 35.4)
  for (const x of [-2.1, 2.1]) {
    const pillar = mk(new THREE.BoxGeometry(0.24, 3.1, 0.24), '#10b981', {
      emissive: '#059669',
      emissiveIntensity: 0.55
    });
    pillar.position.set(x, 1.55, M.finishArchZ);
    group.add(pillar);
  }
  const finishHeader = mk(new THREE.BoxGeometry(4.5, 0.42, 0.24), '#fbbf24', {
    emissive: '#d97706',
    emissiveIntensity: 0.7
  });
  finishHeader.position.set(0, 2.98, M.finishArchZ);
  const finishMat = mk(new THREE.BoxGeometry(3.4, 0.04, 1.8), '#065f46', {
    emissive: '#10b981',
    emissiveIntensity: 0.45
  });
  finishMat.position.set(0, 0.02, 35.3);
  group.add(finishHeader, finishMat);

  // Optional side combat target dummy near finish (off-center so it doesn't block the finish line)
  const dummyBase = mk(new THREE.CylinderGeometry(0.32, 0.38, 0.14, 12), '#475569');
  dummyBase.position.set(1.75, 0.07, 33.8);
  const dummyPole = mk(new THREE.CylinderGeometry(0.055, 0.07, 1.5, 8), '#78350f');
  dummyPole.position.set(1.75, 0.82, 33.8);
  const dummyTorso = mk(new THREE.CylinderGeometry(0.22, 0.18, 0.54, 10), '#dc2626', {
    emissive: '#991b1b',
    emissiveIntensity: 0.35
  });
  dummyTorso.position.set(1.75, 1.18, 33.8);
  const dummyHead = mk(new THREE.SphereGeometry(0.15, 10, 10), '#fca5a5');
  dummyHead.position.set(1.75, 1.6, 33.8);
  group.add(dummyBase, dummyPole, dummyTorso, dummyHead);

  const totalLengthM = M.totalLengthM;
  const cycleDurationSec = 13.5;

  /**
   * Smoothly drives the character across all 36m with mathematically matched Y arcs,
   * ramp slopes, vault climb, low-beam slide, drop roll, and finish celebration!
   */
  const sampleAutoRun = (timeSec: number): CourseStepSample => {
    const cycleT = ((timeSec % cycleDurationSec) + cycleDurationSec) % cycleDurationSec;
    const progressNorm = cycleT / cycleDurationSec;

    // Reserve the final 1.8 seconds of each cycle to celebrate at the Finish Arch!
    const runDuration = cycleDurationSec - 1.8;
    const runNorm = Math.min(1, cycleT / runDuration);
    const z = runNorm * 35.2;

    if (cycleT >= runDuration) {
      return { z: 35.2, y: 0, clipId: 'celebrate', zoneLabel: '9. Finish Arch — Victory!', progressNorm };
    }
    if (z < 1.6) {
      return { z, y: 0, clipId: 'run', zoneLabel: '1. Start Gate Launch', progressNorm };
    }
    if (z < 4.7) {
      return { z, y: 0, clipId: 'sprint', zoneLabel: '1. Sprint Lane', progressNorm };
    }
    if (z < 7.8) {
      // Hurdle #1 at z = 6.2 (height 0.72m) -> clears at peak y = 1.18m!
      const u = (z - 4.7) / 3.1;
      const y = Math.sin(u * Math.PI) * 1.18;
      return { z, y, clipId: 'jump_running', zoneLabel: '2. Hurdle #1 Leap', progressNorm };
    }
    if (z < 8.9) {
      return { z, y: 0, clipId: 'sprint', zoneLabel: 'Approach Low Beam', progressNorm };
    }
    if (z < 9.75) {
      // Fluid crouch-dip drop-in from sprint into low slide
      return { z, y: 0, clipId: 'slide_enter', zoneLabel: '3. Low Beam — Slide Entry', progressNorm };
    }
    if (z < 11.75) {
      // Low Overhead Beam at z = 10.2..11.4 -> sustained tactical slide underneath!
      return { z, y: 0, clipId: 'slide_hold', zoneLabel: '3. Low Beam Slide', progressNorm };
    }
    if (z < 12.6) {
      // Fluid athletic push-up recovery back into run stride
      return { z, y: 0, clipId: 'slide_exit', zoneLabel: '3. Low Beam — Slide Recovery', progressNorm };
    }
    if (z < 14.1) {
      return { z, y: 0, clipId: 'run', zoneLabel: 'Approach Vault Box', progressNorm };
    }
    if (z < 15.2) {
      // Crisp athletic leap smoothly up onto the 1.05m Vault Box
      const u = (z - 14.1) / 1.1;
      const y = u * M.vaultHeight + Math.sin(u * Math.PI) * 0.32;
      return { z, y, clipId: 'jump_running', zoneLabel: '4. Vault Box Leap', progressNorm };
    }
    if (z < 17.2) {
      // Run cleanly across top of the Vault Box at exact y = 1.05m
      return { z, y: M.vaultHeight, clipId: 'run', zoneLabel: '4. Vault Platform', progressNorm };
    }
    if (z < 18.6) {
      // Leap off Vault Box back to ground smoothly
      const u = (z - 17.2) / 1.4;
      const y = Math.max(0, M.vaultHeight * (1 - u * u) + Math.sin(u * Math.PI) * 0.25);
      return { z, y, clipId: 'jump_running', zoneLabel: '4. Vault Disembark', progressNorm };
    }
    if (z < M.rampZStart) {
      return { z, y: 0, clipId: 'sprint', zoneLabel: 'Ramp Approach', progressNorm };
    }
    if (z < M.rampZEnd) {
      // Smooth uphill slope along the angled ramp (y = 0 -> 1.35m)
      const u = (z - M.rampZStart) / (M.rampZEnd - M.rampZStart);
      return { z, y: u * M.catwalkHeight, clipId: 'sprint', zoneLabel: '5. Angled Speed Ramp', progressNorm };
    }
    if (z < M.catwalkZEnd) {
      // Elevated catwalk sprint at exact y = 1.35m
      return { z, y: M.catwalkHeight, clipId: 'sprint', zoneLabel: '6. Elevated Catwalk', progressNorm };
    }
    if (z < 27.9) {
      // Drop off elevated catwalk smoothly to landing pad
      const u = (z - M.catwalkZEnd) / (27.9 - M.catwalkZEnd);
      const y = Math.max(0, M.catwalkHeight * (1 - u * u));
      return { z, y, clipId: 'long_fall', zoneLabel: '7. Catwalk Drop', progressNorm };
    }
    if (z < 29.7) {
      // Tactical landing roll across cushioned pad
      return { z, y: 0, clipId: 'roll', zoneLabel: '7. Landing Roll', progressNorm };
    }
    if (z < 29.95) {
      return { z, y: 0, clipId: 'sprint', zoneLabel: 'Final Hurdle Approach', progressNorm };
    }
    if (z < 32.7) {
      // Hurdle #2 at z = 31.2 (height 0.78m) -> clears at peak y = 1.24m!
      const u = (z - 29.95) / 2.75;
      const y = Math.sin(u * Math.PI) * 1.24;
      return { z, y, clipId: 'jump_running', zoneLabel: '8. Hurdle #2 Leap', progressNorm };
    }
    return { z, y: 0, clipId: 'sprint', zoneLabel: '9. Sprint to Finish Arch!', progressNorm };
  };

  return { group, totalLengthM, cycleDurationSec, sampleAutoRun, sampleCourseGroundAndObstacles };
}
