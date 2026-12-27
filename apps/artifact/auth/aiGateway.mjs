import { execFile } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import {
  buildCliChildEnv,
  cancelCliOAuthFlow,
  ensureFreshCliOAuth,
  getAllCliOAuthStatus,
  getCliOAuthFlow,
  inspectSingleCliOAuthStatus,
  logoutCliOAuth,
  refreshCliOAuth,
  saveCliOAuthToken,
  setCliOAuthAutoRefresh,
  startCliOAuthAutoRefreshLoop,
  startCliOAuthFlow,
  submitCliOAuthCode
} from './cliOAuth.mjs';

export { startCliOAuthAutoRefreshLoop };

const execFileAsync = promisify(execFile);
const requireFromHere = createRequire(import.meta.url);

const DEFAULT_CLI_TIMEOUT_MS = 120_000;
const MAX_CLI_TIMEOUT_MS = 300_000;
const MAX_CLI_BUFFER = 8 * 1024 * 1024;
const STATUS_CACHE_TTL_MS = 15_000;

let cachedCliStatus = null;
let cachedCliStatusAt = 0;

function firstLine(str) {
  return String(str || '')
    .split(/\r?\n/)
    .map((s) => s.trim())
    .find(Boolean) || '';
}

async function resolveBinary(name) {
  const candidates = [];
  if (name.includes('/') || name.includes('\\')) {
    candidates.push(name);
  } else {
    const pathEntries = (process.env.PATH || '').split(path.delimiter).filter(Boolean);
    const home = os.homedir();
    const extraDirs = [
      path.join(home, '.local', 'bin'),
      path.join(home, '.npm-global', 'bin'),
      path.join(home, '.cargo', 'bin'),
      '/opt/antigravity/bin',
      '/usr/local/bin',
      '/usr/bin'
    ];
    for (const dir of [...pathEntries, ...extraDirs]) {
      candidates.push(path.join(dir, name));
    }
  }
  const seen = new Set();
  for (const full of candidates) {
    if (seen.has(full)) continue;
    seen.add(full);
    try {
      fs.accessSync(full, fs.constants.X_OK);
      const stat = fs.statSync(full);
      if (stat.isFile()) return full;
    } catch {
      // keep searching
    }
  }
  return null;
}

async function probeBinaryVersion(binName, versionArgs = ['--version']) {
  const resolved = await resolveBinary(binName);
  if (!resolved) {
    return { installed: false, binaryPath: null, version: null };
  }
  try {
    const { stdout, stderr } = await execFileAsync(resolved, versionArgs, {
      timeout: 3000,
      maxBuffer: 256 * 1024,
      env: process.env
    });
    const ver = firstLine(stdout) || firstLine(stderr) || 'installed';
    return { installed: true, binaryPath: resolved, version: ver };
  } catch (err) {
    return {
      installed: true,
      binaryPath: resolved,
      version: firstLine(err?.stdout) || firstLine(err?.stderr) || 'installed'
    };
  }
}

async function loadCopilotSdk() {
  try {
    const mod = requireFromHere('@github/copilot-sdk');
    if (mod && (mod.CopilotClient || mod.default?.CopilotClient)) return mod;
  } catch {
    // fallback to ESM import
  }
  return await import('@github/copilot-sdk');
}

async function probeCopilotSdk() {
  try {
    const mod = await loadCopilotSdk();
    const hasClient = Boolean(mod && (mod.CopilotClient || mod.default?.CopilotClient));
    return { installed: hasClient, packageName: '@github/copilot-sdk' };
  } catch {
    return { installed: false, packageName: '@github/copilot-sdk' };
  }
}

function dirExists(p) {
  try {
    return fs.existsSync(p);
  } catch {
    return false;
  }
}

export async function getHeadlessCliStatus(forceRefresh = false) {
  const now = Date.now();
  if (!forceRefresh && cachedCliStatus && now - cachedCliStatusAt < STATUS_CACHE_TTL_MS) {
    return cachedCliStatus;
  }
  const [claude, codex, copilot, agy, copilotSdk, oauthClaude, oauthCodex, oauthCopilot, oauthAgy] = await Promise.all([
    probeBinaryVersion(process.env.CLAUDE_CLI_BIN || 'claude', ['--version']),
    probeBinaryVersion(process.env.CODEX_CLI_BIN || 'codex', ['--version']),
    probeBinaryVersion(process.env.COPILOT_CLI_BIN || 'copilot', ['--version']),
    probeBinaryVersion(process.env.AGY_CLI_BIN || 'agy', ['--version']),
    probeCopilotSdk(),
    inspectSingleCliOAuthStatus('claude_code_cli'),
    inspectSingleCliOAuthStatus('codex_cli'),
    inspectSingleCliOAuthStatus('github_copilot'),
    inspectSingleCliOAuthStatus('antigravity_cli')
  ]);

  const status = {
    checkedAt: new Date().toISOString(),
    claude_code_cli: {
      ...claude,
      hasAuthSession: oauthClaude.authenticated,
      oauth: oauthClaude,
      installHint: 'npm install -g @anthropic-ai/claude-code && claude auth login'
    },
    codex_cli: {
      ...codex,
      hasAuthSession: oauthCodex.authenticated,
      oauth: oauthCodex,
      installHint: 'npm install -g @openai/codex && codex login --device-auth'
    },
    github_copilot: {
      ...copilot,
      sdkInstalled: copilotSdk.installed,
      hasAuthSession: oauthCopilot.authenticated,
      oauth: oauthCopilot,
      installHint: 'npm install -g @github/copilot && copilot login (or @github/copilot-sdk)'
    },
    antigravity_cli: {
      ...agy,
      hasAuthSession: oauthAgy.authenticated,
      oauth: oauthAgy,
      installHint: 'curl -fsSL https://antigravity.google/cli/install.sh | bash && agy'
    }
  };

  cachedCliStatus = status;
  cachedCliStatusAt = now;
  return status;
}

