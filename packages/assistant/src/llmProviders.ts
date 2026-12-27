export type LlmProviderId =
  | 'anthropic'
  | 'openai'
  | 'github_copilot'
  | 'openrouter'
  | 'custom_openai';

export type LlmCapabilityRole = 'generator' | 'critic' | 'assistant';

export interface LlmModelPricing {
  inputPer1MUsd: number;
  outputPer1MUsd: number;
  cacheReadPer1MUsd: number;
  cacheWritePer1MUsd: number;
}

export interface LlmModelSpec {
  id: string;
  providerId: LlmProviderId;
  displayName: string;
  contextWindow: number;
  maxOutputTokens: number;
  supportsTools: boolean;
  supportsVision: boolean;
  supportsJsonMode: boolean;
  pricing: LlmModelPricing;
  recommendedRoles: LlmCapabilityRole[];
  notes?: string;
}

export interface LlmProviderMeta {
  id: LlmProviderId;
  name: string;
  vendor: string;
  defaultBaseUrl: string;
  docsUrl: string;
  apiFormat: 'anthropic_messages' | 'openai_chat_completions';
  requiresApiKey: boolean;
  apiKeyPlaceholder: string;
  description: string;
}

export interface LlmProviderKeyConfig {
  id: string;
  providerId: LlmProviderId;
  label: string;
  enabled: boolean;
  apiKey: string;
  baseUrl: string;
  defaultModel: string;
  organizationId?: string;
  extraHeaders?: Record<string, string>;
  customPricing?: LlmModelPricing;
  createdAt: string;
  updatedAt: string;
}

export interface LlmToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export interface LlmToolCall {
  id: string;
  name: string;
  arguments: Record<string, unknown>;
}

export interface LlmMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string;
  name?: string;
  toolCallId?: string;
  toolCalls?: LlmToolCall[];
}

export interface LlmTokenUsage {
  tokensIn: number;
  tokensOut: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  totalTokens: number;
}

export interface LlmChatRequest {
  model: string;
  messages: LlmMessage[];
  tools?: LlmToolDefinition[];
  temperature?: number;
  maxTokens?: number;
  responseFormat?: 'text' | 'json';
  signal?: AbortSignal;
}

export interface LlmChatResponse {
  providerId: LlmProviderId;
  model: string;
  content: string;
  toolCalls: LlmToolCall[];
  usage: LlmTokenUsage;
  estimatedCostUsd: number;
  latencyMs: number;
  stopReason: string;
  raw?: unknown;
}

export interface LlmConnectionTestResult {
  ok: boolean;
  providerId: LlmProviderId;
  latencyMs: number;
  message: string;
  modelTested?: string;
}

export interface LlmProviderAdapter {
  meta: LlmProviderMeta;
  chat(config: LlmProviderKeyConfig, request: LlmChatRequest): Promise<LlmChatResponse>;
  testConnection(config: LlmProviderKeyConfig): Promise<LlmConnectionTestResult>;
}

