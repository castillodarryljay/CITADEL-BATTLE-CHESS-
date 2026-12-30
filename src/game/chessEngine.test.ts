import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import {
  findBestMove,
  getCapturedPieces,
  getGameOutcome,
  getLegalMovesForSquare,
  moveToPayload,
  needsPromotion,
} from './chessEngine';

test('castling produces castle flags and moves correctly', () => {
  const chess = new Chess('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
  const m = chess.move({ from: 'e1', to: 'g1' });
  assert.ok(m);
  const payload = moveToPayload(m, chess.fen(), 1);
  assert.equal(payload.isCastleKingSide, true);
  assert.equal(payload.isCastleQueenSide, false);
  assert.equal(chess.get('f1')?.type, 'r');
});

test('en passant captures the victim pawn square, not destination square', () => {
  const chess = new Chess('rnbqkbnr/ppp1p1pp/8/3pPp2/8/8/PPPP1PPP/RNBQKBNR w KQkq f6 0 3');
  const m = chess.move({ from: 'e5', to: 'f6' });
  assert.ok(m);
  const payload = moveToPayload(m, chess.fen(), 5);
  assert.equal(payload.isEnPassant, true);
  assert.equal(payload.captured, 'p');
  assert.equal(payload.capturedSquare, 'f5');
  assert.equal(chess.get('f5'), undefined);
});

test('promotion detection and execution work', () => {
  const chess = new Chess('8/4P2k/8/8/8/8/8/4K3 w - - 0 1');
  assert.equal(needsPromotion(chess, 'e7', 'e8'), true);
  const m = chess.move({ from: 'e7', to: 'e8', promotion: 'q' });
  assert.ok(m);
  const payload = moveToPayload(m, chess.fen(), 1);
  assert.equal(payload.promotion, 'q');
  assert.equal(chess.get('e8')?.type, 'q');
});

test('detects checkmate and stalemate outcomes', () => {
  const mate = new Chess('rnb1kbnr/pppp1ppp/8/4p3/6Pq/5P2/PPPPP2P/RNBQKBNR w KQkq - 1 3');
  assert.deepEqual(getGameOutcome(mate), { winner: 'b', reason: 'checkmate' });

  const mateAt50 = new Chess('k7/1Q6/2K5/8/8/8/8/8 b - - 100 60');
  assert.deepEqual(getGameOutcome(mateAt50), { winner: 'w', reason: 'checkmate' });

  const stale = new Chess('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1');
  assert.deepEqual(getGameOutcome(stale), { winner: 'draw', reason: 'stalemate' });
});

test('captured pieces diff tracks white and black captures sorted by value', () => {
  const chess = new Chess();
  const h = [];
  for (const san of ['e4', 'd5', 'exd5', 'Qxd5', 'Nc3', 'Qxg2']) {
    const m = chess.move(san);
    h.push(moveToPayload(m, chess.fen(), h.length + 1));
  }
  const captured = getCapturedPieces(h);
  assert.deepEqual(captured.byWhite, ['p']);
  assert.deepEqual(captured.byBlack, ['p', 'p']);
});

test('legal moves returns expected pawn pushes', () => {
  const chess = new Chess();
  const moves = getLegalMovesForSquare(chess, 'e2').map((m) => m.to).sort();
  assert.deepEqual(moves, ['e3', 'e4']);
});

test('AI finds mate in 1 on medium and hard', () => {
  const fen = '6k1/5ppp/8/8/8/8/5PPP/4R1K1 w - - 0 1';
  const med = findBestMove(fen, 'medium');
  assert.ok(med);
  assert.equal(med.from, 'e1');
  assert.equal(med.to, 'e8');

  const hard = findBestMove(fen, 'hard');
  assert.ok(hard);
  assert.equal(hard.from, 'e1');
  assert.equal(hard.to, 'e8');
});

test('AI easy returns a legal move', () => {
  const chess = new Chess();
  const move = findBestMove(chess.fen(), 'easy', () => 0.1);
  assert.ok(move);
  const applied = chess.move(move);
  assert.ok(applied);
});
