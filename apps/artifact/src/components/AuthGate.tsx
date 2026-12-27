import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  Fingerprint,
  Loader2,
  Lock,
  ShieldCheck,
  UserPlus
} from 'lucide-react';
import { browserSupportsWebAuthn, startAuthentication } from '@simplewebauthn/browser';
import {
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

export const AuthGate: React.FC<AuthGateProps> = ({ authState, onAuthenticated }) => {
  const webAuthnSupported = useMemo(() => {
    try {
      return browserSupportsWebAuthn();
    } catch {
      return false;
    }
  }, []);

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
    ? 'Initial setup'
    : mfaChallenge
      ? 'Verification'
      : isRegisterMode
        ? 'Create account'
        : 'Sign in';

  const headingSubtitle = authState.setupRequired
    ? 'Create the administrator account.'
    : mfaChallenge
      ? `Enter a verification code for ${mfaChallenge.userHint.username}.`
      : isRegisterMode
        ? 'Enter your details below to register.'
        : 'Enter your credentials to continue.';

  return (
    <div className="grid h-full min-h-svh w-full overflow-y-auto bg-background text-foreground lg:grid-cols-2 lg:overflow-hidden">
      {/* LEFT COLUMN — Minimal Anonymous shadcn/ui login-02 Form Surface */}
      <div className="flex flex-col gap-4 p-6 md:p-10 lg:overflow-y-auto">
        {/* Minimal Top-Left Emblem */}
        <header className="flex items-center">
          <div className="flex h-7 w-7 items-center justify-center rounded-md border border-border bg-secondary text-muted-foreground">
            <Lock className="h-3.5 w-3.5" />
          </div>
        </header>

        {/* Centered Borderless Form Container */}
        <main
          className="flex flex-1 items-center justify-center py-6"
          aria-label="Authentication"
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

              {/* MODE A: INITIAL ADMIN SETUP */}
              {authState.setupRequired ? (
                <form onSubmit={handleSetupSubmit} className="flex flex-col gap-3.5" noValidate>
                  <div className="grid gap-1.5">
                    <Label htmlFor="ms-setup-display" className="text-xs font-medium text-foreground/90">
                      Display Name
                    </Label>
                    <Input
                      id="ms-setup-display"
                      className="h-9 px-3 text-xs"
                      type="text"
                      autoComplete="name"
                      placeholder="Your name"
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
                    {busy ? 'Creating…' : 'Create Admin'}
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

        {/* Minimal Anonymous Footer */}
        <footer className="h-4" />
      </div>

      {/* RIGHT COLUMN — Minimal Anonymous Dark Geometric Canvas */}
      <aside
        aria-hidden="true"
        className="relative hidden items-center justify-center overflow-hidden border-l border-border/70 bg-zinc-950 p-10 lg:flex"
      >
        <div className="pointer-events-none absolute -top-24 -left-24 h-[400px] w-[400px] rounded-full bg-zinc-500/8 blur-[120px]" />
        <div className="pointer-events-none absolute -bottom-24 -right-24 h-[380px] w-[380px] rounded-full bg-zinc-400/6 blur-[120px]" />
        <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_right,rgba(63,63,70,0.18)_1px,transparent_1px),linear-gradient(to_bottom,rgba(63,63,70,0.18)_1px,transparent_1px)] bg-[size:36px_36px] [mask-image:radial-gradient(ellipse_75%_65%_at_50%_50%,#000_25%,transparent_100%)]" />
        <svg viewBox="0 0 280 240" className="relative h-48 w-56 opacity-45">
          <g stroke="#52525b" strokeWidth="1.2" strokeLinejoin="round" fill="none">
            <polygon points="140,26 218,74 218,166 140,214 62,166 62,74" />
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
        </svg>
      </aside>
    </div>
  );
};
