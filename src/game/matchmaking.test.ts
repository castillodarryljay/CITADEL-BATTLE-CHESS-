import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateMatchStakes,
  countQueueActivity,
  getMatchmakingStage,
  selectBestQueueMatch,
  shouldJoinOpponentRoom,
  type QueueCandidate,
} from './matchmaking';
import type { FirebaseRoomDoc } from './types';

function makeRoom(overrides: Partial<FirebaseRoomDoc>): FirebaseRoomDoc {
  return {
    roomCode: 'ABC123',
    hostUid: 'host_a',
    hostName: 'Alpha',
    guestUid: '',
    guestName: '',
    whiteUid: 'host_a',
    blackUid: '',
    gameVariant: 'standard',
    status: 'waiting',
    stateStr: 'start',
    turn: 'w',
    timeControlSeconds: 300,
    whiteClockMs: 300000,
    blackClockMs: 300000,
    whiteChecks: 0,
    blackChecks: 0,
    moveCount: 0,
    winner: '',
    endReason: '',
    drawOfferFrom: '',
    rematchVotes: [],
    hostRating: 1200,
    matchmaking: true,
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

test('selectBestQueueMatch ignores private rooms, stale rooms, self, and wrong mode', () => {
  const now = 1_000_000;
  const candidates: QueueCandidate[] = [
    {
      room: makeRoom({ roomCode: 'PRIV01', hostUid: 'p1', hostRating: 1200, matchmaking: false }),
      createdAtMs: now - 5000,
      updatedAtMs: now - 2000,
    },
    {
      room: makeRoom({ roomCode: 'STALE1', hostUid: 'p2', hostRating: 1200, matchmaking: true }),
      createdAtMs: now - 200_000,
      updatedAtMs: now - 120_000,
    },
    {
      room: makeRoom({ roomCode: 'SELF01', hostUid: 'me', hostRating: 1200, matchmaking: true }),
      createdAtMs: now - 4000,
      updatedAtMs: now - 1000,
    },
    {
      room: makeRoom({ roomCode: 'DAMA01', hostUid: 'p3', hostRating: 1200, gameVariant: 'dama', matchmaking: true }),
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
  const candidates: QueueCandidate[] = [
    {
      room: makeRoom({ roomCode: 'FAR001', hostUid: 'u1', hostRating: 1290 }),
      createdAtMs: now - 10_000,
      updatedAtMs: now - 2000,
    },
    {
      room: makeRoom({ roomCode: 'NEW001', hostUid: 'u2', hostRating: 1230 }),
      createdAtMs: now - 2000,
      updatedAtMs: now - 1000,
    },
    {
      room: makeRoom({ roomCode: 'OLD001', hostUid: 'u3', hostRating: 1170 }),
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
  assert.equal(match.room.roomCode, 'OLD001');
  assert.equal(match.ratingDiff, 30);
});

test('selectBestQueueMatch honors opponent expanded window for converging players', () => {
  const now = 1_000_000;
  const candidates: QueueCandidate[] = [
    {
      room: makeRoom({ roomCode: 'WAIT01', hostUid: 'u1', hostRating: 1450 }),
      createdAtMs: now - 16_000, // opponent window = 500
      updatedAtMs: now - 4000,
    },
  ];

  const match = selectBestQueueMatch(candidates, {
    myUid: 'me',
    myRating: 1200,
    gameVariant: 'standard',
    timeControlSeconds: 300,
    myWindow: 100, // fresh searcher
    nowMs: now,
  });
  assert.ok(match);
  assert.equal(match.room.roomCode, 'WAIT01');
});

test('countQueueActivity distinguishes same queue vs other modes and finds closest rating', () => {
  const now = 1_000_000;
  const candidates: QueueCandidate[] = [
    {
      room: makeRoom({ roomCode: 'S1', hostUid: 'u1', hostRating: 1265 }),
      createdAtMs: now - 4000,
      updatedAtMs: now - 1000,
    },
    {
      room: makeRoom({ roomCode: 'S2', hostUid: 'u2', hostRating: 1020 }),
      createdAtMs: now - 4000,
      updatedAtMs: now - 1000,
    },
    {
      room: makeRoom({ roomCode: 'O1', hostUid: 'u3', hostRating: 1210, gameVariant: 'dama' }),
      createdAtMs: now - 4000,
      updatedAtMs: now - 1000,
    },
    {
      room: makeRoom({ roomCode: 'PRIV', hostUid: 'u4', hostRating: 1200, matchmaking: false }),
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

test('shouldJoinOpponentRoom prefers older room and tie-breaks deterministically by uid', () => {
  assert.equal(shouldJoinOpponentRoom(2000, 'a', 1000, 'b'), true);
  assert.equal(shouldJoinOpponentRoom(1000, 'b', 2000, 'a'), false);
  assert.equal(shouldJoinOpponentRoom(1000, 'z', 1000, 'a'), true);
  assert.equal(shouldJoinOpponentRoom(1000, 'a', 1000, 'z'), false);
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
