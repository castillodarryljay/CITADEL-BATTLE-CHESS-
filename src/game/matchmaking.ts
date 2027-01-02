import { calculateEloDelta } from './eloRating';
import type { GameVariant, MatchmakingTicketDoc, TimeControlSeconds } from './types';

export interface MatchmakingStage {
  maxDiff: number;
  label: string;
  isOpen: boolean;
}

export interface QueueTicketCandidate {
  ticket: MatchmakingTicketDoc;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface QueueMatchResult {
  ticket: MatchmakingTicketDoc;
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

export const QUEUE_STALE_MS = 75_000;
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

export function isFreshQueueTicket(
  candidate: QueueTicketCandidate,
  nowMs: number,
  staleMs = QUEUE_STALE_MS,
): boolean {
  if (candidate.ticket.status !== 'searching') return false;
  if (candidate.ticket.matchedRoomCode !== '') return false;
  const ageSinceBeat = nowMs - candidate.updatedAtMs;
  return ageSinceBeat <= staleMs;
}

export function selectBestQueueMatch(
  candidates: QueueTicketCandidate[],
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
  let best: { candidate: QueueTicketCandidate; ratingDiff: number } | null = null;

  for (const c of candidates) {
    const { ticket } = c;
    if (ticket.uid === opts.myUid) continue;
    if (ticket.gameVariant !== opts.gameVariant) continue;
    if (ticket.timeControlSeconds !== opts.timeControlSeconds) continue;
    if (!isFreshQueueTicket(c, opts.nowMs, staleMs)) continue;

    const oppRating = typeof ticket.rating === 'number' ? ticket.rating : 1200;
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
      best = { candidate: c, ratingDiff };
    }
  }

  if (!best) return null;
  return {
    ticket: best.candidate.ticket,
    ratingDiff: best.ratingDiff,
    oppWaitSeconds: Math.max(0, Math.floor((opts.nowMs - best.candidate.createdAtMs) / 1000)),
  };
}

export function countQueueActivity(
  candidates: QueueTicketCandidate[],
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
    const { ticket } = c;
    if (ticket.uid === opts.myUid) continue;
    if (!isFreshQueueTicket(c, opts.nowMs, staleMs)) continue;

    if (
      ticket.gameVariant === opts.gameVariant &&
      ticket.timeControlSeconds === opts.timeControlSeconds
    ) {
      sameQueue += 1;
      const oppRating = typeof ticket.rating === 'number' ? ticket.rating : 1200;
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
 * Deterministic tie-breaker so two searching players discovering each other at the exact
 * same moment converge without both attempting to create a room simultaneously.
 */
export function shouldInitiateQueueClaim(
  myCreatedAtMs: number,
  myUid: string,
  oppCreatedAtMs: number,
  oppUid: string,
): boolean {
  if (oppCreatedAtMs < myCreatedAtMs) return true;
  if (oppCreatedAtMs > myCreatedAtMs) return false;
  return myUid > oppUid;
}

export function resolveMatchmakingServerNowMs(params: {
  estimatedServerNowMs: number;
  myTicketCreatedAtMs?: number;
  myTicketUpdatedAtMs?: number;
  localSinceEnteredMs?: number;
}): number {
  const {
    estimatedServerNowMs,
    myTicketCreatedAtMs,
    myTicketUpdatedAtMs,
    localSinceEnteredMs,
  } = params;

  if (
    typeof myTicketCreatedAtMs === 'number' &&
    Number.isFinite(myTicketCreatedAtMs) &&
    typeof localSinceEnteredMs === 'number' &&
    Number.isFinite(localSinceEnteredMs)
  ) {
    const anchored = myTicketCreatedAtMs + Math.max(0, localSinceEnteredMs);
    if (typeof myTicketUpdatedAtMs === 'number' && Number.isFinite(myTicketUpdatedAtMs)) {
      return Math.max(anchored, myTicketUpdatedAtMs);
    }
    return anchored;
  }

  if (typeof myTicketUpdatedAtMs === 'number' && Number.isFinite(myTicketUpdatedAtMs)) {
    return Math.max(estimatedServerNowMs, myTicketUpdatedAtMs);
  }

  return estimatedServerNowMs;
}

export function calculateMatchStakes(myRating: number, oppRating: number): MatchStakes {
  return {
    winDelta: calculateEloDelta(myRating, oppRating, 'win').delta,
    drawDelta: calculateEloDelta(myRating, oppRating, 'draw').delta,
    lossDelta: calculateEloDelta(myRating, oppRating, 'loss').delta,
  };
}
