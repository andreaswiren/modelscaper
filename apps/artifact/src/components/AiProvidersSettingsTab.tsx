import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  BookOpen,
  CheckCircle2,
  Coins,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  LogIn,
  LogOut,
  Plus,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  Trash2,
  XCircle
} from 'lucide-react';
import {
  cancelCliOAuthFlow,
  createLlmProviderConfig,
  fetchCliOAuthStatus,
  fetchHeadlessCliStatus,
  fetchLiveProviderModels,
  fetchVendoredAiSkillDetail,
  fetchVendoredAiSkills,
  getEffectiveTransport,
  getModelsForProvider,
  globalTokenLedger,
  isLlmProviderConfigured,
  LLM_MODEL_CATALOG,
  LLM_PROVIDER_META,
  logoutCliOAuth,
  pollCliOAuthFlow,
  refreshCliOAuthToken,
  saveCliOAuthToken,
  startCliOAuthFlow,
  submitCliOAuthCode,
  testLlmProviderConnection,
  updateCliOAuthAutoRefresh,
  type CliOAuthFlowState,
  type CliOAuthProviderStatus,
  type CliOAuthStatusResponse,
  type HeadlessCliStatusResponse,
  type LlmAgentRole,
  type LlmConnectionTestResult,
  type LlmModelSpec,
  type LlmProviderId,
  type LlmProviderKeyConfig,
  type LlmReasoningEffort,
  type LlmTransportMode,
  type ScopedThresholdCaps,
  type ThresholdPolicy,
  type TokenUsageLedger,
  type VendoredAiSkillDetail,
  type VendoredAiSkillsResponse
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
  'claude_code_cli',
  'codex_cli',
  'github_copilot',
  'antigravity_cli',
  'anthropic',
  'openai',
  'openrouter',
  'custom_openai'
];

const OAUTH_PROVIDER_IDS = new Set<LlmProviderId>([
  'claude_code_cli',
  'codex_cli',
  'github_copilot',
  'antigravity_cli'
]);

const TRANSPORT_LABELS: Record<LlmTransportMode, string> = {
  copilot_sdk: 'GitHub Copilot SDK (@github/copilot-sdk)',
  cli_headless: 'Headless CLI Subprocess (-p / exec --json)',
  http_api: 'Direct HTTPS REST API'
};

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

function formatExpiryCountdown(sec: number | null | undefined): string {
  if (typeof sec !== 'number' || !Number.isFinite(sec)) return 'No fixed expiry';
  if (sec <= 0) return 'Expired';
  const days = Math.floor(sec / 86400);
  const hours = Math.floor((sec % 86400) / 3600);
  const mins = Math.floor((sec % 3600) / 60);
  if (days >= 1) return `${days}d ${hours}h left`;
  if (hours >= 1) return `${hours}h ${mins}m left`;
  return `${Math.max(1, mins)}m left`;
}

function oauthHealthBadgeVariant(health?: CliOAuthProviderStatus['health']): 'success' | 'warning' | 'destructive' | 'secondary' {
  if (health === 'healthy') return 'success';
  if (health === 'expiring_soon') return 'warning';
  if (health === 'expired') return 'destructive';
  return 'secondary';
}

function oauthHealthLabel(health?: CliOAuthProviderStatus['health']): string {
  if (health === 'healthy') return 'OAuth Healthy';
  if (health === 'expiring_soon') return 'Expiring Soon';
  if (health === 'expired') return 'Expired';
  return 'Not Connected';
}

