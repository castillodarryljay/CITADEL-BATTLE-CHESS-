import {
  collection,
  deleteDoc,
  doc,
  getDocFromServer,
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
import {
  countQueueActivity,
  resolveMatchmakingServerNowMs,
  selectBestQueueMatch,
  shouldInitiateQueueClaim,
  type QueueActivitySummary,
  type QueueTicketCandidate,
} from './matchmaking';
import { classifyOnlineError, runWithRetry } from './networkRetry';
import {
  applyPvpMove,
  clampClockMs,
  clampRating,
  computeUpdatedPvpClocks,
  generatePvpRoomCode,
  getInitialStateStrForVariant,
  resolvePvpRole,
  ROOM_CODE_REGEX,
} from './pvpEngine';
import {
  getEstimatedServerNowMs,
  hasServerClockCalibration,
  recordServerClockSample,
} from './serverClock';
import type {
  GameVariant,
  MatchmakingTicketDoc,
  PieceColor,
  PieceType,
  PvpMoveDoc,
  PvpPresenceDoc,
  PvpRoomDoc,
  TimeControlSeconds,
  TimeIncrementSeconds,
} from './types';
import { sanitizeNickname } from './usernameUtils';

export function timestampToMs(val: unknown): number {
  if (val instanceof Timestamp) return val.toMillis();
  if (
    val &&
    typeof val === 'object' &&
    'toMillis' in val &&
    typeof (val as { toMillis: () => number }).toMillis === 'function'
  ) {
    return (val as { toMillis: () => number }).toMillis();
  }
  if (typeof val === 'number') return val;
  return Date.now();
}

function requireVerifiedUser() {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Sign in with Google first to play Online PvP.');
  }
  if (!user.emailVerified) {
    throw new Error('Your Google account email must be verified to join online matches.');
  }
  return user;
}

function buildInitialRoomFields(params: {
  roomCode: string;
  hostUid: string;
  hostName: string;
  hostRating: number;
  guestUid: string;
  guestName: string;
  guestRating: number;
  whiteUid: string;
  blackUid: string;
  whiteRating: number;
  blackRating: number;
  matchmaking: boolean;
  gameVariant: GameVariant;
  timeControlSeconds: TimeControlSeconds;
  incrementSeconds: TimeIncrementSeconds;
  status: 'waiting' | 'active';
}) {
  const initialStateStr = getInitialStateStrForVariant(params.gameVariant);
  const clockMs = params.timeControlSeconds * 1000;
  return {
    roomCode: params.roomCode,
    matchSeq: 1,
    hostUid: params.hostUid,
    hostName: params.hostName,
    hostRating: params.hostRating,
    guestUid: params.guestUid,
    guestName: params.guestName,
    guestRating: params.guestRating,
    whiteUid: params.whiteUid,
    blackUid: params.blackUid,
    whiteRating: params.whiteRating,
    blackRating: params.blackRating,
    matchmaking: params.matchmaking,
    gameVariant: params.gameVariant,
    timeControlSeconds: params.timeControlSeconds,
    incrementSeconds: params.incrementSeconds,
    status: params.status,
    initialStateStr,
    stateStr: initialStateStr,
    turn: 'w' as PieceColor,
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
    winner: '' as const,
    endReason: '',
    drawOfferFrom: '' as const,
    rematchVotes: [] as string[],
    lastEmoteFrom: '',
    lastEmoteId: '',
    lastEmoteNonce: 0,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    lastTurnAt: serverTimestamp(),
  };
}

export async function createPrivatePvpRoom(
  nickname: string,
  gameVariant: GameVariant,
  timeControlSeconds: TimeControlSeconds,
  userRating: number = 1200,
  incrementSeconds: TimeIncrementSeconds = 0,
): Promise<string> {
  const user = requireVerifiedUser();
  const safeName = sanitizeNickname(nickname);
  const rating = clampRating(userRating);
  const safeInc: TimeIncrementSeconds = timeControlSeconds > 0 ? incrementSeconds : 0;

  for (let attempt = 0; attempt < 5; attempt++) {
    const roomCode = generatePvpRoomCode();
    const ref = doc(db, 'pvpRooms', roomCode);
    try {
      const created = await runWithRetry(
        async () => {
          const existing = await getDocFromServer(ref);
          if (existing.exists()) return false;
          const tStart = Date.now();
          await setDoc(
            ref,
            buildInitialRoomFields({
              roomCode,
              hostUid: user.uid,
              hostName: safeName,
              hostRating: rating,
              guestUid: '',
              guestName: '',
              guestRating: 1200,
              whiteUid: user.uid,
              blackUid: '',
              whiteRating: rating,
              blackRating: 1200,
              matchmaking: false,
              gameVariant,
              timeControlSeconds,
              incrementSeconds: safeInc,
              status: 'waiting',
            }),
          );
          try {
            const snap = await getDocFromServer(ref);
            const tEnd = Date.now();
            const ts = snap.data()?.createdAt;
            if (ts) recordServerClockSample(timestampToMs(ts), tStart, tEnd);
          } catch {
            // Non-fatal clock calibration skip
          }
          return true;
        },
        {
          maxAttempts: 3,
          onRetry: async (_n, _m, kind) => reconnectFirestoreNetwork(kind === 'auth'),
        },
      );
      if (!created) continue;
      return roomCode;
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `pvpRooms/${roomCode}`);
    }
  }
  throw new Error('Could not generate a unique room code. Please try again.');
}

