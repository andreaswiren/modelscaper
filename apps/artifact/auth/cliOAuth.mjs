import { execFile, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export const OAUTH_CLI_PROVIDERS = Object.freeze([
  'claude_code_cli',
  'codex_cli',
  'github_copilot',
  'antigravity_cli'
]);

const AUTO_REFRESH_INTERVAL_MS = 10 * 60 * 1000; // every 10 minutes
const EXPIRING_SOON_SEC = 20 * 60; // refresh 20 minutes before expiry
const FLOW_TTL_MS = 15 * 60 * 1000;

const activeFlows = new Map();
const refreshLocks = new Map();
let refreshTimer = null;

function defaultDataRoot() {
  if (process.env.CLI_OAUTH_DATA_DIR) return path.resolve(process.env.CLI_OAUTH_DATA_DIR);
  if (process.env.AUTH_DB_PATH) return path.join(path.dirname(path.resolve(process.env.AUTH_DB_PATH)), 'cli');
  if (fs.existsSync('/data')) return '/data/cli';
  return path.join(os.homedir(), '.modelscaper-cli');
}

export function getCliProviderDirs() {
  const root = defaultDataRoot();
  const claudeDir = process.env.CLAUDE_CONFIG_DIR || path.join(root, 'claude');
  const codexDir = process.env.CODEX_HOME || path.join(root, 'codex');
  const copilotDir = process.env.COPILOT_HOME || path.join(root, 'copilot');
  const agyDir = process.env.AGY_HOME || path.join(root, 'agy');
  const vaultDir = path.join(root, 'oauth-vault');
  return { root, claudeDir, codexDir, copilotDir, agyDir, vaultDir };
}

function ensureSecureDir(dirPath) {
  fs.mkdirSync(dirPath, { recursive: true, mode: 0o700 });
  try {
    fs.chmodSync(dirPath, 0o700);
  } catch {
    // ignore on platforms without chmod support
  }
}

function writeAtomicSecureFile(filePath, content) {
  ensureSecureDir(path.dirname(filePath));
  const tmp = `${filePath}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, content, { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmp, filePath);
  try {
    fs.chmodSync(filePath, 0o600);
  } catch {
    // ignore
  }
}

function getVaultKey() {
  const { vaultDir } = getCliProviderDirs();
  ensureSecureDir(vaultDir);
  if (process.env.AUTH_SECRET && process.env.AUTH_SECRET.trim().length >= 16) {
    return crypto.createHash('sha256').update(`modelscaper-cli-oauth:${process.env.AUTH_SECRET.trim()}`).digest();
  }
  const keyFile = path.join(vaultDir, '.vault.key');
  if (fs.existsSync(keyFile)) {
    const raw = fs.readFileSync(keyFile, 'utf8').trim();
    if (raw.length >= 32) {
      return crypto.createHash('sha256').update(raw).digest();
    }
  }
  const generated = crypto.randomBytes(32).toString('hex');
  writeAtomicSecureFile(keyFile, `${generated}\n`);
  return crypto.createHash('sha256').update(generated).digest();
}

function encryptText(plaintext) {
  const key = getVaultKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(String(plaintext), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('hex')}:${tag.toString('hex')}:${enc.toString('hex')}`;
}

function decryptText(blob) {
  if (!blob || typeof blob !== 'string' || !blob.startsWith('v1:')) return '';
  const parts = blob.split(':');
  if (parts.length !== 4) return '';
  try {
    const key = getVaultKey();
    const iv = Buffer.from(parts[1], 'hex');
    const tag = Buffer.from(parts[2], 'hex');
    const data = Buffer.from(parts[3], 'hex');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
  } catch {
    return '';
  }
}

function getVaultStatePath() {
  const { vaultDir } = getCliProviderDirs();
  ensureSecureDir(vaultDir);
  return path.join(vaultDir, 'oauth-state.json');
}

function loadVaultState() {
  const statePath = getVaultStatePath();
  if (!fs.existsSync(statePath)) return { providers: {} };
  try {
    const parsed = JSON.parse(fs.readFileSync(statePath, 'utf8'));
    if (parsed && typeof parsed === 'object' && parsed.providers && typeof parsed.providers === 'object') {
      return parsed;
    }
  } catch {
    // corrupted vault state -> reset cleanly
  }
  return { providers: {} };
}

function saveVaultState(state) {
  writeAtomicSecureFile(getVaultStatePath(), `${JSON.stringify(state, null, 2)}\n`);
}

function updateVaultProvider(providerId, patch) {
  const state = loadVaultState();
  const prev = state.providers[providerId] || { autoRefreshEnabled: true };
  state.providers[providerId] = { ...prev, ...patch, updatedAt: new Date().toISOString() };
  saveVaultState(state);
  return state.providers[providerId];
}

function getVaultProvider(providerId) {
  const state = loadVaultState();
  return state.providers[providerId] || { autoRefreshEnabled: true };
}

function decodeJwtPayload(token) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length < 2) return null;
  try {
    const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = b64.padEnd(b64.length + ((4 - (b64.length % 4)) % 4), '=');
    return JSON.parse(Buffer.from(padded, 'base64').toString('utf8'));
  } catch {
    return null;
  }
}

