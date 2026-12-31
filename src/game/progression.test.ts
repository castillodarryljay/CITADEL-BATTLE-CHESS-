import test from 'node:test';
import assert from 'node:assert/strict';
import { getAchievements, BOARD_UNLOCKS, isCosmeticUnlocked } from './progression';
import { getDefaultProfile } from './eloRating';

test('cosmetic unlock requirements unlock when milestones are met', () => {
  const fresh = getDefaultProfile();
  assert.equal(isCosmeticUnlocked(BOARD_UNLOCKS.obsidian, fresh, 0), false);
  const veteran = { ...fresh, totalMatches: 3 };
  assert.equal(isCosmeticUnlocked(BOARD_UNLOCKS.obsidian, veteran, 0), true);
  const highRated = { ...fresh, peakRating: 1300 };
  assert.equal(isCosmeticUnlocked(BOARD_UNLOCKS.obsidian, highRated, 0), true);
});

test('achievements compute unlocked count accurately', () => {
  const p = { ...getDefaultProfile(), wins: 1, bestWinStreak: 3, peakRating: 1450 };
  const list = getAchievements(p, 3);
  const unlocked = list.filter((a) => a.unlocked).map((a) => a.id);
  assert.deepEqual(unlocked.sort(), ['champion', 'first-blood', 'streak-3', 'tactician']);
});