export const LLM_PROVIDER_META: Record<LlmProviderId, LlmProviderMeta> = {
  anthropic: {
    id: 'anthropic',
    name: 'Anthropic',
    vendor: 'Anthropic',
    defaultBaseUrl: 'https://api.anthropic.com/v1',
    docsUrl: 'https://docs.anthropic.com/en/api/messages',
    apiFormat: 'anthropic_messages',
    requiresApiKey: true,
    apiKeyPlaceholder: 'sk-ant-api03-...',
    description: 'Anthropic Messages API (Claude Opus 4, Sonnet 4, Haiku 3.5) with native prompt caching & tool use.'
  },
  openai: {
    id: 'openai',
    name: 'OpenAI',
    vendor: 'OpenAI',
    defaultBaseUrl: 'https://api.openai.com/v1',
    docsUrl: 'https://platform.openai.com/docs/api-reference/chat',
    apiFormat: 'openai_chat_completions',
    requiresApiKey: true,
    apiKeyPlaceholder: 'sk-proj-...',
    description: 'OpenAI Chat Completions API (GPT-4.1, GPT-4o, o3-mini) with structured JSON, tools, and cached tokens.'
  },
  github_copilot: {
    id: 'github_copilot',
    name: 'GitHub Copilot / Models',
    vendor: 'GitHub',
    defaultBaseUrl: 'https://models.github.ai/inference',
    docsUrl: 'https://docs.github.com/en/github-models',
    apiFormat: 'openai_chat_completions',
    requiresApiKey: true,
    apiKeyPlaceholder: 'ghp_... or github_pat_...',
    description: 'GitHub Models / Copilot OpenAI-compatible inference endpoint using a GitHub PAT or Copilot token.'
  },
  openrouter: {
    id: 'openrouter',
    name: 'OpenRouter',
    vendor: 'OpenRouter',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    docsUrl: 'https://openrouter.ai/docs/api-reference/overview',
    apiFormat: 'openai_chat_completions',
    requiresApiKey: true,
    apiKeyPlaceholder: 'sk-or-v1-...',
    description: 'Unified gateway to 200+ models (Claude, GPT, Gemini, DeepSeek, Llama) via one API key.'
  },
  custom_openai: {
    id: 'custom_openai',
    name: 'Custom OpenAI-Compatible',
    vendor: 'Custom / Local',
    defaultBaseUrl: 'http://localhost:11434/v1',
    docsUrl: 'https://platform.openai.com/docs/api-reference/chat',
    apiFormat: 'openai_chat_completions',
    requiresApiKey: false,
    apiKeyPlaceholder: 'Optional API key (leave blank for local Ollama/LM Studio)',
    description: 'Any OpenAI-compatible endpoint: Ollama, LM Studio, vLLM, LiteLLM proxy, or enterprise gateway.'
  }
};