function scrubSecrets(text) {
  return String(text || '')
    .replace(/\b(sk-ant-[A-Za-z0-9_-]{8,}|sk-[A-Za-z0-9_-]{16,}|gho_[A-Za-z0-9_]{8,}|ghp_[A-Za-z0-9_]{8,}|github_pat_[A-Za-z0-9_]{8,})\b/g, '[REDACTED]')
    .replace(/\beyJ[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{12,}\b/g, '[JWT_REDACTED]');
}

function resolveCliBinSync(name) {
  const pathEntries = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
  const home = os.homedir();
  const extraDirs = [
    path.join(home, '.local', 'bin'),
    path.join(home, '.npm-global', 'bin'),
    '/opt/antigravity/bin',
    '/usr/local/bin',
    '/usr/bin'
  ];
  for (const dir of [...pathEntries, ...extraDirs]) {
    const full = path.join(dir, name);
    try {
      fs.accessSync(full, fs.constants.X_OK);
      if (fs.statSync(full).isFile()) return full;
    } catch {
      // continue
    }
  }
  return null;
}

function ensureCodexFileStoreConfig(codexDir) {
  try {
    ensureSecureDir(codexDir);
    const cfgPath = path.join(codexDir, 'config.toml');
    if (!fs.existsSync(cfgPath)) {
      writeAtomicSecureFile(cfgPath, 'cli_auth_credentials_store = "file"\n');
      return;
    }
    const existing = fs.readFileSync(cfgPath, 'utf8');
    if (!/cli_auth_credentials_store\s*=/.test(existing)) {
      writeAtomicSecureFile(cfgPath, `${existing.trimEnd()}\ncli_auth_credentials_store = "file"\n`);
    }
  } catch {
    // non-fatal if directory is read-only
  }
}

export function buildCliChildEnv(providerId, explicitApiKey = '') {
  const dirs = getCliProviderDirs();
  ensureSecureDir(dirs.claudeDir);
  ensureSecureDir(dirs.codexDir);
  ensureSecureDir(dirs.copilotDir);
  ensureSecureDir(dirs.agyDir);
  if (providerId === 'codex_cli') {
    ensureCodexFileStoreConfig(dirs.codexDir);
  }

  const env = {
    ...process.env,
    CLAUDE_CONFIG_DIR: dirs.claudeDir,
    CODEX_HOME: dirs.codexDir,
    COPILOT_HOME: dirs.copilotDir,
    AGY_HOME: dirs.agyDir,
    COPILOT_AUTO_UPDATE: 'false'
  };

  if (providerId === 'antigravity_cli') {
    const agyConfig = path.join(dirs.agyDir, '.config');
    const agyData = path.join(dirs.agyDir, '.local', 'share');
    const agyState = path.join(dirs.agyDir, '.local', 'state');
    ensureSecureDir(agyConfig);
    ensureSecureDir(agyData);
    ensureSecureDir(agyState);
    env.HOME = dirs.agyDir;
    env.XDG_CONFIG_HOME = agyConfig;
    env.XDG_DATA_HOME = agyData;
    env.XDG_STATE_HOME = agyState;
  }

  const storedToken = getDecryptedCliOAuthToken(providerId);
  const token = String(explicitApiKey || '').trim() || storedToken;

  if (providerId === 'claude_code_cli' && token) {
    if (token.startsWith('sk-ant-oat') || token.startsWith('oauth_')) {
      env.CLAUDE_CODE_OAUTH_TOKEN = token;
    } else if (token.startsWith('sk-ant-api')) {
      env.ANTHROPIC_API_KEY = token;
    } else {
      env.CLAUDE_CODE_OAUTH_TOKEN = token;
    }
  } else if (providerId === 'codex_cli' && token) {
    env.OPENAI_API_KEY = token;
  } else if (providerId === 'github_copilot' && token) {
    env.COPILOT_GITHUB_TOKEN = token;
    env.GH_TOKEN = token;
    env.GITHUB_TOKEN = token;
  } else if (providerId === 'antigravity_cli' && token) {
    env.GEMINI_API_KEY = token;
  }

  return env;
}

export function getDecryptedCliOAuthToken(providerId) {
  const entry = getVaultProvider(providerId);
  if (!entry?.encryptedToken) return '';
  return decryptText(entry.encryptedToken);
}

function readClaudeCredsFile() {
  const { claudeDir } = getCliProviderDirs();
  const candidates = [
    path.join(claudeDir, '.credentials.json'),
    path.join(os.homedir(), '.claude', '.credentials.json')
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) {
      try {
        return { filePath: p, data: JSON.parse(fs.readFileSync(p, 'utf8')) };
      } catch {
        // continue
      }
    }
  }
  return null;
}

function readCodexAuthFile() {
  const { codexDir } = getCliProviderDirs();
  const candidates = [
    path.join(codexDir, 'auth.json'),
    path.join(os.homedir(), '.codex', 'auth.json')
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) {
      try {
        return { filePath: p, data: JSON.parse(fs.readFileSync(p, 'utf8')) };
      } catch {
        // continue
      }
    }
  }
  return null;
}

function hasCopilotDiskSession() {
  const { copilotDir } = getCliProviderDirs();
  const candidates = [
    path.join(copilotDir, 'config.json'),
    path.join(copilotDir, 'hosts.json'),
    path.join(copilotDir, 'apps.json'),
    path.join(os.homedir(), '.copilot', 'config.json'),
    path.join(os.homedir(), '.config', 'github-copilot', 'apps.json'),
    path.join(os.homedir(), '.config', 'gh', 'hosts.yml')
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) {
      try {
        const content = fs.readFileSync(p, 'utf8');
        if (content.trim().length > 10) return true;
      } catch {
        // ignore
      }
    }
  }
  return false;
}

function computeHealth(authenticated, expiresAtMs) {
  if (!authenticated) return { health: 'not_connected', expiresAt: null, expiresInSec: null };
  if (!expiresAtMs || !Number.isFinite(expiresAtMs)) {
    return { health: 'healthy', expiresAt: null, expiresInSec: null };
  }
  const expiresInSec = Math.round((expiresAtMs - Date.now()) / 1000);
  const expiresAt = new Date(expiresAtMs).toISOString();
  if (expiresInSec <= 0) return { health: 'expired', expiresAt, expiresInSec };
  if (expiresInSec <= EXPIRING_SOON_SEC) return { health: 'expiring_soon', expiresAt, expiresInSec };
  return { health: 'healthy', expiresAt, expiresInSec };
}

