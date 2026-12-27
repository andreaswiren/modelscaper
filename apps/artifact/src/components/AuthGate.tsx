import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Box,
  Check,
  CheckCircle2,
  Cpu,
  Eye,
  EyeOff,
  Fingerprint,
  Gamepad2,
  KeyRound,
  Layers,
  Loader2,
  Lock,
  ShieldCheck,
  UserPlus
} from 'lucide-react';
import { browserSupportsWebAuthn, startAuthentication } from '@simplewebauthn/browser';
import {
  Badge,
  Button,
  Input,
  Label,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger
} from '@/components/ui';
import { cn } from '@/lib/utils';
import type {
  AuthLoginResponse,
  AuthMeResponse,
  AuthMfaVerifyResponse,
  AuthUserResponse,
  PasskeyLoginOptionsResponse
} from '../types/auth';

export interface AuthGateProps {
  authState: AuthMeResponse;
  onAuthenticated: () => void | Promise<void>;
}

interface MfaChallengeState {
  mfaToken: string;
  userHint: {
    username: string;
    displayName: string;
  };
}

const USERNAME_PATTERN = /^[a-zA-Z0-9._@+-]+$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function apiPost<T>(url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json'
    },
    body: body !== undefined ? JSON.stringify(body) : '{}'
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
    throw new Error(msg);
  }

  return payload as T;
}

function getWebAuthnFriendlyError(err: unknown): string {
  if (err instanceof Error) {
    if (err.name === 'NotAllowedError' || err.name === 'AbortError') {
      return 'Passkey prompt was cancelled or timed out. Try again or sign in with your password.';
    }
    if (err.name === 'InvalidStateError') {
      return 'No matching passkey was found on this device for this account.';
    }
    if (err.message) return err.message;
  }
  return 'Passkey authentication failed. Please try again.';
}

function validateAccountFields(fields: {
  displayName: string;
  username: string;
  email: string;
  password: string;
  confirmPassword: string;
  passwordLabel?: string;
}): string | null {
  const { displayName, username, email, password, confirmPassword, passwordLabel = 'Password' } = fields;

  if (!displayName) {
    return 'Please enter a display name.';
  }
  if (!email || !EMAIL_PATTERN.test(email)) {
    return 'Please enter a valid email address.';
  }
  if (!username || username.length < 2 || username.length > 128) {
    return 'Username must be between 2 and 128 characters.';
  }
  if (!USERNAME_PATTERN.test(username)) {
    return 'Username may only contain letters, numbers, dots, underscores, hyphens, plus, or @.';
  }
  if (password.length < 8) {
    return `${passwordLabel} must be at least 8 characters long.`;
  }
  if (password !== confirmPassword) {
    return 'Passwords do not match.';
  }
  return null;
}

const STUDIO_CAPABILITIES = [
  {
    title: 'Built-in Google GNM V4',
    detail: 'Apache 2.0 local CPU · 6 live facial morphs',
    tag: 'AI MESH',
    icon: Cpu,
    accent: 'text-sky-400',
    iconBg: 'bg-sky-500/12 border-sky-500/25'
  },
  {
    title: 'Bundled 66-Bone Mixamo Rigs',
    detail: 'Male & Female base meshes · modular gear',
    tag: 'RIGGING',
    icon: Layers,
    accent: 'text-indigo-400',
    iconBg: 'bg-indigo-500/12 border-indigo-500/25'
  },
  {
    title: 'Super Dario 2.5D & 5-Room 3D Worlds',
    detail: 'PBR procedural textures · instant QuickPlay',
    tag: 'WORLDS',
    icon: Gamepad2,
    accent: 'text-emerald-400',
    iconBg: 'bg-emerald-500/12 border-emerald-500/25'
  },
  {
    title: 'Zero-Trust Security & 33-Tool MCP',
    detail: 'WebAuthn Passkeys · TOTP 2FA · Audit & Alerts',
    tag: 'SECURITY',
    icon: ShieldCheck,
    accent: 'text-cyan-400',
    iconBg: 'bg-cyan-500/12 border-cyan-500/25'
  }
] as const;

