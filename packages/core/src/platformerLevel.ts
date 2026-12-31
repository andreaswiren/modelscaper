import * as THREE from 'three';
import type { StyleConfig } from '@modelscaper/schema';
import { attachOutlineIfNeeded, createStyledMaterial } from './styles';
import {
  applyPBRToMaterial,
  createProceduralStyledMaterial,
  createSkyBackdropTexture,
  getWaterRipplePBR,
  type ProceduralTextureKind
} from './proceduralTextures';

export type SideScrollerPlatformKind =
  | 'ground'
  | 'brick'
  | 'wonder_block'
  | 'moving_h'
  | 'moving_v'
  | 'pipe_overhead'
  | 'goal_pedestal';

export interface SideScrollerPlatform {
  id: string;
  x: number;
  /** World Y of the walkable top surface of this platform. */
  y: number;
  width: number;
  height: number;
  kind: SideScrollerPlatformKind;
  /** When true, player can jump up through the underside and land cleanly on top. */
  oneWay?: boolean;
  baseX?: number;
  baseY?: number;
  moveAmpX?: number;
  moveAmpY?: number;
  moveSpeed?: number;
  movePhase?: number;
  prevX?: number;
  prevY?: number;
  bumpTimer?: number;
}

export interface SideScrollerCoin {
  id: string;
  x: number;
  y: number;
  collected: boolean;
}

export interface SideScrollerSpring {
  id: string;
  x: number;
  y: number;
  width: number;
  launchVy: number;
  bounceTimer: number;
}

export interface SideScrollerEnemy {
  id: string;
  x: number;
  y: number;
  minX: number;
  maxX: number;
  speed: number;
  dir: 1 | -1;
  hp: number;
  maxHp: number;
  alive: boolean;
  hitFlashTimer: number;
  defeatTimer: number;
}

export interface SideScrollerProjectile {
  id: number;
  x: number;
  y: number;
  vx: number;
  life: number;
  active: boolean;
}

export interface SideScrollerInput {
  left: boolean;
  right: boolean;
  jump: boolean;
  /** Optional explicit edge trigger; if omitted, edge detection uses state.prevJumpHeld. */
  jumpPressed?: boolean;
  slide: boolean;
  shoot: boolean;
  sprint?: boolean;
}

export type SideScrollerJumpStyle =
  | 'none'
  | 'normal'
  | 'hop'
  | 'double'
  | 'long_jump'
  | 'backflip'
  | 'stomp_bounce'
  | 'spring';

export interface SideScrollerPlayerState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** +1 facing right (+X), -1 facing left (-X). */
  facing: 1 | -1;
  /** World Y rotation matching ModelScaper +Z-forward rigs (+PI/2 right, -PI/2 left). */
  yaw: number;
  grounded: boolean;
  jumpsRemaining: number;
  /** Grace window after stepping off a ledge where jumping is still permitted (seconds). */
  coyoteTimer: number;
  /** Pre-landing jump input buffer window (seconds). */
  jumpBufferTimer: number;
  /** Smooth distributed upward-velocity braking when Jump is released early. */
  jumpCutRemaining: number;
  jumpCutProgress: number;
  /** True when launched by a spring or stomp bounce (protects authored arc from jump-cut). */
  launched: boolean;
  jumpStyle: SideScrollerJumpStyle;
  /** True while reversing direction at speed on the ground. */
  skidding: boolean;
  /** Mid-air Ground-Pound Stomp state (brief hang then fast vertical plunge). */
  stompActive: boolean;
  stompHoldTimer: number;
  stompCombo: number;
  /** Last moving platform velocity for natural takeoff momentum inheritance. */
  liftVx: number;
  liftVy: number;
  sliding: boolean;
  slideTimer: number;
  /** Remaining fluid crouch-dip entry transition time when entering a slide from walk/run */
  slideEnterTimer: number;
  /** Remaining fluid athletic push-up recovery time when exiting a slide back into walk/run */
  slideExitTimer: number;
  shootCooldown: number;
  shootPoseTimer: number;
  hurtTimer: number;
  goalReached: boolean;
  coinsCollected: number;
  totalCoins: number;
  enemiesDefeated: number;
  totalEnemies: number;
  score: number;
  activeClipId: string;
  zoneLabel: string;
  timeSec: number;
  prevJumpHeld: boolean;
  prevSlideHeld: boolean;
  prevShootHeld: boolean;
  nextProjectileId: number;
  platforms: SideScrollerPlatform[];
  coins: SideScrollerCoin[];
  springs: SideScrollerSpring[];
  enemies: SideScrollerEnemy[];
  projectiles: SideScrollerProjectile[];
}

export interface SideScrollerAutoDemoSample {
  x: number;
  y: number;
  facing: 1 | -1;
  yaw: number;
  clipId: string;
  zoneLabel: string;
  progressNorm: number;
  shooting: boolean;
  sliding: boolean;
  projectileX: number | null;
  projectileY: number | null;
}

export interface SideScrollerLevelHandle {
  group: THREE.Group;
  totalLengthM: number;
  bounds: { minX: number; maxX: number; minY: number; maxY: number };
  /** Ideal side-scrolling camera offset relative to player (x, y, 0). */
  recommendedCameraOffset: [number, number, number];
  createInitialState: () => SideScrollerPlayerState;
  resetState: (state: SideScrollerPlayerState) => void;
  syncVisuals: (state: SideScrollerPlayerState) => void;
  updateAmbient: (timeSec: number, demoSample?: SideScrollerAutoDemoSample) => void;
  sampleAutoDemo: (timeSec: number) => SideScrollerAutoDemoSample;
}

