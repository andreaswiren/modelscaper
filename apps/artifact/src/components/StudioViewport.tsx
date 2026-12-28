import React, { useEffect, useImperativeHandle, useRef, forwardRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { AssetSpec, ClipVariant, PerformanceMetrics } from '@modelscaper/schema';
import {
  buildFiveRoomDungeon,
  buildHumanoidCharacter,
  buildProceduralAsset,
  buildQuadrupedWolf,
  buildSideScrollerLevel,
  buildStrideObstacleCourse,
  buildUniversalCreature,
  buildUniversalWorldProp,
  createSideScrollerState,
  loadAndFitExternalGlb,
  measureSceneMetrics,
  PHASE1_THEMES,
  resetSideScrollerState,
  solveTwoBoneIK,
  stepSideScrollerPhysics,
  type CreatureClipMode,
  type CreatureRigHandle,
  type DungeonInteractiveRefs,
  type ExternalGlbCharacterHandle,
  type ObstacleCourseHandle,
  type ProceduralAssetHandle,
  type QuadrupedRigHandle,
  type RiggedCharacterHandle,
  type SideScrollerLevelHandle,
  type SideScrollerPlayerState,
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
  captureThumbnail: (width?: number, height?: number) => string;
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
  const studioStageRefs = useRef<THREE.Object3D[]>([]);

  const activeGroupRef = useRef<THREE.Group | null>(null);
  const charRef = useRef<RiggedCharacterHandle | null>(null);
  const externalGlbRef = useRef<ExternalGlbCharacterHandle | null>(null);
  const quadRef = useRef<QuadrupedRigHandle | null>(null);
  const creatureRef = useRef<CreatureRigHandle | null>(null);
  const worldPropRef = useRef<WorldPropHandle | null>(null);
  const procRef = useRef<ProceduralAssetHandle | null>(null);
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

  const stateRef = useRef({
    spec,
    clipVariant,
    overlays,
    ik,
    playing,
    scrubTimeSec,
    lipSyncTrack,
    lipSyncPlaying
  });
  stateRef.current = { spec, clipVariant, overlays, ik, playing, scrubTimeSec, lipSyncTrack, lipSyncPlaying };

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
    yaw: Math.PI,
    vy: 0,
    grounded: true,
    crouching: false,
    wasSliding: false,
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
    captureThumbnail(width = 360, height = 240) {
      const renderer = rendererRef.current;
      const scene = sceneRef.current;
      const camera = cameraRef.current;
      if (!renderer || !scene || !camera) return '';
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
      if (action === 'jump' && (ps.grounded || ps.y <= 0.02)) {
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
        ps.yaw = isCourseManual ? 0 : Math.PI;
        ps.vy = 0;
        ps.grounded = true;
        ps.crouching = false;
        ps.wasSliding = false;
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
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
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

    // Studio 3-point lighting with crisp 2048px soft shadows and zero shadow acne
    const hemi = new THREE.HemisphereLight('#e8f1ff', '#1e293b', 0.95);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight('#fff5e6', 2.2);
    keyLight.position.set(5.5, 9.5, 6.2);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(2048, 2048);
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.035;
    keyLight.shadow.camera.near = 0.5;
    keyLight.shadow.camera.far = 48;
    keyLight.shadow.camera.left = -16;
    keyLight.shadow.camera.right = 16;
    keyLight.shadow.camera.top = 16;
    keyLight.shadow.camera.bottom = -16;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight('#38bdf8', 0.85);
    rimLight.position.set(-5.0, 4.2, -5.5);
    scene.add(rimLight);

    // Ground grid & subtle studio stage disk (offset slightly below Y=0 so grounded meshes never z-fight)
    const grid = new THREE.GridHelper(24, 24, '#334155', '#1e293b');
    grid.position.y = -0.004;
    scene.add(grid);

    const stageMat = new THREE.MeshStandardMaterial({ color: '#11192e', roughness: 0.88, metalness: 0.12 });
    const stage = new THREE.Mesh(new THREE.CircleGeometry(14, 64), stageMat);
    stage.rotation.x = -Math.PI / 2;
    stage.position.y = -0.008;
    stage.receiveShadow = true;
    scene.add(stage);
    studioStageRefs.current = [grid, stage];

    const onResize = () => {
      if (!container) return;
      const w = container.clientWidth;
      const h = Math.max(1, container.clientHeight);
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
      if (k === ' ' && (playStateRef.current.grounded || playStateRef.current.y <= 0.02)) {
        playStateRef.current.vy = ov.obstacleCourseMode === 'manual' ? 6.5 : 5.6;
        playStateRef.current.grounded = false;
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
      if (k === 'r' && ov.obstacleCourseMode === 'manual') {
        playStateRef.current.x = 0;
        playStateRef.current.y = 0;
        playStateRef.current.z = 0.4;
        playStateRef.current.yaw = 0;
        playStateRef.current.vy = 0;
        playStateRef.current.grounded = true;
        playStateRef.current.crouching = false;
        playStateRef.current.wasSliding = false;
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

    // Render loop with real frame-time & 1% low profiling
    let rafId = 0;
    let lastNow = performance.now();
    const frameTimes: number[] = [];
    let lastMetricEmit = 0;
    let lastCamTrackMode = 'studio';
    const tmpPrevTarget = new THREE.Vector3();
    const tmpTargetDelta = new THREE.Vector3();
    const tmpDesiredTarget = new THREE.Vector3();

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

    const animate = (now: number) => {
      rafId = requestAnimationFrame(animate);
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
          const nextState = stepSideScrollerPhysics(
            platformerStateRef.current,
            {
              left: keys.has('a') || keys.has('arrowleft'),
              right: keys.has('d') || keys.has('arrowright'),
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
          activeCharRoot.rotation.y = nextState.yaw;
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
        let mx = 0;
        let mz = 0;
        if (isCourseManual) {
          // Track-relative controls with chase camera behind runner looking +Z:
          // W = +Z forward, S = -Z back, A = +X screen-left, D = -X screen-right
          if (keys.has('w') || keys.has('arrowup')) mz += 1;
          if (keys.has('s') || keys.has('arrowdown')) mz -= 1;
          if (keys.has('a') || keys.has('arrowleft')) mx += 1;
          if (keys.has('d') || keys.has('arrowright')) mx -= 1;
        } else {
          if (keys.has('w') || keys.has('arrowup')) mz -= 1;
          if (keys.has('s') || keys.has('arrowdown')) mz += 1;
          if (keys.has('a') || keys.has('arrowleft')) mx -= 1;
          if (keys.has('d') || keys.has('arrowright')) mx += 1;
        }

        const moving = mx !== 0 || mz !== 0;
        const sprinting = keys.has('shift');
        const isCrouching = ps.crouching || keys.has('control');
        const isSlidingNow = isCrouching && moving && ps.grounded;
        if (isSlidingNow && !ps.wasSliding) {
          ps.slideEnterTimer = 0.36;
          ps.slideExitTimer = 0;
        } else if (!isSlidingNow && ps.wasSliding && ps.grounded) {
          ps.slideExitTimer = 0.38;
          ps.slideEnterTimer = 0;
        }
        ps.wasSliding = isSlidingNow;
        if (!ps.grounded) {
          ps.slideEnterTimer = 0;
          ps.slideExitTimer = 0;
        }
        if (ps.slideEnterTimer > 0) ps.slideEnterTimer = Math.max(0, ps.slideEnterTimer - dt);
        if (ps.slideExitTimer > 0) ps.slideExitTimer = Math.max(0, ps.slideExitTimer - dt);
        if (keys.has('j')) {
          ps.shootTimer = Math.max(ps.shootTimer, 0.22);
        } else if (ps.shootTimer > 0) {
          ps.shootTimer = Math.max(0, ps.shootTimer - dt);
        }

        const slideBoost = isSlidingNow && ps.slideEnterTimer > 0 ? 1.3 : 1.0;
        const speed = isCrouching ? (sprinting ? 4.8 : 3.2) * slideBoost : sprinting ? 6.6 : 4.2;

        const prevX = ps.x;
        const prevZ = ps.z;
        let nextX = ps.x;
        let nextZ = ps.z;

        if (moving) {
          const len = Math.hypot(mx, mz);
          nextX = ps.x + (mx / len) * speed * dt;
          nextZ = ps.z + (mz / len) * speed * dt;
          ps.yaw = Math.atan2(mx, mz);
        }

        if (isCourseManual && courseRef.current) {
          ps.vy -= 15.5 * dt;
          const nextY = ps.y + ps.vy * dt;
          const col = courseRef.current.sampleCourseGroundAndObstacles(
            nextX,
            nextZ,
            nextY,
            ps.vy,
            isCrouching || ps.slideExitTimer > 0.18,
            prevX,
            prevZ
          );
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
            } else if (isSlidingNow || col.underBeam) {
              effectiveClip = 'slide_shoot';
            } else if (moving) {
              effectiveClip = sprinting ? 'sprint_shoot' : 'run_shoot';
            } else {
              effectiveClip = 'rifle_aim_fire';
            }
          } else if (!ps.grounded && ps.vy < -3.2 && ps.y > col.groundY + 0.35) {
            effectiveClip = 'long_fall';
          } else if (!ps.grounded && ps.y > col.groundY + 0.14) {
            effectiveClip = 'jump_running';
          } else if (isCrouching) {
            if (moving) {
              effectiveClip = ps.slideEnterTimer > 0 ? 'slide_enter' : 'slide_hold';
            } else {
              effectiveClip = 'crouch_idle';
            }
          } else if (ps.slideExitTimer > 0) {
            effectiveClip = 'slide_exit';
          } else if (moving) {
            effectiveClip = sprinting ? 'sprint' : 'run';
          } else if (col.finished) {
            effectiveClip = 'celebrate';
          } else {
            effectiveClip = 'idle';
          }

          activeCharRoot.position.set(ps.x, ps.y, ps.z);
          activeCharRoot.rotation.y = ps.yaw;
          followTargetSmoothly('course_manual', ps.x, ps.y + 1.1, ps.z + 0.5, 0.55, 1.35, -4.4, 0.14);
        } else {
          ps.x = THREE.MathUtils.clamp(nextX, -4.4, 4.4);
          ps.z = THREE.MathUtils.clamp(nextZ, -14.5, 3.6);
          ps.vy -= 14.5 * dt;
          ps.y = Math.max(0, ps.y + ps.vy * dt);
          if (ps.y <= 0.001) {
            ps.vy = 0;
            ps.grounded = true;
          } else {
            ps.grounded = false;
          }

          if (ps.slashTimer > 0) {
            ps.slashTimer = Math.max(0, ps.slashTimer - dt);
            effectiveClip = 'sword_slash_r';
          } else if (ps.shootTimer > 0) {
            if (ps.y > 0.15) effectiveClip = 'jump_shoot';
            else if (isSlidingNow) effectiveClip = 'slide_shoot';
            else if (moving) effectiveClip = sprinting ? 'sprint_shoot' : 'run_shoot';
            else effectiveClip = 'rifle_aim_fire';
          } else if (ps.y > 0.15) {
            effectiveClip = 'jump_running';
          } else if (isCrouching) {
            if (moving) effectiveClip = ps.slideEnterTimer > 0 ? 'slide_enter' : 'slide_hold';
            else effectiveClip = 'crouch_idle';
          } else if (ps.slideExitTimer > 0) {
            effectiveClip = 'slide_exit';
          } else if (moving) {
            effectiveClip = sprinting ? 'sprint' : 'run';
          } else {
            effectiveClip = 'idle';
          }

          activeCharRoot.position.set(ps.x, ps.y, ps.z);
          activeCharRoot.rotation.y = ps.yaw;
          followTargetSmoothly('dungeon_play', ps.x, ps.y + 1.0, ps.z, 0, 1.4, 3.4, 0.14);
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

      // Evaluate Humanoid animation + IK + Face + Lip Sync + Toes
      if (charRef.current) {
        const baseHipY = (st.spec.style.proportions === 'chibi' ? 0.48 : 0.86) * ((st.spec.measurements.heightM || 1.75) / 1.75) + 0.06;
        evaluateHumanoidPose(charRef.current, effectiveClip, evalTime, st.clipVariant, impactRef.current, baseHipY);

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
      }

      if (externalGlbRef.current) {
        const shouldAnimate = (st.playing || forcePlayback) && st.scrubTimeSec === null;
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
        externalGlbRef.current.syncAnchorsToBones();
      }

      if (quadRef.current) {
        evaluateQuadrupedPose(quadRef.current, st.spec.activeClipId, evalTime, st.clipVariant.speed ?? 1);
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
      }

      if (worldPropRef.current?.update) {
        worldPropRef.current.update(evalTime);
      }

      if (procRef.current?.update) {
        procRef.current.update(evalTime, charRef.current?.root.position ?? externalGlbRef.current?.root.position);
      }

      if (dungeonRef.current) {
        dungeonRef.current.updateInteractives(
          timeRef.current,
          st.overlays.doorOpen,
          st.overlays.chestOpen,
          st.overlays.leverPulled
        );
      }

      // Sync X-Ray Skeleton overlay (bone hierarchy lines + color-coded joint octahedrons)
      if (skeletonGroupRef.current && skeletonGroupRef.current.visible) {
        const ud = skeletonGroupRef.current.userData as {
          boneList?: THREE.Object3D[];
          parentPairs?: Array<[THREE.Object3D, THREE.Object3D]>;
          lineGeo?: THREE.BufferGeometry;
          jointMarkers?: THREE.Mesh[];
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

      // Animate stress test clones gently
      if (stressClonesRef.current.length > 0) {
        stressClonesRef.current.forEach((clone, idx) => {
          clone.position.y = Math.abs(Math.sin(evalTime * 4 + idx * 0.7)) * 0.08;
          clone.rotation.y = Math.sin(evalTime * 0.7 + idx) * 0.4;
        });
      }

      controls.autoRotate = Boolean(st.overlays.autoOrbit && !userDragging);
      controls.autoRotateSpeed =
        st.overlays.autoOrbitSpeed === 3 ? 4.4 : st.overlays.autoOrbitSpeed === 2 ? 2.4 : 1.15;

      controls.update();

      // SINGLE ORBIT VIEW OR QUAD MULTI-VIEW (Main Orbit + Front + Side + Back in one WebGL pass!)
      const viewW = container.clientWidth;
      const viewH = Math.max(1, container.clientHeight);
      if (st.overlays.multiView && viewW >= 320 && viewH >= 240) {
        const mainW = Math.floor(viewW * 0.66);
        const sideW = viewW - mainW;
        const paneH = Math.floor(viewH / 3);
        const focusTarget = activeCharRoot
          ? new THREE.Vector3(activeCharRoot.position.x, activeCharRoot.position.y + 0.95, activeCharRoot.position.z)
          : new THREE.Vector3(0, 0.95, 0);

        renderer.setScissorTest(true);

        // 1. Main interactive Orbit viewport (Left 66%)
        camera.aspect = mainW / viewH;
        camera.updateProjectionMatrix();
        renderer.setViewport(0, 0, mainW, viewH);
        renderer.setScissor(0, 0, mainW, viewH);
        renderer.render(scene, camera);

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
          renderer.setViewport(mainW, bottomY, sideW, paneH);
          renderer.setScissor(mainW, bottomY, sideW, paneH);
          renderer.render(scene, auxCam);
        }
        renderer.setScissorTest(false);
      } else {
        if (Math.abs(camera.aspect - viewW / viewH) > 0.002) {
          camera.aspect = viewW / viewH;
          camera.updateProjectionMatrix();
        }
        renderer.setScissorTest(false);
        renderer.setViewport(0, 0, viewW, viewH);
        renderer.render(scene, camera);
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
    };

    rafId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', onResize);
      resizeObserver.disconnect();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      renderer.domElement.removeEventListener('touchmove', onCanvasTouchMove);
      controls.removeEventListener('start', onControlsStart);
      controls.removeEventListener('end', onControlsEnd);
      controls.dispose();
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

    // Fast path: if the same external GLB is already loaded, only rebuild gear & wireframe in <2ms!
    if (
      spec.externalGlbUrl &&
      spec.category !== 'dungeon' &&
      externalGlbRef.current &&
      externalGlbRef.current.url === spec.externalGlbUrl &&
      activeGroupRef.current
    ) {
      externalGlbRef.current.rebuildGear(spec);
      externalGlbRef.current.setWireframe(overlays.wireframe);
      if (skeletonGroupRef.current) skeletonGroupRef.current.visible = overlays.skeleton;
      return;
    }

    // Clear previous active objects
    if (activeGroupRef.current) scene.remove(activeGroupRef.current);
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
      const boneList = Object.values(bonesRecord);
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
      skelGroup.visible = visible;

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

      const jointMarkers: THREE.Mesh[] = [];
      for (const b of boneList) {
        const n = b.name.toLowerCase();
        const isFinger = /thumb|index|middle|ring|pinky/.test(n);
        const isRootOrFoot = /hips|pelvis|foot|toe/.test(n);
        const m = new THREE.Mesh(
          isFinger ? fingerJointGeo : majorJointGeo,
          isFinger ? fingerMat : isRootOrFoot ? rootMat : majorMat
        );
        b.getWorldPosition(tmpA);
        m.position.copy(tmpA);
        m.frustumCulled = false;
        m.renderOrder = 999;
        skelGroup.add(m);
        jointMarkers.push(m);
      }

      skelGroup.userData = {
        boneList,
        parentPairs,
        lineGeo,
        jointMarkers,
        tmpA: new THREE.Vector3(),
        tmpB: new THREE.Vector3()
      };
      scene.add(skelGroup);
      skeletonGroupRef.current = skelGroup;
    };

    if (spec.externalGlbUrl && spec.category !== 'dungeon') {
      scene.add(holder);
      activeGroupRef.current = holder;
      void loadAndFitExternalGlb(spec.externalGlbUrl, spec)
        .then((loaded) => {
          if (cancelled) return;
          loaded.setWireframe(stateRef.current.overlays.wireframe);
          externalGlbRef.current = loaded;
          holder.add(loaded.root);
          loaded.root.updateMatrixWorld(true);
          buildSkeletonOverlay(loaded.bones, stateRef.current.overlays.skeleton);
        })
        .catch((err) => {
          console.error('Failed to load external GLB:', err);
          if (!cancelled) {
            onLoadError?.(`Failed to load GLB (${(err as Error).message})`);
          }
        });
    } else if (
      spec.category === 'character_humanoid' ||
      overlays.playMode ||
      overlays.obstacleCourseMode !== 'off' ||
      overlays.platformerMode !== 'off'
    ) {
      const char = buildHumanoidCharacter(spec);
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

    return () => {
      cancelled = true;
    };
  }, [
    spec.id,
    spec.category,
    spec.externalGlbUrl,
    spec.seed,
    spec.style,
    spec.measurements,
    spec.triangleTarget,
    spec.gear,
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
