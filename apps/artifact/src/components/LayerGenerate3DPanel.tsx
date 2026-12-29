import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AtSign,
  Box,
  Check,
  ChevronDown,
  ChevronRight,
  CloudLightning,
  Cpu,
  Diamond,
  Hammer,
  HelpCircle,
  Link2,
  ListFilter,
  Loader2,
  Palette,
  Paperclip,
  Plus,
  RotateCcw,
  ScanEye,
  SlidersHorizontal,
  Sparkles,
  Trees,
  UserCheck,
  Wand2,
  Workflow,
  X
} from 'lucide-react';
import type { AssetSpec, HumanoitSpec, TreeGenSpec } from '@modelscaper/schema';
import type { ProviderInstanceConfig } from '@modelscaper/providers';
import { resolveAssetHumanoitSpec } from '../../../../packages/core/src/humanoitStudio';
import { Slider, Switch } from './ui';
import { cn } from '@/lib/utils';

export type Layer3DEngineId =
  | 'tripo_v3_1'
  | 'ai_3d_pipeline'
  | 'humanoit_v1_4'
  | 'google_gnm_v4'
  | 'treegen_v2_31'
  | 'sculta_cad';

export type LayerReferenceViewId = 'front' | 'left' | 'back' | 'right';

export type LayerReferenceViews = Partial<Record<LayerReferenceViewId, string>>;

export type LayerColorPaletteId =
  | 'keep_current'
  | 'obsidian_crimson'
  | 'cyber_orange_slate'
  | 'valhalla_gold_cobalt'
  | 'emerald_ranger'
  | 'sakura_porcelain';

export type LayerQualityPreset = 'draft' | 'medium' | 'high' | 'ultra';

export interface LayerGenerate3DDispatchPayload {
  engine: Layer3DEngineId;
  prompt: string;
  paletteId: LayerColorPaletteId;
  quality: LayerQualityPreset;
  faceLimit: number;
  lowPoly: boolean;
  referenceViews: LayerReferenceViews;
}

export interface LayerGenerate3DPanelProps {
  spec: AssetSpec;
  onUpdateSpec: (patch: Partial<AssetSpec>, reason: string) => void;
  assetProviders?: ProviderInstanceConfig[];
  initialEngine?: Layer3DEngineId;
  selectedEngine?: Layer3DEngineId;
  onSelectEngine?: (engine: Layer3DEngineId) => void;
  referenceViews?: LayerReferenceViews;
  onChangeReferenceViews?: (next: LayerReferenceViews) => void;
  onGenerateFourViewMockups?: (prompt: string, paletteId: LayerColorPaletteId) => Promise<LayerReferenceViews | void> | LayerReferenceViews | void;
  onPickReferenceSet?: () => void;
  onGenerate3D?: (payload: LayerGenerate3DDispatchPayload) => Promise<void> | void;
  onOpenIntegrations?: () => void;
  onStatusMessage?: (message: string) => void;
  /** Optional render slot or map for embedding engine-specific studio sub-cards (TripoGenerateCard, GnmGenerateCard, ScultaForgeCard, TreeGenStudioCard, HumanoitStudioCard) */
  renderEngineSubCard?: (engine: Layer3DEngineId) => React.ReactNode;
  engineSubCards?: Partial<Record<Layer3DEngineId, React.ReactNode>>;
  defaultSubCardExpanded?: boolean;
  className?: string;
}

interface ServerTripoStatus {
  configured: boolean;
  keySource?: 'settings' | 'server_vault' | 'server_env' | 'none';
  baseUrl?: string;
  balance?: { data?: { balance?: number; frozen?: number } } | null;
  balanceError?: string | null;
}

const ENGINE_OPTIONS: Array<{
  id: Layer3DEngineId;
  label: string;
  shortLabel: string;
  badge: string;
  costTag: string;
  description: string;
}> = [
  {
    id: 'tripo_v3_1',
    label: 'Tripo v3.1 (Cloud Text/4-View -> 3D)',
    shortLabel: 'Tripo v3.1',
    badge: 'Cloud',
    costTag: '6,7',
    description: 'Cloud text & 4-view orthographic images -> textured PBR mesh & Mixamo auto-rig'
  },
  {
    id: 'ai_3d_pipeline',
    label: 'ai-3d-pipeline (4-View Mockups -> Rig -> Motion Pack)',
    shortLabel: 'ai-3d-pipeline',
    badge: 'Pipeline',
    costTag: '0',
    description: 'End-to-end 4-view turnaround mockups -> T-pose rig -> multi-clip motion pack'
  },
  {
    id: 'humanoit_v1_4',
    label: 'Humanoit v1.4 (Procedural Body, Hair & Pattern Cloth)',
    shortLabel: 'Humanoit v1.4',
    badge: 'Local MIT',
    costTag: '0',
    description: 'Anthropometric body, 7 face morphs, GroomLab locks & 2D CAD pattern garments'
  },
  {
    id: 'google_gnm_v4',
    label: 'Google GNM v4 (Local Neural Body/Head)',
    shortLabel: 'Google GNM v4',
    badge: 'Local Free',
    costTag: '0',
    description: 'Articulated neural body/head mesh with ARKit facial morphs & zero API cost'
  },
  {
    id: 'treegen_v2_31',
    label: 'TreeGen v2.31 (2,277 Trees, Rocks & Biomes)',
    shortLabel: 'TreeGen v2.31',
    badge: 'Local Free',
    costTag: '0',
    description: 'Botanical trees, fractured boulders, crystals & walkable multi-species biomes'
  },
  {
    id: 'sculta_cad',
    label: 'Sculta CAD Forge (Watertight PBR Armor & Weapons)',
    shortLabel: 'Sculta CAD Forge',
    badge: 'Local CAD',
    costTag: '0',
    description: 'Manifold watertight CAD weapons, shields, armor pieces & mechanical props'
  }
];

const VIEW_SLOTS: Array<{ id: LayerReferenceViewId; line1: string; line2: string; angleLabel: string }> = [
  { id: 'front', line1: 'Front', line2: 'view', angleLabel: 'FRONT 0°' },
  { id: 'left', line1: 'Left', line2: 'view', angleLabel: 'LEFT 90°' },
  { id: 'back', line1: 'Back', line2: 'view', angleLabel: 'BACK 180°' },
  { id: 'right', line1: 'Right', line2: 'view', angleLabel: 'RIGHT 270°' }
];

const COLOR_PALETTES: Array<{
  id: LayerColorPaletteId;
  label: string;
  colors: [string, string, string];
}> = [
  {
    id: 'keep_current',
    label: 'Keep Current',
    colors: ['#64748b', '#94a3b8', '#cbd5e1']
  },
  {
    id: 'obsidian_crimson',
    label: 'Obsidian & Crimson',
    colors: ['#11131a', '#991b1b', '#ef4444']
  },
  {
    id: 'cyber_orange_slate',
    label: 'Cyber Orange & Slate',
    colors: ['#1e293b', '#ea580c', '#38bdf8']
  },
  {
    id: 'valhalla_gold_cobalt',
    label: 'Valhalla Gold & Cobalt',
    colors: ['#1e3a8a', '#d97706', '#e2e8f0']
  },
  {
    id: 'emerald_ranger',
    label: 'Emerald Ranger',
    colors: ['#064e3b', '#10b981', '#a16207']
  },
  {
    id: 'sakura_porcelain',
    label: 'Sakura & Porcelain',
    colors: ['#312e81', '#ec4899', '#fbcfe8']
  }
];

