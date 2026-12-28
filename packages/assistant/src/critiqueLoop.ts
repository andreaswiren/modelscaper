import {
  AssetSpecSchema,
  ENGINE_PROFILES,
  type AssetCategory,
  type AssetSpec,
  type DungeonTheme,
  type EngineProfileId,
  type ExpressionId,
  type GearSlots,
  type HandPoseId,
  type LookStyle,
  type PerformanceMetrics,
  type ProportionPreset
} from '@modelscaper/schema';
import {
  isLlmProviderConfigured,
  type LlmProviderId,
  type LlmProviderKeyConfig
} from './llmProviders';
import {
  DEFAULT_THRESHOLD_POLICY,
  globalTokenLedger,
  invokeLlmWithLedger,
  ThresholdExceededError,
  type ThresholdPolicy,
  type TokenUsageLedger
} from './tokenLedger';

export type CriticSpecialty = 'topology_qa' | 'art_direction' | 'game_rigging' | 'visual_quality' | 'custom';

export type External3DGeneratorBackend =
  | 'local_procedural'
  | 'tripo3d'
  | 'meshy'
  | 'sculta'
  | 'google_gnm';

export type AutoRigStrategy = 'tripo_then_local' | 'local_auto_rig' | 'provider_only' | 'skip';

export type ExternalRigType = 'biped' | 'quadruped' | 'avian' | 'hexapod' | 'octopod';

export interface ExternalMeshTelemetry {
  glbUrl: string;
  providerBackend: External3DGeneratorBackend;
  providerTaskId?: string | null;
  rigSource: 'embedded' | 'auto_rigged' | 'none';
  boneCount: number;
  hasMixamoMap: boolean;
  isTPoseDetected: boolean;
  armElevationDeg?: number;
  triangleCount: number;
  vertexCount: number;
  heightM: number;
  widthM: number;
  depthM: number;
  symmetryScore: number;
  creditsConsumed?: number;
  viewportSnapshotDataUrl?: string | null;
}

export interface RigAndAnimateStageResult {
  attempted: boolean;
  success: boolean;
  rigMethod: 'tripo_v3_mixamo' | 'meshy_humanoid' | 'local_auto_rigger' | 'embedded_rig' | 'skipped' | 'failed';
  riggedGlbUrl: string | null;
  rigTaskId?: string | null;
  boneCount: number;
  hasMixamoMap: boolean;
  activeClipId: string;
  verifiedClips: string[];
  creditsConsumed?: number;
  summary: string;
  error?: string;
}

export interface External3DGenerationBridge {
  generateModel: (args: {
    backend: Exclude<External3DGeneratorBackend, 'local_procedural'>;
    prompt: string;
    negativeConstraints: string[];
    round: number;
    maxRounds: number;
    priorTaskId?: string | null;
    priorIssues: CritiqueIssue[];
    refinementMode: 'fresh_prompt' | 'retexture';
    spec: AssetSpec;
    onProgress?: (stage: string, pct?: number) => void;
  }) => Promise<{
    glbUrl: string;
    taskId: string;
    providerLabel: string;
    creditsConsumed?: number;
    telemetry: ExternalMeshTelemetry;
    specPatch?: Partial<AssetSpec>;
  }>;
  rigAndAnimateModel?: (args: {
    backend: External3DGeneratorBackend;
    glbUrl: string;
    taskId?: string | null;
    rigStrategy: AutoRigStrategy;
    rigType: ExternalRigType;
    targetClipId: string;
    animationSuite: string[];
    spec: AssetSpec;
    onProgress?: (stage: string, pct?: number) => void;
  }) => Promise<RigAndAnimateStageResult>;
}

export interface ExternalGeneratorWorkflowOptions {
  backend: External3DGeneratorBackend;
  autoRigAndAnimate?: boolean;
  rigStrategy?: AutoRigStrategy;
  rigType?: ExternalRigType;
  targetClipId?: string;
  animationSuite?: string[];
  bridge?: External3DGenerationBridge;
}

export interface CriticAgentConfig {
  id: string;
  name: string;
  specialty: CriticSpecialty;
  enabled: boolean;
  systemPrompt: string;
  /** Optional LlmProviderKeyConfig.id; null/undefined uses deterministic offline critic */
  providerKeyId?: string | null;
  /** Optional override model ID on the assigned provider */
  model?: string | null;
  weight: number;
}

export interface GeneratorAgentConfig {
  providerKeyId?: string | null;
  model?: string | null;
  systemPrompt?: string;
}

export interface CritiqueIssue {
  severity: 'critical' | 'major' | 'minor';
  area: string;
  description: string;
  suggestedFix: string;
}

export interface CritiqueVerdict {
  criticId: string;
  criticName: string;
  specialty: CriticSpecialty;
  providerId: LlmProviderId | 'offline_qa';
  model: string;
  score: number;
  approved: boolean;
  summary: string;
  issues: CritiqueIssue[];
  suggestedToolPatch: Partial<AssetSpec>;
  sendBackToGenerator?: boolean;
  revisedPromptForGenerator?: string;
  recommendedRigType?: ExternalRigType;
  recommendedClipId?: string;
  executionMode: 'live_llm' | 'offline_deterministic';
  tokensUsed: number;
  costUsd: number;
  latencyMs: number;
}

export interface CritiqueToolCall {
  tool: string;
  args: Record<string, unknown>;
  result: string;
}

export interface CritiqueRoundResult {
  round: number;
  specBefore: AssetSpec;
  specAfter: AssetSpec;
  generatorSummary: string;
  generatorMode: 'live_llm' | 'offline_deterministic';
  generatorProvider: LlmProviderId | 'offline_generator';
  generatorModel: string;
  externalProviderBackend?: External3DGeneratorBackend;
  externalPromptSent?: string;
  externalTaskId?: string | null;
  externalGlbUrl?: string | null;
  externalTelemetry?: ExternalMeshTelemetry | null;
  sentBackToGenerator?: boolean;
  nextRefinementPrompt?: string;
  appliedPatch: Partial<AssetSpec>;
  toolCalls: CritiqueToolCall[];
  verdicts: CritiqueVerdict[];
  averageScore: number;
  allApproved: boolean;
  roundTokens: number;
  roundCostUsd: number;
  timestamp: string;
}

export interface CritiqueWorkflowConfig {
  prompt: string;
  initialSpec: AssetSpec;
  maxRounds?: number;
  minApprovalScore?: number;
  requireAllCriticsApproved?: boolean;
  generator?: GeneratorAgentConfig;
  externalGenerator?: ExternalGeneratorWorkflowOptions;
  critics?: CriticAgentConfig[];
  llmProviders?: LlmProviderKeyConfig[];
  thresholdPolicy?: ThresholdPolicy;
  ledger?: TokenUsageLedger;
  metrics?: PerformanceMetrics;
  fallbackToOfflineOnError?: boolean;
  onRoundComplete?: (round: CritiqueRoundResult) => void;
  onStageProgress?: (stage: string, pct?: number) => void;
}

export interface CritiqueWorkflowResult {
  workflowId: string;
  prompt: string;
  modelGeneratorBackend: External3DGeneratorBackend;
  status: 'approved' | 'max_rounds_reached' | 'threshold_blocked' | 'error';
  initialSpec: AssetSpec;
  finalSpec: AssetSpec;
  finalGlbUrl?: string | null;
  riggingStage?: RigAndAnimateStageResult;
  rounds: CritiqueRoundResult[];
  finalScore: number;
  totalTokens: number;
  totalCostUsd: number;
  errorMessage?: string;
}

export const DEFAULT_CRITIC_AGENTS: CriticAgentConfig[] = [
  {
    id: 'critic-topology-qa',
    name: 'Topology & QA Critic',
    specialty: 'topology_qa',
    enabled: true,
    providerKeyId: null,
    model: null,
    weight: 1.0,
    systemPrompt:
      'You are a Principal Technical Artist reviewing a ModelScaper AssetSpec for triangle budget compliance, LOD detail level, engine profile limits (Three.js/URP/HDRP/UE5/Godot), scale in metres, and draw-call efficiency. Return strict JSON with score (1-10), approved, summary, issues[], and suggestedToolPatch.'
  },
  {
    id: 'critic-art-direction',
    name: 'Art Direction Critic',
    specialty: 'art_direction',
    enabled: true,
    providerKeyId: null,
    model: null,
    weight: 1.0,
    systemPrompt:
      'You are an Art Director reviewing a ModelScaper AssetSpec for look-style shader consistency (cel steps, outlines, eye scale, rim light), silhouette readability, gear loadout cohesion, and color palette contrast against the user prompt. Return strict JSON with score (1-10), approved, summary, issues[], and suggestedToolPatch.'
  },
  {
    id: 'critic-game-rigging',
    name: 'Game Rigging Critic',
    specialty: 'game_rigging',
    enabled: true,
    providerKeyId: null,
    model: null,
    weight: 1.0,
    systemPrompt:
      'You are a Lead Character TD reviewing a ModelScaper AssetSpec for rigFamily vs category alignment, jointLimitProfile safety, weapon-to-hand-pose grip matching, clip compatibility, and anatomical measurement ratios. Return strict JSON with score (1-10), approved, summary, issues[], and suggestedToolPatch.'
  },
  {
    id: 'critic-visual-quality',
    name: 'Visual Quality Reviewer',
    specialty: 'visual_quality',
    enabled: true,
    providerKeyId: null,
    model: null,
    weight: 1.15,
    systemPrompt:
      'You are a Ruthless AAA Visual Quality Reviewer inspecting every newly created 3D asset & Sculta-forged gear loadout for silhouette quality (rejecting primitive blobs/round cylinders), PBR surface richness (metal/leather/cloth/chainmail contrast), gear-to-body alignment (headwear, boots, greaves, cuirass, pauldrons, weapons), full coverage without awkward gaps, and grounded Y=0 stance. Return strict JSON with score (1-10), approved, summary, issues[], and suggestedToolPatch.'
  }
];

