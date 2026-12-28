import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { GearSlots, StyleConfig } from '@modelscaper/schema';
import { attachOutlineIfNeeded, createStyledMaterial } from './styles';
import { enhanceGearMaterialWithPBR, ensureGeometryHasUVs } from './pbrTextures';

export interface GearLoadoutPreset {
  id: string;
  name: string;
  description: string;
  gear: Partial<GearSlots>;
}

export const GEAR_LOADOUT_PRESETS: GearLoadoutPreset[] = [
  {
    id: 'parkour_runner',
    name: 'Stride Runner',
    description: 'Standard parkour test kit: lightweight tunic, runner backpack, leather gloves, cargo pants & cyber boots',
    gear: {
      head: 'none',
      shoulders: 'none',
      torso: 'tunic',
      back: 'backpack',
      gloves: 'leather_gloves',
      belt: 'utility_belt',
      legs: 'cargo_pants',
      footwear: 'cyber_boots',
      mainHand: 'none',
      offHand: 'none',
      cape: false,
      primaryColor: '#0284c7',
      accentColor: '#38bdf8',
      metalColor: '#94a3b8'
    }
  },
  {
    id: 'adventurer',
    name: 'Adventurer',
    description: 'Tunic, backpack, leather gloves, utility belt, boots, sword & torch',
    gear: {
      head: 'none',
      shoulders: 'leather_mantle',
      torso: 'tunic',
      back: 'backpack',
      gloves: 'leather_gloves',
      belt: 'utility_belt',
      legs: 'leather_leggings',
      footwear: 'boots',
      mainHand: 'sword',
      offHand: 'torch',
      cape: false,
      primaryColor: '#2563eb',
      accentColor: '#d97706',
      metalColor: '#cbd5e1'
    }
  },
  {
    id: 'knight_paladin',
    name: 'Knight Paladin',
    description: 'Steel helm, pauldrons, cuirass, gauntlets, greaves, sabatons, cape, greatsword & shield',
    gear: {
      head: 'helm',
      shoulders: 'steel_pauldrons',
      torso: 'cuirass',
      back: 'cape',
      gloves: 'steel_gauntlets',
      belt: 'knight_belt',
      legs: 'plate_greaves',
      footwear: 'sabatons',
      mainHand: 'sword',
      offHand: 'shield',
      cape: true,
      primaryColor: '#1d4ed8',
      accentColor: '#f59e0b',
      metalColor: '#cbd5e1'
    }
  },
  {
    id: 'forest_ranger',
    name: 'Forest Ranger',
    description: 'Hood, leather coat, quiver, leather gloves, fur boots & bow',
    gear: {
      head: 'hood',
      shoulders: 'leather_mantle',
      torso: 'ranger_coat',
      back: 'quiver',
      gloves: 'leather_gloves',
      belt: 'utility_belt',
      legs: 'leather_leggings',
      footwear: 'fur_boots',
      mainHand: 'bow',
      offHand: 'none',
      cape: false,
      primaryColor: '#15803d',
      accentColor: '#b45309',
      metalColor: '#94a3b8'
    }
  },
  {
    id: 'cyber_merc',
    name: 'Cyber Mercenary',
    description: 'Neon visor, cyber pads, exo-vest, jetpack, power gloves, cyber boots & rifle',
    gear: {
      head: 'visor',
      shoulders: 'cyber_pads',
      torso: 'exo_vest',
      back: 'jetpack',
      gloves: 'cyber_gloves',
      belt: 'ammo_belt',
      legs: 'cargo_pants',
      footwear: 'cyber_boots',
      mainHand: 'rifle',
      offHand: 'none',
      cape: false,
      primaryColor: '#0f172a',
      accentColor: '#06b6d4',
      metalColor: '#475569'
    }
  },
  {
    id: 'arcane_mage',
    name: 'Arcane Mage',
    description: 'Wizard hat, mage robe, mage wraps, bedroll pack, arcane staff & spellbook',
    gear: {
      head: 'wizard_hat',
      shoulders: 'none',
      torso: 'mage_robe',
      back: 'cape',
      gloves: 'mage_wraps',
      belt: 'utility_belt',
      legs: 'trousers',
      footwear: 'boots',
      mainHand: 'staff',
      offHand: 'spellbook',
      cape: true,
      primaryColor: '#581c87',
      accentColor: '#c084fc',
      metalColor: '#eab308'
    }
  },
  {
    id: 'viking_berserker',
    name: 'Nordic Raider',
    description: 'Horned helm, spiked pauldrons, chainmail, bedroll pack, battle axe & buckler',
    gear: {
      head: 'horned_helm',
      shoulders: 'spiked_pauldrons',
      torso: 'chainmail',
      back: 'bedroll_pack',
      gloves: 'leather_gloves',
      belt: 'knight_belt',
      legs: 'leather_leggings',
      footwear: 'fur_boots',
      mainHand: 'battle_axe',
      offHand: 'buckler',
      cape: false,
      primaryColor: '#7f1d1d',
      accentColor: '#d97706',
      metalColor: '#94a3b8'
    }
  },
  {
    id: 'unarmored',
    name: 'Unarmored Base',
    description: 'Clean base figure with no equipment or weapons',
    gear: {
      head: 'none',
      shoulders: 'none',
      torso: 'none',
      back: 'none',
      gloves: 'none',
      belt: 'none',
      legs: 'trousers',
      footwear: 'barefoot',
      mainHand: 'none',
      offHand: 'none',
      cape: false
    }
  }
];

// ============================================================================
// Live Sculta-forged PBR GLB Gear Cache & Async Hot-Swap Loader
// ============================================================================

const SCULTA_GEAR_RECIPE_VERSION = 'v9';
const scultaGlbCache = new Map<string, Promise<THREE.Group | null>>();
let scultaGearEnabled = true;

export interface ScultaForgeProgress {
  active: number;
  completed: number;
  failed: number;
  total: number;
  version: string;
  lastSlotItem: string | null;
}

const forgeProgress: ScultaForgeProgress = {
  active: 0,
  completed: 0,
  failed: 0,
  total: 0,
  version: SCULTA_GEAR_RECIPE_VERSION,
  lastSlotItem: null
};
const forgeProgressListeners = new Set<(p: ScultaForgeProgress) => void>();

function emitForgeProgress(): void {
  const snapshot: ScultaForgeProgress = { ...forgeProgress };
  for (const cb of forgeProgressListeners) {
    try {
      cb(snapshot);
    } catch {
      // Ignore UI subscriber errors
    }
  }
}

export function getScultaForgeProgress(): ScultaForgeProgress {
  return { ...forgeProgress };
}

export function subscribeScultaForgeProgress(cb: (p: ScultaForgeProgress) => void): () => void {
  forgeProgressListeners.add(cb);
  cb({ ...forgeProgress });
  return () => {
    forgeProgressListeners.delete(cb);
  };
}

export function clearScultaGearCache(): void {
  scultaGlbCache.clear();
  forgeProgress.active = 0;
  forgeProgress.completed = 0;
  forgeProgress.failed = 0;
  forgeProgress.total = 0;
  forgeProgress.lastSlotItem = null;
  emitForgeProgress();
}

export function setScultaGearEnabled(enabled: boolean): void {
  scultaGearEnabled = enabled;
}

export function isScultaGearEnabled(): boolean {
  return scultaGearEnabled;
}

export interface ScultaGearMountOptions {
  primary: string;
  accent: string;
  metal: string;
  side?: 'l' | 'r';
  targetBounds: { w: number; h: number; d: number };
  offset?: [number, number, number];
  rotation?: [number, number, number];
  style: StyleConfig;
  /** Horizontal alignment inside targetBounds ('center' | 'origin'). Defaults to 'center'. */
  alignX?: 'center' | 'origin';
  /** Vertical alignment inside targetBounds ('center' | 'bottom' | 'top' | 'origin'). Defaults to 'center'. */
  alignY?: 'center' | 'bottom' | 'top' | 'origin';
  /** Depth alignment inside targetBounds ('center' | 'origin'). Use 'origin' for boots & weapons. Defaults to 'center'. */
  alignZ?: 'center' | 'origin';
  /** Scaling mode: 'uniform' preserves exact recipe proportions; 'fill' scales X/Y/Z independently within safe aspect bounds. */
  fitMode?: 'uniform' | 'fill';
  /** Optional children of targetGroup to preserve across hot-swap (e.g. sword hitTrailMesh, bowString, arrow). */
  preserveChildren?: THREE.Object3D[];
}

function fetchScultaGearGlb(url: string): Promise<THREE.Group | null> {
  const existing = scultaGlbCache.get(url);
  if (existing) return existing;

  const pending = (async (): Promise<THREE.Group | null> => {
    try {
      const res = await fetch(url, { credentials: 'same-origin' });
      if (!res.ok) {
        scultaGlbCache.delete(url);
        return null;
      }
      const buf = await res.arrayBuffer();
      if (!buf || buf.byteLength < 12) {
        scultaGlbCache.delete(url);
        return null;
      }
      const loader = new GLTFLoader();
      const gltf = await new Promise<{ scene: THREE.Group }>((resolve, reject) => {
        loader.parse(buf, '', resolve, reject);
      });
      if (!gltf.scene) {
        scultaGlbCache.delete(url);
        return null;
      }
      return gltf.scene;
    } catch {
      scultaGlbCache.delete(url);
      return null;
    }
  })();

  scultaGlbCache.set(url, pending);
  return pending;
}

/**
 * Asynchronously fetches a real Sculta-forged PBR GLB for the given gear slot/item,
 * normalizes its bounding box to fit `targetBounds` (uniformly or per-axis fill),
 * aligns X/Y/Z cleanly (preserving exact ankle/grip origins when requested),
 * upgrades every material with cached 512x512 procedural PBR maps + vertex-color AO,
 * and hot-swaps out the sculpted fallback geometry inside `targetGroup` when still mounted.
 */
function tryMountScultaGear(
  targetGroup: THREE.Group,
  slot: string,
  item: string,
  opts: ScultaGearMountOptions
): void {
  if (!scultaGearEnabled) return;
  if (typeof window === 'undefined' || typeof fetch !== 'function') return;

  const { primary, accent, metal, side, targetBounds, offset, rotation, style } = opts;
  const url =
    `/api/providers/sculta/gear/${encodeURIComponent(slot)}/${encodeURIComponent(item)}` +
    `?primary=${encodeURIComponent(primary)}` +
    `&accent=${encodeURIComponent(accent)}` +
    `&metal=${encodeURIComponent(metal)}` +
    `${side ? `&side=${encodeURIComponent(side)}` : ''}` +
    `&v=${SCULTA_GEAR_RECIPE_VERSION}`;

  if (forgeProgress.active === 0) {
    forgeProgress.completed = 0;
    forgeProgress.failed = 0;
    forgeProgress.total = 0;
  }
  forgeProgress.active += 1;
  forgeProgress.total += 1;
  forgeProgress.lastSlotItem = `${slot}:${item}`;
  emitForgeProgress();

  void fetchScultaGearGlb(url).then((template) => {
    forgeProgress.active = Math.max(0, forgeProgress.active - 1);
    if (template) {
      forgeProgress.completed += 1;
    } else {
      forgeProgress.failed += 1;
    }
    emitForgeProgress();
    if (!template || !targetGroup.parent) return;

    const instance = template.clone(true);
    instance.updateMatrixWorld(true);

    const box = new THREE.Box3().setFromObject(instance);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(center);

    if (size.x < 1e-5 && size.y < 1e-5 && size.z < 1e-5) return;

    const rx = size.x > 1e-5 && targetBounds.w > 0 ? targetBounds.w / size.x : 1.0;
    const ry = size.y > 1e-5 && targetBounds.h > 0 ? targetBounds.h / size.y : 1.0;
    const rz = size.z > 1e-5 && targetBounds.d > 0 ? targetBounds.d / size.z : 1.0;

    let sx: number;
    let sy: number;
    let sz: number;
    if (opts.fitMode === 'fill') {
      const validRatios: number[] = [];
      if (size.x > 1e-5 && targetBounds.w > 0) validRatios.push(rx);
      if (size.y > 1e-5 && targetBounds.h > 0) validRatios.push(ry);
      if (size.z > 1e-5 && targetBounds.d > 0) validRatios.push(rz);
      validRatios.sort((a, b) => a - b);
      const refScale = validRatios.length > 0 ? validRatios[Math.floor(validRatios.length / 2)] : 1.0;
      const minS = refScale * 0.62;
      const maxS = refScale * 1.48;
      sx = THREE.MathUtils.clamp(rx, minS, maxS);
      sy = THREE.MathUtils.clamp(ry, minS, maxS);
      sz = THREE.MathUtils.clamp(rz, minS, maxS);
    } else {
      const ratios: number[] = [];
      if (size.x > 1e-5 && targetBounds.w > 0) ratios.push(rx);
      if (size.y > 1e-5 && targetBounds.h > 0) ratios.push(ry);
      if (size.z > 1e-5 && targetBounds.d > 0) ratios.push(rz);
      const fitScale = ratios.length > 0 ? Math.min(...ratios) : 1.0;
      sx = fitScale;
      sy = fitScale;
      sz = fitScale;
    }

    instance.scale.set(instance.scale.x * sx, instance.scale.y * sy, instance.scale.z * sz);
    const xAlign = opts.alignX === 'origin' ? 0 : -center.x * sx;
    const yAlign =
      opts.alignY === 'bottom'
        ? -box.min.y * sy
        : opts.alignY === 'top'
          ? -box.max.y * sy
          : opts.alignY === 'origin'
            ? 0
            : -center.y * sy;
    const zAlign = opts.alignZ === 'origin' ? 0 : -center.z * sz;
    instance.position.set(xAlign, yAlign, zAlign);

    const mountRoot = new THREE.Group();
    mountRoot.name = `sculta_${slot}_${item}${side ? `_${side}` : ''}`;
    mountRoot.userData.isGear = true;
    mountRoot.userData.engine = 'sculta';
    mountRoot.add(instance);

    if (rotation) {
      mountRoot.rotation.set(rotation[0], rotation[1], rotation[2]);
    }
    if (offset) {
      mountRoot.position.set(offset[0], offset[1], offset[2]);
    }

    const meshes: THREE.Mesh[] = [];
    mountRoot.traverse((node) => {
      if (node instanceof THREE.Mesh) {
        meshes.push(node);
      }
    });
    const fallbackHint = `${slot}_${item}`;
    for (const mesh of meshes) {
      ensureGeometryHasUVs(mesh.geometry);
      const hasVertexColors = Boolean(mesh.geometry.attributes.color);
      if (Array.isArray(mesh.material)) {
        mesh.material = mesh.material.map((m) =>
          enhanceGearMaterialWithPBR(m, m.name || fallbackHint, style, { hasVertexColors })
        );
      } else if (mesh.material) {
        mesh.material = enhanceGearMaterialWithPBR(
          mesh.material,
          mesh.material.name || fallbackHint,
          style,
          { hasVertexColors }
        );
      }
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData.isGear = true;
      mesh.userData.engine = 'sculta';
      if (mesh.material) {
        mesh.userData.originalMaterial = mesh.material;
      }
      attachOutlineIfNeeded(mesh, style);
    }

    // Remove fallback children while preserving animated VFX/weapon helper references
    const keepSet = new Set<THREE.Object3D>(opts.preserveChildren ?? []);
    for (let i = targetGroup.children.length - 1; i >= 0; i--) {
      const child = targetGroup.children[i];
      if (!keepSet.has(child)) {
        targetGroup.remove(child);
      }
    }
    targetGroup.userData.engine = 'sculta';
    targetGroup.add(mountRoot);
  });
}

// ============================================================================
// Sculpted Contoured & Beveled Fallback Geometry Builders
// ============================================================================

function gearMesh(
  geometry: THREE.BufferGeometry,
  hex: string,
  style: StyleConfig,
  opts: {
    metalness?: number;
    roughness?: number;
    emissive?: string;
    emissiveIntensity?: number;
    materialHint?: string;
  } = {}
): THREE.Mesh {
  ensureGeometryHasUVs(geometry);
  const rawMat = createStyledMaterial(hex, style, opts);
  const mat = enhanceGearMaterialWithPBR(rawMat, opts.materialHint || '', style);
  const m = new THREE.Mesh(geometry, mat);
  m.castShadow = true;
  m.receiveShadow = true;
  m.userData.isGear = true;
  m.userData.originalMaterial = mat;
  attachOutlineIfNeeded(m, style);
  return m;
}

