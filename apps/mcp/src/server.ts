import fs from 'node:fs';
import http from 'node:http';
import { registerHooks } from 'node:module';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import {
  createDefaultAssetSpec,
  ENGINE_PROFILES,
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
  CriticAgentConfig,
  CriticSpecialty,
  LlmProviderId,
  LlmProviderKeyConfig,
  McpToolName,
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
    'MCP Server exposing 35 3D asset creation, rigging, animation, QA, multi-agent critique, vendored 2D sprite skills, and export tools.',
    'Call `tools/list` to inspect tool schemas, `list_skills` to browse audited local skills, `run_critique_workflow` to execute multi-agent critique loops, and `get_token_usage` to inspect token budgets.'
  ].join('\n');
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
        'Execute a 1–4 round multi-agent Generate -> Critique -> Refine improvement loop using independent secondary-opinion critic personas (Topology & QA, Art Direction, Game Rigging). Works with live LLM API keys, headless CLIs (claude, codex, copilot, agy), Copilot SDK, or deterministic offline QA fallback.',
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
          critics,
          llmProviders: this.llmProviders,
          thresholdPolicy: this.thresholdPolicy,
          ledger: this.ledger
        });

        this.spec = result.finalSpec;
        this.saveVersion(`Critique workflow (${result.status}, score ${result.finalScore}/10)`);

        return ok({
          workflowId: result.workflowId,
          status: result.status,
          finalScore: result.finalScore,
          roundsCompleted: result.rounds.length,
          totalTokens: result.totalTokens,
          totalCostUsd: result.totalCostUsd,
          errorMessage: result.errorMessage,
          rounds: result.rounds.map((r) => ({
            round: r.round,
            generatorMode: r.generatorMode,
            generatorModel: r.generatorModel,
            generatorSummary: r.generatorSummary,
            averageScore: r.averageScore,
            allApproved: r.allApproved,
            appliedPatch: r.appliedPatch,
            verdicts: r.verdicts
          })),
          finalSpec: result.finalSpec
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
                'ModelScaper MCP Server. Call get_llms_guide to read full documentation, run_critique_workflow for multi-agent Generate -> Critique -> Refine asset improvement loops, and get_token_usage for cost & threshold telemetry.'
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
