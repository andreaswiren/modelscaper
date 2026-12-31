import { z } from 'zod';

export const LookStyleSchema = z.enum([
  'true_to_life',
  'semi_realistic',
  'cartoon',
  'anime',
  'manga',
  'cel_shaded',
  'soft',
  'painterly',
  'comic',
  'clay_toy',
  'chibi',
  'low_poly_retro'
]);
export type LookStyle = z.infer<typeof LookStyleSchema>;

export const ProportionPresetSchema = z.enum(['real', 'heroic', 'chibi', 'custom']);
export type ProportionPreset = z.infer<typeof ProportionPresetSchema>;

export const DetailLevelSchema = z.enum(['hero', 'standard', 'crowd']);
export type DetailLevel = z.infer<typeof DetailLevelSchema>;

export const RigFamilySchema = z.enum([
  'biped_plantigrade',
  'biped_digitigrade',
  'quadruped_canine',
  'quadruped_feline',
  'quadruped_hoofed',
  'quadruped_heavy',
  'avian',
  'winged_quadruped',
  'serpentine',
  'aquatic',
  'hexapod',
  'octopod',
  'mechanical',
  'custom'
]);
export type RigFamily = z.infer<typeof RigFamilySchema>;

export const AssetCategorySchema = z.enum([
  'character_humanoid',
  'character_quadruped',
  'creature_bird',
  'creature_dragon',
  'creature_spider',
  'creature_fish',
  'creature_horse',
  'creature_robot',
  'weapon',
  'door',
  'house',
  'building',
  'wall',
  'stone',
  'cave',
  'cart',
  'vehicle',
  'tree',
  'bush',
  'grass_field',
  'cloud',
  'planet',
  'furniture',
  'chest',
  'dungeon',
  'treegen_environment'
]);
export type AssetCategory = z.infer<typeof AssetCategorySchema>;

export const DungeonThemeSchema = z.enum([
  'childish',
  'true_to_life',
  'dark',
  'gory',
  'hell',
  'ancient_ruin',
  'ice',
  'sewer_swamp',
  'crystal_arcane',
  'mine_cave',
  'haunted',
  'mechanical',
  'cyberpunk',
  'dark_bloody_cyber',
  'space_station_dark',
  'space_station_bright',
  'alien_hive',
  'derelict_industry',
  'wasteland_bunker'
]);
export type DungeonTheme = z.infer<typeof DungeonThemeSchema>;

export const GoreLevelSchema = z.enum(['off', 'mild', 'full']);
export type GoreLevel = z.infer<typeof GoreLevelSchema>;

export const JointLimitProfileSchema = z.enum(['anatomical', 'stylised', 'unlimited']);
export type JointLimitProfile = z.infer<typeof JointLimitProfileSchema>;

export const EngineProfileIdSchema = z.enum([
  'web_threejs',
  'mobile_urp',
  'desktop_unity_hdrp',
  'desktop_ue5',
  'godot_4',
  'babylon_js'
]);
export type EngineProfileId = z.infer<typeof EngineProfileIdSchema>;

export const StyleConfigSchema = z.object({
  look: LookStyleSchema.default('true_to_life'),
  proportions: ProportionPresetSchema.default('real'),
  detailLevel: DetailLevelSchema.default('hero'),
  shadeSteps: z.number().min(1).max(6).default(3),
  shadowSoftness: z.number().min(0).max(1).default(0.35),
  outlineWidth: z.number().min(0).max(4).default(1.2),
  outlineColor: z.string().default('#14161f'),
  rimLight: z.number().min(0).max(1).default(0.45),
  eyeScale: z.number().min(0.6).max(2.2).default(1.0),
  exaggeration: z.number().min(0).max(1).default(0.25),
  steppedFps: z.union([z.literal(0), z.literal(8), z.literal(12), z.literal(15)]).default(0)
});
export type StyleConfig = z.infer<typeof StyleConfigSchema>;

