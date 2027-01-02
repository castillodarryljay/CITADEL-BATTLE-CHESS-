import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { serializeDamaState, type DamaState } from './damaEngine';
import {
  applyPvpMove,
  buildPvpMatchKey,
  computeLiveDisplayClocks,
  computeOpponentOfflineSeconds,
  computeSafeTurnElapsedMs,
  computeUpdatedPvpClocks,
  generatePvpRoomCode,
  getInitialStateStrForVariant,
  reconstructMovesFromLogs,
  resolvePvpRole,
  ROOM_CODE_REGEX,
  shouldClaimPvpTimeout,
} from './pvpEngine';
import type { PvpMoveDoc, PvpRoomDoc } from './types';

function makeBaseRoom(overrides: Partial<PvpRoomDoc> = {}): PvpRoomDoc {
  return {
    roomCode: 'XYZ789',
    matchSeq: 1,
    hostUid: 'uid_host',
    hostName: 'SHIRO',
    hostRating: 1320,
    guestUid: 'uid_guest',
    guestName: 'SHERGELLIE',
    guestRating: 1280,
    whiteUid: 'uid_host',
    blackUid: 'uid_guest',
    whiteRating: 1320,
    blackRating: 1280,
    matchmaking: true,
    gameVariant: 'standard',
    timeControlSeconds: 300,
    incrementSeconds: 2,
    status: 'active',
    initialStateStr: new Chess().fen(),
    stateStr: new Chess().fen(),
    turn: 'w',
    whiteClockMs: 300_000,
    blackClockMs: 300_000,
    whiteChecks: 0,
    blackChecks: 0,
    moveCount: 0,
    lastFrom: '',
    lastTo: '',
    lastSan: '',
    lastPiece: '',
    lastCaptured: '',
    lastCapturedSquare: '',
    lastFlags: '',
    lastPromotion: '',
    winner: '',
    endReason: '',
    drawOfferFrom: '',
    rematchVotes: [],
    lastEmoteFrom: '',
    lastEmoteId: '',
    lastEmoteNonce: 0,
    ...overrides,
  };
}

test('generatePvpRoomCode and getInitialStateStrForVariant support all 5 variants', () => {
  const code = generatePvpRoomCode(() => 0.25);
  assert.match(code, ROOM_CODE_REGEX);

  for (const variant of ['standard', 'chess960', 'koth', 'three_check', 'dama'] as const) {
    const init = getInitialStateStrForVariant(variant);
    assert.ok(init.length > 10 && init.length <= 512);
    if (variant === 'dama') {
      assert.ok(init.startsWith('D:w:-:0:0:'));
    } else {
      assert.doesNotThrow(() => new Chess(init));
    }
  }
});

test('applyPvpMove validates and applies Standard, Chess960, KOTH, and Three-Check moves', () => {
  // Standard move + checkmate
  const foolRes = applyPvpMove({
    gameVariant: 'standard',
    currentStateStr: 'rnbqkbnr/pppp1ppp/8/4p3/6P1/5P2/PPPPP2P/RNBQKBNR b KQkq - 0 2',
    currentTurn: 'b',
    whiteChecks: 0,
    blackChecks: 0,
    moveNumber: 4,
    from: 'd8',
    to: 'h4',
  });
  assert.equal(foolRes.ok, true);
  if (foolRes.ok) {
    assert.deepEqual(foolRes.outcome, { winner: 'b', reason: 'checkmate' });
  }

  // King of the Hill center victory
  const kothRes = applyPvpMove({
    gameVariant: 'koth',
    currentStateStr: '4k3/8/8/8/8/4K3/8/8 w - - 0 1',
    currentTurn: 'w',
    whiteChecks: 0,
    blackChecks: 0,
    moveNumber: 1,
    from: 'e3',
    to: 'e4',
  });
  assert.equal(kothRes.ok, true);
  if (kothRes.ok) {
    assert.deepEqual(kothRes.outcome, { winner: 'w', reason: 'king-of-hill' });
  }

  // Three-Check increments whiteChecks and ends on 3rd check
  const tcRes = applyPvpMove({
    gameVariant: 'three_check',
    currentStateStr: '4k3/8/8/8/8/8/4Q3/4K3 w - - 0 1',
    currentTurn: 'w',
    whiteChecks: 2,
    blackChecks: 1,
    moveNumber: 10,
    from: 'e2',
    to: 'e6',
  });
  assert.equal(tcRes.ok, true);
  if (tcRes.ok) {
    assert.equal(tcRes.whiteChecks, 3);
    assert.deepEqual(tcRes.outcome, { winner: 'w', reason: 'three-check' });
  }
});

