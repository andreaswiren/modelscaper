import * as THREE from 'three';

export type PixelGamePresetId = 'platformer_side' | 'topdown_zelda_4dir' | 'topdown_8dir';

export type PixelResolution = 16 | 24 | 32 | 48 | 64 | 96 | 128;

export type PixelPaletteId = 'full' | 'snes_16' | 'gameboy_4' | 'pico8_16' | 'nes_12' | 'pastel_12';

export type PixelActionId = 'active' | 'idle' | 'run' | 'jump' | 'attack';

export interface PixelPaletteDef {
  id: PixelPaletteId;
  label: string;
  description: string;
  colors: string[];
  luminanceMapped?: boolean;
  defaultOutlineHex: string;
}

export interface PixelPresetDef {
  id: PixelGamePresetId;
  label: string;
  shortLabel: string;
  description: string;
  defaultFrames: number;
  directions: string[];
  elevationDeg: number;
  engineHint: string;
}

export const PIXEL_RESOLUTIONS: PixelResolution[] = [16, 24, 32, 48, 64, 96, 128];

export const PIXEL_GAME_PRESETS: PixelPresetDef[] = [
  {
    id: 'platformer_side',
    label: 'Platformer / Side-Scroller',
    shortLabel: 'Platformer',
    description: 'Right & Left side-view strip across Idle / Run / Jump / Attack animations (Mario / Celeste / Metroidvania)',
    defaultFrames: 6,
    directions: ['right', 'left'],
    elevationDeg: 4,
    engineHint: 'Godot AnimatedSprite2D · Unity 2D Sprite Grid · Phaser Spritesheet'
  },
  {
    id: 'topdown_zelda_4dir',
    label: 'Top-Down RPG (Zelda / FF 4-Dir)',
    shortLabel: 'Zelda 4-Dir',
    description: 'Classic 4-direction RPG rows: Down, Left, Right, Up × walk/action frames (Zelda / Final Fantasy / RPG Maker)',
    defaultFrames: 4,
    directions: ['down', 'left', 'right', 'up'],
    elevationDeg: 36,
    engineHint: 'RPG Maker $character · Godot 4-Dir BlendSpace2D · Phaser Top-Down'
  },
  {
    id: 'topdown_8dir',
    label: 'Top-Down / Isometric ARPG (8-Dir)',
    shortLabel: 'Iso 8-Dir',
    description: 'Full 8 compass directions (S, SW, W, NW, N, NE, E, SE) at dimetric isometric angle (Diablo / Hades / RTS)',
    defaultFrames: 4,
    directions: ['S', 'SW', 'W', 'NW', 'N', 'NE', 'E', 'SE'],
    elevationDeg: 35.264,
    engineHint: 'Godot / Unity Isometric 8-Dir · Phaser Iso Atlas'
  }
];

export const PIXEL_PALETTES: PixelPaletteDef[] = [
  {
    id: 'full',
    label: 'Full Color',
    description: 'Crisp unblurred full RGBA pixel art',
    colors: ['#38bdf8', '#f43f5e', '#facc15', '#22c55e', '#a855f7', '#f8fafc'],
    defaultOutlineHex: '#120e1c'
  },
  {
    id: 'snes_16',
    label: 'SNES 16',
    description: 'Rich 16-bit JRPG fantasy colors',
    colors: [
      '#141020', '#2d2342', '#56476d', '#9385a8',
      '#f4f0e8', '#f8d27c', '#e68c3a', '#b83c2c',
      '#6d1f2f', '#38763e', '#76ba4b', '#38a6b5',
      '#285496', '#6944a8', '#d96ba2', '#f2b8a2'
    ],
    defaultOutlineHex: '#141020'
  },
  {
    id: 'gameboy_4',
    label: 'Game Boy 4',
    description: 'Classic 4-shade DMG olive LCD palette',
    colors: ['#0f380f', '#306230', '#8bac0f', '#9bbc0f'],
    luminanceMapped: true,
    defaultOutlineHex: '#0f380f'
  },
  {
    id: 'pico8_16',
    label: 'PICO-8',
    description: 'Iconic 16-color fantasy console palette',
    colors: [
      '#000000', '#1d2b53', '#7e2553', '#008751',
      '#ab5236', '#5f574f', '#c2c3c7', '#fff1e8',
      '#ff004d', '#ffa300', '#ffec27', '#00e436',
      '#29adff', '#83769c', '#ff77a8', '#ffccaa'
    ],
    defaultOutlineHex: '#000000'
  },
  {
    id: 'nes_12',
    label: 'NES 12',
    description: 'Bold 8-bit classic console palette',
    colors: [
      '#0c0c0c', '#3c3c3c', '#bcbcbc', '#fcfcfc',
      '#d82800', '#fc7460', '#fc9838', '#f0bc3c',
      '#00a800', '#00e8d8', '#0058f8', '#940084'
    ],
    defaultOutlineHex: '#0c0c0c'
  },
  {
    id: 'pastel_12',
    label: 'Pastel 12',
    description: 'Soft cozy indie pixel palette',
    colors: [
      '#2b2438', '#5b4e6e', '#9c8db0', '#f7f3f9',
      '#ff9ebb', '#ffd29d', '#fff0a6', '#a8e6cf',
      '#7fd8e8', '#8ea8f7', '#cfa6f7', '#e07a7a'
    ],
    defaultOutlineHex: '#2b2438'
  }
];

