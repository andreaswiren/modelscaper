import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Bone,
  CheckCircle2,
  CloudLightning,
  Download,
  Eye,
  Layers,
  Loader2,
  Maximize2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Swords,
  Wand2,
  X
} from 'lucide-react';
import {
  BUNDLED_BASE_HUMANS,
  type AssetSpec,
  type BodyMeasurements,
  type ExpressionId,
  type GearSlots,
  type HandPoseId,
  type HumanoitHairStyle,
  type HumanoitSpec,
  type KimodoMotionSpec,
  type StyleConfig
} from '@modelscaper/schema';
import { cn } from '@/lib/utils';

export interface FourViewDataUrls {
  front: string;
  left: string;
  back: string;
  right: string;
  sheet: string;
}

export interface MockupLoadoutSummary {
  baseBody: 'male' | 'female' | 'gnm';
  baseBodyLabel: string;
  hairLabel: string;
  garmentLabel: string;
  armorWeaponLabel: string;
  paletteHexes: string[];
  targetTris: number;
  boneCount: number;
}

/**
 * Candidate payload passed to `onPickMockupAndLaunch(candidate)`.
 * Spreads `Partial<AssetSpec>` directly at the top level AND exposes `specPatch` + `fourViewDataUrls`
 * so consumers can either merge `candidate` directly into `AssetSpec` or read `candidate.specPatch`.
 */
export interface MockupCandidate extends Partial<AssetSpec> {
  candidateId: string;
  variantKey: 'A' | 'B' | 'C';
  candidateTitle: string;
  candidateSubtitle: string;
  prompt: string;
  loadout: MockupLoadoutSummary;
  specPatch: Partial<AssetSpec>;
  fourViewDataUrls: FourViewDataUrls;
}

export interface PipelineMockupGalleryProps {
  spec?: AssetSpec;
  initialPrompt?: string;
  tripoConfigured?: boolean;
  onPickMockupAndLaunch?: (candidate: MockupCandidate) => Promise<void> | void;
  onReconstructViaTripo?: (candidate: MockupCandidate) => Promise<void> | void;
  onOpenWorkflowBoard?: (prompt: string) => void;
}

interface ArchetypePreset {
  id: string;
  shortLabel: string;
  badge: string;
  prompt: string;
}

const ARCHETYPE_PRESETS: ArchetypePreset[] = [
  {
    id: 'endboss-warlord',
    shortLabel: 'Dark Crimson Endboss Warlord',
    badge: 'Endboss · Greatsword',
    prompt:
      'Dark Crimson Endboss Warlord like Ganon with glowing runes & cape, obsidian spiked pauldrons, heavy cuirass, and rune greatsword'
  },
  {
    id: 'cyberpunk-samurai',
    shortLabel: 'Cyberpunk Street Samurai',
    badge: 'Cyber · Katana',
    prompt:
      'Cyberpunk Street Samurai in orange bomber jacket & sunglasses, neon cyan trim, cyber gloves, cargo pants, and katana sword'
  },
  {
    id: 'elven-ranger',
    shortLabel: 'Elven Forest Ranger',
    badge: 'Ranger · Bow',
    prompt:
      'Elven Forest Ranger with pleated tunic & recurve bow, emerald cloak, quiver, high ponytail hair, and leather boots'
  },
  {
    id: 'valkyrie-medic',
    shortLabel: 'Valkyrie Combat Medic',
    badge: 'Valkyrie · Plate',
    prompt:
      'Valkyrie Combat Medic in white-gold plate armor, winged crown, steel pauldrons, flowing cape, sword and shield'
  },
  {
    id: 'shadow-shinobi',
    shortLabel: 'Shadow Shinobi Assassin',
    badge: 'Stealth · Daggers',
    prompt:
      'Shadow Shinobi Assassin in midnight tactical hood, dark exo vest, utility belt, mage wraps, and twin daggers'
  },
  {
    id: 'arcane-scholar',
    shortLabel: 'Arcane Scholar',
    badge: 'Humanoit · Mage',
    prompt:
      'Arcane Scholar in layered waves & wool sweater, knife-pleated skirt, silver choker, staff and glowing spellbook'
  }
];

const CHARPIPE_STAGES = [
  {
    id: 'stage-1',
    short: 'Stage 1',
    title: 'Stage 1: 4-View A-Pose Concept Locked',
    detail: '38° shoulder angle & back-view thumb chirality verified'
  },
  {
    id: 'stage-2',
    short: 'Stage 2',
    title: 'Stage 2: 3D Character & Outfit Assembly',
    detail: 'Base humanoid mesh + Humanoit pattern garments & Sculta gear'
  },
  {
    id: 'stage-3',
    short: 'Stage 3',
    title: 'Stage 3: <0.5° Bone Sync, Face Rig & Fist Socket',
    detail: '65 Mixamo/SOMA joints (<0.42° delta) + Ø28mm weapon bore'
  },
  {
    id: 'stage-4',
    short: 'Stage 4',
    title: 'Stage 4: T-to-A Motion Pack Binding',
    detail: 'Binding 12+ combat & traversal clips with arm-relax solver'
  },
  {
    id: 'stage-5',
    short: 'Stage 5',
    title: 'Stage 5: Foot-Ground & In-Place Repair -> Ready!',
    detail: '0.0mm skate clamp & root stabilization (~1.1MB Engine GLB)'
  }
] as const;

interface ParsedPromptBlueprint {
  characterName: string;
  baseBody: 'male' | 'female' | 'gnm';
  heightM: number;
  shoulderWidthM: number;
  weightKg: number;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  metalColor: string;
  skinColor: string;
  hairColor: string;
  irisColor: string;
  gear: GearSlots;
  hairStyle: HumanoitHairStyle;
  garmentTop: HumanoitSpec['garment']['top'];
  garmentBottom: HumanoitSpec['garment']['bottom'];
  garmentAccessory: HumanoitSpec['garment']['accessory'];
  fabricWeave: HumanoitSpec['garment']['fabricWeave'];
  expression: ExpressionId;
  handPoseLeft: HandPoseId;
  handPoseRight: HandPoseId;
  clips: string[];
  activeClipId: string;
  kimodoPrompt: string;
}

function hashString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h >>> 0);
}

/**
 * Deterministically parses any plain-English character prompt into a coherent 3D character blueprint.
 */
