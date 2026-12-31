import * as THREE from 'three';
import type { StyleConfig } from '@modelscaper/schema';
import { createStyledMaterial } from './styles';

export type ProceduralTextureKind =
  | 'cobblestone'
  | 'terracottaBrick'
  | 'timberPlanks'
  | 'brassGearBlock'
  | 'rivetedConduit'
  | 'stoneAshlar'
  | 'dungeonFlagstone'
  | 'scifiDeck'
  | 'volcanicBasalt'
  | 'meadowGrass';

export interface PBRTextureSet {
  colorMap: THREE.CanvasTexture | null;
  bumpMap: THREE.CanvasTexture | null;
  normalMap: THREE.CanvasTexture | null;
  roughnessMap: THREE.CanvasTexture | null;
  aoMap: THREE.CanvasTexture | null;
}

interface BaseCanvasTriple {
  color: HTMLCanvasElement;
  bump: HTMLCanvasElement;
  normal: HTMLCanvasElement;
  roughness: HTMLCanvasElement;
  ao: HTMLCanvasElement;
}

const TEX_SIZE = 256;
const baseCanvasCache = new Map<string, BaseCanvasTriple>();
const pbrSetCache = new Map<string, PBRTextureSet>();
let skyBackdropCache: THREE.CanvasTexture | null | undefined;

function canCreateCanvas(): boolean {
  return typeof document !== 'undefined' && typeof document.createElement === 'function';
}

function makeCanvas(w = TEX_SIZE, h = TEX_SIZE): [HTMLCanvasElement, CanvasRenderingContext2D] | null {
  if (!canCreateCanvas()) return null;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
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
  return Math.max(0, Math.min(255, Math.round(v)));
}

function rgb(r: number, g: number, b: number, a = 1): string {
  return a >= 1
    ? `rgb(${clampByte(r)},${clampByte(g)},${clampByte(b)})`
    : `rgba(${clampByte(r)},${clampByte(g)},${clampByte(b)},${a.toFixed(3)})`;
}

function gray(v: number, a = 1): string {
  const b = clampByte(v);
  return a >= 1 ? `rgb(${b},${b},${b})` : `rgba(${b},${b},${b},${a.toFixed(3)})`;
}

/** Draw callback wrapped seamlessly across periodic 256x256 boundaries. */
function drawTiled(ctx: CanvasRenderingContext2D, fn: (ox: number, oy: number) => void): void {
  for (let oy = -TEX_SIZE; oy <= TEX_SIZE; oy += TEX_SIZE) {
    for (let ox = -TEX_SIZE; ox <= TEX_SIZE; ox += TEX_SIZE) {
      fn(ox, oy);
    }
  }
}

/** Add subtle periodic grain/pitting noise across a 256x256 canvas. */
function addFineGrain(
  ctx: CanvasRenderingContext2D,
  seed: number,
  count: number,
  minSize: number,
  maxSize: number,
  darkAlpha: number,
  lightAlpha: number
): void {
  const rand = mulberry32(seed);
  for (let i = 0; i < count; i++) {
    const x = rand() * TEX_SIZE;
    const y = rand() * TEX_SIZE;
    const s = minSize + rand() * (maxSize - minSize);
    const isLight = rand() > 0.55;
    ctx.fillStyle = isLight ? `rgba(255,255,255,${(lightAlpha * (0.4 + rand() * 0.6)).toFixed(3)})` : `rgba(0,0,0,${(darkAlpha * (0.4 + rand() * 0.6)).toFixed(3)})`;
    ctx.fillRect(x, y, s, s);
    if (x + s > TEX_SIZE) ctx.fillRect(x - TEX_SIZE, y, s, s);
    if (y + s > TEX_SIZE) ctx.fillRect(x, y - TEX_SIZE, s, s);
  }
}

function roundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rr = Math.min(r, w * 0.45, h * 0.45);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}

function buildCobblestone(cCtx: CanvasRenderingContext2D, bCtx: CanvasRenderingContext2D, rCtx: CanvasRenderingContext2D): void {
  const rand = mulberry32(1013);
  // Warm weathered limestone mortar base
  cCtx.fillStyle = '#6c6252';
  cCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
  bCtx.fillStyle = gray(38);
  bCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
  rCtx.fillStyle = gray(242);
  rCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);

  const rows = 5;
  const rowH = TEX_SIZE / rows;
  const gap = 5;

  for (let row = 0; row < rows; row++) {
    const y0 = row * rowH;
    const cols = 4 + (row % 2);
    const colW = TEX_SIZE / cols;
    const offset = (row % 2) * (colW * 0.5) + (rand() - 0.5) * 6;

    for (let col = 0; col < cols; col++) {
      const x0 = (col * colW + offset + TEX_SIZE) % TEX_SIZE;
      const w = colW - gap - (rand() * 2);
      const h = rowH - gap - (rand() * 2);
      const radius = 7 + rand() * 4;

      // Subtle warm/cool sunlit Mediterranean limestone variation
      const warm = rand() > 0.35;
      const lum = 182 + rand() * 46;
      const cr = warm ? lum + 16 : lum - 6;
      const cg = warm ? lum + 6 : lum - 2;
      const cb = warm ? lum - 16 : lum + 5;
      const roughVal = 158 + rand() * 42;
      const bumpVal = 175 + rand() * 55;

      drawTiled(cCtx, (ox, oy) => {
        const bx = x0 + ox + gap * 0.5;
        const by = y0 + oy + gap * 0.5;
        if (bx + w < -8 || bx > TEX_SIZE + 8 || by + h < -8 || by > TEX_SIZE + 8) return;

        // Soft stone face gradient (sunlit top-left to shaded bottom-right)
        const grad = cCtx.createLinearGradient(bx, by, bx + w * 0.4, by + h);
        grad.addColorStop(0, rgb(cr + 18, cg + 15, cb + 10));
        grad.addColorStop(0.55, rgb(cr, cg, cb));
        grad.addColorStop(1, rgb(cr - 26, cg - 24, cb - 20));
        roundedRectPath(cCtx, bx, by, w, h, radius);
        cCtx.fillStyle = grad;
        cCtx.fill();

        // Crisp subtle top bevel catchlight
        cCtx.strokeStyle = rgb(cr + 30, cg + 28, cb + 20, 0.45);
        cCtx.lineWidth = 1.5;
        cCtx.stroke();
      });

      drawTiled(bCtx, (ox, oy) => {
        const bx = x0 + ox + gap * 0.5;
        const by = y0 + oy + gap * 0.5;
        if (bx + w < -8 || bx > TEX_SIZE + 8 || by + h < -8 || by > TEX_SIZE + 8) return;
        const bGrad = bCtx.createRadialGradient(bx + w * 0.48, by + h * 0.45, 2, bx + w * 0.5, by + h * 0.5, Math.max(w, h) * 0.72);
        bGrad.addColorStop(0, gray(bumpVal + 24));
        bGrad.addColorStop(0.75, gray(bumpVal - 10));
        bGrad.addColorStop(1, gray(92));
        roundedRectPath(bCtx, bx, by, w, h, radius);
        bCtx.fillStyle = bGrad;
        bCtx.fill();
      });

      drawTiled(rCtx, (ox, oy) => {
        const bx = x0 + ox + gap * 0.5;
        const by = y0 + oy + gap * 0.5;
        if (bx + w < -8 || bx > TEX_SIZE + 8 || by + h < -8 || by > TEX_SIZE + 8) return;
        roundedRectPath(rCtx, bx, by, w, h, radius);
        rCtx.fillStyle = gray(roughVal);
        rCtx.fill();
      });

      // Mossy crevice accents tucked into select mortar joints
      if (rand() < 0.38) {
        const mx = (x0 + w + gap * 0.5) % TEX_SIZE;
        const my = (y0 + h + gap * 0.5) % TEX_SIZE;
        const mr = 4 + rand() * 6;
        drawTiled(cCtx, (ox, oy) => {
          const px = mx + ox;
          const py = my + oy;
          if (px < -12 || px > TEX_SIZE + 12 || py < -12 || py > TEX_SIZE + 12) return;
          cCtx.fillStyle = rand() > 0.4 ? 'rgba(92,138,62,0.72)' : 'rgba(122,164,74,0.62)';
          cCtx.beginPath();
          cCtx.ellipse(px, py, mr, mr * 0.55, rand() * Math.PI, 0, Math.PI * 2);
          cCtx.fill();
        });
      }
    }
  }

  addFineGrain(cCtx, 1021, 900, 1, 3, 0.14, 0.12);
  addFineGrain(bCtx, 1022, 800, 1, 3, 0.18, 0.15);
}

