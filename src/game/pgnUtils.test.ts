import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPgn, buildReplayFrames } from './pgnUtils';

test('buildPgn formats headers, SAN move pairs, and result cleanly', () => {
  const pgn = buildPgn(['e4', 'e5', 'Qh5', 'Nc6', 'Bc4', 'Nf6', 'Qxf7#'], {
    white: 'Alice',
    black: 'Bob',
    whiteElo: 1320,
    blackElo: 1280,
    outcome: { winner: 'w', reason: 'checkmate' },
    date: new Date('2026-12-31T00:00:00Z'),
  });
  assert.match(pgn, /\[White "Alice"\]/);
  assert.match(pgn, /\[Black "Bob"\]/);
  assert.match(pgn, /\[WhiteElo "1320"\]/);
  assert.match(pgn, /\[Result "1-0"\]/);
  assert.match(pgn, /1\. e4 e5 2\. Qh5 Nc6 3\. Bc4 Nf6 4\. Qxf7# 1-0/);
});

test('buildReplayFrames steps from initial position to checkmate', () => {
  const frames = buildReplayFrames(['f3', 'e5', 'g4', 'Qh4#']);
  assert.equal(frames.length, 5);
  assert.equal(frames[0].ply, 0);
  assert.equal(frames[0].san, null);
  assert.equal(frames[4].ply, 4);
  assert.equal(frames[4].san, 'Qh4#');
  assert.equal(frames[4].inCheck, true);
  assert.equal(frames[4].lastFrom, 'd8');
  assert.equal(frames[4].lastTo, 'h4');
});