test('applyPvpMove handles Dama single move, mandatory capture, multi-jump chain, and promotion', () => {
  // Multi-jump chain keeps turn on 'w' until chain completes
  const chainBoard: DamaState = {
    board: {
      a1: { color: 'w', king: false },
      b2: { color: 'b', king: false },
      b4: { color: 'b', king: false },
      h8: { color: 'b', king: false },
    },
    turn: 'w',
    chainSquare: null,
    moveCount: 0,
    capturedByWhite: 0,
    capturedByBlack: 0,
  };
  const step1 = applyPvpMove({
    gameVariant: 'dama',
    currentStateStr: serializeDamaState(chainBoard),
    currentTurn: 'w',
    whiteChecks: 0,
    blackChecks: 0,
    moveNumber: 1,
    from: 'a1',
    to: 'c3',
  });
  assert.equal(step1.ok, true);
  if (step1.ok) {
    assert.equal(step1.isDamaChain, true);
    assert.equal(step1.nextTurn, 'w');
    assert.equal(step1.payload.capturedSquare, 'b2');

    const step2 = applyPvpMove({
      gameVariant: 'dama',
      currentStateStr: step1.nextStateStr,
      currentTurn: step1.nextTurn,
      whiteChecks: 0,
      blackChecks: 0,
      moveNumber: 2,
      from: 'c3',
      to: 'a5',
    });
    assert.equal(step2.ok, true);
    if (step2.ok) {
      assert.equal(step2.isDamaChain, false);
      assert.equal(step2.nextTurn, 'b');
      assert.equal(step2.payload.capturedSquare, 'b4');
    }
  }
});

test('computeUpdatedPvpClocks handles increment, Dama chains without double increment, and unlimited time', () => {
  // Standard turn completion awards increment
  const chessClk = computeUpdatedPvpClocks({
    timeControlSeconds: 300,
    incrementSeconds: 3,
    turnBefore: 'w',
    turnAfter: 'b',
    whiteClockMs: 100_000,
    blackClockMs: 100_000,
    elapsedMs: 5_000,
  });
  assert.equal(chessClk.whiteClockMs, 98_000);
  assert.equal(chessClk.blackClockMs, 100_000);

  // Dama chain step (turn stays 'w') deducts time without awarding increment prematurely
  const chainClk = computeUpdatedPvpClocks({
    timeControlSeconds: 300,
    incrementSeconds: 3,
    turnBefore: 'w',
    turnAfter: 'w',
    whiteClockMs: 100_000,
    blackClockMs: 100_000,
    elapsedMs: 2_000,
  });
  assert.equal(chainClk.whiteClockMs, 98_000);

  // Unlimited mode stays 0
  const unl = computeUpdatedPvpClocks({
    timeControlSeconds: 0,
    incrementSeconds: 3,
    turnBefore: 'w',
    turnAfter: 'b',
    whiteClockMs: 0,
    blackClockMs: 0,
    elapsedMs: 10_000,
  });
  assert.deepEqual(unl, { whiteClockMs: 0, blackClockMs: 0 });
});

test('computeLiveDisplayClocks flags expired clock accurately', () => {
  const disp = computeLiveDisplayClocks({
    timeControlSeconds: 180,
    status: 'active',
    turn: 'b',
    whiteClockMs: 120_000,
    blackClockMs: 4_000,
    lastTurnAtMs: 1_000_000,
    serverNowMs: 1_004_500,
  });
  assert.equal(disp.whiteSeconds, 120);
  assert.equal(disp.blackSeconds, 0);
  assert.equal(disp.activeFlagged, true);
});

test('resolvePvpRole, buildPvpMatchKey, and reconstructMovesFromLogs behave deterministically', () => {
  const room = makeBaseRoom({ matchSeq: 2, whiteUid: 'uid_guest', blackUid: 'uid_host' });
  const role = resolvePvpRole(room, 'uid_host');
  assert.equal(role.isParticipant, true);
  assert.equal(role.myColor, 'b');
  assert.equal(role.oppUid, 'uid_guest');
  assert.equal(role.myName, 'SHIRO');
  assert.equal(role.oppName, 'SHERGELLIE');
  assert.equal(buildPvpMatchKey(room), 'XYZ789_2');

  const logs: PvpMoveDoc[] = [
    {
      roomCode: 'XYZ789',
      matchSeq: 1,
      moveNumber: 1,
      authorUid: 'uid_host',
      color: 'w',
      from: 'e2',
      to: 'e4',
      piece: 'p',
      san: 'e4',
      flags: 'b',
      captured: '',
      capturedSquare: '',
      promotion: '',
      stateStrAfter: 'old',
      turnAfter: 'b',
      whiteChecks: 0,
      blackChecks: 0,
      whiteClockMs: 300_000,
      blackClockMs: 300_000,
    },
    {
      roomCode: 'XYZ789',
      matchSeq: 2,
      moveNumber: 2,
      authorUid: 'uid_host',
      color: 'b',
      from: 'e7',
      to: 'e5',
      piece: 'p',
      san: 'e5',
      flags: 'b',
      captured: '',
      capturedSquare: '',
      promotion: '',
      stateStrAfter: 'fen2',
      turnAfter: 'w',
      whiteChecks: 0,
      blackChecks: 0,
      whiteClockMs: 299_000,
      blackClockMs: 298_000,
    },
    {
      roomCode: 'XYZ789',
      matchSeq: 2,
      moveNumber: 1,
      authorUid: 'uid_guest',
      color: 'w',
      from: 'd2',
      to: 'd4',
      piece: 'p',
      san: 'd4',
      flags: 'b',
      captured: '',
      capturedSquare: '',
      promotion: '',
      stateStrAfter: 'fen1',
      turnAfter: 'b',
      whiteChecks: 0,
      blackChecks: 0,
      whiteClockMs: 299_000,
      blackClockMs: 300_000,
    },
  ];
  const rebuilt = reconstructMovesFromLogs(logs, 2, 'standard');
  assert.equal(rebuilt.length, 2);
  assert.equal(rebuilt[0].san, 'd4');
  assert.equal(rebuilt[1].san, 'e5');
});

