import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  Bell,
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Code2,
  Coins,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  Fingerprint,
  Key,
  KeyRound,
  Loader2,
  Lock,
  LogOut,
  Pencil,
  Plug,
  Plus,
  QrCode,
  RefreshCw,
  RotateCcw,
  Save,
  ScrollText,
  Search,
  Send,
  Settings,
  Shield,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  Sliders,
  Terminal,
  Trash2,
  UserPlus,
  Users,
  X,
  XCircle
} from 'lucide-react';
import { browserSupportsWebAuthn, startRegistration } from '@simplewebauthn/browser';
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
  type BadgeProps,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  Input,
  Label,
  NativeSelect,
  Separator,
  Switch,
  Tabs,
  TabsList,
  TabsTrigger,
  Textarea
} from '@/components/ui';
import { cn } from '@/lib/utils';
import { AiProvidersSettingsTab } from './AiProvidersSettingsTab';
import type {
  AdminNotificationsResponse,
  AdminUsersListResponse,
  ApiTokenListResponse,
  ApiTokenRecord,
  ApiTokenScope,
  AuditEntry,
  AuditEventRecord,
  AuditEventsResponse,
  AuditListResponse,
  AuthMeResponse,
  AuthOkResponse,
  AuthRole,
  AuthSettings,
  AuthSettingsResponse,
  AuthUser,
  AuthUserResponse,
  CreateApiTokenResponse,
  NotificationChannel,
  NotificationDelivery,
  NotificationEventMeta,
  NotificationProfile,
  PasskeyListResponse,
  PasskeyRecord,
  PasskeyRegisterOptionsResponse,
  PasskeyVerifyResponse,
  SettingsSectionId,
  TotpSetupResponse,
  TotpVerifyResponse
} from '../types/auth';

export interface SettingsCenterModalProps {
  open: boolean;
  onClose: () => void;
  initialSection?: SettingsSectionId;
  authState: AuthMeResponse;
  onAuthRefresh: () => void | Promise<void>;
  onLogout: () => void | Promise<void>;
  registry: ProviderRegistry;
  providers: ProviderInstanceConfig[];
  onChangeProviders: (next: ProviderInstanceConfig[]) => void;
  budgetPolicy: BudgetPolicy;
  onChangeBudgetPolicy: (next: BudgetPolicy) => void;
  llmProviders: LlmProviderKeyConfig[];
  onChangeLlmProviders: (next: LlmProviderKeyConfig[]) => void;
  thresholdPolicy: ThresholdPolicy;
  onChangeThresholdPolicy: (next: ThresholdPolicy) => void;
  tokenLedger: TokenUsageLedger;
}

class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

async function apiJson<T>(url: string, init?: RequestInit): Promise<T> {
  const headers: Record<string, string> = {};
  if (init?.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  const res = await fetch(url, {
    credentials: 'same-origin',
    ...init,
    headers: {
      ...headers,
      ...(init?.headers as Record<string, string> | undefined)
    }
  });

  let payload: unknown = null;
  const contentType = res.headers.get('content-type') ?? '';
  if (contentType.includes('application/json')) {
    payload = await res.json().catch(() => null);
  } else {
    const text = await res.text().catch(() => '');
    if (text) payload = { message: text };
  }

  if (!res.ok) {
    const record = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : null;
    const msg =
      (typeof record?.message === 'string' && record.message.trim()) ||
      (typeof record?.error === 'string' && record.error.trim()) ||
      `Request failed (${res.status})`;
    throw new ApiError(msg, res.status);
  }

  return payload as T;
}

const ROLE_ORDER: Record<AuthRole, number> = {
  viewer: 0,
  reviewer: 1,
  creator: 2,
  admin: 3
};

const ROLE_BADGE_VARIANT: Record<AuthRole, BadgeProps['variant']> = {
  admin: 'purple',
  creator: 'info',
  reviewer: 'warning',
  viewer: 'secondary'
};

const ROLE_DESCRIPTIONS: { role: AuthRole; label: string; summary: string }[] = [
  { role: 'admin', label: 'Admin', summary: 'Full studio access, user & role control, settings, alerts & audit logs' },
  { role: 'creator', label: 'Creator', summary: 'Generate, rig, texture, edit & export 3D/2D assets' },
  { role: 'reviewer', label: 'Reviewer', summary: 'Inspect models, review scenes & run AI critiques' },
  { role: 'viewer', label: 'Viewer', summary: 'Read-only viewport inspection & asset preview' }
];

const SCOPE_DEFS: {
  scope: ApiTokenScope;
  label: string;
  description: string;
  minRole: AuthRole;
  adminOnly?: boolean;
}[] = [
  {
    scope: 'studio:read',
    label: 'studio:read',
    description: 'Read projects, scenes, assets, and studio status',
    minRole: 'viewer'
  },
  {
    scope: 'mcp:call',
    label: 'mcp:call',
    description: 'Invoke ModelScaper MCP tools from Claude Code / AI clients',
    minRole: 'reviewer'
  },
  {
    scope: 'studio:write',
    label: 'studio:write',
    description: 'Generate, rig, modify, and export assets via API / MCP',
    minRole: 'creator'
  },
  {
    scope: 'admin:users',
    label: 'admin:users',
    description: 'Manage users, roles, studio security settings, alerts, and audit logs',
    minRole: 'admin',
    adminOnly: true
  }
];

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

const DEFAULT_NOTIFICATION_EVENTS: NotificationEventMeta[] = [
  { id: 'character_done', label: 'Character Generation Completed', category: 'asset', defaultSeverity: 'info' },
  { id: 'asset_generated', label: '3D / Audio Asset Generated', category: 'asset', defaultSeverity: 'info' },
  { id: 'rig_done', label: 'Auto-Rigging Completed', category: 'asset', defaultSeverity: 'info' },
  { id: 'asset_exported', label: 'Asset Exported (GLB / USDZ / STL)', category: 'asset', defaultSeverity: 'info' },
  { id: 'critique_finished', label: 'AI Quality Critique Finished', category: 'ai', defaultSeverity: 'info' },
  { id: 'api_error', label: 'Provider / API Error', category: 'provider', defaultSeverity: 'error' },
  { id: 'threshold_exceeded', label: 'Budget or Token Threshold Exceeded', category: 'ai', defaultSeverity: 'warning' },
  { id: 'auth_login', label: 'User Sign-In', category: 'auth', defaultSeverity: 'info' },
  { id: 'auth_failed', label: 'Failed Sign-In Attempt', category: 'auth', defaultSeverity: 'warning' },
  { id: 'user_changed', label: 'User Account / Role Modified', category: 'auth', defaultSeverity: 'warning' },
  { id: 'token_created', label: 'API / MCP Token Created', category: 'auth', defaultSeverity: 'info' }
];

const CHANNEL_META: Record<
  NotificationChannel,
  { label: string; placeholder: string; hint: string; needsEndpoint: boolean; badgeVariant: BadgeProps['variant'] }
> = {
  in_app: {
    label: 'In-App Bell',
    placeholder: '',
    hint: 'Delivers alerts directly to the ModelScaper notification feed without an external URL.',
    needsEndpoint: false,
    badgeVariant: 'info'
  },
  webhook: {
    label: 'Webhook (JSON)',
    placeholder: 'https://hooks.example.com/modelscaper-events',
    hint: 'POSTs a structured JSON event envelope with optional custom headers.',
    needsEndpoint: true,
    badgeVariant: 'purple'
  },
  slack: {
    label: 'Slack',
    placeholder: 'https://hooks.slack.com/services/T00000000/B00000000/XXXXXXXX',
    hint: 'Slack Incoming Webhook URL. Formatted with severity badge and event details.',
    needsEndpoint: true,
    badgeVariant: 'success'
  },
  discord: {
    label: 'Discord',
    placeholder: 'https://discord.com/api/webhooks/0000000000/XXXXXXXX',
    hint: 'Discord channel Webhook URL. Sends a color-coded embed per alert.',
    needsEndpoint: true,
    badgeVariant: 'info'
  },
  ntfy: {
    label: 'ntfy.sh',
    placeholder: 'https://ntfy.sh/modelscaper-studio-alerts',
    hint: 'Push notifications to phone/desktop via ntfy.sh or a self-hosted ntfy topic URL.',
    needsEndpoint: true,
    badgeVariant: 'warning'
  }
};

const AUDIT_CATEGORIES = [
  'all',
  'auth',
  'asset',
  'provider',
  'ai',
  'mcp',
  'notification',
  'system'
] as const;

const AUDIT_SEVERITIES = ['all', 'info', 'warning', 'error'] as const;

interface SectionMeta {
  id: SettingsSectionId;
  label: string;
  shortLabel: string;
  subtitle: string;
  group: 'Workspace' | 'Account & Access' | 'Observability & Alerts' | 'Developers';
  adminOnly?: boolean;
  icon: React.ComponentType<{ className?: string }>;
}

const SECTION_DEFS: SectionMeta[] = [
  {
    id: 'general',
    label: 'General & Auth Policy',
    shortLabel: 'General',
    subtitle: 'Studio title, authentication enforcement, self-registration, default role & session TTL',
    group: 'Workspace',
    icon: Sliders
  },
  {
    id: 'providers',
    label: '3D & Audio Providers',
    shortLabel: 'Providers',
    subtitle: 'Built-in local engines (Google GNM, Procedural) and external 3D, rigging & audio REST adapters',
    group: 'Workspace',
    icon: Plug
  },
  {
    id: 'ai_llms',
    label: 'AI LLMs & Token Ledger',
    shortLabel: 'AI LLMs',
    subtitle: 'LLM API keys, pre-call token/USD threshold caps, emergency stop & live usage log',
    group: 'Workspace',
    icon: Bot
  },
  {
    id: 'budgets',
    label: 'Costs & Budgets',
    shortLabel: 'Budgets',
    subtitle: 'Workspace currency, per-job & monthly spend limits, emergency kill switch & price table',
    group: 'Workspace',
    icon: Coins
  },
  {
    id: 'security',
    label: 'Passkeys & 2FA OTP',
    shortLabel: 'Security',
    subtitle: 'WebAuthn passkeys, TOTP authenticator QR setup, recovery codes & password management',
    group: 'Account & Access',
    icon: ShieldCheck
  },
  {
    id: 'tokens',
    label: 'API & MCP Tokens',
    shortLabel: 'Tokens',
    subtitle: 'Mint scoped personal access tokens (ms_pat_...) for Claude Code, MCP clients & automation',
    group: 'Account & Access',
    icon: Key
  },
  {
    id: 'users',
    label: 'Users & Roles',
    shortLabel: 'Users',
    subtitle: 'Create studio accounts, assign RBAC roles, reset 2FA & manage team access',
    group: 'Account & Access',
    adminOnly: true,
    icon: Users
  },
  {
    id: 'notifications',
    label: 'Notification Profiles',
    shortLabel: 'Alerts',
    subtitle: 'Configure In-App, Webhook, Slack, Discord & ntfy.sh alert rules, cooldowns & test deliveries',
    group: 'Observability & Alerts',
    adminOnly: true,
    icon: Bell
  },
  {
    id: 'audit',
    label: 'Event & Payload Audit',
    shortLabel: 'Audit Log',
    subtitle: 'Inspect structured studio events, HTTP latency & redacted request/response JSON payloads',
    group: 'Observability & Alerts',
    adminOnly: true,
    icon: ScrollText
  },
  {
    id: 'sdk',
    label: 'Adapter SDK & MCP',
    shortLabel: 'SDK & MCP',
    subtitle: 'Agent discovery (/llms.txt), MCP Bearer auth config & custom AssetProviderAdapter contract',
    group: 'Developers',
    icon: Code2
  }
];

const NAV_GROUPS: SectionMeta['group'][] = [
  'Workspace',
  'Account & Access',
  'Observability & Alerts',
  'Developers'
];

function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return 'Never';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });
}

function formatCompactTime(iso: string | null | undefined): string {
  if (!iso) return 'Never';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  });
}

