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
  Slider,
  Switch,
  Tabs,
  TabsList,
  TabsTrigger,
  Textarea
} from '@/components/ui';
import { cn } from '@/lib/utils';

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
      <Tabs value={rightTab} onValueChange={(v) => setRightTab(v as ReviewSubTab)} className="w-full">
        <TabsList className="w-full">
          <TabsTrigger value="qa" className="px-1.5 text-[10.5px]">
            QA &amp; Export
          </TabsTrigger>
          <TabsTrigger value="library" className="px-1.5 text-[10.5px]">
            History
          </TabsTrigger>
          <TabsTrigger value="approval" className="px-1.5 text-[10.5px]">
            Approval
          </TabsTrigger>
          <TabsTrigger value="assistant" className="px-1.5 text-[10.5px]">
            Tools
          </TabsTrigger>
        </TabsList>
      </Tabs>

      {rightTab === 'qa' && (
        <>
          <Card>
            <CardHeader>
              <CardTitle>
                <span>Performance &amp; Stress Test</span>
                <Badge variant={metrics.profileStatus === 'pass' ? 'success' : 'warning'}>
                  {metrics.profileStatus.toUpperCase()}
                </Badge>
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="flex flex-col gap-1">
                <Label htmlFor="qa-engine-profile">Engine Profile</Label>
                <NativeSelect
                  id="qa-engine-profile"
                  value={spec.engineProfile}
                  onChange={(e) => setSpec((s) => ({ ...s, engineProfile: e.target.value as EngineProfileId }))}
                >
                  {Object.values(ENGINE_PROFILES).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.recommendedTrianglesLod0.toLocaleString()} tris)
                    </option>
                  ))}
                </NativeSelect>
              </div>
              <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                <div className="flex items-center justify-between rounded-md border border-border/70 bg-background/60 px-2 py-1">
                  <span className="text-muted-foreground">Tris</span>
                  <span className="font-semibold tabular-nums">{metrics.triangles.toLocaleString()}</span>
                </div>
                <div className="flex items-center justify-between rounded-md border border-border/70 bg-background/60 px-2 py-1">
                  <span className="text-muted-foreground">Verts</span>
                  <span className="font-semibold tabular-nums">{metrics.vertices.toLocaleString()}</span>
                </div>
                <div className="flex items-center justify-between rounded-md border border-border/70 bg-background/60 px-2 py-1">
                  <span className="text-muted-foreground">Bones</span>
                  <span className="font-semibold tabular-nums">{metrics.bones}</span>
                </div>
                <div className="flex items-center justify-between rounded-md border border-border/70 bg-background/60 px-2 py-1">
                  <span className="text-muted-foreground">Draws</span>
                  <span className="font-semibold tabular-nums">{metrics.drawCalls}</span>
                </div>
                <div className="flex items-center justify-between rounded-md border border-border/70 bg-background/60 px-2 py-1">
                  <span className="text-muted-foreground">GPU Mem</span>
                  <span className="font-semibold tabular-nums">{metrics.estimatedGpuMemoryMb} MB</span>
                </div>
                <div className="flex items-center justify-between rounded-md border border-border/70 bg-background/60 px-2 py-1">
                  <span className="text-muted-foreground">1% Low</span>
                  <span className="font-semibold tabular-nums">{metrics.slowest1PercentFps} fps</span>
                </div>
              </div>
              <div className="flex flex-col gap-1">
                <Label className="flex items-center justify-between">
                  <span>Stress Test Copies</span>
                  <span className="font-mono text-foreground tabular-nums">{overlays.stressTestCount}x</span>
                </Label>
                <div className="grid grid-cols-4 gap-1">
                  {[1, 10, 25, 50].map((n) => (
                    <Button
                      key={n}
                      size="xs"
                      variant={overlays.stressTestCount === n ? 'active' : 'outline'}
                      onClick={() => setOverlays((o) => ({ ...o, stressTestCount: n }))}
                    >
                      {n}x
                    </Button>
                  ))}
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>
                <span>Automatic QA Gate</span>
                {qaReport.overall !== 'pass' && (
                  <Button size="xs" variant="default" onClick={handleAutoFixQA}>
                    Auto-Fix
                  </Button>
                )}
              </CardTitle>
            </CardHeader>
            <CardContent className="gap-1.5">
              {qaReport.checks.map((chk) => (
                <div
                  key={chk.id}
                  className={cn(
                    'rounded-md border bg-background/70 px-2 py-1.5',
                    chk.status === 'pass'
                      ? 'border-emerald-500/30'
                      : chk.status === 'warn'
                        ? 'border-amber-500/40'
                        : 'border-red-500/45'
                  )}
                >
                  <div className="flex items-center justify-between gap-1.5 text-[11px] font-medium">
                    <span className="truncate text-foreground">{chk.label}</span>
                    <Badge
                      variant={chk.status === 'pass' ? 'success' : chk.status === 'warn' ? 'warning' : 'destructive'}
                      className="px-1.5 py-0 text-[9.5px]"
                    >
                      {chk.status.toUpperCase()}
                    </Badge>
                  </div>
                  <div className="mt-0.5 text-[10.5px] leading-snug text-muted-foreground">{chk.detail}</div>
                </div>
              ))}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Multi-Engine &amp; 3D Print Export</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="flex flex-col gap-1">
                <Label htmlFor="export-target-select">Target Engine Package</Label>
                <NativeSelect
                  id="export-target-select"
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
                </NativeSelect>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <Button size="sm" variant="default" onClick={() => void handleExportGLB()}>
                  <Download size={13} /> GLB Binary
                </Button>
                <Button size="sm" variant="outline" onClick={handleExportSTL}>
                  <Download size={13} /> 3D Print STL
                </Button>
              </div>
              <Button size="sm" variant="outline" className="w-full" onClick={handleExportPackageManifest}>
                <CheckCircle2 size={13} /> Export {exportTarget.toUpperCase()} Manifest + CREDITS
              </Button>
            </CardContent>
          </Card>
        </>
      )}

      {rightTab === 'library' && (
        <>
          <Card>
            <CardHeader>
              <CardTitle>Model Library &amp; IndexedDB History</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-1.5 text-[10.5px] leading-snug text-amber-200">
                Stored locally in this browser. Export a backup file to save or transfer.
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <Button
                  size="xs"
                  variant="default"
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
                </Button>
                <Button size="xs" variant="outline" asChild>
                  <label className="cursor-pointer">
                    <Upload size={12} /> Import
                    <input
                      type="file"
                      accept=".json"
                      className="hidden"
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
                </Button>
              </div>
            </CardContent>
          </Card>

          <div className="flex flex-col gap-1.5">
            {versions.length === 0 ? (
              <Card>
                <CardContent className="pt-2.5 text-[11px] text-muted-foreground">
                  Make any change to record immutable version snapshots here.
                </CardContent>
              </Card>
            ) : (
              versions.map((v) => (
                <Card key={v.versionId} className="p-2">
                  <div className="flex items-center gap-2">
                    {v.thumbnailDataUrl && (
                      <img
                        src={v.thumbnailDataUrl}
                        alt={`v${v.version}`}
                        className="h-9 w-13 shrink-0 rounded border border-border object-cover"
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[11px] font-semibold text-foreground">
                        v{v.version} · {v.spec.name}
                      </div>
                      <div className="truncate text-[10px] text-muted-foreground">{v.reason}</div>
                    </div>
                    <Button
                      size="xs"
                      variant="outline"
                      onClick={() => commitSpecChange(v.spec, `Restored from v${v.version}`)}
                    >
                      Restore
                    </Button>
                  </div>
                </Card>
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
        <div className="flex flex-1 flex-col gap-2">
          <div className="flex items-center justify-between gap-1.5">
            <a
              href="/llms.txt"
              target="_blank"
              rel="noreferrer"
              className="no-underline"
              title="Open machine-readable llms.txt instructions for Claude Code & external MCP agents"
            >
              <Badge variant="info" className="cursor-pointer hover:bg-sky-500/20">
                /llms.txt (Agent &amp; MCP Guide) ↗
              </Badge>
            </a>
            <Button
              size="xs"
              variant="outline"
              onClick={() => {
                setSettingsSection('ai_llms');
                setSettingsOpen(true);
              }}
            >
              AI Keys &amp; Caps
            </Button>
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
      <div className="ms-shell items-center justify-center text-xs text-muted-foreground">
        Loading ModelScaper Studio...
      </div>
    );
  }

  if (authState && (authState.setupRequired || (authState.requireLogin && !authState.authenticated))) {
    return <AuthGate authState={authState} onAuthenticated={refreshAuth} />;
  }

  return (
    <div className="ms-shell">
      {/* COMPACT 40PX TOP BAR (UNIFIED DESKTOP + MOBILE) */}
      <header className="ms-topbar">
        <div className="ms-brand">
          <div className="ms-brand-badge">
            <Box size={13} color="#fff" />
          </div>
          <span className="truncate">{authState?.studioTitle || 'ModelScaper'}</span>
          <Badge variant="info" className="ms-desktop-only">
            v0.1
          </Badge>
          <Separator orientation="vertical" className="ms-desktop-only h-3.5" />
          <span className="ms-desktop-only truncate text-[11px] font-normal text-muted-foreground">
            {spec.name} · v{spec.version}
          </span>
        </div>

        <div className="ms-topbar-actions">
          <Button
            size="xs"
            variant="outline"
            onClick={() => setCmdOpen(true)}
            title="Command Palette (Cmd/Ctrl+K)"
          >
            <Command size={12} /> <span className="ms-desktop-only">Search ⌘K</span>
          </Button>

          <Button
            size="xs"
            variant={overlays.multiView ? 'active' : 'outline'}
            onClick={() => setOverlays((o) => ({ ...o, multiView: !o.multiView }))}
            title="Toggle Quad Multi-View (Orbit + Front + Side + Back)"
          >
            <Columns2 size={12} /> <span>4-View</span>
          </Button>

          <Button
            size="xs"
            variant={overlays.obstacleCourseMode !== 'off' ? 'success' : 'outline'}
            onClick={() => toggleStrideCourse(overlays.obstacleCourseMode === 'off' ? 'auto_run' : 'off')}
            title="Send Character Through Stride 36m Obstacle Course"
          >
            <Footprints size={12} />{' '}
            <span>
              <span className="ms-desktop-only">Stride&nbsp;</span>Course
            </span>
          </Button>

          <Button
            size="xs"
            variant={overlays.platformerMode !== 'off' ? 'success' : 'outline'}
            className="ms-desktop-only"
            onClick={() => togglePlatformerMode(overlays.platformerMode === 'off' ? 'auto_demo' : 'off')}
            title="QuickPlay 2.5D Side-Scroller Platformer & Side-Shooter (Super Dario Style)"
          >
            <Gamepad2 size={12} /> 2D Run
          </Button>

          <Button
            size="xs"
            variant={overlays.playMode ? 'success' : 'outline'}
            className="ms-desktop-only"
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
              setStatusBanner(
                nextPlay
                  ? '5-Room Dungeon Play Mode: WASD/D-Pad to explore, Space jump, E interact, F slash.'
                  : 'Exited Dungeon Play Mode.'
              );
              if (nextPlay && spec.category !== 'character_humanoid' && !spec.externalGlbUrl) {
                commitSpecChange({ category: 'character_humanoid' }, 'Enter Dungeon Play Mode');
              }
            }}
          >
            <Castle size={12} /> Play
          </Button>

          <Separator orientation="vertical" className="ms-desktop-only mx-0.5 h-4" />

          <Button
            size="iconXs"
            variant="outline"
            className="ms-desktop-only"
            onClick={handleCopySpec}
            title="Copy AssetSpec JSON"
          >
            <ClipboardCopy size={12} />
          </Button>

          <Button
            size="xs"
            variant="default"
            className="ms-desktop-only"
            onClick={() => void handleExportGLB()}
          >
            <Download size={12} /> GLB
          </Button>

          <Button
            size="xs"
            variant="active"
            className="gap-1"
            onClick={() => setSettingsOpen(true)}
            title="External Asset Providers, AI LLMs & Token Ledger"
          >
            <Settings size={12} />
            <span className="ms-desktop-only">Providers</span>
            <Badge variant="info" className="px-1 py-0 text-[9.5px]">
              {providers.length}
            </Badge>
            {enabledExternalCount > 0 && (
              <Badge variant="success" className="ms-desktop-only px-1 py-0 text-[9.5px]">
                {enabledExternalCount}
              </Badge>
            )}
          </Button>

          {authState && (
            <Button
              size="xs"
              variant="success"
              className="gap-1"
              onClick={() => setSecurityOpen(true)}
              title="Account, Passkeys, 2FA OTP, API/MCP Tokens, Roles & Audit Log"
            >
              {authState.user ? <UserCheck size={12} /> : <KeyRound size={12} />}
              <span className="ms-desktop-only">{authState.user ? authState.user.username : 'Security'}</span>
              {authState.user && (
                <Badge variant="success" className="ms-desktop-only px-1 py-0 text-[9.5px] uppercase">
                  {authState.user.role}
                </Badge>
              )}
            </Button>
          )}

          <Button
            size="iconXs"
            variant="ghost"
            className="ms-desktop-only"
            onClick={() => setRightDockOpen((v) => !v)}
            title="Toggle Right Dock (])"
          >
            {rightDockOpen ? <PanelRightClose size={13} /> : <PanelRightOpen size={13} />}
          </Button>
        </div>
      </header>

      {/* UNIFIED ADAPTIVE WORKSPACE (DESKTOP RAIL+DOCKS / MOBILE VIEWPORT+BOTTOM-SHEET) */}
      <div className="ms-workspace">
        {/* DESKTOP 6-MODE VERTICAL ACTIVITY RAIL */}
        <nav className="ms-rail" aria-label="Studio Modes">
          {MODE_META.map((m) => (
            <button
              key={m.id}
              type="button"
              className={cn('ms-rail-btn', activeMode === m.id && leftDockOpen && 'active')}
              onClick={() => handleSelectMode(m.id, false)}
              title={`${m.label} (${MODE_META.indexOf(m) + 1})`}
            >
              {m.icon}
              <span>{m.shortLabel}</span>
            </button>
          ))}
          <div className="flex-1" />
          <button
            type="button"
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
          <div className={cn('ms-hud-top', overlays.multiView && 'multiview')}>
            <div className="ms-hud-group">
              <Button
                size="xs"
                variant={overlays.wireframe ? 'active' : 'outline'}
                className={cn('backdrop-blur-md', !overlays.wireframe && 'border-zinc-700/80 bg-card/85 hover:bg-zinc-800/90')}
                onClick={() => setOverlays((o) => ({ ...o, wireframe: !o.wireframe }))}
              >
                Wire
              </Button>
              <Button
                size="xs"
                variant={overlays.skeleton ? 'active' : 'outline'}
                className={cn('backdrop-blur-md', !overlays.skeleton && 'border-zinc-700/80 bg-card/85 hover:bg-zinc-800/90')}
                onClick={() => setOverlays((o) => ({ ...o, skeleton: !o.skeleton }))}
              >
                Skel
              </Button>
              <Button
                size="xs"
                variant={overlays.weights ? 'active' : 'outline'}
                className={cn(
                  'ms-desktop-only backdrop-blur-md',
                  !overlays.weights && 'border-zinc-700/80 bg-card/85 hover:bg-zinc-800/90'
                )}
                onClick={() => setOverlays((o) => ({ ...o, weights: !o.weights }))}
              >
                Weights
              </Button>
              <Button
                size="xs"
                variant={overlays.jointLimits ? 'active' : 'outline'}
                className={cn(
                  'ms-desktop-only backdrop-blur-md',
                  !overlays.jointLimits && 'border-zinc-700/80 bg-card/85 hover:bg-zinc-800/90'
                )}
                onClick={() => setOverlays((o) => ({ ...o, jointLimits: !o.jointLimits }))}
              >
                Limits
              </Button>
            </div>

            <div className="ms-hud-group">
              {platformerHud && overlays.platformerMode !== 'off' && (
                <Badge variant="success" className="h-6 bg-card/85 px-2.5 text-[11px] backdrop-blur-md tabular-nums">
                  <Gamepad2 size={12} /> {platformerHud.zoneLabel} · 🪙 {platformerHud.coins}/{platformerHud.totalCoins} · ⭐{' '}
                  {platformerHud.score}
                </Badge>
              )}
              {courseZone && overlays.obstacleCourseMode === 'auto_run' && (
                <Badge variant="success" className="h-6 bg-card/85 px-2.5 text-[11px] backdrop-blur-md">
                  <Footprints size={12} /> {courseZone}
                </Badge>
              )}
              <Button
                size="xs"
                variant={qaReport.overall === 'pass' ? 'success' : qaReport.overall === 'fail' ? 'destructive' : 'outline'}
                className={cn(
                  'rounded-full bg-card/85 backdrop-blur-md tabular-nums',
                  qaReport.overall === 'warn' && 'border-amber-500/45 text-amber-300 hover:bg-amber-500/15'
                )}
                onClick={() => {
                  setRightTab('qa');
                  setRightDockOpen(true);
                  setActiveMode('review');
                }}
              >
                <ShieldCheck size={12} /> {qaReport.overall.toUpperCase()} · {metrics.triangles.toLocaleString()} tris
              </Button>
              <Badge
                variant="outline"
                className="ms-desktop-only h-6 border-zinc-700/80 bg-card/85 px-2.5 text-[11px] font-medium text-zinc-200 backdrop-blur-md tabular-nums"
              >
                <Activity size={12} className="text-sky-400" /> {metrics.fps} fps · {metrics.bones} bones
              </Badge>
            </div>
          </div>

          {/* 1-TAP CAMERA PRESET & ZOOM STRIP (Works identically on Desktop & Mobile!) */}
          <div className="ms-cam-strip">
            <button type="button" className="ms-cam-btn" onClick={() => cam('three_quarter')} title="3/4 Orbit View">
              3/4
            </button>
            <button type="button" className="ms-cam-btn" onClick={() => cam('front')} title="Front View">
              FRT
            </button>
            <button type="button" className="ms-cam-btn" onClick={() => cam('back')} title="Back View (Inspect Backpack)">
              BCK
            </button>
            <button type="button" className="ms-cam-btn" onClick={() => cam('left')} title="Side View">
              SID
            </button>
            <button type="button" className="ms-cam-btn" onClick={() => cam('zoom_in')} title="Zoom In">
              <ZoomIn size={14} />
            </button>
            <button type="button" className="ms-cam-btn" onClick={() => cam('zoom_out')} title="Zoom Out">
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
                  type="button"
                  className="ms-cam-btn"
                  onPointerDown={() => viewportRef.current?.setPlayMoveKey('w', true)}
                  onPointerUp={() => viewportRef.current?.setPlayMoveKey('w', false)}
                  onPointerLeave={() => viewportRef.current?.setPlayMoveKey('w', false)}
                >
                  ▲
                </button>
                <div />
                <button
                  type="button"
                  className="ms-cam-btn"
                  onPointerDown={() => viewportRef.current?.setPlayMoveKey('a', true)}
                  onPointerUp={() => viewportRef.current?.setPlayMoveKey('a', false)}
                  onPointerLeave={() => viewportRef.current?.setPlayMoveKey('a', false)}
                >
                  ◀
                </button>
                <button
                  type="button"
                  className="ms-cam-btn"
                  onPointerDown={() => viewportRef.current?.setPlayMoveKey('s', true)}
                  onPointerUp={() => viewportRef.current?.setPlayMoveKey('s', false)}
                  onPointerLeave={() => viewportRef.current?.setPlayMoveKey('s', false)}
                >
                  ▼
                </button>
                <button
                  type="button"
                  className="ms-cam-btn"
                  onPointerDown={() => viewportRef.current?.setPlayMoveKey('d', true)}
                  onPointerUp={() => viewportRef.current?.setPlayMoveKey('d', false)}
                  onPointerLeave={() => viewportRef.current?.setPlayMoveKey('d', false)}
                >
                  ▶
                </button>
              </div>
              <div className="absolute right-3 bottom-11 z-16 flex flex-col gap-1.5">
                <Button size="xs" variant="default" onClick={() => viewportRef.current?.sendPlayInput('jump')}>
                  Jump
                </Button>
                <Button
                  size="xs"
                  variant="outline"
                  className="border-zinc-700/80 bg-card/85 backdrop-blur-md"
                  onClick={() => viewportRef.current?.sendPlayInput('crouch')}
                >
                  Slide / Crouch
                </Button>
                <Button
                  size="xs"
                  variant="outline"
                  className="border-zinc-700/80 bg-card/85 backdrop-blur-md"
                  onClick={() =>
                    viewportRef.current?.sendPlayInput(overlays.platformerMode === 'manual' ? 'shoot' : 'slash')
                  }
                >
                  {overlays.platformerMode === 'manual' ? 'Shoot Bolt (F)' : 'Slash'}
                </Button>
                <Button
                  size="xs"
                  variant="outline"
                  className="border-zinc-700/80 bg-card/85 backdrop-blur-md"
                  onClick={() => viewportRef.current?.sendPlayInput('reset')}
                >
                  Reset
                </Button>
              </div>
            </>
          )}

          <div className="ms-hud-bottom">
            <Badge
              variant="outline"
              className="h-6 max-w-[72%] truncate border-zinc-700/80 bg-card/88 px-2.5 text-[11px] font-normal text-zinc-200 backdrop-blur-md"
            >
              {statusBanner}
            </Badge>
          </div>
        </main>

        {/* CONTEXT-AWARE INSPECTOR (Desktop Left Dock / Mobile 3-Detent Bottom Sheet) */}
        {(leftDockOpen || mobileSheet !== 'collapsed') && (
          <aside
            className={cn('ms-inspector', `sheet-${mobileSheet}`)}
            style={{ order: 1 }}
            aria-label={activeModeLabel}
          >
            {/* Desktop Inspector Header */}
            <div className="ms-inspector-header">
              <span>{activeModeLabel}</span>
              <Button size="iconXs" variant="ghost" onClick={() => setLeftDockOpen(false)} title="Collapse Panel ([)">
                <PanelLeftClose size={12} />
              </Button>
            </div>

            {/* Mobile 3-Detent Bottom Sheet Header (Half / Expanded / Collapse) */}
            <div className="ms-mobile-sheet-bar">
              <span>{activeModeLabel}</span>
              <div className="flex items-center gap-1.5">
                <Button
                  size="xs"
                  variant="outline"
                  onClick={() => setMobileSheet((s) => (s === 'expanded' ? 'half' : 'expanded'))}
                >
                  {mobileSheet === 'expanded' ? <ChevronDown size={13} /> : <ChevronUp size={13} />}
                  {mobileSheet === 'expanded' ? 'Half' : 'Full'}
                </Button>
                <Button size="xs" variant="ghost" onClick={() => setMobileSheet('collapsed')}>
                  Hide
                </Button>
              </div>
            </div>

            <div className="ms-panel-body">
              {/* MODE 1: CREATE & AI PROVIDERS */}
              {activeMode === 'create' && (
                <>
                  <Tabs value={createSubTab} onValueChange={(v) => setCreateSubTab(v as 'local' | 'ai')} className="w-full">
                    <TabsList className="w-full">
                      <TabsTrigger value="ai">GNM &amp; Tripo3D</TabsTrigger>
                      <TabsTrigger value="local">Universal Studio (Free)</TabsTrigger>
                    </TabsList>
                  </Tabs>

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
                    <Card>
                      <CardHeader>
                        <CardTitle>
                          <span>Bundled Humanoid Rigs &amp; Generators</span>
                          <Button
                            size="xs"
                            variant="outline"
                            onClick={() => commitSpecChange({ seed: Math.floor(Math.random() * 9999) }, 'Randomize Seed')}
                          >
                            Seed #{spec.seed}
                          </Button>
                        </CardTitle>
                      </CardHeader>
                      <CardContent>
                        <div className="grid grid-cols-2 gap-1.5">
                          <Button
                            size="xs"
                            variant={spec.externalGlbUrl === BUNDLED_BASE_HUMANS.male.glbUrl ? 'success' : 'outline'}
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
                          </Button>
                          <Button
                            size="xs"
                            variant={spec.externalGlbUrl === BUNDLED_BASE_HUMANS.female.glbUrl ? 'success' : 'outline'}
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
                          </Button>
                        </div>

                        <Separator className="my-0.5" />

                        {(['Characters', 'Creatures & Robots', 'Nature & Cosmic', 'Architecture & Props'] as const).map(
                          (groupName) => (
                            <div key={groupName} className="flex flex-col gap-1">
                              <div className="text-[10px] font-semibold tracking-wider text-sky-400/90 uppercase">
                                {groupName}
                              </div>
                              <div className="grid grid-cols-2 gap-1">
                                {ASSET_CATEGORIES.filter((c) => c.group === groupName).map((cat) => (
                                  <Button
                                    key={cat.id}
                                    size="xs"
                                    variant={!spec.externalGlbUrl && spec.category === cat.id ? 'active' : 'outline'}
                                    className="justify-start truncate"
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
                                  >
                                    {cat.id === 'character_humanoid' ? 'Low-Poly Rig' : cat.label}
                                  </Button>
                                ))}
                              </div>
                            </div>
                          )
                        )}
                      </CardContent>
                    </Card>
                  )}

                  {/* Quick testing shortcuts */}
                  <Card>
                    <CardHeader>
                      <CardTitle>Quick Inspect &amp; Test</CardTitle>
                    </CardHeader>
                    <CardContent>
                      <div className="grid grid-cols-2 gap-1.5">
                        <Button
                          size="xs"
                          variant={overlays.multiView ? 'active' : 'outline'}
                          onClick={() => setOverlays((o) => ({ ...o, multiView: !o.multiView }))}
                        >
                          <Columns2 size={12} /> {overlays.multiView ? 'Single View' : '4-Side Multi-View'}
                        </Button>
                        <Button
                          size="xs"
                          variant={overlays.platformerMode !== 'off' ? 'success' : 'outline'}
                          onClick={() => togglePlatformerMode(overlays.platformerMode === 'off' ? 'auto_demo' : 'off')}
                        >
                          <Gamepad2 size={12} /> 2D Side-Scroller
                        </Button>
                        <Button
                          size="xs"
                          variant={overlays.obstacleCourseMode === 'auto_run' ? 'success' : 'outline'}
                          onClick={() => toggleStrideCourse(overlays.obstacleCourseMode === 'auto_run' ? 'off' : 'auto_run')}
                        >
                          <Footprints size={12} /> Stride Course
                        </Button>
                        <Button
                          size="xs"
                          variant="outline"
                          onClick={() => {
                            setActiveMode('world');
                            setWorldSubTab('2d');
                          }}
                        >
                          <Sparkles size={12} /> 3D→2D Pixels
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                </>
              )}

              {/* MODE 2: GEAR & LOOK */}
              {activeMode === 'gear' && (
                <>
                  <Tabs value={gearSubTab} onValueChange={(v) => setGearSubTab(v as 'wardrobe' | 'style')} className="w-full">
                    <TabsList className="w-full">
                      <TabsTrigger value="wardrobe">Gear &amp; Wardrobe</TabsTrigger>
                      <TabsTrigger value="style">Style &amp; Body</TabsTrigger>
                    </TabsList>
                  </Tabs>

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
                      <Card>
                        <CardHeader>
                          <CardTitle>Style Gallery (6 Live Looks)</CardTitle>
                        </CardHeader>
                        <CardContent>
                          <div className="grid grid-cols-2 gap-1">
                            {PHASE1_LOOKS.map((look) => (
                              <Button
                                key={look.id}
                                size="xs"
                                variant={spec.style.look === look.id ? 'active' : 'outline'}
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
                              </Button>
                            ))}
                          </div>

                          <div className="grid grid-cols-2 gap-1.5">
                            <div className="flex flex-col gap-1">
                              <Label htmlFor="style-proportions">Proportions</Label>
                              <NativeSelect
                                id="style-proportions"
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
                              </NativeSelect>
                            </div>
                            <div className="flex flex-col gap-1">
                              <Label htmlFor="style-detail">Detail Level</Label>
                              <NativeSelect
                                id="style-detail"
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
                              </NativeSelect>
                            </div>
                          </div>

                          <div className="flex flex-col gap-1">
                            <Label className="flex items-center justify-between">
                              <span>Triangle Target</span>
                              <span className="font-mono text-foreground tabular-nums">
                                {spec.triangleTarget.toLocaleString()}
                              </span>
                            </Label>
                            <Slider
                              min={1500}
                              max={45000}
                              step={500}
                              value={[spec.triangleTarget]}
                              onValueChange={([val]) => setSpec((s) => ({ ...s, triangleTarget: val }))}
                            />
                          </div>

                          <div className="grid grid-cols-2 gap-1.5">
                            <div className="flex flex-col gap-1">
                              <Label className="flex items-center justify-between">
                                <span>Outline</span>
                                <span className="font-mono text-foreground tabular-nums">
                                  {spec.style.outlineWidth.toFixed(1)}
                                </span>
                              </Label>
                              <Slider
                                min={0}
                                max={3.5}
                                step={0.1}
                                value={[spec.style.outlineWidth]}
                                onValueChange={([val]) =>
                                  setSpec((s) => ({ ...s, style: { ...s.style, outlineWidth: val } }))
                                }
                              />
                            </div>
                            <div className="flex flex-col gap-1">
                              <Label htmlFor="style-stepped-fps">Stepped FPS</Label>
                              <NativeSelect
                                id="style-stepped-fps"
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
                              </NativeSelect>
                            </div>
                          </div>
                        </CardContent>
                      </Card>

                      <Card>
                        <CardHeader>
                          <CardTitle>
                            <span>Body Measurements</span>
                            <Button size="xs" variant="outline" onClick={() => setUseImperial((v) => !v)}>
                              {useImperial ? 'Imperial' : 'Metric'}
                            </Button>
                          </CardTitle>
                        </CardHeader>
                        <CardContent>
                          <div className="flex flex-col gap-1">
                            <Label className="flex items-center justify-between">
                              <span>Height</span>
                              <span className="font-mono text-foreground tabular-nums">
                                {formatMeasure(spec.measurements.heightM)}
                              </span>
                            </Label>
                            <Slider
                              min={0.9}
                              max={2.4}
                              step={0.05}
                              value={[spec.measurements.heightM]}
                              onValueChange={([val]) =>
                                setSpec((s) => ({
                                  ...s,
                                  measurements: { ...s.measurements, heightM: val }
                                }))
                              }
                            />
                          </div>
                          <div className="flex flex-col gap-1">
                            <Label className="flex items-center justify-between">
                              <span>Shoulder Width</span>
                              <span className="font-mono text-foreground tabular-nums">
                                {formatMeasure(spec.measurements.shoulderWidthM)}
                              </span>
                            </Label>
                            <Slider
                              min={0.3}
                              max={0.75}
                              step={0.02}
                              value={[spec.measurements.shoulderWidthM]}
                              onValueChange={([val]) =>
                                setSpec((s) => ({
                                  ...s,
                                  measurements: { ...s.measurements, shoulderWidthM: val }
                                }))
                              }
                            />
                          </div>
                        </CardContent>
                      </Card>
                    </>
                  )}
                </>
              )}

              {/* MODE 3: RIG & FACE */}
              {activeMode === 'rig' && (
                <>
                  <Card>
                    <CardHeader>
                      <CardTitle>Joint Limits &amp; Two-Bone IK</CardTitle>
                    </CardHeader>
                    <CardContent>
                      <div className="flex flex-col gap-1">
                        <Label htmlFor="rig-limit-profile">Limit Profile</Label>
                        <NativeSelect
                          id="rig-limit-profile"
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
                        </NativeSelect>
                      </div>
                      <div className="flex items-center justify-between gap-2 rounded-md border border-border/70 bg-background/60 px-2 py-1.5">
                        <Label htmlFor="ik-toggle" className="cursor-pointer text-[11.5px] font-medium text-foreground">
                          Enable Live Hand IK Targets
                        </Label>
                        <Switch
                          id="ik-toggle"
                          checked={ik.enabled}
                          onCheckedChange={(checked) => setIk((prev) => ({ ...prev, enabled: checked }))}
                        />
                      </div>
                      {ik.enabled && (
                        <div className="grid grid-cols-2 gap-1.5">
                          <div className="flex flex-col gap-1">
                            <Label className="flex items-center justify-between">
                              <span>R-Hand Y</span>
                              <span className="font-mono text-foreground tabular-nums">
                                {ik.rightHandTarget[1].toFixed(2)}m
                              </span>
                            </Label>
                            <Slider
                              min={0.6}
                              max={2.1}
                              step={0.05}
                              value={[ik.rightHandTarget[1]]}
                              onValueChange={([val]) =>
                                setIk((p) => ({
                                  ...p,
                                  rightHandTarget: [p.rightHandTarget[0], val, p.rightHandTarget[2]]
                                }))
                              }
                            />
                          </div>
                          <div className="flex flex-col gap-1">
                            <Label className="flex items-center justify-between">
                              <span>R-Hand Z</span>
                              <span className="font-mono text-foreground tabular-nums">
                                {ik.rightHandTarget[2].toFixed(2)}m
                              </span>
                            </Label>
                            <Slider
                              min={-0.3}
                              max={1.1}
                              step={0.05}
                              value={[ik.rightHandTarget[2]]}
                              onValueChange={([val]) =>
                                setIk((p) => ({
                                  ...p,
                                  rightHandTarget: [p.rightHandTarget[0], p.rightHandTarget[1], val]
                                }))
                              }
                            />
                          </div>
                        </div>
                      )}
                    </CardContent>
                  </Card>

                  <Card>
                    <CardHeader>
                      <CardTitle>
                        <span>Face, Eyes &amp; 13 Expressions</span>
                        <Smile size={13} className="text-sky-400" />
                      </CardTitle>
                    </CardHeader>
                    <CardContent>
                      <div className="grid grid-cols-3 gap-1">
                        {EXPRESSIONS.map((ex) => (
                          <Button
                            key={ex}
                            size="xs"
                            variant={spec.expression === ex ? 'active' : 'outline'}
                            className="capitalize"
                            onClick={() => setSpec((s) => ({ ...s, expression: ex }))}
                          >
                            {ex}
                          </Button>
                        ))}
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        <div className="flex flex-col gap-1">
                          <Label className="flex items-center justify-between">
                            <span>Eye Gaze X</span>
                            <span className="font-mono text-foreground tabular-nums">{overlays.eyeTarget[0].toFixed(1)}</span>
                          </Label>
                          <Slider
                            min={-2.5}
                            max={2.5}
                            step={0.1}
                            value={[overlays.eyeTarget[0]]}
                            onValueChange={([val]) =>
                              setOverlays((o) => ({ ...o, eyeTarget: [val, o.eyeTarget[1], o.eyeTarget[2]] }))
                            }
                          />
                        </div>
                        <div className="flex flex-col gap-1">
                          <Label className="flex items-center justify-between">
                            <span>Blink</span>
                            <span className="font-mono text-foreground tabular-nums">
                              {Math.round(overlays.blinkAmount * 100)}%
                            </span>
                          </Label>
                          <Slider
                            min={0}
                            max={1}
                            step={0.05}
                            value={[overlays.blinkAmount]}
                            onValueChange={([val]) => setOverlays((o) => ({ ...o, blinkAmount: val }))}
                          />
                        </div>
                      </div>
                    </CardContent>
                  </Card>

                  <Card>
                    <CardHeader>
                      <CardTitle>Hand Poses (14) &amp; Toes</CardTitle>
                    </CardHeader>
                    <CardContent>
                      <div className="grid grid-cols-2 gap-1.5">
                        <div className="flex flex-col gap-1">
                          <Label htmlFor="rig-right-hand">Right Hand</Label>
                          <NativeSelect
                            id="rig-right-hand"
                            value={spec.handPoseRight}
                            onChange={(e) => setSpec((s) => ({ ...s, handPoseRight: e.target.value as HandPoseId }))}
                          >
                            {Object.keys(HAND_POSE_PRESETS).map((k) => (
                              <option key={k} value={k}>
                                {k.replace(/_/g, ' ')}
                              </option>
                            ))}
                          </NativeSelect>
                        </div>
                        <div className="flex flex-col gap-1">
                          <Label htmlFor="rig-left-hand">Left Hand</Label>
                          <NativeSelect
                            id="rig-left-hand"
                            value={spec.handPoseLeft}
                            onChange={(e) => setSpec((s) => ({ ...s, handPoseLeft: e.target.value as HandPoseId }))}
                          >
                            {Object.keys(HAND_POSE_PRESETS).map((k) => (
                              <option key={k} value={k}>
                                {k.replace(/_/g, ' ')}
                              </option>
                            ))}
                          </NativeSelect>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                </>
              )}

              {/* MODE 4: MOTION & STRIDE OBSTACLE COURSE */}
              {activeMode === 'motion' && (
                <>
                  <Tabs
                    value={motionSubTab}
                    onValueChange={(v) => setMotionSubTab(v as 'course' | 'library' | 'labs')}
                    className="w-full"
                  >
                    <TabsList className="w-full">
                      <TabsTrigger value="course">Stride Course</TabsTrigger>
                      <TabsTrigger value="library">Clips ({visibleClips.length})</TabsTrigger>
                      <TabsTrigger value="labs">Combat &amp; Impact</TabsTrigger>
                    </TabsList>
                  </Tabs>

                  {motionSubTab === 'course' && (
                    <>
                      <Card className="border-sky-500/40">
                        <CardHeader>
                          <CardTitle>
                            <span>QuickPlay: 2.5D Side-Scroller Platformer</span>
                            <Gamepad2 size={13} className="text-sky-400" />
                          </CardTitle>
                        </CardHeader>
                        <CardContent>
                          <p className="m-0 text-[11px] leading-relaxed text-muted-foreground">
                            Mario-physics 2.5D side-view course with <b className="text-foreground">coyote time</b>,{' '}
                            <b className="text-foreground">jump buffer</b>, <b className="text-foreground">apex hang-time</b>,{' '}
                            <b className="text-foreground">crouch backflip</b>, <b className="text-foreground">sprint long-jump</b>,{' '}
                            <b className="text-foreground">mid-air stomp</b>, <b className="text-foreground">warp pipe slide</b>,{' '}
                            <b className="text-foreground">19 coins</b>, and{' '}
                            <b className="text-foreground">side-shooter energy bolts (F)</b>!
                          </p>
                          <div className="grid grid-cols-2 gap-1.5">
                            <Button
                              size="sm"
                              variant={overlays.platformerMode === 'auto_demo' ? 'success' : 'default'}
                              onClick={() =>
                                togglePlatformerMode(overlays.platformerMode === 'auto_demo' ? 'off' : 'auto_demo')
                              }
                            >
                              <Play size={12} /> {overlays.platformerMode === 'auto_demo' ? 'Stop 2D Demo' : '2D Auto-Demo'}
                            </Button>
                            <Button
                              size="sm"
                              variant={overlays.platformerMode === 'manual' ? 'success' : 'outline'}
                              onClick={() =>
                                togglePlatformerMode(overlays.platformerMode === 'manual' ? 'off' : 'manual')
                              }
                            >
                              <Gamepad2 size={12} /> {overlays.platformerMode === 'manual' ? 'Exit 2D Play' : 'Manual 2D Play'}
                            </Button>
                          </div>
                          {overlays.platformerMode !== 'off' && (
                            <Button size="xs" variant="outline" className="w-full" onClick={() => togglePlatformerMode('off')}>
                              Return to Studio Pedestal
                            </Button>
                          )}
                        </CardContent>
                      </Card>

                      <Card>
                        <CardHeader>
                          <CardTitle>
                            <span>Stride 36m Obstacle Testing Track</span>
                            <Footprints size={13} className="text-sky-400" />
                          </CardTitle>
                        </CardHeader>
                        <CardContent>
                          <p className="m-0 text-[11px] leading-relaxed text-muted-foreground">
                            Send your character (Local Rig or Tripo3D Rigged Human with any equipped armor &amp; backpack) through a
                            metered 36m locomotion track:{' '}
                            <b className="text-foreground">
                              Sprint → Low Hurdle → Tactical Slide → Chasm Gap Jump → Vault Block → Stairs → Drop Roll → Target
                              Strike
                            </b>
                            .
                          </p>
                          <div className="grid grid-cols-2 gap-1.5">
                            <Button
                              size="sm"
                              variant={overlays.obstacleCourseMode === 'auto_run' ? 'success' : 'default'}
                              onClick={() =>
                                toggleStrideCourse(overlays.obstacleCourseMode === 'auto_run' ? 'off' : 'auto_run')
                              }
                            >
                              <Play size={12} /> {overlays.obstacleCourseMode === 'auto_run' ? 'Stop Auto-Run' : 'Auto-Run Course'}
                            </Button>
                            <Button
                              size="sm"
                              variant={overlays.obstacleCourseMode === 'manual' ? 'success' : 'outline'}
                              onClick={() =>
                                toggleStrideCourse(overlays.obstacleCourseMode === 'manual' ? 'off' : 'manual')
                              }
                            >
                              <Gamepad2 size={12} /> Manual Drive
                            </Button>
                          </div>
                          {overlays.obstacleCourseMode !== 'off' && (
                            <Button size="xs" variant="outline" className="w-full" onClick={() => toggleStrideCourse('off')}>
                              Return to Studio Pedestal
                            </Button>
                          )}
                          <Separator />
                          <div className="text-[10.5px] font-medium text-muted-foreground">Quick Parkour Test Kit</div>
                          <Button
                            size="xs"
                            variant="outline"
                            className="w-full"
                            onClick={() => {
                              const runner = GEAR_LOADOUT_PRESETS[0];
                              commitSpecChange({ gear: { ...spec.gear, ...runner.gear } }, 'Equip Stride Runner Kit');
                            }}
                          >
                            Equip Standard &ldquo;Stride Runner&rdquo; Gear Kit
                          </Button>
                        </CardContent>
                      </Card>
                    </>
                  )}

                  {motionSubTab === 'library' && (
                    <>
                      <Card>
                        <CardContent className="pt-2.5">
                          <Input
                            placeholder="Search clips (sprint, slide, sword, bow, rifle, crawl...)"
                            value={clipSearch}
                            onChange={(e) => setClipSearch(e.target.value)}
                          />
                          <div className="flex flex-col gap-1">
                            {visibleClips.map((c) => (
                              <Button
                                key={c.id}
                                size="xs"
                                variant={spec.activeClipId === c.id ? 'active' : 'outline'}
                                className="w-full justify-between"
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
                                <span className="truncate">{c.name}</span>
                                <Badge variant="secondary" className="px-1.5 py-0 text-[9.5px]">
                                  {c.group.replace('_', ' ')}
                                </Badge>
                              </Button>
                            ))}
                          </div>
                        </CardContent>
                      </Card>

                      <Card>
                        <CardHeader>
                          <CardTitle>
                            <span>ClipVariant Sliders</span>
                            <Button
                              size="xs"
                              variant="outline"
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
                            </Button>
                          </CardTitle>
                        </CardHeader>
                        <CardContent>
                          <div className="grid grid-cols-2 gap-1.5">
                            <div className="flex flex-col gap-1">
                              <Label className="flex items-center justify-between">
                                <span>Speed</span>
                                <span className="font-mono text-foreground tabular-nums">{clipVariant.speed.toFixed(2)}x</span>
                              </Label>
                              <Slider
                                min={0.3}
                                max={2.2}
                                step={0.05}
                                value={[clipVariant.speed]}
                                onValueChange={([val]) => setClipVariant((v) => ({ ...v, speed: val }))}
                              />
                            </div>
                            <div className="flex flex-col gap-1">
                              <Label className="flex items-center justify-between">
                                <span>Stride</span>
                                <span className="font-mono text-foreground tabular-nums">
                                  {clipVariant.strideLength.toFixed(2)}
                                </span>
                              </Label>
                              <Slider
                                min={0.5}
                                max={1.6}
                                step={0.05}
                                value={[clipVariant.strideLength]}
                                onValueChange={([val]) => setClipVariant((v) => ({ ...v, strideLength: val }))}
                              />
                            </div>
                          </div>
                        </CardContent>
                      </Card>
                    </>
                  )}

                  {motionSubTab === 'labs' && (
                    <Card>
                      <CardHeader>
                        <CardTitle>
                          <span>Combat Lab &amp; Active-Ragdoll Impact Lab</span>
                          <Swords size={13} className="text-amber-400" />
                        </CardTitle>
                      </CardHeader>
                      <CardContent>
                        <div className="grid grid-cols-2 gap-1.5">
                          <Button
                            size="xs"
                            variant="outline"
                            onClick={() =>
                              setSpec((s) => ({ ...s, gear: { ...s.gear, mainHand: 'sword' }, activeClipId: 'sword_combo_3' }))
                            }
                          >
                            3-Hit Combo
                          </Button>
                          <Button
                            size="xs"
                            variant="outline"
                            onClick={() =>
                              setSpec((s) => ({
                                ...s,
                                gear: { ...s.gear, mainHand: 'greatsword' },
                                activeClipId: 'two_hand_heavy'
                              }))
                            }
                          >
                            2H Heavy Sweep
                          </Button>
                          <Button
                            size="xs"
                            variant="outline"
                            onClick={() => setSpec((s) => ({ ...s, activeClipId: 'throw_overhand' }))}
                          >
                            Overhand Throw
                          </Button>
                          <Button
                            size="xs"
                            variant="outline"
                            onClick={() =>
                              setSpec((s) => ({
                                ...s,
                                gear: { ...s.gear, mainHand: 'staff' },
                                activeClipId: 'spell_charged_cast'
                              }))
                            }
                          >
                            Charged Spell
                          </Button>
                        </div>
                        <Separator />
                        <div className="grid grid-cols-2 gap-1.5">
                          <Button
                            size="xs"
                            variant="destructive"
                            onClick={() => viewportRef.current?.triggerImpact('shoulder', 1.1)}
                          >
                            <Zap size={12} /> Shoulder Hit
                          </Button>
                          <Button
                            size="xs"
                            variant="destructive"
                            onClick={() => viewportRef.current?.triggerImpact('chest', 1.2)}
                          >
                            <Zap size={12} /> Chest Stagger
                          </Button>
                          <Button
                            size="xs"
                            variant="destructive"
                            onClick={() => viewportRef.current?.triggerImpact('legs', 1.0)}
                          >
                            <Zap size={12} /> Trip Stumble
                          </Button>
                          <Button
                            size="xs"
                            variant="destructive"
                            onClick={() => viewportRef.current?.triggerImpact('full_fall', 1.3)}
                          >
                            <Zap size={12} /> Full Fall
                          </Button>
                        </div>
                      </CardContent>
                    </Card>
                  )}
                </>
              )}

              {/* MODE 5: WORLD, SPEECH & 2D */}
              {activeMode === 'world' && (
                <>
                  <Tabs
                    value={worldSubTab}
                    onValueChange={(v) => setWorldSubTab(v as 'dungeon' | 'speech' | '2d')}
                    className="w-full"
                  >
                    <TabsList className="w-full">
                      <TabsTrigger value="dungeon">Dungeon</TabsTrigger>
                      <TabsTrigger value="speech">Speech</TabsTrigger>
                      <TabsTrigger value="2d">2D &amp; FX</TabsTrigger>
                    </TabsList>
                  </Tabs>

                  {worldSubTab === 'dungeon' && (
                    <Card>
                      <CardHeader>
                        <CardTitle>5-Room Dungeon (7 Live Themes)</CardTitle>
                      </CardHeader>
                      <CardContent>
                        <div className="flex items-center justify-between gap-2 rounded-md border border-border/70 bg-background/60 px-2 py-1.5">
                          <Label
                            htmlFor="dungeon-around-toggle"
                            className="cursor-pointer text-[11.5px] font-medium text-foreground"
                          >
                            Show 5-Room Dungeon Around Character
                          </Label>
                          <Switch
                            id="dungeon-around-toggle"
                            checked={overlays.showDungeonAroundChar || spec.category === 'dungeon'}
                            onCheckedChange={(checked) =>
                              setOverlays((o) => ({
                                ...o,
                                obstacleCourseMode: 'off',
                                showDungeonAroundChar: checked
                              }))
                            }
                          />
                        </div>
                        <div className="grid grid-cols-2 gap-1">
                          {Object.values(PHASE1_THEMES).map((t) => (
                            <Button
                              key={t.id}
                              size="xs"
                              variant={spec.dungeonTheme === t.id ? 'active' : 'outline'}
                              onClick={() => {
                                setOverlays((o) => ({ ...o, obstacleCourseMode: 'off', showDungeonAroundChar: true }));
                                commitSpecChange({ dungeonTheme: t.id as DungeonTheme }, `Theme: ${t.label}`);
                              }}
                            >
                              {t.label}
                            </Button>
                          ))}
                        </div>
                        <div className="flex flex-col gap-1">
                          <Label htmlFor="world-gore-level">Gore Level</Label>
                          <NativeSelect
                            id="world-gore-level"
                            value={spec.goreLevel}
                            onChange={(e) => commitSpecChange({ goreLevel: e.target.value as GoreLevel }, `Gore: ${e.target.value}`)}
                          >
                            <option value="off">Off (Clean)</option>
                            <option value="mild">Mild</option>
                            <option value="full">Full (Gory/Hell)</option>
                          </NativeSelect>
                        </div>
                        <div className="grid grid-cols-3 gap-1">
                          <Button
                            size="xs"
                            variant={overlays.doorOpen ? 'active' : 'outline'}
                            onClick={() => setOverlays((o) => ({ ...o, doorOpen: !o.doorOpen }))}
                          >
                            Door
                          </Button>
                          <Button
                            size="xs"
                            variant={overlays.leverPulled ? 'active' : 'outline'}
                            onClick={() => setOverlays((o) => ({ ...o, leverPulled: !o.leverPulled, doorOpen: !o.leverPulled }))}
                          >
                            Lever
                          </Button>
                          <Button
                            size="xs"
                            variant={overlays.chestOpen ? 'active' : 'outline'}
                            onClick={() => setOverlays((o) => ({ ...o, chestOpen: !o.chestOpen }))}
                          >
                            Chest
                          </Button>
                        </div>
                      </CardContent>
                    </Card>
                  )}

                  {worldSubTab === 'speech' && (
                    <Card>
                      <CardHeader>
                        <CardTitle>
                          <span>Speech &amp; Lip Sync (EN / SV)</span>
                          <Mic size={13} className="text-sky-400" />
                        </CardTitle>
                      </CardHeader>
                      <CardContent>
                        <div className="grid grid-cols-2 gap-1.5">
                          <Button
                            size="xs"
                            variant={speechLang === 'en' ? 'active' : 'outline'}
                            onClick={() => {
                              setSpeechLang('en');
                              setSpeechText('Stand ready! The northern gate opens at dusk.');
                            }}
                          >
                            English
                          </Button>
                          <Button
                            size="xs"
                            variant={speechLang === 'sv' ? 'active' : 'outline'}
                            onClick={() => {
                              setSpeechLang('sv');
                              setSpeechText('Håll dig redo! Den norra porten öppnas vid skymningen.');
                            }}
                          >
                            Svenska
                          </Button>
                        </div>
                        <Textarea
                          rows={3}
                          value={speechText}
                          onChange={(e) => setSpeechText(e.target.value)}
                        />
                        <div className="grid grid-cols-2 gap-1.5">
                          <Button size="sm" variant="default" onClick={handleSpeakLine}>
                            <Play size={12} /> Speak &amp; Sync
                          </Button>
                          <Button size="sm" variant="outline" onClick={() => setLipSyncPlaying((p) => !p)}>
                            {lipSyncPlaying ? 'Stop' : 'Loop'}
                          </Button>
                        </div>
                        <div className="flex flex-col gap-1">
                          <Label htmlFor="speech-audio-upload">Upload Audio (.wav / .mp3)</Label>
                          <Input
                            id="speech-audio-upload"
                            type="file"
                            accept="audio/*"
                            className="file:text-[11px] file:text-muted-foreground"
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              if (file) void handleAudioUpload(file);
                            }}
                          />
                        </div>
                        <Button size="xs" variant="outline" className="w-full" onClick={() => setSettingsOpen(true)}>
                          <Plug size={12} /> ElevenLabs.io Adapter
                        </Button>
                      </CardContent>
                    </Card>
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
              <Button size="iconXs" variant="ghost" onClick={() => setRightDockOpen(false)} title="Collapse Right Dock (])">
                <PanelRightClose size={12} />
              </Button>
            </div>
            <div className="ms-panel-body">{renderReviewContent()}</div>
          </aside>
        )}
      </div>

      {/* ADAPTIVE DESKTOP BOTTOM TIMELINE (0px hidden on static props, slim 36px by default on animated rigs) */}
      {isAnimatedAsset && (
        <footer className="ms-timeline">
          <div className="flex items-center justify-between gap-2.5">
            <div className="flex min-w-0 items-center gap-2">
              <Button
                size="xs"
                variant="default"
                onClick={() => {
                  setScrubTime(null);
                  setPlaying((p) => !p);
                }}
              >
                {playing ? <Pause size={12} /> : <Play size={12} />} {playing ? 'Pause' : 'Play'}
              </Button>
              <span className="truncate text-xs font-semibold text-foreground">
                {overlays.platformerMode !== 'off'
                  ? platformerHud?.zoneLabel || '2.5D Side-Scroller'
                  : overlays.obstacleCourseMode === 'auto_run'
                    ? courseZone || 'Stride Course'
                    : activeClip.name}
              </span>
              <Badge variant="info">{activeClip.group.replace('_', ' ')}</Badge>
              <span className="text-[11px] text-muted-foreground tabular-nums">
                {(scrubTime ?? (currentTime % activeClip.durationSec)).toFixed(2)}s / {activeClip.durationSec.toFixed(2)}s
              </span>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              {activeClip.events.map((ev, idx) => (
                <Badge key={idx} variant="warning">
                  @{Math.round(ev.timeNorm * 100)}% {ev.label}
                </Badge>
              ))}
              <Button size="xs" variant="outline" onClick={() => setTimelineExpanded((v) => !v)}>
                {timelineExpanded ? <ChevronDown size={12} /> : <ChevronUp size={12} />}
                {timelineExpanded ? 'Slim' : 'Scrub'}
              </Button>
            </div>
          </div>

          {timelineExpanded && (
            <div className="flex flex-col gap-1 pt-0.5">
              <Slider
                min={0}
                max={Math.max(0.01, activeClip.durationSec)}
                step={0.01}
                value={[scrubTime ?? (currentTime % Math.max(0.01, activeClip.durationSec))]}
                onValueChange={([val]) => {
                  setPlaying(false);
                  setScrubTime(val);
                }}
              />
              <div className="flex items-center justify-between text-[10.5px] text-muted-foreground">
                <span>Layers: Base Locomotion · Upper-Body Weapon/Aim · Face/ARKit Visemes · Fingers &amp; Toes</span>
                <span>
                  Engine: {spec.engine} · Limits: {spec.jointLimitProfile}
                </span>
              </div>
            </div>
          )}
        </footer>
      )}

      {/* MOBILE BOTTOM 6-MODE NAVIGATION BAR (Automatically visible <= 860px, 100% feature parity!) */}
      <nav className="ms-mobile-nav" aria-label="Mobile Studio Navigation">
        {MODE_META.map((m) => (
          <button
            key={m.id}
            type="button"
            className={cn('ms-mobile-nav-btn', activeMode === m.id && mobileSheet !== 'collapsed' && 'active')}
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