export const AuthGate: React.FC<AuthGateProps> = ({ authState, onAuthenticated }) => {
  const webAuthnSupported = useMemo(() => {
    try {
      return browserSupportsWebAuthn();
    } catch {
      return false;
    }
  }, []);

  const studioTitle = authState.studioTitle?.trim() || 'ModelScaper';

  // Active mode in normal auth flow
  const [authTab, setAuthTab] = useState<'login' | 'register'>('login');

  // Shared UI state
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [passkeyBusy, setPasskeyBusy] = useState(false);

  // Mode A: Initial Studio Admin Setup
  const [setupDisplayName, setSetupDisplayName] = useState('');
  const [setupEmail, setSetupEmail] = useState('');
  const [setupUsername, setSetupUsername] = useState('');
  const [setupUsernameTouched, setSetupUsernameTouched] = useState(false);
  const [setupPassword, setSetupPassword] = useState('');
  const [setupConfirmPassword, setSetupConfirmPassword] = useState('');
  const [showSetupPassword, setShowSetupPassword] = useState(false);

  // Mode B: Password Sign In
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Mode B: MFA step
  const [mfaChallenge, setMfaChallenge] = useState<MfaChallengeState | null>(null);
  const [mfaMode, setMfaMode] = useState<'totp' | 'recovery'>('totp');
  const [mfaCode, setMfaCode] = useState('');

  // Mode B: Self-registration
  const [regDisplayName, setRegDisplayName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regUsername, setRegUsername] = useState('');
  const [regUsernameTouched, setRegUsernameTouched] = useState(false);
  const [regPassword, setRegPassword] = useState('');
  const [regConfirmPassword, setRegConfirmPassword] = useState('');
  const [showRegPassword, setShowRegPassword] = useState(false);

  const handleSetupEmailChange = (value: string) => {
    setSetupEmail(value);
    if (!setupUsernameTouched) {
      setSetupUsername(value.trim());
    }
  };

  const handleSetupUsernameChange = (value: string) => {
    setSetupUsername(value);
    setSetupUsernameTouched(value.trim().length > 0);
  };

  const handleRegEmailChange = (value: string) => {
    setRegEmail(value);
    if (!regUsernameTouched) {
      setRegUsername(value.trim());
    }
  };

  const handleRegUsernameChange = (value: string) => {
    setRegUsername(value);
    setRegUsernameTouched(value.trim().length > 0);
  };

  const handleSetupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const displayName = setupDisplayName.trim();
    const email = setupEmail.trim();
    const username = (setupUsername.trim() || email).trim();

    const validationError = validateAccountFields({
      displayName,
      username,
      email,
      password: setupPassword,
      confirmPassword: setupConfirmPassword,
      passwordLabel: 'Admin password'
    });
    if (validationError) {
      setError(validationError);
      return;
    }

    setBusy(true);
    try {
      await apiPost<AuthUserResponse>('/api/auth/setup', {
        username,
        email,
        displayName,
        password: setupPassword
      });
      await onAuthenticated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to initialize studio admin.');
    } finally {
      setBusy(false);
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!identifier.trim() || !password) {
      setError('Enter your username or email and password.');
      return;
    }

    setBusy(true);
    try {
      const res = await apiPost<AuthLoginResponse>('/api/auth/login', {
        identifier: identifier.trim(),
        password
      });
      if (res.mfaRequired) {
        setMfaChallenge({
          mfaToken: res.mfaToken,
          userHint: res.userHint
        });
        setMfaMode('totp');
        setMfaCode('');
        setPassword('');
      } else {
        await onAuthenticated();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign in failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleMfaSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mfaChallenge) return;
    setError(null);

    const normalizedCode =
      mfaMode === 'totp' ? mfaCode.replace(/\s+/g, '') : mfaCode.trim().toUpperCase();

    if (!normalizedCode) {
      setError(
        mfaMode === 'totp'
          ? 'Enter the 6-digit code from your authenticator app.'
          : 'Enter a single-use recovery code (XXXX-XXXX-XXXX).'
      );
      return;
    }

    setBusy(true);
    try {
      await apiPost<AuthMfaVerifyResponse>('/api/auth/login/mfa', {
        mfaToken: mfaChallenge.mfaToken,
        code: normalizedCode
      });
      await onAuthenticated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification code was rejected.');
    } finally {
      setBusy(false);
    }
  };

  const handlePasskeyLogin = async () => {
    setError(null);
    if (!webAuthnSupported) {
      setError('WebAuthn passkeys are not supported in this browser context. Use HTTPS or localhost.');
      return;
    }
    setPasskeyBusy(true);
    try {
      const trimmedId = identifier.trim();
      const opts = await apiPost<PasskeyLoginOptionsResponse>(
        '/api/auth/passkeys/login/options',
        trimmedId ? { identifier: trimmedId } : {}
      );
      const assertion = await startAuthentication({ optionsJSON: opts.options });
      await apiPost<AuthUserResponse>('/api/auth/passkeys/login/verify', {
        challengeId: opts.challengeId,
        response: assertion
      });
      await onAuthenticated();
    } catch (err) {
      setError(getWebAuthnFriendlyError(err));
    } finally {
      setPasskeyBusy(false);
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const displayName = regDisplayName.trim();
    const email = regEmail.trim();
    const username = (regUsername.trim() || email).trim();

    const validationError = validateAccountFields({
      displayName,
      username,
      email,
      password: regPassword,
      confirmPassword: regConfirmPassword
    });
    if (validationError) {
      setError(validationError);
      return;
    }

    setBusy(true);
    try {
      await apiPost<AuthUserResponse>('/api/auth/register', {
        username,
        email,
        displayName,
        password: regPassword
      });
      await onAuthenticated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create account.');
    } finally {
      setBusy(false);
    }
  };

  const anyBusy = busy || passkeyBusy;
  const isRegisterMode = !authState.setupRequired && !mfaChallenge && authTab === 'register' && authState.allowSelfRegistration;

  const setupPasswordsMatch = setupConfirmPassword.length > 0 && setupPassword === setupConfirmPassword;
  const setupPasswordsMismatch = setupConfirmPassword.length > 0 && setupPassword !== setupConfirmPassword;

  const regPasswordsMatch = regConfirmPassword.length > 0 && regPassword === regConfirmPassword;
  const regPasswordsMismatch = regConfirmPassword.length > 0 && regPassword !== regConfirmPassword;

  const headingTitle = authState.setupRequired
    ? 'Initialize Studio Admin'
    : mfaChallenge
      ? 'Two-Factor Verification'
      : isRegisterMode
        ? 'Create your account'
        : 'Sign in to your studio';

  const headingSubtitle = authState.setupRequired
    ? 'Create the first administrator account to secure this studio instance.'
    : mfaChallenge
      ? `Confirm your identity for ${mfaChallenge.userHint.displayName} (@${mfaChallenge.userHint.username}).`
      : isRegisterMode
        ? 'Enter your details below to join the 3D & 2.5D workspace.'
        : 'Enter your credentials below or continue with a passkey.';

  return (
    <div className="grid h-full min-h-svh w-full overflow-y-auto bg-background text-foreground lg:grid-cols-2 lg:overflow-hidden">
      {/* LEFT COLUMN — Official shadcn/ui login-02 Form Surface */}
      <div className="flex flex-col gap-4 p-6 md:p-10 lg:overflow-y-auto">
        {/* Top-left Brand Mark */}
        <header className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="flex h-7 w-7 items-center justify-center rounded-md bg-gradient-to-br from-sky-500 to-indigo-500 text-white shadow-sm ring-1 ring-white/15">
              <Box className="h-4 w-4" />
            </div>
            <span className="text-sm font-semibold tracking-tight text-foreground">{studioTitle}</span>
            <Badge variant="secondary" className="h-4.5 px-1.5 font-mono text-[10px] font-medium text-muted-foreground">
              v0.1
            </Badge>
          </div>
        </header>

        {/* Centered Borderless Form Container */}
        <main
          className="flex flex-1 items-center justify-center py-6"
          aria-label={`${studioTitle} Authentication`}
        >
          <div className="w-full max-w-[340px]">
            <div className="flex flex-col gap-5">
              {/* Crisp Header */}
              <div className="flex flex-col items-center gap-1.5 text-center">
                <h1 className="text-xl font-bold tracking-tight text-foreground">{headingTitle}</h1>
                <p className="text-balance text-xs leading-relaxed text-muted-foreground">{headingSubtitle}</p>
              </div>

              {/* Error Alert Banner (always shows data.message || data.error) */}
              {error && (
                <div
                  className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs leading-snug text-red-300"
                  role="alert"
                  aria-live="assertive"
                >
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-400" />
                  <span>{error}</span>
                </div>
              )}

              {/* MODE A: INITIAL STUDIO ADMIN SETUP */}
              {authState.setupRequired ? (
                <form onSubmit={handleSetupSubmit} className="flex flex-col gap-3.5" noValidate>
                  <div className="flex items-start gap-2 rounded-md border border-sky-500/25 bg-sky-500/[0.07] px-3 py-2 text-[11px] leading-relaxed text-sky-200/90">
                    <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-400" />
                    <span>
                      No default passwords exist. Enroll{' '}
                      <strong className="font-medium text-foreground">Passkeys</strong> and{' '}
                      <strong className="font-medium text-foreground">TOTP 2FA</strong> right after setup.
                    </span>
                  </div>

                  <div className="grid gap-1.5">
                    <Label htmlFor="ms-setup-display" className="text-xs font-medium text-foreground/90">
                      Display Name
                    </Label>
                    <Input
                      id="ms-setup-display"
                      className="h-9 px-3 text-xs"
                      type="text"
                      autoComplete="name"
                      placeholder="Studio Admin"
                      value={setupDisplayName}
                      onChange={(e) => setSetupDisplayName(e.target.value)}
                      disabled={anyBusy}
                      required
                    />
                  </div>

                  <div className="grid gap-1.5">
                    <Label htmlFor="ms-setup-email" className="text-xs font-medium text-foreground/90">
                      Email
                    </Label>
                    <Input
                      id="ms-setup-email"
                      className="h-9 px-3 text-xs"
                      type="email"
                      autoComplete="email"
                      autoCapitalize="none"
                      spellCheck={false}
                      placeholder="you@domain.com"
                      value={setupEmail}
                      onChange={(e) => handleSetupEmailChange(e.target.value)}
                      disabled={anyBusy}
                      required
                    />
                  </div>

                  <div className="grid gap-1.5">
                    <div className="flex items-center justify-between">
                      <Label htmlFor="ms-setup-username" className="text-xs font-medium text-foreground/90">
                        Username
                      </Label>
                      <span className="text-[10.5px] text-muted-foreground">
                        {!setupUsernameTouched && setupEmail.trim()
                          ? 'Synced with email'
                          : 'Email or handle'}
                      </span>
                    </div>
                    <Input
                      id="ms-setup-username"
                      className="h-9 px-3 text-xs"
                      type="text"
                      autoComplete="username"
                      autoCapitalize="none"
                      spellCheck={false}
                      placeholder="you@domain.com or admin"
                      value={setupUsername}
                      onChange={(e) => handleSetupUsernameChange(e.target.value)}
                      disabled={anyBusy}
                      required
                    />
                  </div>

                  <div className="grid gap-1.5">
                    <div className="flex items-center justify-between">
                      <Label htmlFor="ms-setup-password" className="text-xs font-medium text-foreground/90">
                        Password
                      </Label>
                      <span
                        className={cn(
                          'inline-flex items-center gap-1 text-[10.5px]',
                          setupPassword.length >= 8 ? 'text-emerald-400' : 'text-muted-foreground'
                        )}
                      >
                        {setupPassword.length >= 8 ? (
                          <>
                            <Check className="h-3 w-3" /> 8+ chars
                          </>
                        ) : (
                          'Min 8 chars'
                        )}
                      </span>
                    </div>
                    <div className="relative">
                      <Input
                        id="ms-setup-password"
                        className="h-9 pr-9 pl-3 text-xs"
                        type={showSetupPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        placeholder="At least 8 characters"
                        minLength={8}
                        value={setupPassword}
                        onChange={(e) => setSetupPassword(e.target.value)}
                        disabled={anyBusy}
                        required
                      />
                      <button
                        type="button"
                        className="absolute inset-y-0 right-0 flex w-9 items-center justify-center text-muted-foreground transition-colors hover:text-foreground disabled:pointer-events-none disabled:opacity-50 cursor-pointer"
                        onClick={() => setShowSetupPassword((v) => !v)}
                        aria-label={showSetupPassword ? 'Hide password' : 'Show password'}
                        disabled={anyBusy}
                      >
                        {showSetupPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                      </button>
                    </div>
                  </div>

                  <div className="grid gap-1.5">
                    <div className="flex items-center justify-between">
                      <Label htmlFor="ms-setup-confirm" className="text-xs font-medium text-foreground/90">
                        Confirm Password
                      </Label>
                      {setupPasswordsMatch && (
                        <span className="inline-flex items-center gap-1 text-[10.5px] text-emerald-400">
                          <Check className="h-3 w-3" /> Matches
                        </span>
                      )}
                      {setupPasswordsMismatch && (
                        <span className="text-[10.5px] text-red-400">Does not match</span>
                      )}
                    </div>
                    <Input
                      id="ms-setup-confirm"
                      className={cn(
                        'h-9 px-3 text-xs',
                        setupPasswordsMismatch && 'border-red-500/60 focus-visible:ring-red-500/60'
                      )}
                      type={showSetupPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      placeholder="Re-enter password"
                      minLength={8}
                      value={setupConfirmPassword}
                      onChange={(e) => setSetupConfirmPassword(e.target.value)}
                      disabled={anyBusy}
                      required
                    />
                  </div>

                  <Button type="submit" variant="default" size="lg" className="mt-1 h-9 w-full text-xs font-semibold" disabled={anyBusy}>
                    {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ShieldCheck className="h-3.5 w-3.5" />}
                    {busy ? 'Initializing Studio…' : 'Initialize Studio Admin'}
                  </Button>
                </form>
              ) : mfaChallenge ? (
                /* MODE B — TWO-FACTOR VERIFICATION STEP */
                <form onSubmit={handleMfaSubmit} className="flex flex-col gap-4" noValidate>
                  <Tabs
                    value={mfaMode}
                    onValueChange={(val) => {
                      setMfaMode(val as 'totp' | 'recovery');
                      setMfaCode('');
                      setError(null);
                    }}
                  >
                    <TabsList className="grid h-8 w-full grid-cols-2" aria-label="Verification method">
                      <TabsTrigger value="totp" disabled={anyBusy} className="text-xs">
                        6-Digit OTP
                      </TabsTrigger>
                      <TabsTrigger value="recovery" disabled={anyBusy} className="text-xs">
                        Recovery Code
                      </TabsTrigger>
                    </TabsList>

                    <TabsContent value="totp" className="mt-3.5">
                      <div className="grid gap-1.5">
                        <Label htmlFor="ms-mfa-totp" className="text-xs font-medium text-foreground/90">
                          Authenticator Code
                        </Label>
                        <Input
                          id="ms-mfa-totp"
                          className="h-10 text-center font-mono text-sm tracking-[0.28em]"
                          type="text"
                          inputMode="numeric"
                          autoComplete="one-time-code"
                          autoCapitalize="none"
                          spellCheck={false}
                          placeholder="000 000"
                          maxLength={8}
                          value={mfaCode}
                          onChange={(e) => setMfaCode(e.target.value)}
                          disabled={anyBusy}
                          autoFocus
                          required
                        />
                        <p className="text-[11px] text-muted-foreground">
                          Enter the 6-digit verification code from your authenticator app.
                        </p>
                      </div>
                    </TabsContent>

                    <TabsContent value="recovery" className="mt-3.5">
                      <div className="grid gap-1.5">
                        <Label htmlFor="ms-mfa-recovery" className="text-xs font-medium text-foreground/90">
                          Single-Use Recovery Code
                        </Label>
                        <Input
                          id="ms-mfa-recovery"
                          className="h-10 text-center font-mono text-sm tracking-[0.18em]"
                          type="text"
                          inputMode="text"
                          autoComplete="off"
                          autoCapitalize="characters"
                          spellCheck={false}
                          placeholder="XXXX-XXXX-XXXX"
                          maxLength={20}
                          value={mfaCode}
                          onChange={(e) => setMfaCode(e.target.value)}
                          disabled={anyBusy}
                          autoFocus
                          required
                        />
                        <p className="text-[11px] text-muted-foreground">
                          Each recovery code can only be used once to regain studio access.
                        </p>
                      </div>
                    </TabsContent>
                  </Tabs>

                  <div className="flex flex-col gap-2">
                    <Button type="submit" variant="default" size="lg" className="h-9 w-full text-xs font-semibold" disabled={anyBusy}>
                      {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                      {busy ? 'Verifying…' : 'Verify & Sign In'}
                    </Button>

                    <Button
                      type="button"
                      variant="ghost"
                      size="default"
                      className="h-8 w-full text-xs"
                      onClick={() => {
                        setMfaChallenge(null);
                        setMfaCode('');
                        setError(null);
                      }}
                      disabled={anyBusy}
                    >
                      <ArrowLeft className="h-3.5 w-3.5" />
                      Back to Sign In
                    </Button>
                  </div>
                </form>
              ) : isRegisterMode ? (
                /* MODE B — SELF-REGISTRATION */
                <div className="flex flex-col gap-4">
                  <form onSubmit={handleRegisterSubmit} className="flex flex-col gap-3.5" noValidate>
                    <div className="grid gap-1.5">
                      <Label htmlFor="ms-reg-display" className="text-xs font-medium text-foreground/90">
                        Display Name
                      </Label>
                      <Input
                        id="ms-reg-display"
                        className="h-9 px-3 text-xs"
                        type="text"
                        autoComplete="name"
                        placeholder="Alex Rivera"
                        value={regDisplayName}
                        onChange={(e) => setRegDisplayName(e.target.value)}
                        disabled={anyBusy}
                        required
                      />
                    </div>

                    <div className="grid gap-1.5">
                      <Label htmlFor="ms-reg-email" className="text-xs font-medium text-foreground/90">
                        Email
                      </Label>
                      <Input
                        id="ms-reg-email"
                        className="h-9 px-3 text-xs"
                        type="email"
                        autoComplete="email"
                        autoCapitalize="none"
                        spellCheck={false}
                        placeholder="you@domain.com"
                        value={regEmail}
                        onChange={(e) => handleRegEmailChange(e.target.value)}
                        disabled={anyBusy}
                        required
                      />
                    </div>

                    <div className="grid gap-1.5">
                      <div className="flex items-center justify-between">
                        <Label htmlFor="ms-reg-username" className="text-xs font-medium text-foreground/90">
                          Username
                        </Label>
                        <span className="text-[10.5px] text-muted-foreground">
                          {!regUsernameTouched && regEmail.trim()
                            ? 'Synced with email'
                            : 'Email or handle'}
                        </span>
                      </div>
                      <Input
                        id="ms-reg-username"
                        className="h-9 px-3 text-xs"
                        type="text"
                        autoComplete="username"
                        autoCapitalize="none"
                        spellCheck={false}
                        placeholder="you@domain.com or alex"
                        value={regUsername}
                        onChange={(e) => handleRegUsernameChange(e.target.value)}
                        disabled={anyBusy}
                        required
                      />
                    </div>

                    <div className="grid gap-1.5">
                      <div className="flex items-center justify-between">
                        <Label htmlFor="ms-reg-password" className="text-xs font-medium text-foreground/90">
                          Password
                        </Label>
                        <span
                          className={cn(
                            'inline-flex items-center gap-1 text-[10.5px]',
                            regPassword.length >= 8 ? 'text-emerald-400' : 'text-muted-foreground'
                          )}
                        >
                          {regPassword.length >= 8 ? (
                            <>
                              <Check className="h-3 w-3" /> 8+ chars
                            </>
                          ) : (
                            'Min 8 chars'
                          )}
                        </span>
                      </div>
                      <div className="relative">
                        <Input
                          id="ms-reg-password"
                          className="h-9 pr-9 pl-3 text-xs"
                          type={showRegPassword ? 'text' : 'password'}
                          autoComplete="new-password"
                          placeholder="At least 8 characters"
                          minLength={8}
                          value={regPassword}
                          onChange={(e) => setRegPassword(e.target.value)}
                          disabled={anyBusy}
                          required
                        />
                        <button
                          type="button"
                          className="absolute inset-y-0 right-0 flex w-9 items-center justify-center text-muted-foreground transition-colors hover:text-foreground disabled:pointer-events-none disabled:opacity-50 cursor-pointer"
                          onClick={() => setShowRegPassword((v) => !v)}
                          aria-label={showRegPassword ? 'Hide password' : 'Show password'}
                          disabled={anyBusy}
                        >
                          {showRegPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                        </button>
                      </div>
                    </div>

                    <div className="grid gap-1.5">
                      <div className="flex items-center justify-between">
                        <Label htmlFor="ms-reg-confirm" className="text-xs font-medium text-foreground/90">
                          Confirm Password
                        </Label>
                        {regPasswordsMatch && (
                          <span className="inline-flex items-center gap-1 text-[10.5px] text-emerald-400">
                            <Check className="h-3 w-3" /> Matches
                          </span>
                        )}
                        {regPasswordsMismatch && (
                          <span className="text-[10.5px] text-red-400">Does not match</span>
                        )}
                      </div>
                      <Input
                        id="ms-reg-confirm"
                        className={cn(
                          'h-9 px-3 text-xs',
                          regPasswordsMismatch && 'border-red-500/60 focus-visible:ring-red-500/60'
                        )}
                        type={showRegPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        placeholder="Re-enter password"
                        minLength={8}
                        value={regConfirmPassword}
                        onChange={(e) => setRegConfirmPassword(e.target.value)}
                        disabled={anyBusy}
                        required
                      />
                    </div>

                    <Button type="submit" variant="default" size="lg" className="mt-1 h-9 w-full text-xs font-semibold" disabled={anyBusy}>
                      {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <UserPlus className="h-3.5 w-3.5" />}
                      {busy ? 'Creating Account…' : 'Create Account'}
                    </Button>
                  </form>

                  <p className="text-center text-xs text-muted-foreground">
                    Already have an account?{' '}
                    <button
                      type="button"
                      className="font-medium text-foreground underline underline-offset-4 transition-colors hover:text-primary cursor-pointer disabled:opacity-50"
                      onClick={() => {
                        setAuthTab('login');
                        setError(null);
                      }}
                      disabled={anyBusy}
                    >
                      Sign in
                    </button>
                  </p>
                </div>
              ) : (
                /* MODE B — SIGN IN (Official login-02 Form Flow) */
                <div className="flex flex-col gap-4">
                  <form onSubmit={handleLoginSubmit} className="flex flex-col gap-3.5" noValidate>
                    <div className="grid gap-1.5">
                      <Label htmlFor="ms-login-identifier" className="text-xs font-medium text-foreground/90">
                        Username or Email
                      </Label>
                      <Input
                        id="ms-login-identifier"
                        className="h-9 px-3 text-xs"
                        type="text"
                        autoComplete="username"
                        autoCapitalize="none"
                        spellCheck={false}
                        placeholder="you@domain.com or admin"
                        value={identifier}
                        onChange={(e) => setIdentifier(e.target.value)}
                        disabled={anyBusy}
                        required
                      />
                    </div>

                    <div className="grid gap-1.5">
                      <Label htmlFor="ms-login-password" className="text-xs font-medium text-foreground/90">
                        Password
                      </Label>
                      <div className="relative">
                        <Input
                          id="ms-login-password"
                          className="h-9 pr-9 pl-3 text-xs"
                          type={showPassword ? 'text' : 'password'}
                          autoComplete="current-password"
                          placeholder="Enter your password"
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          disabled={anyBusy}
                          required
                        />
                        <button
                          type="button"
                          className="absolute inset-y-0 right-0 flex w-9 items-center justify-center text-muted-foreground transition-colors hover:text-foreground disabled:pointer-events-none disabled:opacity-50 cursor-pointer"
                          onClick={() => setShowPassword((v) => !v)}
                          aria-label={showPassword ? 'Hide password' : 'Show password'}
                          disabled={anyBusy}
                        >
                          {showPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                        </button>
                      </div>
                    </div>

                    <Button type="submit" variant="default" size="lg" className="mt-1 h-9 w-full text-xs font-semibold" disabled={anyBusy}>
                      {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Lock className="h-3.5 w-3.5" />}
                      {busy ? 'Signing In…' : 'Sign In'}
                    </Button>
                  </form>

                  {/* Centered "Or continue with" Hairline Divider */}
                  <div className="relative text-center text-[11px] after:absolute after:inset-0 after:top-1/2 after:z-0 after:flex after:items-center after:border-t after:border-border">
                    <span className="relative z-10 bg-background px-2.5 text-muted-foreground">
                      Or continue with
                    </span>
                  </div>

                  {/* Full-Width Outline Passkey Button */}
                  <Button
                    type="button"
                    variant="outline"
                    size="lg"
                    className="h-9 w-full border-border bg-background text-xs font-medium text-foreground hover:bg-secondary/70"
                    onClick={handlePasskeyLogin}
                    disabled={anyBusy || !webAuthnSupported}
                    title={
                      webAuthnSupported
                        ? 'Authenticate with Touch ID, Face ID, Windows Hello, or a hardware security key'
                        : 'Passkeys require a WebAuthn-compatible browser over HTTPS or localhost'
                    }
                  >
                    {passkeyBusy ? (
                      <Loader2 className="h-4 w-4 animate-spin text-sky-400" />
                    ) : (
                      <Fingerprint className="h-4 w-4 text-sky-400" />
                    )}
                    <span>{passkeyBusy ? 'Waiting for Passkey…' : 'Sign in with Passkey'}</span>
                  </Button>

                  {authState.allowSelfRegistration && (
                    <p className="pt-1 text-center text-xs text-muted-foreground">
                      Don&apos;t have an account?{' '}
                      <button
                        type="button"
                        className="font-medium text-foreground underline underline-offset-4 transition-colors hover:text-primary cursor-pointer disabled:opacity-50"
                        onClick={() => {
                          setAuthTab('register');
                          setError(null);
                        }}
                        disabled={anyBusy}
                      >
                        Create account
                      </button>
                    </p>
                  )}
                </div>
              )}
            </div>
          </div>
        </main>

        {/* Minimal Security Footer */}
        <footer className="flex items-center justify-center gap-1.5 text-[11px] text-muted-foreground/80">
          <KeyRound className="h-3 w-3 shrink-0 text-sky-400/75" />
          <span>Protected by WebAuthn Passkeys, TOTP 2FA &amp; HttpOnly sessions</span>
        </footer>
      </div>

      {/* RIGHT COLUMN — Atmospheric Dark 3D Studio Showcase */}
      <aside
        aria-label="ModelScaper Studio Capabilities"
        className="relative hidden flex-col justify-between overflow-hidden border-l border-border/70 bg-zinc-950 p-10 lg:flex"
      >
        {/* Layered Subtle Cyan / Indigo / Emerald Radial Mesh Lighting */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 -left-24 h-[420px] w-[420px] rounded-full bg-sky-500/14 blur-[110px]"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-1/3 -right-24 h-[380px] w-[380px] rounded-full bg-indigo-500/14 blur-[110px]"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-28 left-1/4 h-[360px] w-[360px] rounded-full bg-emerald-500/10 blur-[110px]"
        />

        {/* Crisp Studio Orthographic & Perspective Grid Backdrop */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_right,rgba(63,63,70,0.22)_1px,transparent_1px),linear-gradient(to_bottom,rgba(63,63,70,0.22)_1px,transparent_1px)] bg-[size:36px_36px] [mask-image:radial-gradient(ellipse_80%_70%_at_50%_40%,#000_30%,transparent_100%)]"
        />
        <svg
          aria-hidden="true"
          viewBox="0 0 800 320"
          preserveAspectRatio="none"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-[44%] w-full opacity-35"
        >
          <defs>
            <linearGradient id="ms-grid-fade" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#38bdf8" stopOpacity="0" />
              <stop offset="45%" stopColor="#38bdf8" stopOpacity="0.32" />
              <stop offset="100%" stopColor="#6366f1" stopOpacity="0.12" />
            </linearGradient>
          </defs>
          {/* Perspective horizon rays */}
          {[-6, -4.5, -3, -1.8, -0.9, 0, 0.9, 1.8, 3, 4.5, 6].map((offset, idx) => (
            <line
              key={`ray-${idx}`}
              x1={400 + offset * 28}
              y1="0"
              x2={400 + offset * 140}
              y2="320"
              stroke="url(#ms-grid-fade)"
              strokeWidth="1"
            />
          ))}
          {/* Perspective horizontal depth lines */}
          {[28, 64, 108, 162, 226, 298].map((y, idx) => (
            <line
              key={`row-${idx}`}
              x1="0"
              y1={y}
              x2="800"
              y2={y}
              stroke="url(#ms-grid-fade)"
              strokeWidth="1"
              strokeOpacity={0.25 + idx * 0.1}
            />
          ))}
        </svg>

        {/* Top Studio Telemetry Bar */}
        <div className="relative z-10 flex items-center justify-between">
          <div className="inline-flex items-center gap-2 rounded-full border border-zinc-800/90 bg-zinc-900/75 px-3 py-1 text-[11px] font-medium text-zinc-300 backdrop-blur-md">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.85)]" />
            <span>Local-First 3D &amp; 2.5D Creative Engine</span>
          </div>
          <div className="flex items-center gap-2 font-mono text-[10.5px] text-zinc-500">
            <span>THREE.JS</span>
            <span className="text-zinc-700">/</span>
            <span>WEBAUTHN</span>
            <span className="text-zinc-700">/</span>
            <span>MCP</span>
          </div>
        </div>

        {/* Centerpiece: Stylized 3D Wireframe Icosahedron Geometric Emblem */}
        <div className="relative z-10 my-auto flex flex-col items-center justify-center py-6 text-center">
          <div className="relative flex items-center justify-center">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute h-48 w-48 rounded-full bg-gradient-to-tr from-sky-500/20 via-indigo-500/15 to-emerald-400/15 blur-2xl"
            />
            <svg
              viewBox="0 0 280 240"
              className="relative h-52 w-60 drop-shadow-[0_12px_36px_rgba(56,189,248,0.18)]"
              role="img"
              aria-label="3D wireframe icosahedron viewport emblem"
            >
              <defs>
                <linearGradient id="ms-ico-stroke" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#38bdf8" />
                  <stop offset="52%" stopColor="#818cf8" />
                  <stop offset="100%" stopColor="#34d399" />
                </linearGradient>
                <linearGradient id="ms-ico-face-a" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.18" />
                  <stop offset="100%" stopColor="#6366f1" stopOpacity="0.04" />
                </linearGradient>
                <linearGradient id="ms-ico-face-b" x1="0%" y1="100%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="#34d399" stopOpacity="0.14" />
                  <stop offset="100%" stopColor="#38bdf8" stopOpacity="0.03" />
                </linearGradient>
              </defs>

              {/* Outer gimbal / orbit rings */}
              <ellipse
                cx="140"
                cy="120"
                rx="108"
                ry="34"
                transform="rotate(-14 140 120)"
                fill="none"
                stroke="#38bdf8"
                strokeOpacity="0.2"
                strokeWidth="1"
                strokeDasharray="3 5"
              />
              <ellipse
                cx="140"
                cy="120"
                rx="96"
                ry="30"
                transform="rotate(20 140 120)"
                fill="none"
                stroke="#818cf8"
                strokeOpacity="0.18"
                strokeWidth="1"
              />

              {/* Back wireframe edges (dashed) */}
              <g stroke="#52525b" strokeOpacity="0.45" strokeWidth="1" strokeDasharray="3 3" fill="none">
                <line x1="140" y1="26" x2="140" y2="214" />
                <line x1="62" y1="74" x2="218" y2="166" />
                <line x1="218" y1="74" x2="62" y2="166" />
                <line x1="102" y1="146" x2="178" y2="146" />
              </g>

              {/* Translucent geometric facets */}
              <polygon points="140,26 62,74 140,98" fill="url(#ms-ico-face-a)" />
              <polygon points="140,26 218,74 140,98" fill="url(#ms-ico-face-b)" />
              <polygon points="62,74 140,98 92,158" fill="url(#ms-ico-face-b)" />
              <polygon points="218,74 140,98 188,158" fill="url(#ms-ico-face-a)" />
              <polygon points="140,98 92,158 188,158" fill="url(#ms-ico-face-a)" />
              <polygon points="92,158 188,158 140,214" fill="url(#ms-ico-face-b)" />

              {/* Outer silhouette & front icosahedron wireframe */}
              <g stroke="url(#ms-ico-stroke)" strokeWidth="1.4" strokeLinejoin="round" fill="none">
                {/* Outer hexagon */}
                <polygon points="140,26 218,74 218,166 140,214 62,166 62,74" />
                {/* Inner triangles */}
                <polyline points="140,26 140,98 62,74" />
                <line x1="140" y1="98" x2="218" y2="74" />
                <polygon points="140,98 92,158 188,158" />
                <line x1="62" y1="74" x2="92" y2="158" />
                <line x1="62" y1="166" x2="92" y2="158" />
                <line x1="218" y1="74" x2="188" y2="158" />
                <line x1="218" y1="166" x2="188" y2="158" />
                <line x1="92" y1="158" x2="140" y2="214" />
                <line x1="188" y1="158" x2="140" y2="214" />
              </g>

              {/* Glowing vertex nodes */}
              {[
                [140, 26, '#38bdf8'],
                [218, 74, '#818cf8'],
                [218, 166, '#34d399'],
                [140, 214, '#34d399'],
                [62, 166, '#818cf8'],
                [62, 74, '#38bdf8'],
                [140, 98, '#e0f2fe'],
                [92, 158, '#a5b4fc'],
                [188, 158, '#6ee7b7']
              ].map(([cx, cy, color], idx) => (
                <g key={`v-${idx}`}>
                  <circle cx={cx as number} cy={cy as number} r="5" fill={color as string} fillOpacity="0.18" />
                  <circle cx={cx as number} cy={cy as number} r="2.2" fill={color as string} />
                </g>
              ))}

              {/* Minimal viewport axis triad (bottom-right) */}
              <g transform="translate(236, 198)" fontFamily="monospace" fontSize="8">
                <line x1="0" y1="0" x2="16" y2="0" stroke="#f43f5e" strokeWidth="1.2" />
                <line x1="0" y1="0" x2="0" y2="-16" stroke="#34d399" strokeWidth="1.2" />
                <line x1="0" y1="0" x2="-10" y2="10" stroke="#38bdf8" strokeWidth="1.2" />
                <text x="19" y="3" fill="#fda4af">X</text>
                <text x="-2" y="-19" fill="#6ee7b7">Y</text>
                <text x="-18" y="16" fill="#7dd3fc">Z</text>
              </g>
            </svg>
          </div>

          <h2 className="mt-2 text-lg font-semibold tracking-tight text-zinc-100">
            Sculpt, Rig &amp; Play in Real Time
          </h2>
          <p className="mt-1 max-w-sm text-xs leading-relaxed text-zinc-400">
            Procedural 3D characters, local CPU neural mesh synthesis, and instant 2.5D/3D worlds — all in a compact browser studio.
          </p>
        </div>

        {/* Bottom Glassmorphic Live Capability Telemetry Cards */}
        <div className="relative z-10 grid grid-cols-2 gap-3">
          {STUDIO_CAPABILITIES.map((cap) => {
            const Icon = cap.icon;
            return (
              <div
                key={cap.title}
                className="group flex flex-col gap-2 rounded-lg border border-zinc-800/80 bg-zinc-900/55 p-3.5 backdrop-blur-md transition-colors hover:border-zinc-700/90 hover:bg-zinc-900/75"
              >
                <div className="flex items-center justify-between gap-2">
                  <div
                    className={cn(
                      'flex h-7 w-7 items-center justify-center rounded-md border',
                      cap.iconBg
                    )}
                  >
                    <Icon className={cn('h-3.5 w-3.5', cap.accent)} />
                  </div>
                  <span className="font-mono text-[9.5px] font-medium tracking-wider text-zinc-500">
                    {cap.tag}
                  </span>
                </div>
                <div className="flex flex-col gap-0.5">
                  <h3 className="text-[12px] font-semibold leading-snug tracking-tight text-zinc-100">
                    {cap.title}
                  </h3>
                  <p className="text-[11px] leading-snug text-zinc-400">{cap.detail}</p>
                </div>
              </div>
            );
          })}
        </div>
      </aside>
    </div>
  );
};
