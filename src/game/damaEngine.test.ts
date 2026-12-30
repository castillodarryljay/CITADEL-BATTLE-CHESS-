import assert from 'node:assert/strict';
import test from 'node:test';
import { Chess } from 'chess.js';
import {
  applyDamaMove,
  createInitialDamaState,
  deserializeDamaState,
  findBestDamaMove,
  getDamaOutcome,
  getLegalDamaMoves,
  hasMandatoryDamaCapture,
  serializeDamaState,
  type DamaState,
} from './damaEngine';
import {
  generateChess960BackRank,
  generateChess960Fen,
  getVariantOutcome,
  isKingOnHill,
} from './chessVariants';

test('Dama starts with 12 white and 12 black pieces on dark squares', () => {
  const s = createInitialDamaState();
  const vals = Object.values(s.board);
  assert.equal(vals.filter((p) => p.color === 'w').length, 12);
  assert.equal(vals.filter((p) => p.color === 'b').length, 12);
  assert.equal(s.turn, 'w');
  assert.equal(getLegalDamaMoves(s).length, 7);
});

test('Dama enforces mandatory capture when a jump is available', () => {
  const s: DamaState = {
    board: {
      c3: { color: 'w', king: false },
      d4: { color: 'b', king: false },
      a1: { color: 'w', king: false },
    },
    turn: 'w',
    chainSquare: null,
    moveCount: 0,
    capturedByWhite: 0,
    capturedByBlack: 0,
  };
  assert.equal(hasMandatoryDamaCapture(s), true);
  const moves = getLegalDamaMoves(s);
  assert.equal(moves.length, 1);
  assert.equal(moves[0].from, 'c3');
  assert.equal(moves[0].to, 'e5');
  assert.equal(moves[0].capturedSquare, 'd4');
});

test('Dama locks turn to same piece during multi-jump chain and allows backward capture', () => {
  const s: DamaState = {
    board: {
      a1: { color: 'w', king: false },
      b2: { color: 'b', king: false },
      d2: { color: 'b', king: false },
    },
    turn: 'w',
    chainSquare: null,
    moveCount: 0,
    capturedByWhite: 0,
    capturedByBlack: 0,
  };
  const step1 = applyDamaMove(s, 'a1', 'c3');
  assert.ok(step1);
  assert.equal(step1.move.continuesChain, true);
  assert.equal(step1.nextState.turn, 'w');
  assert.equal(step1.nextState.chainSquare, 'c3');

  // Must jump backward over d2 to e1
  const followUps = getLegalDamaMoves(step1.nextState);
  assert.equal(followUps.length, 1);
  assert.equal(followUps[0].to, 'e1');

  const step2 = applyDamaMove(step1.nextState, 'c3', 'e1');
  assert.ok(step2);
  assert.equal(step2.move.continuesChain, false);
  assert.equal(step2.nextState.capturedByWhite, 2);
  assert.equal(getDamaOutcome(step2.nextState)?.winner, 'w');
});

test('Dama promotes to Flying Dama King and supports long-range diagonal capture', () => {
  const s: DamaState = {
    board: {
      b7: { color: 'w', king: false },
      h1: { color: 'b', king: false },
    },
    turn: 'w',
    chainSquare: null,
    moveCount: 0,
    capturedByWhite: 0,
    capturedByBlack: 0,
  };
  const promo = applyDamaMove(s, 'b7', 'c8');
  assert.ok(promo);
  assert.equal(promo.move.promotes, true);
  assert.equal(promo.nextState.board.c8?.king, true);

  // Test long-range flying Dama capture
  const fly: DamaState = {
    board: {
      a1: { color: 'w', king: true },
      d4: { color: 'b', king: false },
      h8: { color: 'b', king: false },
    },
    turn: 'w',
    chainSquare: null,
    moveCount: 0,
    capturedByWhite: 0,
    capturedByBlack: 0,
  };
  const flyMoves = getLegalDamaMoves(fly);
  assert.ok(flyMoves.some((m) => m.to === 'e5' && m.capturedSquare === 'd4'));
  assert.ok(flyMoves.some((m) => m.to === 'f6' && m.capturedSquare === 'd4'));
  assert.ok(flyMoves.some((m) => m.to === 'g7' && m.capturedSquare === 'd4'));
  assert.equal(flyMoves.some((m) => m.to === 'h8'), false);
});

test('Dama serialization round-trips compactly under 256 chars', () => {
  const init = createInitialDamaState();
  const str = serializeDamaState(init);
  assert.ok(str.length < 200, `Expected <200 chars, got ${str.length}`);
  const restored = deserializeDamaState(str);
  assert.equal(Object.keys(restored.board).length, 24);
  assert.equal(restored.turn, 'w');
});

test('Dama AI always returns a legal move', () => {
  const init = createInitialDamaState();
  const move = findBestDamaMove(init, 'medium');
  assert.ok(move);
  const legal = getLegalDamaMoves(init);
  assert.ok(legal.some((m) => m.from === move.from && m.to === move.to));
});

test('Chess960 generator always places bishops on opposite colors and king between rooks', () => {
  for (let i = 0; i < 30; i++) {
    const rank = generateChess960BackRank();
    const b1 = rank.indexOf('b');
    const b2 = rank.lastIndexOf('b');
    assert.notEqual(b1 % 2, b2 % 2, 'Bishops must be on opposite colors');
    const r1 = rank.indexOf('r');
    const k = rank.indexOf('k');
    const r2 = rank.lastIndexOf('r');
    assert.ok(r1 < k && k < r2, 'King must sit strictly between rooks');
    const fen = generateChess960Fen();
    assert.doesNotThrow(() => new Chess(fen));
  }
});

test('KOTH and Three-Check detect variant wins properly', () => {
  const koth = new Chess('4k3/8/8/8/3K4/8/8/8 b - - 0 1');
  assert.equal(isKingOnHill(koth, 'w'), true);
  assert.equal(getVariantOutcome(koth, 'koth', 0, 0)?.reason, 'king-of-hill');

  const three = new Chess();
  assert.equal(getVariantOutcome(three, 'three_check', 3, 1)?.winner, 'w');
  assert.equal(getVariantOutcome(three, 'three_check', 3, 1)?.reason, 'three-check');
});
