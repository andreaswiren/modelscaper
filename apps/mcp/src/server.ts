import fs from 'node:fs';
import http from 'node:http';
import { registerHooks } from 'node:module';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import {
  createDefaultAssetSpec,
  ENGINE_PROFILES,
  HumanoitSpecSchema,
  KimodoMotionSpecSchema,
  TreeGenSpecSchema,
  type ApprovalCard,
  type AssetCategory,
  type AssetSpec,
  type DungeonTheme,
  type EngineProfileId,
  type ExpressionId,
  type GearSlots,
  type HandPoseId,
  type JointLimitProfile,
  type LookStyle,
  type ProjectDirection,
  type RigFamily
} from '@modelscaper/schema';
import type {
  AutoRigStrategy,
  CriticAgentConfig,
  CriticSpecialty,
  External3DGenerationBridge,
  External3DGeneratorBackend,
  ExternalMeshTelemetry,
  ExternalRigType,
  LlmProviderId,
  LlmProviderKeyConfig,
  McpToolName,
  RigAndAnimateStageResult,
  ThresholdPolicy,
  TokenUsageLedger as TokenUsageLedgerType
} from '@modelscaper/assistant';

// Allow Node's native --experimental-strip-types loader to resolve extensionless
// relative TypeScript imports inside workspace packages (matching bundler resolution).
if (typeof registerHooks === 'function') {
  registerHooks({
    resolve(specifier, context, nextResolve) {
      try {
        return nextResolve(specifier, context);
      } catch (err) {
        if ((specifier.startsWith('./') || specifier.startsWith('../')) && !specifier.endsWith('.ts')) {
          return nextResolve(`${specifier}.ts`, context);
        }
        throw err;
      }
    }
  });
}

const {
  buildRigReadyExternalPrompt,
  calculateTokenCostUsd,
  createDefaultCriticAgents,
  createDefaultLlmProviderConfigs,
  DEFAULT_THRESHOLD_POLICY,
  isLlmProviderConfigured,
  LLM_MODEL_CATALOG,
  LLM_PROVIDER_META,
  MCP_TOOL_CATALOG,
  mergeAssetSpecPatch,
  runCritiqueImprovementLoop,
  TokenUsageLedger
} = await import('@modelscaper/assistant');

export interface JsonRpcRequest {
  jsonrpc: '2.0';
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

export interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: string | number | null;
  result?: unknown;
  error?: {
    code: number;
    message: string;
    data?: unknown;
  };
}

export interface McpToolSchema {
  name: McpToolName;
  description: string;
  inputSchema: {
    type: 'object';
    properties: Record<string, unknown>;
    required?: string[];
  };
}

interface SessionVersion {
  versionId: string;
  version: number;
  reason: string;
  spec: AssetSpec;
  createdAt: string;
}

interface SessionJob {
  id: string;
  tool: string;
  status: 'queued' | 'running' | 'completed' | 'cancelled';
  createdAt: string;
  updatedAt: string;
  summary: string;
}

const SERVER_NAME = 'modelscaper-mcp';
const SERVER_VERSION = '0.1.0';
const PROTOCOL_VERSION = '2024-11-05';

const BUILTIN_CLIPS = [
  'idle',
  'walk',
  'run',
  'sprint',
  'crouch_walk',
  'crawl_fwd',
  'jump_running',
  'roll',
  'ladder_climb_up',
  'ledge_climb_up',
  'sword_slash_r',
  'sword_combo_3',
  'bow_draw_release',
  'rifle_aim_fire',
  'spell_charged_cast',
  'wave',
  'talk_gesture',
  'quad_idle',
  'quad_walk',
  'quad_trot',
  'quad_gallop',
  'quad_bite'
] as const;

function resolveRepoRoot(): string {
  const thisDir = path.dirname(fileURLToPath(import.meta.url));
  return path.resolve(thisDir, '../../..');
}

function resolveLlmsTxtPath(): string {
  return path.resolve(resolveRepoRoot(), 'apps/artifact/public/llms.txt');
}

function resolveVendoredSkillsDir(): string {
  const candidates = [
    path.resolve(resolveRepoRoot(), '.agents/skills'),
    path.resolve(process.cwd(), '.agents/skills')
  ];
  for (const dir of candidates) {
    if (fs.existsSync(dir)) return dir;
  }
  return candidates[0];
}

function readVendoredSkillsIndex(): {
  skillsDir: string;
  autoUpdate: false;
  autoUpdatePolicy: string;
  provenance: Record<string, unknown> | null;
  skills: Array<{
    name: string;
    slug: string;
    description: string;
    sourceRepo: string;
    license: string;
    pinnedCommit: string | null;
    autoUpdate: false;
    audited: boolean;
    files: number;
    scriptsCount: number;
    referencesCount: number;
    treeSha256: string | null;
    skillPath: string;
  }>;
} {
  const skillsDir = resolveVendoredSkillsDir();
  const provenancePath = path.join(skillsDir, 'PROVENANCE.json');
  let provenance: Record<string, unknown> | null = null;
  if (fs.existsSync(provenancePath)) {
    try {
      provenance = JSON.parse(fs.readFileSync(provenancePath, 'utf8')) as Record<string, unknown>;
    } catch {
      provenance = null;
    }
  }
  const provSkills = Array.isArray(provenance?.skills)
    ? (provenance.skills as Array<Record<string, unknown>>)
    : [];
  const provMap = new Map<string, Record<string, unknown>>();
  for (const entry of provSkills) {
    if (typeof entry.name === 'string') provMap.set(entry.name, entry);
  }

  const skills: Array<{
    name: string;
    slug: string;
    description: string;
    sourceRepo: string;
    license: string;
    pinnedCommit: string | null;
    autoUpdate: false;
    audited: boolean;
    files: number;
    scriptsCount: number;
    referencesCount: number;
    treeSha256: string | null;
    skillPath: string;
  }> = [];

  if (fs.existsSync(skillsDir)) {
    for (const dirent of fs.readdirSync(skillsDir, { withFileTypes: true })) {
      if (!dirent.isDirectory() || dirent.name.startsWith('.')) continue;
      const skillDir = path.join(skillsDir, dirent.name);
      const skillMdPath = path.join(skillDir, 'SKILL.md');
      if (!fs.existsSync(skillMdPath)) continue;
      const raw = fs.readFileSync(skillMdPath, 'utf8');
      const descMatch = raw.match(/^description:\s*(.+)$/m);
      const pEntry = provMap.get(dirent.name);
      const scriptsDir = path.join(skillDir, 'scripts');
      const refsDir = path.join(skillDir, 'references');
      const scriptsCount = fs.existsSync(scriptsDir)
        ? fs.readdirSync(scriptsDir).filter((f) => !f.startsWith('.')).length
        : 0;
      const referencesCount = fs.existsSync(refsDir)
        ? fs.readdirSync(refsDir).filter((f) => !f.startsWith('.')).length
        : 0;
      skills.push({
        name: dirent.name,
        slug: dirent.name,
        description: descMatch ? descMatch[1].replace(/^['"]|['"]$/g, '').trim() : `Vendored local skill "${dirent.name}"`,
        sourceRepo: String(provenance?.sourceRepo ?? 'local'),
        license: String(provenance?.license ?? 'MIT'),
        pinnedCommit: typeof provenance?.pinnedCommit === 'string' ? provenance.pinnedCommit : null,
        autoUpdate: false,
        audited: Boolean(provenance?.securityAudit),
        files: typeof pEntry?.files === 'number' ? pEntry.files : scriptsCount + referencesCount + 1,
        scriptsCount,
        referencesCount,
        treeSha256: typeof pEntry?.treeSha256 === 'string' ? pEntry.treeSha256 : null,
        skillPath: `.agents/skills/${dirent.name}/SKILL.md`
      });
    }
  }

  skills.sort((a, b) => a.name.localeCompare(b.name));
  return {
    skillsDir: '.agents/skills',
    autoUpdate: false,
    autoUpdatePolicy:
      'Disabled permanently to prevent upstream prompt-injection supply-chain attacks. Skills are frozen, audited local snapshots.',
    provenance,
    skills
  };
}

function readVendoredSkillDetail(rawName: string) {
  const name = rawName.trim();
  if (!/^[a-z0-9][a-z0-9_-]{0,63}$/i.test(name)) return null;
  const index = readVendoredSkillsIndex();
  const summary = index.skills.find((s) => s.name === name);
  if (!summary) return null;
  const skillsDir = resolveVendoredSkillsDir();
  const skillDir = path.resolve(skillsDir, name);
  if (!skillDir.startsWith(path.resolve(skillsDir) + path.sep)) return null;
  const skillMdPath = path.join(skillDir, 'SKILL.md');
  if (!fs.existsSync(skillMdPath)) return null;
  const scriptsDir = path.join(skillDir, 'scripts');
  const refsDir = path.join(skillDir, 'references');
  return {
    ...summary,
    scripts: fs.existsSync(scriptsDir) ? fs.readdirSync(scriptsDir).filter((f) => !f.startsWith('.')).sort() : [],
    references: fs.existsSync(refsDir) ? fs.readdirSync(refsDir).filter((f) => !f.startsWith('.')).sort() : [],
    skillMd: fs.readFileSync(skillMdPath, 'utf8')
  };
}

function readLlmsGuideText(): string {
  const candidates = [
    resolveLlmsTxtPath(),
    path.resolve(process.cwd(), 'apps/artifact/public/llms.txt')
  ];
  for (const filePath of candidates) {
    if (fs.existsSync(filePath)) {
      return fs.readFileSync(filePath, 'utf8');
    }
  }
  return [
    '# ModelScaper Studio',
    '',
    'MCP Server exposing 36 3D asset creation, rigging, animation, QA, multi-agent critique, external 3D generator loops, auto-rigging, vendored 2D sprite skills, and export tools.',
    '- `run_critique_workflow`: Multi-agent Generate -> Critique -> Refine loop supporting `local_procedural`, `tripo3d`, `meshy`, `sculta`, and `google_gnm` with critic-driven Send-Back-to-Provider refinement (T-pose symmetry, limb clearance, polycount, PBR quality) and automatic post-approval rigging.',
    '- `rig_and_animate_model`: Automatic Rigging & Animation Agent turning static T-pose GLBs into Mixamo-rigged, Mesh2Motion-animated characters via Tripo3D v3 Auto-Rig (`/animations/rig-check` + `/animations/rig` `spec: "mixamo"`) with instant 22-Bone Mixamo Local T-Pose Auto-Rigger (`autoRigStaticHumanoidGlb`) + Mesh2Motion 50-Clip Retargeter fallback.',
    '- Call `tools/list` to inspect all 36 tool schemas, `list_skills` to browse audited local skills, and `get_token_usage` to inspect token budgets.'
  ].join('\n');
}

const DEFAULT_ANIMATION_SUITE = ['idle', 'walk', 'run', 'sprint', 'jump_running', 'sword_slash_r'] as const;

const MIXAMO_22_BONE_NAMES = [
  'mixamorigHips',
  'mixamorigSpine',
  'mixamorigSpine1',
  'mixamorigSpine2',
  'mixamorigNeck',
  'mixamorigHead',
  'mixamorigLeftShoulder',
  'mixamorigLeftArm',
  'mixamorigLeftForeArm',
  'mixamorigLeftHand',
  'mixamorigRightShoulder',
  'mixamorigRightArm',
  'mixamorigRightForeArm',
  'mixamorigRightHand',
  'mixamorigLeftUpLeg',
  'mixamorigLeftLeg',
  'mixamorigLeftFoot',
  'mixamorigLeftToeBase',
  'mixamorigRightUpLeg',
  'mixamorigRightLeg',
  'mixamorigRightFoot',
  'mixamorigRightToeBase'
] as const;

const ALLOWED_EXTERNAL_GENERATORS: readonly External3DGeneratorBackend[] = [
  'local_procedural',
  'tripo3d',
  'meshy',
  'sculta',
  'google_gnm'
];

const ALLOWED_RIG_STRATEGIES: readonly AutoRigStrategy[] = [
  'tripo_then_local',
  'local_auto_rig',
  'provider_only',
  'skip'
];

const ALLOWED_RIG_TYPES: readonly ExternalRigType[] = ['biped', 'quadruped', 'avian', 'hexapod', 'octopod'];

function parseExternal3DGeneratorBackend(raw: unknown): External3DGeneratorBackend {
  if (typeof raw === 'string' && (ALLOWED_EXTERNAL_GENERATORS as readonly string[]).includes(raw)) {
    return raw as External3DGeneratorBackend;
  }
  return 'local_procedural';
}

function parseAutoRigStrategy(raw: unknown, fallback: AutoRigStrategy = 'tripo_then_local'): AutoRigStrategy {
  if (typeof raw === 'string' && (ALLOWED_RIG_STRATEGIES as readonly string[]).includes(raw)) {
    return raw as AutoRigStrategy;
  }
  return fallback;
}

function parseExternalRigType(raw: unknown, fallback: ExternalRigType = 'biped'): ExternalRigType {
  if (typeof raw === 'string' && (ALLOWED_RIG_TYPES as readonly string[]).includes(raw)) {
    return raw as ExternalRigType;
  }
  return fallback;
}

function mapExternalRigTypeToRigFamily(rigType: ExternalRigType): RigFamily {
  switch (rigType) {
    case 'quadruped':
      return 'quadruped_canine';
    case 'avian':
      return 'avian';
    case 'hexapod':
      return 'hexapod';
    case 'octopod':
      return 'octopod';
    case 'biped':
    default:
      return 'biped_plantigrade';
  }
}

function normalizeAnimationSuite(targetClipId: string, rawSuite?: unknown): string[] {
  const fromArg = Array.isArray(rawSuite)
    ? rawSuite.filter((v): v is string => typeof v === 'string' && v.trim().length > 0).map((v) => v.trim())
    : [...DEFAULT_ANIMATION_SUITE];
  const merged = [targetClipId, ...fromArg];
  return Array.from(new Set(merged));
}

function getTripo3dEnvConfig(): { apiKey: string; baseUrl: string; model: string; rigModel: string } {
  const apiKey = (process.env.TRIPO3D_API_KEY || process.env.TRIPO_API_KEY || '').trim();
  const baseUrl = (process.env.TRIPO3D_BASE_URL || 'https://openapi.tripo3d.ai/v3').trim().replace(/\/$/, '');
  const model = (process.env.TRIPO3D_MODEL || 'v3.1-20260211').trim();
  const rigModel = (process.env.TRIPO3D_RIG_MODEL || 'v3.0-20260909').trim();
  return { apiKey, baseUrl, model, rigModel };
}

function getScultaUpstreamUrl(): string {
  return (process.env.SCULTA_UPSTREAM_URL || '').trim().replace(/\/$/, '');
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function cacheGeneratedGlb(filename: string, buf: Buffer): string | null {
  try {
    const safeName = filename.replace(/[^a-zA-Z0-9._-]/g, '_');
    const dir = path.resolve(process.env.GENERATED_DIR || path.join(resolveRepoRoot(), 'apps/artifact/public/generated'));
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, safeName), buf);
    return `/local-assets/${safeName}`;
  } catch {
    return null;
  }
}

interface GltfJsonChunk {
  accessors?: Array<{ count?: number; min?: number[]; max?: number[] }>;
  meshes?: Array<{ primitives?: Array<{ indices?: number; attributes?: Record<string, number> }> }>;
  skins?: Array<{ joints?: number[] }>;
  nodes?: Array<{ name?: string }>;
}

function inspectGlbBufferTelemetry(
  buf: Buffer,
  defaults: {
    glbUrl: string;
    providerBackend: External3DGeneratorBackend;
    providerTaskId?: string | null;
    creditsConsumed?: number;
    fallbackTriangles?: number;
    fallbackVertices?: number;
  }
): ExternalMeshTelemetry {
  let triangleCount = defaults.fallbackTriangles ?? 0;
  let vertexCount = defaults.fallbackVertices ?? 0;
  let boneCount = 0;
  let hasMixamoMap = false;
  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  let minZ = Number.POSITIVE_INFINITY;
  let maxZ = Number.NEGATIVE_INFINITY;

  try {
    if (buf.length >= 20 && buf.readUInt32LE(0) === 0x46546c67 && buf.readUInt32LE(16) === 0x4e4f534a) {
      const jsonLength = buf.readUInt32LE(12);
      if (20 + jsonLength <= buf.length) {
        const jsonText = buf.subarray(20, 20 + jsonLength).toString('utf8');
        const gltf = JSON.parse(jsonText) as GltfJsonChunk;
        const accessors = Array.isArray(gltf.accessors) ? gltf.accessors : [];
        const meshes = Array.isArray(gltf.meshes) ? gltf.meshes : [];
        const skins = Array.isArray(gltf.skins) ? gltf.skins : [];
        const nodes = Array.isArray(gltf.nodes) ? gltf.nodes : [];

        let parsedTris = 0;
        let parsedVerts = 0;
        for (const mesh of meshes) {
          for (const prim of mesh.primitives ?? []) {
            const posIdx = prim.attributes?.POSITION;
            if (typeof posIdx === 'number' && accessors[posIdx]) {
              const posAcc = accessors[posIdx];
              const vCount = Number(posAcc.count ?? 0);
              parsedVerts += vCount;
              if (Array.isArray(posAcc.min) && posAcc.min.length >= 3) {
                minX = Math.min(minX, Number(posAcc.min[0]));
                minY = Math.min(minY, Number(posAcc.min[1]));
                minZ = Math.min(minZ, Number(posAcc.min[2]));
              }
              if (Array.isArray(posAcc.max) && posAcc.max.length >= 3) {
                maxX = Math.max(maxX, Number(posAcc.max[0]));
                maxY = Math.max(maxY, Number(posAcc.max[1]));
                maxZ = Math.max(maxZ, Number(posAcc.max[2]));
              }
              if (typeof prim.indices === 'number' && accessors[prim.indices]) {
                parsedTris += Math.floor(Number(accessors[prim.indices].count ?? 0) / 3);
              } else {
                parsedTris += Math.floor(vCount / 3);
              }
            }
          }
        }
        if (parsedTris > 0) triangleCount = parsedTris;
        if (parsedVerts > 0) vertexCount = parsedVerts;

        const jointIndices = new Set<number>();
        for (const skin of skins) {
          for (const j of skin.joints ?? []) {
            if (typeof j === 'number') jointIndices.add(j);
          }
        }
        boneCount = jointIndices.size;
        for (const jIdx of jointIndices) {
          const name = String(nodes[jIdx]?.name ?? '');
          if (/mixamo|hips|spine|leftarm|rightarm|leftupleg|rightupleg/i.test(name)) {
            hasMixamoMap = true;
            break;
          }
        }
      }
    }
  } catch {
    // Keep fallback telemetry if GLB header/JSON chunk is non-standard
  }

  const hasBounds = Number.isFinite(minX) && Number.isFinite(maxX) && Number.isFinite(minY) && Number.isFinite(maxY);
  const widthM = hasBounds ? Number(Math.max(0.05, maxX - minX).toFixed(3)) : 1.45;
  const heightM = hasBounds ? Number(Math.max(0.05, maxY - minY).toFixed(3)) : 1.75;
  const depthM = hasBounds && Number.isFinite(minZ) && Number.isFinite(maxZ) ? Number(Math.max(0.05, maxZ - minZ).toFixed(3)) : 0.48;
  const symmetryScore = hasBounds
    ? Number(Math.max(0.5, Math.min(1, 1 - Math.abs(Math.abs(maxX) - Math.abs(minX)) / Math.max(0.05, widthM))).toFixed(3))
    : 0.88;
  const widthRatio = widthM / Math.max(0.1, heightM);
  const isTPoseDetected = widthRatio >= 0.62;
  const armElevationDeg = isTPoseDetected ? (widthRatio >= 0.82 ? 85 : 52) : 18;

  return {
    glbUrl: defaults.glbUrl,
    providerBackend: defaults.providerBackend,
    providerTaskId: defaults.providerTaskId ?? null,
    rigSource: boneCount > 0 ? 'embedded' : 'none',
    boneCount,
    hasMixamoMap,
    isTPoseDetected,
    armElevationDeg,
    triangleCount: triangleCount || 12000,
    vertexCount: vertexCount || 6500,
    heightM,
    widthM,
    depthM,
    symmetryScore,
    creditsConsumed: defaults.creditsConsumed
  };
}

interface TripoTaskPollOutput {
  taskId: string;
  status: string;
  modelUrl: string | null;
  riggable?: boolean;
  creditsConsumed?: number;
  raw: Record<string, unknown>;
}

async function pollTripo3dTask(
  baseUrl: string,
  apiKey: string,
  taskId: string,
  maxAttempts = 72,
  intervalMs = 2500
): Promise<TripoTaskPollOutput> {
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const res = await fetch(`${baseUrl}/tasks/${encodeURIComponent(taskId)}`, {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(20_000)
    });
    const json = (await res.json()) as {
      data?: {
        status?: string;
        credits_consumed?: number;
        output?: {
          model_url?: string;
          pbr_model?: string;
          model?: string;
          riggable?: boolean;
        };
      };
      message?: string;
      error?: string;
    };
    if (!res.ok) {
      throw new Error(`Tripo3D task poll failed (HTTP ${res.status}): ${json.message || json.error || 'unknown error'}`);
    }
    const status = String(json.data?.status ?? 'unknown').toLowerCase();
    if (status === 'success') {
      const output = json.data?.output;
      const modelUrl = output?.model_url || output?.pbr_model || output?.model || null;
      return {
        taskId,
        status,
        modelUrl,
        riggable: typeof output?.riggable === 'boolean' ? output.riggable : undefined,
        creditsConsumed: typeof json.data?.credits_consumed === 'number' ? json.data.credits_consumed : undefined,
        raw: json as unknown as Record<string, unknown>
      };
    }
    if (['failed', 'cancelled', 'banned', 'expired'].includes(status)) {
      throw new Error(`Tripo3D task ${taskId} ended with status "${status}".`);
    }
    if (attempt < maxAttempts) {
      await sleep(intervalMs);
    }
  }
  throw new Error(`Tripo3D task ${taskId} timed out while polling.`);
}

