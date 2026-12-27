import crypto from 'node:crypto';

export const AVAILABLE_NOTIFICATION_EVENTS = Object.freeze([
  Object.freeze({ id: 'character_done', label: 'Character Generated / Ready', category: 'studio', defaultSeverity: 'info' }),
  Object.freeze({ id: 'asset_generated', label: '3D / GNM Asset Generated', category: 'provider', defaultSeverity: 'info' }),
  Object.freeze({ id: 'rig_done', label: 'Auto-Rigging Completed', category: 'provider', defaultSeverity: 'info' }),
  Object.freeze({ id: 'asset_exported', label: 'Asset Exported (GLB / STL / 2D)', category: 'studio', defaultSeverity: 'info' }),
  Object.freeze({ id: 'critique_finished', label: 'AI Critique Loop Finished', category: 'ai', defaultSeverity: 'info' }),
  Object.freeze({ id: 'api_error', label: 'API / Provider Error', category: 'provider', defaultSeverity: 'error' }),
  Object.freeze({ id: 'threshold_exceeded', label: 'Token / Spend Threshold Exceeded', category: 'ai', defaultSeverity: 'warning' }),
  Object.freeze({ id: 'auth_login', label: 'User Sign-In', category: 'auth', defaultSeverity: 'info' }),
  Object.freeze({ id: 'auth_failed', label: 'Failed Login / MFA Attempt', category: 'auth', defaultSeverity: 'warning' }),
  Object.freeze({ id: 'user_changed', label: 'User / Role / Settings Changed', category: 'admin', defaultSeverity: 'info' }),
  Object.freeze({ id: 'token_created', label: 'API / MCP Token Created or Revoked', category: 'auth', defaultSeverity: 'info' })
]);

export const VALID_NOTIFICATION_CHANNELS = Object.freeze(['webhook', 'slack', 'discord', 'ntfy', 'in_app']);
export const VALID_SEVERITIES = Object.freeze(['info', 'warning', 'error']);

const EVENT_LABEL_MAP = new Map(AVAILABLE_NOTIFICATION_EVENTS.map((ev) => [ev.id, ev.label]));

const SENSITIVE_KEY_RE = /^(?:.*(?:password|passwd|secret|token|authorization|apikey|api_key|cookie|credential)|.*totp(?:_?secret|_?pending|_?code)?|.*recovery_?codes?)$/i;
const SAFE_STATUS_KEYS = new Set(['totpenabled', 'passkeycount', 'recoverycodesremaining', 'usedrecoverycode', 'tokenprefix', 'tokenid']);
const INLINE_BEARER_RE = /\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi;
const INLINE_PAT_RE = /\bms_pat_[A-Za-z0-9_-]{8,}/g;

const MAX_PAYLOAD_JSON_BYTES = 16 * 1024;
const MAX_AUDIT_ROWS = 5000;
const MAX_DELIVERY_ROWS = 2000;
const DISPATCH_TIMEOUT_MS = 6000;

const SEVERITY_RANK = Object.freeze({
  info: 1,
  warning: 2,
  error: 3
});

export function severityRank(severity) {
  return SEVERITY_RANK[String(severity || 'info').toLowerCase()] || 1;
}

export function normalizeSeverity(severity) {
  const s = String(severity || 'info').toLowerCase();
  return VALID_SEVERITIES.includes(s) ? s : 'info';
}

function sanitizeStringValue(str, maxStringLen) {
  const masked = str.replace(INLINE_BEARER_RE, 'Bearer [REDACTED]').replace(INLINE_PAT_RE, 'ms_pat_[REDACTED]');
  if (masked.length > maxStringLen) {
    return `${masked.slice(0, maxStringLen)}... [truncated]`;
  }
  return masked;
}

