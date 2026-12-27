import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, Grid, Layers, Pause, Play, RefreshCw, Sparkles } from 'lucide-react';
import {
  PIXEL_GAME_PRESETS,
  PIXEL_PALETTES,
  PIXEL_RESOLUTIONS,
  triggerBlobDownload,
  type PixelConversionResult,
  type PixelConverterConfig,
  type PixelGamePresetId,
  type PixelPaletteId,
  type PixelResolution
} from '@modelscaper/export';

export interface PixelConverterPanelProps {
  onConvert3DTo2D: (config: PixelConverterConfig) => PixelConversionResult | null;
  assetName?: string;
  activeClipId?: string;
}

const CHECKER_BG: React.CSSProperties = {
  backgroundColor: '#090e1a',
  backgroundImage:
    'linear-gradient(45deg, #131c31 25%, transparent 25%), linear-gradient(-45deg, #131c31 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #131c31 75%), linear-gradient(-45deg, transparent 75%, #131c31 75%)',
  backgroundSize: '12px 12px',
  backgroundPosition: '0 0, 0 6px, 6px -6px, -6px 0px'
};

export const PixelConverterPanel: React.FC<PixelConverterPanelProps> = ({
  onConvert3DTo2D,
  assetName = 'hero',
  activeClipId = 'run'
}) => {
  const [preset, setPreset] = useState<PixelGamePresetId>('platformer_side');
  const [pixelSize, setPixelSize] = useState<PixelResolution>(48);
  const [palette, setPalette] = useState<PixelPaletteId>('snes_16');
  const [outline, setOutline] = useState<boolean>(true);
  const [dither, setDither] = useState<boolean>(false);
  const [framesPerDirection, setFramesPerDirection] = useState<number>(6);
  const [includePlatformerActionStrip, setIncludePlatformerActionStrip] = useState<boolean>(false);

  const [result, setResult] = useState<PixelConversionResult | null>(null);
  const [selectedRowIdx, setSelectedRowIdx] = useState<number>(0);
  const [playing, setPlaying] = useState<boolean>(true);
  const [fps, setFps] = useState<number>(8);
  const [frameIdx, setFrameIdx] = useState<number>(0);
  const [statusMsg, setStatusMsg] = useState<string>('');

  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const frameImgCacheRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const hasRenderedOnceRef = useRef<boolean>(false);

  const activePresetDef = useMemo(
    () => PIXEL_GAME_PRESETS.find((p) => p.id === preset) ?? PIXEL_GAME_PRESETS[0],
    [preset]
  );

  const buildConfig = useCallback((): PixelConverterConfig => {
    return {
      preset,
      pixelSize,
      palette,
      outline,
      dither,
      framesPerDirection,
      includePlatformerActionStrip: preset === 'platformer_side' ? includePlatformerActionStrip : false,
      assetName,
      activeClipId
    };
  }, [preset, pixelSize, palette, outline, dither, framesPerDirection, includePlatformerActionStrip, assetName, activeClipId]);

  const runConversion = useCallback(() => {
    const cfg = buildConfig();
    const res = onConvert3DTo2D(cfg);
    if (!res) {
      setStatusMsg('3D viewport not ready yet — wait a moment and click Convert.');
      return;
    }
    hasRenderedOnceRef.current = true;
    setResult(res);
    setSelectedRowIdx((prev) => Math.min(prev, Math.max(0, res.rows - 1)));
    setFrameIdx(0);
    setStatusMsg(`Rendered ${res.frames.length} frames (${res.width}×${res.height}px)`);
  }, [buildConfig, onConvert3DTo2D]);

  // Auto-update sprite sheet when tweaking settings after the initial conversion
  useEffect(() => {
    if (!hasRenderedOnceRef.current) return;
    const id = window.setTimeout(() => {
      runConversion();
    }, 45);
    return () => window.clearTimeout(id);
  }, [preset, pixelSize, palette, outline, dither, framesPerDirection, includePlatformerActionStrip, runConversion]);

  // Preload individual frame images for zero-flicker live canvas animation
  useEffect(() => {
    if (!result) return;
    const cache = new Map<string, HTMLImageElement>();
    for (const f of result.frames) {
      const img = new Image();
      img.src = f.dataUrl;
      cache.set(f.name, img);
    }
    frameImgCacheRef.current = cache;
  }, [result]);

  const activeRowFrames = useMemo(() => {
    if (!result) return [];
    return result.frames.filter((f) => f.row === selectedRowIdx);
  }, [result, selectedRowIdx]);

  // Animated playback ticker
  useEffect(() => {
    if (!playing || activeRowFrames.length <= 1) return;
    const intervalMs = Math.max(40, Math.round(1000 / Math.max(1, fps)));
    const id = window.setInterval(() => {
      setFrameIdx((prev) => (prev + 1) % activeRowFrames.length);
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [playing, fps, activeRowFrames.length]);

  // Draw current pixel frame onto upscaled nearest-neighbor preview canvas
  useEffect(() => {
    const canvas = previewCanvasRef.current;
    if (!canvas || activeRowFrames.length === 0) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const frame = activeRowFrames[frameIdx % activeRowFrames.length];
    if (!frame) return;

    const drawFrame = (img: HTMLImageElement) => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    };

    const cached = frameImgCacheRef.current.get(frame.name);
    if (cached && cached.complete && cached.naturalWidth > 0) {
      drawFrame(cached);
    } else {
      const img = new Image();
      img.onload = () => {
        frameImgCacheRef.current.set(frame.name, img);
        drawFrame(img);
      };
      img.src = frame.dataUrl;
    }
  }, [activeRowFrames, frameIdx, result]);

  const handleSelectPreset = (nextPreset: PixelGamePresetId) => {
    setPreset(nextPreset);
    const def = PIXEL_GAME_PRESETS.find((p) => p.id === nextPreset);
    if (def) {
      setFramesPerDirection(def.defaultFrames);
    }
    setSelectedRowIdx(0);
    setFrameIdx(0);
  };

  const handleDownloadPng = () => {
    if (!result) return;
    const a = document.createElement('a');
    a.href = result.sheetDataUrl;
    a.download = result.atlasJson.meta.image;
    document.body.appendChild(a);
    a.click();
    a.remove();
  };

  const handleDownloadJson = () => {
    if (!result) return;
    const jsonName = result.atlasJson.meta.image.replace(/\.png$/i, '.json');
    triggerBlobDownload(
      new Blob([JSON.stringify(result.atlasJson, null, 2)], { type: 'application/json' }),
      jsonName
    );
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {/* 1. Game Type Selector */}
      <div className="ms-section">
        <div className="ms-section-title">
          <span>3D → 2D Pixel Art Converter</span>
          <Sparkles size={13} color="#38bdf8" />
        </div>

        <div className="ms-segmented">
          {PIXEL_GAME_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              className={`ms-seg-btn ${preset === p.id ? 'active' : ''}`}
              onClick={() => handleSelectPreset(p.id)}
              title={p.description}
            >
              {p.shortLabel}
            </button>
          ))}
        </div>

        <div style={{ fontSize: 11, color: '#94a3b8', lineHeight: 1.4 }}>
          {activePresetDef.description}
        </div>

        {preset === 'platformer_side' && (
          <button
            type="button"
            className={`ms-btn ms-btn-sm ${includePlatformerActionStrip ? 'active' : ''}`}
            onClick={() => setIncludePlatformerActionStrip((v) => !v)}
            style={{ justifyContent: 'space-between' }}
          >
            <span>Multi-Action Strip (Idle / Run / Jump / Attack)</span>
            <span className={`ms-badge ${includePlatformerActionStrip ? 'cyan' : ''}`}>
              {includePlatformerActionStrip ? '8 Rows' : 'Active Clip'}
            </span>
          </button>
        )}
      </div>

      {/* 2. Resolution, Palette & Pixel Outline Controls */}
      <div className="ms-section">
        <div className="ms-section-title">
          <span>Pixel Resolution & Palette</span>
          <span className="ms-badge cyan">{pixelSize}×{pixelSize}px</span>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 5 }}>
          {PIXEL_RESOLUTIONS.map((sz) => (
            <button
              key={sz}
              type="button"
              className={`ms-btn ms-btn-sm ${pixelSize === sz ? 'active' : ''}`}
              onClick={() => setPixelSize(sz)}
            >
              {sz}px
            </button>
          ))}
        </div>

        <div className="ms-grid-2">
          {PIXEL_PALETTES.map((pal) => (
            <button
              key={pal.id}
              type="button"
              className={`ms-btn ms-btn-sm ${palette === pal.id ? 'active' : ''}`}
              onClick={() => setPalette(pal.id)}
              title={pal.description}
              style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 4, padding: '6px 7px' }}
            >
              <span style={{ fontWeight: 600, fontSize: 11 }}>{pal.label}</span>
              <span style={{ display: 'flex', gap: 2, width: '100%' }}>
                {pal.colors.slice(0, 6).map((hex, i) => (
                  <span
                    key={`${pal.id}_${i}`}
                    style={{
                      flex: 1,
                      height: 5,
                      borderRadius: 2,
                      backgroundColor: hex,
                      border: '1px solid rgba(255,255,255,0.12)'
                    }}
                  />
                ))}
              </span>
            </button>
          ))}
        </div>

        <div className="ms-grid-2">
          <button
            type="button"
            className={`ms-btn ms-btn-sm ${outline ? 'active' : ''}`}
            onClick={() => setOutline((v) => !v)}
          >
            1px Dark Outline: {outline ? 'ON' : 'OFF'}
          </button>
          <button
            type="button"
            className={`ms-btn ms-btn-sm ${dither ? 'active' : ''}`}
            onClick={() => setDither((v) => !v)}
            disabled={palette === 'full'}
          >
            Retro Dither: {dither && palette !== 'full' ? 'ON' : 'OFF'}
          </button>
        </div>

        <div className="ms-field">
          <label>
            <span>Frames per Direction</span>
            <span>{framesPerDirection} frames</span>
          </label>
          <input
            className="ms-range"
            type="range"
            min={1}
            max={8}
            step={1}
            value={framesPerDirection}
            onChange={(e) => setFramesPerDirection(Number(e.target.value))}
          />
        </div>

        <button type="button" className="ms-btn primary" onClick={runConversion}>
          <RefreshCw size={13} /> {result ? 'Re-Render Pixel Sprite Sheet' : 'Convert 3D Model → 2D Pixel Sheet'}
        </button>

        {statusMsg && (
          <div style={{ fontSize: 11, color: '#7dd3fc' }}>{statusMsg}</div>
        )}
      </div>

      {/* 3. Live Animated 2D Sprite Preview */}
      {result && (
        <div className="ms-section">
          <div className="ms-section-title">
            <span>Live Animated Sprite Preview</span>
            <span className="ms-badge green">
              Frame {(frameIdx % Math.max(1, activeRowFrames.length)) + 1}/{activeRowFrames.length}
            </span>
          </div>

          <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
            <canvas
              ref={previewCanvasRef}
              width={128}
              height={128}
              style={{
                ...CHECKER_BG,
                width: 104,
                height: 104,
                flexShrink: 0,
                borderRadius: 8,
                border: '1px solid #334873',
                imageRendering: 'pixelated'
              }}
            />
            <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ fontWeight: 600, fontSize: 12, color: '#f1f5f9' }}>
                Row: <span style={{ color: '#7dd3fc' }}>{result.rowLabels[selectedRowIdx] ?? 'default'}</span>
              </div>
              <div style={{ display: 'flex', gap: 5 }}>
                <button
                  type="button"
                  className="ms-btn ms-btn-sm"
                  onClick={() => setPlaying((p) => !p)}
                >
                  {playing ? <Pause size={12} /> : <Play size={12} />} {playing ? 'Pause' : 'Play'}
                </button>
                <button
                  type="button"
                  className="ms-btn ms-btn-sm"
                  onClick={() => setFrameIdx((prev) => (prev + 1) % Math.max(1, activeRowFrames.length))}
                >
                  Step
                </button>
              </div>
              <div className="ms-field">
                <label>
                  <span>Speed</span>
                  <span>{fps} FPS</span>
                </label>
                <input
                  className="ms-range"
                  type="range"
                  min={2}
                  max={18}
                  value={fps}
                  onChange={(e) => setFps(Number(e.target.value))}
                />
              </div>
            </div>
          </div>

          {/* Direction / Action Row Selector */}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
            {result.rowLabels.map((label, idx) => (
              <button
                key={`${label}_${idx}`}
                type="button"
                className={`ms-btn ms-btn-sm ${selectedRowIdx === idx ? 'active' : ''}`}
                onClick={() => {
                  setSelectedRowIdx(idx);
                  setFrameIdx(0);
                }}
                style={{ textTransform: 'uppercase', fontSize: 10 }}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* 4. Full Sprite Sheet Preview & One-Click Export */}
      {result && (
        <div className="ms-section">
          <div className="ms-section-title">
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <Grid size={12} /> Sprite Sheet ({result.cols}×{result.rows})
            </span>
            <span className="ms-badge purple">
              {result.width}×{result.height}px
            </span>
          </div>

          <div
            style={{
              ...CHECKER_BG,
              borderRadius: 8,
              border: '1px solid #22304f',
              padding: 6,
              overflowX: 'auto',
              display: 'flex',
              justifyContent: 'center'
            }}
          >
            <img
              src={result.previewSheetDataUrl}
              alt="2D Pixel Art Sprite Sheet"
              style={{
                maxWidth: '100%',
                height: 'auto',
                imageRendering: 'pixelated',
                display: 'block'
              }}
            />
          </div>

          <div className="ms-grid-2">
            <button type="button" className="ms-btn ms-btn-sm primary" onClick={handleDownloadPng}>
              <Download size={12} /> PNG Sheet
            </button>
            <button type="button" className="ms-btn ms-btn-sm" onClick={handleDownloadJson}>
              <Layers size={12} /> Atlas JSON
            </button>
          </div>

          <div style={{ fontSize: 10.5, color: '#94a3b8', lineHeight: 1.4 }}>
            Ready for <strong style={{ color: '#cbd5e1' }}>Godot</strong>,{' '}
            <strong style={{ color: '#cbd5e1' }}>Unity</strong>,{' '}
            <strong style={{ color: '#cbd5e1' }}>Phaser</strong> &amp;{' '}
            <strong style={{ color: '#cbd5e1' }}>RPG Maker</strong> ({result.tileSize}×{result.tileSize}px nearest-neighbor grid).
          </div>
        </div>
      )}
    </div>
  );
};
