import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Box,
  CheckCircle2,
  ChevronDown,
  Clock,
  Eye,
  LayoutGrid,
  Loader2,
  Maximize2,
  MessageSquare,
  Mouse,
  Play,
  Plus,
  Share2,
  Sparkles,
  Trash2,
  Trees,
  Wand2,
  X
} from 'lucide-react';
import type { AssetSpec, KimodoModelId } from '@modelscaper/schema';
import { cn } from '@/lib/utils';

export type WorkflowPortType = 'prompt' | 'image' | 'mesh' | 'rig' | 'params';

export interface WorkflowRunStepEvent {
  workflowId: string;
  nodeId: string;
  nodeKind: string;
  prompt?: string;
  params?: Record<string, unknown>;
}

export interface WorkflowBoardCanvasProps {
  spec: AssetSpec;
  activeTemplateId?: string;
  onTemplateChange?: (templateId: string) => void;
  onExecuteWorkflowStep?: (step: WorkflowRunStepEvent) => Promise<string | void> | string | void;
  onOpenIn3DStudio?: () => void;
  onOpenMockupGallery?: (prompt: string) => void;
  onAskAgentAboutWorkflow?: (workflowTitle: string, summary: string) => void;
}

interface PortSpec {
  id: string;
  label: string;
  type: WorkflowPortType;
  offsetY: number;
}

type NodeStatus = 'idle' | 'running' | 'done' | 'error';

interface WorkflowNodeData {
  id: string;
  kind:
    | 'prompt'
    | 'first_frame_rig'
    | 'kimodo_animate'
    | 'mockup_4view'
    | 'mesh_reconstruct'
    | 'autorig_glue'
    | 'motion_pack_export'
    | 'tpose_import'
    | 'wardrobe_armor'
    | 'humanoit_body'
    | 'humanoit_hair'
    | 'humanoit_garment'
    | 'humanoit_sheet'
    | 'treegen_palette'
    | 'treegen_lod'
    | 'treegen_forest';
  title: string;
  subtitle: string;
  captionIcon: WorkflowPortType | 'video';
  x: number;
  y: number;
  width: number;
  inputs: PortSpec[];
  outputs: PortSpec[];
  promptText?: string;
  extraStrings?: string[];
  params: Record<string, unknown>;
}

interface WorkflowEdge {
  id: string;
  fromNodeId: string;
  fromPortId: string;
  toNodeId: string;
  toPortId: string;
  portType: WorkflowPortType;
}

interface WorkflowTemplate {
  id: string;
  title: string;
  shortBadge: string;
  description: string;
  defaultZoom: number;
  defaultPan: { x: number; y: number };
  nodes: WorkflowNodeData[];
  edges: WorkflowEdge[];
}

interface WorkflowRunRecord {
  id: string;
  workflowId: string;
  workflowTitle: string;
  startedAt: string;
  durationMs: number;
  status: 'completed' | 'failed';
  stepSummaries: Array<{
    nodeId: string;
    title: string;
    output: string;
    elapsedMs: number;
  }>;
}

const PORT_META: Record<
  WorkflowPortType,
  { color: string; bg: string; border: string; glyph: string; label: string }
> = {
  prompt: {
    color: '#38bdf8',
    bg: '#0ea5e9',
    border: '#7dd3fc',
    glyph: 'T',
    label: 'Prompt / String'
  },
  image: {
    color: '#22c55e',
    bg: '#16a34a',
    border: '#86efac',
    glyph: '▣',
    label: '4-View / First Frame'
  },
  mesh: {
    color: '#a855f7',
    bg: '#9333ea',
    border: '#d8b4fe',
    glyph: '◈',
    label: '3D Character GLB'
  },
  rig: {
    color: '#06b6d4',
    bg: '#0891b2',
    border: '#67e8f9',
    glyph: '⚩',
    label: '65-Bone Rig & Glue'
  },
  params: {
    color: '#f59e0b',
    bg: '#d97706',
    border: '#fcd34d',
    glyph: '#',
    label: 'Params / Motion Pack'
  }
};

const KIMODO_MODELS: Array<{ id: KimodoModelId; label: string }> = [
  { id: 'Kimodo-SOMA-RP-v1.2', label: 'NVIDIA Kimodo SOMA-RP v1.2' },
  { id: 'Kimodo-SOMA-RP-ArdyRep-v1.2', label: 'Kimodo SOMA-RP ArdyRep v1.2' },
  { id: 'Kimodo-SOMA-SEED-v1.1', label: 'Kimodo SOMA-SEED v1.1' },
  { id: 'Kimodo-G1-RP-v1', label: 'Kimodo G1 Humanoid v1' },
  { id: 'Kimodo-SMPLX-RP-v1', label: 'Kimodo SMPL-X RP v1' }
];

const BASE_RIG_CHOICES = [
  'Tripo Female Base',
  'Tripo Male Base',
  'GNM v4',
  'Imported GLB'
] as const;

