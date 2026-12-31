export const DEFAULT_RATING = 1200;
export const MIN_RATING = 100;
export const MAX_RATING = 4000;
export const STANDARD_K_FACTOR = 32;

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

  // Expected score for player
  const exponent = (oppRating - pRating) / 400;
  const winProbability = 1 / (1 + Math.pow(10, exponent));

  let score = 0.5;
  if (outcome === 'win') score = 1;
  else if (outcome === 'loss') score = 0;

  let rawDelta = kFactor * (score - winProbability);
  let delta = Math.round(rawDelta);

  // Guarantee minimum 1 point on victory and minimum -1 point on defeat
  if (outcome === 'win' && delta <= 0) delta = 1;
  if (outcome === 'loss' && delta >= 0) delta = -1;

  const newRating = Math.max(MIN_RATING, Math.min(MAX_RATING, pRating + delta));

  return {
    delta,
    newRating,
    winProbability: Math.round(winProbability * 100),
  };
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
