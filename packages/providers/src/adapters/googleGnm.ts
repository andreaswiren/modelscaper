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

export type GnmVariant = 'body' | 'head';

export const GNM_MORPH_TARGETS = [
  'happy',
  'sad',
  'angry',
  'surprised',
  'jawOpen',
  'blink'
] as const;

export type GnmMorphTargetName = (typeof GNM_MORPH_TARGETS)[number];
export type GnmExpressionName = 'neutral' | GnmMorphTargetName;

export interface GnmGenerateResponse {
  ok?: boolean;
  glbUrl?: string;
  localGlbUrl?: string;
  variant?: GnmVariant;
  vertexCount?: number;
  triangleCount?: number;
  jointCount?: number;
  morphTargets?: string[];
  error?: string;
}

function normalizeBaseUrl(config: ProviderInstanceConfig): string {
  const configured = (config.settings.endpointBase as string | undefined) || config.baseUrl || '/api/providers/gnm';
  return configured.replace(/\/$/, '');
}

function resolveVariant(config: ProviderInstanceConfig, request: ProviderJobRequest): GnmVariant {
  const optVariant = request.options?.variant;
  if (optVariant === 'head' || optVariant === 'body') {
    return optVariant;
  }
  const promptLower = (request.prompt || '').toLowerCase();
  if (/\b(head|face|bust|portrait)\b/.test(promptLower) && !/\b(full body|body|human|character)\b/.test(promptLower)) {
    return 'head';
  }
  const settingVariant = config.settings.variant;
  return settingVariant === 'head' ? 'head' : 'body';
}

export class GoogleGnmAdapter implements AssetProviderAdapter {
  private readonly jobCache = new Map<string, ProviderJobStatus>();

  readonly meta: ProviderAdapterMeta = {
    adapterId: 'google_gnm',
    name: 'Google GNM (V4 Body & Head)',
    vendor: 'Google LLC (Apache 2.0)',
    category: '3d_generation',
    description:
      'Free local Apache 2.0 3D parametric human model (GNM Body V4: 37,105 verts, 64 joints, 352 identity dims; GNM Head V4: 17,821 verts with eyeballs/teeth/tongue, 383 facial expression dims) with embedded glTF 2.0 facial morph targets.',
    docsUrl: 'https://github.com/google/GNM',
    authType: 'none',
    defaultBaseUrl: '/api/providers/gnm',
    defaultCostPerCreditUsd: 0,
    priceTableUpdatedAt: '2026-12-27',
    priceTableSourceUrl: 'https://github.com/google/GNM/blob/main/LICENSE',
    isBuiltIn: true,
    requiresApprovalForSpend: false,
    supportsDirectBrowserCall: true,
    capabilities: ['text_to_3d', 'rig'],
    configFields: [
      {
        key: 'variant',
        label: 'GNM V4 Model Variant',
        type: 'select',
        defaultValue: 'body',
        options: [
          { value: 'body', label: 'GNM Body V4 (37,105 verts, 64 joints, full body + hands + face)' },
          { value: 'head', label: 'GNM Head V4 (17,821 verts, high-detail face + eyes + teeth + tongue)' }
        ],
        helpText: 'Both variants share the 383-dim facial expression space and 6 glTF morph targets.'
      },
      {
        key: 'defaultSeed',
        label: 'Default Identity Seed',
        type: 'number',
        defaultValue: 0,
        helpText: '0 = canonical population-mean template (1.708m); >0 = deterministic seeded identity.'
      },
      {
        key: 'heightScale',
        label: 'Height Scale Multiplier',
        type: 'number',
        defaultValue: 1.0,
        helpText: 'Uniform scale factor (e.g. 1.0 = 1.71m, 1.05 = 1.79m).'
      },
      {
        key: 'defaultExpression',
        label: 'Initial Facial Expression',
        type: 'select',
        defaultValue: 'neutral',
        options: [
          { value: 'neutral', label: 'Neutral (all morph weights 0)' },
          { value: 'happy', label: 'Happy' },
          { value: 'sad', label: 'Sad' },
          { value: 'angry', label: 'Angry' },
          { value: 'surprised', label: 'Surprised' },
          { value: 'jawOpen', label: 'Jaw Open' },
          { value: 'blink', label: 'Blink' }
        ]
      },
      {
        key: 'endpointBase',
        label: 'Local Worker Proxy URL',
        type: 'text',
        defaultValue: '/api/providers/gnm',
        helpText: 'Vite dev proxy or local worker endpoint backed by workers/gnm/gnm_service.py.'
      }
    ],
    priceTable: [
      {
        operation: 'text_to_3d',
        label: 'GNM V4 Parametric Human / Head GLB + 6 Morph Targets',
        credits: 0,
        unit: 'asset',
        notes: 'Local Apache 2.0 (google/GNM) — zero cost, deterministic'
      },
      {
        operation: 'rig',
        label: 'GNM V4 64-Joint Articulated Skeleton Metadata',
        credits: 0,
        unit: 'asset',
        notes: 'Included with GNM Body V4 (88-joint swing-twist deformation rig)'
      }
    ]
  };

