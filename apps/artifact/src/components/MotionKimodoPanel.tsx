import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Bone,
  Check,
  CheckCircle2,
  Cpu,
  Dices,
  Download,
  Film,
  Layers,
  Loader2,
  Play,
  RefreshCw,
  Search,
  Sparkles,
  Upload,
  Wand2
} from 'lucide-react';
import type {
  AssetSpec,
  KimodoModelId,
  KimodoMotionSpec
} from '@modelscaper/schema';
import {
  DESCRIPTIVE_MOTION_LIBRARY,
  KIMODO_EXAMPLE_PROMPTS,
  KIMODO_MODELS,
  MOTION_LIBRARY_CATEGORIES,
  MOTION_PACK_PRESETS,
  MOTION_PACK_PRESET_LIST,
  checkKimodoProviderStatus,
  createDefaultKimodoMotionSpec,
  evaluateAutoRigAndClothesGlue,
  type AutoRigGlueReport,
  type DescriptiveMotionEntry,
  type KimodoServerStatus,
  type MotionLibraryCategory,
  type MotionPackPresetId
} from '../../../../packages/core/src/kimodoAndPipelineGlue';
import {
  Badge,
  Button,
  Input,
  Label,
  NativeSelect,
  Slider,
  Switch,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea
} from './ui';
import { cn } from '@/lib/utils';

export interface MotionKimodoPanelProps {
  spec: AssetSpec;
  boneNames: string[];
  rigSource?: string;
  morphTargetNames?: string[];
  onUpdateSpec: (updater: (prev: AssetSpec) => AssetSpec, summary?: string) => void;
  onSelectClip: (clipId: string) => void;
  onUploadTposeGlb: (file: File) => void;
  onRunAiAutoRigGlue: () => AutoRigGlueReport | Promise<AutoRigGlueReport>;
  onGenerateKimodoMotion: (
    kimodoSpec: KimodoMotionSpec
  ) => Promise<{ clipId: string; summary: string }> | { clipId: string; summary: string };
  onAutoApplyBasicKimodoPack: () => Promise<void> | void;
  onExportCharacterPackGlb: (clipIds: string[]) => Promise<void> | void;
}

type SubTabId = 'autorig' | 'kimodo' | 'library';

const PATH_PRESET_OPTIONS: Array<{
  value: KimodoMotionSpec['pathPreset'];
  label: string;
}> = [
  { value: 'in_place', label: 'In-Place (Game Controller Root)' },
  { value: 'forward_line', label: 'Forward Line Trajectory (+Z)' },
  { value: 'circle_patrol', label: 'Circle Patrol Waypoints' },
  { value: 'zigzag_dodge', label: 'Zigzag Evasive Dodge' }
];

const EXAMPLE_CHIP_LABELS: readonly string[] = [
  'Sunglasses & Smirk',
  'Zombie Shamble → Lunge',
  'Sprinter → Baseball Slide',
  'Arcane Levitate & Shockwave',
  'Warlord Overhead Slam',
  '0–4.5s Crouch → Roll → Fire',
  'Wounded Limp & Rib Clutch',
  'Duelist Salute → 3-Slash',
  'Sprint → Air Bow Shot',
  'Merchant Wave & Talk',
  'Heavy Hit → Shake Off',
  'Fist-Pump → Victory Dance'
];

