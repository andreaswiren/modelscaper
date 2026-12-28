import crypto from 'node:crypto';
import QRCode from 'qrcode';
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse
} from '@simplewebauthn/server';
import {
  ALL_SCOPES,
  ROLE_LEVELS,
  VALID_ROLES,
  VALID_STATUSES,
  allScopesForRole,
  buildOtpauthUrl,
  createAuthDb,
  generateRecoveryCodes,
  generateTotpSecret,
  hasMinRole,
  hasScope,
  hashPassword,
  sanitizeUser,
  verifyPassword,
  verifyTotp
} from './db.mjs';
import { AVAILABLE_NOTIFICATION_EVENTS, VALID_SEVERITIES, createTelemetryService } from './telemetry.mjs';

export { ROLE_LEVELS, hasMinRole, hasScope, allScopesForRole, AVAILABLE_NOTIFICATION_EVENTS };

const CHALLENGE_TTL_MS = 5 * 60 * 1000;
const MAX_EPHEMERAL_ENTRIES = 5000;
const MAX_MFA_ATTEMPTS = 5;
const DEFAULT_MAX_BODY_BYTES = 1024 * 1024;
const SESSION_COOKIE_NAME = 'ms_session';

// Dummy scrypt hash computed once at startup to mitigate login user-enumeration timing leaks
const DUMMY_PASSWORD_HASH = hashPassword(crypto.randomBytes(24).toString('hex'));

function defaultReadJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > DEFAULT_MAX_BODY_BYTES) {
        req.destroy();
        const err = new Error('Request body too large');
        err.statusCode = 413;
        reject(err);
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) {
        resolve({});
        return;
      }
      try {
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          const err = new Error('JSON body must be an object');
          err.statusCode = 400;
          reject(err);
          return;
        }
        resolve(parsed);
      } catch {
        const err = new Error('Invalid JSON payload');
        err.statusCode = 400;
        reject(err);
      }
    });
    req.on('error', reject);
  });
}

function defaultSendJson(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

function getClientIp(req) {
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) {
    return xff.split(',')[0].trim().slice(0, 128);
  }
  return String(req.socket?.remoteAddress || 'unknown').slice(0, 128);
}

function parseCookies(req) {
  const header = req.headers.cookie;
  const cookies = {};
  if (!header || typeof header !== 'string') return cookies;
  const parts = header.split(';');
  for (const part of parts) {
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) continue;
    const key = part.slice(0, eqIdx).trim();
    const val = part.slice(eqIdx + 1).trim();
    if (key) {
      try {
        cookies[key] = decodeURIComponent(val);
      } catch {
        cookies[key] = val;
      }
    }
  }
  return cookies;
}

function extractHostname(hostHeader) {
  const raw = String(hostHeader || '').trim().toLowerCase();
  if (!raw) return '';
  if (raw.startsWith('[')) {
    const endIdx = raw.indexOf(']');
    return endIdx > 0 ? raw.slice(1, endIdx) : raw;
  }
  const colonIdx = raw.indexOf(':');
  return colonIdx > -1 ? raw.slice(0, colonIdx) : raw;
}

function shouldUseSecureCookie(req, publicUrl) {
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  const isHttps = forwardedProto === 'https' || Boolean(req.socket?.encrypted);
  const hostHeader = String(req.headers['x-forwarded-host'] || req.headers.host || '')
    .split(',')[0]
    .trim();
  const hostname = extractHostname(hostHeader);

  if (!isHttps && (hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1')) {
    return false;
  }
  return isHttps || (typeof publicUrl === 'string' && publicUrl.startsWith('https://'));
}

function appendSetCookie(res, cookieStr) {
  const existing = res.getHeader('Set-Cookie');
  if (!existing) {
    res.setHeader('Set-Cookie', cookieStr);
  } else if (Array.isArray(existing)) {
    res.setHeader('Set-Cookie', [...existing, cookieStr]);
  } else {
    res.setHeader('Set-Cookie', [String(existing), cookieStr]);
  }
}

function setSessionCookie(req, res, rawToken, maxAgeSeconds, publicUrl) {
  const secure = shouldUseSecureCookie(req, publicUrl) ? '; Secure' : '';
  const cookie = `${SESSION_COOKIE_NAME}=${encodeURIComponent(rawToken)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${Math.max(0, Math.floor(maxAgeSeconds))}${secure}`;
  appendSetCookie(res, cookie);
}

function clearSessionCookie(req, res, publicUrl) {
  const secure = shouldUseSecureCookie(req, publicUrl) ? '; Secure' : '';
  const cookie = `${SESSION_COOKIE_NAME}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${secure}`;
  appendSetCookie(res, cookie);
}

function deriveWebAuthnContext(req, publicUrl) {
  let originStr = '';
  const headerOrigin = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
  if (headerOrigin) {
    try {
      const parsed = new URL(headerOrigin);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        originStr = parsed.origin;
      }
    } catch {
      // Ignore malformed origin header
    }
  }

  if (!originStr) {
    const proto =
      String(req.headers['x-forwarded-proto'] || '')
        .split(',')[0]
        .trim()
        .toLowerCase() || (req.socket?.encrypted ? 'https' : 'http');
    const host = String(req.headers['x-forwarded-host'] || req.headers.host || '')
      .split(',')[0]
      .trim();
    if (host) {
      originStr = `${proto === 'https' ? 'https' : 'http'}://${host}`;
    } else {
      originStr = publicUrl || 'http://localhost:5173';
    }
  }

  let originUrl;
  try {
    originUrl = new URL(originStr);
  } catch {
    originUrl = new URL('http://localhost:5173');
  }

  const rpID = originUrl.hostname;
  const expectedOrigins = [originUrl.origin];

  if (publicUrl) {
    try {
      const pubUrl = new URL(publicUrl);
      if (!expectedOrigins.includes(pubUrl.origin)) {
        expectedOrigins.push(pubUrl.origin);
      }
    } catch {
      // Ignore invalid publicUrl
    }
  }

  return { origin: originUrl.origin, rpID, expectedOrigins };
}

function validateUsername(value) {
  const username = String(value || '').trim();
  if (username.length < 2 || username.length > 128) {
    return { error: 'Username must be between 2 and 128 characters' };
  }
  if (!/^[a-zA-Z0-9._@+-]+$/.test(username)) {
    return { error: 'Username may only contain letters, numbers, dots, underscores, hyphens, plus, or @' };
  }
  return { value: username };
}

function validateEmail(value) {
  const email = String(value || '').trim().toLowerCase();
  if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { error: 'Valid email address is required' };
  }
  return { value: email };
}

function validatePassword(value) {
  if (typeof value !== 'string' || value.length < 8) {
    return { error: 'Password must be at least 8 characters long' };
  }
  if (value.length > 1024) {
    return { error: 'Password exceeds maximum allowed length' };
  }
  return { value };
}

function maskUserHint(user) {
  const email = String(user.email || '');
  const atIdx = email.indexOf('@');
  if (atIdx > 1) {
    const local = email.slice(0, atIdx);
    const domain = email.slice(atIdx + 1);
    return `${local.slice(0, 2)}***@${domain}`;
  }
  return user.username;
}

function isUniqueConstraintError(err) {
  const msg = String(err?.message || '');
  return msg.includes('UNIQUE constraint failed') || err?.errcode === 2067 || err?.code === 'ERR_SQLITE_ERROR';
}

