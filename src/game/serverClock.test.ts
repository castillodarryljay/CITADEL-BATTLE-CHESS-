import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getEstimatedServerNowMs,
  getServerClockOffsetMs,
  hasServerClockCalibration,
  recordServerClockSample,
  resetServerClockOffset,
} from './serverClock';

test('serverClock calibrates offset for clock-skewed devices', () => {
  resetServerClockOffset();
  assert.equal(hasServerClockCalibration(), false);
  assert.equal(getServerClockOffsetMs(), 0);

  // Device clock is 5 minutes (300,000 ms) ahead of server time
  const serverTime = 1_700_000_000_000;
  const localStart = serverTime + 300_000;
  const localEnd = localStart + 120; // 120ms RTT

  recordServerClockSample(serverTime, localStart, localEnd);

  assert.equal(hasServerClockCalibration(), true);
  assert.equal(getServerClockOffsetMs(), -300_060);
  const est = getEstimatedServerNowMs(localEnd);
  assert.ok(Math.abs(est - serverTime) <= 100);
});

test('serverClock ignores stalled >8s samples once calibrated', () => {
  resetServerClockOffset();
  recordServerClockSample(1_000_000, 1_000_000, 1_000_100);
  const prevOffset = getServerClockOffsetMs();

  // Stalled 15s response should be ignored
  recordServerClockSample(1_500_000, 1_000_000, 1_015_000);
  assert.equal(getServerClockOffsetMs(), prevOffset);
});

test('serverClock accepts up to 15s RTT on initial mobile hotspot calibration', () => {
  resetServerClockOffset();
  const serverTime = 2_000_000_000;
  const localStart = serverTime + 45_000;
  const localEnd = localStart + 12_000; // 12s mobile handshake

  recordServerClockSample(serverTime, localStart, localEnd);
  assert.equal(hasServerClockCalibration(), true);
  assert.equal(getServerClockOffsetMs(), -51_000);
});