export function createDefaultCriticAgents(): CriticAgentConfig[] {
  return DEFAULT_CRITIC_AGENTS.map((c) => ({ ...c }));
}

export function mergeAssetSpecPatch(base: AssetSpec, patch: Partial<AssetSpec>): AssetSpec {
  const merged = {
    ...base,
    ...patch,
    style: patch.style ? { ...base.style, ...patch.style } : base.style,
    measurements: patch.measurements ? { ...base.measurements, ...patch.measurements } : base.measurements,
    gear: patch.gear ? { ...base.gear, ...patch.gear } : base.gear,
    tags: patch.tags ?? base.tags,
    version: base.version + 1,
    parentVersionId: `${base.id}-v${base.version}`,
    updatedAt: new Date().toISOString()
  };

  const parsed = AssetSpecSchema.safeParse(merged);
  if (parsed.success) {
    return parsed.data;
  }

  // Fallback field-by-field sanitization if an LLM supplied a partial invalid enum
  const safeCandidate: AssetSpec = {
    ...base,
    name: typeof patch.name === 'string' && patch.name.trim() ? patch.name.trim() : base.name,
    version: base.version + 1,
    parentVersionId: `${base.id}-v${base.version}`,
    updatedAt: new Date().toISOString()
  };

  const tryField = <K extends keyof AssetSpec>(key: K, value: unknown) => {
    if (value === undefined) return;
    const trial = { ...safeCandidate, [key]: value };
    const check = AssetSpecSchema.safeParse(trial);
    if (check.success) {
      (safeCandidate as Record<string, unknown>)[key] = check.data[key];
    }
  };

  tryField('category', patch.category);
  tryField('rigFamily', patch.rigFamily);
  tryField('jointLimitProfile', patch.jointLimitProfile);
  tryField('engineProfile', patch.engineProfile);
  tryField('triangleTarget', patch.triangleTarget);
  tryField('activeClipId', patch.activeClipId);
  tryField('expression', patch.expression);
  tryField('handPoseLeft', patch.handPoseLeft);
  tryField('handPoseRight', patch.handPoseRight);
  tryField('dungeonTheme', patch.dungeonTheme);
  tryField('goreLevel', patch.goreLevel);

  if (patch.style && typeof patch.style === 'object') {
    for (const [k, v] of Object.entries(patch.style)) {
      const trial = { ...safeCandidate, style: { ...safeCandidate.style, [k]: v } };
      const check = AssetSpecSchema.safeParse(trial);
      if (check.success) safeCandidate.style = check.data.style;
    }
  }
  if (patch.measurements && typeof patch.measurements === 'object') {
    for (const [k, v] of Object.entries(patch.measurements)) {
      const trial = { ...safeCandidate, measurements: { ...safeCandidate.measurements, [k]: v } };
      const check = AssetSpecSchema.safeParse(trial);
      if (check.success) safeCandidate.measurements = check.data.measurements;
    }
  }
  if (patch.gear && typeof patch.gear === 'object') {
    for (const [k, v] of Object.entries(patch.gear)) {
      const trial = { ...safeCandidate, gear: { ...safeCandidate.gear, [k]: v } };
      const check = AssetSpecSchema.safeParse(trial);
      if (check.success) safeCandidate.gear = check.data.gear;
    }
  }

  return safeCandidate;
}

function deepMergePatches(patches: Partial<AssetSpec>[]): Partial<AssetSpec> {
  const combined: Partial<AssetSpec> = {};
  for (const p of patches) {
    if (!p || typeof p !== 'object') continue;
    const prevStyle = combined.style;
    const prevMeasurements = combined.measurements;
    const prevGear = combined.gear;
    Object.assign(combined, p);
    if (prevStyle || p.style) {
      combined.style = { ...(prevStyle ?? {}), ...(p.style ?? {}) } as AssetSpec['style'];
    }
    if (prevMeasurements || p.measurements) {
      combined.measurements = {
        ...(prevMeasurements ?? {}),
        ...(p.measurements ?? {})
      } as AssetSpec['measurements'];
    }
    if (prevGear || p.gear) {
      combined.gear = { ...(prevGear ?? {}), ...(p.gear ?? {}) } as GearSlots;
    }
  }
  return combined;
}

function extractJsonBlock(raw: string): Record<string, unknown> | null {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  try {
    const parsed = JSON.parse(candidate) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  } catch {
    const start = candidate.indexOf('{');
    const end = candidate.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        const parsed = JSON.parse(candidate.slice(start, end + 1)) as unknown;
        return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
      } catch {
        return null;
      }
    }
    return null;
  }
}

function resolveProviderConfig(
  providerKeyId: string | null | undefined,
  providers: LlmProviderKeyConfig[]
): LlmProviderKeyConfig | undefined {
  if (!providerKeyId) return undefined;
  const found = providers.find((p) => p.id === providerKeyId);
  if (found && isLlmProviderConfigured(found)) return found;
  return undefined;
}

/**
 * Deterministic prompt-to-patch synthesizer for offline Round 1 generation.
 */