/** Creates a centered rounded-rectangle 2D shape for beveled plate extrusions. */
function createRoundedRectShape(w: number, h: number, radius: number): THREE.Shape {
  const hw = w * 0.5;
  const hh = h * 0.5;
  const r = Math.min(radius, hw * 0.9, hh * 0.9);
  const s = new THREE.Shape();
  s.moveTo(-hw + r, -hh);
  s.lineTo(hw - r, -hh);
  s.quadraticCurveTo(hw, -hh, hw, -hh + r);
  s.lineTo(hw, hh - r);
  s.quadraticCurveTo(hw, hh, hw - r, hh);
  s.lineTo(-hw + r, hh);
  s.quadraticCurveTo(-hw, hh, -hw, hh - r);
  s.lineTo(-hw, -hh + r);
  s.quadraticCurveTo(-hw, -hh, -hw + r, -hh);
  return s;
}

/** Creates a centered, smoothly chamfered/beveled plate replacing blocky BoxGeometry. */
function createBeveledPlate(
  w: number,
  h: number,
  depth: number,
  cornerRadius: number,
  bevelSize: number,
  bevelThickness = bevelSize,
  bevelSegments = 2
): THREE.ExtrudeGeometry {
  const innerW = Math.max(0.002, w - bevelSize * 2);
  const innerH = Math.max(0.002, h - bevelSize * 2);
  const innerDepth = Math.max(0.001, depth - bevelThickness * 2);
  const shape = createRoundedRectShape(innerW, innerH, Math.max(0.001, cornerRadius - bevelSize * 0.5));
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: innerDepth,
    bevelEnabled: true,
    bevelThickness,
    bevelSize,
    bevelSegments,
    curveSegments: 8
  });
  geo.translate(0, 0, -innerDepth * 0.5);
  geo.computeVertexNormals();
  return geo;
}

/** Creates an anatomically contoured LatheGeometry (ordered bottom-to-top) with optional elliptical squash. */
function createContouredLathe(
  profile: Array<[number, number]>,
  segments = 18,
  scaleX = 1.0,
  scaleZ = 1.0
): THREE.LatheGeometry {
  const pts = profile.map(([r, y]) => new THREE.Vector2(Math.max(0, r), y));
  const geo = new THREE.LatheGeometry(pts, segments);
  if (scaleX !== 1.0 || scaleZ !== 1.0) {
    geo.scale(scaleX, 1.0, scaleZ);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Creates an anatomically contoured shoe/boot footprint in XY (to be rotated onto XZ):
 * Heel at -heelLen, arch waist in middle, rounded forefoot ball & toe box at +toeLen.
 */
function createFootSoleShape(width: number, heelLen: number, toeLen: number): THREE.Shape {
  const hw = width * 0.5;
  const heelW = hw * 0.74;
  const archW = hw * 0.78;
  const ballW = hw * 1.0;
  const toeW = hw * 0.72;
  const s = new THREE.Shape();
  s.moveTo(0, -heelLen);
  s.bezierCurveTo(heelW * 0.85, -heelLen, heelW, -heelLen * 0.6, heelW * 0.96, -heelLen * 0.15);
  s.bezierCurveTo(archW * 0.92, toeLen * 0.14, ballW, toeLen * 0.36, ballW, toeLen * 0.62);
  s.bezierCurveTo(ballW, toeLen * 0.88, toeW * 0.82, toeLen, 0, toeLen);
  s.bezierCurveTo(-toeW * 0.82, toeLen, -ballW, toeLen * 0.88, -ballW, toeLen * 0.62);
  s.bezierCurveTo(-ballW, toeLen * 0.36, -archW * 0.92, toeLen * 0.14, -heelW * 0.96, -heelLen * 0.15);
  s.bezierCurveTo(-heelW, -heelLen * 0.6, -heelW * 0.85, -heelLen, 0, -heelLen);
  return s;
}

/** Extrudes an anatomical foot shape upward along +Y so bottom sits at y = 0 and toes point +Z. */
function createExtrudedFootPart(
  width: number,
  heelLen: number,
  toeLen: number,
  height: number,
  bevelSize: number,
  bevelThickness = bevelSize
): THREE.ExtrudeGeometry {
  const shape = createFootSoleShape(
    Math.max(0.01, width - bevelSize * 2),
    Math.max(0.01, heelLen - bevelSize),
    Math.max(0.01, toeLen - bevelSize)
  );
  const innerH = Math.max(0.002, height - bevelThickness * 2);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: innerH,
    bevelEnabled: true,
    bevelThickness,
    bevelSize,
    bevelSegments: 3,
    curveSegments: 12
  });
  // Rotate so shape +Y (toe) becomes +Z, and extrusion +Z becomes +Y (upward from y = 0)
  geo.rotateX(-Math.PI / 2);
  geo.rotateY(Math.PI);
  // After rotateX(-PI/2): (x, y_shape, z_ext) -> (x, z_ext, -y_shape).
  // After rotateY(PI):    -> (-x, z_ext, +y_shape). Since sole is X-symmetric, +Y_shape is +Z (toe)!
  geo.translate(0, bevelThickness, 0);
  geo.computeVertexNormals();
  return geo;
}

/** Creates a tapered diamond-cross-section pointed sword/dagger blade pointing along +Z from z=0 to z=length. */
function createPointedBladeGeometry(width: number, thickness: number, length: number): THREE.BufferGeometry {
  const hw0 = width * 0.5;
  const hw1 = width * 0.38;
  const ht0 = thickness * 0.5;
  const ht1 = thickness * 0.36;
  const zMid = length * 0.78;

  // 4-point diamond at base (0..3), 4-point diamond at taper shoulder (4..7), sharp tip (8), base center (9)
  const positions = new Float32Array([
    // Base ring (z = 0): right, top, left, bottom
    hw0, 0, 0,
    0, ht0, 0,
    -hw0, 0, 0,
    0, -ht0, 0,
    // Taper shoulder (z = zMid): right, top, left, bottom
    hw1, 0, zMid,
    0, ht1, zMid,
    -hw1, 0, zMid,
    0, -ht1, zMid,
    // Tip (z = length)
    0, 0, length,
    // Base cap center
    0, 0, 0
  ]);

  const indices = [
    // Shaft quads (outward winding)
    0, 4, 5, 0, 5, 1,
    1, 5, 6, 1, 6, 2,
    2, 6, 7, 2, 7, 3,
    3, 7, 4, 3, 4, 0,
    // Tip pyramid
    4, 8, 5,
    5, 8, 6,
    6, 8, 7,
    7, 8, 4,
    // Base cap
    9, 1, 0,
    9, 2, 1,
    9, 3, 2,
    9, 0, 3
  ];

  const indexed = new THREE.BufferGeometry();
  indexed.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  indexed.setIndex(indices);
  const nonIndexed = indexed.toNonIndexed();
  indexed.dispose();
  nonIndexed.computeVertexNormals();
  return nonIndexed;
}

/** Creates a beveled medieval heater/kite shield pointing downward in Y, facing +Z. */
function createHeaterShieldGeometry(w: number, h: number, depth: number): THREE.ExtrudeGeometry {
  const hw = w * 0.5;
  const hh = h * 0.5;
  const s = new THREE.Shape();
  s.moveTo(-hw * 0.92, hh);
  s.quadraticCurveTo(0, hh * 1.07, hw * 0.92, hh);
  s.quadraticCurveTo(hw, hh * 0.96, hw, hh * 0.62);
  s.bezierCurveTo(hw, -hh * 0.12, hw * 0.55, -hh * 0.72, 0, -hh);
  s.bezierCurveTo(-hw * 0.55, -hh * 0.72, -hw, -hh * 0.12, -hw, hh * 0.62);
  s.quadraticCurveTo(-hw, hh * 0.96, -hw * 0.92, hh);

  const bevel = Math.min(depth * 0.28, w * 0.035);
  const innerD = Math.max(0.004, depth - bevel * 2);
  const geo = new THREE.ExtrudeGeometry(s, {
    depth: innerD,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
    curveSegments: 12
  });
  geo.translate(0, 0, -innerD * 0.5);
  geo.computeVertexNormals();
  return geo;
}

/** Creates a curved crescent battle-axe head facing along X, depth along Z. */
function createAxeHeadGeometry(spanX: number, spanZ: number, thickness: number): THREE.ExtrudeGeometry {
  const hx = spanX * 0.5;
  const hz = spanZ * 0.5;
  const s = new THREE.Shape();
  s.moveTo(-hx, -hz);
  s.quadraticCurveTo(-hx * 0.4, -hz * 0.35, 0, -hz * 0.32);
  s.quadraticCurveTo(hx * 0.4, -hz * 0.35, hx, -hz);
  s.quadraticCurveTo(hx * 1.18, 0, hx, hz);
  s.quadraticCurveTo(hx * 0.4, hz * 0.35, 0, hz * 0.32);
  s.quadraticCurveTo(-hx * 0.4, hz * 0.35, -hx, hz);
  s.quadraticCurveTo(-hx * 1.18, 0, -hx, -hz);

  const bevel = Math.min(thickness * 0.32, 0.008);
  const innerD = Math.max(0.004, thickness - bevel * 2);
  const geo = new THREE.ExtrudeGeometry(s, {
    depth: innerD,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
    curveSegments: 10
  });
  geo.rotateX(Math.PI / 2);
  geo.translate(0, innerD * 0.5, 0);
  geo.computeVertexNormals();
  return geo;
}

export interface MeasuredBodyProfile {
  scale: number;
  shoulderSpan: number;
  torsoHeight: number;
  chestWidth: number;
  chestDepth: number;
  hipWidth: number;
  headHeight: number;
  headRadius: number;
  thighLen: number;
  shinLen: number;
  footLen: number;
  ankleHeight: number;
  foreArmLen: number;
}

export interface GearAnchorSet {
  head?: THREE.Object3D;
  chest?: THREE.Object3D;
  back?: THREE.Object3D;
  hips?: THREE.Object3D;
  shoulderL?: THREE.Object3D;
  shoulderR?: THREE.Object3D;
  wristL?: THREE.Object3D;
  wristR?: THREE.Object3D;
  handL?: THREE.Object3D;
  handR?: THREE.Object3D;
  thighL?: THREE.Object3D;
  thighR?: THREE.Object3D;
  kneeL?: THREE.Object3D;
  kneeR?: THREE.Object3D;
  ankleL?: THREE.Object3D;
  ankleR?: THREE.Object3D;
  bodyProfile?: MeasuredBodyProfile;
}

export interface BuiltGearRefs {
  groups: THREE.Group[];
  hitTrailMesh?: THREE.Mesh;
  bowString?: THREE.Line;
  arrow?: THREE.Object3D;
}

function resolveBodyProfile(anchors: GearAnchorSet, scale: number): MeasuredBodyProfile {
  if (anchors.bodyProfile) return anchors.bodyProfile;
  const shoulderSpan = 0.38 * scale;
  const headHeight = 0.215 * scale;
  return {
    scale,
    shoulderSpan,
    torsoHeight: 0.50 * scale,
    chestWidth: shoulderSpan * 0.88,
    chestDepth: shoulderSpan * 0.64,
    hipWidth: 0.33 * scale,
    headHeight,
    headRadius: headHeight * 0.50,
    thighLen: 0.41 * scale,
    shinLen: 0.40 * scale,
    footLen: 0.265 * scale,
    ankleHeight: 0.085 * scale,
    foreArmLen: 0.25 * scale
  };
}

/**
 * Builds and attaches all equipped armor, clothes, backpacks, gloves, belts, shoes,
 * and weapons onto either our procedural Humanoid rig OR an auto-fitted Tripo3D/GLB rig.
 * Renders contoured beveled fallback geometry synchronously and asynchronously hot-swaps
 * real Sculta-forged PBR GLBs from `/api/providers/sculta/gear/:slot/:item` when available.
 */
