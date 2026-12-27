export type LlmProviderId =
  | 'claude_code_cli'
  | 'codex_cli'
  | 'github_copilot'
  | 'antigravity_cli'
  | 'anthropic'
  | 'openai'
  | 'openrouter'
  | 'custom_openai';

export type LlmTransportMode = 'http_api' | 'cli_headless' | 'copilot_sdk';
export type LlmReasoningEffort = 'low' | 'medium' | 'high' | 'xhigh';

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
  apiFormat: 'anthropic_messages' | 'openai_chat_completions' | 'cli_headless';
  defaultTransport: LlmTransportMode;
  supportedTransports: LlmTransportMode[];
  defaultCliBinary?: string;
  requiresApiKey: boolean;
  apiKeyPlaceholder: string;
  description: string;
}

export interface LlmProviderKeyConfig {
  id: string;
  providerId: LlmProviderId;
  label: string;
  enabled: boolean;
  transport?: LlmTransportMode;
  cliBinary?: string;
  cliArgs?: string;
  reasoningEffort?: LlmReasoningEffort;
  workingDir?: string;
  apiKey: string;
  baseUrl: string;
  defaultModel: string;
  organizationId?: string;
  extraHeaders?: Record<string, string>;
  customPricing?: LlmModelPricing;
  createdAt: string;
  updatedAt: string;
}

export interface CliOAuthProviderStatus {
  providerId: 'claude_code_cli' | 'codex_cli' | 'github_copilot' | 'antigravity_cli';
  authenticated: boolean;
  authMethod: 'oauth_cli' | 'oauth_token' | 'env_var' | 'none';
  accountLabel: string | null;
  health: 'healthy' | 'expiring_soon' | 'expired' | 'not_connected';
  expiresAt: string | null;
  expiresInSec: number | null;
  hasRefreshToken: boolean;
  autoRefreshEnabled: boolean;
  lastRefreshAt: string | null;
  lastError: string | null;
}

export interface CliOAuthStatusResponse {
  checkedAt: string;
  autoRefreshIntervalSec: number;
  providers: Record<string, CliOAuthProviderStatus>;
}

export interface CliOAuthFlowState {
  flowId: string;
  providerId: string;
  state: 'awaiting_user' | 'completed' | 'failed' | 'cancelled';
  verificationUrl: string | null;
  userCode: string | null;
  needsCodePaste: boolean;
  message: string;
  logTail: string;
  createdAt: string;
  updatedAt: string;
}

export interface HeadlessCliRunnerStatusEntry {
  installed: boolean;
  binaryPath: string | null;
  version: string | null;
  sdkInstalled?: boolean;
  hasAuthSession: boolean;
  oauth?: CliOAuthProviderStatus;
  installHint: string;
}

export interface HeadlessCliStatusResponse {
  checkedAt: string;
  claude_code_cli: HeadlessCliRunnerStatusEntry;
  codex_cli: HeadlessCliRunnerStatusEntry;
  github_copilot: HeadlessCliRunnerStatusEntry;
  antigravity_cli: HeadlessCliRunnerStatusEntry;
}

export interface VendoredAiSkillSummary {
  name: string;
  slug: string;
  description: string;
  sourceRepo: string;
  license: string;
  pinnedCommit: string | null;
  autoUpdate: false;
  audited: boolean;
  files: number;
  scriptsCount: number;
  referencesCount: number;
  treeSha256: string | null;
  skillPath: string;
}

export interface VendoredAiSkillDetail extends VendoredAiSkillSummary {
  scripts: string[];
  references: string[];
  skillMd: string;
}

