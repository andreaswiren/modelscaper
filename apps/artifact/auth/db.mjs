import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_REPO_ROOT = path.resolve(__dirname, '../../..');

export const ROLE_LEVELS = Object.freeze({
  viewer: 1,
  reviewer: 2,
  creator: 3,
  admin: 4
});

export const VALID_ROLES = Object.freeze(['viewer', 'reviewer', 'creator', 'admin']);
export const VALID_STATUSES = Object.freeze(['active', 'disabled']);
export const ALL_SCOPES = Object.freeze(['studio:read', 'mcp:call', 'studio:write', 'admin:users']);

export const ROLE_SCOPES = Object.freeze({
  viewer: Object.freeze(['studio:read', 'mcp:call']),
  reviewer: Object.freeze(['studio:read', 'mcp:call', 'studio:write']),
  creator: Object.freeze(['studio:read', 'mcp:call', 'studio:write']),
  admin: Object.freeze(['studio:read', 'mcp:call', 'studio:write', 'admin:users'])
});

const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEYLEN = 64;

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const RECOVERY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function allScopesForRole(role) {
  const scopes = ROLE_SCOPES[role];
  return scopes ? [...scopes] : [];
}

export function hasMinRole(user, minRole) {
  if (!user || typeof user.role !== 'string') return false;
  const userLevel = ROLE_LEVELS[user.role] || 0;
  const requiredLevel = ROLE_LEVELS[minRole] || 0;
  return requiredLevel > 0 && userLevel >= requiredLevel;
}

export function hasScope(authCtx, scope) {
  if (!scope) return true;
  if (!authCtx || !authCtx.authenticated || !authCtx.user) return false;
  const roleAllowed = allScopesForRole(authCtx.user.role);
  if (!roleAllowed.includes(scope)) return false;
  if (authCtx.method === 'token') {
    return Array.isArray(authCtx.scopes) && authCtx.scopes.includes(scope);
  }
  if (authCtx.method === 'session') {
    return true;
  }
  return false;
}

export function sha256Hex(value) {
  return crypto.createHash('sha256').update(String(value), 'utf8').digest('hex');
}

export function hashPassword(password) {
  if (typeof password !== 'string' || password.length < 8) {
    throw new Error('Password must be at least 8 characters long');
  }
  if (password.length > 1024) {
    throw new Error('Password exceeds maximum allowed length');
  }
  const salt = crypto.randomBytes(16);
  const derived = crypto.scryptSync(password, salt, SCRYPT_KEYLEN, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P
  });
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt.toString('hex')}$${derived.toString('hex')}`;
}

export function verifyPassword(password, stored) {
  if (typeof password !== 'string' || typeof stored !== 'string') return false;
  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const N = Number(parts[1]);
  const r = Number(parts[2]);
  const p = Number(parts[3]);
  const saltHex = parts[4];
  const hashHex = parts[5];
  if (!Number.isSafeInteger(N) || !Number.isSafeInteger(r) || !Number.isSafeInteger(p)) {
    return false;
  }
  if (!/^[0-9a-f]+$/i.test(saltHex) || !/^[0-9a-f]+$/i.test(hashHex)) {
    return false;
  }
  const salt = Buffer.from(saltHex, 'hex');
  const expected = Buffer.from(hashHex, 'hex');
  if (salt.length === 0 || expected.length === 0) return false;
  try {
    const derived = crypto.scryptSync(password, salt, expected.length, { N, r, p });
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function encryptSecretWithKey(plaintext, keyBuf) {
  if (!Buffer.isBuffer(keyBuf) || keyBuf.length !== 32) {
    throw new Error('Encryption key must be a 32-byte Buffer');
  }
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', keyBuf, iv);
  const encrypted = Buffer.concat([cipher.update(String(plaintext), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('base64url')}:${tag.toString('base64url')}:${encrypted.toString('base64url')}`;
}

export function decryptSecretWithKey(ciphertext, keyBuf) {
  if (!Buffer.isBuffer(keyBuf) || keyBuf.length !== 32) {
    throw new Error('Decryption key must be a 32-byte Buffer');
  }
  if (typeof ciphertext !== 'string') {
    throw new Error('Invalid encrypted payload');
  }
  const parts = ciphertext.split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') {
    throw new Error('Unsupported encrypted payload format');
  }
  const iv = Buffer.from(parts[1], 'base64url');
  const tag = Buffer.from(parts[2], 'base64url');
  const enc = Buffer.from(parts[3], 'base64url');
  if (iv.length !== 12 || tag.length !== 16) {
    throw new Error('Malformed AES-256-GCM parameters');
  }
  const decipher = crypto.createDecipheriv('aes-256-gcm', keyBuf, iv);
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([decipher.update(enc), decipher.final()]);
  return decrypted.toString('utf8');
}

