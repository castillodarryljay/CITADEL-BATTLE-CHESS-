import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateEloDelta, getRankTier } from './eloRating';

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