function buildTerracottaBrick(cCtx: CanvasRenderingContext2D, bCtx: CanvasRenderingContext2D, rCtx: CanvasRenderingContext2D): void {
  const rand = mulberry32(2047);
  // Warm cream/ochre recessed mortar
  cCtx.fillStyle = '#d8c5a3';
  cCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
  bCtx.fillStyle = gray(46);
  bCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
  rCtx.fillStyle = gray(240);
  rCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);

  const rows = 8;
  const cols = 4;
  const rowH = TEX_SIZE / rows;
  const colW = TEX_SIZE / cols;
  const mortar = 4;

  for (let r = 0; r < rows; r++) {
    const offset = (r % 2) * (colW * 0.5);
    const y0 = r * rowH;
    for (let c = 0; c < cols; c++) {
      const x0 = (c * colW + offset) % TEX_SIZE;
      const w = colW - mortar;
      const h = rowH - mortar;

      const shift = (rand() - 0.5) * 34;
      const cr = 196 + shift;
      const cg = 88 + shift * 0.55 + (rand() - 0.5) * 14;
      const cb = 52 + shift * 0.35 + (rand() - 0.5) * 10;
      const bumpV = 196 + (rand() - 0.5) * 32;
      const roughV = 178 + (rand() - 0.5) * 30;

      drawTiled(cCtx, (ox, oy) => {
        const bx = x0 + ox + mortar * 0.5;
        const by = y0 + oy + mortar * 0.5;
        if (bx + w < -6 || bx > TEX_SIZE + 6 || by + h < -6 || by > TEX_SIZE + 6) return;

        const g = cCtx.createLinearGradient(bx, by, bx, by + h);
        g.addColorStop(0, rgb(cr + 22, cg + 16, cb + 10));
        g.addColorStop(0.25, rgb(cr + 4, cg + 2, cb));
        g.addColorStop(0.85, rgb(cr - 14, cg - 12, cb - 8));
        g.addColorStop(1, rgb(cr - 32, cg - 22, cb - 14));
        roundedRectPath(cCtx, bx, by, w, h, 3);
        cCtx.fillStyle = g;
        cCtx.fill();

        // Subtle kiln-baked edge wear along top lip
        cCtx.fillStyle = rgb(cr + 38, cg + 28, cb + 18, 0.32);
        cCtx.fillRect(bx + 2, by + 1, w - 4, 2);
      });

      drawTiled(bCtx, (ox, oy) => {
        const bx = x0 + ox + mortar * 0.5;
        const by = y0 + oy + mortar * 0.5;
        if (bx + w < -6 || bx > TEX_SIZE + 6 || by + h < -6 || by > TEX_SIZE + 6) return;
        roundedRectPath(bCtx, bx, by, w, h, 3);
        bCtx.fillStyle = gray(bumpV);
        bCtx.fill();
        bCtx.strokeStyle = gray(110);
        bCtx.lineWidth = 1.5;
        bCtx.stroke();
      });

      drawTiled(rCtx, (ox, oy) => {
        const bx = x0 + ox + mortar * 0.5;
        const by = y0 + oy + mortar * 0.5;
        if (bx + w < -6 || bx > TEX_SIZE + 6 || by + h < -6 || by > TEX_SIZE + 6) return;
        roundedRectPath(rCtx, bx, by, w, h, 3);
        rCtx.fillStyle = gray(roughV);
        rCtx.fill();
      });
    }
  }

  addFineGrain(cCtx, 2055, 1100, 1, 2.6, 0.17, 0.1);
  addFineGrain(bCtx, 2056, 1000, 1, 2.4, 0.22, 0.14);
}

function buildTimberPlanks(cCtx: CanvasRenderingContext2D, bCtx: CanvasRenderingContext2D, rCtx: CanvasRenderingContext2D): void {
  const rand = mulberry32(3089);
  cCtx.fillStyle = '#3a2414';
  cCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
  bCtx.fillStyle = gray(28);
  bCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
  rCtx.fillStyle = gray(225);
  rCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);

  const planks = 6;
  const plankH = TEX_SIZE / planks;

  for (let p = 0; p < planks; p++) {
    const y0 = p * plankH;
    const h = plankH - 3;
    const tone = (rand() - 0.5) * 28;
    const br = 158 + tone;
    const bg = 104 + tone * 0.72;
    const bb = 58 + tone * 0.45;
    const jointX = Math.floor(rand() * TEX_SIZE);

    // Base plank fill
    const g = cCtx.createLinearGradient(0, y0, 0, y0 + h);
    g.addColorStop(0, rgb(br + 14, bg + 10, bb + 6));
    g.addColorStop(0.5, rgb(br, bg, bb));
    g.addColorStop(1, rgb(br - 20, bg - 16, bb - 10));
    cCtx.fillStyle = g;
    cCtx.fillRect(0, y0 + 1.5, TEX_SIZE, h);

    bCtx.fillStyle = gray(185 + (rand() - 0.5) * 22);
    bCtx.fillRect(0, y0 + 1.5, TEX_SIZE, h);

    rCtx.fillStyle = gray(172 + (rand() - 0.5) * 24);
    rCtx.fillRect(0, y0 + 1.5, TEX_SIZE, h);

    // Periodic flowing wood grain fibers
    const phase = rand() * Math.PI * 2;
    const freq = 1 + Math.floor(rand() * 2);
    for (let s = 0; s < 14; s++) {
      const sy = y0 + 4 + (s / 14) * (h - 6);
      const dark = rand() > 0.35;
      cCtx.strokeStyle = dark ? rgb(br - 36, bg - 26, bb - 18, 0.38) : rgb(br + 26, bg + 18, bb + 10, 0.28);
      cCtx.lineWidth = 1 + rand() * 1.4;
      cCtx.beginPath();
      for (let x = 0; x <= TEX_SIZE; x += 8) {
        const wave = Math.sin((x / TEX_SIZE) * Math.PI * 2 * freq + phase + s * 0.6) * 2.2;
        if (x === 0) cCtx.moveTo(x, sy + wave);
        else cCtx.lineTo(x, sy + wave);
      }
      cCtx.stroke();

      bCtx.strokeStyle = dark ? gray(145, 0.45) : gray(215, 0.35);
      bCtx.lineWidth = 1;
      bCtx.stroke();
    }

    // Plank butt-joint seam + pair of wrought-iron nail heads
    cCtx.fillStyle = 'rgba(32,18,8,0.85)';
    cCtx.fillRect(jointX, y0 + 1, 2.5, h);
    bCtx.fillStyle = gray(32);
    bCtx.fillRect(jointX, y0 + 1, 2.5, h);

    for (const dx of [-8, 10]) {
      for (const ny of [y0 + h * 0.28, y0 + h * 0.72]) {
        const nx = (jointX + dx + TEX_SIZE) % TEX_SIZE;
        drawTiled(cCtx, (ox) => {
          const px = nx + ox;
          if (px < -6 || px > TEX_SIZE + 6) return;
          cCtx.fillStyle = 'rgba(20,14,10,0.65)';
          cCtx.beginPath();
          cCtx.arc(px + 1, ny + 1, 3.1, 0, Math.PI * 2);
          cCtx.fill();
          cCtx.fillStyle = '#475569';
          cCtx.beginPath();
          cCtx.arc(px, ny, 2.7, 0, Math.PI * 2);
          cCtx.fill();
          cCtx.fillStyle = '#94a3b8';
          cCtx.beginPath();
          cCtx.arc(px - 0.8, ny - 0.8, 1.0, 0, Math.PI * 2);
          cCtx.fill();
        });
        drawTiled(bCtx, (ox) => {
          const px = nx + ox;
          if (px < -6 || px > TEX_SIZE + 6) return;
          bCtx.fillStyle = gray(245);
          bCtx.beginPath();
          bCtx.arc(px, ny, 2.7, 0, Math.PI * 2);
          bCtx.fill();
        });
        drawTiled(rCtx, (ox) => {
          const px = nx + ox;
          if (px < -6 || px > TEX_SIZE + 6) return;
          rCtx.fillStyle = gray(85);
          rCtx.beginPath();
          rCtx.arc(px, ny, 2.7, 0, Math.PI * 2);
          rCtx.fill();
        });
      }
    }
  }
}

