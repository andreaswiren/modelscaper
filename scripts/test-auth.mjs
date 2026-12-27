import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createAuthService } from '../apps/artifact/auth/routes.mjs';
import { computeTotp, createAuthDb, verifyPassword } from '../apps/artifact/auth/db.mjs';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'modelscaper-auth-test-'));
const dbPath = path.join(tmpDir, 'test-auth.db');

let server;
let authService;
let baseUrl = '';

function extractCookie(setCookieHeader, name = 'ms_session') {
  if (!setCookieHeader) return null;
  const headers = Array.isArray(setCookieHeader) ? setCookieHeader : [setCookieHeader];
  for (const h of headers) {
    const first = h.split(';')[0];
    const eq = first.indexOf('=');
    if (eq > -1 && first.slice(0, eq).trim() === name) {
      return {
        rawHeader: h,
        value: first.slice(eq + 1).trim(),
        cookiePair: `${name}=${first.slice(eq + 1).trim()}`
      };
    }
  }
  return null;
}

async function reqJson(pathname, { method = 'GET', body, cookie, bearer, headers = {} } = {}) {
  const reqHeaders = { ...headers };
  if (cookie) reqHeaders.Cookie = cookie;
  if (bearer) reqHeaders.Authorization = `Bearer ${bearer}`;
  if (body !== undefined) reqHeaders['Content-Type'] = 'application/json';

  const res = await fetch(`${baseUrl}${pathname}`, {
    method,
    headers: reqHeaders,
    body: body !== undefined ? JSON.stringify(body) : undefined
  });

  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = { raw: text };
  }

  const setCookie = res.headers.getSetCookie ? res.headers.getSetCookie() : res.headers.get('set-cookie');
  return { status: res.status, ok: res.ok, json, headers: res.headers, setCookie };
}

