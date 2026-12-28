import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Bone,
  Bot,
  Box,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CloudLightning,
  Coins,
  Cpu,
  Film,
  Footprints,
  KeyRound,
  Loader2,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldAlert,
  Sparkles,
  Terminal,
  Trash2,
  Wand2,
  XCircle
} from 'lucide-react';
import type { AssetSpec, PerformanceMetrics } from '@modelscaper/schema';
import type { ProviderInstanceConfig } from '@modelscaper/providers';
import {
  createDefaultCriticAgents,
  createDefaultLlmProviderConfigs,
  DEFAULT_THRESHOLD_POLICY,
  executeStudioCommand,
  fetchCliOAuthStatus,
  getEffectiveTransport,
  getModelsForProvider,
  globalTokenLedger,
  isLlmProviderConfigured,
  LLM_PROVIDER_META,
  runCritiqueImprovementLoop,
  type AssistantToolCallLog,
  type AutoRigStrategy,
  type CliOAuthStatusResponse,
  type CriticAgentConfig,
  type CritiqueRoundResult,
  type CritiqueWorkflowResult,
  type External3DGenerationBridge,
  type External3DGeneratorBackend,
  type ExternalMeshTelemetry,
  type ExternalRigType,
  type LlmProviderKeyConfig,
  type RigAndAnimateStageResult,
  type StudioToolContext,
  type ThresholdPolicy,
  type TokenUsageLedger
} from '@modelscaper/assistant';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Input,
  Label,
  NativeSelect,
  Separator,
  Slider,
  Switch,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea
} from '@/components/ui';
import { cn } from '@/lib/utils';

export interface AiHarnessPanelProps {
  spec: AssetSpec;
  onUpdateSpec: (patch: Partial<AssetSpec>, reason: string) => void;
  toolContext: StudioToolContext;
  metrics?: PerformanceMetrics;
  llmProviders?: LlmProviderKeyConfig[];
  thresholdPolicy?: ThresholdPolicy;
  ledger?: TokenUsageLedger;
  onOpenAiSettings?: () => void;
  onApplyWorkflowSpec?: (nextSpec: AssetSpec, reason: string) => void;
  assetProviders?: ProviderInstanceConfig[];
  externalBridge?: External3DGenerationBridge;
  onOpenAssetProviderSettings?: () => void;
  onQuickTestStage?: (stage: 'stride' | '2d_run' | 'dungeon') => void;
}

interface QuickChatEntry {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  toolCalls?: AssistantToolCallLog[];
  timestamp: string;
}

interface ServerTripoStatus {
  configured: boolean;
  keySource?: 'settings' | 'server_vault' | 'server_env' | 'none';
  baseUrl?: string;
  balance?: { data?: { balance?: number; frozen?: number } } | null;
  balanceError?: string | null;
}

interface ServerMeshyStatus {
  configured: boolean;
  keySource?: 'settings' | 'server_vault' | 'server_env' | 'none';
  baseUrl?: string;
}

type AnimSuiteId = 'combat' | 'stride' | 'shooter' | 'locomotion';

const MODEL_GENERATOR_BACKENDS: Record<
  External3DGeneratorBackend,
  {
    label: string;
    shortLabel: string;
    paid: boolean;
  }
> = {
  tripo3d: {
    label: 'Tripo3D v3 (AI 3D Mesh -> Critic Loop -> Auto-Rig)',
    shortLabel: 'Tripo3D v3',
    paid: true
  },
  meshy: {
    label: 'Meshy.ai v2 (AI 3D Mesh -> Critic Loop -> Auto-Rig)',
    shortLabel: 'Meshy.ai v2',
    paid: true
  },
  sculta: {
    label: 'Sculta CAD (Watertight 3D -> Critic Loop)',
    shortLabel: 'Sculta CAD',
    paid: false
  },
  google_gnm: {
    label: 'Google GNM (Human Body & Face -> Critic Loop)',
    shortLabel: 'Google GNM',
    paid: false
  },
  local_procedural: {
    label: 'Local Procedural Engine (Instant / Free)',
    shortLabel: 'Local Procedural',
    paid: false
  }
};

const MODEL_GENERATOR_ORDER: External3DGeneratorBackend[] = [
  'tripo3d',
  'meshy',
  'sculta',
  'google_gnm',
  'local_procedural'
];

const ANIMATION_SUITES: Record<
  AnimSuiteId,
  {
    label: string;
    clips: string[];
    targetClip: string;
  }
> = {
  combat: {
    label: 'Combat (idle · walk · run · jump · attack_sword)',
    clips: ['idle', 'walk', 'run', 'jump', 'attack_sword'],
    targetClip: 'attack_sword'
  },
  stride: {
    label: 'Stride 36m (idle · sprint · hurdle_jump · slide · drop_roll)',
    clips: ['idle', 'sprint', 'hurdle_jump', 'slide', 'drop_roll'],
    targetClip: 'sprint'
  },
  shooter: {
    label: 'Shooter (idle · rifle_run_shoot · slide_shoot · jump)',
    clips: ['idle', 'rifle_run_shoot', 'slide_shoot', 'jump'],
    targetClip: 'rifle_run_shoot'
  },
  locomotion: {
    label: 'Locomotion (idle · walk · run · jump)',
    clips: ['idle', 'walk', 'run', 'jump'],
    targetClip: 'run'
  }
};

const RIG_METHOD_LABELS: Record<RigAndAnimateStageResult['rigMethod'], string> = {
  tripo_v3_mixamo: 'Tripo3D v3 Mixamo',
  meshy_humanoid: 'Meshy Humanoid',
  local_auto_rigger: 'Local T-Pose Auto-Rigger',
  embedded_rig: 'Embedded Skeleton',
  skipped: 'Skipped',
  failed: 'Failed'
};

const PRESET_PROMPTS = [
  {
    label: 'Anime Dwarf Smith (Mobile)',
    prompt: 'Make a stocky anime dwarf smith with war hammer for mobile URP with sharp cel shading'
  },
  {
    label: 'Cyber Operative + Rifle',
    prompt: 'Create a sci-fi cyber operative in heroic proportions with rifle and focused expression for Three.js web'
  },
  {
    label: 'Timber Wolf Quadruped',
    prompt: 'Switch to a realistic timber wolf quadruped for Godot 4 with safe anatomical joint limits'
  },
  {
    label: 'Arcane Mage + Spell',
    prompt: 'Create a cartoon arcane mage with staff, spellbook, cape and charged spell cast'
  }
];

function formatTokensShort(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(n);
}

function getBackendShortLabel(backend?: External3DGeneratorBackend): string {
  if (!backend) return 'Generator';
  return MODEL_GENERATOR_BACKENDS[backend]?.shortLabel ?? backend;
}

function resolvePipelineStepIndex(stageText: string, pct: number): number {
  const lower = stageText.toLowerCase();
  if (lower.includes('complete') || lower.includes('finished') || lower.includes('animat') || pct >= 95) return 5;
  if (lower.includes('rig') || lower.includes('t-pose') || lower.includes('mixamo') || pct >= 80) return 4;
  if (lower.includes('refine') || lower.includes('send back') || lower.includes('sent back')) return 3;
  if (lower.includes('critic') || lower.includes('review') || pct >= 55) return 2;
  if (lower.includes('generat') || lower.includes('tripo') || lower.includes('meshy') || lower.includes('sculta') || lower.includes('gnm') || pct >= 22) {
    return 1;
  }
  return 0;
}

function formatSymmetryPct(telemetry: ExternalMeshTelemetry): string {
  const raw = telemetry.symmetryScore <= 1 ? telemetry.symmetryScore * 100 : telemetry.symmetryScore;
  return `${Math.round(Math.max(0, Math.min(100, raw)))}%`;
}