function synthesizeOfflineInitialPatch(prompt: string, current: AssetSpec): {
  patch: Partial<AssetSpec>;
  summary: string;
  toolCalls: CritiqueToolCall[];
} {
  const lower = prompt.toLowerCase();
  const patch: Partial<AssetSpec> = {};
  const stylePatch: Partial<AssetSpec['style']> = {};
  const measPatch: Partial<AssetSpec['measurements']> = {};
  const gearPatch: Partial<GearSlots> = {};
  const toolCalls: CritiqueToolCall[] = [];

  // Category detection
  let category: AssetCategory | undefined;
  if (lower.includes('wolf') || lower.includes('quadruped') || lower.includes('hound') || lower.includes('dog')) {
    category = 'character_quadruped';
    patch.name = 'Timber Wolf';
  } else if (lower.includes('dungeon') || lower.includes('crypt') || lower.includes('corridor')) {
    category = 'dungeon';
    patch.name = '5-Room Dungeon Course';
  } else if (lower.includes('tree') || lower.includes('oak') || lower.includes('forest')) {
    category = 'tree';
    patch.name = 'Seeded Oak Tree';
  } else if (lower.includes('grass') || lower.includes('meadow')) {
    category = 'grass_field';
    patch.name = 'Reactive Meadow Grass';
  } else if (lower.includes('house') || lower.includes('cottage')) {
    category = 'house';
    patch.name = 'Timber Cottage';
  } else if (lower.includes('cart') || lower.includes('wagon')) {
    category = 'cart';
    patch.name = 'Rolling Wooden Cart';
  } else if (lower.includes('door') || lower.includes('gate')) {
    category = 'door';
    patch.name = 'Hinged Oak Door';
  } else if (lower.includes('boulder') || lower.includes('stone') || lower.includes('rock')) {
    category = 'stone';
    patch.name = 'Mossy Boulder';
  } else if (
    lower.includes('dwarf') ||
    lower.includes('knight') ||
    lower.includes('ranger') ||
    lower.includes('mage') ||
    lower.includes('warrior') ||
    lower.includes('hero') ||
    lower.includes('smith') ||
    lower.includes('cyber') ||
    lower.includes('character') ||
    lower.includes('human')
  ) {
    category = 'character_humanoid';
    if (lower.includes('dwarf') && lower.includes('smith')) patch.name = 'Dwarf Smith';
    else if (lower.includes('dwarf')) patch.name = 'Dwarf Vanguard';
    else if (lower.includes('knight') || lower.includes('paladin')) patch.name = 'Iron Knight';
    else if (lower.includes('mage') || lower.includes('wizard')) patch.name = 'Arcane Mage';
    else if (lower.includes('cyber') || lower.includes('sci-fi')) patch.name = 'Cyber Operative';
    else if (lower.includes('ranger') || lower.includes('archer')) patch.name = 'Forest Ranger';
  }

  if (category) {
    patch.category = category;
    toolCalls.push({
      tool: 'create_asset',
      args: { category, name: patch.name ?? current.name },
      result: `Drafted ${patch.name ?? current.name} (${category})`
    });
  }

  // Look style
  const lookMap: [string, LookStyle][] = [
    ['anime', 'anime'],
    ['manga', 'manga'],
    ['cartoon', 'cartoon'],
    ['cel', 'cel_shaded'],
    ['soft', 'soft'],
    ['painterly', 'painterly'],
    ['low poly', 'low_poly_retro'],
    ['low-poly', 'low_poly_retro'],
    ['realistic', 'true_to_life'],
    ['true to life', 'true_to_life']
  ];
  for (const [kw, look] of lookMap) {
    if (lower.includes(kw)) {
      stylePatch.look = look;
      toolCalls.push({ tool: 'modify_asset', args: { look }, result: `Applied look style "${look}"` });
      break;
    }
  }

  // Proportions & Measurements
  if (lower.includes('chibi')) {
    stylePatch.proportions = 'chibi';
    measPatch.heightM = 1.12;
    measPatch.headToBodyRatio = 3.2;
  } else if (lower.includes('dwarf') || lower.includes('stocky')) {
    stylePatch.proportions = 'heroic';
    measPatch.heightM = 1.34;
    measPatch.shoulderWidthM = 0.62;
    measPatch.chestM = 1.18;
    measPatch.weightKg = 92;
  } else if (lower.includes('heroic') || lower.includes('tall') || lower.includes('giant')) {
    stylePatch.proportions = 'heroic';
    measPatch.heightM = lower.includes('giant') ? 2.25 : 1.92;
    measPatch.shoulderWidthM = 0.56;
  }

  // Engine profile
  const engineMap: [string, EngineProfileId][] = [
    ['mobile', 'mobile_urp'],
    ['urp', 'mobile_urp'],
    ['ue5', 'desktop_ue5'],
    ['unreal', 'desktop_ue5'],
    ['hdrp', 'desktop_unity_hdrp'],
    ['godot', 'godot_4'],
    ['babylon', 'babylon_js'],
    ['three', 'web_threejs'],
    ['web', 'web_threejs']
  ];
  for (const [kw, engineProfile] of engineMap) {
    if (lower.includes(kw)) {
      patch.engineProfile = engineProfile;
      toolCalls.push({
        tool: 'modify_asset',
        args: { engineProfile },
        result: `Targeted engine profile ${ENGINE_PROFILES[engineProfile].name}`
      });
      break;
    }
  }

  // Gear & Weapons
  if (lower.includes('greatsword')) gearPatch.mainHand = 'greatsword';
  else if (lower.includes('hammer') || lower.includes('smith')) gearPatch.mainHand = 'war_hammer';
  else if (lower.includes('axe')) gearPatch.mainHand = 'battle_axe';
  else if (lower.includes('bow') || lower.includes('archer')) gearPatch.mainHand = 'bow';
  else if (lower.includes('rifle') || lower.includes('gun')) gearPatch.mainHand = 'rifle';
  else if (lower.includes('staff') || lower.includes('mage') || lower.includes('wizard')) gearPatch.mainHand = 'staff';
  else if (lower.includes('dagger') || lower.includes('rogue')) gearPatch.mainHand = 'dagger';
  else if (lower.includes('sword') || lower.includes('knight')) gearPatch.mainHand = 'sword';

  if (lower.includes('shield')) gearPatch.offHand = 'shield';
  else if (lower.includes('spellbook')) gearPatch.offHand = 'spellbook';
  else if (lower.includes('torch')) gearPatch.offHand = 'torch';

  if (lower.includes('knight') || lower.includes('armor') || lower.includes('plate')) {
    gearPatch.head = 'helm';
    gearPatch.torso = 'cuirass';
    gearPatch.shoulders = 'steel_pauldrons';
    gearPatch.gloves = 'steel_gauntlets';
    gearPatch.legs = 'plate_greaves';
    gearPatch.footwear = 'sabatons';
  } else if (lower.includes('mage') || lower.includes('wizard')) {
    gearPatch.head = 'wizard_hat';
    gearPatch.torso = 'mage_robe';
    gearPatch.gloves = 'mage_wraps';
    gearPatch.back = 'cape';
    gearPatch.cape = true;
  } else if (lower.includes('cyber') || lower.includes('sci-fi')) {
    gearPatch.head = 'visor';
    gearPatch.torso = 'exo_vest';
    gearPatch.shoulders = 'cyber_pads';
    gearPatch.gloves = 'cyber_gloves';
    gearPatch.footwear = 'cyber_boots';
    gearPatch.back = 'jetpack';
    gearPatch.primaryColor = '#0ea5e9';
    gearPatch.accentColor = '#f43f5e';
  } else if (lower.includes('ranger') || lower.includes('archer')) {
    gearPatch.head = 'hood';
    gearPatch.torso = 'ranger_coat';
    gearPatch.back = 'quiver';
    gearPatch.primaryColor = '#15803d';
    gearPatch.accentColor = '#b45309';
  }

  if (Object.keys(gearPatch).length > 0) {
    patch.gear = gearPatch as GearSlots;
    toolCalls.push({ tool: 'equip_gear', args: gearPatch, result: `Equipped ${Object.keys(gearPatch).join(', ')}` });
  }

  // Dungeon theme
  const themeMap: [string, DungeonTheme][] = [
    ['cyberpunk', 'cyberpunk'],
    ['hell', 'hell'],
    ['space', 'space_station_bright'],
    ['ice', 'ice'],
    ['ruin', 'ancient_ruin'],
    ['haunted', 'haunted'],
    ['dark', 'dark']
  ];
  for (const [kw, theme] of themeMap) {
    if (lower.includes(kw)) {
      patch.dungeonTheme = theme;
      toolCalls.push({ tool: 'apply_theme', args: { theme }, result: `Applied theme "${theme}"` });
      break;
    }
  }

  // Expression
  const exprList: ExpressionId[] = ['angry', 'happy', 'sad', 'focused', 'smirk', 'surprised', 'afraid', 'pain'];
  for (const expr of exprList) {
    if (lower.includes(expr)) {
      patch.expression = expr;
      toolCalls.push({ tool: 'set_expression', args: { expression: expr }, result: `Expression set to ${expr}` });
      break;
    }
  }

  // Clip
  if (lower.includes('combo') || lower.includes('slash')) patch.activeClipId = 'sword_combo_3';
  else if (lower.includes('spell') || lower.includes('cast')) patch.activeClipId = 'spell_charged_cast';
  else if (lower.includes('sprint')) patch.activeClipId = 'sprint';
  else if (lower.includes('run')) patch.activeClipId = 'run';
  else if (lower.includes('walk')) patch.activeClipId = 'walk';

  if (Object.keys(stylePatch).length > 0) patch.style = stylePatch as AssetSpec['style'];
  if (Object.keys(measPatch).length > 0) patch.measurements = measPatch as AssetSpec['measurements'];

  return {
    patch,
    summary:
      toolCalls.length > 0
        ? `Synthesized initial AssetSpec draft from prompt (${toolCalls.length} tool operations).`
        : 'Prepared baseline AssetSpec draft for multi-agent critique review.',
    toolCalls
  };
}

/**
 * Deterministic offline QA critic evaluators — zero API keys required!
 */
interface ExternalCriticContext {
  backend: External3DGeneratorBackend;
  promptSent: string;
  telemetry: ExternalMeshTelemetry;
}

