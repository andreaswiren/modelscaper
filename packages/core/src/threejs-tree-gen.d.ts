declare module 'threejs-tree-gen' {
  import * as THREE from 'three';

  export interface TreeGenCatalogRecord {
    readonly id: number;
    readonly name: string;
    readonly alias?: string;
    readonly botanicalName: string;
    readonly kind: string;
    readonly isTree: boolean;
    readonly type: string;
    readonly group?: string;
    readonly family?: string;
    readonly regions: readonly string[];
    readonly habitats: readonly string[];
    readonly traits: readonly string[];
    readonly tags: readonly string[];
    readonly height: number;
    readonly variants: readonly string[];
    readonly shape: string;
    readonly barkType: string | null;
    readonly createdAt?: string;
    readonly updatedAt?: string;
  }

  export interface TreeGenModel extends THREE.Group {
    recipe: Record<string, unknown>;
    parameters: Record<string, unknown>;
    stats: {
      leaves: number;
      triangles: number;
      solid?: boolean;
    };
    bounds: THREE.Box3;
    maps: Record<string, Record<string, THREE.Texture>>;
    updateWind: (
      seconds: number,
      amount?: number,
      options?: {
        direction?: number;
        speed?: number;
        flutter?: number;
        flutterHz?: number;
        loopSeconds?: number;
      }
    ) => void;
    dispose: () => void;
  }

  export interface TreeGenLODPlanLevel {
    level: number;
    below?: number;
    factor?: number;
    impostor?: string;
    triangles: number;
    leaves?: number;
  }

  export interface TreeGenLODPlan {
    count: number;
    profile: 'mobile' | 'game' | 'full';
    system: string;
    hysteresis: number;
    thresholds: number[];
    levels: TreeGenLODPlanLevel[];
  }

  export interface TreeGenLODGroup extends THREE.Group {
    plan: TreeGenLODPlan;
    currentLevel: number;
    showLevel: (level: number) => number;
    update: (camera: THREE.Camera) => number;
    dispose: () => void;
  }

  export interface TreeGenCapsuleCollider {
    part: 'trunk' | 'branch';
    start: [number, number, number];
    end: [number, number, number];
    radius: number;
  }

  export interface TreeGenColliderSet {
    version: number;
    mode: 'trunk' | 'branches';
    units: 'metres';
    space: 'local';
    up: 'Y';
    capsules: TreeGenCapsuleCollider[];
  }

  export interface TreeGenGrassGroup extends THREE.Group {
    maps: {
      albedo: THREE.DataTexture;
      normal: THREE.DataTexture;
      orm: THREE.DataTexture;
      mask: THREE.DataTexture;
    };
    stats: {
      blades: number;
      triangles: number;
      drawCalls: number;
    };
    updateWind: (seconds: number, strength?: number) => void;
    dispose: () => void;
  }

  export interface TreeGenForestSite {
    radius: number;
    spacing: number;
    plantHeight: number;
    rockOnly: boolean;
    phase: number;
    amplitude: number;
    trailWidth: number;
  }

  export interface TreeGenForestInstance {
    group: number;
    model: number;
    x: number;
    y: number;
    z: number;
    yaw: number;
    height: number;
    width: number;
    depth: number;
    tint: [number, number, number];
  }

  export interface TreeGenForestPlan {
    config: Record<string, unknown>;
    site: TreeGenForestSite;
    models: Record<string, unknown>[];
    instances: TreeGenForestInstance[];
  }

  export interface TreeGenForestGroup extends THREE.Group {
    plan: TreeGenForestPlan;
    models: TreeGenModel[];
    bounds: THREE.Box3;
    stats: {
      trees: number;
      triangles: number;
      drawCalls: number;
      meshlets: number;
    };
    updateWind: (
      time: number,
      strength?: number,
      options?: Record<string, unknown>
    ) => void;
    dispose: () => void;
  }

  export const speciesCatalog: readonly TreeGenCatalogRecord[];
  export const rockCatalog: readonly TreeGenCatalogRecord[];
  export const mineralCatalog: readonly TreeGenCatalogRecord[];
  export const sceneryCatalog: readonly TreeGenCatalogRecord[];
  export const produceCatalog: readonly TreeGenCatalogRecord[];
  export const assetCatalog: readonly TreeGenCatalogRecord[];

  export const grassPresets: Readonly<
    Record<
      string,
      {
        name: string;
        soil: string;
        density: number;
        height: number;
        width: number;
        bend: number;
        patchiness: number;
        dryness: number;
        green: string;
        tips: string;
      }
    >
  >;
  export const groundSoils: Readonly<
    Record<string, readonly [string, number, number, number, number]>
  >;

  export const rockPresets: Readonly<Record<string, Readonly<Record<string, unknown>>>>;
  export const mineralPresets: Readonly<Record<string, Readonly<Record<string, unknown>>>>;
  export const rockLimits: Readonly<Record<string, readonly [number, number]>>;
  export const rockVariants: readonly ('natural' | 'fractured' | 'worn' | 'polished')[];
  export const shaderPresets: Readonly<Record<string, Readonly<Record<string, unknown>>>>;

  export function isRock(name: string): boolean;
  export function isMineral(name: string): boolean;
  export function isCard(name: string): boolean;
  export function rules(input?: Record<string, unknown>): Record<string, unknown>;
  export function plantLimits(
    species: string,
    key: string
  ): readonly [number, number] | undefined;

  export function findSpecies(
    query?: Record<string, unknown> | string | readonly string[]
  ): TreeGenCatalogRecord[];
  export function findRocks(
    query?: Record<string, unknown> | string | readonly string[]
  ): TreeGenCatalogRecord[];
  export function findMinerals(
    query?: Record<string, unknown> | string | readonly string[]
  ): TreeGenCatalogRecord[];
  export function findAssets(
    query?: Record<string, unknown> | string | readonly string[]
  ): TreeGenCatalogRecord[];

  export function createTree(input?: Record<string, unknown>): TreeGenModel;
  export function createRock(input?: Record<string, unknown>): TreeGenModel;
  export function createTreeLODChain(
    tree: TreeGenModel,
    atlas: unknown | null,
    options?: {
      profile?: 'mobile' | 'game' | 'full';
      count?: number;
      system?: 'none' | 'depth' | 'nearest';
      thresholds?: number[];
      hysteresis?: number;
      details?: (number | null)[];
      castShadow?: boolean;
      receiveShadow?: boolean;
    }
  ): TreeGenLODGroup;
  export function createTreeColliders(
    tree: TreeGenModel,
    mode?: 'none' | 'trunk' | 'branches'
  ): TreeGenColliderSet | null;

  export function createGrassTile(
    input?: Record<string, unknown>,
    resolution?: number
  ): TreeGenGrassGroup;
  export function generateGroundMaps(
    input?: Record<string, unknown>,
    resolution?: number
  ): {
    albedo: THREE.DataTexture;
    normal: THREE.DataTexture;
    orm: THREE.DataTexture;
    mask: THREE.DataTexture;
  };

  export function planForest(
    query?: Record<string, unknown> | string | readonly string[],
    options?: Record<string, unknown>
  ): TreeGenForestPlan;
  export function createForest(
    query?: Record<string, unknown> | string | readonly string[],
    options?: Record<string, unknown>
  ): TreeGenForestGroup;
  export function forestHeight(
    site: TreeGenForestSite,
    x: number,
    z: number
  ): number;
  export function trailDistance(
    site: TreeGenForestSite,
    x: number,
    z: number
  ): number;
  export function attachTreeWind(
    root: THREE.Object3D,
    options?: { height?: number }
  ): {
    update: (seconds: number, strength?: number) => void;
    dispose: () => void;
  };
}
