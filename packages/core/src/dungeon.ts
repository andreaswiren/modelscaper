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

export interface DungeonCollisionSample {
  x: number;
  y: number;
  z: number;
  vy: number;
  groundY: number;
  grounded: boolean;
  onStairs: boolean;
  onLadder: boolean;
  onBalcony: boolean;
  underTunnel: boolean;
  pushedDoor: boolean;
  fellInChasm: boolean;
  zoneLabel: string;
}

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
  sampleGroundAndObstacles: (
    x: number,
    z: number,
    y: number,
    vy: number,
    crouching: boolean,
    doorOpen: boolean,
    prevX?: number,
    prevZ?: number
  ) => DungeonCollisionSample;
  updateInteractives: (time: number, doorOpen: boolean, chestOpen: boolean, leverPulled: boolean) => void;
}

/** Shared architectural metrics so 3D stone stairs, balcony, causeway, doorway, and collision match to the millimetre. */
export const DUNGEON_METRICS = {
  minX: -4.48,
  maxX: 4.48,
  minZ: -14.62,
  maxZ: 3.62,
  dividerZ: -2.5,
  doorHalfWidth: 1.04,
  chasmZNorth: -6.18,
  chasmZSouth: -4.02,
  causewayXMin: 1.42,
  causewayXMax: 3.08,
  stairXMin: -1.32,
  stairXMax: 0.54,
  stairZStart: -6.86,
  stairZEnd: -9.38,
  stairSteps: 6,
  balconyHeight: 1.75,
  balconyWestXMin: -4.86,
  balconyWestXMax: -1.32,
  balconyWestZSouth: -8.14,
  balconyZNorth: -11.46,
  landingXMin: -1.36,
  landingXMax: 0.56,
  landingZSouth: -9.36,
  ladderX: -3.1,
  ladderZ: -8.06
} as const;

let cachedContactAoTex: THREE.DataTexture | null = null;
function getDungeonContactAoTexture(): THREE.DataTexture {
  if (cachedContactAoTex) return cachedContactAoTex;
  const w = 32;
  const h = 32;
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const v = y / (h - 1); // 0 = deep corner crease, 1 = outer feather
    const falloff = Math.pow(1 - v, 2.25);
    for (let x = 0; x < w; x++) {
      const u = (x + 0.5) / w * 2 - 1;
      const edgeFade = 1 - Math.pow(Math.abs(u), 6);
      const alpha = Math.round( THREE.MathUtils.clamp(falloff * edgeFade * 0.68, 0, 1) * 255 );
      const o = (y * w + x) * 4;
      data[o] = 5;
      data[o + 1] = 6;
      data[o + 2] = 10;
      data[o + 3] = alpha;
    }
  }
  const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  cachedContactAoTex = tex;
  return tex;
}

/**
 * Deterministic 3D Dungeon floor, 6-step stone staircase, 1.75m upper balcony, ladder,
 * chasm + stone causeway, crawl tunnel, divider doorway, and prop collision solver.
 */