function evaluateOfflineCritic(
  critic: CriticAgentConfig,
  spec: AssetSpec,
  prompt: string,
  minApprovalScore: number,
  metrics?: PerformanceMetrics,
  externalContext?: ExternalCriticContext
): CritiqueVerdict {
  const startedAt = Date.now();
  const issues: CritiqueIssue[] = [];
  const suggestedToolPatch: Partial<AssetSpec> = {};
  let score = 9.4;

  if (critic.specialty === 'topology_qa') {
    const profile = ENGINE_PROFILES[spec.engineProfile];
    const target = spec.triangleTarget;

    if (target > profile.maxTrianglesLod0) {
      score -= 3.2;
      issues.push({
        severity: 'critical',
        area: 'triangle_budget',
        description: `Triangle target (${target.toLocaleString()}) exceeds ${profile.name} hard cap (${profile.maxTrianglesLod0.toLocaleString()}).`,
        suggestedFix: `Clamp triangleTarget to ${profile.recommendedTrianglesLod0.toLocaleString()} for LOD0 compliance.`
      });
      suggestedToolPatch.triangleTarget = profile.recommendedTrianglesLod0;
    } else if (target > profile.recommendedTrianglesLod0 * 1.15) {
      score -= 1.6;
      issues.push({
        severity: 'major',
        area: 'triangle_budget',
        description: `Triangle target (${target.toLocaleString()}) is above ${profile.name} recommended LOD0 budget (${profile.recommendedTrianglesLod0.toLocaleString()}).`,
        suggestedFix: `Tighten triangleTarget to ${profile.recommendedTrianglesLod0.toLocaleString()} to keep 60 FPS headroom.`
      });
      suggestedToolPatch.triangleTarget = profile.recommendedTrianglesLod0;
    }

    if (spec.engineProfile === 'mobile_urp' && spec.style.detailLevel === 'hero') {
      score -= 1.4;
      issues.push({
        severity: 'major',
        area: 'detail_level',
        description: 'Hero detail level on Mobile URP risks exceeding the 75-bone and 16-draw-call mobile budget.',
        suggestedFix: 'Switch style.detailLevel to "standard" for mobile deployment.'
      });
      suggestedToolPatch.style = {
        ...(suggestedToolPatch.style ?? {}),
        detailLevel: 'standard'
      } as AssetSpec['style'];
    }

    if (metrics && metrics.triangles > profile.maxTrianglesLod0) {
      score -= 1.2;
      issues.push({
        severity: 'major',
        area: 'measured_tris',
        description: `Measured scene geometry (${metrics.triangles.toLocaleString()} tris) exceeds ${profile.name} budget.`,
        suggestedFix: `Target ${profile.recommendedTrianglesLod0.toLocaleString()} tris and Standard detail level.`
      });
      suggestedToolPatch.triangleTarget = Math.min(spec.triangleTarget, profile.recommendedTrianglesLod0);
    }

    if (spec.measurements.heightM < 0.5 || spec.measurements.heightM > 3.5) {
      score -= 1.5;
      issues.push({
        severity: 'major',
        area: 'scale_metres',
        description: `Height (${spec.measurements.heightM}m) is outside standard game character scale (0.5m–3.5m).`,
        suggestedFix: 'Normalize heightM to 1.75m.'
      });
      suggestedToolPatch.measurements = { heightM: 1.75 } as AssetSpec['measurements'];
    }
  } else if (critic.specialty === 'art_direction') {
    const look = spec.style.look;
    const styleFix: Partial<AssetSpec['style']> = {};
    const gearFix: Partial<GearSlots> = {};

    if (look === 'anime') {
      if (spec.style.shadeSteps > 3 || spec.style.outlineWidth < 0.8 || spec.style.eyeScale < 1.3) {
        score -= 2.1;
        issues.push({
          severity: 'major',
          area: 'anime_shader_tuning',
          description: `Anime look needs 2 cel shade steps, crisp outline (~1.1px), and expressive eyeScale (~1.6), currently steps=${spec.style.shadeSteps}, outline=${spec.style.outlineWidth}, eyes=${spec.style.eyeScale}.`,
          suggestedFix: 'Tune shadeSteps=2, outlineWidth=1.1, outlineColor="#36223d", eyeScale=1.6, rimLight=0.65.'
        });
        Object.assign(styleFix, {
          shadeSteps: 2,
          outlineWidth: 1.1,
          outlineColor: '#36223d',
          eyeScale: 1.6,
          rimLight: 0.65
        });
      }
    } else if (look === 'manga') {
      if (spec.style.shadeSteps !== 2 || spec.style.outlineWidth < 1.6) {
        score -= 2.0;
        issues.push({
          severity: 'major',
          area: 'manga_ink_contrast',
          description: 'Manga look requires bold ink linework (>=1.8) and 2-step screentone contrast.',
          suggestedFix: 'Set shadeSteps=2, outlineWidth=1.9, outlineColor="#09090b", shadowSoftness=0.1.'
        });
        Object.assign(styleFix, {
          shadeSteps: 2,
          outlineWidth: 1.9,
          outlineColor: '#09090b',
          shadowSoftness: 0.1
        });
      }
    } else if (look === 'true_to_life' || look === 'soft') {
      if (spec.style.outlineWidth > 0.05) {
        score -= 1.8;
        issues.push({
          severity: 'major',
          area: 'outline_mismatch',
          description: `"${look}" look should not use ink outlines (currently outlineWidth=${spec.style.outlineWidth}).`,
          suggestedFix: 'Set outlineWidth=0 and smooth shadowSoftness.'
        });
        Object.assign(styleFix, {
          outlineWidth: 0,
          shadeSteps: look === 'true_to_life' ? 6 : 5,
          shadowSoftness: look === 'soft' ? 0.65 : 0.4
        });
      }
    } else if (look === 'cartoon' || look === 'cel_shaded') {
      if (spec.style.outlineWidth < 1.3 || spec.style.exaggeration < 0.35) {
        score -= 1.6;
        issues.push({
          severity: 'minor',
          area: 'stylized_silhouette',
          description: 'Stylized cartoon/cel silhouette benefits from bolder outline and slightly stronger exaggeration.',
          suggestedFix: 'Set outlineWidth=1.6, shadeSteps=3, exaggeration=0.45.'
        });
        Object.assign(styleFix, { outlineWidth: 1.6, shadeSteps: 3, exaggeration: 0.45 });
      }
    }

    // Palette & silhouette harmony
    if (spec.gear.primaryColor.toLowerCase() === spec.gear.accentColor.toLowerCase()) {
      score -= 1.2;
      issues.push({
        severity: 'minor',
        area: 'color_contrast',
        description: 'Primary and accent colors are identical, flattening focal hierarchy.',
        suggestedFix: 'Assign a complementary warm gold/amber accent color.'
      });
      gearFix.accentColor = '#f59e0b';
    }

    const lowerPrompt = prompt.toLowerCase();
    if (
      spec.category === 'character_humanoid' &&
      (lowerPrompt.includes('dwarf') || lowerPrompt.includes('smith')) &&
      spec.gear.shoulders === 'none'
    ) {
      score -= 1.4;
      issues.push({
        severity: 'major',
        area: 'silhouette_readability',
        description: 'Dwarf smith silhouette lacks shoulder armor mass to balance heavy weaponry.',
        suggestedFix: 'Equip steel_pauldrons and utility_belt for iconic broad-shouldered silhouette.'
      });
      gearFix.shoulders = 'steel_pauldrons';
      gearFix.belt = 'utility_belt';
    }

    if (Object.keys(styleFix).length > 0) {
      suggestedToolPatch.style = styleFix as AssetSpec['style'];
    }
    if (Object.keys(gearFix).length > 0) {
      suggestedToolPatch.gear = gearFix as GearSlots;
    }
  } else if (critic.specialty === 'game_rigging') {
    if (spec.category === 'character_quadruped' && !spec.rigFamily.startsWith('quadruped_')) {
      score -= 3.5;
      issues.push({
        severity: 'critical',
        area: 'rig_family_mismatch',
        description: `Quadruped asset uses incompatible rigFamily "${spec.rigFamily}".`,
        suggestedFix: 'Switch rigFamily to "quadruped_canine" and quadruped locomotion clip.'
      });
      suggestedToolPatch.rigFamily = 'quadruped_canine';
      if (spec.activeClipId.includes('sword') || spec.activeClipId.includes('bow') || spec.activeClipId.includes('spell')) {
        suggestedToolPatch.activeClipId = 'quad_trot';
      }
    } else if (spec.category === 'character_humanoid' && !spec.rigFamily.startsWith('biped_')) {
      score -= 3.0;
      issues.push({
        severity: 'critical',
        area: 'rig_family_mismatch',
        description: `Humanoid asset uses non-biped rigFamily "${spec.rigFamily}".`,
        suggestedFix: 'Switch rigFamily to "biped_plantigrade".'
      });
      suggestedToolPatch.rigFamily = 'biped_plantigrade';
    }

    if (spec.jointLimitProfile === 'unlimited') {
      score -= 2.0;
      const desired = spec.style.look === 'true_to_life' ? 'anatomical' : 'stylised';
      issues.push({
        severity: 'major',
        area: 'joint_limits',
        description: 'Joint limit profile is set to "unlimited", risking knee/elbow hyperextension in game retargeting.',
        suggestedFix: `Clamp jointLimitProfile to "${desired}".`
      });
      suggestedToolPatch.jointLimitProfile = desired;
    }

    if (spec.category === 'character_humanoid') {
      const expectedRightGrip: Record<GearSlots['mainHand'], HandPoseId> = {
        none: 'relaxed',
        sword: 'sword_grip',
        dagger: 'sword_grip',
        greatsword: 'two_hand_grip',
        battle_axe: 'two_hand_grip',
        war_hammer: 'two_hand_grip',
        bow: 'bow_grip',
        rifle: 'two_hand_grip',
        staff: 'staff_grip'
      };
      const targetGrip = expectedRightGrip[spec.gear.mainHand];
      if (spec.handPoseRight !== targetGrip) {
        score -= 1.5;
        issues.push({
          severity: 'major',
          area: 'weapon_grip_alignment',
          description: `Main hand weapon "${spec.gear.mainHand}" does not match handPoseRight "${spec.handPoseRight}".`,
          suggestedFix: `Set handPoseRight to "${targetGrip}" so fingers wrap the weapon handle cleanly.`
        });
        suggestedToolPatch.handPoseRight = targetGrip;
      }

      if ((spec.gear.offHand === 'shield' || spec.gear.offHand === 'buckler') && spec.handPoseLeft !== 'shield_grip') {
        score -= 1.1;
        issues.push({
          severity: 'minor',
          area: 'offhand_grip_alignment',
          description: `Off-hand "${spec.gear.offHand}" paired with "${spec.handPoseLeft}" instead of "shield_grip".`,
          suggestedFix: 'Set handPoseLeft to "shield_grip".'
        });
        suggestedToolPatch.handPoseLeft = 'shield_grip';
      }

      if (spec.gear.mainHand === 'bow' && spec.activeClipId === 'idle') {
        score -= 0.8;
        issues.push({
          severity: 'minor',
          area: 'clip_showcase',
          description: 'Equipped bow can be verified better with a bow draw-and-release animation clip.',
          suggestedFix: 'Set activeClipId to "bow_draw_release".'
        });
        suggestedToolPatch.activeClipId = 'bow_draw_release';
      }
    }
  } else if (critic.specialty === 'visual_quality') {
    // Visual Quality Reviewer: checks gear silhouette cohesion, full-body armor coverage, material contrast & grounding
    if (spec.category === 'character_humanoid') {
      const hasTorsoArmor = spec.gear.torso === 'cuirass' || spec.gear.torso === 'chainmail' || spec.gear.torso === 'exo_vest';
      if (hasTorsoArmor && spec.gear.footwear === 'barefoot') {
        score -= 1.6;
        issues.push({
          severity: 'major',
          area: 'visual_coverage_footwear',
          description: `Character wears armored torso ("${spec.gear.torso}") while barefoot, breaking visual cohesion.`,
          suggestedFix: 'Equip matching boots or sabatons.'
        });
        suggestedToolPatch.gear = {
          ...spec.gear,
          footwear: spec.gear.torso === 'cuirass' ? 'sabatons' : spec.gear.torso === 'exo_vest' ? 'cyber_boots' : 'boots'
        };
      }
      if (spec.gear.torso === 'cuirass' && spec.gear.legs === 'trousers') {
        score -= 1.2;
        issues.push({
          severity: 'major',
          area: 'visual_coverage_legs',
          description: 'Plate cuirass paired with basic cloth trousers leaves armor silhouette unbalanced.',
          suggestedFix: 'Pair cuirass with "plate_greaves" for full thigh-and-shin armored silhouette.'
        });
        suggestedToolPatch.gear = {
          ...(suggestedToolPatch.gear ?? spec.gear),
          legs: 'plate_greaves'
        };
      }
      if (spec.gear.primaryColor.toLowerCase() === spec.gear.accentColor.toLowerCase()) {
        score -= 1.1;
        issues.push({
          severity: 'minor',
          area: 'material_contrast',
          description: 'Primary and accent trim colors are identical, flattening PBR trim readability.',
          suggestedFix: 'Use a contrasting trim accent color (e.g. burnished gold #f59e0b).'
        });
        suggestedToolPatch.gear = {
          ...(suggestedToolPatch.gear ?? spec.gear),
          accentColor: '#f59e0b'
        };
      }
    }
    if (metrics && metrics.triangles > ENGINE_PROFILES[spec.engineProfile].maxTrianglesLod0) {
      score -= 1.2;
      issues.push({
        severity: 'major',
        area: 'visual_lod_budget',
        description: `Rendered mesh (${metrics.triangles.toLocaleString()} tris) exceeds ${spec.engineProfile} LOD0 cap.`,
        suggestedFix: 'Keep gear tessellation balanced within target engine triangle budget.'
      });
    }
  } else {
    // Custom offline critic checks basic prompt alignment & overall coherence
    if (spec.tags.length === 0) {
      score -= 1.0;
      issues.push({
        severity: 'minor',
        area: 'metadata_tags',
        description: 'AssetSpec has no search tags for library indexing.',
        suggestedFix: 'Add descriptive tags derived from asset category and look style.'
      });
      suggestedToolPatch.tags = [spec.category, spec.style.look, 'reviewed'];
    }
  }

  let sendBackToGenerator = false;
  let revisedPromptForGenerator: string | undefined;

  if (externalContext?.telemetry) {
    const t = externalContext.telemetry;
    if (critic.specialty === 'topology_qa' && t.triangleCount > 90000) {
      score -= 1.8;
      sendBackToGenerator = true;
      issues.push({
        severity: 'major',
        area: 'external_mesh_polycount',
        description: `Generated ${t.providerBackend} mesh has ${t.triangleCount.toLocaleString()} tris (near 100k rigging limit).`,
        suggestedFix: 'Regenerate with cleaner low-to-mid-poly game topology and simplified silhouette.'
      });
    }
    if (critic.specialty === 'game_rigging') {
      if (t.symmetryScore < 0.70) {
        score -= 1.9;
        sendBackToGenerator = true;
        issues.push({
          severity: 'major',
          area: 'tpose_symmetry',
          description: `Generated mesh left/right symmetry score is ${(t.symmetryScore * 100).toFixed(0)}% (< 70%), risking asymmetrical auto-rig deformation.`,
          suggestedFix: 'Send back to generator enforcing strict front-facing symmetric T-pose / A-pose with separated limbs.'
        });
      }
      if (!t.isTPoseDetected && t.boneCount === 0 && /biped/i.test(spec.rigFamily)) {
        score -= 1.5;
        sendBackToGenerator = true;
        issues.push({
          severity: 'major',
          area: 'tpose_limb_separation',
          description: 'Generated static mesh arms appear close to the torso rather than a clean T-pose / A-pose.',
          suggestedFix: 'Regenerate with arms held clearly outward in a symmetric T-pose or 45-degree A-pose for clean rigging.'
        });
      }
    }
    if (critic.specialty === 'visual_quality' && t.heightM < 0.35) {
      score -= 2.0;
      sendBackToGenerator = true;
      issues.push({
        severity: 'critical',
        area: 'collapsed_geometry',
        description: `Generated mesh bounding height (${t.heightM.toFixed(2)}m) looks collapsed or incomplete.`,
        suggestedFix: 'Regenerate full-body standing figure from head to feet with no floating pedestal.'
      });
    }
    if (sendBackToGenerator) {
      const fixHints = issues.map((i) => i.suggestedFix).join(' ');
      revisedPromptForGenerator = `${prompt}, strict symmetric T-pose facing forward, arms outstretched away from torso, legs slightly apart, clean watertight game-ready PBR topology, no base or pedestal. Fix: ${fixHints}`;
    }
  }

  const finalScore = Number(Math.max(1, Math.min(10, score)).toFixed(1));
  const approved = finalScore >= minApprovalScore && !issues.some((i) => i.severity === 'critical');

  return {
    criticId: critic.id,
    criticName: critic.name,
    specialty: critic.specialty,
    providerId: 'offline_qa',
    model: 'deterministic-qa-v1',
    score: finalScore,
    approved,
    summary: approved
      ? `${critic.name} approved the ${externalContext ? externalContext.backend : 'AssetSpec'} output (${finalScore}/10) with zero blocking issues.`
      : `${critic.name} flagged ${issues.length} issue(s) (${finalScore}/10)${sendBackToGenerator ? ' and requested provider re-generation' : ' and proposed an automated patch'}.`,
    issues,
    suggestedToolPatch,
    sendBackToGenerator: sendBackToGenerator || (!approved && Boolean(externalContext)),
    revisedPromptForGenerator,
    recommendedRigType: /quadruped/i.test(spec.rigFamily) ? 'quadruped' : 'biped',
    recommendedClipId: spec.activeClipId || 'idle',
    executionMode: 'offline_deterministic',
    tokensUsed: 0,
    costUsd: 0,
    latencyMs: Math.max(1, Date.now() - startedAt)
  };
}

