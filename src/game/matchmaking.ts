import { calculateEloDelta } from './eloRating';
import type { FirebaseRoomDoc, GameVariant, TimeControlSeconds } from './types';

export interface MatchmakingStage {
  maxDiff: number;
  label: string;
  isOpen: boolean;
}

export interface QueueCandidate {
  room: FirebaseRoomDoc;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface QueueMatchResult {
  room: FirebaseRoomDoc;
  ratingDiff: number;
  oppWaitSeconds: number;
}

export interface QueueActivitySummary {
  sameQueue: number;
  otherQueues: number;
  closestDiff: number | null;
  nearestRating: number | null;
}

export interface MatchStakes {
  winDelta: number;
  drawDelta: number;
  lossDelta: number;
}

export const QUEUE_STALE_MS = 90_000;
export const OPEN_ARENA_DIFF = 4000;

export function getMatchmakingStage(elapsedSeconds: number, broadened = false): MatchmakingStage {
  if (broadened) {
    return { maxDiff: OPEN_ARENA_DIFF, label: 'Open Arena', isOpen: true };
  }
  if (elapsedSeconds >= 23) {
    return { maxDiff: OPEN_ARENA_DIFF, label: 'Open Arena', isOpen: true };
  }
  if (elapsedSeconds >= 15) {
    return { maxDiff: 500, label: 'Wide Bracket', isOpen: false };
  }
  if (elapsedSeconds >= 10) {
    return { maxDiff: 325, label: 'Balanced', isOpen: false };
  }
  if (elapsedSeconds >= 5) {
    return { maxDiff: 200, label: 'Close Tier', isOpen: false };
  }
  return { maxDiff: 100, label: 'Exact Match', isOpen: false };
}

export function getQueueWindowForAge(ageMs: number): number {
  const sec = Math.max(0, Math.floor(ageMs / 1000));
  return getMatchmakingStage(sec, false).maxDiff;
}

export function isFreshQueueRoom(
  candidate: QueueCandidate,
  nowMs: number,
  staleMs = QUEUE_STALE_MS,
): boolean {
  if (candidate.room.status !== 'waiting' || candidate.room.guestUid !== '') return false;
  if (candidate.room.matchmaking !== true) return false;
  const ageSinceBeat = nowMs - candidate.updatedAtMs;
  return ageSinceBeat <= staleMs;
}

export function selectBestQueueMatch(
  candidates: QueueCandidate[],
  opts: {
    myUid: string;
    myRating: number;
    gameVariant: GameVariant;
    timeControlSeconds: TimeControlSeconds;
    myWindow: number;
    nowMs: number;
    staleMs?: number;
  },
): QueueMatchResult | null {
  const staleMs = opts.staleMs ?? QUEUE_STALE_MS;
  let best: { candidate: QueueCandidate; ratingDiff: number } | null = null;

  for (const c of candidates) {
    const { room } = c;
    if (room.hostUid === opts.myUid) continue;
    if (room.gameVariant !== opts.gameVariant) continue;
    if (room.timeControlSeconds !== opts.timeControlSeconds) continue;
    if (!isFreshQueueRoom(c, opts.nowMs, staleMs)) continue;

    const oppRating = typeof room.hostRating === 'number' ? room.hostRating : 1200;
    const ratingDiff = Math.abs(oppRating - opts.myRating);
    const oppWindow = getQueueWindowForAge(opts.nowMs - c.createdAtMs);
    const allowedWindow = Math.max(opts.myWindow, oppWindow);
    if (ratingDiff > allowedWindow) continue;

    if (!best) {
      best = { candidate: c, ratingDiff };
      continue;
    }

    if (ratingDiff < best.ratingDiff) {
      best = { candidate: c, ratingDiff };
    } else if (ratingDiff === best.ratingDiff && c.createdAtMs < best.candidate.createdAtMs) {
      // Tie-break in favor of the player who has been waiting longer
      best = { candidate: c, ratingDiff };
    }
  }

  if (!best) return null;
  return {
    room: best.candidate.room,
    ratingDiff: best.ratingDiff,
    oppWaitSeconds: Math.max(0, Math.floor((opts.nowMs - best.candidate.createdAtMs) / 1000)),
  };
}

export function countQueueActivity(
  candidates: QueueCandidate[],
  opts: {
    myUid: string;
    myRating: number;
    gameVariant: GameVariant;
    timeControlSeconds: TimeControlSeconds;
    nowMs: number;
    staleMs?: number;
  },
): QueueActivitySummary {
  const staleMs = opts.staleMs ?? QUEUE_STALE_MS;
  let sameQueue = 0;
  let otherQueues = 0;
  let closestDiff: number | null = null;
  let nearestRating: number | null = null;

  for (const c of candidates) {
    const { room } = c;
    if (room.hostUid === opts.myUid) continue;
    if (!isFreshQueueRoom(c, opts.nowMs, staleMs)) continue;

    if (
      room.gameVariant === opts.gameVariant &&
      room.timeControlSeconds === opts.timeControlSeconds
    ) {
      sameQueue += 1;
      const oppRating = typeof room.hostRating === 'number' ? room.hostRating : 1200;
      const diff = Math.abs(oppRating - opts.myRating);
      if (closestDiff === null || diff < closestDiff) {
        closestDiff = diff;
        nearestRating = oppRating;
      }
    } else {
      otherQueues += 1;
    }
  }

  return { sameQueue, otherQueues, closestDiff, nearestRating };
}

/**
 * Deterministic tie-breaker so two waiting players finding each other at the exact
 * same instant converge cleanly instead of canceling each other out.
 */
export function shouldJoinOpponentRoom(
  myRoomCreatedAtMs: number,
  myUid: string,
  oppRoomCreatedAtMs: number,
  oppUid: string,
): boolean {
  if (oppRoomCreatedAtMs < myRoomCreatedAtMs) return true;
  if (oppRoomCreatedAtMs > myRoomCreatedAtMs) return false;
  return myUid > oppUid;
}

export function calculateMatchStakes(myRating: number, oppRating: number): MatchStakes {
  return {
    winDelta: calculateEloDelta(myRating, oppRating, 'win').delta,
    drawDelta: calculateEloDelta(myRating, oppRating, 'draw').delta,
    lossDelta: calculateEloDelta(myRating, oppRating, 'loss').delta,
  };
}