export function createAuthService({ dbPath, publicUrl, repoRoot } = {}) {
  const db = createAuthDb({ dbPath, repoRoot });
  const telemetry = createTelemetryService(db.sqlite);
  const resolvedPublicUrl = (
    publicUrl !== undefined ? String(publicUrl || '') : String(process.env.PUBLIC_URL || '')
  ).replace(/\/$/, '');

  // Ephemeral in-memory store for WebAuthn challenges and pending MFA tokens (5-minute TTL)
  const ephemeralStore = new Map();

  function pruneEphemeral() {
    const now = Date.now();
    for (const [k, v] of ephemeralStore.entries()) {
      if (!v || v.expiresAt <= now) {
        ephemeralStore.delete(k);
      }
    }
    if (ephemeralStore.size > MAX_EPHEMERAL_ENTRIES) {
      const excess = ephemeralStore.size - MAX_EPHEMERAL_ENTRIES;
      let removed = 0;
      for (const k of ephemeralStore.keys()) {
        ephemeralStore.delete(k);
        removed += 1;
        if (removed >= excess) break;
      }
    }
  }

  function setEphemeral(key, data, ttlMs = CHALLENGE_TTL_MS) {
    pruneEphemeral();
    ephemeralStore.set(key, { ...data, expiresAt: Date.now() + ttlMs });
  }

  function getEphemeral(key) {
    pruneEphemeral();
    const entry = ephemeralStore.get(key);
    if (!entry || entry.expiresAt <= Date.now()) {
      ephemeralStore.delete(key);
      return null;
    }
    return entry;
  }

  function consumeEphemeral(key) {
    const entry = getEphemeral(key);
    ephemeralStore.delete(key);
    return entry;
  }

  function authenticateRequest(req) {
    const authHeader = typeof req.headers.authorization === 'string' ? req.headers.authorization.trim() : '';
    if (/^Bearer\s+/i.test(authHeader)) {
      const rawToken = authHeader.replace(/^Bearer\s+/i, '').trim();
      if (rawToken.startsWith('ms_pat_')) {
        const found = db.findValidApiTokenByRawToken(rawToken);
        if (found) {
          return {
            authenticated: true,
            method: 'token',
            user: sanitizeUser(found.user),
            scopes: found.scopes,
            tokenId: found.token.id
          };
        }
        return { authenticated: false, method: 'none', user: null, scopes: [] };
      }
    }

    const cookies = parseCookies(req);
    const sessionToken = cookies[SESSION_COOKIE_NAME];
    if (sessionToken) {
      const found = db.findValidSessionByRawToken(sessionToken);
      if (found) {
        return {
          authenticated: true,
          method: 'session',
          user: sanitizeUser(found.user),
          scopes: allScopesForRole(found.user.role),
          sessionId: found.session.id
        };
      }
    }

    return { authenticated: false, method: 'none', user: null, scopes: [] };
  }

  function requireAuth(req, res, options = {}) {
    const {
      minRole = 'viewer',
      scope = null,
      allowWhenLoginDisabled = true,
      sendJson = defaultSendJson
    } = options;

    const settings = db.getSettings();
    const userCount = db.countUsers();
    const auth = authenticateRequest(req);

    if (auth.authenticated) {
      const roleOk = hasMinRole(auth.user, minRole);
      const scopeOk = scope ? hasScope(auth, scope) : true;
      if (!roleOk || !scopeOk) {
        sendJson(res, 403, {
          error: 'FORBIDDEN',
          message: 'Insufficient role or token scope for this operation',
          requiredRole: minRole,
          requiredScope: scope
        });
        return null;
      }
      return auth;
    }

    if (allowWhenLoginDisabled && !settings.requireLogin && userCount > 0) {
      return { authenticated: false, method: 'anonymous', user: null, scopes: [] };
    }

    sendJson(res, 401, {
      error: 'AUTH_REQUIRED',
      setupRequired: userCount === 0,
      message: 'Authentication required. Sign in or pass Authorization: Bearer ms_pat_...'
    });
    return null;
  }

  function getPublicAuthState(req) {
    const settings = db.getSettings();
    const userCount = db.countUsers();
    const auth = authenticateRequest(req);
    return {
      authenticated: auth.authenticated,
      setupRequired: userCount === 0,
      requireLogin: Boolean(settings.requireLogin),
      allowSelfRegistration: Boolean(settings.allowSelfRegistration),
      studioTitle: settings.studioTitle || 'ModelScaper',
      user: auth.authenticated ? auth.user : null
    };
  }

  function issueSessionForUser(req, res, user) {
    const settings = db.getSettings();
    const ip = getClientIp(req);
    const userAgent = String(req.headers['user-agent'] || '');
    const created = db.createSession({
      userId: user.id,
      userAgent,
      ip,
      ttlHours: settings.sessionTtlHours
    });
    db.touchLastLogin(user.id);
    setSessionCookie(req, res, created.rawToken, created.maxAgeSeconds, resolvedPublicUrl);
    return sanitizeUser(db.getUserById(user.id));
  }

  async function handleAuthRequest(req, res, helpers = {}) {
    const readJsonBody = helpers.readJsonBody || defaultReadJsonBody;
    const sendJson = helpers.sendJson || defaultSendJson;
    const urlObj = helpers.urlObj || new URL(req.url || '/', 'http://localhost');
    const pathname = urlObj.pathname;
    const method = (req.method || 'GET').toUpperCase();

    const isAuthOrAdmin = pathname.startsWith('/api/auth/') || pathname.startsWith('/api/admin/');
    const isTelemetryRoute = pathname === '/api/events' || pathname === '/api/notifications/feed';
    if (!isAuthOrAdmin && !isTelemetryRoute) {
      return false;
    }

    res.setHeader('Cache-Control', 'no-store');
    const ip = getClientIp(req);
    const reqStartMs = Date.now();

    function requireSessionAuth() {
      const auth = requireAuth(req, res, { minRole: 'viewer', allowWhenLoginDisabled: false, sendJson });
      if (!auth) return null;
      if (auth.method !== 'session') {
        sendJson(res, 403, {
          error: 'SESSION_REQUIRED',
          message: 'Interactive session authentication is required for account security operations'
        });
        return null;
      }
      return auth;
    }

    try {
      // =========================================================================
      // PUBLIC & SESSION AUTH ENDPOINTS
      // =========================================================================

      // GET /api/auth/me
      if (method === 'GET' && pathname === '/api/auth/me') {
        sendJson(res, 200, getPublicAuthState(req));
        return true;
      }

      // POST /api/auth/setup
      if (method === 'POST' && pathname === '/api/auth/setup') {
        if (db.countUsers() > 0) {
          sendJson(res, 409, {
            error: 'SETUP_ALREADY_COMPLETED',
            message: 'Initial administrator setup has already been completed'
          });
          return true;
        }
        const body = await readJsonBody(req);
        const uCheck = validateUsername(body.username);
        if (uCheck.error) {
          sendJson(res, 400, { error: 'INVALID_INPUT', message: uCheck.error });
          return true;
        }
        const eCheck = validateEmail(body.email);
        if (eCheck.error) {
          sendJson(res, 400, { error: 'INVALID_INPUT', message: eCheck.error });
          return true;
        }
        const pCheck = validatePassword(body.password);
        if (pCheck.error) {
          sendJson(res, 400, { error: 'INVALID_INPUT', message: pCheck.error });
          return true;
        }
        const displayName = String(body.displayName || uCheck.value).trim().slice(0, 100) || uCheck.value;

        // Re-check atomically after async body read to prevent concurrent setup races
        if (db.countUsers() > 0) {
          sendJson(res, 409, {
            error: 'SETUP_ALREADY_COMPLETED',
            message: 'Initial administrator setup has already been completed'
          });
          return true;
        }

        const created = db.createUser({
          username: uCheck.value,
          email: eCheck.value,
          displayName,
          password: pCheck.value,
          role: 'admin',
          status: 'active'
        });

        const user = issueSessionForUser(req, res, created);
        db.logAudit({
          actorUserId: user.id,
          actorUsername: user.username,
          action: 'auth.setup',
          target: user.id,
          detail: 'Initial administrator account created',
          ip
        });
        telemetry.emitStudioEvent({
          eventType: 'auth_login',
          category: 'auth',
          severity: 'info',
          title: 'Initial Admin Setup',
          message: `Administrator account ${user.username} created and signed in`,
          actorUserId: user.id,
          actorUsername: user.username,
          method,
          path: pathname,
          statusCode: 201,
          durationMs: Date.now() - reqStartMs,
          requestPayload: body,
          responsePayload: { ok: true, user },
          ip
        });
        sendJson(res, 201, { ok: true, user });
        return true;
      }

      // POST /api/auth/login
      if (method === 'POST' && pathname === '/api/auth/login') {
        const body = await readJsonBody(req);
        const identifier = String(body.identifier || body.username || body.email || '').trim();
        const password = typeof body.password === 'string' ? body.password : '';

        if (!identifier || !password) {
          sendJson(res, 400, { error: 'INVALID_INPUT', message: 'Identifier and password are required' });
          return true;
        }

        const userRow = db.getUserByIdentifier(identifier);
        if (!userRow) {
          verifyPassword(password, DUMMY_PASSWORD_HASH);
          db.logAudit({
            action: 'auth.login_failed',
            target: identifier,
            detail: 'Unknown identifier',
            ip
          });
          telemetry.emitStudioEvent({
            eventType: 'auth_failed',
            category: 'auth',
            severity: 'warning',
            title: 'Failed Login Attempt',
            message: `Unknown account identifier "${identifier}" from ${ip}`,
            actorUsername: identifier,
            method,
            path: pathname,
            statusCode: 401,
            durationMs: Date.now() - reqStartMs,
            requestPayload: body,
            responsePayload: { error: 'INVALID_CREDENTIALS' },
            ip
          });
          sendJson(res, 401, { error: 'INVALID_CREDENTIALS', message: 'Invalid username, email, or password' });
          return true;
        }

        const passwordOk = verifyPassword(password, userRow.password_hash);
        if (!passwordOk) {
          db.logAudit({
            actorUserId: userRow.id,
            actorUsername: userRow.username,
            action: 'auth.login_failed',
            target: userRow.id,
            detail: 'Invalid password',
            ip
          });
          telemetry.emitStudioEvent({
            eventType: 'auth_failed',
            category: 'auth',
            severity: 'warning',
            title: 'Failed Login Attempt',
            message: `Invalid password for ${userRow.username} from ${ip}`,
            actorUserId: userRow.id,
            actorUsername: userRow.username,
            method,
            path: pathname,
            statusCode: 401,
            durationMs: Date.now() - reqStartMs,
            requestPayload: body,
            responsePayload: { error: 'INVALID_CREDENTIALS' },
            ip
          });
          sendJson(res, 401, { error: 'INVALID_CREDENTIALS', message: 'Invalid username, email, or password' });
          return true;
        }

        if (userRow.status !== 'active') {
          db.logAudit({
            actorUserId: userRow.id,
            actorUsername: userRow.username,
            action: 'auth.login_blocked',
            target: userRow.id,
            detail: 'Account disabled',
            ip
          });
          telemetry.emitStudioEvent({
            eventType: 'auth_failed',
            category: 'auth',
            severity: 'warning',
            title: 'Blocked Login Attempt',
            message: `Disabled account ${userRow.username} attempted login from ${ip}`,
            actorUserId: userRow.id,
            actorUsername: userRow.username,
            method,
            path: pathname,
            statusCode: 403,
            durationMs: Date.now() - reqStartMs,
            requestPayload: body,
            responsePayload: { error: 'ACCOUNT_DISABLED' },
            ip
          });
          sendJson(res, 403, { error: 'ACCOUNT_DISABLED', message: 'This account has been disabled' });
          return true;
        }

        if (userRow.totp_enabled) {
          const mfaToken = crypto.randomBytes(32).toString('base64url');
          setEphemeral(`mfa:${mfaToken}`, { userId: userRow.id, attempts: 0 });
          sendJson(res, 200, {
            ok: true,
            mfaRequired: true,
            mfaToken,
            userHint: maskUserHint(userRow)
          });
          return true;
        }

        const user = issueSessionForUser(req, res, userRow);
        db.logAudit({
          actorUserId: user.id,
          actorUsername: user.username,
          action: 'auth.login',
          target: user.id,
          detail: 'Password login succeeded',
          ip
        });
        telemetry.emitStudioEvent({
          eventType: 'auth_login',
          category: 'auth',
          severity: 'info',
          title: 'User Sign-In',
          message: `${user.username} signed in with password from ${ip}`,
          actorUserId: user.id,
          actorUsername: user.username,
          method,
          path: pathname,
          statusCode: 200,
          durationMs: Date.now() - reqStartMs,
          requestPayload: body,
          responsePayload: { ok: true, user },
          ip
        });
        sendJson(res, 200, { ok: true, user });
        return true;
      }

      // POST /api/auth/login/mfa
      if (method === 'POST' && pathname === '/api/auth/login/mfa') {
        const body = await readJsonBody(req);
        const mfaToken = String(body.mfaToken || '').trim();
        const code = String(body.code || '').trim();

        if (!mfaToken || !code) {
          sendJson(res, 400, { error: 'INVALID_INPUT', message: 'mfaToken and code are required' });
          return true;
        }

        const key = `mfa:${mfaToken}`;
        const pending = getEphemeral(key);
        if (!pending) {
          sendJson(res, 401, { error: 'MFA_EXPIRED', message: 'MFA session expired; sign in again' });
          return true;
        }

        const userRow = db.getUserById(pending.userId);
        if (!userRow || userRow.status !== 'active' || !userRow.totp_enabled) {
          ephemeralStore.delete(key);
          sendJson(res, 401, { error: 'MFA_INVALID', message: 'MFA verification is not available for this account' });
          return true;
        }

        const secret = db.getTotpSecret(userRow.id);
        let verified = false;
        let usedRecoveryCode = false;
        let recoveryCodesRemaining = db.countRemainingRecoveryCodes(userRow.id);

        if (secret && verifyTotp(secret, code, 1)) {
          verified = true;
        } else {
          const consumed = db.consumeRecoveryCode(userRow.id, code);
          if (consumed.consumed) {
            verified = true;
            usedRecoveryCode = true;
            recoveryCodesRemaining = consumed.remaining;
          }
        }

        if (!verified) {
          pending.attempts = (pending.attempts || 0) + 1;
          if (pending.attempts >= MAX_MFA_ATTEMPTS) {
            ephemeralStore.delete(key);
          }
          db.logAudit({
            actorUserId: userRow.id,
            actorUsername: userRow.username,
            action: 'auth.mfa_failed',
            target: userRow.id,
            detail: `Invalid MFA code (attempt ${pending.attempts}/${MAX_MFA_ATTEMPTS})`,
            ip
          });
          telemetry.emitStudioEvent({
            eventType: 'auth_failed',
            category: 'auth',
            severity: 'warning',
            title: 'Failed MFA Attempt',
            message: `Invalid MFA code for ${userRow.username} (attempt ${pending.attempts}/${MAX_MFA_ATTEMPTS})`,
            actorUserId: userRow.id,
            actorUsername: userRow.username,
            method,
            path: pathname,
            statusCode: 401,
            durationMs: Date.now() - reqStartMs,
            requestPayload: { mfaToken: '[REDACTED]', code: '[REDACTED]' },
            responsePayload: { error: 'INVALID_MFA_CODE' },
            ip
          });
          sendJson(res, 401, { error: 'INVALID_MFA_CODE', message: 'Invalid authenticator or recovery code' });
          return true;
        }

        ephemeralStore.delete(key);
        const user = issueSessionForUser(req, res, userRow);
        db.logAudit({
          actorUserId: user.id,
          actorUsername: user.username,
          action: usedRecoveryCode ? 'auth.login_recovery_code' : 'auth.login_mfa',
          target: user.id,
          detail: usedRecoveryCode
            ? `Recovery code consumed (${recoveryCodesRemaining} remaining)`
            : 'TOTP verification succeeded',
          ip
        });
        telemetry.emitStudioEvent({
          eventType: 'auth_login',
          category: 'auth',
          severity: 'info',
          title: usedRecoveryCode ? 'User Sign-In (Recovery Code)' : 'User Sign-In (MFA)',
          message: `${user.username} completed MFA sign-in from ${ip}`,
          actorUserId: user.id,
          actorUsername: user.username,
          method,
          path: pathname,
          statusCode: 200,
          durationMs: Date.now() - reqStartMs,
          requestPayload: { mfaToken: '[REDACTED]', code: '[REDACTED]' },
          responsePayload: { ok: true, user, usedRecoveryCode, recoveryCodesRemaining },
          ip
        });
        sendJson(res, 200, {
          ok: true,
          user,
          usedRecoveryCode,
          recoveryCodesRemaining
        });
        return true;
      }

      // POST /api/auth/register
      if (method === 'POST' && pathname === '/api/auth/register') {
        const settings = db.getSettings();
        if (db.countUsers() === 0 || !settings.allowSelfRegistration) {
          sendJson(res, 403, {
            error: 'REGISTRATION_DISABLED',
            message: 'Self-registration is currently disabled'
          });
          return true;
        }

        const body = await readJsonBody(req);
        const uCheck = validateUsername(body.username);
        if (uCheck.error) {
          sendJson(res, 400, { error: 'INVALID_INPUT', message: uCheck.error });
          return true;
        }
        const eCheck = validateEmail(body.email);
        if (eCheck.error) {
          sendJson(res, 400, { error: 'INVALID_INPUT', message: eCheck.error });
          return true;
        }
        const pCheck = validatePassword(body.password);
        if (pCheck.error) {
          sendJson(res, 400, { error: 'INVALID_INPUT', message: pCheck.error });
          return true;
        }
        const displayName = String(body.displayName || uCheck.value).trim().slice(0, 100) || uCheck.value;
        const assignedRole = VALID_ROLES.includes(settings.defaultRole) ? settings.defaultRole : 'creator';

        let created;
        try {
          created = db.createUser({
            username: uCheck.value,
            email: eCheck.value,
            displayName,
            password: pCheck.value,
            role: assignedRole,
            status: 'active'
          });
        } catch (err) {
          if (isUniqueConstraintError(err)) {
            sendJson(res, 409, { error: 'USER_EXISTS', message: 'Username or email is already registered' });
            return true;
          }
          throw err;
        }

        const user = issueSessionForUser(req, res, created);
        db.logAudit({
          actorUserId: user.id,
          actorUsername: user.username,
          action: 'auth.register',
          target: user.id,
          detail: `Self-registered with role ${assignedRole}`,
          ip
        });
        telemetry.emitStudioEvent({
          eventType: 'user_changed',
          category: 'auth',
          severity: 'info',
          title: 'User Self-Registered',
          message: `${user.username} self-registered with role ${assignedRole}`,
          actorUserId: user.id,
          actorUsername: user.username,
          method,
          path: pathname,
          statusCode: 201,
          durationMs: Date.now() - reqStartMs,
          requestPayload: body,
          responsePayload: { ok: true, user },
          ip
        });
        sendJson(res, 201, { ok: true, user });
        return true;
      }

      // POST /api/auth/logout
      if (method === 'POST' && pathname === '/api/auth/logout') {
        const auth = authenticateRequest(req);
        const cookies = parseCookies(req);
        const sessionToken = cookies[SESSION_COOKIE_NAME];
        if (sessionToken) {
          db.deleteSessionByRawToken(sessionToken);
        }
        clearSessionCookie(req, res, resolvedPublicUrl);
        if (auth.authenticated && auth.user) {
          db.logAudit({
            actorUserId: auth.user.id,
            actorUsername: auth.user.username,
            action: 'auth.logout',
            target: auth.user.id,
            ip
          });
        }
        sendJson(res, 200, { ok: true });
        return true;
      }

      // POST /api/auth/password (auth)
      if (method === 'POST' && pathname === '/api/auth/password') {
        const auth = requireSessionAuth();
        if (!auth) return true;

        const body = await readJsonBody(req);
        const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
        const newPasswordCheck = validatePassword(body.newPassword);
        if (!currentPassword) {
          sendJson(res, 400, { error: 'INVALID_INPUT', message: 'Current password is required' });
          return true;
        }
        if (newPasswordCheck.error) {
          sendJson(res, 400, { error: 'INVALID_INPUT', message: newPasswordCheck.error });
          return true;
        }

        const userRow = db.getUserById(auth.user.id);
        if (!userRow || !verifyPassword(currentPassword, userRow.password_hash)) {
          sendJson(res, 401, { error: 'INVALID_CREDENTIALS', message: 'Current password is incorrect' });
          return true;
        }

        db.updateUser(userRow.id, { password: newPasswordCheck.value });
        if (auth.sessionId) {
          db.deleteSessionsForUser(userRow.id, auth.sessionId);
        }
        db.logAudit({
          actorUserId: auth.user.id,
          actorUsername: auth.user.username,
          action: 'auth.password_changed',
          target: auth.user.id,
          ip
        });
        sendJson(res, 200, { ok: true });
        return true;
      }

      // =========================================================================
      // TOTP 2FA & RECOVERY CODES
      // =========================================================================

      // POST /api/auth/totp/setup (auth)
      if (method === 'POST' && pathname === '/api/auth/totp/setup') {
        const auth = requireSessionAuth();
        if (!auth) return true;

        const settings = db.getSettings();
        const secret = generateTotpSecret();
        db.setPendingTotp(auth.user.id, secret);
        const otpauthUrl = buildOtpauthUrl({
          secret,
          accountName: auth.user.email || auth.user.username,
          issuer: settings.studioTitle || 'ModelScaper'
        });
        const qrSvg = await QRCode.toString(otpauthUrl, { type: 'svg', margin: 1 });
        sendJson(res, 200, { secret, otpauthUrl, qrSvg });
        return true;
      }

      // POST /api/auth/totp/verify (auth)
      if (method === 'POST' && pathname === '/api/auth/totp/verify') {
        const auth = requireSessionAuth();
        if (!auth) return true;

        const body = await readJsonBody(req);
        const code = String(body.code || '').trim();
        const pendingSecret = db.getPendingTotp(auth.user.id);
        if (!pendingSecret) {
          sendJson(res, 400, { error: 'NO_PENDING_TOTP', message: 'Start TOTP setup before verifying' });
          return true;
        }

        if (!verifyTotp(pendingSecret, code, 1)) {
          sendJson(res, 400, { error: 'INVALID_TOTP_CODE', message: 'Invalid 6-digit authenticator code' });
          return true;
        }

        db.enableTotp(auth.user.id, pendingSecret);
        const recoveryCodes = generateRecoveryCodes(10);
        db.replaceRecoveryCodes(auth.user.id, recoveryCodes);
        db.logAudit({
          actorUserId: auth.user.id,
          actorUsername: auth.user.username,
          action: 'auth.totp_enabled',
          target: auth.user.id,
          detail: 'TOTP 2FA enabled and 10 recovery codes generated',
          ip
        });
        sendJson(res, 200, { ok: true, recoveryCodes });
        return true;
      }

      // POST /api/auth/totp/disable (auth)
      if (method === 'POST' && pathname === '/api/auth/totp/disable') {
        const auth = requireSessionAuth();
        if (!auth) return true;

        const body = await readJsonBody(req);
        const password = typeof body.password === 'string' ? body.password : '';
        if (!password) {
          sendJson(res, 400, { error: 'INVALID_INPUT', message: 'Password is required to disable 2FA' });
          return true;
        }

        const userRow = db.getUserById(auth.user.id);
        if (!userRow || !verifyPassword(password, userRow.password_hash)) {
          sendJson(res, 401, { error: 'INVALID_CREDENTIALS', message: 'Password is incorrect' });
          return true;
        }

        if (body.code !== undefined && body.code !== null && String(body.code).trim() !== '' && userRow.totp_enabled) {
          const code = String(body.code).trim();
          const secret = db.getTotpSecret(userRow.id);
          const totpOk = secret ? verifyTotp(secret, code, 1) : false;
          if (!totpOk) {
            const consumed = db.consumeRecoveryCode(userRow.id, code);
            if (!consumed.consumed) {
              sendJson(res, 400, { error: 'INVALID_MFA_CODE', message: 'Invalid authenticator or recovery code' });
              return true;
            }
          }
        }

        db.disableTotp(userRow.id);
        db.logAudit({
          actorUserId: auth.user.id,
          actorUsername: auth.user.username,
          action: 'auth.totp_disabled',
          target: auth.user.id,
          ip
        });
        sendJson(res, 200, { ok: true });
        return true;
      }

      // POST /api/auth/recovery-codes/regenerate (auth)
      if (method === 'POST' && pathname === '/api/auth/recovery-codes/regenerate') {
        const auth = requireSessionAuth();
        if (!auth) return true;

        const body = await readJsonBody(req);
        const code = String(body.code || '').trim();
        const secret = db.getTotpSecret(auth.user.id);
        if (!secret) {
          sendJson(res, 400, { error: 'TOTP_NOT_ENABLED', message: 'Enable TOTP 2FA before regenerating recovery codes' });
          return true;
        }

        if (!verifyTotp(secret, code, 1)) {
          sendJson(res, 400, { error: 'INVALID_TOTP_CODE', message: 'Valid 6-digit TOTP code required' });
          return true;
        }

        const recoveryCodes = generateRecoveryCodes(10);
        db.replaceRecoveryCodes(auth.user.id, recoveryCodes);
        db.logAudit({
          actorUserId: auth.user.id,
          actorUsername: auth.user.username,
          action: 'auth.recovery_codes_regenerated',
          target: auth.user.id,
          ip
        });
        sendJson(res, 200, { ok: true, recoveryCodes });
        return true;
      }

      // =========================================================================
      // PASSKEYS (WEBAUTHN)
      // =========================================================================

      // GET /api/auth/passkeys (auth)
      if (method === 'GET' && pathname === '/api/auth/passkeys') {
        const auth = requireAuth(req, res, { minRole: 'viewer', allowWhenLoginDisabled: false, sendJson });
        if (!auth) return true;

        sendJson(res, 200, { passkeys: db.listPasskeysForUser(auth.user.id) });
        return true;
      }

      // POST /api/auth/passkeys/register/options (auth)
      if (method === 'POST' && pathname === '/api/auth/passkeys/register/options') {
        const auth = requireSessionAuth();
        if (!auth) return true;

        const settings = db.getSettings();
        const { rpID, expectedOrigins } = deriveWebAuthnContext(req, resolvedPublicUrl);
        const existingPasskeys = db.listPasskeysForUser(auth.user.id);
        const excludeCredentials = existingPasskeys.map((pk) => ({
          id: pk.credentialId,
          transports: pk.transports
        }));

        const options = await generateRegistrationOptions({
          rpName: settings.studioTitle || 'ModelScaper',
          rpID,
          userName: auth.user.username,
          userID: new Uint8Array(Buffer.from(auth.user.id, 'utf8')),
          userDisplayName: auth.user.displayName || auth.user.username,
          attestationType: 'none',
          excludeCredentials,
          authenticatorSelection: {
            residentKey: 'preferred',
            userVerification: 'preferred'
          }
        });

        setEphemeral(`pk_reg:${auth.user.id}`, {
          challenge: options.challenge,
          rpID,
          expectedOrigins
        });

        sendJson(res, 200, options);
        return true;
      }

      // POST /api/auth/passkeys/register/verify (auth)
      if (method === 'POST' && pathname === '/api/auth/passkeys/register/verify') {
        const auth = requireSessionAuth();
        if (!auth) return true;

        const body = await readJsonBody(req);
        const pending = consumeEphemeral(`pk_reg:${auth.user.id}`);
        if (!pending) {
          sendJson(res, 400, { error: 'CHALLENGE_EXPIRED', message: 'Registration challenge missing or expired' });
          return true;
        }
        if (!body.response || typeof body.response !== 'object') {
          sendJson(res, 400, { error: 'INVALID_INPUT', message: 'WebAuthn registration response is required' });
          return true;
        }

        let verification;
        try {
          verification = await verifyRegistrationResponse({
            response: body.response,
            expectedChallenge: pending.challenge,
            expectedOrigin: pending.expectedOrigins,
            expectedRPID: pending.rpID,
            requireUserVerification: false
          });
        } catch (err) {
          sendJson(res, 400, { error: 'PASSKEY_VERIFY_FAILED', message: err.message || 'Passkey verification failed' });
          return true;
        }

        if (!verification.verified || !verification.registrationInfo) {
          sendJson(res, 400, { error: 'PASSKEY_VERIFY_FAILED', message: 'Passkey attestation could not be verified' });
          return true;
        }

        const { credential, credentialDeviceType, credentialBackedUp } = verification.registrationInfo;
        const transports = Array.isArray(credential.transports)
          ? credential.transports
          : Array.isArray(body.response?.response?.transports)
            ? body.response.response.transports
            : [];

        let passkey;
        try {
          passkey = db.createPasskey({
            userId: auth.user.id,
            credentialId: credential.id,
            publicKey: Buffer.from(credential.publicKey).toString('base64url'),
            counter: credential.counter,
            deviceType: credentialDeviceType,
            backedUp: Boolean(credentialBackedUp),
            transports,
            deviceName: String(body.deviceName || 'Passkey').trim().slice(0, 80) || 'Passkey'
          });
        } catch (err) {
          if (isUniqueConstraintError(err)) {
            sendJson(res, 409, { error: 'PASSKEY_EXISTS', message: 'This passkey is already registered' });
            return true;
          }
          throw err;
        }

        db.logAudit({
          actorUserId: auth.user.id,
          actorUsername: auth.user.username,
          action: 'auth.passkey_registered',
          target: passkey.id,
          detail: passkey.deviceName,
          ip
        });
        sendJson(res, 200, { ok: true, passkey });
        return true;
      }

      // DELETE /api/auth/passkeys/:id (auth)
      const passkeyDeleteMatch = pathname.match(/^\/api\/auth\/passkeys\/([^/]+)$/);
      if (method === 'DELETE' && passkeyDeleteMatch) {
        const auth = requireSessionAuth();
        if (!auth) return true;

        const passkeyId = decodeURIComponent(passkeyDeleteMatch[1]);
        const deleted = db.deletePasskey(auth.user.id, passkeyId);
        if (!deleted) {
          sendJson(res, 404, { error: 'NOT_FOUND', message: 'Passkey not found' });
          return true;
        }
        db.logAudit({
          actorUserId: auth.user.id,
          actorUsername: auth.user.username,
          action: 'auth.passkey_deleted',
          target: passkeyId,
          ip
        });
        sendJson(res, 200, { ok: true });
        return true;
      }

      // POST /api/auth/passkeys/login/options (public)
      if (method === 'POST' && pathname === '/api/auth/passkeys/login/options') {
        const body = await readJsonBody(req);
        const { rpID, expectedOrigins } = deriveWebAuthnContext(req, resolvedPublicUrl);
        const identifier = String(body.identifier || '').trim();

        let matchedUser = null;
        let allowCredentials;
        if (identifier) {
          const userRow = db.getUserByIdentifier(identifier);
          if (userRow && userRow.status === 'active') {
            matchedUser = userRow;
            const userPasskeys = db.listPasskeysForUser(userRow.id);
            if (userPasskeys.length > 0) {
              allowCredentials = userPasskeys.map((pk) => ({
                id: pk.credentialId,
                transports: pk.transports
              }));
            }
          }
        }

        const options = await generateAuthenticationOptions({
          rpID,
          allowCredentials,
          userVerification: 'preferred'
        });

        const challengeId = crypto.randomBytes(24).toString('base64url');
        setEphemeral(`pk_login:${challengeId}`, {
          challenge: options.challenge,
          rpID,
          expectedOrigins,
          userId: matchedUser ? matchedUser.id : null
        });

        sendJson(res, 200, { challengeId, options });
        return true;
      }

      // POST /api/auth/passkeys/login/verify (public)
      if (method === 'POST' && pathname === '/api/auth/passkeys/login/verify') {
        const body = await readJsonBody(req);
        const challengeId = String(body.challengeId || '').trim();
        const response = body.response;

        if (!challengeId || !response || typeof response !== 'object') {
          sendJson(res, 400, { error: 'INVALID_INPUT', message: 'challengeId and WebAuthn response are required' });
          return true;
        }

        const pending = consumeEphemeral(`pk_login:${challengeId}`);
        if (!pending) {
          sendJson(res, 400, { error: 'CHALLENGE_EXPIRED', message: 'Authentication challenge missing or expired' });
          return true;
        }

        const passkeyRow = db.getPasskeyByCredentialId(String(response.id || ''));
        if (!passkeyRow) {
          sendJson(res, 401, { error: 'PASSKEY_NOT_FOUND', message: 'Passkey is not recognized' });
          return true;
        }
        if (pending.userId && passkeyRow.user_id !== pending.userId) {
          sendJson(res, 401, { error: 'PASSKEY_MISMATCH', message: 'Passkey does not match the requested account' });
          return true;
        }

        const userRow = db.getUserById(passkeyRow.user_id);
        if (!userRow || userRow.status !== 'active') {
          sendJson(res, 403, { error: 'ACCOUNT_DISABLED', message: 'Account is disabled or missing' });
          return true;
        }

        let transports = [];
        try {
          const parsed = JSON.parse(passkeyRow.transports_json || '[]');
          if (Array.isArray(parsed)) transports = parsed;
        } catch {
          transports = [];
        }

        let verification;
        try {
          verification = await verifyAuthenticationResponse({
            response,
            expectedChallenge: pending.challenge,
            expectedOrigin: pending.expectedOrigins,
            expectedRPID: pending.rpID,
            credential: {
              id: passkeyRow.credential_id,
              publicKey: new Uint8Array(Buffer.from(passkeyRow.public_key, 'base64url')),
              counter: Number(passkeyRow.counter || 0),
              transports
            },
            requireUserVerification: false
          });
        } catch (err) {
          db.logAudit({
            actorUserId: userRow.id,
            actorUsername: userRow.username,
            action: 'auth.passkey_failed',
            target: passkeyRow.id,
            detail: err.message || 'Verification failed',
            ip
          });
          telemetry.emitStudioEvent({
            eventType: 'auth_failed',
            category: 'auth',
            severity: 'warning',
            title: 'Failed Passkey Sign-In',
            message: `Passkey assertion failed for ${userRow.username}: ${err.message || 'Verification failed'}`,
            actorUserId: userRow.id,
            actorUsername: userRow.username,
            method,
            path: pathname,
            statusCode: 401,
            durationMs: Date.now() - reqStartMs,
            requestPayload: { challengeId },
            responsePayload: { error: 'PASSKEY_AUTH_FAILED' },
            ip
          });
          sendJson(res, 401, { error: 'PASSKEY_AUTH_FAILED', message: err.message || 'Passkey authentication failed' });
          return true;
        }

        if (!verification.verified) {
          telemetry.emitStudioEvent({
            eventType: 'auth_failed',
            category: 'auth',
            severity: 'warning',
            title: 'Failed Passkey Sign-In',
            message: `Passkey assertion unverified for ${userRow.username}`,
            actorUserId: userRow.id,
            actorUsername: userRow.username,
            method,
            path: pathname,
            statusCode: 401,
            durationMs: Date.now() - reqStartMs,
            requestPayload: { challengeId },
            responsePayload: { error: 'PASSKEY_AUTH_FAILED' },
            ip
          });
          sendJson(res, 401, { error: 'PASSKEY_AUTH_FAILED', message: 'Passkey assertion could not be verified' });
          return true;
        }

        db.updatePasskeyUsage(passkeyRow.id, {
          counter: verification.authenticationInfo.newCounter,
          deviceType: verification.authenticationInfo.credentialDeviceType,
          backedUp: Boolean(verification.authenticationInfo.credentialBackedUp)
        });

        const user = issueSessionForUser(req, res, userRow);
        db.logAudit({
          actorUserId: user.id,
          actorUsername: user.username,
          action: 'auth.login_passkey',
          target: passkeyRow.id,
          detail: passkeyRow.device_name,
          ip
        });
        telemetry.emitStudioEvent({
          eventType: 'auth_login',
          category: 'auth',
          severity: 'info',
          title: 'User Sign-In (Passkey)',
          message: `${user.username} signed in with passkey "${passkeyRow.device_name}"`,
          actorUserId: user.id,
          actorUsername: user.username,
          method,
          path: pathname,
          statusCode: 200,
          durationMs: Date.now() - reqStartMs,
          requestPayload: { challengeId },
          responsePayload: { ok: true, user },
          ip
        });
        sendJson(res, 200, { ok: true, user });
        return true;
      }

      // =========================================================================
      // PERSONAL ACCESS TOKENS (PAT)
      // =========================================================================

      // GET /api/auth/tokens (auth)
      if (method === 'GET' && pathname === '/api/auth/tokens') {
        const auth = requireAuth(req, res, { minRole: 'viewer', allowWhenLoginDisabled: false, sendJson });
        if (!auth) return true;

        sendJson(res, 200, { tokens: db.listApiTokensForUser(auth.user.id) });
        return true;
      }

      // POST /api/auth/tokens (auth)
      if (method === 'POST' && pathname === '/api/auth/tokens') {
        const auth = requireSessionAuth();
        if (!auth) return true;

        const body = await readJsonBody(req);
        const name = String(body.name || '').trim();
        if (!name || name.length > 80) {
          sendJson(res, 400, { error: 'INVALID_INPUT', message: 'Token name must be between 1 and 80 characters' });
          return true;
        }

        const allowedScopes = allScopesForRole(auth.user.role);
        const requestedScopes = Array.isArray(body.scopes)
          ? [...new Set(body.scopes.map((s) => String(s).trim()).filter(Boolean))]
          : [];

        if (requestedScopes.length === 0) {
          sendJson(res, 400, { error: 'INVALID_INPUT', message: 'At least one scope must be requested' });
          return true;
        }

        const invalidScopes = requestedScopes.filter((s) => !ALL_SCOPES.includes(s));
        if (invalidScopes.length > 0) {
          sendJson(res, 400, {
            error: 'INVALID_SCOPE',
            message: `Unknown scopes: ${invalidScopes.join(', ')}`,
            allowedScopes
          });
          return true;
        }

        const disallowed = requestedScopes.filter((s) => !allowedScopes.includes(s));
        if (disallowed.length > 0) {
          sendJson(res, 403, {
            error: 'SCOPE_NOT_ALLOWED',
            message: `Role '${auth.user.role}' cannot mint scopes: ${disallowed.join(', ')}`,
            allowedScopes
          });
          return true;
        }

        let created;
        try {
          created = db.createApiToken({
            userId: auth.user.id,
            name,
            scopes: requestedScopes,
            expiresInDays: body.expiresInDays ?? null
          });
        } catch (err) {
          sendJson(res, 400, { error: 'INVALID_INPUT', message: err.message });
          return true;
        }

        db.logAudit({
          actorUserId: auth.user.id,
          actorUsername: auth.user.username,
          action: 'auth.token_created',
          target: created.token.id,
          detail: `${name} [${requestedScopes.join(', ')}]`,
          ip
        });
        telemetry.emitStudioEvent({
          eventType: 'token_created',
          category: 'auth',
          severity: 'info',
          title: 'API / MCP Token Created',
          message: `${auth.user.username} minted PAT "${name}" [${requestedScopes.join(', ')}]`,
          actorUserId: auth.user.id,
          actorUsername: auth.user.username,
          method,
          path: pathname,
          statusCode: 201,
          durationMs: Date.now() - reqStartMs,
          requestPayload: body,
          responsePayload: { ok: true, tokenId: created.token.id, name: created.token.name, scopes: requestedScopes },
          ip
        });
        sendJson(res, 201, { ok: true, token: created.token, rawToken: created.rawToken });
        return true;
      }

      // DELETE /api/auth/tokens/:id (auth)
      const tokenDeleteMatch = pathname.match(/^\/api\/auth\/tokens\/([^/]+)$/);
      if (method === 'DELETE' && tokenDeleteMatch) {
        const auth = requireSessionAuth();
        if (!auth) return true;

        const tokenId = decodeURIComponent(tokenDeleteMatch[1]);
        const revoked = db.revokeApiToken(auth.user.id, tokenId);
        if (!revoked) {
          sendJson(res, 404, { error: 'NOT_FOUND', message: 'Token not found or already revoked' });
          return true;
        }
        db.logAudit({
          actorUserId: auth.user.id,
          actorUsername: auth.user.username,
          action: 'auth.token_revoked',
          target: tokenId,
          ip
        });
        telemetry.emitStudioEvent({
          eventType: 'token_created',
          category: 'auth',
          severity: 'info',
          title: 'API / MCP Token Revoked',
          message: `${auth.user.username} revoked PAT ${tokenId}`,
          actorUserId: auth.user.id,
          actorUsername: auth.user.username,
          method,
          path: pathname,
          statusCode: 200,
          durationMs: Date.now() - reqStartMs,
          requestPayload: { tokenId },
          responsePayload: { ok: true },
          ip
        });
        sendJson(res, 200, { ok: true });
        return true;
      }

      // =========================================================================
      // ADMIN ENDPOINTS
      // =========================================================================

      // GET /api/admin/users (admin)
      if (method === 'GET' && pathname === '/api/admin/users') {
        const auth = requireAuth(req, res, {
          minRole: 'admin',
          scope: 'admin:users',
          allowWhenLoginDisabled: false,
          sendJson
        });
        if (!auth) return true;

        sendJson(res, 200, { users: db.listUsers() });
        return true;
      }

      // POST /api/admin/users (admin)
      if (method === 'POST' && pathname === '/api/admin/users') {
        const auth = requireAuth(req, res, {
          minRole: 'admin',
          scope: 'admin:users',
          allowWhenLoginDisabled: false,
          sendJson
        });
        if (!auth) return true;

        const body = await readJsonBody(req);
        const uCheck = validateUsername(body.username);
        if (uCheck.error) {
          sendJson(res, 400, { error: 'INVALID_INPUT', message: uCheck.error });
          return true;
        }
        const eCheck = validateEmail(body.email);
        if (eCheck.error) {
          sendJson(res, 400, { error: 'INVALID_INPUT', message: eCheck.error });
          return true;
        }
        const pCheck = validatePassword(body.password);
        if (pCheck.error) {
          sendJson(res, 400, { error: 'INVALID_INPUT', message: pCheck.error });
          return true;
        }
        const role = String(body.role || 'creator').trim();
        if (!VALID_ROLES.includes(role)) {
          sendJson(res, 400, { error: 'INVALID_INPUT', message: `Invalid role. Must be one of: ${VALID_ROLES.join(', ')}` });
          return true;
        }
        const displayName = String(body.displayName || uCheck.value).trim().slice(0, 100) || uCheck.value;

        let created;
        try {
          created = db.createUser({
            username: uCheck.value,
            email: eCheck.value,
            displayName,
            password: pCheck.value,
            role,
            status: 'active'
          });
        } catch (err) {
          if (isUniqueConstraintError(err)) {
            sendJson(res, 409, { error: 'USER_EXISTS', message: 'Username or email already exists' });
            return true;
          }
          throw err;
        }

        const user = sanitizeUser(created);
        db.logAudit({
          actorUserId: auth.user.id,
          actorUsername: auth.user.username,
          action: 'admin.user_created',
          target: user.id,
          detail: `${user.username} (${user.role})`,
          ip
        });
        telemetry.emitStudioEvent({
          eventType: 'user_changed',
          category: 'admin',
          severity: 'info',
          title: 'User Account Created',
          message: `${auth.user.username} created user ${user.username} (${user.role})`,
          actorUserId: auth.user.id,
          actorUsername: auth.user.username,
          method,
          path: pathname,
          statusCode: 201,
          durationMs: Date.now() - reqStartMs,
          requestPayload: body,
          responsePayload: { ok: true, user },
          ip
        });
        sendJson(res, 201, { ok: true, user });
        return true;
      }

      // PATCH /api/admin/users/:id & DELETE /api/admin/users/:id
      const adminUserMatch = pathname.match(/^\/api\/admin\/users\/([^/]+)$/);
      if (adminUserMatch && (method === 'PATCH' || method === 'DELETE')) {
        const auth = requireAuth(req, res, {
          minRole: 'admin',
          scope: 'admin:users',
          allowWhenLoginDisabled: false,
          sendJson
        });
        if (!auth) return true;

        const targetId = decodeURIComponent(adminUserMatch[1]);
        const target = db.getUserById(targetId);
        if (!target) {
          sendJson(res, 404, { error: 'NOT_FOUND', message: 'User not found' });
          return true;
        }

        if (method === 'PATCH') {
          const body = await readJsonBody(req);
          const patch = {};

          if (body.role !== undefined) {
            if (!VALID_ROLES.includes(body.role)) {
              sendJson(res, 400, { error: 'INVALID_INPUT', message: 'Invalid role' });
              return true;
            }
            patch.role = body.role;
          }
          if (body.status !== undefined) {
            if (!VALID_STATUSES.includes(body.status)) {
              sendJson(res, 400, { error: 'INVALID_INPUT', message: 'Invalid status' });
              return true;
            }
            patch.status = body.status;
          }
          if (body.displayName !== undefined) {
            const dn = String(body.displayName).trim().slice(0, 100);
            if (!dn) {
              sendJson(res, 400, { error: 'INVALID_INPUT', message: 'displayName cannot be empty' });
              return true;
            }
            patch.displayName = dn;
          }
          if (body.newPassword !== undefined) {
            const pCheck = validatePassword(body.newPassword);
            if (pCheck.error) {
              sendJson(res, 400, { error: 'INVALID_INPUT', message: pCheck.error });
              return true;
            }
            patch.password = pCheck.value;
          }
          if (body.resetTotp === true) {
            patch.resetTotp = true;
          }

          // Guard against demoting or disabling the last active admin
          const isCurrentlyActiveAdmin = target.role === 'admin' && target.status === 'active';
          const willStillBeActiveAdmin =
            (patch.role ?? target.role) === 'admin' && (patch.status ?? target.status) === 'active';
          if (isCurrentlyActiveAdmin && !willStillBeActiveAdmin && db.countActiveAdmins() <= 1) {
            sendJson(res, 400, {
              error: 'LAST_ADMIN_GUARD',
              message: 'Cannot demote or disable the last active administrator'
            });
            return true;
          }

          const updated = sanitizeUser(db.updateUser(targetId, patch));
          if (patch.password && targetId !== auth.user.id) {
            db.deleteSessionsForUser(targetId);
          }
          db.logAudit({
            actorUserId: auth.user.id,
            actorUsername: auth.user.username,
            action: 'admin.user_updated',
            target: targetId,
            detail: JSON.stringify({
              ...(patch.role ? { role: patch.role } : {}),
              ...(patch.status ? { status: patch.status } : {}),
              ...(patch.displayName ? { displayName: patch.displayName } : {}),
              ...(patch.resetTotp ? { resetTotp: true } : {}),
              ...(patch.password ? { passwordReset: true } : {})
            }),
            ip
          });
          telemetry.emitStudioEvent({
            eventType: 'user_changed',
            category: 'admin',
            severity: 'info',
            title: 'User Account Updated',
            message: `${auth.user.username} updated user ${updated.username}`,
            actorUserId: auth.user.id,
            actorUsername: auth.user.username,
            method,
            path: pathname,
            statusCode: 200,
            durationMs: Date.now() - reqStartMs,
            requestPayload: body,
            responsePayload: { ok: true, user: updated },
            ip
          });
          sendJson(res, 200, { ok: true, user: updated });
          return true;
        }

        if (method === 'DELETE') {
          if (targetId === auth.user.id) {
            sendJson(res, 400, { error: 'CANNOT_DELETE_SELF', message: 'You cannot delete your own account' });
            return true;
          }
          if (target.role === 'admin' && target.status === 'active' && db.countActiveAdmins() <= 1) {
            sendJson(res, 400, {
              error: 'LAST_ADMIN_GUARD',
              message: 'Cannot delete the last active administrator'
            });
            return true;
          }

          db.deleteUser(targetId);
          db.logAudit({
            actorUserId: auth.user.id,
            actorUsername: auth.user.username,
            action: 'admin.user_deleted',
            target: targetId,
            detail: target.username,
            ip
          });
          telemetry.emitStudioEvent({
            eventType: 'user_changed',
            category: 'admin',
            severity: 'info',
            title: 'User Account Deleted',
            message: `${auth.user.username} deleted user ${target.username}`,
            actorUserId: auth.user.id,
            actorUsername: auth.user.username,
            method,
            path: pathname,
            statusCode: 200,
            durationMs: Date.now() - reqStartMs,
            requestPayload: { targetId, username: target.username },
            responsePayload: { ok: true },
            ip
          });
          sendJson(res, 200, { ok: true });
          return true;
        }
      }

      // GET /api/admin/settings (admin)
      if (method === 'GET' && pathname === '/api/admin/settings') {
        const auth = requireAuth(req, res, {
          minRole: 'admin',
          scope: 'admin:users',
          allowWhenLoginDisabled: false,
          sendJson
        });
        if (!auth) return true;

        sendJson(res, 200, { settings: db.getSettings() });
        return true;
      }

      // PATCH /api/admin/settings (admin)
      if (method === 'PATCH' && pathname === '/api/admin/settings') {
        const auth = requireAuth(req, res, {
          minRole: 'admin',
          scope: 'admin:users',
          allowWhenLoginDisabled: false,
          sendJson
        });
        if (!auth) return true;

        const body = await readJsonBody(req);
        const patch = {};

        if (body.requireLogin !== undefined) {
          if (typeof body.requireLogin !== 'boolean') {
            sendJson(res, 400, { error: 'INVALID_INPUT', message: 'requireLogin must be a boolean' });
            return true;
          }
          patch.requireLogin = body.requireLogin;
        }
        if (body.allowSelfRegistration !== undefined) {
          if (typeof body.allowSelfRegistration !== 'boolean') {
            sendJson(res, 400, { error: 'INVALID_INPUT', message: 'allowSelfRegistration must be a boolean' });
            return true;
          }
          patch.allowSelfRegistration = body.allowSelfRegistration;
        }
        if (body.defaultRole !== undefined) {
          if (!VALID_ROLES.includes(body.defaultRole)) {
            sendJson(res, 400, { error: 'INVALID_INPUT', message: 'Invalid defaultRole' });
            return true;
          }
          patch.defaultRole = body.defaultRole;
        }
        if (body.sessionTtlHours !== undefined) {
          const hrs = Number(body.sessionTtlHours);
          if (!Number.isFinite(hrs) || hrs < 1 || hrs > 8760) {
            sendJson(res, 400, { error: 'INVALID_INPUT', message: 'sessionTtlHours must be between 1 and 8760' });
            return true;
          }
          patch.sessionTtlHours = Math.round(hrs);
        }
        if (body.studioTitle !== undefined) {
          const title = String(body.studioTitle).trim().slice(0, 80);
          if (!title) {
            sendJson(res, 400, { error: 'INVALID_INPUT', message: 'studioTitle cannot be empty' });
            return true;
          }
          patch.studioTitle = title;
        }

        const settings = db.updateSettings(patch, auth.user.username);
        db.logAudit({
          actorUserId: auth.user.id,
          actorUsername: auth.user.username,
          action: 'admin.settings_updated',
          target: 'app_settings',
          detail: JSON.stringify(patch),
          ip
        });
        telemetry.emitStudioEvent({
          eventType: 'user_changed',
          category: 'admin',
          severity: 'info',
          title: 'Studio Settings Updated',
          message: `${auth.user.username} updated studio settings (${Object.keys(patch).join(', ') || 'no changes'})`,
          actorUserId: auth.user.id,
          actorUsername: auth.user.username,
          method,
          path: pathname,
          statusCode: 200,
          durationMs: Date.now() - reqStartMs,
          requestPayload: body,
          responsePayload: { ok: true, settings },
          ip
        });
        sendJson(res, 200, { ok: true, settings });
        return true;
      }

      // GET /api/admin/audit (admin - legacy compact audit log)
      if (method === 'GET' && pathname === '/api/admin/audit') {
        const auth = requireAuth(req, res, {
          minRole: 'admin',
          scope: 'admin:users',
          allowWhenLoginDisabled: false,
          sendJson
        });
        if (!auth) return true;

        const limitParam = urlObj.searchParams.get('limit');
        const entries = db.listAuditLog(limitParam ? Number(limitParam) : 100);
        sendJson(res, 200, { entries });
        return true;
      }

      // =========================================================================
      // TELEMETRY AUDIT LOG, STUDIO EVENTS & NOTIFICATION PROFILES
      // =========================================================================

      // GET /api/admin/audit-events (admin)
      if (method === 'GET' && pathname === '/api/admin/audit-events') {
        const auth = requireAuth(req, res, {
          minRole: 'admin',
          scope: 'admin:users',
          allowWhenLoginDisabled: false,
          sendJson
        });
        if (!auth) return true;

        const category = urlObj.searchParams.get('category') || undefined;
        const severity = urlObj.searchParams.get('severity') || undefined;
        const eventType = urlObj.searchParams.get('eventType') || undefined;
        const q = urlObj.searchParams.get('q') || undefined;
        const limitParam = urlObj.searchParams.get('limit');
        const limit = limitParam ? Number(limitParam) : 100;

        const events = telemetry.listAuditEvents({ category, severity, eventType, q, limit });
        const stats = telemetry.getAuditStats();
        sendJson(res, 200, { events, stats });
        return true;
      }

      // POST /api/events (authenticated viewer+)
      if (method === 'POST' && pathname === '/api/events') {
        const auth = requireAuth(req, res, {
          minRole: 'viewer',
          scope: 'studio:read',
          allowWhenLoginDisabled: true,
          sendJson
        });
        if (!auth) return true;

        const body = await readJsonBody(req);
        const eventType = String(body.eventType || '').trim();
        if (!eventType || eventType.length > 80 || !/^[a-zA-Z0-9._-]+$/.test(eventType)) {
          sendJson(res, 400, {
            error: 'INVALID_INPUT',
            message: 'eventType is required and may only contain letters, numbers, dots, underscores, or hyphens'
          });
          return true;
        }

        const category = String(body.category || 'studio').trim().slice(0, 40) || 'studio';
        const severity = String(body.severity || 'info').trim().toLowerCase();
        if (!VALID_SEVERITIES.includes(severity)) {
          sendJson(res, 400, {
            error: 'INVALID_INPUT',
            message: `Invalid severity. Must be one of: ${VALID_SEVERITIES.join(', ')}`
          });
          return true;
        }

        const title = body.title !== undefined ? String(body.title).trim().slice(0, 200) : '';
        const message = body.message !== undefined ? String(body.message).trim().slice(0, 1500) : '';

        const emitted = telemetry.emitStudioEvent({
          eventType,
          category,
          severity,
          title,
          message,
          actorUserId: auth.user?.id || null,
          actorUsername: auth.user?.username || 'anonymous',
          method,
          path: pathname,
          statusCode: 201,
          durationMs: Date.now() - reqStartMs,
          requestPayload: body.requestPayload !== undefined ? body.requestPayload : body,
          responsePayload: body.responsePayload !== undefined ? body.responsePayload : { ok: true, eventType },
          ip
        });

        sendJson(res, 201, { ok: true, id: emitted.id });
        return true;
      }

      // GET /api/notifications/feed (authenticated viewer+)
      if (method === 'GET' && pathname === '/api/notifications/feed') {
        const auth = requireAuth(req, res, {
          minRole: 'viewer',
          scope: 'studio:read',
          allowWhenLoginDisabled: true,
          sendJson
        });
        if (!auth) return true;

        const limitParam = urlObj.searchParams.get('limit');
        const since = urlObj.searchParams.get('since') || '';
        const items = telemetry.listNotificationDeliveries(limitParam ? Number(limitParam) : 50);
        const unreadCount = since ? items.filter((item) => item.createdAt > since).length : items.length;
        sendJson(res, 200, { items, unreadCount });
        return true;
      }

      // GET /api/admin/notifications (admin)
      if (method === 'GET' && pathname === '/api/admin/notifications') {
        const auth = requireAuth(req, res, {
          minRole: 'admin',
          scope: 'admin:users',
          allowWhenLoginDisabled: false,
          sendJson
        });
        if (!auth) return true;

        const limitParam = urlObj.searchParams.get('limit');
        const profiles = telemetry.listNotificationProfiles();
        const deliveries = telemetry.listNotificationDeliveries(limitParam ? Number(limitParam) : 100);
        sendJson(res, 200, {
          profiles,
          deliveries,
          availableEvents: AVAILABLE_NOTIFICATION_EVENTS
        });
        return true;
      }

      // POST /api/admin/notifications (admin)
      if (method === 'POST' && pathname === '/api/admin/notifications') {
        const auth = requireAuth(req, res, {
          minRole: 'admin',
          scope: 'admin:users',
          allowWhenLoginDisabled: false,
          sendJson
        });
        if (!auth) return true;

        const body = await readJsonBody(req);
        const profile = telemetry.createNotificationProfile(body);
        db.logAudit({
          actorUserId: auth.user.id,
          actorUsername: auth.user.username,
          action: 'admin.notification_profile_created',
          target: profile.id,
          detail: `${profile.name} (${profile.channel})`,
          ip
        });
        telemetry.emitStudioEvent({
          eventType: 'user_changed',
          category: 'admin',
          severity: 'info',
          title: 'Notification Profile Created',
          message: `${auth.user.username} created ${profile.channel} profile "${profile.name}"`,
          actorUserId: auth.user.id,
          actorUsername: auth.user.username,
          method,
          path: pathname,
          statusCode: 201,
          durationMs: Date.now() - reqStartMs,
          requestPayload: body,
          responsePayload: { ok: true, profile },
          ip
        });
        sendJson(res, 201, { ok: true, profile });
        return true;
      }

      // POST /api/admin/notifications/:id/test (admin)
      const notifTestMatch = pathname.match(/^\/api\/admin\/notifications\/([^/]+)\/test$/);
      if (method === 'POST' && notifTestMatch) {
        const auth = requireAuth(req, res, {
          minRole: 'admin',
          scope: 'admin:users',
          allowWhenLoginDisabled: false,
          sendJson
        });
        if (!auth) return true;

        const profileId = decodeURIComponent(notifTestMatch[1]);
        const delivery = await telemetry.testNotificationProfile(profileId, auth.user);
        if (!delivery) {
          sendJson(res, 404, { error: 'NOT_FOUND', message: 'Notification profile not found' });
          return true;
        }
        sendJson(res, 200, { ok: true, delivery });
        return true;
      }

      // PATCH /api/admin/notifications/:id & DELETE /api/admin/notifications/:id (admin)
      const notifProfileMatch = pathname.match(/^\/api\/admin\/notifications\/([^/]+)$/);
      if (notifProfileMatch && (method === 'PATCH' || method === 'DELETE')) {
        const auth = requireAuth(req, res, {
          minRole: 'admin',
          scope: 'admin:users',
          allowWhenLoginDisabled: false,
          sendJson
        });
        if (!auth) return true;

        const profileId = decodeURIComponent(notifProfileMatch[1]);

        if (method === 'PATCH') {
          const body = await readJsonBody(req);
          const profile = telemetry.updateNotificationProfile(profileId, body);
          if (!profile) {
            sendJson(res, 404, { error: 'NOT_FOUND', message: 'Notification profile not found' });
            return true;
          }
          db.logAudit({
            actorUserId: auth.user.id,
            actorUsername: auth.user.username,
            action: 'admin.notification_profile_updated',
            target: profile.id,
            detail: `${profile.name} (${profile.channel})`,
            ip
          });
          telemetry.emitStudioEvent({
            eventType: 'user_changed',
            category: 'admin',
            severity: 'info',
            title: 'Notification Profile Updated',
            message: `${auth.user.username} updated notification profile "${profile.name}"`,
            actorUserId: auth.user.id,
            actorUsername: auth.user.username,
            method,
            path: pathname,
            statusCode: 200,
            durationMs: Date.now() - reqStartMs,
            requestPayload: body,
            responsePayload: { ok: true, profile },
            ip
          });
          sendJson(res, 200, { ok: true, profile });
          return true;
        }

        if (method === 'DELETE') {
          const existing = telemetry.getNotificationProfile(profileId);
          const deleted = telemetry.deleteNotificationProfile(profileId);
          if (!deleted) {
            sendJson(res, 404, { error: 'NOT_FOUND', message: 'Notification profile not found' });
            return true;
          }
          db.logAudit({
            actorUserId: auth.user.id,
            actorUsername: auth.user.username,
            action: 'admin.notification_profile_deleted',
            target: profileId,
            detail: existing?.name || profileId,
            ip
          });
          telemetry.emitStudioEvent({
            eventType: 'user_changed',
            category: 'admin',
            severity: 'info',
            title: 'Notification Profile Deleted',
            message: `${auth.user.username} deleted notification profile "${existing?.name || profileId}"`,
            actorUserId: auth.user.id,
            actorUsername: auth.user.username,
            method,
            path: pathname,
            statusCode: 200,
            durationMs: Date.now() - reqStartMs,
            requestPayload: { profileId },
            responsePayload: { ok: true },
            ip
          });
          sendJson(res, 200, { ok: true });
          return true;
        }
      }

      // GET / PUT /api/auth/studio-config — Encrypted persistent server storage for Tripo3D, external providers, AI LLMs & budget caps
      if (pathname === '/api/auth/studio-config' && (method === 'GET' || method === 'PUT')) {
        const ALLOWED_CFG_KEYS = ['providers', 'llm_providers', 'budget_policy', 'token_threshold_policy'];
        const auth = requireAuth(req, res, {
          minRole: method === 'PUT' ? 'creator' : 'viewer',
          scope: method === 'PUT' ? 'studio:write' : 'studio:read',
          sendJson
        });
        if (!auth) return true;

        if (method === 'GET') {
          const data = {};
          for (const k of ALLOWED_CFG_KEYS) {
            const val = db.getEncryptedStudioConfig(k);
            if (val !== null) data[k] = val;
          }
          sendJson(res, 200, { ok: true, data });
          return true;
        }

        const body = await readJsonBody(req);
        const key = String(body?.key || '');
        if (!ALLOWED_CFG_KEYS.includes(key)) {
          sendJson(res, 400, { error: 'INVALID_KEY', message: `Unsupported studio config key: ${key}` });
          return true;
        }
        const explicitClear = body?.explicitClear === true;
        let nextValue = body.value ?? null;

        // Protect against stale-tab or mount-race overwrites wiping saved API keys (e.g. Tripo3D)
        if (!explicitClear && key === 'providers' && Array.isArray(nextValue)) {
          const existing = db.getEncryptedStudioConfig('providers');
          if (Array.isArray(existing) && existing.length > 0) {
            nextValue = nextValue.map((item) => {
              if (!item || typeof item !== 'object') return item;
              const prev =
                existing.find((p) => p?.id && p.id === item.id) ||
                existing.find((p) => p?.adapterId && p.adapterId === item.adapterId);
              if (!prev?.secrets || typeof prev.secrets !== 'object') return item;
              const mergedSecrets = { ...(item.secrets || {}) };
              let restoredAny = false;
              for (const [sk, sv] of Object.entries(prev.secrets)) {
                const prevVal = String(sv || '').trim();
                const curVal = String(mergedSecrets[sk] || '').trim();
                if (!curVal && prevVal) {
                  mergedSecrets[sk] = prevVal;
                  restoredAny = true;
                }
              }
              return {
                ...item,
                enabled: restoredAny ? true : item.enabled,
                secrets: mergedSecrets
              };
            });
          }
        } else if (!explicitClear && key === 'llm_providers' && Array.isArray(nextValue)) {
          const existing = db.getEncryptedStudioConfig('llm_providers');
          if (Array.isArray(existing) && existing.length > 0) {
            nextValue = nextValue.map((item) => {
              if (!item || typeof item !== 'object') return item;
              const prev =
                existing.find((p) => p?.id && p.id === item.id) ||
                existing.find((p) => p?.providerId && p.providerId === item.providerId);
              const prevKey = String(prev?.apiKey || '').trim();
              const curKey = String(item.apiKey || '').trim();
              if (!curKey && prevKey) {
                return { ...item, apiKey: prevKey };
              }
              return item;
            });
          }
        }

        db.setEncryptedStudioConfig(key, nextValue, auth.user?.username || 'studio');
        sendJson(res, 200, { ok: true, key, savedAt: new Date().toISOString() });
        return true;
      }

      // Unmatched /api/auth/* or /api/admin/* route
      sendJson(res, 404, { error: 'NOT_FOUND', message: `Unknown auth route: ${method} ${pathname}` });
      return true;
    } catch (err) {
      const statusCode = Number(err?.statusCode) || 500;
      sendJson(res, statusCode, {
        error: statusCode >= 500 ? 'INTERNAL_ERROR' : 'BAD_REQUEST',
        message: statusCode >= 500 ? 'Internal authentication server error' : err.message
      });
      return true;
    }
  }

  return {
    db,
    telemetry,
    authenticateRequest,
    handleAuthRequest,
    requireAuth,
    getPublicAuthState
  };
}