export function base32Encode(buffer) {
  const bytes = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  let bits = 0;
  let value = 0;
  let output = '';
  for (let i = 0; i < bytes.length; i++) {
    value = (value << 8) | bytes[i];
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

export function base32Decode(str) {
  const cleaned = String(str || '')
    .toUpperCase()
    .replace(/[\s=-]+/g, '');
  let bits = 0;
  let value = 0;
  const out = [];
  for (let i = 0; i < cleaned.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(cleaned[i]);
    if (idx === -1) {
      throw new Error(`Invalid Base32 character at index ${i}`);
    }
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

export function generateTotpSecret() {
  return base32Encode(crypto.randomBytes(20));
}

export function computeTotp(base32Secret, timeStepOffset = 0, options = {}) {
  const period = options.period ?? 30;
  const digits = options.digits ?? 6;
  const nowMs = options.nowMs ?? Date.now();
  const key = base32Decode(base32Secret);
  const counter = BigInt(Math.floor(nowMs / 1000 / period) + timeStepOffset);
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeBigUInt64BE(counter < 0n ? 0n : counter);
  const hmac = crypto.createHmac('sha1', key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  const mod = 10 ** digits;
  return String(binary % mod).padStart(digits, '0');
}

export function verifyTotp(base32Secret, code, window = 1, options = {}) {
  const normalized = String(code || '').replace(/[\s-]+/g, '');
  const digits = options.digits ?? 6;
  if (!new RegExp(`^\\d{${digits}}$`).test(normalized)) {
    return false;
  }
  const providedBuf = Buffer.from(normalized, 'utf8');
  let matched = false;
  for (let offset = -window; offset <= window; offset++) {
    const expected = computeTotp(base32Secret, offset, options);
    const expectedBuf = Buffer.from(expected, 'utf8');
    if (expectedBuf.length === providedBuf.length && crypto.timingSafeEqual(expectedBuf, providedBuf)) {
      matched = true;
    }
  }
  return matched;
}

export function buildOtpauthUrl({ secret, accountName, issuer = 'ModelScaper' }) {
  const safeIssuer = String(issuer || 'ModelScaper').trim() || 'ModelScaper';
  const label = `${encodeURIComponent(safeIssuer)}:${encodeURIComponent(String(accountName || 'user'))}`;
  const params = new URLSearchParams({
    secret,
    issuer: safeIssuer,
    algorithm: 'SHA1',
    digits: '6',
    period: '30'
  });
  return `otpauth://totp/${label}?${params.toString()}`;
}

export function generateRecoveryCodes(count = 10) {
  const codes = [];
  for (let i = 0; i < count; i++) {
    const bytes = crypto.randomBytes(12);
    let raw = '';
    for (let j = 0; j < 12; j++) {
      raw += RECOVERY_ALPHABET[bytes[j] & 31];
    }
    codes.push(`${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`);
  }
  return codes;
}

export function normalizeRecoveryCode(code) {
  return String(code || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

export function hashRecoveryCode(code) {
  return sha256Hex(normalizeRecoveryCode(code));
}

export function sanitizeUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    username: row.username,
    email: row.email,
    displayName: row.display_name,
    role: row.role,
    status: row.status,
    totpEnabled: Boolean(row.totp_enabled),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    lastLoginAt: row.last_login_at || null
  };
}

function resolveDbPath({ dbPath, repoRoot } = {}) {
  if (dbPath) return dbPath;
  if (process.env.AUTH_DB_PATH) return process.env.AUTH_DB_PATH;
  if (fs.existsSync('/data')) return '/data/modelscaper.db';
  return path.join(repoRoot || DEFAULT_REPO_ROOT, '.data/modelscaper.db');
}

function loadOrCreateEncryptionKey(resolvedDbPath) {
  const envSecret = process.env.AUTH_SECRET;
  if (envSecret && envSecret.trim().length > 0) {
    return crypto.createHash('sha256').update(envSecret, 'utf8').digest();
  }
  if (resolvedDbPath === ':memory:') {
    return crypto.randomBytes(32);
  }
  const secretPath = path.join(path.dirname(resolvedDbPath), '.auth-secret');
  if (fs.existsSync(secretPath)) {
    const raw = fs.readFileSync(secretPath, 'utf8').trim();
    if (/^[0-9a-f]{64}$/i.test(raw)) {
      return Buffer.from(raw, 'hex');
    }
    return crypto.createHash('sha256').update(raw, 'utf8').digest();
  }
  const generatedHex = crypto.randomBytes(32).toString('hex');
  try {
    fs.writeFileSync(secretPath, `${generatedHex}\n`, { mode: 0o600, flag: 'wx' });
    fs.chmodSync(secretPath, 0o600);
    return Buffer.from(generatedHex, 'hex');
  } catch (err) {
    if (err && err.code === 'EEXIST') {
      const existing = fs.readFileSync(secretPath, 'utf8').trim();
      return /^[0-9a-f]{64}$/i.test(existing)
        ? Buffer.from(existing, 'hex')
        : crypto.createHash('sha256').update(existing, 'utf8').digest();
    }
    throw err;
  }
}

function initSchema(sqlite) {
  sqlite.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT NOT NULL UNIQUE COLLATE NOCASE,
      email TEXT NOT NULL UNIQUE COLLATE NOCASE,
      display_name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('admin','creator','reviewer','viewer')),
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','disabled')),
      totp_enabled INTEGER NOT NULL DEFAULT 0,
      totp_secret_enc TEXT,
      totp_pending_enc TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      last_login_at TEXT
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL UNIQUE,
      user_agent TEXT,
      ip TEXT,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS api_tokens (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      token_prefix TEXT NOT NULL,
      token_hash TEXT NOT NULL UNIQUE,
      scopes_json TEXT NOT NULL,
      expires_at TEXT,
      last_used_at TEXT,
      revoked_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS passkeys (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      credential_id TEXT NOT NULL UNIQUE,
      public_key TEXT NOT NULL,
      counter INTEGER NOT NULL DEFAULT 0,
      device_type TEXT,
      backed_up INTEGER NOT NULL DEFAULT 0,
      transports_json TEXT,
      device_name TEXT NOT NULL,
      created_at TEXT NOT NULL,
      last_used_at TEXT
    );

    CREATE TABLE IF NOT EXISTS recovery_codes (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      code_hash TEXT NOT NULL,
      used_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL,
      updated_by TEXT,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audit_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor_user_id TEXT,
      actor_username TEXT,
      action TEXT NOT NULL,
      target TEXT,
      detail TEXT,
      ip TEXT,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);
    CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions(expires_at);
    CREATE INDEX IF NOT EXISTS idx_api_tokens_user_id ON api_tokens(user_id);
    CREATE INDEX IF NOT EXISTS idx_passkeys_user_id ON passkeys(user_id);
    CREATE INDEX IF NOT EXISTS idx_recovery_codes_user_id ON recovery_codes(user_id);
    CREATE INDEX IF NOT EXISTS idx_audit_log_created_at ON audit_log(created_at);
  `);
}

export function createAuthDb({ dbPath, repoRoot } = {}) {
  const resolvedDbPath = resolveDbPath({ dbPath, repoRoot });
  if (resolvedDbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(resolvedDbPath), { recursive: true });
  }

  const sqlite = new DatabaseSync(resolvedDbPath);
  initSchema(sqlite);

  const encKey = loadOrCreateEncryptionKey(resolvedDbPath);
  const encryptSecret = (plaintext) => encryptSecretWithKey(plaintext, encKey);
  const decryptSecret = (ciphertext) => decryptSecretWithKey(ciphertext, encKey);

  const nowIso = () => new Date().toISOString();

  // Seed default app_settings if missing
  const defaultSettings = {
    requireLogin: process.env.REQUIRE_LOGIN === 'false' ? false : true,
    allowSelfRegistration: false,
    defaultRole: 'creator',
    sessionTtlHours: 168,
    studioTitle: 'ModelScaper'
  };

  const seedSettingStmt = sqlite.prepare(
    'INSERT OR IGNORE INTO app_settings (key, value_json, updated_by, updated_at) VALUES (?, ?, ?, ?)'
  );
  const seedTs = nowIso();
  for (const [key, value] of Object.entries(defaultSettings)) {
    seedSettingStmt.run(key, JSON.stringify(value), 'system', seedTs);
  }

  // Prepared statements
  const stmtCountUsers = sqlite.prepare('SELECT COUNT(*) AS count FROM users');
  const stmtCountActiveAdmins = sqlite.prepare(
    "SELECT COUNT(*) AS count FROM users WHERE role = 'admin' AND status = 'active'"
  );
  const stmtGetUserById = sqlite.prepare('SELECT * FROM users WHERE id = ?');
  const stmtGetUserByIdentifier = sqlite.prepare(
    'SELECT * FROM users WHERE username = ? COLLATE NOCASE OR email = ? COLLATE NOCASE LIMIT 1'
  );
  const stmtListUsers = sqlite.prepare('SELECT * FROM users ORDER BY created_at ASC');
  const stmtInsertUser = sqlite.prepare(`
    INSERT INTO users (
      id, username, email, display_name, password_hash, role, status,
      totp_enabled, totp_secret_enc, totp_pending_enc, created_at, updated_at, last_login_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, NULL, NULL, ?, ?, NULL)
  `);
  const stmtTouchLastLogin = sqlite.prepare('UPDATE users SET last_login_at = ?, updated_at = ? WHERE id = ?');
  const stmtDeleteUser = sqlite.prepare('DELETE FROM users WHERE id = ?');

  const stmtInsertSession = sqlite.prepare(`
    INSERT INTO sessions (id, user_id, token_hash, user_agent, ip, expires_at, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  const stmtFindSessionByHash = sqlite.prepare('SELECT * FROM sessions WHERE token_hash = ? LIMIT 1');
  const stmtDeleteSessionByHash = sqlite.prepare('DELETE FROM sessions WHERE token_hash = ?');
  const stmtDeleteSessionsByUser = sqlite.prepare('DELETE FROM sessions WHERE user_id = ?');
  const stmtDeleteOtherSessions = sqlite.prepare('DELETE FROM sessions WHERE user_id = ? AND id != ?');
  const stmtPruneExpiredSessions = sqlite.prepare('DELETE FROM sessions WHERE expires_at <= ?');

  const stmtInsertApiToken = sqlite.prepare(`
    INSERT INTO api_tokens (
      id, user_id, name, token_prefix, token_hash, scopes_json, expires_at, last_used_at, revoked_at, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?)
  `);
  const stmtFindApiTokenByHash = sqlite.prepare('SELECT * FROM api_tokens WHERE token_hash = ? LIMIT 1');
  const stmtTouchApiToken = sqlite.prepare('UPDATE api_tokens SET last_used_at = ? WHERE id = ?');
  const stmtListApiTokensByUser = sqlite.prepare(
    'SELECT * FROM api_tokens WHERE user_id = ? ORDER BY created_at DESC'
  );
  const stmtRevokeApiToken = sqlite.prepare(
    'UPDATE api_tokens SET revoked_at = ? WHERE id = ? AND user_id = ? AND revoked_at IS NULL'
  );

  const stmtListPasskeysByUser = sqlite.prepare(
    'SELECT * FROM passkeys WHERE user_id = ? ORDER BY created_at DESC'
  );
  const stmtGetPasskeyByCredId = sqlite.prepare('SELECT * FROM passkeys WHERE credential_id = ? LIMIT 1');
  const stmtInsertPasskey = sqlite.prepare(`
    INSERT INTO passkeys (
      id, user_id, credential_id, public_key, counter, device_type, backed_up,
      transports_json, device_name, created_at, last_used_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)
  `);
  const stmtUpdatePasskeyUsage = sqlite.prepare(`
    UPDATE passkeys SET counter = ?, device_type = COALESCE(?, device_type), backed_up = ?, last_used_at = ?
    WHERE id = ?
  `);
  const stmtDeletePasskey = sqlite.prepare('DELETE FROM passkeys WHERE id = ? AND user_id = ?');

  const stmtSetPendingTotp = sqlite.prepare(
    'UPDATE users SET totp_pending_enc = ?, updated_at = ? WHERE id = ?'
  );
  const stmtEnableTotp = sqlite.prepare(
    'UPDATE users SET totp_enabled = 1, totp_secret_enc = ?, totp_pending_enc = NULL, updated_at = ? WHERE id = ?'
  );
  const stmtDisableTotp = sqlite.prepare(
    'UPDATE users SET totp_enabled = 0, totp_secret_enc = NULL, totp_pending_enc = NULL, updated_at = ? WHERE id = ?'
  );

  const stmtDeleteRecoveryCodes = sqlite.prepare('DELETE FROM recovery_codes WHERE user_id = ?');
  const stmtInsertRecoveryCode = sqlite.prepare(
    'INSERT INTO recovery_codes (id, user_id, code_hash, used_at, created_at) VALUES (?, ?, ?, NULL, ?)'
  );
  const stmtListUnusedRecoveryCodes = sqlite.prepare(
    'SELECT id, code_hash FROM recovery_codes WHERE user_id = ? AND used_at IS NULL'
  );
  const stmtMarkRecoveryCodeUsed = sqlite.prepare(
    'UPDATE recovery_codes SET used_at = ? WHERE id = ? AND used_at IS NULL'
  );
  const stmtCountRemainingRecoveryCodes = sqlite.prepare(
    'SELECT COUNT(*) AS count FROM recovery_codes WHERE user_id = ? AND used_at IS NULL'
  );

  const stmtListSettings = sqlite.prepare('SELECT key, value_json FROM app_settings');
  const stmtUpsertSetting = sqlite.prepare(`
    INSERT INTO app_settings (key, value_json, updated_by, updated_at)
    VALUES (?, ?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET
      value_json = excluded.value_json,
      updated_by = excluded.updated_by,
      updated_at = excluded.updated_at
  `);

  const stmtInsertAudit = sqlite.prepare(`
    INSERT INTO audit_log (actor_user_id, actor_username, action, target, detail, ip, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);
  const stmtListAudit = sqlite.prepare('SELECT * FROM audit_log ORDER BY id DESC LIMIT ?');

  function countUsers() {
    return Number(stmtCountUsers.get().count || 0);
  }

  function countActiveAdmins() {
    return Number(stmtCountActiveAdmins.get().count || 0);
  }

  function getUserById(id) {
    return stmtGetUserById.get(id) || null;
  }

  function getUserByIdentifier(identifier) {
    const trimmed = String(identifier || '').trim();
    if (!trimmed) return null;
    return stmtGetUserByIdentifier.get(trimmed, trimmed) || null;
  }

  function listUsers() {
    return stmtListUsers.all().map(sanitizeUser);
  }

  function createUser({ username, email, displayName, password, role = 'creator', status = 'active' }) {
    if (!VALID_ROLES.includes(role)) {
      throw new Error(`Invalid role: ${role}`);
    }
    if (!VALID_STATUSES.includes(status)) {
      throw new Error(`Invalid status: ${status}`);
    }
    const id = crypto.randomUUID();
    const ts = nowIso();
    const passwordHash = hashPassword(password);
    const cleanUsername = String(username).trim();
    const cleanEmail = String(email).trim().toLowerCase();
    const cleanDisplayName = String(displayName || cleanUsername).trim();

    stmtInsertUser.run(id, cleanUsername, cleanEmail, cleanDisplayName, passwordHash, role, status, ts, ts);
    return getUserById(id);
  }

  function updateUser(id, patch) {
    const existing = getUserById(id);
    if (!existing) return null;

    const sets = [];
    const params = [];

    if (patch.role !== undefined) {
      if (!VALID_ROLES.includes(patch.role)) throw new Error(`Invalid role: ${patch.role}`);
      sets.push('role = ?');
      params.push(patch.role);
    }
    if (patch.status !== undefined) {
      if (!VALID_STATUSES.includes(patch.status)) throw new Error(`Invalid status: ${patch.status}`);
      sets.push('status = ?');
      params.push(patch.status);
    }
    if (patch.displayName !== undefined) {
      const clean = String(patch.displayName).trim();
      if (!clean) throw new Error('Display name cannot be empty');
      sets.push('display_name = ?');
      params.push(clean);
    }
    if (patch.password !== undefined) {
      sets.push('password_hash = ?');
      params.push(hashPassword(patch.password));
    }

    if (sets.length > 0) {
      sets.push('updated_at = ?');
      params.push(nowIso());
      params.push(id);
      sqlite.prepare(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`).run(...params);
    }

    if (patch.resetTotp === true) {
      disableTotp(id);
    }

    if (patch.status === 'disabled') {
      stmtDeleteSessionsByUser.run(id);
    }

    return getUserById(id);
  }

  function deleteUser(id) {
    const res = stmtDeleteUser.run(id);
    return Number(res.changes || 0) > 0;
  }

  function touchLastLogin(id) {
    const ts = nowIso();
    stmtTouchLastLogin.run(ts, ts, id);
  }

  function createSession({ userId, userAgent = '', ip = '', ttlHours = 168 }) {
    const hours = Math.max(1, Math.min(8760, Number(ttlHours) || 168));
    const maxAgeSeconds = Math.round(hours * 3600);
    const id = crypto.randomUUID();
    const rawToken = crypto.randomBytes(32).toString('base64url');
    const tokenHash = sha256Hex(rawToken);
    const createdAt = nowIso();
    const expiresAt = new Date(Date.now() + maxAgeSeconds * 1000).toISOString();

    stmtPruneExpiredSessions.run(createdAt);
    stmtInsertSession.run(
      id,
      userId,
      tokenHash,
      String(userAgent || '').slice(0, 512),
      String(ip || '').slice(0, 128),
      expiresAt,
      createdAt
    );

    return {
      session: { id, userId, expiresAt, createdAt },
      rawToken,
      expiresAt,
      maxAgeSeconds
    };
  }

  function findValidSessionByRawToken(rawToken) {
    if (typeof rawToken !== 'string' || rawToken.length < 16) return null;
    const tokenHash = sha256Hex(rawToken);
    const session = stmtFindSessionByHash.get(tokenHash);
    if (!session) return null;
    if (session.expires_at <= nowIso()) {
      stmtDeleteSessionByHash.run(tokenHash);
      return null;
    }
    const user = getUserById(session.user_id);
    if (!user || user.status !== 'active') return null;
    return { session, user };
  }

  function deleteSessionByRawToken(rawToken) {
    if (typeof rawToken !== 'string' || !rawToken) return false;
    const res = stmtDeleteSessionByHash.run(sha256Hex(rawToken));
    return Number(res.changes || 0) > 0;
  }

  function deleteSessionsForUser(userId, exceptSessionId = null) {
    if (exceptSessionId) {
      stmtDeleteOtherSessions.run(userId, exceptSessionId);
    } else {
      stmtDeleteSessionsByUser.run(userId);
    }
  }

  function formatApiToken(row) {
    let scopes = [];
    try {
      const parsed = JSON.parse(row.scopes_json);
      if (Array.isArray(parsed)) scopes = parsed;
    } catch {
      scopes = [];
    }
    return {
      id: row.id,
      name: row.name,
      tokenPrefix: row.token_prefix,
      scopes,
      expiresAt: row.expires_at || null,
      lastUsedAt: row.last_used_at || null,
      revokedAt: row.revoked_at || null,
      createdAt: row.created_at
    };
  }

  function createApiToken({ userId, name, scopes, expiresInDays = null }) {
    const id = crypto.randomUUID();
    const rawToken = `ms_pat_${crypto.randomBytes(24).toString('base64url')}`;
    const tokenPrefix = rawToken.slice(0, 14);
    const tokenHash = sha256Hex(rawToken);
    const createdAt = nowIso();
    let expiresAt = null;
    if (expiresInDays !== null && expiresInDays !== undefined && expiresInDays !== '') {
      const days = Number(expiresInDays);
      if (!Number.isFinite(days) || days <= 0 || days > 3650) {
        throw new Error('expiresInDays must be between 1 and 3650');
      }
      expiresAt = new Date(Date.now() + days * 86400 * 1000).toISOString();
    }

    stmtInsertApiToken.run(
      id,
      userId,
      String(name).trim(),
      tokenPrefix,
      tokenHash,
      JSON.stringify(scopes),
      expiresAt,
      createdAt
    );

    const row = stmtFindApiTokenByHash.get(tokenHash);
    return { token: formatApiToken(row), rawToken };
  }

  function findValidApiTokenByRawToken(rawToken) {
    if (typeof rawToken !== 'string' || !rawToken.startsWith('ms_pat_')) return null;
    const tokenHash = sha256Hex(rawToken);
    const row = stmtFindApiTokenByHash.get(tokenHash);
    if (!row) return null;
    if (row.revoked_at) return null;
    const now = nowIso();
    if (row.expires_at && row.expires_at <= now) return null;
    const user = getUserById(row.user_id);
    if (!user || user.status !== 'active') return null;
    stmtTouchApiToken.run(now, row.id);
    let scopes = [];
    try {
      const parsed = JSON.parse(row.scopes_json);
      if (Array.isArray(parsed)) scopes = parsed;
    } catch {
      scopes = [];
    }
    return { token: formatApiToken({ ...row, last_used_at: now }), user, scopes };
  }

  function listApiTokensForUser(userId) {
    return stmtListApiTokensByUser.all(userId).map(formatApiToken);
  }

  function revokeApiToken(userId, tokenId) {
    const res = stmtRevokeApiToken.run(nowIso(), tokenId, userId);
    return Number(res.changes || 0) > 0;
  }

  function formatPasskey(row) {
    let transports = [];
    try {
      const parsed = JSON.parse(row.transports_json || '[]');
      if (Array.isArray(parsed)) transports = parsed;
    } catch {
      transports = [];
    }
    return {
      id: row.id,
      credentialId: row.credential_id,
      deviceName: row.device_name,
      deviceType: row.device_type || null,
      backedUp: Boolean(row.backed_up),
      transports,
      createdAt: row.created_at,
      lastUsedAt: row.last_used_at || null
    };
  }

  function listPasskeysForUser(userId) {
    return stmtListPasskeysByUser.all(userId).map(formatPasskey);
  }

  function getPasskeyByCredentialId(credentialId) {
    return stmtGetPasskeyByCredId.get(credentialId) || null;
  }

  function createPasskey({
    userId,
    credentialId,
    publicKey,
    counter = 0,
    deviceType = null,
    backedUp = false,
    transports = [],
    deviceName = 'Passkey'
  }) {
    const id = crypto.randomUUID();
    const createdAt = nowIso();
    stmtInsertPasskey.run(
      id,
      userId,
      credentialId,
      publicKey,
      Number(counter || 0),
      deviceType || null,
      backedUp ? 1 : 0,
      JSON.stringify(Array.isArray(transports) ? transports : []),
      String(deviceName || 'Passkey').trim().slice(0, 80) || 'Passkey',
      createdAt
    );
    const row = stmtGetPasskeyByCredId.get(credentialId);
    return formatPasskey(row);
  }

  function updatePasskeyUsage(id, { counter, deviceType = null, backedUp = false }) {
    stmtUpdatePasskeyUsage.run(Number(counter || 0), deviceType, backedUp ? 1 : 0, nowIso(), id);
  }

  function deletePasskey(userId, passkeyId) {
    const res = stmtDeletePasskey.run(passkeyId, userId);
    return Number(res.changes || 0) > 0;
  }

  function setPendingTotp(userId, base32Secret) {
    const enc = encryptSecret(base32Secret);
    stmtSetPendingTotp.run(enc, nowIso(), userId);
  }

  function getPendingTotp(userId) {
    const user = getUserById(userId);
    if (!user || !user.totp_pending_enc) return null;
    return decryptSecret(user.totp_pending_enc);
  }

  function enableTotp(userId, base32Secret) {
    const enc = encryptSecret(base32Secret);
    stmtEnableTotp.run(enc, nowIso(), userId);
  }

  function getTotpSecret(userId) {
    const user = getUserById(userId);
    if (!user || !user.totp_enabled || !user.totp_secret_enc) return null;
    return decryptSecret(user.totp_secret_enc);
  }

  function disableTotp(userId) {
    sqlite.exec('BEGIN');
    try {
      stmtDisableTotp.run(nowIso(), userId);
      stmtDeleteRecoveryCodes.run(userId);
      sqlite.exec('COMMIT');
    } catch (err) {
      sqlite.exec('ROLLBACK');
      throw err;
    }
  }

  function replaceRecoveryCodes(userId, rawCodes) {
    const ts = nowIso();
    sqlite.exec('BEGIN');
    try {
      stmtDeleteRecoveryCodes.run(userId);
      for (const code of rawCodes) {
        stmtInsertRecoveryCode.run(crypto.randomUUID(), userId, hashRecoveryCode(code), ts);
      }
      sqlite.exec('COMMIT');
    } catch (err) {
      sqlite.exec('ROLLBACK');
      throw err;
    }
  }

  function countRemainingRecoveryCodes(userId) {
    return Number(stmtCountRemainingRecoveryCodes.get(userId).count || 0);
  }

  function consumeRecoveryCode(userId, rawCode) {
    const normalized = normalizeRecoveryCode(rawCode);
    if (normalized.length < 8) {
      return { consumed: false, remaining: countRemainingRecoveryCodes(userId) };
    }
    const candidateHash = Buffer.from(sha256Hex(normalized), 'hex');
    const unusedRows = stmtListUnusedRecoveryCodes.all(userId);
    let matchedId = null;
    for (const row of unusedRows) {
      const storedHash = Buffer.from(row.code_hash, 'hex');
      if (storedHash.length === candidateHash.length && crypto.timingSafeEqual(storedHash, candidateHash)) {
        matchedId = row.id;
      }
    }
    if (!matchedId) {
      return { consumed: false, remaining: unusedRows.length };
    }
    const res = stmtMarkRecoveryCodeUsed.run(nowIso(), matchedId);
    const consumed = Number(res.changes || 0) > 0;
    return { consumed, remaining: countRemainingRecoveryCodes(userId) };
  }

  function getSettings() {
    const rows = stmtListSettings.all();
    const out = { ...defaultSettings };
    for (const row of rows) {
      try {
        out[row.key] = JSON.parse(row.value_json);
      } catch {
        // Keep default if malformed
      }
    }
    return out;
  }

  function updateSettings(patch, actorUsername = 'system') {
    const ts = nowIso();
    const allowedKeys = ['requireLogin', 'allowSelfRegistration', 'defaultRole', 'sessionTtlHours', 'studioTitle'];
    sqlite.exec('BEGIN');
    try {
      for (const key of allowedKeys) {
        if (patch[key] !== undefined) {
          stmtUpsertSetting.run(key, JSON.stringify(patch[key]), actorUsername, ts);
        }
      }
      sqlite.exec('COMMIT');
    } catch (err) {
      sqlite.exec('ROLLBACK');
      throw err;
    }
    return getSettings();
  }

  function logAudit({ actorUserId = null, actorUsername = null, action, target = null, detail = null, ip = null }) {
    const detailStr =
      detail === null || detail === undefined
        ? null
        : typeof detail === 'string'
          ? detail
          : JSON.stringify(detail);
    stmtInsertAudit.run(actorUserId, actorUsername, String(action), target, detailStr, ip, nowIso());
  }

  function listAuditLog(limit = 100) {
    const safeLimit = Math.max(1, Math.min(200, Math.floor(Number(limit) || 100)));
    return stmtListAudit.all(safeLimit).map((row) => ({
      id: row.id,
      actorUserId: row.actor_user_id,
      actorUsername: row.actor_username,
      action: row.action,
      target: row.target,
      detail: row.detail,
      ip: row.ip,
      createdAt: row.created_at
    }));
  }

  // Optional env bootstrap ONLY when users count === 0 AND explicit env credentials are provided
  if (
    countUsers() === 0 &&
    process.env.BOOTSTRAP_ADMIN_EMAIL &&
    process.env.BOOTSTRAP_ADMIN_PASSWORD &&
    process.env.BOOTSTRAP_ADMIN_PASSWORD.length >= 8
  ) {
    const username = (process.env.BOOTSTRAP_ADMIN_USERNAME || 'admin').trim();
    const email = process.env.BOOTSTRAP_ADMIN_EMAIL.trim().toLowerCase();
    const displayName = (process.env.BOOTSTRAP_ADMIN_DISPLAY_NAME || username).trim();
    const admin = createUser({
      username,
      email,
      displayName,
      password: process.env.BOOTSTRAP_ADMIN_PASSWORD,
      role: 'admin',
      status: 'active'
    });
    logAudit({
      actorUserId: admin.id,
      actorUsername: admin.username,
      action: 'auth.bootstrap_admin',
      target: admin.id,
      detail: 'Initial administrator created from environment variables'
    });
  }

  function getEncryptedStudioConfig(key) {
    const row = sqlite.prepare('SELECT value_json FROM app_settings WHERE key = ?').get(`vault_cfg:${key}`);
    if (!row?.value_json) return null;
    try {
      const parsed = JSON.parse(row.value_json);
      if (parsed && typeof parsed.enc === 'string') {
        const plain = decryptSecret(parsed.enc);
        return JSON.parse(plain);
      }
    } catch {
      return null;
    }
    return null;
  }

  function setEncryptedStudioConfig(key, valueObj, updatedBy = null) {
    const enc = encryptSecret(JSON.stringify(valueObj));
    const ts = nowIso();
    sqlite
      .prepare(
        `INSERT INTO app_settings (key, value_json, updated_by, updated_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_by = excluded.updated_by, updated_at = excluded.updated_at`
      )
      .run(`vault_cfg:${key}`, JSON.stringify({ enc }), updatedBy, ts);
    return valueObj;
  }

  return {
    sqlite,
    dbPath: resolvedDbPath,
    close: () => sqlite.close(),
    encryptSecret,
    decryptSecret,
    countUsers,
    countActiveAdmins,
    getUserById,
    getUserByIdentifier,
    listUsers,
    createUser,
    updateUser,
    deleteUser,
    touchLastLogin,
    createSession,
    findValidSessionByRawToken,
    deleteSessionByRawToken,
    deleteSessionsForUser,
    createApiToken,
    findValidApiTokenByRawToken,
    listApiTokensForUser,
    revokeApiToken,
    listPasskeysForUser,
    getPasskeyByCredentialId,
    createPasskey,
    updatePasskeyUsage,
    deletePasskey,
    setPendingTotp,
    getPendingTotp,
    enableTotp,
    getTotpSecret,
    disableTotp,
    replaceRecoveryCodes,
    countRemainingRecoveryCodes,
    consumeRecoveryCode,
    getSettings,
    updateSettings,
    getEncryptedStudioConfig,
    setEncryptedStudioConfig,
    logAudit,
    listAuditLog
  };
}
