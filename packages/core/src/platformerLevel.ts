import * as THREE from 'three';
import type { StyleConfig } from '@modelscaper/schema';
import { attachOutlineIfNeeded, createStyledMaterial } from './styles';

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
  if (wantSlide && !state.sliding && Math.abs(state.vx) > 2.2) {
    state.slideTimer = 0.42;
    state.vx = state.facing * Math.max(Math.abs(state.vx), 6.8);
  }
  state.sliding = wantSlide;
  if (state.slideTimer > 0) {
    state.slideTimer = Math.max(0, state.slideTimer - dt);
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

  // 15. Choose appropriate ModelScaper humanoid clip
  if (state.goalReached && Math.abs(state.vx) < 0.4 && state.grounded) {
    state.activeClipId = 'wave';
  } else if (state.hurtTimer > 0.45) {
    state.activeClipId = 'hit_front_heavy';
  } else if (state.shootPoseTimer > 0) {
    state.activeClipId = 'rifle_aim_fire';
  } else if (state.stompActive) {
    state.activeClipId = 'roll';
  } else if (!state.grounded) {
    if (state.jumpStyle === 'backflip') state.activeClipId = 'roll';
    else state.activeClipId = state.vy > 0.2 ? 'jump_running' : 'long_fall';
  } else if (state.skidding) {
    state.activeClipId = 'slide';
  } else if (state.sliding) {
    state.activeClipId = Math.abs(state.vx) > 0.7 ? 'slide' : 'crouch_idle';
  } else if (Math.abs(state.vx) > 5.4) {
    state.activeClipId = 'sprint';
  } else if (Math.abs(state.vx) > 0.35) {
    state.activeClipId = 'run';
  } else {
    state.activeClipId = 'idle';
  }

  state.zoneLabel = getZoneLabelForX(state.x, state.goalReached);
  return state;
}

/**
 * Deterministic 1-click Auto-Demo showcase path across the entire Wonder Side-Scroller stage
 * so any rigged character automatically runs, jumps, collects coins, spring-launches, slides
 * under the emerald pipe, rides moving platforms, blasts enemies with glowing bolts, and
 * celebrates at the goal flagpole!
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
  // Segment 4: Emerald Slide Pipe (14.6..18.2)
  if (x < 18.2) {
    return {
      x,
      y: 0,
      facing,
      yaw,
      clipId: 'slide',
      zoneLabel: '4. Emerald Pipe Slide',
      progressNorm,
      shooting: false,
      sliding: true,
      projectileX: null,
      projectileY: null
    };
  }
  // Segment 5: Side-Shooter blast at Enemy #2 (18.2..21.5)
  if (x < 21.5) {
    const u = (x - 18.2) / 3.3;
    const boltOffset = (u * 3.2) % 1;
    return {
      x,
      y: 0,
      facing,
      yaw,
      clipId: u < 0.72 ? 'rifle_aim_fire' : 'sprint',
      zoneLabel: '4. Side-Shooter Fire!',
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
  // Segment 7: Finale Side-Shooter Gauntlet (26.7..29.6)
  if (x < 29.6) {
    const u = (x - 26.7) / 2.9;
    const boltOffset = (u * 2.5) % 1;
    return {
      x,
      y: 1.2,
      facing,
      yaw,
      clipId: 'rifle_aim_fire',
      zoneLabel: '6. Side-Shooter Gauntlet!',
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
 * Builds a vibrant, Super Mario Wonder-style 2.5D side-scrolling platformer & side-shooter
 * test stage along the X axis (X: -2..32, Y: 0..6, Z = 0), styled using ModelScaper's active StyleConfig.
 */