export async function inspectSingleCliOAuthStatus(providerId) {
  const vault = getVaultProvider(providerId);
  const hasVaultToken = Boolean(vault?.encryptedToken && decryptText(vault.encryptedToken));
  const autoRefreshEnabled = vault?.autoRefreshEnabled !== false;

  let authenticated = false;
  let authMethod = 'none';
  let hasRefreshToken = false;
  let expiresAtMs = vault?.expiresAt ? Date.parse(vault.expiresAt) : null;
  let accountLabel = vault?.accountLabel || null;

  if (providerId === 'claude_code_cli') {
    const creds = readClaudeCredsFile();
    const oauth = creds?.data?.claudeAiOauth;
    if (oauth?.accessToken) {
      authenticated = true;
      authMethod = 'oauth_cli';
      hasRefreshToken = Boolean(oauth.refreshToken);
      if (oauth.expiresAt) {
        expiresAtMs = Number(oauth.expiresAt) > 1e12 ? Number(oauth.expiresAt) : Number(oauth.expiresAt) * 1000;
      }
      accountLabel = oauth.subscriptionType || accountLabel || 'Claude OAuth Session';
    } else if (hasVaultToken) {
      authenticated = true;
      authMethod = 'oauth_token';
      accountLabel = accountLabel || 'Saved Claude OAuth / Setup Token';
    } else if (process.env.CLAUDE_CODE_OAUTH_TOKEN || process.env.ANTHROPIC_API_KEY) {
      authenticated = true;
      authMethod = 'env_var';
      accountLabel = process.env.CLAUDE_CODE_OAUTH_TOKEN ? 'CLAUDE_CODE_OAUTH_TOKEN env' : 'ANTHROPIC_API_KEY env';
    }
  } else if (providerId === 'codex_cli') {
    const auth = readCodexAuthFile();
    const tokens = auth?.data?.tokens;
    if (tokens?.access_token) {
      authenticated = true;
      authMethod = 'oauth_cli';
      hasRefreshToken = Boolean(tokens.refresh_token);
      const jwt = decodeJwtPayload(tokens.access_token);
      if (jwt?.exp) expiresAtMs = Number(jwt.exp) * 1000;
      const idJwt = decodeJwtPayload(tokens.id_token);
      accountLabel = idJwt?.email || jwt?.email || accountLabel || 'OpenAI Codex OAuth';
    } else if (auth?.data?.OPENAI_API_KEY) {
      authenticated = true;
      authMethod = 'oauth_token';
      accountLabel = 'Codex auth.json API Key';
    } else if (hasVaultToken) {
      authenticated = true;
      authMethod = 'oauth_token';
      accountLabel = accountLabel || 'Saved Codex Token';
    } else if (process.env.OPENAI_API_KEY) {
      authenticated = true;
      authMethod = 'env_var';
      accountLabel = 'OPENAI_API_KEY env';
    }
  } else if (providerId === 'github_copilot') {
    if (hasVaultToken) {
      authenticated = true;
      authMethod = 'oauth_token';
      hasRefreshToken = Boolean(vault?.encryptedRefreshToken);
      accountLabel = accountLabel || 'Saved GitHub Copilot OAuth Token';
    } else if (hasCopilotDiskSession()) {
      authenticated = true;
      authMethod = 'oauth_cli';
      hasRefreshToken = true;
      accountLabel = accountLabel || 'GitHub Copilot CLI OAuth';
    } else if (process.env.COPILOT_GITHUB_TOKEN || process.env.GH_TOKEN || process.env.GITHUB_TOKEN) {
      authenticated = true;
      authMethod = 'env_var';
      accountLabel = 'GitHub Token env';
    }
  } else if (providerId === 'antigravity_cli') {
    const { agyDir } = getCliProviderDirs();
    let agyStatusOk = false;
    const agyBin = resolveCliBinSync(process.env.AGY_CLI_BIN || 'agy');
    if (agyBin) {
      try {
        await execFileAsync(agyBin, ['login', '--status'], {
          timeout: 6000,
          env: buildCliChildEnv('antigravity_cli')
        });
        agyStatusOk = true;
      } catch {
        agyStatusOk = false;
      }
    }
    const hasAgyDisk =
      agyStatusOk ||
      fs.existsSync(path.join(agyDir, 'credentials.json')) ||
      fs.existsSync(path.join(agyDir, '.antigravity')) ||
      fs.existsSync(path.join(agyDir, '.gemini', 'antigravity-cli')) ||
      fs.existsSync(path.join(os.homedir(), '.config', 'agy')) ||
      fs.existsSync(path.join(os.homedir(), '.antigravity'));
    if (hasAgyDisk) {
      authenticated = true;
      authMethod = 'oauth_cli';
      hasRefreshToken = true;
      accountLabel = accountLabel || 'Google Antigravity OAuth';
    } else if (hasVaultToken) {
      authenticated = true;
      authMethod = 'oauth_token';
      accountLabel = accountLabel || 'Saved Gemini / AGY Token';
    } else if (process.env.GEMINI_API_KEY || process.env.GOOGLE_APPLICATION_CREDENTIALS) {
      authenticated = true;
      authMethod = 'env_var';
      accountLabel = process.env.GEMINI_API_KEY ? 'GEMINI_API_KEY env' : 'Google ADC env';
    }
  }

  const { health, expiresAt, expiresInSec } = computeHealth(authenticated, expiresAtMs);
  return {
    providerId,
    authenticated,
    authMethod,
    accountLabel,
    health,
    expiresAt,
    expiresInSec,
    hasRefreshToken,
    autoRefreshEnabled,
    lastRefreshAt: vault?.lastRefreshAt || null,
    lastError: vault?.lastError || null
  };
}

export async function getAllCliOAuthStatus() {
  const entries = await Promise.all(OAUTH_CLI_PROVIDERS.map((id) => inspectSingleCliOAuthStatus(id)));
  const byProvider = {};
  for (const e of entries) byProvider[e.providerId] = e;
  return {
    checkedAt: new Date().toISOString(),
    autoRefreshIntervalSec: Math.round(AUTO_REFRESH_INTERVAL_MS / 1000),
    providers: byProvider
  };
}

