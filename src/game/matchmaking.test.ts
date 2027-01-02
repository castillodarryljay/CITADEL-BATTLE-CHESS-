import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateMatchStakes,
  countQueueActivity,
  getMatchmakingStage,
  resolveMatchmakingServerNowMs,
  selectBestQueueMatch,
  shouldInitiateQueueClaim,
  type QueueTicketCandidate,
} from './matchmaking';
import type { MatchmakingTicketDoc } from './types';

function makeTicket(overrides: Partial<MatchmakingTicketDoc>): MatchmakingTicketDoc {
  return {
    uid: 'user_a',
    username: 'Alpha',
    rating: 1200,
    gameVariant: 'standard',
    timeControlSeconds: 300,
    incrementSeconds: 0,
    status: 'searching',
    matchedRoomCode: '',
    matchedWithUid: '',
    ...overrides,
  };
}

test('getMatchmakingStage expands rating window progressively and supports broaden override', () => {
  assert.equal(getMatchmakingStage(0).maxDiff, 100);
  assert.equal(getMatchmakingStage(6).maxDiff, 200);
  assert.equal(getMatchmakingStage(12).maxDiff, 325);
  assert.equal(getMatchmakingStage(18).maxDiff, 500);
  assert.equal(getMatchmakingStage(25).isOpen, true);
  assert.equal(getMatchmakingStage(2, true).isOpen, true);
});

test('selectBestQueueMatch ignores matched tickets, stale tickets, self, and wrong mode', () => {
  const now = 1_000_000;
  const candidates: QueueTicketCandidate[] = [
    {
      ticket: makeTicket({ uid: 'p1', rating: 1200, status: 'matched', matchedRoomCode: 'PRIV01' }),
      createdAtMs: now - 5000,
      updatedAtMs: now - 2000,
    },
    {
      ticket: makeTicket({ uid: 'p2', rating: 1200 }),
      createdAtMs: now - 200_000,
      updatedAtMs: now - 120_000,
    },
    {
      ticket: makeTicket({ uid: 'me', rating: 1200 }),
      createdAtMs: now - 4000,
      updatedAtMs: now - 1000,
    },
    {
      ticket: makeTicket({ uid: 'p3', rating: 1200, gameVariant: 'dama' }),
      createdAtMs: now - 4000,
      updatedAtMs: now - 1000,
    },
  ];

  const found = selectBestQueueMatch(candidates, {
    myUid: 'me',
    myRating: 1200,
    gameVariant: 'standard',
    timeControlSeconds: 300,
    myWindow: 150,
    nowMs: now,
  });
  assert.equal(found, null);
});

test('selectBestQueueMatch picks closest rating and tie-breaks by longest waiter', () => {
  const now = 1_000_000;
  const candidates: QueueTicketCandidate[] = [
    {
      ticket: makeTicket({ uid: 'u1', rating: 1290 }),
      createdAtMs: now - 10_000,
      updatedAtMs: now - 2000,
    },
    {
      ticket: makeTicket({ uid: 'u2', rating: 1230 }),
      createdAtMs: now - 2000,
      updatedAtMs: now - 1000,
    },
    {
      ticket: makeTicket({ uid: 'u3', rating: 1170 }),
      createdAtMs: now - 14_000,
      updatedAtMs: now - 3000,
    },
  ];

  const match = selectBestQueueMatch(candidates, {
    myUid: 'me',
    myRating: 1200,
    gameVariant: 'standard',
    timeControlSeconds: 300,
    myWindow: 100,
    nowMs: now,
  });
  assert.ok(match);
  assert.equal(match.ticket.uid, 'u3');
  assert.equal(match.ratingDiff, 30);
});