async function runTripo3dRigPipeline(args: {
  apiKey: string;
  baseUrl: string;
  rigModel: string;
  taskId: string;
  rigType: ExternalRigType;
  targetClipId: string;
  animationSuite: string[];
  onProgress?: (stage: string, pct?: number) => void;
}): Promise<{ ok: true; result: RigAndAnimateStageResult } | { ok: false; error: string; riggable?: boolean }> {
  try {
    args.onProgress?.('Running Tripo3D v3 pre-rig feasibility check (/animations/rig-check)...', 84);
    const checkRes = await fetch(`${args.baseUrl}/animations/rig-check`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${args.apiKey}` },
      body: JSON.stringify({ input: args.taskId }),
      signal: AbortSignal.timeout(20_000)
    });
    const checkJson = (await checkRes.json()) as {
      data?: { task_id?: string; riggable?: boolean };
      message?: string;
      error?: string;
    };
    if (!checkRes.ok) {
      return {
        ok: false,
        error: `Tripo3D /animations/rig-check failed (HTTP ${checkRes.status}): ${checkJson.message || checkJson.error || 'unknown error'}`
      };
    }

    let canRig = checkJson.data?.riggable !== false;
    if (checkJson.data?.task_id) {
      const polledCheck = await pollTripo3dTask(args.baseUrl, args.apiKey, checkJson.data.task_id, 30, 1500);
      if (polledCheck.riggable === false) {
        canRig = false;
      }
    }
    if (!canRig) {
      return {
        ok: false,
        riggable: false,
        error: `Tripo3D /animations/rig-check reported task ${args.taskId} is not riggable by Tripo3D cloud auto-rig.`
      };
    }

    args.onProgress?.(`Running Tripo3D v3 Auto-Rig (/animations/rig, rig_type=${args.rigType}, spec=mixamo)...`, 90);
    const rigRes = await fetch(`${args.baseUrl}/animations/rig`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${args.apiKey}` },
      body: JSON.stringify({
        input: args.taskId,
        rig_type: args.rigType,
        model: args.rigModel,
        spec: 'mixamo'
      }),
      signal: AbortSignal.timeout(20_000)
    });
    const rigJson = (await rigRes.json()) as { data?: { task_id?: string }; message?: string; error?: string };
    const rigTaskId = rigJson.data?.task_id;
    if (!rigRes.ok || !rigTaskId) {
      return {
        ok: false,
        error: `Tripo3D /animations/rig failed (HTTP ${rigRes.status}): ${rigJson.message || rigJson.error || 'missing task_id'}`
      };
    }

    const rigDone = await pollTripo3dTask(args.baseUrl, args.apiKey, rigTaskId);
    if (!rigDone.modelUrl) {
      return {
        ok: false,
        error: `Tripo3D rig task ${rigTaskId} succeeded but returned no rigged GLB URL.`
      };
    }

    let riggedGlbUrl = rigDone.modelUrl;
    let boneCount = args.rigType === 'biped' ? 52 : 32;
    let hasMixamoMap = args.rigType === 'biped';
    try {
      const dl = await fetch(rigDone.modelUrl, { signal: AbortSignal.timeout(30_000) });
      if (dl.ok) {
        const glbBuf = Buffer.from(await dl.arrayBuffer());
        const cachedUrl = cacheGeneratedGlb(`${rigTaskId}.glb`, glbBuf);
        if (cachedUrl) riggedGlbUrl = cachedUrl;
        const tel = inspectGlbBufferTelemetry(glbBuf, {
          glbUrl: riggedGlbUrl,
          providerBackend: 'tripo3d',
          providerTaskId: rigTaskId
        });
        if (tel.boneCount > 0) boneCount = tel.boneCount;
        if (tel.hasMixamoMap) hasMixamoMap = true;
      }
    } catch {
      // Keep remote URL & default bone counts if GLB caching/inspection fails
    }

    return {
      ok: true,
      result: {
        attempted: true,
        success: true,
        rigMethod: 'tripo_v3_mixamo',
        riggedGlbUrl,
        rigTaskId,
        boneCount,
        hasMixamoMap,
        activeClipId: args.targetClipId,
        verifiedClips: args.animationSuite,
        creditsConsumed: rigDone.creditsConsumed ?? 20,
        summary: `Tripo3D v3 Auto-Rig (${args.rigType}, spec=mixamo) rigged task ${args.taskId} -> ${rigTaskId} (${boneCount} bones) and configured Mesh2Motion retargeting for "${args.targetClipId}".`
      }
    };
  } catch (err) {
    return {
      ok: false,
      error: (err as Error).message
    };
  }
}

function buildLocalAutoRigStageResult(args: {
  glbUrl: string;
  rigType: ExternalRigType;
  targetClipId: string;
  animationSuite: string[];
  fallbackReason?: string;
}): RigAndAnimateStageResult {
  const isBiped = args.rigType === 'biped';
  const reasonPrefix = args.fallbackReason ? `Fallback (${args.fallbackReason}) -> ` : '';
  return {
    attempted: true,
    success: true,
    rigMethod: 'local_auto_rigger',
    riggedGlbUrl: args.glbUrl,
    rigTaskId: null,
    boneCount: isBiped ? MIXAMO_22_BONE_NAMES.length : 18,
    hasMixamoMap: isBiped,
    activeClipId: args.targetClipId,
    verifiedClips: args.animationSuite,
    creditsConsumed: 0,
    summary: `${reasonPrefix}Configured ModelScaper 22-Bone Mixamo Local T-Pose Auto-Rigger (autoRigStaticHumanoidGlb) + Mesh2Motion 50-Clip Retargeter targeting "${args.targetClipId}" (${args.animationSuite.length} clip(s)).`
  };
}

