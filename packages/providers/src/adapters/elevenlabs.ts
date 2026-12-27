import {
  type AssetProviderAdapter,
  type ProviderAdapterMeta,
  type ProviderCapability,
  type ProviderConnectionTestResult,
  type ProviderCostEstimate,
  type ProviderEstimateRequest,
  type ProviderInstanceConfig,
  type ProviderJobHandle,
  type ProviderJobRequest,
  type ProviderJobStatus,
  convertUsd
} from '../types';

export class ElevenLabsAdapter implements AssetProviderAdapter {
  readonly meta: ProviderAdapterMeta = {
    adapterId: 'elevenlabs',
    name: 'ElevenLabs.io',
    vendor: 'ElevenLabs',
    category: 'speech_audio',
    description:
      'High-expressiveness Text-to-Speech (Swedish & English multilingual v2 / Flash v2.5), Voice Design from description, Speech-to-Speech, and Game Sound Effects for dialogue & lip sync.',
    docsUrl: 'https://elevenlabs.io/docs/api-reference/introduction',
    authType: 'api_key_header',
    defaultBaseUrl: 'https://api.elevenlabs.io/v1',
    defaultCostPerCreditUsd: 0.00022,
    priceTableUpdatedAt: '2026-12-27',
    priceTableSourceUrl: 'https://elevenlabs.io/pricing',
    isBuiltIn: true,
    requiresApprovalForSpend: true,
    supportsDirectBrowserCall: true,
    capabilities: ['text_to_speech', 'speech_to_speech', 'sound_effects', 'voice_design'],
    configFields: [
      {
        key: 'apiKey',
        label: 'ElevenLabs API Key (xi-api-key)',
        type: 'secret',
        required: true,
        placeholder: 'sk_...',
        helpText: 'Sent in the xi-api-key header. Supports Swedish (sv) and English (en).'
      },
      {
        key: 'modelId',
        label: 'Speech Model',
        type: 'select',
        defaultValue: 'eleven_multilingual_v2',
        options: [
          { value: 'eleven_multilingual_v2', label: 'Multilingual v2 (Best Swedish & English)' },
          { value: 'eleven_flash_v2_5', label: 'Flash v2.5 (Low-latency streaming)' },
          { value: 'eleven_turbo_v2_5', label: 'Turbo v2.5 (Balanced)' }
        ]
      },
      {
        key: 'defaultVoiceId',
        label: 'Default Voice ID',
        type: 'text',
        defaultValue: 'JBFqnCBsd6RMkjVDRZzb',
        placeholder: 'Voice ID (e.g. George / custom cloned ID)'
      },
      {
        key: 'stability',
        label: 'Voice Stability (0 - 1)',
        type: 'number',
        defaultValue: 0.5
      }
    ],
    priceTable: [
      { operation: 'text_to_speech', label: 'Text-to-Speech (1 credit / char)', credits: 1, unit: 'character' },
      { operation: 'sound_effects', label: 'Game Sound Effect (per generation)', credits: 200, unit: 'sfx' },
      { operation: 'voice_design', label: 'Design Voice from Prompt', credits: 300, unit: 'voice' },
      { operation: 'speech_to_speech', label: 'Speech-to-Speech Transform', credits: 1000, unit: 'minute' }
    ]
  };

  capabilities(): ProviderCapability[] {
    return this.meta.capabilities;
  }

  validateConfig(config: ProviderInstanceConfig): { valid: boolean; errors: string[] } {
    const errors: string[] = [];
    if (!config.secrets.apiKey?.trim()) errors.push('ElevenLabs API key (xi-api-key) is required.');
    if (!config.baseUrl.startsWith('https://')) errors.push('ElevenLabs base URL must use HTTPS.');
    return { valid: errors.length === 0, errors };
  }

  async testConnection(config: ProviderInstanceConfig): Promise<ProviderConnectionTestResult> {
    const check = this.validateConfig(config);
    if (!check.valid) return { ok: false, latencyMs: 0, message: check.errors.join(' '), mode: 'config_validated' };
    return {
      ok: true,
      latencyMs: 0,
      message: `ElevenLabs configured (${config.settings.modelId || 'eleven_multilingual_v2'}). Outputs feed directly into ModelScaper ARKit lip-sync solver.`,
      mode: 'config_validated'
    };
  }

