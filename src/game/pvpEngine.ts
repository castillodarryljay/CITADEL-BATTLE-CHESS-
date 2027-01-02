import { Chess } from 'chess.js';
import { moveToPayload } from './chessEngine';
import { generateChess960Fen, getVariantOutcome } from './chessVariants';
import {
  applyDamaMove,
  createInitialDamaState,
  deserializeDamaState,
  getDamaOutcome,
  serializeDamaState,
} from './damaEngine';
import type {
  GameOutcome,
  GameVariant,
  MoveEventPayload,
  PieceColor,
  PieceType,
  PvpMoveDoc,
  PvpRoomDoc,
  TimeControlSeconds,
  TimeIncrementSeconds,
} from './types';

const ROOM_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const ROOM_CODE_REGEX = /^[A-Z0-9]{6}$/;

export function generatePvpRoomCode(rng: () => number = Math.random): string {
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += ROOM_CHARS[Math.floor(rng() * ROOM_CHARS.length)];
  }
  return out;
}

export function getInitialStateStrForVariant(
  variant: GameVariant,
  rng: () => number = Math.random,
): string {
  if (variant === 'dama') {
    return serializeDamaState(createInitialDamaState());
  }
  if (variant === 'chess960') {
    return generateChess960Fen(rng);
  }
  return new Chess().fen();
}

export function clampRating(val: unknown): number {
  const num = typeof val === 'number' && Number.isFinite(val) ? val : 1200;
  return Math.max(100, Math.min(4000, Math.round(num)));
}

export function clampClockMs(val: number): number {
  if (!Number.isFinite(val)) return 0;
  return Math.max(0, Math.min(910_000, Math.round(val)));
}

export interface PvpRoleInfo {
  isParticipant: boolean;
  myColor: PieceColor;
  oppUid: string;
  myName: string;
  oppName: string;
  myRating: number;
  oppRating: number;
}

export function resolvePvpRole(room: PvpRoomDoc, uid: string): PvpRoleInfo {
  const isHost = room.hostUid === uid;
  const isGuest = room.guestUid !== '' && room.guestUid === uid;
  const isParticipant = isHost || isGuest;
  const isWhite = room.whiteUid === uid;
  const myColor: PieceColor = isWhite ? 'w' : 'b';
  const oppUid = isWhite ? room.blackUid : room.whiteUid;

  const hostIsWhite = room.whiteUid === room.hostUid;
  const myName = isWhite
    ? (hostIsWhite ? room.hostName : room.guestName || 'Opponent')
    : (hostIsWhite ? room.guestName || 'Opponent' : room.hostName);
  const oppName = isWhite
    ? (hostIsWhite ? room.guestName || 'Opponent' : room.hostName)
    : (hostIsWhite ? room.hostName : room.guestName || 'Opponent');

  const myRating = isWhite ? clampRating(room.whiteRating) : clampRating(room.blackRating);
  const oppRating = isWhite ? clampRating(room.blackRating) : clampRating(room.whiteRating);

  return {
    isParticipant,
    myColor,
    oppUid,
    myName,
    oppName,
    myRating,
    oppRating,
  };
}

export interface ApplyPvpMoveInput {
  gameVariant: GameVariant;
  currentStateStr: string;
  currentTurn: PieceColor;
  whiteChecks: number;
  blackChecks: number;
  moveNumber: number;
  from: string;
  to: string;
  promotion?: PieceType;
}

export type ApplyPvpMoveResult =
  | {
      ok: true;
      nextStateStr: string;
      nextTurn: PieceColor;
      whiteChecks: number;
      blackChecks: number;
      payload: MoveEventPayload;
      outcome: GameOutcome | null;
      isDamaChain: boolean;
      isDamaPromotion: boolean;
    }
  | {
      ok: false;
      reason: string;
    };