function buildTemplates(spec: AssetSpec): WorkflowTemplate[] {
  const activeCharPrompt =
    spec.externalPrompt && spec.externalPrompt.trim().length > 10
      ? spec.externalPrompt
      : 'Dark Crimson Endboss Warlord like Ganon in obsidian-red rune armor, weathered cape, glowing gauntlets, A-pose.';

  return [
    {
      id: 'kimodo-action',
      title: 'Character Action Animation (NVIDIA Kimodo)',
      shortBadge: 'Kimodo SOMA-RP',
      description:
        'Prompt + First-Frame Rig -> NVIDIA Kimodo SOMA-RP v1.2 65-bone motion diffusion with 0.0mm Foot-Ground IK lock.',
      defaultZoom: 0.92,
      defaultPan: { x: 46, y: 42 },
      nodes: [
        {
          id: 'node-prompt',
          kind: 'prompt',
          title: 'Prompt',
          subtitle: 'The instruction for the model.',
          captionIcon: 'prompt',
          x: 48,
          y: 52,
          width: 286,
          inputs: [],
          outputs: [{ id: 'out-prompt', label: 'Prompt', type: 'prompt', offsetY: 54 }],
          promptText:
            spec.kimodo?.prompt ??
            'The character takes a combat stance, sprints forward, slides low under an obstacle, and slashes upward into a hero pose.',
          extraStrings: [],
          params: {}
        },
        {
          id: 'node-first-frame',
          kind: 'first_frame_rig',
          title: 'First frame / Character Rig',
          subtitle: 'The frame & rigged character the clip starts on.',
          captionIcon: 'image',
          x: 48,
          y: 332,
          width: 286,
          inputs: [],
          outputs: [{ id: 'out-frame', label: 'First Frame', type: 'image', offsetY: 46 }],
          params: {
            baseRig:
              spec.externalGlbUrl?.includes('female')
                ? 'Tripo Female Base'
                : spec.engine === 'humanoit'
                  ? 'GNM v4'
                  : 'Tripo Male Base',
            poseGuard: 'A-Pose 38° Lock'
          }
        },
        {
          id: 'node-kimodo-hero',
          kind: 'kimodo_animate',
          title: 'Animate A Character · Kimodo-SOMA-RP-v1.2',
          subtitle: 'NVIDIA Kimodo 65-Bone Diffusion',
          captionIcon: 'video',
          x: 520,
          y: 52,
          width: 304,
          inputs: [
            { id: 'in-prompt', label: 'Prompt', type: 'prompt', offsetY: 368 },
            { id: 'in-frame', label: 'First frame', type: 'image', offsetY: 434 },
            { id: 'in-duration', label: 'Duration', type: 'params', offsetY: 500 }
          ],
          outputs: [{ id: 'out-mesh', label: 'Animated Character', type: 'mesh', offsetY: 28 }],
          params: {
            model: spec.kimodo?.model ?? 'Kimodo-SOMA-RP-v1.2',
            referenceSet: 'charpipe A-Pose + Fist Socket',
            rigBones: '65-Bone Humanoid',
            footGroundIkMm: '0.0mm',
            footSkateCleanup: true,
            durationSec: spec.kimodo?.durationSec ? Math.round(spec.kimodo.durationSec) : 6
          }
        }
      ],
      edges: [
        {
          id: 'e-kimodo-1',
          fromNodeId: 'node-prompt',
          fromPortId: 'out-prompt',
          toNodeId: 'node-kimodo-hero',
          toPortId: 'in-prompt',
          portType: 'prompt'
        },
        {
          id: 'e-kimodo-2',
          fromNodeId: 'node-first-frame',
          fromPortId: 'out-frame',
          toNodeId: 'node-kimodo-hero',
          toPortId: 'in-frame',
          portType: 'image'
        }
      ]
    },
    {
      id: 'charpipe-5stage',
      title: 'AI 3D Character Pipeline (charpipe 5-Stage)',
      shortBadge: 'charpipe 5-Stage',
      description:
        'bakboem/ai-3d-character-pipeline: Prompt -> 4-View A-Pose Mockups -> 3D Mesh -> <0.5° Auto-Rig & Glue -> 19 Motion Repairs (~1.1MB GLB).',
      defaultZoom: 0.72,
      defaultPan: { x: 24, y: 66 },
      nodes: [
        {
          id: 'cp-1-prompt',
          kind: 'prompt',
          title: '1. Character Prompt',
          subtitle: 'Archetype, outfit silhouette & palette.',
          captionIcon: 'prompt',
          x: 24,
          y: 120,
          width: 248,
          inputs: [],
          outputs: [{ id: 'out-prompt', label: 'Prompt', type: 'prompt', offsetY: 54 }],
          promptText: activeCharPrompt,
          extraStrings: ['38° A-pose arms separated, hollow-fist weapon grip ready'],
          params: {}
        },
        {
          id: 'cp-2-mockups',
          kind: 'mockup_4view',
          title: '2. 4-View Mockups (A-Pose Arm-Mask)',
          subtitle: 'FRONT | LEFT | BACK | RIGHT orthographic sheet.',
          captionIcon: 'image',
          x: 320,
          y: 96,
          width: 262,
          inputs: [{ id: 'in-prompt', label: 'Prompt', type: 'prompt', offsetY: 54 }],
          outputs: [{ id: 'out-4view', label: '4-View Sheet', type: 'image', offsetY: 54 }],
          params: {
            shoulderAngle: '38° Locked A-Pose',
            thumbGuard: 'Back-View Thumb Guard ON',
            candidate: 'Candidate A · Heroic Game Ready'
          }
        },
        {
          id: 'cp-3-reconstruct',
          kind: 'mesh_reconstruct',
          title: '3. 3D Reconstruction (Tripo v3.1 / Humanoit)',
          subtitle: 'Multi-view 3D mesh & PBR synthesis.',
          captionIcon: 'mesh',
          x: 632,
          y: 96,
          width: 264,
          inputs: [{ id: 'in-4view', label: '4-View', type: 'image', offsetY: 54 }],
          outputs: [{ id: 'out-mesh', label: '3D Mesh', type: 'mesh', offsetY: 54 }],
          params: {
            backend: 'Humanoit + Sculta Instant (0 cr)',
            altBackend: 'Tripo v3.1 Multi-View (130 cr)',
            polyTarget: 21000
          }
        },
        {
          id: 'cp-4-autorig',
          kind: 'autorig_glue',
          title: '4. AI Auto-Rig & Clothes Glue (<0.5° Sync)',
          subtitle: '65-bone skeleton, face jaw/eyes & fist bore.',
          captionIcon: 'rig',
          x: 946,
          y: 96,
          width: 266,
          inputs: [{ id: 'in-mesh', label: '3D Mesh', type: 'mesh', offsetY: 54 }],
          outputs: [{ id: 'out-rig', label: 'Synced Rig', type: 'rig', offsetY: 54 }],
          params: {
            boneDelta: '<0.42° Sync Verified',
            fistSocket: 'Hollow-Fist Bore Ø28mm',
            garmentGlue: 'Zero-Poke Skin Transfer'
          }
        },
        {
          id: 'cp-5-pack',
          kind: 'motion_pack_export',
          title: '5. Kimodo + 19 Motion Repairs -> ~1.1MB Pack',
          subtitle: 'T-to-A relax, foot-ground clamp & Draco GLB.',
          captionIcon: 'params',
          x: 1262,
          y: 78,
          width: 282,
          inputs: [{ id: 'in-rig', label: 'Rigged Character', type: 'rig', offsetY: 54 }],
          outputs: [{ id: 'out-pack', label: 'Engine Pack', type: 'params', offsetY: 54 }],
          params: {
            repairsCount: 19,
            clipsCount: 14,
            estimatedSize: '1.08 MB GLB',
            inPlaceClamp: true
          }
        }
      ],
      edges: [
        {
          id: 'cp-e1',
          fromNodeId: 'cp-1-prompt',
          fromPortId: 'out-prompt',
          toNodeId: 'cp-2-mockups',
          toPortId: 'in-prompt',
          portType: 'prompt'
        },
        {
          id: 'cp-e2',
          fromNodeId: 'cp-2-mockups',
          fromPortId: 'out-4view',
          toNodeId: 'cp-3-reconstruct',
          toPortId: 'in-4view',
          portType: 'image'
        },
        {
          id: 'cp-e3',
          fromNodeId: 'cp-3-reconstruct',
          fromPortId: 'out-mesh',
          toNodeId: 'cp-4-autorig',
          toPortId: 'in-mesh',
          portType: 'mesh'
        },
        {
          id: 'cp-e4',
          fromNodeId: 'cp-4-autorig',
          fromPortId: 'out-rig',
          toNodeId: 'cp-5-pack',
          toPortId: 'in-rig',
          portType: 'rig'
        }
      ]
    },
    {
      id: 'tpose-autorig-pack',
      title: 'T-Pose Import -> Auto-Rig, Clothes & Pack',
      shortBadge: 'T-Pose -> Rig',
      description:
        'Import raw T-Pose GLB + Sculta Armor Wardrobe -> 65-Bone Auto-Rigger & Fist Socket -> 12-Clip Basic Motion Baker.',
      defaultZoom: 0.86,
      defaultPan: { x: 40, y: 50 },
      nodes: [
        {
          id: 'tp-1-import',
          kind: 'tpose_import',
          title: 'Imported T-Pose GLB',
          subtitle: 'Unrigged or Mixamo mesh normalization.',
          captionIcon: 'mesh',
          x: 44,
          y: 72,
          width: 256,
          inputs: [],
          outputs: [{ id: 'out-mesh', label: 'Normalized Mesh', type: 'mesh', offsetY: 48 }],
          params: {
            sourceMesh: spec.name || 'Imported_Hero_TPose.glb',
            heightNorm: `${spec.measurements.heightM.toFixed(2)}m Y-Up`,
            tToARelax: '38° Shoulder Relax'
          }
        },
        {
          id: 'tp-2-wardrobe',
          kind: 'wardrobe_armor',
          title: 'Wardrobe & Sculta Armor',
          subtitle: 'Modular armor, cape & main-hand weapon.',
          captionIcon: 'params',
          x: 44,
          y: 282,
          width: 256,
          inputs: [],
          outputs: [{ id: 'out-gear', label: 'Wardrobe Spec', type: 'params', offsetY: 48 }],
          params: {
            torso: spec.gear.torso,
            shoulders: spec.gear.shoulders,
            mainHand: spec.gear.mainHand,
            cape: spec.gear.cape ? 'Cloth Cape ON' : 'No Cape'
          }
        },
        {
          id: 'tp-3-rigger',
          kind: 'autorig_glue',
          title: 'AI 65-Bone Auto-Rigger & Fist Socket',
          subtitle: 'Heat-diffusion weights & weapon bore.',
          captionIcon: 'rig',
          x: 374,
          y: 152,
          width: 274,
          inputs: [
            { id: 'in-mesh', label: 'Base Mesh', type: 'mesh', offsetY: 48 },
            { id: 'in-gear', label: 'Wardrobe', type: 'params', offsetY: 96 }
          ],
          outputs: [{ id: 'out-rig', label: '65-Bone Rig', type: 'rig', offsetY: 64 }],
          params: {
            boneDelta: '<0.38° Joint Alignment',
            fistSocket: 'Right-Hand Sword Grip Bore',
            garmentGlue: '4-Influence Weight Clamp'
          }
        },
        {
          id: 'tp-4-baker',
          kind: 'motion_pack_export',
          title: '12-Clip Basic Motion Baker -> Engine GLB',
          subtitle: 'Locomotion, slide, jump & combat pack.',
          captionIcon: 'params',
          x: 722,
          y: 136,
          width: 284,
          inputs: [{ id: 'in-rig', label: '65-Bone Rig', type: 'rig', offsetY: 56 }],
          outputs: [{ id: 'out-pack', label: 'Baked GLB', type: 'mesh', offsetY: 56 }],
          params: {
            repairsCount: 19,
            clipsCount: 12,
            estimatedSize: '1.14 MB (' + spec.engineProfile + ')',
            inPlaceClamp: true
          }
        }
      ],
      edges: [
        {
          id: 'tp-e1',
          fromNodeId: 'tp-1-import',
          fromPortId: 'out-mesh',
          toNodeId: 'tp-3-rigger',
          toPortId: 'in-mesh',
          portType: 'mesh'
        },
        {
          id: 'tp-e2',
          fromNodeId: 'tp-2-wardrobe',
          fromPortId: 'out-gear',
          toNodeId: 'tp-3-rigger',
          toPortId: 'in-gear',
          portType: 'params'
        },
        {
          id: 'tp-e3',
          fromNodeId: 'tp-3-rigger',
          fromPortId: 'out-rig',
          toNodeId: 'tp-4-baker',
          toPortId: 'in-rig',
          portType: 'rig'
        }
      ]
    },
    {
      id: 'humanoit-wardrobe',
      title: 'Humanoit Character & Pattern Wardrobe',
      shortBadge: 'Humanoit Studio',
      description:
        'Parametric body & 7-axis face sculpt -> GroomLab Strand Hair + 2D Sewing Pattern Garments -> Engine Rig Remap & 4-View Sheet.',
      defaultZoom: 0.85,
      defaultPan: { x: 38, y: 46 },
      nodes: [
        {
          id: 'hm-1-body',
          kind: 'humanoit_body',
          title: 'Body, Age & Face Landmarks',
          subtitle: 'Parametric proportions & 7-axis face sculpt.',
          captionIcon: 'params',
          x: 42,
          y: 162,
          width: 262,
          inputs: [],
          outputs: [{ id: 'out-body', label: 'Parametric Body', type: 'params', offsetY: 56 }],
          params: {
            template: spec.humanoit?.bodyTemplate ?? 'athletic',
            ageYears: spec.humanoit?.ageYears ?? 28,
            heightM: spec.measurements.heightM.toFixed(2) + 'm'
          }
        },
        {
          id: 'hm-2-hair',
          kind: 'humanoit_hair',
          title: 'GroomLab Strand Hair',
          subtitle: 'Procedural curl clumping & tip gradient.',
          captionIcon: 'mesh',
          x: 374,
          y: 62,
          width: 262,
          inputs: [{ id: 'in-body', label: 'Head Scaler', type: 'params', offsetY: 48 }],
          outputs: [{ id: 'out-hair', label: 'Hair Mesh', type: 'mesh', offsetY: 48 }],
          params: {
            style:
              spec.humanoit?.hair.style && spec.humanoit.hair.style !== 'none'
                ? spec.humanoit.hair.style
                : 'layered_waves',
            curlPreset: spec.humanoit?.hair.curlPreset ?? 'hollywood'
          }
        },
        {
          id: 'hm-3-garment',
          kind: 'humanoit_garment',
          title: '2D Sewing Pattern Garment',
          subtitle: 'Draped top, knife-pleated skirt & weave.',
          captionIcon: 'mesh',
          x: 374,
          y: 268,
          width: 262,
          inputs: [{ id: 'in-body', label: 'Body Fit', type: 'params', offsetY: 48 }],
          outputs: [{ id: 'out-garment', label: 'Pattern Mesh', type: 'mesh', offsetY: 48 }],
          params: {
            top:
              spec.humanoit?.garment.top && spec.humanoit.garment.top !== 'none'
                ? spec.humanoit.garment.top
                : 'tailored_jacket',
            bottom:
              spec.humanoit?.garment.bottom && spec.humanoit.garment.bottom !== 'none'
                ? spec.humanoit.garment.bottom
                : 'knife_pleated_skirt',
            weave: spec.humanoit?.garment.fabricWeave ?? 'wool_knit'
          }
        },
        {
          id: 'hm-4-remap',
          kind: 'humanoit_sheet',
          title: 'Engine Rig Remap & 4-View Sheet',
          subtitle: 'Mixamo / UE5 / Godot bone map + turnaround.',
          captionIcon: 'rig',
          x: 710,
          y: 138,
          width: 282,
          inputs: [
            { id: 'in-hair', label: 'Groom Hair', type: 'mesh', offsetY: 48 },
            { id: 'in-garment', label: 'Garments', type: 'mesh', offsetY: 96 }
          ],
          outputs: [{ id: 'out-sheet', label: '4-View & GLB', type: 'image', offsetY: 64 }],
          params: {
            rigProfile: spec.humanoit?.rigProfile ?? 'mixamo',
            sheetRes: '2048×512 Ortho PNG'
          }
        }
      ],
      edges: [
        {
          id: 'hm-e1',
          fromNodeId: 'hm-1-body',
          fromPortId: 'out-body',
          toNodeId: 'hm-2-hair',
          toPortId: 'in-body',
          portType: 'params'
        },
        {
          id: 'hm-e2',
          fromNodeId: 'hm-1-body',
          fromPortId: 'out-body',
          toNodeId: 'hm-3-garment',
          toPortId: 'in-body',
          portType: 'params'
        },
        {
          id: 'hm-e3',
          fromNodeId: 'hm-2-hair',
          fromPortId: 'out-hair',
          toNodeId: 'hm-4-remap',
          toPortId: 'in-hair',
          portType: 'mesh'
        },
        {
          id: 'hm-e4',
          fromNodeId: 'hm-3-garment',
          fromPortId: 'out-garment',
          toNodeId: 'hm-4-remap',
          toPortId: 'in-garment',
          portType: 'mesh'
        }
      ]
    },
    {
      id: 'treegen-biome',
      title: 'TreeGen Procedural Biome Scene',
      shortBadge: 'TreeGen Forest',
      description:
        'Biome & Species Palette -> Game/Mobile LOD Chain & Trunk Colliders -> Animated Vertex Wind Shader & Walkable Forest.',
      defaultZoom: 0.88,
      defaultPan: { x: 46, y: 60 },
      nodes: [
        {
          id: 'tg-1-palette',
          kind: 'treegen_palette',
          title: 'Biome & Species Palette',
          subtitle: 'Botanical preset, scatter count & relief.',
          captionIcon: 'prompt',
          x: 44,
          y: 132,
          width: 266,
          inputs: [],
          outputs: [{ id: 'out-biome', label: 'Biome Spec', type: 'prompt', offsetY: 54 }],
          promptText:
            'Ancient European Oak Grove with mossy granite boulders, winding footpath, and dappled golden canopy.',
          params: {
            biomeId: spec.treegen?.biomeId ?? 'european_oak_grove',
            treeCount: spec.treegen?.treeCount ?? 28
          }
        },
        {
          id: 'tg-2-lod',
          kind: 'treegen_lod',
          title: 'LOD Chain (Game/Mobile) & Colliders',
          subtitle: 'Billboard impostors + capsule trunk colliders.',
          captionIcon: 'mesh',
          x: 382,
          y: 124,
          width: 274,
          inputs: [{ id: 'in-biome', label: 'Biome Spec', type: 'prompt', offsetY: 54 }],
          outputs: [{ id: 'out-lod', label: 'LOD Forest Mesh', type: 'mesh', offsetY: 54 }],
          params: {
            qualityProfile: spec.treegen?.qualityProfile ?? 'game',
            collisionMode: spec.treegen?.collisionMode ?? 'trunk',
            scatterRocks: true
          }
        },
        {
          id: 'tg-3-wind',
          kind: 'treegen_forest',
          title: 'Wind Shader & Walkable Forest',
          subtitle: 'GPU gust field + 3rd-person playable terrain.',
          captionIcon: 'params',
          x: 728,
          y: 116,
          width: 282,
          inputs: [{ id: 'in-lod', label: 'LOD Meshes', type: 'mesh', offsetY: 54 }],
          outputs: [{ id: 'out-scene', label: 'Walkable Scene', type: 'mesh', offsetY: 54 }],
          params: {
            shaderStyle: spec.treegen?.shaderStyle ?? 'realism',
            windStrength: spec.treegen?.windStrength ?? 0.45,
            trail: true
          }
        }
      ],
      edges: [
        {
          id: 'tg-e1',
          fromNodeId: 'tg-1-palette',
          fromPortId: 'out-biome',
          toNodeId: 'tg-2-lod',
          toPortId: 'in-biome',
          portType: 'prompt'
        },
        {
          id: 'tg-e2',
          fromNodeId: 'tg-2-lod',
          fromPortId: 'out-lod',
          toNodeId: 'tg-3-wind',
          toPortId: 'in-lod',
          portType: 'mesh'
        }
      ]
    }
  ];
}