const QUALITY_OPTIONS: Array<{
  id: LayerQualityPreset;
  label: string;
  faceTarget: number;
  detailLevel: AssetSpec['style']['detailLevel'];
}> = [
  { id: 'draft', label: 'Draft', faceTarget: 8000, detailLevel: 'crowd' },
  { id: 'medium', label: 'Medium', faceTarget: 30000, detailLevel: 'standard' },
  { id: 'high', label: 'High', faceTarget: 60000, detailLevel: 'hero' },
  { id: 'ultra', label: 'Ultra', faceTarget: 100000, detailLevel: 'hero' }
];

const REFERENCE_SET_PRESETS: Array<{
  id: string;
  label: string;
  prompt: string;
  palette: LayerColorPaletteId;
}> = [
  {
    id: 'crimson_endboss',
    label: 'Dark Crimson Warlord (Ganon-style)',
    prompt: 'A endboss like Zeldas Ganon but darker and red dressed, neutral T-pose orthographic turnaround.',
    palette: 'obsidian_crimson'
  },
  {
    id: 'cyber_operative',
    label: 'Cyber Orange Street Operative',
    prompt: 'Stylized sci-fi street operative in oversized cyber orange bomber jacket and slate cargo gear, neutral T-pose.',
    palette: 'cyber_orange_slate'
  },
  {
    id: 'valhalla_paladin',
    label: 'Valhalla Gold & Cobalt Paladin',
    prompt: 'Heroic armored paladin knight in cobalt surcoat and engraved Valhalla gold trim, symmetrical T-pose.',
    palette: 'valhalla_gold_cobalt'
  },
  {
    id: 'sakura_duelist',
    label: 'Sakura & Porcelain Anime Duelist',
    prompt: 'Anime swordswoman with violet-streaked locks, indigo foldover sweater and knife-pleated skirt, neutral A-pose.',
    palette: 'sakura_porcelain'
  }
];

const DEFAULT_PROMPT_PLACEHOLDER = 'A endboss like Zeldas Ganon but darker and red dressed.';

function renderEngineIcon(engineId: Layer3DEngineId, className = 'h-4 w-4') {
  switch (engineId) {
    case 'tripo_v3_1':
      return <CloudLightning className={cn(className, 'text-violet-400')} />;
    case 'ai_3d_pipeline':
      return <Workflow className={cn(className, 'text-fuchsia-400')} />;
    case 'humanoit_v1_4':
      return <UserCheck className={cn(className, 'text-cyan-400')} />;
    case 'google_gnm_v4':
      return <Cpu className={cn(className, 'text-emerald-400')} />;
    case 'treegen_v2_31':
      return <Trees className={cn(className, 'text-lime-400')} />;
    case 'sculta_cad':
      return <Hammer className={cn(className, 'text-amber-400')} />;
  }
}

/**
 * Generates clean, deterministic 4-view orthographic T-pose turnaround SVG data-URL thumbnails
 * so `@ Reference set +` and `[Describe image / Generate 4-View Mockups]` populate all 4 view slots
 * immediately even offline with zero external image API keys.
 */
