import React, { useEffect, useRef, useState } from 'react';
import { Download, Grid, Pause, Play, Sparkles } from 'lucide-react';
import { PIXEL_FX_PRESETS, renderPixelFxFrame, triggerBlobDownload } from '@modelscaper/export';
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Label,
  Separator,
  Slider
} from '@/components/ui';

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
    <div className="flex flex-col gap-2">
      <Card>
        <CardHeader>
          <CardTitle>
            <span>3D → 2D 8-Direction Sprite Sheet</span>
            <Grid className="h-3 w-3 shrink-0 text-muted-foreground" />
          </CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-[11px] leading-snug text-muted-foreground">
            Renders the active 3D asset &amp; pose from 8 isometric directions with consistent pivot and JSON metadata.
          </p>
          <Button variant="default" size="sm" className="w-full" onClick={handleCapture3DTo2D}>
            Render 8-Direction Sprite Sheet
          </Button>
          {spriteResult && (
            <div className="flex flex-col gap-1.5">
              <img
                src={spriteResult.dataUrl}
                alt="8-direction sprite sheet"
                className="w-full rounded-md border border-border bg-zinc-950"
                style={{ imageRendering: 'pixelated' }}
              />
              <div className="grid grid-cols-2 gap-1.5">
                <Button asChild variant="outline" size="xs" className="w-full">
                  <a href={spriteResult.dataUrl} download="modelscaper_8dir_spritesheet.png">
                    <Download className="h-3 w-3" /> PNG Sheet
                  </a>
                </Button>
                <Button
                  variant="outline"
                  size="xs"
                  className="w-full"
                  onClick={() =>
                    triggerBlobDownload(
                      new Blob([JSON.stringify(spriteResult.metadata, null, 2)], { type: 'application/json' }),
                      'modelscaper_8dir_spritesheet.json'
                    )
                  }
                >
                  <Download className="h-3 w-3" /> JSON Meta
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>
            <span>Coded PixelFX Library (10 Effects)</span>
            <Sparkles className="h-3 w-3 shrink-0 text-sky-400" />
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex items-center gap-2.5">
            <canvas
              ref={canvasRef}
              width={128}
              height={128}
              className="h-[88px] w-[88px] shrink-0 rounded-md border border-border bg-zinc-950"
              style={{ imageRendering: 'pixelated' }}
            />
            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
              <div className="truncate text-xs font-semibold text-foreground">{preset.name}</div>
              <div className="text-[10.5px] tabular-nums text-muted-foreground">
                Frame {frameIdx + 1}/{preset.frames} · Hit #{preset.hitFrame}
              </div>
              <div className="flex flex-wrap gap-1">
                <Button variant="outline" size="xs" onClick={() => setFxPlaying((p) => !p)}>
                  {fxPlaying ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                  {fxPlaying ? 'Pause' : 'Play'}
                </Button>
                <Button variant="default" size="xs" onClick={handleExportFxSheet}>
                  <Download className="h-3 w-3" /> Strip PNG
                </Button>
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between gap-1">
              <Label>Recolour Hue Shift</Label>
              <span className="text-[10.5px] font-medium tabular-nums text-muted-foreground">{hueShift}°</span>
            </div>
            <Slider
              min={-180}
              max={180}
              step={1}
              value={[hueShift]}
              onValueChange={([v]) => setHueShift(v)}
              aria-label="Recolour Hue Shift"
            />
          </div>

          <Separator />

          <div className="grid grid-cols-2 gap-1">
            {PIXEL_FX_PRESETS.map((fx) => (
              <Button
                key={fx.id}
                variant={fx.id === selectedFxId ? 'active' : 'outline'}
                size="xs"
                className="w-full min-w-0 justify-start"
                onClick={() => {
                  setSelectedFxId(fx.id);
                  setFrameIdx(0);
                }}
              >
                <span className="truncate">{fx.name}</span>
              </Button>
            ))}
          </div>
        </CardContent>
      </Card>
    </div>
  );
};