async function runTests() {
  let passed = 0;
  async function step(name, fn) {
    await fn();
    passed += 1;
    console.log(`  [PASS] ${passed}. ${name}`);
  }

  console.log(`Running ModelScaper Auth E2E Tests (temp DB: ${dbPath})`);

  // Ensure env bootstrap vars don't interfere with test 1
  const savedBootstrapEmail = process.env.BOOTSTRAP_ADMIN_EMAIL;
  const savedBootstrapPassword = process.env.BOOTSTRAP_ADMIN_PASSWORD;
  const savedAuthSecret = process.env.AUTH_SECRET;
  delete process.env.BOOTSTRAP_ADMIN_EMAIL;
  delete process.env.BOOTSTRAP_ADMIN_PASSWORD;
  delete process.env.AUTH_SECRET;

  authService = createAuthService({
    dbPath,
    publicUrl: 'https://modelscaper.example.com'
  });

  server = http.createServer(async (req, res) => {
    const urlObj = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`);
    const handled = await authService.handleAuthRequest(req, res, { urlObj });
    if (handled) return;

    if (req.method === 'GET' && urlObj.pathname === '/api/protected/read') {
      const auth = authService.requireAuth(req, res, { minRole: 'viewer', scope: 'studio:read' });
      if (!auth) return;
      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ ok: true, method: auth.method, user: auth.user?.username || null }));
      return;
    }

    if (req.method === 'POST' && urlObj.pathname === '/api/protected/write') {
      const auth = authService.requireAuth(req, res, { minRole: 'creator', scope: 'studio:write' });
      if (!auth) return;
      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ ok: true, method: auth.method, user: auth.user?.username || null }));
      return;
    }

    res.statusCode = 404;
    res.end(JSON.stringify({ error: 'NOT_FOUND' }));
  });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  baseUrl = `http://127.0.0.1:${addr.port}`;

  let adminCookie = '';
  let adminUser = null;
  let totpSecret = '';
  let recoveryCodes = [];
  let viewerCookie = '';
  let viewerUser = null;

  try {
    // 1. Initial setupRequired & 401 on protected endpoint
    await step('Initial setupRequired: true and 401 on protected endpoints', async () => {
      const me = await reqJson('/api/auth/me');
      assert.equal(me.status, 200);
      assert.equal(me.json.authenticated, false);
      assert.equal(me.json.setupRequired, true);
      assert.equal(me.json.requireLogin, true);
      assert.equal(me.json.allowSelfRegistration, false);
      assert.equal(me.json.studioTitle, 'ModelScaper');
      assert.equal(me.json.user, null);

      const prot = await reqJson('/api/protected/read');
      assert.equal(prot.status, 401);
      assert.equal(prot.json.error, 'AUTH_REQUIRED');
      assert.equal(prot.json.setupRequired, true);

      // Verify .auth-secret file created with 0o600 permissions
      const secretPath = path.join(tmpDir, '.auth-secret');
      assert.equal(fs.existsSync(secretPath), true);
      const mode = fs.statSync(secretPath).mode & 0o777;
      assert.equal(mode, 0o600, `Expected .auth-secret mode 0600, got ${mode.toString(8)}`);
    });

    // 2. POST /api/auth/setup creates admin & sets session cookie; second /setup returns 409
    await step('POST /api/auth/setup creates admin, sets cookie, blocks second setup with 409', async () => {
      // Reject weak password
      const weak = await reqJson('/api/auth/setup', {
        method: 'POST',
        body: { username: 'admin', email: 'admin@modelscaper.local', displayName: 'Admin', password: 'short' }
      });
      assert.equal(weak.status, 400);

      const res = await reqJson('/api/auth/setup', {
        method: 'POST',
        body: {
          username: 'admin',
          email: 'admin@modelscaper.local',
          displayName: 'Studio Admin',
          password: 'AdminPassword!2026'
        }
      });
      assert.equal(res.status, 201);
      assert.equal(res.json.ok, true);
      assert.equal(res.json.user.username, 'admin');
      assert.equal(res.json.user.role, 'admin');
      assert.equal(res.json.user.password_hash, undefined);
      assert.equal(res.json.user.totp_secret_enc, undefined);
      adminUser = res.json.user;

      const parsedCookie = extractCookie(res.setCookie);
      assert.ok(parsedCookie && parsedCookie.value.length > 20, 'Expected ms_session cookie');
      assert.match(parsedCookie.rawHeader, /HttpOnly/i);
      assert.match(parsedCookie.rawHeader, /SameSite=Lax/i);
      // Plain HTTP on 127.0.0.1 must NOT set Secure so local dev works
      assert.doesNotMatch(parsedCookie.rawHeader, /;\s*Secure/i);
      adminCookie = parsedCookie.cookiePair;

      // Second setup must return 409
      const dup = await reqJson('/api/auth/setup', {
        method: 'POST',
        body: {
          username: 'admin2',
          email: 'admin2@modelscaper.local',
          displayName: 'Admin 2',
          password: 'AnotherPassword!2026'
        }
      });
      assert.equal(dup.status, 409);

      // Verify /api/auth/me now authenticates
      const me = await reqJson('/api/auth/me', { cookie: adminCookie });
      assert.equal(me.status, 200);
      assert.equal(me.json.authenticated, true);
      assert.equal(me.json.setupRequired, false);
      assert.equal(me.json.user.username, 'admin');
    });

    // 3. Login + Logout + wrong password rejection + password change
    await step('Login, logout, wrong password rejection, and password update', async () => {
      // Logout
      const out = await reqJson('/api/auth/logout', { method: 'POST', cookie: adminCookie });
      assert.equal(out.status, 200);
      assert.equal(out.json.ok, true);

      // Old cookie is now invalidated
      const meAfterLogout = await reqJson('/api/auth/me', { cookie: adminCookie });
      assert.equal(meAfterLogout.json.authenticated, false);

      // Wrong password rejected
      const badPass = await reqJson('/api/auth/login', {
        method: 'POST',
        body: { identifier: 'admin', password: 'WrongPassword!999' }
      });
      assert.equal(badPass.status, 401);

      // Unknown identifier rejected
      const unknownUser = await reqJson('/api/auth/login', {
        method: 'POST',
        body: { identifier: 'nobody@example.com', password: 'AdminPassword!2026' }
      });
      assert.equal(unknownUser.status, 401);

      // Login by email (case-insensitive) succeeds
      const loginRes = await reqJson('/api/auth/login', {
        method: 'POST',
        body: { identifier: 'ADMIN@MODELSCAPER.LOCAL', password: 'AdminPassword!2026' }
      });
      assert.equal(loginRes.status, 200);
      assert.equal(loginRes.json.ok, true);
      assert.equal(loginRes.json.user.username, 'admin');
      adminCookie = extractCookie(loginRes.setCookie).cookiePair;

      // Change password
      const chPass = await reqJson('/api/auth/password', {
        method: 'POST',
        cookie: adminCookie,
        body: { currentPassword: 'AdminPassword!2026', newPassword: 'AdminPassword!2027' }
      });
      assert.equal(chPass.status, 200);
      assert.equal(chPass.json.ok, true);

      // Verify password stored as scrypt hash
      const row = authService.db.getUserById(adminUser.id);
      assert.match(row.password_hash, /^scrypt\$/);
      assert.equal(verifyPassword('AdminPassword!2027', row.password_hash), true);
      assert.equal(verifyPassword('AdminPassword!2026', row.password_hash), false);
    });

    // 4. TOTP setup (SVG QR) -> verify with RFC 6238 code -> 10 recovery codes
    await step('TOTP setup generates SVG QR, verifies RFC 6238 code, returns 10 recovery codes', async () => {
      const setup = await reqJson('/api/auth/totp/setup', {
        method: 'POST',
        cookie: adminCookie
      });
      assert.equal(setup.status, 200);
      assert.match(setup.json.secret, /^[A-Z2-7]{32}$/);
      assert.match(setup.json.otpauthUrl, /^otpauth:\/\/totp\//);
      assert.ok(setup.json.qrSvg.includes('<svg'), 'Expected SVG QR markup');
      totpSecret = setup.json.secret;

      // Bad TOTP code rejected
      const badVerify = await reqJson('/api/auth/totp/verify', {
        method: 'POST',
        cookie: adminCookie,
        body: { code: '000000' }
      });
      assert.equal(badVerify.status, 400);

      // Valid RFC 6238 TOTP succeeds
      const validCode = computeTotp(totpSecret);
      const verify = await reqJson('/api/auth/totp/verify', {
        method: 'POST',
        cookie: adminCookie,
        body: { code: validCode }
      });
      assert.equal(verify.status, 200);
      assert.equal(verify.json.ok, true);
      assert.equal(Array.isArray(verify.json.recoveryCodes), true);
      assert.equal(verify.json.recoveryCodes.length, 10);
      for (const rc of verify.json.recoveryCodes) {
        assert.match(rc, /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}$/);
      }
      recoveryCodes = verify.json.recoveryCodes;

      // Ensure TOTP secret is AES-256-GCM encrypted at rest (not plaintext)
      const row = authService.db.getUserById(adminUser.id);
      assert.equal(row.totp_enabled, 1);
      assert.ok(row.totp_secret_enc.startsWith('v1:'));
      assert.equal(row.totp_secret_enc.includes(totpSecret), false);
    });

    // 5. Login with TOTP triggers mfaRequired -> verify with TOTP -> login again & verify with single-use recovery code -> reuse fails
    await step('MFA login with TOTP and single-use recovery codes (reuse rejected)', async () => {
      // Login triggers mfaRequired
      const login1 = await reqJson('/api/auth/login', {
        method: 'POST',
        body: { identifier: 'admin', password: 'AdminPassword!2027' }
      });
      assert.equal(login1.status, 200);
      assert.equal(login1.json.ok, true);
      assert.equal(login1.json.mfaRequired, true);
      assert.ok(login1.json.mfaToken);
      assert.ok(login1.json.userHint);

      // Wrong MFA code rejected
      const badMfa = await reqJson('/api/auth/login/mfa', {
        method: 'POST',
        body: { mfaToken: login1.json.mfaToken, code: '999999' }
      });
      assert.equal(badMfa.status, 401);

      // Valid TOTP code succeeds
      const mfaTotp = await reqJson('/api/auth/login/mfa', {
        method: 'POST',
        body: { mfaToken: login1.json.mfaToken, code: computeTotp(totpSecret) }
      });
      assert.equal(mfaTotp.status, 200);
      assert.equal(mfaTotp.json.ok, true);
      assert.equal(mfaTotp.json.usedRecoveryCode, false);
      assert.equal(mfaTotp.json.recoveryCodesRemaining, 10);
      adminCookie = extractCookie(mfaTotp.setCookie).cookiePair;

      // Login again -> verify with single-use recovery code
      const login2 = await reqJson('/api/auth/login', {
        method: 'POST',
        body: { identifier: 'admin', password: 'AdminPassword!2027' }
      });
      assert.equal(login2.json.mfaRequired, true);

      const usedCode = recoveryCodes[0];
      const mfaRec = await reqJson('/api/auth/login/mfa', {
        method: 'POST',
        body: { mfaToken: login2.json.mfaToken, code: usedCode }
      });
      assert.equal(mfaRec.status, 200);
      assert.equal(mfaRec.json.ok, true);
      assert.equal(mfaRec.json.usedRecoveryCode, true);
      assert.equal(mfaRec.json.recoveryCodesRemaining, 9);
      adminCookie = extractCookie(mfaRec.setCookie).cookiePair;

      // Login a third time -> reusing the SAME recovery code MUST fail!
      const login3 = await reqJson('/api/auth/login', {
        method: 'POST',
        body: { identifier: 'admin', password: 'AdminPassword!2027' }
      });
      assert.equal(login3.json.mfaRequired, true);

      const reuseRec = await reqJson('/api/auth/login/mfa', {
        method: 'POST',
        body: { mfaToken: login3.json.mfaToken, code: usedCode }
      });
      assert.equal(reuseRec.status, 401);
      assert.equal(reuseRec.json.error, 'INVALID_MFA_CODE');

      // Regenerate recovery codes with current TOTP
      const regen = await reqJson('/api/auth/recovery-codes/regenerate', {
        method: 'POST',
        cookie: adminCookie,
        body: { code: computeTotp(totpSecret) }
      });
      assert.equal(regen.status, 200);
      assert.equal(regen.json.recoveryCodes.length, 10);
      assert.notEqual(regen.json.recoveryCodes[0], recoveryCodes[0]);
    });

    // 6. Passkey registration options & login options generate valid WebAuthn challenges
    await step('Passkey registration options and login options generate valid WebAuthn challenges', async () => {
      const listEmpty = await reqJson('/api/auth/passkeys', { cookie: adminCookie });
      assert.equal(listEmpty.status, 200);
      assert.deepEqual(listEmpty.json.passkeys, []);

      const regOpts = await reqJson('/api/auth/passkeys/register/options', {
        method: 'POST',
        cookie: adminCookie,
        headers: { Origin: 'https://modelscaper.example.com' }
      });
      assert.equal(regOpts.status, 200);
      assert.ok(typeof regOpts.json.challenge === 'string' && regOpts.json.challenge.length >= 20);
      assert.equal(regOpts.json.rp.id, 'modelscaper.example.com');
      assert.equal(regOpts.json.user.name, 'admin');
      assert.equal(Array.isArray(regOpts.json.pubKeyCredParams), true);

      const loginOpts = await reqJson('/api/auth/passkeys/login/options', {
        method: 'POST',
        body: { identifier: 'admin' }
      });
      assert.equal(loginOpts.status, 200);
      assert.ok(typeof loginOpts.json.challengeId === 'string' && loginOpts.json.challengeId.length >= 20);
      assert.ok(typeof loginOpts.json.options.challenge === 'string' && loginOpts.json.options.challenge.length >= 20);
      assert.equal(loginOpts.json.options.rpId, '127.0.0.1');
    });

    // 7. Mint PAT -> authenticate & enforce scopes -> revoke PAT returns 401
    await step('Mint PAT, authenticate with Bearer header, enforce scopes, and revoke PAT', async () => {
      const created = await reqJson('/api/auth/tokens', {
        method: 'POST',
        cookie: adminCookie,
        body: { name: 'CI Read Only', scopes: ['studio:read', 'mcp:call'], expiresInDays: 30 }
      });
      assert.equal(created.status, 201);
      assert.equal(created.json.ok, true);
      assert.ok(created.json.rawToken.startsWith('ms_pat_'));
      assert.equal(created.json.token.tokenPrefix, created.json.rawToken.slice(0, 14));
      assert.equal(created.json.token.token_hash, undefined);

      const rawToken = created.json.rawToken;
      const tokenId = created.json.token.id;

      // Read endpoint allowed
      const readRes = await reqJson('/api/protected/read', { bearer: rawToken });
      assert.equal(readRes.status, 200);
      assert.equal(readRes.json.method, 'token');
      assert.equal(readRes.json.user, 'admin');

      // Write endpoint forbidden (scope missing on PAT)
      const writeRes = await reqJson('/api/protected/write', { method: 'POST', bearer: rawToken });
      assert.equal(writeRes.status, 403);
      assert.equal(writeRes.json.error, 'FORBIDDEN');
      assert.equal(writeRes.json.requiredScope, 'studio:write');

      // Admin endpoint forbidden (admin:users scope missing on PAT)
      const adminRes = await reqJson('/api/admin/users', { bearer: rawToken });
      assert.equal(adminRes.status, 403);

      // Scoped PAT cannot escalate privileges by minting a higher-scoped PAT or mutating account security
      const patMintAttempt = await reqJson('/api/auth/tokens', {
        method: 'POST',
        bearer: rawToken,
        body: { name: 'Escalated', scopes: ['admin:users'] }
      });
      assert.equal(patMintAttempt.status, 403);
      assert.equal(patMintAttempt.json.error, 'SESSION_REQUIRED');

      // List tokens shows lastUsedAt populated
      const listRes = await reqJson('/api/auth/tokens', { cookie: adminCookie });
      assert.equal(listRes.status, 200);
      assert.equal(listRes.headers.get('cache-control'), 'no-store');
      assert.equal(listRes.json.tokens.length, 1);
      assert.ok(listRes.json.tokens[0].lastUsedAt);

      // Revoke token
      const delRes = await reqJson(`/api/auth/tokens/${tokenId}`, {
        method: 'DELETE',
        cookie: adminCookie
      });
      assert.equal(delRes.status, 200);
      assert.equal(delRes.json.ok, true);

      // Revoked PAT now returns 401
      const afterRevoke = await reqJson('/api/protected/read', { bearer: rawToken });
      assert.equal(afterRevoke.status, 401);

      // Verify x-forwarded-proto: https sets Secure flag on session cookie
      const httpsLogout = await reqJson('/api/auth/logout', {
        method: 'POST',
        headers: { 'x-forwarded-proto': 'https', 'x-forwarded-host': 'modelscaper.example.com' }
      });
      const httpsCookie = extractCookie(httpsLogout.setCookie);
      assert.ok(httpsCookie);
      assert.match(httpsCookie.rawHeader, /;\s*Secure/i);
    });

    // 8. Admin RBAC, user management, last-admin guard, settings, and audit log
    await step('Admin user CRUD, viewer 403 enforcement, last-admin guard, settings, and audit log', async () => {
      // Admin creates viewer
      const createViewer = await reqJson('/api/admin/users', {
        method: 'POST',
        cookie: adminCookie,
        body: {
          username: 'viewer1',
          email: 'viewer1@modelscaper.local',
          displayName: 'Read Viewer',
          password: 'ViewerPassword!2026',
          role: 'viewer'
        }
      });
      assert.equal(createViewer.status, 201);
      viewerUser = createViewer.json.user;
      assert.equal(viewerUser.role, 'viewer');

      // Viewer logs in
      const vLogin = await reqJson('/api/auth/login', {
        method: 'POST',
        body: { identifier: 'viewer1', password: 'ViewerPassword!2026' }
      });
      assert.equal(vLogin.status, 200);
      viewerCookie = extractCookie(vLogin.setCookie).cookiePair;

      // Viewer gets 403 on /api/admin/users and on studio:write
      const vAdmin = await reqJson('/api/admin/users', { cookie: viewerCookie });
      assert.equal(vAdmin.status, 403);
      assert.equal(vAdmin.json.requiredRole, 'admin');

      const vWrite = await reqJson('/api/protected/write', { method: 'POST', cookie: viewerCookie });
      assert.equal(vWrite.status, 403);

      // Viewer cannot mint a PAT with studio:write scope
      const vBadPat = await reqJson('/api/auth/tokens', {
        method: 'POST',
        cookie: viewerCookie,
        body: { name: 'Escalation Attempt', scopes: ['studio:write'] }
      });
      assert.equal(vBadPat.status, 403);
      assert.equal(vBadPat.json.error, 'SCOPE_NOT_ALLOWED');

      // Guard prevents demoting, disabling, or deleting the last active admin
      const demoteAdmin = await reqJson(`/api/admin/users/${adminUser.id}`, {
        method: 'PATCH',
        cookie: adminCookie,
        body: { role: 'creator' }
      });
      assert.equal(demoteAdmin.status, 400);
      assert.equal(demoteAdmin.json.error, 'LAST_ADMIN_GUARD');

      const disableAdmin = await reqJson(`/api/admin/users/${adminUser.id}`, {
        method: 'PATCH',
        cookie: adminCookie,
        body: { status: 'disabled' }
      });
      assert.equal(disableAdmin.status, 400);
      assert.equal(disableAdmin.json.error, 'LAST_ADMIN_GUARD');

      const deleteSelf = await reqJson(`/api/admin/users/${adminUser.id}`, {
        method: 'DELETE',
        cookie: adminCookie
      });
      assert.equal(deleteSelf.status, 400);
      assert.equal(deleteSelf.json.error, 'CANNOT_DELETE_SELF');

      // Admin promotes viewer -> creator
      const promote = await reqJson(`/api/admin/users/${viewerUser.id}`, {
        method: 'PATCH',
        cookie: adminCookie,
        body: { role: 'creator', displayName: 'Promoted Creator' }
      });
      assert.equal(promote.status, 200);
      assert.equal(promote.json.user.role, 'creator');
      assert.equal(promote.json.user.displayName, 'Promoted Creator');

      // Promoted user can now call /api/protected/write
      const nowWrite = await reqJson('/api/protected/write', { method: 'POST', cookie: viewerCookie });
      assert.equal(nowWrite.status, 200);

      // Admin deletes viewer1
      const delViewer = await reqJson(`/api/admin/users/${viewerUser.id}`, {
        method: 'DELETE',
        cookie: adminCookie
      });
      assert.equal(delViewer.status, 200);
      assert.equal(delViewer.json.ok, true);

      // Settings GET & PATCH
      const getSettings = await reqJson('/api/admin/settings', { cookie: adminCookie });
      assert.equal(getSettings.status, 200);
      assert.equal(getSettings.json.settings.requireLogin, true);

      // Self-registration blocked when disabled
      const regBlocked = await reqJson('/api/auth/register', {
        method: 'POST',
        body: {
          username: 'selfreg',
          email: 'selfreg@modelscaper.local',
          password: 'SelfRegPassword!2026'
        }
      });
      assert.equal(regBlocked.status, 403);

      // Enable self-registration & disable requireLogin
      const patchSettings = await reqJson('/api/admin/settings', {
        method: 'PATCH',
        cookie: adminCookie,
        body: { allowSelfRegistration: true, requireLogin: false, studioTitle: 'ModelScaper Lab' }
      });
      assert.equal(patchSettings.status, 200);
      assert.equal(patchSettings.json.settings.allowSelfRegistration, true);
      assert.equal(patchSettings.json.settings.requireLogin, false);
      assert.equal(patchSettings.json.settings.studioTitle, 'ModelScaper Lab');

      // Anonymous read succeeds when requireLogin is false and >=1 user exists
      const anonRead = await reqJson('/api/protected/read');
      assert.equal(anonRead.status, 200);
      assert.equal(anonRead.json.method, 'anonymous');

      // Admin endpoints STILL require auth even when requireLogin is false
      const anonAdmin = await reqJson('/api/admin/users');
      assert.equal(anonAdmin.status, 401);

      // Self-registration now succeeds with defaultRole ('creator')
      const selfReg = await reqJson('/api/auth/register', {
        method: 'POST',
        body: {
          username: 'selfreg',
          email: 'selfreg@modelscaper.local',
          displayName: 'Self Registered',
          password: 'SelfRegPassword!2026'
        }
      });
      assert.equal(selfReg.status, 201);
      assert.equal(selfReg.json.user.role, 'creator');

      // Audit log records events newest-first
      const audit = await reqJson('/api/admin/audit?limit=50', { cookie: adminCookie });
      assert.equal(audit.status, 200);
      assert.equal(Array.isArray(audit.json.entries), true);
      assert.ok(audit.json.entries.length >= 10);
      const actions = new Set(audit.json.entries.map((e) => e.action));
      assert.ok(actions.has('auth.setup'));
      assert.ok(actions.has('auth.totp_enabled'));
      assert.ok(actions.has('auth.login_recovery_code'));
      assert.ok(actions.has('auth.token_created'));
      assert.ok(actions.has('auth.token_revoked'));
      assert.ok(actions.has('admin.user_created'));
      assert.ok(actions.has('admin.user_updated'));
      assert.ok(actions.has('admin.user_deleted'));
      assert.ok(actions.has('admin.settings_updated'));
      assert.ok(actions.has('auth.register'));
    });

    // 9. TOTP disable & optional env bootstrap check
    await step('TOTP disable and optional BOOTSTRAP_ADMIN_* env bootstrap verification', async () => {
      const disable = await reqJson('/api/auth/totp/disable', {
        method: 'POST',
        cookie: adminCookie,
        body: { password: 'AdminPassword!2027', code: computeTotp(totpSecret) }
      });
      assert.equal(disable.status, 200);
      assert.equal(disable.json.ok, true);
      assert.equal(authService.db.getUserById(adminUser.id).totp_enabled, 0);
      assert.equal(authService.db.countRemainingRecoveryCodes(adminUser.id), 0);

      // Verify optional env bootstrap on a fresh DB
      const bootstrapDbPath = path.join(tmpDir, 'bootstrap.db');
      process.env.BOOTSTRAP_ADMIN_EMAIL = 'boot@modelscaper.local';
      process.env.BOOTSTRAP_ADMIN_USERNAME = 'bootadmin';
      process.env.BOOTSTRAP_ADMIN_PASSWORD = 'BootstrapPassword!2026';
      const bootDb = createAuthDb({ dbPath: bootstrapDbPath });
      try {
        assert.equal(bootDb.countUsers(), 1);
        const u = bootDb.getUserByIdentifier('bootadmin');
        assert.ok(u);
        assert.equal(u.role, 'admin');
        assert.equal(u.email, 'boot@modelscaper.local');
        assert.equal(verifyPassword('BootstrapPassword!2026', u.password_hash), true);
      } finally {
        bootDb.close();
        delete process.env.BOOTSTRAP_ADMIN_EMAIL;
        delete process.env.BOOTSTRAP_ADMIN_USERNAME;
        delete process.env.BOOTSTRAP_ADMIN_PASSWORD;
      }
    });

    console.log(`\nAll ${passed} auth E2E test suites passed!`);
  } finally {
    if (savedBootstrapEmail !== undefined) process.env.BOOTSTRAP_ADMIN_EMAIL = savedBootstrapEmail;
    if (savedBootstrapPassword !== undefined) process.env.BOOTSTRAP_ADMIN_PASSWORD = savedBootstrapPassword;
    if (savedAuthSecret !== undefined) process.env.AUTH_SECRET = savedAuthSecret;

    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    if (authService) {
      authService.db.close();
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

runTests().catch((err) => {
  console.error('\n[FAIL] Auth E2E test failed:', err);
  process.exit(1);
});