async function performRefreshUnlocked(providerId) {
  const nowIso = new Date().toISOString();

  if (providerId === 'claude_code_cli') {
    const creds = readClaudeCredsFile();
    const oauth = creds?.data?.claudeAiOauth;
    if (oauth?.refreshToken) {
      // Try Anthropic OAuth refresh endpoint directly first, then fallback to `claude auth status`
      try {
        const res = await fetch('https://console.anthropic.com/v1/oauth/token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          signal: AbortSignal.timeout(15_000),
          body: JSON.stringify({
            grant_type: 'refresh_token',
            refresh_token: oauth.refreshToken,
            client_id: oauth.clientId || '9d1c250a-e61b-44d9-88ed-5944d1962f5e'
          })
        });
        if (res.ok) {
          const refreshed = await res.json();
          if (refreshed?.access_token) {
            const nextExpiresAt = refreshed.expires_in
              ? Date.now() + Number(refreshed.expires_in) * 1000
              : oauth.expiresAt;
            const nextCreds = {
              ...creds.data,
              claudeAiOauth: {
                ...oauth,
                accessToken: refreshed.access_token,
                refreshToken: refreshed.refresh_token || oauth.refreshToken,
                expiresAt: nextExpiresAt
              }
            };
            writeAtomicSecureFile(creds.filePath, `${JSON.stringify(nextCreds, null, 2)}\n`);
            updateVaultProvider(providerId, {
              lastRefreshAt: nowIso,
              expiresAt: nextExpiresAt ? new Date(nextExpiresAt).toISOString() : null,
              lastError: null
            });
            return { ok: true, method: 'oauth_refresh_token', message: 'Claude OAuth token refreshed cleanly.' };
          }
        }
      } catch {
        // fallback to CLI refresh trigger below
      }
    }

    const claudeBin = resolveCliBinSync(process.env.CLAUDE_CLI_BIN || 'claude');
    if (claudeBin) {
      try {
        await execFileAsync(claudeBin, ['auth', 'status'], {
          timeout: 15_000,
          env: buildCliChildEnv('claude_code_cli')
        });
        updateVaultProvider(providerId, { lastRefreshAt: nowIso, lastError: null });
        return { ok: true, method: 'claude_cli_status', message: 'Claude CLI auth session verified & refreshed.' };
      } catch (err) {
        const msg = scrubSecrets(err?.stderr || err?.message || 'Claude refresh failed');
        updateVaultProvider(providerId, { lastError: msg });
        return { ok: false, method: 'claude_cli_status', message: msg };
      }
    }

    const msg = 'No Claude refresh token or `claude` binary available. Sign in with OAuth or paste a 1-year `claude setup-token`.';
    updateVaultProvider(providerId, { lastError: msg });
    return { ok: false, method: 'none', message: msg };
  }

  if (providerId === 'codex_cli') {
    const auth = readCodexAuthFile();
    const tokens = auth?.data?.tokens;
    if (tokens?.refresh_token) {
      try {
        const idJwt = decodeJwtPayload(tokens.id_token);
        const clientId =
          (Array.isArray(idJwt?.aud) ? idJwt.aud[0] : idJwt?.aud) ||
          process.env.CODEX_OAUTH_CLIENT_ID ||
          'app_EMoamEEZ73f0CkXaXp7hrann';

        const res = await fetch('https://auth.openai.com/oauth/token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          signal: AbortSignal.timeout(15_000),
          body: JSON.stringify({
            grant_type: 'refresh_token',
            refresh_token: tokens.refresh_token,
            client_id: clientId
          })
        });
        if (!res.ok) {
          const text = scrubSecrets(await res.text().catch(() => ''));
          throw new Error(`OpenAI OAuth refresh HTTP ${res.status}: ${text.slice(0, 200)}`);
        }
        const refreshed = await res.json();
        if (!refreshed?.access_token) {
          throw new Error('OpenAI OAuth refresh returned no access_token');
        }
        const jwt = decodeJwtPayload(refreshed.access_token);
        const expiresAtIso = jwt?.exp
          ? new Date(Number(jwt.exp) * 1000).toISOString()
          : refreshed.expires_in
            ? new Date(Date.now() + Number(refreshed.expires_in) * 1000).toISOString()
            : null;

        // Atomically overwrite single authoritative CODEX_HOME/auth.json (single-use refresh token safe!)
        const nextAuth = {
          ...auth.data,
          tokens: {
            ...tokens,
            access_token: refreshed.access_token,
            refresh_token: refreshed.refresh_token || tokens.refresh_token,
            id_token: refreshed.id_token || tokens.id_token
          },
          last_refresh: nowIso
        };
        writeAtomicSecureFile(auth.filePath, `${JSON.stringify(nextAuth, null, 2)}\n`);
        updateVaultProvider(providerId, {
          lastRefreshAt: nowIso,
          expiresAt: expiresAtIso,
          lastError: null
        });
        return { ok: true, method: 'openai_oauth_refresh', message: 'Codex OAuth token rotated & persisted atomically.' };
      } catch (err) {
        const msg = scrubSecrets(err.message);
        updateVaultProvider(providerId, { lastError: msg });
        return { ok: false, method: 'openai_oauth_refresh', message: msg };
      }
    }

    const msg = 'No Codex refresh token found in CODEX_HOME/auth.json. Click Sign In with OAuth (codex login --device-auth).';
    updateVaultProvider(providerId, { lastError: msg });
    return { ok: false, method: 'none', message: msg };
  }

  if (providerId === 'github_copilot') {
    const vault = getVaultProvider(providerId);
    const clientId = process.env.GITHUB_COPILOT_OAUTH_CLIENT_ID || '178c6fc778ccc68e1d6a';

    // 1. If we hold a refresh_token in the encrypted vault, rotate it first
    if (vault?.encryptedRefreshToken) {
      const refreshToken = decryptText(vault.encryptedRefreshToken);
      if (refreshToken) {
        try {
          const res = await fetch('https://github.com/login/oauth/access_token', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            signal: AbortSignal.timeout(15_000),
            body: JSON.stringify({
              client_id: clientId,
              grant_type: 'refresh_token',
              refresh_token: refreshToken
            })
          });
          const data = await res.json();
          if (data?.access_token) {
            const expiresAt = data.expires_in ? new Date(Date.now() + Number(data.expires_in) * 1000).toISOString() : null;
            updateVaultProvider(providerId, {
              encryptedToken: encryptText(data.access_token),
              encryptedRefreshToken: data.refresh_token ? encryptText(data.refresh_token) : vault.encryptedRefreshToken,
              lastRefreshAt: nowIso,
              expiresAt,
              lastError: null
            });
            return { ok: true, method: 'github_oauth_refresh', message: 'GitHub Copilot OAuth token refreshed cleanly.' };
          }
        } catch (err) {
          const msg = scrubSecrets(err.message);
          updateVaultProvider(providerId, { lastError: msg });
          return { ok: false, method: 'github_oauth_refresh', message: msg };
        }
      }
    }

    // 2. Verify existing encrypted vault token live against GitHub API
    const existingToken = getDecryptedCliOAuthToken(providerId);
    if (existingToken) {
      try {
        const res = await fetch('https://api.github.com/user', {
          headers: {
            Authorization: `Bearer ${existingToken}`,
            Accept: 'application/vnd.github+json',
            'User-Agent': 'ModelScaper-Studio'
          },
          signal: AbortSignal.timeout(12_000)
        });
        if (res.ok) {
          const profile = await res.json().catch(() => ({}));
          const label = profile?.login ? `GitHub Copilot (@${profile.login})` : vault?.accountLabel || 'GitHub Copilot OAuth';
          updateVaultProvider(providerId, {
            accountLabel: label,
            lastRefreshAt: nowIso,
            lastError: null
          });
          return { ok: true, method: 'github_oauth_verify', message: `Verified active GitHub Copilot OAuth session (${label}).` };
        }
        if (res.status === 401 || res.status === 403) {
          const msg = `GitHub OAuth token rejected (HTTP ${res.status}). Click Sign In with OAuth to re-authorize.`;
          updateVaultProvider(providerId, { lastError: msg, expiresAt: new Date(Date.now() - 1000).toISOString() });
          return { ok: false, method: 'github_oauth_verify', message: msg };
        }
      } catch (err) {
        const msg = scrubSecrets(err.message);
        updateVaultProvider(providerId, { lastError: msg });
        return { ok: false, method: 'github_oauth_verify', message: msg };
      }
    }

    // 3. Fallback to `gh auth token` if present on host
    const ghBin = resolveCliBinSync('gh');
    if (ghBin) {
      try {
        const { stdout } = await execFileAsync(ghBin, ['auth', 'token'], {
          timeout: 12_000,
          env: buildCliChildEnv('github_copilot')
        });
        const fresh = stdout.trim();
        if (fresh) {
          updateVaultProvider(providerId, {
            encryptedToken: encryptText(fresh),
            accountLabel: 'GitHub CLI Auto-Refreshed OAuth',
            lastRefreshAt: nowIso,
            lastError: null
          });
          return { ok: true, method: 'gh_auth_token', message: 'GitHub OAuth token refreshed via `gh auth token`.' };
        }
      } catch {
        // continue
      }
    }

    if (hasCopilotDiskSession()) {
      updateVaultProvider(providerId, { lastRefreshAt: nowIso, lastError: null });
      return { ok: true, method: 'copilot_session', message: 'GitHub Copilot CLI session verified on disk.' };
    }

    const msg = 'No active GitHub Copilot OAuth session found. Click Sign In with OAuth to run device-code login.';
    updateVaultProvider(providerId, { lastError: msg });
    return { ok: false, method: 'none', message: msg };
  }

  if (providerId === 'antigravity_cli') {
    const agyBin = resolveCliBinSync(process.env.AGY_CLI_BIN || 'agy');
    if (agyBin) {
      try {
        await execFileAsync(agyBin, ['login', '--status'], { timeout: 8000, env: buildCliChildEnv('antigravity_cli') });
        updateVaultProvider(providerId, { lastRefreshAt: nowIso, lastError: null });
        return { ok: true, method: 'agy_cli', message: 'Google Antigravity CLI OAuth session verified.' };
      } catch (err) {
        const msg = scrubSecrets(err?.stderr || err?.message || 'Not signed in to Antigravity CLI');
        updateVaultProvider(providerId, { lastError: msg });
        return { ok: false, method: 'agy_cli', message: msg };
      }
    }
    return { ok: false, method: 'none', message: 'Antigravity CLI (`agy`) not installed on this server.' };
  }

  return { ok: false, method: 'none', message: `Unsupported OAuth provider: ${providerId}` };
}