export async function joinPrivatePvpRoom(
  rawCode: string,
  nickname: string,
  userRating: number = 1200,
): Promise<PvpRoomDoc> {
  const user = requireVerifiedUser();
  const roomCode = rawCode.trim().toUpperCase();
  if (!ROOM_CODE_REGEX.test(roomCode)) {
    throw new Error('Room code must be 6 letters or numbers.');
  }
  const safeName = sanitizeNickname(nickname);
  const rating = clampRating(userRating);
  const ref = doc(db, 'pvpRooms', roomCode);

  try {
    const tStart = Date.now();
    const room = await runWithRetry(
      async () => {
        return await runTransaction(db, async (tx) => {
          const snap = await tx.get(ref);
          if (!snap.exists()) {
            throw new Error(`ROOM_NOT_FOUND:Room ${roomCode} was not found.`);
          }
          const data = snap.data() as PvpRoomDoc;

          // Reconnecting participant
          if (data.hostUid === user.uid || (data.guestUid !== '' && data.guestUid === user.uid)) {
            if (data.hostUid === user.uid && data.status === 'waiting') {
              throw new Error(
                'SELF_JOIN:You created this room — sign in with a different Google account on the second device to join.',
              );
            }
            return data;
          }

          if (data.status !== 'waiting' || data.guestUid !== '') {
            throw new Error(`ROOM_FULL:Room ${roomCode} is already full or ended.`);
          }

          tx.update(ref, {
            guestUid: user.uid,
            guestName: safeName,
            guestRating: rating,
            blackUid: user.uid,
            blackRating: rating,
            status: 'active',
            updatedAt: serverTimestamp(),
            lastTurnAt: serverTimestamp(),
          });

          return {
            ...data,
            guestUid: user.uid,
            guestName: safeName,
            guestRating: rating,
            blackUid: user.uid,
            blackRating: rating,
            status: 'active' as const,
          };
        });
      },
      {
        maxAttempts: 3,
        onRetry: async (_n, _m, kind) => reconnectFirestoreNetwork(kind === 'auth'),
      },
    );
    try {
      const freshSnap = await getDocFromServer(ref);
      const tEnd = Date.now();
      const ts = freshSnap.data()?.updatedAt;
      if (ts) recordServerClockSample(timestampToMs(ts), tStart, tEnd);
    } catch {
      // Non-fatal clock sample miss
    }
    return room;
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.startsWith('ROOM_NOT_FOUND:') ||
        error.message.startsWith('ROOM_FULL:') ||
        error.message.startsWith('SELF_JOIN:'))
    ) {
      throw new Error(error.message.split(':').slice(1).join(':'));
    }
    handleFirestoreError(error, OperationType.UPDATE, `pvpRooms/${roomCode}`);
  }
}

export async function deleteWaitingPvpRoom(roomCode: string): Promise<void> {
  if (!auth.currentUser) return;
  try {
    await deleteDoc(doc(db, 'pvpRooms', roomCode));
  } catch {
    // Non-fatal if already joined or removed
  }
}

export async function enterMatchmakingQueue(
  nickname: string,
  userRating: number,
  gameVariant: GameVariant,
  timeControlSeconds: TimeControlSeconds,
  incrementSeconds: TimeIncrementSeconds = 0,
): Promise<void> {
  const user = requireVerifiedUser();
  const safeName = sanitizeNickname(nickname);
  const rating = clampRating(userRating);
  const safeInc: TimeIncrementSeconds = timeControlSeconds > 0 ? incrementSeconds : 0;
  const ref = doc(db, 'matchmakingQueue', user.uid);

  try {
    await runWithRetry(
      async () => {
        try {
          await deleteDoc(ref);
        } catch {
          // Ignore if no previous ticket existed
        }
        const tStart = Date.now();
        await setDoc(ref, {
          uid: user.uid,
          username: safeName,
          rating,
          gameVariant,
          timeControlSeconds,
          incrementSeconds: safeInc,
          status: 'searching',
          matchedRoomCode: '',
          matchedWithUid: '',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        try {
          const snap = await getDocFromServer(ref);
          const tEnd = Date.now();
          const ts = snap.data()?.createdAt;
          if (ts) recordServerClockSample(timestampToMs(ts), tStart, tEnd);
        } catch {
          // Ignore non-fatal clock sample miss
        }
      },
      {
        maxAttempts: 3,
        onRetry: async (_n, _m, kind) => reconnectFirestoreNetwork(kind === 'auth'),
      },
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `matchmakingQueue/${user.uid}`);
  }
}

export async function heartbeatMatchmakingTicket(): Promise<void> {
  const user = auth.currentUser;
  if (!user) return;
  try {
    await updateDoc(doc(db, 'matchmakingQueue', user.uid), {
      status: 'searching',
      matchedRoomCode: '',
      matchedWithUid: '',
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Ignore if already matched or cancelled
  }
}

export async function leaveMatchmakingQueue(): Promise<void> {
  const user = auth.currentUser;
  if (!user) return;
  try {
    await deleteDoc(doc(db, 'matchmakingQueue', user.uid));
  } catch {
    // Ignore if already removed
  }
}

export function subscribeToMyQueueTicket(
  uid: string,
  onMatchedRoom: (roomCode: string) => void,
  onError: (err: Error) => void,
): Unsubscribe {
  const ref = doc(db, 'matchmakingQueue', uid);
  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) return;
      const ticket = snap.data() as MatchmakingTicketDoc;
      if (ticket.status === 'matched' && ROOM_CODE_REGEX.test(ticket.matchedRoomCode)) {
        onMatchedRoom(ticket.matchedRoomCode);
        void deleteDoc(ref).catch(() => {});
      }
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.GET, `matchmakingQueue/${uid}`);
      } catch (wrapped) {
        onError(wrapped instanceof Error ? wrapped : new Error(String(err)));
      }
    },
  );
}

