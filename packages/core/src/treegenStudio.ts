/// <reference path="./threejs-tree-gen.d.ts" />
import * as THREE from 'three';
import type { StyleConfig, TreeGenMode, TreeGenSpec } from '@modelscaper/schema';
import {
  assetCatalog,
  createForest,
  createGrassTile,
  createRock,
  createTree,
  createTreeColliders,
  createTreeLODChain,
  findMinerals,
  findRocks,
  findSpecies,
  forestHeight,
  generateGroundMaps,
  grassPresets,
  groundSoils,
  isCard,
  mineralCatalog,
  plantLimits,
  produceCatalog,
  rockCatalog,
  rules,
  sceneryCatalog,
  shaderPresets,
  speciesCatalog,
  trailDistance,
  type TreeGenCatalogRecord,
  type TreeGenColliderSet,
  type TreeGenForestSite,
  type TreeGenModel
} from 'threejs-tree-gen';

export interface TreeGenCatalogEntry {
  name: string;
  kind: string;
  category: string;
  heightM: number;
  tags: string[];
  regions: string[];
}

export type TreeGenBiomeId = TreeGenSpec['biomeId'];

export interface TreeGenBiomePreset {
  id: TreeGenBiomeId;
  label: string;
  description: string;
  query: {
    tags?: string[];
    anyTags?: string[];
  };
  species: string[];
  grassPreset: TreeGenSpec['grassPreset'];
  soil: TreeGenSpec['grassSoil'];
  rockPresets: string[];
  defaultRelief: number;
  defaultTreeCount: number;
}

export interface TreeGenAssetHandle {
  root: THREE.Group;
  mode: TreeGenMode;
  triangleCount: number;
  materialCount: number;
  summary: string;
  update: (elapsedSec: number) => void;
  setWireframe: (enabled: boolean) => void;
  dispose: () => void;
}

export const TREEGEN_CATALOG_COUNTS = Object.freeze({
  species: speciesCatalog.length,
  rocks: rockCatalog.length,
  minerals: mineralCatalog.length,
  grass: Object.keys(grassPresets).length,
  scenery: sceneryCatalog.length,
  produce: produceCatalog.length,
  total: assetCatalog.length
});

const SPECIES_BY_NAME = new Map<string, TreeGenCatalogRecord>(
  speciesCatalog.map((item) => [item.name, item])
);
const ROCK_BY_NAME = new Map<string, TreeGenCatalogRecord>(
  rockCatalog.map((item) => [item.name, item])
);
const MINERAL_BY_NAME = new Map<string, TreeGenCatalogRecord>(
  mineralCatalog.map((item) => [item.name, item])
);

function toCatalogEntry(record: TreeGenCatalogRecord): TreeGenCatalogEntry {
  return {
    name: record.name,
    kind: record.kind,
    category: record.type || record.family || record.kind,
    heightM: Number(record.height.toFixed(3)),
    tags: [...record.tags],
    regions: [...record.regions]
  };
}

const CURATED_TREE_NAMES = [
  'English Oak',
  'Cherry Bloom',
  'Japanese Maple',
  'Silver Birch',
  'Coast Redwood',
  'Blue Spruce',
  'Weeping Willow',
  'African Baobab',
  'Coconut Palm',
  'Bismarck Palm',
  'Satsuki Azalea',
  'Bigleaf Hydrangea',
  'Purple Coneflower',
  'California Poppy',
  'Tasmanian Tree Fern',
  'Boston Fern'
] as const;

const CURATED_ROCK_NAMES = [
  'Granite Boulder',
  'Columnar Basalt',
  'Red Sandstone',
  'Limestone Outcrop',
  'Glacial Erratic',
  'Volcanic Scoria',
  'Slate Slab',
  'White Marble',
  'Obsidian Shard',
  'Desert Rock Arch'
] as const;

const CURATED_MINERAL_NAMES = [
  'Amethyst Cluster',
  'Clear Quartz Cluster',
  'Amethyst Geode',
  'Citrine Cluster',
  'Emerald',
  'Aquamarine',
  'Pyrite Cubes',
  'Malachite',
  'Bismuth Crystal',
  'Gold in Quartz'
] as const;

