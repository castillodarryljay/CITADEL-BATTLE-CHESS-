import type { UserProfileData } from './eloRating';
import type { ArenaThemeId, ArmyPresetId, BoardThemeId } from './types';

export interface UnlockRequirement {
  label: string;
  check: (profile: UserProfileData, puzzlesSolved: number) => boolean;
  progressText: (profile: UserProfileData, puzzlesSolved: number) => string;
}

export const BOARD_UNLOCKS: Partial<Record<BoardThemeId, UnlockRequirement>> = {
  obsidian: {
    label: 'Play 3 matches or reach 1,300 PTS',
    check: (p) => p.totalMatches >= 3 || p.peakRating >= 1300,
    progressText: (p) => `${Math.min(3, p.totalMatches)}/3 matches`,
  },
  narra: {
    label: 'Solve 2 puzzles or win 1 match',
    check: (p, pz) => pz >= 2 || p.wins >= 1,
    progressText: (p, pz) => `${Math.min(2, pz)}/2 puzzles`,
  },
};

export const ARENA_UNLOCKS: Partial<Record<ArenaThemeId, UnlockRequirement>> = {
  volcanic: {
    label: 'Win 3 matches or reach 1,400 PTS',
    check: (p) => p.wins >= 3 || p.peakRating >= 1400,
    progressText: (p) => `${Math.min(3, p.wins)}/3 wins`,
  },
  celestial: {
    label: 'Solve 5 puzzles or reach 1,500 PTS',
    check: (p, pz) => pz >= 5 || p.peakRating >= 1500,
    progressText: (p, pz) => `${Math.min(5, pz)}/5 puzzles`,
  },
};

export const ARMY_UNLOCKS: Partial<Record<ArmyPresetId, UnlockRequirement>> = {
  raiders: {
    label: 'Play 2 matches or reach 2-day streak',
    check: (p) => p.totalMatches >= 2 || (p.dailyStreak ?? 0) >= 2,
    progressText: (p) => `${Math.min(2, p.totalMatches)}/2 matches`,
  },
};

export function isCosmeticUnlocked(
  req: UnlockRequirement | undefined,
  profile: UserProfileData,
  puzzlesSolved: number,
): boolean {
  if (!req) return true;
  return req.check(profile, puzzlesSolved);
}

export interface AchievementBadge {
  id: string;
  title: string;
  detail: string;
  unlocked: boolean;
}

export function getAchievements(profile: UserProfileData, puzzlesSolved: number): AchievementBadge[] {
  return [
    {
      id: 'first-blood',
      title: 'First Victory',
      detail: 'Win 1 online battle',
      unlocked: profile.wins >= 1,
    },
    {
      id: 'tactician',
      title: 'Citadel Tactician',
      detail: 'Solve 3 tactical puzzles',
      unlocked: puzzlesSolved >= 3,
    },
    {
      id: 'streak-3',
      title: 'Unstoppable',
      detail: 'Reach a 3-game win streak',
      unlocked: (profile.bestWinStreak ?? 0) >= 3,
    },
    {
      id: 'dedicated',
      title: 'Daily Commander',
      detail: 'Reach a 3-day playing streak',
      unlocked: (profile.dailyStreak ?? 0) >= 3,
    },
    {
      id: 'champion',
      title: 'Citadel Champion',
      detail: 'Reach 1,400 Battle Points',
      unlocked: profile.peakRating >= 1400,
    },
    {
      id: 'grandmaster',
      title: 'Grandmaster',
      detail: 'Reach 1,600 Battle Points',
      unlocked: profile.peakRating >= 1600,
    },
  ];
}