export interface VendoredAiSkillsResponse {
  skillsDir: string;
  autoUpdate: false;
  autoUpdatePolicy: string;
  provenance: {
    sourceRepo?: string;
    license?: string;
    pinnedCommit?: string;
    vendoredAt?: string;
    securityAudit?: {
      status?: string;
      filesScanned?: number;
      promptOverrideFindings?: number;
      secretExfilFindings?: number;
      evalExecOsSystemShellTrueFindings?: number;
      maliciousHiddenUnicodeFindings?: number;
    };
  } | null;
  skills: VendoredAiSkillSummary[];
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
  runner?: string;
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
  claude_code_cli: {
    id: 'claude_code_cli',
    name: 'Claude Code CLI (Headless)',
    vendor: 'Anthropic',
    defaultBaseUrl: 'https://api.anthropic.com/v1',
    docsUrl: 'https://code.claude.com/docs/en/headless',
    apiFormat: 'cli_headless',
    defaultTransport: 'cli_headless',
    supportedTransports: ['cli_headless'],
    defaultCliBinary: 'claude',
    requiresApiKey: false,
    apiKeyPlaceholder: 'Optional ANTHROPIC_API_KEY / CLAUDE_CODE_OAUTH_TOKEN (blank uses OAuth login)',
    description:
      'Runs local Claude Code CLI headless (`claude -p --output-format json`) with OAuth sign-in, auto-refresh, or 1-year setup-token.'
  },
  codex_cli: {
    id: 'codex_cli',
    name: 'OpenAI Codex CLI (Headless)',
    vendor: 'OpenAI',
    defaultBaseUrl: 'https://api.openai.com/v1',
    docsUrl: 'https://developers.openai.com/codex/cli',
    apiFormat: 'cli_headless',
    defaultTransport: 'cli_headless',
    supportedTransports: ['cli_headless'],
    defaultCliBinary: 'codex',
    requiresApiKey: false,
    apiKeyPlaceholder: 'Optional OPENAI_API_KEY (blank uses codex login --device-auth OAuth)',
    description:
      'Runs OpenAI Codex CLI headless (`codex exec --json`) with ChatGPT/OpenAI device-code OAuth & atomic single-use refresh-token rotation.'
  },
  github_copilot: {
    id: 'github_copilot',
    name: 'GitHub Copilot (CLI / SDK)',
    vendor: 'GitHub',
    defaultBaseUrl: 'https://models.github.ai/inference',
    docsUrl: 'https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-programmatic-reference',
    apiFormat: 'cli_headless',
    defaultTransport: 'copilot_sdk',
    supportedTransports: ['copilot_sdk', 'cli_headless', 'http_api'],
    defaultCliBinary: 'copilot',
    requiresApiKey: false,
    apiKeyPlaceholder: 'Optional COPILOT_GITHUB_TOKEN / ghp_... (blank uses copilot login session)',
    description:
      'Runs via @github/copilot-sdk (JSON-RPC) or headless Copilot CLI (`copilot -p --output-format json`), plus optional GitHub Models HTTP API & 100+ live models.'
  },
  antigravity_cli: {
    id: 'antigravity_cli',
    name: 'Google Antigravity CLI (Headless)',
    vendor: 'Google',
    defaultBaseUrl: 'https://antigravity.google',
    docsUrl: 'https://antigravity.google/docs/cli/headless/',
    apiFormat: 'cli_headless',
    defaultTransport: 'cli_headless',
    supportedTransports: ['cli_headless'],
    defaultCliBinary: 'agy',
    requiresApiKey: false,
    apiKeyPlaceholder: 'Optional GEMINI_API_KEY (blank uses cached agy OAuth / Google Cloud ADC)',
    description:
      'Runs Google Antigravity CLI headless (`agy -p --output-format json`) with Gemini Neon, Helium, Carbon, Hydrogen, Argon & Claude 5.6.'
  },
  anthropic: {
    id: 'anthropic',
    name: 'Anthropic API',
    vendor: 'Anthropic',
    defaultBaseUrl: 'https://api.anthropic.com/v1',
    docsUrl: 'https://platform.claude.com/docs/en/models/overview',
    apiFormat: 'anthropic_messages',
    defaultTransport: 'http_api',
    supportedTransports: ['http_api'],
    requiresApiKey: true,
    apiKeyPlaceholder: 'sk-ant-api03-...',
    description: 'Direct Anthropic Messages API (Claude Opus 5.6, Sonnet 5.6, Fable 5.2, Haiku 4.5) with 1M context & prompt caching.'
  },
  openai: {
    id: 'openai',
    name: 'OpenAI API',
    vendor: 'OpenAI',
    defaultBaseUrl: 'https://api.openai.com/v1',
    docsUrl: 'https://developers.openai.com/api/docs/models',
    apiFormat: 'openai_chat_completions',
    defaultTransport: 'http_api',
    supportedTransports: ['http_api'],
    requiresApiKey: true,
    apiKeyPlaceholder: 'sk-proj-...',
    description: 'Direct OpenAI API (GPT-6.3 Astra, GPT-6.2 Sol, GPT-6 Luna, o4-mini) with structured JSON, tools, and cached tokens.'
  },
  openrouter: {
    id: 'openrouter',
    name: 'OpenRouter',
    vendor: 'OpenRouter',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    docsUrl: 'https://openrouter.ai/docs/api-reference/overview',
    apiFormat: 'openai_chat_completions',
    defaultTransport: 'http_api',
    supportedTransports: ['http_api'],
    requiresApiKey: true,
    apiKeyPlaceholder: 'sk-or-v1-...',
    description: 'Unified gateway to 300+ live models (GPT-6.3 Astra, Claude 5.6, Gemini 4 Argon, DeepSeek, Llama 4) via one key.'
  },
  custom_openai: {
    id: 'custom_openai',
    name: 'Custom OpenAI-Compatible',
    vendor: 'Custom / Local',
    defaultBaseUrl: 'http://localhost:11434/v1',
    docsUrl: 'https://developers.openai.com/api/docs/models',
    apiFormat: 'openai_chat_completions',
    defaultTransport: 'http_api',
    supportedTransports: ['http_api'],
    requiresApiKey: false,
    apiKeyPlaceholder: 'Optional API key (leave blank for local Ollama/LM Studio)',
    description: 'Any OpenAI-compatible endpoint: Ollama, LM Studio, vLLM, LiteLLM proxy, or enterprise gateway.'
  }
};