export interface PixelConverterConfig {
  preset: PixelGamePresetId;
  pixelSize: PixelResolution;
  palette: PixelPaletteId;
  outline: boolean;
  outlineColor?: string;
  dither?: boolean;
  framesPerDirection?: number;
  /** For platformer_side: render multi-row Idle/Run/Jump/Attack rows instead of active clip only. */
  includePlatformerActionStrip?: boolean;
  assetName?: string;
  activeClipId?: string;
}

export interface PixelFrameSampleContext {
  frameIndex: number;
  totalFrames: number;
  normalizedTime: number;
  action: PixelActionId;
  clipId: string;
  direction: string;
}

export interface PixelSpriteFrame {
  name: string;
  row: number;
  col: number;
  rowLabel: string;
  direction: string;
  action: PixelActionId;
  frameIndex: number;
  x: number;
  y: number;
  w: number;
  h: number;
  dataUrl: string;
}

export interface PixelAtlasFrameEntry {
  frame: { x: number; y: number; w: number; h: number };
  rotated: false;
  trimmed: false;
  spriteSourceSize: { x: number; y: number; w: number; h: number };
  sourceSize: { w: number; h: number };
  pivot: { x: number; y: number };
  direction: string;
  action: PixelActionId;
  frameIndex: number;
}

export interface PixelSpriteAtlas {
  frames: Record<string, PixelAtlasFrameEntry>;
  animations: Record<string, string[]>;
  meta: {
    app: 'ModelScaper Studio';
    version: '1.0';
    image: string;
    format: 'RGBA8888';
    size: { w: number; h: number };
    scale: '1';
    tileWidth: number;
    tileHeight: number;
    rows: number;
    cols: number;
    preset: PixelGamePresetId;
    palette: PixelPaletteId;
    outline: boolean;
    directions: string[];
    rowLabels: string[];
    engineImportHints: {
      godot: string;
      unity: string;
      phaser: string;
      rpgMaker: string;
    };
  };
}

export interface PixelConversionResult {
  sheetDataUrl: string;
  previewSheetDataUrl: string;
  width: number;
  height: number;
  tileSize: PixelResolution;
  rows: number;
  cols: number;
  rowLabels: string[];
  frames: PixelSpriteFrame[];
  atlasJson: PixelSpriteAtlas;
  config: PixelConverterConfig;
}

interface RgbTuple {
  r: number;
  g: number;
  b: number;
}

const LINEAR_TO_SRGB_LUT = new Uint8Array(256);
for (let i = 0; i < 256; i++) {
  const lin = i / 255;
  const srgb = lin <= 0.0031308 ? lin * 12.92 : 1.055 * Math.pow(lin, 1 / 2.4) - 0.055;
  LINEAR_TO_SRGB_LUT[i] = Math.max(0, Math.min(255, Math.round(srgb * 255)));
}