export const BodyMeasurementsSchema = z.object({
  heightM: z.number().min(0.4).max(4.0).default(1.75),
  shoulderWidthM: z.number().min(0.2).max(1.2).default(0.46),
  chestM: z.number().min(0.3).max(2.0).default(0.96),
  waistM: z.number().min(0.25).max(1.8).default(0.8),
  hipsM: z.number().min(0.3).max(1.9).default(0.94),
  armLengthM: z.number().min(0.2).max(1.6).default(0.74),
  legLengthM: z.number().min(0.2).max(2.0).default(0.88),
  handSizeM: z.number().min(0.06).max(0.4).default(0.19),
  footSizeM: z.number().min(0.08).max(0.55).default(0.27),
  headToBodyRatio: z.number().min(2.5).max(9.0).default(7.5),
  weightKg: z.number().min(10).max(400).default(74)
});
export type BodyMeasurements = z.infer<typeof BodyMeasurementsSchema>;

export const GearSlotsSchema = z.object({
  head: z.enum(['none', 'helm', 'hood', 'visor', 'wizard_hat', 'horned_helm', 'crown']).default('none'),
  shoulders: z.enum(['none', 'steel_pauldrons', 'spiked_pauldrons', 'leather_mantle', 'cyber_pads']).default('none'),
  torso: z.enum(['none', 'tunic', 'cuirass', 'ranger_coat', 'mage_robe', 'chainmail', 'exo_vest']).default('tunic'),
  back: z.enum(['none', 'backpack', 'cape', 'quiver', 'jetpack', 'bedroll_pack']).default('backpack'),
  gloves: z.enum(['none', 'leather_gloves', 'steel_gauntlets', 'cyber_gloves', 'mage_wraps']).default('leather_gloves'),
  belt: z.enum(['none', 'utility_belt', 'knight_belt', 'ammo_belt']).default('utility_belt'),
  legs: z.enum(['trousers', 'leather_leggings', 'plate_greaves', 'cargo_pants']).default('trousers'),
  footwear: z.enum(['barefoot', 'boots', 'sabatons', 'cyber_boots', 'fur_boots']).default('boots'),
  mainHand: z.enum(['none', 'sword', 'greatsword', 'battle_axe', 'war_hammer', 'bow', 'rifle', 'staff', 'dagger']).default('sword'),
  offHand: z.enum(['none', 'shield', 'buckler', 'torch', 'off_dagger', 'spellbook']).default('none'),
  cape: z.boolean().default(false),
  primaryColor: z.string().default('#2563eb'),
  accentColor: z.string().default('#d97706'),
  metalColor: z.string().default('#94a3b8')
});
export type GearSlots = z.infer<typeof GearSlotsSchema>;

export const HandPoseIdSchema = z.enum([
  'relaxed',
  'fist',
  'flat',
  'point',
  'pinch',
  'hook',
  'spread',
  'thumbs_up',
  'sword_grip',
  'two_hand_grip',
  'bow_grip',
  'staff_grip',
  'shield_grip',
  'ledge_grip'
]);
export type HandPoseId = z.infer<typeof HandPoseIdSchema>;

export const ExpressionIdSchema = z.enum([
  'neutral',
  'happy',
  'sad',
  'angry',
  'afraid',
  'surprised',
  'disgusted',
  'pain',
  'effort',
  'smirk',
  'focused',
  'tired',
  'dead'
]);
export type ExpressionId = z.infer<typeof ExpressionIdSchema>;

export const ClipVariantSchema = z.object({
  id: z.string(),
  name: z.string(),
  baseClipId: z.string(),
  speed: z.number().min(0.2).max(2.5).default(1),
  strideLength: z.number().min(0.5).max(1.8).default(1),
  armSpread: z.number().min(0.5).max(1.8).default(1),
  posture: z.number().min(-1).max(1).default(0),
  energy: z.number().min(0.3).max(1.8).default(1),
  stanceWidth: z.number().min(0.6).max(1.6).default(1),
  mirror: z.boolean().default(false),
  inPlace: z.boolean().default(true)
});
export type ClipVariant = z.infer<typeof ClipVariantSchema>;

export const TreeGenModeSchema = z.enum(['tree', 'rock', 'mineral', 'grass', 'environment']);
export type TreeGenMode = z.infer<typeof TreeGenModeSchema>;

