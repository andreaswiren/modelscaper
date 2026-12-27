import {
  calculateTokenCostUsd,
  estimateMessagesTokens,
  invokeLlmChat,
  type LlmChatRequest,
  type LlmChatResponse,
  type LlmProviderId,
  type LlmProviderKeyConfig
} from './llmProviders';

export type LlmAgentRole = 'generator' | 'critic' | 'assistant';

export interface TokenUsageRecord {
  id: string;
  timestamp: string;
  providerId: LlmProviderId;
  apiKeyId: string;
  apiKeyLabel: string;
  model: string;
  role: LlmAgentRole;
  tokensIn: number;
  tokensOut: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  estimatedCostUsd: number;
  latencyMs: number;
  workflowId?: string;
  round?: number;
  criticId?: string;
  status: 'ok' | 'blocked_threshold' | 'error';
  errorMessage?: string;
}

export interface ScopedThresholdCaps {
  maxDailyUsd?: number | null;
  maxMonthlyUsd?: number | null;
  maxDailyTokens?: number | null;
  maxMonthlyTokens?: number | null;
}

export interface ThresholdPolicy {
  enabled: boolean;
  emergencyStop: boolean;
  globalDailyUsdCap: number;
  globalMonthlyUsdCap: number;
  globalDailyTokenCap: number;
  globalMonthlyTokenCap: number;
  /** Keyed by apiKeyId (or apiKeyLabel fallback) */
  perKeyLimits: Record<string, ScopedThresholdCaps>;
  /** Keyed by model ID */
  perModelLimits: Record<string, ScopedThresholdCaps>;
}

export const DEFAULT_THRESHOLD_POLICY: ThresholdPolicy = {
  enabled: true,
  emergencyStop: false,
  globalDailyUsdCap: 5.0,
  globalMonthlyUsdCap: 50.0,
  globalDailyTokenCap: 2_000_000,
  globalMonthlyTokenCap: 20_000_000,
  perKeyLimits: {},
  perModelLimits: {}
};

export interface ThresholdViolation {
  scope: 'emergency_stop' | 'global_daily' | 'global_monthly' | 'api_key_daily' | 'api_key_monthly' | 'model_daily' | 'model_monthly';
  metric: 'usd' | 'tokens' | 'stop';
  limit: number;
  current: number;
  projected: number;
  target?: string;
  message: string;
}

export interface ThresholdCheckInput {
  apiKeyId: string;
  apiKeyLabel: string;
  providerId: LlmProviderId;
  model: string;
  estimatedTokensIn: number;
  estimatedTokensOut: number;
  estimatedCostUsd: number;
}

export interface ThresholdUsageWindow {
  dailyUsd: number;
  monthlyUsd: number;
  dailyTokens: number;
  monthlyTokens: number;
  keyDailyUsd: number;
  keyMonthlyUsd: number;
  keyDailyTokens: number;
  keyMonthlyTokens: number;
  modelDailyUsd: number;
  modelMonthlyUsd: number;
  modelDailyTokens: number;
  modelMonthlyTokens: number;
}

export interface ThresholdCheckResult {
  allowed: boolean;
  violations: ThresholdViolation[];
  warnings: string[];
  usage: ThresholdUsageWindow;
}

export interface UsageAggregateBucket {
  calls: number;
  tokensIn: number;
  tokensOut: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  totalTokens: number;
  estimatedCostUsd: number;
}

export interface TokenLedgerSummary {
  totalCalls: number;
  blockedCalls: number;
  errorCalls: number;
  tokensIn: number;
  tokensOut: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  totalTokens: number;
  totalCostUsd: number;
  dailyCostUsd: number;
  monthlyCostUsd: number;
  dailyTokens: number;
  monthlyTokens: number;
  byProvider: Record<string, UsageAggregateBucket>;
  byApiKey: Record<string, UsageAggregateBucket & { apiKeyLabel: string; providerId: LlmProviderId }>;
  byModel: Record<string, UsageAggregateBucket>;
  byRole: Record<LlmAgentRole, UsageAggregateBucket>;
}

export interface TokenRecordFilter {
  providerId?: LlmProviderId;
  apiKeyId?: string;
  model?: string;
  role?: LlmAgentRole;
  workflowId?: string;
  limit?: number;
}