const BAYER_2X2 = [
  [-0.25, 0.25],
  [0.5, 0.0]
];

function hexToRgb(hex: string): RgbTuple {
  const clean = hex.replace('#', '');
  const n = parseInt(clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean, 16);
  return {
    r: (n >> 16) & 255,
    g: (n >> 8) & 255,
    b: n & 255
  };
}

function findNearestPaletteColor(r: number, g: number, b: number, paletteRgb: RgbTuple[]): RgbTuple {
  let best = paletteRgb[0];
  let bestDist = Infinity;
  for (let i = 0; i < paletteRgb.length; i++) {
    const c = paletteRgb[i];
    // Redmean perceptual RGB distance for rich pixel-art fidelity
    const rMean = (r + c.r) * 0.5;
    const dr = r - c.r;
    const dg = g - c.g;
    const db = b - c.b;
    const dist = (2 + rMean / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rMean) / 256) * db * db;
    if (dist < bestDist) {
      bestDist = dist;
      best = c;
    }
  }
  return best;
}

/**
 * Applies crisp alpha thresholding, optional palette quantization + Bayer dithering,
 * and optional 1px cardinal dark outline to an RGBA ImageData buffer in-place.
 */
export function quantizeAndOutlineImageData(
  imageData: ImageData,
  paletteId: PixelPaletteId,
  outline: boolean,
  outlineColorHex?: string,
  dither = false
): ImageData {
  const { width, height, data } = imageData;
  const paletteDef = PIXEL_PALETTES.find((p) => p.id === paletteId) ?? PIXEL_PALETTES[0];
  const paletteRgb = paletteDef.colors.map(hexToRgb);
  const outlineRgb = hexToRgb(outlineColorHex || paletteDef.defaultOutlineHex);

  // Pass 1: Hard alpha cutout + palette quantization
  const opaqueMask = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const pIdx = y * width + x;
      const i = pIdx * 4;
      const a = data[i + 3];
      if (a < 115) {
        data[i] = 0;
        data[i + 1] = 0;
        data[i + 2] = 0;
        data[i + 3] = 0;
        continue;
      }

      opaqueMask[pIdx] = 1;
      data[i + 3] = 255;

      if (paletteId === 'full') continue;

      const ditherBias = dither ? BAYER_2X2[y & 1][x & 1] * 26 : 0;
      const r = Math.max(0, Math.min(255, data[i] + ditherBias));
      const g = Math.max(0, Math.min(255, data[i + 1] + ditherBias));
      const b = Math.max(0, Math.min(255, data[i + 2] + ditherBias));

      if (paletteDef.luminanceMapped) {
        const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
        const idx = Math.min(paletteRgb.length - 1, Math.max(0, Math.floor(lum * paletteRgb.length)));
        const mapped = paletteRgb[idx];
        data[i] = mapped.r;
        data[i + 1] = mapped.g;
        data[i + 2] = mapped.b;
      } else {
        const mapped = findNearestPaletteColor(r, g, b, paletteRgb);
        data[i] = mapped.r;
        data[i + 1] = mapped.g;
        data[i + 2] = mapped.b;
      }
    }
  }

  // Pass 2: Crisp 1px cardinal dark outline on transparent neighbors of opaque pixels
  if (outline) {
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const pIdx = y * width + x;
        if (opaqueMask[pIdx] === 1) continue;

        const hasOpaqueNeighbor =
          (x > 0 && opaqueMask[pIdx - 1] === 1) ||
          (x < width - 1 && opaqueMask[pIdx + 1] === 1) ||
          (y > 0 && opaqueMask[pIdx - width] === 1) ||
          (y < height - 1 && opaqueMask[pIdx + width] === 1);

        if (hasOpaqueNeighbor) {
          const i = pIdx * 4;
          data[i] = outlineRgb.r;
          data[i + 1] = outlineRgb.g;
          data[i + 2] = outlineRgb.b;
          data[i + 3] = 255;
        }
      }
    }
  }

  return imageData;
}

/**
 * Downsamples a 2x supersampled bottom-up WebGL RGBA buffer into an upright pixelSize x pixelSize ImageData,
 * applying Linear -> sRGB conversion and un-premultiplied opaque-only averaging so edges stay razor-sharp.
 */