export const TreeGenSpecSchema = z.object({
  mode: TreeGenModeSchema.default('tree'),
  preset: z.string().default('English Oak'),
  seed: z.number().int().min(0).max(999999).default(334),
  heightM: z.number().min(0.2).max(45).default(8.5),
  habit: z
    .enum([
      'natural',
      'sapling',
      'old',
      'windswept',
      'winter',
      'dead',
      'charred',
      'lightning',
      'storm',
      'snow',
      'moss',
      'pollarded',
      'pruned',
      'uprooted'
    ])
    .default('natural'),
  qualityProfile: z.enum(['mobile', 'game', 'full']).default('game'),
  shaderStyle: z
    .enum(['realism', 'anime', 'sakura', 'woodcut', 'aurora', 'ember', 'copper', 'porcelain', 'gale'])
    .default('realism'),
  ageYears: z.number().min(0).max(180).default(0),
  windStrength: z.number().min(0).max(2.0).default(0.45),
  leafColor: z.string().default(''),
  tipColor: z.string().default(''),
  barkColor: z.string().default(''),
  rockVariant: z.enum(['natural', 'fractured', 'worn', 'polished']).default('natural'),
  rockWidth: z.number().min(0.3).max(6).default(1.8),
  rockDepth: z.number().min(0.3).max(6).default(1.6),
  roundness: z.number().min(0).max(1).default(0.48),
  fractures: z.number().min(0).max(1).default(0.35),
  lichen: z.number().min(0).max(1).default(0.22),
  crystalSize: z.number().min(0.4).max(2).default(1.05),
  clarity: z.number().min(0).max(1).default(0.72),
  grassPreset: z
    .enum(['meadow', 'lawn', 'pasture', 'tussock', 'prairie', 'sedge', 'woodland', 'alpine', 'dirt'])
    .default('meadow'),
  grassSoil: z.enum(['loam', 'sand', 'clay', 'gravel', 'litter', 'mud']).default('loam'),
  grassSize: z.number().int().min(2).max(8).default(5),
  grassDensity: z.number().int().min(0).max(300).default(124),
  biomeId: z
    .enum([
      'european_oak_grove',
      'alpine_conifer_trail',
      'japanese_sakura_garden',
      'mediterranean_olive_hill',
      'tropical_palm_clearing',
      'rocky_riverbank',
      'autumn_maple_woodland',
      'wildflower_meadow'
    ])
    .default('european_oak_grove'),
  treeCount: z.number().int().min(4).max(160).default(28),
  relief: z.number().min(0).max(1).default(0.36),
  trail: z.boolean().default(true),
  scatterRocks: z.boolean().default(true),
  collisionMode: z.enum(['none', 'trunk', 'limbs']).default('trunk')
});
export type TreeGenSpec = z.infer<typeof TreeGenSpecSchema>;

export const HumanoitRigProfileSchema = z.enum(['mixamo', 'mixamoColon', 'godot', 'ue5', 'unity']);
export type HumanoitRigProfile = z.infer<typeof HumanoitRigProfileSchema>;

export const HumanoitHairStyleSchema = z.enum([
  'none',
  'layered_waves',
  'anime_locks',
  'textured_bob',
  'side_part',
  'crew_cut',
  'buzz_cut',
  'high_ponytail',
  'hollywood_curls',
  'ringlets'
]);
export type HumanoitHairStyle = z.infer<typeof HumanoitHairStyleSchema>;

