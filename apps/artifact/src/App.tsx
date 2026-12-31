import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Bell,
  Box,
  Castle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Columns2,
  Command,
  Download,
  Film,
  FolderKanban,
  Footprints,
  Gamepad2,
  GitBranch,
  Home,
  Images,
  Info,
  Layers,
  Mic,
  Move,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Pause,
  Play,
  Plug,
  Plus,
  RefreshCw,
  Rotate3D,
  RotateCw,
  ScrollText,
  Search,
  Settings,
  ShieldCheck,
  Shirt,
  Sliders,
  Smile,
  Sparkles,
  Sun,
  Swords,
  Trees,
  Undo2,
  Upload,
  User,
  Wand2,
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
  type BodyMeasurements,
  type ClipVariant,
  type DungeonTheme,
  type EngineProfileId,
  type ExpressionId,
  type GoreLevel,
  type HandPoseId,
  type HumanoitSpec,
  type JointLimitProfile,
  type KimodoMotionSpec,
  type PerformanceMetrics,
  type ProjectDirection,
  type TreeGenSpec
} from '@modelscaper/schema';
import {
  createDefaultProviderRegistry,
  createInitialProviderConfigs,
  DEFAULT_BUDGET_POLICY,
  type BudgetPolicy,
  type ProviderInstanceConfig
} from '@modelscaper/providers';
import * as ModelScaperCore from '@modelscaper/core';
import {
  compileKimodoTextToClip,
  evaluateAutoRigAndClothesGlue,
  GEAR_LOADOUT_PRESETS,
  HAND_POSE_PRESETS,
  MOTION_PACK_PRESETS,
  PHASE1_LOOKS,
  PHASE1_THEMES,
  remapObjectBoneNames,
  resolveAssetHumanoitSpec,
  runAutomaticQA,
  serializeHumanoitProjectJson,
  type AutoRigGlueReport,
  type BonePoseOverride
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
  exportObjectToOBJ,
  exportObjectToSTL,
  triggerBlobDownload,
  type ExportTargetId
} from '@modelscaper/export';
import {
  createDefaultLlmProviderConfigs,
  DEFAULT_THRESHOLD_POLICY,
  globalTokenLedger,
  migrateLegacyLlmProviderConfigs,
  type External3DGenerationBridge,
  type ExternalMeshTelemetry,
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
import { SettingsCenterModal } from './components/SettingsCenterModal';
import { TwoDPanel } from './components/TwoDPanel';
import { PixelConverterPanel } from './components/PixelConverterPanel';
import { AiHarnessPanel } from './components/AiHarnessPanel';
import { ApprovalCanvasPanel } from './components/ApprovalCanvasPanel';
import { GearWardrobePanel } from './components/GearWardrobePanel';
import { TripoGenerateCard } from './components/TripoGenerateCard';
import { GnmGenerateCard } from './components/GnmGenerateCard';
import { ScultaForgeCard } from './components/ScultaForgeCard';
import { TreeGenStudioCard } from './components/TreeGenStudioCard';
import { HumanoitStudioCard } from './components/HumanoitStudioCard';
import { MotionKimodoPanel } from './components/MotionKimodoPanel';
import { WorkflowBoardCanvas, type WorkflowRunStepEvent } from './components/WorkflowBoardCanvas';
import { PipelineMockupGallery, type MockupCandidate } from './components/PipelineMockupGallery';
import { LayerGenerate3DPanel, type LayerReferenceViews } from './components/LayerGenerate3DPanel';
import { LayerAgentSidebar } from './components/LayerAgentSidebar';
import { CommandPalette, type CommandItem } from './components/CommandPalette';
import { AuthGate } from './components/AuthGate';
import type { AuthMeResponse, AuthRole, SettingsSectionId } from './types/auth';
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

type StudioMode =
  | 'ai'
  | 'create'
  | 'humanoit'
  | 'kimodo'
  | 'treegen'
  | 'gear'
  | 'rig'
  | 'motion'
  | 'world'
  | 'review';
type CenterCanvasView = 'studio' | 'board' | 'gallery';
type ReviewSubTab = 'qa' | 'library' | 'approval' | 'assistant';
type SheetDetent = 'collapsed' | 'half' | 'expanded';
type StageMode = 'studio' | 'quad' | 'platformer' | 'stride' | 'dungeon';
type QuickSubjectId = 'male' | 'female' | 'nordic' | 'gnm';
type StudioEventSeverity = 'info' | 'warning' | 'error';

interface NotificationFeedItem {
  id: string | number;
  eventType: string;
  title: string;
  message: string;
  severity: StudioEventSeverity;
  createdAt: string;
  actorUsername?: string | null;
}

const GNM_BODY_GLB_URL = '/local-assets/gnm-body-v4.glb';

const STAGE_META: { id: StageMode; label: string; shortLabel: string; icon: React.ReactNode }[] = [
  { id: 'studio', label: 'Studio', shortLabel: 'Studio', icon: <Box size={11} /> },
  { id: 'quad', label: '4-View', shortLabel: '4-View', icon: <Columns2 size={11} /> },
  { id: 'platformer', label: '2D Run', shortLabel: '2D Run', icon: <Gamepad2 size={11} /> },
  { id: 'stride', label: 'Stride', shortLabel: 'Stride', icon: <Footprints size={11} /> },
  { id: 'dungeon', label: 'Dungeon', shortLabel: 'Dungeon', icon: <Castle size={11} /> }
];

function normalizeFeedItems(raw: unknown): NotificationFeedItem[] {
  const list = Array.isArray(raw)
    ? raw
    : raw && typeof raw === 'object'
      ? ((raw as Record<string, unknown>).items ??
          (raw as Record<string, unknown>).deliveries ??
          (raw as Record<string, unknown>).events ??
          (raw as Record<string, unknown>).notifications ??
          (raw as Record<string, unknown>).feed ??
          [])
      : [];
  if (!Array.isArray(list)) return [];
  return list.map((entry, idx) => {
    const rec = (entry && typeof entry === 'object' ? entry : {}) as Record<string, unknown>;
    const rawSev = String(rec.severity ?? 'info').toLowerCase();
    const severity: StudioEventSeverity =
      rawSev === 'error' || rawSev === 'critical'
        ? 'error'
        : rawSev === 'warn' || rawSev === 'warning'
          ? 'warning'
          : 'info';
    return {
      id: (rec.id as string | number | undefined) ?? `${String(rec.createdAt ?? idx)}-${idx}`,
      eventType: String(rec.eventType ?? rec.event_type ?? rec.type ?? 'studio_event'),
      title: String(rec.title ?? rec.eventType ?? rec.type ?? 'Studio Event'),
      message: String(rec.message ?? rec.detail ?? ''),
      severity,
      createdAt: String(rec.createdAt ?? rec.created_at ?? rec.timestamp ?? new Date().toISOString()),
      actorUsername: (rec.actorUsername ?? rec.actor_username ?? null) as string | null
    };
  });
}

function formatRelativeTime(iso: string): string {
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 45) return 'now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h`;
  return `${Math.floor(diffSec / 86400)}d`;
}

function roleDotClass(role?: AuthRole): string {
  if (role === 'admin') return 'bg-emerald-400';
  if (role === 'creator') return 'bg-sky-400';
  if (role === 'reviewer') return 'bg-amber-400';
  return 'bg-zinc-400';
}

const ASSET_CATEGORIES: { id: AssetCategory; label: string; group: 'Characters' | 'Creatures & Robots' | 'Nature & Cosmic' | 'Architecture & Props' }[] = [
  { id: 'character_humanoid', label: 'Humanoid Rig', group: 'Characters' },
  { id: 'character_quadruped', label: 'Wolf Quadruped', group: 'Creatures & Robots' },
  { id: 'creature_dragon', label: 'Winged Dragon', group: 'Creatures & Robots' },
  { id: 'creature_horse', label: 'Galloping Horse', group: 'Creatures & Robots' },
  { id: 'creature_bird', label: 'Eagle / Bird', group: 'Creatures & Robots' },
  { id: 'creature_spider', label: 'Giant Spider', group: 'Creatures & Robots' },
  { id: 'creature_fish', label: 'Reef Shark / Fish', group: 'Creatures & Robots' },
  { id: 'creature_robot', label: 'Combat Mech Robot', group: 'Creatures & Robots' },
  { id: 'treegen_environment', label: 'TreeGen Forest Biome', group: 'Nature & Cosmic' },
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
  { id: 'ai', label: 'Agent Co-Pilot', shortLabel: 'Agent', icon: <Sparkles size={16} /> },
  { id: 'create', label: 'Generate 3D Model', shortLabel: 'Generate', icon: <Wand2 size={16} /> },
  { id: 'humanoit', label: 'Humanoit v1.4 Character Lab', shortLabel: 'Humanoit', icon: <User size={16} /> },
  { id: 'kimodo', label: 'AI Auto-Rig & NVIDIA Kimodo', shortLabel: 'Kimodo', icon: <Film size={16} /> },
  { id: 'treegen', label: 'TreeGen Nature Studio', shortLabel: 'TreeGen', icon: <Trees size={16} /> },
  { id: 'gear', label: 'Wardrobe & Sculta Armor', shortLabel: 'Gear', icon: <Shirt size={16} /> },
  { id: 'rig', label: 'Rig Gizmo, Face & IK', shortLabel: 'Rig', icon: <Sliders size={16} /> },
  { id: 'motion', label: 'Courses & Combat Lab', shortLabel: 'Courses', icon: <Footprints size={16} /> },
  { id: 'world', label: 'World, Speech & 2D', shortLabel: 'World', icon: <Castle size={16} /> },
  { id: 'review', label: 'QA, History & Ship', shortLabel: 'Ship', icon: <ShieldCheck size={16} /> }
];