function downsampleWebGLPixelsToImageData(
  rawBuffer: Uint8Array,
  ssSize: number,
  pixelSize: number,
  convertLinearToSrgb: boolean
): ImageData {
  const out = new ImageData(pixelSize, pixelSize);
  const dst = out.data;
  const factor = Math.max(1, Math.floor(ssSize / pixelSize));
  const minCoverage = pixelSize <= 32 ? 1 : Math.ceil((factor * factor) * 0.45);

  for (let py = 0; py < pixelSize; py++) {
    for (let px = 0; px < pixelSize; px++) {
      let rSum = 0;
      let gSum = 0;
      let bSum = 0;
      let count = 0;

      for (let sy = 0; sy < factor; sy++) {
        // Flip Y from WebGL bottom-up to 2D canvas top-down
        const srcY = ssSize - 1 - (py * factor + sy);
        for (let sx = 0; sx < factor; sx++) {
          const srcX = px * factor + sx;
          const idx = (srcY * ssSize + srcX) * 4;
          const a = rawBuffer[idx + 3];
          if (a >= 110) {
            rSum += rawBuffer[idx];
            gSum += rawBuffer[idx + 1];
            bSum += rawBuffer[idx + 2];
            count += 1;
          }
        }
      }

      const dIdx = (py * pixelSize + px) * 4;
      if (count >= minCoverage) {
        const rRaw = Math.round(rSum / count);
        const gRaw = Math.round(gSum / count);
        const bRaw = Math.round(bSum / count);
        dst[dIdx] = convertLinearToSrgb ? LINEAR_TO_SRGB_LUT[rRaw] : rRaw;
        dst[dIdx + 1] = convertLinearToSrgb ? LINEAR_TO_SRGB_LUT[gRaw] : gRaw;
        dst[dIdx + 2] = convertLinearToSrgb ? LINEAR_TO_SRGB_LUT[bRaw] : bRaw;
        dst[dIdx + 3] = 255;
      } else {
        dst[dIdx] = 0;
        dst[dIdx + 1] = 0;
        dst[dIdx + 2] = 0;
        dst[dIdx + 3] = 0;
      }
    }
  }
  return out;
}

interface RowSpec {
  rowLabel: string;
  direction: string;
  action: PixelActionId;
  clipId: string;
  azimuthRad: number;
  elevationDeg: number;
}

function buildRowSpecs(config: PixelConverterConfig): RowSpec[] {
  const activeClip = config.activeClipId || 'run';

  if (config.preset === 'platformer_side') {
    const actions: { action: PixelActionId; clipId: string }[] = config.includePlatformerActionStrip
      ? [
          { action: 'idle', clipId: 'idle' },
          { action: 'run', clipId: 'run' },
          { action: 'jump', clipId: 'jump_running' },
          { action: 'attack', clipId: 'sword_slash_r' }
        ]
      : [{ action: 'active', clipId: activeClip }];

    const rows: RowSpec[] = [];
    for (const act of actions) {
      // Camera on -X (slight +Z hero tilt) => character's +Z front faces screen-RIGHT!
      rows.push({
        rowLabel: config.includePlatformerActionStrip ? `${act.action}_right` : 'right',
        direction: 'right',
        action: act.action,
        clipId: act.clipId,
        azimuthRad: -Math.PI * 0.45,
        elevationDeg: 4
      });
      // Camera on +X (slight +Z hero tilt) => character's +Z front faces screen-LEFT!
      rows.push({
        rowLabel: config.includePlatformerActionStrip ? `${act.action}_left` : 'left',
        direction: 'left',
        action: act.action,
        clipId: act.clipId,
        azimuthRad: Math.PI * 0.45,
        elevationDeg: 4
      });
    }
    return rows;
  }

  if (config.preset === 'topdown_zelda_4dir') {
    return [
      { rowLabel: 'down', direction: 'down', action: 'active', clipId: activeClip, azimuthRad: 0, elevationDeg: 36 },
      { rowLabel: 'left', direction: 'left', action: 'active', clipId: activeClip, azimuthRad: Math.PI * 0.5, elevationDeg: 36 },
      { rowLabel: 'right', direction: 'right', action: 'active', clipId: activeClip, azimuthRad: -Math.PI * 0.5, elevationDeg: 36 },
      { rowLabel: 'up', direction: 'up', action: 'active', clipId: activeClip, azimuthRad: Math.PI, elevationDeg: 36 }
    ];
  }

  // topdown_8dir (S, SW, W, NW, N, NE, E, SE)
  const dir8: [string, number][] = [
    ['S', 0],
    ['SW', Math.PI * 0.25],
    ['W', Math.PI * 0.5],
    ['NW', Math.PI * 0.75],
    ['N', Math.PI],
    ['NE', -Math.PI * 0.75],
    ['E', -Math.PI * 0.5],
    ['SE', -Math.PI * 0.25]
  ];
  return dir8.map(([dir, az]) => ({
    rowLabel: dir,
    direction: dir,
    action: 'active',
    clipId: activeClip,
    azimuthRad: az,
    elevationDeg: 35.264
  }));
}