export function buildRigReadyExternalPrompt(
  userPrompt: string,
  round: number,
  priorVerdicts: CritiqueVerdict[],
  rigType: ExternalRigType = 'biped'
): string {
  const clean = userPrompt.trim();
  const poseDirective =
    rigType === 'quadruped'
      ? 'standing in neutral symmetrical four-legged stance facing forward, four legs clearly separated, clean watertight game-ready PBR textures, no pedestal or ground base'
      : 'standing in strict symmetrical T-pose facing forward (+Z), arms outstretched horizontally away from torso, fingers straight, legs slightly apart, full body head to toe, clean watertight game-ready PBR topology, no pedestal or ground base';

  if (round <= 1 || priorVerdicts.length === 0) {
    if (/t-?pose|a-?pose/i.test(clean)) {
      return `${clean}, full body head to toe, symmetrical facing forward, clean watertight game-ready PBR textures, no pedestal`;
    }
    return `${clean}, ${poseDirective}`;
  }

  const explicitRevisions = priorVerdicts
    .map((v) => v.revisedPromptForGenerator?.trim())
    .filter((s): s is string => Boolean(s && s.length > 12));
  if (explicitRevisions.length > 0) {
    return `${explicitRevisions[0]} (Refinement pass #${round}: ${poseDirective})`;
  }

  const issueFixes = priorVerdicts
    .flatMap((v) => v.issues)
    .slice(0, 4)
    .map((i) => i.suggestedFix || i.description)
    .filter(Boolean)
    .join('; ');

  return `${clean}, ${poseDirective}${issueFixes ? `. Improvements for pass #${round}: ${issueFixes}` : ''}`;
}

