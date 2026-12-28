import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Coins,
  Cpu,
  KeyRound,
  Loader2,
  Play,
  Plus,
  RefreshCw,
  Send,
  ShieldAlert,
  Sparkles,
  Terminal,
  Trash2,
  XCircle
} from 'lucide-react';
import type { AssetSpec, PerformanceMetrics } from '@modelscaper/schema';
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
  type CliOAuthStatusResponse,
  type CriticAgentConfig,
  type CritiqueRoundResult,
  type CritiqueWorkflowResult,
  type LlmProviderKeyConfig,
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
}

interface QuickChatEntry {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  toolCalls?: AssistantToolCallLog[];
  timestamp: string;
}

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

export const AiHarnessPanel: React.FC<AiHarnessPanelProps> = ({
  spec,
  onUpdateSpec,
  toolContext,
  metrics,
  llmProviders,
  thresholdPolicy,
  ledger = globalTokenLedger,
  onOpenAiSettings,
  onApplyWorkflowSpec
}) => {
  const [mode, setMode] = useState<'critique' | 'command'>('critique');
  const [prompt, setPrompt] = useState<string>(PRESET_PROMPTS[0].prompt);
  const [configOpen, setConfigOpen] = useState<boolean>(true);
  const [maxRounds, setMaxRounds] = useState<number>(3);
  const [minApprovalScore, setMinApprovalScore] = useState<number>(8.2);
  const [generatorProviderId, setGeneratorProviderId] = useState<string>('');
  const [generatorModel, setGeneratorModel] = useState<string>('');
  const [critics, setCritics] = useState<CriticAgentConfig[]>(() => createDefaultCriticAgents());
  const [oauthStatus, setOauthStatus] = useState<CliOAuthStatusResponse | null>(null);

  const [running, setRunning] = useState<boolean>(false);
  const [liveRounds, setLiveRounds] = useState<CritiqueRoundResult[]>([]);
  const [workflowResult, setWorkflowResult] = useState<CritiqueWorkflowResult | null>(null);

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
    if (!cleanPrompt || running) return;
    setRunning(true);
    setLiveRounds([]);
    setWorkflowResult(null);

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
        critics,
        llmProviders: effectiveProviders,
        thresholdPolicy: effectivePolicy,
        ledger,
        metrics,
        onRoundComplete: (roundRes) => {
          setLiveRounds((prev) => [...prev, roundRes]);
        }
      });

      setWorkflowResult(result);

      if (result.rounds.length > 0 && result.status !== 'threshold_blocked') {
        if (onApplyWorkflowSpec) {
          onApplyWorkflowSpec(
            result.finalSpec,
            `Critique Loop (${result.rounds.length}r · ${result.finalScore}/10)`
          );
        } else {
          const { id: _id, version: _v, createdAt: _c, updatedAt: _u, ...patch } = result.finalSpec;
          onUpdateSpec(patch, `Critique Loop (${result.rounds.length}r · ${result.finalScore}/10)`);
        }
      }
    } finally {
      setRunning(false);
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
          {/* Prompt Composer */}
          <Card>
            <CardHeader>
              <CardTitle>
                <span className="truncate">Asset Brief / Refinement Prompt</span>
                <Badge variant="secondary" className="shrink-0">
                  {spec.engineProfile}
                </Badge>
              </CardTitle>
            </CardHeader>
            <CardContent>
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

              <Button
                variant="default"
                size="sm"
                onClick={handleRunCritiqueLoop}
                disabled={running || !prompt.trim()}
                className="w-full"
              >
                {running ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span className="truncate">Running Critique Loop…</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="h-3.5 w-3.5" />
                    <span className="truncate">Run Generate → Critique → Refine ({maxRounds}r)</span>
                  </>
                )}
              </Button>
            </CardContent>
          </Card>

          {/* Collapsible Loop & Secondary Opinion Critics Config */}
          <Card>
            <CardHeader className={cn(!configOpen && 'pb-2.5')}>
              <button
                type="button"
                onClick={() => setConfigOpen((o) => !o)}
                className="flex w-full cursor-pointer items-center justify-between gap-1.5 text-left focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring rounded-sm"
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
                    <span className="text-[11px] font-semibold text-sky-300">Generator Agent</span>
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
                  <div className="text-[11px] text-red-300 break-words">{workflowResult.errorMessage}</div>
                )}
                <div className="flex flex-wrap items-center gap-1 text-[10.5px] tabular-nums text-muted-foreground">
                  <span className="truncate">Asset: {workflowResult.finalSpec.name}</span>
                  <span>·</span>
                  <span>{formatTokensShort(workflowResult.totalTokens)} tok</span>
                  <span>·</span>
                  <span>${workflowResult.totalCostUsd.toFixed(5)}</span>
                </div>
              </CardContent>
            </Card>
          )}

          {/* Live Round-by-Round Critique Cards */}
          {liveRounds.map((roundRes) => (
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
                <div className="text-[11px] leading-snug text-foreground/90 break-words">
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

                      <p className="text-[11px] leading-snug text-foreground/85 break-words">{v.summary}</p>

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
          ))}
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