export const LLM_MODEL_CATALOG: LlmModelSpec[] = [
  // Anthropic
  {
    id: 'claude-sonnet-4-20250514',
    providerId: 'anthropic',
    displayName: 'Claude Sonnet 4',
    contextWindow: 200_000,
    maxOutputTokens: 16_384,
    supportsTools: true,
    supportsVision: true,
    supportsJsonMode: true,
    pricing: { inputPer1MUsd: 3.0, outputPer1MUsd: 15.0, cacheReadPer1MUsd: 0.3, cacheWritePer1MUsd: 3.75 },
    recommendedRoles: ['generator', 'critic', 'assistant'],
    notes: 'Balanced speed, reasoning, and 3D spec synthesis.'
  },
  {
    id: 'claude-opus-4-20250514',
    providerId: 'anthropic',
    displayName: 'Claude Opus 4',
    contextWindow: 200_000,
    maxOutputTokens: 16_384,
    supportsTools: true,
    supportsVision: true,
    supportsJsonMode: true,
    pricing: { inputPer1MUsd: 15.0, outputPer1MUsd: 75.0, cacheReadPer1MUsd: 1.5, cacheWritePer1MUsd: 18.75 },
    recommendedRoles: ['critic', 'generator'],
    notes: 'Highest-depth art direction & rigging critique reviewer.'
  },
  {
    id: 'claude-3-5-haiku-20241022',
    providerId: 'anthropic',
    displayName: 'Claude 3.5 Haiku',
    contextWindow: 200_000,
    maxOutputTokens: 8_192,
    supportsTools: true,
    supportsVision: true,
    supportsJsonMode: true,
    pricing: { inputPer1MUsd: 0.8, outputPer1MUsd: 4.0, cacheReadPer1MUsd: 0.08, cacheWritePer1MUsd: 1.0 },
    recommendedRoles: ['assistant', 'critic'],
    notes: 'Fast, low-cost QA critic and studio command runner.'
  },

  // OpenAI
  {
    id: 'gpt-4.1',
    providerId: 'openai',
    displayName: 'GPT-4.1',
    contextWindow: 1_047_576,
    maxOutputTokens: 32_768,
    supportsTools: true,
    supportsVision: true,
    supportsJsonMode: true,
    pricing: { inputPer1MUsd: 2.0, outputPer1MUsd: 8.0, cacheReadPer1MUsd: 0.5, cacheWritePer1MUsd: 2.0 },
    recommendedRoles: ['generator', 'critic', 'assistant'],
    notes: 'Strong schema adherence and technical QA review.'
  },
  {
    id: 'gpt-4.1-mini',
    providerId: 'openai',
    displayName: 'GPT-4.1 Mini',
    contextWindow: 1_047_576,
    maxOutputTokens: 32_768,
    supportsTools: true,
    supportsVision: true,
    supportsJsonMode: true,
    pricing: { inputPer1MUsd: 0.4, outputPer1MUsd: 1.6, cacheReadPer1MUsd: 0.1, cacheWritePer1MUsd: 0.4 },
    recommendedRoles: ['assistant', 'critic'],
    notes: 'Fast, budget-friendly secondary opinion reviewer.'
  },
  {
    id: 'gpt-4o',
    providerId: 'openai',
    displayName: 'GPT-4o',
    contextWindow: 128_000,
    maxOutputTokens: 16_384,
    supportsTools: true,
    supportsVision: true,
    supportsJsonMode: true,
    pricing: { inputPer1MUsd: 2.5, outputPer1MUsd: 10.0, cacheReadPer1MUsd: 1.25, cacheWritePer1MUsd: 2.5 },
    recommendedRoles: ['generator', 'critic', 'assistant']
  },
  {
    id: 'o3-mini',
    providerId: 'openai',
    displayName: 'o3-mini',
    contextWindow: 200_000,
    maxOutputTokens: 65_536,
    supportsTools: true,
    supportsVision: false,
    supportsJsonMode: true,
    pricing: { inputPer1MUsd: 1.1, outputPer1MUsd: 4.4, cacheReadPer1MUsd: 0.55, cacheWritePer1MUsd: 1.1 },
    recommendedRoles: ['critic'],
    notes: 'Analytical reasoning for topology, rigging, and joint limits.'
  },

  // GitHub Copilot / GitHub Models
  {
    id: 'openai/gpt-4.1',
    providerId: 'github_copilot',
    displayName: 'GitHub Models · GPT-4.1',
    contextWindow: 128_000,
    maxOutputTokens: 16_384,
    supportsTools: true,
    supportsVision: true,
    supportsJsonMode: true,
    pricing: { inputPer1MUsd: 2.0, outputPer1MUsd: 8.0, cacheReadPer1MUsd: 0.5, cacheWritePer1MUsd: 2.0 },
    recommendedRoles: ['generator', 'critic', 'assistant']
  },
  {
    id: 'openai/gpt-4o-mini',
    providerId: 'github_copilot',
    displayName: 'GitHub Models · GPT-4o Mini',
    contextWindow: 128_000,
    maxOutputTokens: 16_384,
    supportsTools: true,
    supportsVision: true,
    supportsJsonMode: true,
    pricing: { inputPer1MUsd: 0.15, outputPer1MUsd: 0.6, cacheReadPer1MUsd: 0.075, cacheWritePer1MUsd: 0.15 },
    recommendedRoles: ['assistant', 'critic']
  },
  {
    id: 'anthropic/claude-3.7-sonnet',
    providerId: 'github_copilot',
    displayName: 'GitHub Copilot · Claude 3.7 Sonnet',
    contextWindow: 200_000,
    maxOutputTokens: 16_384,
    supportsTools: true,
    supportsVision: true,
    supportsJsonMode: true,
    pricing: { inputPer1MUsd: 3.0, outputPer1MUsd: 15.0, cacheReadPer1MUsd: 0.3, cacheWritePer1MUsd: 3.75 },
    recommendedRoles: ['generator', 'critic']
  },

  // OpenRouter
  {
    id: 'anthropic/claude-sonnet-4',
    providerId: 'openrouter',
    displayName: 'OpenRouter · Claude Sonnet 4',
    contextWindow: 200_000,
    maxOutputTokens: 16_384,
    supportsTools: true,
    supportsVision: true,
    supportsJsonMode: true,
    pricing: { inputPer1MUsd: 3.0, outputPer1MUsd: 15.0, cacheReadPer1MUsd: 0.3, cacheWritePer1MUsd: 3.75 },
    recommendedRoles: ['generator', 'critic', 'assistant']
  },
  {
    id: 'openai/gpt-4.1',
    providerId: 'openrouter',
    displayName: 'OpenRouter · GPT-4.1',
    contextWindow: 1_047_576,
    maxOutputTokens: 32_768,
    supportsTools: true,
    supportsVision: true,
    supportsJsonMode: true,
    pricing: { inputPer1MUsd: 2.0, outputPer1MUsd: 8.0, cacheReadPer1MUsd: 0.5, cacheWritePer1MUsd: 2.0 },
    recommendedRoles: ['generator', 'critic', 'assistant']
  },
  {
    id: 'google/gemini-2.5-pro',
    providerId: 'openrouter',
    displayName: 'OpenRouter · Gemini 2.5 Pro',
    contextWindow: 1_000_000,
    maxOutputTokens: 65_536,
    supportsTools: true,
    supportsVision: true,
    supportsJsonMode: true,
    pricing: { inputPer1MUsd: 1.25, outputPer1MUsd: 10.0, cacheReadPer1MUsd: 0.31, cacheWritePer1MUsd: 1.25 },
    recommendedRoles: ['critic', 'generator'],
    notes: 'Great cross-family second opinion for art & geometry critique.'
  },
  {
    id: 'deepseek/deepseek-r1',
    providerId: 'openrouter',
    displayName: 'OpenRouter · DeepSeek R1',
    contextWindow: 128_000,
    maxOutputTokens: 16_384,
    supportsTools: false,
    supportsVision: false,
    supportsJsonMode: true,
    pricing: { inputPer1MUsd: 0.55, outputPer1MUsd: 2.19, cacheReadPer1MUsd: 0.14, cacheWritePer1MUsd: 0.55 },
    recommendedRoles: ['critic']
  },
  {
    id: 'meta-llama/llama-3.3-70b-instruct',
    providerId: 'openrouter',
    displayName: 'OpenRouter · Llama 3.3 70B',
    contextWindow: 131_072,
    maxOutputTokens: 8_192,
    supportsTools: true,
    supportsVision: false,
    supportsJsonMode: true,
    pricing: { inputPer1MUsd: 0.12, outputPer1MUsd: 0.3, cacheReadPer1MUsd: 0.06, cacheWritePer1MUsd: 0.12 },
    recommendedRoles: ['assistant', 'critic']
  },

  // Custom OpenAI-compatible (Ollama / vLLM / LM Studio)
  {
    id: 'qwen2.5:14b',
    providerId: 'custom_openai',
    displayName: 'Local / Custom · Qwen 2.5 14B',
    contextWindow: 32_768,
    maxOutputTokens: 8_192,
    supportsTools: true,
    supportsVision: false,
    supportsJsonMode: true,
    pricing: { inputPer1MUsd: 0, outputPer1MUsd: 0, cacheReadPer1MUsd: 0, cacheWritePer1MUsd: 0 },
    recommendedRoles: ['generator', 'critic', 'assistant'],
    notes: 'Zero-cost local model via Ollama/LM Studio/vLLM.'
  },
  {
    id: 'llama3.3:70b',
    providerId: 'custom_openai',
    displayName: 'Local / Custom · Llama 3.3 70B',
    contextWindow: 131_072,
    maxOutputTokens: 8_192,
    supportsTools: true,
    supportsVision: false,
    supportsJsonMode: true,
    pricing: { inputPer1MUsd: 0, outputPer1MUsd: 0, cacheReadPer1MUsd: 0, cacheWritePer1MUsd: 0 },
    recommendedRoles: ['generator', 'critic', 'assistant']
  }
];