export async function scanAndClaimQueueMatch(params: {
  gameVariant: GameVariant;
  timeControlSeconds: TimeControlSeconds;
  incrementSeconds: TimeIncrementSeconds;
  userRating: number;
  maxRatingDiff: number;
  forceBroadened?: boolean;
  localEnteredAtMs?: number;
}): Promise<{
  matchedRoomCode: string | null;
  queueActivity: QueueActivitySummary;
}> {
  const user = requireVerifiedUser();
  const queueCol = collection(db, 'matchmakingQueue');
  const q = query(queueCol, where('status', '==', 'searching'), limit(30));

  let docs;
  try {
    docs = await runWithRetry(
      () => getDocsFromServer(q),
      {
        maxAttempts: 2,
        onRetry: async (_n, _m, kind) => reconnectFirestoreNetwork(kind === 'auth'),
      },
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'matchmakingQueue');
  }
  const reqEnd = Date.now();

  const candidates: QueueTicketCandidate[] = docs.docs.map((d) => {
    const data = d.data() as MatchmakingTicketDoc;
    return {
      ticket: data,
      createdAtMs: timestampToMs(data.createdAt),
      updatedAtMs: timestampToMs(data.updatedAt),
    };
  });

  const myCand = candidates.find((c) => c.ticket.uid === user.uid);
  // If our ticket is not in the 'searching' list, check directly if another player already matched us
  if (!myCand) {
    try {
      const mySnap = await getDocFromServer(doc(db, 'matchmakingQueue', user.uid));
      if (mySnap.exists()) {
        const myData = mySnap.data() as MatchmakingTicketDoc;
        if (myData.status === 'matched' && ROOM_CODE_REGEX.test(myData.matchedRoomCode)) {
          const fallbackNow = resolveMatchmakingServerNowMs({
            estimatedServerNowMs: getEstimatedServerNowMs(),
            myTicketCreatedAtMs: timestampToMs(myData.createdAt),
            myTicketUpdatedAtMs: timestampToMs(myData.updatedAt),
            localSinceEnteredMs: params.localEnteredAtMs ? Math.max(0, reqEnd - params.localEnteredAtMs) : undefined,
          });
          return {
            matchedRoomCode: myData.matchedRoomCode,
            queueActivity: countQueueActivity(candidates, {
              myUid: user.uid,
              myRating: params.userRating,
              gameVariant: params.gameVariant,
              timeControlSeconds: params.timeControlSeconds,
              nowMs: fallbackNow,
            }),
          };
        }
      }
    } catch {
      // Non-fatal; continue queue evaluation
    }
  }

  // Anchor matchmaking age evaluation directly to our own Firestore server ticket without distorting global RTT clock calibration
  const localSinceEnteredMs = params.localEnteredAtMs ? Math.max(0, reqEnd - params.localEnteredAtMs) : undefined;
  const nowMs = resolveMatchmakingServerNowMs({
    estimatedServerNowMs: getEstimatedServerNowMs(),
    myTicketCreatedAtMs: myCand?.createdAtMs,
    myTicketUpdatedAtMs: myCand?.updatedAtMs,
    localSinceEnteredMs,
  });

  const queueActivity = countQueueActivity(candidates, {
    myUid: user.uid,
    myRating: params.userRating,
    gameVariant: params.gameVariant,
    timeControlSeconds: params.timeControlSeconds,
    nowMs,
  });

  const best = selectBestQueueMatch(candidates, {
    myUid: user.uid,
    myRating: params.userRating,
    gameVariant: params.gameVariant,
    timeControlSeconds: params.timeControlSeconds,
    myWindow: params.maxRatingDiff,
    nowMs,
  });

  if (!best) {
    return { matchedRoomCode: null, queueActivity };
  }

  const oppCand = candidates.find((c) => c.ticket.uid === best.ticket.uid);
  if (
    !params.forceBroadened &&
    myCand &&
    oppCand &&
    !shouldInitiateQueueClaim(myCand.createdAtMs, user.uid, oppCand.createdAtMs, best.ticket.uid)
  ) {
    return { matchedRoomCode: null, queueActivity };
  }

  const myTicketRef = doc(db, 'matchmakingQueue', user.uid);
  const oppTicketRef = doc(db, 'matchmakingQueue', best.ticket.uid);

  for (let attempt = 0; attempt < 3; attempt++) {
    const roomCode = generatePvpRoomCode();
    const roomRef = doc(db, 'pvpRooms', roomCode);
    try {
      const claimedRoomCode = await runTransaction(db, async (tx) => {
        const [mySnap, oppSnap, roomSnap] = await Promise.all([
          tx.get(myTicketRef),
          tx.get(oppTicketRef),
          tx.get(roomRef),
        ]);
        if (roomSnap.exists()) return 'COLLISION';
        if (!mySnap.exists()) return null;

        const myData = mySnap.data() as MatchmakingTicketDoc;

        // If another player already matched us (even after deleting their own ticket), follow that match
        if (myData.status === 'matched' && ROOM_CODE_REGEX.test(myData.matchedRoomCode)) {
          return myData.matchedRoomCode;
        }
        if (!oppSnap.exists()) return null;

        const oppData = oppSnap.data() as MatchmakingTicketDoc;
        if (myData.status !== 'searching' || oppData.status !== 'searching') {
          return null;
        }

        const myRating = clampRating(myData.rating);
        const oppRating = clampRating(oppData.rating);
        const safeInc: TimeIncrementSeconds = params.timeControlSeconds > 0 ? params.incrementSeconds : 0;

        // Longer-waiting opponent gets White, claimer gets Black
        tx.set(
          roomRef,
          buildInitialRoomFields({
            roomCode,
            hostUid: user.uid,
            hostName: sanitizeNickname(myData.username),
            hostRating: myRating,
            guestUid: oppData.uid,
            guestName: sanitizeNickname(oppData.username),
            guestRating: oppRating,
            whiteUid: oppData.uid,
            blackUid: user.uid,
            whiteRating: oppRating,
            blackRating: myRating,
            matchmaking: true,
            gameVariant: params.gameVariant,
            timeControlSeconds: params.timeControlSeconds,
            incrementSeconds: safeInc,
            status: 'active',
          }),
        );

        tx.update(oppTicketRef, {
          status: 'matched',
          matchedRoomCode: roomCode,
          matchedWithUid: user.uid,
          updatedAt: serverTimestamp(),
        });

        // Remove our own queue ticket atomically now that we hold roomCode directly
        tx.delete(myTicketRef);

        return roomCode;
      });

      if (claimedRoomCode === 'COLLISION') continue;
      if (claimedRoomCode) {
        return { matchedRoomCode: claimedRoomCode, queueActivity };
      }
      break;
    } catch (err) {
      const classified = classifyOnlineError(err);
      console.warn('Matchmaking claim failed:', classified.kind, classified.rawMessage);
      if (classified.kind === 'permission' || classified.kind === 'auth') {
        handleFirestoreError(err, OperationType.WRITE, `matchmakingQueue/${best.ticket.uid}`);
      }
      // Transient contention / network drop resolved on next scan tick or listener push
      break;
    }
  }

  return { matchedRoomCode: null, queueActivity };
}

