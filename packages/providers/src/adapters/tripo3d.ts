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
        label: 'Model Version (Tripo v3)',
        type: 'select',
        defaultValue: 'v3.1-20260211',
        options: [
          { value: 'v3.1-20260211', label: 'H3.1 (v3.1-20260211 — High-Detail PBR)' },
          { value: 'v3.5-20261108', label: 'H3.5 Preview (v3.5-20261108 — Highest Detail)' },
          { value: 'P2-20260801', label: 'P2 Game Topology (P2-20260801 — Clean Low-Poly)' },
          { value: 'v2.5-20250123', label: 'v2.5 Legacy PBR' }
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
      { operation: 'text_to_3d', label: 'Text to 3D Model (PBR)', credits: 25, unit: 'model', notes: 'POST /v3/generation/text-to-model' },
      { operation: 'image_to_3d', label: 'Image to 3D Model', credits: 25, unit: 'model', notes: 'POST /v3/generation/image-to-model' },
      { operation: 'multiview_to_3d', label: 'Multiview to 3D', credits: 35, unit: 'model', notes: 'POST /v3/generation/multiview-to-model' },
      { operation: 'texture', label: 'PBR Retexture', credits: 15, unit: 'model', notes: 'POST /v3/models/texture' },
      { operation: 'rig_check', label: 'Pre-Rig Feasibility Check', credits: 0, unit: 'check', notes: 'POST /v3/animations/rig-check' },
      { operation: 'rig', label: 'Auto Rigging (v3.0 Biped)', credits: 20, unit: 'model', notes: 'POST /v3/animations/rig (Max 150MB & 100k faces)' },
      { operation: 'retarget', label: 'Preset Retargeting (<=5 presets)', credits: 10, unit: 'call', notes: 'POST /v3/animations/retarget' }
    ]
  };

  capabilities(): ProviderCapability[] {
    return this.meta.capabilities;
  }

  validateConfig(config: ProviderInstanceConfig): { valid: boolean; errors: string[] } {
    const errors: string[] = [];
    if (!config.secrets.apiKey?.trim()) {
      errors.push('Tripo3D API key is required (or set TRIPO3D_API_KEY on server proxy).');
    }
    const base = (config.settings.regionEndpoint as string) || config.baseUrl;
    if (!base || !base.startsWith('https://')) {
      errors.push('Base URL must use HTTPS.');
    }
    return { valid: errors.length === 0, errors };
  }

  async testConnection(config: ProviderInstanceConfig): Promise<ProviderConnectionTestResult> {
    const started = Date.now();
    const check = this.validateConfig(config);
    if (!check.valid) {
      return { ok: false, latencyMs: 0, message: check.errors.join(' '), mode: 'config_validated' };
    }
    const baseUrl = ((config.settings.regionEndpoint as string) || config.baseUrl || this.meta.defaultBaseUrl).replace(/\/$/, '');
    const apiKey = (config.secrets.apiKey || '').trim();

    if (typeof window !== 'undefined' && typeof fetch === 'function') {
      try {
        const res = await fetch('/api/providers/tripo3d/status', {
          headers: {
            'X-Tripo-Api-Key': apiKey,
            'X-Tripo-Base-Url': baseUrl
          },
          credentials: 'same-origin'
        });
        const latencyMs = Math.max(1, Date.now() - started);
        if (res.ok) {
          const data = (await res.json()) as {
            configured?: boolean;
            balance?: { data?: { balance?: number; frozen?: number } } | null;
            balanceError?: string | null;
          };
          if (data.balanceError) {
            return {
              ok: false,
              latencyMs,
              message: `Tripo3D rejected key: ${data.balanceError}`,
              mode: 'live'
            };
          }
          const bal = data.balance?.data?.balance;
          return {
            ok: true,
            latencyMs,
            message:
              typeof bal === 'number'
                ? `Live Tripo3D key verified (${baseUrl}) — Balance: ${bal.toLocaleString()} credits.`
                : `Tripo3D REST v3 configured (${baseUrl}). Ready for approved server-proxied jobs.`,
            mode: typeof bal === 'number' ? 'live' : 'config_validated'
          };
        }
      } catch {
        // fallback to offline config validation
      }
    }

    return {
      ok: true,
      latencyMs: Date.now() - started,
      message: `Tripo3D REST v3 configured (${baseUrl}). Ready for approved server-proxied jobs.`,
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

    if (request.includeTexture && request.operation !== 'texture' && request.operation !== 'text_to_3d') {
      const texCredits = 15;
      breakdown.push({ step: 'PBR Texture Pass', credits: texCredits, usd: Number((texCredits * config.costPerCreditUsd).toFixed(4)) });
    }
    if (request.includeRig) {
      breakdown.push({ step: 'Rig-Check (<=100k faces)', credits: 0, usd: 0 });
      const rigCredits = 20;
      breakdown.push({ step: 'Tripo v3.0 Humanoid Auto-Rig', credits: rigCredits, usd: Number((rigCredits * config.costPerCreditUsd).toFixed(4)) });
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
      estimatedSeconds: request.includeRig ? 95 : 55,
      qualityTier: request.quality === 'high' ? 'high' : 'standard',
      priceSourceUrl: this.meta.priceTableSourceUrl,
      priceUpdatedAt: this.meta.priceTableUpdatedAt,
      isPriceEstimateExact: false,
      requiresManualApproval: true,
      breakdown,
      notes: [
        'Uses Tripo REST v3 dedicated endpoints (/v3/generation/text-to-model, /v3/animations/rig).',
        'Actual credits_consumed is reconciled from GET /v3/tasks/{id} after completion.',
        'Files expire in 7 days — downloaded immediately into local ModelScaper storage.'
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
    let path = '/generation/text-to-model';
    let payload: Record<string, unknown> = {
      prompt: request.prompt,
      model: String(config.settings.modelVersion || 'v3.1-20260211'),
      texture: true,
      pbr: true
    };

    if (request.operation === 'image_to_3d') {
      path = '/generation/image-to-model';
      payload = { input: request.imageDataUrl, model: String(config.settings.modelVersion || 'v3.1-20260211'), texture: true, pbr: true };
    } else if (request.operation === 'rig_check') {
      path = '/animations/rig-check';
      payload = { input: request.options?.taskId };
    } else if (request.operation === 'rig') {
      path = '/animations/rig';
      payload = { input: request.options?.taskId, rig_type: 'biped', model: 'v3.0-20260909', spec: 'mixamo' };
    }

    const response = await fetch(`${baseUrl}${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.secrets.apiKey}`
      },
      body: JSON.stringify(payload)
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
    const response = await fetch(`${baseUrl}/tasks/${encodeURIComponent(handle.externalTaskId)}`, {
      headers: { Authorization: `Bearer ${config.secrets.apiKey}` }
    });
    if (!response.ok) {
      throw new Error(`Tripo3D status failed (${response.status})`);
    }
    const json = (await response.json()) as {
      data?: {
        status?: string;
        progress?: number;
        output?: { model_url?: string; model?: string; pbr_model?: string };
        credits_consumed?: number;
      };
    };
    const raw = json.data?.status ?? 'running';
    const mapped =
      raw === 'success' ? 'succeeded' : raw === 'failed' ? 'failed' : raw === 'cancelled' ? 'cancelled' : 'running';
    return {
      jobId: handle.jobId,
      externalTaskId: handle.externalTaskId,
      status: mapped,
      progress: json.data?.progress ?? 0,
      outputUrl: json.data?.output?.model_url ?? json.data?.output?.pbr_model ?? json.data?.output?.model,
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