export function getModelsForProvider(providerId: LlmProviderId): LlmModelSpec[] {
  return LLM_MODEL_CATALOG.filter((m) => m.providerId === providerId);
}

export function findModelSpec(modelId: string, providerId?: LlmProviderId): LlmModelSpec | undefined {
  if (providerId) {
    const exact = LLM_MODEL_CATALOG.find((m) => m.providerId === providerId && m.id === modelId);
    if (exact) return exact;
  }
  return LLM_MODEL_CATALOG.find((m) => m.id === modelId);
}

const FALLBACK_PRICING: LlmModelPricing = {
  inputPer1MUsd: 1.5,
  outputPer1MUsd: 6.0,
  cacheReadPer1MUsd: 0.25,
  cacheWritePer1MUsd: 1.5
};

export function getEffectiveModelPricing(
  modelId: string,
  providerId?: LlmProviderId,
  customPricing?: LlmModelPricing
): LlmModelPricing {
  if (customPricing) return customPricing;
  const spec = findModelSpec(modelId, providerId);
  if (spec) return spec.pricing;
  if (providerId === 'custom_openai') {
    return { inputPer1MUsd: 0, outputPer1MUsd: 0, cacheReadPer1MUsd: 0, cacheWritePer1MUsd: 0 };
  }
  return FALLBACK_PRICING;
}

