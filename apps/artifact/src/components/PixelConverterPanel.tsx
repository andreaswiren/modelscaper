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
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Label,
  Separator,
  Slider,
  Switch,
  Tabs,
  TabsList,
  TabsTrigger
} from '@/components/ui';

export interface PixelConverterPanelProps {
  onConvert3DTo2D: (config: PixelConverterConfig) => PixelConversionResult | null;
  assetName?: string;
  activeClipId?: string;
}

const CHECKER_BG: React.CSSProperties = {
  backgroundColor: '#09090b',
  backgroundImage:
    'linear-gradient(45deg, #18181b 25%, transparent 25%), linear-gradient(-45deg, #18181b 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #18181b 75%), linear-gradient(-45deg, transparent 75%, #18181b 75%)',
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
    <div className="flex flex-col gap-2">
      {/* 1. Game Type Selector */}
      <Card>
        <CardHeader>
          <CardTitle>
            <span>3D → 2D Pixel Art Converter</span>
            <Sparkles className="h-3 w-3 shrink-0 text-sky-400" />
          </CardTitle>
        </CardHeader>
        <CardContent>
          <Tabs value={preset} onValueChange={(v) => handleSelectPreset(v as PixelGamePresetId)}>
            <TabsList className="w-full">
              {PIXEL_GAME_PRESETS.map((p) => (
                <TabsTrigger
                  key={p.id}
                  value={p.id}
                  title={p.description}
                  className="min-w-0 truncate px-1 text-[10.5px]"
                >
                  {p.shortLabel}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>

          <p className="text-[11px] leading-snug text-muted-foreground">
            {activePresetDef.description}
          </p>

          {preset === 'platformer_side' && (
            <Button
              variant={includePlatformerActionStrip ? 'active' : 'outline'}
              size="xs"
              className="w-full min-w-0 justify-between"
              onClick={() => setIncludePlatformerActionStrip((v) => !v)}
            >
              <span className="truncate">Multi-Action Strip (Idle/Run/Jump/Atk)</span>
              <Badge variant={includePlatformerActionStrip ? 'info' : 'secondary'} className="shrink-0">
                {includePlatformerActionStrip ? '8 Rows' : 'Active Clip'}
              </Badge>
            </Button>
          )}
        </CardContent>
      </Card>

      {/* 2. Resolution, Palette & Pixel Outline Controls */}
      <Card>
        <CardHeader>
          <CardTitle>
            <span>Pixel Resolution &amp; Palette</span>
            <Badge variant="info" className="tabular-nums">
              {pixelSize}×{pixelSize}px
            </Badge>
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-4 gap-1">
            {PIXEL_RESOLUTIONS.map((sz) => (
              <Button
                key={sz}
                variant={pixelSize === sz ? 'active' : 'outline'}
                size="xs"
                className="w-full tabular-nums"
                onClick={() => setPixelSize(sz)}
              >
                {sz}px
              </Button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            {PIXEL_PALETTES.map((pal) => (
              <Button
                key={pal.id}
                variant={palette === pal.id ? 'active' : 'outline'}
                size="xs"
                onClick={() => setPalette(pal.id)}
                title={pal.description}
                className="h-auto w-full min-w-0 flex-col items-start gap-1 px-2 py-1.5"
              >
                <span className="w-full truncate text-left text-[10.5px] font-semibold">{pal.label}</span>
                <span className="flex w-full gap-0.5">
                  {pal.colors.slice(0, 6).map((hex, i) => (
                    <span
                      key={`${pal.id}_${i}`}
                      className="h-1.5 flex-1 rounded-[2px] border border-white/15"
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                </span>
              </Button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <div className="flex items-center justify-between gap-1.5 rounded-md border border-border/70 bg-background/50 px-2 py-1">
              <Label htmlFor="px-outline" className="cursor-pointer truncate text-[10.5px] text-foreground/90">
                1px Outline
              </Label>
              <Switch id="px-outline" checked={outline} onCheckedChange={setOutline} />
            </div>
            <div className="flex items-center justify-between gap-1.5 rounded-md border border-border/70 bg-background/50 px-2 py-1">
              <Label htmlFor="px-dither" className="cursor-pointer truncate text-[10.5px] text-foreground/90">
                Retro Dither
              </Label>
              <Switch
                id="px-dither"
                checked={dither && palette !== 'full'}
                disabled={palette === 'full'}
                onCheckedChange={setDither}
              />
            </div>
          </div>

          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between gap-1">
              <Label>Frames per Direction</Label>
              <span className="text-[10.5px] font-medium tabular-nums text-muted-foreground">
                {framesPerDirection} frames
              </span>
            </div>
            <Slider
              min={1}
              max={8}
              step={1}
              value={[framesPerDirection]}
              onValueChange={([v]) => setFramesPerDirection(v)}
              aria-label="Frames per Direction"
            />
          </div>

          <Button variant="default" size="sm" className="w-full" onClick={runConversion}>
            <RefreshCw className="h-3.5 w-3.5" />
            <span className="truncate">
              {result ? 'Re-Render Pixel Sprite Sheet' : 'Convert 3D Model → 2D Pixel Sheet'}
            </span>
          </Button>

          {statusMsg && <div className="text-[11px] leading-snug text-sky-300">{statusMsg}</div>}
        </CardContent>
      </Card>

      {/* 3. Live Animated 2D Sprite Preview */}
      {result && (
        <Card>
          <CardHeader>
            <CardTitle>
              <span>Live Animated Sprite Preview</span>
              <Badge variant="success" className="tabular-nums">
                Frame {(frameIdx % Math.max(1, activeRowFrames.length)) + 1}/{activeRowFrames.length}
              </Badge>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="flex items-center gap-2.5">
              <canvas
                ref={previewCanvasRef}
                width={128}
                height={128}
                className="h-[96px] w-[96px] shrink-0 rounded-md border border-border"
                style={{
                  ...CHECKER_BG,
                  imageRendering: 'pixelated'
                }}
              />
              <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                <div className="truncate text-xs font-semibold text-foreground">
                  Row: <span className="text-sky-300">{result.rowLabels[selectedRowIdx] ?? 'default'}</span>
                </div>
                <div className="flex gap-1">
                  <Button variant="outline" size="xs" onClick={() => setPlaying((p) => !p)}>
                    {playing ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
                    {playing ? 'Pause' : 'Play'}
                  </Button>
                  <Button
                    variant="outline"
                    size="xs"
                    onClick={() => setFrameIdx((prev) => (prev + 1) % Math.max(1, activeRowFrames.length))}
                  >
                    Step
                  </Button>
                </div>
                <div className="flex flex-col gap-0.5">
                  <div className="flex items-center justify-between gap-1">
                    <Label>Speed</Label>
                    <span className="text-[10.5px] font-medium tabular-nums text-muted-foreground">{fps} FPS</span>
                  </div>
                  <Slider
                    min={2}
                    max={18}
                    step={1}
                    value={[fps]}
                    onValueChange={([v]) => setFps(v)}
                    aria-label="Playback FPS"
                  />
                </div>
              </div>
            </div>

            <Separator />

            {/* Direction / Action Row Selector */}
            <div className="flex flex-wrap gap-1">
              {result.rowLabels.map((label, idx) => (
                <Button
                  key={`${label}_${idx}`}
                  variant={selectedRowIdx === idx ? 'active' : 'outline'}
                  size="xs"
                  onClick={() => {
                    setSelectedRowIdx(idx);
                    setFrameIdx(0);
                  }}
                  className="h-5 px-1.5 text-[10px] uppercase"
                >
                  {label}
                </Button>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* 4. Full Sprite Sheet Preview & One-Click Export */}
      {result && (
        <Card>
          <CardHeader>
            <CardTitle>
              <span className="inline-flex items-center gap-1.5">
                <Grid className="h-3 w-3 shrink-0" />
                <span>
                  Sprite Sheet ({result.cols}×{result.rows})
                </span>
              </span>
              <Badge variant="purple" className="tabular-nums">
                {result.width}×{result.height}px
              </Badge>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div
              className="flex justify-center overflow-x-auto rounded-md border border-border p-1.5"
              style={CHECKER_BG}
            >
              <img
                src={result.previewSheetDataUrl}
                alt="2D Pixel Art Sprite Sheet"
                className="block h-auto max-w-full"
                style={{ imageRendering: 'pixelated' }}
              />
            </div>

            <div className="grid grid-cols-2 gap-1.5">
              <Button variant="default" size="xs" className="w-full" onClick={handleDownloadPng}>
                <Download className="h-3 w-3" /> PNG Sheet
              </Button>
              <Button variant="outline" size="xs" className="w-full" onClick={handleDownloadJson}>
                <Layers className="h-3 w-3" /> Atlas JSON
              </Button>
            </div>

            <p className="text-[10.5px] leading-snug text-muted-foreground">
              Ready for <strong className="font-semibold text-foreground/90">Godot</strong>,{' '}
              <strong className="font-semibold text-foreground/90">Unity</strong>,{' '}
              <strong className="font-semibold text-foreground/90">Phaser</strong> &amp;{' '}
              <strong className="font-semibold text-foreground/90">RPG Maker</strong> ({result.tileSize}×{result.tileSize}px nearest-neighbor grid).
            </p>
          </CardContent>
        </Card>
      )}
    </div>
  );
};