async function runSingleCritic(
  critic: CriticAgentConfig,
  spec: AssetSpec,
  prompt: string,
  round: number,
  minApprovalScore: number,
  workflowId: string,
  providers: LlmProviderKeyConfig[],
  thresholdPolicy: ThresholdPolicy,
  ledger: TokenUsageLedger,
  metrics: PerformanceMetrics | undefined,
  fallbackToOfflineOnError: boolean,
  externalContext?: ExternalCriticContext
): Promise<CritiqueVerdict> {
  const providerCfg = resolveProviderConfig(critic.providerKeyId, providers);
  if (!providerCfg) {
    return evaluateOfflineCritic(critic, spec, prompt, minApprovalScore, metrics, externalContext);
  }

  const model = critic.model || providerCfg.defaultModel;
  const userMessage = JSON.stringify(
    {
      task: externalContext
        ? `Critique this live ${externalContext.backend} 3D model generated in round ${round}. Evaluate whether it matches the user prompt, has clean T-pose/A-pose symmetry and limb separation for automatic rigging, and clean game-ready PBR topology. If it needs improvements before rigging, set approved=false, sendBackToGenerator=true, and write a concrete revisedPromptForGenerator to send back to ${externalContext.backend}.`
        : 'Critique this ModelScaper AssetSpec and propose a minimal JSON patch if needed.',
      userPrompt: prompt,
      round,
      minApprovalScore,
      engineBudget: ENGINE_PROFILES[spec.engineProfile],
      performanceMetrics: metrics ?? null,
      external3DAsset: externalContext
        ? {
            providerBackend: externalContext.backend,
            promptSentToProvider: externalContext.promptSent,
            glbUrl: externalContext.telemetry.glbUrl,
            triangleCount: externalContext.telemetry.triangleCount,
            vertexCount: externalContext.telemetry.vertexCount,
            boneCount: externalContext.telemetry.boneCount,
            rigSource: externalContext.telemetry.rigSource,
            hasMixamoMap: externalContext.telemetry.hasMixamoMap,
            isTPoseDetected: externalContext.telemetry.isTPoseDetected,
            armElevationDeg: externalContext.telemetry.armElevationDeg ?? null,
            dimensionsM: {
              height: externalContext.telemetry.heightM,
              width: externalContext.telemetry.widthM,
              depth: externalContext.telemetry.depthM
            },
            symmetryScore: externalContext.telemetry.symmetryScore
          }
        : null,
      assetSpec: spec,
      requiredOutputJsonSchema: {
        score: 'number (1..10)',
        approved: 'boolean',
        sendBackToGenerator: 'boolean (true if the 3D provider should regenerate with revisedPromptForGenerator)',
        revisedPromptForGenerator: 'string (optional improved 3D prompt for Tripo3D/Meshy/provider if not approved)',
        recommendedRigType: "'biped' | 'quadruped' | 'avian' | 'hexapod' | 'octopod'",
        recommendedClipId: 'string (e.g. idle, run, sprint, attack_sword, rifle_run_shoot)',
        summary: 'string',
        issues: [{ severity: 'critical|major|minor', area: 'string', description: 'string', suggestedFix: 'string' }],
        suggestedToolPatch: 'Partial<AssetSpec> object (only fields to change)'
      }
    },
    null,
    2
  );

  try {
    const resp = await invokeLlmWithLedger(
      providerCfg,
      {
        model,
        messages: [
          {
            role: 'system',
            content: `${critic.systemPrompt}\nAlways respond ONLY with valid JSON matching requiredOutputJsonSchema.`
          },
          { role: 'user', content: userMessage }
        ],
        temperature: 0.2,
        maxTokens: 1200,
        responseFormat: 'json'
      },
      {
        ledger,
        thresholdPolicy,
        role: 'critic',
        workflowId,
        round,
        criticId: critic.id
      }
    );

    const parsed = extractJsonBlock(resp.content);
    if (!parsed) {
      throw new Error('Critic LLM response was not valid JSON.');
    }

    const rawScore = Number(parsed.score);
    const score = Number.isFinite(rawScore) ? Number(Math.max(1, Math.min(10, rawScore)).toFixed(1)) : 7.5;
    const rawIssues = Array.isArray(parsed.issues) ? parsed.issues : [];
    const issues: CritiqueIssue[] = rawIssues
      .filter((i): i is Record<string, unknown> => Boolean(i && typeof i === 'object'))
      .map((i) => ({
        severity:
          i.severity === 'critical' || i.severity === 'major' || i.severity === 'minor' ? i.severity : 'minor',
        area: String(i.area ?? 'general'),
        description: String(i.description ?? ''),
        suggestedFix: String(i.suggestedFix ?? '')
      }));

    const approved =
      typeof parsed.approved === 'boolean'
        ? parsed.approved && score >= minApprovalScore
        : score >= minApprovalScore && !issues.some((i) => i.severity === 'critical');

    const suggestedToolPatch =
      parsed.suggestedToolPatch && typeof parsed.suggestedToolPatch === 'object'
        ? (parsed.suggestedToolPatch as Partial<AssetSpec>)
        : {};

    const sendBackToGenerator =
      typeof parsed.sendBackToGenerator === 'boolean'
        ? parsed.sendBackToGenerator
        : Boolean(externalContext && !approved);
    const revisedPromptForGenerator =
      typeof parsed.revisedPromptForGenerator === 'string' && parsed.revisedPromptForGenerator.trim()
        ? parsed.revisedPromptForGenerator.trim()
        : undefined;
    const rawRigType = String(parsed.recommendedRigType || '');
    const recommendedRigType: ExternalRigType | undefined =
      rawRigType === 'biped' ||
      rawRigType === 'quadruped' ||
      rawRigType === 'avian' ||
      rawRigType === 'hexapod' ||
      rawRigType === 'octopod'
        ? rawRigType
        : undefined;
    const recommendedClipId =
      typeof parsed.recommendedClipId === 'string' && parsed.recommendedClipId.trim()
        ? parsed.recommendedClipId.trim()
        : undefined;

    return {
      criticId: critic.id,
      criticName: critic.name,
      specialty: critic.specialty,
      providerId: providerCfg.providerId,
      model: resp.model,
      score,
      approved,
      summary: typeof parsed.summary === 'string' && parsed.summary.trim() ? parsed.summary.trim() : resp.content.slice(0, 240),
      issues,
      suggestedToolPatch,
      sendBackToGenerator,
      revisedPromptForGenerator,
      recommendedRigType,
      recommendedClipId,
      executionMode: 'live_llm',
      tokensUsed: resp.usage.totalTokens,
      costUsd: resp.estimatedCostUsd,
      latencyMs: resp.latencyMs
    };
  } catch (err) {
    if (err instanceof ThresholdExceededError || !fallbackToOfflineOnError) {
      throw err;
    }
    const fallback = evaluateOfflineCritic(critic, spec, prompt, minApprovalScore, metrics, externalContext);
    return {
      ...fallback,
      summary: `${fallback.summary} (Live ${providerCfg.label} fallback: ${(err as Error).message})`
    };
  }
}

/**
 * Executes a multi-agent Generate -> Critique (1..N independent critics) -> Refine loop
 * for up to `maxRounds` (1..4). Supports BOTH:
 *  - Local Procedural Engine (fast AssetSpec synthesis & refinement)
 *  - External 3D Providers (Tripo3D, Meshy.ai, Sculta, Google GNM): engineers T-pose-ready prompts,
 *    generates live GLBs, sends real mesh telemetry to critics, routes critic rejections BACK to the
 *    3D provider with refined prompts, and runs the post-approval Rigging & Animation Agent to rig
 *    the static T-pose (Tripo3D Mixamo Rig + Local T-Pose Auto-Rigger fallback) and bind Mesh2Motion clips!
 */