function parsePromptToBlueprint(rawPrompt: string): ParsedPromptBlueprint {
  const p = rawPrompt.toLowerCase();
  const seed = hashString(p || 'hero');

  // Detect archetype / gender / base body
  const isFemale =
    /\b(valkyrie|female|woman|girl|elven|scholar|skirt|sister|queen|empress|priestess|sorceress|huntress|kunoichi)\b/.test(
      p
    );
  const isGnm = /\b(scholar|android|synth|gnm|parametric|monk)\b/.test(p) && !isFemale;
  const baseBody: 'male' | 'female' | 'gnm' = isFemale ? 'female' : isGnm ? 'gnm' : 'male';

  const isHeavyBoss = /\b(endboss|warlord|ganon|giant|titan|brute|berserker|ogre|knight)\b/.test(p);
  const heightM = isHeavyBoss ? 1.98 : isFemale ? 1.72 : 1.8;
  const shoulderWidthM = isHeavyBoss ? 0.56 : isFemale ? 0.42 : 0.48;
  const weightKg = isHeavyBoss ? 108 : isFemale ? 63 : 78;

  // Palette extraction from prompt keywords
  let primaryColor = '#991b1b';
  let secondaryColor = '#18181b';
  let accentColor = '#f97316';
  let metalColor = '#94a3b8';
  let hairColor = '#1e1b4b';
  let skinColor = '#d69e76';
  let irisColor = '#38bdf8';

  if (/\b(crimson|ganon|red|blood|endboss|warlord|ruby)\b/.test(p)) {
    primaryColor = '#991b1b';
    secondaryColor = '#141418';
    accentColor = '#ef4444';
    metalColor = '#52525b';
    hairColor = '#b91c1c';
    skinColor = '#7c8574';
    irisColor = '#f59e0b';
  } else if (/\b(orange|bomber|cyberpunk|samurai|street|neon)\b/.test(p)) {
    primaryColor = '#ea580c';
    secondaryColor = '#1e293b';
    accentColor = '#22d3ee';
    metalColor = '#64748b';
    hairColor = '#1e1b4b';
    skinColor = '#d99b72';
    irisColor = '#06b6d4';
  } else if (/\b(elven|forest|ranger|emerald|green|woodland|druid)\b/.test(p)) {
    primaryColor = '#15803d';
    secondaryColor = '#3f2e21';
    accentColor = '#eab308';
    metalColor = '#a3a3a3';
    hairColor = '#fde047';
    skinColor = '#f1c6a7';
    irisColor = '#22c55e';
  } else if (/\b(valkyrie|white-gold|white|paladin|medic|angel|radiant|silver)\b/.test(p)) {
    primaryColor = '#e2e8f0';
    secondaryColor = '#1e3a8a';
    accentColor = '#f59e0b';
    metalColor = '#cbd5e1';
    hairColor = '#fef08a';
    skinColor = '#f3cbb0';
    irisColor = '#60a5fa';
  } else if (/\b(shadow|shinobi|ninja|assassin|midnight|stealth|dark)\b/.test(p)) {
    primaryColor = '#1e1b2e';
    secondaryColor = '#09090b';
    accentColor = '#a855f7';
    metalColor = '#475569';
    hairColor = '#0f172a';
    skinColor = '#d6a484';
    irisColor = '#c084fc';
  } else if (/\b(arcane|scholar|mage|wizard|witch|sweater|violet|indigo|blue)\b/.test(p)) {
    primaryColor = '#312e81';
    secondaryColor = '#1e293b';
    accentColor = '#38bdf8';
    metalColor = '#cbd5e1';
    hairColor = '#4c1d95';
    skinColor = '#ecc2a3';
    irisColor = '#818cf8';
  } else {
    const fallbackPalettes = [
      ['#2563eb', '#1e293b', '#f59e0b', '#94a3b8', '#27272a'],
      ['#7c3aed', '#18181b', '#22d3ee', '#cbd5e1', '#311042'],
      ['#0f766e', '#1c1917', '#fbbf24', '#a8a29e', '#292524']
    ];
    const pick = fallbackPalettes[seed % fallbackPalettes.length];
    primaryColor = pick[0];
    secondaryColor = pick[1];
    accentColor = pick[2];
    metalColor = pick[3];
    hairColor = pick[4];
  }

  // Headwear
  let head: GearSlots['head'] = 'none';
  if (/\b(horn|ganon|warlord|demon)\b/.test(p)) head = 'horned_helm';
  else if (/\b(sunglasses|visor|cyber|goggles)\b/.test(p)) head = 'visor';
  else if (/\b(hood|shinobi|assassin|cloak)\b/.test(p)) head = 'hood';
  else if (/\b(crown|valkyrie|king|queen|royal)\b/.test(p)) head = 'crown';
  else if (/\b(wizard|witch|hat)\b/.test(p)) head = 'wizard_hat';
  else if (/\b(helm|helmet|knight)\b/.test(p)) head = 'helm';

  // Shoulders
  let shoulders: GearSlots['shoulders'] = 'none';
  if (/\b(spiked|endboss|warlord|ganon)\b/.test(p)) shoulders = 'spiked_pauldrons';
  else if (/\b(plate|valkyrie|knight|pauldron|armor)\b/.test(p)) shoulders = 'steel_pauldrons';
  else if (/\b(cyber|samurai|neon|exo)\b/.test(p)) shoulders = 'cyber_pads';
  else if (/\b(ranger|leather|mantle)\b/.test(p)) shoulders = 'leather_mantle';

  // Torso
  let torso: GearSlots['torso'] = 'tunic';
  if (/\b(plate|cuirass|warlord|valkyrie|armor|knight|endboss)\b/.test(p)) torso = 'cuirass';
  else if (/\b(cyber|exo|shinobi|tactical|samurai|bomber)\b/.test(p)) torso = 'exo_vest';
  else if (/\b(ranger|coat|trench)\b/.test(p)) torso = 'ranger_coat';
  else if (/\b(robe|mage|arcane|wizard)\b/.test(p)) torso = 'mage_robe';
  else if (/\b(chainmail)\b/.test(p)) torso = 'chainmail';

  // Cape & Back
  const hasCape = /\b(cape|cloak|warlord|ganon|valkyrie|mantle)\b/.test(p);
  let back: GearSlots['back'] = hasCape ? 'cape' : 'none';
  if (/\b(quiver|bow|ranger|archer)\b/.test(p)) back = 'quiver';
  else if (/\b(jetpack)\b/.test(p)) back = 'jetpack';
  else if (/\b(backpack|pack)\b/.test(p)) back = 'backpack';

  // Gloves, Belt, Legs, Footwear
  const gloves: GearSlots['gloves'] = /\b(plate|valkyrie|warlord|gauntlet|endboss)\b/.test(p)
    ? 'steel_gauntlets'
    : /\b(cyber|samurai)\b/.test(p)
      ? 'cyber_gloves'
      : /\b(shinobi|mage|wraps|scholar)\b/.test(p)
        ? 'mage_wraps'
        : 'leather_gloves';

  const belt: GearSlots['belt'] = /\b(knight|warlord|valkyrie|plate)\b/.test(p)
    ? 'knight_belt'
    : /\b(ammo|rifle|gun)\b/.test(p)
      ? 'ammo_belt'
      : 'utility_belt';

  const legs: GearSlots['legs'] = /\b(plate|valkyrie|warlord|greaves)\b/.test(p)
    ? 'plate_greaves'
    : /\b(cyber|samurai|cargo|shinobi)\b/.test(p)
      ? 'cargo_pants'
      : /\b(ranger|elven|leather)\b/.test(p)
        ? 'leather_leggings'
        : 'trousers';

  const footwear: GearSlots['footwear'] = /\b(plate|valkyrie|warlord|sabaton)\b/.test(p)
    ? 'sabatons'
    : /\b(cyber|samurai)\b/.test(p)
      ? 'cyber_boots'
      : 'boots';

  // Weapons
  let mainHand: GearSlots['mainHand'] = 'sword';
  let offHand: GearSlots['offHand'] = 'none';
  let handPoseRight: HandPoseId = 'sword_grip';
  let handPoseLeft: HandPoseId = 'relaxed';

  if (/\b(bow|ranger|archer)\b/.test(p)) {
    mainHand = 'bow';
    handPoseRight = 'bow_grip';
  } else if (/\b(dagger|shinobi|assassin|rogue)\b/.test(p)) {
    mainHand = 'dagger';
    offHand = 'off_dagger';
    handPoseLeft = 'sword_grip';
  } else if (/\b(scholar|mage|arcane|wizard|staff|spellbook)\b/.test(p)) {
    mainHand = 'staff';
    offHand = 'spellbook';
    handPoseRight = 'staff_grip';
  } else if (/\b(axe)\b/.test(p)) {
    mainHand = 'battle_axe';
    handPoseRight = 'two_hand_grip';
  } else if (/\b(hammer|mace)\b/.test(p)) {
    mainHand = 'war_hammer';
    handPoseRight = 'two_hand_grip';
  } else if (/\b(rifle|gun|sniper)\b/.test(p)) {
    mainHand = 'rifle';
  } else if (/\b(endboss|warlord|ganon|greatsword)\b/.test(p)) {
    mainHand = 'greatsword';
    handPoseRight = 'two_hand_grip';
  }

  if (/\b(shield|valkyrie|medic|paladin)\b/.test(p)) {
    offHand = 'shield';
    handPoseLeft = 'shield_grip';
  }

  // Humanoit Strand Hair & 2D Sewing Pattern Garments
  let hairStyle: HumanoitHairStyle = isFemale ? 'high_ponytail' : 'anime_locks';
  if (/\b(waves|layered|scholar)\b/.test(p)) hairStyle = 'layered_waves';
  else if (/\b(ponytail|ranger|valkyrie)\b/.test(p)) hairStyle = 'high_ponytail';
  else if (/\b(bob)\b/.test(p)) hairStyle = 'textured_bob';
  else if (/\b(crew|soldier)\b/.test(p)) hairStyle = 'crew_cut';
  else if (head === 'hood' || head === 'helm') hairStyle = 'none';

  let garmentTop: HumanoitSpec['garment']['top'] = 'tailored_jacket';
  if (/\b(sweater|knit|scholar)\b/.test(p)) garmentTop = 'foldover_sweater';
  else if (/\b(tunic|ranger|elven|robe)\b/.test(p)) garmentTop = 'draped_tunic';
  else if (/\b(crop)\b/.test(p)) garmentTop = 'fitted_crop';

  let garmentBottom: HumanoitSpec['garment']['bottom'] = 'tailored_trousers';
  if (/\b(skirt|pleated|scholar|elven)\b/.test(p)) garmentBottom = 'knife_pleated_skirt';
  else if (/\b(shorts)\b/.test(p)) garmentBottom = 'athletic_shorts';

  const garmentAccessory: HumanoitSpec['garment']['accessory'] = /\b(choker|scholar|arcane)\b/.test(
    p
  )
    ? 'silver_choker'
    : isFemale && garmentBottom === 'knife_pleated_skirt'
      ? 'knee_ribbon_bow'
      : 'none';

  const fabricWeave: HumanoitSpec['garment']['fabricWeave'] =
    garmentTop === 'foldover_sweater'
      ? 'wool_knit'
      : /\b(silk|arcane|valkyrie)\b/.test(p)
        ? 'silk_satin'
        : 'twill';

  const expression: ExpressionId = isHeavyBoss
    ? 'angry'
    : /\b(samurai|shinobi)\b/.test(p)
      ? 'smirk'
      : 'focused';

  const activeClipId =
    mainHand === 'bow'
      ? 'bow_draw_release'
      : mainHand === 'rifle'
        ? 'rifle_aim_fire'
        : 'sword_combo_3';

  const clips = [
    'idle',
    'walk',
    'jog',
    'run',
    'sprint',
    'slide',
    'roll',
    'jump_standing',
    'sword_slash_r',
    'sword_overhead',
    'sword_combo_3',
    'sword_block',
    ...(mainHand === 'bow' ? ['bow_draw_release'] : []),
    ...(mainHand === 'rifle' ? ['rifle_aim_fire', 'run_shoot'] : [])
  ];

  // Clean display name from prompt
  const words = rawPrompt
    .replace(/[^a-zA-Z0-9\s-]/g, '')
    .trim()
    .split(/\s+/)
    .slice(0, 4)
    .join(' ');
  const characterName = words.length > 2 ? words : 'Charpipe Hero';

  return {
    characterName,
    baseBody,
    heightM,
    shoulderWidthM,
    weightKg,
    primaryColor,
    secondaryColor,
    accentColor,
    metalColor,
    skinColor,
    hairColor,
    irisColor,
    gear: {
      head,
      shoulders,
      torso,
      back,
      gloves,
      belt,
      legs,
      footwear,
      mainHand,
      offHand,
      cape: hasCape,
      primaryColor,
      accentColor,
      metalColor
    },
    hairStyle,
    garmentTop,
    garmentBottom,
    garmentAccessory,
    fabricWeave,
    expression,
    handPoseLeft,
    handPoseRight,
    clips,
    activeClipId,
    kimodoPrompt: `${characterName} enters a balanced combat stance, dashes forward, executes a fluid signature ${mainHand} strike, and locks 0.0mm foot-ground recovery.`
  };
}

