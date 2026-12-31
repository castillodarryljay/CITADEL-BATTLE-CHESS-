import type { GameVariant } from './types';

export const DEFAULT_RATING = 1200;
export const MIN_RATING = 100;
export const MAX_RATING = 4000;
export const STANDARD_K_FACTOR = 32;
export const PROVISIONAL_MATCHES = 10;

export type MatchOutcome = 'win' | 'loss' | 'draw';

export interface RankTierInfo {
  id: 'novice' | 'scout' | 'knight' | 'champion' | 'master' | 'legend';
  name: string;
  badge: string;
  color: string;
  accentHex: string;
  min: number;
  max: number;
  progress: number; // 0 to 100%
  pointsToNext: number;
  nextTierName: string | null;
}

export interface UserProfileData {
  uid: string;
  username: string;
  email?: string;
  rating: number;
  peakRating: number;
  wins: number;
  losses: number;
  draws: number;
  totalMatches: number;
  winStreak?: number;
  bestWinStreak?: number;
  lastRatedRoomCode?: string;
  variantRatings?: Partial<Record<GameVariant, number>>;
  dailyStreak?: number;
  lastPlayedDate?: string;
  puzzlesSolved?: number;
  puzzleStreak?: number;
}

export interface MatchHistoryEntry {
  id: string;
  timestamp: number;
  roomCode?: string;
  opponentName: string;
  opponentRating: number;
  myRatingBefore: number;
  ratingDelta: number;
  myRatingAfter: number;
  outcome: MatchOutcome;
  gameVariant: string;
  endReason: string;
  myColor?: 'w' | 'b';
  initialFen?: string;
  movesSan?: string[];
  timeControlSeconds?: number;
  incrementSeconds?: number;
}

/**
 * Dynamic FIDE-style K-factor:
 * - Provisional (< 10 games): K = 40 so new players reach true skill fast
 * - Standard: K = 32
 * - Established high-rated (>= 1800 and >= 30 games): K = 20
 * - Top tier (>= 2200 and >= 30 games): K = 16
 */
export function getKFactor(totalMatches: number = 0, rating: number = DEFAULT_RATING): number {
  const m = Math.max(0, Math.floor(totalMatches));
  if (m < PROVISIONAL_MATCHES) return 40;
  if (m >= 30 && rating >= 2200) return 16;
  if (m >= 30 && rating >= 1800) return 20;
  return STANDARD_K_FACTOR;
}

export function isProvisional(totalMatches: number = 0): boolean {
  return Math.max(0, Math.floor(totalMatches)) < PROVISIONAL_MATCHES;
}

/**
 * Standard FIDE-style Elo calculation
 * E = 1 / (1 + 10 ^ ((R_opp - R_player) / 400))
 * Delta = Math.round(K * (S - E))
 */
export function calculateEloDelta(
  playerRating: number,
  opponentRating: number,
  outcome: MatchOutcome,
  kFactor: number = STANDARD_K_FACTOR,
): { delta: number; newRating: number; winProbability: number } {
  const pRating = Math.max(MIN_RATING, Math.min(MAX_RATING, playerRating));
  const oppRating = Math.max(MIN_RATING, Math.min(MAX_RATING, opponentRating));

  const exponent = (oppRating - pRating) / 400;
  const winProbability = 1 / (1 + Math.pow(10, exponent));

  let score = 0.5;
  if (outcome === 'win') score = 1;
  else if (outcome === 'loss') score = 0;

  const rawDelta = kFactor * (score - winProbability);
  let delta = Math.round(rawDelta);

  if (outcome === 'win' && delta <= 0) delta = 1;
  if (outcome === 'loss' && delta >= 0) delta = -1;

  const newRating = Math.max(MIN_RATING, Math.min(MAX_RATING, pRating + delta));

  return {
    delta,
    newRating,
    winProbability: Math.round(winProbability * 100),
  };
}