export const LLM_MODEL_CATALOG: LlmModelSpec[] = [
  // Claude Code CLI (Headless `claude -p`, Dec 2026)
  {
    id: 'claude-opus-5-6',
    providerId: 'claude_code_cli',
    displayName: 'Claude Code · Claude Opus 5.6',
    contextWindow: 1_000_000,
    maxOutputTokens: 64_000,
    supportsTools: true,
    supportsVision: true,
    supportsJsonMode: true,
    pricing: { inputPer1MUsd: 5.0, outputPer1MUsd: 25.0, cacheReadPer1MUsd: 0.5, cacheWritePer1MUsd: 6.25 },
    recommendedRoles: ['critic', 'generator'],
    notes: 'Runs via local `claude -p --output-format json` using your Claude Code subscription or ANTHROPIC_API_KEY.'
  },
  {
    id: 'claude-sonnet-5-6',
    providerId: 'claude_code_cli',
    displayName: 'Claude Code · Claude Sonnet 5.6',
    contextWindow: 1_000_000,
    maxOutputTokens: 64_000,
    supportsTools: true,
    supportsVision: true,
    supportsJsonMode: true,
    pricing: { inputPer1MUsd: 3.0, outputPer1MUsd: 15.0, cacheReadPer1MUsd: 0.3, cacheWritePer1MUsd: 3.75 },
    recommendedRoles: ['generator', 'critic', 'assistant'],
    notes: 'Default headless Claude Code workhorse with 1M context.'
  },
  {
    id: 'claude-fable-5-2',
    providerId: 'claude_code_cli',
    displayName: 'Claude Code · Claude Fable 5.2',
    contextWindow: 1_000_000,
    maxOutputTokens: 32_768,
    supportsTools: true,
    supportsVision: true,
    supportsJsonMode: true,
    pricing: { inputPer1MUsd: 2.0, outputPer1MUsd: 10.0, cacheReadPer1MUsd: 0.2, cacheWritePer1MUsd: 2.5 },
    recommendedRoles: ['generator', 'assistant']
  },
  {
    id: 'claude-haiku-4-5',
    providerId: 'claude_code_cli',
    displayName: 'Claude Code · Claude Haiku 4.5',
    contextWindow: 200_000,
    maxOutputTokens: 16_384,
    supportsTools: true,
    supportsVision: true,
    supportsJsonMode: true,
    pricing: { inputPer1MUsd: 0.8, outputPer1MUsd: 4.0, cacheReadPer1MUsd: 0.08, cacheWritePer1MUsd: 1.0 },
    recommendedRoles: ['assistant', 'critic']
  },

  // OpenAI Codex CLI (Headless `codex exec --json`, Dec 2026)
  {
    id: 'gpt-6.3-astra',
    providerId: 'codex_cli',
    displayName: 'Codex CLI · GPT-6.3 Astra',
    contextWindow: 1_000_000,
    maxOutputTokens: 65_536,
    supportsTools: true,
    supportsVision: true,
    supportsJsonMode: true,
    pricing: { inputPer1MUsd: 2.5, outputPer1MUsd: 15.0, cacheReadPer1MUsd: 0.25, cacheWritePer1MUsd: 2.5 },
    recommendedRoles: ['generator', 'critic', 'assistant'],
    notes: 'Runs via local `codex exec --json` using ChatGPT/OpenAI device-code OAuth with auto-refresh.'
  },
  {
    id: 'gpt-6.2-sol',
    providerId: 'codex_cli',
    displayName: 'Codex CLI · GPT-6.2 Sol',
    contextWindow: 1_000_000,
    maxOutputTokens: 65_536,
    supportsTools: true,
    supportsVision: true,
    supportsJsonMode: true,
    pricing: { inputPer1MUsd: 1.5, outputPer1MUsd: 10.0, cacheReadPer1MUsd: 0.15, cacheWritePer1MUsd: 1.5 },
    recommendedRoles: ['generator', 'critic', 'assistant']
  },
  {
    id: 'gpt-6-luna',
    providerId: 'codex_cli',
    displayName: 'Codex CLI · GPT-6 Luna',
    contextWindow: 1_000_000,
    maxOutputTokens: 32_768,
    supportsTools: true,
    supportsVision: true,
    supportsJsonMode: true,
    pricing: { inputPer1MUsd: 0.3, outputPer1MUsd: 2.0, cacheReadPer1MUsd: 0.03, cacheWritePer1MUsd: 0.3 },
    recommendedRoles: ['assistant', 'critic']
  },
  {
    id: 'o4-mini',
    providerId: 'codex_cli',
    displayName: 'Codex CLI · o4-mini',
    contextWindow: 200_000,
    maxOutputTokens: 100_000,
    supportsTools: true,
    supportsVision: true,
    supportsJsonMode: true,
    pricing: { inputPer1MUsd: 1.1, outputPer1MUsd: 4.4, cacheReadPer1MUsd: 0.275, cacheWritePer1MUsd: 1.1 },
    recommendedRoles: ['critic']
  },

  // Google Antigravity CLI (Headless `agy -p`, Dec 2026)
  {
    id: 'gemini-neon',
    providerId: 'antigravity_cli',
    displayName: 'Antigravity · Gemini Neon (Flagship)',
    contextWindow: 2_000_000,
    maxOutputTokens: 65_536,
    supportsTools: true,
    supportsVision: true,
    supportsJsonMode: true,
    pricing: { inputPer1MUsd: 0, outputPer1MUsd: 0, cacheReadPer1MUsd: 0, cacheWritePer1MUsd: 0 },
    recommendedRoles: ['generator', 'critic'],
    notes: 'Google Antigravity flagship reasoning model via `agy -p --output-format json` (supports low/medium/high/xhigh effort).'
  },
  {
    id: 'gemini-helium',
    providerId: 'antigravity_cli',
    displayName: 'Antigravity · Gemini Helium (Fast Executor)',
    contextWindow: 1_000_000,
    maxOutputTokens: 65_536,
    supportsTools: true,
    supportsVision: true,
    supportsJsonMode: true,
    pricing: { inputPer1MUsd: 0, outputPer1MUsd: 0, cacheReadPer1MUsd: 0, cacheWritePer1MUsd: 0 },
    recommendedRoles: ['assistant', 'generator', 'critic'],
    notes: 'High-efficiency Gemini model available on all Antigravity plans.'
  },
  {
    id: 'gemini-carbon',
    providerId: 'antigravity_cli',
    displayName: 'Antigravity · Gemini Carbon',
    contextWindow: 2_000_000,
    maxOutputTokens: 65_536,
    supportsTools: true,
    supportsVision: true,
    supportsJsonMode: true,
    pricing: { inputPer1MUsd: 0, outputPer1MUsd: 0, cacheReadPer1MUsd: 0, cacheWritePer1MUsd: 0 },
    recommendedRoles: ['critic', 'generator']
  },
  {
    id: 'gemini-hydrogen',
    providerId: 'antigravity_cli',
    displayName: 'Antigravity · Gemini Hydrogen',
    contextWindow: 1_000_000,
    maxOutputTokens: 65_536,
    supportsTools: true,
    supportsVision: true,
    supportsJsonMode: true,
    pricing: { inputPer1MUsd: 0, outputPer1MUsd: 0, cacheReadPer1MUsd: 0, cacheWritePer1MUsd: 0 },
    recommendedRoles: ['assistant', 'critic']
  },
  {
    id: 'gemini-argon',
    providerId: 'antigravity_cli',
    displayName: 'Antigravity · Gemini Argon (Enterprise)',
    contextWindow: 2_000_000,
    maxOutputTokens: 65_536,
    supportsTools: true,
    supportsVision: true,
    supportsJsonMode: true,
    pricing: { inputPer1MUsd: 0, outputPer1MUsd: 0, cacheReadPer1MUsd: 0, cacheWritePer1MUsd: 0 },
    recommendedRoles: ['critic', 'generator']
  },
  {
    id: 'claude-sonnet-5-6',
    providerId: 'antigravity_cli',
    displayName: 'Antigravity · Claude Sonnet 5.6',
    contextWindow: 1_000_000,
    maxOutputTokens: 64_000,
    supportsTools: true,
    supportsVision: true,
    supportsJsonMode: true,
    pricing: { inputPer1MUsd: 0, outputPer1MUsd: 0, cacheReadPer1MUsd: 0, cacheWritePer1MUsd: 0 },
    recommendedRoles: ['generator', 'critic', 'assistant']
  },

  // Anthropic API (Dec 2026)
  {
    id: 'claude-opus-5-6',
    providerId: 'anthropic',
    displayName: 'Claude Opus 5.6',
    contextWindow: 1_000_000,
    maxOutputTokens: 64_000,
    supportsTools: true,
    supportsVision: true,
    supportsJsonMode: true,
    pricing: { inputPer1MUsd: 5.0, outputPer1MUsd: 25.0, cacheReadPer1MUsd: 0.5, cacheWritePer1MUsd: 6.25 },
    recommendedRoles: ['critic', 'generator'],
    notes: 'Flagship Dec 2026 hybrid reasoning model built for complex 3D design & coding.'
  },
  {
    id: 'claude-sonnet-5-6',
    providerId: 'anthropic',
    displayName: 'Claude Sonnet 5.6',
    contextWindow: 1_000_000,
    maxOutputTokens: 64_000,
    supportsTools: true,
    supportsVision: true,
    supportsJsonMode: true,
    pricing: { inputPer1MUsd: 3.0, outputPer1MUsd: 15.0, cacheReadPer1MUsd: 0.3, cacheWritePer1MUsd: 3.75 },
    recommendedRoles: ['generator', 'critic', 'assistant'],
    notes: 'Fast Dec 2026 frontier workhorse with 1M context.'
  },
  {
    id: 'claude-fable-5-2',
    providerId: 'anthropic',
    displayName: 'Claude Fable 5.2',
    contextWindow: 1_000_000,
    maxOutputTokens: 32_768,
    supportsTools: true,
    supportsVision: true,
    supportsJsonMode: true,
    pricing: { inputPer1MUsd: 2.0, outputPer1MUsd: 10.0, cacheReadPer1MUsd: 0.2, cacheWritePer1MUsd: 2.5 },
    recommendedRoles: ['generator', 'assistant'],
    notes: 'Creative art direction, style sheets, and narrative assets.'
  },
  {
    id: 'claude-sonnet-4-6',
    providerId: 'anthropic',
    displayName: 'Claude Sonnet 4.6',
    contextWindow: 1_000_000,
    maxOutputTokens: 32_768,
    supportsTools: true,
    supportsVision: true,
    supportsJsonMode: true,
    pricing: { inputPer1MUsd: 3.0, outputPer1MUsd: 15.0, cacheReadPer1MUsd: 0.3, cacheWritePer1MUsd: 3.75 },
    recommendedRoles: ['generator', 'critic', 'assistant']
  },
  {
    id: 'claude-haiku-4-5',
    providerId: 'anthropic',
    displayName: 'Claude Haiku 4.5',
    contextWindow: 200_000,
    maxOutputTokens: 16_384,
    supportsTools: true,
    supportsVision: true,
    supportsJsonMode: true,
    pricing: { inputPer1MUsd: 0.8, outputPer1MUsd: 4.0, cacheReadPer1MUsd: 0.08, cacheWritePer1MUsd: 1.0 },
    recommendedRoles: ['assistant', 'critic'],
    notes: 'Ultra-fast, low-cost QA reviewer and studio command runner.'
  },

  // OpenAI (Dec 2026)
  {
    id: 'gpt-6.3-astra',
    providerId: 'openai',
    displayName: 'GPT-6.3 Astra',
    contextWindow: 1_000_000,
    maxOutputTokens: 65_536,
    supportsTools: true,
    supportsVision: true,
    supportsJsonMode: true,
    pricing: { inputPer1MUsd: 2.5, outputPer1MUsd: 15.0, cacheReadPer1MUsd: 0.25, cacheWritePer1MUsd: 2.5 },
    recommendedRoles: ['generator', 'critic', 'assistant'],
    notes: 'OpenAI flagship Dec 2026 frontier model for coding, reasoning & agentic workflows.'
  },
  {
    id: 'gpt-6.2-sol',
    providerId: 'openai',
    displayName: 'GPT-6.2 Sol',
    contextWindow: 1_000_000,
    maxOutputTokens: 65_536,
    supportsTools: true,
    supportsVision: true,
    supportsJsonMode: true,
    pricing: { inputPer1MUsd: 1.5, outputPer1MUsd: 10.0, cacheReadPer1MUsd: 0.15, cacheWritePer1MUsd: 1.5 },
    recommendedRoles: ['generator', 'critic', 'assistant'],
    notes: 'Balanced intelligence & cost for everyday generation and review.'
  },
  {
    id: 'gpt-6-luna',
    providerId: 'openai',
    displayName: 'GPT-6 Luna',
    contextWindow: 1_000_000,
    maxOutputTokens: 32_768,
    supportsTools: true,
    supportsVision: true,
    supportsJsonMode: true,
    pricing: { inputPer1MUsd: 0.3, outputPer1MUsd: 2.0, cacheReadPer1MUsd: 0.03, cacheWritePer1MUsd: 0.3 },
    recommendedRoles: ['assistant', 'critic'],
    notes: 'Cost-sensitive, high-volume fast studio assistant.'
  },
  {
    id: 'gpt-5.6-sol',
    providerId: 'openai',
    displayName: 'GPT-5.6 Sol',
    contextWindow: 400_000,
    maxOutputTokens: 32_768,
    supportsTools: true,
    supportsVision: true,
    supportsJsonMode: true,
    pricing: { inputPer1MUsd: 1.25, outputPer1MUsd: 10.0, cacheReadPer1MUsd: 0.125, cacheWritePer1MUsd: 1.25 },
    recommendedRoles: ['generator', 'critic']
  },
  {
    id: 'o4-mini',
    providerId: 'openai',
    displayName: 'o4-mini',
    contextWindow: 200_000,
    maxOutputTokens: 100_000,
    supportsTools: true,
    supportsVision: true,
    supportsJsonMode: true,
    pricing: { inputPer1MUsd: 1.1, outputPer1MUsd: 4.4, cacheReadPer1MUsd: 0.275, cacheWritePer1MUsd: 1.1 },
    recommendedRoles: ['critic'],
    notes: 'Fast analytical reasoning for topology, rigging & joint limits.'
  },

  // GitHub Copilot / GitHub Models (Dec 2026 — plus live catalog sync!)
  {
    id: 'openai/gpt-6.3-astra',
    providerId: 'github_copilot',
    displayName: 'GitHub Models · GPT-6.3 Astra',
    contextWindow: 1_000_000,
    maxOutputTokens: 65_536,
    supportsTools: true,
    supportsVision: true,
    supportsJsonMode: true,
    pricing: { inputPer1MUsd: 2.5, outputPer1MUsd: 15.0, cacheReadPer1MUsd: 0.25, cacheWritePer1MUsd: 2.5 },
    recommendedRoles: ['generator', 'critic', 'assistant']
  },
  {
    id: 'openai/gpt-6.2-sol',
    providerId: 'github_copilot',
    displayName: 'GitHub Models · GPT-6.2 Sol',
    contextWindow: 1_000_000,
    maxOutputTokens: 65_536,
    supportsTools: true,
    supportsVision: true,
    supportsJsonMode: true,
    pricing: { inputPer1MUsd: 1.5, outputPer1MUsd: 10.0, cacheReadPer1MUsd: 0.15, cacheWritePer1MUsd: 1.5 },
    recommendedRoles: ['generator', 'critic', 'assistant']
  },
  {
    id: 'openai/gpt-6-luna',
    providerId: 'github_copilot',
    displayName: 'GitHub Models · GPT-6 Luna',
    contextWindow: 1_000_000,
    maxOutputTokens: 32_768,
    supportsTools: true,
    supportsVision: true,
    supportsJsonMode: true,
    pricing: { inputPer1MUsd: 0.3, outputPer1MUsd: 2.0, cacheReadPer1MUsd: 0.03, cacheWritePer1MUsd: 0.3 },
    recommendedRoles: ['assistant', 'critic']
  },
  {
    id: 'anthropic/claude-opus-5-6',
    providerId: 'github_copilot',
    displayName: 'GitHub Copilot · Claude Opus 5.6',
    contextWindow: 1_000_000,
    maxOutputTokens: 64_000,
    supportsTools: true,
    supportsVision: true,
    supportsJsonMode: true,
    pricing: { inputPer1MUsd: 5.0, outputPer1MUsd: 25.0, cacheReadPer1MUsd: 0.5, cacheWritePer1MUsd: 6.25 },
    recommendedRoles: ['critic', 'generator']
  },
  {
    id: 'anthropic/claude-sonnet-5-6',
    providerId: 'github_copilot',
    displayName: 'GitHub Copilot · Claude Sonnet 5.6',
    contextWindow: 1_000_000,
    maxOutputTokens: 64_000,
    supportsTools: true,
    supportsVision: true,
    supportsJsonMode: true,
    pricing: { inputPer1MUsd: 3.0, outputPer1MUsd: 15.0, cacheReadPer1MUsd: 0.3, cacheWritePer1MUsd: 3.75 },
    recommendedRoles: ['generator', 'critic', 'assistant']
  },
  {
    id: 'google/gemini-3.8-flash',
    providerId: 'github_copilot',
    displayName: 'GitHub Models · Gemini 3.8 Flash',
    contextWindow: 1_000_000,
    maxOutputTokens: 65_536,
    supportsTools: true,
    supportsVision: true,
    supportsJsonMode: true,
    pricing: { inputPer1MUsd: 0.5, outputPer1MUsd: 3.0, cacheReadPer1MUsd: 0.05, cacheWritePer1MUsd: 0.5 },
    recommendedRoles: ['assistant', 'critic']
  },
  {
    id: 'meta/llama-4-maverick',
    providerId: 'github_copilot',
    displayName: 'GitHub Models · Llama 4 Maverick',
    contextWindow: 1_000_000,
    maxOutputTokens: 32_768,
    supportsTools: true,
    supportsVision: true,
    supportsJsonMode: true,
    pricing: { inputPer1MUsd: 0.2, outputPer1MUsd: 0.6, cacheReadPer1MUsd: 0.05, cacheWritePer1MUsd: 0.2 },
    recommendedRoles: ['assistant', 'critic']
  },

  // OpenRouter (Dec 2026 — plus live 300+ model catalog sync!)
  {
    id: 'openai/gpt-6.3-astra',
    providerId: 'openrouter',
    displayName: 'OpenRouter · GPT-6.3 Astra',
    contextWindow: 1_000_000,
    maxOutputTokens: 65_536,
    supportsTools: true,
    supportsVision: true,
    supportsJsonMode: true,
    pricing: { inputPer1MUsd: 2.5, outputPer1MUsd: 15.0, cacheReadPer1MUsd: 0.25, cacheWritePer1MUsd: 2.5 },
    recommendedRoles: ['generator', 'critic', 'assistant']
  },
  {
    id: 'anthropic/claude-opus-5-6',
    providerId: 'openrouter',
    displayName: 'OpenRouter · Claude Opus 5.6',
    contextWindow: 1_000_000,
    maxOutputTokens: 64_000,
    supportsTools: true,
    supportsVision: true,
    supportsJsonMode: true,
    pricing: { inputPer1MUsd: 5.0, outputPer1MUsd: 25.0, cacheReadPer1MUsd: 0.5, cacheWritePer1MUsd: 6.25 },
    recommendedRoles: ['critic', 'generator']
  },
  {
    id: 'anthropic/claude-sonnet-5-6',
    providerId: 'openrouter',
    displayName: 'OpenRouter · Claude Sonnet 5.6',
    contextWindow: 1_000_000,
    maxOutputTokens: 64_000,
    supportsTools: true,
    supportsVision: true,
    supportsJsonMode: true,
    pricing: { inputPer1MUsd: 3.0, outputPer1MUsd: 15.0, cacheReadPer1MUsd: 0.3, cacheWritePer1MUsd: 3.75 },
    recommendedRoles: ['generator', 'critic', 'assistant']
  },
  {
    id: 'google/gemini-4-argon',
    providerId: 'openrouter',
    displayName: 'OpenRouter · Gemini 4 Argon',
    contextWindow: 2_000_000,
    maxOutputTokens: 65_536,
    supportsTools: true,
    supportsVision: true,
    supportsJsonMode: true,
    pricing: { inputPer1MUsd: 2.0, outputPer1MUsd: 12.0, cacheReadPer1MUsd: 0.2, cacheWritePer1MUsd: 2.0 },
    recommendedRoles: ['critic', 'generator'],
    notes: 'Frontier cross-family second opinion for 3D art & geometry critique.'
  },
  {
    id: 'google/gemini-3.8-flash',
    providerId: 'openrouter',
    displayName: 'OpenRouter · Gemini 3.8 Flash',
    contextWindow: 1_000_000,
    maxOutputTokens: 65_536,
    supportsTools: true,
    supportsVision: true,
    supportsJsonMode: true,
    pricing: { inputPer1MUsd: 0.5, outputPer1MUsd: 3.0, cacheReadPer1MUsd: 0.05, cacheWritePer1MUsd: 0.5 },
    recommendedRoles: ['assistant', 'critic']
  },
  {
    id: 'google/gemini-3.5-flash-lite',
    providerId: 'openrouter',
    displayName: 'OpenRouter · Gemini 3.5 Flash-Lite',
    contextWindow: 1_000_000,
    maxOutputTokens: 65_536,
    supportsTools: true,
    supportsVision: true,
    supportsJsonMode: true,
    pricing: { inputPer1MUsd: 0.3, outputPer1MUsd: 2.5, cacheReadPer1MUsd: 0.03, cacheWritePer1MUsd: 0.3 },
    recommendedRoles: ['assistant']
  },
  {
    id: 'deepseek/deepseek-r2',
    providerId: 'openrouter',
    displayName: 'OpenRouter · DeepSeek R2',
    contextWindow: 256_000,
    maxOutputTokens: 32_768,
    supportsTools: true,
    supportsVision: false,
    supportsJsonMode: true,
    pricing: { inputPer1MUsd: 0.55, outputPer1MUsd: 2.19, cacheReadPer1MUsd: 0.14, cacheWritePer1MUsd: 0.55 },
    recommendedRoles: ['critic']
  },
  {
    id: 'meta-llama/llama-4-maverick',
    providerId: 'openrouter',
    displayName: 'OpenRouter · Llama 4 Maverick',
    contextWindow: 1_000_000,
    maxOutputTokens: 32_768,
    supportsTools: true,
    supportsVision: true,
    supportsJsonMode: true,
    pricing: { inputPer1MUsd: 0.2, outputPer1MUsd: 0.6, cacheReadPer1MUsd: 0.05, cacheWritePer1MUsd: 0.2 },
    recommendedRoles: ['assistant', 'critic']
  },

  // Custom OpenAI-compatible (Ollama / vLLM / LM Studio)
  {
    id: 'qwen3:32b',
    providerId: 'custom_openai',
    displayName: 'Local / Custom · Qwen 3 32B',
    contextWindow: 131_072,
    maxOutputTokens: 16_384,
    supportsTools: true,
    supportsVision: false,
    supportsJsonMode: true,
    pricing: { inputPer1MUsd: 0, outputPer1MUsd: 0, cacheReadPer1MUsd: 0, cacheWritePer1MUsd: 0 },
    recommendedRoles: ['generator', 'critic', 'assistant'],
    notes: 'Zero-cost local model via Ollama/LM Studio/vLLM.'
  },
  {
    id: 'llama4:scout',
    providerId: 'custom_openai',
    displayName: 'Local / Custom · Llama 4 Scout',
    contextWindow: 1_000_000,
    maxOutputTokens: 16_384,
    supportsTools: true,
    supportsVision: true,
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

export function getEffectiveTransport(config: LlmProviderKeyConfig): LlmTransportMode {
  const meta = LLM_PROVIDER_META[config.providerId];
  return config.transport ?? meta?.defaultTransport ?? 'http_api';
}

export function isLlmProviderConfigured(config: LlmProviderKeyConfig): boolean {
  if (!config.enabled) return false;
  const meta = LLM_PROVIDER_META[config.providerId];
  if (!meta) return false;
  const transport = getEffectiveTransport(config);
  if (transport === 'cli_headless' || transport === 'copilot_sdk') {
    return true;
  }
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
    transport: overrides.transport ?? meta.defaultTransport,
    cliBinary: overrides.cliBinary ?? meta.defaultCliBinary,
    cliArgs: overrides.cliArgs ?? '',
    reasoningEffort: overrides.reasoningEffort ?? 'high',
    workingDir: overrides.workingDir,
    apiKey: overrides.apiKey ?? '',
    baseUrl: overrides.baseUrl ?? meta.defaultBaseUrl,
    defaultModel: overrides.defaultModel ?? models[0]?.id ?? 'gpt-6.3-astra',
    organizationId: overrides.organizationId,
    extraHeaders: overrides.extraHeaders ?? {},
    customPricing: overrides.customPricing,
    createdAt: overrides.createdAt ?? now,
    updatedAt: overrides.updatedAt ?? now
  };
}

export function createDefaultLlmProviderConfigs(): LlmProviderKeyConfig[] {
  return [
    createLlmProviderConfig('claude_code_cli', {
      id: 'llm-claude-code-cli-default',
      label: 'Claude Code CLI (Headless)',
      transport: 'cli_headless',
      cliBinary: 'claude',
      defaultModel: 'claude-sonnet-5-6'
    }),
    createLlmProviderConfig('codex_cli', {
      id: 'llm-codex-cli-default',
      label: 'OpenAI Codex CLI (Headless)',
      transport: 'cli_headless',
      cliBinary: 'codex',
      reasoningEffort: 'high',
      defaultModel: 'gpt-6.3-astra'
    }),
    createLlmProviderConfig('github_copilot', {
      id: 'llm-copilot-default',
      label: 'GitHub Copilot (SDK / CLI)',
      transport: 'copilot_sdk',
      cliBinary: 'copilot',
      defaultModel: 'openai/gpt-6.3-astra'
    }),
    createLlmProviderConfig('antigravity_cli', {
      id: 'llm-antigravity-cli-default',
      label: 'Google Antigravity CLI (Headless)',
      transport: 'cli_headless',
      cliBinary: 'agy',
      reasoningEffort: 'high',
      defaultModel: 'gemini-neon'
    }),
    createLlmProviderConfig('anthropic', {
      id: 'llm-anthropic-default',
      label: 'Anthropic API (Claude 5.6)',
      defaultModel: 'claude-sonnet-5-6'
    }),
    createLlmProviderConfig('openai', {
      id: 'llm-openai-default',
      label: 'OpenAI API (GPT-6.3 Astra)',
      defaultModel: 'gpt-6.3-astra'
    }),
    createLlmProviderConfig('openrouter', {
      id: 'llm-openrouter-default',
      label: 'OpenRouter Gateway',
      defaultModel: 'anthropic/claude-sonnet-5-6'
    }),
    createLlmProviderConfig('custom_openai', {
      id: 'llm-custom-local',
      label: 'Custom Local (Ollama / vLLM)',
      defaultModel: 'qwen3:32b'
    })
  ];
}

const LEGACY_MODEL_UPGRADES: Record<string, string> = {
  'gpt-4.1': 'gpt-6.3-astra',
  'gpt-4.1-mini': 'gpt-6-luna',
  'gpt-4o': 'gpt-6.2-sol',
  'o3-mini': 'o4-mini',
  'openai/gpt-4.1': 'openai/gpt-6.3-astra',
  'openai/gpt-4o-mini': 'openai/gpt-6-luna',
  'anthropic/claude-3.7-sonnet': 'anthropic/claude-sonnet-5-6',
  'anthropic/claude-sonnet-4': 'anthropic/claude-sonnet-5-6',
  'claude-sonnet-4-20250514': 'claude-sonnet-5-6',
  'claude-opus-4-20250514': 'claude-opus-5-6',
  'claude-3-5-haiku-20241022': 'claude-haiku-4-5',
  'qwen2.5:14b': 'qwen3:32b'
};

/**
 * Upgrades stale saved browser IndexedDB provider configs to Dec 2026 frontier models
 * and ensures Claude Code CLI, Codex CLI & Google Antigravity CLI profiles are present without
 * overwriting any user-entered API keys.
 */
export function migrateLegacyLlmProviderConfigs(saved: LlmProviderKeyConfig[]): LlmProviderKeyConfig[] {
  const upgraded = saved.map((cfg) => {
    const meta = LLM_PROVIDER_META[cfg.providerId];
    if (!meta) return cfg;
    const upgradedModel = LEGACY_MODEL_UPGRADES[cfg.defaultModel] ?? cfg.defaultModel;
    let upgradedLabel = cfg.label;
    if (upgradedLabel === 'OpenAI (GPT-4.1)') upgradedLabel = 'OpenAI API (GPT-6.3 Astra)';
    if (upgradedLabel === 'Anthropic (Claude)') upgradedLabel = 'Anthropic API (Claude 5.6)';
    if (upgradedLabel === 'GitHub Copilot / Models') upgradedLabel = 'GitHub Copilot (SDK / CLI)';
    return {
      ...cfg,
      label: upgradedLabel,
      defaultModel: upgradedModel,
      transport: cfg.transport ?? (cfg.providerId === 'github_copilot' && cfg.apiKey.trim() ? 'http_api' : meta.defaultTransport),
      cliBinary: cfg.cliBinary ?? meta.defaultCliBinary,
      reasoningEffort: cfg.reasoningEffort ?? 'high'
    };
  });

  const existingTypes = new Set(upgraded.map((c) => c.providerId));
  const defaults = createDefaultLlmProviderConfigs();
  const missingHeadless = defaults.filter(
    (d) =>
      (d.providerId === 'claude_code_cli' || d.providerId === 'codex_cli' || d.providerId === 'antigravity_cli') &&
      !existingTypes.has(d.providerId)
  );
  return [...missingHeadless, ...upgraded];
}

export async function fetchHeadlessCliStatus(refresh = false): Promise<HeadlessCliStatusResponse | null> {
  try {
    const res = await fetch(`/api/ai/cli/status${refresh ? '?refresh=1' : ''}`, {
      credentials: 'same-origin'
    });
    if (!res.ok) return null;
    return (await res.json()) as HeadlessCliStatusResponse;
  } catch {
    return null;
  }
}

export async function fetchCliOAuthStatus(): Promise<CliOAuthStatusResponse | null> {
  try {
    const res = await fetch('/api/ai/oauth/status', { credentials: 'same-origin' });
    if (!res.ok) return null;
    return (await res.json()) as CliOAuthStatusResponse;
  } catch {
    return null;
  }
}

export async function startCliOAuthFlow(
  providerId: string,
  mode?: 'login' | 'setup_token'
): Promise<{ ok: boolean; flow?: CliOAuthFlowState; error?: string }> {
  const res = await fetch('/api/ai/oauth/start', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify({ providerId, ...(mode ? { mode } : {}) })
  });
  const data = (await res.json()) as CliOAuthFlowState & { error?: string };
  if (!res.ok) return { ok: false, error: data.error || `OAuth start failed (HTTP ${res.status})` };
  return { ok: true, flow: data };
}