export const AiHarnessPanel: React.FC<AiHarnessPanelProps> = ({
  spec,
  onUpdateSpec,
  toolContext,
  metrics,
  llmProviders,
  thresholdPolicy,
  ledger = globalTokenLedger,
  onOpenAiSettings,
  onApplyWorkflowSpec,
  assetProviders,
  externalBridge,
  onOpenAssetProviderSettings,
  onQuickTestStage
}) => {
  const tripoProviderConfig = useMemo(
    () =>
      assetProviders?.find((p) => p.adapterId === 'tripo3d' && p.enabled && p.secrets.apiKey?.trim()) ??
      assetProviders?.find((p) => p.adapterId === 'tripo3d'),
    [assetProviders]
  );
  const meshyProviderConfig = useMemo(
    () =>
      assetProviders?.find((p) => p.adapterId === 'meshy' && p.enabled && p.secrets.apiKey?.trim()) ??
      assetProviders?.find((p) => p.adapterId === 'meshy'),
    [assetProviders]
  );

  const tripoSettingsKey = (tripoProviderConfig?.secrets.apiKey || '').trim();
  const tripoSettingsBaseUrl = (tripoProviderConfig?.baseUrl || '').trim();
  const meshySettingsKey = (meshyProviderConfig?.secrets.apiKey || '').trim();

  const [mode, setMode] = useState<'critique' | 'command'>('critique');
  const [prompt, setPrompt] = useState<string>(PRESET_PROMPTS[0].prompt);
  const [configOpen, setConfigOpen] = useState<boolean>(true);
  const [maxRounds, setMaxRounds] = useState<number>(3);
  const [minApprovalScore, setMinApprovalScore] = useState<number>(8.2);
  const [generatorProviderId, setGeneratorProviderId] = useState<string>('');
  const [generatorModel, setGeneratorModel] = useState<string>('');
  const [critics, setCritics] = useState<CriticAgentConfig[]>(() => createDefaultCriticAgents());
  const [oauthStatus, setOauthStatus] = useState<CliOAuthStatusResponse | null>(null);

  // External 3D Generator & Rigging/Animation Agent state
  const userPickedBackendRef = useRef<boolean>(false);
  const [modelGeneratorBackend, setModelGeneratorBackend] = useState<External3DGeneratorBackend>(() =>
    tripoSettingsKey ? 'tripo3d' : 'local_procedural'
  );
  const [tripoStatus, setTripoStatus] = useState<ServerTripoStatus | null>(null);
  const [meshyStatus, setMeshyStatus] = useState<ServerMeshyStatus | null>(null);
  const [checkingExternalStatus, setCheckingExternalStatus] = useState<boolean>(false);
  const [paidApproved, setPaidApproved] = useState<boolean>(false);

  const [rigConfigOpen, setRigConfigOpen] = useState<boolean>(true);
  const [autoRigAndAnimate, setAutoRigAndAnimate] = useState<boolean>(true);
  const [rigStrategy, setRigStrategy] = useState<AutoRigStrategy>('tripo_then_local');
  const [rigType, setRigType] = useState<ExternalRigType>(() => {
    if (spec.rigFamily.startsWith('quadruped') || spec.rigFamily === 'winged_quadruped') return 'quadruped';
    if (spec.rigFamily === 'avian') return 'avian';
    return 'biped';
  });
  const [animSuiteId, setAnimSuiteId] = useState<AnimSuiteId>('combat');

  const [running, setRunning] = useState<boolean>(false);
  const [riggingStandalone, setRiggingStandalone] = useState<boolean>(false);
  const [stageProgressText, setStageProgressText] = useState<string>('');
  const [stageProgressPct, setStageProgressPct] = useState<number>(0);
  const [liveRounds, setLiveRounds] = useState<CritiqueRoundResult[]>([]);
  const [workflowResult, setWorkflowResult] = useState<CritiqueWorkflowResult | null>(null);
  const [standaloneRigResult, setStandaloneRigResult] = useState<RigAndAnimateStageResult | null>(null);
  const [collapsedPromptRounds, setCollapsedPromptRounds] = useState<Record<number, boolean>>({});

  // Quick command chat state
  const [cmdInput, setCmdInput] = useState<string>('');
  const [chatHistory, setChatHistory] = useState<QuickChatEntry[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: 'Ready! Run a Multi-Agent Critique Loop (works offline with deterministic QA critics or live via OAuth-connected Copilot / Claude / Codex / Antigravity or API keys) or send quick studio commands.',
      timestamp: new Date().toISOString()
    }
  ]);

  // Fetch live OAuth status for CLI/SDK providers (GitHub Copilot, Claude Code, Codex, Antigravity)
  useEffect(() => {
    let active = true;
    const loadOAuth = () => {
      void fetchCliOAuthStatus().then((st) => {
        if (active && st) setOauthStatus(st);
      });
    };
    loadOAuth();
    const timer = window.setInterval(loadOAuth, 30_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [llmProviders]);

  // Poll Tripo3D & Meshy live provider readiness whenever assetProviders changes or on mount
  const refreshExternalProviderStatus = useCallback(async () => {
    setCheckingExternalStatus(true);
    try {
      const tripoHeaders: Record<string, string> = {};
      if (tripoSettingsKey) tripoHeaders['X-Tripo-Api-Key'] = tripoSettingsKey;
      if (tripoSettingsBaseUrl) tripoHeaders['X-Tripo-Base-Url'] = tripoSettingsBaseUrl;

      const meshyHeaders: Record<string, string> = {};
      if (meshySettingsKey) meshyHeaders['X-Meshy-Api-Key'] = meshySettingsKey;

      const [tripoRes, meshyRes] = await Promise.allSettled([
        fetch('/api/providers/tripo3d/status', {
          headers: tripoHeaders,
          credentials: 'same-origin'
        }),
        fetch('/api/providers/meshy/status', {
          headers: meshyHeaders,
          credentials: 'same-origin'
        })
      ]);

      let nextTripo: ServerTripoStatus = {
        configured: Boolean(tripoSettingsKey),
        keySource: tripoSettingsKey ? 'settings' : 'none',
        baseUrl: tripoSettingsBaseUrl || 'https://openapi.tripo3d.ai/v3',
        balance: null,
        balanceError: null
      };
      if (tripoRes.status === 'fulfilled' && tripoRes.value.ok) {
        try {
          nextTripo = (await tripoRes.value.json()) as ServerTripoStatus;
        } catch {
          // keep fallback
        }
      }
      setTripoStatus(nextTripo);

      if (!userPickedBackendRef.current && nextTripo.configured && !nextTripo.balanceError) {
        setModelGeneratorBackend('tripo3d');
      }

      let nextMeshy: ServerMeshyStatus = {
        configured: Boolean(meshySettingsKey),
        keySource: meshySettingsKey ? 'settings' : 'none',
        baseUrl: 'https://api.meshy.ai/openapi/v2'
      };
      if (meshyRes.status === 'fulfilled' && meshyRes.value.ok) {
        try {
          nextMeshy = (await meshyRes.value.json()) as ServerMeshyStatus;
        } catch {
          // keep fallback
        }
      }
      setMeshyStatus(nextMeshy);
    } finally {
      setCheckingExternalStatus(false);
    }
  }, [tripoSettingsKey, tripoSettingsBaseUrl, meshySettingsKey]);

  useEffect(() => {
    void refreshExternalProviderStatus();
  }, [refreshExternalProviderStatus]);

  // Subscribe to live TokenUsageLedger updates
  const [ledgerTick, setLedgerTick] = useState(0);
  useEffect(() => ledger.subscribe(() => setLedgerTick((t) => t + 1)), [ledger]);

  const rawProviders = useMemo(
    () => (llmProviders && llmProviders.length > 0 ? llmProviders : createDefaultLlmProviderConfigs()),
    [llmProviders]
  );

  const isProviderOAuthReady = (p: LlmProviderKeyConfig): boolean => {
    const transport = getEffectiveTransport(p);
    if (transport !== 'cli_headless' && transport !== 'copilot_sdk') return false;
    const st = oauthStatus?.providers?.[p.providerId];
    return Boolean(st?.authenticated && st.health !== 'expired');
  };

  // Auto-promote OAuth-authenticated CLI/SDK providers to enabled=true for runtime routing so Critique Loop never treats an active OAuth login as "(No Key)"
  const effectiveProviders = useMemo(
    () =>
      rawProviders.map((p) => {
        if (!p.enabled && isProviderOAuthReady(p)) {
          return { ...p, enabled: true };
        }
        return p;
      }),
    [rawProviders, oauthStatus]
  );

  const isProviderReady = (p: LlmProviderKeyConfig): boolean =>
    isLlmProviderConfigured(p) || isProviderOAuthReady(p);

  const providerOptionTag = (p: LlmProviderKeyConfig): string => {
    if (isProviderOAuthReady(p)) {
      const acct = oauthStatus?.providers?.[p.providerId]?.accountLabel;
      return acct ? `(OAuth ✓ ${acct})` : '(OAuth ✓)';
    }
    if (isLlmProviderConfigured(p)) return '✓';
    return '(No Key)';
  };

  const readyProviders = useMemo(
    () => effectiveProviders.filter((p) => isProviderReady(p)),
    [effectiveProviders, oauthStatus]
  );
  const effectivePolicy = thresholdPolicy ?? DEFAULT_THRESHOLD_POLICY;
  const summary = useMemo(() => ledger.getSummary(), [ledger, ledgerTick]);

  const activeCriticCount = critics.filter((c) => c.enabled).length;

  const isPaidBackend = modelGeneratorBackend === 'tripo3d' || modelGeneratorBackend === 'meshy';
  const tripoBalance = tripoStatus?.balance?.data?.balance;
  const tripoReady = Boolean((tripoStatus?.configured && !tripoStatus.balanceError) || tripoSettingsKey);
  const meshyReady = Boolean(meshyStatus?.configured || meshySettingsKey);
  const selectedPaidKeyMissing =
    (modelGeneratorBackend === 'tripo3d' && !tripoReady) ||
    (modelGeneratorBackend === 'meshy' && !meshyReady);
  const paidRunBlocked = isPaidBackend && (selectedPaidKeyMissing || !paidApproved);
  const selectedAnimSuite = ANIMATION_SUITES[animSuiteId];
  const activeRiggingReport = standaloneRigResult ?? workflowResult?.riggingStage ?? null;
  const isBusy = running || riggingStandalone;

  const updateCritic = (id: string, updater: (prev: CriticAgentConfig) => CriticAgentConfig) => {
    setCritics((prev) => prev.map((c) => (c.id === id ? updater(c) : c)));
  };

  const handleAddCustomCritic = () => {
    const idx = critics.length + 1;
    setCritics((prev) => [
      ...prev,
      {
        id: `critic-custom-${Date.now()}`,
        name: `Custom Critic #${idx}`,
        specialty: 'custom',
        enabled: true,
        providerKeyId: readyProviders[0]?.id ?? null,
        model: readyProviders[0]?.defaultModel ?? null,
        weight: 1.0,
        systemPrompt:
          'Review this ModelScaper AssetSpec for prompt fidelity, game readiness, and metadata completeness. Return strict JSON with score, approved, summary, issues, and suggestedToolPatch.'
      }
    ]);
  };

  const handleRunCritiqueLoop = async () => {
    const cleanPrompt = prompt.trim();
    if (!cleanPrompt || isBusy || paidRunBlocked) return;
    setRunning(true);
    setLiveRounds([]);
    setWorkflowResult(null);
    setStandaloneRigResult(null);
    setCollapsedPromptRounds({});
    setStageProgressText(
      modelGeneratorBackend === 'local_procedural'
        ? 'Synthesizing local procedural draft & preparing critics…'
        : `Prompt Engineer: crafting T-pose 3D prompt for ${getBackendShortLabel(modelGeneratorBackend)}…`
    );
    setStageProgressPct(6);

    try {
      const result = await runCritiqueImprovementLoop({
        prompt: cleanPrompt,
        initialSpec: spec,
        maxRounds,
        minApprovalScore,
        requireAllCriticsApproved: true,
        generator: {
          providerKeyId: generatorProviderId || null,
          model: generatorModel || null
        },
        externalGenerator:
          modelGeneratorBackend !== 'local_procedural'
            ? {
                backend: modelGeneratorBackend,
                autoRigAndAnimate,
                rigStrategy: autoRigAndAnimate ? rigStrategy : 'skip',
                rigType,
                targetClipId: selectedAnimSuite.targetClip,
                animationSuite: selectedAnimSuite.clips,
                bridge: externalBridge
              }
            : undefined,
        critics,
        llmProviders: effectiveProviders,
        thresholdPolicy: effectivePolicy,
        ledger,
        metrics,
        onRoundComplete: (roundRes) => {
          setLiveRounds((prev) => [...prev, roundRes]);
        },
        onStageProgress: (stage, pct) => {
          setStageProgressText(stage);
          if (typeof pct === 'number') {
            setStageProgressPct(Math.max(0, Math.min(100, Math.round(pct))));
          }
        }
      });

      setWorkflowResult(result);

      if (result.rounds.length > 0 && result.status !== 'threshold_blocked') {
        const backendSuffix =
          modelGeneratorBackend !== 'local_procedural' ? ` · ${getBackendShortLabel(modelGeneratorBackend)}` : '';
        if (onApplyWorkflowSpec) {
          onApplyWorkflowSpec(
            result.finalSpec,
            `Critique Loop (${result.rounds.length}r · ${result.finalScore}/10${backendSuffix})`
          );
        } else {
          const { id: _id, version: _v, createdAt: _c, updatedAt: _u, ...patch } = result.finalSpec;
          onUpdateSpec(patch, `Critique Loop (${result.rounds.length}r · ${result.finalScore}/10${backendSuffix})`);
        }
      }

      if (isPaidBackend) {
        void refreshExternalProviderStatus();
      }
    } finally {
      setRunning(false);
    }
  };

  const handleRigAndAnimateCurrent = async () => {
    if (!spec.externalGlbUrl || !externalBridge?.rigAndAnimateModel || isBusy) return;
    setRiggingStandalone(true);
    setStandaloneRigResult(null);
    setStageProgressText('Rigging & Animation Agent: preparing T-pose rig & Mesh2Motion clips…');
    setStageProgressPct(25);

    try {
      const latestTaskId =
        workflowResult?.rounds[workflowResult.rounds.length - 1]?.externalTaskId ??
        liveRounds[liveRounds.length - 1]?.externalTaskId ??
        null;
      const effectiveStrategy: AutoRigStrategy = rigStrategy === 'skip' ? 'tripo_then_local' : rigStrategy;

      const rigRes = await externalBridge.rigAndAnimateModel({
        backend: modelGeneratorBackend,
        glbUrl: spec.externalGlbUrl,
        taskId: latestTaskId,
        rigStrategy: effectiveStrategy,
        rigType,
        targetClipId: selectedAnimSuite.targetClip,
        animationSuite: selectedAnimSuite.clips,
        spec,
        onProgress: (stage, pct) => {
          setStageProgressText(stage);
          if (typeof pct === 'number') {
            setStageProgressPct(Math.max(0, Math.min(100, Math.round(pct))));
          }
        }
      });

      setStandaloneRigResult(rigRes);
      setStageProgressPct(100);
      setStageProgressText(rigRes.success ? 'Rigging & Animation complete!' : 'Rigging stage finished with issues.');

      if (rigRes.riggedGlbUrl) {
        const nextClip = rigRes.activeClipId || selectedAnimSuite.targetClip;
        const reason = `Auto-Rigged & Animated (${RIG_METHOD_LABELS[rigRes.rigMethod]} · ${rigRes.boneCount} bones)`;
        if (onApplyWorkflowSpec) {
          onApplyWorkflowSpec(
            {
              ...spec,
              externalGlbUrl: rigRes.riggedGlbUrl,
              activeClipId: nextClip
            },
            reason
          );
        } else {
          onUpdateSpec(
            {
              externalGlbUrl: rigRes.riggedGlbUrl,
              activeClipId: nextClip
            },
            reason
          );
        }
      }

      if (rigRes.creditsConsumed && rigRes.creditsConsumed > 0) {
        void refreshExternalProviderStatus();
      }
    } catch (err) {
      setStandaloneRigResult({
        attempted: true,
        success: false,
        rigMethod: 'failed',
        riggedGlbUrl: null,
        boneCount: 0,
        hasMixamoMap: false,
        activeClipId: selectedAnimSuite.targetClip,
        verifiedClips: [],
        summary: 'Standalone Rig & Animate Agent encountered an error.',
        error: (err as Error).message
      });
    } finally {
      setRiggingStandalone(false);
    }
  };

  const handleApplyRoundSpec = (roundRes: CritiqueRoundResult) => {
    if (onApplyWorkflowSpec) {
      onApplyWorkflowSpec(roundRes.specAfter, `Applied Critique Round ${roundRes.round} (${roundRes.averageScore}/10)`);
    } else {
      const { id: _id, version: _v, createdAt: _c, updatedAt: _u, ...patch } = roundRes.specAfter;
      onUpdateSpec(patch, `Applied Critique Round ${roundRes.round} (${roundRes.averageScore}/10)`);
    }
  };

  const handleRunQuickCommand = async () => {
    const clean = cmdInput.trim();
    if (!clean) return;
    setCmdInput('');
    const userEntry: QuickChatEntry = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: clean,
      timestamp: new Date().toISOString()
    };
    setChatHistory((prev) => [...prev, userEntry]);

    const res = await executeStudioCommand(clean, toolContext);
    const botEntry: QuickChatEntry = {
      id: `a-${Date.now() + 1}`,
      role: 'assistant',
      text: res.reply,
      toolCalls: res.toolCalls,
      timestamp: new Date().toISOString()
    };
    setChatHistory((prev) => [...prev, botEntry]);
  };

  const selectedGenProvider = effectiveProviders.find((p) => p.id === generatorProviderId);
  const genModels = selectedGenProvider ? getModelsForProvider(selectedGenProvider.providerId) : [];

  const pipelineSteps =
    modelGeneratorBackend === 'local_procedural'
      ? ['Draft Spec', 'Critic Review', 'Refine Patch', 'Apply']
      : [
          'Prompt Engineer',
          `${getBackendShortLabel(modelGeneratorBackend)} Generate`,
          'Critic Review',
          'Refine & Send Back',
          'Auto-Rig T-Pose',
          'Animate!'
        ];
  const activeStepIdx = resolvePipelineStepIndex(stageProgressText, stageProgressPct);

  return (
    <div className="flex flex-col gap-2">
      {/* Live Token / Cost Telemetry Badge Bar */}
      <Card>
        <CardHeader>
          <CardTitle>
            <span className="inline-flex min-w-0 items-center gap-1.5 text-foreground">
              <Bot className="h-3 w-3 shrink-0 text-sky-400" />
              <span className="truncate">AI Harness &amp; Critique</span>
            </span>
            {onOpenAiSettings && (
              <Button
                variant="outline"
                size="xs"
                className="shrink-0"
                onClick={onOpenAiSettings}
                title="Configure LLM API keys, models, and token/USD caps"
              >
                <KeyRound className="h-3 w-3" /> Keys &amp; Caps
              </Button>
            )}
          </CardTitle>
        </CardHeader>

        <CardContent className="gap-1.5">
          <div className="flex flex-wrap items-center gap-1">
            <Badge variant={readyProviders.length > 0 ? 'success' : 'info'}>
              <Cpu className="h-2.5 w-2.5" />
              {readyProviders.length > 0 ? `${readyProviders.length} Live LLM Ready` : 'Offline QA Mode'}
            </Badge>
            <Badge
              variant="purple"
              className="tabular-nums"
              title={`In: ${summary.tokensIn} · Out: ${summary.tokensOut} · Cache: ${summary.cacheReadTokens + summary.cacheWriteTokens}`}
            >
              {formatTokensShort(summary.totalTokens)} tok
            </Badge>
            <Badge
              variant={
                effectivePolicy.emergencyStop
                  ? 'warning'
                  : summary.dailyCostUsd >= effectivePolicy.globalDailyUsdCap * 0.8
                    ? 'warning'
                    : 'success'
              }
              className="tabular-nums"
              title={`Today: $${summary.dailyCostUsd.toFixed(4)} / $${effectivePolicy.globalDailyUsdCap.toFixed(2)} cap`}
            >
              <Coins className="h-2.5 w-2.5" />${summary.totalCostUsd.toFixed(4)}
            </Badge>
          </div>

          {effectivePolicy.emergencyStop && (
            <div className="flex items-center gap-1.5 rounded-md border border-red-500/40 bg-red-500/12 px-2 py-1.5 text-[11px] text-red-300">
              <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
              <span>Emergency Stop active — paid LLM calls paused.</span>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Mode Tabs */}
      <Tabs value={mode} onValueChange={(v) => setMode(v as 'critique' | 'command')}>
        <TabsList className="w-full">
          <TabsTrigger value="critique" className="min-w-0 truncate">
            Critique Loop ({activeCriticCount})
          </TabsTrigger>
          <TabsTrigger value="command" className="min-w-0 truncate">
            Quick Command
          </TabsTrigger>
        </TabsList>

        <TabsContent value="critique" className="mt-2 flex flex-col gap-2">
          {/* 1. 3D Model Generator Engine Selector Card */}
          <Card className={cn(modelGeneratorBackend !== 'local_procedural' && 'border-sky-500/40')}>
            <CardHeader>
              <CardTitle>
                <span className="inline-flex min-w-0 items-center gap-1.5 text-foreground">
                  <CloudLightning className="h-3.5 w-3.5 shrink-0 text-sky-400" />
                  <span className="truncate">3D Model Generator Engine</span>
                </span>
                <div className="flex shrink-0 items-center gap-1">
                  {modelGeneratorBackend === 'tripo3d' && (
                    <Badge
                      variant={
                        tripoReady
                          ? 'success'
                          : tripoStatus?.balanceError
                            ? 'destructive'
                            : 'warning'
                      }
                      className="max-w-[165px] truncate tabular-nums"
                      title={tripoStatus?.balanceError || undefined}
                    >
                      {checkingExternalStatus && !tripoStatus
                        ? 'Checking Tripo3D…'
                        : tripoReady
                          ? typeof tripoBalance === 'number'
                            ? `Tripo3D Connected ✓ (${tripoBalance.toLocaleString()} cr)`
                            : 'Tripo3D Connected ✓'
                          : tripoStatus?.balanceError
                            ? 'Tripo3D Auth Error'
                            : 'Needs Tripo3D Key'}
                    </Badge>
                  )}
                  {modelGeneratorBackend === 'meshy' && (
                    <Badge
                      variant={meshyReady ? 'success' : 'warning'}
                      className="max-w-[155px] truncate"
                    >
                      {checkingExternalStatus && !meshyStatus
                        ? 'Checking Meshy…'
                        : meshyReady
                          ? 'Meshy.ai Connected ✓'
                          : 'Needs Meshy Key'}
                    </Badge>
                  )}
                  {modelGeneratorBackend === 'sculta' && (
                    <Badge variant="info" className="shrink-0">
                      Sculta CAD ✓
                    </Badge>
                  )}
                  {modelGeneratorBackend === 'google_gnm' && (
                    <Badge variant="info" className="shrink-0">
                      Google GNM ✓
                    </Badge>
                  )}
                  {modelGeneratorBackend === 'local_procedural' && (
                    <Badge variant="success" className="shrink-0">
                      Local Free ✓
                    </Badge>
                  )}
                  <Button
                    variant="ghost"
                    size="iconXs"
                    onClick={() => void refreshExternalProviderStatus()}
                    disabled={checkingExternalStatus}
                    title="Refresh Tripo3D & Meshy.ai connection status"
                    aria-label="Refresh external 3D provider status"
                  >
                    <RefreshCw className={cn('h-3 w-3', checkingExternalStatus && 'animate-spin')} />
                  </Button>
                </div>
              </CardTitle>
            </CardHeader>

            <CardContent className="gap-2">
              <div className="flex items-center gap-1.5">
                <NativeSelect
                  aria-label="3D Model Generator Backend"
                  value={modelGeneratorBackend}
                  onChange={(e) => {
                    userPickedBackendRef.current = true;
                    setModelGeneratorBackend(e.target.value as External3DGeneratorBackend);
                  }}
                  className="min-w-0 flex-1"
                >
                  {MODEL_GENERATOR_ORDER.map((backendId) => (
                    <option key={backendId} value={backendId}>
                      {MODEL_GENERATOR_BACKENDS[backendId].label}
                    </option>
                  ))}
                </NativeSelect>

                {selectedPaidKeyMissing && onOpenAssetProviderSettings && (
                  <Button
                    variant="outline"
                    size="xs"
                    className="shrink-0 border-amber-500/50 text-amber-300 hover:bg-amber-500/15"
                    onClick={onOpenAssetProviderSettings}
                    title="Open 3D & Audio Provider Settings to configure API key"
                  >
                    <KeyRound className="h-3 w-3" /> Set Key
                  </Button>
                )}
              </div>

              {isPaidBackend && (
                <div
                  className={cn(
                    'flex flex-col gap-1.5 rounded-md border p-2 transition-colors',
                    paidApproved
                      ? 'border-emerald-500/40 bg-emerald-500/8'
                      : 'border-amber-500/45 bg-amber-500/10'
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 flex-col">
                      <Label
                        htmlFor="ai-harness-paid-approve"
                        className="cursor-pointer text-[11.5px] font-semibold text-foreground"
                      >
                        Approve Paid Provider Runs
                      </Label>
                      <span className="text-[10.5px] tabular-nums text-muted-foreground">
                        Est. spend: ~25 cr/round + 20 cr Mixamo Auto-Rig
                        {autoRigAndAnimate && rigStrategy === 'local_auto_rig'
                          ? ' (Local Auto-Rig: 0 cr)'
                          : ''}
                        {' · '}up to ~
                        {maxRounds * 25 +
                          (autoRigAndAnimate && rigStrategy !== 'local_auto_rig' ? 20 : 0)}{' '}
                        cr max
                      </span>
                    </div>
                    <Switch
                      id="ai-harness-paid-approve"
                      checked={paidApproved}
                      onCheckedChange={setPaidApproved}
                    />
                  </div>
                </div>
              )}

              {modelGeneratorBackend !== 'local_procedural' && !externalBridge?.generateModel && (
                <div className="flex items-center gap-1.5 rounded-md border border-border/70 bg-muted/40 px-2 py-1 text-[10.5px] text-muted-foreground">
                  <Box className="h-3 w-3 shrink-0 text-sky-400" />
                  <span>External 3D bridge inactive — loop will evaluate prompt &amp; AssetSpec locally.</span>
                </div>
              )}
            </CardContent>
          </Card>

          {/* 2. Post-Approval Rigging & Animation Agent Section */}
          {modelGeneratorBackend !== 'local_procedural' && (
            <Card className="border-emerald-500/30">
              <CardHeader className={cn(!rigConfigOpen && 'pb-2.5')}>
                <button
                  type="button"
                  onClick={() => setRigConfigOpen((o) => !o)}
                  className="flex w-full cursor-pointer items-center justify-between gap-1.5 rounded-sm text-left focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                  aria-expanded={rigConfigOpen}
                >
                  <span className="inline-flex min-w-0 items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-emerald-300">
                    <Bone className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">Post-Approval Rigging &amp; Animation Agent</span>
                  </span>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <Badge variant={autoRigAndAnimate ? 'success' : 'secondary'}>
                      {autoRigAndAnimate ? `${rigType} · ${animSuiteId}` : 'Off'}
                    </Badge>
                    {rigConfigOpen ? (
                      <ChevronUp className="h-3.5 w-3.5 text-muted-foreground" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
                    )}
                  </div>
                </button>
              </CardHeader>

              {rigConfigOpen && (
                <CardContent className="gap-2">
                  <div className="flex items-center justify-between gap-2 rounded-md border border-border/70 bg-background/50 px-2 py-1.5">
                    <Label
                      htmlFor="ai-harness-auto-rig-toggle"
                      className="cursor-pointer text-[11.5px] font-medium text-foreground"
                    >
                      Auto-Rig T-Pose &amp; Animate After Critique
                    </Label>
                    <Switch
                      id="ai-harness-auto-rig-toggle"
                      checked={autoRigAndAnimate}
                      onCheckedChange={setAutoRigAndAnimate}
                    />
                  </div>

                  <div className="flex flex-col gap-1">
                    <Label htmlFor="ai-harness-rig-strategy">Rigging Strategy</Label>
                    <NativeSelect
                      id="ai-harness-rig-strategy"
                      value={rigStrategy}
                      disabled={!autoRigAndAnimate}
                      onChange={(e) => setRigStrategy(e.target.value as AutoRigStrategy)}
                    >
                      <option value="tripo_then_local">
                        Tripo3D Mixamo Auto-Rig → Local T-Pose Auto-Rigger Fallback
                      </option>
                      <option value="local_auto_rig">
                        Local T-Pose Auto-Rigger (Free &amp; Instant · 22-Bone Mixamo)
                      </option>
                      <option value="provider_only">Provider Rig Only</option>
                    </NativeSelect>
                  </div>

                  <div className="grid grid-cols-2 gap-1.5">
                    <div className="flex min-w-0 flex-col gap-1">
                      <Label htmlFor="ai-harness-rig-type">Rig Type</Label>
                      <NativeSelect
                        id="ai-harness-rig-type"
                        value={rigType}
                        disabled={!autoRigAndAnimate}
                        onChange={(e) => setRigType(e.target.value as ExternalRigType)}
                      >
                        <option value="biped">Biped (Human / Mech / Hero)</option>
                        <option value="quadruped">Quadruped (Wolf / Horse / Beast)</option>
                        <option value="avian">Avian (Bird / Dragon)</option>
                      </NativeSelect>
                    </div>

                    <div className="flex min-w-0 flex-col gap-1">
                      <Label htmlFor="ai-harness-anim-suite">Animation Suite</Label>
                      <NativeSelect
                        id="ai-harness-anim-suite"
                        value={animSuiteId}
                        disabled={!autoRigAndAnimate}
                        onChange={(e) => setAnimSuiteId(e.target.value as AnimSuiteId)}
                      >
                        <option value="combat">Combat (5 clips)</option>
                        <option value="stride">Stride 36m (5 clips)</option>
                        <option value="shooter">Shooter (4 clips)</option>
                        <option value="locomotion">Locomotion (4 clips)</option>
                      </NativeSelect>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1">
                    <span className="text-[10px] font-medium text-muted-foreground">Clips:</span>
                    {selectedAnimSuite.clips.map((clipId) => (
                      <Badge
                        key={clipId}
                        variant={clipId === selectedAnimSuite.targetClip ? 'info' : 'secondary'}
                        className="text-[9.5px]"
                      >
                        {clipId}
                        {clipId === selectedAnimSuite.targetClip ? ' ★' : ''}
                      </Badge>
                    ))}
                  </div>
                </CardContent>
              )}
            </Card>
          )}

          {/* 3. Prompt Composer & Run Actions */}
          <Card>
            <CardHeader>
              <CardTitle>
                <span className="truncate">Asset Brief / Refinement Prompt</span>
                <Badge variant="secondary" className="shrink-0">
                  {spec.engineProfile}
                </Badge>
              </CardTitle>
            </CardHeader>
            <CardContent className="gap-2">
              <Textarea
                rows={3}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="Describe the 3D asset, style, gear, rig, or engine target..."
                aria-label="Asset brief or refinement prompt"
              />

              <div className="flex flex-wrap gap-1">
                {PRESET_PROMPTS.map((p) => (
                  <Button
                    key={p.label}
                    variant="outline"
                    size="xs"
                    className="h-auto px-1.5 py-0.5 text-[10px]"
                    onClick={() => setPrompt(p.prompt)}
                  >
                    {p.label}
                  </Button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <Button
                  variant="default"
                  size="sm"
                  onClick={() => void handleRunCritiqueLoop()}
                  disabled={isBusy || !prompt.trim() || paidRunBlocked}
                  className="min-w-0 flex-1"
                >
                  {running ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
                      <span className="truncate">Running Agent Loop…</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">
                        {modelGeneratorBackend === 'local_procedural'
                          ? `Run Generate → Critique → Refine (${maxRounds}r)`
                          : `Run ${getBackendShortLabel(modelGeneratorBackend)} → Critique${autoRigAndAnimate ? ' → Auto-Rig' : ''} (${maxRounds}r)`}
                      </span>
                    </>
                  )}
                </Button>

                {spec.externalGlbUrl && externalBridge?.rigAndAnimateModel && (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => void handleRigAndAnimateCurrent()}
                    disabled={isBusy}
                    className="shrink-0 border-emerald-500/45 text-emerald-200 hover:bg-emerald-500/15"
                    title="Run the Rigging & Animation Agent on the current GLB in the viewport without re-generating"
                  >
                    {riggingStandalone ? (
                      <>
                        <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
                        <span>Rigging…</span>
                      </>
                    ) : (
                      <>
                        <Wand2 className="h-3.5 w-3.5 shrink-0" />
                        <span>Rig &amp; Animate Current GLB</span>
                      </>
                    )}
                  </Button>
                )}
              </div>

              {paidRunBlocked && (
                <div className="flex items-center justify-between gap-2 rounded-md border border-amber-500/45 bg-amber-500/10 px-2 py-1.5 text-[11px] text-amber-200">
                  <span className="inline-flex min-w-0 items-center gap-1.5">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                    <span className="leading-snug">
                      {selectedPaidKeyMissing
                        ? `${getBackendShortLabel(modelGeneratorBackend)} API key is required before running paid generations.`
                        : `Enable "Approve Paid Provider Runs" above to run ${getBackendShortLabel(modelGeneratorBackend)}.`}
                    </span>
                  </span>
                  {selectedPaidKeyMissing && onOpenAssetProviderSettings && (
                    <Button
                      variant="outline"
                      size="xs"
                      className="shrink-0 border-amber-500/50 text-amber-200"
                      onClick={onOpenAssetProviderSettings}
                    >
                      Provider Settings
                    </Button>
                  )}
                </div>
              )}
            </CardContent>
          </Card>

          {/* 4. Live Pipeline Stage Banner (while running loop or standalone rig) */}
          {isBusy && (
            <Card className="border-sky-500/50 bg-sky-500/8">
              <CardContent className="gap-2 pt-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex min-w-0 items-center gap-1.5 text-xs font-semibold text-sky-200">
                    <Activity className="h-3.5 w-3.5 shrink-0 animate-pulse text-sky-400" />
                    <span className="truncate">
                      {stageProgressText || 'Executing multi-agent pipeline…'}
                    </span>
                  </span>
                  <Badge variant="info" className="shrink-0 tabular-nums">
                    {stageProgressPct}%
                  </Badge>
                </div>

                <div className="h-1.5 w-full overflow-hidden rounded-full bg-secondary">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-sky-400 via-cyan-300 to-emerald-400 transition-all duration-300"
                    style={{ width: `${Math.max(4, Math.min(100, stageProgressPct))}%` }}
                  />
                </div>

                <div className="flex flex-wrap items-center gap-1">
                  {pipelineSteps.map((step, idx) => {
                    const isActive = idx === Math.min(activeStepIdx, pipelineSteps.length - 1);
                    const isDone = idx < activeStepIdx;
                    return (
                      <Badge
                        key={step}
                        variant={isActive ? 'info' : isDone ? 'success' : 'secondary'}
                        className={cn(
                          'text-[9.5px]',
                          isActive && 'ring-1 ring-sky-400/60',
                          !isActive && !isDone && 'opacity-65'
                        )}
                      >
                        {isDone ? '✓ ' : ''}
                        {step}
                      </Badge>
                    );
                  })}
                </div>
              </CardContent>
            </Card>
          )}

          {/* Collapsible Loop & Secondary Opinion Critics Config */}
          <Card>
            <CardHeader className={cn(!configOpen && 'pb-2.5')}>
              <button
                type="button"
                onClick={() => setConfigOpen((o) => !o)}
                className="flex w-full cursor-pointer items-center justify-between gap-1.5 rounded-sm text-left focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                aria-expanded={configOpen}
              >
                <span className="truncate text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                  Loop &amp; Critic Routing ({activeCriticCount} · {maxRounds}r)
                </span>
                {configOpen ? (
                  <ChevronUp className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                )}
              </button>
            </CardHeader>

            {configOpen && (
              <CardContent>
                <div className="grid grid-cols-2 gap-2">
                  <div className="flex min-w-0 flex-col gap-1">
                    <div className="flex items-center justify-between">
                      <Label>Max Rounds</Label>
                      <span className="text-[10.5px] font-medium tabular-nums text-muted-foreground">{maxRounds}</span>
                    </div>
                    <div className="grid grid-cols-4 gap-1">
                      {[1, 2, 3, 4].map((r) => (
                        <Button
                          key={r}
                          variant={maxRounds === r ? 'active' : 'outline'}
                          size="xs"
                          className="w-full px-0 tabular-nums"
                          onClick={() => setMaxRounds(r)}
                        >
                          {r}
                        </Button>
                      ))}
                    </div>
                  </div>

                  <div className="flex min-w-0 flex-col gap-1">
                    <div className="flex items-center justify-between">
                      <Label>Min Score</Label>
                      <span className="text-[10.5px] font-medium tabular-nums text-muted-foreground">
                        {minApprovalScore.toFixed(1)}/10
                      </span>
                    </div>
                    <Slider
                      min={6.5}
                      max={9.5}
                      step={0.1}
                      value={[minApprovalScore]}
                      onValueChange={([v]) => setMinApprovalScore(v)}
                      className="h-6"
                      aria-label="Minimum approval score"
                    />
                  </div>
                </div>

                {/* Generator Provider / Model */}
                <div className="flex flex-col gap-1.5 rounded-md border border-border/70 bg-background/50 p-2">
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[11px] font-semibold text-sky-300">
                      {modelGeneratorBackend === 'local_procedural'
                        ? 'Generator Agent'
                        : 'Prompt Engineer LLM'}
                    </span>
                    <Badge variant="secondary" className="max-w-[130px] truncate">
                      {selectedGenProvider ? LLM_PROVIDER_META[selectedGenProvider.providerId].name : 'Offline Synthesizer'}
                    </Badge>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <NativeSelect
                      aria-label="Generator provider"
                      value={generatorProviderId}
                      onChange={(e) => {
                        const nextId = e.target.value;
                        setGeneratorProviderId(nextId);
                        const found = effectiveProviders.find((p) => p.id === nextId);
                        setGeneratorModel(found?.defaultModel ?? '');
                      }}
                    >
                      <option value="">Offline Deterministic (Free)</option>
                      {effectiveProviders.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.label} {providerOptionTag(p)}
                        </option>
                      ))}
                    </NativeSelect>
                    <NativeSelect
                      aria-label="Generator model"
                      value={generatorModel}
                      disabled={!selectedGenProvider}
                      onChange={(e) => setGeneratorModel(e.target.value)}
                    >
                      {!selectedGenProvider ? (
                        <option value="">deterministic-synthesizer-v1</option>
                      ) : (
                        genModels.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.displayName}
                          </option>
                        ))
                      )}
                    </NativeSelect>
                  </div>
                </div>

                <Separator />

                {/* Secondary Opinion Critique Agents */}
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[11px] font-semibold text-foreground/90">Secondary Opinion Critics</span>
                  <Button variant="outline" size="xs" onClick={handleAddCustomCritic}>
                    <Plus className="h-3 w-3" /> Add Critic
                  </Button>
                </div>

                <div className="flex flex-col gap-1.5">
                  {critics.map((critic) => {
                    const assignedProvider = effectiveProviders.find((p) => p.id === critic.providerKeyId);
                    const criticModels = assignedProvider
                      ? getModelsForProvider(assignedProvider.providerId)
                      : [];
                    return (
                      <div
                        key={critic.id}
                        className={cn(
                          'flex flex-col gap-1.5 rounded-md border p-2 transition-opacity',
                          critic.enabled
                            ? 'border-border/80 bg-background/55 opacity-100'
                            : 'border-border/50 bg-background/30 opacity-60'
                        )}
                      >
                        <div className="flex items-center justify-between gap-1.5">
                          <div className="flex min-w-0 items-center gap-1.5">
                            <Switch
                              id={`critic-toggle-${critic.id}`}
                              checked={critic.enabled}
                              onCheckedChange={(checked) =>
                                updateCritic(critic.id, (prev) => ({ ...prev, enabled: checked }))
                              }
                            />
                            <Label
                              htmlFor={`critic-toggle-${critic.id}`}
                              className="cursor-pointer truncate text-[11px] font-semibold text-foreground"
                            >
                              {critic.name}
                            </Label>
                          </div>
                          <div className="flex shrink-0 items-center gap-1">
                            <Badge variant="purple">{critic.specialty}</Badge>
                            {critic.specialty === 'custom' && (
                              <Button
                                variant="destructive"
                                size="iconXs"
                                onClick={() => setCritics((prev) => prev.filter((c) => c.id !== critic.id))}
                                title="Remove custom critic"
                                aria-label="Remove custom critic"
                              >
                                <Trash2 className="h-3 w-3" />
                              </Button>
                            )}
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-1.5">
                          <NativeSelect
                            aria-label={`${critic.name} provider`}
                            value={critic.providerKeyId ?? ''}
                            onChange={(e) => {
                              const nextKeyId = e.target.value || null;
                              const nextProv = effectiveProviders.find((p) => p.id === nextKeyId);
                              updateCritic(critic.id, (prev) => ({
                                ...prev,
                                providerKeyId: nextKeyId,
                                model: nextProv?.defaultModel ?? null
                              }));
                            }}
                          >
                            <option value="">Offline QA Critic (Free)</option>
                            {effectiveProviders.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.label} {providerOptionTag(p)}
                              </option>
                            ))}
                          </NativeSelect>

                          <NativeSelect
                            aria-label={`${critic.name} model`}
                            value={critic.model ?? ''}
                            disabled={!assignedProvider}
                            onChange={(e) =>
                              updateCritic(critic.id, (prev) => ({ ...prev, model: e.target.value || null }))
                            }
                          >
                            {!assignedProvider ? (
                              <option value="">deterministic-qa-v1</option>
                            ) : (
                              criticModels.map((m) => (
                                <option key={m.id} value={m.id}>
                                  {m.displayName}
                                </option>
                              ))
                            )}
                          </NativeSelect>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </CardContent>
            )}
          </Card>

          {/* Workflow Status Banner */}
          {workflowResult && (
            <Card
              className={cn(
                workflowResult.status === 'approved'
                  ? 'border-emerald-500/50'
                  : workflowResult.status === 'threshold_blocked' || workflowResult.status === 'error'
                    ? 'border-red-500/50'
                    : 'border-amber-500/50'
              )}
            >
              <CardContent className="gap-1.5 pt-2.5">
                <div className="flex items-center justify-between gap-1.5">
                  <span className="inline-flex min-w-0 items-center gap-1.5 text-xs font-semibold text-foreground">
                    {workflowResult.status === 'approved' ? (
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                    ) : workflowResult.status === 'threshold_blocked' || workflowResult.status === 'error' ? (
                      <XCircle className="h-3.5 w-3.5 shrink-0 text-red-400" />
                    ) : (
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                    )}
                    <span className="truncate">
                      {workflowResult.status === 'approved'
                        ? `Approved in ${workflowResult.rounds.length} round(s)`
                        : workflowResult.status === 'threshold_blocked'
                          ? 'Blocked by Token/USD Threshold'
                          : workflowResult.status === 'error'
                            ? 'Workflow Error'
                            : `Completed ${workflowResult.rounds.length} round(s)`}
                    </span>
                  </span>
                  <Badge
                    variant={
                      workflowResult.finalScore >= minApprovalScore
                        ? 'success'
                        : workflowResult.finalScore >= 6.5
                          ? 'warning'
                          : 'destructive'
                    }
                    className="shrink-0 tabular-nums"
                  >
                    {workflowResult.finalScore.toFixed(1)}/10
                  </Badge>
                </div>
                {workflowResult.errorMessage && (
                  <div className="break-words text-[11px] text-red-300">{workflowResult.errorMessage}</div>
                )}
                <div className="flex flex-wrap items-center gap-1 text-[10.5px] tabular-nums text-muted-foreground">
                  <span className="truncate">Asset: {workflowResult.finalSpec.name}</span>
                  <span>·</span>
                  <span>{getBackendShortLabel(workflowResult.modelGeneratorBackend)}</span>
                  <span>·</span>
                  <span>{formatTokensShort(workflowResult.totalTokens)} tok</span>
                  <span>·</span>
                  <span>${workflowResult.totalCostUsd.toFixed(5)}</span>
                </div>
              </CardContent>
            </Card>
          )}

          {/* 5. Rigging & Animation Agent Report Card */}
          {activeRiggingReport && activeRiggingReport.attempted && (
            <Card
              className={cn(
                activeRiggingReport.success
                  ? 'border-emerald-500/60 bg-emerald-500/8'
                  : 'border-amber-500/50 bg-amber-500/8'
              )}
            >
              <CardHeader>
                <CardTitle>
                  <span className="inline-flex min-w-0 items-center gap-1.5 text-emerald-300">
                    <Bone className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">Rigging &amp; Animation Agent Report</span>
                  </span>
                  <Badge variant={activeRiggingReport.success ? 'success' : 'warning'} className="shrink-0">
                    {activeRiggingReport.success ? 'Rigged & Animated ✓' : activeRiggingReport.rigMethod}
                  </Badge>
                </CardTitle>
              </CardHeader>

              <CardContent className="gap-2">
                <div className="flex flex-wrap items-center gap-1">
                  <Badge variant="info">
                    {RIG_METHOD_LABELS[activeRiggingReport.rigMethod] ?? activeRiggingReport.rigMethod}
                  </Badge>
                  <Badge variant="secondary" className="tabular-nums">
                    {activeRiggingReport.boneCount} bones
                  </Badge>
                  <Badge variant={activeRiggingReport.hasMixamoMap ? 'success' : 'secondary'}>
                    {activeRiggingReport.hasMixamoMap ? 'Mixamo Map ✓' : 'Generic Rig'}
                  </Badge>
                  <Badge variant="purple">
                    <Film className="h-2.5 w-2.5" />
                    {activeRiggingReport.activeClipId}
                  </Badge>
                  {typeof activeRiggingReport.creditsConsumed === 'number' &&
                    activeRiggingReport.creditsConsumed > 0 && (
                      <Badge variant="warning" className="tabular-nums">
                        {activeRiggingReport.creditsConsumed} cr
                      </Badge>
                    )}
                </div>

                <p className="break-words text-[11.5px] leading-snug text-foreground/90">
                  {activeRiggingReport.summary}
                </p>

                {activeRiggingReport.error && (
                  <div className="rounded-md border border-red-500/40 bg-red-500/12 px-2 py-1 text-[11px] text-red-200 break-words">
                    {activeRiggingReport.error}
                  </div>
                )}

                {activeRiggingReport.verifiedClips.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1">
                    <span className="text-[10px] font-medium text-muted-foreground">Bound clips:</span>
                    {activeRiggingReport.verifiedClips.map((clip) => (
                      <Badge key={clip} variant="secondary" className="text-[9.5px]">
                        {clip}
                      </Badge>
                    ))}
                  </div>
                )}

                {onQuickTestStage && activeRiggingReport.success && (
                  <div className="grid grid-cols-2 gap-1.5 pt-0.5">
                    <Button
                      variant="success"
                      size="sm"
                      className="w-full min-w-0"
                      onClick={() => onQuickTestStage('stride')}
                    >
                      <Footprints className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">Test on Stride 36m</span>
                    </Button>
                    <Button
                      variant="active"
                      size="sm"
                      className="w-full min-w-0"
                      onClick={() => onQuickTestStage('2d_run')}
                    >
                      <Play className="h-3.5 w-3.5 shrink-0" />
                      <span className="truncate">Test in 2D Run</span>
                    </Button>
                  </div>
                )}
              </CardContent>
            </Card>
          )}

          {/* 6. Live Round-by-Round Critique Cards */}
          {liveRounds.map((roundRes) => {
            const roundBackendLabel = getBackendShortLabel(roundRes.externalProviderBackend);
            const telemetry = roundRes.externalTelemetry;
            const promptCollapsed = Boolean(collapsedPromptRounds[roundRes.round]);

            return (
              <Card key={roundRes.round}>
                <CardHeader>
                  <CardTitle className="normal-case tracking-normal">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span className="text-xs font-semibold text-foreground">Round {roundRes.round}</span>
                      <Badge
                        variant={roundRes.allApproved ? 'success' : roundRes.averageScore >= 7 ? 'warning' : 'secondary'}
                        className="tabular-nums"
                      >
                        {roundRes.averageScore.toFixed(1)}/10 · {roundRes.allApproved ? 'Approved' : 'Refining'}
                      </Badge>
                    </div>
                    <Button
                      variant="outline"
                      size="xs"
                      className="shrink-0"
                      onClick={() => handleApplyRoundSpec(roundRes)}
                      title="Apply this round's AssetSpec snapshot to the 3D viewport"
                    >
                      <RefreshCw className="h-2.5 w-2.5" /> Apply
                    </Button>
                  </CardTitle>
                </CardHeader>

                <CardContent className="gap-1.5">
                  {/* Critics Rejected -> Sent Back to External Generator Banner */}
                  {roundRes.sentBackToGenerator && (
                    <div className="flex items-start gap-1.5 rounded-md border border-amber-500/50 bg-amber-500/12 px-2 py-1.5 text-[11px] font-semibold text-amber-200">
                      <RotateCcw className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                      <span className="leading-snug">
                        ↩ Critics Rejected — Sent Back to {roundBackendLabel} with Refined Prompt
                      </span>
                    </div>
                  )}

                  {/* External Prompt Sent + Mesh Telemetry + Viewport Snapshot Thumbnail */}
                  {roundRes.externalPromptSent && (
                    <div className="flex flex-col gap-1.5 rounded-md border border-sky-500/35 bg-sky-500/8 p-2">
                      <button
                        type="button"
                        onClick={() =>
                          setCollapsedPromptRounds((prev) => ({
                            ...prev,
                            [roundRes.round]: !prev[roundRes.round]
                          }))
                        }
                        className="flex w-full cursor-pointer items-center justify-between gap-1 text-left text-[10.5px] font-semibold text-sky-300"
                        aria-expanded={!promptCollapsed}
                      >
                        <span className="truncate">Prompt Sent to {roundBackendLabel}</span>
                        {promptCollapsed ? (
                          <ChevronDown className="h-3 w-3 shrink-0" />
                        ) : (
                          <ChevronUp className="h-3 w-3 shrink-0" />
                        )}
                      </button>

                      {!promptCollapsed && (
                        <div className="max-h-24 overflow-y-auto rounded border border-border/60 bg-background/70 px-2 py-1 text-[10.5px] leading-snug text-foreground/90 break-words">
                          {roundRes.externalPromptSent}
                        </div>
                      )}

                      {telemetry && (
                        <div className="flex items-start gap-2">
                          {telemetry.viewportSnapshotDataUrl && (
                            <img
                              src={telemetry.viewportSnapshotDataUrl}
                              alt={`Round ${roundRes.round} ${roundBackendLabel} preview`}
                              className="h-20 w-20 shrink-0 rounded border border-border/80 bg-background/90 object-cover"
                            />
                          )}
                          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
                            <Badge variant="secondary" className="tabular-nums">
                              {telemetry.triangleCount.toLocaleString()} tris
                            </Badge>
                            <Badge variant="secondary" className="tabular-nums">
                              {telemetry.boneCount} bones
                            </Badge>
                            <Badge variant="info" className="tabular-nums">
                              Symmetry {formatSymmetryPct(telemetry)}
                            </Badge>
                            <Badge variant={telemetry.isTPoseDetected ? 'success' : 'warning'}>
                              {telemetry.isTPoseDetected ? 'T-Pose ✓' : 'A-Pose'}
                            </Badge>
                            {telemetry.hasMixamoMap && <Badge variant="success">Mixamo ✓</Badge>}
                            {typeof telemetry.creditsConsumed === 'number' && telemetry.creditsConsumed > 0 && (
                              <Badge variant="warning" className="tabular-nums">
                                {telemetry.creditsConsumed} cr
                              </Badge>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  <div className="break-words text-[11px] leading-snug text-foreground/90">
                    <strong className="font-semibold text-sky-300">Generator ({roundRes.generatorModel}):</strong>{' '}
                    {roundRes.generatorSummary}
                  </div>

                  {roundRes.toolCalls.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {roundRes.toolCalls.map((tc, i) => (
                        <Badge key={`${tc.tool}-${i}`} variant="info">
                          {tc.tool}
                        </Badge>
                      ))}
                    </div>
                  )}

                  {/* Individual Critic Verdicts */}
                  <div className="flex flex-col gap-1.5">
                    {roundRes.verdicts.map((v) => (
                      <div
                        key={v.criticId}
                        className={cn(
                          'flex flex-col gap-1 rounded-md border bg-background/60 p-2',
                          v.approved ? 'border-emerald-500/35' : 'border-amber-500/35'
                        )}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="truncate text-[11px] font-semibold text-foreground">{v.criticName}</span>
                          <Badge variant={v.approved ? 'success' : 'warning'} className="shrink-0 tabular-nums">
                            {v.score.toFixed(1)}/10 {v.approved ? '✓' : '· Fix'}
                          </Badge>
                        </div>

                        <div className="flex flex-wrap items-center gap-1 text-[10px] tabular-nums text-muted-foreground">
                          <Badge variant="secondary" className="max-w-full truncate">
                            {v.model}
                          </Badge>
                          {v.tokensUsed > 0 && <Badge variant="purple">{formatTokensShort(v.tokensUsed)} tok</Badge>}
                          {v.costUsd > 0 && <Badge variant="secondary">${v.costUsd.toFixed(5)}</Badge>}
                          <span>{v.latencyMs}ms</span>
                        </div>

                        <p className="break-words text-[11px] leading-snug text-foreground/85">{v.summary}</p>

                        {v.issues.length > 0 && (
                          <div className="mt-0.5 flex flex-col gap-1">
                            {v.issues.map((iss, idx) => (
                              <div
                                key={`${iss.area}-${idx}`}
                                className={cn(
                                  'rounded-sm border-l-2 bg-secondary/50 px-2 py-1 text-[10.5px] leading-snug break-words',
                                  iss.severity === 'critical'
                                    ? 'border-l-red-500'
                                    : iss.severity === 'major'
                                      ? 'border-l-amber-500'
                                      : 'border-l-sky-400'
                                )}
                              >
                                <div className="font-semibold text-foreground">
                                  [{iss.severity.toUpperCase()}] {iss.area}
                                </div>
                                <div className="text-muted-foreground">{iss.description}</div>
                                {iss.suggestedFix && (
                                  <div className="mt-0.5 text-sky-300">Fix: {iss.suggestedFix}</div>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </TabsContent>

        {/* Quick Command Chat Mode */}
        <TabsContent value="command" className="mt-2">
          <Card>
            <CardHeader>
              <CardTitle>
                <span className="inline-flex items-center gap-1.5">
                  <Terminal className="h-3 w-3 shrink-0" /> Studio Command Runner
                </span>
                <Badge variant="info">MCP Schema</Badge>
              </CardTitle>
            </CardHeader>

            <CardContent>
              <div className="flex max-h-[280px] flex-col gap-1.5 overflow-y-auto pr-0.5">
                {chatHistory.map((msg) => (
                  <div
                    key={msg.id}
                    className={cn(
                      'rounded-md border px-2 py-1.5 text-[11px] leading-snug break-words',
                      msg.role === 'user'
                        ? 'border-sky-500/35 bg-sky-500/12 text-foreground'
                        : 'border-border/70 bg-background/60 text-foreground/90'
                    )}
                  >
                    <div className="mb-0.5 text-[9.5px] font-bold uppercase tracking-wider text-muted-foreground">
                      {msg.role === 'user' ? 'YOU' : 'MODELSCAPER TOOL RUNNER'}
                    </div>
                    <div>{msg.text}</div>
                    {msg.toolCalls && msg.toolCalls.length > 0 && (
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {msg.toolCalls.map((tc, i) => (
                          <Badge key={`${tc.tool}-${i}`} variant="success" title={tc.result}>
                            <Play className="h-2.5 w-2.5" />
                            {tc.tool}
                          </Badge>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>

              <div className="flex items-center gap-1">
                <Input
                  value={cmdInput}
                  onChange={(e) => setCmdInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      void handleRunQuickCommand();
                    }
                  }}
                  placeholder='e.g. "anime dwarf smith with greatsword"'
                  aria-label="Studio command input"
                />
                <Button
                  variant="default"
                  size="icon"
                  className="shrink-0"
                  onClick={() => void handleRunQuickCommand()}
                  title="Run command"
                  aria-label="Run command"
                >
                  <Send className="h-3.5 w-3.5" />
                </Button>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
};