/** Serialized per-provider refresh (prevents single-use refresh-token race conditions) */
export async function refreshCliOAuth(providerId) {
  if (refreshLocks.has(providerId)) {
    return refreshLocks.get(providerId);
  }
  const promise = performRefreshUnlocked(providerId).finally(() => {
    refreshLocks.delete(providerId);
  });
  refreshLocks.set(providerId, promise);
  return promise;
}

/** Ensures a provider's OAuth token is fresh before running a headless CLI command */
export async function ensureFreshCliOAuth(providerId) {
  const status = await inspectSingleCliOAuthStatus(providerId);
  if (!status.authenticated || !status.autoRefreshEnabled) return status;
  if (status.health === 'expiring_soon' || (status.health === 'expired' && status.hasRefreshToken)) {
    await refreshCliOAuth(providerId);
    return inspectSingleCliOAuthStatus(providerId);
  }
  return status;
}

export function saveCliOAuthToken(providerId, token, label) {
  if (!OAUTH_CLI_PROVIDERS.includes(providerId)) {
    throw new Error(`Unsupported CLI OAuth provider: ${providerId}`);
  }
  const clean = String(token || '').trim();
  if (clean.length < 8) {
    throw new Error('OAuth / setup token must be at least 8 characters.');
  }

  // Allow pasting a full `~/.codex/auth.json` export directly for headless Codex CLI OAuth + auto-refresh!
  if (providerId === 'codex_cli' && clean.startsWith('{')) {
    let parsed = null;
    try {
      parsed = JSON.parse(clean);
    } catch {
      throw new Error('Invalid JSON pasted for Codex auth.json.');
    }
    const tokens = parsed?.tokens;
    if (tokens && typeof tokens === 'object' && tokens.access_token) {
      const dirs = getCliProviderDirs();
      ensureCodexFileStoreConfig(dirs.codexDir);
      const authPath = path.join(dirs.codexDir, 'auth.json');
      writeAtomicSecureFile(authPath, `${JSON.stringify(parsed, null, 2)}\n`);
      const jwt = decodeJwtPayload(tokens.access_token);
      const idJwt = decodeJwtPayload(tokens.id_token);
      const expiresAt = jwt?.exp ? new Date(Number(jwt.exp) * 1000).toISOString() : null;
      const derivedLabel =
        (label && String(label).trim().slice(0, 80)) ||
        idJwt?.email ||
        jwt?.email ||
        'Imported Codex auth.json OAuth';
      updateVaultProvider(providerId, {
        encryptedToken: null,
        accountLabel: derivedLabel,
        expiresAt,
        lastRefreshAt: new Date().toISOString(),
        lastError: null
      });
      return inspectSingleCliOAuthStatus(providerId);
    }
  }

  const jwt = decodeJwtPayload(clean);
  const expiresAt = jwt?.exp ? new Date(Number(jwt.exp) * 1000).toISOString() : null;
  updateVaultProvider(providerId, {
    encryptedToken: encryptText(clean),
    accountLabel: label ? String(label).trim().slice(0, 80) : null,
    expiresAt,
    lastRefreshAt: new Date().toISOString(),
    lastError: null
  });
  return inspectSingleCliOAuthStatus(providerId);
}