export const HumanoitSpecSchema = z.object({
  enabled: z.boolean().default(false),
  faceSculpt: z
    .object({
      noseLength: z.number().min(-1).max(1).default(0),
      noseBridge: z.number().min(-1).max(1).default(0),
      jawWidth: z.number().min(-1).max(1).default(0),
      chinLength: z.number().min(-1).max(1).default(0),
      cheekbones: z.number().min(-1).max(1).default(0),
      browRidge: z.number().min(-1).max(1).default(0),
      lipFullness: z.number().min(-1).max(1).default(0)
    })
    .default({
      noseLength: 0,
      noseBridge: 0,
      jawWidth: 0,
      chinLength: 0,
      cheekbones: 0,
      browRidge: 0,
      lipFullness: 0
    }),
  hair: z
    .object({
      style: HumanoitHairStyleSchema.default('none'),
      curlPreset: z.enum(['blowout', 'hollywood', 'beach', 'ringlets', 'coils']).default('hollywood'),
      length: z.number().min(0.4).max(1.8).default(1.0),
      volume: z.number().min(0.5).max(1.6).default(1.0),
      baseColor: z.string().default('#3b271c'),
      tipColor: z.string().default('#6b442a'),
      streakColor: z.string().default('#8b5cf6'),
      streakRatio: z.number().min(0).max(0.6).default(0.0)
    })
    .default({
      style: 'none',
      curlPreset: 'hollywood',
      length: 1.0,
      volume: 1.0,
      baseColor: '#3b271c',
      tipColor: '#6b442a',
      streakColor: '#8b5cf6',
      streakRatio: 0.0
    }),
  garment: z
    .object({
      top: z
        .enum(['none', 'foldover_sweater', 'tailored_jacket', 'fitted_crop', 'draped_tunic'])
        .default('none'),
      bottom: z
        .enum(['none', 'knife_pleated_skirt', 'tailored_trousers', 'athletic_shorts'])
        .default('none'),
      accessory: z.enum(['none', 'knee_ribbon_bow', 'silver_choker']).default('none'),
      pleatCount: z.number().int().min(8).max(32).default(16),
      pleatDepth: z.number().min(0.1).max(1.0).default(0.45),
      skirtLength: z.number().min(0.24).max(0.72).default(0.42),
      skirtFlare: z.number().min(0.05).max(0.65).default(0.28),
      topColor: z.string().default('#1e293b'),
      bottomColor: z.string().default('#334155'),
      accentColor: z.string().default('#38bdf8'),
      fabricWeave: z.enum(['wool_knit', 'twill', 'silk_satin', 'cotton', 'denim']).default('wool_knit')
    })
    .default({
      top: 'none',
      bottom: 'none',
      accessory: 'none',
      pleatCount: 16,
      pleatDepth: 0.45,
      skirtLength: 0.42,
      skirtFlare: 0.28,
      topColor: '#1e293b',
      bottomColor: '#334155',
      accentColor: '#38bdf8',
      fabricWeave: 'wool_knit'
    }),
  bodyTemplate: z.enum(['petite', 'athletic', 'stylized', 'anime', 'heroic']).default('athletic'),
  heightPinned: z.boolean().default(true),
  ageYears: z.number().min(18).max(85).default(28),
  variationSeed: z.number().int().min(0).max(999999).default(101),
  irisColor: z.string().default('#5b7c99'),
  nailLength: z.number().min(0).max(1).default(0.15),
  showMeasureGuide: z.boolean().default(false),
  poseFrozen: z.boolean().default(false),
  rigProfile: HumanoitRigProfileSchema.default('mixamo'),
  showLandmarks: z.boolean().default(false),
  companionUrl: z.string().default('http://localhost:5848')
});
export type HumanoitSpec = z.infer<typeof HumanoitSpecSchema>;

export const KimodoModelIdSchema = z.enum([
  'Kimodo-SOMA-RP-v1.2',
  'Kimodo-SOMA-RP-ArdyRep-v1.2',
  'Kimodo-SOMA-SEED-v1.1',
  'Kimodo-G1-RP-v1',
  'Kimodo-SMPLX-RP-v1'
]);
export type KimodoModelId = z.infer<typeof KimodoModelIdSchema>;

export const KimodoMotionSpecSchema = z.object({
  model: KimodoModelIdSchema.default('Kimodo-SOMA-RP-v1.2'),
  prompt: z.string().default('Character stands ready, jogs forward smoothly, slides low, and recovers into a balanced combat stance.'),
  durationSec: z.number().min(1).max(12).default(4.5),
  seed: z.number().int().min(0).max(999999).default(42),
  cfgWeight: z.number().min(1).max(8).default(3.5),
  pathPreset: z.enum(['in_place', 'forward_line', 'circle_patrol', 'zigzag_dodge']).default('in_place'),
  footSkateCleanup: z.boolean().default(true),
  inPlace: z.boolean().default(true),
  mirrorLR: z.boolean().default(false),
  tToAArmRelax: z.boolean().default(true),
  wristSocketAlign: z.boolean().default(true)
});
export type KimodoMotionSpec = z.infer<typeof KimodoMotionSpecSchema>;