function cloneAndRedact(value, opts, depth, seen) {
  if (value === null || value === undefined) return value;

  const t = typeof value;
  if (t === 'string') {
    return sanitizeStringValue(value, opts.maxStringLen);
  }
  if (t === 'number') {
    return Number.isFinite(value) ? value : String(value);
  }
  if (t === 'boolean') {
    return value;
  }
  if (t === 'bigint') {
    return value.toString();
  }
  if (t === 'function' || t === 'symbol') {
    return `[${t}]`;
  }

  if (Buffer.isBuffer(value) || ArrayBuffer.isView(value)) {
    return `[Binary ${value.byteLength} bytes]`;
  }
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString();
  }
  if (value instanceof Error) {
    return {
      name: value.name,
      message: sanitizeStringValue(String(value.message || ''), opts.maxStringLen)
    };
  }

  if (depth >= opts.maxDepth) {
    return '[MAX_DEPTH]';
  }
  if (seen.has(value)) {
    return '[CIRCULAR]';
  }
  seen.add(value);

  try {
    if (Array.isArray(value)) {
      const limit = Math.min(value.length, opts.maxArrayItems);
      const out = [];
      for (let i = 0; i < limit; i++) {
        out.push(cloneAndRedact(value[i], opts, depth + 1, seen));
      }
      if (value.length > limit) {
        out.push(`... [${value.length - limit} more items truncated]`);
      }
      return out;
    }

    const keys = Object.keys(value);
    const keyLimit = Math.min(keys.length, opts.maxObjectKeys);
    const out = {};
    for (let i = 0; i < keyLimit; i++) {
      const k = keys[i];
      const lowerKey = k.toLowerCase();
      if (!SAFE_STATUS_KEYS.has(lowerKey) && SENSITIVE_KEY_RE.test(lowerKey)) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = cloneAndRedact(value[k], opts, depth + 1, seen);
      }
    }
    if (keys.length > keyLimit) {
      out._truncatedKeys = keys.length - keyLimit;
    }
    return out;
  } finally {
    seen.delete(value);
  }
}

export function redactPayload(value, maxBytes = MAX_PAYLOAD_JSON_BYTES) {
  if (value === undefined) return undefined;
  if (value === null) return null;

  const passes = [
    { maxStringLen: 2048, maxArrayItems: 100, maxObjectKeys: 100, maxDepth: 10 },
    { maxStringLen: 512, maxArrayItems: 30, maxObjectKeys: 50, maxDepth: 8 },
    { maxStringLen: 160, maxArrayItems: 12, maxObjectKeys: 25, maxDepth: 6 }
  ];

  let redacted;
  let serialized = '';

  for (const pass of passes) {
    redacted = cloneAndRedact(value, pass, 0, new WeakSet());
    try {
      serialized = JSON.stringify(redacted) ?? '';
    } catch {
      serialized = '';
    }
    if (Buffer.byteLength(serialized, 'utf8') <= maxBytes) {
      return redacted;
    }
  }

  const previewLimit = Math.max(256, maxBytes - 256);
  return {
    _truncated: true,
    originalBytes: Buffer.byteLength(serialized, 'utf8'),
    preview: `${serialized.slice(0, previewLimit)}... [truncated]`
  };
}

function serializeRedactedPayload(value, maxBytes = MAX_PAYLOAD_JSON_BYTES) {
  if (value === undefined || value === null) return null;
  const redacted = redactPayload(value, maxBytes);
  try {
    const json = JSON.stringify(redacted);
    if (!json) return null;
    if (Buffer.byteLength(json, 'utf8') <= maxBytes) {
      return json;
    }
    return JSON.stringify({
      _truncated: true,
      preview: `${json.slice(0, Math.max(256, maxBytes - 160))}... [truncated]`
    });
  } catch {
    return null;
  }
}

