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

/**
 * Generic configurable REST adapter allowing users to register arbitrary external
 * generation providers (e.g. Hyper3D Rodin, Luma Genie, Stability 3D, Cartesia,
 * OpenAI TTS, ComfyUI, fal.ai, Replicate) directly from the Settings Menu without code edits.
 */
export class CustomRestProviderAdapter implements AssetProviderAdapter {
  readonly meta: ProviderAdapterMeta = {
    adapterId: 'custom_rest',
    name: 'Custom Provider (REST Adapter)',
    vendor: 'User Configured',
    category: 'multimodal',
    description:
      'Plug in any external 3D, Audio/TTS, Image, or Animation API using configurable endpoint paths, auth headers, capabilities, and credit pricing.',
    docsUrl: './README.md#adding-custom-providers',
    authType: 'bearer',
    defaultBaseUrl: 'https://api.example.com/v1',
    defaultCostPerCreditUsd: 0.01,
    priceTableUpdatedAt: '2026-12-27',
    priceTableSourceUrl: 'user://custom',
    isBuiltIn: true,
    requiresApprovalForSpend: true,
    supportsDirectBrowserCall: true,
    capabilities: [
      'text_to_3d',
      'image_to_3d',
      'texture',
      'rig',
      'text_to_speech',
      'sound_effects',
      'concept_image'
    ],
    configFields: [
      {
        key: 'submitPath',
        label: 'Submit Endpoint Path',
        type: 'text',
        defaultValue: '/jobs',
        placeholder: '/v1/generate'
      },
      {
        key: 'statusPath',
        label: 'Status Endpoint Path (use {id})',
        type: 'text',
        defaultValue: '/jobs/{id}',
        placeholder: '/v1/jobs/{id}'
      },
      {
        key: 'authHeader',
        label: 'Auth Header Name',
        type: 'text',
        defaultValue: 'Authorization',
        placeholder: 'Authorization or x-api-key'
      },
      {
        key: 'authPrefix',
        label: 'Auth Value Prefix',
        type: 'text',
        defaultValue: 'Bearer ',
        placeholder: 'Bearer  (leave empty for raw key)'
      },
      {
        key: 'apiKey',
        label: 'API Key / Token',
        type: 'secret',
        required: true,
        placeholder: 'Enter provider API key'
      },
      {
        key: 'defaultCreditsPerJob',
        label: 'Estimated Credits per Job',
        type: 'number',
        defaultValue: 10
      }
    ],
    priceTable: [
      { operation: 'text_to_3d', label: 'Custom Generation Job', credits: 10, unit: 'job' }
    ]
  };

  capabilities(config: ProviderInstanceConfig): ProviderCapability[] {
    return config.customCapabilities?.length ? config.customCapabilities : this.meta.capabilities;
  }

  validateConfig(config: ProviderInstanceConfig): { valid: boolean; errors: string[] } {
    const errors: string[] = [];
    if (!config.displayName.trim()) errors.push('Display name is required.');
    if (!config.baseUrl.startsWith('http://') && !config.baseUrl.startsWith('https://')) {
      errors.push('Base URL must start with http:// or https://.');
    }
    if (!config.secrets.apiKey?.trim()) {
      errors.push('API key or token is required.');
    }
    return { valid: errors.length === 0, errors };
  }

  async testConnection(config: ProviderInstanceConfig): Promise<ProviderConnectionTestResult> {
    const check = this.validateConfig(config);
    if (!check.valid) return { ok: false, latencyMs: 0, message: check.errors.join(' '), mode: 'config_validated' };
    return {
      ok: true,
      latencyMs: 0,
      message: `Custom REST adapter "${config.displayName}" validated (${config.baseUrl}${String(config.settings.submitPath || '/jobs')}).`,
      mode: 'config_validated'
    };
  }

