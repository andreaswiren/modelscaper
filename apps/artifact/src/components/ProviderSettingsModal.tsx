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
  Trash2,
  X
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

  if (!open) return null;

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

  return (
    <div className="ms-modal-backdrop" role="dialog" aria-modal="true" aria-label="External Providers & Settings">
      <div className="ms-modal">
        <div className="ms-modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Plug size={18} color="#38bdf8" />
            <div>
              <div style={{ fontWeight: 700, fontSize: 15 }}>Settings & External Asset Providers</div>
              <div style={{ fontSize: 11.5, color: '#94a3b8' }}>
                Extensible adapter architecture for Tripo3D, Meshy.ai, ElevenLabs.io, Higgsfield, and custom REST providers
              </div>
            </div>
          </div>
          <button className="ms-btn ms-btn-sm" onClick={onClose} aria-label="Close Settings">
            <X size={15} /> Close
          </button>
        </div>

        <div className="ms-tabs" style={{ padding: '8px 18px' }}>
          <button className={`ms-tab ${section === 'providers' ? 'active' : ''}`} onClick={() => setSection('providers')}>
            <Plug size={13} /> 3D &amp; Audio Providers ({providers.length})
          </button>
          {llmProviders && onChangeLlmProviders && thresholdPolicy && onChangeThresholdPolicy && (
            <button className={`ms-tab ${section === 'ai_llms' ? 'active' : ''}`} onClick={() => setSection('ai_llms')}>
              <Bot size={13} /> AI LLMs &amp; Token Ledger ({llmProviders.length})
            </button>
          )}
          <button className={`ms-tab ${section === 'add' ? 'active' : ''}`} onClick={() => setSection('add')}>
            <Plus size={13} /> Add External Provider
          </button>
          <button className={`ms-tab ${section === 'budgets' ? 'active' : ''}`} onClick={() => setSection('budgets')}>
            <Coins size={13} /> Cost Comparison &amp; Budgets
          </button>
          <button className={`ms-tab ${section === 'sdk' ? 'active' : ''}`} onClick={() => setSection('sdk')}>
            <Code2 size={13} /> Adapter Architecture
          </button>
        </div>

        <div className="ms-modal-body">
          {section === 'ai_llms' && llmProviders && onChangeLlmProviders && thresholdPolicy && onChangeThresholdPolicy && (
            <AiProvidersSettingsTab
              providers={llmProviders}
              onChangeProviders={onChangeLlmProviders}
              thresholdPolicy={thresholdPolicy}
              onChangeThresholdPolicy={onChangeThresholdPolicy}
              ledger={tokenLedger}
            />
          )}

          {section === 'providers' && (
            <div className="ms-provider-grid">
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {providers.map((p) => {
                  const ad = registry.get(p.adapterId);
                  const active = selectedProvider?.id === p.id;
                  const isNoAuth = ad?.meta.authType === 'none' || p.adapterId === 'local_procedural' || p.adapterId === 'google_gnm';
                  const hasKey = isNoAuth || Object.values(p.secrets).some((v) => v.trim().length > 0);
                  return (
                    <div
                      key={p.id}
                      onClick={() => setSelectedId(p.id)}
                      style={{
                        padding: '10px 11px',
                        borderRadius: 9,
                        border: `1px solid ${active ? '#38bdf8' : '#22304f'}`,
                        background: active ? 'rgba(56,189,248,0.1)' : '#131c31',
                        cursor: 'pointer',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 5
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                        <span style={{ fontWeight: 600, fontSize: 12.5 }}>{p.displayName}</span>
                        <span className={`ms-badge ${p.enabled ? 'green' : ''}`}>{p.enabled ? 'Enabled' : 'Off'}</span>
                      </div>
                      <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap' }}>
                        <span className="ms-badge cyan">{ad?.meta.category.replace('_', ' ') ?? 'custom'}</span>
                        <span className={`ms-badge ${hasKey ? 'green' : 'amber'}`}>
                          {isNoAuth ? 'Built-in Local (No API)' : hasKey ? 'Key Set' : 'No Key Yet'}
                        </span>
                      </div>
                    </div>
                  );
                })}
                <button className="ms-btn primary" onClick={() => setSection('add')}>
                  <Plus size={14} /> Add Another Provider
                </button>
              </div>

              {selectedProvider && selectedAdapter && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <div className="ms-section">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
                      <div>
                        <div style={{ fontSize: 15, fontWeight: 700 }}>{selectedProvider.displayName}</div>
                        <div style={{ fontSize: 12, color: '#94a3b8', marginTop: 3 }}>
                          {selectedAdapter.meta.description}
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
                        {selectedProvider.adapterId !== 'local_procedural' && selectedProvider.adapterId !== 'google_gnm' && (
                          <button
                            className="ms-btn ms-btn-sm danger"
                            onClick={() => handleDeleteProvider(selectedProvider.id)}
                            title="Remove provider"
                          >
                            <Trash2 size={13} />
                          </button>
                        )}
                      </div>
                    </div>

                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginTop: 4 }}>
                      {selectedAdapter.capabilities(selectedProvider).map((cap) => (
                        <span key={cap} className="ms-badge purple">
                          {cap}
                        </span>
                      ))}
                    </div>

                    {selectedAdapter.meta.expirationWarning && (
                      <div
                        style={{
                          padding: '7px 9px',
                          borderRadius: 7,
                          background: 'rgba(245, 158, 11, 0.12)',
                          border: '1px solid rgba(245, 158, 11, 0.35)',
                          color: '#fcd34d',
                          fontSize: 11.5
                        }}
                      >
                        {selectedAdapter.meta.expirationWarning}
                      </div>
                    )}
                  </div>

                  <div className="ms-section">
                    <div className="ms-section-title">
                      <span>Adapter Configuration ({selectedAdapter.meta.adapterId})</span>
                      {selectedAdapter.meta.docsUrl.startsWith('http') && (
                        <a
                          href={selectedAdapter.meta.docsUrl}
                          target="_blank"
                          rel="noreferrer"
                          style={{ color: '#38bdf8', textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 4 }}
                        >
                          API Docs <ExternalLink size={11} />
                        </a>
                      )}
                    </div>

                    <div className="ms-grid-2">
                      <div className="ms-field">
                        <label>Display Name</label>
                        <input
                          className="ms-input"
                          value={selectedProvider.displayName}
                          onChange={(e) =>
                            updateProvider(selectedProvider.id, (prev) => ({ ...prev, displayName: e.target.value }))
                          }
                        />
                      </div>
                      <div className="ms-field">
                        <label>Base URL</label>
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
                      {selectedAdapter.meta.configFields.map((field) => {
                        const isSecret = field.type === 'secret';
                        const rawVal = isSecret
                          ? selectedProvider.secrets[field.key] ?? ''
                          : selectedProvider.settings[field.key] ?? field.defaultValue ?? '';
                        const visible = showSecrets[`${selectedProvider.id}_${field.key}`];

                        return (
                          <div key={field.key} className="ms-field">
                            <label>
                              <span>
                                {field.label} {field.required ? '*' : ''}
                              </span>
                            </label>
                            {field.type === 'select' && field.options ? (
                              <select
                                className="ms-select"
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
                              </select>
                            ) : field.type === 'boolean' ? (
                              <label style={{ display: 'flex', alignItems: 'center', gap: 8, color: '#e2e8f0', cursor: 'pointer' }}>
                                <input
                                  type="checkbox"
                                  checked={Boolean(rawVal)}
                                  onChange={(e) =>
                                    updateProvider(selectedProvider.id, (prev) => ({
                                      ...prev,
                                      settings: { ...prev.settings, [field.key]: e.target.checked }
                                    }))
                                  }
                                />
                                <span>{Boolean(rawVal) ? 'Enabled' : 'Disabled'}</span>
                              </label>
                            ) : isSecret ? (
                              <div style={{ display: 'flex', gap: 5 }}>
                                <input
                                  className="ms-input"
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
                                <button
                                  type="button"
                                  className="ms-btn ms-btn-sm"
                                  onClick={() =>
                                    setShowSecrets((prev) => ({
                                      ...prev,
                                      [`${selectedProvider.id}_${field.key}`]: !visible
                                    }))
                                  }
                                  title="Toggle visibility"
                                >
                                  {visible ? <EyeOff size={13} /> : <Eye size={13} />}
                                </button>
                              </div>
                            ) : (
                              <input
                                className="ms-input"
                                type={field.type === 'number' ? 'number' : 'text'}
                                step="any"
                                placeholder={field.placeholder}
                                value={String(rawVal)}
                                onChange={(e) =>
                                  updateProvider(selectedProvider.id, (prev) => ({
                                    ...prev,
                                    settings: {
                                      ...prev.settings,
                                      [field.key]: field.type === 'number' ? Number(e.target.value) : e.target.value
                                    }
                                  }))
                                }
                              />
                            )}
                            {field.helpText && <span style={{ fontSize: 10.5, color: '#64748b' }}>{field.helpText}</span>}
                          </div>
                        );
                      })}

                      <div className="ms-field">
                        <label>Your Cost per Credit (USD)</label>
                        <input
                          className="ms-input"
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
                        <span style={{ fontSize: 10.5, color: '#64748b' }}>
                          Used for pre-job cost estimates & budget guardrails.
                        </span>
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 6 }}>
                      <span style={{ fontSize: 11, color: '#94a3b8' }}>
                        Browser mode: keys stay local to this browser and are stripped from project backups. Server mode encrypts keys on Postgres.
                      </span>
                      <button className="ms-btn primary" onClick={() => handleTestConnection(selectedProvider)}>
                        <CheckCircle2 size={14} /> Validate & Test Adapter
                      </button>
                    </div>

                    {testResults[selectedProvider.id] && (
                      <div
                        style={{
                          padding: '8px 10px',
                          borderRadius: 7,
                          fontSize: 12,
                          background: testResults[selectedProvider.id].ok
                            ? 'rgba(16, 185, 129, 0.14)'
                            : 'rgba(239, 68, 68, 0.14)',
                          border: `1px solid ${testResults[selectedProvider.id].ok ? 'rgba(16,185,129,0.4)' : 'rgba(239,68,68,0.45)'}`,
                          color: testResults[selectedProvider.id].ok ? '#6ee7b7' : '#fca5a5'
                        }}
                      >
                        {testResults[selectedProvider.id].message}
                      </div>
                    )}
                  </div>

                  {selectedAdapter.meta.priceTable.length > 0 && (
                    <div className="ms-section">
                      <div className="ms-section-title">
                        <span>Reference Price Table (Updated {selectedAdapter.meta.priceTableUpdatedAt})</span>
                      </div>
                      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 11.5 }}>
                        <thead>
                          <tr style={{ color: '#94a3b8', textAlign: 'left', borderBottom: '1px solid #22304f' }}>
                            <th style={{ padding: '4px 6px' }}>Operation</th>
                            <th style={{ padding: '4px 6px' }}>Credits</th>
                            <th style={{ padding: '4px 6px' }}>Est. USD</th>
                            <th style={{ padding: '4px 6px' }}>Notes</th>
                          </tr>
                        </thead>
                        <tbody>
                          {selectedAdapter.meta.priceTable.map((row, idx) => (
                            <tr key={idx} style={{ borderBottom: '1px solid rgba(34,48,79,0.5)' }}>
                              <td style={{ padding: '5px 6px', fontWeight: 500 }}>{row.label}</td>
                              <td style={{ padding: '5px 6px' }}>
                                {row.credits} / {row.unit}
                              </td>
                              <td style={{ padding: '5px 6px', color: '#7dd3fc' }}>
                                ${(row.credits * selectedProvider.costPerCreditUsd).toFixed(4)}
                              </td>
                              <td style={{ padding: '5px 6px', color: '#94a3b8' }}>{row.notes ?? '—'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {section === 'add' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="ms-section">
                <div className="ms-section-title">1. Choose Built-in Adapter or Custom External Provider</div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                  {registry.listMeta().map((m) => (
                    <button
                      key={m.adapterId}
                      className={`ms-btn ${newAdapterId === m.adapterId ? 'active' : ''}`}
                      onClick={() => handleSelectBuiltInTemplate(m.adapterId)}
                    >
                      {m.name}
                    </button>
                  ))}
                </div>

                {newAdapterId === 'custom_rest' && (
                  <div style={{ marginTop: 6 }}>
                    <div style={{ fontSize: 11, color: '#94a3b8', marginBottom: 6 }}>
                      Quick-fill Custom Provider Presets:
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      {QUICK_CUSTOM_TEMPLATES.map((tpl) => (
                        <button
                          key={tpl.label}
                          className="ms-btn ms-btn-sm"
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
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <div className="ms-section">
                <div className="ms-section-title">2. Connection & Credentials</div>
                <div className="ms-grid-2">
                  <div className="ms-field">
                    <label>Provider Display Name *</label>
                    <input className="ms-input" value={newName} onChange={(e) => setNewName(e.target.value)} />
                  </div>
                  <div className="ms-field">
                    <label>Base URL *</label>
                    <input className="ms-input" value={newBaseUrl} onChange={(e) => setNewBaseUrl(e.target.value)} />
                  </div>
                  <div className="ms-field">
                    <label>API Key / Secret</label>
                    <input
                      className="ms-input"
                      type="password"
                      placeholder="Optional now — can be added later"
                      value={newApiKey}
                      onChange={(e) => setNewApiKey(e.target.value)}
                    />
                  </div>
                  <div className="ms-field">
                    <label>Cost per Credit (USD)</label>
                    <input
                      className="ms-input"
                      type="number"
                      step="0.0001"
                      value={newCostPerCredit}
                      onChange={(e) => setNewCostPerCredit(Number(e.target.value))}
                    />
                  </div>
                </div>

                {newAdapterId === 'custom_rest' && (
                  <>
                    <div className="ms-grid-2">
                      <div className="ms-field">
                        <label>Submit Endpoint Path</label>
                        <input className="ms-input" value={newSubmitPath} onChange={(e) => setNewSubmitPath(e.target.value)} />
                      </div>
                      <div className="ms-field">
                        <label>Status Endpoint Path</label>
                        <input className="ms-input" value={newStatusPath} onChange={(e) => setNewStatusPath(e.target.value)} />
                      </div>
                      <div className="ms-field">
                        <label>Auth Header</label>
                        <input className="ms-input" value={newAuthHeader} onChange={(e) => setNewAuthHeader(e.target.value)} />
                      </div>
                      <div className="ms-field">
                        <label>Auth Value Prefix</label>
                        <input className="ms-input" value={newAuthPrefix} onChange={(e) => setNewAuthPrefix(e.target.value)} />
                      </div>
                    </div>

                    <div className="ms-field">
                      <label>Supported Capabilities</label>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                        {ALL_CAPABILITIES.map((cap) => {
                          const has = newCaps.includes(cap);
                          return (
                            <button
                              key={cap}
                              type="button"
                              className={`ms-btn ms-btn-sm ${has ? 'active' : ''}`}
                              onClick={() =>
                                setNewCaps(has ? newCaps.filter((c) => c !== cap) : [...newCaps, cap])
                              }
                            >
                              {cap}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </>
                )}

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 6 }}>
                  <button className="ms-btn" onClick={() => setSection('providers')}>
                    Cancel
                  </button>
                  <button className="ms-btn primary" onClick={handleAddProvider}>
                    <Plus size={14} /> Save Provider Instance
                  </button>
                </div>
              </div>
            </div>
          )}

          {section === 'budgets' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="ms-section">
                <div className="ms-section-title">
                  <span>Spending Limits & Approval Safety</span>
                  <button
                    className={`ms-btn ms-btn-sm ${budgetPolicy.emergencyStopActive ? 'danger' : ''}`}
                    onClick={() =>
                      onChangeBudgetPolicy({
                        ...budgetPolicy,
                        emergencyStopActive: !budgetPolicy.emergencyStopActive
                      })
                    }
                  >
                    <ShieldAlert size={13} />
                    {budgetPolicy.emergencyStopActive ? 'EMERGENCY STOP ACTIVE' : 'Emergency Stop All Paid Jobs'}
                  </button>
                </div>
                <div className="ms-grid-3">
                  <div className="ms-field">
                    <label>Workspace Currency</label>
                    <select
                      className="ms-select"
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
                    </select>
                  </div>
                  <div className="ms-field">
                    <label>Max Per Job (USD)</label>
                    <input
                      className="ms-input"
                      type="number"
                      step="0.25"
                      value={budgetPolicy.maxPerJobUsd}
                      onChange={(e) =>
                        onChangeBudgetPolicy({ ...budgetPolicy, maxPerJobUsd: Number(e.target.value) })
                      }
                    />
                  </div>
                  <div className="ms-field">
                    <label>Daily / Monthly Limit (USD)</label>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <input
                        className="ms-input"
                        type="number"
                        value={budgetPolicy.maxDailyUsd}
                        onChange={(e) =>
                          onChangeBudgetPolicy({ ...budgetPolicy, maxDailyUsd: Number(e.target.value) })
                        }
                      />
                      <input
                        className="ms-input"
                        type="number"
                        value={budgetPolicy.maxMonthlyUsd}
                        onChange={(e) =>
                          onChangeBudgetPolicy({ ...budgetPolicy, maxMonthlyUsd: Number(e.target.value) })
                        }
                      />
                    </div>
                  </div>
                </div>
              </div>

              <div className="ms-section">
                <div className="ms-section-title">
                  <span>Side-by-Side Cost Comparison (Sample Price Table)</span>
                  <select
                    className="ms-select"
                    style={{ width: 200 }}
                    value={compareOp}
                    onChange={(e) => setCompareOp(e.target.value as ProviderCapability)}
                  >
                    <option value="text_to_3d">Text to 3D Model</option>
                    <option value="rig">Auto Rigging</option>
                    <option value="text_to_speech">Text to Speech (EN/SV)</option>
                    <option value="sound_effects">Game Sound Effects</option>
                    <option value="concept_image">Concept Image / Turnaround</option>
                  </select>
                </div>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                  <thead>
                    <tr style={{ color: '#94a3b8', textAlign: 'left', borderBottom: '1px solid #22304f' }}>
                      <th style={{ padding: '6px' }}>Provider</th>
                      <th style={{ padding: '6px' }}>Credits</th>
                      <th style={{ padding: '6px' }}>Est. Cost ({budgetPolicy.currency})</th>
                      <th style={{ padding: '6px' }}>Est. Time</th>
                      <th style={{ padding: '6px' }}>Approval Gate</th>
                    </tr>
                  </thead>
                  <tbody>
                    {comparisons.map((c) => (
                      <tr key={c.providerInstanceId} style={{ borderBottom: '1px solid rgba(34,48,79,0.5)' }}>
                        <td style={{ padding: '7px 6px', fontWeight: 600 }}>{c.providerName}</td>
                        <td style={{ padding: '7px 6px' }}>{c.credits}</td>
                        <td style={{ padding: '7px 6px', color: c.estimatedUsd === 0 ? '#6ee7b7' : '#fcd34d' }}>
                          {c.estimatedUsd === 0
                            ? 'FREE (0.00)'
                            : `${c.estimatedInCurrency.toFixed(3)} ${c.currency}`}
                        </td>
                        <td style={{ padding: '7px 6px' }}>~{c.estimatedSeconds}s</td>
                        <td style={{ padding: '7px 6px' }}>
                          <span className={`ms-badge ${c.requiresManualApproval ? 'amber' : 'green'}`}>
                            {c.requiresManualApproval ? 'Manual Approval Required' : 'Auto (Free Local)'}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {section === 'sdk' && (
            <div className="ms-section">
              <div className="ms-section-title">Extensible Provider Adapter Architecture (packages/providers)</div>
              <p style={{ margin: 0, color: '#cbd5e1', lineHeight: 1.5 }}>
                Every external generator implements the uniform <code>AssetProviderAdapter</code> contract and registers into{' '}
                <code>ProviderRegistry</code>. Adding a new native provider requires zero UI changes—its configuration fields,
                price table, capabilities, and budget guardrails appear automatically in this Settings menu.
              </p>
              <pre
                style={{
                  margin: 0,
                  padding: 12,
                  borderRadius: 8,
                  background: '#070a12',
                  border: '1px solid #22304f',
                  overflowX: 'auto',
                  fontSize: 11.5,
                  color: '#7dd3fc'
                }}
              >{`import { ProviderRegistry, type AssetProviderAdapter } from '@modelscaper/providers';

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
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
