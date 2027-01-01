import { Chess } from 'chess.js';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  getDocsFromServer,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType, reconnectFirestoreNetwork } from '../firebase';
import { runWithRetry } from './networkRetry';
import {
  getEstimatedServerNowMs,
  hasServerClockCalibration,
  recordServerClockSample,
} from './serverClock';
import { generateChess960Fen } from './chessVariants';
import { createInitialDamaState, serializeDamaState } from './damaEngine';
import {
  calculateEloDelta,
  getKFactor,
  getRankTier,
  loadLocalMatchHistory,
  saveLocalMatchHistory,
  updateDailyStreak,
  type MatchHistoryEntry,
  type MatchOutcome,
  type UserProfileData,
} from './eloRating';
import {
  countQueueActivity,
  selectBestQueueMatch,
  shouldJoinOpponentRoom,
  type QueueActivitySummary,
  type QueueCandidate,
} from './matchmaking';
import {
  normalizeUsernameKey,
  sanitizeNickname,
  validateUsername,
} from './usernameUtils';
import type {
  FirebaseRoomDoc,
  GameVariant,
  PieceColor,
  TimeControlSeconds,
  TimeIncrementSeconds,
} from './types';

export { sanitizeNickname };

const ROOM_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_CODE_REGEX = /^[A-Z0-9]{6}$/;

export function generateRoomCode(): string {
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += ROOM_CHARS[Math.floor(Math.random() * ROOM_CHARS.length)];
  }
  return out;
}

export function getInitialStateStrForVariant(variant: GameVariant): string {
  if (variant === 'dama') {
    return serializeDamaState(createInitialDamaState());
  }
  if (variant === 'chess960') {
    return generateChess960Fen();
  }
  return new Chess().fen();
}

export function timestampToMs(val: unknown): number {
  if (val instanceof Timestamp) return val.toMillis();
  if (val && typeof val === 'object' && 'toMillis' in val && typeof (val as { toMillis: () => number }).toMillis === 'function') {
    return (val as { toMillis: () => number }).toMillis();
  }
  if (typeof val === 'number') return val;
  return Date.now();
}

function requireSignedInUser() {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Sign in with Google first to play Online PvP.');
  }
  if (!user.emailVerified) {
    throw new Error('Your account email must be verified to join online matches.');
  }
  return user;
}

let clockCalibrationPromise: Promise<void> | null = null;

export async function calibrateServerClock(force = false): Promise<void> {
  if (!force && hasServerClockCalibration()) return;
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return;
  if (clockCalibrationPromise) {
    await clockCalibrationPromise;
    return;
  }

  clockCalibrationPromise = (async () => {
    try {
      const userRef = doc(db, 'users', user.uid);
      const existing = await getDoc(userRef);
      if (!existing.exists()) return;
      const tStart = Date.now();
      await updateDoc(userRef, { updatedAt: serverTimestamp() });
      const freshSnap = await getDocFromServer(userRef);
      const tEnd = Date.now();
      if (freshSnap.exists()) {
        const ts = freshSnap.data()?.updatedAt;
        if (ts) {
          recordServerClockSample(timestampToMs(ts), tStart, tEnd);
        }
      }
    } catch {
      // Non-fatal if offline or profile does not exist yet
    }
  })();

  try {
    await clockCalibrationPromise;
  } finally {
    clockCalibrationPromise = null;
  }
}

export async function ensureUserProfileExists(fallbackName?: string): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return;
  const userRef = doc(db, 'users', user.uid);
  const safeName = sanitizeNickname(fallbackName || user.displayName || 'Commander');
  const safeKey = normalizeUsernameKey(safeName);

  try {
    await runWithRetry(
      async () => {
        const snap = await getDoc(userRef);
        if (snap.exists()) {
          if (!hasServerClockCalibration()) {
            const tStart = Date.now();
            await updateDoc(userRef, { updatedAt: serverTimestamp() });
            const freshSnap = await getDocFromServer(userRef);
            const tEnd = Date.now();
            const ts = freshSnap.data()?.updatedAt;
            if (ts) recordServerClockSample(timestampToMs(ts), tStart, tEnd);
          }
          return;
        }
        const tStart = Date.now();
        await setDoc(userRef, {
          uid: user.uid,
          username: safeName,
          usernameKey: safeKey,
          rating: 1200,
          peakRating: 1200,
          wins: 0,
          losses: 0,
          draws: 0,
          totalMatches: 0,
          winStreak: 0,
          bestWinStreak: 0,
          updatedAt: serverTimestamp(),
        });
        const freshSnap = await getDocFromServer(userRef);
        const tEnd = Date.now();
        const ts = freshSnap.data()?.updatedAt;
        if (ts) recordServerClockSample(timestampToMs(ts), tStart, tEnd);
      },
      {
        maxAttempts: 2,
        onRetry: async (_n, _m, kind) => reconnectFirestoreNetwork(kind === 'auth', true),
      },
    );
  } catch {
    // Non-fatal fallback; profile will still be created on match end or username save
  }
}