export function setCliOAuthAutoRefresh(providerId, enabled) {
  if (!OAUTH_CLI_PROVIDERS.includes(providerId)) {
    throw new Error(`Unsupported CLI OAuth provider: ${providerId}`);
  }
  updateVaultProvider(providerId, { autoRefreshEnabled: Boolean(enabled) });
  return inspectSingleCliOAuthStatus(providerId);
}

export async function logoutCliOAuth(providerId) {
  if (!OAUTH_CLI_PROVIDERS.includes(providerId)) {
    throw new Error(`Unsupported CLI OAuth provider: ${providerId}`);
  }
  updateVaultProvider(providerId, {
    encryptedToken: null,
    encryptedRefreshToken: null,
    accountLabel: null,
    expiresAt: null,
    lastError: null
  });
  const dirs = getCliProviderDirs();
  try {
    if (providerId === 'claude_code_cli') {
      const p = path.join(dirs.claudeDir, '.credentials.json');
      if (fs.existsSync(p)) fs.unlinkSync(p);
    } else if (providerId === 'codex_cli') {
      const p = path.join(dirs.codexDir, 'auth.json');
      if (fs.existsSync(p)) fs.unlinkSync(p);
    } else if (providerId === 'github_copilot') {
      for (const name of ['config.json', 'hosts.json', 'apps.json']) {
        const p = path.join(dirs.copilotDir, name);
        if (fs.existsSync(p)) fs.unlinkSync(p);
      }
    } else if (providerId === 'antigravity_cli') {
      const agyBin = resolveCliBinSync(process.env.AGY_CLI_BIN || 'agy');
      if (agyBin) {
        await execFileAsync(agyBin, ['logout'], { timeout: 5000, env: buildCliChildEnv('antigravity_cli') }).catch(() => {});
      }
    }
  } catch {
    // ignore cleanup errors
  }
  return inspectSingleCliOAuthStatus(providerId);
}

function stripAnsi(text) {
  // Remove CSI & OSC terminal escape codes so extracted URLs and device codes are never corrupted by color sequences
  return String(text || '')
    .replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, '')
    .replace(/\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)/g, '');
}

