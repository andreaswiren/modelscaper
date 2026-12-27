import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Box,
  Castle,
  CheckCircle2,
  ClipboardCopy,
  Download,
  Film,
  Gamepad2,
  History,
  Layers,
  Mic,
  Pause,
  Play,
  Plug,
  Send,
  Settings,
  ShieldCheck,
  Shirt,
  Sliders,
  Smartphone,
  Smile,
  Sparkles,
  Swords,
  Terminal,
  Upload,
  Zap
} from 'lucide-react';
import {
  createDefaultAssetSpec,
  ENGINE_PROFILES,
  type ApprovalCard,
  type AssetCategory,
  type AssetSpec,
  type ClipVariant,
  type DungeonTheme,
  type EngineProfileId,
  type ExpressionId,
  type GoreLevel,
  type HandPoseId,
  type JointLimitProfile,
  type PerformanceMetrics,
  type ProjectDirection
} from '@modelscaper/schema';
import {
  createDefaultProviderRegistry,
  createInitialProviderConfigs,
  DEFAULT_BUDGET_POLICY,
  type BudgetPolicy,
  type ProviderInstanceConfig
} from '@modelscaper/providers';
import { HAND_POSE_PRESETS, PHASE1_LOOKS, PHASE1_THEMES, runAutomaticQA } from '@modelscaper/core';
import {
  ALL_CLIPS,
  generateLipSyncFromText,
  PHASE1_HUMANOID_CLIPS,
  PHASE1_QUADRUPED_CLIPS,
  solveLipSyncFromAudioBuffer,
  type LipSyncTrack
} from '@modelscaper/motion';
import {
  buildPackageManifest,
  exportObjectToGLB,
  exportObjectToSTL,
  triggerBlobDownload,
  type ExportTargetId
} from '@modelscaper/export';
import { executeStudioCommand, type AssistantToolCallLog } from '@modelscaper/assistant';
import {
  StudioViewport,
  type IkOverrides,
  type StudioViewportHandle,
  type ViewportOverlayState
} from './components/StudioViewport';
import { ProviderSettingsModal } from './components/ProviderSettingsModal';
import { TwoDPanel } from './components/TwoDPanel';
import { ApprovalCanvasPanel } from './components/ApprovalCanvasPanel';
import { GearWardrobePanel } from './components/GearWardrobePanel';
import { TripoGenerateCard } from './components/TripoGenerateCard';
import { MobileStudioView } from './components/MobileStudioView';
import {
  buildProjectBackup,
  loadAllVersionSnapshots,
  loadKv,
  saveKv,
  saveVersionSnapshot,
  type AssetVersionSnapshot
} from './storage';

type LeftTab = 'create' | 'gear' | 'rig' | 'clips' | 'dungeon' | 'speech' | '2d';
type RightTab = 'qa' | 'library' | 'approval' | 'assistant';

const ASSET_CATEGORIES: { id: AssetCategory; label: string }[] = [
  { id: 'character_humanoid', label: 'Humanoid Rig' },
  { id: 'character_quadruped', label: 'Wolf Quadruped' },
  { id: 'dungeon', label: '5-Room Dungeon' },
  { id: 'tree', label: 'Seeded Tree' },
  { id: 'grass_field', label: 'Reactive Grass' },
  { id: 'weapon', label: 'Sword Weapon' },
  { id: 'door', label: 'Animated Door' },
  { id: 'house', label: 'Walkable House' },
  { id: 'wall', label: 'Modular Wall' },
  { id: 'stone', label: 'Boulder Stone' },
  { id: 'cart', label: 'Rolling Cart' }
];

const EXPRESSIONS: ExpressionId[] = [
  'neutral',
  'happy',
  'sad',
  'angry',
  'afraid',
  'surprised',
  'disgusted',
  'pain',
  'effort',
  'smirk',
  'focused',
  'tired',
  'dead'
];

