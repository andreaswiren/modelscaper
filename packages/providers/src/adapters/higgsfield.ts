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

export class HiggsfieldAdapter implements AssetProviderAdapter {
  readonly meta: ProviderAdapterMeta = {
    adapterId: 'higgsfield',
    name: 'Higgsfield AI',
    vendor: 'Higgsfield',
    category: 'multimodal',
    description:
      'REST API (Key KEY_ID:KEY_SECRET) for concept art, character turnaround sheets and texture references; plus OAuth MCP server (mcp.higgsfield.ai/mcp) for 3D generation, rigging and animation catalogue.',
    docsUrl: 'https://docs.higgsfield.ai/docs/llms.txt',
    authType: 'key_secret',
    defaultBaseUrl: 'https://api.higgsfield.ai',
    defaultCostPerCreditUsd: 0.015,
    priceTableUpdatedAt: '2026-12-27',
    priceTableSourceUrl: 'https://docs.higgsfield.ai/docs/llms.txt',
    isBuiltIn: true,
    requiresApprovalForSpend: true,
    supportsDirectBrowserCall: false,
    capabilities: ['concept_image', 'turnaround_sheet', 'video_reference', 'text_to_3d', 'rig', 'text_to_motion'],
    configFields: [
      {
        key: 'keyId',
        label: 'Higgsfield Key ID',
        type: 'text',
        required: true,
        placeholder: 'hf_key_id'
      },
      {
        key: 'keySecret',
        label: 'Higgsfield Key Secret',
        type: 'secret',
        required: true,
        placeholder: 'hf_key_secret',
        helpText: 'Sent as Authorization: Key KEY_ID:KEY_SECRET.'
      },
      {
        key: 'mcpEndpoint',
        label: 'Higgsfield MCP Endpoint (OAuth)',
        type: 'url',
        defaultValue: 'https://mcp.higgsfield.ai/mcp',
        helpText: 'Used for 3D generation, rigging & animation catalogue with pre-submit cost query.'
      }
    ],
    priceTable: [
      { operation: 'concept_image', label: 'Concept Art Sheet', credits: 4, unit: 'image' },
      { operation: 'turnaround_sheet', label: '4-View Character Turnaround', credits: 8, unit: 'sheet' },
      { operation: 'text_to_3d', label: 'MCP 3D Generation (Dynamic Quote)', credits: 30, unit: 'model' },
      { operation: 'rig', label: 'MCP Auto Rig', credits: 15, unit: 'model' }
    ]
  };

  capabilities(): ProviderCapability[] {
    return this.meta.capabilities;
  }

  validateConfig(config: ProviderInstanceConfig): { valid: boolean; errors: string[] } {
    const errors: string[] = [];
    if (!String(config.settings.keyId || '').trim()) errors.push('Higgsfield Key ID is required.');
    if (!config.secrets.keySecret?.trim()) errors.push('Higgsfield Key Secret is required.');
    return { valid: errors.length === 0, errors };
  }

  async testConnection(config: ProviderInstanceConfig): Promise<ProviderConnectionTestResult> {
    const check = this.validateConfig(config);
    if (!check.valid) return { ok: false, latencyMs: 0, message: check.errors.join(' '), mode: 'config_validated' };
    return {
      ok: true,
      latencyMs: 0,
      message: `Higgsfield REST + MCP (${config.settings.mcpEndpoint || 'https://mcp.higgsfield.ai/mcp'}) validated.`,
      mode: 'config_validated'
    };
  }

  estimate(
    config: ProviderInstanceConfig,
    request: ProviderEstimateRequest,
    currency: 'USD' | 'EUR' | 'SEK' = 'EUR'
  ): ProviderCostEstimate {
    const item = this.meta.priceTable.find((p) => p.operation === request.operation) ?? this.meta.priceTable[0];
    const usd = Number((item.credits * config.costPerCreditUsd).toFixed(4));
    return {
      providerInstanceId: config.id,
      providerName: config.displayName,
      operation: request.operation,
      credits: item.credits,
      estimatedUsd: usd,
      estimatedRangeUsd: [usd, Number((usd * 1.4).toFixed(4))],
      currency,
      estimatedInCurrency: convertUsd(usd, currency),
      estimatedSeconds: request.operation === 'concept_image' ? 10 : 60,
      qualityTier: request.quality ?? 'standard',
      priceSourceUrl: this.meta.priceTableSourceUrl,
      priceUpdatedAt: this.meta.priceTableUpdatedAt,
      isPriceEstimateExact: false,
      requiresManualApproval: true,
      breakdown: [{ step: item.label, credits: item.credits, usd }],
      notes: [
        'Higgsfield MCP supports pre-submit live cost query when OAuth session is connected on server.',
        'Never uses browser session cookies.'
      ]
    };
  }

  async submit(config: ProviderInstanceConfig, request: ProviderJobRequest): Promise<ProviderJobHandle> {
    if (!request.approvalToken) {
      throw new Error('APPROVAL_REQUIRED: Paid Higgsfield call blocked until user approves cost estimate.');
    }
    const check = this.validateConfig(config);
    if (!check.valid) throw new Error(check.errors.join(' '));

    const authHeader = `Key ${config.settings.keyId}:${config.secrets.keySecret}`;
    const res = await fetch(`${config.baseUrl.replace(/\/$/, '')}/v1/generations`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: authHeader
      },
      body: JSON.stringify({ prompt: request.prompt, mode: request.operation })
    });
    if (!res.ok) throw new Error(`Higgsfield submit failed (${res.status})`);
    const data = (await res.json()) as { id?: string };
    const id = data.id ?? `hf-${Date.now()}`;
    return {
      jobId: `job-${id}`,
      providerInstanceId: config.id,
      externalTaskId: id,
      operation: request.operation,
      status: 'queued',
      submittedAt: new Date().toISOString(),
      estimatedCredits: 8
    };
  }

  async status(_config: ProviderInstanceConfig, handle: ProviderJobHandle): Promise<ProviderJobStatus> {
    return {
      jobId: handle.jobId,
      externalTaskId: handle.externalTaskId,
      status: 'running',
      progress: 50
    };
  }

  async cancel(): Promise<void> {
    return;
  }

  async download(_config: ProviderInstanceConfig, status: ProviderJobStatus): Promise<Blob> {
    if (!status.outputUrl) throw new Error('No output URL available for Higgsfield task.');
    const res = await fetch(status.outputUrl);
    return res.blob();
  }
}
