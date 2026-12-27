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
  getModelsForProvider,
  globalTokenLedger,
  isLlmProviderConfigured,
  LLM_PROVIDER_META,
  runCritiqueImprovementLoop,
  type AssistantToolCallLog,
  type CriticAgentConfig,
  type CritiqueRoundResult,
  type CritiqueWorkflowResult,
  type LlmProviderKeyConfig,
  type StudioToolContext,
  type ThresholdPolicy,
  type TokenUsageLedger
} from '@modelscaper/assistant';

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

  const [running, setRunning] = useState<boolean>(false);
  const [liveRounds, setLiveRounds] = useState<CritiqueRoundResult[]>([]);
  const [workflowResult, setWorkflowResult] = useState<CritiqueWorkflowResult | null>(null);

  // Quick command chat state
  const [cmdInput, setCmdInput] = useState<string>('');
  const [chatHistory, setChatHistory] = useState<QuickChatEntry[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: 'Ready! Run a Multi-Agent Critique Loop (works offline with deterministic QA critics or with live Anthropic/OpenAI/Copilot/OpenRouter keys) or send quick studio commands.',
      timestamp: new Date().toISOString()
    }
  ]);

  // Subscribe to live TokenUsageLedger updates
  const [ledgerTick, setLedgerTick] = useState(0);
  useEffect(() => ledger.subscribe(() => setLedgerTick((t) => t + 1)), [ledger]);

  const effectiveProviders = useMemo(
    () => (llmProviders && llmProviders.length > 0 ? llmProviders : createDefaultLlmProviderConfigs()),
    [llmProviders]
  );
  const readyProviders = useMemo(
    () => effectiveProviders.filter((p) => isLlmProviderConfigured(p)),
    [effectiveProviders]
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
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {/* Live Token / Cost Telemetry Badge Bar */}
      <div className="ms-section" style={{ gap: 6 }}>
        <div className="ms-section-title">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <Bot size={13} color="#38bdf8" /> AI Harness & Critique
          </span>
          {onOpenAiSettings && (
            <button
              className="ms-btn ms-btn-sm"
              onClick={onOpenAiSettings}
              title="Configure LLM API keys, models, and token/USD caps"
            >
              <KeyRound size={11} /> Keys & Caps
            </button>
          )}
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, alignItems: 'center' }}>
          <span className={`ms-badge ${readyProviders.length > 0 ? 'green' : 'cyan'}`}>
            <Cpu size={10} style={{ marginRight: 3 }} />
            {readyProviders.length > 0 ? `${readyProviders.length} Live LLM Ready` : 'Offline QA Mode'}
          </span>
          <span className="ms-badge purple" title={`In: ${summary.tokensIn} · Out: ${summary.tokensOut} · Cache: ${summary.cacheReadTokens + summary.cacheWriteTokens}`}>
            {formatTokensShort(summary.totalTokens)} tok
          </span>
          <span
            className={`ms-badge ${
              effectivePolicy.emergencyStop
                ? 'amber'
                : summary.dailyCostUsd >= effectivePolicy.globalDailyUsdCap * 0.8
                  ? 'amber'
                  : 'green'
            }`}
            title={`Today: $${summary.dailyCostUsd.toFixed(4)} / $${effectivePolicy.globalDailyUsdCap.toFixed(2)} cap`}
          >
            <Coins size={10} style={{ marginRight: 3 }} />${summary.totalCostUsd.toFixed(4)}
          </span>
        </div>

        {effectivePolicy.emergencyStop && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              padding: '6px 8px',
              borderRadius: 7,
              background: 'rgba(239, 68, 68, 0.14)',
              border: '1px solid rgba(239, 68, 68, 0.45)',
              color: '#fca5a5',
              fontSize: 11
            }}
          >
            <ShieldAlert size={13} />
            <span>Emergency Stop active — paid LLM calls paused.</span>
          </div>
        )}
      </div>

      {/* Mode Segmented Control */}
      <div className="ms-segmented">
        <button
          className={`ms-seg-btn ${mode === 'critique' ? 'active' : ''}`}
          onClick={() => setMode('critique')}
        >
          Critique Loop ({activeCriticCount})
        </button>
        <button
          className={`ms-seg-btn ${mode === 'command' ? 'active' : ''}`}
          onClick={() => setMode('command')}
        >
          Quick Command
        </button>
      </div>

      {mode === 'critique' ? (
        <>
          {/* Prompt Composer */}
          <div className="ms-section">
            <div className="ms-section-title">
              <span>Asset Brief / Refinement Prompt</span>
              <span className="ms-badge">{spec.engineProfile}</span>
            </div>

            <textarea
              className="ms-textarea"
              rows={3}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Describe the 3D asset, style, gear, rig, or engine target..."
            />

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
              {PRESET_PROMPTS.map((p) => (
                <button
                  key={p.label}
                  className="ms-btn ms-btn-sm"
                  style={{ fontSize: 10.5 }}
                  onClick={() => setPrompt(p.prompt)}
                >
                  {p.label}
                </button>
              ))}
            </div>

            <button
              className="ms-btn primary"
              onClick={handleRunCritiqueLoop}
              disabled={running || !prompt.trim()}
              style={{ width: '100%' }}
            >
              {running ? (
                <>
                  <Loader2 size={14} className="spin" /> Running Critique Loop…
                </>
              ) : (
                <>
                  <Sparkles size={14} /> Run Generate → Critique → Refine ({maxRounds}r)
                </>
              )}
            </button>
          </div>

          {/* Collapsible Loop & Secondary Opinion Critics Config */}
          <div className="ms-section">
            <button
              type="button"
              onClick={() => setConfigOpen((o) => !o)}
              style={{
                background: 'transparent',
                border: 'none',
                padding: 0,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                width: '100%',
                cursor: 'pointer'
              }}
            >
              <span className="ms-section-title" style={{ margin: 0 }}>
                Loop & Critic Routing ({activeCriticCount} critics · {maxRounds} rounds)
              </span>
              {configOpen ? <ChevronUp size={14} color="#94a3b8" /> : <ChevronDown size={14} color="#94a3b8" />}
            </button>

            {configOpen && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 9, marginTop: 4 }}>
                <div className="ms-grid-2">
                  <div className="ms-field">
                    <label>
                      <span>Max Rounds</span>
                      <span>{maxRounds}</span>
                    </label>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 4 }}>
                      {[1, 2, 3, 4].map((r) => (
                        <button
                          key={r}
                          type="button"
                          className={`ms-btn ms-btn-sm ${maxRounds === r ? 'active' : ''}`}
                          onClick={() => setMaxRounds(r)}
                        >
                          {r}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="ms-field">
                    <label>
                      <span>Min Score</span>
                      <span>{minApprovalScore.toFixed(1)}/10</span>
                    </label>
                    <input
                      className="ms-range"
                      type="range"
                      min={6.5}
                      max={9.5}
                      step={0.1}
                      value={minApprovalScore}
                      onChange={(e) => setMinApprovalScore(Number(e.target.value))}
                    />
                  </div>
                </div>

                {/* Generator Provider / Model */}
                <div
                  style={{
                    padding: '8px 9px',
                    borderRadius: 8,
                    background: '#0a101f',
                    border: '1px solid #202d4a',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 6
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontSize: 11, fontWeight: 700, color: '#7dd3fc' }}>Generator Agent</span>
                    <span className="ms-badge">{selectedGenProvider ? LLM_PROVIDER_META[selectedGenProvider.providerId].name : 'Offline Synthesizer'}</span>
                  </div>
                  <div className="ms-grid-2">
                    <select
                      className="ms-select"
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
                          {p.label} {isLlmProviderConfigured(p) ? '✓' : '(No Key)'}
                        </option>
                      ))}
                    </select>
                    <select
                      className="ms-select"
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
                    </select>
                  </div>
                </div>

                {/* Secondary Opinion Critique Agents */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontSize: 11, fontWeight: 700, color: '#cbd5e1' }}>
                    Secondary Opinion Critics
                  </span>
                  <button className="ms-btn ms-btn-sm" onClick={handleAddCustomCritic}>
                    <Plus size={11} /> Add Critic
                  </button>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {critics.map((critic) => {
                    const assignedProvider = effectiveProviders.find((p) => p.id === critic.providerKeyId);
                    const criticModels = assignedProvider
                      ? getModelsForProvider(assignedProvider.providerId)
                      : [];
                    return (
                      <div
                        key={critic.id}
                        style={{
                          padding: '7px 8px',
                          borderRadius: 8,
                          background: critic.enabled ? '#0b1224' : '#080c17',
                          border: `1px solid ${critic.enabled ? '#26385d' : '#182238'}`,
                          opacity: critic.enabled ? 1 : 0.6,
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 6
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                          <label
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 6,
                              fontWeight: 600,
                              fontSize: 11.5,
                              cursor: 'pointer'
                            }}
                          >
                            <input
                              type="checkbox"
                              checked={critic.enabled}
                              onChange={(e) =>
                                updateCritic(critic.id, (prev) => ({ ...prev, enabled: e.target.checked }))
                              }
                            />
                            <span>{critic.name}</span>
                          </label>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                            <span className="ms-badge purple">{critic.specialty}</span>
                            {critic.specialty === 'custom' && (
                              <button
                                className="ms-btn ms-btn-sm danger"
                                onClick={() => setCritics((prev) => prev.filter((c) => c.id !== critic.id))}
                                title="Remove custom critic"
                              >
                                <Trash2 size={10} />
                              </button>
                            )}
                          </div>
                        </div>

                        <div className="ms-grid-2">
                          <select
                            className="ms-select"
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
                                {p.label} {isLlmProviderConfigured(p) ? '✓' : '(No Key)'}
                              </option>
                            ))}
                          </select>

                          <select
                            className="ms-select"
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
                          </select>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Workflow Status Banner */}
          {workflowResult && (
            <div
              className="ms-section"
              style={{
                borderColor:
                  workflowResult.status === 'approved'
                    ? 'rgba(16, 185, 129, 0.55)'
                    : workflowResult.status === 'threshold_blocked' || workflowResult.status === 'error'
                      ? 'rgba(239, 68, 68, 0.55)'
                      : 'rgba(245, 158, 11, 0.55)'
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontWeight: 700, fontSize: 12 }}>
                  {workflowResult.status === 'approved' ? (
                    <CheckCircle2 size={14} color="#10b981" />
                  ) : workflowResult.status === 'threshold_blocked' || workflowResult.status === 'error' ? (
                    <XCircle size={14} color="#ef4444" />
                  ) : (
                    <AlertTriangle size={14} color="#f59e0b" />
                  )}
                  {workflowResult.status === 'approved'
                    ? `Approved in ${workflowResult.rounds.length} round(s)`
                    : workflowResult.status === 'threshold_blocked'
                      ? 'Blocked by Token/USD Threshold'
                      : workflowResult.status === 'error'
                        ? 'Workflow Error'
                        : `Completed ${workflowResult.rounds.length} round(s)`}
                </span>
                <span
                  className={`ms-pill ${
                    workflowResult.finalScore >= minApprovalScore
                      ? 'pass'
                      : workflowResult.finalScore >= 6.5
                        ? 'warn'
                        : 'fail'
                  }`}
                >
                  {workflowResult.finalScore.toFixed(1)}/10
                </span>
              </div>
              {workflowResult.errorMessage && (
                <div style={{ fontSize: 11.5, color: '#fca5a5' }}>{workflowResult.errorMessage}</div>
              )}
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', fontSize: 11, color: '#94a3b8' }}>
                <span>Asset: {workflowResult.finalSpec.name}</span>
                <span>·</span>
                <span>{formatTokensShort(workflowResult.totalTokens)} tok</span>
                <span>·</span>
                <span>${workflowResult.totalCostUsd.toFixed(5)}</span>
              </div>
            </div>
          )}

          {/* Live Round-by-Round Critique Cards */}
          {liveRounds.map((roundRes) => (
            <div key={roundRes.round} className="ms-section" style={{ gap: 7 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span style={{ fontWeight: 700, fontSize: 12 }}>Round {roundRes.round}</span>
                  <span
                    className={`ms-badge ${
                      roundRes.allApproved ? 'green' : roundRes.averageScore >= 7 ? 'amber' : ''
                    }`}
                  >
                    {roundRes.averageScore.toFixed(1)}/10 · {roundRes.allApproved ? 'Approved' : 'Refining'}
                  </span>
                </div>
                <button
                  className="ms-btn ms-btn-sm"
                  onClick={() => handleApplyRoundSpec(roundRes)}
                  title="Apply this round's AssetSpec snapshot to the 3D viewport"
                >
                  <RefreshCw size={10} /> Apply
                </button>
              </div>

              <div style={{ fontSize: 11.5, color: '#cbd5e1', lineHeight: 1.4 }}>
                <strong style={{ color: '#7dd3fc' }}>Generator ({roundRes.generatorModel}):</strong>{' '}
                {roundRes.generatorSummary}
              </div>

              {roundRes.toolCalls.length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                  {roundRes.toolCalls.map((tc, i) => (
                    <span key={`${tc.tool}-${i}`} className="ms-badge cyan">
                      {tc.tool}
                    </span>
                  ))}
                </div>
              )}

              {/* Individual Critic Verdicts */}
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {roundRes.verdicts.map((v) => (
                  <div
                    key={v.criticId}
                    style={{
                      padding: '7px 8px',
                      borderRadius: 8,
                      background: '#090f1d',
                      border: `1px solid ${
                        v.approved ? 'rgba(16, 185, 129, 0.35)' : 'rgba(245, 158, 11, 0.35)'
                      }`,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 5
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 4 }}>
                      <span style={{ fontWeight: 600, fontSize: 11.5 }}>{v.criticName}</span>
                      <span className={`ms-badge ${v.approved ? 'green' : 'amber'}`}>
                        {v.score.toFixed(1)}/10 {v.approved ? '✓' : '· Fix'}
                      </span>
                    </div>

                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, fontSize: 10, color: '#94a3b8' }}>
                      <span className="ms-badge">{v.model}</span>
                      {v.tokensUsed > 0 && <span className="ms-badge purple">{formatTokensShort(v.tokensUsed)} tok</span>}
                      {v.costUsd > 0 && <span className="ms-badge">${v.costUsd.toFixed(5)}</span>}
                      <span>{v.latencyMs}ms</span>
                    </div>

                    <div style={{ fontSize: 11, color: '#cbd5e1', lineHeight: 1.35 }}>{v.summary}</div>

                    {v.issues.length > 0 && (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginTop: 2 }}>
                        {v.issues.map((iss, idx) => (
                          <div
                            key={`${iss.area}-${idx}`}
                            style={{
                              padding: '5px 7px',
                              borderRadius: 6,
                              background: 'rgba(15, 23, 42, 0.85)',
                              borderLeft: `2px solid ${
                                iss.severity === 'critical'
                                  ? '#ef4444'
                                  : iss.severity === 'major'
                                    ? '#f59e0b'
                                    : '#38bdf8'
                              }`,
                              fontSize: 10.5,
                              lineHeight: 1.35
                            }}
                          >
                            <div style={{ fontWeight: 600, color: '#e2e8f0' }}>
                              [{iss.severity.toUpperCase()}] {iss.area}
                            </div>
                            <div style={{ color: '#94a3b8' }}>{iss.description}</div>
                            {iss.suggestedFix && (
                              <div style={{ color: '#7dd3fc', marginTop: 2 }}>Fix: {iss.suggestedFix}</div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </>
      ) : (
        /* Quick Command Chat Mode */
        <div className="ms-section" style={{ gap: 8 }}>
          <div className="ms-section-title">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <Terminal size={12} /> Studio Command Runner
            </span>
            <span className="ms-badge cyan">MCP Schema</span>
          </div>

          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
              maxHeight: 280,
              overflowY: 'auto',
              paddingRight: 2
            }}
          >
            {chatHistory.map((msg) => (
              <div
                key={msg.id}
                style={{
                  padding: '7px 9px',
                  borderRadius: 8,
                  background: msg.role === 'user' ? 'rgba(56, 189, 248, 0.14)' : '#0a101f',
                  border: `1px solid ${msg.role === 'user' ? 'rgba(56, 189, 248, 0.35)' : '#1f2d4a'}`,
                  fontSize: 11.5,
                  lineHeight: 1.4
                }}
              >
                <div style={{ fontWeight: 700, fontSize: 10, color: '#94a3b8', marginBottom: 3 }}>
                  {msg.role === 'user' ? 'YOU' : 'MODELSCAPER TOOL RUNNER'}
                </div>
                <div>{msg.text}</div>
                {msg.toolCalls && msg.toolCalls.length > 0 && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 5 }}>
                    {msg.toolCalls.map((tc, i) => (
                      <span key={`${tc.tool}-${i}`} className="ms-badge green" title={tc.result}>
                        <Play size={9} style={{ marginRight: 3 }} />
                        {tc.tool}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>

          <div style={{ display: 'flex', gap: 5 }}>
            <input
              className="ms-input"
              value={cmdInput}
              onChange={(e) => setCmdInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void handleRunQuickCommand();
                }
              }}
              placeholder='e.g. "anime dwarf smith with greatsword and combo"'
            />
            <button className="ms-btn primary" onClick={() => void handleRunQuickCommand()} title="Run command">
              <Send size={13} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
