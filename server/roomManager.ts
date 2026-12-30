import crypto from 'node:crypto';
import { Chess } from 'chess.js';
import { getGameOutcome, moveToPayload } from '../src/game/chessEngine';
import type {
  GameOutcome,
  MoveEventPayload,
  OnlineRoomSnapshot,
  PieceColor,
  PieceType,
  TimeControlSeconds,
} from '../src/game/types';

export const DISCONNECT_GRACE_MS = 60_000;
const ALLOWED_TIME_CONTROLS = new Set<TimeControlSeconds>([0, 300, 600, 900]);
const ALLOWED_EMOTES = new Set(['salute', 'nice', 'oops', 'hurry', 'gg']);
const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export interface PlayerSlot {
  id: string;
  token: string;
  nickname: string;
  color: PieceColor;
  connected: boolean;
  disconnectedAt: number | null;
}

export interface RoomState {
  roomCode: string;
  status: 'waiting' | 'active' | 'ended';
  chess: Chess;
  timeControlSeconds: TimeControlSeconds;
  clocksMs: { w: number; b: number };
  lastTickAt: number;
  players: { w: PlayerSlot | null; b: PlayerSlot | null };
  history: MoveEventPayload[];
  outcome: GameOutcome | null;
  drawOfferFrom: PieceColor | null;
  rematchVotes: Set<PieceColor>;
  createdAt: number;
  updatedAt: number;
}

export interface SocketIdentity {
  roomCode: string;
  color: PieceColor;
  token: string;
}

export function sanitizeNickname(raw: unknown): string {
  if (typeof raw !== 'string') return 'Challenger';
  const cleaned = raw.replace(/[\u0000-\u001f\u007f<>]/g, '').trim().slice(0, 20);
  return cleaned.length > 0 ? cleaned : 'Challenger';
}

export function normalizeTimeControl(raw: unknown): TimeControlSeconds {
  const n = Number(raw);
  if (ALLOWED_TIME_CONTROLS.has(n as TimeControlSeconds)) {
    return n as TimeControlSeconds;
  }
  return 600;
}

export function generateRoomCode(existing: Set<string>, rng = crypto.randomInt): string {
  for (let attempt = 0; attempt < 100; attempt++) {
    let code = '';
    for (let i = 0; i < 6; i++) {
      code += ROOM_ALPHABET[rng(0, ROOM_ALPHABET.length)];
    }
    if (!existing.has(code)) return code;
  }
  return crypto.randomBytes(3).toString('hex').toUpperCase();
}

export function generateToken(): string {
  return crypto.randomBytes(24).toString('hex');
}

export class RoomManager {
  private rooms = new Map<string, RoomState>();
  private quickMatchQueues = new Map<TimeControlSeconds, Array<{ socketId: string; nickname: string; queuedAt: number }>>();
  private nowFn: () => number;

  constructor(nowFn: () => number = () => Date.now()) {
    this.nowFn = nowFn;
  }

  getRoom(code: string): RoomState | undefined {
    return this.rooms.get(code.toUpperCase());
  }

  getRoomCount(): number {
    return this.rooms.size;
  }

  hasJoinableRoom(code: string): boolean {
    const room = this.getRoom(code);
    if (!room) return false;
    return room.status === 'waiting' && (!room.players.w || !room.players.b);
  }

  snapshotFor(room: RoomState, viewerColor: PieceColor, includeToken = false): OnlineRoomSnapshot {
    const slot = room.players[viewerColor];
    return {
      roomCode: room.roomCode,
      status: room.status,
      fen: room.chess.fen(),
      turn: room.chess.turn() as PieceColor,
      timeControlSeconds: room.timeControlSeconds,
      clocks: {
        w: Math.max(0, Math.ceil(room.clocksMs.w / 1000)),
        b: Math.max(0, Math.ceil(room.clocksMs.b / 1000)),
      },
      lastTickAt: room.lastTickAt,
      players: {
        w: room.players.w
          ? {
              nickname: room.players.w.nickname,
              color: 'w',
              connected: room.players.w.connected,
              disconnectedAt: room.players.w.disconnectedAt,
            }
          : null,
        b: room.players.b
          ? {
              nickname: room.players.b.nickname,
              color: 'b',
              connected: room.players.b.connected,
              disconnectedAt: room.players.b.disconnectedAt,
            }
          : null,
      },
      history: [...room.history],
      outcome: room.outcome,
      drawOfferFrom: room.drawOfferFrom,
      rematchVotes: Array.from(room.rematchVotes),
      serverTime: this.nowFn(),
      yourColor: viewerColor,
      ...(includeToken && slot ? { yourToken: slot.token } : {}),
    };
  }

