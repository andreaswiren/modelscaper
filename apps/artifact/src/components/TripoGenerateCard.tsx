import React, { useEffect, useState } from 'react';
import { CheckCircle2, CloudLightning, Loader2, RefreshCw, ShieldAlert } from 'lucide-react';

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
    <div className="ms-section" style={{ borderColor: serverStatus?.configured ? 'rgba(56,189,248,0.45)' : '#22304f' }}>
      <div className="ms-section-title">
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
          <CloudLightning size={13} color="#38bdf8" /> Tripo3D Live AI Human
        </span>
        <button className="ms-btn ms-btn-sm" onClick={() => void checkStatus()} title="Refresh server key status">
          <RefreshCw size={11} />
        </button>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: 11 }}>
        <span className={`ms-badge ${serverStatus?.configured ? 'green' : 'amber'}`}>
          {serverStatus?.configured ? 'Server Key Connected' : 'Waiting for TRIPO3D_API_KEY'}
        </span>
        {typeof liveBalance === 'number' && (
          <span className="ms-badge cyan">Balance: {liveBalance.toLocaleString()} credits</span>
        )}
      </div>

      {(cachedBases?.male || cachedBases?.female) && (
        <div className="ms-grid-2">
          {cachedBases.male && (
            <button
              className="ms-btn success ms-btn-sm"
              onClick={() => {
                const m = cachedBases.male!;
                const url = m.riggedGlbUrl || m.meshGlbUrl || '';
                if (!url) return;
                onModelReady({
                  glbUrl: url,
                  taskId: m.rigTaskId || m.genTaskId,
                  prompt: m.prompt,
                  creditsConsumed: (m.creditsConsumedGen ?? 0) + (m.creditsConsumedRig ?? 0),
                  rigged: Boolean(m.riggedGlbUrl),
                  label: 'Tripo3D Male Base',
                  clearGear: true
                });
              }}
              title="Bald Male Base Human in Briefs (Mixamo Rigged GLB, ready for gear)"
            >
              <CheckCircle2 size={12} /> Male Base (Briefs)
            </button>
          )}
          {cachedBases.female && (
            <button
              className="ms-btn success ms-btn-sm"
              onClick={() => {
                const f = cachedBases.female!;
                const url = f.riggedGlbUrl || f.meshGlbUrl || '';
                if (!url) return;
                onModelReady({
                  glbUrl: url,
                  taskId: f.rigTaskId || f.genTaskId,
                  prompt: f.prompt,
                  creditsConsumed: (f.creditsConsumedGen ?? 0) + (f.creditsConsumedRig ?? 0),
                  rigged: Boolean(f.riggedGlbUrl),
                  label: 'Tripo3D Female Base',
                  clearGear: true
                });
              }}
              title="Bald Female Base Human in Bra & Briefs (Mixamo Rigged GLB, ready for gear)"
            >
              <CheckCircle2 size={12} /> Female Base (Bra)
            </button>
          )}
        </div>
      )}

      {cachedHuman && (
        <button
          className="ms-btn ms-btn-sm"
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
          <CheckCircle2 size={13} /> Load Saved Explorer ({cachedHuman.riggedGlbUrl ? 'Rigged GLB' : 'PBR GLB'})
        </button>
      )}

      <textarea
        className="ms-textarea"
        rows={3}
        value={prompt}
        onChange={(e) => setPrompt(e.target.value)}
        placeholder="Describe your human character in A-pose..."
      />

      <div className="ms-grid-2">
        <div className="ms-field">
          <label>Tripo v3 Model</label>
          <select className="ms-select" value={model} onChange={(e) => setModel(e.target.value)}>
            <option value="v3.1-20260211">H3.1 PBR (Recommended)</option>
            <option value="v3.5-20261108">H3.5 Preview</option>
            <option value="P2-20260801">P2 Clean Low-Poly</option>
          </select>
        </div>
        <div className="ms-field">
          <label>Est. Spend</label>
          <div style={{ padding: '6px 8px', borderRadius: 7, background: '#0a101f', border: '1px solid #22304f', fontSize: 11.5, color: '#fcd34d' }}>
            ~{estCredits} credits (~${(estCredits * 0.01).toFixed(2)})
          </div>
        </div>
      </div>

      <label style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 11.5, cursor: 'pointer' }}>
        <input type="checkbox" checked={autoRig} onChange={(e) => setAutoRig(e.target.checked)} />
        Run Rig-Check + Biped Auto-Rig (+20 credits)
      </label>

      {serverStatus?.configured ? (
        <button className="ms-btn primary" disabled={running} onClick={() => void handleGenerate()}>
          {running ? <Loader2 size={13} className="spin" /> : <CheckCircle2 size={13} />}
          {running ? stageText || 'Generating...' : `Approve & Generate Human (~${estCredits} cr)`}
        </button>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div style={{ fontSize: 11, color: '#fcd34d', display: 'flex', gap: 5, alignItems: 'flex-start' }}>
            <ShieldAlert size={13} style={{ flexShrink: 0, marginTop: 1 }} />
            <span>Save your Tripo3D key via the secure credential prompt in chat (stays server-side, never in browser).</span>
          </div>
          <button className="ms-btn ms-btn-sm" onClick={onOpenSettings}>
            Inspect Tripo3D Adapter Settings
          </button>
        </div>
      )}

      {running && (
        <div style={{ width: '100%', height: 6, borderRadius: 99, background: '#0a101f', overflow: 'hidden' }}>
          <div style={{ width: `${Math.max(6, progress)}%`, height: '100%', background: '#38bdf8', transition: 'width 0.3s ease' }} />
        </div>
      )}

      {error && (
        <div style={{ fontSize: 11, color: '#fca5a5', background: 'rgba(239,68,68,0.14)', padding: '6px 8px', borderRadius: 6 }}>
          {error}
        </div>
      )}
    </div>
  );
};
