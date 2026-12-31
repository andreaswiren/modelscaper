import * as THREE from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { OBJExporter } from 'three/examples/jsm/exporters/OBJExporter.js';
import { STLExporter } from 'three/examples/jsm/exporters/STLExporter.js';
import type { AssetSpec, EngineProfileId, PerformanceMetrics, QAReport } from '@modelscaper/schema';

function sanitizeUserDataForGltf(raw: Record<string, unknown>): Record<string, unknown> {
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (k === 'originalMaterial' || k.startsWith('_')) continue;
    if (
      v === null ||
      typeof v === 'string' ||
      typeof v === 'number' ||
      typeof v === 'boolean'
    ) {
      clean[k] = v;
    }
  }
  return clean;
}

export async function exportObjectToGLB(
  object: THREE.Object3D,
  animations?: THREE.AnimationClip[]
): Promise<Blob> {
  const exporter = new GLTFExporter();
  const savedUserData = new Map<THREE.Object3D, Record<string, unknown>>();
  object.traverse((node) => {
    if (node.userData && Object.keys(node.userData).length > 0) {
      savedUserData.set(node, node.userData);
      node.userData = sanitizeUserDataForGltf(node.userData);
    }
  });
  try {
    return await new Promise<Blob>((resolve, reject) => {
      exporter.parse(
        object,
        (result) => {
          if (result instanceof ArrayBuffer) {
            resolve(new Blob([result], { type: 'model/gltf-binary' }));
          } else {
            resolve(new Blob([JSON.stringify(result)], { type: 'model/gltf+json' }));
          }
        },
        (err) => reject(err),
        {
          binary: true,
          onlyVisible: true,
          ...(animations && animations.length > 0 ? { animations } : {})
        }
      );
    });
  } finally {
    for (const [node, prev] of savedUserData) {
      node.userData = prev;
    }
  }
}

export function exportObjectToOBJ(object: THREE.Object3D): Blob {
  const exporter = new OBJExporter();
  const objText = exporter.parse(object);
  return new Blob([objText], { type: 'text/plain;charset=utf-8' });
}

export function exportObjectToSTL(object: THREE.Object3D): Blob {
  const exporter = new STLExporter();
  const data = exporter.parse(object, { binary: true });
  const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  return new Blob([bytes.slice()], { type: 'model/stl' });
}

export type ExportTargetId = 'unity' | 'ue5' | 'godot' | 'blender' | 'threejs' | 'babylonjs' | 'print_3mf_stl' | 'generic';

export function buildPackageManifest(
  spec: AssetSpec,
  target: ExportTargetId,
  metrics: PerformanceMetrics,
  qa: QAReport
) {
  const now = new Date().toISOString();
  const targetNotes: Record<ExportTargetId, string> = {
    unity: 'UPM package layout: GLB/FBX + URP/HDRP shader graph preset + Editor Humanoid Avatar setup script.',
    ue5: 'Unreal Engine 5+ import script (Python) + Skeletal Mesh/Physics Asset config + UE5 Mannequin bone map.',
    godot: 'Godot 4 addon folder with GLB, BoneMap, AnimationLibrary, AnimationTree and scene .tscn.',
    blender: 'Headless Blender 5.2 LTS package metadata with deform rig + named slotted Actions.',
    threejs: 'Self-contained GLB + typed ES module loader with AnimationMixer and optional Rapier ragdoll hook.',
    babylonjs: 'Self-contained GLB + typed AnimationGroup loader with optional Havok ragdoll hook.',
    print_3mf_stl: 'Watertight millimeter-scaled STL/3MF solid geometry (note: STL stores shape only, no color).',
    generic: 'Standard GLB + AssetSpec JSON + 2D 8-direction sprite sheet JSON.'
  };

  return {
    schemaVersion: '1.0.0',
    generator: 'ModelScaper Studio',
    exportedAt: now,
    target,
    targetNotes: targetNotes[target],
    asset: {
      id: spec.id,
      name: spec.name,
      version: spec.version,
      category: spec.category,
      rigFamily: spec.rigFamily,
      style: spec.style,
      measurements: spec.measurements,
      coordinateSystem: 'Y-up, +Z forward, metres (converted at engine edge)'
    },
    metrics,
    qaSummary: {
      overall: qa.overall,
      jointLimitProfile: qa.jointLimitProfile,
      checksPassed: qa.checks.filter((c) => c.status === 'pass').length,
      totalChecks: qa.checks.length
    },
    credits: {
      sources: [
        {
          component: spec.name,
          engine: spec.engine,
          providerId: spec.providerId ?? 'local_procedural',
          license: spec.engine === 'local_procedural' ? 'CC0 / Project Owned' : 'Verify provider terms',
          attribution: 'Generated with ModelScaper Studio'
        }
      ],
      warnings: target === 'print_3mf_stl' ? ['STL contains geometry only; use 3MF for color/multi-part units.'] : []
    }
  };
}