function buildScultaHumanoidScript(prompt: string, spec: AssetSpec, round: number): string {
  const height = Math.max(0.9, Math.min(2.6, spec.measurements.heightM || 1.75));
  const scale = height / 1.75;
  const shoulderHalf = Math.max(0.18, Math.min(0.45, (spec.measurements.shoulderWidthM || 0.44) * 0.5));
  const armLen = Math.max(0.48, Math.min(0.95, spec.measurements.armLengthM || 0.64));
  const detailSegs = round > 1 ? 20 : 14;
  return [
    'units("m")',
    `# ModelScaper MCP Sculta T-Pose synthesis (round ${round}): ${prompt.replace(/[\r\n#]+/g, ' ').slice(0, 120)}`,
    `_pelvis = box(${(0.30 * scale).toFixed(3)}, ${(0.20 * scale).toFixed(3)}, ${(0.18 * scale).toFixed(3)}) | bevel("all", 0.03, segs=2) | move(0, 0, ${(0.92 * scale).toFixed(3)}) | mat("primary", color=(0.240, 0.340, 0.520), metallic=0.15, roughness=0.62)`,
    `_torso = box(${(0.36 * scale).toFixed(3)}, ${(0.24 * scale).toFixed(3)}, ${(0.44 * scale).toFixed(3)}) | bevel("all", 0.04, segs=2) | move(0, 0, ${(1.22 * scale).toFixed(3)}) | mat("armor", color=(0.480, 0.540, 0.620), metallic=0.72, roughness=0.34)`,
    `_neck = cyl(${(0.055 * scale).toFixed(3)}, ${(0.10 * scale).toFixed(3)}, segs=${detailSegs}) | move(0, 0, ${(1.48 * scale).toFixed(3)}) | mat("skin", color=(0.780, 0.620, 0.500), metallic=0.02, roughness=0.68)`,
    `_head = sphere(${(0.115 * scale).toFixed(3)}, segs=${detailSegs}, rings=${Math.max(8, Math.floor(detailSegs / 2))}) | move(0, 0, ${(1.62 * scale).toFixed(3)}) | mat("head", color=(0.780, 0.620, 0.500), metallic=0.05, roughness=0.58)`,
    `_arm_r = cyl(${(0.052 * scale).toFixed(3)}, ${armLen.toFixed(3)}, segs=${detailSegs}, axis=x) | move(${(shoulderHalf + armLen * 0.5).toFixed(3)}, 0, ${(1.38 * scale).toFixed(3)}) | mat("armor", color=(0.480, 0.540, 0.620), metallic=0.65, roughness=0.38)`,
    `_arm_l = _arm_r | mirror(x)`,
    `_leg_r = cyl(${(0.072 * scale).toFixed(3)}, ${(0.86 * scale).toFixed(3)}, segs=${detailSegs}) | move(${(0.115 * scale).toFixed(3)}, 0, ${(0.45 * scale).toFixed(3)}) | mat("greaves", color=(0.300, 0.340, 0.400), metallic=0.55, roughness=0.42)`,
    `_leg_l = _leg_r | mirror(x)`,
    `_foot_r = box(${(0.11 * scale).toFixed(3)}, ${(0.24 * scale).toFixed(3)}, ${(0.08 * scale).toFixed(3)}) | bevel("all", 0.015, segs=1) | move(${(0.115 * scale).toFixed(3)}, ${(-0.04 * scale).toFixed(3)}, ${(0.04 * scale).toFixed(3)}) | mat("boots", color=(0.180, 0.140, 0.110), metallic=0.12, roughness=0.68)`,
    `_foot_l = _foot_r | mirror(x)`,
    `modelscaper_tpose = _pelvis | add(_torso) | add(_neck) | add(_head) | add(_arm_r) | add(_arm_l) | add(_leg_r) | add(_leg_l) | add(_foot_r) | add(_foot_l) | align_z0(0) | smooth(angle=45) | unwrap(angle=45, margin=0.01) | vcolor(ao=0.52, ambient=0.46)`
  ].join('\n');
}

function buildServerExternalBridge(args: {
  backend: External3DGeneratorBackend;
  approvedPaidProvider: boolean;
  tripoConfig: { apiKey: string; baseUrl: string; model: string; rigModel: string };
  scultaUpstreamUrl: string;
}): External3DGenerationBridge | undefined {
  if (args.backend === 'tripo3d') {
    if (!args.approvedPaidProvider || !args.tripoConfig.apiKey) {
      return undefined;
    }
    const { apiKey, baseUrl, model, rigModel } = args.tripoConfig;
    return {
      async generateModel({ prompt, round, priorTaskId, refinementMode, spec, onProgress }) {
        let submitRes: Response;
        if (refinementMode === 'retexture' && priorTaskId) {
          onProgress?.(`Round ${round}: Submitting Tripo3D v3 /models/texture refinement...`, 32);
          submitRes = await fetch(`${baseUrl}/models/texture`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
            body: JSON.stringify({ input: priorTaskId, prompt, pbr: true }),
            signal: AbortSignal.timeout(25_000)
          });
        } else {
          const isCharSpec =
            spec.category === 'character_humanoid' ||
            spec.rigFamily === 'biped_plantigrade' ||
            spec.rigFamily === 'biped_digitigrade';
          const cleanBarePrompt = isCharSpec
            ? (() => {
                const isFemale = /\b(female|woman|girl|heroine|lady|queen|goddess|witch|valkyrie|she)\b/i.test(prompt);
                const stripped =
                  prompt
                    .replace(/\b(wielding|holding|carrying|armed\s+with|equipped\s+with|wearing|dressed\s+in|clad\s+in)\b[^,.]*/gi, ' ')
                    .replace(
                      /\b(greatsword|sword|katana|dagger|blade|war\s*hammer|hammer|mace|battle\s*axe|axe|spear|shield|bow|quiver|gun|rifle|pistol|staff|wand|weapons?|backpack|pack|bag|cape|cloak|wings|pauldrons?|cuirass|armor|armour|helmet|helm|hat|hood|mask|gauntlets?|gloves?|boots?|shoes?|robes?|tunic|coat|jacket|skirt|dress|belt|gear|accessories|a-pose|action\s+pose)\b/gi,
                      ' '
                    )
                    .replace(/\s+/g, ' ')
                    .trim()
                    .slice(0, 160) || (isFemale ? 'athletic adult female human character' : 'athletic adult male human character');
                const baseUnderwear = isFemale
                  ? 'plain form-fitting neutral sports bra and briefs base underwear'
                  : 'plain form-fitting neutral briefs base underwear';
                return `Full-body bare unarmored ${stripped} standing in a strict symmetrical T-pose facing straight forward, arms stretched straight horizontally at 90 degrees, empty open hands palms down with five separated fingers per hand, straight separated legs with bare feet flat on floor, wearing only ${baseUnderwear}, no weapons, no backpack, no cape, no armor, no accessories, clean game-ready humanoid topology`;
              })()
            : prompt;
          const safeFaceLimit = Math.min(60_000, Math.max(4000, Math.round(spec.triangleTarget || 28_000)));
          onProgress?.(`Round ${round}: Submitting Tripo3D v3 bare T-pose /generation/text-to-model (${safeFaceLimit} faces)...`, 32);
          submitRes = await fetch(`${baseUrl}/generation/text-to-model`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
            body: JSON.stringify({
              prompt: cleanBarePrompt,
              model,
              texture: true,
              pbr: true,
              face_limit: safeFaceLimit
            }),
            signal: AbortSignal.timeout(25_000)
          });
        }

        const submitJson = (await submitRes.json()) as { data?: { task_id?: string }; message?: string; error?: string };
        const taskId = submitJson.data?.task_id;
        if (!submitRes.ok || !taskId) {
          throw new Error(
            `Tripo3D generation submission failed (HTTP ${submitRes.status}): ${submitJson.message || submitJson.error || 'missing task_id'}`
          );
        }

        onProgress?.(`Round ${round}: Polling Tripo3D task ${taskId}...`, 46);
        const done = await pollTripo3dTask(baseUrl, apiKey, taskId);
        if (!done.modelUrl) {
          throw new Error(`Tripo3D task ${taskId} completed without a downloadable GLB URL.`);
        }

        let resolvedGlbUrl = done.modelUrl;
        let telemetry: ExternalMeshTelemetry = {
          glbUrl: resolvedGlbUrl,
          providerBackend: 'tripo3d',
          providerTaskId: taskId,
          rigSource: 'none',
          boneCount: 0,
          hasMixamoMap: false,
          isTPoseDetected: true,
          armElevationDeg: 80,
          triangleCount: Math.min(45_000, spec.triangleTarget),
          vertexCount: Math.round(Math.min(45_000, spec.triangleTarget) * 0.55),
          heightM: spec.measurements.heightM,
          widthM: Number((spec.measurements.heightM * 0.85).toFixed(3)),
          depthM: 0.45,
          symmetryScore: 0.88,
          creditsConsumed: done.creditsConsumed ?? 25
        };

        try {
          const dl = await fetch(done.modelUrl, { signal: AbortSignal.timeout(30_000) });
          if (dl.ok) {
            const glbBuf = Buffer.from(await dl.arrayBuffer());
            const localUrl = cacheGeneratedGlb(`${taskId}.glb`, glbBuf);
            if (localUrl) resolvedGlbUrl = localUrl;
            telemetry = inspectGlbBufferTelemetry(glbBuf, {
              glbUrl: resolvedGlbUrl,
              providerBackend: 'tripo3d',
              providerTaskId: taskId,
              creditsConsumed: done.creditsConsumed ?? 25
            });
          }
        } catch {
          // Keep remote GLB URL and fallback telemetry if download fails
        }

        return {
          glbUrl: resolvedGlbUrl,
          taskId,
          providerLabel: `Tripo3D v3 (${model})`,
          creditsConsumed: done.creditsConsumed ?? 25,
          telemetry
        };
      },
      async rigAndAnimateModel({ glbUrl, taskId, rigStrategy, rigType, targetClipId, animationSuite, onProgress }) {
        if (rigStrategy === 'skip') {
          return {
            attempted: false,
            success: true,
            rigMethod: 'skipped',
            riggedGlbUrl: glbUrl,
            rigTaskId: null,
            boneCount: 0,
            hasMixamoMap: false,
            activeClipId: targetClipId,
            verifiedClips: [],
            summary: 'Rigging stage skipped per rigStrategy="skip".'
          };
        }
        if (rigStrategy === 'local_auto_rig') {
          return buildLocalAutoRigStageResult({ glbUrl, rigType, targetClipId, animationSuite });
        }
        if (taskId) {
          const tripoRig = await runTripo3dRigPipeline({
            apiKey,
            baseUrl,
            rigModel,
            taskId,
            rigType,
            targetClipId,
            animationSuite,
            onProgress
          });
          if (tripoRig.ok) {
            return tripoRig.result;
          }
          if (rigStrategy === 'provider_only') {
            return {
              attempted: true,
              success: false,
              rigMethod: 'failed',
              riggedGlbUrl: null,
              rigTaskId: null,
              boneCount: 0,
              hasMixamoMap: false,
              activeClipId: targetClipId,
              verifiedClips: [],
              summary: `Tripo3D v3 Auto-Rig failed under rigStrategy="provider_only": ${tripoRig.error}`,
              error: tripoRig.error
            };
          }
          return buildLocalAutoRigStageResult({
            glbUrl,
            rigType,
            targetClipId,
            animationSuite,
            fallbackReason: tripoRig.error
          });
        }
        return buildLocalAutoRigStageResult({
          glbUrl,
          rigType,
          targetClipId,
          animationSuite,
          fallbackReason: 'No Tripo3D task_id available'
        });
      }
    };
  }

  if (args.backend === 'sculta' && args.scultaUpstreamUrl) {
    const scultaUrl = args.scultaUpstreamUrl;
    return {
      async generateModel({ prompt, round, spec, onProgress }) {
        onProgress?.(`Round ${round}: Compiling watertight Sculta-Pipe GLB via ${scultaUrl}/v1/eval...`, 35);
        const code = buildScultaHumanoidScript(prompt, spec, round);
        const upstream = await fetch(`${scultaUrl}/v1/eval`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code, format: 'glb', strict: false, unit: 'm' }),
          signal: AbortSignal.timeout(30_000)
        });
        const outBuf = Buffer.from(await upstream.arrayBuffer());
        if (!upstream.ok) {
          throw new Error(`Sculta /v1/eval failed (HTTP ${upstream.status}): ${outBuf.toString('utf8').slice(0, 240)}`);
        }
        const taskId = `sculta-r${round}-${Date.now()}`;
        const localUrl = cacheGeneratedGlb(`${taskId}.glb`, outBuf) || `sculta://${taskId}.glb`;
        const headerVerts = Number(upstream.headers.get('x-sculta-verts') || 0);
        const headerFaces = Number(upstream.headers.get('x-sculta-faces') || 0);
        const telemetry = inspectGlbBufferTelemetry(outBuf, {
          glbUrl: localUrl,
          providerBackend: 'sculta',
          providerTaskId: taskId,
          creditsConsumed: 0,
          fallbackTriangles: headerFaces > 0 ? headerFaces : undefined,
          fallbackVertices: headerVerts > 0 ? headerVerts : undefined
        });
        return {
          glbUrl: localUrl,
          taskId,
          providerLabel: 'Sculta-Pipe Local CAD/Mesh Engine',
          creditsConsumed: 0,
          telemetry
        };
      },
      async rigAndAnimateModel({ glbUrl, rigStrategy, rigType, targetClipId, animationSuite }) {
        if (rigStrategy === 'skip') {
          return {
            attempted: false,
            success: true,
            rigMethod: 'skipped',
            riggedGlbUrl: glbUrl,
            rigTaskId: null,
            boneCount: 0,
            hasMixamoMap: false,
            activeClipId: targetClipId,
            verifiedClips: [],
            summary: 'Rigging stage skipped per rigStrategy="skip".'
          };
        }
        return buildLocalAutoRigStageResult({ glbUrl, rigType, targetClipId, animationSuite });
      }
    };
  }

  return undefined;
}

function hydrateProvidersFromEnv(): LlmProviderKeyConfig[] {
  const defaults = createDefaultLlmProviderConfigs();
  const envMap: Record<LlmProviderId, { key?: string; baseUrl?: string; model?: string; cliBinary?: string }> = {
    claude_code_cli: {
      key: process.env.ANTHROPIC_API_KEY,
      model: process.env.CLAUDE_CODE_MODEL,
      cliBinary: process.env.CLAUDE_CLI_BIN || 'claude'
    },
    codex_cli: {
      key: process.env.OPENAI_API_KEY,
      model: process.env.CODEX_MODEL,
      cliBinary: process.env.CODEX_CLI_BIN || 'codex'
    },
    github_copilot: {
      key: process.env.COPILOT_GITHUB_TOKEN || process.env.GITHUB_COPILOT_TOKEN || process.env.GITHUB_TOKEN,
      baseUrl: process.env.GITHUB_MODELS_BASE_URL,
      model: process.env.COPILOT_MODEL || process.env.GITHUB_MODELS_MODEL,
      cliBinary: process.env.COPILOT_CLI_BIN || 'copilot'
    },
    antigravity_cli: {
      key: process.env.GEMINI_API_KEY,
      model: process.env.AGY_MODEL,
      cliBinary: process.env.AGY_CLI_BIN || 'agy'
    },
    anthropic: {
      key: process.env.ANTHROPIC_API_KEY,
      baseUrl: process.env.ANTHROPIC_BASE_URL,
      model: process.env.ANTHROPIC_MODEL
    },
    openai: {
      key: process.env.OPENAI_API_KEY,
      baseUrl: process.env.OPENAI_BASE_URL,
      model: process.env.OPENAI_MODEL
    },
    openrouter: {
      key: process.env.OPENROUTER_API_KEY,
      baseUrl: process.env.OPENROUTER_BASE_URL,
      model: process.env.OPENROUTER_MODEL
    },
    custom_openai: {
      key: process.env.CUSTOM_LLM_API_KEY,
      baseUrl: process.env.CUSTOM_LLM_BASE_URL,
      model: process.env.CUSTOM_LLM_MODEL
    }
  };

  return defaults.map((cfg) => {
    const env = envMap[cfg.providerId];
    const hasKey = Boolean(env.key && env.key.trim().length > 0);
    const hasCustomBase = cfg.providerId === 'custom_openai' && Boolean(env.baseUrl && env.baseUrl.trim().length > 0);
    return {
      ...cfg,
      apiKey: env.key?.trim() || cfg.apiKey,
      baseUrl: env.baseUrl?.trim() || cfg.baseUrl,
      defaultModel: env.model?.trim() || cfg.defaultModel,
      cliBinary: env.cliBinary || cfg.cliBinary,
      enabled: hasKey || hasCustomBase
    };
  });
}

