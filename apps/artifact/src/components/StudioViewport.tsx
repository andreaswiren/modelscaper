import React, { useEffect, useImperativeHandle, useRef, forwardRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { AssetSpec, ClipVariant, PerformanceMetrics } from '@modelscaper/schema';
import {
  attachHumanoitGarments,
  buildFiveRoomDungeon,
  buildHumanoidCharacter,
  buildHumanoitHairGroom,
  buildProceduralAsset,
  buildQuadrupedWolf,
  buildSideScrollerLevel,
  buildStrideObstacleCourse,
  buildTreeGenStudioAsset,
  buildUniversalCreature,
  buildUniversalWorldProp,
  compileKimodoTextToClip,
  createSideScrollerState,
  DESCRIPTIVE_MOTION_LIBRARY,
  loadAndFitExternalGlb,
  measureSceneMetrics,
  PHASE1_THEMES,
  resetSideScrollerState,
  resolveAssetHumanoitSpec,
  solveTwoBoneIK,
  stepSideScrollerPhysics,
  type BonePoseOverride,
  type CreatureClipMode,
  type CreatureRigHandle,
  type DungeonInteractiveRefs,
  type ExternalGlbCharacterHandle,
  type ExternalMeshDiagnostics,
  type ObstacleCourseHandle,
  type ProceduralAssetHandle,
  type QuadrupedRigHandle,
  type RiggedCharacterHandle,
  type SideScrollerLevelHandle,
  type SideScrollerPlayerState,
  type TreeGenAssetHandle,
  type UniversalCreatureKind,
  type UniversalPropKind,
  type WorldPropHandle
} from '@modelscaper/core';
import {
  convertObject3DToPixelSpriteSheet,
  type PixelConversionResult,
  type PixelConverterConfig
} from '@modelscaper/export';
import {
  evaluateHumanoidPose,
  evaluateQuadrupedPose,
  sampleLipSyncAt,
  type ImpactImpulseState,
  type LipSyncTrack
} from '@modelscaper/motion';

export interface IkOverrides {
  enabled: boolean;
  rightHandTarget: [number, number, number];
  leftHandTarget: [number, number, number];
}

export interface PlatformerHudState {
  coins: number;
  totalCoins: number;
  enemiesDefeated: number;
  totalEnemies: number;
  score: number;
  zoneLabel: string;
  goalReached: boolean;
}

export interface ViewportOverlayState {
  wireframe: boolean;
  skeleton: boolean;
  weights: boolean;
  jointLimits: boolean;
  multiView: boolean;
  autoOrbit: boolean;
  autoOrbitSpeed: 1 | 2 | 3;
  playMode: boolean;
  obstacleCourseMode: 'off' | 'auto_run' | 'manual';
  platformerMode: 'off' | 'auto_demo' | 'manual';
  showDungeonAroundChar: boolean;
  stressTestCount: number;
  eyeTarget: [number, number, number];
  blinkAmount: number;
  toeLeftDeg: number;
  toeRightDeg: number;
  doorOpen: boolean;
  chestOpen: boolean;
  leverPulled: boolean;
  shadowsEnabled: boolean;
  modelShadows: boolean;
  envShadows: boolean;
  shadowQuality: 'soft' | 'crisp';
}

export type CameraPreset =
  | 'three_quarter'
  | 'front'
  | 'back'
  | 'left'
  | 'right'
  | 'top'
  | 'head'
  | 'boots'
  | 'zoom_in'
  | 'zoom_out';

export interface StudioViewportHandle {
  getActiveExportObject: () => THREE.Object3D | null;
  getActiveBones: () => Record<string, THREE.Object3D> | undefined;
  getActiveRigDiagnostics: () => ExternalMeshDiagnostics | null;
  getActiveRigSource: () => string | null;
  getActiveMorphTargetNames: () => string[];
  registerCustomClip: (
    clipId: string,
    clip: THREE.AnimationClip,
    opts?: { loop?: boolean; speed?: number }
  ) => void;
  bakePackClips: (clipIds: string[]) => Promise<THREE.AnimationClip[]>;
  captureThumbnail: (width?: number, height?: number) => string;
  captureCharacterSheetPng: () => string;
  captureEightDirectionSpriteSheet: (frameSize?: number) => { dataUrl: string; metadata: object } | null;
  capturePixelSprites: (config: PixelConverterConfig) => PixelConversionResult | null;
  triggerImpact: (part: 'shoulder' | 'chest' | 'legs' | 'full_fall', force?: number) => void;
  sendPlayInput: (action: 'jump' | 'slash' | 'shoot' | 'interact' | 'crouch' | 'reset') => void;
  setPlayMoveKey: (key: string, pressed: boolean) => void;
  setCameraPreset: (preset: CameraPreset) => void;
}

interface StudioViewportProps {
  spec: AssetSpec;
  clipVariant: Partial<ClipVariant>;
  overlays: ViewportOverlayState;
  ik: IkOverrides;
  playing: boolean;
  scrubTimeSec: number | null;
  lipSyncTrack: LipSyncTrack | null;
  lipSyncPlaying: boolean;
  boneOverrides?: Record<string, BonePoseOverride>;
  selectedBoneName?: string | null;
  rigEditEnabled?: boolean;
  rigGizmoMode?: 'rotate' | 'translate';
  onSelectBone?: (boneName: string | null) => void;
  onChangeBoneOverride?: (boneName: string, override: BonePoseOverride) => void;
  onBonesListChange?: (boneNames: string[]) => void;
  onTimeUpdate: (timeSec: number) => void;
  onMetricsUpdate: (metrics: PerformanceMetrics) => void;
  onPlayInteract?: (msg: string) => void;
  onCourseZoneChange?: (zoneLabel: string) => void;
  onPlatformerHudChange?: (hud: PlatformerHudState | null) => void;
  onLoadError?: (msg: string) => void;
}

const CREATURE_CATEGORY_MAP: Partial<Record<AssetSpec['category'], UniversalCreatureKind>> = {
  creature_bird: 'bird',
  creature_dragon: 'dragon',
  creature_spider: 'spider',
  creature_fish: 'fish',
  creature_horse: 'horse',
  creature_robot: 'robot'
};

const WORLD_PROP_CATEGORY_MAP: Partial<Record<AssetSpec['category'], UniversalPropKind>> = {
  bush: 'bush',
  cloud: 'cloud',
  planet: 'planet',
  cave: 'cave',
  building: 'building',
  vehicle: 'vehicle',
  furniture: 'furniture',
  chest: 'chest'
};

export const StudioViewport = forwardRef<StudioViewportHandle, StudioViewportProps>(function StudioViewport(
  {
    spec,
    clipVariant,
    overlays,
    ik,
    playing,
    scrubTimeSec,
    lipSyncTrack,
    lipSyncPlaying,
    boneOverrides,
    selectedBoneName,
    rigEditEnabled,
    rigGizmoMode,
    onSelectBone,
    onChangeBoneOverride,
    onBonesListChange,
    onTimeUpdate,
    onMetricsUpdate,
    onPlayInteract,
    onCourseZoneChange,
    onPlatformerHudChange,
    onLoadError
  },
  ref
) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const keyLightRef = useRef<THREE.DirectionalLight | null>(null);
  const hemiLightRef = useRef<THREE.HemisphereLight | null>(null);
  const rimLightRef = useRef<THREE.DirectionalLight | null>(null);
  const contactShadowRef = useRef<THREE.Mesh | null>(null);
  const studioStageRefs = useRef<THREE.Object3D[]>([]);

  const activeGroupRef = useRef<THREE.Group | null>(null);
  const charRef = useRef<RiggedCharacterHandle | null>(null);
  const externalGlbRef = useRef<ExternalGlbCharacterHandle | null>(null);
  const quadRef = useRef<QuadrupedRigHandle | null>(null);
  const creatureRef = useRef<CreatureRigHandle | null>(null);
  const worldPropRef = useRef<WorldPropHandle | null>(null);
  const procRef = useRef<ProceduralAssetHandle | null>(null);
  const treegenRef = useRef<TreeGenAssetHandle | null>(null);
  const wasLargeSceneRef = useRef<boolean>(false);
  const customClipsStoreRef = useRef<
    Map<string, { clip: THREE.AnimationClip; loop: boolean; speed: number }>
  >(new Map());
  const procMixerRef = useRef<{
    root: THREE.Object3D;
    mixer: THREE.AnimationMixer;
    activeId: string | null;
    action: THREE.AnimationAction | null;
  } | null>(null);
  const dungeonRef = useRef<DungeonInteractiveRefs | null>(null);
  const courseRef = useRef<ObstacleCourseHandle | null>(null);
  const platformerRef = useRef<SideScrollerLevelHandle | null>(null);
  const platformerStateRef = useRef<SideScrollerPlayerState>(createSideScrollerState());
  const platformerPulseRef = useRef({ jumpQueued: false, shootQueued: false });
  const lastCourseZoneRef = useRef<string>('');
  const lastPlatformerHudKeyRef = useRef<string>('');
  const skeletonGroupRef = useRef<THREE.Group | null>(null);
  const limitsGroupRef = useRef<THREE.Group | null>(null);
  const stressClonesRef = useRef<THREE.Group[]>([]);
  const transformControlsRef = useRef<TransformControls | null>(null);
  const boneGizmoProxyRef = useRef<THREE.Object3D | null>(null);
  const boneGizmoDraggingRef = useRef<boolean>(false);

  const onSelectBoneRef = useRef(onSelectBone);
  onSelectBoneRef.current = onSelectBone;
  const onChangeBoneOverrideRef = useRef(onChangeBoneOverride);
  onChangeBoneOverrideRef.current = onChangeBoneOverride;
  const onBonesListChangeRef = useRef(onBonesListChange);
  onBonesListChangeRef.current = onBonesListChange;

  const stateRef = useRef({
    spec,
    clipVariant,
    overlays,
    ik,
    playing,
    scrubTimeSec,
    lipSyncTrack,
    lipSyncPlaying,
    boneOverrides: boneOverrides ?? {},
    selectedBoneName: selectedBoneName ?? null,
    rigEditEnabled: Boolean(rigEditEnabled),
    rigGizmoMode: rigGizmoMode ?? 'rotate'
  });
  stateRef.current = {
    spec,
    clipVariant,
    overlays,
    ik,
    playing,
    scrubTimeSec,
    lipSyncTrack,
    lipSyncPlaying,
    boneOverrides: boneOverrides ?? {},
    selectedBoneName: selectedBoneName ?? null,
    rigEditEnabled: Boolean(rigEditEnabled),
    rigGizmoMode: rigGizmoMode ?? 'rotate'
  };

  const impactRef = useRef<ImpactImpulseState>({
    active: false,
    timeRemaining: 0,
    duration: 0.9,
    part: 'shoulder',
    directionX: 1,
    directionZ: 1,
    force: 1
  });

  const playStateRef = useRef({
    x: 0,
    y: 0,
    z: 1.5,
    vx: 0,
    vz: 0,
    yaw: Math.PI,
    vy: 0,
    grounded: true,
    crouching: false,
    wasSliding: false,
    slideDirX: 0,
    slideDirZ: -1,
    slideMomentum: 0,
    slideEnterTimer: 0,
    slideExitTimer: 0,
    slashTimer: 0,
    shootTimer: 0,
    keys: new Set<string>()
  });

  const timeRef = useRef(0);
  const autoRunTimeRef = useRef(0);
  const lipTimeRef = useRef(0);
  const prevCourseModeRef = useRef<'off' | 'auto_run' | 'manual'>('off');

  useImperativeHandle(ref, () => ({
    getActiveExportObject: () => activeGroupRef.current,
    getActiveBones: () =>
      charRef.current?.bones ??
      externalGlbRef.current?.bones ??
      quadRef.current?.bones ??
      creatureRef.current?.bones,
    getActiveRigDiagnostics: () => externalGlbRef.current?.diagnostics ?? null,
    getActiveRigSource: () =>
      externalGlbRef.current?.rigSource ??
      (charRef.current ? 'procedural_biped' : quadRef.current ? 'procedural_quadruped' : null),
    getActiveMorphTargetNames: () => externalGlbRef.current?.morphTargetNames ?? [],
    registerCustomClip(clipId, clip, opts) {
      const loop = opts?.loop ?? true;
      const speed = opts?.speed ?? 1.0;
      customClipsStoreRef.current.set(clipId, { clip, loop, speed });
      if (externalGlbRef.current) {
        externalGlbRef.current.registerCustomClip(clipId, clip, { loop, speed });
      }
    },
    async bakePackClips(clipIds) {
      if (externalGlbRef.current) {
        return externalGlbRef.current.bakePackClips(clipIds);
      }
      const bones =
        charRef.current?.bones ??
        quadRef.current?.bones ??
        creatureRef.current?.bones ??
        {};
      const out: THREE.AnimationClip[] = [];
      for (const cid of clipIds) {
        const stored = customClipsStoreRef.current.get(cid);
        if (stored) {
          const cloned = stored.clip.clone();
          cloned.name = cid;
          out.push(cloned);
          continue;
        }
        const entry = DESCRIPTIVE_MOTION_LIBRARY.find((m) => m.id === cid);
        const compiled = compileKimodoTextToClip({
          spec: {
            model: 'Kimodo-SOMA-RP-v1.2',
            prompt: entry?.kimodoPrompt ?? `Perform ${cid.replace(/_/g, ' ')} motion cleanly in place.`,
            durationSec: entry?.durationSec ?? 2.4,
            seed: 42,
            cfgWeight: 3.5,
            pathPreset: 'in_place',
            footSkateCleanup: true,
            inPlace: true,
            mirrorLR: false,
            tToAArmRelax: true,
            wristSocketAlign: true
          },
          bones,
          clipId: cid
        });
        out.push(compiled.clip);
      }
      return out;
    },
    captureThumbnail(width = 360, height = 240) {
      const renderer = rendererRef.current;
      const scene = sceneRef.current;
      const camera = cameraRef.current;
      const container = containerRef.current;
      if (
        !renderer ||
        !scene ||
        !camera ||
        !container ||
        container.clientWidth < 4 ||
        container.clientHeight < 4 ||
        renderer.domElement.width < 4 ||
        renderer.domElement.height < 4
      ) {
        return '';
      }
      renderer.render(scene, camera);
      const src = renderer.domElement;
      const out = document.createElement('canvas');
      out.width = width;
      out.height = height;
      const ctx = out.getContext('2d');
      if (ctx) {
        ctx.drawImage(src, 0, 0, width, height);
      }
      return out.toDataURL('image/png');
    },
    captureCharacterSheetPng() {
      const renderer = rendererRef.current;
      const scene = sceneRef.current;
      const targetObj = activeGroupRef.current;
      if (!renderer || !scene || !targetObj) return '';

      const box = new THREE.Box3().setFromObject(targetObj);
      const size = new THREE.Vector3();
      const center = new THREE.Vector3();
      box.getSize(size);
      box.getCenter(center);
      const h = Math.max(0.5, size.y);
      const dist = h * 1.68;

      const panelW = 380;
      const panelH = 540;
      const out = document.createElement('canvas');
      out.width = panelW * 4;
      out.height = panelH;
      const ctx = out.getContext('2d');
      if (!ctx) return '';
      ctx.fillStyle = '#09090b';
      ctx.fillRect(0, 0, out.width, out.height);

      const savedSize = renderer.getSize(new THREE.Vector2());
      renderer.setSize(panelW, panelH, false);

      const sheetCam = new THREE.PerspectiveCamera(34, panelW / panelH, 0.05, 80);
      const views: Array<{ label: string; yawDeg: number }> = [
        { label: 'FRONT', yawDeg: 0 },
        { label: 'THREE-QUARTER', yawDeg: 38 },
        { label: 'LEFT PROFILE', yawDeg: 90 },
        { label: 'BACK', yawDeg: 180 }
      ];

      for (let i = 0; i < views.length; i++) {
        const rad = THREE.MathUtils.degToRad(views[i].yawDeg);
        sheetCam.position.set(
          center.x + Math.sin(rad) * dist,
          center.y + h * 0.06,
          center.z + Math.cos(rad) * dist
        );
        sheetCam.lookAt(center.x, center.y, center.z);
        sheetCam.updateProjectionMatrix();
        renderer.render(scene, sheetCam);
        ctx.drawImage(renderer.domElement, i * panelW, 0, panelW, panelH);

        if (i > 0) {
          ctx.strokeStyle = '#27272a';
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(i * panelW, 0);
          ctx.lineTo(i * panelW, panelH);
          ctx.stroke();
        }
        ctx.fillStyle = 'rgba(9, 9, 11, 0.78)';
        ctx.fillRect(i * panelW + 12, 12, 140, 26);
        ctx.fillStyle = '#38bdf8';
        ctx.font = '600 12px Inter, system-ui, sans-serif';
        ctx.fillText(views[i].label, i * panelW + 22, 29);
      }

      ctx.fillStyle = 'rgba(9, 9, 11, 0.82)';
      ctx.fillRect(12, panelH - 36, 460, 24);
      ctx.fillStyle = '#e4e4e7';
      ctx.font = '500 12px Inter, system-ui, sans-serif';
      ctx.fillText(
        `${stateRef.current.spec.name} · ${h.toFixed(2)} m · Rig: ${stateRef.current.spec.humanoit?.rigProfile ?? 'mixamo'}`,
        22,
        panelH - 20
      );

      renderer.setSize(savedSize.x, savedSize.y, false);
      return out.toDataURL('image/png');
    },
    captureEightDirectionSpriteSheet(frameSize = 128) {
      const renderer = rendererRef.current;
      const scene = sceneRef.current;
      const targetObj = activeGroupRef.current;
      if (!renderer || !scene || !targetObj) return null;

      const sheet = document.createElement('canvas');
      sheet.width = frameSize * 8;
      sheet.height = frameSize;
      const ctx = sheet.getContext('2d');
      if (!ctx) return null;

      const ortho = new THREE.OrthographicCamera(-1.4, 1.4, 2.3, -0.3, 0.1, 30);
      const prevBg = scene.background;
      scene.background = null;
      renderer.setClearAlpha(0);

      const dirNames = ['S', 'SW', 'W', 'NW', 'N', 'NE', 'E', 'SE'];
      const framesMeta: Record<string, { x: number; y: number; w: number; h: number; pivotX: number; pivotY: number }> = {};

      for (let i = 0; i < 8; i++) {
        const angle = (i / 8) * Math.PI * 2;
        ortho.position.set(Math.sin(angle) * 5, 2.1, Math.cos(angle) * 5);
        ortho.lookAt(0, 0.95, 0);
        renderer.render(scene, ortho);
        ctx.drawImage(renderer.domElement, 0, 0, renderer.domElement.width, renderer.domElement.height, i * frameSize, 0, frameSize, frameSize);
        framesMeta[dirNames[i]] = { x: i * frameSize, y: 0, w: frameSize, h: frameSize, pivotX: 0.5, pivotY: 0.9 };
      }

      scene.background = prevBg;
      renderer.setClearAlpha(1);
      return {
        dataUrl: sheet.toDataURL('image/png'),
        metadata: {
          assetId: stateRef.current.spec.id,
          clip: stateRef.current.spec.activeClipId,
          directions: 8,
          projection: 'isometric_orthographic',
          frameSize,
          frames: framesMeta
        }
      };
    },
    capturePixelSprites(config: PixelConverterConfig) {
      const renderer = rendererRef.current;
      const scene = sceneRef.current;
      const targetObj = activeGroupRef.current;
      if (!renderer || !scene || !targetObj) return null;

      // Temporarily hide studio floor/grid/levels/overlays so only the clean 3D model is captured
      const hiddenRecords: { obj: THREE.Object3D; vis: boolean }[] = [];
      const hideIfPresent = (obj: THREE.Object3D | null | undefined) => {
        if (!obj) return;
        hiddenRecords.push({ obj, vis: obj.visible });
        obj.visible = false;
      };
      studioStageRefs.current.forEach(hideIfPresent);
      hideIfPresent(dungeonRef.current?.group);
      hideIfPresent(courseRef.current?.group);
      hideIfPresent(platformerRef.current?.group);
      hideIfPresent(skeletonGroupRef.current);
      hideIfPresent(limitsGroupRef.current);
      stressClonesRef.current.forEach(hideIfPresent);

      const savedPos = targetObj.position.clone();
      const savedRot = targetObj.rotation.clone();
      targetObj.position.set(0, 0, 0);
      targetObj.rotation.set(0, 0, 0);

      const st = stateRef.current;
      try {
        return convertObject3DToPixelSpriteSheet(renderer, scene, targetObj, config, (ctx) => {
          const clipId = ctx.clipId || st.spec.activeClipId || 'idle';
          const sampleTime = ctx.normalizedTime * 1.1;
          if (charRef.current) {
            const baseHipY =
              (st.spec.style.proportions === 'chibi' ? 0.48 : 0.86) *
                ((st.spec.measurements.heightM || 1.75) / 1.75) +
              0.06;
            evaluateHumanoidPose(charRef.current, clipId, sampleTime, st.clipVariant, impactRef.current, baseHipY);
          } else if (externalGlbRef.current) {
            externalGlbRef.current.sampleClipAtTime(clipId, sampleTime);
            externalGlbRef.current.syncAnchorsToBones();
          } else if (quadRef.current) {
            evaluateQuadrupedPose(quadRef.current, st.spec.activeClipId, sampleTime, 1);
          } else if (creatureRef.current) {
            const mode: CreatureClipMode =
              clipId.includes('attack') || clipId.includes('sword') || clipId.includes('fire')
                ? 'attack'
                : clipId === 'idle'
                  ? 'idle'
                  : 'move';
            creatureRef.current.update(sampleTime, mode);
          } else if (worldPropRef.current?.update) {
            worldPropRef.current.update(sampleTime);
          }
          targetObj.updateMatrixWorld(true);
        });
      } finally {
        targetObj.position.copy(savedPos);
        targetObj.rotation.copy(savedRot);
        for (const rec of hiddenRecords) {
          rec.obj.visible = rec.vis;
        }
      }
    },
    triggerImpact(part, force = 1.1) {
      impactRef.current = {
        active: true,
        timeRemaining: part === 'full_fall' ? 1.45 : 0.78,
        duration: part === 'full_fall' ? 1.45 : 0.78,
        part,
        directionX: 1,
        directionZ: 1,
        force
      };
    },
    sendPlayInput(action) {
      const st = stateRef.current;
      if (st.overlays.platformerMode !== 'off') {
        if (action === 'jump') platformerPulseRef.current.jumpQueued = true;
        if (action === 'shoot' || action === 'slash') platformerPulseRef.current.shootQueued = true;
        if (action === 'crouch') playStateRef.current.crouching = !playStateRef.current.crouching;
        if (action === 'reset') {
          resetSideScrollerState(platformerStateRef.current);
          platformerRef.current?.syncVisuals(platformerStateRef.current);
        }
        return;
      }
      const ps = playStateRef.current;
      if (action === 'jump' && ps.grounded) {
        ps.vy = st.overlays.obstacleCourseMode === 'manual' ? 6.5 : 5.6;
        ps.grounded = false;
      }
      if (action === 'crouch') ps.crouching = !ps.crouching;
      if (action === 'shoot') {
        ps.shootTimer = 0.55;
      } else if (action === 'slash') {
        const mh = st.spec.gear?.mainHand ?? 'none';
        if (mh === 'rifle' || mh === 'bow' || mh === 'staff') {
          ps.shootTimer = 0.55;
        } else {
          ps.slashTimer = 0.65;
        }
      }
      if (action === 'reset') {
        const isCourseManual = st.overlays.obstacleCourseMode === 'manual';
        ps.x = 0;
        ps.y = 0;
        ps.z = isCourseManual ? 0.4 : 1.5;
        ps.vx = 0;
        ps.vz = 0;
        ps.yaw = isCourseManual ? 0 : Math.PI;
        ps.vy = 0;
        ps.grounded = true;
        ps.crouching = false;
        ps.wasSliding = false;
        ps.slideMomentum = 0;
        ps.slideEnterTimer = 0;
        ps.slideExitTimer = 0;
        ps.slashTimer = 0;
        ps.shootTimer = 0;
      }
      if (action === 'interact') {
        onPlayInteract?.('Interacted with nearest dungeon object (door / lever / chest).');
      }
    },
    setPlayMoveKey(key, pressed) {
      if (pressed) playStateRef.current.keys.add(key);
      else playStateRef.current.keys.delete(key);
    },
    setCameraPreset(preset) {
      const camera = cameraRef.current;
      const controls = controlsRef.current;
      if (!camera || !controls) return;
      const activeCharRoot = charRef.current?.root ?? externalGlbRef.current?.root;
      const cx = activeCharRoot ? activeCharRoot.position.x : 0;
      const cy = activeCharRoot ? activeCharRoot.position.y : 0;
      const cz = activeCharRoot ? activeCharRoot.position.z : 0;
      const yaw = activeCharRoot ? activeCharRoot.rotation.y : 0;

      const target = controls.target.clone();
      const offset = camera.position.clone().sub(target);
      const dist = Math.max(1.4, Math.min(8.5, offset.length()));
      const h = stateRef.current.spec.measurements.heightM || 1.75;
      const midY = h * 0.54;

      const placeRelative = (focusY: number, ox: number, oy: number, oz: number) => {
        const cosY = Math.cos(yaw);
        const sinY = Math.sin(yaw);
        const rx = ox * cosY + oz * sinY;
        const rz = -ox * sinY + oz * cosY;
        controls.target.set(cx, cy + focusY, cz);
        camera.position.set(cx + rx, cy + focusY + oy, cz + rz);
      };

      if (preset === 'zoom_in') {
        offset.multiplyScalar(0.76);
        if (offset.length() < 0.75) offset.setLength(0.75);
        camera.position.copy(target).add(offset);
      } else if (preset === 'zoom_out') {
        offset.multiplyScalar(1.32);
        if (offset.length() > 22) offset.setLength(22);
        camera.position.copy(target).add(offset);
      } else if (preset === 'front') {
        placeRelative(midY, 0, 0.25, Math.max(2.6, dist));
      } else if (preset === 'back') {
        placeRelative(midY, 0, 0.25, -Math.max(2.6, dist));
      } else if (preset === 'left') {
        placeRelative(midY, Math.max(2.6, dist), 0.22, 0);
      } else if (preset === 'right') {
        placeRelative(midY, -Math.max(2.6, dist), 0.22, 0);
      } else if (preset === 'top') {
        placeRelative(midY, 0, h * 0.46 + 2.35, 0.72);
      } else if (preset === 'head') {
        placeRelative(h * 0.91, 0.32, 0.06, 0.82);
      } else if (preset === 'boots') {
        placeRelative(0.26, 0.55, 0.16, 0.94);
      } else {
        placeRelative(midY, 2.2, 0.78, 3.0);
      }
      controls.update();
    }
  }));

  // Initialize Three.js scene once
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#0c1222');
    scene.fog = new THREE.FogExp2('#0c1222', 0.015);
    sceneRef.current = scene;

    const camera = new THREE.PerspectiveCamera(44, container.clientWidth / Math.max(1, container.clientHeight), 0.05, 120);
    camera.position.set(2.4, 1.95, 3.3);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, alpha: true });
    const glCtx = renderer.getContext();
    const dbgInfo = glCtx.getExtension('WEBGL_debug_renderer_info');
    const unmaskedRenderer = dbgInfo ? String(glCtx.getParameter(dbgInfo.UNMASKED_RENDERER_WEBGL) || '') : '';
    const isSoftwareWebGL = /swiftshader|llvmpipe|software/i.test(unmaskedRenderer);
    renderer.domElement.dataset.swWebgl = isSoftwareWebGL ? '1' : '0';
    renderer.setPixelRatio(isSoftwareWebGL ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = isSoftwareWebGL ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.domElement.style.touchAction = 'none';
    renderer.domElement.style.userSelect = 'none';
    renderer.domElement.style.webkitUserSelect = 'none';
    container.innerHTML = '';
    container.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.enableRotate = true;
    controls.enablePan = true;
    controls.enableZoom = true;
    controls.rotateSpeed = 0.95;
    controls.minDistance = 0.75;
    controls.maxDistance = 24;
    controls.minPolarAngle = 0.08;
    controls.maxPolarAngle = Math.PI - 0.06;
    controls.touches = {
      ONE: THREE.TOUCH.ROTATE,
      TWO: THREE.TOUCH.DOLLY_PAN
    };
    controls.target.set(0, 0.95, 0);
    controlsRef.current = controls;

    // Track active touch/mouse orbit interaction so Auto-Orbit yields immediately while dragging
    let userDragging = false;
    const onControlsStart = () => {
      userDragging = true;
    };
    const onControlsEnd = () => {
      userDragging = false;
    };
    controls.addEventListener('start', onControlsStart);
    controls.addEventListener('end', onControlsEnd);

    // Interactive Manual Rig Bone Gizmo (TransformControls on bone proxy + click-to-select joint diamonds)
    const boneGizmoProxy = new THREE.Object3D();
    boneGizmoProxy.name = 'rig_bone_gizmo_proxy';
    scene.add(boneGizmoProxy);
    boneGizmoProxyRef.current = boneGizmoProxy;

    const transformControls = new TransformControls(camera, renderer.domElement);
    transformControls.setSize(0.72);
    transformControls.setSpace('local');
    const gizmoHelper = transformControls.getHelper();
    gizmoHelper.visible = false;
    gizmoHelper.renderOrder = 1005;
    scene.add(gizmoHelper);
    transformControlsRef.current = transformControls;

    const gizmoDrag = {
      boneName: null as string | null,
      startProxyPos: new THREE.Vector3(),
      startProxyQuat: new THREE.Quaternion(),
      startProxyInvQuat: new THREE.Quaternion(),
      startPrefixInvQuat: new THREE.Quaternion(),
      startParentInvQuat: new THREE.Quaternion(),
      startOverride: { rotDeg: [0, 0, 0] as [number, number, number], posOffset: [0, 0, 0] as [number, number, number] },
      startOverrideQ: new THREE.Quaternion()
    };
    const _gizmoDeltaQ = new THREE.Quaternion();
    const _gizmoNextQ = new THREE.Quaternion();
    const _gizmoEuler = new THREE.Euler(0, 0, 0, 'XYZ');
    const _gizmoDeltaP = new THREE.Vector3();
    const procPreOverridePoses = new WeakMap<THREE.Object3D, { q: THREE.Quaternion; p: THREE.Vector3 }>();
    const procOverriddenBones = new Set<THREE.Object3D>();

    const getActiveBonesMap = (): Record<string, THREE.Object3D> | undefined =>
      externalGlbRef.current?.bones ??
      charRef.current?.bones ??
      quadRef.current?.bones ??
      creatureRef.current?.bones;

    const onTransformDraggingChanged = (ev: { value: unknown }) => {
      const dragging = Boolean(ev.value);
      boneGizmoDraggingRef.current = dragging;
      controls.enabled = !dragging;
      if (dragging) {
        const st = stateRef.current;
        const bName = st.selectedBoneName;
        const bonesMap = getActiveBonesMap();
        const bone = bName && bonesMap ? bonesMap[bName] : undefined;
        gizmoDrag.boneName = bone ? bName : null;
        gizmoDrag.startProxyPos.copy(boneGizmoProxy.position);
        gizmoDrag.startProxyQuat.copy(boneGizmoProxy.quaternion).normalize();
        gizmoDrag.startProxyInvQuat.copy(gizmoDrag.startProxyQuat).invert();
        if (bone?.parent) {
          bone.parent.getWorldQuaternion(gizmoDrag.startParentInvQuat).invert();
        } else {
          gizmoDrag.startParentInvQuat.identity();
        }
        const cur = (bName && st.boneOverrides[bName]) || { rotDeg: [0, 0, 0], posOffset: [0, 0, 0] };
        gizmoDrag.startOverride = {
          rotDeg: [cur.rotDeg[0], cur.rotDeg[1], cur.rotDeg[2]],
          posOffset: cur.posOffset ? [cur.posOffset[0], cur.posOffset[1], cur.posOffset[2]] : [0, 0, 0]
        };
        _gizmoEuler.set(
          THREE.MathUtils.degToRad(cur.rotDeg[0]),
          THREE.MathUtils.degToRad(cur.rotDeg[1]),
          THREE.MathUtils.degToRad(cur.rotDeg[2]),
          'XYZ'
        );
        gizmoDrag.startOverrideQ.setFromEuler(_gizmoEuler);
        // Exact prefix inverse: Q_prefix = Q_proxy_start * inv(Q_ov_start) => inv(Q_prefix) = Q_ov_start * inv(Q_proxy_start)
        // Maps BOTH local-axis (X/Y/Z) AND view/trackball (E/XYZE) world rotations 1:1 into local bone override space!
        gizmoDrag.startPrefixInvQuat
          .copy(gizmoDrag.startOverrideQ)
          .multiply(gizmoDrag.startProxyInvQuat)
          .normalize();
      } else {
        gizmoDrag.boneName = null;
      }
    };

    const onTransformObjectChange = () => {
      if (!boneGizmoDraggingRef.current || !gizmoDrag.boneName) return;
      const mode = transformControls.getMode();
      if (mode === 'rotate') {
        _gizmoNextQ
          .copy(gizmoDrag.startPrefixInvQuat)
          .multiply(boneGizmoProxy.quaternion)
          .normalize();
        _gizmoEuler.setFromQuaternion(_gizmoNextQ, 'XYZ');
        const roundDeg = (rad: number) => Math.round(THREE.MathUtils.radToDeg(rad) * 10) / 10;
        const rx = roundDeg(_gizmoEuler.x);
        const ry = roundDeg(_gizmoEuler.y);
        const rz = roundDeg(_gizmoEuler.z);
        onChangeBoneOverrideRef.current?.(gizmoDrag.boneName, {
          rotDeg: [rx, ry, rz],
          posOffset: gizmoDrag.startOverride.posOffset
        });
      } else if (mode === 'translate') {
        _gizmoDeltaP.subVectors(boneGizmoProxy.position, gizmoDrag.startProxyPos);
        _gizmoDeltaP.applyQuaternion(gizmoDrag.startParentInvQuat);
        const clampM = (v: number) => Math.round(THREE.MathUtils.clamp(v, -0.35, 0.35) * 1000) / 1000;
        const px = clampM(gizmoDrag.startOverride.posOffset[0] + _gizmoDeltaP.x);
        const py = clampM(gizmoDrag.startOverride.posOffset[1] + _gizmoDeltaP.y);
        const pz = clampM(gizmoDrag.startOverride.posOffset[2] + _gizmoDeltaP.z);
        onChangeBoneOverrideRef.current?.(gizmoDrag.boneName, {
          rotDeg: gizmoDrag.startOverride.rotDeg,
          posOffset: [px, py, pz]
        });
      }
    };

    transformControls.addEventListener('dragging-changed', onTransformDraggingChanged);
    transformControls.addEventListener('objectChange', onTransformObjectChange);

    // Click-to-select any bone joint diamond when X-Ray Skeleton or Interactive Rig Editor is active
    const pickRaycaster = new THREE.Raycaster();
    const pickNdc = new THREE.Vector2();
    let pointerDownX = 0;
    let pointerDownY = 0;
    const onCanvasPointerDown = (e: PointerEvent) => {
      pointerDownX = e.clientX;
      pointerDownY = e.clientY;
    };
    const onCanvasPointerUp = (e: PointerEvent) => {
      if (boneGizmoDraggingRef.current) return;
      if (Math.hypot(e.clientX - pointerDownX, e.clientY - pointerDownY) > 6) return;
      const st = stateRef.current;
      if (!st.rigEditEnabled && !st.overlays.skeleton) return;
      const skel = skeletonGroupRef.current;
      if (!skel || !skel.visible) return;
      const markers = (skel.userData as { jointMarkers?: THREE.Mesh[] }).jointMarkers;
      if (!markers || markers.length === 0) return;

      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const effWidth = st.overlays.multiView ? rect.width * 0.66 : rect.width;
      if (e.clientX - rect.left > effWidth) return;
      pickNdc.x = ((e.clientX - rect.left) / effWidth) * 2 - 1;
      pickNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      pickRaycaster.setFromCamera(pickNdc, camera);
      const hits = pickRaycaster.intersectObjects(markers, false);
      if (hits.length > 0) {
        const hitName = hits[0].object.userData?.boneName as string | undefined;
        if (hitName) {
          onSelectBoneRef.current?.(hitName);
        }
      }
    };
    renderer.domElement.addEventListener('pointerdown', onCanvasPointerDown);
    renderer.domElement.addEventListener('pointerup', onCanvasPointerUp);

    // Prevent Android Chrome / iOS Safari from hijacking canvas touch drags for pull-to-refresh or page zoom
    const onCanvasTouchMove = (e: TouchEvent) => {
      if (e.cancelable) e.preventDefault();
    };
    renderer.domElement.addEventListener('touchmove', onCanvasTouchMove, { passive: false });

    // Studio PBR environment reflections (makes metals, stone, armor, & conduits gleam cleanly)
    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTex = pmrem.fromScene(roomEnv, 0.04).texture;
    scene.environment = envTex;
    roomEnv.dispose();
    pmrem.dispose();

    // Studio 3-point lighting with crisp 4096px soft shadows, zero shadow acne, and zero foot peter-panning
    const hemi = new THREE.HemisphereLight('#e8f1ff', '#1e293b', 0.68);
    scene.add(hemi);
    hemiLightRef.current = hemi;

    const keyLight = new THREE.DirectionalLight('#fff5e6', 2.65);
    keyLight.position.set(5.5, 9.5, 6.2);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(2048, 2048);
    keyLight.shadow.bias = -0.00022;
    keyLight.shadow.normalBias = 0.012;
    keyLight.shadow.radius = 2.2;
    keyLight.shadow.camera.near = 0.5;
    keyLight.shadow.camera.far = 48;
    keyLight.shadow.camera.left = -8;
    keyLight.shadow.camera.right = 8;
    keyLight.shadow.camera.top = 8;
    keyLight.shadow.camera.bottom = -8;
    scene.add(keyLight);
    scene.add(keyLight.target);
    keyLightRef.current = keyLight;

    const rimLight = new THREE.DirectionalLight('#38bdf8', 0.72);
    rimLight.position.set(-5.0, 4.2, -5.5);
    scene.add(rimLight);
    rimLightRef.current = rimLight;

    // Soft radial grounded contact shadow disc (reinforces foot-to-ground contact alongside real 2048px PCF shadows)
    const csSize = 64;
    const csData = new Uint8Array(csSize * csSize * 4);
    for (let y = 0; y < csSize; y++) {
      for (let x = 0; x < csSize; x++) {
        const dx = (x + 0.5) / csSize * 2 - 1;
        const dy = (y + 0.5) / csSize * 2 - 1;
        const r = Math.min(1, Math.hypot(dx, dy));
        const alpha = Math.pow(1 - r, 2.15) * 0.44;
        const o = (y * csSize + x) * 4;
        csData[o] = 6;
        csData[o + 1] = 9;
        csData[o + 2] = 16;
        csData[o + 3] = Math.round(alpha * 255);
      }
    }
    const csTex = new THREE.DataTexture(csData, csSize, csSize, THREE.RGBAFormat);
    csTex.needsUpdate = true;
    const csMat = new THREE.MeshBasicMaterial({
      map: csTex,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2
    });
    const contactShadow = new THREE.Mesh(new THREE.PlaneGeometry(0.92, 0.92), csMat);
    contactShadow.rotation.x = -Math.PI / 2;
    contactShadow.position.set(0, 0.003, 0);
    contactShadow.renderOrder = 1;
    contactShadow.castShadow = false;
    contactShadow.receiveShadow = false;
    scene.add(contactShadow);
    contactShadowRef.current = contactShadow;

    // Ground grid & subtle studio stage disk (offset slightly below Y=0 so grounded meshes never z-fight)
    const grid = new THREE.GridHelper(24, 24, '#334155', '#1e293b');
    grid.position.y = -0.004;
    scene.add(grid);

    const stageMat = new THREE.MeshStandardMaterial({ color: '#1a253d', roughness: 0.86, metalness: 0.1 });
    const stage = new THREE.Mesh(new THREE.CircleGeometry(14, 64), stageMat);
    stage.rotation.x = -Math.PI / 2;
    stage.position.y = -0.008;
    stage.receiveShadow = true;
    scene.add(stage);
    studioStageRefs.current = [grid, stage];

    const onResize = () => {
      if (!container || container.clientWidth < 4 || container.clientHeight < 4) return;
      const w = container.clientWidth;
      const h = container.clientHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', onResize);
    const resizeObserver = new ResizeObserver(onResize);
    resizeObserver.observe(container);

    // Keyboard listeners for Play Mode, Stride Course Manual, & 2.5D Side-Scroller Platformer
    const onKeyDown = (e: KeyboardEvent) => {
      const ov = stateRef.current.overlays;
      if (!ov.playMode && ov.obstacleCourseMode !== 'manual' && ov.platformerMode !== 'manual') return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      const k = e.key.toLowerCase();
      if ([' ', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) {
        e.preventDefault();
      }
      playStateRef.current.keys.add(k);
      if (ov.platformerMode === 'manual') {
        if (k === ' ' || k === 'w' || k === 'arrowup') {
          platformerPulseRef.current.jumpQueued = true;
        }
        if (k === 'f' || k === 'j') {
          platformerPulseRef.current.shootQueued = true;
        }
        if (k === 'c') {
          playStateRef.current.crouching = !playStateRef.current.crouching;
        }
        if (k === 'r') {
          resetSideScrollerState(platformerStateRef.current);
          platformerRef.current?.syncVisuals(platformerStateRef.current);
        }
        return;
      }
      if (k === ' ' && playStateRef.current.grounded) {
        // Jumping interrupts a slide smoothly while preserving forward slide momentum into a long-jump!
        playStateRef.current.vy = ov.obstacleCourseMode === 'manual' ? 6.5 : 5.6;
        playStateRef.current.grounded = false;
        if (playStateRef.current.crouching) {
          playStateRef.current.crouching = false;
        }
      }
      if (k === 'c') {
        playStateRef.current.crouching = !playStateRef.current.crouching;
      }
      if (k === 'j') {
        playStateRef.current.shootTimer = 0.55;
      }
      if (k === 'f') {
        const mh = stateRef.current.spec.gear?.mainHand ?? 'none';
        if (mh === 'rifle' || mh === 'bow' || mh === 'staff') {
          playStateRef.current.shootTimer = 0.55;
        } else {
          playStateRef.current.slashTimer = 0.65;
        }
      }
      if (k === 'e') {
        onPlayInteract?.('Triggered interact (door / lever / chest).');
      }
      if (k === 'r' && (ov.obstacleCourseMode === 'manual' || ov.playMode)) {
        const isCourseManual = ov.obstacleCourseMode === 'manual';
        playStateRef.current.x = 0;
        playStateRef.current.y = 0;
        playStateRef.current.z = isCourseManual ? 0.4 : 1.5;
        playStateRef.current.vx = 0;
        playStateRef.current.vz = 0;
        playStateRef.current.yaw = isCourseManual ? 0 : Math.PI;
        playStateRef.current.vy = 0;
        playStateRef.current.grounded = true;
        playStateRef.current.crouching = false;
        playStateRef.current.wasSliding = false;
        playStateRef.current.slideMomentum = 0;
        playStateRef.current.slideEnterTimer = 0;
        playStateRef.current.slideExitTimer = 0;
        playStateRef.current.slashTimer = 0;
        playStateRef.current.shootTimer = 0;
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      playStateRef.current.keys.delete(e.key.toLowerCase());
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);

    // Shortest-arc smooth angular interpolation for fluid, non-snappy turning
    const lerpAngle = (current: number, target: number, alpha: number): number => {
      let diff = ((target - current + Math.PI) % (Math.PI * 2)) - Math.PI;
      if (diff < -Math.PI) diff += Math.PI * 2;
      return current + diff * Math.min(1, alpha);
    };

    // Render loop with real frame-time & 1% low profiling
    let rafId = 0;
    let lastNow = performance.now();
    const frameTimes: number[] = [];
    let lastMetricEmit = 0;
    let lastCamTrackMode = 'studio';
    let lastShadowHalfExtent = 8;
    let lastAutoDoorPushAt = -10;
    const tmpPrevTarget = new THREE.Vector3();
    const tmpTargetDelta = new THREE.Vector3();
    const tmpDesiredTarget = new THREE.Vector3();
    const _camFwdVec = new THREE.Vector3();
    const _camUpVec = new THREE.Vector3();
    const _shFwd = new THREE.Vector3();
    const _shRight = new THREE.Vector3();
    const _shUp = new THREE.Vector3();
    const _shFocus = new THREE.Vector3();
    const _worldUp = new THREE.Vector3(0, 1, 0);

    const followTargetSmoothly = (
      modeKey: string,
      tx: number,
      ty: number,
      tz: number,
      defaultOffsetX: number,
      defaultOffsetY: number,
      defaultOffsetZ: number,
      lerpAlpha = 0.16
    ) => {
      tmpDesiredTarget.set(tx, ty, tz);
      if (lastCamTrackMode !== modeKey) {
        // Set default framing ONCE when entering a new mode, then let the user freely orbit/zoom/preset/spin!
        lastCamTrackMode = modeKey;
        controls.target.copy(tmpDesiredTarget);
        camera.position.set(tx + defaultOffsetX, ty + defaultOffsetY, tz + defaultOffsetZ);
        return;
      }
      tmpPrevTarget.copy(controls.target);
      if (tmpPrevTarget.distanceTo(tmpDesiredTarget) > 10.0) {
        // Sudden loop wrap (e.g. Stride 35m -> 0m or 2D Auto-Demo restart): preserve exact user orbit offset!
        controls.target.copy(tmpDesiredTarget);
      } else {
        controls.target.lerp(tmpDesiredTarget, lerpAlpha);
      }
      tmpTargetDelta.subVectors(controls.target, tmpPrevTarget);
      camera.position.add(tmpTargetDelta);
    };

    // Real-time Dungeon Depth-Reconstructed SSAO + Indirect Color-Bleeding Global Illumination (SSGI) + Torch Halation
    const canHalfFloatRT = Boolean(
      glCtx.getExtension('EXT_color_buffer_float') || glCtx.getExtension('EXT_color_buffer_half_float')
    );
    const dungeonRtType = canHalfFloatRT ? THREE.HalfFloatType : THREE.UnsignedByteType;
    let dungeonGiRT: THREE.WebGLRenderTarget | null = null;
    const ensureDungeonGiRT = (pixelW: number, pixelH: number): THREE.WebGLRenderTarget => {
      const w = Math.max(4, Math.floor(pixelW));
      const h = Math.max(4, Math.floor(pixelH));
      if (!dungeonGiRT) {
        const depthTex = new THREE.DepthTexture(w, h);
        depthTex.type = THREE.UnsignedIntType;
        depthTex.minFilter = THREE.NearestFilter;
        depthTex.magFilter = THREE.NearestFilter;
        dungeonGiRT = new THREE.WebGLRenderTarget(w, h, {
          type: dungeonRtType,
          minFilter: THREE.LinearFilter,
          magFilter: THREE.LinearFilter,
          depthBuffer: true,
          stencilBuffer: false,
          depthTexture: depthTex
        });
      } else if (dungeonGiRT.width !== w || dungeonGiRT.height !== h) {
        dungeonGiRT.setSize(w, h);
      }
      return dungeonGiRT;
    };

    const giSampleCount = isSoftwareWebGL ? 8 : 14;
    const dungeonGiMat = new THREE.ShaderMaterial({
      toneMapped: true,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tDiffuse: { value: null as THREE.Texture | null },
        tDepth: { value: null as THREE.DepthTexture | null },
        uProjInv: { value: new THREE.Matrix4() },
        uProjScale: { value: new THREE.Vector2(1, 1) },
        uTexelSize: { value: new THREE.Vector2(1 / 1024, 1 / 768) },
        uAoIntensity: { value: 1.38 },
        uGiIntensity: { value: 0.72 },
        uBloomIntensity: { value: 0.16 }
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.0, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        precision highp float;
        uniform sampler2D tDiffuse;
        uniform sampler2D tDepth;
        uniform mat4 uProjInv;
        uniform vec2 uProjScale;
        uniform vec2 uTexelSize;
        uniform float uAoIntensity;
        uniform float uGiIntensity;
        uniform float uBloomIntensity;
        varying vec2 vUv;

        #define NUM_SAMPLES ${giSampleCount}

        vec3 reconstructViewPos(vec2 uv, float depth) {
          vec4 clip = vec4(uv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
          vec4 viewP = uProjInv * clip;
          return viewP.xyz / max(1e-5, viewP.w);
        }

        void main() {
          vec4 baseSample = texture2D(tDiffuse, vUv);
          vec3 baseCol = baseSample.rgb;
          float depthC = texture2D(tDepth, vUv).x;

          if (depthC >= 0.9998) {
            gl_FragColor = vec4(baseCol, baseSample.a);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
            return;
          }

          vec3 pC = reconstructViewPos(vUv, depthC);

          // 4-tap min-derivative view-space normal reconstruction (crisp corners, zero 2x2 silhouette artifacts)
          vec2 dx = vec2(uTexelSize.x, 0.0);
          vec2 dy = vec2(0.0, uTexelSize.y);
          vec3 pL = reconstructViewPos(vUv - dx, texture2D(tDepth, vUv - dx).x);
          vec3 pR = reconstructViewPos(vUv + dx, texture2D(tDepth, vUv + dx).x);
          vec3 pB = reconstructViewPos(vUv - dy, texture2D(tDepth, vUv - dy).x);
          vec3 pT = reconstructViewPos(vUv + dy, texture2D(tDepth, vUv + dy).x);

          vec3 dPdx = (abs(pR.z - pC.z) < abs(pC.z - pL.z)) ? (pR - pC) : (pC - pL);
          vec3 dPdy = (abs(pT.z - pC.z) < abs(pC.z - pB.z)) ? (pT - pC) : (pC - pB);
          vec3 nCross = cross(dPdx, dPdy);
          float nLen = length(nCross);
          vec3 N = nLen > 1e-6 ? (nCross / nLen) : vec3(0.0, 0.0, 1.0);

          // Jimenez Interleaved Gradient Noise rotates Vogel golden-angle spiral per pixel
          float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
          float baseAngle = ign * 6.2831853;
          float viewDist = max(0.55, -pC.z);

          float aoAcc = 0.0;
          vec3 giAcc = vec3(0.0);
          vec3 bloomAcc = vec3(0.0);

          for (int i = 0; i < NUM_SAMPLES; i++) {
            float fi = (float(i) + 0.5) / float(NUM_SAMPLES);
            float theta = baseAngle + float(i) * 2.39996323;
            vec2 dir2 = vec2(cos(theta), sin(theta));

            // Multi-scale world sampling radius (0.12m micro crevices up to 1.65m indirect GI bounce reach)
            float worldR = mix(0.13, 1.55, fi * fi);
            vec2 uvOff = dir2 * (worldR / viewDist) * uProjScale;
            vec2 sUv = clamp(vUv + uvOff, vec2(0.001), vec2(0.999));

            float sDepth = texture2D(tDepth, sUv).x;
            vec3 sCol = texture2D(tDiffuse, sUv).rgb;

            if (sDepth < 0.9998) {
              vec3 pS = reconstructViewPos(sUv, sDepth);
              vec3 diff = pS - pC;
              float dist = length(diff);
              vec3 vDir = diff / max(dist, 1e-4);

              // 1. Horizon-cosine Ambient Occlusion with smooth depth-discontinuity rejection
              float ndotl = max(0.0, dot(N, vDir) - 0.045);
              float aoRange = smoothstep(1.08, 0.10, dist);
              aoAcc += ndotl * aoRange;

              // 2. Indirect Screen-Space Global Illumination (color-bleeding diffuse bounce from lit neighbors)
              float giCos = max(0.0, dot(N, vDir) + 0.06);
              float giRange = smoothstep(2.45, 0.14, dist);
              vec3 clampedEmitter = min(sCol, vec3(3.4));
              giAcc += clampedEmitter * (giCos * giRange);
            }

            // 3. Soft atmospheric halation around HDR torch flames, gold gems, magma & sci-fi tubes
            vec3 bright = max(vec3(0.0), sCol - vec3(0.82));
            bloomAcc += bright * exp(-fi * 2.4);
          }

          float invN = 1.0 / float(NUM_SAMPLES);
          float rawOcc = clamp((aoAcc * invN) * uAoIntensity * 1.65, 0.0, 0.82);
          float ao = 1.0 - rawOcc;

          // Multi-bounce colored AO (preserves warm/theme bounce saturation in crevices instead of dead grey)
          vec3 albedoTint = clamp(baseCol / max(0.18, max(baseCol.r, max(baseCol.g, baseCol.b))), 0.22, 1.0);
          vec3 multiBounceAo = vec3(ao) + albedoTint * (ao * (1.0 - ao) * 0.42);

          vec3 giRadiance = (giAcc * invN) * uGiIntensity;
          vec3 receiverAlbedo = mix(vec3(0.36), clamp(baseCol * 1.55, 0.16, 1.0), 0.72);
          vec3 indirectBounce = giRadiance * receiverAlbedo * mix(0.45, 1.0, ao);

          vec3 torchGlow = (bloomAcc * invN) * uBloomIntensity;
          vec3 hdrOut = baseCol * multiBounceAo + indirectBounce + torchGlow;

          gl_FragColor = vec4(max(vec3(0.0), hdrOut), baseSample.a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `
    });
    const dungeonPostScene = new THREE.Scene();
    const dungeonPostCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const dungeonPostQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), dungeonGiMat);
    dungeonPostQuad.frustumCulled = false;
    dungeonPostScene.add(dungeonPostQuad);

    const renderScenePane = (
      activeCam: THREE.PerspectiveCamera,
      vpX: number,
      vpY: number,
      vpW: number,
      vpH: number,
      useDungeonGi: boolean,
      keepScissor: boolean
    ) => {
      if (!useDungeonGi) {
        renderer.setScissorTest(keepScissor);
        renderer.setViewport(vpX, vpY, vpW, vpH);
        if (keepScissor) renderer.setScissor(vpX, vpY, vpW, vpH);
        renderer.render(scene, activeCam);
        return;
      }

      const pr = renderer.getPixelRatio();
      const rt = ensureDungeonGiRT(vpW * pr, vpH * pr);
      const prevAutoClear = renderer.autoClear;

      // Pass 1: Render linear HDR scene + hardware depth into offscreen target
      renderer.setScissorTest(false);
      renderer.setRenderTarget(rt);
      renderer.autoClear = true;
      renderer.clear(true, true, false);
      renderer.render(scene, activeCam);

      // Pass 2: Composite multi-scale SSAO + SSGI bounce + torch halation + ACES tone-mapping to screen pane
      renderer.setRenderTarget(null);
      renderer.setScissorTest(keepScissor);
      renderer.setViewport(vpX, vpY, vpW, vpH);
      if (keepScissor) renderer.setScissor(vpX, vpY, vpW, vpH);

      dungeonGiMat.uniforms.tDiffuse.value = rt.texture;
      dungeonGiMat.uniforms.tDepth.value = rt.depthTexture;
      dungeonGiMat.uniforms.uProjInv.value.copy(activeCam.projectionMatrixInverse);
      dungeonGiMat.uniforms.uProjScale.value.set(
        activeCam.projectionMatrix.elements[0] * 0.5,
        activeCam.projectionMatrix.elements[5] * 0.5
      );
      dungeonGiMat.uniforms.uTexelSize.value.set(1 / rt.width, 1 / rt.height);

      renderer.autoClear = !keepScissor;
      renderer.render(dungeonPostScene, dungeonPostCam);
      renderer.autoClear = prevAutoClear;
    };

    let yieldTimerId: ReturnType<typeof setTimeout> | null = null;

    const animate = (now: number) => {
      if (!container || container.clientWidth < 4 || container.clientHeight < 4) {
        rafId = requestAnimationFrame(animate);
        return;
      }
      const frameStartMs = performance.now();
      const dt = Math.min(0.05, (now - lastNow) / 1000);
      lastNow = now;
      const frameMs = dt * 1000;
      frameTimes.push(frameMs);
      if (frameTimes.length > 90) frameTimes.shift();

      const st = stateRef.current;

      const forcePlayback =
        st.overlays.obstacleCourseMode === 'auto_run' ||
        st.overlays.obstacleCourseMode === 'manual' ||
        st.overlays.platformerMode !== 'off' ||
        st.overlays.playMode;

      if (st.scrubTimeSec !== null) {
        timeRef.current = st.scrubTimeSec;
      } else if (st.playing || forcePlayback) {
        timeRef.current += dt;
      }

      // Stepped animation FPS option (8, 12, 15 fps drawn look)
      const evalTime =
        st.spec.style.steppedFps > 0
          ? Math.floor(timeRef.current * st.spec.style.steppedFps) / st.spec.style.steppedFps
          : timeRef.current;

      // Update Impact timer
      if (impactRef.current.active) {
        impactRef.current.timeRemaining = Math.max(0, impactRef.current.timeRemaining - dt);
        if (impactRef.current.timeRemaining <= 0) impactRef.current.active = false;
      }

      // QuickPlay: 2.5D Side-Scroller Platformer, Stride Obstacle Course, OR Dungeon Play Mode
      let effectiveClip = st.spec.activeClipId;
      const activeCharRoot = charRef.current?.root ?? externalGlbRef.current?.root;

      if (st.overlays.platformerMode !== 'off' && platformerRef.current && activeCharRoot) {
        const lvl = platformerRef.current;
        const [camOx, camOy, camOz] = lvl.recommendedCameraOffset;
        if (st.overlays.platformerMode === 'auto_demo') {
          const demo = lvl.sampleAutoDemo(evalTime);
          effectiveClip = demo.clipId;
          activeCharRoot.position.set(demo.x, demo.y, 0);
          activeCharRoot.rotation.y = demo.yaw;
          lvl.updateAmbient(evalTime, demo);
          followTargetSmoothly('platformer_demo', demo.x + 1.1, demo.y + 1.35, 0, camOx - 1.1, camOy - 1.35, camOz, 0.14);
          if (lastCourseZoneRef.current !== demo.zoneLabel) {
            lastCourseZoneRef.current = demo.zoneLabel;
            onCourseZoneChange?.(demo.zoneLabel);
          }
          const hudKey = `demo:${demo.zoneLabel}`;
          if (lastPlatformerHudKeyRef.current !== hudKey) {
            lastPlatformerHudKeyRef.current = hudKey;
            onPlatformerHudChange?.({
              coins: Math.round(demo.progressNorm * 19),
              totalCoins: 19,
              enemiesDefeated: demo.progressNorm > 0.55 ? 2 : demo.progressNorm > 0.25 ? 1 : 0,
              totalEnemies: 3,
              score: Math.round(demo.progressNorm * 2400),
              zoneLabel: demo.zoneLabel,
              goalReached: demo.progressNorm > 0.94
            });
          }
        } else {
          const keys = playStateRef.current.keys;
          const jumpHeld = keys.has(' ') || keys.has('w') || keys.has('arrowup');
          const shootHeld = keys.has('f') || keys.has('j') || platformerPulseRef.current.shootQueued;
          const rawLeft = keys.has('a') || keys.has('arrowleft');
          const rawRight = keys.has('d') || keys.has('arrowright');
          const facingFrontZ = camera.position.z >= controls.target.z - 0.05;
          const nextState = stepSideScrollerPhysics(
            platformerStateRef.current,
            {
              left: facingFrontZ ? rawLeft : rawRight,
              right: facingFrontZ ? rawRight : rawLeft,
              jump: jumpHeld || platformerPulseRef.current.jumpQueued,
              jumpPressed: platformerPulseRef.current.jumpQueued,
              slide: keys.has('s') || keys.has('arrowdown') || keys.has('c') || playStateRef.current.crouching,
              shoot: shootHeld,
              sprint: keys.has('shift')
            },
            dt
          );
          platformerPulseRef.current.jumpQueued = false;
          platformerPulseRef.current.shootQueued = false;
          platformerStateRef.current = nextState;
          lvl.syncVisuals(nextState);
          lvl.updateAmbient(evalTime);
          effectiveClip = nextState.activeClipId;
          activeCharRoot.position.set(nextState.x, nextState.y, 0);
          activeCharRoot.rotation.y = lerpAngle(activeCharRoot.rotation.y, nextState.yaw, 1 - Math.exp(-16 * dt));
          followTargetSmoothly(
            'platformer_manual',
            nextState.x + nextState.facing * 1.1,
            nextState.y + 1.35,
            0,
            0.1,
            camOy - 1.35,
            camOz,
            0.14
          );
          const hudKey = `${nextState.coinsCollected}:${nextState.enemiesDefeated}:${nextState.score}:${nextState.zoneLabel}:${nextState.goalReached}`;
          if (lastPlatformerHudKeyRef.current !== hudKey) {
            lastPlatformerHudKeyRef.current = hudKey;
            onCourseZoneChange?.(nextState.zoneLabel);
            onPlatformerHudChange?.({
              coins: nextState.coinsCollected,
              totalCoins: nextState.totalCoins,
              enemiesDefeated: nextState.enemiesDefeated,
              totalEnemies: nextState.totalEnemies,
              score: nextState.score,
              zoneLabel: nextState.zoneLabel,
              goalReached: nextState.goalReached
            });
          }
        }
      } else if (st.overlays.obstacleCourseMode === 'auto_run' && courseRef.current && activeCharRoot) {
        if (st.scrubTimeSec === null) {
          autoRunTimeRef.current += dt * (st.clipVariant.speed ?? 1);
        }
        const sample = courseRef.current.sampleAutoRun(autoRunTimeRef.current);
        effectiveClip = sample.clipId;
        activeCharRoot.position.set(0, sample.y, sample.z);
        activeCharRoot.rotation.y = 0; // faces +Z down the obstacle track
        // Follow the runner relatively so the user can touch-orbit 360°, tap Front/Back/Left/Right, or Auto-Orbit!
        followTargetSmoothly('course_auto', 0, sample.y + 1.05, sample.z + 0.35, 3.25, 1.2, -3.3, 0.16);
        if (lastCourseZoneRef.current !== sample.zoneLabel) {
          lastCourseZoneRef.current = sample.zoneLabel;
          onCourseZoneChange?.(sample.zoneLabel);
        }
      } else if ((st.overlays.playMode || st.overlays.obstacleCourseMode === 'manual') && activeCharRoot) {
        const isCourseManual = st.overlays.obstacleCourseMode === 'manual' && courseRef.current !== null;
        const ps = playStateRef.current;
        const keys = ps.keys;

        // Viewpoint-relative 3D controls: W/Up moves into the current camera view, S/Down toward camera,
        // A/Left to screen-left, D/Right to screen-right (with screen-up fallback in vertical TOP/BOT views!)
        const inFwd = (keys.has('w') || keys.has('arrowup') ? 1 : 0) - (keys.has('s') || keys.has('arrowdown') ? 1 : 0);
        const inRight = (keys.has('d') || keys.has('arrowright') ? 1 : 0) - (keys.has('a') || keys.has('arrowleft') ? 1 : 0);

        let mx = 0;
        let mz = 0;
        if (inFwd !== 0 || inRight !== 0) {
          camera.getWorldDirection(_camFwdVec);
          let cfx = _camFwdVec.x;
          let cfz = _camFwdVec.z;
          let cfLen = Math.hypot(cfx, cfz);
          if (cfLen < 0.08) {
            _camUpVec.set(0, 1, 0).applyQuaternion(camera.quaternion);
            cfx = _camUpVec.x;
            cfz = _camUpVec.z;
            cfLen = Math.hypot(cfx, cfz) || 1;
          }
          cfx /= cfLen;
          cfz /= cfLen;
          // Right-handed horizontal right vector = forward x worldUp(0,1,0) = (-cfz, 0, cfx)
          const crx = -cfz;
          const crz = cfx;
          mx = cfx * inFwd + crx * inRight;
          mz = cfz * inFwd + crz * inRight;
        }

        const hasInput = mx !== 0 || mz !== 0;
        const inputLen = hasInput ? Math.hypot(mx, mz) : 1;
        const dirX = hasInput ? mx / inputLen : 0;
        const dirZ = hasInput ? mz / inputLen : 0;

        const sprinting = keys.has('shift');
        const crouchHeld = ps.crouching || keys.has('control');
        const currentSpeed = Math.hypot(ps.vx, ps.vz);
        const targetMaxSpeed = crouchHeld ? (sprinting ? 4.4 : 3.0) : sprinting ? 6.6 : 4.25;

        // Fluid momentum-carrying slide entry & smooth interruptible exit
        const wantsSlide = crouchHeld && ps.grounded && (currentSpeed > 1.35 || (ps.wasSliding && currentSpeed > 0.65));
        if (wantsSlide && !ps.wasSliding) {
          ps.slideEnterTimer = 0.34;
          ps.slideExitTimer = 0;
          const entrySpeed = Math.max(currentSpeed, targetMaxSpeed);
          const launchDirX = currentSpeed > 0.4 ? ps.vx / currentSpeed : hasInput ? dirX : Math.sin(ps.yaw);
          const launchDirZ = currentSpeed > 0.4 ? ps.vz / currentSpeed : hasInput ? dirZ : Math.cos(ps.yaw);
          ps.slideDirX = launchDirX;
          ps.slideDirZ = launchDirZ;
          ps.slideMomentum = Math.min(8.2, entrySpeed * 1.24);
          ps.vx = launchDirX * ps.slideMomentum;
          ps.vz = launchDirZ * ps.slideMomentum;
        } else if (!wantsSlide && ps.wasSliding && ps.grounded) {
          ps.slideExitTimer = 0.34;
          ps.slideEnterTimer = 0;
          ps.slideMomentum = 0;
        }
        ps.wasSliding = wantsSlide;

        if (!ps.grounded) {
          ps.slideEnterTimer = 0;
          ps.slideExitTimer = 0;
          ps.slideMomentum = 0;
        }
        if (ps.slideEnterTimer > 0) ps.slideEnterTimer = Math.max(0, ps.slideEnterTimer - dt);
        if (ps.slideExitTimer > 0) ps.slideExitTimer = Math.max(0, ps.slideExitTimer - dt);
        if (keys.has('j')) {
          ps.shootTimer = Math.max(ps.shootTimer, 0.22);
        } else if (ps.shootTimer > 0) {
          ps.shootTimer = Math.max(0, ps.shootTimer - dt);
        }

        // Spring-damped velocity integration (smooth acceleration, coasting friction, & carving slide momentum)
        if (wantsSlide) {
          // Allow gentle directional steering while sliding + natural surface friction
          if (hasInput) {
            const steerRate = 1 - Math.exp(-3.6 * dt);
            ps.slideDirX = THREE.MathUtils.lerp(ps.slideDirX, dirX, steerRate);
            ps.slideDirZ = THREE.MathUtils.lerp(ps.slideDirZ, dirZ, steerRate);
            const sLen = Math.hypot(ps.slideDirX, ps.slideDirZ) || 1;
            ps.slideDirX /= sLen;
            ps.slideDirZ /= sLen;
            // Sustained slide keeps fluid forward glide if direction held
            const targetSlideSpeed = sprinting ? 4.6 : 3.2;
            ps.slideMomentum = THREE.MathUtils.lerp(ps.slideMomentum, targetSlideSpeed, 1 - Math.exp(-2.8 * dt));
          } else {
            // Coast down naturally when input released during slide
            ps.slideMomentum = Math.max(0, ps.slideMomentum - 5.2 * dt);
          }
          ps.vx = ps.slideDirX * ps.slideMomentum;
          ps.vz = ps.slideDirZ * ps.slideMomentum;
        } else {
          const desiredVx = hasInput ? dirX * targetMaxSpeed : 0;
          const desiredVz = hasInput ? dirZ * targetMaxSpeed : 0;
          const responseRate = !ps.grounded ? 5.5 : hasInput ? 12.5 : 11.0;
          const blend = 1 - Math.exp(-responseRate * dt);
          ps.vx = THREE.MathUtils.lerp(ps.vx, desiredVx, blend);
          ps.vz = THREE.MathUtils.lerp(ps.vz, desiredVz, blend);
          if (!hasInput && Math.hypot(ps.vx, ps.vz) < 0.08) {
            ps.vx = 0;
            ps.vz = 0;
          }
        }

        const velSpeed = Math.hypot(ps.vx, ps.vz);
        const moving = velSpeed > 0.22;

        // Smooth angular yaw turning toward velocity/input (never instant 8-way snap!)
        if (velSpeed > 0.18 || hasInput) {
          const targetYaw = velSpeed > 0.35 ? Math.atan2(ps.vx, ps.vz) : Math.atan2(dirX, dirZ);
          const turnRate = wantsSlide ? 6.0 : ps.grounded ? 11.5 : 6.5;
          ps.yaw = lerpAngle(ps.yaw, targetYaw, 1 - Math.exp(-turnRate * dt));
        }

        const prevX = ps.x;
        const prevZ = ps.z;
        const nextX = ps.x + ps.vx * dt;
        const nextZ = ps.z + ps.vz * dt;

        if (isCourseManual && courseRef.current) {
          ps.vy -= 15.5 * dt;
          const nextY = ps.y + ps.vy * dt;
          const col = courseRef.current.sampleCourseGroundAndObstacles(
            nextX,
            nextZ,
            nextY,
            ps.vy,
            crouchHeld || ps.slideExitTimer > 0.16,
            prevX,
            prevZ
          );
          if (Math.abs(col.x - nextX) > 0.02) ps.vx *= 0.25;
          if (Math.abs(col.z - nextZ) > 0.02) ps.vz *= 0.25;
          ps.x = col.x;
          ps.y = col.y;
          ps.z = col.z;
          ps.vy = col.vy;
          ps.grounded = col.grounded;

          if (lastCourseZoneRef.current !== col.zoneLabel) {
            lastCourseZoneRef.current = col.zoneLabel;
            onCourseZoneChange?.(col.zoneLabel);
          }

          if (ps.slashTimer > 0) {
            ps.slashTimer = Math.max(0, ps.slashTimer - dt);
            effectiveClip = 'sword_slash_r';
          } else if (ps.shootTimer > 0) {
            if (!ps.grounded && ps.y > col.groundY + 0.14) {
              effectiveClip = 'jump_shoot';
            } else if (wantsSlide || col.underBeam) {
              effectiveClip = 'slide_shoot';
            } else if (moving) {
              effectiveClip = velSpeed > 5.0 ? 'sprint_shoot' : 'run_shoot';
            } else {
              effectiveClip = 'rifle_aim_fire';
            }
          } else if (!ps.grounded && ps.vy < -3.2 && ps.y > col.groundY + 0.35) {
            effectiveClip = 'long_fall';
          } else if (!ps.grounded && ps.y > col.groundY + 0.14) {
            effectiveClip = 'jump_running';
          } else if (wantsSlide) {
            effectiveClip = ps.slideEnterTimer > 0 ? 'slide_enter' : 'slide_hold';
          } else if (crouchHeld) {
            effectiveClip = moving ? 'crouch_walk' : 'crouch_idle';
          } else if (ps.slideExitTimer > 0) {
            effectiveClip = 'slide_exit';
          } else if (moving) {
            effectiveClip = velSpeed > 5.0 ? 'sprint' : velSpeed > 2.2 ? 'run' : 'walk';
          } else if (col.finished) {
            effectiveClip = 'celebrate';
          } else {
            effectiveClip = 'idle';
          }

          activeCharRoot.position.set(ps.x, ps.y, ps.z);
          activeCharRoot.rotation.y = ps.yaw;
          followTargetSmoothly('course_manual', ps.x, ps.y + 1.1, ps.z + 0.5, 0.55, 1.35, -4.4, 0.14);
        } else {
          ps.vy -= 15.2 * dt;
          const rawNextY = ps.y + ps.vy * dt;
          const col = dungeonRef.current
            ? dungeonRef.current.sampleGroundAndObstacles(
                nextX,
                nextZ,
                rawNextY,
                ps.vy,
                crouchHeld || ps.slideExitTimer > 0.16,
                st.overlays.doorOpen,
                prevX,
                prevZ
              )
            : {
                x: THREE.MathUtils.clamp(nextX, -4.45, 4.45),
                y: Math.max(0, rawNextY),
                z: THREE.MathUtils.clamp(nextZ, -14.6, 3.6),
                vy: rawNextY <= 0.001 ? 0 : ps.vy,
                groundY: 0,
                grounded: rawNextY <= 0.001,
                onStairs: false,
                onLadder: false,
                onBalcony: false,
                underTunnel: false,
                pushedDoor: false,
                fellInChasm: false,
                zoneLabel: 'Dungeon Hall'
              };

          if (Math.abs(col.x - nextX) > 0.015) ps.vx *= 0.25;
          if (Math.abs(col.z - nextZ) > 0.015) ps.vz *= 0.25;
          ps.x = col.x;
          ps.z = col.z;
          // Smooth vertical spring-damping across stair treads so climbing & descending steps is buttery-smooth
          if (col.onStairs && col.grounded) {
            ps.y = THREE.MathUtils.lerp(ps.y, col.y, 1 - Math.exp(-24 * dt));
          } else {
            ps.y = col.y;
          }
          ps.vy = col.vy;
          ps.grounded = col.grounded;

          if (col.pushedDoor && !st.overlays.doorOpen && timeRef.current - lastAutoDoorPushAt > 1.2) {
            lastAutoDoorPushAt = timeRef.current;
            onPlayInteract?.('Pushed open Room 1 heavy door.');
          }
          if (lastCourseZoneRef.current !== col.zoneLabel) {
            lastCourseZoneRef.current = col.zoneLabel;
            onCourseZoneChange?.(col.zoneLabel);
          }

          const airborneHeight = ps.y - col.groundY;
          if (col.onLadder) {
            effectiveClip = 'ladder_climb_up';
          } else if (ps.slashTimer > 0) {
            ps.slashTimer = Math.max(0, ps.slashTimer - dt);
            effectiveClip = 'sword_slash_r';
          } else if (ps.shootTimer > 0) {
            if (!ps.grounded && airborneHeight > 0.16) effectiveClip = 'jump_shoot';
            else if (wantsSlide) effectiveClip = 'slide_shoot';
            else if (moving) effectiveClip = velSpeed > 5.0 ? 'sprint_shoot' : 'run_shoot';
            else effectiveClip = 'rifle_aim_fire';
          } else if (!ps.grounded && ps.vy < -3.2 && airborneHeight > 0.36) {
            effectiveClip = 'long_fall';
          } else if (!ps.grounded && airborneHeight > 0.16) {
            effectiveClip = 'jump_running';
          } else if (wantsSlide) {
            effectiveClip = ps.slideEnterTimer > 0 ? 'slide_enter' : 'slide_hold';
          } else if (crouchHeld || col.underTunnel) {
            effectiveClip = moving ? 'crouch_walk' : 'crouch_idle';
          } else if (ps.slideExitTimer > 0) {
            effectiveClip = 'slide_exit';
          } else if (moving) {
            effectiveClip = velSpeed > 5.0 ? 'sprint' : velSpeed > 2.2 ? 'run' : 'walk';
          } else {
            effectiveClip = 'idle';
          }

          activeCharRoot.position.set(ps.x, ps.y, ps.z);
          activeCharRoot.rotation.y = ps.yaw;
          followTargetSmoothly('dungeon_play', ps.x, ps.y + 1.0, ps.z, 0, 1.45, 3.45, 0.14);
        }
      } else if (activeCharRoot) {
        activeCharRoot.position.set(0, 0, 0);
        activeCharRoot.rotation.y = 0;
        if (lastCamTrackMode !== 'studio') {
          lastCamTrackMode = 'studio';
          const h = st.spec.measurements.heightM || 1.75;
          const midY = h * 0.54;
          controls.target.set(0, midY, 0);
          camera.position.set(2.2, midY + 0.78, 3.0);
        }
      }

      // Dynamically track directional shadow frustum & stage lighting contrast across Studio, Stride (36m), 2D Run (120m) & Dungeon
      const isPlatformerEnv = st.overlays.platformerMode !== 'off';
      const isStrideEnv = st.overlays.obstacleCourseMode !== 'off';
      const isDungeonEnv =
        !isPlatformerEnv &&
        !isStrideEnv &&
        (st.overlays.playMode || st.overlays.showDungeonAroundChar || st.spec.category === 'dungeon');
      const isWorldEnv = isPlatformerEnv || isStrideEnv || isDungeonEnv;

      // Balance IBL + hemisphere GI fill + directional skylight vs indoor torch/bounce radiance
      const targetEnvInt = isDungeonEnv ? 0.34 : isPlatformerEnv ? 0.34 : isStrideEnv ? 0.34 : 0.62;
      if (Math.abs((scene.environmentIntensity ?? 1) - targetEnvInt) > 0.01) {
        scene.environmentIntensity = targetEnvInt;
      }
      if (hemiLightRef.current) {
        hemiLightRef.current.intensity = isDungeonEnv ? 0.38 : isPlatformerEnv ? 0.48 : isStrideEnv ? 0.44 : 0.68;
      }
      if (rimLightRef.current) {
        rimLightRef.current.intensity = isDungeonEnv ? 0.24 : isPlatformerEnv ? 0.45 : isStrideEnv ? 0.55 : 0.72;
      }
      if (keyLightRef.current) {
        // In Dungeon Mode, subdue outdoor sun into an atmospheric moonlight/skylight shaft (1.15) so multi-bounce GI, torches, & SSAO pop!
        keyLightRef.current.intensity = isDungeonEnv ? 1.15 : isPlatformerEnv ? 3.25 : isStrideEnv ? 3.2 : 2.65;
      }

      if (keyLightRef.current && st.overlays.shadowsEnabled !== false) {
        const kl = keyLightRef.current;
        const desiredHalf = isPlatformerEnv ? 11.0 : isStrideEnv ? 10.0 : isDungeonEnv ? 9.0 : 5.2;
        if (Math.abs(desiredHalf - lastShadowHalfExtent) > 0.2) {
          lastShadowHalfExtent = desiredHalf;
          kl.shadow.camera.left = -desiredHalf;
          kl.shadow.camera.right = desiredHalf;
          kl.shadow.camera.top = desiredHalf;
          kl.shadow.camera.bottom = -desiredHalf;
          kl.shadow.camera.updateProjectionMatrix();
        }
        // Scale normalBias proportionally to ortho frustum span so 20-22m Stride/2D Run frustums never strobe self-shadows on curved skin
        const baseNormalBias = st.overlays.shadowQuality === 'crisp' ? 0.011 : 0.015;
        kl.shadow.normalBias = baseNormalBias * Math.max(1, desiredHalf / 5.4);

        const focusX = activeCharRoot ? activeCharRoot.position.x : 0;
        const focusY = activeCharRoot ? activeCharRoot.position.y : 0;
        const focusZ = activeCharRoot ? activeCharRoot.position.z : 0;

        let lx = 4.6;
        let ly = 8.6;
        let lz = 5.2;
        if (isPlatformerEnv) {
          lx = -5.2;
          ly = 13.5;
          lz = 3.0;
        } else if (isStrideEnv) {
          lx = 5.6;
          ly = 12.8;
          lz = -4.2;
        } else if (isDungeonEnv) {
          lx = 2.6;
          ly = 12.6;
          lz = 3.4;
        }

        // Texel-snap strictly in the directional light's own orthonormal view plane (u, v), keeping depth (w) smooth!
        // Completely eliminates diagonal shadow-texel strobing when jumping, climbing ramps/stairs, or falling!
        _shFwd.set(-lx, -ly, -lz).normalize();
        _shRight.crossVectors(_shFwd, _worldUp);
        if (_shRight.lengthSq() < 1e-5) _shRight.set(1, 0, 0);
        else _shRight.normalize();
        _shUp.crossVectors(_shRight, _shFwd).normalize();

        _shFocus.set(focusX, focusY, focusZ);
        const texel = (desiredHalf * 2) / 2048;
        const su = Math.round(_shFocus.dot(_shRight) / texel) * texel;
        const sv = Math.round(_shFocus.dot(_shUp) / texel) * texel;
        const sw = _shFocus.dot(_shFwd);

        const sx = _shRight.x * su + _shUp.x * sv + _shFwd.x * sw;
        const sy = _shRight.y * su + _shUp.y * sv + _shFwd.y * sw;
        const sz = _shRight.z * su + _shUp.z * sv + _shFwd.z * sw;

        kl.target.position.set(sx, sy, sz);
        kl.target.updateMatrixWorld();
        kl.position.set(sx + lx, sy + ly, sz + lz);
      }

      // Update soft grounded foot-contact shadow under active character (supports Studio, Stride, 2D Run, & Dungeon stairs/balcony!)
      if (contactShadowRef.current) {
        const cs = contactShadowRef.current;
        const showContact =
          Boolean(activeCharRoot) &&
          st.overlays.shadowsEnabled !== false &&
          st.overlays.modelShadows !== false &&
          st.spec.category !== 'dungeon';
        if (!showContact || !activeCharRoot) {
          cs.visible = false;
        } else {
          const cx = activeCharRoot.position.x;
          const cy = activeCharRoot.position.y;
          const cz = activeCharRoot.position.z;
          let groundY: number | null = 0;
          if (isPlatformerEnv && platformerRef.current) {
            let bestY = -Infinity;
            const plats = platformerStateRef.current.platforms;
            for (let i = 0; i < plats.length; i++) {
              const p = plats[i];
              if (cx >= p.x - p.width * 0.52 && cx <= p.x + p.width * 0.52 && p.y <= cy + 0.18) {
                if (p.y > bestY) bestY = p.y;
              }
            }
            groundY = Number.isFinite(bestY) ? bestY : null;
          } else if (isStrideEnv && courseRef.current) {
            const col = courseRef.current.sampleCourseGroundAndObstacles(cx, cz, cy, 0, false, cx, cz);
            groundY = col.groundY;
          } else if (isDungeonEnv && dungeonRef.current) {
            const col = dungeonRef.current.sampleGroundAndObstacles(cx, cz, cy, 0, false, true, cx, cz);
            const overOpenChasm = cz < -4.02 && cz > -6.18 && !(cx >= 1.3 && cx <= 3.2) && !(cx <= -2.05);
            groundY = overOpenChasm ? null : col.groundY;
          } else if (isDungeonEnv) {
            groundY = cz < -3.98 && cz > -6.22 ? null : 0;
          }
          if (groundY === null) {
            cs.visible = false;
          } else {
            const airH = Math.max(0, cy - groundY);
            const fade = Math.max(0.18, 1 / (1 + airH * 0.85));
            cs.visible = airH < 4.5;
            cs.position.set(cx, groundY + 0.004, cz);
            cs.scale.setScalar(fade);
            (cs.material as THREE.MeshBasicMaterial).opacity = fade;
          }
        }
      }

      // Restore any procedural/Humanoit bones overridden on the previous frame before re-evaluating poses
      if (procOverriddenBones.size > 0) {
        for (const bone of procOverriddenBones) {
          const saved = procPreOverridePoses.get(bone);
          if (saved) {
            bone.quaternion.copy(saved.q);
            bone.position.copy(saved.p);
          }
        }
        procOverriddenBones.clear();
      }

      const applyProceduralBoneOverrides = (
        bonesMap: Record<string, THREE.Object3D> | undefined,
        rigRoot?: THREE.Object3D
      ) => {
        if (!bonesMap) return;
        const entries = Object.entries(st.boneOverrides);
        if (entries.length === 0) return;
        let appliedAny = false;
        for (const [bName, ov] of entries) {
          const bone = bonesMap[bName];
          if (!bone || !ov) continue;
          const [rx, ry, rz] = ov.rotDeg;
          const hasRot = Math.abs(rx) > 0.01 || Math.abs(ry) > 0.01 || Math.abs(rz) > 0.01;
          const hasPos = Boolean(
            ov.posOffset &&
              (Math.abs(ov.posOffset[0]) > 1e-4 ||
                Math.abs(ov.posOffset[1]) > 1e-4 ||
                Math.abs(ov.posOffset[2]) > 1e-4)
          );
          if (!hasRot && !hasPos) continue;

          if (!procOverriddenBones.has(bone)) {
            let saved = procPreOverridePoses.get(bone);
            if (!saved) {
              saved = { q: new THREE.Quaternion(), p: new THREE.Vector3() };
              procPreOverridePoses.set(bone, saved);
            }
            saved.q.copy(bone.quaternion);
            saved.p.copy(bone.position);
            procOverriddenBones.add(bone);
          }

          if (hasRot) {
            _gizmoEuler.set(
              THREE.MathUtils.degToRad(rx),
              THREE.MathUtils.degToRad(ry),
              THREE.MathUtils.degToRad(rz),
              'XYZ'
            );
            _gizmoDeltaQ.setFromEuler(_gizmoEuler);
            bone.quaternion.multiply(_gizmoDeltaQ);
          }
          if (hasPos && ov.posOffset) {
            bone.position.x += ov.posOffset[0];
            bone.position.y += ov.posOffset[1];
            bone.position.z += ov.posOffset[2];
          }
          appliedAny = true;
        }
        if (appliedAny && rigRoot) {
          rigRoot.updateMatrixWorld(true);
        }
      };

      // Evaluate Humanoid animation + IK + Face + Lip Sync + Toes
      const isPoseFrozen = Boolean(st.spec.humanoit?.enabled && st.spec.humanoit?.poseFrozen);
      if (charRef.current) {
        const customEntry = customClipsStoreRef.current.get(effectiveClip);
        if (customEntry) {
          if (!procMixerRef.current || procMixerRef.current.root !== charRef.current.root) {
            procMixerRef.current = {
              root: charRef.current.root,
              mixer: new THREE.AnimationMixer(charRef.current.root),
              activeId: null,
              action: null
            };
          }
          if (procMixerRef.current.activeId !== effectiveClip || !procMixerRef.current.action) {
            procMixerRef.current.mixer.stopAllAction();
            const act = procMixerRef.current.mixer.clipAction(customEntry.clip);
            act.setLoop(customEntry.loop ? THREE.LoopRepeat : THREE.LoopOnce, customEntry.loop ? Infinity : 1);
            act.clampWhenFinished = !customEntry.loop;
            act.play();
            procMixerRef.current.activeId = effectiveClip;
            procMixerRef.current.action = act;
          }
          if (!isPoseFrozen && (st.playing || forcePlayback) && st.scrubTimeSec === null) {
            procMixerRef.current.mixer.update(Math.min(0.08, Math.max(0, dt)) * customEntry.speed * (st.clipVariant.speed ?? 1));
          } else if (st.scrubTimeSec !== null) {
            procMixerRef.current.action.time = st.scrubTimeSec % Math.max(0.05, customEntry.clip.duration);
            procMixerRef.current.mixer.update(0);
          }
        } else if (!isPoseFrozen) {
          const baseHipY = (st.spec.style.proportions === 'chibi' ? 0.48 : 0.86) * ((st.spec.measurements.heightM || 1.75) / 1.75) + 0.06;
          evaluateHumanoidPose(charRef.current, effectiveClip, evalTime, st.clipVariant, impactRef.current, baseHipY);
        }

        // Two-Bone IK override when enabled
        if (st.ik.enabled) {
          const hScale = (st.spec.measurements.heightM || 1.75) / 1.75;
          const uLen = (st.spec.style.proportions === 'chibi' ? 0.17 : 0.29) * hScale;
          const lLen = (st.spec.style.proportions === 'chibi' ? 0.15 : 0.26) * hScale;
          const rSh = new THREE.Vector3();
          charRef.current.bones.shoulder_r.getWorldPosition(rSh);
          const solvedR = solveTwoBoneIK([rSh.x, rSh.y, rSh.z], st.ik.rightHandTarget, uLen, lLen, false);
          charRef.current.applyJointRotation('shoulder_r', solvedR.upperAngleX, 0, solvedR.upperAngleZ);
          charRef.current.applyJointRotation('elbow_r', solvedR.lowerBendX, 0, 0);

          const lSh = new THREE.Vector3();
          charRef.current.bones.shoulder_l.getWorldPosition(lSh);
          const solvedL = solveTwoBoneIK([lSh.x, lSh.y, lSh.z], st.ik.leftHandTarget, uLen, lLen, false);
          charRef.current.applyJointRotation('shoulder_l', solvedL.upperAngleX, 0, solvedL.upperAngleZ);
          charRef.current.applyJointRotation('elbow_l', solvedL.lowerBendX, 0, 0);
        }

        // Auto blink + Eye look-at + Lip sync
        const autoBlink = Math.sin(timeRef.current * 0.9) > 0.985 ? 1 : 0;
        const blink = Math.max(st.overlays.blinkAmount, autoBlink);
        let jawOpen = 0;
        let mouthWidth = 1;
        if (st.lipSyncPlaying && st.lipSyncTrack) {
          lipTimeRef.current = (lipTimeRef.current + dt) % Math.max(0.2, st.lipSyncTrack.durationSec);
          const sample = sampleLipSyncAt(st.lipSyncTrack, lipTimeRef.current);
          jawOpen = sample.jawOpen;
          mouthWidth = sample.mouthWidth;
        }
        charRef.current.applyExpression(st.spec.expression, blink, jawOpen, mouthWidth);
        charRef.current.applyEyeLookAt(new THREE.Vector3(...st.overlays.eyeTarget));
        charRef.current.applyToeFlex(st.overlays.toeLeftDeg, st.overlays.toeRightDeg);

        applyProceduralBoneOverrides(charRef.current.bones, charRef.current.root);
      }

      if (externalGlbRef.current) {
        externalGlbRef.current.setBonePoseOverrides(st.boneOverrides);
        const shouldAnimate = !isPoseFrozen && (st.playing || forcePlayback) && st.scrubTimeSec === null;
        externalGlbRef.current.updateAnimation(
          dt,
          effectiveClip,
          evalTime,
          st.clipVariant.speed ?? 1,
          shouldAnimate
        );
        const autoBlink = Math.sin(timeRef.current * 0.9) > 0.985 ? 1 : 0;
        const blink = Math.max(st.overlays.blinkAmount, autoBlink);
        let jawOpen = 0;
        if (st.lipSyncPlaying && st.lipSyncTrack) {
          lipTimeRef.current = (lipTimeRef.current + dt) % Math.max(0.2, st.lipSyncTrack.durationSec);
          jawOpen = sampleLipSyncAt(st.lipSyncTrack, lipTimeRef.current).jawOpen;
        }
        externalGlbRef.current.applyFacialExpression(st.spec.expression, blink, jawOpen);
        externalGlbRef.current.applyEyeLookAt(new THREE.Vector3(...st.overlays.eyeTarget));
        externalGlbRef.current.syncAnchorsToBones();
      }

      if (quadRef.current) {
        evaluateQuadrupedPose(quadRef.current, st.spec.activeClipId, evalTime, st.clipVariant.speed ?? 1);
        applyProceduralBoneOverrides(quadRef.current.bones, quadRef.current.root);
      }

      if (creatureRef.current) {
        const clip = st.spec.activeClipId || 'idle';
        const mode: CreatureClipMode =
          clip.includes('sword') || clip.includes('attack') || clip.includes('fire') || clip.includes('cast') || clip.includes('punch')
            ? 'attack'
            : clip === 'idle' || clip === 'idle_look' || clip === 'crouch_idle'
              ? 'idle'
              : 'move';
        creatureRef.current.update(evalTime * (st.clipVariant.speed ?? 1), mode);
        applyProceduralBoneOverrides(creatureRef.current.bones, creatureRef.current.root);
      }

      if (worldPropRef.current?.update) {
        worldPropRef.current.update(evalTime);
      }

      if (procRef.current?.update) {
        procRef.current.update(evalTime, charRef.current?.root.position ?? externalGlbRef.current?.root.position);
      }

      if (treegenRef.current) {
        treegenRef.current.update(evalTime);
      }

      if (dungeonRef.current) {
        dungeonRef.current.updateInteractives(
          timeRef.current,
          st.overlays.doorOpen,
          st.overlays.chestOpen,
          st.overlays.leverPulled
        );
      }

      // Sync X-Ray Skeleton overlay (bone hierarchy lines + clickable/highlighted joint octahedrons)
      if (skeletonGroupRef.current && skeletonGroupRef.current.visible) {
        const ud = skeletonGroupRef.current.userData as {
          boneList?: THREE.Object3D[];
          boneNames?: string[];
          parentPairs?: Array<[THREE.Object3D, THREE.Object3D]>;
          lineGeo?: THREE.BufferGeometry;
          jointMarkers?: THREE.Mesh[];
          origMats?: THREE.Material[];
          selectedMat?: THREE.Material;
          modifiedMat?: THREE.Material;
          tmpA?: THREE.Vector3;
          tmpB?: THREE.Vector3;
        };
        if (ud.boneList && ud.jointMarkers) {
          const tmpA = ud.tmpA ?? (ud.tmpA = new THREE.Vector3());
          const tmpB = ud.tmpB ?? (ud.tmpB = new THREE.Vector3());
          for (let i = 0; i < ud.boneList.length; i++) {
            const marker = ud.jointMarkers[i];
            if (marker) {
              ud.boneList[i].getWorldPosition(tmpA);
              marker.position.copy(tmpA);
              const bName = ud.boneNames?.[i] ?? (marker.userData?.boneName as string | undefined);
              const isSelected = Boolean(bName && st.selectedBoneName === bName);
              const ov = bName ? st.boneOverrides[bName] : undefined;
              const isModified = Boolean(
                ov &&
                  (Math.abs(ov.rotDeg[0]) > 0.1 ||
                    Math.abs(ov.rotDeg[1]) > 0.1 ||
                    Math.abs(ov.rotDeg[2]) > 0.1 ||
                    (ov.posOffset &&
                      (Math.abs(ov.posOffset[0]) > 1e-3 ||
                        Math.abs(ov.posOffset[1]) > 1e-3 ||
                        Math.abs(ov.posOffset[2]) > 1e-3)))
              );
              if (isSelected && ud.selectedMat) {
                marker.material = ud.selectedMat;
                marker.scale.setScalar(1.85);
              } else if (isModified && ud.modifiedMat) {
                marker.material = ud.modifiedMat;
                marker.scale.setScalar(1.35);
              } else if (ud.origMats?.[i]) {
                marker.material = ud.origMats[i];
                marker.scale.setScalar(1.0);
              }
            }
          }
          if (ud.lineGeo && ud.parentPairs && ud.parentPairs.length > 0) {
            const posAttr = ud.lineGeo.getAttribute('position') as THREE.BufferAttribute;
            const arr = posAttr.array as Float32Array;
            for (let i = 0; i < ud.parentPairs.length; i++) {
              const [parentBone, childBone] = ud.parentPairs[i];
              parentBone.getWorldPosition(tmpA);
              childBone.getWorldPosition(tmpB);
              const off = i * 6;
              arr[off] = tmpA.x;
              arr[off + 1] = tmpA.y;
              arr[off + 2] = tmpA.z;
              arr[off + 3] = tmpB.x;
              arr[off + 4] = tmpB.y;
              arr[off + 5] = tmpB.z;
            }
            posAttr.needsUpdate = true;
          }
        }
      }

      // Sync interactive 3D TransformControls gizmo to the selected rig bone
      {
        const bonesMap = getActiveBonesMap();
        const selBone =
          st.rigEditEnabled && st.selectedBoneName && bonesMap ? bonesMap[st.selectedBoneName] : undefined;
        if (selBone) {
          if (transformControls.getMode() !== st.rigGizmoMode) {
            transformControls.setMode(st.rigGizmoMode);
          }
          if (!boneGizmoDraggingRef.current) {
            selBone.getWorldPosition(boneGizmoProxy.position);
            selBone.getWorldQuaternion(boneGizmoProxy.quaternion);
            boneGizmoProxy.updateMatrixWorld(true);
          }
          if (transformControls.object !== boneGizmoProxy) {
            transformControls.attach(boneGizmoProxy);
          }
          gizmoHelper.visible = true;
        } else {
          if (transformControls.object) {
            transformControls.detach();
          }
          gizmoHelper.visible = false;
        }
      }

      // Animate stress test clones gently
      if (stressClonesRef.current.length > 0) {
        stressClonesRef.current.forEach((clone, idx) => {
          clone.position.y = Math.abs(Math.sin(evalTime * 4 + idx * 0.7)) * 0.08;
          clone.rotation.y = Math.sin(evalTime * 0.7 + idx) * 0.4;
        });
      }

      controls.autoRotate = Boolean(st.overlays.autoOrbit && !userDragging && !boneGizmoDraggingRef.current);
      controls.autoRotateSpeed =
        st.overlays.autoOrbitSpeed === 3 ? 4.4 : st.overlays.autoOrbitSpeed === 2 ? 2.4 : 1.15;

      controls.update();

      // SINGLE ORBIT VIEW OR QUAD MULTI-VIEW (Main Orbit + Front + Side + Back in one WebGL pass!)
      const viewW = container.clientWidth;
      const viewH = Math.max(1, container.clientHeight);
      const useDungeonGiPost = isDungeonEnv && !st.overlays.wireframe;
      if (st.overlays.multiView && viewW >= 320 && viewH >= 240) {
        const mainW = Math.floor(viewW * 0.66);
        const sideW = viewW - mainW;
        const paneH = Math.floor(viewH / 3);
        const focusTarget = activeCharRoot
          ? new THREE.Vector3(activeCharRoot.position.x, activeCharRoot.position.y + 0.95, activeCharRoot.position.z)
          : new THREE.Vector3(0, 0.95, 0);

        // 1. Main interactive Orbit viewport (Left 66%)
        camera.aspect = mainW / viewH;
        camera.updateProjectionMatrix();
        renderScenePane(camera, 0, 0, mainW, viewH, useDungeonGiPost, true);

        // 2. Right 34% stacked orthographic-feel reference cameras: FRONT, SIDE, BACK
        const auxCam = new THREE.PerspectiveCamera(36, sideW / Math.max(1, paneH), 0.05, 80);
        const dist = 3.1;
        const views: [number, number, number, number][] = [
          [viewH - paneH, 0, 0.12, dist],       // Top: FRONT
          [viewH - paneH * 2, dist, 0.12, 0],   // Mid: SIDE
          [0, 0, 0.12, -dist]                   // Bottom: BACK
        ];
        for (const [bottomY, ox, oy, oz] of views) {
          auxCam.position.set(focusTarget.x + ox, focusTarget.y + oy, focusTarget.z + oz);
          auxCam.lookAt(focusTarget);
          auxCam.updateProjectionMatrix();
          renderScenePane(auxCam, mainW, bottomY, sideW, paneH, useDungeonGiPost, true);
        }
        renderer.setScissorTest(false);
      } else {
        if (Math.abs(camera.aspect - viewW / viewH) > 0.002) {
          camera.aspect = viewW / viewH;
          camera.updateProjectionMatrix();
        }
        renderScenePane(camera, 0, 0, viewW, viewH, useDungeonGiPost, false);
      }

      if (now - lastMetricEmit > 250) {
        lastMetricEmit = now;
        onTimeUpdate(timeRef.current);
        const avgMs = frameTimes.reduce((a, b) => a + b, 0) / Math.max(1, frameTimes.length);
        const sorted = [...frameTimes].sort((a, b) => b - a);
        const p99Ms = sorted[Math.max(0, Math.floor(sorted.length * 0.01))] ?? avgMs;
        const activeObj = activeGroupRef.current;
        if (activeObj) {
          const boneCount = charRef.current
            ? Object.keys(charRef.current.bones).length +
              charRef.current.fingerBones.left.flat().length +
              charRef.current.fingerBones.right.flat().length
            : externalGlbRef.current
              ? Object.keys(externalGlbRef.current.bones).length
              : quadRef.current
                ? Object.keys(quadRef.current.bones).length
                : creatureRef.current
                  ? Object.keys(creatureRef.current.bones).length
                  : 0;
          const metrics = measureSceneMetrics(
            activeObj,
            st.spec,
            1000 / Math.max(1, avgMs),
            avgMs,
            1000 / Math.max(1, p99Ms),
            Math.max(1, st.overlays.stressTestCount),
            boneCount
          );
          onMetricsUpdate(metrics);
        }
      }

      const cpuWorkMs = performance.now() - frameStartMs;
      const isSwForest = isSoftwareWebGL && Boolean(treegenRef.current && treegenRef.current.mode === 'environment');
      if (cpuWorkMs > 26 || isSwForest) {
        yieldTimerId = setTimeout(() => {
          rafId = requestAnimationFrame(animate);
        }, isSwForest ? 55 : 16);
      } else {
        rafId = requestAnimationFrame(animate);
      }
    };

    rafId = requestAnimationFrame(animate);

    return () => {
      if (yieldTimerId !== null) clearTimeout(yieldTimerId);
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
      resizeObserver.disconnect();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      renderer.domElement.removeEventListener('pointerdown', onCanvasPointerDown);
      renderer.domElement.removeEventListener('pointerup', onCanvasPointerUp);
      renderer.domElement.removeEventListener('touchmove', onCanvasTouchMove);
      transformControls.removeEventListener('dragging-changed', onTransformDraggingChanged);
      transformControls.removeEventListener('objectChange', onTransformObjectChange);
      transformControls.detach();
      transformControls.dispose();
      controls.removeEventListener('start', onControlsStart);
      controls.removeEventListener('end', onControlsEnd);
      controls.dispose();
      if (dungeonGiRT) {
        dungeonGiRT.depthTexture?.dispose();
        dungeonGiRT.dispose();
      }
      dungeonGiMat.dispose();
      dungeonPostQuad.geometry.dispose();
      renderer.dispose();
    };
  }, []);

  // Rebuild 3D asset / dungeon / courses / overlays whenever spec or structural toggles change
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;

    // Mount/unmount Stride Obstacle Course independently without reloading external GLB
    if (courseRef.current) {
      scene.remove(courseRef.current.group);
      courseRef.current = null;
    }
    if (overlays.obstacleCourseMode !== 'off') {
      const builtCourse = buildStrideObstacleCourse(spec.style);
      courseRef.current = builtCourse;
      scene.add(builtCourse.group);
      if (prevCourseModeRef.current !== overlays.obstacleCourseMode) {
        lastCourseZoneRef.current = '';
        if (overlays.obstacleCourseMode === 'auto_run') {
          autoRunTimeRef.current = 0;
          if (cameraRef.current && controlsRef.current) {
            cameraRef.current.position.set(3.35, 2.25, -2.95);
            controlsRef.current.target.set(0, 1.05, 1.15);
            controlsRef.current.update();
          }
        } else if (overlays.obstacleCourseMode === 'manual') {
          playStateRef.current.x = 0;
          playStateRef.current.y = 0;
          playStateRef.current.z = 0.4;
          playStateRef.current.yaw = 0;
          playStateRef.current.vy = 0;
          playStateRef.current.grounded = true;
          playStateRef.current.crouching = false;
          playStateRef.current.slashTimer = 0;
          if (cameraRef.current && controlsRef.current) {
            cameraRef.current.position.set(0.55, 2.45, -4.0);
            controlsRef.current.target.set(0, 1.1, 2.2);
            controlsRef.current.update();
          }
        }
      }
    }
    prevCourseModeRef.current = overlays.obstacleCourseMode;

    // Mount/unmount 5-Room Dungeon World independently so it works with bundled Tripo3D GLBs too!
    if (dungeonRef.current) {
      scene.remove(dungeonRef.current.group);
      dungeonRef.current = null;
    }

    const showDungeon =
      overlays.obstacleCourseMode === 'off' &&
      overlays.platformerMode === 'off' &&
      (spec.category === 'dungeon' || overlays.playMode || overlays.showDungeonAroundChar);

    if (showDungeon) {
      const themeSpec = PHASE1_THEMES[spec.dungeonTheme] ?? PHASE1_THEMES.true_to_life;
      scene.background = new THREE.Color(themeSpec.fogHex);
      scene.fog = new THREE.FogExp2(themeSpec.fogHex, themeSpec.fogDensity);
      const builtDungeon = buildFiveRoomDungeon(spec.dungeonTheme, spec.goreLevel, spec.style);
      dungeonRef.current = builtDungeon;
      scene.add(builtDungeon.group);
    }

    // Mount/unmount 2.5D Side-Scroller Platformer Level independently without reloading external GLB
    if (platformerRef.current) {
      scene.remove(platformerRef.current.group);
      platformerRef.current = null;
    }
    if (overlays.platformerMode !== 'off') {
      const builtPlatformer = buildSideScrollerLevel(spec.style);
      platformerRef.current = builtPlatformer;
      platformerStateRef.current = builtPlatformer.createInitialState();
      builtPlatformer.syncVisuals(platformerStateRef.current);
      scene.add(builtPlatformer.group);
      scene.background = new THREE.Color('#6ec5f5');
      scene.fog = new THREE.FogExp2('#a8dcf8', 0.0065);
    } else {
      if (lastPlatformerHudKeyRef.current !== '') {
        lastPlatformerHudKeyRef.current = '';
        onPlatformerHudChange?.(null);
      }
      if (!showDungeon) {
        const bgHex = spec.style.look === 'manga' ? '#e4e4e7' : spec.style.look === 'soft' ? '#1e2436' : '#0c1222';
        scene.background = new THREE.Color(bgHex);
        scene.fog = new THREE.FogExp2(bgHex, 0.012);
      }
    }

    // Hide default studio floor disc & grid whenever a 3D world/course/platformer is active (zero floor z-fighting!)
    const hasEnvironmentWorld =
      overlays.platformerMode !== 'off' || overlays.obstacleCourseMode !== 'off' || showDungeon;
    studioStageRefs.current.forEach((o) => {
      o.visible = !hasEnvironmentWorld;
    });

    const syncSceneShadowsNow = (ov: ViewportOverlayState) => {
      const renderer = rendererRef.current;
      const kl = keyLightRef.current;
      const masterOn = ov.shadowsEnabled !== false;
      const modelOn = masterOn && ov.modelShadows !== false;
      const envOn = masterOn && ov.envShadows !== false;

      if (renderer) {
        renderer.shadowMap.enabled = masterOn && (modelOn || envOn);
        const wantType = ov.shadowQuality === 'crisp' ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
        if (renderer.shadowMap.type !== wantType) {
          renderer.shadowMap.type = wantType;
        }
        renderer.shadowMap.needsUpdate = true;
      }
      if (kl) {
        kl.castShadow = masterOn && (modelOn || envOn);
        kl.shadow.radius = ov.shadowQuality === 'crisp' ? 1.0 : 2.2;
        kl.shadow.bias = ov.shadowQuality === 'crisp' ? -0.00018 : -0.00024;
        kl.shadow.normalBias = ov.shadowQuality === 'crisp' ? 0.009 : 0.013;
      }
      const syncModelTree = (rootObj: THREE.Object3D | null | undefined) => {
        if (!rootObj) return;
        rootObj.traverse((obj) => {
          const mesh = obj as THREE.Mesh;
          if (!mesh.isMesh || mesh.userData?.isOutline) return;
          if (mesh.userData._origCastShadow === undefined) mesh.userData._origCastShadow = mesh.castShadow;
          if (mesh.userData._origReceiveShadow === undefined) mesh.userData._origReceiveShadow = mesh.receiveShadow;
          const isGroundMesh =
            mesh.name === 'EnvironmentTerrain' || mesh.name === 'Ground' || mesh.name === 'Soil';
          mesh.castShadow = isGroundMesh ? false : modelOn && mesh.userData._origCastShadow !== false;
          mesh.receiveShadow = isGroundMesh
            ? masterOn && (envOn || modelOn)
            : modelOn && mesh.userData._origReceiveShadow !== false;
        });
      };
      const syncEnvTree = (rootObj: THREE.Object3D | null | undefined) => {
        if (!rootObj) return;
        rootObj.traverse((obj) => {
          const light = obj as THREE.PointLight;
          if (light.isPointLight && light.userData?.dungeonShadowLight) {
            const isSw = renderer?.domElement.dataset.swWebgl === '1';
            light.castShadow = !isSw && masterOn && (modelOn || envOn);
            return;
          }
          const mesh = obj as THREE.Mesh;
          if (!mesh.isMesh || mesh.userData?.isOutline) return;
          if (mesh.userData._origCastShadow === undefined) mesh.userData._origCastShadow = mesh.castShadow;
          if (mesh.userData._origReceiveShadow === undefined) mesh.userData._origReceiveShadow = mesh.receiveShadow;
          const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
          const isTransparent = Array.isArray(mat)
            ? mat.some((m) => (m as THREE.MeshStandardMaterial)?.transparent)
            : Boolean((mat as THREE.MeshStandardMaterial)?.transparent);
          mesh.castShadow = envOn && mesh.userData._origCastShadow !== false && !isTransparent;
          mesh.receiveShadow = masterOn && (envOn || modelOn) && (mesh.userData._origReceiveShadow !== false || !isTransparent);
        });
      };
      if (spec.category !== 'dungeon') {
        syncModelTree(activeGroupRef.current);
      }
      stressClonesRef.current.forEach((c) => syncModelTree(c));
      syncEnvTree(courseRef.current?.group);
      syncEnvTree(platformerRef.current?.group);
      syncEnvTree(dungeonRef.current?.group);
      studioStageRefs.current.forEach((o) => {
        const m = o as THREE.Mesh;
        if (m.isMesh) m.receiveShadow = masterOn && (envOn || modelOn);
      });
    };

    // Fast path: if the same external GLB is already loaded, rebuild gear/Humanoit, wireframe, AND sync newly mounted Stride/2D/Dungeon shadows!
    if (
      spec.externalGlbUrl &&
      spec.category !== 'dungeon' &&
      externalGlbRef.current &&
      externalGlbRef.current.url === spec.externalGlbUrl &&
      activeGroupRef.current
    ) {
      externalGlbRef.current.rebuildGear(spec);
      externalGlbRef.current.setWireframe(overlays.wireframe);
      if (skeletonGroupRef.current) skeletonGroupRef.current.visible = overlays.skeleton || Boolean(rigEditEnabled);
      syncSceneShadowsNow(overlays);
      return;
    }

    // Clear previous active objects
    if (activeGroupRef.current) scene.remove(activeGroupRef.current);
    if (treegenRef.current) {
      treegenRef.current.dispose();
      treegenRef.current = null;
    }
    if (skeletonGroupRef.current) {
      scene.remove(skeletonGroupRef.current);
      skeletonGroupRef.current = null;
    }
    if (limitsGroupRef.current) {
      scene.remove(limitsGroupRef.current);
      limitsGroupRef.current = null;
    }
    stressClonesRef.current.forEach((c) => scene.remove(c));
    stressClonesRef.current = [];
    charRef.current = null;
    quadRef.current = null;
    creatureRef.current = null;
    worldPropRef.current = null;
    procRef.current = null;

    let cancelled = false;
    externalGlbRef.current = null;

    const holder = new THREE.Group();
    const creatureKind = CREATURE_CATEGORY_MAP[spec.category];
    const worldPropKind = WORLD_PROP_CATEGORY_MAP[spec.category];

    const buildSkeletonOverlay = (bonesRecord: Record<string, THREE.Object3D>, visible: boolean) => {
      if (skeletonGroupRef.current) {
        scene.remove(skeletonGroupRef.current);
        skeletonGroupRef.current = null;
      }
      const boneEntries = Object.entries(bonesRecord);
      const boneNames = boneEntries.map(([k]) => k);
      const boneList = boneEntries.map(([, b]) => b);
      onBonesListChangeRef.current?.(boneNames);
      if (boneList.length === 0) return;

      const boneSet = new Set<THREE.Object3D>(boneList);
      const parentPairs: Array<[THREE.Object3D, THREE.Object3D]> = [];
      for (const b of boneList) {
        let p = b.parent;
        while (p && !boneSet.has(p)) {
          p = p.parent;
        }
        if (p && p !== b) {
          parentPairs.push([p, b]);
        }
      }

      const skelGroup = new THREE.Group();
      skelGroup.name = 'xray_skeleton_overlay';
      skelGroup.visible = visible || Boolean(stateRef.current.rigEditEnabled);

      // Color-coded X-ray bone hierarchy lines (cyan body/limbs, amber hands/fingers, emerald feet/hips)
      const linePositions = new Float32Array(parentPairs.length * 6);
      const lineColors = new Float32Array(parentPairs.length * 6);
      const colCyan = new THREE.Color('#38bdf8');
      const colAmber = new THREE.Color('#fbbf24');
      const colEmerald = new THREE.Color('#34d399');
      const tmpA = new THREE.Vector3();
      const tmpB = new THREE.Vector3();

      for (let i = 0; i < parentPairs.length; i++) {
        const [pBone, cBone] = parentPairs[i];
        pBone.getWorldPosition(tmpA);
        cBone.getWorldPosition(tmpB);
        const off = i * 6;
        linePositions[off] = tmpA.x;
        linePositions[off + 1] = tmpA.y;
        linePositions[off + 2] = tmpA.z;
        linePositions[off + 3] = tmpB.x;
        linePositions[off + 4] = tmpB.y;
        linePositions[off + 5] = tmpB.z;

        const n = cBone.name.toLowerCase();
        const col =
          /thumb|index|middle|ring|pinky|hand/.test(n)
            ? colAmber
            : /foot|toe|hips|pelvis/.test(n)
              ? colEmerald
              : colCyan;
        lineColors[off] = col.r;
        lineColors[off + 1] = col.g;
        lineColors[off + 2] = col.b;
        lineColors[off + 3] = col.r;
        lineColors[off + 4] = col.g;
        lineColors[off + 5] = col.b;
      }

      let lineGeo: THREE.BufferGeometry | undefined;
      if (parentPairs.length > 0) {
        lineGeo = new THREE.BufferGeometry();
        lineGeo.setAttribute('position', new THREE.BufferAttribute(linePositions, 3));
        lineGeo.setAttribute('color', new THREE.BufferAttribute(lineColors, 3));
        const lineMat = new THREE.LineBasicMaterial({
          vertexColors: true,
          depthTest: false,
          depthWrite: false,
          transparent: true,
          opacity: 0.94
        });
        const lines = new THREE.LineSegments(lineGeo, lineMat);
        lines.frustumCulled = false;
        lines.renderOrder = 998;
        skelGroup.add(lines);
      }

      const majorJointGeo = new THREE.OctahedronGeometry(0.022, 0);
      const fingerJointGeo = new THREE.OctahedronGeometry(0.0085, 0);
      const majorMat = new THREE.MeshBasicMaterial({ color: '#38bdf8', depthTest: false, depthWrite: false });
      const fingerMat = new THREE.MeshBasicMaterial({ color: '#fbbf24', depthTest: false, depthWrite: false });
      const rootMat = new THREE.MeshBasicMaterial({ color: '#34d399', depthTest: false, depthWrite: false });
      const selectedMat = new THREE.MeshBasicMaterial({ color: '#facc15', depthTest: false, depthWrite: false });
      const modifiedMat = new THREE.MeshBasicMaterial({ color: '#f472b6', depthTest: false, depthWrite: false });

      const jointMarkers: THREE.Mesh[] = [];
      const origMats: THREE.Material[] = [];
      for (let i = 0; i < boneList.length; i++) {
        const b = boneList[i];
        const bKey = boneNames[i];
        const n = b.name.toLowerCase();
        const isFinger = /thumb|index|middle|ring|pinky/.test(n);
        const isRootOrFoot = /hips|pelvis|foot|toe/.test(n);
        const baseMat = isFinger ? fingerMat : isRootOrFoot ? rootMat : majorMat;
        const m = new THREE.Mesh(isFinger ? fingerJointGeo : majorJointGeo, baseMat);
        b.getWorldPosition(tmpA);
        m.position.copy(tmpA);
        m.frustumCulled = false;
        m.renderOrder = 999;
        m.userData.boneName = bKey;
        skelGroup.add(m);
        jointMarkers.push(m);
        origMats.push(baseMat);
      }

      skelGroup.userData = {
        boneList,
        boneNames,
        parentPairs,
        lineGeo,
        jointMarkers,
        origMats,
        selectedMat,
        modifiedMat,
        tmpA: new THREE.Vector3(),
        tmpB: new THREE.Vector3()
      };
      scene.add(skelGroup);
      skeletonGroupRef.current = skelGroup;
    };

    const applyShadowSettings = (ov: ViewportOverlayState) => {
      syncSceneShadowsNow(ov);
    };

    const isCharacterStageActive =
      overlays.playMode || overlays.obstacleCourseMode !== 'off' || overlays.platformerMode !== 'off';
    const isTreeGenAsset =
      !isCharacterStageActive &&
      !spec.externalGlbUrl &&
      (spec.engine === 'treegen' || spec.category === 'treegen_environment');

    if (spec.externalGlbUrl && spec.category !== 'dungeon') {
      if (wasLargeSceneRef.current && cameraRef.current && controlsRef.current && !hasEnvironmentWorld) {
        wasLargeSceneRef.current = false;
        cameraRef.current.position.set(0, 1.48, 3.1);
        controlsRef.current.target.set(0, 0.92, 0);
        controlsRef.current.update();
      }
      scene.add(holder);
      activeGroupRef.current = holder;
      void loadAndFitExternalGlb(spec.externalGlbUrl, spec)
        .then((loaded) => {
          if (cancelled) return;
          for (const [cid, cEntry] of customClipsStoreRef.current.entries()) {
            loaded.registerCustomClip(cid, cEntry.clip, { loop: cEntry.loop, speed: cEntry.speed });
          }
          loaded.setWireframe(stateRef.current.overlays.wireframe);
          externalGlbRef.current = loaded;
          holder.add(loaded.root);
          loaded.root.updateMatrixWorld(true);
          buildSkeletonOverlay(loaded.bones, stateRef.current.overlays.skeleton);
          applyShadowSettings(stateRef.current.overlays);
        })
        .catch((err) => {
          console.error('Failed to load external GLB:', err);
          if (!cancelled) {
            onLoadError?.(`Failed to load GLB (${(err as Error).message})`);
          }
        });
    } else if (isTreeGenAsset) {
      const fallbackTreeGen = {
        mode:
          spec.category === 'treegen_environment'
            ? ('environment' as const)
            : spec.category === 'stone'
              ? ('rock' as const)
              : spec.category === 'grass_field'
                ? ('grass' as const)
                : ('tree' as const),
        preset: spec.category === 'stone' ? 'Granite Boulder' : 'English Oak',
        seed: spec.seed || 334,
        heightM: spec.category === 'stone' ? 1.8 : 8.5,
        habit: 'natural' as const,
        qualityProfile: 'game' as const,
        shaderStyle: 'realism' as const,
        ageYears: 0,
        windStrength: 0.45,
        leafColor: '',
        tipColor: '',
        barkColor: '',
        rockVariant: 'natural' as const,
        rockWidth: 1.8,
        rockDepth: 1.6,
        roundness: 0.48,
        fractures: 0.35,
        lichen: 0.22,
        crystalSize: 1.05,
        clarity: 0.72,
        grassPreset: 'meadow' as const,
        grassSoil: 'loam' as const,
        grassSize: 5,
        grassDensity: 124,
        biomeId: 'european_oak_grove' as const,
        treeCount: 28,
        relief: 0.36,
        trail: true,
        scatterRocks: true,
        collisionMode: 'trunk' as const
      };
      const tg = buildTreeGenStudioAsset(spec.treegen ?? fallbackTreeGen, spec.style);
      tg.setWireframe(overlays.wireframe);
      treegenRef.current = tg;
      holder.add(tg.root);
      onBonesListChangeRef.current?.([]);

      // Hide studio ring disc for wide environment terrain & grass tiles so ground never z-fights
      if (tg.mode === 'environment' || tg.mode === 'grass') {
        studioStageRefs.current.forEach((o) => {
          o.visible = false;
        });
      }

      // Auto-frame camera nicely to fit tall TreeGen trees or multi-species forest biomes
      const tgBox = new THREE.Box3().setFromObject(tg.root);
      const tgSize = new THREE.Vector3();
      const tgCenter = new THREE.Vector3();
      tgBox.getSize(tgSize);
      tgBox.getCenter(tgCenter);
      if (cameraRef.current && controlsRef.current && Number.isFinite(tgSize.y) && tgSize.length() > 0.2) {
        const span = Math.max(tgSize.x * 0.72, tgSize.y, tgSize.z * 0.72);
        if (span > 2.8) {
          wasLargeSceneRef.current = true;
          const dist = Math.min(48, Math.max(3.6, span * 1.32));
          cameraRef.current.position.set(dist * 0.56, Math.max(1.8, tgCenter.y + span * 0.36), dist * 0.88);
          controlsRef.current.target.set(0, Math.max(0.6, tgCenter.y * 0.82), 0);
          controlsRef.current.update();
        } else if (wasLargeSceneRef.current) {
          wasLargeSceneRef.current = false;
          cameraRef.current.position.set(0, 1.65, 3.6);
          controlsRef.current.target.set(0, Math.max(0.55, tgCenter.y), 0);
          controlsRef.current.update();
        }
      }
    } else if (spec.category === 'character_humanoid' || isCharacterStageActive) {
      if (wasLargeSceneRef.current && cameraRef.current && controlsRef.current && !hasEnvironmentWorld) {
        wasLargeSceneRef.current = false;
        cameraRef.current.position.set(0, 1.48, 3.1);
        controlsRef.current.target.set(0, 0.92, 0);
        controlsRef.current.update();
      }
      const char = buildHumanoidCharacter(spec);
      const hSpec = resolveAssetHumanoitSpec(spec);
      if (hSpec.enabled) {
        const hs = (spec.measurements.heightM || 1.75) / 1.75;
        if (hSpec.hair.style !== 'none' && char.bones.head && spec.gear?.head !== 'helm') {
          const hairGrp = buildHumanoitHairGroom(hSpec.hair, spec.style, {
            headRadius: 0.112 * hs,
            crownOffsetY: 0.105 * hs
          });
          char.bones.head.add(hairGrp);
        }
        const procAnchors = {
          head: char.bones.head ?? char.root,
          chest: char.bones.chest ?? char.root,
          back: char.bones.chest ?? char.root,
          hips: char.bones.pelvis ?? char.root,
          shoulderL: char.bones.shoulder_l ?? char.root,
          shoulderR: char.bones.shoulder_r ?? char.root,
          wristL: char.bones.wrist_l ?? char.root,
          wristR: char.bones.wrist_r ?? char.root,
          handL: char.bones.wrist_l ?? char.root,
          handR: char.bones.wrist_r ?? char.root,
          thighL: char.bones.thigh_l ?? char.root,
          thighR: char.bones.thigh_r ?? char.root,
          kneeL: char.bones.knee_l ?? char.root,
          kneeR: char.bones.knee_r ?? char.root,
          ankleL: char.bones.ankle_l ?? char.root,
          ankleR: char.bones.ankle_r ?? char.root
        };
        attachHumanoitGarments(procAnchors, hSpec.garment, spec.style, spec.measurements, false);
        if (hSpec.irisColor) {
          for (const eyeObj of [char.faceParts.eyeL, char.faceParts.eyeR]) {
            eyeObj?.traverse((n) => {
              if (n instanceof THREE.Mesh && n.material && 'color' in n.material && n.scale.x < 0.9) {
                (n.material as THREE.MeshStandardMaterial).color.set(hSpec.irisColor);
              }
            });
          }
        }
      }
      char.setWireframe(overlays.wireframe);
      char.setWeightView(overlays.weights);
      charRef.current = char;
      holder.add(char.root);
    } else if (spec.category === 'character_quadruped') {
      const quad = buildQuadrupedWolf(spec);
      quad.setWireframe(overlays.wireframe);
      quad.setWeightView(overlays.weights);
      quadRef.current = quad;
      holder.add(quad.root);
    } else if (creatureKind) {
      const creature = buildUniversalCreature(creatureKind, spec.style);
      creature.setWireframe(overlays.wireframe);
      creatureRef.current = creature;
      holder.add(creature.root);
    } else if (worldPropKind) {
      const prop = buildUniversalWorldProp(worldPropKind, spec.seed, spec.style);
      prop.setWireframe(overlays.wireframe);
      worldPropRef.current = prop;
      holder.add(prop.root);
    } else if (spec.category === 'dungeon') {
      if (dungeonRef.current) {
        activeGroupRef.current = dungeonRef.current.group;
      }
    } else {
      const proc = buildProceduralAsset(spec.category, spec.seed, spec.style);
      proc.setWireframe(overlays.wireframe);
      procRef.current = proc;
      holder.add(proc.root);
    }

    if (spec.category !== 'dungeon' && !spec.externalGlbUrl) {
      scene.add(holder);
      activeGroupRef.current = holder;
    }

    // Skeleton joint & bone-line overlay markers for procedural rigs (external GLBs build inside .then above)
    const bones = charRef.current?.bones ?? quadRef.current?.bones ?? creatureRef.current?.bones;
    if (bones) {
      holder.updateMatrixWorld(true);
      buildSkeletonOverlay(bones, overlays.skeleton);

      const limGroup = new THREE.Group();
      limGroup.visible = overlays.jointLimits;
      if (overlays.jointLimits) {
        for (const bName of ['knee_l', 'knee_r', 'elbow_l', 'elbow_r']) {
          const boneObj = bones[bName];
          if (!boneObj) continue;
          const arc = new THREE.Mesh(
            new THREE.RingGeometry(0.08, 0.11, 16, 1, 0, Math.PI * 0.78),
            new THREE.MeshBasicMaterial({ color: '#10b981', side: THREE.DoubleSide, transparent: true, opacity: 0.7 })
          );
          arc.rotation.y = Math.PI / 2;
          boneObj.add(arc);
        }
      }
      scene.add(limGroup);
      limitsGroupRef.current = limGroup;
    }

    if (overlays.stressTestCount > 1 && spec.category !== 'dungeon' && activeGroupRef.current && !spec.externalGlbUrl) {
      const count = Math.min(50, overlays.stressTestCount);
      for (let i = 1; i < count; i++) {
        const clone = activeGroupRef.current.clone();
        const cols = Math.ceil(Math.sqrt(count));
        const row = Math.floor(i / cols);
        const col = i % cols;
        clone.position.set((col - cols / 2) * 1.45, 0, -1.6 - row * 1.45);
        scene.add(clone);
        stressClonesRef.current.push(clone);
      }
    }

    applyShadowSettings(overlays);

    return () => {
      cancelled = true;
    };
  }, [
    spec.id,
    spec.category,
    spec.engine,
    spec.externalGlbUrl,
    spec.seed,
    spec.style,
    spec.measurements,
    spec.triangleTarget,
    spec.gear,
    spec.treegen,
    spec.humanoit,
    spec.dungeonTheme,
    spec.goreLevel,
    spec.handPoseLeft,
    spec.handPoseRight,
    overlays.playMode,
    overlays.obstacleCourseMode,
    overlays.platformerMode,
    overlays.showDungeonAroundChar,
    overlays.stressTestCount,
    overlays.wireframe,
    overlays.weights,
    overlays.skeleton,
    overlays.jointLimits
  ]);

  // Fast shadow toggle synchronization (updates model & environment shadows in <1ms without rebuilding scene)
  useEffect(() => {
    const renderer = rendererRef.current;
    const kl = keyLightRef.current;
    const masterOn = overlays.shadowsEnabled !== false;
    const modelOn = masterOn && overlays.modelShadows !== false;
    const envOn = masterOn && overlays.envShadows !== false;

    if (renderer) {
      renderer.shadowMap.enabled = masterOn && (modelOn || envOn);
      const wantType = overlays.shadowQuality === 'crisp' ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
      if (renderer.shadowMap.type !== wantType) {
        renderer.shadowMap.type = wantType;
        renderer.shadowMap.needsUpdate = true;
      }
    }
    if (kl) {
      kl.castShadow = masterOn && (modelOn || envOn);
      kl.shadow.radius = overlays.shadowQuality === 'crisp' ? 1.0 : 2.2;
      kl.shadow.bias = overlays.shadowQuality === 'crisp' ? -0.00018 : -0.00024;
      kl.shadow.normalBias = overlays.shadowQuality === 'crisp' ? 0.009 : 0.013;
    }

    const syncModel = (root: THREE.Object3D | null | undefined) => {
      if (!root) return;
      root.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (!mesh.isMesh || mesh.userData?.isOutline) return;
        if (mesh.userData._origCastShadow === undefined) mesh.userData._origCastShadow = mesh.castShadow;
        if (mesh.userData._origReceiveShadow === undefined) mesh.userData._origReceiveShadow = mesh.receiveShadow;
        const isGroundMesh =
          mesh.name === 'EnvironmentTerrain' || mesh.name === 'Ground' || mesh.name === 'Soil';
        mesh.castShadow = isGroundMesh ? false : modelOn && mesh.userData._origCastShadow !== false;
        mesh.receiveShadow = isGroundMesh
          ? masterOn && (envOn || modelOn)
          : modelOn && mesh.userData._origReceiveShadow !== false;
      });
    };
    const syncEnv = (root: THREE.Object3D | null | undefined) => {
      if (!root) return;
      root.traverse((obj) => {
        const light = obj as THREE.PointLight;
        if (light.isPointLight && light.userData?.dungeonShadowLight) {
          const isSw = renderer?.domElement.dataset.swWebgl === '1';
          light.castShadow = !isSw && masterOn && (modelOn || envOn);
          return;
        }
        const mesh = obj as THREE.Mesh;
        if (!mesh.isMesh || mesh.userData?.isOutline) return;
        if (mesh.userData._origCastShadow === undefined) mesh.userData._origCastShadow = mesh.castShadow;
        if (mesh.userData._origReceiveShadow === undefined) mesh.userData._origReceiveShadow = mesh.receiveShadow;
        const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
        const isTransparent = Array.isArray(mat)
          ? mat.some((m) => (m as THREE.MeshStandardMaterial)?.transparent)
          : Boolean((mat as THREE.MeshStandardMaterial)?.transparent);
        mesh.castShadow = envOn && mesh.userData._origCastShadow !== false && !isTransparent;
        mesh.receiveShadow = masterOn && (envOn || modelOn) && (mesh.userData._origReceiveShadow !== false || !isTransparent);
      });
    };

    if (spec.category !== 'dungeon') {
      syncModel(activeGroupRef.current);
    }
    stressClonesRef.current.forEach((c) => syncModel(c));
    syncEnv(courseRef.current?.group);
    syncEnv(platformerRef.current?.group);
    syncEnv(dungeonRef.current?.group);
    studioStageRefs.current.forEach((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) m.receiveShadow = masterOn && (envOn || modelOn);
    });
  }, [
    overlays.shadowsEnabled,
    overlays.modelShadows,
    overlays.envShadows,
    overlays.shadowQuality,
    overlays.obstacleCourseMode,
    overlays.platformerMode,
    overlays.playMode,
    overlays.showDungeonAroundChar,
    spec.category,
    spec.engine,
    spec.dungeonTheme,
    spec.gear,
    spec.humanoit,
    spec.treegen
  ]);

  useEffect(() => {
    if (skeletonGroupRef.current) {
      skeletonGroupRef.current.visible = Boolean(overlays.skeleton || rigEditEnabled);
    }
  }, [overlays.skeleton, rigEditEnabled]);

  return (
    <div
      style={{
        position: 'relative',
        width: '100%',
        height: '100%',
        touchAction: 'none',
        userSelect: 'none',
        WebkitUserSelect: 'none'
      }}
    >
      <div
        ref={containerRef}
        style={{
          width: '100%',
          height: '100%',
          touchAction: 'none',
          userSelect: 'none',
          WebkitUserSelect: 'none'
        }}
      />
      {overlays.multiView && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            pointerEvents: 'none',
            zIndex: 8
          }}
        >
          <div style={{ position: 'absolute', left: '66%', top: 0, bottom: 0, width: 1, background: 'rgba(56,189,248,0.45)' }} />
          <div style={{ position: 'absolute', left: '66%', right: 0, top: '33.33%', height: 1, background: 'rgba(56,189,248,0.35)' }} />
          <div style={{ position: 'absolute', left: '66%', right: 0, top: '66.66%', height: 1, background: 'rgba(56,189,248,0.35)' }} />
          <span className="ms-mv-label" style={{ left: 10, bottom: 44 }}>ORBIT</span>
          <span className="ms-mv-label" style={{ left: 'calc(66% + 8px)', top: 8 }}>FRONT</span>
          <span className="ms-mv-label" style={{ left: 'calc(66% + 8px)', top: 'calc(33.33% + 8px)' }}>SIDE</span>
          <span className="ms-mv-label" style={{ left: 'calc(66% + 8px)', top: 'calc(66.66% + 8px)' }}>BACK</span>
        </div>
      )}
    </div>
  );
});