export function attachFullGearLoadout(
  anchors: GearAnchorSet,
  gear: GearSlots,
  style: StyleConfig,
  scale = 1.0,
  isExternalGlb = false
): BuiltGearRefs {
  const groups: THREE.Group[] = [];
  const refs: BuiltGearRefs = { groups };
  const body = resolveBodyProfile(anchors, scale);

  const primary = gear.primaryColor || '#2563eb';
  const accent = gear.accentColor || '#d97706';
  const metal = gear.metalColor || '#94a3b8';
  const leather = '#6b4226';
  const darkLeather = '#3f2414';
  const soleDark = '#1c1917';

  const register = (parent: THREE.Object3D | undefined, g: THREE.Group) => {
    if (!parent) return;
    g.userData.isGearGroup = true;
    parent.add(g);
    groups.push(g);
  };

  // ==========================================================================
  // 1. HEADGEAR (helm, hood, visor, wizard_hat, horned_helm, crown)
  // ==========================================================================
  if (gear.head !== 'none' && anchors.head) {
    const g = new THREE.Group();
    g.name = 'gear_head';
    const r = isExternalGlb ? body.headRadius * 1.12 : 0.125 * scale;
    const yOff = isExternalGlb ? 0.095 * scale : r * 0.96;

    let scultaBounds = { w: r * 2.5, h: r * 2.5, d: r * 2.6 };
    let scultaOffset: [number, number, number] = [0, yOff + r * 0.25, 0];
    let scultaAlignY: 'center' | 'bottom' | 'top' = 'center';

    if (gear.head === 'helm') {
      // Contoured sallet/knight helm dome with flared nape & brow rim
      const dome = gearMesh(
        createContouredLathe(
          [
            [r * 1.18, -r * 0.14],
            [r * 1.15, r * 0.12],
            [r * 1.14, r * 0.45],
            [r * 1.02, r * 0.82],
            [r * 0.72, r * 1.08],
            [r * 0.3, r * 1.2],
            [0.0, r * 1.23]
          ],
          18,
          0.95,
          1.06
        ),
        metal,
        style,
        { metalness: 0.86, roughness: 0.22 }
      );
      dome.position.y = yOff;

      const browRim = gearMesh(
        new THREE.TorusGeometry(r * 1.14, r * 0.065, 8, 20),
        accent,
        style,
        { metalness: 0.82, roughness: 0.24 }
      );
      browRim.rotation.x = Math.PI / 2;
      browRim.scale.set(0.95, 1.06, 1);
      browRim.position.y = yOff + r * 0.18;

      const visor = gearMesh(
        createBeveledPlate(r * 1.62, r * 0.46, r * 0.42, r * 0.14, r * 0.05),
        '#334155',
        style,
        { metalness: 0.82, roughness: 0.28 }
      );
      visor.position.set(0, yOff + r * 0.04, r * 0.92);

      const slit = gearMesh(
        createBeveledPlate(r * 1.18, r * 0.11, r * 0.08, r * 0.04, r * 0.015),
        '#09090b',
        style,
        { metalness: 0.2, roughness: 0.9 }
      );
      slit.position.set(0, yOff + r * 0.08, r * 1.12);

      const crest = gearMesh(
        createBeveledPlate(r * 0.18, r * 0.56, r * 1.52, r * 0.16, r * 0.04),
        accent,
        style,
        { metalness: 0.45, roughness: 0.42 }
      );
      crest.position.set(0, yOff + r * 1.18, -r * 0.06);

      g.add(dome, browRim, visor, slit, crest);
      scultaBounds = { w: r * 2.45, h: r * 2.75, d: r * 2.65 };
      scultaOffset = [0, yOff + r * 0.35, 0];
    } else if (gear.head === 'horned_helm') {
      const dome = gearMesh(
        createContouredLathe(
          [
            [r * 1.14, 0],
            [r * 1.15, r * 0.3],
            [r * 1.04, r * 0.72],
            [r * 0.74, r * 1.04],
            [r * 0.32, r * 1.16],
            [0.0, r * 1.2]
          ],
          18,
          0.96,
          1.04
        ),
        metal,
        style,
        { metalness: 0.84, roughness: 0.28 }
      );
      dome.position.y = yOff + r * 0.04;

      const band = gearMesh(
        new THREE.TorusGeometry(r * 1.14, r * 0.085, 8, 20),
        accent,
        style,
        { metalness: 0.78, roughness: 0.28 }
      );
      band.rotation.x = Math.PI / 2;
      band.scale.set(0.96, 1.04, 1);
      band.position.y = yOff + r * 0.12;

      const nasal = gearMesh(
        createBeveledPlate(r * 0.22, r * 0.62, r * 0.08, r * 0.05, r * 0.018),
        metal,
        style,
        { metalness: 0.86, roughness: 0.24 }
      );
      nasal.position.set(0, yOff - r * 0.1, r * 1.14);

      for (const s of [-1, 1]) {
        const curve = new THREE.QuadraticBezierCurve3(
          new THREE.Vector3(s * r * 1.02, yOff + r * 0.36, 0),
          new THREE.Vector3(s * r * 1.65, yOff + r * 0.56, r * 0.05),
          new THREE.Vector3(s * r * 1.48, yOff + r * 1.32, r * 0.18)
        );
        const hornTube = new THREE.TubeGeometry(curve, 12, r * 0.15, 8, false);
        // Taper horn radius smoothly along the curve
        const pos = hornTube.attributes.position;
        const p = new THREE.Vector3();
        for (let i = 0; i < pos.count; i++) {
          const ringIdx = Math.floor(i / 9);
          const t = ringIdx / 12;
          const centerPt = curve.getPoint(t);
          p.fromBufferAttribute(pos, i).sub(centerPt).multiplyScalar(1 - t * 0.86).add(centerPt);
          pos.setXYZ(i, p.x, p.y, p.z);
        }
        hornTube.computeVertexNormals();
        const horn = gearMesh(hornTube, '#e7e5e4', style, { roughness: 0.56, metalness: 0.06 });
        const collar = gearMesh(
          new THREE.TorusGeometry(r * 0.18, r * 0.045, 6, 12),
          accent,
          style,
          { metalness: 0.8, roughness: 0.28 }
        );
        collar.position.set(s * r * 1.04, yOff + r * 0.37, 0);
        collar.rotation.y = Math.PI / 2;
        g.add(horn, collar);
      }
      g.add(dome, band, nasal);
      scultaBounds = { w: r * 3.5, h: r * 2.5, d: r * 2.5 };
      scultaOffset = [0, yOff + r * 0.4, 0];
    } else if (gear.head === 'wizard_hat') {
      const hatLathe = gearMesh(
        createContouredLathe(
          [
            [r * 1.98, r * 0.62],
            [r * 2.04, r * 0.68],
            [r * 1.94, r * 0.74],
            [r * 1.24, r * 0.78],
            [r * 1.06, r * 0.92],
            [r * 0.92, r * 1.35],
            [r * 0.68, r * 1.88],
            [r * 0.4, r * 2.48],
            [r * 0.16, r * 3.0],
            [0.0, r * 3.22]
          ],
          20
        ),
        primary,
        style,
        { roughness: 0.82 }
      );
      hatLathe.position.set(0, yOff, -r * 0.04);
      hatLathe.rotation.x = -0.1;

      const sash = gearMesh(
        createContouredLathe(
          [
            [r * 1.12, r * 0.78],
            [r * 1.04, r * 1.04]
          ],
          18
        ),
        accent,
        style,
        { roughness: 0.48, metalness: 0.2 }
      );
      sash.position.copy(hatLathe.position);
      sash.rotation.copy(hatLathe.rotation);

      const buckle = gearMesh(
        createBeveledPlate(r * 0.42, r * 0.32, r * 0.08, r * 0.06, r * 0.02),
        metal,
        style,
        { metalness: 0.88, roughness: 0.2 }
      );
      buckle.position.set(0, yOff + r * 0.9, r * 1.04);

      g.add(hatLathe, sash, buckle);
      scultaBounds = { w: r * 4.0, h: r * 3.4, d: r * 4.0 };
      scultaOffset = [0, yOff + r * 1.5, -r * 0.05];
    } else if (gear.head === 'hood') {
      const cowl = gearMesh(
        createContouredLathe(
          [
            [r * 1.36, -r * 0.48],
            [r * 1.34, r * 0.06],
            [r * 1.28, r * 0.56],
            [r * 1.05, r * 1.04],
            [r * 0.52, r * 1.38],
            [0.0, r * 1.54]
          ],
          16,
          0.98,
          1.12
        ),
        primary,
        style,
        { roughness: 0.86 }
      );
      cowl.position.set(0, yOff + r * 0.02, -r * 0.14);
      cowl.rotation.x = -0.18;

      const trim = gearMesh(
        new THREE.TorusGeometry(r * 1.18, r * 0.08, 8, 18),
        accent,
        style,
        { roughness: 0.72 }
      );
      trim.position.set(0, yOff + r * 0.18, r * 0.52);
      trim.rotation.x = 0.25;
      g.add(cowl, trim);
      scultaBounds = { w: r * 2.6, h: r * 2.6, d: r * 2.8 };
      scultaOffset = [0, yOff + r * 0.25, -r * 0.1];
    } else if (gear.head === 'visor') {
      // Sleek wrap-around curved cyberpunk visor + glowing holographic lens
      const visorBand = gearMesh(
        new THREE.CylinderGeometry(r * 1.14, r * 1.12, r * 0.44, 18, 1, false, -0.95, 1.9),
        '#0f172a',
        style,
        { metalness: 0.76, roughness: 0.24 }
      );
      visorBand.position.set(0, yOff + r * 0.12, 0);

      const lens = gearMesh(
        new THREE.CylinderGeometry(r * 1.18, r * 1.16, r * 0.26, 18, 1, true, -0.86, 1.72),
        accent,
        style,
        { emissive: accent, emissiveIntensity: 1.05, roughness: 0.08, metalness: 0.2 }
      );
      lens.position.set(0, yOff + r * 0.12, 0);

      for (const s of [-1, 1]) {
        const pod = gearMesh(
          new THREE.CylinderGeometry(r * 0.24, r * 0.24, r * 0.14, 12),
          '#1e293b',
          style,
          { metalness: 0.78, roughness: 0.28 }
        );
        pod.rotation.z = Math.PI / 2;
        pod.position.set(s * r * 1.04, yOff + r * 0.12, r * 0.18);
        g.add(pod);
      }
      g.add(visorBand, lens);
      scultaBounds = { w: r * 2.25, h: r * 0.78, d: r * 1.75 };
      scultaOffset = [0, yOff + r * 0.12, r * 0.32];
    } else if (gear.head === 'crown') {
      const band = gearMesh(
        createContouredLathe(
          [
            [r * 0.92, r * 0.72],
            [r * 0.96, r * 0.86],
            [r * 1.02, r * 1.02],
            [r * 0.96, r * 1.04],
            [r * 0.88, r * 0.74]
          ],
          20
        ),
        '#f59e0b',
        style,
        { metalness: 0.92, roughness: 0.18 }
      );
      band.position.y = yOff;
      g.add(band);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const tip = gearMesh(
          new THREE.ConeGeometry(r * 0.13, r * 0.42, 4),
          '#fbbf24',
          style,
          { metalness: 0.92, roughness: 0.18 }
        );
        tip.position.set(Math.cos(a) * r * 0.97, yOff + r * 1.2, Math.sin(a) * r * 0.97);
        tip.rotation.y = -a;
        const gem = gearMesh(
          new THREE.OctahedronGeometry(r * 0.085, 0),
          accent,
          style,
          { emissive: accent, emissiveIntensity: 0.55, roughness: 0.12 }
        );
        gem.position.set(Math.cos(a) * r * 1.0, yOff + r * 0.88, Math.sin(a) * r * 1.0);
        g.add(tip, gem);
      }
      scultaBounds = { w: r * 2.1, h: r * 1.0, d: r * 2.1 };
      scultaOffset = [0, yOff + r * 0.95, 0];
    }

    let scultaFitMode: 'uniform' | 'fill' = 'uniform';
    if (isExternalGlb) {
      const hh = body.headHeight;
      if (gear.head === 'helm') {
        scultaAlignY = 'bottom';
        scultaFitMode = 'fill';
        scultaBounds = { w: r * 2.55, h: r * 2.55, d: r * 2.75 };
        scultaOffset = [0, -0.027 * scale, 0.008 * scale];
      } else if (gear.head === 'horned_helm') {
        scultaAlignY = 'bottom';
        scultaFitMode = 'fill';
        scultaBounds = { w: r * 3.15, h: r * 2.55, d: r * 2.85 };
        scultaOffset = [0, -0.015 * scale, -0.022 * scale];
      } else if (gear.head === 'crown') {
        scultaAlignY = 'bottom';
        scultaBounds = { w: hh * 1.16, h: hh * 0.56, d: hh * 1.18 };
        scultaOffset = [0, 0.13 * scale, 0.005 * scale];
      } else if (gear.head === 'wizard_hat') {
        scultaAlignY = 'bottom';
        scultaBounds = { w: hh * 2.32, h: hh * 1.82, d: hh * 2.32 };
        scultaOffset = [0, 0.078 * scale, -0.012 * scale];
      } else if (gear.head === 'visor') {
        scultaAlignY = 'center';
        scultaBounds = { w: hh * 1.24, h: hh * 0.40, d: hh * 0.98 };
        scultaOffset = [0, 0.095 * scale, 0.04 * scale];
      } else if (gear.head === 'hood') {
        scultaAlignY = 'bottom';
        scultaFitMode = 'fill';
        scultaBounds = { w: hh * 1.48, h: hh * 1.42, d: hh * 1.56 };
        scultaOffset = [0, -0.025 * scale, -0.012 * scale];
      }
    }

    register(anchors.head, g);
    tryMountScultaGear(g, 'head', gear.head, {
      primary,
      accent,
      metal,
      targetBounds: scultaBounds,
      offset: scultaOffset,
      alignY: scultaAlignY,
      fitMode: scultaFitMode,
      style
    });
  }

  // ==========================================================================
  // 2. SHOULDERS / PAULDRONS
  // ==========================================================================
  if (gear.shoulders !== 'none') {
    const shoulderScale = isExternalGlb ? THREE.MathUtils.clamp(body.shoulderSpan / (0.38 * scale), 0.88, 1.18) : 1.0;
    for (const [sign, side, anchor] of [
      [1, 'l', anchors.shoulderL],
      [-1, 'r', anchors.shoulderR]
    ] as const) {
      if (!anchor) continue;
      const g = new THREE.Group();
      g.name = side === 'l' ? 'gear_shoulder_l' : 'gear_shoulder_r';

      if (gear.shoulders === 'steel_pauldrons' || gear.shoulders === 'spiked_pauldrons') {
        const upperShell = gearMesh(
          new THREE.SphereGeometry(0.115 * scale * shoulderScale, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.56),
          metal,
          style,
          { metalness: 0.86, roughness: 0.22, materialHint: 'steel' }
        );
        upperShell.scale.set(1.06, 0.88, 1.08);
        upperShell.position.set(sign * 0.022 * scale, 0.042 * scale, 0);
        upperShell.rotation.z = -sign * 0.36;

        const lowerLame = gearMesh(
          new THREE.SphereGeometry(0.106 * scale * shoulderScale, 14, 8, 0, Math.PI * 2, Math.PI * 0.28, Math.PI * 0.34),
          metal,
          style,
          { metalness: 0.84, roughness: 0.25, materialHint: 'steel_dark' }
        );
        lowerLame.scale.set(1.04, 0.92, 1.06);
        lowerLame.position.set(sign * 0.036 * scale, 0.0 * scale, 0);
        lowerLame.rotation.z = -sign * 0.42;

        const rim = gearMesh(
          new THREE.TorusGeometry(0.112 * scale * shoulderScale, 0.011 * scale, 8, 18),
          accent,
          style,
          { metalness: 0.8, roughness: 0.24, materialHint: 'brass' }
        );
        rim.rotation.x = Math.PI / 2;
        rim.rotation.y = sign * 0.36;
        rim.position.set(sign * 0.024 * scale, 0.028 * scale, 0);
        g.add(upperShell, lowerLame, rim);

        if (gear.shoulders === 'spiked_pauldrons') {
          const collar = gearMesh(
            new THREE.CylinderGeometry(0.026 * scale, 0.034 * scale, 0.018 * scale, 10),
            accent,
            style,
            { metalness: 0.82, roughness: 0.26, materialHint: 'brass' }
          );
          collar.position.set(sign * 0.056 * scale, 0.098 * scale, 0);
          collar.rotation.z = -sign * 0.45;
          const spike = gearMesh(
            new THREE.ConeGeometry(0.021 * scale, 0.105 * scale, 8),
            metal,
            style,
            { metalness: 0.9, roughness: 0.18, materialHint: 'steel_bright' }
          );
          spike.position.set(sign * 0.082 * scale, 0.142 * scale, 0);
          spike.rotation.z = -sign * 0.45;
          g.add(collar, spike);
        }
      } else if (gear.shoulders === 'leather_mantle') {
        const pad = gearMesh(
          createContouredLathe(
            [
              [0.122 * scale * shoulderScale, -0.036 * scale],
              [0.116 * scale * shoulderScale, 0.0],
              [0.096 * scale * shoulderScale, 0.038 * scale],
              [0.052 * scale * shoulderScale, 0.058 * scale],
              [0.0, 0.062 * scale]
            ],
            16,
            1.02,
            1.1
          ),
          leather,
          style,
          { roughness: 0.82, metalness: 0.05, materialHint: 'leather' }
        );
        pad.position.set(sign * 0.018 * scale, 0.026 * scale, 0);
        pad.rotation.z = -sign * 0.32;
        const trim = gearMesh(
          new THREE.TorusGeometry(0.118 * scale * shoulderScale, 0.009 * scale, 6, 16),
          darkLeather,
          style,
          { roughness: 0.85, materialHint: 'leather_dark' }
        );
        trim.rotation.x = Math.PI / 2;
        trim.rotation.y = sign * 0.32;
        trim.position.set(sign * 0.026 * scale, -0.006 * scale, 0);
        g.add(pad, trim);
      } else if (gear.shoulders === 'cyber_pads') {
        const plate = gearMesh(
          createBeveledPlate(0.165 * scale * shoulderScale, 0.082 * scale, 0.165 * scale * shoulderScale, 0.024 * scale, 0.012 * scale),
          '#1e293b',
          style,
          { metalness: 0.72, roughness: 0.28, materialHint: 'composite' }
        );
        plate.position.set(sign * 0.028 * scale, 0.048 * scale, 0);
        plate.rotation.z = -sign * 0.28;
        const glow = gearMesh(
          createBeveledPlate(0.162 * scale * shoulderScale, 0.018 * scale, 0.082 * scale, 0.006 * scale, 0.003 * scale),
          accent,
          style,
          { emissive: accent, emissiveIntensity: 1.05, roughness: 0.15, materialHint: 'neon' }
        );
        glow.position.set(sign * 0.036 * scale, 0.064 * scale, 0.018 * scale);
        glow.rotation.z = -sign * 0.28;
        g.add(plate, glow);
      }

      register(anchor, g);
      tryMountScultaGear(g, 'shoulders', gear.shoulders, {
        primary,
        accent,
        metal,
        side,
        targetBounds: isExternalGlb
          ? {
              w: 0.24 * scale * shoulderScale,
              h: (gear.shoulders === 'spiked_pauldrons' ? 0.27 : 0.21) * scale * shoulderScale,
              d: 0.24 * scale * shoulderScale
            }
          : {
              w: 0.20 * scale,
              h: (gear.shoulders === 'spiked_pauldrons' ? 0.22 : 0.16) * scale,
              d: 0.20 * scale
            },
        offset: isExternalGlb ? [sign * 0.01 * scale, 0.035 * scale, 0] : [sign * 0.025 * scale, 0.03 * scale, 0],
        style
      });
    }
  }

  // ==========================================================================
  // 3. TORSO ARMOR & CLOTHING OVERLAY
  // ==========================================================================
  if (gear.torso !== 'none' && anchors.chest) {
    const g = new THREE.Group();
    g.name = 'gear_torso';
    const yBase = isExternalGlb ? 0 : 0.15 * scale;
    const expand = isExternalGlb ? 1.15 : 1.05;

    if (gear.torso === 'cuirass') {
      // Anatomically contoured elliptical steel breastplate with waist taper & gorget lip
      const breastplate = gearMesh(
        createContouredLathe(
          [
            [0.148 * scale * expand, -0.16 * scale],
            [0.132 * scale * expand, -0.11 * scale],
            [0.138 * scale * expand, -0.02 * scale],
            [0.162 * scale * expand, 0.08 * scale],
            [0.154 * scale * expand, 0.145 * scale],
            [0.116 * scale * expand, 0.172 * scale]
          ],
          20,
          1.08,
          0.86
        ),
        metal,
        style,
        { metalness: 0.88, roughness: 0.2 }
      );
      breastplate.position.y = yBase;

      const gorget = gearMesh(
        new THREE.TorusGeometry(0.118 * scale * expand, 0.016 * scale, 8, 18),
        accent,
        style,
        { metalness: 0.84, roughness: 0.22 }
      );
      gorget.rotation.x = Math.PI / 2;
      gorget.scale.set(1.06, 0.88, 1);
      gorget.position.y = yBase + 0.165 * scale;

      const emblem = gearMesh(
        createBeveledPlate(0.088 * scale, 0.11 * scale, 0.026 * scale, 0.016 * scale, 0.008 * scale),
        accent,
        style,
        { metalness: 0.88, roughness: 0.2 }
      );
      emblem.position.set(0, yBase + 0.055 * scale, 0.142 * scale * expand);
      emblem.rotation.z = Math.PI / 4;

      g.add(breastplate, gorget, emblem);
    } else if (gear.torso === 'ranger_coat') {
      const coat = gearMesh(
        createContouredLathe(
          [
            [0.172 * scale * expand, -0.2 * scale],
            [0.148 * scale * expand, -0.08 * scale],
            [0.156 * scale * expand, 0.07 * scale],
            [0.152 * scale * expand, 0.155 * scale],
            [0.122 * scale * expand, 0.178 * scale]
          ],
          18,
          1.06,
          0.88
        ),
        primary,
        style,
        { roughness: 0.84 }
      );
      coat.position.y = yBase;

      const collar = gearMesh(
        new THREE.TorusGeometry(0.126 * scale * expand, 0.024 * scale, 8, 18),
        leather,
        style,
        { roughness: 0.85 }
      );
      collar.rotation.x = Math.PI / 2;
      collar.scale.set(1.04, 0.9, 1);
      collar.position.y = yBase + 0.16 * scale;

      const strap = gearMesh(
        createBeveledPlate(0.044 * scale, 0.37 * scale, 0.305 * scale * expand, 0.012 * scale, 0.005 * scale),
        darkLeather,
        style,
        { roughness: 0.82 }
      );
      strap.position.y = yBase;
      strap.rotation.z = 0.42;

      const strapBuckle = gearMesh(
        createBeveledPlate(0.048 * scale, 0.042 * scale, 0.018 * scale, 0.006 * scale, 0.004 * scale),
        accent,
        style,
        { metalness: 0.85, roughness: 0.24 }
      );
      strapBuckle.position.set(-0.025 * scale, yBase + 0.04 * scale, 0.148 * scale * expand);
      strapBuckle.rotation.z = 0.42;

      g.add(coat, collar, strap, strapBuckle);
    } else if (gear.torso === 'mage_robe') {
      const robe = gearMesh(
        createContouredLathe(
          [
            [0.215 * scale * expand, -0.32 * scale],
            [0.172 * scale * expand, -0.14 * scale],
            [0.148 * scale * expand, 0.02 * scale],
            [0.158 * scale * expand, 0.13 * scale],
            [0.122 * scale * expand, 0.17 * scale]
          ],
          18,
          1.05,
          0.9
        ),
        primary,
        style,
        { roughness: 0.8 }
      );
      robe.position.y = yBase;

      const stole = gearMesh(
        createBeveledPlate(0.088 * scale, 0.47 * scale, 0.32 * scale * expand, 0.014 * scale, 0.006 * scale),
        accent,
        style,
        { roughness: 0.52, metalness: 0.18 }
      );
      stole.position.y = yBase - 0.075 * scale;

      const brooch = gearMesh(
        new THREE.OctahedronGeometry(0.032 * scale, 0),
        metal,
        style,
        { metalness: 0.9, roughness: 0.18 }
      );
      brooch.scale.set(1, 1.2, 0.45);
      brooch.position.set(0, yBase + 0.125 * scale, 0.145 * scale * expand);
      g.add(robe, stole, brooch);
    } else if (gear.torso === 'chainmail') {
      const hauberk = gearMesh(
        createContouredLathe(
          [
            [0.158 * scale * expand, -0.21 * scale],
            [0.142 * scale * expand, -0.06 * scale],
            [0.158 * scale * expand, 0.09 * scale],
            [0.146 * scale * expand, 0.155 * scale],
            [0.118 * scale * expand, 0.175 * scale]
          ],
          18,
          1.06,
          0.88
        ),
        '#64748b',
        style,
        { metalness: 0.76, roughness: 0.44 }
      );
      hauberk.position.y = yBase;

      const neckTrim = gearMesh(
        new THREE.TorusGeometry(0.118 * scale * expand, 0.015 * scale, 6, 16),
        darkLeather,
        style,
        { roughness: 0.82 }
      );
      neckTrim.rotation.x = Math.PI / 2;
      neckTrim.scale.set(1.05, 0.88, 1);
      neckTrim.position.y = yBase + 0.165 * scale;
      g.add(hauberk, neckTrim);
    } else if (gear.torso === 'exo_vest') {
      const frontPlate = gearMesh(
        createBeveledPlate(0.28 * scale * expand, 0.31 * scale, 0.065 * scale, 0.036 * scale, 0.014 * scale),
        '#1e293b',
        style,
        { metalness: 0.72, roughness: 0.3 }
      );
      frontPlate.position.set(0, yBase + 0.01 * scale, 0.11 * scale * expand);

      const backPlate = gearMesh(
        createBeveledPlate(0.26 * scale * expand, 0.3 * scale, 0.06 * scale, 0.034 * scale, 0.014 * scale),
        '#1e293b',
        style,
        { metalness: 0.72, roughness: 0.3 }
      );
      backPlate.position.set(0, yBase + 0.01 * scale, -0.11 * scale * expand);

      const cummerbund = gearMesh(
        createContouredLathe(
          [
            [0.146 * scale * expand, -0.14 * scale],
            [0.148 * scale * expand, 0.02 * scale]
          ],
          16,
          1.06,
          0.84
        ),
        '#0f172a',
        style,
        { metalness: 0.55, roughness: 0.42 }
      );
      cummerbund.position.y = yBase;

      const bezel = gearMesh(
        new THREE.TorusGeometry(0.048 * scale, 0.01 * scale, 8, 16),
        metal,
        style,
        { metalness: 0.88, roughness: 0.22 }
      );
      bezel.position.set(0, yBase + 0.04 * scale, 0.145 * scale * expand);

      const core = gearMesh(
        new THREE.CylinderGeometry(0.042 * scale, 0.042 * scale, 0.02 * scale, 16),
        accent,
        style,
        { emissive: accent, emissiveIntensity: 1.25, roughness: 0.12 }
      );
      core.rotation.x = Math.PI / 2;
      core.position.set(0, yBase + 0.04 * scale, 0.144 * scale * expand);

      g.add(frontPlate, backPlate, cummerbund, bezel, core);
    } else if (gear.torso === 'tunic') {
      const tunicBody = gearMesh(
        createContouredLathe(
          [
            [0.162 * scale * expand, -0.19 * scale],
            [0.142 * scale * expand, -0.08 * scale],
            [0.158 * scale * expand, 0.05 * scale],
            [0.146 * scale * expand, 0.155 * scale],
            [0.118 * scale * expand, 0.172 * scale]
          ],
          18,
          1.06,
          0.88
        ),
        primary,
        style,
        { roughness: 0.84, materialHint: 'cloth' }
      );
      tunicBody.position.y = yBase;
      const trim = gearMesh(
        new THREE.TorusGeometry(0.118 * scale * expand, 0.014 * scale, 8, 18),
        accent,
        style,
        { roughness: 0.62, metalness: 0.12, materialHint: 'accent_trim' }
      );
      trim.rotation.x = Math.PI / 2;
      trim.scale.set(1.06, 0.88, 1);
      trim.position.y = yBase + 0.165 * scale;
      g.add(tunicBody, trim);
    }

    if (g.children.length > 0) {
      register(anchors.chest, g);
      const isMageRobe = gear.torso === 'mage_robe';
      const isExoVest = gear.torso === 'exo_vest';
      const torsoBounds = isExternalGlb
        ? {
            w: Math.max((isMageRobe ? 0.50 : isExoVest ? 0.40 : 0.43) * scale, body.chestWidth * (isMageRobe ? 1.56 : isExoVest ? 1.26 : 1.34)),
            h: body.torsoHeight * (isMageRobe ? 1.32 : 1.15),
            d: Math.max((isMageRobe ? 0.52 : isExoVest ? 0.36 : 0.39) * scale, body.chestDepth * (isMageRobe ? 2.22 : isExoVest ? 1.50 : 1.68))
          }
        : {
            w: 0.44 * scale * expand,
            h: (isMageRobe ? 0.62 : 0.5) * scale,
            d: 0.36 * scale * expand
          };
      const torsoOffset: [number, number, number] = isExternalGlb
        ? [0, (isMageRobe ? -0.055 : -0.025) * scale, (isMageRobe ? 0.022 : isExoVest ? -0.008 : -0.016) * scale]
        : [0, yBase - (isMageRobe ? 0.11 : 0.06) * scale, 0.015 * scale];
      tryMountScultaGear(g, 'torso', gear.torso, {
        primary,
        accent,
        metal,
        targetBounds: torsoBounds,
        offset: torsoOffset,
        fitMode: isExternalGlb ? 'fill' : 'uniform',
        style
      });
    }
  }

  // ==========================================================================
  // 4. BACK SLOT (backpack, cape, quiver, jetpack, bedroll_pack)
  // ==========================================================================
  const effectiveBack = gear.back !== 'none' ? gear.back : gear.cape ? 'cape' : 'none';
  if (effectiveBack !== 'none' && anchors.back) {
    const g = new THREE.Group();
    g.name = 'gear_back';
    const zFlush = isExternalGlb ? -0.065 * scale : -0.1 * scale;

    let scultaBounds = { w: 0.32 * scale, h: 0.44 * scale, d: 0.22 * scale };
    let scultaOffset: [number, number, number] = [0, -0.02 * scale, zFlush];
    let scultaAlignY: 'center' | 'bottom' | 'top' = 'center';

    if (effectiveBack === 'backpack' || effectiveBack === 'bedroll_pack') {
      // Sculpted rounded pack body + contoured overhanging lid flap + rounded utility pocket + straps & buckles
      const body = gearMesh(
        createBeveledPlate(0.275 * scale, 0.345 * scale, 0.155 * scale, 0.048 * scale, 0.02 * scale, 0.022 * scale, 3),
        leather,
        style,
        { roughness: 0.84, metalness: 0.04 }
      );
      body.position.set(0, -0.055 * scale, zFlush);

      const flap = gearMesh(
        createBeveledPlate(0.285 * scale, 0.105 * scale, 0.17 * scale, 0.036 * scale, 0.016 * scale, 0.016 * scale, 3),
        darkLeather,
        style,
        { roughness: 0.82 }
      );
      flap.position.set(0, 0.095 * scale, zFlush - 0.005 * scale);

      const pocket = gearMesh(
        createBeveledPlate(0.185 * scale, 0.14 * scale, 0.068 * scale, 0.028 * scale, 0.012 * scale, 0.012 * scale, 2),
        darkLeather,
        style,
        { roughness: 0.85 }
      );
      pocket.position.set(0, -0.105 * scale, zFlush - 0.092 * scale);

      for (const sx of [-0.072, 0.072]) {
        const strap = gearMesh(
          createBeveledPlate(0.024 * scale, 0.24 * scale, 0.014 * scale, 0.004 * scale, 0.003 * scale),
          darkLeather,
          style,
          { roughness: 0.8 }
        );
        strap.position.set(sx * scale, 0.01 * scale, zFlush - 0.082 * scale);

        const buckle = gearMesh(
          createBeveledPlate(0.032 * scale, 0.038 * scale, 0.018 * scale, 0.006 * scale, 0.004 * scale),
          accent,
          style,
          { metalness: 0.86, roughness: 0.24 }
        );
        buckle.position.set(sx * scale, 0.032 * scale, zFlush - 0.088 * scale);
        g.add(strap, buckle);
      }

      // Contoured rolled sleeping mat with retaining leather rings
      const bedroll = gearMesh(
        createContouredLathe(
          [
            [0.01 * scale, -0.168 * scale],
            [0.052 * scale, -0.16 * scale],
            [0.056 * scale, -0.09 * scale],
            [0.054 * scale, 0.0],
            [0.056 * scale, 0.09 * scale],
            [0.052 * scale, 0.16 * scale],
            [0.01 * scale, 0.168 * scale]
          ],
          16
        ),
        primary,
        style,
        { roughness: 0.88 }
      );
      bedroll.rotation.z = Math.PI / 2;
      bedroll.position.set(0, 0.175 * scale, zFlush);

      for (const sx of [-0.08, 0.08]) {
        const ring = gearMesh(
          new THREE.TorusGeometry(0.056 * scale, 0.007 * scale, 6, 16),
          darkLeather,
          style,
          { roughness: 0.8 }
        );
        ring.rotation.y = Math.PI / 2;
        ring.position.set(sx * scale, 0.175 * scale, zFlush);
        g.add(ring);
      }
      g.add(body, flap, pocket, bedroll);
      scultaBounds = { w: 0.33 * scale, h: 0.46 * scale, d: 0.24 * scale };
      scultaOffset = [0, -0.01 * scale, zFlush - 0.01 * scale];
    } else if (effectiveBack === 'quiver') {
      const tube = gearMesh(
        createContouredLathe(
          [
            [0.01 * scale, -0.22 * scale],
            [0.04 * scale, -0.2 * scale],
            [0.048 * scale, 0.0],
            [0.058 * scale, 0.19 * scale],
            [0.064 * scale, 0.215 * scale],
            [0.052 * scale, 0.22 * scale]
          ],
          16,
          1.0,
          0.86
        ),
        leather,
        style,
        { roughness: 0.82 }
      );
      tube.position.set(0.08 * scale, 0.02 * scale, zFlush);
      tube.rotation.z = -0.32;

      const lip = gearMesh(
        new THREE.TorusGeometry(0.06 * scale, 0.01 * scale, 6, 16),
        darkLeather,
        style,
        { roughness: 0.78 }
      );
      lip.rotation.x = Math.PI / 2;
      lip.position.set(0.145 * scale, 0.21 * scale, zFlush);
      lip.rotation.y = 0.32;
      g.add(tube, lip);

      for (let i = -1; i <= 1; i++) {
        const shaft = gearMesh(
          new THREE.CylinderGeometry(0.005 * scale, 0.005 * scale, 0.16 * scale, 6),
          '#a16207',
          style,
          { roughness: 0.75 }
        );
        shaft.position.set((0.145 + i * 0.02) * scale, 0.24 * scale, zFlush + i * 0.012 * scale);
        shaft.rotation.z = -0.32;
        const fletch = gearMesh(
          new THREE.ConeGeometry(0.018 * scale, 0.075 * scale, 4),
          accent,
          style,
          { roughness: 0.65 }
        );
        fletch.position.set((0.165 + i * 0.02) * scale, 0.3 * scale, zFlush + i * 0.012 * scale);
        fletch.rotation.z = -0.32;
        g.add(shaft, fletch);
      }
      scultaBounds = { w: 0.25 * scale, h: 0.54 * scale, d: 0.16 * scale };
      scultaOffset = [0.07 * scale, 0.05 * scale, zFlush];
    } else if (effectiveBack === 'jetpack') {
      const chassis = gearMesh(
        createBeveledPlate(0.26 * scale, 0.31 * scale, 0.12 * scale, 0.036 * scale, 0.014 * scale),
        '#334155',
        style,
        { metalness: 0.8, roughness: 0.25 }
      );
      chassis.position.set(0, -0.02 * scale, zFlush);
      g.add(chassis);

      for (const sx of [-0.088, 0.088]) {
        const tank = gearMesh(
          createContouredLathe(
            [
              [0.038 * scale, -0.18 * scale],
              [0.052 * scale, -0.14 * scale],
              [0.054 * scale, 0.12 * scale],
              [0.044 * scale, 0.165 * scale],
              [0.018 * scale, 0.185 * scale],
              [0.0, 0.19 * scale]
            ],
            16
          ),
          metal,
          style,
          { metalness: 0.85, roughness: 0.2 }
        );
        tank.position.set(sx * scale, -0.02 * scale, zFlush - 0.035 * scale);

        const bell = gearMesh(
          createContouredLathe(
            [
              [0.048 * scale, -0.07 * scale],
              [0.034 * scale, -0.02 * scale],
              [0.028 * scale, 0.01 * scale]
            ],
            14
          ),
          '#1e293b',
          style,
          { metalness: 0.82, roughness: 0.3 }
        );
        bell.position.set(sx * scale, -0.2 * scale, zFlush - 0.035 * scale);

        const plume = gearMesh(
          new THREE.ConeGeometry(0.036 * scale, 0.095 * scale, 10),
          accent,
          style,
          { emissive: accent, emissiveIntensity: 1.35, roughness: 0.1 }
        );
        plume.rotation.x = Math.PI;
        plume.position.set(sx * scale, -0.275 * scale, zFlush - 0.035 * scale);
        g.add(tank, bell, plume);
      }
      scultaBounds = { w: 0.34 * scale, h: 0.46 * scale, d: 0.22 * scale };
      scultaOffset = [0, -0.04 * scale, zFlush - 0.02 * scale];
    } else if (effectiveBack === 'cape') {
      // Tapered sculpted cloth cape draping cleanly behind -Z from shoulder clasp without clipping
      const topHalfW = isExternalGlb ? Math.max(0.16 * scale, body.shoulderSpan * 0.48) : 0.18 * scale;
      const hemHalfW = topHalfW * 1.62;
      const capeShape = new THREE.Shape();
      capeShape.moveTo(-topHalfW, 0.0);
      capeShape.lineTo(topHalfW, 0.0);
      capeShape.quadraticCurveTo(topHalfW * 1.32, -0.45 * scale, hemHalfW, -0.92 * scale);
      capeShape.quadraticCurveTo(0, -0.97 * scale, -hemHalfW, -0.92 * scale);
      capeShape.quadraticCurveTo(-topHalfW * 1.32, -0.45 * scale, -topHalfW, 0.0);

      const capeGeo = new THREE.ExtrudeGeometry(capeShape, {
        depth: 0.014 * scale,
        bevelEnabled: true,
        bevelThickness: 0.004 * scale,
        bevelSize: 0.004 * scale,
        bevelSegments: 2,
        curveSegments: 12
      });
      capeGeo.translate(0, 0, -0.007 * scale);
      capeGeo.computeVertexNormals();

      const capeTopY = isExternalGlb ? 0.25 * scale : 0.08 * scale;
      const capeZ = isExternalGlb ? -0.105 * scale : zFlush - 0.01 * scale;

      const capeMesh = gearMesh(capeGeo, primary, style, { roughness: 0.86, materialHint: 'cape' });
      capeMesh.position.set(0, capeTopY, capeZ);
      // Slight backward flare (-Z) so the lower hem stays cleanly behind torso and legs
      capeMesh.rotation.x = 0.14;

      const claspBar = gearMesh(
        createBeveledPlate(topHalfW * 1.95, 0.032 * scale, 0.026 * scale, 0.008 * scale, 0.005 * scale),
        accent,
        style,
        { metalness: 0.86, roughness: 0.22, materialHint: 'brass' }
      );
      claspBar.position.set(0, capeTopY - 0.01 * scale, capeZ + 0.012 * scale);

      for (const sx of [-topHalfW * 0.84, topHalfW * 0.84]) {
        const medallion = gearMesh(
          new THREE.CylinderGeometry(0.024 * scale, 0.024 * scale, 0.016 * scale, 12),
          accent,
          style,
          { metalness: 0.88, roughness: 0.2, materialHint: 'brass' }
        );
        medallion.rotation.x = Math.PI / 2;
        medallion.position.set(sx, capeTopY - 0.01 * scale, capeZ + 0.022 * scale);
        g.add(medallion);
      }
      g.add(capeMesh, claspBar);
      scultaAlignY = 'top';
      scultaBounds = {
        w: isExternalGlb ? 0.58 * scale : 0.56 * scale,
        h: isExternalGlb ? 1.18 * scale : 0.96 * scale,
        d: isExternalGlb ? 0.28 * scale : 0.24 * scale
      };
      const isBulkyArmorTorso = gear.torso === 'cuirass' || gear.torso === 'exo_vest';
      scultaOffset = isExternalGlb
        ? [0, 0.25 * scale, (isBulkyArmorTorso ? -0.228 : gear.torso !== 'none' ? -0.148 : -0.155) * scale]
        : [0, 0.08 * scale, zFlush];
    }

    register(anchors.back, g);
    tryMountScultaGear(g, 'back', effectiveBack, {
      primary,
      accent,
      metal,
      targetBounds: scultaBounds,
      offset: scultaOffset,
      alignY: scultaAlignY,
      style
    });
  }

  // ==========================================================================
  // 5. BELT / WAIST
  // ==========================================================================
  if (gear.belt !== 'none' && anchors.hips) {
    const g = new THREE.Group();
    g.name = 'gear_belt';

    // Anatomically elliptical waist belt band
    const beltBand = gearMesh(
      createContouredLathe(
        [
          [0.144 * scale, -0.032 * scale],
          [0.148 * scale, 0.0],
          [0.142 * scale, 0.032 * scale]
        ],
        20,
        1.06,
        0.88
      ),
      darkLeather,
      style,
      { roughness: 0.78, metalness: 0.06 }
    );
    beltBand.position.y = 0.055 * scale;

    const buckleFrame = gearMesh(
      createBeveledPlate(0.072 * scale, 0.068 * scale, 0.026 * scale, 0.012 * scale, 0.006 * scale),
      accent,
      style,
      { metalness: 0.88, roughness: 0.2 }
    );
    buckleFrame.position.set(0, 0.055 * scale, 0.132 * scale);

    const buckleCore = gearMesh(
      createBeveledPlate(0.038 * scale, 0.038 * scale, 0.03 * scale, 0.006 * scale, 0.003 * scale),
      darkLeather,
      style,
      { roughness: 0.82 }
    );
    buckleCore.position.set(0, 0.055 * scale, 0.133 * scale);
    g.add(beltBand, buckleFrame, buckleCore);

    if (gear.belt === 'utility_belt' || gear.belt === 'ammo_belt') {
      const pouchCol = gear.belt === 'ammo_belt' ? '#334155' : leather;
      for (const sx of [-0.15, 0.15]) {
        const pouch = gearMesh(
          createBeveledPlate(0.052 * scale, 0.092 * scale, 0.08 * scale, 0.014 * scale, 0.007 * scale),
          pouchCol,
          style,
          { roughness: gear.belt === 'ammo_belt' ? 0.55 : 0.82, metalness: gear.belt === 'ammo_belt' ? 0.45 : 0.05 }
        );
        pouch.position.set(sx * scale, 0.042 * scale, 0.028 * scale);

        const flap = gearMesh(
          createBeveledPlate(0.056 * scale, 0.032 * scale, 0.084 * scale, 0.01 * scale, 0.005 * scale),
          darkLeather,
          style,
          { roughness: 0.8 }
        );
        flap.position.set(sx * scale, 0.078 * scale, 0.028 * scale);

        const clasp = gearMesh(
          new THREE.SphereGeometry(0.008 * scale, 8, 6),
          accent,
          style,
          { metalness: 0.88, roughness: 0.22 }
        );
        clasp.position.set((sx + Math.sign(sx) * 0.028) * scale, 0.068 * scale, 0.028 * scale);
        g.add(pouch, flap, clasp);
      }
    } else if (gear.belt === 'knight_belt') {
      for (const sx of [-0.115, 0.115]) {
        for (let lame = 0; lame < 2; lame++) {
          const tasset = gearMesh(
            createBeveledPlate(
              (0.112 - lame * 0.012) * scale,
              0.095 * scale,
              0.024 * scale,
              0.018 * scale,
              0.006 * scale
            ),
            metal,
            style,
            { metalness: 0.86, roughness: 0.22 }
          );
          tasset.position.set(sx * scale, (-0.012 - lame * 0.078) * scale, (0.112 - lame * 0.006) * scale);
          tasset.rotation.y = Math.sign(sx) * 0.28;
          tasset.rotation.x = -0.08;
          g.add(tasset);
        }
      }
    }

    register(anchors.hips, g);
    const isKnightBelt = gear.belt === 'knight_belt';
    const beltW = isExternalGlb
      ? Math.max(body.hipWidth * (isKnightBelt ? 1.24 : 1.12), body.chestWidth * (isKnightBelt ? 1.14 : 1.06))
      : 0.36 * scale;
    const beltD = isExternalGlb
      ? Math.max(body.chestDepth * (isKnightBelt ? 1.26 : 1.14), (isKnightBelt ? 0.285 : 0.25) * scale)
      : 0.31 * scale;
    tryMountScultaGear(g, 'belt', gear.belt, {
      primary,
      accent,
      metal,
      targetBounds: {
        w: beltW,
        h: (gear.belt === 'knight_belt' ? 0.27 : 0.13) * scale,
        d: beltD
      },
      offset: [0, (isExternalGlb ? (gear.belt === 'knight_belt' ? 0.0 : 0.02) : gear.belt === 'knight_belt' ? 0.01 : 0.055) * scale, 0],
      fitMode: isExternalGlb ? 'fill' : 'uniform',
      style
    });
  }

  // ==========================================================================
  // 6. GLOVES / GAUNTLETS — Sculpted Contoured Forearm Vambrace + Knuckle Shield
  // ==========================================================================
  if (gear.gloves !== 'none') {
    for (const [sign, side, anchor] of [
      [1, 'l', anchors.wristL],
      [-1, 'r', anchors.wristR]
    ] as const) {
      if (!anchor) continue;
      const g = new THREE.Group();
      g.name = `gear_gloves_${side}`;
      const isSteel = gear.gloves === 'steel_gauntlets';
      const isCyber = gear.gloves === 'cyber_gloves';
      const isMage = gear.gloves === 'mage_wraps';

      const mainCol = isSteel ? metal : isCyber ? '#1e293b' : isMage ? primary : leather;
      const trimCol = isSteel ? accent : isCyber ? '#0f172a' : isMage ? accent : darkLeather;
      const mainMatOpts = {
        metalness: isSteel ? 0.88 : isCyber ? 0.68 : 0.06,
        roughness: isSteel ? 0.22 : isCyber ? 0.32 : isMage ? 0.82 : 0.76
      };

      // (1) Contoured tapered LatheGeometry forearm vambrace (r ~ 0.042m wrist -> 0.052m forearm)
      const vambrace = gearMesh(
        createContouredLathe(
          [
            [0.041 * scale, -0.006 * scale],
            [0.042 * scale, 0.012 * scale],
            [0.046 * scale, 0.048 * scale],
            [0.05 * scale, 0.082 * scale],
            [0.052 * scale, 0.106 * scale],
            [0.047 * scale, 0.112 * scale]
          ],
          18,
          1.02,
          0.86
        ),
        mainCol,
        style,
        mainMatOpts
      );

      // (2) Sculpted flared cuff band at top of forearm vambrace
      const cuffBand = gearMesh(
        createContouredLathe(
          [
            [0.051 * scale, 0.092 * scale],
            [0.055 * scale, 0.104 * scale],
            [0.054 * scale, 0.118 * scale],
            [0.046 * scale, 0.118 * scale]
          ],
          18,
          1.03,
          0.88
        ),
        trimCol,
        style,
        {
          metalness: isSteel ? 0.82 : isCyber ? 0.6 : 0.08,
          roughness: isSteel ? 0.26 : 0.72
        }
      );

      // (3) Snug wrist cinch strap + small metallic clasp buckle
      const wristStrap = gearMesh(
        new THREE.TorusGeometry(0.0435 * scale, 0.0055 * scale, 8, 18),
        isSteel ? darkLeather : trimCol,
        style,
        { roughness: 0.75, metalness: isCyber ? 0.5 : 0.1 }
      );
      wristStrap.rotation.x = Math.PI / 2;
      wristStrap.scale.set(1.03, 0.88, 1);
      wristStrap.position.y = 0.014 * scale;

      const strapBuckle = gearMesh(
        createBeveledPlate(0.014 * scale, 0.018 * scale, 0.012 * scale, 0.003 * scale, 0.002 * scale),
        accent,
        style,
        { metalness: 0.88, roughness: 0.22 }
      );
      strapBuckle.position.set(sign * 0.045 * scale, 0.014 * scale, 0.006 * scale);

      // (4) Tapered contoured metacarpal hand shell (elliptical squash so it hugs palm/knuckles)
      const handShell = gearMesh(
        createContouredLathe(
          [
            [0.036 * scale, -0.068 * scale],
            [0.043 * scale, -0.048 * scale],
            [0.044 * scale, -0.02 * scale],
            [0.041 * scale, 0.002 * scale]
          ],
          16,
          1.0,
          0.66
        ),
        mainCol,
        style,
        mainMatOpts
      );

      // (5) Beveled dorsal knuckle guard shield protecting the back of the hand
      const knuckleShield = gearMesh(
        createBeveledPlate(0.022 * scale, 0.044 * scale, 0.056 * scale, 0.008 * scale, 0.004 * scale),
        isSteel ? metal : isCyber ? '#0f172a' : trimCol,
        style,
        {
          metalness: isSteel ? 0.9 : isCyber ? 0.75 : 0.15,
          roughness: isSteel ? 0.18 : isCyber ? 0.26 : 0.68
        }
      );
      knuckleShield.position.set(sign * 0.034 * scale, -0.042 * scale, 0.004 * scale);
      knuckleShield.rotation.z = -sign * 0.12;

      if (isExternalGlb) {
        g.add(vambrace, cuffBand, wristStrap, strapBuckle);
      } else {
        g.add(vambrace, cuffBand, wristStrap, strapBuckle, handShell, knuckleShield);
      }

      // Style-specific accents
      if (isCyber) {
        const energyStrip = gearMesh(
          createBeveledPlate(0.01 * scale, 0.088 * scale, 0.014 * scale, 0.003 * scale, 0.002 * scale),
          accent,
          style,
          { emissive: accent, emissiveIntensity: 1.15, roughness: 0.12 }
        );
        energyStrip.position.set(sign * 0.048 * scale, 0.052 * scale, 0.004 * scale);
        g.add(energyStrip);
        if (!isExternalGlb) {
          const knuckleGlow = gearMesh(
            createBeveledPlate(0.01 * scale, 0.014 * scale, 0.046 * scale, 0.003 * scale, 0.002 * scale),
            accent,
            style,
            { emissive: accent, emissiveIntensity: 1.1, roughness: 0.12 }
          );
          knuckleGlow.position.set(sign * 0.043 * scale, -0.05 * scale, 0.004 * scale);
          g.add(knuckleGlow);
        }
      } else if (isMage) {
        for (let w = 0; w < 3; w++) {
          const wrapBand = gearMesh(
            new THREE.TorusGeometry((0.043 + w * 0.0035) * scale, 0.005 * scale, 6, 16),
            accent,
            style,
            { emissive: accent, emissiveIntensity: 0.45, roughness: 0.5 }
          );
          wrapBand.rotation.x = Math.PI / 2 + 0.16;
          wrapBand.scale.set(1.03, 0.88, 1);
          wrapBand.position.y = (0.028 + w * 0.026) * scale;
          g.add(wrapBand);
        }
      } else if (isSteel) {
        const ridge = gearMesh(
          createBeveledPlate(0.012 * scale, 0.072 * scale, 0.016 * scale, 0.004 * scale, 0.002 * scale),
          accent,
          style,
          { metalness: 0.9, roughness: 0.18 }
        );
        ridge.position.set(sign * 0.049 * scale, 0.056 * scale, 0);
        g.add(ridge);
      }

      register(anchor, g);
      tryMountScultaGear(g, 'gloves', gear.gloves, {
        primary,
        accent,
        metal,
        side,
        targetBounds: isExternalGlb
          ? {
              w: 0.120 * scale,
              h: 0.196 * scale,
              d: 0.116 * scale
            }
          : {
              w: 0.11 * scale,
              h: 0.19 * scale,
              d: 0.105 * scale
            },
        offset: isExternalGlb ? [0, -0.004 * scale, 0] : [0, 0.02 * scale, 0],
        alignY: isExternalGlb ? 'bottom' : 'center',
        fitMode: isExternalGlb ? 'fill' : 'uniform',
        style
      });

      // Sculpted Armored Gauntlet / Glove Fist Hand Shell mounted directly on anchors.handL / handR
      // Takes over the bare hand mesh (masked underneath in externalGlb.ts) so curled armored fingers
      // wrap seamlessly around sword/axe/hammer/staff/rifle hilts with zero pinched skin artifacts!
      const handAnchor = side === 'l' ? anchors.handL : anchors.handR;
      const hasEnclosedHandArmor =
        isExternalGlb &&
        handAnchor &&
        (gear.gloves === 'steel_gauntlets' || gear.gloves === 'leather_gloves' || gear.gloves === 'cyber_gloves');
      if (hasEnclosedHandArmor && handAnchor) {
        const hg = new THREE.Group();
        hg.name = `gear_glove_hand_${side}`;
        const handSign = side === 'l' ? -1 : 1; // Right hand fingertips toward +X in meleeFistBasisQ; Left mirrored -X

        // Instant sculpted procedural fallback fist (replaced asynchronously by Sculta v9 watertight gauntlet hand GLB)
        const backPlate = gearMesh(
          createBeveledPlate(0.088 * scale, 0.022 * scale, 0.092 * scale, 0.012 * scale, 0.005 * scale),
          mainCol,
          style,
          mainMatOpts
        );
        backPlate.position.set(-handSign * 0.022 * scale, -0.026 * scale, 0);

        const knuckleRidge = gearMesh(
          createBeveledPlate(0.022 * scale, 0.016 * scale, 0.094 * scale, 0.006 * scale, 0.004 * scale),
          isCyber ? accent : trimCol,
          style,
          isCyber
            ? { emissive: accent, emissiveIntensity: 1.0, roughness: 0.15 }
            : { metalness: isSteel ? 0.88 : 0.12, roughness: isSteel ? 0.22 : 0.72 }
        );
        knuckleRidge.position.set(handSign * 0.018 * scale, -0.026 * scale, 0);

        // 4 curled armored finger lames wrapping around the weapon grip tunnel at (0,0,0) along Z
        for (let fi = 0; fi < 4; fi++) {
          const fz = (-0.033 + fi * 0.022) * scale;
          const fingerArc = gearMesh(
            new THREE.TorusGeometry(0.027 * scale, 0.0095 * scale, 8, 14, Math.PI * 1.45),
            mainCol,
            style,
            mainMatOpts
          );
          fingerArc.position.set(0, 0, fz);
          fingerArc.rotation.z = side === 'l' ? Math.PI * 0.35 : -Math.PI * 0.65;
          hg.add(fingerArc);
        }

        // Opposed sculpted armored thumb wrapping across index/middle fingers
        const thumbShell = gearMesh(
          createBeveledPlate(0.048 * scale, 0.018 * scale, 0.022 * scale, 0.006 * scale, 0.004 * scale),
          mainCol,
          style,
          mainMatOpts
        );
        thumbShell.position.set(-handSign * 0.012 * scale, 0.026 * scale, 0.024 * scale);
        thumbShell.rotation.z = handSign * 0.35;

        hg.add(backPlate, knuckleRidge, thumbShell);
        register(handAnchor, hg);

        tryMountScultaGear(hg, 'gloves', `${gear.gloves}_hand`, {
          primary,
          accent,
          metal,
          side,
          targetBounds: {
            w: 0.118 * scale,
            h: 0.088 * scale,
            d: 0.106 * scale
          },
          offset: [0, 0, 0],
          alignX: 'origin',
          alignY: 'origin',
          alignZ: 'origin',
          fitMode: 'uniform',
          style
        });
      }
    }
  }

  // ==========================================================================
  // 7. LEG ARMOR & CLOTHING (plate_greaves, leather_leggings, cargo_pants, trousers)
  //    Mounts BOTH shin armor/leggings on kneeL/R AND thigh cuisses/leggings on thighL/R!
  // ==========================================================================
  const isCompletelyUnarmored =
    gear.head === 'none' &&
    gear.shoulders === 'none' &&
    gear.torso === 'none' &&
    gear.back === 'none' &&
    !gear.cape &&
    gear.gloves === 'none' &&
    gear.belt === 'none' &&
    gear.footwear === 'barefoot' &&
    gear.mainHand === 'none' &&
    gear.offHand === 'none' &&
    gear.legs === 'trousers';

  if (!(isExternalGlb && isCompletelyUnarmored)) {
    const legRadScale = isExternalGlb ? THREE.MathUtils.clamp(body.hipWidth / (0.33 * scale), 0.94, 1.15) : 1.0;
    const shinH = isExternalGlb ? body.shinLen + 0.08 * scale : 0.36 * scale;
    const thighH = isExternalGlb ? body.thighLen * 1.08 : 0.38 * scale;

    // 360-degree contoured pelvis / under-pants breech enclosure on anchors.hips
    // Ensures grey base underwear and bare buttocks NEVER show on Male or Female GLBs!
    if (isExternalGlb && anchors.hips) {
      const pelvisGroup = new THREE.Group();
      pelvisGroup.name = 'gear_pelvis_breech';
      const isPlateLegs = gear.legs === 'plate_greaves';
      const isLeatherLegs = gear.legs === 'leather_leggings';
      const isCargoLegs = gear.legs === 'cargo_pants';

      const breechColor = isPlateLegs
        ? '#333b48'
        : isLeatherLegs
          ? darkLeather
          : isCargoLegs
            ? '#242f3f'
            : new THREE.Color(primary).multiplyScalar(0.76).getStyle();
      const breechMatOpts = isPlateLegs
        ? { metalness: 0.84, roughness: 0.36, materialHint: 'maille' }
        : isLeatherLegs
          ? { metalness: 0.04, roughness: 0.64, materialHint: 'leather_dark' }
          : { metalness: 0.03, roughness: 0.86, materialHint: 'cloth_dark' };

      const hipRx = Math.max(0.214 * scale, body.hipWidth * 0.65);
      const hipRz = Math.max(0.172 * scale, body.chestDepth * 0.74);
      const pelvisShell = gearMesh(
        createContouredLathe(
          [
            [0.045 * scale, -0.165 * scale],
            [0.145 * scale, -0.145 * scale],
            [0.192 * scale, -0.095 * scale],
            [0.200 * scale, -0.030 * scale],
            [0.188 * scale, 0.035 * scale],
            [0.174 * scale, 0.095 * scale]
          ],
          24,
          hipRx / (0.195 * scale),
          hipRz / (0.195 * scale)
        ),
        breechColor,
        style,
        breechMatOpts
      );
      pelvisShell.position.set(0, 0, -0.008 * scale);
      pelvisGroup.add(pelvisShell);
      register(anchors.hips, pelvisGroup);
    }

    if (gear.legs === 'plate_greaves') {
      // Shin greaves + articulated poleyn knee cops on kneeL/kneeR
      for (const [sign, side, anchor] of [
        [1, 'l', anchors.kneeL],
        [-1, 'r', anchors.kneeR]
      ] as const) {
        if (!anchor) continue;
        const g = new THREE.Group();
        g.name = `gear_legs_${side}`;

        const kneeCop = gearMesh(
          new THREE.SphereGeometry(0.082 * scale * legRadScale, 14, 10),
          metal,
          style,
          { metalness: 0.88, roughness: 0.22, materialHint: 'steel' }
        );
        kneeCop.scale.set(1.04, 1.08, 0.94);
        kneeCop.position.set(0, 0.005 * scale, 0.036 * scale);

        const kneeWing = gearMesh(
          createBeveledPlate(0.048 * scale, 0.056 * scale, 0.018 * scale, 0.012 * scale, 0.004 * scale),
          accent,
          style,
          { metalness: 0.88, roughness: 0.24, materialHint: 'brass' }
        );
        kneeWing.position.set(sign * 0.068 * scale * legRadScale, 0.005 * scale, 0.012 * scale);
        kneeWing.rotation.y = sign * 0.65;

        const shinGuard = gearMesh(
          createContouredLathe(
            [
              [0.074 * scale * legRadScale, -shinH * 0.86],
              [0.082 * scale * legRadScale, -shinH * 0.56],
              [0.092 * scale * legRadScale, -shinH * 0.24],
              [0.088 * scale * legRadScale, 0.02 * scale]
            ],
            18,
            0.98,
            1.14
          ),
          metal,
          style,
          { metalness: 0.88, roughness: 0.24, materialHint: 'steel' }
        );
        shinGuard.position.z = -0.014 * scale;
        g.add(kneeCop, kneeWing, shinGuard);
        register(anchor, g);

        tryMountScultaGear(g, 'legs', 'plate_greaves', {
          primary,
          accent,
          metal,
          side,
          targetBounds: isExternalGlb
            ? {
                w: 0.195 * scale,
                h: shinH,
                d: 0.228 * scale
              }
            : {
                w: 0.145 * scale,
                h: shinH,
                d: 0.155 * scale
              },
          offset: isExternalGlb ? [0, 0.055 * scale, -0.016 * scale] : [0, 0.04 * scale, 0],
          alignY: 'top',
          fitMode: isExternalGlb ? 'fill' : 'uniform',
          style
        });
      }

      // Thigh plate cuisses on thighL/thighR so Knight Paladin has zero bare thigh gaps!
      for (const [sign, side, anchor] of [
        [1, 'l', anchors.thighL],
        [-1, 'r', anchors.thighR]
      ] as const) {
        if (!anchor) continue;
        const g = new THREE.Group();
        g.name = `gear_thigh_${side}`;

        const cuisse = gearMesh(
          createContouredLathe(
            [
              [0.094 * scale * legRadScale, -thighH * 0.94],
              [0.106 * scale * legRadScale, -thighH * 0.62],
              [0.118 * scale * legRadScale, -thighH * 0.28],
              [0.124 * scale * legRadScale, 0.02 * scale]
            ],
            18,
            0.98,
            1.08
          ),
          metal,
          style,
          { metalness: 0.88, roughness: 0.24, materialHint: 'steel' }
        );
        cuisse.position.z = 0.004 * scale;

        const upperRim = gearMesh(
          new THREE.TorusGeometry(0.118 * scale * legRadScale, 0.008 * scale, 8, 18),
          accent,
          style,
          { metalness: 0.88, roughness: 0.24, materialHint: 'brass' }
        );
        upperRim.rotation.x = Math.PI / 2;
        upperRim.scale.set(0.98, 1.08, 1);
        upperRim.position.set(0, -0.02 * scale, 0.004 * scale);

        const lowerRim = gearMesh(
          new THREE.TorusGeometry(0.096 * scale * legRadScale, 0.007 * scale, 8, 18),
          accent,
          style,
          { metalness: 0.88, roughness: 0.24, materialHint: 'brass' }
        );
        lowerRim.rotation.x = Math.PI / 2;
        lowerRim.scale.set(0.98, 1.08, 1);
        lowerRim.position.set(0, -thighH * 0.90, 0.004 * scale);

        const fluteRidge = gearMesh(
          createBeveledPlate(0.020 * scale, thighH * 0.72, 0.024 * scale, 0.005 * scale, 0.003 * scale),
          metal,
          style,
          { metalness: 0.92, roughness: 0.20, materialHint: 'steel_bright' }
        );
        fluteRidge.position.set(sign * 0.015 * scale, -thighH * 0.48, 0.112 * scale * legRadScale);

        g.add(cuisse, upperRim, lowerRim, fluteRidge);
        register(anchor, g);

        tryMountScultaGear(g, 'legs', 'plate_cuisses', {
          primary,
          accent,
          metal,
          side,
          targetBounds: isExternalGlb
            ? {
                w: 0.242 * scale,
                h: thighH * 0.92,
                d: 0.260 * scale
              }
            : {
                w: 0.175 * scale,
                h: thighH,
                d: 0.185 * scale
              },
          offset: isExternalGlb ? [0, -0.018 * scale, 0.002 * scale] : [0, 0.02 * scale, 0],
          alignY: 'top',
          fitMode: isExternalGlb ? 'fill' : 'uniform',
          style
        });
      }
    } else if (isExternalGlb && (gear.legs === 'leather_leggings' || gear.legs === 'cargo_pants' || gear.legs === 'trousers')) {
      const isLeather = gear.legs === 'leather_leggings';
      const isCargo = gear.legs === 'cargo_pants';
      const legCol = isLeather ? leather : isCargo ? '#334155' : primary;
      const trimCol = isLeather ? darkLeather : isCargo ? '#1e293b' : accent;
      const matHint = isLeather ? 'leather' : 'cloth';
      const matOpts = {
        metalness: isLeather ? 0.04 : 0.03,
        roughness: isLeather ? 0.64 : 0.86,
        materialHint: matHint
      };

      // Shin sleeve + optional knee pad on kneeL/kneeR
      for (const [sign, side, anchor] of [
        [1, 'l', anchors.kneeL],
        [-1, 'r', anchors.kneeR]
      ] as const) {
        if (!anchor) continue;
        const g = new THREE.Group();
        g.name = `gear_legs_${side}`;

        const shinSleeve = gearMesh(
          createContouredLathe(
            [
              [0.074 * scale * legRadScale, -shinH * 0.86],
              [0.082 * scale * legRadScale, -shinH * 0.54],
              [0.092 * scale * legRadScale, -shinH * 0.22],
              [0.088 * scale * legRadScale, 0.03 * scale]
            ],
            18,
            0.98,
            1.16
          ),
          legCol,
          style,
          matOpts
        );
        shinSleeve.position.z = -0.014 * scale;
        g.add(shinSleeve);

        if (isLeather || isCargo) {
          const kneePad = gearMesh(
            createBeveledPlate(0.104 * scale * legRadScale, 0.105 * scale, 0.036 * scale, 0.022 * scale, 0.008 * scale),
            trimCol,
            style,
            { roughness: isCargo ? 0.52 : 0.66, metalness: isCargo ? 0.35 : 0.05, materialHint: isCargo ? 'composite' : 'leather_dark' }
          );
          kneePad.position.set(0, 0.005 * scale, 0.072 * scale * legRadScale);
          const calfStrap = gearMesh(
            new THREE.TorusGeometry(0.086 * scale * legRadScale, 0.0065 * scale, 6, 16),
            trimCol,
            style,
            { roughness: 0.66, materialHint: 'leather_dark' }
          );
          calfStrap.rotation.x = Math.PI / 2;
          calfStrap.scale.set(0.98, 1.16, 1);
          calfStrap.position.set(0, -shinH * 0.32, -0.014 * scale);
          g.add(kneePad, calfStrap);
          if (isLeather) {
            const buckle = gearMesh(
              createBeveledPlate(0.016 * scale, 0.02 * scale, 0.014 * scale, 0.004 * scale, 0.002 * scale),
              accent,
              style,
              { metalness: 0.88, roughness: 0.24, materialHint: 'brass' }
            );
            buckle.position.set(sign * 0.086 * scale * legRadScale, -shinH * 0.32, -0.010 * scale);
            g.add(buckle);
          }
        }
        register(anchor, g);

        tryMountScultaGear(g, 'legs', gear.legs, {
          primary,
          accent,
          metal,
          side,
          targetBounds: {
            w: 0.195 * scale,
            h: shinH,
            d: 0.228 * scale
          },
          offset: [0, 0.055 * scale, -0.016 * scale],
          alignY: 'top',
          fitMode: 'fill',
          style
        });
      }

      // Thigh sleeve + cargo pockets / leather straps on thighL/thighR
      for (const [sign, side, anchor] of [
        [1, 'l', anchors.thighL],
        [-1, 'r', anchors.thighR]
      ] as const) {
        if (!anchor) continue;
        const g = new THREE.Group();
        g.name = `gear_thigh_${side}`;

        const thighSleeve = gearMesh(
          createContouredLathe(
            [
              [0.095 * scale * legRadScale, -thighH * 0.94],
              [0.106 * scale * legRadScale, -thighH * 0.58],
              [0.118 * scale * legRadScale, -thighH * 0.24],
              [0.125 * scale * legRadScale, 0.03 * scale]
            ],
            18,
            0.98,
            1.10
          ),
          legCol,
          style,
          matOpts
        );
        thighSleeve.position.z = 0.004 * scale;
        g.add(thighSleeve);

        if (isCargo) {
          const pocket = gearMesh(
            createBeveledPlate(0.036 * scale, 0.13 * scale, 0.105 * scale, 0.012 * scale, 0.005 * scale),
            trimCol,
            style,
            { roughness: 0.86, materialHint: 'cloth_dark' }
          );
          pocket.position.set(sign * 0.112 * scale * legRadScale, -thighH * 0.44, 0.006 * scale);
          const flap = gearMesh(
            createBeveledPlate(0.040 * scale, 0.036 * scale, 0.108 * scale, 0.008 * scale, 0.004 * scale),
            primary,
            style,
            { roughness: 0.84, materialHint: 'cloth' }
          );
          flap.position.set(sign * 0.114 * scale * legRadScale, -thighH * 0.30, 0.006 * scale);
          g.add(pocket, flap);
        } else if (isLeather) {
          const thighStrap = gearMesh(
            new THREE.TorusGeometry(0.110 * scale * legRadScale, 0.0075 * scale, 6, 16),
            darkLeather,
            style,
            { roughness: 0.66, materialHint: 'leather_dark' }
          );
          thighStrap.rotation.x = Math.PI / 2;
          thighStrap.scale.set(0.98, 1.10, 1);
          thighStrap.position.set(0, -thighH * 0.42, 0.004 * scale);
          g.add(thighStrap);
        }

        register(anchor, g);
      }
    }
  }

  // ==========================================================================
  // 8. FOOTWEAR — Anatomically Contoured Multi-Part Sculpted Boots (Grounded at Y=0)
  // ==========================================================================
  if (gear.footwear !== 'barefoot') {
    for (const [sign, side, anchor] of [
      [1, 'l', anchors.ankleL],
      [-1, 'r', anchors.ankleR]
    ] as const) {
      if (!anchor) continue;
      const g = new THREE.Group();
      g.name = `gear_shoe_${side}`;
      const isSteel = gear.footwear === 'sabatons';
      const isCyber = gear.footwear === 'cyber_boots';
      const isFur = gear.footwear === 'fur_boots';

      const upperCol = isSteel ? metal : isCyber ? '#0f172a' : leather;
      const upperMatOpts = {
        metalness: isSteel ? 0.88 : isCyber ? 0.62 : 0.04,
        roughness: isSteel ? 0.24 : isCyber ? 0.34 : 0.64,
        materialHint: isSteel ? 'steel' : isCyber ? 'composite' : 'leather'
      };

      // Sole bottom rests at y = -body.ankleHeight on external GLB (aligned to Y = 0.000 on BOTH Male 0.085m & Female 0.131m!)
      const soleBottomY = isExternalGlb ? -body.ankleHeight : -0.062 * scale;
      const bootWidth = isExternalGlb ? 0.136 * scale : 0.104 * scale;
      const heelLen = isExternalGlb ? 0.078 * scale : 0.060 * scale;
      const toeLen = isExternalGlb ? Math.max(0.245 * scale, body.footLen * 1.15 - heelLen) : 0.168 * scale;
      const shaftTopY = isExternalGlb ? 0.165 * scale : 0.122 * scale;
      const shaftBotY = soleBottomY + 0.048 * scale;

      // (1) ExtrudeGeometry contoured anatomical foot sole & tread
      const sole = gearMesh(
        createExtrudedFootPart(bootWidth * 1.04, heelLen, toeLen, 0.018 * scale, 0.004 * scale, 0.003 * scale),
        isSteel ? '#334155' : soleDark,
        style,
        { metalness: isSteel ? 0.65 : 0.08, roughness: isSteel ? 0.42 : 0.88, materialHint: isSteel ? 'steel_dark' : 'sole' }
      );
      sole.position.set(0, soleBottomY, 0);

      // Distinct raised heel lug under rear sole
      const heelLug = gearMesh(
        createBeveledPlate(bootWidth * 0.72, 0.012 * scale, 0.064 * scale, 0.014 * scale, 0.003 * scale),
        soleDark,
        style,
        { roughness: 0.9, materialHint: 'sole' }
      );
      heelLug.position.set(0, soleBottomY + 0.006 * scale, -0.032 * scale);

      // (2) Tapered contoured foot vamp (smoothly inset above sole)
      const vamp = gearMesh(
        createExtrudedFootPart(bootWidth * 0.96, heelLen * 0.94, toeLen * 0.92, 0.052 * scale, 0.009 * scale, 0.008 * scale),
        upperCol,
        style,
        upperMatOpts
      );
      vamp.position.set(0, soleBottomY + 0.014 * scale, 0);

      // (3) Beveled arched toe cap
      const toeCap = gearMesh(
        new THREE.SphereGeometry(0.056 * scale, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.56),
        isSteel ? metal : isCyber ? '#1e293b' : darkLeather,
        style,
        {
          metalness: isSteel ? 0.9 : isCyber ? 0.68 : 0.05,
          roughness: isSteel ? 0.22 : isCyber ? 0.28 : 0.64,
          materialHint: isSteel ? 'steel_bright' : isCyber ? 'titanium' : 'leather_dark'
        }
      );
      toeCap.scale.set(1.08, 0.86, 1.44);
      toeCap.position.set(0, soleBottomY + 0.016 * scale, toeLen * 0.62);

      // Sculpted sloped instep / tongue bridge joining ankle shaft to vamp
      const instep = gearMesh(
        createBeveledPlate(0.072 * scale, 0.082 * scale, 0.034 * scale, 0.016 * scale, 0.006 * scale),
        upperCol,
        style,
        upperMatOpts
      );
      instep.position.set(0, soleBottomY + 0.076 * scale, 0.054 * scale);
      instep.rotation.x = -0.68;

      // (4) Sculpted heel counter reinforcing the Achilles cup
      const heelCounter = gearMesh(
        createContouredLathe(
          [
            [0.056 * scale, 0.0],
            [0.060 * scale, 0.026 * scale],
            [0.057 * scale, 0.062 * scale],
            [0.052 * scale, 0.078 * scale]
          ],
          14,
          0.96,
          1.12
        ),
        isSteel ? metal : darkLeather,
        style,
        { metalness: isSteel ? 0.86 : 0.05, roughness: isSteel ? 0.26 : 0.66, materialHint: isSteel ? 'steel_dark' : 'leather_dark' }
      );
      heelCounter.position.set(0, soleBottomY + 0.014 * scale, -0.016 * scale);

      // (5) Contoured LatheGeometry ankle/calf shaft (stretches cleanly from sole vamp up to mid-calf)
      const shaftMidY = (shaftBotY + shaftTopY) * 0.5;
      const shaft = gearMesh(
        createContouredLathe(
          [
            [0.062 * scale, shaftBotY],
            [0.060 * scale, shaftBotY + (shaftMidY - shaftBotY) * 0.55],
            [0.066 * scale, shaftMidY + (shaftTopY - shaftMidY) * 0.25],
            [0.072 * scale, shaftTopY - 0.006 * scale],
            [0.066 * scale, shaftTopY]
          ],
          18,
          0.95,
          1.08
        ),
        upperCol,
        style,
        upperMatOpts
      );
      shaft.position.set(0, 0, -0.004 * scale);

      // Top cuff collar (fur trim, cyber neon ring, armored rim, or folded leather cuff)
      const cuffCol = isFur ? '#e7e5e4' : isCyber ? accent : isSteel ? accent : darkLeather;
      const cuffProfile: Array<[number, number]> = isFur
        ? [
            [0.068 * scale, shaftTopY - 0.028 * scale],
            [0.080 * scale, shaftTopY - 0.010 * scale],
            [0.078 * scale, shaftTopY + 0.014 * scale],
            [0.066 * scale, shaftTopY + 0.022 * scale]
          ]
        : [
            [0.068 * scale, shaftTopY - 0.020 * scale],
            [0.074 * scale, shaftTopY - 0.008 * scale],
            [0.073 * scale, shaftTopY + 0.008 * scale],
            [0.065 * scale, shaftTopY + 0.010 * scale]
          ];
      const cuff = gearMesh(
        createContouredLathe(cuffProfile, 18, 0.96, 1.08),
        cuffCol,
        style,
        {
          metalness: isSteel ? 0.88 : isCyber ? 0.45 : 0.04,
          roughness: isFur ? 0.96 : isSteel ? 0.24 : isCyber ? 0.2 : 0.66,
          emissive: isCyber ? accent : undefined,
          emissiveIntensity: isCyber ? 0.85 : 0,
          materialHint: isFur ? 'fur' : isCyber ? 'neon' : isSteel ? 'brass' : 'leather_dark'
        }
      );
      cuff.position.set(0, 0, -0.004 * scale);

      // (6) Metallic ankle strap + lateral buckle
      const ankleStrap = gearMesh(
        new THREE.TorusGeometry(0.062 * scale, 0.0065 * scale, 8, 18),
        isSteel ? darkLeather : isCyber ? '#1e293b' : darkLeather,
        style,
        { roughness: 0.66, metalness: isCyber ? 0.5 : 0.08, materialHint: isCyber ? 'composite' : 'leather_dark' }
      );
      ankleStrap.rotation.x = Math.PI / 2;
      ankleStrap.scale.set(0.96, 1.10, 1);
      ankleStrap.position.set(0, 0.024 * scale, -0.002 * scale);

      const ankleBuckle = gearMesh(
        createBeveledPlate(0.014 * scale, 0.024 * scale, 0.026 * scale, 0.004 * scale, 0.002 * scale),
        accent,
        style,
        { metalness: 0.9, roughness: 0.22, materialHint: 'brass' }
      );
      ankleBuckle.position.set(sign * 0.060 * scale, 0.024 * scale, 0.006 * scale);

      g.add(sole, heelLug, vamp, toeCap, instep, heelCounter, shaft, cuff, ankleStrap, ankleBuckle);

      if (isCyber) {
        const soleGlow = gearMesh(
          createBeveledPlate(bootWidth * 0.98, 0.008 * scale, 0.145 * scale, 0.016 * scale, 0.002 * scale),
          accent,
          style,
          { emissive: accent, emissiveIntensity: 1.05, roughness: 0.15, materialHint: 'neon' }
        );
        soleGlow.position.set(0, soleBottomY + 0.015 * scale, 0.042 * scale);
        g.add(soleGlow);
      } else if (isSteel) {
        for (let i = 0; i < 2; i++) {
          const lame = gearMesh(
            createBeveledPlate((0.104 - i * 0.008) * scale, 0.014 * scale, 0.036 * scale, 0.006 * scale, 0.003 * scale),
            metal,
            style,
            { metalness: 0.9, roughness: 0.20, materialHint: 'steel_bright' }
          );
          lame.position.set(0, soleBottomY + (0.052 - i * 0.01) * scale, (0.062 + i * 0.038) * scale);
          lame.rotation.x = 0.22;
          g.add(lame);
        }
      }

      register(anchor, g);
      tryMountScultaGear(g, 'footwear', gear.footwear, {
        primary,
        accent,
        metal,
        side,
        targetBounds: isExternalGlb
          ? {
              w: 0.154 * scale,
              h: body.ankleHeight + (isSteel ? 0.048 : 0.084) * scale,
              d: Math.max(0.33 * scale, body.footLen * 1.22)
            }
          : { w: 0.135 * scale, h: (isSteel ? 0.145 : 0.185) * scale, d: 0.3 * scale },
        offset: isExternalGlb ? [0, soleBottomY, 0.006 * scale] : [0, soleBottomY, 0.075 * scale],
        alignY: 'bottom',
        alignZ: isExternalGlb ? 'origin' : 'center',
        fitMode: isExternalGlb ? 'fill' : 'uniform',
        style
      });
    }
  }

  // ==========================================================================
  // 9. MAIN HAND WEAPONS
  // ==========================================================================
  if (gear.mainHand !== 'none' && anchors.handR) {
    const g = new THREE.Group();
    g.name = 'gear_main_hand';

    let scultaTargetGroup = g;
    let scultaBounds = { w: 0.22 * scale, h: 0.14 * scale, d: 1.05 * scale };
    let scultaOffset: [number, number, number] = [0, 0, 0.45 * scale];
    let preserveChildren: THREE.Object3D[] | undefined;

    if (gear.mainHand === 'sword' || gear.mainHand === 'greatsword' || gear.mainHand === 'dagger') {
      const isGreat = gear.mainHand === 'greatsword';
      const isDag = gear.mainHand === 'dagger';
      const bladeLen = (isGreat ? 1.25 : isDag ? 0.36 : 0.85) * scale;
      const gripLen = (isGreat ? 0.28 : isDag ? 0.14 : 0.2) * scale;
      const guardZ = gripLen * 0.52;

      // Sculpted pommel + tapered wrapped grip
      const grip = gearMesh(
        createContouredLathe(
          [
            [0.014 * scale, -gripLen * 0.5],
            [0.017 * scale, 0],
            [0.015 * scale, gripLen * 0.5]
          ],
          12
        ),
        darkLeather,
        style,
        { roughness: 0.82 }
      );
      grip.rotation.x = Math.PI / 2;

      const pommel = gearMesh(
        new THREE.OctahedronGeometry((isGreat ? 0.032 : isDag ? 0.02 : 0.026) * scale, 1),
        accent,
        style,
        { metalness: 0.88, roughness: 0.2 }
      );
      pommel.position.z = -gripLen * 0.58;

      const guardW = (isGreat ? 0.29 : isDag ? 0.11 : 0.19) * scale;
      const guard = gearMesh(
        createBeveledPlate(guardW, 0.032 * scale, 0.036 * scale, 0.012 * scale, 0.006 * scale),
        accent,
        style,
        { metalness: 0.86, roughness: 0.22 }
      );
      guard.position.z = guardZ;

      // True tapered diamond-cross-section pointed steel blade
      const bladeW = (isGreat ? 0.082 : isDag ? 0.036 : 0.056) * scale;
      const bladeT = (isGreat ? 0.022 : isDag ? 0.012 : 0.016) * scale;
      const blade = gearMesh(
        createPointedBladeGeometry(bladeW, bladeT, bladeLen),
        '#e2e8f0',
        style,
        { metalness: 0.92, roughness: 0.14 }
      );
      blade.position.z = guardZ + 0.01 * scale;

      const trailMat = new THREE.MeshBasicMaterial({
        color: '#38bdf8',
        transparent: true,
        opacity: 0.0,
        side: THREE.DoubleSide
      });
      const trail = new THREE.Mesh(new THREE.PlaneGeometry(0.32 * scale, bladeLen), trailMat);
      trail.position.set(0, 0.08 * scale, guardZ + bladeLen * 0.5);
      trail.rotation.x = Math.PI / 2;

      g.add(grip, pommel, guard, blade, trail);
      refs.hitTrailMesh = trail;
      preserveChildren = [trail];

      const totalLen = isGreat ? gripLen + bladeLen + 0.06 * scale : isDag ? gripLen + bladeLen + 0.06 * scale : 1.24 * scale;
      scultaBounds = { w: guardW * 1.12, h: 0.10 * scale, d: totalLen };
      scultaOffset = [0, 0, totalLen * 0.5 - gripLen * 0.6];
    } else if (gear.mainHand === 'battle_axe') {
      const haft = gearMesh(
        createContouredLathe(
          [
            [0.018 * scale, -0.22 * scale],
            [0.022 * scale, 0.25 * scale],
            [0.025 * scale, 0.78 * scale],
            [0.016 * scale, 0.92 * scale]
          ],
          12
        ),
        leather,
        style,
        { roughness: 0.82 }
      );
      haft.rotation.x = Math.PI / 2;

      const collar = gearMesh(
        new THREE.CylinderGeometry(0.03 * scale, 0.028 * scale, 0.14 * scale, 10),
        accent,
        style,
        { metalness: 0.84, roughness: 0.25 }
      );
      collar.rotation.x = Math.PI / 2;
      collar.position.z = 0.74 * scale;

      const head = gearMesh(
        createAxeHeadGeometry(0.34 * scale, 0.24 * scale, 0.028 * scale),
        metal,
        style,
        { metalness: 0.9, roughness: 0.18 }
      );
      head.position.z = 0.75 * scale;
      g.add(haft, collar, head);

      scultaBounds = { w: 0.36 * scale, h: 0.09 * scale, d: 1.15 * scale };
      scultaOffset = [0, 0, 0.38 * scale];
    } else if (gear.mainHand === 'war_hammer') {
      const haft = gearMesh(
        createContouredLathe(
          [
            [0.02 * scale, -0.24 * scale],
            [0.023 * scale, 0.35 * scale],
            [0.026 * scale, 0.92 * scale],
            [0.016 * scale, 1.04 * scale]
          ],
          12
        ),
        leather,
        style,
        { roughness: 0.82 }
      );
      haft.rotation.x = Math.PI / 2;

      const headBlock = gearMesh(
        createBeveledPlate(0.28 * scale, 0.145 * scale, 0.155 * scale, 0.022 * scale, 0.012 * scale),
        metal,
        style,
        { metalness: 0.88, roughness: 0.22 }
      );
      headBlock.position.z = 0.86 * scale;

      const band = gearMesh(
        createBeveledPlate(0.09 * scale, 0.158 * scale, 0.166 * scale, 0.016 * scale, 0.008 * scale),
        accent,
        style,
        { metalness: 0.86, roughness: 0.24 }
      );
      band.position.z = 0.86 * scale;
      g.add(haft, headBlock, band);

      scultaBounds = { w: 0.3 * scale, h: 0.18 * scale, d: 1.24 * scale };
      scultaOffset = [0, 0, 0.42 * scale];
    } else if (gear.mainHand === 'bow') {
      const bowGroup = new THREE.Group();
      bowGroup.name = 'gear_main_hand_bow';
      // Graceful recurve bow profile
      const bowCurve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, 0.58 * scale, -0.02 * scale),
        new THREE.Vector3(0, 0.42 * scale, 0.11 * scale),
        new THREE.Vector3(0, 0.18 * scale, 0.17 * scale),
        new THREE.Vector3(0, 0, 0.15 * scale),
        new THREE.Vector3(0, -0.18 * scale, 0.17 * scale),
        new THREE.Vector3(0, -0.42 * scale, 0.11 * scale),
        new THREE.Vector3(0, -0.58 * scale, -0.02 * scale)
      ]);
      const bowLimb = gearMesh(new THREE.TubeGeometry(bowCurve, 28, 0.017 * scale, 8, false), '#92400e', style, {
        roughness: 0.62
      });
      const gripWrap = gearMesh(
        new THREE.CylinderGeometry(0.022 * scale, 0.022 * scale, 0.12 * scale, 10),
        darkLeather,
        style,
        { roughness: 0.85 }
      );
      gripWrap.position.set(0, 0, 0.15 * scale);

      const stringPts = [
        new THREE.Vector3(0, 0.58 * scale, -0.02 * scale),
        new THREE.Vector3(0, 0, -0.06 * scale),
        new THREE.Vector3(0, -0.58 * scale, -0.02 * scale)
      ];
      const bowString = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(stringPts),
        new THREE.LineBasicMaterial({ color: '#f8fafc' })
      );
      const arrow = gearMesh(
        new THREE.CylinderGeometry(0.0055 * scale, 0.0055 * scale, 0.72 * scale, 6),
        '#cbd5e1',
        style,
        { metalness: 0.5 }
      );
      arrow.rotation.x = Math.PI / 2;
      arrow.position.z = 0.25 * scale;

      bowGroup.add(bowLimb, gripWrap, bowString, arrow);
      refs.bowString = bowString;
      refs.arrow = arrow;
      if (isExternalGlb) {
        // Counter-rotate left arm's downward hang so bow sits vertically/diagonally alongside the left side
        bowGroup.rotation.set(0.14, 0.22, 1.15);
      }
      register(anchors.handL ?? anchors.handR, bowGroup);

      scultaTargetGroup = bowGroup;
      scultaBounds = { w: 0.08 * scale, h: 1.2 * scale, d: 0.28 * scale };
      scultaOffset = isExternalGlb ? [0.02 * scale, 0, 0.04 * scale] : [0, 0, 0.08 * scale];
      preserveChildren = [bowString, arrow];
    } else if (gear.mainHand === 'rifle') {
      const body = gearMesh(
        createBeveledPlate(0.054 * scale, 0.092 * scale, 0.56 * scale, 0.016 * scale, 0.008 * scale),
        '#334155',
        style,
        { metalness: 0.68, roughness: 0.32 }
      );
      body.position.z = 0.22 * scale;

      const barrel = gearMesh(
        createContouredLathe(
          [
            [0.016 * scale, 0],
            [0.014 * scale, 0.36 * scale],
            [0.02 * scale, 0.39 * scale],
            [0.018 * scale, 0.43 * scale]
          ],
          12
        ),
        '#0f172a',
        style,
        { metalness: 0.86, roughness: 0.24 }
      );
      barrel.rotation.x = Math.PI / 2;
      barrel.position.set(0, 0.018 * scale, 0.46 * scale);

      const mag = gearMesh(
        createBeveledPlate(0.034 * scale, 0.155 * scale, 0.068 * scale, 0.008 * scale, 0.004 * scale),
        '#1e293b',
        style,
        { metalness: 0.55, roughness: 0.38 }
      );
      mag.position.set(0, -0.095 * scale, 0.28 * scale);
      mag.rotation.x = 0.2;

      const scope = gearMesh(
        new THREE.CylinderGeometry(0.016 * scale, 0.018 * scale, 0.16 * scale, 10),
        '#0f172a',
        style,
        { metalness: 0.8, roughness: 0.25 }
      );
      scope.rotation.x = Math.PI / 2;
      scope.position.set(0, 0.072 * scale, 0.24 * scale);

      const opticGlow = gearMesh(
        new THREE.CylinderGeometry(0.012 * scale, 0.012 * scale, 0.008 * scale, 10),
        accent,
        style,
        { emissive: accent, emissiveIntensity: 1.2, roughness: 0.1 }
      );
      opticGlow.rotation.x = Math.PI / 2;
      opticGlow.position.set(0, 0.072 * scale, 0.322 * scale);

      g.add(body, barrel, mag, scope, opticGlow);
      scultaBounds = { w: 0.09 * scale, h: 0.26 * scale, d: 0.94 * scale };
      scultaOffset = [0, 0, 0.36 * scale];
    } else if (gear.mainHand === 'staff') {
      const pole = gearMesh(
        createContouredLathe(
          [
            [0.018 * scale, -0.62 * scale],
            [0.02 * scale, 0.25 * scale],
            [0.024 * scale, 1.12 * scale],
            [0.036 * scale, 1.22 * scale],
            [0.022 * scale, 1.25 * scale]
          ],
          12
        ),
        '#78350f',
        style,
        { roughness: 0.74 }
      );
      pole.rotation.x = Math.PI / 2;

      const cradle = gearMesh(
        new THREE.TorusGeometry(0.092 * scale, 0.012 * scale, 8, 18),
        metal,
        style,
        { metalness: 0.88, roughness: 0.22 }
      );
      cradle.position.z = 1.33 * scale;

      const orb = gearMesh(
        new THREE.IcosahedronGeometry(0.074 * scale, 1),
        accent,
        style,
        { emissive: accent, emissiveIntensity: 1.15, roughness: 0.1 }
      );
      orb.position.z = 1.33 * scale;
      g.add(pole, cradle, orb);

      scultaBounds = { w: 0.2 * scale, h: 0.2 * scale, d: 1.98 * scale };
      scultaOffset = [0, 0, 0.38 * scale];
    }

    let mainAlignZ: 'center' | 'origin' = 'center';
    let mainAlignY: 'center' | 'origin' = 'center';
    if (isExternalGlb && gear.mainHand !== 'bow') {
      mainAlignZ = 'origin';
      if (gear.mainHand === 'rifle') {
        mainAlignY = 'origin';
        scultaOffset = [0, 0.01 * scale, 0];
        g.rotation.set(0, 0, 0);
      } else if (gear.mainHand === 'staff') {
        // externalGlb.ts aligns gear_anchor_handR +Z vertically upright; seat grip cleanly in palm
        scultaOffset = [0, 0, -0.06 * scale];
        g.rotation.set(0, 0, 0);
      } else {
        scultaOffset = [0, 0, 0];
        g.rotation.set(0, 0, 0);
      }
    }

    if (gear.mainHand !== 'bow') {
      register(anchors.handR, g);
    }

    tryMountScultaGear(scultaTargetGroup, 'mainHand', gear.mainHand, {
      primary,
      accent,
      metal,
      targetBounds: scultaBounds,
      offset: scultaOffset,
      alignY: mainAlignY,
      alignZ: mainAlignZ,
      preserveChildren,
      style
    });
  }

  // ==========================================================================
  // 10. OFF HAND (shield, buckler, torch, off_dagger, spellbook)
  // ==========================================================================
  const isShieldOffHand = gear.offHand === 'shield' || gear.offHand === 'buckler';
  const offHandAnchor =
    isExternalGlb && isShieldOffHand ? (anchors.wristL ?? anchors.handL) : anchors.handL;

  if (gear.offHand !== 'none' && offHandAnchor) {
    const g = new THREE.Group();
    g.name = 'gear_off_hand';

    let scultaBounds = { w: 0.45 * scale, h: 0.58 * scale, d: 0.14 * scale };
    let scultaOffset: [number, number, number] = [0.04 * scale, 0, 0.06 * scale];
    let scultaRotation: [number, number, number] | undefined;

    if (gear.offHand === 'shield') {
      // Sculpted beveled medieval heater shield + metallic trim + domed boss
      const shieldFallback = new THREE.Group();
      const board = gearMesh(
        createHeaterShieldGeometry(0.46 * scale, 0.62 * scale, 0.036 * scale),
        primary,
        style,
        { metalness: 0.45, roughness: 0.38 }
      );
      board.position.set(0, 0, 0);

      const boss = gearMesh(
        new THREE.SphereGeometry(0.088 * scale, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55),
        accent,
        style,
        { metalness: 0.88, roughness: 0.18 }
      );
      boss.rotation.x = Math.PI / 2;
      boss.position.set(0, 0.06 * scale, 0.014 * scale);

      const trimBar = gearMesh(
        createBeveledPlate(0.44 * scale, 0.045 * scale, 0.042 * scale, 0.01 * scale, 0.006 * scale),
        metal,
        style,
        { metalness: 0.86, roughness: 0.22 }
      );
      trimBar.position.set(0, 0.27 * scale, 0.002 * scale);

      shieldFallback.add(board, boss, trimBar);
      if (isExternalGlb) {
        shieldFallback.position.set(0.115 * scale, 0.06 * scale, 0.02 * scale);
        shieldFallback.rotation.set(0, 1.32, 0);
      } else {
        shieldFallback.position.set(0.04 * scale, -0.02 * scale, 0.06 * scale);
      }
      g.add(shieldFallback);
      scultaBounds = { w: 0.48 * scale, h: 0.64 * scale, d: 0.15 * scale };
      scultaOffset = [0.04 * scale, -0.02 * scale, 0.06 * scale];
    } else if (gear.offHand === 'buckler') {
      const bucklerFallback = new THREE.Group();
      const dish = gearMesh(
        createContouredLathe(
          [
            [0.0, 0.038 * scale],
            [0.065 * scale, 0.03 * scale],
            [0.145 * scale, 0.015 * scale],
            [0.205 * scale, 0.0],
            [0.212 * scale, -0.01 * scale],
            [0.195 * scale, -0.018 * scale]
          ],
          20
        ),
        primary,
        style,
        { metalness: 0.74, roughness: 0.26 }
      );
      dish.rotation.x = Math.PI / 2;
      dish.position.set(0, 0, 0.005 * scale);

      const rim = gearMesh(
        new THREE.TorusGeometry(0.206 * scale, 0.014 * scale, 8, 22),
        metal,
        style,
        { metalness: 0.88, roughness: 0.2 }
      );
      rim.position.set(0, 0, 0);

      const boss = gearMesh(
        new THREE.SphereGeometry(0.064 * scale, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.55),
        accent,
        style,
        { metalness: 0.88, roughness: 0.2 }
      );
      boss.rotation.x = Math.PI / 2;
      boss.position.set(0, 0, 0.028 * scale);

      bucklerFallback.add(dish, rim, boss);
      if (isExternalGlb) {
        bucklerFallback.position.set(0.115 * scale, 0.06 * scale, 0.02 * scale);
        bucklerFallback.rotation.set(0, 1.32, 0);
      } else {
        bucklerFallback.position.set(0.04 * scale, 0, 0.06 * scale);
      }
      g.add(bucklerFallback);
      scultaBounds = { w: 0.44 * scale, h: 0.44 * scale, d: 0.13 * scale };
      scultaOffset = [0.04 * scale, 0, 0.065 * scale];
    } else if (gear.offHand === 'torch') {
      const stick = gearMesh(
        createContouredLathe(
          [
            [0.013 * scale, -0.21 * scale],
            [0.017 * scale, 0.08 * scale],
            [0.024 * scale, 0.18 * scale],
            [0.042 * scale, 0.22 * scale],
            [0.034 * scale, 0.23 * scale]
          ],
          12
        ),
        '#78350f',
        style,
        { roughness: 0.78 }
      );
      const brazierRing = gearMesh(
        new THREE.TorusGeometry(0.042 * scale, 0.008 * scale, 6, 14),
        '#334155',
        style,
        { metalness: 0.8, roughness: 0.35 }
      );
      brazierRing.rotation.x = Math.PI / 2;
      brazierRing.position.y = 0.22 * scale;

      const flameOuter = gearMesh(
        new THREE.ConeGeometry(0.052 * scale, 0.145 * scale, 10),
        '#fb923c',
        style,
        { emissive: '#f97316', emissiveIntensity: 1.45, roughness: 0.15 }
      );
      flameOuter.position.y = 0.285 * scale;

      const flameCore = gearMesh(
        new THREE.ConeGeometry(0.028 * scale, 0.09 * scale, 8),
        '#fef08a',
        style,
        { emissive: '#fde047', emissiveIntensity: 1.7, roughness: 0.1 }
      );
      flameCore.position.y = 0.265 * scale;

      g.add(stick, brazierRing, flameOuter, flameCore);
      scultaBounds = { w: 0.13 * scale, h: 0.56 * scale, d: 0.13 * scale };
      scultaOffset = [0, 0.06 * scale, 0];
    } else if (gear.offHand === 'off_dagger') {
      const grip = gearMesh(
        new THREE.CylinderGeometry(0.013 * scale, 0.015 * scale, 0.13 * scale, 10),
        darkLeather,
        style,
        { roughness: 0.82 }
      );
      grip.rotation.x = Math.PI / 2;
      const hilt = gearMesh(
        createBeveledPlate(0.115 * scale, 0.026 * scale, 0.028 * scale, 0.008 * scale, 0.004 * scale),
        accent,
        style,
        { metalness: 0.86, roughness: 0.22 }
      );
      hilt.position.z = 0.068 * scale;
      const blade = gearMesh(
        createPointedBladeGeometry(0.036 * scale, 0.013 * scale, 0.34 * scale),
        '#e2e8f0',
        style,
        { metalness: 0.92, roughness: 0.15 }
      );
      blade.position.z = 0.078 * scale;
      g.add(grip, hilt, blade);
      scultaBounds = { w: 0.13 * scale, h: 0.06 * scale, d: 0.48 * scale };
      scultaOffset = [0, 0, 0.18 * scale];
    } else if (gear.offHand === 'spellbook') {
      const cover = gearMesh(
        createBeveledPlate(0.2 * scale, 0.052 * scale, 0.265 * scale, 0.016 * scale, 0.008 * scale),
        primary,
        style,
        { roughness: 0.72 }
      );
      const pages = gearMesh(
        createBeveledPlate(0.178 * scale, 0.036 * scale, 0.242 * scale, 0.006 * scale, 0.003 * scale),
        '#fef3c7',
        style,
        { roughness: 0.92 }
      );
      pages.position.x = 0.014 * scale;

      const clasp = gearMesh(
        createBeveledPlate(0.026 * scale, 0.056 * scale, 0.042 * scale, 0.005 * scale, 0.003 * scale),
        metal,
        style,
        { metalness: 0.88, roughness: 0.22 }
      );
      clasp.position.set(0.095 * scale, 0, 0);

      const rune = gearMesh(
        new THREE.OctahedronGeometry(0.034 * scale, 0),
        accent,
        style,
        { emissive: accent, emissiveIntensity: 1.2, roughness: 0.12 }
      );
      rune.scale.set(1, 0.45, 1.15);
      rune.position.y = 0.036 * scale;
      g.add(cover, pages, clasp, rune);
      scultaBounds = { w: 0.22 * scale, h: 0.09 * scale, d: 0.28 * scale };
      scultaOffset = [0, 0, 0];
    }

    let offAlignZ: 'center' | 'origin' = 'center';
    if (isExternalGlb) {
      if (gear.offHand === 'shield' || gear.offHand === 'buckler') {
        // Outer-forearm mounting on anchors.wristL: convex face points outward-left / forward-left
        // completely clear of the left thigh, cuisse, and hip across all clips!
        scultaOffset = [0.115 * scale, 0.06 * scale, 0.02 * scale];
        scultaRotation = [0, 1.32, 0];
      } else if (gear.offHand === 'off_dagger') {
        offAlignZ = 'origin';
        scultaOffset = [0, 0, 0];
        g.rotation.set(-0.45, -0.25, 0.18);
      } else if (gear.offHand === 'torch') {
        g.rotation.set(0.22, 0, 0);
      } else if (gear.offHand === 'spellbook') {
        scultaOffset = [0.072 * scale, 0.012 * scale, 0.088 * scale];
        g.rotation.set(0.28, 0.52, -0.22);
      }
    }

    register(offHandAnchor, g);
    tryMountScultaGear(g, 'offHand', gear.offHand, {
      primary,
      accent,
      metal,
      targetBounds: scultaBounds,
      offset: scultaOffset,
      rotation: scultaRotation,
      alignZ: offAlignZ,
      style
    });
  }

  return refs;
}
