import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Box,
  CheckCircle2,
  Eye,
  EyeOff,
  Fingerprint,
  KeyRound,
  Loader2,
  Lock,
  ShieldCheck,
  UserPlus
} from 'lucide-react';
import { browserSupportsWebAuthn, startAuthentication } from '@simplewebauthn/browser';
import {
  Button,
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  Input,
  Label,
  Separator,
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

export const AuthGate: React.FC<AuthGateProps> = ({ authState, onAuthenticated }) => {
  const webAuthnSupported = useMemo(() => {
    try {
      return browserSupportsWebAuthn();
    } catch {
      return false;
    }
  }, []);

  const studioTitle = authState.studioTitle?.trim() || 'ModelScaper';

  // Active tab in normal auth mode
  const [authTab, setAuthTab] = useState<'login' | 'register'>('login');

  // Shared UI state
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [passkeyBusy, setPasskeyBusy] = useState(false);

  // Mode A: Initial Studio Admin Setup
  const [setupDisplayName, setSetupDisplayName] = useState('');
  const [setupUsername, setSetupUsername] = useState('');
  const [setupEmail, setSetupEmail] = useState('');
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
  const [regUsername, setRegUsername] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirmPassword, setRegConfirmPassword] = useState('');
  const [showRegPassword, setShowRegPassword] = useState(false);

  const handleSetupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const displayName = setupDisplayName.trim();
    const username = setupUsername.trim();
    const email = setupEmail.trim();

    if (!displayName || !username || !email) {
      setError('Please fill in display name, username, and email.');
      return;
    }
    if (setupPassword.length < 8) {
      setError('Admin password must be at least 8 characters long.');
      return;
    }
    if (setupPassword !== setupConfirmPassword) {
      setError('Passwords do not match.');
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
    const username = regUsername.trim();
    const email = regEmail.trim();

    if (!displayName || !username || !email) {
      setError('Please complete all required fields.');
      return;
    }
    if (regPassword.length < 8) {
      setError('Password must be at least 8 characters long.');
      return;
    }
    if (regPassword !== regConfirmPassword) {
      setError('Passwords do not match.');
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

  const renderLoginSection = () => (
    <div className="flex flex-col gap-2.5">
      <form onSubmit={handleLoginSubmit} className="flex flex-col gap-2.5" noValidate>
        <div className="flex flex-col gap-1">
          <Label htmlFor="ms-login-identifier">Username or Email</Label>
          <Input
            id="ms-login-identifier"
            className="h-8"
            type="text"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            placeholder="username or email@studio.local"
            value={identifier}
            onChange={(e) => setIdentifier(e.target.value)}
            disabled={anyBusy}
            required
          />
        </div>

        <div className="flex flex-col gap-1">
          <Label htmlFor="ms-login-password">Password</Label>
          <div className="flex items-center gap-1.5">
            <Input
              id="ms-login-password"
              className="h-8"
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              placeholder="Enter your password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={anyBusy}
              required
            />
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="h-8 w-8 shrink-0"
              onClick={() => setShowPassword((v) => !v)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              disabled={anyBusy}
            >
              {showPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
            </Button>
          </div>
        </div>

        <Button type="submit" variant="default" size="default" className="w-full" disabled={anyBusy}>
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Lock className="h-3.5 w-3.5" />}
          {busy ? 'Signing In…' : 'Sign In'}
        </Button>
      </form>

      {webAuthnSupported && (
        <>
          <div className="relative flex items-center gap-2 py-0.5">
            <Separator className="flex-1" />
            <span className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
              or passwordless
            </span>
            <Separator className="flex-1" />
          </div>
          <Button
            type="button"
            variant="outline"
            size="default"
            className="w-full border-sky-500/30 bg-sky-500/5 text-foreground hover:bg-sky-500/12"
            onClick={handlePasskeyLogin}
            disabled={anyBusy}
          >
            {passkeyBusy ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Fingerprint className="h-4 w-4 text-sky-400" />
            )}
            <span>{passkeyBusy ? 'Waiting for Passkey…' : 'Sign in with Passkey'}</span>
          </Button>
        </>
      )}
    </div>
  );

  const renderRegisterForm = () => (
    <form onSubmit={handleRegisterSubmit} className="flex flex-col gap-2.5" noValidate>
      <div className="flex flex-col gap-1">
        <Label htmlFor="ms-reg-display">Display Name</Label>
        <Input
          id="ms-reg-display"
          className="h-8"
          type="text"
          autoComplete="name"
          placeholder="Alex Rivera"
          value={regDisplayName}
          onChange={(e) => setRegDisplayName(e.target.value)}
          disabled={anyBusy}
          required
        />
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <div className="flex flex-col gap-1">
          <Label htmlFor="ms-reg-username">Username</Label>
          <Input
            id="ms-reg-username"
            className="h-8"
            type="text"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            placeholder="alex"
            value={regUsername}
            onChange={(e) => setRegUsername(e.target.value)}
            disabled={anyBusy}
            required
          />
        </div>

        <div className="flex flex-col gap-1">
          <Label htmlFor="ms-reg-email">Email</Label>
          <Input
            id="ms-reg-email"
            className="h-8"
            type="email"
            autoComplete="email"
            placeholder="alex@studio.local"
            value={regEmail}
            onChange={(e) => setRegEmail(e.target.value)}
            disabled={anyBusy}
            required
          />
        </div>
      </div>

      <div className="flex flex-col gap-1">
        <Label htmlFor="ms-reg-password" className="flex items-center justify-between">
          <span>Password</span>
          <span className={cn('text-[10.5px]', regPassword.length >= 8 ? 'text-emerald-400' : 'text-muted-foreground')}>
            {regPassword.length >= 8 ? '8+ chars ✓' : 'Min 8 characters'}
          </span>
        </Label>
        <div className="flex items-center gap-1.5">
          <Input
            id="ms-reg-password"
            className="h-8"
            type={showRegPassword ? 'text' : 'password'}
            autoComplete="new-password"
            placeholder="At least 8 characters"
            minLength={8}
            value={regPassword}
            onChange={(e) => setRegPassword(e.target.value)}
            disabled={anyBusy}
            required
          />
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="h-8 w-8 shrink-0"
            onClick={() => setShowRegPassword((v) => !v)}
            aria-label={showRegPassword ? 'Hide password' : 'Show password'}
            disabled={anyBusy}
          >
            {showRegPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
          </Button>
        </div>
      </div>

      <div className="flex flex-col gap-1">
        <Label htmlFor="ms-reg-confirm">Confirm Password</Label>
        <Input
          id="ms-reg-confirm"
          className="h-8"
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

      <Button type="submit" variant="default" size="default" className="w-full" disabled={anyBusy}>
        {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <UserPlus className="h-3.5 w-3.5" />}
        {busy ? 'Creating Account…' : 'Create Account'}
      </Button>
    </form>
  );

  return (
    <div className="relative flex min-h-dvh w-full items-center justify-center overflow-y-auto bg-background p-4">
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 bg-[radial-gradient(ellipse_60%_45%_at_50%_0%,rgba(56,189,248,0.1),transparent_70%)]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 bg-[linear-gradient(to_right,rgba(39,39,42,0.22)_1px,transparent_1px),linear-gradient(to_bottom,rgba(39,39,42,0.22)_1px,transparent_1px)] bg-[size:32px_32px] [mask-image:radial-gradient(ellipse_75%_65%_at_50%_35%,#000_35%,transparent_100%)]"
      />

      <main className="relative z-10 w-full max-w-[400px]" aria-label={`${studioTitle} Authentication`}>
        <Card className="border-border bg-card/95 shadow-2xl backdrop-blur-sm">
          {/* Brand Header */}
          <CardHeader className="items-center gap-1.5 px-5 pt-5 pb-3 text-center">
            <div className="flex items-center justify-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-sky-500 to-indigo-500 text-white shadow-sm">
                <Box className="h-4 w-4" />
              </div>
              <span className="text-sm font-semibold tracking-tight text-foreground">{studioTitle}</span>
            </div>
            <h1 className="mt-1 text-base font-semibold tracking-tight text-foreground">
              {authState.setupRequired
                ? 'Initialize Studio Admin'
                : mfaChallenge
                  ? 'Two-Factor Verification'
                  : authTab === 'register' && authState.allowSelfRegistration
                    ? 'Create Studio Account'
                    : 'Sign In to Studio'}
            </h1>
            <p className="text-[11.5px] leading-snug text-muted-foreground">
              {authState.setupRequired
                ? 'Create the first administrator account to lock down this studio instance.'
                : mfaChallenge
                  ? `Verify your identity as ${mfaChallenge.userHint.displayName} (@${mfaChallenge.userHint.username}).`
                  : authTab === 'register' && authState.allowSelfRegistration
                    ? 'Register a personal account to access the 3D & 2D studio workspace.'
                    : 'Authenticate with your passkey or studio credentials.'}
            </p>
          </CardHeader>

          <CardContent className="gap-3 px-5 pb-4">
            {/* Error Alert Banner */}
            {error && (
              <div
                className="flex items-start gap-2 rounded-md border border-red-500/35 bg-red-500/10 px-2.5 py-2 text-[11.5px] text-red-300"
                role="alert"
                aria-live="assertive"
              >
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {/* MODE A: INITIAL ADMIN SETUP */}
            {authState.setupRequired ? (
              <form onSubmit={handleSetupSubmit} className="flex flex-col gap-2.5" noValidate>
                <div className="flex items-start gap-2 rounded-md border border-sky-500/30 bg-sky-500/10 px-2.5 py-2 text-[11px] leading-snug text-sky-200">
                  <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-400" />
                  <span>
                    Zero default passwords exist. After setup, you can immediately enroll{' '}
                    <strong className="font-semibold text-foreground">Passkeys</strong> (Touch ID / Face ID / YubiKey)
                    and <strong className="font-semibold text-foreground">Authenticator 2FA</strong> in Security
                    settings.
                  </span>
                </div>

                <div className="flex flex-col gap-1">
                  <Label htmlFor="ms-setup-display">Display Name</Label>
                  <Input
                    id="ms-setup-display"
                    className="h-8"
                    type="text"
                    autoComplete="name"
                    placeholder="Studio Admin"
                    value={setupDisplayName}
                    onChange={(e) => setSetupDisplayName(e.target.value)}
                    disabled={anyBusy}
                    required
                  />
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div className="flex flex-col gap-1">
                    <Label htmlFor="ms-setup-username">Username</Label>
                    <Input
                      id="ms-setup-username"
                      className="h-8"
                      type="text"
                      autoComplete="username"
                      autoCapitalize="none"
                      spellCheck={false}
                      placeholder="admin"
                      value={setupUsername}
                      onChange={(e) => setSetupUsername(e.target.value)}
                      disabled={anyBusy}
                      required
                    />
                  </div>

                  <div className="flex flex-col gap-1">
                    <Label htmlFor="ms-setup-email">Email</Label>
                    <Input
                      id="ms-setup-email"
                      className="h-8"
                      type="email"
                      autoComplete="email"
                      placeholder="admin@studio.local"
                      value={setupEmail}
                      onChange={(e) => setSetupEmail(e.target.value)}
                      disabled={anyBusy}
                      required
                    />
                  </div>
                </div>

                <div className="flex flex-col gap-1">
                  <Label htmlFor="ms-setup-password" className="flex items-center justify-between">
                    <span>Password</span>
                    <span
                      className={cn(
                        'text-[10.5px]',
                        setupPassword.length >= 8 ? 'text-emerald-400' : 'text-muted-foreground'
                      )}
                    >
                      {setupPassword.length >= 8 ? '8+ chars ✓' : 'Min 8 characters'}
                    </span>
                  </Label>
                  <div className="flex items-center gap-1.5">
                    <Input
                      id="ms-setup-password"
                      className="h-8"
                      type={showSetupPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      placeholder="Choose a strong password"
                      minLength={8}
                      value={setupPassword}
                      onChange={(e) => setSetupPassword(e.target.value)}
                      disabled={anyBusy}
                      required
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      className="h-8 w-8 shrink-0"
                      onClick={() => setShowSetupPassword((v) => !v)}
                      aria-label={showSetupPassword ? 'Hide password' : 'Show password'}
                      disabled={anyBusy}
                    >
                      {showSetupPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                    </Button>
                  </div>
                </div>

                <div className="flex flex-col gap-1">
                  <Label htmlFor="ms-setup-confirm">Confirm Password</Label>
                  <Input
                    id="ms-setup-confirm"
                    className="h-8"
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

                <Button type="submit" variant="default" size="default" className="mt-0.5 w-full" disabled={anyBusy}>
                  {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ShieldCheck className="h-3.5 w-3.5" />}
                  {busy ? 'Creating Admin Account…' : 'Initialize Studio Admin'}
                </Button>
              </form>
            ) : mfaChallenge ? (
              /* MODE B (MFA VERIFICATION STEP) */
              <form onSubmit={handleMfaSubmit} className="flex flex-col gap-2.5" noValidate>
                <Tabs
                  value={mfaMode}
                  onValueChange={(val) => {
                    setMfaMode(val as 'totp' | 'recovery');
                    setMfaCode('');
                    setError(null);
                  }}
                >
                  <TabsList className="grid w-full grid-cols-2" aria-label="Verification method">
                    <TabsTrigger value="totp" disabled={anyBusy}>
                      6-Digit OTP
                    </TabsTrigger>
                    <TabsTrigger value="recovery" disabled={anyBusy}>
                      Recovery Code
                    </TabsTrigger>
                  </TabsList>
                </Tabs>

                <div className="flex flex-col gap-1">
                  <Label htmlFor="ms-mfa-code">
                    {mfaMode === 'totp' ? 'Authenticator Code' : 'Single-Use Recovery Code'}
                  </Label>
                  <Input
                    id="ms-mfa-code"
                    className="h-9 text-center font-mono text-sm tracking-[0.2em]"
                    type="text"
                    inputMode={mfaMode === 'totp' ? 'numeric' : 'text'}
                    autoComplete={mfaMode === 'totp' ? 'one-time-code' : 'off'}
                    autoCapitalize={mfaMode === 'recovery' ? 'characters' : 'none'}
                    spellCheck={false}
                    placeholder={mfaMode === 'totp' ? '000 000' : 'XXXX-XXXX-XXXX'}
                    maxLength={mfaMode === 'totp' ? 8 : 20}
                    value={mfaCode}
                    onChange={(e) => setMfaCode(e.target.value)}
                    disabled={anyBusy}
                    autoFocus
                    required
                  />
                </div>

                <Button type="submit" variant="default" size="default" className="w-full" disabled={anyBusy}>
                  {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                  {busy ? 'Verifying…' : 'Verify & Sign In'}
                </Button>

                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="w-full"
                  onClick={() => {
                    setMfaChallenge(null);
                    setMfaCode('');
                    setError(null);
                  }}
                  disabled={anyBusy}
                >
                  <ArrowLeft className="h-3.5 w-3.5" /> Back to Sign In
                </Button>
              </form>
            ) : authState.allowSelfRegistration ? (
              /* MODE B: SIGN IN OR CREATE ACCOUNT */
              <Tabs
                value={authTab}
                onValueChange={(val) => {
                  setAuthTab(val as 'login' | 'register');
                  setError(null);
                }}
                className="flex flex-col"
              >
                <TabsList className="grid w-full grid-cols-2" aria-label="Authentication mode">
                  <TabsTrigger value="login" disabled={anyBusy}>
                    Sign In
                  </TabsTrigger>
                  <TabsTrigger value="register" disabled={anyBusy}>
                    Create Account
                  </TabsTrigger>
                </TabsList>
                <TabsContent value="login" className="mt-3">
                  {renderLoginSection()}
                </TabsContent>
                <TabsContent value="register" className="mt-3">
                  {renderRegisterForm()}
                </TabsContent>
              </Tabs>
            ) : (
              renderLoginSection()
            )}
          </CardContent>

          <Separator />
          <CardFooter className="justify-center gap-1.5 px-5 py-2.5 text-[10.5px] text-muted-foreground">
            <KeyRound className="h-3 w-3 shrink-0 text-sky-400/80" />
            <span>Secured with WebAuthn Passkeys, TOTP 2FA &amp; HttpOnly sessions</span>
          </CardFooter>
        </Card>
      </main>
    </div>
  );
};
