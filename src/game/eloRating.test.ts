import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateEloDelta,
  getDefaultProfile,
  getKFactor,
  getRankTier,
  getVariantRating,
  isProvisional,
  updateDailyStreak,
} from './eloRating';

test('Elo calculation: equal ratings result in +16 on win and -16 on loss', () => {
  const winResult = calculateEloDelta(1200, 1200, 'win', 32);
  assert.equal(winResult.delta, 16);
  assert.equal(winResult.newRating, 1216);

  const lossResult = calculateEloDelta(1200, 1200, 'loss', 32);
  assert.equal(lossResult.delta, -16);
  assert.equal(lossResult.newRating, 1184);

  const drawResult = calculateEloDelta(1200, 1200, 'draw', 32);
  assert.equal(drawResult.delta, 0);
  assert.equal(drawResult.newRating, 1200);
});

test('Elo calculation: lower rating beating higher rating yields higher reward', () => {
  const underdogWin = calculateEloDelta(1200, 1600, 'win', 32);
  assert.ok(underdogWin.delta >= 28, `Expected delta >= 28, got ${underdogWin.delta}`);
  assert.equal(underdogWin.newRating, 1200 + underdogWin.delta);

  const favoriteLoss = calculateEloDelta(1600, 1200, 'loss', 32);
  assert.ok(favoriteLoss.delta <= -28, `Expected delta <= -28, got ${favoriteLoss.delta}`);
});

test('Elo calculation: always awards at least 1 point on win', () => {
  const hugeFavoriteWin = calculateEloDelta(2400, 1000, 'win', 32);
  assert.ok(hugeFavoriteWin.delta >= 1);
});

test('Dynamic K-factor scales from provisional to established master', () => {
  assert.equal(isProvisional(0), true);
  assert.equal(getKFactor(0, 1200), 40);
  assert.equal(getKFactor(9, 1200), 40);
  assert.equal(isProvisional(10), false);
  assert.equal(getKFactor(10, 1200), 32);
  assert.equal(getKFactor(30, 1850), 20);
  assert.equal(getKFactor(35, 2250), 16);
});

test('Daily streak increments on consecutive days and resets after gap', () => {
  assert.deepEqual(updateDailyStreak(undefined, 0, '2026-12-31'), {
    dailyStreak: 1,
    lastPlayedDate: '2026-12-31',
  });
  assert.deepEqual(updateDailyStreak('2026-12-31', 4, '2026-12-31'), {
    dailyStreak: 4,
    lastPlayedDate: '2026-12-31',
  });
  assert.deepEqual(updateDailyStreak('2026-12-30', 4, '2026-12-31'), {
    dailyStreak: 5,
    lastPlayedDate: '2026-12-31',
  });
  assert.deepEqual(updateDailyStreak('2026-12-20', 4, '2026-12-31'), {
    dailyStreak: 1,
    lastPlayedDate: '2026-12-31',
  });
});

test('Per-variant rating falls back cleanly to 1200 for unplayed variants', () => {
  const p = { ...getDefaultProfile(), rating: 1480, variantRatings: { standard: 1480, dama: 1320 } };
  assert.equal(getVariantRating(p, 'standard'), 1480);
  assert.equal(getVariantRating(p, 'dama'), 1320);
  assert.equal(getVariantRating(p, 'chess960'), 1200);
});

test('Rank tiers properly classify ratings and calculate progress', () => {
  const novice = getRankTier(850);
  assert.equal(novice.id, 'novice');
  assert.equal(novice.name, 'Novice Commander');

  const knight = getRankTier(1250);
  assert.equal(knight.id, 'knight');
  assert.equal(knight.name, 'Knight Commander');
  assert.equal(knight.pointsToNext, 150);

  const legend = getRankTier(1950);
  assert.equal(legend.id, 'legend');
  assert.equal(legend.progress, 100);
});