export const CURATED_TREEGEN_TREES: readonly TreeGenCatalogEntry[] = Object.freeze(
  CURATED_TREE_NAMES.map((name) => SPECIES_BY_NAME.get(name))
    .filter((item): item is TreeGenCatalogRecord => Boolean(item))
    .map(toCatalogEntry)
);

export const CURATED_TREEGEN_ROCKS: readonly TreeGenCatalogEntry[] = Object.freeze(
  CURATED_ROCK_NAMES.map((name) => ROCK_BY_NAME.get(name))
    .filter((item): item is TreeGenCatalogRecord => Boolean(item))
    .map(toCatalogEntry)
);

export const CURATED_TREEGEN_MINERALS: readonly TreeGenCatalogEntry[] = Object.freeze(
  CURATED_MINERAL_NAMES.map((name) => MINERAL_BY_NAME.get(name))
    .filter((item): item is TreeGenCatalogRecord => Boolean(item))
    .map(toCatalogEntry)
);

export const TREEGEN_BIOME_PRESETS: Readonly<Record<TreeGenBiomeId, TreeGenBiomePreset>> =
  Object.freeze({
    european_oak_grove: {
      id: 'european_oak_grove',
      label: 'European Oak Grove',
      description: 'Spreading oaks, beech, silver birch, boxwood understory, and bluebells on leaf litter.',
      query: { anyTags: ['europe', 'temperate', 'woodland'] },
      species: [
        'English Oak',
        'European Beech',
        'Silver Birch',
        'European Hornbeam',
        'Common Box',
        'Royal Bluebell'
      ],
      grassPreset: 'woodland',
      soil: 'litter',
      rockPresets: ['Granite Boulder', 'Limestone Outcrop'],
      defaultRelief: 0.34,
      defaultTreeCount: 28
    },
    alpine_conifer_trail: {
      id: 'alpine_conifer_trail',
      label: 'Alpine Conifer Trail',
      description: 'Spruce, golden larch, stone pine, and mountain birch on stony alpine heath.',
      query: { anyTags: ['mountain', 'alpine', 'boreal'] },
      species: [
        'Blue Spruce',
        'Norway Spruce',
        'European Larch',
        'Swiss Stone Pine',
        'Mountain Birch'
      ],
      grassPreset: 'alpine',
      soil: 'gravel',
      rockPresets: ['Glacial Erratic', 'Banded Gneiss', 'Alpine Scree'],
      defaultRelief: 0.56,
      defaultTreeCount: 32
    },
    japanese_sakura_garden: {
      id: 'japanese_sakura_garden',
      label: 'Japanese Sakura Garden',
      description: 'Flowering sakura, tiered Japanese maples, black pine, azaleas, and painted ferns.',
      query: { anyTags: ['japan', 'temperate'] },
      species: [
        'Cherry Bloom',
        'Japanese Maple',
        'Japanese Black Pine',
        'Satsuki Azalea',
        'Japanese Painted Fern'
      ],
      grassPreset: 'lawn',
      soil: 'loam',
      rockPresets: ['Slate Slab', 'River Basalt', 'Granite Boulder'],
      defaultRelief: 0.24,
      defaultTreeCount: 24
    },
    mediterranean_olive_hill: {
      id: 'mediterranean_olive_hill',
      label: 'Mediterranean Olive Hill',
      description: 'Gnarled olive trees, columnar cypress, umbrella stone pine, and fragrant rosemary.',
      query: { anyTags: ['mediterranean', 'dry'] },
      species: [
        'Mediterranean Olive',
        'Italian Cypress',
        'Italian Stone Pine',
        'Cork Oak',
        'Rosemary'
      ],
      grassPreset: 'pasture',
      soil: 'clay',
      rockPresets: ['Limestone Outcrop', 'White Marble', 'Red Sandstone'],
      defaultRelief: 0.44,
      defaultTreeCount: 26
    },
    tropical_palm_clearing: {
      id: 'tropical_palm_clearing',
      label: 'Tropical Palm Clearing',
      description: 'Arching coconut and royal palms, silver Bismarck palms, flame trees, and tree ferns.',
      query: { anyTags: ['tropical', 'subtropical', 'rainforest'] },
      species: [
        'Coconut Palm',
        'Bismarck Palm',
        'Cuban Royal Palm',
        'Royal Poinciana',
        'Tasmanian Tree Fern'
      ],
      grassPreset: 'tussock',
      soil: 'sand',
      rockPresets: ['Columnar Basalt', 'Volcanic Scoria'],
      defaultRelief: 0.28,
      defaultTreeCount: 26
    },
    rocky_riverbank: {
      id: 'rocky_riverbank',
      label: 'Rocky Riverbank',
      description: 'Weeping willows, alder, sycamore, bald cypress, ostrich ferns, and river boulders.',
      query: { anyTags: ['riparian', 'wetland'] },
      species: [
        'Weeping Willow',
        'Black Alder',
        'American Sycamore',
        'Bald Cypress',
        'Ostrich Fern',
        'Yellow Flag Iris'
      ],
      grassPreset: 'sedge',
      soil: 'mud',
      rockPresets: ['Conglomerate Boulder', 'River Basalt', 'Quartz Vein Schist'],
      defaultRelief: 0.32,
      defaultTreeCount: 28
    },
    autumn_maple_woodland: {
      id: 'autumn_maple_woodland',
      label: 'Autumn Maple Woodland',
      description: 'Crimson red maples, golden sugar maples, ash, red oak, and quaking aspen.',
      query: { anyTags: ['autumn', 'woodland'] },
      species: [
        'Red Maple',
        'Sugar Maple',
        'Golden Ash',
        'Northern Red Oak',
        'Quaking Aspen'
      ],
      grassPreset: 'woodland',
      soil: 'litter',
      rockPresets: ['Granite Boulder', 'Quartz Vein Schist'],
      defaultRelief: 0.38,
      defaultTreeCount: 30
    },
    wildflower_meadow: {
      id: 'wildflower_meadow',
      label: 'Wildflower Meadow',
      description: 'Sunlit meadow of purple coneflower, black-eyed Susan, daisies, poppies, and lupines.',
      query: { anyTags: ['wildflower', 'flower'] },
      species: [
        'Purple Coneflower',
        'Black-eyed Susan',
        'Oxeye Daisy',
        'Common Poppy',
        'Large-leaved Lupine',
        'California Poppy'
      ],
      grassPreset: 'meadow',
      soil: 'loam',
      rockPresets: ['Limestone Outcrop', 'Granite Boulder'],
      defaultRelief: 0.18,
      defaultTreeCount: 56
    }
  });