export class ThresholdExceededError extends Error {
  readonly violations: ThresholdViolation[];
  readonly check: ThresholdCheckResult;

  constructor(check: ThresholdCheckResult) {
    const primary = check.violations[0]?.message ?? 'LLM token/USD threshold exceeded.';
    super(`THRESHOLD_EXCEEDED: ${primary}`);
    this.name = 'ThresholdExceededError';
    this.violations = check.violations;
    this.check = check;
  }
}

function emptyBucket(): UsageAggregateBucket {
  return {
    calls: 0,
    tokensIn: 0,
    tokensOut: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    totalTokens: 0,
    estimatedCostUsd: 0
  };
}

function addToBucket(bucket: UsageAggregateBucket, rec: TokenUsageRecord): void {
  const total = rec.tokensIn + rec.tokensOut + rec.cacheReadTokens + rec.cacheWriteTokens;
  bucket.calls += 1;
  bucket.tokensIn += rec.tokensIn;
  bucket.tokensOut += rec.tokensOut;
  bucket.cacheReadTokens += rec.cacheReadTokens;
  bucket.cacheWriteTokens += rec.cacheWriteTokens;
  bucket.totalTokens += total;
  bucket.estimatedCostUsd = Number((bucket.estimatedCostUsd + rec.estimatedCostUsd).toFixed(6));
}

function isSameUtcDay(iso: string, now: Date): boolean {
  const d = new Date(iso);
  return (
    d.getUTCFullYear() === now.getUTCFullYear() &&
    d.getUTCMonth() === now.getUTCMonth() &&
    d.getUTCDate() === now.getUTCDate()
  );
}

function isSameUtcMonth(iso: string, now: Date): boolean {
  const d = new Date(iso);
  return d.getUTCFullYear() === now.getUTCFullYear() && d.getUTCMonth() === now.getUTCMonth();
}

export class TokenUsageLedger {
  private records: TokenUsageRecord[] = [];
  private listeners = new Set<() => void>();

  constructor(initialRecords: TokenUsageRecord[] = []) {
    this.records = [...initialRecords];
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    for (const listener of this.listeners) {
      try {
        listener();
      } catch {
        // isolate subscriber errors
      }
    }
  }

