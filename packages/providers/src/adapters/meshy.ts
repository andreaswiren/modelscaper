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

export class MeshyAdapter implements AssetProviderAdapter {
  readonly meta: ProviderAdapterMeta = {
    adapterId: 'meshy',
    name: 'Meshy.ai',
    vendor: 'Meshy Inc.',
    category: '3d_generation',
    description:
      'REST v2 text/image/multi-image to 3D with preview-before-texture workflow, PBR retexture, remesh, UV unwrap, +Z humanoid rigging, text-to-motion, and 3D print repair.',
    docsUrl: 'https://docs.meshy.ai/llms.txt',
    authType: 'bearer',
    defaultBaseUrl: 'https://api.meshy.ai/openapi/v2',
    defaultCostPerCreditUsd: 0.02,
    priceTableUpdatedAt: '2026-12-27',
    priceTableSourceUrl: 'https://docs.meshy.ai/llms.txt',
    isBuiltIn: true,
    requiresApprovalForSpend: true,
    supportsDirectBrowserCall: false,
    expirationWarning: 'Meshy asset URLs expire. ModelScaper downloads immediately into local/S3 storage.',
    capabilities: [
      'text_to_3d',
      'image_to_3d',
      'multiview_to_3d',
      'texture',
      'remesh',
      'uv_unwrap',
      'convert',
      'rig',
      'text_to_motion',
      'print_repair'
    ],
    configFields: [
      {
        key: 'apiKey',
        label: 'Meshy API Key (Bearer)',
        type: 'secret',
        required: true,
        placeholder: 'msy_...',
        helpText: 'Uses REST v2 API (v1 deprecated March 2027).'
      },
      {
        key: 'usePreviewFirst',
        label: 'Run low-cost Preview mesh before paying for Textures',
        type: 'boolean',
        defaultValue: true
      },
      {
        key: 'artStyle',
        label: 'Default Meshy Style Mode',
        type: 'select',
        defaultValue: 'realistic',
        options: [
          { value: 'realistic', label: 'Realistic' },
          { value: 'sculpture', label: 'Sculpture' }
        ]
      }
    ],
    priceTable: [
      { operation: 'text_to_3d', label: 'Text to 3D Preview (Mesh only)', credits: 5, unit: 'preview' },
      { operation: 'texture', label: 'Refine & PBR Texture Pass', credits: 10, unit: 'model' },
      { operation: 'image_to_3d', label: 'Image to 3D', credits: 20, unit: 'model' },
      { operation: 'remesh', label: 'Quad/Triangle Remesh', credits: 5, unit: 'model' },
      { operation: 'rig', label: 'Humanoid +Z Rigging', credits: 10, unit: 'model', notes: 'Textured humanoids facing +Z only; animals rigged locally.' },
      { operation: 'text_to_motion', label: 'Text to Motion Clip', credits: 5, unit: 'clip' },
      { operation: 'print_repair', label: '3D Print Check & Manifold Repair', credits: 5, unit: 'model' }
    ]
  };

  capabilities(): ProviderCapability[] {
    return this.meta.capabilities;
  }

  validateConfig(config: ProviderInstanceConfig): { valid: boolean; errors: string[] } {
    const errors: string[] = [];
    if (!config.secrets.apiKey?.trim()) errors.push('Meshy API key is required.');
    if (!config.baseUrl.startsWith('https://')) errors.push('Meshy base URL must use HTTPS.');
    return { valid: errors.length === 0, errors };
  }

  async testConnection(config: ProviderInstanceConfig): Promise<ProviderConnectionTestResult> {
    const check = this.validateConfig(config);
    if (!check.valid) return { ok: false, latencyMs: 0, message: check.errors.join(' '), mode: 'config_validated' };
    return {
      ok: true,
      latencyMs: 0,
      message: `Meshy REST v2 configured (${config.baseUrl}). Preview-first cost protection active.`,
      mode: 'config_validated'
    };
  }