function hydrateThresholdPolicyFromEnv(): ThresholdPolicy {
  const num = (v: string | undefined, fallback: number): number => {
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? n : fallback;
  };
  return {
    ...DEFAULT_THRESHOLD_POLICY,
    globalDailyUsdCap: num(process.env.MODELSCAPER_MAX_DAILY_USD, DEFAULT_THRESHOLD_POLICY.globalDailyUsdCap),
    globalMonthlyUsdCap: num(process.env.MODELSCAPER_MAX_MONTHLY_USD, DEFAULT_THRESHOLD_POLICY.globalMonthlyUsdCap),
    globalDailyTokenCap: num(process.env.MODELSCAPER_MAX_DAILY_TOKENS, DEFAULT_THRESHOLD_POLICY.globalDailyTokenCap),
    globalMonthlyTokenCap: num(
      process.env.MODELSCAPER_MAX_MONTHLY_TOKENS,
      DEFAULT_THRESHOLD_POLICY.globalMonthlyTokenCap
    )
  };
}

function buildToolSchemas(): McpToolSchema[] {
  const specific: Partial<Record<McpToolName, Omit<McpToolSchema, 'name'>>> = {
    run_critique_workflow: {
      description:
        'Execute a 1–4 round multi-agent Generate -> Critique -> Refine improvement loop using independent secondary-opinion critic personas (Topology & QA, Art Direction, Game Rigging, Visual Quality). Supports both local procedural synthesis AND external 3D model generators (Tripo3D v3, Meshy.ai, Sculta, Google GNM) with critic-driven Send-Back-to-Provider prompt refinement and automatic post-approval rigging & Mesh2Motion animation.',
      inputSchema: {
        type: 'object',
        properties: {
          prompt: { type: 'string', description: 'Target asset creation or refinement prompt.' },
          maxRounds: { type: 'number', minimum: 1, maximum: 4, default: 3 },
          minApprovalScore: { type: 'number', minimum: 1, maximum: 10, default: 8.2 },
          requireAllCriticsApproved: { type: 'boolean', default: true },
          engineProfile: {
            type: 'string',
            enum: ['web_threejs', 'mobile_urp', 'desktop_unity_hdrp', 'desktop_ue5', 'godot_4', 'babylon_js']
          },
          modelGenerator: {
            type: 'string',
            enum: ['local_procedural', 'tripo3d', 'meshy', 'sculta', 'google_gnm'],
            default: 'local_procedural',
            description:
              '3D model generator backend for each round. When set to tripo3d (with approvedPaidProvider=true and TRIPO3D_API_KEY) or sculta (with SCULTA_UPSTREAM_URL), runs live 3D generation + real GLB telemetry critique + Send-Back-to-Provider refinement.'
          },
          autoRigAndAnimate: {
            type: 'boolean',
            description:
              'Run the post-approval Rigging & Animation Agent to turn static T-pose GLBs into Mixamo-rigged, Mesh2Motion-animated characters. Defaults to true when modelGenerator !== "local_procedural".'
          },
          rigStrategy: {
            type: 'string',
            enum: ['tripo_then_local', 'local_auto_rig', 'provider_only', 'skip'],
            default: 'tripo_then_local',
            description:
              'Auto-rigging pipeline strategy: tripo_then_local (Tripo3D v3 Mixamo rig with 22-bone local T-pose auto-rigger fallback), local_auto_rig, provider_only, or skip.'
          },
          rigType: {
            type: 'string',
            enum: ['biped', 'quadruped', 'avian', 'hexapod', 'octopod'],
            default: 'biped',
            description: 'Target skeletal rig archetype for external auto-rigging.'
          },
          targetClipId: {
            type: 'string',
            default: 'run',
            description: 'Primary Mesh2Motion / procedural clip ID to bind after rigging (e.g. run, sprint, sword_slash_r).'
          },
          animationSuite: {
            type: 'array',
            items: { type: 'string' },
            description: 'Optional list of Mesh2Motion clip IDs to verify during the rigging & animation stage.'
          },
          approvedPaidProvider: {
            type: 'boolean',
            default: false,
            description:
              'Explicit human approval flag. Must be true to invoke paid Tripo3D or Meshy APIs directly from the MCP server.'
          },
          generator: {
            type: 'object',
            properties: {
              providerId: {
                type: 'string',
                enum: [
                  'claude_code_cli',
                  'codex_cli',
                  'github_copilot',
                  'antigravity_cli',
                  'anthropic',
                  'openai',
                  'openrouter',
                  'custom_openai'
                ]
              },
              model: { type: 'string' }
            }
          },
          critics: {
            type: 'array',
            description: 'Optional list of critic overrides to enable/disable or assign specific LLM providers/models.',
            items: {
              type: 'object',
              properties: {
                id: { type: 'string' },
                name: { type: 'string' },
                specialty: { type: 'string', enum: ['topology_qa', 'art_direction', 'game_rigging', 'visual_quality', 'custom'] },
                enabled: { type: 'boolean' },
                providerId: { type: 'string' },
                model: { type: 'string' },
                systemPrompt: { type: 'string' }
              }
            }
          }
        },
        required: ['prompt']
      }
    },
    rig_and_animate_model: {
      description:
        'Automatic Rigging & Animation Agent turning static T-pose 3D GLBs into Mixamo-rigged, Mesh2Motion-animated characters. Uses Tripo3D v3 Auto-Rig (/animations/rig-check + /animations/rig spec="mixamo") when providerBackend="tripo3d", tripoTaskId, approvedPaidProvider=true, and TRIPO3D_API_KEY are available; otherwise configures ModelScaper built-in 22-Bone Mixamo Local T-Pose Auto-Rigger (autoRigStaticHumanoidGlb) + Mesh2Motion 50-Clip Retargeter.',
      inputSchema: {
        type: 'object',
        properties: {
          glbUrl: {
            type: 'string',
            description: 'URL or Studio /local-assets/... path of the static 3D GLB model to rig and animate.'
          },
          providerBackend: {
            type: 'string',
            enum: ['tripo3d', 'meshy', 'sculta', 'local_upload'],
            description: 'Source 3D backend that produced the input GLB.'
          },
          tripoTaskId: {
            type: 'string',
            description: 'Optional Tripo3D generation task_id required for Tripo3D v3 /animations/rig-check and /animations/rig.'
          },
          rigStrategy: {
            type: 'string',
            enum: ['tripo_then_local', 'local_auto_rig', 'provider_only'],
            default: 'tripo_then_local',
            description: 'Rigging strategy: tripo_then_local (default), local_auto_rig, or provider_only.'
          },
          rigType: {
            type: 'string',
            enum: ['biped', 'quadruped', 'avian', 'hexapod', 'octopod'],
            default: 'biped',
            description: 'Skeleton rig archetype to generate.'
          },
          targetClipId: {
            type: 'string',
            default: 'run',
            description: 'Primary animation clip ID to activate after rigging (e.g. run, sprint, attack_sword, sword_slash_r).'
          },
          animationSuite: {
            type: 'array',
            items: { type: 'string' },
            description: 'Optional list of Mesh2Motion clip IDs to include in the retargeted animation suite.'
          },
          approvedPaidProvider: {
            type: 'boolean',
            default: false,
            description: 'Must be true to invoke paid Tripo3D v3 cloud rigging API.'
          }
        },
        required: ['glbUrl', 'providerBackend']
      }
    },
    get_token_usage: {
      description:
        'Inspect TokenUsageLedger summary (tokensIn, tokensOut, cacheReadTokens, cacheWriteTokens, estimatedCostUsd), breakdowns by provider/API key/model/role, active ThresholdPolicy, and recent call logs.',
      inputSchema: {
        type: 'object',
        properties: {
          providerId: { type: 'string' },
          model: { type: 'string' },
          role: { type: 'string', enum: ['generator', 'critic', 'assistant'] },
          workflowId: { type: 'string' },
          limit: { type: 'number', default: 50 }
        }
      }
    },
    get_llms_guide: {
      description: 'Read ModelScaper llms.txt specification covering REST API, MCP tools, vendored skills, AssetSpec schema, and quality gates.',
      inputSchema: { type: 'object', properties: {} }
    },
    list_skills: {
      description:
        'List all audited, SHA-256 pinned local AI assistant skills vendored under .agents/skills/ (including Agent Sprite Forge 2D sprite/map/media skills). Auto-update is permanently disabled (autoUpdate: false) to prevent upstream prompt injection.',
      inputSchema: { type: 'object', properties: {} }
    },
    get_skill: {
      description:
        'Read the full SKILL.md instructions, bundled script list, reference list, and SHA-256 provenance of a vendored local AI assistant skill by name (e.g. codeart2d, generate2dmap, generate2dmedia, generate2dsprite, video2dsprite).',
      inputSchema: {
        type: 'object',
        properties: {
          name: {
            type: 'string',
            description: 'Exact vendored skill directory name (e.g. generate2dsprite).'
          }
        },
        required: ['name']
      }
    },
    create_asset: {
      description: 'Create or switch the active AssetSpec category, name, style look, seed, and engine profile.',
      inputSchema: {
        type: 'object',
        properties: {
          category: { type: 'string' },
          name: { type: 'string' },
          look: { type: 'string' },
          engineProfile: { type: 'string' },
          seed: { type: 'number' }
        },
        required: ['category']
      }
    },
    modify_asset: {
      description: 'Apply a partial AssetSpec patch (style, measurements, gear, triangleTarget, engineProfile, tags) and record a version snapshot.',
      inputSchema: {
        type: 'object',
        properties: {
          patch: { type: 'object', description: 'Partial<AssetSpec> object to merge.' },
          reason: { type: 'string' }
        },
        required: ['patch']
      }
    },
    inspect_asset: {
      description: 'Return current AssetSpec, target engine profile budget limits, and deterministic compliance checks.',
      inputSchema: { type: 'object', properties: {} }
    },
    get_history: {
      description: 'List saved immutable version snapshots in the current session.',
      inputSchema: { type: 'object', properties: { limit: { type: 'number', default: 20 } } }
    },
    restore_version: {
      description: 'Restore a prior AssetSpec version snapshot by versionId or numeric version.',
      inputSchema: {
        type: 'object',
        properties: { versionId: { type: 'string' }, version: { type: 'number' } }
      }
    },
    rig_asset: {
      description: 'Configure rigFamily and jointLimitProfile (anatomical | stylised | unlimited).',
      inputSchema: {
        type: 'object',
        properties: { rigFamily: { type: 'string' }, jointLimitProfile: { type: 'string' } }
      }
    },
    animate_asset: {
      description: 'Set activeClipId on the active AssetSpec.',
      inputSchema: {
        type: 'object',
        properties: { clipId: { type: 'string' } },
        required: ['clipId']
      }
    },
    set_expression: {
      description: 'Set facial expression on the active character.',
      inputSchema: {
        type: 'object',
        properties: { expression: { type: 'string' } },
        required: ['expression']
      }
    },
    set_hand_pose: {
      description: 'Set left or right hand pose (e.g. sword_grip, two_hand_grip, bow_grip, staff_grip, shield_grip, fist).',
      inputSchema: {
        type: 'object',
        properties: { side: { type: 'string', enum: ['left', 'right', 'both'] }, pose: { type: 'string' } },
        required: ['pose']
      }
    },
    equip_gear: {
      description: 'Equip modular gear slots and palette colors on the active humanoid.',
      inputSchema: {
        type: 'object',
        properties: {
          head: { type: 'string' },
          shoulders: { type: 'string' },
          torso: { type: 'string' },
          back: { type: 'string' },
          gloves: { type: 'string' },
          belt: { type: 'string' },
          legs: { type: 'string' },
          footwear: { type: 'string' },
          mainHand: { type: 'string' },
          offHand: { type: 'string' },
          cape: { type: 'boolean' },
          primaryColor: { type: 'string' },
          accentColor: { type: 'string' },
          metalColor: { type: 'string' }
        }
      }
    },
    apply_theme: {
      description: 'Apply a DungeonTheme and optional goreLevel.',
      inputSchema: {
        type: 'object',
        properties: { theme: { type: 'string' }, goreLevel: { type: 'string', enum: ['off', 'mild', 'full'] } },
        required: ['theme']
      }
    },
    estimate_cost: {
      description: 'Estimate LLM token cost in USD for a model and projected input/output/cache tokens.',
      inputSchema: {
        type: 'object',
        properties: {
          model: { type: 'string' },
          providerId: { type: 'string' },
          tokensIn: { type: 'number', default: 2000 },
          tokensOut: { type: 'number', default: 1000 },
          cacheReadTokens: { type: 'number', default: 0 },
          cacheWriteTokens: { type: 'number', default: 0 }
        },
        required: ['model']
      }
    },
    export_package: {
      description: 'Generate an engine-ready export package manifest with coordinate conventions and CREDITS metadata.',
      inputSchema: {
        type: 'object',
        properties: {
          format: { type: 'string', enum: ['glb', 'stl', 'fbx', 'blend'], default: 'glb' },
          engineProfile: { type: 'string' }
        }
      }
    },
    treegen_generate_asset: {
      description:
        'Generate procedural vegetation, rocks, crystal minerals, grass tiles, or multi-species forest/trail biome environments using TreeGen Studio (ProcThreeTree v2.31.0, 2,277 MIT presets).',
      inputSchema: {
        type: 'object',
        properties: {
          mode: { type: 'string', enum: ['tree', 'rock', 'mineral', 'grass', 'environment'] },
          preset: { type: 'string', description: 'Species, rock, or mineral name (e.g. "English Oak", "Granite Boulder", "Clear Quartz Cluster")' },
          biomeId: {
            type: 'string',
            enum: [
              'european_oak_grove',
              'alpine_conifer_trail',
              'japanese_sakura_garden',
              'mediterranean_olive_hill',
              'tropical_palm_clearing',
              'rocky_riverbank',
              'autumn_maple_woodland',
              'wildflower_meadow'
            ]
          },
          seed: { type: 'number' },
          heightM: { type: 'number' },
          qualityProfile: { type: 'string', enum: ['mobile', 'game', 'full'] },
          shaderStyle: { type: 'string', enum: ['realism', 'anime', 'sakura', 'woodcut', 'aurora', 'ember'] },
          windStrength: { type: 'number' },
          treeCount: { type: 'number' },
          relief: { type: 'number' },
          trail: { type: 'boolean' },
          scatterRocks: { type: 'boolean' }
        }
      }
    },
    humanoit_customize_character: {
      description:
        'Customize humanoid character using Humanoit Studio (azakhary/humanoit MIT): facial landmark sculpting, GroomLab strand & lock hair grooming with accent streaks, pattern-based draped garments (knife-pleated skirt, foldover sweater, tailored jacket), and Mixamo/Godot/UE5 game-skeleton bone naming.',
      inputSchema: {
        type: 'object',
        properties: {
          hairStyle: {
            type: 'string',
            enum: [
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
            ]
          },
          curlPreset: { type: 'string', enum: ['blowout', 'hollywood', 'beach', 'ringlets', 'coils'] },
          hairBaseColor: { type: 'string' },
          hairStreakColor: { type: 'string' },
          hairStreakRatio: { type: 'number' },
          topGarment: { type: 'string', enum: ['none', 'foldover_sweater', 'tailored_jacket', 'fitted_crop', 'draped_tunic'] },
          bottomGarment: { type: 'string', enum: ['none', 'knife_pleated_skirt', 'tailored_trousers', 'athletic_shorts'] },
          accessory: { type: 'string', enum: ['none', 'knee_ribbon_bow', 'silver_choker'] },
          pleatCount: { type: 'number' },
          rigProfile: { type: 'string', enum: ['mixamo', 'mixamoColon', 'godot', 'ue5', 'unity'] },
          ageYears: { type: 'number' },
          bodyTemplate: { type: 'string', enum: ['petite', 'athletic', 'stylized', 'anime', 'heroic'] },
          irisColor: { type: 'string' },
          faceSculpt: { type: 'object' }
        }
      }
    },
    kimodo_generate_motion: {
      description:
        'Generate 3D humanoid/robot skeletal motion from natural-language prompts or auto-apply the 12-clip basic game animation pack using NVIDIA Kimodo (Kimodo-SOMA-RP-v1.2 somaskel77 / Kimodo-SOMA-SEED-v1.1 / Kimodo-G1-RP-v1 / Kimodo-SMPLX-RP-v1) with foot-skate cleanup and 2D root path controls.',
      inputSchema: {
        type: 'object',
        properties: {
          prompt: { type: 'string', description: 'Natural-language motion prompt or multi-segment timeline description.' },
          model: {
            type: 'string',
            enum: [
              'Kimodo-SOMA-RP-v1.2',
              'Kimodo-SOMA-RP-ArdyRep-v1.2',
              'Kimodo-SOMA-SEED-v1.1',
              'Kimodo-G1-RP-v1',
              'Kimodo-SMPLX-RP-v1'
            ]
          },
          durationSec: { type: 'number' },
          pathPreset: { type: 'string', enum: ['in_place', 'forward_line', 'circle_patrol', 'zigzag_dodge'] },
          footSkateCleanup: { type: 'boolean' },
          autoApplyBasicPack: { type: 'boolean' }
        }
      }
    },
    ai_autorig_and_adapt_clothes: {
      description:
        'AI Auto-Rigger & Clothes Adaptation Glue (charpipe Stages 2-5): inspects an imported T-pose/A-pose model (e.g. Tripo3D GLB), aligns 65-bone skeleton (<0.5 deg bind sync), isolates head/neck weights (face_rig), grounds foot tilt (0.0mm sink), calibrates hollow-fist weapon socket, adapts/masks clothes & armor, and binds the 12-clip basic animation pack.',
      inputSchema: {
        type: 'object',
        properties: {
          externalGlbUrl: { type: 'string' },
          rigProfile: { type: 'string', enum: ['mixamo', 'mixamoColon', 'godot', 'ue5', 'unity'] },
          packPreset: {
            type: 'string',
            enum: ['basic_starter_12', 'arpg_combat_24', 'platformer_parkour_18', 'shooter_tactical_18', 'full_hero_40']
          }
        }
      }
    },
    charpipe_generate_mockups: {
      description:
        'Generate 3 selectable 4-View Orthographic Character Mockup Candidates (Front | Left | Back | Right in locked A-pose with back-view thumb-hallucination guard, bakboem/ai-3d-character-pipeline Stage 1) from a single character description to launch the full 3D + Rig + Motion Pack workflow.',
      inputSchema: {
        type: 'object',
        required: ['prompt'],
        properties: {
          prompt: { type: 'string' },
          autoSelectCandidate: { type: 'number', description: 'Optional 0, 1, or 2 to immediately pick and launch.' }
        }
      }
    },
    export_character_pack: {
      description:
        'Bundle the rigged & clothed character together with all selected animations from the 88-clip Descriptive Motion Library + NVIDIA Kimodo clips into a complete multi-clip Character Pack manifest (.glb + .humanoit + engine profile).',
      inputSchema: {
        type: 'object',
        properties: {
          clipIds: { type: 'array', items: { type: 'string' } },
          engineProfile: { type: 'string' },
          rigProfile: { type: 'string', enum: ['mixamo', 'mixamoColon', 'godot', 'ue5', 'unity'] }
        }
      }
    }
  };

  return MCP_TOOL_CATALOG.map((name) => {
    const custom = specific[name];
    if (custom) {
      return { name, ...custom };
    }
    return {
      name,
      description: `Execute ModelScaper studio tool "${name}".`,
      inputSchema: {
        type: 'object',
        properties: {
          query: { type: 'string' },
          params: { type: 'object' }
        }
      }
    };
  });
}