export async function createOnlineRoom(
  nickname: string,
  gameVariant: GameVariant,
  timeControlSeconds: TimeControlSeconds,
  userRating: number = 1200,
  isMatchmaking: boolean = false,
  incrementSeconds: TimeIncrementSeconds = 0,
): Promise<string> {
  const user = requireSignedInUser();
  const safeName = sanitizeNickname(nickname);
  const initialState = getInitialStateStrForVariant(gameVariant);
  const clockMs = timeControlSeconds * 1000;
  const rating = Math.max(100, Math.min(4000, Math.round(userRating || 1200)));

  for (let attempt = 0; attempt < 5; attempt++) {
    const roomCode = generateRoomCode();
    const ref = doc(db, 'rooms', roomCode);
    try {
      const created = await runWithRetry(
        async () => {
          const existing = await getDocFromServer(ref);
          if (existing.exists()) return false;

          const tStart = Date.now();
          await setDoc(ref, {
            roomCode,
            hostUid: user.uid,
            hostName: safeName,
            guestUid: '',
            guestName: '',
            whiteUid: user.uid,
            blackUid: '',
            hostRating: rating,
            whiteRating: rating,
            matchmaking: isMatchmaking,
            gameVariant,
            status: 'waiting',
            stateStr: initialState,
            turn: 'w',
            timeControlSeconds,
            incrementSeconds,
            whiteClockMs: clockMs,
            blackClockMs: clockMs,
            whiteSeenAt: serverTimestamp(),
            whiteChecks: 0,
            blackChecks: 0,
            moveCount: 0,
            lastFrom: '',
            lastTo: '',
            lastSan: '',
            lastPiece: '',
            lastCaptured: '',
            lastCapturedSquare: '',
            lastFlags: '',
            lastPromotion: '',
            winner: '',
            endReason: '',
            drawOfferFrom: '',
            rematchVotes: [],
            lastEmoteFrom: '',
            lastEmoteId: '',
            lastEmoteNonce: 0,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
            lastTurnAt: serverTimestamp(),
          });
          if (!hasServerClockCalibration()) {
            try {
              const snap = await getDocFromServer(ref);
              const tEnd = Date.now();
              const ts = snap.data()?.createdAt;
              if (ts) recordServerClockSample(timestampToMs(ts), tStart, tEnd);
            } catch {
              // Ignore non-fatal clock sample failure
            }
          }
          return true;
        },
        {
          maxAttempts: 3,
          onRetry: async (_n, _m, kind) => reconnectFirestoreNetwork(kind === 'auth', true),
        },
      );
      if (!created) continue;
      return roomCode;
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `rooms/${roomCode}`);
    }
  }
  throw new Error('Could not generate a unique room code. Please try again.');
}

export async function joinOnlineRoom(
  rawCode: string,
  nickname: string,
  userRating: number = 1200,
  options: { allowSelfWaiting?: boolean } = {},
): Promise<FirebaseRoomDoc> {
  const user = requireSignedInUser();
  const roomCode = rawCode.trim().toUpperCase();
  if (!ROOM_CODE_REGEX.test(roomCode)) {
    throw new Error('Room code must be 6 letters or numbers.');
  }
  const safeName = sanitizeNickname(nickname);
  const rating = Math.max(100, Math.min(4000, Math.round(userRating || 1200)));
  const ref = doc(db, 'rooms', roomCode);

  try {
    const joinedRoom = await runWithRetry(
      async () => {
        return await runTransaction(db, async (tx) => {
          const snap = await tx.get(ref);
          if (!snap.exists()) {
            throw new Error(`ROOM_NOT_FOUND:Room ${roomCode} was not found.`);
          }
          const data = snap.data() as FirebaseRoomDoc;

          // If host accidentally tries to join their own waiting room with the same Google account
          if (data.hostUid === user.uid && data.status === 'waiting' && !options.allowSelfWaiting) {
            throw new Error(
              'SELF_JOIN:You created this room — sign in with a different Google account on the second device to play.',
            );
          }

          // Already a participant in active/ended room (reconnect / refresh)
          if (data.hostUid === user.uid || data.guestUid === user.uid) {
            return data;
          }

          if (data.status !== 'waiting' || data.guestUid !== '') {
            throw new Error(`ROOM_FULL:Room ${roomCode} is already full or ended.`);
          }

          const hostRating = typeof data.hostRating === 'number' ? data.hostRating : 1200;

          tx.update(ref, {
            guestUid: user.uid,
            guestName: safeName,
            blackUid: user.uid,
            status: 'active',
            guestRating: rating,
            blackRating: rating,
            whiteRating: hostRating,
            blackSeenAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
            lastTurnAt: serverTimestamp(),
          });

          return {
            ...data,
            guestUid: user.uid,
            guestName: safeName,
            blackUid: user.uid,
            guestRating: rating,
            blackRating: rating,
            whiteRating: hostRating,
            status: 'active' as const,
          };
        });
      },
      {
        maxAttempts: 3,
        onRetry: async (_n, _m, kind) => reconnectFirestoreNetwork(kind === 'auth', true),
      },
    );
    return joinedRoom;
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.startsWith('ROOM_NOT_FOUND:') ||
        error.message.startsWith('ROOM_FULL:') ||
        error.message.startsWith('SELF_JOIN:'))
    ) {
      throw new Error(error.message.split(':').slice(1).join(':'));
    }
    handleFirestoreError(error, OperationType.UPDATE, `rooms/${roomCode}`);
  }
}

async function fetchWaitingCandidates(): Promise<QueueCandidate[]> {
  const roomsRef = collection(db, 'rooms');
  // Single-field equality avoids composite index errors across Firestore instances.
  const q = query(roomsRef, where('status', '==', 'waiting'), limit(30));
  let docs;
  try {
    docs = await runWithRetry(
      () => getDocsFromServer(q),
      {
        maxAttempts: 3,
        onRetry: async (_n, _m, kind) => reconnectFirestoreNetwork(kind === 'auth', true),
      },
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'rooms');
  }
  return docs.docs.map((d) => {
    const data = d.data() as FirebaseRoomDoc;
    return {
      room: data,
      createdAtMs: timestampToMs(data.createdAt),
      updatedAtMs: timestampToMs(data.updatedAt),
    };
  });
}

export interface FindBattleResult {
  roomCode: string;
  created: boolean;
  queueActivity: QueueActivitySummary;
  matchedHostRating?: number;
  matchedHostName?: string;
}