  createRoom(
    socketId: string,
    nicknameRaw: unknown,
    timeControlRaw: unknown,
    preferredColor?: PieceColor,
  ): { room: RoomState; identity: SocketIdentity } {
    const existing = new Set(this.rooms.keys());
    const roomCode = generateRoomCode(existing);
    const timeControlSeconds = normalizeTimeControl(timeControlRaw);
    const color: PieceColor = preferredColor ?? (crypto.randomInt(0, 2) === 0 ? 'w' : 'b');
    const now = this.nowFn();
    const token = generateToken();
    const player: PlayerSlot = {
      id: socketId,
      token,
      nickname: sanitizeNickname(nicknameRaw),
      color,
      connected: true,
      disconnectedAt: null,
    };
    const initialMs = timeControlSeconds * 1000;
    const room: RoomState = {
      roomCode,
      status: 'waiting',
      chess: new Chess(),
      timeControlSeconds,
      clocksMs: { w: initialMs, b: initialMs },
      lastTickAt: now,
      players: {
        w: color === 'w' ? player : null,
        b: color === 'b' ? player : null,
      },
      history: [],
      outcome: null,
      drawOfferFrom: null,
      rematchVotes: new Set(),
      createdAt: now,
      updatedAt: now,
    };
    this.rooms.set(roomCode, room);
    return { room, identity: { roomCode, color, token } };
  }

  joinRoom(
    socketId: string,
    roomCodeRaw: unknown,
    nicknameRaw: unknown,
    token?: unknown,
  ): { ok: true; room: RoomState; identity: SocketIdentity; reconnected: boolean } | { ok: false; error: string } {
    if (typeof roomCodeRaw !== 'string') {
      return { ok: false, error: 'Enter a valid 6-character room code.' };
    }
    const roomCode = roomCodeRaw.trim().toUpperCase();
    const room = this.rooms.get(roomCode);
    if (!room) {
      return { ok: false, error: 'Room not found. Check the code and try again.' };
    }

    const now = this.nowFn();
    // Reconnect attempt using secret token
    if (typeof token === 'string' && token.length > 0) {
      for (const c of ['w', 'b'] as const) {
        const slot = room.players[c];
        if (slot && slot.token === token) {
          slot.id = socketId;
          slot.connected = true;
          slot.disconnectedAt = null;
          room.updatedAt = now;
          return {
            ok: true,
            room,
            identity: { roomCode, color: c, token: slot.token },
            reconnected: true,
          };
        }
      }
    }

    // Normal join into open slot
    const openColor: PieceColor | null = !room.players.w ? 'w' : !room.players.b ? 'b' : null;
    if (!openColor) {
      return { ok: false, error: 'This room is already full.' };
    }
    if (room.status === 'ended') {
      return { ok: false, error: 'This match has already ended.' };
    }

    const playerToken = generateToken();
    room.players[openColor] = {
      id: socketId,
      token: playerToken,
      nickname: sanitizeNickname(nicknameRaw),
      color: openColor,
      connected: true,
      disconnectedAt: null,
    };
    room.status = 'active';
    room.lastTickAt = now;
    room.updatedAt = now;

    return {
      ok: true,
      room,
      identity: { roomCode, color: openColor, token: playerToken },
      reconnected: false,
    };
  }

  enqueueQuickMatch(
    socketId: string,
    nicknameRaw: unknown,
    timeControlRaw: unknown,
  ):
    | { matched: false; timeControl: TimeControlSeconds }
    | {
        matched: true;
        room: RoomState;
        first: { socketId: string; identity: SocketIdentity };
        second: { socketId: string; identity: SocketIdentity };
      } {
    this.removeFromQuickMatch(socketId);
    const tc = normalizeTimeControl(timeControlRaw);
    const nickname = sanitizeNickname(nicknameRaw);
    const queue = this.quickMatchQueues.get(tc) ?? [];
    const opponent = queue.shift();
    this.quickMatchQueues.set(tc, queue);

    if (opponent && opponent.socketId !== socketId) {
      const { room, identity: firstId } = this.createRoom(opponent.socketId, opponent.nickname, tc);
      const joined = this.joinRoom(socketId, room.roomCode, nickname);
      if (joined.ok) {
        return {
          matched: true,
          room: joined.room,
          first: { socketId: opponent.socketId, identity: firstId },
          second: { socketId, identity: joined.identity },
        };
      }
    }

    queue.push({ socketId, nickname, queuedAt: this.nowFn() });
    this.quickMatchQueues.set(tc, queue);
    return { matched: false, timeControl: tc };
  }

  removeFromQuickMatch(socketId: string): boolean {
    let removed = false;
    for (const [tc, queue] of this.quickMatchQueues.entries()) {
      const next = queue.filter((e) => e.socketId !== socketId);
      if (next.length !== queue.length) {
        removed = true;
        this.quickMatchQueues.set(tc, next);
      }
    }
    return removed;
  }