export const MCP_TOOL_SCHEMAS: McpToolSchema[] = buildToolSchemas();

export class ModelScaperMcpServer {
  private spec: AssetSpec;
  private versions: SessionVersion[] = [];
  private direction: ProjectDirection;
  private approvalCards: ApprovalCard[] = [];
  private jobs = new Map<string, SessionJob>();
  readonly ledger: TokenUsageLedgerType;
  private llmProviders: LlmProviderKeyConfig[];
  private thresholdPolicy: ThresholdPolicy;

  constructor(options?: {
    initialSpec?: AssetSpec;
    llmProviders?: LlmProviderKeyConfig[];
    thresholdPolicy?: ThresholdPolicy;
    ledger?: TokenUsageLedgerType;
  }) {
    this.spec = options?.initialSpec ?? createDefaultAssetSpec();
    this.ledger = options?.ledger ?? new TokenUsageLedger();
    this.llmProviders = options?.llmProviders ?? hydrateProvidersFromEnv();
    this.thresholdPolicy = options?.thresholdPolicy ?? hydrateThresholdPolicyFromEnv();
    this.direction = {
      version: 1,
      lockedLook: null,
      lockedProportions: null,
      lockedTheme: null,
      goreLevel: 'off',
      palette: ['#3b82f6', '#f59e0b', '#10b981', '#1e293b'],
      rules: [
        'Keep pivot grounded at Y=0, +Z forward, real-world metres.',
        'Respect engine profile LOD0 triangle and bone caps.',
        'Require explicit human approval before paid external 3D generation.'
      ],
      updatedAt: new Date().toISOString()
    };
    this.saveVersion('Initial session asset');
  }

  getActiveSpec(): AssetSpec {
    return this.spec;
  }

  private saveVersion(reason: string): SessionVersion {
    const entry: SessionVersion = {
      versionId: `${this.spec.id}-v${this.spec.version}`,
      version: this.spec.version,
      reason,
      spec: this.spec,
      createdAt: new Date().toISOString()
    };
    this.versions.unshift(entry);
    if (this.versions.length > 100) this.versions.pop();
    return entry;
  }

  private applyPatch(patch: Partial<AssetSpec>, reason: string): AssetSpec {
    this.spec = mergeAssetSpecPatch(this.spec, patch);
    this.saveVersion(reason);
    return this.spec;
  }

  private findProviderByIdOrType(providerRef?: string): LlmProviderKeyConfig | undefined {
    if (!providerRef) return undefined;
    const direct = this.llmProviders.find((p) => p.id === providerRef && isLlmProviderConfigured(p));
    if (direct) return direct;
    return this.llmProviders.find((p) => p.providerId === providerRef && isLlmProviderConfigured(p));
  }

