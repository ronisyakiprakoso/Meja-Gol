import { SoundEngine } from './audio';
import { buildArenaTextures, type ArenaTextures } from './textures';
import {
  PLAYER_PALETTES,
  type AiDifficulty,
  type ArenaType,
  type GameConfig,
  type GameScreen,
  type MatchSummary,
  type PlayerResult,
  type Side,
} from './types';

interface Vec2 {
  x: number;
  y: number;
}

interface Paddle {
  id: number;
  side: Side;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  active: boolean;
  isAi: boolean;
  eliminated: boolean;
  score: number;
  lives: number;
  eliminatedAtOrder: number;
  flash: number;
  scalePulse: number;
  touchedOnce: boolean;
  aiPhase: number;
  aiTargetX: number;
  aiTargetY: number;
}

interface Ball {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  angle: number;
  spin: number;
  lastTouchId: number;
  trail: Array<{ x: number; y: number; speed: number }>;
  stallTimer: number;
  hitFlash: number;
  active: boolean;
  respawnTimer: number;
}

interface Particle {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  life: number;
  maxLife: number;
  color: string;
  drag: number;
  gravity: number;
}

interface Shockwave {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  alpha: number;
  color: string;
  lineWidth: number;
}

interface Callout {
  text: string;
  subtext: string;
  color: string;
  life: number;
  maxLife: number;
  forSide: Side | 'all';
}

interface ActivePointer {
  playerId: number;
  targetX: number;
  targetY: number;
}

interface Segment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  kind: 'wall' | 'corner' | 'gate';
}

export interface EngineCallbacks {
  onMatchEnd: (summary: MatchSummary) => void;
  onSoundUnlocked?: () => void;
}

const MAX_PARTICLES = 180;
const SUBSTEPS = 6;
const RAIL_W = 30;
const GOAL_DEPTH = 38;

export class TableHockeyEngine {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private sound: SoundEngine;
  private callbacks: EngineCallbacks;

  private config: GameConfig;
  private screen: GameScreen = 'TITLE';

  // Virtual playfield dimensions (logical units)
  private fieldW = 540;
  private fieldH = 900;
  private goalW = 200;
  private cornerSize = 64;
  private isSquare = false;

  // Viewport transform
  private viewW = 1;
  private viewH = 1;
  private dpr = 1;
  private scale = 1;
  private offsetX = 0;
  private offsetY = 0;

  private textures: ArenaTextures | null = null;
  private segments: Segment[] = [];

  // Entities
  private paddles: Paddle[] = [];
  private balls: Ball[] = [];
  private particles: Particle[] = [];
  private shockwaves: Shockwave[] = [];
  private callouts: Callout[] = [];
  private netFlex: Record<Side, number> = { bottom: 0, top: 0, left: 0, right: 0 };
  private netVel: Record<Side, number> = { bottom: 0, top: 0, left: 0, right: 0 };
  private goalFlash: Record<Side, number> = { bottom: 0, top: 0, left: 0, right: 0 };

  // Input state
  private activePointers = new Map<number, ActivePointer>();
  private heldKeys = new Set<string>();

  // Timing & juice
  private rafId: number | null = null;
  private lastTs = 0;
  private hitstopTimer = 0;
  private shakeMag = 0;
  private countdownTimer = 0;
  private lastCountdownInt = -1;
  private goalPauseTimer = 0;
  private matchTimeSec = 0;
  private timeSinceLastGoal = 0;
  private rallyHits = 0;
  private maxRallyHits = 0;
  private totalGoals = 0;
  private fastestGoalSec: number | null = null;
  private maxBallSpeed = 0;
  private eliminationCounter = 0;
  private demoGoalCooldown = 0;
  private kickoffSide: Side | null = null;
  private pulseTime = 0;
  private pendingMatchEndTimer = 0;
  private pendingWinnerId: number | null = null;

