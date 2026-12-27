import React, { useEffect, useState } from 'react';
import { CheckCircle2, Loader2, RefreshCw, Smile, Sparkles, User } from 'lucide-react';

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
    <div className="ms-section" style={{ borderColor: 'rgba(16,185,129,0.45)' }}>
      <div className="ms-section-title">
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
          <Sparkles size={13} color="#10b981" /> Google GNM (Built-in Body &amp; Face)
        </span>
        <button className="ms-btn ms-btn-sm" onClick={() => void checkStatus()} title="Refresh GNM status">
          <RefreshCw size={11} />
        </button>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 4 }}>
        <span className={`ms-badge ${status?.available ? 'green' : 'amber'}`}>
          {status?.available ? 'Built-in Engine Ready (No API Key)' : 'Checking Built-in GNM...'}
        </span>
        <span className="ms-badge cyan">Apache 2.0 · Local CPU · 6 Morphs</span>
      </div>

      <div className="ms-grid-2">
        <button
          className="ms-btn success ms-btn-sm"
          onClick={() => handleLoadCached('body')}
          title="Load Google GNM Body V4 (37k verts, 64 joints, 6 facial blendshapes)"
        >
          <User size={12} /> GNM Body V4
        </button>
        <button
          className="ms-btn success ms-btn-sm"
          onClick={() => handleLoadCached('head')}
          title="Load Google GNM Head V4 (17.8k verts, eyes/teeth/tongue, 6 facial blendshapes)"
        >
          <Smile size={12} /> GNM Head V4
        </button>
      </div>

      <div className="ms-grid-2">
        <div className="ms-field">
          <label>Variant</label>
          <select
            className="ms-select"
            value={variant}
            onChange={(e) => setVariant(e.target.value as 'body' | 'head')}
          >
            <option value="body">Full Body + Face (V4)</option>
            <option value="head">Detailed Head + Eyes (V4)</option>
          </select>
        </div>
        <div className="ms-field">
          <label>Identity Seed</label>
          <div style={{ display: 'flex', gap: 4 }}>
            <input
              type="number"
              className="ms-input"
              value={seed}
              min={0}
              max={99999}
              onChange={(e) => setSeed(Number(e.target.value))}
            />
            <button
              className="ms-btn ms-btn-sm"
              onClick={() => setSeed(Math.floor(Math.random() * 9000) + 1)}
              title="Randomize GNM identity"
            >
              🎲
            </button>
          </div>
        </div>
      </div>

      <div className="ms-grid-2">
        <div className="ms-field">
          <label>Height ({heightScale.toFixed(2)}×)</label>
          <input
            type="range"
            className="ms-range"
            min={0.82}
            max={1.2}
            step={0.02}
            value={heightScale}
            onChange={(e) => setHeightScale(Number(e.target.value))}
          />
        </div>
        <div className="ms-field">
          <label>Base Expression</label>
          <select className="ms-select" value={expression} onChange={(e) => setExpression(e.target.value)}>
            <option value="neutral">Neutral</option>
            <option value="happy">Happy</option>
            <option value="sad">Sad</option>
            <option value="angry">Angry</option>
            <option value="surprised">Surprised</option>
            <option value="jawOpen">Jaw Open</option>
            <option value="blink">Blink</option>
          </select>
        </div>
      </div>

      <button className="ms-btn primary ms-btn-sm" disabled={generating} onClick={() => void handleGenerateCustom()}>
        {generating ? <Loader2 size={13} className="spin" /> : <CheckCircle2 size={13} />}
        {generating ? 'Synthesizing GNM Mesh...' : `Generate Parametric GNM ${variant === 'body' ? 'Body' : 'Head'}`}
      </button>

      <div style={{ fontSize: 10.5, color: '#94a3b8' }}>
        Supports live Rig &amp; Face expressions, Blink, and EN/SV Lip Sync via embedded glTF morph targets.
      </div>

      {error && (
        <div style={{ fontSize: 11, color: '#fca5a5', background: 'rgba(239,68,68,0.14)', padding: '6px 8px', borderRadius: 6 }}>
          {error}
        </div>
      )}
    </div>
  );
};