function buildBrassGearBlock(cCtx: CanvasRenderingContext2D, bCtx: CanvasRenderingContext2D, rCtx: CanvasRenderingContext2D): void {
  // Brushed ornate golden-brass plate background
  const bg = cCtx.createLinearGradient(0, 0, TEX_SIZE, TEX_SIZE);
  bg.addColorStop(0, '#facc15');
  bg.addColorStop(0.45, '#eab308');
  bg.addColorStop(1, '#b45309');
  cCtx.fillStyle = bg;
  cCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);

  bCtx.fillStyle = gray(145);
  bCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);

  rCtx.fillStyle = gray(95);
  rCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);

  // Outer raised chamfered brass frame
  cCtx.strokeStyle = '#fef08a';
  cCtx.lineWidth = 14;
  cCtx.strokeRect(7, 7, TEX_SIZE - 14, TEX_SIZE - 14);
  cCtx.strokeStyle = '#92400e';
  cCtx.lineWidth = 4;
  cCtx.strokeRect(16, 16, TEX_SIZE - 32, TEX_SIZE - 32);

  // Recessed warm amber-gold inner panel
  const innerGrad = cCtx.createRadialGradient(128, 118, 12, 128, 128, 115);
  innerGrad.addColorStop(0, '#fde047');
  innerGrad.addColorStop(0.65, '#d97706');
  innerGrad.addColorStop(1, '#92400e');
  roundedRectPath(cCtx, 22, 22, TEX_SIZE - 44, TEX_SIZE - 44, 14);
  cCtx.fillStyle = innerGrad;
  cCtx.fill();

  bCtx.strokeStyle = gray(235);
  bCtx.lineWidth = 14;
  bCtx.strokeRect(7, 7, TEX_SIZE - 14, TEX_SIZE - 14);
  roundedRectPath(bCtx, 22, 22, TEX_SIZE - 44, TEX_SIZE - 44, 14);
  bCtx.fillStyle = gray(110);
  bCtx.fill();

  rCtx.strokeStyle = gray(68);
  rCtx.lineWidth = 14;
  rCtx.strokeRect(7, 7, TEX_SIZE - 14, TEX_SIZE - 14);
  roundedRectPath(rCtx, 22, 22, TEX_SIZE - 44, TEX_SIZE - 44, 14);
  rCtx.fillStyle = gray(122);
  rCtx.fill();

  // Four corner rivets
  const corners: [number, number][] = [
    [34, 34],
    [TEX_SIZE - 34, 34],
    [34, TEX_SIZE - 34],
    [TEX_SIZE - 34, TEX_SIZE - 34]
  ];
  for (const [rx, ry] of corners) {
    cCtx.fillStyle = 'rgba(69,26,3,0.65)';
    cCtx.beginPath();
    cCtx.arc(rx + 2, ry + 3, 9, 0, Math.PI * 2);
    cCtx.fill();

    const rg = cCtx.createRadialGradient(rx - 3, ry - 3, 1, rx, ry, 9);
    rg.addColorStop(0, '#fffbeb');
    rg.addColorStop(0.5, '#f59e0b');
    rg.addColorStop(1, '#78350f');
    cCtx.fillStyle = rg;
    cCtx.beginPath();
    cCtx.arc(rx, ry, 8.5, 0, Math.PI * 2);
    cCtx.fill();

    bCtx.fillStyle = gray(250);
    bCtx.beginPath();
    bCtx.arc(rx, ry, 8.5, 0, Math.PI * 2);
    bCtx.fill();

    rCtx.fillStyle = gray(52);
    rCtx.beginPath();
    rCtx.arc(rx, ry, 8.5, 0, Math.PI * 2);
    rCtx.fill();
  }

  // Crisp central white-and-gold 8-tooth cogwheel + 4-point star emblem
  const cx = 128;
  const cy = 128;
  const drawGear = (ctx: CanvasRenderingContext2D, ox: number, oy: number, fill: string) => {
    ctx.save();
    ctx.translate(cx + ox, cy + oy);
    ctx.fillStyle = fill;
    // 8 teeth
    for (let i = 0; i < 8; i++) {
      ctx.save();
      ctx.rotate((i * Math.PI) / 4);
      roundedRectPath(ctx, -11, -68, 22, 22, 4);
      ctx.fill();
      ctx.restore();
    }
    ctx.beginPath();
    ctx.arc(0, 0, 52, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  drawGear(cCtx, 3, 4, 'rgba(69,26,3,0.55)');
  drawGear(cCtx, 0, 0, '#fffbeb');
  drawGear(bCtx, 0, 0, gray(242));
  drawGear(rCtx, 0, 0, gray(62));

  // Inner golden recessed ring inside cogwheel
  cCtx.fillStyle = '#d97706';
  cCtx.beginPath();
  cCtx.arc(cx, cy, 33, 0, Math.PI * 2);
  cCtx.fill();
  bCtx.fillStyle = gray(140);
  bCtx.beginPath();
  bCtx.arc(cx, cy, 33, 0, Math.PI * 2);
  bCtx.fill();

  // Radiant 4-point star inside cogwheel
  const drawStar = (ctx: CanvasRenderingContext2D, fill: string) => {
    ctx.fillStyle = fill;
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4 - Math.PI / 2;
      const rad = i % 2 === 0 ? 27 : 10;
      const px = cx + Math.cos(a) * rad;
      const py = cy + Math.sin(a) * rad;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
  };
  drawStar(cCtx, '#fef9c3');
  drawStar(bCtx, gray(255));
  drawStar(rCtx, gray(45));

  addFineGrain(cCtx, 4011, 500, 1, 2, 0.08, 0.08);
}

function buildRivetedConduit(cCtx: CanvasRenderingContext2D, bCtx: CanvasRenderingContext2D, rCtx: CanvasRenderingContext2D): void {
  const rand = mulberry32(5023);
  // Rich brushed industrial cobalt-teal painted metal
  const grad = cCtx.createLinearGradient(0, 0, 0, TEX_SIZE);
  grad.addColorStop(0, '#1e5f8c');
  grad.addColorStop(0.5, '#1b4f78');
  grad.addColorStop(1, '#1e5f8c');
  cCtx.fillStyle = grad;
  cCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);

  bCtx.fillStyle = gray(138);
  bCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
  rCtx.fillStyle = gray(118);
  rCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);

  // Horizontal brushed metallic streaks
  for (let i = 0; i < 180; i++) {
    const y = rand() * TEX_SIZE;
    const isBright = rand() > 0.5;
    cCtx.fillStyle = isBright ? 'rgba(186,230,253,0.08)' : 'rgba(8,24,44,0.12)';
    cCtx.fillRect(0, y, TEX_SIZE, 1 + rand() * 1.5);
    bCtx.fillStyle = isBright ? gray(152, 0.25) : gray(122, 0.25);
    bCtx.fillRect(0, y, TEX_SIZE, 1.2);
  }

  // Brass horizontal & vertical riveted seam bands
  const drawBrassBandH = (y: number, h: number) => {
    const bg = cCtx.createLinearGradient(0, y, 0, y + h);
    bg.addColorStop(0, '#fde68a');
    bg.addColorStop(0.4, '#d97706');
    bg.addColorStop(1, '#78350f');
    cCtx.fillStyle = bg;
    cCtx.fillRect(0, y, TEX_SIZE, h);
    cCtx.fillStyle = 'rgba(10,18,28,0.55)';
    cCtx.fillRect(0, y + h, TEX_SIZE, 2.5);

    bCtx.fillStyle = gray(205);
    bCtx.fillRect(0, y, TEX_SIZE, h);
    bCtx.fillStyle = gray(70);
    bCtx.fillRect(0, y + h, TEX_SIZE, 2.5);

    rCtx.fillStyle = gray(68);
    rCtx.fillRect(0, y, TEX_SIZE, h);
  };

  drawBrassBandH(10, 18);
  drawBrassBandH(134, 18);

  // Vertical plate seam with patina
  cCtx.fillStyle = 'rgba(10,20,34,0.65)';
  cCtx.fillRect(126, 0, 3, TEX_SIZE);
  cCtx.fillStyle = 'rgba(147,197,253,0.22)';
  cCtx.fillRect(129, 0, 2, TEX_SIZE);
  bCtx.fillStyle = gray(62);
  bCtx.fillRect(126, 0, 3, TEX_SIZE);

  // Embossed rivets along brass bands and beside vertical seam
  const drawRivet = (x: number, y: number, radius: number, brass: boolean) => {
    cCtx.fillStyle = 'rgba(8,14,24,0.65)';
    cCtx.beginPath();
    cCtx.arc(x + 1.5, y + 2, radius, 0, Math.PI * 2);
    cCtx.fill();

    const rg = cCtx.createRadialGradient(x - radius * 0.35, y - radius * 0.35, 0.5, x, y, radius);
    if (brass) {
      rg.addColorStop(0, '#fffbeb');
      rg.addColorStop(0.55, '#f59e0b');
      rg.addColorStop(1, '#78350f');
    } else {
      rg.addColorStop(0, '#bae6fd');
      rg.addColorStop(0.55, '#38bdf8');
      rg.addColorStop(1, '#0c4a6e');
    }
    cCtx.fillStyle = rg;
    cCtx.beginPath();
    cCtx.arc(x, y, radius, 0, Math.PI * 2);
    cCtx.fill();

    bCtx.fillStyle = gray(252);
    bCtx.beginPath();
    bCtx.arc(x, y, radius, 0, Math.PI * 2);
    bCtx.fill();

    rCtx.fillStyle = gray(54);
    rCtx.beginPath();
    rCtx.arc(x, y, radius, 0, Math.PI * 2);
    rCtx.fill();
  };

  for (let x = 16; x < TEX_SIZE; x += 32) {
    drawRivet(x, 19, 4.2, true);
    drawRivet(x, 143, 4.2, true);
  }
  for (let y = 46; y < TEX_SIZE; y += 36) {
    if (Math.abs(y - 143) < 16) continue;
    drawRivet(116, y, 3.6, false);
    drawRivet(140, y, 3.6, false);
  }
}

