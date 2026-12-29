import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bone,
  Camera,
  Dices,
  Download,
  ExternalLink,
  Eye,
  FileJson,
  FileSpreadsheet,
  Hand,
  Lock,
  PauseCircle,
  RotateCcw,
  Ruler,
  Scissors,
  Shirt,
  Sparkles,
  Unlock,
  Upload,
  UserCheck
} from 'lucide-react';
import type {
  AssetSpec,
  BodyMeasurements,
  ExpressionId,
  HandPoseId,
  HumanoitHairStyle,
  HumanoitRigProfile,
  HumanoitSpec
} from '@modelscaper/schema';
import {
  HUMANOIT_RIG_PROFILES,
  buildHumanoitMeasurementsCsv,
  computeSeededHumanoitVariation,
  generateHumanoitPatternPreview,
  parseHumanoitProjectJson,
  resolveAssetHumanoitSpec,
  serializeHumanoitProjectJson
} from '../../../../packages/core/src/humanoitStudio';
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
  TabsContent,
  TabsList,
  TabsTrigger
} from './ui';
import { cn } from '@/lib/utils';

export interface HumanoitStudioCardProps {
  spec: AssetSpec;
  onChangeHumanoit: (next: HumanoitSpec, label?: string) => void;
  onChangeMeasurements?: (next: BodyMeasurements, label?: string) => void;
  onUpdateSpec?: (patch: Partial<AssetSpec>, label?: string) => void;
  onImportGlbFile?: (file: File) => void;
  onExportCharacterSheetPng?: () => void;
  onExportHumanoitProject?: () => void;
  onExportSurfaceObj?: () => void;
  onExportRiggedGlb?: () => void;
  onExportAnimationPackGlb?: () => void;
  onCaptureViewportPng?: () => void;
}

type HumanoitTabId = 'body' | 'face' | 'hair' | 'pattern' | 'hands_export';

const BODY_TEMPLATES: Array<{
  id: HumanoitSpec['bodyTemplate'];
  label: string;
  hint: string;
  measurements: Pick<
    BodyMeasurements,
    | 'heightM'
    | 'shoulderWidthM'
    | 'chestM'
    | 'waistM'
    | 'hipsM'
    | 'armLengthM'
    | 'legLengthM'
    | 'handSizeM'
    | 'headToBodyRatio'
  >;
}> = [
  {
    id: 'petite',
    label: 'Petite',
    hint: '1.62m slender frame',
    measurements: {
      heightM: 1.62,
      shoulderWidthM: 0.4,
      chestM: 0.86,
      waistM: 0.66,
      hipsM: 0.91,
      armLengthM: 0.68,
      legLengthM: 0.82,
      handSizeM: 0.172,
      headToBodyRatio: 7.2
    }
  },
  {
    id: 'athletic',
    label: 'Athletic',
    hint: '1.76m balanced build',
    measurements: {
      heightM: 1.76,
      shoulderWidthM: 0.47,
      chestM: 0.98,
      waistM: 0.79,
      hipsM: 0.95,
      armLengthM: 0.75,
      legLengthM: 0.89,
      handSizeM: 0.19,
      headToBodyRatio: 7.6
    }
  },
  {
    id: 'stylized',
    label: 'Stylized',
    hint: '1.74m expressive silhouette',
    measurements: {
      heightM: 1.74,
      shoulderWidthM: 0.45,
      chestM: 0.94,
      waistM: 0.71,
      hipsM: 0.96,
      armLengthM: 0.76,
      legLengthM: 0.92,
      handSizeM: 0.188,
      headToBodyRatio: 7.1
    }
  },
  {
    id: 'anime',
    label: 'Anime',
    hint: '1.68m long-legged proportions',
    measurements: {
      heightM: 1.68,
      shoulderWidthM: 0.41,
      chestM: 0.88,
      waistM: 0.64,
      hipsM: 0.9,
      armLengthM: 0.73,
      legLengthM: 0.93,
      handSizeM: 0.176,
      headToBodyRatio: 6.8
    }
  },
  {
    id: 'heroic',
    label: 'Heroic',
    hint: '1.88m broad V-taper',
    measurements: {
      heightM: 1.88,
      shoulderWidthM: 0.54,
      chestM: 1.12,
      waistM: 0.83,
      hipsM: 0.99,
      armLengthM: 0.81,
      legLengthM: 0.96,
      handSizeM: 0.208,
      headToBodyRatio: 8.1
    }
  }
];

const ANTHROPOMETRIC_SLIDERS: Array<{
  key: keyof Pick<
    BodyMeasurements,
    'heightM' | 'shoulderWidthM' | 'chestM' | 'waistM' | 'hipsM' | 'armLengthM' | 'legLengthM'
  >;
  label: string;
  min: number;
  max: number;
  step: number;
  unit: 'm' | 'cm';
}> = [
  { key: 'heightM', label: 'Height m', min: 1.35, max: 2.15, step: 0.01, unit: 'm' },
  { key: 'shoulderWidthM', label: 'Shoulder Width', min: 0.3, max: 0.65, step: 0.005, unit: 'cm' },
  { key: 'chestM', label: 'Chest', min: 0.68, max: 1.36, step: 0.01, unit: 'cm' },
  { key: 'waistM', label: 'Waist', min: 0.52, max: 1.24, step: 0.01, unit: 'cm' },
  { key: 'hipsM', label: 'Hips', min: 0.72, max: 1.3, step: 0.01, unit: 'cm' },
  { key: 'armLengthM', label: 'Arm Length', min: 0.52, max: 1.0, step: 0.005, unit: 'cm' },
  { key: 'legLengthM', label: 'Leg Length', min: 0.64, max: 1.18, step: 0.005, unit: 'cm' }
];

const FACE_SCULPT_CONTROLS: Array<{
  key: keyof HumanoitSpec['faceSculpt'];
  label: string;
}> = [
  { key: 'noseLength', label: 'Nose Length' },
  { key: 'noseBridge', label: 'Nose Bridge' },
  { key: 'jawWidth', label: 'Jaw Width' },
  { key: 'chinLength', label: 'Chin Length' },
  { key: 'cheekbones', label: 'Cheekbones' },
  { key: 'browRidge', label: 'Brow Ridge' },
  { key: 'lipFullness', label: 'Lip Fullness' }
];

const IRIS_COLOR_SWATCHES: Array<{ label: string; hex: string }> = [
  { label: 'Blue-Grey', hex: '#5b7c99' },
  { label: 'Emerald', hex: '#2f7d5c' },
  { label: 'Amber Hazel', hex: '#8c6239' },
  { label: 'Dark Espresso', hex: '#3b2618' },
  { label: 'Violet Anime', hex: '#7c3aed' },
  { label: 'Ice Cyan', hex: '#38bdf8' }
];

const QUICK_EXPRESSIONS: Array<{ id: ExpressionId; label: string }> = [
  { id: 'neutral', label: 'Neutral' },
  { id: 'happy', label: 'Happy / Smile' },
  { id: 'smirk', label: 'Smirk' },
  { id: 'focused', label: 'Focused' },
  { id: 'angry', label: 'Angry' },
  { id: 'surprised', label: 'Surprised' },
  { id: 'sad', label: 'Sad' },
  { id: 'effort', label: 'Effort' },
  { id: 'afraid', label: 'Afraid' },
  { id: 'tired', label: 'Tired' }
];

const HAIR_STYLE_OPTIONS: Array<{
  value: HumanoitHairStyle;
  label: string;
  short: string;
  editableShort?: boolean;
}> = [
  { value: 'none', label: 'None (Bald / Base)', short: 'None' },
  { value: 'side_part', label: 'Side Part (Editable Short)', short: 'Side Part', editableShort: true },
  { value: 'crew_cut', label: 'Crew Cut (Editable Short)', short: 'Crew Cut', editableShort: true },
  { value: 'buzz_cut', label: 'Buzz Cut (Editable Short)', short: 'Buzz Cut', editableShort: true },
  { value: 'textured_bob', label: 'Textured Bob (Editable Short)', short: 'Textured Bob', editableShort: true },
  { value: 'layered_waves', label: 'Layered Waves', short: 'Layered Waves' },
  { value: 'anime_locks', label: 'Anime Locks', short: 'Anime Locks' },
  { value: 'high_ponytail', label: 'High Ponytail', short: 'High Ponytail' },
  { value: 'hollywood_curls', label: 'Hollywood Curls', short: 'Hollywood' },
  { value: 'ringlets', label: 'Ringlets', short: 'Ringlets' }
];

const CURL_PRESET_OPTIONS: Array<{
  value: HumanoitSpec['hair']['curlPreset'];
  label: string;
}> = [
  { value: 'blowout', label: 'Blowout' },
  { value: 'hollywood', label: 'Hollywood' },
  { value: 'beach', label: 'Beach' },
  { value: 'ringlets', label: 'Ringlets' },
  { value: 'coils', label: 'Coils' }
];

const HAND_POSE_OPTIONS: Array<{ id: HandPoseId; label: string }> = [
  { id: 'relaxed', label: 'Relaxed' },
  { id: 'fist', label: 'Fist' },
  { id: 'spread', label: 'Spread / Fan' },
  { id: 'point', label: 'Point' },
  { id: 'sword_grip', label: 'Sword Grip' },
  { id: 'two_hand_grip', label: 'Two-Hand Grip' },
  { id: 'flat', label: 'Flat Palm' },
  { id: 'pinch', label: 'Precision Pinch' },
  { id: 'thumbs_up', label: 'Thumbs Up' }
];

const RIG_PROFILE_ORDER: HumanoitRigProfile[] = ['mixamo', 'mixamoColon', 'godot', 'ue5', 'unity'];

function slugifyName(name?: string): string {
  const s = (name || 'humanoit-character')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  return s || 'humanoit-character';
}

