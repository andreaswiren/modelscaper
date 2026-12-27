import * as THREE from 'three';
import type { LookStyle, StyleConfig } from '@modelscaper/schema';

export interface StyleMeta {
  id: LookStyle;
  label: string;
  shortDesc: string;
  hasOutline: boolean;
  defaultOutlineWidth: number;
  defaultOutlineColor: string;
  defaultShadeSteps: number;
  eyeScaleMultiplier: number;
  hairStyle: 'realistic' | 'anime_clumps' | 'cartoon_sculpt' | 'soft_rounded' | 'manga_ink';
  grayscale?: boolean;
}

export const PHASE1_LOOKS: StyleMeta[] = [
  {
    id: 'true_to_life',
    label: 'True to Life',
    shortDesc: 'PBR skin, roughness/metalness, realistic eyes & proportions',
    hasOutline: false,
    defaultOutlineWidth: 0,
    defaultOutlineColor: '#111827',
    defaultShadeSteps: 6,
    eyeScaleMultiplier: 1.0,
    hairStyle: 'realistic'
  },
  {
    id: 'cartoon',
    label: 'Cartoon',
    shortDesc: 'Bold colours, big expressive eyes, sculpted silhouette, exaggerated forms',
    hasOutline: true,
    defaultOutlineWidth: 1.6,
    defaultOutlineColor: '#1a1224',
    defaultShadeSteps: 3,
    eyeScaleMultiplier: 1.42,
    hairStyle: 'cartoon_sculpt'
  },
  {
    id: 'anime',
    label: 'Anime',
    shortDesc: '2–3 cel steps, large layered anime eyes, sculpted hair clumps + highlight band, thin coloured outlines',
    hasOutline: true,
    defaultOutlineWidth: 1.1,
    defaultOutlineColor: '#36223d',
    defaultShadeSteps: 2,
    eyeScaleMultiplier: 1.62,
    hairStyle: 'anime_clumps'
  },
  {
    id: 'manga',
    label: 'Manga',
    shortDesc: 'High-contrast ink black & white, crisp linework, screentone-inspired shade steps',
    hasOutline: true,
    defaultOutlineWidth: 1.9,
    defaultOutlineColor: '#09090b',
    defaultShadeSteps: 2,
    eyeScaleMultiplier: 1.5,
    hairStyle: 'manga_ink',
    grayscale: true
  },
  {
    id: 'cel_shaded',
    label: 'Cel-Shaded',
    shortDesc: 'Hard light steps, crisp rim light and constant-feel outlines on any proportions',
    hasOutline: true,
    defaultOutlineWidth: 1.5,
    defaultOutlineColor: '#0f172a',
    defaultShadeSteps: 3,
    eyeScaleMultiplier: 1.05,
    hairStyle: 'realistic'
  },
  {
    id: 'soft',
    label: 'Soft',
    shortDesc: 'Rounded forms, gentle pastel gradients, matte clay-soft shading, zero hard ink lines',
    hasOutline: false,
    defaultOutlineWidth: 0,
    defaultOutlineColor: '#475569',
    defaultShadeSteps: 5,
    eyeScaleMultiplier: 1.2,
    hairStyle: 'soft_rounded'
  }
];

const gradientTextureCache = new Map<number, THREE.DataTexture>();

export function getToonGradientTexture(steps: number): THREE.DataTexture {
  const clamped = Math.max(2, Math.min(6, Math.round(steps)));
  const cached = gradientTextureCache.get(clamped);
  if (cached) return cached;

  const data = new Uint8Array(clamped * 4);
  for (let i = 0; i < clamped; i++) {
    const shade = Math.round(70 + (185 * i) / (clamped - 1));
    data[i * 4] = shade;
    data[i * 4 + 1] = shade;
    data[i * 4 + 2] = shade;
    data[i * 4 + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, clamped, 1, THREE.RGBAFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  gradientTextureCache.set(clamped, tex);
  return tex;
}

function adjustColorForLook(hex: string, look: LookStyle): THREE.Color {
  const col = new THREE.Color(hex);
  if (look === 'manga') {
    const lum = col.r * 0.299 + col.g * 0.587 + col.b * 0.114;
    const quantized = lum > 0.62 ? 0.96 : lum > 0.35 ? 0.72 : 0.16;
    return new THREE.Color(quantized, quantized, quantized);
  }
  if (look === 'soft') {
    col.lerp(new THREE.Color('#f8f0f4'), 0.32);
    return col;
  }
  if (look === 'cartoon' || look === 'anime') {
    const hsl = { h: 0, s: 0, l: 0 };
    col.getHSL(hsl);
    col.setHSL(hsl.h, Math.min(1, hsl.s * 1.24), Math.min(0.88, hsl.l * 1.06));
    return col;
  }
  return col;
}

export function createStyledMaterial(
  baseHex: string,
  style: StyleConfig,
  opts: { metalness?: number; roughness?: number; emissive?: string; emissiveIntensity?: number; wireframe?: boolean } = {}
): THREE.Material {
  const color = adjustColorForLook(baseHex, style.look);
  const emissive = opts.emissive ? adjustColorForLook(opts.emissive, style.look) : new THREE.Color('#000000');

  if (style.look === 'anime' || style.look === 'manga' || style.look === 'cel_shaded' || style.look === 'cartoon') {
    const mat = new THREE.MeshToonMaterial({
      color,
      gradientMap: getToonGradientTexture(style.shadeSteps),
      emissive,
      emissiveIntensity: opts.emissiveIntensity ?? 0,
      wireframe: opts.wireframe ?? false
    });
    mat.userData.baseHex = baseHex;
    return mat;
  }

  if (style.look === 'soft') {
    const mat = new THREE.MeshStandardMaterial({
      color,
      roughness: Math.min(0.95, (opts.roughness ?? 0.72) + 0.18),
      metalness: (opts.metalness ?? 0.05) * 0.3,
      emissive,
      emissiveIntensity: opts.emissiveIntensity ?? 0,
      wireframe: opts.wireframe ?? false
    });
    mat.userData.baseHex = baseHex;
    return mat;
  }

  const mat = new THREE.MeshStandardMaterial({
    color,
    roughness: opts.roughness ?? 0.55,
    metalness: opts.metalness ?? 0.15,
    emissive,
    emissiveIntensity: opts.emissiveIntensity ?? 0,
    wireframe: opts.wireframe ?? false
  });
  mat.userData.baseHex = baseHex;
  return mat;
}

/**
 * Adds an inverted-hull outline child mesh for toon/anime/manga/cartoon/cel looks.
 */
export function attachOutlineIfNeeded(mesh: THREE.Mesh, style: StyleConfig): void {
  const existing = mesh.children.find((c) => c.userData.isOutline);
  if (existing) mesh.remove(existing);

  const meta = PHASE1_LOOKS.find((l) => l.id === style.look);
  if (!meta?.hasOutline || style.outlineWidth <= 0.05) return;

  const scaleExpand = 1 + style.outlineWidth * 0.018;
  const outlineMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(style.outlineColor || meta.defaultOutlineColor),
    side: THREE.BackSide
  });
  const outlineMesh = new THREE.Mesh(mesh.geometry, outlineMat);
  outlineMesh.scale.setScalar(scaleExpand);
  outlineMesh.userData.isOutline = true;
  outlineMesh.castShadow = false;
  outlineMesh.receiveShadow = false;
  mesh.add(outlineMesh);
}