export async function findBattleMatchmaking(
  nickname: string,
  userRating: number,
  gameVariant: GameVariant,
  timeControlSeconds: TimeControlSeconds,
  maxRatingDiff: number = 100,
  incrementSeconds: TimeIncrementSeconds = 0,
): Promise<FindBattleResult> {
  const user = requireSignedInUser();
  await calibrateServerClock();
  const candidates = await fetchWaitingCandidates();
  const nowMs = getEstimatedServerNowMs();

  const queueActivity = countQueueActivity(candidates, {
    myUid: user.uid,
    myRating: userRating,
    gameVariant,
    timeControlSeconds,
    nowMs,
  });

  // Try up to 3 best eligible candidates in case the top one was just claimed
  let remainingCandidates = [...candidates];
  for (let tries = 0; tries < 3; tries++) {
    const bestCandidate = selectBestQueueMatch(remainingCandidates, {
      myUid: user.uid,
      myRating: userRating,
      gameVariant,
      timeControlSeconds,
      myWindow: maxRatingDiff,
      nowMs,
    });
    if (!bestCandidate) break;

    try {
      await joinOnlineRoom(bestCandidate.room.roomCode, nickname, userRating, { allowSelfWaiting: false });
      return {
        roomCode: bestCandidate.room.roomCode,
        created: false,
        queueActivity,
        matchedHostRating: bestCandidate.room.hostRating ?? 1200,
        matchedHostName: bestCandidate.room.hostName || 'Opponent',
      };
    } catch {
      remainingCandidates = remainingCandidates.filter(
        (c) => c.room.roomCode !== bestCandidate.room.roomCode,
      );
    }
  }

  const roomCode = await createOnlineRoom(
    nickname,
    gameVariant,
    timeControlSeconds,
    userRating,
    true,
    incrementSeconds,
  );
  return { roomCode, created: true, queueActivity };
}

export async function trySwitchWaitingRoomToMatch(
  myWaitingRoomCode: string,
  nickname: string,
  userRating: number,
  gameVariant: GameVariant,
  timeControlSeconds: TimeControlSeconds,
  maxRatingDiff: number,
  forceBroadened: boolean = false,
): Promise<{
  matchedRoomCode: string | null;
  matchedHostRating?: number;
  matchedHostName?: string;
  queueActivity: QueueActivitySummary;
}> {
  const user = requireSignedInUser();
  const safeName = sanitizeNickname(nickname);
  const rating = Math.max(100, Math.min(4000, Math.round(userRating || 1200)));
  const candidates = await fetchWaitingCandidates();
  const nowMs = getEstimatedServerNowMs();

  const queueActivity = countQueueActivity(candidates, {
    myUid: user.uid,
    myRating: userRating,
    gameVariant,
    timeControlSeconds,
    nowMs,
  });

  const myCand = candidates.find((c) => c.room.roomCode === myWaitingRoomCode);
  const myCreatedAtMs = myCand?.createdAtMs ?? nowMs;

  const bestMatch = selectBestQueueMatch(candidates, {
    myUid: user.uid,
    myRating: userRating,
    gameVariant,
    timeControlSeconds,
    myWindow: maxRatingDiff,
    nowMs,
  });

  if (!bestMatch) {
    return { matchedRoomCode: null, queueActivity };
  }

  const oppCand = candidates.find((c) => c.room.roomCode === bestMatch.room.roomCode);
  const oppCreatedAtMs = oppCand?.createdAtMs ?? nowMs;

  // Use deterministic tie-breaker unless the player explicitly hit "Broaden Now"
  if (
    !forceBroadened &&
    !shouldJoinOpponentRoom(myCreatedAtMs, user.uid, oppCreatedAtMs, bestMatch.room.hostUid)
  ) {
    return { matchedRoomCode: null, queueActivity };
  }

  const myRoomRef = doc(db, 'rooms', myWaitingRoomCode);
  const oppRoomRef = doc(db, 'rooms', bestMatch.room.roomCode);

  try {
    const didJoin = await runWithRetry(
      async () =>
        await runTransaction(db, async (tx) => {
          const [mySnap, oppSnap] = await Promise.all([tx.get(myRoomRef), tx.get(oppRoomRef)]);
          if (!oppSnap.exists()) return false;
          const oppData = oppSnap.data() as FirebaseRoomDoc;
          if (oppData.status !== 'waiting' || oppData.guestUid !== '' || oppData.matchmaking !== true) {
            return false;
          }

          // If our own waiting room was already claimed by someone else, stay in our own room!
          if (mySnap.exists()) {
            const myData = mySnap.data() as FirebaseRoomDoc;
            if (myData.status !== 'waiting' || myData.guestUid !== '') {
              return false;
            }
          }

          const hostRating = typeof oppData.hostRating === 'number' ? oppData.hostRating : 1200;
          tx.update(oppRoomRef, {
            guestUid: user.uid,
            guestName: safeName,
            blackUid: user.uid,
            status: 'active',
            guestRating: rating,
            blackRating: rating,
            whiteRating: hostRating,
            blackSeenAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
            lastTurnAt: serverTimestamp(),
          });

          if (mySnap.exists()) {
            tx.delete(myRoomRef);
          }
          return true;
        }),
      {
        maxAttempts: 2,
        onRetry: async (_n, _m, kind) => reconnectFirestoreNetwork(kind === 'auth', true),
      },
    );

    if (didJoin) {
      return {
        matchedRoomCode: bestMatch.room.roomCode,
        matchedHostRating: bestMatch.room.hostRating ?? 1200,
        matchedHostName: bestMatch.room.hostName || 'Opponent',
        queueActivity,
      };
    }
  } catch {
    // Race condition resolved cleanly; continue polling
  }

  return { matchedRoomCode: null, queueActivity };
}