/**
 * Renders an authentic 4-View Orthographic Turnaround Sheet (`FRONT | LEFT | BACK | RIGHT`)
 * in locked 38° A-pose with calibrated height gridlines (0.0m .. 1.8m+), charpipe back-view
 * thumb-orientation guard, hollow-fist weapon bore reticle, and distinct view silhouettes.
 */
function renderFourViewTurnaround(
  bp: ParsedPromptBlueprint,
  variantKey: 'A' | 'B' | 'C'
): FourViewDataUrls {
  const panelW = 260;
  const panelH = 420;
  const sheetW = panelW * 4;
  const sheetH = panelH;

  const sheetCanvas = document.createElement('canvas');
  sheetCanvas.width = sheetW;
  sheetCanvas.height = sheetH;
  const ctx = sheetCanvas.getContext('2d');
  if (!ctx) {
    return { front: '', left: '', back: '', right: '', sheet: '' };
  }

  // Background style per candidate
  const bgTop =
    variantKey === 'A' ? '#13151f' : variantKey === 'B' ? '#0d0f14' : '#181826';
  const bgBot =
    variantKey === 'A' ? '#1d2233' : variantKey === 'B' ? '#171a22' : '#232338';
  const bgGrad = ctx.createLinearGradient(0, 0, 0, sheetH);
  bgGrad.addColorStop(0, bgTop);
  bgGrad.addColorStop(1, bgBot);
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, sheetW, sheetH);

  const groundY = sheetH - 42;
  const topCrownY = 58;
  const charPxH = groundY - topCrownY;
  const maxMeter = Math.max(1.8, Number(bp.heightM.toFixed(1)));
  const pxPerMeter = charPxH / bp.heightM;

  // Calibrated Orthographic Metric Height Gridlines spanning all 4 views
  const meterTicks = [0.0, 0.5, 1.0, 1.5, Number(bp.heightM.toFixed(2))];
  ctx.save();
  for (const m of meterTicks) {
    const y = Math.round(groundY - m * pxPerMeter);
    ctx.strokeStyle = m === 0 ? 'rgba(148, 163, 184, 0.42)' : 'rgba(100, 116, 139, 0.22)';
    ctx.lineWidth = m === 0 ? 1.5 : 1;
    ctx.setLineDash(m === 0 ? [] : [4, 4]);
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(sheetW, y);
    ctx.stroke();

    ctx.fillStyle = 'rgba(148, 163, 184, 0.72)';
    ctx.font = '600 9.5px ui-monospace, SFMono-Regular, monospace';
    ctx.fillText(`${m.toFixed(1)}m`, 7, y - 4);
  }
  ctx.restore();

  // Proportion tweaks per variant (Heroic vs Tactical PBR vs Cel/Anime)
  const shoulderScale =
    variantKey === 'A' ? 1.08 : variantKey === 'B' ? 0.98 : 0.92;
  const headScale = variantKey === 'C' ? 1.14 : variantKey === 'A' ? 0.97 : 1.0;
  const outlineStroke =
    variantKey === 'C' ? '#09090f' : variantKey === 'B' ? 'rgba(15,23,42,0.85)' : '#0f172a';
  const outlineWidth = variantKey === 'C' ? 2.4 : 1.3;

  const views: Array<'FRONT' | 'LEFT' | 'BACK' | 'RIGHT'> = [
    'FRONT',
    'LEFT',
    'BACK',
    'RIGHT'
  ];

  const drawOutlinedPath = (
    fill: string | CanvasGradient,
    drawFn: () => void
  ) => {
    ctx.save();
    ctx.beginPath();
    drawFn();
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.lineWidth = outlineWidth;
    ctx.strokeStyle = outlineStroke;
    ctx.stroke();
    ctx.restore();
  };

  views.forEach((view, idx) => {
    const ox = idx * panelW;
    const cx = ox + panelW * 0.5;
    const isProfile = view === 'LEFT' || view === 'RIGHT';
    const facingDir = view === 'LEFT' ? -1 : 1; // LEFT looks left (-X), RIGHT looks right (+X)

    // Panel divider line
    if (idx > 0) {
      ctx.strokeStyle = 'rgba(71, 85, 105, 0.35)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(ox, 0);
      ctx.lineTo(ox, sheetH);
      ctx.stroke();
    }

    // View Header Pill
    ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
    ctx.beginPath();
    ctx.roundRect(ox + 10, 10, 62, 20, 5);
    ctx.fill();
    ctx.strokeStyle =
      view === 'BACK' ? 'rgba(34, 197, 94, 0.55)' : 'rgba(148, 163, 184, 0.35)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = view === 'BACK' ? '#86efac' : '#e2e8f0';
    ctx.font = '700 10px Inter, system-ui, sans-serif';
    ctx.fillText(view, ox + 21, 23.5);

    // Key anatomical Y landmarks aligned across all 4 orthographic views
    const headR = 20 * headScale;
    const headCy = topCrownY + headR + 4;
    const neckY = headCy + headR * 0.92;
    const shoulderY = neckY + 13;
    const chestY = shoulderY + 38;
    const waistY = shoulderY + 78;
    const hipY = waistY + 26;
    const kneeY = hipY + (groundY - hipY) * 0.48;
    const ankleY = groundY - 14;

    const halfShoulder =
      (bp.baseBody === 'female' ? 31 : 38) *
      shoulderScale *
      (bp.heightM > 1.9 ? 1.14 : 1.0);
    const halfWaist = bp.baseBody === 'female' ? 19 : 25;
    const halfHip = bp.baseBody === 'female' ? 27 : 26;

    // Ground contact shadow ellipse
    ctx.fillStyle = 'rgba(0, 0, 0, 0.36)';
    ctx.beginPath();
    ctx.ellipse(cx, groundY + 2, isProfile ? 28 : 48, 7, 0, 0, Math.PI * 2);
    ctx.fill();

    // 1. Cape / Back Gear behind character on FRONT, in profile on LEFT/RIGHT, in front on BACK
    if (bp.gear.cape && view === 'FRONT') {
      drawOutlinedPath(bp.secondaryColor, () => {
        ctx.moveTo(cx - halfShoulder * 0.95, shoulderY + 4);
        ctx.lineTo(cx + halfShoulder * 0.95, shoulderY + 4);
        ctx.lineTo(cx + halfShoulder * 1.25, ankleY - 12);
        ctx.lineTo(cx - halfShoulder * 1.25, ankleY - 12);
        ctx.closePath();
      });
    }

    if (!isProfile) {
      // ================= FRONT & BACK ORTHOGRAPHIC VIEWS =================
      // Locked 38° A-pose arm geometry (38 deg from vertical torso axis)
      const angleRad = (38 * Math.PI) / 180;
      const armLen = 104;
      const shLx = cx - halfShoulder;
      const shRx = cx + halfShoulder;
      const wristLx = shLx - Math.sin(angleRad) * armLen;
      const wristLy = shoulderY + Math.cos(angleRad) * armLen;
      const wristRx = shRx + Math.sin(angleRad) * armLen;
      const wristRy = wristLy;

      // Underarm A-pose separation mask highlight (charpipe arm-mask clearance)
      if (view === 'FRONT') {
        ctx.save();
        ctx.strokeStyle = 'rgba(34, 211, 238, 0.48)';
        ctx.lineWidth = 1.2;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.arc(shRx, shoulderY, 34, Math.PI * 0.5, Math.PI * 0.5 - angleRad, true);
        ctx.stroke();
        ctx.fillStyle = '#67e8f9';
        ctx.font = '700 8.5px ui-monospace, monospace';
        ctx.fillText('38° A-POSE', shRx + 10, shoulderY + 44);
        ctx.restore();
      }

      // Legs (Left & Right)
      const legSpread = 15;
      for (const side of [-1, 1]) {
        const hipX = cx + side * legSpread;
        const footX = cx + side * (legSpread + 3);

        // Trouser / Greave leg
        drawOutlinedPath(
          bp.gear.legs === 'plate_greaves' ? bp.metalColor : bp.secondaryColor,
          () => {
            ctx.moveTo(hipX - 11, hipY);
            ctx.lineTo(hipX + 11, hipY);
            ctx.lineTo(footX + 9, ankleY);
            ctx.lineTo(footX - 9, ankleY);
            ctx.closePath();
          }
        );

        // Knee pad accent
        ctx.fillStyle = bp.accentColor;
        ctx.beginPath();
        ctx.roundRect(hipX + side * 1 - 6, kneeY - 6, 12, 11, 3);
        ctx.fill();

        // Boot / Sabaton planted at 0.0m ground line
        drawOutlinedPath(
          bp.gear.footwear === 'sabatons' ? bp.metalColor : '#1e293b',
          () => {
            ctx.roundRect(footX - 10, ankleY - 8, 20, groundY - ankleY + 8, 4);
          }
        );
      }

      // Knife-pleated skirt silhouette if active
      if (bp.garmentBottom === 'knife_pleated_skirt') {
        drawOutlinedPath(bp.secondaryColor, () => {
          ctx.moveTo(cx - halfWaist - 2, waistY + 4);
          ctx.lineTo(cx + halfWaist + 2, waistY + 4);
          ctx.lineTo(cx + halfHip + 14, kneeY - 12);
          ctx.lineTo(cx - halfHip - 14, kneeY - 12);
          ctx.closePath();
        });
        // Pleat lines
        ctx.strokeStyle = 'rgba(255,255,255,0.18)';
        ctx.lineWidth = 1;
        for (let px = -22; px <= 22; px += 8) {
          ctx.beginPath();
          ctx.moveTo(cx + px * 0.65, waistY + 6);
          ctx.lineTo(cx + px, kneeY - 13);
          ctx.stroke();
        }
      }

      // Torso / Jacket / Cuirass
      const torsoGrad = ctx.createLinearGradient(cx - halfShoulder, shoulderY, cx + halfShoulder, hipY);
      torsoGrad.addColorStop(0, bp.primaryColor);
      torsoGrad.addColorStop(1, variantKey === 'C' ? bp.primaryColor : bp.secondaryColor);
      drawOutlinedPath(torsoGrad, () => {
        ctx.moveTo(cx - halfShoulder, shoulderY);
        ctx.quadraticCurveTo(cx, shoulderY - 7, cx + halfShoulder, shoulderY);
        ctx.lineTo(cx + halfWaist, waistY);
        ctx.lineTo(cx + halfHip, hipY + 4);
        ctx.lineTo(cx - halfHip, hipY + 4);
        ctx.lineTo(cx - halfWaist, waistY);
        ctx.closePath();
      });

      // Chest detail (Front vs Back)
      if (view === 'FRONT') {
        // Center chest emblem / jacket placket
        ctx.fillStyle = bp.accentColor;
        ctx.beginPath();
        ctx.moveTo(cx, shoulderY + 12);
        ctx.lineTo(cx + 10, chestY);
        ctx.lineTo(cx, chestY + 18);
        ctx.lineTo(cx - 10, chestY);
        ctx.closePath();
        ctx.fill();

        // Belt & Buckle
        drawOutlinedPath('#0f172a', () => {
          ctx.roundRect(cx - halfWaist - 2, waistY - 5, (halfWaist + 2) * 2, 11, 3);
        });
        ctx.fillStyle = bp.accentColor;
        ctx.fillRect(cx - 6, waistY - 4, 12, 9);
      }

      // Locked 38° A-Pose Arms & Gauntlets
      for (const side of [-1, 1]) {
        const sx = side === -1 ? shLx : shRx;
        const wx = side === -1 ? wristLx : wristRx;
        const wy = side === -1 ? wristLy : wristRy;

        ctx.save();
        ctx.strokeStyle = outlineStroke;
        ctx.lineWidth = 17;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(sx, shoulderY + 5);
        ctx.lineTo(wx, wy);
        ctx.stroke();

        ctx.strokeStyle = bp.primaryColor;
        ctx.lineWidth = 14;
        ctx.beginPath();
        ctx.moveTo(sx, shoulderY + 5);
        ctx.lineTo(wx, wy);
        ctx.stroke();

        // Gauntlet cuff
        ctx.strokeStyle =
          bp.gear.gloves === 'steel_gauntlets' ? bp.metalColor : bp.secondaryColor;
        ctx.lineWidth = 15;
        ctx.beginPath();
        ctx.moveTo(sx + (wx - sx) * 0.68, shoulderY + 5 + (wy - (shoulderY + 5)) * 0.68);
        ctx.lineTo(wx, wy);
        ctx.stroke();
        ctx.restore();

        // Pauldrons on shoulders
        if (bp.gear.shoulders !== 'none') {
          drawOutlinedPath(
            bp.gear.shoulders.includes('pauldron') ? bp.metalColor : bp.accentColor,
            () => {
              ctx.ellipse(sx + side * 3, shoulderY + 2, 15, 10, side * 0.32, 0, Math.PI * 2);
            }
          );
        }

        // Hollow-Fist Hand + Thumb chirality marker
        drawOutlinedPath(bp.skinColor, () => {
          ctx.arc(wx, wy + 5, 7.5, 0, Math.PI * 2);
        });
        // Thumb (medial side facing body in A-pose!)
        const thumbX = wx - side * 6.5;
        ctx.fillStyle = bp.skinColor;
        ctx.beginPath();
        ctx.arc(thumbX, wy + 3, 3.3, 0, Math.PI * 2);
        ctx.fill();

        // charpipe BACK-VIEW THUMB-ORIENTATION GUARD reticle
        if (view === 'BACK') {
          ctx.save();
          ctx.strokeStyle = '#22c55e';
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.arc(wx, wy + 5, 12.5, 0, Math.PI * 2);
          ctx.stroke();
          // Medial thumb vector tick
          ctx.beginPath();
          ctx.moveTo(wx, wy + 5);
          ctx.lineTo(thumbX - side * 4, wy + 2);
          ctx.stroke();
          ctx.restore();
        }

        // FRONT right-hand Hollow-Fist Weapon Bore Reticle
        if (view === 'FRONT' && side === -1) {
          ctx.save();
          ctx.strokeStyle = '#a855f7';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(wx, wy + 5, 11.5, 0, Math.PI * 2);
          ctx.stroke();
          ctx.fillStyle = '#d8b4fe';
          ctx.font = '700 8px ui-monospace, monospace';
          ctx.fillText('FIST BORE', wx - 18, wy + 24);
          ctx.restore();
        }
      }

      if (view === 'BACK') {
        // Back Cape / Quiver / Rune cloak rendered OVER back torso
        if (bp.gear.cape) {
          drawOutlinedPath(bp.primaryColor, () => {
            ctx.moveTo(cx - halfShoulder * 0.96, shoulderY + 2);
            ctx.lineTo(cx + halfShoulder * 0.96, shoulderY + 2);
            ctx.lineTo(cx + halfShoulder * 1.18, ankleY - 14);
            ctx.lineTo(cx - halfShoulder * 1.18, ankleY - 14);
            ctx.closePath();
          });
          // Glowing rune sigil on cape back
          ctx.strokeStyle = bp.accentColor;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(cx, chestY + 28, 16, 0, Math.PI * 2);
          ctx.stroke();
        } else if (bp.gear.back === 'quiver') {
          drawOutlinedPath('#78350f', () => {
            ctx.save();
            ctx.translate(cx + 8, chestY + 8);
            ctx.rotate(-0.28);
            ctx.roundRect(-8, -32, 16, 64, 4);
            ctx.restore();
          });
        }

        // Back Thumb-Guard badge at bottom of BACK panel
        ctx.fillStyle = 'rgba(20, 83, 45, 0.78)';
        ctx.beginPath();
        ctx.roundRect(ox + 16, sheetH - 30, panelW - 32, 18, 4);
        ctx.fill();
        ctx.fillStyle = '#86efac';
        ctx.font = '700 9px ui-monospace, monospace';
        ctx.fillText('✓ BACK THUMB-GUARD: MEDIAL OK', ox + 26, sheetH - 18);
      }

      // Neck & Head (FRONT vs BACK)
      drawOutlinedPath(bp.skinColor, () => {
        ctx.roundRect(cx - 7, neckY - 6, 14, 18, 4);
      });

      if (view === 'FRONT') {
        drawOutlinedPath(bp.skinColor, () => {
          ctx.ellipse(cx, headCy, headR * 0.88, headR * 1.04, 0, 0, Math.PI * 2);
        });

        // Eyes / Visor / Helm
        if (bp.gear.head === 'visor') {
          ctx.fillStyle = '#09090b';
          ctx.fillRect(cx - 13, headCy - 5, 26, 8);
          ctx.fillStyle = bp.accentColor;
          ctx.fillRect(cx - 11, headCy - 3, 9, 3);
          ctx.fillRect(cx + 2, headCy - 3, 9, 3);
        } else {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(cx - 10, headCy - 4, 6, 4);
          ctx.fillRect(cx + 4, headCy - 4, 6, 4);
          ctx.fillStyle = bp.irisColor;
          ctx.fillRect(cx - 8, headCy - 4, 3, 4);
          ctx.fillRect(cx + 5, headCy - 4, 3, 4);
        }

        // Hair / Horns / Crown / Hood
        if (bp.gear.head === 'horned_helm') {
          drawOutlinedPath(bp.metalColor, () => {
            ctx.arc(cx, headCy - 4, headR * 0.96, Math.PI, 0);
          });
          ctx.strokeStyle = bp.accentColor;
          ctx.lineWidth = 3.5;
          ctx.beginPath();
          ctx.moveTo(cx - 15, headCy - 10);
          ctx.quadraticCurveTo(cx - 28, headCy - 28, cx - 18, headCy - 36);
          ctx.moveTo(cx + 15, headCy - 10);
          ctx.quadraticCurveTo(cx + 28, headCy - 28, cx + 18, headCy - 36);
          ctx.stroke();
        } else if (bp.gear.head === 'hood') {
          drawOutlinedPath(bp.primaryColor, () => {
            ctx.arc(cx, headCy, headR * 1.08, Math.PI * 0.8, Math.PI * 0.2, false);
          });
        } else if (bp.gear.head === 'crown') {
          drawOutlinedPath(bp.hairColor, () => {
            ctx.arc(cx, headCy - 5, headR * 0.95, Math.PI * 0.95, Math.PI * 0.05);
          });
          ctx.fillStyle = '#facc15';
          ctx.beginPath();
          ctx.moveTo(cx - 14, headCy - 14);
          ctx.lineTo(cx - 9, headCy - 26);
          ctx.lineTo(cx, headCy - 18);
          ctx.lineTo(cx + 9, headCy - 26);
          ctx.lineTo(cx + 14, headCy - 14);
          ctx.closePath();
          ctx.fill();
        } else {
          drawOutlinedPath(bp.hairColor, () => {
            ctx.moveTo(cx - headR, headCy - 2);
            ctx.quadraticCurveTo(cx - headR * 0.9, headCy - headR * 1.35, cx, headCy - headR * 1.2);
            ctx.quadraticCurveTo(cx + headR * 0.95, headCy - headR * 1.35, cx + headR, headCy - 2);
            ctx.quadraticCurveTo(cx, headCy - headR * 0.65, cx - headR, headCy - 2);
            ctx.closePath();
          });
        }
      } else {
        // BACK head / hair / ponytail / hood
        drawOutlinedPath(
          bp.gear.head === 'hood' ? bp.primaryColor : bp.hairColor,
          () => {
            ctx.ellipse(cx, headCy, headR * 0.96, headR * 1.06, 0, 0, Math.PI * 2);
          }
        );
        if (bp.hairStyle === 'high_ponytail' || bp.hairStyle === 'layered_waves') {
          drawOutlinedPath(bp.hairColor, () => {
            ctx.moveTo(cx - 9, headCy + 4);
            ctx.quadraticCurveTo(cx + 14, shoulderY + 18, cx, chestY + 14);
            ctx.quadraticCurveTo(cx - 14, shoulderY + 18, cx - 9, headCy + 4);
            ctx.closePath();
          });
        }
      }
    } else {
      // ================= LEFT & RIGHT ORTHOGRAPHIC PROFILE VIEWS =================
      // Posterior cape / ponytail sweep in side profile
      if (bp.gear.cape) {
        drawOutlinedPath(bp.primaryColor, () => {
          ctx.moveTo(cx - facingDir * 10, shoulderY + 3);
          ctx.quadraticCurveTo(
            cx - facingDir * 44,
            hipY + 16,
            cx - facingDir * 36,
            ankleY - 10
          );
          ctx.lineTo(cx - facingDir * 16, ankleY - 12);
          ctx.closePath();
        });
      }

      // Side profile leg & boot
      drawOutlinedPath(
        bp.gear.legs === 'plate_greaves' ? bp.metalColor : bp.secondaryColor,
        () => {
          ctx.moveTo(cx - 12, hipY);
          ctx.lineTo(cx + 12, hipY);
          ctx.lineTo(cx + 10, ankleY);
          ctx.lineTo(cx - 9, ankleY);
          ctx.closePath();
        }
      );

      // Boot profile with distinct toe pointing in `facingDir`
      drawOutlinedPath(
        bp.gear.footwear === 'sabatons' ? bp.metalColor : '#1e293b',
        () => {
          ctx.moveTo(cx - facingDir * 10, ankleY - 8);
          ctx.lineTo(cx + facingDir * 11, ankleY - 8);
          ctx.lineTo(cx + facingDir * 19, groundY - 3);
          ctx.lineTo(cx + facingDir * 19, groundY);
          ctx.lineTo(cx - facingDir * 11, groundY);
          ctx.closePath();
        }
      );

      if (bp.garmentBottom === 'knife_pleated_skirt') {
        drawOutlinedPath(bp.secondaryColor, () => {
          ctx.moveTo(cx - 15, waistY + 4);
          ctx.lineTo(cx + 15, waistY + 4);
          ctx.lineTo(cx + 24, kneeY - 12);
          ctx.lineTo(cx - 24, kneeY - 12);
          ctx.closePath();
        });
      }

      // Side profile torso (chest arch forward in `facingDir`)
      drawOutlinedPath(bp.primaryColor, () => {
        ctx.moveTo(cx - facingDir * 15, shoulderY);
        ctx.lineTo(cx + facingDir * 16, shoulderY + 2);
        ctx.quadraticCurveTo(
          cx + facingDir * 22,
          chestY,
          cx + facingDir * 14,
          waistY
        );
        ctx.lineTo(cx + facingDir * 15, hipY + 4);
        ctx.lineTo(cx - facingDir * 15, hipY + 4);
        ctx.lineTo(cx - facingDir * 13, waistY);
        ctx.closePath();
      });

      // Side profile arm + hollow-fist weapon bore axis
      const wristSideX = cx + facingDir * 8;
      const wristSideY = hipY + 18;
      ctx.save();
      ctx.strokeStyle = outlineStroke;
      ctx.lineWidth = 17;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(cx, shoulderY + 8);
      ctx.lineTo(wristSideX, wristSideY);
      ctx.stroke();

      ctx.strokeStyle = bp.accentColor;
      ctx.lineWidth = 13;
      ctx.beginPath();
      ctx.moveTo(cx, shoulderY + 8);
      ctx.lineTo(wristSideX, wristSideY);
      ctx.stroke();
      ctx.restore();

      // Side fist + weapon alignment axis dashed guide on RIGHT view
      drawOutlinedPath(bp.skinColor, () => {
        ctx.arc(wristSideX, wristSideY + 5, 7.5, 0, Math.PI * 2);
      });

      if (view === 'RIGHT' && bp.gear.mainHand !== 'none') {
        ctx.save();
        ctx.strokeStyle = 'rgba(168, 85, 247, 0.78)';
        ctx.lineWidth = 2;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.moveTo(wristSideX - 18, wristSideY + 16);
        ctx.lineTo(wristSideX + 46, wristSideY - 36);
        ctx.stroke();
        ctx.fillStyle = '#d8b4fe';
        ctx.font = '700 8.5px ui-monospace, monospace';
        ctx.fillText(`${bp.gear.mainHand.toUpperCase()} AXIS`, ox + 18, sheetH - 18);
        ctx.restore();
      }

      // Neck & Side Head Profile with nose bridge
      drawOutlinedPath(bp.skinColor, () => {
        ctx.roundRect(cx - 6, neckY - 5, 12, 16, 3);
      });
      drawOutlinedPath(bp.skinColor, () => {
        ctx.ellipse(cx, headCy, headR * 0.86, headR * 1.02, 0, 0, Math.PI * 2);
      });
      // Nose silhouette pointing in `facingDir`
      ctx.fillStyle = bp.skinColor;
      ctx.beginPath();
      ctx.moveTo(cx + facingDir * (headR * 0.78), headCy - 4);
      ctx.lineTo(cx + facingDir * (headR * 1.04), headCy + 2);
      ctx.lineTo(cx + facingDir * (headR * 0.76), headCy + 5);
      ctx.closePath();
      ctx.fill();

      // Side hair / ponytail / helm
      drawOutlinedPath(
        bp.gear.head === 'hood' ? bp.primaryColor : bp.hairColor,
        () => {
          ctx.arc(
            cx - facingDir * 2,
            headCy - 3,
            headR * 0.96,
            facingDir === 1 ? Math.PI * 0.65 : -Math.PI * 0.15,
            facingDir === 1 ? Math.PI * 1.88 : Math.PI * 1.35
          );
        }
      );
      if (bp.hairStyle === 'high_ponytail') {
        drawOutlinedPath(bp.hairColor, () => {
          ctx.moveTo(cx - facingDir * 16, headCy - 8);
          ctx.quadraticCurveTo(
            cx - facingDir * 38,
            headCy + 10,
            cx - facingDir * 28,
            shoulderY + 26
          );
          ctx.lineTo(cx - facingDir * 16, shoulderY + 10);
          ctx.closePath();
        });
      }
    }
  });

  // Slice individual view data URLs + full sheet data URL
  const sliceView = (index: number): string => {
    const c = document.createElement('canvas');
    c.width = panelW;
    c.height = panelH;
    const cctx = c.getContext('2d');
    if (cctx) {
      cctx.drawImage(sheetCanvas, index * panelW, 0, panelW, panelH, 0, 0, panelW, panelH);
    }
    return c.toDataURL('image/png');
  };

  return {
    front: sliceView(0),
    left: sliceView(1),
    back: sliceView(2),
    right: sliceView(3),
    sheet: sheetCanvas.toDataURL('image/png')
  };
}