export async function pollCliOAuthFlow(flowId: string): Promise<CliOAuthFlowState | null> {
  try {
    const res = await fetch(`/api/ai/oauth/flow/${encodeURIComponent(flowId)}`, { credentials: 'same-origin' });
    if (!res.ok) return null;
    return (await res.json()) as CliOAuthFlowState;
  } catch {
    return null;
  }
}

export async function submitCliOAuthCode(
  flowId: string,
  code: string
): Promise<{ ok: boolean; flow?: CliOAuthFlowState; error?: string }> {
  const res = await fetch('/api/ai/oauth/submit-code', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify({ flowId, code })
  });
  const data = (await res.json()) as CliOAuthFlowState & { error?: string };
  if (!res.ok) return { ok: false, error: data.error || `Submit code failed (HTTP ${res.status})` };
  return { ok: true, flow: data };
}

export async function cancelCliOAuthFlow(flowId: string): Promise<void> {
  await fetch('/api/ai/oauth/cancel', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify({ flowId })
  }).catch(() => {});
}

export async function refreshCliOAuthToken(
  providerId: string
): Promise<{ ok: boolean; message: string; status?: CliOAuthProviderStatus }> {
  const res = await fetch('/api/ai/oauth/refresh', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify({ providerId })
  });
  const data = (await res.json()) as { ok?: boolean; message?: string; error?: string; status?: CliOAuthProviderStatus };
  return {
    ok: Boolean(res.ok && data.ok),
    message: data.message || data.error || (res.ok ? 'Refreshed.' : `Refresh failed (${res.status})`),
    status: data.status
  };
}