function buildStoneAshlar(cCtx: CanvasRenderingContext2D, bCtx: CanvasRenderingContext2D, rCtx: CanvasRenderingContext2D): void {
  const rand = mulberry32(6101);
  // Neutral high-key tintable dungeon ashlar stone (tints faithfully via material.color!)
  cCtx.fillStyle = '#5c5e63';
  cCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
  bCtx.fillStyle = gray(34);
  bCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
  rCtx.fillStyle = gray(240);
  rCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);

  const rows = 6;
  const rowH = TEX_SIZE / rows;
  const mortar = 4;

  for (let r = 0; r < rows; r++) {
    const y0 = r * rowH;
    const cols = 3 + (r % 2);
    const colW = TEX_SIZE / cols;
    const offset = (r % 2) * (colW * 0.48);

    for (let c = 0; c < cols; c++) {
      const x0 = (c * colW + offset) % TEX_SIZE;
      const w = colW - mortar;
      const h = rowH - mortar;
      const base = 204 + (rand() - 0.5) * 38;
      const warmTint = (rand() - 0.5) * 10;
      const roughV = 186 + (rand() - 0.5) * 34;
      const bumpV = 192 + (rand() - 0.5) * 36;

      drawTiled(cCtx, (ox, oy) => {
        const bx = x0 + ox + mortar * 0.5;
        const by = y0 + oy + mortar * 0.5;
        if (bx + w < -6 || bx > TEX_SIZE + 6 || by + h < -6 || by > TEX_SIZE + 6) return;

        const g = cCtx.createLinearGradient(bx, by, bx, by + h);
        g.addColorStop(0, rgb(base + 18 + warmTint, base + 17, base + 14 - warmTint));
        g.addColorStop(0.5, rgb(base + warmTint, base, base - warmTint));
        g.addColorStop(1, rgb(base - 24 + warmTint, base - 25, base - 24 - warmTint));
        roundedRectPath(cCtx, bx, by, w, h, 3);
        cCtx.fillStyle = g;
        cCtx.fill();

        // Subtle diagonal hand-chisel marks
        cCtx.strokeStyle = 'rgba(255,255,255,0.12)';
        cCtx.lineWidth = 1;
        for (let k = 0; k < 4; k++) {
          const sx = bx + 8 + ((k * 17 + r * 9) % Math.max(8, w - 16));
          const sy = by + 6 + ((k * 11) % Math.max(6, h - 14));
          cCtx.beginPath();
          cCtx.moveTo(sx, sy);
          cCtx.lineTo(sx + 7, sy + 5);
          cCtx.stroke();
        }
      });

      drawTiled(bCtx, (ox, oy) => {
        const bx = x0 + ox + mortar * 0.5;
        const by = y0 + oy + mortar * 0.5;
        if (bx + w < -6 || bx > TEX_SIZE + 6 || by + h < -6 || by > TEX_SIZE + 6) return;
        roundedRectPath(bCtx, bx, by, w, h, 3);
        bCtx.fillStyle = gray(bumpV);
        bCtx.fill();
        bCtx.strokeStyle = gray(95);
        bCtx.lineWidth = 2;
        bCtx.stroke();
      });

      drawTiled(rCtx, (ox, oy) => {
        const bx = x0 + ox + mortar * 0.5;
        const by = y0 + oy + mortar * 0.5;
        if (bx + w < -6 || bx > TEX_SIZE + 6 || by + h < -6 || by > TEX_SIZE + 6) return;
        roundedRectPath(rCtx, bx, by, w, h, 3);
        rCtx.fillStyle = gray(roughV);
        rCtx.fill();
      });
    }
  }

  addFineGrain(cCtx, 6109, 1000, 1, 2.5, 0.14, 0.12);
  addFineGrain(bCtx, 6110, 950, 1, 2.5, 0.2, 0.16);
}