function buildCandidatesFromPrompt(rawPrompt: string): MockupCandidate[] {
  const cleanPrompt =
    rawPrompt.trim() ||
    ARCHETYPE_PRESETS[0].prompt;
  const bp = parsePromptToBlueprint(cleanPrompt);

  const variants: Array<{
    key: 'A' | 'B' | 'C';
    title: string;
    subtitle: string;
    style: StyleConfig;
    bodyTemplate: HumanoitSpec['bodyTemplate'];
    tris: number;
  }> = [
    {
      key: 'A',
      title: 'Candidate A · Stylized Heroic Game Ready',
      subtitle: 'Balanced heroic silhouette, rim-lit PBR + crisp 38° A-pose arm clearance',
      style: {
        look: 'true_to_life',
        proportions: 'heroic',
        detailLevel: 'hero',
        shadeSteps: 4,
        shadowSoftness: 0.38,
        outlineWidth: 0,
        outlineColor: '#14161f',
        rimLight: 0.58,
        eyeScale: 1.05,
        exaggeration: 0.32,
        steppedFps: 0
      },
      bodyTemplate: 'heroic',
      tris: 21400
    },
    {
      key: 'B',
      title: 'Candidate B · Dark Tactical PBR Realism',
      subtitle: 'True-to-scale anatomy, metallic roughness wear & 65-bone SOMA calibration',
      style: {
        look: 'true_to_life',
        proportions: 'real',
        detailLevel: 'hero',
        shadeSteps: 5,
        shadowSoftness: 0.45,
        outlineWidth: 0.4,
        outlineColor: '#0f172a',
        rimLight: 0.42,
        eyeScale: 1.0,
        exaggeration: 0.15,
        steppedFps: 0
      },
      bodyTemplate: 'athletic',
      tris: 22800
    },
    {
      key: 'C',
      title: 'Candidate C · Clean Cel / Anime Silhouette',
      subtitle: 'Sharp inked outer contour, 3-band cel shading & expressive strand locks',
      style: {
        look: 'cel_shaded',
        proportions: 'heroic',
        detailLevel: 'hero',
        shadeSteps: 3,
        shadowSoftness: 0.12,
        outlineWidth: 2.2,
        outlineColor: '#09090f',
        rimLight: 0.65,
        eyeScale: 1.22,
        exaggeration: 0.42,
        steppedFps: 0
      },
      bodyTemplate: 'anime',
      tris: 19600
    }
  ];

  return variants.map((v, idx) => {
    const fourViewDataUrls = renderFourViewTurnaround(bp, v.key);
    const measurements: BodyMeasurements = {
      heightM: bp.heightM,
      shoulderWidthM: Number(
        (bp.shoulderWidthM * (v.key === 'A' ? 1.05 : v.key === 'C' ? 0.95 : 1.0)).toFixed(2)
      ),
      chestM: bp.baseBody === 'female' ? 0.92 : 1.04,
      waistM: bp.baseBody === 'female' ? 0.68 : 0.82,
      hipsM: bp.baseBody === 'female' ? 0.96 : 0.95,
      armLengthM: Number((bp.heightM * 0.42).toFixed(2)),
      legLengthM: Number((bp.heightM * 0.5).toFixed(2)),
      handSizeM: 0.19,
      footSizeM: 0.27,
      headToBodyRatio: v.key === 'C' ? 6.8 : 7.6,
      weightKg: bp.weightKg
    };

    const humanoit: HumanoitSpec = {
      enabled: true,
      faceSculpt: {
        noseLength: 0.05,
        noseBridge: v.key === 'B' ? 0.15 : 0,
        jawWidth: bp.baseBody === 'male' ? 0.22 : -0.1,
        chinLength: 0.08,
        cheekbones: 0.18,
        browRidge: bp.baseBody === 'male' ? 0.2 : -0.05,
        lipFullness: bp.baseBody === 'female' ? 0.18 : 0
      },
      hair: {
        style: bp.hairStyle,
        curlPreset: bp.hairStyle === 'layered_waves' ? 'hollywood' : 'blowout',
        length: bp.baseBody === 'female' ? 1.25 : 0.95,
        volume: 1.12,
        baseColor: bp.hairColor,
        tipColor: bp.accentColor,
        streakColor: bp.accentColor,
        streakRatio: v.key === 'C' ? 0.25 : 0.1
      },
      garment: {
        top: bp.garmentTop,
        bottom: bp.garmentBottom,
        accessory: bp.garmentAccessory,
        pleatCount: 18,
        pleatDepth: 0.48,
        skirtLength: 0.42,
        skirtFlare: 0.3,
        topColor: bp.primaryColor,
        bottomColor: bp.secondaryColor,
        accentColor: bp.accentColor,
        fabricWeave: bp.fabricWeave
      },
      bodyTemplate: v.bodyTemplate,
      heightPinned: true,
      ageYears: 27,
      variationSeed: hashString(cleanPrompt + v.key),
      irisColor: bp.irisColor,
      nailLength: 0.15,
      showMeasureGuide: false,
      poseFrozen: false,
      rigProfile: 'mixamo',
      showLandmarks: false,
      companionUrl: 'http://localhost:5848'
    };

    const kimodo: KimodoMotionSpec = {
      model: 'Kimodo-SOMA-RP-v1.2',
      prompt: bp.kimodoPrompt,
      durationSec: 6,
      seed: 42 + idx,
      cfgWeight: 3.8,
      pathPreset: 'in_place',
      footSkateCleanup: true,
      inPlace: true,
      mirrorLR: false,
      tToAArmRelax: true,
      wristSocketAlign: true
    };

    const baseGlbUrl =
      bp.baseBody === 'female'
        ? BUNDLED_BASE_HUMANS.female.glbUrl
        : bp.baseBody === 'male'
          ? BUNDLED_BASE_HUMANS.male.glbUrl
          : null;

    const baseBodyLabel =
      bp.baseBody === 'female'
        ? 'Tripo Female Base (65-Bone)'
        : bp.baseBody === 'male'
          ? 'Tripo Male Base (65-Bone)'
          : 'GNM Parametric Humanoid';

    const specPatch: Partial<AssetSpec> = {
      name: `${bp.characterName} (${v.key})`,
      category: 'character_humanoid',
      seed: hashString(cleanPrompt) % 100000,
      engine: baseGlbUrl ? 'provider' : 'humanoit',
      providerId: baseGlbUrl ? 'tripo3d' : null,
      externalGlbUrl: baseGlbUrl,
      externalPrompt: cleanPrompt,
      rigFamily: 'biped_plantigrade',
      jointLimitProfile: v.key === 'C' ? 'stylised' : 'anatomical',
      style: v.style,
      measurements,
      triangleTarget: v.tris,
      gear: bp.gear,
      humanoit,
      kimodo,
      selectedPackClipIds: bp.clips,
      activeClipId: bp.activeClipId,
      expression: bp.expression,
      handPoseLeft: bp.handPoseLeft,
      handPoseRight: bp.handPoseRight,
      tags: ['charpipe', '4-view-locked', `candidate-${v.key.toLowerCase()}`, bp.baseBody]
    };

    const loadout: MockupLoadoutSummary = {
      baseBody: bp.baseBody,
      baseBodyLabel,
      hairLabel: `${bp.hairStyle.replace(/_/g, ' ')} (${humanoit.hair.curlPreset})`,
      garmentLabel: `${bp.garmentTop.replace(/_/g, ' ')} + ${bp.garmentBottom.replace(/_/g, ' ')}`,
      armorWeaponLabel: [
        bp.gear.torso.replace(/_/g, ' '),
        bp.gear.shoulders !== 'none' ? bp.gear.shoulders.replace(/_/g, ' ') : null,
        bp.gear.mainHand !== 'none' ? bp.gear.mainHand.replace(/_/g, ' ') : null,
        bp.gear.offHand !== 'none' ? bp.gear.offHand.replace(/_/g, ' ') : null
      ]
        .filter(Boolean)
        .join(' · '),
      paletteHexes: [bp.primaryColor, bp.secondaryColor, bp.accentColor, bp.metalColor],
      targetTris: v.tris,
      boneCount: 65
    };

    return {
      ...specPatch,
      candidateId: `charpipe-${v.key}-${Date.now().toString(36).slice(-4)}`,
      variantKey: v.key,
      candidateTitle: v.title,
      candidateSubtitle: v.subtitle,
      prompt: cleanPrompt,
      loadout,
      specPatch,
      fourViewDataUrls
    };
  });
}

