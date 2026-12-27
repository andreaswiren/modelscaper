import React, { useEffect, useRef, useState } from 'react';
import { Download, Play, Pause, Sparkles, Grid } from 'lucide-react';
import { PIXEL_FX_PRESETS, renderPixelFxFrame, triggerBlobDownload } from '@modelscaper/export';

interface TwoDPanelProps {
  onCaptureSpriteSheet: () => { dataUrl: string; metadata: object } | null;
}

export const TwoDPanel: React.FC<TwoDPanelProps> = ({ onCaptureSpriteSheet }) => {
  const [selectedFxId, setSelectedFxId] = useState(PIXEL_FX_PRESETS[0].id);
  const [hueShift, setHueShift] = useState(0);
  const [fxPlaying, setFxPlaying] = useState(true);
  const [frameIdx, setFrameIdx] = useState(0);
  const [spriteResult, setSpriteResult] = useState<{ dataUrl: string; metadata: object } | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const preset = PIXEL_FX_PRESETS.find((p) => p.id === selectedFxId) ?? PIXEL_FX_PRESETS[0];

  useEffect(() => {
    if (!fxPlaying) return;
    const id = window.setInterval(() => {
      setFrameIdx((prev) => (prev + 1) % preset.frames);
    }, 110);
    return () => window.clearInterval(id);
  }, [fxPlaying, preset.frames]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    renderPixelFxFrame(ctx, preset, frameIdx, 128, hueShift);
  }, [preset, frameIdx, hueShift]);

  const handleExportFxSheet = () => {
    const sheet = document.createElement('canvas');
    sheet.width = 64 * preset.frames;
    sheet.height = 64;
    const ctx = sheet.getContext('2d');
    if (!ctx) return;
    const tmp = document.createElement('canvas');
    tmp.width = 64;
    tmp.height = 64;
    const tctx = tmp.getContext('2d');
    if (!tctx) return;
    for (let i = 0; i < preset.frames; i++) {
      renderPixelFxFrame(tctx, preset, i, 64, hueShift);
      ctx.drawImage(tmp, i * 64, 0);
    }
    sheet.toBlob((blob) => {
      if (blob) triggerBlobDownload(blob, `${preset.id}_sheet.png`);
    });
  };

  const handleCapture3DTo2D = () => {
    const res = onCaptureSpriteSheet();
    if (res) setSpriteResult(res);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div className="ms-section">
        <div className="ms-section-title">
          <span>3D → 2D 8-Direction Sprite Sheet</span>
          <Grid size={13} />
        </div>
        <div style={{ fontSize: 11.5, color: '#94a3b8' }}>
          Renders the active 3D asset & pose from 8 isometric directions with consistent pivot and JSON metadata.
        </div>
        <button className="ms-btn primary" onClick={handleCapture3DTo2D}>
          Render 8-Direction Sprite Sheet
        </button>
        {spriteResult && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <img
              src={spriteResult.dataUrl}
              alt="8-direction sprite sheet"
              style={{ width: '100%', borderRadius: 6, background: '#070a12', border: '1px solid #22304f', imageRendering: 'pixelated' }}
            />
            <div className="ms-grid-2">
              <a
                href={spriteResult.dataUrl}
                download="modelscaper_8dir_spritesheet.png"
                className="ms-btn ms-btn-sm"
                style={{ textDecoration: 'none' }}
              >
                <Download size={12} /> PNG Sheet
              </a>
              <button
                className="ms-btn ms-btn-sm"
                onClick={() =>
                  triggerBlobDownload(
                    new Blob([JSON.stringify(spriteResult.metadata, null, 2)], { type: 'application/json' }),
                    'modelscaper_8dir_spritesheet.json'
                  )
                }
              >
                <Download size={12} /> JSON Meta
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="ms-section">
        <div className="ms-section-title">
          <span>Coded PixelFX Library (10 Effects)</span>
          <Sparkles size={13} color="#38bdf8" />
        </div>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          <canvas
            ref={canvasRef}
            width={128}
            height={128}
            style={{
              width: 96,
              height: 96,
              borderRadius: 8,
              background: '#070a12',
              border: '1px solid #334873',
              imageRendering: 'pixelated'
            }}
          />
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ fontWeight: 600 }}>{preset.name}</div>
            <div style={{ fontSize: 11, color: '#94a3b8' }}>
              Frame {frameIdx + 1}/{preset.frames} · Hit frame #{preset.hitFrame}
            </div>
            <div style={{ display: 'flex', gap: 5 }}>
              <button className="ms-btn ms-btn-sm" onClick={() => setFxPlaying((p) => !p)}>
                {fxPlaying ? <Pause size={12} /> : <Play size={12} />} {fxPlaying ? 'Pause' : 'Play'}
              </button>
              <button className="ms-btn ms-btn-sm primary" onClick={handleExportFxSheet}>
                <Download size={12} /> Strip PNG
              </button>
            </div>
          </div>
        </div>

        <div className="ms-field">
          <label>
            <span>Recolour Hue Shift</span>
            <span>{hueShift}°</span>
          </label>
          <input
            className="ms-range"
            type="range"
            min={-180}
            max={180}
            value={hueShift}
            onChange={(e) => setHueShift(Number(e.target.value))}
          />
        </div>

        <div className="ms-grid-2">
          {PIXEL_FX_PRESETS.map((fx) => (
            <button
              key={fx.id}
              className={`ms-btn ms-btn-sm ${fx.id === selectedFxId ? 'active' : ''}`}
              onClick={() => {
                setSelectedFxId(fx.id);
                setFrameIdx(0);
              }}
              style={{ justifyContent: 'flex-start' }}
            >
              {fx.name}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