export async function heartbeatWaitingRoom(roomCode: string): Promise<void> {
  if (!auth.currentUser) return;
  try {
    await updateDoc(doc(db, 'rooms', roomCode), {
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Ignore transient heartbeat errors if room already matched or deleted
  }
}

export async function findOrCreateQuickMatch(
  nickname: string,
  gameVariant: GameVariant,
  timeControlSeconds: TimeControlSeconds,
  userRating: number = 1200,
): Promise<{ roomCode: string; created: boolean }> {
  const res = await findBattleMatchmaking(nickname, userRating, gameVariant, timeControlSeconds, 300);
  return { roomCode: res.roomCode, created: res.created };
}

export function subscribeToRoom(
  roomCode: string,
  onUpdate: (doc: FirebaseRoomDoc) => void,
  onRemoved: () => void,
  onError: (err: Error) => void,
): Unsubscribe {
  const ref = doc(db, 'rooms', roomCode);
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        onRemoved();
        return;
      }
      onUpdate(snap.data() as FirebaseRoomDoc);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, `rooms/${roomCode}`);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(error)));
      }
    },
  );
}

export async function deleteWaitingRoom(roomCode: string): Promise<void> {
  if (!auth.currentUser) return;
  try {
    await deleteDoc(doc(db, 'rooms', roomCode));
  } catch {
    // Non-fatal if already joined or deleted
  }
}

export async function fetchRoomFromServer(roomCode: string): Promise<FirebaseRoomDoc | null> {
  if (!auth.currentUser) return null;
  try {
    const snap = await getDocFromServer(doc(db, 'rooms', roomCode));
    if (!snap.exists()) return null;
    return snap.data() as FirebaseRoomDoc;
  } catch {
    return null;
  }
}

export interface CommitRoomMoveResult {
  status: 'committed' | 'already_committed';
  moveCount: number;
}

export async function commitRoomMove(
  room: FirebaseRoomDoc,
  payload: {
    stateStr: string;
    turn: PieceColor;
    whiteClockMs: number;
    blackClockMs: number;
    whiteChecks: number;
    blackChecks: number;
    lastFrom: string;
    lastTo: string;
    lastSan: string;
    lastPiece: string;
    lastCaptured?: string;
    lastCapturedSquare?: string;
    lastFlags?: string;
    lastPromotion?: string;
    status: 'active' | 'ended';
    winner: '' | PieceColor | 'draw';
    endReason: string;
    incrementMs?: number;
  },
  onRetry?: (nextAttempt: number, maxAttempts: number) => void,
): Promise<CommitRoomMoveResult> {
  const user = requireSignedInUser();
  const ref = doc(db, 'rooms', room.roomCode);
  const expectedMoveCount = room.moveCount;
  const moverSide: PieceColor = room.whiteUid === user.uid ? 'w' : 'b';
  const safeFrom = payload.lastFrom.slice(0, 8);
  const safeTo = payload.lastTo.slice(0, 8);
  const safeSan = payload.lastSan.slice(0, 40);
  const safePiece = payload.lastPiece.slice(0, 4);
  const safeCaptured = (payload.lastCaptured ?? '').slice(0, 4);
  const safeCapturedSq = (payload.lastCapturedSquare ?? '').slice(0, 40);
  const safeFlags = (payload.lastFlags ?? '').slice(0, 8);
  const safePromotion = (payload.lastPromotion ?? '').slice(0, 4);
  const safeEndReason = payload.endReason.slice(0, 32);

  try {
    return await runWithRetry(
      async () => {
        return await runTransaction(db, async (tx) => {
          const snap = await tx.get(ref);
          if (!snap.exists()) {
            throw new Error('ROOM_CLOSED:Match room no longer exists.');
          }
          const fresh = snap.data() as FirebaseRoomDoc;

          // Idempotency: if a hotspot drop swallowed the ACK of our move, it's already saved!
          if (
            fresh.moveCount === expectedMoveCount + 1 &&
            fresh.lastFrom === safeFrom &&
            fresh.lastTo === safeTo &&
            fresh.stateStr === payload.stateStr
          ) {
            return { status: 'already_committed' as const, moveCount: fresh.moveCount };
          }

          if (fresh.status !== 'active') {
            throw new Error('MATCH_ENDED:This match has already ended.');
          }

          const freshMyColor: PieceColor = fresh.whiteUid === user.uid ? 'w' : 'b';
          const isParticipant = fresh.hostUid === user.uid || fresh.guestUid === user.uid;
          if (!isParticipant) {
            throw new Error('ROOM_CLOSED:You are not a participant in this room.');
          }

          if (fresh.turn !== freshMyColor || fresh.moveCount !== expectedMoveCount) {
            throw new Error('STALE_TURN:Board updated — please wait for your turn.');
          }

          // Compute authoritative remaining clock against the server doc's lastTurnAt (using calibrated server time)
          const turnChanged = payload.turn !== fresh.turn;
          const incMs =
            fresh.timeControlSeconds > 0 && turnChanged
              ? (typeof payload.incrementMs === 'number'
                  ? payload.incrementMs
                  : (fresh.incrementSeconds ?? 0) * 1000)
              : 0;
          const elapsedMs = Math.max(0, getEstimatedServerNowMs() - timestampToMs(fresh.lastTurnAt));
          const nextWhiteClockMs =
            fresh.timeControlSeconds > 0 && fresh.turn === 'w'
              ? Math.max(0, Math.min(900000, Math.round(Math.max(0, fresh.whiteClockMs - elapsedMs) + incMs)))
              : Math.max(0, Math.min(900000, Math.round(fresh.whiteClockMs)));
          const nextBlackClockMs =
            fresh.timeControlSeconds > 0 && fresh.turn === 'b'
              ? Math.max(0, Math.min(900000, Math.round(Math.max(0, fresh.blackClockMs - elapsedMs) + incMs)))
              : Math.max(0, Math.min(900000, Math.round(fresh.blackClockMs)));

          const presenceUpdate =
            freshMyColor === 'w'
              ? { whiteSeenAt: serverTimestamp() }
              : { blackSeenAt: serverTimestamp() };

          tx.update(ref, {
            stateStr: payload.stateStr,
            turn: payload.turn,
            whiteClockMs: nextWhiteClockMs,
            blackClockMs: nextBlackClockMs,
            whiteChecks: Math.max(0, Math.min(3, payload.whiteChecks)),
            blackChecks: Math.max(0, Math.min(3, payload.blackChecks)),
            moveCount: fresh.moveCount + 1,
            lastFrom: safeFrom,
            lastTo: safeTo,
            lastSan: safeSan,
            lastPiece: safePiece,
            lastCaptured: safeCaptured,
            lastCapturedSquare: safeCapturedSq,
            lastFlags: safeFlags,
            lastPromotion: safePromotion,
            status: payload.status,
            winner: payload.winner,
            endReason: safeEndReason,
            drawOfferFrom: '',
            ...presenceUpdate,
            updatedAt: serverTimestamp(),
            lastTurnAt: serverTimestamp(),
          });

          return { status: 'committed' as const, moveCount: fresh.moveCount + 1 };
        });
      },
      {
        maxAttempts: 4,
        onRetry: async (nextAttempt, maxAttempts, kind) => {
          onRetry?.(nextAttempt, maxAttempts);
          await reconnectFirestoreNetwork(kind === 'auth', true);
        },
      },
    );
  } catch (error) {
    // Keep structured custom errors unwrapped so UI can display clear, accurate notices
    if (
      error instanceof Error &&
      (error.message.startsWith('STALE_TURN:') ||
        error.message.startsWith('MATCH_ENDED:') ||
        error.message.startsWith('ROOM_CLOSED:'))
    ) {
      throw error;
    }
    // Keep moverSide referenced strictly for safety debug clarity
    void moverSide;
    handleFirestoreError(error, OperationType.UPDATE, `rooms/${room.roomCode}`);
  }
}