/**
 * Renders the stylized Layer.ai Hero Character Action Cover inside Node 3 (or First Frame thumbnail)
 */
const HeroCoverPreview: React.FC<{
  primaryColor: string;
  accentColor: string;
  hairColor: string;
  promptSnippet: string;
  compact?: boolean;
  isRunning?: boolean;
}> = ({ primaryColor, accentColor, hairColor, promptSnippet, compact = false, isRunning = false }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    // Studio backdrop matching Layer.ai neutral cool studio gradient
    const bg = ctx.createRadialGradient(w * 0.5, h * 0.36, w * 0.06, w * 0.5, h * 0.52, w * 0.78);
    bg.addColorStop(0, '#eef2f7');
    bg.addColorStop(0.58, '#cbd5e1');
    bg.addColorStop(1, '#64748b');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Subtle action motion arc behind character
    ctx.save();
    ctx.strokeStyle = isRunning ? '#8b5cf6' : accentColor;
    ctx.globalAlpha = isRunning ? 0.55 : 0.25;
    ctx.lineWidth = compact ? 2 : 3.5;
    ctx.beginPath();
    ctx.arc(w * 0.5, h * 0.48, w * 0.36, Math.PI * 0.85, Math.PI * 1.95);
    ctx.stroke();
    ctx.restore();

    const cx = w * 0.5;
    const headY = h * 0.23;
    const headR = w * 0.105;

    // Cape / jacket silhouette shadow
    ctx.fillStyle = 'rgba(15, 23, 42, 0.18)';
    ctx.beginPath();
    ctx.ellipse(cx + 4, h * 0.62, w * 0.29, h * 0.34, 0, 0, Math.PI * 2);
    ctx.fill();

    // Outer jacket / armor shoulders (bomber / cuirass silhouette like image_2.png)
    const jacketGrad = ctx.createLinearGradient(cx - w * 0.28, h * 0.34, cx + w * 0.28, h * 0.88);
    jacketGrad.addColorStop(0, primaryColor);
    jacketGrad.addColorStop(1, '#1e293b');
    ctx.fillStyle = jacketGrad;
    ctx.beginPath();
    ctx.moveTo(cx - w * 0.23, h * 0.39);
    ctx.quadraticCurveTo(cx, h * 0.32, cx + w * 0.23, h * 0.39);
    ctx.lineTo(cx + w * 0.31, h * 0.69);
    ctx.quadraticCurveTo(cx + w * 0.22, h * 0.94, cx + w * 0.14, h * 0.98);
    ctx.lineTo(cx - w * 0.14, h * 0.98);
    ctx.quadraticCurveTo(cx - w * 0.22, h * 0.94, cx - w * 0.31, h * 0.69);
    ctx.closePath();
    ctx.fill();

    // Inner tee / chest plate
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.moveTo(cx - w * 0.085, h * 0.38);
    ctx.lineTo(cx + w * 0.085, h * 0.38);
    ctx.lineTo(cx + w * 0.065, h * 0.84);
    ctx.lineTo(cx - w * 0.065, h * 0.84);
    ctx.closePath();
    ctx.fill();

    // Collar & sleeve trim stripes matching Layer.ai jacket cuffs
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = compact ? 2 : 4;
    ctx.beginPath();
    ctx.moveTo(cx - w * 0.095, h * 0.38);
    ctx.lineTo(cx - w * 0.11, h * 0.84);
    ctx.moveTo(cx + w * 0.095, h * 0.38);
    ctx.lineTo(cx + w * 0.11, h * 0.84);
    ctx.stroke();

    // Dark ribbed cuffs at wrists
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.roundRect(cx - w * 0.25, h * 0.72, w * 0.09, h * 0.08, 4);
    ctx.roundRect(cx + w * 0.16, h * 0.72, w * 0.09, h * 0.08, 4);
    ctx.fill();

    // Neck & Head
    ctx.fillStyle = '#d99b72';
    ctx.fillRect(cx - headR * 0.38, headY + headR * 0.7, headR * 0.76, headR * 0.72);
    ctx.beginPath();
    ctx.ellipse(cx, headY, headR * 0.92, headR * 1.08, 0, 0, Math.PI * 2);
    ctx.fill();

    // Stylized sunglasses / visor
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.roundRect(cx - headR * 0.78, headY - headR * 0.18, headR * 0.68, headR * 0.38, 3);
    ctx.roundRect(cx + headR * 0.1, headY - headR * 0.18, headR * 0.68, headR * 0.38, 3);
    ctx.fill();
    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(cx - headR * 0.1, headY - headR * 0.04);
    ctx.lineTo(cx + headR * 0.1, headY - headR * 0.04);
    ctx.stroke();

    // Spiky stylized hair locks
    ctx.fillStyle = hairColor;
    ctx.beginPath();
    ctx.moveTo(cx - headR * 1.05, headY - headR * 0.18);
    ctx.lineTo(cx - headR * 0.95, headY - headR * 1.15);
    ctx.lineTo(cx - headR * 0.35, headY - headR * 0.95);
    ctx.lineTo(cx + headR * 0.05, headY - headR * 1.38);
    ctx.lineTo(cx + headR * 0.45, headY - headR * 0.98);
    ctx.lineTo(cx + headR * 1.05, headY - headR * 1.12);
    ctx.lineTo(cx + headR * 1.02, headY - headR * 0.15);
    ctx.quadraticCurveTo(cx, headY - headR * 0.62, cx - headR * 1.05, headY - headR * 0.18);
    ctx.closePath();
    ctx.fill();

    if (!compact) {
      // Subtle 65-bone SOMA skeleton overlay ticks on joints
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.7)';
      ctx.lineWidth = 1.4;
      const joints: Array<[number, number]> = [
        [cx, headY + headR * 1.2],
        [cx - w * 0.19, h * 0.42],
        [cx + w * 0.19, h * 0.42],
        [cx - w * 0.24, h * 0.61],
        [cx + w * 0.24, h * 0.61],
        [cx, h * 0.62]
      ];
      for (const [jx, jy] of joints) {
        ctx.beginPath();
        ctx.arc(jx, jy, 3.2, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
  }, [primaryColor, accentColor, hairColor, promptSnippet, compact, isRunning]);

  return (
    <canvas
      ref={canvasRef}
      width={compact ? 112 : 340}
      height={compact ? 112 : 310}
      className={cn('block w-full h-full object-cover', compact ? 'rounded-lg' : '')}
    />
  );
};