function buildDungeonFlagstone(cCtx: CanvasRenderingContext2D, bCtx: CanvasRenderingContext2D, rCtx: CanvasRenderingContext2D): void {
  const rand = mulberry32(7129);
  // Neutral tintable floor flagstones
  cCtx.fillStyle = '#52555c';
  cCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
  bCtx.fillStyle = gray(28);
  bCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
  rCtx.fillStyle = gray(242);
  rCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);

  const grid = 4;
  const cell = TEX_SIZE / grid;
  const seam = 5;

  for (let r = 0; r < grid; r++) {
    const offset = (r % 2) * (cell * 0.5);
    for (let c = 0; c < grid; c++) {
      const x0 = (c * cell + offset) % TEX_SIZE;
      const y0 = r * cell;
      const w = cell - seam;
      const h = cell - seam;
      const base = 202 + (rand() - 0.5) * 34;
      const bumpV = 200 + (rand() - 0.5) * 30;
      const roughV = 154 + (rand() - 0.5) * 36;

      drawTiled(cCtx, (ox, oy) => {
        const bx = x0 + ox + seam * 0.5;
        const by = y0 + oy + seam * 0.5;
        if (bx + w < -6 || bx > TEX_SIZE + 6 || by + h < -6 || by > TEX_SIZE + 6) return;

        // Bevelled stone tile
        const g = cCtx.createRadialGradient(bx + w * 0.48, by + h * 0.46, 4, bx + w * 0.5, by + h * 0.5, w * 0.72);
        g.addColorStop(0, rgb(base + 18, base + 18, base + 16));
        g.addColorStop(0.72, rgb(base, base, base - 2));
        g.addColorStop(1, rgb(base - 32, base - 32, base - 30));
        roundedRectPath(cCtx, bx, by, w, h, 6);
        cCtx.fillStyle = g;
        cCtx.fill();

        cCtx.strokeStyle = 'rgba(255,255,255,0.2)';
        cCtx.lineWidth = 1.2;
        cCtx.stroke();

        // Occasional hairline crack
        if (rand() < 0.35) {
          cCtx.strokeStyle = 'rgba(38,40,46,0.55)';
          cCtx.lineWidth = 1.1;
          cCtx.beginPath();
          cCtx.moveTo(bx + w * 0.2, by + h * 0.15);
          cCtx.lineTo(bx + w * 0.48, by + h * 0.52);
          cCtx.lineTo(bx + w * 0.74, by + h * 0.65);
          cCtx.stroke();
        }
      });

      drawTiled(bCtx, (ox, oy) => {
        const bx = x0 + ox + seam * 0.5;
        const by = y0 + oy + seam * 0.5;
        if (bx + w < -6 || bx > TEX_SIZE + 6 || by + h < -6 || by > TEX_SIZE + 6) return;
        roundedRectPath(bCtx, bx, by, w, h, 6);
        bCtx.fillStyle = gray(bumpV);
        bCtx.fill();
        bCtx.strokeStyle = gray(82);
        bCtx.lineWidth = 2.5;
        bCtx.stroke();
      });

      drawTiled(rCtx, (ox, oy) => {
        const bx = x0 + ox + seam * 0.5;
        const by = y0 + oy + seam * 0.5;
        if (bx + w < -6 || bx > TEX_SIZE + 6 || by + h < -6 || by > TEX_SIZE + 6) return;
        const rg = rCtx.createRadialGradient(bx + w * 0.5, by + h * 0.5, 3, bx + w * 0.5, by + h * 0.5, w * 0.7);
        rg.addColorStop(0, gray(roughV - 24));
        rg.addColorStop(1, gray(roughV + 34));
        roundedRectPath(rCtx, bx, by, w, h, 6);
        rCtx.fillStyle = rg;
        rCtx.fill();
      });
    }
  }

  addFineGrain(cCtx, 7133, 900, 1, 2.5, 0.14, 0.1);
  addFineGrain(bCtx, 7134, 900, 1, 2.5, 0.18, 0.14);
}

function buildScifiDeck(cCtx: CanvasRenderingContext2D, bCtx: CanvasRenderingContext2D, rCtx: CanvasRenderingContext2D): void {
  const rand = mulberry32(8219);
  // Neutral high-key brushed metallic deck (tints cleanly for both dark Cyberpunk & bright Space Station!)
  cCtx.fillStyle = '#d4dae4';
  cCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
  bCtx.fillStyle = gray(165);
  bCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
  rCtx.fillStyle = gray(86);
  rCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);

  // Subtle brushed alloy lines
  for (let i = 0; i < 160; i++) {
    const y = rand() * TEX_SIZE;
    cCtx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.12)' : 'rgba(20,30,45,0.08)';
    cCtx.fillRect(0, y, TEX_SIZE, 1.2);
  }

  // Recessed tech channels forming modular 2x2 deck plates
  const channels = [0, 128];
  for (const pos of channels) {
    cCtx.fillStyle = '#525b6b';
    cCtx.fillRect(0, pos - 4, TEX_SIZE, 8);
    cCtx.fillRect(pos - 4, 0, 8, TEX_SIZE);
    cCtx.fillStyle = '#ffffff';
    cCtx.fillRect(0, pos + 4, TEX_SIZE, 1.5);
    cCtx.fillRect(pos + 4, 0, 1.5, TEX_SIZE);

    bCtx.fillStyle = gray(38);
    bCtx.fillRect(0, pos - 4, TEX_SIZE, 8);
    bCtx.fillRect(pos - 4, 0, 8, TEX_SIZE);

    rCtx.fillStyle = gray(195);
    rCtx.fillRect(0, pos - 4, TEX_SIZE, 8);
    rCtx.fillRect(pos - 4, 0, 8, TEX_SIZE);
  }

  // Subtle diagonal caution hazard stripe band along upper channel lip
  cCtx.save();
  cCtx.beginPath();
  cCtx.rect(0, 8, TEX_SIZE, 10);
  cCtx.clip();
  cCtx.fillStyle = '#eab308';
  cCtx.fillRect(0, 8, TEX_SIZE, 10);
  cCtx.fillStyle = '#334155';
  for (let x = -16; x < TEX_SIZE + 32; x += 24) {
    cCtx.beginPath();
    cCtx.moveTo(x, 8);
    cCtx.lineTo(x + 12, 8);
    cCtx.lineTo(x + 4, 18);
    cCtx.lineTo(x - 8, 18);
    cCtx.closePath();
    cCtx.fill();
  }
  cCtx.restore();

  // Hex micro-grip tread dots in panel centers
  for (let py = 0; py < 2; py++) {
    for (let px = 0; px < 2; px++) {
      const bx = px * 128 + 22;
      const by = py * 128 + 26;
      // Recessed tread inset
      cCtx.fillStyle = 'rgba(30,41,59,0.14)';
      roundedRectPath(cCtx, bx, by, 84, 78, 8);
      cCtx.fill();
      bCtx.fillStyle = gray(132);
      roundedRectPath(bCtx, bx, by, 84, 78, 8);
      bCtx.fill();
      rCtx.fillStyle = gray(145);
      roundedRectPath(rCtx, bx, by, 84, 78, 8);
      rCtx.fill();

      for (let gy = by + 10; gy < by + 70; gy += 12) {
        const xOff = ((gy - by) / 12) % 2 === 0 ? 0 : 7;
        for (let gx = bx + 10 + xOff; gx < bx + 76; gx += 14) {
          cCtx.fillStyle = 'rgba(255,255,255,0.32)';
          cCtx.fillRect(gx - 2, gy - 1.5, 4, 3);
          bCtx.fillStyle = gray(225);
          bCtx.fillRect(gx - 2, gy - 1.5, 4, 3);
        }
      }

      // Corner fasteners
      for (const [fx, fy] of [
        [px * 128 + 14, py * 128 + 14],
        [px * 128 + 114, py * 128 + 14],
        [px * 128 + 14, py * 128 + 114],
        [px * 128 + 114, py * 128 + 114]
      ]) {
        cCtx.fillStyle = '#475569';
        cCtx.beginPath();
        cCtx.arc(fx, fy, 3.2, 0, Math.PI * 2);
        cCtx.fill();
        bCtx.fillStyle = gray(70);
        bCtx.beginPath();
        bCtx.arc(fx, fy, 3.2, 0, Math.PI * 2);
        bCtx.fill();
      }
    }
  }
}

