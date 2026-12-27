import React, { useEffect, useState } from 'react';
import { CheckCircle2, CloudLightning, Loader2, RefreshCw, ShieldAlert } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Label,
  NativeSelect,
  Separator,
  Switch,
  Textarea
} from '@/components/ui';
import { cn } from '@/lib/utils';

interface TripoGenerateCardProps {
  onModelReady: (payload: {
    glbUrl: string;
    taskId: string;
    prompt: string;
    creditsConsumed?: number;
    rigged: boolean;
    label?: string;
    clearGear?: boolean;
  }) => void;
  onStatusMessage: (msg: string) => void;
  onOpenSettings: () => void;
}

interface ServerTripoStatus {
  configured: boolean;
  baseUrl: string;
  balance?: { data?: { balance?: number; frozen?: number } } | null;
}

interface CachedTripoMeta {
  id?: string;
  label?: string;
  genTaskId: string;
  rigTaskId?: string | null;
  prompt: string;
  meshGlbUrl?: string | null;
  riggedGlbUrl?: string | null;
  creditsConsumedGen?: number | null;
  creditsConsumedRig?: number | null;
}

interface CachedBaseHumansMeta {
  male?: CachedTripoMeta | null;
  female?: CachedTripoMeta | null;
}

export const TripoGenerateCard: React.FC<TripoGenerateCardProps> = ({
  onModelReady,
  onStatusMessage,
  onOpenSettings
}) => {
  const [serverStatus, setServerStatus] = useState<ServerTripoStatus | null>(null);
  const [cachedHuman, setCachedHuman] = useState<CachedTripoMeta | null>(null);
  const [cachedBases, setCachedBases] = useState<CachedBaseHumansMeta | null>(null);
  const [prompt, setPrompt] = useState(
    'Realistic athletic human explorer standing in neutral A-pose facing forward, wearing simple base tunic and pants so armor and gear can be equipped, game-ready PBR textures, clean topology'
  );
  const [model, setModel] = useState('v3.1-20260211');
  const [autoRig, setAutoRig] = useState(true);
  const [running, setRunning] = useState(false);
  const [stageText, setStageText] = useState('');
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const checkStatus = async () => {
    try {
      const res = await fetch('/api/providers/tripo3d/status');
      if (res.ok) {
        setServerStatus((await res.json()) as ServerTripoStatus);
      }
    } catch {
      setServerStatus({ configured: false, baseUrl: 'https://openapi.tripo3d.ai/v3', balance: null });
    }
    try {
      const bRes = await fetch('/local-assets/tripo-base-humans-meta.json');
      if (bRes.ok) {
        const bMeta = (await bRes.json()) as CachedBaseHumansMeta;
        setCachedBases(bMeta);
      }
    } catch {
      // no cached base humans yet
    }
    try {
      const mRes = await fetch('/local-assets/tripo-human-meta.json');
      if (mRes.ok) {
        const meta = (await mRes.json()) as CachedTripoMeta;
        if (meta.riggedGlbUrl || meta.meshGlbUrl) {
          setCachedHuman({
            ...meta,
            riggedGlbUrl: meta.riggedGlbUrl ? '/local-assets/tripo-human-rigged.glb' : null,
            meshGlbUrl: meta.meshGlbUrl ? '/local-assets/tripo-human-mesh.glb' : null
          });
        }
      }
    } catch {
      // no cached Tripo3D model yet
    }
  };

  useEffect(() => {
    void checkStatus();
  }, []);

  const pollTask = async (taskId: string, label: string) => {
    for (let attempt = 0; attempt < 120; attempt++) {
      const res = await fetch(`/api/providers/tripo3d/tasks/${encodeURIComponent(taskId)}`);
      const json = (await res.json()) as {
        data?: {
          status?: string;
          progress?: number;
          credits_consumed?: number;
          output?: { riggable?: boolean; rig_type?: string };
        };
        localGlbUrl?: string | null;
        error?: string;
      };
      if (!res.ok) throw new Error(json.error || `Task poll HTTP ${res.status}`);
      const st = json.data?.status ?? 'running';
      const pct = json.data?.progress ?? 0;
      setProgress(pct);
      setStageText(`${label}: ${st} (${pct}%)`);
      if (st === 'success') return json;
      if (st === 'failed' || st === 'cancelled') {
        throw new Error(`Tripo3D ${label} ${st}`);
      }
      await new Promise((r) => setTimeout(r, 2500));
    }
    throw new Error('Timed out waiting for Tripo3D task.');
  };

  const handleGenerate = async () => {
    setError(null);
    setRunning(true);
    setProgress(5);
    setStageText('Submitting Tripo3D v3 generation (approved)...');

    try {
      const genRes = await fetch('/api/providers/tripo3d/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt, model, texture: true, pbr: true, approved: true })
      });
      const genJson = (await genRes.json()) as { data?: { task_id?: string }; error?: string; message?: string };
      if (!genRes.ok || !genJson.data?.task_id) {
        throw new Error(genJson.error || genJson.message || `Tripo3D submit failed (${genRes.status})`);
      }

      const genTaskId = genJson.data.task_id;
      onStatusMessage(`Tripo3D job ${genTaskId} queued...`);
      const finishedGen = await pollTask(genTaskId, '3D Mesh Generation');
      let finalTaskId = genTaskId;
      let finalGlbUrl = finishedGen.localGlbUrl || null;
      let totalCredits = finishedGen.data?.credits_consumed ?? 25;
      let rigged = false;

      if (autoRig) {
        setStageText('Running Tripo3D rig-check...');
        const rcRes = await fetch('/api/providers/tripo3d/rig-check', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ taskId: genTaskId })
        });
        const rcJson = (await rcRes.json()) as { data?: { task_id?: string } };
        let canRig = true;
        if (rcRes.ok && rcJson.data?.task_id) {
          const rcDone = await pollTask(rcJson.data.task_id, 'Rig Check');
          canRig = rcDone.data?.output?.riggable !== false;
        }

        if (canRig) {
          setStageText('Auto-rigging biped skeleton (Mixamo spec)...');
          const rigRes = await fetch('/api/providers/tripo3d/rig', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ taskId: genTaskId, rigType: 'biped', model: 'v3.0-20260909', spec: 'mixamo', approved: true })
          });
          const rigJson = (await rigRes.json()) as { data?: { task_id?: string } };
          if (rigRes.ok && rigJson.data?.task_id) {
            const rigDone = await pollTask(rigJson.data.task_id, 'Biped Auto-Rig');
            if (rigDone.localGlbUrl) {
              finalGlbUrl = rigDone.localGlbUrl;
              finalTaskId = rigJson.data.task_id;
              totalCredits += rigDone.data?.credits_consumed ?? 20;
              rigged = true;
            }
          }
        }
      }

      if (!finalGlbUrl) {
        throw new Error('Tripo3D task completed but no GLB URL was returned.');
      }

      onModelReady({
        glbUrl: finalGlbUrl,
        taskId: finalTaskId,
        prompt,
        creditsConsumed: totalCredits,
        rigged
      });
      setStageText(`Loaded Tripo3D GLB (${totalCredits} credits) — ready to equip gear!`);
      void checkStatus();
    } catch (err) {
      const msg = (err as Error).message;
      setError(msg);
      onStatusMessage(`Tripo3D error: ${msg}`);
    } finally {
      setRunning(false);
    }
  };

  const estCredits = autoRig ? 45 : 25;
  const liveBalance = serverStatus?.balance?.data?.balance;

  return (
    <Card className={cn(serverStatus?.configured && 'border-sky-500/40')}>
      <CardHeader>
        <CardTitle>
          <span className="inline-flex min-w-0 items-center gap-1.5 text-foreground">
            <CloudLightning className="h-3 w-3 shrink-0 text-sky-400" />
            <span className="truncate">Tripo3D Live AI Human</span>
          </span>
          <Button
            variant="ghost"
            size="iconXs"
            onClick={() => void checkStatus()}
            title="Refresh server key status"
            aria-label="Refresh server key status"
          >
            <RefreshCw className="h-3 w-3" />
          </Button>
        </CardTitle>
      </CardHeader>

      <CardContent>
        <div className="flex flex-wrap items-center justify-between gap-1">
          <Badge variant={serverStatus?.configured ? 'success' : 'warning'} className="max-w-full truncate">
            {serverStatus?.configured ? 'Server Key Connected' : 'Waiting for TRIPO3D_API_KEY'}
          </Badge>
          {typeof liveBalance === 'number' && (
            <Badge variant="info" className="tabular-nums">
              Balance: {liveBalance.toLocaleString()} credits
            </Badge>
          )}
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          <Button
            variant="success"
            size="xs"
            className="w-full min-w-0"
            onClick={() => {
              const m = cachedBases?.male;
              onModelReady({
                glbUrl: '/models/tripo-base-male-rigged.glb',
                taskId: m?.rigTaskId || m?.genTaskId || 'bundled-tripo-male-base',
                prompt: m?.prompt || 'Bundled Tripo3D Bald Male Base Human in Briefs (66-bone Mixamo Rig)',
                creditsConsumed: 0,
                rigged: true,
                label: 'Tripo3D Male Base',
                clearGear: true
              });
            }}
            title="Bundled Bald Male Base Human in Briefs (Mixamo Rigged GLB, ready for gear)"
          >
            <CheckCircle2 className="h-3 w-3 shrink-0" />
            <span className="truncate">Male Base</span>
          </Button>
          <Button
            variant="success"
            size="xs"
            className="w-full min-w-0"
            onClick={() => {
              const f = cachedBases?.female;
              onModelReady({
                glbUrl: '/models/tripo-base-female-rigged.glb',
                taskId: f?.rigTaskId || f?.genTaskId || 'bundled-tripo-female-base',
                prompt: f?.prompt || 'Bundled Tripo3D Bald Female Base Human in Bra & Briefs (66-bone Mixamo Rig)',
                creditsConsumed: 0,
                rigged: true,
                label: 'Tripo3D Female Base',
                clearGear: true
              });
            }}
            title="Bundled Bald Female Base Human in Bra & Briefs (Mixamo Rigged GLB, ready for gear)"
          >
            <CheckCircle2 className="h-3 w-3 shrink-0" />
            <span className="truncate">Female Base</span>
          </Button>
        </div>

        {cachedHuman && (
          <Button
            variant="secondary"
            size="xs"
            className="w-full min-w-0 justify-start"
            onClick={() => {
              const url = cachedHuman.riggedGlbUrl || cachedHuman.meshGlbUrl || '';
              if (!url) return;
              onModelReady({
                glbUrl: url,
                taskId: cachedHuman.rigTaskId || cachedHuman.genTaskId,
                prompt: cachedHuman.prompt,
                creditsConsumed: (cachedHuman.creditsConsumedGen ?? 0) + (cachedHuman.creditsConsumedRig ?? 0),
                rigged: Boolean(cachedHuman.riggedGlbUrl),
                label: 'Tripo3D Adventurer'
              });
            }}
          >
            <CheckCircle2 className="h-3 w-3 shrink-0 text-emerald-400" />
            <span className="truncate">
              Load Saved Explorer ({cachedHuman.riggedGlbUrl ? 'Rigged GLB' : 'PBR GLB'})
            </span>
          </Button>
        )}

        <Separator />

        <Textarea
          rows={3}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder="Describe your human character in A-pose..."
          aria-label="Tripo3D character prompt"
        />

        <div className="grid grid-cols-2 gap-1.5">
          <div className="flex min-w-0 flex-col gap-1">
            <Label htmlFor="tripo-model">Tripo v3 Model</Label>
            <NativeSelect id="tripo-model" value={model} onChange={(e) => setModel(e.target.value)}>
              <option value="v3.1-20260211">H3.1 PBR (Recommended)</option>
              <option value="v3.5-20261108">H3.5 Preview</option>
              <option value="P2-20260801">P2 Clean Low-Poly</option>
            </NativeSelect>
          </div>
          <div className="flex min-w-0 flex-col gap-1">
            <Label>Est. Spend</Label>
            <div className="flex h-7 items-center rounded-md border border-border bg-background/80 px-2 text-[11px] font-medium tabular-nums text-amber-300">
              <span className="truncate">
                ~{estCredits} cr (~${(estCredits * 0.01).toFixed(2)})
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 rounded-md border border-border/60 bg-background/45 px-2 py-1.5">
          <Label htmlFor="tripo-autorig" className="cursor-pointer text-[11px] leading-tight text-foreground/90">
            Run Rig-Check + Biped Auto-Rig (+20 credits)
          </Label>
          <Switch id="tripo-autorig" checked={autoRig} onCheckedChange={setAutoRig} />
        </div>

        {serverStatus?.configured ? (
          <Button
            variant="default"
            size="sm"
            className="w-full min-w-0"
            disabled={running}
            onClick={() => void handleGenerate()}
          >
            {running ? (
              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
            ) : (
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
            )}
            <span className="truncate">
              {running ? stageText || 'Generating...' : `Approve & Generate Human (~${estCredits} cr)`}
            </span>
          </Button>
        ) : (
          <div className="flex flex-col gap-1.5">
            <div className="flex items-start gap-1.5 rounded-md border border-amber-500/35 bg-amber-500/10 px-2 py-1.5 text-[11px] leading-snug text-amber-300">
              <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>Save your Tripo3D key via the secure credential prompt in chat (stays server-side, never in browser).</span>
            </div>
            <Button variant="outline" size="xs" className="w-full" onClick={onOpenSettings}>
              Inspect Tripo3D Adapter Settings
            </Button>
          </div>
        )}

        {running && (
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-secondary">
            <div
              className="h-full bg-sky-400 transition-all duration-300"
              style={{ width: `${Math.max(6, progress)}%` }}
            />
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