export const App: React.FC = () => {
  const registry = useMemo(() => createDefaultProviderRegistry(), []);
  const viewportRef = useRef<StudioViewportHandle | null>(null);

  const [spec, setSpec] = useState<AssetSpec>(() => createDefaultAssetSpec());
  const [leftTab, setLeftTab] = useState<LeftTab>('create');
  const [rightTab, setRightTab] = useState<RightTab>('qa');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [statusBanner, setStatusBanner] = useState<string>('ModelScaper Local Engine active — zero credits spent.');
  const [isSmallScreen, setIsSmallScreen] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth <= 820 : false
  );
  const [uiMode, setUiMode] = useState<'auto' | 'desktop' | 'mobile'>(() => {
    if (typeof window !== 'undefined') {
      const q = new URLSearchParams(window.location.search).get('view');
      if (q === 'mobile') return 'mobile';
      if (q === 'desktop') return 'desktop';
    }
    return 'auto';
  });

  useEffect(() => {
    const onResize = () => setIsSmallScreen(window.innerWidth <= 820);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const showMobileUi = uiMode === 'mobile' || (uiMode === 'auto' && isSmallScreen);

  // External providers & budgets persisted in IndexedDB
  const [providers, setProviders] = useState<ProviderInstanceConfig[]>(() => createInitialProviderConfigs(registry));
  const [budgetPolicy, setBudgetPolicy] = useState<BudgetPolicy>(DEFAULT_BUDGET_POLICY);

  // Playback & clip variant state
  const [playing, setPlaying] = useState(true);
  const [currentTime, setCurrentTime] = useState(0);
  const [scrubTime, setScrubTime] = useState<number | null>(null);
  const [clipSearch, setClipSearch] = useState('');
  const [clipVariant, setClipVariant] = useState<ClipVariant>({
    id: 'var-default',
    name: 'Default',
    baseClipId: 'idle',
    speed: 1,
    strideLength: 1,
    armSpread: 1,
    posture: 0,
    energy: 1,
    stanceWidth: 1,
    mirror: false,
    inPlace: true
  });
  const [savedVariants, setSavedVariants] = useState<ClipVariant[]>([]);

  // Viewport overlays & IK
  const [overlays, setOverlays] = useState<ViewportOverlayState>({
    wireframe: false,
    skeleton: false,
    weights: false,
    jointLimits: false,
    playMode: false,
    showDungeonAroundChar: false,
    stressTestCount: 1,
    eyeTarget: [0, 1.65, 3.0],
    blinkAmount: 0,
    toeLeftDeg: 0,
    toeRightDeg: 0,
    doorOpen: false,
    chestOpen: false,
    leverPulled: false
  });

  const [ik, setIk] = useState<IkOverrides>({
    enabled: false,
    rightHandTarget: [-0.35, 1.35, 0.45],
    leftHandTarget: [0.35, 1.35, 0.45]
  });

  // Speech & Lip Sync
  const [speechLang, setSpeechLang] = useState<'en' | 'sv'>('en');
  const [speechText, setSpeechText] = useState('Stand ready! The northern gate opens at dusk.');
  const [lipSyncTrack, setLipSyncTrack] = useState<LipSyncTrack>(() =>
    generateLipSyncFromText('Stand ready! The northern gate opens at dusk.', 'en')
  );
  const [lipSyncPlaying, setLipSyncPlaying] = useState(false);

  // Metrics, QA, Version History, Approval Canvas & Assistant
  const [metrics, setMetrics] = useState<PerformanceMetrics>({
    triangles: 4200,
    vertices: 2600,
    bones: 52,
    maxInfluencesPerVertex: 4,
    blendShapes: 52,
    materials: 6,
    drawCalls: 18,
    estimatedGpuMemoryMb: 12.4,
    estimatedPackageSizeKb: 240,
    fps: 60,
    frameTimeMs: 16.6,
    slowest1PercentFps: 58,
    instanceCount: 1,
    profileStatus: 'pass'
  });

  const [versions, setVersions] = useState<AssetVersionSnapshot[]>([]);
  const [approvalCards, setApprovalCards] = useState<ApprovalCard[]>([]);
  const [direction, setDirection] = useState<ProjectDirection>({
    version: 1,
    lockedLook: null,
    lockedProportions: null,
    lockedTheme: null,
    goreLevel: 'off',
    palette: ['#38bdf8', '#f59e0b', '#10b981', '#1e293b'],
    rules: [],
    updatedAt: new Date().toISOString()
  });

  const [assistantInput, setAssistantInput] = useState('');
  const [assistantLog, setAssistantLog] = useState<{ role: 'user' | 'studio'; text: string; calls?: AssistantToolCallLog[] }[]>([
    {
      role: 'studio',
      text: 'Deterministic Tool Runner ready (non-AI local mode; runs the exact MCP tool schema). Try: "make a stocky anime dwarf smith with greatsword and combo", "cyberpunk dungeon", "switch to wolf", or "open provider settings".'
    }
  ]);

  const [exportTarget, setExportTarget] = useState<ExportTargetId>('godot');
  const [useImperial, setUseImperial] = useState(false);

  // Load persisted IndexedDB state on mount
  useEffect(() => {
    (async () => {
      const [loadedVersions, loadedProviders, loadedBudget, loadedCards, loadedDir, loadedVars] = await Promise.all([
        loadAllVersionSnapshots(),
        loadKv<ProviderInstanceConfig[] | null>('providers', null),
        loadKv<BudgetPolicy>('budget_policy', DEFAULT_BUDGET_POLICY),
        loadKv<ApprovalCard[]>('approval_cards', []),
        loadKv<ProjectDirection | null>('direction', null),
        loadKv<ClipVariant[]>('clip_variants', [])
      ]);
      if (loadedVersions.length > 0) setVersions(loadedVersions);
      if (loadedProviders && loadedProviders.length > 0) setProviders(loadedProviders);
      setBudgetPolicy(loadedBudget);
      setApprovalCards(loadedCards);
      if (loadedDir) setDirection(loadedDir);
      setSavedVariants(loadedVars);
    })();
  }, []);

  // Commit version snapshot helper
  const commitSpecChange = (patch: Partial<AssetSpec>, reason: string) => {
    setSpec((prev) => {
      const next: AssetSpec = {
        ...prev,
        ...patch,
        version: prev.version + 1,
        parentVersionId: `${prev.id}_v${prev.version}`,
        updatedAt: new Date().toISOString()
      };
      const snap: AssetVersionSnapshot = {
        versionId: `${next.id}_v${next.version}_${Date.now()}`,
        assetId: next.id,
        version: next.version,
        parentVersionId: next.parentVersionId,
        reason,
        spec: next,
        thumbnailDataUrl: viewportRef.current?.captureThumbnail(180, 120),
        createdAt: next.updatedAt
      };
      setVersions((v) => [snap, ...v].slice(0, 40));
      void saveVersionSnapshot(snap);
      return next;
    });
  };

  const qaReport = useMemo(
    () => runAutomaticQA(spec, metrics, viewportRef.current?.getActiveBones()),
    [spec, metrics]
  );

  const visibleClips = useMemo(() => {
    const base = spec.category === 'character_quadruped' ? PHASE1_QUADRUPED_CLIPS : PHASE1_HUMANOID_CLIPS;
    if (!clipSearch.trim()) return base;
    const q = clipSearch.toLowerCase();
    return base.filter(
      (c) => c.name.toLowerCase().includes(q) || c.group.toLowerCase().includes(q) || c.tags.some((t) => t.includes(q))
    );
  }, [spec.category, clipSearch]);

  const activeClip = useMemo(
    () => ALL_CLIPS.find((c) => c.id === spec.activeClipId) ?? PHASE1_HUMANOID_CLIPS[0],
    [spec.activeClipId]
  );

  const enabledExternalCount = providers.filter((p) => p.enabled && p.adapterId !== 'local_procedural').length;

  const handleExportGLB = async () => {
    const obj = viewportRef.current?.getActiveExportObject();
    if (!obj) return;
    try {
      const blob = await exportObjectToGLB(obj);
      triggerBlobDownload(blob, `${spec.name.toLowerCase().replace(/\s+/g, '_')}_v${spec.version}.glb`);
      setStatusBanner(`Exported GLB (${(blob.size / 1024).toFixed(1)} KB) — Y-up, +Z forward, metres.`);
    } catch (err) {
      setStatusBanner(`GLB export failed: ${(err as Error).message}`);
    }
  };

  const handleExportSTL = () => {
    const obj = viewportRef.current?.getActiveExportObject();
    if (!obj) return;
    const blob = exportObjectToSTL(obj);
    triggerBlobDownload(blob, `${spec.name.toLowerCase().replace(/\s+/g, '_')}_v${spec.version}.stl`);
    setStatusBanner('Exported STL solid (note: STL stores geometry only, no color/materials).');
  };

  const handleExportPackageManifest = () => {
    const manifest = buildPackageManifest(spec, exportTarget, metrics, qaReport);
    triggerBlobDownload(
      new Blob([JSON.stringify(manifest, null, 2)], { type: 'application/json' }),
      `${spec.name.toLowerCase().replace(/\s+/g, '_')}_${exportTarget}_manifest.json`
    );
    setStatusBanner(`Exported ${exportTarget.toUpperCase()} package manifest & CREDITS.json.`);
  };

  const handleCopySpec = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(spec, null, 2));
      setStatusBanner('Copied AssetSpec JSON to clipboard.');
    } catch {
      triggerBlobDownload(new Blob([JSON.stringify(spec, null, 2)], { type: 'application/json' }), 'assetspec.json');
      setStatusBanner('Downloaded AssetSpec JSON.');
    }
  };

  const handleAutoFixQA = () => {
    const profile = ENGINE_PROFILES[spec.engineProfile];
    commitSpecChange(
      {
        style: { ...spec.style, detailLevel: 'standard' },
        triangleTarget: Math.min(spec.triangleTarget, profile.recommendedTrianglesLod0),
        jointLimitProfile: 'anatomical'
      },
      'Auto-Optimize QA Fix (Detail Level + Target Budget + Anatomical Limits)'
    );
    setStatusBanner('Created new optimized version to satisfy engine profile & QA gates.');
  };

  const handleAudioUpload = async (file: File) => {
    try {
      const arrayBuf = await file.arrayBuffer();
      const audioCtx = new AudioContext();
      const decoded = await audioCtx.decodeAudioData(arrayBuf);
      const solved = solveLipSyncFromAudioBuffer(decoded, file.name);
      setLipSyncTrack(solved);
      setLipSyncPlaying(true);
      setStatusBanner(`Solved ${solved.frames.length} viseme frames from "${file.name}" in browser.`);
    } catch (err) {
      setStatusBanner(`Audio decode error: ${(err as Error).message}`);
    }
  };

  const handleSpeakLine = () => {
    const track = generateLipSyncFromText(speechText, speechLang, 1.0);
    setLipSyncTrack(track);
    setLipSyncPlaying(true);
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(speechText);
      utter.lang = speechLang === 'sv' ? 'sv-SE' : 'en-US';
      utter.onend = () => setLipSyncPlaying(false);
      window.speechSynthesis.speak(utter);
    }
    setStatusBanner(`Playing ${speechLang === 'sv' ? 'Swedish' : 'English'} lip-sync track (${track.frames.length} visemes).`);
  };

  const handleRunAssistant = async (e: React.FormEvent) => {
    e.preventDefault();
    const cmd = assistantInput.trim();
    if (!cmd) return;
    setAssistantInput('');
    setAssistantLog((prev) => [...prev, { role: 'user', text: cmd }]);
    const res = await executeStudioCommand(cmd, {
      getSpec: () => spec,
      updateSpec: (patch, reason) => commitSpecChange(patch, reason),
      setActiveTab: (t) => setLeftTab(t as LeftTab),
      triggerImpact: (part, force) => viewportRef.current?.triggerImpact(part, force),
      openProviderSettings: () => setSettingsOpen(true),
      exportGlb: handleExportGLB
    });
    setAssistantLog((prev) => [...prev, { role: 'studio', text: res.reply, calls: res.toolCalls }]);
  };

  const formatMeasure = (m: number) => (useImperial ? `${(m * 3.28084).toFixed(2)} ft` : `${m.toFixed(2)} m`);

  if (showMobileUi) {
    return (
      <>
        <MobileStudioView
          isSmallScreen={isSmallScreen}
          viewportRef={viewportRef}
          spec={spec}
          clipVariant={clipVariant}
          overlays={overlays}
          ik={ik}
          playing={playing}
          scrubTime={scrubTime}
          lipSyncTrack={lipSyncTrack}
          lipSyncPlaying={lipSyncPlaying}
          metrics={metrics}
          qaReport={qaReport}
          providersCount={providers.length}
          statusBanner={statusBanner}
          onTimeUpdate={setCurrentTime}
          onMetricsUpdate={setMetrics}
          onCommitSpec={commitSpecChange}
          onUpdateOverlays={setOverlays}
          onTogglePlay={() => {
            setScrubTime(null);
            setPlaying((p) => !p);
          }}
          onOpenSettings={() => setSettingsOpen(true)}
          onExportGLB={() => void handleExportGLB()}
          onExportSTL={handleExportSTL}
          onSwitchToDesktop={() => setUiMode('desktop')}
          onStatusMessage={setStatusBanner}
        />
        <ProviderSettingsModal
          open={settingsOpen}
          onClose={() => setSettingsOpen(false)}
          registry={registry}
          providers={providers}
          onChangeProviders={(next) => {
            setProviders(next);
            void saveKv('providers', next);
          }}
          budgetPolicy={budgetPolicy}
          onChangeBudgetPolicy={(next) => {
            setBudgetPolicy(next);
            void saveKv('budget_policy', next);
          }}
        />
      </>
    );
  }

  return (
    <div className="ms-shell">
      {/* TOP BAR */}
      <header className="ms-topbar">
        <div className="ms-brand">
          <div className="ms-brand-badge">
            <Box size={15} color="#fff" />
          </div>
          <span>ModelScaper</span>
          <span className="ms-badge cyan">Studio v0.1</span>
          <span style={{ fontSize: 11.5, color: '#94a3b8', fontWeight: 400, marginLeft: 4 }}>
            {spec.name} · v{spec.version}
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexWrap: 'wrap' }}>
          <button
            className="ms-btn ms-btn-sm"
            onClick={() => setUiMode('mobile')}
            title="Switch to parallel Mobile Interface (Touch Orbit + Bottom Sheet)"
          >
            <Smartphone size={13} /> Mobile UI
          </button>

          <button
            className={`ms-btn ms-btn-sm ${overlays.playMode ? 'success' : ''}`}
            onClick={() => {
              const nextPlay = !overlays.playMode;
              setOverlays((o) => ({ ...o, playMode: nextPlay, showDungeonAroundChar: nextPlay }));
              if (nextPlay && spec.category !== 'character_humanoid') {
                commitSpecChange({ category: 'character_humanoid' }, 'Enter Play Mode');
              }
              setStatusBanner(
                nextPlay
                  ? 'Play Mode active: WASD move, Shift sprint, Space jump, C crouch, F sword slash, E interact.'
                  : 'Returned to Studio Edit camera.'
              );
            }}
          >
            <Gamepad2 size={13} /> {overlays.playMode ? 'Exit Play Mode' : 'Play Mode'}
          </button>

          <button className="ms-btn ms-btn-sm" onClick={handleCopySpec} title="Copy AssetSpec JSON">
            <ClipboardCopy size={13} /> Spec JSON
          </button>

          <button className="ms-btn ms-btn-sm primary" onClick={handleExportGLB}>
            <Download size={13} /> Export GLB
          </button>

          <button
            className="ms-btn ms-btn-sm"
            onClick={() => setSettingsOpen(true)}
            style={{ borderColor: '#38bdf8', background: 'rgba(56, 189, 248, 0.14)', color: '#e0f2fe' }}
          >
            <Settings size={13} />
            Providers & Settings
            <span className="ms-badge cyan">{providers.length}</span>
            {enabledExternalCount > 0 && <span className="ms-badge green">{enabledExternalCount} Ext</span>}
          </button>
        </div>
      </header>

      {/* MAIN 3-COLUMN STUDIO */}
      <div className="ms-main">
        {/* LEFT SIDEBAR */}
        <aside className="ms-sidebar">
          <div className="ms-tabs">
            <button className={`ms-tab ${leftTab === 'create' ? 'active' : ''}`} onClick={() => setLeftTab('create')}>
              <Box size={12} /> Create
            </button>
            <button className={`ms-tab ${leftTab === 'gear' ? 'active' : ''}`} onClick={() => setLeftTab('gear')}>
              <Shirt size={12} /> Gear
            </button>
            <button className={`ms-tab ${leftTab === 'rig' ? 'active' : ''}`} onClick={() => setLeftTab('rig')}>
              <Sliders size={12} /> Rig & Face
            </button>
            <button className={`ms-tab ${leftTab === 'clips' ? 'active' : ''}`} onClick={() => setLeftTab('clips')}>
              <Film size={12} /> Motion
            </button>
            <button className={`ms-tab ${leftTab === 'dungeon' ? 'active' : ''}`} onClick={() => setLeftTab('dungeon')}>
              <Castle size={12} /> Dungeon
            </button>
            <button className={`ms-tab ${leftTab === 'speech' ? 'active' : ''}`} onClick={() => setLeftTab('speech')}>
              <Mic size={12} /> Speech
            </button>
            <button className={`ms-tab ${leftTab === '2d' ? 'active' : ''}`} onClick={() => setLeftTab('2d')}>
              <Sparkles size={12} /> 2D & FX
            </button>
          </div>

          <div className="ms-panel-body">
            {leftTab === 'create' && (
              <>
                <TripoGenerateCard
                  onModelReady={({ glbUrl, taskId, prompt, creditsConsumed, rigged }) => {
                    commitSpecChange(
                      {
                        name: rigged ? 'Tripo3D Rigged Human' : 'Tripo3D Human',
                        category: 'character_humanoid',
                        engine: 'provider',
                        providerId: 'tripo3d',
                        externalGlbUrl: glbUrl,
                        externalTaskId: taskId,
                        externalPrompt: prompt
                      },
                      `Generated via Tripo3D (${creditsConsumed ?? '?'} credits)`
                    );
                    setStatusBanner(
                      `Loaded Tripo3D human (${rigged ? 'auto-rigged Mixamo biped' : 'static mesh'}) — open Gear tab to equip armor, backpack, gloves, shoes & weapons!`
                    );
                  }}
                  onStatusMessage={setStatusBanner}
                  onOpenSettings={() => setSettingsOpen(true)}
                />

                <div className="ms-section">
                  <div className="ms-section-title">
                    <span>Local Procedural Assets</span>
                    <button
                      className="ms-btn ms-btn-sm"
                      onClick={() => commitSpecChange({ seed: Math.floor(Math.random() * 9999) }, 'Randomize Seed')}
                    >
                      Seed #{spec.seed}
                    </button>
                  </div>
                  {spec.externalGlbUrl && (
                    <button
                      className="ms-btn ms-btn-sm active"
                      onClick={() =>
                        commitSpecChange(
                          { externalGlbUrl: null, externalTaskId: null, engine: 'local_procedural', providerId: null, name: 'Hero Ranger' },
                          'Return to Local Procedural Humanoid'
                        )
                      }
                    >
                      Switch Back to Local Procedural Rig
                    </button>
                  )}
                  <div className="ms-grid-2">
                    {ASSET_CATEGORIES.map((cat) => (
                      <button
                        key={cat.id}
                        className={`ms-btn ms-btn-sm ${!spec.externalGlbUrl && spec.category === cat.id ? 'active' : ''}`}
                        onClick={() => {
                          const defaultClip = cat.id === 'character_quadruped' ? 'quad_trot' : 'idle';
                          commitSpecChange(
                            { category: cat.id, name: cat.label, activeClipId: defaultClip, externalGlbUrl: null, engine: 'local_procedural' },
                            `Switch to ${cat.label}`
                          );
                        }}
                        style={{ justifyContent: 'flex-start' }}
                      >
                        {cat.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="ms-section">
                  <div className="ms-section-title">
                    <span>Style Gallery (6 Live Looks)</span>
                  </div>
                  <div className="ms-grid-2">
                    {PHASE1_LOOKS.map((look) => (
                      <button
                        key={look.id}
                        className={`ms-btn ms-btn-sm ${spec.style.look === look.id ? 'active' : ''}`}
                        onClick={() =>
                          commitSpecChange(
                            {
                              style: {
                                ...spec.style,
                                look: look.id,
                                shadeSteps: look.defaultShadeSteps,
                                outlineWidth: look.defaultOutlineWidth,
                                outlineColor: look.defaultOutlineColor
                              }
                            },
                            `Look: ${look.label}`
                          )
                        }
                        title={look.shortDesc}
                      >
                        {look.label}
                      </button>
                    ))}
                  </div>

                  <div className="ms-grid-2">
                    <div className="ms-field">
                      <label>Proportions</label>
                      <select
                        className="ms-select"
                        value={spec.style.proportions}
                        onChange={(e) =>
                          commitSpecChange(
                            { style: { ...spec.style, proportions: e.target.value as AssetSpec['style']['proportions'] } },
                            `Proportions: ${e.target.value}`
                          )
                        }
                      >
                        <option value="real">Real (1:7.5)</option>
                        <option value="heroic">Heroic (1:8)</option>
                        <option value="chibi">Chibi (1:3)</option>
                      </select>
                    </div>
                    <div className="ms-field">
                      <label>Detail Level</label>
                      <select
                        className="ms-select"
                        value={spec.style.detailLevel}
                        onChange={(e) =>
                          commitSpecChange(
                            { style: { ...spec.style, detailLevel: e.target.value as AssetSpec['style']['detailLevel'] } },
                            `Detail Level: ${e.target.value}`
                          )
                        }
                      >
                        <option value="hero">Hero (Fingers+Toes)</option>
                        <option value="standard">Standard</option>
                        <option value="crowd">Crowd (Low Bone)</option>
                      </select>
                    </div>
                  </div>

                  <div className="ms-field">
                    <label>
                      <span>Triangle Target (LOD0)</span>
                      <span>{spec.triangleTarget.toLocaleString()} tris</span>
                    </label>
                    <input
                      className="ms-range"
                      type="range"
                      min={1500}
                      max={45000}
                      step={500}
                      value={spec.triangleTarget}
                      onChange={(e) => setSpec((s) => ({ ...s, triangleTarget: Number(e.target.value) }))}
                    />
                  </div>

                  <div className="ms-grid-2">
                    <div className="ms-field">
                      <label>
                        <span>Outline</span>
                        <span>{spec.style.outlineWidth.toFixed(1)}</span>
                      </label>
                      <input
                        className="ms-range"
                        type="range"
                        min={0}
                        max={3.5}
                        step={0.1}
                        value={spec.style.outlineWidth}
                        onChange={(e) =>
                          setSpec((s) => ({ ...s, style: { ...s.style, outlineWidth: Number(e.target.value) } }))
                        }
                      />
                    </div>
                    <div className="ms-field">
                      <label>Stepped Anim FPS</label>
                      <select
                        className="ms-select"
                        value={spec.style.steppedFps}
                        onChange={(e) =>
                          setSpec((s) => ({
                            ...s,
                            style: { ...s.style, steppedFps: Number(e.target.value) as 0 | 8 | 12 | 15 }
                          }))
                        }
                      >
                        <option value={0}>Smooth 60 fps</option>
                        <option value={8}>Stepped 8 fps</option>
                        <option value={12}>Stepped 12 fps</option>
                        <option value={15}>Stepped 15 fps</option>
                      </select>
                    </div>
                  </div>
                </div>

                {spec.category === 'character_humanoid' && (
                  <>
                    <div className="ms-section">
                      <div className="ms-section-title">
                        <span>Body Measurements</span>
                        <button className="ms-btn ms-btn-sm" onClick={() => setUseImperial((v) => !v)}>
                          {useImperial ? 'Imperial' : 'Metric'}
                        </button>
                      </div>
                      <div className="ms-field">
                        <label>
                          <span>Height</span>
                          <span>{formatMeasure(spec.measurements.heightM)}</span>
                        </label>
                        <input
                          className="ms-range"
                          type="range"
                          min={0.9}
                          max={2.4}
                          step={0.05}
                          value={spec.measurements.heightM}
                          onChange={(e) =>
                            setSpec((s) => ({
                              ...s,
                              measurements: { ...s.measurements, heightM: Number(e.target.value) }
                            }))
                          }
                        />
                      </div>
                      <div className="ms-field">
                        <label>
                          <span>Shoulder Width</span>
                          <span>{formatMeasure(spec.measurements.shoulderWidthM)}</span>
                        </label>
                        <input
                          className="ms-range"
                          type="range"
                          min={0.3}
                          max={0.75}
                          step={0.02}
                          value={spec.measurements.shoulderWidthM}
                          onChange={(e) =>
                            setSpec((s) => ({
                              ...s,
                              measurements: { ...s.measurements, shoulderWidthM: Number(e.target.value) }
                            }))
                          }
                        />
                      </div>
                      <div style={{ fontSize: 11, color: '#94a3b8', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 4 }}>
                        <span>Eye Height: {formatMeasure(spec.measurements.heightM * 0.93)}</span>
                        <span>Reach: {formatMeasure(spec.measurements.heightM * 0.44)}</span>
                        <span>Capsule: 0.35m × {formatMeasure(spec.measurements.heightM)}</span>
                        <span>Step: {formatMeasure(spec.measurements.heightM * 0.41)}</span>
                      </div>
                    </div>

                    <div className="ms-section">
                      <div className="ms-section-title">
                        <span>Armor, Clothes, Backpacks &amp; Weapons</span>
                      </div>
                      <button className="ms-btn primary" onClick={() => setLeftTab('gear')}>
                        <Shirt size={13} /> Open Full Gear &amp; Wardrobe (10 Slots + 7 Loadouts)
                      </button>
                    </div>
                  </>
                )}
              </>
            )}

            {leftTab === 'gear' && (
              <GearWardrobePanel
                spec={spec}
                onChangeGear={(patch, reason, autoHandPose) => {
                  commitSpecChange(
                    {
                      gear: { ...spec.gear, ...patch },
                      ...(autoHandPose ? { handPoseRight: autoHandPose } : {})
                    },
                    reason
                  );
                }}
              />
            )}

            {leftTab === 'rig' && (
              <>
                <div className="ms-section">
                  <div className="ms-section-title">Joint Limits & Two-Bone IK</div>
                  <div className="ms-field">
                    <label>Limit Profile</label>
                    <select
                      className="ms-select"
                      value={spec.jointLimitProfile}
                      onChange={(e) =>
                        commitSpecChange(
                          { jointLimitProfile: e.target.value as JointLimitProfile },
                          `Joint limits: ${e.target.value}`
                        )
                      }
                    >
                      <option value="anatomical">Anatomical (Strict Hinges)</option>
                      <option value="stylised">Stylised (+25% Range)</option>
                      <option value="unlimited">Unlimited (Logged in QA)</option>
                    </select>
                  </div>

                  <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontWeight: 600 }}>
                    <input
                      type="checkbox"
                      checked={ik.enabled}
                      onChange={(e) => setIk((prev) => ({ ...prev, enabled: e.target.checked }))}
                    />
                    Enable Live Hand IK Targets (Elbows never break)
                  </label>

                  {ik.enabled && (
                    <div className="ms-grid-2">
                      <div className="ms-field">
                        <label>R-Hand Y ({ik.rightHandTarget[1].toFixed(2)}m)</label>
                        <input
                          className="ms-range"
                          type="range"
                          min={0.6}
                          max={2.1}
                          step={0.05}
                          value={ik.rightHandTarget[1]}
                          onChange={(e) =>
                            setIk((p) => ({
                              ...p,
                              rightHandTarget: [p.rightHandTarget[0], Number(e.target.value), p.rightHandTarget[2]]
                            }))
                          }
                        />
                      </div>
                      <div className="ms-field">
                        <label>R-Hand Z ({ik.rightHandTarget[2].toFixed(2)}m)</label>
                        <input
                          className="ms-range"
                          type="range"
                          min={-0.3}
                          max={1.1}
                          step={0.05}
                          value={ik.rightHandTarget[2]}
                          onChange={(e) =>
                            setIk((p) => ({
                              ...p,
                              rightHandTarget: [p.rightHandTarget[0], p.rightHandTarget[1], Number(e.target.value)]
                            }))
                          }
                        />
                      </div>
                      <div className="ms-field">
                        <label>L-Hand Y ({ik.leftHandTarget[1].toFixed(2)}m)</label>
                        <input
                          className="ms-range"
                          type="range"
                          min={0.6}
                          max={2.1}
                          step={0.05}
                          value={ik.leftHandTarget[1]}
                          onChange={(e) =>
                            setIk((p) => ({
                              ...p,
                              leftHandTarget: [p.leftHandTarget[0], Number(e.target.value), p.leftHandTarget[2]]
                            }))
                          }
                        />
                      </div>
                      <div className="ms-field">
                        <label>L-Hand Z ({ik.leftHandTarget[2].toFixed(2)}m)</label>
                        <input
                          className="ms-range"
                          type="range"
                          min={-0.3}
                          max={1.1}
                          step={0.05}
                          value={ik.leftHandTarget[2]}
                          onChange={(e) =>
                            setIk((p) => ({
                              ...p,
                              leftHandTarget: [p.leftHandTarget[0], p.leftHandTarget[1], Number(e.target.value)]
                            }))
                          }
                        />
                      </div>
                    </div>
                  )}
                </div>

                <div className="ms-section">
                  <div className="ms-section-title">
                    <span>Face, Eyes & 13 Expressions</span>
                    <Smile size={13} />
                  </div>
                  <div className="ms-grid-3">
                    {EXPRESSIONS.map((ex) => (
                      <button
                        key={ex}
                        className={`ms-btn ms-btn-sm ${spec.expression === ex ? 'active' : ''}`}
                        onClick={() => setSpec((s) => ({ ...s, expression: ex }))}
                      >
                        {ex}
                      </button>
                    ))}
                  </div>
                  <div className="ms-grid-2">
                    <div className="ms-field">
                      <label>Eye Gaze X</label>
                      <input
                        className="ms-range"
                        type="range"
                        min={-2.5}
                        max={2.5}
                        step={0.1}
                        value={overlays.eyeTarget[0]}
                        onChange={(e) =>
                          setOverlays((o) => ({
                            ...o,
                            eyeTarget: [Number(e.target.value), o.eyeTarget[1], o.eyeTarget[2]]
                          }))
                        }
                      />
                    </div>
                    <div className="ms-field">
                      <label>Manual Blink</label>
                      <input
                        className="ms-range"
                        type="range"
                        min={0}
                        max={1}
                        step={0.05}
                        value={overlays.blinkAmount}
                        onChange={(e) => setOverlays((o) => ({ ...o, blinkAmount: Number(e.target.value) }))}
                      />
                    </div>
                  </div>
                </div>

                <div className="ms-section">
                  <div className="ms-section-title">Fingers (14 Poses) & Toes</div>
                  <div className="ms-grid-2">
                    <div className="ms-field">
                      <label>Right Hand Pose</label>
                      <select
                        className="ms-select"
                        value={spec.handPoseRight}
                        onChange={(e) => setSpec((s) => ({ ...s, handPoseRight: e.target.value as HandPoseId }))}
                      >
                        {Object.keys(HAND_POSE_PRESETS).map((k) => (
                          <option key={k} value={k}>
                            {k.replace(/_/g, ' ')}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="ms-field">
                      <label>Left Hand Pose</label>
                      <select
                        className="ms-select"
                        value={spec.handPoseLeft}
                        onChange={(e) => setSpec((s) => ({ ...s, handPoseLeft: e.target.value as HandPoseId }))}
                      >
                        {Object.keys(HAND_POSE_PRESETS).map((k) => (
                          <option key={k} value={k}>
                            {k.replace(/_/g, ' ')}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div className="ms-grid-2">
                    <div className="ms-field">
                      <label>L-Toe Flex ({overlays.toeLeftDeg}°)</label>
                      <input
                        className="ms-range"
                        type="range"
                        min={-55}
                        max={35}
                        value={overlays.toeLeftDeg}
                        onChange={(e) => setOverlays((o) => ({ ...o, toeLeftDeg: Number(e.target.value) }))}
                      />
                    </div>
                    <div className="ms-field">
                      <label>R-Toe Flex ({overlays.toeRightDeg}°)</label>
                      <input
                        className="ms-range"
                        type="range"
                        min={-55}
                        max={35}
                        value={overlays.toeRightDeg}
                        onChange={(e) => setOverlays((o) => ({ ...o, toeRightDeg: Number(e.target.value) }))}
                      />
                    </div>
                  </div>
                </div>
              </>
            )}

            {leftTab === 'clips' && (
              <>
                <div className="ms-section">
                  <div className="ms-section-title">
                    <span>Animation Library ({visibleClips.length} clips)</span>
                  </div>
                  <input
                    className="ms-input"
                    placeholder="Search clips (sword, crawl, ladder, bow, rifle, wolf...)"
                    value={clipSearch}
                    onChange={(e) => setClipSearch(e.target.value)}
                  />
                  <div style={{ maxHeight: 210, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 4 }}>
                    {visibleClips.map((c) => (
                      <button
                        key={c.id}
                        className={`ms-btn ms-btn-sm ${spec.activeClipId === c.id ? 'active' : ''}`}
                        style={{ justifyContent: 'space-between' }}
                        onClick={() => {
                          const gearPatch =
                            c.requiredGear && spec.category === 'character_humanoid'
                              ? { gear: { ...spec.gear, mainHand: c.requiredGear } }
                              : {};
                          setSpec((s) => ({ ...s, ...gearPatch, activeClipId: c.id }));
                          setScrubTime(null);
                          setPlaying(true);
                        }}
                      >
                        <span>{c.name}</span>
                        <span className="ms-badge">{c.group.replace('_', ' ')}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="ms-section">
                  <div className="ms-section-title">
                    <span>ClipVariant (Non-Destructive)</span>
                    <button
                      className="ms-btn ms-btn-sm"
                      onClick={() => {
                        const saved = { ...clipVariant, id: `var-${Date.now()}`, baseClipId: spec.activeClipId, name: `${activeClip.name} (${clipVariant.speed.toFixed(1)}x)` };
                        const next = [saved, ...savedVariants].slice(0, 12);
                        setSavedVariants(next);
                        void saveKv('clip_variants', next);
                        setStatusBanner(`Saved ClipVariant "${saved.name}".`);
                      }}
                    >
                      Save Variant
                    </button>
                  </div>
                  <div className="ms-grid-2">
                    <div className="ms-field">
                      <label>Speed ({clipVariant.speed.toFixed(2)}x)</label>
                      <input
                        className="ms-range"
                        type="range"
                        min={0.3}
                        max={2.2}
                        step={0.05}
                        value={clipVariant.speed}
                        onChange={(e) => setClipVariant((v) => ({ ...v, speed: Number(e.target.value) }))}
                      />
                    </div>
                    <div className="ms-field">
                      <label>Stride ({clipVariant.strideLength.toFixed(2)})</label>
                      <input
                        className="ms-range"
                        type="range"
                        min={0.5}
                        max={1.6}
                        step={0.05}
                        value={clipVariant.strideLength}
                        onChange={(e) => setClipVariant((v) => ({ ...v, strideLength: Number(e.target.value) }))}
                      />
                    </div>
                    <div className="ms-field">
                      <label>Arm Spread ({clipVariant.armSpread.toFixed(2)})</label>
                      <input
                        className="ms-range"
                        type="range"
                        min={0.6}
                        max={1.7}
                        step={0.05}
                        value={clipVariant.armSpread}
                        onChange={(e) => setClipVariant((v) => ({ ...v, armSpread: Number(e.target.value) }))}
                      />
                    </div>
                    <div className="ms-field">
                      <label>Posture ({clipVariant.posture.toFixed(2)})</label>
                      <input
                        className="ms-range"
                        type="range"
                        min={-0.6}
                        max={0.8}
                        step={0.05}
                        value={clipVariant.posture}
                        onChange={(e) => setClipVariant((v) => ({ ...v, posture: Number(e.target.value) }))}
                      />
                    </div>
                  </div>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
                    <input
                      type="checkbox"
                      checked={clipVariant.mirror}
                      onChange={(e) => setClipVariant((v) => ({ ...v, mirror: e.target.checked }))}
                    />
                    Mirror Clip Left/Right
                  </label>
                </div>

                <div className="ms-section">
                  <div className="ms-section-title">
                    <span>Combat Lab & Impact Lab</span>
                    <Swords size={13} color="#f59e0b" />
                  </div>
                  <div className="ms-grid-2">
                    <button
                      className="ms-btn ms-btn-sm"
                      onClick={() => setSpec((s) => ({ ...s, gear: { ...s.gear, mainHand: 'sword' }, activeClipId: 'sword_combo_3' }))}
                    >
                      3-Hit Combo
                    </button>
                    <button
                      className="ms-btn ms-btn-sm"
                      onClick={() => setSpec((s) => ({ ...s, gear: { ...s.gear, mainHand: 'greatsword' }, activeClipId: 'two_hand_heavy' }))}
                    >
                      2H Heavy Sweep
                    </button>
                    <button
                      className="ms-btn ms-btn-sm"
                      onClick={() => setSpec((s) => ({ ...s, activeClipId: 'throw_overhand' }))}
                    >
                      Overhand Throw
                    </button>
                    <button
                      className="ms-btn ms-btn-sm"
                      onClick={() => setSpec((s) => ({ ...s, gear: { ...s.gear, mainHand: 'staff' }, activeClipId: 'spell_charged_cast' }))}
                    >
                      Charged Spell
                    </button>
                  </div>
                  <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 4 }}>
                    Trigger live active-ragdoll impulses over any running clip:
                  </div>
                  <div className="ms-grid-2">
                    <button className="ms-btn ms-btn-sm danger" onClick={() => viewportRef.current?.triggerImpact('shoulder', 1.1)}>
                      <Zap size={12} /> Shoulder Hit
                    </button>
                    <button className="ms-btn ms-btn-sm danger" onClick={() => viewportRef.current?.triggerImpact('chest', 1.2)}>
                      <Zap size={12} /> Chest Stagger
                    </button>
                    <button className="ms-btn ms-btn-sm danger" onClick={() => viewportRef.current?.triggerImpact('legs', 1.0)}>
                      <Zap size={12} /> Trip Stumble
                    </button>
                    <button className="ms-btn ms-btn-sm danger" onClick={() => viewportRef.current?.triggerImpact('full_fall', 1.3)}>
                      <Zap size={12} /> Full Fall + Get Up
                    </button>
                  </div>
                </div>
              </>
            )}

            {leftTab === 'dungeon' && (
              <>
                <div className="ms-section">
                  <div className="ms-section-title">5-Room Interactive Dungeon Themes</div>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 12 }}>
                    <input
                      type="checkbox"
                      checked={overlays.showDungeonAroundChar || spec.category === 'dungeon'}
                      onChange={(e) => setOverlays((o) => ({ ...o, showDungeonAroundChar: e.target.checked }))}
                    />
                    Show 5-Room Dungeon Around Character
                  </label>
                  <div className="ms-grid-2">
                    {Object.values(PHASE1_THEMES).map((t) => (
                      <button
                        key={t.id}
                        className={`ms-btn ms-btn-sm ${spec.dungeonTheme === t.id ? 'active' : ''}`}
                        onClick={() => {
                          setOverlays((o) => ({ ...o, showDungeonAroundChar: true }));
                          commitSpecChange({ dungeonTheme: t.id as DungeonTheme }, `Dungeon Theme: ${t.label}`);
                        }}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div>
                  <div className="ms-field">
                    <label>Gore Level (Always Off in Childish)</label>
                    <select
                      className="ms-select"
                      value={spec.goreLevel}
                      onChange={(e) => commitSpecChange({ goreLevel: e.target.value as GoreLevel }, `Gore: ${e.target.value}`)}
                    >
                      <option value="off">Off (Clean)</option>
                      <option value="mild">Mild</option>
                      <option value="full">Full (Gory/Hell themes)</option>
                    </select>
                  </div>
                </div>

                <div className="ms-section">
                  <div className="ms-section-title">Interactive Dungeon Pieces</div>
                  <div className="ms-grid-3">
                    <button
                      className={`ms-btn ms-btn-sm ${overlays.doorOpen ? 'active' : ''}`}
                      onClick={() => setOverlays((o) => ({ ...o, doorOpen: !o.doorOpen }))}
                    >
                      {overlays.doorOpen ? 'Close Door' : 'Open Door'}
                    </button>
                    <button
                      className={`ms-btn ms-btn-sm ${overlays.leverPulled ? 'active' : ''}`}
                      onClick={() => setOverlays((o) => ({ ...o, leverPulled: !o.leverPulled, doorOpen: !o.leverPulled }))}
                    >
                      Pull Lever
                    </button>
                    <button
                      className={`ms-btn ms-btn-sm ${overlays.chestOpen ? 'active' : ''}`}
                      onClick={() => setOverlays((o) => ({ ...o, chestOpen: !o.chestOpen }))}
                    >
                      {overlays.chestOpen ? 'Close Chest' : 'Open Chest'}
                    </button>
                  </div>
                </div>
              </>
            )}

            {leftTab === 'speech' && (
              <div className="ms-section">
                <div className="ms-section-title">
                  <span>Speech & Lip Sync (EN / SV)</span>
                  <Mic size={13} color="#38bdf8" />
                </div>
                <div className="ms-grid-2">
                  <button
                    className={`ms-btn ms-btn-sm ${speechLang === 'en' ? 'active' : ''}`}
                    onClick={() => {
                      setSpeechLang('en');
                      setSpeechText('Stand ready! The northern gate opens at dusk.');
                    }}
                  >
                    English Sample
                  </button>
                  <button
                    className={`ms-btn ms-btn-sm ${speechLang === 'sv' ? 'active' : ''}`}
                    onClick={() => {
                      setSpeechLang('sv');
                      setSpeechText('Håll dig redo! Den norra porten öppnas vid skymningen.');
                    }}
                  >
                    Svenska (Swedish)
                  </button>
                </div>
                <textarea
                  className="ms-textarea"
                  rows={3}
                  value={speechText}
                  onChange={(e) => setSpeechText(e.target.value)}
                />
                <div className="ms-grid-2">
                  <button className="ms-btn primary" onClick={handleSpeakLine}>
                    <Play size={13} /> Speak & Sync Face
                  </button>
                  <button className="ms-btn" onClick={() => setLipSyncPlaying((p) => !p)}>
                    {lipSyncPlaying ? 'Stop Sync' : 'Loop Visemes'}
                  </button>
                </div>

                <div className="ms-field" style={{ marginTop: 6 }}>
                  <label>Upload Audio File (.wav / .mp3 — solved in browser)</label>
                  <input
                    type="file"
                    accept="audio/*"
                    className="ms-input"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) void handleAudioUpload(file);
                    }}
                  />
                </div>

                <div style={{ fontSize: 11, color: '#94a3b8' }}>
                  Active track: {lipSyncTrack.frames.length} viseme frames ({lipSyncTrack.durationSec}s, {lipSyncTrack.source}).
                  Lips close fully on p/b/m. Configure <b>ElevenLabs.io</b> in Providers & Settings for neural TTS.
                </div>
                <button className="ms-btn ms-btn-sm" onClick={() => setSettingsOpen(true)}>
                  <Plug size={12} /> Configure ElevenLabs.io Adapter
                </button>
              </div>
            )}

            {leftTab === '2d' && (
              <TwoDPanel
                onCaptureSpriteSheet={() => viewportRef.current?.captureEightDirectionSpriteSheet(128) ?? null}
              />
            )}
          </div>
        </aside>

        {/* CENTER 3D VIEWPORT */}
        <main className="ms-viewport-wrap">
          <div className="ms-hud-top">
            <div className="ms-hud-group">
              <button
                className={`ms-btn ms-btn-sm ${overlays.wireframe ? 'active' : ''}`}
                onClick={() => setOverlays((o) => ({ ...o, wireframe: !o.wireframe }))}
              >
                Wireframe
              </button>
              <button
                className={`ms-btn ms-btn-sm ${overlays.skeleton ? 'active' : ''}`}
                onClick={() => setOverlays((o) => ({ ...o, skeleton: !o.skeleton }))}
              >
                Skeleton
              </button>
              <button
                className={`ms-btn ms-btn-sm ${overlays.weights ? 'active' : ''}`}
                onClick={() => setOverlays((o) => ({ ...o, weights: !o.weights }))}
              >
                Weights
              </button>
              <button
                className={`ms-btn ms-btn-sm ${overlays.jointLimits ? 'active' : ''}`}
                onClick={() => setOverlays((o) => ({ ...o, jointLimits: !o.jointLimits }))}
              >
                Limits
              </button>
            </div>

            <div className="ms-hud-group">
              <span className={`ms-pill ${qaReport.overall}`}>
                <ShieldCheck size={12} /> QA: {qaReport.overall.toUpperCase()}
              </span>
              <span className="ms-pill">
                <Activity size={12} color="#38bdf8" /> {metrics.fps} fps · {metrics.triangles.toLocaleString()} tris
              </span>
            </div>
          </div>

          <StudioViewport
            ref={viewportRef}
            spec={spec}
            clipVariant={clipVariant}
            overlays={overlays}
            ik={ik}
            playing={playing}
            scrubTimeSec={scrubTime}
            lipSyncTrack={lipSyncTrack}
            lipSyncPlaying={lipSyncPlaying}
            onTimeUpdate={setCurrentTime}
            onMetricsUpdate={setMetrics}
            onPlayInteract={(msg) => {
              setOverlays((o) => ({ ...o, doorOpen: !o.doorOpen, chestOpen: !o.chestOpen, leverPulled: !o.leverPulled }));
              setStatusBanner(msg);
            }}
          />

          <div className="ms-hud-bottom">
            <div className="ms-pill" style={{ maxWidth: '62%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {statusBanner}
            </div>

            {overlays.playMode && (
              <div className="ms-hud-group">
                <button className="ms-btn ms-btn-sm" onClick={() => viewportRef.current?.sendPlayInput('jump')}>
                  Jump
                </button>
                <button className="ms-btn ms-btn-sm" onClick={() => viewportRef.current?.sendPlayInput('crouch')}>
                  Crouch
                </button>
                <button className="ms-btn ms-btn-sm" onClick={() => viewportRef.current?.sendPlayInput('slash')}>
                  Slash
                </button>
                <button className="ms-btn ms-btn-sm" onClick={() => viewportRef.current?.sendPlayInput('interact')}>
                  Interact
                </button>
                <button className="ms-btn ms-btn-sm" onClick={() => viewportRef.current?.sendPlayInput('reset')}>
                  Reset Pos
                </button>
              </div>
            )}
          </div>
        </main>

        {/* RIGHT SIDEBAR */}
        <aside className="ms-sidebar ms-sidebar-right">
          <div className="ms-tabs">
            <button className={`ms-tab ${rightTab === 'qa' ? 'active' : ''}`} onClick={() => setRightTab('qa')}>
              <ShieldCheck size={12} /> QA & Export
            </button>
            <button className={`ms-tab ${rightTab === 'library' ? 'active' : ''}`} onClick={() => setRightTab('library')}>
              <History size={12} /> Library
            </button>
            <button className={`ms-tab ${rightTab === 'approval' ? 'active' : ''}`} onClick={() => setRightTab('approval')}>
              <Layers size={12} /> Approval
            </button>
            <button className={`ms-tab ${rightTab === 'assistant' ? 'active' : ''}`} onClick={() => setRightTab('assistant')}>
              <Terminal size={12} /> Tools
            </button>
          </div>

          <div className="ms-panel-body">
            {rightTab === 'qa' && (
              <>
                <div className="ms-section">
                  <div className="ms-section-title">
                    <span>Performance & Stress Test</span>
                    <span className={`ms-badge ${metrics.profileStatus === 'pass' ? 'green' : 'amber'}`}>
                      {metrics.profileStatus.toUpperCase()}
                    </span>
                  </div>
                  <div className="ms-field">
                    <label>Engine Profile</label>
                    <select
                      className="ms-select"
                      value={spec.engineProfile}
                      onChange={(e) => setSpec((s) => ({ ...s, engineProfile: e.target.value as EngineProfileId }))}
                    >
                      {Object.values(ENGINE_PROFILES).map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({p.recommendedTrianglesLod0.toLocaleString()} tris)
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="ms-grid-2" style={{ fontSize: 11.5 }}>
                    <div>Triangles: <b>{metrics.triangles.toLocaleString()}</b></div>
                    <div>Vertices: <b>{metrics.vertices.toLocaleString()}</b></div>
                    <div>Bones: <b>{metrics.bones}</b></div>
                    <div>Draw Calls: <b>{metrics.drawCalls}</b></div>
                    <div>GPU Mem: <b>{metrics.estimatedGpuMemoryMb} MB</b></div>
                    <div>1% Low FPS: <b>{metrics.slowest1PercentFps}</b></div>
                  </div>
                  <div className="ms-field">
                    <label>
                      <span>Browser Stress Test Copies</span>
                      <span>{overlays.stressTestCount}x</span>
                    </label>
                    <div style={{ display: 'flex', gap: 5 }}>
                      {[1, 10, 25, 50].map((n) => (
                        <button
                          key={n}
                          className={`ms-btn ms-btn-sm ${overlays.stressTestCount === n ? 'active' : ''}`}
                          onClick={() => setOverlays((o) => ({ ...o, stressTestCount: n }))}
                        >
                          {n}x
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="ms-section">
                  <div className="ms-section-title">
                    <span>Automatic QA Gate</span>
                    {qaReport.overall !== 'pass' && (
                      <button className="ms-btn ms-btn-sm primary" onClick={handleAutoFixQA}>
                        Auto-Fix
                      </button>
                    )}
                  </div>
                  {qaReport.checks.map((chk) => (
                    <div
                      key={chk.id}
                      style={{
                        padding: '6px 8px',
                        borderRadius: 7,
                        background: '#0a101f',
                        border: `1px solid ${
                          chk.status === 'pass'
                            ? 'rgba(16,185,129,0.3)'
                            : chk.status === 'warn'
                              ? 'rgba(245,158,11,0.4)'
                              : 'rgba(239,68,68,0.45)'
                        }`
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5, fontWeight: 600 }}>
                        <span>{chk.label}</span>
                        <span style={{ color: chk.status === 'pass' ? '#6ee7b7' : chk.status === 'warn' ? '#fcd34d' : '#fca5a5' }}>
                          {chk.status.toUpperCase()}
                        </span>
                      </div>
                      <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 2 }}>{chk.detail}</div>
                    </div>
                  ))}
                </div>

                <div className="ms-section">
                  <div className="ms-section-title">Multi-Engine & 3D Print Export</div>
                  <div className="ms-field">
                    <label>Target Engine Package</label>
                    <select
                      className="ms-select"
                      value={exportTarget}
                      onChange={(e) => setExportTarget(e.target.value as ExportTargetId)}
                    >
                      <option value="unity">Unity (URP/HDRP UPM)</option>
                      <option value="ue5">Unreal Engine 5+ (FBX + Py)</option>
                      <option value="godot">Godot 4 (GLB + BoneMap)</option>
                      <option value="blender">Blender 5.2 LTS (.blend)</option>
                      <option value="threejs">Three.js (Typed ES Module)</option>
                      <option value="babylonjs">Babylon.js (AnimGroups)</option>
                      <option value="print_3mf_stl">3D Print (STL / 3MF)</option>
                    </select>
                  </div>
                  <div className="ms-grid-2">
                    <button className="ms-btn primary" onClick={handleExportGLB}>
                      <Download size={13} /> GLB Binary
                    </button>
                    <button className="ms-btn" onClick={handleExportSTL}>
                      <Download size={13} /> 3D Print STL
                    </button>
                  </div>
                  <button className="ms-btn" onClick={handleExportPackageManifest}>
                    <CheckCircle2 size={13} /> Export {exportTarget.toUpperCase()} Manifest + CREDITS.json
                  </button>
                </div>
              </>
            )}

            {rightTab === 'library' && (
              <>
                <div className="ms-section">
                  <div className="ms-section-title">
                    <span>Model Library & Version History</span>
                  </div>
                  <div style={{ fontSize: 11, color: '#fcd34d', background: 'rgba(245,158,11,0.1)', padding: '6px 8px', borderRadius: 6 }}>
                    Stored locally in this browser&apos;s IndexedDB. Export a project backup file to save or transfer.
                  </div>
                  <div className="ms-grid-2">
                    <button
                      className="ms-btn ms-btn-sm primary"
                      onClick={() => {
                        const backup = buildProjectBackup(
                          spec,
                          versions,
                          savedVariants,
                          approvalCards,
                          direction,
                          budgetPolicy,
                          providers
                        );
                        triggerBlobDownload(
                          new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' }),
                          `modelscaper_backup_${new Date().toISOString().slice(0, 10)}.modelscaper.json`
                        );
                        setStatusBanner('Exported full project backup (provider secrets stripped).');
                      }}
                    >
                      <Download size={12} /> Backup File
                    </button>
                    <label className="ms-btn ms-btn-sm" style={{ cursor: 'pointer' }}>
                      <Upload size={12} /> Import Spec
                      <input
                        type="file"
                        accept=".json"
                        style={{ display: 'none' }}
                        onChange={async (e) => {
                          const f = e.target.files?.[0];
                          if (!f) return;
                          try {
                            const parsed = JSON.parse(await f.text());
                            if (parsed.activeSpec) {
                              setSpec(parsed.activeSpec);
                              if (parsed.versions) setVersions(parsed.versions);
                              setStatusBanner('Restored project backup.');
                            } else if (parsed.category) {
                              commitSpecChange(parsed, `Imported ${f.name}`);
                              setStatusBanner(`Imported AssetSpec from ${f.name}.`);
                            }
                          } catch {
                            setStatusBanner('Invalid JSON spec file.');
                          }
                        }}
                      />
                    </label>
                  </div>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {versions.length === 0 ? (
                    <div className="ms-section" style={{ color: '#94a3b8', fontSize: 11.5 }}>
                      Make any change to record immutable branching version snapshots here.
                    </div>
                  ) : (
                    versions.map((v) => (
                      <div key={v.versionId} className="ms-section" style={{ padding: 8 }}>
                        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                          {v.thumbnailDataUrl && (
                            <img
                              src={v.thumbnailDataUrl}
                              alt={`v${v.version}`}
                              style={{ width: 54, height: 38, borderRadius: 5, objectFit: 'cover', border: '1px solid #22304f' }}
                            />
                          )}
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ fontWeight: 600, fontSize: 11.5 }}>
                              v{v.version} · {v.spec.name}
                            </div>
                            <div style={{ fontSize: 10.5, color: '#94a3b8', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {v.reason}
                            </div>
                          </div>
                          <button
                            className="ms-btn ms-btn-sm"
                            onClick={() => commitSpecChange(v.spec, `Restored from v${v.version}`)}
                          >
                            Restore
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </>
            )}

            {rightTab === 'approval' && (
              <ApprovalCanvasPanel
                spec={spec}
                cards={approvalCards}
                direction={direction}
                onCaptureCard={() => {
                  const thumb = viewportRef.current?.captureThumbnail(320, 200);
                  const card: ApprovalCard = {
                    id: `card-${Date.now()}`,
                    title: `${spec.name} (v${spec.version} · ${spec.style.look})`,
                    assetId: spec.id,
                    category: 'model_3d',
                    status: 'pending',
                    thumbnailDataUrl: thumb,
                    summary: `${spec.category}, ${spec.style.proportions}, ${metrics.triangles.toLocaleString()} tris, ${spec.dungeonTheme}`,
                    style: spec.style.look,
                    theme: spec.dungeonTheme,
                    reasons: [],
                    annotations: [],
                    estimatedCostUsd: 0,
                    createdAt: new Date().toISOString()
                  };
                  const next = [card, ...approvalCards];
                  setApprovalCards(next);
                  void saveKv('approval_cards', next);
                }}
                onUpdateCard={(id, patch) => {
                  const next = approvalCards.map((c) => (c.id === id ? { ...c, ...patch } : c));
                  setApprovalCards(next);
                  void saveKv('approval_cards', next);
                }}
                onUpdateDirection={(next) => {
                  setDirection(next);
                  void saveKv('direction', next);
                }}
              />
            )}

            {rightTab === 'assistant' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8, height: '100%' }}>
                <div style={{ fontSize: 11, color: '#7dd3fc', background: 'rgba(56,189,248,0.1)', padding: '6px 8px', borderRadius: 6 }}>
                  Local Command Runner (Non-AI) — executes the shared MCP studio tool layer directly.
                </div>
                <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {assistantLog.map((entry, idx) => (
                    <div
                      key={idx}
                      style={{
                        padding: '8px 9px',
                        borderRadius: 8,
                        background: entry.role === 'user' ? 'rgba(56,189,248,0.14)' : '#131c31',
                        border: '1px solid #22304f',
                        fontSize: 11.5
                      }}
                    >
                      <div style={{ fontWeight: 700, fontSize: 10, color: '#94a3b8', marginBottom: 3 }}>
                        {entry.role === 'user' ? 'YOU' : 'STUDIO TOOL RUNNER'}
                      </div>
                      <div>{entry.text}</div>
                      {entry.calls && entry.calls.length > 0 && (
                        <div style={{ marginTop: 5, display: 'flex', flexDirection: 'column', gap: 3 }}>
                          {entry.calls.map((c, ci) => (
                            <div key={ci} style={{ fontSize: 10.5, color: '#6ee7b7', fontFamily: 'monospace' }}>
                              ✓ {c.tool}() → {c.result}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
                <form onSubmit={handleRunAssistant} style={{ display: 'flex', gap: 6 }}>
                  <input
                    className="ms-input"
                    placeholder="e.g. anime dwarf smith with greatsword and combo"
                    value={assistantInput}
                    onChange={(e) => setAssistantInput(e.target.value)}
                  />
                  <button type="submit" className="ms-btn primary">
                    <Send size={13} />
                  </button>
                </form>
              </div>
            )}
          </div>
        </aside>
      </div>

      {/* BOTTOM TIMELINE BAR */}
      <footer className="ms-timeline">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button
              className="ms-btn ms-btn-sm primary"
              onClick={() => {
                setScrubTime(null);
                setPlaying((p) => !p);
              }}
            >
              {playing ? <Pause size={13} /> : <Play size={13} />} {playing ? 'Pause' : 'Play'}
            </button>
            <span style={{ fontWeight: 600, fontSize: 12 }}>{activeClip.name}</span>
            <span className="ms-badge cyan">{activeClip.group.replace('_', ' ')}</span>
            <span style={{ fontSize: 11.5, color: '#94a3b8' }}>
              {(scrubTime ?? (currentTime % activeClip.durationSec)).toFixed(2)}s / {activeClip.durationSec.toFixed(2)}s
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            {activeClip.events.map((ev, idx) => (
              <span key={idx} className="ms-badge amber">
                @{Math.round(ev.timeNorm * 100)}% {ev.label}
              </span>
            ))}
          </div>
        </div>

        <input
          className="ms-range"
          type="range"
          min={0}
          max={activeClip.durationSec}
          step={0.01}
          value={scrubTime ?? (currentTime % activeClip.durationSec)}
          onChange={(e) => {
            setPlaying(false);
            setScrubTime(Number(e.target.value));
          }}
        />

        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: '#64748b' }}>
          <span>Layers: Base Locomotion · Upper-Body Weapon/Aim · Face/ARKit Visemes · Fingers & Toes · Active Ragdoll</span>
          <span>Engine: {spec.engine} · Limits: {spec.jointLimitProfile}</span>
        </div>
      </footer>

      {/* EXTERNAL PROVIDERS & SETTINGS MODAL */}
      <ProviderSettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        registry={registry}
        providers={providers}
        onChangeProviders={(next) => {
          setProviders(next);
          void saveKv('providers', next);
        }}
        budgetPolicy={budgetPolicy}
        onChangeBudgetPolicy={(next) => {
          setBudgetPolicy(next);
          void saveKv('budget_policy', next);
        }}
      />
    </div>
  );
};