/**
 * Creates a nearest-neighbor upscaled preview canvas from a source pixel-art canvas.
 */
export function buildUpscaledPreviewCanvas(source: HTMLCanvasElement, scale: number): HTMLCanvasElement {
  const s = Math.max(1, Math.round(scale));
  const out = document.createElement('canvas');
  out.width = source.width * s;
  out.height = source.height * s;
  const ctx = out.getContext('2d');
  if (ctx) {
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(source, 0, 0, out.width, out.height);
  }
  return out;
}

/**
 * Renders any Three.js Object3D inside its lit Scene into a crisp, game-ready 2D pixel-art
 * sprite sheet (PNG + individual frame previews + Godot/Unity/Phaser/RPG Maker Atlas JSON).
 * Uses an offscreen WebGLRenderTarget so the live 3D viewport never flickers.
 */
export function convertObject3DToPixelSpriteSheet(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  targetObject: THREE.Object3D,
  config: PixelConverterConfig,
  onSampleFrame?: (ctx: PixelFrameSampleContext) => void
): PixelConversionResult | null {
  const presetDef = PIXEL_GAME_PRESETS.find((p) => p.id === config.preset) ?? PIXEL_GAME_PRESETS[0];
  const pixelSize = config.pixelSize;
  const framesPerDir = Math.max(1, Math.min(12, Math.round(config.framesPerDirection ?? presetDef.defaultFrames)));
  const rowSpecs = buildRowSpecs(config);
  const rows = rowSpecs.length;
  const cols = framesPerDir;

  const sheetCanvas = document.createElement('canvas');
  sheetCanvas.width = cols * pixelSize;
  sheetCanvas.height = rows * pixelSize;
  const sheetCtx = sheetCanvas.getContext('2d');
  if (!sheetCtx) return null;
  sheetCtx.imageSmoothingEnabled = false;

  const tileCanvas = document.createElement('canvas');
  tileCanvas.width = pixelSize;
  tileCanvas.height = pixelSize;
  const tileCtx = tileCanvas.getContext('2d');
  if (!tileCtx) return null;
  tileCtx.imageSmoothingEnabled = false;

  // Preserve full scene & renderer state so live viewport is untouched
  const prevTarget = renderer.getRenderTarget();
  const prevClearColor = new THREE.Color();
  renderer.getClearColor(prevClearColor);
  const prevClearAlpha = renderer.getClearAlpha();
  const prevScissorTest = renderer.getScissorTest();
  const prevBg = scene.background;
  const prevFog = scene.fog;

  // Hide non-light scene children outside targetObject's ancestry (e.g. grid, dungeon, obstacle course)
  const ancestorSet = new Set<THREE.Object3D>();
  let curr: THREE.Object3D | null = targetObject;
  while (curr) {
    ancestorSet.add(curr);
    curr = curr.parent;
  }

  const savedVisibilities: Array<{ obj: THREE.Object3D; visible: boolean }> = [];
  for (const child of scene.children) {
    const isLight = (child as THREE.Light).isLight === true;
    if (!isLight && !ancestorSet.has(child)) {
      savedVisibilities.push({ obj: child, visible: child.visible });
      child.visible = false;
    }
  }

  // Save targetObject transform so we can cleanly center / sample without mutating live scene permanently
  const savedPos = targetObject.position.clone();
  const savedRot = targetObject.rotation.clone();

  // Supersample 2x for ultra-clean silhouettes even at 16px / 24px / 32px
  const ssSize = pixelSize * 2;
  const renderTarget = new THREE.WebGLRenderTarget(ssSize, ssSize, {
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
    format: THREE.RGBAFormat,
    type: THREE.UnsignedByteType,
    depthBuffer: true,
    stencilBuffer: false
  });
  const pixelBuffer = new Uint8Array(ssSize * ssSize * 4);
  const convertLinearToSrgb = renderer.outputColorSpace === THREE.SRGBColorSpace;

  const frames: PixelSpriteFrame[] = [];
  const atlasFrames: Record<string, PixelAtlasFrameEntry> = {};
  const atlasAnimations: Record<string, string[]> = {};

  try {
    // Neutralize target root offset/yaw during capture so directions are canonical
    targetObject.position.set(0, 0, 0);
    targetObject.rotation.set(0, 0, 0);
    targetObject.updateMatrixWorld(true);

    // Measure bounding box for consistent orthographic framing across all frames & directions
    const box = new THREE.Box3().setFromObject(targetObject);
    const size = new THREE.Vector3();
    const center = new THREE.Vector3();
    if (box.isEmpty()) {
      size.set(1.2, 1.8, 1.2);
      center.set(0, 0.9, 0);
    } else {
      box.getSize(size);
      box.getCenter(center);
    }

    const maxSpan = Math.max(size.x, size.y, size.z, 0.5);
    // Leave generous ~18% margin for limb swings + 1px dark pixel outline
    const halfFrustum = maxSpan * 0.68;
    const camDist = maxSpan * 4.5 + 3.0;
    const ortho = new THREE.OrthographicCamera(
      -halfFrustum,
      halfFrustum,
      halfFrustum,
      -halfFrustum,
      0.05,
      camDist * 4
    );

    scene.background = null;
    scene.fog = null;
    renderer.setScissorTest(false);
    renderer.setClearColor(0x000000, 0);
    renderer.setRenderTarget(renderTarget);

    for (let r = 0; r < rows; r++) {
      const rowSpec = rowSpecs[r];
      const elevRad = THREE.MathUtils.degToRad(rowSpec.elevationDeg);
      const horizDist = Math.cos(elevRad) * camDist;
      const camX = center.x + Math.sin(rowSpec.azimuthRad) * horizDist;
      const camY = center.y + Math.sin(elevRad) * camDist;
      const camZ = center.z + Math.cos(rowSpec.azimuthRad) * horizDist;

      ortho.position.set(camX, camY, camZ);
      ortho.lookAt(center);
      ortho.updateMatrixWorld(true);

      const animFrameNames: string[] = [];

      for (let c = 0; c < cols; c++) {
        const normalizedTime = cols > 1 ? c / cols : 0;
        if (onSampleFrame) {
          onSampleFrame({
            frameIndex: c,
            totalFrames: cols,
            normalizedTime,
            action: rowSpec.action,
            clipId: rowSpec.clipId,
            direction: rowSpec.direction
          });
        } else if (cols > 1) {
          // Gentle procedural idle bob for static props when no pose sampler callback is supplied
          targetObject.position.y = Math.abs(Math.sin(normalizedTime * Math.PI * 2)) * (maxSpan * 0.03);
        }
        targetObject.updateMatrixWorld(true);

        renderer.clear(true, true, false);
        renderer.render(scene, ortho);
        renderer.readRenderTargetPixels(renderTarget, 0, 0, ssSize, ssSize, pixelBuffer);

        const rawTile = downsampleWebGLPixelsToImageData(pixelBuffer, ssSize, pixelSize, convertLinearToSrgb);
        const processed = quantizeAndOutlineImageData(
          rawTile,
          config.palette,
          config.outline,
          config.outlineColor,
          Boolean(config.dither)
        );

        tileCtx.clearRect(0, 0, pixelSize, pixelSize);
        tileCtx.putImageData(processed, 0, 0);

        const destX = c * pixelSize;
        const destY = r * pixelSize;
        sheetCtx.drawImage(tileCanvas, destX, destY);

        const frameName = `${rowSpec.rowLabel}_${String(c).padStart(2, '0')}`;
        animFrameNames.push(frameName);

        frames.push({
          name: frameName,
          row: r,
          col: c,
          rowLabel: rowSpec.rowLabel,
          direction: rowSpec.direction,
          action: rowSpec.action,
          frameIndex: c,
          x: destX,
          y: destY,
          w: pixelSize,
          h: pixelSize,
          dataUrl: tileCanvas.toDataURL('image/png')
        });

        atlasFrames[frameName] = {
          frame: { x: destX, y: destY, w: pixelSize, h: pixelSize },
          rotated: false,
          trimmed: false,
          spriteSourceSize: { x: 0, y: 0, w: pixelSize, h: pixelSize },
          sourceSize: { w: pixelSize, h: pixelSize },
          pivot: { x: 0.5, y: 0.9 },
          direction: rowSpec.direction,
          action: rowSpec.action,
          frameIndex: c
        };
      }

      atlasAnimations[rowSpec.rowLabel] = animFrameNames;
    }
  } finally {
    // Always restore scene & renderer completely
    targetObject.position.copy(savedPos);
    targetObject.rotation.copy(savedRot);
    targetObject.updateMatrixWorld(true);
    for (const item of savedVisibilities) {
      item.obj.visible = item.visible;
    }
    scene.background = prevBg;
    scene.fog = prevFog;
    renderer.setRenderTarget(prevTarget);
    renderer.setClearColor(prevClearColor, prevClearAlpha);
    renderer.setScissorTest(prevScissorTest);
    renderTarget.dispose();
  }

  const slug = (config.assetName || 'modelscaper_sprite').toLowerCase().replace(/[^a-z0-9]+/g, '_');
  const imageFilename = `${slug}_${config.preset}_${pixelSize}px.png`;
  const previewScale = pixelSize <= 24 ? 4 : pixelSize <= 48 ? 3 : 2;
  const previewCanvas = buildUpscaledPreviewCanvas(sheetCanvas, previewScale);
  const rowLabels = rowSpecs.map((r) => r.rowLabel);

  const atlasJson: PixelSpriteAtlas = {
    frames: atlasFrames,
    animations: atlasAnimations,
    meta: {
      app: 'ModelScaper Studio',
      version: '1.0',
      image: imageFilename,
      format: 'RGBA8888',
      size: { w: sheetCanvas.width, h: sheetCanvas.height },
      scale: '1',
      tileWidth: pixelSize,
      tileHeight: pixelSize,
      rows,
      cols,
      preset: config.preset,
      palette: config.palette,
      outline: config.outline,
      directions: Array.from(new Set(rowSpecs.map((r) => r.direction))),
      rowLabels,
      engineImportHints: {
        godot: `Create AnimatedSprite2D -> SpriteFrames -> Add Frames from Sprite Sheet (${cols} horizontal x ${rows} vertical, ${pixelSize}x${pixelSize}px, Filter: Nearest).`,
        unity: `Import PNG with Filter Mode = Point (no filter), Compression = None, Sprite Mode = Multiple -> Slice Grid By Cell Size (${pixelSize}x${pixelSize}).`,
        phaser: `this.load.spritesheet('${slug}', '${imageFilename}', { frameWidth: ${pixelSize}, frameHeight: ${pixelSize} });`,
        rpgMaker: `Save as '$${slug}.png' in img/characters/ (${rows} rows x ${cols} cols, ${pixelSize}x${pixelSize}px per cell).`
      }
    }
  };

  return {
    sheetDataUrl: sheetCanvas.toDataURL('image/png'),
    previewSheetDataUrl: previewCanvas.toDataURL('image/png'),
    width: sheetCanvas.width,
    height: sheetCanvas.height,
    tileSize: pixelSize,
    rows,
    cols,
    rowLabels,
    frames,
    atlasJson,
    config: { ...config, framesPerDirection: cols }
  };
}
