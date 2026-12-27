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
  Switch,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger
} from '@/components/ui';
import { cn } from '@/lib/utils';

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
  const [selectedCapModelId, setSelectedCapModelId] = useState<string>(
    LLM_MODEL_CATALOG[0]?.id ?? 'claude-sonnet-4-20250514'
  );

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
    <Tabs
      value={subTab}
      onValueChange={(val) => setSubTab(val as 'keys' | 'thresholds' | 'usage')}
      className="flex flex-col gap-2.5"
    >
      {/* Sub-navigation bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <TabsList className="w-full sm:w-auto">
          <TabsTrigger value="keys" className="px-2.5">
            <KeyRound className="h-3 w-3" />
            <span>
              LLM API Keys ({providers.filter((p) => isLlmProviderConfigured(p)).length}/{providers.length})
            </span>
          </TabsTrigger>
          <TabsTrigger value="thresholds" className="px-2.5">
            <ShieldCheck className="h-3 w-3" />
            <span>Thresholds &amp; Caps</span>
          </TabsTrigger>
          <TabsTrigger value="usage" className="px-2.5">
            <Activity className="h-3 w-3" />
            <span>Token Log ({summary.totalCalls})</span>
          </TabsTrigger>
        </TabsList>

        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant="info">Today: ${summary.dailyCostUsd.toFixed(4)}</Badge>
          <Badge variant="purple">{summary.totalTokens.toLocaleString()} tok</Badge>
          <Button
            size="xs"
            variant={thresholdPolicy.emergencyStop ? 'destructive' : 'outline'}
            onClick={() =>
              onChangeThresholdPolicy({
                ...thresholdPolicy,
                emergencyStop: !thresholdPolicy.emergencyStop
              })
            }
          >
            <ShieldAlert className="h-3 w-3" />
            {thresholdPolicy.emergencyStop ? 'Emergency Stop: ON' : 'Emergency Stop'}
          </Button>
        </div>
      </div>

      {/* ================= SUB-TAB 1: LLM API KEYS ================= */}
      <TabsContent value="keys" className="mt-0">
        <div className="grid grid-cols-1 items-start gap-2.5 md:grid-cols-[230px_1fr]">
          <div className="flex flex-col gap-1.5">
            {providers.map((p) => {
              const active = selectedProvider?.id === p.id;
              const ready = isLlmProviderConfigured(p);
              const meta = LLM_PROVIDER_META[p.providerId];
              return (
                <div
                  key={p.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => setSelectedKeyId(p.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSelectedKeyId(p.id);
                    }
                  }}
                  className={cn(
                    'flex cursor-pointer flex-col gap-1.5 rounded-lg border p-2 text-left transition-colors',
                    active
                      ? 'border-sky-500/60 bg-sky-500/10'
                      : 'border-border/80 bg-background/60 hover:bg-accent/40'
                  )}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="truncate text-xs font-semibold text-foreground">{p.label}</span>
                    <Badge variant={ready ? 'success' : p.enabled ? 'warning' : 'secondary'}>
                      {ready ? 'Ready' : p.enabled ? 'Needs Key' : 'Off'}
                    </Badge>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    <Badge variant="info">{meta.name}</Badge>
                    <Badge variant="secondary" className="max-w-full truncate font-mono text-[9.5px]">
                      {p.defaultModel}
                    </Badge>
                  </div>
                </div>
              );
            })}

            <Card className="mt-1">
              <CardHeader className="pb-1">
                <CardTitle>Add Another Key Profile</CardTitle>
              </CardHeader>
              <CardContent className="flex-row items-center gap-1.5">
                <NativeSelect
                  value={addProviderType}
                  onChange={(e) => setAddProviderType(e.target.value as LlmProviderId)}
                >
                  {PROVIDER_IDS.map((pid) => (
                    <option key={pid} value={pid}>
                      {LLM_PROVIDER_META[pid].name}
                    </option>
                  ))}
                </NativeSelect>
                <Button variant="default" size="sm" className="shrink-0" onClick={handleAddKeyProfile}>
                  <Plus className="h-3 w-3" /> Add
                </Button>
              </CardContent>
            </Card>
          </div>

          {selectedProvider && selectedMeta && (
            <Card>
              <CardHeader className="pb-2">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[13px] font-semibold text-foreground">{selectedProvider.label}</div>
                    <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">{selectedMeta.description}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-muted-foreground">
                      <Switch
                        checked={selectedProvider.enabled}
                        onCheckedChange={(checked) =>
                          updateProvider(selectedProvider.id, (prev) => ({ ...prev, enabled: checked }))
                        }
                        aria-label={`Toggle ${selectedProvider.label}`}
                      />
                      <span className={selectedProvider.enabled ? 'text-emerald-400 font-medium' : ''}>
                        {selectedProvider.enabled ? 'Enabled' : 'Disabled'}
                      </span>
                    </label>
                    {providers.length > 1 && (
                      <Button
                        variant="destructive"
                        size="iconXs"
                        onClick={() => handleDeleteProvider(selectedProvider.id)}
                        title="Remove LLM key profile"
                        aria-label="Remove LLM key profile"
                      >
                        <Trash2 className="h-3 w-3" />
                      </Button>
                    )}
                  </div>
                </div>
              </CardHeader>

              <CardContent className="gap-2.5">
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div className="flex flex-col gap-1">
                    <Label>Key Profile Label</Label>
                    <Input
                      value={selectedProvider.label}
                      onChange={(e) =>
                        updateProvider(selectedProvider.id, (prev) => ({ ...prev, label: e.target.value }))
                      }
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <Label className="flex items-center justify-between">
                      <span>Base URL</span>
                      <a
                        href={selectedMeta.docsUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-[10.5px] text-sky-400 hover:underline"
                      >
                        Docs <ExternalLink className="h-2.5 w-2.5" />
                      </a>
                    </Label>
                    <Input
                      value={selectedProvider.baseUrl}
                      onChange={(e) =>
                        updateProvider(selectedProvider.id, (prev) => ({ ...prev, baseUrl: e.target.value }))
                      }
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div className="flex flex-col gap-1">
                    <Label>API Key {selectedMeta.requiresApiKey ? '*' : '(Optional)'}</Label>
                    <div className="flex items-center gap-1">
                      <Input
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
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        className="shrink-0"
                        onClick={() =>
                          setShowKeySecret((prev) => ({
                            ...prev,
                            [selectedProvider.id]: !prev[selectedProvider.id]
                          }))
                        }
                        title="Toggle visibility"
                        aria-label="Toggle API key visibility"
                      >
                        {showKeySecret[selectedProvider.id] ? (
                          <EyeOff className="h-3.5 w-3.5" />
                        ) : (
                          <Eye className="h-3.5 w-3.5" />
                        )}
                      </Button>
                    </div>
                  </div>

                  <div className="flex flex-col gap-1">
                    <Label>Default Model</Label>
                    {selectedModels.length > 0 ? (
                      <NativeSelect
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
                      </NativeSelect>
                    ) : (
                      <Input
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
                  <div className="flex flex-col gap-1">
                    <Label>Custom Model ID Override (Ollama / vLLM / LiteLLM)</Label>
                    <Input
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
                  <div className="flex flex-col gap-1.5 rounded-md border border-border/80 bg-background/70 px-2.5 py-2">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <span className="text-[11.5px] font-semibold text-foreground">{activeModelSpec.displayName}</span>
                      <div className="flex flex-wrap gap-1">
                        <Badge variant="info">{(activeModelSpec.contextWindow / 1000).toFixed(0)}k ctx</Badge>
                        {activeModelSpec.supportsTools && <Badge variant="success">Tools</Badge>}
                        {activeModelSpec.supportsVision && <Badge variant="purple">Vision</Badge>}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-3 text-[10.5px] text-muted-foreground tabular-nums">
                      <span>In: ${activeModelSpec.pricing.inputPer1MUsd}/1M</span>
                      <span>Out: ${activeModelSpec.pricing.outputPer1MUsd}/1M</span>
                      <span>Cache Read: ${activeModelSpec.pricing.cacheReadPer1MUsd}/1M</span>
                      <span>Cache Write: ${activeModelSpec.pricing.cacheWritePer1MUsd}/1M</span>
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="default"
                    size="xs"
                    disabled={testingId === selectedProvider.id}
                    onClick={() => void handleTestConnection(selectedProvider)}
                  >
                    {testingId === selectedProvider.id ? (
                      <>
                        <Loader2 className="h-3 w-3 animate-spin" /> Testing…
                      </>
                    ) : (
                      'Test Connection'
                    )}
                  </Button>
                  {testResults[selectedProvider.id] && (
                    <Badge
                      variant={testResults[selectedProvider.id].ok ? 'success' : 'warning'}
                      className="max-w-full whitespace-normal py-0.5 text-[10.5px]"
                    >
                      {testResults[selectedProvider.id].ok ? (
                        <CheckCircle2 className="h-3 w-3 shrink-0" />
                      ) : (
                        <XCircle className="h-3 w-3 shrink-0" />
                      )}
                      <span>{testResults[selectedProvider.id].message}</span>
                    </Badge>
                  )}
                </div>
              </CardContent>
            </Card>
          )}
        </div>
      </TabsContent>

      {/* ================= SUB-TAB 2: THRESHOLDS & CAPS ================= */}
      <TabsContent value="thresholds" className="mt-0 flex flex-col gap-2.5">
        {/* Global Caps */}
        <Card>
          <CardHeader>
            <CardTitle>
              <span>Global Pre-Call Token &amp; USD Thresholds</span>
              <label className="flex cursor-pointer items-center gap-1.5 text-[11px] font-medium normal-case tracking-normal text-foreground">
                <Switch
                  checked={thresholdPolicy.enabled}
                  onCheckedChange={(checked) =>
                    onChangeThresholdPolicy({ ...thresholdPolicy, enabled: checked })
                  }
                />
                <span>Enforce Before Every Call</span>
              </label>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div className="flex flex-col gap-1">
                <Label className="flex items-center justify-between gap-2">
                  <span>Global Daily USD Cap</span>
                  <span className="text-[10.5px] tabular-nums text-muted-foreground">
                    ${summary.dailyCostUsd.toFixed(4)} / ${thresholdPolicy.globalDailyUsdCap.toFixed(2)} (
                    {formatPct(summary.dailyCostUsd, thresholdPolicy.globalDailyUsdCap)}%)
                  </span>
                </Label>
                <Input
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

              <div className="flex flex-col gap-1">
                <Label className="flex items-center justify-between gap-2">
                  <span>Global Monthly USD Cap</span>
                  <span className="text-[10.5px] tabular-nums text-muted-foreground">
                    ${summary.monthlyCostUsd.toFixed(4)} / ${thresholdPolicy.globalMonthlyUsdCap.toFixed(2)} (
                    {formatPct(summary.monthlyCostUsd, thresholdPolicy.globalMonthlyUsdCap)}%)
                  </span>
                </Label>
                <Input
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

              <div className="flex flex-col gap-1">
                <Label className="flex items-center justify-between gap-2">
                  <span>Global Daily Token Cap</span>
                  <span className="text-[10.5px] tabular-nums text-muted-foreground">
                    {summary.dailyTokens.toLocaleString()} / {thresholdPolicy.globalDailyTokenCap.toLocaleString()}
                  </span>
                </Label>
                <Input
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

              <div className="flex flex-col gap-1">
                <Label className="flex items-center justify-between gap-2">
                  <span>Global Monthly Token Cap</span>
                  <span className="text-[10.5px] tabular-nums text-muted-foreground">
                    {summary.monthlyTokens.toLocaleString()} / {thresholdPolicy.globalMonthlyTokenCap.toLocaleString()}
                  </span>
                </Label>
                <Input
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
          </CardContent>
        </Card>

        {/* Per-API-Key Thresholds */}
        <Card>
          <CardHeader>
            <CardTitle>
              <span>Per-API-Key Threshold Caps</span>
              <Badge variant="info">Optional overrides</Badge>
            </CardTitle>
          </CardHeader>
          <CardContent className="gap-2">
            <div className="flex flex-col gap-1">
              <Label>Target API Key Profile</Label>
              <NativeSelect value={keyCapTarget} onChange={(e) => setSelectedCapKeyId(e.target.value)}>
                {providers.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label} ({LLM_PROVIDER_META[p.providerId].name})
                  </option>
                ))}
              </NativeSelect>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div className="flex flex-col gap-1">
                <Label>Key Daily USD Cap (blank = inherit global)</Label>
                <Input
                  type="number"
                  min={0}
                  step={0.25}
                  placeholder="Unlimited (global applies)"
                  value={currentKeyCap.maxDailyUsd ?? ''}
                  onChange={(e) => updateKeyCap(keyCapTarget, { maxDailyUsd: parseOptionalCap(e.target.value) })}
                />
              </div>
              <div className="flex flex-col gap-1">
                <Label>Key Monthly USD Cap</Label>
                <Input
                  type="number"
                  min={0}
                  step={1}
                  placeholder="Unlimited (global applies)"
                  value={currentKeyCap.maxMonthlyUsd ?? ''}
                  onChange={(e) => updateKeyCap(keyCapTarget, { maxMonthlyUsd: parseOptionalCap(e.target.value) })}
                />
              </div>
              <div className="flex flex-col gap-1">
                <Label>Key Daily Token Cap</Label>
                <Input
                  type="number"
                  min={0}
                  step={25000}
                  placeholder="Unlimited (global applies)"
                  value={currentKeyCap.maxDailyTokens ?? ''}
                  onChange={(e) => updateKeyCap(keyCapTarget, { maxDailyTokens: parseOptionalCap(e.target.value) })}
                />
              </div>
              <div className="flex flex-col gap-1">
                <Label>Key Monthly Token Cap</Label>
                <Input
                  type="number"
                  min={0}
                  step={100000}
                  placeholder="Unlimited (global applies)"
                  value={currentKeyCap.maxMonthlyTokens ?? ''}
                  onChange={(e) => updateKeyCap(keyCapTarget, { maxMonthlyTokens: parseOptionalCap(e.target.value) })}
                />
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Per-Model Thresholds */}
        <Card>
          <CardHeader>
            <CardTitle>
              <span>Per-Model Threshold Caps</span>
              <Badge variant="purple">Protect expensive models (e.g. Opus 4)</Badge>
            </CardTitle>
          </CardHeader>
          <CardContent className="gap-2">
            <div className="flex flex-col gap-1">
              <Label>Target Model</Label>
              <NativeSelect
                value={selectedCapModelId}
                onChange={(e) => setSelectedCapModelId(e.target.value)}
              >
                {LLM_MODEL_CATALOG.map((m) => (
                  <option key={`${m.providerId}-${m.id}`} value={m.id}>
                    {m.displayName} ({m.id})
                  </option>
                ))}
              </NativeSelect>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <div className="flex flex-col gap-1">
                <Label>Model Daily USD Cap</Label>
                <Input
                  type="number"
                  min={0}
                  step={0.25}
                  placeholder="No per-model cap"
                  value={currentModelCap.maxDailyUsd ?? ''}
                  onChange={(e) =>
                    updateModelCap(selectedCapModelId, { maxDailyUsd: parseOptionalCap(e.target.value) })
                  }
                />
              </div>
              <div className="flex flex-col gap-1">
                <Label>Model Monthly USD Cap</Label>
                <Input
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
              <div className="flex flex-col gap-1">
                <Label>Model Daily Token Cap</Label>
                <Input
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
              <div className="flex flex-col gap-1">
                <Label>Model Monthly Token Cap</Label>
                <Input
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
          </CardContent>
        </Card>
      </TabsContent>

      {/* ================= SUB-TAB 3: LIVE TOKEN USAGE LOG ================= */}
      <TabsContent value="usage" className="mt-0 flex flex-col gap-2.5">
        {/* KPI Summary Grid */}
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <Card className="p-2.5">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Total Calls</div>
            <div className="mt-0.5 text-base font-bold tabular-nums text-foreground">{summary.totalCalls}</div>
            <div className="text-[10.5px] text-muted-foreground">
              {summary.blockedCalls} blocked &middot; {summary.errorCalls} err
            </div>
          </Card>

          <Card className="p-2.5">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              Tokens (In / Out / Cache)
            </div>
            <div className="mt-0.5 text-base font-bold tabular-nums text-foreground">
              {summary.totalTokens.toLocaleString()}
            </div>
            <div className="text-[10.5px] text-muted-foreground">
              {summary.tokensIn.toLocaleString()} in &middot; {summary.tokensOut.toLocaleString()} out &middot;{' '}
              {(summary.cacheReadTokens + summary.cacheWriteTokens).toLocaleString()} cache
            </div>
          </Card>

          <Card className="p-2.5">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              Estimated Spend
            </div>
            <div className="mt-0.5 flex items-center gap-1 text-base font-bold tabular-nums text-emerald-400">
              <Coins className="h-3.5 w-3.5 shrink-0" />
              <span>${summary.totalCostUsd.toFixed(5)}</span>
            </div>
            <div className="text-[10.5px] text-muted-foreground tabular-nums">
              Day: ${summary.dailyCostUsd.toFixed(4)} &middot; Mo: ${summary.monthlyCostUsd.toFixed(4)}
            </div>
          </Card>
        </div>

        {/* Role Breakdown */}
        <Card>
          <CardHeader>
            <CardTitle>
              <span>Breakdown by Agent Role</span>
              <div className="flex items-center gap-1.5">
                <Button size="xs" variant="outline" onClick={handleExportLogJson}>
                  <Download className="h-3 w-3" /> Export JSON
                </Button>
                <Button size="xs" variant="destructive" onClick={() => ledger.clear()}>
                  <Trash2 className="h-3 w-3" /> Clear
                </Button>
              </div>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {(['generator', 'critic', 'assistant'] as LlmAgentRole[]).map((role) => {
                const b = summary.byRole[role];
                return (
                  <div
                    key={role}
                    className="rounded-md border border-border/80 bg-background/70 px-2.5 py-2"
                  >
                    <div className="text-[10.5px] font-semibold uppercase tracking-wider text-sky-400">{role}</div>
                    <div className="mt-0.5 text-xs font-semibold tabular-nums text-foreground">
                      {b.calls} calls &middot; ${b.estimatedCostUsd.toFixed(5)}
                    </div>
                    <div className="text-[10.5px] tabular-nums text-muted-foreground">
                      {b.totalTokens.toLocaleString()} tok
                    </div>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>

        {/* Filterable Live Log Table */}
        <Card>
          <CardHeader>
            <CardTitle className="flex-wrap gap-2">
              <span>Live LLM Call Ledger</span>
              <div className="flex items-center gap-1.5">
                <NativeSelect
                  className="h-6 w-auto px-2 py-0 text-[11px]"
                  value={roleFilter}
                  onChange={(e) => setRoleFilter(e.target.value as '' | LlmAgentRole)}
                >
                  <option value="">All Roles</option>
                  <option value="generator">Generator</option>
                  <option value="critic">Critic</option>
                  <option value="assistant">Assistant</option>
                </NativeSelect>
                <NativeSelect
                  className="h-6 w-auto px-2 py-0 text-[11px]"
                  value={providerFilter}
                  onChange={(e) => setProviderFilter(e.target.value as '' | LlmProviderId)}
                >
                  <option value="">All Providers</option>
                  {PROVIDER_IDS.map((pid) => (
                    <option key={pid} value={pid}>
                      {LLM_PROVIDER_META[pid].name}
                    </option>
                  ))}
                </NativeSelect>
              </div>
            </CardTitle>
          </CardHeader>
          <CardContent>
            {records.length === 0 ? (
              <div className="py-5 text-center text-xs text-muted-foreground">
                No live LLM calls logged yet. Offline deterministic critique rounds consume 0 tokens ($0.00).
              </div>
            ) : (
              <div className="max-h-[280px] overflow-auto rounded-md border border-border/70">
                <table className="w-full border-collapse text-[11px]">
                  <thead className="sticky top-0 bg-muted/90 backdrop-blur-xs">
                    <tr className="border-b border-border/80 text-left text-[10.5px] text-muted-foreground">
                      <th className="px-2 py-1.5 font-medium">Time</th>
                      <th className="px-2 py-1.5 font-medium">Role</th>
                      <th className="px-2 py-1.5 font-medium">Provider / Key</th>
                      <th className="px-2 py-1.5 font-medium">Model</th>
                      <th className="px-2 py-1.5 text-right font-medium">In / Out</th>
                      <th className="px-2 py-1.5 text-right font-medium">Cache R/W</th>
                      <th className="px-2 py-1.5 text-right font-medium">Cost</th>
                      <th className="px-2 py-1.5 text-right font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/50">
                    {records.map((r) => (
                      <tr key={r.id} className="hover:bg-accent/30">
                        <td className="whitespace-nowrap px-2 py-1.5 font-mono text-[10.5px] text-muted-foreground">
                          {r.timestamp.slice(11, 19)}
                        </td>
                        <td className="px-2 py-1.5">
                          <Badge variant="purple">{r.role}</Badge>
                        </td>
                        <td className="px-2 py-1.5">
                          <div className="font-medium text-foreground">{r.apiKeyLabel}</div>
                          <div className="text-[10px] text-muted-foreground">{r.providerId}</div>
                        </td>
                        <td className="px-2 py-1.5 font-mono text-[10.5px] text-foreground/90">{r.model}</td>
                        <td className="px-2 py-1.5 text-right tabular-nums">
                          {r.tokensIn.toLocaleString()} / {r.tokensOut.toLocaleString()}
                        </td>
                        <td className="px-2 py-1.5 text-right tabular-nums text-muted-foreground">
                          {r.cacheReadTokens.toLocaleString()} / {r.cacheWriteTokens.toLocaleString()}
                        </td>
                        <td className="px-2 py-1.5 text-right font-medium tabular-nums text-emerald-400">
                          ${r.estimatedCostUsd.toFixed(5)}
                        </td>
                        <td className="px-2 py-1.5 text-right">
                          <Badge
                            variant={
                              r.status === 'ok'
                                ? 'success'
                                : r.status === 'blocked_threshold'
                                  ? 'warning'
                                  : 'destructive'
                            }
                            title={r.errorMessage}
                          >
                            {r.status === 'ok' ? `${r.latencyMs}ms` : r.status}
                          </Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>
      </TabsContent>
    </Tabs>
  );
};