export const WorkflowBoardCanvas: React.FC<WorkflowBoardCanvasProps> = ({
  spec,
  activeTemplateId,
  onTemplateChange,
  onExecuteWorkflowStep,
  onOpenIn3DStudio,
  onOpenMockupGallery,
  onAskAgentAboutWorkflow
}) => {
  const templates = useMemo(() => buildTemplates(spec), [spec]);
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(
    activeTemplateId && templates.some((t) => t.id === activeTemplateId)
      ? activeTemplateId
      : 'kimodo-action'
  );

  const activeTemplate = useMemo(
    () => templates.find((t) => t.id === selectedTemplateId) ?? templates[0],
    [templates, selectedTemplateId]
  );

  const [nodes, setNodes] = useState<WorkflowNodeData[]>(() => activeTemplate.nodes);
  const [edges, setEdges] = useState<WorkflowEdge[]>(() => activeTemplate.edges);
  const [zoom, setZoom] = useState<number>(activeTemplate.defaultZoom);
  const [pan, setPan] = useState<{ x: number; y: number }>(activeTemplate.defaultPan);

  const [nodeStatuses, setNodeStatuses] = useState<Record<string, NodeStatus>>({});
  const [nodeOutputs, setNodeOutputs] = useState<Record<string, string>>({});
  const [isRunningWorkflow, setIsRunningWorkflow] = useState(false);
  const [runHistory, setRunHistory] = useState<WorkflowRunRecord[]>([]);
  const [showRunsPopover, setShowRunsPopover] = useState(false);
  const [showTemplateMenu, setShowTemplateMenu] = useState(false);
  const [showAddNodeMenu, setShowAddNodeMenu] = useState(false);
  const [showZoomMenu, setShowZoomMenu] = useState(false);
  const [showNavTip, setShowNavTip] = useState(true);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Interaction refs & states
  const boardRef = useRef<HTMLDivElement | null>(null);
  const [draggingCanvas, setDraggingCanvas] = useState<{
    startClientX: number;
    startClientY: number;
    origPanX: number;
    origPanY: number;
  } | null>(null);

  const [draggingNode, setDraggingNode] = useState<{
    nodeId: string;
    startClientX: number;
    startClientY: number;
    origX: number;
    origY: number;
  } | null>(null);

  const [connectingFrom, setConnectingFrom] = useState<{
    nodeId: string;
    portId: string;
    portType: WorkflowPortType;
    cursorX: number;
    cursorY: number;
  } | null>(null);

  const pinchRef = useRef<{
    initialDist: number;
    initialZoom: number;
    midX: number;
    midY: number;
    worldMidX: number;
    worldMidY: number;
  } | null>(null);

  const fitNodesListToViewport = useCallback((targetNodes: WorkflowNodeData[]) => {
    const rect = boardRef.current?.getBoundingClientRect();
    if (!rect || rect.width < 40 || rect.height < 40 || targetNodes.length === 0) {
      return false;
    }
    const minX = Math.min(...targetNodes.map((n) => n.x));
    const minY = Math.min(...targetNodes.map((n) => n.y));
    const maxX = Math.max(...targetNodes.map((n) => n.x + n.width));
    const maxY = Math.max(
      ...targetNodes.map((n) => n.y + (n.kind === 'kimodo_animate' ? 560 : 265))
    );
    const padX = rect.width < 640 ? 44 : 110;
    const padY = rect.width < 640 ? 96 : 130;
    const contentW = Math.max(300, maxX - minX + padX);
    const contentH = Math.max(260, maxY - minY + padY);
    const targetZoom = Math.min(
      1.15,
      Math.max(0.32, Math.min(rect.width / contentW, (rect.height - 56) / contentH))
    );
    const z = Number(targetZoom.toFixed(2));
    setZoom(z);
    setPan({
      x: Math.round((rect.width - (maxX - minX) * z) / 2 - minX * z),
      y: Math.max(12, Math.round((rect.height - 48 - (maxY - minY) * z) / 2 - minY * z))
    });
    return true;
  }, []);

  // Auto-fit entire node graph automatically on narrow/mobile viewports (< 768px) on initial mount
  useEffect(() => {
    const raf = window.requestAnimationFrame(() => {
      const rect = boardRef.current?.getBoundingClientRect();
      if (rect && rect.width > 40 && rect.width < 768) {
        fitNodesListToViewport(nodes);
      }
    });
    return () => window.cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sync external activeTemplateId prop when changed by parent
  useEffect(() => {
    if (
      activeTemplateId &&
      activeTemplateId !== selectedTemplateId &&
      templates.some((t) => t.id === activeTemplateId)
    ) {
      const tpl = templates.find((t) => t.id === activeTemplateId)!;
      setSelectedTemplateId(tpl.id);
      setNodes(tpl.nodes);
      setEdges(tpl.edges);
      setNodeStatuses({});
      setNodeOutputs({});
      const rect = boardRef.current?.getBoundingClientRect();
      if (!rect || rect.width >= 768 || !fitNodesListToViewport(tpl.nodes)) {
        setZoom(tpl.defaultZoom);
        setPan(tpl.defaultPan);
      }
    }
  }, [activeTemplateId, selectedTemplateId, templates, fitNodesListToViewport]);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => {
      setToastMsg((prev) => (prev === msg ? null : prev));
    }, 3200);
  }, []);

  const switchTemplate = useCallback(
    (templateId: string) => {
      const tpl = templates.find((t) => t.id === templateId);
      if (!tpl) return;
      setSelectedTemplateId(tpl.id);
      setNodes(tpl.nodes);
      setEdges(tpl.edges);
      setNodeStatuses({});
      setNodeOutputs({});
      setShowTemplateMenu(false);
      const rect = boardRef.current?.getBoundingClientRect();
      if (!rect || rect.width >= 768 || !fitNodesListToViewport(tpl.nodes)) {
        setZoom(tpl.defaultZoom);
        setPan(tpl.defaultPan);
      }
      onTemplateChange?.(tpl.id);
    },
    [templates, onTemplateChange, fitNodesListToViewport]
  );

  // Escape cancels wire connection & menus
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setConnectingFrom(null);
        setShowTemplateMenu(false);
        setShowAddNodeMenu(false);
        setShowZoomMenu(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Mouse/touch pointer move / up handlers for canvas panning, node dragging & wire drawing
  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      if (pinchRef.current) return;
      if (draggingCanvas) {
        setPan({
          x: draggingCanvas.origPanX + (e.clientX - draggingCanvas.startClientX),
          y: draggingCanvas.origPanY + (e.clientY - draggingCanvas.startClientY)
        });
      } else if (draggingNode) {
        const dx = (e.clientX - draggingNode.startClientX) / zoom;
        const dy = (e.clientY - draggingNode.startClientY) / zoom;
        setNodes((prev) =>
          prev.map((n) =>
            n.id === draggingNode.nodeId
              ? {
                  ...n,
                  x: Math.round(draggingNode.origX + dx),
                  y: Math.round(draggingNode.origY + dy)
                }
              : n
          )
        );
      } else if (connectingFrom && boardRef.current) {
        const rect = boardRef.current.getBoundingClientRect();
        const cx = (e.clientX - rect.left - pan.x) / zoom;
        const cy = (e.clientY - rect.top - pan.y) / zoom;
        setConnectingFrom((prev) => (prev ? { ...prev, cursorX: cx, cursorY: cy } : null));
      }
    };

    const onPointerUp = () => {
      setDraggingCanvas(null);
      setDraggingNode(null);
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
    };
  }, [draggingCanvas, draggingNode, connectingFrom, pan, zoom]);

  const handleWheel = useCallback(
    (e: React.WheelEvent<HTMLDivElement>) => {
      e.preventDefault();
      const rect = boardRef.current?.getBoundingClientRect();
      if (!rect) return;

      // Support Ctrl+wheel zoom and smooth wheel zoom (32% to 140%)
      const factor = e.deltaY < 0 ? 1.08 : 0.925;
      const nextZoom = Math.min(1.4, Math.max(0.32, Number((zoom * factor).toFixed(3))));
      const mouseX = e.clientX - rect.left;
      const mouseY = e.clientY - rect.top;

      // Keep cursor world coordinate anchored during zoom
      const worldX = (mouseX - pan.x) / zoom;
      const worldY = (mouseY - pan.y) / zoom;
      setZoom(nextZoom);
      setPan({
        x: mouseX - worldX * nextZoom,
        y: mouseY - worldY * nextZoom
      });
    },
    [zoom, pan]
  );

  const fitCanvasToNodes = useCallback(() => {
    if (!fitNodesListToViewport(nodes)) {
      setZoom(1);
      setPan({ x: 48, y: 48 });
    }
  }, [nodes, fitNodesListToViewport]);

  const organizeNodes = useCallback(() => {
    // Compute topological depth of each node and arrange cleanly in columns
    const depthMap = new Map<string, number>();
    nodes.forEach((n) => depthMap.set(n.id, 0));
    for (let pass = 0; pass < nodes.length; pass++) {
      for (const edge of edges) {
        const dFrom = depthMap.get(edge.fromNodeId) ?? 0;
        const dTo = depthMap.get(edge.toNodeId) ?? 0;
        if (dFrom + 1 > dTo) {
          depthMap.set(edge.toNodeId, dFrom + 1);
        }
      }
    }
    const columns = new Map<number, WorkflowNodeData[]>();
    for (const n of nodes) {
      const col = depthMap.get(n.id) ?? 0;
      const arr = columns.get(col) ?? [];
      arr.push(n);
      columns.set(col, arr);
    }

    const updated = nodes.map((n) => {
      const col = depthMap.get(n.id) ?? 0;
      const siblings = columns.get(col) ?? [n];
      const idx = siblings.findIndex((s) => s.id === n.id);
      return {
        ...n,
        x: 48 + col * 344,
        y: 64 + idx * 288
      };
    });
    setNodes(updated);
    const rect = boardRef.current?.getBoundingClientRect();
    if (rect && rect.width < 768) {
      fitNodesListToViewport(updated);
    }
    showToast('Organized workflow nodes into clean topological columns.');
  }, [nodes, edges, showToast, fitNodesListToViewport]);

  const getPortCanvasCoords = useCallback(
    (nodeId: string, portId: string, side: 'in' | 'out'): { x: number; y: number } | null => {
      const node = nodes.find((n) => n.id === nodeId);
      if (!node) return null;
      const list = side === 'in' ? node.inputs : node.outputs;
      const port = list.find((p) => p.id === portId);
      if (!port) return null;
      return {
        x: side === 'in' ? node.x : node.x + node.width,
        y: node.y + port.offsetY
      };
    },
    [nodes]
  );

  const handleStartConnect = (
    e: React.MouseEvent,
    nodeId: string,
    port: PortSpec
  ) => {
    e.stopPropagation();
    const coords = getPortCanvasCoords(nodeId, port.id, 'out');
    if (!coords) return;
    setConnectingFrom({
      nodeId,
      portId: port.id,
      portType: port.type,
      cursorX: coords.x + 24,
      cursorY: coords.y
    });
  };

  const handleCompleteConnect = (
    e: React.MouseEvent,
    targetNodeId: string,
    targetPort: PortSpec
  ) => {
    e.stopPropagation();
    if (!connectingFrom) return;
    if (connectingFrom.nodeId === targetNodeId) {
      setConnectingFrom(null);
      return;
    }
    const newEdge: WorkflowEdge = {
      id: `edge-${Date.now().toString(36)}`,
      fromNodeId: connectingFrom.nodeId,
      fromPortId: connectingFrom.portId,
      toNodeId: targetNodeId,
      toPortId: targetPort.id,
      portType: connectingFrom.portType
    };
    setEdges((prev) => [
      ...prev.filter((ed) => !(ed.toNodeId === targetNodeId && ed.toPortId === targetPort.id)),
      newEdge
    ]);
    setConnectingFrom(null);
    showToast(`Linked ${PORT_META[connectingFrom.portType].label} -> ${targetPort.label}`);
  };

  const removeEdge = (edgeId: string) => {
    setEdges((prev) => prev.filter((e) => e.id !== edgeId));
  };

  const updateNode = (nodeId: string, patch: Partial<WorkflowNodeData>) => {
    setNodes((prev) => prev.map((n) => (n.id === nodeId ? { ...n, ...patch } : n)));
  };

  const updateNodeParam = (nodeId: string, key: string, value: unknown) => {
    setNodes((prev) =>
      prev.map((n) =>
        n.id === nodeId ? { ...n, params: { ...n.params, [key]: value } } : n
      )
    );
  };

  const addNewNode = (kind: WorkflowNodeData['kind']) => {
    const id = `node-${kind}-${Date.now().toString(36).slice(-4)}`;
    const maxX = nodes.length > 0 ? Math.max(...nodes.map((n) => n.x)) : 80;
    const baseX = Math.min(maxX + 120, 920);
    const baseY = 120 + ((nodes.length * 46) % 220);

    const presets: Record<string, Omit<WorkflowNodeData, 'id' | 'x' | 'y'>> = {
      prompt: {
        kind: 'prompt',
        title: 'Prompt',
        subtitle: 'The instruction for the model.',
        captionIcon: 'prompt',
        width: 268,
        inputs: [],
        outputs: [{ id: 'out-prompt', label: 'Prompt', type: 'prompt', offsetY: 54 }],
        promptText: 'Armored dark fantasy knight in locked 38° A-pose with glowing crimson runes.',
        extraStrings: [],
        params: {}
      },
      mockup_4view: {
        kind: 'mockup_4view',
        title: '4-View Orthographic Mockups',
        subtitle: 'FRONT | LEFT | BACK | RIGHT A-pose.',
        captionIcon: 'image',
        width: 264,
        inputs: [{ id: 'in-prompt', label: 'Prompt', type: 'prompt', offsetY: 54 }],
        outputs: [{ id: 'out-4view', label: '4-View Sheet', type: 'image', offsetY: 54 }],
        params: {
          shoulderAngle: '38° Locked A-Pose',
          thumbGuard: 'Back-View Thumb Guard ON'
        }
      },
      mesh_reconstruct: {
        kind: 'mesh_reconstruct',
        title: '3D Reconstruction (Tripo / Humanoit)',
        subtitle: 'Multi-view 3D character mesh.',
        captionIcon: 'mesh',
        width: 266,
        inputs: [{ id: 'in-4view', label: '4-View', type: 'image', offsetY: 54 }],
        outputs: [{ id: 'out-mesh', label: '3D Mesh', type: 'mesh', offsetY: 54 }],
        params: { backend: 'Humanoit + Sculta Instant', polyTarget: 21000 }
      },
      autorig_glue: {
        kind: 'autorig_glue',
        title: 'AI 65-Bone Auto-Rig & Glue',
        subtitle: '<0.5° joint sync & hollow-fist bore.',
        captionIcon: 'rig',
        width: 266,
        inputs: [{ id: 'in-mesh', label: 'Mesh', type: 'mesh', offsetY: 54 }],
        outputs: [{ id: 'out-rig', label: 'Synced Rig', type: 'rig', offsetY: 54 }],
        params: { boneDelta: '<0.42° Sync', fistSocket: 'Hollow-Fist Bore' }
      },
      kimodo_animate: {
        kind: 'kimodo_animate',
        title: 'Animate A Character · Kimodo-SOMA-RP-v1.2',
        subtitle: 'NVIDIA Kimodo 65-Bone Diffusion',
        captionIcon: 'video',
        width: 300,
        inputs: [
          { id: 'in-prompt', label: 'Prompt', type: 'prompt', offsetY: 368 },
          { id: 'in-frame', label: 'First frame', type: 'image', offsetY: 434 },
          { id: 'in-duration', label: 'Duration', type: 'params', offsetY: 500 }
        ],
        outputs: [{ id: 'out-mesh', label: 'Animated GLB', type: 'mesh', offsetY: 28 }],
        params: {
          model: 'Kimodo-SOMA-RP-v1.2',
          referenceSet: 'charpipe A-Pose',
          rigBones: '65-Bone Humanoid',
          footGroundIkMm: '0.0mm',
          durationSec: 6
        }
      },
      humanoit_garment: {
        kind: 'humanoit_garment',
        title: 'Humanoit Pattern Wardrobe',
        subtitle: '2D sewing drape & strand hair.',
        captionIcon: 'params',
        width: 262,
        inputs: [{ id: 'in-body', label: 'Body', type: 'params', offsetY: 48 }],
        outputs: [{ id: 'out-garment', label: 'Wardrobe Mesh', type: 'mesh', offsetY: 48 }],
        params: { top: 'tailored_jacket', bottom: 'knife_pleated_skirt', weave: 'wool_knit' }
      },
      treegen_palette: {
        kind: 'treegen_palette',
        title: 'TreeGen Biome Scatter',
        subtitle: 'Procedural species, rocks & wind.',
        captionIcon: 'mesh',
        width: 266,
        inputs: [],
        outputs: [{ id: 'out-biome', label: 'Biome Spec', type: 'mesh', offsetY: 54 }],
        promptText: 'Japanese Sakura Garden with stone lanterns and gentle petal wind.',
        params: { biomeId: 'japanese_sakura_garden', treeCount: 24 }
      },
      motion_pack_export: {
        kind: 'motion_pack_export',
        title: 'Engine GLB Pack Export (~1.1MB)',
        subtitle: '19 motion repairs + Draco compression.',
        captionIcon: 'params',
        width: 274,
        inputs: [{ id: 'in-rig', label: 'Rig', type: 'rig', offsetY: 54 }],
        outputs: [{ id: 'out-pack', label: 'Engine GLB', type: 'params', offsetY: 54 }],
        params: { repairsCount: 19, clipsCount: 14, estimatedSize: '1.08 MB GLB' }
      }
    };

    const preset = presets[kind] ?? presets.prompt;
    setNodes((prev) => [...prev, { ...preset, id, x: baseX, y: baseY }]);
    setShowAddNodeMenu(false);
    showToast(`Added "${preset.title}" node to board.`);
  };

  const deleteNode = (nodeId: string) => {
    setNodes((prev) => prev.filter((n) => n.id !== nodeId));
    setEdges((prev) => prev.filter((e) => e.fromNodeId !== nodeId && e.toNodeId !== nodeId));
  };

  // Resolve upstream connected prompt & first-frame info for live preview inside downstream nodes
  const linkedPromptForNode = useCallback(
    (targetNodeId: string): string => {
      const incoming = edges.find(
        (e) => e.toNodeId === targetNodeId && e.portType === 'prompt'
      );
      if (!incoming) {
        const anyPrompt = nodes.find((n) => n.promptText);
        return anyPrompt?.promptText ?? '';
      }
      const src = nodes.find((n) => n.id === incoming.fromNodeId);
      if (!src) return '';
      const extra = src.extraStrings?.length ? ' ' + src.extraStrings.join(' ') : '';
      return `${src.promptText ?? ''}${extra}`.trim();
    },
    [edges, nodes]
  );

  const linkedRigForNode = useCallback(
    (targetNodeId: string): string => {
      const incoming = edges.find(
        (e) => e.toNodeId === targetNodeId && e.portType === 'image'
      );
      if (!incoming) return 'tripo_apose_rig.png';
      const src = nodes.find((n) => n.id === incoming.fromNodeId);
      const baseRig = src?.params?.baseRig;
      return typeof baseRig === 'string'
        ? `${baseRig.toLowerCase().replace(/\s+/g, '_')}.png`
        : '4view_apose_sheet.png';
    },
    [edges, nodes]
  );

  // Topological sort & live step-by-step workflow runner
  const runWorkflow = useCallback(async () => {
    if (isRunningWorkflow || nodes.length === 0) return;
    setIsRunningWorkflow(true);
    const runStart = performance.now();

    // Kahn's topological sort
    const inDegree = new Map<string, number>();
    const adj = new Map<string, string[]>();
    nodes.forEach((n) => {
      inDegree.set(n.id, 0);
      adj.set(n.id, []);
    });
    edges.forEach((e) => {
      if (inDegree.has(e.toNodeId) && adj.has(e.fromNodeId)) {
        inDegree.set(e.toNodeId, (inDegree.get(e.toNodeId) ?? 0) + 1);
        adj.get(e.fromNodeId)!.push(e.toNodeId);
      }
    });

    const queue: string[] = [];
    inDegree.forEach((deg, id) => {
      if (deg === 0) queue.push(id);
    });
    const orderedIds: string[] = [];
    while (queue.length > 0) {
      const curr = queue.shift()!;
      orderedIds.push(curr);
      for (const nxt of adj.get(curr) ?? []) {
        const nextDeg = (inDegree.get(nxt) ?? 1) - 1;
        inDegree.set(nxt, nextDeg);
        if (nextDeg === 0) queue.push(nxt);
      }
    }
    // Include any cycle residuals safely
    for (const n of nodes) {
      if (!orderedIds.includes(n.id)) orderedIds.push(n.id);
    }

    const resetStatuses: Record<string, NodeStatus> = {};
    nodes.forEach((n) => {
      resetStatuses[n.id] = 'idle';
    });
    setNodeStatuses(resetStatuses);

    const stepSummaries: WorkflowRunRecord['stepSummaries'] = [];

    for (const nodeId of orderedIds) {
      const node = nodes.find((n) => n.id === nodeId);
      if (!node) continue;
      const stepStart = performance.now();
      setNodeStatuses((prev) => ({ ...prev, [nodeId]: 'running' }));

      const resolvedPrompt =
        node.promptText ?? linkedPromptForNode(node.id) ?? spec.externalPrompt ?? undefined;

      let outputText = '';
      try {
        const cbResult = await onExecuteWorkflowStep?.({
          workflowId: selectedTemplateId,
          nodeId: node.id,
          nodeKind: node.kind,
          prompt: resolvedPrompt,
          params: node.params
        });

        await new Promise((r) => setTimeout(r, 340));

        outputText =
          typeof cbResult === 'string' && cbResult.trim().length > 0
            ? cbResult
            : node.kind === 'kimodo_animate'
              ? `Synthesized ${String(node.params.durationSec ?? 6)}s 65-bone SOMA clip (0.0mm Foot-Ground IK)`
              : node.kind === 'mockup_4view'
                ? 'Locked 4-view 38° A-pose turnaround + back thumb guard'
                : node.kind === 'autorig_glue'
                  ? '65 Mixamo/SOMA bones synced (<0.42° delta) + fist bore'
                  : node.kind === 'motion_pack_export'
                    ? '19 motion repairs applied -> ~1.08 MB Draco GLB ready'
                    : `Completed ${node.title}`;

        setNodeStatuses((prev) => ({ ...prev, [nodeId]: 'done' }));
        setNodeOutputs((prev) => ({ ...prev, [nodeId]: outputText }));
        stepSummaries.push({
          nodeId: node.id,
          title: node.title,
          output: outputText,
          elapsedMs: Math.round(performance.now() - stepStart)
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Step execution error';
        setNodeStatuses((prev) => ({ ...prev, [nodeId]: 'error' }));
        setNodeOutputs((prev) => ({ ...prev, [nodeId]: msg }));
        setIsRunningWorkflow(false);
        showToast(`Workflow stopped at ${node.title}: ${msg}`);
        return;
      }
    }

    const totalMs = Math.round(performance.now() - runStart);
    const record: WorkflowRunRecord = {
      id: `run-${Date.now().toString(36).slice(-5)}`,
      workflowId: selectedTemplateId,
      workflowTitle: activeTemplate.title,
      startedAt: new Date().toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit'
      }),
      durationMs: totalMs,
      status: 'completed',
      stepSummaries
    };
    setRunHistory((prev) => [record, ...prev.slice(0, 14)]);
    setIsRunningWorkflow(false);
    showToast(`Workflow "${activeTemplate.shortBadge}" completed (${orderedIds.length} nodes in ${(totalMs / 1000).toFixed(1)}s).`);
  }, [
    isRunningWorkflow,
    nodes,
    edges,
    linkedPromptForNode,
    spec.externalPrompt,
    onExecuteWorkflowStep,
    selectedTemplateId,
    activeTemplate,
    showToast
  ]);

  const handleAskAgent = () => {
    const summary = `Workflow "${activeTemplate.title}" with ${nodes.length} nodes (${nodes
      .map((n) => n.title)
      .join(' -> ')}) and ${edges.length} connections.`;
    if (onAskAgentAboutWorkflow) {
      onAskAgentAboutWorkflow(activeTemplate.title, summary);
    }
    showToast('Sent workflow graph summary to AI Agent assistant.');
  };

  // Colors derived from active spec for live previews
  const previewPrimary = spec.gear.primaryColor || '#ea580c';
  const previewAccent = spec.gear.accentColor || '#f59e0b';
  const previewHair = spec.humanoit?.hair.baseColor || '#1e1b4b';

  const dotSpacing = Math.max(11, Math.round(20 * zoom));
  const bgOffsetX = Math.round(pan.x % dotSpacing);
  const bgOffsetY = Math.round(pan.y % dotSpacing);

  return (
    <div className="relative flex flex-col w-full h-full min-h-0 bg-[#0b0b0e] text-zinc-100 select-none overflow-hidden rounded-none sm:rounded-xl border-0 sm:border border-[#23232b]">
      {/* Top Layer.ai Workflow Header Bar */}
      <div className="relative z-30 flex items-center justify-between gap-2 px-2.5 sm:px-4 py-2 sm:py-2.5 bg-[#101015]/95 border-b border-[#22222a] backdrop-blur-md">
        {/* Left: Workflow Title + 5-Template Switcher */}
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <div className="hidden min-[380px]:flex items-center justify-center w-7 h-7 rounded-lg bg-[#1c1c24] border border-[#2d2d38] text-violet-400 shrink-0">
            <Share2 className="w-3.5 h-3.5" />
          </div>

          <div className="relative min-w-0 flex-1 sm:flex-initial">
            <button
              type="button"
              onClick={() => setShowTemplateMenu((v) => !v)}
              className="w-full sm:w-auto flex items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#17171f] hover:bg-[#1f1f29] border border-[#2a2a35] text-[12px] sm:text-[13px] font-semibold text-zinc-100 transition-colors cursor-pointer min-w-0"
            >
              <span className="truncate sm:max-w-[390px]">
                {activeTemplate.title}
              </span>
              <ChevronDown className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
            </button>

            {showTemplateMenu && (
              <div className="fixed sm:absolute left-2.5 right-2.5 top-[92px] sm:top-auto sm:left-0 sm:right-auto sm:mt-1.5 sm:w-[390px] max-h-[70dvh] overflow-y-auto touch-pan-y rounded-xl bg-[#15151c] border border-[#2c2c38] shadow-2xl p-1.5 z-50">
                <div className="px-2.5 py-1.5 text-[10.5px] font-semibold uppercase tracking-wider text-zinc-400">
                  1-Click Layer.ai &amp; charpipe Workflow Templates
                </div>
                {templates.map((tpl) => {
                  const active = tpl.id === selectedTemplateId;
                  return (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => switchTemplate(tpl.id)}
                      className={cn(
                        'w-full text-left px-3 py-2 rounded-lg transition-colors cursor-pointer flex flex-col gap-0.5',
                        active
                          ? 'bg-violet-500/15 border border-violet-500/40 text-white'
                          : 'hover:bg-[#20202a] text-zinc-200 border border-transparent'
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[12px] sm:text-[12.5px] font-semibold truncate">{tpl.title}</span>
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#242430] text-violet-300 font-medium shrink-0">
                          {tpl.shortBadge}
                        </span>
                      </div>
                      <span className="text-[11px] text-zinc-400 line-clamp-2">
                        {tpl.description}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Published Emerald Pill matching image_2.png */}
          <div className="hidden lg:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#171b1e] border border-[#263238] text-[11.5px] font-medium text-zinc-200 shrink-0">
            <span className="w-2 h-2 rounded-full bg-emerald-400 shadow-[0_0_8px_#22c55e]" />
            <span>Published</span>
          </div>
        </div>

        {/* Right: Mockup Studio shortcut, Purple Run Button, Open 3D Viewport */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {onOpenMockupGallery && (
            <button
              type="button"
              onClick={() => {
                const p =
                  nodes.find((n) => n.promptText)?.promptText ??
                  spec.externalPrompt ??
                  'Dark Crimson Endboss Warlord like Ganon with glowing runes & cape';
                onOpenMockupGallery(p);
              }}
              className="hidden md:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#191922] hover:bg-[#232330] border border-[#2d2d3b] text-[12px] font-medium text-emerald-300 transition-colors cursor-pointer"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>4-View Mockups</span>
            </button>
          )}

          {/* Purple Run Button matching Layer.ai — always visible on mobile & desktop */}
          <button
            type="button"
            disabled={isRunningWorkflow}
            onClick={() => void runWorkflow()}
            className={cn(
              'inline-flex items-center gap-1.5 px-2.5 sm:px-3.5 py-1.5 rounded-lg text-[12px] sm:text-[12.5px] font-semibold text-white transition-all cursor-pointer shadow-lg whitespace-nowrap',
              isRunningWorkflow
                ? 'bg-violet-700/80 border border-violet-400/50 cursor-wait'
                : 'bg-[#7c3aed] hover:bg-[#8b5cf6] border border-violet-400/40 shadow-violet-950/50'
            )}
          >
            {isRunningWorkflow ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Run…</span>
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>Run</span>
              </>
            )}
          </button>

          {onOpenIn3DStudio && (
            <button
              type="button"
              onClick={onOpenIn3DStudio}
              title="Open in 3D Viewport"
              className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-lg bg-[#181820] hover:bg-[#23232f] border border-[#2e2e3c] text-[12px] font-medium text-zinc-200 transition-colors cursor-pointer"
            >
              <Box className="w-3.5 h-3.5 text-sky-400" />
              <span className="hidden sm:inline">Open 3D Viewport</span>
            </button>
          )}
        </div>
      </div>

      {/* Single-Row Scrollable Port Legend Strip */}
      <div className="relative z-20 flex items-center justify-between px-3 sm:px-4 py-1 sm:py-1.5 bg-[#0e0e13]/90 border-b border-[#1c1c24] text-[10.5px] sm:text-[11px] text-zinc-400 overflow-x-auto touch-pan-x [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <div className="flex items-center gap-3 whitespace-nowrap pr-2">
          {(Object.keys(PORT_META) as WorkflowPortType[]).map((pt) => {
            const m = PORT_META[pt];
            return (
              <span key={pt} className="inline-flex items-center gap-1.5 shrink-0">
                <span
                  className="inline-flex items-center justify-center w-4 h-4 rounded-[4px] text-[9.5px] font-bold text-slate-950"
                  style={{ backgroundColor: m.color }}
                >
                  {m.glyph}
                </span>
                <span>{m.label}</span>
              </span>
            );
          })}
        </div>
        <div className="hidden lg:block text-zinc-500 whitespace-nowrap shrink-0">
          Click any right output port → left input port to wire nodes · Drag canvas to pan
        </div>
      </div>

      {/* Main Obsidian Radial Dot-Grid Board Surface (1-finger pan + 2-finger pinch zoom) */}
      <div
        ref={boardRef}
        onWheel={handleWheel}
        onTouchStart={(e) => {
          if (e.touches.length === 2 && boardRef.current) {
            const t0 = e.touches[0];
            const t1 = e.touches[1];
            const dist = Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY);
            if (dist > 8) {
              const rect = boardRef.current.getBoundingClientRect();
              const midX = (t0.clientX + t1.clientX) / 2 - rect.left;
              const midY = (t0.clientY + t1.clientY) / 2 - rect.top;
              setDraggingCanvas(null);
              setDraggingNode(null);
              pinchRef.current = {
                initialDist: dist,
                initialZoom: zoom,
                midX,
                midY,
                worldMidX: (midX - pan.x) / zoom,
                worldMidY: (midY - pan.y) / zoom
              };
            }
          }
        }}
        onTouchMove={(e) => {
          if (e.touches.length === 2 && pinchRef.current && boardRef.current) {
            const t0 = e.touches[0];
            const t1 = e.touches[1];
            const dist = Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY);
            const p = pinchRef.current;
            const rect = boardRef.current.getBoundingClientRect();
            const curMidX = (t0.clientX + t1.clientX) / 2 - rect.left;
            const curMidY = (t0.clientY + t1.clientY) / 2 - rect.top;
            const nextZoom = Math.min(
              1.4,
              Math.max(0.32, Number((p.initialZoom * (dist / p.initialDist)).toFixed(3)))
            );
            setZoom(nextZoom);
            setPan({
              x: Math.round(curMidX - p.worldMidX * nextZoom),
              y: Math.round(curMidY - p.worldMidY * nextZoom)
            });
          }
        }}
        onTouchEnd={(e) => {
          if (e.touches.length < 2) {
            pinchRef.current = null;
          }
        }}
        onPointerDown={(e) => {
          if (pinchRef.current) return;
          if (e.target === e.currentTarget || (e.target as HTMLElement).dataset.canvasBg === 'true') {
            setConnectingFrom(null);
            setShowTemplateMenu(false);
            setShowAddNodeMenu(false);
            setShowZoomMenu(false);
            setDraggingCanvas({
              startClientX: e.clientX,
              startClientY: e.clientY,
              origPanX: pan.x,
              origPanY: pan.y
            });
          }
        }}
        data-canvas-bg="true"
        style={{
          backgroundColor: '#0b0b0e',
          backgroundImage: 'radial-gradient(#26262b 1.4px, transparent 1.4px)',
          backgroundSize: `${dotSpacing}px ${dotSpacing}px`,
          backgroundPosition: `${bgOffsetX}px ${bgOffsetY}px`
        }}
        className={cn(
          'relative flex-1 w-full h-full min-h-0 overflow-hidden touch-none',
          draggingCanvas ? 'cursor-grabbing' : 'cursor-grab'
        )}
      >
        {/* Transformed World Plane */}
        <div
          data-canvas-bg="true"
          style={{
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
            transformOrigin: '0 0'
          }}
          className="absolute inset-0 pointer-events-none"
        >
          {/* SVG Cubic Bezier Wires Layer */}
          <svg
            className="overflow-visible absolute top-0 left-0 pointer-events-auto"
            width={4000}
            height={2600}
            style={{ overflow: 'visible' }}
          >
            <defs>
              <filter id="wire-glow" x="-20%" y="-20%" width="140%" height="140%">
                <feGaussianBlur stdDeviation="3" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>

            {edges.map((edge) => {
              const p1 = getPortCanvasCoords(edge.fromNodeId, edge.fromPortId, 'out');
              const p2 = getPortCanvasCoords(edge.toNodeId, edge.toPortId, 'in');
              if (!p1 || !p2) return null;

              const dx = Math.max(72, Math.abs(p2.x - p1.x) * 0.52);
              const d = `M ${p1.x} ${p1.y} C ${p1.x + dx} ${p1.y}, ${p2.x - dx} ${p2.y}, ${p2.x} ${p2.y}`;
              const color = PORT_META[edge.portType]?.color ?? '#38bdf8';
              const activeFlow =
                nodeStatuses[edge.fromNodeId] === 'running' ||
                nodeStatuses[edge.toNodeId] === 'running';
              const midX = (p1.x + p2.x) / 2;
              const midY = (p1.y + p2.y) / 2;

              return (
                <g key={edge.id} className="group">
                  {/* Invisible fat hit stroke for easy click-to-remove */}
                  <path
                    d={d}
                    fill="none"
                    stroke="transparent"
                    strokeWidth={14}
                    className="cursor-pointer"
                    onClick={(ev) => {
                      ev.stopPropagation();
                      removeEdge(edge.id);
                    }}
                  />
                  <path
                    d={d}
                    fill="none"
                    stroke={color}
                    strokeWidth={activeFlow ? 3 : 2.1}
                    strokeOpacity={activeFlow ? 1 : 0.88}
                    filter={activeFlow ? 'url(#wire-glow)' : undefined}
                    className="pointer-events-none transition-all"
                  />
                  {/* Hover disconnect pill at midpoint */}
                  <g
                    transform={`translate(${midX}, ${midY})`}
                    onClick={(ev) => {
                      ev.stopPropagation();
                      removeEdge(edge.id);
                    }}
                    className="opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
                  >
                    <circle r={9} fill="#18181f" stroke={color} strokeWidth={1.5} />
                    <text
                      textAnchor="middle"
                      dominantBaseline="central"
                      fill="#e4e4e7"
                      fontSize={11}
                      fontWeight="bold"
                    >
                      ×
                    </text>
                  </g>
                </g>
              );
            })}

            {/* Live Rubber-Band Connection Wire */}
            {connectingFrom && (() => {
              const p1 = getPortCanvasCoords(
                connectingFrom.nodeId,
                connectingFrom.portId,
                'out'
              );
              if (!p1) return null;
              const p2 = { x: connectingFrom.cursorX, y: connectingFrom.cursorY };
              const dx = Math.max(60, Math.abs(p2.x - p1.x) * 0.48);
              const d = `M ${p1.x} ${p1.y} C ${p1.x + dx} ${p1.y}, ${p2.x - dx} ${p2.y}, ${p2.x} ${p2.y}`;
              const color = PORT_META[connectingFrom.portType].color;
              return (
                <path
                  d={d}
                  fill="none"
                  stroke={color}
                  strokeWidth={2.2}
                  strokeDasharray="6 4"
                  className="pointer-events-none"
                />
              );
            })()}
          </svg>

          {/* Draggable Layer.ai Node Cards */}
          {nodes.map((node) => {
            const status = nodeStatuses[node.id] ?? 'idle';
            const stepOut = nodeOutputs[node.id];
            const isHero = node.kind === 'kimodo_animate';

            return (
              <div
                key={node.id}
                style={{
                  left: node.x,
                  top: node.y,
                  width: node.width
                }}
                onPointerDown={(e) => {
                  const tag = (e.target as HTMLElement).tagName.toLowerCase();
                  if (
                    tag === 'textarea' ||
                    tag === 'input' ||
                    tag === 'select' ||
                    tag === 'button' ||
                    (e.target as HTMLElement).closest('button, textarea, input, select, [data-port="true"]')
                  ) {
                    return;
                  }
                  e.stopPropagation();
                  setDraggingNode({
                    nodeId: node.id,
                    startClientX: e.clientX,
                    startClientY: e.clientY,
                    origX: node.x,
                    origY: node.y
                  });
                }}
                className="absolute pointer-events-auto cursor-grab active:cursor-grabbing"
              >
                {/* Node Card Frame */}
                <div
                  className={cn(
                    'relative rounded-xl bg-[#18181e]/95 border transition-all shadow-[0_14px_34px_rgba(0,0,0,0.58)]',
                    status === 'running'
                      ? 'border-violet-400 shadow-[0_0_26px_rgba(139,92,246,0.55)] ring-1 ring-violet-400/60'
                      : status === 'done'
                        ? 'border-emerald-500/60'
                        : 'border-[#2b2b36] hover:border-[#3c3c4a]'
                  )}
                >
                  {/* Status Badge in Top Right (when running or done) */}
                  {status !== 'idle' && !isHero && (
                    <div className="absolute top-2.5 right-2.5 z-10">
                      {status === 'running' ? (
                        <Loader2 className="w-3.5 h-3.5 text-violet-400 animate-spin" />
                      ) : status === 'done' ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />
                      ) : null}
                    </div>
                  )}

                  {/* Quick Delete button on added nodes (keep core when >2) */}
                  {nodes.length > 2 && !isHero && (
                    <button
                      type="button"
                      title="Remove node"
                      onClick={() => deleteNode(node.id)}
                      className="absolute top-2 right-7 opacity-0 hover:opacity-100 focus:opacity-100 p-1 text-zinc-500 hover:text-red-400 transition-opacity cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  )}

                  {/* ---- NODE BODY BY KIND ---- */}
                  {node.kind === 'prompt' && (
                    <div className="p-3.5 space-y-2.5">
                      <div className="text-[11.5px] text-zinc-400 font-medium">
                        {node.subtitle}
                      </div>
                      <textarea
                        value={node.promptText ?? ''}
                        onChange={(e) => updateNode(node.id, { promptText: e.target.value })}
                        rows={4}
                        className="w-full rounded-lg bg-[#22222a] border border-[#30303c] focus:border-sky-400/70 focus:outline-none px-2.5 py-2 text-[12px] leading-relaxed text-zinc-100 resize-none"
                        placeholder="Describe character action or concept..."
                      />
                      {(node.extraStrings ?? []).map((seg, idx) => (
                        <div key={idx} className="flex items-center gap-1.5">
                          <input
                            type="text"
                            value={seg}
                            onChange={(e) => {
                              const next = [...(node.extraStrings ?? [])];
                              next[idx] = e.target.value;
                              updateNode(node.id, { extraStrings: next });
                            }}
                            className="flex-1 rounded-md bg-[#22222a] border border-[#30303c] px-2 py-1 text-[11px] text-zinc-200 focus:outline-none focus:border-sky-400/70"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const next = (node.extraStrings ?? []).filter((_, i) => i !== idx);
                              updateNode(node.id, { extraStrings: next });
                            }}
                            className="text-zinc-500 hover:text-zinc-300 px-1 cursor-pointer"
                          >
                            ×
                          </button>
                        </div>
                      ))}
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            updateNode(node.id, {
                              extraStrings: [
                                ...(node.extraStrings ?? []),
                                'Keep 0.0mm foot-ground contact & clean silhouette'
                              ]
                            })
                          }
                          className="flex-1 py-1.5 rounded-lg bg-[#22222b] hover:bg-[#2a2a36] border border-[#2f2f3c] text-[11.5px] text-zinc-300 font-medium transition-colors cursor-pointer"
                        >
                          + Add string
                        </button>
                        {onOpenMockupGallery && selectedTemplateId === 'charpipe-5stage' && (
                          <button
                            type="button"
                            onClick={() => onOpenMockupGallery(node.promptText ?? '')}
                            className="px-2.5 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-[11px] text-emerald-300 font-medium cursor-pointer"
                          >
                            Mockups →
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {node.kind === 'first_frame_rig' && (
                    <div className="p-3.5 space-y-2.5">
                      <div className="text-[11.5px] text-zinc-400 font-medium">
                        {node.subtitle}
                      </div>
                      <div className="flex items-center gap-2">
                        <div className="w-12 h-12 rounded-lg overflow-hidden border border-[#32323e] shrink-0 bg-[#111116]">
                          <HeroCoverPreview
                            primaryColor={previewPrimary}
                            accentColor={previewAccent}
                            hairColor={previewHair}
                            promptSnippet={String(node.params.baseRig ?? '')}
                            compact
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            const idx = BASE_RIG_CHOICES.indexOf(
                              node.params.baseRig as (typeof BASE_RIG_CHOICES)[number]
                            );
                            const nextRig =
                              BASE_RIG_CHOICES[(idx + 1) % BASE_RIG_CHOICES.length];
                            updateNodeParam(node.id, 'baseRig', nextRig);
                          }}
                          className="flex flex-col items-center justify-center w-12 h-12 rounded-lg bg-[#22222b] hover:bg-[#2a2a35] border border-dashed border-[#363645] text-zinc-400 hover:text-zinc-200 transition-colors cursor-pointer shrink-0"
                        >
                          <Plus className="w-3.5 h-3.5 mb-0.5" />
                          <span className="text-[9.5px]">Switch</span>
                        </button>
                        <div className="flex-1 min-w-0 space-y-1">
                          <label className="block text-[10px] uppercase tracking-wider text-zinc-500">
                            Base Rig
                          </label>
                          <select
                            value={String(node.params.baseRig ?? 'Tripo Male Base')}
                            onChange={(e) =>
                              updateNodeParam(node.id, 'baseRig', e.target.value)
                            }
                            className="w-full touch-auto rounded-md bg-[#22222b] border border-[#333342] px-1.5 py-1 text-[11px] text-zinc-100 focus:outline-none focus:border-emerald-400"
                          >
                            {BASE_RIG_CHOICES.map((r) => (
                              <option key={r} value={r}>
                                {r}
                              </option>
                            ))}
                          </select>
                          <div className="text-[10px] text-emerald-400/90 font-medium truncate">
                            {String(node.params.poseGuard ?? 'A-Pose 38° Lock')}
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                  {node.kind === 'kimodo_animate' && (
                    <div className="overflow-hidden rounded-xl">
                      {/* Large Hero Cover matching Layer.ai image_2.png */}
                      <div className="relative h-[246px] w-full bg-[#1e222b] overflow-hidden">
                        <HeroCoverPreview
                          primaryColor={previewPrimary}
                          accentColor={previewAccent}
                          hairColor={previewHair}
                          promptSnippet={linkedPromptForNode(node.id)}
                          isRunning={status === 'running'}
                        />
                        {/* Top-left expand preview trigger */}
                        <button
                          type="button"
                          onClick={() => onOpenIn3DStudio?.()}
                          title="Inspect in 3D Viewport"
                          className="absolute top-2.5 left-2.5 w-6 h-6 rounded-md bg-black/55 hover:bg-black/75 border border-white/15 flex items-center justify-center text-white/90 cursor-pointer"
                        >
                          <Maximize2 className="w-3 h-3" />
                        </button>
                        {/* Top-right Cover badge */}
                        <span className="absolute top-2.5 right-2.5 px-2 py-0.5 rounded-md bg-black/75 border border-white/15 text-[10.5px] font-semibold text-white">
                          Cover
                        </span>
                        {/* Center subtle play indicator */}
                        <button
                          type="button"
                          onClick={() => void runWorkflow()}
                          className="absolute inset-0 m-auto w-10 h-10 rounded-full bg-black/45 hover:bg-violet-600/80 border border-white/25 flex items-center justify-center text-white transition-colors cursor-pointer"
                        >
                          {status === 'running' ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <Play className="w-4 h-4 fill-current ml-0.5" />
                          )}
                        </button>
                      </div>

                      {/* Structured Property Rows matching image_2.png */}
                      <div className="divide-y divide-[#252530] text-[11.5px]">
                        <div className="flex items-center justify-between px-3.5 py-2.5 gap-2">
                          <span className="text-zinc-400 shrink-0">Model</span>
                          <select
                            value={String(node.params.model ?? 'Kimodo-SOMA-RP-v1.2')}
                            onChange={(e) =>
                              updateNodeParam(node.id, 'model', e.target.value)
                            }
                            className="bg-[#22222c] border border-[#323240] rounded-md px-2 py-1 text-[11px] font-medium text-zinc-100 max-w-[190px] truncate focus:outline-none focus:border-violet-400"
                          >
                            {KIMODO_MODELS.map((m) => (
                              <option key={m.id} value={m.id}>
                                {m.label}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="flex items-center justify-between px-3.5 py-2 gap-2">
                          <span className="text-zinc-400">Reference Sets</span>
                          <span className="text-zinc-300 text-[11px] truncate">
                            {String(node.params.referenceSet ?? 'charpipe A-Pose')}
                          </span>
                        </div>

                        <div className="flex items-center justify-between px-3.5 py-2.5 gap-2">
                          <span className="text-sky-300 font-medium shrink-0">Prompt</span>
                          <span className="text-zinc-400 text-[11px] truncate max-w-[190px]">
                            ← {linkedPromptForNode(node.id) || 'Connect Prompt [T]'}
                          </span>
                        </div>

                        <div className="flex items-center justify-between px-3.5 py-2 gap-2">
                          <span className="text-zinc-400">Rig</span>
                          <span className="px-1.5 py-0.5 rounded bg-cyan-500/12 border border-cyan-500/30 text-cyan-300 text-[10.5px] font-medium">
                            {String(node.params.rigBones ?? '65-Bone Humanoid')}
                          </span>
                        </div>

                        <div className="flex items-center justify-between px-3.5 py-2.5 gap-2">
                          <span className="text-emerald-300 font-medium shrink-0">
                            First frame
                          </span>
                          <span className="text-zinc-300 text-[11px] truncate max-w-[180px]">
                            ← {linkedRigForNode(node.id)}
                          </span>
                        </div>

                        <div className="flex items-center justify-between px-3.5 py-2 gap-2">
                          <span className="text-zinc-400">Foot-Ground IK</span>
                          <button
                            type="button"
                            onClick={() =>
                              updateNodeParam(
                                node.id,
                                'footGroundIkMm',
                                node.params.footGroundIkMm === '0.0mm' ? 'Off' : '0.0mm'
                              )
                            }
                            className="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 text-[10.5px] font-semibold cursor-pointer"
                          >
                            {String(node.params.footGroundIkMm ?? '0.0mm')}
                          </button>
                        </div>

                        <div className="flex items-center justify-between px-3.5 py-2.5 gap-2">
                          <span className="text-amber-300 font-medium shrink-0">
                            Duration
                          </span>
                          <div className="flex items-center gap-2 flex-1 justify-end">
                            <input
                              type="range"
                              min={1}
                              max={12}
                              step={1}
                              value={Number(node.params.durationSec ?? 6)}
                              onChange={(e) =>
                                updateNodeParam(
                                  node.id,
                                  'durationSec',
                                  Number(e.target.value)
                                )
                              }
                              className="w-24 accent-amber-400 cursor-pointer"
                            />
                            <span className="px-2 py-0.5 rounded bg-[#252532] border border-[#343446] text-zinc-100 text-[11px] font-semibold min-w-[32px] text-center">
                              {Number(node.params.durationSec ?? 6)}s
                            </span>
                          </div>
                        </div>

                        {/* Inline ▶ Preview in 3D button */}
                        <div className="p-2.5 bg-[#14141a]">
                          <button
                            type="button"
                            onClick={() => {
                              if (onOpenIn3DStudio) {
                                onOpenIn3DStudio();
                              } else {
                                void runWorkflow();
                              }
                            }}
                            className="w-full py-2 rounded-lg bg-violet-600/25 hover:bg-violet-600/40 border border-violet-500/45 text-violet-200 text-[12px] font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                          >
                            <Play className="w-3.5 h-3.5 fill-current" />
                            <span>Preview in 3D</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Generic specialized charpipe / Humanoit / TreeGen / T-Pose cards */}
                  {node.kind !== 'prompt' &&
                    node.kind !== 'first_frame_rig' &&
                    node.kind !== 'kimodo_animate' && (
                      <div className="p-3.5 space-y-2.5">
                        <div className="text-[11px] text-zinc-400 leading-snug">
                          {node.subtitle}
                        </div>

                        {/* Mini 4-view strip inside mockup_4view node */}
                        {node.kind === 'mockup_4view' && (
                          <div className="space-y-2">
                            <div className="grid grid-cols-4 gap-1 p-1.5 rounded-lg bg-[#111116] border border-[#292935]">
                              {(['FRONT', 'LEFT', 'BACK', 'RIGHT'] as const).map((view) => (
                                <div
                                  key={view}
                                  className="flex flex-col items-center py-1.5 rounded bg-[#1b1b24] border border-[#2c2c3a]"
                                >
                                  <div
                                    className="w-4 h-7 rounded-t-full mb-1"
                                    style={{ backgroundColor: previewPrimary }}
                                  />
                                  <span className="text-[8.5px] font-bold tracking-wider text-zinc-400">
                                    {view}
                                  </span>
                                </div>
                              ))}
                            </div>
                            {onOpenMockupGallery && (
                              <button
                                type="button"
                                onClick={() =>
                                  onOpenMockupGallery(linkedPromptForNode(node.id))
                                }
                                className="w-full py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 text-[11px] font-semibold cursor-pointer flex items-center justify-center gap-1"
                              >
                                <Sparkles className="w-3 h-3" />
                                <span>Open 4-View Mockup Studio</span>
                              </button>
                            )}
                          </div>
                        )}

                        {node.promptText !== undefined && (
                          <textarea
                            rows={2}
                            value={node.promptText}
                            onChange={(e) =>
                              updateNode(node.id, { promptText: e.target.value })
                            }
                            className="w-full rounded-lg bg-[#22222b] border border-[#323240] px-2 py-1.5 text-[11.5px] text-zinc-200 resize-none focus:outline-none focus:border-sky-400"
                          />
                        )}

                        {/* Render key/value parameter pills */}
                        <div className="space-y-1.5">
                          {Object.entries(node.params).map(([k, v]) => (
                            <div
                              key={k}
                              className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md bg-[#202029] border border-[#2c2c38] text-[11px]"
                            >
                              <span className="text-zinc-400 capitalize">
                                {k.replace(/([A-Z])/g, ' $1')}
                              </span>
                              <span className="text-zinc-100 font-medium truncate max-w-[145px]">
                                {typeof v === 'boolean' ? (v ? 'Enabled' : 'Off') : String(v)}
                              </span>
                            </div>
                          ))}
                        </div>

                        {(node.kind === 'motion_pack_export' ||
                          node.kind === 'humanoit_sheet' ||
                          node.kind === 'treegen_forest') &&
                          onOpenIn3DStudio && (
                            <button
                              type="button"
                              onClick={onOpenIn3DStudio}
                              className="w-full py-1.5 rounded-lg bg-violet-600/20 hover:bg-violet-600/35 border border-violet-500/40 text-violet-200 text-[11.5px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                            >
                              <Play className="w-3 h-3 fill-current" />
                              <span>Preview in 3D</span>
                            </button>
                          )}
                      </div>
                    )}

                  {/* Step execution live output footer */}
                  {stepOut && (
                    <div className="px-3 py-1.5 bg-emerald-950/35 border-t border-emerald-500/25 rounded-b-xl text-[10.5px] text-emerald-300 truncate">
                      ✓ {stepOut}
                    </div>
                  )}

                  {/* ---- INPUT PORTS (Left Edge) ---- */}
                  {node.inputs.map((port) => {
                    const meta = PORT_META[port.type];
                    const isTargetReady = Boolean(connectingFrom && connectingFrom.nodeId !== node.id);
                    return (
                      <button
                        key={port.id}
                        type="button"
                        data-port="true"
                        title={`Input: ${port.label} (${meta.label})`}
                        onClick={(e) => handleCompleteConnect(e, node.id, port)}
                        style={{
                          top: port.offsetY - 10,
                          left: -10,
                          backgroundColor: meta.color
                        }}
                        className={cn(
                          'absolute z-20 w-5 h-5 rounded-[5px] flex items-center justify-center text-[10.5px] font-extrabold text-slate-950 shadow-md border border-white/25 transition-transform cursor-pointer',
                          isTargetReady
                            ? 'scale-125 ring-2 ring-white animate-pulse'
                            : 'hover:scale-110'
                        )}
                      >
                        {meta.glyph}
                      </button>
                    );
                  })}

                  {/* ---- OUTPUT PORTS (Right Edge) ---- */}
                  {node.outputs.map((port) => {
                    const meta = PORT_META[port.type];
                    const isSourceActive =
                      connectingFrom?.nodeId === node.id && connectingFrom?.portId === port.id;
                    return (
                      <button
                        key={port.id}
                        type="button"
                        data-port="true"
                        title={`Output: ${port.label} (Click to connect)`}
                        onClick={(e) => handleStartConnect(e, node.id, port)}
                        style={{
                          top: port.offsetY - 10,
                          right: -10,
                          backgroundColor: meta.color
                        }}
                        className={cn(
                          'absolute z-20 w-5 h-5 rounded-[5px] flex items-center justify-center text-[10.5px] font-extrabold text-slate-950 shadow-md border border-white/25 transition-transform cursor-pointer',
                          isSourceActive
                            ? 'scale-125 ring-2 ring-white'
                            : 'hover:scale-110'
                        )}
                      >
                        {meta.glyph}
                      </button>
                    );
                  })}
                </div>

                {/* Signature Layer.ai Floating Node Caption Below Card */}
                <div className="mt-1.5 flex items-center gap-1.5 px-1 text-[11.5px] font-medium text-zinc-400">
                  {node.captionIcon === 'video' ? (
                    <span className="inline-flex items-center justify-center w-4 h-4 rounded bg-violet-500/20 text-violet-300 text-[9px]">
                      ▶
                    </span>
                  ) : (
                    <span
                      className="inline-flex items-center justify-center w-4 h-4 rounded text-[9px] font-bold text-slate-950"
                      style={{ backgroundColor: PORT_META[node.captionIcon].color }}
                    >
                      {PORT_META[node.captionIcon].glyph}
                    </span>
                  )}
                  <span className="truncate">{node.title}</span>
                </div>
              </div>
            );
          })}
        </div>

        {/* Live Toast Banner */}
        {toastMsg && (
          <div className="absolute top-3 left-1/2 -translate-x-1/2 z-40 px-3.5 py-1.5 rounded-full bg-[#181822]/95 border border-violet-500/45 text-[12px] text-zinc-100 shadow-xl backdrop-blur-md">
            {toastMsg}
          </div>
        )}

        {/* Shared Popovers (Clamped cleanly on mobile, anchored on desktop) */}
        {showRunsPopover && (
          <div className="absolute bottom-16 left-2.5 right-2.5 md:right-auto md:left-4 md:w-[340px] max-h-[260px] overflow-y-auto touch-pan-y rounded-xl bg-[#15151c]/98 border border-[#2b2b38] shadow-2xl p-3 space-y-2.5 backdrop-blur-md z-40">
            <div className="flex items-center justify-between">
              <span className="text-[12px] font-semibold text-zinc-100">
                Workflow Runs &amp; Outputs ({runHistory.length})
              </span>
              <button
                type="button"
                onClick={() => setShowRunsPopover(false)}
                className="text-zinc-400 hover:text-zinc-200 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            {runHistory.length === 0 ? (
              <div className="py-5 text-center text-[11.5px] text-zinc-400">
                No runs yet. Tap <span className="text-violet-300 font-semibold">▶ Run</span> to execute topological pipeline steps.
              </div>
            ) : (
              runHistory.map((run) => (
                <div
                  key={run.id}
                  className="p-2.5 rounded-lg bg-[#1d1d27] border border-[#2d2d3b] space-y-1.5"
                >
                  <div className="flex items-center justify-between text-[11px] gap-2">
                    <span className="font-semibold text-emerald-300 truncate">
                      ● {run.workflowTitle}
                    </span>
                    <span className="text-zinc-400 shrink-0">
                      {run.startedAt} · {(run.durationMs / 1000).toFixed(1)}s
                    </span>
                  </div>
                  <div className="space-y-1">
                    {run.stepSummaries.map((s) => (
                      <div
                        key={s.nodeId}
                        className="text-[10.5px] text-zinc-300 flex items-start justify-between gap-2"
                      >
                        <span className="truncate">
                          <span className="text-zinc-500">{s.title}:</span> {s.output}
                        </span>
                        <span className="text-zinc-500 shrink-0">{s.elapsedMs}ms</span>
                      </div>
                    ))}
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {showAddNodeMenu && (
          <div className="absolute bottom-16 left-2.5 right-2.5 md:right-auto md:left-1/2 md:-translate-x-1/2 md:w-64 rounded-xl bg-[#15151c] border border-[#2c2c38] shadow-2xl p-1.5 z-50">
            {(
              [
                ['prompt', 'Prompt String [T]', '#38bdf8'],
                ['mockup_4view', '4-View A-Pose Mockup [▣]', '#22c55e'],
                ['mesh_reconstruct', '3D Gen (Tripo / Humanoit) [◈]', '#a855f7'],
                ['autorig_glue', 'AI 65-Bone Auto-Rig [⚩]', '#06b6d4'],
                ['kimodo_animate', 'NVIDIA Kimodo Motion', '#8b5cf6'],
                ['humanoit_garment', 'Humanoit Pattern Wardrobe [#]', '#f59e0b'],
                ['treegen_palette', 'TreeGen Procedural Biome [◈]', '#22c55e'],
                ['motion_pack_export', 'Engine GLB Pack Export [#]', '#f59e0b']
              ] as const
            ).map(([kind, label, dotColor]) => (
              <button
                key={kind}
                type="button"
                onClick={() => addNewNode(kind)}
                className="w-full flex items-center gap-2 px-2.5 py-2 md:py-1.5 rounded-lg hover:bg-[#22222e] text-left text-[12px] text-zinc-200 cursor-pointer"
              >
                <span
                  className="w-2.5 h-2.5 rounded-sm shrink-0"
                  style={{ backgroundColor: dotColor }}
                />
                <span>{label}</span>
              </button>
            ))}
          </div>
        )}

        {showZoomMenu && (
          <div className="absolute bottom-16 right-2.5 md:right-4 w-40 rounded-xl bg-[#15151c] border border-[#2c2c38] shadow-2xl p-1.5 z-50">
            {[0.4, 0.55, 0.75, 1.0, 1.25].map((z) => (
              <button
                key={z}
                type="button"
                onClick={() => {
                  setZoom(z);
                  setShowZoomMenu(false);
                }}
                className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-[#22222e] text-[12px] text-zinc-200 cursor-pointer flex items-center justify-between"
              >
                <span>{Math.round(z * 100)}%</span>
                {Math.abs(zoom - z) < 0.03 && (
                  <span className="text-violet-400 font-bold">✓</span>
                )}
              </button>
            ))}
            <div className="my-1 h-px bg-[#282833]" />
            <button
              type="button"
              onClick={() => {
                fitCanvasToNodes();
                setShowZoomMenu(false);
              }}
              className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-[#22222e] text-[12px] text-sky-300 font-medium cursor-pointer"
            >
              Fit to board
            </button>
          </div>
        )}

        {/* MOBILE UNIFIED NON-OVERLAPPING BOTTOM DOCK (< 768px) */}
        <div className="flex md:hidden absolute bottom-2.5 left-2 right-2 z-30 items-center justify-between gap-1 px-2 py-1.5 rounded-xl bg-[#17171e]/96 border border-[#2c2c38] shadow-2xl backdrop-blur-md">
          <button
            type="button"
            onClick={() => {
              setShowAddNodeMenu(false);
              setShowZoomMenu(false);
              setShowRunsPopover((v) => !v);
            }}
            title="Workflow Runs & Outputs"
            className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg hover:bg-[#242430] text-[11.5px] font-medium text-zinc-200 whitespace-nowrap cursor-pointer"
          >
            <Clock className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
            {runHistory.length > 0 && (
              <span className="px-1.5 rounded-full bg-violet-500/25 text-violet-300 text-[10px] font-semibold">
                {runHistory.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => {
              setShowRunsPopover(false);
              setShowZoomMenu(false);
              setShowAddNodeMenu((v) => !v);
            }}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg hover:bg-[#242430] text-[11.5px] font-medium text-zinc-200 whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 text-zinc-300 shrink-0" />
            <span>Node</span>
            <ChevronDown className="w-3 h-3 text-zinc-400 shrink-0" />
          </button>

          <button
            type="button"
            onClick={organizeNodes}
            className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg hover:bg-[#242430] text-[11.5px] font-medium text-zinc-200 whitespace-nowrap cursor-pointer"
          >
            <LayoutGrid className="w-3.5 h-3.5 text-zinc-300 shrink-0" />
            <span className="hidden min-[380px]:inline">Align</span>
          </button>

          <button
            type="button"
            onClick={handleAskAgent}
            className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg hover:bg-[#242430] text-[11.5px] font-medium text-violet-300 whitespace-nowrap cursor-pointer"
          >
            <MessageSquare className="w-3.5 h-3.5 shrink-0" />
            <span>Agent</span>
          </button>

          <div className="inline-flex items-center rounded-lg bg-[#20202a] border border-[#2f2f3d] overflow-hidden shrink-0">
            <button
              type="button"
              title="Fit nodes to screen"
              onClick={fitCanvasToNodes}
              className="px-2 py-1.5 hover:bg-[#2a2a36] text-zinc-200 border-r border-[#2f2f3d] cursor-pointer"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setShowRunsPopover(false);
                setShowAddNodeMenu(false);
                setShowZoomMenu((v) => !v);
              }}
              className="inline-flex items-center gap-1 px-2 py-1.5 hover:bg-[#2a2a36] text-[11px] font-semibold text-zinc-200 whitespace-nowrap cursor-pointer"
            >
              <span>{Math.round(zoom * 100)}%</span>
            </button>
          </div>
        </div>

        {/* DESKTOP Bottom-Left: Layer.ai "Runs and outputs" Pill (>= 768px) */}
        <div className="hidden md:block absolute bottom-4 left-4 z-30">
          <button
            type="button"
            onClick={() => {
              setShowAddNodeMenu(false);
              setShowZoomMenu(false);
              setShowRunsPopover((v) => !v);
            }}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-[#17171e]/95 hover:bg-[#20202a] border border-[#2c2c38] text-[12px] font-medium text-zinc-200 shadow-xl backdrop-blur-md transition-colors cursor-pointer whitespace-nowrap"
          >
            <Clock className="w-3.5 h-3.5 text-zinc-400" />
            <span>Runs and outputs</span>
            {runHistory.length > 0 && (
              <span className="px-1.5 py-0.2 rounded-full bg-violet-500/25 text-violet-300 text-[10.5px] font-semibold">
                {runHistory.length}
              </span>
            )}
          </button>
        </div>

        {/* DESKTOP Bottom-Center: Floating Layer.ai Toolbar (+ Add, Organize, Ask Agent) (>= 768px) */}
        <div className="hidden md:flex absolute bottom-4 left-1/2 -translate-x-1/2 z-30 items-center gap-1 px-2 py-1.5 rounded-xl bg-[#17171e]/95 border border-[#2c2c38] shadow-2xl backdrop-blur-md">
          <button
            type="button"
            onClick={() => {
              setShowRunsPopover(false);
              setShowZoomMenu(false);
              setShowAddNodeMenu((v) => !v);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg hover:bg-[#242430] text-[12px] font-medium text-zinc-200 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5 text-zinc-300" />
            <span>Add node</span>
            <ChevronDown className="w-3 h-3 text-zinc-400" />
          </button>

          <button
            type="button"
            onClick={organizeNodes}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg hover:bg-[#242430] text-[12px] font-medium text-zinc-200 transition-colors cursor-pointer whitespace-nowrap"
          >
            <LayoutGrid className="w-3.5 h-3.5 text-zinc-300" />
            <span>Organize</span>
          </button>

          <div className="w-px h-4 bg-[#2d2d39] mx-0.5" />

          <button
            type="button"
            onClick={handleAskAgent}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg hover:bg-[#242430] text-[12px] font-medium text-violet-300 transition-colors cursor-pointer whitespace-nowrap"
          >
            <MessageSquare className="w-3.5 h-3.5" />
            <span>Ask Agent</span>
          </button>
        </div>

        {/* DESKTOP Bottom-Right: Dismissible "Mouse or trackpad?" Tip Card + Zoom Pill (>= 768px) */}
        <div className="hidden md:flex absolute bottom-4 right-4 z-30 flex-col items-end gap-2.5">
          {showNavTip && (
            <div className="hidden xl:block w-[274px] rounded-xl bg-[#141419]/95 border border-[#282833] p-3.5 shadow-2xl backdrop-blur-md space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[12.5px] font-semibold text-zinc-100">
                  Mouse or trackpad?
                </span>
                <button
                  type="button"
                  onClick={() => setShowNavTip(false)}
                  className="w-6 h-6 rounded-md bg-[#202028] hover:bg-[#2a2a35] flex items-center justify-center text-zinc-400 hover:text-zinc-100 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="p-2.5 rounded-lg bg-[#1c1c24] border border-[#292935] flex items-start gap-2.5">
                <Mouse className="w-4 h-4 text-zinc-300 mt-0.5 shrink-0" />
                <div>
                  <div className="text-[11.5px] font-semibold text-zinc-100">Mouse</div>
                  <div className="text-[10.5px] text-zinc-400">
                    The wheel zooms, drag moves the canvas.
                  </div>
                </div>
              </div>
              <div className="text-[10.5px] text-zinc-400 leading-relaxed">
                <span className="px-1.5 py-0.5 rounded bg-[#23232e] border border-[#323241] text-zinc-200 font-mono text-[10px]">
                  Ctrl
                </span>{' '}
                + scroll always zooms (32%–140%).
              </div>
            </div>
          )}

          <div className="inline-flex items-center rounded-xl bg-[#17171e]/95 border border-[#2c2c38] shadow-xl backdrop-blur-md overflow-hidden">
            <button
              type="button"
              title="Fit nodes to viewport"
              onClick={fitCanvasToNodes}
              className="px-2.5 py-2 hover:bg-[#242430] text-zinc-300 border-r border-[#282834] cursor-pointer"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setShowRunsPopover(false);
                setShowAddNodeMenu(false);
                setShowZoomMenu((v) => !v);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 hover:bg-[#242430] text-[12px] font-semibold text-zinc-200 cursor-pointer whitespace-nowrap"
            >
              <span>{Math.round(zoom * 100)}%</span>
              <ChevronDown className="w-3 h-3 text-zinc-400" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default WorkflowBoardCanvas;