export const AiProvidersSettingsTab: React.FC<AiProvidersSettingsTabProps> = ({
  providers,
  onChangeProviders,
  thresholdPolicy,
  onChangeThresholdPolicy,
  ledger = globalTokenLedger
}) => {
  const [subTab, setSubTab] = useState<'keys' | 'skills' | 'thresholds' | 'usage'>('keys');
  const [selectedKeyId, setSelectedKeyId] = useState<string>(providers[0]?.id ?? '');
  const [showKeySecret, setShowKeySecret] = useState<Record<string, boolean>>({});
  const [testingId, setTestingId] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<Record<string, LlmConnectionTestResult>>({});
  const [addProviderType, setAddProviderType] = useState<LlmProviderId>('claude_code_cli');

  // Headless CLI & SDK runtime status + OAuth status
  const [cliStatus, setCliStatus] = useState<HeadlessCliStatusResponse | null>(null);
  const [oauthStatus, setOauthStatus] = useState<CliOAuthStatusResponse | null>(null);
  const [loadingCliStatus, setLoadingCliStatus] = useState(false);

  // Interactive OAuth login & token refresh state
  const [activeOAuthFlow, setActiveOAuthFlow] = useState<CliOAuthFlowState | null>(null);
  const [oauthCallbackCode, setOauthCallbackCode] = useState('');
  const [oauthActionBusy, setOauthActionBusy] = useState<string | null>(null);
  const [oauthFeedback, setOauthFeedback] = useState<Record<string, { ok: boolean; message: string }>>({});
  const [showTokenPasteDrawer, setShowTokenPasteDrawer] = useState(false);
  const [pasteTokenValue, setPasteTokenValue] = useState('');
  const [pasteTokenLabel, setPasteTokenLabel] = useState('');
  const [copiedCode, setCopiedCode] = useState(false);

  // Vendored AI Assistant Skills Repo state (frozen local audited snapshot, autoUpdate: false)
  const [skillsData, setSkillsData] = useState<VendoredAiSkillsResponse | null>(null);
  const [loadingSkills, setLoadingSkills] = useState(false);
  const [selectedSkillName, setSelectedSkillName] = useState<string>('');
  const [selectedSkillDetail, setSelectedSkillDetail] = useState<VendoredAiSkillDetail | null>(null);
  const [loadingSkillDetail, setLoadingSkillDetail] = useState(false);

  // Live synced models per provider profile ID
  const [liveModelsByProfile, setLiveModelsByProfile] = useState<Record<string, LlmModelSpec[]>>({});
  const [liveSyncStatus, setLiveSyncStatus] = useState<Record<string, { ok: boolean; message: string }>>({});
  const [fetchingModelsId, setFetchingModelsId] = useState<string | null>(null);
  const [modelSearch, setModelSearch] = useState('');

  // Threshold editors
  const [selectedCapKeyId, setSelectedCapKeyId] = useState<string>(providers[0]?.id ?? '');
  const [selectedCapModelId, setSelectedCapModelId] = useState<string>(
    LLM_MODEL_CATALOG[0]?.id ?? 'claude-sonnet-5-6'
  );

  // Usage log filters
  const [roleFilter, setRoleFilter] = useState<'' | LlmAgentRole>('');
  const [providerFilter, setProviderFilter] = useState<'' | LlmProviderId>('');

  // Reactive ledger subscription
  const [tick, setTick] = useState(0);
  useEffect(() => ledger.subscribe(() => setTick((t) => t + 1)), [ledger]);

  const refreshCliStatus = async (force = false) => {
    setLoadingCliStatus(true);
    try {
      const [st, oa] = await Promise.all([fetchHeadlessCliStatus(force), fetchCliOAuthStatus()]);
      if (st) setCliStatus(st);
      if (oa) setOauthStatus(oa);
    } finally {
      setLoadingCliStatus(false);
    }
  };

  const loadSkillsRepo = async () => {
    setLoadingSkills(true);
    try {
      const data = await fetchVendoredAiSkills();
      if (data) {
        setSkillsData(data);
        if (!selectedSkillName && data.skills.length > 0) {
          setSelectedSkillName(data.skills[0].name);
        }
      }
    } finally {
      setLoadingSkills(false);
    }
  };

  useEffect(() => {
    void refreshCliStatus(false);
    void loadSkillsRepo();
  }, []);

  // Load selected skill SKILL.md detail
  useEffect(() => {
    if (!selectedSkillName) {
      setSelectedSkillDetail(null);
      return;
    }
    let cancelled = false;
    setLoadingSkillDetail(true);
    void fetchVendoredAiSkillDetail(selectedSkillName).then((detail) => {
      if (!cancelled) {
        setSelectedSkillDetail(detail);
        setLoadingSkillDetail(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [selectedSkillName]);

  // Poll active OAuth flow every 2s until terminal state
  useEffect(() => {
    if (!activeOAuthFlow || activeOAuthFlow.state !== 'awaiting_user') return;
    const timer = window.setInterval(() => {
      void pollCliOAuthFlow(activeOAuthFlow.flowId).then((next) => {
        if (!next) return;
        setActiveOAuthFlow(next);
        if (next.state !== 'awaiting_user') {
          void refreshCliStatus(true);
          if (next.state === 'completed') {
            const hasDisabledMatch = providers.some((p) => p.providerId === next.providerId && !p.enabled);
            if (hasDisabledMatch) {
              const nowIso = new Date().toISOString();
              onChangeProviders(
                providers.map((p) =>
                  p.providerId === next.providerId ? { ...p, enabled: true, updatedAt: nowIso } : p
                )
              );
            }
          }
          setOauthFeedback((prev) => ({
            ...prev,
            [next.providerId]: {
              ok: next.state === 'completed',
              message: next.message || (next.state === 'completed' ? 'OAuth login completed — provider enabled.' : `OAuth ${next.state}.`)
            }
          }));
        }
      });
    }, 2000);
    return () => window.clearInterval(timer);
  }, [activeOAuthFlow, providers, onChangeProviders]);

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
      label: `${meta.name} #${count}`,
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

  const handleStartOAuth = async (providerId: LlmProviderId, mode?: 'login' | 'setup_token') => {
    setOauthActionBusy(`start:${providerId}`);
    setOauthCallbackCode('');
    try {
      const res = await startCliOAuthFlow(providerId, mode);
      if (res.ok && res.flow) {
        setActiveOAuthFlow(res.flow);
        setOauthFeedback((prev) => ({
          ...prev,
          [providerId]: { ok: true, message: res.flow!.message || 'OAuth flow started.' }
        }));
      } else {
        setOauthFeedback((prev) => ({
          ...prev,
          [providerId]: { ok: false, message: res.error || 'Could not start OAuth login flow.' }
        }));
      }
    } finally {
      setOauthActionBusy(null);
    }
  };

  const handleSubmitOAuthCode = async () => {
    if (!activeOAuthFlow || !oauthCallbackCode.trim()) return;
    setOauthActionBusy('submit-code');
    try {
      const res = await submitCliOAuthCode(activeOAuthFlow.flowId, oauthCallbackCode.trim());
      if (res.ok && res.flow) {
        setActiveOAuthFlow(res.flow);
        setOauthCallbackCode('');
      } else {
        setOauthFeedback((prev) => ({
          ...prev,
          [activeOAuthFlow.providerId]: { ok: false, message: res.error || 'Failed to submit callback code.' }
        }));
      }
    } finally {
      setOauthActionBusy(null);
    }
  };

  const handleCancelOAuth = async () => {
    if (!activeOAuthFlow) return;
    await cancelCliOAuthFlow(activeOAuthFlow.flowId);
    setActiveOAuthFlow(null);
  };

  const handleRefreshOAuth = async (providerId: LlmProviderId) => {
    setOauthActionBusy(`refresh:${providerId}`);
    try {
      const res = await refreshCliOAuthToken(providerId);
      setOauthFeedback((prev) => ({
        ...prev,
        [providerId]: { ok: res.ok, message: res.message }
      }));
      await refreshCliStatus(true);
    } finally {
      setOauthActionBusy(null);
    }
  };

  const handleToggleAutoRefresh = async (providerId: LlmProviderId, enabled: boolean) => {
    setOauthActionBusy(`toggle:${providerId}`);
    try {
      const res = await updateCliOAuthAutoRefresh(providerId, enabled);
      if (res.status) {
        setOauthStatus((prev) =>
          prev
            ? {
                ...prev,
                providers: { ...prev.providers, [providerId]: res.status! }
              }
            : prev
        );
      } else {
        await refreshCliStatus(false);
      }
    } finally {
      setOauthActionBusy(null);
    }
  };

  const handleSaveVaultToken = async (providerId: LlmProviderId) => {
    if (!pasteTokenValue.trim()) return;
    setOauthActionBusy(`save:${providerId}`);
    try {
      const res = await saveCliOAuthToken(providerId, pasteTokenValue.trim(), pasteTokenLabel.trim() || undefined);
      if (res.ok) {
        setPasteTokenValue('');
        setPasteTokenLabel('');
        setShowTokenPasteDrawer(false);
        const hasDisabledMatch = providers.some((p) => p.providerId === providerId && !p.enabled);
        if (hasDisabledMatch) {
          const nowIso = new Date().toISOString();
          onChangeProviders(
            providers.map((p) => (p.providerId === providerId ? { ...p, enabled: true, updatedAt: nowIso } : p))
          );
        }
        setOauthFeedback((prev) => ({
          ...prev,
          [providerId]: { ok: true, message: 'Token encrypted (AES-256-GCM) and saved to server OAuth vault — provider enabled.' }
        }));
        await refreshCliStatus(true);
      } else {
        setOauthFeedback((prev) => ({
          ...prev,
          [providerId]: { ok: false, message: res.error || 'Failed to store token.' }
        }));
      }
    } finally {
      setOauthActionBusy(null);
    }
  };

  const handleLogoutOAuth = async (providerId: LlmProviderId) => {
    setOauthActionBusy(`logout:${providerId}`);
    try {
      const res = await logoutCliOAuth(providerId);
      setOauthFeedback((prev) => ({
        ...prev,
        [providerId]: {
          ok: res.ok,
          message: res.ok ? 'Cleared local OAuth credentials & vault entry.' : 'Failed to clear credentials.'
        }
      }));
      await refreshCliStatus(true);
    } finally {
      setOauthActionBusy(null);
    }
  };

  const handleFetchLiveModels = async (cfg: LlmProviderKeyConfig) => {
    setFetchingModelsId(cfg.id);
    try {
      const res = await fetchLiveProviderModels(cfg);
      if (res.ok && res.models.length > 0) {
        setLiveModelsByProfile((prev) => ({ ...prev, [cfg.id]: res.models }));
        setLiveSyncStatus((prev) => ({
          ...prev,
          [cfg.id]: { ok: true, message: `Synced ${res.models.length} live models (${res.source || 'live'}).` }
        }));
      } else if (res.ok) {
        setLiveSyncStatus((prev) => ({
          ...prev,
          [cfg.id]: { ok: true, message: res.message || 'Using built-in Dec 2026 catalog.' }
        }));
      } else {
        setLiveSyncStatus((prev) => ({
          ...prev,
          [cfg.id]: { ok: false, message: res.error || 'Live model sync failed.' }
        }));
      }
    } catch (err) {
      setLiveSyncStatus((prev) => ({
        ...prev,
        [cfg.id]: { ok: false, message: (err as Error).message }
      }));
    } finally {
      setFetchingModelsId(null);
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
  const selectedTransport = selectedProvider ? getEffectiveTransport(selectedProvider) : 'http_api';
  const isHeadlessRunner = selectedTransport === 'cli_headless' || selectedTransport === 'copilot_sdk';
  const supportsCliOAuth = selectedProvider ? OAUTH_PROVIDER_IDS.has(selectedProvider.providerId) : false;

  const mergedModels = useMemo(() => {
    if (!selectedProvider) return [];
    const builtIn = getModelsForProvider(selectedProvider.providerId);
    const live = liveModelsByProfile[selectedProvider.id] ?? [];
    const seen = new Set<string>();
    const combined: LlmModelSpec[] = [];
    for (const m of [...builtIn, ...live]) {
      if (seen.has(m.id)) continue;
      seen.add(m.id);
      combined.push(m);
    }
    const q = modelSearch.trim().toLowerCase();
    if (!q) return combined;
    return combined.filter(
      (m) => m.id.toLowerCase().includes(q) || m.displayName.toLowerCase().includes(q)
    );
  }, [selectedProvider, liveModelsByProfile, modelSearch]);

  const activeModelSpec = mergedModels.find((m) => m.id === selectedProvider?.defaultModel);
  const selectedCliEntry =
    selectedProvider &&
    (selectedProvider.providerId === 'claude_code_cli' ||
      selectedProvider.providerId === 'codex_cli' ||
      selectedProvider.providerId === 'github_copilot' ||
      selectedProvider.providerId === 'antigravity_cli')
      ? cliStatus?.[selectedProvider.providerId]
      : undefined;

  const selectedOAuthStatus: CliOAuthProviderStatus | undefined =
    selectedProvider && supportsCliOAuth
      ? oauthStatus?.providers?.[selectedProvider.providerId] ?? selectedCliEntry?.oauth
      : undefined;

  const selectedFlowForProvider =
    activeOAuthFlow && selectedProvider && activeOAuthFlow.providerId === selectedProvider.providerId
      ? activeOAuthFlow
      : null;

  const keyCapTarget = selectedCapKeyId || providers[0]?.id || '';
  const currentKeyCap = thresholdPolicy.perKeyLimits[keyCapTarget] ?? {};
  const currentModelCap = thresholdPolicy.perModelLimits[selectedCapModelId] ?? {};
  const skillsCount = skillsData?.skills.length ?? 0;

  return (
    <Tabs
      value={subTab}
      onValueChange={(val) => setSubTab(val as 'keys' | 'skills' | 'thresholds' | 'usage')}
      className="flex flex-col gap-2.5"
    >
      {/* Sub-navigation bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <TabsList className="w-full sm:w-auto">
          <TabsTrigger value="keys" className="px-2.5">
            <KeyRound className="h-3 w-3" />
            <span>
              AI Runners &amp; Keys ({providers.filter((p) => isLlmProviderConfigured(p)).length}/{providers.length})
            </span>
          </TabsTrigger>
          <TabsTrigger value="skills" className="px-2.5">
            <BookOpen className="h-3 w-3" />
            <span>Skills Repo ({skillsCount})</span>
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

      {/* ================= SUB-TAB 1: AI RUNNERS & LLM API KEYS ================= */}
      <TabsContent value="keys" className="mt-0 flex flex-col gap-2.5">
        {/* Live Headless CLI / SDK Runtime Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/80 bg-background/60 px-2.5 py-1.5 text-[11px]">
          <div className="flex flex-wrap items-center gap-1.5">
            <Terminal className="h-3.5 w-3.5 text-sky-400" />
            <span className="font-medium text-foreground">Headless Agent Runtimes:</span>
            <Badge variant={cliStatus?.claude_code_cli.installed ? 'success' : 'secondary'}>
              claude CLI: {cliStatus?.claude_code_cli.installed ? cliStatus.claude_code_cli.version : 'not detected'}
            </Badge>
            <Badge variant={cliStatus?.codex_cli?.installed ? 'success' : 'secondary'}>
              codex CLI: {cliStatus?.codex_cli?.installed ? cliStatus.codex_cli.version : 'not detected'}
            </Badge>
            <Badge
              variant={
                cliStatus?.github_copilot.sdkInstalled || cliStatus?.github_copilot.installed
                  ? 'success'
                  : 'secondary'
              }
            >
              Copilot:{' '}
              {cliStatus?.github_copilot.sdkInstalled
                ? 'SDK Ready'
                : cliStatus?.github_copilot.installed
                  ? cliStatus.github_copilot.version
                  : 'not detected'}
            </Badge>
            <Badge variant={cliStatus?.antigravity_cli.installed ? 'success' : 'secondary'}>
              agy CLI: {cliStatus?.antigravity_cli.installed ? cliStatus.antigravity_cli.version : 'not detected'}
            </Badge>
          </div>
          <Button
            variant="ghost"
            size="xs"
            disabled={loadingCliStatus}
            onClick={() => void refreshCliStatus(true)}
            title="Re-scan installed headless CLI binaries, SDK & OAuth sessions"
          >
            <RefreshCw className={cn('h-3 w-3', loadingCliStatus && 'animate-spin')} />
            Rescan
          </Button>
        </div>

        <div className="grid grid-cols-1 items-start gap-2.5 md:grid-cols-[240px_1fr]">
          <div className="flex flex-col gap-1.5">
            {providers.map((p) => {
              const active = selectedProvider?.id === p.id;
              const ready = isLlmProviderConfigured(p);
              const meta = LLM_PROVIDER_META[p.providerId];
              const tr = getEffectiveTransport(p);
              const pOauth = OAUTH_PROVIDER_IDS.has(p.providerId)
                ? oauthStatus?.providers?.[p.providerId]
                : undefined;
              if (!meta) return null;
              return (
                <div
                  key={p.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => {
                    setSelectedKeyId(p.id);
                    setModelSearch('');
                    setShowTokenPasteDrawer(false);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSelectedKeyId(p.id);
                      setModelSearch('');
                      setShowTokenPasteDrawer(false);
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
                    <Badge
                      variant={
                        pOauth?.authenticated
                          ? oauthHealthBadgeVariant(pOauth.health)
                          : ready
                            ? 'success'
                            : p.enabled
                              ? 'warning'
                              : 'secondary'
                      }
                    >
                      {pOauth?.authenticated
                        ? pOauth.health === 'expired'
                          ? 'Expired'
                          : 'OAuth'
                        : ready
                          ? tr === 'copilot_sdk'
                            ? 'SDK'
                            : tr === 'cli_headless'
                              ? 'CLI'
                              : 'Ready'
                          : p.enabled
                            ? 'Needs Key'
                            : 'Off'}
                    </Badge>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    <Badge variant={tr === 'http_api' ? 'info' : 'purple'}>
                      {tr === 'copilot_sdk' ? 'Copilot SDK' : tr === 'cli_headless' ? 'Headless CLI' : meta.name}
                    </Badge>
                    <Badge variant="secondary" className="max-w-full truncate font-mono text-[9.5px]">
                      {p.defaultModel}
                    </Badge>
                  </div>
                </div>
              );
            })}

            <Card className="mt-1">
              <CardHeader className="pb-1">
                <CardTitle>Add Runner / Key Profile</CardTitle>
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
                        title="Remove provider profile"
                        aria-label="Remove provider profile"
                      >
                        <Trash2 className="h-3 w-3" />
                      </Button>
                    )}
                  </div>
                </div>
              </CardHeader>

              <CardContent className="gap-2.5">
                {/* Transport selector when provider supports multiple runtimes (e.g. GitHub Copilot SDK / CLI / HTTP API) */}
                {selectedMeta.supportedTransports.length > 1 && (
                  <div className="flex flex-col gap-1">
                    <Label>Execution Transport</Label>
                    <NativeSelect
                      value={selectedTransport}
                      onChange={(e) =>
                        updateProvider(selectedProvider.id, (prev) => ({
                          ...prev,
                          transport: e.target.value as LlmTransportMode
                        }))
                      }
                    >
                      {selectedMeta.supportedTransports.map((tr) => (
                        <option key={tr} value={tr}>
                          {TRANSPORT_LABELS[tr]}
                        </option>
                      ))}
                    </NativeSelect>
                  </div>
                )}

                {/* OAuth Login & Auto-Refresh Panel for Claude Code CLI, Codex CLI, GitHub Copilot CLI, Antigravity CLI */}
                {supportsCliOAuth && (
                  <div className="flex flex-col gap-2 rounded-md border border-emerald-500/30 bg-emerald-500/5 px-2.5 py-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        <Lock className="h-3.5 w-3.5 text-emerald-400" />
                        <span className="font-semibold text-foreground">OAuth Login &amp; Auto-Refresh</span>
                        <Badge variant={oauthHealthBadgeVariant(selectedOAuthStatus?.health)}>
                          {oauthHealthLabel(selectedOAuthStatus?.health)}
                        </Badge>
                        {selectedOAuthStatus?.authenticated && (
                          <Badge variant="secondary" className="font-mono text-[10px]">
                            {formatExpiryCountdown(selectedOAuthStatus.expiresInSec)}
                          </Badge>
                        )}
                        {selectedOAuthStatus?.accountLabel && (
                          <Badge variant="info" className="text-[10px]">
                            {selectedOAuthStatus.accountLabel}
                          </Badge>
                        )}
                      </div>

                      <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-muted-foreground">
                        <Switch
                          checked={selectedOAuthStatus?.autoRefreshEnabled ?? true}
                          disabled={oauthActionBusy === `toggle:${selectedProvider.providerId}`}
                          onCheckedChange={(checked) =>
                            void handleToggleAutoRefresh(selectedProvider.providerId, checked)
                          }
                          aria-label="Auto-Refresh OAuth Token"
                        />
                        <span className="font-medium text-foreground">Auto-Refresh</span>
                      </label>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] text-muted-foreground">
                      <span>
                        Background keeper checks every{' '}
                        {Math.round((oauthStatus?.autoRefreshIntervalSec ?? 600) / 60)}m + pre-call refresh &amp;
                        auto-retry on expiry.
                      </span>
                      {selectedOAuthStatus?.lastRefreshAt && (
                        <span className="font-mono text-[10px]">
                          Last refresh: {selectedOAuthStatus.lastRefreshAt.slice(0, 19).replace('T', ' ')}Z
                        </span>
                      )}
                    </div>

                    {selectedOAuthStatus?.lastError && (
                      <div className="rounded border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-[10.5px] text-amber-300">
                        Last OAuth notice: {selectedOAuthStatus.lastError}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-1.5">
                      <Button
                        type="button"
                        size="xs"
                        variant="default"
                        disabled={oauthActionBusy === `start:${selectedProvider.providerId}`}
                        onClick={() => void handleStartOAuth(selectedProvider.providerId, 'login')}
                      >
                        {oauthActionBusy === `start:${selectedProvider.providerId}` ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : (
                          <LogIn className="h-3 w-3" />
                        )}
                        Sign In with OAuth
                      </Button>

                      {selectedProvider.providerId === 'claude_code_cli' && (
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          disabled={oauthActionBusy === `start:${selectedProvider.providerId}`}
                          onClick={() => void handleStartOAuth('claude_code_cli', 'setup_token')}
                          title="Run claude setup-token for a 1-year CLAUDE_CODE_OAUTH_TOKEN"
                        >
                          <KeyRound className="h-3 w-3" />
                          1-Year Setup Token
                        </Button>
                      )}

                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        disabled={oauthActionBusy === `refresh:${selectedProvider.providerId}`}
                        onClick={() => void handleRefreshOAuth(selectedProvider.providerId)}
                      >
                        <RefreshCw
                          className={cn(
                            'h-3 w-3',
                            oauthActionBusy === `refresh:${selectedProvider.providerId}` && 'animate-spin'
                          )}
                        />
                        Refresh Token Now
                      </Button>

                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        onClick={() => setShowTokenPasteDrawer((v) => !v)}
                      >
                        <KeyRound className="h-3 w-3" />
                        Paste OAuth / Setup Token
                      </Button>

                      {selectedOAuthStatus?.authenticated && (
                        <Button
                          type="button"
                          size="xs"
                          variant="ghost"
                          disabled={oauthActionBusy === `logout:${selectedProvider.providerId}`}
                          onClick={() => void handleLogoutOAuth(selectedProvider.providerId)}
                        >
                          <LogOut className="h-3 w-3" />
                          Sign Out
                        </Button>
                      )}
                    </div>

                    {/* Interactive OAuth Device-Code / Callback Flow Box */}
                    {selectedFlowForProvider && (
                      <div className="flex flex-col gap-2 rounded-md border border-sky-500/40 bg-background/80 p-2.5 text-[11px]">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 font-medium text-foreground">
                            {selectedFlowForProvider.state === 'awaiting_user' ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-400" />
                            ) : selectedFlowForProvider.state === 'completed' ? (
                              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                            ) : (
                              <XCircle className="h-3.5 w-3.5 text-amber-400" />
                            )}
                            <span>{selectedFlowForProvider.message}</span>
                          </div>
                          {selectedFlowForProvider.state === 'awaiting_user' ? (
                            <Button type="button" size="xs" variant="ghost" onClick={() => void handleCancelOAuth()}>
                              Cancel
                            </Button>
                          ) : (
                            <Button
                              type="button"
                              size="xs"
                              variant="ghost"
                              onClick={() => setActiveOAuthFlow(null)}
                            >
                              Dismiss
                            </Button>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          {selectedFlowForProvider.verificationUrl && (
                            <a
                              href={selectedFlowForProvider.verificationUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 rounded bg-sky-500/20 px-2.5 py-1 text-[11px] font-medium text-sky-300 hover:bg-sky-500/30"
                            >
                              Open Verification URL <ExternalLink className="h-3 w-3" />
                            </a>
                          )}

                          {selectedFlowForProvider.userCode && (
                            <div className="inline-flex items-center gap-1.5 rounded border border-border bg-muted/60 px-2.5 py-1">
                              <span className="text-[10px] uppercase tracking-wider text-muted-foreground">Code:</span>
                              <span className="font-mono text-xs font-bold tracking-widest text-foreground">
                                {selectedFlowForProvider.userCode}
                              </span>
                              <Button
                                type="button"
                                size="iconXs"
                                variant="ghost"
                                onClick={() => {
                                  void navigator.clipboard?.writeText(selectedFlowForProvider.userCode || '');
                                  setCopiedCode(true);
                                  window.setTimeout(() => setCopiedCode(false), 1800);
                                }}
                                title="Copy device code"
                              >
                                <Copy className="h-3 w-3" />
                              </Button>
                              {copiedCode && <span className="text-[10px] text-emerald-400">Copied</span>}
                            </div>
                          )}
                        </div>

                        {selectedProvider.providerId === 'codex_cli' &&
                          selectedFlowForProvider.state === 'awaiting_user' && (
                            <div className="rounded border border-amber-500/30 bg-amber-500/8 px-2 py-1.5 text-[10.5px] leading-snug text-amber-200/95">
                              <strong>Tip if ChatGPT shows “You’ve been logged out”:</strong> Enable{' '}
                              <em>Device code authorization for Codex</em> in{' '}
                              <a
                                href="https://chatgpt.com/#settings/Security"
                                target="_blank"
                                rel="noreferrer"
                                className="underline hover:text-amber-100"
                              >
                                ChatGPT → Settings → Security
                              </a>{' '}
                              or open the verification URL in an Incognito/Private window. Alternatively, click{' '}
                              <strong>Paste Token</strong> below to import your local{' '}
                              <code className="font-mono">~/.codex/auth.json</code> directly (auto-refresh supported).
                            </div>
                          )}

                        {selectedFlowForProvider.needsCodePaste &&
                          selectedFlowForProvider.state === 'awaiting_user' && (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <Input
                                value={oauthCallbackCode}
                                placeholder={
                                  selectedProvider.providerId === 'antigravity_cli'
                                    ? 'Paste authorization code or full callback URL from Antigravity…'
                                    : 'Paste authorization code from browser callback…'
                                }
                                onChange={(e) => setOauthCallbackCode(e.target.value)}
                                className="flex-1"
                              />
                              <Button
                                type="button"
                                size="xs"
                                variant="default"
                                disabled={!oauthCallbackCode.trim() || oauthActionBusy === 'submit-code'}
                                onClick={() => void handleSubmitOAuthCode()}
                              >
                                Submit Code
                              </Button>
                            </div>
                          )}

                        {selectedFlowForProvider.logTail && (
                          <pre className="max-h-24 overflow-auto rounded bg-muted/40 p-1.5 font-mono text-[10px] text-muted-foreground whitespace-pre-wrap">
                            {selectedFlowForProvider.logTail}
                          </pre>
                        )}
                      </div>
                    )}

                    {/* Collapsible Vault Token Paste Drawer */}
                    {showTokenPasteDrawer && (
                      <div className="flex flex-col gap-2 rounded-md border border-border/80 bg-background/80 p-2 text-[11px]">
                        <div className="text-[10.5px] text-muted-foreground">
                          Store a long-lived setup/OAuth token (e.g.{' '}
                          <code className="font-mono">CLAUDE_CODE_OAUTH_TOKEN</code>,{' '}
                          <code className="font-mono">gho_...</code>, OpenAI key, or full{' '}
                          <code className="font-mono">~/.codex/auth.json</code> JSON) encrypted at rest with
                          AES-256-GCM on the server.
                        </div>
                        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-[1fr_180px_auto]">
                          <Input
                            type="password"
                            value={pasteTokenValue}
                            placeholder="Paste OAuth or setup token…"
                            onChange={(e) => setPasteTokenValue(e.target.value)}
                          />
                          <Input
                            value={pasteTokenLabel}
                            placeholder="Account label (optional)"
                            onChange={(e) => setPasteTokenLabel(e.target.value)}
                          />
                          <Button
                            type="button"
                            size="sm"
                            variant="default"
                            disabled={!pasteTokenValue.trim() || oauthActionBusy === `save:${selectedProvider.providerId}`}
                            onClick={() => void handleSaveVaultToken(selectedProvider.providerId)}
                          >
                            Save Encrypted
                          </Button>
                        </div>
                      </div>
                    )}

                    {oauthFeedback[selectedProvider.providerId] && (
                      <Badge
                        variant={oauthFeedback[selectedProvider.providerId].ok ? 'success' : 'warning'}
                        className="w-fit max-w-full whitespace-normal py-0.5 text-[10.5px]"
                      >
                        {oauthFeedback[selectedProvider.providerId].message}
                      </Badge>
                    )}
                  </div>
                )}

                {/* Headless CLI status & config strip */}
                {isHeadlessRunner && (
                  <div className="flex flex-col gap-2 rounded-md border border-sky-500/30 bg-sky-500/8 px-2.5 py-2">
                    <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
                      <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                        <Terminal className="h-3.5 w-3.5 text-sky-400" />
                        {selectedTransport === 'copilot_sdk'
                          ? 'Programmatic @github/copilot-sdk (auto-falls back to headless copilot CLI)'
                          : selectedProvider.providerId === 'codex_cli'
                            ? `Headless Codex CLI (${selectedProvider.cliBinary || 'codex'} exec --json)`
                            : `Headless CLI Mode (${selectedProvider.cliBinary || selectedMeta.defaultCliBinary} -p --output-format json)`}
                      </span>
                      {selectedCliEntry && (
                        <Badge
                          variant={
                            selectedCliEntry.installed ||
                            (selectedTransport === 'copilot_sdk' && selectedCliEntry.sdkInstalled)
                              ? 'success'
                              : 'warning'
                          }
                        >
                          {selectedTransport === 'copilot_sdk' && selectedCliEntry.sdkInstalled
                            ? '@github/copilot-sdk installed'
                            : selectedCliEntry.installed
                              ? `${selectedCliEntry.version || 'CLI ready'}`
                              : 'Binary not found on server'}
                        </Badge>
                      )}
                    </div>
                    {selectedCliEntry &&
                      !selectedCliEntry.installed &&
                      !(selectedTransport === 'copilot_sdk' && selectedCliEntry.sdkInstalled) && (
                        <div className="font-mono text-[10px] text-amber-300">
                          Install on host/container: {selectedCliEntry.installHint}
                        </div>
                      )}
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                      <div className="flex flex-col gap-1">
                        <Label>CLI Binary</Label>
                        <Input
                          value={selectedProvider.cliBinary ?? selectedMeta.defaultCliBinary ?? ''}
                          placeholder={selectedMeta.defaultCliBinary}
                          onChange={(e) =>
                            updateProvider(selectedProvider.id, (prev) => ({ ...prev, cliBinary: e.target.value }))
                          }
                        />
                      </div>
                      <div className="flex flex-col gap-1">
                        <Label>Reasoning Effort</Label>
                        <NativeSelect
                          value={selectedProvider.reasoningEffort ?? 'high'}
                          onChange={(e) =>
                            updateProvider(selectedProvider.id, (prev) => ({
                              ...prev,
                              reasoningEffort: e.target.value as LlmReasoningEffort
                            }))
                          }
                        >
                          <option value="low">Low (Fast)</option>
                          <option value="medium">Medium</option>
                          <option value="high">High (Default)</option>
                          <option value="xhigh">Extra High (Max)</option>
                        </NativeSelect>
                      </div>
                      <div className="flex flex-col gap-1">
                        <Label>Extra CLI Flags (Optional)</Label>
                        <Input
                          value={selectedProvider.cliArgs ?? ''}
                          placeholder={
                            selectedProvider.providerId === 'claude_code_cli'
                              ? '--bare --max-turns 3'
                              : selectedProvider.providerId === 'codex_cli'
                                ? '--sandbox read-only'
                                : selectedProvider.providerId === 'github_copilot'
                                  ? '--assisted-approval'
                                  : '--mode auto'
                          }
                          onChange={(e) =>
                            updateProvider(selectedProvider.id, (prev) => ({ ...prev, cliArgs: e.target.value }))
                          }
                        />
                      </div>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div className="flex flex-col gap-1">
                    <Label>Profile Label</Label>
                    <Input
                      value={selectedProvider.label}
                      onChange={(e) =>
                        updateProvider(selectedProvider.id, (prev) => ({ ...prev, label: e.target.value }))
                      }
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <Label className="flex items-center justify-between">
                      <span>{isHeadlessRunner ? 'Catalog / API Base URL' : 'Base URL'}</span>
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
                    <Label>
                      {isHeadlessRunner
                        ? 'Auth Token Override (Optional)'
                        : `API Key ${selectedMeta.requiresApiKey ? '*' : '(Optional)'}`}
                    </Label>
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
                    <div className="flex items-center justify-between gap-1">
                      <Label>Default Model ({mergedModels.length})</Label>
                      <Button
                        type="button"
                        variant="outline"
                        size="xs"
                        disabled={fetchingModelsId === selectedProvider.id}
                        onClick={() => void handleFetchLiveModels(selectedProvider)}
                        title="Fetch all live models from provider API / CLI"
                      >
                        <RefreshCw
                          className={cn('h-2.5 w-2.5', fetchingModelsId === selectedProvider.id && 'animate-spin')}
                        />
                        Fetch Live Models
                      </Button>
                    </div>
                    <NativeSelect
                      value={
                        mergedModels.some((m) => m.id === selectedProvider.defaultModel)
                          ? selectedProvider.defaultModel
                          : '__custom__'
                      }
                      onChange={(e) => {
                        if (e.target.value !== '__custom__') {
                          updateProvider(selectedProvider.id, (prev) => ({
                            ...prev,
                            defaultModel: e.target.value
                          }));
                        }
                      }}
                    >
                      {!mergedModels.some((m) => m.id === selectedProvider.defaultModel) && (
                        <option value="__custom__">Custom: {selectedProvider.defaultModel}</option>
                      )}
                      {mergedModels.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.displayName}
                          {m.pricing.inputPer1MUsd > 0
                            ? ` ($${m.pricing.inputPer1MUsd}/$${m.pricing.outputPer1MUsd})`
                            : ''}
                        </option>
                      ))}
                    </NativeSelect>
                  </div>
                </div>

                {/* Live Model Search + Universal Custom Model ID input */}
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div className="flex flex-col gap-1">
                    <Label>Custom Model ID Override (Any Frontier / Preview ID)</Label>
                    <Input
                      value={selectedProvider.defaultModel}
                      placeholder="e.g. gpt-6.3-astra, claude-opus-5-6, gemini-neon"
                      onChange={(e) =>
                        updateProvider(selectedProvider.id, (prev) => ({
                          ...prev,
                          defaultModel: e.target.value
                        }))
                      }
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <Label>Filter Live Model Catalog</Label>
                    <Input
                      value={modelSearch}
                      placeholder="Search synced models (astra, claude, gemini, llama...)"
                      onChange={(e) => setModelSearch(e.target.value)}
                    />
                  </div>
                </div>

                {liveSyncStatus[selectedProvider.id] && (
                  <Badge
                    variant={liveSyncStatus[selectedProvider.id].ok ? 'success' : 'warning'}
                    className="w-fit max-w-full whitespace-normal py-0.5 text-[10.5px]"
                  >
                    {liveSyncStatus[selectedProvider.id].message}
                  </Badge>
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
                    ) : isHeadlessRunner ? (
                      'Test Headless Runner'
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

      {/* ================= SUB-TAB 2: VENDORED AI ASSISTANT SKILLS REPO ================= */}
      <TabsContent value="skills" className="mt-0 flex flex-col gap-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-500/35 bg-emerald-500/8 px-3 py-2 text-[11px]">
          <div className="flex flex-col gap-0.5">
            <div className="flex flex-wrap items-center gap-1.5 font-semibold text-foreground">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
              <span>
                Audited · Pinned Commit{' '}
                <code className="font-mono text-emerald-300">
                  {skillsData?.provenance?.pinnedCommit?.slice(0, 8) || '6b4e565a'}
                </code>{' '}
                · Auto-Update Disabled (Frozen Local Snapshot)
              </span>
            </div>
            <div className="text-[10.5px] text-muted-foreground">
              {skillsData?.provenance?.sourceRepo || 'https://github.com/0x0funky/agent-sprite-forge'} (
              {skillsData?.provenance?.license || 'MIT'}) &middot;{' '}
              {skillsData?.provenance?.securityAudit?.promptOverrideFindings ?? 0} prompt injections &middot;{' '}
              {skillsData?.provenance?.securityAudit?.secretExfilFindings ?? 0} secret exfil &middot;{' '}
              {skillsData?.provenance?.securityAudit?.evalExecOsSystemShellTrueFindings ?? 0} eval/exec/shell &middot;
              exposed via <code className="font-mono">.agents/skills/</code>,{' '}
              <code className="font-mono">/api/ai/skills</code> &amp; MCP (<code className="font-mono">list_skills</code>
              /<code className="font-mono">get_skill</code>)
            </div>
          </div>
          <Button
            variant="outline"
            size="xs"
            disabled={loadingSkills}
            onClick={() => void loadSkillsRepo()}
          >
            <RefreshCw className={cn('h-3 w-3', loadingSkills && 'animate-spin')} />
            Reload Local Index
          </Button>
        </div>

        <div className="grid grid-cols-1 items-start gap-2.5 md:grid-cols-[250px_1fr]">
          <div className="flex flex-col gap-1.5">
            {(skillsData?.skills ?? []).map((skill) => {
              const active = selectedSkillName === skill.name;
              return (
                <div
                  key={skill.name}
                  role="button"
                  tabIndex={0}
                  onClick={() => setSelectedSkillName(skill.name)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSelectedSkillName(skill.name);
                    }
                  }}
                  className={cn(
                    'flex cursor-pointer flex-col gap-1 rounded-lg border p-2 text-left transition-colors',
                    active
                      ? 'border-emerald-500/60 bg-emerald-500/10'
                      : 'border-border/80 bg-background/60 hover:bg-accent/40'
                  )}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <span className="truncate font-mono text-xs font-semibold text-foreground">{skill.name}</span>
                    <Badge variant="success">Pinned</Badge>
                  </div>
                  <p className="line-clamp-2 text-[10.5px] leading-snug text-muted-foreground">{skill.description}</p>
                  <div className="flex flex-wrap gap-1 pt-0.5">
                    <Badge variant="secondary">{skill.scriptsCount} scripts</Badge>
                    <Badge variant="secondary">{skill.referencesCount} refs</Badge>
                    {skill.treeSha256 && (
                      <Badge variant="info" className="font-mono text-[9.5px]">
                        sha256:{skill.treeSha256.slice(0, 8)}
                      </Badge>
                    )}
                  </div>
                </div>
              );
            })}

            {!loadingSkills && (skillsData?.skills.length ?? 0) === 0 && (
              <div className="rounded-lg border border-border/80 p-3 text-xs text-muted-foreground">
                No local vendored skills found in <code className="font-mono">.agents/skills/</code>.
              </div>
            )}
          </div>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-xs">
                  {selectedSkillDetail ? selectedSkillDetail.skillPath : 'Select a skill to inspect'}
                </span>
                {selectedSkillDetail && (
                  <div className="flex flex-wrap items-center gap-1">
                    <Badge variant="success">autoUpdate: false</Badge>
                    <Badge variant="secondary">{selectedSkillDetail.files} files</Badge>
                    <Badge variant="purple">{selectedSkillDetail.license}</Badge>
                  </div>
                )}
              </CardTitle>
            </CardHeader>
            <CardContent className="gap-2.5">
              {loadingSkillDetail ? (
                <div className="flex items-center gap-2 py-8 text-xs text-muted-foreground">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading local SKILL.md…
                </div>
              ) : selectedSkillDetail ? (
                <>
                  {selectedSkillDetail.scripts.length > 0 && (
                    <div className="flex flex-col gap-1">
                      <Label>Bundled Scripts ({selectedSkillDetail.scripts.length})</Label>
                      <div className="flex flex-wrap gap-1">
                        {selectedSkillDetail.scripts.slice(0, 20).map((s) => (
                          <Badge key={s} variant="secondary" className="font-mono text-[10px]">
                            {s}
                          </Badge>
                        ))}
                        {selectedSkillDetail.scripts.length > 20 && (
                          <Badge variant="info">+{selectedSkillDetail.scripts.length - 20} more</Badge>
                        )}
                      </div>
                    </div>
                  )}

                  {selectedSkillDetail.references.length > 0 && (
                    <div className="flex flex-col gap-1">
                      <Label>References ({selectedSkillDetail.references.length})</Label>
                      <div className="flex flex-wrap gap-1">
                        {selectedSkillDetail.references.slice(0, 16).map((r) => (
                          <Badge key={r} variant="info" className="font-mono text-[10px]">
                            {r}
                          </Badge>
                        ))}
                        {selectedSkillDetail.references.length > 16 && (
                          <Badge variant="secondary">+{selectedSkillDetail.references.length - 16} more</Badge>
                        )}
                      </div>
                    </div>
                  )}

                  <div className="flex flex-col gap-1">
                    <Label>SKILL.md Instructions (Local Audited Snapshot)</Label>
                    <pre className="max-h-[340px] overflow-auto rounded-md border border-border/80 bg-background/80 p-2.5 font-mono text-[10.5px] leading-relaxed text-foreground/90 whitespace-pre-wrap">
                      {selectedSkillDetail.skillMd}
                    </pre>
                  </div>
                </>
              ) : (
                <div className="py-6 text-xs text-muted-foreground">
                  Select any skill on the left to inspect its local SKILL.md instructions, scripts, and SHA-256 digest.
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </TabsContent>

      {/* ================= SUB-TAB 3: THRESHOLDS & CAPS ================= */}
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
              <Badge variant="purple">Protect expensive frontier models</Badge>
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

      {/* ================= SUB-TAB 4: LIVE TOKEN USAGE LOG ================= */}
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