export interface PixelFxPreset {
  id: string;
  name: string;
  category: 'slash' | 'fire' | 'lightning' | 'heal' | 'impact' | 'portal' | 'ice' | 'poison' | 'blood_clean' | 'dust';
  frames: number;
  hitFrame: number;
  palette: string[];
}

export const PIXEL_FX_PRESETS: PixelFxPreset[] = [
  { id: 'fx_arc_slash', name: 'Arc Sword Slash', category: 'slash', frames: 8, hitFrame: 3, palette: ['#ffffff', '#7dd3fc', '#0284c7', '#1e3a8a'] },
  { id: 'fx_fire_burst', name: 'Ember Fireball Burst', category: 'fire', frames: 10, hitFrame: 4, palette: ['#fef08a', '#fb923c', '#dc2626', '#450a0a'] },
  { id: 'fx_lightning_bolt', name: 'Chain Lightning Strike', category: 'lightning', frames: 8, hitFrame: 2, palette: ['#ffffff', '#e0f2fe', '#38bdf8', '#4f46e5'] },
  { id: 'fx_arcane_nova', name: 'Arcane Nova Ring', category: 'portal', frames: 10, hitFrame: 5, palette: ['#f5d0fe', '#c084fc', '#9333ea', '#3b0764'] },
  { id: 'fx_heal_sparkles', name: 'Restoration Sparkles', category: 'heal', frames: 10, hitFrame: 4, palette: ['#ecfdf5', '#6ee7b7', '#10b981', '#065f46'] },
  { id: 'fx_hit_spark', name: 'Critical Impact Flash', category: 'impact', frames: 6, hitFrame: 1, palette: ['#ffffff', '#fde047', '#f97316', '#7c2d12'] },
  { id: 'fx_frost_shatter', name: 'Frost Shard Shatter', category: 'ice', frames: 8, hitFrame: 3, palette: ['#f0f9ff', '#bae6fd', '#38bdf8', '#0369a1'] },
  { id: 'fx_venom_cloud', name: 'Venom Spore Cloud', category: 'poison', frames: 10, hitFrame: 4, palette: ['#ecfccb', '#a3e635', '#4d7c0f', '#1a2e05'] },
  { id: 'fx_dust_step', name: 'Footstep Dust Puff', category: 'dust', frames: 8, hitFrame: 2, palette: ['#f5f5f4', '#d6d3d1', '#a8a29e', '#57534e'] },
  { id: 'fx_parry_ring', name: 'Steel Parry Shockwave', category: 'impact', frames: 8, hitFrame: 1, palette: ['#ffffff', '#fef9c3', '#f59e0b', '#78350f'] }
];

/**
 * Renders one coded PixelFX frame onto a crisp pixelated 2D canvas (pixelfx-inspired).
 */
export function renderPixelFxFrame(
  ctx: CanvasRenderingContext2D,
  preset: PixelFxPreset,
  frameIdx: number,
  size = 64,
  hueShiftDeg = 0
): void {
  const t = (frameIdx % preset.frames) / preset.frames;
  ctx.clearRect(0, 0, size, size);
  ctx.imageSmoothingEnabled = false;
  ctx.save();
  if (hueShiftDeg !== 0) {
    ctx.filter = `hue-rotate(${hueShiftDeg}deg)`;
  }

  const cx = size / 2;
  const cy = size / 2;
  const px = Math.max(2, Math.floor(size / 32));
  const dot = (x: number, y: number, color: string, r = 1) => {
    ctx.fillStyle = color;
    ctx.fillRect(Math.round(x / px) * px, Math.round(y / px) * px, px * r, px * r);
  };

  if (preset.category === 'slash') {
    const startA = -Math.PI * 0.75 + t * Math.PI * 0.9;
    const sweep = Math.PI * 0.75 * (1 - t * 0.45);
    for (let i = 0; i < 28; i++) {
      const a = startA + (i / 28) * sweep;
      const rad = size * (0.34 + Math.sin((i / 28) * Math.PI) * 0.08);
      const col = preset.palette[Math.min(preset.palette.length - 1, Math.floor((1 - i / 28) * preset.palette.length))];
      dot(cx + Math.cos(a) * rad, cy + Math.sin(a) * rad, col, 2);
    }
  } else if (preset.category === 'lightning') {
    let x = cx + Math.sin(frameIdx * 7) * 6;
    for (let y = 4; y < size - 4; y += px * 2) {
      x += Math.sin(y * 0.4 + frameIdx * 3.1) * 5;
      dot(x - px, y, preset.palette[2], 2);
      dot(x, y, preset.palette[0], 1);
    }
  } else {
    const count = 18;
    const expand = Math.sin(t * Math.PI) * (size * 0.36) + 4;
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2 + t * 2.1;
      const wobble = ((i * 19 + frameIdx * 7) % 10) / 10;
      const r = expand * (0.45 + wobble * 0.65);
      const colIdx = Math.min(preset.palette.length - 1, Math.floor(t * preset.palette.length));
      dot(cx + Math.cos(angle) * r, cy + Math.sin(angle) * r, preset.palette[colIdx], t < 0.4 ? 2 : 1);
    }
  }
  ctx.restore();
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export * from './pixelConverter';