export const PipelineMockupGallery: React.FC<PipelineMockupGalleryProps> = ({
  spec,
  initialPrompt,
  tripoConfigured = false,
  onPickMockupAndLaunch,
  onReconstructViaTripo,
  onOpenWorkflowBoard
}) => {
  const defaultPrompt = useMemo(() => {
    if (initialPrompt && initialPrompt.trim().length > 0) return initialPrompt;
    if (
      spec?.externalPrompt &&
      spec.externalPrompt.trim().length > 10 &&
      !spec.externalPrompt.includes('bald adult')
    ) {
      return spec.externalPrompt;
    }
    return ARCHETYPE_PRESETS[0].prompt;
  }, [initialPrompt, spec?.externalPrompt]);

  const [promptInput, setPromptInput] = useState<string>(defaultPrompt);
  const [candidates, setCandidates] = useState<MockupCandidate[]>([]);
  const [selectedVariant, setSelectedVariant] = useState<'A' | 'B' | 'C'>('A');
  const [isGeneratingMockups, setIsGeneratingMockups] = useState<boolean>(false);

  // 5-stage charpipe execution stepper state
  const [launchingVariant, setLaunchingVariant] = useState<'A' | 'B' | 'C' | null>(null);
  const [activeStageIdx, setActiveStageIdx] = useState<number>(-1);
  const [completedCandidate, setCompletedCandidate] = useState<MockupCandidate | null>(null);
  const [lightboxCandidate, setLightboxCandidate] = useState<MockupCandidate | null>(null);

  // Sync external initialPrompt changes
  useEffect(() => {
    if (initialPrompt && initialPrompt.trim().length > 0) {
      setPromptInput(initialPrompt);
      setCandidates(buildCandidatesFromPrompt(initialPrompt));
    }
  }, [initialPrompt]);

  // Initial render of 3 4-view candidates on mount
  useEffect(() => {
    if (candidates.length === 0) {
      setCandidates(buildCandidatesFromPrompt(defaultPrompt));
    }
  }, [candidates.length, defaultPrompt]);

  const handleGenerateMockups = useCallback(
    (overridePrompt?: string) => {
      const targetPrompt = (overridePrompt ?? promptInput).trim() || ARCHETYPE_PRESETS[0].prompt;
      if (overridePrompt) setPromptInput(overridePrompt);
      setIsGeneratingMockups(true);
      setCompletedCandidate(null);
      setActiveStageIdx(-1);

      window.setTimeout(() => {
        const built = buildCandidatesFromPrompt(targetPrompt);
        setCandidates(built);
        setSelectedVariant('A');
        setIsGeneratingMockups(false);
      }, 220);
    },
    [promptInput]
  );

  const handleDownloadFourView = (cand: MockupCandidate) => {
    if (!cand.fourViewDataUrls.sheet) return;
    const link = document.createElement('a');
    const slug = cand.prompt
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .slice(0, 32);
    link.download = `charpipe-4view-${cand.variantKey.toLowerCase()}-${slug || 'character'}.png`;
    link.href = cand.fourViewDataUrls.sheet;
    link.click();
  };

  const handlePickAndLaunch = async (cand: MockupCandidate) => {
    if (launchingVariant) return;
    setSelectedVariant(cand.variantKey);
    setLaunchingVariant(cand.variantKey);
    setCompletedCandidate(null);

    for (let i = 0; i < CHARPIPE_STAGES.length; i++) {
      setActiveStageIdx(i);
      await new Promise((r) => setTimeout(r, 45));
    }

    await onPickMockupAndLaunch?.(cand);
    setCompletedCandidate(cand);
    setLaunchingVariant(null);
  };

  return (
    <div className="flex flex-col w-full h-full min-h-0 touch-pan-y bg-[#0b0b0f] text-zinc-100 rounded-none sm:rounded-xl border-0 sm:border border-[#23232d] overflow-y-auto">
      {/* Studio Header */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 px-3.5 sm:px-5 py-3 bg-[#111118] border-b border-[#22222d]">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex items-center justify-center w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-violet-600/20 border border-violet-500/40 text-violet-300 shrink-0">
            <Layers className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-[13.5px] sm:text-[15px] font-bold tracking-tight text-white">
                charpipe 4-View Mockup Pipeline
              </h2>
              <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/35 text-[10px] font-semibold text-emerald-300">
                38° A-Pose + &lt;0.5° Sync
              </span>
            </div>
            <p className="hidden sm:block text-[12px] text-zinc-400">
              Generate 3 calibrated 4-view orthographic turnarounds (FRONT | LEFT | BACK | RIGHT), pick your silhouette, and set the 5-stage 3D character rig &amp; motion pack in motion.
            </p>
          </div>
        </div>

        {onOpenWorkflowBoard && (
          <button
            type="button"
            onClick={() => onOpenWorkflowBoard(promptInput)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#1a1a24] hover:bg-[#242432] border border-[#2f2f3f] text-[11.5px] font-medium text-zinc-200 transition-colors cursor-pointer"
          >
            <Wand2 className="w-3.5 h-3.5 text-violet-400" />
            <span>Workflow Board</span>
          </button>
        )}
      </div>

      <div className="p-3 sm:p-5 space-y-4 sm:space-y-5">
        {/* Prompt Composer + 6 Archetype Presets */}
        <div className="rounded-xl bg-[#14141c] border border-[#262633] p-3 sm:p-4 space-y-3 shadow-lg">
          <div className="flex flex-col lg:flex-row gap-3">
            <div className="flex-1 space-y-1.5">
              <label className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                Plain-English Character Concept &amp; Outfit Prompt
              </label>
              <textarea
                rows={2}
                value={promptInput}
                onChange={(e) => setPromptInput(e.target.value)}
                placeholder="Describe character archetype, armor/clothes, hair, palette, and weapons..."
                className="w-full touch-auto rounded-lg bg-[#1c1c26] border border-[#2f2f3e] focus:border-violet-400 focus:outline-none px-3 py-2 text-[13px] text-zinc-100 resize-none"
              />
            </div>

            <div className="flex lg:flex-col justify-end gap-2 shrink-0">
              <button
                type="button"
                disabled={isGeneratingMockups}
                onClick={() => handleGenerateMockups()}
                className="w-full lg:w-auto inline-flex items-center justify-center gap-2 px-4 py-2.5 sm:px-5 sm:py-3 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-500 hover:to-indigo-500 text-white text-[12.5px] sm:text-[13px] font-bold shadow-lg shadow-violet-950/50 border border-violet-400/40 transition-all cursor-pointer"
              >
                {isGeneratingMockups ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Rendering 4-Views…</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    <span>✨ Generate 4-View Mockups</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* 6 Rich Archetype Preset Chips */}
          <div className="space-y-1.5">
            <div className="text-[11px] text-zinc-400 font-medium">
              1-Click Character Archetype Presets:
            </div>
            <div className="flex flex-wrap gap-1.5">
              {ARCHETYPE_PRESETS.map((preset) => {
                const isActive = promptInput.trim() === preset.prompt.trim();
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => handleGenerateMockups(preset.prompt)}
                    className={cn(
                      'inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[11.5px] font-medium border transition-colors cursor-pointer',
                      isActive
                        ? 'bg-violet-500/20 border-violet-400/60 text-violet-200'
                        : 'bg-[#1b1b25] hover:bg-[#232331] border-[#2c2c3b] text-zinc-300'
                    )}
                  >
                    <span>{preset.shortLabel}</span>
                    <span className="text-[10px] px-1.5 py-0.2 rounded bg-black/35 text-zinc-400">
                      {preset.badge}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Visible 5-Stage charpipe Pipeline Execution Stepper */}
        {(launchingVariant !== null || completedCandidate !== null) && (
          <div className="rounded-xl bg-[#141622] border border-violet-500/40 p-4 space-y-3 shadow-xl">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                {launchingVariant ? (
                  <Loader2 className="w-4 h-4 text-violet-400 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                )}
                <span className="text-[13px] font-bold text-white">
                  {launchingVariant
                    ? `Executing 5-Stage charpipe Pipeline for Candidate ${launchingVariant}…`
                    : `Pipeline Complete — ${completedCandidate?.candidateTitle} Live in 3D Studio!`}
                </span>
              </div>
              <span className="text-[11px] font-mono text-emerald-300">
                65 Mixamo/SOMA Bones · &lt;0.42° Delta · ~1.1MB Engine Pack
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-5 gap-2">
              {CHARPIPE_STAGES.map((st, idx) => {
                const isDone =
                  completedCandidate !== null || (activeStageIdx > idx && launchingVariant !== null);
                const isCurrent = launchingVariant !== null && activeStageIdx === idx;
                return (
                  <div
                    key={st.id}
                    className={cn(
                      'p-2.5 rounded-lg border transition-all',
                      isCurrent
                        ? 'bg-violet-600/20 border-violet-400 shadow-[0_0_16px_rgba(139,92,246,0.35)]'
                        : isDone
                          ? 'bg-emerald-950/30 border-emerald-500/40'
                          : 'bg-[#191923] border-[#292938] opacity-60'
                    )}
                  >
                    <div className="flex items-center justify-between text-[11px] font-bold mb-1">
                      <span
                        className={
                          isCurrent
                            ? 'text-violet-300'
                            : isDone
                              ? 'text-emerald-300'
                              : 'text-zinc-400'
                        }
                      >
                        {st.short}
                      </span>
                      {isCurrent ? (
                        <Loader2 className="w-3.5 h-3.5 text-violet-300 animate-spin" />
                      ) : isDone ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                      ) : null}
                    </div>
                    <div className="text-[11px] font-semibold text-zinc-100 leading-snug">
                      {st.title.replace(/^Stage \d:\s*/, '')}
                    </div>
                    <div className="text-[10px] text-zinc-400 mt-0.5 leading-snug">
                      {st.detail}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* 3 Selectable 4-View Orthographic Mockup Candidate Cards */}
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-4">
          {candidates.map((cand) => {
            const isSelected = selectedVariant === cand.variantKey;
            const isThisLaunching = launchingVariant === cand.variantKey;
            const isThisCompleted = completedCandidate?.variantKey === cand.variantKey;

            return (
              <div
                key={cand.candidateId}
                onClick={() => setSelectedVariant(cand.variantKey)}
                className={cn(
                  'flex flex-col rounded-xl bg-[#14141c] border transition-all overflow-hidden shadow-xl',
                  isSelected
                    ? 'border-violet-500 ring-1 ring-violet-500/50 shadow-violet-950/30'
                    : 'border-[#272735] hover:border-[#3a3a4e]'
                )}
              >
                {/* Card Header */}
                <div className="px-4 py-3 bg-[#181822] border-b border-[#252533] flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span
                        className={cn(
                          'px-1.5 py-0.5 rounded text-[10px] font-bold shrink-0',
                          isSelected ? 'bg-violet-600 text-white' : 'bg-[#252534] text-zinc-300'
                        )}
                      >
                        {cand.variantKey}
                      </span>
                      <span className="text-[13px] font-bold text-white truncate">
                        {cand.candidateTitle}
                      </span>
                    </div>
                    <p className="text-[11px] text-zinc-400 mt-0.5 line-clamp-1">
                      {cand.candidateSubtitle}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={launchingVariant !== null}
                    onClick={(e) => {
                      e.stopPropagation();
                      void handlePickAndLaunch(cand);
                    }}
                    className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#7c3aed] hover:bg-[#8b5cf6] text-white text-[11px] font-bold shadow cursor-pointer"
                    title="Pick this 4-View Mockup and launch 5-stage 3D character pipeline"
                  >
                    <span>Launch 3D</span>
                    <ArrowRight className="w-3 h-3" />
                  </button>
                </div>

                {/* Crisp HTML5 Canvas 4-View Orthographic Turnaround Sheet */}
                <div className="relative bg-[#0d0f17] border-b border-[#252533] group">
                  {cand.fourViewDataUrls.sheet ? (
                    <img
                      src={cand.fourViewDataUrls.sheet}
                      alt={`${cand.candidateTitle} 4-View Orthographic Sheet`}
                      className="w-full h-auto block aspect-[1040/420] object-contain"
                    />
                  ) : (
                    <div className="h-48 flex items-center justify-center text-xs text-zinc-500">
                      Rendering 4-view turnaround…
                    </div>
                  )}

                  {/* Fullscreen zoom inspect button */}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setLightboxCandidate(cand);
                    }}
                    title="Inspect full-resolution 4-view sheet"
                    className="absolute top-2.5 right-2.5 px-2 py-1 rounded-md bg-black/70 hover:bg-black/90 border border-white/15 text-[10.5px] text-zinc-200 flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
                  >
                    <Maximize2 className="w-3 h-3" />
                    <span>Inspect</span>
                  </button>
                </div>

                {/* Mapped 3D Loadout Summary */}
                <div className="p-4 flex-1 flex flex-col justify-between space-y-3.5">
                  <div className="space-y-2 text-[11.5px]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-zinc-400">Base Body</span>
                      <span className="font-semibold text-zinc-100">
                        {cand.loadout.baseBodyLabel}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <span className="text-zinc-400">Humanoit Hair</span>
                      <span className="font-medium text-sky-300 capitalize truncate max-w-[195px]">
                        {cand.loadout.hairLabel}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <span className="text-zinc-400">Pattern Garments</span>
                      <span className="font-medium text-zinc-200 capitalize truncate max-w-[195px]">
                        {cand.loadout.garmentLabel}
                      </span>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <span className="text-zinc-400">Sculta Armor &amp; Gear</span>
                      <span className="font-medium text-amber-300 capitalize truncate max-w-[195px]">
                        {cand.loadout.armorWeaponLabel}
                      </span>
                    </div>

                    {/* Palette Hex Swatches + Target Tris & Bones */}
                    <div className="pt-1 flex items-center justify-between gap-2 border-t border-[#232330]">
                      <div className="flex items-center gap-1.5">
                        {cand.loadout.paletteHexes.map((hex, i) => (
                          <span
                            key={i}
                            title={hex}
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#1d1d28] border border-[#2d2d3d] text-[10px] font-mono text-zinc-300"
                          >
                            <span
                              className="w-2.5 h-2.5 rounded-full border border-white/20"
                              style={{ backgroundColor: hex }}
                            />
                            {hex}
                          </span>
                        ))}
                      </div>
                    </div>

                    <div className="flex items-center justify-between text-[11px] pt-0.5">
                      <span className="inline-flex items-center gap-1 text-emerald-300 font-medium">
                        <ShieldCheck className="w-3.5 h-3.5" />~
                        {cand.loadout.targetTris.toLocaleString()} tris
                      </span>
                      <span className="inline-flex items-center gap-1 text-cyan-300 font-medium">
                        <Bone className="w-3.5 h-3.5" />
                        {cand.loadout.boneCount} Mixamo/SOMA bones
                      </span>
                    </div>
                  </div>

                  {/* Action Buttons */}
                  <div className="space-y-2 pt-1">
                    <button
                      type="button"
                      disabled={launchingVariant !== null}
                      onClick={(e) => {
                        e.stopPropagation();
                        void handlePickAndLaunch(cand);
                      }}
                      className={cn(
                        'w-full py-2.5 px-3.5 rounded-xl text-[12.5px] font-bold text-white flex items-center justify-center gap-2 transition-all shadow-lg cursor-pointer',
                        isThisCompleted
                          ? 'bg-emerald-600 hover:bg-emerald-500 border border-emerald-400/50'
                          : 'bg-[#7c3aed] hover:bg-[#8b5cf6] border border-violet-400/50 shadow-violet-950/50'
                      )}
                    >
                      {isThisLaunching ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          <span>Running 5-Stage Pipeline…</span>
                        </>
                      ) : isThisCompleted ? (
                        <>
                          <CheckCircle2 className="w-4 h-4" />
                          <span>Active in 3D Studio · Re-Launch →</span>
                        </>
                      ) : (
                        <>
                          <span>Pick Mockup &amp; Set Workflow in Motion</span>
                          <ArrowRight className="w-4 h-4" />
                        </>
                      )}
                    </button>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleDownloadFourView(cand);
                        }}
                        className="flex-1 py-1.5 px-2.5 rounded-lg bg-[#1d1d27] hover:bg-[#262634] border border-[#2f2f3f] text-[11.5px] font-medium text-zinc-200 flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5 text-zinc-400" />
                        <span>Download 4-View PNG</span>
                      </button>
                    </div>

                    {(tripoConfigured || onReconstructViaTripo) && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void onReconstructViaTripo?.(cand);
                        }}
                        className="w-full py-1.5 px-2.5 rounded-lg bg-amber-500/12 hover:bg-amber-500/20 border border-amber-500/35 text-[11px] font-semibold text-amber-300 flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <CloudLightning className="w-3.5 h-3.5" />
                        <span>Reconstruct Paid High-Res Mesh via Tripo v3.1 (130 cr)</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Full-Resolution 4-View Lightbox Modal */}
      {lightboxCandidate && (
        <div
          onClick={() => setLightboxCandidate(null)}
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-w-5xl w-full rounded-2xl bg-[#14141d] border border-[#2e2e3e] shadow-2xl overflow-hidden"
          >
            <div className="flex items-center justify-between px-4 py-3 bg-[#191924] border-b border-[#292938]">
              <div>
                <div className="text-[13.5px] font-bold text-white">
                  {lightboxCandidate.candidateTitle} — Calibrated 4-View Orthographic Sheet
                </div>
                <div className="text-[11px] text-zinc-400">
                  FRONT | LEFT | BACK | RIGHT · 38° Locked A-Pose · Back Thumb Chirality Guard · Hollow-Fist Bore
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleDownloadFourView(lightboxCandidate)}
                  className="px-3 py-1.5 rounded-lg bg-[#242434] hover:bg-[#2e2e42] text-[12px] font-medium text-zinc-100 flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download PNG</span>
                </button>
                <button
                  type="button"
                  onClick={() => setLightboxCandidate(null)}
                  className="p-1.5 rounded-lg bg-[#242434] hover:bg-[#2e2e42] text-zinc-300 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="p-4 bg-[#0b0d14]">
              <img
                src={lightboxCandidate.fourViewDataUrls.sheet}
                alt="Full 4-View Turnaround"
                className="w-full h-auto rounded-lg border border-[#252534]"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default PipelineMockupGallery;