function extractUrlAndCode(bufferText) {
  const clean = scrubSecrets(stripAnsi(bufferText));
  const urlMatch = clean.match(/https:\/\/[^\s"'<>)\]]+/i);
  // Match GitHub/OpenAI device codes like ABCD-1234 or ABCD-EFGH
  const codeMatch =
    clean.match(/(?:one-time\s+code|user\s+code|enter\s+code|code)[:\s]+([A-Z0-9]{4}-[A-Z0-9]{4,5})/i) ||
    clean.match(/\b([A-Z0-9]{4}-[A-Z0-9]{4,5})\b/);
  return {
    verificationUrl: urlMatch ? urlMatch[0].replace(/[.,;]+$/, '') : null,
    userCode: codeMatch ? codeMatch[1] : null
  };
}

function pruneOldFlows() {
  const cutoff = Date.now() - FLOW_TTL_MS;
  for (const [id, flow] of activeFlows.entries()) {
    if (flow.createdAtMs < cutoff) {
      if (flow.pollTimer) {
        clearTimeout(flow.pollTimer);
        flow.pollTimer = null;
      }
      try {
        flow.child?.kill('SIGTERM');
      } catch {
        // ignore
      }
      activeFlows.delete(id);
    }
  }
}

function serializeFlow(flow) {
  return {
    flowId: flow.flowId,
    providerId: flow.providerId,
    state: flow.state,
    verificationUrl: flow.verificationUrl,
    userCode: flow.userCode,
    needsCodePaste: flow.needsCodePaste,
    message: flow.message,
    logTail: scrubSecrets(stripAnsi(flow.log)).slice(-1400),
    createdAt: flow.createdAt,
    updatedAt: flow.updatedAt
  };
}

export async function startCliOAuthFlow(providerId, options = {}) {
  pruneOldFlows();
  if (!OAUTH_CLI_PROVIDERS.includes(providerId)) {
    throw new Error(`Unsupported CLI OAuth provider: ${providerId}`);
  }

  // Cancel any previous pending flow for the same provider
  for (const [id, existing] of activeFlows.entries()) {
    if (existing.providerId === providerId && existing.state === 'awaiting_user') {
      existing.state = 'cancelled';
      if (existing.pollTimer) {
        clearTimeout(existing.pollTimer);
        existing.pollTimer = null;
      }
      try {
        existing.child?.kill('SIGTERM');
      } catch {
        // ignore
      }
      activeFlows.delete(id);
    }
  }

  // Native RFC 8628 GitHub Device Flow for GitHub Copilot:
  // Avoids `@github/copilot login` failing with "Install a system keychain or rerun login and accept plaintext storage" in headless Docker containers!
  // Encrypts & stores the resulting `gho_...` token directly in ModelScaper's AES-256-GCM vault and injects it via COPILOT_GITHUB_TOKEN / GH_TOKEN.
  if (providerId === 'github_copilot') {
    const clientId = process.env.GITHUB_COPILOT_OAUTH_CLIENT_ID || '178c6fc778ccc68e1d6a';
    const scope = process.env.GITHUB_COPILOT_OAUTH_SCOPE || 'read:user,repo,gist,workflow';
    const devRes = await fetch('https://github.com/login/device/code', {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/x-www-form-urlencoded',
        'User-Agent': 'ModelScaper-Studio'
      },
      body: new URLSearchParams({ client_id: clientId, scope }).toString(),
      signal: AbortSignal.timeout(15_000)
    });
    if (!devRes.ok) {
      const errTxt = scrubSecrets(await devRes.text().catch(() => ''));
      throw new Error(`GitHub OAuth device initiation failed (HTTP ${devRes.status}): ${errTxt.slice(0, 200)}`);
    }
    const devData = await devRes.json();
    if (!devData?.device_code || !devData?.user_code) {
      throw new Error(`GitHub OAuth device response missing device_code: ${scrubSecrets(JSON.stringify(devData)).slice(0, 200)}`);
    }

    const flowId = `oauth_${crypto.randomBytes(8).toString('hex')}`;
    const now = new Date().toISOString();
    const verificationUrl = devData.verification_uri || 'https://github.com/login/device';
    const userCode = String(devData.user_code);
    const expiresAtMs = Date.now() + Number(devData.expires_in || 900) * 1000;
    let pollIntervalMs = Math.max(5000, Number(devData.interval || 5) * 1000);

    const flow = {
      flowId,
      providerId,
      state: 'awaiting_user',
      verificationUrl,
      userCode,
      needsCodePaste: false,
      message: `Open ${verificationUrl} and enter code ${userCode}. Token will be encrypted in ModelScaper Vault automatically (no OS keychain required).`,
      log: `Initiated native GitHub OAuth Device Flow.\nVisit: ${verificationUrl}\nCode: ${userCode}\nWaiting for GitHub authorization...\n`,
      createdAt: now,
      updatedAt: now,
      createdAtMs: Date.now(),
      child: null,
      pollTimer: null
    };
    activeFlows.set(flowId, flow);

    const pollOnce = async () => {
      if (flow.state !== 'awaiting_user') return;
      if (Date.now() >= expiresAtMs) {
        flow.state = 'failed';
        flow.message = 'Device code expired before authorization completed. Click Sign In with OAuth to generate a new code.';
        flow.log += 'Device code expired.\n';
        flow.updatedAt = new Date().toISOString();
        flow.pollTimer = null;
        return;
      }

      try {
        const tokRes = await fetch('https://github.com/login/oauth/access_token', {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/x-www-form-urlencoded',
            'User-Agent': 'ModelScaper-Studio'
          },
          body: new URLSearchParams({
            client_id: clientId,
            device_code: devData.device_code,
            grant_type: 'urn:ietf:params:oauth:grant-type:device_code'
          }).toString(),
          signal: AbortSignal.timeout(15_000)
        });
        const tokData = await tokRes.json().catch(() => ({}));

        if (flow.state !== 'awaiting_user') return;

        if (tokData?.access_token) {
          let loginName = '';
          try {
            const uRes = await fetch('https://api.github.com/user', {
              headers: {
                Authorization: `Bearer ${tokData.access_token}`,
                Accept: 'application/vnd.github+json',
                'User-Agent': 'ModelScaper-Studio'
              },
              signal: AbortSignal.timeout(10_000)
            });
            if (uRes.ok) {
              const u = await uRes.json();
              if (u?.login) loginName = String(u.login);
            }
          } catch {
            // optional profile enrichment
          }

          const label = loginName ? `GitHub Copilot (@${loginName})` : 'GitHub Copilot OAuth';
          const tokExpiresAt = tokData.expires_in
            ? new Date(Date.now() + Number(tokData.expires_in) * 1000).toISOString()
            : null;
          const nowDone = new Date().toISOString();
          updateVaultProvider('github_copilot', {
            encryptedToken: encryptText(tokData.access_token),
            ...(tokData.refresh_token ? { encryptedRefreshToken: encryptText(tokData.refresh_token) } : {}),
            accountLabel: label,
            expiresAt: tokExpiresAt,
            lastRefreshAt: nowDone,
            lastError: null
          });

          flow.state = 'completed';
          flow.message = `Signed in to ${label}. OAuth token encrypted in ModelScaper Vault and wired to Copilot CLI & SDK.`;
          flow.log += `Authorization succeeded (${label}). Token encrypted in persistent AES-256-GCM vault.\n`;
          flow.updatedAt = nowDone;
          flow.pollTimer = null;
          return;
        }

        const errCode = String(tokData?.error || '');
        if (errCode === 'authorization_pending') {
          // keep waiting
        } else if (errCode === 'slow_down') {
          pollIntervalMs += 5000;
        } else if (errCode === 'access_denied') {
          flow.state = 'failed';
          flow.message = 'GitHub authorization was denied by user.';
          flow.log += 'Authorization denied.\n';
          flow.updatedAt = new Date().toISOString();
          flow.pollTimer = null;
          return;
        } else if (errCode === 'expired_token') {
          flow.state = 'failed';
          flow.message = 'GitHub device code expired. Start OAuth login again.';
          flow.log += 'Device code expired.\n';
          flow.updatedAt = new Date().toISOString();
          flow.pollTimer = null;
          return;
        } else if (errCode) {
          flow.state = 'failed';
          flow.message = `GitHub OAuth error: ${tokData?.error_description || errCode}`;
          flow.log += `OAuth error: ${errCode}\n`;
          flow.updatedAt = new Date().toISOString();
          flow.pollTimer = null;
          return;
        }
      } catch (err) {
        flow.log += `Transient poll error: ${scrubSecrets(err.message)}\n`;
        flow.updatedAt = new Date().toISOString();
      }

      if (flow.state === 'awaiting_user') {
        flow.pollTimer = setTimeout(() => {
          void pollOnce();
        }, pollIntervalMs);
        flow.pollTimer.unref?.();
      }
    };

    flow.pollTimer = setTimeout(() => {
      void pollOnce();
    }, pollIntervalMs);
    flow.pollTimer.unref?.();

    return serializeFlow(flow);
  }

  let bin = null;
  let args = [];
  let needsCodePaste = false;
  let hint = '';

  if (providerId === 'codex_cli') {
    bin = resolveCliBinSync(process.env.CODEX_CLI_BIN || 'codex');
    args = ['login', '--device-auth'];
    hint =
      'Open the OpenAI device verification URL and enter the one-time code. Ensure "Device code authorization for Codex" is enabled in ChatGPT → Settings → Security (or use Paste Token with ~/.codex/auth.json).';
  } else if (providerId === 'claude_code_cli') {
    bin = resolveCliBinSync(process.env.CLAUDE_CLI_BIN || 'claude');
    args = options.mode === 'setup_token' ? ['setup-token'] : ['auth', 'login'];
    needsCodePaste = true;
    hint = 'Open the Anthropic OAuth URL in your browser, approve access, then paste the returned authorization code below.';
  } else if (providerId === 'antigravity_cli') {
    bin = resolveCliBinSync(process.env.AGY_CLI_BIN || 'agy');
    args = ['login', '--no-browser'];
    needsCodePaste = true;
    hint = 'Open the Google Antigravity OAuth URL in your browser, sign in, then paste the returned authorization code (or full callback URL) below.';
  }

  if (!bin) {
    throw new Error(
      `CLI binary for ${providerId} is not installed on this host. It is preinstalled in the ModelScaper production container, or you can paste a saved OAuth/Setup Token below.`
    );
  }

  const flowId = `oauth_${crypto.randomBytes(8).toString('hex')}`;
  const now = new Date().toISOString();
  const flow = {
    flowId,
    providerId,
    state: 'awaiting_user',
    verificationUrl: null,
    userCode: null,
    needsCodePaste,
    message: hint,
    log: '',
    createdAt: now,
    updatedAt: now,
    createdAtMs: Date.now(),
    child: null
  };

  const env = {
    ...buildCliChildEnv(providerId),
    BROWSER: 'echo',
    NO_COLOR: '1',
    CLICOLOR: '0',
    TERM: 'dumb',
    SSH_CONNECTION: '1',
    CI: '0'
  };

  const child = spawn(bin, args, {
    env,
    stdio: ['pipe', 'pipe', 'pipe']
  });
  flow.child = child;
  activeFlows.set(flowId, flow);

  const onChunk = (chunk) => {
    const str = chunk.toString('utf8');
    flow.log = `${flow.log}${str}`.slice(-8000);
    flow.updatedAt = new Date().toISOString();
    const extracted = extractUrlAndCode(flow.log);
    if (extracted.verificationUrl) flow.verificationUrl = extracted.verificationUrl;
    if (extracted.userCode) flow.userCode = extracted.userCode;
  };

  child.stdout?.on('data', onChunk);
  child.stderr?.on('data', onChunk);

  child.on('error', (err) => {
    flow.state = 'failed';
    flow.message = scrubSecrets(err.message);
    flow.updatedAt = new Date().toISOString();
  });

  child.on('close', (code) => {
    flow.child = null;
    flow.updatedAt = new Date().toISOString();
    if (flow.state === 'cancelled') return;
    if (code === 0) {
      // If `claude setup-token` printed an oauth token, capture & encrypt it automatically!
      if (providerId === 'claude_code_cli' && options.mode === 'setup_token') {
        const tokMatch = flow.log.match(/\b(sk-ant-oat[A-Za-z0-9_-]{20,})\b/);
        if (tokMatch) {
          saveCliOAuthToken('claude_code_cli', tokMatch[1], 'Claude 1-Year Setup Token');
        }
      }
      flow.state = 'completed';
      flow.message = 'OAuth sign-in completed and credentials saved persistently.';
      updateVaultProvider(providerId, { lastRefreshAt: new Date().toISOString(), lastError: null });
    } else {
      flow.state = 'failed';
      flow.message = `CLI login exited with code ${code}. Check log tail or paste a setup token directly.`;
    }
  });

  // Wait up to 2.5s for the CLI to emit its verification URL / device code
  const waitUntil = Date.now() + 2500;
  while (Date.now() < waitUntil && flow.state === 'awaiting_user' && !flow.verificationUrl && !flow.userCode) {
    await new Promise((r) => setTimeout(r, 150));
  }

  return serializeFlow(flow);
}