export const AssetSpecSchema = z.object({
  id: z.string(),
  name: z.string(),
  version: z.number().int().min(1).default(1),
  parentVersionId: z.string().nullable().default(null),
  category: AssetCategorySchema,
  seed: z.number().int().default(42),
  engine: z
    .enum(['local_procedural', 'sculta', 'blender', 'humanoit', 'treegen', 'provider'])
    .default('local_procedural'),
  providerId: z.string().nullable().default(null),
  externalGlbUrl: z.string().nullable().default(null),
  externalTaskId: z.string().nullable().default(null),
  externalPrompt: z.string().nullable().default(null),
  rigFamily: RigFamilySchema.default('biped_plantigrade'),
  jointLimitProfile: JointLimitProfileSchema.default('anatomical'),
  style: StyleConfigSchema,
  measurements: BodyMeasurementsSchema,
  triangleTarget: z.number().int().min(300).max(120000).default(12000),
  engineProfile: EngineProfileIdSchema.default('web_threejs'),
  gear: GearSlotsSchema,
  treegen: TreeGenSpecSchema.optional(),
  humanoit: HumanoitSpecSchema.optional(),
  kimodo: KimodoMotionSpecSchema.optional(),
  selectedPackClipIds: z.array(z.string()).optional(),
  activeClipId: z.string().default('idle'),
  expression: ExpressionIdSchema.default('neutral'),
  handPoseLeft: HandPoseIdSchema.default('relaxed'),
  handPoseRight: HandPoseIdSchema.default('sword_grip'),
  dungeonTheme: DungeonThemeSchema.default('true_to_life'),
  goreLevel: GoreLevelSchema.default('off'),
  tags: z.array(z.string()).default([]),
  createdAt: z.string(),
  updatedAt: z.string()
});
export type AssetSpec = z.infer<typeof AssetSpecSchema>;

export const QACheckItemSchema = z.object({
  id: z.string(),
  label: z.string(),
  status: z.enum(['pass', 'warn', 'fail']),
  detail: z.string(),
  boneOrPart: z.string().optional(),
  frame: z.number().optional(),
  suggestedFix: z.string().optional()
});
export type QACheckItem = z.infer<typeof QACheckItemSchema>;

export const QAReportSchema = z.object({
  assetId: z.string(),
  version: z.number(),
  overall: z.enum(['pass', 'warn', 'fail']),
  checkedAt: z.string(),
  jointLimitProfile: JointLimitProfileSchema,
  checks: z.array(QACheckItemSchema)
});
export type QAReport = z.infer<typeof QAReportSchema>;

export const PerformanceMetricsSchema = z.object({
  triangles: z.number(),
  vertices: z.number(),
  bones: z.number(),
  maxInfluencesPerVertex: z.number(),
  blendShapes: z.number(),
  materials: z.number(),
  drawCalls: z.number(),
  estimatedGpuMemoryMb: z.number(),
  estimatedPackageSizeKb: z.number(),
  fps: z.number(),
  frameTimeMs: z.number(),
  slowest1PercentFps: z.number(),
  instanceCount: z.number(),
  profileStatus: z.enum(['pass', 'warn', 'fail'])
});
export type PerformanceMetrics = z.infer<typeof PerformanceMetricsSchema>;

export const ApprovalAnnotationSchema = z.object({
  id: z.string(),
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  note: z.string(),
  createdAt: z.string()
});
export type ApprovalAnnotation = z.infer<typeof ApprovalAnnotationSchema>;

export const ApprovalCardSchema = z.object({
  id: z.string(),
  title: z.string(),
  assetId: z.string().optional(),
  category: z.enum(['concept', 'model_3d', 'clip', 'palette', 'material', 'theme', 'note']),
  status: z.enum(['pending', 'approved', 'rejected', 'changes_requested']).default('pending'),
  thumbnailDataUrl: z.string().optional(),
  summary: z.string(),
  style: LookStyleSchema.optional(),
  theme: DungeonThemeSchema.optional(),
  reasons: z.array(z.string()).default([]),
  annotations: z.array(ApprovalAnnotationSchema).default([]),
  estimatedCostUsd: z.number().default(0),
  createdAt: z.string()
});
export type ApprovalCard = z.infer<typeof ApprovalCardSchema>;