  estimate(
    config: ProviderInstanceConfig,
    request: ProviderEstimateRequest,
    currency: 'USD' | 'EUR' | 'SEK' = 'EUR'
  ): ProviderCostEstimate {
    const chars = Math.max(10, request.characterCount ?? request.prompt?.length ?? 120);
    const credits =
      request.operation === 'sound_effects'
        ? 200
        : request.operation === 'voice_design'
          ? 300
          : chars;
    const usd = Number((credits * config.costPerCreditUsd).toFixed(4));

    return {
      providerInstanceId: config.id,
      providerName: config.displayName,
      operation: request.operation,
      credits,
      estimatedUsd: usd,
      estimatedRangeUsd: [usd, Number((usd * 1.1).toFixed(4))],
      currency,
      estimatedInCurrency: convertUsd(usd, currency),
      estimatedSeconds: 3,
      qualityTier: 'high',
      priceSourceUrl: this.meta.priceTableSourceUrl,
      priceUpdatedAt: this.meta.priceTableUpdatedAt,
      isPriceEstimateExact: true,
      requiresManualApproval: true,
      breakdown: [{ step: `${request.operation} (${credits} credits)`, credits, usd }],
      notes: [
        'Supports Swedish and English with word-level alignment for ARKit visemes.',
        'Voice cloning requires recorded consent metadata per ModelScaper policy.'
      ]
    };
  }

  async submit(config: ProviderInstanceConfig, request: ProviderJobRequest): Promise<ProviderJobHandle> {
    if (!request.approvalToken) {
      throw new Error('APPROVAL_REQUIRED: Paid ElevenLabs call blocked until user approves cost estimate.');
    }
    const check = this.validateConfig(config);
    if (!check.valid) throw new Error(check.errors.join(' '));

    const voiceId = request.voiceId || String(config.settings.defaultVoiceId || 'JBFqnCBsd6RMkjVDRZzb');
    const baseUrl = config.baseUrl.replace(/\/$/, '');
    const url =
      request.operation === 'sound_effects'
        ? `${baseUrl}/sound-generation`
        : `${baseUrl}/text-to-speech/${encodeURIComponent(voiceId)}`;

    const body =
      request.operation === 'sound_effects'
        ? { text: request.prompt }
        : {
            text: request.prompt,
            model_id: config.settings.modelId || 'eleven_multilingual_v2',
            voice_settings: { stability: Number(config.settings.stability ?? 0.5), similarity_boost: 0.75 }
          };

    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'xi-api-key': config.secrets.apiKey
      },
      body: JSON.stringify(body)
    });

    if (!res.ok) {
      throw new Error(`ElevenLabs request failed (${res.status}): ${await res.text()}`);
    }

    const blob = await res.blob();
    const objectUrl = URL.createObjectURL(blob);
    const id = `el-${Date.now()}`;
    return {
      jobId: `job-${id}`,
      providerInstanceId: config.id,
      externalTaskId: objectUrl,
      operation: request.operation,
      status: 'succeeded',
      submittedAt: new Date().toISOString(),
      estimatedCredits: request.prompt.length
    };
  }

  async status(_config: ProviderInstanceConfig, handle: ProviderJobHandle): Promise<ProviderJobStatus> {
    return {
      jobId: handle.jobId,
      externalTaskId: handle.externalTaskId,
      status: 'succeeded',
      progress: 100,
      outputUrl: handle.externalTaskId,
      creditsConsumed: handle.estimatedCredits
    };
  }

  async cancel(): Promise<void> {
    return;
  }

  async download(_config: ProviderInstanceConfig, status: ProviderJobStatus): Promise<Blob> {
    if (!status.outputUrl) throw new Error('No audio URL for ElevenLabs job.');
    const res = await fetch(status.outputUrl);
    return res.blob();
  }
}
