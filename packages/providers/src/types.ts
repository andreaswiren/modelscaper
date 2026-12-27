export type ProviderCategory =
  | '3d_generation'
  | 'speech_audio'
  | 'image_concept'
  | 'animation'
  | 'multimodal';

export type ProviderAuthType =
  | 'none'
  | 'bearer'
  | 'api_key_header'
  | 'key_secret'
  | 'oauth_mcp';

export type ProviderCapability =
  | 'text_to_3d'
  | 'image_to_3d'
  | 'multiview_to_3d'
  | 'texture'
  | 'remesh'
  | 'uv_unwrap'
  | 'segment'
  | 'convert'
  | 'rig_check'
  | 'rig'
  | 'retarget'
  | 'text_to_motion'
  | 'print_repair'
  | 'text_to_speech'
  | 'speech_to_speech'
  | 'sound_effects'
  | 'voice_design'
  | 'concept_image'
  | 'turnaround_sheet'
  | 'video_reference';

export interface ProviderConfigField {
  key: string;
  label: string;
  type: 'text' | 'secret' | 'url' | 'select' | 'number' | 'boolean';
  required?: boolean;
  placeholder?: string;
  defaultValue?: string | number | boolean;
  options?: { value: string; label: string }[];
  helpText?: string;
}

export interface ProviderPriceItem {
  operation: ProviderCapability;
  label: string;
  credits: number;
  unit: string;
  notes?: string;
}

export interface ProviderAdapterMeta {
  adapterId: string;
  name: string;
  vendor: string;
  category: ProviderCategory;
  description: string;
  docsUrl: string;
  authType: ProviderAuthType;
  defaultBaseUrl: string;
  defaultCostPerCreditUsd: number;
  priceTableUpdatedAt: string;
  priceTableSourceUrl: string;
  isBuiltIn: boolean;
  requiresApprovalForSpend: boolean;
  supportsDirectBrowserCall: boolean;
  expirationWarning?: string;
  capabilities: ProviderCapability[];
  configFields: ProviderConfigField[];
  priceTable: ProviderPriceItem[];
}

export interface ProviderInstanceConfig {
  id: string;
  adapterId: string;
  displayName: string;
  enabled: boolean;
  baseUrl: string;
  settings: Record<string, string | number | boolean>;
  /**
   * Secrets are stored encrypted server-side in apps/web.
   * In standalone browser mode they remain local to this browser only and are stripped from exports.
   */
  secrets: Record<string, string>;
  costPerCreditUsd: number;
  customCapabilities?: ProviderCapability[];
  customAuthHeader?: string;
  customCategory?: ProviderCategory;
  createdAt: string;
  updatedAt: string;
}

export interface ProviderEstimateRequest {
  operation: ProviderCapability;
  prompt?: string;
  characterCount?: number;
  quality?: 'preview' | 'standard' | 'high';
  includeRig?: boolean;
  includeTexture?: boolean;
  retriesExpected?: number;
}

export interface ProviderCostEstimate {
  providerInstanceId: string;
  providerName: string;
  operation: ProviderCapability;
  credits: number;
  estimatedUsd: number;
  estimatedRangeUsd: [number, number];
  currency: 'USD' | 'EUR' | 'SEK';
  estimatedInCurrency: number;
  estimatedSeconds: number;
  qualityTier: 'free_local' | 'preview' | 'standard' | 'high';
  priceSourceUrl: string;
  priceUpdatedAt: string;
  isPriceEstimateExact: boolean;
  requiresManualApproval: boolean;
  breakdown: { step: string; credits: number; usd: number }[];
  notes: string[];
}

export interface ProviderJobRequest {
  operation: ProviderCapability;
  prompt: string;
  negativePrompt?: string;
  imageDataUrl?: string;
  voiceId?: string;
  language?: 'en' | 'sv';
  format?: 'glb' | 'fbx' | 'mp3' | 'wav' | 'png';
  options?: Record<string, unknown>;
  approvalToken?: string;
}

export interface ProviderJobHandle {
  jobId: string;
  providerInstanceId: string;
  externalTaskId: string;
  operation: ProviderCapability;
  status: 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled';
  submittedAt: string;
  estimatedCredits: number;
}

export interface ProviderJobStatus {
  jobId: string;
  externalTaskId: string;
  status: 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled';
  progress: number;
  stage?: string;
  creditsConsumed?: number;
  outputUrl?: string;
  expiresAt?: string;
  error?: string;
}

export interface ProviderConnectionTestResult {
  ok: boolean;
  latencyMs: number;
  message: string;
  mode: 'live' | 'config_validated' | 'offline_local';
}

export interface AssetProviderAdapter {
  readonly meta: ProviderAdapterMeta;
  capabilities(config: ProviderInstanceConfig): ProviderCapability[];
  validateConfig(config: ProviderInstanceConfig): { valid: boolean; errors: string[] };
  testConnection(config: ProviderInstanceConfig): Promise<ProviderConnectionTestResult>;
  estimate(
    config: ProviderInstanceConfig,
    request: ProviderEstimateRequest,
    currency?: 'USD' | 'EUR' | 'SEK'
  ): ProviderCostEstimate;
  submit(config: ProviderInstanceConfig, request: ProviderJobRequest): Promise<ProviderJobHandle>;
  status(config: ProviderInstanceConfig, handle: ProviderJobHandle): Promise<ProviderJobStatus>;
  cancel(config: ProviderInstanceConfig, handle: ProviderJobHandle): Promise<void>;
  download(config: ProviderInstanceConfig, status: ProviderJobStatus): Promise<Blob>;
}

export const CURRENCY_RATES_USD: Record<'USD' | 'EUR' | 'SEK', number> = {
  USD: 1.0,
  EUR: 0.92,
  SEK: 10.65
};

export function convertUsd(amountUsd: number, currency: 'USD' | 'EUR' | 'SEK'): number {
  return Number((amountUsd * CURRENCY_RATES_USD[currency]).toFixed(4));
}