export async function offerRoomDraw(room: FirebaseRoomDoc, myColor: PieceColor): Promise<void> {
  requireSignedInUser();
  const ref = doc(db, 'rooms', room.roomCode);
  try {
    await runWithRetry(
      () =>
        updateDoc(ref, {
          drawOfferFrom: myColor,
          updatedAt: serverTimestamp(),
        }),
      {
        maxAttempts: 3,
        onRetry: async (_n, _m, kind) => reconnectFirestoreNetwork(kind === 'auth', true),
      },
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `rooms/${room.roomCode}`);
  }
}

export async function respondRoomDraw(room: FirebaseRoomDoc, accept: boolean): Promise<void> {
  requireSignedInUser();
  const ref = doc(db, 'rooms', room.roomCode);
  try {
    await runWithRetry(
      () =>
        accept
          ? updateDoc(ref, {
              drawOfferFrom: '',
              status: 'ended',
              winner: 'draw',
              endReason: 'agreement',
              updatedAt: serverTimestamp(),
            })
          : updateDoc(ref, {
              drawOfferFrom: '',
              updatedAt: serverTimestamp(),
            }),
      {
        maxAttempts: 3,
        onRetry: async (_n, _m, kind) => reconnectFirestoreNetwork(kind === 'auth', true),
      },
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `rooms/${room.roomCode}`);
  }
}

export async function resignRoom(room: FirebaseRoomDoc, myColor: PieceColor): Promise<void> {
  requireSignedInUser();
  const ref = doc(db, 'rooms', room.roomCode);
  const winner: PieceColor = myColor === 'w' ? 'b' : 'w';
  try {
    await runWithRetry(
      () =>
        updateDoc(ref, {
          status: 'ended',
          winner,
          endReason: 'resign',
          drawOfferFrom: '',
          updatedAt: serverTimestamp(),
        }),
      {
        maxAttempts: 3,
        onRetry: async (_n, _m, kind) => reconnectFirestoreNetwork(kind === 'auth', true),
      },
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `rooms/${room.roomCode}`);
  }
}

export async function claimRoomTimeout(room: FirebaseRoomDoc): Promise<void> {
  requireSignedInUser();
  if (room.timeControlSeconds <= 0 || room.status !== 'active') return;
  const ref = doc(db, 'rooms', room.roomCode);
  try {
    await runWithRetry(
      () =>
        runTransaction(db, async (tx) => {
          const snap = await tx.get(ref);
          if (!snap.exists()) return;
          const fresh = snap.data() as FirebaseRoomDoc;
          if (fresh.status !== 'active' || fresh.timeControlSeconds <= 0) return;

          const elapsedMs = Math.max(0, getEstimatedServerNowMs() - timestampToMs(fresh.lastTurnAt));
          const activeClock = fresh.turn === 'w' ? fresh.whiteClockMs : fresh.blackClockMs;
          if (activeClock - elapsedMs > 500) return;

          const winner: PieceColor = fresh.turn === 'w' ? 'b' : 'w';
          tx.update(ref, {
            status: 'ended',
            winner,
            endReason: 'timeout',
            whiteClockMs: fresh.turn === 'w' ? 0 : fresh.whiteClockMs,
            blackClockMs: fresh.turn === 'b' ? 0 : fresh.blackClockMs,
            updatedAt: serverTimestamp(),
          });
        }),
      {
        maxAttempts: 3,
        onRetry: async (_n, _m, kind) => reconnectFirestoreNetwork(kind === 'auth', true),
      },
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `rooms/${room.roomCode}`);
  }
}

export async function heartbeatActiveRoom(roomCode: string, myColor: PieceColor): Promise<void> {
  if (!auth.currentUser) return;
  const ref = doc(db, 'rooms', roomCode);
  try {
    const tStart = Date.now();
    await updateDoc(ref, myColor === 'w' ? { whiteSeenAt: serverTimestamp() } : { blackSeenAt: serverTimestamp() });
    if (!hasServerClockCalibration()) {
      const snap = await getDocFromServer(ref);
      const tEnd = Date.now();
      const ts = myColor === 'w' ? snap.data()?.whiteSeenAt : snap.data()?.blackSeenAt;
      if (ts) recordServerClockSample(timestampToMs(ts), tStart, tEnd);
    }
  } catch {
    // Ignore transient heartbeat errors if room already ended
  }
}