  estimate(
    config: ProviderInstanceConfig,
    request: ProviderEstimateRequest,
    currency: 'USD' | 'EUR' | 'SEK' = 'EUR'
  ): ProviderCostEstimate {
    const credits = Number(config.settings.defaultCreditsPerJob ?? 10);
    const usd = Number((credits * config.costPerCreditUsd).toFixed(4));
    return {
      providerInstanceId: config.id,
      providerName: config.displayName,
      operation: request.operation,
      credits,
      estimatedUsd: usd,
      estimatedRangeUsd: [usd, Number((usd * 1.5).toFixed(4))],
      currency,
      estimatedInCurrency: convertUsd(usd, currency),
      estimatedSeconds: 30,
      qualityTier: request.quality ?? 'standard',
      priceSourceUrl: 'user://custom',
      priceUpdatedAt: config.updatedAt.slice(0, 10),
      isPriceEstimateExact: false,
      requiresManualApproval: true,
      breakdown: [{ step: `${config.displayName} (${request.operation})`, credits, usd }],
      notes: ['Custom provider estimate — always requires explicit manual approval before calling.']
    };
  }

  async submit(config: ProviderInstanceConfig, request: ProviderJobRequest): Promise<ProviderJobHandle> {
    if (!request.approvalToken) {
      throw new Error(`APPROVAL_REQUIRED: Paid call to ${config.displayName} blocked until user approves.`);
    }
    const headerName = String(config.settings.authHeader || config.customAuthHeader || 'Authorization');
    const prefix = String(config.settings.authPrefix ?? 'Bearer ');
    const submitPath = String(config.settings.submitPath || '/jobs');
    const url = `${config.baseUrl.replace(/\/$/, '')}${submitPath.startsWith('/') ? submitPath : `/${submitPath}`}`;

    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        [headerName]: `${prefix}${config.secrets.apiKey}`
      },
      body: JSON.stringify({
        operation: request.operation,
        prompt: request.prompt,
        options: request.options ?? {}
      })
    });
    if (!res.ok) throw new Error(`${config.displayName} submit failed (${res.status})`);
    const json = (await res.json()) as { id?: string; task_id?: string };
    const taskId = json.id ?? json.task_id ?? `custom-${Date.now()}`;
    return {
      jobId: `job-${taskId}`,
      providerInstanceId: config.id,
      externalTaskId: taskId,
      operation: request.operation,
      status: 'queued',
      submittedAt: new Date().toISOString(),
      estimatedCredits: Number(config.settings.defaultCreditsPerJob ?? 10)
    };
  }

  async status(config: ProviderInstanceConfig, handle: ProviderJobHandle): Promise<ProviderJobStatus> {
    const headerName = String(config.settings.authHeader || config.customAuthHeader || 'Authorization');
    const prefix = String(config.settings.authPrefix ?? 'Bearer ');
    const statusTemplate = String(config.settings.statusPath || '/jobs/{id}');
    const path = statusTemplate.replace('{id}', encodeURIComponent(handle.externalTaskId));
    const url = `${config.baseUrl.replace(/\/$/, '')}${path.startsWith('/') ? path : `/${path}`}`;

    const res = await fetch(url, {
      headers: { [headerName]: `${prefix}${config.secrets.apiKey}` }
    });
    if (!res.ok) throw new Error(`${config.displayName} status failed (${res.status})`);
    const json = (await res.json()) as { status?: string; progress?: number; output_url?: string };
    const mapped =
      json.status === 'succeeded' || json.status === 'completed'
        ? 'succeeded'
        : json.status === 'failed'
          ? 'failed'
          : 'running';
    return {
      jobId: handle.jobId,
      externalTaskId: handle.externalTaskId,
      status: mapped,
      progress: json.progress ?? (mapped === 'succeeded' ? 100 : 25),
      outputUrl: json.output_url
    };
  }

  async cancel(): Promise<void> {
    return;
  }

  async download(_config: ProviderInstanceConfig, status: ProviderJobStatus): Promise<Blob> {
    if (!status.outputUrl) throw new Error('No output URL returned by custom provider.');
    const res = await fetch(status.outputUrl);
    return res.blob();
  }
}