export async function saveCliOAuthToken(
  providerId: string,
  token: string,
  label?: string
): Promise<{ ok: boolean; status?: CliOAuthProviderStatus; error?: string }> {
  const res = await fetch('/api/ai/oauth/save-token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify({ providerId, token, label })
  });
  const data = (await res.json()) as { ok?: boolean; status?: CliOAuthProviderStatus; error?: string };
  if (!res.ok) return { ok: false, error: data.error || `Save token failed (HTTP ${res.status})` };
  return { ok: true, status: data.status };
}

export async function updateCliOAuthAutoRefresh(
  providerId: string,
  autoRefreshEnabled: boolean
): Promise<{ ok: boolean; status?: CliOAuthProviderStatus }> {
  const res = await fetch('/api/ai/oauth/settings', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify({ providerId, autoRefreshEnabled })
  });
  const data = (await res.json()) as { ok?: boolean; status?: CliOAuthProviderStatus };
  return { ok: Boolean(res.ok && data.ok), status: data.status };
}

export async function logoutCliOAuth(providerId: string): Promise<{ ok: boolean; status?: CliOAuthProviderStatus }> {
  const res = await fetch('/api/ai/oauth/logout', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify({ providerId })
  });
  const data = (await res.json()) as { ok?: boolean; status?: CliOAuthProviderStatus };
  return { ok: Boolean(res.ok && data.ok), status: data.status };
}