export async function fetchPvpRoomFromServer(roomCode: string): Promise<PvpRoomDoc | null> {
  if (!auth.currentUser) return null;
  try {
    const snap = await getDocFromServer(doc(db, 'pvpRooms', roomCode));
    return snap.exists() ? (snap.data() as PvpRoomDoc) : null;
  } catch {
    return null;
  }
}

export async function fetchPvpMovesFromServer(roomCode: string): Promise<PvpMoveDoc[]> {
  if (!auth.currentUser) return [];
  try {
    const q = query(
      collection(db, 'pvpRooms', roomCode, 'moves'),
      orderBy('moveNumber', 'asc'),
      limit(1000),
    );
    const snap = await getDocsFromServer(q);
    return snap.docs.map((d) => d.data() as PvpMoveDoc);
  } catch {
    return [];
  }
}

export function subscribeToPvpSession(
  roomCode: string,
  callbacks: {
    onRoom: (room: PvpRoomDoc) => void;
    onRoomRemoved: () => void;
    onMoves: (moves: PvpMoveDoc[]) => void;
    onPresence: (seenByUid: Record<string, number>) => void;
    onError: (err: Error) => void;
  },
): Unsubscribe {
  const roomRef = doc(db, 'pvpRooms', roomCode);
  const movesQuery = query(
    collection(db, 'pvpRooms', roomCode, 'moves'),
    orderBy('moveNumber', 'asc'),
    limit(1000),
  );
  const presenceCol = collection(db, 'pvpRooms', roomCode, 'presence');

  let movesUnsub: Unsubscribe | null = null;
  let presenceUnsub: Unsubscribe | null = null;
  let subcollectionsStarted = false;
  let disposed = false;

  const startSubcollections = () => {
    if (subcollectionsStarted || disposed) return;
    subcollectionsStarted = true;

    movesUnsub = onSnapshot(
      movesQuery,
      (snap) => {
        if (disposed) return;
        callbacks.onMoves(snap.docs.map((d) => d.data() as PvpMoveDoc));
      },
      (err) => {
        console.warn('PvP moves stream notice:', err);
      },
    );

    presenceUnsub = onSnapshot(
      presenceCol,
      (snap) => {
        if (disposed) return;
        const seenMap: Record<string, number> = {};
        for (const d of snap.docs) {
          const p = d.data() as PvpPresenceDoc;
          if (p.uid && p.seenAt) {
            seenMap[p.uid] = timestampToMs(p.seenAt);
          }
        }
        callbacks.onPresence(seenMap);
      },
      (err) => {
        console.warn('PvP presence stream notice:', err);
      },
    );
  };

  const roomUnsub = onSnapshot(
    roomRef,
    (snap) => {
      if (disposed) return;
      if (!snap.exists()) {
        callbacks.onRoomRemoved();
        return;
      }
      const room = snap.data() as PvpRoomDoc;
      callbacks.onRoom(room);
      if (room.status !== 'waiting') {
        startSubcollections();
      }
    },
    (error) => {
      if (disposed) return;
      try {
        handleFirestoreError(error, OperationType.GET, `pvpRooms/${roomCode}`);
      } catch (wrapped) {
        callbacks.onError(wrapped instanceof Error ? wrapped : new Error(String(error)));
      }
    },
  );

  return () => {
    disposed = true;
    roomUnsub();
    movesUnsub?.();
    presenceUnsub?.();
  };
}