export async function claimRoomDisconnect(room: FirebaseRoomDoc, myColor: PieceColor): Promise<void> {
  requireSignedInUser();
  if (room.status !== 'active') return;
  const ref = doc(db, 'rooms', room.roomCode);
  try {
    await runWithRetry(
      () =>
        runTransaction(db, async (tx) => {
          const snap = await tx.get(ref);
          if (!snap.exists()) return;
          const fresh = snap.data() as FirebaseRoomDoc;
          if (fresh.status !== 'active') return;
          tx.update(ref, {
            status: 'ended',
            winner: myColor,
            endReason: 'disconnect',
            updatedAt: serverTimestamp(),
          });
        }),
      {
        maxAttempts: 3,
        onRetry: async (_n, _m, kind) => reconnectFirestoreNetwork(kind === 'auth', true),
      },
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `rooms/${room.roomCode}`);
  }
}

export async function sendRoomEmote(room: FirebaseRoomDoc, emoteId: string): Promise<void> {
  const user = requireSignedInUser();
  const ref = doc(db, 'rooms', room.roomCode);
  try {
    await runWithRetry(
      () =>
        updateDoc(ref, {
          lastEmoteFrom: user.uid,
          lastEmoteId: emoteId,
          lastEmoteNonce: (room.lastEmoteNonce ?? 0) + 1,
          updatedAt: serverTimestamp(),
        }),
      {
        maxAttempts: 2,
        onRetry: async (_n, _m, kind) => reconnectFirestoreNetwork(kind === 'auth', true),
      },
    );
  } catch {
    // Ignore non-fatal emote send drops so gameplay is uninterrupted
  }
}

export async function requestRoomRematch(room: FirebaseRoomDoc): Promise<void> {
  const user = requireSignedInUser();
  const ref = doc(db, 'rooms', room.roomCode);

  try {
    await runWithRetry(
      () =>
        runTransaction(db, async (tx) => {
          const snap = await tx.get(ref);
          if (!snap.exists()) return;
          const fresh = snap.data() as FirebaseRoomDoc;
          if (fresh.status !== 'ended' || !fresh.guestUid) return;

          const votes = Array.isArray(fresh.rematchVotes) ? fresh.rematchVotes : [];
          if (votes.includes(user.uid)) return;

          if (votes.length === 0) {
            tx.update(ref, {
              rematchVotes: [user.uid],
              updatedAt: serverTimestamp(),
            });
          } else {
            const resetState = getInitialStateStrForVariant(fresh.gameVariant);
            const clockMs = fresh.timeControlSeconds * 1000;
            const prevWhiteRating =
              typeof fresh.whiteRating === 'number' ? fresh.whiteRating : fresh.hostRating ?? 1200;
            const prevBlackRating =
              typeof fresh.blackRating === 'number' ? fresh.blackRating : fresh.guestRating ?? 1200;
            tx.update(ref, {
              rematchVotes: [],
              status: 'active',
              whiteUid: fresh.blackUid,
              blackUid: fresh.whiteUid,
              whiteRating: prevBlackRating,
              blackRating: prevWhiteRating,
              stateStr: resetState,
              turn: 'w',
              whiteClockMs: clockMs,
              blackClockMs: clockMs,
              whiteChecks: 0,
              blackChecks: 0,
              moveCount: 0,
              lastFrom: '',
              lastTo: '',
              lastSan: '',
              lastPiece: '',
              lastCaptured: '',
              lastCapturedSquare: '',
              lastFlags: '',
              lastPromotion: '',
              winner: '',
              endReason: '',
              drawOfferFrom: '',
              whiteSeenAt: serverTimestamp(),
              blackSeenAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
              lastTurnAt: serverTimestamp(),
            });
          }
        }),
      {
        maxAttempts: 3,
        onRetry: async (_n, _m, kind) => reconnectFirestoreNetwork(kind === 'auth', true),
      },
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `rooms/${room.roomCode}`);
  }
}

export async function getUserProfile(uid: string): Promise<string | null> {
  try {
    const ref = doc(db, 'users', uid);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const data = snap.data();
      if (typeof data.username === 'string' && data.username.trim()) {
        return data.username;
      }
    }
  } catch {
    // Ignore read error
  }
  return null;
}