export function getCliOAuthFlow(flowId) {
  pruneOldFlows();
  const flow = activeFlows.get(String(flowId || ''));
  if (!flow) return null;
  return serializeFlow(flow);
}

export async function submitCliOAuthCode(flowId, code) {
  const flow = activeFlows.get(String(flowId || ''));
  if (!flow) throw new Error('OAuth login flow not found or expired.');
  if (!flow.child || flow.state !== 'awaiting_user') {
    throw new Error(`OAuth flow is already ${flow.state}.`);
  }
  const clean = String(code || '').trim();
  if (!clean) throw new Error('Authorization code cannot be empty.');
  flow.child.stdin?.write(`${clean}\n`);
  flow.updatedAt = new Date().toISOString();
  // Wait briefly for CLI to confirm or exit
  await new Promise((r) => setTimeout(r, 800));
  return serializeFlow(flow);
}

export function cancelCliOAuthFlow(flowId) {
  const flow = activeFlows.get(String(flowId || ''));
  if (!flow) return { ok: true, cancelled: false };
  flow.state = 'cancelled';
  flow.message = 'Cancelled by user.';
  if (flow.pollTimer) {
    clearTimeout(flow.pollTimer);
    flow.pollTimer = null;
  }
  try {
    flow.child?.kill('SIGTERM');
  } catch {
    // ignore
  }
  flow.child = null;
  activeFlows.delete(flow.flowId);
  return { ok: true, cancelled: true };
}

export function startCliOAuthAutoRefreshLoop({ onRefreshError } = {}) {
  if (refreshTimer) return () => {};

  const tick = async () => {
    for (const providerId of OAUTH_CLI_PROVIDERS) {
      try {
        const st = await inspectSingleCliOAuthStatus(providerId);
        if (!st.authenticated || !st.autoRefreshEnabled) continue;
        if (st.health === 'expiring_soon' || (st.health === 'expired' && st.hasRefreshToken)) {
          const res = await refreshCliOAuth(providerId);
          if (!res.ok && typeof onRefreshError === 'function') {
            onRefreshError(providerId, res.message);
          }
        }
      } catch (err) {
        if (typeof onRefreshError === 'function') {
          onRefreshError(providerId, err.message);
        }
      }
    }
  };

  refreshTimer = setInterval(() => {
    void tick();
  }, AUTO_REFRESH_INTERVAL_MS);
  if (typeof refreshTimer.unref === 'function') {
    refreshTimer.unref();
  }

  return () => {
    if (refreshTimer) {
      clearInterval(refreshTimer);
      refreshTimer = null;
    }
  };
}