function getInitials(displayName: string, username: string): string {
  const source = (displayName || username || '?').trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

function defaultScopesForRole(role: AuthRole): ApiTokenScope[] {
  const rank = ROLE_ORDER[role];
  const scopes: ApiTokenScope[] = ['studio:read'];
  if (rank >= ROLE_ORDER.reviewer) scopes.push('mcp:call');
  if (rank >= ROLE_ORDER.creator) scopes.push('studio:write');
  return scopes;
}

function severityBadgeVariant(severity: string): BadgeProps['variant'] {
  if (severity === 'error') return 'destructive';
  if (severity === 'warning') return 'warning';
  return 'info';
}

function httpStatusBadgeVariant(status: number | null): BadgeProps['variant'] {
  if (status === null) return 'secondary';
  if (status >= 500) return 'destructive';
  if (status >= 400) return 'warning';
  if (status >= 300) return 'info';
  return 'success';
}

function deliveryStatusVariant(status: string | null | undefined): BadgeProps['variant'] {
  const s = (status ?? '').toLowerCase();
  if (!s) return 'secondary';
  if (s === 'delivered' || s === 'ok' || s === 'sent' || s === 'success') return 'success';
  if (s === 'failed' || s === 'error') return 'destructive';
  if (s === 'cooldown' || s === 'skipped' || s === 'rate_limited') return 'warning';
  return 'info';
}

function safePrettyJson(value: unknown): string {
  if (value === null || value === undefined) return 'null';
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return '""';
    try {
      return JSON.stringify(JSON.parse(trimmed), null, 2);
    } catch {
      return value;
    }
  }
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

function normalizeLegacyAuditEntry(entry: AuditEntry): AuditEventRecord {
  const lower = entry.action.toLowerCase();
  const severity: 'info' | 'warning' | 'error' =
    lower.includes('error') || lower.includes('fatal')
      ? 'error'
      : lower.includes('fail') || lower.includes('delete') || lower.includes('revoke') || lower.includes('disable')
        ? 'warning'
        : 'info';
  const category = lower.startsWith('auth') || lower.startsWith('admin') || lower.includes('totp') || lower.includes('passkey')
    ? 'auth'
    : 'system';
  let parsedDetail: unknown = entry.detail;
  if (typeof entry.detail === 'string' && (entry.detail.startsWith('{') || entry.detail.startsWith('['))) {
    try {
      parsedDetail = JSON.parse(entry.detail);
    } catch {
      parsedDetail = entry.detail;
    }
  }
  return {
    id: entry.id,
    eventType: entry.action,
    category,
    severity,
    actorUserId: null,
    actorUsername: entry.actorUsername,
    method: null,
    path: entry.target,
    statusCode: null,
    durationMs: null,
    requestPayload: parsedDetail,
    responsePayload: null,
    ip: entry.ip,
    createdAt: entry.createdAt
  };
}

interface NotificationFormState {
  id: string | null;
  name: string;
  channel: NotificationChannel;
  enabled: boolean;
  endpointUrl: string;
  headersJson: string;
  events: string[];
  minSeverity: 'info' | 'warning' | 'error';
  cooldownSec: number;
}

const EMPTY_NOTIFICATION_FORM: NotificationFormState = {
  id: null,
  name: '',
  channel: 'in_app',
  enabled: true,
  endpointUrl: '',
  headersJson: '{}',
  events: ['character_done', 'asset_generated', 'api_error', 'threshold_exceeded', 'auth_failed'],
  minSeverity: 'info',
  cooldownSec: 30
};

export const SettingsCenterModal: React.FC<SettingsCenterModalProps> = ({
  open,
  onClose,
  initialSection,
  authState,
  onAuthRefresh,
  onLogout,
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
  const user = authState.user;
  const isAdmin = user?.role === 'admin';

  const webAuthnSupported = useMemo(() => {
    try {
      return browserSupportsWebAuthn();
    } catch {
      return false;
    }
  }, []);

  const visibleSections = useMemo(
    () => SECTION_DEFS.filter((s) => !s.adminOnly || isAdmin),
    [isAdmin]
  );

  const [activeSection, setActiveSection] = useState<SettingsSectionId>(initialSection ?? 'general');
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [bannerSuccess, setBannerSuccess] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [logoutBusy, setLogoutBusy] = useState(false);

  // Sync initialSection on open
  useEffect(() => {
    if (open && initialSection) {
      const allowed = SECTION_DEFS.find((s) => s.id === initialSection && (!s.adminOnly || isAdmin));
      setActiveSection(allowed ? initialSection : 'general');
    }
  }, [open, initialSection, isAdmin]);

  // Ensure non-admins cannot remain on admin-only sections
  useEffect(() => {
    const meta = SECTION_DEFS.find((s) => s.id === activeSection);
    if (meta?.adminOnly && !isAdmin) {
      setActiveSection('general');
    }
  }, [activeSection, isAdmin]);

  const clearFeedback = useCallback(() => {
    setBannerError(null);
    setBannerSuccess(null);
  }, []);

  const copyToClipboard = useCallback(async (text: string, key: string) => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 2200);
    } catch {
      setBannerError('Unable to copy to clipboard. Please select and copy manually.');
    }
  }, []);

  // ================= GENERAL & AUTH POLICY STATE =================
  const [settings, setSettings] = useState<AuthSettings>({
    requireLogin: authState.requireLogin,
    allowSelfRegistration: authState.allowSelfRegistration,
    defaultRole: 'viewer',
    sessionTtlHours: 168,
    studioTitle: authState.studioTitle || 'ModelScaper'
  });
  const [settingsLoading, setSettingsLoading] = useState(false);
  const [settingsSaving, setSettingsSaving] = useState(false);

  // ================= PROVIDERS & BUDGETS STATE =================
  const [selectedProviderId, setSelectedProviderId] = useState<string>(providers[0]?.id ?? '');
  const [showAddProvider, setShowAddProvider] = useState(false);
  const [showProviderSecrets, setShowProviderSecrets] = useState<Record<string, boolean>>({});
  const [providerTestResults, setProviderTestResults] = useState<Record<string, ProviderConnectionTestResult>>({});
  const [compareOp, setCompareOp] = useState<ProviderCapability>('text_to_3d');

  // Add external provider form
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

  // ================= SECURITY (PASSKEYS / TOTP / PASSWORD) STATE =================
  const [passkeys, setPasskeys] = useState<PasskeyRecord[]>([]);
  const [passkeysLoading, setPasskeysLoading] = useState(false);
  const [deviceName, setDeviceName] = useState('');
  const [passkeyEnrollBusy, setPasskeyEnrollBusy] = useState(false);
  const [revokingPasskeyId, setRevokingPasskeyId] = useState<string | null>(null);

  const [totpSetup, setTotpSetup] = useState<TotpSetupResponse | null>(null);
  const [totpSetupBusy, setTotpSetupBusy] = useState(false);
  const [totpVerifyCode, setTotpVerifyCode] = useState('');
  const [totpVerifyBusy, setTotpVerifyBusy] = useState(false);
  const [revealedRecoveryCodes, setRevealedRecoveryCodes] = useState<string[] | null>(null);
  const [showRegenerateForm, setShowRegenerateForm] = useState(false);
  const [regenCode, setRegenCode] = useState('');
  const [regenBusy, setRegenBusy] = useState(false);
  const [showDisableForm, setShowDisableForm] = useState(false);
  const [disablePassword, setDisablePassword] = useState('');
  const [disableCode, setDisableCode] = useState('');
  const [disableBusy, setDisableBusy] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [showChangePasswords, setShowChangePasswords] = useState(false);
  const [passwordBusy, setPasswordBusy] = useState(false);

  // ================= API & MCP TOKENS STATE =================
  const [tokens, setTokens] = useState<ApiTokenRecord[]>([]);
  const [tokensLoading, setTokensLoading] = useState(false);
  const [tokenName, setTokenName] = useState('');
  const [tokenScopes, setTokenScopes] = useState<ApiTokenScope[]>(() =>
    defaultScopesForRole(user?.role ?? 'viewer')
  );
  const [tokenExpiryDays, setTokenExpiryDays] = useState<'never' | '30' | '90' | '365'>('90');
  const [tokenCreateBusy, setTokenCreateBusy] = useState(false);
  const [newlyCreatedToken, setNewlyCreatedToken] = useState<CreateApiTokenResponse | null>(null);
  const [snippetFormat, setSnippetFormat] = useState<'mcp' | 'curl'>('mcp');
  const [revokingTokenId, setRevokingTokenId] = useState<string | null>(null);

  // ================= USERS & ROLES (ADMIN) STATE =================
  const [users, setUsers] = useState<AuthUser[]>([]);
  const [usersLoading, setUsersLoading] = useState(false);
  const [userSearch, setUserSearch] = useState('');
  const [showCreateUser, setShowCreateUser] = useState(false);
  const [newUserDisplayName, setNewUserDisplayName] = useState('');
  const [newUserUsername, setNewUserUsername] = useState('');
  const [newUserEmail, setNewUserEmail] = useState('');
  const [newUserPassword, setNewUserPassword] = useState('');
  const [showNewUserPassword, setShowNewUserPassword] = useState(false);
  const [newUserRole, setNewUserRole] = useState<AuthRole>('creator');
  const [createUserBusy, setCreateUserBusy] = useState(false);
  const [userActionId, setUserActionId] = useState<string | null>(null);
  const [confirmDeleteUserId, setConfirmDeleteUserId] = useState<string | null>(null);

  // ================= NOTIFICATION PROFILES (ADMIN) STATE =================
  const [notifProfiles, setNotifProfiles] = useState<NotificationProfile[]>([]);
  const [notifDeliveries, setNotifDeliveries] = useState<NotificationDelivery[]>([]);
  const [availableEvents, setAvailableEvents] = useState<NotificationEventMeta[]>(DEFAULT_NOTIFICATION_EVENTS);
  const [notifLoading, setNotifLoading] = useState(false);
  const [showNotifEditor, setShowNotifEditor] = useState(false);
  const [notifForm, setNotifForm] = useState<NotificationFormState>(EMPTY_NOTIFICATION_FORM);
  const [notifSaving, setNotifSaving] = useState(false);
  const [notifBusyId, setNotifBusyId] = useState<string | null>(null);
  const [confirmDeleteProfileId, setConfirmDeleteProfileId] = useState<string | null>(null);
  const [testAlertStatus, setTestAlertStatus] = useState<
    Record<string, { ok: boolean; label: string; detail?: string }>
  >({});

  // ================= AUDIT EVENTS (ADMIN) STATE =================
  const [auditEvents, setAuditEvents] = useState<AuditEventRecord[]>([]);
  const [auditStats, setAuditStats] = useState<AuditEventsResponse['stats']>({
    total: 0,
    errors24h: 0,
    lastEventAt: null
  });
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditCategory, setAuditCategory] = useState<(typeof AUDIT_CATEGORIES)[number]>('all');
  const [auditSeverity, setAuditSeverity] = useState<(typeof AUDIT_SEVERITIES)[number]>('all');
  const [auditSearch, setAuditSearch] = useState('');
  const [expandedEventIds, setExpandedEventIds] = useState<Record<number, boolean>>({});

  // Reset default token scopes when user role changes
  useEffect(() => {
    if (user?.role) {
      setTokenScopes(defaultScopesForRole(user.role));
    }
  }, [user?.role]);

  // Keep studio auth settings aligned with authState
  useEffect(() => {
    setSettings((prev) => ({
      ...prev,
      requireLogin: authState.requireLogin,
      allowSelfRegistration: authState.allowSelfRegistration,
      studioTitle: authState.studioTitle || prev.studioTitle || 'ModelScaper'
    }));
  }, [authState.requireLogin, authState.allowSelfRegistration, authState.studioTitle]);

  // ================= DATA LOADERS =================
  const loadSettings = useCallback(async () => {
    if (!isAdmin) return;
    setSettingsLoading(true);
    try {
      const res = await apiJson<AuthSettingsResponse>('/api/admin/settings');
      if (res.settings) {
        setSettings(res.settings);
      }
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Failed to load workspace settings.');
    } finally {
      setSettingsLoading(false);
    }
  }, [isAdmin]);

  const loadPasskeys = useCallback(async () => {
    if (!user) return;
    setPasskeysLoading(true);
    try {
      const data = await apiJson<PasskeyListResponse>('/api/auth/passkeys');
      setPasskeys(data.passkeys ?? []);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Failed to load passkeys.');
    } finally {
      setPasskeysLoading(false);
    }
  }, [user]);

  const loadTokens = useCallback(async () => {
    if (!user) return;
    setTokensLoading(true);
    try {
      const data = await apiJson<ApiTokenListResponse>('/api/auth/tokens');
      setTokens(data.tokens ?? []);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Failed to load API tokens.');
    } finally {
      setTokensLoading(false);
    }
  }, [user]);

  const loadUsers = useCallback(async () => {
    if (!isAdmin) return;
    setUsersLoading(true);
    try {
      const data = await apiJson<AdminUsersListResponse>('/api/admin/users');
      setUsers(data.users ?? []);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Failed to load users.');
    } finally {
      setUsersLoading(false);
    }
  }, [isAdmin]);

  const loadNotifications = useCallback(async () => {
    if (!isAdmin) return;
    setNotifLoading(true);
    try {
      const data = await apiJson<AdminNotificationsResponse>('/api/admin/notifications');
      setNotifProfiles(data.profiles ?? []);
      setNotifDeliveries(data.deliveries ?? []);
      if (Array.isArray(data.availableEvents) && data.availableEvents.length > 0) {
        setAvailableEvents(data.availableEvents);
      } else {
        setAvailableEvents(DEFAULT_NOTIFICATION_EVENTS);
      }
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Failed to load notification profiles.');
    } finally {
      setNotifLoading(false);
    }
  }, [isAdmin]);

  const loadAuditEvents = useCallback(
    async (opts?: { category?: string; severity?: string; search?: string }) => {
      if (!isAdmin) return;
      setAuditLoading(true);
      try {
        const params = new URLSearchParams({ limit: '150' });
        const cat = opts?.category ?? auditCategory;
        const sev = opts?.severity ?? auditSeverity;
        const q = (opts?.search ?? auditSearch).trim();
        if (cat && cat !== 'all') params.set('category', cat);
        if (sev && sev !== 'all') params.set('severity', sev);
        if (q) {
          params.set('search', q);
          params.set('q', q);
        }

        let res: AuditEventsResponse | (AuditListResponse & Partial<AuditEventsResponse>);
        try {
          res = await apiJson<AuditEventsResponse>(`/api/admin/audit-events?${params.toString()}`);
        } catch (err) {
          if (err instanceof ApiError && err.status === 404) {
            res = await apiJson<AuditListResponse & Partial<AuditEventsResponse>>(
              `/api/admin/audit?${params.toString()}`
            );
          } else {
            throw err;
          }
        }

        if (Array.isArray(res.events)) {
          setAuditEvents(res.events);
          setAuditStats(
            res.stats ?? {
              total: res.events.length,
              errors24h: res.events.filter((e) => e.severity === 'error').length,
              lastEventAt: res.events[0]?.createdAt ?? null
            }
          );
        } else if ('entries' in res && Array.isArray(res.entries)) {
          const normalized = res.entries.map(normalizeLegacyAuditEntry);
          const dayAgo = Date.now() - 24 * 60 * 60 * 1000;
          setAuditEvents(normalized);
          setAuditStats({
            total: normalized.length,
            errors24h: normalized.filter(
              (e) => e.severity === 'error' && new Date(e.createdAt).getTime() >= dayAgo
            ).length,
            lastEventAt: normalized[0]?.createdAt ?? null
          });
        } else {
          setAuditEvents([]);
          setAuditStats({ total: 0, errors24h: 0, lastEventAt: null });
        }
      } catch (err) {
        setBannerError(err instanceof Error ? err.message : 'Failed to load event audit log.');
      } finally {
        setAuditLoading(false);
      }
    },
    [isAdmin, auditCategory, auditSeverity, auditSearch]
  );

  // Trigger section-specific fetch on modal open or section change
  useEffect(() => {
    if (!open) return;
    clearFeedback();
    if (activeSection === 'general' && isAdmin) {
      void loadSettings();
    } else if (activeSection === 'security' && user) {
      void loadPasskeys();
    } else if (activeSection === 'tokens' && user) {
      void loadTokens();
    } else if (activeSection === 'users' && isAdmin) {
      void loadUsers();
    } else if (activeSection === 'notifications' && isAdmin) {
      void loadNotifications();
    } else if (activeSection === 'audit' && isAdmin) {
      void loadAuditEvents();
    }
  }, [
    open,
    activeSection,
    user,
    isAdmin,
    clearFeedback,
    loadSettings,
    loadPasskeys,
    loadTokens,
    loadUsers,
    loadNotifications,
    loadAuditEvents
  ]);

  // ================= DERIVED / MEMOIZED VALUES =================
  const selectedProvider = useMemo(
    () => providers.find((p) => p.id === selectedProviderId) ?? providers[0],
    [providers, selectedProviderId]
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

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) =>
        u.displayName.toLowerCase().includes(q) ||
        u.username.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.role.toLowerCase().includes(q)
    );
  }, [users, userSearch]);

  const filteredAuditEvents = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    return auditEvents.filter((ev) => {
      if (auditCategory !== 'all' && ev.category.toLowerCase() !== auditCategory) return false;
      if (auditSeverity !== 'all' && ev.severity !== auditSeverity) return false;
      if (!q) return true;
      const hay = [
        ev.eventType,
        ev.category,
        ev.severity,
        ev.actorUsername ?? '',
        ev.method ?? '',
        ev.path ?? '',
        ev.ip ?? '',
        String(ev.statusCode ?? ''),
        ev.createdAt,
        typeof ev.requestPayload === 'string' ? ev.requestPayload : JSON.stringify(ev.requestPayload ?? ''),
        typeof ev.responsePayload === 'string' ? ev.responsePayload : JSON.stringify(ev.responsePayload ?? '')
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [auditEvents, auditCategory, auditSeverity, auditSearch]);

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://localhost:4173';

  const mcpSnippet = useMemo(() => {
    const tokenVal = newlyCreatedToken?.rawToken ?? 'ms_pat_YOUR_PERSONAL_ACCESS_TOKEN';
    return JSON.stringify(
      {
        mcpServers: {
          modelscaper: {
            type: 'http',
            url: `${origin}/mcp`,
            headers: {
              Authorization: `Bearer ${tokenVal}`
            }
          }
        }
      },
      null,
      2
    );
  }, [newlyCreatedToken, origin]);

  const curlSnippet = useMemo(() => {
    const tokenVal = newlyCreatedToken?.rawToken ?? 'ms_pat_YOUR_PERSONAL_ACCESS_TOKEN';
    return `curl -H "Authorization: Bearer ${tokenVal}" "${origin}/api/auth/me"`;
  }, [newlyCreatedToken, origin]);

  const sdkSnippet = useMemo(
    () => `import { ProviderRegistry, type AssetProviderAdapter } from '@modelscaper/providers';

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
registry.register(new MyNewProviderAdapter());`,
    []
  );

  // ================= HANDLERS: GENERAL SETTINGS =================
  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    setSettingsSaving(true);
    try {
      const ttl = Math.max(1, Math.min(8760, Number(settings.sessionTtlHours) || 168));
      const payload: Partial<AuthSettings> = {
        requireLogin: settings.requireLogin,
        allowSelfRegistration: settings.allowSelfRegistration,
        defaultRole: settings.defaultRole,
        sessionTtlHours: ttl,
        studioTitle: settings.studioTitle.trim() || 'ModelScaper'
      };
      const res = await apiJson<AuthSettingsResponse>('/api/admin/settings', {
        method: 'PATCH',
        body: JSON.stringify(payload)
      });
      if (res.settings) {
        setSettings(res.settings);
      }
      setBannerSuccess('Workspace & authentication policy saved.');
      await onAuthRefresh();
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Failed to save workspace settings.');
    } finally {
      setSettingsSaving(false);
    }
  };

  // ================= HANDLERS: PROVIDERS =================
  const updateProvider = (id: string, updater: (prev: ProviderInstanceConfig) => ProviderInstanceConfig) => {
    onChangeProviders(
      providers.map((p) => (p.id === id ? { ...updater(p), updatedAt: new Date().toISOString() } : p))
    );
  };

  const handleTestProvider = async (cfg: ProviderInstanceConfig) => {
    const adapter = registry.get(cfg.adapterId);
    if (!adapter) return;
    const res = await adapter.testConnection(cfg);
    setProviderTestResults((prev) => ({ ...prev, [cfg.id]: res }));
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
    setSelectedProviderId(created.id);
    setNewApiKey('');
    setShowAddProvider(false);
    setBannerSuccess(`Provider "${created.displayName}" added.`);
  };

  const handleDeleteProvider = (id: string) => {
    const next = providers.filter((p) => p.id !== id);
    onChangeProviders(next);
    if (selectedProviderId === id && next[0]) setSelectedProviderId(next[0].id);
  };

  // ================= HANDLERS: SECURITY =================
  const handleSignOut = async () => {
    clearFeedback();
    setLogoutBusy(true);
    try {
      await onLogout();
      onClose();
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Failed to sign out.');
    } finally {
      setLogoutBusy(false);
    }
  };

  const handleAddPasskey = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    const label = deviceName.trim() || 'Studio Passkey';
    setPasskeyEnrollBusy(true);
    try {
      const options = await apiJson<PasskeyRegisterOptionsResponse>('/api/auth/passkeys/register/options', {
        method: 'POST',
        body: JSON.stringify({})
      });
      const attestation = await startRegistration({ optionsJSON: options });
      await apiJson<PasskeyVerifyResponse>('/api/auth/passkeys/register/verify', {
        method: 'POST',
        body: JSON.stringify({ response: attestation, deviceName: label })
      });
      setDeviceName('');
      setBannerSuccess(`Passkey "${label}" registered.`);
      await Promise.all([loadPasskeys(), Promise.resolve(onAuthRefresh())]);
    } catch (err) {
      if (err instanceof Error && (err.name === 'NotAllowedError' || err.name === 'AbortError')) {
        setBannerError('Passkey registration was cancelled or timed out.');
      } else {
        setBannerError(err instanceof Error ? err.message : 'Failed to register passkey.');
      }
    } finally {
      setPasskeyEnrollBusy(false);
    }
  };

  const handleRevokePasskey = async (id: string, label: string) => {
    clearFeedback();
    setRevokingPasskeyId(id);
    try {
      await apiJson<AuthOkResponse>(`/api/auth/passkeys/${encodeURIComponent(id)}`, {
        method: 'DELETE'
      });
      setBannerSuccess(`Passkey "${label}" revoked.`);
      await Promise.all([loadPasskeys(), Promise.resolve(onAuthRefresh())]);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Failed to revoke passkey.');
    } finally {
      setRevokingPasskeyId(null);
    }
  };

  const handleStartTotpSetup = async () => {
    clearFeedback();
    setTotpSetupBusy(true);
    try {
      const data = await apiJson<TotpSetupResponse>('/api/auth/totp/setup', {
        method: 'POST',
        body: JSON.stringify({})
      });
      setTotpSetup(data);
      setTotpVerifyCode('');
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Failed to start authenticator setup.');
    } finally {
      setTotpSetupBusy(false);
    }
  };

  const handleVerifyTotp = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    const cleaned = totpVerifyCode.replace(/\s+/g, '');
    if (cleaned.length < 6) {
      setBannerError('Enter the 6-digit code shown in your authenticator app.');
      return;
    }
    setTotpVerifyBusy(true);
    try {
      const data = await apiJson<TotpVerifyResponse>('/api/auth/totp/verify', {
        method: 'POST',
        body: JSON.stringify({ code: cleaned })
      });
      setTotpSetup(null);
      setTotpVerifyCode('');
      setRevealedRecoveryCodes(data.recoveryCodes);
      setBannerSuccess('Authenticator 2FA enabled! Save your 10 single-use recovery codes below.');
      await onAuthRefresh();
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Verification code rejected.');
    } finally {
      setTotpVerifyBusy(false);
    }
  };

  const handleRegenerateRecoveryCodes = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    const cleaned = regenCode.replace(/\s+/g, '');
    if (cleaned.length < 6) {
      setBannerError('Enter your current 6-digit authenticator code to regenerate recovery codes.');
      return;
    }
    setRegenBusy(true);
    try {
      const data = await apiJson<TotpVerifyResponse>('/api/auth/recovery-codes/regenerate', {
        method: 'POST',
        body: JSON.stringify({ code: cleaned })
      });
      setRevealedRecoveryCodes(data.recoveryCodes);
      setRegenCode('');
      setShowRegenerateForm(false);
      setBannerSuccess('New recovery codes generated. Previous unused codes are now invalidated.');
      await onAuthRefresh();
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Failed to regenerate recovery codes.');
    } finally {
      setRegenBusy(false);
    }
  };

  const handleDisableTotp = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    if (!disablePassword) {
      setBannerError('Enter your account password to disable 2FA.');
      return;
    }
    setDisableBusy(true);
    try {
      const cleanedCode = disableCode.replace(/\s+/g, '');
      await apiJson<AuthOkResponse>('/api/auth/totp/disable', {
        method: 'POST',
        body: JSON.stringify({
          password: disablePassword,
          ...(cleanedCode ? { code: cleanedCode } : {})
        })
      });
      setDisablePassword('');
      setDisableCode('');
      setShowDisableForm(false);
      setRevealedRecoveryCodes(null);
      setBannerSuccess('Authenticator 2FA has been disabled.');
      await onAuthRefresh();
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Could not disable 2FA.');
    } finally {
      setDisableBusy(false);
    }
  };

  const handleDownloadRecoveryCodes = () => {
    if (!revealedRecoveryCodes || !user) return;
    const lines = [
      `${authState.studioTitle || 'ModelScaper'} — Single-Use 2FA Recovery Codes`,
      `Account: ${user.displayName} (@${user.username})`,
      `Generated: ${new Date().toISOString()}`,
      '',
      'Store these codes in a password manager or secure offline vault.',
      'Each code can only be used once.',
      '',
      ...revealedRecoveryCodes
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `modelscaper-recovery-codes-${user.username}.txt`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    if (!currentPassword) {
      setBannerError('Enter your current password.');
      return;
    }
    if (newPassword.length < 8) {
      setBannerError('New password must be at least 8 characters.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setBannerError('New passwords do not match.');
      return;
    }
    setPasswordBusy(true);
    try {
      await apiJson<AuthOkResponse>('/api/auth/password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword })
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setBannerSuccess('Password updated successfully.');
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Failed to update password.');
    } finally {
      setPasswordBusy(false);
    }
  };

  // ================= HANDLERS: API & MCP TOKENS =================
  const toggleScope = (scope: ApiTokenScope) => {
    setTokenScopes((prev) =>
      prev.includes(scope) ? prev.filter((s) => s !== scope) : [...prev, scope]
    );
  };

  const handleCreateToken = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    const trimmedName = tokenName.trim();
    if (!trimmedName) {
      setBannerError('Give your token a descriptive name.');
      return;
    }
    if (tokenScopes.length === 0) {
      setBannerError('Select at least one permission scope.');
      return;
    }
    setTokenCreateBusy(true);
    try {
      const expiresInDays = tokenExpiryDays === 'never' ? null : Number(tokenExpiryDays);
      const created = await apiJson<CreateApiTokenResponse>('/api/auth/tokens', {
        method: 'POST',
        body: JSON.stringify({
          name: trimmedName,
          scopes: tokenScopes,
          expiresInDays
        })
      });
      setNewlyCreatedToken(created);
      setSnippetFormat('mcp');
      setTokenName('');
      setBannerSuccess(`Token "${created.token.name}" created. Copy it now — it will only be shown once.`);
      await loadTokens();
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Failed to create API token.');
    } finally {
      setTokenCreateBusy(false);
    }
  };

  const handleRevokeToken = async (id: string, name: string) => {
    clearFeedback();
    setRevokingTokenId(id);
    try {
      await apiJson<AuthOkResponse>(`/api/auth/tokens/${encodeURIComponent(id)}`, {
        method: 'DELETE'
      });
      setBannerSuccess(`Token "${name}" revoked.`);
      await loadTokens();
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Failed to revoke token.');
    } finally {
      setRevokingTokenId(null);
    }
  };

  // ================= HANDLERS: ADMIN USERS =================
  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    const displayName = newUserDisplayName.trim();
    const username = newUserUsername.trim();
    const email = newUserEmail.trim();
    if (!displayName || !username || !email) {
      setBannerError('Display name, username (or email), and email are required.');
      return;
    }
    if (newUserPassword.length < 8) {
      setBannerError('Initial password must be at least 8 characters.');
      return;
    }
    setCreateUserBusy(true);
    try {
      await apiJson<AuthUserResponse>('/api/admin/users', {
        method: 'POST',
        body: JSON.stringify({
          username,
          email,
          displayName,
          password: newUserPassword,
          role: newUserRole
        })
      });
      setNewUserDisplayName('');
      setNewUserUsername('');
      setNewUserEmail('');
      setNewUserPassword('');
      setNewUserRole('creator');
      setShowCreateUser(false);
      setBannerSuccess(`User ${username} created.`);
      await loadUsers();
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Failed to create user.');
    } finally {
      setCreateUserBusy(false);
    }
  };

  const handlePatchUser = async (
    targetUser: AuthUser,
    patch: { role?: AuthRole; status?: 'active' | 'disabled'; resetTotp?: boolean },
    successMsg: string
  ) => {
    clearFeedback();
    setUserActionId(targetUser.id);
    try {
      await apiJson<AuthUserResponse>(`/api/admin/users/${encodeURIComponent(targetUser.id)}`, {
        method: 'PATCH',
        body: JSON.stringify(patch)
      });
      setBannerSuccess(successMsg);
      await loadUsers();
      if (targetUser.id === user?.id) {
        await onAuthRefresh();
      }
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Failed to update user.');
    } finally {
      setUserActionId(null);
    }
  };

  const handleDeleteUser = async (targetUser: AuthUser) => {
    clearFeedback();
    setUserActionId(targetUser.id);
    try {
      await apiJson<AuthOkResponse>(`/api/admin/users/${encodeURIComponent(targetUser.id)}`, {
        method: 'DELETE'
      });
      setConfirmDeleteUserId(null);
      setBannerSuccess(`User @${targetUser.username} deleted.`);
      await loadUsers();
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Failed to delete user.');
    } finally {
      setUserActionId(null);
    }
  };

  // ================= HANDLERS: NOTIFICATION PROFILES =================
  const openNewNotificationEditor = () => {
    clearFeedback();
    setNotifForm({ ...EMPTY_NOTIFICATION_FORM });
    setShowNotifEditor(true);
  };

  const openEditNotificationEditor = (profile: NotificationProfile) => {
    clearFeedback();
    setNotifForm({
      id: profile.id,
      name: profile.name,
      channel: profile.channel,
      enabled: profile.enabled,
      endpointUrl: profile.endpointUrl ?? '',
      headersJson: JSON.stringify(profile.headers ?? {}, null, 2),
      events: [...(profile.events ?? [])],
      minSeverity: profile.minSeverity ?? 'info',
      cooldownSec: Number(profile.cooldownSec) || 0
    });
    setShowNotifEditor(true);
  };

  const toggleNotifEvent = (eventId: string) => {
    setNotifForm((prev) => ({
      ...prev,
      events: prev.events.includes(eventId)
        ? prev.events.filter((id) => id !== eventId)
        : [...prev.events, eventId]
    }));
  };

  const handleSaveNotificationProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    const trimmedName = notifForm.name.trim();
    if (!trimmedName) {
      setBannerError('Enter a name for the notification profile.');
      return;
    }
    const channelMeta = CHANNEL_META[notifForm.channel];
    const trimmedUrl = notifForm.endpointUrl.trim();
    if (channelMeta.needsEndpoint && !trimmedUrl) {
      setBannerError(`An Endpoint URL is required for ${channelMeta.label} profiles.`);
      return;
    }
    if (notifForm.events.length === 0) {
      setBannerError('Select at least one event trigger.');
      return;
    }

    let parsedHeaders: Record<string, string> = {};
    const rawHeaders = notifForm.headersJson.trim();
    if (rawHeaders) {
      try {
        const obj = JSON.parse(rawHeaders) as unknown;
        if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
          setBannerError('Custom Headers must be a valid JSON object, e.g. {"Authorization": "Bearer ..."}.');
          return;
        }
        parsedHeaders = Object.fromEntries(
          Object.entries(obj as Record<string, unknown>).map(([k, v]) => [k, String(v)])
        );
      } catch {
        setBannerError('Custom Headers contains invalid JSON.');
        return;
      }
    }

    setNotifSaving(true);
    try {
      const payload = {
        name: trimmedName,
        channel: notifForm.channel,
        enabled: notifForm.enabled,
        endpointUrl: channelMeta.needsEndpoint ? trimmedUrl : '',
        headers: parsedHeaders,
        events: notifForm.events,
        minSeverity: notifForm.minSeverity,
        cooldownSec: Math.max(0, Math.round(Number(notifForm.cooldownSec) || 0))
      };

      if (notifForm.id) {
        await apiJson<{ ok?: boolean; profile: NotificationProfile }>(
          `/api/admin/notifications/${encodeURIComponent(notifForm.id)}`,
          {
            method: 'PATCH',
            body: JSON.stringify(payload)
          }
        );
        setBannerSuccess(`Notification profile "${trimmedName}" updated.`);
      } else {
        await apiJson<{ ok?: boolean; profile: NotificationProfile }>('/api/admin/notifications', {
          method: 'POST',
          body: JSON.stringify(payload)
        });
        setBannerSuccess(`Notification profile "${trimmedName}" created.`);
      }
      setShowNotifEditor(false);
      await loadNotifications();
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Failed to save notification profile.');
    } finally {
      setNotifSaving(false);
    }
  };

  const handleToggleNotificationProfile = async (profile: NotificationProfile, enabled: boolean) => {
    clearFeedback();
    setNotifBusyId(profile.id);
    try {
      await apiJson<{ ok?: boolean; profile: NotificationProfile }>(
        `/api/admin/notifications/${encodeURIComponent(profile.id)}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ enabled })
        }
      );
      setNotifProfiles((prev) => prev.map((p) => (p.id === profile.id ? { ...p, enabled } : p)));
      setBannerSuccess(`Profile "${profile.name}" ${enabled ? 'enabled' : 'disabled'}.`);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Failed to update notification profile.');
    } finally {
      setNotifBusyId(null);
    }
  };

  const handleDeleteNotificationProfile = async (profile: NotificationProfile) => {
    clearFeedback();
    setNotifBusyId(profile.id);
    try {
      await apiJson<AuthOkResponse>(`/api/admin/notifications/${encodeURIComponent(profile.id)}`, {
        method: 'DELETE'
      });
      setConfirmDeleteProfileId(null);
      if (notifForm.id === profile.id) {
        setShowNotifEditor(false);
      }
      setBannerSuccess(`Notification profile "${profile.name}" deleted.`);
      await loadNotifications();
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Failed to delete notification profile.');
    } finally {
      setNotifBusyId(null);
    }
  };

  const handleSendTestAlert = async (profile: NotificationProfile) => {
    clearFeedback();
    setNotifBusyId(profile.id);
    try {
      const res = await apiJson<{
        ok?: boolean;
        status?: string;
        httpStatus?: number | null;
        message?: string;
        error?: string;
        delivery?: NotificationDelivery;
      }>(`/api/admin/notifications/${encodeURIComponent(profile.id)}/test`, {
        method: 'POST',
        body: JSON.stringify({})
      });
      const deliveryStatus = res.delivery?.status ?? res.status ?? (res.ok === false ? 'failed' : 'delivered');
      const isOk = res.ok !== false && deliveryStatus !== 'failed' && deliveryStatus !== 'error';
      const httpTag = res.delivery?.httpStatus ?? res.httpStatus;
      setTestAlertStatus((prev) => ({
        ...prev,
        [profile.id]: {
          ok: isOk,
          label: isOk ? `Test Delivered${httpTag ? ` (${httpTag})` : ''}` : `Test Failed${httpTag ? ` (${httpTag})` : ''}`,
          detail: res.delivery?.error ?? res.error ?? res.message
        }
      }));
      if (isOk) {
        setBannerSuccess(`Test alert sent via "${profile.name}".`);
      } else {
        setBannerError(res.delivery?.error || res.message || res.error || `Test alert failed for "${profile.name}".`);
      }
      await loadNotifications();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Test alert failed.';
      setTestAlertStatus((prev) => ({
        ...prev,
        [profile.id]: { ok: false, label: 'Test Failed', detail: msg }
      }));
      setBannerError(msg);
    } finally {
      setNotifBusyId(null);
    }
  };

  const toggleExpandAuditEvent = (id: number) => {
    setExpandedEventIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const activeMeta = SECTION_DEFS.find((s) => s.id === activeSection) ?? SECTION_DEFS[0];
  const ActiveIcon = activeMeta.icon;

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose();
      }}
    >
      <DialogContent
        aria-label="ModelScaper Settings Center"
        className="w-[min(1080px,96vw)] max-w-none h-[min(760px,90dvh)] p-0 gap-0 overflow-hidden"
      >
        <div className="flex h-full min-h-0 flex-col md:flex-row">
          {/* ================= MOBILE HORIZONTAL PILL NAV (< md) ================= */}
          <div className="flex flex-col border-b border-border bg-zinc-950/90 md:hidden">
            <div className="flex items-center gap-2 px-3 py-2 pr-12">
              <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-sky-500/30 bg-sky-500/10 text-sky-400">
                <Settings className="h-3.5 w-3.5" />
              </div>
              <div className="min-w-0">
                <div className="truncate text-xs font-semibold text-foreground">
                  {authState.studioTitle || 'ModelScaper'} Settings
                </div>
              </div>
              {user && (
                <Badge variant={ROLE_BADGE_VARIANT[user.role]} className="ml-auto">
                  {user.role}
                </Badge>
              )}
            </div>
            <div className="flex gap-1 overflow-x-auto px-2.5 pb-2">
              {visibleSections.map((sec) => {
                const Icon = sec.icon;
                const active = activeSection === sec.id;
                return (
                  <button
                    key={sec.id}
                    type="button"
                    onClick={() => {
                      setActiveSection(sec.id);
                      if (sec.id !== 'providers') setShowAddProvider(false);
                    }}
                    className={cn(
                      'inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer',
                      active
                        ? 'border-sky-500/50 bg-sky-500/15 text-foreground'
                        : 'border-border/70 bg-background/50 text-muted-foreground hover:bg-accent/50 hover:text-foreground'
                    )}
                  >
                    <Icon className={cn('h-3 w-3', active ? 'text-sky-400' : 'text-muted-foreground')} />
                    <span>{sec.shortLabel}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* ================= DESKTOP LEFT NAVIGATION SIDEBAR (md+) ================= */}
          <aside className="hidden md:flex w-[210px] shrink-0 border-r border-border bg-zinc-950/80 p-2.5 flex-col gap-3 overflow-y-auto">
            {/* Dialog Accessible Title & Brand Header */}
            <div className="flex items-center gap-2 px-1.5 pt-0.5 pb-1">
              <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-sky-500/30 bg-sky-500/10 text-sky-400">
                <Settings className="h-3.5 w-3.5" />
              </div>
              <div className="min-w-0">
                <DialogTitle className="truncate text-[13px] font-semibold leading-tight text-foreground">
                  Settings
                </DialogTitle>
                <DialogDescription className="truncate text-[10.5px] text-muted-foreground">
                  {authState.studioTitle || 'ModelScaper'}
                </DialogDescription>
              </div>
            </div>

            {/* Grouped Navigation */}
            <nav aria-label="Settings sections" className="flex flex-1 flex-col gap-3">
              {NAV_GROUPS.map((group) => {
                const items = visibleSections.filter((s) => s.group === group);
                if (items.length === 0) return null;
                return (
                  <div key={group} className="flex flex-col gap-0.5">
                    <div className="px-2 pb-0.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/75">
                      {group}
                    </div>
                    {items.map((sec) => {
                      const Icon = sec.icon;
                      const active = activeSection === sec.id;
                      const showStopDot = sec.id === 'budgets' && budgetPolicy.emergencyStopActive;
                      const countPill =
                        sec.id === 'providers'
                          ? providers.length
                          : sec.id === 'ai_llms'
                            ? llmProviders.length
                            : null;
                      return (
                        <button
                          key={sec.id}
                          type="button"
                          onClick={() => {
                            setActiveSection(sec.id);
                            if (sec.id !== 'providers') setShowAddProvider(false);
                          }}
                          className={cn(
                            'flex w-full items-center gap-2 rounded-md border px-2 py-1.5 text-left text-[11.5px] transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring',
                            active
                              ? 'border-border/90 bg-accent/90 font-medium text-foreground shadow-xs'
                              : 'border-transparent text-muted-foreground hover:bg-accent/40 hover:text-foreground'
                          )}
                        >
                          <Icon
                            className={cn(
                              'h-3.5 w-3.5 shrink-0',
                              active ? 'text-sky-400' : 'text-muted-foreground'
                            )}
                          />
                          <span className="min-w-0 flex-1 truncate">{sec.label}</span>
                          {showStopDot && (
                            <span
                              className="h-1.5 w-1.5 shrink-0 rounded-full bg-red-400"
                              title="Emergency stop active"
                            />
                          )}
                          {countPill !== null && (
                            <span className="rounded bg-muted/80 px-1 py-0.5 text-[9.5px] tabular-nums text-muted-foreground">
                              {countPill}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                );
              })}
            </nav>

            {/* Signed-in user compact footer */}
            {user && (
              <div className="mt-auto border-t border-border/70 pt-2">
                <div className="flex items-center gap-2 rounded-md px-1.5 py-1">
                  <div
                    className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-sky-500/35 bg-sky-500/12 text-[10px] font-semibold text-sky-300"
                    aria-hidden="true"
                  >
                    {getInitials(user.displayName, user.username)}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[11px] font-medium text-foreground">{user.displayName}</div>
                    <div className="truncate text-[10px] text-muted-foreground">@{user.username}</div>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="iconXs"
                    onClick={handleSignOut}
                    disabled={logoutBusy}
                    title="Sign Out"
                    aria-label="Sign Out"
                  >
                    {logoutBusy ? <Loader2 className="h-3 w-3 animate-spin" /> : <LogOut className="h-3 w-3" />}
                  </Button>
                </div>
              </div>
            )}
          </aside>

          {/* ================= RIGHT CONTENT PANE ================= */}
          <main className="flex-1 min-w-0 flex flex-col overflow-hidden bg-card/40">
            {/* Sticky Subsection Header */}
            <header className="shrink-0 flex items-center justify-between gap-3 border-b border-border/80 bg-card/90 px-4 py-2.5 pr-12 backdrop-blur-xs">
              <div className="flex min-w-0 items-center gap-2.5">
                <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-border/80 bg-muted/60 text-sky-400">
                  <ActiveIcon className="h-3.5 w-3.5" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h2 className="truncate text-[13.5px] font-semibold tracking-tight text-foreground">
                      {activeSection === 'providers' && showAddProvider
                        ? 'Add External Asset Provider'
                        : activeMeta.label}
                    </h2>
                    {activeMeta.adminOnly && <Badge variant="purple">Admin</Badge>}
                  </div>
                  <p className="truncate text-[11px] text-muted-foreground">{activeMeta.subtitle}</p>
                </div>
              </div>

              {/* Contextual Subsection Actions */}
              <div className="flex shrink-0 items-center gap-1.5">
                {activeSection === 'general' && isAdmin && (
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    onClick={() => void loadSettings()}
                    disabled={settingsLoading}
                  >
                    <RefreshCw className={cn('h-3 w-3', settingsLoading && 'animate-spin')} />
                    <span className="hidden sm:inline">Refresh</span>
                  </Button>
                )}

                {activeSection === 'providers' && (
                  <Button
                    type="button"
                    variant={showAddProvider ? 'outline' : 'default'}
                    size="xs"
                    onClick={() => setShowAddProvider((v) => !v)}
                  >
                    {showAddProvider ? (
                      <>
                        <ArrowLeft className="h-3 w-3" /> Back to Providers
                      </>
                    ) : (
                      <>
                        <Plus className="h-3 w-3" /> Add Provider
                      </>
                    )}
                  </Button>
                )}

                {activeSection === 'tokens' && user && (
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    onClick={() => void loadTokens()}
                    disabled={tokensLoading}
                  >
                    <RefreshCw className={cn('h-3 w-3', tokensLoading && 'animate-spin')} />
                    <span className="hidden sm:inline">Refresh</span>
                  </Button>
                )}

                {activeSection === 'users' && isAdmin && (
                  <>
                    <Button
                      type="button"
                      variant={showCreateUser ? 'active' : 'default'}
                      size="xs"
                      onClick={() => setShowCreateUser((v) => !v)}
                    >
                      {showCreateUser ? <X className="h-3 w-3" /> : <Plus className="h-3 w-3" />}
                      {showCreateUser ? 'Close' : 'Create User'}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="iconXs"
                      onClick={() => void loadUsers()}
                      disabled={usersLoading}
                      aria-label="Refresh users"
                    >
                      <RefreshCw className={cn('h-3 w-3', usersLoading && 'animate-spin')} />
                    </Button>
                  </>
                )}

                {activeSection === 'notifications' && isAdmin && (
                  <>
                    <Button
                      type="button"
                      variant={showNotifEditor ? 'outline' : 'default'}
                      size="xs"
                      onClick={() => {
                        if (showNotifEditor) {
                          setShowNotifEditor(false);
                        } else {
                          openNewNotificationEditor();
                        }
                      }}
                    >
                      {showNotifEditor ? <X className="h-3 w-3" /> : <Plus className="h-3 w-3" />}
                      {showNotifEditor ? 'Close Editor' : 'New Profile'}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="iconXs"
                      onClick={() => void loadNotifications()}
                      disabled={notifLoading}
                      aria-label="Refresh notifications"
                    >
                      <RefreshCw className={cn('h-3 w-3', notifLoading && 'animate-spin')} />
                    </Button>
                  </>
                )}

                {activeSection === 'audit' && isAdmin && (
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    onClick={() => void loadAuditEvents()}
                    disabled={auditLoading}
                  >
                    <RefreshCw className={cn('h-3 w-3', auditLoading && 'animate-spin')} />
                    <span>Refresh</span>
                  </Button>
                )}
              </div>
            </header>

            {/* Scrollable Body */}
            <div className="flex-1 overflow-y-auto p-4">
              <div className="flex flex-col gap-3">
                {/* Inline Feedback Banners */}
                {bannerError && (
                  <div
                    className="flex items-start gap-2 rounded-md border border-red-500/35 bg-red-500/10 px-2.5 py-2 text-xs text-red-300"
                    role="alert"
                  >
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span className="flex-1">{bannerError}</span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="iconXs"
                      className="h-5 w-5 text-red-300 hover:bg-red-500/20 hover:text-red-200"
                      onClick={() => setBannerError(null)}
                      aria-label="Dismiss error"
                    >
                      <X className="h-3 w-3" />
                    </Button>
                  </div>
                )}

                {bannerSuccess && (
                  <div
                    className="flex items-start gap-2 rounded-md border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-2 text-xs text-emerald-300"
                    role="status"
                  >
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span className="flex-1">{bannerSuccess}</span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="iconXs"
                      className="h-5 w-5 text-emerald-300 hover:bg-emerald-500/20 hover:text-emerald-200"
                      onClick={() => setBannerSuccess(null)}
                      aria-label="Dismiss notification"
                    >
                      <X className="h-3 w-3" />
                    </Button>
                  </div>
                )}

                {/* ==================== 1. GENERAL & AUTH POLICY ==================== */}
                {activeSection === 'general' && (
                  <>
                    {isAdmin ? (
                      <Card>
                        <CardHeader>
                          <CardTitle>
                            <span className="inline-flex items-center gap-1.5">
                              <Shield className="h-3.5 w-3.5 text-sky-400" /> Workspace &amp; Authentication Policy
                            </span>
                            {settingsLoading && (
                              <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />
                            )}
                          </CardTitle>
                        </CardHeader>
                        <CardContent>
                          <form onSubmit={handleSaveSettings} className="flex flex-col gap-2.5">
                            <div className="flex flex-col gap-1">
                              <Label htmlFor="ms-sc-studio-title">Studio Title</Label>
                              <Input
                                id="ms-sc-studio-title"
                                type="text"
                                placeholder="ModelScaper"
                                value={settings.studioTitle}
                                onChange={(e) =>
                                  setSettings((prev) => ({ ...prev, studioTitle: e.target.value }))
                                }
                                disabled={settingsSaving}
                              />
                              <span className="text-[10.5px] text-muted-foreground">
                                Shown in the studio header, sign-in screen, recovery codes &amp; alert envelopes.
                              </span>
                            </div>

                            <label
                              htmlFor="ms-sc-require-login"
                              className="flex cursor-pointer items-center justify-between gap-3 rounded-md border border-border/75 bg-background/60 px-2.5 py-2"
                            >
                              <div className="min-w-0">
                                <div className="text-xs font-semibold text-foreground">
                                  Require Login to Access Studio &amp; API
                                </div>
                                <div className="mt-0.5 text-[11px] leading-snug text-muted-foreground">
                                  When enabled, all studio views, asset endpoints, and MCP routes require an
                                  authenticated session or bearer token.
                                </div>
                              </div>
                              <Switch
                                id="ms-sc-require-login"
                                checked={settings.requireLogin}
                                onCheckedChange={(checked) =>
                                  setSettings((prev) => ({ ...prev, requireLogin: checked }))
                                }
                                disabled={settingsSaving}
                              />
                            </label>

                            <label
                              htmlFor="ms-sc-self-reg"
                              className="flex cursor-pointer items-center justify-between gap-3 rounded-md border border-border/75 bg-background/60 px-2.5 py-2"
                            >
                              <div className="min-w-0">
                                <div className="text-xs font-semibold text-foreground">Allow Self-Registration</div>
                                <div className="mt-0.5 text-[11px] leading-snug text-muted-foreground">
                                  Display a &ldquo;Create Account&rdquo; tab on the sign-in screen for new users.
                                </div>
                              </div>
                              <Switch
                                id="ms-sc-self-reg"
                                checked={settings.allowSelfRegistration}
                                onCheckedChange={(checked) =>
                                  setSettings((prev) => ({
                                    ...prev,
                                    allowSelfRegistration: checked
                                  }))
                                }
                                disabled={settingsSaving}
                              />
                            </label>

                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                              <div className="flex flex-col gap-1">
                                <Label htmlFor="ms-sc-default-role">Default Registration Role</Label>
                                <NativeSelect
                                  id="ms-sc-default-role"
                                  value={settings.defaultRole}
                                  onChange={(e) =>
                                    setSettings((prev) => ({
                                      ...prev,
                                      defaultRole: e.target.value as AuthRole
                                    }))
                                  }
                                  disabled={settingsSaving}
                                >
                                  <option value="viewer">Viewer (read-only)</option>
                                  <option value="reviewer">Reviewer</option>
                                  <option value="creator">Creator</option>
                                  <option value="admin">Admin</option>
                                </NativeSelect>
                              </div>

                              <div className="flex flex-col gap-1">
                                <Label htmlFor="ms-sc-ttl">Session TTL (hours)</Label>
                                <Input
                                  id="ms-sc-ttl"
                                  type="number"
                                  min={1}
                                  max={8760}
                                  value={settings.sessionTtlHours}
                                  onChange={(e) =>
                                    setSettings((prev) => ({
                                      ...prev,
                                      sessionTtlHours: Number(e.target.value)
                                    }))
                                  }
                                  disabled={settingsSaving}
                                />
                              </div>
                            </div>

                            <div className="flex justify-end pt-1">
                              <Button type="submit" variant="default" size="sm" disabled={settingsSaving}>
                                {settingsSaving ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <Save className="h-3.5 w-3.5" />
                                )}
                                {settingsSaving ? 'Saving…' : 'Save Workspace Policy'}
                              </Button>
                            </div>
                          </form>
                        </CardContent>
                      </Card>
                    ) : (
                      <Card>
                        <CardHeader>
                          <CardTitle>
                            <span>Workspace Policy Summary</span>
                            <Badge variant="secondary">Read-only</Badge>
                          </CardTitle>
                        </CardHeader>
                        <CardContent className="gap-2">
                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                            <div className="rounded-md border border-border/75 bg-background/60 p-2.5">
                              <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                                Studio Title
                              </div>
                              <div className="mt-1 text-xs font-semibold text-foreground">
                                {authState.studioTitle || 'ModelScaper'}
                              </div>
                            </div>
                            <div className="rounded-md border border-border/75 bg-background/60 p-2.5">
                              <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                                Require Login
                              </div>
                              <div className="mt-1">
                                <Badge variant={authState.requireLogin ? 'success' : 'warning'}>
                                  {authState.requireLogin ? 'Enforced' : 'Open Access'}
                                </Badge>
                              </div>
                            </div>
                            <div className="rounded-md border border-border/75 bg-background/60 p-2.5">
                              <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                                Self-Registration
                              </div>
                              <div className="mt-1">
                                <Badge variant={authState.allowSelfRegistration ? 'info' : 'secondary'}>
                                  {authState.allowSelfRegistration ? 'Enabled' : 'Admin Invite Only'}
                                </Badge>
                              </div>
                            </div>
                          </div>
                          <p className="text-[11px] text-muted-foreground">
                            Sign in with an Admin account to modify workspace authentication policy, manage team
                            roles, configure alert profiles, or inspect audit logs.
                          </p>
                        </CardContent>
                      </Card>
                    )}

                    {/* Quick Workspace Status Strip */}
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                      <Card className="p-2.5">
                        <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                          3D &amp; Audio Adapters
                        </div>
                        <div className="mt-0.5 text-sm font-semibold tabular-nums text-foreground">
                          {providers.filter((p) => p.enabled).length} / {providers.length} enabled
                        </div>
                        <button
                          type="button"
                          onClick={() => setActiveSection('providers')}
                          className="mt-1 text-[11px] text-sky-400 hover:underline cursor-pointer"
                        >
                          Configure providers &rarr;
                        </button>
                      </Card>
                      <Card className="p-2.5">
                        <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                          AI LLM Key Profiles
                        </div>
                        <div className="mt-0.5 text-sm font-semibold tabular-nums text-foreground">
                          {llmProviders.filter((p) => p.enabled).length} / {llmProviders.length} active
                        </div>
                        <button
                          type="button"
                          onClick={() => setActiveSection('ai_llms')}
                          className="mt-1 text-[11px] text-sky-400 hover:underline cursor-pointer"
                        >
                          Open AI &amp; Token Ledger &rarr;
                        </button>
                      </Card>
                      <Card className="p-2.5">
                        <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                          Paid Job Guardrails
                        </div>
                        <div className="mt-0.5 flex items-center gap-1.5 text-sm font-semibold text-foreground">
                          <Badge variant={budgetPolicy.emergencyStopActive ? 'destructive' : 'success'}>
                            {budgetPolicy.emergencyStopActive ? 'STOP ACTIVE' : `${budgetPolicy.currency} Limits On`}
                          </Badge>
                        </div>
                        <button
                          type="button"
                          onClick={() => setActiveSection('budgets')}
                          className="mt-1 text-[11px] text-sky-400 hover:underline cursor-pointer"
                        >
                          Review spend caps &rarr;
                        </button>
                      </Card>
                    </div>
                  </>
                )}

                {/* ==================== 2. 3D & AUDIO PROVIDERS ==================== */}
                {activeSection === 'providers' && (
                  <>
                    {showAddProvider ? (
                      <div className="flex flex-col gap-2.5">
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
                                <span className="text-[11px] text-muted-foreground">
                                  Quick-fill Custom Provider Presets:
                                </span>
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
                              <Button variant="outline" size="sm" onClick={() => setShowAddProvider(false)}>
                                Cancel
                              </Button>
                              <Button variant="default" size="sm" onClick={handleAddProvider}>
                                <Plus className="h-3.5 w-3.5" /> Save Provider Instance
                              </Button>
                            </div>
                          </CardContent>
                        </Card>
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 items-start gap-3 lg:grid-cols-[220px_1fr]">
                        {/* Provider List */}
                        <div className="flex flex-col gap-1.5">
                          {providers.map((p) => {
                            const ad = registry.get(p.adapterId);
                            const active = selectedProvider?.id === p.id;
                            const isGnm = p.adapterId === 'google_gnm';
                            const isNoAuth =
                              ad?.meta.authType === 'none' || p.adapterId === 'local_procedural' || isGnm;
                            const hasKey = isNoAuth || Object.values(p.secrets).some((v) => v.trim().length > 0);
                            return (
                              <div
                                key={p.id}
                                role="button"
                                tabIndex={0}
                                onClick={() => setSelectedProviderId(p.id)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault();
                                    setSelectedProviderId(p.id);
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
                                  <span className="truncate text-xs font-semibold text-foreground">
                                    {p.displayName}
                                  </span>
                                  <Badge variant={p.enabled ? 'success' : 'secondary'}>
                                    {p.enabled ? 'Enabled' : 'Off'}
                                  </Badge>
                                </div>
                                <div className="flex flex-wrap gap-1">
                                  <Badge variant="info">{ad?.meta.category.replace('_', ' ') ?? 'custom'}</Badge>
                                  <Badge variant={hasKey ? 'success' : 'warning'}>
                                    {isGnm
                                      ? 'Google GNM · Built-in Local'
                                      : isNoAuth
                                        ? 'Built-in Local'
                                        : hasKey
                                          ? 'Key Set'
                                          : 'No Key Yet'}
                                  </Badge>
                                </div>
                              </div>
                            );
                          })}

                          <Button
                            variant="outline"
                            size="sm"
                            className="mt-0.5 w-full"
                            onClick={() => setShowAddProvider(true)}
                          >
                            <Plus className="h-3.5 w-3.5" /> Add External Provider
                          </Button>
                        </div>

                        {/* Selected Provider Detail */}
                        {selectedProvider && selectedAdapter && (
                          <div className="flex flex-col gap-2.5">
                            <Card>
                              <CardContent className="gap-2 pt-2.5">
                                <div className="flex flex-wrap items-start justify-between gap-2">
                                  <div className="min-w-0">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <span className="text-[13.5px] font-semibold text-foreground">
                                        {selectedProvider.displayName}
                                      </span>
                                      {selectedProvider.adapterId === 'google_gnm' && (
                                        <Badge variant="success">Built-in Local · No API Key</Badge>
                                      )}
                                      {selectedProvider.adapterId === 'local_procedural' && (
                                        <Badge variant="success">Built-in Local</Badge>
                                      )}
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
                                          updateProvider(selectedProvider.id, (prev) => ({
                                            ...prev,
                                            enabled: checked
                                          }))
                                        }
                                        aria-label={`Enable ${selectedProvider.displayName}`}
                                      />
                                      <span
                                        className={selectedProvider.enabled ? 'font-medium text-emerald-400' : ''}
                                      >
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
                                        updateProvider(selectedProvider.id, (prev) => ({
                                          ...prev,
                                          baseUrl: e.target.value
                                        }))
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
                                    const visible = showProviderSecrets[`${selectedProvider.id}_${field.key}`];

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
                                              onChange={(e) => {
                                                const val = e.target.value;
                                                updateProvider(selectedProvider.id, (prev) => ({
                                                  ...prev,
                                                  enabled: val.trim() ? true : prev.enabled,
                                                  secrets: { ...prev.secrets, [field.key]: val }
                                                }));
                                              }}
                                            />
                                            <Button
                                              type="button"
                                              variant="outline"
                                              size="icon"
                                              className="shrink-0"
                                              onClick={() =>
                                                setShowProviderSecrets((prev) => ({
                                                  ...prev,
                                                  [`${selectedProvider.id}_${field.key}`]: !visible
                                                }))
                                              }
                                              title="Toggle visibility"
                                              aria-label="Toggle visibility"
                                            >
                                              {visible ? (
                                                <EyeOff className="h-3.5 w-3.5" />
                                              ) : (
                                                <Eye className="h-3.5 w-3.5" />
                                              )}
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
                                                    field.type === 'number'
                                                      ? Number(e.target.value)
                                                      : e.target.value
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
                                    Browser mode: keys stay local to this browser and are stripped from project
                                    backups.
                                  </span>
                                  <Button
                                    variant="default"
                                    size="sm"
                                    onClick={() => void handleTestProvider(selectedProvider)}
                                  >
                                    <CheckCircle2 className="h-3.5 w-3.5" /> Validate &amp; Test Adapter
                                  </Button>
                                </div>

                                {providerTestResults[selectedProvider.id] && (
                                  <div
                                    className={cn(
                                      'rounded-md border px-2.5 py-2 text-xs',
                                      providerTestResults[selectedProvider.id].ok
                                        ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
                                        : 'border-red-500/40 bg-red-500/10 text-red-300'
                                    )}
                                  >
                                    {providerTestResults[selectedProvider.id].message}
                                  </div>
                                )}
                              </CardContent>
                            </Card>

                            {selectedAdapter.meta.priceTable.length > 0 && (
                              <Card>
                                <CardHeader>
                                  <CardTitle>
                                    <span>
                                      Reference Price Table (Updated {selectedAdapter.meta.priceTableUpdatedAt})
                                    </span>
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
                    )}
                  </>
                )}

                {/* ==================== 3. AI LLMs & TOKEN LEDGER ==================== */}
                {activeSection === 'ai_llms' && (
                  <AiProvidersSettingsTab
                    providers={llmProviders}
                    onChangeProviders={onChangeLlmProviders}
                    thresholdPolicy={thresholdPolicy}
                    onChangeThresholdPolicy={onChangeThresholdPolicy}
                    ledger={tokenLedger}
                  />
                )}

                {/* ==================== 4. COSTS & BUDGETS ==================== */}
                {activeSection === 'budgets' && (
                  <>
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
                            {budgetPolicy.emergencyStopActive
                              ? 'EMERGENCY STOP ACTIVE'
                              : 'Emergency Stop All Paid Jobs'}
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
                          <span>Side-by-Side Cost Comparison</span>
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
                                  <td className="px-2.5 py-1.5 tabular-nums text-muted-foreground">
                                    ~{c.estimatedSeconds}s
                                  </td>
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
                  </>
                )}

                {/* ==================== 5. PASSKEYS & 2FA OTP ==================== */}
                {activeSection === 'security' && (
                  <>
                    {!user ? (
                      <Card>
                        <CardHeader>
                          <CardTitle>Not Signed In</CardTitle>
                        </CardHeader>
                        <CardContent>
                          <p className="text-xs text-muted-foreground">
                            You are currently accessing the studio without an authenticated user session. Sign in to
                            manage WebAuthn passkeys, Authenticator 2FA, and account password.
                          </p>
                        </CardContent>
                      </Card>
                    ) : (
                      <>
                        {/* Account Summary Card */}
                        <Card>
                          <CardContent className="flex-row flex-wrap items-center justify-between gap-2.5 py-2.5">
                            <div className="flex min-w-0 items-center gap-2.5">
                              <div
                                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-sky-500/35 bg-sky-500/12 text-xs font-semibold text-sky-300"
                                aria-hidden="true"
                              >
                                {getInitials(user.displayName, user.username)}
                              </div>
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-foreground">
                                  <span>{user.displayName}</span>
                                  <Badge variant={ROLE_BADGE_VARIANT[user.role]}>{user.role.toUpperCase()}</Badge>
                                  <Badge variant={user.totpEnabled ? 'success' : 'warning'}>
                                    {user.totpEnabled ? '2FA Active' : '2FA Off'}
                                  </Badge>
                                </div>
                                <div className="mt-0.5 truncate text-[11px] text-muted-foreground">
                                  @{user.username} &middot; {user.email} &middot; {user.passkeyCount}{' '}
                                  {user.passkeyCount === 1 ? 'passkey' : 'passkeys'}
                                </div>
                              </div>
                            </div>
                            <Button
                              type="button"
                              variant="destructive"
                              size="sm"
                              onClick={handleSignOut}
                              disabled={logoutBusy}
                            >
                              {logoutBusy ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <LogOut className="h-3.5 w-3.5" />
                              )}
                              Sign Out
                            </Button>
                          </CardContent>
                        </Card>

                        {/* WebAuthn Passkeys */}
                        <Card>
                          <CardHeader>
                            <CardTitle>
                              <span className="inline-flex items-center gap-1.5">
                                <Fingerprint className="h-3.5 w-3.5 text-sky-400" /> WebAuthn Passkeys
                              </span>
                              <Badge variant="info">{passkeys.length} registered</Badge>
                            </CardTitle>
                          </CardHeader>
                          <CardContent className="gap-2">
                            <p className="text-[11px] leading-snug text-muted-foreground">
                              Sign in passwordless with Touch ID, Face ID, Windows Hello, iCloud Keychain, or a
                              hardware security key (YubiKey).
                            </p>

                            {!webAuthnSupported ? (
                              <div className="flex items-center gap-2 rounded-md border border-amber-500/35 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-300">
                                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                                <span>
                                  This browser or context does not support WebAuthn Passkeys (HTTPS or localhost
                                  required).
                                </span>
                              </div>
                            ) : (
                              <form
                                onSubmit={handleAddPasskey}
                                className="flex flex-col gap-1.5 sm:flex-row sm:items-center"
                              >
                                <Input
                                  type="text"
                                  placeholder="Device label (e.g. MacBook Touch ID, iPhone Passkey)"
                                  value={deviceName}
                                  onChange={(e) => setDeviceName(e.target.value)}
                                  disabled={passkeyEnrollBusy}
                                />
                                <Button
                                  type="submit"
                                  variant="default"
                                  size="sm"
                                  className="shrink-0"
                                  disabled={passkeyEnrollBusy}
                                >
                                  {passkeyEnrollBusy ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                  ) : (
                                    <Plus className="h-3.5 w-3.5" />
                                  )}
                                  {passkeyEnrollBusy ? 'Waiting for Device…' : 'Add Passkey'}
                                </Button>
                              </form>
                            )}

                            {passkeysLoading ? (
                              <div className="flex items-center justify-center gap-2 rounded-md border border-dashed border-border/70 py-4 text-xs text-muted-foreground">
                                <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading passkeys…
                              </div>
                            ) : passkeys.length === 0 ? (
                              <div className="rounded-md border border-dashed border-border/70 py-3.5 text-center text-[11.5px] text-muted-foreground">
                                No passkeys enrolled yet. Add one above for instant one-touch sign-in.
                              </div>
                            ) : (
                              <div className="flex flex-col gap-1.5">
                                {passkeys.map((pk) => (
                                  <div
                                    key={pk.id}
                                    className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border/70 bg-background/60 px-2.5 py-2"
                                  >
                                    <div className="min-w-0 flex-1">
                                      <div className="flex flex-wrap items-center gap-1.5 text-xs font-medium text-foreground">
                                        <Fingerprint className="h-3.5 w-3.5 shrink-0 text-sky-400" />
                                        <span>{pk.deviceName || 'Unnamed Passkey'}</span>
                                        <Badge variant="secondary">{pk.deviceType}</Badge>
                                        {pk.backedUp && <Badge variant="success">Synced</Badge>}
                                      </div>
                                      <div className="mt-0.5 text-[10.5px] text-muted-foreground">
                                        Added {formatDateTime(pk.createdAt)} &middot; Last used{' '}
                                        {formatDateTime(pk.lastUsedAt)}
                                      </div>
                                    </div>
                                    <Button
                                      type="button"
                                      variant="destructive"
                                      size="xs"
                                      onClick={() => handleRevokePasskey(pk.id, pk.deviceName || 'Passkey')}
                                      disabled={revokingPasskeyId === pk.id}
                                    >
                                      {revokingPasskeyId === pk.id ? (
                                        <Loader2 className="h-3 w-3 animate-spin" />
                                      ) : (
                                        <Trash2 className="h-3 w-3" />
                                      )}
                                      Revoke
                                    </Button>
                                  </div>
                                ))}
                              </div>
                            )}
                          </CardContent>
                        </Card>

                        {/* Authenticator App (TOTP 2FA) */}
                        <Card>
                          <CardHeader>
                            <CardTitle>
                              <span className="inline-flex items-center gap-1.5">
                                <QrCode className="h-3.5 w-3.5 text-sky-400" /> Authenticator App (TOTP 2FA)
                              </span>
                              <Badge variant={user.totpEnabled ? 'success' : 'warning'}>
                                {user.totpEnabled ? 'Enabled' : 'Not Configured'}
                              </Badge>
                            </CardTitle>
                          </CardHeader>

                          <CardContent className="gap-2.5">
                            {revealedRecoveryCodes && (
                              <div className="flex flex-col gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-2.5">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-300">
                                    <ShieldAlert className="h-4 w-4 shrink-0" />
                                    <span>Save Your 10 Single-Use Recovery Codes</span>
                                  </div>
                                  <div className="flex flex-wrap gap-1.5">
                                    <Button
                                      type="button"
                                      variant="outline"
                                      size="xs"
                                      onClick={() =>
                                        copyToClipboard(revealedRecoveryCodes.join('\n'), 'recovery-codes')
                                      }
                                    >
                                      {copiedKey === 'recovery-codes' ? (
                                        <Check className="h-3 w-3 text-emerald-400" />
                                      ) : (
                                        <Copy className="h-3 w-3" />
                                      )}
                                      {copiedKey === 'recovery-codes' ? 'Copied!' : 'Copy All'}
                                    </Button>
                                    <Button
                                      type="button"
                                      variant="outline"
                                      size="xs"
                                      onClick={handleDownloadRecoveryCodes}
                                    >
                                      <Download className="h-3 w-3" /> Download .txt
                                    </Button>
                                  </div>
                                </div>
                                <p className="text-[11px] leading-snug text-amber-200/90">
                                  Store these codes safely now — they will not be shown again. Each code grants
                                  one-time sign-in access if you lose your authenticator app.
                                </p>
                                <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-5">
                                  {revealedRecoveryCodes.map((code) => (
                                    <code
                                      key={code}
                                      className="rounded border border-amber-500/30 bg-background/90 px-2 py-1 text-center font-mono text-[11px] font-semibold tracking-wider text-foreground"
                                    >
                                      {code}
                                    </code>
                                  ))}
                                </div>
                                <div className="flex justify-end">
                                  <Button
                                    type="button"
                                    variant="success"
                                    size="xs"
                                    onClick={() => setRevealedRecoveryCodes(null)}
                                  >
                                    <CheckCircle2 className="h-3 w-3" /> I&apos;ve Saved My Codes
                                  </Button>
                                </div>
                              </div>
                            )}

                            {!user.totpEnabled ? (
                              totpSetup ? (
                                <div className="flex flex-col gap-3 rounded-lg border border-border/80 bg-background/60 p-3 sm:flex-row sm:items-start">
                                  <div className="mx-auto shrink-0 rounded-lg border border-border bg-white p-2 sm:mx-0">
                                    <img
                                      src={`data:image/svg+xml;utf8,${encodeURIComponent(totpSetup.qrSvg)}`}
                                      alt="TOTP QR Code"
                                      width={176}
                                      height={176}
                                      className="block"
                                    />
                                  </div>
                                  <div className="flex min-w-0 flex-1 flex-col gap-2">
                                    <div className="text-xs font-semibold text-foreground">
                                      1. Scan QR code with your authenticator app
                                    </div>
                                    <p className="text-[11px] leading-snug text-muted-foreground">
                                      Use 1Password, Apple Passwords, Google Authenticator, or Authy. Manual Base32
                                      secret:
                                    </p>
                                    <div className="flex flex-wrap items-center gap-1.5 rounded-md border border-border/80 bg-muted/60 px-2 py-1.5">
                                      <code className="min-w-0 flex-1 break-all font-mono text-[11px] text-sky-300">
                                        {totpSetup.secret}
                                      </code>
                                      <Button
                                        type="button"
                                        variant="outline"
                                        size="xs"
                                        onClick={() => copyToClipboard(totpSetup.secret, 'totp-secret')}
                                      >
                                        {copiedKey === 'totp-secret' ? (
                                          <Check className="h-3 w-3 text-emerald-400" />
                                        ) : (
                                          <Copy className="h-3 w-3" />
                                        )}
                                        {copiedKey === 'totp-secret' ? 'Copied' : 'Copy Key'}
                                      </Button>
                                    </div>

                                    <form onSubmit={handleVerifyTotp} className="mt-0.5 flex flex-col gap-1.5">
                                      <Label htmlFor="ms-sc-totp-verify">2. Enter 6-digit verification code</Label>
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        <Input
                                          id="ms-sc-totp-verify"
                                          className="w-36 text-center font-mono tracking-[0.2em]"
                                          type="text"
                                          inputMode="numeric"
                                          autoComplete="one-time-code"
                                          placeholder="000000"
                                          maxLength={8}
                                          value={totpVerifyCode}
                                          onChange={(e) => setTotpVerifyCode(e.target.value)}
                                          disabled={totpVerifyBusy}
                                        />
                                        <Button type="submit" variant="default" size="sm" disabled={totpVerifyBusy}>
                                          {totpVerifyBusy ? (
                                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                          ) : (
                                            <ShieldCheck className="h-3.5 w-3.5" />
                                          )}
                                          Verify &amp; Enable 2FA
                                        </Button>
                                        <Button
                                          type="button"
                                          variant="outline"
                                          size="sm"
                                          onClick={() => {
                                            setTotpSetup(null);
                                            setTotpVerifyCode('');
                                          }}
                                          disabled={totpVerifyBusy}
                                        >
                                          Cancel
                                        </Button>
                                      </div>
                                    </form>
                                  </div>
                                </div>
                              ) : (
                                <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-md border border-border/70 bg-background/60 px-2.5 py-2">
                                  <div className="min-w-0 flex-1">
                                    <div className="text-xs font-semibold text-foreground">
                                      Protect password sign-in with 6-digit OTP codes
                                    </div>
                                    <div className="mt-0.5 text-[11px] text-muted-foreground">
                                      Generates an RFC 6238 QR code plus 10 single-use recovery codes.
                                    </div>
                                  </div>
                                  <Button
                                    type="button"
                                    variant="default"
                                    size="sm"
                                    onClick={handleStartTotpSetup}
                                    disabled={totpSetupBusy}
                                  >
                                    {totpSetupBusy ? (
                                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                    ) : (
                                      <QrCode className="h-3.5 w-3.5" />
                                    )}
                                    Set Up Authenticator App
                                  </Button>
                                </div>
                              )
                            ) : (
                              <div className="flex flex-col gap-2">
                                <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border/70 bg-background/60 px-2.5 py-2">
                                  <div className="min-w-0 flex-1">
                                    <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-foreground">
                                      <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                                      <span>Authenticator 2FA is active</span>
                                      <Badge variant={user.recoveryCodesRemaining <= 3 ? 'warning' : 'success'}>
                                        {user.recoveryCodesRemaining} recovery{' '}
                                        {user.recoveryCodesRemaining === 1 ? 'code' : 'codes'} left
                                      </Badge>
                                    </div>
                                    <div className="mt-0.5 text-[11px] text-muted-foreground">
                                      Password logins require a 6-digit authenticator code or a single-use recovery
                                      code.
                                    </div>
                                  </div>
                                  <div className="flex flex-wrap gap-1.5">
                                    <Button
                                      type="button"
                                      variant="outline"
                                      size="xs"
                                      onClick={() => {
                                        setShowRegenerateForm((v) => !v);
                                        setShowDisableForm(false);
                                      }}
                                    >
                                      <RefreshCw className="h-3 w-3" /> Regenerate Codes
                                    </Button>
                                    <Button
                                      type="button"
                                      variant="destructive"
                                      size="xs"
                                      onClick={() => {
                                        setShowDisableForm((v) => !v);
                                        setShowRegenerateForm(false);
                                      }}
                                    >
                                      <ShieldOff className="h-3 w-3" /> Disable 2FA
                                    </Button>
                                  </div>
                                </div>

                                {showRegenerateForm && (
                                  <form
                                    onSubmit={handleRegenerateRecoveryCodes}
                                    className="flex flex-col gap-2 rounded-md border border-border/80 bg-muted/40 p-2.5"
                                  >
                                    <div className="text-xs font-semibold text-foreground">
                                      Regenerate Recovery Codes (invalidates all previous unused codes)
                                    </div>
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <Input
                                        className="w-44 text-center font-mono tracking-[0.15em]"
                                        type="text"
                                        inputMode="numeric"
                                        autoComplete="one-time-code"
                                        placeholder="Current 6-digit OTP"
                                        maxLength={8}
                                        value={regenCode}
                                        onChange={(e) => setRegenCode(e.target.value)}
                                        disabled={regenBusy}
                                      />
                                      <Button type="submit" variant="default" size="sm" disabled={regenBusy}>
                                        {regenBusy ? (
                                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                        ) : (
                                          <RefreshCw className="h-3.5 w-3.5" />
                                        )}
                                        Regenerate
                                      </Button>
                                      <Button
                                        type="button"
                                        variant="outline"
                                        size="sm"
                                        onClick={() => {
                                          setShowRegenerateForm(false);
                                          setRegenCode('');
                                        }}
                                        disabled={regenBusy}
                                      >
                                        Cancel
                                      </Button>
                                    </div>
                                  </form>
                                )}

                                {showDisableForm && (
                                  <form
                                    onSubmit={handleDisableTotp}
                                    className="flex flex-col gap-2 rounded-md border border-red-500/35 bg-red-500/8 p-2.5"
                                  >
                                    <div className="text-xs font-semibold text-red-300">
                                      Confirm Disable Authenticator 2FA
                                    </div>
                                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                      <div className="flex flex-col gap-1">
                                        <Label htmlFor="ms-sc-disable-totp-pw">Current Password *</Label>
                                        <Input
                                          id="ms-sc-disable-totp-pw"
                                          type="password"
                                          autoComplete="current-password"
                                          placeholder="Enter your password"
                                          value={disablePassword}
                                          onChange={(e) => setDisablePassword(e.target.value)}
                                          disabled={disableBusy}
                                          required
                                        />
                                      </div>
                                      <div className="flex flex-col gap-1">
                                        <Label htmlFor="ms-sc-disable-totp-code">6-Digit OTP (optional)</Label>
                                        <Input
                                          id="ms-sc-disable-totp-code"
                                          type="text"
                                          inputMode="numeric"
                                          autoComplete="one-time-code"
                                          placeholder="000000"
                                          maxLength={8}
                                          value={disableCode}
                                          onChange={(e) => setDisableCode(e.target.value)}
                                          disabled={disableBusy}
                                        />
                                      </div>
                                    </div>
                                    <div className="flex justify-end gap-1.5">
                                      <Button
                                        type="button"
                                        variant="outline"
                                        size="xs"
                                        onClick={() => {
                                          setShowDisableForm(false);
                                          setDisablePassword('');
                                          setDisableCode('');
                                        }}
                                        disabled={disableBusy}
                                      >
                                        Cancel
                                      </Button>
                                      <Button type="submit" variant="destructive" size="xs" disabled={disableBusy}>
                                        {disableBusy ? (
                                          <Loader2 className="h-3 w-3 animate-spin" />
                                        ) : (
                                          <ShieldOff className="h-3 w-3" />
                                        )}
                                        Disable 2FA
                                      </Button>
                                    </div>
                                  </form>
                                )}
                              </div>
                            )}
                          </CardContent>
                        </Card>

                        {/* Change Password */}
                        <Card>
                          <CardHeader>
                            <CardTitle>
                              <span className="inline-flex items-center gap-1.5">
                                <Lock className="h-3.5 w-3.5 text-sky-400" /> Change Password
                              </span>
                              <Button
                                type="button"
                                variant="outline"
                                size="xs"
                                onClick={() => setShowChangePasswords((v) => !v)}
                              >
                                {showChangePasswords ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
                                {showChangePasswords ? 'Hide' : 'Show'}
                              </Button>
                            </CardTitle>
                          </CardHeader>
                          <CardContent>
                            <form onSubmit={handleChangePassword} className="flex flex-col gap-2">
                              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                                <div className="flex flex-col gap-1">
                                  <Label htmlFor="ms-sc-pw-current">Current Password</Label>
                                  <Input
                                    id="ms-sc-pw-current"
                                    type={showChangePasswords ? 'text' : 'password'}
                                    autoComplete="current-password"
                                    placeholder="Current password"
                                    value={currentPassword}
                                    onChange={(e) => setCurrentPassword(e.target.value)}
                                    disabled={passwordBusy}
                                    required
                                  />
                                </div>
                                <div className="flex flex-col gap-1">
                                  <Label htmlFor="ms-sc-pw-new">New Password (min 8 chars)</Label>
                                  <Input
                                    id="ms-sc-pw-new"
                                    type={showChangePasswords ? 'text' : 'password'}
                                    autoComplete="new-password"
                                    placeholder="New password"
                                    minLength={8}
                                    value={newPassword}
                                    onChange={(e) => setNewPassword(e.target.value)}
                                    disabled={passwordBusy}
                                    required
                                  />
                                </div>
                                <div className="flex flex-col gap-1">
                                  <Label htmlFor="ms-sc-pw-confirm">Confirm New Password</Label>
                                  <Input
                                    id="ms-sc-pw-confirm"
                                    type={showChangePasswords ? 'text' : 'password'}
                                    autoComplete="new-password"
                                    placeholder="Confirm password"
                                    minLength={8}
                                    value={confirmNewPassword}
                                    onChange={(e) => setConfirmNewPassword(e.target.value)}
                                    disabled={passwordBusy}
                                    required
                                  />
                                </div>
                              </div>
                              <div className="flex justify-end">
                                <Button type="submit" variant="default" size="sm" disabled={passwordBusy}>
                                  {passwordBusy ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                  ) : (
                                    <Save className="h-3.5 w-3.5" />
                                  )}
                                  Update Password
                                </Button>
                              </div>
                            </form>
                          </CardContent>
                        </Card>
                      </>
                    )}
                  </>
                )}

                {/* ==================== 6. API & MCP TOKENS ==================== */}
                {activeSection === 'tokens' && (
                  <>
                    {!user ? (
                      <Card>
                        <CardHeader>
                          <CardTitle>Sign In Required</CardTitle>
                        </CardHeader>
                        <CardContent>
                          <p className="text-xs text-muted-foreground">
                            Sign in to mint or revoke scoped API &amp; MCP personal access tokens.
                          </p>
                        </CardContent>
                      </Card>
                    ) : (
                      <>
                        {newlyCreatedToken && (
                          <div className="flex flex-col gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-300">
                                <CheckCircle2 className="h-4 w-4 shrink-0" />
                                <span>New Personal Access Token: {newlyCreatedToken.token.name}</span>
                              </div>
                              <Button
                                type="button"
                                variant="outline"
                                size="xs"
                                onClick={() => setNewlyCreatedToken(null)}
                              >
                                Done, Hide Token
                              </Button>
                            </div>

                            <p className="text-[11px] leading-snug text-emerald-200/90">
                              Copy this token now — ModelScaper only stores a cryptographic hash and cannot display
                              the raw secret again.
                            </p>

                            <div className="flex flex-wrap items-center gap-1.5 rounded-md border border-emerald-500/30 bg-background/85 px-2.5 py-1.5">
                              <code className="min-w-0 flex-1 break-all font-mono text-[11px] text-foreground">
                                {newlyCreatedToken.rawToken}
                              </code>
                              <Button
                                type="button"
                                variant="default"
                                size="xs"
                                onClick={() => copyToClipboard(newlyCreatedToken.rawToken, 'raw-token')}
                              >
                                {copiedKey === 'raw-token' ? (
                                  <Check className="h-3 w-3" />
                                ) : (
                                  <Copy className="h-3 w-3" />
                                )}
                                {copiedKey === 'raw-token' ? 'Copied!' : 'Copy Token'}
                              </Button>
                            </div>

                            <div className="mt-0.5 flex flex-wrap items-center justify-between gap-2">
                              <Tabs
                                value={snippetFormat}
                                onValueChange={(v) => setSnippetFormat(v as 'mcp' | 'curl')}
                              >
                                <TabsList>
                                  <TabsTrigger value="mcp" className="px-2.5">
                                    MCP / Claude Code JSON
                                  </TabsTrigger>
                                  <TabsTrigger value="curl" className="px-2.5">
                                    cURL Header
                                  </TabsTrigger>
                                </TabsList>
                              </Tabs>
                              <Button
                                type="button"
                                variant="outline"
                                size="xs"
                                onClick={() =>
                                  copyToClipboard(
                                    snippetFormat === 'mcp' ? mcpSnippet : curlSnippet,
                                    'token-snippet'
                                  )
                                }
                              >
                                {copiedKey === 'token-snippet' ? (
                                  <Check className="h-3 w-3 text-emerald-400" />
                                ) : (
                                  <Terminal className="h-3 w-3" />
                                )}
                                {copiedKey === 'token-snippet' ? 'Snippet Copied!' : 'Copy Snippet'}
                              </Button>
                            </div>

                            <pre className="m-0 overflow-x-auto rounded-md border border-border/80 bg-zinc-950 p-2.5 font-mono text-[11px] leading-relaxed text-sky-300">
                              <code>{snippetFormat === 'mcp' ? mcpSnippet : curlSnippet}</code>
                            </pre>
                          </div>
                        )}

                        <Card>
                          <CardHeader>
                            <CardTitle>
                              <span className="inline-flex items-center gap-1.5">
                                <KeyRound className="h-3.5 w-3.5 text-sky-400" /> Mint Scoped Personal Access Token
                              </span>
                              <Badge variant={ROLE_BADGE_VARIANT[user.role]}>Role: {user.role}</Badge>
                            </CardTitle>
                          </CardHeader>
                          <CardContent>
                            <form onSubmit={handleCreateToken} className="flex flex-col gap-2.5">
                              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                                <div className="flex flex-col gap-1">
                                  <Label htmlFor="ms-sc-tok-name">Token Name *</Label>
                                  <Input
                                    id="ms-sc-tok-name"
                                    type="text"
                                    placeholder="e.g. Claude Code MCP, CI Export Pipeline"
                                    value={tokenName}
                                    onChange={(e) => setTokenName(e.target.value)}
                                    disabled={tokenCreateBusy}
                                    required
                                  />
                                </div>
                                <div className="flex flex-col gap-1">
                                  <Label htmlFor="ms-sc-tok-expiry">Expiration</Label>
                                  <NativeSelect
                                    id="ms-sc-tok-expiry"
                                    value={tokenExpiryDays}
                                    onChange={(e) =>
                                      setTokenExpiryDays(e.target.value as 'never' | '30' | '90' | '365')
                                    }
                                    disabled={tokenCreateBusy}
                                  >
                                    <option value="30">30 days</option>
                                    <option value="90">90 days</option>
                                    <option value="365">365 days</option>
                                    <option value="never">Never expires</option>
                                  </NativeSelect>
                                </div>
                              </div>

                              <div className="flex flex-col gap-1.5">
                                <Label>Permission Scopes</Label>
                                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                                  {SCOPE_DEFS.filter((def) => !def.adminOnly || isAdmin).map((def) => {
                                    const allowed = ROLE_ORDER[user.role] >= ROLE_ORDER[def.minRole];
                                    const checked = allowed && tokenScopes.includes(def.scope);
                                    return (
                                      <label
                                        key={def.scope}
                                        className={cn(
                                          'flex items-start justify-between gap-2 rounded-md border px-2.5 py-2 transition-colors',
                                          checked
                                            ? 'border-sky-500/50 bg-sky-500/8'
                                            : 'border-border/75 bg-background/60 hover:bg-accent/40',
                                          !allowed ? 'cursor-not-allowed opacity-55' : 'cursor-pointer'
                                        )}
                                      >
                                        <div className="min-w-0">
                                          <div className="flex flex-wrap items-center gap-1.5">
                                            <code className="font-mono text-[11px] font-semibold text-foreground">
                                              {def.label}
                                            </code>
                                            {!allowed && <Badge variant="warning">Requires {def.minRole}+</Badge>}
                                          </div>
                                          <div className="mt-0.5 text-[10.5px] leading-snug text-muted-foreground">
                                            {def.description}
                                          </div>
                                        </div>
                                        <Switch
                                          checked={checked}
                                          disabled={!allowed || tokenCreateBusy}
                                          onCheckedChange={() => toggleScope(def.scope)}
                                          className="mt-0.5"
                                        />
                                      </label>
                                    );
                                  })}
                                </div>
                              </div>

                              <div className="flex justify-end">
                                <Button type="submit" variant="default" size="sm" disabled={tokenCreateBusy}>
                                  {tokenCreateBusy ? (
                                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                  ) : (
                                    <Key className="h-3.5 w-3.5" />
                                  )}
                                  {tokenCreateBusy ? 'Generating…' : 'Generate Token'}
                                </Button>
                              </div>
                            </form>
                          </CardContent>
                        </Card>

                        <Card>
                          <CardHeader>
                            <CardTitle>
                              <span>Active &amp; Revoked Tokens ({tokens.length})</span>
                            </CardTitle>
                          </CardHeader>
                          <CardContent>
                            {tokensLoading ? (
                              <div className="flex items-center justify-center gap-2 rounded-md border border-dashed border-border/70 py-4 text-xs text-muted-foreground">
                                <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading tokens…
                              </div>
                            ) : tokens.length === 0 ? (
                              <div className="rounded-md border border-dashed border-border/70 py-3.5 text-center text-[11.5px] text-muted-foreground">
                                No personal access tokens created yet. Generate one above to connect MCP or API
                                clients.
                              </div>
                            ) : (
                              <div className="flex flex-col gap-1.5">
                                {tokens.map((tok) => {
                                  const isRevoked = Boolean(tok.revokedAt);
                                  return (
                                    <div
                                      key={tok.id}
                                      className={cn(
                                        'flex flex-wrap items-center justify-between gap-2 rounded-md border border-border/70 bg-background/60 px-2.5 py-2',
                                        isRevoked && 'opacity-60'
                                      )}
                                    >
                                      <div className="min-w-0 flex-1">
                                        <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-foreground">
                                          <span>{tok.name}</span>
                                          <Badge variant="secondary" className="font-mono">
                                            {tok.tokenPrefix}…
                                          </Badge>
                                          {isRevoked && <Badge variant="warning">Revoked</Badge>}
                                        </div>
                                        <div className="mt-1 flex flex-wrap gap-1">
                                          {tok.scopes.map((s) => (
                                            <Badge key={s} variant="info">
                                              {s}
                                            </Badge>
                                          ))}
                                        </div>
                                        <div className="mt-1 text-[10.5px] text-muted-foreground">
                                          Created {formatDateTime(tok.createdAt)} &middot; Last used{' '}
                                          {formatDateTime(tok.lastUsedAt)} &middot; Expires{' '}
                                          {tok.expiresAt ? formatDateTime(tok.expiresAt) : 'Never'}
                                        </div>
                                      </div>
                                      {!isRevoked && (
                                        <Button
                                          type="button"
                                          variant="destructive"
                                          size="xs"
                                          onClick={() => handleRevokeToken(tok.id, tok.name)}
                                          disabled={revokingTokenId === tok.id}
                                        >
                                          {revokingTokenId === tok.id ? (
                                            <Loader2 className="h-3 w-3 animate-spin" />
                                          ) : (
                                            <Trash2 className="h-3 w-3" />
                                          )}
                                          Revoke
                                        </Button>
                                      )}
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </CardContent>
                        </Card>
                      </>
                    )}
                  </>
                )}

                {/* ==================== 7. USERS & ROLES (ADMIN) ==================== */}
                {activeSection === 'users' && isAdmin && user && (
                  <>
                    {/* Role Legend Strip */}
                    <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-4">
                      {ROLE_DESCRIPTIONS.map((item) => (
                        <div
                          key={item.role}
                          className="flex flex-col items-start gap-1 rounded-md border border-border/75 bg-card/75 px-2.5 py-2"
                        >
                          <Badge variant={ROLE_BADGE_VARIANT[item.role]}>{item.label}</Badge>
                          <span className="text-[10.5px] leading-snug text-muted-foreground">{item.summary}</span>
                        </div>
                      ))}
                    </div>

                    {showCreateUser && (
                      <Card>
                        <CardHeader>
                          <CardTitle>
                            <span className="inline-flex items-center gap-1.5">
                              <UserPlus className="h-3.5 w-3.5 text-sky-400" /> Create Team Account
                            </span>
                          </CardTitle>
                        </CardHeader>
                        <CardContent>
                          <form onSubmit={handleCreateUser} className="flex flex-col gap-2">
                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                              <div className="flex flex-col gap-1">
                                <Label htmlFor="ms-sc-nu-display">Display Name *</Label>
                                <Input
                                  id="ms-sc-nu-display"
                                  type="text"
                                  placeholder="Jordan Chen"
                                  value={newUserDisplayName}
                                  onChange={(e) => setNewUserDisplayName(e.target.value)}
                                  disabled={createUserBusy}
                                  required
                                />
                              </div>
                              <div className="flex flex-col gap-1">
                                <Label htmlFor="ms-sc-nu-username">Username (handle or email) *</Label>
                                <Input
                                  id="ms-sc-nu-username"
                                  type="text"
                                  autoCapitalize="none"
                                  spellCheck={false}
                                  placeholder="jordan or jordan@studio.com"
                                  value={newUserUsername}
                                  onChange={(e) => setNewUserUsername(e.target.value)}
                                  disabled={createUserBusy}
                                  required
                                />
                              </div>
                              <div className="flex flex-col gap-1">
                                <Label htmlFor="ms-sc-nu-email">Email *</Label>
                                <Input
                                  id="ms-sc-nu-email"
                                  type="email"
                                  placeholder="jordan@studio.com"
                                  value={newUserEmail}
                                  onChange={(e) => setNewUserEmail(e.target.value)}
                                  disabled={createUserBusy}
                                  required
                                />
                              </div>
                              <div className="flex flex-col gap-1">
                                <Label htmlFor="ms-sc-nu-role">Role</Label>
                                <NativeSelect
                                  id="ms-sc-nu-role"
                                  value={newUserRole}
                                  onChange={(e) => setNewUserRole(e.target.value as AuthRole)}
                                  disabled={createUserBusy}
                                >
                                  <option value="admin">Admin</option>
                                  <option value="creator">Creator</option>
                                  <option value="reviewer">Reviewer</option>
                                  <option value="viewer">Viewer</option>
                                </NativeSelect>
                              </div>
                            </div>

                            <div className="flex flex-col gap-1">
                              <Label htmlFor="ms-sc-nu-pw">Temporary Password (min 8 chars) *</Label>
                              <div className="flex items-center gap-1.5">
                                <Input
                                  id="ms-sc-nu-pw"
                                  type={showNewUserPassword ? 'text' : 'password'}
                                  autoComplete="new-password"
                                  placeholder="Initial password"
                                  minLength={8}
                                  value={newUserPassword}
                                  onChange={(e) => setNewUserPassword(e.target.value)}
                                  disabled={createUserBusy}
                                  required
                                />
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="icon"
                                  className="shrink-0"
                                  onClick={() => setShowNewUserPassword((v) => !v)}
                                  aria-label={showNewUserPassword ? 'Hide password' : 'Show password'}
                                >
                                  {showNewUserPassword ? (
                                    <EyeOff className="h-3.5 w-3.5" />
                                  ) : (
                                    <Eye className="h-3.5 w-3.5" />
                                  )}
                                </Button>
                              </div>
                            </div>

                            <div className="flex justify-end gap-1.5 pt-0.5">
                              <Button
                                type="button"
                                variant="outline"
                                size="xs"
                                onClick={() => setShowCreateUser(false)}
                                disabled={createUserBusy}
                              >
                                Cancel
                              </Button>
                              <Button type="submit" variant="default" size="xs" disabled={createUserBusy}>
                                {createUserBusy ? (
                                  <Loader2 className="h-3 w-3 animate-spin" />
                                ) : (
                                  <UserPlus className="h-3 w-3" />
                                )}
                                Create User
                              </Button>
                            </div>
                          </form>
                        </CardContent>
                      </Card>
                    )}

                    <Card>
                      <CardHeader>
                        <CardTitle>
                          <span>Studio Accounts ({filteredUsers.length})</span>
                        </CardTitle>
                      </CardHeader>
                      <CardContent className="gap-2.5">
                        <div className="relative flex items-center">
                          <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-muted-foreground" />
                          <Input
                            className="pl-8"
                            type="search"
                            placeholder="Filter users by name, username, email, or role…"
                            value={userSearch}
                            onChange={(e) => setUserSearch(e.target.value)}
                          />
                        </div>

                        {usersLoading ? (
                          <div className="flex items-center justify-center gap-2 rounded-md border border-dashed border-border/70 py-4 text-xs text-muted-foreground">
                            <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading studio users…
                          </div>
                        ) : filteredUsers.length === 0 ? (
                          <div className="rounded-md border border-dashed border-border/70 py-3.5 text-center text-[11.5px] text-muted-foreground">
                            No matching users found.
                          </div>
                        ) : (
                          <div className="flex flex-col gap-1.5">
                            {filteredUsers.map((u) => {
                              const isSelf = u.id === user.id;
                              const rowBusy = userActionId === u.id;
                              const confirmingDelete = confirmDeleteUserId === u.id;
                              return (
                                <div
                                  key={u.id}
                                  className={cn(
                                    'flex flex-col gap-2 rounded-md border border-border/70 bg-background/60 px-2.5 py-2 sm:flex-row sm:items-center sm:justify-between',
                                    u.status === 'disabled' && 'opacity-65'
                                  )}
                                >
                                  <div className="min-w-0 flex-1">
                                    <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-foreground">
                                      <span>{u.displayName}</span>
                                      <span className="font-normal text-muted-foreground">@{u.username}</span>
                                      {isSelf && <Badge variant="info">You</Badge>}
                                      <Badge variant={u.status === 'active' ? 'success' : 'warning'}>
                                        {u.status === 'active' ? 'Active' : 'Disabled'}
                                      </Badge>
                                      <Badge variant={u.totpEnabled ? 'success' : 'secondary'}>
                                        {u.totpEnabled ? '2FA On' : 'No 2FA'}
                                      </Badge>
                                      <Badge variant="secondary">
                                        {u.passkeyCount} {u.passkeyCount === 1 ? 'Passkey' : 'Passkeys'}
                                      </Badge>
                                    </div>
                                    <div className="mt-0.5 text-[10.5px] text-muted-foreground">
                                      {u.email} &middot; Created {formatDateTime(u.createdAt)} &middot; Last login{' '}
                                      {formatDateTime(u.lastLoginAt)}
                                    </div>
                                  </div>

                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <NativeSelect
                                      aria-label={`Role for ${u.username}`}
                                      className="h-6 w-24 px-1.5 py-0 text-[11px]"
                                      value={u.role}
                                      disabled={rowBusy || isSelf}
                                      onChange={(e) => {
                                        const nextRole = e.target.value as AuthRole;
                                        void handlePatchUser(
                                          u,
                                          { role: nextRole },
                                          `Updated @${u.username} role to ${nextRole}.`
                                        );
                                      }}
                                    >
                                      <option value="admin">Admin</option>
                                      <option value="creator">Creator</option>
                                      <option value="reviewer">Reviewer</option>
                                      <option value="viewer">Viewer</option>
                                    </NativeSelect>

                                    <Button
                                      type="button"
                                      size="xs"
                                      variant={u.status === 'active' ? 'outline' : 'success'}
                                      disabled={rowBusy || isSelf}
                                      title={isSelf ? 'Cannot disable your own active account' : undefined}
                                      onClick={() =>
                                        void handlePatchUser(
                                          u,
                                          { status: u.status === 'active' ? 'disabled' : 'active' },
                                          u.status === 'active'
                                            ? `Disabled @${u.username}.`
                                            : `Re-enabled @${u.username}.`
                                        )
                                      }
                                    >
                                      {u.status === 'active' ? 'Disable' : 'Enable'}
                                    </Button>

                                    {u.totpEnabled && (
                                      <Button
                                        type="button"
                                        size="xs"
                                        variant="outline"
                                        disabled={rowBusy}
                                        title="Reset user's TOTP 2FA"
                                        onClick={() =>
                                          void handlePatchUser(
                                            u,
                                            { resetTotp: true },
                                            `Reset TOTP 2FA for @${u.username}.`
                                          )
                                        }
                                      >
                                        <RotateCcw className="h-3 w-3" /> Reset 2FA
                                      </Button>
                                    )}

                                    {!isSelf &&
                                      (confirmingDelete ? (
                                        <div className="inline-flex items-center gap-1">
                                          <Button
                                            type="button"
                                            size="xs"
                                            variant="destructive"
                                            disabled={rowBusy}
                                            onClick={() => void handleDeleteUser(u)}
                                          >
                                            {rowBusy ? (
                                              <Loader2 className="h-3 w-3 animate-spin" />
                                            ) : (
                                              'Confirm Delete'
                                            )}
                                          </Button>
                                          <Button
                                            type="button"
                                            size="xs"
                                            variant="outline"
                                            disabled={rowBusy}
                                            onClick={() => setConfirmDeleteUserId(null)}
                                          >
                                            Cancel
                                          </Button>
                                        </div>
                                      ) : (
                                        <Button
                                          type="button"
                                          size="iconXs"
                                          variant="destructive"
                                          disabled={rowBusy}
                                          title={`Delete @${u.username}`}
                                          aria-label={`Delete ${u.username}`}
                                          onClick={() => setConfirmDeleteUserId(u.id)}
                                        >
                                          <Trash2 className="h-3 w-3" />
                                        </Button>
                                      ))}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </CardContent>
                    </Card>
                  </>
                )}

                {/* ==================== 8. NOTIFICATION PROFILES & ALERT RULES (ADMIN) ==================== */}
                {activeSection === 'notifications' && isAdmin && (
                  <>
                    {/* Create / Edit Profile Form */}
                    {showNotifEditor && (
                      <Card className="border-sky-500/40">
                        <CardHeader>
                          <CardTitle>
                            <span className="inline-flex items-center gap-1.5">
                              <Bell className="h-3.5 w-3.5 text-sky-400" />
                              {notifForm.id ? 'Edit Notification Profile' : 'Create Notification Profile'}
                            </span>
                            <label className="flex cursor-pointer items-center gap-1.5 text-[11px] font-medium normal-case tracking-normal text-foreground">
                              <Switch
                                checked={notifForm.enabled}
                                onCheckedChange={(checked) =>
                                  setNotifForm((prev) => ({ ...prev, enabled: checked }))
                                }
                                disabled={notifSaving}
                              />
                              <span>{notifForm.enabled ? 'Enabled' : 'Paused'}</span>
                            </label>
                          </CardTitle>
                        </CardHeader>
                        <CardContent>
                          <form onSubmit={handleSaveNotificationProfile} className="flex flex-col gap-2.5">
                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
                              <div className="flex flex-col gap-1 sm:col-span-2">
                                <Label htmlFor="ms-notif-name">Profile Name *</Label>
                                <Input
                                  id="ms-notif-name"
                                  placeholder="e.g. Ops Slack #modelscaper-alerts"
                                  value={notifForm.name}
                                  onChange={(e) => setNotifForm((prev) => ({ ...prev, name: e.target.value }))}
                                  disabled={notifSaving}
                                  required
                                />
                              </div>

                              <div className="flex flex-col gap-1">
                                <Label htmlFor="ms-notif-channel">Channel *</Label>
                                <NativeSelect
                                  id="ms-notif-channel"
                                  value={notifForm.channel}
                                  onChange={(e) =>
                                    setNotifForm((prev) => ({
                                      ...prev,
                                      channel: e.target.value as NotificationChannel
                                    }))
                                  }
                                  disabled={notifSaving}
                                >
                                  <option value="in_app">In-App Bell</option>
                                  <option value="webhook">Webhook (JSON)</option>
                                  <option value="slack">Slack</option>
                                  <option value="discord">Discord</option>
                                  <option value="ntfy">ntfy.sh</option>
                                </NativeSelect>
                              </div>

                              <div className="flex flex-col gap-1">
                                <Label htmlFor="ms-notif-severity">Min Severity</Label>
                                <NativeSelect
                                  id="ms-notif-severity"
                                  value={notifForm.minSeverity}
                                  onChange={(e) =>
                                    setNotifForm((prev) => ({
                                      ...prev,
                                      minSeverity: e.target.value as 'info' | 'warning' | 'error'
                                    }))
                                  }
                                  disabled={notifSaving}
                                >
                                  <option value="info">Info (All matching)</option>
                                  <option value="warning">Warning &amp; Error</option>
                                  <option value="error">Error Only</option>
                                </NativeSelect>
                              </div>
                            </div>

                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                              {CHANNEL_META[notifForm.channel].needsEndpoint ? (
                                <div className="flex flex-col gap-1 sm:col-span-2">
                                  <Label htmlFor="ms-notif-url">Endpoint URL *</Label>
                                  <Input
                                    id="ms-notif-url"
                                    type="url"
                                    placeholder={CHANNEL_META[notifForm.channel].placeholder}
                                    value={notifForm.endpointUrl}
                                    onChange={(e) =>
                                      setNotifForm((prev) => ({ ...prev, endpointUrl: e.target.value }))
                                    }
                                    disabled={notifSaving}
                                    required
                                  />
                                  <span className="text-[10.5px] text-muted-foreground">
                                    {CHANNEL_META[notifForm.channel].hint}
                                  </span>
                                </div>
                              ) : (
                                <div className="flex flex-col justify-center rounded-md border border-border/70 bg-background/60 px-2.5 py-2 sm:col-span-2">
                                  <div className="text-[11px] font-medium text-foreground">In-App Delivery</div>
                                  <div className="text-[10.5px] text-muted-foreground">
                                    {CHANNEL_META.in_app.hint}
                                  </div>
                                </div>
                              )}

                              <div className="flex flex-col gap-1">
                                <Label htmlFor="ms-notif-cooldown">Cooldown (seconds)</Label>
                                <Input
                                  id="ms-notif-cooldown"
                                  type="number"
                                  min={0}
                                  max={86400}
                                  value={notifForm.cooldownSec}
                                  onChange={(e) =>
                                    setNotifForm((prev) => ({
                                      ...prev,
                                      cooldownSec: Math.max(0, Number(e.target.value) || 0)
                                    }))
                                  }
                                  disabled={notifSaving}
                                />
                                <span className="text-[10.5px] text-muted-foreground">
                                  Suppress duplicate triggers within window.
                                </span>
                              </div>
                            </div>

                            {CHANNEL_META[notifForm.channel].needsEndpoint && (
                              <div className="flex flex-col gap-1">
                                <Label htmlFor="ms-notif-headers">Custom Headers (JSON object)</Label>
                                <Textarea
                                  id="ms-notif-headers"
                                  className="min-h-[54px] font-mono text-[11px]"
                                  placeholder={'{\n  "X-Webhook-Secret": "optional-token"\n}'}
                                  value={notifForm.headersJson}
                                  onChange={(e) =>
                                    setNotifForm((prev) => ({ ...prev, headersJson: e.target.value }))
                                  }
                                  disabled={notifSaving}
                                />
                              </div>
                            )}

                            {/* Event Triggers Checklist */}
                            <div className="flex flex-col gap-1.5">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <Label>Event Triggers ({notifForm.events.length} selected)</Label>
                                <div className="flex items-center gap-1">
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="xs"
                                    onClick={() =>
                                      setNotifForm((prev) => ({
                                        ...prev,
                                        events: availableEvents.map((ev) => ev.id)
                                      }))
                                    }
                                  >
                                    Select All
                                  </Button>
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="xs"
                                    onClick={() =>
                                      setNotifForm((prev) => ({
                                        ...prev,
                                        events: availableEvents
                                          .filter((ev) => ev.defaultSeverity !== 'info' || ev.category === 'auth')
                                          .map((ev) => ev.id)
                                      }))
                                    }
                                  >
                                    Errors &amp; Auth
                                  </Button>
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="xs"
                                    onClick={() => setNotifForm((prev) => ({ ...prev, events: [] }))}
                                  >
                                    Clear
                                  </Button>
                                </div>
                              </div>

                              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
                                {availableEvents.map((ev) => {
                                  const checked = notifForm.events.includes(ev.id);
                                  return (
                                    <label
                                      key={ev.id}
                                      className={cn(
                                        'flex cursor-pointer items-start gap-2 rounded-md border px-2 py-1.5 transition-colors',
                                        checked
                                          ? 'border-sky-500/50 bg-sky-500/10'
                                          : 'border-border/75 bg-background/60 hover:bg-accent/40'
                                      )}
                                    >
                                      <input
                                        type="checkbox"
                                        className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-sky-500 cursor-pointer"
                                        checked={checked}
                                        onChange={() => toggleNotifEvent(ev.id)}
                                        disabled={notifSaving}
                                      />
                                      <div className="min-w-0 flex-1">
                                        <div className="truncate text-[11px] font-medium text-foreground">
                                          {ev.label}
                                        </div>
                                        <div className="mt-0.5 flex items-center gap-1">
                                          <code className="truncate font-mono text-[9.5px] text-muted-foreground">
                                            {ev.id}
                                          </code>
                                          <Badge
                                            variant={severityBadgeVariant(ev.defaultSeverity)}
                                            className="px-1 py-0 text-[9px]"
                                          >
                                            {ev.defaultSeverity}
                                          </Badge>
                                        </div>
                                      </div>
                                    </label>
                                  );
                                })}
                              </div>
                            </div>

                            <div className="flex justify-end gap-1.5 pt-1">
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={() => setShowNotifEditor(false)}
                                disabled={notifSaving}
                              >
                                Cancel
                              </Button>
                              <Button type="submit" variant="default" size="sm" disabled={notifSaving}>
                                {notifSaving ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <Save className="h-3.5 w-3.5" />
                                )}
                                {notifForm.id ? 'Save Changes' : 'Create Profile'}
                              </Button>
                            </div>
                          </form>
                        </CardContent>
                      </Card>
                    )}

                    {/* Configured Notification Profiles */}
                    <Card>
                      <CardHeader>
                        <CardTitle>
                          <span>Configured Alert Profiles ({notifProfiles.length})</span>
                          {!showNotifEditor && (
                            <Button
                              type="button"
                              variant="outline"
                              size="xs"
                              onClick={openNewNotificationEditor}
                            >
                              <Plus className="h-3 w-3" /> Add Profile
                            </Button>
                          )}
                        </CardTitle>
                      </CardHeader>
                      <CardContent>
                        {notifLoading && notifProfiles.length === 0 ? (
                          <div className="flex items-center justify-center gap-2 rounded-md border border-dashed border-border/70 py-5 text-xs text-muted-foreground">
                            <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading notification profiles…
                          </div>
                        ) : notifProfiles.length === 0 ? (
                          <div className="flex flex-col items-center gap-2 rounded-md border border-dashed border-border/70 py-5 text-center">
                            <Bell className="h-5 w-5 text-muted-foreground/70" />
                            <div className="text-xs font-medium text-foreground">No notification profiles yet</div>
                            <p className="max-w-md text-[11px] text-muted-foreground">
                              Create an In-App, Slack, Discord, Webhook, or ntfy.sh profile to receive alerts when
                              renders finish, budgets trip, or security events occur.
                            </p>
                            <Button type="button" variant="default" size="xs" onClick={openNewNotificationEditor}>
                              <Plus className="h-3 w-3" /> Create First Alert Profile
                            </Button>
                          </div>
                        ) : (
                          <div className="flex flex-col gap-2">
                            {notifProfiles.map((profile) => {
                              const chMeta = CHANNEL_META[profile.channel] ?? CHANNEL_META.webhook;
                              const busy = notifBusyId === profile.id;
                              const confirmingDel = confirmDeleteProfileId === profile.id;
                              const liveTest = testAlertStatus[profile.id];
                              return (
                                <div
                                  key={profile.id}
                                  className={cn(
                                    'flex flex-col gap-2 rounded-md border border-border/75 bg-background/60 p-2.5',
                                    !profile.enabled && 'opacity-70'
                                  )}
                                >
                                  <div className="flex flex-wrap items-start justify-between gap-2">
                                    <div className="min-w-0 flex-1">
                                      <div className="flex flex-wrap items-center gap-1.5">
                                        <span className="text-xs font-semibold text-foreground">{profile.name}</span>
                                        <Badge variant={chMeta.badgeVariant}>{chMeta.label}</Badge>
                                        <Badge variant={severityBadgeVariant(profile.minSeverity)}>
                                          min: {profile.minSeverity}
                                        </Badge>
                                        <Badge variant="secondary">{profile.cooldownSec}s cooldown</Badge>
                                        {liveTest ? (
                                          <Badge variant={liveTest.ok ? 'success' : 'destructive'}>
                                            {liveTest.ok ? (
                                              <CheckCircle2 className="h-2.5 w-2.5" />
                                            ) : (
                                              <XCircle className="h-2.5 w-2.5" />
                                            )}
                                            {liveTest.label}
                                          </Badge>
                                        ) : profile.lastStatus ? (
                                          <Badge variant={deliveryStatusVariant(profile.lastStatus)}>
                                            Last: {profile.lastStatus}
                                          </Badge>
                                        ) : null}
                                      </div>

                                      {profile.endpointUrl && (
                                        <div className="mt-1 truncate font-mono text-[10.5px] text-muted-foreground">
                                          {profile.endpointUrl}
                                        </div>
                                      )}

                                      <div className="mt-1.5 flex flex-wrap gap-1">
                                        {profile.events.slice(0, 6).map((evId) => (
                                          <code
                                            key={evId}
                                            className="rounded border border-border/60 bg-muted/60 px-1.5 py-0.5 font-mono text-[10px] text-foreground/85"
                                          >
                                            {evId}
                                          </code>
                                        ))}
                                        {profile.events.length > 6 && (
                                          <Badge variant="secondary">+{profile.events.length - 6} more</Badge>
                                        )}
                                      </div>

                                      {(profile.lastError || liveTest?.detail) && !liveTest?.ok && (
                                        <div className="mt-1.5 text-[10.5px] text-red-300">
                                          {liveTest?.detail || profile.lastError}
                                        </div>
                                      )}

                                      <div className="mt-1 text-[10px] text-muted-foreground">
                                        Last triggered: {formatDateTime(profile.lastTriggeredAt)}
                                      </div>
                                    </div>

                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <Switch
                                        checked={profile.enabled}
                                        disabled={busy}
                                        onCheckedChange={(checked) =>
                                          void handleToggleNotificationProfile(profile, checked)
                                        }
                                        aria-label={`Toggle ${profile.name}`}
                                      />

                                      <Button
                                        type="button"
                                        variant="outline"
                                        size="xs"
                                        disabled={busy}
                                        onClick={() => void handleSendTestAlert(profile)}
                                      >
                                        {busy ? (
                                          <Loader2 className="h-3 w-3 animate-spin" />
                                        ) : (
                                          <Send className="h-3 w-3 text-sky-400" />
                                        )}
                                        Send Test Alert
                                      </Button>

                                      <Button
                                        type="button"
                                        variant="outline"
                                        size="iconXs"
                                        disabled={busy}
                                        title="Edit profile"
                                        aria-label={`Edit ${profile.name}`}
                                        onClick={() => openEditNotificationEditor(profile)}
                                      >
                                        <Pencil className="h-3 w-3" />
                                      </Button>

                                      {confirmingDel ? (
                                        <div className="inline-flex items-center gap-1">
                                          <Button
                                            type="button"
                                            size="xs"
                                            variant="destructive"
                                            disabled={busy}
                                            onClick={() => void handleDeleteNotificationProfile(profile)}
                                          >
                                            Delete
                                          </Button>
                                          <Button
                                            type="button"
                                            size="xs"
                                            variant="outline"
                                            disabled={busy}
                                            onClick={() => setConfirmDeleteProfileId(null)}
                                          >
                                            Cancel
                                          </Button>
                                        </div>
                                      ) : (
                                        <Button
                                          type="button"
                                          variant="destructive"
                                          size="iconXs"
                                          disabled={busy}
                                          title="Delete profile"
                                          aria-label={`Delete ${profile.name}`}
                                          onClick={() => setConfirmDeleteProfileId(profile.id)}
                                        >
                                          <Trash2 className="h-3 w-3" />
                                        </Button>
                                      )}
                                    </div>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </CardContent>
                    </Card>

                    {/* Recent Deliveries Log */}
                    <Card>
                      <CardHeader>
                        <CardTitle>
                          <span className="inline-flex items-center gap-1.5">
                            <Activity className="h-3.5 w-3.5 text-sky-400" /> Recent Deliveries
                          </span>
                          <Badge variant="secondary">{notifDeliveries.length} records</Badge>
                        </CardTitle>
                      </CardHeader>
                      <CardContent>
                        {notifDeliveries.length === 0 ? (
                          <div className="rounded-md border border-dashed border-border/70 py-3.5 text-center text-[11.5px] text-muted-foreground">
                            No alert deliveries recorded yet. Use &ldquo;Send Test Alert&rdquo; above to verify a
                            channel.
                          </div>
                        ) : (
                          <div className="max-h-[260px] divide-y divide-border/50 overflow-y-auto rounded-md border border-border/70 bg-background/60">
                            {notifDeliveries.map((del) => (
                              <div
                                key={del.id}
                                className="flex flex-col gap-1 px-2.5 py-2 text-[11px] sm:flex-row sm:items-start sm:justify-between"
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <Badge variant={deliveryStatusVariant(del.status)}>{del.status}</Badge>
                                    <span className="font-semibold text-foreground">{del.profileName}</span>
                                    <Badge variant="secondary">{del.channel}</Badge>
                                    <code className="rounded bg-muted px-1 py-0.5 font-mono text-[10px] text-sky-300">
                                      {del.eventType}
                                    </code>
                                    <Badge variant={severityBadgeVariant(del.severity)}>{del.severity}</Badge>
                                    {del.httpStatus !== null && (
                                      <Badge variant={httpStatusBadgeVariant(del.httpStatus)}>
                                        HTTP {del.httpStatus}
                                      </Badge>
                                    )}
                                  </div>
                                  <div className="mt-0.5 text-foreground/90">
                                    <span className="font-medium">{del.title}</span>
                                    {del.message && (
                                      <span className="text-muted-foreground"> &mdash; {del.message}</span>
                                    )}
                                  </div>
                                  {del.error && (
                                    <div className="mt-0.5 font-mono text-[10.5px] text-red-300">{del.error}</div>
                                  )}
                                </div>
                                <span className="shrink-0 whitespace-nowrap text-[10px] tabular-nums text-muted-foreground">
                                  {formatCompactTime(del.createdAt)}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </CardContent>
                    </Card>
                  </>
                )}

                {/* ==================== 9. EVENT & PAYLOAD AUDIT LOG (ADMIN) ==================== */}
                {activeSection === 'audit' && isAdmin && (
                  <>
                    {/* KPI Stats Strip */}
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                      <Card className="p-2.5">
                        <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                          Total Events
                        </div>
                        <div className="mt-0.5 text-base font-bold tabular-nums text-foreground">
                          {auditStats.total.toLocaleString()}
                        </div>
                        <div className="text-[10.5px] text-muted-foreground">
                          Showing {filteredAuditEvents.length} matching
                        </div>
                      </Card>

                      <Card className="p-2.5">
                        <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                          Errors (24h)
                        </div>
                        <div
                          className={cn(
                            'mt-0.5 text-base font-bold tabular-nums',
                            auditStats.errors24h > 0 ? 'text-red-400' : 'text-emerald-400'
                          )}
                        >
                          {auditStats.errors24h.toLocaleString()}
                        </div>
                        <div className="text-[10.5px] text-muted-foreground">
                          {auditStats.errors24h === 0 ? 'All systems nominal' : 'Review error rows below'}
                        </div>
                      </Card>

                      <Card className="p-2.5">
                        <div className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                          Last Event
                        </div>
                        <div className="mt-0.5 truncate text-xs font-semibold tabular-nums text-foreground">
                          {formatCompactTime(auditStats.lastEventAt)}
                        </div>
                        <div className="mt-1">
                          <Badge variant="success" className="text-[9.5px]">
                            <ShieldCheck className="h-2.5 w-2.5" /> Secrets Redacted
                          </Badge>
                        </div>
                      </Card>
                    </div>

                    {/* Filter Bar + Event Stream */}
                    <Card>
                      <CardHeader className="pb-2">
                        <CardTitle className="flex-wrap gap-2">
                          <span className="inline-flex items-center gap-1.5">
                            <ScrollText className="h-3.5 w-3.5 text-sky-400" /> Event Stream &amp; Payload Inspector
                          </span>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <NativeSelect
                              aria-label="Filter by category"
                              className="h-6 w-36 px-2 py-0 text-[11px]"
                              value={auditCategory}
                              onChange={(e) => {
                                const next = e.target.value as (typeof AUDIT_CATEGORIES)[number];
                                setAuditCategory(next);
                                void loadAuditEvents({ category: next });
                              }}
                            >
                              {AUDIT_CATEGORIES.map((cat) => (
                                <option key={cat} value={cat}>
                                  {cat === 'all' ? 'All Categories' : cat}
                                </option>
                              ))}
                            </NativeSelect>

                            <NativeSelect
                              aria-label="Filter by severity"
                              className="h-6 w-32 px-2 py-0 text-[11px]"
                              value={auditSeverity}
                              onChange={(e) => {
                                const next = e.target.value as (typeof AUDIT_SEVERITIES)[number];
                                setAuditSeverity(next);
                                void loadAuditEvents({ severity: next });
                              }}
                            >
                              {AUDIT_SEVERITIES.map((sev) => (
                                <option key={sev} value={sev}>
                                  {sev === 'all' ? 'All Severity' : sev}
                                </option>
                              ))}
                            </NativeSelect>
                          </div>
                        </CardTitle>
                      </CardHeader>

                      <CardContent className="gap-2">
                        <div className="flex items-center gap-1.5">
                          <div className="relative flex flex-1 items-center">
                            <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-muted-foreground" />
                            <Input
                              className="pl-8"
                              type="search"
                              placeholder="Search event type, path, actor, IP, status code, or payload…"
                              value={auditSearch}
                              onChange={(e) => setAuditSearch(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  void loadAuditEvents({ search: auditSearch });
                                }
                              }}
                            />
                          </div>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => void loadAuditEvents({ search: auditSearch })}
                            disabled={auditLoading}
                          >
                            Filter
                          </Button>
                        </div>

                        {auditLoading && auditEvents.length === 0 ? (
                          <div className="flex items-center justify-center gap-2 rounded-md border border-dashed border-border/70 py-6 text-xs text-muted-foreground">
                            <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading audit events…
                          </div>
                        ) : filteredAuditEvents.length === 0 ? (
                          <div className="rounded-md border border-dashed border-border/70 py-5 text-center text-[11.5px] text-muted-foreground">
                            No audit events match your current filters.
                          </div>
                        ) : (
                          <div className="divide-y divide-border/60 overflow-hidden rounded-md border border-border/75 bg-background/60">
                            {filteredAuditEvents.map((ev) => {
                              const expanded = Boolean(expandedEventIds[ev.id]);
                              const reqJson = safePrettyJson(ev.requestPayload);
                              const resJson = safePrettyJson(ev.responsePayload);
                              return (
                                <div key={ev.id} className="flex flex-col">
                                  {/* Compact Event Summary Row */}
                                  <button
                                    type="button"
                                    onClick={() => toggleExpandAuditEvent(ev.id)}
                                    aria-expanded={expanded}
                                    className={cn(
                                      'flex w-full flex-col gap-1 px-2.5 py-2 text-left transition-colors cursor-pointer sm:flex-row sm:items-center sm:justify-between',
                                      expanded ? 'bg-accent/55' : 'hover:bg-accent/35'
                                    )}
                                  >
                                    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
                                      {expanded ? (
                                        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-sky-400" />
                                      ) : (
                                        <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                                      )}
                                      <Badge variant={severityBadgeVariant(ev.severity)}>{ev.severity}</Badge>
                                      <Badge variant="secondary">{ev.category}</Badge>
                                      <span className="font-mono text-[11px] font-semibold text-foreground">
                                        {ev.eventType}
                                      </span>
                                      {(ev.method || ev.path) && (
                                        <code className="max-w-[260px] truncate rounded bg-muted/80 px-1.5 py-0.5 font-mono text-[10.5px] text-sky-300">
                                          {ev.method ? `${ev.method} ` : ''}
                                          {ev.path ?? ''}
                                        </code>
                                      )}
                                      {ev.statusCode !== null && (
                                        <Badge variant={httpStatusBadgeVariant(ev.statusCode)}>
                                          {ev.statusCode}
                                        </Badge>
                                      )}
                                      {ev.durationMs !== null && (
                                        <span className="font-mono text-[10.5px] tabular-nums text-muted-foreground">
                                          {ev.durationMs}ms
                                        </span>
                                      )}
                                    </div>

                                    <div className="flex shrink-0 flex-wrap items-center gap-1.5 pl-5 text-[10.5px] text-muted-foreground sm:pl-2">
                                      <span className="font-medium text-foreground/85">
                                        {ev.actorUsername ? `@${ev.actorUsername}` : 'system'}
                                      </span>
                                      {ev.ip && (
                                        <code className="rounded bg-muted px-1 py-0.5 font-mono text-[10px]">
                                          {ev.ip}
                                        </code>
                                      )}
                                      <span className="whitespace-nowrap tabular-nums">
                                        {formatCompactTime(ev.createdAt)}
                                      </span>
                                    </div>
                                  </button>

                                  {/* Expanded Request & Response JSON Payload Inspector */}
                                  {expanded && (
                                    <div className="border-t border-border/60 bg-zinc-950/75 px-3 py-2.5">
                                      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[10.5px] text-muted-foreground">
                                        <div className="flex flex-wrap items-center gap-2">
                                          <span className="font-mono">Event #{ev.id}</span>
                                          {ev.actorUserId && (
                                            <span className="font-mono">Actor ID: {ev.actorUserId}</span>
                                          )}
                                          {ev.path && (
                                            <span className="font-mono text-foreground/80">
                                              {ev.method ? `${ev.method} ` : ''}
                                              {ev.path}
                                            </span>
                                          )}
                                        </div>
                                        <Badge variant="success" className="text-[9.5px]">
                                          <ShieldCheck className="h-2.5 w-2.5" /> Secrets &amp; Tokens Redacted
                                        </Badge>
                                      </div>

                                      <div className="grid grid-cols-1 gap-2.5 lg:grid-cols-2">
                                        {/* Request Payload */}
                                        <div className="flex min-w-0 flex-col overflow-hidden rounded-md border border-border/80 bg-zinc-950">
                                          <div className="flex items-center justify-between gap-2 border-b border-border/70 bg-muted/40 px-2.5 py-1">
                                            <span className="text-[10.5px] font-semibold uppercase tracking-wider text-muted-foreground">
                                              Request Payload (Sent)
                                            </span>
                                            <Button
                                              type="button"
                                              variant="ghost"
                                              size="xs"
                                              className="h-5 px-1.5 text-[10px]"
                                              onClick={() => copyToClipboard(reqJson, `req-${ev.id}`)}
                                            >
                                              {copiedKey === `req-${ev.id}` ? (
                                                <Check className="h-2.5 w-2.5 text-emerald-400" />
                                              ) : (
                                                <Copy className="h-2.5 w-2.5" />
                                              )}
                                              {copiedKey === `req-${ev.id}` ? 'Copied' : 'Copy JSON'}
                                            </Button>
                                          </div>
                                          <pre className="m-0 max-h-56 overflow-auto p-2.5 font-mono text-[10.5px] leading-relaxed text-sky-300">
                                            <code>{reqJson}</code>
                                          </pre>
                                        </div>

                                        {/* Response Payload */}
                                        <div className="flex min-w-0 flex-col overflow-hidden rounded-md border border-border/80 bg-zinc-950">
                                          <div className="flex items-center justify-between gap-2 border-b border-border/70 bg-muted/40 px-2.5 py-1">
                                            <span className="text-[10.5px] font-semibold uppercase tracking-wider text-muted-foreground">
                                              Response Payload (Received)
                                            </span>
                                            <Button
                                              type="button"
                                              variant="ghost"
                                              size="xs"
                                              className="h-5 px-1.5 text-[10px]"
                                              onClick={() => copyToClipboard(resJson, `res-${ev.id}`)}
                                            >
                                              {copiedKey === `res-${ev.id}` ? (
                                                <Check className="h-2.5 w-2.5 text-emerald-400" />
                                              ) : (
                                                <Copy className="h-2.5 w-2.5" />
                                              )}
                                              {copiedKey === `res-${ev.id}` ? 'Copied' : 'Copy JSON'}
                                            </Button>
                                          </div>
                                          <pre className="m-0 max-h-56 overflow-auto p-2.5 font-mono text-[10.5px] leading-relaxed text-emerald-300">
                                            <code>{resJson}</code>
                                          </pre>
                                        </div>
                                      </div>
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </CardContent>
                    </Card>
                  </>
                )}

                {/* ==================== 10. ADAPTER SDK & MCP ==================== */}
                {activeSection === 'sdk' && (
                  <>
                    {/* MCP & /llms.txt Agent Discovery */}
                    <Card>
                      <CardHeader>
                        <CardTitle className="flex-wrap gap-2">
                          <span className="inline-flex items-center gap-1.5">
                            <Terminal className="h-3.5 w-3.5 text-sky-400" /> MCP Server &amp; Agent Discovery
                          </span>
                          <div className="flex items-center gap-1.5">
                            <a
                              href="/llms.txt"
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex h-6 items-center gap-1 rounded border border-border bg-secondary/40 px-2 text-[11px] font-medium normal-case tracking-normal text-sky-300 hover:bg-accent"
                            >
                              <FileText className="h-3 w-3" /> Open /llms.txt <ExternalLink className="h-2.5 w-2.5" />
                            </a>
                            <Button
                              type="button"
                              variant="default"
                              size="xs"
                              onClick={() => setActiveSection('tokens')}
                            >
                              <Key className="h-3 w-3" /> Mint MCP Token
                            </Button>
                          </div>
                        </CardTitle>
                      </CardHeader>
                      <CardContent className="gap-2">
                        <p className="text-xs leading-relaxed text-muted-foreground">
                          Connect Claude Code, Cursor, or any Streamable HTTP MCP client to{' '}
                          <code className="rounded bg-muted px-1 py-0.5 font-mono text-[11px] text-foreground">
                            {origin}/mcp
                          </code>{' '}
                          using a Bearer Personal Access Token with the{' '}
                          <code className="rounded bg-muted px-1 py-0.5 font-mono text-[11px] text-foreground">
                            mcp:call
                          </code>{' '}
                          scope. Machine-readable tool docs are published at{' '}
                          <a href="/llms.txt" target="_blank" rel="noreferrer" className="text-sky-400 hover:underline">
                            /llms.txt
                          </a>
                          .
                        </p>

                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-medium text-muted-foreground">
                            MCP Client Configuration (Bearer Auth)
                          </span>
                          <Button
                            type="button"
                            variant="outline"
                            size="xs"
                            onClick={() => copyToClipboard(mcpSnippet, 'sdk-mcp')}
                          >
                            {copiedKey === 'sdk-mcp' ? (
                              <Check className="h-3 w-3 text-emerald-400" />
                            ) : (
                              <Copy className="h-3 w-3" />
                            )}
                            {copiedKey === 'sdk-mcp' ? 'Copied' : 'Copy JSON'}
                          </Button>
                        </div>

                        <pre className="m-0 overflow-x-auto rounded-md border border-border/80 bg-zinc-950 p-3 font-mono text-[11px] leading-relaxed text-sky-300">
                          <code>{mcpSnippet}</code>
                        </pre>
                      </CardContent>
                    </Card>

                    <Separator />

                    {/* Custom Provider Adapter SDK */}
                    <Card>
                      <CardHeader>
                        <CardTitle className="flex-wrap gap-2">
                          <span className="inline-flex items-center gap-1.5">
                            <Code2 className="h-3.5 w-3.5 text-sky-400" /> Extensible Provider Adapter SDK
                            (packages/providers)
                          </span>
                          <Button
                            type="button"
                            variant="outline"
                            size="xs"
                            onClick={() => copyToClipboard(sdkSnippet, 'sdk-ts')}
                          >
                            {copiedKey === 'sdk-ts' ? (
                              <Check className="h-3 w-3 text-emerald-400" />
                            ) : (
                              <Copy className="h-3 w-3" />
                            )}
                            {copiedKey === 'sdk-ts' ? 'Copied' : 'Copy TypeScript'}
                          </Button>
                        </CardTitle>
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
                          . Adding a new native provider requires zero UI changes—its configuration fields, price
                          table, capabilities, and budget guardrails appear automatically in Settings.
                        </p>
                        <pre className="m-0 overflow-x-auto rounded-md border border-border/80 bg-zinc-950 p-3 font-mono text-[11px] leading-relaxed text-sky-300">
                          <code>{sdkSnippet}</code>
                        </pre>
                      </CardContent>
                    </Card>
                  </>
                )}
              </div>
            </div>
          </main>
        </div>
      </DialogContent>
    </Dialog>
  );
};
