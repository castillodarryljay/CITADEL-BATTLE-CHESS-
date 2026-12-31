import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { computeMaterialFromPieces } from './materialUtils';
import { getBoardPieces } from './chessEngine';

test('starting chess position has zero captured pieces and 0 advantage', () => {
  const pieces = getBoardPieces(new Chess());
  const summary = computeMaterialFromPieces(pieces, false);
  assert.equal(summary.capturedByWhite.length, 0);
  assert.equal(summary.capturedByBlack.length, 0);
  assert.equal(summary.advantage, 0);
  assert.equal(summary.whiteMaterial, 39);
  assert.equal(summary.blackMaterial, 39);
});

test('captured queen and pawn yield correct material advantage', () => {
  const chess = new Chess();
  chess.remove('d8'); // remove black queen
  chess.remove('a2'); // remove white pawn
  const summary = computeMaterialFromPieces(getBoardPieces(chess), false);
  assert.deepEqual(summary.capturedByWhite, ['q']);
  assert.deepEqual(summary.capturedByBlack, ['p']);
  assert.equal(summary.advantage, 8);
});

test('dama material counts kings double and tracks captures', () => {
  const summary = computeMaterialFromPieces(
    [
      { square: 'a1', type: 'q', color: 'w', isDamaPiece: true, isDamaKing: true },
      { square: 'c1', type: 'p', color: 'w', isDamaPiece: true, isDamaKing: false },
      { square: 'h8', type: 'p', color: 'b', isDamaPiece: true, isDamaKing: false },
    ],
    true,
  );
  assert.equal(summary.damaCapturedByWhite, 11);
  assert.equal(summary.damaCapturedByBlack, 10);
  assert.equal(summary.advantage, 2); // (2+1) - 1
});