function buildVolcanicBasalt(cCtx: CanvasRenderingContext2D, bCtx: CanvasRenderingContext2D, rCtx: CanvasRenderingContext2D): void {
  const rand = mulberry32(9311);
  // Glowing molten amber/ember fissure base under fractured obsidian plates
  const emberGrad = cCtx.createLinearGradient(0, 0, TEX_SIZE, TEX_SIZE);
  emberGrad.addColorStop(0, '#f97316');
  emberGrad.addColorStop(0.5, '#ea580c');
  emberGrad.addColorStop(1, '#fb923c');
  cCtx.fillStyle = emberGrad;
  cCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);

  bCtx.fillStyle = gray(18);
  bCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
  rCtx.fillStyle = gray(230);
  rCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);

  // Tileable Voronoi-like jagged dark basalt plates leaving glowing ember veins in cracks
  const pts: { x: number; y: number; shade: number; rough: number }[] = [];
  const grid = 4;
  const step = TEX_SIZE / grid;
  for (let gy = 0; gy < grid; gy++) {
    for (let gx = 0; gx < grid; gx++) {
      pts.push({
        x: gx * step + step * (0.2 + rand() * 0.6),
        y: gy * step + step * (0.2 + rand() * 0.6),
        shade: 34 + rand() * 28,
        rough: 95 + rand() * 55
      });
    }
  }

  for (const pt of pts) {
    const sides = 6 + Math.floor(rand() * 3);
    const baseR = step * 0.56;
    const verts: [number, number][] = [];
    for (let i = 0; i < sides; i++) {
      const a = (i / sides) * Math.PI * 2 + (rand() - 0.5) * 0.25;
      const rad = baseR * (0.76 + rand() * 0.28);
      verts.push([pt.x + Math.cos(a) * rad, pt.y + Math.sin(a) * rad]);
    }

    drawTiled(cCtx, (ox, oy) => {
      cCtx.beginPath();
      verts.forEach(([vx, vy], idx) => {
        if (idx === 0) cCtx.moveTo(vx + ox, vy + oy);
        else cCtx.lineTo(vx + ox, vy + oy);
      });
      cCtx.closePath();

      // Scorched amber outer halo on crack lip
      cCtx.strokeStyle = 'rgba(180,55,12,0.65)';
      cCtx.lineWidth = 4;
      cCtx.stroke();

      const pg = cCtx.createLinearGradient(pt.x + ox - baseR, pt.y + oy - baseR, pt.x + ox + baseR, pt.y + oy + baseR);
      pg.addColorStop(0, rgb(pt.shade + 24, pt.shade + 18, pt.shade + 18));
      pg.addColorStop(0.55, rgb(pt.shade + 6, pt.shade + 3, pt.shade + 5));
      pg.addColorStop(1, rgb(pt.shade - 12, pt.shade - 12, pt.shade - 10));
      cCtx.fillStyle = pg;
      cCtx.fill();
    });

    drawTiled(bCtx, (ox, oy) => {
      bCtx.beginPath();
      verts.forEach(([vx, vy], idx) => {
        if (idx === 0) bCtx.moveTo(vx + ox, vy + oy);
        else bCtx.lineTo(vx + ox, vy + oy);
      });
      bCtx.closePath();
      bCtx.fillStyle = gray(175 + (pt.shade - 34) * 2.1);
      bCtx.fill();
    });

    drawTiled(rCtx, (ox, oy) => {
      rCtx.beginPath();
      verts.forEach(([vx, vy], idx) => {
        if (idx === 0) rCtx.moveTo(vx + ox, vy + oy);
        else rCtx.lineTo(vx + ox, vy + oy);
      });
      rCtx.closePath();
      rCtx.fillStyle = gray(pt.rough);
      rCtx.fill();
    });
  }

  addFineGrain(cCtx, 9317, 700, 1, 2.5, 0.25, 0.08);
  addFineGrain(bCtx, 9318, 900, 1, 2.5, 0.25, 0.18);
}

function buildMeadowGrass(cCtx: CanvasRenderingContext2D, bCtx: CanvasRenderingContext2D, rCtx: CanvasRenderingContext2D): void {
  const rand = mulberry32(10477);
  // Deep lush meadow turf underlayer
  cCtx.fillStyle = '#2d7a36';
  cCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
  bCtx.fillStyle = gray(92);
  bCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
  rCtx.fillStyle = gray(212);
  rCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);

  // Soft sunlit turf mottling patches
  for (let i = 0; i < 65; i++) {
    const x = rand() * TEX_SIZE;
    const y = rand() * TEX_SIZE;
    const rad = 14 + rand() * 28;
    const warm = rand() > 0.45;
    drawTiled(cCtx, (ox, oy) => {
      const px = x + ox;
      const py = y + oy;
      if (px < -rad || px > TEX_SIZE + rad || py < -rad || py > TEX_SIZE + rad) return;
      cCtx.fillStyle = warm ? 'rgba(132,204,22,0.22)' : 'rgba(21,128,61,0.24)';
      cCtx.beginPath();
      cCtx.arc(px, py, rad, 0, Math.PI * 2);
      cCtx.fill();
    });
  }

  // Woven layered grass blades
  for (let i = 0; i < 680; i++) {
    const x = rand() * TEX_SIZE;
    const y = rand() * TEX_SIZE;
    const len = 6 + rand() * 11;
    const angle = -Math.PI * 0.5 + (rand() - 0.5) * 1.25;
    const dx = Math.cos(angle) * len;
    const dy = Math.sin(angle) * len;
    const pick = rand();
    const color =
      pick < 0.3
        ? '#166534'
        : pick < 0.65
          ? '#22c55e'
          : pick < 0.88
            ? '#65a30d'
            : '#a3e635';

    drawTiled(cCtx, (ox, oy) => {
      const px = x + ox;
      const py = y + oy;
      if (px < -14 || px > TEX_SIZE + 14 || py < -14 || py > TEX_SIZE + 14) return;
      cCtx.strokeStyle = color;
      cCtx.lineWidth = 1.6;
      cCtx.beginPath();
      cCtx.moveTo(px, py);
      cCtx.lineTo(px + dx, py + dy);
      cCtx.stroke();
    });

    drawTiled(bCtx, (ox, oy) => {
      const px = x + ox;
      const py = y + oy;
      if (px < -14 || px > TEX_SIZE + 14 || py < -14 || py > TEX_SIZE + 14) return;
      bCtx.strokeStyle = gray(pick > 0.6 ? 215 : 155);
      bCtx.lineWidth = 1.6;
      bCtx.beginPath();
      bCtx.moveTo(px, py);
      bCtx.lineTo(px + dx, py + dy);
      bCtx.stroke();
    });
  }

  // Tiny sunlit clover & wildflower speckles
  for (let i = 0; i < 42; i++) {
    const x = rand() * TEX_SIZE;
    const y = rand() * TEX_SIZE;
    const col = rand() > 0.45 ? '#fef9c3' : rand() > 0.5 ? '#ffffff' : '#fde047';
    drawTiled(cCtx, (ox, oy) => {
      const px = x + ox;
      const py = y + oy;
      if (px < -4 || px > TEX_SIZE + 4 || py < -4 || py > TEX_SIZE + 4) return;
      cCtx.fillStyle = col;
      cCtx.beginPath();
      cCtx.arc(px, py, 1.7, 0, Math.PI * 2);
      cCtx.fill();
    });
  }
}