export interface SubmitPvpMoveResult {
  status: 'committed' | 'already_committed';
  moveCount: number;
}

export async function submitPvpMove(
  roomCode: string,
  expectedMoveCount: number,
  move: { from: string; to: string; promotion?: PieceType },
  onRetry?: (attempt: number, maxAttempts: number) => void,
): Promise<SubmitPvpMoveResult> {
  const user = requireVerifiedUser();
  const roomRef = doc(db, 'pvpRooms', roomCode);
  let pendingLogWrite: { docId: string; payload: Omit<PvpMoveDoc, 'createdAt'> } | null = null;

  const runMoveTx = async (): Promise<SubmitPvpMoveResult> => {
    pendingLogWrite = null;
    return await runTransaction(db, async (tx) => {
      const snap = await tx.get(roomRef);
      if (!snap.exists()) {
        throw new Error('ROOM_CLOSED:Match room no longer exists.');
      }
      const fresh = snap.data() as PvpRoomDoc;

      // Idempotency recovery if a mobile packet drop swallowed our own ACK
      if (
        fresh.moveCount === expectedMoveCount + 1 &&
        fresh.lastFrom === move.from &&
        fresh.lastTo === move.to
      ) {
        return { status: 'already_committed' as const, moveCount: fresh.moveCount };
      }

      if (fresh.status !== 'active') {
        throw new Error('MATCH_ENDED:This match has already ended.');
      }

      const role = resolvePvpRole(fresh, user.uid);
      if (!role.isParticipant) {
        throw new Error('ROOM_CLOSED:You are not a participant in this room.');
      }

      if (fresh.turn !== role.myColor || fresh.moveCount !== expectedMoveCount) {
        throw new Error('STALE_TURN:Board updated — please wait for your turn.');
      }

      if (fresh.moveCount >= 1000) {
        throw new Error('MATCH_ENDED:Maximum move limit reached.');
      }

      const nextMoveNumber = fresh.moveCount + 1;
      const moveRes = applyPvpMove({
        gameVariant: fresh.gameVariant,
        currentStateStr: fresh.stateStr,
        currentTurn: fresh.turn,
        whiteChecks: fresh.whiteChecks,
        blackChecks: fresh.blackChecks,
        moveNumber: nextMoveNumber,
        from: move.from,
        to: move.to,
        promotion: move.promotion,
      });

      if (!moveRes.ok) {
        throw new Error(`STALE_TURN:${moveRes.reason}`);
      }

      const rawElapsed = getEstimatedServerNowMs() - timestampToMs(fresh.lastTurnAt);
      const clocks = computeUpdatedPvpClocks({
        timeControlSeconds: fresh.timeControlSeconds,
        incrementSeconds: fresh.incrementSeconds ?? 0,
        turnBefore: fresh.turn,
        turnAfter: moveRes.nextTurn,
        whiteClockMs: fresh.whiteClockMs,
        blackClockMs: fresh.blackClockMs,
        elapsedMs: rawElapsed,
      });

      const safeFrom = moveRes.payload.from.slice(0, 8);
      const safeTo = moveRes.payload.to.slice(0, 8);
      const safeSan = moveRes.payload.san.slice(0, 40);
      const safePiece = moveRes.payload.piece.slice(0, 4);
      const safeCaptured = (moveRes.payload.captured ?? '').slice(0, 4);
      const safeCapturedSq = (moveRes.payload.capturedSquare ?? '').slice(0, 40);
      const safeFlags = (moveRes.payload.flags ?? '').slice(0, 8);
      const safePromotion = (moveRes.payload.promotion ?? '').slice(0, 4);
      const safeEndReason = (moveRes.outcome?.reason ?? '').slice(0, 32);

      tx.update(roomRef, {
        stateStr: moveRes.nextStateStr,
        turn: moveRes.nextTurn,
        whiteClockMs: clocks.whiteClockMs,
        blackClockMs: clocks.blackClockMs,
        whiteChecks: moveRes.whiteChecks,
        blackChecks: moveRes.blackChecks,
        moveCount: nextMoveNumber,
        lastFrom: safeFrom,
        lastTo: safeTo,
        lastSan: safeSan,
        lastPiece: safePiece,
        lastCaptured: safeCaptured,
        lastCapturedSquare: safeCapturedSq,
        lastFlags: safeFlags,
        lastPromotion: safePromotion,
        status: moveRes.outcome ? 'ended' : 'active',
        winner: moveRes.outcome ? moveRes.outcome.winner : '',
        endReason: safeEndReason,
        drawOfferFrom: '',
        updatedAt: serverTimestamp(),
        lastTurnAt: serverTimestamp(),
      });

      pendingLogWrite = {
        docId: `${fresh.matchSeq}_${nextMoveNumber}`,
        payload: {
          roomCode,
          matchSeq: fresh.matchSeq,
          moveNumber: nextMoveNumber,
          authorUid: user.uid,
          color: role.myColor,
          from: safeFrom,
          to: safeTo,
          piece: safePiece,
          san: safeSan,
          flags: safeFlags,
          captured: safeCaptured,
          capturedSquare: safeCapturedSq,
          promotion: safePromotion,
          stateStrAfter: moveRes.nextStateStr,
          turnAfter: moveRes.nextTurn,
          whiteChecks: moveRes.whiteChecks,
          blackChecks: moveRes.blackChecks,
          whiteClockMs: clocks.whiteClockMs,
          blackClockMs: clocks.blackClockMs,
        },
      };

      return { status: 'committed' as const, moveCount: nextMoveNumber };
    });
  };

  let result: SubmitPvpMoveResult;
  try {
    result = await runWithRetry(runMoveTx, {
      maxAttempts: 4,
      onRetry: async (attempt, max, kind) => {
        onRetry?.(attempt, max);
        await reconnectFirestoreNetwork(kind === 'auth');
      },
    });
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.startsWith('STALE_TURN:') ||
        error.message.startsWith('MATCH_ENDED:') ||
        error.message.startsWith('ROOM_CLOSED:'))
    ) {
      throw error;
    }

    // One transparent auth-refresh recovery pass if permission-denied occurred on stale mobile token
    if (classifyOnlineError(error).kind === 'permission') {
      try {
        await reconnectFirestoreNetwork(true);
        result = await runMoveTx();
      } catch (recoveryErr) {
        if (
          recoveryErr instanceof Error &&
          (recoveryErr.message.startsWith('STALE_TURN:') ||
            recoveryErr.message.startsWith('MATCH_ENDED:') ||
            recoveryErr.message.startsWith('ROOM_CLOSED:'))
        ) {
          throw recoveryErr;
        }
        handleFirestoreError(recoveryErr, OperationType.UPDATE, `pvpRooms/${roomCode}`);
      }
    } else {
      handleFirestoreError(error, OperationType.UPDATE, `pvpRooms/${roomCode}`);
    }
  }

  // Persist optional replay log asynchronously after the room move commits cleanly
  if (result.status === 'committed' && pendingLogWrite) {
    const log = pendingLogWrite as { docId: string; payload: Omit<PvpMoveDoc, 'createdAt'> };
    const moveDocRef = doc(db, 'pvpRooms', roomCode, 'moves', log.docId);
    void setDoc(moveDocRef, {
      ...log.payload,
      createdAt: serverTimestamp(),
    }).catch((err) => {
      console.warn('Move history log write skipped:', err);
    });
  }

  return result;
}