export function synthesizeFourViewTurnaroundMockups(
  prompt: string,
  paletteId: LayerColorPaletteId
): LayerReferenceViews {
  const pal = COLOR_PALETTES.find((p) => p.id === paletteId) ?? COLOR_PALETTES[1];
  const [primary, secondary, accent] = pal.colors;
  const cleanTitle = (prompt || DEFAULT_PROMPT_PLACEHOLDER).trim().slice(0, 34);
  const isBossOrHeavy = /boss|ganon|warlord|knight|armor|heroic|giant/i.test(prompt);
  const shoulderW = isBossOrHeavy ? 46 : 36;
  const capeHtml = isBossOrHeavy
    ? `<path d="M ${60 - shoulderW * 0.48} 48 L ${60 + shoulderW * 0.48} 48 L ${60 + shoulderW * 0.62} 118 L ${60 - shoulderW * 0.62} 118 Z" fill="${secondary}" fill-opacity="0.55" />`
    : '';

  const buildViewSvg = (view: LayerReferenceViewId, tag: string): string => {
    const isSide = view === 'left' || view === 'right';
    const isBack = view === 'back';
    const dir = view === 'left' ? -1 : 1;
    const torsoW = isSide ? 20 : shoulderW;
    const hipW = isSide ? 18 : Math.round(shoulderW * 0.68);

    const armMarkup = isSide
      ? `<rect x="${60 - 5}" y="48" width="10" height="44" rx="5" fill="${primary}" stroke="${accent}" stroke-width="1.2"/>`
      : `<rect x="${60 - torsoW * 0.5 - 22}" y="47" width="22" height="9" rx="4" fill="${primary}" stroke="${accent}" stroke-width="1"/>
         <rect x="${60 + torsoW * 0.5}" y="47" width="22" height="9" rx="4" fill="${primary}" stroke="${accent}" stroke-width="1"/>`;

    const headDetail = isBack
      ? `<circle cx="60" cy="30" r="11" fill="${primary}" stroke="${accent}" stroke-width="1.2"/>`
      : isSide
        ? `<circle cx="60" cy="30" r="11" fill="#d6b49c" stroke="${accent}" stroke-width="1.1"/>
           <circle cx="${60 + dir * 5}" cy="29" r="1.6" fill="${accent}"/>`
        : `<circle cx="60" cy="30" r="11" fill="#d6b49c" stroke="${accent}" stroke-width="1.2"/>
           <circle cx="56" cy="29" r="1.5" fill="${accent}"/>
           <circle cx="64" cy="29" r="1.5" fill="${accent}"/>`;

    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 150" width="240" height="300">
      <defs>
        <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#17171f"/>
          <stop offset="100%" stop-color="#0d0d12"/>
        </linearGradient>
      </defs>
      <rect width="120" height="150" rx="10" fill="url(#bg)"/>
      <line x1="60" y1="10" x2="60" y2="138" stroke="#27272a" stroke-width="0.8" stroke-dasharray="3 3"/>
      <line x1="12" y1="132" x2="108" y2="132" stroke="#3f3f46" stroke-width="1"/>
      ${isBack ? '' : capeHtml}
      ${armMarkup}
      <rect x="${60 - torsoW * 0.5}" y="44" width="${torsoW}" height="38" rx="6" fill="${primary}" stroke="${secondary}" stroke-width="1.5"/>
      <rect x="${60 - hipW * 0.5}" y="80" width="${hipW}" height="14" rx="3" fill="${secondary}"/>
      ${
        isSide
          ? `<rect x="54" y="93" width="12" height="38" rx="4" fill="${primary}" stroke="#3f3f46" stroke-width="1"/>`
          : `<rect x="${60 - hipW * 0.44}" y="93" width="10" height="38" rx="4" fill="${primary}" stroke="#3f3f46" stroke-width="1"/>
             <rect x="${60 + hipW * 0.44 - 10}" y="93" width="10" height="38" rx="4" fill="${primary}" stroke="#3f3f46" stroke-width="1"/>`
      }
      ${isBack ? capeHtml : ''}
      ${headDetail}
      <rect x="6" y="6" width="46" height="13" rx="3" fill="#09090b" fill-opacity="0.82"/>
      <text x="10" y="15" fill="#e4e4e7" font-family="monospace" font-size="7.5" font-weight="700">${tag}</text>
      <text x="8" y="145" fill="#71717a" font-family="sans-serif" font-size="6.5">${cleanTitle.replace(/[<>&"]/g, '')}</text>
    </svg>`;

    return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
  };

  return {
    front: buildViewSvg('front', 'FRONT'),
    left: buildViewSvg('left', 'LEFT'),
    back: buildViewSvg('back', 'BACK'),
    right: buildViewSvg('right', 'RIGHT')
  };
}

export const LayerGenerate3DPanel: React.FC<LayerGenerate3DPanelProps> = ({
  spec,
  onUpdateSpec,
  assetProviders,
  initialEngine = 'tripo_v3_1',
  selectedEngine,
  onSelectEngine,
  referenceViews: controlledViews,
  onChangeReferenceViews,
  onGenerateFourViewMockups,
  onPickReferenceSet,
  onGenerate3D,
  onOpenIntegrations,
  onStatusMessage,
  renderEngineSubCard,
  engineSubCards,
  defaultSubCardExpanded = false,
  className
}) => {
  const [internalEngine, setInternalEngine] = useState<Layer3DEngineId>(initialEngine);
  const activeEngine = selectedEngine ?? internalEngine;

  const [engineMenuOpen, setEngineMenuOpen] = useState(false);
  const [refSetMenuOpen, setRefSetMenuOpen] = useState(false);
  const [paletteMenuOpen, setPaletteMenuOpen] = useState(false);
  const [qualityMenuOpen, setQualityMenuOpen] = useState(false);
  const [subCardExpanded, setSubCardExpanded] = useState(defaultSubCardExpanded);

  const [prompt, setPrompt] = useState<string>(
    spec.externalPrompt?.trim() || DEFAULT_PROMPT_PLACEHOLDER
  );
  const [paletteId, setPaletteId] = useState<LayerColorPaletteId>('keep_current');
  const [quality, setQuality] = useState<LayerQualityPreset>('medium');
  const [lowPoly, setLowPoly] = useState<boolean>(spec.style.look === 'low_poly_retro');
  const [faceLimitInput, setFaceLimitInput] = useState<string>(() =>
    (spec.triangleTarget || 30000).toLocaleString('en-US')
  );
  const [internalViews, setInternalViews] = useState<LayerReferenceViews>({});
  const [dragOverSlot, setDragOverSlot] = useState<LayerReferenceViewId | null>(null);
  const [generating, setGenerating] = useState<boolean>(false);
  const [generatingMockups, setGeneratingMockups] = useState<boolean>(false);
  const [feedbackBanner, setFeedbackBanner] = useState<string | null>(null);
  const [tripoStatus, setTripoStatus] = useState<ServerTripoStatus | null>(null);

  const slotInputRefs = useRef<Record<LayerReferenceViewId, HTMLInputElement | null>>({
    front: null,
    left: null,
    back: null,
    right: null
  });

  const referenceViews = controlledViews ?? internalViews;

  useEffect(() => {
    setFaceLimitInput((spec.triangleTarget || 30000).toLocaleString('en-US'));
  }, [spec.triangleTarget]);

  const tripoProvider = useMemo(
    () =>
      assetProviders?.find((p) => p.adapterId === 'tripo3d' && p.enabled && p.secrets.apiKey?.trim()) ??
      assetProviders?.find((p) => p.adapterId === 'tripo3d'),
    [assetProviders]
  );
  const tripoSettingsKey = (tripoProvider?.secrets.apiKey || '').trim();
  const tripoSettingsBaseUrl = (tripoProvider?.baseUrl || '').trim();

  useEffect(() => {
    let active = true;
    const checkTripo = async () => {
      try {
        const headers: Record<string, string> = {};
        if (tripoSettingsKey) headers['X-Tripo-Api-Key'] = tripoSettingsKey;
        if (tripoSettingsBaseUrl) headers['X-Tripo-Base-Url'] = tripoSettingsBaseUrl;
        const res = await fetch('/api/providers/tripo3d/status', {
          headers,
          credentials: 'same-origin'
        });
        if (active && res.ok) {
          setTripoStatus((await res.json()) as ServerTripoStatus);
        } else if (active) {
          setTripoStatus({
            configured: Boolean(tripoSettingsKey),
            keySource: tripoSettingsKey ? 'settings' : 'none'
          });
        }
      } catch {
        if (active) {
          setTripoStatus({
            configured: Boolean(tripoSettingsKey),
            keySource: tripoSettingsKey ? 'settings' : 'none'
          });
        }
      }
    };
    void checkTripo();
    return () => {
      active = false;
    };
  }, [tripoSettingsKey, tripoSettingsBaseUrl]);

  const tripoConnected = Boolean(
    (tripoStatus?.configured && !tripoStatus.balanceError) || tripoSettingsKey
  );
  const tripoCredits = tripoStatus?.balance?.data?.balance;

  const setViews = useCallback(
    (next: LayerReferenceViews) => {
      setInternalViews(next);
      onChangeReferenceViews?.(next);
    },
    [onChangeReferenceViews]
  );

  const handleEngineChange = (next: Layer3DEngineId) => {
    setInternalEngine(next);
    onSelectEngine?.(next);
    setEngineMenuOpen(false);
  };

  const handleSlotFile = (slot: LayerReferenceViewId, file: File | undefined) => {
    if (!file || !file.type.startsWith('image/')) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setViews({
          ...referenceViews,
          [slot]: reader.result
        });
      }
    };
    reader.readAsDataURL(file);
  };

  const handleClearSlot = (e: React.MouseEvent, slot: LayerReferenceViewId) => {
    e.stopPropagation();
    const copy = { ...referenceViews };
    delete copy[slot];
    setViews(copy);
  };

  const handleFaceLimitSlider = (val: number) => {
    const clamped = Math.max(300, Math.min(120000, Math.round(val)));
    setFaceLimitInput(clamped.toLocaleString('en-US'));
    onUpdateSpec({ triangleTarget: clamped }, `Set Face Limit to ${clamped.toLocaleString()}`);
  };

  const commitFaceLimitText = () => {
    const numeric = Number(faceLimitInput.replace(/[^0-9]/g, ''));
    if (!Number.isFinite(numeric) || numeric <= 0) {
      setFaceLimitInput((spec.triangleTarget || 30000).toLocaleString('en-US'));
      return;
    }
    const clamped = Math.max(300, Math.min(120000, Math.round(numeric)));
    setFaceLimitInput(clamped.toLocaleString('en-US'));
    onUpdateSpec({ triangleTarget: clamped }, `Set Face Limit to ${clamped.toLocaleString()}`);
  };

  const handleToggleLowPoly = (checked: boolean) => {
    const nextLow = Boolean(checked);
    setLowPoly(nextLow);
    const nextTarget = nextLow ? Math.min(spec.triangleTarget, 4200) : Math.max(spec.triangleTarget, 30000);
    setFaceLimitInput(nextTarget.toLocaleString('en-US'));
    onUpdateSpec(
      {
        triangleTarget: nextTarget,
        style: {
          ...spec.style,
          look: nextLow ? 'low_poly_retro' : spec.style.look === 'low_poly_retro' ? 'true_to_life' : spec.style.look
        }
      },
      nextLow ? 'Enabled Low Poly Topology Mode' : 'Disabled Low Poly Topology Mode'
    );
  };

  const handleSelectQuality = (qId: LayerQualityPreset) => {
    setQuality(qId);
    setQualityMenuOpen(false);
    const meta = QUALITY_OPTIONS.find((q) => q.id === qId);
    if (!meta) return;
    const targetFaces = lowPoly ? Math.min(4200, meta.faceTarget) : meta.faceTarget;
    setFaceLimitInput(targetFaces.toLocaleString('en-US'));
    onUpdateSpec(
      {
        triangleTarget: targetFaces,
        style: {
          ...spec.style,
          detailLevel: meta.detailLevel
        }
      },
      `Quality set to ${meta.label} (${targetFaces.toLocaleString()} faces)`
    );
  };

  const handleSelectPalette = (pId: LayerColorPaletteId) => {
    setPaletteId(pId);
    setPaletteMenuOpen(false);
    if (pId === 'keep_current') return;
    const pal = COLOR_PALETTES.find((p) => p.id === pId);
    if (!pal) return;
    const [primaryColor, accentColor, metalColor] = pal.colors;
    const prevH = resolveAssetHumanoitSpec(spec);
    onUpdateSpec(
      {
        gear: {
          ...spec.gear,
          primaryColor,
          accentColor,
          metalColor
        },
        ...(spec.humanoit?.enabled
          ? {
              humanoit: {
                ...prevH,
                garment: {
                  ...prevH.garment,
                  topColor: primaryColor,
                  bottomColor: accentColor,
                  accentColor: metalColor
                }
              }
            }
          : {})
      },
      `Applied ${pal.label} Color Palette`
    );
  };

  const handleGenerateMockupViews = async (
    overridePrompt?: string,
    overridePalette?: LayerColorPaletteId
  ) => {
    const effectivePrompt = (overridePrompt ?? prompt).trim() || DEFAULT_PROMPT_PLACEHOLDER;
    const effectivePalette = overridePalette ?? (paletteId === 'keep_current' ? 'obsidian_crimson' : paletteId);

    setGeneratingMockups(true);
    try {
      if (onGenerateFourViewMockups) {
        const externalViews = await onGenerateFourViewMockups(effectivePrompt, effectivePalette);
        if (externalViews && Object.keys(externalViews).length > 0) {
          setViews(externalViews);
          const msg = 'Populated 4 orthographic reference views (Front · Left · Back · Right).';
          setFeedbackBanner(msg);
          onStatusMessage?.(msg);
          return;
        }
      }
      const synthesized = synthesizeFourViewTurnaroundMockups(effectivePrompt, effectivePalette);
      setViews(synthesized);
      const msg = 'Generated 4-view orthographic turnaround sheet (Front · Left · Back · Right).';
      setFeedbackBanner(msg);
      onStatusMessage?.(msg);
    } finally {
      setGeneratingMockups(false);
    }
  };

  const handleApplyReferenceSetPreset = (preset: (typeof REFERENCE_SET_PRESETS)[number]) => {
    setPrompt(preset.prompt);
    setPaletteId(preset.palette);
    setRefSetMenuOpen(false);
    void handleGenerateMockupViews(preset.prompt, preset.palette);
  };

  const handleResetForm = () => {
    setPrompt(DEFAULT_PROMPT_PLACEHOLDER);
    setPaletteId('keep_current');
    setQuality('medium');
    setLowPoly(false);
    setViews({});
    setFeedbackBanner(null);
    handleFaceLimitSlider(30000);
  };

  const handleDispatchGenerate = async () => {
    const cleanPrompt = prompt.trim() || DEFAULT_PROMPT_PLACEHOLDER;
    const lower = cleanPrompt.toLowerCase();
    const activePal = COLOR_PALETTES.find((p) => p.id === paletteId);
    const payload: LayerGenerate3DDispatchPayload = {
      engine: activeEngine,
      prompt: cleanPrompt,
      paletteId,
      quality,
      faceLimit: spec.triangleTarget || 30000,
      lowPoly,
      referenceViews
    };

    setGenerating(true);
    setFeedbackBanner(null);

    try {
      if (onGenerate3D) {
        await onGenerate3D(payload);
        const msg = `Dispatched "${cleanPrompt.slice(0, 44)}" to ${activeEngineMeta.shortLabel}.`;
        setFeedbackBanner(msg);
        onStatusMessage?.(msg);
        return;
      }

      // Built-in intelligent engine dispatchers when standalone / local
      if (activeEngine === 'ai_3d_pipeline') {
        const nextViews =
          Object.keys(referenceViews).length >= 4
            ? referenceViews
            : synthesizeFourViewTurnaroundMockups(
                cleanPrompt,
                paletteId === 'keep_current' ? 'obsidian_crimson' : paletteId
              );
        setViews(nextViews);

        const [c1, c2, c3] = (activePal && paletteId !== 'keep_current'
          ? activePal.colors
          : ['#18181b', '#991b1b', '#ef4444']);
        const prevH = resolveAssetHumanoitSpec(spec);

        onUpdateSpec(
          {
            category: 'character_humanoid',
            name: cleanPrompt.slice(0, 36),
            externalPrompt: cleanPrompt,
            gear: {
              ...spec.gear,
              shoulders: /boss|ganon|warlord|armor|knight/i.test(lower) ? 'spiked_pauldrons' : spec.gear.shoulders,
              torso: /boss|ganon|warlord|armor|knight/i.test(lower) ? 'cuirass' : 'ranger_coat',
              cape: /boss|ganon|cape|cloak|warlord/i.test(lower) ? true : spec.gear.cape,
              mainHand: /sword|blade|ganon|boss/i.test(lower) ? 'greatsword' : spec.gear.mainHand,
              primaryColor: c1,
              accentColor: c2,
              metalColor: c3
            },
            humanoit: {
              ...prevH,
              enabled: true,
              bodyTemplate: /boss|ganon|heroic|warlord/i.test(lower) ? 'heroic' : 'athletic',
              rigProfile: 'mixamo'
            },
            selectedPackClipIds: ['idle', 'walk', 'run', 'sprint', 'attack_sword'],
            activeClipId: 'idle'
          },
          `ai-3d-pipeline · 4-View Mockups -> Mixamo Rig -> Motion Pack`
        );
        const msg = 'ai-3d-pipeline complete: 4-View Mockups -> Mixamo T-Pose Rig -> 5-Clip Motion Pack ready.';
        setFeedbackBanner(msg);
        onStatusMessage?.(msg);
      } else if (activeEngine === 'humanoit_v1_4') {
        const prevH = resolveAssetHumanoitSpec(spec);
        const [c1, c2, c3] =
          activePal && paletteId !== 'keep_current'
            ? activePal.colors
            : ['#1e1b4b', '#991b1b', '#ef4444'];
        const isAnime = /anime|sakura|manga/i.test(lower);
        const isBoss = /boss|ganon|warlord|heroic|dark/i.test(lower);

        const nextH: HumanoitSpec = {
          ...prevH,
          enabled: true,
          bodyTemplate: isBoss ? 'heroic' : isAnime ? 'anime' : 'athletic',
          irisColor: isBoss ? '#ef4444' : isAnime ? '#7c3aed' : prevH.irisColor,
          faceSculpt: isBoss
            ? {
                noseLength: 0.18,
                noseBridge: 0.32,
                jawWidth: 0.42,
                chinLength: 0.24,
                cheekbones: 0.35,
                browRidge: 0.48,
                lipFullness: -0.05
              }
            : prevH.faceSculpt,
          hair: {
            ...prevH.hair,
            style: isAnime ? 'anime_locks' : isBoss ? 'layered_waves' : 'side_part',
            baseColor: isBoss ? '#7f1d1d' : prevH.hair.baseColor,
            tipColor: isBoss ? '#dc2626' : prevH.hair.tipColor,
            streakColor: c3,
            streakRatio: 0.24
          },
          garment: {
            ...prevH.garment,
            top: isBoss ? 'draped_tunic' : /sweater/i.test(lower) ? 'foldover_sweater' : 'tailored_jacket',
            bottom: /skirt|pleat/i.test(lower) ? 'knife_pleated_skirt' : 'tailored_trousers',
            topColor: c1,
            bottomColor: c2,
            accentColor: c3
          }
        };

        onUpdateSpec(
          {
            category: 'character_humanoid',
            engine: 'humanoit',
            name: cleanPrompt.slice(0, 36),
            externalPrompt: cleanPrompt,
            humanoit: nextH
          },
          `Humanoit v1.4 Generated · ${cleanPrompt.slice(0, 32)}`
        );
        const msg = 'Generated Humanoit v1.4 procedural character, hair groom & 2D pattern garments.';
        setFeedbackBanner(msg);
        onStatusMessage?.(msg);
      } else if (activeEngine === 'google_gnm_v4') {
        onUpdateSpec(
          {
            category: 'character_humanoid',
            engine: 'provider',
            providerId: 'google_gnm',
            externalGlbUrl: '/local-assets/gnm-body-v4.glb',
            externalPrompt: cleanPrompt,
            name: `GNM v4 · ${cleanPrompt.slice(0, 26)}`
          },
          'Loaded Google GNM v4 Neural Articulated Body'
        );
        const msg = 'Loaded local Google GNM v4 neural body mesh with live blendshapes (0 credits).';
        setFeedbackBanner(msg);
        onStatusMessage?.(msg);
      } else if (activeEngine === 'treegen_v2_31') {
        const isSakura = /sakura|cherry|japanese/i.test(lower);
        const isRock = /rock|boulder|stone|cliff/i.test(lower);
        const isForest = /forest|grove|garden|biome|wood/i.test(lower) || isSakura;
        const baseTree: TreeGenSpec = {
          mode: isRock ? 'rock' : isForest ? 'environment' : 'tree',
          preset: isSakura ? 'Yoshino Cherry' : /pine/i.test(lower) ? 'Scots Pine' : 'English Oak',
          seed: spec.seed || 334,
          heightM: 9.2,
          habit: /wind|storm/i.test(lower) ? 'windswept' : 'natural',
          qualityProfile: quality === 'draft' ? 'mobile' : quality === 'ultra' ? 'full' : 'game',
          shaderStyle: isSakura ? 'sakura' : /anime/i.test(lower) ? 'anime' : 'realism',
          ageYears: 0,
          windStrength: 0.45,
          leafColor: '',
          tipColor: '',
          barkColor: '',
          rockVariant: 'fractured',
          rockWidth: 1.9,
          rockDepth: 1.7,
          roundness: 0.46,
          fractures: 0.38,
          lichen: 0.24,
          crystalSize: 1.05,
          clarity: 0.72,
          grassPreset: 'meadow',
          grassSoil: 'loam',
          grassSize: 5,
          grassDensity: 130,
          biomeId: isSakura ? 'japanese_sakura_garden' : 'european_oak_grove',
          treeCount: 30,
          relief: 0.36,
          trail: true,
          scatterRocks: true,
          collisionMode: 'trunk'
        };

        onUpdateSpec(
          {
            category: isRock ? 'stone' : isForest ? 'treegen_environment' : 'tree',
            engine: 'treegen',
            externalGlbUrl: null,
            name: `TreeGen · ${baseTree.preset}`,
            treegen: baseTree
          },
          `TreeGen v2.31 · ${baseTree.mode} (${baseTree.preset})`
        );
        const msg = `Generated TreeGen v2.31 ${baseTree.mode} (${baseTree.preset}) in 3D viewport.`;
        setFeedbackBanner(msg);
        onStatusMessage?.(msg);
      } else if (activeEngine === 'sculta_cad') {
        const isWeapon = /sword|axe|hammer|blade|weapon|dagger/i.test(lower);
        onUpdateSpec(
          {
            category: isWeapon ? 'weapon' : 'character_humanoid',
            engine: 'sculta',
            name: `Sculta CAD · ${cleanPrompt.slice(0, 26)}`,
            gear: {
              ...spec.gear,
              mainHand: /hammer/i.test(lower)
                ? 'war_hammer'
                : /axe/i.test(lower)
                  ? 'battle_axe'
                  : 'greatsword',
              shoulders: 'steel_pauldrons',
              torso: 'cuirass'
            }
          },
          `Sculta CAD Watertight Forge · ${cleanPrompt.slice(0, 28)}`
        );
        setSubCardExpanded(true);
        const msg = 'Configured Sculta CAD watertight PBR gear & opened Sculta Forge controls.';
        setFeedbackBanner(msg);
        onStatusMessage?.(msg);
      } else {
        // tripo_v3_1 — Always generate a bare unarmored character in a strict symmetrical T-pose (no weapons, backpacks, capes, or armor)
        if (!tripoConnected) {
          setSubCardExpanded(true);
          const msg =
            'Tripo3D API key not connected yet — open Integrations to connect Tripo v3.1, or switch engine above to ai-3d-pipeline / Humanoit v1.4 (Zero Cost).';
          setFeedbackBanner(msg);
          onStatusMessage?.(msg);
        } else {
          const tripoHeaders: Record<string, string> = { 'Content-Type': 'application/json' };
          if (tripoSettingsKey) tripoHeaders['X-Tripo-Api-Key'] = tripoSettingsKey;
          if (tripoSettingsBaseUrl) tripoHeaders['X-Tripo-Base-Url'] = tripoSettingsBaseUrl;
          const tripoModelVer =
            (tripoProvider?.settings?.modelVersion as string | undefined) || 'v3.1-20260211';
          const safeFaces = Math.min(60000, Math.max(4000, lowPoly ? 8000 : spec.triangleTarget || 28000));

          setFeedbackBanner(`Submitting bare T-pose Tripo v3.1 character (${safeFaces.toLocaleString()} face cap)...`);
          onStatusMessage?.(`Submitting Tripo v3.1 bare T-pose character (${safeFaces.toLocaleString()} faces)...`);

          const genRes = await fetch('/api/providers/tripo3d/generate', {
            method: 'POST',
            headers: tripoHeaders,
            credentials: 'same-origin',
            body: JSON.stringify({
              prompt: cleanPrompt,
              model: tripoModelVer,
              texture: true,
              pbr: true,
              face_limit: safeFaces,
              bareTPose: true,
              approved: true
            })
          });
          const genJson = (await genRes.json()) as {
            data?: { task_id?: string };
            sanitizedPrompt?: string;
            error?: string;
            message?: string;
          };
          if (!genRes.ok || !genJson.data?.task_id) {
            throw new Error(genJson.error || genJson.message || `Tripo3D submit failed (${genRes.status})`);
          }

          const pollTripo = async (tId: string, label: string) => {
            for (let attempt = 0; attempt < 120; attempt++) {
              const r = await fetch(`/api/providers/tripo3d/tasks/${encodeURIComponent(tId)}`, {
                headers: tripoHeaders,
                credentials: 'same-origin'
              });
              const j = (await r.json()) as {
                data?: {
                  status?: string;
                  progress?: number;
                  credits_consumed?: number;
                  output?: { riggable?: boolean };
                };
                localGlbUrl?: string | null;
                error?: string;
              };
              if (!r.ok) throw new Error(j.error || `Tripo3D poll HTTP ${r.status}`);
              const st = j.data?.status ?? 'running';
              const pct = j.data?.progress ?? 0;
              setFeedbackBanner(`Tripo v3.1 ${label}: ${st} (${pct}%)`);
              if (st === 'success') return j;
              if (st === 'failed' || st === 'cancelled') throw new Error(`Tripo3D ${label} ${st}`);
              await new Promise((res) => setTimeout(res, 2500));
            }
            throw new Error(`Timed out waiting for Tripo3D ${label}`);
          };

          const genTaskId = genJson.data.task_id;
          const genDone = await pollTripo(genTaskId, 'Bare T-Pose Mesh');
          let finalGlbUrl = genDone.localGlbUrl || null;
          let finalTaskId = genTaskId;
          let rigged = false;

          // Run rig-check + Mixamo biped auto-rig
          setFeedbackBanner('Tripo v3.1: Running pre-rig topology check...');
          const rcRes = await fetch('/api/providers/tripo3d/rig-check', {
            method: 'POST',
            headers: tripoHeaders,
            credentials: 'same-origin',
            body: JSON.stringify({ taskId: genTaskId })
          });
          const rcJson = (await rcRes.json()) as { data?: { task_id?: string } };
          let canRig = true;
          if (rcRes.ok && rcJson.data?.task_id) {
            const rcDone = await pollTripo(rcJson.data.task_id, 'Rig Check');
            canRig = rcDone.data?.output?.riggable !== false;
          }
          if (canRig) {
            setFeedbackBanner('Tripo v3.1: Auto-rigging Mixamo biped skeleton...');
            const rigRes = await fetch('/api/providers/tripo3d/rig', {
              method: 'POST',
              headers: tripoHeaders,
              credentials: 'same-origin',
              body: JSON.stringify({ taskId: genTaskId, rigType: 'biped', spec: 'mixamo', approved: true })
            });
            const rigJson = (await rigRes.json()) as { data?: { task_id?: string } };
            if (rigRes.ok && rigJson.data?.task_id) {
              const rigDone = await pollTripo(rigJson.data.task_id, 'Mixamo Auto-Rig');
              if (rigDone.localGlbUrl) {
                finalGlbUrl = rigDone.localGlbUrl;
                finalTaskId = rigJson.data.task_id;
                rigged = true;
              }
            }
          }

          if (!finalGlbUrl) {
            throw new Error('Tripo3D finished without a downloadable GLB URL.');
          }

          const prevH = resolveAssetHumanoitSpec(spec);
          onUpdateSpec(
            {
              name: rigged ? 'Tripo3D Rigged Bare Character' : 'Tripo3D Bare T-Pose Character',
              category: 'character_humanoid',
              rigFamily: 'biped_plantigrade',
              engine: 'provider',
              providerId: 'tripo3d',
              externalGlbUrl: finalGlbUrl,
              externalTaskId: finalTaskId,
              externalPrompt: genJson.sanitizedPrompt || cleanPrompt,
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
                ...prevH,
                enabled: false
              }
            },
            `Tripo v3.1 Bare T-Pose Character (${rigged ? 'Mixamo Rigged' : 'Local 22-Bone Rig'})`
          );
          const msg = `Loaded bare T-pose Tripo v3.1 character (${rigged ? 'Mixamo cloud rig' : '22-bone local Mixamo rig'}) — zero props/gear attached.`;
          setFeedbackBanner(msg);
          onStatusMessage?.(msg);
        }
      }
    } catch (err) {
      const errMsg = `Generation failed: ${(err as Error).message}`;
      setFeedbackBanner(errMsg);
      onStatusMessage?.(errMsg);
    } finally {
      setGenerating(false);
    }
  };

  const activeEngineMeta =
    ENGINE_OPTIONS.find((e) => e.id === activeEngine) ?? ENGINE_OPTIONS[0];
  const activePaletteMeta =
    COLOR_PALETTES.find((p) => p.id === paletteId) ?? COLOR_PALETTES[0];
  const activeQualityMeta =
    QUALITY_OPTIONS.find((q) => q.id === quality) ?? QUALITY_OPTIONS[1];

  const embeddedSubCard =
    renderEngineSubCard?.(activeEngine) ?? engineSubCards?.[activeEngine] ?? null;

  return (
    <div
      className={cn(
        'flex flex-col gap-3 rounded-2xl border border-[#27272a] bg-[#0e0e12] p-3.5 text-zinc-100 shadow-xl',
        className
      )}
    >
      {/* Panel Title Bar */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Box className="h-4 w-4 text-zinc-300" />
          <span className="text-[13.5px] font-semibold tracking-tight text-zinc-100">
            Generate 3D model
          </span>
        </div>
        <span className="rounded-md border border-[#27272a] bg-[#18181d] px-2 py-0.5 font-mono text-[10px] text-zinc-400">
          {activeEngineMeta.badge}
        </span>
      </div>

      {/* 1. Engine / Model Selector Card (Layer.ai "Tripo v3.1 >" card) */}
      <div className="relative">
        <button
          type="button"
          onClick={() => setEngineMenuOpen((o) => !o)}
          className="flex w-full items-center justify-between rounded-xl border border-[#27272a] bg-[#18181d] px-3 py-2.5 text-left transition-colors hover:border-zinc-600 hover:bg-[#1d1d24]"
          aria-expanded={engineMenuOpen}
        >
          <span className="flex min-w-0 items-center gap-2.5">
            {renderEngineIcon(activeEngine, 'h-4 w-4 shrink-0')}
            <span className="truncate text-[12.5px] font-medium text-zinc-100">
              {activeEngineMeta.label}
            </span>
          </span>
          <ChevronRight
            className={cn(
              'h-4 w-4 shrink-0 text-zinc-400 transition-transform',
              engineMenuOpen && 'rotate-90'
            )}
          />
        </button>

        {engineMenuOpen && (
          <div className="absolute left-0 right-0 z-30 mt-1.5 flex flex-col gap-0.5 rounded-xl border border-[#2e2e36] bg-[#16161c] p-1.5 shadow-2xl">
            {ENGINE_OPTIONS.map((eng) => {
              const selected = eng.id === activeEngine;
              return (
                <button
                  key={eng.id}
                  type="button"
                  onClick={() => handleEngineChange(eng.id)}
                  className={cn(
                    'flex items-start justify-between gap-2 rounded-lg px-2.5 py-2 text-left transition-colors',
                    selected
                      ? 'bg-violet-600/20 text-white'
                      : 'text-zinc-300 hover:bg-zinc-800/70 hover:text-white'
                  )}
                >
                  <div className="flex min-w-0 items-start gap-2">
                    <div className="mt-0.5 shrink-0">{renderEngineIcon(eng.id, 'h-3.5 w-3.5')}</div>
                    <div className="flex min-w-0 flex-col">
                      <span className="truncate text-[12px] font-medium">{eng.label}</span>
                      <span className="text-[10.5px] leading-snug text-zinc-400">
                        {eng.description}
                      </span>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <span className="rounded bg-zinc-900 px-1.5 py-0.5 font-mono text-[9.5px] text-zinc-400">
                      {eng.badge}
                    </span>
                    {selected && <Check className="h-3.5 w-3.5 text-violet-400" />}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* 2. Four Orthographic Reference View Slots (Front | Left | Back | Right) */}
      <div className="grid grid-cols-4 gap-2">
        {VIEW_SLOTS.map((slot) => {
          const thumbUrl = referenceViews[slot.id];
          const isDragOver = dragOverSlot === slot.id;

          return (
            <div
              key={slot.id}
              role="button"
              tabIndex={0}
              onClick={() => slotInputRefs.current[slot.id]?.click()}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  slotInputRefs.current[slot.id]?.click();
                }
              }}
              onDragOver={(e) => {
                e.preventDefault();
                setDragOverSlot(slot.id);
              }}
              onDragLeave={() => setDragOverSlot(null)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOverSlot(null);
                handleSlotFile(slot.id, e.dataTransfer.files?.[0]);
              }}
              className={cn(
                'group relative flex aspect-[4/4.6] cursor-pointer flex-col items-center justify-center overflow-hidden rounded-xl border border-dashed transition-all',
                isDragOver
                  ? 'border-violet-400 bg-violet-500/15'
                  : thumbUrl
                    ? 'border-zinc-700 bg-[#141418] hover:border-violet-500/70'
                    : 'border-[#2c2c34] bg-[#141418] hover:border-zinc-500 hover:bg-[#19191f]'
              )}
              title={`Upload or drop ${slot.line1} ${slot.line2} reference image`}
            >
              {thumbUrl ? (
                <>
                  <img
                    src={thumbUrl}
                    alt={`${slot.line1} ${slot.line2}`}
                    className="h-full w-full object-cover"
                  />
                  <button
                    type="button"
                    onClick={(e) => handleClearSlot(e, slot.id)}
                    className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-black/75 text-zinc-300 opacity-0 transition-opacity hover:bg-red-500/90 hover:text-white group-hover:opacity-100"
                    aria-label={`Clear ${slot.line1} view`}
                  >
                    <X className="h-3 w-3" />
                  </button>
                  <span className="absolute bottom-1 left-1 rounded bg-black/75 px-1.5 py-0.5 text-[9.5px] font-medium text-zinc-200">
                    {slot.line1}
                  </span>
                </>
              ) : (
                <div className="flex flex-col items-center gap-1.5 px-1 text-center">
                  <Paperclip className="h-3.5 w-3.5 text-zinc-400 transition-colors group-hover:text-zinc-200" />
                  <span className="text-[11px] font-medium leading-tight text-zinc-300">
                    {slot.line1}
                    <br />
                    {slot.line2}
                  </span>
                </div>
              )}

              <input
                ref={(el) => {
                  slotInputRefs.current[slot.id] = el;
                }}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  handleSlotFile(slot.id, e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
            </div>
          );
        })}
      </div>

      {/* 3. "@ Reference set +" Pill Button */}
      <div className="relative flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => {
            if (onPickReferenceSet) {
              onPickReferenceSet();
            } else {
              setRefSetMenuOpen((o) => !o);
            }
          }}
          className="inline-flex items-center gap-1.5 rounded-lg border border-[#27272a] bg-[#18181d] px-3 py-1.5 text-[12px] font-medium text-zinc-200 transition-colors hover:border-zinc-600 hover:bg-[#202028]"
        >
          <AtSign className="h-3.5 w-3.5 text-zinc-400" />
          <span>Reference set</span>
          <Plus className="h-3.5 w-3.5 text-zinc-400" />
        </button>

        {Object.keys(referenceViews).length > 0 && (
          <button
            type="button"
            onClick={() => setViews({})}
            className="text-[11px] text-zinc-400 hover:text-zinc-200"
          >
            Clear {Object.keys(referenceViews).length}/4 views
          </button>
        )}

        {refSetMenuOpen && (
          <div className="absolute left-0 right-0 top-10 z-30 flex flex-col gap-1 rounded-xl border border-[#2e2e36] bg-[#16161c] p-2 shadow-2xl">
            <div className="flex items-center justify-between px-1.5 py-0.5 text-[10.5px] font-semibold uppercase tracking-wide text-zinc-400">
              <span>4-View Orthographic Reference Sets</span>
              <button
                type="button"
                onClick={() => setRefSetMenuOpen(false)}
                className="text-zinc-500 hover:text-zinc-300"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <button
              type="button"
              onClick={() => {
                setRefSetMenuOpen(false);
                void handleGenerateMockupViews();
              }}
              className="flex items-center gap-2 rounded-lg bg-violet-600/20 px-2.5 py-1.5 text-left text-[11.5px] font-medium text-violet-200 hover:bg-violet-600/30"
            >
              <Sparkles className="h-3.5 w-3.5 shrink-0 text-violet-400" />
              <span>Synthesize 4-View Turnaround from Current Prompt</span>
            </button>
            {REFERENCE_SET_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => handleApplyReferenceSetPreset(preset)}
                className="flex flex-col rounded-lg px-2.5 py-1.5 text-left transition-colors hover:bg-zinc-800/80"
              >
                <span className="text-[11.5px] font-medium text-zinc-200">{preset.label}</span>
                <span className="truncate text-[10px] text-zinc-400">{preset.prompt}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* 4. Rounded Dark Prompt Box (#18181d, border #27272a) with Inner Mini-Toolbar */}
      <div className="flex flex-col rounded-xl border border-[#27272a] bg-[#18181d] p-3 focus-within:border-zinc-500">
        <textarea
          rows={3}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder={DEFAULT_PROMPT_PLACEHOLDER}
          className="w-full resize-none border-0 bg-transparent text-[12.5px] leading-relaxed text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
        />

        <div className="mt-2 flex items-center justify-between border-t border-[#24242b] pt-2">
          <button
            type="button"
            disabled={generatingMockups}
            onClick={() => void handleGenerateMockupViews()}
            className="inline-flex items-center gap-1.5 rounded-md px-1.5 py-1 text-[11.5px] font-medium text-zinc-400 transition-colors hover:bg-zinc-800 hover:text-zinc-200 disabled:opacity-50"
            title="Auto-populate Front, Left, Back, and Right orthographic reference mockups"
          >
            {generatingMockups ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-violet-400" />
            ) : (
              <ScanEye className="h-3.5 w-3.5 text-zinc-400" />
            )}
            <span>Describe image / Generate 4-View Mockups</span>
          </button>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setRefSetMenuOpen((o) => !o)}
              className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
              title="Browse character & boss prompt presets"
            >
              <ListFilter className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                if (!/t-pose|a-pose/i.test(prompt)) {
                  setPrompt((prev) => `${prev.trim().replace(/\.$/, '')}, neutral T-pose, clean game topology.`);
                }
              }}
              className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
              title="Enhance prompt with game-ready T-pose & clean topology constraints"
            >
              <Wand2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>

      {activeEngine === 'tripo_v3_1' && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-[11px] leading-snug text-emerald-200">
          <span className="font-semibold text-emerald-300">Bare T-Pose Character Lock:</span> Tripo v3.1 always generates a bare character in a strict symmetrical T-pose (weapons, backpacks, capes &amp; armor auto-stripped · &le;60k faces) so hands/fingers &amp; Mixamo rigging stay clean.
        </div>
      )}

      {/* 5. Colors Palette Selector */}
      <div className="relative flex flex-col gap-1.5">
        <div className="flex items-center gap-1.5 text-[12px] font-medium text-zinc-300">
          <span>Colors</span>
          <span
            title="Applies coordinated primary, secondary, and accent material colors to generated gear & garments"
            className="inline-flex cursor-help text-zinc-500"
          >
            <HelpCircle className="h-3.5 w-3.5" />
          </span>
        </div>

        <button
          type="button"
          onClick={() => setPaletteMenuOpen((o) => !o)}
          className="flex w-full items-center justify-between rounded-xl border border-[#27272a] bg-[#18181d] px-3 py-2.5 text-left transition-colors hover:border-zinc-600"
        >
          <span className="flex items-center gap-2.5">
            <Palette className="h-4 w-4 text-zinc-400" />
            <span className="text-[12.5px] text-zinc-300">
              {paletteId === 'keep_current' ? 'Choose a palette' : activePaletteMeta.label}
            </span>
          </span>
          <div className="flex items-center gap-2">
            {paletteId !== 'keep_current' && (
              <span className="flex items-center gap-1">
                {activePaletteMeta.colors.map((hex) => (
                  <span
                    key={hex}
                    className="h-3 w-3 rounded-full border border-white/20"
                    style={{ backgroundColor: hex }}
                  />
                ))}
              </span>
            )}
            <ChevronRight
              className={cn(
                'h-4 w-4 text-zinc-400 transition-transform',
                paletteMenuOpen && 'rotate-90'
              )}
            />
          </div>
        </button>

        {paletteMenuOpen && (
          <div className="absolute left-0 right-0 top-16 z-30 flex flex-col gap-0.5 rounded-xl border border-[#2e2e36] bg-[#16161c] p-1.5 shadow-2xl">
            {COLOR_PALETTES.map((pal) => {
              const selected = pal.id === paletteId;
              return (
                <button
                  key={pal.id}
                  type="button"
                  onClick={() => handleSelectPalette(pal.id)}
                  className={cn(
                    'flex items-center justify-between rounded-lg px-2.5 py-2 text-left text-[12px] transition-colors',
                    selected
                      ? 'bg-violet-600/20 text-white'
                      : 'text-zinc-300 hover:bg-zinc-800/80 hover:text-white'
                  )}
                >
                  <span>{pal.label}</span>
                  <span className="flex items-center gap-1">
                    {pal.colors.map((hex) => (
                      <span
                        key={hex}
                        className="h-3 w-3 rounded-full border border-white/25"
                        style={{ backgroundColor: hex }}
                      />
                    ))}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* 6. Quality, Face Limit (spec.triangleTarget), and Low Poly Rows */}
      <div className="flex flex-col gap-2.5 pt-0.5">
        {/* Quality Row */}
        <div className="relative flex items-center justify-between">
          <div className="flex items-center gap-1.5 text-[12px] font-medium text-zinc-300">
            <span>Quality</span>
            <span
              title="Controls mesh subdivision density, texture baking detail, and target LOD budget"
              className="inline-flex cursor-help text-zinc-500"
            >
              <HelpCircle className="h-3.5 w-3.5" />
            </span>
          </div>

          <button
            type="button"
            onClick={() => setQualityMenuOpen((o) => !o)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#27272a] bg-[#18181d] px-2.5 py-1.5 text-[12px] font-medium text-zinc-200 transition-colors hover:border-zinc-600"
          >
            <Diamond className="h-3.5 w-3.5 text-zinc-400" />
            <span>{activeQualityMeta.label}</span>
            <ChevronRight
              className={cn(
                'h-3.5 w-3.5 text-zinc-400 transition-transform',
                qualityMenuOpen && 'rotate-90'
              )}
            />
          </button>

          {qualityMenuOpen && (
            <div className="absolute right-0 top-9 z-30 w-44 rounded-xl border border-[#2e2e36] bg-[#16161c] p-1 shadow-2xl">
              {QUALITY_OPTIONS.map((q) => (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => handleSelectQuality(q.id)}
                  className={cn(
                    'flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-[12px]',
                    quality === q.id
                      ? 'bg-violet-600/20 text-white'
                      : 'text-zinc-300 hover:bg-zinc-800'
                  )}
                >
                  <span>{q.label}</span>
                  <span className="font-mono text-[10.5px] text-zinc-400">
                    {(q.faceTarget / 1000).toFixed(0)}k
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Face Limit Row -> binds to spec.triangleTarget */}
        <div className="flex items-center gap-2.5">
          <div className="flex shrink-0 items-center gap-1.5 text-[12px] font-medium text-zinc-300">
            <span>Face limit</span>
            <span
              title="Target polygon triangle budget (spec.triangleTarget)"
              className="inline-flex cursor-help text-zinc-500"
            >
              <HelpCircle className="h-3.5 w-3.5" />
            </span>
          </div>

          <div className="flex-1 px-1">
            <Slider
              min={300}
              max={120000}
              step={500}
              value={[spec.triangleTarget || 30000]}
              onValueChange={([v]) => handleFaceLimitSlider(v)}
            />
          </div>

          <input
            type="text"
            inputMode="numeric"
            value={faceLimitInput}
            onChange={(e) => setFaceLimitInput(e.target.value)}
            onBlur={commitFaceLimitText}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                commitFaceLimitText();
              }
            }}
            aria-label="Face limit"
            className="h-8 w-20 shrink-0 rounded-lg border border-[#27272a] bg-[#18181d] px-2 text-right font-mono text-[12px] tabular-nums text-zinc-100 focus:border-violet-500 focus:outline-none"
          />
        </div>

        {/* Low Poly Row */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5 text-[12px] font-medium text-zinc-300">
            <span>Low poly</span>
            <span
              title="Clamps face budget for retro / mobile low-poly stylized topology"
              className="inline-flex cursor-help text-zinc-500"
            >
              <HelpCircle className="h-3.5 w-3.5" />
            </span>
          </div>

          <Switch
            checked={lowPoly}
            onCheckedChange={handleToggleLowPoly}
            aria-label="Low poly mode"
          />
        </div>
      </div>

      {/* 7. Status / Credits Banner (matching Layer.ai banner above CTA) */}
      <div className="flex items-center justify-between gap-2.5 rounded-xl border border-[#27272a] bg-[#16161b] px-3 py-2.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <Link2
            className={cn(
              'h-4 w-4 shrink-0',
              tripoConnected ? 'text-emerald-400' : 'text-zinc-400'
            )}
          />
          <div className="flex min-w-0 flex-col">
            <span className="truncate text-[12px] font-semibold text-zinc-100">
              {tripoConnected ? 'Tripo3D Connected' : 'Local Zero-Cost Engines Ready'}
            </span>
            <span className="truncate text-[11px] text-zinc-400">
              {tripoConnected
                ? typeof tripoCredits === 'number'
                  ? `${tripoCredits.toLocaleString()} cloud units + local procedural engines active.`
                  : 'Cloud Text/4-View -> 3D & local engines active.'
                : 'Connect Tripo3D in Integrations for Cloud Meshes'}
            </span>
          </div>
        </div>

        {onOpenIntegrations && (
          <button
            type="button"
            onClick={onOpenIntegrations}
            className={cn(
              'shrink-0 rounded-lg px-3 py-1.5 text-[11.5px] font-semibold transition-colors',
              tripoConnected
                ? 'border border-emerald-500/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
                : 'bg-[#7c3aed] text-white hover:bg-[#6d28d9]'
            )}
          >
            {tripoConnected ? 'Connected' : 'Integrations'}
          </button>
        )}
      </div>

      {feedbackBanner && (
        <div className="rounded-lg border border-violet-500/35 bg-violet-500/10 px-2.5 py-1.5 text-[11.5px] text-violet-200">
          {feedbackBanner}
        </div>
      )}

      {/* 8. Bottom Primary CTA Row (Reset + Full-Width Electric-Purple "✨ Generate 3D model") */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={handleResetForm}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#27272a] bg-[#18181d] text-zinc-400 transition-colors hover:border-zinc-600 hover:text-zinc-100"
          title="Reset prompt, views, and face limit defaults"
          aria-label="Reset 3D generator form"
        >
          <RotateCcw className="h-4 w-4" />
        </button>

        <button
          type="button"
          disabled={generating}
          onClick={() => void handleDispatchGenerate()}
          className="flex h-10 flex-1 items-center justify-between rounded-xl bg-[#7c3aed] px-3.5 text-[13px] font-semibold text-white shadow-md shadow-violet-950/50 transition-colors hover:bg-[#6d28d9] disabled:cursor-not-allowed disabled:opacity-60"
        >
          <span className="flex items-center gap-2">
            {generating ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Sparkles className="h-4 w-4" />
            )}
            <span>Generate 3D model</span>
          </span>
          <span className="inline-flex items-center gap-1 rounded-md bg-black/25 px-2 py-0.5 font-mono text-[11px] font-medium text-violet-100">
            <span>{activeEngineMeta.costTag}</span>
            <Link2 className="h-3 w-3 opacity-80" />
          </span>
        </button>
      </div>

      {/* 9. Optional Embedded Engine Sub-Card Drawer (TripoGenerateCard, GnmGenerateCard, ScultaForgeCard, TreeGenStudioCard, HumanoitStudioCard) */}
      {embeddedSubCard && (
        <div className="mt-1 flex flex-col gap-2 border-t border-[#24242c] pt-2.5">
          <button
            type="button"
            onClick={() => setSubCardExpanded((o) => !o)}
            className="flex w-full items-center justify-between rounded-lg px-1.5 py-1 text-left text-[11.5px] font-medium text-zinc-300 hover:bg-zinc-900 hover:text-white"
          >
            <span className="inline-flex items-center gap-1.5">
              <SlidersHorizontal className="h-3.5 w-3.5 text-violet-400" />
              <span>{activeEngineMeta.shortLabel} Studio Controls</span>
            </span>
            <ChevronDown
              className={cn(
                'h-3.5 w-3.5 text-zinc-400 transition-transform',
                subCardExpanded && 'rotate-180'
              )}
            />
          </button>

          {subCardExpanded && <div className="pt-0.5">{embeddedSubCard}</div>}
        </div>
      )}
    </div>
  );
};