export const TREEGEN_BIOME_LIST: readonly TreeGenBiomePreset[] = Object.freeze(
  Object.values(TREEGEN_BIOME_PRESETS)
);

export function searchTreeGenCatalog(
  query: string,
  mode: TreeGenMode,
  limit = 24
): TreeGenCatalogEntry[] {
  const safeLimit = Math.max(1, Math.min(200, Math.round(limit)));
  const trimmed = query.trim();
  const filter = trimmed ? { search: trimmed } : {};

  let records: readonly TreeGenCatalogRecord[];
  if (mode === 'rock') {
    records = findRocks(filter);
  } else if (mode === 'mineral') {
    records = findMinerals(filter);
  } else {
    records = findSpecies(filter);
  }

  return records.slice(0, safeLimit).map(toCatalogEntry);
}

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

function parseValidHex(value?: string): string | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  return HEX_COLOR_RE.test(trimmed) ? trimmed : undefined;
}

function clampNum(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, value));
}

function clampInt(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.max(min, Math.min(max, Math.round(value)));
}

function createMulberry32(seed: number): () => number {
  let state = (seed >>> 0) || 1;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function resolveShaderPreset(
  config: TreeGenSpec,
  style?: StyleConfig
): Record<string, unknown> | undefined {
  if (
    config.shaderStyle &&
    config.shaderStyle !== 'realism' &&
    Object.hasOwn(shaderPresets, config.shaderStyle)
  ) {
    return shaderPresets[config.shaderStyle];
  }
  if (
    style?.look === 'anime' ||
    style?.look === 'cel_shaded' ||
    style?.look === 'cartoon'
  ) {
    return shaderPresets.anime;
  }
  return undefined;
}

function buildColliderWireframeGroup(colliders: TreeGenColliderSet): {
  group: THREE.Group;
  dispose: () => void;
} {
  const group = new THREE.Group();
  group.name = 'TreeGenCollisionCapsules';
  group.visible = false;
  group.userData.isColliderOverlay = true;

  const trunkMat = new THREE.MeshBasicMaterial({
    color: '#38bdf8',
    wireframe: true,
    transparent: true,
    opacity: 0.35,
    depthWrite: false
  });
  const branchMat = new THREE.MeshBasicMaterial({
    color: '#34d399',
    wireframe: true,
    transparent: true,
    opacity: 0.28,
    depthWrite: false
  });

  const geometries: THREE.BufferGeometry[] = [];
  const startVec = new THREE.Vector3();
  const endVec = new THREE.Vector3();
  const midVec = new THREE.Vector3();
  const dirVec = new THREE.Vector3();
  const upVec = new THREE.Vector3(0, 1, 0);

  for (const cap of colliders.capsules) {
    startVec.fromArray(cap.start);
    endVec.fromArray(cap.end);
    const segLen = startVec.distanceTo(endVec);
    const radius = Math.max(0.01, cap.radius);
    const geo = new THREE.CapsuleGeometry(radius, Math.max(0.001, segLen), 4, 8);
    geometries.push(geo);

    const mesh = new THREE.Mesh(geo, cap.part === 'trunk' ? trunkMat : branchMat);
    mesh.userData.isColliderOverlay = true;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    midVec.addVectors(startVec, endVec).multiplyScalar(0.5);
    mesh.position.copy(midVec);
    if (segLen > 1e-5) {
      dirVec.subVectors(endVec, startVec).normalize();
      mesh.quaternion.setFromUnitVectors(upVec, dirVec);
    }
    group.add(mesh);
  }

  return {
    group,
    dispose: () => {
      for (const g of geometries) g.dispose();
      trunkMat.dispose();
      branchMat.dispose();
      group.clear();
    }
  };
}

function buildEnvironmentTerrain(
  site: TreeGenForestSite,
  grassPreset: TreeGenSpec['grassPreset'],
  soil: TreeGenSpec['grassSoil'],
  seed: number
): {
  mesh: THREE.Mesh;
  dispose: () => void;
} {
  const outerRadius = site.radius * 1.06;
  const rings = 22;
  const segments = 40;
  const vertCount = (rings + 1) * (segments + 1);

  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const colors = new Float32Array(vertCount * 3);
  const indices: number[] = [];

  const tileScaleM = 4.0;
  let ptr = 0;

  for (let rIdx = 0; rIdx <= rings; rIdx++) {
    const rNorm = rIdx / rings;
    const r = rNorm * outerRadius;
    // Slight downward rim taper at outer 4% for clean floating-island silhouette
    const rimDrop = rNorm > 0.96 ? ((rNorm - 0.96) / 0.04) ** 2 * Math.max(0.18, site.amplitude * 0.25) : 0;

    for (let sIdx = 0; sIdx <= segments; sIdx++) {
      const theta = (sIdx / segments) * Math.PI * 2;
      const x = Math.cos(theta) * r;
      const z = Math.sin(theta) * r;
      const y = forestHeight(site, x, z) - rimDrop;

      positions[ptr * 3] = x;
      positions[ptr * 3 + 1] = y;
      positions[ptr * 3 + 2] = z;

      uvs[ptr * 2] = x / tileScaleM + 0.5;
      uvs[ptr * 2 + 1] = z / tileScaleM + 0.5;

      let cr = 0.96;
      let cg = 0.98;
      let cb = 0.94;

      if (site.trailWidth > 0) {
        const dTrail = trailDistance(site, x, z);
        const inner = site.trailWidth * 0.65;
        const outer = site.trailWidth * 1.45;
        if (dTrail < outer) {
          const t = dTrail <= inner ? 1 : 1 - (dTrail - inner) / Math.max(0.001, outer - inner);
          const smooth = t * t * (3 - 2 * t);
          cr = cr + (0.82 - cr) * smooth;
          cg = cg + (0.69 - cg) * smooth;
          cb = cb + (0.54 - cb) * smooth;
        }
      }

      colors[ptr * 3] = cr;
      colors[ptr * 3 + 1] = cg;
      colors[ptr * 3 + 2] = cb;
      ptr++;
    }
  }

  const rowStride = segments + 1;
  for (let rIdx = 0; rIdx < rings; rIdx++) {
    for (let sIdx = 0; sIdx < segments; sIdx++) {
      const a = rIdx * rowStride + sIdx;
      const b = a + rowStride;
      const c = b + 1;
      const d = a + 1;
      indices.push(a, b, d, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();

  const maps = generateGroundMaps(
    {
      preset: Object.hasOwn(grassPresets, grassPreset) ? grassPreset : 'meadow',
      soil: Object.hasOwn(groundSoils, soil) ? soil : 'loam',
      seed: clampInt(seed, 0, 999999),
      size: 4
    },
    128
  );

  const mat = new THREE.MeshStandardMaterial({
    name: 'EnvironmentGround',
    map: maps.albedo,
    normalMap: maps.normal,
    roughnessMap: maps.orm,
    aoMap: maps.orm,
    roughness: 0.92,
    metalness: 0.0,
    vertexColors: true
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'EnvironmentTerrain';
  mesh.userData.isGroundPlane = true;
  mesh.receiveShadow = true;
  mesh.castShadow = false;

  return {
    mesh,
    dispose: () => {
      geo.dispose();
      mat.dispose();
      for (const tex of Object.values(maps)) {
        tex.dispose();
      }
    }
  };
}

function countVisibleTriangles(node: THREE.Object3D): number {
  if (!node.visible || node.userData?.isColliderOverlay) return 0;
  let sum = 0;
  const mesh = node as THREE.Mesh;
  if (mesh.isMesh && mesh.geometry) {
    const geo = mesh.geometry;
    const baseTris = geo.index
      ? geo.index.count / 3
      : (geo.attributes.position?.count ?? 0) / 3;
    const instances = (mesh as THREE.InstancedMesh).isInstancedMesh
      ? (mesh as THREE.InstancedMesh).count
      : 1;
    sum += Math.round(baseTris * instances);
  }
  for (const child of node.children) {
    sum += countVisibleTriangles(child);
  }
  return sum;
}

function applyShadowRulesAndCollectMaterials(root: THREE.Object3D): Set<THREE.Material> {
  const materials = new Set<THREE.Material>();
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    if (mesh.userData?.isColliderOverlay) {
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      return;
    }
    const isGround =
      Boolean(mesh.userData?.isGroundPlane) ||
      mesh.name === 'Soil' ||
      mesh.name === 'Ground' ||
      mesh.name === 'EnvironmentTerrain';

    const meshMats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    let isAlphaFoliage = false;
    for (const mat of meshMats) {
      if (mat) {
        materials.add(mat);
        const std = mat as THREE.MeshStandardMaterial;
        if (std.alphaTest > 0 || std.transparent) {
          isAlphaFoliage = true;
        }
      }
    }

    mesh.castShadow = !isGround;
    mesh.receiveShadow = isGround || !isAlphaFoliage;
    mesh.userData._origCastShadow = mesh.castShadow;
    mesh.userData._origReceiveShadow = mesh.receiveShadow;
  });
  return materials;
}

export function buildTreeGenStudioAsset(
  config: TreeGenSpec,
  style?: StyleConfig
): TreeGenAssetHandle {
  const mode: TreeGenMode = config.mode ?? 'tree';
  const root = new THREE.Group();
  root.name = `treegen_${mode}_${config.seed ?? 334}`;

  const seed = clampInt(config.seed ?? 334, 0, 999999);
  const windStrength = clampNum(config.windStrength ?? 0.45, 0, 2.0);
  const qualityProfile =
    config.qualityProfile === 'mobile' || config.qualityProfile === 'full'
      ? config.qualityProfile
      : 'game';

  const cleanupCallbacks: Array<() => void> = [];
  let updateCallback: (elapsedSec: number) => void = () => {};
  let summaryLabel = '';

  if (mode === 'tree') {
    const speciesRecord =
      SPECIES_BY_NAME.get(config.preset) ?? SPECIES_BY_NAME.get('English Oak')!;
    const speciesName = speciesRecord.name;
    const defaultRecipe = rules({ species: speciesName });
    const heightLimits = plantLimits(speciesName, 'height') ?? [0.2, 80];
    const resolvedHeight = clampNum(config.heightM, heightLimits[0], heightLimits[1]);
    const shader = resolveShaderPreset(config, style);

    const isCutoutPlant = isCard(speciesName);
    const recipeInput: Record<string, unknown> = {
      species: speciesName,
      seed,
      height: resolvedHeight,
      ...(isCutoutPlant && qualityProfile !== 'mobile' ? { detail: 'closeup' } : {})
    };

    if (Object.hasOwn(defaultRecipe, 'habit')) {
      recipeInput.habit = config.habit ?? 'natural';
    } else if (
      Object.hasOwn(defaultRecipe, 'variant') &&
      speciesRecord.variants.includes(config.habit)
    ) {
      recipeInput.variant = config.habit;
    }

    if (shader) {
      recipeInput.shader = shader;
    }

    if (speciesRecord.isTree && config.ageYears > 0) {
      recipeInput.growth = {
        age: clampInt(config.ageYears, 1, 500)
      };
    }

    const leafHex = parseValidHex(config.leafColor);
    const tipHex = parseValidHex(config.tipColor);
    const barkHex = parseValidHex(config.barkColor);
    if (leafHex && Object.hasOwn(defaultRecipe, 'leaf')) recipeInput.leaf = leafHex;
    if (tipHex && Object.hasOwn(defaultRecipe, 'tips')) recipeInput.tips = tipHex;
    if (barkHex && Object.hasOwn(defaultRecipe, 'bark')) recipeInput.bark = barkHex;

    const tree = createTree(recipeInput);

    if (config.collisionMode && config.collisionMode !== 'none') {
      const colliderMode = config.collisionMode === 'limbs' ? 'branches' : 'trunk';
      const colliders = createTreeColliders(tree, colliderMode);
      if (colliders && colliders.capsules.length > 0) {
        root.userData.colliders = colliders;
        const overlay = buildColliderWireframeGroup(colliders);
        root.userData.colliderHelper = overlay.group;
        root.add(overlay.group);
        cleanupCallbacks.push(overlay.dispose);
      }
    }

    const effectiveLodProfile =
      isCutoutPlant && qualityProfile === 'game' ? 'full' : qualityProfile;
    const lodChain = createTreeLODChain(tree, null, {
      profile: effectiveLodProfile,
      count: 1,
      system: 'none',
      castShadow: true,
      receiveShadow: true
    });
    root.add(lodChain);

    updateCallback = (elapsedSec: number) => {
      if (!Number.isFinite(elapsedSec)) return;
      tree.updateWind(Math.max(0, elapsedSec), windStrength);
    };

    cleanupCallbacks.push(() => {
      lodChain.dispose();
      tree.dispose();
    });

    summaryLabel = `${speciesName} (${resolvedHeight.toFixed(1)}m · ${qualityProfile.toUpperCase()} LOD)`;
  } else if (mode === 'rock' || mode === 'mineral') {
    const isMineralMode = mode === 'mineral';
    const record = isMineralMode
      ? (MINERAL_BY_NAME.get(config.preset) ?? MINERAL_BY_NAME.get('Amethyst Cluster')!)
      : (ROCK_BY_NAME.get(config.preset) ?? ROCK_BY_NAME.get('Granite Boulder')!);
    const presetName = record.name;

    const validVariant = ['natural', 'fractured', 'worn', 'polished'].includes(
      config.rockVariant
    )
      ? config.rockVariant
      : 'natural';

    const rockHeight = clampNum(
      config.heightM,
      isMineralMode ? 0.12 : 0.1,
      12
    );

    const rockInput: Record<string, unknown> = {
      species: presetName,
      seed,
      variant: validVariant,
      height: rockHeight,
      width: clampNum(config.rockWidth, 0.3, 6),
      depth: clampNum(config.rockDepth, 0.3, 6),
      roundness: clampNum(config.roundness, 0, 1),
      fractures: clampNum(config.fractures, 0, 1),
      lichen: isMineralMode ? 0 : clampNum(config.lichen, 0, 1),
      resolution: qualityProfile === 'mobile' ? 512 : 1024
    };

    if (isMineralMode) {
      rockInput.crystalSize = clampNum(config.crystalSize, 0.4, 2);
      rockInput.clarity = clampNum(config.clarity, 0, 1);
    }

    const rockModel = createRock(rockInput);
    const lodChain = createTreeLODChain(rockModel, null, {
      profile: qualityProfile,
      count: 1,
      system: 'none',
      castShadow: true,
      receiveShadow: true
    });

    const box = new THREE.Box3().setFromObject(lodChain);
    if (!box.isEmpty()) {
      const center = box.getCenter(new THREE.Vector3());
      lodChain.position.set(-center.x, -box.min.y, -center.z);
    }
    root.add(lodChain);

    cleanupCallbacks.push(() => {
      lodChain.dispose();
      rockModel.dispose();
    });

    summaryLabel = `${presetName} (${validVariant} · ${rockHeight.toFixed(2)}m)`;
  } else if (mode === 'grass') {
    const preset = Object.hasOwn(grassPresets, config.grassPreset)
      ? config.grassPreset
      : 'meadow';
    const soil = Object.hasOwn(groundSoils, config.grassSoil) ? config.grassSoil : 'loam';
    const size = clampInt(config.grassSize, 2, 8);
    const density = clampInt(config.grassDensity, 0, 300);
    const quality =
      qualityProfile === 'full'
        ? 'high'
        : qualityProfile === 'mobile'
          ? 'mobile'
          : 'balanced';

    const grassTile = createGrassTile({
      preset,
      soil,
      seed,
      size,
      density,
      quality,
      wind: windStrength
    });

    root.add(grassTile);

    updateCallback = (elapsedSec: number) => {
      if (!Number.isFinite(elapsedSec)) return;
      grassTile.updateWind(Math.max(0, elapsedSec), windStrength);
    };

    cleanupCallbacks.push(() => {
      grassTile.dispose();
    });

    summaryLabel = `${grassPresets[preset]?.name ?? preset} (${size}×${size}m · ${soil} · ${grassTile.stats.blades.toLocaleString()} blades)`;
  } else {
    // mode === 'environment'
    const biome =
      TREEGEN_BIOME_PRESETS[config.biomeId] ?? TREEGEN_BIOME_PRESETS.european_oak_grove;
    const count = clampInt(Math.min(config.treeCount, qualityProfile === 'full' ? 28 : 7), 4, 120);
    const relief = clampNum(config.relief, 0, 1);
    const trail = Boolean(config.trail);
    const detail =
      qualityProfile === 'mobile' ? 0.008 : qualityProfile === 'full' ? 0.12 : 0.01;
    const shader = resolveShaderPreset(config, style);

    const forest = createForest(biome.query, {
      species: biome.species,
      speciesLimit: Math.min(3, biome.species.length),
      variants: qualityProfile === 'full' ? 2 : 1,
      detail,
      resolution: 128,
      meshlets: false,
      count,
      relief,
      trail,
      seed,
      ...(shader ? { shader } : {})
    });

    const envGroup = new THREE.Group();
    envGroup.name = `Biome_${biome.id}`;

    const terrain = buildEnvironmentTerrain(
      forest.plan.site,
      biome.grassPreset,
      biome.soil,
      seed
    );
    envGroup.add(terrain.mesh);
    envGroup.add(forest);

    const rockPrototypes: TreeGenModel[] = [];
    const rockLODs: Array<{ dispose: () => void }> = [];
    let scatteredBoulders = 0;

    if (config.scatterRocks && biome.rockPresets.length > 0) {
      const rng = createMulberry32(seed + 7919);
      const site = forest.plan.site;
      const protoNames = biome.rockPresets.slice(0, 2);

      const protoMeshes: THREE.Object3D[] = [];
      const protoHeight = clampNum(site.plantHeight * 0.42, 0.28, 1.55);
      for (const [idx, rockName] of protoNames.entries()) {
        if (!ROCK_BY_NAME.has(rockName)) continue;
        const proto = createRock({
          species: rockName,
          seed: (seed + 1301 * (idx + 1)) % 999999,
          height: protoHeight,
          resolution: 128,
          lichen: 0.28
        });
        rockPrototypes.push(proto);
        const protoLod = createTreeLODChain(proto, null, {
          profile: qualityProfile === 'full' ? 'game' : 'mobile',
          count: 1,
          system: 'none',
          castShadow: true,
          receiveShadow: true
        });
        rockLODs.push(protoLod);
        protoMeshes.push(protoLod.children[0]);
      }

      if (protoMeshes.length > 0) {
        const bouldersGroup = new THREE.Group();
        bouldersGroup.name = 'EnvironmentBoulders';
        const targetRocks = clampInt(Math.round(Math.sqrt(count) * 0.85), 2, 3);
        const placed: Array<{ x: number; z: number }> = [];

        for (let i = 0; i < targetRocks; i++) {
          let chosen: { x: number; z: number } | null = null;
          for (let attempt = 0; attempt < 32; attempt++) {
            const angle = rng() * Math.PI * 2;
            const dist = (0.18 + 0.74 * Math.sqrt(rng())) * site.radius;
            const x = Math.cos(angle) * dist;
            const z = Math.sin(angle) * dist;
            if (trailDistance(site, x, z) < site.trailWidth + site.spacing * 0.24) {
              continue;
            }
            if (placed.some((p) => Math.hypot(p.x - x, p.z - z) < site.spacing * 0.45)) {
              continue;
            }
            chosen = { x, z };
            break;
          }
          if (!chosen) continue;
          placed.push(chosen);

          const template = protoMeshes[i % protoMeshes.length];
          const clone = template.clone(true);
          const rockScale = 0.65 + rng() * 0.75;
          clone.scale.set(
            rockScale * (0.9 + rng() * 0.25),
            rockScale * (0.85 + rng() * 0.3),
            rockScale * (0.9 + rng() * 0.25)
          );
          clone.rotation.set(
            (rng() - 0.5) * 0.16,
            rng() * Math.PI * 2,
            (rng() - 0.5) * 0.16
          );
          const groundY = forestHeight(site, chosen.x, chosen.z);
          clone.position.set(chosen.x, groundY - 0.08 * rockScale, chosen.z);
          bouldersGroup.add(clone);
          scatteredBoulders++;
        }

        envGroup.add(bouldersGroup);
      }
    }

    // Normalize footprint radius cleanly around origin (0, 0, 0) for smooth Studio orbiting
    const siteRadius = Math.max(0.5, forest.plan.site.radius);
    const targetMaxRadius = 10.0;
    const targetMinRadius = 4.2;
    const envScale =
      siteRadius > targetMaxRadius
        ? targetMaxRadius / siteRadius
        : siteRadius < targetMinRadius
          ? Math.min(1.6, targetMinRadius / siteRadius)
          : 1.0;

    const originGroundY = forestHeight(forest.plan.site, 0, 0);
    envGroup.scale.setScalar(envScale);
    envGroup.position.set(0, -originGroundY * envScale, 0);
    root.add(envGroup);

    updateCallback = (elapsedSec: number) => {
      if (!Number.isFinite(elapsedSec)) return;
      forest.updateWind(Math.max(0, elapsedSec), windStrength);
    };

    cleanupCallbacks.push(() => {
      terrain.dispose();
      for (const lod of rockLODs) lod.dispose();
      for (const proto of rockPrototypes) proto.dispose();
      forest.dispose();
    });

    summaryLabel = `${biome.label} (${forest.stats.trees} plants${scatteredBoulders ? ` · ${scatteredBoulders} boulders` : ''})`;
  }

  const materials = applyShadowRulesAndCollectMaterials(root);
  const triangleCount = countVisibleTriangles(root);

  return {
    root,
    mode,
    triangleCount,
    materialCount: materials.size,
    summary: `${summaryLabel} · ${triangleCount.toLocaleString()} tris`,
    update: updateCallback,
    setWireframe: (enabled: boolean) => {
      for (const mat of materials) {
        if ('wireframe' in mat) {
          (mat as THREE.MeshStandardMaterial).wireframe = enabled;
        }
      }
    },
    dispose: () => {
      for (const fn of cleanupCallbacks.splice(0)) {
        fn();
      }
      root.clear();
    }
  };
}