export async function sendPvpPresence(roomCode: string, color: PieceColor): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return;
  const presenceRef = doc(db, 'pvpRooms', roomCode, 'presence', user.uid);
  try {
    const tStart = Date.now();
    await setDoc(presenceRef, {
      uid: user.uid,
      roomCode,
      color,
      seenAt: serverTimestamp(),
    });
    if (!hasServerClockCalibration()) {
      const snap = await getDocFromServer(presenceRef);
      const tEnd = Date.now();
      const ts = snap.data()?.seenAt;
      if (ts) recordServerClockSample(timestampToMs(ts), tStart, tEnd);
    }
  } catch (err) {
    console.warn('PvP presence ping failed:', err);
  }
}

export async function offerPvpDraw(roomCode: string): Promise<void> {
  const user = requireVerifiedUser();
  const ref = doc(db, 'pvpRooms', roomCode);
  try {
    await runWithRetry(
      () =>
        runTransaction(db, async (tx) => {
          const snap = await tx.get(ref);
          if (!snap.exists()) return;
          const fresh = snap.data() as PvpRoomDoc;
          if (fresh.status !== 'active' || fresh.drawOfferFrom !== '') return;
          const role = resolvePvpRole(fresh, user.uid);
          if (!role.isParticipant) return;
          tx.update(ref, {
            drawOfferFrom: role.myColor,
            updatedAt: serverTimestamp(),
          });
        }),
      {
        maxAttempts: 3,
        onRetry: async (_n, _m, kind) => reconnectFirestoreNetwork(kind === 'auth'),
      },
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `pvpRooms/${roomCode}`);
  }
}

