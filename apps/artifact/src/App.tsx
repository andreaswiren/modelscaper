import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Box,
  Castle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardCopy,
  Columns2,
  Command,
  Download,
  Film,
  Footprints,
  Gamepad2,
  History,
  KeyRound,
  Layers,
  Mic,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Pause,
  Play,
  Plug,
  Send,
  Settings,
  ShieldCheck,
  Shirt,
  Sliders,
  Smile,
  Sparkles,
  Swords,
  Terminal,
  Upload,
  UserCheck,
  Zap,
  ZoomIn,
  ZoomOut
} from 'lucide-react';
import {
  BUNDLED_BASE_HUMANS,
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
import {
  GEAR_LOADOUT_PRESETS,
  HAND_POSE_PRESETS,
  PHASE1_LOOKS,
  PHASE1_THEMES,
  runAutomaticQA
} from '@modelscaper/core';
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
import {
  createDefaultLlmProviderConfigs,
  DEFAULT_THRESHOLD_POLICY,
  executeStudioCommand,
  globalTokenLedger,
  type AssistantToolCallLog,
  type LlmProviderKeyConfig,
  type StudioToolContext,
  type ThresholdPolicy
} from '@modelscaper/assistant';
import {
  StudioViewport,
  type CameraPreset,
  type IkOverrides,
  type PlatformerHudState,
  type StudioViewportHandle,
  type ViewportOverlayState
} from './components/StudioViewport';
import { ProviderSettingsModal } from './components/ProviderSettingsModal';
import { TwoDPanel } from './components/TwoDPanel';
import { PixelConverterPanel } from './components/PixelConverterPanel';
import { AiHarnessPanel } from './components/AiHarnessPanel';
import { ApprovalCanvasPanel } from './components/ApprovalCanvasPanel';
import { GearWardrobePanel } from './components/GearWardrobePanel';
import { TripoGenerateCard } from './components/TripoGenerateCard';
import { GnmGenerateCard } from './components/GnmGenerateCard';
import { CommandPalette, type CommandItem } from './components/CommandPalette';
import { AuthGate } from './components/AuthGate';
import { SecurityAdminModal } from './components/SecurityAdminModal';
import type { AuthMeResponse } from './types/auth';
import {
  buildProjectBackup,
  loadAllVersionSnapshots,
  loadKv,
  saveKv,
  saveVersionSnapshot,
  type AssetVersionSnapshot
} from './storage';

type StudioMode = 'create' | 'gear' | 'rig' | 'motion' | 'world' | 'review';
type ReviewSubTab = 'qa' | 'library' | 'approval' | 'assistant';
type SheetDetent = 'collapsed' | 'half' | 'expanded';

const ASSET_CATEGORIES: { id: AssetCategory; label: string; group: 'Characters' | 'Creatures & Robots' | 'Nature & Cosmic' | 'Architecture & Props' }[] = [
  { id: 'character_humanoid', label: 'Humanoid Rig', group: 'Characters' },
  { id: 'character_quadruped', label: 'Wolf Quadruped', group: 'Creatures & Robots' },
  { id: 'creature_dragon', label: 'Winged Dragon', group: 'Creatures & Robots' },
  { id: 'creature_horse', label: 'Galloping Horse', group: 'Creatures & Robots' },
  { id: 'creature_bird', label: 'Eagle / Bird', group: 'Creatures & Robots' },
  { id: 'creature_spider', label: 'Giant Spider', group: 'Creatures & Robots' },
  { id: 'creature_fish', label: 'Reef Shark / Fish', group: 'Creatures & Robots' },
  { id: 'creature_robot', label: 'Combat Mech Robot', group: 'Creatures & Robots' },
  { id: 'tree', label: 'Seeded Tree', group: 'Nature & Cosmic' },
  { id: 'bush', label: 'Flowering Bush', group: 'Nature & Cosmic' },
  { id: 'grass_field', label: 'Reactive Grass', group: 'Nature & Cosmic' },
  { id: 'stone', label: 'Boulder / Rock', group: 'Nature & Cosmic' },
  { id: 'cloud', label: 'Cumulus Cloud', group: 'Nature & Cosmic' },
  { id: 'planet', label: 'Ringed Planet', group: 'Nature & Cosmic' },
  { id: 'cave', label: 'Crystal Cave', group: 'Nature & Cosmic' },
  { id: 'dungeon', label: '5-Room Dungeon', group: 'Architecture & Props' },
  { id: 'house', label: 'Walkable House', group: 'Architecture & Props' },
  { id: 'building', label: 'Multi-Story Building', group: 'Architecture & Props' },
  { id: 'wall', label: 'Modular Wall', group: 'Architecture & Props' },
  { id: 'door', label: 'Animated Door', group: 'Architecture & Props' },
  { id: 'vehicle', label: 'Off-Road Rover', group: 'Architecture & Props' },
  { id: 'cart', label: 'Rolling Cart', group: 'Architecture & Props' },
  { id: 'weapon', label: 'Sword Weapon', group: 'Architecture & Props' },
  { id: 'chest', label: 'Treasure Chest', group: 'Architecture & Props' },
  { id: 'furniture', label: 'Tavern Furniture', group: 'Architecture & Props' }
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

const MODE_META: { id: StudioMode; label: string; shortLabel: string; icon: React.ReactNode }[] = [
  { id: 'create', label: 'Create & AI', shortLabel: 'Create', icon: <Box size={16} /> },
  { id: 'gear', label: 'Gear & Look', shortLabel: 'Gear', icon: <Shirt size={16} /> },
  { id: 'rig', label: 'Rig & Face', shortLabel: 'Rig', icon: <Sliders size={16} /> },
  { id: 'motion', label: 'Motion & QuickPlay', shortLabel: 'Motion', icon: <Film size={16} /> },
  { id: 'world', label: 'World, Speech & 2D', shortLabel: 'World', icon: <Castle size={16} /> },
  { id: 'review', label: 'QA, History & Ship', shortLabel: 'Ship', icon: <ShieldCheck size={16} /> }
];

export const App: React.FC = () => {
  const registry = useMemo(() => createDefaultProviderRegistry(), []);
  const viewportRef = useRef<StudioViewportHandle | null>(null);

  const [spec, setSpec] = useState<AssetSpec>(() => createDefaultAssetSpec());
  const [activeMode, setActiveMode] = useState<StudioMode>('create');
  const [createSubTab, setCreateSubTab] = useState<'local' | 'ai'>('ai');
  const [gearSubTab, setGearSubTab] = useState<'wardrobe' | 'style'>('wardrobe');
  const [motionSubTab, setMotionSubTab] = useState<'course' | 'library' | 'labs'>('course');
  const [worldSubTab, setWorldSubTab] = useState<'dungeon' | 'speech' | '2d'>('dungeon');
  const [rightTab, setRightTab] = useState<ReviewSubTab>('qa');

  // Dynamic scalable docking & mobile 3-detent bottom sheet
  const [leftDockOpen, setLeftDockOpen] = useState(true);
  const [rightDockOpen, setRightDockOpen] = useState(true);
  const [timelineExpanded, setTimelineExpanded] = useState(false);
  const [mobileSheet, setMobileSheet] = useState<SheetDetent>('collapsed');

  const [cmdOpen, setCmdOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [securityOpen, setSecurityOpen] = useState(false);
  const [settingsSection, setSettingsSection] = useState<'providers' | 'ai_llms' | 'add' | 'budgets' | 'sdk'>('providers');
  const [authState, setAuthState] = useState<AuthMeResponse | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [statusBanner, setStatusBanner] = useState<string>('ModelScaper Studio ready · ⌘K to search anything.');
  const [courseZone, setCourseZone] = useState<string>('');
  const [platformerHud, setPlatformerHud] = useState<PlatformerHudState | null>(null);

  const refreshAuth = async () => {
    try {
      const res = await fetch('/api/auth/me', { credentials: 'same-origin' });
      if (res.ok) {
        setAuthState((await res.json()) as AuthMeResponse);
      } else {
        setAuthState({
          authenticated: false,
          setupRequired: false,
          requireLogin: false,
          allowSelfRegistration: false,
          studioTitle: 'ModelScaper',
          user: null
        });
      }
    } catch {
      setAuthState({
        authenticated: false,
        setupRequired: false,
        requireLogin: false,
        allowSelfRegistration: false,
        studioTitle: 'ModelScaper',
        user: null
      });
    } finally {
      setAuthLoading(false);
    }
  };

  useEffect(() => {
    void refreshAuth();
  }, []);

  const handleLogout = async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' });
    } finally {
      setSecurityOpen(false);
      await refreshAuth();
    }
  };

  // External providers, AI LLM providers, & budgets persisted in IndexedDB
  const [providers, setProviders] = useState<ProviderInstanceConfig[]>(() => createInitialProviderConfigs(registry));
  const [budgetPolicy, setBudgetPolicy] = useState<BudgetPolicy>(DEFAULT_BUDGET_POLICY);
  const [llmProviders, setLlmProviders] = useState<LlmProviderKeyConfig[]>(() => createDefaultLlmProviderConfigs());
  const [thresholdPolicy, setThresholdPolicy] = useState<ThresholdPolicy>(DEFAULT_THRESHOLD_POLICY);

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
    multiView: false,
    playMode: false,
    obstacleCourseMode: 'off',
    platformerMode: 'off',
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
    triangles: 14000,
    vertices: 9000,
    bones: 52,
    maxInfluencesPerVertex: 4,
    blendShapes: 52,
    materials: 6,
    drawCalls: 42,
    estimatedGpuMemoryMb: 18.4,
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
      text: 'Shared Studio Tool Runner ready (executes the exact MCP tool schema). Try: "anime dwarf smith with greatsword", "cyberpunk dungeon", "switch to wolf", or "open provider settings".'
    }
  ]);

  const [exportTarget, setExportTarget] = useState<ExportTargetId>('godot');
  const [useImperial, setUseImperial] = useState(false);

  // Load persisted IndexedDB state on mount
  useEffect(() => {
    (async () => {
      const [
        loadedVersions,
        loadedProviders,
        loadedBudget,
        loadedLlmProviders,
        loadedThresholds,
        loadedCards,
        loadedDir,
        loadedVars
      ] = await Promise.all([
        loadAllVersionSnapshots(),
        loadKv<ProviderInstanceConfig[] | null>('providers', null),
        loadKv<BudgetPolicy>('budget_policy', DEFAULT_BUDGET_POLICY),
        loadKv<LlmProviderKeyConfig[] | null>('llm_providers', null),
        loadKv<ThresholdPolicy>('token_threshold_policy', DEFAULT_THRESHOLD_POLICY),
        loadKv<ApprovalCard[]>('approval_cards', []),
        loadKv<ProjectDirection | null>('direction', null),
        loadKv<ClipVariant[]>('clip_variants', [])
      ]);
      if (loadedVersions.length > 0) setVersions(loadedVersions);
      if (loadedProviders && loadedProviders.length > 0) setProviders(loadedProviders);
      setBudgetPolicy(loadedBudget);
      if (loadedLlmProviders && loadedLlmProviders.length > 0) setLlmProviders(loadedLlmProviders);
      setThresholdPolicy(loadedThresholds);
      setApprovalCards(loadedCards);
      if (loadedDir) setDirection(loadedDir);
      setSavedVariants(loadedVars);
    })();
  }, []);

  // Global keyboard shortcuts (Cmd/Ctrl+K, [ left dock, ] right dock, 1-6 modes)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen((o) => !o);
        return;
      }
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === '[') setLeftDockOpen((v) => !v);
      if (e.key === ']') setRightDockOpen((v) => !v);
      const numIdx = ['1', '2', '3', '4', '5', '6'].indexOf(e.key);
      if (numIdx >= 0 && MODE_META[numIdx]) {
        setActiveMode(MODE_META[numIdx].id);
        setLeftDockOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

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

  const isAnimatedAsset =
    spec.category === 'character_humanoid' ||
    spec.category === 'character_quadruped' ||
    spec.category.startsWith('creature_') ||
    spec.category === 'door' ||
    spec.category === 'cart' ||
    spec.category === 'vehicle' ||
    spec.category === 'chest' ||
    spec.category === 'planet' ||
    Boolean(spec.externalGlbUrl);

  const enabledExternalCount = providers.filter((p) => p.enabled && p.adapterId !== 'local_procedural').length;

  const toggleStrideCourse = (mode: 'off' | 'auto_run' | 'manual') => {
    setOverlays((o) => ({
      ...o,
      obstacleCourseMode: mode,
      platformerMode: 'off',
      playMode: false,
      showDungeonAroundChar: false
    }));
    setPlatformerHud(null);
    if (mode !== 'off') {
      setPlaying(true);
      setScrubTime(null);
      setMobileSheet('collapsed');
      if (spec.category !== 'character_humanoid' && !spec.externalGlbUrl) {
        commitSpecChange({ category: 'character_humanoid' }, 'Enter Stride Obstacle Course');
      }
      setStatusBanner(
        mode === 'auto_run'
          ? 'Stride 36m Obstacle Course: Auto-Running Sprint → Hurdle → Slide → Chasm Jump → Vault → Roll → Strike!'
          : 'Stride Course Manual Mode: WASD/D-Pad to run, Shift sprint, Space jump, C slide, F slash.'
      );
    } else {
      setCourseZone('');
      viewportRef.current?.setCameraPreset('three_quarter');
      setStatusBanner('Exited Stride Obstacle Course.');
    }
  };

  const togglePlatformerMode = (mode: 'off' | 'auto_demo' | 'manual') => {
    setOverlays((o) => ({
      ...o,
      platformerMode: mode,
      obstacleCourseMode: 'off',
      playMode: false,
      showDungeonAroundChar: false,
      multiView: mode !== 'off' ? false : o.multiView
    }));
    if (mode !== 'off') {
      setPlaying(true);
      setScrubTime(null);
      setMobileSheet('collapsed');
      if (spec.category !== 'character_humanoid' && !spec.externalGlbUrl) {
        commitSpecChange({ category: 'character_humanoid' }, 'Enter 2.5D Side-Scroller QuickPlay');
      }
      setStatusBanner(
        mode === 'auto_demo'
          ? 'QuickPlay 2.5D Side-Scroller: Auto-Demo running jumps, slide pipe, spring bounce & side-shooter!'
          : 'QuickPlay 2.5D Manual (Mario Physics): A/D run, Shift sprint, Space jump/double-jump (coyote+buffer), S+Space backflip/long-jump, S mid-air stomp, F shoot!'
      );
    } else {
      setCourseZone('');
      setPlatformerHud(null);
      viewportRef.current?.setCameraPreset('three_quarter');
      setStatusBanner('Exited 2.5D Side-Scroller Platformer.');
    }
  };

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
    setStatusBanner('Exported STL solid (geometry only, no materials).');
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
      'Auto-Optimize QA Fix'
    );
    setStatusBanner('Applied QA Auto-Fix (new version created).');
  };

  const handleAudioUpload = async (file: File) => {
    try {
      const arrayBuf = await file.arrayBuffer();
      const audioCtx = new AudioContext();
      const decoded = await audioCtx.decodeAudioData(arrayBuf);
      const solved = solveLipSyncFromAudioBuffer(decoded, file.name);
      setLipSyncTrack(solved);
      setLipSyncPlaying(true);
      setStatusBanner(`Solved ${solved.frames.length} viseme frames from "${file.name}".`);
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
    setStatusBanner(`Speaking ${speechLang === 'sv' ? 'Swedish' : 'English'} (${track.frames.length} visemes).`);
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
      setActiveTab: () => setActiveMode('create'),
      triggerImpact: (part, force) => viewportRef.current?.triggerImpact(part, force),
      openProviderSettings: () => setSettingsOpen(true),
      exportGlb: handleExportGLB
    });
    setAssistantLog((prev) => [...prev, { role: 'studio', text: res.reply, calls: res.toolCalls }]);
  };

  const commandItems = useMemo<CommandItem[]>(() => {
    const items: CommandItem[] = [
      {
        id: 'cmd-multiview',
        label: overlays.multiView ? 'Switch to Single Orbit View' : 'Enable Quad Multi-View (Orbit + Front + Side + Back)',
        category: 'Viewport',
        keywords: 'quad multi view sides front back',
        run: () => setOverlays((o) => ({ ...o, multiView: !o.multiView }))
      },
      {
        id: 'cmd-platformer-demo',
        label: 'QuickPlay: 2.5D Side-Scroller Platformer / Side-Shooter (Auto-Demo)',
        category: 'QuickPlay',
        keywords: 'mario wonder 2d side scroller platformer shooter quickplay jump',
        run: () => togglePlatformerMode('auto_demo')
      },
      {
        id: 'cmd-platformer-manual',
        label: 'QuickPlay: Play 2.5D Side-Scroller Manually (A/D, Space, S/C, F)',
        category: 'QuickPlay',
        keywords: 'mario wonder 2d side scroller manual play shoot',
        run: () => togglePlatformerMode('manual')
      },
      {
        id: 'cmd-pixel-converter',
        label: 'Open 3D-to-2D Pixel Art Sprite Converter (Platformer / Zelda Top-Down)',
        category: '2D Export',
        keywords: 'pixel art 2d sprite sheet zelda final fantasy platformer topdown converter',
        run: () => {
          setActiveMode('world');
          setWorldSubTab('2d');
          setLeftDockOpen(true);
          setMobileSheet('half');
        }
      },
      {
        id: 'cmd-stride-auto',
        label: 'Send Character Through Stride 36m Obstacle Course (Auto-Run)',
        category: 'Testing Course',
        keywords: 'stride obstacle hurdle slide jump vault run test',
        run: () => toggleStrideCourse('auto_run')
      },
      {
        id: 'cmd-stride-manual',
        label: 'Play Stride Obstacle Course Manually (WASD / Touch)',
        category: 'Testing Course',
        keywords: 'stride manual play',
        run: () => toggleStrideCourse('manual')
      },
      {
        id: 'cmd-providers',
        label: 'Open External Providers & AI LLM Settings (Tripo3D, GNM, Anthropic, OpenAI)',
        category: 'Settings',
        keywords: 'tripo meshy elevenlabs higgsfield gnm anthropic openai copilot openrouter api key',
        run: () => setSettingsOpen(true)
      },
      {
        id: 'cmd-security',
        label: 'Open Account, Passkeys, 2FA OTP, API/MCP Tokens & Users Admin',
        category: 'Security',
        keywords: 'login auth passkey totp otp qr recovery codes token pat roles users admin audit',
        run: () => setSecurityOpen(true)
      },
      {
        id: 'cmd-male-base',
        label: 'Load Bundled Tripo3D Male Base Human (66-Bone Mixamo Rig)',
        category: 'Create',
        keywords: 'human male base tripo rigged briefs',
        run: () =>
          commitSpecChange(
            {
              category: 'character_humanoid',
              name: BUNDLED_BASE_HUMANS.male.label,
              engine: 'provider',
              providerId: 'tripo3d',
              externalGlbUrl: BUNDLED_BASE_HUMANS.male.glbUrl,
              externalTaskId: 'bundled-tripo-male-base',
              externalPrompt: BUNDLED_BASE_HUMANS.male.prompt
            },
            'Load Bundled Male Base Human'
          )
      },
      {
        id: 'cmd-female-base',
        label: 'Load Bundled Tripo3D Female Base Human (66-Bone Mixamo Rig)',
        category: 'Create',
        keywords: 'human female base tripo rigged bra briefs',
        run: () =>
          commitSpecChange(
            {
              category: 'character_humanoid',
              name: BUNDLED_BASE_HUMANS.female.label,
              engine: 'provider',
              providerId: 'tripo3d',
              externalGlbUrl: BUNDLED_BASE_HUMANS.female.glbUrl,
              externalTaskId: 'bundled-tripo-female-base',
              externalPrompt: BUNDLED_BASE_HUMANS.female.prompt
            },
            'Load Bundled Female Base Human'
          )
      },
      {
        id: 'cmd-export-glb',
        label: 'Export Current Model as GLB',
        category: 'Export',
        run: () => void handleExportGLB()
      }
    ];

    for (const preset of GEAR_LOADOUT_PRESETS) {
      items.push({
        id: `kit-${preset.id}`,
        label: `Equip Gear Kit: ${preset.name}`,
        category: 'Gear Kit',
        keywords: preset.description,
        run: () => commitSpecChange({ gear: { ...spec.gear, ...preset.gear } }, `Equip Kit: ${preset.name}`)
      });
    }
    for (const look of PHASE1_LOOKS) {
      items.push({
        id: `look-${look.id}`,
        label: `Apply Style: ${look.label}`,
        category: 'Style',
        run: () =>
          commitSpecChange(
            { style: { ...spec.style, look: look.id, shadeSteps: look.defaultShadeSteps, outlineWidth: look.defaultOutlineWidth } },
            `Look: ${look.label}`
          )
      });
    }
    for (const cat of ASSET_CATEGORIES) {
      items.push({
        id: `asset-${cat.id}`,
        label: `Switch Asset: ${cat.label}`,
        category: 'Create',
        run: () =>
          commitSpecChange(
            { category: cat.id, name: cat.label, externalGlbUrl: null, engine: 'local_procedural' },
            `Switch to ${cat.label}`
          )
      });
    }
    for (const clip of PHASE1_HUMANOID_CLIPS.slice(0, 18)) {
      items.push({
        id: `clip-${clip.id}`,
        label: `Play Clip: ${clip.name}`,
        category: 'Motion',
        keywords: clip.tags.join(' '),
        run: () => {
          setSpec((s) => ({ ...s, activeClipId: clip.id }));
          setPlaying(true);
        }
      });
    }
    return items;
  }, [overlays.multiView, spec]);

  const formatMeasure = (m: number) => (useImperial ? `${(m * 3.28084).toFixed(2)} ft` : `${m.toFixed(2)} m`);
  const cam = (preset: CameraPreset) => viewportRef.current?.setCameraPreset(preset);

  const handleSelectMode = (mode: StudioMode, isMobileTap = false) => {
    if (isMobileTap) {
      if (activeMode === mode && mobileSheet !== 'collapsed') {
        setMobileSheet('collapsed');
      } else {
        setActiveMode(mode);
        setMobileSheet('half');
      }
      return;
    }
    if (activeMode === mode && leftDockOpen) {
      setLeftDockOpen(false);
    } else {
      setActiveMode(mode);
      setLeftDockOpen(true);
    }
  };

  // Shared Review/Ship Panel Body (used both in Desktop Right Dock and Mobile "Ship" Mode!)
  const renderReviewContent = () => (
    <>
      <div className="ms-segmented">
        <button className={`ms-seg-btn ${rightTab === 'qa' ? 'active' : ''}`} onClick={() => setRightTab('qa')}>
          QA &amp; Export
        </button>
        <button className={`ms-seg-btn ${rightTab === 'library' ? 'active' : ''}`} onClick={() => setRightTab('library')}>
          History
        </button>
        <button className={`ms-seg-btn ${rightTab === 'approval' ? 'active' : ''}`} onClick={() => setRightTab('approval')}>
          Approval
        </button>
        <button className={`ms-seg-btn ${rightTab === 'assistant' ? 'active' : ''}`} onClick={() => setRightTab('assistant')}>
          Tools
        </button>
      </div>

      {rightTab === 'qa' && (
        <>
          <div className="ms-section">
            <div className="ms-section-title">
              <span>Performance &amp; Stress Test</span>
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
                <span>Stress Test Copies</span>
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
            <div className="ms-section-title">Multi-Engine &amp; 3D Print Export</div>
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
              <button className="ms-btn primary" onClick={() => void handleExportGLB()}>
                <Download size={13} /> GLB Binary
              </button>
              <button className="ms-btn" onClick={handleExportSTL}>
                <Download size={13} /> 3D Print STL
              </button>
            </div>
            <button className="ms-btn" onClick={handleExportPackageManifest}>
              <CheckCircle2 size={13} /> Export {exportTarget.toUpperCase()} Manifest + CREDITS
            </button>
          </div>
        </>
      )}

      {rightTab === 'library' && (
        <>
          <div className="ms-section">
            <div className="ms-section-title">Model Library &amp; IndexedDB History</div>
            <div style={{ fontSize: 11, color: '#fcd34d', background: 'rgba(245,158,11,0.1)', padding: '6px 8px', borderRadius: 6 }}>
              Stored locally in this browser. Export a backup file to save or transfer.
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
                  setStatusBanner('Exported project backup (provider secrets stripped).');
                }}
              >
                <Download size={12} /> Backup
              </button>
              <label className="ms-btn ms-btn-sm" style={{ cursor: 'pointer' }}>
                <Upload size={12} /> Import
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
                Make any change to record immutable version snapshots here.
              </div>
            ) : (
              versions.map((v) => (
                <div key={v.versionId} className="ms-section" style={{ padding: 8 }}>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    {v.thumbnailDataUrl && (
                      <img
                        src={v.thumbnailDataUrl}
                        alt={`v${v.version}`}
                        style={{ width: 52, height: 36, borderRadius: 5, objectFit: 'cover', border: '1px solid #22304f' }}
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
              summary: `${spec.category}, ${spec.style.proportions}, ${metrics.triangles.toLocaleString()} tris`,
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
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, flex: 1 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
            <a
              href="/llms.txt"
              target="_blank"
              rel="noreferrer"
              className="ms-badge cyan"
              style={{ textDecoration: 'none' }}
              title="Open machine-readable llms.txt instructions for Claude Code & external MCP agents"
            >
              /llms.txt (Agent &amp; MCP Guide) ↗
            </a>
            <button
              className="ms-btn ms-btn-sm"
              onClick={() => {
                setSettingsSection('ai_llms');
                setSettingsOpen(true);
              }}
            >
              AI Keys &amp; Caps
            </button>
          </div>
          <AiHarnessPanel
            spec={spec}
            onUpdateSpec={(patch, reason) => commitSpecChange(patch, reason)}
            toolContext={{
              getSpec: () => spec,
              updateSpec: (patch, reason) => commitSpecChange(patch, reason),
              setActiveTab: () => setActiveMode('create'),
              triggerImpact: (part, force) => viewportRef.current?.triggerImpact(part, force),
              openProviderSettings: () => {
                setSettingsSection('ai_llms');
                setSettingsOpen(true);
              },
              exportGlb: handleExportGLB
            } satisfies StudioToolContext}
            metrics={metrics}
            llmProviders={llmProviders}
            thresholdPolicy={thresholdPolicy}
            ledger={globalTokenLedger}
            onOpenAiSettings={() => {
              setSettingsSection('ai_llms');
              setSettingsOpen(true);
            }}
            onApplyWorkflowSpec={(nextSpec, reason) => {
              commitSpecChange(nextSpec, reason);
              setStatusBanner(`Applied AI Critique Workflow result: ${reason}`);
            }}
          />
        </div>
      )}
    </>
  );

  const activeModeLabel = MODE_META.find((m) => m.id === activeMode)?.label ?? 'Studio';

  if (authLoading) {
    return (
      <div
        className="ms-shell"
        style={{ alignItems: 'center', justifyContent: 'center', color: '#94a3b8', fontSize: 13 }}
      >
        Loading ModelScaper Studio...
      </div>
    );
  }

  if (authState && (authState.setupRequired || (authState.requireLogin && !authState.authenticated))) {
    return <AuthGate authState={authState} onAuthenticated={refreshAuth} />;
  }

  return (
    <div className="ms-shell">
      {/* CLEAN 46PX TOP BAR (UNIFIED DESKTOP + MOBILE) */}
      <header className="ms-topbar">
        <div className="ms-brand">
          <div className="ms-brand-badge">
            <Box size={14} color="#fff" />
          </div>
          <span>{authState?.studioTitle || 'ModelScaper'}</span>
          <span className="ms-badge cyan ms-desktop-only">v0.1</span>
          <span
            className="ms-desktop-only"
            style={{ fontSize: 11.5, color: '#94a3b8', fontWeight: 400, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}
          >
            {spec.name} · v{spec.version}
          </span>
        </div>

        <div className="ms-topbar-actions">
          <button className="ms-btn ms-btn-sm" onClick={() => setCmdOpen(true)} title="Command Palette (Cmd/Ctrl+K)">
            <Command size={12} /> <span className="ms-desktop-only">Search ⌘K</span>
          </button>

          <button
            className={`ms-btn ms-btn-sm ${overlays.multiView ? 'active' : ''}`}
            onClick={() => setOverlays((o) => ({ ...o, multiView: !o.multiView }))}
            title="Toggle Quad Multi-View (Orbit + Front + Side + Back)"
          >
            <Columns2 size={13} /> <span>4-View</span>
          </button>

          <button
            className={`ms-btn ms-btn-sm ${overlays.obstacleCourseMode !== 'off' ? 'success' : ''}`}
            onClick={() => toggleStrideCourse(overlays.obstacleCourseMode === 'off' ? 'auto_run' : 'off')}
            title="Send Character Through Stride 36m Obstacle Course"
          >
            <Footprints size={13} /> <span><span className="ms-desktop-only">Stride&nbsp;</span>Course</span>
          </button>

          <button
            className={`ms-btn ms-btn-sm ms-desktop-only ${overlays.platformerMode !== 'off' ? 'success' : ''}`}
            onClick={() => togglePlatformerMode(overlays.platformerMode === 'off' ? 'auto_demo' : 'off')}
            title="QuickPlay 2.5D Side-Scroller Platformer & Side-Shooter (Super Dario Style)"
          >
            <Gamepad2 size={13} /> 2D Run
          </button>

          <button
            className={`ms-btn ms-btn-sm ms-desktop-only ${overlays.playMode ? 'success' : ''}`}
            onClick={() => {
              const nextPlay = !overlays.playMode;
              setOverlays((o) => ({
                ...o,
                playMode: nextPlay,
                obstacleCourseMode: 'off',
                platformerMode: 'off',
                showDungeonAroundChar: nextPlay
              }));
              setPlatformerHud(null);
              if (nextPlay && spec.category !== 'character_humanoid' && !spec.externalGlbUrl) {
                commitSpecChange({ category: 'character_humanoid' }, 'Enter Dungeon Play Mode');
              }
            }}
          >
            <Castle size={13} /> Play
          </button>

          <button className="ms-btn ms-btn-sm ms-desktop-only" onClick={handleCopySpec} title="Copy AssetSpec JSON">
            <ClipboardCopy size={13} />
          </button>

          <button className="ms-btn ms-btn-sm primary ms-desktop-only" onClick={() => void handleExportGLB()}>
            <Download size={13} /> GLB
          </button>

          <button
            className="ms-btn ms-btn-sm"
            onClick={() => setSettingsOpen(true)}
            style={{ borderColor: '#38bdf8', background: 'rgba(56, 189, 248, 0.14)', color: '#e0f2fe' }}
            title="External Asset Providers, AI LLMs & Token Ledger"
          >
            <Settings size={13} />
            <span className="ms-desktop-only">Providers</span>
            <span className="ms-badge cyan">{providers.length}</span>
            {enabledExternalCount > 0 && <span className="ms-badge green ms-desktop-only">{enabledExternalCount}</span>}
          </button>

          {authState && (
            <button
              className="ms-btn ms-btn-sm"
              onClick={() => setSecurityOpen(true)}
              style={{ borderColor: 'rgba(16,185,129,0.55)', background: 'rgba(16,185,129,0.12)', color: '#d1fae5' }}
              title="Account, Passkeys, 2FA OTP, API/MCP Tokens, Roles & Audit Log"
            >
              {authState.user ? <UserCheck size={13} /> : <KeyRound size={13} />}
              <span className="ms-desktop-only">{authState.user ? authState.user.username : 'Security'}</span>
              {authState.user && (
                <span className="ms-badge green ms-desktop-only" style={{ textTransform: 'uppercase' }}>
                  {authState.user.role}
                </span>
              )}
            </button>
          )}

          <button
            className="ms-btn ms-btn-sm ms-desktop-only"
            onClick={() => setRightDockOpen((v) => !v)}
            title="Toggle Right Dock (])"
          >
            {rightDockOpen ? <PanelRightClose size={13} /> : <PanelRightOpen size={13} />}
          </button>
        </div>
      </header>

      {/* UNIFIED ADAPTIVE WORKSPACE (DESKTOP RAIL+DOCKS / MOBILE VIEWPORT+BOTTOM-SHEET) */}
      <div className="ms-workspace">
        {/* DESKTOP 6-MODE VERTICAL ACTIVITY RAIL */}
        <nav className="ms-rail" aria-label="Studio Modes">
          {MODE_META.map((m) => (
            <button
              key={m.id}
              className={`ms-rail-btn ${activeMode === m.id && leftDockOpen ? 'active' : ''}`}
              onClick={() => handleSelectMode(m.id, false)}
              title={`${m.label} (${MODE_META.indexOf(m) + 1})`}
            >
              {m.icon}
              <span>{m.shortLabel}</span>
            </button>
          ))}
          <div style={{ flex: 1 }} />
          <button
            className="ms-rail-btn"
            onClick={() => setLeftDockOpen((v) => !v)}
            title="Toggle Left Inspector ([)"
          >
            {leftDockOpen ? <PanelLeftClose size={15} /> : <PanelLeftOpen size={15} />}
          </button>
        </nav>

        {/* CENTER 3D VIEWPORT (Placed before inspector in flex column on mobile so 3D model is ALWAYS on top!) */}
        {/* On desktop we order via CSS order: rail(1) -> inspector(2) -> viewport(3) -> right-dock(4) */}
        <main className="ms-viewport-wrap" style={{ order: 2 }}>
          <div className={`ms-hud-top ${overlays.multiView ? 'multiview' : ''}`}>
            <div className="ms-hud-group">
              <button
                className={`ms-btn ms-btn-sm ${overlays.wireframe ? 'active' : ''}`}
                onClick={() => setOverlays((o) => ({ ...o, wireframe: !o.wireframe }))}
              >
                Wire
              </button>
              <button
                className={`ms-btn ms-btn-sm ${overlays.skeleton ? 'active' : ''}`}
                onClick={() => setOverlays((o) => ({ ...o, skeleton: !o.skeleton }))}
              >
                Skel
              </button>
              <button
                className={`ms-btn ms-btn-sm ms-desktop-only ${overlays.weights ? 'active' : ''}`}
                onClick={() => setOverlays((o) => ({ ...o, weights: !o.weights }))}
              >
                Weights
              </button>
              <button
                className={`ms-btn ms-btn-sm ms-desktop-only ${overlays.jointLimits ? 'active' : ''}`}
                onClick={() => setOverlays((o) => ({ ...o, jointLimits: !o.jointLimits }))}
              >
                Limits
              </button>
            </div>

            <div className="ms-hud-group">
              {platformerHud && overlays.platformerMode !== 'off' && (
                <span className="ms-pill pass">
                  <Gamepad2 size={12} /> {platformerHud.zoneLabel} · 🪙 {platformerHud.coins}/{platformerHud.totalCoins} · ⭐ {platformerHud.score}
                </span>
              )}
              {courseZone && overlays.obstacleCourseMode === 'auto_run' && (
                <span className="ms-pill pass">
                  <Footprints size={12} /> {courseZone}
                </span>
              )}
              <button
                type="button"
                className={`ms-pill ${qaReport.overall}`}
                style={{ cursor: 'pointer' }}
                onClick={() => {
                  setRightTab('qa');
                  setRightDockOpen(true);
                  setActiveMode('review');
                }}
              >
                <ShieldCheck size={12} /> {qaReport.overall.toUpperCase()} · {metrics.triangles.toLocaleString()} tris
              </button>
              <span className="ms-pill ms-desktop-only">
                <Activity size={12} color="#38bdf8" /> {metrics.fps} fps · {metrics.bones} bones
              </span>
            </div>
          </div>

          {/* 1-TAP CAMERA PRESET & ZOOM STRIP (Works identically on Desktop & Mobile!) */}
          <div className="ms-cam-strip">
            <button className="ms-cam-btn" onClick={() => cam('three_quarter')} title="3/4 Orbit View">
              3/4
            </button>
            <button className="ms-cam-btn" onClick={() => cam('front')} title="Front View">
              FRT
            </button>
            <button className="ms-cam-btn" onClick={() => cam('back')} title="Back View (Inspect Backpack)">
              BCK
            </button>
            <button className="ms-cam-btn" onClick={() => cam('left')} title="Side View">
              SID
            </button>
            <button className="ms-cam-btn" onClick={() => cam('zoom_in')} title="Zoom In">
              <ZoomIn size={14} />
            </button>
            <button className="ms-cam-btn" onClick={() => cam('zoom_out')} title="Zoom Out">
              <ZoomOut size={14} />
            </button>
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
            onCourseZoneChange={setCourseZone}
            onPlatformerHudChange={setPlatformerHud}
            onLoadError={(msg) => setStatusBanner(msg)}
            onPlayInteract={(msg) => {
              setOverlays((o) => ({ ...o, doorOpen: !o.doorOpen, chestOpen: !o.chestOpen, leverPulled: !o.leverPulled }));
              setStatusBanner(msg);
            }}
          />

          {/* Touch / On-screen Play Controls for Side-Scroller, Stride Manual Course, or Dungeon Play Mode */}
          {(overlays.playMode || overlays.obstacleCourseMode === 'manual' || overlays.platformerMode === 'manual') && (
            <>
              <div className="ms-touch-dpad">
                <div />
                <button
                  className="ms-cam-btn"
                  onPointerDown={() => viewportRef.current?.setPlayMoveKey('w', true)}
                  onPointerUp={() => viewportRef.current?.setPlayMoveKey('w', false)}
                  onPointerLeave={() => viewportRef.current?.setPlayMoveKey('w', false)}
                >
                  ▲
                </button>
                <div />
                <button
                  className="ms-cam-btn"
                  onPointerDown={() => viewportRef.current?.setPlayMoveKey('a', true)}
                  onPointerUp={() => viewportRef.current?.setPlayMoveKey('a', false)}
                  onPointerLeave={() => viewportRef.current?.setPlayMoveKey('a', false)}
                >
                  ◀
                </button>
                <button
                  className="ms-cam-btn"
                  onPointerDown={() => viewportRef.current?.setPlayMoveKey('s', true)}
                  onPointerUp={() => viewportRef.current?.setPlayMoveKey('s', false)}
                  onPointerLeave={() => viewportRef.current?.setPlayMoveKey('s', false)}
                >
                  ▼
                </button>
                <button
                  className="ms-cam-btn"
                  onPointerDown={() => viewportRef.current?.setPlayMoveKey('d', true)}
                  onPointerUp={() => viewportRef.current?.setPlayMoveKey('d', false)}
                  onPointerLeave={() => viewportRef.current?.setPlayMoveKey('d', false)}
                >
                  ▶
                </button>
              </div>
              <div
                style={{
                  position: 'absolute',
                  bottom: 46,
                  right: 12,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                  zIndex: 16
                }}
              >
                <button className="ms-btn ms-btn-sm primary" onClick={() => viewportRef.current?.sendPlayInput('jump')}>
                  Jump
                </button>
                <button className="ms-btn ms-btn-sm" onClick={() => viewportRef.current?.sendPlayInput('crouch')}>
                  Slide / Crouch
                </button>
                <button
                  className="ms-btn ms-btn-sm"
                  onClick={() =>
                    viewportRef.current?.sendPlayInput(overlays.platformerMode === 'manual' ? 'shoot' : 'slash')
                  }
                >
                  {overlays.platformerMode === 'manual' ? 'Shoot Bolt (F)' : 'Slash'}
                </button>
                <button className="ms-btn ms-btn-sm" onClick={() => viewportRef.current?.sendPlayInput('reset')}>
                  Reset
                </button>
              </div>
            </>
          )}

          <div className="ms-hud-bottom">
            <div className="ms-pill" style={{ maxWidth: '72%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {statusBanner}
            </div>
          </div>
        </main>

        {/* CONTEXT-AWARE INSPECTOR (Desktop Left Dock / Mobile 3-Detent Bottom Sheet) */}
        {(leftDockOpen || mobileSheet !== 'collapsed') && (
          <aside
            className={`ms-inspector sheet-${mobileSheet}`}
            style={{ order: 1 }}
            aria-label={activeModeLabel}
          >
            {/* Desktop Inspector Header */}
            <div className="ms-inspector-header">
              <span>{activeModeLabel}</span>
              <button className="ms-btn ms-btn-sm" onClick={() => setLeftDockOpen(false)} title="Collapse Panel ([)">
                <PanelLeftClose size={12} />
              </button>
            </div>

            {/* Mobile 3-Detent Bottom Sheet Header (Half / Expanded / Collapse) */}
            <div className="ms-mobile-sheet-bar">
              <span>{activeModeLabel}</span>
              <div style={{ display: 'flex', gap: 6 }}>
                <button
                  className="ms-btn ms-btn-sm"
                  onClick={() => setMobileSheet((s) => (s === 'expanded' ? 'half' : 'expanded'))}
                >
                  {mobileSheet === 'expanded' ? <ChevronDown size={13} /> : <ChevronUp size={13} />}
                  {mobileSheet === 'expanded' ? 'Half' : 'Full'}
                </button>
                <button className="ms-btn ms-btn-sm" onClick={() => setMobileSheet('collapsed')}>
                  Hide
                </button>
              </div>
            </div>

            <div className="ms-panel-body">
              {/* MODE 1: CREATE & AI PROVIDERS */}
              {activeMode === 'create' && (
                <>
                  <div className="ms-segmented">
                    <button
                      className={`ms-seg-btn ${createSubTab === 'ai' ? 'active' : ''}`}
                      onClick={() => setCreateSubTab('ai')}
                    >
                      GNM &amp; Tripo3D
                    </button>
                    <button
                      className={`ms-seg-btn ${createSubTab === 'local' ? 'active' : ''}`}
                      onClick={() => setCreateSubTab('local')}
                    >
                      Universal Studio (Free)
                    </button>
                  </div>

                  {createSubTab === 'ai' && (
                    <>
                      <GnmGenerateCard
                        onModelReady={({ glbUrl, variant, seed, expression, label }) => {
                          commitSpecChange(
                            {
                              name: label,
                              category: 'character_humanoid',
                              engine: 'provider',
                              providerId: 'google_gnm',
                              externalGlbUrl: glbUrl,
                              externalTaskId: `gnm-${variant}-${seed}`,
                              externalPrompt: `Google GNM V4 ${variant} (seed ${seed})`,
                              expression: (expression === 'jawOpen' || expression === 'blink' ? 'neutral' : expression) as ExpressionId
                            },
                            `Loaded ${label}`
                          );
                          setStatusBanner(
                            `Loaded ${label} (Apache 2.0) — test 13 Expressions & EN/SV Lip Sync in Rig & Face!`
                          );
                        }}
                        onStatusMessage={setStatusBanner}
                      />
                      <TripoGenerateCard
                        onModelReady={({ glbUrl, taskId, prompt, creditsConsumed, rigged, label, clearGear }) => {
                          const unarmored = GEAR_LOADOUT_PRESETS.find((p) => p.id === 'unarmored');
                          const displayLabel = label ?? (rigged ? 'Tripo3D Rigged Human' : 'Tripo3D Human');
                          commitSpecChange(
                            {
                              name: displayLabel,
                              category: 'character_humanoid',
                              engine: 'provider',
                              providerId: 'tripo3d',
                              externalGlbUrl: glbUrl,
                              externalTaskId: taskId,
                              externalPrompt: prompt,
                              ...(clearGear && unarmored ? { gear: { ...spec.gear, ...unarmored.gear } } : {})
                            },
                            `Loaded ${displayLabel} (${creditsConsumed ?? '?'} cr)`
                          );
                          setStatusBanner(
                            `Loaded ${displayLabel} (${rigged ? 'Mixamo biped rig' : 'PBR mesh'}) — equip gear or test in Stride / 2D Run!`
                          );
                        }}
                        onStatusMessage={setStatusBanner}
                        onOpenSettings={() => setSettingsOpen(true)}
                      />
                    </>
                  )}

                  {createSubTab === 'local' && (
                    <div className="ms-section">
                      <div className="ms-section-title">
                        <span>Bundled Humanoid Rigs &amp; Generators</span>
                        <button
                          className="ms-btn ms-btn-sm"
                          onClick={() => commitSpecChange({ seed: Math.floor(Math.random() * 9999) }, 'Randomize Seed')}
                        >
                          Seed #{spec.seed}
                        </button>
                      </div>
                      <div className="ms-grid-2">
                        <button
                          className={`ms-btn ms-btn-sm ${spec.externalGlbUrl === BUNDLED_BASE_HUMANS.male.glbUrl ? 'success' : ''}`}
                          onClick={() =>
                            commitSpecChange(
                              {
                                category: 'character_humanoid',
                                name: BUNDLED_BASE_HUMANS.male.label,
                                engine: 'provider',
                                providerId: 'tripo3d',
                                externalGlbUrl: BUNDLED_BASE_HUMANS.male.glbUrl,
                                externalTaskId: 'bundled-tripo-male-base',
                                externalPrompt: BUNDLED_BASE_HUMANS.male.prompt
                              },
                              'Switch to Bundled Male Base Human'
                            )
                          }
                        >
                          Male Base (Rigged)
                        </button>
                        <button
                          className={`ms-btn ms-btn-sm ${spec.externalGlbUrl === BUNDLED_BASE_HUMANS.female.glbUrl ? 'success' : ''}`}
                          onClick={() =>
                            commitSpecChange(
                              {
                                category: 'character_humanoid',
                                name: BUNDLED_BASE_HUMANS.female.label,
                                engine: 'provider',
                                providerId: 'tripo3d',
                                externalGlbUrl: BUNDLED_BASE_HUMANS.female.glbUrl,
                                externalTaskId: 'bundled-tripo-female-base',
                                externalPrompt: BUNDLED_BASE_HUMANS.female.prompt
                              },
                              'Switch to Bundled Female Base Human'
                            )
                          }
                        >
                          Female Base (Rigged)
                        </button>
                      </div>
                      {(['Characters', 'Creatures & Robots', 'Nature & Cosmic', 'Architecture & Props'] as const).map((groupName) => (
                        <div key={groupName} style={{ display: 'flex', flexDirection: 'column', gap: 5, marginTop: 4 }}>
                          <div style={{ fontSize: 10.5, fontWeight: 700, color: '#7dd3fc', letterSpacing: '0.04em', textTransform: 'uppercase' }}>
                            {groupName}
                          </div>
                          <div className="ms-grid-2">
                            {ASSET_CATEGORIES.filter((c) => c.group === groupName).map((cat) => (
                              <button
                                key={cat.id}
                                className={`ms-btn ms-btn-sm ${!spec.externalGlbUrl && spec.category === cat.id ? 'active' : ''}`}
                                onClick={() => {
                                  const defaultClip = cat.id === 'character_quadruped' ? 'quad_trot' : 'idle';
                                  commitSpecChange(
                                    {
                                      category: cat.id,
                                      name: cat.id === 'character_humanoid' ? 'Low-Poly Procedural Rig' : cat.label,
                                      activeClipId: defaultClip,
                                      externalGlbUrl: null,
                                      externalTaskId: null,
                                      engine: 'local_procedural',
                                      providerId: null
                                    },
                                    `Switch to ${cat.label}`
                                  );
                                }}
                                style={{ justifyContent: 'flex-start' }}
                              >
                                {cat.id === 'character_humanoid' ? 'Low-Poly Rig' : cat.label}
                              </button>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Quick testing shortcuts */}
                  <div className="ms-section">
                    <div className="ms-section-title">Quick Inspect &amp; Test</div>
                    <div className="ms-grid-2">
                      <button
                        className={`ms-btn ms-btn-sm ${overlays.multiView ? 'active' : ''}`}
                        onClick={() => setOverlays((o) => ({ ...o, multiView: !o.multiView }))}
                      >
                        <Columns2 size={12} /> {overlays.multiView ? 'Single View' : '4-Side Multi-View'}
                      </button>
                      <button
                        className={`ms-btn ms-btn-sm ${overlays.platformerMode !== 'off' ? 'success' : ''}`}
                        onClick={() => togglePlatformerMode(overlays.platformerMode === 'off' ? 'auto_demo' : 'off')}
                      >
                        <Gamepad2 size={12} /> 2D Side-Scroller
                      </button>
                      <button
                        className={`ms-btn ms-btn-sm ${overlays.obstacleCourseMode === 'auto_run' ? 'success' : ''}`}
                        onClick={() => toggleStrideCourse(overlays.obstacleCourseMode === 'auto_run' ? 'off' : 'auto_run')}
                      >
                        <Footprints size={12} /> Stride Course
                      </button>
                      <button
                        className="ms-btn ms-btn-sm"
                        onClick={() => {
                          setActiveMode('world');
                          setWorldSubTab('2d');
                        }}
                      >
                        <Sparkles size={12} /> 3D→2D Pixels
                      </button>
                    </div>
                  </div>
                </>
              )}

              {/* MODE 2: GEAR & LOOK */}
              {activeMode === 'gear' && (
                <>
                  <div className="ms-segmented">
                    <button
                      className={`ms-seg-btn ${gearSubTab === 'wardrobe' ? 'active' : ''}`}
                      onClick={() => setGearSubTab('wardrobe')}
                    >
                      Gear &amp; Wardrobe
                    </button>
                    <button
                      className={`ms-seg-btn ${gearSubTab === 'style' ? 'active' : ''}`}
                      onClick={() => setGearSubTab('style')}
                    >
                      Style &amp; Body
                    </button>
                  </div>

                  {gearSubTab === 'wardrobe' && (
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

                  {gearSubTab === 'style' && (
                    <>
                      <div className="ms-section">
                        <div className="ms-section-title">Style Gallery (6 Live Looks)</div>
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
                                  `Detail: ${e.target.value}`
                                )
                              }
                            >
                              <option value="hero">Hero (Fingers+Toes)</option>
                              <option value="standard">Standard</option>
                              <option value="crowd">Crowd</option>
                            </select>
                          </div>
                        </div>

                        <div className="ms-field">
                          <label>
                            <span>Triangle Target</span>
                            <span>{spec.triangleTarget.toLocaleString()}</span>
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
                            <label>Stepped FPS</label>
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
                              <option value={0}>Smooth 60</option>
                              <option value={8}>8 fps</option>
                              <option value={12}>12 fps</option>
                              <option value={15}>15 fps</option>
                            </select>
                          </div>
                        </div>
                      </div>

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
                      </div>
                    </>
                  )}
                </>
              )}

              {/* MODE 3: RIG & FACE */}
              {activeMode === 'rig' && (
                <>
                  <div className="ms-section">
                    <div className="ms-section-title">Joint Limits &amp; Two-Bone IK</div>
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
                      Enable Live Hand IK Targets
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
                      </div>
                    )}
                  </div>

                  <div className="ms-section">
                    <div className="ms-section-title">
                      <span>Face, Eyes &amp; 13 Expressions</span>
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
                            setOverlays((o) => ({ ...o, eyeTarget: [Number(e.target.value), o.eyeTarget[1], o.eyeTarget[2]] }))
                          }
                        />
                      </div>
                      <div className="ms-field">
                        <label>Blink</label>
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
                    <div className="ms-section-title">Hand Poses (14) &amp; Toes</div>
                    <div className="ms-grid-2">
                      <div className="ms-field">
                        <label>Right Hand</label>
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
                        <label>Left Hand</label>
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
                  </div>
                </>
              )}

              {/* MODE 4: MOTION & STRIDE OBSTACLE COURSE */}
              {activeMode === 'motion' && (
                <>
                  <div className="ms-segmented">
                    <button
                      className={`ms-seg-btn ${motionSubTab === 'course' ? 'active' : ''}`}
                      onClick={() => setMotionSubTab('course')}
                    >
                      Stride Course
                    </button>
                    <button
                      className={`ms-seg-btn ${motionSubTab === 'library' ? 'active' : ''}`}
                      onClick={() => setMotionSubTab('library')}
                    >
                      Clips ({visibleClips.length})
                    </button>
                    <button
                      className={`ms-seg-btn ${motionSubTab === 'labs' ? 'active' : ''}`}
                      onClick={() => setMotionSubTab('labs')}
                    >
                      Combat &amp; Impact
                    </button>
                  </div>

                  {motionSubTab === 'course' && (
                    <>
                      <div className="ms-section" style={{ borderColor: 'rgba(56,189,248,0.45)' }}>
                        <div className="ms-section-title">
                          <span>QuickPlay: 2.5D Side-Scroller Platformer</span>
                          <Gamepad2 size={13} color="#38bdf8" />
                        </div>
                        <div style={{ fontSize: 11.5, color: '#94a3b8', lineHeight: 1.45 }}>
                          Mario-physics 2.5D side-view course with <b>coyote time</b>, <b>jump buffer</b>,{' '}
                          <b>apex hang-time</b>, <b>crouch backflip</b>, <b>sprint long-jump</b>,{' '}
                          <b>mid-air stomp</b>, <b>warp pipe slide</b>, <b>19 coins</b>, and{' '}
                          <b>side-shooter energy bolts (F)</b>!
                        </div>
                        <div className="ms-grid-2">
                          <button
                            className={`ms-btn ${overlays.platformerMode === 'auto_demo' ? 'success' : 'primary'}`}
                            onClick={() =>
                              togglePlatformerMode(overlays.platformerMode === 'auto_demo' ? 'off' : 'auto_demo')
                            }
                          >
                            <Play size={13} /> {overlays.platformerMode === 'auto_demo' ? 'Stop 2D Demo' : '2D Auto-Demo'}
                          </button>
                          <button
                            className={`ms-btn ${overlays.platformerMode === 'manual' ? 'success' : ''}`}
                            onClick={() =>
                              togglePlatformerMode(overlays.platformerMode === 'manual' ? 'off' : 'manual')
                            }
                          >
                            <Gamepad2 size={13} /> {overlays.platformerMode === 'manual' ? 'Exit 2D Play' : 'Manual 2D Play'}
                          </button>
                        </div>
                        {overlays.platformerMode !== 'off' && (
                          <button className="ms-btn ms-btn-sm" onClick={() => togglePlatformerMode('off')}>
                            Return to Studio Pedestal
                          </button>
                        )}
                      </div>

                      <div className="ms-section">
                        <div className="ms-section-title">
                          <span>Stride 36m Obstacle Testing Track</span>
                          <Footprints size={13} color="#38bdf8" />
                        </div>
                        <div style={{ fontSize: 11.5, color: '#94a3b8', lineHeight: 1.45 }}>
                          Send your character (Local Rig or Tripo3D Rigged Human with any equipped armor &amp; backpack) through a
                          metered 36m locomotion track: <b>Sprint → Low Hurdle → Tactical Slide → Chasm Gap Jump → Vault Block → Stairs → Drop Roll → Target Strike</b>.
                        </div>
                        <div className="ms-grid-2">
                          <button
                            className={`ms-btn ${overlays.obstacleCourseMode === 'auto_run' ? 'success' : 'primary'}`}
                            onClick={() =>
                              toggleStrideCourse(overlays.obstacleCourseMode === 'auto_run' ? 'off' : 'auto_run')
                            }
                          >
                            <Play size={13} /> {overlays.obstacleCourseMode === 'auto_run' ? 'Stop Auto-Run' : 'Auto-Run Course'}
                          </button>
                          <button
                            className={`ms-btn ${overlays.obstacleCourseMode === 'manual' ? 'success' : ''}`}
                            onClick={() =>
                              toggleStrideCourse(overlays.obstacleCourseMode === 'manual' ? 'off' : 'manual')
                            }
                          >
                            <Gamepad2 size={13} /> Manual Drive
                          </button>
                        </div>
                        {overlays.obstacleCourseMode !== 'off' && (
                          <button className="ms-btn ms-btn-sm" onClick={() => toggleStrideCourse('off')}>
                            Return to Studio Pedestal
                          </button>
                        )}
                        <div style={{ fontSize: 11, color: '#cbd5e1', marginTop: 4 }}>
                          Quick Parkour Test Kit:
                        </div>
                        <button
                          className="ms-btn ms-btn-sm"
                          onClick={() => {
                            const runner = GEAR_LOADOUT_PRESETS[0];
                            commitSpecChange({ gear: { ...spec.gear, ...runner.gear } }, 'Equip Stride Runner Kit');
                          }}
                        >
                          Equip Standard &ldquo;Stride Runner&rdquo; Gear Kit
                        </button>
                      </div>
                    </>
                  )}

                  {motionSubTab === 'library' && (
                    <>
                      <div className="ms-section">
                        <input
                          className="ms-input"
                          placeholder="Search clips (sprint, slide, sword, bow, rifle, crawl...)"
                          value={clipSearch}
                          onChange={(e) => setClipSearch(e.target.value)}
                        />
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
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
                          <span>ClipVariant Sliders</span>
                          <button
                            className="ms-btn ms-btn-sm"
                            onClick={() => {
                              const saved = {
                                ...clipVariant,
                                id: `var-${Date.now()}`,
                                baseClipId: spec.activeClipId,
                                name: `${activeClip.name} (${clipVariant.speed.toFixed(1)}x)`
                              };
                              const next = [saved, ...savedVariants].slice(0, 12);
                              setSavedVariants(next);
                              void saveKv('clip_variants', next);
                              setStatusBanner(`Saved ClipVariant "${saved.name}".`);
                            }}
                          >
                            Save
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
                        </div>
                      </div>
                    </>
                  )}

                  {motionSubTab === 'labs' && (
                    <div className="ms-section">
                      <div className="ms-section-title">
                        <span>Combat Lab &amp; Active-Ragdoll Impact Lab</span>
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
                      <div className="ms-grid-2" style={{ marginTop: 6 }}>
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
                          <Zap size={12} /> Full Fall
                        </button>
                      </div>
                    </div>
                  )}
                </>
              )}

              {/* MODE 5: WORLD, SPEECH & 2D */}
              {activeMode === 'world' && (
                <>
                  <div className="ms-segmented">
                    <button
                      className={`ms-seg-btn ${worldSubTab === 'dungeon' ? 'active' : ''}`}
                      onClick={() => setWorldSubTab('dungeon')}
                    >
                      Dungeon
                    </button>
                    <button
                      className={`ms-seg-btn ${worldSubTab === 'speech' ? 'active' : ''}`}
                      onClick={() => setWorldSubTab('speech')}
                    >
                      Speech
                    </button>
                    <button
                      className={`ms-seg-btn ${worldSubTab === '2d' ? 'active' : ''}`}
                      onClick={() => setWorldSubTab('2d')}
                    >
                      2D &amp; FX
                    </button>
                  </div>

                  {worldSubTab === 'dungeon' && (
                    <div className="ms-section">
                      <div className="ms-section-title">5-Room Dungeon (7 Live Themes)</div>
                      <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 12 }}>
                        <input
                          type="checkbox"
                          checked={overlays.showDungeonAroundChar || spec.category === 'dungeon'}
                          onChange={(e) =>
                            setOverlays((o) => ({
                              ...o,
                              obstacleCourseMode: 'off',
                              showDungeonAroundChar: e.target.checked
                            }))
                          }
                        />
                        Show 5-Room Dungeon Around Character
                      </label>
                      <div className="ms-grid-2">
                        {Object.values(PHASE1_THEMES).map((t) => (
                          <button
                            key={t.id}
                            className={`ms-btn ms-btn-sm ${spec.dungeonTheme === t.id ? 'active' : ''}`}
                            onClick={() => {
                              setOverlays((o) => ({ ...o, obstacleCourseMode: 'off', showDungeonAroundChar: true }));
                              commitSpecChange({ dungeonTheme: t.id as DungeonTheme }, `Theme: ${t.label}`);
                            }}
                          >
                            {t.label}
                          </button>
                        ))}
                      </div>
                      <div className="ms-field">
                        <label>Gore Level</label>
                        <select
                          className="ms-select"
                          value={spec.goreLevel}
                          onChange={(e) => commitSpecChange({ goreLevel: e.target.value as GoreLevel }, `Gore: ${e.target.value}`)}
                        >
                          <option value="off">Off (Clean)</option>
                          <option value="mild">Mild</option>
                          <option value="full">Full (Gory/Hell)</option>
                        </select>
                      </div>
                      <div className="ms-grid-3">
                        <button
                          className={`ms-btn ms-btn-sm ${overlays.doorOpen ? 'active' : ''}`}
                          onClick={() => setOverlays((o) => ({ ...o, doorOpen: !o.doorOpen }))}
                        >
                          Door
                        </button>
                        <button
                          className={`ms-btn ms-btn-sm ${overlays.leverPulled ? 'active' : ''}`}
                          onClick={() => setOverlays((o) => ({ ...o, leverPulled: !o.leverPulled, doorOpen: !o.leverPulled }))}
                        >
                          Lever
                        </button>
                        <button
                          className={`ms-btn ms-btn-sm ${overlays.chestOpen ? 'active' : ''}`}
                          onClick={() => setOverlays((o) => ({ ...o, chestOpen: !o.chestOpen }))}
                        >
                          Chest
                        </button>
                      </div>
                    </div>
                  )}

                  {worldSubTab === 'speech' && (
                    <div className="ms-section">
                      <div className="ms-section-title">
                        <span>Speech &amp; Lip Sync (EN / SV)</span>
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
                          English
                        </button>
                        <button
                          className={`ms-btn ms-btn-sm ${speechLang === 'sv' ? 'active' : ''}`}
                          onClick={() => {
                            setSpeechLang('sv');
                            setSpeechText('Håll dig redo! Den norra porten öppnas vid skymningen.');
                          }}
                        >
                          Svenska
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
                          <Play size={13} /> Speak &amp; Sync
                        </button>
                        <button className="ms-btn" onClick={() => setLipSyncPlaying((p) => !p)}>
                          {lipSyncPlaying ? 'Stop' : 'Loop'}
                        </button>
                      </div>
                      <div className="ms-field">
                        <label>Upload Audio (.wav / .mp3)</label>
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
                      <button className="ms-btn ms-btn-sm" onClick={() => setSettingsOpen(true)}>
                        <Plug size={12} /> ElevenLabs.io Adapter
                      </button>
                    </div>
                  )}

                  {worldSubTab === '2d' && (
                    <>
                      <PixelConverterPanel
                        onConvert3DTo2D={(config) => viewportRef.current?.capturePixelSprites(config) ?? null}
                        assetName={spec.name}
                        activeClipId={spec.activeClipId}
                      />
                      <TwoDPanel
                        onCaptureSpriteSheet={() => viewportRef.current?.captureEightDirectionSpriteSheet(128) ?? null}
                      />
                    </>
                  )}
                </>
              )}

              {/* MODE 6: REVIEW & SHIP (Full parity on Mobile + accessible from Left Rail on Desktop!) */}
              {activeMode === 'review' && renderReviewContent()}
            </div>
          </aside>
        )}

        {/* DESKTOP COLLAPSIBLE RIGHT UTILITY DOCK (QA / History / Approval / Tools) */}
        {rightDockOpen && (
          <aside className="ms-right-dock" style={{ order: 3 }}>
            <div className="ms-inspector-header">
              <span>Inspector &amp; QA</span>
              <button className="ms-btn ms-btn-sm" onClick={() => setRightDockOpen(false)} title="Collapse Right Dock (])">
                <PanelRightClose size={12} />
              </button>
            </div>
            <div className="ms-panel-body">{renderReviewContent()}</div>
          </aside>
        )}
      </div>

      {/* ADAPTIVE DESKTOP BOTTOM TIMELINE (0px hidden on static props, slim 44px by default on animated rigs) */}
      {isAnimatedAsset && (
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
                {playing ? <Pause size={12} /> : <Play size={12} />} {playing ? 'Pause' : 'Play'}
              </button>
              <span style={{ fontWeight: 600, fontSize: 12 }}>
                {overlays.platformerMode !== 'off'
                  ? platformerHud?.zoneLabel || '2.5D Side-Scroller'
                  : overlays.obstacleCourseMode === 'auto_run'
                    ? courseZone || 'Stride Course'
                    : activeClip.name}
              </span>
              <span className="ms-badge cyan">{activeClip.group.replace('_', ' ')}</span>
              <span style={{ fontSize: 11, color: '#94a3b8', fontVariantNumeric: 'tabular-nums' }}>
                {(scrubTime ?? (currentTime % activeClip.durationSec)).toFixed(2)}s / {activeClip.durationSec.toFixed(2)}s
              </span>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              {activeClip.events.map((ev, idx) => (
                <span key={idx} className="ms-badge amber">
                  @{Math.round(ev.timeNorm * 100)}% {ev.label}
                </span>
              ))}
              <button
                className="ms-btn ms-btn-sm"
                onClick={() => setTimelineExpanded((v) => !v)}
              >
                {timelineExpanded ? <ChevronDown size={12} /> : <ChevronUp size={12} />}
                {timelineExpanded ? 'Slim' : 'Scrub'}
              </button>
            </div>
          </div>

          {timelineExpanded && (
            <>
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
                <span>Layers: Base Locomotion · Upper-Body Weapon/Aim · Face/ARKit Visemes · Fingers &amp; Toes</span>
                <span>Engine: {spec.engine} · Limits: {spec.jointLimitProfile}</span>
              </div>
            </>
          )}
        </footer>
      )}

      {/* MOBILE BOTTOM 6-MODE NAVIGATION BAR (Automatically visible <= 860px, 100% feature parity!) */}
      <nav className="ms-mobile-nav" aria-label="Mobile Studio Navigation">
        {MODE_META.map((m) => (
          <button
            key={m.id}
            className={`ms-mobile-nav-btn ${activeMode === m.id && mobileSheet !== 'collapsed' ? 'active' : ''}`}
            onClick={() => handleSelectMode(m.id, true)}
          >
            {m.icon}
            <span>{m.shortLabel}</span>
          </button>
        ))}
      </nav>

      {/* GLOBAL COMMAND PALETTE (Cmd/Ctrl+K) */}
      <CommandPalette open={cmdOpen} onClose={() => setCmdOpen(false)} items={commandItems} />

      {/* EXTERNAL PROVIDERS, AI LLMS & TOKEN LEDGER MODAL (Responsive on Desktop + Mobile) */}
      <ProviderSettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        initialSection={settingsSection}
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
        llmProviders={llmProviders}
        onChangeLlmProviders={(next) => {
          setLlmProviders(next);
          void saveKv('llm_providers', next);
        }}
        thresholdPolicy={thresholdPolicy}
        onChangeThresholdPolicy={(next) => {
          setThresholdPolicy(next);
          void saveKv('token_threshold_policy', next);
        }}
        tokenLedger={globalTokenLedger}
      />

      {/* ACCOUNT, PASSKEYS, 2FA OTP, API/MCP TOKENS, USERS & ROLES MODAL */}
      {authState && (
        <SecurityAdminModal
          open={securityOpen}
          onClose={() => setSecurityOpen(false)}
          authState={authState}
          onAuthRefresh={refreshAuth}
          onLogout={handleLogout}
        />
      )}
    </div>
  );
};