export async function runCritiqueImprovementLoop(
  config: CritiqueWorkflowConfig
): Promise<CritiqueWorkflowResult> {
  const workflowId = `wf-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const maxRounds = Math.max(1, Math.min(4, Math.round(config.maxRounds ?? 3)));
  const minApprovalScore = config.minApprovalScore ?? 8.2;
  const requireAllCriticsApproved = config.requireAllCriticsApproved ?? true;
  const providers = config.llmProviders ?? [];
  const thresholdPolicy = config.thresholdPolicy ?? DEFAULT_THRESHOLD_POLICY;
  const ledger = config.ledger ?? globalTokenLedger;
  const fallbackToOfflineOnError = config.fallbackToOfflineOnError ?? true;

  const extCfg = config.externalGenerator;
  const modelGeneratorBackend: External3DGeneratorBackend = extCfg?.backend ?? 'local_procedural';
  const useExternalProvider = Boolean(
    modelGeneratorBackend !== 'local_procedural' && extCfg?.bridge?.generateModel
  );

  const activeCritics = (config.critics ?? createDefaultCriticAgents()).filter((c) => c.enabled);
  const effectiveCritics = activeCritics.length > 0 ? activeCritics : [DEFAULT_CRITIC_AGENTS[0]];
  const generatorProvider = resolveProviderConfig(config.generator?.providerKeyId, providers);

  let currentSpec = config.initialSpec;
  const rounds: CritiqueRoundResult[] = [];
  let totalTokens = 0;
  let totalCostUsd = 0;
  let lastVerdicts: CritiqueVerdict[] = [];
  let latestExternalGlbUrl: string | null = currentSpec.externalGlbUrl ?? null;
  let latestExternalTaskId: string | null = null;
  let effectiveRigType: ExternalRigType =
    extCfg?.rigType ?? (/quadruped/i.test(currentSpec.rigFamily) ? 'quadruped' : 'biped');
  let effectiveTargetClipId = extCfg?.targetClipId || currentSpec.activeClipId || 'run';

  const runPostApprovalRigAndAnimate = async (): Promise<RigAndAnimateStageResult | undefined> => {
    if (!extCfg || extCfg.autoRigAndAnimate === false || !extCfg.bridge?.rigAndAnimateModel) {
      return undefined;
    }
    const targetGlb = latestExternalGlbUrl || currentSpec.externalGlbUrl;
    if (!targetGlb) return undefined;

    config.onStageProgress?.('Rigging & Animation Agent: rigging T-pose and binding Mesh2Motion clips...', 82);
    const rigRes = await extCfg.bridge.rigAndAnimateModel({
      backend: modelGeneratorBackend,
      glbUrl: targetGlb,
      taskId: latestExternalTaskId,
      rigStrategy: extCfg.rigStrategy ?? 'tripo_then_local',
      rigType: effectiveRigType,
      targetClipId: effectiveTargetClipId,
      animationSuite: extCfg.animationSuite ?? ['idle', 'walk', 'run', 'jump', 'attack_sword'],
      spec: currentSpec,
      onProgress: config.onStageProgress
    });

    if (rigRes.riggedGlbUrl) {
      latestExternalGlbUrl = rigRes.riggedGlbUrl;
      currentSpec = mergeAssetSpecPatch(currentSpec, {
        externalGlbUrl: rigRes.riggedGlbUrl,
        activeClipId: rigRes.activeClipId || effectiveTargetClipId
      });
    }
    return rigRes;
  };

  try {
    for (let round = 1; round <= maxRounds; round++) {
      const specBefore = currentSpec;
      let appliedPatch: Partial<AssetSpec> = {};
      let generatorSummary = '';
      let generatorMode: 'live_llm' | 'offline_deterministic' = 'offline_deterministic';
      let generatorProviderId: LlmProviderId | 'offline_generator' = 'offline_generator';
      let generatorModel = 'deterministic-synthesizer-v1';
      let toolCalls: CritiqueToolCall[] = [];
      let roundTokens = 0;
      let roundCostUsd = 0;
      let externalPromptSent: string | undefined;
      let externalTaskId: string | null = null;
      let externalGlbUrl: string | null = null;
      let externalTelemetry: ExternalMeshTelemetry | null = null;

      // Step 1: Generate (Round 1) or Refine (Round 2+)
      if (useExternalProvider && extCfg?.bridge) {
        const extBackend = modelGeneratorBackend as Exclude<External3DGeneratorBackend, 'local_procedural'>;
        config.onStageProgress?.(`Round ${round}/${maxRounds}: Prompt Engineer crafting T-pose prompt for ${extBackend}...`, 12);

        const fallbackPrompt = buildRigReadyExternalPrompt(config.prompt, round, lastVerdicts, effectiveRigType);
        let providerPrompt = fallbackPrompt;
        const negativeConstraints = ['pedestal', 'ground base', 'asymmetrical pose', 'fused legs', 'floating artifacts'];

        if (generatorProvider) {
          const model = config.generator?.model || generatorProvider.defaultModel;
          const sysPrompt =
            config.generator?.systemPrompt ??
            `You are ModelScaper 3D Prompt & Refinement Engineer driving ${extBackend}. Return strict JSON: {"providerPrompt": string, "refinementMode": "fresh_prompt"|"retexture", "summary": string, "rigType": "biped"|"quadruped"|"avian", "recommendedClipId": string, "patch": Partial<AssetSpec>}. Always enforce symmetrical T-pose/A-pose facing forward (+Z) with arms clear of torso for rigging and zero floating pedestal.`;
          const userPayload = JSON.stringify(
            {
              round,
              target3DProvider: extBackend,
              userGoal: config.prompt,
              priorPromptSent: round > 1 ? rounds[rounds.length - 1]?.externalPromptSent : null,
              priorTelemetry: round > 1 ? rounds[rounds.length - 1]?.externalTelemetry : null,
              priorCritiques:
                round === 1
                  ? []
                  : lastVerdicts.map((v) => ({
                      critic: v.criticName,
                      score: v.score,
                      approved: v.approved,
                      sendBackToGenerator: v.sendBackToGenerator,
                      revisedPromptForGenerator: v.revisedPromptForGenerator,
                      issues: v.issues
                    }))
            },
            null,
            2
          );

          try {
            const genResp = await invokeLlmWithLedger(
              generatorProvider,
              {
                model,
                messages: [
                  { role: 'system', content: sysPrompt },
                  { role: 'user', content: userPayload }
                ],
                temperature: round === 1 ? 0.35 : 0.2,
                maxTokens: 1200,
                responseFormat: 'json'
              },
              {
                ledger,
                thresholdPolicy,
                role: 'generator',
                workflowId,
                round
              }
            );
            const parsed = extractJsonBlock(genResp.content);
            if (typeof parsed?.providerPrompt === 'string' && parsed.providerPrompt.trim().length > 8) {
              providerPrompt = parsed.providerPrompt.trim();
            }
            if (parsed?.patch && typeof parsed.patch === 'object') {
              appliedPatch = parsed.patch as Partial<AssetSpec>;
            }
            if (typeof parsed?.recommendedClipId === 'string' && parsed.recommendedClipId.trim()) {
              effectiveTargetClipId = parsed.recommendedClipId.trim();
            }
            generatorSummary =
              typeof parsed?.summary === 'string' && parsed.summary.trim()
                ? parsed.summary.trim()
                : `Round ${round} prompt engineered via ${genResp.model} for ${extBackend}.`;
            generatorMode = 'live_llm';
            generatorProviderId = generatorProvider.providerId;
            generatorModel = genResp.model;
            roundTokens += genResp.usage.totalTokens;
            roundCostUsd += genResp.estimatedCostUsd;
          } catch (err) {
            if (err instanceof ThresholdExceededError || !fallbackToOfflineOnError) throw err;
            generatorSummary = `Round ${round} rig-ready T-pose prompt synthesized for ${extBackend} (LLM fallback).`;
          }
        } else {
          generatorSummary =
            round === 1
              ? `Crafted T-pose rig-ready 3D prompt for ${extBackend}.`
              : `Refined ${extBackend} prompt incorporating ${lastVerdicts.reduce((n, v) => n + v.issues.length, 0)} critic issue(s) from round ${round - 1}.`;
        }

        externalPromptSent = providerPrompt;
        const priorIssues = lastVerdicts.flatMap((v) => v.issues);
        const onlyTextureIssues =
          round > 1 &&
          priorIssues.length > 0 &&
          priorIssues.every((i) => /texture|material|color|pbr|albedo/i.test(`${i.area} ${i.description}`));

        config.onStageProgress?.(`Round ${round}/${maxRounds}: Generating 3D model via ${extBackend}...`, 28);
        const genOut = await extCfg.bridge.generateModel({
          backend: extBackend,
          prompt: providerPrompt,
          negativeConstraints,
          round,
          maxRounds,
          priorTaskId: latestExternalTaskId,
          priorIssues,
          refinementMode: onlyTextureIssues && latestExternalTaskId ? 'retexture' : 'fresh_prompt',
          spec: specBefore,
          onProgress: config.onStageProgress
        });

        externalTaskId = genOut.taskId;
        externalGlbUrl = genOut.glbUrl;
        externalTelemetry = genOut.telemetry;
        latestExternalTaskId = genOut.taskId;
        latestExternalGlbUrl = genOut.glbUrl;

        appliedPatch = deepMergePatches([
          appliedPatch,
          genOut.specPatch ?? {},
          { externalGlbUrl: genOut.glbUrl }
        ]);
        generatorSummary = `${generatorSummary} Generated via ${genOut.providerLabel} (${genOut.telemetry.triangleCount.toLocaleString()} tris, ${genOut.telemetry.boneCount} bones, symmetry ${(genOut.telemetry.symmetryScore * 100).toFixed(0)}%).`;
        toolCalls = [
          {
            tool: round === 1 ? `generate_${extBackend}` : `refine_${extBackend}`,
            args: { prompt: providerPrompt, taskId: genOut.taskId, glbUrl: genOut.glbUrl },
            result: `${genOut.providerLabel} GLB ready (${genOut.telemetry.triangleCount.toLocaleString()} tris)`
          }
        ];
      } else if (generatorProvider) {
        const model = config.generator?.model || generatorProvider.defaultModel;
        const sysPrompt =
          config.generator?.systemPrompt ??
          'You are ModelScaper Asset Generator. Synthesize or refine an AssetSpec patch as strict JSON: {"summary": string, "patch": Partial<AssetSpec>}. Respect engine profile triangle caps, look shader parameters, rigFamily, and handPose grips.';
        const userPayload = JSON.stringify(
          {
            round,
            userPrompt: config.prompt,
            currentSpec: specBefore,
            priorCritiques:
              round === 1
                ? []
                : lastVerdicts.map((v) => ({
                    critic: v.criticName,
                    score: v.score,
                    issues: v.issues,
                    suggestedToolPatch: v.suggestedToolPatch
                  }))
          },
          null,
          2
        );

        try {
          const genResp = await invokeLlmWithLedger(
            generatorProvider,
            {
              model,
              messages: [
                { role: 'system', content: sysPrompt },
                { role: 'user', content: userPayload }
              ],
              temperature: round === 1 ? 0.35 : 0.15,
              maxTokens: 1400,
              responseFormat: 'json'
            },
            {
              ledger,
              thresholdPolicy,
              role: 'generator',
              workflowId,
              round
            }
          );

          const parsed = extractJsonBlock(genResp.content);
          appliedPatch =
            parsed?.patch && typeof parsed.patch === 'object'
              ? (parsed.patch as Partial<AssetSpec>)
              : round > 1
                ? deepMergePatches(lastVerdicts.filter((v) => !v.approved).map((v) => v.suggestedToolPatch))
                : {};
          generatorSummary =
            typeof parsed?.summary === 'string' && parsed.summary.trim()
              ? parsed.summary.trim()
              : `Round ${round} synthesized via ${genResp.model}.`;
          generatorMode = 'live_llm';
          generatorProviderId = generatorProvider.providerId;
          generatorModel = genResp.model;
          roundTokens += genResp.usage.totalTokens;
          roundCostUsd += genResp.estimatedCostUsd;
          toolCalls = [
            {
              tool: round === 1 ? 'create_asset' : 'modify_asset',
              args: appliedPatch as Record<string, unknown>,
              result: generatorSummary
            }
          ];
        } catch (err) {
          if (err instanceof ThresholdExceededError || !fallbackToOfflineOnError) {
            throw err;
          }
          if (round === 1) {
            const synth = synthesizeOfflineInitialPatch(config.prompt, specBefore);
            appliedPatch = synth.patch;
            generatorSummary = `${synth.summary} (Live generator fallback: ${(err as Error).message})`;
            toolCalls = synth.toolCalls;
          } else {
            appliedPatch = deepMergePatches(
              lastVerdicts.filter((v) => !v.approved).map((v) => v.suggestedToolPatch)
            );
            generatorSummary = `Merged ${lastVerdicts.filter((v) => !v.approved).length} critic patch(es) via offline refiner.`;
            toolCalls = [
              {
                tool: 'modify_asset',
                args: appliedPatch as Record<string, unknown>,
                result: generatorSummary
              }
            ];
          }
        }
      } else if (round === 1) {
        const synth = synthesizeOfflineInitialPatch(config.prompt, specBefore);
        appliedPatch = synth.patch;
        generatorSummary = synth.summary;
        toolCalls = synth.toolCalls;
      } else {
        const unapprovedPatches = lastVerdicts.filter((v) => !v.approved).map((v) => v.suggestedToolPatch);
        appliedPatch = deepMergePatches(unapprovedPatches);
        const issueCount = lastVerdicts.reduce((acc, v) => acc + v.issues.length, 0);
        generatorSummary = `Refined AssetSpec addressing ${issueCount} critique issue(s) across ${unapprovedPatches.length} reviewer patch(es).`;
        toolCalls = [
          {
            tool: 'modify_asset',
            args: appliedPatch as Record<string, unknown>,
            result: generatorSummary
          }
        ];
      }

      const specAfter =
        Object.keys(appliedPatch).length > 0 ? mergeAssetSpecPatch(specBefore, appliedPatch) : specBefore;
      currentSpec = specAfter;

      // Step 2: Run all enabled Secondary Opinion Critique Agents (in parallel!)
      config.onStageProgress?.(`Round ${round}/${maxRounds}: Running ${effectiveCritics.length} Critic Agents...`, 62);
      const externalCriticCtx: ExternalCriticContext | undefined =
        useExternalProvider && externalTelemetry && externalPromptSent
          ? {
              backend: modelGeneratorBackend,
              promptSent: externalPromptSent,
              telemetry: externalTelemetry
            }
          : undefined;

      const verdicts = await Promise.all(
        effectiveCritics.map((critic) =>
          runSingleCritic(
            critic,
            specAfter,
            config.prompt,
            round,
            minApprovalScore,
            workflowId,
            providers,
            thresholdPolicy,
            ledger,
            config.metrics,
            fallbackToOfflineOnError,
            externalCriticCtx
          )
        )
      );

      for (const v of verdicts) {
        roundTokens += v.tokensUsed;
        roundCostUsd += v.costUsd;
        if (v.recommendedRigType) effectiveRigType = v.recommendedRigType;
        if (v.recommendedClipId) effectiveTargetClipId = v.recommendedClipId;
      }

      const totalWeight = effectiveCritics.reduce((acc, c) => acc + (c.weight > 0 ? c.weight : 1), 0);
      const weightedScore = verdicts.reduce((acc, v, idx) => {
        const w = effectiveCritics[idx]?.weight ?? 1;
        return acc + v.score * (w > 0 ? w : 1);
      }, 0);
      const averageScore = Number((weightedScore / Math.max(1, totalWeight)).toFixed(2));
      const allApproved = requireAllCriticsApproved
        ? verdicts.every((v) => v.approved)
        : averageScore >= minApprovalScore;

      const shouldSendBack = Boolean(useExternalProvider && !allApproved && round < maxRounds);
      const nextRefinementPrompt = shouldSendBack
        ? buildRigReadyExternalPrompt(config.prompt, round + 1, verdicts, effectiveRigType)
        : undefined;

      totalTokens += roundTokens;
      totalCostUsd = Number((totalCostUsd + roundCostUsd).toFixed(6));

      const roundResult: CritiqueRoundResult = {
        round,
        specBefore,
        specAfter,
        generatorSummary,
        generatorMode,
        generatorProvider: generatorProviderId,
        generatorModel,
        externalProviderBackend: modelGeneratorBackend,
        externalPromptSent,
        externalTaskId,
        externalGlbUrl,
        externalTelemetry,
        sentBackToGenerator: shouldSendBack,
        nextRefinementPrompt,
        appliedPatch,
        toolCalls,
        verdicts,
        averageScore,
        allApproved,
        roundTokens,
        roundCostUsd: Number(roundCostUsd.toFixed(6)),
        timestamp: new Date().toISOString()
      };

      rounds.push(roundResult);
      lastVerdicts = verdicts;
      config.onRoundComplete?.(roundResult);

      if (allApproved) {
        const riggingStage = await runPostApprovalRigAndAnimate();
        config.onStageProgress?.('Workflow complete!', 100);
        return {
          workflowId,
          prompt: config.prompt,
          modelGeneratorBackend,
          status: 'approved',
          initialSpec: config.initialSpec,
          finalSpec: currentSpec,
          finalGlbUrl: latestExternalGlbUrl,
          riggingStage,
          rounds,
          finalScore: averageScore,
          totalTokens,
          totalCostUsd
        };
      }
    }

    const riggingStage = await runPostApprovalRigAndAnimate();
    config.onStageProgress?.('Workflow finished (max rounds reached).', 100);
    return {
      workflowId,
      prompt: config.prompt,
      modelGeneratorBackend,
      status: 'max_rounds_reached',
      initialSpec: config.initialSpec,
      finalSpec: currentSpec,
      finalGlbUrl: latestExternalGlbUrl,
      riggingStage,
      rounds,
      finalScore: rounds[rounds.length - 1]?.averageScore ?? 0,
      totalTokens,
      totalCostUsd
    };
  } catch (err) {
    const isThreshold = err instanceof ThresholdExceededError;
    return {
      workflowId,
      prompt: config.prompt,
      modelGeneratorBackend,
      status: isThreshold ? 'threshold_blocked' : 'error',
      initialSpec: config.initialSpec,
      finalSpec: currentSpec,
      finalGlbUrl: latestExternalGlbUrl,
      rounds,
      finalScore: rounds[rounds.length - 1]?.averageScore ?? 0,
      totalTokens,
      totalCostUsd,
      errorMessage: (err as Error).message
    };
  }
}