export async function respondPvpDraw(roomCode: string, accept: boolean): Promise<void> {
  const user = requireVerifiedUser();
  const ref = doc(db, 'pvpRooms', roomCode);
  try {
    await runWithRetry(
      () =>
        runTransaction(db, async (tx) => {
          const snap = await tx.get(ref);
          if (!snap.exists()) return;
          const fresh = snap.data() as PvpRoomDoc;
          const role = resolvePvpRole(fresh, user.uid);
          if (
            !role.isParticipant ||
            fresh.status !== 'active' ||
            fresh.drawOfferFrom === '' ||
            fresh.drawOfferFrom === role.myColor
          ) {
            return;
          }
          tx.update(
            ref,
            accept
              ? {
                  drawOfferFrom: '',
                  status: 'ended',
                  winner: 'draw',
                  endReason: 'agreement',
                  updatedAt: serverTimestamp(),
                }
              : {
                  drawOfferFrom: '',
                  updatedAt: serverTimestamp(),
                },
          );
        }),
      {
        maxAttempts: 3,
        onRetry: async (_n, _m, kind) => reconnectFirestoreNetwork(kind === 'auth'),
      },
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `pvpRooms/${roomCode}`);
  }
}

export async function resignPvpMatch(roomCode: string): Promise<void> {
  const user = requireVerifiedUser();
  const ref = doc(db, 'pvpRooms', roomCode);
  try {
    await runWithRetry(
      () =>
        runTransaction(db, async (tx) => {
          const snap = await tx.get(ref);
          if (!snap.exists()) return;
          const fresh = snap.data() as PvpRoomDoc;
          if (fresh.status !== 'active') return;
          const role = resolvePvpRole(fresh, user.uid);
          if (!role.isParticipant) return;
          const winner: PieceColor = role.myColor === 'w' ? 'b' : 'w';
          tx.update(ref, {
            status: 'ended',
            winner,
            endReason: 'resign',
            drawOfferFrom: '',
            updatedAt: serverTimestamp(),
          });
        }),
      {
        maxAttempts: 3,
        onRetry: async (_n, _m, kind) => reconnectFirestoreNetwork(kind === 'auth'),
      },
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `pvpRooms/${roomCode}`);
  }
}

async function ensurePresenceClockCalibration(roomCode: string, uid: string): Promise<boolean> {
  if (hasServerClockCalibration()) return true;
  try {
    const pRef = doc(db, 'pvpRooms', roomCode, 'presence', uid);
    const tStart = Date.now();
    const pSnap = await getDocFromServer(pRef);
    const tEnd = Date.now();
    const seenAt = pSnap.data()?.seenAt;
    if (seenAt) {
      recordServerClockSample(timestampToMs(seenAt), tStart, tEnd);
    }
  } catch {
    // Non-fatal calibration skip
  }
  return hasServerClockCalibration();
}

export async function claimPvpTimeout(roomCode: string): Promise<void> {
  const user = requireVerifiedUser();
  if (!(await ensurePresenceClockCalibration(roomCode, user.uid))) {
    return;
  }

  const ref = doc(db, 'pvpRooms', roomCode);
  try {
    await runWithRetry(
      () =>
        runTransaction(db, async (tx) => {
          const snap = await tx.get(ref);
          if (!snap.exists()) return;
          const fresh = snap.data() as PvpRoomDoc;
          if (fresh.status !== 'active' || fresh.timeControlSeconds <= 0) return;
          const role = resolvePvpRole(fresh, user.uid);
          if (!role.isParticipant) return;

          const elapsedMs = Math.max(0, getEstimatedServerNowMs() - timestampToMs(fresh.lastTurnAt));
          const activeClock = fresh.turn === 'w' ? fresh.whiteClockMs : fresh.blackClockMs;
          // Require full clock expiry (+1000ms buffer) so server rule (activeClock - 3000) never rejects due to RTT jitter
          if (activeClock - elapsedMs > -1000) return;

          const winner: PieceColor = fresh.turn === 'w' ? 'b' : 'w';
          tx.update(ref, {
            status: 'ended',
            winner,
            endReason: 'timeout',
            whiteClockMs: fresh.turn === 'w' ? 0 : clampClockMs(fresh.whiteClockMs),
            blackClockMs: fresh.turn === 'b' ? 0 : clampClockMs(fresh.blackClockMs),
            updatedAt: serverTimestamp(),
          });
        }),
      {
        maxAttempts: 3,
        onRetry: async (_n, _m, kind) => reconnectFirestoreNetwork(kind === 'auth'),
      },
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `pvpRooms/${roomCode}`);
  }
}