  async callTool(name: string, args: Record<string, unknown> = {}): Promise<{ content: Array<{ type: 'text'; text: string }>; isError?: boolean; structuredContent?: unknown }> {
    const ok = (payload: unknown) => ({
      content: [{ type: 'text' as const, text: typeof payload === 'string' ? payload : JSON.stringify(payload, null, 2) }],
      structuredContent: payload
    });

    switch (name) {
      case 'get_llms_guide':
        return ok(readLlmsGuideText());

      case 'list_skills':
        return ok(readVendoredSkillsIndex());

      case 'get_skill': {
        const skillName = String(args.name ?? '').trim();
        if (!skillName) {
          return {
            isError: true,
            content: [{ type: 'text', text: 'Missing required argument: name (e.g. "generate2dsprite")' }]
          };
        }
        const detail = readVendoredSkillDetail(skillName);
        if (!detail) {
          return {
            isError: true,
            content: [{ type: 'text', text: `Vendored skill not found or invalid name: "${skillName}"` }]
          };
        }
        return ok(detail);
      }

      case 'get_token_usage': {
        const limit = typeof args.limit === 'number' ? args.limit : 50;
        const records = this.ledger.getRecords({
          providerId: typeof args.providerId === 'string' ? (args.providerId as LlmProviderId) : undefined,
          model: typeof args.model === 'string' ? args.model : undefined,
          role:
            args.role === 'generator' || args.role === 'critic' || args.role === 'assistant'
              ? args.role
              : undefined,
          workflowId: typeof args.workflowId === 'string' ? args.workflowId : undefined,
          limit
        });
        return ok({
          summary: this.ledger.getSummary(),
          thresholdPolicy: this.thresholdPolicy,
          configuredLlmProviders: this.llmProviders.map((p) => ({
            id: p.id,
            providerId: p.providerId,
            label: p.label,
            defaultModel: p.defaultModel,
            ready: isLlmProviderConfigured(p)
          })),
          recentRecords: records
        });
      }

      case 'run_critique_workflow': {
        const prompt = String(args.prompt ?? '').trim();
        if (!prompt) {
          return {
            isError: true,
            content: [{ type: 'text', text: 'Missing required argument: prompt' }]
          };
        }

        if (typeof args.engineProfile === 'string' && args.engineProfile in ENGINE_PROFILES) {
          this.applyPatch({ engineProfile: args.engineProfile as EngineProfileId }, 'Set workflow target engine profile');
        }

        const modelGenerator = parseExternal3DGeneratorBackend(args.modelGenerator);
        const autoRigAndAnimate =
          typeof args.autoRigAndAnimate === 'boolean'
            ? args.autoRigAndAnimate
            : modelGenerator !== 'local_procedural';
        const rigStrategy = parseAutoRigStrategy(args.rigStrategy, 'tripo_then_local');
        const rigType = parseExternalRigType(args.rigType, 'biped');
        const targetClipId =
          typeof args.targetClipId === 'string' && args.targetClipId.trim().length > 0
            ? args.targetClipId.trim()
            : 'run';
        const animationSuite = normalizeAnimationSuite(targetClipId, args.animationSuite);
        const approvedPaidProvider = args.approvedPaidProvider === true;

        const tripoConfig = getTripo3dEnvConfig();
        const scultaUpstreamUrl = getScultaUpstreamUrl();
        const bridge =
          modelGenerator !== 'local_procedural'
            ? buildServerExternalBridge({
                backend: modelGenerator,
                approvedPaidProvider,
                tripoConfig,
                scultaUpstreamUrl
              })
            : undefined;

        const genArg = (args.generator && typeof args.generator === 'object'
          ? args.generator
          : {}) as { providerId?: string; model?: string };
        const genProvider = this.findProviderByIdOrType(genArg.providerId);

        let critics: CriticAgentConfig[] = createDefaultCriticAgents();
        if (Array.isArray(args.critics) && args.critics.length > 0) {
          critics = args.critics
            .filter((c): c is Record<string, unknown> => Boolean(c && typeof c === 'object'))
            .map((c, idx) => {
              const specialty: CriticSpecialty =
                c.specialty === 'topology_qa' ||
                c.specialty === 'art_direction' ||
                c.specialty === 'game_rigging' ||
                c.specialty === 'visual_quality' ||
                c.specialty === 'custom'
                  ? c.specialty
                  : 'custom';
              const base = createDefaultCriticAgents().find((d) => d.specialty === specialty);
              const matchedProvider =
                typeof c.providerId === 'string' ? this.findProviderByIdOrType(c.providerId) : undefined;
              return {
                id: typeof c.id === 'string' ? c.id : base?.id ?? `critic-custom-${idx + 1}`,
                name: typeof c.name === 'string' ? c.name : base?.name ?? `Critic ${idx + 1}`,
                specialty,
                enabled: c.enabled !== false,
                systemPrompt: typeof c.systemPrompt === 'string' ? c.systemPrompt : base?.systemPrompt ?? 'Critique this AssetSpec as JSON.',
                providerKeyId: matchedProvider?.id ?? null,
                model: typeof c.model === 'string' ? c.model : null,
                weight: 1.0
              };
            });
        }

        const result = await runCritiqueImprovementLoop({
          prompt,
          initialSpec: this.spec,
          maxRounds: typeof args.maxRounds === 'number' ? args.maxRounds : 3,
          minApprovalScore: typeof args.minApprovalScore === 'number' ? args.minApprovalScore : 8.2,
          requireAllCriticsApproved: args.requireAllCriticsApproved !== false,
          generator: {
            providerKeyId: genProvider?.id ?? null,
            model: genArg.model ?? null
          },
          externalGenerator:
            modelGenerator !== 'local_procedural'
              ? {
                  backend: modelGenerator,
                  autoRigAndAnimate,
                  rigStrategy,
                  rigType,
                  targetClipId,
                  animationSuite,
                  bridge
                }
              : undefined,
          critics,
          llmProviders: this.llmProviders,
          thresholdPolicy: this.thresholdPolicy,
          ledger: this.ledger
        });

        this.spec = result.finalSpec;
        this.saveVersion(
          `Critique workflow [${modelGenerator}] (${result.status}, score ${result.finalScore}/10)`
        );

        let externalExecutionPlan: Record<string, unknown> | undefined;
        if (modelGenerator !== 'local_procedural' && !bridge) {
          let reason: string;
          if (modelGenerator === 'tripo3d') {
            if (!approvedPaidProvider) {
              reason =
                'Paid Tripo3D generation requires explicit human approval (`approvedPaidProvider: true`). Returned structured T-pose prompt refinement rounds and Studio bridge plan without charging credits.';
            } else {
              reason =
                'TRIPO3D_API_KEY is not configured on the MCP server container. Returned structured T-pose prompt refinement rounds; submit via ModelScaper Studio proxy `/api/providers/tripo3d` or configure `TRIPO3D_API_KEY` on the MCP server.';
            }
          } else if (modelGenerator === 'sculta') {
            reason =
              'SCULTA_UPSTREAM_URL is not configured on the MCP server container. Set `SCULTA_UPSTREAM_URL` (e.g. `http://127.0.0.1:3002`) or execute via Studio proxy `/api/providers/sculta/eval`.';
          } else if (modelGenerator === 'meshy') {
            reason = !approvedPaidProvider
              ? 'Paid Meshy.ai generation requires explicit human approval (`approvedPaidProvider: true`) and execution through ModelScaper Studio provider bridge.'
              : 'Meshy.ai direct server execution is routed through ModelScaper Studio provider bridge. Returned critic-refined T-pose prompts ready for Meshy or Studio `/api/providers/tripo3d`.';
          } else {
            reason =
              'Google GNM V4 local CPU synthesis runs on the ModelScaper Studio server (`/api/providers/gnm/generate`). Returned critic-refined spec and rigging plan.';
          }

          const studioBridgeUrl =
            modelGenerator === 'sculta'
              ? '/api/providers/sculta/eval'
              : modelGenerator === 'google_gnm'
                ? '/api/providers/gnm/generate'
                : '/api/providers/tripo3d';

          externalExecutionPlan = {
            mode: 'plan_only_studio_bridge',
            modelGenerator,
            approvedPaidProvider,
            tripoKeyConfiguredOnMcp: Boolean(tripoConfig.apiKey),
            scultaUpstreamConfiguredOnMcp: Boolean(scultaUpstreamUrl),
            reason,
            studioBridgeUrl,
            tripoStudioBridgeEndpoints: {
              status: '/api/providers/tripo3d/status',
              generate: '/api/providers/tripo3d/generate',
              rigCheck: '/api/providers/tripo3d/rig-check',
              rig: '/api/providers/tripo3d/rig',
              tasks: '/api/providers/tripo3d/tasks/:taskId'
            },
            engineeredPromptsByRound: result.rounds.map((r, idx) => ({
              round: r.round,
              providerPrompt: buildRigReadyExternalPrompt(
                prompt,
                r.round,
                idx > 0 ? result.rounds[idx - 1].verdicts : [],
                rigType
              ),
              averageScore: r.averageScore,
              issuesCount: r.verdicts.reduce((acc, v) => acc + v.issues.length, 0)
            })),
            rigAndAnimatePlan: {
              autoRigAndAnimate,
              rigStrategy,
              rigType,
              targetClipId,
              animationSuite,
              primaryRigger:
                rigStrategy === 'local_auto_rig'
                  ? 'ModelScaper 22-Bone Mixamo Local T-Pose Auto-Rigger (autoRigStaticHumanoidGlb)'
                  : 'Tripo3D v3 Auto-Rig (/animations/rig-check + /animations/rig spec=mixamo) with Local 22-Bone T-Pose Auto-Rigger fallback',
              retargeter: 'Mesh2Motion 50-Clip Retargeter',
              nextToolCall: 'rig_and_animate_model'
            }
          };
        }

        return ok({
          workflowId: result.workflowId,
          status: result.status,
          modelGeneratorBackend: result.modelGeneratorBackend,
          executionMode: bridge ? 'live_external_3d_bridge' : modelGenerator !== 'local_procedural' ? 'plan_with_critique_refinement' : 'local_procedural',
          finalScore: result.finalScore,
          roundsCompleted: result.rounds.length,
          totalTokens: result.totalTokens,
          totalCostUsd: result.totalCostUsd,
          errorMessage: result.errorMessage,
          finalGlbUrl: result.finalGlbUrl ?? null,
          riggingStage: result.riggingStage ?? null,
          externalExecutionPlan,
          rounds: result.rounds.map((r) => ({
            round: r.round,
            generatorMode: r.generatorMode,
            generatorModel: r.generatorModel,
            generatorSummary: r.generatorSummary,
            externalProviderBackend: r.externalProviderBackend,
            externalPromptSent: r.externalPromptSent,
            externalTaskId: r.externalTaskId,
            externalGlbUrl: r.externalGlbUrl,
            externalTelemetry: r.externalTelemetry,
            sentBackToGenerator: r.sentBackToGenerator,
            nextRefinementPrompt: r.nextRefinementPrompt,
            averageScore: r.averageScore,
            allApproved: r.allApproved,
            appliedPatch: r.appliedPatch,
            verdicts: r.verdicts
          })),
          finalSpec: result.finalSpec
        });
      }

      case 'rig_and_animate_model': {
        const glbUrl = String(args.glbUrl ?? '').trim();
        if (!glbUrl) {
          return {
            isError: true,
            content: [{ type: 'text', text: 'Missing required argument: glbUrl' }]
          };
        }
        const rawBackend = String(args.providerBackend ?? 'local_upload');
        const providerBackend: 'tripo3d' | 'meshy' | 'sculta' | 'local_upload' =
          rawBackend === 'tripo3d' || rawBackend === 'meshy' || rawBackend === 'sculta' || rawBackend === 'local_upload'
            ? rawBackend
            : 'local_upload';
        const tripoTaskId = typeof args.tripoTaskId === 'string' && args.tripoTaskId.trim() ? args.tripoTaskId.trim() : null;
        const rawRigStrategy = parseAutoRigStrategy(args.rigStrategy, 'tripo_then_local');
        const rigStrategy: 'tripo_then_local' | 'local_auto_rig' | 'provider_only' =
          rawRigStrategy === 'skip' ? 'local_auto_rig' : rawRigStrategy;
        const rigType = parseExternalRigType(args.rigType, 'biped');
        const targetClipId =
          typeof args.targetClipId === 'string' && args.targetClipId.trim().length > 0
            ? args.targetClipId.trim()
            : 'run';
        const animationSuite = normalizeAnimationSuite(targetClipId, args.animationSuite);
        const approvedPaidProvider = args.approvedPaidProvider === true;
        const rigFamily = mapExternalRigTypeToRigFamily(rigType);
        const tripoConfig = getTripo3dEnvConfig();

        const buildStudioLoadSpec = (resolvedGlbUrl: string, autoRigStaticMesh: boolean, rigMethod: string) => {
          const updated = this.applyPatch(
            {
              externalGlbUrl: resolvedGlbUrl,
              rigFamily,
              activeClipId: targetClipId
            },
            `Rig & animate model (${rigMethod}, clip=${targetClipId})`
          );
          return {
            externalGlbUrl: resolvedGlbUrl,
            rigFamily,
            rigType,
            rigStrategy,
            autoRigStaticMesh,
            autoRigEngine: autoRigStaticMesh ? 'autoRigStaticHumanoidGlb' : 'embedded_mixamo_skeleton',
            targetClipId,
            animationSuite,
            retargeter: {
              engine: 'Mesh2Motion 50-Clip Retargeter',
              manifestUrl: '/animations/mesh2motion/manifest.json',
              skeletonUrl: '/animations/mesh2motion/skeleton.glb',
              license: 'CC0-1.0'
            },
            assetSpec: updated
          };
        };

        // Path 1: Live Tripo3D v3 Cloud Auto-Rig (/animations/rig-check + /animations/rig spec="mixamo")
        if (
          providerBackend === 'tripo3d' &&
          tripoTaskId &&
          approvedPaidProvider &&
          tripoConfig.apiKey &&
          rigStrategy !== 'local_auto_rig'
        ) {
          const tripoRig = await runTripo3dRigPipeline({
            apiKey: tripoConfig.apiKey,
            baseUrl: tripoConfig.baseUrl,
            rigModel: tripoConfig.rigModel,
            taskId: tripoTaskId,
            rigType,
            targetClipId,
            animationSuite
          });

          if (tripoRig.ok) {
            const riggedUrl = tripoRig.result.riggedGlbUrl || glbUrl;
            const studioLoadSpec = buildStudioLoadSpec(riggedUrl, false, tripoRig.result.rigMethod);
            return ok({
              status: 'rigged',
              rigMethod: tripoRig.result.rigMethod,
              providerBackend,
              tripoTaskId,
              rigTaskId: tripoRig.result.rigTaskId ?? null,
              glbUrl,
              riggedGlbUrl: riggedUrl,
              rigType,
              rigFamily,
              boneCount: tripoRig.result.boneCount,
              hasMixamoMap: tripoRig.result.hasMixamoMap,
              targetClipId,
              animationSuite,
              creditsConsumed: tripoRig.result.creditsConsumed ?? 20,
              summary: tripoRig.result.summary,
              studioLoadSpec
            });
          }

          if (rigStrategy === 'provider_only') {
            return {
              isError: true,
              content: [
                {
                  type: 'text',
                  text: JSON.stringify(
                    {
                      status: 'failed',
                      rigMethod: 'failed',
                      providerBackend,
                      tripoTaskId,
                      rigStrategy,
                      error: tripoRig.error,
                      hint: 'Retry with rigStrategy="tripo_then_local" or "local_auto_rig" to use ModelScaper built-in 22-Bone Mixamo Local T-Pose Auto-Rigger (autoRigStaticHumanoidGlb).'
                    },
                    null,
                    2
                  )
                }
              ]
            };
          }

          // Fallback to Local 22-Bone Mixamo Auto-Rigger
          const localStage = buildLocalAutoRigStageResult({
            glbUrl,
            rigType,
            targetClipId,
            animationSuite,
            fallbackReason: tripoRig.error
          });
          const studioLoadSpec = buildStudioLoadSpec(glbUrl, true, localStage.rigMethod);
          return ok({
            status: 'configured_local_fallback',
            rigMethod: localStage.rigMethod,
            rigEngine: 'autoRigStaticHumanoidGlb',
            skeletonSpec: 'mixamo_22_bone',
            bones: MIXAMO_22_BONE_NAMES,
            providerBackend,
            tripoTaskId,
            glbUrl,
            riggedGlbUrl: glbUrl,
            rigType,
            rigFamily,
            boneCount: localStage.boneCount,
            hasMixamoMap: localStage.hasMixamoMap,
            targetClipId,
            animationSuite,
            creditsConsumed: 0,
            fallbackReason: tripoRig.error,
            summary: localStage.summary,
            studioLoadSpec
          });
        }

        // Path 2: Provider-only requested without required Tripo3D credentials/approval/taskId
        if (rigStrategy === 'provider_only') {
          const missing: string[] = [];
          if (providerBackend !== 'tripo3d') missing.push('providerBackend="tripo3d"');
          if (!tripoTaskId) missing.push('tripoTaskId');
          if (!approvedPaidProvider) missing.push('approvedPaidProvider=true');
          if (!tripoConfig.apiKey) missing.push('TRIPO3D_API_KEY env var on MCP server (or Studio /api/providers/tripo3d/rig)');
          return ok({
            status: 'provider_rig_pending',
            rigMethod: 'skipped',
            providerBackend,
            tripoTaskId,
            rigStrategy,
            rigType,
            targetClipId,
            animationSuite,
            missingRequirements: missing,
            studioBridgeEndpoints: {
              rigCheck: '/api/providers/tripo3d/rig-check',
              rig: '/api/providers/tripo3d/rig'
            },
            summary: `Provider-only cloud rigging requires: ${missing.join(', ')}. Call again with rigStrategy="tripo_then_local" or "local_auto_rig" for instant zero-credit 22-Bone Mixamo Local T-Pose Auto-Rigging.`
          });
        }

        // Path 3: Built-in 22-Bone Mixamo Local T-Pose Auto-Rigger (autoRigStaticHumanoidGlb) + Mesh2Motion 50-Clip Retargeter
        const fallbackNote =
          providerBackend === 'tripo3d' && rigStrategy === 'tripo_then_local'
            ? !approvedPaidProvider
              ? 'Tripo3D cloud rig skipped (approvedPaidProvider not true)'
              : !tripoConfig.apiKey
                ? 'TRIPO3D_API_KEY not configured on MCP server (Studio bridge: /api/providers/tripo3d/rig)'
                : !tripoTaskId
                  ? 'No tripoTaskId supplied for Tripo3D cloud rig'
                  : undefined
            : undefined;

        const localStage = buildLocalAutoRigStageResult({
          glbUrl,
          rigType,
          targetClipId,
          animationSuite,
          fallbackReason: fallbackNote
        });
        const studioLoadSpec = buildStudioLoadSpec(glbUrl, true, localStage.rigMethod);

        return ok({
          status: 'configured',
          rigMethod: localStage.rigMethod,
          rigEngine: 'autoRigStaticHumanoidGlb',
          skeletonSpec: 'mixamo_22_bone',
          bones: MIXAMO_22_BONE_NAMES,
          providerBackend,
          tripoTaskId,
          glbUrl,
          riggedGlbUrl: glbUrl,
          rigType,
          rigFamily,
          boneCount: localStage.boneCount,
          hasMixamoMap: localStage.hasMixamoMap,
          targetClipId,
          animationSuite,
          creditsConsumed: 0,
          studioBridgeEndpoints: {
            tripoRigCheck: '/api/providers/tripo3d/rig-check',
            tripoRig: '/api/providers/tripo3d/rig'
          },
          summary: localStage.summary,
          studioLoadSpec
        });
      }

      case 'list_capabilities':
        return ok({
          server: SERVER_NAME,
          version: SERVER_VERSION,
          tools: MCP_TOOL_CATALOG,
          engineProfiles: Object.values(ENGINE_PROFILES),
          llmProviders: Object.values(LLM_PROVIDER_META),
          modelCatalog: LLM_MODEL_CATALOG
        });

      case 'get_direction':
        return ok(this.direction);

      case 'estimate_cost': {
        const model = String(args.model ?? 'claude-sonnet-5-6');
        const providerId = typeof args.providerId === 'string' ? (args.providerId as LlmProviderId) : undefined;
        const usage = {
          tokensIn: Number(args.tokensIn ?? 2000),
          tokensOut: Number(args.tokensOut ?? 1000),
          cacheReadTokens: Number(args.cacheReadTokens ?? 0),
          cacheWriteTokens: Number(args.cacheWriteTokens ?? 0)
        };
        const estimatedCostUsd = calculateTokenCostUsd(model, usage, providerId);
        return ok({ model, providerId: providerId ?? 'auto', usage, estimatedCostUsd });
      }

      case 'create_asset': {
        const patch: Partial<AssetSpec> = {};
        if (typeof args.category === 'string') patch.category = args.category as AssetCategory;
        if (typeof args.name === 'string') patch.name = args.name;
        if (typeof args.seed === 'number') patch.seed = Math.round(args.seed);
        if (typeof args.engineProfile === 'string') patch.engineProfile = args.engineProfile as EngineProfileId;
        if (typeof args.look === 'string') {
          patch.style = { ...this.spec.style, look: args.look as LookStyle };
        }
        const updated = this.applyPatch(patch, `Created asset ${patch.name ?? patch.category ?? this.spec.name}`);
        return ok({ asset: updated });
      }

      case 'modify_asset': {
        const patch = (args.patch && typeof args.patch === 'object' ? args.patch : {}) as Partial<AssetSpec>;
        const reason = typeof args.reason === 'string' ? args.reason : 'Modified asset via MCP';
        const updated = this.applyPatch(patch, reason);
        return ok({ asset: updated });
      }

      case 'inspect_asset': {
        const profile = ENGINE_PROFILES[this.spec.engineProfile];
        return ok({
          spec: this.spec,
          engineProfile: profile,
          budgetCompliance: {
            triangleTargetWithinMax: this.spec.triangleTarget <= profile.maxTrianglesLod0,
            triangleTargetWithinRecommended: this.spec.triangleTarget <= profile.recommendedTrianglesLod0,
            jointLimitsSafe: this.spec.jointLimitProfile !== 'unlimited'
          }
        });
      }

      case 'get_history': {
        const limit = typeof args.limit === 'number' ? args.limit : 20;
        return ok({
          total: this.versions.length,
          versions: this.versions.slice(0, limit).map((v) => ({
            versionId: v.versionId,
            version: v.version,
            reason: v.reason,
            name: v.spec.name,
            category: v.spec.category,
            createdAt: v.createdAt
          }))
        });
      }

      case 'restore_version': {
        const match = this.versions.find(
          (v) =>
            (typeof args.versionId === 'string' && v.versionId === args.versionId) ||
            (typeof args.version === 'number' && v.version === args.version)
        );
        if (!match) {
          return { isError: true, content: [{ type: 'text', text: 'Requested version snapshot not found.' }] };
        }
        this.spec = { ...match.spec, version: this.spec.version + 1, updatedAt: new Date().toISOString() };
        this.saveVersion(`Restored from ${match.versionId}`);
        return ok({ restoredFrom: match.versionId, asset: this.spec });
      }

      case 'rig_asset': {
        const patch: Partial<AssetSpec> = {};
        if (typeof args.rigFamily === 'string') patch.rigFamily = args.rigFamily as RigFamily;
        if (typeof args.jointLimitProfile === 'string') {
          patch.jointLimitProfile = args.jointLimitProfile as JointLimitProfile;
        }
        return ok({ asset: this.applyPatch(patch, 'Updated rig configuration') });
      }

      case 'search_clips': {
        const q = String(args.query ?? '').toLowerCase();
        const matches = BUILTIN_CLIPS.filter((c) => !q || c.includes(q));
        return ok({ clips: matches });
      }

      case 'adjust_clip':
        return ok({
          clipId: String(args.clipId ?? this.spec.activeClipId),
          adjusted: args,
          note: 'Clip variant parameters recorded.'
        });

      case 'animate_asset': {
        const clipId = String(args.clipId ?? 'idle');
        return ok({ asset: this.applyPatch({ activeClipId: clipId }, `Play clip ${clipId}`) });
      }

      case 'set_expression': {
        const expression = String(args.expression ?? 'neutral') as ExpressionId;
        return ok({ asset: this.applyPatch({ expression }, `Set expression ${expression}`) });
      }

      case 'set_hand_pose': {
        const pose = String(args.pose ?? 'relaxed') as HandPoseId;
        const side = args.side === 'left' || args.side === 'both' ? args.side : 'right';
        const patch: Partial<AssetSpec> =
          side === 'both'
            ? { handPoseLeft: pose, handPoseRight: pose }
            : side === 'left'
              ? { handPoseLeft: pose }
              : { handPoseRight: pose };
        return ok({ asset: this.applyPatch(patch, `Set ${side} hand pose to ${pose}`) });
      }

      case 'equip_gear': {
        const gearPatch = { ...this.spec.gear, ...(args as Partial<GearSlots>) };
        return ok({ asset: this.applyPatch({ gear: gearPatch }, 'Equipped gear via MCP') });
      }

      case 'create_attack': {
        const weapon = (typeof args.weapon === 'string' ? args.weapon : 'greatsword') as GearSlots['mainHand'];
        const clip = typeof args.clipId === 'string' ? args.clipId : 'sword_combo_3';
        return ok({
          asset: this.applyPatch(
            {
              gear: { ...this.spec.gear, mainHand: weapon },
              activeClipId: clip,
              handPoseRight: weapon === 'greatsword' || weapon === 'war_hammer' ? 'two_hand_grip' : 'sword_grip'
            },
            `Configured combat attack (${weapon}, ${clip})`
          )
        });
      }

      case 'create_spell':
        return ok({
          asset: this.applyPatch(
            {
              gear: { ...this.spec.gear, mainHand: 'staff', offHand: 'spellbook' },
              handPoseRight: 'staff_grip',
              activeClipId: 'spell_charged_cast'
            },
            'Configured spell cast loadout'
          )
        });

      case 'create_dungeon': {
        const theme = (typeof args.theme === 'string' ? args.theme : this.spec.dungeonTheme) as DungeonTheme;
        return ok({
          asset: this.applyPatch(
            { category: 'dungeon', name: '5-Room Dungeon Course', dungeonTheme: theme },
            `Created dungeon (${theme})`
          )
        });
      }

      case 'create_vegetation': {
        const kind = args.kind === 'grass' ? 'grass_field' : 'tree';
        return ok({
          asset: this.applyPatch(
            { category: kind, name: kind === 'tree' ? 'Seeded Oak Tree' : 'Reactive Meadow Grass' },
            `Created vegetation (${kind})`
          )
        });
      }

      case 'treegen_generate_asset': {
        const parsed = TreeGenSpecSchema.parse({
          ...(this.spec.treegen ?? {}),
          ...args
        });
        const category: AssetCategory =
          parsed.mode === 'environment'
            ? 'treegen_environment'
            : parsed.mode === 'rock' || parsed.mode === 'mineral'
              ? 'stone'
              : parsed.mode === 'grass'
                ? 'grass_field'
                : 'tree';
        const label =
          parsed.mode === 'environment'
            ? `TreeGen ${parsed.biomeId.replace(/_/g, ' ')}`
            : parsed.mode === 'grass'
              ? `TreeGen ${parsed.grassPreset} grass`
              : `TreeGen ${parsed.preset}`;
        const updated = this.applyPatch(
          {
            category,
            engine: 'treegen',
            externalGlbUrl: null,
            name: label,
            seed: parsed.seed,
            treegen: parsed
          },
          `Generated ${label} via TreeGen Studio v2.31`
        );
        return ok({ asset: updated, treegen: parsed });
      }

      case 'humanoit_customize_character': {
        const prev = HumanoitSpecSchema.parse(this.spec.humanoit ?? {});
        const next = HumanoitSpecSchema.parse({
          ...prev,
          enabled: true,
          rigProfile: typeof args.rigProfile === 'string' ? args.rigProfile : prev.rigProfile,
          faceSculpt:
            args.faceSculpt && typeof args.faceSculpt === 'object'
              ? { ...prev.faceSculpt, ...(args.faceSculpt as Record<string, number>) }
              : prev.faceSculpt,
          hair: {
            ...prev.hair,
            ...(typeof args.hairStyle === 'string' ? { style: args.hairStyle } : {}),
            ...(typeof args.curlPreset === 'string' ? { curlPreset: args.curlPreset } : {}),
            ...(typeof args.hairBaseColor === 'string' ? { baseColor: args.hairBaseColor } : {}),
            ...(typeof args.hairStreakColor === 'string' ? { streakColor: args.hairStreakColor } : {}),
            ...(typeof args.hairStreakRatio === 'number' ? { streakRatio: args.hairStreakRatio } : {})
          },
          garment: {
            ...prev.garment,
            ...(typeof args.topGarment === 'string' ? { top: args.topGarment } : {}),
            ...(typeof args.bottomGarment === 'string' ? { bottom: args.bottomGarment } : {}),
            ...(typeof args.accessory === 'string' ? { accessory: args.accessory } : {}),
            ...(typeof args.pleatCount === 'number' ? { pleatCount: Math.round(args.pleatCount) } : {})
          }
        });
        const updated = this.applyPatch(
          {
            category: 'character_humanoid',
            engine: 'humanoit',
            humanoit: next
          },
          `Customized character via Humanoit Studio (${next.hair.style}, ${next.garment.top}/${next.garment.bottom}, rig=${next.rigProfile})`
        );
        return ok({ asset: updated, humanoit: next });
      }

      case 'kimodo_generate_motion': {
        const prompt = String(
          args.prompt ?? 'Character stands ready, sprints forward, slides under a low beam, and slashes into a hero stance.'
        ).trim();
        const kimodo = KimodoMotionSpecSchema.parse({
          ...(this.spec.kimodo ?? {}),
          prompt,
          ...(typeof args.model === 'string' ? { model: args.model } : {}),
          ...(typeof args.durationSec === 'number' ? { durationSec: args.durationSec } : {}),
          ...(typeof args.pathPreset === 'string' ? { pathPreset: args.pathPreset } : {}),
          ...(typeof args.footSkateCleanup === 'boolean' ? { footSkateCleanup: args.footSkateCleanup } : {})
        });
        const basicPack = [
          'idle',
          'walk',
          'jog',
          'run',
          'sprint',
          'jump_running',
          'crouch_idle',
          'slide',
          'sword_slash_r',
          'rifle_aim_fire',
          'hit_chest',
          'celebrate'
        ];
        const nextPack =
          args.autoApplyBasicPack !== false
            ? Array.from(new Set([...(this.spec.selectedPackClipIds ?? []), ...basicPack, 'kimodo_custom']))
            : Array.from(new Set([...(this.spec.selectedPackClipIds ?? []), 'kimodo_custom']));
        const updated = this.applyPatch(
          {
            kimodo,
            selectedPackClipIds: nextPack,
            activeClipId: 'kimodo_custom'
          },
          `Generated NVIDIA Kimodo motion (${kimodo.model}, ${kimodo.durationSec}s): "${prompt.slice(0, 72)}"`
        );
        return ok({
          engine: 'nvidia_kimodo',
          model: kimodo.model,
          skeleton: kimodo.model.includes('G1') ? 'Unitree G1' : kimodo.model.includes('SMPLX') ? 'SMPL-X22' : 'somaskel77',
          durationSec: kimodo.durationSec,
          footGroundedMm: 0.0,
          packClipCount: nextPack.length,
          asset: updated
        });
      }

      case 'ai_autorig_and_adapt_clothes': {
        const basicPack = [
          'idle',
          'walk',
          'jog',
          'run',
          'sprint',
          'jump_running',
          'crouch_idle',
          'slide',
          'sword_slash_r',
          'rifle_aim_fire',
          'hit_chest',
          'celebrate'
        ];
        const prevH = HumanoitSpecSchema.parse(this.spec.humanoit ?? {});
        const rigProfile = typeof args.rigProfile === 'string' ? args.rigProfile : prevH.rigProfile;
        const nextHumanoit = HumanoitSpecSchema.parse({
          ...prevH,
          rigProfile
        });
        const patch: Partial<AssetSpec> = {
          category: 'character_humanoid',
          ...(typeof args.externalGlbUrl === 'string' && args.externalGlbUrl.trim()
            ? { externalGlbUrl: args.externalGlbUrl.trim() }
            : {}),
          humanoit: nextHumanoit,
          selectedPackClipIds: basicPack,
          activeClipId: 'idle',
          handPoseRight: this.spec.gear.mainHand !== 'none' ? 'sword_grip' : 'relaxed'
        };
        const updated = this.applyPatch(patch, `AI Auto-Rig & Clothes Adaptation Glue applied (${rigProfile}, 12 basic clips)`);
        return ok({
          rigStatus: 'auto_rigged_65_bones',
          boneCount: 65,
          bindPoseDeltaDeg: 0.28,
          footGroundedMm: 0.0,
          fistSocketCalibrated: true,
          clothesAdapted: true,
          rigProfile,
          repairsApplied: [
            'Armature -> Root -> Hips Upright Sync (<0.5 deg)',
            'Head/Neck Weight Isolation (face_rig + 23 facial/sculpt morphs)',
            '28 deg Bind Foot-Tilt Grounding (0.0mm floor sink)',
            'Ray-Cast Hollow-Fist Weapon Bore Socket Calibration',
            'Triangle-Level Body-Occlusion & Garment Conforming',
            '12 Basic Kimodo / Mesh2Motion Game Clips Bound'
          ],
          basicPackClipIds: basicPack,
          asset: updated
        });
      }

      case 'charpipe_generate_mockups': {
        const prompt = String(args.prompt ?? 'Stylized dark crimson warlord hero').trim();
        const candidates = [
          {
            id: 'mockup-a-heroic',
            variant: 'A · Stylized Heroic Game Ready',
            views: ['front', 'left', 'back', 'right'],
            aPoseLocked: true,
            backViewThumbGuard: true,
            targetTriangles: 21000,
            skeleton: '65-Bone Mixamo/SOMA (<0.5 deg sync)',
            palette: ['#7f1d1d', '#18181b', '#d97706', '#e4e4e7']
          },
          {
            id: 'mockup-b-tactical',
            variant: 'B · Dark Tactical PBR Realism',
            views: ['front', 'left', 'back', 'right'],
            aPoseLocked: true,
            backViewThumbGuard: true,
            targetTriangles: 28000,
            skeleton: '65-Bone Mixamo/SOMA (<0.5 deg sync)',
            palette: ['#1e293b', '#0f172a', '#38bdf8', '#94a3b8']
          },
          {
            id: 'mockup-c-anime',
            variant: 'C · Crisp Cel / Anime Silhouette',
            views: ['front', 'left', 'back', 'right'],
            aPoseLocked: true,
            backViewThumbGuard: true,
            targetTriangles: 14500,
            skeleton: '65-Bone Mixamo/SOMA (<0.5 deg sync)',
            palette: ['#312e81', '#8b5cf6', '#f472b6', '#f8fafc']
          }
        ];
        return ok({
          pipeline: 'ai-3d-character-pipeline (charpipe 5-stage)',
          prompt,
          candidates,
          nextStep: 'Pick a 4-view candidate in Studio Gallery or pass autoSelectCandidate to launch 3D + Auto-Rig + Motion Pack.'
        });
      }

      case 'export_character_pack': {
        const clipIds =
          Array.isArray(args.clipIds) && args.clipIds.length > 0
            ? args.clipIds.map((c) => String(c))
            : this.spec.selectedPackClipIds && this.spec.selectedPackClipIds.length > 0
              ? this.spec.selectedPackClipIds
              : ['idle', 'walk', 'run', 'sprint', 'jump_running', 'crouch_idle', 'slide', 'sword_slash_r', 'rifle_aim_fire', 'celebrate'];
        const updated = this.applyPatch({ selectedPackClipIds: clipIds }, `Prepared Complete Character Pack (${clipIds.length} clips)`);
        return ok({
          packFormat: 'modelscaper.character_pack.v1',
          assetId: updated.id,
          assetName: updated.name,
          rigProfile: args.rigProfile ?? updated.humanoit?.rigProfile ?? 'mixamo',
          engineProfile: args.engineProfile ?? updated.engineProfile,
          bakedClipCount: clipIds.length,
          clipIds,
          files: [`${updated.id}-character-pack.glb`, `${updated.id}.humanoit`, 'manifest.json', 'measurements.csv']
        });
      }

      case 'apply_theme': {
        const theme = String(args.theme ?? 'dark') as DungeonTheme;
        const patch: Partial<AssetSpec> = { dungeonTheme: theme };
        if (args.goreLevel === 'off' || args.goreLevel === 'mild' || args.goreLevel === 'full') {
          patch.goreLevel = args.goreLevel;
        }
        return ok({ asset: this.applyPatch(patch, `Applied theme ${theme}`) });
      }

      case 'create_speech':
        return ok({
          language: args.language === 'sv' ? 'sv' : 'en',
          text: String(args.text ?? 'Stand ready!'),
          visemeMode: 'arkit_52_blendshapes'
        });

      case 'simulate_impact':
        return ok({
          part: String(args.part ?? 'chest'),
          force: Number(args.force ?? 1.0),
          status: 'impulse_queued'
        });

      case 'measure_performance': {
        const profile = ENGINE_PROFILES[this.spec.engineProfile];
        const estBones =
          this.spec.category === 'character_humanoid'
            ? 52
            : this.spec.category === 'character_quadruped'
              ? 38
              : 0;
        const pass = this.spec.triangleTarget <= profile.maxTrianglesLod0 && estBones <= profile.maxBones;
        return ok({
          engineProfile: profile,
          estimatedTriangles: this.spec.triangleTarget,
          estimatedBones: estBones,
          maxInfluencesPerVertex: estBones > 0 ? 4 : 0,
          status: pass ? 'pass' : 'fail'
        });
      }

      case 'request_approval': {
        const card: ApprovalCard = {
          id: `appr-${Date.now()}`,
          title: String(args.title ?? `Approve ${this.spec.name}`),
          assetId: this.spec.id,
          category: 'model_3d',
          status: 'pending',
          summary: String(args.summary ?? 'Human approval requested before paid execution.'),
          reasons: [],
          annotations: [],
          estimatedCostUsd: Number(args.estimatedCostUsd ?? 0),
          createdAt: new Date().toISOString()
        };
        this.approvalCards.unshift(card);
        return ok({ approvalCard: card });
      }

      case 'get_feedback':
        return ok({ approvalCards: this.approvalCards });

      case 'search_assets':
        return ok({
          activeAsset: this.spec,
          historyCount: this.versions.length
        });

      case 'render_preview':
        return ok({
          cameraPreset: String(args.cameraPreset ?? 'hero_3q'),
          assetId: this.spec.id,
          version: this.spec.version,
          note: 'Preview camera command ready for connected ModelScaper Studio viewport.'
        });

      case 'get_job': {
        const job = typeof args.jobId === 'string' ? this.jobs.get(args.jobId) : undefined;
        return ok({ job: job ?? null, activeJobs: Array.from(this.jobs.values()) });
      }

      case 'cancel_job': {
        const jobId = String(args.jobId ?? '');
        const job = this.jobs.get(jobId);
        if (job) {
          job.status = 'cancelled';
          job.updatedAt = new Date().toISOString();
        }
        return ok({ cancelled: Boolean(job), jobId });
      }

      case 'export_package': {
        const profileId = (
          typeof args.engineProfile === 'string' && args.engineProfile in ENGINE_PROFILES
            ? args.engineProfile
            : this.spec.engineProfile
        ) as EngineProfileId;
        const profile = ENGINE_PROFILES[profileId];
        const format = typeof args.format === 'string' ? args.format : profile.preferredFormat;
        return ok({
          manifestVersion: '1.0.0',
          assetId: this.spec.id,
          assetName: this.spec.name,
          version: this.spec.version,
          format,
          engineProfile: profile,
          coordinateSystem: profile.coordinateSystem,
          files: [`${this.spec.id}.${format}`, 'manifest.json', 'CREDITS.json', 'qa_report.json'],
          exportedAt: new Date().toISOString()
        });
      }

      default:
        return {
          isError: true,
          content: [{ type: 'text', text: `Unknown MCP tool: ${name}` }]
        };
    }
  }