function buildWaterRipple(cCtx: CanvasRenderingContext2D, bCtx: CanvasRenderingContext2D, rCtx: CanvasRenderingContext2D): void {
  const rand = mulberry32(11593);
  const grad = cCtx.createLinearGradient(0, 0, 0, TEX_SIZE);
  grad.addColorStop(0, '#0ea5e9');
  grad.addColorStop(0.5, '#06b6d4');
  grad.addColorStop(1, '#0ea5e9');
  cCtx.fillStyle = grad;
  cCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);

  bCtx.fillStyle = gray(128);
  bCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
  rCtx.fillStyle = gray(48);
  rCtx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);

  for (let i = 0; i < 60; i++) {
    const y = rand() * TEX_SIZE;
    const amp = 2 + rand() * 3.5;
    const freq = 1 + Math.floor(rand() * 3);
    const phase = rand() * Math.PI * 2;
    const light = rand() > 0.4;

    cCtx.strokeStyle = light ? 'rgba(186,230,253,0.34)' : 'rgba(3,105,161,0.28)';
    cCtx.lineWidth = 2 + rand() * 2.5;
    cCtx.beginPath();
    for (let x = 0; x <= TEX_SIZE; x += 8) {
      const wy = y + Math.sin((x / TEX_SIZE) * Math.PI * 2 * freq + phase) * amp;
      if (x === 0) cCtx.moveTo(x, wy);
      else cCtx.lineTo(x, wy);
    }
    cCtx.stroke();

    bCtx.strokeStyle = light ? gray(210, 0.45) : gray(72, 0.45);
    bCtx.lineWidth = 2.5;
    bCtx.stroke();
  }
}

function getOrCreateBaseCanvases(kind: ProceduralTextureKind | 'waterRipple'): BaseCanvasTriple | null {
  const existing = baseCanvasCache.get(kind);
  if (existing) return existing;

  const cPair = makeCanvas();
  const bPair = makeCanvas();
  const rPair = makeCanvas();
  if (!cPair || !bPair || !rPair) return null;

  const [color, cCtx] = cPair;
  const [bump, bCtx] = bPair;
  const [roughness, rCtx] = rPair;

  switch (kind) {
    case 'cobblestone':
      buildCobblestone(cCtx, bCtx, rCtx);
      break;
    case 'terracottaBrick':
      buildTerracottaBrick(cCtx, bCtx, rCtx);
      break;
    case 'timberPlanks':
      buildTimberPlanks(cCtx, bCtx, rCtx);
      break;
    case 'brassGearBlock':
      buildBrassGearBlock(cCtx, bCtx, rCtx);
      break;
    case 'rivetedConduit':
      buildRivetedConduit(cCtx, bCtx, rCtx);
      break;
    case 'stoneAshlar':
      buildStoneAshlar(cCtx, bCtx, rCtx);
      break;
    case 'dungeonFlagstone':
      buildDungeonFlagstone(cCtx, bCtx, rCtx);
      break;
    case 'scifiDeck':
      buildScifiDeck(cCtx, bCtx, rCtx);
      break;
    case 'volcanicBasalt':
      buildVolcanicBasalt(cCtx, bCtx, rCtx);
      break;
    case 'meadowGrass':
      buildMeadowGrass(cCtx, bCtx, rCtx);
      break;
    case 'waterRipple':
      buildWaterRipple(cCtx, bCtx, rCtx);
      break;
  }

  const normalPair = makeCanvas();
  const aoPair = makeCanvas();
  const normal = normalPair ? normalPair[0] : bump;
  const ao = aoPair ? aoPair[0] : roughness;

  if (normalPair && aoPair) {
    const srcImg = bCtx.getImageData(0, 0, TEX_SIZE, TEX_SIZE);
    const src = srcImg.data;
    const hMap = new Float32Array(TEX_SIZE * TEX_SIZE);
    for (let i = 0; i < TEX_SIZE * TEX_SIZE; i++) {
      hMap[i] = src[i * 4] / 255;
    }

    const mask = TEX_SIZE - 1;
    const sampleH = (x: number, y: number) => hMap[((y & mask) << 8) | (x & mask)];

    const nImg = normalPair[1].createImageData(TEX_SIZE, TEX_SIZE);
    const aImg = aoPair[1].createImageData(TEX_SIZE, TEX_SIZE);
    const nData = nImg.data;
    const aData = aImg.data;
    const normalStrength = kind === 'waterRipple' ? 2.4 : kind === 'meadowGrass' ? 2.0 : 3.6;

    for (let y = 0; y < TEX_SIZE; y++) {
      for (let x = 0; x < TEX_SIZE; x++) {
        // 3x3 Sobel gradient with seamless periodic wrap
        const tl = sampleH(x - 1, y - 1);
        const tc = sampleH(x, y - 1);
        const tr = sampleH(x + 1, y - 1);
        const ml = sampleH(x - 1, y);
        const mc = sampleH(x, y);
        const mr = sampleH(x + 1, y);
        const bl = sampleH(x - 1, y + 1);
        const bc = sampleH(x, y + 1);
        const br = sampleH(x + 1, y + 1);

        const dX = (tr + 2 * mr + br - (tl + 2 * ml + bl)) * normalStrength;
        const dY = (bl + 2 * bc + br - (tl + 2 * tc + tr)) * normalStrength;
        // OpenGL tangent-space convention (+X right, +Y up -> -dY for canvas top-down Y)
        let nx = -dX;
        let ny = dY;
        let nz = 1.0;
        const invLen = 1 / Math.hypot(nx, ny, nz);
        nx *= invLen;
        ny *= invLen;
        nz *= invLen;

        const idx4 = ((y << 8) | x) * 4;
        nData[idx4] = clampByte((nx * 0.5 + 0.5) * 255);
        nData[idx4 + 1] = clampByte((ny * 0.5 + 0.5) * 255);
        nData[idx4 + 2] = clampByte((nz * 0.5 + 0.5) * 255);
        nData[idx4 + 3] = 255;

        // Multi-scale cavity & mortar Ambient Occlusion (local + wider 3px/6px neighborhood horizon)
        const nearAvg = (tl + tc + tr + ml + mr + bl + bc + br) * 0.125;
        const wideAvg =
          (sampleH(x - 4, y) +
            sampleH(x + 4, y) +
            sampleH(x, y - 4) +
            sampleH(x, y + 4) +
            sampleH(x - 3, y - 3) +
            sampleH(x + 3, y - 3) +
            sampleH(x - 3, y + 3) +
            sampleH(x + 3, y + 3)) *
          0.125;
        const microCavity = Math.max(0, nearAvg - mc);
        const macroCavity = Math.max(0, wideAvg - mc);
        const lowMortar = Math.max(0, 0.52 - mc);
        const occ = Math.min(0.82, microCavity * 2.35 + macroCavity * 1.65 + lowMortar * 0.92);
        const aoByte = clampByte((1 - occ) * 255);
        aData[idx4] = aoByte;
        aData[idx4 + 1] = aoByte;
        aData[idx4 + 2] = aoByte;
        aData[idx4 + 3] = 255;
      }
    }

    normalPair[1].putImageData(nImg, 0, 0);
    aoPair[1].putImageData(aImg, 0, 0);
  }

  const triple: BaseCanvasTriple = { color, bump, normal, roughness, ao };
  baseCanvasCache.set(kind, triple);
  return triple;
}