export function buildSideScrollerLevel(style: StyleConfig): SideScrollerLevelHandle {
  const group = new THREE.Group();
  group.name = 'wonder_sidescroller_level';

  const mk = (
    geo: THREE.BufferGeometry,
    hex: string,
    opts: { metalness?: number; roughness?: number; emissive?: string; emissiveIntensity?: number } = {}
  ): THREE.Mesh => {
    const mesh = new THREE.Mesh(geo, createStyledMaterial(hex, style, opts));
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    attachOutlineIfNeeded(mesh, style);
    return mesh;
  };

  const initialPlatforms = createInitialPlatforms();
  const initialCoins = createInitialCoins();
  const initialSprings = createInitialSprings();
  const initialEnemies = createInitialEnemies();

  const platformMeshes = new Map<string, THREE.Group>();
  const coinMeshes = new Map<string, THREE.Group>();
  const springVisuals = new Map<string, { pad: THREE.Mesh; coil: THREE.Mesh }>();
  const enemyVisuals = new Map<string, { root: THREE.Group; body: THREE.Mesh; leftFoot: THREE.Mesh; rightFoot: THREE.Mesh }>();

  // 1. Build playable platforms along Z = 0 lane (depth ~2.4m so 2.5D looks lush & dimensional)
  for (const p of initialPlatforms) {
    const pGroup = new THREE.Group();
    pGroup.name = `plat_${p.id}`;
    pGroup.position.set(p.x, p.y, 0);

    if (p.kind === 'ground') {
      const soilH = Math.max(0.4, p.height - 0.24);
      const soil = mk(new THREE.BoxGeometry(p.width, soilH, 2.5), '#b45309', { roughness: 0.82 });
      soil.position.set(0, -0.24 - soilH * 0.5, 0);
      pGroup.add(soil);

      // Decorative warm stone band inside soil
      const band = mk(new THREE.BoxGeometry(p.width + 0.04, 0.16, 2.54), '#92400e', { roughness: 0.9 });
      band.position.set(0, -0.58, 0);
      pGroup.add(band);

      // Vibrant Wonder Grass top slab with slight rounded overhang
      const grass = mk(new THREE.BoxGeometry(p.width + 0.16, 0.26, 2.66), '#22c55e', { roughness: 0.55 });
      grass.position.set(0, -0.13, 0);
      pGroup.add(grass);

      // Bright lime front edge highlight strip
      const trim = mk(new THREE.BoxGeometry(p.width + 0.2, 0.08, 0.12), '#86efac', {
        emissive: '#4ade80',
        emissiveIntensity: 0.25
      });
      trim.position.set(0, -0.05, 1.32);
      pGroup.add(trim);
    } else if (p.kind === 'brick') {
      const brick = mk(new THREE.BoxGeometry(p.width, p.height, 1.35), '#ea580c', { roughness: 0.65 });
      brick.position.set(0, -p.height * 0.5, 0);
      pGroup.add(brick);

      // Crisp cream mortar grooves
      const grooveH = mk(new THREE.BoxGeometry(p.width + 0.03, 0.05, 1.38), '#fed7aa');
      grooveH.position.set(0, -p.height * 0.5, 0);
      pGroup.add(grooveH);
    } else if (p.kind === 'wonder_block') {
      const block = mk(new THREE.BoxGeometry(p.width, p.height, 1.35), '#facc15', {
        emissive: '#eab308',
        emissiveIntensity: 0.35,
        roughness: 0.35
      });
      block.position.set(0, -p.height * 0.5, 0);
      pGroup.add(block);

      // Glowing "?" jewel emblem on front face (+Z)
      const emblem = mk(new THREE.OctahedronGeometry(0.18, 0), '#fffbeb', {
        emissive: '#fef08a',
        emissiveIntensity: 0.85
      });
      emblem.position.set(0, -p.height * 0.5, 0.72);
      pGroup.add(emblem);
    } else if (p.kind === 'moving_h' || p.kind === 'moving_v') {
      const bodyHex = p.kind === 'moving_h' ? '#0ea5e9' : '#a855f7';
      const glowHex = p.kind === 'moving_h' ? '#38bdf8' : '#d8b4fe';
      const deck = mk(new THREE.BoxGeometry(p.width, p.height, 1.55), bodyHex, {
        emissive: bodyHex,
        emissiveIntensity: 0.22,
        roughness: 0.4
      });
      deck.position.set(0, -p.height * 0.5, 0);
      pGroup.add(deck);

      // Side glowing thrusters / chevrons
      for (const sx of [-p.width * 0.38, p.width * 0.38]) {
        const pod = mk(new THREE.CylinderGeometry(0.14, 0.18, 0.22, 10), glowHex, {
          emissive: glowHex,
          emissiveIntensity: 0.7
        });
        pod.position.set(sx, -p.height - 0.08, 0);
        pGroup.add(pod);
      }
    } else if (p.kind === 'pipe_overhead') {
      // Classic vibrant emerald horizontal Warp Pipe supported by rear stanchions so the front lane stays 100% clear!
      const tube = mk(new THREE.CylinderGeometry(0.56, 0.56, p.width - 0.24, 18), '#16a34a', {
        roughness: 0.32,
        metalness: 0.1
      });
      tube.rotation.z = Math.PI / 2;
      tube.position.set(0, -p.height * 0.5, 0);
      pGroup.add(tube);

      for (const ex of [-p.width * 0.46, p.width * 0.46]) {
        const lip = mk(new THREE.CylinderGeometry(0.66, 0.66, 0.26, 18), '#22c55e', {
          emissive: '#15803d',
          emissiveIntensity: 0.2,
          roughness: 0.28
        });
        lip.rotation.z = Math.PI / 2;
        lip.position.set(ex, -p.height * 0.5, 0);
        pGroup.add(lip);

        // Rear support pillar tucked behind the play lane (Z = -1.15)
        const pillar = mk(new THREE.BoxGeometry(0.24, 2.2, 0.24), '#15803d');
        pillar.position.set(ex, -1.25, -1.15);
        pGroup.add(pillar);
      }

      // Slide chevron indicator stripe underneath
      const stripe = mk(new THREE.BoxGeometry(p.width * 0.7, 0.08, 0.14), '#facc15', {
        emissive: '#eab308',
        emissiveIntensity: 0.65
      });
      stripe.position.set(0, -p.height + 0.06, 0.58);
      pGroup.add(stripe);
    } else if (p.kind === 'goal_pedestal') {
      const ped = mk(new THREE.BoxGeometry(p.width, p.height, 1.8), '#fbbf24', {
        emissive: '#d97706',
        emissiveIntensity: 0.22,
        roughness: 0.35
      });
      ped.position.set(0, -p.height * 0.5, 0);
      pGroup.add(ped);
    }

    group.add(pGroup);
    platformMeshes.set(p.id, pGroup);
  }

  // 2. Spinning Golden Coins
  for (const c of initialCoins) {
    const cGroup = new THREE.Group();
    cGroup.name = c.id;
    cGroup.position.set(c.x, c.y, 0);

    const disc = mk(new THREE.CylinderGeometry(0.26, 0.26, 0.08, 16), '#facc15', {
      emissive: '#f59e0b',
      emissiveIntensity: 0.55,
      metalness: 0.45,
      roughness: 0.22
    });
    disc.rotation.x = Math.PI / 2;
    const inner = mk(new THREE.BoxGeometry(0.1, 0.24, 0.11), '#fef08a', {
      emissive: '#fef08a',
      emissiveIntensity: 0.6
    });
    cGroup.add(disc, inner);
    group.add(cGroup);
    coinMeshes.set(c.id, cGroup);
  }

  // 3. Bouncy Spring Pad
  for (const sp of initialSprings) {
    const spGroup = new THREE.Group();
    spGroup.name = sp.id;
    spGroup.position.set(sp.x, sp.y, 0);

    const base = mk(new THREE.BoxGeometry(sp.width, 0.14, 1.0), '#334155', { metalness: 0.4 });
    base.position.set(0, 0.07, 0);
    const coil = mk(new THREE.CylinderGeometry(0.28, 0.32, 0.34, 12), '#facc15', {
      metalness: 0.5,
      roughness: 0.3
    });
    coil.position.set(0, 0.28, 0);
    const pad = mk(new THREE.BoxGeometry(sp.width + 0.08, 0.16, 1.08), '#ef4444', {
      emissive: '#dc2626',
      emissiveIntensity: 0.45
    });
    pad.position.set(0, 0.46, 0);

    spGroup.add(base, coil, pad);
    group.add(spGroup);
    springVisuals.set(sp.id, { pad, coil });
  }

  // 4. Patrolling Target Enemies (Vibrant Wonder Critters!)
  for (const e of initialEnemies) {
    const eGroup = new THREE.Group();
    eGroup.name = e.id;
    eGroup.position.set(e.x, e.y, 0);

    const isCaptain = e.maxHp > 1;
    const body = mk(new THREE.SphereGeometry(0.42, 14, 12), isCaptain ? '#f97316' : '#ef4444', {
      emissive: isCaptain ? '#c2410c' : '#b91c1c',
      emissiveIntensity: 0.28,
      roughness: 0.4
    });
    body.scale.set(1.05, 0.96, 0.95);
    body.position.set(0, 0.56, 0);
    eGroup.add(body);

    // Expressive cartoon eyes facing +Z / side
    for (const ez of [-0.14, 0.14]) {
      const eyeWhite = mk(new THREE.SphereGeometry(0.11, 10, 8), '#ffffff');
      eyeWhite.position.set(0.32, 0.66, ez);
      const pupil = mk(new THREE.SphereGeometry(0.055, 8, 8), '#0f172a');
      pupil.position.set(0.4, 0.66, ez);
      eGroup.add(eyeWhite, pupil);
    }

    // Target bullseye emblem on torso or golden captain crown
    if (isCaptain) {
      const crown = mk(new THREE.ConeGeometry(0.2, 0.28, 6), '#facc15', {
        emissive: '#eab308',
        emissiveIntensity: 0.5
      });
      crown.position.set(0, 1.08, 0);
      eGroup.add(crown);
    } else {
      const antenna = mk(new THREE.SphereGeometry(0.1, 8, 8), '#fde047', {
        emissive: '#facc15',
        emissiveIntensity: 0.6
      });
      antenna.position.set(0, 1.04, 0);
      eGroup.add(antenna);
    }

    const leftFoot = mk(new THREE.BoxGeometry(0.24, 0.18, 0.22), '#451a03');
    leftFoot.position.set(0.1, 0.09, -0.18);
    const rightFoot = mk(new THREE.BoxGeometry(0.24, 0.18, 0.22), '#451a03');
    rightFoot.position.set(-0.1, 0.09, 0.18);
    eGroup.add(leftFoot, rightFoot);

    group.add(eGroup);
    enemyVisuals.set(e.id, { root: eGroup, body, leftFoot, rightFoot });
  }

  // 5. Goal Flagpole at X = GOAL_X
  const flagGroup = new THREE.Group();
  flagGroup.name = 'goal_flagpole';
  flagGroup.position.set(GOAL_X, 1.65, 0);

  const pole = mk(new THREE.CylinderGeometry(0.075, 0.085, 4.1, 12), '#e2e8f0', {
    metalness: 0.65,
    roughness: 0.25
  });
  pole.position.set(0, 2.05, 0);
  flagGroup.add(pole);

  const finial = mk(new THREE.OctahedronGeometry(0.26, 0), '#facc15', {
    emissive: '#f59e0b',
    emissiveIntensity: 0.75
  });
  finial.position.set(0, 4.2, 0);
  flagGroup.add(finial);

  const pennant = mk(new THREE.BoxGeometry(1.15, 0.68, 0.08), '#ec4899', {
    emissive: '#db2777',
    emissiveIntensity: 0.45
  });
  pennant.position.set(-0.58, 3.55, 0);
  flagGroup.add(pennant);

  const starRing = mk(new THREE.TorusGeometry(0.42, 0.055, 8, 20), '#38bdf8', {
    emissive: '#0ea5e9',
    emissiveIntensity: 0.7
  });
  starRing.position.set(0, 4.2, 0);
  flagGroup.add(starRing);
  group.add(flagGroup);

  // 6. Glowing Side-Shooter Energy Bolt Pool
  const boltPool: THREE.Group[] = [];
  for (let i = 0; i < MAX_PROJECTILES; i++) {
    const bolt = new THREE.Group();
    bolt.visible = false;
    const core = mk(new THREE.CapsuleGeometry(0.11, 0.34, 6, 10), '#e0f2fe', {
      emissive: '#38bdf8',
      emissiveIntensity: 1.2
    });
    core.rotation.z = Math.PI / 2;
    const halo = mk(new THREE.SphereGeometry(0.2, 10, 8), '#22d3ee', {
      emissive: '#06b6d4',
      emissiveIntensity: 0.9
    });
    halo.scale.set(1.5, 0.85, 0.85);
    bolt.add(core, halo);
    group.add(bolt);
    boltPool.push(bolt);
  }

  // 7. Joyful Mario Wonder-style Background Scenery (tucked cleanly at Z = -2.6..-5.5)
  const clouds: THREE.Group[] = [];
  const hillSpecs: [number, number, number, string][] = [
    [2.5, 2.8, -3.6, '#4ade80'],
    [10.5, 3.6, -4.4, '#34d399'],
    [18.5, 3.1, -3.9, '#2dd4bf'],
    [27.0, 4.0, -4.6, '#4ade80']
  ];
  for (const [hx, hr, hz, hex] of hillSpecs) {
    const hill = mk(new THREE.SphereGeometry(hr, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.5), hex, { roughness: 0.75 });
    hill.scale.set(1.35, 1.0, 0.55);
    hill.position.set(hx, -0.4, hz);
    group.add(hill);
  }

  // Stylized Wonder Mushrooms & Flowers along background edge
  const flowerXs = [-0.8, 4.6, 15.0, 20.6, 28.0];
  flowerXs.forEach((fx, idx) => {
    const stem = mk(new THREE.CylinderGeometry(0.08, 0.11, 1.0, 8), '#fef3c7');
    stem.position.set(fx, 0.5 + (fx > 26 ? 1.2 : 0), -1.85);
    const cap = mk(
      new THREE.SphereGeometry(0.42, 12, 10, 0, Math.PI * 2, 0, Math.PI * 0.55),
      idx % 2 === 0 ? '#f43f5e' : '#8b5cf6',
      { emissive: idx % 2 === 0 ? '#e11d48' : '#7c3aed', emissiveIntensity: 0.2 }
    );
    cap.position.set(fx, 1.0 + (fx > 26 ? 1.2 : 0), -1.85);
    group.add(stem, cap);
  });

  // Fluffy floating sky clouds
  const cloudPositions: [number, number, number][] = [
    [1.5, 5.2, -3.4],
    [8.8, 5.7, -4.2],
    [16.2, 5.4, -3.8],
    [23.5, 5.9, -4.4],
    [30.5, 5.5, -3.6]
  ];
  for (const [cx, cy, cz] of cloudPositions) {
    const cGroup = new THREE.Group();
    cGroup.position.set(cx, cy, cz);
    const p1 = mk(new THREE.SphereGeometry(0.55, 10, 8), '#f8fafc', { roughness: 0.9 });
    const p2 = mk(new THREE.SphereGeometry(0.42, 10, 8), '#f8fafc', { roughness: 0.9 });
    p2.position.set(-0.48, -0.1, 0);
    const p3 = mk(new THREE.SphereGeometry(0.42, 10, 8), '#f8fafc', { roughness: 0.9 });
    p3.position.set(0.48, -0.1, 0);
    cGroup.add(p1, p2, p3);
    group.add(cGroup);
    clouds.push(cGroup);
  }

  const animateCloudsAndFlag = (timeSec: number, goalReached: boolean) => {
    clouds.forEach((c, idx) => {
      c.position.y = cloudPositions[idx][1] + Math.sin(timeSec * 0.9 + idx * 1.4) * 0.16;
    });
    finial.rotation.y = timeSec * 2.4;
    starRing.rotation.y = -timeSec * 1.8;
    starRing.rotation.x = Math.sin(timeSec * 1.3) * 0.35;
    pennant.rotation.y = Math.sin(timeSec * 5.2) * 0.22;
    pennant.position.y = goalReached ? 3.72 + Math.sin(timeSec * 6.0) * 0.08 : 3.55;
  };

  const syncVisuals = (state: SideScrollerPlayerState): void => {
    const t = state.timeSec;
    animateCloudsAndFlag(t, state.goalReached);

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
      vis.pad.position.y = 0.28 + 0.18 * Math.max(0.55, stretch);
    }

    // Sync patrolling enemies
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
    animateCloudsAndFlag(timeSec, demoSample ? demoSample.x >= GOAL_X - 0.6 : false);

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

    // Patrol enemies smoothly in ambient / auto-demo mode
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
    recommendedCameraOffset: [1.5, 2.2, 10.6],
    createInitialState: createSideScrollerState,
    resetState: resetSideScrollerState,
    syncVisuals,
    updateAmbient,
    sampleAutoDemo: sampleSideScrollerAutoDemo
  };
}