  estimate(
    config: ProviderInstanceConfig,
    request: ProviderEstimateRequest,
    currency: 'USD' | 'EUR' | 'SEK' = 'EUR'
  ): ProviderCostEstimate {
    const breakdown: { step: string; credits: number; usd: number }[] = [];
    const baseItem = this.meta.priceTable.find((p) => p.operation === request.operation) ?? this.meta.priceTable[0];
    breakdown.push({
      step: baseItem.label,
      credits: baseItem.credits,
      usd: Number((baseItem.credits * config.costPerCreditUsd).toFixed(4))
    });

    if (request.operation === 'text_to_3d' && request.includeTexture && request.quality !== 'preview') {
      breakdown.push({
        step: 'Refine & PBR Texture (v2)',
        credits: 10,
        usd: Number((10 * config.costPerCreditUsd).toFixed(4))
      });
    }
    if (request.includeRig) {
      breakdown.push({
        step: 'Meshy Humanoid +Z Rigging',
        credits: 10,
        usd: Number((10 * config.costPerCreditUsd).toFixed(4))
      });
    }

    const totalCredits = breakdown.reduce((s, b) => s + b.credits, 0);
    const totalUsd = Number((totalCredits * config.costPerCreditUsd).toFixed(4));

    return {
      providerInstanceId: config.id,
      providerName: config.displayName,
      operation: request.operation,
      credits: totalCredits,
      estimatedUsd: totalUsd,
      estimatedRangeUsd: [totalUsd, Number((totalUsd * (1 + (request.retriesExpected ?? 0.5))).toFixed(4))],
      currency,
      estimatedInCurrency: convertUsd(totalUsd, currency),
      estimatedSeconds: request.quality === 'preview' ? 25 : 85,
      qualityTier: request.quality ?? 'standard',
      priceSourceUrl: this.meta.priceTableSourceUrl,
      priceUpdatedAt: this.meta.priceTableUpdatedAt,
      isPriceEstimateExact: false,
      requiresManualApproval: true,
      breakdown,
      notes: [
        'Uses Meshy REST v2 API. Consumed credits reconciled via consumed_credits field.',
        'Recommended: approve cheap 5-credit Preview mesh before paying for Refine texture.'
      ]
    };
  }

  async submit(config: ProviderInstanceConfig, request: ProviderJobRequest): Promise<ProviderJobHandle> {
    if (!request.approvalToken) {
      throw new Error('APPROVAL_REQUIRED: Paid Meshy.ai call blocked until user approves cost estimate.');
    }
    const check = this.validateConfig(config);
    if (!check.valid) throw new Error(check.errors.join(' '));

    const baseUrl = config.baseUrl.replace(/\/$/, '');
    const endpoint = request.operation === 'image_to_3d' ? '/image-to-3d' : '/text-to-3d';
    const response = await fetch(`${baseUrl}${endpoint}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.secrets.apiKey}`
      },
      body: JSON.stringify({
        mode: 'preview',
        prompt: request.prompt,
        art_style: config.settings.artStyle || 'realistic'
      })
    });

    if (!response.ok) {
      throw new Error(`Meshy submit failed (${response.status}): ${await response.text()}`);
    }
    const data = (await response.json()) as { result?: string };
    const taskId = data.result ?? `meshy-${Date.now()}`;
    return {
      jobId: `job-${taskId}`,
      providerInstanceId: config.id,
      externalTaskId: taskId,
      operation: request.operation,
      status: 'queued',
      submittedAt: new Date().toISOString(),
      estimatedCredits: 5
    };
  }

  async status(config: ProviderInstanceConfig, handle: ProviderJobHandle): Promise<ProviderJobStatus> {
    const baseUrl = config.baseUrl.replace(/\/$/, '');
    const res = await fetch(`${baseUrl}/text-to-3d/${encodeURIComponent(handle.externalTaskId)}`, {
      headers: { Authorization: `Bearer ${config.secrets.apiKey}` }
    });
    if (!res.ok) throw new Error(`Meshy status failed (${res.status})`);
    const json = (await res.json()) as {
      status?: string;
      progress?: number;
      model_urls?: { glb?: string };
      consumed_credits?: number;
    };
    const raw = (json.status ?? 'IN_PROGRESS').toUpperCase();
    const mapped =
      raw === 'SUCCEEDED' ? 'succeeded' : raw === 'FAILED' ? 'failed' : raw === 'EXPIRED' ? 'cancelled' : 'running';
    return {
      jobId: handle.jobId,
      externalTaskId: handle.externalTaskId,
      status: mapped,
      progress: json.progress ?? 0,
      outputUrl: json.model_urls?.glb,
      creditsConsumed: json.consumed_credits
    };
  }

  async cancel(): Promise<void> {
    return;
  }

  async download(_config: ProviderInstanceConfig, status: ProviderJobStatus): Promise<Blob> {
    if (!status.outputUrl) throw new Error('No GLB output URL returned by Meshy.');
    const res = await fetch(status.outputUrl);
    if (!res.ok) throw new Error(`Failed to download Meshy artifact (${res.status})`);
    return res.blob();
  }
}