export async function verifyAndSaveUsername(rawUsername: string): Promise<string> {
  const user = requireSignedInUser();
  const validation = validateUsername(rawUsername);
  if (!validation.ok) {
    throw new Error(validation.error);
  }
  const { username: cleanName, key: newKey } = validation;
  const usernameRef = doc(db, 'usernames', newKey);
  const userRef = doc(db, 'users', user.uid);

  try {
    await runWithRetry(
      () =>
        runTransaction(db, async (tx) => {
          const [usernameSnap, userSnap] = await Promise.all([
            tx.get(usernameRef),
            tx.get(userRef),
          ]);

          if (usernameSnap.exists()) {
            const ownerUid = usernameSnap.data()?.uid;
            if (ownerUid && ownerUid !== user.uid) {
              throw new Error(`DUPLICATE_USERNAME:Username "${cleanName}" is already taken by another player. Please choose a different username.`);
            }
          }

          const prevData = userSnap.exists() ? userSnap.data() : null;
          const rawOldKey =
            typeof prevData?.usernameKey === 'string' && prevData.usernameKey
              ? prevData.usernameKey
              : typeof prevData?.username === 'string' && prevData.username
                ? normalizeUsernameKey(prevData.username)
                : null;

          let oldUsernameRef = null as ReturnType<typeof doc> | null;
          let shouldDeleteOld = false;
          if (rawOldKey && rawOldKey !== newKey && /^[a-z0-9](?:[a-z0-9_-]{0,22}[a-z0-9])$/.test(rawOldKey)) {
            oldUsernameRef = doc(db, 'usernames', rawOldKey);
            const oldSnap = await tx.get(oldUsernameRef);
            shouldDeleteOld = oldSnap.exists() && oldSnap.data()?.uid === user.uid;
          }

          tx.set(usernameRef, {
            uid: user.uid,
            updatedAt: serverTimestamp(),
          });

          if (oldUsernameRef && shouldDeleteOld) {
            tx.delete(oldUsernameRef);
          }

          if (userSnap.exists()) {
            tx.update(userRef, {
              username: cleanName,
              usernameKey: newKey,
              updatedAt: serverTimestamp(),
            });
          } else {
            tx.set(userRef, {
              uid: user.uid,
              username: cleanName,
              usernameKey: newKey,
              rating: 1200,
              peakRating: 1200,
              wins: 0,
              losses: 0,
              draws: 0,
              totalMatches: 0,
              winStreak: 0,
              bestWinStreak: 0,
              updatedAt: serverTimestamp(),
            });
          }
        }),
      {
        maxAttempts: 3,
        onRetry: async (_n, _m, kind) => reconnectFirestoreNetwork(kind === 'auth', true),
      },
    );

    return cleanName;
  } catch (error) {
    if (error instanceof Error && error.message.startsWith('DUPLICATE_USERNAME:')) {
      throw new Error(error.message.replace('DUPLICATE_USERNAME:', ''));
    }
    try {
      handleFirestoreError(error, OperationType.WRITE, `usernames/${newKey}`);
    } catch {
      const code = (error as { code?: string })?.code;
      if (code === 'permission-denied') {
        throw new Error('Could not save username due to account permissions. Please sign out and sign in again.');
      }
      if (code === 'unavailable' || code === 'deadline-exceeded') {
        throw new Error('You appear to be offline. Please reconnect to claim a unique username.');
      }
      throw new Error('Could not save username right now. Please try again.');
    }
  }
}

export async function getUserFullProfile(uid: string): Promise<UserProfileData | null> {
  try {
    const ref = doc(db, 'users', uid);
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const data = snap.data();
      const rating = typeof data.rating === 'number' ? data.rating : 1200;
      const peakRating = typeof data.peakRating === 'number' ? data.peakRating : rating;
      return {
        uid,
        username: typeof data.username === 'string' && data.username.trim() ? data.username : 'Commander',
        rating,
        peakRating,
        wins: typeof data.wins === 'number' ? data.wins : 0,
        losses: typeof data.losses === 'number' ? data.losses : 0,
        draws: typeof data.draws === 'number' ? data.draws : 0,
        totalMatches: typeof data.totalMatches === 'number' ? data.totalMatches : 0,
        winStreak: typeof data.winStreak === 'number' ? data.winStreak : 0,
        bestWinStreak: typeof data.bestWinStreak === 'number' ? data.bestWinStreak : 0,
        lastRatedRoomCode: data.lastRatedRoomCode,
        variantRatings:
          data.variantRatings && typeof data.variantRatings === 'object'
            ? (data.variantRatings as UserProfileData['variantRatings'])
            : undefined,
        dailyStreak: typeof data.dailyStreak === 'number' ? data.dailyStreak : 0,
        lastPlayedDate: typeof data.lastPlayedDate === 'string' ? data.lastPlayedDate : undefined,
        puzzlesSolved: typeof data.puzzlesSolved === 'number' ? data.puzzlesSolved : 0,
        puzzleStreak: typeof data.puzzleStreak === 'number' ? data.puzzleStreak : 0,
      };
    }
  } catch {
    // Ignore read error
  }
  return null;
}

