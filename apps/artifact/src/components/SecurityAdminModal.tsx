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

const ROLE_BADGE_CLASS: Record<AuthRole, string> = {
  admin: 'purple',
  creator: 'cyan',
  reviewer: 'amber',
  viewer: ''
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

function getAuditBadgeClass(action: string): string {
  const lower = action.toLowerCase();
  if (lower.includes('fail') || lower.includes('delete') || lower.includes('revoke') || lower.includes('disable')) {
    return 'amber';
  }
  if (lower.includes('admin') || lower.includes('role') || lower.includes('settings')) {
    return 'purple';
  }
  if (lower.includes('login') || lower.includes('passkey') || lower.includes('totp') || lower.includes('setup')) {
    return 'green';
  }
  return 'cyan';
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

  // Close on Escape
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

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

  if (!open) return null;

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
    <div
      className="ms-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Security & Admin Management"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="ms-modal ms-sec-modal">
        {/* Modal Header */}
        <div className="ms-modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
            <ShieldCheck size={18} color="#38bdf8" style={{ flexShrink: 0 }} />
            <div style={{ minWidth: 0 }}>
              <div style={{ fontWeight: 700, fontSize: 15 }}>Security &amp; Access Control</div>
              <div style={{ fontSize: 11.5, color: '#94a3b8' }}>
                Passkeys, Authenticator 2FA, API / MCP Tokens{isAdmin ? ', Users & Audit Logs' : ''}
              </div>
            </div>
          </div>
          <button type="button" className="ms-btn ms-btn-sm" onClick={onClose} aria-label="Close Security Modal">
            <X size={15} /> Close
          </button>
        </div>

        {/* Modal Tabs */}
        <div className="ms-tabs" role="tablist" aria-label="Security sections">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'security'}
            className={`ms-tab ${activeTab === 'security' ? 'active' : ''}`}
            onClick={() => setActiveTab('security')}
          >
            <KeyRound size={13} /> Passkeys &amp; 2FA OTP
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'tokens'}
            className={`ms-tab ${activeTab === 'tokens' ? 'active' : ''}`}
            onClick={() => setActiveTab('tokens')}
          >
            <Key size={13} /> API &amp; MCP Tokens
          </button>
          {isAdmin && (
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'users'}
              className={`ms-tab ${activeTab === 'users' ? 'active' : ''}`}
              onClick={() => setActiveTab('users')}
            >
              <Users size={13} /> Users &amp; Roles
            </button>
          )}
          {isAdmin && (
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'settings'}
              className={`ms-tab ${activeTab === 'settings' ? 'active' : ''}`}
              onClick={() => setActiveTab('settings')}
            >
              <Sliders size={13} /> Auth Settings &amp; Audit Log
            </button>
          )}
        </div>

        {/* Scrollable Modal Body */}
        <div className="ms-modal-body ms-sec-body">
          {bannerError && (
            <div className="ms-sec-alert error" role="alert">
              <AlertTriangle size={15} style={{ flexShrink: 0, marginTop: 1 }} />
              <span style={{ flex: 1 }}>{bannerError}</span>
              <button
                type="button"
                className="ms-sec-dismiss"
                onClick={() => setBannerError(null)}
                aria-label="Dismiss error"
              >
                <X size={13} />
              </button>
            </div>
          )}

          {bannerSuccess && (
            <div className="ms-sec-alert success" role="status">
              <CheckCircle2 size={15} style={{ flexShrink: 0, marginTop: 1 }} />
              <span style={{ flex: 1 }}>{bannerSuccess}</span>
              <button
                type="button"
                className="ms-sec-dismiss"
                onClick={() => setBannerSuccess(null)}
                aria-label="Dismiss notification"
              >
                <X size={13} />
              </button>
            </div>
          )}

          {!user ? (
            <div className="ms-section">
              <div className="ms-section-title">Not Signed In</div>
              <p style={{ margin: 0, color: '#94a3b8', fontSize: 12.5 }}>
                You are currently accessing the studio without an authenticated user session. Sign in to manage
                passkeys, 2FA, and API tokens.
              </p>
            </div>
          ) : (
            <>
              {/* ==================== TAB 1: PASSKEYS & 2FA OTP ==================== */}
              {activeTab === 'security' && (
                <div className="ms-sec-stack">
                  {/* User Profile Header */}
                  <div className="ms-section ms-sec-profile">
                    <div className="ms-sec-profile-left">
                      <div className="ms-sec-avatar" aria-hidden="true">
                        {getInitials(user.displayName, user.username)}
                      </div>
                      <div style={{ minWidth: 0 }}>
                        <div className="ms-sec-profile-name">
                          <span>{user.displayName}</span>
                          <span className={`ms-badge ${ROLE_BADGE_CLASS[user.role]}`}>
                            {user.role.toUpperCase()}
                          </span>
                          <span className={`ms-badge ${user.totpEnabled ? 'green' : 'amber'}`}>
                            {user.totpEnabled ? '2FA Active' : '2FA Off'}
                          </span>
                        </div>
                        <div className="ms-sec-meta">
                          @{user.username} &middot; {user.email} &middot; {user.passkeyCount}{' '}
                          {user.passkeyCount === 1 ? 'passkey' : 'passkeys'}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      className="ms-btn danger"
                      onClick={handleSignOut}
                      disabled={logoutBusy}
                    >
                      {logoutBusy ? <Loader2 size={14} className="spin" /> : <LogOut size={14} />}
                      Sign Out
                    </button>
                  </div>

                  {/* WebAuthn Passkeys */}
                  <div className="ms-section">
                    <div className="ms-section-title">
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                        <Fingerprint size={14} color="#38bdf8" /> WebAuthn Passkeys
                      </span>
                      <span className="ms-badge cyan">{passkeys.length} registered</span>
                    </div>

                    <p className="ms-sec-hint">
                      Sign in passwordless with Touch ID, Face ID, Windows Hello, iCloud Keychain, or a hardware
                      security key (YubiKey).
                    </p>

                    {!webAuthnSupported ? (
                      <div className="ms-sec-alert warn">
                        <AlertTriangle size={14} style={{ flexShrink: 0 }} />
                        <span>This browser or context does not support WebAuthn Passkeys (HTTPS or localhost required).</span>
                      </div>
                    ) : (
                      <form onSubmit={handleAddPasskey} className="ms-sec-inline-form">
                        <input
                          className="ms-input"
                          type="text"
                          placeholder="Device label (e.g. MacBook Touch ID, iPhone Passkey)"
                          value={deviceName}
                          onChange={(e) => setDeviceName(e.target.value)}
                          disabled={passkeyEnrollBusy}
                        />
                        <button type="submit" className="ms-btn primary" disabled={passkeyEnrollBusy}>
                          {passkeyEnrollBusy ? (
                            <Loader2 size={14} className="spin" />
                          ) : (
                            <Plus size={14} />
                          )}
                          {passkeyEnrollBusy ? 'Waiting for Device…' : 'Add Passkey'}
                        </button>
                      </form>
                    )}

                    {passkeysLoading ? (
                      <div className="ms-sec-empty">
                        <Loader2 size={15} className="spin" /> Loading passkeys…
                      </div>
                    ) : passkeys.length === 0 ? (
                      <div className="ms-sec-empty">
                        No passkeys enrolled yet. Add one above for instant one-touch sign-in.
                      </div>
                    ) : (
                      <div className="ms-sec-list">
                        {passkeys.map((pk) => (
                          <div key={pk.id} className="ms-sec-row-card">
                            <div style={{ minWidth: 0, flex: 1 }}>
                              <div className="ms-sec-row-title">
                                <Fingerprint size={14} color="#38bdf8" />
                                <span>{pk.deviceName || 'Unnamed Passkey'}</span>
                                <span className="ms-badge">{pk.deviceType}</span>
                                {pk.backedUp && <span className="ms-badge green">Synced</span>}
                              </div>
                              <div className="ms-sec-meta">
                                Added {formatDateTime(pk.createdAt)} &middot; Last used{' '}
                                {formatDateTime(pk.lastUsedAt)}
                              </div>
                            </div>
                            <button
                              type="button"
                              className="ms-btn ms-btn-sm danger"
                              onClick={() => handleRevokePasskey(pk.id, pk.deviceName || 'Passkey')}
                              disabled={revokingPasskeyId === pk.id}
                            >
                              {revokingPasskeyId === pk.id ? (
                                <Loader2 size={12} className="spin" />
                              ) : (
                                <Trash2 size={12} />
                              )}
                              Revoke
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Authenticator App (TOTP 2FA) */}
                  <div className="ms-section">
                    <div className="ms-section-title">
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                        <QrCode size={14} color="#38bdf8" /> Authenticator App (TOTP 2FA)
                      </span>
                      <span className={`ms-badge ${user.totpEnabled ? 'green' : 'amber'}`}>
                        {user.totpEnabled ? 'Enabled' : 'Not Configured'}
                      </span>
                    </div>

                    {/* Newly revealed 10 single-use recovery codes */}
                    {revealedRecoveryCodes && (
                      <div className="ms-sec-recovery-box">
                        <div className="ms-sec-recovery-header">
                          <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontWeight: 700, color: '#fcd34d' }}>
                            <ShieldAlert size={16} />
                            <span>Save Your 10 Single-Use Recovery Codes</span>
                          </div>
                          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                            <button
                              type="button"
                              className="ms-btn ms-btn-sm"
                              onClick={() =>
                                copyToClipboard(revealedRecoveryCodes.join('\n'), 'recovery-codes')
                              }
                            >
                              {copiedKey === 'recovery-codes' ? (
                                <Check size={12} color="#6ee7b7" />
                              ) : (
                                <Copy size={12} />
                              )}
                              {copiedKey === 'recovery-codes' ? 'Copied!' : 'Copy All'}
                            </button>
                            <button
                              type="button"
                              className="ms-btn ms-btn-sm"
                              onClick={handleDownloadRecoveryCodes}
                            >
                              <Download size={12} /> Download .txt
                            </button>
                          </div>
                        </div>
                        <p className="ms-sec-hint" style={{ color: '#fde68a' }}>
                          Store these codes safely now — they will not be shown again. If you lose access to your
                          authenticator app, each code grants one-time sign-in access.
                        </p>
                        <div className="ms-sec-codes-grid">
                          {revealedRecoveryCodes.map((code) => (
                            <code key={code} className="ms-sec-code-pill">
                              {code}
                            </code>
                          ))}
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                          <button
                            type="button"
                            className="ms-btn ms-btn-sm success"
                            onClick={() => setRevealedRecoveryCodes(null)}
                          >
                            <CheckCircle2 size={13} /> I&apos;ve Saved My Codes
                          </button>
                        </div>
                      </div>
                    )}

                    {!user.totpEnabled ? (
                      totpSetup ? (
                        <div className="ms-sec-qr-wrap">
                          <div className="ms-sec-qr-box">
                            <img
                              src={`data:image/svg+xml;utf8,${encodeURIComponent(totpSetup.qrSvg)}`}
                              alt="TOTP QR Code"
                              width={184}
                              height={184}
                            />
                          </div>
                          <div className="ms-sec-qr-steps">
                            <div style={{ fontWeight: 600, fontSize: 13 }}>
                              1. Scan QR code with your authenticator app
                            </div>
                            <p className="ms-sec-hint">
                              Use 1Password, Apple Passwords, Google Authenticator, or Authy. Can&apos;t scan? Enter
                              the manual Base32 key below:
                            </p>
                            <div className="ms-sec-secret-row">
                              <code className="ms-sec-mono">{totpSetup.secret}</code>
                              <button
                                type="button"
                                className="ms-btn ms-btn-sm"
                                onClick={() => copyToClipboard(totpSetup.secret, 'totp-secret')}
                              >
                                {copiedKey === 'totp-secret' ? (
                                  <Check size={12} color="#6ee7b7" />
                                ) : (
                                  <Copy size={12} />
                                )}
                                {copiedKey === 'totp-secret' ? 'Copied' : 'Copy Key'}
                              </button>
                            </div>

                            <form onSubmit={handleVerifyTotp} className="ms-sec-stack" style={{ marginTop: 4 }}>
                              <div className="ms-field">
                                <label htmlFor="ms-totp-verify">2. Enter 6-digit verification code</label>
                                <div className="ms-sec-inline-form">
                                  <input
                                    id="ms-totp-verify"
                                    className="ms-input ms-sec-otp-input"
                                    type="text"
                                    inputMode="numeric"
                                    autoComplete="one-time-code"
                                    placeholder="000000"
                                    maxLength={8}
                                    value={totpVerifyCode}
                                    onChange={(e) => setTotpVerifyCode(e.target.value)}
                                    disabled={totpVerifyBusy}
                                  />
                                  <button type="submit" className="ms-btn primary" disabled={totpVerifyBusy}>
                                    {totpVerifyBusy ? (
                                      <Loader2 size={14} className="spin" />
                                    ) : (
                                      <ShieldCheck size={14} />
                                    )}
                                    Verify &amp; Enable 2FA
                                  </button>
                                  <button
                                    type="button"
                                    className="ms-btn"
                                    onClick={() => {
                                      setTotpSetup(null);
                                      setTotpVerifyCode('');
                                    }}
                                    disabled={totpVerifyBusy}
                                  >
                                    Cancel
                                  </button>
                                </div>
                              </div>
                            </form>
                          </div>
                        </div>
                      ) : (
                        <div className="ms-sec-row-card">
                          <div style={{ flex: 1 }}>
                            <div style={{ fontWeight: 600 }}>Protect password sign-in with 6-digit OTP codes</div>
                            <div className="ms-sec-meta">
                              Generates a QR code for any standard RFC 6238 authenticator app plus 10 single-use
                              recovery codes.
                            </div>
                          </div>
                          <button
                            type="button"
                            className="ms-btn primary"
                            onClick={handleStartTotpSetup}
                            disabled={totpSetupBusy}
                          >
                            {totpSetupBusy ? <Loader2 size={14} className="spin" /> : <QrCode size={14} />}
                            Set Up Authenticator App
                          </button>
                        </div>
                      )
                    ) : (
                      <div className="ms-sec-stack">
                        <div className="ms-sec-row-card">
                          <div style={{ flex: 1 }}>
                            <div className="ms-sec-row-title">
                              <ShieldCheck size={15} color="#10b981" />
                              <span>Authenticator 2FA is active</span>
                              <span
                                className={`ms-badge ${user.recoveryCodesRemaining <= 3 ? 'amber' : 'green'}`}
                              >
                                {user.recoveryCodesRemaining} recovery{' '}
                                {user.recoveryCodesRemaining === 1 ? 'code' : 'codes'} left
                              </span>
                            </div>
                            <div className="ms-sec-meta">
                              Password logins require a 6-digit code from your authenticator app or a single-use
                              recovery code.
                            </div>
                          </div>
                          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                            <button
                              type="button"
                              className="ms-btn ms-btn-sm"
                              onClick={() => {
                                setShowRegenerateForm((v) => !v);
                                setShowDisableForm(false);
                              }}
                            >
                              <RefreshCw size={12} /> Regenerate Recovery Codes
                            </button>
                            <button
                              type="button"
                              className="ms-btn ms-btn-sm danger"
                              onClick={() => {
                                setShowDisableForm((v) => !v);
                                setShowRegenerateForm(false);
                              }}
                            >
                              <ShieldOff size={12} /> Disable 2FA
                            </button>
                          </div>
                        </div>

                        {showRegenerateForm && (
                          <form onSubmit={handleRegenerateRecoveryCodes} className="ms-sec-subdrawer">
                            <div style={{ fontWeight: 600, fontSize: 12 }}>
                              Regenerate Recovery Codes (invalidates all previous unused codes)
                            </div>
                            <div className="ms-sec-inline-form">
                              <input
                                className="ms-input ms-sec-otp-input"
                                type="text"
                                inputMode="numeric"
                                autoComplete="one-time-code"
                                placeholder="Current 6-digit OTP"
                                maxLength={8}
                                value={regenCode}
                                onChange={(e) => setRegenCode(e.target.value)}
                                disabled={regenBusy}
                              />
                              <button type="submit" className="ms-btn primary" disabled={regenBusy}>
                                {regenBusy ? <Loader2 size={13} className="spin" /> : <RefreshCw size={13} />}
                                Regenerate Codes
                              </button>
                              <button
                                type="button"
                                className="ms-btn"
                                onClick={() => {
                                  setShowRegenerateForm(false);
                                  setRegenCode('');
                                }}
                                disabled={regenBusy}
                              >
                                Cancel
                              </button>
                            </div>
                          </form>
                        )}

                        {showDisableForm && (
                          <form onSubmit={handleDisableTotp} className="ms-sec-subdrawer danger">
                            <div style={{ fontWeight: 600, fontSize: 12, color: '#fca5a5' }}>
                              Confirm Disable Authenticator 2FA
                            </div>
                            <div className="ms-grid-2 ms-sec-grid-responsive">
                              <div className="ms-field">
                                <label htmlFor="ms-disable-totp-pw">Current Password *</label>
                                <input
                                  id="ms-disable-totp-pw"
                                  className="ms-input"
                                  type="password"
                                  autoComplete="current-password"
                                  placeholder="Enter your password"
                                  value={disablePassword}
                                  onChange={(e) => setDisablePassword(e.target.value)}
                                  disabled={disableBusy}
                                  required
                                />
                              </div>
                              <div className="ms-field">
                                <label htmlFor="ms-disable-totp-code">6-Digit OTP (optional)</label>
                                <input
                                  id="ms-disable-totp-code"
                                  className="ms-input"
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
                            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
                              <button
                                type="button"
                                className="ms-btn ms-btn-sm"
                                onClick={() => {
                                  setShowDisableForm(false);
                                  setDisablePassword('');
                                  setDisableCode('');
                                }}
                                disabled={disableBusy}
                              >
                                Cancel
                              </button>
                              <button type="submit" className="ms-btn ms-btn-sm danger" disabled={disableBusy}>
                                {disableBusy ? <Loader2 size={13} className="spin" /> : <ShieldOff size={13} />}
                                Disable 2FA
                              </button>
                            </div>
                          </form>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Change Password */}
                  <div className="ms-section">
                    <div className="ms-section-title">
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                        <Lock size={14} color="#38bdf8" /> Change Password
                      </span>
                      <button
                        type="button"
                        className="ms-btn ms-btn-sm"
                        onClick={() => setShowChangePasswords((v) => !v)}
                      >
                        {showChangePasswords ? <EyeOff size={12} /> : <Eye size={12} />}
                        {showChangePasswords ? 'Hide' : 'Show'}
                      </button>
                    </div>
                    <form onSubmit={handleChangePassword} className="ms-sec-stack">
                      <div className="ms-grid-3 ms-sec-grid-responsive">
                        <div className="ms-field">
                          <label htmlFor="ms-pw-current">Current Password</label>
                          <input
                            id="ms-pw-current"
                            className="ms-input"
                            type={showChangePasswords ? 'text' : 'password'}
                            autoComplete="current-password"
                            placeholder="Current password"
                            value={currentPassword}
                            onChange={(e) => setCurrentPassword(e.target.value)}
                            disabled={passwordBusy}
                            required
                          />
                        </div>
                        <div className="ms-field">
                          <label htmlFor="ms-pw-new">New Password (min 8 chars)</label>
                          <input
                            id="ms-pw-new"
                            className="ms-input"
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
                        <div className="ms-field">
                          <label htmlFor="ms-pw-confirm">Confirm New Password</label>
                          <input
                            id="ms-pw-confirm"
                            className="ms-input"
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
                      <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                        <button type="submit" className="ms-btn primary" disabled={passwordBusy}>
                          {passwordBusy ? <Loader2 size={14} className="spin" /> : <Save size={14} />}
                          Update Password
                        </button>
                      </div>
                    </form>
                  </div>
                </div>
              )}

              {/* ==================== TAB 2: API & MCP TOKENS ==================== */}
              {activeTab === 'tokens' && (
                <div className="ms-sec-stack">
                  {/* One-time reveal banner */}
                  {newlyCreatedToken && (
                    <div className="ms-sec-token-reveal">
                      <div className="ms-sec-recovery-header">
                        <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontWeight: 700, color: '#6ee7b7' }}>
                          <CheckCircle2 size={16} />
                          <span>New Personal Access Token: {newlyCreatedToken.token.name}</span>
                        </div>
                        <button
                          type="button"
                          className="ms-btn ms-btn-sm"
                          onClick={() => setNewlyCreatedToken(null)}
                        >
                          Done, Hide Token
                        </button>
                      </div>

                      <p className="ms-sec-hint" style={{ color: '#a7f3d0' }}>
                        Copy this token now — for security, ModelScaper only stores a cryptographic hash and cannot
                        display the raw secret again.
                      </p>

                      <div className="ms-sec-secret-row">
                        <code className="ms-sec-mono" style={{ color: '#e2e8f0' }}>
                          {newlyCreatedToken.rawToken}
                        </code>
                        <button
                          type="button"
                          className="ms-btn ms-btn-sm primary"
                          onClick={() => copyToClipboard(newlyCreatedToken.rawToken, 'raw-token')}
                        >
                          {copiedKey === 'raw-token' ? <Check size={12} /> : <Copy size={12} />}
                          {copiedKey === 'raw-token' ? 'Copied!' : 'Copy Token'}
                        </button>
                      </div>

                      {/* MCP / Claude Code & cURL snippet */}
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', marginTop: 4 }}>
                        <div className="ms-segmented" style={{ width: 'auto' }}>
                          <button
                            type="button"
                            className={`ms-seg-btn ${snippetFormat === 'mcp' ? 'active' : ''}`}
                            onClick={() => setSnippetFormat('mcp')}
                          >
                            MCP / Claude Code JSON
                          </button>
                          <button
                            type="button"
                            className={`ms-seg-btn ${snippetFormat === 'curl' ? 'active' : ''}`}
                            onClick={() => setSnippetFormat('curl')}
                          >
                            cURL Header
                          </button>
                        </div>
                        <button
                          type="button"
                          className="ms-btn ms-btn-sm"
                          onClick={() =>
                            copyToClipboard(
                              snippetFormat === 'mcp' ? mcpSnippet : curlSnippet,
                              'token-snippet'
                            )
                          }
                        >
                          {copiedKey === 'token-snippet' ? (
                            <Check size={12} color="#6ee7b7" />
                          ) : (
                            <Terminal size={12} />
                          )}
                          {copiedKey === 'token-snippet' ? 'Snippet Copied!' : 'Copy Snippet'}
                        </button>
                      </div>

                      <pre className="ms-sec-snippet">
                        <code>{snippetFormat === 'mcp' ? mcpSnippet : curlSnippet}</code>
                      </pre>
                    </div>
                  )}

                  {/* Create Token Form */}
                  <div className="ms-section">
                    <div className="ms-section-title">
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                        <Plus size={14} color="#38bdf8" /> Create Personal Access Token
                      </span>
                      <span className={`ms-badge ${ROLE_BADGE_CLASS[user.role]}`}>
                        Role: {user.role}
                      </span>
                    </div>

                    <form onSubmit={handleCreateToken} className="ms-sec-stack">
                      <div className="ms-grid-2 ms-sec-grid-responsive">
                        <div className="ms-field">
                          <label htmlFor="ms-tok-name">Token Name *</label>
                          <input
                            id="ms-tok-name"
                            className="ms-input"
                            type="text"
                            placeholder="e.g. Claude Code MCP, CI Export Pipeline"
                            value={tokenName}
                            onChange={(e) => setTokenName(e.target.value)}
                            disabled={tokenCreateBusy}
                            required
                          />
                        </div>
                        <div className="ms-field">
                          <label htmlFor="ms-tok-expiry">Expiration</label>
                          <select
                            id="ms-tok-expiry"
                            className="ms-select"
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
                          </select>
                        </div>
                      </div>

                      <div className="ms-field">
                        <label>Scopes</label>
                        <div className="ms-grid-2 ms-sec-grid-responsive">
                          {SCOPE_DEFS.filter((def) => !def.adminOnly || isAdmin).map((def) => {
                            const allowed = ROLE_ORDER[user.role] >= ROLE_ORDER[def.minRole];
                            const checked = allowed && tokenScopes.includes(def.scope);
                            return (
                              <label
                                key={def.scope}
                                className={`ms-sec-scope-card ${checked ? 'selected' : ''} ${!allowed ? 'disabled' : ''}`}
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  disabled={!allowed || tokenCreateBusy}
                                  onChange={() => toggleScope(def.scope)}
                                />
                                <div style={{ minWidth: 0 }}>
                                  <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                    <code style={{ fontWeight: 700, fontSize: 11.5 }}>{def.label}</code>
                                    {!allowed && (
                                      <span className="ms-badge amber">Requires {def.minRole}+</span>
                                    )}
                                  </div>
                                  <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 2 }}>
                                    {def.description}
                                  </div>
                                </div>
                              </label>
                            );
                          })}
                        </div>
                      </div>

                      <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                        <button type="submit" className="ms-btn primary" disabled={tokenCreateBusy}>
                          {tokenCreateBusy ? <Loader2 size={14} className="spin" /> : <Key size={14} />}
                          {tokenCreateBusy ? 'Generating…' : 'Generate Token'}
                        </button>
                      </div>
                    </form>
                  </div>

                  {/* Existing Tokens List */}
                  <div className="ms-section">
                    <div className="ms-section-title">
                      <span>Existing Tokens ({tokens.length})</span>
                      <button
                        type="button"
                        className="ms-btn ms-btn-sm"
                        onClick={() => void loadTokens()}
                        disabled={tokensLoading}
                      >
                        <RefreshCw size={12} className={tokensLoading ? 'spin' : ''} /> Refresh
                      </button>
                    </div>

                    {tokensLoading ? (
                      <div className="ms-sec-empty">
                        <Loader2 size={15} className="spin" /> Loading tokens…
                      </div>
                    ) : tokens.length === 0 ? (
                      <div className="ms-sec-empty">
                        No personal access tokens created yet. Generate one above to connect MCP or API clients.
                      </div>
                    ) : (
                      <div className="ms-sec-list">
                        {tokens.map((tok) => {
                          const isRevoked = Boolean(tok.revokedAt);
                          return (
                            <div
                              key={tok.id}
                              className={`ms-sec-row-card ${isRevoked ? 'muted' : ''}`}
                            >
                              <div style={{ flex: 1, minWidth: 0 }}>
                                <div className="ms-sec-row-title">
                                  <span>{tok.name}</span>
                                  <code className="ms-badge">{tok.tokenPrefix}…</code>
                                  {isRevoked && <span className="ms-badge amber">Revoked</span>}
                                </div>
                                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 5 }}>
                                  {tok.scopes.map((s) => (
                                    <span key={s} className="ms-badge cyan">
                                      {s}
                                    </span>
                                  ))}
                                </div>
                                <div className="ms-sec-meta" style={{ marginTop: 5 }}>
                                  Created {formatDateTime(tok.createdAt)} &middot; Last used{' '}
                                  {formatDateTime(tok.lastUsedAt)} &middot; Expires{' '}
                                  {tok.expiresAt ? formatDateTime(tok.expiresAt) : 'Never'}
                                </div>
                              </div>
                              {!isRevoked && (
                                <button
                                  type="button"
                                  className="ms-btn ms-btn-sm danger"
                                  onClick={() => handleRevokeToken(tok.id, tok.name)}
                                  disabled={revokingTokenId === tok.id}
                                >
                                  {revokingTokenId === tok.id ? (
                                    <Loader2 size={12} className="spin" />
                                  ) : (
                                    <Trash2 size={12} />
                                  )}
                                  Revoke
                                </button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* ==================== TAB 3: USERS & ROLES (ADMIN) ==================== */}
              {activeTab === 'users' && isAdmin && (
                <div className="ms-sec-stack">
                  {/* Role Legend Strip */}
                  <div className="ms-sec-role-legend">
                    {ROLE_DESCRIPTIONS.map((item) => (
                      <div key={item.role} className="ms-sec-role-pill-card">
                        <span className={`ms-badge ${ROLE_BADGE_CLASS[item.role]}`}>{item.label}</span>
                        <span>{item.summary}</span>
                      </div>
                    ))}
                  </div>

                  {/* Create User Collapsible Section */}
                  <div className="ms-section">
                    <div className="ms-section-title">
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                        <UserPlus size={14} color="#38bdf8" /> Team Accounts
                      </span>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button
                          type="button"
                          className={`ms-btn ms-btn-sm ${showCreateUser ? 'active' : 'primary'}`}
                          onClick={() => setShowCreateUser((v) => !v)}
                        >
                          {showCreateUser ? <X size={12} /> : <Plus size={12} />}
                          {showCreateUser ? 'Close Form' : 'Create User'}
                        </button>
                        <button
                          type="button"
                          className="ms-btn ms-btn-sm"
                          onClick={() => void loadUsers()}
                          disabled={usersLoading}
                        >
                          <RefreshCw size={12} className={usersLoading ? 'spin' : ''} />
                        </button>
                      </div>
                    </div>

                    {showCreateUser && (
                      <form onSubmit={handleCreateUser} className="ms-sec-subdrawer">
                        <div className="ms-grid-2 ms-sec-grid-responsive">
                          <div className="ms-field">
                            <label htmlFor="ms-nu-display">Display Name *</label>
                            <input
                              id="ms-nu-display"
                              className="ms-input"
                              type="text"
                              placeholder="Jordan Chen"
                              value={newUserDisplayName}
                              onChange={(e) => setNewUserDisplayName(e.target.value)}
                              disabled={createUserBusy}
                              required
                            />
                          </div>
                          <div className="ms-field">
                            <label htmlFor="ms-nu-username">Username *</label>
                            <input
                              id="ms-nu-username"
                              className="ms-input"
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
                          <div className="ms-field">
                            <label htmlFor="ms-nu-email">Email *</label>
                            <input
                              id="ms-nu-email"
                              className="ms-input"
                              type="email"
                              placeholder="jordan@studio.local"
                              value={newUserEmail}
                              onChange={(e) => setNewUserEmail(e.target.value)}
                              disabled={createUserBusy}
                              required
                            />
                          </div>
                          <div className="ms-field">
                            <label htmlFor="ms-nu-role">Role</label>
                            <select
                              id="ms-nu-role"
                              className="ms-select"
                              value={newUserRole}
                              onChange={(e) => setNewUserRole(e.target.value as AuthRole)}
                              disabled={createUserBusy}
                            >
                              <option value="admin">Admin</option>
                              <option value="creator">Creator</option>
                              <option value="reviewer">Reviewer</option>
                              <option value="viewer">Viewer</option>
                            </select>
                          </div>
                        </div>

                        <div className="ms-field">
                          <label htmlFor="ms-nu-pw">Temporary Password (min 8 chars) *</label>
                          <div className="ms-auth-password-wrap">
                            <input
                              id="ms-nu-pw"
                              className="ms-input"
                              type={showNewUserPassword ? 'text' : 'password'}
                              autoComplete="new-password"
                              placeholder="Initial password"
                              minLength={8}
                              value={newUserPassword}
                              onChange={(e) => setNewUserPassword(e.target.value)}
                              disabled={createUserBusy}
                              required
                            />
                            <button
                              type="button"
                              className="ms-btn ms-btn-sm"
                              onClick={() => setShowNewUserPassword((v) => !v)}
                              aria-label={showNewUserPassword ? 'Hide password' : 'Show password'}
                            >
                              {showNewUserPassword ? <EyeOff size={13} /> : <Eye size={13} />}
                            </button>
                          </div>
                        </div>

                        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 6 }}>
                          <button
                            type="button"
                            className="ms-btn ms-btn-sm"
                            onClick={() => setShowCreateUser(false)}
                            disabled={createUserBusy}
                          >
                            Cancel
                          </button>
                          <button type="submit" className="ms-btn ms-btn-sm primary" disabled={createUserBusy}>
                            {createUserBusy ? <Loader2 size={13} className="spin" /> : <UserPlus size={13} />}
                            Create User
                          </button>
                        </div>
                      </form>
                    )}

                    {/* Search filter */}
                    <div className="ms-sec-search-wrap">
                      <Search size={14} color="#64748b" />
                      <input
                        className="ms-sec-search-input"
                        type="search"
                        placeholder="Filter users by name, username, email, or role…"
                        value={userSearch}
                        onChange={(e) => setUserSearch(e.target.value)}
                      />
                    </div>

                    {usersLoading ? (
                      <div className="ms-sec-empty">
                        <Loader2 size={15} className="spin" /> Loading studio users…
                      </div>
                    ) : filteredUsers.length === 0 ? (
                      <div className="ms-sec-empty">No matching users found.</div>
                    ) : (
                      <div className="ms-sec-list">
                        {filteredUsers.map((u) => {
                          const isSelf = u.id === user.id;
                          const rowBusy = userActionId === u.id;
                          const confirmingDelete = confirmDeleteUserId === u.id;
                          return (
                            <div
                              key={u.id}
                              className={`ms-sec-row-card ms-sec-user-card ${u.status === 'disabled' ? 'muted' : ''}`}
                            >
                              <div style={{ flex: 1, minWidth: 0 }}>
                                <div className="ms-sec-row-title">
                                  <span>{u.displayName}</span>
                                  <span style={{ color: '#94a3b8', fontWeight: 500 }}>@{u.username}</span>
                                  {isSelf && <span className="ms-badge cyan">You</span>}
                                  <span className={`ms-badge ${u.status === 'active' ? 'green' : 'amber'}`}>
                                    {u.status === 'active' ? 'Active' : 'Disabled'}
                                  </span>
                                  <span className={`ms-badge ${u.totpEnabled ? 'green' : ''}`}>
                                    {u.totpEnabled ? '2FA On' : 'No 2FA'}
                                  </span>
                                  <span className="ms-badge">
                                    {u.passkeyCount} {u.passkeyCount === 1 ? 'Passkey' : 'Passkeys'}
                                  </span>
                                </div>
                                <div className="ms-sec-meta">
                                  {u.email} &middot; Created {formatDateTime(u.createdAt)} &middot; Last login{' '}
                                  {formatDateTime(u.lastLoginAt)}
                                </div>
                              </div>

                              <div className="ms-sec-user-actions">
                                <select
                                  aria-label={`Role for ${u.username}`}
                                  className="ms-select ms-sec-role-select"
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
                                </select>

                                <button
                                  type="button"
                                  className={`ms-btn ms-btn-sm ${u.status === 'active' ? '' : 'success'}`}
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
                                </button>

                                {u.totpEnabled && (
                                  <button
                                    type="button"
                                    className="ms-btn ms-btn-sm"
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
                                    <RotateCcw size={12} /> Reset 2FA
                                  </button>
                                )}

                                {!isSelf &&
                                  (confirmingDelete ? (
                                    <div style={{ display: 'inline-flex', gap: 4 }}>
                                      <button
                                        type="button"
                                        className="ms-btn ms-btn-sm danger"
                                        disabled={rowBusy}
                                        onClick={() => void handleDeleteUser(u)}
                                      >
                                        {rowBusy ? <Loader2 size={12} className="spin" /> : 'Confirm Delete'}
                                      </button>
                                      <button
                                        type="button"
                                        className="ms-btn ms-btn-sm"
                                        disabled={rowBusy}
                                        onClick={() => setConfirmDeleteUserId(null)}
                                      >
                                        Cancel
                                      </button>
                                    </div>
                                  ) : (
                                    <button
                                      type="button"
                                      className="ms-btn ms-btn-sm danger"
                                      disabled={rowBusy}
                                      title={`Delete @${u.username}`}
                                      aria-label={`Delete ${u.username}`}
                                      onClick={() => setConfirmDeleteUserId(u.id)}
                                    >
                                      <Trash2 size={12} />
                                    </button>
                                  ))}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* ==================== TAB 4: AUTH SETTINGS & AUDIT LOG (ADMIN) ==================== */}
              {activeTab === 'settings' && isAdmin && (
                <div className="ms-sec-stack">
                  {/* Studio Security Settings */}
                  <div className="ms-section">
                    <div className="ms-section-title">
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                        <Shield size={14} color="#38bdf8" /> Studio Security Settings
                      </span>
                      {settingsLoading && <Loader2 size={13} className="spin" />}
                    </div>

                    <form onSubmit={handleSaveSettings} className="ms-sec-stack">
                      <label className="ms-sec-toggle-row">
                        <div>
                          <div style={{ fontWeight: 600 }}>Require Login to Access Studio &amp; API</div>
                          <div className="ms-sec-meta">
                            When enabled, all studio views, asset endpoints, and MCP routes require an authenticated
                            session or bearer token.
                          </div>
                        </div>
                        <input
                          type="checkbox"
                          className="ms-sec-checkbox"
                          checked={settings.requireLogin}
                          onChange={(e) =>
                            setSettings((prev) => ({ ...prev, requireLogin: e.target.checked }))
                          }
                          disabled={settingsSaving}
                        />
                      </label>

                      <label className="ms-sec-toggle-row">
                        <div>
                          <div style={{ fontWeight: 600 }}>Allow Self-Registration</div>
                          <div className="ms-sec-meta">
                            Display a &ldquo;Create Account&rdquo; tab on the sign-in screen for new users.
                          </div>
                        </div>
                        <input
                          type="checkbox"
                          className="ms-sec-checkbox"
                          checked={settings.allowSelfRegistration}
                          onChange={(e) =>
                            setSettings((prev) => ({
                              ...prev,
                              allowSelfRegistration: e.target.checked
                            }))
                          }
                          disabled={settingsSaving}
                        />
                      </label>

                      <div className="ms-grid-3 ms-sec-grid-responsive">
                        <div className="ms-field">
                          <label htmlFor="ms-set-default-role">Default Registration Role</label>
                          <select
                            id="ms-set-default-role"
                            className="ms-select"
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
                          </select>
                        </div>

                        <div className="ms-field">
                          <label htmlFor="ms-set-ttl">Session Lifetime (hours)</label>
                          <input
                            id="ms-set-ttl"
                            className="ms-input"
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

                        <div className="ms-field">
                          <label htmlFor="ms-set-title">Studio Title</label>
                          <input
                            id="ms-set-title"
                            className="ms-input"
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

                      <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                        <button type="submit" className="ms-btn primary" disabled={settingsSaving}>
                          {settingsSaving ? <Loader2 size={14} className="spin" /> : <Save size={14} />}
                          {settingsSaving ? 'Saving…' : 'Save Settings'}
                        </button>
                      </div>
                    </form>
                  </div>

                  {/* Security Audit Log */}
                  <div className="ms-section">
                    <div className="ms-section-title">
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                        <ScrollText size={14} color="#38bdf8" /> Security Audit Log
                      </span>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span className="ms-badge">{filteredAudit.length} events</span>
                        <button
                          type="button"
                          className="ms-btn ms-btn-sm"
                          onClick={() => void refreshAuditOnly()}
                          disabled={auditLoading}
                        >
                          <RefreshCw size={12} className={auditLoading ? 'spin' : ''} /> Refresh
                        </button>
                      </div>
                    </div>

                    <div className="ms-sec-search-wrap">
                      <Search size={14} color="#64748b" />
                      <input
                        className="ms-sec-search-input"
                        type="search"
                        placeholder="Search by actor, action, target, detail, IP, or timestamp…"
                        value={auditSearch}
                        onChange={(e) => setAuditSearch(e.target.value)}
                      />
                    </div>

                    {auditLoading ? (
                      <div className="ms-sec-empty">
                        <Loader2 size={15} className="spin" /> Loading audit events…
                      </div>
                    ) : filteredAudit.length === 0 ? (
                      <div className="ms-sec-empty">No audit events match your filter.</div>
                    ) : (
                      <div className="ms-sec-audit-list">
                        {filteredAudit.map((entry) => (
                          <div key={entry.id} className="ms-sec-audit-row">
                            <div className="ms-sec-audit-main">
                              <span className={`ms-badge ${getAuditBadgeClass(entry.action)}`}>
                                {entry.action}
                              </span>
                              <span style={{ fontWeight: 600 }}>
                                {entry.actorUsername ? `@${entry.actorUsername}` : 'system'}
                              </span>
                              {entry.target && (
                                <span style={{ color: '#cbd5e1' }}>
                                  &rarr; <code className="ms-sec-inline-code">{entry.target}</code>
                                </span>
                              )}
                              {entry.detail && (
                                <span style={{ color: '#94a3b8' }}>&middot; {entry.detail}</span>
                              )}
                            </div>
                            <div className="ms-sec-audit-meta">
                              {entry.ip && <code className="ms-sec-inline-code">{entry.ip}</code>}
                              <span>{formatDateTime(entry.createdAt)}</span>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