export function applyPvpMove(input: ApplyPvpMoveInput): ApplyPvpMoveResult {
  if (input.gameVariant === 'dama') {
    const parsed = deserializeDamaState(input.currentStateStr);
    if (parsed.turn !== input.currentTurn) {
      return { ok: false, reason: 'Out of turn for Dama position.' };
    }
    const res = applyDamaMove(parsed, input.from, input.to);
    if (!res) {
      return { ok: false, reason: 'Illegal Dama move.' };
    }
    const nextStateStr = serializeDamaState(res.nextState);
    const outcome = getDamaOutcome(res.nextState);
    const san = `${input.from}${res.move.capturedSquare ? '×' : '-'}${input.to}${res.move.promotes ? '♛' : ''}`;
    const payload: MoveEventPayload = {
      from: input.from,
      to: input.to,
      piece: res.move.promotes ? 'k' : (parsed.board[input.from]?.king ? 'k' : 'p'),
      color: input.currentTurn,
      san,
      flags: res.move.capturedSquare ? 'c' : 'n',
      captured: res.move.capturedSquare ? 'p' : undefined,
      capturedSquare: res.move.capturedSquare,
      promotion: res.move.promotes ? 'k' : undefined,
      isDamaMove: true,
      isDamaPromotion: Boolean(res.move.promotes),
      fenAfter: nextStateStr,
      moveNumber: input.moveNumber,
    };
    return {
      ok: true,
      nextStateStr,
      nextTurn: res.nextState.turn,
      whiteChecks: 0,
      blackChecks: 0,
      payload,
      outcome,
      isDamaChain: Boolean(res.move.continuesChain),
      isDamaPromotion: Boolean(res.move.promotes),
    };
  }

  // Chess variants: standard, chess960, koth, three_check
  let chess: Chess;
  try {
    chess = new Chess(input.currentStateStr);
  } catch {
    return { ok: false, reason: 'Invalid board position.' };
  }
  if (chess.turn() !== input.currentTurn) {
    return { ok: false, reason: 'Not your turn.' };
  }

  let mv;
  try {
    mv = chess.move({
      from: input.from,
      to: input.to,
      promotion: input.promotion,
    });
  } catch {
    return { ok: false, reason: 'Illegal chess move.' };
  }
  if (!mv) {
    return { ok: false, reason: 'Illegal chess move.' };
  }

  const gaveCheck = chess.isCheck();
  const nextWhiteChecks =
    input.gameVariant === 'three_check'
      ? Math.min(3, input.whiteChecks + (gaveCheck && mv.color === 'w' ? 1 : 0))
      : 0;
  const nextBlackChecks =
    input.gameVariant === 'three_check'
      ? Math.min(3, input.blackChecks + (gaveCheck && mv.color === 'b' ? 1 : 0))
      : 0;
  const nextStateStr = chess.fen();
  const outcome = getVariantOutcome(chess, input.gameVariant, nextWhiteChecks, nextBlackChecks);
  const payload = moveToPayload(mv, nextStateStr, input.moveNumber);

  return {
    ok: true,
    nextStateStr,
    nextTurn: chess.turn() as PieceColor,
    whiteChecks: nextWhiteChecks,
    blackChecks: nextBlackChecks,
    payload,
    outcome,
    isDamaChain: false,
    isDamaPromotion: false,
  };
}

export function computeUpdatedPvpClocks(params: {
  timeControlSeconds: TimeControlSeconds;
  incrementSeconds: TimeIncrementSeconds;
  turnBefore: PieceColor;
  turnAfter: PieceColor;
  whiteClockMs: number;
  blackClockMs: number;
  elapsedMs: number;
}): { whiteClockMs: number; blackClockMs: number } {
  if (params.timeControlSeconds <= 0) {
    return { whiteClockMs: 0, blackClockMs: 0 };
  }
  const safeElapsed = Number.isFinite(params.elapsedMs) ? Math.max(0, params.elapsedMs) : 0;
  const turnCompleted = params.turnAfter !== params.turnBefore;
  const incMs = turnCompleted ? (params.incrementSeconds ?? 0) * 1000 : 0;

  const baseWhite = clampClockMs(params.whiteClockMs);
  const baseBlack = clampClockMs(params.blackClockMs);

  const nextWhite =
    params.turnBefore === 'w'
      ? clampClockMs(Math.max(0, baseWhite - safeElapsed) + incMs)
      : baseWhite;
  const nextBlack =
    params.turnBefore === 'b'
      ? clampClockMs(Math.max(0, baseBlack - safeElapsed) + incMs)
      : baseBlack;

  return { whiteClockMs: nextWhite, blackClockMs: nextBlack };
}

export function computeLiveDisplayClocks(params: {
  timeControlSeconds: TimeControlSeconds;
  status: PvpRoomDoc['status'];
  turn: PieceColor;
  whiteClockMs: number;
  blackClockMs: number;
  lastTurnAtMs: number;
  serverNowMs: number;
}): { whiteSeconds: number; blackSeconds: number; activeFlagged: boolean } {
  if (params.timeControlSeconds <= 0) {
    return { whiteSeconds: 0, blackSeconds: 0, activeFlagged: false };
  }
  if (params.status !== 'active') {
    return {
      whiteSeconds: params.whiteClockMs / 1000,
      blackSeconds: params.blackClockMs / 1000,
      activeFlagged: false,
    };
  }
  const elapsedMs = Math.max(0, params.serverNowMs - params.lastTurnAtMs);
  const wMs = params.turn === 'w' ? Math.max(0, params.whiteClockMs - elapsedMs) : params.whiteClockMs;
  const bMs = params.turn === 'b' ? Math.max(0, params.blackClockMs - elapsedMs) : params.blackClockMs;
  return {
    whiteSeconds: wMs / 1000,
    blackSeconds: bMs / 1000,
    activeFlagged: wMs <= 0 || bMs <= 0,
  };
}