function safeJsonParse(raw, fallback = null) {
  if (raw === null || raw === undefined || raw === '') return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function createValidationError(message) {
  const err = new Error(message);
  err.statusCode = 400;
  return err;
}

function validateEndpointUrl(urlStr, channel) {
  if (channel === 'in_app') return null;
  const clean = String(urlStr || '').trim();
  if (!clean) {
    throw createValidationError(`Endpoint URL is required for '${channel}' notification profiles`);
  }
  let parsed;
  try {
    parsed = new URL(clean);
  } catch {
    throw createValidationError('Endpoint URL must be a valid http:// or https:// URL');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw createValidationError('Endpoint URL must use http:// or https:// protocol');
  }
  return parsed.toString();
}

function validateHeaders(headers) {
  if (headers === undefined || headers === null) return {};
  if (typeof headers !== 'object' || Array.isArray(headers)) {
    throw createValidationError('Headers must be a key-value object');
  }
  const clean = {};
  for (const [k, v] of Object.entries(headers)) {
    const key = String(k || '').trim();
    if (!key) continue;
    if (key.length > 128) throw createValidationError(`Header name too long: ${key.slice(0, 32)}`);
    clean[key] = String(v ?? '').slice(0, 2048);
  }
  return clean;
}

function validateEvents(events) {
  if (events === undefined || events === null) return [];
  if (!Array.isArray(events)) {
    throw createValidationError('Events must be an array of event identifiers');
  }
  const out = [];
  const seen = new Set();
  for (const item of events) {
    const id = String(item || '').trim();
    if (!id) continue;
    if (id.length > 80 || (id !== '*' && !/^[a-zA-Z0-9._-]+$/.test(id))) {
      throw createValidationError(`Invalid event identifier: ${id}`);
    }
    if (!seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  }
  return out;
}

function initTelemetrySchema(sqlite) {
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS event_audit_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_type TEXT NOT NULL,
      category TEXT NOT NULL,
      severity TEXT NOT NULL DEFAULT 'info',
      actor_user_id TEXT,
      actor_username TEXT,
      method TEXT,
      path TEXT,
      status_code INTEGER,
      duration_ms INTEGER,
      request_payload_json TEXT,
      response_payload_json TEXT,
      ip TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS notification_profiles (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      channel TEXT NOT NULL CHECK(channel IN ('webhook','slack','discord','ntfy','in_app')),
      enabled INTEGER NOT NULL DEFAULT 1,
      endpoint_url TEXT,
      headers_json TEXT NOT NULL DEFAULT '{}',
      events_json TEXT NOT NULL DEFAULT '[]',
      min_severity TEXT NOT NULL DEFAULT 'info' CHECK(min_severity IN ('info','warning','error')),
      cooldown_sec INTEGER NOT NULL DEFAULT 0,
      last_triggered_at TEXT,
      last_status TEXT,
      last_error TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS notification_deliveries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      profile_id TEXT,
      profile_name TEXT NOT NULL,
      channel TEXT NOT NULL,
      event_type TEXT NOT NULL,
      severity TEXT NOT NULL,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      payload_json TEXT,
      status TEXT NOT NULL,
      http_status INTEGER,
      error TEXT,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_event_audit_created_at ON event_audit_log(created_at);
    CREATE INDEX IF NOT EXISTS idx_event_audit_category ON event_audit_log(category);
    CREATE INDEX IF NOT EXISTS idx_event_audit_severity ON event_audit_log(severity);
    CREATE INDEX IF NOT EXISTS idx_event_audit_event_type ON event_audit_log(event_type);
    CREATE INDEX IF NOT EXISTS idx_notification_deliveries_created_at ON notification_deliveries(created_at);
    CREATE INDEX IF NOT EXISTS idx_notification_deliveries_profile_id ON notification_deliveries(profile_id);
  `);
}

function formatAuditEvent(row) {
  return {
    id: row.id,
    eventType: row.event_type,
    category: row.category,
    severity: row.severity,
    actorUserId: row.actor_user_id || null,
    actorUsername: row.actor_username || null,
    method: row.method || null,
    path: row.path || null,
    statusCode: row.status_code !== null && row.status_code !== undefined ? Number(row.status_code) : null,
    durationMs: row.duration_ms !== null && row.duration_ms !== undefined ? Number(row.duration_ms) : null,
    requestPayload: safeJsonParse(row.request_payload_json, null),
    responsePayload: safeJsonParse(row.response_payload_json, null),
    ip: row.ip || null,
    createdAt: row.created_at
  };
}

function formatProfile(row) {
  if (!row) return null;
  const parsedHeaders = safeJsonParse(row.headers_json, {});
  const parsedEvents = safeJsonParse(row.events_json, []);
  return {
    id: row.id,
    name: row.name,
    channel: row.channel,
    enabled: Boolean(row.enabled),
    endpointUrl: row.endpoint_url || '',
    headers: parsedHeaders && typeof parsedHeaders === 'object' && !Array.isArray(parsedHeaders) ? parsedHeaders : {},
    events: Array.isArray(parsedEvents) ? parsedEvents : [],
    minSeverity: row.min_severity || 'info',
    cooldownSec: Number(row.cooldown_sec || 0),
    lastTriggeredAt: row.last_triggered_at || null,
    lastStatus: row.last_status || null,
    lastError: row.last_error || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  };
}

function formatDelivery(row) {
  if (!row) return null;
  return {
    id: row.id,
    profileId: row.profile_id || null,
    profileName: row.profile_name,
    channel: row.channel,
    eventType: row.event_type,
    severity: row.severity,
    title: row.title,
    message: row.message,
    payload: safeJsonParse(row.payload_json, null),
    status: row.status,
    httpStatus: row.http_status !== null && row.http_status !== undefined ? Number(row.http_status) : null,
    error: row.error || null,
    createdAt: row.created_at
  };
}

export function createTelemetryService(sqliteDb) {
  if (!sqliteDb) {
    throw new Error('createTelemetryService requires a DatabaseSync instance');
  }

  initTelemetrySchema(sqliteDb);

  const nowIso = () => new Date().toISOString();

  // Prepared statements
  const stmtInsertAuditEvent = sqliteDb.prepare(`
    INSERT INTO event_audit_log (
      event_type, category, severity, actor_user_id, actor_username,
      method, path, status_code, duration_ms, request_payload_json,
      response_payload_json, ip, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const stmtPruneAuditEvents = sqliteDb.prepare(`
    DELETE FROM event_audit_log
    WHERE id <= (SELECT id FROM event_audit_log ORDER BY id DESC LIMIT 1 OFFSET ${MAX_AUDIT_ROWS})
  `);

  const stmtCountProfiles = sqliteDb.prepare('SELECT COUNT(*) AS count FROM notification_profiles');
  const stmtListProfiles = sqliteDb.prepare('SELECT * FROM notification_profiles ORDER BY created_at ASC');
  const stmtListEnabledProfiles = sqliteDb.prepare(
    'SELECT * FROM notification_profiles WHERE enabled = 1 ORDER BY created_at ASC'
  );
  const stmtGetProfileById = sqliteDb.prepare('SELECT * FROM notification_profiles WHERE id = ? LIMIT 1');
  const stmtInsertProfile = sqliteDb.prepare(`
    INSERT INTO notification_profiles (
      id, name, channel, enabled, endpoint_url, headers_json, events_json,
      min_severity, cooldown_sec, last_triggered_at, last_status, last_error, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, NULL, ?, ?)
  `);
  const stmtDeleteProfile = sqliteDb.prepare('DELETE FROM notification_profiles WHERE id = ?');
  const stmtUpdateProfileTrigger = sqliteDb.prepare(`
    UPDATE notification_profiles
    SET last_triggered_at = ?, last_status = ?, last_error = ?, updated_at = ?
    WHERE id = ?
  `);

  const stmtInsertDelivery = sqliteDb.prepare(`
    INSERT INTO notification_deliveries (
      profile_id, profile_name, channel, event_type, severity, title, message,
      payload_json, status, http_status, error, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const stmtGetDeliveryById = sqliteDb.prepare('SELECT * FROM notification_deliveries WHERE id = ? LIMIT 1');
  const stmtListDeliveries = sqliteDb.prepare('SELECT * FROM notification_deliveries ORDER BY id DESC LIMIT ?');
  const stmtPruneDeliveries = sqliteDb.prepare(`
    DELETE FROM notification_deliveries
    WHERE id <= (SELECT id FROM notification_deliveries ORDER BY id DESC LIMIT 1 OFFSET ${MAX_DELIVERY_ROWS})
  `);

  // Seed default enabled in_app notification profile on first boot if empty
  if (Number(stmtCountProfiles.get().count || 0) === 0) {
    const ts = nowIso();
    stmtInsertProfile.run(
      crypto.randomUUID(),
      'Studio In-App Alerts',
      'in_app',
      1,
      null,
      '{}',
      JSON.stringify([
        'character_done',
        'asset_generated',
        'rig_done',
        'critique_finished',
        'api_error',
        'threshold_exceeded',
        'auth_failed'
      ]),
      'info',
      0,
      ts,
      ts
    );
  }

  function recordAuditEvent({
    eventType,
    category = 'studio',
    severity = 'info',
    actorUserId = null,
    actorUsername = null,
    method = null,
    path = null,
    statusCode = null,
    durationMs = null,
    requestPayload = null,
    responsePayload = null,
    ip = null
  }) {
    const safeEventType = String(eventType || 'studio_event').trim().slice(0, 80) || 'studio_event';
    const safeCategory = String(category || 'studio').trim().slice(0, 40) || 'studio';
    const safeSeverity = normalizeSeverity(severity);
    const reqJson = serializeRedactedPayload(requestPayload);
    const resJson = serializeRedactedPayload(responsePayload);
    const ts = nowIso();

    const res = stmtInsertAuditEvent.run(
      safeEventType,
      safeCategory,
      safeSeverity,
      actorUserId ? String(actorUserId) : null,
      actorUsername ? String(actorUsername).slice(0, 128) : null,
      method ? String(method).toUpperCase().slice(0, 16) : null,
      path ? String(path).slice(0, 512) : null,
      statusCode !== null && statusCode !== undefined && Number.isFinite(Number(statusCode))
        ? Math.round(Number(statusCode))
        : null,
      durationMs !== null && durationMs !== undefined && Number.isFinite(Number(durationMs))
        ? Math.max(0, Math.round(Number(durationMs)))
        : null,
      reqJson,
      resJson,
      ip ? String(ip).slice(0, 128) : null,
      ts
    );

    try {
      stmtPruneAuditEvents.run();
    } catch {
      // Non-fatal prune guard
    }

    return Number(res.lastInsertRowid);
  }

  function persistDeliveryAndStatus(profile, alert, { status, httpStatus = null, error = null }) {
    const ts = nowIso();
    const payloadJson = serializeRedactedPayload(alert.payload);
    const ins = stmtInsertDelivery.run(
      profile.id,
      profile.name,
      profile.channel,
      alert.eventType,
      alert.severity,
      String(alert.title || alert.eventType).slice(0, 200),
      String(alert.message || '').slice(0, 1500),
      payloadJson,
      status,
      httpStatus,
      error ? String(error).slice(0, 500) : null,
      ts
    );

    try {
      stmtUpdateProfileTrigger.run(ts, status, error ? String(error).slice(0, 500) : null, ts, profile.id);
    } catch {
      // Ignore if profile was concurrently deleted
    }

    try {
      stmtPruneDeliveries.run();
    } catch {
      // Non-fatal prune guard
    }

    return formatDelivery(stmtGetDeliveryById.get(Number(ins.lastInsertRowid)));
  }

  async function dispatchToProfile(profile, alert) {
    if (profile.channel === 'in_app') {
      return persistDeliveryAndStatus(profile, alert, { status: 'logged', httpStatus: null, error: null });
    }

    const endpoint = String(profile.endpointUrl || '').trim();
    if (!endpoint) {
      return persistDeliveryAndStatus(profile, alert, {
        status: 'failed',
        httpStatus: null,
        error: 'Missing endpoint_url for notification profile'
      });
    }

    const customHeaders = profile.headers && typeof profile.headers === 'object' ? profile.headers : {};
    const sevUpper = alert.severity.toUpperCase();
    const safePayload = redactPayload(alert.payload);

    let headers = {
      'User-Agent': 'ModelScaper-Alerts/1.0',
      ...customHeaders
    };
    let body;

    if (profile.channel === 'webhook') {
      headers = { 'Content-Type': 'application/json; charset=utf-8', ...headers };
      body = JSON.stringify({
        eventType: alert.eventType,
        severity: alert.severity,
        title: alert.title,
        message: alert.message,
        actor: alert.actor,
        timestamp: alert.timestamp,
        payload: safePayload
      });
    } else if (profile.channel === 'slack') {
      headers = { 'Content-Type': 'application/json; charset=utf-8', ...headers };
      body = JSON.stringify({
        text: `[ModelScaper · ${sevUpper}] ${alert.title}: ${alert.message}`
      });
    } else if (profile.channel === 'discord') {
      headers = { 'Content-Type': 'application/json; charset=utf-8', ...headers };
      body = JSON.stringify({
        content: `**[ModelScaper · ${sevUpper}] ${alert.title}**\n${alert.message}`
      });
    } else if (profile.channel === 'ntfy') {
      const priority = alert.severity === 'error' ? 'urgent' : alert.severity === 'warning' ? 'high' : 'default';
      headers = {
        'Content-Type': 'text/plain; charset=utf-8',
        Title: `[ModelScaper · ${sevUpper}] ${alert.title}`.replace(/[\r\n]+/g, ' ').slice(0, 180),
        Priority: priority,
        ...headers
      };
      body = alert.message || alert.title;
    } else {
      return persistDeliveryAndStatus(profile, alert, {
        status: 'failed',
        httpStatus: null,
        error: `Unsupported channel: ${profile.channel}`
      });
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), DISPATCH_TIMEOUT_MS);
    if (typeof timer.unref === 'function') timer.unref();

    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers,
        body,
        signal: controller.signal
      });
      if (res.ok) {
        return persistDeliveryAndStatus(profile, alert, {
          status: 'sent',
          httpStatus: res.status,
          error: null
        });
      }
      let respSnippet = '';
      try {
        respSnippet = (await res.text()).trim().slice(0, 240);
      } catch {
        respSnippet = '';
      }
      return persistDeliveryAndStatus(profile, alert, {
        status: 'failed',
        httpStatus: res.status,
        error: respSnippet ? `HTTP ${res.status}: ${respSnippet}` : `HTTP ${res.status}`
      });
    } catch (err) {
      const message =
        err && err.name === 'AbortError'
          ? `Request timed out after ${Math.round(DISPATCH_TIMEOUT_MS / 1000)}s`
          : String(err?.message || err || 'Network dispatch error');
      return persistDeliveryAndStatus(profile, alert, {
        status: 'failed',
        httpStatus: null,
        error: message
      });
    } finally {
      clearTimeout(timer);
    }
  }

  function emitStudioEvent({
    eventType,
    category = 'studio',
    severity = 'info',
    title = '',
    message = '',
    actorUserId = null,
    actorUsername = null,
    method = null,
    path = null,
    statusCode = null,
    durationMs = null,
    requestPayload = null,
    responsePayload = null,
    ip = null
  }) {
    const safeEventType = String(eventType || 'studio_event').trim().slice(0, 80) || 'studio_event';
    const safeSeverity = normalizeSeverity(severity);

    const auditId = recordAuditEvent({
      eventType: safeEventType,
      category,
      severity: safeSeverity,
      actorUserId,
      actorUsername,
      method,
      path,
      statusCode,
      durationMs,
      requestPayload,
      responsePayload,
      ip
    });

    const resolvedTitle =
      String(title || '').trim().slice(0, 200) ||
      EVENT_LABEL_MAP.get(safeEventType) ||
      safeEventType;
    const resolvedMessage =
      String(message || '').trim().slice(0, 1500) ||
      `${resolvedTitle}${actorUsername ? ` (by ${actorUsername})` : ''}${path ? ` on ${method || 'EVENT'} ${path}` : ''}`;

    const alert = {
      eventType: safeEventType,
      severity: safeSeverity,
      title: resolvedTitle,
      message: resolvedMessage,
      actor: actorUsername || 'system',
      timestamp: nowIso(),
      payload: {
        auditId,
        category,
        method,
        path,
        statusCode,
        durationMs,
        requestPayload: redactPayload(requestPayload),
        responsePayload: redactPayload(responsePayload)
      }
    };

    const nowMs = Date.now();
    const enabledProfiles = stmtListEnabledProfiles.all().map(formatProfile);
    let matchedCount = 0;

    for (const profile of enabledProfiles) {
      const subscribes = profile.events.includes('*') || profile.events.includes(safeEventType);
      if (!subscribes) continue;
      if (severityRank(safeSeverity) < severityRank(profile.minSeverity)) continue;

      if (profile.cooldownSec > 0 && profile.lastTriggeredAt) {
        const lastMs = Date.parse(profile.lastTriggeredAt);
        if (Number.isFinite(lastMs) && nowMs - lastMs < profile.cooldownSec * 1000) {
          continue;
        }
      }

      matchedCount += 1;

      if (profile.channel === 'in_app') {
        // Record in-app alerts immediately so notification feeds are synchronously consistent
        persistDeliveryAndStatus(profile, alert, { status: 'logged', httpStatus: null, error: null });
      } else {
        // Dispatch external HTTP channels asynchronously without blocking callers
        void dispatchToProfile(profile, alert).catch((err) => {
          console.warn(`[modelscaper-telemetry] Dispatch error (${profile.name}):`, err?.message || err);
        });
      }
    }

    return { id: auditId, matchedProfiles: matchedCount };
  }

  async function testNotificationProfile(profileId, actor = null) {
    const row = stmtGetProfileById.get(String(profileId || ''));
    if (!row) return null;
    const profile = formatProfile(row);
    const actorName = actor?.username || 'admin';
    const alert = {
      eventType: 'system_test',
      severity: 'info',
      title: 'ModelScaper Test Alert',
      message: `Test notification dispatched to "${profile.name}" (${profile.channel}) by ${actorName}.`,
      actor: actorName,
      timestamp: nowIso(),
      payload: {
        test: true,
        profileId: profile.id,
        profileName: profile.name,
        channel: profile.channel,
        triggeredBy: actorName
      }
    };

    const delivery = await dispatchToProfile(profile, alert);
    recordAuditEvent({
      eventType: 'system_test',
      category: 'admin',
      severity: delivery.status === 'failed' ? 'warning' : 'info',
      actorUserId: actor?.id || null,
      actorUsername: actorName,
      method: 'POST',
      path: `/api/admin/notifications/${profile.id}/test`,
      statusCode: delivery.status === 'failed' ? 502 : 200,
      requestPayload: { profileId: profile.id, channel: profile.channel },
      responsePayload: { deliveryId: delivery.id, status: delivery.status, httpStatus: delivery.httpStatus, error: delivery.error }
    });

    return delivery;
  }

  function listAuditEvents({ category, severity, eventType, q, limit = 100 } = {}) {
    const safeLimit = Math.max(1, Math.min(500, Math.floor(Number(limit) || 100)));
    const where = [];
    const params = [];

    if (category && String(category).trim()) {
      where.push('category = ?');
      params.push(String(category).trim());
    }
    if (severity && String(severity).trim()) {
      where.push('severity = ?');
      params.push(normalizeSeverity(severity));
    }
    if (eventType && String(eventType).trim()) {
      where.push('event_type = ?');
      params.push(String(eventType).trim());
    }
    if (q && String(q).trim()) {
      const pattern = `%${String(q).trim().toLowerCase()}%`;
      where.push(`(
        LOWER(event_type) LIKE ?
        OR LOWER(category) LIKE ?
        OR LOWER(COALESCE(actor_username, '')) LIKE ?
        OR LOWER(COALESCE(path, '')) LIKE ?
        OR LOWER(COALESCE(request_payload_json, '')) LIKE ?
        OR LOWER(COALESCE(response_payload_json, '')) LIKE ?
        OR LOWER(COALESCE(ip, '')) LIKE ?
      )`);
      params.push(pattern, pattern, pattern, pattern, pattern, pattern, pattern);
    }

    const whereClause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
    const sql = `SELECT * FROM event_audit_log ${whereClause} ORDER BY id DESC LIMIT ?`;
    params.push(safeLimit);

    return sqliteDb.prepare(sql).all(...params).map(formatAuditEvent);
  }

  function getAuditStats() {
    const total = Number(sqliteDb.prepare('SELECT COUNT(*) AS count FROM event_audit_log').get().count || 0);
    const cutoff24h = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
    const last24h = Number(
      sqliteDb.prepare('SELECT COUNT(*) AS count FROM event_audit_log WHERE created_at >= ?').get(cutoff24h).count || 0
    );
    const errors24h = Number(
      sqliteDb
        .prepare("SELECT COUNT(*) AS count FROM event_audit_log WHERE severity = 'error' AND created_at >= ?")
        .get(cutoff24h).count || 0
    );
    const lastRow = sqliteDb.prepare('SELECT created_at FROM event_audit_log ORDER BY id DESC LIMIT 1').get();
    const lastEventAt = lastRow ? lastRow.created_at : null;

    const bySeverity = { info: 0, warning: 0, error: 0 };
    for (const row of sqliteDb
      .prepare('SELECT severity, COUNT(*) AS count FROM event_audit_log GROUP BY severity')
      .all()) {
      bySeverity[row.severity] = Number(row.count || 0);
    }

    const byCategory = {};
    for (const row of sqliteDb
      .prepare('SELECT category, COUNT(*) AS count FROM event_audit_log GROUP BY category')
      .all()) {
      byCategory[row.category] = Number(row.count || 0);
    }

    return { total, last24h, errors24h, lastEventAt, bySeverity, byCategory };
  }

  function listNotificationProfiles() {
    return stmtListProfiles.all().map(formatProfile);
  }

  function getNotificationProfile(id) {
    return formatProfile(stmtGetProfileById.get(String(id || '')));
  }

  function createNotificationProfile({
    name,
    channel,
    enabled = true,
    endpointUrl = '',
    headers = {},
    events = [],
    minSeverity = 'info',
    cooldownSec = 0
  } = {}) {
    const cleanName = String(name || '').trim().slice(0, 120);
    if (!cleanName) {
      throw createValidationError('Profile name is required');
    }
    const cleanChannel = String(channel || '').trim().toLowerCase();
    if (!VALID_NOTIFICATION_CHANNELS.includes(cleanChannel)) {
      throw createValidationError(`Channel must be one of: ${VALID_NOTIFICATION_CHANNELS.join(', ')}`);
    }
    const cleanEndpoint = validateEndpointUrl(endpointUrl, cleanChannel);
    const cleanHeaders = validateHeaders(headers);
    const cleanEvents = validateEvents(events);
    const cleanSeverity = String(minSeverity || 'info').trim().toLowerCase();
    if (!VALID_SEVERITIES.includes(cleanSeverity)) {
      throw createValidationError(`minSeverity must be one of: ${VALID_SEVERITIES.join(', ')}`);
    }
    const cleanCooldown = Number(cooldownSec ?? 0);
    if (!Number.isFinite(cleanCooldown) || cleanCooldown < 0 || cleanCooldown > 86400) {
      throw createValidationError('cooldownSec must be between 0 and 86400 seconds');
    }

    const id = crypto.randomUUID();
    const ts = nowIso();
    stmtInsertProfile.run(
      id,
      cleanName,
      cleanChannel,
      enabled ? 1 : 0,
      cleanEndpoint,
      JSON.stringify(cleanHeaders),
      JSON.stringify(cleanEvents),
      cleanSeverity,
      Math.round(cleanCooldown),
      ts,
      ts
    );

    return getNotificationProfile(id);
  }

  function updateNotificationProfile(id, patch = {}) {
    const existingRow = stmtGetProfileById.get(String(id || ''));
    if (!existingRow) return null;
    const existing = formatProfile(existingRow);

    const nextChannel =
      patch.channel !== undefined ? String(patch.channel || '').trim().toLowerCase() : existing.channel;
    if (!VALID_NOTIFICATION_CHANNELS.includes(nextChannel)) {
      throw createValidationError(`Channel must be one of: ${VALID_NOTIFICATION_CHANNELS.join(', ')}`);
    }

    const sets = [];
    const params = [];

    if (patch.name !== undefined) {
      const cleanName = String(patch.name || '').trim().slice(0, 120);
      if (!cleanName) throw createValidationError('Profile name cannot be empty');
      sets.push('name = ?');
      params.push(cleanName);
    }

    if (patch.channel !== undefined) {
      sets.push('channel = ?');
      params.push(nextChannel);
    }

    if (patch.enabled !== undefined) {
      if (typeof patch.enabled !== 'boolean') {
        throw createValidationError('enabled must be a boolean');
      }
      sets.push('enabled = ?');
      params.push(patch.enabled ? 1 : 0);
    }

    if (patch.endpointUrl !== undefined || patch.channel !== undefined) {
      const rawUrl = patch.endpointUrl !== undefined ? patch.endpointUrl : existing.endpointUrl;
      const cleanEndpoint = validateEndpointUrl(rawUrl, nextChannel);
      sets.push('endpoint_url = ?');
      params.push(cleanEndpoint);
    }

    if (patch.headers !== undefined) {
      const cleanHeaders = validateHeaders(patch.headers);
      sets.push('headers_json = ?');
      params.push(JSON.stringify(cleanHeaders));
    }

    if (patch.events !== undefined) {
      const cleanEvents = validateEvents(patch.events);
      sets.push('events_json = ?');
      params.push(JSON.stringify(cleanEvents));
    }

    if (patch.minSeverity !== undefined) {
      const cleanSeverity = String(patch.minSeverity || '').trim().toLowerCase();
      if (!VALID_SEVERITIES.includes(cleanSeverity)) {
        throw createValidationError(`minSeverity must be one of: ${VALID_SEVERITIES.join(', ')}`);
      }
      sets.push('min_severity = ?');
      params.push(cleanSeverity);
    }

    if (patch.cooldownSec !== undefined) {
      const cleanCooldown = Number(patch.cooldownSec);
      if (!Number.isFinite(cleanCooldown) || cleanCooldown < 0 || cleanCooldown > 86400) {
        throw createValidationError('cooldownSec must be between 0 and 86400 seconds');
      }
      sets.push('cooldown_sec = ?');
      params.push(Math.round(cleanCooldown));
    }

    if (sets.length > 0) {
      sets.push('updated_at = ?');
      params.push(nowIso());
      params.push(existing.id);
      sqliteDb.prepare(`UPDATE notification_profiles SET ${sets.join(', ')} WHERE id = ?`).run(...params);
    }

    return getNotificationProfile(existing.id);
  }

  function deleteNotificationProfile(id) {
    const res = stmtDeleteProfile.run(String(id || ''));
    return Number(res.changes || 0) > 0;
  }

  function listNotificationDeliveries(limit = 100) {
    const safeLimit = Math.max(1, Math.min(500, Math.floor(Number(limit) || 100)));
    return stmtListDeliveries.all(safeLimit).map(formatDelivery);
  }

  return {
    AVAILABLE_NOTIFICATION_EVENTS,
    redactPayload,
    recordAuditEvent,
    emitStudioEvent,
    testNotificationProfile,
    listAuditEvents,
    getAuditStats,
    listNotificationProfiles,
    getNotificationProfile,
    createNotificationProfile,
    updateNotificationProfile,
    deleteNotificationProfile,
    listNotificationDeliveries
  };
}
