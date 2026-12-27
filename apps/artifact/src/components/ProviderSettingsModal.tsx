import React, { useEffect, useMemo, useState } from 'react';
import {
  Bot,
  CheckCircle2,
  Code2,
  Coins,
  ExternalLink,
  Eye,
  EyeOff,
  Plus,
  Plug,
  ShieldAlert,
  Trash2
} from 'lucide-react';
import {
  compareProvidersForOperation,
  type BudgetPolicy,
  type ProviderCapability,
  type ProviderConnectionTestResult,
  type ProviderInstanceConfig,
  type ProviderRegistry
} from '@modelscaper/providers';
import {
  type LlmProviderKeyConfig,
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
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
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
import { AiProvidersSettingsTab } from './AiProvidersSettingsTab';

interface ProviderSettingsModalProps {
  open: boolean;
  onClose: () => void;
  initialSection?: 'providers' | 'ai_llms' | 'add' | 'budgets' | 'sdk';
  registry: ProviderRegistry;
  providers: ProviderInstanceConfig[];
  onChangeProviders: (next: ProviderInstanceConfig[]) => void;
  budgetPolicy: BudgetPolicy;
  onChangeBudgetPolicy: (next: BudgetPolicy) => void;
  llmProviders?: LlmProviderKeyConfig[];
  onChangeLlmProviders?: (next: LlmProviderKeyConfig[]) => void;
  thresholdPolicy?: ThresholdPolicy;
  onChangeThresholdPolicy?: (next: ThresholdPolicy) => void;
  tokenLedger?: TokenUsageLedger;
}

const QUICK_CUSTOM_TEMPLATES = [
  {
    label: 'Hyper3D Rodin (3D)',
    displayName: 'Hyper3D Rodin',
    baseUrl: 'https://hyperhuman.deemos.com/api/v2',
    submitPath: '/rodin',
    statusPath: '/status/{id}',
    authHeader: 'Authorization',
    authPrefix: 'Bearer ',
    capabilities: ['text_to_3d', 'image_to_3d', 'texture'] as ProviderCapability[],
    costPerCreditUsd: 0.02
  },
  {
    label: 'Cartesia Sonic (TTS)',
    displayName: 'Cartesia Sonic TTS',
    baseUrl: 'https://api.cartesia.ai',
    submitPath: '/tts/bytes',
    statusPath: '/tts/{id}',
    authHeader: 'X-API-Key',
    authPrefix: '',
    capabilities: ['text_to_speech'] as ProviderCapability[],
    costPerCreditUsd: 0.00015
  },
  {
    label: 'Stability 3D / Image',
    displayName: 'Stability AI',
    baseUrl: 'https://api.stability.ai/v2beta',
    submitPath: '/3d/stable-fast-3d',
    statusPath: '/results/{id}',
    authHeader: 'Authorization',
    authPrefix: 'Bearer ',
    capabilities: ['image_to_3d', 'concept_image'] as ProviderCapability[],
    costPerCreditUsd: 0.01
  },
  {
    label: 'Blank Custom REST API',
    displayName: 'My Custom Provider',
    baseUrl: 'https://api.example.com/v1',
    submitPath: '/jobs',
    statusPath: '/jobs/{id}',
    authHeader: 'Authorization',
    authPrefix: 'Bearer ',
    capabilities: ['text_to_3d'] as ProviderCapability[],
    costPerCreditUsd: 0.01
  }
];

const ALL_CAPABILITIES: ProviderCapability[] = [
  'text_to_3d',
  'image_to_3d',
  'multiview_to_3d',
  'texture',
  'remesh',
  'rig',
  'text_to_motion',
  'print_repair',
  'text_to_speech',
  'sound_effects',
  'concept_image',
  'turnaround_sheet'
];

export const ProviderSettingsModal: React.FC<ProviderSettingsModalProps> = ({
  open,
  onClose,
  initialSection,
  registry,
  providers,
  onChangeProviders,
  budgetPolicy,
  onChangeBudgetPolicy,
  llmProviders,
  onChangeLlmProviders,
  thresholdPolicy,
  onChangeThresholdPolicy,
  tokenLedger
}) => {
  const [section, setSection] = useState<'providers' | 'ai_llms' | 'add' | 'budgets' | 'sdk'>(
    initialSection ?? 'providers'
  );

  useEffect(() => {
    if (open && initialSection) {
      setSection(initialSection);
    }
  }, [open, initialSection]);

  const [selectedId, setSelectedId] = useState<string>(providers[0]?.id ?? '');
  const [showSecrets, setShowSecrets] = useState<Record<string, boolean>>({});
  const [testResults, setTestResults] = useState<Record<string, ProviderConnectionTestResult>>({});
  const [compareOp, setCompareOp] = useState<ProviderCapability>('text_to_3d');

  // Add-provider form state
  const [newAdapterId, setNewAdapterId] = useState<string>('custom_rest');
  const [newName, setNewName] = useState<string>('Hyper3D Rodin');
  const [newBaseUrl, setNewBaseUrl] = useState<string>('https://hyperhuman.deemos.com/api/v2');
  const [newApiKey, setNewApiKey] = useState<string>('');
  const [newSubmitPath, setNewSubmitPath] = useState<string>('/rodin');
  const [newStatusPath, setNewStatusPath] = useState<string>('/status/{id}');
  const [newAuthHeader, setNewAuthHeader] = useState<string>('Authorization');
  const [newAuthPrefix, setNewAuthPrefix] = useState<string>('Bearer ');
  const [newCostPerCredit, setNewCostPerCredit] = useState<number>(0.02);
  const [newCaps, setNewCaps] = useState<ProviderCapability[]>(['text_to_3d', 'image_to_3d', 'texture']);

  const selectedProvider = useMemo(
    () => providers.find((p) => p.id === selectedId) ?? providers[0],
    [providers, selectedId]
  );

  const selectedAdapter = selectedProvider ? registry.get(selectedProvider.adapterId) : undefined;

  const comparisons = useMemo(
    () =>
      compareProvidersForOperation(
        registry,
        providers,
        { operation: compareOp, includeTexture: true, quality: 'standard' },
        budgetPolicy.currency
      ),
    [registry, providers, compareOp, budgetPolicy.currency]
  );

  const updateProvider = (id: string, updater: (prev: ProviderInstanceConfig) => ProviderInstanceConfig) => {
    onChangeProviders(
      providers.map((p) => (p.id === id ? { ...updater(p), updatedAt: new Date().toISOString() } : p))
    );
  };

  const handleTestConnection = async (cfg: ProviderInstanceConfig) => {
    const adapter = registry.get(cfg.adapterId);
    if (!adapter) return;
    const res = await adapter.testConnection(cfg);
    setTestResults((prev) => ({ ...prev, [cfg.id]: res }));
  };

  const handleAddProvider = () => {
    const base = registry.createDefaultInstance(newAdapterId, newName.trim() || undefined);
    const created: ProviderInstanceConfig = {
      ...base,
      enabled: true,
      baseUrl: newBaseUrl.trim() || base.baseUrl,
      costPerCreditUsd: Number(newCostPerCredit) || base.costPerCreditUsd,
      settings: {
        ...base.settings,
        ...(newAdapterId === 'custom_rest'
          ? {
              submitPath: newSubmitPath,
              statusPath: newStatusPath,
              authHeader: newAuthHeader,
              authPrefix: newAuthPrefix
            }
          : {})
      },
      secrets: newApiKey.trim() ? { apiKey: newApiKey.trim(), keySecret: newApiKey.trim() } : {},
      customCapabilities: newAdapterId === 'custom_rest' ? newCaps : undefined
    };
    onChangeProviders([...providers, created]);
    setSelectedId(created.id);
    setNewApiKey('');
    setSection('providers');
  };

  const handleSelectBuiltInTemplate = (adapterId: string) => {
    setNewAdapterId(adapterId);
    const meta = registry.get(adapterId)?.meta;
    if (meta) {
      setNewName(meta.name);
      setNewBaseUrl(meta.defaultBaseUrl);
      setNewCostPerCredit(meta.defaultCostPerCreditUsd);
      setNewCaps(meta.capabilities);
    }
  };

  const handleDeleteProvider = (id: string) => {
    const next = providers.filter((p) => p.id !== id);
    onChangeProviders(next);
    if (selectedId === id && next[0]) setSelectedId(next[0].id);
  };

  const hasAiTab = Boolean(llmProviders && onChangeLlmProviders && thresholdPolicy && onChangeThresholdPolicy);

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose();
      }}
    >
      <DialogContent
        aria-label="External Providers & Settings"
        className="max-w-4xl w-[min(940px,96vw)] max-h-[88dvh] gap-0 p-0 overflow-hidden"
      >
        <DialogHeader>
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-sky-500/30 bg-sky-500/10 text-sky-400">
              <Plug className="h-3.5 w-3.5" />
            </div>
            <div className="min-w-0">
              <DialogTitle>Settings &amp; External Asset Providers</DialogTitle>
              <DialogDescription className="truncate">
                Extensible adapter architecture for Tripo3D, Meshy.ai, ElevenLabs.io, Higgsfield, and custom REST
                providers
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <Tabs
          value={section}
          onValueChange={(val) => setSection(val as typeof section)}
          className="flex min-h-0 flex-1 flex-col overflow-hidden"
        >
          <div className="shrink-0 overflow-x-auto border-b border-border/80 bg-muted/30 px-4 py-1.5">
            <TabsList className="w-max min-w-full sm:w-auto sm:min-w-0">
              <TabsTrigger value="providers" className="flex-none px-2.5">
                <Plug className="h-3 w-3" />
                <span>3D &amp; Audio ({providers.length})</span>
              </TabsTrigger>
              {hasAiTab && llmProviders && (
                <TabsTrigger value="ai_llms" className="flex-none px-2.5">
                  <Bot className="h-3 w-3" />
                  <span>AI LLMs &amp; Ledger ({llmProviders.length})</span>
                </TabsTrigger>
              )}
              <TabsTrigger value="add" className="flex-none px-2.5">
                <Plus className="h-3 w-3" />
                <span>Add Provider</span>
              </TabsTrigger>
              <TabsTrigger value="budgets" className="flex-none px-2.5">
                <Coins className="h-3 w-3" />
                <span>Costs &amp; Budgets</span>
              </TabsTrigger>
              <TabsTrigger value="sdk" className="flex-none px-2.5">
                <Code2 className="h-3 w-3" />
                <span>Adapter SDK</span>
              </TabsTrigger>
            </TabsList>
          </div>

          <div className="flex-1 overflow-y-auto p-3 sm:p-4">
            {hasAiTab && llmProviders && onChangeLlmProviders && thresholdPolicy && onChangeThresholdPolicy && (
              <TabsContent value="ai_llms" className="mt-0">
                <AiProvidersSettingsTab
                  providers={llmProviders}
                  onChangeProviders={onChangeLlmProviders}
                  thresholdPolicy={thresholdPolicy}
                  onChangeThresholdPolicy={onChangeThresholdPolicy}
                  ledger={tokenLedger}
                />
              </TabsContent>
            )}

            <TabsContent value="providers" className="mt-0">
              <div className="grid grid-cols-1 items-start gap-3 md:grid-cols-[230px_1fr]">
                {/* Provider Sidebar List */}
                <div className="flex flex-col gap-1.5">
                  {providers.map((p) => {
                    const ad = registry.get(p.adapterId);
                    const active = selectedProvider?.id === p.id;
                    const isNoAuth =
                      ad?.meta.authType === 'none' ||
                      p.adapterId === 'local_procedural' ||
                      p.adapterId === 'google_gnm';
                    const hasKey = isNoAuth || Object.values(p.secrets).some((v) => v.trim().length > 0);
                    return (
                      <div
                        key={p.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => setSelectedId(p.id)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setSelectedId(p.id);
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
                          <span className="truncate text-xs font-semibold text-foreground">{p.displayName}</span>
                          <Badge variant={p.enabled ? 'success' : 'secondary'}>
                            {p.enabled ? 'Enabled' : 'Off'}
                          </Badge>
                        </div>
                        <div className="flex flex-wrap gap-1">
                          <Badge variant="info">{ad?.meta.category.replace('_', ' ') ?? 'custom'}</Badge>
                          <Badge variant={hasKey ? 'success' : 'warning'}>
                            {isNoAuth ? 'Built-in Local (No API)' : hasKey ? 'Key Set' : 'No Key Yet'}
                          </Badge>
                        </div>
                      </div>
                    );
                  })}

                  <Button variant="default" size="sm" className="mt-0.5 w-full" onClick={() => setSection('add')}>
                    <Plus className="h-3.5 w-3.5" /> Add Another Provider
                  </Button>
                </div>

                {/* Selected Provider Detail */}
                {selectedProvider && selectedAdapter && (
                  <div className="flex flex-col gap-2.5">
                    <Card>
                      <CardContent className="gap-2 pt-2.5">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-[13.5px] font-semibold text-foreground">
                              {selectedProvider.displayName}
                            </div>
                            <p className="mt-0.5 text-[11.5px] leading-snug text-muted-foreground">
                              {selectedAdapter.meta.description}
                            </p>
                          </div>
                          <div className="flex items-center gap-2">
                            <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-muted-foreground">
                              <Switch
                                checked={selectedProvider.enabled}
                                onCheckedChange={(checked) =>
                                  updateProvider(selectedProvider.id, (prev) => ({ ...prev, enabled: checked }))
                                }
                                aria-label={`Enable ${selectedProvider.displayName}`}
                              />
                              <span className={selectedProvider.enabled ? 'font-medium text-emerald-400' : ''}>
                                {selectedProvider.enabled ? 'Enabled' : 'Disabled'}
                              </span>
                            </label>
                            {selectedProvider.adapterId !== 'local_procedural' &&
                              selectedProvider.adapterId !== 'google_gnm' && (
                                <Button
                                  variant="destructive"
                                  size="iconXs"
                                  onClick={() => handleDeleteProvider(selectedProvider.id)}
                                  title="Remove provider"
                                  aria-label="Remove provider"
                                >
                                  <Trash2 className="h-3 w-3" />
                                </Button>
                              )}
                          </div>
                        </div>

                        <div className="flex flex-wrap gap-1">
                          {selectedAdapter.capabilities(selectedProvider).map((cap) => (
                            <Badge key={cap} variant="purple">
                              {cap}
                            </Badge>
                          ))}
                        </div>

                        {selectedAdapter.meta.expirationWarning && (
                          <div className="rounded-md border border-amber-500/35 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-300">
                            {selectedAdapter.meta.expirationWarning}
                          </div>
                        )}
                      </CardContent>
                    </Card>

                    <Card>
                      <CardHeader>
                        <CardTitle>
                          <span>Adapter Configuration ({selectedAdapter.meta.adapterId})</span>
                          {selectedAdapter.meta.docsUrl.startsWith('http') && (
                            <a
                              href={selectedAdapter.meta.docsUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 text-[11px] font-medium normal-case tracking-normal text-sky-400 hover:underline"
                            >
                              API Docs <ExternalLink className="h-3 w-3" />
                            </a>
                          )}
                        </CardTitle>
                      </CardHeader>

                      <CardContent className="gap-2.5">
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          <div className="flex flex-col gap-1">
                            <Label>Display Name</Label>
                            <Input
                              value={selectedProvider.displayName}
                              onChange={(e) =>
                                updateProvider(selectedProvider.id, (prev) => ({
                                  ...prev,
                                  displayName: e.target.value
                                }))
                              }
                            />
                          </div>
                          <div className="flex flex-col gap-1">
                            <Label>Base URL</Label>
                            <Input
                              value={selectedProvider.baseUrl}
                              onChange={(e) =>
                                updateProvider(selectedProvider.id, (prev) => ({ ...prev, baseUrl: e.target.value }))
                              }
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          {selectedAdapter.meta.configFields.map((field) => {
                            const isSecret = field.type === 'secret';
                            const rawVal = isSecret
                              ? selectedProvider.secrets[field.key] ?? ''
                              : selectedProvider.settings[field.key] ?? field.defaultValue ?? '';
                            const visible = showSecrets[`${selectedProvider.id}_${field.key}`];

                            return (
                              <div key={field.key} className="flex flex-col gap-1">
                                <Label>
                                  {field.label} {field.required ? '*' : ''}
                                </Label>
                                {field.type === 'select' && field.options ? (
                                  <NativeSelect
                                    value={String(rawVal)}
                                    onChange={(e) =>
                                      updateProvider(selectedProvider.id, (prev) => ({
                                        ...prev,
                                        settings: { ...prev.settings, [field.key]: e.target.value }
                                      }))
                                    }
                                  >
                                    {field.options.map((o) => (
                                      <option key={o.value} value={o.value}>
                                        {o.label}
                                      </option>
                                    ))}
                                  </NativeSelect>
                                ) : field.type === 'boolean' ? (
                                  <label className="flex h-7 cursor-pointer items-center gap-2 text-xs text-foreground">
                                    <Switch
                                      checked={Boolean(rawVal)}
                                      onCheckedChange={(checked) =>
                                        updateProvider(selectedProvider.id, (prev) => ({
                                          ...prev,
                                          settings: { ...prev.settings, [field.key]: checked }
                                        }))
                                      }
                                    />
                                    <span>{Boolean(rawVal) ? 'Enabled' : 'Disabled'}</span>
                                  </label>
                                ) : isSecret ? (
                                  <div className="flex items-center gap-1">
                                    <Input
                                      type={visible ? 'text' : 'password'}
                                      placeholder={field.placeholder}
                                      value={String(rawVal)}
                                      onChange={(e) =>
                                        updateProvider(selectedProvider.id, (prev) => ({
                                          ...prev,
                                          secrets: { ...prev.secrets, [field.key]: e.target.value }
                                        }))
                                      }
                                    />
                                    <Button
                                      type="button"
                                      variant="outline"
                                      size="icon"
                                      className="shrink-0"
                                      onClick={() =>
                                        setShowSecrets((prev) => ({
                                          ...prev,
                                          [`${selectedProvider.id}_${field.key}`]: !visible
                                        }))
                                      }
                                      title="Toggle visibility"
                                      aria-label="Toggle visibility"
                                    >
                                      {visible ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                                    </Button>
                                  </div>
                                ) : (
                                  <Input
                                    type={field.type === 'number' ? 'number' : 'text'}
                                    step="any"
                                    placeholder={field.placeholder}
                                    value={String(rawVal)}
                                    onChange={(e) =>
                                      updateProvider(selectedProvider.id, (prev) => ({
                                        ...prev,
                                        settings: {
                                          ...prev.settings,
                                          [field.key]:
                                            field.type === 'number' ? Number(e.target.value) : e.target.value
                                        }
                                      }))
                                    }
                                  />
                                )}
                                {field.helpText && (
                                  <span className="text-[10.5px] leading-tight text-muted-foreground">
                                    {field.helpText}
                                  </span>
                                )}
                              </div>
                            );
                          })}

                          <div className="flex flex-col gap-1">
                            <Label>Your Cost per Credit (USD)</Label>
                            <Input
                              type="number"
                              step="0.0001"
                              value={selectedProvider.costPerCreditUsd}
                              onChange={(e) =>
                                updateProvider(selectedProvider.id, (prev) => ({
                                  ...prev,
                                  costPerCreditUsd: Number(e.target.value)
                                }))
                              }
                            />
                            <span className="text-[10.5px] leading-tight text-muted-foreground">
                              Used for pre-job cost estimates &amp; budget guardrails.
                            </span>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                          <span className="text-[10.5px] text-muted-foreground">
                            Browser mode: keys stay local to this browser and are stripped from project backups. Server
                            mode encrypts keys on Postgres.
                          </span>
                          <Button variant="default" size="sm" onClick={() => handleTestConnection(selectedProvider)}>
                            <CheckCircle2 className="h-3.5 w-3.5" /> Validate &amp; Test Adapter
                          </Button>
                        </div>

                        {testResults[selectedProvider.id] && (
                          <div
                            className={cn(
                              'rounded-md border px-2.5 py-2 text-xs',
                              testResults[selectedProvider.id].ok
                                ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
                                : 'border-red-500/40 bg-red-500/10 text-red-300'
                            )}
                          >
                            {testResults[selectedProvider.id].message}
                          </div>
                        )}
                      </CardContent>
                    </Card>

                    {selectedAdapter.meta.priceTable.length > 0 && (
                      <Card>
                        <CardHeader>
                          <CardTitle>
                            <span>Reference Price Table (Updated {selectedAdapter.meta.priceTableUpdatedAt})</span>
                          </CardTitle>
                        </CardHeader>
                        <CardContent>
                          <div className="overflow-x-auto rounded-md border border-border/70">
                            <table className="w-full border-collapse text-[11px]">
                              <thead>
                                <tr className="border-b border-border/80 bg-muted/50 text-left text-muted-foreground">
                                  <th className="px-2 py-1.5 font-medium">Operation</th>
                                  <th className="px-2 py-1.5 font-medium">Credits</th>
                                  <th className="px-2 py-1.5 font-medium">Est. USD</th>
                                  <th className="px-2 py-1.5 font-medium">Notes</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-border/50">
                                {selectedAdapter.meta.priceTable.map((row, idx) => (
                                  <tr key={idx} className="hover:bg-accent/30">
                                    <td className="px-2 py-1.5 font-medium text-foreground">{row.label}</td>
                                    <td className="px-2 py-1.5 tabular-nums">
                                      {row.credits} / {row.unit}
                                    </td>
                                    <td className="px-2 py-1.5 font-medium tabular-nums text-sky-300">
                                      ${(row.credits * selectedProvider.costPerCreditUsd).toFixed(4)}
                                    </td>
                                    <td className="px-2 py-1.5 text-muted-foreground">{row.notes ?? '—'}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </CardContent>
                      </Card>
                    )}
                  </div>
                )}
              </div>
            </TabsContent>

            <TabsContent value="add" className="mt-0 flex flex-col gap-2.5">
              <Card>
                <CardHeader>
                  <CardTitle>1. Choose Built-in Adapter or Custom External Provider</CardTitle>
                </CardHeader>
                <CardContent className="gap-2.5">
                  <div className="flex flex-wrap gap-1.5">
                    {registry.listMeta().map((m) => (
                      <Button
                        key={m.adapterId}
                        size="sm"
                        variant={newAdapterId === m.adapterId ? 'active' : 'outline'}
                        onClick={() => handleSelectBuiltInTemplate(m.adapterId)}
                      >
                        {m.name}
                      </Button>
                    ))}
                  </div>

                  {newAdapterId === 'custom_rest' && (
                    <div className="flex flex-col gap-1.5 pt-1">
                      <span className="text-[11px] text-muted-foreground">Quick-fill Custom Provider Presets:</span>
                      <div className="flex flex-wrap gap-1.5">
                        {QUICK_CUSTOM_TEMPLATES.map((tpl) => (
                          <Button
                            key={tpl.label}
                            size="xs"
                            variant="secondary"
                            onClick={() => {
                              setNewName(tpl.displayName);
                              setNewBaseUrl(tpl.baseUrl);
                              setNewSubmitPath(tpl.submitPath);
                              setNewStatusPath(tpl.statusPath);
                              setNewAuthHeader(tpl.authHeader);
                              setNewAuthPrefix(tpl.authPrefix);
                              setNewCaps(tpl.capabilities);
                              setNewCostPerCredit(tpl.costPerCreditUsd);
                            }}
                          >
                            {tpl.label}
                          </Button>
                        ))}
                      </div>
                    </div>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>2. Connection &amp; Credentials</CardTitle>
                </CardHeader>
                <CardContent className="gap-2.5">
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <div className="flex flex-col gap-1">
                      <Label>Provider Display Name *</Label>
                      <Input value={newName} onChange={(e) => setNewName(e.target.value)} />
                    </div>
                    <div className="flex flex-col gap-1">
                      <Label>Base URL *</Label>
                      <Input value={newBaseUrl} onChange={(e) => setNewBaseUrl(e.target.value)} />
                    </div>
                    <div className="flex flex-col gap-1">
                      <Label>API Key / Secret</Label>
                      <Input
                        type="password"
                        placeholder="Optional now — can be added later"
                        value={newApiKey}
                        onChange={(e) => setNewApiKey(e.target.value)}
                      />
                    </div>
                    <div className="flex flex-col gap-1">
                      <Label>Cost per Credit (USD)</Label>
                      <Input
                        type="number"
                        step="0.0001"
                        value={newCostPerCredit}
                        onChange={(e) => setNewCostPerCredit(Number(e.target.value))}
                      />
                    </div>
                  </div>

                  {newAdapterId === 'custom_rest' && (
                    <>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <div className="flex flex-col gap-1">
                          <Label>Submit Endpoint Path</Label>
                          <Input value={newSubmitPath} onChange={(e) => setNewSubmitPath(e.target.value)} />
                        </div>
                        <div className="flex flex-col gap-1">
                          <Label>Status Endpoint Path</Label>
                          <Input value={newStatusPath} onChange={(e) => setNewStatusPath(e.target.value)} />
                        </div>
                        <div className="flex flex-col gap-1">
                          <Label>Auth Header</Label>
                          <Input value={newAuthHeader} onChange={(e) => setNewAuthHeader(e.target.value)} />
                        </div>
                        <div className="flex flex-col gap-1">
                          <Label>Auth Value Prefix</Label>
                          <Input value={newAuthPrefix} onChange={(e) => setNewAuthPrefix(e.target.value)} />
                        </div>
                      </div>

                      <div className="flex flex-col gap-1.5">
                        <Label>Supported Capabilities</Label>
                        <div className="flex flex-wrap gap-1.5">
                          {ALL_CAPABILITIES.map((cap) => {
                            const has = newCaps.includes(cap);
                            return (
                              <Button
                                key={cap}
                                type="button"
                                size="xs"
                                variant={has ? 'active' : 'outline'}
                                onClick={() =>
                                  setNewCaps(has ? newCaps.filter((c) => c !== cap) : [...newCaps, cap])
                                }
                              >
                                {cap}
                              </Button>
                            );
                          })}
                        </div>
                      </div>
                    </>
                  )}

                  <div className="flex justify-end gap-2 pt-1">
                    <Button variant="outline" size="sm" onClick={() => setSection('providers')}>
                      Cancel
                    </Button>
                    <Button variant="default" size="sm" onClick={handleAddProvider}>
                      <Plus className="h-3.5 w-3.5" /> Save Provider Instance
                    </Button>
                  </div>
                </CardContent>
              </Card>
            </TabsContent>

            <TabsContent value="budgets" className="mt-0 flex flex-col gap-2.5">
              <Card>
                <CardHeader>
                  <CardTitle className="flex-wrap gap-2">
                    <span>Spending Limits &amp; Approval Safety</span>
                    <Button
                      size="xs"
                      variant={budgetPolicy.emergencyStopActive ? 'destructive' : 'outline'}
                      onClick={() =>
                        onChangeBudgetPolicy({
                          ...budgetPolicy,
                          emergencyStopActive: !budgetPolicy.emergencyStopActive
                        })
                      }
                    >
                      <ShieldAlert className="h-3 w-3" />
                      {budgetPolicy.emergencyStopActive ? 'EMERGENCY STOP ACTIVE' : 'Emergency Stop All Paid Jobs'}
                    </Button>
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    <div className="flex flex-col gap-1">
                      <Label>Workspace Currency</Label>
                      <NativeSelect
                        value={budgetPolicy.currency}
                        onChange={(e) =>
                          onChangeBudgetPolicy({
                            ...budgetPolicy,
                            currency: e.target.value as 'USD' | 'EUR' | 'SEK'
                          })
                        }
                      >
                        <option value="EUR">EUR (€)</option>
                        <option value="USD">USD ($)</option>
                        <option value="SEK">SEK (kr)</option>
                      </NativeSelect>
                    </div>
                    <div className="flex flex-col gap-1">
                      <Label>Max Per Job (USD)</Label>
                      <Input
                        type="number"
                        step="0.25"
                        value={budgetPolicy.maxPerJobUsd}
                        onChange={(e) =>
                          onChangeBudgetPolicy({ ...budgetPolicy, maxPerJobUsd: Number(e.target.value) })
                        }
                      />
                    </div>
                    <div className="flex flex-col gap-1">
                      <Label>Daily / Monthly Limit (USD)</Label>
                      <div className="flex items-center gap-1.5">
                        <Input
                          type="number"
                          value={budgetPolicy.maxDailyUsd}
                          onChange={(e) =>
                            onChangeBudgetPolicy({ ...budgetPolicy, maxDailyUsd: Number(e.target.value) })
                          }
                        />
                        <Input
                          type="number"
                          value={budgetPolicy.maxMonthlyUsd}
                          onChange={(e) =>
                            onChangeBudgetPolicy({ ...budgetPolicy, maxMonthlyUsd: Number(e.target.value) })
                          }
                        />
                      </div>
                    </div>
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle className="flex-wrap gap-2">
                    <span>Side-by-Side Cost Comparison (Sample Price Table)</span>
                    <NativeSelect
                      className="h-6 w-48 px-2 py-0 text-[11px]"
                      value={compareOp}
                      onChange={(e) => setCompareOp(e.target.value as ProviderCapability)}
                    >
                      <option value="text_to_3d">Text to 3D Model</option>
                      <option value="rig">Auto Rigging</option>
                      <option value="text_to_speech">Text to Speech (EN/SV)</option>
                      <option value="sound_effects">Game Sound Effects</option>
                      <option value="concept_image">Concept Image / Turnaround</option>
                    </NativeSelect>
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <div className="overflow-x-auto rounded-md border border-border/70">
                    <table className="w-full border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-border/80 bg-muted/50 text-left text-[11px] text-muted-foreground">
                          <th className="px-2.5 py-1.5 font-medium">Provider</th>
                          <th className="px-2.5 py-1.5 font-medium">Credits</th>
                          <th className="px-2.5 py-1.5 font-medium">Est. Cost ({budgetPolicy.currency})</th>
                          <th className="px-2.5 py-1.5 font-medium">Est. Time</th>
                          <th className="px-2.5 py-1.5 font-medium">Approval Gate</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border/50">
                        {comparisons.map((c) => (
                          <tr key={c.providerInstanceId} className="hover:bg-accent/30">
                            <td className="px-2.5 py-1.5 font-semibold text-foreground">{c.providerName}</td>
                            <td className="px-2.5 py-1.5 tabular-nums">{c.credits}</td>
                            <td
                              className={cn(
                                'px-2.5 py-1.5 font-medium tabular-nums',
                                c.estimatedUsd === 0 ? 'text-emerald-400' : 'text-amber-300'
                              )}
                            >
                              {c.estimatedUsd === 0
                                ? 'FREE (0.00)'
                                : `${c.estimatedInCurrency.toFixed(3)} ${c.currency}`}
                            </td>
                            <td className="px-2.5 py-1.5 tabular-nums text-muted-foreground">~{c.estimatedSeconds}s</td>
                            <td className="px-2.5 py-1.5">
                              <Badge variant={c.requiresManualApproval ? 'warning' : 'success'}>
                                {c.requiresManualApproval ? 'Manual Approval Required' : 'Auto (Free Local)'}
                              </Badge>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </CardContent>
              </Card>
            </TabsContent>

            <TabsContent value="sdk" className="mt-0">
              <Card>
                <CardHeader>
                  <CardTitle>Extensible Provider Adapter Architecture (packages/providers)</CardTitle>
                </CardHeader>
                <CardContent className="gap-2.5">
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    Every external generator implements the uniform{' '}
                    <code className="rounded bg-muted px-1 py-0.5 font-mono text-[11px] text-foreground">
                      AssetProviderAdapter
                    </code>{' '}
                    contract and registers into{' '}
                    <code className="rounded bg-muted px-1 py-0.5 font-mono text-[11px] text-foreground">
                      ProviderRegistry
                    </code>
                    . Adding a new native provider requires zero UI changes—its configuration fields, price table,
                    capabilities, and budget guardrails appear automatically in this Settings menu.
                  </p>
                  <pre className="m-0 overflow-x-auto rounded-md border border-border/80 bg-zinc-950 p-3 font-mono text-[11px] leading-relaxed text-sky-300">{`import { ProviderRegistry, type AssetProviderAdapter } from '@modelscaper/providers';

export class MyNewProviderAdapter implements AssetProviderAdapter {
  readonly meta = {
    adapterId: 'my_provider',
    name: 'My 3D / Audio Provider',
    category: '3d_generation',
    authType: 'bearer',
    capabilities: ['text_to_3d', 'texture', 'rig'],
    configFields: [{ key: 'apiKey', label: 'API Key', type: 'secret', required: true }],
    priceTable: [{ operation: 'text_to_3d', label: 'Model', credits: 15, unit: 'model' }],
    /* ... */
  };
  capabilities(cfg) { return this.meta.capabilities; }
  validateConfig(cfg) { /* validate keys & URL */ }
  testConnection(cfg) { /* ping / validate */ }
  estimate(cfg, req, currency) { /* compute credit & currency breakdown */ }
  submit(cfg, req) { /* enforces req.approvalToken before paid call */ }
  status(cfg, handle) { /* poll task progress & creditsConsumed */ }
  cancel(cfg, handle) { /* cancel external task */ }
  download(cfg, status) { /* fetch result into ModelScaper storage */ }
}

// Register at startup:
registry.register(new MyNewProviderAdapter());`}</pre>
                </CardContent>
              </Card>
            </TabsContent>
          </div>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
};