  private advanceClock(room: RoomState, now: number): GameOutcome | null {
    if (room.status !== 'active') return null;
    if (room.timeControlSeconds === 0) {
      room.lastTickAt = now;
      return null;
    }
    const elapsed = Math.max(0, now - room.lastTickAt);
    room.lastTickAt = now;
    // Wait until at least one move has started or immediately tick after game starts
    const turn = room.chess.turn() as PieceColor;
    room.clocksMs[turn] = Math.max(0, room.clocksMs[turn] - elapsed);
    if (room.clocksMs[turn] <= 0) {
      room.status = 'ended';
      room.outcome = { winner: turn === 'w' ? 'b' : 'w', reason: 'timeout' };
      room.drawOfferFrom = null;
      return room.outcome;
    }
    return null;
  }

  applyMove(
    identity: SocketIdentity,
    fromRaw: unknown,
    toRaw: unknown,
    promotionRaw?: unknown,
  ):
    | { ok: true; room: RoomState; move: MoveEventPayload }
    | { ok: false; error: string; fen: string } {
    const room = this.rooms.get(identity.roomCode);
    if (!room) return { ok: false, error: 'Room not found.', fen: new Chess().fen() };

    const slot = room.players[identity.color];
    if (!slot || slot.token !== identity.token) {
      return { ok: false, error: 'Unauthorized player.', fen: room.chess.fen() };
    }
    if (room.status !== 'active') {
      return { ok: false, error: 'Game is not active.', fen: room.chess.fen() };
    }

    const now = this.nowFn();
    const timeoutOutcome = this.advanceClock(room, now);
    if (timeoutOutcome) {
      return { ok: false, error: 'Time expired.', fen: room.chess.fen() };
    }

    if (room.chess.turn() !== identity.color) {
      return { ok: false, error: 'It is not your turn.', fen: room.chess.fen() };
    }
    if (typeof fromRaw !== 'string' || typeof toRaw !== 'string') {
      return { ok: false, error: 'Invalid move format.', fen: room.chess.fen() };
    }
    const validPromos = new Set(['q', 'r', 'b', 'n']);
    const promotion =
      typeof promotionRaw === 'string' && validPromos.has(promotionRaw)
        ? (promotionRaw as PieceType)
        : undefined;

    let chessMove;
    try {
      chessMove = room.chess.move({
        from: fromRaw.trim().toLowerCase(),
        to: toRaw.trim().toLowerCase(),
        promotion,
      });
    } catch {
      return { ok: false, error: 'Illegal move.', fen: room.chess.fen() };
    }

    if (!chessMove) {
      return { ok: false, error: 'Illegal move.', fen: room.chess.fen() };
    }

    const payload = moveToPayload(chessMove, room.chess.fen(), room.history.length + 1);
    room.history.push(payload);
    room.drawOfferFrom = null;
    room.updatedAt = now;
    room.lastTickAt = now;

    const outcome = getGameOutcome(room.chess);
    if (outcome) {
      room.status = 'ended';
      room.outcome = outcome;
    }

    return { ok: true, room, move: payload };
  }

  resign(identity: SocketIdentity): RoomState | null {
    const room = this.rooms.get(identity.roomCode);
    if (!room || room.status !== 'active') return null;
    const slot = room.players[identity.color];
    if (!slot || slot.token !== identity.token) return null;
    room.status = 'ended';
    room.outcome = { winner: identity.color === 'w' ? 'b' : 'w', reason: 'resign' };
    room.drawOfferFrom = null;
    room.updatedAt = this.nowFn();
    return room;
  }

  offerDraw(identity: SocketIdentity): RoomState | null {
    const room = this.rooms.get(identity.roomCode);
    if (!room || room.status !== 'active') return null;
    const slot = room.players[identity.color];
    if (!slot || slot.token !== identity.token) return null;
    if (room.drawOfferFrom === identity.color) return room;
    room.drawOfferFrom = identity.color;
    room.updatedAt = this.nowFn();
    return room;
  }

  respondDraw(identity: SocketIdentity, accept: boolean): RoomState | null {
    const room = this.rooms.get(identity.roomCode);
    if (!room || room.status !== 'active' || !room.drawOfferFrom) return null;
    if (room.drawOfferFrom === identity.color) return null;
    const slot = room.players[identity.color];
    if (!slot || slot.token !== identity.token) return null;

    if (accept) {
      room.status = 'ended';
      room.outcome = { winner: 'draw', reason: 'agreement' };
    }
    room.drawOfferFrom = null;
    room.updatedAt = this.nowFn();
    return room;
  }

