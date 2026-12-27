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

  return (
    <div className="ms-auth-screen">
      <div className="ms-auth-backdrop-grid" aria-hidden="true" />
      <main className="ms-auth-card" aria-label={`${studioTitle} Authentication`}>
        {/* Brand Header */}
        <div className="ms-auth-header">
          <div className="ms-brand" style={{ justifyContent: 'center', fontSize: 16 }}>
            <div className="ms-brand-badge" style={{ width: 32, height: 32, borderRadius: 9 }}>
              <Box size={17} color="#ffffff" />
            </div>
            <span>{studioTitle}</span>
          </div>
          <h1 className="ms-auth-title">
            {authState.setupRequired
              ? 'Initialize Studio Admin'
              : mfaChallenge
                ? 'Two-Factor Verification'
                : authTab === 'register' && authState.allowSelfRegistration
                  ? 'Create Studio Account'
                  : 'Sign In to Studio'}
          </h1>
          <p className="ms-auth-subtitle">
            {authState.setupRequired
              ? 'Create the first administrator account to lock down this studio instance.'
              : mfaChallenge
                ? `Verify your identity as ${mfaChallenge.userHint.displayName} (@${mfaChallenge.userHint.username}).`
                : authTab === 'register' && authState.allowSelfRegistration
                  ? 'Register a personal account to access the 3D & 2D studio workspace.'
                  : 'Authenticate with your passkey or studio credentials.'}
          </p>
        </div>

        {/* Error Alert Banner */}
        {error && (
          <div className="ms-auth-alert error" role="alert" aria-live="assertive">
            <AlertTriangle size={15} style={{ flexShrink: 0, marginTop: 1 }} />
            <span>{error}</span>
          </div>
        )}

        {/* MODE A: INITIAL ADMIN SETUP */}
        {authState.setupRequired ? (
          <form onSubmit={handleSetupSubmit} className="ms-auth-form" noValidate>
            <div className="ms-auth-alert info">
              <ShieldCheck size={15} style={{ flexShrink: 0, marginTop: 1 }} />
              <span>
                Zero default passwords exist. After setup, you can immediately enroll{' '}
                <strong>Passkeys</strong> (Touch ID / Face ID / YubiKey) and{' '}
                <strong>Authenticator 2FA</strong> in Security settings.
              </span>
            </div>

            <div className="ms-field">
              <label htmlFor="ms-setup-display">Display Name</label>
              <input
                id="ms-setup-display"
                className="ms-input ms-auth-input"
                type="text"
                autoComplete="name"
                placeholder="Studio Admin"
                value={setupDisplayName}
                onChange={(e) => setSetupDisplayName(e.target.value)}
                disabled={anyBusy}
                required
              />
            </div>

            <div className="ms-grid-2 ms-auth-grid-responsive">
              <div className="ms-field">
                <label htmlFor="ms-setup-username">Username</label>
                <input
                  id="ms-setup-username"
                  className="ms-input ms-auth-input"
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

              <div className="ms-field">
                <label htmlFor="ms-setup-email">Email</label>
                <input
                  id="ms-setup-email"
                  className="ms-input ms-auth-input"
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

            <div className="ms-field">
              <label htmlFor="ms-setup-password">
                <span>Password</span>
                <span style={{ color: setupPassword.length >= 8 ? '#6ee7b7' : '#94a3b8' }}>
                  {setupPassword.length >= 8 ? '8+ chars ✓' : 'Min 8 characters'}
                </span>
              </label>
              <div className="ms-auth-password-wrap">
                <input
                  id="ms-setup-password"
                  className="ms-input ms-auth-input"
                  type={showSetupPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  placeholder="Choose a strong password"
                  minLength={8}
                  value={setupPassword}
                  onChange={(e) => setSetupPassword(e.target.value)}
                  disabled={anyBusy}
                  required
                />
                <button
                  type="button"
                  className="ms-btn ms-btn-sm"
                  onClick={() => setShowSetupPassword((v) => !v)}
                  aria-label={showSetupPassword ? 'Hide password' : 'Show password'}
                  disabled={anyBusy}
                >
                  {showSetupPassword ? <EyeOff size={14} /> : <Eye size={14} />}
                </button>
              </div>
            </div>

            <div className="ms-field">
              <label htmlFor="ms-setup-confirm">Confirm Password</label>
              <input
                id="ms-setup-confirm"
                className="ms-input ms-auth-input"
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

            <button type="submit" className="ms-btn primary ms-auth-submit" disabled={anyBusy}>
              {busy ? <Loader2 size={15} className="spin" /> : <ShieldCheck size={15} />}
              {busy ? 'Creating Admin Account…' : 'Initialize Studio Admin'}
            </button>
          </form>
        ) : mfaChallenge ? (
          /* MODE B (MFA VERIFICATION STEP) */
          <form onSubmit={handleMfaSubmit} className="ms-auth-form" noValidate>
            <div className="ms-segmented" role="tablist" aria-label="Verification method">
              <button
                type="button"
                role="tab"
                aria-selected={mfaMode === 'totp'}
                className={`ms-seg-btn ${mfaMode === 'totp' ? 'active' : ''}`}
                onClick={() => {
                  setMfaMode('totp');
                  setMfaCode('');
                  setError(null);
                }}
                disabled={anyBusy}
              >
                6-Digit OTP
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mfaMode === 'recovery'}
                className={`ms-seg-btn ${mfaMode === 'recovery' ? 'active' : ''}`}
                onClick={() => {
                  setMfaMode('recovery');
                  setMfaCode('');
                  setError(null);
                }}
                disabled={anyBusy}
              >
                Recovery Code
              </button>
            </div>

            <div className="ms-field">
              <label htmlFor="ms-mfa-code">
                {mfaMode === 'totp' ? 'Authenticator Code' : 'Single-Use Recovery Code'}
              </label>
              <input
                id="ms-mfa-code"
                className="ms-input ms-auth-code-input"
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

            <button type="submit" className="ms-btn primary ms-auth-submit" disabled={anyBusy}>
              {busy ? <Loader2 size={15} className="spin" /> : <CheckCircle2 size={15} />}
              {busy ? 'Verifying…' : 'Verify & Sign In'}
            </button>

            <button
              type="button"
              className="ms-btn ms-auth-back-btn"
              onClick={() => {
                setMfaChallenge(null);
                setMfaCode('');
                setError(null);
              }}
              disabled={anyBusy}
            >
              <ArrowLeft size={14} /> Back to Sign In
            </button>
          </form>
        ) : (
          /* MODE B: SIGN IN OR CREATE ACCOUNT */
          <div className="ms-auth-form">
            {authState.allowSelfRegistration && (
              <div className="ms-segmented" role="tablist" aria-label="Authentication mode">
                <button
                  type="button"
                  role="tab"
                  aria-selected={authTab === 'login'}
                  className={`ms-seg-btn ${authTab === 'login' ? 'active' : ''}`}
                  onClick={() => {
                    setAuthTab('login');
                    setError(null);
                  }}
                  disabled={anyBusy}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={authTab === 'register'}
                  className={`ms-seg-btn ${authTab === 'register' ? 'active' : ''}`}
                  onClick={() => {
                    setAuthTab('register');
                    setError(null);
                  }}
                  disabled={anyBusy}
                >
                  Create Account
                </button>
              </div>
            )}

            {authTab === 'login' || !authState.allowSelfRegistration ? (
              <>
                <form onSubmit={handleLoginSubmit} className="ms-auth-form" noValidate>
                  <div className="ms-field">
                    <label htmlFor="ms-login-identifier">Username or Email</label>
                    <input
                      id="ms-login-identifier"
                      className="ms-input ms-auth-input"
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

                  <div className="ms-field">
                    <label htmlFor="ms-login-password">Password</label>
                    <div className="ms-auth-password-wrap">
                      <input
                        id="ms-login-password"
                        className="ms-input ms-auth-input"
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
                        className="ms-btn ms-btn-sm"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        disabled={anyBusy}
                      >
                        {showPassword ? <EyeOff size={14} /> : <Eye size={14} />}
                      </button>
                    </div>
                  </div>

                  <button type="submit" className="ms-btn primary ms-auth-submit" disabled={anyBusy}>
                    {busy ? <Loader2 size={15} className="spin" /> : <Lock size={15} />}
                    {busy ? 'Signing In…' : 'Sign In'}
                  </button>
                </form>

                {webAuthnSupported && (
                  <>
                    <div className="ms-auth-divider">
                      <span>or passwordless</span>
                    </div>
                    <button
                      type="button"
                      className="ms-btn ms-auth-passkey-btn"
                      onClick={handlePasskeyLogin}
                      disabled={anyBusy}
                    >
                      {passkeyBusy ? (
                        <Loader2 size={16} className="spin" />
                      ) : (
                        <Fingerprint size={16} color="#38bdf8" />
                      )}
                      <span>{passkeyBusy ? 'Waiting for Passkey…' : 'Sign in with Passkey'}</span>
                    </button>
                  </>
                )}
              </>
            ) : (
              <form onSubmit={handleRegisterSubmit} className="ms-auth-form" noValidate>
                <div className="ms-field">
                  <label htmlFor="ms-reg-display">Display Name</label>
                  <input
                    id="ms-reg-display"
                    className="ms-input ms-auth-input"
                    type="text"
                    autoComplete="name"
                    placeholder="Alex Rivera"
                    value={regDisplayName}
                    onChange={(e) => setRegDisplayName(e.target.value)}
                    disabled={anyBusy}
                    required
                  />
                </div>

                <div className="ms-grid-2 ms-auth-grid-responsive">
                  <div className="ms-field">
                    <label htmlFor="ms-reg-username">Username</label>
                    <input
                      id="ms-reg-username"
                      className="ms-input ms-auth-input"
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

                  <div className="ms-field">
                    <label htmlFor="ms-reg-email">Email</label>
                    <input
                      id="ms-reg-email"
                      className="ms-input ms-auth-input"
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

                <div className="ms-field">
                  <label htmlFor="ms-reg-password">
                    <span>Password</span>
                    <span style={{ color: regPassword.length >= 8 ? '#6ee7b7' : '#94a3b8' }}>
                      {regPassword.length >= 8 ? '8+ chars ✓' : 'Min 8 characters'}
                    </span>
                  </label>
                  <div className="ms-auth-password-wrap">
                    <input
                      id="ms-reg-password"
                      className="ms-input ms-auth-input"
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
                      className="ms-btn ms-btn-sm"
                      onClick={() => setShowRegPassword((v) => !v)}
                      aria-label={showRegPassword ? 'Hide password' : 'Show password'}
                      disabled={anyBusy}
                    >
                      {showRegPassword ? <EyeOff size={14} /> : <Eye size={14} />}
                    </button>
                  </div>
                </div>

                <div className="ms-field">
                  <label htmlFor="ms-reg-confirm">Confirm Password</label>
                  <input
                    id="ms-reg-confirm"
                    className="ms-input ms-auth-input"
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

                <button type="submit" className="ms-btn primary ms-auth-submit" disabled={anyBusy}>
                  {busy ? <Loader2 size={15} className="spin" /> : <UserPlus size={15} />}
                  {busy ? 'Creating Account…' : 'Create Account'}
                </button>
              </form>
            )}
          </div>
        )}

        <footer className="ms-auth-footer">
          <KeyRound size={12} />
          <span>Secured with WebAuthn Passkeys, TOTP 2FA &amp; HttpOnly sessions</span>
        </footer>
      </main>
    </div>
  );
};
