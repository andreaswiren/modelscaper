import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Eye,
  EyeOff,
  Fingerprint,
  Key,
  KeyRound,
  Loader2,
  Lock,
  LogOut,
  Plus,
  QrCode,
  RefreshCw,
  RotateCcw,
  Save,
  ScrollText,
  Search,
  Shield,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  Sliders,
  Terminal,
  Trash2,
  UserPlus,
  Users,
  X
} from 'lucide-react';
import { browserSupportsWebAuthn, startRegistration } from '@simplewebauthn/browser';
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
import type {
  AdminUsersListResponse,
  ApiTokenListResponse,
  ApiTokenRecord,
  ApiTokenScope,
  AuditEntry,
  AuditListResponse,
  AuthMeResponse,
  AuthOkResponse,
  AuthRole,
  AuthSettings,
  AuthSettingsResponse,
  AuthUser,
  AuthUserResponse,
  CreateApiTokenResponse,
  PasskeyListResponse,
  PasskeyRecord,
  PasskeyRegisterOptionsResponse,
  PasskeyVerifyResponse,
  TotpSetupResponse,
  TotpVerifyResponse
} from '../types/auth';

export interface SecurityAdminModalProps {
  open: boolean;
  onClose: () => void;
  authState: AuthMeResponse;
  onAuthRefresh: () => void | Promise<void>;
  onLogout: () => void | Promise<void>;
}

type ModalTab = 'security' | 'tokens' | 'users' | 'settings';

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
  { role: 'admin', label: 'Admin', summary: 'Full studio access, user & role control, settings & audit logs' },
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
    description: 'Manage users, roles, studio security settings, and audit logs',
    minRole: 'admin',
    adminOnly: true
  }
];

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
    if (text) payload = { error: text };
  }

  if (!res.ok) {
    const record = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : null;
    const msg =
      (typeof record?.error === 'string' && record.error) ||
      (typeof record?.message === 'string' && record.message) ||
      `Request failed (${res.status})`;
    throw new Error(msg);
  }

  return payload as T;
}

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

function getAuditBadgeVariant(action: string): BadgeProps['variant'] {
  const lower = action.toLowerCase();
  if (lower.includes('fail') || lower.includes('delete') || lower.includes('revoke') || lower.includes('disable')) {
    return 'warning';
  }
  if (lower.includes('admin') || lower.includes('role') || lower.includes('settings')) {
    return 'purple';
  }
  if (lower.includes('login') || lower.includes('passkey') || lower.includes('totp') || lower.includes('setup')) {
    return 'success';
  }
  return 'info';
}