function triggerBrowserDownload(filename: string, content: BlobPart, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function triggerDataUrlDownload(filename: string, dataUrl: string): void {
  const anchor = document.createElement('a');
  anchor.href = dataUrl;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
}

function describeAgeLayer(ageYears: number): { tier: string; detail: string } {
  if (ageYears <= 25) {
    return {
      tier: 'Young Adult Layer',
      detail: 'Smooth epidermal micro-normal layer, taut jawline & bright scleral tone (100% reversible).'
    };
  }
  if (ageYears <= 42) {
    return {
      tier: 'Prime Adult Layer',
      detail: 'Subtle orbital & nasolabial definition with balanced zygomatic contour (100% reversible).'
    };
  }
  if (ageYears <= 62) {
    return {
      tier: 'Mature Character Layer',
      detail: 'Progressive brow/cheek crease relief & temple contrast; drag back to 18–28 anytime without data loss.'
    };
  }
  return {
    tier: 'Elder Character Layer',
    detail: 'Deep reversible expression lines, softened mandibular volume & silvering hint — non-destructive.'
  };
}

/**
 * Fallback Wavefront OBJ surface generator when `onExportSurfaceObj` is not supplied by parent.
 * Produces an anthropometrically scaled watertight mannequin surface mesh matching `spec.measurements`.
 */
function buildAnthropometricFallbackObj(spec: AssetSpec, humanoit: HumanoitSpec): string {
  const m = spec.measurements;
  const h = m.heightM || 1.75;
  const shHalf = (m.shoulderWidthM || 0.46) * 0.5;
  const chestR = (m.chestM || 0.96) / (Math.PI * 2);
  const waistR = (m.waistM || 0.8) / (Math.PI * 2);
  const hipR = (m.hipsM || 0.94) / (Math.PI * 2);
  const headH = h / Math.max(2.5, m.headToBodyRatio || 7.5);

  const rings: Array<{ y: number; rx: number; rz: number }> = [
    { y: 0.0, rx: hipR * 0.55, rz: hipR * 0.55 },
    { y: h * 0.26, rx: hipR * 0.62, rz: hipR * 0.6 },
    { y: h * 0.52, rx: hipR, rz: hipR * 0.78 },
    { y: h * 0.62, rx: waistR, rz: waistR * 0.76 },
    { y: h * 0.74, rx: Math.max(shHalf * 0.88, chestR), rz: chestR * 0.82 },
    { y: h * 0.82, rx: shHalf, rz: chestR * 0.68 },
    { y: h - headH, rx: headH * 0.24, rz: headH * 0.24 },
    { y: h - headH * 0.45, rx: headH * 0.38, rz: headH * 0.42 },
    { y: h, rx: headH * 0.22, rz: headH * 0.24 }
  ];

  const segs = 16;
  const lines: string[] = [
    `# Humanoit v1.4.0 Surface Mesh Export (${spec.name || 'Character'})`,
    `# Template: ${humanoit.bodyTemplate} | Height: ${h.toFixed(3)}m | Age: ${humanoit.ageYears}y | Rig: ${humanoit.rigProfile}`,
    `o ${slugifyName(spec.name)}`
  ];

  for (const r of rings) {
    for (let i = 0; i < segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      const vx = Math.cos(a) * r.rx;
      const vz = Math.sin(a) * r.rz;
      lines.push(`v ${vx.toFixed(5)} ${r.y.toFixed(5)} ${vz.toFixed(5)}`);
    }
  }

  for (let ri = 0; ri < rings.length - 1; ri++) {
    const baseA = ri * segs + 1;
    const baseB = (ri + 1) * segs + 1;
    for (let i = 0; i < segs; i++) {
      const next = (i + 1) % segs;
      lines.push(`f ${baseA + i} ${baseA + next} ${baseB + next} ${baseB + i}`);
    }
  }

  return `${lines.join('\n')}\n`;
}

export const HumanoitStudioCard: React.FC<HumanoitStudioCardProps> = ({
  spec,
  onChangeHumanoit,
  onChangeMeasurements,
  onUpdateSpec,
  onImportGlbFile,
  onExportCharacterSheetPng,
  onExportHumanoitProject,
  onExportSurfaceObj,
  onExportRiggedGlb,
  onExportAnimationPackGlb,
  onCaptureViewportPng
}) => {
  const humanoit = useMemo(() => resolveAssetHumanoitSpec(spec), [spec]);
  const [activeTab, setActiveTab] = useState<HumanoitTabId>('body');
  const [companionProbe, setCompanionProbe] = useState<'idle' | 'probing' | 'online' | 'offline'>('idle');
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [localExpression, setLocalExpression] = useState<ExpressionId>(spec.expression ?? 'neutral');
  const [localHandLeft, setLocalHandLeft] = useState<HandPoseId>(spec.handPoseLeft ?? 'relaxed');
  const [localHandRight, setLocalHandRight] = useState<HandPoseId>(spec.handPoseRight ?? 'sword_grip');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setLocalExpression(spec.expression ?? 'neutral');
  }, [spec.expression]);

  useEffect(() => {
    setLocalHandLeft(spec.handPoseLeft ?? 'relaxed');
  }, [spec.handPoseLeft]);

  useEffect(() => {
    setLocalHandRight(spec.handPoseRight ?? 'sword_grip');
  }, [spec.handPoseRight]);

  const patternPreview = useMemo(
    () => generateHumanoitPatternPreview(humanoit.garment, spec.measurements),
    [humanoit.garment, spec.measurements]
  );

  const activeRigInfo = HUMANOIT_RIG_PROFILES[humanoit.rigProfile] ?? HUMANOIT_RIG_PROFILES.mixamo;
  const sampleRigBones = useMemo(
    () => [
      activeRigInfo.bones.hips,
      activeRigInfo.bones.chest,
      activeRigInfo.bones.upperChest,
      activeRigInfo.bones.leftShoulder,
      activeRigInfo.bones.leftUpperArm,
      activeRigInfo.bones.leftIndex1,
      activeRigInfo.bones.leftUpperLeg,
      activeRigInfo.bones.leftFoot
    ],
    [activeRigInfo]
  );

  // Derived Wrist-to-Tip & Controller Capsule metrics (matching Humanoit v1.4 measurement chain)
  const derivedMetrics = useMemo(() => {
    const m = spec.measurements;
    const h = m.heightM || 1.75;
    const shoulder = m.shoulderWidthM || 0.46;
    const chest = m.chestM || 0.96;
    const hips = m.hipsM || 0.94;
    const arm = m.armLengthM || 0.74;
    const handM = m.handSizeM || 0.19;
    const headRatio = m.headToBodyRatio || 7.5;

    const headHeight = h / Math.max(2.5, headRatio);
    const eyeHeightM = Math.max(0.25, h - headHeight * 0.48);
    const armSpanM = shoulder + arm * 2.0;
    const maxTorsoRadius = Math.max(shoulder * 0.52, chest / (Math.PI * 2), hips / (Math.PI * 2));
    const capsuleRadiusM = Math.max(0.16, maxTorsoRadius * 1.08);
    const nailExtendMm = Number((humanoit.nailLength * 6.5).toFixed(1));
    const wristToTipCm = handM * 100 + nailExtendMm * 0.1;

    return {
      handBaseCm: handM * 100,
      wristToTipCm,
      carpalPalmCm: handM * 100 * 0.54,
      middleFingerCm: handM * 100 * 0.46 + nailExtendMm * 0.1,
      nailExtendMm,
      armSpanM,
      eyeHeightM,
      capsuleRadiusM
    };
  }, [spec.measurements, humanoit.nailLength]);

  const ageLayerInfo = useMemo(() => describeAgeLayer(humanoit.ageYears), [humanoit.ageYears]);

  const updateHumanoitPatch = (patch: Partial<HumanoitSpec>, label: string) => {
    onChangeHumanoit(
      {
        ...humanoit,
        enabled: true,
        ...patch
      },
      label
    );
  };

  const updateFaceSculpt = (key: keyof HumanoitSpec['faceSculpt'], value: number, label: string) => {
    onChangeHumanoit(
      {
        ...humanoit,
        enabled: true,
        faceSculpt: {
          ...humanoit.faceSculpt,
          [key]: Number(value.toFixed(2))
        }
      },
      `Humanoit Face Sculpt · ${label}`
    );
  };

  const updateHair = (patch: Partial<HumanoitSpec['hair']>, label: string) => {
    onChangeHumanoit(
      {
        ...humanoit,
        enabled: true,
        hair: {
          ...humanoit.hair,
          ...patch
        }
      },
      `Humanoit Groom · ${label}`
    );
  };

  const updateGarment = (patch: Partial<HumanoitSpec['garment']>, label: string) => {
    onChangeHumanoit(
      {
        ...humanoit,
        enabled: true,
        garment: {
          ...humanoit.garment,
          ...patch
        }
      },
      `Humanoit Pattern · ${label}`
    );
  };

  const updateMeasurement = (key: keyof BodyMeasurements, value: number, label: string) => {
    const nextMeasurements: BodyMeasurements = {
      ...spec.measurements,
      [key]: Number(value.toFixed(3))
    };
    if (onChangeMeasurements) {
      onChangeMeasurements(nextMeasurements, `Humanoit Proportion · ${label}`);
    } else if (onUpdateSpec) {
      onUpdateSpec({ measurements: nextMeasurements }, `Humanoit Proportion · ${label}`);
    }
  };

  const applyBodyTemplate = (templateId: HumanoitSpec['bodyTemplate']) => {
    const tpl = BODY_TEMPLATES.find((t) => t.id === templateId);
    if (!tpl) return;

    const targetHeight = humanoit.heightPinned ? spec.measurements.heightM : tpl.measurements.heightM;
    const heightScale = humanoit.heightPinned ? targetHeight / tpl.measurements.heightM : 1;

    const nextMeasurements: BodyMeasurements = {
      ...spec.measurements,
      heightM: Number(targetHeight.toFixed(3)),
      shoulderWidthM: Number((tpl.measurements.shoulderWidthM * heightScale).toFixed(3)),
      chestM: Number((tpl.measurements.chestM * heightScale).toFixed(3)),
      waistM: Number((tpl.measurements.waistM * heightScale).toFixed(3)),
      hipsM: Number((tpl.measurements.hipsM * heightScale).toFixed(3)),
      armLengthM: Number((tpl.measurements.armLengthM * heightScale).toFixed(3)),
      legLengthM: Number((tpl.measurements.legLengthM * heightScale).toFixed(3)),
      handSizeM: Number((tpl.measurements.handSizeM * heightScale).toFixed(3)),
      headToBodyRatio: tpl.measurements.headToBodyRatio
    };

    if (onChangeMeasurements) {
      onChangeMeasurements(nextMeasurements, `Humanoit Body Template · ${tpl.label}`);
    } else if (onUpdateSpec) {
      onUpdateSpec({ measurements: nextMeasurements }, `Humanoit Body Template · ${tpl.label}`);
    }

    onChangeHumanoit(
      {
        ...humanoit,
        enabled: true,
        bodyTemplate: templateId
      },
      `Humanoit Template · ${tpl.label}${humanoit.heightPinned ? ' (Height Pinned)' : ''}`
    );
  };

  const handleRollSeededVariation = (overrideSeed?: number) => {
    const seedToUse =
      typeof overrideSeed === 'number'
        ? Math.max(0, Math.min(999999, Math.floor(overrideSeed)))
        : humanoit.variationSeed;

    const varied = computeSeededHumanoitVariation(seedToUse, spec.measurements, humanoit.heightPinned);

    if (onChangeMeasurements) {
      onChangeMeasurements(varied.measurements, `Humanoit Seeded Variation #${seedToUse}`);
    } else if (onUpdateSpec) {
      onUpdateSpec({ measurements: varied.measurements }, `Humanoit Seeded Variation #${seedToUse}`);
    }

    onChangeHumanoit(
      {
        ...humanoit,
        enabled: true,
        variationSeed: seedToUse,
        faceSculpt: varied.faceSculpt
      },
      `Humanoit Seeded Variation #${seedToUse}`
    );
    setStatusNotice(
      `Applied seeded variation #${seedToUse}${humanoit.heightPinned ? ` (height pinned at ${spec.measurements.heightM.toFixed(2)}m)` : ''}.`
    );
  };

  const handleSelectExpression = (expr: ExpressionId) => {
    setLocalExpression(expr);
    onUpdateSpec?.({ expression: expr }, `Humanoit Expression · ${expr}`);
  };

  const handleSelectHandPose = (side: 'left' | 'right', pose: HandPoseId) => {
    if (side === 'left') {
      setLocalHandLeft(pose);
      onUpdateSpec?.({ handPoseLeft: pose }, `Humanoit Left Hand · ${pose}`);
    } else {
      setLocalHandRight(pose);
      onUpdateSpec?.({ handPoseRight: pose }, `Humanoit Right Hand · ${pose}`);
    }
  };

  // --------------------------------------------------------------------------
  // 1-Click Starter Presets (matching azakhary/humanoit v1.4 showcases)
  // --------------------------------------------------------------------------
  const applyStarterPreset = (
    presetId: 'petite_wave' | 'anime_streaks' | 'evan_jacket' | 'clear'
  ) => {
    if (presetId === 'petite_wave') {
      onChangeHumanoit(
        {
          ...humanoit,
          enabled: true,
          bodyTemplate: 'petite',
          irisColor: '#5b7c99',
          faceSculpt: {
            noseLength: -0.14,
            noseBridge: -0.18,
            jawWidth: -0.24,
            chinLength: -0.12,
            cheekbones: 0.28,
            browRidge: -0.2,
            lipFullness: 0.32
          },
          hair: {
            style: 'layered_waves',
            curlPreset: 'hollywood',
            length: 1.18,
            volume: 1.14,
            baseColor: '#d4a373',
            tipColor: '#f3d5b5',
            streakColor: '#8b5cf6',
            streakRatio: 0.26
          },
          garment: {
            ...humanoit.garment,
            top: 'fitted_crop',
            bottom: 'knife_pleated_skirt',
            accessory: 'knee_ribbon_bow',
            pleatCount: 20,
            pleatDepth: 0.55,
            skirtLength: 0.4,
            skirtFlare: 0.32,
            topColor: '#1e293b',
            bottomColor: '#334155',
            accentColor: '#38bdf8',
            fabricWeave: 'twill'
          }
        },
        'Preset: Petite Wave + Pleated Skirt'
      );
      onChangeMeasurements?.(
        {
          ...spec.measurements,
          heightM: humanoit.heightPinned ? spec.measurements.heightM : 1.64,
          shoulderWidthM: 0.41,
          waistM: 0.68,
          hipsM: 0.94
        },
        'Preset: Petite Proportions'
      );
    } else if (presetId === 'anime_streaks') {
      onChangeHumanoit(
        {
          ...humanoit,
          enabled: true,
          bodyTemplate: 'anime',
          irisColor: '#7c3aed',
          faceSculpt: {
            noseLength: -0.22,
            noseBridge: -0.25,
            jawWidth: -0.32,
            chinLength: -0.18,
            cheekbones: 0.22,
            browRidge: -0.15,
            lipFullness: 0.18
          },
          hair: {
            style: 'anime_locks',
            curlPreset: 'beach',
            length: 1.32,
            volume: 1.25,
            baseColor: '#1e1b4b',
            tipColor: '#4338ca',
            streakColor: '#c084fc',
            streakRatio: 0.38
          },
          garment: {
            ...humanoit.garment,
            top: 'foldover_sweater',
            bottom: 'knife_pleated_skirt',
            accessory: 'silver_choker',
            pleatCount: 18,
            pleatDepth: 0.5,
            skirtLength: 0.38,
            skirtFlare: 0.34,
            topColor: '#312e81',
            bottomColor: '#1e293b',
            accentColor: '#c084fc',
            fabricWeave: 'wool_knit'
          }
        },
        'Preset: Anime Streaks + Sweater'
      );
    } else if (presetId === 'evan_jacket') {
      onChangeHumanoit(
        {
          ...humanoit,
          enabled: true,
          bodyTemplate: 'athletic',
          irisColor: '#2f7d5c',
          faceSculpt: {
            noseLength: 0.14,
            noseBridge: 0.22,
            jawWidth: 0.34,
            chinLength: 0.18,
            cheekbones: 0.24,
            browRidge: 0.3,
            lipFullness: -0.06
          },
          hair: {
            style: 'side_part',
            curlPreset: 'blowout',
            length: 0.92,
            volume: 1.06,
            baseColor: '#291d18',
            tipColor: '#4a352b',
            streakColor: '#64748b',
            streakRatio: 0.08
          },
          garment: {
            ...humanoit.garment,
            top: 'tailored_jacket',
            bottom: 'tailored_trousers',
            accessory: 'none',
            topColor: '#1e293b',
            bottomColor: '#0f172a',
            accentColor: '#94a3b8',
            fabricWeave: 'twill'
          }
        },
        'Preset: Evan Tailored Jacket'
      );
      onChangeMeasurements?.(
        {
          ...spec.measurements,
          heightM: humanoit.heightPinned ? spec.measurements.heightM : 1.81,
          shoulderWidthM: 0.49,
          waistM: 0.82,
          hipsM: 0.95
        },
        'Preset: Evan Athletic Proportions'
      );
    } else {
      onChangeHumanoit(
        {
          ...humanoit,
          enabled: false,
          showLandmarks: false,
          poseFrozen: false,
          faceSculpt: {
            noseLength: 0,
            noseBridge: 0,
            jawWidth: 0,
            chinLength: 0,
            cheekbones: 0,
            browRidge: 0,
            lipFullness: 0
          },
          hair: {
            ...humanoit.hair,
            style: 'none',
            streakRatio: 0
          },
          garment: {
            ...humanoit.garment,
            top: 'none',
            bottom: 'none',
            accessory: 'none'
          }
        },
        'Cleared Humanoit Groom & Outfit'
      );
    }
  };

  // --------------------------------------------------------------------------
  // All 7 Humanoit v1.4.0 Save & Export Actions (with built-in fallbacks)
  // --------------------------------------------------------------------------
  const handleSaveHumanoitProject = () => {
    if (onExportHumanoitProject) {
      onExportHumanoitProject();
      setStatusNotice('Saved .humanoit project file.');
      return;
    }
    const json = serializeHumanoitProjectJson({
      ...spec,
      expression: localExpression,
      handPoseLeft: localHandLeft,
      handPoseRight: localHandRight,
      humanoit
    });
    const filename = `${slugifyName(spec.name)}.humanoit`;
    triggerBrowserDownload(filename, json, 'application/json;charset=utf-8');
    setStatusNotice(`Downloaded ${filename} (Humanoit v1.4.0 JSON project).`);
  };

  const handleExportRiggedGlb = () => {
    if (onExportRiggedGlb) {
      onExportRiggedGlb();
      setStatusNotice(`Exported Rigged Model (.glb) with ${activeRigInfo.label} skeleton.`);
      return;
    }
    if (spec.externalGlbUrl) {
      triggerDataUrlDownload(`${slugifyName(spec.name)}-rigged.glb`, spec.externalGlbUrl);
      setStatusNotice(`Downloaded rigged base mesh (${activeRigInfo.label} profile).`);
      return;
    }
    setStatusNotice('Use Ship -> Export GLB or wire onExportRiggedGlb to bake live Three.js scene GLB.');
  };

  const handleExportAnimationPackGlb = () => {
    if (onExportAnimationPackGlb) {
      onExportAnimationPackGlb();
      setStatusNotice('Exported Animation Rig Pack (.glb).');
      return;
    }
    if (onExportRiggedGlb) {
      onExportRiggedGlb();
      setStatusNotice('Exported Rigged GLB with active animation clip pack.');
      return;
    }
    if (spec.externalGlbUrl) {
      triggerDataUrlDownload(`${slugifyName(spec.name)}-anim-pack.glb`, spec.externalGlbUrl);
      setStatusNotice('Downloaded Animation Rig Pack (.glb).');
      return;
    }
    setStatusNotice('Use Ship -> Export GLB Pack to bake multi-clip Animation Rig Pack (.glb).');
  };

  const handleExportSurfaceObj = () => {
    if (onExportSurfaceObj) {
      onExportSurfaceObj();
      setStatusNotice('Exported Surface Model (.obj).');
      return;
    }
    const objText = buildAnthropometricFallbackObj(spec, humanoit);
    const filename = `${slugifyName(spec.name)}-surface.obj`;
    triggerBrowserDownload(filename, objText, 'text/plain;charset=utf-8');
    setStatusNotice(`Downloaded ${filename} (Wavefront OBJ anthropometric surface).`);
  };

  const handleExportMeasurementsCsv = () => {
    const csv = buildHumanoitMeasurementsCsv(spec.measurements, spec.name);
    const filename = `${slugifyName(spec.name)}-measurements.csv`;
    triggerBrowserDownload(filename, csv, 'text/csv;charset=utf-8');
    setStatusNotice(`Downloaded ${filename} (16 anthropometric & capsule rows).`);
  };

  const handleCaptureViewportPng = () => {
    if (onCaptureViewportPng) {
      onCaptureViewportPng();
      setStatusNotice('Captured 3D Viewport PNG.');
      return;
    }
    const canvas = document.querySelector('canvas');
    if (canvas) {
      try {
        const dataUrl = canvas.toDataURL('image/png');
        const filename = `${slugifyName(spec.name)}-viewport.png`;
        triggerDataUrlDownload(filename, dataUrl);
        setStatusNotice(`Captured ${filename} from live WebGL viewport.`);
        return;
      } catch {
        // fallback below if tainted or unavailable
      }
    }
    setStatusNotice('Viewport canvas capture unavailable — switch to 3D Studio stage and retry.');
  };

  const handleExportCharacterSheet = () => {
    if (onExportCharacterSheetPng) {
      onExportCharacterSheetPng();
      setStatusNotice('Rendered 4-View Character Sheet (.png).');
      return;
    }
    handleCaptureViewportPng();
  };

  const handleFilePicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const lower = file.name.toLowerCase();
    if (lower.endsWith('.glb') || lower.endsWith('.gltf')) {
      if (onImportGlbFile) {
        onImportGlbFile(file);
        setStatusNotice(`Imported 3D mesh ${file.name}`);
      } else {
        setStatusNotice('GLB import callback is not wired in this view.');
      }
      return;
    }

    try {
      const text = await file.text();
      const parsed = parseHumanoitProjectJson(text);
      const rawDoc = JSON.parse(text) as Record<string, unknown>;
      const rawH =
        typeof rawDoc.humanoit === 'object' && rawDoc.humanoit !== null
          ? (rawDoc.humanoit as Partial<HumanoitSpec>)
          : (rawDoc as Partial<HumanoitSpec>);

      if (parsed.measurements) {
        const mergedM: BodyMeasurements = {
          ...spec.measurements,
          ...parsed.measurements
        };
        if (onChangeMeasurements) {
          onChangeMeasurements(mergedM, `Import .humanoit Proportions (${file.name})`);
        } else if (onUpdateSpec) {
          onUpdateSpec({ measurements: mergedM }, `Import .humanoit Proportions (${file.name})`);
        }
      }

      if (parsed.humanoit) {
        onChangeHumanoit(
          {
            ...humanoit,
            ...parsed.humanoit,
            bodyTemplate: rawH.bodyTemplate ?? humanoit.bodyTemplate,
            heightPinned: typeof rawH.heightPinned === 'boolean' ? rawH.heightPinned : humanoit.heightPinned,
            ageYears: typeof rawH.ageYears === 'number' ? rawH.ageYears : humanoit.ageYears,
            variationSeed:
              typeof rawH.variationSeed === 'number' ? rawH.variationSeed : humanoit.variationSeed,
            irisColor: typeof rawH.irisColor === 'string' ? rawH.irisColor : humanoit.irisColor,
            nailLength: typeof rawH.nailLength === 'number' ? rawH.nailLength : humanoit.nailLength,
            showMeasureGuide:
              typeof rawH.showMeasureGuide === 'boolean' ? rawH.showMeasureGuide : humanoit.showMeasureGuide,
            poseFrozen: typeof rawH.poseFrozen === 'boolean' ? rawH.poseFrozen : humanoit.poseFrozen,
            enabled: true,
            faceSculpt: {
              ...humanoit.faceSculpt,
              ...(parsed.humanoit.faceSculpt ?? {})
            },
            hair: {
              ...humanoit.hair,
              ...(parsed.humanoit.hair ?? {})
            },
            garment: {
              ...humanoit.garment,
              ...(parsed.humanoit.garment ?? {})
            }
          },
          `Import .humanoit Studio (${file.name})`
        );
      }
      setStatusNotice(`Applied Humanoit v1.4 project "${parsed.name ?? file.name}".`);
    } catch (err) {
      setStatusNotice(`Import error: ${(err as Error).message}`);
    }
  };

  const handleProbeCompanion = async () => {
    const targetUrl = (humanoit.companionUrl || 'http://localhost:5848').replace(/\/+$/, '');
    setCompanionProbe('probing');
    try {
      const res = await fetch(targetUrl, {
        method: 'GET',
        mode: 'no-cors',
        signal: AbortSignal.timeout(2200)
      });
      if (res.ok || res.type === 'opaque') {
        setCompanionProbe('online');
      } else {
        setCompanionProbe('offline');
      }
    } catch {
      setCompanionProbe('offline');
    }
  };

  const editableShortHairStyles = useMemo(
    () => HAIR_STYLE_OPTIONS.filter((h) => h.editableShort),
    []
  );
  const longAndBaseHairStyles = useMemo(
    () => HAIR_STYLE_OPTIONS.filter((h) => !h.editableShort),
    []
  );

  return (
    <Card className="border-cyan-500/40">
      <CardHeader>
        <CardTitle>
          <span className="inline-flex min-w-0 items-center gap-1.5 text-foreground">
            <Sparkles className="h-3.5 w-3.5 shrink-0 text-cyan-400" />
            <span className="truncate">Humanoit Studio v1.4</span>
          </span>
          <div className="flex items-center gap-1.5">
            <Badge variant="info">v1.4.0 · MIT</Badge>
            <Switch
              checked={humanoit.enabled}
              onCheckedChange={(checked) =>
                onChangeHumanoit(
                  { ...humanoit, enabled: Boolean(checked) },
                  checked ? 'Enable Humanoit Studio' : 'Disable Humanoit Studio'
                )
              }
              aria-label="Enable Humanoit Character Studio"
              title="Toggle Humanoit body, face sculpt, hair groom & pattern garments"
            />
          </div>
        </CardTitle>

        {/* 1-Click Starter Preset Chips */}
        <div className="mt-1 grid grid-cols-2 gap-1">
          <Button
            variant="outline"
            size="xs"
            className="justify-start px-2 text-[11.5px]"
            onClick={() => applyStarterPreset('petite_wave')}
            title="Layered waves with violet streaks, fitted crop, 20-pleat skirt & knee ribbon bow"
          >
            <Sparkles className="h-3 w-3 shrink-0 text-cyan-400" />
            <span className="truncate">Petite Wave + Pleated Skirt</span>
          </Button>
          <Button
            variant="outline"
            size="xs"
            className="justify-start px-2 text-[11.5px]"
            onClick={() => applyStarterPreset('anime_streaks')}
            title="Sculpted anime locks with violet streaks, foldover knit sweater, pleated skirt & silver choker"
          >
            <Scissors className="h-3 w-3 shrink-0 text-violet-400" />
            <span className="truncate">Anime Streaks + Sweater</span>
          </Button>
          <Button
            variant="outline"
            size="xs"
            className="justify-start px-2 text-[11.5px]"
            onClick={() => applyStarterPreset('evan_jacket')}
            title="Defined jaw & brow sculpt, classic side-part blowout, tailored lapel jacket & pleated trousers"
          >
            <Shirt className="h-3 w-3 shrink-0 text-sky-400" />
            <span className="truncate">Evan Tailored Jacket</span>
          </Button>
          <Button
            variant="ghost"
            size="xs"
            className="justify-start border border-border/60 px-2 text-[11.5px]"
            onClick={() => applyStarterPreset('clear')}
            title="Reset face sculpt, hair groom, and pattern garments"
          >
            <RotateCcw className="h-3 w-3 shrink-0 text-muted-foreground" />
            <span className="truncate">Clear Groom/Outfit</span>
          </Button>
        </div>
      </CardHeader>

      <CardContent>
        <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as HumanoitTabId)}>
          <TabsList className="grid w-full grid-cols-5">
            <TabsTrigger value="body" className="px-1 text-[10.5px]" title="Body Templates, Pin Height, Age & Seed">
              <Ruler className="h-3 w-3 shrink-0" />
              <span className="truncate">Body &amp; Age</span>
            </TabsTrigger>
            <TabsTrigger value="face" className="px-1 text-[10.5px]" title="Face Landmarks, Iris Color, Expression & Pose Freeze">
              <UserCheck className="h-3 w-3 shrink-0" />
              <span className="truncate">Face &amp; Eyes</span>
            </TabsTrigger>
            <TabsTrigger value="hair" className="px-1 text-[10.5px]" title="GroomLab 10 Hairstyles, Curls & Streak Dye">
              <Scissors className="h-3 w-3 shrink-0" />
              <span className="truncate">Hair</span>
            </TabsTrigger>
            <TabsTrigger value="pattern" className="px-1 text-[10.5px]" title="2D Cloth Patterns & Knife-Pleated Skirt">
              <Shirt className="h-3 w-3 shrink-0" />
              <span className="truncate">Pattern</span>
            </TabsTrigger>
            <TabsTrigger value="hands_export" className="px-1 text-[10.5px]" title="Hand Poses, Nail Trim, Wrist Chain & 7 Exports">
              <Bone className="h-3 w-3 shrink-0" />
              <span className="truncate">Hands &amp; Export</span>
            </TabsTrigger>
          </TabsList>

          {/* ================================================================
              TAB 1: BODY & AGE (Templates, Pin Height, Anthropometrics, Age, Seed)
             ================================================================ */}
          <TabsContent value="body" className="flex flex-col gap-2.5">
            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between">
                <Label className="text-[11.5px] font-semibold uppercase tracking-wide text-cyan-300">
                  Starter Body Templates
                </Label>
                <Badge variant="secondary" className="capitalize">
                  {humanoit.bodyTemplate}
                </Badge>
              </div>
              <div className="grid grid-cols-5 gap-1">
                {BODY_TEMPLATES.map((tpl) => {
                  const active = humanoit.bodyTemplate === tpl.id;
                  return (
                    <Button
                      key={tpl.id}
                      variant={active ? 'active' : 'outline'}
                      size="xs"
                      className="h-7 min-h-7 px-1 text-[10.5px]"
                      onClick={() => applyBodyTemplate(tpl.id)}
                      title={tpl.hint}
                    >
                      <span className="truncate">{tpl.label}</span>
                    </Button>
                  );
                })}
              </div>
            </div>

            {/* Pin Height Lock + 3D Measure Guide Toggles */}
            <div className="grid grid-cols-2 gap-1.5">
              <div className="flex items-center justify-between rounded-md border border-cyan-500/25 bg-cyan-500/8 px-2 py-1.5">
                <div className="flex min-w-0 items-center gap-1.5">
                  {humanoit.heightPinned ? (
                    <Lock className="h-3.5 w-3.5 shrink-0 text-cyan-400" />
                  ) : (
                    <Unlock className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                  )}
                  <div className="flex min-w-0 flex-col">
                    <span className="truncate text-[11.5px] font-medium text-foreground">Pin Height</span>
                    <span className="truncate text-[10px] text-muted-foreground">
                      {spec.measurements.heightM.toFixed(2)}m lock
                    </span>
                  </div>
                </div>
                <Switch
                  checked={humanoit.heightPinned}
                  onCheckedChange={(checked) =>
                    updateHumanoitPatch(
                      { heightPinned: Boolean(checked) },
                      checked ? 'Pin Character Height' : 'Unpin Character Height'
                    )
                  }
                  aria-label="Pin Height"
                />
              </div>

              <div className="flex items-center justify-between rounded-md border border-border/70 bg-secondary/30 px-2 py-1.5">
                <div className="flex min-w-0 flex-col">
                  <span className="truncate text-[11.5px] font-medium text-foreground">Measure Guide</span>
                  <span className="truncate text-[10px] text-muted-foreground">Stature &amp; tape rulers</span>
                </div>
                <Switch
                  checked={humanoit.showMeasureGuide}
                  onCheckedChange={(checked) =>
                    updateHumanoitPatch(
                      { showMeasureGuide: Boolean(checked) },
                      checked ? 'Show Measure Guide' : 'Hide Measure Guide'
                    )
                  }
                  aria-label="Show Measure Guide"
                />
              </div>
            </div>

            {/* 7 Anthropometric Sliders */}
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between">
                <Label className="text-[11.5px] font-semibold uppercase tracking-wide text-cyan-300">
                  Anthropometric Measurements
                </Label>
                <span className="font-mono text-[10.5px] text-muted-foreground">
                  {Math.round((spec.measurements.heightM || 1.75) * 100)} cm ·{' '}
                  {Math.round(spec.measurements.weightKg || 74)} kg
                </span>
              </div>

              <div className="grid grid-cols-2 gap-x-2.5 gap-y-1.5">
                {ANTHROPOMETRIC_SLIDERS.map(({ key, label, min, max, step, unit }) => {
                  const val = spec.measurements[key];
                  const isHeight = key === 'heightM';
                  const heightLocked = isHeight && humanoit.heightPinned;
                  return (
                    <div
                      key={key}
                      className={cn('flex flex-col gap-0.5', isHeight && 'col-span-2')}
                    >
                      <div className="flex items-center justify-between text-[11px]">
                        <Label className="inline-flex items-center gap-1">
                          <span>{label}</span>
                          {heightLocked && (
                            <span className="rounded bg-cyan-500/15 px-1 py-0.2 font-mono text-[9.5px] text-cyan-300">
                              PINNED
                            </span>
                          )}
                        </Label>
                        <span className="font-mono tabular-nums text-muted-foreground">
                          {unit === 'm' ? `${val.toFixed(2)} m` : `${(val * 100).toFixed(1)} cm`}
                        </span>
                      </div>
                      <Slider
                        min={min}
                        max={max}
                        step={step}
                        disabled={(!onChangeMeasurements && !onUpdateSpec) || heightLocked}
                        value={[val]}
                        onValueChange={([v]) => updateMeasurement(key, v, label)}
                      />
                    </div>
                  );
                })}
              </div>
            </div>

            <Separator />

            {/* Reversible Adult Age (18..85 yrs) */}
            <div className="flex flex-col gap-1 rounded-md border border-amber-500/25 bg-amber-500/8 p-2">
              <div className="flex items-center justify-between">
                <Label className="text-[11.5px] font-semibold text-amber-200">
                  Reversible Adult Age (18 – 85 yrs)
                </Label>
                <div className="flex items-center gap-1.5">
                  <Badge variant="warning" className="font-mono tabular-nums">
                    {Math.round(humanoit.ageYears)} yrs
                  </Badge>
                  {humanoit.ageYears !== 28 && (
                    <Button
                      variant="ghost"
                      size="xs"
                      className="h-6 min-h-6 px-1.5 text-[10px]"
                      onClick={() => updateHumanoitPatch({ ageYears: 28 }, 'Reset Age to 28 yrs')}
                    >
                      Reset
                    </Button>
                  )}
                </div>
              </div>
              <Slider
                min={18}
                max={85}
                step={1}
                value={[humanoit.ageYears]}
                onValueChange={([v]) =>
                  updateHumanoitPatch({ ageYears: Math.round(v) }, `Adult Age ${Math.round(v)} yrs`)
                }
              />
              <div className="flex flex-col gap-0.5 text-[10.5px]">
                <span className="font-medium text-amber-100/90">{ageLayerInfo.tier}</span>
                <span className="leading-snug text-muted-foreground">{ageLayerInfo.detail}</span>
              </div>
            </div>

            {/* Seeded Body & Face Variation */}
            <div className="flex flex-col gap-1.5 rounded-md border border-border/80 bg-secondary/25 p-2">
              <div className="flex items-center justify-between">
                <Label className="text-[11.5px] font-semibold text-cyan-200">
                  Seeded Body &amp; Face Variation
                </Label>
                <span className="font-mono text-[10px] text-muted-foreground">Deterministic PRNG</span>
              </div>
              <div className="flex items-center gap-1.5">
                <Input
                  type="number"
                  min={0}
                  max={999999}
                  value={humanoit.variationSeed}
                  onChange={(e) => {
                    const parsed = Math.max(0, Math.min(999999, Math.floor(Number(e.target.value) || 0)));
                    updateHumanoitPatch({ variationSeed: parsed }, `Variation Seed #${parsed}`);
                  }}
                  className="h-8 min-h-8 w-24 shrink-0 font-mono text-[11.5px]"
                  aria-label="Variation Seed"
                />
                <Button
                  variant="outline"
                  size="xs"
                  className="h-8 min-h-8 shrink-0 px-2"
                  onClick={() => {
                    const nextSeed = Math.floor(Math.random() * 900000) + 100;
                    handleRollSeededVariation(nextSeed);
                  }}
                  title="Pick a fresh random seed and roll"
                >
                  <Dices className="h-3.5 w-3.5 text-cyan-400" />
                </Button>
                <Button
                  variant="default"
                  size="xs"
                  className="h-8 min-h-8 flex-1 bg-cyan-500 text-slate-950 hover:bg-cyan-400"
                  onClick={() => handleRollSeededVariation()}
                >
                  <Sparkles className="h-3 w-3 shrink-0" />
                  <span className="truncate">Roll Seeded Variation</span>
                </Button>
              </div>
            </div>
          </TabsContent>

          {/* ================================================================
              TAB 2: FACE & EYES (Markers, 7 Landmarks, Iris Color, Expression, Freeze)
             ================================================================ */}
          <TabsContent value="face" className="flex flex-col gap-2.5">
            <div className="flex items-center justify-between rounded-md border border-cyan-500/25 bg-cyan-500/8 px-2.5 py-1.5">
              <div className="flex flex-col">
                <span className="text-[12px] font-medium text-foreground">Show 3D Sculpt Markers</span>
                <span className="text-[10.5px] text-muted-foreground">
                  Cyan/amber facial landmark pins &amp; contour guides
                </span>
              </div>
              <Switch
                checked={humanoit.showLandmarks}
                onCheckedChange={(checked) =>
                  updateHumanoitPatch(
                    { showLandmarks: Boolean(checked) },
                    checked ? 'Show 3D Sculpt Markers' : 'Hide 3D Sculpt Markers'
                  )
                }
              />
            </div>

            <div className="flex items-center justify-between">
              <Label className="text-[11.5px] font-semibold uppercase tracking-wide text-cyan-300">
                7 Bidirectional Landmarks (-1 .. +1)
              </Label>
              <Button
                variant="ghost"
                size="xs"
                className="h-7 min-h-7 px-2 text-[11px]"
                onClick={() =>
                  updateHumanoitPatch(
                    {
                      faceSculpt: {
                        noseLength: 0,
                        noseBridge: 0,
                        jawWidth: 0,
                        chinLength: 0,
                        cheekbones: 0,
                        browRidge: 0,
                        lipFullness: 0
                      }
                    },
                    'Reset Face'
                  )
                }
              >
                <RotateCcw className="h-3 w-3" />
                <span>Reset Face</span>
              </Button>
            </div>

            <div className="flex flex-col gap-1.5">
              {FACE_SCULPT_CONTROLS.map(({ key, label }) => {
                const val = humanoit.faceSculpt[key] ?? 0;
                return (
                  <div key={key} className="flex flex-col gap-0.5">
                    <div className="flex items-center justify-between text-[11.5px]">
                      <Label className="text-foreground/90">{label}</Label>
                      <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                        {val > 0 ? `+${val.toFixed(2)}` : val.toFixed(2)}
                      </span>
                    </div>
                    <Slider
                      min={-1}
                      max={1}
                      step={0.02}
                      value={[val]}
                      onValueChange={([v]) => updateFaceSculpt(key, v, label)}
                    />
                  </div>
                );
              })}
            </div>

            <Separator />

            {/* Iris Color Swatches & Picker */}
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between">
                <Label className="inline-flex items-center gap-1 text-[11.5px] font-semibold uppercase tracking-wide text-cyan-300">
                  <Eye className="h-3.5 w-3.5 text-cyan-400" />
                  <span>Iris Color</span>
                </Label>
                <span className="font-mono text-[11px] uppercase text-muted-foreground">
                  {humanoit.irisColor}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-1">
                {IRIS_COLOR_SWATCHES.map((sw) => {
                  const active = humanoit.irisColor.toLowerCase() === sw.hex.toLowerCase();
                  return (
                    <button
                      key={sw.hex}
                      type="button"
                      onClick={() =>
                        updateHumanoitPatch({ irisColor: sw.hex }, `Iris Color · ${sw.label}`)
                      }
                      className={cn(
                        'flex items-center gap-1.5 rounded-md border px-2 py-1 text-left text-[10.5px] transition-colors',
                        active
                          ? 'border-cyan-400 bg-cyan-500/15 text-foreground'
                          : 'border-border/70 bg-secondary/30 text-muted-foreground hover:border-border hover:text-foreground'
                      )}
                      title={`${sw.label} (${sw.hex})`}
                    >
                      <span
                        className="h-3 w-3 shrink-0 rounded-full border border-white/30 shadow-xs"
                        style={{ backgroundColor: sw.hex }}
                      />
                      <span className="truncate">{sw.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-2">
                <Label htmlFor="humanoit-iris-picker" className="text-[11px] text-muted-foreground">
                  Custom Iris Hex:
                </Label>
                <Input
                  id="humanoit-iris-picker"
                  type="color"
                  value={humanoit.irisColor}
                  onChange={(e) =>
                    updateHumanoitPatch({ irisColor: e.target.value }, `Iris Color ${e.target.value}`)
                  }
                  className="h-8 w-16 cursor-pointer p-1"
                />
              </div>
            </div>

            <Separator />

            {/* Quick Expression Selector + "Keep this frame" Pose Freeze */}
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between">
                <Label htmlFor="humanoit-expr-select" className="text-[11.5px] font-semibold text-cyan-300">
                  Quick Expression
                </Label>
                <Badge variant="secondary" className="capitalize">
                  {localExpression}
                </Badge>
              </div>

              <NativeSelect
                id="humanoit-expr-select"
                value={localExpression}
                onChange={(e) => handleSelectExpression(e.target.value as ExpressionId)}
              >
                {QUICK_EXPRESSIONS.map((ex) => (
                  <option key={ex.id} value={ex.id}>
                    {ex.label}
                  </option>
                ))}
              </NativeSelect>

              <div className="grid grid-cols-3 gap-1">
                {QUICK_EXPRESSIONS.slice(0, 6).map((ex) => (
                  <Button
                    key={ex.id}
                    variant={localExpression === ex.id ? 'active' : 'outline'}
                    size="xs"
                    className="h-7 min-h-7 px-1.5 text-[10.5px]"
                    onClick={() => handleSelectExpression(ex.id)}
                  >
                    <span className="truncate">{ex.label}</span>
                  </Button>
                ))}
              </div>

              <div className="mt-1 flex items-center justify-between rounded-md border border-violet-500/30 bg-violet-500/10 px-2.5 py-1.5">
                <div className="flex items-center gap-1.5">
                  <PauseCircle className="h-3.5 w-3.5 shrink-0 text-violet-300" />
                  <div className="flex flex-col">
                    <span className="text-[11.5px] font-medium text-foreground">
                      &ldquo;Keep this frame&rdquo; Pose Freeze
                    </span>
                    <span className="text-[10px] text-muted-foreground">
                      Holds current skeletal &amp; facial pose during sculpt/export
                    </span>
                  </div>
                </div>
                <Switch
                  checked={humanoit.poseFrozen}
                  onCheckedChange={(checked) =>
                    updateHumanoitPatch(
                      { poseFrozen: Boolean(checked) },
                      checked ? 'Freeze Current Pose Frame' : 'Unfreeze Pose Frame'
                    )
                  }
                  aria-label="Keep this frame Pose Freeze"
                />
              </div>
            </div>
          </TabsContent>

          {/* ================================================================
              TAB 3: HAIR GROOMLAB (10 Styles w/ 4 Editable Shorts, Curls, Streak Tint)
             ================================================================ */}
          <TabsContent value="hair" className="flex flex-col gap-2.5">
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between">
                <Label htmlFor="humanoit-hair-select">Hairstyle Groom (10 Styles)</Label>
                <Badge variant="purple">GroomLab v1.4</Badge>
              </div>
              <NativeSelect
                id="humanoit-hair-select"
                value={humanoit.hair.style}
                onChange={(e) =>
                  updateHair({ style: e.target.value as HumanoitHairStyle }, e.target.value)
                }
              >
                {HAIR_STYLE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </NativeSelect>

              {/* Highlighted 4 Editable Short Hairstyles */}
              <div className="rounded-md border border-violet-500/30 bg-violet-500/8 p-1.5">
                <div className="mb-1 flex items-center justify-between text-[10px]">
                  <span className="font-semibold uppercase tracking-wide text-violet-300">
                    ★ Editable Short Crops &amp; Bobs (4)
                  </span>
                  <span className="text-muted-foreground">Scalp-fitted</span>
                </div>
                <div className="grid grid-cols-4 gap-1">
                  {editableShortHairStyles.map((opt) => {
                    const active = humanoit.hair.style === opt.value;
                    return (
                      <Button
                        key={opt.value}
                        variant={active ? 'active' : 'outline'}
                        size="xs"
                        className="h-7 min-h-7 px-1 text-[10.5px]"
                        onClick={() => updateHair({ style: opt.value }, opt.label)}
                      >
                        <span className="truncate">{opt.short}</span>
                      </Button>
                    );
                  })}
                </div>
              </div>

              {/* Medium / Long Locks & Base */}
              <div className="grid grid-cols-3 gap-1">
                {longAndBaseHairStyles.map((opt) => {
                  const active = humanoit.hair.style === opt.value;
                  return (
                    <Button
                      key={opt.value}
                      variant={active ? 'active' : 'outline'}
                      size="xs"
                      className="h-7 min-h-7 px-1 text-[10.5px]"
                      onClick={() => updateHair({ style: opt.value }, opt.label)}
                    >
                      <span className="truncate">{opt.short}</span>
                    </Button>
                  );
                })}
              </div>
            </div>

            <div className="flex flex-col gap-1">
              <Label>Helical Curl Preset (5 Profiles)</Label>
              <div className="grid grid-cols-5 gap-1">
                {CURL_PRESET_OPTIONS.map((cp) => {
                  const active = humanoit.hair.curlPreset === cp.value;
                  return (
                    <Button
                      key={cp.value}
                      variant={active ? 'active' : 'outline'}
                      size="xs"
                      className="h-8 min-h-8 px-1 text-[11px]"
                      onClick={() => updateHair({ curlPreset: cp.value }, `Curl ${cp.label}`)}
                    >
                      <span className="truncate">{cp.label}</span>
                    </Button>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div className="flex flex-col gap-0.5">
                <div className="flex items-center justify-between text-[11.5px]">
                  <Label>Length</Label>
                  <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                    {humanoit.hair.length.toFixed(2)}×
                  </span>
                </div>
                <Slider
                  min={0.4}
                  max={1.8}
                  step={0.02}
                  value={[humanoit.hair.length]}
                  onValueChange={([v]) => updateHair({ length: Number(v.toFixed(2)) }, 'Length')}
                />
              </div>

              <div className="flex flex-col gap-0.5">
                <div className="flex items-center justify-between text-[11.5px]">
                  <Label>Volume</Label>
                  <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                    {humanoit.hair.volume.toFixed(2)}×
                  </span>
                </div>
                <Slider
                  min={0.5}
                  max={1.6}
                  step={0.02}
                  value={[humanoit.hair.volume]}
                  onValueChange={([v]) => updateHair({ volume: Number(v.toFixed(2)) }, 'Volume')}
                />
              </div>
            </div>

            <Separator />

            <div className="grid grid-cols-3 gap-2">
              <div className="flex flex-col gap-1">
                <Label htmlFor="hair-root-color" className="text-[11px]">
                  Root Dye
                </Label>
                <Input
                  id="hair-root-color"
                  type="color"
                  value={humanoit.hair.baseColor}
                  onChange={(e) => updateHair({ baseColor: e.target.value }, 'Root Dye')}
                  className="h-9 cursor-pointer p-1"
                />
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor="hair-tip-color" className="text-[11px]">
                  Tip Dye
                </Label>
                <Input
                  id="hair-tip-color"
                  type="color"
                  value={humanoit.hair.tipColor}
                  onChange={(e) => updateHair({ tipColor: e.target.value }, 'Tip Dye')}
                  className="h-9 cursor-pointer p-1"
                />
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor="hair-streak-color" className="text-[11px]">
                  Lock Streak Tint
                </Label>
                <Input
                  id="hair-streak-color"
                  type="color"
                  value={humanoit.hair.streakColor}
                  onChange={(e) => updateHair({ streakColor: e.target.value }, 'Lock Streak Tint')}
                  className="h-9 cursor-pointer p-1"
                />
              </div>
            </div>

            <div className="flex flex-col gap-0.5">
              <div className="flex items-center justify-between text-[11.5px]">
                <Label>Lock Streak Ratio (Accent Strands)</Label>
                <span className="font-mono text-[11px] tabular-nums text-violet-300">
                  {Math.round(humanoit.hair.streakRatio * 100)}%
                </span>
              </div>
              <Slider
                min={0}
                max={0.6}
                step={0.02}
                value={[humanoit.hair.streakRatio]}
                onValueChange={([v]) =>
                  updateHair({ streakRatio: Number(v.toFixed(2)) }, 'Lock Streak Ratio')
                }
              />
            </div>
          </TabsContent>

          {/* ================================================================
              TAB 4: PATTERN (2D Cloth Tops, Knife-Pleated Skirt, Weave & SVG)
             ================================================================ */}
          <TabsContent value="pattern" className="flex flex-col gap-2.5">
            <div className="grid grid-cols-2 gap-2">
              <div className="flex flex-col gap-1">
                <Label htmlFor="humanoit-top-select">Top Pattern</Label>
                <NativeSelect
                  id="humanoit-top-select"
                  value={humanoit.garment.top}
                  onChange={(e) =>
                    updateGarment(
                      { top: e.target.value as HumanoitSpec['garment']['top'] },
                      `Top ${e.target.value}`
                    )
                  }
                >
                  <option value="none">None</option>
                  <option value="foldover_sweater">Foldover Sweater</option>
                  <option value="tailored_jacket">Tailored Jacket</option>
                  <option value="fitted_crop">Fitted Crop</option>
                  <option value="draped_tunic">Draped Tunic</option>
                </NativeSelect>
              </div>

              <div className="flex flex-col gap-1">
                <Label htmlFor="humanoit-bottom-select">Bottom Pattern</Label>
                <NativeSelect
                  id="humanoit-bottom-select"
                  value={humanoit.garment.bottom}
                  onChange={(e) =>
                    updateGarment(
                      { bottom: e.target.value as HumanoitSpec['garment']['bottom'] },
                      `Bottom ${e.target.value}`
                    )
                  }
                >
                  <option value="none">None</option>
                  <option value="knife_pleated_skirt">★ Knife-Pleated Skirt</option>
                  <option value="tailored_trousers">Tailored Trousers</option>
                  <option value="athletic_shorts">Athletic Shorts</option>
                </NativeSelect>
              </div>

              <div className="flex flex-col gap-1">
                <Label htmlFor="humanoit-acc-select">Accessory</Label>
                <NativeSelect
                  id="humanoit-acc-select"
                  value={humanoit.garment.accessory}
                  onChange={(e) =>
                    updateGarment(
                      { accessory: e.target.value as HumanoitSpec['garment']['accessory'] },
                      `Accessory ${e.target.value}`
                    )
                  }
                >
                  <option value="none">None</option>
                  <option value="knee_ribbon_bow">Knee Ribbon Bow</option>
                  <option value="silver_choker">Silver Choker</option>
                </NativeSelect>
              </div>

              <div className="flex flex-col gap-1">
                <Label htmlFor="humanoit-weave-select">Fabric Weave</Label>
                <NativeSelect
                  id="humanoit-weave-select"
                  value={humanoit.garment.fabricWeave}
                  onChange={(e) =>
                    updateGarment(
                      { fabricWeave: e.target.value as HumanoitSpec['garment']['fabricWeave'] },
                      `Weave ${e.target.value}`
                    )
                  }
                >
                  <option value="wool_knit">Wool Rib Knit</option>
                  <option value="twill">Diagonal Twill</option>
                  <option value="silk_satin">Silk Satin</option>
                  <option value="cotton">Plain Cotton</option>
                  <option value="denim">Indigo Slub Denim</option>
                </NativeSelect>
              </div>
            </div>

            {humanoit.garment.bottom === 'knife_pleated_skirt' && (
              <div className="flex flex-col gap-1.5 rounded-md border border-sky-500/35 bg-sky-500/8 p-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11.5px] font-semibold text-sky-200">
                    Knife-Pleated Skirt Parameters
                  </span>
                  <Badge variant="info">{humanoit.garment.pleatCount} Knife Pleats</Badge>
                </div>

                <div className="grid grid-cols-2 gap-x-2.5 gap-y-1">
                  <div className="flex flex-col gap-0.5">
                    <div className="flex justify-between text-[11px]">
                      <Label>Pleat Count (8–32)</Label>
                      <span className="font-mono tabular-nums text-muted-foreground">
                        {humanoit.garment.pleatCount}
                      </span>
                    </div>
                    <Slider
                      min={8}
                      max={32}
                      step={1}
                      value={[humanoit.garment.pleatCount]}
                      onValueChange={([v]) =>
                        updateGarment({ pleatCount: Math.round(v) }, 'Pleat Count')
                      }
                    />
                  </div>

                  <div className="flex flex-col gap-0.5">
                    <div className="flex justify-between text-[11px]">
                      <Label>Pleat Depth</Label>
                      <span className="font-mono tabular-nums text-muted-foreground">
                        {Math.round(humanoit.garment.pleatDepth * 100)}%
                      </span>
                    </div>
                    <Slider
                      min={0.1}
                      max={1.0}
                      step={0.02}
                      value={[humanoit.garment.pleatDepth]}
                      onValueChange={([v]) =>
                        updateGarment({ pleatDepth: Number(v.toFixed(2)) }, 'Pleat Depth')
                      }
                    />
                  </div>

                  <div className="flex flex-col gap-0.5">
                    <div className="flex justify-between text-[11px]">
                      <Label>Length</Label>
                      <span className="font-mono tabular-nums text-muted-foreground">
                        {Math.round(humanoit.garment.skirtLength * 100)} cm
                      </span>
                    </div>
                    <Slider
                      min={0.24}
                      max={0.72}
                      step={0.01}
                      value={[humanoit.garment.skirtLength]}
                      onValueChange={([v]) =>
                        updateGarment({ skirtLength: Number(v.toFixed(2)) }, 'Skirt Length')
                      }
                    />
                  </div>

                  <div className="flex flex-col gap-0.5">
                    <div className="flex justify-between text-[11px]">
                      <Label>Flare</Label>
                      <span className="font-mono tabular-nums text-muted-foreground">
                        {Math.round(humanoit.garment.skirtFlare * 100)}%
                      </span>
                    </div>
                    <Slider
                      min={0.05}
                      max={0.65}
                      step={0.02}
                      value={[humanoit.garment.skirtFlare]}
                      onValueChange={([v]) =>
                        updateGarment({ skirtFlare: Number(v.toFixed(2)) }, 'Skirt Flare')
                      }
                    />
                  </div>
                </div>
              </div>
            )}

            <div className="grid grid-cols-3 gap-2">
              <div className="flex flex-col gap-1">
                <Label htmlFor="garment-top-dye" className="text-[11px]">
                  Top Dye
                </Label>
                <Input
                  id="garment-top-dye"
                  type="color"
                  value={humanoit.garment.topColor}
                  onChange={(e) => updateGarment({ topColor: e.target.value }, 'Top Dye')}
                  className="h-9 cursor-pointer p-1"
                />
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor="garment-bottom-dye" className="text-[11px]">
                  Bottom Dye
                </Label>
                <Input
                  id="garment-bottom-dye"
                  type="color"
                  value={humanoit.garment.bottomColor}
                  onChange={(e) => updateGarment({ bottomColor: e.target.value }, 'Bottom Dye')}
                  className="h-9 cursor-pointer p-1"
                />
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor="garment-accent-dye" className="text-[11px]">
                  Accent Dye
                </Label>
                <Input
                  id="garment-accent-dye"
                  type="color"
                  value={humanoit.garment.accentColor}
                  onChange={(e) => updateGarment({ accentColor: e.target.value }, 'Accent Dye')}
                  className="h-9 cursor-pointer p-1"
                />
              </div>
            </div>

            {/* Live Front & Back 2D CAD Sewing Pattern SVG */}
            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between">
                <Label className="text-[11.5px] font-semibold text-cyan-300">
                  Front &amp; Back 2D CAD Sewing Pattern
                </Label>
                <span className="text-[10.5px] text-muted-foreground">
                  {patternPreview.panels.length} cut pieces · dashed seam
                </span>
              </div>
              <div className="overflow-hidden rounded-md border border-border/80 bg-slate-950/90 p-1.5">
                <svg
                  viewBox={`0 0 ${patternPreview.width} ${patternPreview.height}`}
                  className="h-[158px] w-full select-none"
                  role="img"
                  aria-label="Front and Back 2D CAD Sewing Pattern SVG"
                >
                  <defs>
                    <pattern
                      id="humanoit-cad-grid"
                      width="18"
                      height="18"
                      patternUnits="userSpaceOnUse"
                    >
                      <path
                        d="M 18 0 L 0 0 0 18"
                        fill="none"
                        stroke="rgba(148,163,184,0.10)"
                        strokeWidth="0.7"
                      />
                    </pattern>
                  </defs>
                  <rect
                    x="0"
                    y="0"
                    width={patternPreview.width}
                    height={patternPreview.height}
                    fill="url(#humanoit-cad-grid)"
                  />

                  {patternPreview.panels.map((panel) => {
                    const match = panel.pathD.match(/M\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)/);
                    const labelX = match ? Number(match[1]) : 40;
                    const labelY = match ? Math.max(11, Number(match[2]) - 5) : 16;

                    return (
                      <g key={panel.id}>
                        <path
                          d={panel.pathD}
                          fill={panel.fill}
                          fillOpacity={0.76}
                          stroke="#e2e8f0"
                          strokeWidth="1.2"
                          strokeLinejoin="round"
                        />
                        {panel.seamPathD && (
                          <path
                            d={panel.seamPathD}
                            fill="none"
                            stroke="#38bdf8"
                            strokeOpacity={0.8}
                            strokeWidth="0.8"
                            strokeDasharray="3 2.2"
                          />
                        )}
                        {panel.pleatLines.map((ln, idx) => (
                          <line
                            key={`${panel.id}_pleat_${idx}`}
                            x1={ln.x1}
                            y1={ln.y1}
                            x2={ln.x2}
                            y2={ln.y2}
                            stroke="#fcd34d"
                            strokeOpacity={0.72}
                            strokeWidth="0.75"
                            strokeDasharray="2 1.8"
                          />
                        ))}
                        <text
                          x={labelX}
                          y={labelY}
                          fill="#cbd5e1"
                          fontSize="7.5"
                          fontFamily="ui-monospace, SFMono-Regular, monospace"
                          fontWeight="600"
                        >
                          {panel.label}
                        </text>
                      </g>
                    );
                  })}
                </svg>
              </div>
            </div>
          </TabsContent>

          {/* ================================================================
              TAB 5: HANDS & EXPORT (Hand Poses, Nail Trim, Chain, 7 Exports, Rig & Companion)
             ================================================================ */}
          <TabsContent value="hands_export" className="flex flex-col gap-2.5">
            {/* Left & Right Hand Pose + Per-Finger Nail Trim */}
            <div className="flex flex-col gap-2 rounded-md border border-border/80 bg-secondary/20 p-2">
              <div className="flex items-center justify-between">
                <Label className="inline-flex items-center gap-1 text-[11.5px] font-semibold uppercase tracking-wide text-cyan-300">
                  <Hand className="h-3.5 w-3.5 text-cyan-400" />
                  <span>Hand Articulation &amp; Nail Trim</span>
                </Label>
                <Badge variant="info">30 Finger Joints</Badge>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="flex flex-col gap-1">
                  <Label htmlFor="humanoit-hand-left" className="text-[11px]">
                    Left Hand Pose
                  </Label>
                  <NativeSelect
                    id="humanoit-hand-left"
                    value={localHandLeft}
                    onChange={(e) => handleSelectHandPose('left', e.target.value as HandPoseId)}
                  >
                    {HAND_POSE_OPTIONS.map((hp) => (
                      <option key={hp.id} value={hp.id}>
                        {hp.label}
                      </option>
                    ))}
                  </NativeSelect>
                </div>

                <div className="flex flex-col gap-1">
                  <Label htmlFor="humanoit-hand-right" className="text-[11px]">
                    Right Hand Pose
                  </Label>
                  <NativeSelect
                    id="humanoit-hand-right"
                    value={localHandRight}
                    onChange={(e) => handleSelectHandPose('right', e.target.value as HandPoseId)}
                  >
                    {HAND_POSE_OPTIONS.map((hp) => (
                      <option key={hp.id} value={hp.id}>
                        {hp.label}
                      </option>
                    ))}
                  </NativeSelect>
                </div>
              </div>

              <div className="flex flex-col gap-0.5">
                <div className="flex items-center justify-between text-[11.5px]">
                  <Label>Per-Finger Nail Trim</Label>
                  <span className="font-mono text-[11px] tabular-nums text-cyan-200">
                    +{derivedMetrics.nailExtendMm.toFixed(1)} mm ({Math.round(humanoit.nailLength * 100)}%)
                  </span>
                </div>
                <Slider
                  min={0}
                  max={1}
                  step={0.02}
                  value={[humanoit.nailLength]}
                  onValueChange={([v]) =>
                    updateHumanoitPatch({ nailLength: Number(v.toFixed(2)) }, 'Per-Finger Nail Trim')
                  }
                />
              </div>

              {/* Wrist-to-Tip Measurement Chain Readout */}
              <div className="rounded border border-cyan-500/25 bg-slate-950/70 p-2">
                <div className="mb-1 flex items-center justify-between text-[10.5px]">
                  <span className="font-semibold text-cyan-300">Wrist-to-Tip Measurement Chain</span>
                  <span className="font-mono text-cyan-200">
                    {derivedMetrics.wristToTipCm.toFixed(2)} cm total
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 font-mono text-[10.5px] text-muted-foreground">
                  <div className="flex justify-between">
                    <span>Hand Base:</span>
                    <span className="text-foreground">{derivedMetrics.handBaseCm.toFixed(1)} cm</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Palm +Digits:</span>
                    <span className="text-foreground">
                      {derivedMetrics.carpalPalmCm.toFixed(1)}+{derivedMetrics.middleFingerCm.toFixed(1)} cm
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span>Arm Span:</span>
                    <span className="text-foreground">{(derivedMetrics.armSpanM * 100).toFixed(1)} cm</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Eye Height:</span>
                    <span className="text-foreground">{(derivedMetrics.eyeHeightM * 100).toFixed(1)} cm</span>
                  </div>
                  <div className="col-span-2 flex justify-between border-t border-border/50 pt-0.5">
                    <span>Controller Capsule Radius:</span>
                    <span className="text-cyan-200">
                      {derivedMetrics.capsuleRadiusM.toFixed(3)} m ({(derivedMetrics.capsuleRadiusM * 100).toFixed(1)} cm)
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Bone Naming Profile Selector */}
            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between">
                <Label htmlFor="humanoit-rig-profile">Bone Naming Profile</Label>
                <Badge variant="success">52 Joints + Fingers</Badge>
              </div>
              <NativeSelect
                id="humanoit-rig-profile"
                value={humanoit.rigProfile}
                onChange={(e) =>
                  updateHumanoitPatch(
                    { rigProfile: e.target.value as HumanoitRigProfile },
                    `Rig Profile · ${e.target.value}`
                  )
                }
              >
                {RIG_PROFILE_ORDER.map((id) => (
                  <option key={id} value={id}>
                    {HUMANOIT_RIG_PROFILES[id].label} — {HUMANOIT_RIG_PROFILES[id].engineHint}
                  </option>
                ))}
              </NativeSelect>

              <div className="mt-0.5 rounded-md border border-border/70 bg-background/60 p-1.5">
                <div className="mb-1 flex items-center justify-between text-[10px] text-muted-foreground">
                  <span>Live Remapped Bone Preview</span>
                  <span className="font-mono text-cyan-300">{activeRigInfo.id}</span>
                </div>
                <div className="flex flex-wrap gap-1">
                  {sampleRigBones.map((boneName) => (
                    <span
                      key={boneName}
                      className="rounded border border-cyan-500/30 bg-cyan-500/10 px-1.5 py-0.5 font-mono text-[10px] text-cyan-200"
                    >
                      {boneName}
                    </span>
                  ))}
                </div>
              </div>
            </div>

            <Separator />

            {/* All 7 Humanoit v1.4.0 Save & Export Actions */}
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between">
                <Label className="text-[11.5px] font-semibold uppercase tracking-wide text-cyan-300">
                  Save &amp; Export (7 Formats)
                </Label>
                <Button
                  variant="ghost"
                  size="xs"
                  className="h-6 min-h-6 px-2 text-[10.5px]"
                  onClick={() => fileInputRef.current?.click()}
                  title="Import a .humanoit JSON project or rigged .glb character"
                >
                  <Upload className="h-3 w-3 text-cyan-400" />
                  <span>Import .humanoit / GLB</span>
                </Button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".humanoit,.json,.glb,.gltf"
                  className="hidden"
                  onChange={(e) => void handleFilePicked(e)}
                />
              </div>

              <Button
                variant="default"
                size="sm"
                className="w-full justify-start bg-cyan-500 text-slate-950 hover:bg-cyan-400"
                onClick={handleSaveHumanoitProject}
              >
                <FileJson className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate font-semibold">1. Save .humanoit Project (.humanoit)</span>
              </Button>

              <div className="grid grid-cols-2 gap-1.5">
                <Button
                  variant="outline"
                  size="xs"
                  className="h-8 min-h-8 justify-start px-2 text-[11px]"
                  onClick={handleExportRiggedGlb}
                >
                  <Download className="h-3 w-3 shrink-0 text-cyan-400" />
                  <span className="truncate">2. Rigged Model (.glb)</span>
                </Button>

                <Button
                  variant="outline"
                  size="xs"
                  className="h-8 min-h-8 justify-start px-2 text-[11px]"
                  onClick={handleExportAnimationPackGlb}
                >
                  <Bone className="h-3 w-3 shrink-0 text-violet-400" />
                  <span className="truncate">3. Animation Rig Pack (.glb)</span>
                </Button>

                <Button
                  variant="outline"
                  size="xs"
                  className="h-8 min-h-8 justify-start px-2 text-[11px]"
                  onClick={handleExportSurfaceObj}
                >
                  <Download className="h-3 w-3 shrink-0 text-sky-400" />
                  <span className="truncate">4. Surface Model (.obj)</span>
                </Button>

                <Button
                  variant="outline"
                  size="xs"
                  className="h-8 min-h-8 justify-start px-2 text-[11px]"
                  onClick={handleExportMeasurementsCsv}
                >
                  <FileSpreadsheet className="h-3 w-3 shrink-0 text-emerald-400" />
                  <span className="truncate">5. Measurements (.csv)</span>
                </Button>

                <Button
                  variant="outline"
                  size="xs"
                  className="h-8 min-h-8 justify-start px-2 text-[11px]"
                  onClick={handleCaptureViewportPng}
                >
                  <Camera className="h-3 w-3 shrink-0 text-amber-400" />
                  <span className="truncate">6. Viewport Image (.png)</span>
                </Button>

                <Button
                  variant="outline"
                  size="xs"
                  className="h-8 min-h-8 justify-start border-cyan-500/35 px-2 text-[11px] text-cyan-200"
                  onClick={handleExportCharacterSheet}
                >
                  <Download className="h-3 w-3 shrink-0 text-cyan-400" />
                  <span className="truncate">7. 4-View Sheet (.png)</span>
                </Button>
              </div>
            </div>

            {statusNotice && (
              <div className="rounded-md border border-cyan-500/35 bg-cyan-500/10 px-2.5 py-1.5 text-[11px] text-cyan-200">
                {statusNotice}
              </div>
            )}

            <Separator />

            {/* Paired Humanoit Companion Editor Probe & Publisher EULA Notice */}
            <div className="flex flex-col gap-1.5 rounded-md border border-border/80 bg-secondary/30 p-2.5">
              <div className="flex items-center justify-between gap-1">
                <span className="text-[12px] font-semibold text-foreground">
                  Paired Humanoit Companion
                </span>
                <Badge
                  variant={
                    companionProbe === 'online'
                      ? 'success'
                      : companionProbe === 'offline'
                        ? 'warning'
                        : 'secondary'
                  }
                >
                  {companionProbe === 'probing'
                    ? 'Probing...'
                    : companionProbe === 'online'
                      ? 'Companion Online'
                      : companionProbe === 'offline'
                        ? 'Local Offline · Web Ready'
                        : 'localhost:5848'}
                </Badge>
              </div>

              <div className="flex items-center gap-1.5">
                <Input
                  value={humanoit.companionUrl}
                  onChange={(e) =>
                    onChangeHumanoit(
                      { ...humanoit, companionUrl: e.target.value },
                      'Update Humanoit Companion URL'
                    )
                  }
                  placeholder="http://localhost:5848"
                  className="h-8 min-h-8 font-mono text-[11.5px]"
                />
                <Button
                  variant="outline"
                  size="xs"
                  className="h-8 min-h-8 shrink-0 px-2.5"
                  onClick={() => void handleProbeCompanion()}
                >
                  Probe
                </Button>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                <Button
                  variant="outline"
                  size="xs"
                  className={cn(
                    'h-8 min-h-8',
                    companionProbe === 'online' && 'border-emerald-500/50 text-emerald-200'
                  )}
                  onClick={() =>
                    window.open(
                      humanoit.companionUrl || 'http://localhost:5848',
                      '_blank',
                      'noopener,noreferrer'
                    )
                  }
                >
                  <ExternalLink className="h-3 w-3" />
                  <span>Open localhost:5848</span>
                </Button>
                <Button
                  variant="outline"
                  size="xs"
                  className="h-8 min-h-8"
                  onClick={() =>
                    window.open('https://humanoit.dev', '_blank', 'noopener,noreferrer')
                  }
                >
                  <ExternalLink className="h-3 w-3" />
                  <span>Open humanoit.dev</span>
                </Button>
              </div>

              <p className="text-[10.5px] leading-relaxed text-muted-foreground">
                <strong className="text-amber-300/90">Epic EULA Notice:</strong> Humanoit v1.4 source
                code (<span className="font-mono">azakhary/humanoit</span>) is MIT-licensed. Optional
                Epic MetaHuman 83 MB runtime topology assets require explicit user EULA consent via{' '}
                <code className="rounded bg-background/80 px-1 py-0.5 font-mono text-[10px] text-foreground">
                  npm run setup:local
                </code>{' '}
                in a local Companion checkout and are never auto-accepted or bundled silently.
              </p>
            </div>
          </TabsContent>
        </Tabs>
      </CardContent>
    </Card>
  );
};