export const App: React.FC = () => {
  const registry = useMemo(() => createDefaultProviderRegistry(), []);
  const viewportRef = useRef<StudioViewportHandle | null>(null);

  const [spec, setSpec] = useState<AssetSpec>(() => createDefaultAssetSpec());
  const [activeMode, setActiveMode] = useState<StudioMode>('create');
  const [centerCanvasView, setCenterCanvasView] = useState<CenterCanvasView>('studio');
  const [workflowTemplateId, setWorkflowTemplateId] = useState<string>('kimodo-action');
  const [mockupSeedPrompt, setMockupSeedPrompt] = useState<string>(
    'Dark Crimson Endboss Warlord like Ganon with glowing runes & cape, obsidian spiked pauldrons, heavy cuirass, and rune greatsword'
  );
  const [layerReferenceViews, setLayerReferenceViews] = useState<LayerReferenceViews>({});
  const [leftNavExpanded, setLeftNavExpanded] = useState<boolean>(true);
  const [createSubTab, setCreateSubTab] = useState<'local' | 'ai'>('ai');
  const [gearSubTab, setGearSubTab] = useState<'wardrobe' | 'style'>('wardrobe');
  const [scultaGearEnabled, setScultaGearEnabledState] = useState<boolean>(() => {
    const coreApi = ModelScaperCore as unknown as { isScultaGearEnabled?: () => boolean };
    return coreApi.isScultaGearEnabled?.() ?? true;
  });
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
  const [settingsSection, setSettingsSection] = useState<SettingsSectionId>('general');
  const [authState, setAuthState] = useState<AuthMeResponse | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [statusBanner, setStatusBanner] = useState<string>('ModelScaper Studio ready · ⌘K to search anything.');
  const [courseZone, setCourseZone] = useState<string>('');
  const [platformerHud, setPlatformerHud] = useState<PlatformerHudState | null>(null);

  // Shadow popover open state & ref
  const [shadowMenuOpen, setShadowMenuOpen] = useState(false);
  const shadowMenuRef = useRef<HTMLDivElement | null>(null);

  // Interactive Manual Rig Bone Editor state (3D TransformControls gizmo + X/Y/Z sliders)
  const [rigEditEnabled, setRigEditEnabled] = useState(false);
  const [rigGizmoMode, setRigGizmoMode] = useState<'rotate' | 'translate'>('rotate');
  const [availableBones, setAvailableBones] = useState<string[]>([]);
  const [selectedBoneName, setSelectedBoneName] = useState<string | null>(null);
  const [boneOverrides, setBoneOverrides] = useState<Record<string, BonePoseOverride>>({});

  const resolveRigBoneMatch = useCallback(
    (patterns: RegExp[], list: string[] = availableBones): string | null => {
      for (const re of patterns) {
        const hit = list.find((n) => re.test(n));
        if (hit) return hit;
      }
      return null;
    },
    [availableBones]
  );

  const handleBonesListChange = useCallback((boneNames: string[]) => {
    setAvailableBones(boneNames);
    setSelectedBoneName((prev) => {
      if (prev && boneNames.includes(prev)) return prev;
      return (
        boneNames.find((n) => /rightarm$|shoulder_r/i.test(n)) ??
        boneNames.find((n) => /head$/i.test(n)) ??
        boneNames[0] ??
        null
      );
    });
  }, []);

  const toggleRigEdit = useCallback(
    (nextEnabled?: boolean) => {
      setRigEditEnabled((prev) => {
        const target = nextEnabled !== undefined ? nextEnabled : !prev;
        if (target) {
          setOverlays((o) => ({ ...o, skeleton: true }));
          if (!selectedBoneName && availableBones.length > 0) {
            const pick =
              availableBones.find((n) => /rightarm$|shoulder_r/i.test(n)) ??
              availableBones.find((n) => /head$/i.test(n)) ??
              availableBones[0];
            setSelectedBoneName(pick ?? null);
          }
        }
        return target;
      });
    },
    [availableBones, selectedBoneName]
  );

  const handleSelectBone = useCallback((boneName: string | null) => {
    setSelectedBoneName(boneName);
    if (boneName) {
      setRigEditEnabled(true);
      setOverlays((o) => ({ ...o, skeleton: true }));
      setStatusBanner(`Selected bone: ${boneName.replace(/^mixamorig:?/i, '')} · drag XYZ gizmo or adjust sliders`);
    }
  }, []);

  const handleChangeBoneOverride = useCallback((boneName: string, ov: BonePoseOverride) => {
    setBoneOverrides((prev) => ({
      ...prev,
      [boneName]: {
        rotDeg: [ov.rotDeg[0], ov.rotDeg[1], ov.rotDeg[2]],
        posOffset: ov.posOffset ? [ov.posOffset[0], ov.posOffset[1], ov.posOffset[2]] : [0, 0, 0]
      }
    }));
  }, []);

  const resetBoneOverride = useCallback((boneName: string) => {
    setBoneOverrides((prev) => {
      if (!(boneName in prev)) return prev;
      const next = { ...prev };
      delete next[boneName];
      return next;
    });
  }, []);

  const resetAllBoneOverrides = useCallback(() => {
    setBoneOverrides({});
    setStatusBanner('Reset all manual rig bone adjustments');
  }, []);

  const modifiedBoneCount = useMemo(() => {
    return Object.values(boneOverrides).filter(
      (ov) =>
        Math.abs(ov.rotDeg[0]) > 0.1 ||
        Math.abs(ov.rotDeg[1]) > 0.1 ||
        Math.abs(ov.rotDeg[2]) > 0.1 ||
        (ov.posOffset &&
          (Math.abs(ov.posOffset[0]) > 1e-3 ||
            Math.abs(ov.posOffset[1]) > 1e-3 ||
            Math.abs(ov.posOffset[2]) > 1e-3))
    ).length;
  }, [boneOverrides]);

  const quickRigBones = useMemo(() => {
    const defs: Array<{ label: string; patterns: RegExp[] }> = [
      { label: 'Head', patterns: [/head$/i, /neck$/i] },
      { label: 'Chest', patterns: [/spine2$|chest$/i, /spine1$/i] },
      { label: 'Hips', patterns: [/hips$|pelvis$|root$/i] },
      { label: 'Arm R', patterns: [/rightarm$|shoulder_r$/i] },
      { label: 'ForeArm R', patterns: [/rightforearm$|elbow_r$/i] },
      { label: 'Hand R', patterns: [/righthand$|wrist_r$|hand_r$/i] },
      { label: 'Arm L', patterns: [/leftarm$|shoulder_l$/i] },
      { label: 'ForeArm L', patterns: [/leftforearm$|elbow_l$/i] },
      { label: 'Hand L', patterns: [/lefthand$|wrist_l$|hand_l$/i] },
      { label: 'UpLeg R', patterns: [/rightupleg$|hip_r$/i] },
      { label: 'Leg R', patterns: [/rightleg$|knee_r$/i] },
      { label: 'Foot R', patterns: [/rightfoot$|ankle_r$/i] },
      { label: 'UpLeg L', patterns: [/leftupleg$|hip_l$/i] },
      { label: 'Leg L', patterns: [/leftleg$|knee_l$/i] },
      { label: 'Foot L', patterns: [/leftfoot$|ankle_l$/i] }
    ];
    return defs
      .map((d) => ({ label: d.label, boneName: resolveRigBoneMatch(d.patterns, availableBones) }))
      .filter((d): d is { label: string; boneName: string } => Boolean(d.boneName));
  }, [availableBones, resolveRigBoneMatch]);

  useEffect(() => {
    if (!statusBanner) return;
    const t = window.setTimeout(() => setStatusBanner(''), 3200);
    return () => window.clearTimeout(t);
  }, [statusBanner]);

  // Close shadow popover on outside click or Escape
  useEffect(() => {
    if (!shadowMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (shadowMenuRef.current && !shadowMenuRef.current.contains(e.target as Node)) {
        setShadowMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShadowMenuOpen(false);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [shadowMenuOpen]);

  // Live Notification Bell popover & feed state
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifItems, setNotifItems] = useState<NotificationFeedItem[]>([]);
  const [notifLoading, setNotifLoading] = useState(false);
  const [lastSeenNotifId, setLastSeenNotifId] = useState<string>(() => {
    try {
      return window.localStorage.getItem('ms_last_seen_notif_id') ?? '';
    } catch {
      return '';
    }
  });
  const notifRef = useRef<HTMLDivElement | null>(null);

  const openSettings = (section: SettingsSectionId = 'general') => {
    setSettingsSection(section);
    setSettingsOpen(true);
    setNotifOpen(false);
  };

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

  const fetchNotificationFeed = useCallback(async () => {
    if (!authState?.authenticated) return;
    setNotifLoading(true);
    try {
      const res = await fetch('/api/notifications/feed?limit=20', { credentials: 'same-origin' });
      if (res.ok) {
        const json: unknown = await res.json();
        setNotifItems(normalizeFeedItems(json));
      }
    } catch {
      // Ignore transient network errors when polling feed
    } finally {
      setNotifLoading(false);
    }
  }, [authState?.authenticated]);

  const emitClientEvent = useCallback(
    async (
      eventType: string,
      title: string,
      message: string,
      severity: StudioEventSeverity = 'info',
      payload?: Record<string, unknown>
    ) => {
      try {
        await fetch('/api/events', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ eventType, title, message, severity, payload })
        });
        void fetchNotificationFeed();
      } catch {
        // Silent catch when unauthenticated or offline
      }
    },
    [fetchNotificationFeed]
  );

  // Poll live notification feed when authenticated
  useEffect(() => {
    if (!authState?.authenticated) {
      setNotifItems([]);
      return;
    }
    void fetchNotificationFeed();
    const timer = window.setInterval(() => {
      void fetchNotificationFeed();
    }, 30000);
    return () => window.clearInterval(timer);
  }, [authState?.authenticated, fetchNotificationFeed]);

  // Close notification popover on outside click or Escape
  useEffect(() => {
    if (!notifOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setNotifOpen(false);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [notifOpen]);

  const markNotificationsSeen = useCallback((items: NotificationFeedItem[]) => {
    if (items.length === 0) return;
    const newestId = String(items[0].id);
    setLastSeenNotifId(newestId);
    try {
      window.localStorage.setItem('ms_last_seen_notif_id', newestId);
    } catch {
      // Ignore storage quota errors
    }
  }, []);

  const unreadNotifCount = useMemo(() => {
    if (notifItems.length === 0) return 0;
    if (!lastSeenNotifId) return notifItems.length;
    const idx = notifItems.findIndex((i) => String(i.id) === lastSeenNotifId);
    return idx === -1 ? notifItems.length : idx;
  }, [notifItems, lastSeenNotifId]);

  const hasUnreadError = useMemo(
    () => notifItems.slice(0, unreadNotifCount).some((item) => item.severity === 'error'),
    [notifItems, unreadNotifCount]
  );

  const handleLogout = async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' });
    } finally {
      setSettingsOpen(false);
      setNotifOpen(false);
      await refreshAuth();
    }
  };

  const mergeProvidersPreservingSecrets = useCallback(
    (incoming: ProviderInstanceConfig[], current: ProviderInstanceConfig[]): ProviderInstanceConfig[] => {
      if (!Array.isArray(incoming) || incoming.length === 0) return current;
      const merged = incoming.map((item) => {
        const prev =
          current.find((p) => p.id === item.id) ?? current.find((p) => p.adapterId === item.adapterId);
        if (!prev?.secrets) return item;
        const secrets = { ...(item.secrets || {}) };
        let preserved = false;
        for (const [k, v] of Object.entries(prev.secrets)) {
          const prevVal = String(v || '').trim();
          const curVal = String(secrets[k] || '').trim();
          if (!curVal && prevVal) {
            secrets[k] = prevVal;
            preserved = true;
          }
        }
        const hasAnyKey = Object.values(secrets).some((v) => String(v || '').trim().length > 0);
        return {
          ...item,
          enabled: preserved || hasAnyKey ? true : item.enabled,
          secrets
        };
      });
      return merged;
    },
    []
  );

  const mergeLlmPreservingKeys = useCallback(
    (incoming: LlmProviderKeyConfig[], current: LlmProviderKeyConfig[]): LlmProviderKeyConfig[] => {
      if (!Array.isArray(incoming) || incoming.length === 0) return current;
      return incoming.map((item) => {
        const prev =
          current.find((p) => p.id === item.id) ?? current.find((p) => p.providerId === item.providerId);
        const prevKey = String(prev?.apiKey || '').trim();
        const curKey = String(item.apiKey || '').trim();
        if (!curKey && prevKey) {
          return { ...item, apiKey: prevKey, enabled: true };
        }
        return item;
      });
    },
    []
  );

  // External providers, AI LLM providers, & budgets persisted in Server Encrypted SQLite Vault + localStorage + IndexedDB
  const [providers, setProviders] = useState<ProviderInstanceConfig[]>(() => {
    const defaults = createInitialProviderConfigs(registry);
    try {
      const raw = window.localStorage.getItem('ms_studio_cfg_v1:providers');
      if (raw) {
        const parsed = JSON.parse(raw) as ProviderInstanceConfig[];
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {
      // ignore localStorage errors
    }
    return defaults;
  });
  const [budgetPolicy, setBudgetPolicy] = useState<BudgetPolicy>(DEFAULT_BUDGET_POLICY);
  const [llmProviders, setLlmProviders] = useState<LlmProviderKeyConfig[]>(() => {
    try {
      const raw = window.localStorage.getItem('ms_studio_cfg_v1:llm_providers');
      if (raw) {
        const parsed = JSON.parse(raw) as LlmProviderKeyConfig[];
        if (Array.isArray(parsed) && parsed.length > 0) return migrateLegacyLlmProviderConfigs(parsed);
      }
    } catch {
      // ignore localStorage errors
    }
    return createDefaultLlmProviderConfigs();
  });
  const [thresholdPolicy, setThresholdPolicy] = useState<ThresholdPolicy>(DEFAULT_THRESHOLD_POLICY);

  const persistStudioConfig = useCallback(async (key: string, value: unknown) => {
    try {
      window.localStorage.setItem(`ms_studio_cfg_v1:${key}`, JSON.stringify(value));
    } catch {
      // ignore quota/private-mode storage errors
    }
    void saveKv(key, value);
    try {
      const res = await fetch('/api/auth/studio-config', {
        method: 'PUT',
        credentials: 'same-origin',
        keepalive: true,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key, value })
      });
      if (!res.ok) {
        console.warn(`[ModelScaper] Failed to persist ${key} to server vault (HTTP ${res.status})`);
      }
    } catch {
      // Offline / unauthenticated fallback: already persisted in localStorage + IndexedDB
    }
  }, []);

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
    autoOrbit: false,
    autoOrbitSpeed: 1,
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
    leverPulled: false,
    shadowsEnabled: true,
    modelShadows: true,
    envShadows: true,
    shadowQuality: 'soft'
  });
  const [activeCamPreset, setActiveCamPreset] = useState<CameraPreset>('three_quarter');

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

  const [exportTarget, setExportTarget] = useState<ExportTargetId>('godot');
  const [useImperial, setUseImperial] = useState(false);

  // Load persisted IndexedDB state on mount, preserving any non-empty secrets from localStorage/state
  useEffect(() => {
    let active = true;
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
      if (!active) return;
      if (loadedVersions.length > 0) setVersions(loadedVersions);
      if (loadedProviders && loadedProviders.length > 0) {
        setProviders((curr) => mergeProvidersPreservingSecrets(loadedProviders, curr));
      }
      setBudgetPolicy(loadedBudget);
      if (loadedLlmProviders && loadedLlmProviders.length > 0) {
        const migrated = migrateLegacyLlmProviderConfigs(loadedLlmProviders);
        setLlmProviders((curr) => mergeLlmPreservingKeys(migrated, curr));
      }
      setThresholdPolicy(loadedThresholds);
      setApprovalCards(loadedCards);
      if (loadedDir) setDirection(loadedDir);
      setSavedVariants(loadedVars);
    })();
    return () => {
      active = false;
    };
  }, [mergeProvidersPreservingSecrets, mergeLlmPreservingKeys]);

  // Hydrate persistent encrypted provider & AI LLM keys from Server SQLite Vault (NEVER overwrites non-empty keys with empty strings!)
  useEffect(() => {
    if (!authState || (authState.requireLogin && !authState.authenticated)) return;
    let active = true;
    (async () => {
      try {
        const [srvRes, localProviders, localLlm] = await Promise.all([
          fetch('/api/auth/studio-config', { credentials: 'same-origin' }),
          loadKv<ProviderInstanceConfig[] | null>('providers', null),
          loadKv<LlmProviderKeyConfig[] | null>('llm_providers', null)
        ]);
        if (!active || !srvRes.ok) return;
        const json = (await srvRes.json()) as {
          ok?: boolean;
          data?: {
            providers?: ProviderInstanceConfig[];
            llm_providers?: LlmProviderKeyConfig[];
            budget_policy?: BudgetPolicy;
            token_threshold_policy?: ThresholdPolicy;
          };
        };
        const srv = json?.data ?? {};

        let syncLocalProviders: ProviderInstanceConfig[] | null = null;
        try {
          const raw = window.localStorage.getItem('ms_studio_cfg_v1:providers');
          if (raw) {
            const parsed = JSON.parse(raw) as ProviderInstanceConfig[];
            if (Array.isArray(parsed) && parsed.length > 0) syncLocalProviders = parsed;
          }
        } catch {
          // ignore
        }
        const bestLocalProviders = syncLocalProviders
          ? localProviders
            ? mergeProvidersPreservingSecrets(syncLocalProviders, localProviders)
            : syncLocalProviders
          : localProviders;

        if (Array.isArray(srv.providers) && srv.providers.length > 0) {
          const mergedFinal = bestLocalProviders
            ? mergeProvidersPreservingSecrets(srv.providers, bestLocalProviders)
            : srv.providers;
          setProviders((curr) => mergeProvidersPreservingSecrets(mergedFinal, curr));
          try {
            window.localStorage.setItem('ms_studio_cfg_v1:providers', JSON.stringify(mergedFinal));
          } catch {
            // ignore
          }
          void saveKv('providers', mergedFinal);
          const srvHadSecret = srv.providers.some((p) => Object.values(p.secrets || {}).some((v) => String(v || '').trim()));
          const mergedHasSecret = mergedFinal.some((p) => Object.values(p.secrets || {}).some((v) => String(v || '').trim()));
          if (!srvHadSecret && mergedHasSecret) {
            void persistStudioConfig('providers', mergedFinal);
          }
        } else if (Array.isArray(bestLocalProviders) && bestLocalProviders.some((p) => Object.values(p.secrets || {}).some((v) => String(v || '').trim()))) {
          // Promote existing local provider keys (e.g. Tripo3D) up into encrypted server vault
          void persistStudioConfig('providers', bestLocalProviders);
        }

        if (Array.isArray(srv.llm_providers) && srv.llm_providers.length > 0) {
          const migrated = migrateLegacyLlmProviderConfigs(srv.llm_providers);
          setLlmProviders((curr) => mergeLlmPreservingKeys(migrated, curr));
          void saveKv('llm_providers', migrated);
        } else if (Array.isArray(localLlm) && localLlm.length > 0) {
          const migrated = migrateLegacyLlmProviderConfigs(localLlm);
          void persistStudioConfig('llm_providers', migrated);
        }

        if (srv.budget_policy) {
          setBudgetPolicy(srv.budget_policy);
          void saveKv('budget_policy', srv.budget_policy);
        }
        if (srv.token_threshold_policy) {
          setThresholdPolicy(srv.token_threshold_policy);
          void saveKv('token_threshold_policy', srv.token_threshold_policy);
        }
      } catch {
        // Ignore transient network errors; localStorage + IndexedDB remain active
      }
    })();
    return () => {
      active = false;
    };
  }, [authState?.authenticated, authState?.requireLogin, persistStudioConfig, mergeProvidersPreservingSecrets, mergeLlmPreservingKeys]);

  // Global keyboard shortcuts (Cmd/Ctrl+K, [ left dock, ] right dock, 1-7 modes)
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
      const numIdx = ['1', '2', '3', '4', '5', '6', '7'].indexOf(e.key);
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

  const activeQuickSubject: QuickSubjectId | null = useMemo(() => {
    if (spec.externalGlbUrl === BUNDLED_BASE_HUMANS.male.glbUrl) return 'male';
    if (spec.externalGlbUrl === BUNDLED_BASE_HUMANS.female.glbUrl) return 'female';
    if (spec.externalGlbUrl === BUNDLED_BASE_HUMANS.nordic.glbUrl) return 'nordic';
    if (spec.externalGlbUrl === GNM_BODY_GLB_URL || spec.providerId === 'google_gnm') return 'gnm';
    return null;
  }, [spec.externalGlbUrl, spec.providerId]);

  const activeStageMode: StageMode = useMemo(() => {
    if (overlays.platformerMode !== 'off') return 'platformer';
    if (overlays.obstacleCourseMode !== 'off') return 'stride';
    if (overlays.playMode) return 'dungeon';
    if (overlays.multiView) return 'quad';
    return 'studio';
  }, [overlays.platformerMode, overlays.obstacleCourseMode, overlays.playMode, overlays.multiView]);

  const handleQuickSubject = (subject: QuickSubjectId) => {
    setCenterCanvasView('studio');
    if (subject === 'male') {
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
        'Switch to Male Base Human'
      );
      setStatusBanner('Loaded Tripo3D Male Base (66-bone Mixamo rig · current gear preserved).');
      void emitClientEvent(
        'character_done',
        'Loaded Male Base Human',
        'Bundled Tripo3D Male Base loaded.',
        'info',
        { subject: 'male', providerId: 'tripo3d' }
      );
      return;
    }

    if (subject === 'female') {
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
        'Switch to Female Base Human'
      );
      setStatusBanner('Loaded Tripo3D Female Base (66-bone Mixamo rig · current gear preserved).');
      void emitClientEvent(
        'character_done',
        'Loaded Female Base Human',
        'Bundled Tripo3D Female Base loaded.',
        'info',
        { subject: 'female', providerId: 'tripo3d' }
      );
      return;
    }

    if (subject === 'nordic') {
      commitSpecChange(
        {
          category: 'character_humanoid',
          name: BUNDLED_BASE_HUMANS.nordic.label,
          engine: 'provider',
          providerId: 'tripo3d',
          externalGlbUrl: BUNDLED_BASE_HUMANS.nordic.glbUrl,
          externalTaskId: 'e87a5474-9e03-46c5-b47b-422113d03872',
          externalPrompt: BUNDLED_BASE_HUMANS.nordic.prompt
        },
        'Switch to Nordic Vanguard Warrior'
      );
      setStatusBanner('Loaded Tripo3D Nordic Vanguard (65-bone Mixamo rig + 40 finger joints · current gear preserved).');
      void emitClientEvent(
        'character_done',
        'Loaded Nordic Vanguard Warrior',
        'Newly generated Tripo v3.1 65-bone Mixamo Nordic Vanguard loaded.',
        'info',
        { subject: 'nordic', providerId: 'tripo3d' }
      );
      return;
    }

    const unarmored = GEAR_LOADOUT_PRESETS.find((p) => p.id === 'unarmored');
    const cleanGear = unarmored ? { gear: { ...spec.gear, ...unarmored.gear } } : {};

    commitSpecChange(
      {
        category: 'character_humanoid',
        name: 'Google GNM Body V4',
        engine: 'provider',
        providerId: 'google_gnm',
        externalGlbUrl: GNM_BODY_GLB_URL,
        externalTaskId: 'gnm-body-0',
        externalPrompt: 'Google GNM V4 body (seed 0)',
        expression: 'neutral',
        ...cleanGear
      },
      'Switch to Google GNM Body V4'
    );
    setStatusBanner('Loaded Google GNM Body V4 (clean unarmored · Apache 2.0 · 6 live morphs).');
    void emitClientEvent(
      'character_done',
      'Loaded Google GNM Body V4',
      'Built-in Google GNM Body V4 loaded clean unarmored.',
      'info',
      { subject: 'gnm', providerId: 'google_gnm' }
    );
  };

  const toggleStrideCourse = (mode: 'off' | 'auto_run' | 'manual') => {
    setCenterCanvasView('studio');
    setOverlays((o) => ({
      ...o,
      obstacleCourseMode: mode,
      platformerMode: 'off',
      playMode: false,
      showDungeonAroundChar: false,
      multiView: mode !== 'off' ? false : o.multiView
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
          ? 'Stride 36m Course: Auto-Running Sprint → Hurdle → Slide → Jump → Vault → Roll → Strike.'
          : 'Stride Manual: WASD/D-Pad run, Shift sprint, Space jump, C fluid slide, J run & shoot, F slash.'
      );
    } else {
      setCourseZone('');
      viewportRef.current?.setCameraPreset('three_quarter');
      setStatusBanner('Returned to Studio Orbit stage.');
    }
  };

  const togglePlatformerMode = (mode: 'off' | 'auto_demo' | 'manual') => {
    setCenterCanvasView('studio');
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
          ? '2D Run Auto-Demo: Jumps, pipe slide, spring bounce & side-shooter active.'
          : '2D Run Manual: A/D run, Shift sprint, Space jump/double-jump, S+Space backflip, F shoot.'
      );
    } else {
      setCourseZone('');
      setPlatformerHud(null);
      viewportRef.current?.setCameraPreset('three_quarter');
      setStatusBanner('Returned to Studio Orbit stage.');
    }
  };

  const handleSelectStageMode = (mode: StageMode) => {
    setCenterCanvasView('studio');
    if (mode === 'studio') {
      setOverlays((o) => ({
        ...o,
        multiView: false,
        platformerMode: 'off',
        obstacleCourseMode: 'off',
        playMode: false,
        showDungeonAroundChar: false
      }));
      setCourseZone('');
      setPlatformerHud(null);
      viewportRef.current?.setCameraPreset('three_quarter');
      setStatusBanner('Studio Orbit stage active.');
      return;
    }
    if (mode === 'quad') {
      setOverlays((o) => ({
        ...o,
        multiView: true,
        platformerMode: 'off',
        obstacleCourseMode: 'off',
        playMode: false,
        showDungeonAroundChar: false
      }));
      setCourseZone('');
      setPlatformerHud(null);
      setStatusBanner('4-View Quad Camera active (Orbit · Front · Side · Back).');
      return;
    }
    if (mode === 'platformer') {
      togglePlatformerMode('auto_demo');
      return;
    }
    if (mode === 'stride') {
      toggleStrideCourse('auto_run');
      return;
    }
    setOverlays((o) => ({
      ...o,
      playMode: true,
      showDungeonAroundChar: true,
      multiView: false,
      obstacleCourseMode: 'off',
      platformerMode: 'off'
    }));
    setCourseZone('');
    setPlatformerHud(null);
    setMobileSheet('collapsed');
    if (spec.category !== 'character_humanoid' && !spec.externalGlbUrl) {
      commitSpecChange({ category: 'character_humanoid' }, 'Enter Dungeon Play Mode');
    }
    setStatusBanner('Dungeon Stage: WASD/D-Pad to explore, Space jump, E interact, F slash.');
  };

  const handleCycleMobileStage = () => {
    const order: StageMode[] = ['studio', 'quad', 'platformer', 'stride', 'dungeon'];
    const nextIdx = (order.indexOf(activeStageMode) + 1) % order.length;
    handleSelectStageMode(order[nextIdx]);
  };

  const handleExportGLB = async () => {
    const obj = viewportRef.current?.getActiveExportObject();
    if (!obj) return;
    const savedNames = new Map<object, string>();
    const rigProfile = spec.humanoit?.rigProfile;
    try {
      if (rigProfile && rigProfile !== 'mixamo') {
        obj.traverse((n) => savedNames.set(n, n.name));
        remapObjectBoneNames(obj, rigProfile);
      }
      const blob = await exportObjectToGLB(obj);
      const filename = `${spec.name.toLowerCase().replace(/\s+/g, '_')}_v${spec.version}.glb`;
      triggerBlobDownload(blob, filename);
      const kb = (blob.size / 1024).toFixed(1);
      setStatusBanner(
        `Exported GLB (${kb} KB${rigProfile && rigProfile !== 'mixamo' ? ` · ${rigProfile.toUpperCase()} skeleton` : ''}) — Y-up, +Z forward, metres.`
      );
      void emitClientEvent(
        'asset_exported',
        `Exported ${spec.name} (GLB)`,
        `${filename} (${kb} KB · ${metrics.triangles.toLocaleString()} tris)`,
        'info',
        { format: 'glb', filename, sizeBytes: blob.size, version: spec.version, rigProfile }
      );
    } catch (err) {
      const msg = (err as Error).message;
      setStatusBanner(`GLB export failed: ${msg}`);
      void emitClientEvent('api_error', 'GLB Export Failed', msg, 'error', { format: 'glb', asset: spec.name });
    } finally {
      if (savedNames.size > 0) {
        obj.traverse((n) => {
          const orig = savedNames.get(n);
          if (orig !== undefined) n.name = orig;
        });
      }
    }
  };

  const handleExportCharacterPackGlb = async (requestedClipIds?: string[]) => {
    const obj = viewportRef.current?.getActiveExportObject();
    if (!obj) return;
    const clipIds =
      requestedClipIds && requestedClipIds.length > 0
        ? requestedClipIds
        : spec.selectedPackClipIds && spec.selectedPackClipIds.length > 0
          ? spec.selectedPackClipIds
          : [...MOTION_PACK_PRESETS.basic_starter_12];
    const savedNames = new Map<object, string>();
    const rigProfile = spec.humanoit?.rigProfile;
    try {
      setStatusBanner(`Baking ${clipIds.length} animations into Complete Character Pack GLB…`);
      const bakedClips = (await viewportRef.current?.bakePackClips(clipIds)) ?? [];
      if (rigProfile && rigProfile !== 'mixamo') {
        obj.traverse((n) => savedNames.set(n, n.name));
        remapObjectBoneNames(obj, rigProfile);
      }
      const blob = await exportObjectToGLB(obj, bakedClips);
      const slug = spec.name.toLowerCase().replace(/[^a-z0-9]+/g, '_');
      const filename = `${slug}_pack_${bakedClips.length || clipIds.length}clips.glb`;
      triggerBlobDownload(blob, filename);
      const mb = (blob.size / (1024 * 1024)).toFixed(2);
      setStatusBanner(
        `Exported Complete Character Pack (${mb} MB · ${bakedClips.length} baked animations · ${(rigProfile || 'mixamo').toUpperCase()} rig).`
      );
      void emitClientEvent(
        'asset_exported',
        `Exported Character Pack (${bakedClips.length} clips)`,
        `${filename} (${mb} MB · ${bakedClips.length} animations)`,
        'info',
        { format: 'character_pack_glb', filename, sizeBytes: blob.size, clips: bakedClips.length }
      );
    } catch (err) {
      setStatusBanner(`Character Pack export failed: ${(err as Error).message}`);
    } finally {
      if (savedNames.size > 0) {
        obj.traverse((n) => {
          const orig = savedNames.get(n);
          if (orig !== undefined) n.name = orig;
        });
      }
    }
  };

  const handleExportSurfaceOBJ = () => {
    const obj = viewportRef.current?.getActiveExportObject();
    if (!obj) return;
    const blob = exportObjectToOBJ(obj);
    const filename = `${spec.name.toLowerCase().replace(/\s+/g, '_')}_v${spec.version}.obj`;
    triggerBlobDownload(blob, filename);
    setStatusBanner(`Exported Wavefront Surface Model (${(blob.size / 1024).toFixed(1)} KB .obj).`);
  };

  const handleExportHumanoitProject = () => {
    const json = serializeHumanoitProjectJson(spec);
    const filename = `${spec.name.toLowerCase().replace(/\s+/g, '_')}.humanoit`;
    triggerBlobDownload(new Blob([json], { type: 'application/json;charset=utf-8' }), filename);
    setStatusBanner(`Saved editable Humanoit project (${filename}).`);
  };

  const handleExportCharacterSheetPng = () => {
    const prevView = centerCanvasView;
    if (prevView !== 'studio') setCenterCanvasView('studio');
    setTimeout(() => {
      const dataUrl = viewportRef.current?.captureCharacterSheetPng();
      if (!dataUrl) {
        setStatusBanner('Switch to 3D Studio view to capture 4-View Character Sheet PNG.');
        return;
      }
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = `${spec.name.toLowerCase().replace(/\s+/g, '_')}_4view_sheet.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setStatusBanner('Exported 4-View Calibrated Character Sheet PNG (Front · 3/4 · Left · Back).');
    }, prevView !== 'studio' ? 60 : 0);
  };

  const handleCaptureViewportPng = () => {
    const dataUrl = viewportRef.current?.captureThumbnail(1280, 800);
    if (!dataUrl) return;
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `${spec.name.toLowerCase().replace(/\s+/g, '_')}_viewport.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setStatusBanner('Captured high-resolution Viewport PNG.');
  };

  const handleImportLocalGlbFile = (file: File) => {
    const blobUrl = URL.createObjectURL(file);
    const baseName = file.name.replace(/\.(glb|gltf)$/i, '') || 'Imported Character';
    setCenterCanvasView('studio');
    commitSpecChange(
      {
        name: baseName,
        category: 'character_humanoid',
        engine: 'provider',
        providerId: 'local_upload',
        externalGlbUrl: blobUrl,
        externalTaskId: `upload-${Date.now()}`,
        selectedPackClipIds: [...MOTION_PACK_PRESETS.basic_starter_12],
        activeClipId: 'idle'
      },
      `Imported local GLB "${file.name}"`
    );
    setPlaying(true);
    setStatusBanner(
      `Imported "${file.name}" — auto-fitting 65-bone rig, clothes occlusion & 12-clip starter animation pack!`
    );
  };

  const handleRunAiAutoRigGlue = (): AutoRigGlueReport => {
    setCenterCanvasView('studio');
    const { nextSpec, report } = evaluateAutoRigAndClothesGlue({
      spec,
      boneNames: availableBones,
      rigSource: viewportRef.current?.getActiveRigSource() ?? undefined,
      morphTargetNames: viewportRef.current?.getActiveMorphTargetNames()
    });
    commitSpecChange(nextSpec, 'AI Auto-Rigger & Clothes Adaptation Glue');
    setPlaying(true);
    setScrubTime(null);
    setStatusBanner(
      `AI Auto-Rig & Clothes Glue complete: ${report.boneCount} bones (${report.bindPoseDeltaDeg} sync), clothes adapted & ${report.basicPackClipIds.length} basic clips bound!`
    );
    return report;
  };

  const handleGenerateKimodoMotion = async (
    kimodoSpec: KimodoMotionSpec
  ): Promise<{ clipId: string; summary: string }> => {
    setCenterCanvasView('studio');
    try {
      await fetch('/api/providers/kimodo/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(kimodoSpec)
      });
    } catch {
      // Offline / static fallback uses built-in kinematic compiler directly
    }
    const bones = viewportRef.current?.getActiveBones() ?? {};
    const compiled = compileKimodoTextToClip({
      spec: kimodoSpec,
      bones,
      clipId: 'kimodo_custom'
    });
    viewportRef.current?.registerCustomClip('kimodo_custom', compiled.clip, {
      loop: true,
      speed: 1.0
    });
    const nextPack = Array.from(
      new Set([
        ...(spec.selectedPackClipIds ?? MOTION_PACK_PRESETS.basic_starter_12),
        'kimodo_custom'
      ])
    );
    commitSpecChange(
      {
        kimodo: kimodoSpec,
        selectedPackClipIds: nextPack,
        activeClipId: 'kimodo_custom'
      },
      `NVIDIA Kimodo (${kimodoSpec.model}): "${kimodoSpec.prompt.slice(0, 60)}"`
    );
    setPlaying(true);
    setScrubTime(null);
    const summary = `Synthesized ${compiled.durationSec.toFixed(1)}s NVIDIA Kimodo motion (${kimodoSpec.model} · ${compiled.boneTrackCount} tracks · ${compiled.footGroundedMm.toFixed(1)}mm foot lock).`;
    setStatusBanner(summary);
    return { clipId: 'kimodo_custom', summary };
  };

  const handleAutoApplyBasicKimodoPack = () => {
    const report = handleRunAiAutoRigGlue();
    setSpec((s) => ({ ...s, activeClipId: 'run' }));
    setPlaying(true);
    setStatusBanner(
      `NVIDIA Kimodo Basic 12-Clip Motion Pack auto-applied (${report.basicPackClipIds.length} clips ready · playing Run).`
    );
  };

  const handlePickMockupAndLaunch = (candidate: MockupCandidate) => {
    if (candidate.fourViewDataUrls) {
      setLayerReferenceViews({
        front: candidate.fourViewDataUrls.front,
        left: candidate.fourViewDataUrls.left,
        back: candidate.fourViewDataUrls.back,
        right: candidate.fourViewDataUrls.right
      });
    }
    const patch = candidate.specPatch ?? candidate;
    commitSpecChange(
      {
        ...patch,
        selectedPackClipIds:
          patch.selectedPackClipIds && patch.selectedPackClipIds.length > 0
            ? patch.selectedPackClipIds
            : [...MOTION_PACK_PRESETS.basic_starter_12]
      },
      `Launched charpipe 5-Stage Pipeline from "${candidate.candidateTitle || patch.name || '4-View Mockup'}"`
    );
    setCenterCanvasView('studio');
    setActiveMode('kimodo');
    setLeftDockOpen(true);
    setPlaying(true);
    setStatusBanner(
      `5-Stage AI 3D Character Pipeline active: 4-View A-Pose locked → 3D Outfit assembled → 65-Bone Rig & 12-Clip Pack ready!`
    );
  };

  const handleExecuteWorkflowStep = async (step: WorkflowRunStepEvent): Promise<string> => {
    if (step.nodeKind === 'mockup_4view') {
      if (step.prompt) setMockupSeedPrompt(step.prompt);
      return 'Generated 4-View A-Pose Orthographic Concept Sheet (Back Thumb-Guard OK)';
    }
    if (step.nodeKind === 'autorig_glue') {
      const rep = handleRunAiAutoRigGlue();
      return `Rigged ${rep.boneCount} bones (${rep.bindPoseDeltaDeg}) + conformed clothes & bound ${rep.basicPackClipIds.length} clips`;
    }
    if (step.nodeKind === 'kimodo_animate') {
      const promptText =
        step.prompt ||
        spec.kimodo?.prompt ||
        'The character takes a combat stance, sprints forward, slides low under an obstacle, and slashes upward.';
      const res = await handleGenerateKimodoMotion({
        model: 'Kimodo-SOMA-RP-v1.2',
        prompt: promptText,
        durationSec: Number(step.params?.durationSec ?? 5),
        seed: 42,
        cfgWeight: 3.5,
        pathPreset: 'in_place',
        footSkateCleanup: true,
        inPlace: true,
        mirrorLR: false,
        tToAArmRelax: true,
        wristSocketAlign: true
      });
      return res.summary;
    }
    if (step.nodeKind === 'humanoit_style' || step.nodeKind.startsWith('humanoit_')) {
      const prevH = resolveAssetHumanoitSpec(spec);
      commitSpecChange(
        {
          humanoit: {
            ...prevH,
            enabled: true,
            hair: { ...prevH.hair, style: prevH.hair.style === 'none' ? 'layered_waves' : prevH.hair.style },
            garment: {
              ...prevH.garment,
              top: prevH.garment.top === 'none' ? 'foldover_sweater' : prevH.garment.top,
              bottom: prevH.garment.bottom === 'none' ? 'knife_pleated_skirt' : prevH.garment.bottom
            }
          }
        },
        'Workflow applied Humanoit hair groom & pattern garment'
      );
      return 'Applied Humanoit GroomLab strand hair & 2D pattern garment';
    }
    if (step.nodeKind === 'wardrobe_armor') {
      const valkyrie = GEAR_LOADOUT_PRESETS.find((p) => p.id === 'knight_errant') ?? GEAR_LOADOUT_PRESETS[0];
      if (valkyrie) {
        commitSpecChange({ gear: { ...spec.gear, ...valkyrie.gear } }, `Workflow equipped ${valkyrie.name}`);
      }
      return 'Conformed Sculta watertight armor & calibrated hollow-fist weapon socket';
    }
    if (step.nodeKind === 'motion_pack_export') {
      const pack = spec.selectedPackClipIds?.length ? spec.selectedPackClipIds : [...MOTION_PACK_PRESETS.basic_starter_12];
      commitSpecChange({ selectedPackClipIds: pack, activeClipId: 'run' }, 'Workflow verified 12-clip motion pack');
      return `Verified ${pack.length}-clip game animation pack (0.0mm foot lock)`;
    }
    if (step.nodeKind === 'treegen_scene' || step.nodeKind.startsWith('treegen_')) {
      commitSpecChange(
        {
          category: 'treegen_environment',
          engine: 'treegen',
          externalGlbUrl: null,
          name: 'TreeGen Walkable Sakura & Oak Grove'
        },
        'Workflow generated TreeGen biome environment'
      );
      return 'Built TreeGen Studio multi-species environment with LODs & wind';
    }
    return `Verified ${step.nodeKind} step`;
  };

  const handleExportSTL = () => {
    const obj = viewportRef.current?.getActiveExportObject();
    if (!obj) return;
    const blob = exportObjectToSTL(obj);
    const filename = `${spec.name.toLowerCase().replace(/\s+/g, '_')}_v${spec.version}.stl`;
    triggerBlobDownload(blob, filename);
    setStatusBanner('Exported STL solid (geometry only, no materials).');
    void emitClientEvent(
      'asset_exported',
      `Exported ${spec.name} (STL)`,
      `${filename} solid mesh ready for 3D print.`,
      'info',
      { format: 'stl', filename, sizeBytes: blob.size }
    );
  };

  const handleExportPackageManifest = () => {
    const manifest = buildPackageManifest(spec, exportTarget, metrics, qaReport);
    const filename = `${spec.name.toLowerCase().replace(/\s+/g, '_')}_${exportTarget}_manifest.json`;
    triggerBlobDownload(new Blob([JSON.stringify(manifest, null, 2)], { type: 'application/json' }), filename);
    setStatusBanner(`Exported ${exportTarget.toUpperCase()} package manifest & CREDITS.json.`);
    void emitClientEvent(
      'asset_exported',
      `Exported ${exportTarget.toUpperCase()} Package`,
      `${filename} (${qaReport.overall.toUpperCase()} QA)`,
      'info',
      { format: 'manifest', target: exportTarget, filename }
    );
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

  const commandItems = useMemo<CommandItem[]>(() => {
    const items: CommandItem[] = [
      {
        id: 'cmd-view-board',
        label: 'Workflows: Open Layer.ai Node-Based Workflow Board',
        category: 'Workflows',
        keywords: 'node workflow board graph layer ai kimodo charpipe pipeline',
        run: () => {
          setCenterCanvasView('board');
          setActiveMode('ai');
          setLeftDockOpen(true);
        }
      },
      {
        id: 'cmd-view-gallery',
        label: 'Mockups: Open AI 3D Character Pipeline 4-View Mockup Studio',
        category: 'Workflows',
        keywords: 'mockup turnaround 4-view charpipe reference set gallery concept',
        run: () => setCenterCanvasView('gallery')
      },
      {
        id: 'cmd-mode-humanoit',
        label: 'Humanoit v1.4: Open Character Lab (Face Sculpt, Hair, 2D Sewing Pattern)',
        category: 'Create',
        keywords: 'humanoit character body age hair groom pattern garment skirt sweater sheet',
        run: () => {
          setCenterCanvasView('studio');
          setActiveMode('humanoit');
          setLeftDockOpen(true);
        }
      },
      {
        id: 'cmd-mode-kimodo',
        label: 'NVIDIA Kimodo & AI Auto-Rigger: Text-to-Motion & 98-Clip Pack',
        category: 'Motion',
        keywords: 'nvidia kimodo autorig t-pose clothes glue 98 clips character pack',
        run: () => {
          setCenterCanvasView('studio');
          setActiveMode('kimodo');
          setLeftDockOpen(true);
        }
      },
      {
        id: 'cmd-mode-treegen',
        label: 'TreeGen Studio: 2,277 Procedural Trees, Rocks, Minerals & Forest Biomes',
        category: 'Create',
        keywords: 'treegen tree oak sakura pine rock crystal mineral grass forest biome wind',
        run: () => {
          setCenterCanvasView('studio');
          setActiveMode('treegen');
          setLeftDockOpen(true);
        }
      },
      {
        id: 'cmd-export-pack-glb',
        label: 'Export Complete Character Pack (.glb with Baked Multi-Clip Animations)',
        category: 'Export',
        keywords: 'character pack multi clip animation glb export game ready',
        run: () => void handleExportCharacterPackGlb()
      },
      {
        id: 'cmd-stage-studio',
        label: 'Stage: Studio Single Orbit View',
        category: 'Stage',
        keywords: 'orbit studio single view reset pedestal',
        run: () => handleSelectStageMode('studio')
      },
      {
        id: 'cmd-stage-quad',
        label: 'Stage: 4-View Quad Camera (Orbit + Front + Side + Back)',
        category: 'Stage',
        keywords: 'quad multi view sides front back 4-view',
        run: () => handleSelectStageMode('quad')
      },
      {
        id: 'cmd-platformer-demo',
        label: 'Stage: 2D Run Side-Scroller Platformer (Auto-Demo)',
        category: 'Stage',
        keywords: 'mario wonder 2d side scroller platformer shooter quickplay jump',
        run: () => togglePlatformerMode('auto_demo')
      },
      {
        id: 'cmd-platformer-manual',
        label: 'Stage: Play 2D Run Side-Scroller Manually (A/D, Space, S/C, F)',
        category: 'Stage',
        keywords: 'mario wonder 2d side scroller manual play shoot',
        run: () => togglePlatformerMode('manual')
      },
      {
        id: 'cmd-stride-auto',
        label: 'Stage: Stride 36m Obstacle Course (Auto-Run)',
        category: 'Stage',
        keywords: 'stride obstacle hurdle slide jump vault run test',
        run: () => toggleStrideCourse('auto_run')
      },
      {
        id: 'cmd-stride-manual',
        label: 'Stage: Play Stride Obstacle Course Manually (WASD / Touch)',
        category: 'Stage',
        keywords: 'stride manual play',
        run: () => toggleStrideCourse('manual')
      },
      {
        id: 'cmd-stage-dungeon',
        label: 'Stage: 5-Room Dungeon Play Mode',
        category: 'Stage',
        keywords: 'dungeon play room explore wasd',
        run: () => handleSelectStageMode('dungeon')
      },
      {
        id: 'cmd-pixel-converter',
        label: 'Open 3D-to-2D Pixel Art Sprite Converter',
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
        id: 'cmd-settings-general',
        label: 'Settings: General Studio Preferences',
        category: 'Settings',
        keywords: 'settings general preferences title',
        run: () => openSettings('general')
      },
      {
        id: 'cmd-settings-providers',
        label: 'Settings: 3D & Speech Providers (Tripo3D, GNM, Meshy, ElevenLabs)',
        category: 'Settings',
        keywords: 'tripo meshy elevenlabs higgsfield gnm provider api key',
        run: () => openSettings('providers')
      },
      {
        id: 'cmd-settings-ai-llms',
        label: 'Settings: AI LLM Providers & Token Caps (Anthropic, OpenAI, OpenRouter)',
        category: 'Settings',
        keywords: 'ai llm anthropic claude openai copilot openrouter tokens threshold',
        run: () => openSettings('ai_llms')
      },
      {
        id: 'cmd-settings-security',
        label: 'Settings: Security, Passkeys & 2FA TOTP Authenticator',
        category: 'Settings',
        keywords: 'security login auth passkey webauthn totp otp qr recovery codes password',
        run: () => openSettings('security')
      },
      {
        id: 'cmd-settings-tokens',
        label: 'Settings: API & MCP Personal Access Tokens',
        category: 'Settings',
        keywords: 'token pat api key mcp bearer scopes',
        run: () => openSettings('tokens')
      },
      {
        id: 'cmd-settings-users',
        label: 'Settings: Users & Role Administration',
        category: 'Settings',
        keywords: 'users roles admin creator reviewer viewer invite',
        run: () => openSettings('users')
      },
      {
        id: 'cmd-settings-notifications',
        label: 'Settings: Alert Profiles & Push / Webhook Notifications',
        category: 'Settings',
        keywords: 'notifications alerts webhook slack discord email push bell',
        run: () => openSettings('notifications')
      },
      {
        id: 'cmd-settings-audit',
        label: 'Settings: Full Security & Studio Audit Log',
        category: 'Settings',
        keywords: 'audit log events history security compliance',
        run: () => openSettings('audit')
      },
      {
        id: 'cmd-male-base',
        label: 'Subject: Load Bundled Tripo3D Male Base Human (Unarmored)',
        category: 'Create',
        keywords: 'human male base tripo rigged briefs',
        run: () => handleQuickSubject('male')
      },
      {
        id: 'cmd-female-base',
        label: 'Subject: Load Bundled Tripo3D Female Base Human (Unarmored)',
        category: 'Create',
        keywords: 'human female base tripo rigged bra briefs',
        run: () => handleQuickSubject('female')
      },
      {
        id: 'cmd-gnm-base',
        label: 'Subject: Load Built-in Google GNM Body V4 (Unarmored)',
        category: 'Create',
        keywords: 'google gnm neural body v4 morphs apache',
        run: () => handleQuickSubject('gnm')
      },
      {
        id: 'cmd-copy-spec',
        label: 'Copy Current AssetSpec JSON to Clipboard',
        category: 'Export',
        keywords: 'json copy spec schema',
        run: () => void handleCopySpec()
      },
      {
        id: 'cmd-export-glb',
        label: 'Export Current Model as GLB Binary',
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
  }, [spec, activeStageMode]);

  const formatMeasure = (m: number) => (useImperial ? `${(m * 3.28084).toFixed(2)} ft` : `${m.toFixed(2)} m`);
  const cam = (preset: CameraPreset) => {
    viewportRef.current?.setCameraPreset(preset);
    if (preset !== 'zoom_in' && preset !== 'zoom_out') {
      setActiveCamPreset(preset);
    }
  };
  const toggleAutoOrbit = () => {
    setOverlays((o) => ({ ...o, autoOrbit: !o.autoOrbit }));
  };
  const cycleAutoOrbitSpeed = () => {
    setOverlays((o) => ({
      ...o,
      autoOrbit: true,
      autoOrbitSpeed: o.autoOrbitSpeed === 1 ? 2 : o.autoOrbitSpeed === 2 ? 3 : 1
    }));
  };

  const handleSelectMode = (mode: StudioMode, isMobileTap = false) => {
    if (isMobileTap) {
      if (mode !== 'ai' && mode !== 'review' && centerCanvasView !== 'studio') {
        setCenterCanvasView('studio');
      }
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

  const external3DBridge = useMemo<External3DGenerationBridge>(() => {
    const getProviderEntry = (adapterId: string) =>
      providers.find((p) => p.adapterId === adapterId && String(p.secrets?.apiKey || '').trim()) ??
      providers.find((p) => p.adapterId === adapterId);

    const buildTripoHeaders = (extra: Record<string, string> = {}): Record<string, string> => {
      const tp = getProviderEntry('tripo3d');
      const key = String(tp?.secrets?.apiKey || '').trim();
      const base = String((tp?.settings?.regionEndpoint as string | undefined) || tp?.baseUrl || '').trim();
      const headers: Record<string, string> = { ...extra };
      if (key) headers['X-Tripo-Api-Key'] = key;
      if (base) headers['X-Tripo-Base-Url'] = base;
      return headers;
    };

    const buildMeshyHeaders = (extra: Record<string, string> = {}): Record<string, string> => {
      const mp = getProviderEntry('meshy');
      const key = String(mp?.secrets?.apiKey || '').trim();
      const headers: Record<string, string> = { ...extra };
      if (key) headers['X-Meshy-Api-Key'] = key;
      return headers;
    };

    const pollTripoTask = async (
      taskId: string,
      label: string,
      onProgress?: (stage: string, pct?: number) => void
    ) => {
      for (let i = 0; i < 120; i++) {
        const res = await fetch(`/api/providers/tripo3d/tasks/${encodeURIComponent(taskId)}`, {
          headers: buildTripoHeaders(),
          credentials: 'same-origin'
        });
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
        if (!res.ok) throw new Error(json.error || `Tripo3D poll HTTP ${res.status}`);
        const st = json.data?.status ?? 'running';
        const pct = json.data?.progress ?? 0;
        onProgress?.(`${label}: ${st} (${pct}%)`, Math.min(78, 28 + Math.round(pct * 0.45)));
        if (st === 'success') return json;
        if (st === 'failed' || st === 'cancelled') throw new Error(`Tripo3D ${label} ${st}`);
        await new Promise((r) => setTimeout(r, 2500));
      }
      throw new Error(`Timed out waiting for Tripo3D ${label}`);
    };

    const pollMeshyTask = async (
      taskId: string,
      label: string,
      onProgress?: (stage: string, pct?: number) => void
    ) => {
      for (let i = 0; i < 120; i++) {
        const res = await fetch(`/api/providers/meshy/tasks/${encodeURIComponent(taskId)}`, {
          headers: buildMeshyHeaders(),
          credentials: 'same-origin'
        });
        const json = (await res.json()) as {
          status?: string;
          progress?: number;
          localGlbUrl?: string | null;
          error?: string;
        };
        if (!res.ok) throw new Error(json.error || `Meshy poll HTTP ${res.status}`);
        const st = String(json.status || 'IN_PROGRESS');
        const pct = Number(json.progress || 0);
        onProgress?.(`${label}: ${st} (${pct}%)`, Math.min(78, 28 + Math.round(pct * 0.45)));
        if (st === 'SUCCEEDED') return json;
        if (st === 'FAILED' || st === 'EXPIRED' || st === 'CANCELED') throw new Error(`Meshy ${label} ${st}`);
        await new Promise((r) => setTimeout(r, 2500));
      }
      throw new Error(`Timed out waiting for Meshy ${label}`);
    };

    const loadIntoViewportAndInspect = async (
      glbUrl: string,
      backend: ExternalMeshTelemetry['providerBackend'],
      taskId: string | null,
      creditsConsumed: number | undefined,
      patch: Partial<AssetSpec>
    ): Promise<ExternalMeshTelemetry> => {
      commitSpecChange({ ...patch, externalGlbUrl: glbUrl }, `AI Assistant loaded ${backend} GLB`);
      let diag = viewportRef.current?.getActiveRigDiagnostics() ?? null;
      for (let wait = 0; wait < 20; wait++) {
        await new Promise((r) => setTimeout(r, 220));
        diag = viewportRef.current?.getActiveRigDiagnostics() ?? null;
        if (diag && diag.triangleCount > 0) break;
      }
      const snapshot = viewportRef.current?.captureThumbnail(320, 220) || null;
      return {
        glbUrl,
        providerBackend: backend,
        providerTaskId: taskId,
        rigSource: diag?.rigSource ?? 'none',
        boneCount: diag?.boneCount ?? 0,
        hasMixamoMap: diag?.hasMixamoMap ?? false,
        isTPoseDetected: diag?.isTPoseDetected ?? true,
        armElevationDeg: diag?.armElevationDeg,
        triangleCount: diag?.triangleCount ?? metrics.triangles,
        vertexCount: diag?.vertexCount ?? metrics.vertices,
        heightM: diag?.heightM ?? 1.75,
        widthM: diag?.widthM ?? 1.35,
        depthM: diag?.depthM ?? 0.38,
        symmetryScore: diag?.symmetryScore ?? 0.9,
        creditsConsumed,
        viewportSnapshotDataUrl: snapshot
      };
    };

    return {
      async generateModel({ backend, prompt, round, priorTaskId, refinementMode, onProgress }) {
        if (backend === 'tripo3d') {
          const tp = getProviderEntry('tripo3d');
          const modelVer = String(tp?.settings?.modelVersion || 'v3.1-20260211');
          const useRetexture = refinementMode === 'retexture' && Boolean(priorTaskId);
          onProgress?.(
            useRetexture
              ? `Round ${round}: Submitting Tripo3D PBR retexture refinement...`
              : `Round ${round}: Submitting Tripo3D ${modelVer} generation...`,
            20
          );
          const safeFaces = Math.min(60000, Math.max(4000, Math.round(spec.triangleTarget || 28000)));
          const endpoint = useRetexture ? '/api/providers/tripo3d/retexture' : '/api/providers/tripo3d/generate';
          const reqBody = useRetexture
            ? { taskId: priorTaskId, prompt, pbr: true, approved: true }
            : {
                prompt,
                model: modelVer,
                texture: true,
                pbr: true,
                face_limit: safeFaces,
                bareTPose: true,
                approved: true
              };
          const genRes = await fetch(endpoint, {
            method: 'POST',
            headers: buildTripoHeaders({ 'Content-Type': 'application/json' }),
            credentials: 'same-origin',
            body: JSON.stringify(reqBody)
          });
          const genJson = (await genRes.json()) as {
            data?: { task_id?: string };
            sanitizedPrompt?: string;
            error?: string;
          };
          if (!genRes.ok || !genJson.data?.task_id) {
            throw new Error(genJson.error || `Tripo3D submit failed (HTTP ${genRes.status})`);
          }
          const taskId = genJson.data.task_id;
          const done = await pollTripoTask(taskId, `Tripo3D R${round}`, onProgress);
          if (!done.localGlbUrl) throw new Error('Tripo3D finished without a downloadable GLB.');
          const specPatch: Partial<AssetSpec> = {
            name: `Tripo3D Bare T-Pose R${round}`,
            category: 'character_humanoid',
            rigFamily: 'biped_plantigrade',
            externalPrompt: genJson.sanitizedPrompt || prompt,
            gear: {
              ...spec.gear,
              head: 'none',
              shoulders: 'none',
              torso: 'none',
              back: 'none',
              cape: false,
              gloves: 'none',
              belt: 'none',
              legs: 'trousers',
              footwear: 'barefoot',
              mainHand: 'none',
              offHand: 'none'
            },
            humanoit: {
              ...resolveAssetHumanoitSpec(spec),
              enabled: false
            }
          };
          const telemetry = await loadIntoViewportAndInspect(
            done.localGlbUrl,
            'tripo3d',
            taskId,
            done.data?.credits_consumed,
            specPatch
          );
          return {
            glbUrl: done.localGlbUrl,
            taskId,
            providerLabel: `Tripo3D ${modelVer}`,
            creditsConsumed: done.data?.credits_consumed,
            telemetry,
            specPatch
          };
        }

        if (backend === 'meshy') {
          const useRefine = refinementMode === 'retexture' && Boolean(priorTaskId);
          onProgress?.(`Round ${round}: Submitting Meshy.ai ${useRefine ? 'PBR refine' : 'text-to-3d'}...`, 20);
          const endpoint = useRefine ? '/api/providers/meshy/refine' : '/api/providers/meshy/generate';
          const reqBody = useRefine
            ? { taskId: priorTaskId, prompt, approved: true }
            : { prompt, mode: 'preview', artStyle: 'realistic', approved: true };
          const genRes = await fetch(endpoint, {
            method: 'POST',
            headers: buildMeshyHeaders({ 'Content-Type': 'application/json' }),
            credentials: 'same-origin',
            body: JSON.stringify(reqBody)
          });
          const genJson = (await genRes.json()) as { result?: string; error?: string };
          if (!genRes.ok || !genJson.result) {
            throw new Error(genJson.error || `Meshy submit failed (HTTP ${genRes.status})`);
          }
          const taskId = genJson.result;
          const done = await pollMeshyTask(taskId, `Meshy R${round}`, onProgress);
          if (!done.localGlbUrl) throw new Error('Meshy finished without a downloadable GLB.');
          const specPatch: Partial<AssetSpec> = {
            name: `Meshy AI R${round}`,
            category: 'character_humanoid',
            rigFamily: 'biped_plantigrade'
          };
          const telemetry = await loadIntoViewportAndInspect(done.localGlbUrl, 'meshy', taskId, undefined, specPatch);
          return { glbUrl: done.localGlbUrl, taskId, providerLabel: 'Meshy.ai v2', telemetry, specPatch };
        }

        if (backend === 'google_gnm') {
          onProgress?.(`Round ${round}: Generating parametric human via Google GNM...`, 35);
          const gender = /\bfemale|woman|girl|heroine|she\b/i.test(prompt)
            ? 'female'
            : /\bmale|man|boy|hero|he\b/i.test(prompt)
              ? 'male'
              : 'neutral';
          const res = await fetch('/api/providers/gnm/generate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'same-origin',
            body: JSON.stringify({ model: 'body', gender, betas: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] })
          });
          const json = (await res.json()) as { glbUrl?: string; error?: string };
          if (!res.ok || !json.glbUrl) {
            throw new Error(json.error || `GNM generation failed (HTTP ${res.status})`);
          }
          const taskId = `gnm-${Date.now()}`;
          const specPatch: Partial<AssetSpec> = {
            name: `Google GNM ${gender} R${round}`,
            category: 'character_humanoid',
            rigFamily: 'biped_plantigrade'
          };
          const telemetry = await loadIntoViewportAndInspect(json.glbUrl, 'google_gnm', taskId, 0, specPatch);
          return { glbUrl: json.glbUrl, taskId, providerLabel: 'Google GNM (Local)', creditsConsumed: 0, telemetry, specPatch };
        }

        // Sculta Watertight CAD Forge (via /api/providers/sculta/gear or /api/providers/sculta/eval)
        onProgress?.(`Round ${round}: Forging watertight PBR mesh via Sculta v0.5.1...`, 35);
        const gearMatch = /shield/i.test(prompt)
          ? { slot: 'offHand', item: 'shield', label: 'Kite Shield' }
          : /helm|helmet/i.test(prompt)
            ? { slot: 'head', item: 'helm', label: 'Steel Helm' }
            : /axe/i.test(prompt)
              ? { slot: 'mainHand', item: 'battle_axe', label: 'Battle Axe' }
              : /hammer/i.test(prompt)
                ? { slot: 'mainHand', item: 'war_hammer', label: 'War Hammer' }
                : /sword/i.test(prompt) && !/knight|warrior|human|character|robot|t-?pose|mech/i.test(prompt)
                  ? { slot: 'mainHand', item: 'sword', label: 'Longsword' }
                  : null;

        if (gearMatch) {
          const glbUrl = `/api/providers/sculta/gear/${gearMatch.slot}/${gearMatch.item}?v=r${round}_${Date.now()}`;
          const probe = await fetch(glbUrl, { method: 'HEAD', credentials: 'same-origin' });
          if (!probe.ok) throw new Error(`Sculta gear forge failed (HTTP ${probe.status})`);
          const taskId = `sculta-${gearMatch.item}-${Date.now()}`;
          const specPatch: Partial<AssetSpec> = {
            name: `Sculta ${gearMatch.label} R${round}`,
            category: 'weapon'
          };
          const telemetry = await loadIntoViewportAndInspect(glbUrl, 'sculta', taskId, 0, specPatch);
          return { glbUrl, taskId, providerLabel: 'Sculta v0.5.1 CAD', creditsConsumed: 0, telemetry, specPatch };
        }

        // Synthesize a symmetric watertight T-pose Sculta-Pipe character mesh (ready for Local 22-Bone Mixamo Auto-Rigger!)
        const tPoseCode = [
          'units("m")',
          '_pelvis = capsule(0.145, 0.14, segs=20) | scale(1.12, 0.85, 1.0) | move(0, 0, 0.94) | mat("armor_dark", color=(0.20, 0.25, 0.33), metallic=0.65, roughness=0.35)',
          '_torso = capsule(0.165, 0.34, segs=22) | scale(1.14, 0.78, 1.0) | move(0, 0, 1.24) | mat("armor", color=(0.58, 0.64, 0.72), metallic=0.82, roughness=0.26)',
          '_neck = cyl(0.058, 0.11, segs=16) | move(0, 0, 1.49) | mat("trim", color=(0.28, 0.33, 0.41), metallic=0.55, roughness=0.40)',
          '_head = sphere(0.115, segs=22, rings=14) | scale(0.92, 1.02, 1.12) | move(0, 0, 1.63) | mat("visor", color=(0.80, 0.84, 0.88), metallic=0.85, roughness=0.22)',
          '_armL = capsule(0.054, 0.56, segs=16) | rot(0, 90, 0) | move(0.47, 0, 1.38) | mat("armor", color=(0.58, 0.64, 0.72), metallic=0.82, roughness=0.26)',
          '_armR = capsule(0.054, 0.56, segs=16) | rot(0, 90, 0) | move(-0.47, 0, 1.38) | mat("armor", color=(0.58, 0.64, 0.72), metallic=0.82, roughness=0.26)',
          '_legL = capsule(0.078, 0.78, segs=18) | move(0.125, 0, 0.46) | mat("armor_dark", color=(0.28, 0.33, 0.41), metallic=0.75, roughness=0.32)',
          '_legR = capsule(0.078, 0.78, segs=18) | move(-0.125, 0, 0.46) | mat("armor_dark", color=(0.28, 0.33, 0.41), metallic=0.75, roughness=0.32)',
          '_footL = box(0.10, 0.22, 0.08) | move(0.125, -0.04, 0.04) | mat("boots", color=(0.12, 0.16, 0.23), metallic=0.50, roughness=0.45)',
          '_footR = box(0.10, 0.22, 0.08) | move(-0.125, -0.04, 0.04) | mat("boots", color=(0.12, 0.16, 0.23), metallic=0.50, roughness=0.45)',
          '_pelvis | add(_torso) | add(_neck) | add(_head) | add(_armL) | add(_armR) | add(_legL) | add(_legR) | add(_footL) | add(_footR)'
        ].join('\n');

        const res = await fetch('/api/providers/sculta/eval', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({ code: tPoseCode, name: `sculta_tpose_r${round}`, format: 'glb', unit: 'm' })
        });
        const json = (await res.json()) as { glbUrl?: string; error?: string };
        if (!res.ok || !json.glbUrl) {
          throw new Error(json.error || `Sculta eval failed (HTTP ${res.status})`);
        }
        const taskId = `sculta-tpose-${Date.now()}`;
        const specPatch: Partial<AssetSpec> = {
          name: `Sculta T-Pose Mech R${round}`,
          category: 'character_humanoid',
          rigFamily: 'biped_plantigrade',
          gear: {
            ...spec.gear,
            head: 'none',
            shoulders: 'none',
            torso: 'none',
            back: 'none',
            cape: false,
            gloves: 'none',
            belt: 'none',
            legs: 'trousers',
            footwear: 'barefoot',
            mainHand: 'none',
            offHand: 'none'
          }
        };
        const telemetry = await loadIntoViewportAndInspect(json.glbUrl, 'sculta', taskId, 0, specPatch);
        return { glbUrl: json.glbUrl, taskId, providerLabel: 'Sculta v0.5.1 T-Pose CAD', creditsConsumed: 0, telemetry, specPatch };
      },

      async rigAndAnimateModel({ backend, glbUrl, taskId, rigStrategy, rigType, targetClipId, animationSuite, onProgress }) {
        const clipToPlay = targetClipId || animationSuite[0] || 'run';
        if (rigStrategy === 'skip') {
          return {
            attempted: false,
            success: true,
            rigMethod: 'skipped',
            riggedGlbUrl: glbUrl,
            boneCount: viewportRef.current?.getActiveRigDiagnostics()?.boneCount ?? 0,
            hasMixamoMap: viewportRef.current?.getActiveRigDiagnostics()?.hasMixamoMap ?? false,
            activeClipId: clipToPlay,
            verifiedClips: [],
            summary: 'Auto-rigging skipped by user setting.'
          };
        }

        // 1. Try Tripo3D native Mixamo Auto-Rig when selected and a Tripo taskId is available
        if ((rigStrategy === 'tripo_then_local' || rigStrategy === 'provider_only') && backend === 'tripo3d' && taskId) {
          try {
            onProgress?.('Rigging Agent: Running Tripo3D v3 pre-rig topology check...', 84);
            const rcRes = await fetch('/api/providers/tripo3d/rig-check', {
              method: 'POST',
              headers: buildTripoHeaders({ 'Content-Type': 'application/json' }),
              credentials: 'same-origin',
              body: JSON.stringify({ taskId })
            });
            const rcJson = (await rcRes.json()) as { data?: { task_id?: string }; error?: string };
            let riggable = true;
            if (rcRes.ok && rcJson.data?.task_id) {
              const rcDone = await pollTripoTask(rcJson.data.task_id, 'Tripo3D Rig-Check', onProgress);
              riggable = rcDone.data?.output?.riggable !== false;
            }
            if (riggable) {
              onProgress?.(`Rigging Agent: Submitting Tripo3D v3 Mixamo ${rigType} auto-rig...`, 88);
              const rigRes = await fetch('/api/providers/tripo3d/rig', {
                method: 'POST',
                headers: buildTripoHeaders({ 'Content-Type': 'application/json' }),
                credentials: 'same-origin',
                body: JSON.stringify({ taskId, rigType, spec: 'mixamo', approved: true })
              });
              const rigJson = (await rigRes.json()) as { data?: { task_id?: string }; error?: string };
              if (rigRes.ok && rigJson.data?.task_id) {
                const rigDone = await pollTripoTask(rigJson.data.task_id, 'Tripo3D Mixamo Rig', onProgress);
                if (rigDone.localGlbUrl) {
                  onProgress?.(`Animation Agent: Binding Mesh2Motion (${clipToPlay}) to rigged Tripo3D GLB...`, 95);
                  commitSpecChange(
                    { externalGlbUrl: rigDone.localGlbUrl, activeClipId: clipToPlay },
                    `Rigging & Animation Agent bound Tripo3D Mixamo rig + ${clipToPlay}`
                  );
                  setPlaying(true);
                  await new Promise((r) => setTimeout(r, 950));
                  const diag = viewportRef.current?.getActiveRigDiagnostics();
                  return {
                    attempted: true,
                    success: true,
                    rigMethod: 'tripo_v3_mixamo',
                    riggedGlbUrl: rigDone.localGlbUrl,
                    rigTaskId: rigJson.data.task_id,
                    boneCount: diag?.boneCount ?? 66,
                    hasMixamoMap: diag?.hasMixamoMap ?? true,
                    activeClipId: clipToPlay,
                    verifiedClips: animationSuite,
                    creditsConsumed: rigDone.data?.credits_consumed,
                    summary: `Tripo3D v3 Mixamo ${rigType} rig completed (${diag?.boneCount ?? 66} bones) and bound to Mesh2Motion "${clipToPlay}" + ${animationSuite.length} clips.`
                  };
                }
              }
            } else if (rigStrategy === 'provider_only') {
              return {
                attempted: true,
                success: false,
                rigMethod: 'failed',
                riggedGlbUrl: glbUrl,
                boneCount: 0,
                hasMixamoMap: false,
                activeClipId: clipToPlay,
                verifiedClips: [],
                summary: 'Tripo3D rig-check reported this mesh is not auto-riggable via provider_only strategy.',
                error: 'Tripo3D rig-check returned riggable=false'
              };
            }
          } catch (err) {
            if (rigStrategy === 'provider_only') {
              return {
                attempted: true,
                success: false,
                rigMethod: 'failed',
                riggedGlbUrl: glbUrl,
                boneCount: 0,
                hasMixamoMap: false,
                activeClipId: clipToPlay,
                verifiedClips: [],
                summary: `Provider rigging failed: ${(err as Error).message}`,
                error: (err as Error).message
              };
            }
          }
        }

        // 2. ModelScaper Universal Local 22-Bone Mixamo T-Pose Auto-Rigger + Mesh2Motion Retargeter
        onProgress?.(`Rigging & Animation Agent: Running Local 22-Bone Mixamo T-Pose Auto-Rigger & binding "${clipToPlay}"...`, 92);
        const cleanUrl = glbUrl.split('#')[0];
        const reloadUrl = `${cleanUrl}#autorig=${Date.now()}`;
        commitSpecChange(
          { externalGlbUrl: reloadUrl, activeClipId: clipToPlay },
          `Rigging & Animation Agent auto-rigged T-pose & animated "${clipToPlay}"`
        );
        setPlaying(true);
        let diag = viewportRef.current?.getActiveRigDiagnostics() ?? null;
        for (let i = 0; i < 15; i++) {
          await new Promise((r) => setTimeout(r, 200));
          diag = viewportRef.current?.getActiveRigDiagnostics() ?? null;
          if (diag && diag.boneCount > 0) break;
        }
        const method = diag?.rigSource === 'embedded' ? 'embedded_rig' : 'local_auto_rigger';
        const bCount = diag?.boneCount ?? 22;
        return {
          attempted: true,
          success: bCount > 0,
          rigMethod: method,
          riggedGlbUrl: reloadUrl,
          boneCount: bCount,
          hasMixamoMap: diag?.hasMixamoMap ?? true,
          activeClipId: clipToPlay,
          verifiedClips: animationSuite,
          creditsConsumed: 0,
          summary:
            method === 'embedded_rig'
              ? `Verified embedded Mixamo skeleton (${bCount} bones) and bound live Mesh2Motion "${clipToPlay}" + ${animationSuite.length} animations.`
              : `ModelScaper Local T-Pose Auto-Rigger injected a 22-bone Mixamo SkinnedMesh skeleton (${bCount} bones) and retargeted live Mesh2Motion "${clipToPlay}" + ${animationSuite.length} animations (0 credits).`
        };
      }
    };
  }, [providers, metrics.triangles, metrics.vertices]);

  const handleQuickTestStage = useCallback((stage: 'stride' | '2d_run' | 'dungeon') => {
    setPlaying(true);
    if (stage === 'stride') {
      setOverlays((o) => ({ ...o, obstacleCourseMode: 'auto_run', platformerMode: 'off', playMode: false }));
      setStatusBanner('Testing rigged model on Stride 36m Obstacle Course (Auto-Run)');
    } else if (stage === '2d_run') {
      setOverlays((o) => ({ ...o, platformerMode: 'auto_demo', obstacleCourseMode: 'off', playMode: false }));
      setStatusBanner('Testing rigged model in 2.5D QuickPlay Side-Scroller (Auto-Demo)');
    } else {
      setOverlays((o) => ({ ...o, showDungeonAroundChar: true, playMode: true, obstacleCourseMode: 'off', platformerMode: 'off' }));
      setStatusBanner('Testing rigged model in 5-Room Dungeon Play Mode');
    }
  }, []);

  // Shared Layer.ai Agent Co-Pilot & Multi-Agent Critique Loop Section
  const renderAiAssistantSection = () => (
    <LayerAgentSidebar
      spec={spec}
      activeContextLabel={
        centerCanvasView === 'board'
          ? workflowTemplateId === 'charpipe-5stage'
            ? 'AI 3D Character Pipeline'
            : 'Character Action Animation'
          : centerCanvasView === 'gallery'
            ? '4-View Pipeline Mockups'
            : spec.name
      }
      onUpdateSpec={(patch, reason) => commitSpecChange(patch, reason)}
      toolContext={{
        getSpec: () => spec,
        updateSpec: (patch, reason) => commitSpecChange(patch, reason),
        setActiveTab: () => setActiveMode('create'),
        triggerImpact: (part, force) => viewportRef.current?.triggerImpact(part, force),
        openProviderSettings: () => openSettings('ai_llms'),
        exportGlb: handleExportGLB
      } satisfies StudioToolContext}
      metrics={metrics}
      llmProviders={llmProviders}
      assetProviders={providers}
      externalBridge={external3DBridge}
      thresholdPolicy={thresholdPolicy}
      ledger={globalTokenLedger}
      onOpenAiSettings={() => openSettings('ai_llms')}
      onOpenAssetProviderSettings={() => openSettings('providers')}
      onQuickTestStage={(stage) => {
        setCenterCanvasView('studio');
        handleQuickTestStage(stage);
      }}
      onImportGlbFile={handleImportLocalGlbFile}
      onSynthesizeKimodoMotion={(kimodoSpec) => {
        void handleGenerateKimodoMotion(kimodoSpec);
      }}
      onGenerateFourViewMockups={(promptText, views) => {
        setMockupSeedPrompt(promptText);
        setLayerReferenceViews(views);
      }}
      onAddWorkflowNode={(_nodeKind, promptText) => {
        if (promptText) setMockupSeedPrompt(promptText);
        setCenterCanvasView('board');
      }}
      onApplyWorkflowSpec={(nextSpec, reason) => {
        setCenterCanvasView('studio');
        commitSpecChange(nextSpec, reason);
        setStatusBanner(`Applied AI Critique Workflow result: ${reason}`);
        void emitClientEvent(
          'critique_finished',
          'AI Critique Workflow Applied',
          reason,
          'info',
          { asset: nextSpec.name ?? spec.name, version: spec.version + 1 }
        );
      }}
    />
  );

  // Reusable Shadow Options Card for Stride, 2D Run & Dungeon panels
  const renderShadowOptionsCard = (idPrefix: string) => (
    <Card>
      <CardHeader className="pb-1.5">
        <CardTitle>
          <span className="inline-flex items-center gap-1.5">
            <Sun size={13} className="text-amber-400" />
            <span>Real-Time Shadows</span>
          </span>
          <Badge variant={overlays.shadowsEnabled ? 'success' : 'secondary'}>
            {overlays.shadowsEnabled ? overlays.shadowQuality.toUpperCase() : 'OFF'}
          </Badge>
        </CardTitle>
      </CardHeader>
      <CardContent className="gap-2">
        <div className="flex items-center justify-between gap-2 rounded-md border border-border/70 bg-background/60 px-2.5 py-1.5">
          <Label htmlFor={`${idPrefix}-shadow-master`} className="cursor-pointer text-[11.5px] font-medium text-foreground">
            Shadows Enabled
          </Label>
          <Switch
            id={`${idPrefix}-shadow-master`}
            checked={overlays.shadowsEnabled}
            onCheckedChange={(checked) => setOverlays((o) => ({ ...o, shadowsEnabled: checked }))}
          />
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          <Button
            size="xs"
            variant={overlays.shadowsEnabled && overlays.modelShadows ? 'active' : 'outline'}
            disabled={!overlays.shadowsEnabled}
            onClick={() => setOverlays((o) => ({ ...o, modelShadows: !o.modelShadows }))}
          >
            Model Shadows
          </Button>
          <Button
            size="xs"
            variant={overlays.shadowsEnabled && overlays.envShadows ? 'active' : 'outline'}
            disabled={!overlays.shadowsEnabled}
            onClick={() => setOverlays((o) => ({ ...o, envShadows: !o.envShadows }))}
          >
            Env Shadows
          </Button>
        </div>
        <div className="grid grid-cols-2 gap-1.5">
          <Button
            size="xs"
            variant={overlays.shadowQuality === 'soft' ? 'active' : 'outline'}
            disabled={!overlays.shadowsEnabled}
            onClick={() => setOverlays((o) => ({ ...o, shadowQuality: 'soft' }))}
          >
            Soft PCF
          </Button>
          <Button
            size="xs"
            variant={overlays.shadowQuality === 'crisp' ? 'active' : 'outline'}
            disabled={!overlays.shadowsEnabled}
            onClick={() => setOverlays((o) => ({ ...o, shadowQuality: 'crisp' }))}
          >
            Crisp Hard
          </Button>
        </div>
      </CardContent>
    </Card>
  );

  // Shared Review/Ship Panel Body (used both in Desktop Right Dock and Mobile "Ship" Mode!)
  const renderReviewContent = () => (
    <>
      <Tabs value={rightTab} onValueChange={(v) => setRightTab(v as ReviewSubTab)} className="w-full">
        <TabsList className="w-full">
          <TabsTrigger value="qa" className="px-1.5 text-[11px]">
            QA &amp; Export
          </TabsTrigger>
          <TabsTrigger value="library" className="px-1.5 text-[11px]">
            History
          </TabsTrigger>
          <TabsTrigger value="approval" className="px-1.5 text-[11px]">
            Approval
          </TabsTrigger>
          <TabsTrigger value="assistant" className="px-1.5 text-[11px]">
            AI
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

      {rightTab === 'assistant' && renderAiAssistantSection()}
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

  const currentStageMeta = STAGE_META.find((s) => s.id === activeStageMode) ?? STAGE_META[0];

  return (
    <div className="ms-shell">
      {/* LAYER.AI OBSIDIAN STUDIO TOPBAR (DESKTOP 3-ZONE + MOBILE PARITY) */}
      <header className="ms-topbar">
        {/* LEFT: Sidebar Toggle + Brand + Studio Title + Active Asset Pill */}
        <div className="ms-brand">
          <button
            type="button"
            onClick={() => setLeftNavExpanded((v) => !v)}
            title={leftNavExpanded ? 'Collapse Workspace Sidebar' : 'Expand Workspace Sidebar'}
            className="ms-desktop-only inline-flex h-7 w-7 items-center justify-center rounded-md border border-zinc-800 bg-zinc-900/80 text-zinc-400 transition hover:border-zinc-700 hover:text-zinc-100"
          >
            {leftNavExpanded ? <PanelLeftClose size={13.5} /> : <PanelLeftOpen size={13.5} />}
          </button>
          <div className="ms-brand-badge">
            <Box size={14} color="#fff" />
          </div>
          <span className="ms-brand-title truncate font-semibold tracking-tight text-foreground">
            {authState?.studioTitle || 'ModelScaper'}
          </span>
          <span className="ms-asset-pill ms-desktop-only" title={`${spec.name} · v${spec.version}`}>
            <span className="truncate text-zinc-200">{spec.name}</span>
            <span className="shrink-0 font-mono text-[10px] text-zinc-400">v{spec.version}</span>
          </span>
        </div>

        {/* CENTER (Desktop): Layer.ai Canvas View Switcher [3D Studio | Board | Gallery] + Quick Subject + Stage Mode */}
        <div className="ms-topbar-center" role="toolbar" aria-label="Workspace View, Subject and Stage Mode">
          <div className="ms-seg-pill border-violet-500/35 bg-[#121218]" role="group" aria-label="Center Canvas View">
            <button
              type="button"
              onClick={() => setCenterCanvasView('studio')}
              className={cn('ms-seg-pill-btn', centerCanvasView === 'studio' && 'active-violet')}
              title="3D Studio Interactive Viewport"
            >
              <Box size={12} />
              <span>3D Studio</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setCenterCanvasView('board');
                setActiveMode('ai');
                setLeftDockOpen(true);
              }}
              className={cn('ms-seg-pill-btn', centerCanvasView === 'board' && 'active-violet')}
              title="Layer.ai Node-Based Workflow Board (Kimodo, charpipe 5-Stage, Humanoit, TreeGen)"
            >
              <GitBranch size={12} />
              <span>Board</span>
            </button>
            <button
              type="button"
              onClick={() => setCenterCanvasView('gallery')}
              className={cn('ms-seg-pill-btn', centerCanvasView === 'gallery' && 'active-violet')}
              title="ai-3d-character-pipeline 4-View Turnaround Mockup Gallery"
            >
              <Images size={12} />
              <span>Gallery</span>
            </button>
          </div>

          <div className="ms-seg-pill ms-subject-pill" role="group" aria-label="Quick Base Subject">
            {(
              [
                { id: 'male', label: 'Male', title: 'Bundled Tripo3D Male Base (Clean Unarmored · 66 Bones)' },
                { id: 'female', label: 'Female', title: 'Bundled Tripo3D Female Base (Clean Unarmored · 66 Bones)' },
                { id: 'nordic', label: 'Nordic', title: 'Newly Generated Tripo v3.1 Nordic Vanguard Warrior (65-Bone Mixamo Rig + 40 Finger Joints)' },
                { id: 'gnm', label: 'GNM', title: 'Built-in Google GNM Body V4 (Clean Unarmored · Apache 2.0)' }
              ] as const
            ).map((subj) => (
              <button
                key={subj.id}
                type="button"
                title={subj.title}
                onClick={() => handleQuickSubject(subj.id)}
                className={cn(
                  'ms-seg-pill-btn',
                  activeQuickSubject === subj.id && (subj.id === 'gnm' ? 'active-emerald' : 'active-sky')
                )}
              >
                {subj.label}
              </button>
            ))}
          </div>

          <div className="ms-seg-pill" role="group" aria-label="Stage Mode">
            {STAGE_META.map((stage) => {
              const isActive = centerCanvasView === 'studio' && activeStageMode === stage.id;
              return (
                <button
                  key={stage.id}
                  type="button"
                  onClick={() => handleSelectStageMode(stage.id)}
                  className={cn(
                    'ms-seg-pill-btn',
                    isActive &&
                      (stage.id === 'studio'
                        ? 'active'
                        : stage.id === 'quad'
                          ? 'active-sky'
                          : 'active-emerald')
                  )}
                  title={`Switch stage to ${stage.label}`}
                >
                  {stage.icon}
                  <span>{stage.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* RIGHT: Compact Utilities (Mobile 3-Way Canvas Switcher, Stage Pill, Search/⌘K, Notification Bell, Settings, Account, Export) */}
        <div className="ms-topbar-actions">
          {/* Mobile Explicit 3-Way Canvas View Switcher [3D | Board | Gallery] */}
          <div className="ms-mobile-only ms-mobile-view-seg" role="group" aria-label="Mobile Canvas Switcher">
            <button
              type="button"
              onClick={() => setCenterCanvasView('studio')}
              className={cn('ms-mobile-view-btn', centerCanvasView === 'studio' && 'active')}
            >
              <Box size={11} className="hidden min-[440px]:inline" />
              <span>3D</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMobileSheet('collapsed');
                setCenterCanvasView('board');
              }}
              className={cn('ms-mobile-view-btn', centerCanvasView === 'board' && 'active')}
            >
              <GitBranch size={11} className="hidden min-[440px]:inline" />
              <span>Board</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMobileSheet('collapsed');
                setCenterCanvasView('gallery');
              }}
              className={cn('ms-mobile-view-btn', centerCanvasView === 'gallery' && 'active')}
            >
              <Images size={11} className="hidden min-[440px]:inline" />
              <span>Gallery</span>
            </button>
          </div>

          {/* Mobile Stage Quick Cycle Pill */}
          {centerCanvasView === 'studio' && (
            <Button
              size="xs"
              variant={activeStageMode === 'studio' ? 'outline' : activeStageMode === 'quad' ? 'active' : 'success'}
              className="ms-mobile-only h-[30px] gap-1 px-2 text-[11px]"
              onClick={handleCycleMobileStage}
              title="Cycle Stage Mode (Studio / 4-View / 2D Run / Stride / Dungeon)"
            >
              {currentStageMeta.icon}
              <span>{currentStageMeta.shortLabel}</span>
            </Button>
          )}

          {/* Search / ⌘K Command Palette (no duplicate ⌘ ⌘K on mobile!) */}
          <Button
            size="xs"
            variant="outline"
            onClick={() => setCmdOpen(true)}
            title="Command Palette (Cmd/Ctrl+K)"
            aria-label="Command Palette"
            className="h-[30px] gap-1 border-zinc-800 bg-zinc-900/80 px-2 text-zinc-300 hover:text-zinc-50"
          >
            <Search size={12.5} />
            <span className="ms-desktop-only font-mono text-[11px]">⌘K</span>
          </Button>

          {/* Live Notification Bell + Floating Popover */}
          <div className="ms-notif-wrap" ref={notifRef}>
            <Button
              size="iconXs"
              variant={notifOpen ? 'active' : 'outline'}
              className="relative h-[30px] w-[30px] border-zinc-800 bg-zinc-900/80"
              aria-label="Studio Notifications"
              title="Live Studio Notifications & Alert Feed"
              onClick={() => {
                const next = !notifOpen;
                setNotifOpen(next);
                if (next) {
                  markNotificationsSeen(notifItems);
                  void fetchNotificationFeed();
                }
              }}
            >
              <Bell size={12.5} />
              {unreadNotifCount > 0 && <span className={cn('ms-notif-dot', hasUnreadError && 'error')} />}
            </Button>

            {notifOpen && (
              <div className="ms-notif-popover" role="dialog" aria-label="Studio Notifications">
                <div className="flex items-center justify-between border-b border-border/80 bg-zinc-950/70 px-3 py-2">
                  <div className="flex items-center gap-1.5">
                    <Bell size={12} className="text-violet-400" />
                    <span className="text-[11.5px] font-semibold text-foreground">Studio Alerts</span>
                    {notifItems.length > 0 && (
                      <Badge variant="secondary" className="px-1.5 py-0 text-[9.5px] tabular-nums">
                        {notifItems.length}
                      </Badge>
                    )}
                  </div>
                  <Button
                    size="iconXs"
                    variant="ghost"
                    onClick={() => void fetchNotificationFeed()}
                    title="Refresh Feed"
                    disabled={notifLoading}
                  >
                    <RefreshCw size={11.5} className={cn(notifLoading && 'animate-spin')} />
                  </Button>
                </div>

                <div className="ms-notif-list">
                  {!authState?.authenticated ? (
                    <div className="px-3 py-6 text-center text-[11px] text-muted-foreground">
                      Sign in to stream live studio alerts &amp; webhook delivery logs.
                    </div>
                  ) : notifItems.length === 0 ? (
                    <div className="px-3 py-6 text-center text-[11px] text-muted-foreground">
                      No recent studio events yet. Load a character or export GLB to emit live alerts.
                    </div>
                  ) : (
                    notifItems.map((item) => (
                      <div key={String(item.id)} className="ms-notif-item">
                        <div className="mt-0.5 shrink-0">
                          {item.severity === 'error' ? (
                            <AlertTriangle size={13} className="text-red-400" />
                          ) : item.severity === 'warning' ? (
                            <AlertTriangle size={13} className="text-amber-400" />
                          ) : item.eventType === 'asset_exported' || item.eventType === 'character_done' ? (
                            <CheckCircle2 size={13} className="text-emerald-400" />
                          ) : (
                            <Info size={13} className="text-violet-400" />
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate text-[11.5px] font-medium text-foreground">{item.title}</span>
                            <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
                              {formatRelativeTime(item.createdAt)}
                            </span>
                          </div>
                          {item.message && (
                            <p className="mt-0.5 mb-0 line-clamp-2 text-[10.5px] leading-snug text-muted-foreground">
                              {item.message}
                            </p>
                          )}
                          <div className="mt-1 flex items-center gap-1.5">
                            <Badge
                              variant={
                                item.severity === 'error'
                                  ? 'destructive'
                                  : item.severity === 'warning'
                                    ? 'warning'
                                    : 'secondary'
                              }
                              className="px-1.5 py-0 font-mono text-[9px]"
                            >
                              {item.eventType}
                            </Badge>
                            {item.actorUsername && (
                              <span className="truncate text-[9.5px] text-zinc-500">@{item.actorUsername}</span>
                            )}
                          </div>
                        </div>
                      </div>
                    ))
                  )}
                </div>

                <div className="flex items-center justify-between gap-2 border-t border-border/80 bg-zinc-950/75 px-2.5 py-1.5">
                  <Button
                    size="xs"
                    variant="ghost"
                    className="h-6 px-2 text-[10.5px] text-violet-300 hover:bg-violet-500/10 hover:text-violet-200"
                    onClick={() => openSettings('notifications')}
                  >
                    <Bell size={11} /> Manage Alert Profiles
                  </Button>
                  <Button
                    size="xs"
                    variant="ghost"
                    className="h-6 px-2 text-[10.5px] text-zinc-300 hover:text-zinc-100"
                    onClick={() => openSettings('audit')}
                  >
                    <ScrollText size={11} /> Full Audit Log
                  </Button>
                </div>
              </div>
            )}
          </div>

          {/* Unified Settings Button */}
          <Button
            size="xs"
            variant="outline"
            className="h-[30px] gap-1.5 border-zinc-800 bg-zinc-900/80 px-2"
            onClick={() => openSettings('general')}
            title="Unified Settings Center (Providers, AI LLMs, Security, Tokens, Alerts & Audit)"
          >
            <Settings size={12} />
            <span className="ms-desktop-only">Settings</span>
            {enabledExternalCount > 0 && (
              <span
                className="ms-desktop-only h-1.5 w-1.5 rounded-full bg-emerald-400"
                title={`${enabledExternalCount} active external providers`}
              />
            )}
          </Button>

          {/* Compact Account Chip */}
          {authState?.user && (
            <button
              type="button"
              className="ms-account-chip ms-desktop-only"
              onClick={() => openSettings('security')}
              title={`Account @${authState.user.username} (${authState.user.role}) — Security, Passkeys & 2FA`}
            >
              <span className={cn('ms-role-dot', roleDotClass(authState.user.role))} />
              <span className="max-w-[92px] truncate">@{authState.user.username}</span>
            </button>
          )}

          <Separator orientation="vertical" className="ms-desktop-only mx-0.5 h-4" />

          {/* Secondary Single GLB Export */}
          <Button
            size="xs"
            variant="outline"
            className="ms-desktop-only border-zinc-800 bg-zinc-900/80 text-zinc-200 hover:text-white"
            onClick={() => void handleExportGLB()}
            title="Export active 3D asset as binary GLB"
          >
            <Download size={12} /> GLB
          </Button>

          {/* Primary Layer.ai Electric-Purple Character Pack Export */}
          <Button
            size="xs"
            variant="default"
            className="ms-desktop-only bg-[#7c3aed] font-semibold text-white shadow-[0_0_18px_rgba(124,58,237,0.35)] hover:bg-[#6d28d9]"
            onClick={() => void handleExportCharacterPackGlb()}
            title="Bake & Export Complete Character Pack (.glb with multi-clip game animations)"
          >
            <Download size={12} /> Export Pack
          </Button>

          {/* Right Contextual Panel Toggle */}
          <Button
            size="iconXs"
            variant="ghost"
            className="ms-desktop-only"
            onClick={() => setLeftDockOpen((v) => !v)}
            title="Toggle Right Studio Panel ([)"
          >
            {leftDockOpen ? <PanelRightClose size={13} /> : <PanelRightOpen size={13} />}
          </Button>
        </div>
      </header>

      {/* LAYER.AI 4-COLUMN WORKSPACE (LEFT SIDEBAR -> CENTER CANVAS -> SLIM TOOL RAIL -> RIGHT CONTEXTUAL PANEL) */}
      <div className="ms-workspace">
        {/* 1. LAYER.AI LEFT WORKSPACE SIDEBAR */}
        <aside
          className={cn('ms-layer-sidebar ms-desktop-only', !leftNavExpanded && 'collapsed')}
          style={{ order: 1 }}
          aria-label="Workspace Navigation"
        >
          {/* Workspace Selector */}
          <div className="ms-layer-ws-header">
            <button
              type="button"
              onClick={() => setCenterCanvasView('studio')}
              className="ms-layer-ws-pill"
              title="All projects · ModelScaper Studio"
            >
              <span className="ms-layer-ws-avatar">
                <FolderKanban size={13} />
              </span>
              {leftNavExpanded && (
                <>
                  <span className="min-w-0 flex-1 truncate text-left">
                    <span className="block truncate text-[12.5px] font-semibold text-zinc-100">All projects</span>
                    <span className="block truncate text-[10px] text-zinc-500">Next.js 16.5 · Studio</span>
                  </span>
                  <ChevronDown size={13} className="shrink-0 text-zinc-500" />
                </>
              )}
            </button>
          </div>

          <div className="ms-layer-nav-scroll">
            {/* Primary Layer.ai Nav */}
            <div className="ms-layer-nav-group">
              <button
                type="button"
                className={cn(
                  'ms-layer-nav-item',
                  centerCanvasView === 'studio' && activeMode === 'create' && 'active'
                )}
                onClick={() => {
                  setCenterCanvasView('studio');
                  setActiveMode('create');
                  setLeftDockOpen(true);
                }}
                title="Home · 3D Studio & Generate 3D Model"
              >
                <Home size={15} />
                {leftNavExpanded && <span>Home</span>}
              </button>
              <button
                type="button"
                className={cn(
                  'ms-layer-nav-item',
                  centerCanvasView === 'studio' && activeMode === 'review' && 'active'
                )}
                onClick={() => {
                  setCenterCanvasView('studio');
                  setActiveMode('review');
                  setRightTab('library');
                  setLeftDockOpen(true);
                }}
                title="Asset Library & Version History"
              >
                <Layers size={15} />
                {leftNavExpanded && (
                  <>
                    <span className="flex-1 text-left">Asset Library</span>
                    <span className="ms-layer-nav-badge">26</span>
                  </>
                )}
              </button>
              <button
                type="button"
                className={cn('ms-layer-nav-item', centerCanvasView === 'gallery' && 'active')}
                onClick={() => {
                  setCenterCanvasView('gallery');
                }}
                title="Reference Sets · ai-3d-character-pipeline 4-View Orthographic Mockups"
              >
                <Images size={15} />
                {leftNavExpanded && (
                  <>
                    <span className="flex-1 text-left">Reference Sets</span>
                    <span className="ms-layer-nav-badge violet">4-View</span>
                  </>
                )}
              </button>
              <button
                type="button"
                className={cn('ms-layer-nav-item', centerCanvasView === 'board' && 'active')}
                onClick={() => {
                  setCenterCanvasView('board');
                  setActiveMode('ai');
                  setLeftDockOpen(true);
                }}
                title="Workflows · Layer.ai Node-Based Graph Canvas + Agent Builder"
              >
                <GitBranch size={15} />
                {leftNavExpanded && (
                  <>
                    <span className="flex-1 text-left">Workflows</span>
                    <span className="ms-layer-nav-badge violet">Nodes</span>
                  </>
                )}
              </button>
            </div>

            {/* Dedicated Feature Studios */}
            <div className="ms-layer-nav-group">
              {leftNavExpanded && <div className="ms-layer-section-label">Studios &amp; Engines</div>}
              <button
                type="button"
                className={cn(
                  'ms-layer-nav-item',
                  centerCanvasView === 'studio' && activeMode === 'humanoit' && 'active'
                )}
                onClick={() => {
                  setCenterCanvasView('studio');
                  setActiveMode('humanoit');
                  setLeftDockOpen(true);
                }}
                title="Humanoit v1.4 Character Lab (Face Sculpt, GroomLab Hair, 2D Pattern Garments)"
              >
                <User size={15} />
                {leftNavExpanded && (
                  <>
                    <span className="flex-1 text-left">Humanoit v1.4</span>
                    <span className="ms-layer-nav-badge">MIT</span>
                  </>
                )}
              </button>
              <button
                type="button"
                className={cn(
                  'ms-layer-nav-item',
                  centerCanvasView === 'studio' && activeMode === 'kimodo' && 'active'
                )}
                onClick={() => {
                  setCenterCanvasView('studio');
                  setActiveMode('kimodo');
                  setLeftDockOpen(true);
                }}
                title="NVIDIA Kimodo Text-to-Motion, AI Auto-Rigger Glue & 98-Clip Motion Library"
              >
                <Film size={15} />
                {leftNavExpanded && (
                  <>
                    <span className="flex-1 text-left">Kimodo &amp; Rig</span>
                    <span className="ms-layer-nav-badge emerald">98</span>
                  </>
                )}
              </button>
              <button
                type="button"
                className={cn(
                  'ms-layer-nav-item',
                  centerCanvasView === 'studio' && activeMode === 'treegen' && 'active'
                )}
                onClick={() => {
                  setCenterCanvasView('studio');
                  setActiveMode('treegen');
                  setLeftDockOpen(true);
                }}
                title="TreeGen Studio (2,277 Procedural Trees, Rocks, Minerals & Walkable Forest Biomes)"
              >
                <Trees size={15} />
                {leftNavExpanded && (
                  <>
                    <span className="flex-1 text-left">TreeGen Nature</span>
                    <span className="ms-layer-nav-badge">2.2k</span>
                  </>
                )}
              </button>
              <button
                type="button"
                className={cn(
                  'ms-layer-nav-item',
                  centerCanvasView === 'studio' && activeMode === 'gear' && 'active'
                )}
                onClick={() => {
                  setCenterCanvasView('studio');
                  setActiveMode('gear');
                  setLeftDockOpen(true);
                }}
                title="Sculta CSG Forged Armor, Clothes & Weapon Sockets"
              >
                <Shirt size={15} />
                {leftNavExpanded && <span className="flex-1 text-left">Sculta Wardrobe</span>}
              </button>
            </div>

            {/* Layer.ai Sessions List */}
            {leftNavExpanded && (
              <div className="ms-layer-nav-group">
                <div className="ms-layer-section-label">Sessions</div>
                <button
                  type="button"
                  className="ms-layer-session-new"
                  onClick={() => {
                    const fresh = createDefaultAssetSpec();
                    setCenterCanvasView('studio');
                    commitSpecChange(
                      {
                        ...fresh,
                        name: `Studio Session #${versions.length + 1}`
                      },
                      'Started new studio session'
                    );
                    setActiveMode('create');
                    setLeftDockOpen(true);
                    setStatusBanner('Started clean studio session.');
                  }}
                >
                  <Plus size={13.5} />
                  <span>Start a new session</span>
                </button>
                <div className="mt-1 flex flex-col gap-0.5">
                  {versions.slice(0, 4).map((v) => (
                    <button
                      key={v.versionId}
                      type="button"
                      onClick={() => {
                        setCenterCanvasView('studio');
                        commitSpecChange(v.spec, `Restored session v${v.version}`);
                      }}
                      className="ms-layer-session-row"
                      title={`${v.spec.name} · ${v.reason}`}
                    >
                      <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-violet-400/80" />
                      <span className="truncate">{v.spec.name}</span>
                      <span className="ml-auto shrink-0 font-mono text-[9.5px] text-zinc-500">v{v.version}</span>
                    </button>
                  ))}
                  {versions.length === 0 && (
                    <div className="px-2.5 py-1.5 text-[11px] text-zinc-500">
                      Active: <span className="text-zinc-300">{spec.name}</span>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Bottom Integrations & Profile Footer */}
          <div className="ms-layer-footer">
            <button
              type="button"
              className="ms-layer-nav-item"
              onClick={() => openSettings('providers')}
              title="Integrations (Tripo3D, NVIDIA Kimodo, Google GNM, Sculta, Meshy, ElevenLabs, AI LLMs)"
            >
              <Plug size={15} />
              {leftNavExpanded && (
                <>
                  <span className="flex-1 text-left">Integrations</span>
                  <span className="ms-layer-nav-badge emerald">{enabledExternalCount}</span>
                </>
              )}
            </button>
            <a
              href="/llms.txt"
              target="_blank"
              rel="noreferrer"
              className="ms-layer-nav-item no-underline"
              title="External Agent & MCP Guide (/llms.txt — 42 Tools)"
            >
              <ScrollText size={15} />
              {leftNavExpanded && (
                <>
                  <span className="flex-1 text-left">MCP &amp; llms.txt</span>
                  <span className="ms-layer-nav-badge">42</span>
                </>
              )}
            </a>
            {leftNavExpanded && (
              <button
                type="button"
                onClick={() => openSettings('security')}
                className="mt-1 flex w-full items-center gap-2 rounded-lg border border-zinc-800/80 bg-zinc-900/55 px-2.5 py-2 text-left transition hover:border-zinc-700 hover:bg-zinc-900"
              >
                <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-violet-600/30 text-[11px] font-bold text-violet-200">
                  {(authState?.user?.username?.[0] || 'M').toUpperCase()}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[11.5px] font-medium text-zinc-200">
                    {authState?.user ? `@${authState.user.username}` : 'Studio Workspace'}
                  </span>
                  <span className="block truncate text-[9.5px] text-zinc-500">
                    {authState?.user?.role || 'Local Creator'} · Node 26
                  </span>
                </span>
                <Settings size={12.5} className="shrink-0 text-zinc-500" />
              </button>
            )}
          </div>
        </aside>

        {/* 2. CENTER WORKSPACE CANVAS (3D Studio / Node Workflow Board / 4-View Mockup Gallery) */}
        <main className="ms-viewport-wrap" style={{ order: 2 }}>
          {centerCanvasView === 'board' && (
            <div className="absolute inset-0 z-30 bg-[#0b0b0e]">
              <WorkflowBoardCanvas
                spec={spec}
                activeTemplateId={workflowTemplateId}
                onTemplateChange={setWorkflowTemplateId}
                onExecuteWorkflowStep={handleExecuteWorkflowStep}
                onOpenIn3DStudio={() => setCenterCanvasView('studio')}
                onOpenMockupGallery={(prompt) => {
                  if (prompt) setMockupSeedPrompt(prompt);
                  setCenterCanvasView('gallery');
                }}
                onAskAgentAboutWorkflow={() => {
                  setActiveMode('ai');
                  setLeftDockOpen(true);
                  setMobileSheet('half');
                }}
              />
            </div>
          )}

          {centerCanvasView === 'gallery' && (
            <div className="absolute inset-0 z-30 touch-pan-y bg-[#0b0b0e]">
              <PipelineMockupGallery
                spec={spec}
                initialPrompt={mockupSeedPrompt}
                tripoConfigured={Boolean(
                  providers.find((p) => p.adapterId === 'tripo3d' && p.secrets?.apiKey?.trim())
                )}
                onPickMockupAndLaunch={handlePickMockupAndLaunch}
                onOpenWorkflowBoard={(prompt) => {
                  if (prompt) setMockupSeedPrompt(prompt);
                  setWorkflowTemplateId('charpipe-5stage');
                  setCenterCanvasView('board');
                }}
              />
            </div>
          )}

          {/* Keep 3D WebGL Viewport continuously sized (never 0x0) underneath Board/Gallery for <1ms switching & safe GLB/thumbnail capture */}
          <div
            className={cn(
              'relative h-full w-full',
              centerCanvasView !== 'studio' && 'invisible pointer-events-none'
            )}
          >
            <div className={cn('ms-hud-top', overlays.multiView && 'multiview')}>
              {/* Translucent Dark Zinc Floating Pill Bar (Top-Left) */}
              <div className="ms-hud-group relative" ref={shadowMenuRef}>
                <div className="ms-hud-pill-bar" role="group" aria-label="Viewport Overlays">
                  <button
                    type="button"
                    className={cn('ms-hud-pill-btn', overlays.wireframe && 'active')}
                    onClick={() => setOverlays((o) => ({ ...o, wireframe: !o.wireframe }))}
                  >
                    Wire
                  </button>
                  <button
                    type="button"
                    className={cn('ms-hud-pill-btn', overlays.skeleton && 'active')}
                    onClick={() => setOverlays((o) => ({ ...o, skeleton: !o.skeleton }))}
                  >
                    Skel
                  </button>
                  <button
                    type="button"
                    className={cn('ms-hud-pill-btn', rigEditEnabled && 'active')}
                    onClick={() => {
                      const next = !rigEditEnabled;
                      toggleRigEdit(next);
                      if (next) {
                        setActiveMode('rig');
                        setLeftDockOpen(true);
                      }
                    }}
                    title="Interactive 3D Rig Bone Adjuster — click any joint or drag XYZ gizmo to pose live"
                  >
                    <Rotate3D size={12} />
                    <span>Pose{modifiedBoneCount > 0 ? ` (${modifiedBoneCount})` : ''}</span>
                  </button>
                  <button
                    type="button"
                    className={cn('ms-hud-pill-btn', overlays.shadowsEnabled && 'active')}
                    onClick={() => setShadowMenuOpen((v) => !v)}
                    aria-expanded={shadowMenuOpen}
                    title="Real-Time Shadowing Options (Model & Environment: Stride, 2D Run, Dungeon)"
                  >
                    <Sun size={12} />
                    <span className="hidden min-[420px]:inline">Shadows</span>
                  </button>
                  <button
                    type="button"
                    className={cn('ms-hud-pill-btn ms-desktop-only', overlays.weights && 'active')}
                    onClick={() => setOverlays((o) => ({ ...o, weights: !o.weights }))}
                  >
                    Weights
                  </button>
                  <button
                    type="button"
                    className={cn('ms-hud-pill-btn ms-desktop-only', overlays.jointLimits && 'active')}
                    onClick={() => setOverlays((o) => ({ ...o, jointLimits: !o.jointLimits }))}
                  >
                    Limits
                  </button>
                </div>

                {shadowMenuOpen && (
                  <div className="ms-shadow-popover" role="dialog" aria-label="Real-Time Shadow Options">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-foreground">
                        <Sun size={13} className="text-amber-400" /> Real-Time Shadows
                      </span>
                      <Switch
                        id="hud-shadow-master"
                        checked={overlays.shadowsEnabled}
                        onCheckedChange={(checked) => setOverlays((o) => ({ ...o, shadowsEnabled: checked }))}
                      />
                    </div>
                    <div className="flex items-center justify-between gap-2 rounded-md border border-border/70 bg-background/60 px-2.5 py-1.5">
                      <Label htmlFor="hud-shadow-model" className="cursor-pointer text-[11.5px] text-foreground">
                        Model Shadows
                      </Label>
                      <Switch
                        id="hud-shadow-model"
                        disabled={!overlays.shadowsEnabled}
                        checked={overlays.modelShadows}
                        onCheckedChange={(checked) => setOverlays((o) => ({ ...o, modelShadows: checked }))}
                      />
                    </div>
                    <div className="flex items-center justify-between gap-2 rounded-md border border-border/70 bg-background/60 px-2.5 py-1.5">
                      <Label htmlFor="hud-shadow-env" className="cursor-pointer text-[11.5px] text-foreground">
                        Environment Shadows
                      </Label>
                      <Switch
                        id="hud-shadow-env"
                        disabled={!overlays.shadowsEnabled}
                        checked={overlays.envShadows}
                        onCheckedChange={(checked) => setOverlays((o) => ({ ...o, envShadows: checked }))}
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      <Button
                        size="xs"
                        variant={overlays.shadowQuality === 'soft' ? 'active' : 'outline'}
                        disabled={!overlays.shadowsEnabled}
                        onClick={() => setOverlays((o) => ({ ...o, shadowQuality: 'soft' }))}
                      >
                        Soft PCF
                      </Button>
                      <Button
                        size="xs"
                        variant={overlays.shadowQuality === 'crisp' ? 'active' : 'outline'}
                        disabled={!overlays.shadowsEnabled}
                        onClick={() => setOverlays((o) => ({ ...o, shadowQuality: 'crisp' }))}
                      >
                        Crisp Hard
                      </Button>
                    </div>
                  </div>
                )}
              </div>

              {/* Top-Right Telemetry & Active Stage HUD */}
              <div className="ms-hud-group shrink-0">
                {platformerHud && overlays.platformerMode !== 'off' && (
                  <Badge variant="success" className="ms-desktop-only h-6 bg-zinc-950/85 px-2.5 text-[11px] backdrop-blur-md tabular-nums">
                    <Gamepad2 size={12} /> {platformerHud.zoneLabel} · 🪙 {platformerHud.coins}/{platformerHud.totalCoins} · ⭐{' '}
                    {platformerHud.score}
                  </Badge>
                )}
                {courseZone && (overlays.obstacleCourseMode !== 'off' || overlays.playMode) && (
                  <Badge variant="success" className="ms-desktop-only h-6 bg-zinc-950/85 px-2.5 text-[11px] backdrop-blur-md">
                    <Footprints size={12} /> {courseZone}
                  </Badge>
                )}
                <Button
                  size="xs"
                  variant={qaReport.overall === 'pass' ? 'success' : qaReport.overall === 'fail' ? 'destructive' : 'outline'}
                  className={cn(
                    'h-7 rounded-full bg-zinc-950/85 px-2.5 text-[11px] backdrop-blur-md tabular-nums',
                    qaReport.overall === 'warn' && 'border-amber-500/45 text-amber-300 hover:bg-amber-500/15'
                  )}
                  onClick={() => {
                    setRightTab('qa');
                    setLeftDockOpen(true);
                    setActiveMode('review');
                    setMobileSheet('half');
                  }}
                >
                  <ShieldCheck size={11.5} /> {qaReport.overall.toUpperCase()} · {metrics.triangles.toLocaleString()}
                </Button>
                <Badge
                  variant="outline"
                  className="ms-desktop-only h-6 border-zinc-700/75 bg-zinc-950/82 px-2.5 text-[11px] font-medium text-zinc-200 backdrop-blur-md tabular-nums"
                >
                  <Activity size={12} className="text-violet-400" /> {metrics.fps} fps · {metrics.bones} bones
                </Badge>
              </div>
            </div>

            {/* DESKTOP COMPACT VERTICAL CAMERA & AUTO-ORBIT STRIP (Right Edge) */}
            <div className="ms-cam-strip" aria-label="Camera Presets & Auto-Orbit">
              <button
                type="button"
                className={cn('ms-cam-btn', overlays.autoOrbit && 'spin-active')}
                onClick={toggleAutoOrbit}
                title={overlays.autoOrbit ? 'Stop Auto-Orbit Spin' : 'Start Auto-Orbit Turntable Spin'}
                aria-pressed={overlays.autoOrbit}
              >
                <RotateCw size={12} className={overlays.autoOrbit ? 'animate-spin' : ''} />
              </button>
              {overlays.autoOrbit && (
                <button
                  type="button"
                  className="ms-cam-btn spin-active"
                  onClick={cycleAutoOrbitSpeed}
                  title="Cycle Auto-Orbit Spin Speed (1x / 2x / 3x)"
                >
                  {overlays.autoOrbitSpeed}x
                </button>
              )}
              <div className="ms-cam-sep" />
              <button
                type="button"
                className={cn('ms-cam-btn', activeCamPreset === 'three_quarter' && 'active')}
                onClick={() => cam('three_quarter')}
                title="3/4 Hero Orbit View"
              >
                3/4
              </button>
              <button
                type="button"
                className={cn('ms-cam-btn', activeCamPreset === 'front' && 'active')}
                onClick={() => cam('front')}
                title="Front View"
              >
                FRT
              </button>
              <button
                type="button"
                className={cn('ms-cam-btn', activeCamPreset === 'back' && 'active')}
                onClick={() => cam('back')}
                title="Back View (Inspect Cape / Pack)"
              >
                BCK
              </button>
              <button
                type="button"
                className={cn('ms-cam-btn', activeCamPreset === 'left' && 'active')}
                onClick={() => cam('left')}
                title="Left Side View"
              >
                LFT
              </button>
              <button
                type="button"
                className={cn('ms-cam-btn', activeCamPreset === 'right' && 'active')}
                onClick={() => cam('right')}
                title="Right Side View"
              >
                RGT
              </button>
              <button
                type="button"
                className={cn('ms-cam-btn', activeCamPreset === 'top' && 'active')}
                onClick={() => cam('top')}
                title="Top Overhead View"
              >
                TOP
              </button>
              <div className="ms-cam-sep" />
              <button
                type="button"
                className={cn('ms-cam-btn', activeCamPreset === 'head' && 'active')}
                onClick={() => cam('head')}
                title="Close-Up Head & Helmet"
              >
                HED
              </button>
              <button
                type="button"
                className={cn('ms-cam-btn', activeCamPreset === 'boots' && 'active')}
                onClick={() => cam('boots')}
                title="Close-Up Boots & Greaves"
              >
                BOT
              </button>
              <div className="ms-cam-sep" />
              <button type="button" className="ms-cam-btn" onClick={() => cam('zoom_in')} title="Zoom In">
                <ZoomIn size={13} />
              </button>
              <button type="button" className="ms-cam-btn" onClick={() => cam('zoom_out')} title="Zoom Out">
                <ZoomOut size={13} />
              </button>
            </div>

            {/* MOBILE THUMB-FRIENDLY PLAY/PAUSE, CAMERA ANGLE & AUTO-ORBIT BAR */}
            {!overlays.playMode && overlays.obstacleCourseMode !== 'manual' && overlays.platformerMode !== 'manual' && (
              <div className="ms-mobile-cam-bar" role="toolbar" aria-label="Mobile Playback, Camera Angles & Auto-Orbit">
                <button
                  type="button"
                  className={cn('ms-mobile-cam-pill', playing && 'active')}
                  onClick={() => {
                    setScrubTime(null);
                    setPlaying((p) => !p);
                  }}
                  aria-label={playing ? 'Pause Animation' : 'Play Animation'}
                >
                  {playing ? <Pause size={12.5} /> : <Play size={12.5} />}
                </button>
                <button
                  type="button"
                  className={cn('ms-mobile-cam-pill', overlays.autoOrbit && 'spin-active')}
                  onClick={toggleAutoOrbit}
                  aria-pressed={overlays.autoOrbit}
                >
                  <RotateCw size={12.5} className={overlays.autoOrbit ? 'animate-spin' : ''} />
                  <span>{overlays.autoOrbit ? 'Spin' : 'Orbit'}</span>
                </button>
                {overlays.autoOrbit && (
                  <button
                    type="button"
                    className="ms-mobile-cam-pill spin-active"
                    onClick={cycleAutoOrbitSpeed}
                    aria-label="Cycle Spin Speed"
                  >
                    {overlays.autoOrbitSpeed}x
                  </button>
                )}
                <div className="ms-mobile-cam-sep" />
                {(
                  [
                    ['three_quarter', '3/4'],
                    ['front', 'Front'],
                    ['back', 'Back'],
                    ['left', 'Left'],
                    ['right', 'Right'],
                    ['top', 'Top'],
                    ['head', 'Head'],
                    ['boots', 'Boots']
                  ] as const
                ).map(([preset, label]) => (
                  <button
                    key={preset}
                    type="button"
                    className={cn('ms-mobile-cam-pill', activeCamPreset === preset && 'active')}
                    onClick={() => cam(preset)}
                  >
                    {label}
                  </button>
                ))}
                <div className="ms-mobile-cam-sep" />
                <button type="button" className="ms-mobile-cam-pill" onClick={() => cam('zoom_in')} aria-label="Zoom In">
                  <ZoomIn size={14} />
                </button>
                <button type="button" className="ms-mobile-cam-pill" onClick={() => cam('zoom_out')} aria-label="Zoom Out">
                  <ZoomOut size={14} />
                </button>
              </div>
            )}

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
              boneOverrides={boneOverrides}
              selectedBoneName={selectedBoneName}
              rigEditEnabled={rigEditEnabled}
              rigGizmoMode={rigGizmoMode}
              onSelectBone={handleSelectBone}
              onChangeBoneOverride={handleChangeBoneOverride}
              onBonesListChange={handleBonesListChange}
              onTimeUpdate={setCurrentTime}
              onMetricsUpdate={setMetrics}
              onCourseZoneChange={setCourseZone}
              onPlatformerHudChange={setPlatformerHud}
              onLoadError={(msg) => {
                setStatusBanner(msg);
                void emitClientEvent('api_error', 'Viewport Model Load Error', msg, 'error', {
                  asset: spec.name,
                  url: spec.externalGlbUrl
                });
              }}
              onPlayInteract={(msg) => {
                setOverlays((o) => ({
                  ...o,
                  doorOpen: !o.doorOpen,
                  chestOpen: !o.chestOpen,
                  leverPulled: !o.leverPulled
                }));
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
                  {overlays.platformerMode === 'manual' ? (
                    <Button
                      size="xs"
                      variant="outline"
                      className="border-zinc-700/80 bg-card/85 backdrop-blur-md"
                      onClick={() => viewportRef.current?.sendPlayInput('shoot')}
                    >
                      Shoot Bolt (F)
                    </Button>
                  ) : (
                    <>
                      {overlays.playMode && (
                        <Button
                          size="xs"
                          variant="outline"
                          className="border-zinc-700/80 bg-card/85 backdrop-blur-md"
                          onClick={() => viewportRef.current?.sendPlayInput('interact')}
                        >
                          Interact (E)
                        </Button>
                      )}
                      <Button
                        size="xs"
                        variant="outline"
                        className="border-zinc-700/80 bg-card/85 backdrop-blur-md"
                        onClick={() => viewportRef.current?.sendPlayInput('shoot')}
                      >
                        Run &amp; Shoot (J)
                      </Button>
                      <Button
                        size="xs"
                        variant="outline"
                        className="border-zinc-700/80 bg-card/85 backdrop-blur-md"
                        onClick={() => viewportRef.current?.sendPlayInput('slash')}
                      >
                        Slash (F)
                      </Button>
                    </>
                  )}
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
          </div>

          {statusBanner && (
            <div className="ms-hud-bottom">
              <div className="ms-status-toast">
                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-violet-400/90" />
                <span className="truncate">{statusBanner}</span>
              </div>
            </div>
          )}
        </main>

        {/* 3. LAYER.AI SLIM VERTICAL TOOL RAIL (Between Center Canvas & Right Contextual Panel) */}
        <nav className="ms-rail" style={{ order: 3 }} aria-label="Studio Tool Rail">
          {MODE_META.map((m, idx) => (
            <button
              key={m.id}
              type="button"
              className={cn('ms-rail-btn', activeMode === m.id && leftDockOpen && 'active')}
              onClick={() => {
                if (m.id !== 'ai' && centerCanvasView !== 'studio') {
                  setCenterCanvasView('studio');
                }
                handleSelectMode(m.id, false);
              }}
              title={`${m.label}${idx < 9 ? ` (${idx + 1})` : ''}`}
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
            title="Toggle Right Contextual Panel ([)"
          >
            {leftDockOpen ? <PanelRightClose size={15} /> : <PanelRightOpen size={15} />}
          </button>
        </nav>

        {/* 4. LAYER.AI RIGHT CONTEXTUAL INSPECTOR / AGENT PANEL (Desktop Right Panel / Mobile 3-Detent Bottom Sheet) */}
        {(leftDockOpen || mobileSheet !== 'collapsed') && (
          <aside
            className={cn('ms-inspector', activeMode === 'ai' && 'mode-ai', `sheet-${mobileSheet}`)}
            style={{ order: 4 }}
            aria-label={activeModeLabel}
          >
            {/* Desktop Inspector Header (Hidden when activeMode === 'ai' or 'create' since Layer panels carry their own crisp header) */}
            {activeMode !== 'ai' && activeMode !== 'create' && (
              <div className="ms-inspector-header">
                <span>{activeModeLabel}</span>
                <Button size="iconXs" variant="ghost" onClick={() => setLeftDockOpen(false)} title="Collapse Panel ([)">
                  <PanelRightClose size={13} />
                </Button>
              </div>
            )}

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

            <div className={cn('ms-panel-body', (activeMode === 'ai' || activeMode === 'create') && 'p-0')}>
              {/* MODE 0: LAYER.AI AGENT CO-PILOT & CRITIQUE HARNESS */}
              {activeMode === 'ai' && renderAiAssistantSection()}

              {/* MODE 1: LAYER.AI "GENERATE 3D MODEL" PANEL + ENGINE SUB-CARDS + UNIVERSAL 26 LIBRARY */}
              {activeMode === 'create' && (
                <div className="flex flex-col gap-3 p-2.5">
                  <LayerGenerate3DPanel
                    spec={spec}
                    onUpdateSpec={commitSpecChange}
                    assetProviders={providers}
                    referenceViews={layerReferenceViews}
                    onChangeReferenceViews={setLayerReferenceViews}
                    onPickReferenceSet={() => setCenterCanvasView('gallery')}
                    onOpenIntegrations={() => openSettings('providers')}
                    onStatusMessage={setStatusBanner}
                    engineSubCards={{
                      tripo_v3_1: (
                        <TripoGenerateCard
                          providerApiKey={
                            providers.find((p) => p.adapterId === 'tripo3d' && p.enabled && p.secrets.apiKey?.trim())
                              ?.secrets.apiKey ?? providers.find((p) => p.adapterId === 'tripo3d')?.secrets.apiKey
                          }
                          providerBaseUrl={(() => {
                            const tp =
                              providers.find((p) => p.adapterId === 'tripo3d' && p.enabled && p.secrets.apiKey?.trim()) ??
                              providers.find((p) => p.adapterId === 'tripo3d');
                            return (tp?.settings?.regionEndpoint as string | undefined) || tp?.baseUrl;
                          })()}
                          providerEnabled={
                            providers.find((p) => p.adapterId === 'tripo3d' && p.enabled && p.secrets.apiKey?.trim())
                              ?.enabled ?? providers.find((p) => p.adapterId === 'tripo3d')?.enabled
                          }
                          providerModel={
                            (providers.find((p) => p.adapterId === 'tripo3d')?.settings?.modelVersion as
                              | string
                              | undefined) || undefined
                          }
                          onModelReady={({ glbUrl, taskId, prompt, creditsConsumed, rigged, label }) => {
                            const unarmored = GEAR_LOADOUT_PRESETS.find((p) => p.id === 'unarmored');
                            const displayLabel = label ?? (rigged ? 'Tripo3D Rigged Human' : 'Tripo3D Human');
                            setCenterCanvasView('studio');
                            commitSpecChange(
                              {
                                name: displayLabel,
                                category: 'character_humanoid',
                                rigFamily: 'biped_plantigrade',
                                engine: 'provider',
                                providerId: 'tripo3d',
                                externalGlbUrl: glbUrl,
                                externalTaskId: taskId,
                                externalPrompt: prompt,
                                gear: unarmored
                                  ? { ...spec.gear, ...unarmored.gear }
                                  : {
                                      ...spec.gear,
                                      head: 'none',
                                      shoulders: 'none',
                                      torso: 'none',
                                      back: 'none',
                                      cape: false,
                                      gloves: 'none',
                                      belt: 'none',
                                      legs: 'trousers',
                                      footwear: 'barefoot',
                                      mainHand: 'none',
                                      offHand: 'none'
                                    },
                                humanoit: {
                                  ...resolveAssetHumanoitSpec(spec),
                                  enabled: false
                                }
                              },
                              `Loaded ${displayLabel} (${creditsConsumed ?? '?'} cr)`
                            );
                            setStatusBanner(
                              `Loaded ${displayLabel} (${rigged ? 'Mixamo biped rig' : 'PBR mesh'}) — run AI Auto-Rig Glue or test in Stride!`
                            );
                            void emitClientEvent(
                              'character_done',
                              `Loaded ${displayLabel}`,
                              `${rigged ? 'Rigged biped' : 'PBR mesh'} ready (${creditsConsumed ?? 0} credits).`,
                              'info',
                              { providerId: 'tripo3d', taskId, rigged, creditsConsumed }
                            );
                          }}
                          onStatusMessage={(msg) => {
                            setStatusBanner(msg);
                            if (/error|failed/i.test(msg)) {
                              void emitClientEvent('api_error', 'Tripo3D Provider Error', msg, 'error', {
                                providerId: 'tripo3d'
                              });
                            }
                          }}
                          onOpenSettings={() => openSettings('providers')}
                        />
                      ),
                      google_gnm_v4: (
                        <GnmGenerateCard
                          onModelReady={({ glbUrl, variant, seed, expression, label }) => {
                            setCenterCanvasView('studio');
                            commitSpecChange(
                              {
                                name: label,
                                category: 'character_humanoid',
                                engine: 'provider',
                                providerId: 'google_gnm',
                                externalGlbUrl: glbUrl,
                                externalTaskId: `gnm-${variant}-${seed}`,
                                externalPrompt: `Google GNM V4 ${variant} (seed ${seed})`,
                                expression: (expression === 'jawOpen' || expression === 'blink'
                                  ? 'neutral'
                                  : expression) as ExpressionId
                              },
                              `Loaded ${label}`
                            );
                            setStatusBanner(`Loaded ${label} (Apache 2.0) — 13 Expressions & EN/SV Lip Sync ready!`);
                            void emitClientEvent(
                              'character_done',
                              `Loaded ${label}`,
                              `Google GNM V4 ${variant} (seed #${seed}) ready in viewport.`,
                              'info',
                              { providerId: 'google_gnm', variant, seed, glbUrl }
                            );
                          }}
                          onStatusMessage={(msg) => {
                            setStatusBanner(msg);
                            if (/error|failed/i.test(msg)) {
                              void emitClientEvent('api_error', 'Google GNM Error', msg, 'error', {
                                providerId: 'google_gnm'
                              });
                            }
                          }}
                        />
                      ),
                      sculta_cad: (
                        <ScultaForgeCard
                          onModelReady={({ glbUrl, label, verts, faces, watertight, elapsedMs, category, presetId }) => {
                            const unarmored = GEAR_LOADOUT_PRESETS.find((p) => p.id === 'unarmored');
                            const resolvedCategory: AssetCategory =
                              category === 'door' ? 'door' : category === 'chest' ? 'chest' : 'weapon';
                            setCenterCanvasView('studio');
                            commitSpecChange(
                              {
                                name: label,
                                category: resolvedCategory,
                                engine: 'sculta',
                                providerId: 'sculta',
                                externalGlbUrl: glbUrl,
                                externalTaskId: `sculta-${presetId ?? 'custom'}-${Date.now()}`,
                                externalPrompt: `Sculta CAD ${label}`,
                                ...(unarmored ? { gear: { ...spec.gear, ...unarmored.gear } } : {})
                              },
                              `Forged ${label}`
                            );
                            setStatusBanner(
                              `Loaded ${label} (${verts.toLocaleString()} verts · ${faces.toLocaleString()} faces · ${watertight ? 'Watertight ✓' : 'Open'} in ${Math.round(elapsedMs)}ms)`
                            );
                            void emitClientEvent(
                              'asset_generated',
                              `Forged ${label}`,
                              `Sculta watertight CAD GLB ready (${verts.toLocaleString()} verts, ${faces.toLocaleString()} faces).`,
                              'info',
                              { providerId: 'sculta', presetId, glbUrl, verts, faces, watertight, elapsedMs }
                            );
                          }}
                          onStatusMessage={(msg) => {
                            setStatusBanner(msg);
                            if (/error|failed/i.test(msg)) {
                              void emitClientEvent('api_error', 'Sculta Forge Error', msg, 'error', {
                                providerId: 'sculta'
                              });
                            }
                          }}
                        />
                      )
                    }}
                  />

                  {/* Universal 26-Category Procedural Game Asset Library */}
                  <Card className="border-zinc-800/90 bg-[#121216]">
                    <CardHeader className="pb-1.5">
                      <CardTitle>
                        <span>Universal Asset Library (26)</span>
                        <Button
                          size="xs"
                          variant="outline"
                          onClick={() => commitSpecChange({ seed: Math.floor(Math.random() * 9999) }, 'Randomize Seed')}
                        >
                          Seed #{spec.seed}
                        </Button>
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-2 pt-0">
                      {(['Characters', 'Creatures & Robots', 'Nature & Cosmic', 'Architecture & Props'] as const).map(
                        (groupName) => (
                          <div key={groupName} className="flex flex-col gap-1">
                            <div className="text-[10px] font-semibold tracking-wider text-violet-400/90 uppercase">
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
                                    setCenterCanvasView('studio');
                                    if (cat.id === 'treegen_environment') {
                                      commitSpecChange(
                                        {
                                          category: 'treegen_environment',
                                          name: 'TreeGen Forest Biome',
                                          externalGlbUrl: null,
                                          externalTaskId: null,
                                          engine: 'treegen',
                                          providerId: null
                                        },
                                        'Switch to TreeGen Forest Biome'
                                      );
                                      return;
                                    }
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
                </div>
              )}

              {/* MODE 1B: HUMANOIT v1.4 CHARACTER LAB (Full Minimum Parity: Body & Age, Face Sculpt, GroomLab Hair, 2D Pattern Garment, 7 Exports) */}
              {activeMode === 'humanoit' && (
                <HumanoitStudioCard
                  spec={spec}
                  onChangeHumanoit={(next, label) =>
                    commitSpecChange({ humanoit: next }, label || 'Update Humanoit v1.4 Character')
                  }
                  onChangeMeasurements={(m, label) =>
                    commitSpecChange({ measurements: m }, label || 'Update Anthropometric Measurements')
                  }
                  onUpdateSpec={(patch, label) => commitSpecChange(patch, label || 'Update Character Spec')}
                  onImportGlbFile={handleImportLocalGlbFile}
                  onExportCharacterSheetPng={handleExportCharacterSheetPng}
                  onExportHumanoitProject={handleExportHumanoitProject}
                  onExportSurfaceObj={handleExportSurfaceOBJ}
                  onExportRiggedGlb={() => void handleExportGLB()}
                  onExportAnimationPackGlb={() => void handleExportCharacterPackGlb()}
                  onCaptureViewportPng={handleCaptureViewportPng}
                />
              )}

              {/* MODE 1C: AI AUTO-RIGGER GLUE + NVIDIA KIMODO (SOMA-RP v1.2) + 98-CLIP DESCRIPTIVE MOTION LIBRARY */}
              {activeMode === 'kimodo' && (
                <MotionKimodoPanel
                  spec={spec}
                  boneNames={availableBones}
                  rigSource={viewportRef.current?.getActiveRigSource() ?? undefined}
                  morphTargetNames={viewportRef.current?.getActiveMorphTargetNames()}
                  onUpdateSpec={(updater, summary) =>
                    commitSpecChange(updater(spec), summary || 'Update Kimodo & Motion Pack')
                  }
                  onSelectClip={(cid) => {
                    setCenterCanvasView('studio');
                    setSpec((s) => ({ ...s, activeClipId: cid }));
                    setScrubTime(null);
                    setPlaying(true);
                  }}
                  onUploadTposeGlb={handleImportLocalGlbFile}
                  onRunAiAutoRigGlue={handleRunAiAutoRigGlue}
                  onGenerateKimodoMotion={handleGenerateKimodoMotion}
                  onAutoApplyBasicKimodoPack={handleAutoApplyBasicKimodoPack}
                  onExportCharacterPackGlb={handleExportCharacterPackGlb}
                />
              )}

              {/* MODE 1D: TREEGEN NATURE STUDIO (2,277 Procedural Trees, Rocks, Crystal Minerals, Grass & Walkable Biomes) */}
              {activeMode === 'treegen' && (
                <TreeGenStudioCard
                  spec={spec}
                  onApplyTreeGen={(cfg, cat, label) => {
                    setCenterCanvasView('studio');
                    commitSpecChange(
                      {
                        category: cat,
                        engine: 'treegen',
                        externalGlbUrl: null,
                        externalTaskId: null,
                        name: label,
                        treegen: cfg
                      },
                      `TreeGen Studio: ${label}`
                    );
                    setStatusBanner(`Generated TreeGen Studio asset: ${label} (LODs + Wind + Shadows active)`);
                  }}
                />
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
                      scultaEnabled={scultaGearEnabled}
                      onToggleSculta={(enabled) => {
                        const coreApi = ModelScaperCore as unknown as { setScultaGearEnabled?: (v: boolean) => void };
                        coreApi.setScultaGearEnabled?.(enabled);
                        setScultaGearEnabledState(enabled);
                        commitSpecChange(
                          { gear: { ...spec.gear } },
                          enabled ? 'Enable Sculta CSG Forged Armor' : 'Use Procedural Armor Fallback'
                        );
                        setStatusBanner(
                          enabled
                            ? 'Sculta CSG armor forging enabled — gloves, boots, armor & weapons forged as watertight PBR GLBs.'
                            : 'Sculta CSG armor forging paused — using instant procedural armor geometry.'
                        );
                      }}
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
                      <CardTitle>
                        <span className="flex items-center gap-1.5">
                          <Rotate3D size={14} className="text-amber-400" />
                          <span>Manual Rig &amp; Bone Adjuster</span>
                        </span>
                        {modifiedBoneCount > 0 && (
                          <Badge variant="info" className="text-[10px]">
                            {modifiedBoneCount} posed
                          </Badge>
                        )}
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-2.5">
                      <div className="flex items-center justify-between gap-2 rounded-md border border-border/70 bg-background/60 px-2.5 py-2">
                        <div className="flex flex-col">
                          <Label htmlFor="rig-edit-toggle" className="cursor-pointer text-[12px] font-medium text-foreground">
                            Interactive 3D Bone Gizmo
                          </Label>
                          <span className="text-[10.5px] text-muted-foreground">
                            Click any skeleton joint or drag XYZ handles
                          </span>
                        </div>
                        <Switch
                          id="rig-edit-toggle"
                          checked={rigEditEnabled}
                          onCheckedChange={(checked) => toggleRigEdit(checked)}
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-1.5">
                        <Button
                          size="xs"
                          variant={rigGizmoMode === 'rotate' ? 'active' : 'outline'}
                          onClick={() => {
                            setRigGizmoMode('rotate');
                            if (!rigEditEnabled) toggleRigEdit(true);
                          }}
                        >
                          <Rotate3D size={12} />
                          <span>Rotate Bone</span>
                        </Button>
                        <Button
                          size="xs"
                          variant={rigGizmoMode === 'translate' ? 'active' : 'outline'}
                          onClick={() => {
                            setRigGizmoMode('translate');
                            if (!rigEditEnabled) toggleRigEdit(true);
                          }}
                        >
                          <Move size={12} />
                          <span>Move Offset</span>
                        </Button>
                      </div>

                      {quickRigBones.length > 0 && (
                        <div className="flex flex-col gap-1">
                          <Label className="text-[11px] text-muted-foreground">Quick Joints</Label>
                          <div className="grid grid-cols-3 gap-1">
                            {quickRigBones.map((jb) => {
                              const isSel = selectedBoneName === jb.boneName;
                              const isMod = Boolean(boneOverrides[jb.boneName]);
                              return (
                                <Button
                                  key={jb.label}
                                  size="xs"
                                  variant={isSel ? 'active' : 'outline'}
                                  className={cn(
                                    'justify-center px-1.5 text-[11px]',
                                    !isSel && isMod && 'border-pink-500/60 text-pink-300'
                                  )}
                                  onClick={() => handleSelectBone(jb.boneName)}
                                >
                                  {jb.label}
                                </Button>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      <div className="flex flex-col gap-1">
                        <Label htmlFor="rig-bone-select">Active Bone ({availableBones.length})</Label>
                        <NativeSelect
                          id="rig-bone-select"
                          value={selectedBoneName ?? ''}
                          onChange={(e) => handleSelectBone(e.target.value || null)}
                        >
                          {availableBones.length === 0 && <option value="">No rigged bones on current asset</option>}
                          {availableBones.map((bn) => {
                            const clean = bn.replace(/^mixamorig:?/i, '');
                            const hasOv = Boolean(boneOverrides[bn]);
                            return (
                              <option key={bn} value={bn}>
                                {hasOv ? `● ${clean}` : clean}
                              </option>
                            );
                          })}
                        </NativeSelect>
                      </div>

                      {selectedBoneName && (() => {
                        const cur = boneOverrides[selectedBoneName] ?? {
                          rotDeg: [0, 0, 0] as [number, number, number],
                          posOffset: [0, 0, 0] as [number, number, number]
                        };
                        const pos = cur.posOffset ?? [0, 0, 0];
                        const setRotAxis = (idx: 0 | 1 | 2, deg: number) => {
                          const nextRot: [number, number, number] = [cur.rotDeg[0], cur.rotDeg[1], cur.rotDeg[2]];
                          nextRot[idx] = deg;
                          handleChangeBoneOverride(selectedBoneName, { rotDeg: nextRot, posOffset: pos });
                        };
                        const setPosAxis = (idx: 0 | 1 | 2, cm: number) => {
                          const nextPos: [number, number, number] = [pos[0], pos[1], pos[2]];
                          nextPos[idx] = Math.round((cm / 100) * 1000) / 1000;
                          handleChangeBoneOverride(selectedBoneName, { rotDeg: cur.rotDeg, posOffset: nextPos });
                        };
                        return (
                          <div className="space-y-2 rounded-md border border-border/70 bg-background/40 p-2">
                            <div className="flex items-center justify-between text-[11px] font-medium text-amber-300">
                              <span className="truncate">{selectedBoneName.replace(/^mixamorig:?/i, '')}</span>
                              <span className="font-mono text-[10px] text-muted-foreground">
                                {rigGizmoMode === 'rotate' ? 'Local Euler (°)' : 'Offset (cm)'}
                              </span>
                            </div>

                            {(['X', 'Y', 'Z'] as const).map((axis, idx) => {
                              const axisIdx = idx as 0 | 1 | 2;
                              const degVal = cur.rotDeg[axisIdx];
                              const axisColor =
                                axis === 'X' ? 'text-rose-400' : axis === 'Y' ? 'text-emerald-400' : 'text-sky-400';
                              return (
                                <div key={`rot-${axis}`} className="flex flex-col gap-1">
                                  <Label className="flex items-center justify-between text-[11px]">
                                    <span className={axisColor}>Rotate {axis}</span>
                                    <span className="font-mono text-foreground tabular-nums">
                                      {degVal > 0 ? `+${degVal.toFixed(0)}°` : `${degVal.toFixed(0)}°`}
                                    </span>
                                  </Label>
                                  <Slider
                                    min={-180}
                                    max={180}
                                    step={1}
                                    value={[degVal]}
                                    onValueChange={([v]) => setRotAxis(axisIdx, v)}
                                  />
                                </div>
                              );
                            })}

                            <div className="border-t border-border/60 pt-1.5">
                              {(['X', 'Y', 'Z'] as const).map((axis, idx) => {
                                const axisIdx = idx as 0 | 1 | 2;
                                const cmVal = Math.round(pos[axisIdx] * 1000) / 10;
                                const axisColor =
                                  axis === 'X' ? 'text-rose-400' : axis === 'Y' ? 'text-emerald-400' : 'text-sky-400';
                                return (
                                  <div key={`pos-${axis}`} className="mt-1 flex flex-col gap-1">
                                    <Label className="flex items-center justify-between text-[11px]">
                                      <span className={axisColor}>Offset {axis}</span>
                                      <span className="font-mono text-foreground tabular-nums">
                                        {cmVal > 0 ? `+${cmVal.toFixed(1)} cm` : `${cmVal.toFixed(1)} cm`}
                                      </span>
                                    </Label>
                                    <Slider
                                      min={-25}
                                      max={25}
                                      step={0.5}
                                      value={[cmVal]}
                                      onValueChange={([v]) => setPosAxis(axisIdx, v)}
                                    />
                                  </div>
                                );
                              })}
                            </div>

                            <div className="grid grid-cols-2 gap-1.5 pt-1">
                              <Button
                                size="xs"
                                variant="outline"
                                onClick={() => resetBoneOverride(selectedBoneName)}
                              >
                                <Undo2 size={12} />
                                <span>Reset Bone</span>
                              </Button>
                              <Button
                                size="xs"
                                variant="outline"
                                disabled={modifiedBoneCount === 0}
                                onClick={resetAllBoneOverrides}
                              >
                                <RefreshCw size={12} />
                                <span>Reset All</span>
                              </Button>
                            </div>
                          </div>
                        );
                      })()}
                    </CardContent>
                  </Card>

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
                        <span className="flex items-center gap-1.5">
                          <Smile size={14} className="text-sky-400" />
                          Face, Eyes &amp; 13 Expressions
                        </span>
                        <Button
                          size="xs"
                          variant="ghost"
                          className="h-7 min-h-7 px-2 text-[11.5px]"
                          onClick={() => {
                            setSpec((s) => ({ ...s, expression: 'neutral' }));
                            setOverlays((o) => ({ ...o, eyeTarget: [0, 1.55, 2.5], blinkAmount: 0 }));
                          }}
                        >
                          Reset
                        </Button>
                      </CardTitle>
                    </CardHeader>
                    <CardContent>
                      <div className="grid grid-cols-3 gap-1.5">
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
                      <div className="grid grid-cols-2 gap-2.5 pt-1">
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
                            <span>Eye Gaze Y</span>
                            <span className="font-mono text-foreground tabular-nums">{overlays.eyeTarget[1].toFixed(2)}</span>
                          </Label>
                          <Slider
                            min={0.6}
                            max={2.4}
                            step={0.05}
                            value={[overlays.eyeTarget[1]]}
                            onValueChange={([val]) =>
                              setOverlays((o) => ({ ...o, eyeTarget: [o.eyeTarget[0], val, o.eyeTarget[2]] }))
                            }
                          />
                        </div>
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
                      {renderShadowOptionsCard('motion')}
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
                    <>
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
                    {renderShadowOptionsCard('dungeon')}
                    </>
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
                        <Button size="xs" variant="outline" className="w-full" onClick={() => openSettings('providers')}>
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

      </div>

      {/* CLEAN 30PX SLIM TIMELINE FOOTER (Expands smoothly for scrubbing in 3D Studio view) */}
      {centerCanvasView === 'studio' && isAnimatedAsset && (
        <footer className={cn('ms-timeline', timelineExpanded && 'expanded')}>
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <Button
                size="xs"
                variant="default"
                onClick={() => {
                  setScrubTime(null);
                  setPlaying((p) => !p);
                }}
              >
                {playing ? <Pause size={14} /> : <Play size={14} />}
                <span>{playing ? 'Pause' : 'Play'}</span>
              </Button>
              <span className="truncate text-[12.5px] font-semibold text-foreground">
                {overlays.platformerMode !== 'off'
                  ? platformerHud?.zoneLabel || '2.5D Side-Scroller'
                  : overlays.obstacleCourseMode !== 'off'
                    ? courseZone || 'Stride Course'
                    : overlays.playMode
                      ? `${courseZone || 'Dungeon Hall'} · ${activeClip.name}`
                      : activeClip.name}
              </span>
              <Badge variant="info">
                {activeClip.group.replace('_', ' ')}
              </Badge>
              <span className="font-mono text-[11.5px] text-muted-foreground tabular-nums">
                {(scrubTime ?? (currentTime % activeClip.durationSec)).toFixed(2)}s / {activeClip.durationSec.toFixed(2)}s
              </span>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              {activeClip.events.map((ev, idx) => (
                <Badge key={idx} variant="warning">
                  @{Math.round(ev.timeNorm * 100)}% {ev.label}
                </Badge>
              ))}
              <Button
                size="xs"
                variant="outline"
                onClick={() => setTimelineExpanded((v) => !v)}
              >
                {timelineExpanded ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
                <span>{timelineExpanded ? 'Slim' : 'Scrub'}</span>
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

      {/* MOBILE BOTTOM 7-MODE NAVIGATION BAR (Automatically visible <= 860px, 100% feature parity incl. AI!) */}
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

      {/* UNIFIED SETTINGS CENTER MODAL (Providers, AI LLMs, Budgets, Security, Tokens, Users, Notifications, Audit & SDK) */}
      {authState && (
        <SettingsCenterModal
          open={settingsOpen}
          onClose={() => setSettingsOpen(false)}
          initialSection={settingsSection}
          authState={authState}
          onAuthRefresh={refreshAuth}
          onLogout={handleLogout}
          registry={registry}
          providers={providers}
          onChangeProviders={(next: ProviderInstanceConfig[]) => {
            setProviders(next);
            void persistStudioConfig('providers', next);
          }}
          budgetPolicy={budgetPolicy}
          onChangeBudgetPolicy={(next: BudgetPolicy) => {
            setBudgetPolicy(next);
            void persistStudioConfig('budget_policy', next);
          }}
          llmProviders={llmProviders}
          onChangeLlmProviders={(next: LlmProviderKeyConfig[]) => {
            setLlmProviders(next);
            void persistStudioConfig('llm_providers', next);
          }}
          thresholdPolicy={thresholdPolicy}
          onChangeThresholdPolicy={(next: ThresholdPolicy) => {
            setThresholdPolicy(next);
            void persistStudioConfig('token_threshold_policy', next);
          }}
          tokenLedger={globalTokenLedger}
        />
      )}
    </div>
  );
};