export const ProjectDirectionSchema = z.object({
  version: z.number().int().min(1).default(1),
  lockedLook: LookStyleSchema.nullable().default(null),
  lockedProportions: ProportionPresetSchema.nullable().default(null),
  lockedTheme: DungeonThemeSchema.nullable().default(null),
  goreLevel: GoreLevelSchema.default('off'),
  palette: z.array(z.string()).default(['#3b82f6', '#f59e0b', '#10b981', '#1e293b']),
  rules: z.array(z.string()).default([]),
  updatedAt: z.string()
});
export type ProjectDirection = z.infer<typeof ProjectDirectionSchema>;

export interface EngineProfile {
  id: EngineProfileId;
  name: string;
  platform: 'web' | 'mobile' | 'desktop' | 'console';
  targetFps: number;
  maxTrianglesLod0: number;
  recommendedTrianglesLod0: number;
  maxBones: number;
  maxInfluences: number;
  maxDrawCalls: number;
  maxGpuMemoryMb: number;
  coordinateSystem: string;
  preferredFormat: 'glb' | 'fbx' | 'blend';
  docUrl: string;
  verifiedDate: string;
}

export const ENGINE_PROFILES: Record<EngineProfileId, EngineProfile> = {
  web_threejs: {
    id: 'web_threejs',
    name: 'Three.js (WebGL2)',
    platform: 'web',
    targetFps: 60,
    maxTrianglesLod0: 40000,
    recommendedTrianglesLod0: 12000,
    maxBones: 90,
    maxInfluences: 4,
    maxDrawCalls: 25,
    maxGpuMemoryMb: 64,
    coordinateSystem: 'Y-up, +Z forward, metres',
    preferredFormat: 'glb',
    docUrl: 'https://threejs.org/docs/',
    verifiedDate: '2026-12-27'
  },
  mobile_urp: {
    id: 'mobile_urp',
    name: 'Unity URP (Mobile)',
    platform: 'mobile',
    targetFps: 60,
    maxTrianglesLod0: 18000,
    recommendedTrianglesLod0: 12000,
    maxBones: 75,
    maxInfluences: 4,
    maxDrawCalls: 16,
    maxGpuMemoryMb: 48,
    coordinateSystem: 'Left-handed Y-up, +Z forward, metres',
    preferredFormat: 'fbx',
    docUrl: 'https://docs.unity3d.com/',
    verifiedDate: '2026-12-27'
  },
  desktop_unity_hdrp: {
    id: 'desktop_unity_hdrp',
    name: 'Unity HDRP (Desktop)',
    platform: 'desktop',
    targetFps: 60,
    maxTrianglesLod0: 90000,
    recommendedTrianglesLod0: 40000,
    maxBones: 130,
    maxInfluences: 4,
    maxDrawCalls: 40,
    maxGpuMemoryMb: 256,
    coordinateSystem: 'Left-handed Y-up, +Z forward, metres',
    preferredFormat: 'fbx',
    docUrl: 'https://docs.unity3d.com/',
    verifiedDate: '2026-12-27'
  },
  desktop_ue5: {
    id: 'desktop_ue5',
    name: 'Unreal Engine 5+',
    platform: 'desktop',
    targetFps: 60,
    maxTrianglesLod0: 120000,
    recommendedTrianglesLod0: 45000,
    maxBones: 130,
    maxInfluences: 4,
    maxDrawCalls: 48,
    maxGpuMemoryMb: 384,
    coordinateSystem: 'Left-handed Z-up, +X forward, cm (100x)',
    preferredFormat: 'fbx',
    docUrl: 'https://dev.epicgames.com/documentation/en-us/unreal-engine',
    verifiedDate: '2026-12-27'
  },
  godot_4: {
    id: 'godot_4',
    name: 'Godot 4.x',
    platform: 'desktop',
    targetFps: 60,
    maxTrianglesLod0: 65000,
    recommendedTrianglesLod0: 30000,
    maxBones: 130,
    maxInfluences: 4,
    maxDrawCalls: 32,
    maxGpuMemoryMb: 192,
    coordinateSystem: 'Right-handed Y-up, -Z forward, metres',
    preferredFormat: 'glb',
    docUrl: 'https://docs.godotengine.org/',
    verifiedDate: '2026-12-27'
  },
  babylon_js: {
    id: 'babylon_js',
    name: 'Babylon.js',
    platform: 'web',
    targetFps: 60,
    maxTrianglesLod0: 45000,
    recommendedTrianglesLod0: 15000,
    maxBones: 90,
    maxInfluences: 4,
    maxDrawCalls: 28,
    maxGpuMemoryMb: 80,
    coordinateSystem: 'Left-handed Y-up (glTF right-handed auto-converted)',
    preferredFormat: 'glb',
    docUrl: 'https://doc.babylonjs.com/',
    verifiedDate: '2026-12-27'
  }
};