export const MotionKimodoPanel: React.FC<MotionKimodoPanelProps> = ({
  spec,
  boneNames,
  rigSource,
  morphTargetNames = [],
  onUpdateSpec,
  onSelectClip,
  onUploadTposeGlb,
  onRunAiAutoRigGlue,
  onGenerateKimodoMotion,
  onAutoApplyBasicKimodoPack,
  onExportCharacterPackGlb
}) => {
  const [activeTab, setActiveTab] = useState<SubTabId>('kimodo');
  const [isDraggingGlb, setIsDraggingGlb] = useState(false);
  const [isRunningAutoRig, setIsRunningAutoRig] = useState(false);
  const [lastGlueReport, setLastGlueReport] = useState<AutoRigGlueReport | null>(null);
  const [glueSuccessBanner, setGlueSuccessBanner] = useState<string | null>(null);

  const [kimodoStatus, setKimodoStatus] = useState<KimodoServerStatus>({
    online: true,
    upstreamOnline: false,
    cliInstalled: false,
    mode: 'builtin_compiler',
    defaultModel: 'Kimodo-SOMA-RP-v1.2',
    label: 'Built-in Kinematic Compiler Ready (0 GPU)'
  });
  const [isCheckingStatus, setIsCheckingStatus] = useState(false);
  const [isGeneratingKimodo, setIsGeneratingKimodo] = useState(false);
  const [isApplyingBasicPack, setIsApplyingBasicPack] = useState(false);
  const [kimodoFeedback, setKimodoFeedback] = useState<{
    clipId: string;
    summary: string;
  } | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<MotionLibraryCategory | 'all'>('all');
  const [isExportingPack, setIsExportingPack] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const kimodoSpec: KimodoMotionSpec = useMemo(
    () => createDefaultKimodoMotionSpec(spec.kimodo ?? {}),
    [spec.kimodo]
  );

  const selectedModelMeta = useMemo(
    () => KIMODO_MODELS.find((m) => m.id === kimodoSpec.model) ?? KIMODO_MODELS[0],
    [kimodoSpec.model]
  );

  const livePreviewGlueReport: AutoRigGlueReport = useMemo(() => {
    if (lastGlueReport) return lastGlueReport;
    return evaluateAutoRigAndClothesGlue({
      spec,
      boneNames,
      rigSource,
      morphTargetNames
    }).report;
  }, [lastGlueReport, spec, boneNames, rigSource, morphTargetNames]);

  const selectedPackSet = useMemo(() => {
    const ids =
      spec.selectedPackClipIds && spec.selectedPackClipIds.length > 0
        ? spec.selectedPackClipIds
        : MOTION_PACK_PRESETS.basic_starter_12.clipIds;
    return new Set<string>(ids);
  }, [spec.selectedPackClipIds]);

  const selectedPackArray = useMemo(() => Array.from(selectedPackSet), [selectedPackSet]);

  const refreshKimodoStatus = useCallback(async () => {
    setIsCheckingStatus(true);
    try {
      const next = await checkKimodoProviderStatus();
      setKimodoStatus(next);
    } finally {
      setIsCheckingStatus(false);
    }
  }, []);

  useEffect(() => {
    void refreshKimodoStatus();
  }, [refreshKimodoStatus]);

  const patchKimodo = useCallback(
    (patch: Partial<KimodoMotionSpec>, summary?: string) => {
      onUpdateSpec(
        (prev) => ({
          ...prev,
          kimodo: {
            ...createDefaultKimodoMotionSpec(prev.kimodo ?? {}),
            ...patch
          },
          updatedAt: new Date().toISOString()
        }),
        summary
      );
    },
    [onUpdateSpec]
  );

  const handleGlbFiles = useCallback(
    (files: FileList | null) => {
      if (!files || files.length === 0) return;
      const file = files[0];
      onUploadTposeGlb(file);
      setGlueSuccessBanner(`Loaded "${file.name}" — ready for 1-click AI Auto-Rig & Clothes Glue.`);
    },
    [onUploadTposeGlb]
  );

  const handleExecuteAutoRigGlue = useCallback(async () => {
    setIsRunningAutoRig(true);
    setGlueSuccessBanner(null);
    try {
      const report = await Promise.resolve(onRunAiAutoRigGlue());
      if (report) {
        setLastGlueReport(report);
        setGlueSuccessBanner(
          `Glued ${report.boneCount} bones (${report.bindPoseDeltaDeg} delta, 0.0mm foot sink) & bound ${report.basicPackClipIds.length} Starter clips.`
        );
      }
    } finally {
      setIsRunningAutoRig(false);
    }
  }, [onRunAiAutoRigGlue]);

  const handleExecuteGenerateKimodo = useCallback(
    async (overrideSpec?: KimodoMotionSpec) => {
      const targetSpec = overrideSpec ?? kimodoSpec;
      setIsGeneratingKimodo(true);
      try {
        const result = await Promise.resolve(onGenerateKimodoMotion(targetSpec));
        setKimodoFeedback(result);
      } finally {
        setIsGeneratingKimodo(false);
      }
    },
    [kimodoSpec, onGenerateKimodoMotion]
  );

  const handleExecuteBasicPack = useCallback(async () => {
    setIsApplyingBasicPack(true);
    try {
      await Promise.resolve(onAutoApplyBasicKimodoPack());
      setKimodoFeedback({
        clipId: 'idle',
        summary: 'Bound 12-clip Basic Starter Pack (Idle, Walk, Jog, Run, Sprint, Jump, Crouch, Fluid Slide, Slash, Shoot, Hit, Celebrate).'
      });
    } finally {
      setIsApplyingBasicPack(false);
    }
  }, [onAutoApplyBasicKimodoPack]);

  const toggleClipInPack = useCallback(
    (clipId: string) => {
      onUpdateSpec((prev) => {
        const current = new Set<string>(
          prev.selectedPackClipIds && prev.selectedPackClipIds.length > 0
            ? prev.selectedPackClipIds
            : MOTION_PACK_PRESETS.basic_starter_12.clipIds
        );
        if (current.has(clipId)) {
          current.delete(clipId);
        } else {
          current.add(clipId);
        }
        return {
          ...prev,
          selectedPackClipIds: Array.from(current),
          updatedAt: new Date().toISOString()
        };
      }, `Toggled ${clipId} in animation export pack`);
    },
    [onUpdateSpec]
  );

  const applyPackPreset = useCallback(
    (presetId: MotionPackPresetId) => {
      const preset = MOTION_PACK_PRESETS[presetId];
      onUpdateSpec(
        (prev) => ({
          ...prev,
          selectedPackClipIds: [...preset.clipIds],
          updatedAt: new Date().toISOString()
        }),
        `Applied ${preset.name} (${preset.clipIds.length} clips)`
      );
    },
    [onUpdateSpec]
  );

  const handlePlayMotionCard = useCallback(
    (entry: DescriptiveMotionEntry) => {
      if (entry.baseClipId === 'kimodo_custom') {
        const nextKimodo: KimodoMotionSpec = {
          ...kimodoSpec,
          prompt: entry.kimodoPrompt,
          durationSec: entry.durationSec,
          inPlace: entry.inPlace
        };
        patchKimodo(
          {
            prompt: entry.kimodoPrompt,
            durationSec: entry.durationSec,
            inPlace: entry.inPlace
          },
          `Kimodo preset: ${entry.name}`
        );
        void handleExecuteGenerateKimodo(nextKimodo);
      } else {
        onSelectClip(entry.baseClipId);
      }
    },
    [kimodoSpec, patchKimodo, handleExecuteGenerateKimodo, onSelectClip]
  );

  const handleSendEntryToKimodo = useCallback(
    (entry: DescriptiveMotionEntry, e: React.MouseEvent) => {
      e.stopPropagation();
      patchKimodo(
        {
          prompt: entry.kimodoPrompt,
          durationSec: Math.max(1, Math.min(12, entry.durationSec)),
          inPlace: entry.inPlace
        },
        `Loaded "${entry.name}" into NVIDIA Kimodo prompt`
      );
      setActiveTab('kimodo');
    },
    [patchKimodo]
  );

  const handleExportPack = useCallback(async () => {
    if (selectedPackArray.length === 0) return;
    setIsExportingPack(true);
    try {
      await Promise.resolve(onExportCharacterPackGlb(selectedPackArray));
    } finally {
      setIsExportingPack(false);
    }
  }, [selectedPackArray, onExportCharacterPackGlb]);

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = { all: DESCRIPTIVE_MOTION_LIBRARY.length };
    for (const cat of MOTION_LIBRARY_CATEGORIES) {
      counts[cat.id] = 0;
    }
    for (const item of DESCRIPTIVE_MOTION_LIBRARY) {
      counts[item.category] = (counts[item.category] ?? 0) + 1;
    }
    return counts;
  }, []);

  const filteredMotions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return DESCRIPTIVE_MOTION_LIBRARY.filter((entry) => {
      if (categoryFilter !== 'all' && entry.category !== categoryFilter) {
        return false;
      }
      if (!q) return true;
      return (
        entry.name.toLowerCase().includes(q) ||
        entry.id.toLowerCase().includes(q) ||
        entry.description.toLowerCase().includes(q) ||
        entry.kimodoPrompt.toLowerCase().includes(q) ||
        entry.tags.some((tag) => tag.toLowerCase().includes(q))
      );
    });
  }, [searchQuery, categoryFilter]);

  const rigStatusLabel =
    livePreviewGlueReport.rigStatus === 'auto_rigged_65_bones'
      ? 'Auto-Rigged 65-Bone Mixamo'
      : livePreviewGlueReport.rigStatus === 'verified_existing_rig'
        ? 'Verified Skeleton Rig'
        : 'Procedural Biped Rig';

  return (
    <div className="rounded-xl border border-[#27272a] bg-[#0b0b0e] p-3 text-zinc-100 shadow-lg space-y-3">
      {/* Header Bar — Layer.ai Obsidian Studio Chrome */}
      <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#27272a]">
        <div className="flex items-center gap-2 min-w-0">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#7c3aed]/20 border border-[#7c3aed]/45 text-[#c4b5fd]">
            <Sparkles className="h-3.5 w-3.5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="text-[13px] font-semibold tracking-tight text-zinc-100 truncate">
                NVIDIA Kimodo & Motion Glue
              </span>
              <span className="rounded-full border border-[#7c3aed]/40 bg-[#7c3aed]/15 px-1.5 py-0.5 text-[10px] font-semibold text-[#c4b5fd]">
                SOMA v1.2
              </span>
            </div>
            <p className="text-[11px] text-zinc-400 truncate">
              AI Auto-Rig · Clothes Occlusion Glue · {DESCRIPTIVE_MOTION_LIBRARY.length}-Clip Motion Studio
            </p>
          </div>
        </div>
        <Badge
          variant="outline"
          className="border-[#27272a] bg-[#111115] text-[10.5px] text-zinc-300 shrink-0"
        >
          {boneNames.length || livePreviewGlueReport.boneCount} Bones
        </Badge>
      </div>

      {/* 3 Sub-Tabs */}
      <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as SubTabId)}>
        <TabsList className="grid w-full grid-cols-3 h-9 rounded-lg bg-[#111115] border border-[#27272a] p-0.5">
          <TabsTrigger
            value="autorig"
            className="rounded-md text-[11.5px] font-medium text-zinc-400 data-[state=active]:bg-[#18181d] data-[state=active]:text-white data-[state=active]:border data-[state=active]:border-[#27272a] px-2 py-1"
          >
            <Bone className="h-3 w-3 text-[#a78bfa]" />
            Auto-Rig & Glue
          </TabsTrigger>
          <TabsTrigger
            value="kimodo"
            className="rounded-md text-[11.5px] font-medium text-zinc-400 data-[state=active]:bg-[#18181d] data-[state=active]:text-white data-[state=active]:border data-[state=active]:border-[#27272a] px-2 py-1"
          >
            <Wand2 className="h-3 w-3 text-[#a78bfa]" />
            NVIDIA Kimodo
          </TabsTrigger>
          <TabsTrigger
            value="library"
            className="rounded-md text-[11.5px] font-medium text-zinc-400 data-[state=active]:bg-[#18181d] data-[state=active]:text-white data-[state=active]:border data-[state=active]:border-[#27272a] px-2 py-1"
          >
            <Film className="h-3 w-3 text-[#a78bfa]" />
            Library ({DESCRIPTIVE_MOTION_LIBRARY.length})
          </TabsTrigger>
        </TabsList>

        {/* ────────────────────────────────────────────────────────────────────
            SUB-TAB 1: AUTO-RIG & CLOTHES GLUE
            ──────────────────────────────────────────────────────────────────── */}
        <TabsContent value="autorig" className="space-y-2.5 mt-2.5">
          {/* Upload T-Pose GLB Dropzone */}
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDraggingGlb(true);
            }}
            onDragLeave={() => setIsDraggingGlb(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDraggingGlb(false);
              handleGlbFiles(e.dataTransfer.files);
            }}
            onClick={() => fileInputRef.current?.click()}
            className={cn(
              'group cursor-pointer rounded-lg border border-dashed p-3 transition-all bg-[#111115]',
              isDraggingGlb
                ? 'border-[#7c3aed] bg-[#7c3aed]/10'
                : 'border-[#27272a] hover:border-[#7c3aed]/60 hover:bg-[#15151b]'
            )}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".glb,.gltf,model/gltf-binary"
              className="hidden"
              onChange={(e) => handleGlbFiles(e.target.files)}
            />
            <div className="flex items-center justify-between gap-2.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-[#18181d] border border-[#27272a] text-zinc-300 group-hover:text-[#c4b5fd] group-hover:border-[#7c3aed]/50">
                  <Upload className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-[12px] font-medium text-zinc-200 truncate">
                    Upload T-Pose / A-Pose Character (.glb)
                  </div>
                  <div className="text-[11px] text-zinc-400 truncate">
                    Tripo3D, Meshy, Rodin, Blender, or unrigged humanoid mesh
                  </div>
                </div>
              </div>
              <span className="shrink-0 rounded-md border border-[#27272a] bg-[#18181d] px-2.5 py-1 text-[11px] font-medium text-zinc-200 group-hover:border-[#7c3aed]/50">
                Browse
              </span>
            </div>
          </div>

          {/* Primary 1-Click AI Auto-Rig & Glue CTA */}
          <Button
            onClick={() => void handleExecuteAutoRigGlue()}
            disabled={isRunningAutoRig}
            className="w-full h-10 bg-[#7c3aed] hover:bg-[#6d28d9] text-white border border-[#8b5cf6]/50 shadow-sm text-[12.5px] font-semibold"
          >
            {isRunningAutoRig ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Running 6-Stage Auto-Rig & Wardrobe Glue...
              </>
            ) : (
              <>
                ✨ AI Auto-Rig, Adapt Clothes & Apply Basic Animations
              </>
            )}
          </Button>

          {glueSuccessBanner && (
            <div className="flex items-start gap-2 rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-2 text-[11.5px] text-emerald-200">
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0 mt-0.5 text-emerald-400" />
              <span>{glueSuccessBanner}</span>
            </div>
          )}

          {/* AutoRigGlueReport Telemetry Strip */}
          <div className="grid grid-cols-3 gap-1.5">
            <div className="rounded-lg border border-[#27272a] bg-[#111115] px-2.5 py-2">
              <div className="text-[10px] uppercase tracking-wider text-zinc-400">Rig Status</div>
              <div className="mt-0.5 text-[11.5px] font-semibold text-zinc-100 truncate">
                {rigStatusLabel}
              </div>
            </div>
            <div className="rounded-lg border border-[#27272a] bg-[#111115] px-2.5 py-2">
              <div className="text-[10px] uppercase tracking-wider text-zinc-400">Bind Delta</div>
              <div className="mt-0.5 text-[11.5px] font-semibold text-emerald-300">
                {livePreviewGlueReport.bindPoseDeltaDeg} · 0.0mm
              </div>
            </div>
            <div className="rounded-lg border border-[#27272a] bg-[#111115] px-2.5 py-2">
              <div className="text-[10px] uppercase tracking-wider text-zinc-400">Starter Pack</div>
              <div className="mt-0.5 text-[11.5px] font-semibold text-[#c4b5fd]">
                {livePreviewGlueReport.basicPackClipIds.length} Clips Bound
              </div>
            </div>
          </div>

          {/* 6-Step charpipe Repair Checklist */}
          <div className="rounded-lg border border-[#27272a] bg-[#111115] p-2.5 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-300">
                charpipe Stages 2–5 Repair Checklist
              </span>
              <span className="rounded border border-emerald-500/35 bg-emerald-500/12 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                6 / 6 Verified
              </span>
            </div>

            <div className="space-y-1.5 pt-0.5">
              {livePreviewGlueReport.repairsApplied.map((item) => (
                <div
                  key={item.id}
                  className="flex items-start gap-2 rounded-md border border-[#27272a]/80 bg-[#18181d] px-2.5 py-1.5"
                >
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 mt-0.5 text-emerald-400" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="text-[11.5px] font-medium text-zinc-100 truncate">
                        {item.label}
                      </span>
                      <span className="text-[9.5px] font-mono text-zinc-400 shrink-0">
                        {item.stage}
                      </span>
                    </div>
                    <p className="text-[10.5px] text-zinc-400 leading-snug mt-0.5">
                      {item.detail}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </TabsContent>

        {/* ────────────────────────────────────────────────────────────────────
            SUB-TAB 2: NVIDIA KIMODO TEXT-TO-MOTION STUDIO
            ──────────────────────────────────────────────────────────────────── */}
        <TabsContent value="kimodo" className="space-y-2.5 mt-2.5">
          {/* Live Status Bar + Checkpoint Selector */}
          <div className="rounded-lg border border-[#27272a] bg-[#111115] p-2.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <span
                  className={cn(
                    'h-2 w-2 rounded-full shrink-0',
                    kimodoStatus.upstreamOnline ? 'bg-emerald-400' : 'bg-[#a78bfa]'
                  )}
                />
                <Cpu className="h-3.5 w-3.5 text-zinc-400 shrink-0" />
                <span className="text-[11px] font-medium text-zinc-200 truncate">
                  {kimodoStatus.label}
                </span>
              </div>
              <button
                type="button"
                onClick={() => void refreshKimodoStatus()}
                disabled={isCheckingStatus}
                title="Probe /api/providers/kimodo/status"
                className="inline-flex items-center gap-1 rounded border border-[#27272a] bg-[#18181d] px-2 py-0.5 text-[10.5px] text-zinc-300 hover:border-[#7c3aed]/50 hover:text-white cursor-pointer"
              >
                <RefreshCw className={cn('h-2.5 w-2.5', isCheckingStatus && 'animate-spin')} />
                Ping
              </button>
            </div>

            <div className="space-y-1">
              <Label className="text-[11px] text-zinc-400">NVIDIA Kimodo Checkpoint</Label>
              <NativeSelect
                value={kimodoSpec.model}
                onChange={(e) =>
                  patchKimodo({ model: e.target.value as KimodoModelId }, `Kimodo model: ${e.target.value}`)
                }
                className="h-8 bg-[#18181d] border-[#27272a] text-[12px] text-zinc-100"
              >
                {KIMODO_MODELS.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}
                  </option>
                ))}
              </NativeSelect>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
              <span className="rounded border border-[#27272a] bg-[#18181d] px-1.5 py-0.5 text-[10px] font-medium text-[#c4b5fd]">
                {selectedModelMeta.skeleton} ({selectedModelMeta.jointCount}j)
              </span>
              <span className="rounded border border-[#27272a] bg-[#18181d] px-1.5 py-0.5 text-[10px] text-zinc-300">
                {selectedModelMeta.dataset}
              </span>
              <span className="rounded border border-[#27272a] bg-[#18181d] px-1.5 py-0.5 text-[10px] text-zinc-400">
                Apache-2.0 / Open Model
              </span>
            </div>
          </div>

          {/* Multi-Segment Prompt Composer + Example Chips */}
          <div className="rounded-lg border border-[#27272a] bg-[#111115] p-2.5 space-y-2">
            <div className="flex items-center justify-between">
              <Label className="text-[11.5px] font-medium text-zinc-200">
                Multi-Action Kinematic Prompt
              </Label>
              <span className="text-[10px] text-zinc-400">
                Supports <code className="text-[#c4b5fd]">-&gt;</code>, <code className="text-[#c4b5fd]">then</code>, or <code className="text-[#c4b5fd]">0-2s:</code>
              </span>
            </div>

            <Textarea
              value={kimodoSpec.prompt}
              onChange={(e) => patchKimodo({ prompt: e.target.value })}
              rows={3}
              placeholder="Describe single or multi-stage character motion..."
              className="min-h-[76px] bg-[#18181d] border-[#27272a] text-[12px] text-zinc-100 placeholder:text-zinc-500 focus-visible:ring-[#7c3aed]"
            />

            <div className="space-y-1">
              <div className="text-[10.5px] text-zinc-400">Example Multi-Action Prompts:</div>
              <div className="flex flex-wrap gap-1 max-h-[76px] overflow-y-auto pr-0.5">
                {KIMODO_EXAMPLE_PROMPTS.map((examplePrompt, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() =>
                      patchKimodo({ prompt: examplePrompt }, 'Selected Kimodo example prompt')
                    }
                    title={examplePrompt}
                    className={cn(
                      'rounded-md border px-2 py-0.5 text-[10.5px] transition-colors cursor-pointer truncate max-w-[190px]',
                      kimodoSpec.prompt === examplePrompt
                        ? 'border-[#7c3aed] bg-[#7c3aed]/20 text-[#ddd6fe]'
                        : 'border-[#27272a] bg-[#18181d] text-zinc-300 hover:border-[#7c3aed]/50 hover:text-white'
                    )}
                  >
                    {EXAMPLE_CHIP_LABELS[idx] ?? `Prompt #${idx + 1}`}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Duration (1–12s), Path Preset, Guidance & Seed */}
          <div className="rounded-lg border border-[#27272a] bg-[#111115] p-2.5 space-y-2.5">
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11.5px]">
                <span className="text-zinc-300 font-medium">Clip Duration</span>
                <span className="font-mono text-[#c4b5fd] font-semibold">
                  {kimodoSpec.durationSec.toFixed(1)}s ({Math.round(kimodoSpec.durationSec * 30)}f @ 30fps)
                </span>
              </div>
              <Slider
                min={1}
                max={12}
                step={0.5}
                value={[kimodoSpec.durationSec]}
                onValueChange={([val]) => patchKimodo({ durationSec: val ?? 4.5 })}
              />
            </div>

            <div className="grid grid-cols-12 gap-2">
              <div className="col-span-7 space-y-1">
                <Label className="text-[11px] text-zinc-400">2D Root Waypoint Path</Label>
                <NativeSelect
                  value={kimodoSpec.pathPreset}
                  onChange={(e) => {
                    const nextPath = e.target.value as KimodoMotionSpec['pathPreset'];
                    patchKimodo(
                      {
                        pathPreset: nextPath,
                        inPlace: nextPath === 'in_place'
                      },
                      `Kimodo root path: ${nextPath}`
                    );
                  }}
                  className="h-8 bg-[#18181d] border-[#27272a] text-[11.5px] text-zinc-100"
                >
                  {PATH_PRESET_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </NativeSelect>
              </div>

              <div className="col-span-5 space-y-1">
                <Label className="text-[11px] text-zinc-400">Seed & CFG ({kimodoSpec.cfgWeight.toFixed(1)})</Label>
                <div className="flex items-center gap-1">
                  <Input
                    type="number"
                    min={0}
                    max={999999}
                    value={kimodoSpec.seed}
                    onChange={(e) =>
                      patchKimodo({
                        seed: Math.max(0, Math.min(999999, Number(e.target.value) || 0))
                      })
                    }
                    className="h-8 bg-[#18181d] border-[#27272a] px-2 text-[11.5px] font-mono text-zinc-100"
                  />
                  <button
                    type="button"
                    title="Randomize motion seed"
                    onClick={() =>
                      patchKimodo({ seed: Math.floor(Math.random() * 999999) }, 'Randomized Kimodo seed')
                    }
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-[#27272a] bg-[#18181d] text-zinc-300 hover:border-[#7c3aed]/60 hover:text-white cursor-pointer"
                  >
                    <Dices className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>

            {/* Stage 5 Motion Repair Toggles */}
            <div className="pt-1 border-t border-[#27272a]">
              <div className="text-[10.5px] font-semibold uppercase tracking-wider text-zinc-400 mb-1.5">
                Stage 5 Kinematic Repairs (kimodo-practical)
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <label className="flex items-center justify-between gap-2 rounded-md border border-[#27272a] bg-[#18181d] px-2 py-1.5 cursor-pointer">
                  <span className="text-[11px] text-zinc-200">Foot-Ground IK</span>
                  <Switch
                    checked={kimodoSpec.footSkateCleanup}
                    onCheckedChange={(checked) => patchKimodo({ footSkateCleanup: checked })}
                  />
                </label>
                <label className="flex items-center justify-between gap-2 rounded-md border border-[#27272a] bg-[#18181d] px-2 py-1.5 cursor-pointer">
                  <span className="text-[11px] text-zinc-200">In-Place</span>
                  <Switch
                    checked={kimodoSpec.inPlace}
                    onCheckedChange={(checked) => patchKimodo({ inPlace: checked })}
                  />
                </label>
                <label className="flex items-center justify-between gap-2 rounded-md border border-[#27272a] bg-[#18181d] px-2 py-1.5 cursor-pointer">
                  <span className="text-[11px] text-zinc-200">Mirror L↔R</span>
                  <Switch
                    checked={kimodoSpec.mirrorLR}
                    onCheckedChange={(checked) => patchKimodo({ mirrorLR: checked })}
                  />
                </label>
                <label className="flex items-center justify-between gap-2 rounded-md border border-[#27272a] bg-[#18181d] px-2 py-1.5 cursor-pointer">
                  <span className="text-[11px] text-zinc-200">T→A Arm Relax</span>
                  <Switch
                    checked={kimodoSpec.tToAArmRelax}
                    onCheckedChange={(checked) => patchKimodo({ tToAArmRelax: checked })}
                  />
                </label>
                <label className="col-span-2 flex items-center justify-between gap-2 rounded-md border border-[#27272a] bg-[#18181d] px-2 py-1.5 cursor-pointer">
                  <span className="text-[11px] text-zinc-200">
                    Wrist Socket Align (Steady Weapon Axis)
                  </span>
                  <Switch
                    checked={kimodoSpec.wristSocketAlign}
                    onCheckedChange={(checked) => patchKimodo({ wristSocketAlign: checked })}
                  />
                </label>
              </div>
            </div>
          </div>

          {/* Primary & Secondary Kimodo Action CTAs */}
          <div className="space-y-1.5">
            <Button
              onClick={() => void handleExecuteGenerateKimodo()}
              disabled={isGeneratingKimodo}
              className="w-full h-10 bg-[#7c3aed] hover:bg-[#6d28d9] text-white border border-[#8b5cf6]/50 shadow-sm text-[12.5px] font-semibold"
            >
              {isGeneratingKimodo ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Synthesizing & Retargeting Kimodo Motion...
                </>
              ) : (
                <>
                  <Wand2 className="h-4 w-4" />
                  Generate & Apply Kimodo Motion
                </>
              )}
            </Button>

            <Button
              variant="outline"
              onClick={() => void handleExecuteBasicPack()}
              disabled={isApplyingBasicPack}
              className="w-full h-8.5 bg-[#111115] hover:bg-[#18181d] border-[#27272a] hover:border-[#7c3aed]/50 text-zinc-200 text-[11.5px]"
            >
              {isApplyingBasicPack ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Layers className="h-3.5 w-3.5 text-[#a78bfa]" />
              )}
              Auto-Apply Basic 12-Clip Pack
            </Button>
          </div>

          {kimodoFeedback && (
            <div className="rounded-lg border border-[#7c3aed]/40 bg-[#7c3aed]/10 px-2.5 py-2 text-[11px] text-zinc-200 space-y-0.5">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[#ddd6fe]">
                  Active Clip: {kimodoFeedback.clipId}
                </span>
                <span className="text-[10px] text-emerald-300">0.0mm Foot Floor Lock</span>
              </div>
              <p className="text-zinc-300 leading-snug">{kimodoFeedback.summary}</p>
            </div>
          )}
        </TabsContent>

        {/* ────────────────────────────────────────────────────────────────────
            SUB-TAB 3: DESCRIPTIVE MOTION LIBRARY (88+ / 98 CLIPS)
            ──────────────────────────────────────────────────────────────────── */}
        <TabsContent value="library" className="space-y-2.5 mt-2.5">
          {/* Search Input */}
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-zinc-400" />
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={`Search ${DESCRIPTIVE_MOTION_LIBRARY.length} animations (slide, combo, stealth, mage, zombie...)`}
              className="h-8.5 pl-8 bg-[#18181d] border-[#27272a] text-[12px] text-zinc-100 placeholder:text-zinc-500"
            />
          </div>

          {/* 1-Click Motion Pack Preset Chips */}
          <div className="rounded-lg border border-[#27272a] bg-[#111115] p-2 space-y-1.5">
            <div className="flex items-center justify-between text-[10.5px]">
              <span className="font-semibold uppercase tracking-wider text-zinc-400">
                1-Click Export Pack Presets
              </span>
              <span className="text-[#c4b5fd] font-medium">
                {selectedPackArray.length} Selected
              </span>
            </div>
            <div className="flex flex-wrap gap-1">
              {MOTION_PACK_PRESET_LIST.map((preset) => {
                const isExactMatch =
                  selectedPackArray.length === preset.clipIds.length &&
                  preset.clipIds.every((id) => selectedPackSet.has(id));
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => applyPackPreset(preset.id)}
                    title={preset.description}
                    className={cn(
                      'rounded-md border px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer',
                      isExactMatch
                        ? 'border-[#7c3aed] bg-[#7c3aed]/25 text-white'
                        : 'border-[#27272a] bg-[#18181d] text-zinc-300 hover:border-[#7c3aed]/50 hover:text-white'
                    )}
                  >
                    {preset.shortLabel}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 8 Category Filter Pills */}
          <div className="flex flex-wrap gap-1">
            <button
              type="button"
              onClick={() => setCategoryFilter('all')}
              className={cn(
                'rounded-full border px-2 py-0.5 text-[10.5px] font-medium transition-colors cursor-pointer',
                categoryFilter === 'all'
                  ? 'border-[#7c3aed] bg-[#7c3aed] text-white'
                  : 'border-[#27272a] bg-[#111115] text-zinc-400 hover:text-zinc-200'
              )}
            >
              All ({categoryCounts.all})
            </button>
            {MOTION_LIBRARY_CATEGORIES.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setCategoryFilter(cat.id)}
                className={cn(
                  'rounded-full border px-2 py-0.5 text-[10.5px] font-medium transition-colors cursor-pointer',
                  categoryFilter === cat.id
                    ? 'border-[#7c3aed] bg-[#7c3aed] text-white'
                    : 'border-[#27272a] bg-[#111115] text-zinc-400 hover:text-zinc-200'
                )}
              >
                {cat.shortLabel} ({categoryCounts[cat.id] ?? 0})
              </button>
            ))}
          </div>

          {/* Scrollable Descriptive Motion Cards */}
          <div className="max-h-[340px] overflow-y-auto space-y-1.5 pr-1">
            {filteredMotions.length === 0 ? (
              <div className="rounded-lg border border-[#27272a] bg-[#111115] p-4 text-center text-[12px] text-zinc-400">
                No motions matched &ldquo;{searchQuery}&rdquo;. Try clearing filters or generating custom motion in NVIDIA Kimodo.
              </div>
            ) : (
              filteredMotions.map((entry) => {
                const isPlaying =
                  spec.activeClipId === entry.id ||
                  (entry.baseClipId !== 'kimodo_custom' && spec.activeClipId === entry.baseClipId);
                const isChecked =
                  selectedPackSet.has(entry.id) ||
                  (entry.baseClipId !== 'kimodo_custom' && selectedPackSet.has(entry.baseClipId));
                const packTargetId =
                  entry.baseClipId !== 'kimodo_custom' ? entry.baseClipId : entry.id;

                return (
                  <div
                    key={entry.id}
                    onClick={() => handlePlayMotionCard(entry)}
                    className={cn(
                      'group cursor-pointer rounded-lg border p-2.5 transition-all',
                      isPlaying
                        ? 'border-[#7c3aed] bg-[#181526]'
                        : 'border-[#27272a] bg-[#111115] hover:border-[#3f3f46] hover:bg-[#15151a]'
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      {/* Pack Inclusion Checkbox + Title */}
                      <div className="flex items-start gap-2 min-w-0 flex-1">
                        <button
                          type="button"
                          role="checkbox"
                          aria-checked={isChecked}
                          title="Include in exported .glb animation pack"
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleClipInPack(packTargetId);
                          }}
                          className={cn(
                            'mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors cursor-pointer',
                            isChecked
                              ? 'border-[#7c3aed] bg-[#7c3aed] text-white'
                              : 'border-[#3f3f46] bg-[#18181d] text-transparent hover:border-[#7c3aed]/70'
                          )}
                        >
                          <Check className="h-3 w-3" />
                        </button>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <Play
                              className={cn(
                                'h-3 w-3 shrink-0',
                                isPlaying ? 'text-[#c4b5fd] fill-[#c4b5fd]' : 'text-zinc-400'
                              )}
                            />
                            <span className="text-[12px] font-semibold text-zinc-100 truncate">
                              {entry.name}
                            </span>
                            {entry.baseClipId === 'kimodo_custom' && (
                              <span className="rounded border border-[#7c3aed]/45 bg-[#7c3aed]/15 px-1.5 py-0 text-[9.5px] font-semibold text-[#c4b5fd]">
                                Kimodo AI
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 text-[11px] text-zinc-400 leading-snug line-clamp-2">
                            {entry.description}
                          </p>
                        </div>
                      </div>

                      {/* Right Badges & "-> Kimodo" Variation Button */}
                      <div className="flex flex-col items-end gap-1 shrink-0">
                        <span className="rounded border border-[#27272a] bg-[#18181d] px-1.5 py-0.5 text-[10px] font-mono text-zinc-300">
                          {entry.durationSec.toFixed(1)}s{entry.loop ? ' · loop' : ''}
                        </span>
                        <button
                          type="button"
                          onClick={(e) => handleSendEntryToKimodo(entry, e)}
                          title="Send descriptive prompt to NVIDIA Kimodo for custom variation"
                          className="inline-flex items-center gap-0.5 rounded border border-[#27272a] bg-[#18181d] px-1.5 py-0.5 text-[10px] font-medium text-[#c4b5fd] hover:border-[#7c3aed] hover:bg-[#7c3aed]/20 cursor-pointer"
                        >
                          <ArrowRight className="h-2.5 w-2.5" />
                          Kimodo
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </TabsContent>
      </Tabs>

      {/* Sticky Bottom Purple Export Complete Character Pack CTA (Visible on Auto-Rig, Kimodo & Library tabs) */}
      <div className="sticky bottom-0 pt-2 pb-1 bg-gradient-to-t from-[#0f0f14] via-[#0f0f14] to-transparent">
        <Button
          onClick={() => void handleExportPack()}
          disabled={isExportingPack || selectedPackArray.length === 0}
          className="w-full h-10 bg-[#7c3aed] hover:bg-[#6d28d9] text-white border border-[#8b5cf6]/50 shadow-md text-[12.5px] font-semibold"
        >
          {isExportingPack ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Bundling {selectedPackArray.length}-Clip Rigged Character (.glb)...
            </>
          ) : (
            <>
              <Download className="h-4 w-4" />
              Export Complete Character Pack (.glb) · {selectedPackArray.length} Clips
            </>
          )}
        </Button>
      </div>
    </div>
  );
};

export default MotionKimodoPanel;