export function getTodayIsoDate(nowMs: number = Date.now()): string {
  const d = new Date(nowMs);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function updateDailyStreak(
  lastPlayedDate: string | undefined,
  prevStreak: number = 0,
  todayIso: string = getTodayIsoDate(),
): { dailyStreak: number; lastPlayedDate: string } {
  if (!lastPlayedDate) {
    return { dailyStreak: 1, lastPlayedDate: todayIso };
  }
  if (lastPlayedDate === todayIso) {
    return { dailyStreak: Math.max(1, prevStreak), lastPlayedDate: todayIso };
  }
  const prevMs = Date.parse(`${lastPlayedDate}T00:00:00Z`);
  const todayMs = Date.parse(`${todayIso}T00:00:00Z`);
  if (!Number.isFinite(prevMs) || !Number.isFinite(todayMs)) {
    return { dailyStreak: 1, lastPlayedDate: todayIso };
  }
  const diffDays = Math.round((todayMs - prevMs) / 86_400_000);
  if (diffDays === 1) {
    return { dailyStreak: Math.max(0, prevStreak) + 1, lastPlayedDate: todayIso };
  }
  return { dailyStreak: 1, lastPlayedDate: todayIso };
}

export function getVariantRating(profile: UserProfileData, variant: GameVariant): number {
  const val = profile.variantRatings?.[variant];
  if (typeof val === 'number' && Number.isFinite(val)) {
    return Math.max(MIN_RATING, Math.min(MAX_RATING, Math.round(val)));
  }
  return variant === 'standard' ? profile.rating : DEFAULT_RATING;
}

export function getRankTier(rating: number): RankTierInfo {
  const r = Math.max(MIN_RATING, Math.min(MAX_RATING, Math.round(rating)));

  if (r < 1000) {
    const range = 1000 - 100;
    const progress = Math.min(100, Math.max(0, Math.round(((r - 100) / range) * 100)));
    return {
      id: 'novice',
      name: 'Novice Commander',
      badge: '🛡️',
      color: 'text-stone-300',
      accentHex: '#a8a29e',
      min: 100,
      max: 999,
      progress,
      pointsToNext: 1000 - r,
      nextTierName: 'Citadel Scout',
    };
  }

  if (r < 1200) {
    const range = 1200 - 1000;
    const progress = Math.min(100, Math.max(0, Math.round(((r - 1000) / range) * 100)));
    return {
      id: 'scout',
      name: 'Citadel Scout',
      badge: '⚔️',
      color: 'text-sky-400',
      accentHex: '#38bdf8',
      min: 1000,
      max: 1199,
      progress,
      pointsToNext: 1200 - r,
      nextTierName: 'Knight Commander',
    };
  }

  if (r < 1400) {
    const range = 1400 - 1200;
    const progress = Math.min(100, Math.max(0, Math.round(((r - 1200) / range) * 100)));
    return {
      id: 'knight',
      name: 'Knight Commander',
      badge: '♚',
      color: 'text-amber-400',
      accentHex: '#f59e0b',
      min: 1200,
      max: 1399,
      progress,
      pointsToNext: 1400 - r,
      nextTierName: 'Citadel Champion',
    };
  }

  if (r < 1600) {
    const range = 1600 - 1400;
    const progress = Math.min(100, Math.max(0, Math.round(((r - 1400) / range) * 100)));
    return {
      id: 'champion',
      name: 'Citadel Champion',
      badge: '⚜',
      color: 'text-purple-400',
      accentHex: '#c084fc',
      min: 1400,
      max: 1599,
      progress,
      pointsToNext: 1600 - r,
      nextTierName: 'Grandmaster',
    };
  }

  if (r < 1800) {
    const range = 1800 - 1600;
    const progress = Math.min(100, Math.max(0, Math.round(((r - 1600) / range) * 100)));
    return {
      id: 'master',
      name: 'Grandmaster',
      badge: '👑',
      color: 'text-rose-400',
      accentHex: '#fb7185',
      min: 1600,
      max: 1799,
      progress,
      pointsToNext: 1800 - r,
      nextTierName: 'Immortal Warlord',
    };
  }

  return {
    id: 'legend',
    name: 'Immortal Warlord',
    badge: '✦',
    color: 'text-yellow-300',
    accentHex: '#facc15',
    min: 1800,
    max: 4000,
    progress: 100,
    pointsToNext: 0,
    nextTierName: null,
  };
}

export const PROFILE_STORAGE_KEY = 'citadel_player_profile_v1';
export const MATCH_HISTORY_STORAGE_KEY = 'citadel_match_history_v1';

export function getDefaultProfile(uid: string = 'local_user', username: string = 'Commander'): UserProfileData {
  return {
    uid,
    username,
    rating: DEFAULT_RATING,
    peakRating: DEFAULT_RATING,
    wins: 0,
    losses: 0,
    draws: 0,
    totalMatches: 0,
    winStreak: 0,
    bestWinStreak: 0,
    variantRatings: {
      standard: DEFAULT_RATING,
      chess960: DEFAULT_RATING,
      koth: DEFAULT_RATING,
      three_check: DEFAULT_RATING,
      dama: DEFAULT_RATING,
    },
    dailyStreak: 0,
    puzzlesSolved: 0,
    puzzleStreak: 0,
  };
}

export function loadLocalProfile(): UserProfileData {
  try {
    const raw = localStorage.getItem(PROFILE_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (typeof parsed.rating === 'number') {
        return {
          ...getDefaultProfile(),
          ...parsed,
          variantRatings: {
            ...getDefaultProfile().variantRatings,
            ...(parsed.variantRatings && typeof parsed.variantRatings === 'object' ? parsed.variantRatings : {}),
          },
        };
      }
    }
  } catch {
    // Ignore storage errors
  }
  return getDefaultProfile();
}

export function saveLocalProfile(profile: UserProfileData): void {
  try {
    localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // Ignore storage errors
  }
}

export function loadLocalMatchHistory(): MatchHistoryEntry[] {
  try {
    const raw = localStorage.getItem(MATCH_HISTORY_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed.slice(0, 50);
    }
  } catch {
    // Ignore storage errors
  }
  return [];
}

export function saveLocalMatchHistory(history: MatchHistoryEntry[]): void {
  try {
    localStorage.setItem(MATCH_HISTORY_STORAGE_KEY, JSON.stringify(history.slice(0, 50)));
  } catch {
    // Ignore storage errors
  }
}