  requestRematch(identity: SocketIdentity): { room: RoomState; restarted: boolean } | null {
    const room = this.rooms.get(identity.roomCode);
    if (!room || room.status !== 'ended') return null;
    const slot = room.players[identity.color];
    if (!slot || slot.token !== identity.token) return null;
    if (!room.players.w || !room.players.b) return null;

    room.rematchVotes.add(identity.color);
    const now = this.nowFn();
    room.updatedAt = now;

    if (room.rematchVotes.has('w') && room.rematchVotes.has('b')) {
      // Swap sides for fair rematch
      const prevW = room.players.w;
      const prevB = room.players.b;
      prevW.color = 'b';
      prevB.color = 'w';
      room.players.w = prevB;
      room.players.b = prevW;
      room.chess = new Chess();
      room.history = [];
      room.outcome = null;
      room.drawOfferFrom = null;
      room.rematchVotes.clear();
      const initialMs = room.timeControlSeconds * 1000;
      room.clocksMs = { w: initialMs, b: initialMs };
      room.status = 'active';
      room.lastTickAt = now;
      return { room, restarted: true };
    }

    return { room, restarted: false };
  }

  validateEmote(identity: SocketIdentity, emoteIdRaw: unknown): { room: RoomState; nickname: string; emoteId: string } | null {
    if (typeof emoteIdRaw !== 'string' || !ALLOWED_EMOTES.has(emoteIdRaw)) return null;
    const room = this.rooms.get(identity.roomCode);
    if (!room) return null;
    const slot = room.players[identity.color];
    if (!slot || slot.token !== identity.token) return null;
    return { room, nickname: slot.nickname, emoteId: emoteIdRaw };
  }

  markDisconnected(identity: SocketIdentity): RoomState | null {
    const room = this.rooms.get(identity.roomCode);
    if (!room) return null;
    const slot = room.players[identity.color];
    if (!slot || slot.token !== identity.token) return null;
    const now = this.nowFn();
    slot.connected = false;
    slot.disconnectedAt = now;
    room.updatedAt = now;
    return room;
  }

  leaveRoom(identity: SocketIdentity): { room: RoomState; closed: boolean } | null {
    const room = this.rooms.get(identity.roomCode);
    if (!room) return null;
    const slot = room.players[identity.color];
    if (!slot || slot.token !== identity.token) return null;
    if (room.status === 'active') {
      room.status = 'ended';
      room.outcome = { winner: identity.color === 'w' ? 'b' : 'w', reason: 'resign' };
      room.drawOfferFrom = null;
    }
    slot.connected = false;
    slot.disconnectedAt = this.nowFn();
    if ((!room.players.w || !room.players.w.connected) && (!room.players.b || !room.players.b.connected)) {
      this.rooms.delete(room.roomCode);
      return { room, closed: true };
    }
    return { room, closed: false };
  }

  /**
   * Advances active clocks, enforces 60s disconnect forfeits, and cleans stale rooms.
   * Returns rooms whose status ended or clocks ticked so the server can broadcast updates.
   */
  tick(): { updatedRooms: RoomState[]; endedRooms: RoomState[]; expiredCodes: string[] } {
    const now = this.nowFn();
    const updatedRooms: RoomState[] = [];
    const endedRooms: RoomState[] = [];
    const expiredCodes: string[] = [];

    for (const [code, room] of this.rooms.entries()) {
      if (room.status === 'active') {
        // Check 60s disconnect timeout first
        for (const c of ['w', 'b'] as const) {
          const slot = room.players[c];
          if (slot && !slot.connected && slot.disconnectedAt !== null) {
            if (now - slot.disconnectedAt >= DISCONNECT_GRACE_MS) {
              room.status = 'ended';
              room.outcome = { winner: c === 'w' ? 'b' : 'w', reason: 'disconnect' };
              room.drawOfferFrom = null;
              room.updatedAt = now;
              endedRooms.push(room);
              break;
            }
          }
        }
        if (room.status === 'active' && room.timeControlSeconds > 0) {
          const prevW = Math.ceil(room.clocksMs.w / 1000);
          const prevB = Math.ceil(room.clocksMs.b / 1000);
          const timeout = this.advanceClock(room, now);
          if (timeout) {
            endedRooms.push(room);
          } else {
            const nextW = Math.ceil(room.clocksMs.w / 1000);
            const nextB = Math.ceil(room.clocksMs.b / 1000);
            if (nextW !== prevW || nextB !== prevB) {
              updatedRooms.push(room);
            }
          }
        }
      }

      // Clean up abandoned rooms older than 30 minutes
      const bothOffline =
        (!room.players.w || !room.players.w.connected) &&
        (!room.players.b || !room.players.b.connected);
      if (bothOffline && now - room.updatedAt > 30 * 60_000) {
        this.rooms.delete(code);
        expiredCodes.push(code);
      } else if (room.status === 'waiting' && now - room.createdAt > 60 * 60_000) {
        this.rooms.delete(code);
        expiredCodes.push(code);
      }
    }

    return { updatedRooms, endedRooms, expiredCodes };
  }
}