export async function fetchVendoredAiSkills(): Promise<VendoredAiSkillsResponse | null> {
  try {
    const res = await fetch('/api/ai/skills', { credentials: 'same-origin' });
    if (!res.ok) return null;
    return (await res.json()) as VendoredAiSkillsResponse;
  } catch {
    return null;
  }
}

export async function fetchVendoredAiSkillDetail(name: string): Promise<VendoredAiSkillDetail | null> {
  try {
    const res = await fetch(`/api/ai/skills/${encodeURIComponent(name)}`, { credentials: 'same-origin' });
    if (!res.ok) return null;
    return (await res.json()) as VendoredAiSkillDetail;
  } catch {
    return null;
  }
}

export async function fetchLiveProviderModels(
  config: LlmProviderKeyConfig
): Promise<{ ok: boolean; source?: string; models: LlmModelSpec[]; message?: string; error?: string }> {
  const res = await fetch('/api/ai/models', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify({
      providerId: config.providerId,
      apiKey: config.apiKey,
      baseUrl: config.baseUrl,
      cliBinary: config.cliBinary
    })
  });
  const data = (await res.json()) as {
    ok?: boolean;
    source?: string;
    models?: LlmModelSpec[];
    message?: string;
    error?: string;
  };
  if (!res.ok) {
    return {
      ok: false,
      models: [],
      error: data.error || `Failed to fetch live models (HTTP ${res.status})`
    };
  }
  return {
    ok: Boolean(data.ok),
    source: data.source,
    models: Array.isArray(data.models) ? data.models : [],
    message: data.message
  };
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