export const BUNDLED_BASE_HUMANS = {
  male: {
    label: 'Tripo3D Male Base',
    glbUrl: '/models/tripo-base-male-rigged.glb',
    prompt: 'Realistic athletic bald adult male human base mesh in dark gray briefs, neutral A-pose, Mixamo 66-bone rig'
  },
  female: {
    label: 'Tripo3D Female Base',
    glbUrl: '/models/tripo-base-female-rigged.glb',
    prompt: 'Realistic athletic bald adult female human base mesh in charcoal sports bra and briefs, neutral A-pose, Mixamo 66-bone rig'
  },
  nordic: {
    label: 'Tripo3D Nordic Vanguard',
    glbUrl: '/models/tripo-nordic-vanguard-rigged.glb',
    prompt: 'Athletic bearded Nordic vanguard warrior man with braided dark hair, weathered facial features, and strong physique, symmetrical bare T-pose, Mixamo 65-bone rig'
  }
} as const;

export function createDefaultAssetSpec(overrides: Partial<AssetSpec> = {}): AssetSpec {
  const now = new Date().toISOString();
  const isHumanoidDefault = (overrides.category ?? 'character_humanoid') === 'character_humanoid';
  const defaultExternalGlb =
    overrides.externalGlbUrl !== undefined
      ? overrides.externalGlbUrl
      : isHumanoidDefault
        ? BUNDLED_BASE_HUMANS.male.glbUrl
        : null;
  const defaultGear =
    overrides.gear !== undefined
      ? overrides.gear
      : defaultExternalGlb
        ? {
            head: 'none' as const,
            shoulders: 'none' as const,
            torso: 'none' as const,
            back: 'none' as const,
            gloves: 'none' as const,
            belt: 'none' as const,
            legs: 'trousers' as const,
            footwear: 'barefoot' as const,
            mainHand: 'none' as const,
            offHand: 'none' as const
          }
        : {};
  return AssetSpecSchema.parse({
    id: overrides.id ?? `asset-${Math.random().toString(36).slice(2, 10)}`,
    name: overrides.name ?? (defaultExternalGlb ? BUNDLED_BASE_HUMANS.male.label : 'Hero Ranger'),
    version: overrides.version ?? 1,
    parentVersionId: overrides.parentVersionId ?? null,
    category: overrides.category ?? 'character_humanoid',
    seed: overrides.seed ?? 42,
    engine: overrides.engine ?? (defaultExternalGlb ? 'provider' : 'local_procedural'),
    providerId: overrides.providerId ?? (defaultExternalGlb ? 'tripo3d' : null),
    externalGlbUrl: defaultExternalGlb,
    externalTaskId: overrides.externalTaskId ?? (defaultExternalGlb ? 'bundled-tripo-male-base' : null),
    externalPrompt: overrides.externalPrompt ?? (defaultExternalGlb ? BUNDLED_BASE_HUMANS.male.prompt : null),
    rigFamily: overrides.rigFamily ?? 'biped_plantigrade',
    jointLimitProfile: overrides.jointLimitProfile ?? 'anatomical',
    style: overrides.style ?? {},
    measurements: overrides.measurements ?? {},
    triangleTarget: overrides.triangleTarget ?? 28000,
    engineProfile: overrides.engineProfile ?? 'web_threejs',
    gear: defaultGear,
    treegen: overrides.treegen,
    humanoit: overrides.humanoit,
    activeClipId: overrides.activeClipId ?? 'idle',
    expression: overrides.expression ?? 'neutral',
    handPoseLeft: overrides.handPoseLeft ?? 'relaxed',
    handPoseRight: overrides.handPoseRight ?? 'sword_grip',
    dungeonTheme: overrides.dungeonTheme ?? 'true_to_life',
    goreLevel: overrides.goreLevel ?? 'off',
    tags: overrides.tags ?? ['starter', 'hero', 'rigged-base'],
    createdAt: overrides.createdAt ?? now,
    updatedAt: overrides.updatedAt ?? now
  });
}
