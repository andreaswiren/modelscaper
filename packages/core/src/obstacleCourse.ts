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

export interface ObstacleCourseHandle {
  group: THREE.Group;
  totalLengthM: number;
  sampleAutoRun: (timeSec: number) => CourseStepSample;
}

/**
 * Stride-inspired metered 36m locomotion & parkour obstacle testing course:
 *   0–5m   : Sprint Acceleration Runway
 *   5–8m   : Low Hurdle (0.72m rail) -> Jump / Hurdle
 *   9–13m  : Low Slide Barrier (1.05m beam) -> Tactical Slide
 *   14–18m : Chasm Gap (2.2m) -> Running Leap
 *   19–22m : Vault Block (1.05m) -> Vault / Jump Over
 *   23–28m : Stairs Up + Elevated Platform + Drop Roll
 *   29–34m : Sprint + Combat Target Dummy Strike
 */
export function buildStrideObstacleCourse(style: StyleConfig): ObstacleCourseHandle {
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

  // Track segments (leaving a clear 2.4m chasm gap between z=14.8 and z=17.2)
  const deckA = mk(new THREE.BoxGeometry(5.2, 0.24, 16.5), '#1e293b', { roughness: 0.85 });
  deckA.position.set(0, -0.12, 6.55); // z: -1.7 to +14.8
  group.add(deckA);

  const deckB = mk(new THREE.BoxGeometry(5.2, 0.24, 19.5), '#1e293b', { roughness: 0.85 });
  deckB.position.set(0, -0.12, 26.95); // z: +17.2 to +36.7
  group.add(deckB);

  // Side guide curbs & metre ticks every 2 metres
  for (let z = 0; z <= 34; z += 2) {
    if (z >= 15 && z <= 17) continue;
    const stripe = mk(new THREE.BoxGeometry(4.6, 0.015, 0.08), z % 4 === 0 ? '#38bdf8' : '#475569', {
      emissive: z % 4 === 0 ? '#0284c7' : undefined,
      emissiveIntensity: z % 4 === 0 ? 0.5 : 0
    });
    stripe.position.set(0, 0.008, z);
    group.add(stripe);
  }

  for (const x of [-2.55, 2.55]) {
    const railA = mk(new THREE.BoxGeometry(0.14, 0.14, 16.5), '#334155');
    railA.position.set(x, 0.07, 6.55);
    const railB = mk(new THREE.BoxGeometry(0.14, 0.14, 19.5), '#334155');
    railB.position.set(x, 0.07, 26.95);
    group.add(railA, railB);
  }

  // Start Gate (z = 0)
  for (const x of [-1.8, 1.8]) {
    const post = mk(new THREE.BoxGeometry(0.16, 2.5, 0.16), '#0ea5e9', { emissive: '#0284c7', emissiveIntensity: 0.45 });
    post.position.set(x, 1.25, -0.6);
    group.add(post);
  }
  const startBanner = mk(new THREE.BoxGeometry(3.8, 0.34, 0.14), '#0284c7', { emissive: '#0284c7', emissiveIntensity: 0.6 });
  startBanner.position.set(0, 2.45, -0.6);
  group.add(startBanner);

  // OBSTACLE 1: Low Hurdle at z = 6.5 (height 0.72m)
  for (const x of [-1.45, 1.45]) {
    const leg = mk(new THREE.BoxGeometry(0.12, 0.76, 0.12), '#f59e0b');
    leg.position.set(x, 0.38, 6.5);
    group.add(leg);
  }
  const hurdleBar = mk(new THREE.BoxGeometry(3.0, 0.12, 0.1), '#fbbf24', { emissive: '#d97706', emissiveIntensity: 0.35 });
  hurdleBar.position.set(0, 0.72, 6.5);
  group.add(hurdleBar);

  // OBSTACLE 2: Slide Barrier / Low Beam at z = 11.2 (clearance 1.02m)
  for (const x of [-1.75, 1.75]) {
    const post = mk(new THREE.BoxGeometry(0.18, 2.2, 0.2), '#334155');
    post.position.set(x, 1.1, 11.2);
    group.add(post);
  }
  const slideBeam = mk(new THREE.BoxGeometry(3.6, 0.92, 0.55), '#ec4899', { emissive: '#be185d', emissiveIntensity: 0.35 });
  slideBeam.position.set(0, 1.52, 11.2);
  group.add(slideBeam);

  // OBSTACLE 3: Chasm Warning Edges at z = 14.8 & z = 17.2
  for (const edgeZ of [14.72, 17.28]) {
    const edge = mk(new THREE.BoxGeometry(5.1, 0.06, 0.2), '#ef4444', { emissive: '#dc2626', emissiveIntensity: 0.7 });
    edge.position.set(0, 0.02, edgeZ);
    group.add(edge);
  }

  // OBSTACLE 4: Vault Block at z = 20.5 (height 0.98m)
  const vaultBlock = mk(new THREE.BoxGeometry(2.6, 0.98, 0.75), '#10b981', { roughness: 0.5 });
  vaultBlock.position.set(0, 0.49, 20.5);
  const vaultTrim = mk(new THREE.BoxGeometry(2.64, 0.08, 0.79), '#34d399', { emissive: '#059669', emissiveIntensity: 0.5 });
  vaultTrim.position.set(0, 0.98, 20.5);
  group.add(vaultBlock, vaultTrim);

  // OBSTACLE 5: Stairs (z = 23.6..25.6) + Elevated Platform (z = 25.6..27.6, h=1.2m) + Drop Roll zone
  for (let s = 0; s < 5; s++) {
    const step = mk(new THREE.BoxGeometry(2.6, 0.24, 0.4), '#475569');
    step.position.set(0, 0.12 + s * 0.24, 23.8 + s * 0.4);
    group.add(step);
  }
  const platform = mk(new THREE.BoxGeometry(2.8, 1.2, 2.0), '#334155');
  platform.position.set(0, 0.6, 26.6);
  const platTrim = mk(new THREE.BoxGeometry(2.84, 0.06, 2.04), '#6366f1', { emissive: '#4f46e5', emissiveIntensity: 0.45 });
  platTrim.position.set(0, 1.21, 26.6);
  group.add(platform, platTrim);

  // OBSTACLE 6: Combat Target Dummy at z = 33.0
  const base = mk(new THREE.CylinderGeometry(0.38, 0.44, 0.16, 12), '#475569');
  base.position.set(0, 0.08, 33.2);
  const pole = mk(new THREE.CylinderGeometry(0.06, 0.08, 1.55, 8), '#78350f');
  pole.position.set(0, 0.85, 33.2);
  const chestTarget = mk(new THREE.CylinderGeometry(0.24, 0.2, 0.58, 10), '#dc2626', { emissive: '#991b1b', emissiveIntensity: 0.35 });
  chestTarget.position.set(0, 1.22, 33.2);
  const headTarget = mk(new THREE.SphereGeometry(0.16, 10, 10), '#fca5a5');
  headTarget.position.set(0, 1.66, 33.2);
  group.add(base, pole, chestTarget, headTarget);

  const totalLengthM = 34.0;
  const cycleDurationSec = 10.5;

  const sampleAutoRun = (timeSec: number): CourseStepSample => {
    const tNorm = ((timeSec % cycleDurationSec) + cycleDurationSec) % cycleDurationSec / cycleDurationSec;
    const z = tNorm * totalLengthM;

    if (z < 5.0) {
      return { z, y: 0, clipId: z < 1.8 ? 'run' : 'sprint', zoneLabel: '1. Sprint Runway', progressNorm: tNorm };
    }
    if (z < 8.2) {
      const u = (z - 5.0) / 3.2;
      const y = Math.sin(u * Math.PI) * 1.15;
      return { z, y, clipId: 'jump_running', zoneLabel: '2. Hurdle Leap', progressNorm: tNorm };
    }
    if (z < 9.5) {
      return { z, y: 0, clipId: 'sprint', zoneLabel: 'Approach Slide', progressNorm: tNorm };
    }
    if (z < 12.9) {
      return { z, y: 0, clipId: 'slide', zoneLabel: '3. Tactical Slide', progressNorm: tNorm };
    }
    if (z < 14.3) {
      return { z, y: 0, clipId: 'sprint', zoneLabel: 'Chasm Take-Off', progressNorm: tNorm };
    }
    if (z < 17.8) {
      const u = (z - 14.3) / 3.5;
      const y = Math.sin(u * Math.PI) * 1.28;
      return { z, y, clipId: 'jump_running', zoneLabel: '4. Chasm Gap Jump', progressNorm: tNorm };
    }
    if (z < 19.2) {
      return { z, y: 0, clipId: 'run', zoneLabel: 'Vault Approach', progressNorm: tNorm };
    }
    if (z < 22.0) {
      const u = (z - 19.2) / 2.8;
      const y = Math.sin(u * Math.PI) * 1.25;
      return { z, y, clipId: 'jump_standing', zoneLabel: '5. Block Vault', progressNorm: tNorm };
    }
    if (z < 23.6) {
      return { z, y: 0, clipId: 'run', zoneLabel: 'Stair Approach', progressNorm: tNorm };
    }
    if (z < 25.6) {
      const u = (z - 23.6) / 2.0;
      return { z, y: u * 1.2, clipId: 'run', zoneLabel: '6. Stair Climb', progressNorm: tNorm };
    }
    if (z < 27.6) {
      return { z, y: 1.2, clipId: 'sprint', zoneLabel: 'Elevated Platform', progressNorm: tNorm };
    }
    if (z < 29.0) {
      const u = (z - 27.6) / 1.4;
      const y = Math.max(0, 1.2 * (1 - u * u));
      return { z, y, clipId: 'long_fall', zoneLabel: '7. Platform Drop', progressNorm: tNorm };
    }
    if (z < 30.8) {
      return { z, y: 0, clipId: 'roll', zoneLabel: '8. Landing Dodge Roll', progressNorm: tNorm };
    }
    if (z < 32.0) {
      return { z, y: 0, clipId: 'run', zoneLabel: 'Target Approach', progressNorm: tNorm };
    }
    return { z: Math.min(32.2, z), y: 0, clipId: 'sword_slash_r', zoneLabel: '9. Target Strike!', progressNorm: tNorm };
  };

  return { group, totalLengthM, sampleAutoRun };
}