function wrapCanvasTexture(
  canvas: HTMLCanvasElement,
  repeatX: number,
  repeatY: number,
  isColor: boolean
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 8;
  tex.channel = 0;
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function getCachedPBRInternal(
  kind: ProceduralTextureKind | 'waterRipple',
  repeatX = 1,
  repeatY = 1
): PBRTextureSet {
  const rx = Math.max(0.25, Math.round(repeatX * 4) / 4);
  const ry = Math.max(0.25, Math.round(repeatY * 4) / 4);
  const key = `${kind}:${rx.toFixed(2)}:${ry.toFixed(2)}`;
  const cached = pbrSetCache.get(key);
  if (cached) return cached;

  const base = getOrCreateBaseCanvases(kind);
  if (!base) {
    return { colorMap: null, bumpMap: null, normalMap: null, roughnessMap: null, aoMap: null };
  }

  const set: PBRTextureSet = {
    colorMap: wrapCanvasTexture(base.color, rx, ry, true),
    bumpMap: wrapCanvasTexture(base.bump, rx, ry, false),
    normalMap: wrapCanvasTexture(base.normal, rx, ry, false),
    roughnessMap: wrapCanvasTexture(base.roughness, rx, ry, false),
    aoMap: wrapCanvasTexture(base.ao, rx, ry, false)
  };
  pbrSetCache.set(key, set);
  return set;
}

/**
 * Generates or retrieves cached seamless 256x256 procedural PBR CanvasTexture maps
 * (colorMap in SRGBColorSpace + bumpMap + roughnessMap) with RepeatWrapping & anisotropy 8.
 * Returns null maps gracefully in headless SSR/Node environments where `document` is undefined.
 */
export function getProceduralPBR(
  kind: ProceduralTextureKind,
  repeatX = 1,
  repeatY = 1
): PBRTextureSet {
  return getCachedPBRInternal(kind, repeatX, repeatY);
}

/**
 * Retrieves cached seamless shimmering turquoise water maps for animated canal/river planes.
 */
export function getWaterRipplePBR(repeatX = 12, repeatY = 6): PBRTextureSet {
  return getCachedPBRInternal('waterRipple', repeatX, repeatY);
}

/**
 * Creates a cached sunlit Mediterranean sky backdrop CanvasTexture (cerulean zenith to
 * golden-apricot horizon with soft distant clouds & radiant sun disc).
 */
export function createSkyBackdropTexture(): THREE.CanvasTexture | null {
  if (skyBackdropCache !== undefined) return skyBackdropCache;
  const pair = makeCanvas(512, 256);
  if (!pair) {
    skyBackdropCache = null;
    return null;
  }
  const [canvas, ctx] = pair;

  // Warm Mediterranean cerulean-to-golden-horizon gradient
  const skyGrad = ctx.createLinearGradient(0, 0, 0, 256);
  skyGrad.addColorStop(0.0, '#1d75c9');
  skyGrad.addColorStop(0.32, '#38a3eb');
  skyGrad.addColorStop(0.62, '#7dd3fc');
  skyGrad.addColorStop(0.84, '#fde68a');
  skyGrad.addColorStop(1.0, '#fed7aa');
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, 512, 256);

  // Soft golden sun glow & crisp sun disc
  const sunX = 368;
  const sunY = 74;
  const halo = ctx.createRadialGradient(sunX, sunY, 8, sunX, sunY, 130);
  halo.addColorStop(0, 'rgba(255,253,235,0.95)');
  halo.addColorStop(0.18, 'rgba(254,240,138,0.68)');
  halo.addColorStop(0.45, 'rgba(253,224,71,0.22)');
  halo.addColorStop(1, 'rgba(253,224,71,0.0)');
  ctx.fillStyle = halo;
  ctx.fillRect(sunX - 140, 0, 280, 220);

  // Distant sunlit horizon cloud banks
  const rand = mulberry32(4242);
  for (let i = 0; i < 16; i++) {
    const cx = rand() * 512;
    const cy = 112 + rand() * 68;
    const w = 36 + rand() * 64;
    const h = 11 + rand() * 14;
    const cg = ctx.createLinearGradient(cx, cy - h, cx, cy + h);
    cg.addColorStop(0, 'rgba(255,252,240,0.72)');
    cg.addColorStop(1, 'rgba(224,242,254,0.18)');
    ctx.fillStyle = cg;
    ctx.beginPath();
    ctx.ellipse(cx, cy, w, h, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(cx - w * 0.42, cy + 3, w * 0.55, h * 0.72, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(cx + w * 0.45, cy + 4, w * 0.5, h * 0.68, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  skyBackdropCache = tex;
  return tex;
}

/**
 * Applies a procedural PBRTextureSet to a Three.js Standard or Toon material cleanly.
 */
export function applyPBRToMaterial(
  mat: THREE.Material,
  texSet: PBRTextureSet,
  bumpScale = 0.045,
  aoIntensity = 0.88
): THREE.Material {
  if (mat instanceof THREE.MeshStandardMaterial) {
    if (texSet.colorMap) mat.map = texSet.colorMap;
    if (texSet.normalMap) {
      const nScale = THREE.MathUtils.clamp(bumpScale * 17.5, 0.35, 1.45);
      mat.normalMap = texSet.normalMap;
      mat.normalScale.set(nScale, nScale);
    } else if (texSet.bumpMap) {
      mat.bumpMap = texSet.bumpMap;
      mat.bumpScale = bumpScale;
    }
    if (texSet.roughnessMap) {
      mat.roughnessMap = texSet.roughnessMap;
    }
    if (texSet.aoMap) {
      mat.aoMap = texSet.aoMap;
      mat.aoMapIntensity = aoIntensity;
    }
    mat.needsUpdate = true;
  } else if (mat instanceof THREE.MeshToonMaterial) {
    if (texSet.colorMap) mat.map = texSet.colorMap;
    if (texSet.bumpMap) {
      mat.bumpMap = texSet.bumpMap;
      mat.bumpScale = bumpScale * 0.7;
    }
    mat.needsUpdate = true;
  }
  return mat;
}

/**
 * Creates a StyleConfig-aware material enhanced with cached procedural PBR maps.
 */
export function createProceduralStyledMaterial(
  kind: ProceduralTextureKind,
  baseHex: string,
  style: StyleConfig,
  opts: {
    repeatX?: number;
    repeatY?: number;
    bumpScale?: number;
    aoIntensity?: number;
    metalness?: number;
    roughness?: number;
    emissive?: string;
    emissiveIntensity?: number;
    wireframe?: boolean;
    polygonOffset?: boolean;
  } = {}
): THREE.Material {
  const mat = createStyledMaterial(baseHex, style, {
    metalness: opts.metalness,
    roughness: opts.roughness,
    emissive: opts.emissive,
    emissiveIntensity: opts.emissiveIntensity,
    wireframe: opts.wireframe
  });
  const texSet = getProceduralPBR(kind, opts.repeatX ?? 1, opts.repeatY ?? 1);
  applyPBRToMaterial(mat, texSet, opts.bumpScale ?? 0.048, opts.aoIntensity ?? 0.9);
  if (opts.polygonOffset) {
    mat.polygonOffset = true;
    mat.polygonOffsetFactor = -2;
    mat.polygonOffsetUnits = -2;
  }
  return mat;
}

export function clearProceduralTextureCache(): void {
  pbrSetCache.forEach((set) => {
    set.colorMap?.dispose();
    set.bumpMap?.dispose();
    set.normalMap?.dispose();
    set.roughnessMap?.dispose();
    set.aoMap?.dispose();
  });
  pbrSetCache.clear();
  baseCanvasCache.clear();
  skyBackdropCache?.dispose();
  skyBackdropCache = undefined;
}
