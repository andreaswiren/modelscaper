import * as THREE from 'three';
import type { StyleConfig } from '@modelscaper/schema';
import { getToonGradientTexture } from './styles';

export type GearMaterialFamily =
  | 'steel'
  | 'brass'
  | 'maille'
  | 'leather'
  | 'cloth'
  | 'fur'
  | 'composite'
  | 'wood'
  | 'sole'
  | 'bone'
  | 'emissive';

export interface GearPbrTextureSet {
  albedoMap: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  emissiveMap?: THREE.CanvasTexture;
  normalScale: number;
  defaultRepeat: [number, number];
}

interface GeneratedCanvases {
  albedo: HTMLCanvasElement;
  normal: HTMLCanvasElement;
  roughness: HTMLCanvasElement;
  emissive?: HTMLCanvasElement;
  normalScale: number;
  defaultRepeat: [number, number];
}

const TEX_SIZE = 512;
const canvasCache = new Map<GearMaterialFamily, GeneratedCanvases>();
const textureSetCache = new Map<string, GearPbrTextureSet>();

function canCreateCanvas(): boolean {
  return typeof document !== 'undefined' && typeof document.createElement === 'function';
}

function makeCanvas(size = TEX_SIZE): [HTMLCanvasElement, CanvasRenderingContext2D] | null {
  if (!canCreateCanvas()) return null;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  return [canvas, ctx];
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clampByte(v: number): number {
  return v <= 0 ? 0 : v >= 255 ? 255 : Math.round(v);
}

function clamp01(v: number): number {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

/** Smooth periodic 2D value noise in [0, 1] with integer tile period. */
function makePeriodicNoise(seed: number, period: number): (x: number, y: number) => number {
  const rand = mulberry32(seed);
  const grid = new Float32Array(period * period);
  for (let i = 0; i < grid.length; i++) {
    grid[i] = rand();
  }
  return (x: number, y: number) => {
    const gx = ((x % period) + period) % period;
    const gy = ((y % period) + period) % period;
    const x0 = Math.floor(gx);
    const y0 = Math.floor(gy);
    const x1 = (x0 + 1) % period;
    const y1 = (y0 + 1) % period;
    const fx = gx - x0;
    const fy = gy - y0;
    const ux = fx * fx * (3 - 2 * fx);
    const uy = fy * fy * (3 - 2 * fy);
    const a = grid[y0 * period + x0];
    const b = grid[y0 * period + x1];
    const c = grid[y1 * period + x0];
    const d = grid[y1 * period + x1];
    return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
  };
}

/**
 * Converts a 512x512 scalar height buffer (values in 0..1) into a seamless
 * tangent-space RGB normal map canvas using a wrapped 3x3 Sobel kernel.
 */
function buildNormalCanvasFromHeight(height: Float32Array, strength: number): HTMLCanvasElement | null {
  const pair = makeCanvas(TEX_SIZE);
  if (!pair) return null;
  const [canvas, ctx] = pair;
  const img = ctx.createImageData(TEX_SIZE, TEX_SIZE);
  const data = img.data;
  const mask = TEX_SIZE - 1;

  for (let y = 0; y < TEX_SIZE; y++) {
    const ym = (y - 1) & mask;
    const yp = (y + 1) & mask;
    const rowM = ym * TEX_SIZE;
    const row0 = y * TEX_SIZE;
    const rowP = yp * TEX_SIZE;

    for (let x = 0; x < TEX_SIZE; x++) {
      const xm = (x - 1) & mask;
      const xp = (x + 1) & mask;

      const tl = height[rowM + xm];
      const t = height[rowM + x];
      const tr = height[rowM + xp];
      const l = height[row0 + xm];
      const r = height[row0 + xp];
      const bl = height[rowP + xm];
      const b = height[rowP + x];
      const br = height[rowP + xp];

      const dx = (tl + 2 * l + bl) - (tr + 2 * r + br);
      const dy = (tl + 2 * t + tr) - (bl + 2 * b + br);

      let nx = dx * strength;
      let ny = dy * strength;
      let nz = 1.0;
      const invLen = 1.0 / Math.sqrt(nx * nx + ny * ny + nz * nz);
      nx *= invLen;
      ny *= invLen;
      nz *= invLen;

      const idx = (row0 + x) * 4;
      data[idx] = clampByte((nx * 0.5 + 0.5) * 255);
      data[idx + 1] = clampByte((ny * 0.5 + 0.5) * 255);
      data[idx + 2] = clampByte((nz * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }

  ctx.putImageData(img, 0, 0);
  return canvas;
}

/** Helper to write a grayscale Float32Array (0..1) into an HTMLCanvasElement. */
function canvasFromGrayscaleBuffer(buf: Float32Array): HTMLCanvasElement | null {
  const pair = makeCanvas(TEX_SIZE);
  if (!pair) return null;
  const [canvas, ctx] = pair;
  const img = ctx.createImageData(TEX_SIZE, TEX_SIZE);
  const data = img.data;
  for (let i = 0; i < buf.length; i++) {
    const b = clampByte(buf[i] * 255);
    const p = i * 4;
    data[p] = b;
    data[p + 1] = b;
    data[p + 2] = b;
    data[p + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

/** Helper to write RGB Float32Arrays (0..1) into an HTMLCanvasElement. */
function canvasFromRgbBuffers(rBuf: Float32Array, gBuf: Float32Array, bBuf: Float32Array): HTMLCanvasElement | null {
  const pair = makeCanvas(TEX_SIZE);
  if (!pair) return null;
  const [canvas, ctx] = pair;
  const img = ctx.createImageData(TEX_SIZE, TEX_SIZE);
  const data = img.data;
  for (let i = 0; i < rBuf.length; i++) {
    const p = i * 4;
    data[p] = clampByte(rBuf[i] * 255);
    data[p + 1] = clampByte(gBuf[i] * 255);
    data[p + 2] = clampByte(bBuf[i] * 255);
    data[p + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

/** Draws periodic wrapped callback across 3x3 tiled offsets for seamless 2D canvas detail. */
function drawWrapped(ctx: CanvasRenderingContext2D, fn: (ox: number, oy: number) => void): void {
  for (let oy = -TEX_SIZE; oy <= TEX_SIZE; oy += TEX_SIZE) {
    for (let ox = -TEX_SIZE; ox <= TEX_SIZE; ox += TEX_SIZE) {
      fn(ox, oy);
    }
  }
}

/** Reads red channel of a 512x512 canvas as a Float32Array in [0, 1]. */
function readHeightFromCanvas(canvas: HTMLCanvasElement): Float32Array {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const out = new Float32Array(TEX_SIZE * TEX_SIZE);
  if (!ctx) return out;
  const data = ctx.getImageData(0, 0, TEX_SIZE, TEX_SIZE).data;
  for (let i = 0; i < out.length; i++) {
    out[i] = data[i * 4] / 255;
  }
  return out;
}

// ============================================================================
// 11 Procedural 512x512 PBR Family Generators
// ============================================================================

/** 1. Smooth forged plate steel: ultra-fine micro-brushed satin grain, subtle tonal depth & studio polish. */
function buildSteelCanvases(): GeneratedCanvases | null {
  const n = TEX_SIZE * TEX_SIZE;
  const height = new Float32Array(n);
  const rough = new Float32Array(n);
  const albR = new Float32Array(n);
  const albG = new Float32Array(n);
  const albB = new Float32Array(n);

  const fLow = makePeriodicNoise(1101, 6);
  const fMid = makePeriodicNoise(1102, 18);
  const fFine = makePeriodicNoise(1103, 64);
  const fBrush = makePeriodicNoise(1104, 128);

  for (let y = 0; y < TEX_SIZE; y++) {
    const v = y / TEX_SIZE;
    for (let x = 0; x < TEX_SIZE; x++) {
      const u = x / TEX_SIZE;
      const idx = y * TEX_SIZE + x;

      // Smooth isotropic forged tonal depth + delicate fine brushed satin micro-grain (ZERO corrugated waves!)
      const cloud = fLow(u * 6, v * 6) * 0.65 + fMid(u * 18, v * 18) * 0.35;
      const microBrush = fBrush(u * 24, v * 128) * 0.5 + fFine(u * 64, v * 64) * 0.5;

      const h = 0.50 + (cloud - 0.5) * 0.14 + (microBrush - 0.5) * 0.16;
      height[idx] = clamp01(h);

      // Relative roughness modulation (0.84 - 1.00) multiplied by std.roughness (0.24) => crisp 0.20 - 0.24 satin steel
      rough[idx] = clamp01(0.86 + (1 - cloud) * 0.08 + (1 - microBrush) * 0.06);

      // Rich neutral steel albedo modulation (slightly deeper than chalky white for authentic forged metal)
      const lum = clamp01(0.84 + (cloud - 0.5) * 0.10 + (microBrush - 0.5) * 0.06);
      albR[idx] = clamp01(lum * 0.985);
      albG[idx] = clamp01(lum * 0.995);
      albB[idx] = clamp01(lum * 1.015);
    }
  }

  // Delicate hairline wear micro-scratches (subtle polish marks, never deep gouges)
  const scratchRand = mulberry32(1199);
  for (let s = 0; s < 55; s++) {
    let sx = scratchRand() * TEX_SIZE;
    let sy = scratchRand() * TEX_SIZE;
    const angle = scratchRand() * Math.PI * 2;
    const len = 14 + scratchRand() * 42;
    const bright = scratchRand() > 0.4;
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    for (let step = 0; step < len; step++) {
      const px = ((Math.floor(sx) % TEX_SIZE) + TEX_SIZE) % TEX_SIZE;
      const py = ((Math.floor(sy) % TEX_SIZE) + TEX_SIZE) % TEX_SIZE;
      const idx = py * TEX_SIZE + px;
      const fade = Math.sin((step / len) * Math.PI);
      height[idx] = clamp01(height[idx] - 0.045 * fade);
      rough[idx] = clamp01(rough[idx] + (bright ? -0.04 : 0.05) * fade);
      const delta = (bright ? 0.035 : -0.04) * fade;
      albR[idx] = clamp01(albR[idx] + delta);
      albG[idx] = clamp01(albG[idx] + delta);
      albB[idx] = clamp01(albB[idx] + delta);
      sx += dx;
      sy += dy;
    }
  }

  const albedo = canvasFromRgbBuffers(albR, albG, albB);
  const normal = buildNormalCanvasFromHeight(height, 0.9);
  const roughness = canvasFromGrayscaleBuffer(rough);
  if (!albedo || !normal || !roughness) return null;

  return { albedo, normal, roughness, normalScale: 0.11, defaultRepeat: [2, 2] };
}

/** 2. Burnished antique brass/gold: smooth satin sheen & warm micro-patina without bumpy ripples. */
function buildBrassCanvases(): GeneratedCanvases | null {
  const n = TEX_SIZE * TEX_SIZE;
  const height = new Float32Array(n);
  const rough = new Float32Array(n);
  const albR = new Float32Array(n);
  const albG = new Float32Array(n);
  const albB = new Float32Array(n);

  const fLow = makePeriodicNoise(2101, 8);
  const fMid = makePeriodicNoise(2102, 24);
  const fFine = makePeriodicNoise(2103, 96);

  for (let y = 0; y < TEX_SIZE; y++) {
    const v = y / TEX_SIZE;
    for (let x = 0; x < TEX_SIZE; x++) {
      const u = x / TEX_SIZE;
      const idx = y * TEX_SIZE + x;

      const patina = fLow(u * 8, v * 8) * 0.65 + fMid(u * 24, v * 24) * 0.35;
      const sheen = fFine(u * 32, v * 96);
      const h = 0.50 + (patina - 0.5) * 0.14 + (sheen - 0.5) * 0.12;

      height[idx] = clamp01(h);
      // Relative roughness modulation (0.82 - 1.00) multiplied by std.roughness (0.24)
      rough[idx] = clamp01(0.84 + (1 - patina) * 0.10 + (1 - sheen) * 0.06);

      const lum = clamp01(0.88 + (patina - 0.5) * 0.12 + (sheen - 0.5) * 0.05);
      albR[idx] = clamp01(lum * 1.02);
      albG[idx] = clamp01(lum * 0.99);
      albB[idx] = clamp01(lum * 0.92);
    }
  }

  const albedo = canvasFromRgbBuffers(albR, albG, albB);
  const normal = buildNormalCanvasFromHeight(height, 0.9);
  const roughness = canvasFromGrayscaleBuffer(rough);
  if (!albedo || !normal || !roughness) return null;

  return { albedo, normal, roughness, normalScale: 0.13, defaultRepeat: [2, 2] };
}

/** 3. Interlocking 4-in-1 medieval chainmail ring pattern with crisp ring relief. */
function buildMailleCanvases(): GeneratedCanvases | null {
  const aPair = makeCanvas(TEX_SIZE);
  const hPair = makeCanvas(TEX_SIZE);
  const rPair = makeCanvas(TEX_SIZE);
  if (!aPair || !hPair || !rPair) return null;

  const [albedo, aCtx] = aPair;
  const [hCanvas, hCtx] = hPair;
  const [roughness, rCtx] = rPair;

  // Deep dark shaded under-gambeson voids between chain rings
  aCtx.fillStyle = '#4a505c';
  aCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
  hCtx.fillStyle = '#181818';
  hCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
  rCtx.fillStyle = '#ffffff'; // rough dark voids
  rCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);

  const cols = 16;
  const rows = 24;
  const cellW = TEX_SIZE / cols;
  const cellH = TEX_SIZE / rows;
  const rx = cellW * 0.46;
  const ry = cellH * 0.58;
  const wireW = Math.max(3.6, cellW * 0.17);
  const rand = mulberry32(3107);

  for (let row = 0; row < rows; row++) {
    const tilt = row % 2 === 0 ? 0.36 : -0.36;
    const xShift = row % 2 === 0 ? 0 : cellW * 0.5;
    const cy = (row + 0.5) * cellH;

    for (let col = 0; col < cols; col++) {
      const cx = col * cellW + xShift;
      const tone = 212 + Math.round((rand() - 0.5) * 24);
      const hiTone = Math.min(255, tone + 32);
      const loTone = Math.max(125, tone - 56);

      const drawRing = (ctx: CanvasRenderingContext2D, stroke: string, width: number, dy = 0) => {
        drawWrapped(ctx, (ox, oy) => {
          const px = cx + ox;
          const py = cy + oy + dy;
          if (px < -cellW || px > TEX_SIZE + cellW || py < -cellH || py > TEX_SIZE + cellH) return;
          ctx.save();
          ctx.translate(px, py);
          ctx.rotate(tilt);
          ctx.strokeStyle = stroke;
          ctx.lineWidth = width;
          ctx.beginPath();
          ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        });
      };

      // Ambient occlusion shadow rim
      drawRing(aCtx, 'rgba(18,22,28,0.72)', wireW + 2.2, 1.4);
      // Base steel ring body
      drawRing(aCtx, `rgb(${loTone},${loTone},${Math.min(255, loTone + 6)})`, wireW + 0.4, 0.5);
      // Metallic ring crown highlight
      drawRing(aCtx, `rgb(${hiTone},${hiTone},${Math.min(255, hiTone + 8)})`, wireW * 0.48, -0.5);

      // Height: smooth tubular cross-section for crisp ring normals
      drawRing(hCtx, 'rgb(130,130,130)', wireW + 1.2, 0);
      drawRing(hCtx, 'rgb(205,205,205)', wireW * 0.72, 0);
      drawRing(hCtx, 'rgb(248,248,248)', wireW * 0.34, -0.3);

      // Relative roughness: smooth crowns (0.76) vs darker edges (0.94), multiplied by std.roughness (0.34)
      drawRing(rCtx, 'rgb(238,238,238)', wireW + 0.8, 0);
      drawRing(rCtx, 'rgb(194,194,194)', wireW * 0.5, -0.3);
    }
  }

  const height = readHeightFromCanvas(hCanvas);
  const normal = buildNormalCanvasFromHeight(height, 2.2);
  if (!normal) return null;

  return { albedo, normal, roughness, normalScale: 0.45, defaultRepeat: [3, 3] };
}

/** 4. Smooth organic pebble-grain leather (zero harsh grid/burlap lines) + satin roughness. */
function buildLeatherCanvases(): GeneratedCanvases | null {
  const n = TEX_SIZE * TEX_SIZE;
  const height = new Float32Array(n);
  const rough = new Float32Array(n);
  const albR = new Float32Array(n);
  const albG = new Float32Array(n);
  const albB = new Float32Array(n);

  // Fine organic Voronoi pebble grain (36x36 jittered cells for soft realistic hide grain)
  const cells = 36;
  const rand = mulberry32(4103);
  const ptsX = new Float32Array(cells * cells);
  const ptsY = new Float32Array(cells * cells);
  for (let cy = 0; cy < cells; cy++) {
    for (let cx = 0; cx < cells; cx++) {
      const i = cy * cells + cx;
      ptsX[i] = cx + 0.14 + rand() * 0.72;
      ptsY[i] = cy + 0.14 + rand() * 0.72;
    }
  }

  const fMacro = makePeriodicNoise(4108, 6);
  const fSoft = makePeriodicNoise(4109, 16);

  for (let y = 0; y < TEX_SIZE; y++) {
    const gy = (y / TEX_SIZE) * cells;
    const iy = Math.floor(gy);
    const v = y / TEX_SIZE;

    for (let x = 0; x < TEX_SIZE; x++) {
      const gx = (x / TEX_SIZE) * cells;
      const ix = Math.floor(gx);
      const u = x / TEX_SIZE;

      let d1 = 999;
      let d2 = 999;
      for (let oy = -1; oy <= 1; oy++) {
        const ny = (iy + oy + cells) % cells;
        for (let ox = -1; ox <= 1; ox++) {
          const nx = (ix + ox + cells) % cells;
          const idxCell = ny * cells + nx;
          const px = ptsX[idxCell] + (ix + ox - nx);
          const py = ptsY[idxCell] + (iy + oy - ny);
          const dx = gx - px;
          const dy = gy - py;
          const dist = Math.sqrt(dx * dx + dy * dy);
          if (dist < d1) {
            d2 = d1;
            d1 = dist;
          } else if (dist < d2) {
            d2 = dist;
          }
        }
      }

      // Soft organic pebble dome (smooth tanned hide, never harsh grid/burlap)
      const edge = clamp01((d2 - d1) * 2.2);
      const pebble = Math.pow(edge, 0.45);
      const macro = fMacro(u * 6, v * 6);
      const softCrease = fSoft(u * 16, v * 16);

      const h = clamp01(0.36 + pebble * 0.36 + (macro - 0.5) * 0.14 + (softCrease - 0.5) * 0.10);
      const idx = y * TEX_SIZE + x;
      height[idx] = h;

      // Relative roughness modulation (0.86 - 1.00) multiplied by std.roughness (0.62)
      rough[idx] = clamp01(0.98 - pebble * 0.12 + (macro - 0.5) * 0.04);

      const lum = clamp01(0.82 + pebble * 0.12 + (macro - 0.5) * 0.10 + (softCrease - 0.5) * 0.05);
      albR[idx] = clamp01(lum * 1.02);
      albG[idx] = clamp01(lum * 0.99);
      albB[idx] = clamp01(lum * 0.95);
    }
  }

  const albedo = canvasFromRgbBuffers(albR, albG, albB);
  const normal = buildNormalCanvasFromHeight(height, 1.3);
  const roughness = canvasFromGrayscaleBuffer(rough);
  if (!albedo || !normal || !roughness) return null;

  return { albedo, normal, roughness, normalScale: 0.26, defaultRepeat: [2, 2] };
}

/** 5. Fine wool/linen twill weave + gentle drape fold shading + matte roughness. */
function buildClothCanvases(): GeneratedCanvases | null {
  const n = TEX_SIZE * TEX_SIZE;
  const height = new Float32Array(n);
  const rough = new Float32Array(n);
  const albR = new Float32Array(n);
  const albG = new Float32Array(n);
  const albB = new Float32Array(n);

  const fFold = makePeriodicNoise(5101, 6);
  const fSlub = makePeriodicNoise(5102, 48);

  const threads = 96; // Fine woven wool/linen yarn (not coarse burlap)
  for (let y = 0; y < TEX_SIZE; y++) {
    const v = y / TEX_SIZE;
    const ty = y / (TEX_SIZE / threads);
    const iy = Math.floor(ty);
    const fy = ty - iy;

    for (let x = 0; x < TEX_SIZE; x++) {
      const u = x / TEX_SIZE;
      const tx = x / (TEX_SIZE / threads);
      const ix = Math.floor(tx);
      const fx = tx - ix;

      // Subtle 2/2 diagonal twill
      const twillPhase = (ix + iy) & 3;
      const isWarpOver = twillPhase < 2;

      const warpProfile = Math.sin(fx * Math.PI);
      const weftProfile = Math.sin(fy * Math.PI);
      const threadH = isWarpOver
        ? 0.45 + warpProfile * 0.34 + weftProfile * 0.08
        : 0.41 + weftProfile * 0.32 + warpProfile * 0.08;

      const fold = fFold(u * 6, v * 6);
      const slub = fSlub(u * 48, v * 48);

      const idx = y * TEX_SIZE + x;
      height[idx] = clamp01(threadH * 0.68 + fold * 0.24 + (slub - 0.5) * 0.08);
      // Relative roughness (0.90 - 1.00) multiplied by std.roughness (0.86)
      rough[idx] = clamp01(0.92 + (1 - threadH) * 0.06 + (1 - fold) * 0.02);

      const lum = clamp01(0.84 + (threadH - 0.5) * 0.10 + (fold - 0.5) * 0.14 + (slub - 0.5) * 0.04);
      albR[idx] = lum;
      albG[idx] = lum;
      albB[idx] = lum;
    }
  }

  const albedo = canvasFromRgbBuffers(albR, albG, albB);
  const normal = buildNormalCanvasFromHeight(height, 1.2);
  const roughness = canvasFromGrayscaleBuffer(rough);
  if (!albedo || !normal || !roughness) return null;

  return { albedo, normal, roughness, normalScale: 0.22, defaultRepeat: [3, 3] };
}

/** 6. Directional layered pelt fur strands + fibrous normalMap + high matte roughness (0.92–0.98). */
function buildFurCanvases(): GeneratedCanvases | null {
  const aPair = makeCanvas(TEX_SIZE);
  const hPair = makeCanvas(TEX_SIZE);
  const rPair = makeCanvas(TEX_SIZE);
  if (!aPair || !hPair || !rPair) return null;

  const [albedo, aCtx] = aPair;
  const [hCanvas, hCtx] = hPair;
  const [roughness, rCtx] = rPair;

  aCtx.fillStyle = '#c8c4bc';
  aCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
  hCtx.fillStyle = '#484848';
  hCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
  rCtx.fillStyle = '#f2f2f2'; // 0.95
  rCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);

  const rand = mulberry32(6101);
  // Layer 1800 soft overlapping tapered pelt strands
  for (let i = 0; i < 1800; i++) {
    const x = rand() * TEX_SIZE;
    const y = rand() * TEX_SIZE;
    const len = 18 + rand() * 34;
    const bend = (rand() - 0.5) * 10;
    const width = 1.6 + rand() * 2.8;
    const shade = Math.round(182 + rand() * 72);
    const hVal = Math.round(110 + rand() * 140);
    const rVal = Math.round(235 + rand() * 16); // 0.92 - 0.98

    const drawStrand = (ctx: CanvasRenderingContext2D, color: string, w: number) => {
      drawWrapped(ctx, (ox, oy) => {
        const sx = x + ox;
        const sy = y + oy;
        if (sx < -40 || sx > TEX_SIZE + 40 || sy < -40 || sy > TEX_SIZE + 40) return;
        ctx.strokeStyle = color;
        ctx.lineWidth = w;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.quadraticCurveTo(sx + bend * 0.5, sy + len * 0.5, sx + bend, sy + len);
        ctx.stroke();
      });
    };

    drawStrand(aCtx, `rgba(${shade},${Math.max(0, shade - 3)},${Math.max(0, shade - 8)},0.78)`, width);
    drawStrand(hCtx, `rgba(${hVal},${hVal},${hVal},0.82)`, width);
    drawStrand(rCtx, `rgba(${rVal},${rVal},${rVal},0.75)`, width);
  }

  const height = readHeightFromCanvas(hCanvas);
  const normal = buildNormalCanvasFromHeight(height, 3.0);
  if (!normal) return null;

  return { albedo, normal, roughness, normalScale: 0.92, defaultRepeat: [2, 2] };
}

/** 7. Hexagonal tactical carbon-fiber weave + machined armor panel micro-grooves + satin metallic roughness. */
function buildCompositeCanvases(): GeneratedCanvases | null {
  const aPair = makeCanvas(TEX_SIZE);
  const hPair = makeCanvas(TEX_SIZE);
  const rPair = makeCanvas(TEX_SIZE);
  if (!aPair || !hPair || !rPair) return null;

  const [albedo, aCtx] = aPair;
  const [hCanvas, hCtx] = hPair;
  const [roughness, rCtx] = rPair;

  // Base carbon matrix
  aCtx.fillStyle = '#cfdae6';
  aCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
  hCtx.fillStyle = '#707070';
  hCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
  rCtx.fillStyle = '#767676'; // 0.46
  rCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);

  // Seamless hexagonal tactical micro-weave (period matches 512x512!)
  const hexCols = 16;
  const hexRows = 16;
  const stepX = TEX_SIZE / hexCols;
  const stepY = TEX_SIZE / hexRows;
  const rX = stepX * 0.46;
  const rY = stepY * 0.48;

  const traceHex = (ctx: CanvasRenderingContext2D, cx: number, cy: number, rx: number, ry: number) => {
    ctx.beginPath();
    for (let k = 0; k < 6; k++) {
      const ang = (Math.PI / 3) * k + Math.PI / 6;
      const px = cx + Math.cos(ang) * rx;
      const py = cy + Math.sin(ang) * ry;
      if (k === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
  };

  for (let row = 0; row < hexRows; row++) {
    const offset = (row % 2) * (stepX * 0.5);
    const cy = (row + 0.5) * stepY;
    for (let col = 0; col < hexCols; col++) {
      const cx = col * stepX + offset;
      const alt = ((row + col) % 2 === 0) ? 1 : 0;
      const fillTone = alt ? '#edf2f7' : '#dbe3ec';
      const roughTone = alt ? '#484848' : '#646464'; // 0.28 vs 0.39 sheen contrast

      drawWrapped(aCtx, (ox, oy) => {
        const px = cx + ox;
        const py = cy + oy;
        if (px < -stepX || px > TEX_SIZE + stepX || py < -stepY || py > TEX_SIZE + stepY) return;
        traceHex(aCtx, px, py, rX, rY);
        aCtx.fillStyle = fillTone;
        aCtx.fill();
        aCtx.strokeStyle = 'rgba(40,52,68,0.48)';
        aCtx.lineWidth = 1.6;
        aCtx.stroke();
      });

      drawWrapped(hCtx, (ox, oy) => {
        const px = cx + ox;
        const py = cy + oy;
        if (px < -stepX || px > TEX_SIZE + stepX || py < -stepY || py > TEX_SIZE + stepY) return;
        traceHex(hCtx, px, py, rX * 0.92, rY * 0.92);
        hCtx.fillStyle = alt ? '#e4e4e4' : '#cccccc';
        hCtx.fill();
      });

      drawWrapped(rCtx, (ox, oy) => {
        const px = cx + ox;
        const py = cy + oy;
        if (px < -stepX || px > TEX_SIZE + stepX || py < -stepY || py > TEX_SIZE + stepY) return;
        traceHex(rCtx, px, py, rX * 0.92, rY * 0.92);
        rCtx.fillStyle = roughTone;
        rCtx.fill();
      });
    }
  }

  // Machined armor panel seam grooves & corner bolts
  const drawPanelGroove = (x1: number, y1: number, x2: number, y2: number) => {
    aCtx.strokeStyle = 'rgba(28,36,48,0.58)';
    aCtx.lineWidth = 4;
    aCtx.beginPath();
    aCtx.moveTo(x1, y1);
    aCtx.lineTo(x2, y2);
    aCtx.stroke();

    hCtx.strokeStyle = '#181818';
    hCtx.lineWidth = 4;
    hCtx.beginPath();
    hCtx.moveTo(x1, y1);
    hCtx.lineTo(x2, y2);
    hCtx.stroke();

    rCtx.strokeStyle = '#a8a8a8';
    rCtx.lineWidth = 4;
    rCtx.beginPath();
    rCtx.moveTo(x1, y1);
    rCtx.lineTo(x2, y2);
    rCtx.stroke();
  };

  drawPanelGroove(0, 256, TEX_SIZE, 256);
  drawPanelGroove(256, 0, 256, TEX_SIZE);

  const height = readHeightFromCanvas(hCanvas);
  const normal = buildNormalCanvasFromHeight(height, 1.4);
  if (!normal) return null;

  return { albedo, normal, roughness, normalScale: 0.28, defaultRepeat: [2, 2] };
}

/** 8. Longitudinal oak/ash wood grain + pores + normalMap + roughness ~0.72. */
function buildWoodCanvases(): GeneratedCanvases | null {
  const n = TEX_SIZE * TEX_SIZE;
  const height = new Float32Array(n);
  const rough = new Float32Array(n);
  const albR = new Float32Array(n);
  const albG = new Float32Array(n);
  const albB = new Float32Array(n);

  const fLow = makePeriodicNoise(8101, 6);
  const fFiber = makePeriodicNoise(8102, 64);
  const fPore = makePeriodicNoise(8103, 128);

  for (let y = 0; y < TEX_SIZE; y++) {
    const v = y / TEX_SIZE;
    for (let x = 0; x < TEX_SIZE; x++) {
      const u = x / TEX_SIZE;
      const idx = y * TEX_SIZE + x;

      const warp = fLow(u * 6, v * 6) * 2.4;
      const rings = Math.sin((u * 14 + warp) * Math.PI * 2) * 0.5 + 0.5;
      const sharpRing = Math.pow(rings, 0.65);
      const fiber = fFiber(u * 64, v * 8);
      const pore = fPore(u * 128, v * 24) < 0.14 ? 0.25 : 0;

      const h = clamp01(0.42 + sharpRing * 0.34 + (fiber - 0.5) * 0.22 - pore);
      height[idx] = h;
      // Roughness centered ~0.72 (0.62 - 0.84)
      rough[idx] = clamp01(0.64 + (1 - sharpRing) * 0.14 + pore * 0.25);

      const lum = clamp01(0.76 + sharpRing * 0.18 + (fiber - 0.5) * 0.10 - pore * 0.28);
      albR[idx] = clamp01(lum * 1.03);
      albG[idx] = clamp01(lum * 0.99);
      albB[idx] = clamp01(lum * 0.92);
    }
  }

  const albedo = canvasFromRgbBuffers(albR, albG, albB);
  const normal = buildNormalCanvasFromHeight(height, 2.4);
  const roughness = canvasFromGrayscaleBuffer(rough);
  if (!albedo || !normal || !roughness) return null;

  return { albedo, normal, roughness, normalScale: 0.78, defaultRepeat: [2, 2] };
}

/** 9. Deep rugged lugged rubber boot tread pattern + strong normalMap. */
function buildSoleCanvases(): GeneratedCanvases | null {
  const aPair = makeCanvas(TEX_SIZE);
  const hPair = makeCanvas(TEX_SIZE);
  const rPair = makeCanvas(TEX_SIZE);
  if (!aPair || !hPair || !rPair) return null;

  const [albedo, aCtx] = aPair;
  const [hCanvas, hCtx] = hPair;
  const [roughness, rCtx] = rPair;

  // Recessed tread channels
  aCtx.fillStyle = '#949496';
  aCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
  hCtx.fillStyle = '#202020';
  hCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
  rCtx.fillStyle = '#ececec'; // 0.92
  rCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);

  const rows = 8;
  const cols = 8;
  const cw = TEX_SIZE / cols;
  const ch = TEX_SIZE / rows;

  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const cx = (col + 0.5) * cw;
      const cy = (row + 0.5) * ch;
      const dir = (col % 2 === 0) ? 1 : -1;

      const drawLug = (ctx: CanvasRenderingContext2D, fill: string, inset: number) => {
        ctx.save();
        ctx.translate(cx, cy);
        ctx.fillStyle = fill;
        ctx.beginPath();
        ctx.moveTo(-cw * 0.36 + inset, -ch * 0.30 + inset);
        ctx.lineTo(cw * 0.36 - inset, -ch * 0.30 + dir * ch * 0.14 + inset);
        ctx.lineTo(cw * 0.36 - inset, ch * 0.30 + dir * ch * 0.14 - inset);
        ctx.lineTo(-cw * 0.36 + inset, ch * 0.30 - inset);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      };

      drawLug(aCtx, '#d6d6d8', 0);
      drawLug(aCtx, '#ececee', 4);
      drawLug(hCtx, '#b8b8b8', 0);
      drawLug(hCtx, '#f5f5f5', 4);
      drawLug(rCtx, '#c6c6c6', 2); // 0.78 on worn lug tops
    }
  }

  // Fine molded rubber stipple
  const rand = mulberry32(9101);
  for (let i = 0; i < 2400; i++) {
    const px = rand() * TEX_SIZE;
    const py = rand() * TEX_SIZE;
    const d = rand() > 0.5;
    aCtx.fillStyle = d ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.08)';
    aCtx.fillRect(px, py, 2, 2);
    hCtx.fillStyle = d ? 'rgba(255,255,255,0.09)' : 'rgba(0,0,0,0.11)';
    hCtx.fillRect(px, py, 2, 2);
  }

  const height = readHeightFromCanvas(hCanvas);
  const normal = buildNormalCanvasFromHeight(height, 3.6);
  if (!normal) return null;

  return { albedo, normal, roughness, normalScale: 0.95, defaultRepeat: [2, 2] };
}

/** 10. Striated horn / bone / parchment vellum grain + normalMap. */
function buildBoneCanvases(): GeneratedCanvases | null {
  const n = TEX_SIZE * TEX_SIZE;
  const height = new Float32Array(n);
  const rough = new Float32Array(n);
  const albR = new Float32Array(n);
  const albG = new Float32Array(n);
  const albB = new Float32Array(n);

  const fLow = makePeriodicNoise(10101, 8);
  const fStriation = makePeriodicNoise(10102, 64);
  const fRing = makePeriodicNoise(10103, 16);

  for (let y = 0; y < TEX_SIZE; y++) {
    const v = y / TEX_SIZE;
    for (let x = 0; x < TEX_SIZE; x++) {
      const u = x / TEX_SIZE;
      const idx = y * TEX_SIZE + x;

      const stria = fStriation(u * 64, v * 10);
      const ridge = Math.sin((v * 10 + fRing(u * 16, v * 16) * 0.6) * Math.PI * 2) * 0.5 + 0.5;
      const blotch = fLow(u * 8, v * 8);

      const h = clamp01(0.44 + (stria - 0.5) * 0.32 + (ridge - 0.5) * 0.24 + (blotch - 0.5) * 0.12);
      height[idx] = h;
      rough[idx] = clamp01(0.54 + (1 - ridge) * 0.18 + (1 - stria) * 0.10);

      const lum = clamp01(0.84 + (h - 0.5) * 0.18 + (blotch - 0.5) * 0.10);
      albR[idx] = clamp01(lum * 1.02);
      albG[idx] = clamp01(lum);
      albB[idx] = clamp01(lum * 0.94);
    }
  }

  const albedo = canvasFromRgbBuffers(albR, albG, albB);
  const normal = buildNormalCanvasFromHeight(height, 2.3);
  const roughness = canvasFromGrayscaleBuffer(rough);
  if (!albedo || !normal || !roughness) return null;

  return { albedo, normal, roughness, normalScale: 0.72, defaultRepeat: [2, 2] };
}

/** 11. Crystalline / glowing circuit emissive surface with sharp facet normalMap & glossy roughness. */
function buildEmissiveCanvases(): GeneratedCanvases | null {
  const n = TEX_SIZE * TEX_SIZE;
  const height = new Float32Array(n);
  const rough = new Float32Array(n);
  const albR = new Float32Array(n);
  const albG = new Float32Array(n);
  const albB = new Float32Array(n);
  const emi = new Float32Array(n);

  const cells = 12;
  const rand = mulberry32(11101);
  const ptsX = new Float32Array(cells * cells);
  const ptsY = new Float32Array(cells * cells);
  for (let cy = 0; cy < cells; cy++) {
    for (let cx = 0; cx < cells; cx++) {
      const i = cy * cells + cx;
      ptsX[i] = cx + 0.15 + rand() * 0.7;
      ptsY[i] = cy + 0.15 + rand() * 0.7;
    }
  }

  for (let y = 0; y < TEX_SIZE; y++) {
    const gy = (y / TEX_SIZE) * cells;
    const iy = Math.floor(gy);
    for (let x = 0; x < TEX_SIZE; x++) {
      const gx = (x / TEX_SIZE) * cells;
      const ix = Math.floor(gx);

      let d1 = 999;
      let d2 = 999;
      for (let oy = -1; oy <= 1; oy++) {
        const ny = (iy + oy + cells) % cells;
        for (let ox = -1; ox <= 1; ox++) {
          const nx = (ix + ox + cells) % cells;
          const idxCell = ny * cells + nx;
          const px = ptsX[idxCell] + (ix + ox - nx);
          const py = ptsY[idxCell] + (iy + oy - ny);
          const dist = Math.hypot(gx - px, gy - py);
          if (dist < d1) {
            d2 = d1;
            d1 = dist;
          } else if (dist < d2) {
            d2 = dist;
          }
        }
      }

      const seam = clamp01(1 - (d2 - d1) * 5.2);
      const facet = clamp01(1 - d1 * 0.85);
      // Subtle geometric scanline / circuit pulse
      const pulse = Math.sin((y / TEX_SIZE) * Math.PI * 16) * 0.08 + 0.92;

      const idx = y * TEX_SIZE + x;
      height[idx] = clamp01(0.35 + facet * 0.55 - seam * 0.30);
      rough[idx] = clamp01(0.08 + seam * 0.16);
      const glow = clamp01((0.68 + seam * 0.34 + facet * 0.14) * pulse);
      emi[idx] = glow;
      albR[idx] = glow;
      albG[idx] = glow;
      albB[idx] = glow;
    }
  }

  const albedo = canvasFromRgbBuffers(albR, albG, albB);
  const normal = buildNormalCanvasFromHeight(height, 2.6);
  const roughness = canvasFromGrayscaleBuffer(rough);
  const emissive = canvasFromGrayscaleBuffer(emi);
  if (!albedo || !normal || !roughness || !emissive) return null;

  return { albedo, normal, roughness, emissive, normalScale: 0.55, defaultRepeat: [2, 2] };
}

function getOrCreateCanvases(family: GearMaterialFamily): GeneratedCanvases | null {
  const existing = canvasCache.get(family);
  if (existing) return existing;

  let built: GeneratedCanvases | null = null;
  switch (family) {
    case 'steel':
      built = buildSteelCanvases();
      break;
    case 'brass':
      built = buildBrassCanvases();
      break;
    case 'maille':
      built = buildMailleCanvases();
      break;
    case 'leather':
      built = buildLeatherCanvases();
      break;
    case 'cloth':
      built = buildClothCanvases();
      break;
    case 'fur':
      built = buildFurCanvases();
      break;
    case 'composite':
      built = buildCompositeCanvases();
      break;
    case 'wood':
      built = buildWoodCanvases();
      break;
    case 'sole':
      built = buildSoleCanvases();
      break;
    case 'bone':
      built = buildBoneCanvases();
      break;
    case 'emissive':
      built = buildEmissiveCanvases();
      break;
  }

  if (built) {
    canvasCache.set(family, built);
  }
  return built;
}

function configureTexture(
  canvas: HTMLCanvasElement,
  repeat: [number, number],
  isColor: boolean
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeat[0], repeat[1]);
  tex.anisotropy = 4;
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Returns a cached 512x512 procedural PBR texture set for a gear material family.
 * Safe to share across many cloned materials without leaking GPU textures.
 */
export function getGearPbrTextureSet(
  family: GearMaterialFamily,
  repeatOverride?: [number, number]
): GearPbrTextureSet | null {
  const canvases = getOrCreateCanvases(family);
  if (!canvases) return null;

  const rep = repeatOverride ?? canvases.defaultRepeat;
  const key = `${family}:${rep[0].toFixed(2)}x${rep[1].toFixed(2)}`;
  const cached = textureSetCache.get(key);
  if (cached) return cached;

  const set: GearPbrTextureSet = {
    albedoMap: configureTexture(canvases.albedo, rep, true),
    normalMap: configureTexture(canvases.normal, rep, false),
    roughnessMap: configureTexture(canvases.roughness, rep, false),
    emissiveMap: canvases.emissive ? configureTexture(canvases.emissive, rep, true) : undefined,
    normalScale: canvases.normalScale,
    defaultRepeat: rep
  };
  textureSetCache.set(key, set);
  return set;
}

/**
 * Maps a Sculta material name or fallback hint to one of the 11 PBR material families.
 */
export function resolveGearMaterialFamily(
  materialNameHint: string,
  mat?: THREE.Material
): GearMaterialFamily {
  const key = String(materialNameHint || mat?.name || '').trim().toLowerCase();

  if (/(neon|arcane|thruster|gem|flame|glow|lens|energy|plasma|crystal)/.test(key)) {
    return 'emissive';
  }
  if (/(maille|chainmail|chain)/.test(key)) {
    return 'maille';
  }
  if (/(brass|gold|bronze|gild|accent_band|clasp|buckle|crown)/.test(key)) {
    return 'brass';
  }
  if (/(blade|steel|iron|sabaton|greave|cuisse|pauldron|cuirass|gauntlet|helm|armor)/.test(key)) {
    return 'steel';
  }
  if (/(composite|slate_mid|titanium|cyber|exo|hull|lid|bumper|carbon|rifle|jetpack|visor)/.test(key)) {
    return 'composite';
  }
  if (/(fur|pelt|fleece)/.test(key)) {
    return 'fur';
  }
  if (/(sole|tread|rubber)/.test(key)) {
    return 'sole';
  }
  if (/(leather|hide|strap|grip|belt|boot|quiver|mantle|pack)/.test(key)) {
    return 'leather';
  }
  if (/(wood|oak|ash|timber|haft|staff|bow|torch|handle)/.test(key)) {
    return 'wood';
  }
  if (/(bone|horn|parchment|ivory|stone|vellum|page)/.test(key)) {
    return 'bone';
  }
  if (/(cloth|coat|robe|canvas|stole|bedroll|accent_trim|cape|tunic|hood|hat|fletch|trouser|cargo|wrap|fabric|shield_face)/.test(key)) {
    return 'cloth';
  }

  // Fallback heuristic from existing MeshStandardMaterial PBR scalars
  if (mat instanceof THREE.MeshStandardMaterial) {
    if (mat.emissive && (mat.emissive.r + mat.emissive.g + mat.emissive.b > 0.08)) {
      return 'emissive';
    }
    if (mat.metalness >= 0.72) {
      // Warm yellow/orange metals -> brass, cool metals -> steel
      if (mat.color.r > mat.color.b * 1.35 && mat.color.g > mat.color.b * 1.1) {
        return 'brass';
      }
      return 'steel';
    }
    if (mat.metalness >= 0.45) {
      return 'composite';
    }
    if (mat.roughness >= 0.91) {
      return 'fur';
    }
    if (mat.roughness <= 0.78 && mat.color.r > mat.color.b * 1.25) {
      return 'leather';
    }
  }

  return 'cloth';
}

/**
 * Ensures a BufferGeometry has valid UVs (`attributes.uv`).
 * If missing or degenerate, computes clean tri-planar box-projected UVs scaled
 * to uniform physical density so procedural PBR textures tile without stretching.
 */
export function ensureGeometryHasUVs(geometry: THREE.BufferGeometry): void {
  const pos = geometry.attributes.position;
  if (!pos || pos.count === 0) return;

  const existingUv = geometry.attributes.uv;
  if (existingUv && existingUv.count >= pos.count) {
    // Verify existing UVs aren't completely degenerate (all zeros)
    let minU = Infinity;
    let maxU = -Infinity;
    let minV = Infinity;
    let maxV = -Infinity;
    const step = Math.max(1, Math.floor(existingUv.count / 64));
    for (let i = 0; i < existingUv.count; i += step) {
      const u = existingUv.getX(i);
      const v = existingUv.getY(i);
      if (u < minU) minU = u;
      if (u > maxU) maxU = u;
      if (v < minV) minV = v;
      if (v > maxV) maxV = v;
    }
    if (maxU - minU > 1e-4 || maxV - minV > 1e-4) {
      return;
    }
  }

  if (!geometry.attributes.normal) {
    geometry.computeVertexNormals();
  }
  const norm = geometry.attributes.normal;
  if (!geometry.boundingBox) {
    geometry.computeBoundingBox();
  }
  const box = geometry.boundingBox;
  const center = new THREE.Vector3();
  const size = new THREE.Vector3(0.3, 0.3, 0.3);
  if (box) {
    box.getCenter(center);
    box.getSize(size);
  }

  // Scale box projection to balanced physical density (avoids blurry small parts & hyper-tiled big parts)
  const diag = Math.max(0.14, size.length());
  const uvScale = THREE.MathUtils.clamp(1.0 / (diag * 0.55), 1.6, 5.5);

  const uvs = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i) - center.x;
    const py = pos.getY(i) - center.y;
    const pz = pos.getZ(i) - center.z;
    const nx = norm ? Math.abs(norm.getX(i)) : 0;
    const ny = norm ? Math.abs(norm.getY(i)) : 1;
    const nz = norm ? Math.abs(norm.getZ(i)) : 0;

    let u: number;
    let v: number;
    if (nx >= ny && nx >= nz) {
      u = pz * uvScale + 0.5;
      v = py * uvScale + 0.5;
    } else if (ny >= nx && ny >= nz) {
      u = px * uvScale + 0.5;
      v = pz * uvScale + 0.5;
    } else {
      u = px * uvScale + 0.5;
      v = py * uvScale + 0.5;
    }

    uvs[i * 2] = u;
    uvs[i * 2 + 1] = v;
  }

  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
}

export interface EnhanceGearMaterialOptions {
  hasVertexColors?: boolean;
  repeat?: [number, number];
}

/**
 * Clones and enhances a Sculta or procedural gear material with cached 512x512 procedural
 * PBR maps (albedo variation, Sobel tangent-space normalMap, physical roughnessMap),
 * vertex-color AO preservation, and full respect for `style.look` (anime/cel/manga/soft/realistic).
 */
export function enhanceGearMaterialWithPBR(
  mat: THREE.Material,
  materialNameHint: string,
  style: StyleConfig,
  opts: EnhanceGearMaterialOptions = {}
): THREE.Material {
  const hint = String(materialNameHint || mat.name || '').trim();
  const family = resolveGearMaterialFamily(hint, mat);
  const hintLower = hint.toLowerCase();
  const hasVertexColors = Boolean(opts.hasVertexColors);

  const baseColor =
    'color' in mat && mat.color instanceof THREE.Color
      ? mat.color.clone()
      : new THREE.Color('#cbd5e1');
  const baseEmissive =
    'emissive' in mat && mat.emissive instanceof THREE.Color
      ? mat.emissive.clone()
      : new THREE.Color('#000000');

  const isToonLook =
    style.look === 'anime' ||
    style.look === 'manga' ||
    style.look === 'cel_shaded' ||
    style.look === 'cartoon' ||
    style.look === 'comic';

  if (isToonLook) {
    const col = baseColor.clone();
    if (style.look === 'manga') {
      const lum = col.r * 0.299 + col.g * 0.587 + col.b * 0.114;
      const q = lum > 0.62 ? 0.96 : lum > 0.35 ? 0.72 : 0.16;
      col.setRGB(q, q, q);
    } else if (style.look === 'cartoon' || style.look === 'anime') {
      const hsl = { h: 0, s: 0, l: 0 };
      col.getHSL(hsl);
      col.setHSL(hsl.h, Math.min(1, hsl.s * 1.18), Math.min(0.9, hsl.l * 1.04));
    }

    const pbr = getGearPbrTextureSet(family, opts.repeat);
    const isGlow = family === 'emissive';
    const toon = new THREE.MeshToonMaterial({
      name: mat.name || hint,
      color: col,
      gradientMap: getToonGradientTexture(style.shadeSteps),
      emissive: isGlow ? (baseEmissive.r + baseEmissive.g + baseEmissive.b > 0.02 ? baseEmissive : col) : baseEmissive,
      emissiveIntensity: isGlow ? 1.25 : 0,
      vertexColors: hasVertexColors,
      normalMap: pbr && style.look !== 'manga' ? pbr.normalMap : null,
      normalScale: new THREE.Vector2(0.24, 0.24)
    });
    toon.userData.pbrFamily = family;
    return toon;
  }

  // Clone MeshStandardMaterial (or build a fresh one) so shared template materials are never mutated
  const std: THREE.MeshStandardMaterial =
    mat instanceof THREE.MeshStandardMaterial
      ? mat.clone()
      : new THREE.MeshStandardMaterial({
          name: mat.name || hint,
          color: baseColor,
          emissive: baseEmissive
        });

  if (hasVertexColors) {
    std.vertexColors = true;
  }

  const isSoftLook = style.look === 'soft' || style.look === 'clay_toy';
  const pbr = getGearPbrTextureSet(family, opts.repeat);

  if (pbr) {
    // Only assign procedural albedo map if material doesn't already carry an authored GLB texture
    if (!std.map) {
      std.map = pbr.albedoMap;
    }
    if (!std.normalMap) {
      std.normalMap = pbr.normalMap;
      const nScale = isSoftLook ? pbr.normalScale * 0.42 : pbr.normalScale;
      std.normalScale = new THREE.Vector2(nScale, nScale);
    }
    if (!std.roughnessMap) {
      std.roughnessMap = pbr.roughnessMap;
    }
  }

  // Calibrate physical metalness, roughness (modulated subtly by roughnessMap.g), and emissive
  switch (family) {
    case 'steel': {
      const isBright = /bright|blade/.test(hintLower);
      const isDark = /dark|iron/.test(hintLower);
      // Deepen overly pale/chalky steel slightly so plate metal reads as authentic forged steel
      if (!isBright && std.color.r + std.color.g + std.color.b > 1.8) {
        std.color.multiplyScalar(0.84);
      }
      std.metalness = isBright ? 0.94 : isDark ? 0.86 : 0.90;
      std.roughness = isBright ? 0.20 : isDark ? 0.30 : 0.24;
      std.envMapIntensity = 1.25;
      break;
    }
    case 'brass': {
      const isBronze = /bronze/.test(hintLower);
      std.metalness = isBronze ? 0.86 : 0.90;
      std.roughness = isBronze ? 0.28 : 0.24;
      std.envMapIntensity = 1.25;
      break;
    }
    case 'maille': {
      const isBright = /bright/.test(hintLower);
      std.metalness = isBright ? 0.88 : 0.86;
      std.roughness = isBright ? 0.30 : 0.34;
      std.envMapIntensity = 1.18;
      break;
    }
    case 'leather': {
      std.metalness = 0.04;
      std.roughness = /dark|grip/.test(hintLower) ? 0.66 : 0.62;
      std.envMapIntensity = 0.85;
      break;
    }
    case 'cloth': {
      const hasSheen = /stole|shield_face|accent_trim/.test(hintLower);
      std.metalness = hasSheen ? Math.max(std.metalness, 0.16) : 0.03;
      std.roughness = hasSheen ? 0.68 : 0.86;
      std.envMapIntensity = hasSheen ? 0.92 : 0.72;
      break;
    }
    case 'fur': {
      std.metalness = 0.0;
      std.roughness = 1.0;
      std.envMapIntensity = 0.65;
      break;
    }
    case 'composite': {
      const isTi = /titanium/.test(hintLower);
      std.metalness = isTi ? 0.85 : 0.72;
      std.roughness = isTi ? 0.78 : 0.94;
      std.envMapIntensity = 1.15;
      break;
    }
    case 'wood': {
      std.metalness = 0.04;
      std.roughness = 1.0;
      std.envMapIntensity = 0.78;
      break;
    }
    case 'sole': {
      std.metalness = 0.06;
      std.roughness = 1.0;
      std.envMapIntensity = 0.72;
      break;
    }
    case 'bone': {
      const isParchment = /parchment|page/.test(hintLower);
      std.metalness = 0.03;
      std.roughness = isParchment ? 1.22 : 0.96;
      std.envMapIntensity = 0.82;
      break;
    }
    case 'emissive': {
      const emColor =
        std.emissive && (std.emissive.r + std.emissive.g + std.emissive.b > 0.02)
          ? std.emissive
          : std.color.clone();
      std.emissive.copy(emColor);
      std.emissiveIntensity = Math.max(std.emissiveIntensity || 0, 1.35);
      if (pbr?.emissiveMap && !std.emissiveMap) {
        std.emissiveMap = pbr.emissiveMap;
      }
      std.metalness = 0.15;
      std.roughness = 0.85;
      std.envMapIntensity = 1.1;
      break;
    }
  }

  if (isSoftLook) {
    std.color.lerp(new THREE.Color('#f8f0f4'), 0.24);
    std.roughness = Math.min(1.0, std.roughness + 0.18);
    std.metalness *= 0.32;
  }

  std.userData.pbrFamily = family;
  std.needsUpdate = true;
  return std;
}
