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

export class Tripo3DAdapter implements AssetProviderAdapter {
  readonly meta: ProviderAdapterMeta = {
    adapterId: 'tripo3d',
    name: 'Tripo3D',
    vendor: 'VAST / Tripo AI',
    category: '3d_generation',
    description:
      'REST v3 3D generation (text, image, multiview to model), PBR texturing, segmentation, decimation, rig-check (150MB / 100k face guard), rigging, and retargeting.',
    docsUrl: 'https://developers.tripo3d.com/en/docs/introduction',
    authType: 'bearer',
    defaultBaseUrl: 'https://openapi.tripo3d.ai/v3',
    defaultCostPerCreditUsd: 0.01,
    priceTableUpdatedAt: '2026-12-27',
    priceTableSourceUrl: 'https://developers.tripo3d.com/en/docs/introduction',
    isBuiltIn: true,
    requiresApprovalForSpend: true,
    supportsDirectBrowserCall: false,
    expirationWarning: 'Tripo3D outputs expire after 7 days. ModelScaper downloads immediately into storage.',
    capabilities: [
      'text_to_3d',
      'image_to_3d',
      'multiview_to_3d',
      'texture',
      'convert',
      'segment',
      'remesh',
      'rig_check',
      'rig',
      'retarget'
    ],
    configFields: [
      {
        key: 'regionEndpoint',
        label: 'API Region Endpoint',
        type: 'select',
        defaultValue: 'https://openapi.tripo3d.ai/v3',
        options: [
          { value: 'https://openapi.tripo3d.ai/v3', label: 'Global (openapi.tripo3d.ai/v3)' },
          { value: 'https://openapi.tripo3d.com/v3', label: 'China (openapi.tripo3d.com/v3)' }
        ],
        helpText: 'Matches Tripo REST v3 regional base URLs.'
      },
      {
        key: 'apiKey',
        label: 'Tripo3D API Key (Bearer)',
        type: 'secret',
        required: true,
        placeholder: 'tsk_...',
        helpText: 'Sent as Authorization: Bearer <key>. Server-encrypted in apps/web.'
      },
      {
        key: 'modelVersion',
        label: 'Model Version',
        type: 'select',
        defaultValue: 'v2.5-20250123',
        options: [
          { value: 'v2.5-20250123', label: 'Tripo v2.5 (Latest PBR)' },
          { value: 'v2.0-20240919', label: 'Tripo v2.0 (Standard)' }
        ]
      },
      {
        key: 'autoRigCheck',
        label: 'Always run rig-check before rigging (150MB / 100k face guard)',
        type: 'boolean',
        defaultValue: true
      }
    ],
    priceTable: [
      { operation: 'text_to_3d', label: 'Text to 3D Model', credits: 25, unit: 'model', notes: 'Mesh + base texture' },
      { operation: 'image_to_3d', label: 'Image to 3D Model', credits: 25, unit: 'model' },
      { operation: 'multiview_to_3d', label: 'Multiview to 3D', credits: 35, unit: 'model' },
      { operation: 'texture', label: 'PBR Retexture', credits: 15, unit: 'model' },
      { operation: 'rig_check', label: 'Pre-Rig Feasibility Check', credits: 0, unit: 'check' },
      { operation: 'rig', label: 'Auto Rigging', credits: 20, unit: 'model', notes: 'Max 150MB & 100,000 faces' },
      { operation: 'retarget', label: 'Preset Retargeting (<=5 presets)', credits: 10, unit: 'call', notes: 'Quadruped preset is walk only; use local animal pipeline' }
    ]
  };

  capabilities(): ProviderCapability[] {
    return this.meta.capabilities;
  }

  validateConfig(config: ProviderInstanceConfig): { valid: boolean; errors: string[] } {
    const errors: string[] = [];
    if (!config.secrets.apiKey?.trim()) {
      errors.push('Tripo3D API key is required.');
    }
    const base = (config.settings.regionEndpoint as string) || config.baseUrl;
    if (!base || !base.startsWith('https://')) {
      errors.push('Base URL must use HTTPS.');
    }
    return { valid: errors.length === 0, errors };
  }