export async function claimPvpDisconnect(
  roomCode: string,
): Promise<{ claimed: boolean; reason?: 'not_active' | 'opponent_online' | 'uncalibrated'; seenAtMs?: number }> {
  const user = requireVerifiedUser();
  if (!(await ensurePresenceClockCalibration(roomCode, user.uid))) {
    return { claimed: false, reason: 'uncalibrated' };
  }
  const ref = doc(db, 'pvpRooms', roomCode);
  try {
    return await runWithRetry(
      () =>
        runTransaction(db, async (tx) => {
          const snap = await tx.get(ref);
          if (!snap.exists()) return { claimed: false, reason: 'not_active' as const };
          const fresh = snap.data() as PvpRoomDoc;
          if (fresh.status !== 'active') return { claimed: false, reason: 'not_active' as const };
          const role = resolvePvpRole(fresh, user.uid);
          if (!role.isParticipant || !role.oppUid) {
            return { claimed: false, reason: 'not_active' as const };
          }

          const oppPresenceRef = doc(db, 'pvpRooms', roomCode, 'presence', role.oppUid);
          const oppPresenceSnap = await tx.get(oppPresenceRef);
          const seenAtMs = oppPresenceSnap.exists()
            ? timestampToMs(oppPresenceSnap.data()?.seenAt)
            : timestampToMs(fresh.lastTurnAt);
          const serverElapsedMs = getEstimatedServerNowMs() - seenAtMs;

          // Match firestore.rules duration.value(45, 's') with +1s safety buffer to prevent permission-denied
          if (serverElapsedMs < 46_000) {
            return { claimed: false, reason: 'opponent_online' as const, seenAtMs };
          }

          tx.update(ref, {
            status: 'ended',
            winner: role.myColor,
            endReason: 'disconnect',
            updatedAt: serverTimestamp(),
          });
          return { claimed: true };
        }),
      {
        maxAttempts: 3,
        onRetry: async (_n, _m, kind) => reconnectFirestoreNetwork(kind === 'auth'),
      },
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `pvpRooms/${roomCode}`);
  }
}

export async function sendPvpEmote(room: PvpRoomDoc, emoteId: string): Promise<void> {
  const user = requireVerifiedUser();
  const ref = doc(db, 'pvpRooms', room.roomCode);
  try {
    await runWithRetry(
      () =>
        runTransaction(db, async (tx) => {
          const snap = await tx.get(ref);
          if (!snap.exists()) return;
          const fresh = snap.data() as PvpRoomDoc;
          if (fresh.status !== 'active' && fresh.status !== 'ended') return;
          tx.update(ref, {
            lastEmoteFrom: user.uid,
            lastEmoteId: emoteId,
            lastEmoteNonce: (fresh.lastEmoteNonce ?? 0) + 1,
            updatedAt: serverTimestamp(),
          });
        }),
      {
        maxAttempts: 2,
        onRetry: async (_n, _m, kind) => reconnectFirestoreNetwork(kind === 'auth'),
      },
    );
  } catch {
    // Non-fatal emote send drop
  }
}

export async function requestPvpRematch(roomCode: string): Promise<void> {
  const user = requireVerifiedUser();
  const ref = doc(db, 'pvpRooms', roomCode);
  try {
    await runWithRetry(
      () =>
        runTransaction(db, async (tx) => {
          const snap = await tx.get(ref);
          if (!snap.exists()) return;
          const fresh = snap.data() as PvpRoomDoc;
          if (fresh.status !== 'ended' || !fresh.guestUid || fresh.matchSeq >= 1000) return;
          const role = resolvePvpRole(fresh, user.uid);
          if (!role.isParticipant) return;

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
            tx.update(ref, {
              rematchVotes: [],
              matchSeq: fresh.matchSeq + 1,
              status: 'active',
              whiteUid: fresh.blackUid,
              blackUid: fresh.whiteUid,
              whiteRating: clampRating(fresh.blackRating),
              blackRating: clampRating(fresh.whiteRating),
              initialStateStr: resetState,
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
              updatedAt: serverTimestamp(),
              lastTurnAt: serverTimestamp(),
            });
          }
        }),
      {
        maxAttempts: 3,
        onRetry: async (_n, _m, kind) => reconnectFirestoreNetwork(kind === 'auth'),
      },
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `pvpRooms/${roomCode}`);
  }
}