export function computeSafeTurnElapsedMs(params: {
  hasClockCalibration: boolean;
  serverNowMs: number;
  lastTurnAtMs: number;
  localNowMs: number;
  roomActiveLocalAtMs: number;
}): number {
  if (params.hasClockCalibration) {
    return Math.max(0, params.serverNowMs - params.lastTurnAtMs);
  }
  if (params.roomActiveLocalAtMs > 0) {
    return Math.max(0, params.localNowMs - params.roomActiveLocalAtMs);
  }
  return 0;
}

export function shouldClaimPvpTimeout(params: {
  timeControlSeconds: TimeControlSeconds;
  status: PvpRoomDoc['status'];
  turn: PieceColor;
  whiteClockMs: number;
  blackClockMs: number;
  lastTurnAtMs: number;
  serverNowMs: number;
  hasClockCalibration: boolean;
  safetyBufferMs?: number;
}): boolean {
  if (params.status !== 'active' || params.timeControlSeconds <= 0) return false;
  if (!params.hasClockCalibration) return false;
  const bufferMs = params.safetyBufferMs ?? 1500;
  const elapsedMs = Math.max(0, params.serverNowMs - params.lastTurnAtMs);
  const activeClockMs = params.turn === 'w' ? params.whiteClockMs : params.blackClockMs;
  return activeClockMs - elapsedMs <= -bufferMs;
}

export function reconstructMovesFromLogs(
  moveDocs: PvpMoveDoc[],
  matchSeq: number,
  gameVariant: GameVariant,
): MoveEventPayload[] {
  return moveDocs
    .filter((m) => m.matchSeq === matchSeq)
    .sort((a, b) => a.moveNumber - b.moveNumber)
    .map((m) => ({
      from: m.from,
      to: m.to,
      piece: (m.piece || 'p') as PieceType,
      color: m.color,
      san: m.san,
      flags: m.flags || '',
      captured: m.captured ? (m.captured as PieceType) : undefined,
      capturedSquare: m.capturedSquare || undefined,
      promotion: m.promotion ? (m.promotion as PieceType) : undefined,
      isCastleKingSide: Boolean(m.flags?.includes('k')),
      isCastleQueenSide: Boolean(m.flags?.includes('q')),
      isEnPassant: Boolean(m.flags?.includes('e')),
      isDamaMove: gameVariant === 'dama',
      isDamaPromotion: gameVariant === 'dama' && m.promotion === 'k',
      fenAfter: m.stateStrAfter,
      moveNumber: m.moveNumber,
    }));
}

export function parsePvpRoomOutcome(room: PvpRoomDoc): GameOutcome | null {
  if (room.status !== 'ended' || !room.winner) return null;
  return {
    winner: room.winner,
    reason: (room.endReason || 'resign') as GameOutcome['reason'],
  };
}

export function buildPvpMatchKey(room: PvpRoomDoc): string {
  return `${room.roomCode}_${room.matchSeq}`;
}

export interface OpponentOfflineInput {
  hasOpponent: boolean;
  roomActive: boolean;
  localNowMs: number;
  roomActiveLocalAtMs: number;
  oppPresenceLocalAtMs: number;
  oppPresenceServerMs: number | null;
  lastTurnAtMs: number;
  serverNowMs: number;
  hasClockCalibration: boolean;
  graceMs?: number;
}

export function computeOpponentOfflineSeconds(input: OpponentOfflineInput): number {
  if (!input.hasOpponent || !input.roomActive) return 0;
  const graceMs = input.graceMs ?? 30_000;
  const localSinceActiveMs =
    input.roomActiveLocalAtMs > 0 ? Math.max(0, input.localNowMs - input.roomActiveLocalAtMs) : 0;

  if (localSinceActiveMs < graceMs) {
    return 0;
  }

  if (input.oppPresenceLocalAtMs > 0) {
    const localSinceSeenSec = Math.floor(
      Math.max(0, input.localNowMs - input.oppPresenceLocalAtMs) / 1000,
    );
    if (input.hasClockCalibration && input.oppPresenceServerMs !== null) {
      const serverSinceSeenSec = Math.floor(
        Math.max(0, input.serverNowMs - input.oppPresenceServerMs) / 1000,
      );
      return Math.min(localSinceSeenSec, serverSinceSeenSec);
    }
    return localSinceSeenSec;
  }

  const localSec = Math.floor(localSinceActiveMs / 1000);
  if (input.hasClockCalibration && input.lastTurnAtMs > 0) {
    const serverTurnSec = Math.floor(Math.max(0, input.serverNowMs - input.lastTurnAtMs) / 1000);
    return Math.min(localSec, serverTurnSec);
  }
  return localSec;
}
