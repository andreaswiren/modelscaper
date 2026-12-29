import * as THREE from 'three';
import type { DungeonTheme, GoreLevel, StyleConfig } from '@modelscaper/schema';
import { attachOutlineIfNeeded, createStyledMaterial } from './styles';
import { createProceduralStyledMaterial, type ProceduralTextureKind } from './proceduralTextures';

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

/** Gently lifts dark theme tints so procedural mortar/stone grain remains crisp and readable. */
function liftHexForTexture(hex: string, liftAmount = 0.24): string {
  const c = new THREE.Color(hex);
  const lum = c.r * 0.299 + c.g * 0.587 + c.b * 0.114;
  if (lum < 0.35) {
    c.lerp(new THREE.Color('#e2e8f0'), liftAmount);
  }
  return `#${c.getHexString()}`;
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

  const isHell = themeSpec.id === 'hell';
  const isGory = themeSpec.id === 'gory';
  const isChildish = themeSpec.id === 'childish';
  const isSciFi = themeSpec.isSciFi;

  // Theme-tailored procedural PBR texture mapping
  const floorTex: ProceduralTextureKind = isSciFi
    ? 'scifiDeck'
    : isHell
      ? 'volcanicBasalt'
      : isChildish
        ? 'cobblestone'
        : 'dungeonFlagstone';

  const wallTex: ProceduralTextureKind = isSciFi
    ? 'scifiDeck'
    : isHell
      ? 'volcanicBasalt'
      : isChildish
        ? 'terracottaBrick'
        : 'stoneAshlar';

  const floorTint = isHell ? '#ffffff' : isChildish ? '#fde68a' : liftHexForTexture(themeSpec.floorHex, isSciFi ? 0.28 : 0.24);
  const wallTint = isHell ? '#e7d5cc' : isChildish ? '#93c5fd' : liftHexForTexture(themeSpec.wallHex, isSciFi ? 0.24 : 0.22);
  const trimTint = liftHexForTexture(themeSpec.trimHex, 0.14);
  const ironHex = isSciFi ? '#475569' : '#27272a';
  const brassHex = isSciFi ? themeSpec.accentHex : '#d97706';

  const mk = (
    geo: THREE.BufferGeometry,
    hex: string,
    opts: {
      metalness?: number;
      roughness?: number;
      emissive?: string;
      emissiveIntensity?: number;
      castShadow?: boolean;
      receiveShadow?: boolean;
      noOutline?: boolean;
      polygonOffset?: boolean;
    } = {}
  ) => {
    const mat = createStyledMaterial(hex, style, opts);
    if (opts.polygonOffset) {
      mat.polygonOffset = true;
      mat.polygonOffsetFactor = -2;
      mat.polygonOffsetUnits = -2;
    }
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = opts.castShadow ?? true;
    m.receiveShadow = opts.receiveShadow ?? true;
    if (!opts.noOutline) attachOutlineIfNeeded(m, style);
    return m;
  };

  const mkTex = (
    geo: THREE.BufferGeometry,
    kind: ProceduralTextureKind,
    hex: string,
    opts: {
      repeatX?: number;
      repeatY?: number;
      bumpScale?: number;
      metalness?: number;
      roughness?: number;
      emissive?: string;
      emissiveIntensity?: number;
      castShadow?: boolean;
      receiveShadow?: boolean;
      noOutline?: boolean;
    } = {}
  ) => {
    const mat = createProceduralStyledMaterial(kind, hex, style, {
      repeatX: opts.repeatX,
      repeatY: opts.repeatY,
      bumpScale: opts.bumpScale,
      metalness: opts.metalness,
      roughness: opts.roughness,
      emissive: opts.emissive,
      emissiveIntensity: opts.emissiveIntensity
    });
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = opts.castShadow ?? true;
    m.receiveShadow = opts.receiveShadow ?? true;
    if (!opts.noOutline) attachOutlineIfNeeded(m, style);
    return m;
  };

  // 1. Textured Floors, Perimeter Curbing & Deep Chasm Architecture (leaving 2.2m jump gap at z = -4.0..-6.2)
  const floor1 = mkTex(new THREE.BoxGeometry(10, 0.3, 8), floorTex, floorTint, {
    repeatX: 4.5,
    repeatY: 3.5,
    bumpScale: 0.055,
    roughness: isSciFi ? 0.34 : 0.84,
    metalness: isSciFi ? 0.45 : 0.06,
    emissive: isHell ? '#7c2d12' : undefined,
    emissiveIntensity: isHell ? 0.16 : 0
  });
  floor1.position.set(0, -0.15, 0);
  group.add(floor1);

  const floor2 = mkTex(new THREE.BoxGeometry(10, 0.3, 9), floorTex, floorTint, {
    repeatX: 4.5,
    repeatY: 4,
    bumpScale: 0.055,
    roughness: isSciFi ? 0.34 : 0.84,
    metalness: isSciFi ? 0.45 : 0.06,
    emissive: isHell ? '#7c2d12' : undefined,
    emissiveIntensity: isHell ? 0.16 : 0
  });
  floor2.position.set(0, -0.15, -10.7);
  group.add(floor2);

  // Bevelled perimeter stone/alloy curbing along chasm lips & entry edge (protrudes cleanly to y = +0.025 -> zero z-fighting)
  for (const cz of [3.92, -3.94, -6.26]) {
    const curb = mk(new THREE.BoxGeometry(9.64, 0.09, 0.18), trimTint, {
      roughness: isSciFi ? 0.3 : 0.72,
      metalness: isSciFi ? 0.55 : 0.12,
      emissive: isSciFi ? themeSpec.trimHex : undefined,
      emissiveIntensity: isSciFi ? 0.25 : 0,
      noOutline: true
    });
    curb.position.set(0, -0.02, cz);
    group.add(curb);
  }

  // Deep chasm retaining walls descending cleanly below y = -0.3 down to y = -2.5
  const chasmFront = mkTex(new THREE.BoxGeometry(9.76, 2.2, 0.26), wallTex, wallTint, {
    repeatX: 5,
    repeatY: 1.5,
    roughness: 0.88,
    castShadow: false,
    noOutline: true
  });
  chasmFront.position.set(0, -1.4, -3.88);
  const chasmRear = mkTex(new THREE.BoxGeometry(9.76, 2.2, 0.26), wallTex, wallTint, {
    repeatX: 5,
    repeatY: 1.5,
    roughness: 0.88,
    castShadow: false,
    noOutline: true
  });
  chasmRear.position.set(0, -1.4, -6.32);
  group.add(chasmFront, chasmRear);

  for (const sx of [-4.98, 4.98]) {
    const chasmSide = mkTex(new THREE.BoxGeometry(0.28, 2.2, 2.18), wallTex, wallTint, {
      repeatX: 1.5,
      repeatY: 1.5,
      roughness: 0.88,
      castShadow: false,
      noOutline: true
    });
    chasmSide.position.set(sx, -1.4, -5.1);
    group.add(chasmSide);
  }

  // Glowing Magma Pool for Hell, energy pit for Sci-Fi, or dark stone pit floor at bottom of chasm
  let magmaMesh: THREE.Mesh | null = null;
  if (isHell) {
    magmaMesh = mkTex(new THREE.PlaneGeometry(9.8, 2.45), 'volcanicBasalt', '#fb923c', {
      repeatX: 3.5,
      repeatY: 1,
      emissive: '#ff4500',
      emissiveIntensity: 1.35,
      roughness: 0.35,
      castShadow: false,
      noOutline: true
    });
    magmaMesh.rotation.x = -Math.PI / 2;
    magmaMesh.position.set(0, -2.2, -5.1);
    group.add(magmaMesh);
  } else {
    const pitFloor = mk(
      new THREE.PlaneGeometry(9.8, 2.45),
      isSciFi ? themeSpec.fogHex : '#09090b',
      {
        emissive: isSciFi ? themeSpec.accentHex : '#000000',
        emissiveIntensity: isSciFi ? 0.25 : 0,
        roughness: 0.9,
        castShadow: false,
        noOutline: true
      }
    );
    pitFloor.rotation.x = -Math.PI / 2;
    pitFloor.position.set(0, -2.35, -5.1);
    group.add(pitFloor);
  }

  // 2. Textured Side Walls, Back Wall, Recessed Baseboards, Crown Cornices & Structural Pilasters
  const torchFlames: { outer: THREE.Object3D; inner: THREE.Object3D; phase: number }[] = [];
  const dungeonLights: { light: THREE.PointLight; baseIntensity: number; phase: number }[] = [];

  for (const xSide of [-5.1, 5.1]) {
    const inward = xSide > 0 ? -1 : 1;
    const innerFaceX = xSide + inward * 0.2; // ±4.9

    const wall = mkTex(new THREE.BoxGeometry(0.4, 2.8, 19.5), wallTex, wallTint, {
      repeatX: 11,
      repeatY: 1.75,
      bumpScale: 0.055,
      roughness: isSciFi ? 0.28 : 0.84,
      metalness: isSciFi ? 0.45 : 0.05
    });
    wall.position.set(xSide, 1.4, -5.5);
    group.add(wall);

    // Baseboard protruding 0.08m cleanly inward from wall face (no z-fighting!)
    const baseboard = mk(new THREE.BoxGeometry(0.08, 0.22, 19.1), trimTint, {
      roughness: isSciFi ? 0.3 : 0.78,
      metalness: isSciFi ? 0.55 : 0.1,
      noOutline: true
    });
    baseboard.position.set(innerFaceX + inward * 0.04, 0.11, -5.5);
    group.add(baseboard);

    // Crown cornice protruding 0.12m cleanly inward along wall top
    const cornice = mk(new THREE.BoxGeometry(0.12, 0.18, 19.1), trimTint, {
      roughness: isSciFi ? 0.28 : 0.72,
      metalness: isSciFi ? 0.55 : 0.12,
      noOutline: true
    });
    cornice.position.set(innerFaceX + inward * 0.06, 2.71, -5.5);
    group.add(cornice);

    // Rhythmic Structural Pilasters / Buttresses every 3.5m (protruding 0.22m inward -> clears baseboard & cornice)
    const pilasterZs = [3.2, -0.3, -3.8, -7.3, -10.8, -14.3];
    pilasterZs.forEach((pz, pIdx) => {
      const plinth = mk(new THREE.BoxGeometry(0.26, 0.32, 0.52), trimTint, {
        roughness: isSciFi ? 0.32 : 0.78,
        metalness: isSciFi ? 0.5 : 0.1,
        noOutline: true
      });
      plinth.position.set(innerFaceX + inward * 0.13, 0.16, pz);

      const shaft = mkTex(new THREE.BoxGeometry(0.2, 2.22, 0.38), wallTex, trimTint, {
        repeatX: 0.5,
        repeatY: 1.5,
        roughness: isSciFi ? 0.32 : 0.8,
        metalness: isSciFi ? 0.45 : 0.08,
        noOutline: true
      });
      shaft.position.set(innerFaceX + inward * 0.1, 1.43, pz);

      const capital = mk(new THREE.BoxGeometry(0.28, 0.24, 0.52), trimTint, {
        roughness: isSciFi ? 0.3 : 0.74,
        metalness: isSciFi ? 0.52 : 0.12,
        noOutline: true
      });
      capital.position.set(innerFaceX + inward * 0.14, 2.66, pz);
      group.add(plinth, shaft, capital);

      // Hanging wall banners on select interior pilasters (cleanly offset proud of shaft face)
      if (!isSciFi && (pIdx === 1 || pIdx === 3 || pIdx === 4)) {
        const bannerX = innerFaceX + inward * 0.245;
        const rod = mk(new THREE.CylinderGeometry(0.022, 0.022, 0.54, 6), brassHex, {
          metalness: 0.75,
          castShadow: false,
          noOutline: true
        });
        rod.rotation.x = Math.PI / 2;
        rod.position.set(bannerX, 2.38, pz);
        const fabric = mk(new THREE.BoxGeometry(0.03, 1.05, 0.44), themeSpec.accentHex, {
          roughness: 0.78,
          castShadow: false,
          noOutline: true
        });
        fabric.position.set(bannerX, 1.84, pz);
        const trimBand = mk(new THREE.BoxGeometry(0.04, 0.1, 0.44), '#facc15', {
          metalness: 0.55,
          roughness: 0.35,
          castShadow: false,
          noOutline: true
        });
        trimBand.position.set(bannerX, 1.38, pz);
        group.add(rod, fabric, trimBand);
      }
    });

    // Atmospheric Wall Sconces / Sci-Fi Light Fixtures positioned cleanly between pilasters
    const sconceZs = [1.45, -2.05, -5.55, -9.05, -12.55];
    sconceZs.forEach((sz, sIdx) => {
      const sGroup = new THREE.Group();
      sGroup.position.set(innerFaceX + inward * 0.03, 1.98, sz);

      if (isSciFi) {
        const housing = mk(new THREE.BoxGeometry(0.14, 0.22, 1.45), '#334155', {
          metalness: 0.72,
          roughness: 0.3,
          noOutline: true
        });
        housing.position.set(inward * 0.07, 0, 0);
        const lightTube = mk(new THREE.BoxGeometry(0.08, 0.11, 1.24), themeSpec.accentHex, {
          emissive: themeSpec.accentHex,
          emissiveIntensity: 1.35,
          roughness: 0.15,
          castShadow: false,
          noOutline: true
        });
        lightTube.position.set(inward * 0.13, 0, 0);
        sGroup.add(housing, lightTube);
      } else {
        // Wrought-iron wall sconce bracket + glowing layered torch flame cones
        const plate = mk(new THREE.BoxGeometry(0.05, 0.36, 0.18), ironHex, {
          metalness: 0.75,
          roughness: 0.4,
          noOutline: true
        });
        plate.position.set(inward * 0.025, 0, 0);

        const arm = mk(new THREE.BoxGeometry(0.24, 0.045, 0.045), ironHex, {
          metalness: 0.75,
          roughness: 0.4,
          noOutline: true
        });
        arm.position.set(inward * 0.14, -0.06, 0);

        const torchStick = mk(new THREE.CylinderGeometry(0.04, 0.028, 0.38, 8), '#5c3a21', {
          roughness: 0.85,
          noOutline: true
        });
        torchStick.rotation.z = -inward * 0.22;
        torchStick.position.set(inward * 0.24, 0.04, 0);

        const cup = mk(new THREE.CylinderGeometry(0.095, 0.05, 0.1, 8), ironHex, {
          metalness: 0.72,
          roughness: 0.4,
          noOutline: true
        });
        cup.position.set(inward * 0.27, 0.22, 0);

        const outerFlameHex = isHell || isGory ? '#f97316' : themeSpec.id === 'dark' ? '#818cf8' : '#f59e0b';
        const innerFlameHex = themeSpec.id === 'dark' ? '#e0e7ff' : '#fef08a';
        const outerFlame = mk(new THREE.ConeGeometry(0.088, 0.32, 7), outerFlameHex, {
          emissive: outerFlameHex,
          emissiveIntensity: 1.35,
          castShadow: false,
          noOutline: true
        });
        outerFlame.position.set(inward * 0.27, 0.4, 0);

        const innerFlame = mk(new THREE.ConeGeometry(0.048, 0.19, 6), innerFlameHex, {
          emissive: innerFlameHex,
          emissiveIntensity: 1.6,
          castShadow: false,
          noOutline: true
        });
        innerFlame.position.set(inward * 0.27, 0.35, 0);

        sGroup.add(plate, arm, torchStick, cup, outerFlame, innerFlame);
        torchFlames.push({ outer: outerFlame, inner: innerFlame, phase: sIdx * 1.7 + (xSide > 0 ? 0.8 : 0) });
      }
      group.add(sGroup);
    });
  }

  // Enclosing Back Wall behind Room 5 Treasure Chamber (strictly between X = -4.9..+4.9 -> zero overlap!)
  const backWall = mkTex(new THREE.BoxGeometry(9.8, 2.8, 0.4), wallTex, wallTint, {
    repeatX: 6,
    repeatY: 1.75,
    bumpScale: 0.055,
    roughness: isSciFi ? 0.28 : 0.84,
    metalness: isSciFi ? 0.45 : 0.05
  });
  backWall.position.set(0, 1.4, -15.3);
  const backCornice = mk(new THREE.BoxGeometry(9.6, 0.18, 0.12), trimTint, {
    roughness: isSciFi ? 0.3 : 0.74,
    noOutline: true
  });
  backCornice.position.set(0, 2.71, -15.04);
  group.add(backWall, backCornice);

  // Dramatic Moody Atmospheric PointLights (3 balanced corridor lights + magma underglow in Hell)
  const lightSpecs: [number, number, number, string, number, number][] = [
    [0, 2.45, 0.6, themeSpec.lightHex, isChildish ? 3.2 : 4.6, 12],
    [0, 2.35, -5.6, isHell ? '#fb923c' : themeSpec.lightHex, isChildish ? 3.0 : 4.4, 12],
    [0.5, 2.45, -12.3, themeSpec.lightHex, isChildish ? 3.4 : 5.2, 13]
  ];
  if (isHell) {
    lightSpecs.push([0, -1.0, -5.1, '#ff4500', 5.5, 9]);
  }
  lightSpecs.forEach(([lx, ly, lz, lHex, intensity, dist], idx) => {
    const pt = new THREE.PointLight(new THREE.Color(lHex), intensity, dist, 1.5);
    pt.position.set(lx, ly, lz);
    const shouldCast = idx < 3;
    pt.castShadow = shouldCast;
    if (shouldCast) {
      pt.shadow.mapSize.set(1024, 1024);
      pt.shadow.bias = -0.0012;
      pt.shadow.normalBias = 0.018;
      pt.shadow.camera.near = 0.22;
      pt.shadow.camera.far = dist;
      pt.userData.dungeonShadowLight = true;
    }
    group.add(pt);
    dungeonLights.push({ light: pt, baseIntensity: intensity, phase: idx * 2.1 });
  });

  // 3. Room 1 Divider Wall with Arched Doorway Molding + Detailed Hinged Door + Interactive Lever
  const wallLeft = mkTex(new THREE.BoxGeometry(3.68, 2.8, 0.35), wallTex, wallTint, {
    repeatX: 2.5,
    repeatY: 1.75,
    bumpScale: 0.05,
    roughness: isSciFi ? 0.3 : 0.84
  });
  wallLeft.position.set(-3.04, 1.4, -2.5);
  const wallRight = mkTex(new THREE.BoxGeometry(3.68, 2.8, 0.35), wallTex, wallTint, {
    repeatX: 2.5,
    repeatY: 1.75,
    bumpScale: 0.05,
    roughness: isSciFi ? 0.3 : 0.84
  });
  wallRight.position.set(3.04, 1.4, -2.5);

  // Carved doorway jamb pillars & stepped arched lintel with keystone (protruding cleanly past 0.35 wall thickness!)
  for (const jx of [-1.18, 1.18]) {
    const jamb = mk(new THREE.BoxGeometry(0.24, 2.36, 0.48), trimTint, {
      roughness: isSciFi ? 0.3 : 0.72,
      metalness: isSciFi ? 0.55 : 0.12
    });
    jamb.position.set(jx, 1.18, -2.5);
    group.add(jamb);
  }
  const lintel = mk(new THREE.BoxGeometry(2.68, 0.46, 0.46), trimTint, {
    roughness: isSciFi ? 0.28 : 0.72,
    metalness: isSciFi ? 0.55 : 0.12
  });
  lintel.position.set(0, 2.57, -2.5);
  const archHood = mk(new THREE.BoxGeometry(2.78, 0.14, 0.54), isSciFi ? themeSpec.accentHex : trimTint, {
    roughness: isSciFi ? 0.25 : 0.68,
    metalness: isSciFi ? 0.65 : 0.18,
    emissive: isSciFi ? themeSpec.accentHex : undefined,
    emissiveIntensity: isSciFi ? 0.35 : 0,
    noOutline: true
  });
  archHood.position.set(0, 2.32, -2.5);
  const keystone = mk(new THREE.BoxGeometry(0.36, 0.42, 0.58), brassHex, {
    metalness: isSciFi ? 0.7 : 0.45,
    roughness: 0.35,
    noOutline: true
  });
  keystone.position.set(0, 2.54, -2.5);
  group.add(wallLeft, wallRight, lintel, archHood, keystone);

  // Detailed Hinged Door (exact doorPivot position & swing preserved)
  const doorPivot = new THREE.Group();
  doorPivot.position.set(-1.1, 0, -2.5);
  if (isSciFi) {
    const doorSlab = mkTex(new THREE.BoxGeometry(2.14, 2.22, 0.16), 'scifiDeck', trimTint, {
      repeatX: 1,
      repeatY: 1.5,
      metalness: 0.72,
      roughness: 0.28
    });
    doorSlab.position.set(1.08, 1.11, 0);
    const doorBorder = mk(new THREE.BoxGeometry(2.18, 0.12, 0.21), '#334155', {
      metalness: 0.78,
      roughness: 0.26,
      noOutline: true
    });
    doorBorder.position.set(1.08, 1.11, 0);
    const lockStrip = mk(new THREE.BoxGeometry(0.14, 0.65, 0.21), themeSpec.accentHex, {
      emissive: themeSpec.accentHex,
      emissiveIntensity: 1.0,
      noOutline: true
    });
    lockStrip.position.set(1.9, 1.12, 0);
    doorPivot.add(doorSlab, doorBorder, lockStrip);
  } else {
    const doorPlanks = mkTex(new THREE.BoxGeometry(2.14, 2.22, 0.16), 'timberPlanks', isChildish ? '#fcd34d' : '#c99b6b', {
      repeatX: 1,
      repeatY: 1.5,
      bumpScale: 0.05,
      roughness: 0.78
    });
    doorPlanks.position.set(1.08, 1.11, 0);
    doorPivot.add(doorPlanks);

    // 3 Forged iron strap hinges cleanly offset proud of both door faces (depth 0.20 > 0.16)
    for (const hy of [0.35, 1.12, 1.88]) {
      const strap = mk(new THREE.BoxGeometry(2.1, 0.12, 0.2), ironHex, {
        metalness: 0.78,
        roughness: 0.36,
        noOutline: true
      });
      strap.position.set(1.08, hy, 0);
      doorPivot.add(strap);
    }

    // Brass ring pull handle + iron escutcheon plate on front (+Z) & back (-Z)
    for (const side of [-1, 1]) {
      const escutcheon = mk(new THREE.CylinderGeometry(0.09, 0.09, 0.03, 10), ironHex, {
        metalness: 0.75,
        roughness: 0.35,
        noOutline: true
      });
      escutcheon.rotation.x = Math.PI / 2;
      escutcheon.position.set(1.88, 1.05, side * 0.098);
      const ringHandle = mk(new THREE.TorusGeometry(0.085, 0.022, 6, 14), brassHex, {
        metalness: 0.82,
        roughness: 0.24,
        noOutline: true
      });
      ringHandle.position.set(1.88, 0.96, side * 0.13);
      doorPivot.add(escutcheon, ringHandle);
    }
  }
  group.add(doorPivot);

  // Interactive Lever next to door (exact leverHandle pivot preserved)
  const leverPedestal = mk(new THREE.BoxGeometry(0.46, 0.62, 0.12), trimTint, {
    roughness: isSciFi ? 0.3 : 0.75,
    metalness: isSciFi ? 0.55 : 0.15
  });
  leverPedestal.position.set(1.65, 1.02, -2.26);
  const leverHousing = mk(new THREE.BoxGeometry(0.28, 0.42, 0.18), ironHex, {
    metalness: 0.72,
    roughness: 0.35,
    noOutline: true
  });
  leverHousing.position.set(1.65, 1.02, -2.17);
  const leverAxle = mk(new THREE.CylinderGeometry(0.06, 0.06, 0.32, 10), brassHex, {
    metalness: 0.8,
    roughness: 0.25,
    noOutline: true
  });
  leverAxle.rotation.z = Math.PI / 2;
  leverAxle.position.set(1.65, 1.05, -2.1);

  const leverHandle = new THREE.Group();
  leverHandle.position.set(1.65, 1.05, -2.1);
  const leverStick = mk(new THREE.CylinderGeometry(0.032, 0.038, 0.52, 8), ironHex, {
    metalness: 0.78,
    roughness: 0.32
  });
  leverStick.position.y = 0.24;
  const leverOrb = mk(new THREE.SphereGeometry(0.085, 10, 8), themeSpec.accentHex, {
    emissive: themeSpec.accentHex,
    emissiveIntensity: 0.95,
    metalness: 0.35,
    roughness: 0.2
  });
  leverOrb.position.y = 0.52;
  leverHandle.add(leverStick, leverOrb);
  group.add(leverPedestal, leverHousing, leverAxle, leverHandle);

  // 4. Room 2: Textured Low Tunnel (crawl test) & Recessed Spike Trap Grate
  const tunnelTop = mkTex(new THREE.BoxGeometry(2.8, 0.35, 2.2), wallTex, trimTint, {
    repeatX: 2,
    repeatY: 1.5,
    bumpScale: 0.045,
    roughness: isSciFi ? 0.3 : 0.78
  });
  tunnelTop.position.set(-3.4, 1.05, -4.4);
  const tunnelBrow = mk(new THREE.BoxGeometry(2.88, 0.1, 0.12), brassHex, {
    metalness: 0.65,
    roughness: 0.32,
    noOutline: true
  });
  tunnelBrow.position.set(-3.4, 0.92, -3.26);
  group.add(tunnelTop, tunnelBrow);

  // Side support piers for tunnel resting cleanly on floor1 edge (keeps crawl interior [-4.6..-2.2] clear)
  for (const tx of [-4.72, -2.08]) {
    const pier = mk(new THREE.BoxGeometry(0.22, 0.9, 0.52), trimTint, {
      roughness: isSciFi ? 0.3 : 0.8,
      noOutline: true
    });
    pier.position.set(tx, 0.45, -3.56);
    group.add(pier);
  }

  // Spike Trap Iron Grate Housing + Metallic/Laser Tapered Spikes
  const trapFrame = mk(new THREE.BoxGeometry(1.36, 0.14, 1.36), ironHex, {
    metalness: 0.75,
    roughness: 0.38,
    noOutline: true
  });
  trapFrame.position.set(2.4, -0.04, -4.4);
  group.add(trapFrame);

  const spikesGroup = new THREE.Group();
  spikesGroup.position.set(2.4, 0, -4.4);
  for (let ix = -1; ix <= 1; ix++) {
    for (let iz = -1; iz <= 1; iz++) {
      const collar = mk(new THREE.CylinderGeometry(0.11, 0.12, 0.06, 8), ironHex, {
        metalness: 0.75,
        roughness: 0.35,
        noOutline: true
      });
      collar.position.set(ix * 0.42, 0.04, iz * 0.42);
      const spike = mk(new THREE.ConeGeometry(0.088, 0.55, 7), isSciFi ? '#ef4444' : '#cbd5e1', {
        metalness: 0.85,
        roughness: 0.22,
        emissive: isSciFi ? '#dc2626' : '#000000',
        emissiveIntensity: isSciFi ? 0.95 : 0
      });
      spike.position.set(ix * 0.42, 0.28, iz * 0.42);
      spikesGroup.add(collar, spike);
    }
  }
  group.add(spikesGroup);

  // 5. Room 3 & 4: Textured Ledge Platform, Bevelled Stone Steps with Cheek-Walls & Bolted Ladder
  const ledgeBody = mkTex(new THREE.BoxGeometry(3.4, 1.62, 3.2), wallTex, wallTint, {
    repeatX: 2.5,
    repeatY: 1.25,
    bumpScale: 0.05,
    roughness: isSciFi ? 0.3 : 0.84
  });
  ledgeBody.position.set(-3.1, 0.81, -9.8);
  const ledgeCap = mkTex(new THREE.BoxGeometry(3.52, 0.13, 3.32), floorTex, trimTint, {
    repeatX: 2.5,
    repeatY: 2.5,
    roughness: isSciFi ? 0.28 : 0.72
  });
  ledgeCap.position.set(-3.1, 1.685, -9.8); // exact top surface Y = 1.75!
  group.add(ledgeBody, ledgeCap);

  // Bevelled Stone Steps (5 steps) + Stepped Side Cheek-Walls
  for (let s = 0; s < 5; s++) {
    const stepY = s * 0.32;
    const stepZ = -7.4 - s * 0.42;
    const riser = mkTex(new THREE.BoxGeometry(1.78, 0.24, 0.4), wallTex, wallTint, {
      repeatX: 1.5,
      repeatY: 0.5,
      roughness: 0.82
    });
    riser.position.set(-0.4, stepY + 0.12, stepZ);
    const tread = mkTex(new THREE.BoxGeometry(1.86, 0.08, 0.46), floorTex, trimTint, {
      repeatX: 1.5,
      repeatY: 0.5,
      roughness: isSciFi ? 0.3 : 0.7
    });
    tread.position.set(-0.4, stepY + 0.28, stepZ + 0.02);
    group.add(riser, tread);

    // Stepped cheek-walls flanking staircase
    const cheekH = 0.46 + s * 0.32;
    for (const cx of [-1.37, 0.57]) {
      const cheek = mk(new THREE.BoxGeometry(0.16, cheekH, 0.44), trimTint, {
        roughness: isSciFi ? 0.3 : 0.78,
        noOutline: true
      });
      cheek.position.set(cx, cheekH * 0.5, stepZ);
      group.add(cheek);
    }
  }

  // Iron-bolted Ladder on front face of ledge (exact position preserved)
  const ladderGroup = new THREE.Group();
  ladderGroup.position.set(-3.1, 0, -8.12);
  for (const rx of [-0.28, 0.28]) {
    const rail = mk(new THREE.CylinderGeometry(0.036, 0.036, 1.92, 8), isSciFi ? themeSpec.accentHex : '#5c3a21', {
      metalness: isSciFi ? 0.65 : 0.15,
      roughness: isSciFi ? 0.3 : 0.78
    });
    rail.position.set(rx, 0.96, 0);
    ladderGroup.add(rail);

    for (const by of [0.35, 1.45]) {
      const bracket = mk(new THREE.BoxGeometry(0.06, 0.06, 0.14), ironHex, {
        metalness: 0.75,
        noOutline: true
      });
      bracket.position.set(rx, by, -0.07);
      ladderGroup.add(bracket);
    }
  }
  for (let r = 0; r < 6; r++) {
    const rung = mk(new THREE.CylinderGeometry(0.025, 0.025, 0.58, 8), brassHex, {
      metalness: 0.65,
      roughness: 0.32
    });
    rung.rotation.z = Math.PI / 2;
    rung.position.set(0, 0.25 + r * 0.3, 0);
    ladderGroup.add(rung);
  }
  group.add(ladderGroup);

  // 6. Room 5: Detailed Barrel-Lid Treasure Chest with Glowing Gold Coin Pile + Iron-Banded Training Dummy + Props
  const chestWoodHex = isSciFi ? trimTint : '#b8834a';
  const chestTex: ProceduralTextureKind = isSciFi ? 'rivetedConduit' : 'timberPlanks';

  // Chest lower body (centered at (2.5, 0.24, -12.6))
  const chestGroup = new THREE.Group();
  chestGroup.position.set(2.5, 0, -12.6);
  const chestBase = mkTex(new THREE.BoxGeometry(0.95, 0.48, 0.56), chestTex, chestWoodHex, {
    repeatX: 1,
    repeatY: 1,
    metalness: isSciFi ? 0.6 : 0.15,
    roughness: isSciFi ? 0.32 : 0.74
  });
  chestBase.position.set(0, 0.24, 0);
  chestGroup.add(chestBase);

  // Forged iron/brass vertical straps & corner brackets (offset cleanly by >= 0.02m)
  for (const sx of [-0.32, 0.32]) {
    const strap = mk(new THREE.BoxGeometry(0.08, 0.49, 0.6), ironHex, {
      metalness: 0.78,
      roughness: 0.32,
      noOutline: true
    });
    strap.position.set(sx, 0.245, 0);
    chestGroup.add(strap);
  }
  for (const cx of [-0.46, 0.46]) {
    for (const cz of [-0.27, 0.27]) {
      const corner = mk(new THREE.BoxGeometry(0.09, 0.12, 0.09), brassHex, {
        metalness: 0.82,
        roughness: 0.24,
        noOutline: true
      });
      corner.position.set(cx, 0.07, cz);
      chestGroup.add(corner);
    }
  }
  // Front brass lockplate & keyhole clasp
  const lockPlate = mk(new THREE.BoxGeometry(0.18, 0.18, 0.045), brassHex, {
    metalness: 0.82,
    roughness: 0.22,
    noOutline: true
  });
  lockPlate.position.set(0, 0.38, 0.295);
  const keyhole = mk(new THREE.BoxGeometry(0.04, 0.08, 0.02), '#09090b', { castShadow: false, noOutline: true });
  keyhole.position.set(0, 0.38, 0.32);
  chestGroup.add(lockPlate, keyhole);

  // Glowing gold coin pile & gems visible inside when lid swings open!
  const goldMound = mk(new THREE.SphereGeometry(0.36, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.5), '#facc15', {
    emissive: '#f59e0b',
    emissiveIntensity: 0.65,
    metalness: 0.82,
    roughness: 0.2,
    castShadow: false,
    noOutline: true
  });
  goldMound.scale.set(1.15, 0.42, 0.62);
  goldMound.position.set(0, 0.43, 0);
  chestGroup.add(goldMound);

  const gemPositions: [number, number, number, string][] = [
    [-0.18, 0.54, 0.06, '#38bdf8'],
    [0.14, 0.55, -0.05, '#f43f5e'],
    [0.02, 0.57, 0.08, '#fde047']
  ];
  for (const [gx, gy, gz, gHex] of gemPositions) {
    const gem = mk(new THREE.OctahedronGeometry(0.06, 0), gHex, {
      emissive: gHex,
      emissiveIntensity: 0.9,
      metalness: 0.4,
      roughness: 0.15,
      castShadow: false,
      noOutline: true
    });
    gem.position.set(gx, gy, gz);
    chestGroup.add(gem);
  }
  group.add(chestGroup);

  // Curved Barrel Lid inside chestLid (exact pivot at (2.5, 0.48, -12.88))
  const chestLid = new THREE.Group();
  chestLid.position.set(2.5, 0.48, -12.88);
  const barrelVault = mkTex(
    new THREE.CylinderGeometry(0.28, 0.28, 0.96, 12, 1, false, 0, Math.PI),
    chestTex,
    chestWoodHex,
    {
      repeatX: 1,
      repeatY: 1,
      metalness: isSciFi ? 0.6 : 0.18,
      roughness: isSciFi ? 0.3 : 0.72
    }
  );
  barrelVault.rotation.z = Math.PI / 2;
  barrelVault.position.set(0, 0.0, 0.28);
  chestLid.add(barrelVault);

  // Curved iron/brass lid bands cleanly raised above barrelVault (radius 0.298 > 0.28)
  for (const bx of [-0.32, 0.32]) {
    const lidBand = mk(
      new THREE.CylinderGeometry(0.298, 0.298, 0.085, 12, 1, false, 0, Math.PI),
      brassHex,
      {
        metalness: 0.8,
        roughness: 0.24,
        noOutline: true
      }
    );
    lidBand.rotation.z = Math.PI / 2;
    lidBand.position.set(bx, 0.0, 0.28);
    chestLid.add(lidBand);
  }
  const lidClasp = mk(new THREE.BoxGeometry(0.12, 0.11, 0.05), brassHex, {
    metalness: 0.85,
    roughness: 0.2,
    noOutline: true
  });
  lidClasp.position.set(0, 0.03, 0.575);
  chestLid.add(lidClasp);
  group.add(chestLid);

  // Iron-Banded Combat Training Dummy at (-1.8, 0, -12.5)
  const dummyGroup = new THREE.Group();
  dummyGroup.position.set(-1.8, 0, -12.5);
  for (const rotY of [0, Math.PI / 2]) {
    const footBar = mkTex(new THREE.BoxGeometry(0.76, 0.09, 0.14), 'timberPlanks', '#9a6b3d', {
      repeatX: 1,
      repeatY: 0.5,
      roughness: 0.82,
      noOutline: true
    });
    footBar.rotation.y = rotY;
    footBar.position.y = 0.045;
    dummyGroup.add(footBar);
  }
  const dummyPost = mk(new THREE.CylinderGeometry(0.058, 0.072, 1.48, 8), '#78502c', { roughness: 0.82 });
  dummyPost.position.y = 0.74;
  const crossArm = mk(new THREE.CylinderGeometry(0.04, 0.04, 0.96, 8), '#78502c', { roughness: 0.82 });
  crossArm.rotation.z = Math.PI / 2;
  crossArm.position.y = 1.16;
  const dummyTorso = mk(new THREE.CylinderGeometry(0.24, 0.21, 0.66, 12), isSciFi ? '#334155' : '#d6b98c', {
    roughness: isSciFi ? 0.35 : 0.86,
    metalness: isSciFi ? 0.65 : 0.05
  });
  dummyTorso.position.y = 1.02;
  for (const by of [0.8, 1.24]) {
    const band = mk(new THREE.TorusGeometry(0.235, 0.026, 6, 14), ironHex, {
      metalness: 0.78,
      roughness: 0.34,
      noOutline: true
    });
    band.rotation.x = Math.PI / 2;
    band.position.y = by;
    dummyGroup.add(band);
  }
  const targetOuter = mk(new THREE.CylinderGeometry(0.14, 0.14, 0.03, 12), '#ef4444', {
    emissive: '#b91c1c',
    emissiveIntensity: 0.2,
    noOutline: true
  });
  targetOuter.rotation.x = Math.PI / 2;
  targetOuter.position.set(0, 1.02, 0.235);
  const targetBull = mk(new THREE.CylinderGeometry(0.06, 0.06, 0.035, 10), '#fef08a', {
    emissive: '#facc15',
    emissiveIntensity: 0.45,
    noOutline: true
  });
  targetBull.rotation.x = Math.PI / 2;
  targetBull.position.set(0, 1.02, 0.25);
  const dummyHead = mk(new THREE.SphereGeometry(0.19, 10, 10), isSciFi ? themeSpec.accentHex : '#e2c9a0', {
    roughness: isSciFi ? 0.3 : 0.82
  });
  dummyHead.position.y = 1.54;
  dummyGroup.add(dummyPost, crossArm, dummyTorso, targetOuter, targetBull, dummyHead);
  group.add(dummyGroup);

  // Decorative Dungeon Props: Stacked Wooden Barrels & Crates (tucked neatly in corners out of play paths)
  const addBarrel = (x: number, y: number, z: number) => {
    const bGroup = new THREE.Group();
    bGroup.position.set(x, y, z);
    const body = mkTex(new THREE.CylinderGeometry(0.28, 0.26, 0.72, 12), chestTex, isSciFi ? trimTint : '#b8834a', {
      repeatX: 1.5,
      repeatY: 1,
      roughness: isSciFi ? 0.32 : 0.8,
      metalness: isSciFi ? 0.6 : 0.08
    });
    body.position.y = 0.36;
    bGroup.add(body);
    for (const hy of [0.15, 0.57]) {
      const hoop = mk(new THREE.TorusGeometry(0.278, 0.022, 6, 14), ironHex, {
        metalness: 0.78,
        roughness: 0.35,
        noOutline: true
      });
      hoop.rotation.x = Math.PI / 2;
      hoop.position.y = hy;
      bGroup.add(hoop);
    }
    group.add(bGroup);
  };

  const addCrate = (x: number, y: number, z: number, size: number) => {
    const crate = mkTex(new THREE.BoxGeometry(size, size, size), chestTex, isSciFi ? floorTint : '#c4935a', {
      repeatX: 1,
      repeatY: 1,
      roughness: isSciFi ? 0.34 : 0.78,
      metalness: isSciFi ? 0.55 : 0.1
    });
    crate.position.set(x, y + size * 0.5, z);
    group.add(crate);
  };

  // Room 1 corner cluster & Room 5 corner cluster
  addBarrel(3.95, 0, 2.75);
  addBarrel(3.38, 0, 2.95);
  addCrate(3.95, 0, 1.92, 0.62);
  addCrate(3.95, 0.62, 1.92, 0.46);

  addCrate(4.02, 0, -14.05, 0.68);
  addBarrel(3.25, 0, -14.15);

  // 7. Gore setting layer (only active in gory/hell themes; placed strictly on solid floors with polygonOffset!)
  if (effectiveGore !== 'off') {
    const goreSpots: [number, number, number][] = [
      [-1.8, -0.9, 0.52],
      [1.4, -1.6, 0.64],
      [-0.6, -3.1, 0.48],
      [2.1, -7.6, 0.58],
      [-1.5, -11.4, 0.68],
      [0.9, -9.8, 0.5],
      [2.4, -11.1, 0.54],
      [-0.4, -13.6, 0.62]
    ];
    const count = effectiveGore === 'full' ? goreSpots.length : 3;
    for (let i = 0; i < count; i++) {
      const [gx, gz, gr] = goreSpots[i];
      const stain = mk(new THREE.CircleGeometry(gr, 12), '#7f1d1d', {
        roughness: 0.18,
        metalness: 0.08,
        castShadow: false,
        noOutline: true,
        polygonOffset: true
      });
      stain.rotation.x = -Math.PI / 2;
      stain.position.set(gx, 0.022, gz);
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

      // Subtle atmospheric torch flame flicker & moody light pulse
      for (const f of torchFlames) {
        const flick = 1 + Math.sin(time * 11.5 + f.phase) * 0.12 + Math.cos(time * 17.3 + f.phase * 1.7) * 0.08;
        f.outer.scale.set(0.95 + flick * 0.08, flick, 0.95 + flick * 0.08);
        f.inner.scale.set(0.92 + flick * 0.1, 0.9 + flick * 0.14, 0.92 + flick * 0.1);
      }
      if (!isSciFi) {
        for (const dl of dungeonLights) {
          dl.light.intensity = dl.baseIntensity * (0.94 + Math.sin(time * 8.4 + dl.phase) * 0.06);
        }
      }
      if (magmaMesh && magmaMesh.material instanceof THREE.MeshStandardMaterial) {
        magmaMesh.material.emissiveIntensity = 1.2 + Math.sin(time * 2.8) * 0.25;
      }
    }
  };
}
