import React, { useEffect, useState } from 'react';
import { CheckCircle2, Dices, Loader2, RefreshCw, Smile, Sparkles, User } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Input,
  Label,
  NativeSelect,
  Separator,
  Slider
} from '@/components/ui';

interface GnmGenerateCardProps {
  onModelReady: (payload: {
    glbUrl: string;
    variant: 'body' | 'head';
    seed: number;
    expression: string;
    label: string;
  }) => void;
  onStatusMessage: (msg: string) => void;
}

interface GnmStatusResponse {
  available: boolean;
  bodyCached: boolean;
  headCached: boolean;
  meta?: {
    body?: { vertices?: number; triangles?: number; joints?: number; morphTargets?: string[] };
    head?: { vertices?: number; triangles?: number; joints?: number; morphTargets?: string[] };
  } | null;
}

export const GnmGenerateCard: React.FC<GnmGenerateCardProps> = ({ onModelReady, onStatusMessage }) => {
  const [status, setStatus] = useState<GnmStatusResponse | null>(null);
  const [variant, setVariant] = useState<'body' | 'head'>('body');
  const [seed, setSeed] = useState(42);
  const [heightScale, setHeightScale] = useState(1.0);
  const [expression, setExpression] = useState('neutral');
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const checkStatus = async () => {
    try {
      const res = await fetch('/api/providers/gnm/status');
      if (res.ok) {
        setStatus((await res.json()) as GnmStatusResponse);
      }
    } catch {
      setStatus({ available: false, bodyCached: false, headCached: false });
    }
  };

  useEffect(() => {
    void checkStatus();
  }, []);

  const handleLoadCached = (v: 'body' | 'head') => {
    const glbUrl = `/local-assets/gnm-${v}-v4.glb`;
    onModelReady({
      glbUrl,
      variant: v,
      seed: 0,
      expression: 'neutral',
      label: v === 'body' ? 'Google GNM Body V4' : 'Google GNM Head V4'
    });
  };

  const handleGenerateCustom = async () => {
    setError(null);
    setGenerating(true);
    try {
      const res = await fetch('/api/providers/gnm/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ variant, seed, heightScale, expression })
      });
      const json = (await res.json()) as {
        glbUrl?: string;
        vertexCount?: number;
        triangleCount?: number;
        triangles?: number;
        elapsedMs?: number;
        error?: string;
      };
      if (!res.ok || !json.glbUrl) {
        throw new Error(json.error || `GNM generate failed (HTTP ${res.status})`);
      }
      const triCount = json.triangleCount ?? json.triangles;
      onModelReady({
        glbUrl: json.glbUrl,
        variant,
        seed,
        expression,
        label: `Google GNM ${variant === 'body' ? 'Body' : 'Head'} #${seed}`
      });
      onStatusMessage(
        `Generated Google GNM ${variant.toUpperCase()} V4 (seed #${seed}, ${triCount?.toLocaleString() ?? '?'} tris in ${json.elapsedMs ?? '?'}ms) with 6 live facial morphs!`
      );
    } catch (err) {
      const msg = (err as Error).message;
      setError(msg);
      onStatusMessage(`GNM error: ${msg}`);
    } finally {
      setGenerating(false);
    }
  };

  return (
    <Card className="border-emerald-500/40">
      <CardHeader>
        <CardTitle>
          <span className="inline-flex min-w-0 items-center gap-1.5 text-foreground">
            <Sparkles className="h-3 w-3 shrink-0 text-emerald-400" />
            <span className="truncate">Google GNM · Built-in</span>
          </span>
          <Button
            variant="ghost"
            size="iconXs"
            onClick={() => void checkStatus()}
            title="Refresh GNM status"
            aria-label="Refresh GNM status"
          >
            <RefreshCw className="h-3 w-3" />
          </Button>
        </CardTitle>
      </CardHeader>

      <CardContent>
        <div className="flex flex-wrap items-center justify-between gap-1">
          <Badge variant={status?.available ? 'success' : 'warning'} className="max-w-full truncate">
            {status?.available ? 'Built-in Engine Ready (No API Key)' : 'Checking Built-in GNM...'}
          </Badge>
          <Badge variant="info" className="max-w-full truncate">
            Apache 2.0 · Local CPU · 6 Morphs
          </Badge>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          <Button
            variant="success"
            size="xs"
            className="w-full min-w-0"
            onClick={() => handleLoadCached('body')}
            title="Load Google GNM Body V4 (37k verts, 64 joints, 6 facial blendshapes)"
          >
            <User className="h-3 w-3 shrink-0" />
            <span className="truncate">GNM Body V4</span>
          </Button>
          <Button
            variant="success"
            size="xs"
            className="w-full min-w-0"
            onClick={() => handleLoadCached('head')}
            title="Load Google GNM Head V4 (17.8k verts, eyes/teeth/tongue, 6 facial blendshapes)"
          >
            <Smile className="h-3 w-3 shrink-0" />
            <span className="truncate">GNM Head V4</span>
          </Button>
        </div>

        <Separator />

        <div className="grid grid-cols-2 gap-1.5">
          <div className="flex min-w-0 flex-col gap-1">
            <Label htmlFor="gnm-variant">Variant</Label>
            <NativeSelect
              id="gnm-variant"
              value={variant}
              onChange={(e) => setVariant(e.target.value as 'body' | 'head')}
            >
              <option value="body">Full Body + Face (V4)</option>
              <option value="head">Detailed Head + Eyes (V4)</option>
            </NativeSelect>
          </div>
          <div className="flex min-w-0 flex-col gap-1">
            <Label htmlFor="gnm-seed">Identity Seed</Label>
            <div className="flex items-center gap-1">
              <Input
                id="gnm-seed"
                type="number"
                className="min-w-0 tabular-nums"
                value={seed}
                min={0}
                max={99999}
                onChange={(e) => setSeed(Number(e.target.value))}
              />
              <Button
                variant="outline"
                size="icon"
                className="shrink-0"
                onClick={() => setSeed(Math.floor(Math.random() * 9000) + 1)}
                title="Randomize GNM identity"
                aria-label="Randomize GNM identity"
              >
                <Dices className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 items-end gap-1.5">
          <div className="flex min-w-0 flex-col gap-1">
            <div className="flex items-center justify-between gap-1">
              <Label>Height</Label>
              <span className="text-[10.5px] font-medium tabular-nums text-muted-foreground">
                {heightScale.toFixed(2)}×
              </span>
            </div>
            <Slider
              min={0.82}
              max={1.2}
              step={0.02}
              value={[heightScale]}
              onValueChange={([v]) => setHeightScale(v)}
              className="h-7"
              aria-label="Height scale"
            />
          </div>
          <div className="flex min-w-0 flex-col gap-1">
            <Label htmlFor="gnm-expression">Base Expression</Label>
            <NativeSelect
              id="gnm-expression"
              value={expression}
              onChange={(e) => setExpression(e.target.value)}
            >
              <option value="neutral">Neutral</option>
              <option value="happy">Happy</option>
              <option value="sad">Sad</option>
              <option value="angry">Angry</option>
              <option value="surprised">Surprised</option>
              <option value="jawOpen">Jaw Open</option>
              <option value="blink">Blink</option>
            </NativeSelect>
          </div>
        </div>

        <Button
          variant="default"
          size="sm"
          className="w-full"
          disabled={generating}
          onClick={() => void handleGenerateCustom()}
        >
          {generating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
          <span className="truncate">
            {generating ? 'Synthesizing GNM Mesh...' : `Generate Parametric GNM ${variant === 'body' ? 'Body' : 'Head'}`}
          </span>
        </Button>

        <p className="text-[10.5px] leading-snug text-muted-foreground">
          Supports live Rig &amp; Face expressions, Blink, and EN/SV Lip Sync via embedded glTF morph targets.
        </p>

        {error && (
          <div className="rounded-md border border-red-500/35 bg-red-500/12 px-2 py-1.5 text-[11px] text-red-300 break-words">
            {error}
          </div>
        )}
      </CardContent>
    </Card>
  );
};