test('selectBestQueueMatch honors opponent expanded window for converging players', () => {
  const now = 1_000_000;
  const candidates: QueueTicketCandidate[] = [
    {
      ticket: makeTicket({ uid: 'u1', rating: 1450 }),
      createdAtMs: now - 16_000, // opponent window = 500
      updatedAtMs: now - 4000,
    },
  ];

  const match = selectBestQueueMatch(candidates, {
    myUid: 'me',
    myRating: 1200,
    gameVariant: 'standard',
    timeControlSeconds: 300,
    myWindow: 100,
    nowMs: now,
  });
  assert.ok(match);
  assert.equal(match.ticket.uid, 'u1');
});

test('countQueueActivity distinguishes same queue vs other modes and finds closest rating', () => {
  const now = 1_000_000;
  const candidates: QueueTicketCandidate[] = [
    {
      ticket: makeTicket({ uid: 'u1', rating: 1265 }),
      createdAtMs: now - 4000,
      updatedAtMs: now - 1000,
    },
    {
      ticket: makeTicket({ uid: 'u2', rating: 1020 }),
      createdAtMs: now - 4000,
      updatedAtMs: now - 1000,
    },
    {
      ticket: makeTicket({ uid: 'u3', rating: 1210, gameVariant: 'dama' }),
      createdAtMs: now - 4000,
      updatedAtMs: now - 1000,
    },
    {
      ticket: makeTicket({ uid: 'u4', rating: 1200, status: 'matched', matchedRoomCode: 'ABC123' }),
      createdAtMs: now - 4000,
      updatedAtMs: now - 1000,
    },
  ];

  const summary = countQueueActivity(candidates, {
    myUid: 'me',
    myRating: 1200,
    gameVariant: 'standard',
    timeControlSeconds: 300,
    nowMs: now,
  });
  assert.deepEqual(summary, {
    sameQueue: 2,
    otherQueues: 1,
    closestDiff: 65,
    nearestRating: 1265,
  });
});

test('shouldInitiateQueueClaim prefers older ticket and tie-breaks deterministically by uid', () => {
  assert.equal(shouldInitiateQueueClaim(2000, 'a', 1000, 'b'), true);
  assert.equal(shouldInitiateQueueClaim(1000, 'b', 2000, 'a'), false);
  assert.equal(shouldInitiateQueueClaim(1000, 'z', 1000, 'a'), true);
  assert.equal(shouldInitiateQueueClaim(1000, 'a', 1000, 'z'), false);
});

test('calculateMatchStakes reflects Elo fairness', () => {
  const even = calculateMatchStakes(1200, 1200);
  assert.equal(even.winDelta, 16);
  assert.equal(even.drawDelta, 0);
  assert.equal(even.lossDelta, -16);

  const underdog = calculateMatchStakes(1100, 1300);
  assert.ok(underdog.winDelta > even.winDelta);
  assert.ok(Math.abs(underdog.lossDelta) < Math.abs(even.lossDelta));
});

test('resolveMatchmakingServerNowMs eliminates phone clock skew using own server ticket timestamps', () => {
  const realServerT0 = 5_000_000;
  // Device clock is 10 minutes ahead in estimatedServerNowMs, yet elapsed localSinceEnteredMs is 12s
  const resolved = resolveMatchmakingServerNowMs({
    estimatedServerNowMs: realServerT0 + 600_000,
    myTicketCreatedAtMs: realServerT0,
    myTicketUpdatedAtMs: realServerT0,
    localSinceEnteredMs: 12_000,
  });
  assert.equal(resolved, realServerT0 + 12_000);

  // If ticket heartbeat updatedAt is newer than createdAt + elapsed, clamps up cleanly
  const clamped = resolveMatchmakingServerNowMs({
    estimatedServerNowMs: realServerT0 - 90_000,
    myTicketCreatedAtMs: realServerT0,
    myTicketUpdatedAtMs: realServerT0 + 20_000,
    localSinceEnteredMs: 19_000,
  });
  assert.equal(clamped, realServerT0 + 20_000);

  // When own ticket is missing, falls back to estimatedServerNowMs
  const fallback = resolveMatchmakingServerNowMs({
    estimatedServerNowMs: 9_123_456,
  });
  assert.equal(fallback, 9_123_456);
});