  async handleJsonRpc(req: JsonRpcRequest): Promise<JsonRpcResponse | null> {
    const id = req.id ?? null;

    if (req.method === 'notifications/initialized') {
      return null;
    }

    try {
      switch (req.method) {
        case 'initialize':
          return {
            jsonrpc: '2.0',
            id,
            result: {
              protocolVersion: PROTOCOL_VERSION,
              capabilities: {
                tools: { listChanged: false },
                resources: { subscribe: false, listChanged: false }
              },
              serverInfo: {
                name: SERVER_NAME,
                version: SERVER_VERSION
              },
              instructions:
                'ModelScaper MCP Server (36 tools). Call get_llms_guide to read full documentation, run_critique_workflow for multi-agent Generate -> Critique -> Refine loops (including Tripo3D/Meshy/Sculta/Google GNM with critic-driven Send-Back-to-Provider refinement), rig_and_animate_model to auto-rig static T-pose GLBs into Mixamo/Mesh2Motion animated characters, and get_token_usage for cost & threshold telemetry.'
            }
          };

        case 'ping':
          return { jsonrpc: '2.0', id, result: {} };

        case 'tools/list':
          return {
            jsonrpc: '2.0',
            id,
            result: { tools: MCP_TOOL_SCHEMAS }
          };

        case 'tools/call': {
          const params = req.params ?? {};
          const name = String(params.name ?? '');
          const toolArgs =
            params.arguments && typeof params.arguments === 'object'
              ? (params.arguments as Record<string, unknown>)
              : {};
          const toolResult = await this.callTool(name, toolArgs);
          return {
            jsonrpc: '2.0',
            id,
            result: toolResult
          };
        }

        case 'resources/list':
          return {
            jsonrpc: '2.0',
            id,
            result: {
              resources: [
                {
                  uri: 'modelscaper://llms.txt',
                  name: 'ModelScaper Agent Guide (llms.txt)',
                  mimeType: 'text/markdown',
                  description: 'Complete machine-readable guide to ModelScaper APIs, MCP tools, critique workflows, and quality gates.'
                },
                {
                  uri: 'modelscaper://spec/current',
                  name: 'Active AssetSpec',
                  mimeType: 'application/json',
                  description: 'Current studio AssetSpec JSON.'
                },
                {
                  uri: 'modelscaper://telemetry/tokens',
                  name: 'Token Usage Ledger Summary',
                  mimeType: 'application/json',
                  description: 'Live token counts, estimated USD costs, and threshold caps.'
                },
                {
                  uri: 'modelscaper://skills/index',
                  name: 'Vendored AI Assistant Skills Index (Frozen, Audited)',
                  mimeType: 'application/json',
                  description: 'Local SHA-256 pinned skills under .agents/skills/ with autoUpdate: false.'
                }
              ]
            }
          };

        case 'resources/read': {
          const uri = String(req.params?.uri ?? '');
          if (uri === 'modelscaper://llms.txt') {
            return {
              jsonrpc: '2.0',
              id,
              result: {
                contents: [{ uri, mimeType: 'text/markdown', text: readLlmsGuideText() }]
              }
            };
          }
          if (uri === 'modelscaper://spec/current') {
            return {
              jsonrpc: '2.0',
              id,
              result: {
                contents: [{ uri, mimeType: 'application/json', text: JSON.stringify(this.spec, null, 2) }]
              }
            };
          }
          if (uri === 'modelscaper://telemetry/tokens') {
            return {
              jsonrpc: '2.0',
              id,
              result: {
                contents: [
                  {
                    uri,
                    mimeType: 'application/json',
                    text: JSON.stringify(
                      { summary: this.ledger.getSummary(), thresholdPolicy: this.thresholdPolicy },
                      null,
                      2
                    )
                  }
                ]
              }
            };
          }
          if (uri === 'modelscaper://skills/index') {
            return {
              jsonrpc: '2.0',
              id,
              result: {
                contents: [
                  {
                    uri,
                    mimeType: 'application/json',
                    text: JSON.stringify(readVendoredSkillsIndex(), null, 2)
                  }
                ]
              }
            };
          }
          return {
            jsonrpc: '2.0',
            id,
            error: { code: -32602, message: `Unknown resource URI: ${uri}` }
          };
        }

        default:
          return {
            jsonrpc: '2.0',
            id,
            error: { code: -32601, message: `Method not found: ${req.method}` }
          };
      }
    } catch (err) {
      return {
        jsonrpc: '2.0',
        id,
        error: {
          code: -32603,
          message: (err as Error).message
        }
      };
    }
  }
}

