export type PlayerMode = '1P' | '2P' | '4P';
export type ArenaType = 'soccer' | 'hockey';
export type AiDifficulty = 'easy' | 'normal' | 'hard';
export type GameScreen = 'TITLE' | 'PLAYING' | 'PAUSED' | 'GAME_OVER';
export type Side = 'bottom' | 'top' | 'left' | 'right';

export interface GameConfig {
  mode: PlayerMode;
  arena: ArenaType;
  targetScore: number; // In 1P/2P: first to N goals. In 4P: starting lives (hearts).
  aiDifficulty: AiDifficulty;
  doubleBall: boolean;
  muted: boolean;
  musicMuted: boolean;
}

export interface PlayerPalette {
  id: number;
  label: string;
  shortLabel: string;
  color: string;
  darkColor: string;
  lightColor: string;
  glowColor: string;
  side: Side;
  rotation: number; // radians so player sees their own score right-side up
}

export const PLAYER_PALETTES: PlayerPalette[] = [
  {
    id: 0,
    label: 'P1 Merah',
    shortLabel: 'P1',
    color: '#DC2626',
    darkColor: '#7F1D1D',
    lightColor: '#FCA5A5',
    glowColor: 'rgba(220, 38, 38, 0.35)',
    side: 'bottom',
    rotation: 0,
  },
  {
    id: 1,
    label: 'P2 Biru',
    shortLabel: 'P2',
    color: '#2563EB',
    darkColor: '#1E3A8A',
    lightColor: '#93C5FD',
    glowColor: 'rgba(37, 99, 235, 0.35)',
    side: 'top',
    rotation: Math.PI,
  },
  {
    id: 2,
    label: 'P3 Kuning',
    shortLabel: 'P3',
    color: '#D97706',
    darkColor: '#78350F',
    lightColor: '#FDE68A',
    glowColor: 'rgba(217, 119, 6, 0.35)',
    side: 'left',
    rotation: Math.PI / 2,
  },
  {
    id: 3,
    label: 'P4 Ungu',
    shortLabel: 'P4',
    color: '#7C3AED',
    darkColor: '#4C1D95',
    lightColor: '#DDD6FE',
    glowColor: 'rgba(124, 58, 237, 0.35)',
    side: 'right',
    rotation: -Math.PI / 2,
  },
];

export interface PlayerResult {
  id: number;
  label: string;
  shortLabel: string;
  color: string;
  isAi: boolean;
  score: number; // Goals scored in 1P/2P, goals scored in 4P
  lives: number; // Remaining lives in 4P
  eliminated: boolean;
  rank: number;
}

export interface MatchSummary {
  mode: PlayerMode;
  arena: ArenaType;
  winnerId: number;
  winnerLabel: string;
  winnerColor: string;
  winnerIsAi: boolean;
  players: PlayerResult[];
  durationSec: number;
  totalGoals: number;
  fastestGoalSec: number | null;
  maxRallyHits: number;
  maxBallSpeedKmh: number;
}

export interface SavedStats {
  matchesPlayed: number;
  winsByPlayer: [number, number, number, number];
  fastestGoalSec: number | null;
  bestRally: number;
}

export const DEFAULT_CONFIG: GameConfig = {
  mode: '2P',
  arena: 'soccer',
  targetScore: 5,
  aiDifficulty: 'normal',
  doubleBall: false,
  muted: false,
  musicMuted: false,
};

export const DEFAULT_STATS: SavedStats = {
  matchesPlayed: 0,
  winsByPlayer: [0, 0, 0, 0],
  fastestGoalSec: null,
  bestRally: 0,
};

export const STORAGE_CONFIG_KEY = 'meja_gol_config_v1';
export const STORAGE_STATS_KEY = 'meja_gol_stats_v1';

export function loadConfig(): GameConfig {
  try {
    const raw = localStorage.getItem(STORAGE_CONFIG_KEY);
    if (!raw) return DEFAULT_CONFIG;
    const parsed = JSON.parse(raw) as Partial<GameConfig>;
    return {
      mode: parsed.mode === '1P' || parsed.mode === '2P' || parsed.mode === '4P' ? parsed.mode : DEFAULT_CONFIG.mode,
      arena: parsed.arena === 'soccer' || parsed.arena === 'hockey' ? parsed.arena : DEFAULT_CONFIG.arena,
      targetScore:
        typeof parsed.targetScore === 'number' && [3, 5, 7].includes(parsed.targetScore)
          ? parsed.targetScore
          : DEFAULT_CONFIG.targetScore,
      aiDifficulty:
        parsed.aiDifficulty === 'easy' || parsed.aiDifficulty === 'normal' || parsed.aiDifficulty === 'hard'
          ? parsed.aiDifficulty
          : DEFAULT_CONFIG.aiDifficulty,
      doubleBall: Boolean(parsed.doubleBall),
      muted: Boolean(parsed.muted),
      musicMuted: Boolean(parsed.musicMuted),
    };
  } catch {
    return DEFAULT_CONFIG;
  }
}

export function saveConfig(config: GameConfig): void {
  try {
    localStorage.setItem(STORAGE_CONFIG_KEY, JSON.stringify(config));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadStats(): SavedStats {
  try {
    const raw = localStorage.getItem(STORAGE_STATS_KEY);
    if (!raw) return DEFAULT_STATS;
    const parsed = JSON.parse(raw) as Partial<SavedStats>;
    const wins =
      Array.isArray(parsed.winsByPlayer) && parsed.winsByPlayer.length === 4
        ? (parsed.winsByPlayer.map((n) => (typeof n === 'number' ? n : 0)) as [number, number, number, number])
        : DEFAULT_STATS.winsByPlayer;
    return {
      matchesPlayed: typeof parsed.matchesPlayed === 'number' ? parsed.matchesPlayed : 0,
      winsByPlayer: wins,
      fastestGoalSec: typeof parsed.fastestGoalSec === 'number' ? parsed.fastestGoalSec : null,
      bestRally: typeof parsed.bestRally === 'number' ? parsed.bestRally : 0,
    };
  } catch {
    return DEFAULT_STATS;
  }
}

export function saveStats(stats: SavedStats): void {
  try {
    localStorage.setItem(STORAGE_STATS_KEY, JSON.stringify(stats));
  } catch {
    // Ignore storage quota errors
  }
}
