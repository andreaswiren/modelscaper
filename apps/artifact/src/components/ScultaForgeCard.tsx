import React, { useEffect, useState } from 'react';
import { CheckCircle2, Hammer, Loader2, RefreshCw, Wrench } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Label,
  Separator,
  Textarea
} from '@/components/ui';
import { cn } from '@/lib/utils';

export interface ScultaPreset {
  id: string;
  name: string;
  category: string;
  description: string;
  code: string;
}

export interface ScultaForgeResult {
  glbUrl: string;
  label: string;
  verts: number;
  faces: number;
  watertight: boolean;
  elapsedMs: number;
  category?: string;
  presetId?: string;
}

interface ScultaForgeCardProps {
  onModelReady: (payload: ScultaForgeResult) => void;
  onStatusMessage: (msg: string) => void;
}

interface ScultaStatusResponse {
  available: boolean;
  version?: string;
  workers?: number;
  license?: string;
  repo?: string;
  recipes?: string[];
  presets?: ScultaPreset[];
}

interface ScultaEvalResponse {
  ok?: boolean;
  glbUrl?: string;
  verts?: number;
  faces?: number;
  watertight?: boolean;
  elapsedMs?: number;
  error?: string;
}

const FALLBACK_PRESETS: ScultaPreset[] = [
  {
    id: 'gauntlet',
    name: 'Gauntlet',
    category: 'armor',
    description: 'Articulated steel plate gauntlet with beveled cuff & knuckle guard',
    code: [
      'units("m")',
      'cuff = cylinder(r1=0.052, r2=0.044, h=0.14) |> bevel(0.004)',
      'palm = box(0.09, 0.11, 0.045) |> translate(0, 0.11, 0) |> bevel(0.005)',
      'knuckles = box(0.096, 0.028, 0.052) |> translate(0, 0.165, 0.004) |> bevel(0.004)',
      'cuff |> union(palm) |> union(knuckles) |> color("#94a3b8")'
    ].join('\n')
  },
  {
    id: 'sabaton_boot',
    name: 'Sabaton Boot',
    category: 'armor',
    description: 'Layered steel sabaton foot armor with armored greave cuff',
    code: [
      'units("m")',
      'sole = box(0.11, 0.04, 0.27) |> translate(0, 0.02, 0.04) |> bevel(0.006)',
      'toe = sphere(0.056) |> scale(1.0, 0.62, 1.35) |> translate(0, 0.042, 0.14)',
      'ankle = cylinder(r1=0.056, r2=0.064, h=0.22) |> translate(0, 0.14, -0.04)',
      'sole |> union(toe) |> union(ankle) |> color("#cbd5e1")'
    ].join('\n')
  },
  {
    id: 'steel_helm',
    name: 'Steel Helm',
    category: 'armor',
    description: 'Knight visored great helm with beveled crest & visor slit',
    code: [
      'units("m")',
      'dome = sphere(0.13) |> translate(0, 0.16, 0)',
      'collar = cylinder(r=0.128, h=0.17) |> translate(0, 0.085, 0)',
      'crest = box(0.022, 0.11, 0.24) |> translate(0, 0.26, 0) |> bevel(0.004)',
      'slit = box(0.16, 0.02, 0.08) |> translate(0, 0.14, 0.12)',
      'dome |> union(collar) |> union(crest) |> diff(slit) |> color("#94a3b8")'
    ].join('\n')
  },
  {
    id: 'broadsword',
    name: 'Broadsword',
    category: 'weapon',
    description: 'Beveled double-edged knight broadsword with crossguard & pommel',
    code: [
      'units("m")',
      'blade = box(0.058, 0.88, 0.014) |> translate(0, 0.66, 0) |> bevel(0.004)',
      'guard = box(0.24, 0.032, 0.036) |> translate(0, 0.22, 0) |> bevel(0.005)',
      'grip = cylinder(r=0.018, h=0.19) |> translate(0, 0.11, 0)',
      'pommel = sphere(0.032) |> translate(0, 0.01, 0)',
      'blade |> union(guard) |> union(grip) |> union(pommel) |> color("#cbd5e1")'
    ].join('\n')
  },
  {
    id: 'heater_shield',
    name: 'Heater Shield',
    category: 'weapon',
    description: 'Beveled knight heater shield with central umbo boss & rim',
    code: [
      'units("m")',
      'plate = box(0.54, 0.72, 0.036) |> translate(0, 0.36, 0) |> bevel(0.008)',
      'boss = sphere(0.085) |> scale(1.0, 1.0, 0.55) |> translate(0, 0.42, 0.024)',
      'plate |> union(boss) |> color("#1d4ed8")'
    ].join('\n')
  },
  {
    id: 'fortress_door',
    name: 'Fortress Door',
    category: 'door',
    description: 'Reinforced medieval citadel door with stone lintel & iron bands',
    code: [
      'units("m")',
      'slab = box(1.15, 2.2, 0.12) |> translate(0, 1.1, 0) |> bevel(0.012)',
      'band1 = box(1.17, 0.11, 0.15) |> translate(0, 0.55, 0)',
      'band2 = box(1.17, 0.11, 0.15) |> translate(0, 1.65, 0)',
      'frame = box(1.36, 2.34, 0.18) |> translate(0, 1.17, -0.04)',
      'slab |> union(band1) |> union(band2) |> union(frame) |> color("#78350f")'
    ].join('\n')
  }
];

