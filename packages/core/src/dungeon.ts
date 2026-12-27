import * as THREE from 'three';
import type { DungeonTheme, GoreLevel, StyleConfig } from '@modelscaper/schema';
import { attachOutlineIfNeeded, createStyledMaterial } from './styles';

export interface ThemeVisualSpec {
  id: DungeonTheme;
  label: string;
  floorHex: string;
  wallHex: string;
  trimHex: string;
  accentHex: string;
  lightHex: string;
  ambientHex: string;
  fogHex: string;
  fogDensity: number;
  supportsGore: boolean;
  isSciFi: boolean;
}

export const PHASE1_THEMES: Record<string, ThemeVisualSpec> = {
  childish: {
    id: 'childish',
    label: 'Childish',
    floorHex: '#fcd34d',
    wallHex: '#60a5fa',
    trimHex: '#f472b6',
    accentHex: '#34d399',
    lightHex: '#fffbeb',
    ambientHex: '#dbeafe',
    fogHex: '#bae6fd',
    fogDensity: 0.012,
    supportsGore: false,
    isSciFi: false
  },
  true_to_life: {
    id: 'true_to_life',
    label: 'True to Life',
    floorHex: '#57534e',
    wallHex: '#78716c',
    trimHex: '#44403c',
    accentHex: '#d97706',
    lightHex: '#ffedd5',
    ambientHex: '#475569',
    fogHex: '#292524',
    fogDensity: 0.024,
    supportsGore: false,
    isSciFi: false
  },
  dark: {
    id: 'dark',
    label: 'Dark',
    floorHex: '#18181b',
    wallHex: '#27272a',
    trimHex: '#3f3f46',
    accentHex: '#6366f1',
    lightHex: '#a5b4fc',
    ambientHex: '#1e1b4b',
    fogHex: '#09090b',
    fogDensity: 0.045,
    supportsGore: false,
    isSciFi: false
  },
  gory: {
    id: 'gory',
    label: 'Gory',
    floorHex: '#3f2e2e',
    wallHex: '#523434',
    trimHex: '#7f1d1d',
    accentHex: '#dc2626',
    lightHex: '#fca5a5',
    ambientHex: '#450a0a',
    fogHex: '#1c0b0b',
    fogDensity: 0.036,
    supportsGore: true,
    isSciFi: false
  },
  hell: {
    id: 'hell',
    label: 'Hell',
    floorHex: '#1c1917',
    wallHex: '#292524',
    trimHex: '#ea580c',
    accentHex: '#f97316',
    lightHex: '#fb923c',
    ambientHex: '#431407',
    fogHex: '#1a0a04',
    fogDensity: 0.034,
    supportsGore: true,
    isSciFi: false
  },
  cyberpunk: {
    id: 'cyberpunk',
    label: 'Cyberpunk',
    floorHex: '#0f172a',
    wallHex: '#1e293b',
    trimHex: '#ec4899',
    accentHex: '#06b6d4',
    lightHex: '#22d3ee',
    ambientHex: '#311042',
    fogHex: '#090d1f',
    fogDensity: 0.028,
    supportsGore: false,
    isSciFi: true
  },
  space_station_bright: {
    id: 'space_station_bright',
    label: 'Space Station (Bright)',
    floorHex: '#e2e8f0',
    wallHex: '#f8fafc',
    trimHex: '#38bdf8',
    accentHex: '#0ea5e9',
    lightHex: '#ffffff',
    ambientHex: '#cbd5e1',
    fogHex: '#e2e8f0',
    fogDensity: 0.01,
    supportsGore: false,
    isSciFi: true
  }
};

export interface DungeonInteractiveRefs {
  group: THREE.Group;
  doorPivot: THREE.Group;
  chestLid: THREE.Group;
  leverHandle: THREE.Group;
  spikesGroup: THREE.Group;
  ladderBounds: THREE.Box3;
  ledgePos: THREE.Vector3;
  lowTunnelBounds: THREE.Box3;
  themeSpec: ThemeVisualSpec;
  updateInteractives: (time: number, doorOpen: boolean, chestOpen: boolean, leverPulled: boolean) => void;
}

/**
 * 5-room interactive dungeon course with shared grid & collision across all themes:
 * Room 1: Entry Hall with hinged Door & Lever
 * Room 2: Spike Trap Corridor & Low Tunnel (crawl test)
 * Room 3: Chasm Gap & Ledge Platform (jump + ledge climb test)
 * Room 4: Ladder Shaft & Stairs to Upper Balcony
 * Room 5: Treasure & Target Chamber with animated Chest & Combat Targets
 */