  capabilities(): ProviderCapability[] {
    return this.meta.capabilities;
  }

  validateConfig(config: ProviderInstanceConfig): { valid: boolean; errors: string[] } {
    const errors: string[] = [];
    const variant = config.settings.variant;
    if (variant !== undefined && variant !== 'body' && variant !== 'head') {
      errors.push(`Unsupported GNM variant "${String(variant)}". Expected "body" or "head".`);
    }
    const heightScale = config.settings.heightScale;
    if (heightScale !== undefined) {
      const numeric = Number(heightScale);
      if (!Number.isFinite(numeric) || numeric <= 0.05 || numeric > 10) {
        errors.push('heightScale must be a finite number between 0.05 and 10.0.');
      }
    }
    return { valid: errors.length === 0, errors };
  }

  async testConnection(config: ProviderInstanceConfig): Promise<ProviderConnectionTestResult> {
    const check = this.validateConfig(config);
    if (!check.valid) {
      return {
        ok: false,
        latencyMs: 0,
        message: check.errors.join(' '),
        mode: 'config_validated'
      };
    }

    const started = Date.now();
    const baseUrl = normalizeBaseUrl(config);

    if (typeof fetch === 'function') {
      try {
        const res = await fetch(`${baseUrl}/status`, { method: 'GET' });
        if (res.ok) {
          return {
            ok: true,
            latencyMs: Date.now() - started,
            message: 'Google GNM V4 local worker online (Apache 2.0, 0 credits).',
            mode: 'live'
          };
        }
      } catch {
        // Fall through to static generated asset check.
      }

      try {
        const metaRes = await fetch('/generated/gnm-meta.json', { method: 'GET' });
        if (metaRes.ok) {
          return {
            ok: true,
            latencyMs: Date.now() - started,
            message: 'Google GNM V4 pre-generated GLBs available locally (Apache 2.0, 0 credits).',
            mode: 'offline_local'
          };
        }
      } catch {
        // Offline / non-browser environment.
      }
    }

    return {
      ok: true,
      latencyMs: Date.now() - started,
      message: 'Google GNM V4 configured (free local Apache 2.0 worker via workers/gnm/gnm_service.py).',
      mode: 'offline_local'
    };
  }

  estimate(
    config: ProviderInstanceConfig,
    request: ProviderEstimateRequest,
    currency: 'USD' | 'EUR' | 'SEK' = 'EUR'
  ): ProviderCostEstimate {
    const variant = config.settings.variant === 'head' ? 'Head V4' : 'Body V4';
    return {
      providerInstanceId: config.id,
      providerName: config.displayName,
      operation: request.operation,
      credits: 0,
      estimatedUsd: 0,
      estimatedRangeUsd: [0, 0],
      currency,
      estimatedInCurrency: convertUsd(0, currency),
      estimatedSeconds: 2,
      qualityTier: 'free_local',
      priceSourceUrl: this.meta.priceTableSourceUrl,
      priceUpdatedAt: this.meta.priceTableUpdatedAt,
      isPriceEstimateExact: true,
      requiresManualApproval: false,
      breakdown: [
        {
          step: `Google GNM ${variant} (${request.operation})`,
          credits: 0,
          usd: 0
        }
      ],
      notes: [
        'Free local parametric generation under Apache License 2.0 (https://github.com/google/GNM).',
        `Includes 6 embedded glTF 2.0 facial morph targets: ${GNM_MORPH_TARGETS.join(', ')}.`
      ]
    };
  }