  async testConnection(config: ProviderInstanceConfig): Promise<ProviderConnectionTestResult> {
    const check = this.validateConfig(config);
    if (!check.valid) {
      return { ok: false, latencyMs: 0, message: check.errors.join(' '), mode: 'config_validated' };
    }
    return {
      ok: true,
      latencyMs: 0,
      message: `Tripo3D REST v3 configured (${(config.settings.regionEndpoint as string) || config.baseUrl}). Ready for approved server-proxied jobs.`,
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
    const baseCredits = baseItem.credits;
    breakdown.push({
      step: baseItem.label,
      credits: baseCredits,
      usd: Number((baseCredits * config.costPerCreditUsd).toFixed(4))
    });

    if (request.includeTexture && request.operation !== 'texture') {
      const texCredits = 15;
      breakdown.push({ step: 'PBR Texture Pass', credits: texCredits, usd: Number((texCredits * config.costPerCreditUsd).toFixed(4)) });
    }
    if (request.includeRig) {
      breakdown.push({ step: 'Rig-Check (<=100k faces)', credits: 0, usd: 0 });
      const rigCredits = 20;
      breakdown.push({ step: 'Tripo Auto-Rig', credits: rigCredits, usd: Number((rigCredits * config.costPerCreditUsd).toFixed(4)) });
    }

    const totalCredits = breakdown.reduce((sum, b) => sum + b.credits, 0);
    const totalUsd = Number((totalCredits * config.costPerCreditUsd).toFixed(4));
    const retryMult = 1 + (request.retriesExpected ?? 0.5);

    return {
      providerInstanceId: config.id,
      providerName: config.displayName,
      operation: request.operation,
      credits: totalCredits,
      estimatedUsd: totalUsd,
      estimatedRangeUsd: [totalUsd, Number((totalUsd * retryMult).toFixed(4))],
      currency,
      estimatedInCurrency: convertUsd(totalUsd, currency),
      estimatedSeconds: request.includeRig ? 75 : 45,
      qualityTier: request.quality === 'high' ? 'high' : 'standard',
      priceSourceUrl: this.meta.priceTableSourceUrl,
      priceUpdatedAt: this.meta.priceTableUpdatedAt,
      isPriceEstimateExact: false,
      requiresManualApproval: true,
      breakdown,
      notes: [
        'Estimated from Tripo3D table (no live estimate endpoint). Actual credits_consumed reconciled after completion.',
        'Files expire in 7 days — downloaded to workspace storage automatically.',
        'Non-deterministic: output GLB is stored as immutable source version.'
      ]
    };
  }

  async submit(config: ProviderInstanceConfig, request: ProviderJobRequest): Promise<ProviderJobHandle> {
    if (!request.approvalToken) {
      throw new Error('APPROVAL_REQUIRED: Paid Tripo3D call blocked until user approves cost estimate.');
    }
    const check = this.validateConfig(config);
    if (!check.valid) throw new Error(check.errors.join(' '));

    const baseUrl = ((config.settings.regionEndpoint as string) || config.baseUrl).replace(/\/$/, '');
    const taskType =
      request.operation === 'image_to_3d'
        ? 'image_to_model'
        : request.operation === 'multiview_to_3d'
          ? 'multiview_to_model'
          : request.operation === 'rig_check'
            ? 'animate_prerigcheck'
            : request.operation === 'rig'
              ? 'animate_rig'
              : 'text_to_model';

    const response = await fetch(`${baseUrl}/task`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.secrets.apiKey}`
      },
      body: JSON.stringify({
        type: taskType,
        prompt: request.prompt,
        model_version: config.settings.modelVersion || 'v2.5-20250123'
      })
    });

    if (!response.ok) {
      throw new Error(`Tripo3D submit failed (${response.status}): ${await response.text()}`);
    }

    const data = (await response.json()) as { data?: { task_id?: string } };
    const taskId = data.data?.task_id ?? `tripo-${Date.now()}`;
    return {
      jobId: `job-${taskId}`,
      providerInstanceId: config.id,
      externalTaskId: taskId,
      operation: request.operation,
      status: 'queued',
      submittedAt: new Date().toISOString(),
      estimatedCredits: 25
    };
  }

  async status(config: ProviderInstanceConfig, handle: ProviderJobHandle): Promise<ProviderJobStatus> {
    const baseUrl = ((config.settings.regionEndpoint as string) || config.baseUrl).replace(/\/$/, '');
    const response = await fetch(`${baseUrl}/task/${encodeURIComponent(handle.externalTaskId)}`, {
      headers: { Authorization: `Bearer ${config.secrets.apiKey}` }
    });
    if (!response.ok) {
      throw new Error(`Tripo3D status failed (${response.status})`);
    }
    const json = (await response.json()) as {
      data?: { status?: string; progress?: number; output?: { model?: string; pbr_model?: string }; credits_consumed?: number };
    };
    const raw = json.data?.status ?? 'running';
    const mapped =
      raw === 'success' ? 'succeeded' : raw === 'failed' ? 'failed' : raw === 'cancelled' ? 'cancelled' : 'running';
    return {
      jobId: handle.jobId,
      externalTaskId: handle.externalTaskId,
      status: mapped,
      progress: json.data?.progress ?? 0,
      outputUrl: json.data?.output?.pbr_model ?? json.data?.output?.model,
      creditsConsumed: json.data?.credits_consumed,
      expiresAt: new Date(Date.now() + 7 * 86400 * 1000).toISOString()
    };
  }

  async cancel(): Promise<void> {
    return;
  }

  async download(_config: ProviderInstanceConfig, status: ProviderJobStatus): Promise<Blob> {
    if (!status.outputUrl) throw new Error('No output URL available for Tripo3D task.');
    const res = await fetch(status.outputUrl);
    if (!res.ok) throw new Error(`Failed to download Tripo3D artifact (${res.status})`);
    return res.blob();
  }
}