function buildHeadlessCliAdapter(
  providerId: 'claude_code_cli' | 'codex_cli' | 'github_copilot' | 'antigravity_cli'
): LlmProviderAdapter {
  const meta = LLM_PROVIDER_META[providerId];
  return {
    meta,
    async chat(config, request) {
      const startedAt = Date.now();
      const model = request.model || config.defaultModel;
      const transport = getEffectiveTransport(config);

      const res = await fetch('/api/ai/cli/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        signal: request.signal,
        body: JSON.stringify({
          providerId,
          transport,
          model,
          messages: request.messages,
          apiKey: config.apiKey,
          cliBinary: config.cliBinary || meta.defaultCliBinary,
          cliArgs: config.cliArgs || '',
          reasoningEffort: config.reasoningEffort,
          workingDir: config.workingDir,
          maxTokens: request.maxTokens,
          responseFormat: request.responseFormat
        })
      });

      const latencyMs = Math.max(1, Date.now() - startedAt);
      const data = (await res.json()) as {
        error?: string;
        content?: string;
        toolCalls?: LlmToolCall[];
        usage?: Partial<LlmTokenUsage>;
        estimatedCostUsd?: number | null;
        latencyMs?: number;
        stopReason?: string;
        runner?: string;
      };

      if (!res.ok) {
        throw new Error(data.error || `${meta.name} headless CLI error (${res.status})`);
      }

      const content = (data.content ?? '').trim();
      const tokensIn = data.usage?.tokensIn ?? estimateMessagesTokens(request.messages);
      const tokensOut = data.usage?.tokensOut ?? estimateTextTokens(content);
      const cacheReadTokens = data.usage?.cacheReadTokens ?? 0;
      const cacheWriteTokens = data.usage?.cacheWriteTokens ?? 0;
      const usage: LlmTokenUsage = {
        tokensIn,
        tokensOut,
        cacheReadTokens,
        cacheWriteTokens,
        totalTokens: tokensIn + tokensOut + cacheReadTokens + cacheWriteTokens
      };
      const estimatedCostUsd =
        typeof data.estimatedCostUsd === 'number'
          ? Number(data.estimatedCostUsd.toFixed(6))
          : calculateTokenCostUsd(model, usage, providerId, config.customPricing);

      return {
        providerId,
        model,
        content,
        toolCalls: data.toolCalls ?? [],
        usage,
        estimatedCostUsd,
        latencyMs: data.latencyMs ?? latencyMs,
        stopReason: data.stopReason ?? 'stop',
        runner: data.runner ?? transport,
        raw: data
      };
    },
    async testConnection(config) {
      const started = Date.now();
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
          message: `Connected via ${resp.runner ?? 'headless CLI'} (${resp.model}) in ${resp.latencyMs}ms.`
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

function buildGitHubCopilotHybridAdapter(): LlmProviderAdapter {
  const cliAdapter = buildHeadlessCliAdapter('github_copilot');
  const httpAdapter = buildOpenAiCompatibleAdapter('github_copilot');
  return {
    meta: LLM_PROVIDER_META.github_copilot,
    async chat(config, request) {
      const transport = getEffectiveTransport(config);
      if (transport === 'http_api') {
        return httpAdapter.chat(config, request);
      }
      return cliAdapter.chat(config, request);
    },
    async testConnection(config) {
      const transport = getEffectiveTransport(config);
      if (transport === 'http_api') {
        return httpAdapter.testConnection(config);
      }
      return cliAdapter.testConnection(config);
    }
  };
}

export const LLM_PROVIDER_ADAPTERS: Record<LlmProviderId, LlmProviderAdapter> = {
  claude_code_cli: buildHeadlessCliAdapter('claude_code_cli'),
  codex_cli: buildHeadlessCliAdapter('codex_cli'),
  github_copilot: buildGitHubCopilotHybridAdapter(),
  antigravity_cli: buildHeadlessCliAdapter('antigravity_cli'),
  anthropic: buildAnthropicAdapter(),
  openai: buildOpenAiCompatibleAdapter('openai'),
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