export const ScultaForgeCard: React.FC<ScultaForgeCardProps> = ({ onModelReady, onStatusMessage }) => {
  const [status, setStatus] = useState<ScultaStatusResponse | null>(null);
  const [presets, setPresets] = useState<ScultaPreset[]>(FALLBACK_PRESETS);
  const [activePresetId, setActivePresetId] = useState<string>(FALLBACK_PRESETS[3].id);
  const [code, setCode] = useState<string>(FALLBACK_PRESETS[3].code);
  const [codeDirty, setCodeDirty] = useState(false);
  const [forging, setForging] = useState(false);
  const [lastResult, setLastResult] = useState<ScultaForgeResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const checkStatus = async () => {
    try {
      const res = await fetch('/api/providers/sculta/status');
      if (res.ok) {
        const json = (await res.json()) as ScultaStatusResponse;
        setStatus(json);
        if (Array.isArray(json.presets) && json.presets.length > 0) {
          setPresets(json.presets);
          if (!codeDirty) {
            const matched = json.presets.find((p) => p.id === activePresetId) ?? json.presets[0];
            if (matched) {
              setActivePresetId(matched.id);
              setCode(matched.code);
            }
          }
        }
      } else {
        setStatus({ available: false });
      }
    } catch {
      setStatus({ available: false });
    }
  };

  useEffect(() => {
    void checkStatus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const activePreset = presets.find((p) => p.id === activePresetId);

  const handleForge = async (override?: { code: string; name: string; category?: string; presetId?: string }) => {
    const scriptToEval = (override?.code ?? code).trim();
    if (!scriptToEval) return;

    const forgeName = override?.name ?? (codeDirty ? 'Sculta Custom CAD' : activePreset?.name ?? 'Sculta Forged Mesh');
    const forgeCategory = override?.category ?? activePreset?.category ?? 'weapon';
    const forgePresetId = override?.presetId ?? activePresetId;

    setError(null);
    setForging(true);
    try {
      const res = await fetch('/api/providers/sculta/eval', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: scriptToEval,
          format: 'glb',
          name: forgeName,
          unit: 'm',
          strict: true
        })
      });

      const json = (await res.json()) as ScultaEvalResponse;
      if (!res.ok || !json.ok || !json.glbUrl) {
        throw new Error(json.error || `Sculta forge failed (HTTP ${res.status})`);
      }

      const payload: ScultaForgeResult = {
        glbUrl: json.glbUrl,
        label: `Sculta · ${forgeName}`,
        verts: json.verts ?? 0,
        faces: json.faces ?? 0,
        watertight: Boolean(json.watertight),
        elapsedMs: json.elapsedMs ?? 0,
        category: forgeCategory,
        presetId: forgePresetId
      };

      setLastResult(payload);
      onModelReady(payload);
      onStatusMessage(
        `Forged ${forgeName} via Sculta (${payload.verts.toLocaleString()} verts · ${payload.faces.toLocaleString()} faces · ${payload.watertight ? 'Watertight' : 'Open'} in ${Math.round(payload.elapsedMs)}ms)!`
      );
    } catch (err) {
      const msg = (err as Error).message;
      setError(msg);
      onStatusMessage(`Sculta forge error: ${msg}`);
    } finally {
      setForging(false);
    }
  };

  const handleSelectPreset = (preset: ScultaPreset) => {
    setActivePresetId(preset.id);
    setCode(preset.code);
    setCodeDirty(false);
    setError(null);
    if (status?.available !== false) {
      void handleForge({
        code: preset.code,
        name: preset.name,
        category: preset.category,
        presetId: preset.id
      });
    }
  };

  const cleanVersion = (status?.version ?? '0.5.1').replace(/^v/i, '');

  return (
    <Card className="border-amber-500/40">
      <CardHeader>
        <CardTitle>
          <span className="inline-flex min-w-0 items-center gap-1.5 text-foreground">
            <Hammer className="h-3 w-3 shrink-0 text-amber-400" />
            <span className="truncate">Sculta · Hard-Surface CAD</span>
          </span>
          <Button
            variant="ghost"
            size="iconXs"
            onClick={() => void checkStatus()}
            title="Refresh Sculta worker status"
            aria-label="Refresh Sculta worker status"
          >
            <RefreshCw className="h-3 w-3" />
          </Button>
        </CardTitle>
      </CardHeader>

      <CardContent>
        <div className="flex flex-wrap items-center justify-between gap-1">
          <Badge variant={status?.available ? 'success' : 'warning'} className="max-w-full truncate">
            {status === null
              ? 'Checking Built-in Sculta...'
              : status.available
                ? `Built-in Sculta v${cleanVersion} (No API Key)`
                : 'Sculta Worker Offline'}
          </Badge>
          <Badge variant="info" className="max-w-full truncate">
            GPL-3.0 Process · Watertight GLB
          </Badge>
        </div>

        <div className="flex flex-col gap-1">
          <div className="flex items-center justify-between gap-1">
            <Label>1-Click Forge Presets</Label>
            <span className="text-[10px] tabular-nums text-muted-foreground">
              {status?.workers ? `${status.workers}w · ` : ''}
              {presets.length} recipes
            </span>
          </div>
          <div className="grid grid-cols-2 gap-1">
            {presets.map((preset) => {
              const isSelected = activePresetId === preset.id && !codeDirty;
              return (
                <Button
                  key={preset.id}
                  variant="outline"
                  size="xs"
                  disabled={forging}
                  className={cn(
                    'w-full min-w-0 justify-start px-1.5',
                    isSelected && 'border-amber-400/60 bg-amber-500/15 text-amber-200 hover:bg-amber-500/20'
                  )}
                  title={preset.description}
                  onClick={() => handleSelectPreset(preset)}
                >
                  <Wrench className="h-2.5 w-2.5 shrink-0 text-amber-400/85" />
                  <span className="truncate">{preset.name}</span>
                </Button>
              );
            })}
          </div>
        </div>

        <Separator />

        <div className="flex min-w-0 flex-col gap-1">
          <div className="flex items-center justify-between gap-1">
            <Label htmlFor="sculta-dsl-editor">Sculta-Pipe DSL</Label>
            <span className="text-[10px] text-muted-foreground">⌘↵ Forge</span>
          </div>
          <Textarea
            id="sculta-dsl-editor"
            rows={4}
            spellCheck={false}
            value={code}
            onChange={(e) => {
              setCode(e.target.value);
              setCodeDirty(true);
            }}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                e.preventDefault();
                void handleForge();
              }
            }}
            placeholder='units("m")&#10;box(0.2, 0.2, 0.2) |> bevel(0.01)'
            className="min-h-[76px] font-mono text-[10.5px] leading-snug"
          />
        </div>

        <Button
          variant="default"
          size="sm"
          className="w-full bg-amber-500 text-slate-950 hover:bg-amber-400"
          disabled={forging || !code.trim()}
          onClick={() => void handleForge()}
        >
          {forging ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Hammer className="h-3.5 w-3.5" />}
          <span className="truncate">{forging ? 'Forging Watertight GLB...' : 'Forge GLB with Sculta'}</span>
        </Button>

        {lastResult && (
          <div className="flex flex-wrap items-center gap-1">
            <Badge
              variant={lastResult.watertight ? 'success' : 'warning'}
              className="max-w-full truncate tabular-nums"
              title={`${lastResult.label}: ${lastResult.verts.toLocaleString()} verts, ${lastResult.faces.toLocaleString()} faces`}
            >
              <CheckCircle2 className="h-2.5 w-2.5 shrink-0" />
              <span className="truncate">
                {lastResult.verts.toLocaleString()} verts · {lastResult.faces.toLocaleString()} faces ·{' '}
                {lastResult.watertight ? 'Watertight ✓' : 'Open Mesh'} · {Math.round(lastResult.elapsedMs)}ms
              </span>
            </Badge>
          </div>
        )}

        {error && (
          <div className="rounded-md border border-red-500/35 bg-red-500/12 px-2 py-1.5 text-[11px] text-red-300 break-words">
            {error}
          </div>
        )}
      </CardContent>
    </Card>
  );
};