  async submit(config: ProviderInstanceConfig, request: ProviderJobRequest): Promise<ProviderJobHandle> {
    const jobId = `gnm-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const variant = resolveVariant(config, request);
    const seed =
      request.options?.seed !== undefined
        ? Number(request.options.seed)
        : Number(config.settings.defaultSeed ?? 0);
    const heightScale =
      request.options?.heightScale !== undefined
        ? Number(request.options.heightScale)
        : Number(config.settings.heightScale ?? 1.0);
    const expression = String(
      request.options?.expression ?? config.settings.defaultExpression ?? 'neutral'
    );

    const baseUrl = normalizeBaseUrl(config);
    const fallbackUrl = `/generated/gnm-${variant}-v4.glb`;

    let outputUrl = fallbackUrl;
    let stage = 'complete (pre-generated GNM V4 asset)';

    if (typeof fetch === 'function') {
      try {
        const response = await fetch(`${baseUrl}/generate`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            variant,
            seed: Number.isFinite(seed) ? Math.trunc(seed) : 0,
            heightScale: Number.isFinite(heightScale) ? heightScale : 1.0,
            expression,
            prompt: request.prompt
          })
        });
        if (response.ok) {
          const data = (await response.json()) as GnmGenerateResponse;
          const resolved = data.localGlbUrl || data.glbUrl;
          if (resolved) {
            outputUrl = resolved;
            stage = `generated GNM V4 ${variant} (seed=${seed}, expr=${expression})`;
          }
        }
      } catch {
        // Fallback to pre-generated static GNM V4 GLB when local proxy is unavailable.
      }
    }

    const statusObj: ProviderJobStatus = {
      jobId,
      externalTaskId: jobId,
      status: 'succeeded',
      progress: 100,
      stage,
      creditsConsumed: 0,
      outputUrl
    };
    this.jobCache.set(jobId, statusObj);

    return {
      jobId,
      providerInstanceId: config.id,
      externalTaskId: jobId,
      operation: request.operation,
      status: 'succeeded',
      submittedAt: new Date().toISOString(),
      estimatedCredits: 0
    };
  }

  async status(_config: ProviderInstanceConfig, handle: ProviderJobHandle): Promise<ProviderJobStatus> {
    const cached = this.jobCache.get(handle.jobId);
    if (cached) {
      return cached;
    }
    return {
      jobId: handle.jobId,
      externalTaskId: handle.externalTaskId,
      status: handle.status,
      progress: handle.status === 'succeeded' ? 100 : 0,
      stage: 'complete',
      creditsConsumed: 0,
      outputUrl: '/generated/gnm-body-v4.glb'
    };
  }

  async cancel(_config: ProviderInstanceConfig, handle: ProviderJobHandle): Promise<void> {
    const cached = this.jobCache.get(handle.jobId);
    if (cached && cached.status !== 'succeeded') {
      this.jobCache.set(handle.jobId, {
        ...cached,
        status: 'cancelled',
        stage: 'cancelled'
      });
    }
  }

  async download(_config: ProviderInstanceConfig, status: ProviderJobStatus): Promise<Blob> {
    const url = status.outputUrl || '/generated/gnm-body-v4.glb';
    if (typeof fetch === 'function') {
      const res = await fetch(url);
      if (!res.ok) {
        throw new Error(`Failed to download Google GNM GLB from ${url} (HTTP ${res.status})`);
      }
      return await res.blob();
    }
    return new Blob([JSON.stringify({ provider: 'google_gnm', outputUrl: url })], {
      type: 'application/json'
    });
  }
}