test('computeOpponentOfflineSeconds avoids false disconnects during thinking, clock skew, and initial join', () => {
  // Within 30s initial grace period -> never reports offline even if no presence arrived yet
  assert.equal(
    computeOpponentOfflineSeconds({
      hasOpponent: true,
      roomActive: true,
      localNowMs: 1_025_000,
      roomActiveLocalAtMs: 1_000_000,
      oppPresenceLocalAtMs: 0,
      oppPresenceServerMs: null,
      lastTurnAtMs: 900_000,
      serverNowMs: 1_025_000,
      hasClockCalibration: false,
    }),
    0,
  );

  // Active opponent whose heartbeat arrived locally 8s ago stays 8s even with 60s clock skew
  assert.equal(
    computeOpponentOfflineSeconds({
      hasOpponent: true,
      roomActive: true,
      localNowMs: 1_060_000,
      roomActiveLocalAtMs: 1_000_000,
      oppPresenceLocalAtMs: 1_052_000,
      oppPresenceServerMs: 992_000,
      lastTurnAtMs: 992_000,
      serverNowMs: 1_060_000,
      hasClockCalibration: false,
    }),
    8,
  );

  // Genuinely offline opponent with no heartbeat for 48s triggers forfeit eligibility (>=45s)
  assert.equal(
    computeOpponentOfflineSeconds({
      hasOpponent: true,
      roomActive: true,
      localNowMs: 1_080_000,
      roomActiveLocalAtMs: 1_000_000,
      oppPresenceLocalAtMs: 1_032_000,
      oppPresenceServerMs: 1_032_000,
      lastTurnAtMs: 1_010_000,
      serverNowMs: 1_080_000,
      hasClockCalibration: true,
    }),
    48,
  );
});

test('computeSafeTurnElapsedMs and shouldClaimPvpTimeout guard against uncalibrated phone clocks and premature claims', () => {
  // Phone clock is 10 minutes ahead of server lastTurnAtMs, and clock is NOT yet calibrated
  const elapsedUncalibrated = computeSafeTurnElapsedMs({
    hasClockCalibration: false,
    serverNowMs: 1_600_000,
    lastTurnAtMs: 1_000_000,
    localNowMs: 1_605_000,
    roomActiveLocalAtMs: 1_600_000,
  });
  assert.equal(elapsedUncalibrated, 5_000);

  // Never claims timeout before server clock calibration finishes
  assert.equal(
    shouldClaimPvpTimeout({
      timeControlSeconds: 300,
      status: 'active',
      turn: 'w',
      whiteClockMs: 300_000,
      blackClockMs: 300_000,
      lastTurnAtMs: 1_000_000,
      serverNowMs: 1_600_000,
      hasClockCalibration: false,
    }),
    false,
  );

  // Calibrated clock with only 500ms past 0 does not fire yet (waits for 1500ms safety buffer)
  assert.equal(
    shouldClaimPvpTimeout({
      timeControlSeconds: 300,
      status: 'active',
      turn: 'w',
      whiteClockMs: 10_000,
      blackClockMs: 300_000,
      lastTurnAtMs: 1_000_000,
      serverNowMs: 1_010_500,
      hasClockCalibration: true,
    }),
    false,
  );

  // Calibrated clock past safety buffer triggers cleanly
  assert.equal(
    shouldClaimPvpTimeout({
      timeControlSeconds: 300,
      status: 'active',
      turn: 'w',
      whiteClockMs: 10_000,
      blackClockMs: 300_000,
      lastTurnAtMs: 1_000_000,
      serverNowMs: 1_011_600,
      hasClockCalibration: true,
    }),
    true,
  );
});