  constructor(canvas: HTMLCanvasElement, initialConfig: GameConfig, callbacks: EngineCallbacks) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Could not acquire 2D canvas context');
    }
    this.ctx = ctx;
    this.sound = new SoundEngine();
    this.sound.setMuted(initialConfig.muted);
    this.sound.setMusicMuted(initialConfig.musicMuted);
    this.sound.setMusicContext(initialConfig.arena, this.screen);
    this.config = { ...initialConfig };
    this.callbacks = callbacks;

    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.particles.push({
        active: false,
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        size: 3,
        life: 0,
        maxLife: 1,
        color: '#ffffff',
        drag: 0.96,
        gravity: 0,
      });
    }

    this.setupMatch(true);
    this.resize();
    this.bindEvents();
  }

  start(): void {
    if (this.rafId !== null) return;
    this.lastTs = performance.now();
    const loop = (ts: number) => {
      const rawDt = (ts - this.lastTs) / 1000;
      this.lastTs = ts;
      const dt = Math.min(Math.max(rawDt, 0), 0.05);
      this.update(dt);
      this.render();
      this.rafId = requestAnimationFrame(loop);
    };
    this.rafId = requestAnimationFrame(loop);
  }

  destroy(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.sound.destroy();
    this.unbindEvents();
  }

  setConfig(next: GameConfig): void {
    const modeChanged = next.mode !== this.config.mode;
    const arenaChanged = next.arena !== this.config.arena;
    const ballCountChanged = next.doubleBall !== this.config.doubleBall;
    const targetChanged = next.targetScore !== this.config.targetScore;
    this.config = { ...next };
    this.sound.setMuted(next.muted);
    this.sound.setMusicMuted(next.musicMuted);
    this.sound.setMusicContext(next.arena, this.screen);

    if (arenaChanged) {
      this.textures = null;
    }

    if (this.screen === 'TITLE' && (modeChanged || arenaChanged || ballCountChanged || targetChanged)) {
      this.setupMatch(true);
      this.resize();
    } else if (arenaChanged) {
      this.rebuildTextures();
    }
  }

  setMuted(muted: boolean): void {
    this.config.muted = muted;
    this.sound.setMuted(muted);
  }

  setMusicMuted(musicMuted: boolean): void {
    this.config.musicMuted = musicMuted;
    this.sound.setMusicMuted(musicMuted);
  }

  playClick(): void {
    this.sound.unlock();
    this.sound.playClick();
  }

  startMatch(): void {
    this.sound.unlock();
    this.sound.playClick();
    this.screen = 'PLAYING';
    this.sound.setMusicContext(this.config.arena, this.screen);
    this.setupMatch(false);
    this.resize();
  }

  pause(): void {
    if (this.screen !== 'PLAYING') return;
    this.screen = 'PAUSED';
    this.sound.setMusicContext(this.config.arena, this.screen);
    this.activePointers.clear();
    this.heldKeys.clear();
    this.sound.playClick();
  }

  resume(): void {
    if (this.screen !== 'PAUSED') return;
    this.screen = 'PLAYING';
    this.sound.setMusicContext(this.config.arena, this.screen);
    this.lastTs = performance.now();
    this.sound.playClick();
  }

  returnToTitle(): void {
    this.screen = 'TITLE';
    this.sound.setMusicContext(this.config.arena, this.screen);
    this.activePointers.clear();
    this.heldKeys.clear();
    this.setupMatch(true);
    this.resize();
    this.sound.playClick();
  }

  getScreen(): GameScreen {
    return this.screen;
  }

  private setupMatch(isDemo: boolean): void {
    this.isSquare = this.config.mode === '4P';
    if (this.isSquare) {
      this.fieldW = 720;
      this.fieldH = 720;
      this.goalW = 236;
      this.cornerSize = 82;
    } else {
      this.fieldW = 540;
      this.fieldH = 900;
      this.goalW = 204;
      this.cornerSize = 66;
    }

    this.activePointers.clear();
    this.heldKeys.clear();
    this.shockwaves = [];
    this.callouts = [];
    this.netFlex = { bottom: 0, top: 0, left: 0, right: 0 };
    this.netVel = { bottom: 0, top: 0, left: 0, right: 0 };
    this.goalFlash = { bottom: 0, top: 0, left: 0, right: 0 };
    for (const p of this.particles) p.active = false;

    this.hitstopTimer = 0;
    this.shakeMag = 0;
    this.matchTimeSec = 0;
    this.timeSinceLastGoal = 0;
    this.rallyHits = 0;
    this.maxRallyHits = 0;
    this.totalGoals = 0;
    this.fastestGoalSec = null;
    this.maxBallSpeed = 0;
    this.eliminationCounter = 0;
    this.goalPauseTimer = 0;
    this.demoGoalCooldown = 0;
    this.pendingMatchEndTimer = 0;
    this.pendingWinnerId = null;
    this.kickoffSide = null;

    if (isDemo) {
      this.countdownTimer = 0;
      this.lastCountdownInt = 0;
    } else {
      this.countdownTimer = 1.62;
      this.lastCountdownInt = 4;
    }

    const paddleRadius = this.isSquare ? 37 : 40;
    const count = this.isSquare ? 4 : 2;
    const startLives = this.isSquare ? this.config.targetScore : this.config.targetScore;
    this.paddles = [];

    for (let i = 0; i < count; i++) {
      const palette = PLAYER_PALETTES[i];
      const home = this.getPaddleHome(palette.side);
      const isAi = isDemo ? true : this.config.mode === '1P' && i === 1;
      this.paddles.push({
        id: i,
        side: palette.side,
        x: home.x,
        y: home.y,
        vx: 0,
        vy: 0,
        radius: paddleRadius,
        active: true,
        isAi,
        eliminated: false,
        score: 0,
        lives: startLives,
        eliminatedAtOrder: 0,
        flash: 0,
        scalePulse: 1,
        touchedOnce: false,
        aiPhase: i * 1.7 + Math.random() * 2,
        aiTargetX: home.x,
        aiTargetY: home.y,
      });
    }

    this.rebuildSegments();
    this.spawnBalls(isDemo ? 'demo' : 'random');
    this.textures = null;
  }

  private getPaddleHome(side: Side): Vec2 {
    const pad = this.isSquare ? 96 : 112;
    switch (side) {
      case 'bottom':
        return { x: this.fieldW * 0.5, y: this.fieldH - pad };
      case 'top':
        return { x: this.fieldW * 0.5, y: pad };
      case 'left':
        return { x: pad, y: this.fieldH * 0.5 };
      case 'right':
        return { x: this.fieldW - pad, y: this.fieldH * 0.5 };
    }
  }

  private spawnBalls(launchMode: 'random' | 'demo' | 'still'): void {
    const ballRadius = this.config.arena === 'hockey' ? (this.isSquare ? 19 : 20) : this.isSquare ? 20 : 21;
    const count = this.config.doubleBall ? 2 : 1;
    this.balls = [];

    for (let i = 0; i < count; i++) {
      const offsetX = count === 2 ? (i === 0 ? -42 : 42) : 0;
      const offsetY = count === 2 ? (i === 0 ? -12 : 12) : 0;
      let vx = 0;
      let vy = 0;
      if (launchMode !== 'still') {
        const speed = launchMode === 'demo' ? 460 : 340;
        let angle = this.isSquare
          ? Math.random() * Math.PI * 2
          : (Math.random() > 0.5 ? 1 : -1) * (Math.PI * 0.5 + (Math.random() - 0.5) * 0.7);
        if (count === 2) {
          angle = i === 0 ? angle : angle + Math.PI;
        }
        vx = Math.cos(angle) * speed;
        vy = Math.sin(angle) * speed;
      }

      this.balls.push({
        id: i,
        x: this.fieldW * 0.5 + offsetX,
        y: this.fieldH * 0.5 + offsetY,
        vx,
        vy,
        radius: ballRadius,
        angle: Math.random() * Math.PI * 2,
        spin: 0,
        lastTouchId: -1,
        trail: [],
        stallTimer: 0,
        hitFlash: 0,
        active: true,
        respawnTimer: 0,
      });
    }
  }

  private resetAfterGoal(concededSide: Side): void {
    this.kickoffSide = concededSide;
    for (const p of this.paddles) {
      if (p.eliminated) continue;
      const home = this.getPaddleHome(p.side);
      p.x = home.x;
      p.y = home.y;
      p.vx = 0;
      p.vy = 0;
    }

    const ballRadius = this.config.arena === 'hockey' ? (this.isSquare ? 19 : 20) : this.isSquare ? 20 : 21;
    const count = this.config.doubleBall ? 2 : 1;
    this.balls = [];
    for (let i = 0; i < count; i++) {
      const offsetX = count === 2 ? (i === 0 ? -40 : 40) : 0;
      const offsetY = count === 2 ? (i === 0 ? -18 : 18) : 0;
      // Slightly nudge toward conceded player's half so kickoff is fair and immediate
      let dirX = 0;
      let dirY = 0;
      if (concededSide === 'bottom') dirY = 1;
      if (concededSide === 'top') dirY = -1;
      if (concededSide === 'left') dirX = -1;
      if (concededSide === 'right') dirX = 1;

      const spread = (Math.random() - 0.5) * 0.45;
      const cos = Math.cos(spread);
      const sin = Math.sin(spread);
      const rx = dirX * cos - dirY * sin;
      const ry = dirX * sin + dirY * cos;

      const kickoffSpeed = 240;
      this.balls.push({
        id: i,
        x: this.fieldW * 0.5 + offsetX,
        y: this.fieldH * 0.5 + offsetY,
        vx: count === 2 && i === 1 ? -rx * kickoffSpeed : rx * kickoffSpeed,
        vy: count === 2 && i === 1 ? -ry * kickoffSpeed : ry * kickoffSpeed,
        radius: ballRadius,
        angle: 0,
        spin: 0,
        lastTouchId: -1,
        trail: [],
        stallTimer: 0,
        hitFlash: 0,
        active: true,
        respawnTimer: 0,
      });
    }
    this.rallyHits = 0;
    this.timeSinceLastGoal = 0;
  }

  private rebuildSegments(): void {
    const W = this.fieldW;
    const H = this.fieldH;
    const c = this.cornerSize;
    const gHalf = this.goalW * 0.5;
    const cx = W * 0.5;
    const cy = H * 0.5;
    const segs: Segment[] = [];

    const isEliminated = (side: Side) => {
      const p = this.paddles.find((pad) => pad.side === side);
      return !p || p.eliminated;
    };

    // Corners (always solid 45-degree brass bevels so balls never get stuck!)
    segs.push({ x1: c, y1: 0, x2: 0, y2: c, kind: 'corner' });
    segs.push({ x1: W - c, y1: 0, x2: W, y2: c, kind: 'corner' });
    segs.push({ x1: W, y1: H - c, x2: W - c, y2: H, kind: 'corner' });
    segs.push({ x1: 0, y1: H - c, x2: c, y2: H, kind: 'corner' });

    // Top wall (always has goal opening for P2)
    segs.push({ x1: c, y1: 0, x2: cx - gHalf, y2: 0, kind: 'wall' });
    segs.push({ x1: cx + gHalf, y1: 0, x2: W - c, y2: 0, kind: 'wall' });
    if (isEliminated('top')) {
      segs.push({ x1: cx - gHalf, y1: 0, x2: cx + gHalf, y2: 0, kind: 'gate' });
    }

    // Bottom wall (always has goal opening for P1)
    segs.push({ x1: c, y1: H, x2: cx - gHalf, y2: H, kind: 'wall' });
    segs.push({ x1: cx + gHalf, y1: H, x2: W - c, y2: H, kind: 'wall' });
    if (isEliminated('bottom')) {
      segs.push({ x1: cx - gHalf, y1: H, x2: cx + gHalf, y2: H, kind: 'gate' });
    }

    // Left & Right walls
    if (this.isSquare) {
      segs.push({ x1: 0, y1: c, x2: 0, y2: cy - gHalf, kind: 'wall' });
      segs.push({ x1: 0, y1: cy + gHalf, x2: 0, y2: H - c, kind: 'wall' });
      if (isEliminated('left')) {
        segs.push({ x1: 0, y1: cy - gHalf, x2: 0, y2: cy + gHalf, kind: 'gate' });
      }

      segs.push({ x1: W, y1: c, x2: W, y2: cy - gHalf, kind: 'wall' });
      segs.push({ x1: W, y1: cy + gHalf, x2: W, y2: H - c, kind: 'wall' });
      if (isEliminated('right')) {
        segs.push({ x1: W, y1: cy - gHalf, x2: W, y2: cy + gHalf, kind: 'gate' });
      }
    } else {
      segs.push({ x1: 0, y1: c, x2: 0, y2: H - c, kind: 'wall' });
      segs.push({ x1: W, y1: c, x2: W, y2: H - c, kind: 'wall' });
    }

    this.segments = segs;
  }

  private rebuildTextures(): void {
    this.textures = buildArenaTextures(this.ctx, this.config.arena, this.fieldW, this.fieldH, this.isSquare);
  }

  private resize = (): void => {
    const parent = this.canvas.parentElement;
    if (!parent) return;
    const rect = parent.getBoundingClientRect();
    this.viewW = Math.max(1, rect.width);
    this.viewH = Math.max(1, rect.height);
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(this.viewW * this.dpr);
    this.canvas.height = Math.round(this.viewH * this.dpr);

    const outerW = this.fieldW + (this.isSquare ? (RAIL_W + GOAL_DEPTH) * 2 : RAIL_W * 2);
    const outerH = this.fieldH + (RAIL_W + GOAL_DEPTH) * 2;
    const padX = Math.max(12, this.viewW * 0.025);
    const padY = Math.max(12, this.viewH * 0.025);
    this.scale = Math.min((this.viewW - padX * 2) / outerW, (this.viewH - padY * 2) / outerH);
    this.offsetX = (this.viewW - this.fieldW * this.scale) * 0.5;
    this.offsetY = (this.viewH - this.fieldH * this.scale) * 0.5;

    if (!this.textures || this.textures.arena !== this.config.arena || this.textures.isSquare !== this.isSquare) {
      this.rebuildTextures();
    }
  };

  private screenToField(clientX: number, clientY: number): Vec2 {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: (clientX - rect.left - this.offsetX) / this.scale,
      y: (clientY - rect.top - this.offsetY) / this.scale,
    };
  }

  private assignPlayerForPoint(fx: number, fy: number): number | null {
    const humans = this.paddles.filter((p) => p.active && !p.isAi && !p.eliminated);
    if (humans.length === 0) return null;
    if (humans.length === 1) return humans[0].id;

    // 2P: simple horizontal split at center line
    if (!this.isSquare) {
      return fy >= this.fieldH * 0.5 ? 0 : 1;
    }

    // 4P: closest active human side/triangle quadrant
    let bestId = humans[0].id;
    let bestDist = Infinity;
    const cx = this.fieldW * 0.5;
    const cy = this.fieldH * 0.5;
    const dx = fx - cx;
    const dy = fy - cy;

    // Use side projection bias so corners cleanly match player zones
    const sideAnchors: Record<Side, Vec2> = {
      bottom: { x: 0, y: this.fieldH * 0.42 },
      top: { x: 0, y: -this.fieldH * 0.42 },
      left: { x: -this.fieldW * 0.42, y: 0 },
      right: { x: this.fieldW * 0.42, y: 0 },
    };

    for (const h of humans) {
      const a = sideAnchors[h.side];
      const d = Math.hypot(dx - a.x, dy - a.y);
      if (d < bestDist) {
        bestDist = d;
        bestId = h.id;
      }
    }
    return bestId;
  }

  private handlePointerDown = (e: PointerEvent): void => {
    this.sound.unlock();
    if (this.callbacks.onSoundUnlocked) this.callbacks.onSoundUnlocked();
    if (this.screen !== 'PLAYING') return;

    const pt = this.screenToField(e.clientX, e.clientY);
    const playerId = this.assignPlayerForPoint(pt.x, pt.y);
    if (playerId === null) return;

    try {
      this.canvas.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic pointer events
    }

    const paddle = this.paddles[playerId];
    if (paddle) {
      paddle.touchedOnce = true;
    }
    const clamped = this.clampToZone(playerId, pt.x, pt.y);
    this.activePointers.set(e.pointerId, {
      playerId,
      targetX: clamped.x,
      targetY: clamped.y,
    });
  };

  private handlePointerMove = (e: PointerEvent): void => {
    if (this.screen !== 'PLAYING') return;
    const entry = this.activePointers.get(e.pointerId);
    if (!entry) return;
    const pt = this.screenToField(e.clientX, e.clientY);
    const clamped = this.clampToZone(entry.playerId, pt.x, pt.y);
    entry.targetX = clamped.x;
    entry.targetY = clamped.y;
  };

  private handlePointerUp = (e: PointerEvent): void => {
    this.activePointers.delete(e.pointerId);
  };

  private handleKeyDown = (e: KeyboardEvent): void => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
      e.preventDefault();
    }
    this.heldKeys.add(e.code);
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    this.heldKeys.delete(e.code);
  };

  private handleWindowBlur = (): void => {
    this.heldKeys.clear();
    this.activePointers.clear();
  };

  private bindEvents(): void {
    window.addEventListener('resize', this.resize);
    window.addEventListener('blur', this.handleWindowBlur);
    window.addEventListener('keydown', this.handleKeyDown, { passive: false });
    window.addEventListener('keyup', this.handleKeyUp);
    this.canvas.addEventListener('pointerdown', this.handlePointerDown);
    this.canvas.addEventListener('pointermove', this.handlePointerMove);
    this.canvas.addEventListener('pointerup', this.handlePointerUp);
    this.canvas.addEventListener('pointercancel', this.handlePointerUp);
    this.canvas.addEventListener('lostpointercapture', this.handlePointerUp);
  }

  private unbindEvents(): void {
    window.removeEventListener('resize', this.resize);
    window.removeEventListener('blur', this.handleWindowBlur);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    this.canvas.removeEventListener('pointerdown', this.handlePointerDown);
    this.canvas.removeEventListener('pointermove', this.handlePointerMove);
    this.canvas.removeEventListener('pointerup', this.handlePointerUp);
    this.canvas.removeEventListener('pointercancel', this.handlePointerUp);
    this.canvas.removeEventListener('lostpointercapture', this.handlePointerUp);
  }

  private clampToZone(playerId: number, tx: number, ty: number): Vec2 {
    const p = this.paddles[playerId];
    if (!p) return { x: tx, y: ty };
    const r = p.radius;
    const W = this.fieldW;
    const H = this.fieldH;
    let x = tx;
    let y = ty;

    if (!this.isSquare) {
      x = Math.max(r + 6, Math.min(W - r - 6, x));
      if (p.side === 'bottom') {
        y = Math.max(H * 0.5 + r + 8, Math.min(H - r - 6, y));
      } else {
        y = Math.max(r + 6, Math.min(H * 0.5 - r - 8, y));
      }
    } else {
      // 4P square arena: keep paddle cleanly inside its own edge trapezoid
      const maxDepth = 232;
      const edgePad = r + 6;
      if (p.side === 'bottom') {
        y = Math.max(H - maxDepth, Math.min(H - edgePad, y));
        const depth = H - y;
        const limit = Math.max(70, W * 0.5 - depth * 0.85 - r * 0.55);
        x = Math.max(W * 0.5 - limit, Math.min(W * 0.5 + limit, x));
      } else if (p.side === 'top') {
        y = Math.max(edgePad, Math.min(maxDepth, y));
        const depth = y;
        const limit = Math.max(70, W * 0.5 - depth * 0.85 - r * 0.55);
        x = Math.max(W * 0.5 - limit, Math.min(W * 0.5 + limit, x));
      } else if (p.side === 'left') {
        x = Math.max(edgePad, Math.min(maxDepth, x));
        const depth = x;
        const limit = Math.max(70, H * 0.5 - depth * 0.85 - r * 0.55);
        y = Math.max(H * 0.5 - limit, Math.min(H * 0.5 + limit, y));
      } else {
        x = Math.max(W - maxDepth, Math.min(W - edgePad, x));
        const depth = W - x;
        const limit = Math.max(70, H * 0.5 - depth * 0.85 - r * 0.55);
        y = Math.max(H * 0.5 - limit, Math.min(H * 0.5 + limit, y));
      }
    }

    // Keep outside corner bevels
    const c = this.cornerSize;
    const minDiag = c + r * 1.42;
    if (x + y < minDiag) {
      const push = (minDiag - (x + y)) * 0.5;
      x += push;
      y += push;
    }
    if (W - x + y < minDiag) {
      const push = (minDiag - (W - x + y)) * 0.5;
      x -= push;
      y += push;
    }
    if (x + (H - y) < minDiag) {
      const push = (minDiag - (x + (H - y))) * 0.5;
      x += push;
      y -= push;
    }
    if (W - x + (H - y) < minDiag) {
      const push = (minDiag - (W - x + (H - y))) * 0.5;
      x -= push;
      y -= push;
    }

    return { x, y };
  }

  private update(dt: number): void {
    this.pulseTime += dt;
    if (this.screen === 'PAUSED' || this.screen === 'GAME_OVER') {
      this.updateParticles(dt * 0.5);
      return;
    }

    // Decaying camera shake
    if (this.shakeMag > 0.1) {
      this.shakeMag *= Math.pow(0.001, dt);
    } else {
      this.shakeMag = 0;
    }

    // Update goal net spring physics
    for (const side of ['bottom', 'top', 'left', 'right'] as Side[]) {
      const k = 160;
      const damp = 14;
      const acc = -k * this.netFlex[side] - damp * this.netVel[side];
      this.netVel[side] += acc * dt;
      this.netFlex[side] += this.netVel[side] * dt;
      if (this.goalFlash[side] > 0) {
        this.goalFlash[side] = Math.max(0, this.goalFlash[side] - dt * 1.6);
      }
    }

    this.updateParticles(dt);
    this.updateShockwaves(dt);
    this.updateCallouts(dt);

    // Hitstop freeze frame for heavy smashes
    if (this.hitstopTimer > 0) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
      return;
    }

    // Pending match end transition delay after final winning goal
    if (this.pendingMatchEndTimer > 0) {
      this.pendingMatchEndTimer -= dt;
      if (this.pendingMatchEndTimer <= 0 && this.pendingWinnerId !== null) {
        this.finishMatch(this.pendingWinnerId);
      }
      return;
    }

    // Countdown before kickoff
    if (this.countdownTimer > 0) {
      this.countdownTimer -= dt;
      const currInt = Math.ceil(this.countdownTimer * 1.85);
      if (currInt !== this.lastCountdownInt && currInt > 0 && currInt <= 3) {
        this.lastCountdownInt = currInt;
        this.sound.playCountdown(false);
      }
      if (this.countdownTimer <= 0) {
        this.countdownTimer = 0;
        this.sound.playCountdown(true);
        // Kickoff launch toward a fair direction
        const targetSide: Side =
          this.kickoffSide ||
          (this.isSquare
            ? (['bottom', 'top', 'left', 'right'][Math.floor(Math.random() * 4)] as Side)
            : Math.random() > 0.5
              ? 'bottom'
              : 'top');
        const speed = this.config.arena === 'hockey' ? 420 : 380;
        this.balls.forEach((b, idx) => {
          let vx = 0;
          let vy = 0;
          const jitter = (Math.random() - 0.5) * 0.55;
          if (targetSide === 'bottom') {
            vx = Math.sin(jitter) * speed;
            vy = Math.cos(jitter) * speed;
          } else if (targetSide === 'top') {
            vx = Math.sin(jitter) * speed;
            vy = -Math.cos(jitter) * speed;
          } else if (targetSide === 'left') {
            vx = -Math.cos(jitter) * speed;
            vy = Math.sin(jitter) * speed;
          } else {
            vx = Math.cos(jitter) * speed;
            vy = Math.sin(jitter) * speed;
          }
          b.vx = idx === 1 ? -vx : vx;
          b.vy = idx === 1 ? -vy : vy;
        });
      }
      this.updatePaddles(dt);
      return;
    }

    // Goal pause celebration (single-ball reset)
    if (this.goalPauseTimer > 0) {
      this.goalPauseTimer -= dt;
      this.updatePaddles(dt);
      // Let scored balls gently settle in net
      for (const b of this.balls) {
        b.vx *= Math.pow(0.08, dt);
        b.vy *= Math.pow(0.08, dt);
        b.x += b.vx * dt;
        b.y += b.vy * dt;
      }
      if (this.goalPauseTimer <= 0) {
        if (this.screen === 'TITLE') {
          this.resetAfterGoal(this.kickoffSide || 'bottom');
        } else {
          this.resetAfterGoal(this.kickoffSide || 'bottom');
          this.countdownTimer = 0.95;
          this.lastCountdownInt = 2;
        }
      }
      return;
    }

    if (this.screen === 'PLAYING') {
      this.matchTimeSec += dt;
      this.timeSinceLastGoal += dt;
    }
    if (this.demoGoalCooldown > 0) {
      this.demoGoalCooldown -= dt;
    }

    // Handle individual ball respawn (when doubleBall is active and only 1 scored)
    for (const b of this.balls) {
      if (!b.active) {
        b.respawnTimer -= dt;
        if (b.respawnTimer <= 0) {
          b.active = true;
          b.x = this.fieldW * 0.5;
          b.y = this.fieldH * 0.5;
          const ang = this.isSquare
            ? Math.random() * Math.PI * 2
            : (Math.random() > 0.5 ? 1 : -1) * (Math.PI * 0.5 + (Math.random() - 0.5) * 0.7);
          const spd = 380;
          b.vx = Math.cos(ang) * spd;
          b.vy = Math.sin(ang) * spd;
          b.trail = [];
          b.lastTouchId = -1;
          this.spawnShockwave(b.x, b.y, 70, '#F5F2EB', 3);
        }
      }
    }

    // Update paddles with smooth high-gain velocity tracking
    this.updatePaddles(dt);

    // Sub-stepped physics simulation to prevent any tunneling
    const subDt = dt / SUBSTEPS;
    for (let s = 0; s < SUBSTEPS; s++) {
      this.stepPhysics(subDt);
    }

    // Record trails & spin visuals
    for (const b of this.balls) {
      if (!b.active) continue;
      const spd = Math.hypot(b.vx, b.vy);
      if (spd > this.maxBallSpeed && this.screen === 'PLAYING') {
        this.maxBallSpeed = spd;
      }
      b.hitFlash = Math.max(0, b.hitFlash - dt * 5);
      b.angle += (b.spin + spd * 0.008) * dt * (b.vx >= 0 ? 1 : -1);
      b.spin *= Math.pow(0.25, dt);

      if (spd > 280) {
        b.trail.push({ x: b.x, y: b.y, speed: spd });
        const maxLen = spd > 860 ? 12 : 7;
        while (b.trail.length > maxLen) b.trail.shift();
      } else if (b.trail.length > 0) {
        b.trail.shift();
      }

      // Anti-stall gentle nudge
      if (spd < 42 && this.goalPauseTimer <= 0 && this.countdownTimer <= 0) {
        b.stallTimer += dt;
        if (b.stallTimer > 2.2) {
          b.stallTimer = 0;
          const dx = this.fieldW * 0.5 - b.x;
          const dy = this.fieldH * 0.5 - b.y;
          const d = Math.hypot(dx, dy) || 1;
          b.vx += (dx / d) * 260;
          b.vy += (dy / d) * 260;
          this.spawnShockwave(b.x, b.y, 46, 'rgba(255,255,255,0.6)', 2);
        }
      } else {
        b.stallTimer = 0;
      }
    }
  }

  private updatePaddles(dt: number): void {
    const pointerTargetByPlayer = new Map<number, Vec2>();
    for (const entry of this.activePointers.values()) {
      pointerTargetByPlayer.set(entry.playerId, { x: entry.targetX, y: entry.targetY });
    }

    const kbSpeed = this.config.arena === 'hockey' ? 760 : 690;

    for (const p of this.paddles) {
      if (p.flash > 0) p.flash = Math.max(0, p.flash - dt * 5);
      p.scalePulse += (1 - p.scalePulse) * Math.min(1, dt * 16);

      if (p.eliminated) {
        p.vx = 0;
        p.vy = 0;
        continue;
      }

      const prevX = p.x;
      const prevY = p.y;

      if (p.isAi) {
        const aiDifficulty: AiDifficulty = this.screen === 'TITLE' ? 'normal' : this.config.aiDifficulty;
        this.stepAiPaddle(p, dt, aiDifficulty);
      } else if (pointerTargetByPlayer.has(p.id)) {
        const target = pointerTargetByPlayer.get(p.id)!;
        // Snappy spring-clamped follow so flicks transmit real punch!
        const followGain = Math.min(1, dt * 26);
        const desiredVx = (target.x - p.x) * followGain / Math.max(dt, 0.001);
        const desiredVy = (target.y - p.y) * followGain / Math.max(dt, 0.001);
        const maxPaddleSpd = 1850;
        const mag = Math.hypot(desiredVx, desiredVy);
        if (mag > maxPaddleSpd) {
          p.x += (desiredVx / mag) * maxPaddleSpd * dt;
          p.y += (desiredVy / mag) * maxPaddleSpd * dt;
        } else {
          p.x = p.x + (target.x - p.x) * followGain;
          p.y = p.y + (target.y - p.y) * followGain;
        }
      } else {
        // Keyboard fallback per player
        let ix = 0;
        let iy = 0;
        if (p.id === 0) {
          if (this.heldKeys.has('KeyA') || (this.config.mode === '1P' && this.heldKeys.has('ArrowLeft'))) ix -= 1;
          if (this.heldKeys.has('KeyD') || (this.config.mode === '1P' && this.heldKeys.has('ArrowRight'))) ix += 1;
          if (this.heldKeys.has('KeyW') || (this.config.mode === '1P' && this.heldKeys.has('ArrowUp'))) iy -= 1;
          if (this.heldKeys.has('KeyS') || (this.config.mode === '1P' && this.heldKeys.has('ArrowDown'))) iy += 1;
        } else if (p.id === 1 && this.config.mode !== '1P') {
          if (this.heldKeys.has('ArrowLeft')) ix -= 1;
          if (this.heldKeys.has('ArrowRight')) ix += 1;
          if (this.heldKeys.has('ArrowUp')) iy -= 1;
          if (this.heldKeys.has('ArrowDown')) iy += 1;
        } else if (p.id === 2) {
          if (this.heldKeys.has('KeyF')) ix -= 1;
          if (this.heldKeys.has('KeyH')) ix += 1;
          if (this.heldKeys.has('KeyT')) iy -= 1;
          if (this.heldKeys.has('KeyG')) iy += 1;
        } else if (p.id === 3) {
          if (this.heldKeys.has('KeyJ')) ix -= 1;
          if (this.heldKeys.has('KeyL')) ix += 1;
          if (this.heldKeys.has('KeyI')) iy -= 1;
          if (this.heldKeys.has('KeyK')) iy += 1;
        }

        if (ix !== 0 || iy !== 0) {
          p.touchedOnce = true;
          const len = Math.hypot(ix, iy);
          p.x += (ix / len) * kbSpeed * dt;
          p.y += (iy / len) * kbSpeed * dt;
        }
      }

      const clamped = this.clampToZone(p.id, p.x, p.y);
      p.x = clamped.x;
      p.y = clamped.y;

      if (dt > 0.0001) {
        const rawVx = (p.x - prevX) / dt;
        const rawVy = (p.y - prevY) / dt;
        p.vx = p.vx * 0.25 + rawVx * 0.75;
        p.vy = p.vy * 0.25 + rawVy * 0.75;
      }
    }
  }

  private stepAiPaddle(p: Paddle, dt: number, diff: AiDifficulty): void {
    const activeBalls = this.balls.filter((b) => b.active);
    if (activeBalls.length === 0) return;

    // Pick the ball most threatening to this paddle's goal
    const home = this.getPaddleHome(p.side);
    let chosen = activeBalls[0];
    let bestScore = Infinity;

    for (const b of activeBalls) {
      let dist = Math.hypot(b.x - home.x, b.y - home.y);
      // Bias toward balls heading toward this side
      if (p.side === 'top' && b.vy < 0) dist *= 0.65;
      if (p.side === 'bottom' && b.vy > 0) dist *= 0.65;
      if (p.side === 'left' && b.vx < 0) dist *= 0.65;
      if (p.side === 'right' && b.vx > 0) dist *= 0.65;
      if (dist < bestScore) {
        bestScore = dist;
        chosen = b;
      }
    }

    const params =
      diff === 'easy'
        ? { speed: 340, attackDist: 170, jitter: 28, reaction: 4.5 }
        : diff === 'normal'
          ? { speed: 520, attackDist: 250, jitter: 12, reaction: 7.5 }
          : { speed: 740, attackDist: 340, jitter: 4, reaction: 12 };

    const wobble = Math.sin(this.pulseTime * 3.1 + p.aiPhase) * params.jitter;
    let tx = home.x;
    let ty = home.y;

    const isVerticalSide = p.side === 'top' || p.side === 'bottom';
    const inMyZone =
      p.side === 'top'
        ? chosen.y < this.fieldH * (this.isSquare ? 0.36 : 0.48)
        : p.side === 'bottom'
          ? chosen.y > this.fieldH * (this.isSquare ? 0.64 : 0.52)
          : p.side === 'left'
            ? chosen.x < this.fieldW * 0.36
            : chosen.x > this.fieldW * 0.64;

    if (isVerticalSide) {
      const defendY = home.y;
      tx = chosen.x + wobble;
      // If ball is coming directly toward us in our half, charge smoothly to strike!
      const ballBehind = p.side === 'top' ? chosen.y < p.y - 6 : chosen.y > p.y + 6;
      if (ballBehind) {
        // Swing wide to avoid scoring an own goal
        tx = chosen.x < this.fieldW * 0.5 ? chosen.x + p.radius * 2.1 : chosen.x - p.radius * 2.1;
        ty = p.side === 'top' ? Math.max(p.radius + 10, chosen.y - p.radius) : Math.min(this.fieldH - p.radius - 10, chosen.y + p.radius);
      } else if (inMyZone && Math.hypot(chosen.x - p.x, chosen.y - p.y) < params.attackDist) {
        // Aim a strike straight toward the ball
        tx = chosen.x + (Math.random() - 0.5) * 4;
        ty = chosen.y + (p.side === 'top' ? -p.radius * 0.4 : p.radius * 0.4);
      } else {
        ty = defendY;
        const maxTrack = this.goalW * 0.72;
        tx = Math.max(this.fieldW * 0.5 - maxTrack, Math.min(this.fieldW * 0.5 + maxTrack, tx));
      }
    } else {
      const defendX = home.x;
      ty = chosen.y + wobble;
      const ballBehind = p.side === 'left' ? chosen.x < p.x - 6 : chosen.x > p.x + 6;
      if (ballBehind) {
        ty = chosen.y < this.fieldH * 0.5 ? chosen.y + p.radius * 2.1 : chosen.y - p.radius * 2.1;
        tx = p.side === 'left' ? Math.max(p.radius + 10, chosen.x - p.radius) : Math.min(this.fieldW - p.radius - 10, chosen.x + p.radius);
      } else if (inMyZone && Math.hypot(chosen.x - p.x, chosen.y - p.y) < params.attackDist) {
        ty = chosen.y;
        tx = chosen.x + (p.side === 'left' ? -p.radius * 0.4 : p.radius * 0.4);
      } else {
        tx = defendX;
        const maxTrack = this.goalW * 0.72;
        ty = Math.max(this.fieldH * 0.5 - maxTrack, Math.min(this.fieldH * 0.5 + maxTrack, ty));
      }
    }

    const clamped = this.clampToZone(p.id, tx, ty);
    p.aiTargetX += (clamped.x - p.aiTargetX) * Math.min(1, dt * params.reaction);
    p.aiTargetY += (clamped.y - p.aiTargetY) * Math.min(1, dt * params.reaction);

    const dx = p.aiTargetX - p.x;
    const dy = p.aiTargetY - p.y;
    const dist = Math.hypot(dx, dy);
    const maxStep = params.speed * dt;
    if (dist > maxStep && dist > 0.001) {
      p.x += (dx / dist) * maxStep;
      p.y += (dy / dist) * maxStep;
    } else {
      p.x = p.aiTargetX;
      p.y = p.aiTargetY;
    }
  }

  private stepPhysics(subDt: number): void {
    const isHockey = this.config.arena === 'hockey';
    const dragPer60 = isHockey ? 0.9988 : 0.9958;
    const wallRestitution = isHockey ? 0.95 : 0.9;
    const maxSpeed = isHockey ? 1480 : 1340;
    const dragFactor = Math.pow(dragPer60, subDt * 60);

    for (const b of this.balls) {
      if (!b.active) continue;

      // Subtle Magnus curve from soccer ball spin
      if (!isHockey && Math.abs(b.spin) > 0.1) {
        const curve = b.spin * 18 * subDt;
        const spd = Math.hypot(b.vx, b.vy);
        if (spd > 120) {
          const nx = -b.vy / spd;
          const ny = b.vx / spd;
          b.vx += nx * curve;
          b.vy += ny * curve;
        }
      }

      b.x += b.vx * subDt;
      b.y += b.vy * subDt;
      b.vx *= dragFactor;
      b.vy *= dragFactor;

      const spd = Math.hypot(b.vx, b.vy);
      if (spd > maxSpeed) {
        b.vx = (b.vx / spd) * maxSpeed;
        b.vy = (b.vy / spd) * maxSpeed;
      }

      // Segment collisions (walls, corner bevels, sealed steel gates)
      for (const seg of this.segments) {
        this.resolveBallSegment(b, seg, wallRestitution);
      }

      // Paddle collisions
      for (const p of this.paddles) {
        if (p.eliminated) continue;
        this.resolveBallPaddle(b, p);
      }
    }

    // Ball-to-ball collision in double-ball mode
    if (this.balls.length > 1) {
      for (let i = 0; i < this.balls.length; i++) {
        for (let j = i + 1; j < this.balls.length; j++) {
          const a = this.balls[i];
          const b = this.balls[j];
          if (!a.active || !b.active) continue;
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const dist = Math.hypot(dx, dy);
          const minDist = a.radius + b.radius;
          if (dist < minDist && dist > 0.0001) {
            const nx = dx / dist;
            const ny = dy / dist;
            const overlap = (minDist - dist) * 0.5;
            a.x -= nx * overlap;
            a.y -= ny * overlap;
            b.x += nx * overlap;
            b.y += ny * overlap;
            const rvx = b.vx - a.vx;
            const rvy = b.vy - a.vy;
            const vn = rvx * nx + rvy * ny;
            if (vn < 0) {
              const imp = -vn * 0.96;
              a.vx -= imp * nx;
              a.vy -= imp * ny;
              b.vx += imp * nx;
              b.vy += imp * ny;
              this.spawnSparks((a.x + b.x) * 0.5, (a.y + b.y) * 0.5, 5, '#F5F2EB', 160);
              this.sound.playWallBounce(Math.min(1, Math.abs(vn) / 600), this.config.arena);
            }
          }
        }
      }
    }

    // Goal detection (only while not already celebrating single-ball goal)
    if (this.goalPauseTimer <= 0 && this.pendingMatchEndTimer <= 0) {
      for (const b of this.balls) {
        if (!b.active) continue;
        const scoredSide = this.detectGoalSide(b);
        if (scoredSide) {
          this.handleGoal(scoredSide, b);
          break;
        }
      }
    }
  }

  private resolveBallSegment(b: Ball, seg: Segment, restitution: number): void {
    const abx = seg.x2 - seg.x1;
    const aby = seg.y2 - seg.y1;
    const abLenSq = abx * abx + aby * aby;
    if (abLenSq < 0.0001) return;

    const apx = b.x - seg.x1;
    const apy = b.y - seg.y1;
    const t = Math.max(0, Math.min(1, (apx * abx + apy * aby) / abLenSq));
    const cx = seg.x1 + t * abx;
    const cy = seg.y1 + t * aby;

    const dx = b.x - cx;
    const dy = b.y - cy;
    const distSq = dx * dx + dy * dy;
    if (distSq >= b.radius * b.radius) return;

    const dist = Math.sqrt(distSq);
    let nx = 0;
    let ny = -1;
    if (dist > 0.0001) {
      nx = dx / dist;
      ny = dy / dist;
    } else {
      // Fallback perpendicular to segment
      const len = Math.sqrt(abLenSq);
      nx = -aby / len;
      ny = abx / len;
    }

    const overlap = b.radius - dist;
    b.x += nx * overlap;
    b.y += ny * overlap;

    const vn = b.vx * nx + b.vy * ny;
    if (vn < 0) {
      const bounce = seg.kind === 'corner' ? Math.min(1, restitution + 0.04) : restitution;
      b.vx -= (1 + bounce) * vn * nx;
      b.vy -= (1 + bounce) * vn * ny;

      const impactSpd = Math.abs(vn);
      if (impactSpd > 110) {
        const intensity = Math.min(1, impactSpd / 850);
        this.sound.playWallBounce(intensity, this.config.arena);
        this.spawnSparks(
          cx,
          cy,
          impactSpd > 550 ? 9 : 4,
          seg.kind === 'corner' ? '#E6C27A' : this.config.arena === 'hockey' ? '#60A5FA' : '#F8FAFC',
          120 + intensity * 260
        );
        if (impactSpd > 750) {
          this.shakeMag = Math.max(this.shakeMag, 3.5);
        }
      }
    }
  }

  private resolveBallPaddle(b: Ball, p: Paddle): void {
    const dx = b.x - p.x;
    const dy = b.y - p.y;
    const minDist = b.radius + p.radius;
    const distSq = dx * dx + dy * dy;
    if (distSq >= minDist * minDist) return;

    const dist = Math.sqrt(distSq) || 0.001;
    const nx = dx / dist;
    const ny = dy / dist;

    // Strictly separate ball out of paddle
    const overlap = minDist - dist;
    b.x += nx * overlap;
    b.y += ny * overlap;

    // Relative velocity along contact normal
    const rvx = b.vx - p.vx;
    const rvy = b.vy - p.vy;
    const vn = rvx * nx + rvy * ny;

    if (vn < 0) {
      const e = this.config.arena === 'hockey' ? 0.96 : 0.91;
      const impulse = -(1 + e) * vn;
      b.vx += impulse * nx + p.vx * 0.34;
      b.vy += impulse * ny + p.vy * 0.34;

      // Tangential spin for soccer ball curve shots
      const tx = -ny;
      const ty = nx;
      const vt = (p.vx - b.vx) * tx + (p.vy - b.vy) * ty;
      b.spin += vt * (this.config.arena === 'soccer' ? 0.014 : 0.003);

      // Ensure responsive forward knock even on gentle taps
      const outVn = b.vx * nx + b.vy * ny;
      const minOut = 210;
      if (outVn < minOut) {
        b.vx += (minOut - outVn) * nx;
        b.vy += (minOut - outVn) * ny;
      }

      const impactSpeed = Math.abs(vn) + Math.hypot(p.vx, p.vy) * 0.35;
      const intensity = Math.min(1, impactSpeed / 980);
      const isSmash = impactSpeed > 780;

      if (b.lastTouchId !== p.id && this.screen === 'PLAYING') {
        this.rallyHits += 1;
        if (this.rallyHits > this.maxRallyHits) {
          this.maxRallyHits = this.rallyHits;
        }
      }
      b.lastTouchId = p.id;
      p.flash = isSmash ? 1 : 0.72;
      p.scalePulse = isSmash ? 1.12 : 1.07;
      b.hitFlash = isSmash ? 1 : 0.6;

      this.sound.playPaddleHit(intensity, this.config.arena);

      const contactX = p.x + nx * p.radius;
      const contactY = p.y + ny * p.radius;
      const palette = PLAYER_PALETTES[p.id];
      this.spawnSparks(
        contactX,
        contactY,
        isSmash ? 16 : 7,
        isSmash ? '#FDE68A' : palette.lightColor,
        140 + intensity * 380
      );

      if (isSmash) {
        this.hitstopTimer = this.screen === 'PLAYING' ? 0.036 : 0;
        this.shakeMag = Math.max(this.shakeMag, this.screen === 'PLAYING' ? 8 : 3);
        this.spawnShockwave(contactX, contactY, 96, palette.lightColor, 4);
      } else if (intensity > 0.45) {
        this.shakeMag = Math.max(this.shakeMag, 2.5);
        this.spawnShockwave(contactX, contactY, 54, palette.lightColor, 2.5);
      }
    }
  }

  private detectGoalSide(b: Ball): Side | null {
    const gHalf = this.goalW * 0.5;
    const cx = this.fieldW * 0.5;
    const cy = this.fieldH * 0.5;
    const triggerDepth = b.radius * 0.35;

    const isOpen = (side: Side) => {
      const p = this.paddles.find((pad) => pad.side === side);
      return p && !p.eliminated;
    };

    if (b.y > this.fieldH + triggerDepth && Math.abs(b.x - cx) < gHalf && isOpen('bottom')) {
      return 'bottom';
    }
    if (b.y < -triggerDepth && Math.abs(b.x - cx) < gHalf && isOpen('top')) {
      return 'top';
    }
    if (this.isSquare) {
      if (b.x < -triggerDepth && Math.abs(b.y - cy) < gHalf && isOpen('left')) {
        return 'left';
      }
      if (b.x > this.fieldW + triggerDepth && Math.abs(b.y - cy) < gHalf && isOpen('right')) {
        return 'right';
      }
    }
    return null;
  }

  private handleGoal(concededSide: Side, ball: Ball): void {
    const conceded = this.paddles.find((p) => p.side === concededSide);
    if (!conceded) return;

    this.netVel[concededSide] += 360;
    this.goalFlash[concededSide] = 1;
    this.kickoffSide = concededSide;

    // Demo exhibition just bounces & resets cleanly
    if (this.screen === 'TITLE') {
      if (this.demoGoalCooldown > 0) return;
      this.demoGoalCooldown = 0.8;
      this.spawnGoalConfetti(concededSide, '#FDE68A');
      this.goalPauseTimer = 0.9;
      return;
    }

    this.totalGoals += 1;
    if (this.fastestGoalSec === null || this.timeSinceLastGoal < this.fastestGoalSec) {
      this.fastestGoalSec = Math.round(this.timeSinceLastGoal * 10) / 10;
    }
    this.timeSinceLastGoal = 0;

    let scorerPalette = PLAYER_PALETTES[0];
    let eliminatedNow = false;

    if (!this.isSquare) {
      // 1P / 2P: Opponent scores +1
      const scorer = this.paddles.find((p) => p.side !== concededSide)!;
      scorer.score += 1;
      scorerPalette = PLAYER_PALETTES[scorer.id];

      this.sound.playGoal(false);
      this.shakeMag = 14;
      this.hitstopTimer = 0.065;
      this.spawnGoalConfetti(concededSide, scorerPalette.lightColor);
      this.callouts.push({
        text: 'GOL!',
        subtext: `${scorerPalette.label}${scorer.isAi ? ' (AI)' : ''}`,
        color: scorerPalette.color,
        life: 1.15,
        maxLife: 1.15,
        forSide: 'all',
      });

      if (scorer.score >= this.config.targetScore) {
        this.pendingWinnerId = scorer.id;
        this.pendingMatchEndTimer = 1.2;
        this.goalPauseTimer = 2;
        return;
      }
    } else {
      // 4P: Conceded player loses 1 life; last toucher gets +1 goal credit
      conceded.lives = Math.max(0, conceded.lives - 1);
      const lastTouch =
        ball.lastTouchId >= 0 && ball.lastTouchId !== conceded.id ? this.paddles[ball.lastTouchId] : null;
      if (lastTouch && !lastTouch.eliminated) {
        lastTouch.score += 1;
        scorerPalette = PLAYER_PALETTES[lastTouch.id];
      } else {
        scorerPalette = PLAYER_PALETTES[conceded.id];
      }

      if (conceded.lives <= 0) {
        conceded.eliminated = true;
        this.eliminationCounter += 1;
        conceded.eliminatedAtOrder = this.eliminationCounter;
        eliminatedNow = true;
        this.rebuildSegments();
      }

      this.sound.playGoal(eliminatedNow);
      this.shakeMag = eliminatedNow ? 18 : 12;
      this.hitstopTimer = 0.055;
      this.spawnGoalConfetti(concededSide, eliminatedNow ? '#FCA5A5' : scorerPalette.lightColor);
      this.callouts.push({
        text: eliminatedNow ? 'GUGUR!' : 'GOL!',
        subtext: eliminatedNow ? PLAYER_PALETTES[conceded.id].label : `${PLAYER_PALETTES[conceded.id].shortLabel} -1 Nyawa`,
        color: eliminatedNow ? '#EF4444' : scorerPalette.color,
        life: 1.15,
        maxLife: 1.15,
        forSide: 'all',
      });

      const survivors = this.paddles.filter((p) => !p.eliminated);
      if (survivors.length <= 1) {
        const winner = survivors[0] || this.paddles[0];
        this.pendingWinnerId = winner.id;
        this.pendingMatchEndTimer = 1.35;
        this.goalPauseTimer = 2;
        return;
      }
    }

    // If double ball and not eliminating a player, respawn only the scored ball so frenzy continues!
    if (this.config.doubleBall && !eliminatedNow) {
      ball.active = false;
      ball.respawnTimer = 0.9;
      ball.x = this.fieldW * 0.5;
      ball.y = this.fieldH * 0.5;
      ball.vx = 0;
      ball.vy = 0;
      ball.trail = [];
    } else {
      this.goalPauseTimer = 1.1;
    }
  }

  private finishMatch(winnerId: number): void {
    this.screen = 'GAME_OVER';
    this.sound.setMusicContext(this.config.arena, this.screen);
    this.activePointers.clear();
    this.heldKeys.clear();
    this.sound.playVictory();

    const players: PlayerResult[] = this.paddles.map((p) => {
      const pal = PLAYER_PALETTES[p.id];
      return {
        id: p.id,
        label: pal.label,
        shortLabel: pal.shortLabel,
        color: pal.color,
        isAi: p.isAi,
        score: p.score,
        lives: p.lives,
        eliminated: p.eliminated,
        rank: 1,
      };
    });

    if (this.isSquare) {
      players.sort((a, b) => {
        if (a.eliminated !== b.eliminated) return a.eliminated ? 1 : -1;
        if (b.lives !== a.lives) return b.lives - a.lives;
        const pa = this.paddles[a.id];
        const pb = this.paddles[b.id];
        if (pb.eliminatedAtOrder !== pa.eliminatedAtOrder) return pb.eliminatedAtOrder - pa.eliminatedAtOrder;
        return b.score - a.score;
      });
    } else {
      players.sort((a, b) => b.score - a.score);
    }
    players.forEach((pl, idx) => {
      pl.rank = idx + 1;
    });

    const winnerPal = PLAYER_PALETTES[winnerId];
    const winnerPaddle = this.paddles[winnerId];
    const summary: MatchSummary = {
      mode: this.config.mode,
      arena: this.config.arena,
      winnerId,
      winnerLabel: winnerPal.label,
      winnerColor: winnerPal.color,
      winnerIsAi: winnerPaddle ? winnerPaddle.isAi : false,
      players,
      durationSec: Math.max(1, Math.round(this.matchTimeSec)),
      totalGoals: this.totalGoals,
      fastestGoalSec: this.fastestGoalSec,
      maxRallyHits: this.maxRallyHits,
      maxBallSpeedKmh: Math.round(this.maxBallSpeed * 0.085),
    };
    this.callbacks.onMatchEnd(summary);
  }

  private spawnSparks(x: number, y: number, count: number, color: string, speed: number): void {
    let spawned = 0;
    for (let i = 0; i < this.particles.length && spawned < count; i++) {
      const p = this.particles[i];
      if (p.active) continue;
      const ang = Math.random() * Math.PI * 2;
      const spd = speed * (0.4 + Math.random() * 0.8);
      p.active = true;
      p.x = x;
      p.y = y;
      p.vx = Math.cos(ang) * spd;
      p.vy = Math.sin(ang) * spd;
      p.size = 2.5 + Math.random() * 3.5;
      p.maxLife = 0.25 + Math.random() * 0.28;
      p.life = p.maxLife;
      p.color = color;
      p.drag = 0.91;
      p.gravity = 0;
      spawned++;
    }
  }

  private spawnGoalConfetti(side: Side, primaryColor: string): void {
    const cx = this.fieldW * 0.5;
    const cy = this.fieldH * 0.5;
    const origin =
      side === 'bottom'
        ? { x: cx, y: this.fieldH }
        : side === 'top'
          ? { x: cx, y: 0 }
          : side === 'left'
            ? { x: 0, y: cy }
            : { x: this.fieldW, y: cy };
    const baseAngle =
      side === 'bottom' ? -Math.PI * 0.5 : side === 'top' ? Math.PI * 0.5 : side === 'left' ? 0 : Math.PI;
    const colors = [primaryColor, '#F8FAFC', '#FBBF24', '#34D399'];

    let spawned = 0;
    for (let i = 0; i < this.particles.length && spawned < 42; i++) {
      const p = this.particles[i];
      if (p.active) continue;
      const ang = baseAngle + (Math.random() - 0.5) * 1.45;
      const spd = 220 + Math.random() * 520;
      p.active = true;
      p.x = origin.x + (side === 'left' || side === 'right' ? 0 : (Math.random() - 0.5) * this.goalW * 0.7);
      p.y = origin.y + (side === 'top' || side === 'bottom' ? 0 : (Math.random() - 0.5) * this.goalW * 0.7);
      p.vx = Math.cos(ang) * spd;
      p.vy = Math.sin(ang) * spd;
      p.size = 4 + Math.random() * 5.5;
      p.maxLife = 0.65 + Math.random() * 0.55;
      p.life = p.maxLife;
      p.color = colors[spawned % colors.length];
      p.drag = 0.94;
      p.gravity = 0;
      spawned++;
    }
    this.spawnShockwave(origin.x, origin.y, 220, primaryColor, 6);
  }

  private spawnShockwave(x: number, y: number, maxRadius: number, color: string, lineWidth: number): void {
    this.shockwaves.push({
      x,
      y,
      radius: 10,
      maxRadius,
      alpha: 0.9,
      color,
      lineWidth,
    });
  }

  private updateParticles(dt: number): void {
    for (const p of this.particles) {
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        continue;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      const damp = Math.pow(p.drag, dt * 60);
      p.vx *= damp;
      p.vy *= damp;
      p.vy += p.gravity * dt;
    }
  }

  private updateShockwaves(dt: number): void {
    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const s = this.shockwaves[i];
      s.radius += (s.maxRadius - s.radius) * Math.min(1, dt * 11);
      s.alpha -= dt * 2.6;
      if (s.alpha <= 0.02) {
        this.shockwaves.splice(i, 1);
      }
    }
  }

  private updateCallouts(dt: number): void {
    for (let i = this.callouts.length - 1; i >= 0; i--) {
      const c = this.callouts[i];
      c.life -= dt;
      if (c.life <= 0) this.callouts.splice(i, 1);
    }
  }

  // ==================== RENDERING ====================

  private render(): void {
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    // Warm dark room surround behind tabletop
    const bg = ctx.createRadialGradient(
      this.viewW * 0.5,
      this.viewH * 0.5,
      Math.min(this.viewW, this.viewH) * 0.15,
      this.viewW * 0.5,
      this.viewH * 0.5,
      Math.max(this.viewW, this.viewH) * 0.78
    );
    if (this.config.arena === 'soccer') {
      bg.addColorStop(0, '#1D2922');
      bg.addColorStop(1, '#0C110E');
    } else {
      bg.addColorStop(0, '#1E2936');
      bg.addColorStop(1, '#0B1016');
    }
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, this.viewW, this.viewH);

    // Apply viewport transform + camera shake
    const sx = (Math.random() - 0.5) * 2 * this.shakeMag;
    const sy = (Math.random() - 0.5) * 2 * this.shakeMag;
    ctx.save();
    ctx.translate(this.offsetX + sx * this.scale, this.offsetY + sy * this.scale);
    ctx.scale(this.scale, this.scale);

    // 1. Table outer shadow
    this.drawTableShadow(ctx);

    // 2. Goal pockets (underneath rail lip)
    this.drawGoalPockets(ctx);

    // 3. Textured surface (turf or ice)
    if (this.textures) {
      ctx.save();
      this.traceArenaPath(ctx);
      ctx.clip();
      ctx.drawImage(this.textures.surfaceCanvas, 0, 0, this.fieldW, this.fieldH);
      this.drawFieldMarkings(ctx);
      this.drawZoneGuides(ctx);
      this.drawOnTableScores(ctx);
      ctx.restore();
    }

    // 4. Walnut beveled frame rails & brass corner bumpers
    this.drawWoodFrame(ctx);

    // 5. Eliminated steel gates (4P)
    this.drawEliminatedGates(ctx);

    // 6. Shockwaves under pieces
    for (const s of this.shockwaves) {
      ctx.save();
      ctx.strokeStyle = s.color;
      ctx.globalAlpha = Math.max(0, s.alpha);
      ctx.lineWidth = s.lineWidth;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // 7. Ball velocity trails & balls
    for (const b of this.balls) {
      if (b.active) {
        this.drawBallTrail(ctx, b);
        this.drawBall(ctx, b);
      }
    }

    // 8. Paddles
    for (const p of this.paddles) {
      if (!p.eliminated) {
        this.drawPaddle(ctx, p);
      }
    }

    // 9. Pooled sparks & confetti
    for (const pt of this.particles) {
      if (!pt.active) continue;
      const alpha = Math.max(0, pt.life / pt.maxLife);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, pt.size * (0.4 + alpha * 0.6), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // 10. Countdown & Goal callouts (dual-rotated for real tabletop play!)
    this.drawCountdown(ctx);
    this.drawCallouts(ctx);

    ctx.restore();
  }

  private traceArenaPath(ctx: CanvasRenderingContext2D): void {
    const W = this.fieldW;
    const H = this.fieldH;
    const c = this.cornerSize;
    ctx.beginPath();
    ctx.moveTo(c, 0);
    ctx.lineTo(W - c, 0);
    ctx.lineTo(W, c);
    ctx.lineTo(W, H - c);
    ctx.lineTo(W - c, H);
    ctx.lineTo(c, H);
    ctx.lineTo(0, H - c);
    ctx.lineTo(0, c);
    ctx.closePath();
  }

  private drawTableShadow(ctx: CanvasRenderingContext2D): void {
    ctx.save();
    ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
    ctx.beginPath();
    ctx.roundRect(-RAIL_W + 6, -RAIL_W + 18, this.fieldW + RAIL_W * 2, this.fieldH + RAIL_W * 2, 42);
    ctx.fill();
    ctx.restore();
  }

  private drawGoalPockets(ctx: CanvasRenderingContext2D): void {
    const sides: Side[] = this.isSquare ? ['bottom', 'top', 'left', 'right'] : ['bottom', 'top'];
    const gHalf = this.goalW * 0.5;
    const cx = this.fieldW * 0.5;
    const cy = this.fieldH * 0.5;

    for (const side of sides) {
      const p = this.paddles.find((pad) => pad.side === side);
      const pal = p ? PLAYER_PALETTES[p.id] : PLAYER_PALETTES[0];
      const flex = this.netFlex[side];
      const flash = this.goalFlash[side];

      ctx.save();
      let x = 0;
      let y = 0;
      let w = 0;
      let h = 0;
      if (side === 'top') {
        x = cx - gHalf;
        y = -GOAL_DEPTH - flex * 0.45;
        w = this.goalW;
        h = GOAL_DEPTH + 10 + flex * 0.45;
      } else if (side === 'bottom') {
        x = cx - gHalf;
        y = this.fieldH - 10;
        w = this.goalW;
        h = GOAL_DEPTH + 10 + flex * 0.45;
      } else if (side === 'left') {
        x = -GOAL_DEPTH - flex * 0.45;
        y = cy - gHalf;
        w = GOAL_DEPTH + 10 + flex * 0.45;
        h = this.goalW;
      } else {
        x = this.fieldW - 10;
        y = cy - gHalf;
        w = GOAL_DEPTH + 10 + flex * 0.45;
        h = this.goalW;
      }

      // Dark recessed pocket interior
      ctx.fillStyle = '#0F1412';
      ctx.fillRect(x, y, w, h);

      // Team color backing tint inside goal pocket
      ctx.fillStyle = pal.color;
      ctx.globalAlpha = 0.22 + flash * 0.5;
      ctx.fillRect(x, y, w, h);
      ctx.globalAlpha = 1;

      // Crosshatch goal net mesh
      ctx.strokeStyle = this.config.arena === 'soccer' ? 'rgba(248, 250, 252, 0.28)' : 'rgba(226, 232, 240, 0.25)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      const step = 16;
      for (let gx = x; gx <= x + w; gx += step) {
        ctx.moveTo(gx, y);
        ctx.lineTo(gx, y + h);
      }
      for (let gy = y; gy <= y + h; gy += step) {
        ctx.moveTo(x, gy);
        ctx.lineTo(x + w, gy);
      }
      ctx.stroke();

      // Solid brass/steel outer net frame border
      ctx.strokeStyle = pal.color;
      ctx.lineWidth = 5;
      ctx.strokeRect(x, y, w, h);
      ctx.restore();
    }
  }

  private drawFieldMarkings(ctx: CanvasRenderingContext2D): void {
    const W = this.fieldW;
    const H = this.fieldH;
    const cx = W * 0.5;
    const cy = H * 0.5;
    const gHalf = this.goalW * 0.5;
    const isSoccer = this.config.arena === 'soccer';

    ctx.save();
    if (isSoccer) {
      ctx.strokeStyle = 'rgba(248, 250, 252, 0.58)';
      ctx.lineWidth = 4;

      if (!this.isSquare) {
        // Halfway line
        ctx.beginPath();
        ctx.moveTo(0, cy);
        ctx.lineTo(W, cy);
        ctx.stroke();
      } else {
        // Subtle diagonal quadrant lines for 4P square stadium
        ctx.strokeStyle = 'rgba(248, 250, 252, 0.24)';
        ctx.setLineDash([12, 12]);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(W, H);
        ctx.moveTo(W, 0);
        ctx.lineTo(0, H);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.strokeStyle = 'rgba(248, 250, 252, 0.58)';
      }

      // Center circle & spot
      ctx.beginPath();
      ctx.arc(cx, cy, this.isSquare ? 88 : 78, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = 'rgba(248, 250, 252, 0.7)';
      ctx.beginPath();
      ctx.arc(cx, cy, 6, 0, Math.PI * 2);
      ctx.fill();

      // Goal creases / penalty boxes
      const boxR = gHalf + 26;
      const boxDepth = this.isSquare ? 86 : 112;
      ctx.strokeRect(cx - boxR, -4, boxR * 2, boxDepth);
      ctx.strokeRect(cx - boxR, H - boxDepth + 4, boxR * 2, boxDepth);
      if (this.isSquare) {
        ctx.strokeRect(-4, cy - boxR, boxDepth, boxR * 2);
        ctx.strokeRect(W - boxDepth + 4, cy - boxR, boxDepth, boxR * 2);
      }

      // Goal line stripes
      ctx.lineWidth = 6;
      for (const p of this.paddles) {
        ctx.strokeStyle = PLAYER_PALETTES[p.id].lightColor;
        ctx.globalAlpha = p.eliminated ? 0.2 : 0.75;
        ctx.beginPath();
        if (p.side === 'top') {
          ctx.moveTo(cx - gHalf, 3);
          ctx.lineTo(cx + gHalf, 3);
        } else if (p.side === 'bottom') {
          ctx.moveTo(cx - gHalf, H - 3);
          ctx.lineTo(cx + gHalf, H - 3);
        } else if (p.side === 'left') {
          ctx.moveTo(3, cy - gHalf);
          ctx.lineTo(3, cy + gHalf);
        } else {
          ctx.moveTo(W - 3, cy - gHalf);
          ctx.lineTo(W - 3, cy + gHalf);
        }
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    } else {
      // Classic Air Hockey Rink markings
      ctx.lineWidth = 4;
      if (!this.isSquare) {
        ctx.strokeStyle = 'rgba(220, 38, 38, 0.55)';
        ctx.beginPath();
        ctx.moveTo(0, cy);
        ctx.lineTo(W, cy);
        ctx.stroke();

        // Blue attacking lines
        ctx.strokeStyle = 'rgba(37, 99, 235, 0.35)';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(0, cy - 175);
        ctx.lineTo(W, cy - 175);
        ctx.moveTo(0, cy + 175);
        ctx.lineTo(W, cy + 175);
        ctx.stroke();
      } else {
        ctx.strokeStyle = 'rgba(37, 99, 235, 0.22)';
        ctx.setLineDash([10, 12]);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(W, H);
        ctx.moveTo(W, 0);
        ctx.lineTo(0, H);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // Center faceoff ring
      ctx.strokeStyle = 'rgba(220, 38, 38, 0.55)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(cx, cy, this.isSquare ? 88 : 78, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = 'rgba(37, 99, 235, 0.55)';
      ctx.beginPath();
      ctx.arc(cx, cy, 8, 0, Math.PI * 2);
      ctx.fill();

      // Goal semi-circle creases
      const creaseR = gHalf + 8;
      for (const p of this.paddles) {
        const pal = PLAYER_PALETTES[p.id];
        ctx.fillStyle = pal.color;
        ctx.globalAlpha = 0.08;
        ctx.beginPath();
        if (p.side === 'top') {
          ctx.arc(cx, 0, creaseR, 0, Math.PI);
        } else if (p.side === 'bottom') {
          ctx.arc(cx, H, creaseR, Math.PI, Math.PI * 2);
        } else if (p.side === 'left') {
          ctx.arc(0, cy, creaseR, -Math.PI * 0.5, Math.PI * 0.5);
        } else {
          ctx.arc(W, cy, creaseR, Math.PI * 0.5, Math.PI * 1.5);
        }
        ctx.fill();

        ctx.globalAlpha = p.eliminated ? 0.2 : 0.65;
        ctx.strokeStyle = pal.color;
        ctx.lineWidth = 4;
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
    ctx.restore();
  }

  private drawZoneGuides(ctx: CanvasRenderingContext2D): void {
    if (this.screen !== 'PLAYING') return;
    // Gentle fading "slide here" cue arrows for untouched human players
    for (const p of this.paddles) {
      if (p.isAi || p.eliminated || p.touchedOnce) continue;
      const pulse = 0.45 + Math.sin(this.pulseTime * 5) * 0.25;
      const pal = PLAYER_PALETTES[p.id];
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(pal.rotation);
      ctx.strokeStyle = this.config.arena === 'soccer' ? '#F8FAFC' : pal.color;
      ctx.globalAlpha = pulse;
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      // Left / right slide chevrons beside paddle
      for (const dir of [-1, 1]) {
        const ax = dir * (p.radius + 26);
        ctx.beginPath();
        ctx.moveTo(ax, -9);
        ctx.lineTo(ax + dir * 10, 0);
        ctx.lineTo(ax, 9);
        ctx.stroke();
      }

      ctx.font = '700 14px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillStyle = this.config.arena === 'soccer' ? '#F8FAFC' : '#1E293B';
      ctx.fillText('GESER', 0, p.radius + 14);
      ctx.restore();
    }
  }

  private drawOnTableScores(ctx: CanvasRenderingContext2D): void {
    if (this.screen === 'TITLE') return;
    const W = this.fieldW;
    const H = this.fieldH;
    const isSoccer = this.config.arena === 'soccer';

    for (const p of this.paddles) {
      const pal = PLAYER_PALETTES[p.id];
      ctx.save();

      if (!this.isSquare) {
        const y = p.side === 'bottom' ? H * 0.5 + 78 : H * 0.5 - 78;
        ctx.translate(W * 0.5, y);
        ctx.rotate(pal.rotation);

        // Clean baked-in court score numeral (tabular geometric)
        ctx.font = '800 84px "Outfit", system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = isSoccer ? 'rgba(255, 255, 255, 0.24)' : 'rgba(15, 23, 42, 0.16)';
        ctx.fillText(String(p.score), 0, 0);

        // Team label & target indicator
        ctx.font = '700 13px "Plus Jakarta Sans", system-ui, sans-serif';
        ctx.fillStyle = isSoccer ? 'rgba(255, 255, 255, 0.58)' : 'rgba(15, 23, 42, 0.52)';
        const lbl = `${pal.shortLabel}${p.isAi ? ' AI' : ''} · Target ${this.config.targetScore}`;
        ctx.fillText(lbl, 0, 50);
      } else {
        // 4P square arena: life diamonds + short label near each player's edge
        const offset = 152;
        const pos =
          p.side === 'bottom'
            ? { x: W * 0.5, y: H - offset }
            : p.side === 'top'
              ? { x: W * 0.5, y: offset }
              : p.side === 'left'
                ? { x: offset, y: H * 0.5 }
                : { x: W - offset, y: H * 0.5 };

        ctx.translate(pos.x, pos.y);
        ctx.rotate(pal.rotation);

        if (p.eliminated) {
          ctx.font = '800 22px "Outfit", system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillStyle = isSoccer ? 'rgba(252, 165, 165, 0.7)' : 'rgba(185, 28, 28, 0.65)';
          ctx.fillText('GUGUR', 0, 0);
        } else {
          // Life pips row
          const total = this.config.targetScore;
          const gap = 22;
          const startX = -((total - 1) * gap) * 0.5;
          for (let i = 0; i < total; i++) {
            const alive = i < p.lives;
            ctx.beginPath();
            ctx.arc(startX + i * gap, 0, alive ? 7 : 5.5, 0, Math.PI * 2);
            if (alive) {
              ctx.fillStyle = pal.color;
              ctx.fill();
              ctx.lineWidth = 2;
              ctx.strokeStyle = isSoccer ? 'rgba(255,255,255,0.85)' : '#FFFFFF';
              ctx.stroke();
            } else {
              ctx.fillStyle = isSoccer ? 'rgba(0,0,0,0.28)' : 'rgba(15,23,42,0.16)';
              ctx.fill();
            }
          }
          ctx.font = '700 13px "Plus Jakarta Sans", system-ui, sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'top';
          ctx.fillStyle = isSoccer ? 'rgba(255,255,255,0.62)' : 'rgba(15,23,42,0.52)';
          ctx.fillText(pal.shortLabel, 0, 14);
        }
      }
      ctx.restore();
    }
  }

  private drawWoodFrame(ctx: CanvasRenderingContext2D): void {
    const W = this.fieldW;
    const H = this.fieldH;
    const c = this.cornerSize;
    const gHalf = this.goalW * 0.5;
    const cx = W * 0.5;
    const cy = H * 0.5;

    ctx.save();
    const drawRailSeg = (x1: number, y1: number, x2: number, y2: number, thickness: number, isCorner: boolean) => {
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      if (isCorner) {
        // Polished brushed brass corner bumper
        ctx.strokeStyle = '#6B4F21';
        ctx.lineWidth = thickness + 8;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();

        ctx.strokeStyle = '#D4A359';
        ctx.lineWidth = thickness - 2;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();

        ctx.strokeStyle = 'rgba(255, 245, 210, 0.45)';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
        return;
      }

      // Rich walnut wood rail with subtle inner bevel highlight
      ctx.strokeStyle = '#1E1109';
      ctx.lineWidth = thickness + 6;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();

      ctx.strokeStyle = this.textures?.woodPattern || '#4E2F1B';
      ctx.lineWidth = thickness;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(235, 195, 140, 0.2)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    };

    const rOff = RAIL_W * 0.5;
    // Top rails
    drawRailSeg(c - 4, -rOff, cx - gHalf - 6, -rOff, RAIL_W, false);
    drawRailSeg(cx + gHalf + 6, -rOff, W - c + 4, -rOff, RAIL_W, false);
    // Bottom rails
    drawRailSeg(c - 4, H + rOff, cx - gHalf - 6, H + rOff, RAIL_W, false);
    drawRailSeg(cx + gHalf + 6, H + rOff, W - c + 4, H + rOff, RAIL_W, false);

    if (this.isSquare) {
      drawRailSeg(-rOff, c - 4, -rOff, cy - gHalf - 6, RAIL_W, false);
      drawRailSeg(-rOff, cy + gHalf + 6, -rOff, H - c + 4, RAIL_W, false);
      drawRailSeg(W + rOff, c - 4, W + rOff, cy - gHalf - 6, RAIL_W, false);
      drawRailSeg(W + rOff, cy + gHalf + 6, W + rOff, H - c + 4, RAIL_W, false);
    } else {
      drawRailSeg(-rOff, c - 4, -rOff, H - c + 4, RAIL_W, false);
      drawRailSeg(W + rOff, c - 4, W + rOff, H - c + 4, RAIL_W, false);
    }

    // 4 Corner brass bevels shifted outward by half thickness so inner face lines up with physics segment
    const diag = rOff * 0.7071;
    drawRailSeg(c - diag, -diag, -diag, c - diag, RAIL_W, true);
    drawRailSeg(W - c + diag, -diag, W + diag, c - diag, RAIL_W, true);
    drawRailSeg(W + diag, H - c + diag, W - c + diag, H + diag, RAIL_W, true);
    drawRailSeg(-diag, H - c + diag, c - diag, H + diag, RAIL_W, true);

    // Goal post brass caps
    const posts: Vec2[] = [
      { x: cx - gHalf, y: 0 },
      { x: cx + gHalf, y: 0 },
      { x: cx - gHalf, y: H },
      { x: cx + gHalf, y: H },
    ];
    if (this.isSquare) {
      posts.push(
        { x: 0, y: cy - gHalf },
        { x: 0, y: cy + gHalf },
        { x: W, y: cy - gHalf },
        { x: W, y: cy + gHalf }
      );
    }
    for (const post of posts) {
      ctx.fillStyle = '#B8873D';
      ctx.beginPath();
      ctx.arc(post.x, post.y, 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#F3D692';
      ctx.beginPath();
      ctx.arc(post.x - 2, post.y - 2, 4, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  private drawEliminatedGates(ctx: CanvasRenderingContext2D): void {
    if (!this.isSquare) return;
    const cx = this.fieldW * 0.5;
    const cy = this.fieldH * 0.5;
    const gHalf = this.goalW * 0.5;

    for (const p of this.paddles) {
      if (!p.eliminated) continue;
      ctx.save();
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 14;
      ctx.lineCap = 'butt';
      ctx.beginPath();
      if (p.side === 'top') {
        ctx.moveTo(cx - gHalf, 0);
        ctx.lineTo(cx + gHalf, 0);
      } else if (p.side === 'bottom') {
        ctx.moveTo(cx - gHalf, this.fieldH);
        ctx.lineTo(cx + gHalf, this.fieldH);
      } else if (p.side === 'left') {
        ctx.moveTo(0, cy - gHalf);
        ctx.lineTo(0, cy + gHalf);
      } else {
        ctx.moveTo(this.fieldW, cy - gHalf);
        ctx.lineTo(this.fieldW, cy + gHalf);
      }
      ctx.stroke();

      // Caution dashed stripe
      ctx.strokeStyle = '#94A3B8';
      ctx.lineWidth = 4;
      ctx.setLineDash([14, 14]);
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawBallTrail(ctx: CanvasRenderingContext2D, b: Ball): void {
    if (b.trail.length < 2) return;
    ctx.save();
    for (let i = 0; i < b.trail.length; i++) {
      const t = b.trail[i];
      const ratio = (i + 1) / b.trail.length;
      const isHot = t.speed > 860;
      ctx.fillStyle = isHot
        ? `rgba(251, 191, 36, ${ratio * 0.36})`
        : this.config.arena === 'hockey'
          ? `rgba(37, 99, 235, ${ratio * 0.24})`
          : `rgba(248, 250, 252, ${ratio * 0.22})`;
      ctx.beginPath();
      ctx.arc(t.x, t.y, b.radius * (0.35 + ratio * 0.55), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawBall(ctx: CanvasRenderingContext2D, b: Ball): void {
    ctx.save();
    // Soft grounded shadow
    const shX = (b.x - this.fieldW * 0.5) * 0.015;
    const shY = (b.y - this.fieldH * 0.5) * 0.015 + 5;
    ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
    ctx.beginPath();
    ctx.arc(b.x + shX, b.y + shY, b.radius * 0.98, 0, Math.PI * 2);
    ctx.fill();

    ctx.translate(b.x, b.y);
    ctx.rotate(b.angle);

    if (this.config.arena === 'soccer') {
      // Classic stitched leather soccer ball
      const grad = ctx.createRadialGradient(-b.radius * 0.3, -b.radius * 0.3, 2, 0, 0, b.radius);
      grad.addColorStop(0, '#FFFFFF');
      grad.addColorStop(0.75, '#E2E8F0');
      grad.addColorStop(1, '#94A3B8');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, b.radius, 0, Math.PI * 2);
      ctx.fill();

      // Center pentagon
      ctx.fillStyle = '#18181B';
      this.tracePolygon(ctx, 0, 0, b.radius * 0.42, 5, -Math.PI * 0.5);
      ctx.fill();

      // Surrounding seam spokes & outer patches
      ctx.strokeStyle = '#334155';
      ctx.lineWidth = 1.6;
      for (let i = 0; i < 5; i++) {
        const a = -Math.PI * 0.5 + (i * Math.PI * 2) / 5;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * b.radius * 0.42, Math.sin(a) * b.radius * 0.42);
        ctx.lineTo(Math.cos(a) * b.radius * 0.98, Math.sin(a) * b.radius * 0.98);
        ctx.stroke();

        ctx.fillStyle = '#18181B';
        ctx.beginPath();
        ctx.arc(Math.cos(a) * b.radius * 0.92, Math.sin(a) * b.radius * 0.92, b.radius * 0.24, 0, Math.PI * 2);
        ctx.fill();
      }

      // Clip outline crispness
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.45)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(0, 0, b.radius, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      // Heavy vulcanized hockey puck with brass inlay ring
      ctx.fillStyle = '#0F172A';
      ctx.beginPath();
      ctx.arc(0, 0, b.radius, 0, Math.PI * 2);
      ctx.fill();

      // Outer crimson/gold bevel rim
      ctx.strokeStyle = '#DC2626';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(0, 0, b.radius - 2.2, 0, Math.PI * 2);
      ctx.stroke();

      // Brushed inner puck face
      const pGrad = ctx.createRadialGradient(-4, -4, 1, 0, 0, b.radius * 0.65);
      pGrad.addColorStop(0, '#334155');
      pGrad.addColorStop(1, '#0F172A');
      ctx.fillStyle = pGrad;
      ctx.beginPath();
      ctx.arc(0, 0, b.radius * 0.68, 0, Math.PI * 2);
      ctx.fill();

      // Subtle brass cross-notch for visible rotation
      ctx.fillStyle = '#F59E0B';
      ctx.beginPath();
      ctx.arc(0, 0, 3.5, 0, Math.PI * 2);
      ctx.fill();
    }

    if (b.hitFlash > 0) {
      ctx.fillStyle = `rgba(254, 243, 199, ${b.hitFlash * 0.65})`;
      ctx.beginPath();
      ctx.arc(0, 0, b.radius, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  private drawPaddle(ctx: CanvasRenderingContext2D, p: Paddle): void {
    const pal = PLAYER_PALETTES[p.id];
    const r = p.radius * p.scalePulse;

    ctx.save();
    // Grounded contact shadow
    const shX = (p.x - this.fieldW * 0.5) * 0.015;
    const shY = (p.y - this.fieldH * 0.5) * 0.015 + 7;
    ctx.fillStyle = 'rgba(0, 0, 0, 0.38)';
    ctx.beginPath();
    ctx.arc(p.x + shX, p.y + shY, r * 1.02, 0, Math.PI * 2);
    ctx.fill();

    ctx.translate(p.x, p.y);

    // Subtle colored rubber bumper ring
    ctx.fillStyle = pal.darkColor;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();

    // Main striker disc
    const baseGrad = ctx.createRadialGradient(-r * 0.25, -r * 0.25, r * 0.1, 0, 0, r * 0.92);
    baseGrad.addColorStop(0, pal.lightColor);
    baseGrad.addColorStop(0.32, pal.color);
    baseGrad.addColorStop(1, pal.darkColor);
    ctx.fillStyle = baseGrad;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.9, 0, Math.PI * 2);
    ctx.fill();

    // White high-contrast team grip ring
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.62, 0, Math.PI * 2);
    ctx.stroke();

    // Raised brushed-metallic mallet knob
    const knobGrad = ctx.createRadialGradient(-r * 0.12, -r * 0.14, 1, 0, 0, r * 0.42);
    knobGrad.addColorStop(0, '#FFFFFF');
    knobGrad.addColorStop(0.6, '#E2E8F0');
    knobGrad.addColorStop(1, '#64748B');
    ctx.fillStyle = knobGrad;
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.4, 0, Math.PI * 2);
    ctx.fill();

    // Crisp upright team label rotated for each player!
    ctx.rotate(pal.rotation);
    ctx.fillStyle = pal.darkColor;
    ctx.font = `800 ${Math.round(r * 0.34)}px "Outfit", system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(pal.shortLabel, 0, 1);

    if (p.flash > 0) {
      ctx.fillStyle = `rgba(255, 255, 255, ${p.flash * 0.55})`;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  private drawCountdown(ctx: CanvasRenderingContext2D): void {
    if (this.countdownTimer <= 0 || this.screen !== 'PLAYING') return;
    const num = Math.min(3, Math.max(1, Math.ceil(this.countdownTimer * 1.85)));
    const frac = (this.countdownTimer * 1.85) % 1;
    const scale = 0.85 + frac * 0.35;
    const cx = this.fieldW * 0.5;
    const cy = this.fieldH * 0.5;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(scale, scale);

    ctx.fillStyle = 'rgba(15, 23, 20, 0.72)';
    ctx.beginPath();
    ctx.arc(0, 0, 56, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#FBBF24';
    ctx.lineWidth = 4;
    ctx.stroke();

    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 58px "Outfit", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(num), 0, 3);
    ctx.restore();
  }

  private drawCallouts(ctx: CanvasRenderingContext2D): void {
    if (this.callouts.length === 0) return;
    const cx = this.fieldW * 0.5;
    const cy = this.fieldH * 0.5;

    for (const c of this.callouts) {
      const progress = 1 - c.life / c.maxLife;
      const alpha = progress < 0.15 ? progress / 0.15 : progress > 0.72 ? (1 - progress) / 0.28 : 1;
      const pop = progress < 0.18 ? 0.75 + (progress / 0.18) * 0.32 : 1.07 - progress * 0.07;

      const drawOnce = (yOff: number, rot: number) => {
        ctx.save();
        ctx.translate(cx, cy + yOff);
        ctx.rotate(rot);
        ctx.scale(pop, pop);
        ctx.globalAlpha = Math.max(0, alpha);

        ctx.font = '800 68px "Outfit", system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineWidth = 10;
        ctx.strokeStyle = 'rgba(12, 16, 14, 0.85)';
        ctx.strokeText(c.text, 0, -6);
        ctx.fillStyle = '#FFFFFF';
        ctx.fillText(c.text, 0, -6);

        ctx.font = '700 20px "Plus Jakarta Sans", system-ui, sans-serif';
        ctx.lineWidth = 5;
        ctx.strokeStyle = 'rgba(12, 16, 14, 0.85)';
        ctx.strokeText(c.subtext, 0, 38);
        ctx.fillStyle = '#FDE68A';
        ctx.fillText(c.subtext, 0, 38);
        ctx.restore();
      };

      if (!this.isSquare) {
        // Dual upright banners for face-to-face players!
        drawOnce(140, 0);
        drawOnce(-140, Math.PI);
      } else {
        drawOnce(0, 0);
      }
    }
  }

  private tracePolygon(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    r: number,
    sides: number,
    startAngle: number
  ): void {
    ctx.beginPath();
    for (let i = 0; i < sides; i++) {
      const a = startAngle + (i * Math.PI * 2) / sides;
      const px = x + Math.cos(a) * r;
      const py = y + Math.sin(a) * r;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
  }
}