export function calculateTokenCostUsd(
  modelId: string,
  usage: Pick<LlmTokenUsage, 'tokensIn' | 'tokensOut' | 'cacheReadTokens' | 'cacheWriteTokens'>,
  providerId?: LlmProviderId,
  customPricing?: LlmModelPricing
): number {
  const pricing = getEffectiveModelPricing(modelId, providerId, customPricing);
  const cost =
    (usage.tokensIn / 1_000_000) * pricing.inputPer1MUsd +
    (usage.tokensOut / 1_000_000) * pricing.outputPer1MUsd +
    (usage.cacheReadTokens / 1_000_000) * pricing.cacheReadPer1MUsd +
    (usage.cacheWriteTokens / 1_000_000) * pricing.cacheWritePer1MUsd;
  return Number(cost.toFixed(6));
}

export function estimateTextTokens(text: string): number {
  if (!text) return 0;
  return Math.max(1, Math.ceil(text.length / 4));
}

export function estimateMessagesTokens(messages: LlmMessage[]): number {
  return messages.reduce((sum, msg) => sum + estimateTextTokens(msg.content) + 6, 12);
}

export function isLlmProviderConfigured(config: LlmProviderKeyConfig): boolean {
  if (!config.enabled) return false;
  const meta = LLM_PROVIDER_META[config.providerId];
  if (!meta.requiresApiKey) {
    return config.baseUrl.trim().length > 0;
  }
  return config.apiKey.trim().length > 0;
}

export function createLlmProviderConfig(
  providerId: LlmProviderId,
  overrides: Partial<LlmProviderKeyConfig> = {}
): LlmProviderKeyConfig {
  const meta = LLM_PROVIDER_META[providerId];
  const models = getModelsForProvider(providerId);
  const now = new Date().toISOString();
  return {
    id: overrides.id ?? `llm-${providerId}-${Math.random().toString(36).slice(2, 8)}`,
    providerId,
    label: overrides.label ?? `${meta.name} Default`,
    enabled: overrides.enabled ?? false,
    apiKey: overrides.apiKey ?? '',
    baseUrl: overrides.baseUrl ?? meta.defaultBaseUrl,
    defaultModel: overrides.defaultModel ?? models[0]?.id ?? 'gpt-4.1',
    organizationId: overrides.organizationId,
    extraHeaders: overrides.extraHeaders ?? {},
    customPricing: overrides.customPricing,
    createdAt: overrides.createdAt ?? now,
    updatedAt: overrides.updatedAt ?? now
  };
}

