import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Coins,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Plus,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  XCircle
} from 'lucide-react';
import {
  createLlmProviderConfig,
  getModelsForProvider,
  globalTokenLedger,
  isLlmProviderConfigured,
  LLM_MODEL_CATALOG,
  LLM_PROVIDER_META,
  testLlmProviderConnection,
  type LlmAgentRole,
  type LlmConnectionTestResult,
  type LlmProviderId,
  type LlmProviderKeyConfig,
  type ScopedThresholdCaps,
  type ThresholdPolicy,
  type TokenUsageLedger
} from '@modelscaper/assistant';

export interface AiProvidersSettingsTabProps {
  providers: LlmProviderKeyConfig[];
  onChangeProviders: (next: LlmProviderKeyConfig[]) => void;
  thresholdPolicy: ThresholdPolicy;
  onChangeThresholdPolicy: (next: ThresholdPolicy) => void;
  ledger?: TokenUsageLedger;
}

const PROVIDER_IDS: LlmProviderId[] = [
  'anthropic',
  'openai',
  'github_copilot',
  'openrouter',
  'custom_openai'
];

function parseOptionalCap(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const n = Number(trimmed);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function formatPct(current: number, cap: number): number {
  if (!cap || cap <= 0) return 0;
  return Math.min(100, Math.round((current / cap) * 100));
}

export const AiProvidersSettingsTab: React.FC<AiProvidersSettingsTabProps> = ({
  providers,
  onChangeProviders,
  thresholdPolicy,
  onChangeThresholdPolicy,
  ledger = globalTokenLedger
}) => {
  const [subTab, setSubTab] = useState<'keys' | 'thresholds' | 'usage'>('keys');
  const [selectedKeyId, setSelectedKeyId] = useState<string>(providers[0]?.id ?? '');
  const [showKeySecret, setShowKeySecret] = useState<Record<string, boolean>>({});
  const [testingId, setTestingId] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<Record<string, LlmConnectionTestResult>>({});
  const [addProviderType, setAddProviderType] = useState<LlmProviderId>('anthropic');

  // Threshold editors
  const [selectedCapKeyId, setSelectedCapKeyId] = useState<string>(providers[0]?.id ?? '');
  const [selectedCapModelId, setSelectedCapModelId] = useState<string>(LLM_MODEL_CATALOG[0]?.id ?? 'claude-sonnet-4-20250514');

  // Usage log filters
  const [roleFilter, setRoleFilter] = useState<'' | LlmAgentRole>('');
  const [providerFilter, setProviderFilter] = useState<'' | LlmProviderId>('');

  // Reactive ledger subscription
  const [tick, setTick] = useState(0);
  useEffect(() => ledger.subscribe(() => setTick((t) => t + 1)), [ledger]);

  const selectedProvider = useMemo(
    () => providers.find((p) => p.id === selectedKeyId) ?? providers[0],
    [providers, selectedKeyId]
  );

  const summary = useMemo(() => ledger.getSummary(), [ledger, tick]);
  const records = useMemo(
    () =>
      ledger.getRecords({
        role: roleFilter || undefined,
        providerId: providerFilter || undefined,
        limit: 120
      }),
    [ledger, tick, roleFilter, providerFilter]
  );

  const updateProvider = (id: string, updater: (prev: LlmProviderKeyConfig) => LlmProviderKeyConfig) => {
    onChangeProviders(
      providers.map((p) => (p.id === id ? { ...updater(p), updatedAt: new Date().toISOString() } : p))
    );
  };

  const handleAddKeyProfile = () => {
    const meta = LLM_PROVIDER_META[addProviderType];
    const count = providers.filter((p) => p.providerId === addProviderType).length + 1;
    const created = createLlmProviderConfig(addProviderType, {
      label: `${meta.name} Key #${count}`,
      enabled: true
    });
    onChangeProviders([...providers, created]);
    setSelectedKeyId(created.id);
    setSelectedCapKeyId(created.id);
  };

  const handleDeleteProvider = (id: string) => {
    const next = providers.filter((p) => p.id !== id);
    onChangeProviders(next);
    if (selectedKeyId === id && next[0]) setSelectedKeyId(next[0].id);
  };

  const handleTestConnection = async (cfg: LlmProviderKeyConfig) => {
    setTestingId(cfg.id);
    try {
      const res = await testLlmProviderConnection(cfg);
      setTestResults((prev) => ({ ...prev, [cfg.id]: res }));
    } finally {
      setTestingId(null);
    }
  };

  const updateKeyCap = (keyId: string, patch: Partial<ScopedThresholdCaps>) => {
    const existing = thresholdPolicy.perKeyLimits[keyId] ?? {};
    onChangeThresholdPolicy({
      ...thresholdPolicy,
      perKeyLimits: {
        ...thresholdPolicy.perKeyLimits,
        [keyId]: { ...existing, ...patch }
      }
    });
  };

  const updateModelCap = (modelId: string, patch: Partial<ScopedThresholdCaps>) => {
    const existing = thresholdPolicy.perModelLimits[modelId] ?? {};
    onChangeThresholdPolicy({
      ...thresholdPolicy,
      perModelLimits: {
        ...thresholdPolicy.perModelLimits,
        [modelId]: { ...existing, ...patch }
      }
    });
  };

  const handleExportLogJson = () => {
    const payload = JSON.stringify(
      {
        exportedAt: new Date().toISOString(),
        summary,
        thresholdPolicy,
        records: ledger.toJSON()
      },
      null,
      2
    );
    const blob = new Blob([payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `modelscaper-token-ledger-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const selectedMeta = selectedProvider ? LLM_PROVIDER_META[selectedProvider.providerId] : undefined;
  const selectedModels = selectedProvider ? getModelsForProvider(selectedProvider.providerId) : [];
  const activeModelSpec = selectedModels.find((m) => m.id === selectedProvider?.defaultModel);

  const keyCapTarget = selectedCapKeyId || providers[0]?.id || '';
  const currentKeyCap = thresholdPolicy.perKeyLimits[keyCapTarget] ?? {};
  const currentModelCap = thresholdPolicy.perModelLimits[selectedCapModelId] ?? {};

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {/* Sub-navigation bar */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <div className="ms-segmented" style={{ minWidth: 320, flex: '0 1 460px' }}>
          <button
            className={`ms-seg-btn ${subTab === 'keys' ? 'active' : ''}`}
            onClick={() => setSubTab('keys')}
          >
            <KeyRound size={12} style={{ verticalAlign: -2, marginRight: 4 }} />
            LLM API Keys ({providers.filter((p) => isLlmProviderConfigured(p)).length}/{providers.length})
          </button>
          <button
            className={`ms-seg-btn ${subTab === 'thresholds' ? 'active' : ''}`}
            onClick={() => setSubTab('thresholds')}
          >
            <ShieldCheck size={12} style={{ verticalAlign: -2, marginRight: 4 }} />
            Thresholds & Caps
          </button>
          <button
            className={`ms-seg-btn ${subTab === 'usage' ? 'active' : ''}`}
            onClick={() => setSubTab('usage')}
          >
            <Activity size={12} style={{ verticalAlign: -2, marginRight: 4 }} />
            Token Log ({summary.totalCalls})
          </button>
        </div>

        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          <span className="ms-badge cyan">Today: ${summary.dailyCostUsd.toFixed(4)}</span>
          <span className="ms-badge purple">{summary.totalTokens.toLocaleString()} tok</span>
          <button
            className={`ms-btn ms-btn-sm ${thresholdPolicy.emergencyStop ? 'danger' : ''}`}
            onClick={() =>
              onChangeThresholdPolicy({
                ...thresholdPolicy,
                emergencyStop: !thresholdPolicy.emergencyStop
              })
            }
          >
            <ShieldAlert size={12} />
            {thresholdPolicy.emergencyStop ? 'Emergency Stop: ON' : 'Emergency Stop'}
          </button>
        </div>
      </div>

      {/* ================= SUB-TAB 1: LLM API KEYS ================= */}
      {subTab === 'keys' && (
        <div className="ms-provider-grid">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {providers.map((p) => {
              const active = selectedProvider?.id === p.id;
              const ready = isLlmProviderConfigured(p);
              const meta = LLM_PROVIDER_META[p.providerId];
              return (
                <div
                  key={p.id}
                  onClick={() => setSelectedKeyId(p.id)}
                  style={{
                    padding: '9px 10px',
                    borderRadius: 9,
                    border: `1px solid ${active ? '#38bdf8' : '#22304f'}`,
                    background: active ? 'rgba(56,189,248,0.1)' : '#131c31',
                    cursor: 'pointer',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 4
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                    <span style={{ fontWeight: 600, fontSize: 12 }}>{p.label}</span>
                    <span className={`ms-badge ${ready ? 'green' : 'amber'}`}>
                      {ready ? 'Ready' : p.enabled ? 'Needs Key' : 'Off'}
                    </span>
                  </div>
                  <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                    <span className="ms-badge cyan">{meta.name}</span>
                    <span className="ms-badge">{p.defaultModel}</span>
                  </div>
                </div>
              );
            })}

            <div className="ms-section" style={{ gap: 6 }}>
              <div className="ms-section-title">Add Another Key Profile</div>
              <div style={{ display: 'flex', gap: 5 }}>
                <select
                  className="ms-select"
                  value={addProviderType}
                  onChange={(e) => setAddProviderType(e.target.value as LlmProviderId)}
                >
                  {PROVIDER_IDS.map((pid) => (
                    <option key={pid} value={pid}>
                      {LLM_PROVIDER_META[pid].name}
                    </option>
                  ))}
                </select>
                <button className="ms-btn primary ms-btn-sm" onClick={handleAddKeyProfile}>
                  <Plus size={12} /> Add
                </button>
              </div>
            </div>
          </div>

          {selectedProvider && selectedMeta && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div className="ms-section">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 14 }}>{selectedProvider.label}</div>
                    <div style={{ fontSize: 11.5, color: '#94a3b8', marginTop: 2 }}>
                      {selectedMeta.description}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button
                      className={`ms-btn ms-btn-sm ${selectedProvider.enabled ? 'success' : ''}`}
                      onClick={() =>
                        updateProvider(selectedProvider.id, (prev) => ({ ...prev, enabled: !prev.enabled }))
                      }
                    >
                      {selectedProvider.enabled ? 'Enabled' : 'Disabled'}
                    </button>
                    {providers.length > 1 && (
                      <button
                        className="ms-btn ms-btn-sm danger"
                        onClick={() => handleDeleteProvider(selectedProvider.id)}
                        title="Remove LLM key profile"
                      >
                        <Trash2 size={12} />
                      </button>
                    )}
                  </div>
                </div>

                <div className="ms-grid-2">
                  <div className="ms-field">
                    <label>Key Profile Label</label>
                    <input
                      className="ms-input"
                      value={selectedProvider.label}
                      onChange={(e) =>
                        updateProvider(selectedProvider.id, (prev) => ({ ...prev, label: e.target.value }))
                      }
                    />
                  </div>
                  <div className="ms-field">
                    <label>
                      <span>Base URL</span>
                      <a
                        href={selectedMeta.docsUrl}
                        target="_blank"
                        rel="noreferrer"
                        style={{ color: '#38bdf8', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 3 }}
                      >
                        Docs <ExternalLink size={10} />
                      </a>
                    </label>
                    <input
                      className="ms-input"
                      value={selectedProvider.baseUrl}
                      onChange={(e) =>
                        updateProvider(selectedProvider.id, (prev) => ({ ...prev, baseUrl: e.target.value }))
                      }
                    />
                  </div>
                </div>

                <div className="ms-grid-2">
                  <div className="ms-field">
                    <label>
                      <span>API Key {selectedMeta.requiresApiKey ? '*' : '(Optional)'}</span>
                    </label>
                    <div style={{ display: 'flex', gap: 5 }}>
                      <input
                        className="ms-input"
                        type={showKeySecret[selectedProvider.id] ? 'text' : 'password'}
                        placeholder={selectedMeta.apiKeyPlaceholder}
                        value={selectedProvider.apiKey}
                        onChange={(e) => {
                          const val = e.target.value;
                          updateProvider(selectedProvider.id, (prev) => ({
                            ...prev,
                            apiKey: val,
                            enabled: val.trim().length > 0 ? true : prev.enabled
                          }));
                        }}
                      />
                      <button
                        type="button"
                        className="ms-btn ms-btn-sm"
                        onClick={() =>
                          setShowKeySecret((prev) => ({
                            ...prev,
                            [selectedProvider.id]: !prev[selectedProvider.id]
                          }))
                        }
                        title="Toggle visibility"
                      >
                        {showKeySecret[selectedProvider.id] ? <EyeOff size={12} /> : <Eye size={12} />}
                      </button>
                    </div>
                  </div>

                  <div className="ms-field">
                    <label>Default Model</label>
                    {selectedModels.length > 0 ? (
                      <select
                        className="ms-select"
                        value={selectedProvider.defaultModel}
                        onChange={(e) =>
                          updateProvider(selectedProvider.id, (prev) => ({
                            ...prev,
                            defaultModel: e.target.value
                          }))
                        }
                      >
                        {selectedModels.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.displayName} (${m.pricing.inputPer1MUsd}/${m.pricing.outputPer1MUsd} per 1M)
                          </option>
                        ))}
                      </select>
                    ) : (
                      <input
                        className="ms-input"
                        value={selectedProvider.defaultModel}
                        onChange={(e) =>
                          updateProvider(selectedProvider.id, (prev) => ({
                            ...prev,
                            defaultModel: e.target.value
                          }))
                        }
                      />
                    )}
                  </div>
                </div>

                {selectedProvider.providerId === 'custom_openai' && (
                  <div className="ms-field">
                    <label>Custom Model ID Override (Ollama / vLLM / LiteLLM)</label>
                    <input
                      className="ms-input"
                      value={selectedProvider.defaultModel}
                      placeholder="e.g. qwen2.5:14b or meta-llama/Llama-3.3-70B-Instruct"
                      onChange={(e) =>
                        updateProvider(selectedProvider.id, (prev) => ({
                          ...prev,
                          defaultModel: e.target.value
                        }))
                      }
                    />
                  </div>
                )}

                {/* Model Pricing & Capabilities Card */}
                {activeModelSpec && (
                  <div
                    style={{
                      padding: '8px 10px',
                      borderRadius: 8,
                      background: '#0a101f',
                      border: '1px solid #202d4a',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 5
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 5 }}>
                      <span style={{ fontWeight: 600, fontSize: 11.5 }}>{activeModelSpec.displayName}</span>
                      <div style={{ display: 'flex', gap: 4 }}>
                        <span className="ms-badge cyan">{(activeModelSpec.contextWindow / 1000).toFixed(0)}k ctx</span>
                        {activeModelSpec.supportsTools && <span className="ms-badge green">Tools</span>}
                        {activeModelSpec.supportsVision && <span className="ms-badge purple">Vision</span>}
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', fontSize: 11, color: '#94a3b8' }}>
                      <span>In: ${activeModelSpec.pricing.inputPer1MUsd}/1M</span>
                      <span>Out: ${activeModelSpec.pricing.outputPer1MUsd}/1M</span>
                      <span>Cache Read: ${activeModelSpec.pricing.cacheReadPer1MUsd}/1M</span>
                      <span>Cache Write: ${activeModelSpec.pricing.cacheWritePer1MUsd}/1M</span>
                    </div>
                  </div>
                )}

                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <button
                    className="ms-btn primary ms-btn-sm"
                    disabled={testingId === selectedProvider.id}
                    onClick={() => void handleTestConnection(selectedProvider)}
                  >
                    {testingId === selectedProvider.id ? (
                      <>
                        <Loader2 size={12} className="spin" /> Testing…
                      </>
                    ) : (
                      'Test Connection'
                    )}
                  </button>
                  {testResults[selectedProvider.id] && (
                    <span
                      className={`ms-badge ${testResults[selectedProvider.id].ok ? 'green' : 'amber'}`}
                      style={{ fontSize: 11 }}
                    >
                      {testResults[selectedProvider.id].ok ? (
                        <CheckCircle2 size={11} style={{ marginRight: 4 }} />
                      ) : (
                        <XCircle size={11} style={{ marginRight: 4 }} />
                      )}
                      {testResults[selectedProvider.id].message}
                    </span>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ================= SUB-TAB 2: THRESHOLDS & CAPS ================= */}
      {subTab === 'thresholds' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {/* Global Caps */}
          <div className="ms-section">
            <div className="ms-section-title">
              <span>Global Pre-Call Token & USD Thresholds</span>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: 'pointer', color: '#e2e8f0' }}>
                <input
                  type="checkbox"
                  checked={thresholdPolicy.enabled}
                  onChange={(e) =>
                    onChangeThresholdPolicy({ ...thresholdPolicy, enabled: e.target.checked })
                  }
                />
                <span>Enforce Before Every Call</span>
              </label>
            </div>

            <div className="ms-grid-2">
              <div className="ms-field">
                <label>
                  <span>Global Daily USD Cap</span>
                  <span>
                    ${summary.dailyCostUsd.toFixed(4)} / ${thresholdPolicy.globalDailyUsdCap.toFixed(2)} (
                    {formatPct(summary.dailyCostUsd, thresholdPolicy.globalDailyUsdCap)}%)
                  </span>
                </label>
                <input
                  className="ms-input"
                  type="number"
                  min={0}
                  step={0.5}
                  value={thresholdPolicy.globalDailyUsdCap}
                  onChange={(e) =>
                    onChangeThresholdPolicy({
                      ...thresholdPolicy,
                      globalDailyUsdCap: Math.max(0, Number(e.target.value) || 0)
                    })
                  }
                />
              </div>

              <div className="ms-field">
                <label>
                  <span>Global Monthly USD Cap</span>
                  <span>
                    ${summary.monthlyCostUsd.toFixed(4)} / ${thresholdPolicy.globalMonthlyUsdCap.toFixed(2)} (
                    {formatPct(summary.monthlyCostUsd, thresholdPolicy.globalMonthlyUsdCap)}%)
                  </span>
                </label>
                <input
                  className="ms-input"
                  type="number"
                  min={0}
                  step={1}
                  value={thresholdPolicy.globalMonthlyUsdCap}
                  onChange={(e) =>
                    onChangeThresholdPolicy({
                      ...thresholdPolicy,
                      globalMonthlyUsdCap: Math.max(0, Number(e.target.value) || 0)
                    })
                  }
                />
              </div>

              <div className="ms-field">
                <label>
                  <span>Global Daily Token Cap</span>
                  <span>
                    {summary.dailyTokens.toLocaleString()} / {thresholdPolicy.globalDailyTokenCap.toLocaleString()}
                  </span>
                </label>
                <input
                  className="ms-input"
                  type="number"
                  min={0}
                  step={50000}
                  value={thresholdPolicy.globalDailyTokenCap}
                  onChange={(e) =>
                    onChangeThresholdPolicy({
                      ...thresholdPolicy,
                      globalDailyTokenCap: Math.max(0, Number(e.target.value) || 0)
                    })
                  }
                />
              </div>

              <div className="ms-field">
                <label>
                  <span>Global Monthly Token Cap</span>
                  <span>
                    {summary.monthlyTokens.toLocaleString()} / {thresholdPolicy.globalMonthlyTokenCap.toLocaleString()}
                  </span>
                </label>
                <input
                  className="ms-input"
                  type="number"
                  min={0}
                  step={250000}
                  value={thresholdPolicy.globalMonthlyTokenCap}
                  onChange={(e) =>
                    onChangeThresholdPolicy({
                      ...thresholdPolicy,
                      globalMonthlyTokenCap: Math.max(0, Number(e.target.value) || 0)
                    })
                  }
                />
              </div>
            </div>
          </div>

          {/* Per-API-Key Thresholds */}
          <div className="ms-section">
            <div className="ms-section-title">
              <span>Per-API-Key Threshold Caps</span>
              <span className="ms-badge cyan">Optional overrides</span>
            </div>

            <div className="ms-field">
              <label>Target API Key Profile</label>
              <select
                className="ms-select"
                value={keyCapTarget}
                onChange={(e) => setSelectedCapKeyId(e.target.value)}
              >
                {providers.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label} ({LLM_PROVIDER_META[p.providerId].name})
                  </option>
                ))}
              </select>
            </div>

            <div className="ms-grid-2">
              <div className="ms-field">
                <label>Key Daily USD Cap (blank = inherit global)</label>
                <input
                  className="ms-input"
                  type="number"
                  min={0}
                  step={0.25}
                  placeholder="Unlimited (global applies)"
                  value={currentKeyCap.maxDailyUsd ?? ''}
                  onChange={(e) => updateKeyCap(keyCapTarget, { maxDailyUsd: parseOptionalCap(e.target.value) })}
                />
              </div>
              <div className="ms-field">
                <label>Key Monthly USD Cap</label>
                <input
                  className="ms-input"
                  type="number"
                  min={0}
                  step={1}
                  placeholder="Unlimited (global applies)"
                  value={currentKeyCap.maxMonthlyUsd ?? ''}
                  onChange={(e) => updateKeyCap(keyCapTarget, { maxMonthlyUsd: parseOptionalCap(e.target.value) })}
                />
              </div>
              <div className="ms-field">
                <label>Key Daily Token Cap</label>
                <input
                  className="ms-input"
                  type="number"
                  min={0}
                  step={25000}
                  placeholder="Unlimited (global applies)"
                  value={currentKeyCap.maxDailyTokens ?? ''}
                  onChange={(e) => updateKeyCap(keyCapTarget, { maxDailyTokens: parseOptionalCap(e.target.value) })}
                />
              </div>
              <div className="ms-field">
                <label>Key Monthly Token Cap</label>
                <input
                  className="ms-input"
                  type="number"
                  min={0}
                  step={100000}
                  placeholder="Unlimited (global applies)"
                  value={currentKeyCap.maxMonthlyTokens ?? ''}
                  onChange={(e) => updateKeyCap(keyCapTarget, { maxMonthlyTokens: parseOptionalCap(e.target.value) })}
                />
              </div>
            </div>
          </div>

          {/* Per-Model Thresholds */}
          <div className="ms-section">
            <div className="ms-section-title">
              <span>Per-Model Threshold Caps</span>
              <span className="ms-badge purple">Protect expensive models (e.g. Opus 4)</span>
            </div>

            <div className="ms-field">
              <label>Target Model</label>
              <select
                className="ms-select"
                value={selectedCapModelId}
                onChange={(e) => setSelectedCapModelId(e.target.value)}
              >
                {LLM_MODEL_CATALOG.map((m) => (
                  <option key={`${m.providerId}-${m.id}`} value={m.id}>
                    {m.displayName} ({m.id})
                  </option>
                ))}
              </select>
            </div>

            <div className="ms-grid-2">
              <div className="ms-field">
                <label>Model Daily USD Cap</label>
                <input
                  className="ms-input"
                  type="number"
                  min={0}
                  step={0.25}
                  placeholder="No per-model cap"
                  value={currentModelCap.maxDailyUsd ?? ''}
                  onChange={(e) => updateModelCap(selectedCapModelId, { maxDailyUsd: parseOptionalCap(e.target.value) })}
                />
              </div>
              <div className="ms-field">
                <label>Model Monthly USD Cap</label>
                <input
                  className="ms-input"
                  type="number"
                  min={0}
                  step={1}
                  placeholder="No per-model cap"
                  value={currentModelCap.maxMonthlyUsd ?? ''}
                  onChange={(e) =>
                    updateModelCap(selectedCapModelId, { maxMonthlyUsd: parseOptionalCap(e.target.value) })
                  }
                />
              </div>
              <div className="ms-field">
                <label>Model Daily Token Cap</label>
                <input
                  className="ms-input"
                  type="number"
                  min={0}
                  step={25000}
                  placeholder="No per-model cap"
                  value={currentModelCap.maxDailyTokens ?? ''}
                  onChange={(e) =>
                    updateModelCap(selectedCapModelId, { maxDailyTokens: parseOptionalCap(e.target.value) })
                  }
                />
              </div>
              <div className="ms-field">
                <label>Model Monthly Token Cap</label>
                <input
                  className="ms-input"
                  type="number"
                  min={0}
                  step={100000}
                  placeholder="No per-model cap"
                  value={currentModelCap.maxMonthlyTokens ?? ''}
                  onChange={(e) =>
                    updateModelCap(selectedCapModelId, { maxMonthlyTokens: parseOptionalCap(e.target.value) })
                  }
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================= SUB-TAB 3: LIVE TOKEN USAGE LOG ================= */}
      {subTab === 'usage' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {/* KPI Summary Grid */}
          <div className="ms-grid-3">
            <div className="ms-section" style={{ gap: 2 }}>
              <span style={{ fontSize: 10, color: '#94a3b8', textTransform: 'uppercase' }}>Total Calls</span>
              <span style={{ fontSize: 16, fontWeight: 700 }}>{summary.totalCalls}</span>
              <span style={{ fontSize: 10.5, color: '#94a3b8' }}>
                {summary.blockedCalls} blocked · {summary.errorCalls} err
              </span>
            </div>
            <div className="ms-section" style={{ gap: 2 }}>
              <span style={{ fontSize: 10, color: '#94a3b8', textTransform: 'uppercase' }}>Tokens (In / Out / Cache)</span>
              <span style={{ fontSize: 16, fontWeight: 700 }}>{summary.totalTokens.toLocaleString()}</span>
              <span style={{ fontSize: 10.5, color: '#94a3b8' }}>
                {summary.tokensIn.toLocaleString()} in · {summary.tokensOut.toLocaleString()} out ·{' '}
                {(summary.cacheReadTokens + summary.cacheWriteTokens).toLocaleString()} cache
              </span>
            </div>
            <div className="ms-section" style={{ gap: 2 }}>
              <span style={{ fontSize: 10, color: '#94a3b8', textTransform: 'uppercase' }}>Estimated Spend</span>
              <span style={{ fontSize: 16, fontWeight: 700, color: '#6ee7b7' }}>
                <Coins size={13} style={{ verticalAlign: -2, marginRight: 4 }} />${summary.totalCostUsd.toFixed(5)}
              </span>
              <span style={{ fontSize: 10.5, color: '#94a3b8' }}>
                Day: ${summary.dailyCostUsd.toFixed(4)} · Mo: ${summary.monthlyCostUsd.toFixed(4)}
              </span>
            </div>
          </div>

          {/* Role Breakdown */}
          <div className="ms-section">
            <div className="ms-section-title">
              <span>Breakdown by Agent Role</span>
              <div style={{ display: 'flex', gap: 5 }}>
                <button className="ms-btn ms-btn-sm" onClick={handleExportLogJson}>
                  <Download size={11} /> Export JSON
                </button>
                <button className="ms-btn ms-btn-sm danger" onClick={() => ledger.clear()}>
                  <Trash2 size={11} /> Clear
                </button>
              </div>
            </div>
            <div className="ms-grid-3">
              {(['generator', 'critic', 'assistant'] as LlmAgentRole[]).map((role) => {
                const b = summary.byRole[role];
                return (
                  <div
                    key={role}
                    style={{
                      padding: '7px 9px',
                      borderRadius: 7,
                      background: '#0a101f',
                      border: '1px solid #202d4a'
                    }}
                  >
                    <div style={{ fontWeight: 700, fontSize: 11, textTransform: 'uppercase', color: '#7dd3fc' }}>
                      {role}
                    </div>
                    <div style={{ fontSize: 12, fontWeight: 600, marginTop: 2 }}>
                      {b.calls} calls · ${b.estimatedCostUsd.toFixed(5)}
                    </div>
                    <div style={{ fontSize: 10.5, color: '#94a3b8' }}>
                      {b.totalTokens.toLocaleString()} tok
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Filterable Live Log Table */}
          <div className="ms-section">
            <div className="ms-section-title">
              <span>Live LLM Call Ledger</span>
              <div style={{ display: 'flex', gap: 6 }}>
                <select
                  className="ms-select"
                  style={{ width: 'auto', padding: '3px 6px', fontSize: 11 }}
                  value={roleFilter}
                  onChange={(e) => setRoleFilter(e.target.value as '' | LlmAgentRole)}
                >
                  <option value="">All Roles</option>
                  <option value="generator">Generator</option>
                  <option value="critic">Critic</option>
                  <option value="assistant">Assistant</option>
                </select>
                <select
                  className="ms-select"
                  style={{ width: 'auto', padding: '3px 6px', fontSize: 11 }}
                  value={providerFilter}
                  onChange={(e) => setProviderFilter(e.target.value as '' | LlmProviderId)}
                >
                  <option value="">All Providers</option>
                  {PROVIDER_IDS.map((pid) => (
                    <option key={pid} value={pid}>
                      {LLM_PROVIDER_META[pid].name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {records.length === 0 ? (
              <div style={{ padding: '16px 8px', textAlign: 'center', color: '#64748b', fontSize: 12 }}>
                No live LLM calls logged yet. Offline deterministic critique rounds consume 0 tokens ($0.00).
              </div>
            ) : (
              <div style={{ overflowX: 'auto', maxHeight: 280 }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 11 }}>
                  <thead>
                    <tr style={{ textAlign: 'left', color: '#94a3b8', borderBottom: '1px solid #202d4a' }}>
                      <th style={{ padding: '5px 6px' }}>Time</th>
                      <th style={{ padding: '5px 6px' }}>Role</th>
                      <th style={{ padding: '5px 6px' }}>Provider / Key</th>
                      <th style={{ padding: '5px 6px' }}>Model</th>
                      <th style={{ padding: '5px 6px', textAlign: 'right' }}>In / Out</th>
                      <th style={{ padding: '5px 6px', textAlign: 'right' }}>Cache R/W</th>
                      <th style={{ padding: '5px 6px', textAlign: 'right' }}>Cost</th>
                      <th style={{ padding: '5px 6px', textAlign: 'right' }}>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {records.map((r) => (
                      <tr key={r.id} style={{ borderBottom: '1px solid rgba(32,45,74,0.55)' }}>
                        <td style={{ padding: '5px 6px', color: '#94a3b8', whiteSpace: 'nowrap' }}>
                          {r.timestamp.slice(11, 19)}
                        </td>
                        <td style={{ padding: '5px 6px' }}>
                          <span className="ms-badge purple">{r.role}</span>
                        </td>
                        <td style={{ padding: '5px 6px' }}>
                          <div>{r.apiKeyLabel}</div>
                          <div style={{ fontSize: 10, color: '#64748b' }}>{r.providerId}</div>
                        </td>
                        <td style={{ padding: '5px 6px', fontFamily: 'monospace', fontSize: 10.5 }}>{r.model}</td>
                        <td style={{ padding: '5px 6px', textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                          {r.tokensIn.toLocaleString()} / {r.tokensOut.toLocaleString()}
                        </td>
                        <td style={{ padding: '5px 6px', textAlign: 'right', fontVariantNumeric: 'tabular-nums', color: '#94a3b8' }}>
                          {r.cacheReadTokens.toLocaleString()} / {r.cacheWriteTokens.toLocaleString()}
                        </td>
                        <td style={{ padding: '5px 6px', textAlign: 'right', fontVariantNumeric: 'tabular-nums', color: '#6ee7b7' }}>
                          ${r.estimatedCostUsd.toFixed(5)}
                        </td>
                        <td style={{ padding: '5px 6px', textAlign: 'right' }}>
                          <span
                            className={`ms-badge ${
                              r.status === 'ok' ? 'green' : r.status === 'blocked_threshold' ? 'amber' : ''
                            }`}
                            title={r.errorMessage}
                          >
                            {r.status === 'ok' ? `${r.latencyMs}ms` : r.status}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
