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

export class LocalProceduralAdapter implements AssetProviderAdapter {
  readonly meta: ProviderAdapterMeta = {
    adapterId: 'local_procedural',
    name: 'ModelScaper Local Engine',
    vendor: 'ModelScaper (Built-in)',
    category: 'multimodal',
    description:
      'Deterministic local procedural 3D generator, parametric rigs, TreeGen vegetation, dungeon kits, Web Audio lip sync, and 2D PixelFX. Zero cost, works completely offline.',
    docsUrl: './BRIEF.md',
    authType: 'none',
    defaultBaseUrl: 'local://procedural',
    defaultCostPerCreditUsd: 0,
    priceTableUpdatedAt: '2026-12-27',
    priceTableSourceUrl: 'local://free',
    isBuiltIn: true,
    requiresApprovalForSpend: false,
    supportsDirectBrowserCall: true,
    capabilities: [
      'text_to_3d',
      'remesh',
      'uv_unwrap',
      'rig',
      'retarget',
      'text_to_motion',
      'text_to_speech',
      'sound_effects'
    ],
    configFields: [
      {
        key: 'defaultSeed',
        label: 'Default Generator Seed',
        type: 'number',
        defaultValue: 42,
        helpText: 'Same spec + seed always produces identical geometry.'
      },
      {
        key: 'enableBlenderWorker',
        label: 'Route organic jobs to Headless Blender Worker (Phase 2+)',
        type: 'boolean',
        defaultValue: false
      }
    ],
    priceTable: [
      { operation: 'text_to_3d', label: 'Procedural 3D Asset + Rig', credits: 0, unit: 'asset' },
      { operation: 'rig', label: 'Template Rig + Joint Limits', credits: 0, unit: 'asset' },
      { operation: 'text_to_speech', label: 'Browser Speech + Formant Visemes', credits: 0, unit: 'clip' }
    ]
  };

  capabilities(): ProviderCapability[] {
    return this.meta.capabilities;
  }

  validateConfig(): { valid: boolean; errors: string[] } {
    return { valid: true, errors: [] };
  }

  async testConnection(): Promise<ProviderConnectionTestResult> {
    return {
      ok: true,
      latencyMs: 1,
      message: 'Local deterministic engine ready (0 credits, offline capable).',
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
      breakdown: [{ step: `Local ${request.operation}`, credits: 0, usd: 0 }],
      notes: ['Deterministic local generation — repeatable with identical seed & spec.']
    };
  }

  async submit(config: ProviderInstanceConfig, request: ProviderJobRequest): Promise<ProviderJobHandle> {
    const id = `local-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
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
    return new Blob([JSON.stringify({ engine: 'local_procedural' })], { type: 'application/json' });
  }
}
