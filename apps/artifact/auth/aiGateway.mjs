import { execFile } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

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
  const home = os.homedir();
  const [claude, copilot, agy, copilotSdk] = await Promise.all([
    probeBinaryVersion(process.env.CLAUDE_CLI_BIN || 'claude', ['--version']),
    probeBinaryVersion(process.env.COPILOT_CLI_BIN || 'copilot', ['--version']),
    probeBinaryVersion(process.env.AGY_CLI_BIN || 'agy', ['--version']),
    probeCopilotSdk()
  ]);

  const status = {
    checkedAt: new Date().toISOString(),
    claude_code_cli: {
      ...claude,
      hasAuthSession: dirExists(path.join(home, '.claude')) || Boolean(process.env.ANTHROPIC_API_KEY),
      installHint: 'npm install -g @anthropic-ai/claude-code && claude login'
    },
    github_copilot: {
      ...copilot,
      sdkInstalled: copilotSdk.installed,
      hasAuthSession:
        dirExists(path.join(home, '.copilot')) ||
        Boolean(process.env.COPILOT_GITHUB_TOKEN || process.env.GH_TOKEN || process.env.GITHUB_TOKEN),
      installHint: 'npm install -g @github/copilot && copilot login (or @github/copilot-sdk)'
    },
    antigravity_cli: {
      ...agy,
      hasAuthSession:
        dirExists(path.join(home, '.config', 'agy')) ||
        dirExists(path.join(home, '.antigravity')) ||
        Boolean(process.env.GEMINI_API_KEY || process.env.GOOGLE_APPLICATION_CREDENTIALS),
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

export async function runHeadlessCliChat(body, { repoRoot }) {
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
        `Claude Code CLI ("${binName}") is not installed on this server. Install with: npm install -g @anthropic-ai/claude-code && claude login`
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

    const env = { ...process.env };
    if (apiKey) env.ANTHROPIC_API_KEY = apiKey;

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

  if (providerId === 'github_copilot') {
    // Prefer @github/copilot-sdk when transport === 'copilot_sdk'
    if (transport === 'copilot_sdk') {
      try {
        const sdkResult = await runCopilotSdk({
          model,
          systemPrompt,
          prompt,
          apiKey,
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
            `GitHub Copilot SDK failed (${sdkErr.message}) and Copilot CLI is not installed. Authenticate Copilot CLI or install @github/copilot.`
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

    const env = { ...process.env, COPILOT_AUTO_UPDATE: 'false' };
    if (apiKey) env.COPILOT_GITHUB_TOKEN = apiKey;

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

    const env = { ...process.env };
    if (apiKey) env.GEMINI_API_KEY = apiKey;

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

  // OpenAI & Custom OpenAI-compatible (Ollama / vLLM / LM Studio)
  if (providerId === 'openai' || providerId === 'custom_openai') {
    const fallbackUrl = providerId === 'openai' ? 'https://api.openai.com/v1' : 'http://localhost:11434/v1';
    const targetBase = baseUrl || fallbackUrl;
    if (providerId === 'openai' && !targetBase.startsWith('https://')) {
      throw new Error('OpenAI Base URL must use https://');
    }
    const token = apiKey || (providerId === 'openai' ? process.env.OPENAI_API_KEY || '' : '');
    if (providerId === 'openai' && !token) {
      throw new Error('Enter an OpenAI API key first to fetch live models from /v1/models.');
    }
    const headers = { Accept: 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(`${targetBase}/models`, { headers, signal: AbortSignal.timeout(12_000) });
    if (!res.ok) {
      throw new Error(`${providerId} /models failed (${res.status})`);
    }
    const json = await res.json();
    const list = Array.isArray(json?.data) ? json.data : Array.isArray(json?.models) ? json.models : [];
    const filtered =
      providerId === 'openai'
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