export function createDefaultLlmProviderConfigs(): LlmProviderKeyConfig[] {
  return [
    createLlmProviderConfig('anthropic', {
      id: 'llm-anthropic-default',
      label: 'Anthropic (Claude)',
      defaultModel: 'claude-sonnet-4-20250514'
    }),
    createLlmProviderConfig('openai', {
      id: 'llm-openai-default',
      label: 'OpenAI (GPT-4.1)',
      defaultModel: 'gpt-4.1'
    }),
    createLlmProviderConfig('github_copilot', {
      id: 'llm-copilot-default',
      label: 'GitHub Copilot / Models',
      defaultModel: 'openai/gpt-4.1'
    }),
    createLlmProviderConfig('openrouter', {
      id: 'llm-openrouter-default',
      label: 'OpenRouter Gateway',
      defaultModel: 'anthropic/claude-sonnet-4'
    }),
    createLlmProviderConfig('custom_openai', {
      id: 'llm-custom-local',
      label: 'Custom Local (Ollama / vLLM)',
      defaultModel: 'qwen2.5:14b'
    })
  ];
}

function safeJsonParse(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function buildAnthropicAdapter(): LlmProviderAdapter {
  const meta = LLM_PROVIDER_META.anthropic;
  return {
    meta,
    async chat(config, request) {
      const startedAt = Date.now();
      const baseUrl = (config.baseUrl || meta.defaultBaseUrl).replace(/\/$/, '');
      const systemParts = request.messages.filter((m) => m.role === 'system').map((m) => m.content);
      const nonSystem = request.messages
        .filter((m) => m.role !== 'system')
        .map((m) => ({
          role: m.role === 'tool' ? 'user' : m.role,
          content: m.role === 'tool' ? `[Tool Result ${m.name ?? ''}]: ${m.content}` : m.content
        }));

      const payload: Record<string, unknown> = {
        model: request.model || config.defaultModel,
        max_tokens: request.maxTokens ?? 2048,
        temperature: request.temperature ?? 0.2,
        messages: nonSystem.length > 0 ? nonSystem : [{ role: 'user', content: 'Hello' }]
      };
      if (systemParts.length > 0) {
        payload.system = systemParts.join('\n\n');
      }
      if (request.tools && request.tools.length > 0) {
        payload.tools = request.tools.map((t) => ({
          name: t.name,
          description: t.description,
          input_schema: t.inputSchema
        }));
      }

      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'x-api-key': config.apiKey.trim(),
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
        ...(config.extraHeaders ?? {})
      };

      const res = await fetch(`${baseUrl}/messages`, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
        signal: request.signal
      });
      const latencyMs = Math.max(1, Date.now() - startedAt);
      const data = (await res.json()) as {
        error?: { message?: string };
        content?: Array<{ type: string; text?: string; id?: string; name?: string; input?: Record<string, unknown> }>;
        stop_reason?: string;
        usage?: {
          input_tokens?: number;
          output_tokens?: number;
          cache_read_input_tokens?: number;
          cache_creation_input_tokens?: number;
        };
      };

      if (!res.ok) {
        throw new Error(`Anthropic API error (${res.status}): ${data.error?.message ?? res.statusText}`);
      }

      const blocks = data.content ?? [];
      const textContent = blocks
        .filter((b) => b.type === 'text' && typeof b.text === 'string')
        .map((b) => b.text)
        .join('\n')
        .trim();
      const toolCalls: LlmToolCall[] = blocks
        .filter((b) => b.type === 'tool_use' && b.name)
        .map((b, idx) => ({
          id: b.id ?? `anth-tool-${idx}`,
          name: b.name as string,
          arguments: b.input ?? {}
        }));

      const tokensIn = data.usage?.input_tokens ?? estimateMessagesTokens(request.messages);
      const tokensOut = data.usage?.output_tokens ?? estimateTextTokens(textContent);
      const cacheReadTokens = data.usage?.cache_read_input_tokens ?? 0;
      const cacheWriteTokens = data.usage?.cache_creation_input_tokens ?? 0;
      const usage: LlmTokenUsage = {
        tokensIn,
        tokensOut,
        cacheReadTokens,
        cacheWriteTokens,
        totalTokens: tokensIn + tokensOut + cacheReadTokens + cacheWriteTokens
      };
      const model = request.model || config.defaultModel;
      const estimatedCostUsd = calculateTokenCostUsd(model, usage, 'anthropic', config.customPricing);

      return {
        providerId: 'anthropic',
        model,
        content: textContent,
        toolCalls,
        usage,
        estimatedCostUsd,
        latencyMs,
        stopReason: data.stop_reason ?? 'end_turn',
        raw: data
      };
    },
    async testConnection(config) {
      const started = Date.now();
      if (!config.apiKey.trim()) {
        return { ok: false, providerId: 'anthropic', latencyMs: 0, message: 'API key is empty.' };
      }
      try {
        const resp = await this.chat(config, {
          model: config.defaultModel,
          messages: [{ role: 'user', content: 'Respond with OK.' }],
          maxTokens: 16,
          temperature: 0
        });
        return {
          ok: true,
          providerId: 'anthropic',
          latencyMs: resp.latencyMs,
          modelTested: resp.model,
          message: `Connected (${resp.model}) in ${resp.latencyMs}ms.`
        };
      } catch (err) {
        return {
          ok: false,
          providerId: 'anthropic',
          latencyMs: Date.now() - started,
          message: (err as Error).message
        };
      }
    }
  };
}