export const SecurityAdminModal: React.FC<SecurityAdminModalProps> = ({
  open,
  onClose,
  authState,
  onAuthRefresh,
  onLogout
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

  const [activeTab, setActiveTab] = useState<ModalTab>('security');
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [bannerSuccess, setBannerSuccess] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [logoutBusy, setLogoutBusy] = useState(false);

  // Tab 1: Passkeys
  const [passkeys, setPasskeys] = useState<PasskeyRecord[]>([]);
  const [passkeysLoading, setPasskeysLoading] = useState(false);
  const [deviceName, setDeviceName] = useState('');
  const [passkeyEnrollBusy, setPasskeyEnrollBusy] = useState(false);
  const [revokingPasskeyId, setRevokingPasskeyId] = useState<string | null>(null);

  // Tab 1: TOTP 2FA & Recovery Codes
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

  // Tab 1: Change Password
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [showChangePasswords, setShowChangePasswords] = useState(false);
  const [passwordBusy, setPasswordBusy] = useState(false);

  // Tab 2: API & MCP Tokens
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

  // Tab 3: Admin Users & Roles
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

  // Tab 4: Admin Auth Settings & Audit Log
  const [settings, setSettings] = useState<AuthSettings>({
    requireLogin: authState.requireLogin,
    allowSelfRegistration: authState.allowSelfRegistration,
    defaultRole: 'viewer',
    sessionTtlHours: 168,
    studioTitle: authState.studioTitle || 'ModelScaper'
  });
  const [settingsLoading, setSettingsLoading] = useState(false);
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [auditEntries, setAuditEntries] = useState<AuditEntry[]>([]);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditSearch, setAuditSearch] = useState('');

  const clearFeedback = () => {
    setBannerError(null);
    setBannerSuccess(null);
  };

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

  // Ensure non-admins cannot remain on admin tabs
  useEffect(() => {
    if (!isAdmin && (activeTab === 'users' || activeTab === 'settings')) {
      setActiveTab('security');
    }
  }, [isAdmin, activeTab]);

  // Reset default token scopes when user role changes
  useEffect(() => {
    if (user?.role) {
      setTokenScopes(defaultScopesForRole(user.role));
    }
  }, [user?.role]);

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

  const loadSettingsAndAudit = useCallback(async () => {
    if (!isAdmin) return;
    setSettingsLoading(true);
    setAuditLoading(true);
    try {
      const [settingsRes, auditRes] = await Promise.all([
        apiJson<AuthSettingsResponse>('/api/admin/settings'),
        apiJson<AuditListResponse>('/api/admin/audit?limit=100')
      ]);
      if (settingsRes.settings) {
        setSettings(settingsRes.settings);
      }
      setAuditEntries(auditRes.entries ?? []);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Failed to load security settings or audit log.');
    } finally {
      setSettingsLoading(false);
      setAuditLoading(false);
    }
  }, [isAdmin]);

  const refreshAuditOnly = useCallback(async () => {
    if (!isAdmin) return;
    setAuditLoading(true);
    try {
      const auditRes = await apiJson<AuditListResponse>('/api/admin/audit?limit=100');
      setAuditEntries(auditRes.entries ?? []);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Failed to refresh audit log.');
    } finally {
      setAuditLoading(false);
    }
  }, [isAdmin]);

  // Load data when modal opens or tab changes
  useEffect(() => {
    if (!open || !user) return;
    clearFeedback();
    if (activeTab === 'security') {
      void loadPasskeys();
    } else if (activeTab === 'tokens') {
      void loadTokens();
    } else if (activeTab === 'users' && isAdmin) {
      void loadUsers();
    } else if (activeTab === 'settings' && isAdmin) {
      void loadSettingsAndAudit();
    }
  }, [open, activeTab, user, isAdmin, loadPasskeys, loadTokens, loadUsers, loadSettingsAndAudit]);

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

  const filteredAudit = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    if (!q) return auditEntries;
    return auditEntries.filter((entry) => {
      const hay = [
        entry.actorUsername ?? '',
        entry.action,
        entry.target ?? '',
        entry.detail ?? '',
        entry.ip ?? '',
        entry.createdAt
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [auditEntries, auditSearch]);

  const origin = typeof window !== 'undefined' ? window.location.origin : 'https://localhost:4173';

  const mcpSnippet = useMemo(() => {
    if (!newlyCreatedToken) return '';
    return JSON.stringify(
      {
        mcpServers: {
          modelscaper: {
            type: 'http',
            url: `${origin}/mcp`,
            headers: {
              Authorization: `Bearer ${newlyCreatedToken.rawToken}`
            }
          }
        }
      },
      null,
      2
    );
  }, [newlyCreatedToken, origin]);

  const curlSnippet = useMemo(() => {
    if (!newlyCreatedToken) return '';
    return `curl -H "Authorization: Bearer ${newlyCreatedToken.rawToken}" "${origin}/api/auth/me"`;
  }, [newlyCreatedToken, origin]);

  // --- Handlers: Tab 1 (Security) ---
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
      setBannerSuccess('Authenticator 2FA enabled! Save your 10 recovery codes below.');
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

  // --- Handlers: Tab 2 (API & MCP Tokens) ---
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

  // --- Handlers: Tab 3 (Admin Users) ---
  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    const displayName = newUserDisplayName.trim();
    const username = newUserUsername.trim();
    const email = newUserEmail.trim();
    if (!displayName || !username || !email) {
      setBannerError('Display name, username, and email are required.');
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
      setBannerSuccess(`User @${username} created.`);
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

  // --- Handlers: Tab 4 (Admin Settings) ---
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
      setBannerSuccess('Studio security settings saved.');
      await Promise.all([Promise.resolve(onAuthRefresh()), refreshAuditOnly()]);
    } catch (err) {
      setBannerError(err instanceof Error ? err.message : 'Failed to save security settings.');
    } finally {
      setSettingsSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) onClose();
      }}
    >
      <DialogContent
        aria-label="Security & Admin Management"
        className="max-w-4xl w-[min(920px,96vw)] max-h-[88dvh] gap-0 p-0 overflow-hidden"
      >
        {/* Modal Header */}
        <DialogHeader>
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-sky-500/30 bg-sky-500/10 text-sky-400">
              <ShieldCheck className="h-3.5 w-3.5" />
            </div>
            <div className="min-w-0">
              <DialogTitle>Security &amp; Access Control</DialogTitle>
              <DialogDescription className="truncate">
                Passkeys, Authenticator 2FA, API / MCP Tokens{isAdmin ? ', Users & Audit Logs' : ''}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        {/* Modal Tabs */}
        <Tabs
          value={activeTab}
          onValueChange={(val) => setActiveTab(val as ModalTab)}
          className="flex min-h-0 flex-1 flex-col overflow-hidden"
        >
          <div className="shrink-0 overflow-x-auto border-b border-border/80 bg-muted/30 px-4 py-1.5">
            <TabsList className="w-max min-w-full sm:w-auto sm:min-w-0" aria-label="Security sections">
              <TabsTrigger value="security" className="flex-none px-2.5">
                <KeyRound className="h-3 w-3" />
                <span>Passkeys &amp; 2FA OTP</span>
              </TabsTrigger>
              <TabsTrigger value="tokens" className="flex-none px-2.5">
                <Key className="h-3 w-3" />
                <span>API &amp; MCP Tokens</span>
              </TabsTrigger>
              {isAdmin && (
                <TabsTrigger value="users" className="flex-none px-2.5">
                  <Users className="h-3 w-3" />
                  <span>Users &amp; Roles</span>
                </TabsTrigger>
              )}
              {isAdmin && (
                <TabsTrigger value="settings" className="flex-none px-2.5">
                  <Sliders className="h-3 w-3" />
                  <span>Auth Settings &amp; Audit Log</span>
                </TabsTrigger>
              )}
            </TabsList>
          </div>

          {/* Scrollable Modal Body */}
          <div className="flex flex-1 flex-col gap-2.5 overflow-y-auto p-3 sm:p-4">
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

            {!user ? (
              <Card>
                <CardHeader>
                  <CardTitle>Not Signed In</CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="text-xs text-muted-foreground">
                    You are currently accessing the studio without an authenticated user session. Sign in to manage
                    passkeys, 2FA, and API tokens.
                  </p>
                </CardContent>
              </Card>
            ) : (
              <>
                {/* ==================== TAB 1: PASSKEYS & 2FA OTP ==================== */}
                <TabsContent value="security" className="mt-0 flex flex-col gap-2.5">
                  {/* User Profile Header */}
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
                        Sign in passwordless with Touch ID, Face ID, Windows Hello, iCloud Keychain, or a hardware
                        security key (YubiKey).
                      </p>

                      {!webAuthnSupported ? (
                        <div className="flex items-center gap-2 rounded-md border border-amber-500/35 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-300">
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                          <span>
                            This browser or context does not support WebAuthn Passkeys (HTTPS or localhost required).
                          </span>
                        </div>
                      ) : (
                        <form onSubmit={handleAddPasskey} className="flex flex-col gap-1.5 sm:flex-row sm:items-center">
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
                      {/* Newly revealed 10 single-use recovery codes */}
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
                            Store these codes safely now — they will not be shown again. If you lose access to your
                            authenticator app, each code grants one-time sign-in access.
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
                                width={184}
                                height={184}
                                className="block"
                              />
                            </div>
                            <div className="flex min-w-0 flex-1 flex-col gap-2">
                              <div className="text-xs font-semibold text-foreground">
                                1. Scan QR code with your authenticator app
                              </div>
                              <p className="text-[11px] leading-snug text-muted-foreground">
                                Use 1Password, Apple Passwords, Google Authenticator, or Authy. Can&apos;t scan? Enter
                                the manual Base32 key below:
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
                                <Label htmlFor="ms-totp-verify">2. Enter 6-digit verification code</Label>
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <Input
                                    id="ms-totp-verify"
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
                                Generates a QR code for any standard RFC 6238 authenticator app plus 10 single-use
                                recovery codes.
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
                                Password logins require a 6-digit code from your authenticator app or a single-use
                                recovery code.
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
                                <RefreshCw className="h-3 w-3" /> Regenerate Recovery Codes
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
                                  Regenerate Codes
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
                                  <Label htmlFor="ms-disable-totp-pw">Current Password *</Label>
                                  <Input
                                    id="ms-disable-totp-pw"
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
                                  <Label htmlFor="ms-disable-totp-code">6-Digit OTP (optional)</Label>
                                  <Input
                                    id="ms-disable-totp-code"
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
                            <Label htmlFor="ms-pw-current">Current Password</Label>
                            <Input
                              id="ms-pw-current"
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
                            <Label htmlFor="ms-pw-new">New Password (min 8 chars)</Label>
                            <Input
                              id="ms-pw-new"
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
                            <Label htmlFor="ms-pw-confirm">Confirm New Password</Label>
                            <Input
                              id="ms-pw-confirm"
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
                </TabsContent>

                {/* ==================== TAB 2: API & MCP TOKENS ==================== */}
                <TabsContent value="tokens" className="mt-0 flex flex-col gap-2.5">
                  {/* One-time reveal banner */}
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
                        Copy this token now — for security, ModelScaper only stores a cryptographic hash and cannot
                        display the raw secret again.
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
                          {copiedKey === 'raw-token' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                          {copiedKey === 'raw-token' ? 'Copied!' : 'Copy Token'}
                        </Button>
                      </div>

                      {/* MCP / Claude Code & cURL snippet */}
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

                  {/* Create Token Form */}
                  <Card>
                    <CardHeader>
                      <CardTitle>
                        <span className="inline-flex items-center gap-1.5">
                          <Plus className="h-3.5 w-3.5 text-sky-400" /> Create Personal Access Token
                        </span>
                        <Badge variant={ROLE_BADGE_VARIANT[user.role]}>Role: {user.role}</Badge>
                      </CardTitle>
                    </CardHeader>
                    <CardContent>
                      <form onSubmit={handleCreateToken} className="flex flex-col gap-2.5">
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          <div className="flex flex-col gap-1">
                            <Label htmlFor="ms-tok-name">Token Name *</Label>
                            <Input
                              id="ms-tok-name"
                              type="text"
                              placeholder="e.g. Claude Code MCP, CI Export Pipeline"
                              value={tokenName}
                              onChange={(e) => setTokenName(e.target.value)}
                              disabled={tokenCreateBusy}
                              required
                            />
                          </div>
                          <div className="flex flex-col gap-1">
                            <Label htmlFor="ms-tok-expiry">Expiration</Label>
                            <NativeSelect
                              id="ms-tok-expiry"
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
                          <Label>Scopes</Label>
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

                  {/* Existing Tokens List */}
                  <Card>
                    <CardHeader>
                      <CardTitle>
                        <span>Existing Tokens ({tokens.length})</span>
                        <Button
                          type="button"
                          variant="outline"
                          size="xs"
                          onClick={() => void loadTokens()}
                          disabled={tokensLoading}
                        >
                          <RefreshCw className={cn('h-3 w-3', tokensLoading && 'animate-spin')} /> Refresh
                        </Button>
                      </CardTitle>
                    </CardHeader>
                    <CardContent>
                      {tokensLoading ? (
                        <div className="flex items-center justify-center gap-2 rounded-md border border-dashed border-border/70 py-4 text-xs text-muted-foreground">
                          <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading tokens…
                        </div>
                      ) : tokens.length === 0 ? (
                        <div className="rounded-md border border-dashed border-border/70 py-3.5 text-center text-[11.5px] text-muted-foreground">
                          No personal access tokens created yet. Generate one above to connect MCP or API clients.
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
                </TabsContent>

                {/* ==================== TAB 3: USERS & ROLES (ADMIN) ==================== */}
                {isAdmin && (
                  <TabsContent value="users" className="mt-0 flex flex-col gap-2.5">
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

                    {/* Team Accounts & Create User */}
                    <Card>
                      <CardHeader>
                        <CardTitle className="flex-wrap gap-2">
                          <span className="inline-flex items-center gap-1.5">
                            <UserPlus className="h-3.5 w-3.5 text-sky-400" /> Team Accounts
                          </span>
                          <div className="flex items-center gap-1.5">
                            <Button
                              type="button"
                              size="xs"
                              variant={showCreateUser ? 'active' : 'default'}
                              onClick={() => setShowCreateUser((v) => !v)}
                            >
                              {showCreateUser ? <X className="h-3 w-3" /> : <Plus className="h-3 w-3" />}
                              {showCreateUser ? 'Close Form' : 'Create User'}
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
                          </div>
                        </CardTitle>
                      </CardHeader>

                      <CardContent className="gap-2.5">
                        {showCreateUser && (
                          <form
                            onSubmit={handleCreateUser}
                            className="flex flex-col gap-2 rounded-md border border-border/80 bg-muted/40 p-2.5"
                          >
                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                              <div className="flex flex-col gap-1">
                                <Label htmlFor="ms-nu-display">Display Name *</Label>
                                <Input
                                  id="ms-nu-display"
                                  type="text"
                                  placeholder="Jordan Chen"
                                  value={newUserDisplayName}
                                  onChange={(e) => setNewUserDisplayName(e.target.value)}
                                  disabled={createUserBusy}
                                  required
                                />
                              </div>
                              <div className="flex flex-col gap-1">
                                <Label htmlFor="ms-nu-username">Username *</Label>
                                <Input
                                  id="ms-nu-username"
                                  type="text"
                                  autoCapitalize="none"
                                  spellCheck={false}
                                  placeholder="jordan"
                                  value={newUserUsername}
                                  onChange={(e) => setNewUserUsername(e.target.value)}
                                  disabled={createUserBusy}
                                  required
                                />
                              </div>
                              <div className="flex flex-col gap-1">
                                <Label htmlFor="ms-nu-email">Email *</Label>
                                <Input
                                  id="ms-nu-email"
                                  type="email"
                                  placeholder="jordan@studio.local"
                                  value={newUserEmail}
                                  onChange={(e) => setNewUserEmail(e.target.value)}
                                  disabled={createUserBusy}
                                  required
                                />
                              </div>
                              <div className="flex flex-col gap-1">
                                <Label htmlFor="ms-nu-role">Role</Label>
                                <NativeSelect
                                  id="ms-nu-role"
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
                              <Label htmlFor="ms-nu-pw">Temporary Password (min 8 chars) *</Label>
                              <div className="flex items-center gap-1.5">
                                <Input
                                  id="ms-nu-pw"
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

                            <div className="flex justify-end gap-1.5">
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
                        )}

                        {/* Search filter */}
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
                  </TabsContent>
                )}

                {/* ==================== TAB 4: AUTH SETTINGS & AUDIT LOG (ADMIN) ==================== */}
                {isAdmin && (
                  <TabsContent value="settings" className="mt-0 flex flex-col gap-2.5">
                    {/* Studio Security Settings */}
                    <Card>
                      <CardHeader>
                        <CardTitle>
                          <span className="inline-flex items-center gap-1.5">
                            <Shield className="h-3.5 w-3.5 text-sky-400" /> Studio Security Settings
                          </span>
                          {settingsLoading && <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" />}
                        </CardTitle>
                      </CardHeader>

                      <CardContent>
                        <form onSubmit={handleSaveSettings} className="flex flex-col gap-2">
                          <label
                            htmlFor="ms-set-require-login"
                            className="flex cursor-pointer items-center justify-between gap-3 rounded-md border border-border/75 bg-background/60 px-2.5 py-2"
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-foreground">
                                Require Login to Access Studio &amp; API
                              </div>
                              <div className="mt-0.5 text-[11px] leading-snug text-muted-foreground">
                                When enabled, all studio views, asset endpoints, and MCP routes require an authenticated
                                session or bearer token.
                              </div>
                            </div>
                            <Switch
                              id="ms-set-require-login"
                              checked={settings.requireLogin}
                              onCheckedChange={(checked) =>
                                setSettings((prev) => ({ ...prev, requireLogin: checked }))
                              }
                              disabled={settingsSaving}
                            />
                          </label>

                          <label
                            htmlFor="ms-set-self-reg"
                            className="flex cursor-pointer items-center justify-between gap-3 rounded-md border border-border/75 bg-background/60 px-2.5 py-2"
                          >
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-foreground">Allow Self-Registration</div>
                              <div className="mt-0.5 text-[11px] leading-snug text-muted-foreground">
                                Display a &ldquo;Create Account&rdquo; tab on the sign-in screen for new users.
                              </div>
                            </div>
                            <Switch
                              id="ms-set-self-reg"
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

                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                            <div className="flex flex-col gap-1">
                              <Label htmlFor="ms-set-default-role">Default Registration Role</Label>
                              <NativeSelect
                                id="ms-set-default-role"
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
                              <Label htmlFor="ms-set-ttl">Session Lifetime (hours)</Label>
                              <Input
                                id="ms-set-ttl"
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

                            <div className="flex flex-col gap-1">
                              <Label htmlFor="ms-set-title">Studio Title</Label>
                              <Input
                                id="ms-set-title"
                                type="text"
                                placeholder="ModelScaper"
                                value={settings.studioTitle}
                                onChange={(e) =>
                                  setSettings((prev) => ({ ...prev, studioTitle: e.target.value }))
                                }
                                disabled={settingsSaving}
                              />
                            </div>
                          </div>

                          <div className="flex justify-end pt-0.5">
                            <Button type="submit" variant="default" size="sm" disabled={settingsSaving}>
                              {settingsSaving ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Save className="h-3.5 w-3.5" />
                              )}
                              {settingsSaving ? 'Saving…' : 'Save Settings'}
                            </Button>
                          </div>
                        </form>
                      </CardContent>
                    </Card>

                    {/* Security Audit Log */}
                    <Card>
                      <CardHeader>
                        <CardTitle className="flex-wrap gap-2">
                          <span className="inline-flex items-center gap-1.5">
                            <ScrollText className="h-3.5 w-3.5 text-sky-400" /> Security Audit Log
                          </span>
                          <div className="flex items-center gap-1.5">
                            <Badge variant="secondary">{filteredAudit.length} events</Badge>
                            <Button
                              type="button"
                              variant="outline"
                              size="xs"
                              onClick={() => void refreshAuditOnly()}
                              disabled={auditLoading}
                            >
                              <RefreshCw className={cn('h-3 w-3', auditLoading && 'animate-spin')} /> Refresh
                            </Button>
                          </div>
                        </CardTitle>
                      </CardHeader>

                      <CardContent className="gap-2">
                        <div className="relative flex items-center">
                          <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-muted-foreground" />
                          <Input
                            className="pl-8"
                            type="search"
                            placeholder="Search by actor, action, target, detail, IP, or timestamp…"
                            value={auditSearch}
                            onChange={(e) => setAuditSearch(e.target.value)}
                          />
                        </div>

                        {auditLoading ? (
                          <div className="flex items-center justify-center gap-2 rounded-md border border-dashed border-border/70 py-4 text-xs text-muted-foreground">
                            <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading audit events…
                          </div>
                        ) : filteredAudit.length === 0 ? (
                          <div className="rounded-md border border-dashed border-border/70 py-3.5 text-center text-[11.5px] text-muted-foreground">
                            No audit events match your filter.
                          </div>
                        ) : (
                          <div className="max-h-[280px] divide-y divide-border/50 overflow-y-auto rounded-md border border-border/70 bg-background/60">
                            {filteredAudit.map((entry) => (
                              <div
                                key={entry.id}
                                className="flex flex-col gap-1 px-2.5 py-2 text-[11.5px] sm:flex-row sm:items-center sm:justify-between"
                              >
                                <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                                  <Badge variant={getAuditBadgeVariant(entry.action)}>{entry.action}</Badge>
                                  <span className="font-semibold text-foreground">
                                    {entry.actorUsername ? `@${entry.actorUsername}` : 'system'}
                                  </span>
                                  {entry.target && (
                                    <span className="text-foreground/85">
                                      &rarr;{' '}
                                      <code className="rounded bg-muted px-1 py-0.5 font-mono text-[10.5px]">
                                        {entry.target}
                                      </code>
                                    </span>
                                  )}
                                  {entry.detail && (
                                    <span className="text-muted-foreground">&middot; {entry.detail}</span>
                                  )}
                                </div>
                                <div className="flex shrink-0 items-center gap-1.5 text-[10.5px] text-muted-foreground">
                                  {entry.ip && (
                                    <code className="rounded bg-muted px-1 py-0.5 font-mono text-[10px]">
                                      {entry.ip}
                                    </code>
                                  )}
                                  <span className="whitespace-nowrap">{formatDateTime(entry.createdAt)}</span>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </CardContent>
                    </Card>
                  </TabsContent>
                )}
              </>
            )}
          </div>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
};