function formatMessagesForHeadlessPrompt(messages) {
  const systemParts = [];
  const conversationParts = [];
  for (const m of Array.isArray(messages) ? messages : []) {
    if (!m || typeof m.content !== 'string') continue;
    if (m.role === 'system') {
      systemParts.push(m.content.trim());
    } else if (m.role === 'assistant') {
      conversationParts.push(`Assistant:\n${m.content.trim()}`);
    } else if (m.role === 'tool') {
      conversationParts.push(`Tool (${m.name || 'result'}):\n${m.content.trim()}`);
    } else {
      conversationParts.push(m.content.trim());
    }
  }
  const systemPrompt = systemParts.join('\n\n');
  const prompt =
    conversationParts.length === 1 && !conversationParts[0].startsWith('Assistant:')
      ? conversationParts[0]
      : conversationParts.join('\n\n');
  return { systemPrompt, prompt: prompt || 'Hello' };
}

function estimateTokens(str) {
  if (!str) return 0;
  return Math.max(1, Math.ceil(String(str).length / 4));
}

function parseExtraCliArgs(raw) {
  if (!raw || typeof raw !== 'string') return [];
  // Safe simple tokenizer (no shell execution; execFile passes argv directly)
  const tokens = raw.match(/(?:[^\s"']+|"[^"]*"|'[^']*')+/g) || [];
  const blocked = new Set(['&&', '||', ';', '|', '>', '<', '`']);
  return tokens
    .map((t) => t.replace(/^["']|["']$/g, ''))
    .filter((t) => t.length > 0 && !blocked.has(t));
}

function sanitizeBinaryChoice(providerId, requestedBinary) {
  const defaults = {
    claude_code_cli: process.env.CLAUDE_CLI_BIN || 'claude',
    codex_cli: process.env.CODEX_CLI_BIN || 'codex',
    github_copilot: process.env.COPILOT_CLI_BIN || 'copilot',
    antigravity_cli: process.env.AGY_CLI_BIN || 'agy'
  };
  const fallback = defaults[providerId];
  const raw = String(requestedBinary || '').trim();
  if (!raw) return fallback;
  // Allow only safe basename or absolute path to expected binary family
  if (/[;&|`$<>]/.test(raw)) return fallback;
  const base = path.basename(raw).toLowerCase();
  const allowedBases = {
    claude_code_cli: new Set(['claude', 'claude-code']),
    codex_cli: new Set(['codex', 'openai-codex']),
    github_copilot: new Set(['copilot', 'github-copilot', 'gh']),
    antigravity_cli: new Set(['agy', 'antigravity'])
  };
  if (!allowedBases[providerId]?.has(base)) {
    return fallback;
  }
  return raw;
}

function parseClaudeJsonOutput(stdout, fallbackPrompt) {
  const raw = String(stdout || '').trim();
  if (!raw) return { content: '', usage: null, costUsd: null, sessionId: null };
  try {
    const parsed = JSON.parse(raw);
    const content =
      typeof parsed.result === 'string'
        ? parsed.result
        : typeof parsed.content === 'string'
          ? parsed.content
          : typeof parsed.text === 'string'
            ? parsed.text
            : raw;
    const u = parsed.usage || {};
    const tokensIn = Number(u.input_tokens ?? 0) || estimateTokens(fallbackPrompt);
    const tokensOut = Number(u.output_tokens ?? 0) || estimateTokens(content);
    const cacheReadTokens = Number(u.cache_read_input_tokens ?? 0);
    const cacheWriteTokens = Number(u.cache_creation_input_tokens ?? 0);
    return {
      content: content.trim(),
      usage: {
        tokensIn,
        tokensOut,
        cacheReadTokens,
        cacheWriteTokens,
        totalTokens: tokensIn + tokensOut + cacheReadTokens + cacheWriteTokens
      },
      costUsd: typeof parsed.total_cost_usd === 'number' ? parsed.total_cost_usd : null,
      sessionId: typeof parsed.session_id === 'string' ? parsed.session_id : null,
      raw: parsed
    };
  } catch {
    const content = raw;
    const tokensIn = estimateTokens(fallbackPrompt);
    const tokensOut = estimateTokens(content);
    return {
      content,
      usage: { tokensIn, tokensOut, cacheReadTokens: 0, cacheWriteTokens: 0, totalTokens: tokensIn + tokensOut },
      costUsd: null,
      sessionId: null
    };
  }
}

function parseCopilotJsonlOutput(stdout, fallbackPrompt) {
  const raw = String(stdout || '').trim();
  if (!raw) return { content: '', usage: null, costUsd: null, sessionId: null };
  const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const textParts = [];
  let tokensIn = 0;
  let tokensOut = 0;
  let cacheReadTokens = 0;
  let sessionId = null;
  let parsedAny = false;

  for (const line of lines) {
    try {
      const ev = JSON.parse(line);
      parsedAny = true;
      if (ev.sessionId || ev.session_id) sessionId = ev.sessionId || ev.session_id;
      const d = ev.data || ev;
      if (typeof d.content === 'string' && (ev.type?.includes('assistant') || ev.type?.includes('message') || ev.type === 'result')) {
        textParts.push(d.content);
      } else if (typeof d.result === 'string') {
        textParts.push(d.result);
      } else if (typeof d.deltaContent === 'string') {
        textParts.push(d.deltaContent);
      } else if (typeof d.text === 'string' && !ev.type?.includes('tool')) {
        textParts.push(d.text);
      }
      const u = d.usage || ev.usage;
      if (u && typeof u === 'object') {
        tokensIn = Math.max(tokensIn, Number(u.inputTokens ?? u.input_tokens ?? u.prompt_tokens ?? 0));
        tokensOut = Math.max(tokensOut, Number(u.outputTokens ?? u.output_tokens ?? u.completion_tokens ?? 0));
        cacheReadTokens = Math.max(cacheReadTokens, Number(u.cacheReadTokens ?? u.cache_read_input_tokens ?? 0));
      }
    } catch {
      // non-JSON line
    }
  }

  const content = (textParts.length > 0 ? textParts.join('\n') : parsedAny ? raw : raw).trim();
  if (!tokensIn) tokensIn = estimateTokens(fallbackPrompt);
  if (!tokensOut) tokensOut = estimateTokens(content);
  return {
    content,
    usage: {
      tokensIn,
      tokensOut,
      cacheReadTokens,
      cacheWriteTokens: 0,
      totalTokens: tokensIn + tokensOut + cacheReadTokens
    },
    costUsd: null,
    sessionId
  };
}

function parseAntigravityJsonOutput(stdout, fallbackPrompt) {
  const raw = String(stdout || '').trim();
  if (!raw) return { content: '', usage: null, costUsd: null, sessionId: null };
  try {
    const parsed = JSON.parse(raw);
    if (parsed.error && !parsed.response && !parsed.result && !parsed.text) {
      throw new Error(typeof parsed.error === 'string' ? parsed.error : parsed.error.message || 'Antigravity CLI error');
    }
    const content =
      (typeof parsed.response === 'string' && parsed.response) ||
      (typeof parsed.result === 'string' && parsed.result) ||
      (typeof parsed.text === 'string' && parsed.text) ||
      (typeof parsed.content === 'string' && parsed.content) ||
      (typeof parsed.output === 'string' && parsed.output) ||
      raw;
    const u = parsed.usage || parsed.stats?.usage || {};
    const tokensIn = Number(u.input_tokens ?? u.prompt_tokens ?? u.inputTokens ?? 0) || estimateTokens(fallbackPrompt);
    const tokensOut = Number(u.output_tokens ?? u.completion_tokens ?? u.outputTokens ?? 0) || estimateTokens(content);
    const cacheReadTokens = Number(u.cached_tokens ?? u.cache_read_input_tokens ?? u.cacheReadTokens ?? 0);
    return {
      content: content.trim(),
      usage: {
        tokensIn,
        tokensOut,
        cacheReadTokens,
        cacheWriteTokens: 0,
        totalTokens: tokensIn + tokensOut + cacheReadTokens
      },
      costUsd: typeof parsed.total_cost_usd === 'number' ? parsed.total_cost_usd : null,
      sessionId: typeof parsed.conversation_id === 'string' ? parsed.conversation_id : null,
      raw: parsed
    };
  } catch (err) {
    if (err instanceof Error && err.message && !err.message.includes('JSON')) {
      throw err;
    }
    const content = raw;
    const tokensIn = estimateTokens(fallbackPrompt);
    const tokensOut = estimateTokens(content);
    return {
      content,
      usage: { tokensIn, tokensOut, cacheReadTokens: 0, cacheWriteTokens: 0, totalTokens: tokensIn + tokensOut },
      costUsd: null,
      sessionId: null
    };
  }
}

async function runCopilotSdk({ model, systemPrompt, prompt, apiKey, reasoningEffort, timeoutMs }) {
  const mod = await loadCopilotSdk();
  const CopilotClient = mod.CopilotClient || mod.default?.CopilotClient;
  const approveAll = mod.approveAll || mod.default?.approveAll;
  if (!CopilotClient) {
    throw new Error('@github/copilot-sdk does not export CopilotClient.');
  }

  const clientOptions = {};
  if (apiKey) {
    clientOptions.githubToken = apiKey;
  }
  const client = new CopilotClient(clientOptions);
  const startedAt = Date.now();
  try {
    if (typeof client.start === 'function') {
      await client.start();
    }
    const sessionOpts = {
      model: model ? model.replace(/^(openai|anthropic|google|meta|deepseek|xai)\//i, '') : undefined,
      ...(systemPrompt ? { systemMessage: { mode: 'append', content: systemPrompt } } : {}),
      ...(reasoningEffort ? { reasoningEffort } : {}),
      ...(typeof approveAll === 'function' ? { onPermissionRequest: approveAll } : {})
    };
    const session = await client.createSession(sessionOpts);
    let replyText = '';
    if (typeof session.sendAndWait === 'function') {
      const response = await session.sendAndWait({ prompt }, timeoutMs);
      replyText =
        response?.data?.content ||
        response?.content ||
        (typeof response === 'string' ? response : '');
    } else if (typeof session.send === 'function') {
      const chunks = [];
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Copilot SDK session timed out')), timeoutMs);
        if (typeof session.on === 'function') {
          session.on((ev) => {
            if (ev?.type === 'assistant.message' && ev?.data?.content) {
              chunks.push(ev.data.content);
            } else if (ev?.type === 'session.idle' || ev?.type === 'session.error') {
              clearTimeout(timer);
              if (ev?.type === 'session.error') {
                reject(new Error(ev?.data?.message || 'Copilot SDK session error'));
              } else {
                resolve();
              }
            }
          });
        }
        Promise.resolve(session.send({ prompt })).catch((e) => {
          clearTimeout(timer);
          reject(e);
        });
      });
      replyText = chunks.join('\n').trim();
    }
    if (typeof session.destroy === 'function') {
      await session.destroy().catch(() => {});
    }
    const latencyMs = Math.max(1, Date.now() - startedAt);
    const tokensIn = estimateTokens(`${systemPrompt}\n${prompt}`);
    const tokensOut = estimateTokens(replyText);
    return {
      content: String(replyText || '').trim(),
      usage: {
        tokensIn,
        tokensOut,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
        totalTokens: tokensIn + tokensOut
      },
      estimatedCostUsd: 0,
      latencyMs,
      stopReason: 'stop',
      runner: 'copilot_sdk'
    };
  } finally {
    if (typeof client.stop === 'function') {
      await client.stop().catch(() => {});
    }
  }
}

const AUTH_EXPIRED_RE = /(401|token[_\s-]?expired|oauth.*expired|login\s+expired|not\s+logged\s+in|re-?authenticate|unauthorized)/i;

function parseCodexJsonlOutput(stdout, fallbackPrompt) {
  const raw = String(stdout || '').trim();
  if (!raw) return { content: '', usage: null, costUsd: null, sessionId: null };
  const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const textParts = [];
  let tokensIn = 0;
  let tokensOut = 0;
  let cacheReadTokens = 0;
  let sessionId = null;

  for (const line of lines) {
    try {
      const ev = JSON.parse(line);
      if (ev.thread_id || ev.session_id) sessionId = ev.thread_id || ev.session_id;
      const item = ev.item || ev.data || ev;
      if (
        (ev.type === 'item.completed' && (item.type === 'agent_message' || item.type === 'message')) ||
        ev.type === 'agent_message'
      ) {
        if (typeof item.text === 'string') textParts.push(item.text);
        else if (typeof item.content === 'string') textParts.push(item.content);
        else if (Array.isArray(item.content)) {
          for (const part of item.content) {
            if (typeof part?.text === 'string') textParts.push(part.text);
          }
        }
      } else if (typeof ev.result === 'string') {
        textParts.push(ev.result);
      }
      const u = ev.usage || item.usage;
      if (u && typeof u === 'object') {
        tokensIn = Math.max(tokensIn, Number(u.input_tokens ?? u.prompt_tokens ?? 0));
        tokensOut = Math.max(tokensOut, Number(u.output_tokens ?? u.completion_tokens ?? 0));
        cacheReadTokens = Math.max(cacheReadTokens, Number(u.cached_input_tokens ?? u.cache_read_input_tokens ?? 0));
      }
    } catch {
      // ignore non-JSON line
    }
  }

  const content = (textParts.length > 0 ? textParts.join('\n') : raw).trim();
  if (!tokensIn) tokensIn = estimateTokens(fallbackPrompt);
  if (!tokensOut) tokensOut = estimateTokens(content);
  return {
    content,
    usage: {
      tokensIn,
      tokensOut,
      cacheReadTokens,
      cacheWriteTokens: 0,
      totalTokens: tokensIn + tokensOut + cacheReadTokens
    },
    costUsd: null,
    sessionId
  };
}

async function runHeadlessCliChatOnce(body, { repoRoot }) {
  const providerId = String(body.providerId || '');
  const transport = String(body.transport || 'cli_headless');
  const model = String(body.model || '').trim();
  const apiKey = String(body.apiKey || '').trim();
  const reasoningEffort = body.reasoningEffort ? String(body.reasoningEffort) : '';
  const extraArgs = parseExtraCliArgs(body.cliArgs);
  const timeoutMs = Math.max(5_000, Math.min(MAX_CLI_TIMEOUT_MS, Number(body.timeoutMs || DEFAULT_CLI_TIMEOUT_MS)));
  const cwd = body.workingDir && dirExists(String(body.workingDir)) ? String(body.workingDir) : repoRoot;

  const { systemPrompt, prompt } = formatMessagesForHeadlessPrompt(body.messages);
  const fullPrompt = systemPrompt ? `${systemPrompt}\n\n---\n\n${prompt}` : prompt;
  const startedAt = Date.now();

  if (providerId === 'claude_code_cli') {
    const binName = sanitizeBinaryChoice(providerId, body.cliBinary);
    const binPath = await resolveBinary(binName);
    if (!binPath) {
      const err = new Error(
        `Claude Code CLI ("${binName}") is not installed on this server. Install with: npm install -g @anthropic-ai/claude-code && claude auth login`
      );
      err.statusCode = 503;
      throw err;
    }

    const args = ['-p', prompt, '--output-format', 'json', '--permission-mode', 'dontAsk', '--no-session-persistence'];
    if (systemPrompt) {
      args.push('--append-system-prompt', systemPrompt);
    }
    if (model) {
      args.push('--model', model);
    }
    if (body.maxTurns && Number.isFinite(Number(body.maxTurns))) {
      args.push('--max-turns', String(Math.max(1, Math.min(10, Math.round(Number(body.maxTurns))))));
    } else {
      args.push('--max-turns', '2');
    }
    args.push(...extraArgs);

    const env = buildCliChildEnv('claude_code_cli', apiKey);
    const { stdout, stderr } = await execFileAsync(binPath, args, {
      cwd,
      timeout: timeoutMs,
      maxBuffer: MAX_CLI_BUFFER,
      env
    });
    const parsed = parseClaudeJsonOutput(stdout, fullPrompt);
    const latencyMs = Math.max(1, Date.now() - startedAt);
    return {
      providerId,
      model: model || 'claude-sonnet-5-6',
      content: parsed.content || firstLine(stderr),
      toolCalls: [],
      usage: parsed.usage,
      estimatedCostUsd: parsed.costUsd,
      latencyMs,
      stopReason: 'end_turn',
      runner: 'claude_code_cli',
      sessionId: parsed.sessionId
    };
  }

  if (providerId === 'codex_cli') {
    const binName = sanitizeBinaryChoice(providerId, body.cliBinary);
    const binPath = await resolveBinary(binName);
    if (!binPath) {
      const err = new Error(
        `OpenAI Codex CLI ("${binName}") is not installed on this server. Install with: npm install -g @openai/codex && codex login --device-auth`
      );
      err.statusCode = 503;
      throw err;
    }

    const args = ['exec', '--json', '--skip-git-repo-check'];
    if (model) {
      args.push('--model', model);
    }
    if (reasoningEffort && ['low', 'medium', 'high', 'xhigh'].includes(reasoningEffort)) {
      args.push('-c', `model_reasoning_effort="${reasoningEffort}"`);
    }
    args.push(...extraArgs, fullPrompt);

    const env = buildCliChildEnv('codex_cli', apiKey);
    const { stdout, stderr } = await execFileAsync(binPath, args, {
      cwd,
      timeout: timeoutMs,
      maxBuffer: MAX_CLI_BUFFER,
      env
    });
    const parsed = parseCodexJsonlOutput(stdout, fullPrompt);
    const latencyMs = Math.max(1, Date.now() - startedAt);
    return {
      providerId,
      model: model || 'gpt-6.3-astra',
      content: parsed.content || firstLine(stderr),
      toolCalls: [],
      usage: parsed.usage,
      estimatedCostUsd: parsed.costUsd,
      latencyMs,
      stopReason: 'stop',
      runner: 'codex_cli',
      sessionId: parsed.sessionId
    };
  }

  if (providerId === 'github_copilot') {
    const env = buildCliChildEnv('github_copilot', apiKey);
    const effectiveToken = apiKey || env.COPILOT_GITHUB_TOKEN || '';

    // Prefer @github/copilot-sdk when transport === 'copilot_sdk'
    if (transport === 'copilot_sdk') {
      try {
        const sdkResult = await runCopilotSdk({
          model,
          systemPrompt,
          prompt,
          apiKey: effectiveToken,
          reasoningEffort,
          timeoutMs
        });
        return {
          providerId,
          model: model || 'gpt-6.3-astra',
          toolCalls: [],
          ...sdkResult
        };
      } catch (sdkErr) {
        // Fallback to headless `copilot` CLI if available
        const fallbackBin = await resolveBinary(sanitizeBinaryChoice(providerId, body.cliBinary));
        if (!fallbackBin) {
          const err = new Error(
            `GitHub Copilot SDK failed (${sdkErr.message}) and Copilot CLI is not installed. Sign in with OAuth or install @github/copilot.`
          );
          err.statusCode = 503;
          throw err;
        }
      }
    }

    const binName = sanitizeBinaryChoice(providerId, body.cliBinary);
    const binPath = await resolveBinary(binName);
    if (!binPath) {
      const err = new Error(
        `GitHub Copilot CLI ("${binName}") is not installed on this server. Install with: npm install -g @github/copilot && copilot login (or switch Transport to Copilot SDK / GitHub Models HTTP API).`
      );
      err.statusCode = 503;
      throw err;
    }

    const copilotModel = model.replace(/^(openai|anthropic|google|meta|deepseek|xai)\//i, '');
    const args = ['-p', fullPrompt, '--output-format', 'json', '--no-ask-user', '--no-auto-update', '-s'];
    if (copilotModel) {
      args.push('--model', copilotModel);
    }
    args.push(...extraArgs);

    const { stdout, stderr } = await execFileAsync(binPath, args, {
      cwd,
      timeout: timeoutMs,
      maxBuffer: MAX_CLI_BUFFER,
      env
    });
    const parsed = parseCopilotJsonlOutput(stdout, fullPrompt);
    const latencyMs = Math.max(1, Date.now() - startedAt);
    return {
      providerId,
      model: model || 'gpt-6.3-astra',
      content: parsed.content || firstLine(stderr),
      toolCalls: [],
      usage: parsed.usage,
      estimatedCostUsd: parsed.costUsd,
      latencyMs,
      stopReason: 'stop',
      runner: 'github_copilot_cli',
      sessionId: parsed.sessionId
    };
  }

  if (providerId === 'antigravity_cli') {
    const binName = sanitizeBinaryChoice(providerId, body.cliBinary);
    const binPath = await resolveBinary(binName);
    if (!binPath) {
      const err = new Error(
        `Google Antigravity CLI ("${binName}") is not installed on this server. Install with: curl -fsSL https://antigravity.google/cli/install.sh | bash && agy`
      );
      err.statusCode = 503;
      throw err;
    }

    const args = ['-p', fullPrompt, '--output-format', 'json'];
    if (model) {
      args.push('--model', model);
    }
    if (reasoningEffort && ['low', 'medium', 'high', 'xhigh'].includes(reasoningEffort)) {
      args.push('--effort', reasoningEffort);
    }
    args.push(...extraArgs);

    const env = buildCliChildEnv('antigravity_cli', apiKey);
    const { stdout, stderr } = await execFileAsync(binPath, args, {
      cwd,
      timeout: timeoutMs,
      maxBuffer: MAX_CLI_BUFFER,
      env
    });
    const parsed = parseAntigravityJsonOutput(stdout, fullPrompt);
    const latencyMs = Math.max(1, Date.now() - startedAt);
    return {
      providerId,
      model: model || 'gemini-neon',
      content: parsed.content || firstLine(stderr),
      toolCalls: [],
      usage: parsed.usage,
      estimatedCostUsd: parsed.costUsd,
      latencyMs,
      stopReason: 'stop',
      runner: 'antigravity_cli',
      sessionId: parsed.sessionId
    };
  }

  const err = new Error(`Unsupported headless CLI provider: ${providerId}`);
  err.statusCode = 400;
  throw err;
}

export async function runHeadlessCliChat(body, ctx) {
  const providerId = String(body.providerId || '');
  // Proactive pre-call OAuth auto-refresh when token is expiring soon
  await ensureFreshCliOAuth(providerId).catch(() => {});

  try {
    return await runHeadlessCliChatOnce(body, ctx);
  } catch (err) {
    const msg = String(err?.stderr || err?.message || '');
    if (AUTH_EXPIRED_RE.test(msg)) {
      const refreshed = await refreshCliOAuth(providerId).catch(() => ({ ok: false }));
      if (refreshed?.ok) {
        return await runHeadlessCliChatOnce(body, ctx);
      }
    }
    throw err;
  }
}

function normalizeLiveModel(providerId, raw) {
  const id = String(raw.id || raw.name || raw.slug || '').trim();
  if (!id) return null;
  const displayName = String(raw.display_name || raw.friendly_name || raw.name || id).trim();
  const contextWindow = Number(
    raw.context_length ?? raw.context_window ?? raw.limits?.max_input_tokens ?? 200_000
  );
  const maxOutputTokens = Number(
    raw.top_provider?.max_completion_tokens ?? raw.max_output_tokens ?? raw.limits?.max_output_tokens ?? 32_768
  );

  // OpenRouter returns per-token USD strings in raw.pricing.{prompt,completion}
  const perTokenIn = Number(raw.pricing?.prompt);
  const perTokenOut = Number(raw.pricing?.completion);
  const inputPer1MUsd = Number.isFinite(perTokenIn) && perTokenIn >= 0 ? Number((perTokenIn * 1_000_000).toFixed(4)) : 0;
  const outputPer1MUsd = Number.isFinite(perTokenOut) && perTokenOut >= 0 ? Number((perTokenOut * 1_000_000).toFixed(4)) : 0;

  return {
    id,
    providerId,
    displayName: displayName === id ? id : `${displayName} (${id})`,
    contextWindow: Number.isFinite(contextWindow) && contextWindow > 0 ? contextWindow : 200_000,
    maxOutputTokens: Number.isFinite(maxOutputTokens) && maxOutputTokens > 0 ? maxOutputTokens : 32_768,
    supportsTools: true,
    supportsVision: Boolean(raw.architecture?.input_modalities?.includes?.('image') ?? true),
    supportsJsonMode: true,
    pricing: {
      inputPer1MUsd,
      outputPer1MUsd,
      cacheReadPer1MUsd: Number((inputPer1MUsd * 0.1).toFixed(4)),
      cacheWritePer1MUsd: inputPer1MUsd
    },
    recommendedRoles: ['generator', 'critic', 'assistant'],
    notes: raw.publisher ? `Live model · ${raw.publisher}` : 'Live synced model'
  };
}

export async function fetchLiveModelsForProvider(body) {
  const providerId = String(body.providerId || '');
  const apiKey = String(body.apiKey || '').trim();
  const baseUrl = String(body.baseUrl || '').trim().replace(/\/$/, '');

  // Antigravity CLI live model list (`agy models`)
  if (providerId === 'antigravity_cli') {
    const agyBin = await resolveBinary(sanitizeBinaryChoice('antigravity_cli', body.cliBinary));
    if (agyBin) {
      try {
        const { stdout } = await execFileAsync(agyBin, ['models'], { timeout: 6000, maxBuffer: 1024 * 1024 });
        const lines = stdout
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter((l) => l && !l.startsWith('MODEL') && !l.startsWith('---') && !l.startsWith('Available'));
        const parsed = [];
        for (const line of lines) {
          const id = line.split(/\s+/)[0];
          if (id && /^[a-z0-9][a-z0-9._:/-]+$/i.test(id)) {
            parsed.push(normalizeLiveModel(providerId, { id, display_name: line }));
          }
        }
        if (parsed.length > 0) {
          return { ok: true, source: 'agy_cli', models: parsed.filter(Boolean) };
        }
      } catch {
        // fall through to curated live note
      }
    }
    return {
      ok: true,
      source: 'builtin_dec_2026',
      models: [],
      message: 'agy binary not found on host; using built-in Dec 2026 Antigravity model catalog (Gemini Neon, Helium, Carbon, Hydrogen, Argon, Claude 5.6).'
    };
  }

  // OpenRouter public catalog (300+ models, works with or without API key)
  if (providerId === 'openrouter') {
    const url = `${baseUrl || 'https://openrouter.ai/api/v1'}/models`;
    const headers = { Accept: 'application/json' };
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(12_000) });
    if (!res.ok) {
      throw new Error(`OpenRouter models fetch failed (${res.status})`);
    }
    const json = await res.json();
    const list = Array.isArray(json?.data) ? json.data : [];
    const models = list.map((m) => normalizeLiveModel('openrouter', m)).filter(Boolean);
    return { ok: true, source: 'openrouter_live', models };
  }

  // GitHub Copilot / GitHub Models catalog (100+ live models)
  if (providerId === 'github_copilot') {
    const token = apiKey || process.env.COPILOT_GITHUB_TOKEN || process.env.GH_TOKEN || process.env.GITHUB_TOKEN || '';
    const urls = [
      'https://models.github.ai/catalog/models',
      `${baseUrl || 'https://models.github.ai/inference'}/models`
    ];
    let lastError = 'GitHub Models catalog unavailable';
    for (const url of urls) {
      try {
        const headers = {
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28'
        };
        if (token) headers.Authorization = `Bearer ${token}`;
        const res = await fetch(url, { headers, signal: AbortSignal.timeout(12_000) });
        if (!res.ok) {
          lastError = `GitHub Models HTTP ${res.status}`;
          continue;
        }
        const json = await res.json();
        const arr = Array.isArray(json) ? json : Array.isArray(json?.data) ? json.data : [];
        const models = arr.map((m) => normalizeLiveModel('github_copilot', m)).filter(Boolean);
        if (models.length > 0) {
          return { ok: true, source: 'github_models_live', models };
        }
      } catch (err) {
        lastError = err.message;
      }
    }
    throw new Error(lastError);
  }

  // Anthropic & Claude Code CLI live models
  if (providerId === 'anthropic' || providerId === 'claude_code_cli') {
    const token = apiKey || process.env.ANTHROPIC_API_KEY || '';
    if (!token) {
      return {
        ok: true,
        source: 'builtin_dec_2026',
        models: [],
        message: 'No ANTHROPIC_API_KEY supplied for /v1/models lookup; using built-in Dec 2026 Claude 5.6/4.6 catalog.'
      };
    }
    const url = `${baseUrl || 'https://api.anthropic.com/v1'}/models?limit=100`;
    const res = await fetch(url, {
      headers: {
        'x-api-key': token,
        'anthropic-version': '2023-06-01',
        Accept: 'application/json'
      },
      signal: AbortSignal.timeout(12_000)
    });
    if (!res.ok) {
      throw new Error(`Anthropic /v1/models failed (${res.status})`);
    }
    const json = await res.json();
    const list = Array.isArray(json?.data) ? json.data : [];
    const models = list.map((m) => normalizeLiveModel(providerId, m)).filter(Boolean);
    return { ok: true, source: 'anthropic_live', models };
  }

  // OpenAI, Codex CLI & Custom OpenAI-compatible (Ollama / vLLM / LM Studio)
  if (providerId === 'openai' || providerId === 'codex_cli' || providerId === 'custom_openai') {
    const isOpenAi = providerId === 'openai' || providerId === 'codex_cli';
    const fallbackUrl = isOpenAi ? 'https://api.openai.com/v1' : 'http://localhost:11434/v1';
    const targetBase = baseUrl || fallbackUrl;
    if (isOpenAi && !targetBase.startsWith('https://')) {
      throw new Error('OpenAI Base URL must use https://');
    }
    const token = apiKey || (isOpenAi ? process.env.OPENAI_API_KEY || '' : '');
    if (isOpenAi && !token) {
      return {
        ok: true,
        source: 'builtin_dec_2026',
        models: [],
        message: 'Using built-in Dec 2026 OpenAI / Codex catalog (GPT-6.3 Astra, GPT-6.2 Sol, GPT-6 Luna, o4-mini). Enter an OpenAI API key to also query /v1/models live.'
      };
    }
    const headers = { Accept: 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(`${targetBase}/models`, { headers, signal: AbortSignal.timeout(12_000) });
    if (!res.ok) {
      throw new Error(`${providerId} /models failed (${res.status})`);
    }
    const json = await res.json();
    const list = Array.isArray(json?.data) ? json.data : Array.isArray(json?.models) ? json.models : [];
    const filtered = isOpenAi
      ? list.filter((m) => {
          const id = String(m.id || '').toLowerCase();
          return (
            id.startsWith('gpt-') ||
            id.startsWith('o1') ||
            id.startsWith('o3') ||
            id.startsWith('o4') ||
            id.includes('astra') ||
            id.includes('sol') ||
            id.includes('luna') ||
            id.includes('codex')
          );
        })
      : list;
    const models = (filtered.length > 0 ? filtered : list)
      .map((m) => normalizeLiveModel(providerId, m))
      .filter(Boolean)
      .sort((a, b) => b.id.localeCompare(a.id));
    return { ok: true, source: `${providerId}_live`, models };
  }

  throw new Error(`Unsupported provider for live model discovery: ${providerId}`);
}

function parseSkillFrontmatter(mdText) {
  const m = String(mdText || '').match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!m) return { name: '', description: '' };
  const body = m[1];
  const nameMatch = body.match(/^name:\s*(.+)$/m);
  const descMatch = body.match(/^description:\s*(.+)$/m);
  return {
    name: nameMatch ? nameMatch[1].trim().replace(/^["']|["']$/g, '') : '',
    description: descMatch ? descMatch[1].trim().replace(/^["']|["']$/g, '') : ''
  };
}

function listFilesRecursive(dirPath, baseDir) {
  const results = [];
  if (!fs.existsSync(dirPath)) return results;
  for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || entry.name === '__pycache__') continue;
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      results.push(...listFilesRecursive(full, baseDir));
    } else if (entry.isFile()) {
      results.push(path.relative(baseDir, full).replace(/\\/g, '/'));
    }
  }
  return results.sort();
}

/**
 * Lists frozen, locally audited AI assistant skills from `<repoRoot>/.agents/skills/`.
 * Never contacts GitHub or auto-updates to prevent remote prompt-injection drift.
 */
export function listVendoredAiSkills(repoRoot) {
  const skillsRoot = path.join(repoRoot, '.agents', 'skills');
  let provenance = null;
  const provPath = path.join(skillsRoot, 'PROVENANCE.json');
  if (fs.existsSync(provPath)) {
    try {
      provenance = JSON.parse(fs.readFileSync(provPath, 'utf8'));
    } catch {
      provenance = null;
    }
  }

  const provByName = new Map(
    (Array.isArray(provenance?.skills) ? provenance.skills : []).map((s) => [s.name, s])
  );

  const skills = [];
  if (fs.existsSync(skillsRoot)) {
    for (const entry of fs.readdirSync(skillsRoot, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
      const skillDir = path.join(skillsRoot, entry.name);
      const skillMdPath = path.join(skillDir, 'SKILL.md');
      if (!fs.existsSync(skillMdPath)) continue;
      const md = fs.readFileSync(skillMdPath, 'utf8');
      const fm = parseSkillFrontmatter(md);
      const meta = provByName.get(entry.name);
      const scripts = listFilesRecursive(path.join(skillDir, 'scripts'), skillDir);
      const references = listFilesRecursive(path.join(skillDir, 'references'), skillDir);
      skills.push({
        name: fm.name || entry.name,
        slug: entry.name,
        description: fm.description || '',
        sourceRepo: provenance?.sourceRepo || 'local',
        license: provenance?.license || 'MIT',
        pinnedCommit: provenance?.pinnedCommit || null,
        autoUpdate: false,
        audited: provenance?.securityAudit?.status === 'PASSED',
        files: meta?.files ?? listFilesRecursive(skillDir, skillDir).length,
        scriptsCount: scripts.length,
        referencesCount: references.length,
        treeSha256: meta?.treeSha256 || null,
        skillPath: `.agents/skills/${entry.name}/SKILL.md`
      });
    }
  }

  return {
    skillsDir: '.agents/skills',
    autoUpdate: false,
    autoUpdatePolicy:
      provenance?.autoUpdatePolicy ||
      'DISABLED — Frozen local snapshot only. Never auto-sync remote skills.',
    provenance,
    skills
  };
}

export function getVendoredAiSkill(repoRoot, rawName) {
  const safeName = String(rawName || '').trim();
  if (!safeName || !/^[a-zA-Z0-9_-]+$/.test(safeName)) {
    return null;
  }
  const skillsRoot = path.join(repoRoot, '.agents', 'skills');
  const skillDir = path.resolve(skillsRoot, safeName);
  if (!skillDir.startsWith(path.resolve(skillsRoot) + path.sep)) {
    return null;
  }
  const skillMdPath = path.join(skillDir, 'SKILL.md');
  if (!fs.existsSync(skillMdPath)) return null;

  const skillMd = fs.readFileSync(skillMdPath, 'utf8');
  const fm = parseSkillFrontmatter(skillMd);
  const catalog = listVendoredAiSkills(repoRoot);
  const summary = catalog.skills.find((s) => s.slug === safeName || s.name === safeName) || null;
  return {
    ...summary,
    name: fm.name || safeName,
    slug: safeName,
    description: fm.description || '',
    autoUpdate: false,
    scripts: listFilesRecursive(path.join(skillDir, 'scripts'), skillDir),
    references: listFilesRecursive(path.join(skillDir, 'references'), skillDir),
    skillMd
  };
}

/**
 * Shared HTTP route handler for `/api/ai/skills*` and `/api/ai/oauth/*`
 * mounted by both production `server.mjs` and dev `vite.config.ts`.
 */
export async function handleAiOAuthAndSkillsRequest(
  req,
  res,
  { pathname, authService, readJsonBody, sendJson, recordTelemetry, repoRoot }
) {
  // 1. Frozen Vendored AI Skills Repo (read-only, zero GitHub auto-updates)
  if (pathname === '/api/ai/skills' && req.method === 'GET') {
    const auth = authService.requireAuth(req, res, { minRole: 'viewer', scope: 'studio:read' });
    if (!auth) return true;
    sendJson(res, 200, listVendoredAiSkills(repoRoot));
    return true;
  }

  if (pathname.startsWith('/api/ai/skills/') && req.method === 'GET') {
    const auth = authService.requireAuth(req, res, { minRole: 'viewer', scope: 'studio:read' });
    if (!auth) return true;
    const skillName = decodeURIComponent(pathname.slice('/api/ai/skills/'.length));
    const detail = getVendoredAiSkill(repoRoot, skillName);
    if (!detail) {
      sendJson(res, 404, { error: `Vendored skill "${skillName}" not found.` });
      return true;
    }
    sendJson(res, 200, detail);
    return true;
  }

  // 2. CLI OAuth Status, Device-Code / Browser Login, Encrypted Token Vault & Auto-Refresh
  if (!pathname.startsWith('/api/ai/oauth')) {
    return false;
  }

  const startedAt = Date.now();
  const isMutation = req.method === 'POST';
  const auth = authService.requireAuth(req, res, {
    minRole: isMutation ? 'creator' : 'viewer',
    scope: isMutation ? 'studio:write' : 'studio:read'
  });
  if (!auth) return true;

  const subPath = pathname.slice('/api/ai/oauth'.length);
  let reqBody = null;

  try {
    if (req.method === 'GET' && (subPath === '/status' || subPath === '')) {
      const status = await getAllCliOAuthStatus();
      sendJson(res, 200, status);
      return true;
    }

    if (req.method === 'GET' && subPath.startsWith('/flow/')) {
      const flowId = decodeURIComponent(subPath.slice('/flow/'.length));
      const flow = getCliOAuthFlow(flowId);
      if (!flow) {
        sendJson(res, 404, { error: 'OAuth flow not found or expired.' });
        return true;
      }
      sendJson(res, 200, flow);
      return true;
    }

    if (req.method === 'POST' && subPath === '/start') {
      reqBody = await readJsonBody(req);
      const flow = await startCliOAuthFlow(String(reqBody.providerId || ''), {
        mode: reqBody.mode ? String(reqBody.mode) : undefined
      });
      recordTelemetry?.({
        req,
        auth,
        pathname,
        category: 'ai',
        successEventType: 'provider_status',
        statusCode: 200,
        startedAt,
        requestPayload: reqBody,
        responsePayload: { flowId: flow.flowId, providerId: flow.providerId, state: flow.state }
      });
      sendJson(res, 200, flow);
      return true;
    }

    if (req.method === 'POST' && subPath === '/submit-code') {
      reqBody = await readJsonBody(req);
      const flow = await submitCliOAuthCode(String(reqBody.flowId || ''), String(reqBody.code || ''));
      sendJson(res, 200, flow);
      return true;
    }

    if (req.method === 'POST' && subPath === '/cancel') {
      reqBody = await readJsonBody(req);
      sendJson(res, 200, cancelCliOAuthFlow(String(reqBody.flowId || '')));
      return true;
    }

    if (req.method === 'POST' && subPath === '/refresh') {
      reqBody = await readJsonBody(req);
      const providerId = String(reqBody.providerId || '');
      const result = await refreshCliOAuth(providerId);
      const status = await inspectSingleCliOAuthStatus(providerId);
      const code = result.ok ? 200 : 400;
      recordTelemetry?.({
        req,
        auth,
        pathname,
        category: 'ai',
        successEventType: 'provider_status',
        statusCode: code,
        startedAt,
        requestPayload: { providerId },
        responsePayload: { ok: result.ok, method: result.method, health: status.health }
      });
      sendJson(res, code, { ...result, status });
      return true;
    }

    if (req.method === 'POST' && subPath === '/save-token') {
      reqBody = await readJsonBody(req);
      const providerId = String(reqBody.providerId || '');
      const status = await saveCliOAuthToken(providerId, String(reqBody.token || ''), reqBody.label);
      recordTelemetry?.({
        req,
        auth,
        pathname,
        category: 'ai',
        successEventType: 'provider_status',
        statusCode: 200,
        startedAt,
        requestPayload: { providerId, hasToken: true },
        responsePayload: { authenticated: status.authenticated, health: status.health }
      });
      sendJson(res, 200, { ok: true, status });
      return true;
    }

    if (req.method === 'POST' && subPath === '/settings') {
      reqBody = await readJsonBody(req);
      const providerId = String(reqBody.providerId || '');
      const status = await setCliOAuthAutoRefresh(providerId, Boolean(reqBody.autoRefreshEnabled));
      sendJson(res, 200, { ok: true, status });
      return true;
    }

    if (req.method === 'POST' && subPath === '/logout') {
      reqBody = await readJsonBody(req);
      const providerId = String(reqBody.providerId || '');
      const status = await logoutCliOAuth(providerId);
      sendJson(res, 200, { ok: true, status });
      return true;
    }

    sendJson(res, 404, { error: 'Unknown AI OAuth route' });
    return true;
  } catch (err) {
    const errBody = { ok: false, error: err.message };
    recordTelemetry?.({
      req,
      auth,
      pathname,
      category: 'ai',
      successEventType: 'api_error',
      statusCode: 400,
      startedAt,
      requestPayload: reqBody,
      responsePayload: errBody
    });
    sendJson(res, 400, errBody);
    return true;
  }
}