  record(
    entry: Omit<TokenUsageRecord, 'id' | 'timestamp'> & { id?: string; timestamp?: string }
  ): TokenUsageRecord {
    const rec: TokenUsageRecord = {
      ...entry,
      id: entry.id ?? `tok-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      timestamp: entry.timestamp ?? new Date().toISOString()
    };
    this.records.unshift(rec);
    if (this.records.length > 2000) {
      this.records = this.records.slice(0, 2000);
    }
    this.emit();
    return rec;
  }

  loadRecords(records: TokenUsageRecord[]): void {
    this.records = [...records].sort((a, b) => b.timestamp.localeCompare(a.timestamp));
    this.emit();
  }

  clear(): void {
    this.records = [];
    this.emit();
  }

  toJSON(): TokenUsageRecord[] {
    return [...this.records];
  }

  getRecords(filter: TokenRecordFilter = {}): TokenUsageRecord[] {
    let out = this.records;
    if (filter.providerId) out = out.filter((r) => r.providerId === filter.providerId);
    if (filter.apiKeyId) out = out.filter((r) => r.apiKeyId === filter.apiKeyId);
    if (filter.model) out = out.filter((r) => r.model === filter.model);
    if (filter.role) out = out.filter((r) => r.role === filter.role);
    if (filter.workflowId) out = out.filter((r) => r.workflowId === filter.workflowId);
    if (filter.limit && filter.limit > 0) out = out.slice(0, filter.limit);
    return out;
  }

  computeWindowUsage(apiKeyId: string, model: string, now = new Date()): ThresholdUsageWindow {
    const usage: ThresholdUsageWindow = {
      dailyUsd: 0,
      monthlyUsd: 0,
      dailyTokens: 0,
      monthlyTokens: 0,
      keyDailyUsd: 0,
      keyMonthlyUsd: 0,
      keyDailyTokens: 0,
      keyMonthlyTokens: 0,
      modelDailyUsd: 0,
      modelMonthlyUsd: 0,
      modelDailyTokens: 0,
      modelMonthlyTokens: 0
    };

    for (const r of this.records) {
      if (r.status !== 'ok') continue;
      const inMonth = isSameUtcMonth(r.timestamp, now);
      if (!inMonth) continue;
      const inDay = isSameUtcDay(r.timestamp, now);
      const tokens = r.tokensIn + r.tokensOut + r.cacheReadTokens + r.cacheWriteTokens;

      usage.monthlyUsd += r.estimatedCostUsd;
      usage.monthlyTokens += tokens;
      if (inDay) {
        usage.dailyUsd += r.estimatedCostUsd;
        usage.dailyTokens += tokens;
      }

      if (r.apiKeyId === apiKeyId) {
        usage.keyMonthlyUsd += r.estimatedCostUsd;
        usage.keyMonthlyTokens += tokens;
        if (inDay) {
          usage.keyDailyUsd += r.estimatedCostUsd;
          usage.keyDailyTokens += tokens;
        }
      }

      if (r.model === model) {
        usage.modelMonthlyUsd += r.estimatedCostUsd;
        usage.modelMonthlyTokens += tokens;
        if (inDay) {
          usage.modelDailyUsd += r.estimatedCostUsd;
          usage.modelDailyTokens += tokens;
        }
      }
    }

    return usage;
  }

  checkThresholds(
    policy: ThresholdPolicy,
    input: ThresholdCheckInput,
    now = new Date()
  ): ThresholdCheckResult {
    const usage = this.computeWindowUsage(input.apiKeyId, input.model, now);
    const violations: ThresholdViolation[] = [];
    const warnings: string[] = [];

    if (policy.emergencyStop) {
      violations.push({
        scope: 'emergency_stop',
        metric: 'stop',
        limit: 0,
        current: 0,
        projected: 0,
        message: 'LLM Emergency Stop is active. All paid/external LLM calls are paused.'
      });
      return { allowed: false, violations, warnings, usage };
    }

    if (!policy.enabled) {
      return { allowed: true, violations, warnings, usage };
    }

    const estTokens = input.estimatedTokensIn + input.estimatedTokensOut;
    const estCost = input.estimatedCostUsd;

    const checkCap = (
      scope: ThresholdViolation['scope'],
      metric: 'usd' | 'tokens',
      limit: number | null | undefined,
      current: number,
      delta: number,
      label: string,
      target?: string
    ) => {
      if (limit === undefined || limit === null || limit <= 0) return;
      const projected = current + delta;
      if (projected > limit) {
        const fmt = (v: number) => (metric === 'usd' ? `$${v.toFixed(4)}` : `${Math.round(v).toLocaleString()} tok`);
        violations.push({
          scope,
          metric,
          limit,
          current,
          projected,
          target,
          message: `${label} exceeded: projected ${fmt(projected)} > cap ${fmt(limit)}.`
        });
      } else if (projected >= limit * 0.8) {
        warnings.push(`${label} is at ${Math.round((projected / limit) * 100)}% of cap.`);
      }
    };

    // Global caps
    checkCap('global_daily', 'usd', policy.globalDailyUsdCap, usage.dailyUsd, estCost, 'Global daily USD cap');
    checkCap('global_monthly', 'usd', policy.globalMonthlyUsdCap, usage.monthlyUsd, estCost, 'Global monthly USD cap');
    checkCap('global_daily', 'tokens', policy.globalDailyTokenCap, usage.dailyTokens, estTokens, 'Global daily token cap');
    checkCap(
      'global_monthly',
      'tokens',
      policy.globalMonthlyTokenCap,
      usage.monthlyTokens,
      estTokens,
      'Global monthly token cap'
    );

    // Per-API-key caps
    const keyCap = policy.perKeyLimits[input.apiKeyId] ?? policy.perKeyLimits[input.apiKeyLabel];
    if (keyCap) {
      checkCap(
        'api_key_daily',
        'usd',
        keyCap.maxDailyUsd,
        usage.keyDailyUsd,
        estCost,
        `API key "${input.apiKeyLabel}" daily USD cap`,
        input.apiKeyId
      );
      checkCap(
        'api_key_monthly',
        'usd',
        keyCap.maxMonthlyUsd,
        usage.keyMonthlyUsd,
        estCost,
        `API key "${input.apiKeyLabel}" monthly USD cap`,
        input.apiKeyId
      );
      checkCap(
        'api_key_daily',
        'tokens',
        keyCap.maxDailyTokens,
        usage.keyDailyTokens,
        estTokens,
        `API key "${input.apiKeyLabel}" daily token cap`,
        input.apiKeyId
      );
      checkCap(
        'api_key_monthly',
        'tokens',
        keyCap.maxMonthlyTokens,
        usage.keyMonthlyTokens,
        estTokens,
        `API key "${input.apiKeyLabel}" monthly token cap`,
        input.apiKeyId
      );
    }

    // Per-model caps
    const modelCap = policy.perModelLimits[input.model];
    if (modelCap) {
      checkCap(
        'model_daily',
        'usd',
        modelCap.maxDailyUsd,
        usage.modelDailyUsd,
        estCost,
        `Model "${input.model}" daily USD cap`,
        input.model
      );
      checkCap(
        'model_monthly',
        'usd',
        modelCap.maxMonthlyUsd,
        usage.modelMonthlyUsd,
        estCost,
        `Model "${input.model}" monthly USD cap`,
        input.model
      );
      checkCap(
        'model_daily',
        'tokens',
        modelCap.maxDailyTokens,
        usage.modelDailyTokens,
        estTokens,
        `Model "${input.model}" daily token cap`,
        input.model
      );
      checkCap(
        'model_monthly',
        'tokens',
        modelCap.maxMonthlyTokens,
        usage.modelMonthlyTokens,
        estTokens,
        `Model "${input.model}" monthly token cap`,
        input.model
      );
    }

    return {
      allowed: violations.length === 0,
      violations,
      warnings,
      usage
    };
  }

  getSummary(now = new Date()): TokenLedgerSummary {
    const byProvider: Record<string, UsageAggregateBucket> = {};
    const byApiKey: Record<string, UsageAggregateBucket & { apiKeyLabel: string; providerId: LlmProviderId }> = {};
    const byModel: Record<string, UsageAggregateBucket> = {};
    const byRole: Record<LlmAgentRole, UsageAggregateBucket> = {
      generator: emptyBucket(),
      critic: emptyBucket(),
      assistant: emptyBucket()
    };

    let totalCalls = 0;
    let blockedCalls = 0;
    let errorCalls = 0;
    let tokensIn = 0;
    let tokensOut = 0;
    let cacheReadTokens = 0;
    let cacheWriteTokens = 0;
    let totalCostUsd = 0;
    let dailyCostUsd = 0;
    let monthlyCostUsd = 0;
    let dailyTokens = 0;
    let monthlyTokens = 0;

    for (const r of this.records) {
      totalCalls += 1;
      if (r.status === 'blocked_threshold') {
        blockedCalls += 1;
        continue;
      }
      if (r.status === 'error') {
        errorCalls += 1;
        continue;
      }

      const recTokens = r.tokensIn + r.tokensOut + r.cacheReadTokens + r.cacheWriteTokens;
      tokensIn += r.tokensIn;
      tokensOut += r.tokensOut;
      cacheReadTokens += r.cacheReadTokens;
      cacheWriteTokens += r.cacheWriteTokens;
      totalCostUsd += r.estimatedCostUsd;

      if (isSameUtcMonth(r.timestamp, now)) {
        monthlyCostUsd += r.estimatedCostUsd;
        monthlyTokens += recTokens;
        if (isSameUtcDay(r.timestamp, now)) {
          dailyCostUsd += r.estimatedCostUsd;
          dailyTokens += recTokens;
        }
      }

      if (!byProvider[r.providerId]) byProvider[r.providerId] = emptyBucket();
      addToBucket(byProvider[r.providerId], r);

      if (!byApiKey[r.apiKeyId]) {
        byApiKey[r.apiKeyId] = {
          ...emptyBucket(),
          apiKeyLabel: r.apiKeyLabel,
          providerId: r.providerId
        };
      }
      addToBucket(byApiKey[r.apiKeyId], r);

      if (!byModel[r.model]) byModel[r.model] = emptyBucket();
      addToBucket(byModel[r.model], r);

      addToBucket(byRole[r.role], r);
    }

    return {
      totalCalls,
      blockedCalls,
      errorCalls,
      tokensIn,
      tokensOut,
      cacheReadTokens,
      cacheWriteTokens,
      totalTokens: tokensIn + tokensOut + cacheReadTokens + cacheWriteTokens,
      totalCostUsd: Number(totalCostUsd.toFixed(6)),
      dailyCostUsd: Number(dailyCostUsd.toFixed(6)),
      monthlyCostUsd: Number(monthlyCostUsd.toFixed(6)),
      dailyTokens,
      monthlyTokens,
      byProvider,
      byApiKey,
      byModel,
      byRole
    };
  }
}

export const globalTokenLedger = new TokenUsageLedger();

export interface GovernedLlmCallOptions {
  ledger?: TokenUsageLedger;
  thresholdPolicy?: ThresholdPolicy;
  role: LlmAgentRole;
  workflowId?: string;
  round?: number;
  criticId?: string;
}

/**
 * Enforces TokenUsageLedger thresholds BEFORE every LLM call and logs exact
 * token counts (input, output, cache read/write), latency, and estimated USD cost.
 */
export async function invokeLlmWithLedger(
  config: LlmProviderKeyConfig,
  request: LlmChatRequest,
  options: GovernedLlmCallOptions
): Promise<LlmChatResponse> {
  const ledger = options.ledger ?? globalTokenLedger;
  const policy = options.thresholdPolicy ?? DEFAULT_THRESHOLD_POLICY;
  const model = request.model || config.defaultModel;

  const estIn = estimateMessagesTokens(request.messages);
  const estOut = Math.min(request.maxTokens ?? 1024, 1500);
  const estCost = calculateTokenCostUsd(
    model,
    { tokensIn: estIn, tokensOut: estOut, cacheReadTokens: 0, cacheWriteTokens: 0 },
    config.providerId,
    config.customPricing
  );

  const check = ledger.checkThresholds(policy, {
    apiKeyId: config.id,
    apiKeyLabel: config.label,
    providerId: config.providerId,
    model,
    estimatedTokensIn: estIn,
    estimatedTokensOut: estOut,
    estimatedCostUsd: estCost
  });

  if (!check.allowed) {
    ledger.record({
      providerId: config.providerId,
      apiKeyId: config.id,
      apiKeyLabel: config.label,
      model,
      role: options.role,
      tokensIn: 0,
      tokensOut: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      estimatedCostUsd: 0,
      latencyMs: 0,
      workflowId: options.workflowId,
      round: options.round,
      criticId: options.criticId,
      status: 'blocked_threshold',
      errorMessage: check.violations.map((v) => v.message).join(' | ')
    });
    throw new ThresholdExceededError(check);
  }

  const startedAt = Date.now();
  try {
    const response = await invokeLlmChat(config, { ...request, model });
    ledger.record({
      providerId: config.providerId,
      apiKeyId: config.id,
      apiKeyLabel: config.label,
      model: response.model,
      role: options.role,
      tokensIn: response.usage.tokensIn,
      tokensOut: response.usage.tokensOut,
      cacheReadTokens: response.usage.cacheReadTokens,
      cacheWriteTokens: response.usage.cacheWriteTokens,
      estimatedCostUsd: response.estimatedCostUsd,
      latencyMs: response.latencyMs,
      workflowId: options.workflowId,
      round: options.round,
      criticId: options.criticId,
      status: 'ok'
    });
    return response;
  } catch (err) {
    ledger.record({
      providerId: config.providerId,
      apiKeyId: config.id,
      apiKeyLabel: config.label,
      model,
      role: options.role,
      tokensIn: 0,
      tokensOut: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
      estimatedCostUsd: 0,
      latencyMs: Math.max(1, Date.now() - startedAt),
      workflowId: options.workflowId,
      round: options.round,
      criticId: options.criticId,
      status: 'error',
      errorMessage: (err as Error).message
    });
    throw err;
  }
}
