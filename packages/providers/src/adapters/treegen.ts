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

export class TreeGenAdapter implements AssetProviderAdapter {
  readonly meta: ProviderAdapterMeta = {
    adapterId: 'treegen_studio',
    name: 'TreeGen Studio (ProcThreeTree v2.31 · MIT)',
    vendor: 'SamG-Coder (ProcThreeTree)',
    category: '3d_generation',
    description:
      'Built-in TreeGen Studio procedural vegetation & geology engine: 2,277 seeded presets across 2,058 trees/shrubs/flowers/ferns/crops, 25 rocks & cliff formations, 100 crystal minerals, 9 grass tiles, and 8 multi-species forest/trail biome environments with PBR + Anime shaders, automatic LODs, colliders, and live wind.',
    docsUrl: 'https://github.com/SamG-Coder/ProcThreeTree',
    authType: 'none',
    defaultBaseUrl: '/api/providers/treegen',
    defaultCostPerCreditUsd: 0,
    priceTableUpdatedAt: '2026-12-29',
    priceTableSourceUrl: 'https://github.com/SamG-Coder/ProcThreeTree',
    isBuiltIn: true,
    requiresApprovalForSpend: false,
    supportsDirectBrowserCall: true,
    capabilities: ['text_to_3d', 'remesh', 'uv_unwrap'],
    configFields: [
      {
        key: 'defaultQuality',
        label: 'Default Mesh LOD Quality Profile',
        type: 'select',
        defaultValue: 'game',
        options: [
          { value: 'mobile', label: 'Mobile (~5k–11k tris)' },
          { value: 'game', label: 'Game (~20k–39k tris)' },
          { value: 'full', label: 'Full Hero Inspection' }
        ]
      }
    ],
    priceTable: [
      { operation: 'text_to_3d', label: 'TreeGen Tree / Rock / Mineral / Biome Scene', credits: 0, unit: 'asset' }
    ]
  };

  capabilities(): ProviderCapability[] {
    return this.meta.capabilities;
  }

  validateConfig(): { valid: boolean; errors: string[] } {
    return { valid: true, errors: [] };
  }

  async testConnection(): Promise<ProviderConnectionTestResult> {
    const t0 = Date.now();
    try {
      const res = await fetch('/api/providers/treegen/status');
      if (res.ok) {
        const data = (await res.json()) as { version?: string; presetCount?: number };
        return {
          ok: true,
          latencyMs: Date.now() - t0,
          message: `TreeGen Studio v${data.version || '2.31.0'} active (${data.presetCount || 2277} seeded presets, 0 credits, MIT).`,
          mode: 'offline_local'
        };
      }
    } catch {
      // Static browser fallback
    }
    return {
      ok: true,
      latencyMs: Date.now() - t0,
      message: 'TreeGen Studio v2.31.0 ready locally (2,277 presets, 0 credits, MIT).',
      mode: 'offline_local'
    };
  }

  estimate(
    config: ProviderInstanceConfig,
    request: ProviderEstimateRequest,
    currency: 'USD' | 'EUR' | 'SEK' = 'EUR'
  ): ProviderCostEstimate {
    return {
      providerInstanceId: config.id,
      providerName: config.displayName,
      operation: request.operation,
      credits: 0,
      estimatedUsd: 0,
      estimatedRangeUsd: [0, 0],
      currency,
      estimatedInCurrency: convertUsd(0, currency),
      estimatedSeconds: 1,
      qualityTier: 'free_local',
      priceSourceUrl: this.meta.priceTableSourceUrl,
      priceUpdatedAt: this.meta.priceTableUpdatedAt,
      isPriceEstimateExact: true,
      requiresManualApproval: false,
      breakdown: [{ step: `TreeGen Studio ${request.operation}`, credits: 0, usd: 0 }],
      notes: ['Deterministic local procedural generation under MIT license — 0 external cost.']
    };
  }

  async submit(config: ProviderInstanceConfig, request: ProviderJobRequest): Promise<ProviderJobHandle> {
    const id = `treegen-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    return {
      jobId: id,
      providerInstanceId: config.id,
      externalTaskId: id,
      operation: request.operation,
      status: 'succeeded',
      submittedAt: new Date().toISOString(),
      estimatedCredits: 0
    };
  }

  async status(_config: ProviderInstanceConfig, handle: ProviderJobHandle): Promise<ProviderJobStatus> {
    return {
      jobId: handle.jobId,
      externalTaskId: handle.externalTaskId,
      status: 'succeeded',
      progress: 100,
      stage: 'complete',
      creditsConsumed: 0
    };
  }

  async cancel(): Promise<void> {
    return;
  }

  async download(): Promise<Blob> {
    return new Blob([JSON.stringify({ engine: 'treegen' })], { type: 'application/json' });
  }
}