export function buildFiveRoomDungeon(
  themeId: DungeonTheme,
  goreLevel: GoreLevel,
  style: StyleConfig
): DungeonInteractiveRefs {
  const themeSpec = PHASE1_THEMES[themeId] ?? PHASE1_THEMES.true_to_life;
  const effectiveGore: GoreLevel = themeSpec.supportsGore ? goreLevel : 'off';
  const group = new THREE.Group();
  group.name = `dungeon_${themeSpec.id}`;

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

  // Floor slabs (leaving a 2.2m gap at z = -6.2 for jumping!)
  const floor1 = mk(new THREE.BoxGeometry(10, 0.3, 8), themeSpec.floorHex, { roughness: themeSpec.isSciFi ? 0.3 : 0.85, metalness: themeSpec.isSciFi ? 0.4 : 0.05 });
  floor1.position.set(0, -0.15, 0);
  group.add(floor1);

  const floor2 = mk(new THREE.BoxGeometry(10, 0.3, 9), themeSpec.floorHex, { roughness: themeSpec.isSciFi ? 0.3 : 0.85, metalness: themeSpec.isSciFi ? 0.4 : 0.05 });
  floor2.position.set(0, -0.15, -10.7);
  group.add(floor2);

  // Side walls (low isometric-friendly height so player stays readable)
  for (const xSide of [-5.1, 5.1]) {
    const wall = mk(new THREE.BoxGeometry(0.4, 2.8, 19.5), themeSpec.wallHex, { roughness: themeSpec.isSciFi ? 0.25 : 0.8 });
    wall.position.set(xSide, 1.4, -5.5);
    group.add(wall);

    // Accent light strips / torches along walls
    for (let z = 2; z >= -13; z -= 4) {
      const accent = mk(new THREE.BoxGeometry(0.15, themeSpec.isSciFi ? 0.14 : 0.45, themeSpec.isSciFi ? 1.8 : 0.25), themeSpec.accentHex, {
        emissive: themeSpec.accentHex,
        emissiveIntensity: 1.1
      });
      accent.position.set(xSide > 0 ? 4.82 : -4.82, 2.1, z);
      group.add(accent);
    }
  }

  // Room 1 divider + Hinged Door + Lever
  const wallLeft = mk(new THREE.BoxGeometry(3.8, 2.8, 0.35), themeSpec.wallHex);
  wallLeft.position.set(-3.1, 1.4, -2.5);
  const wallRight = mk(new THREE.BoxGeometry(3.8, 2.8, 0.35), themeSpec.wallHex);
  wallRight.position.set(3.1, 1.4, -2.5);
  const lintel = mk(new THREE.BoxGeometry(2.4, 0.55, 0.38), themeSpec.trimHex);
  lintel.position.set(0, 2.52, -2.5);
  group.add(wallLeft, wallRight, lintel);

  const doorPivot = new THREE.Group();
  doorPivot.position.set(-1.1, 0, -2.5);
  const doorSlab = mk(new THREE.BoxGeometry(2.15, 2.22, 0.16), themeSpec.trimHex, { metalness: themeSpec.isSciFi ? 0.7 : 0.25 });
  doorSlab.position.set(1.08, 1.11, 0);
  const handle = mk(new THREE.SphereGeometry(0.08, 8, 8), themeSpec.accentHex, { metalness: 0.8 });
  handle.position.set(1.9, 1.05, 0.12);
  doorPivot.add(doorSlab, handle);
  group.add(doorPivot);

  // Interactive Lever next to door
  const leverBase = mk(new THREE.BoxGeometry(0.35, 0.45, 0.25), themeSpec.trimHex);
  leverBase.position.set(1.65, 1.0, -2.2);
  const leverHandle = new THREE.Group();
  leverHandle.position.set(1.65, 1.05, -2.1);
  const leverStick = mk(new THREE.CylinderGeometry(0.03, 0.03, 0.52, 8), themeSpec.accentHex, { metalness: 0.7 });
  leverStick.position.y = 0.24;
  leverHandle.add(leverStick);
  group.add(leverBase, leverHandle);

  // Room 2: Low Tunnel (for crouch/crawl testing) & Spike Trap
  const tunnelTop = mk(new THREE.BoxGeometry(2.8, 0.35, 2.2), themeSpec.trimHex);
  tunnelTop.position.set(-3.4, 1.05, -4.4);
  group.add(tunnelTop);

  const spikesGroup = new THREE.Group();
  spikesGroup.position.set(2.4, 0, -4.4);
  for (let ix = -1; ix <= 1; ix++) {
    for (let iz = -1; iz <= 1; iz++) {
      const spike = mk(new THREE.ConeGeometry(0.09, 0.55, 6), themeSpec.isSciFi ? '#ef4444' : '#cbd5e1', {
        metalness: 0.8,
        emissive: themeSpec.isSciFi ? '#dc2626' : '#000000',
        emissiveIntensity: themeSpec.isSciFi ? 0.9 : 0
      });
      spike.position.set(ix * 0.42, 0.26, iz * 0.42);
      spikesGroup.add(spike);
    }
  }
  group.add(spikesGroup);

  // Room 3: Ledge & Elevated Platform + Stairs + Ladder
  const ledgeBlock = mk(new THREE.BoxGeometry(3.4, 1.75, 3.2), themeSpec.wallHex);
  ledgeBlock.position.set(-3.1, 0.875, -9.8);
  group.add(ledgeBlock);

  // Stairs (5 steps)
  for (let s = 0; s < 5; s++) {
    const step = mk(new THREE.BoxGeometry(1.8, 0.32, 0.42), themeSpec.trimHex);
    step.position.set(-0.4, 0.16 + s * 0.32, -7.4 - s * 0.42);
    group.add(step);
  }

  // Ladder on front face of ledge
  const ladderGroup = new THREE.Group();
  ladderGroup.position.set(-3.1, 0, -8.12);
  for (const rx of [-0.28, 0.28]) {
    const rail = mk(new THREE.CylinderGeometry(0.03, 0.03, 1.9, 8), themeSpec.accentHex);
    rail.position.set(rx, 0.95, 0);
    ladderGroup.add(rail);
  }
  for (let r = 0; r < 6; r++) {
    const rung = mk(new THREE.CylinderGeometry(0.022, 0.022, 0.56, 8), themeSpec.trimHex);
    rung.rotation.z = Math.PI / 2;
    rung.position.set(0, 0.25 + r * 0.3, 0);
    ladderGroup.add(rung);
  }
  group.add(ladderGroup);

  // Room 5: Treasure Chest & Combat Target Dummy
  const chestBase = mk(new THREE.BoxGeometry(0.95, 0.48, 0.56), themeSpec.trimHex, { metalness: 0.3 });
  chestBase.position.set(2.5, 0.24, -12.6);
  const chestLid = new THREE.Group();
  chestLid.position.set(2.5, 0.48, -12.88);
  const lidMesh = mk(new THREE.BoxGeometry(0.96, 0.22, 0.58), themeSpec.accentHex, { metalness: 0.45 });
  lidMesh.position.set(0, 0.11, 0.28);
  chestLid.add(lidMesh);
  group.add(chestBase, chestLid);

  // Combat training target
  const targetPost = mk(new THREE.CylinderGeometry(0.06, 0.08, 1.4, 8), themeSpec.trimHex);
  targetPost.position.set(-1.8, 0.7, -12.5);
  const targetHead = mk(new THREE.SphereGeometry(0.22, 10, 10), themeSpec.accentHex);
  targetHead.position.set(-1.8, 1.5, -12.5);
  group.add(targetPost, targetHead);

  // Gore setting layer (only active in gory/hell themes when goreLevel !== 'off')
  if (effectiveGore !== 'off') {
    const count = effectiveGore === 'full' ? 8 : 3;
    for (let i = 0; i < count; i++) {
      const stain = mk(new THREE.CircleGeometry(0.45 + (i % 3) * 0.2, 10), '#7f1d1d', { roughness: 0.2 });
      stain.rotation.x = -Math.PI / 2;
      stain.position.set(((i * 2.3) % 7) - 3.5, 0.015, -1.5 - i * 1.4);
      group.add(stain);
    }
  }

  return {
    group,
    doorPivot,
    chestLid,
    leverHandle,
    spikesGroup,
    ladderBounds: new THREE.Box3(new THREE.Vector3(-3.8, 0, -8.5), new THREE.Vector3(-2.4, 2.0, -7.6)),
    ledgePos: new THREE.Vector3(-3.1, 1.75, -8.2),
    lowTunnelBounds: new THREE.Box3(new THREE.Vector3(-4.8, 0, -5.6), new THREE.Vector3(-2.0, 1.1, -3.2)),
    themeSpec,
    updateInteractives(time: number, doorOpen: boolean, chestOpen: boolean, leverPulled: boolean) {
      const targetDoor = doorOpen ? -Math.PI * 0.58 : 0;
      doorPivot.rotation.y += (targetDoor - doorPivot.rotation.y) * 0.14;
      const targetChest = chestOpen ? -Math.PI * 0.55 : 0;
      chestLid.rotation.x += (targetChest - chestLid.rotation.x) * 0.14;
      const targetLever = leverPulled ? 0.65 : -0.65;
      leverHandle.rotation.x += (targetLever - leverHandle.rotation.x) * 0.16;
      const spikeWave = Math.sin(time * 2.2) > 0.25 ? 0 : -0.5;
      spikesGroup.position.y += (spikeWave - spikesGroup.position.y) * 0.18;
    }
  };
}