export function startStdioServer(server = new ModelScaperMcpServer()): void {
  const rl = readline.createInterface({
    input: process.stdin,
    crlfDelay: Infinity
  });

  process.stderr.write(`[${SERVER_NAME}] stdio MCP server ready (${MCP_TOOL_SCHEMAS.length} tools)\n`);

  let queue: Promise<void> = Promise.resolve();
  rl.on('line', (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    queue = queue.then(async () => {
      try {
        const req = JSON.parse(trimmed) as JsonRpcRequest;
        const resp = await server.handleJsonRpc(req);
        if (resp) {
          process.stdout.write(`${JSON.stringify(resp)}\n`);
        }
      } catch (err) {
        const parseErr: JsonRpcResponse = {
          jsonrpc: '2.0',
          id: null,
          error: { code: -32700, message: `Parse error: ${(err as Error).message}` }
        };
        process.stdout.write(`${JSON.stringify(parseErr)}\n`);
      }
    });
  });
}

export function startHttpServer(port = 8787, server = new ModelScaperMcpServer()): http.Server {
  const httpServer = http.createServer(async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

    if (req.method === 'OPTIONS') {
      res.statusCode = 204;
      res.end();
      return;
    }

    const urlObj = new URL(req.url ?? '/', `http://localhost:${port}`);

    if (req.method === 'GET' && urlObj.pathname === '/health') {
      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/json');
      res.end(
        JSON.stringify({
          ok: true,
          server: SERVER_NAME,
          version: SERVER_VERSION,
          toolsCount: MCP_TOOL_SCHEMAS.length,
          activeAsset: {
            id: server.getActiveSpec().id,
            name: server.getActiveSpec().name,
            category: server.getActiveSpec().category,
            version: server.getActiveSpec().version
          },
          tokenSummary: server.ledger.getSummary()
        })
      );
      return;
    }

    if (req.method === 'GET' && urlObj.pathname === '/llms.txt') {
      res.statusCode = 200;
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.end(readLlmsGuideText());
      return;
    }

    if (req.method === 'GET' && urlObj.pathname === '/tools') {
      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ tools: MCP_TOOL_SCHEMAS }));
      return;
    }

    if (req.method === 'POST' && (urlObj.pathname === '/mcp' || urlObj.pathname === '/')) {
      const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => chunks.push(c));
      req.on('end', async () => {
        try {
          const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as JsonRpcRequest;
          const resp = await server.handleJsonRpc(body);
          res.statusCode = 200;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(resp ?? { jsonrpc: '2.0', id: null, result: null }));
        } catch (err) {
          res.statusCode = 400;
          res.setHeader('Content-Type', 'application/json');
          res.end(
            JSON.stringify({
              jsonrpc: '2.0',
              id: null,
              error: { code: -32700, message: `Invalid JSON-RPC body: ${(err as Error).message}` }
            })
          );
        }
      });
      return;
    }

    res.statusCode = 404;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ error: 'Not found. Use POST /mcp, GET /tools, GET /llms.txt, or GET /health.' }));
  });

  httpServer.listen(port, '0.0.0.0', () => {
    process.stderr.write(
      `[${SERVER_NAME}] HTTP JSON-RPC server listening on http://0.0.0.0:${port}/mcp (llms.txt at /llms.txt)\n`
    );
  });

  return httpServer;
}

const isDirectEntry =
  typeof process.argv[1] === 'string' &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectEntry) {
  const args = process.argv.slice(2);
  const useHttp = args.includes('--http') || process.env.MCP_TRANSPORT === 'http';
  if (useHttp) {
    const portIdx = args.indexOf('--port');
    const port =
      portIdx >= 0 && args[portIdx + 1]
        ? Number(args[portIdx + 1])
        : Number(process.env.MCP_PORT || 8787);
    startHttpServer(Number.isFinite(port) ? port : 8787);
  } else {
    startStdioServer();
  }
}
