import {
  type AssetProviderAdapter,
  type ProviderAdapterMeta,
  type ProviderCategory,
  type ProviderInstanceConfig
} from './types';
import { LocalProceduralAdapter } from './adapters/local';
import { Tripo3DAdapter } from './adapters/tripo3d';
import { MeshyAdapter } from './adapters/meshy';
import { ElevenLabsAdapter } from './adapters/elevenlabs';
import { HiggsfieldAdapter } from './adapters/higgsfield';
import { GoogleGnmAdapter } from './adapters/googleGnm';
import { HumanoitAdapter } from './adapters/humanoit';
import { TreeGenAdapter } from './adapters/treegen';
import { NvidiaKimodoAdapter } from './adapters/kimodo';
import { CustomRestProviderAdapter } from './adapters/custom';

export class ProviderRegistry {
  private readonly adapters = new Map<string, AssetProviderAdapter>();

  constructor(initialAdapters: AssetProviderAdapter[] = []) {
    for (const adapter of initialAdapters) {
      this.register(adapter);
    }
  }

  register(adapter: AssetProviderAdapter): void {
    this.adapters.set(adapter.meta.adapterId, adapter);
  }

  unregister(adapterId: string): boolean {
    return this.adapters.delete(adapterId);
  }

  get(adapterId: string): AssetProviderAdapter | undefined {
    return this.adapters.get(adapterId);
  }

  listAdapters(): AssetProviderAdapter[] {
    return Array.from(this.adapters.values());
  }

  listMeta(): ProviderAdapterMeta[] {
    return this.listAdapters().map((a) => a.meta);
  }

  listByCategory(category: ProviderCategory): AssetProviderAdapter[] {
    return this.listAdapters().filter((a) => a.meta.category === category || a.meta.category === 'multimodal');
  }

  createDefaultInstance(adapterId: string, displayNameOverride?: string): ProviderInstanceConfig {
    const adapter = this.get(adapterId);
    if (!adapter) {
      throw new Error(`Unknown provider adapter: ${adapterId}`);
    }
    const now = new Date().toISOString();
    const settings: Record<string, string | number | boolean> = {};
    for (const field of adapter.meta.configFields) {
      if (field.type !== 'secret' && field.defaultValue !== undefined) {
        settings[field.key] = field.defaultValue;
      }
    }
    return {
      id: `${adapterId}-${Math.random().toString(36).slice(2, 7)}`,
      adapterId,
      displayName: displayNameOverride ?? adapter.meta.name,
      enabled:
        adapterId === 'local_procedural' ||
        adapterId === 'google_gnm' ||
        adapterId === 'humanoit' ||
        adapterId === 'treegen_studio' ||
        adapterId === 'nvidia_kimodo',
      baseUrl: adapter.meta.defaultBaseUrl,
      settings,
      secrets: {},
      costPerCreditUsd: adapter.meta.defaultCostPerCreditUsd,
      createdAt: now,
      updatedAt: now
    };
  }
}

export function createDefaultProviderRegistry(): ProviderRegistry {
  return new ProviderRegistry([
    new LocalProceduralAdapter(),
    new GoogleGnmAdapter(),
    new HumanoitAdapter(),
    new TreeGenAdapter(),
    new NvidiaKimodoAdapter(),
    new Tripo3DAdapter(),
    new MeshyAdapter(),
    new ElevenLabsAdapter(),
    new HiggsfieldAdapter(),
    new CustomRestProviderAdapter()
  ]);
}

export function createInitialProviderConfigs(registry: ProviderRegistry): ProviderInstanceConfig[] {
  return [
    registry.createDefaultInstance('local_procedural', 'Local Procedural Engine'),
    registry.createDefaultInstance('google_gnm', 'Google GNM (Body & Face · Apache 2.0)'),
    registry.createDefaultInstance('humanoit', 'Humanoit Studio (Hair, Garments, Sculpt & Rig · MIT)'),
    registry.createDefaultInstance('treegen_studio', 'TreeGen Studio (2,277 Trees, Rocks & Biomes · MIT)'),
    registry.createDefaultInstance('nvidia_kimodo', 'NVIDIA Kimodo (Text-to-Motion · SOMA v1.2)'),
    registry.createDefaultInstance('tripo3d', 'Tripo3D (REST v3)'),
    registry.createDefaultInstance('meshy', 'Meshy.ai (REST v2)'),
    registry.createDefaultInstance('elevenlabs', 'ElevenLabs.io (TTS & SFX)'),
    registry.createDefaultInstance('higgsfield', 'Higgsfield (Concept + MCP 3D)')
  ];
}