function buildOpenAiCompatibleAdapter(providerId: Exclude<LlmProviderId, 'anthropic'>): LlmProviderAdapter {
  const meta = LLM_PROVIDER_META[providerId];
  return {
    meta,
    async chat(config, request) {
      const startedAt = Date.now();
      const baseUrl = (config.baseUrl || meta.defaultBaseUrl).replace(/\/$/, '');
      const model = request.model || config.defaultModel;

      const messages = request.messages.map((m) => {
        if (m.role === 'tool') {
          return {
            role: 'tool',
            tool_call_id: m.toolCallId ?? 'tool-call',
            name: m.name,
            content: m.content
          };
        }
        if (m.role === 'assistant' && m.toolCalls && m.toolCalls.length > 0) {
          return {
            role: 'assistant',
            content: m.content || null,
            tool_calls: m.toolCalls.map((tc) => ({
              id: tc.id,
              type: 'function',
              function: {
                name: tc.name,
                arguments: JSON.stringify(tc.arguments)
              }
            }))
          };
        }
        return { role: m.role, content: m.content };
      });

      const payload: Record<string, unknown> = {
        model,
        messages,
        max_tokens: request.maxTokens ?? 2048,
        temperature: request.temperature ?? 0.2
      };

      if (request.responseFormat === 'json') {
        payload.response_format = { type: 'json_object' };
      }
      if (request.tools && request.tools.length > 0) {
        payload.tools = request.tools.map((t) => ({
          type: 'function',
          function: {
            name: t.name,
            description: t.description,
            parameters: t.inputSchema
          }
        }));
      }

      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        ...(config.extraHeaders ?? {})
      };
      if (config.apiKey.trim()) {
        headers.Authorization = `Bearer ${config.apiKey.trim()}`;
      }
      if (config.organizationId?.trim() && providerId === 'openai') {
        headers['OpenAI-Organization'] = config.organizationId.trim();
      }
      if (providerId === 'openrouter') {
        headers['HTTP-Referer'] = headers['HTTP-Referer'] ?? 'https://modelscaper.studio';
        headers['X-Title'] = headers['X-Title'] ?? 'ModelScaper Studio';
      }

      const endpoint = baseUrl.endsWith('/chat/completions') ? baseUrl : `${baseUrl}/chat/completions`;
      const res = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
        signal: request.signal
      });
      const latencyMs = Math.max(1, Date.now() - startedAt);
      const data = (await res.json()) as {
        error?: { message?: string };
        choices?: Array<{
          finish_reason?: string;
          message?: {
            content?: string | null;
            tool_calls?: Array<{
              id?: string;
              function?: { name?: string; arguments?: string };
            }>;
          };
        }>;
        usage?: {
          prompt_tokens?: number;
          completion_tokens?: number;
          prompt_tokens_details?: { cached_tokens?: number };
          cache_read_input_tokens?: number;
          cache_creation_input_tokens?: number;
        };
      };

      if (!res.ok) {
        throw new Error(`${meta.name} API error (${res.status}): ${data.error?.message ?? res.statusText}`);
      }

      const choice = data.choices?.[0];
      const textContent = (choice?.message?.content ?? '').trim();
      const toolCalls: LlmToolCall[] = (choice?.message?.tool_calls ?? [])
        .filter((tc) => tc.function?.name)
        .map((tc, idx) => ({
          id: tc.id ?? `oai-tool-${idx}`,
          name: tc.function?.name as string,
          arguments: safeJsonParse(tc.function?.arguments ?? '{}')
        }));

      const rawPromptTokens = data.usage?.prompt_tokens ?? estimateMessagesTokens(request.messages);
      const cacheReadTokens =
        data.usage?.prompt_tokens_details?.cached_tokens ?? data.usage?.cache_read_input_tokens ?? 0;
      const cacheWriteTokens = data.usage?.cache_creation_input_tokens ?? 0;
      const tokensIn = Math.max(0, rawPromptTokens - cacheReadTokens);
      const tokensOut = data.usage?.completion_tokens ?? estimateTextTokens(textContent);

      const usage: LlmTokenUsage = {
        tokensIn,
        tokensOut,
        cacheReadTokens,
        cacheWriteTokens,
        totalTokens: tokensIn + tokensOut + cacheReadTokens + cacheWriteTokens
      };
      const estimatedCostUsd = calculateTokenCostUsd(model, usage, providerId, config.customPricing);

      return {
        providerId,
        model,
        content: textContent,
        toolCalls,
        usage,
        estimatedCostUsd,
        latencyMs,
        stopReason: choice?.finish_reason ?? 'stop',
        raw: data
      };
    },
    async testConnection(config) {
      const started = Date.now();
      if (meta.requiresApiKey && !config.apiKey.trim()) {
        return { ok: false, providerId, latencyMs: 0, message: 'API key is empty.' };
      }
      if (!config.baseUrl.trim()) {
        return { ok: false, providerId, latencyMs: 0, message: 'Base URL is empty.' };
      }
      try {
        const resp = await this.chat(config, {
          model: config.defaultModel,
          messages: [{ role: 'user', content: 'Reply with OK.' }],
          maxTokens: 16,
          temperature: 0
        });
        return {
          ok: true,
          providerId,
          latencyMs: resp.latencyMs,
          modelTested: resp.model,
          message: `Connected (${resp.model}) in ${resp.latencyMs}ms.`
        };
      } catch (err) {
        return {
          ok: false,
          providerId,
          latencyMs: Date.now() - started,
          message: (err as Error).message
        };
      }
    }
  };
}

export const LLM_PROVIDER_ADAPTERS: Record<LlmProviderId, LlmProviderAdapter> = {
  anthropic: buildAnthropicAdapter(),
  openai: buildOpenAiCompatibleAdapter('openai'),
  github_copilot: buildOpenAiCompatibleAdapter('github_copilot'),
  openrouter: buildOpenAiCompatibleAdapter('openrouter'),
  custom_openai: buildOpenAiCompatibleAdapter('custom_openai')
};

export function getLlmProviderAdapter(providerId: LlmProviderId): LlmProviderAdapter {
  return LLM_PROVIDER_ADAPTERS[providerId];
}

export async function invokeLlmChat(
  config: LlmProviderKeyConfig,
  request: LlmChatRequest
): Promise<LlmChatResponse> {
  const adapter = getLlmProviderAdapter(config.providerId);
  return adapter.chat(config, request);
}

export async function testLlmProviderConnection(
  config: LlmProviderKeyConfig
): Promise<LlmConnectionTestResult> {
  const adapter = getLlmProviderAdapter(config.providerId);
  return adapter.testConnection(config);
}
