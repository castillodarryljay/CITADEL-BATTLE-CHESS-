import test from 'node:test';
import assert from 'node:assert/strict';
import { DISCONNECT_GRACE_MS, RoomManager } from './roomManager';

test('creates room with 6-char code and joins second player', () => {
  const rm = new RoomManager();
  const created = rm.createRoom('s1', 'Alice', 300, 'w');
  assert.match(created.room.roomCode, /^[A-Z0-9]{6}$/);
  assert.equal(created.room.status, 'waiting');

  const joined = rm.joinRoom('s2', created.room.roomCode.toLowerCase(), 'Bob');
  assert.equal(joined.ok, true);
  if (!joined.ok) return;
  assert.equal(joined.room.status, 'active');
  assert.equal(joined.identity.color, 'b');

  // Room full check
  const third = rm.joinRoom('s3', created.room.roomCode, 'Eve');
  assert.equal(third.ok, false);
});

test('server validates moves, rejects illegal moves and wrong turns', () => {
  const rm = new RoomManager();
  const c = rm.createRoom('s1', 'Alice', 600, 'w');
  const j = rm.joinRoom('s2', c.room.roomCode, 'Bob');
  assert.equal(j.ok, true);
  if (!j.ok) return;

  // Black trying to move on White's turn
  const wrongTurn = rm.applyMove(j.identity, 'e7', 'e5');
  assert.equal(wrongTurn.ok, false);

  // Illegal move by White
  const illegal = rm.applyMove(c.identity, 'e2', 'e5');
  assert.equal(illegal.ok, false);

  // Valid move by White
  const valid = rm.applyMove(c.identity, 'e2', 'e4');
  assert.equal(valid.ok, true);
  if (!valid.ok) return;
  assert.equal(valid.move.san, 'e4');
  assert.equal(valid.room.history.length, 1);
});

test('quick match pairs two waiting players', () => {
  const rm = new RoomManager();
  const first = rm.enqueueQuickMatch('s1', 'Alice', 300);
  assert.equal(first.matched, false);

  const second = rm.enqueueQuickMatch('s2', 'Bob', 300);
  assert.equal(second.matched, true);
  if (!second.matched) return;
  assert.equal(second.room.status, 'active');
  assert.notEqual(second.first.identity.color, second.second.identity.color);
});

test('server clock expires and awards timeout win', () => {
  let now = 1_000_000;
  const rm = new RoomManager(() => now);
  const c = rm.createRoom('s1', 'Alice', 300, 'w');
  const j = rm.joinRoom('s2', c.room.roomCode, 'Bob');
  assert.equal(j.ok, true);

  now += 301_000;
  const { endedRooms } = rm.tick();
  assert.equal(endedRooms.length, 1);
  assert.deepEqual(endedRooms[0].outcome, { winner: 'b', reason: 'timeout' });
});

test('disconnect grace period allows reconnect within 60s and forfeits after', () => {
  let now = 5_000_000;
  const rm = new RoomManager(() => now);
  const c = rm.createRoom('s1', 'Alice', 600, 'w');
  const j = rm.joinRoom('s2', c.room.roomCode, 'Bob');
  assert.equal(j.ok, true);
  if (!j.ok) return;

  rm.markDisconnected(c.identity);
  now += 30_000;
  assert.equal(rm.tick().endedRooms.length, 0);

  // Reconnect inside 60s
  const reconn = rm.joinRoom('s1_new', c.room.roomCode, 'Alice', c.identity.token);
  assert.equal(reconn.ok, true);
  if (!reconn.ok) return;
  assert.equal(reconn.reconnected, true);
  assert.equal(reconn.room.players.w?.connected, true);

  // Now disconnect and exceed 60s
  rm.markDisconnected(j.identity);
  now += DISCONNECT_GRACE_MS + 1;
  const { endedRooms } = rm.tick();
  assert.equal(endedRooms.length, 1);
  assert.deepEqual(endedRooms[0].outcome, { winner: 'w', reason: 'disconnect' });
});

test('draw offer, resign, and rematch side swap work properly', () => {
  const rm = new RoomManager();
  const c = rm.createRoom('s1', 'Alice', 600, 'w');
  const j = rm.joinRoom('s2', c.room.roomCode, 'Bob');
  assert.equal(j.ok, true);
  if (!j.ok) return;

  rm.offerDraw(c.identity);
  assert.equal(rm.getRoom(c.room.roomCode)?.drawOfferFrom, 'w');
  // Offering player cannot accept own offer
  assert.equal(rm.respondDraw(c.identity, true), null);

  rm.respondDraw(j.identity, true);
  assert.deepEqual(rm.getRoom(c.room.roomCode)?.outcome, { winner: 'draw', reason: 'agreement' });

  const r1 = rm.requestRematch(c.identity);
  assert.equal(r1?.restarted, false);
  const r2 = rm.requestRematch(j.identity);
  assert.equal(r2?.restarted, true);
  assert.equal(r2?.room.status, 'active');
  assert.equal(r2?.room.players.w?.nickname, 'Bob');
  assert.equal(r2?.room.players.b?.nickname, 'Alice');
});
