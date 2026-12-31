import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { checkPuzzleMove, getDailyPuzzleIndex, TACTICAL_PUZZLES } from './puzzles';

test('every tactical puzzle has a legal FEN and winning solution move', () => {
  assert.ok(TACTICAL_PUZZLES.length >= 10);
  for (const p of TACTICAL_PUZZLES) {
    const chess = new Chess(p.fen);
    assert.ok(chess.moves().length > 0, `Puzzle ${p.id} must have legal moves`);
    const sol = p.solution[0];
    const from = sol.slice(0, 2);
    const to = sol.slice(2, 4);
    const promo = sol.slice(4) || undefined;
    const res = checkPuzzleMove(p, from, to, promo);
    assert.equal(res.legal, true, `Puzzle ${p.id} solution ${sol} must be legal`);
    assert.equal(res.correct, true, `Puzzle ${p.id} solution ${sol} must be marked correct`);
    if (p.theme.toLowerCase().includes('mate')) {
      assert.equal(res.isCheckmate, true, `Puzzle ${p.id} (${p.theme}) must end in checkmate!`);
    }
  }
});

test('daily puzzle index stays in bounds and deterministic per UTC day', () => {
  const dayA = Date.UTC(2026, 11, 31, 1, 0, 0);
  const dayASame = Date.UTC(2026, 11, 31, 22, 0, 0);
  const idx = getDailyPuzzleIndex(10, dayA);
  assert.ok(idx >= 0 && idx < 10);
  assert.equal(getDailyPuzzleIndex(10, dayASame), idx);
});