// Smooth Mario-grade jump envelope constants
const GRAVITY_RISE = 23.5;
const GRAVITY_APEX = 13.8;
const GRAVITY_FALL = 31.5;
const APEX_VEL_THRESH = 2.15;
const MAX_FALL_SPEED = -19.5;
const JUMP_VY = 9.4;
const JUMP_SPRINT_BONUS = 0.85;
const JUMP_CUT_MULT = 0.52;
const JUMP_CUT_DURATION = 0.065;
const DOUBLE_JUMP_VY = 8.2;
const COYOTE_TIME = 0.12;
const JUMP_BUFFER_TIME = 0.15;
const CORNER_NUDGE_M = 0.24;
const SKID_DECEL = 58.0;
const PLAYER_HALF_W = 0.34;
const PLAYER_STAND_H = 1.65;
const PLAYER_SLIDE_H = 0.84;
const MAX_PROJECTILES = 12;
const GOAL_X = 30.8;

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = THREE.MathUtils.clamp((x - edge0) / Math.max(1e-6, edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function createInitialPlatforms(): SideScrollerPlatform[] {
  return [
    // Main Meadow Ground A: X = -2.0 .. 11.5, top Y = 0
    { id: 'ground_a', x: 4.75, y: 0, width: 13.5, height: 1.6, kind: 'ground' },
    // Stepped grass terrace: X = 5.6 .. 8.2, top Y = 0.9
    { id: 'step_1', x: 6.9, y: 0.9, width: 2.6, height: 0.9, kind: 'ground' },
    // Floating Brick / Wonder Block cluster above step
    { id: 'brick_1', x: 7.4, y: 2.7, width: 0.9, height: 0.72, kind: 'brick', oneWay: true, baseY: 2.7, bumpTimer: 0 },
    { id: 'wonder_1', x: 8.35, y: 2.7, width: 0.9, height: 0.72, kind: 'wonder_block', oneWay: true, baseY: 2.7, bumpTimer: 0 },
    { id: 'brick_2', x: 9.3, y: 2.7, width: 0.9, height: 0.72, kind: 'brick', oneWay: true, baseY: 2.7, bumpTimer: 0 },
    // High Sky Bonus Platform reachable via Spring Pad
    { id: 'sky_bonus', x: 14.0, y: 3.65, width: 3.8, height: 0.45, kind: 'brick', oneWay: true, baseY: 3.65, bumpTimer: 0 },
    // Meadow Ground B: X = 13.8 .. 21.8, top Y = 0
    { id: 'ground_b', x: 17.8, y: 0, width: 8.0, height: 1.6, kind: 'ground' },
    // Low Slide Pipe Overhead (bottom clearance Y = 1.06, top Y = 2.34)
    { id: 'slide_pipe', x: 16.3, y: 2.34, width: 2.8, height: 1.28, kind: 'pipe_overhead', oneWay: false },
    // Vertical Moving Platform spanning first half of canyon
    {
      id: 'moving_v_1',
      x: 22.9,
      y: 1.55,
      width: 2.1,
      height: 0.38,
      kind: 'moving_v',
      oneWay: true,
      baseX: 22.9,
      baseY: 1.55,
      moveAmpY: 1.15,
      moveSpeed: 1.65,
      movePhase: 0,
      prevX: 22.9,
      prevY: 1.55
    },
    // Horizontal Moving Platform spanning second half of canyon
    {
      id: 'moving_h_1',
      x: 25.2,
      y: 2.15,
      width: 2.2,
      height: 0.38,
      kind: 'moving_h',
      oneWay: true,
      baseX: 25.2,
      baseY: 2.15,
      moveAmpX: 1.25,
      moveSpeed: 1.45,
      movePhase: 0.6,
      prevX: 25.2,
      prevY: 2.15
    },
    // Elevated Finale Ground C: X = 26.6 .. 32.6, top Y = 1.2
    { id: 'ground_c', x: 29.6, y: 1.2, width: 6.0, height: 2.8, kind: 'ground' },
    // Floating Wonder Block over finale gauntlet
    { id: 'wonder_2', x: 28.5, y: 3.7, width: 0.95, height: 0.72, kind: 'wonder_block', oneWay: true, baseY: 3.7, bumpTimer: 0 },
    // Goal Flagpole Pedestal
    { id: 'goal_pedestal', x: GOAL_X, y: 1.65, width: 1.6, height: 0.45, kind: 'goal_pedestal', oneWay: false }
  ];
}

function createInitialCoins(): SideScrollerCoin[] {
  const coords: [number, number][] = [
    // Opening hop arc
    [2.4, 0.95],
    [3.3, 1.45],
    [4.2, 0.95],
    // Above Wonder blocks
    [7.4, 3.35],
    [8.35, 3.6],
    [9.3, 3.35],
    // Sky Bonus trail (via Spring Pad)
    [12.7, 4.3],
    [13.6, 4.45],
    [14.5, 4.45],
    [15.4, 4.3],
    // Slide Tunnel coins (reward sliding!)
    [15.4, 0.52],
    [16.3, 0.52],
    [17.2, 0.52],
    // Moving platform canyon arc
    [22.9, 3.2],
    [24.6, 3.1],
    [25.8, 3.1],
    // Finale Wonder block arc
    [27.9, 4.35],
    [28.5, 4.65],
    [29.1, 4.35]
  ];
  return coords.map(([x, y], idx) => ({
    id: `coin_${idx}`,
    x,
    y,
    collected: false
  }));
}

function createInitialSprings(): SideScrollerSpring[] {
  return [
    {
      id: 'spring_1',
      x: 10.95,
      y: 0,
      width: 0.95,
      launchVy: 13.2,
      bounceTimer: 0
    }
  ];
}

function createInitialEnemies(): SideScrollerEnemy[] {
  return [
    {
      id: 'enemy_1',
      x: 9.7,
      y: 0,
      minX: 8.5,
      maxX: 10.35,
      speed: 1.45,
      dir: -1,
      hp: 1,
      maxHp: 1,
      alive: true,
      hitFlashTimer: 0,
      defeatTimer: 0
    },
    {
      id: 'enemy_2',
      x: 19.8,
      y: 0,
      minX: 18.3,
      maxX: 21.3,
      speed: 1.75,
      dir: -1,
      hp: 2,
      maxHp: 2,
      alive: true,
      hitFlashTimer: 0,
      defeatTimer: 0
    },
    {
      id: 'enemy_3',
      x: 28.4,
      y: 1.2,
      minX: 27.1,
      maxX: 29.7,
      speed: 1.9,
      dir: -1,
      hp: 2,
      maxHp: 2,
      alive: true,
      hitFlashTimer: 0,
      defeatTimer: 0
    }
  ];
}

export function createSideScrollerState(): SideScrollerPlayerState {
  const coins = createInitialCoins();
  const enemies = createInitialEnemies();
  return {
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    facing: 1,
    yaw: Math.PI / 2,
    grounded: true,
    jumpsRemaining: 2,
    coyoteTimer: COYOTE_TIME,
    jumpBufferTimer: 0,
    jumpCutRemaining: 0,
    jumpCutProgress: 0,
    launched: false,
    jumpStyle: 'none',
    skidding: false,
    stompActive: false,
    stompHoldTimer: 0,
    stompCombo: 0,
    liftVx: 0,
    liftVy: 0,
    sliding: false,
    slideTimer: 0,
    slideEnterTimer: 0,
    slideExitTimer: 0,
    shootCooldown: 0,
    shootPoseTimer: 0,
    hurtTimer: 0,
    goalReached: false,
    coinsCollected: 0,
    totalCoins: coins.length,
    enemiesDefeated: 0,
    totalEnemies: enemies.length,
    score: 0,
    activeClipId: 'idle',
    zoneLabel: '1. Wonder Meadow',
    timeSec: 0,
    prevJumpHeld: false,
    prevSlideHeld: false,
    prevShootHeld: false,
    nextProjectileId: 1,
    platforms: createInitialPlatforms(),
    coins,
    springs: createInitialSprings(),
    enemies,
    projectiles: []
  };
}

export function resetSideScrollerState(state: SideScrollerPlayerState): void {
  const fresh = createSideScrollerState();
  Object.assign(state, fresh);
}

function getZoneLabelForX(x: number, goalReached: boolean): string {
  if (goalReached || x >= 30.0) return '7. Goal Flagpole!';
  if (x >= 26.2) return '6. Side-Shooter Gauntlet';
  if (x >= 21.6) return '5. Moving Sky Platforms';
  if (x >= 14.4) return '4. Emerald Slide Pipe';
  if (x >= 10.4) return '3. Spring Launch & Sky';
  if (x >= 5.2) return '2. Wonder Blocks & Coins';
  return '1. Wonder Meadow';
}

function isUnderOverheadPipe(x: number, y: number, platforms: SideScrollerPlatform[]): boolean {
  for (const p of platforms) {
    if (p.kind !== 'pipe_overhead') continue;
    const halfW = p.width * 0.5 + PLAYER_HALF_W * 0.9;
    const bottomY = p.y - p.height;
    if (Math.abs(x - p.x) < halfW && y < bottomY && y + PLAYER_STAND_H > bottomY) {
      return true;
    }
  }
  return false;
}

/**
 * Steps 2.5D side-scrolling platformer + side-shooter physics along the X/Y plane (Z = 0).
 * Features authentic Mario-grade jump feel:
 * - Coyote time (120 ms) + pre-landing jump input buffer (150 ms)
 * - Smooth asymmetric gravity envelope with apex hang-time when Jump is held
 * - Distributed 65 ms variable-height jump-cut (preserving spring/stomp arcs)
 * - Momentum-coupled sprint jump bonus & moving-platform velocity inheritance
 * - Skid turnaround, Crouch Backflip, Sprint Long Jump, Mid-Air Ground-Pound Stomp,
 *   and ceiling corner-correction nudging
 */
export function stepSideScrollerPhysics(
  state: SideScrollerPlayerState,
  input: SideScrollerInput,
  rawDt: number
): SideScrollerPlayerState {
  const dt = Math.min(Math.max(rawDt, 0), 0.05);
  state.timeSec += dt;

  // 1. Update moving platforms & find if player is currently riding one
  let ridingPlatform: SideScrollerPlatform | null = null;
  if (state.grounded) {
    for (const p of state.platforms) {
      if (p.kind !== 'moving_h' && p.kind !== 'moving_v') continue;
      if (Math.abs(state.x - p.x) <= p.width * 0.5 + PLAYER_HALF_W && Math.abs(state.y - p.y) <= 0.14) {
        ridingPlatform = p;
        break;
      }
    }
  }

  for (const p of state.platforms) {
    p.prevX = p.x;
    p.prevY = p.y;
    if (p.bumpTimer && p.bumpTimer > 0) {
      p.bumpTimer = Math.max(0, p.bumpTimer - dt);
    }
    if (p.kind === 'moving_h' && p.baseX !== undefined) {
      const amp = p.moveAmpX ?? 1.2;
      const spd = p.moveSpeed ?? 1.4;
      const ph = p.movePhase ?? 0;
      p.x = p.baseX + Math.sin(state.timeSec * spd + ph) * amp;
    } else if (p.kind === 'moving_v' && p.baseY !== undefined) {
      const amp = p.moveAmpY ?? 1.1;
      const spd = p.moveSpeed ?? 1.6;
      const ph = p.movePhase ?? 0;
      p.y = p.baseY + Math.sin(state.timeSec * spd + ph) * amp;
    }
  }

  if (ridingPlatform && ridingPlatform.prevX !== undefined && ridingPlatform.prevY !== undefined) {
    const platDx = ridingPlatform.x - ridingPlatform.prevX;
    const platDy = ridingPlatform.y - ridingPlatform.prevY;
    state.x += platDx;
    state.y += platDy;
    if (dt > 1e-4) {
      state.liftVx = platDx / dt;
      state.liftVy = platDy / dt;
    }
  } else if (state.grounded) {
    state.liftVx = 0;
    state.liftVy = 0;
  }

  // 2. Cooldowns & timers
  state.shootCooldown = Math.max(0, state.shootCooldown - dt);
  state.shootPoseTimer = Math.max(0, state.shootPoseTimer - dt);
  state.hurtTimer = Math.max(0, state.hurtTimer - dt);
  for (const sp of state.springs) {
    sp.bounceTimer = Math.max(0, sp.bounceTimer - dt);
  }

  // 3. Coyote & Jump Input Buffer timers
  if (state.grounded) {
    state.coyoteTimer = COYOTE_TIME;
    state.launched = false;
    state.jumpCutRemaining = 0;
    state.stompActive = false;
    state.stompHoldTimer = 0;
    state.stompCombo = 0;
    state.jumpStyle = 'none';
  } else if (state.coyoteTimer > 0) {
    state.coyoteTimer = Math.max(0, state.coyoteTimer - dt);
  }

  const jumpTriggered = input.jumpPressed ?? (input.jump && !state.prevJumpHeld);
  const jumpReleased = !input.jump && state.prevJumpHeld;
  const slideEdge = input.slide && !state.prevSlideHeld;

  if (jumpTriggered) {
    state.jumpBufferTimer = JUMP_BUFFER_TIME;
  } else if (state.jumpBufferTimer > 0) {
    state.jumpBufferTimer = Math.max(0, state.jumpBufferTimer - dt);
  }

  // 4. Horizontal movement, Skid Turnaround, & Crouch/Slide
  const moveDir = (input.right ? 1 : 0) - (input.left ? 1 : 0);
  if (moveDir !== 0 && !state.stompActive) {
    state.facing = moveDir > 0 ? 1 : -1;
    state.yaw = state.facing === 1 ? Math.PI / 2 : -Math.PI / 2;
  }

  const mustStayLow = state.grounded && isUnderOverheadPipe(state.x, state.y, state.platforms);
  const wantSlide = (input.slide || mustStayLow) && state.grounded;
  const speedAbs = Math.abs(state.vx);
  if (wantSlide && !state.sliding && speedAbs > 0.55) {
    // Fluid passage from walking OR running into slide with momentum ease-in
    state.slideTimer = speedAbs > 2.2 ? 0.44 : 0.36;
    state.slideEnterTimer = 0.36;
    state.slideExitTimer = 0;
    const minSlideBoost = speedAbs > 2.2 ? 6.8 : 4.8;
    state.vx = state.facing * Math.max(speedAbs, minSlideBoost);
  } else if (!wantSlide && state.sliding && state.grounded) {
    // Fluid athletic push-up recovery back into walk/run/sprint
    state.slideExitTimer = 0.38;
    state.slideEnterTimer = 0;
  }
  state.sliding = wantSlide;
  if (!state.grounded) {
    state.slideEnterTimer = 0;
    state.slideExitTimer = 0;
  }
  if (state.slideTimer > 0) {
    state.slideTimer = Math.max(0, state.slideTimer - dt);
  }
  if (state.slideEnterTimer > 0) {
    state.slideEnterTimer = Math.max(0, state.slideEnterTimer - dt);
  }
  if (state.slideExitTimer > 0) {
    state.slideExitTimer = Math.max(0, state.slideExitTimer - dt);
  }

  // Mid-air Ground-Pound Stomp trigger (press Down/Slide while airborne)
  if (!state.grounded && slideEdge && !state.stompActive && state.y > 0.55) {
    state.stompActive = true;
    state.stompHoldTimer = 0.095;
    state.vx *= 0.2;
    state.vy = 0;
    state.jumpCutRemaining = 0;
  }

  const maxSpeed = state.sliding
    ? state.slideTimer > 0
      ? 6.6
      : 3.1
    : input.sprint
      ? 7.1
      : 5.4;

  // Skid detection when reversing direction at speed on the ground
  const reversingAtSpeed =
    state.grounded && !state.sliding && moveDir !== 0 && Math.sign(state.vx) !== 0 && Math.sign(state.vx) !== moveDir && Math.abs(state.vx) > 2.0;
  state.skidding = reversingAtSpeed;

  const targetVx = state.stompActive ? 0 : moveDir * maxSpeed;
  if (!state.stompActive) {
    if (moveDir !== 0) {
      const accel = state.grounded
        ? reversingAtSpeed
          ? SKID_DECEL
          : state.sliding
            ? 18
            : 38
        : 24;
      if (state.vx < targetVx) state.vx = Math.min(targetVx, state.vx + accel * dt);
      else if (state.vx > targetVx) state.vx = Math.max(targetVx, state.vx - accel * dt);
    } else {
      const decel = state.grounded ? (state.sliding ? 12 : 30) : 5.5;
      if (Math.abs(state.vx) <= decel * dt) state.vx = 0;
      else state.vx -= Math.sign(state.vx) * decel * dt;
    }
  }

  // 5. Execute Buffered / Coyote Jump (with Backflip, Long Jump, & Double-Jump)
  if (state.jumpBufferTimer > 0 && !mustStayLow) {
    if (state.coyoteTimer > 0) {
      const sprintBonus = Math.min(JUMP_SPRINT_BONUS, Math.abs(state.vx) * 0.11);
      const inheritedX = THREE.MathUtils.clamp(state.liftVx * 0.78, -2.6, 2.6);
      const inheritedY = THREE.MathUtils.clamp(state.liftVy * (state.liftVy > 0 ? 0.72 : 0.25), -0.8, 1.5);

      if (state.sliding && Math.abs(state.vx) < 0.85) {
        // Mario Crouch Backflip: extra height + slight backward arc
        state.vy = JUMP_VY * 1.16 + inheritedY;
        state.vx = -state.facing * 2.4 + inheritedX;
        state.jumpStyle = 'backflip';
      } else if (state.sliding && Math.abs(state.vx) >= 2.8) {
        // Mario Sprint Long Jump: low arc, fast forward surge across wide chasms
        state.vy = JUMP_VY * 0.86 + inheritedY;
        state.vx = state.facing * Math.max(8.2, Math.abs(state.vx) + 1.4) + inheritedX;
        state.jumpStyle = 'long_jump';
      } else {
        // Standard / Sprint-boosted Mario Jump
        state.vy = JUMP_VY + sprintBonus + inheritedY;
        state.vx += inheritedX;
        state.jumpStyle = 'normal';
      }

      // If player tapped Jump and already released before landing buffer fired, schedule smooth hop cut
      state.jumpCutRemaining = !input.jump ? state.vy * (1 - JUMP_CUT_MULT) : 0;
      state.jumpCutProgress = 0;
      state.grounded = false;
      state.sliding = false;
      state.launched = false;
      state.coyoteTimer = 0;
      state.jumpBufferTimer = 0;
      state.jumpsRemaining = 1;
      state.liftVx = 0;
      state.liftVy = 0;
    } else if (jumpTriggered && state.jumpsRemaining > 0 && !state.stompActive) {
      // Crisp mid-air Double-Jump
      state.vy = DOUBLE_JUMP_VY;
      state.jumpsRemaining -= 1;
      state.sliding = false;
      state.launched = false;
      state.jumpCutRemaining = 0;
      state.jumpBufferTimer = 0;
      state.jumpStyle = 'double';
    }
  }

  // Smooth distributed jump-release braking (over 65 ms instead of a jarring 1-frame snap)
  if (jumpReleased && state.vy > 2.6 && !state.launched && state.jumpCutRemaining <= 0 && !state.stompActive) {
    state.jumpCutRemaining = state.vy * (1 - JUMP_CUT_MULT);
    state.jumpCutProgress = 0;
    if (state.jumpStyle === 'normal') state.jumpStyle = 'hop';
  }
  if (state.jumpCutRemaining > 0 && !state.launched && state.vy > 0) {
    const prevT = state.jumpCutProgress;
    const nextT = Math.min(1, prevT + dt / JUMP_CUT_DURATION);
    const deltaCut = smoothstep(0, 1, nextT) - smoothstep(0, 1, prevT);
    state.vy = Math.max(0, state.vy - state.jumpCutRemaining * deltaCut);
    state.jumpCutProgress = nextT;
    if (nextT >= 1) state.jumpCutRemaining = 0;
  } else {
    state.jumpCutRemaining = 0;
  }

  state.prevJumpHeld = input.jump;
  state.prevSlideHeld = input.slide;

  // 6. Smooth Asymmetric Gravity Envelope with Apex Hang-Time (or Ground-Pound Plunge)
  if (state.stompActive) {
    if (state.stompHoldTimer > 0) {
      state.stompHoldTimer = Math.max(0, state.stompHoldTimer - dt);
      state.vy = 0;
    } else {
      state.vy = -18.5;
    }
  } else {
    const riseBlend = smoothstep(-0.6, 0.6, state.vy);
    const baseGravity = THREE.MathUtils.lerp(GRAVITY_FALL, GRAVITY_RISE, riseBlend);
    const apexHang =
      input.jump && !state.grounded
        ? 1 - smoothstep(APEX_VEL_THRESH * 0.5, APEX_VEL_THRESH * 1.55, Math.abs(state.vy))
        : 0;
    const grav = THREE.MathUtils.lerp(baseGravity, GRAVITY_APEX, apexHang);
    state.vy = Math.max(MAX_FALL_SPEED, state.vy - grav * dt);
  }

  // 7. Integrate X & resolve solid horizontal collisions
  const playerH = state.sliding ? PLAYER_SLIDE_H : PLAYER_STAND_H;
  const prevX = state.x;
  const prevY = state.y;
  state.x = THREE.MathUtils.clamp(state.x + state.vx * dt, -1.6, 32.1);

  for (const p of state.platforms) {
    if (p.oneWay) continue;
    const pLeft = p.x - p.width * 0.5;
    const pRight = p.x + p.width * 0.5;
    const pTop = p.y;
    const pBottom = p.y - p.height;

    const overlapsY = state.y + 0.08 < pTop && state.y + playerH - 0.05 > pBottom;
    if (!overlapsY) continue;

    if (state.x + PLAYER_HALF_W > pLeft && prevX + PLAYER_HALF_W <= pLeft + 0.14) {
      state.x = pLeft - PLAYER_HALF_W;
      state.vx = 0;
    } else if (state.x - PLAYER_HALF_W < pRight && prevX - PLAYER_HALF_W >= pRight - 0.14) {
      state.x = pRight + PLAYER_HALF_W;
      state.vx = 0;
    }
  }

  // 8. Integrate Y & resolve vertical landings / head bumps + Mario ceiling corner-correction
  state.y += state.vy * dt;
  state.grounded = false;

  for (const p of state.platforms) {
    const pLeft = p.x - p.width * 0.5;
    const pRight = p.x + p.width * 0.5;
    if (state.x + PLAYER_HALF_W <= pLeft + 0.04 || state.x - PLAYER_HALF_W >= pRight - 0.04) {
      continue;
    }

    const pTop = p.y;
    const pBottom = p.y - p.height;

    // Landing on top surface
    if (state.vy <= 0 && prevY >= pTop - 0.16 && state.y <= pTop + 0.04) {
      state.y = pTop;
      state.vy = 0;
      state.grounded = true;
      state.jumpsRemaining = 2;
      if (state.stompActive && (p.kind === 'wonder_block' || p.kind === 'brick')) {
        p.bumpTimer = 0.28;
        state.score += 50;
      }
      state.stompActive = false;
    } else if (state.vy > 0) {
      // Head bump on underside of solid blocks or wonder/brick blocks
      const prevHead = prevY + playerH;
      const currHead = state.y + playerH;
      if (prevHead <= pBottom + 0.14 && currHead >= pBottom) {
        // Mario Ceiling Corner-Correction: nudge cleanly around outer block edges
        const leftOverlap = state.x + PLAYER_HALF_W - pLeft;
        const rightOverlap = pRight - (state.x - PLAYER_HALF_W);
        if (!p.oneWay && leftOverlap > 0 && leftOverlap <= CORNER_NUDGE_M) {
          state.x = pLeft - PLAYER_HALF_W - 0.01;
          continue;
        }
        if (!p.oneWay && rightOverlap > 0 && rightOverlap <= CORNER_NUDGE_M) {
          state.x = pRight + PLAYER_HALF_W + 0.01;
          continue;
        }

        if (!p.oneWay) {
          state.y = pBottom - playerH;
          state.vy = -0.8;
        }
        if (p.kind === 'wonder_block' || p.kind === 'brick') {
          p.bumpTimer = 0.24;
          state.score += 25;
        }
      }
    }
  }

  // Soft pit recovery (never soft-lock during playtesting)
  if (state.y < -2.6) {
    state.x = state.x > 21.0 ? 20.6 : state.x > 11.2 ? 10.2 : 0;
    state.y = 1.0;
    state.vx = 0;
    state.vy = 0;
    state.grounded = false;
    state.stompActive = false;
    state.jumpsRemaining = 2;
    state.hurtTimer = 0.65;
  }

  // 9. Spring Pad bounce (authored trajectory protected from jump-cut)
  for (const sp of state.springs) {
    if (
      Math.abs(state.x - sp.x) <= sp.width * 0.5 + PLAYER_HALF_W &&
      state.y >= sp.y - 0.1 &&
      state.y <= sp.y + 0.65 &&
      state.vy <= 1.2
    ) {
      state.y = sp.y + 0.35;
      state.vy = sp.launchVy;
      state.grounded = false;
      state.sliding = false;
      state.stompActive = false;
      state.launched = true;
      state.jumpCutRemaining = 0;
      state.jumpStyle = 'spring';
      state.jumpsRemaining = 1;
      sp.bounceTimer = 0.45;
      state.score += 50;
    }
  }

  // 10. Coin collection
  const playerCenterY = state.y + playerH * 0.52;
  for (const c of state.coins) {
    if (c.collected) continue;
    const dist = Math.hypot(state.x - c.x, playerCenterY - c.y);
    if (dist < 0.85) {
      c.collected = true;
      state.coinsCollected += 1;
      state.score += 100;
    }
  }

  // 11. Side-Shooter projectile firing
  if (input.shoot && state.shootCooldown <= 0) {
    state.shootCooldown = 0.22;
    state.shootPoseTimer = 0.26;
    const boltY = state.y + (state.sliding ? 0.5 : 1.06);
    const boltX = state.x + state.facing * 0.58;
    if (state.projectiles.length >= MAX_PROJECTILES) {
      state.projectiles.shift();
    }
    state.projectiles.push({
      id: state.nextProjectileId++,
      x: boltX,
      y: boltY,
      vx: state.facing * 16.0,
      life: 1.35,
      active: true
    });
  }
  state.prevShootHeld = input.shoot;

  // 12. Update patrolling enemies
  for (const e of state.enemies) {
    e.hitFlashTimer = Math.max(0, e.hitFlashTimer - dt);
    if (!e.alive) {
      e.defeatTimer = Math.min(1, e.defeatTimer + dt * 2.8);
      continue;
    }
    e.x += e.dir * e.speed * dt;
    if (e.x <= e.minX) {
      e.x = e.minX;
      e.dir = 1;
    } else if (e.x >= e.maxX) {
      e.x = e.maxX;
      e.dir = -1;
    }

    // Player vs Enemy stomp (normal or Ground-Pound Stomp) or knockback
    const dx = Math.abs(state.x - e.x);
    const dy = state.y - e.y;
    if (dx < 0.72 && dy > -0.4 && dy < 0.96) {
      if ((state.vy < -0.5 && prevY >= e.y + 0.36) || state.stompActive) {
        // Classic Mario stomp with combo multiplier & high-bounce if Jump is held!
        e.hp = 0;
        e.alive = false;
        e.hitFlashTimer = 0.28;
        state.enemiesDefeated += 1;
        state.stompCombo += 1;
        state.score += 250 * state.stompCombo;
        state.vy = state.stompActive ? 8.8 : input.jump ? 9.1 : 7.2;
        state.stompActive = false;
        state.launched = true;
        state.jumpCutRemaining = 0;
        state.jumpStyle = 'stomp_bounce';
        state.jumpsRemaining = 1;
      } else if (state.hurtTimer <= 0) {
        state.hurtTimer = 0.85;
        state.vx = (state.x < e.x ? -1 : 1) * 4.5;
        state.vy = 4.6;
        state.grounded = false;
      }
    }
  }

  // 13. Step projectiles & resolve hits against enemies & solid geometry
  for (const proj of state.projectiles) {
    if (!proj.active) continue;
    proj.x += proj.vx * dt;
    proj.life -= dt;
    if (proj.life <= 0 || proj.x < -3.0 || proj.x > 34.0) {
      proj.active = false;
      continue;
    }

    // Solid wall/pipe hit
    for (const p of state.platforms) {
      if (p.oneWay) continue;
      if (
        proj.x >= p.x - p.width * 0.5 &&
        proj.x <= p.x + p.width * 0.5 &&
        proj.y <= p.y &&
        proj.y >= p.y - p.height
      ) {
        proj.active = false;
        break;
      }
    }
    if (!proj.active) continue;

    // Enemy hit
    for (const e of state.enemies) {
      if (!e.alive) continue;
      if (Math.abs(proj.x - e.x) < 0.58 && Math.abs(proj.y - (e.y + 0.56)) < 0.68) {
        proj.active = false;
        e.hp -= 1;
        e.hitFlashTimer = 0.22;
        if (e.hp <= 0) {
          e.alive = false;
          state.enemiesDefeated += 1;
          state.score += 250;
        } else {
          state.score += 50;
        }
        break;
      }
    }
  }
  state.projectiles = state.projectiles.filter((p) => p.active);

  // 14. Goal Flagpole check
  if (!state.goalReached && state.x >= GOAL_X - 0.55 && state.y >= 1.1) {
    state.goalReached = true;
    state.score += 1000;
  }

  // 15. Choose appropriate ModelScaper humanoid clip (supporting layered run/sprint/walk/jump/slide shooting & fluid slide transitions!)
  const vxAbs = Math.abs(state.vx);
  if (state.goalReached && vxAbs < 0.4 && state.grounded) {
    state.activeClipId = 'wave';
  } else if (state.hurtTimer > 0.45) {
    state.activeClipId = 'hit_front_heavy';
  } else if (state.stompActive) {
    state.activeClipId = 'roll';
  } else if (state.shootPoseTimer > 0) {
    if (!state.grounded) {
      state.activeClipId = 'jump_shoot';
    } else if (state.sliding && vxAbs > 0.55) {
      state.activeClipId = 'slide_shoot';
    } else if (vxAbs > 5.4) {
      state.activeClipId = 'sprint_shoot';
    } else if (vxAbs > 2.2) {
      state.activeClipId = 'run_shoot';
    } else if (vxAbs > 0.35) {
      state.activeClipId = 'walk_shoot';
    } else {
      state.activeClipId = 'rifle_aim_fire';
    }
  } else if (!state.grounded) {
    if (state.jumpStyle === 'backflip') {
      state.activeClipId = 'roll';
    } else if (state.activeClipId === 'long_fall') {
      state.activeClipId = state.vy > 0.65 ? 'jump_running' : 'long_fall';
    } else {
      state.activeClipId = state.vy < -0.55 ? 'long_fall' : 'jump_running';
    }
  } else if (state.skidding) {
    state.activeClipId = 'slide_enter';
  } else if (state.sliding) {
    if (state.slideEnterTimer > 0) {
      state.activeClipId = 'slide_enter';
    } else {
      state.activeClipId = vxAbs > 0.55 ? 'slide_hold' : 'crouch_idle';
    }
  } else if (state.slideExitTimer > 0) {
    state.activeClipId = 'slide_exit';
  } else if (vxAbs > 5.4) {
    state.activeClipId = 'sprint';
  } else if (vxAbs > 2.2) {
    state.activeClipId = 'run';
  } else if (vxAbs > 0.35) {
    state.activeClipId = 'walk';
  } else {
    state.activeClipId = 'idle';
  }

  state.zoneLabel = getZoneLabelForX(state.x, state.goalReached);
  return state;
}

/**
 * Deterministic 1-click Auto-Demo showcase path across the entire Wonder Side-Scroller stage
 * so any rigged character automatically runs, jumps, collects coins, spring-launches, slides
 * fluidly under the emerald pipe, rides moving platforms, runs-and-shoots enemies with glowing bolts,
 * and celebrates at the goal flagpole!
 */
export function sampleSideScrollerAutoDemo(timeSec: number): SideScrollerAutoDemoSample {
  const cycleSec = 14.0;
  const wrapped = ((timeSec % cycleSec) + cycleSec) % cycleSec;
  const progressNorm = wrapped / cycleSec;
  const x = progressNorm * GOAL_X;
  const facing: 1 | -1 = 1;
  const yaw = Math.PI / 2;

  // Segment 1: Meadow sprint + opening coin hop (0..5.2)
  if (x < 2.0) {
    return { x, y: 0, facing, yaw, clipId: 'run', zoneLabel: '1. Wonder Meadow', progressNorm, shooting: false, sliding: false, projectileX: null, projectileY: null };
  }
  if (x < 4.7) {
    const u = (x - 2.0) / 2.7;
    const y = Math.sin(u * Math.PI) * 1.45;
    return { x, y, facing, yaw, clipId: 'jump_running', zoneLabel: '1. Coin Arc Jump', progressNorm, shooting: false, sliding: false, projectileX: null, projectileY: null };
  }
  // Segment 2: Stepped terrace + Wonder Block double-jump (4.7..10.4)
  if (x < 5.7) {
    const u = (x - 4.7) / 1.0;
    const y = Math.sin(u * Math.PI * 0.5) * 0.9 + Math.sin(u * Math.PI) * 0.45;
    return { x, y, facing, yaw, clipId: 'jump_running', zoneLabel: '2. Terrace Step', progressNorm, shooting: false, sliding: false, projectileX: null, projectileY: null };
  }
  if (x < 7.0) {
    return { x, y: 0.9, facing, yaw, clipId: 'sprint', zoneLabel: '2. Wonder Blocks', progressNorm, shooting: false, sliding: false, projectileX: null, projectileY: null };
  }
  if (x < 9.6) {
    const u = (x - 7.0) / 2.6;
    const y = 0.9 + Math.sin(u * Math.PI) * 2.15;
    return { x, y, facing, yaw, clipId: u < 0.65 ? 'jump_running' : 'long_fall', zoneLabel: '2. Wonder Block Leap', progressNorm, shooting: false, sliding: false, projectileX: null, projectileY: null };
  }
  if (x < 10.7) {
    const u = (x - 9.6) / 1.1;
    const y = Math.max(0, 0.9 * (1 - u));
    return { x, y, facing, yaw, clipId: 'sprint', zoneLabel: '3. Spring Approach', progressNorm, shooting: false, sliding: false, projectileX: null, projectileY: null };
  }
  // Segment 3: Bouncy Spring launch across chasm (10.7..14.6)
  if (x < 14.6) {
    const u = (x - 10.7) / 3.9;
    const y = Math.sin(u * Math.PI) * 3.85;
    return {
      x,
      y,
      facing,
      yaw,
      clipId: u < 0.55 ? 'jump_running' : 'long_fall',
      zoneLabel: '3. Spring Pad Launch!',
      progressNorm,
      shooting: false,
      sliding: false,
      projectileX: null,
      projectileY: null
    };
  }
  // Segment 4: Emerald Slide Pipe with fluid crouch-dip entry -> low slide -> athletic push-up exit (14.6..18.2)
  if (x < 15.35) {
    return {
      x,
      y: 0,
      facing,
      yaw,
      clipId: 'slide_enter',
      zoneLabel: '4. Emerald Pipe — Slide Entry',
      progressNorm,
      shooting: false,
      sliding: true,
      projectileX: null,
      projectileY: null
    };
  }
  if (x < 17.45) {
    return {
      x,
      y: 0,
      facing,
      yaw,
      clipId: 'slide_hold',
      zoneLabel: '4. Emerald Pipe Slide',
      progressNorm,
      shooting: false,
      sliding: true,
      projectileX: null,
      projectileY: null
    };
  }
  if (x < 18.2) {
    return {
      x,
      y: 0,
      facing,
      yaw,
      clipId: 'slide_exit',
      zoneLabel: '4. Emerald Pipe — Recovery',
      progressNorm,
      shooting: false,
      sliding: false,
      projectileX: null,
      projectileY: null
    };
  }
  // Segment 5: Run & Shoot blast at Enemy #2 (18.2..21.5)
  if (x < 21.5) {
    const u = (x - 18.2) / 3.3;
    const boltOffset = (u * 3.2) % 1;
    return {
      x,
      y: 0,
      facing,
      yaw,
      clipId: u < 0.72 ? 'run_shoot' : 'sprint',
      zoneLabel: '4. Run & Shoot Fire!',
      progressNorm,
      shooting: u < 0.72,
      sliding: false,
      projectileX: u < 0.72 ? x + 0.65 + boltOffset * 4.4 : null,
      projectileY: u < 0.72 ? 1.08 : null
    };
  }
  // Segment 6: Moving platforms canyon hop (21.5..26.7)
  if (x < 23.8) {
    const u = (x - 21.5) / 2.3;
    const y = u * 1.9 + Math.sin(u * Math.PI) * 1.1;
    return { x, y, facing, yaw, clipId: 'jump_running', zoneLabel: '5. Moving Platform', progressNorm, shooting: false, sliding: false, projectileX: null, projectileY: null };
  }
  if (x < 26.7) {
    const u = (x - 23.8) / 2.9;
    const y = 1.9 * (1 - u) + 1.2 * u + Math.sin(u * Math.PI) * 1.25;
    return { x, y, facing, yaw, clipId: u < 0.6 ? 'jump_running' : 'long_fall', zoneLabel: '5. Sky Canyon Leap', progressNorm, shooting: false, sliding: false, projectileX: null, projectileY: null };
  }
  // Segment 7: Finale Sprint & Shoot Gauntlet (26.7..29.6)
  if (x < 29.6) {
    const u = (x - 26.7) / 2.9;
    const boltOffset = (u * 2.5) % 1;
    return {
      x,
      y: 1.2,
      facing,
      yaw,
      clipId: 'sprint_shoot',
      zoneLabel: '6. Sprint & Shoot Gauntlet!',
      progressNorm,
      shooting: true,
      sliding: false,
      projectileX: x + 0.65 + boltOffset * 3.6,
      projectileY: 2.28
    };
  }
  // Segment 8: Goal Flagpole celebration (29.6..30.8)
  const u = (x - 29.6) / (GOAL_X - 29.6);
  const y = 1.2 + Math.min(0.45, u * 0.65);
  return {
    x: Math.min(GOAL_X - 0.2, x),
    y,
    facing,
    yaw,
    clipId: u > 0.55 ? 'wave' : 'sprint',
    zoneLabel: '7. Goal Flagpole!',
    progressNorm,
    shooting: false,
    sliding: false,
    projectileX: null,
    projectileY: null
  };
}

/**
 * Builds a sunlit Mediterranean stone-aqueduct & brass-conduit 2.5D side-scrolling platformer
 * & side-shooter test stage along the X axis (X: -2..32, Y: 0..6, Z = 0), enhanced with
 * procedural PBR CanvasTexture maps and styled using ModelScaper's active StyleConfig.
 */
export function buildSideScrollerLevel(style: StyleConfig): SideScrollerLevelHandle {
  const group = new THREE.Group();
  group.name = 'wonder_sidescroller_level';

  const mk = (
    geo: THREE.BufferGeometry,
    hex: string,
    opts: {
      metalness?: number;
      roughness?: number;
      emissive?: string;
      emissiveIntensity?: number;
      castShadow?: boolean;
      receiveShadow?: boolean;
      noOutline?: boolean;
    } = {}
  ): THREE.Mesh => {
    const mesh = new THREE.Mesh(geo, createStyledMaterial(hex, style, opts));
    mesh.castShadow = opts.castShadow ?? true;
    mesh.receiveShadow = opts.receiveShadow ?? true;
    if (!opts.noOutline) attachOutlineIfNeeded(mesh, style);
    return mesh;
  };

  const mkTex = (
    geo: THREE.BufferGeometry,
    texKind: ProceduralTextureKind,
    tintHex: string,
    opts: {
      repeatX?: number;
      repeatY?: number;
      bumpScale?: number;
      metalness?: number;
      roughness?: number;
      emissive?: string;
      emissiveIntensity?: number;
      castShadow?: boolean;
      receiveShadow?: boolean;
      noOutline?: boolean;
    } = {}
  ): THREE.Mesh => {
    const mat = createProceduralStyledMaterial(texKind, tintHex, style, {
      repeatX: opts.repeatX,
      repeatY: opts.repeatY,
      bumpScale: opts.bumpScale,
      metalness: opts.metalness,
      roughness: opts.roughness,
      emissive: opts.emissive,
      emissiveIntensity: opts.emissiveIntensity
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = opts.castShadow ?? true;
    mesh.receiveShadow = opts.receiveShadow ?? true;
    if (!opts.noOutline) attachOutlineIfNeeded(mesh, style);
    return mesh;
  };

  /** Reusable sculpted brass cogwheel emblem builder. */
  const buildBrassGear = (radius: number, thickness: number, teeth = 8, hubHex = '#fef08a'): THREE.Group => {
    const gear = new THREE.Group();
    const ring = mk(new THREE.TorusGeometry(radius * 0.68, radius * 0.24, 5, 12), '#f59e0b', {
      metalness: 0.72,
      roughness: 0.24,
      emissive: '#b45309',
      emissiveIntensity: 0.16,
      noOutline: true
    });
    ring.scale.set(1, 1, Math.max(0.35, thickness / (radius * 0.45)));
    gear.add(ring);

    const toothGeo = new THREE.BoxGeometry(radius * 0.26, radius * 0.34, thickness);
    for (let i = 0; i < teeth; i++) {
      const a = (i / teeth) * Math.PI * 2;
      const tooth = mk(toothGeo, '#fbbf24', {
        metalness: 0.7,
        roughness: 0.26,
        noOutline: true
      });
      tooth.position.set(Math.cos(a) * radius * 0.96, Math.sin(a) * radius * 0.96, 0);
      tooth.rotation.z = a - Math.PI / 2;
      gear.add(tooth);
    }

    const jewel = mk(new THREE.OctahedronGeometry(radius * 0.34, 0), hubHex, {
      emissive: '#fef08a',
      emissiveIntensity: 0.65,
      metalness: 0.35,
      roughness: 0.18,
      noOutline: true
    });
    jewel.scale.set(1, 1, 0.55);
    gear.add(jewel);
    return gear;
  };

  /** Builds a warm wrought-iron Mediterranean street lantern. */
  const buildStreetLantern = (height = 1.65): THREE.Group => {
    const lGroup = new THREE.Group();
    const base = mk(new THREE.CylinderGeometry(0.08, 0.12, 0.22, 8), '#334155', { metalness: 0.65, roughness: 0.4, noOutline: true });
    base.position.y = 0.11;
    const pole = mk(new THREE.CylinderGeometry(0.036, 0.048, height, 8), '#1e293b', { metalness: 0.7, roughness: 0.38, noOutline: true });
    pole.position.y = height * 0.5 + 0.12;
    const arm = mk(new THREE.BoxGeometry(0.36, 0.04, 0.04), '#1e293b', { metalness: 0.7, roughness: 0.38, noOutline: true });
    arm.position.set(0.16, height + 0.06, 0);
    const hood = mk(new THREE.ConeGeometry(0.14, 0.12, 6), '#334155', { metalness: 0.65, roughness: 0.35, noOutline: true });
    hood.position.set(0.3, height + 0.02, 0);
    const bulb = mk(new THREE.OctahedronGeometry(0.095, 0), '#fef3c7', {
      emissive: '#fbbf24',
      emissiveIntensity: 1.15,
      roughness: 0.15,
      castShadow: false,
      noOutline: true
    });
    bulb.position.set(0.3, height - 0.1, 0);
    lGroup.add(base, pole, arm, hood, bulb);
    return lGroup;
  };

  const initialPlatforms = createInitialPlatforms();
  const initialCoins = createInitialCoins();
  const initialSprings = createInitialSprings();
  const initialEnemies = createInitialEnemies();

  const platformMeshes = new Map<string, THREE.Group>();
  const coinMeshes = new Map<string, THREE.Group>();
  const springVisuals = new Map<string, { pad: THREE.Object3D; coil: THREE.Object3D }>();
  const enemyVisuals = new Map<
    string,
    { root: THREE.Group; body: THREE.Object3D; leftFoot: THREE.Object3D; rightFoot: THREE.Object3D; windupKey: THREE.Object3D }
  >();
  const spinningGears: { obj: THREE.Object3D; speed: number }[] = [];
  const swayingGrass: { obj: THREE.Object3D; phase: number; baseRotZ: number }[] = [];
  const wavingBanners: { obj: THREE.Object3D; phase: number }[] = [];

  // Shared low-poly foliage geometries to keep triangle count lean (<20k tris)
  const grassBladeGeo = new THREE.ConeGeometry(0.055, 0.24, 3);
  const flowerBudGeo = new THREE.OctahedronGeometry(0.058, 0);
  const ivyLeafGeo = new THREE.OctahedronGeometry(0.14, 0);
  const flowerPalette = ['#f43f5e', '#facc15', '#fffbeb', '#f472b6', '#fb923c'];

  // 0. Sunlit Cerulean-to-Golden Mediterranean Sky Backdrop (Z = -26, fog-free!)
  const skyTex = createSkyBackdropTexture();
  const skyMatParams: THREE.MeshBasicMaterialParameters = {
    color: skyTex ? '#ffffff' : '#60a5fa',
    fog: false,
    depthWrite: false
  };
  if (skyTex) skyMatParams.map = skyTex;
  const skyMat = new THREE.MeshBasicMaterial(skyMatParams);
  const skyBackdrop = new THREE.Mesh(new THREE.PlaneGeometry(108, 42), skyMat);
  skyBackdrop.position.set(15.0, 9.5, -26.0);
  skyBackdrop.renderOrder = -10;
  group.add(skyBackdrop);

  // Subtle floating golden sunlit dust motes across the viaduct
  const moteCount = 42;
  const moteBasePos = new Float32Array(moteCount * 3);
  const motePos = new Float32Array(moteCount * 3);
  for (let i = 0; i < moteCount; i++) {
    const mx = -1.5 + ((i * 3.73) % 34.5);
    const my = 0.6 + ((i * 1.91) % 5.4);
    const mz = -2.4 + ((i * 0.87) % 3.8);
    moteBasePos[i * 3] = mx;
    moteBasePos[i * 3 + 1] = my;
    moteBasePos[i * 3 + 2] = mz;
    motePos[i * 3] = mx;
    motePos[i * 3 + 1] = my;
    motePos[i * 3 + 2] = mz;
  }
  const moteGeo = new THREE.BufferGeometry();
  moteGeo.setAttribute('position', new THREE.BufferAttribute(motePos, 3));
  const motePoints = new THREE.Points(
    moteGeo,
    new THREE.PointsMaterial({
      color: '#fef08a',
      size: 0.13,
      transparent: true,
      opacity: 0.72,
      depthWrite: false
    })
  );
  group.add(motePoints);

  // 1. Build playable platforms along Z = 0 lane (exact physics dimensions & zero coplanar overlap)
  for (const p of initialPlatforms) {
    const pGroup = new THREE.Group();
    pGroup.name = `plat_${p.id}`;
    pGroup.position.set(p.x, p.y, 0);

    if (p.kind === 'ground') {
      const grassH = 0.14;
      const corniceH = 0.13;
      const topLayersH = grassH + corniceH; // 0.27
      const stoneH = Math.max(0.35, p.height - topLayersH);

      // Weathered sunlit cobblestone masonry foundation (Y: -p.height .. -0.27)
      const foundation = mkTex(
        new THREE.BoxGeometry(p.width, stoneH, 2.46),
        'cobblestone',
        '#f5efe6',
        {
          repeatX: Math.max(1, p.width / 1.55),
          repeatY: Math.max(0.5, stoneH / 1.35),
          bumpScale: 0.06,
          roughness: 0.84,
          metalness: 0.04
        }
      );
      foundation.position.set(0, -topLayersH - stoneH * 0.5, 0);
      pGroup.add(foundation);

      // Bevelled carved limestone cornice overhang (Y: -0.27 .. -0.14)
      const cornice = mkTex(
        new THREE.BoxGeometry(p.width + 0.14, corniceH, 2.62),
        'stoneAshlar',
        '#eee4d3',
        {
          repeatX: Math.max(1, p.width / 1.4),
          repeatY: 0.5,
          bumpScale: 0.04,
          roughness: 0.72,
          metalness: 0.05
        }
      );
      cornice.position.set(0, -grassH - corniceH * 0.5, 0);
      pGroup.add(cornice);

      // Lush sunlit grass-turf top lip (Y: -0.14 .. 0.0 -> exact walkable top surface!)
      const grass = mkTex(
        new THREE.BoxGeometry(p.width + 0.22, grassH, 2.74),
        'meadowGrass',
        '#ffffff',
        {
          repeatX: Math.max(1, p.width / 1.6),
          repeatY: 1.5,
          bumpScale: 0.05,
          roughness: 0.82,
          metalness: 0.02
        }
      );
      grass.position.set(0, -grassH * 0.5, 0);
      pGroup.add(grass);

      // Decorative cobblestone pilasters & recessed aqueduct arch bays on front face (offset cleanly >= 0.02m)
      const baySpacing = 2.6;
      const bayCount = Math.max(1, Math.floor((p.width - 0.8) / baySpacing));
      const actualSpan = (p.width - 0.9) / bayCount;
      for (let bi = 0; bi <= bayCount; bi++) {
        const px = -p.width * 0.5 + 0.45 + bi * actualSpan;
        const pier = mkTex(
          new THREE.BoxGeometry(0.32, stoneH - 0.04, 0.14),
          'stoneAshlar',
          '#e8decb',
          { repeatX: 0.5, repeatY: Math.max(0.5, stoneH / 1.2), roughness: 0.76, noOutline: true }
        );
        pier.position.set(px, -topLayersH - stoneH * 0.5, 1.24 + 0.05);
        pGroup.add(pier);

        // Recessed shadow arch alcove between piers on taller walls
        if (bi < bayCount && stoneH >= 0.95) {
          const midX = px + actualSpan * 0.5;
          const archW = Math.min(1.5, actualSpan - 0.56);
          const archH = Math.min(stoneH - 0.22, 1.45);
          const alcove = mk(new THREE.BoxGeometry(archW, archH, 0.04), '#3d352c', {
            roughness: 0.95,
            castShadow: false,
            noOutline: true
          });
          alcove.position.set(midX, -topLayersH - archH * 0.5 - 0.14, 1.252);
          pGroup.add(alcove);

          const keystone = mk(new THREE.BoxGeometry(0.24, 0.22, 0.12), '#f2e8d5', {
            roughness: 0.72,
            noOutline: true
          });
          keystone.position.set(midX, -topLayersH - 0.14, 1.295);
          pGroup.add(keystone);
        }
      }

      // Low carved stone parapet bollards along the rear edge (Z = -1.24, out of play lane)
      if (p.width >= 5.5) {
        const postCount = Math.floor(p.width / 2.8);
        for (let i = 0; i <= postCount; i++) {
          const bx = -p.width * 0.44 + (i / Math.max(1, postCount)) * (p.width * 0.88);
          const bollard = mkTex(new THREE.BoxGeometry(0.22, 0.42, 0.22), 'stoneAshlar', '#e6dcc8', {
            repeatX: 0.5,
            repeatY: 0.5,
            roughness: 0.78,
            noOutline: true
          });
          bollard.position.set(bx, 0.21, -1.23);
          const cap = mk(new THREE.BoxGeometry(0.28, 0.07, 0.28), '#f5ede0', { roughness: 0.7, noOutline: true });
          cap.position.set(bx, 0.45, -1.23);
          pGroup.add(bollard, cap);
        }
      }

      // 3D swaying grass blade tufts & tiny colorful wildflowers along front/back grass lips
      const tuftCount = Math.max(3, Math.floor(p.width * 0.85));
      for (let ti = 0; ti < tuftCount; ti++) {
        const tx = -p.width * 0.46 + (ti / Math.max(1, tuftCount - 1)) * (p.width * 0.92);
        const tz = ti % 2 === 0 ? 1.24 : -1.22;
        const tuft = new THREE.Group();
        tuft.position.set(tx, 0.01, tz);

        for (let b = 0; b < 3; b++) {
          const blade = mk(grassBladeGeo, b === 1 ? '#4ade80' : '#22c55e', {
            roughness: 0.75,
            castShadow: false,
            noOutline: true
          });
          blade.position.set((b - 1) * 0.06, 0.1, (b % 2) * 0.03);
          blade.rotation.z = (b - 1) * 0.32;
          tuft.add(blade);
        }

        if (ti % 3 === 0) {
          const flower = mk(flowerBudGeo, flowerPalette[ti % flowerPalette.length], {
            emissive: flowerPalette[ti % flowerPalette.length],
            emissiveIntensity: 0.18,
            roughness: 0.5,
            castShadow: false,
            noOutline: true
          });
          flower.position.set(0.05, 0.22, 0.02);
          tuft.add(flower);
        }

        pGroup.add(tuft);
        swayingGrass.push({ obj: tuft, phase: tx * 0.9 + ti * 0.7, baseRotZ: 0 });
      }
    } else if (p.id === 'sky_bonus') {
      // Wooden Sky Bonus Bridge: weathered timberPlanks deck + iron truss + rear guardrails + glowing end lanterns
      const deckH = 0.26;
      const beamH = p.height - deckH;
      const deck = mkTex(new THREE.BoxGeometry(p.width, deckH, 1.56), 'timberPlanks', '#f3dec4', {
        repeatX: 2.5,
        repeatY: 1.0,
        bumpScale: 0.055,
        roughness: 0.78
      });
      deck.position.set(0, -deckH * 0.5, 0);
      pGroup.add(deck);

      const underBeam = mk(new THREE.BoxGeometry(p.width - 0.16, beamH, 1.22), '#334155', {
        metalness: 0.65,
        roughness: 0.42
      });
      underBeam.position.set(0, -deckH - beamH * 0.5, 0);
      pGroup.add(underBeam);

      // Front brass rim plates with bolts (offset cleanly at Z = +0.80)
      const rimBar = mk(new THREE.BoxGeometry(p.width + 0.04, 0.08, 0.05), '#d97706', {
        metalness: 0.72,
        roughness: 0.3,
        noOutline: true
      });
      rimBar.position.set(0, -0.14, 0.805);
      pGroup.add(rimBar);

      // Rear wooden guardrail posts, horizontal rail, and twin glowing bridge lanterns
      const railPosts = 5;
      for (let i = 0; i < railPosts; i++) {
        const rx = -p.width * 0.46 + (i / (railPosts - 1)) * (p.width * 0.92);
        const isEnd = i === 0 || i === railPosts - 1;
        const postH = isEnd ? 0.98 : 0.76;
        const post = mkTex(new THREE.BoxGeometry(0.11, postH, 0.11), 'timberPlanks', '#e2c49e', {
          repeatX: 0.5,
          repeatY: 1,
          roughness: 0.8,
          noOutline: true
        });
        post.position.set(rx, postH * 0.5, -0.72);
        pGroup.add(post);

        const bolt = mk(new THREE.CylinderGeometry(0.025, 0.025, 0.15, 6), '#475569', {
          metalness: 0.75,
          roughness: 0.35,
          noOutline: true
        });
        bolt.rotation.x = Math.PI / 2;
        bolt.position.set(rx, 0.55, -0.72);
        pGroup.add(bolt);

        if (isEnd) {
          const cap = mk(new THREE.ConeGeometry(0.12, 0.12, 4), '#334155', { metalness: 0.6, roughness: 0.4, noOutline: true });
          cap.position.set(rx, postH + 0.22, -0.72);
          const lantern = mk(new THREE.BoxGeometry(0.14, 0.18, 0.14), '#fef3c7', {
            emissive: '#fbbf24',
            emissiveIntensity: 1.15,
            roughness: 0.18,
            castShadow: false,
            noOutline: true
          });
          lantern.position.set(rx, postH + 0.08, -0.72);
          pGroup.add(cap, lantern);
        }
      }
      const topRail = mkTex(new THREE.BoxGeometry(p.width * 0.94, 0.08, 0.09), 'timberPlanks', '#e8cba5', {
        repeatX: 2.5,
        repeatY: 0.5,
        roughness: 0.78,
        noOutline: true
      });
      topRail.position.set(0, 0.72, -0.72);
      pGroup.add(topRail);
    } else if (p.kind === 'brick') {
      // Crisp terracotta masonry brick block with stone/brass architectural lip trim
      const brick = mkTex(new THREE.BoxGeometry(p.width, p.height, 1.36), 'terracottaBrick', '#ffffff', {
        repeatX: Math.max(1, p.width / 0.85),
        repeatY: 1,
        bumpScale: 0.055,
        roughness: 0.78
      });
      brick.position.set(0, -p.height * 0.5, 0);
      pGroup.add(brick);

      // Non-overlapping top & bottom carved limestone/brass edge lips (offset by 0.025m)
      for (const ty of [-0.045, -p.height + 0.045]) {
        const lip = mk(new THREE.BoxGeometry(p.width + 0.05, 0.07, 1.41), '#d6c3a5', {
          roughness: 0.65,
          metalness: 0.15,
          noOutline: true
        });
        lip.position.set(0, ty, 0);
        pGroup.add(lip);
      }
    } else if (p.kind === 'wonder_block') {
      // Ornate Golden-Brass Wonder / Gear Block
      const block = mkTex(new THREE.BoxGeometry(p.width, p.height, 1.36), 'brassGearBlock', '#ffffff', {
        repeatX: 1,
        repeatY: 1,
        bumpScale: 0.05,
        metalness: 0.55,
        roughness: 0.34,
        emissive: '#d97706',
        emissiveIntensity: 0.2
      });
      block.position.set(0, -p.height * 0.5, 0);
      pGroup.add(block);

      // Gleaming chamfered brass edge trim bars (strictly non-overlapping corners)
      const trimMatOpts = { metalness: 0.78, roughness: 0.24, emissive: '#b45309', emissiveIntensity: 0.15, noOutline: true };
      const topTrim = mk(new THREE.BoxGeometry(p.width + 0.06, 0.07, 1.42), '#fde047', trimMatOpts);
      topTrim.position.set(0, -0.035, 0);
      const botTrim = mk(new THREE.BoxGeometry(p.width + 0.06, 0.07, 1.42), '#d97706', trimMatOpts);
      botTrim.position.set(0, -p.height + 0.035, 0);
      pGroup.add(topTrim, botTrim);

      // Rotating embossed 3D brass gear emblem on front face (Z = 0.72 -> 0.04m clear of 0.68 face)
      const gearEmblem = buildBrassGear(0.22, 0.05, 8, '#fffbeb');
      gearEmblem.position.set(0, -p.height * 0.5, 0.725);
      pGroup.add(gearEmblem);
      spinningGears.push({ obj: gearEmblem, speed: 1.55 });
    } else if (p.kind === 'moving_h' || p.kind === 'moving_v') {
      // Riveted brass-and-steel clockwork lift carriage
      const bodyTint = p.kind === 'moving_h' ? '#93c5fd' : '#c4b5fd';
      const glowHex = p.kind === 'moving_h' ? '#38bdf8' : '#fbbf24';
      const treadH = 0.09;
      const bodyH = p.height - treadH;

      const tread = mkTex(new THREE.BoxGeometry(p.width + 0.04, treadH, 1.6), 'timberPlanks', '#eed9b7', {
        repeatX: 1.5,
        repeatY: 1,
        roughness: 0.72
      });
      tread.position.set(0, -treadH * 0.5, 0);
      pGroup.add(tread);

      const carriage = mkTex(new THREE.BoxGeometry(p.width, bodyH, 1.54), 'rivetedConduit', bodyTint, {
        repeatX: 1.5,
        repeatY: 0.5,
        bumpScale: 0.045,
        metalness: 0.55,
        roughness: 0.36
      });
      carriage.position.set(0, -treadH - bodyH * 0.5, 0);
      pGroup.add(carriage);

      // Brass side trim bar on front face (offset cleanly by 0.025m)
      const rail = mk(new THREE.BoxGeometry(p.width + 0.06, 0.065, 0.05), '#f59e0b', {
        metalness: 0.78,
        roughness: 0.24,
        noOutline: true
      });
      rail.position.set(0, -treadH - bodyH * 0.5, 0.795);
      pGroup.add(rail);

      // Spinning brass clockwork side gears & glowing thruster nozzles underneath
      for (const sx of [-p.width * 0.36, p.width * 0.36]) {
        const sideGear = buildBrassGear(0.16, 0.045, 8, glowHex);
        sideGear.position.set(sx, -treadH - bodyH * 0.5, 0.845);
        pGroup.add(sideGear);
        spinningGears.push({ obj: sideGear, speed: sx < 0 ? 2.4 : -2.4 });

        const nozzle = mk(new THREE.CylinderGeometry(0.12, 0.16, 0.16, 10), '#475569', {
          metalness: 0.72,
          roughness: 0.32,
          noOutline: true
        });
        nozzle.position.set(sx, -p.height - 0.08, 0);
        const thrusterGlow = mk(new THREE.ConeGeometry(0.11, 0.22, 8), glowHex, {
          emissive: glowHex,
          emissiveIntensity: 1.0,
          castShadow: false,
          noOutline: true
        });
        thrusterGlow.rotation.x = Math.PI;
        thrusterGlow.position.set(sx, -p.height - 0.24, 0);
        pGroup.add(nozzle, thrusterGlow);
      }
    } else if (p.kind === 'pipe_overhead') {
      // Riveted cobalt-blue & brass-banded industrial conduit pipe
      const pipeY = -p.height * 0.5;
      const tube = mkTex(
        new THREE.CylinderGeometry(0.55, 0.55, p.width - 0.34, 22),
        'rivetedConduit',
        '#7dd3fc',
        {
          repeatX: 2,
          repeatY: 1.5,
          bumpScale: 0.05,
          metalness: 0.52,
          roughness: 0.36
        }
      );
      tube.rotation.z = Math.PI / 2;
      tube.position.set(0, pipeY, 0);
      pGroup.add(tube);

      // Central brass expansion band
      const midBand = mk(new THREE.CylinderGeometry(0.6, 0.6, 0.18, 22), '#d97706', {
        metalness: 0.78,
        roughness: 0.26,
        noOutline: true
      });
      midBand.rotation.z = Math.PI / 2;
      midBand.position.set(0, pipeY, 0);
      pGroup.add(midBand);

      // End flanged brass collars + perimeter bolt studs + dark slatted intake grates + rear mounting brackets
      const boltGeo = new THREE.CylinderGeometry(0.032, 0.032, 0.08, 6);
      for (const side of [-1, 1] as const) {
        const ex = side * (p.width * 0.5 - 0.14);
        const flange = mk(new THREE.CylinderGeometry(0.66, 0.66, 0.24, 22), '#eab308', {
          metalness: 0.78,
          roughness: 0.26
        });
        flange.rotation.z = Math.PI / 2;
        flange.position.set(ex, pipeY, 0);
        pGroup.add(flange);

        // 8 bolt studs around flange rim
        for (let bi = 0; bi < 8; bi++) {
          const ang = (bi / 8) * Math.PI * 2;
          const stud = mk(boltGeo, '#fef08a', { metalness: 0.82, roughness: 0.22, noOutline: true });
          stud.rotation.z = Math.PI / 2;
          stud.position.set(ex + side * 0.125, pipeY + Math.sin(ang) * 0.58, Math.cos(ang) * 0.58);
          pGroup.add(stud);
        }

        // Dark recessed intake backing + slatted grate bars inside pipe opening
        const grateBack = mk(new THREE.CylinderGeometry(0.49, 0.49, 0.04, 18), '#0f172a', {
          roughness: 0.9,
          castShadow: false,
          noOutline: true
        });
        grateBack.rotation.z = Math.PI / 2;
        grateBack.position.set(ex + side * 0.11, pipeY, 0);
        pGroup.add(grateBack);

        for (let s = -2; s <= 2; s++) {
          const slat = mk(new THREE.BoxGeometry(0.04, 0.05, Math.sqrt(Math.max(0.05, 0.46 * 0.46 - (s * 0.16) ** 2)) * 1.9), '#334155', {
            metalness: 0.65,
            roughness: 0.38,
            noOutline: true
          });
          slat.position.set(ex + side * 0.14, pipeY + s * 0.16, 0);
          pGroup.add(slat);
        }

        // Stone-and-iron rear mounting stanchion tucked cleanly at Z = -1.25 (play lane 100% clear!)
        const stanchionX = side * (p.width * 0.36);
        const stoneBase = mkTex(new THREE.BoxGeometry(0.44, 0.55, 0.42), 'cobblestone', '#e8decb', {
          repeatX: 0.5,
          repeatY: 0.5,
          roughness: 0.85,
          noOutline: true
        });
        stoneBase.position.set(stanchionX, -p.height - 0.78, -1.25);
        const ironPost = mk(new THREE.BoxGeometry(0.24, 1.9, 0.24), '#334155', {
          metalness: 0.68,
          roughness: 0.38,
          noOutline: true
        });
        ironPost.position.set(stanchionX, -1.2, -1.25);
        const bracketArm = mk(new THREE.BoxGeometry(0.26, 0.22, 1.1), '#475569', {
          metalness: 0.68,
          roughness: 0.38,
          noOutline: true
        });
        bracketArm.position.set(stanchionX, pipeY, -0.72);
        pGroup.add(stoneBase, ironPost, bracketArm);
      }

      // Golden slide-indicator bar along front lower lip (offset cleanly at Z = +0.64)
      const slideBar = mk(new THREE.BoxGeometry(p.width * 0.64, 0.08, 0.07), '#facc15', {
        emissive: '#f59e0b',
        emissiveIntensity: 0.65,
        metalness: 0.5,
        roughness: 0.25,
        noOutline: true
      });
      slideBar.position.set(0, -p.height + 0.12, 0.62);
      pGroup.add(slideBar);

      // Draped lush ivy vines & tiny blossoms hanging off upper/rear pipe edge
      for (let v = 0; v < 7; v++) {
        const vx = -p.width * 0.38 + v * (p.width * 0.125);
        const leaf = mk(ivyLeafGeo, v % 2 === 0 ? '#16a34a' : '#22c55e', {
          roughness: 0.75,
          castShadow: false,
          noOutline: true
        });
        leaf.scale.set(1.1, 1.35, 0.7);
        leaf.position.set(vx, pipeY + 0.42 - (v % 3) * 0.14, v % 2 === 0 ? 0.48 : -0.52);
        pGroup.add(leaf);
        if (v % 3 === 1) {
          const bloom = mk(flowerBudGeo, '#f472b6', {
            emissive: '#ec4899',
            emissiveIntensity: 0.25,
            castShadow: false,
            noOutline: true
          });
          bloom.position.set(vx + 0.06, pipeY + 0.34, 0.56);
          pGroup.add(bloom);
        }
      }
    } else if (p.kind === 'goal_pedestal') {
      // Carved cobblestone & gleaming brass-trimmed victory pedestal
      const pedBase = mkTex(new THREE.BoxGeometry(p.width, p.height - 0.1, 1.8), 'cobblestone', '#f3eadc', {
        repeatX: 1.5,
        repeatY: 0.5,
        roughness: 0.78
      });
      pedBase.position.set(0, -0.1 - (p.height - 0.1) * 0.5, 0);
      const pedCap = mk(new THREE.BoxGeometry(p.width + 0.12, 0.1, 1.92), '#eab308', {
        metalness: 0.75,
        roughness: 0.26,
        emissive: '#b45309',
        emissiveIntensity: 0.18
      });
      pedCap.position.set(0, -0.05, 0);
      pGroup.add(pedBase, pedCap);
    }

    group.add(pGroup);
    platformMeshes.set(p.id, pGroup);
  }

  // 2. Embossed Golden Medallion Coins (bevelled rim + recessed disc + raised crest)
  const coinRimGeo = new THREE.TorusGeometry(0.24, 0.044, 6, 12);
  const coinDiscGeo = new THREE.CylinderGeometry(0.22, 0.22, 0.046, 12);
  const coinCrestGeo = new THREE.OctahedronGeometry(0.11, 0);
  for (const c of initialCoins) {
    const cGroup = new THREE.Group();
    cGroup.name = c.id;
    cGroup.position.set(c.x, c.y, 0);

    const rim = mk(coinRimGeo, '#facc15', {
      emissive: '#d97706',
      emissiveIntensity: 0.35,
      metalness: 0.78,
      roughness: 0.2
    });
    const disc = mk(coinDiscGeo, '#eab308', {
      emissive: '#b45309',
      emissiveIntensity: 0.3,
      metalness: 0.68,
      roughness: 0.26,
      noOutline: true
    });
    disc.rotation.x = Math.PI / 2;
    const crest = mk(coinCrestGeo, '#fef9c3', {
      emissive: '#fde047',
      emissiveIntensity: 0.6,
      metalness: 0.5,
      roughness: 0.18,
      noOutline: true
    });
    crest.scale.set(0.85, 1.18, 0.52);

    cGroup.add(rim, disc, crest);
    group.add(cGroup);
    coinMeshes.set(c.id, cGroup);
  }

  // 3. Cast-Iron, Spiral Brass Coil & Crimson Leather Spring Pad
  for (const sp of initialSprings) {
    const spGroup = new THREE.Group();
    spGroup.name = sp.id;
    spGroup.position.set(sp.x, sp.y, 0);

    const base = mk(new THREE.BoxGeometry(sp.width, 0.13, 1.02), '#334155', {
      metalness: 0.68,
      roughness: 0.38
    });
    base.position.set(0, 0.065, 0);
    spGroup.add(base);

    // 4 brass corner anchor bolts
    for (const bx of [-sp.width * 0.4, sp.width * 0.4]) {
      for (const bz of [-0.4, 0.4]) {
        const bolt = mk(new THREE.CylinderGeometry(0.036, 0.036, 0.05, 6), '#f59e0b', {
          metalness: 0.8,
          roughness: 0.25,
          noOutline: true
        });
        bolt.position.set(bx, 0.145, bz);
        spGroup.add(bolt);
      }
    }

    // Stacked spiral brass torus coils inside coilGroup (pivot at base Y = 0.13)
    const coilGroup = new THREE.Group();
    coilGroup.position.set(0, 0.13, 0);
    const piston = mk(new THREE.CylinderGeometry(0.09, 0.11, 0.32, 10), '#475569', {
      metalness: 0.72,
      roughness: 0.32,
      noOutline: true
    });
    piston.position.set(0, 0.16, 0);
    coilGroup.add(piston);

    for (let r = 0; r < 3; r++) {
      const ring = mk(new THREE.TorusGeometry(0.29, 0.044, 8, 18), '#facc15', {
        metalness: 0.82,
        roughness: 0.2,
        emissive: '#b45309',
        emissiveIntensity: 0.18,
        noOutline: true
      });
      ring.rotation.x = Math.PI / 2;
      ring.rotation.y = r * 0.35;
      ring.position.set(0, 0.06 + r * 0.1, 0);
      coilGroup.add(ring);
    }
    spGroup.add(coilGroup);

    // Crimson leather-and-brass cushion top
    const padGroup = new THREE.Group();
    padGroup.position.set(0, 0.46, 0);
    const brassCollar = mk(new THREE.BoxGeometry(sp.width + 0.08, 0.07, 1.08), '#d97706', {
      metalness: 0.78,
      roughness: 0.24
    });
    brassCollar.position.set(0, -0.02, 0);
    const cushion = mk(new THREE.BoxGeometry(sp.width + 0.02, 0.12, 1.02), '#dc2626', {
      emissive: '#991b1b',
      emissiveIntensity: 0.32,
      roughness: 0.48
    });
    cushion.position.set(0, 0.065, 0);
    const topBoss = mk(new THREE.CylinderGeometry(0.18, 0.21, 0.03, 12), '#fde047', {
      metalness: 0.75,
      roughness: 0.22,
      noOutline: true
    });
    topBoss.position.set(0, 0.14, 0);
    padGroup.add(brassCollar, cushion, topBoss);
    spGroup.add(padGroup);

    group.add(spGroup);
    springVisuals.set(sp.id, { pad: padGroup, coil: coilGroup });
  }

  // 4. Stylized Steampunk / Clockwork Patrolling Critters (brass helmet, goggles, spinning wind-up key)
  for (const e of initialEnemies) {
    const eGroup = new THREE.Group();
    eGroup.name = e.id;
    eGroup.position.set(e.x, e.y, 0);

    const isCaptain = e.maxHp > 1;
    const bodyGroup = new THREE.Group();
    bodyGroup.position.set(0, 0.56, 0);

    // Riveted brass/copper armored dome chassis
    const dome = mk(new THREE.SphereGeometry(0.41, 14, 12), isCaptain ? '#d97706' : '#dc2626', {
      metalness: 0.52,
      roughness: 0.34,
      emissive: isCaptain ? '#92400e' : '#7f1d1d',
      emissiveIntensity: 0.18
    });
    dome.scale.set(1.06, 0.94, 0.94);
    bodyGroup.add(dome);

    // Dark iron riveted belt rim around chassis equator
    const belt = mk(new THREE.CylinderGeometry(0.44, 0.44, 0.11, 14), '#334155', {
      metalness: 0.72,
      roughness: 0.35,
      noOutline: true
    });
    belt.position.set(0, -0.08, 0);
    bodyGroup.add(belt);

    // Brass-rimmed steampunk goggles & expressive eyes facing +X
    const strap = mk(new THREE.TorusGeometry(0.41, 0.032, 6, 16), '#451a03', { roughness: 0.7, noOutline: true });
    strap.rotation.x = Math.PI / 2;
    strap.position.set(0, 0.1, 0);
    bodyGroup.add(strap);

    for (const ez of [-0.145, 0.145]) {
      const bezel = mk(new THREE.CylinderGeometry(0.125, 0.125, 0.08, 12), '#f59e0b', {
        metalness: 0.8,
        roughness: 0.24,
        noOutline: true
      });
      bezel.rotation.z = Math.PI / 2;
      bezel.position.set(0.35, 0.11, ez);

      const lens = mk(new THREE.SphereGeometry(0.095, 10, 8), isCaptain ? '#fef08a' : '#e0f2fe', {
        emissive: isCaptain ? '#facc15' : '#38bdf8',
        emissiveIntensity: 0.55,
        roughness: 0.15,
        noOutline: true
      });
      lens.position.set(0.37, 0.11, ez);

      const pupil = mk(new THREE.SphereGeometry(0.048, 8, 8), '#0f172a', { noOutline: true });
      pupil.position.set(0.45, 0.11, ez);
      bodyGroup.add(bezel, lens, pupil);
    }

    // Captain brass crown/chimney vs trooper brass pressure gauge
    if (isCaptain) {
      const crown = mk(new THREE.CylinderGeometry(0.18, 0.24, 0.22, 6), '#facc15', {
        metalness: 0.78,
        roughness: 0.24,
        emissive: '#b45309',
        emissiveIntensity: 0.25
      });
      crown.position.set(0, 0.44, 0);
      bodyGroup.add(crown);
    } else {
      const stem = mk(new THREE.CylinderGeometry(0.035, 0.045, 0.16, 8), '#94a3b8', { metalness: 0.7, noOutline: true });
      stem.position.set(0, 0.42, 0);
      const bulb = mk(new THREE.SphereGeometry(0.09, 8, 8), '#fde047', {
        emissive: '#f59e0b',
        emissiveIntensity: 0.65,
        noOutline: true
      });
      bulb.position.set(0, 0.53, 0);
      bodyGroup.add(stem, bulb);
    }

    // Spinning brass wind-up key on back (-X side)
    const windupKey = new THREE.Group();
    windupKey.position.set(-0.44, 0.04, 0);
    const keyShaft = mk(new THREE.CylinderGeometry(0.032, 0.032, 0.22, 8), '#eab308', {
      metalness: 0.82,
      roughness: 0.22,
      noOutline: true
    });
    keyShaft.rotation.z = Math.PI / 2;
    keyShaft.position.set(-0.08, 0, 0);
    const loopTop = mk(new THREE.TorusGeometry(0.1, 0.028, 6, 12), '#facc15', {
      metalness: 0.82,
      roughness: 0.22,
      noOutline: true
    });
    loopTop.rotation.y = Math.PI / 2;
    loopTop.position.set(-0.22, 0.095, 0);
    const loopBot = mk(new THREE.TorusGeometry(0.1, 0.028, 6, 12), '#facc15', {
      metalness: 0.82,
      roughness: 0.22,
      noOutline: true
    });
    loopBot.rotation.y = Math.PI / 2;
    loopBot.position.set(-0.22, -0.095, 0);
    windupKey.add(keyShaft, loopTop, loopBot);
    bodyGroup.add(windupKey);
    eGroup.add(bodyGroup);

    // Sturdy riveted leather-and-iron boots
    const makeBoot = (zPos: number, xPos: number) => {
      const boot = new THREE.Group();
      boot.position.set(xPos, 0.1, zPos);
      const upper = mk(new THREE.BoxGeometry(0.28, 0.16, 0.22), '#451a03', { roughness: 0.72 });
      const sole = mk(new THREE.BoxGeometry(0.31, 0.05, 0.24), '#334155', { metalness: 0.65, roughness: 0.4, noOutline: true });
      sole.position.y = -0.075;
      boot.add(upper, sole);
      return boot;
    };
    const leftFoot = makeBoot(-0.18, 0.1);
    const rightFoot = makeBoot(0.18, -0.1);
    eGroup.add(leftFoot, rightFoot);

    group.add(eGroup);
    enemyVisuals.set(e.id, { root: eGroup, body: bodyGroup, leftFoot, rightFoot, windupKey });
  }

  // 5. Goal Flagpole & Miniature Mediterranean Aqueduct Castle Arch at X = GOAL_X
  const flagGroup = new THREE.Group();
  flagGroup.name = 'goal_flagpole';
  flagGroup.position.set(GOAL_X, 1.65, 0);

  const pole = mk(new THREE.CylinderGeometry(0.07, 0.088, 4.15, 12), '#e2e8f0', {
    metalness: 0.75,
    roughness: 0.22
  });
  pole.position.set(0, 2.075, 0);
  flagGroup.add(pole);

  for (const cy of [0.15, 1.5, 2.9, 4.05]) {
    const collar = mk(new THREE.TorusGeometry(0.1, 0.032, 6, 12), '#f59e0b', {
      metalness: 0.82,
      roughness: 0.22,
      noOutline: true
    });
    collar.rotation.x = Math.PI / 2;
    collar.position.set(0, cy, 0);
    flagGroup.add(collar);
  }

  const finial = buildBrassGear(0.3, 0.08, 8, '#fef08a');
  finial.position.set(0, 4.35, 0);
  flagGroup.add(finial);

  const starRing = mk(new THREE.TorusGeometry(0.45, 0.048, 8, 20), '#facc15', {
    emissive: '#f59e0b',
    emissiveIntensity: 0.55,
    metalness: 0.8,
    roughness: 0.2
  });
  starRing.position.set(0, 4.35, 0);
  flagGroup.add(starRing);

  // Crimson-and-gold royal pennant banner
  const pennant = new THREE.Group();
  pennant.position.set(0, 3.55, 0);
  const bannerCloth = mk(new THREE.BoxGeometry(1.24, 0.7, 0.06), '#b91c1c', {
    emissive: '#991b1b',
    emissiveIntensity: 0.3,
    roughness: 0.65
  });
  bannerCloth.position.set(-0.66, 0, 0);
  const goldTrimTop = mk(new THREE.BoxGeometry(1.26, 0.08, 0.08), '#facc15', {
    metalness: 0.7,
    roughness: 0.28,
    noOutline: true
  });
  goldTrimTop.position.set(-0.66, 0.32, 0);
  const goldTrimBot = mk(new THREE.BoxGeometry(1.26, 0.08, 0.08), '#facc15', {
    metalness: 0.7,
    roughness: 0.28,
    noOutline: true
  });
  goldTrimBot.position.set(-0.66, -0.32, 0);
  const bannerCrest = mk(new THREE.OctahedronGeometry(0.16, 0), '#fef08a', {
    emissive: '#fde047',
    emissiveIntensity: 0.55,
    noOutline: true
  });
  bannerCrest.scale.set(1, 1, 0.45);
  bannerCrest.position.set(-0.66, 0, 0.05);
  pennant.add(bannerCloth, goldTrimTop, goldTrimBot, bannerCrest);
  flagGroup.add(pennant);
  group.add(flagGroup);

  // Decorative Miniature Castle Archway behind GOAL_X (Z = -1.95, cleanly behind play lane)
  const castleGroup = new THREE.Group();
  castleGroup.position.set(GOAL_X + 0.45, 1.2, -1.95);
  for (const tx of [-1.25, 1.25]) {
    const tower = mkTex(new THREE.CylinderGeometry(0.52, 0.58, 3.3, 12), 'cobblestone', '#f0e6d2', {
      repeatX: 2,
      repeatY: 2.5,
      roughness: 0.82
    });
    tower.position.set(tx, 1.65, 0);
    const roof = mkTex(new THREE.ConeGeometry(0.68, 1.15, 12), 'terracottaBrick', '#ffffff', {
      repeatX: 2,
      repeatY: 1.5,
      roughness: 0.75
    });
    roof.position.set(tx, 3.85, 0);
    const spire = mk(new THREE.SphereGeometry(0.1, 8, 8), '#facc15', { metalness: 0.8, roughness: 0.22, noOutline: true });
    spire.position.set(tx, 4.46, 0);
    castleGroup.add(tower, roof, spire);
  }
  const gateWall = mkTex(new THREE.BoxGeometry(2.1, 2.7, 0.7), 'stoneAshlar', '#ece2ce', {
    repeatX: 2,
    repeatY: 2,
    roughness: 0.8
  });
  gateWall.position.set(0, 1.35, 0);
  const archVoid = mk(new THREE.BoxGeometry(1.15, 1.85, 0.1), '#1c1917', { roughness: 0.95, castShadow: false, noOutline: true });
  archVoid.position.set(0, 0.92, 0.34);
  const archKeystone = mk(new THREE.BoxGeometry(0.32, 0.3, 0.16), '#f5ede0', { roughness: 0.7, noOutline: true });
  archKeystone.position.set(0, 1.98, 0.38);
  castleGroup.add(gateWall, archVoid, archKeystone);
  for (let b = -2; b <= 2; b++) {
    const bar = mk(new THREE.CylinderGeometry(0.025, 0.025, 1.8, 6), '#334155', { metalness: 0.7, noOutline: true });
    bar.position.set(b * 0.22, 0.92, 0.39);
    castleGroup.add(bar);
  }
  group.add(castleGroup);

  // 6. Glowing Side-Shooter Energy Bolt Pool
  const boltCoreGeo = new THREE.CapsuleGeometry(0.11, 0.34, 3, 8);
  const boltHaloGeo = new THREE.OctahedronGeometry(0.19, 1);
  const boltPool: THREE.Group[] = [];
  for (let i = 0; i < MAX_PROJECTILES; i++) {
    const bolt = new THREE.Group();
    bolt.visible = false;
    const core = mk(boltCoreGeo, '#e0f2fe', {
      emissive: '#38bdf8',
      emissiveIntensity: 1.25,
      castShadow: false,
      noOutline: true
    });
    core.rotation.z = Math.PI / 2;
    const halo = mk(boltHaloGeo, '#22d3ee', {
      emissive: '#06b6d4',
      emissiveIntensity: 0.85,
      castShadow: false,
      noOutline: true
    });
    halo.scale.set(1.5, 0.82, 0.82);
    bolt.add(core, halo);
    group.add(bolt);
    boltPool.push(bolt);
  }

  // 7. Lush Layered Parallax Mediterranean Aqueduct Scenery (Z = -1.25 to -18)

  // 7a. Warm wrought-iron street lanterns along rear platform edges (Z = -1.25)
  const lanternCoords: [number, number][] = [
    [1.1, 0],
    [6.1, 0.9],
    [14.7, 0],
    [20.2, 0],
    [27.4, 1.2]
  ];
  for (const [lx, ly] of lanternCoords) {
    const lantern = buildStreetLantern(1.65);
    lantern.position.set(lx, ly, -1.24);
    group.add(lantern);
  }

  // 7b. Shimmering Turquoise River/Canal Water Plane below Y = -1.45
  const waterPBR = getWaterRipplePBR(16, 7);
  const waterMat = createStyledMaterial('#38bdf8', style, {
    roughness: 0.16,
    metalness: 0.28,
    emissive: '#0284c7',
    emissiveIntensity: 0.18
  });
  applyPBRToMaterial(waterMat, waterPBR, 0.04);
  const waterPlane = new THREE.Mesh(new THREE.PlaneGeometry(66, 26), waterMat);
  waterPlane.rotation.x = -Math.PI / 2;
  waterPlane.position.set(15.0, -1.48, -9.5);
  waterPlane.receiveShadow = true;
  group.add(waterPlane);

  // 7c. Grand Multi-Arch Limestone Aqueduct Viaduct spanning midground (Z = -6.5)
  const aqueductGroup = new THREE.Group();
  aqueductGroup.position.set(0, 0, -6.5);
  const archSpan = 5.4;
  const startPierX = -4.2;
  const archCount = 7;

  // Continuous upper aqueduct channel & stone cornice
  const aquaLen = archSpan * archCount + 1.4;
  const aquaCenterX = startPierX + (archSpan * archCount) * 0.5;
  const upperChannel = mkTex(new THREE.BoxGeometry(aquaLen, 1.15, 1.65), 'stoneAshlar', '#f1e6d2', {
    repeatX: 16,
    repeatY: 1,
    roughness: 0.82,
    castShadow: false,
    noOutline: true
  });
  upperChannel.position.set(aquaCenterX, 5.15, 0);
  const upperCornice = mk(new THREE.BoxGeometry(aquaLen + 0.3, 0.24, 1.9), '#f8f1e3', {
    roughness: 0.74,
    castShadow: false,
    noOutline: true
  });
  upperCornice.position.set(aquaCenterX, 5.82, 0);
  aqueductGroup.add(upperChannel, upperCornice);

  for (let i = 0; i <= archCount; i++) {
    const px = startPierX + i * archSpan;
    // Sturdy limestone aqueduct pier rising from canal
    const pier = mkTex(new THREE.BoxGeometry(1.25, 6.2, 1.6), 'cobblestone', '#ede1cc', {
      repeatX: 1,
      repeatY: 4,
      roughness: 0.85,
      castShadow: false,
      noOutline: true
    });
    pier.position.set(px, 1.5, 0);
    const pierPlinth = mk(new THREE.BoxGeometry(1.5, 0.55, 1.85), '#d9ccb6', {
      roughness: 0.88,
      castShadow: false,
      noOutline: true
    });
    pierPlinth.position.set(px, -1.25, 0);
    const pierCap = mk(new THREE.BoxGeometry(1.48, 0.24, 1.82), '#f5ecdc', {
      roughness: 0.75,
      castShadow: false,
      noOutline: true
    });
    pierCap.position.set(px, 3.05, 0);
    aqueductGroup.add(pier, pierPlinth, pierCap);

    // Hanging crimson-and-gold royal banners on alternating piers
    if (i % 2 === 1) {
      const bannerHolder = new THREE.Group();
      bannerHolder.position.set(px, 4.45, 0.88);
      const rod = mk(new THREE.CylinderGeometry(0.035, 0.035, 1.05, 6), '#f59e0b', {
        metalness: 0.75,
        castShadow: false,
        noOutline: true
      });
      rod.rotation.z = Math.PI / 2;
      const cloth = mk(new THREE.BoxGeometry(0.84, 2.05, 0.05), '#b91c1c', {
        roughness: 0.7,
        castShadow: false,
        noOutline: true
      });
      cloth.position.set(0, -1.04, 0);
      const stripe = mk(new THREE.BoxGeometry(0.2, 2.02, 0.07), '#facc15', {
        metalness: 0.5,
        roughness: 0.35,
        castShadow: false,
        noOutline: true
      });
      stripe.position.set(0, -1.04, 0.01);
      bannerHolder.add(rod, cloth, stripe);
      aqueductGroup.add(bannerHolder);
      wavingBanners.push({ obj: bannerHolder, phase: i * 1.1 });
    }

    // Climbing ivy clusters & flowering pink bougainvillea vines on aqueduct piers
    if (i % 2 === 0) {
      for (let v = 0; v < 5; v++) {
        const ivy = mk(ivyLeafGeo, v % 2 === 0 ? '#15803d' : '#22c55e', {
          roughness: 0.78,
          castShadow: false,
          noOutline: true
        });
        ivy.scale.set(2.2, 2.1, 1.1);
        ivy.position.set(px + (v % 2 === 0 ? 0.45 : -0.45), 2.1 + v * 0.65, 0.85);
        aqueductGroup.add(ivy);

        if (v >= 2) {
          const boug = mk(ivyLeafGeo, v % 2 === 0 ? '#ec4899' : '#f472b6', {
            emissive: '#db2777',
            emissiveIntensity: 0.16,
            roughness: 0.65,
            castShadow: false,
            noOutline: true
          });
          boug.scale.set(1.4, 1.35, 0.9);
          boug.position.set(px + (v % 2 === 0 ? 0.56 : -0.52), 2.35 + v * 0.65, 0.96);
          aqueductGroup.add(boug);
        }
      }
    }

    // Semicircular limestone arch ring & carved keystone between piers
    if (i < archCount) {
      const archX = px + archSpan * 0.5;
      const archRing = mkTex(
        new THREE.TorusGeometry(2.08, 0.38, 6, 12, Math.PI),
        'stoneAshlar',
        '#efe4cf',
        { repeatX: 3, repeatY: 0.5, roughness: 0.8, castShadow: false, noOutline: true }
      );
      archRing.position.set(archX, 2.85, 0);
      archRing.scale.set(1, 0.85, 1.9);
      const ks = mk(new THREE.BoxGeometry(0.46, 0.52, 1.72), '#faf3e4', {
        roughness: 0.72,
        castShadow: false,
        noOutline: true
      });
      ks.position.set(archX, 4.72, 0);
      aqueductGroup.add(archRing, ks);
    }
  }

  // Cascading white-blue waterfall curtain pouring from aqueduct arch #3 into the canal
  const waterfallX = startPierX + archSpan * 3.1;
  const waterfallMat = createStyledMaterial('#bae6fd', style, {
    emissive: '#38bdf8',
    emissiveIntensity: 0.35,
    roughness: 0.2
  });
  applyPBRToMaterial(waterfallMat, waterPBR, 0.03);
  const waterfallCurtain = new THREE.Mesh(new THREE.BoxGeometry(1.55, 6.45, 0.22), waterfallMat);
  waterfallCurtain.position.set(waterfallX, 1.78, 0.45);
  aqueductGroup.add(waterfallCurtain);

  const waterfallFoam = mk(new THREE.TorusGeometry(0.95, 0.22, 6, 12), '#f0f9ff', {
    emissive: '#e0f2fe',
    emissiveIntensity: 0.45,
    roughness: 0.5,
    castShadow: false,
    noOutline: true
  });
  waterfallFoam.rotation.x = Math.PI / 2;
  waterfallFoam.position.set(waterfallX, -1.35, 0.55);
  aqueductGroup.add(waterfallFoam);
  group.add(aqueductGroup);

  // 7d. Sunlit Distant Mediterranean Cypress Hills, Turning Windmill & Red-Roofed Village Towers (Z = -11..-17)
  const hillSpecs: [number, number, number, string][] = [
    [-2.5, 5.4, -12.5, '#65a30d'],
    [9.0, 6.2, -14.5, '#4d7c0f'],
    [21.5, 5.8, -13.8, '#65a30d'],
    [34.5, 6.6, -15.2, '#84cc16']
  ];
  for (const [hx, hr, hz, hex] of hillSpecs) {
    const hill = mk(new THREE.SphereGeometry(hr, 12, 7, 0, Math.PI * 2, 0, Math.PI * 0.5), hex, {
      roughness: 0.88,
      castShadow: false,
      noOutline: true
    });
    hill.scale.set(1.65, 0.92, 0.5);
    hill.position.set(hx, -1.6, hz);
    group.add(hill);
  }

  // Tall slender Mediterranean Cypress trees scattered on midground hills
  const cypressCoords: [number, number, number][] = [
    [-1.2, 1.4, -10.4],
    [1.8, 1.8, -11.2],
    [14.2, 2.0, -11.5],
    [16.0, 1.7, -11.0],
    [25.6, 2.2, -11.6],
    [27.4, 1.8, -11.1]
  ];
  for (const [cx, cy, cz] of cypressCoords) {
    const trunk = mk(new THREE.CylinderGeometry(0.09, 0.14, 0.9, 6), '#78350f', { castShadow: false, noOutline: true });
    trunk.position.set(cx, cy, cz);
    const foliage = mk(new THREE.ConeGeometry(0.42, 2.35, 7), '#166534', { roughness: 0.85, castShadow: false, noOutline: true });
    foliage.position.set(cx, cy + 1.45, cz);
    group.add(trunk, foliage);
  }

  // Turning Wooden Mediterranean Windmill on sunlit hillside (X = 5.4, Z = -13.2)
  const windmillGroup = new THREE.Group();
  windmillGroup.position.set(5.4, 2.6, -13.2);
  const millTower = mkTex(new THREE.CylinderGeometry(0.75, 1.15, 3.8, 12), 'stoneAshlar', '#f6efe2', {
    repeatX: 2,
    repeatY: 3,
    roughness: 0.84,
    castShadow: false,
    noOutline: true
  });
  millTower.position.y = 1.9;
  const millCap = mkTex(new THREE.ConeGeometry(0.95, 1.05, 12), 'terracottaBrick', '#ffffff', {
    repeatX: 2,
    repeatY: 1,
    roughness: 0.78,
    castShadow: false,
    noOutline: true
  });
  millCap.position.y = 4.25;
  windmillGroup.add(millTower, millCap);

  const windmillSails = new THREE.Group();
  windmillSails.position.set(0, 3.55, 0.88);
  const millHub = mk(new THREE.CylinderGeometry(0.16, 0.18, 0.34, 8), '#78350f', { castShadow: false, noOutline: true });
  millHub.rotation.x = Math.PI / 2;
  windmillSails.add(millHub);
  for (let s = 0; s < 4; s++) {
    const sailArm = new THREE.Group();
    sailArm.rotation.z = (s * Math.PI) / 2;
    const spar = mk(new THREE.BoxGeometry(0.12, 2.4, 0.08), '#78350f', { castShadow: false, noOutline: true });
    spar.position.set(0, 1.2, 0);
    const cloth = mk(new THREE.BoxGeometry(0.54, 1.85, 0.03), '#fef3c7', { roughness: 0.85, castShadow: false, noOutline: true });
    cloth.position.set(0.28, 1.38, 0.04);
    sailArm.add(spar, cloth);
    windmillSails.add(sailArm);
  }
  windmillGroup.add(windmillSails);
  group.add(windmillGroup);

  // Sunlit Distant Red-Roofed Hilltop Village Towers (Z = -14..-16.5)
  const villageSpecs: [number, number, number, number, number][] = [
    [18.8, 2.2, -14.2, 1.35, 3.4],
    [20.4, 2.0, -14.8, 1.85, 2.4],
    [22.4, 2.4, -14.4, 1.25, 4.1],
    [32.5, 2.6, -15.4, 1.5, 3.8]
  ];
  for (const [vx, vy, vz, vw, vh] of villageSpecs) {
    const tower = mkTex(new THREE.BoxGeometry(vw, vh, vw), 'stoneAshlar', '#f5e8d3', {
      repeatX: 1,
      repeatY: 2,
      roughness: 0.85,
      castShadow: false,
      noOutline: true
    });
    tower.position.set(vx, vy + vh * 0.5, vz);
    const roof = mkTex(new THREE.ConeGeometry(vw * 0.88, 1.15, 4), 'terracottaBrick', '#ffffff', {
      repeatX: 1,
      repeatY: 1,
      roughness: 0.78,
      castShadow: false,
      noOutline: true
    });
    roof.rotation.y = Math.PI / 4;
    roof.position.set(vx, vy + vh + 0.56, vz);
    const windowGlow = mk(new THREE.BoxGeometry(vw * 0.28, 0.44, 0.06), '#fef08a', {
      emissive: '#f59e0b',
      emissiveIntensity: 0.55,
      castShadow: false,
      noOutline: true
    });
    windowGlow.position.set(vx, vy + vh * 0.68, vz + vw * 0.52);
    group.add(tower, roof, windowGlow);
  }

  // 7e. Sculpted Sunlit Floating Clouds
  const clouds: THREE.Group[] = [];
  const cloudPositions: [number, number, number][] = [
    [1.2, 6.0, -9.5],
    [9.4, 6.6, -11.0],
    [17.8, 6.2, -10.2],
    [25.6, 6.8, -11.4],
    [33.0, 6.1, -9.8]
  ];
  for (const [cx, cy, cz] of cloudPositions) {
    const cGroup = new THREE.Group();
    cGroup.position.set(cx, cy, cz);
    const puffs: [number, number, number, number][] = [
      [0, 0.08, 0, 0.72],
      [-0.62, -0.08, 0.06, 0.52],
      [0.64, -0.06, -0.05, 0.54],
      [0.24, 0.26, -0.08, 0.46]
    ];
    for (const [px, py, pz, pr] of puffs) {
      const puff = mk(new THREE.SphereGeometry(pr, 8, 6), '#fffdf7', {
        roughness: 0.94,
        emissive: '#fef3c7',
        emissiveIntensity: 0.08,
        castShadow: false,
        noOutline: true
      });
      puff.scale.set(1.25, 0.78, 0.85);
      puff.position.set(px, py, pz);
      cGroup.add(puff);
    }
    group.add(cGroup);
    clouds.push(cGroup);
  }

  const animateScenery = (timeSec: number, goalReached: boolean) => {
    // Drifting sunlit clouds
    clouds.forEach((c, idx) => {
      const base = cloudPositions[idx];
      c.position.x = base[0] + Math.sin(timeSec * 0.16 + idx * 1.3) * 0.85;
      c.position.y = base[1] + Math.sin(timeSec * 0.75 + idx * 1.4) * 0.18;
    });

    // Turning Mediterranean windmill sails
    windmillSails.rotation.z = -timeSec * 0.85;

    // Animated canal water shimmer & waterfall foam pulse
    if (waterPBR.colorMap) {
      waterPBR.colorMap.offset.x = (timeSec * 0.06) % 1;
      waterPBR.colorMap.offset.y = Math.sin(timeSec * 0.4) * 0.05;
    }
    if (waterPBR.bumpMap) {
      waterPBR.bumpMap.offset.x = (timeSec * 0.06) % 1;
      waterPBR.bumpMap.offset.y = Math.sin(timeSec * 0.4) * 0.05;
    }
    const foamPulse = 1 + Math.sin(timeSec * 5.2) * 0.12;
    waterfallFoam.scale.set(foamPulse, foamPulse, 1);

    // Spinning brass gears on wonder blocks & moving clockwork platforms
    for (const g of spinningGears) {
      g.obj.rotation.z = timeSec * g.speed;
    }

    // Gentle breeze sway on meadow grass tufts & aqueduct royal banners
    for (const g of swayingGrass) {
      g.obj.rotation.z = g.baseRotZ + Math.sin(timeSec * 2.4 + g.phase) * 0.09;
    }
    for (const b of wavingBanners) {
      b.obj.rotation.x = Math.sin(timeSec * 2.6 + b.phase) * 0.1;
    }

    // Drifting golden sunlit dust motes
    const posAttr = moteGeo.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < moteCount; i++) {
      posAttr.setXYZ(
        i,
        moteBasePos[i * 3] + Math.sin(timeSec * 0.65 + i) * 0.35,
        moteBasePos[i * 3 + 1] + Math.cos(timeSec * 0.85 + i * 1.3) * 0.24,
        moteBasePos[i * 3 + 2]
      );
    }
    posAttr.needsUpdate = true;

    // Goal flagpole crown gear & royal pennant
    finial.rotation.z = timeSec * 1.9;
    finial.rotation.y = timeSec * 1.4;
    starRing.rotation.y = -timeSec * 1.8;
    starRing.rotation.x = Math.sin(timeSec * 1.3) * 0.35;
    pennant.rotation.y = Math.sin(timeSec * 5.2) * 0.22;
    pennant.position.y = goalReached ? 3.72 + Math.sin(timeSec * 6.0) * 0.08 : 3.55;
  };

  const syncVisuals = (state: SideScrollerPlayerState): void => {
    const t = state.timeSec;
    animateScenery(t, state.goalReached);

    // Sync moving platforms & block head-bumps
    for (const p of state.platforms) {
      const pMesh = platformMeshes.get(p.id);
      if (!pMesh) continue;
      const bumpOffset = p.bumpTimer && p.bumpTimer > 0 ? Math.sin((p.bumpTimer / 0.24) * Math.PI) * 0.28 : 0;
      pMesh.position.set(p.x, p.y + bumpOffset, 0);
    }

    // Sync spinning coins
    for (let i = 0; i < state.coins.length; i++) {
      const c = state.coins[i];
      const cMesh = coinMeshes.get(c.id);
      if (!cMesh) continue;
      cMesh.visible = !c.collected;
      if (!c.collected) {
        cMesh.rotation.y = t * 3.4 + i * 0.45;
        cMesh.position.y = c.y + Math.sin(t * 3.0 + i * 0.6) * 0.09;
      }
    }

    // Sync spring pad compression / rebound
    for (const sp of state.springs) {
      const vis = springVisuals.get(sp.id);
      if (!vis) continue;
      const stretch = sp.bounceTimer > 0 ? 1 + Math.sin((sp.bounceTimer / 0.45) * Math.PI * 2.5) * 0.45 : 1;
      vis.coil.scale.set(1, Math.max(0.55, stretch), 1);
      vis.pad.position.y = 0.14 + 0.32 * Math.max(0.55, stretch);
    }

    // Sync patrolling clockwork enemies
    for (let i = 0; i < state.enemies.length; i++) {
      const e = state.enemies[i];
      const vis = enemyVisuals.get(e.id);
      if (!vis) continue;
      if (!e.alive) {
        const s = Math.max(0.001, 1 - e.defeatTimer);
        vis.root.visible = e.defeatTimer < 0.98;
        vis.root.scale.set(s * 1.25, s * 0.4, s * 1.25);
        vis.root.rotation.y += 0.35;
      } else {
        vis.root.visible = true;
        vis.root.position.set(e.x, e.y, 0);
        vis.root.rotation.y = e.dir === 1 ? 0 : Math.PI;
        const flashScale = e.hitFlashTimer > 0 ? 1.18 : 1.0;
        vis.root.scale.setScalar(flashScale);
        const step = Math.sin(t * 9.5 + i);
        vis.leftFoot.position.x = step * 0.14;
        vis.rightFoot.position.x = -step * 0.14;
        vis.body.position.y = 0.56 + Math.abs(step) * 0.06;
        vis.windupKey.rotation.x = t * 5.8 + i;
      }
    }

    // Sync glowing energy bolt pool
    for (let i = 0; i < boltPool.length; i++) {
      const bolt = boltPool[i];
      const proj = state.projectiles[i];
      if (proj && proj.active) {
        bolt.visible = true;
        bolt.position.set(proj.x, proj.y, 0);
        bolt.rotation.x = t * 14.0;
      } else {
        bolt.visible = false;
      }
    }
  };

  const updateAmbient = (timeSec: number, demoSample?: SideScrollerAutoDemoSample): void => {
    animateScenery(timeSec, demoSample ? demoSample.x >= GOAL_X - 0.6 : false);

    // Animate moving platforms smoothly in ambient / auto-demo mode
    for (const p of initialPlatforms) {
      const pMesh = platformMeshes.get(p.id);
      if (!pMesh) continue;
      if (p.kind === 'moving_h' && p.baseX !== undefined) {
        pMesh.position.x = p.baseX + Math.sin(timeSec * (p.moveSpeed ?? 1.4) + (p.movePhase ?? 0)) * (p.moveAmpX ?? 1.2);
      } else if (p.kind === 'moving_v' && p.baseY !== undefined) {
        pMesh.position.y = p.baseY + Math.sin(timeSec * (p.moveSpeed ?? 1.6) + (p.movePhase ?? 0)) * (p.moveAmpY ?? 1.1);
      }
    }

    // Spin coins (temporarily hide ones the auto-demo character just passed!)
    initialCoins.forEach((c, idx) => {
      const cMesh = coinMeshes.get(c.id);
      if (!cMesh) return;
      const collectedInDemo = demoSample ? demoSample.x > c.x + 0.35 && Math.abs(demoSample.y + 0.85 - c.y) < 2.2 : false;
      cMesh.visible = !collectedInDemo;
      cMesh.rotation.y = timeSec * 3.4 + idx * 0.45;
      cMesh.position.y = c.y + Math.sin(timeSec * 3.0 + idx * 0.6) * 0.09;
    });

    // Patrol clockwork enemies smoothly in ambient / auto-demo mode
    initialEnemies.forEach((e, idx) => {
      const vis = enemyVisuals.get(e.id);
      if (!vis) return;
      const span = (e.maxX - e.minX) * 0.5;
      const center = (e.maxX + e.minX) * 0.5;
      const phase = timeSec * (e.speed * 0.8) + idx * 1.2;
      const ex = center + Math.sin(phase) * span;
      const dir = Math.cos(phase) >= 0 ? 1 : -1;
      vis.root.visible = true;
      vis.root.scale.setScalar(1);
      vis.root.position.set(ex, e.y, 0);
      vis.root.rotation.y = dir === 1 ? 0 : Math.PI;
      const step = Math.sin(timeSec * 9.0 + idx);
      vis.leftFoot.position.x = step * 0.14;
      vis.rightFoot.position.x = -step * 0.14;
      vis.windupKey.rotation.x = timeSec * 5.8 + idx;
    });

    // Show Auto-Demo glowing energy bolt when shooting!
    for (let i = 0; i < boltPool.length; i++) {
      if (i === 0 && demoSample && demoSample.projectileX !== null && demoSample.projectileY !== null) {
        boltPool[0].visible = true;
        boltPool[0].position.set(demoSample.projectileX, demoSample.projectileY, 0);
        boltPool[0].rotation.x = timeSec * 14.0;
      } else {
        boltPool[i].visible = false;
      }
    }
  };

  return {
    group,
    totalLengthM: GOAL_X,
    bounds: { minX: -2, maxX: 32, minY: 0, maxY: 6 },
    recommendedCameraOffset: [1.5, 2.65, 10.6],
    createInitialState: createSideScrollerState,
    resetState: resetSideScrollerState,
    syncVisuals,
    updateAmbient,
    sampleAutoDemo: sampleSideScrollerAutoDemo
  };
}