export function sampleDungeonGroundAndObstacles(
  x: number,
  z: number,
  y: number,
  vy: number,
  crouching: boolean,
  doorOpen: boolean,
  prevX = x,
  prevZ = z
): DungeonCollisionSample {
  const M = DUNGEON_METRICS;
  const r = 0.24;
  let nextX = THREE.MathUtils.clamp(x, M.minX, M.maxX);
  let nextZ = THREE.MathUtils.clamp(z, M.minZ, M.maxZ);
  let nextY = y;
  let nextVy = vy;
  let pushedDoor = false;
  let underTunnel = false;
  let onStairs = false;
  let onLadder = false;
  let onBalcony = false;
  let fellInChasm = false;

  // 1. Room 1 Divider Wall at z = -2.5 (solid stone wings |x| > doorHalfWidth; hinged door leaf in center)
  const wallHalfThick = 0.2 + r;
  if (Math.abs(nextZ - M.dividerZ) < wallHalfThick) {
    if (Math.abs(nextX) > M.doorHalfWidth - 0.14) {
      nextZ = prevZ >= M.dividerZ ? Math.max(prevZ, M.dividerZ + wallHalfThick) : Math.min(prevZ, M.dividerZ - wallHalfThick);
    } else if (!doorOpen) {
      // Pushing directly into the unlatched Room 1 door swings it open smoothly!
      pushedDoor = true;
    }
  }
  // Keep player from clipping side-first into doorway jamb edges while passing through archway
  if (Math.abs(nextZ - M.dividerZ) < wallHalfThick - 0.04 && Math.abs(nextX) > M.doorHalfWidth - 0.16) {
    nextX = THREE.MathUtils.clamp(nextX, -(M.doorHalfWidth - 0.16), M.doorHalfWidth - 0.16);
  }

  // 2. Room 2 Low Crawl Tunnel (x = -4.75..-2.05, z = -3.26..-5.52, clearance = 1.04m)
  if (nextX >= -4.75 && nextX <= -2.05 && nextZ <= -3.26 + r * 0.6 && nextZ >= -5.52 - r * 0.6) {
    if (crouching || nextY < -0.15) {
      underTunnel = true;
    } else if (nextY < 1.35) {
      // Block upright runner from walking head-first through the low stone lintel
      nextZ = prevZ >= -3.26 ? Math.max(prevZ, -3.26 + r * 0.65) : Math.min(prevZ, -5.52 - r * 0.65);
    }
  }

  // 3. Room 4 Staircase, Right Cheek Wall, Upper Balcony & Front Ladder
  // Right staircase cheek wall (x = +0.62, z = -6.86..-11.46, height up to 2.15m)
  if (nextZ <= M.stairZStart + 0.05 && nextZ >= M.balconyZNorth - 0.05) {
    if (nextX > M.stairXMax - 0.06 && nextX < 0.72 + r && nextY < M.balconyHeight + 0.42) {
      if (prevX <= M.stairXMax) {
        nextX = M.stairXMax - 0.06;
      } else {
        nextX = 0.72 + r;
      }
    }
  }

  // Compute support height at (nextX, nextZ)
  let supportY = 0;

  // 3a. Chasm gap (z = -4.02..-6.18): solid over Stone Causeway (x = 1.42..3.08) & Crawl Ledge (x = -4.85..-2.05), deep pit elsewhere!
  const overChasmZ = nextZ < M.chasmZSouth && nextZ > M.chasmZNorth;
  const onCauseway = nextX >= M.causewayXMin - 0.12 && nextX <= M.causewayXMax + 0.12;
  const onCrawlBridge = nextX <= -2.05;
  if (overChasmZ && !onCauseway && !onCrawlBridge) {
    supportY = -2.35;
  }

  // 3b. Connected 6-Step Stone Staircase (x in [-1.32, +0.54], z in [-9.40, -6.74])
  const inStairX = nextX >= M.stairXMin - 0.06 && nextX <= M.stairXMax + 0.04;
  const inStairZ = nextZ <= M.stairZStart + 0.14 && nextZ >= M.stairZEnd - 0.04;
  if (inStairX && inStairZ) {
    const u = THREE.MathUtils.clamp((M.stairZStart + 0.06 - nextZ) / (M.stairZStart + 0.06 - M.stairZEnd), 0, 1);
    const linearY = u * M.balconyHeight;
    // Blend 68% continuous slope with 32% softly bevelled 6-step tread rhythm so character steps cleanly without camera snaps!
    const stepFloat = u * M.stairSteps;
    const stepIdx = Math.min(M.stairSteps - 1, Math.floor(stepFloat));
    const frac = stepFloat - stepIdx;
    const smoothRiser = frac < 0.28 ? THREE.MathUtils.smoothstep(frac, 0, 0.28) : 1.0;
    const steppedY = ((stepIdx + smoothRiser) / M.stairSteps) * M.balconyHeight;
    const stairY = THREE.MathUtils.lerp(linearY, steppedY, 0.32);

    if (nextY >= stairY - 0.46) {
      supportY = Math.max(supportY, stairY);
      onStairs = u > 0.01 && u < 0.99;
    } else {
      // Approaching staircase from side below current tread height -> block against cheek wall
      nextX = prevX < (M.stairXMin + M.stairXMax) * 0.5 ? M.stairXMin - r - 0.05 : 0.72 + r;
    }
  }

  // 3c. Upper Balcony West Wing (x in [-4.86, -1.32], z in [-11.46, -8.14]) & Top Stair Landing (x in [-1.36, +0.56], z in [-11.46, -9.34])
  const inWestBalcony =
    nextX >= M.balconyWestXMin &&
    nextX <= M.balconyWestXMax + 0.06 &&
    nextZ <= M.balconyWestZSouth + 0.06 &&
    nextZ >= M.balconyZNorth - 0.06;
  const inTopLanding =
    nextX >= M.landingXMin - 0.04 &&
    nextX <= M.landingXMax &&
    nextZ <= M.landingZSouth + 0.06 &&
    nextZ >= M.balconyZNorth - 0.06;

  // Front Iron Ladder (x = -3.1 ± 0.48, z = -8.14 .. -7.72) climbs smoothly onto West Balcony!
  const nearLadder =
    Math.abs(nextX - M.ladderX) <= 0.48 &&
    nextZ <= -7.68 &&
    nextZ >= M.balconyWestZSouth - 0.16;

  if (nearLadder && nextZ < prevZ - 1e-4 && nextY < M.balconyHeight - 0.04) {
    // Actively climbing up the ladder rungs!
    onLadder = true;
    nextZ = Math.max(nextZ, M.balconyWestZSouth + 0.08);
    nextY = Math.min(M.balconyHeight, nextY + 2.35 * (1 / 60) + Math.abs(prevZ - z) * 2.4);
    nextVy = 0;
    supportY = Math.max(supportY, nextY);
  } else if (inWestBalcony || inTopLanding) {
    if (nextY >= M.balconyHeight - 0.42) {
      supportY = Math.max(supportY, M.balconyHeight);
      onBalcony = true;
      // Low carved stone north parapet guardrail at z = -11.38 prevents accidental walk-off unless jumping
      if (nextZ < M.balconyZNorth + 0.16 && nextY < M.balconyHeight + 0.36) {
        nextZ = M.balconyZNorth + 0.16;
      }
    } else {
      // Below balcony slab at ground level -> collide cleanly against solid stone masonry walls!
      if (inWestBalcony) {
        if (prevZ >= M.balconyWestZSouth + 0.05) {
          nextZ = M.balconyWestZSouth + r * 0.55;
        } else if (prevZ <= M.balconyZNorth - 0.05) {
          nextZ = M.balconyZNorth - r * 0.55;
        } else if (prevX >= M.balconyWestXMax) {
          nextX = M.balconyWestXMax + r * 0.45;
        }
      } else if (inTopLanding) {
        if (prevZ <= M.balconyZNorth - 0.05) {
          nextZ = M.balconyZNorth - r * 0.55;
        } else if (prevX >= M.landingXMax) {
          nextX = M.landingXMax + r * 0.6;
        }
      }
    }
  }

  // 4. Room 5 Solid Props: Treasure Chest at (2.5, -12.6) & Training Dummy at (-1.8, -12.5)
  if (nextY < 0.95) {
    if (Math.abs(nextX - 2.5) < 0.56 + r && Math.abs(nextZ - -12.6) < 0.36 + r) {
      if (Math.abs(prevX - 2.5) >= 0.56 + r - 0.04) {
        nextX = prevX < 2.5 ? 2.5 - (0.56 + r) : 2.5 + (0.56 + r);
      } else {
        nextZ = prevZ > -12.6 ? -12.6 + (0.36 + r) : -12.6 - (0.36 + r);
      }
    }
    const dDummy = Math.hypot(nextX - -1.8, nextZ - -12.5);
    const minDummyR = 0.34 + r;
    if (dDummy < minDummyR && dDummy > 1e-4) {
      const push = minDummyR / dDummy;
      nextX = -1.8 + (nextX - -1.8) * push;
      nextZ = -12.5 + (nextZ - -12.5) * push;
    }
  }

  // 5. Resolve vertical landing / stair & slope adhesion / chasm pit recovery
  let grounded = false;
  const stickMargin = onStairs ? 0.32 : onBalcony ? 0.12 : 0.06;
  if (onLadder) {
    grounded = true;
  } else if (nextY <= supportY + stickMargin && nextVy <= 0.25) {
    nextY = supportY;
    nextVy = 0;
    grounded = true;
  } else if (nextY < supportY) {
    nextY = supportY;
    nextVy = Math.max(0, nextVy);
    grounded = true;
  }

  // Chasm pit auto-recovery so jumping short into the chasm respawns gracefully on the south/north lip
  if (nextY < -1.45) {
    fellInChasm = true;
    nextX = 2.2;
    nextZ = prevZ < -5.1 ? -6.55 : -3.55;
    nextY = 0;
    nextVy = 0;
    supportY = 0;
    grounded = true;
  }

  // Zone readout
  let zoneLabel = 'Room 1 · Entry Hall';
  if (onLadder) zoneLabel = 'Room 4 · Climbing Iron Ladder';
  else if (onStairs) zoneLabel = `Room 4 · Stone Staircase (${nextY.toFixed(1)}m)`;
  else if (onBalcony) zoneLabel = 'Room 4 · Upper Stone Balcony (1.75m)';
  else if (underTunnel) zoneLabel = 'Room 2 · Low Crawl Tunnel';
  else if (overChasmZ && onCauseway) zoneLabel = 'Room 3 · Chasm Stone Causeway';
  else if (overChasmZ) zoneLabel = 'Room 3 · Chasm Leap!';
  else if (nextZ < -11.4) zoneLabel = 'Room 5 · Treasure & Combat Chamber';
  else if (nextZ < -6.2) zoneLabel = 'Room 4 · Stairwell & Balcony Hall';
  else if (nextZ < -2.5) zoneLabel = 'Room 2 · Spike Grate & Chasm Approach';

  return {
    x: nextX,
    y: nextY,
    z: nextZ,
    vy: nextVy,
    groundY: Math.max(0, supportY),
    grounded,
    onStairs,
    onLadder,
    onBalcony,
    underTunnel,
    pushedDoor,
    fellInChasm,
    zoneLabel
  };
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

  // Solid Stone Causeway Bridge across chasm (x = 1.40..3.10, z = -3.96..-6.24) + West Crawl Tunnel Floor Slab (x = -4.92..-2.02)
  // Leaves center chasm (x = -2.02..+1.40) & far-east chasm open for dramatic jump tests while grounding the spike grate & crawl path!
  const causewayArch = mkTex(new THREE.BoxGeometry(1.72, 0.42, 2.36), floorTex, floorTint, {
    repeatX: 1.25,
    repeatY: 1.5,
    bumpScale: 0.06,
    roughness: isSciFi ? 0.3 : 0.78,
    metalness: isSciFi ? 0.5 : 0.08
  });
  causewayArch.position.set(2.25, -0.21, -5.1);
  const crawlBridgeSlab = mkTex(new THREE.BoxGeometry(2.92, 0.36, 2.36), floorTex, floorTint, {
    repeatX: 1.75,
    repeatY: 1.5,
    bumpScale: 0.058,
    roughness: isSciFi ? 0.32 : 0.8,
    metalness: isSciFi ? 0.48 : 0.06
  });
  crawlBridgeSlab.position.set(-3.46, -0.18, -5.1);
  group.add(causewayArch, crawlBridgeSlab);

  // Subtle damp-stone / polished-alloy low-roughness micro-puddle patches to catch realistic specular GI & torch reflections
  if (!isChildish) {
    const sheenSpots: [number, number, number, number][] = [
      [-0.85, 1.15, 1.25, 0.85],
      [1.35, -1.05, 1.05, 0.78],
      [1.85, -7.85, 1.35, 0.95],
      [-0.35, -12.15, 1.45, 1.05]
    ];
    for (const [px, pz, rx, rz] of sheenSpots) {
      const sheen = mk(new THREE.CircleGeometry(1, 18), isHell ? '#29150e' : isSciFi ? '#1e293b' : '#2c2a29', {
        roughness: 0.11,
        metalness: isSciFi ? 0.72 : 0.24,
        castShadow: false,
        receiveShadow: true,
        noOutline: true,
        polygonOffset: true
      });
      if (sheen.material instanceof THREE.MeshStandardMaterial) {
        sheen.material.transparent = true;
        sheen.material.opacity = isSciFi ? 0.28 : 0.34;
      }
      sheen.rotation.x = -Math.PI / 2;
      sheen.scale.set(rx, rz, 1);
      sheen.position.set(px, 0.004, pz);
      group.add(sheen);
    }
  }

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

    const wall = mkTex(new THREE.BoxGeometry(0.4, 4.3, 19.5), wallTex, wallTint, {
      repeatX: 11,
      repeatY: 2.65,
      bumpScale: 0.055,
      roughness: isSciFi ? 0.28 : 0.84,
      metalness: isSciFi ? 0.45 : 0.05
    });
    wall.position.set(xSide, 2.15, -5.5);
    group.add(wall);

    // Baseboard protruding 0.08m cleanly inward from wall face (no z-fighting!)
    const baseboard = mk(new THREE.BoxGeometry(0.08, 0.22, 19.1), trimTint, {
      roughness: isSciFi ? 0.3 : 0.78,
      metalness: isSciFi ? 0.55 : 0.1,
      noOutline: true
    });
    baseboard.position.set(innerFaceX + inward * 0.04, 0.11, -5.5);
    group.add(baseboard);

    // Crown cornice protruding 0.12m cleanly inward along wall top (Y = 4.21m)
    const cornice = mk(new THREE.BoxGeometry(0.12, 0.18, 19.1), trimTint, {
      roughness: isSciFi ? 0.28 : 0.72,
      metalness: isSciFi ? 0.55 : 0.12,
      noOutline: true
    });
    cornice.position.set(innerFaceX + inward * 0.06, 4.21, -5.5);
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

      const shaft = mkTex(new THREE.BoxGeometry(0.2, 3.72, 0.38), wallTex, trimTint, {
        repeatX: 0.5,
        repeatY: 2.35,
        roughness: isSciFi ? 0.32 : 0.8,
        metalness: isSciFi ? 0.45 : 0.08,
        noOutline: true
      });
      shaft.position.set(innerFaceX + inward * 0.1, 2.18, pz);

      const capital = mk(new THREE.BoxGeometry(0.28, 0.24, 0.52), trimTint, {
        roughness: isSciFi ? 0.3 : 0.74,
        metalness: isSciFi ? 0.52 : 0.12,
        noOutline: true
      });
      capital.position.set(innerFaceX + inward * 0.14, 4.16, pz);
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
        rod.position.set(bannerX, 2.58, pz);
        const fabric = mk(new THREE.BoxGeometry(0.03, 1.15, 0.44), themeSpec.accentHex, {
          roughness: 0.78,
          castShadow: false,
          noOutline: true
        });
        fabric.position.set(bannerX, 1.98, pz);
        const trimBand = mk(new THREE.BoxGeometry(0.04, 0.1, 0.44), '#facc15', {
          metalness: 0.55,
          roughness: 0.35,
          castShadow: false,
          noOutline: true
        });
        trimBand.position.set(bannerX, 1.46, pz);
        group.add(rod, fabric, trimBand);
      }
    });

    // Atmospheric Wall Sconces / Sci-Fi Light Fixtures positioned cleanly between pilasters
    const sconceZs = [1.45, -2.05, -5.55, -9.05, -12.55];
    sconceZs.forEach((sz, sIdx) => {
      const sGroup = new THREE.Group();
      sGroup.position.set(innerFaceX + inward * 0.03, 2.08, sz);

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

  // Enclosing Back Wall behind Room 5 Treasure Chamber (4.3m cathedral height -> +2.55m above 1.75m Upper Balcony!)
  const backWall = mkTex(new THREE.BoxGeometry(9.8, 4.3, 0.4), wallTex, wallTint, {
    repeatX: 6,
    repeatY: 2.65,
    bumpScale: 0.055,
    roughness: isSciFi ? 0.28 : 0.84,
    metalness: isSciFi ? 0.45 : 0.05
  });
  backWall.position.set(0, 2.15, -15.3);
  const backCornice = mk(new THREE.BoxGeometry(9.6, 0.18, 0.12), trimTint, {
    roughness: isSciFi ? 0.3 : 0.74,
    noOutline: true
  });
  backCornice.position.set(0, 4.21, -15.04);

  // Carved low south entry parapet behind Room 1 spawn (grounds FRT camera view while keeping chase camera unobstructed!)
  const southParapet = mkTex(new THREE.BoxGeometry(9.8, 0.92, 0.28), wallTex, trimTint, {
    repeatX: 6,
    repeatY: 0.65,
    bumpScale: 0.052,
    roughness: isSciFi ? 0.3 : 0.8,
    noOutline: true
  });
  southParapet.position.set(0, 0.46, 4.08);
  group.add(backWall, backCornice, southParapet);

  // Open Vaulted Stone Ceiling Transverse Arch Ribs at Y = 4.48..4.88m
  // (provides +1.38m of clear cathedral headroom above a 1.75m character standing on the 1.75m Upper Stone Balcony!)
  for (const rz of [3.2, -0.3, -3.8, -7.3, -10.8, -14.3]) {
    const haunchL = mkTex(new THREE.BoxGeometry(3.25, 0.28, 0.42), wallTex, trimTint, {
      repeatX: 2,
      repeatY: 0.5,
      roughness: isSciFi ? 0.3 : 0.78,
      metalness: isSciFi ? 0.52 : 0.1,
      noOutline: true
    });
    haunchL.position.set(-3.35, 4.48, rz);
    haunchL.rotation.z = 0.25;

    const haunchR = mkTex(new THREE.BoxGeometry(3.25, 0.28, 0.42), wallTex, trimTint, {
      repeatX: 2,
      repeatY: 0.5,
      roughness: isSciFi ? 0.3 : 0.78,
      metalness: isSciFi ? 0.52 : 0.1,
      noOutline: true
    });
    haunchR.position.set(3.35, 4.48, rz);
    haunchR.rotation.z = -0.25;

    const crownBeam = mkTex(new THREE.BoxGeometry(4.18, 0.26, 0.44), wallTex, trimTint, {
      repeatX: 2.5,
      repeatY: 0.5,
      roughness: isSciFi ? 0.28 : 0.74,
      metalness: isSciFi ? 0.55 : 0.12,
      noOutline: true
    });
    crownBeam.position.set(0, 4.86, rz);
    group.add(haunchL, haunchR, crownBeam);
  }

  // Physical Architectural Contact-AO Crevice Helper (grounds wall-floor, stair riser-tread, & plinth corners)
  const contactAoMat = new THREE.MeshBasicMaterial({
    map: getDungeonContactAoTexture(),
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
    side: THREE.DoubleSide
  });
  const addFloorContactAo = (cx: number, cy: number, cz: number, length: number, width: number, rotY = 0) => {
    const aoMesh = new THREE.Mesh(new THREE.PlaneGeometry(length, width), contactAoMat);
    aoMesh.rotation.order = 'YXZ';
    aoMesh.rotation.y = rotY;
    aoMesh.rotation.x = -Math.PI / 2;
    aoMesh.position.set(cx, cy + 0.006, cz);
    aoMesh.castShadow = false;
    aoMesh.receiveShadow = false;
    aoMesh.renderOrder = 2;
    group.add(aoMesh);
  };

  // Perimeter wall-to-floor & divider wall contact-AO bands
  addFloorContactAo(-4.62, 0, 0.0, 7.8, 0.48, Math.PI / 2);
  addFloorContactAo(4.62, 0, 0.0, 7.8, 0.48, -Math.PI / 2);
  addFloorContactAo(-4.62, 0, -10.7, 8.8, 0.48, Math.PI / 2);
  addFloorContactAo(4.62, 0, -10.7, 8.8, 0.48, -Math.PI / 2);
  addFloorContactAo(0, 0, -14.88, 9.6, 0.52, 0);
  addFloorContactAo(-3.04, 0, -2.26, 3.65, 0.36, 0);
  addFloorContactAo(3.04, 0, -2.26, 3.65, 0.36, 0);
  addFloorContactAo(-3.04, 0, -2.74, 3.65, 0.36, Math.PI);
  addFloorContactAo(3.04, 0, -2.74, 3.65, 0.36, Math.PI);

  // Direct Torch / Chamber PointLights (3 shadow-casting hero lights + magma underglow in Hell)
  const warmTorchHex = isSciFi
    ? themeSpec.lightHex
    : isHell
      ? '#fb923c'
      : themeSpec.id === 'dark'
        ? '#c7d2fe'
        : '#ffcf96';
  const lightSpecs: [number, number, number, string, number, number][] = [
    [-0.4, 2.38, 0.65, warmTorchHex, isChildish ? 3.4 : 5.4, 13.5],
    [1.1, 2.32, -6.15, isHell ? '#fb923c' : warmTorchHex, isChildish ? 3.2 : 5.0, 13.5],
    [0.4, 2.48, -12.15, warmTorchHex, isChildish ? 3.6 : 5.8, 14.5]
  ];
  if (isHell) {
    lightSpecs.push([0, -0.9, -5.1, '#ff4500', 6.5, 10.5]);
  }
  lightSpecs.forEach(([lx, ly, lz, lHex, intensity, dist], idx) => {
    const pt = new THREE.PointLight(new THREE.Color(lHex), intensity, dist, 1.45);
    pt.position.set(lx, ly, lz);
    const shouldCast = idx < 3;
    pt.castShadow = shouldCast;
    if (shouldCast) {
      pt.shadow.mapSize.set(1024, 1024);
      pt.shadow.bias = -0.0011;
      pt.shadow.normalBias = 0.018;
      pt.shadow.camera.near = 0.22;
      pt.shadow.camera.far = dist;
      pt.userData.dungeonShadowLight = true;
    }
    group.add(pt);
    dungeonLights.push({ light: pt, baseIntensity: intensity, phase: idx * 2.1 });
  });

  // Indirect Multi-Bounce Global Illumination (GI) Radiance Probes:
  // Simulates diffuse colored light bouncing off warm torchlit flagstones, stone staircases, balcony soffits,
  // and treasure gold upward onto shaded walls, ceiling vault arches, and the character's underside!
  const giBounceColor = new THREE.Color(themeSpec.floorHex)
    .lerp(new THREE.Color(warmTorchHex), 0.58)
    .lerp(new THREE.Color(themeSpec.accentHex), 0.22);
  const giCoolSkyColor = new THREE.Color(themeSpec.ambientHex).lerp(new THREE.Color('#93c5fd'), isSciFi ? 0.45 : 0.28);

  const giProbeSpecs: [number, number, number, THREE.Color, number, number][] = [
    // Low upward floor-bounce probes (Room 1, Room 3/4 Stairwell, Room 5 Gold/Treasure bounce)
    [0, 0.36, 0.8, giBounceColor, 1.85, 9.5],
    [-0.4, 0.85, -7.8, giBounceColor, 2.05, 9.5],
    [-2.8, 2.45, -9.8, giCoolSkyColor, 2.15, 10.0],
    [1.8, 0.52, -12.4, new THREE.Color('#fbbf24').lerp(giBounceColor, 0.45), 1.95, 9.0],
    // Sconce wall-graze GI bounce fills along side corridors
    [-3.8, 1.55, -1.8, giBounceColor, 1.35, 7.5],
    [3.8, 1.55, -8.8, giBounceColor, 1.35, 7.5]
  ];
  for (const [gx, gy, gz, gCol, gInt, gDist] of giProbeSpecs) {
    const bounce = new THREE.PointLight(gCol, gInt, gDist, 1.2);
    bounce.position.set(gx, gy, gz);
    bounce.castShadow = false;
    group.add(bounce);
  }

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

  // 5. Room 3 & 4: Connected 6-Step Bevelled Stone Staircase -> Seamless 1.75m Upper Stone Balcony & Bolted Ladder
  const ledgeBody = mkTex(new THREE.BoxGeometry(3.48, 1.62, 3.24), wallTex, wallTint, {
    repeatX: 2.5,
    repeatY: 1.25,
    bumpScale: 0.055,
    roughness: isSciFi ? 0.3 : 0.84
  });
  ledgeBody.position.set(-3.1, 0.81, -9.8);
  const ledgeCap = mkTex(new THREE.BoxGeometry(3.56, 0.13, 3.32), floorTex, trimTint, {
    repeatX: 2.5,
    repeatY: 2.5,
    bumpScale: 0.052,
    roughness: isSciFi ? 0.28 : 0.72
  });
  ledgeCap.position.set(-3.08, 1.685, -9.8); // exact top surface Y = 1.75!

  // Connected Top Stair Landing joining top of Step 6 seamlessly onto the West Upper Balcony (exact top surface Y = 1.75!)
  const landingBody = mkTex(new THREE.BoxGeometry(1.9, 1.62, 2.04), wallTex, wallTint, {
    repeatX: 1.5,
    repeatY: 1.25,
    bumpScale: 0.055,
    roughness: isSciFi ? 0.3 : 0.84
  });
  landingBody.position.set(-0.39, 0.81, -10.4);
  const landingCap = mkTex(new THREE.BoxGeometry(1.96, 0.13, 2.1), floorTex, trimTint, {
    repeatX: 1.5,
    repeatY: 1.5,
    bumpScale: 0.052,
    roughness: isSciFi ? 0.28 : 0.72
  });
  landingCap.position.set(-0.39, 1.685, -10.41);
  group.add(ledgeBody, ledgeCap, landingBody, landingCap);

  // Balcony & Landing base contact-AO on ground floor
  addFloorContactAo(-3.08, 0, -7.98, 3.56, 0.42, Math.PI);
  addFloorContactAo(-1.25, 0, -9.8, 3.3, 0.38, -Math.PI / 2);
  addFloorContactAo(-0.39, 0, -11.58, 2.0, 0.42, 0);
  addFloorContactAo(-3.08, 0, -11.58, 3.56, 0.42, 0);

  // Low carved stone north parapet guardrail on Upper Balcony & Top Landing (height 0.38m -> keeps character clearly visible!)
  const northParapet = mkTex(new THREE.BoxGeometry(5.36, 0.38, 0.16), wallTex, trimTint, {
    repeatX: 4,
    repeatY: 0.35,
    roughness: isSciFi ? 0.28 : 0.75,
    noOutline: true
  });
  northParapet.position.set(-2.12, 1.94, -11.38);
  group.add(northParapet);
  addFloorContactAo(-2.12, 1.75, -11.2, 5.2, 0.28, 0);

  // 6 Bevelled Stone Steps rising smoothly from z = -6.86 (Y=0) to z = -9.38 (Y=1.75m)
  const stepCount = DUNGEON_METRICS.stairSteps;
  const stepRun = (DUNGEON_METRICS.stairZStart - DUNGEON_METRICS.stairZEnd) / stepCount; // 0.42m
  const stepRise = DUNGEON_METRICS.balconyHeight / stepCount; // 0.2917m
  for (let s = 0; s < stepCount; s++) {
    const topY = (s + 1) * stepRise;
    const stepCenterZ = DUNGEON_METRICS.stairZStart - (s + 0.5) * stepRun;
    const treadThick = 0.075;
    const riserH = Math.max(0.08, topY - treadThick);

    // Solid masonry step block down to floor so zero gaps appear from side angles
    const riser = mkTex(new THREE.BoxGeometry(1.82, riserH, stepRun), wallTex, wallTint, {
      repeatX: 1.5,
      repeatY: Math.max(0.4, riserH * 0.8),
      bumpScale: 0.052,
      roughness: 0.82
    });
    riser.position.set(-0.39, riserH * 0.5, stepCenterZ);

    const tread = mkTex(new THREE.BoxGeometry(1.88, treadThick, stepRun + 0.045), floorTex, trimTint, {
      repeatX: 1.5,
      repeatY: 0.5,
      bumpScale: 0.05,
      roughness: isSciFi ? 0.3 : 0.68
    });
    tread.position.set(-0.39, topY - treadThick * 0.5, stepCenterZ + 0.012);
    group.add(riser, tread);

    // Contact-AO crease at the inner back edge of each stair tread (and at floor in front of step 0)
    if (s === 0) {
      addFloorContactAo(-0.39, 0, DUNGEON_METRICS.stairZStart + 0.14, 1.88, 0.28, Math.PI);
    }
    if (s < stepCount - 1) {
      addFloorContactAo(-0.39, topY, stepCenterZ - stepRun * 0.34, 1.84, 0.18, 0);
    }

    // Outer right stepped cheek-wall (full flight + landing) & lower left cheek-wall (only steps 0..2 south of west balcony!)
    const cheekH = topY + 0.24;
    const rightCheek = mk(new THREE.BoxGeometry(0.16, cheekH, stepRun + 0.02), trimTint, {
      roughness: isSciFi ? 0.3 : 0.78,
      noOutline: true
    });
    rightCheek.position.set(0.62, cheekH * 0.5, stepCenterZ);
    group.add(rightCheek);

    if (stepCenterZ > DUNGEON_METRICS.balconyWestZSouth + 0.05) {
      const leftCheek = mk(new THREE.BoxGeometry(0.16, cheekH, stepRun + 0.02), trimTint, {
        roughness: isSciFi ? 0.3 : 0.78,
        noOutline: true
      });
      leftCheek.position.set(-1.38, cheekH * 0.5, stepCenterZ);
      group.add(leftCheek);
    }
  }

  // Right parapet guardrail continuing beside the Top Stair Landing
  const eastLandingGuard = mk(new THREE.BoxGeometry(0.16, 2.13, 2.1), trimTint, {
    roughness: isSciFi ? 0.3 : 0.78,
    noOutline: true
  });
  eastLandingGuard.position.set(0.62, 1.065, -10.41);
  group.add(eastLandingGuard);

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
    sampleGroundAndObstacles: sampleDungeonGroundAndObstacles,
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
