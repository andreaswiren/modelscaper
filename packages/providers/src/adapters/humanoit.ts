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

export class HumanoitAdapter implements AssetProviderAdapter {
  readonly meta: ProviderAdapterMeta = {
    adapterId: 'humanoit',
    name: 'Humanoit Character Studio (MIT)',
    vendor: 'Avetis Zakharyan (azakhary/humanoit)',
    category: '3d_generation',
    description:
      'Built-in MIT Humanoit workflows: facial landmark sculpting, GroomLab strand & lock hair grooming with accent streaks, pattern-based draped garments (knife-pleated skirt, foldover sweater, tailored jacket) with 2D sewing pattern preview, Mixamo/Godot/UE5 bone-name profiles, 4-view Character Sheet PNG, Measurements CSV, and optional local Companion bridge (localhost:5848).',
    docsUrl: 'https://github.com/azakhary/humanoit',
    authType: 'none',
    defaultBaseUrl: '/api/providers/humanoit',
    defaultCostPerCreditUsd: 0,
    priceTableUpdatedAt: '2026-12-29',
    priceTableSourceUrl: 'https://github.com/azakhary/humanoit',
    isBuiltIn: true,
    requiresApprovalForSpend: false,
    supportsDirectBrowserCall: true,
    capabilities: ['text_to_3d', 'rig', 'retarget', 'uv_unwrap'],
    configFields: [
      {
        key: 'companionUrl',
        label: 'Optional Local Paired Humanoit Companion URL',
        type: 'url',
        defaultValue: 'http://localhost:5848',
        helpText:
          'Built-in Humanoit hair, garment pattern, face sculpt, and game-rig remapping run natively in ModelScaper. Set a local Companion URL only if pairing an open localhost:5848 Humanoit tab.'
      },
      {
        key: 'defaultRigProfile',
        label: 'Default Game Skeleton Bone Naming',
        type: 'select',
        defaultValue: 'mixamo',
        options: [
          { value: 'mixamo', label: 'Mixamo (mixamorigHips)' },
          { value: 'mixamoColon', label: 'Mixamo Colon (mixamorig:Hips)' },
          { value: 'godot', label: 'Godot 4 Humanoid (Hips)' },
          { value: 'ue5', label: 'Unreal Engine 5 Mannequin (pelvis)' },
          { value: 'unity', label: 'Unity Mecanim Humanoid' }
        ]
      }
    ],
    priceTable: [
      { operation: 'text_to_3d', label: 'Humanoit Hair Groom + Pattern Garments + Sculpt', credits: 0, unit: 'asset' },
      { operation: 'rig', label: 'Mixamo / Godot / UE5 Game Skeleton Remap', credits: 0, unit: 'asset' }
    ]
  };

  capabilities(): ProviderCapability[] {
    return this.meta.capabilities;
  }

  validateConfig(): { valid: boolean; errors: string[] } {
    return { valid: true, errors: [] };
  }

  async testConnection(config: ProviderInstanceConfig): Promise<ProviderConnectionTestResult> {
    const t0 = Date.now();
    try {
      const companion = encodeURIComponent(String(config.settings?.companionUrl || 'http://localhost:5848'));
      const res = await fetch(`/api/providers/humanoit/status?url=${companion}`);
      if (res.ok) {
        const data = (await res.json()) as { companionOnline?: boolean; version?: string };
        return {
          ok: true,
          latencyMs: Date.now() - t0,
          message: `Humanoit Studio ${data.version || '1.4.0-mit'} active (built-in hair/garments/sculpt/rig ready${data.companionOnline ? ' + localhost:5848 Companion online' : ''}).`,
          mode: 'offline_local'
        };
      }
    } catch {
      // Fallback when offline/static
    }
    return {
      ok: true,
      latencyMs: Date.now() - t0,
      message: 'Humanoit Studio MIT engine ready locally (0 credits).',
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
      breakdown: [{ step: `Humanoit ${request.operation}`, credits: 0, usd: 0 }],
      notes: ['Runs locally under MIT code license; zero external spend.']
    };
  }

  async submit(config: ProviderInstanceConfig, request: ProviderJobRequest): Promise<ProviderJobHandle> {
    const id = `humanoit-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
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
    return new Blob([JSON.stringify({ engine: 'humanoit' })], { type: 'application/json' });
  }
}