export async function updateUserRatingOnMatchEnd(
  myUid: string,
  room: FirebaseRoomDoc,
  replayMeta?: { movesSan?: string[]; initialFen?: string },
): Promise<{
  delta: number;
  newRating: number;
  opponentName: string;
  opponentRating: number;
  alreadyProcessed: boolean;
  winStreak?: number;
  bestWinStreak?: number;
  dailyStreak?: number;
  kFactor?: number;
  variantRating?: number;
} | null> {
  if (room.status !== 'ended' || !room.winner) return null;
  const isHost = room.hostUid === myUid;
  const isGuest = room.guestUid === myUid;
  if (!isHost && !isGuest) return null;

  const isWhite = room.whiteUid === myUid;
  const myColor: PieceColor = isWhite ? 'w' : 'b';
  const outcome: MatchOutcome =
    room.winner === 'draw'
      ? 'draw'
      : room.winner === myColor
        ? 'win'
        : 'loss';

  const myPrevRating = isWhite
    ? (typeof room.whiteRating === 'number' ? room.whiteRating : 1200)
    : (typeof room.blackRating === 'number' ? room.blackRating : 1200);

  const oppPrevRating = isWhite
    ? (typeof room.blackRating === 'number' ? room.blackRating : 1200)
    : (typeof room.whiteRating === 'number' ? room.whiteRating : 1200);

  const oppName = isWhite ? (room.guestName || 'Opponent') : (room.hostName || 'Opponent');
  const userRef = doc(db, 'users', myUid);

  try {
    const res = await runWithRetry(
      () =>
        runTransaction(db, async (tx) => {
          const userSnap = await tx.get(userRef);
          const prevProfile = userSnap.exists() ? userSnap.data() : null;
          const currentTotal = prevProfile?.totalMatches ?? 0;
          const baseRating = typeof prevProfile?.rating === 'number' ? prevProfile.rating : myPrevRating;
          const kFactor = getKFactor(currentTotal, baseRating);
          const { delta, newRating } = calculateEloDelta(baseRating, oppPrevRating, outcome, kFactor);

          // Prevent duplicate processing on the same room and move count
          if (
            prevProfile?.lastRatedRoomCode === room.roomCode &&
            prevProfile?.lastMoveCount === room.moveCount
          ) {
            return {
              delta,
              newRating: prevProfile.rating ?? newRating,
              opponentName: oppName,
              opponentRating: oppPrevRating,
              alreadyProcessed: true,
              winStreak: prevProfile.winStreak ?? 0,
              bestWinStreak: prevProfile.bestWinStreak ?? 0,
              dailyStreak: prevProfile.dailyStreak ?? 0,
              kFactor,
            };
          }

          const currentWins = prevProfile?.wins ?? 0;
          const currentLosses = prevProfile?.losses ?? 0;
          const currentDraws = prevProfile?.draws ?? 0;
          const currentPeak = prevProfile?.peakRating ?? baseRating;
          const currentStreak = prevProfile?.winStreak ?? 0;
          const bestStreak = prevProfile?.bestWinStreak ?? 0;

          const nextWins = currentWins + (outcome === 'win' ? 1 : 0);
          const nextLosses = currentLosses + (outcome === 'loss' ? 1 : 0);
          const nextDraws = currentDraws + (outcome === 'draw' ? 1 : 0);
          const nextStreak = outcome === 'win' ? currentStreak + 1 : outcome === 'loss' ? 0 : currentStreak;
          const nextBestStreak = Math.max(bestStreak, nextStreak);
          const nextPeak = Math.max(currentPeak, newRating);

          const prevVariantMap =
            prevProfile?.variantRatings && typeof prevProfile.variantRatings === 'object'
              ? (prevProfile.variantRatings as Record<string, number>)
              : {};
          const prevVarRating =
            typeof prevVariantMap[room.gameVariant] === 'number' ? prevVariantMap[room.gameVariant] : 1200;
          const varDelta = calculateEloDelta(prevVarRating, oppPrevRating, outcome, kFactor);
          const nextVariantRatings = {
            ...prevVariantMap,
            [room.gameVariant]: varDelta.newRating,
          };

          const { dailyStreak, lastPlayedDate } = updateDailyStreak(
            typeof prevProfile?.lastPlayedDate === 'string' ? prevProfile.lastPlayedDate : undefined,
            typeof prevProfile?.dailyStreak === 'number' ? prevProfile.dailyStreak : 0,
          );

          const resolvedUsername = sanitizeNickname(
            typeof prevProfile?.username === 'string' && prevProfile.username
              ? prevProfile.username
              : (isWhite ? room.hostName : room.guestName) || 'Commander',
          );
          const resolvedKey = normalizeUsernameKey(resolvedUsername);

          tx.set(
            userRef,
            {
              uid: myUid,
              username: resolvedUsername,
              usernameKey: resolvedKey,
              rating: newRating,
              peakRating: nextPeak,
              wins: nextWins,
              losses: nextLosses,
              draws: nextDraws,
              totalMatches: currentTotal + 1,
              winStreak: nextStreak,
              bestWinStreak: nextBestStreak,
              lastRatedRoomCode: room.roomCode,
              lastMoveCount: room.moveCount,
              variantRatings: nextVariantRatings,
              dailyStreak,
              lastPlayedDate,
              updatedAt: serverTimestamp(),
            },
            { merge: true },
          );

          return {
            delta,
            newRating,
            opponentName: oppName,
            opponentRating: oppPrevRating,
            alreadyProcessed: false,
            winStreak: nextStreak,
            bestWinStreak: nextBestStreak,
            dailyStreak,
            kFactor,
            variantRating: varDelta.newRating,
          };
        }),
      {
        maxAttempts: 3,
        onRetry: async (_n, _m, kind) => reconnectFirestoreNetwork(kind === 'auth', true),
      },
    );

    if (!res.alreadyProcessed) {
      // Save match entry (with replay moves if available) to local history
      const historyItem: MatchHistoryEntry = {
        id: `${room.roomCode}_${Date.now()}`,
        timestamp: Date.now(),
        roomCode: room.roomCode,
        opponentName: oppName,
        opponentRating: oppPrevRating,
        myRatingBefore: myPrevRating,
        ratingDelta: res.delta,
        myRatingAfter: res.newRating,
        outcome,
        gameVariant: room.gameVariant,
        endReason: room.endReason,
        myColor,
        movesSan: replayMeta?.movesSan?.slice(0, 250),
        initialFen: replayMeta?.initialFen,
        timeControlSeconds: room.timeControlSeconds,
        incrementSeconds: room.incrementSeconds ?? 0,
      };
      const currentHistory = loadLocalMatchHistory();
      saveLocalMatchHistory([historyItem, ...currentHistory]);
    }

    return res;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${myUid}`);
  }
}

export async function getLeaderboard(limitCount = 10): Promise<Array<{ username: string; rating: number; wins: number; totalMatches: number; rankTier: string }>> {
  try {
    const usersRef = collection(db, 'users');
    const q = query(usersRef, orderBy('rating', 'desc'), limit(limitCount));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      const rating = typeof data.rating === 'number' ? data.rating : 1200;
      return {
        username: data.username || 'Commander',
        rating,
        wins: typeof data.wins === 'number' ? data.wins : 0,
        totalMatches: typeof data.totalMatches === 'number' ? data.totalMatches : 0,
        rankTier: getRankTier(rating).name,
      };
    });
  } catch {
    return [];
  }
}

export async function savePuzzleStatsToFirestore(puzzlesSolved: number, puzzleStreak: number): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return;
  try {
    await updateDoc(doc(db, 'users', user.uid), {
      puzzlesSolved: Math.max(0, Math.min(10000, Math.round(puzzlesSolved))),
      puzzleStreak: Math.max(0, Math.min(10000, Math.round(puzzleStreak))),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Ignore if profile doc doesn't exist yet or user is offline
  }
}
