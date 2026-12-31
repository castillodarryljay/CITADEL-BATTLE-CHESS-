import { Chess } from 'chess.js';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import { generateChess960Fen } from './chessVariants';
import { createInitialDamaState, serializeDamaState } from './damaEngine';
import {
  calculateEloDelta,
  getRankTier,
  loadLocalMatchHistory,
  saveLocalMatchHistory,
  type MatchHistoryEntry,
  type MatchOutcome,
  type UserProfileData,
} from './eloRating';
import type {
  FirebaseRoomDoc,
  GameVariant,
  PieceColor,
  TimeControlSeconds,
} from './types';

const ROOM_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_CODE_REGEX = /^[A-Z0-9]{6}$/;

export function sanitizeNickname(raw: string): string {
  const cleaned = raw.trim().replace(/\s+/g, ' ').slice(0, 24);
  return cleaned || 'Commander';
}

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

export async function createOnlineRoom(
  nickname: string,
  gameVariant: GameVariant,
  timeControlSeconds: TimeControlSeconds,
  userRating: number = 1200,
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
      const existing = await getDoc(ref);
      if (existing.exists()) continue;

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
        gameVariant,
        status: 'waiting',
        stateStr: initialState,
        turn: 'w',
        timeControlSeconds,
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
        rematchVotes: [],
        lastEmoteFrom: '',
        lastEmoteId: '',
        lastEmoteNonce: 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
        lastTurnAt: serverTimestamp(),
      });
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
): Promise<FirebaseRoomDoc> {
  const user = requireSignedInUser();
  const roomCode = rawCode.trim().toUpperCase();
  if (!ROOM_CODE_REGEX.test(roomCode)) {
    throw new Error('Room code must be 6 letters or numbers.');
  }
  const safeName = sanitizeNickname(nickname);
  const rating = Math.max(100, Math.min(4000, Math.round(userRating || 1200)));
  const ref = doc(db, 'rooms', roomCode);

  let snap;
  try {
    snap = await getDoc(ref);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `rooms/${roomCode}`);
  }
  if (!snap.exists()) {
    throw new Error(`Room ${roomCode} was not found.`);
  }
  const data = snap.data() as FirebaseRoomDoc;

  // Already a participant (reconnect / refresh)
  if (data.hostUid === user.uid || data.guestUid === user.uid) {
    return data;
  }

  if (data.status !== 'waiting' || data.guestUid !== '') {
    throw new Error(`Room ${roomCode} is already full or ended.`);
  }

  const hostRating = typeof data.hostRating === 'number' ? data.hostRating : 1200;

  try {
    await updateDoc(ref, {
      guestUid: user.uid,
      guestName: safeName,
      blackUid: user.uid,
      status: 'active',
      guestRating: rating,
      blackRating: rating,
      whiteRating: hostRating,
      updatedAt: serverTimestamp(),
      lastTurnAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `rooms/${roomCode}`);
  }

  return {
    ...data,
    guestUid: user.uid,
    guestName: safeName,
    blackUid: user.uid,
    guestRating: rating,
    blackRating: rating,
    whiteRating: hostRating,
    status: 'active',
  };
}

export async function findBattleMatchmaking(
  nickname: string,
  userRating: number,
  gameVariant: GameVariant,
  timeControlSeconds: TimeControlSeconds,
  maxRatingDiff: number = 150,
): Promise<{ roomCode: string; created: boolean; matchedHostRating?: number }> {
  const user = requireSignedInUser();
  const roomsRef = collection(db, 'rooms');
  const q = query(
    roomsRef,
    where('status', '==', 'waiting'),
    where('gameVariant', '==', gameVariant),
    where('timeControlSeconds', '==', timeControlSeconds),
    limit(20),
  );

  let docs;
  try {
    docs = await getDocs(q);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'rooms');
  }

  // Find the waiting room with the closest rating difference within maxRatingDiff
  let bestCandidate: { room: FirebaseRoomDoc; diff: number } | null = null;
  for (const d of docs.docs) {
    const data = d.data() as FirebaseRoomDoc;
    if (data.hostUid !== user.uid && data.guestUid === '') {
      const oppRating = typeof data.hostRating === 'number' ? data.hostRating : 1200;
      const diff = Math.abs(oppRating - userRating);
      if (diff <= maxRatingDiff) {
        if (!bestCandidate || diff < bestCandidate.diff) {
          bestCandidate = { room: data, diff };
        }
      }
    }
  }

  if (bestCandidate) {
    try {
      await joinOnlineRoom(bestCandidate.room.roomCode, nickname, userRating);
      return {
        roomCode: bestCandidate.room.roomCode,
        created: false,
        matchedHostRating: bestCandidate.room.hostRating ?? 1200,
      };
    } catch {
      // Race condition: another player joined first, proceed to fallback creation
    }
  }

  // No matched room in rating window; create a waiting room tagged with our rating
  const roomCode = await createOnlineRoom(nickname, gameVariant, timeControlSeconds, userRating);
  return { roomCode, created: true };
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
  },
): Promise<void> {
  requireSignedInUser();
  const ref = doc(db, 'rooms', room.roomCode);
  try {
    await updateDoc(ref, {
      stateStr: payload.stateStr,
      turn: payload.turn,
      whiteClockMs: Math.max(0, Math.min(900000, Math.round(payload.whiteClockMs))),
      blackClockMs: Math.max(0, Math.min(900000, Math.round(payload.blackClockMs))),
      whiteChecks: Math.max(0, Math.min(3, payload.whiteChecks)),
      blackChecks: Math.max(0, Math.min(3, payload.blackChecks)),
      moveCount: room.moveCount + 1,
      lastFrom: payload.lastFrom.slice(0, 8),
      lastTo: payload.lastTo.slice(0, 8),
      lastSan: payload.lastSan.slice(0, 40),
      lastPiece: payload.lastPiece.slice(0, 4),
      lastCaptured: (payload.lastCaptured ?? '').slice(0, 4),
      lastCapturedSquare: (payload.lastCapturedSquare ?? '').slice(0, 40),
      lastFlags: (payload.lastFlags ?? '').slice(0, 8),
      lastPromotion: (payload.lastPromotion ?? '').slice(0, 4),
      status: payload.status,
      winner: payload.winner,
      endReason: payload.endReason.slice(0, 32),
      drawOfferFrom: '',
      updatedAt: serverTimestamp(),
      lastTurnAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `rooms/${room.roomCode}`);
  }
}

export async function offerRoomDraw(room: FirebaseRoomDoc, myColor: PieceColor): Promise<void> {
  requireSignedInUser();
  const ref = doc(db, 'rooms', room.roomCode);
  try {
    await updateDoc(ref, {
      drawOfferFrom: myColor,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `rooms/${room.roomCode}`);
  }
}

export async function respondRoomDraw(room: FirebaseRoomDoc, accept: boolean): Promise<void> {
  requireSignedInUser();
  const ref = doc(db, 'rooms', room.roomCode);
  try {
    if (accept) {
      await updateDoc(ref, {
        drawOfferFrom: '',
        status: 'ended',
        winner: 'draw',
        endReason: 'agreement',
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        drawOfferFrom: '',
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `rooms/${room.roomCode}`);
  }
}

export async function resignRoom(room: FirebaseRoomDoc, myColor: PieceColor): Promise<void> {
  requireSignedInUser();
  const ref = doc(db, 'rooms', room.roomCode);
  const winner: PieceColor = myColor === 'w' ? 'b' : 'w';
  try {
    await updateDoc(ref, {
      status: 'ended',
      winner,
      endReason: 'resign',
      drawOfferFrom: '',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `rooms/${room.roomCode}`);
  }
}

export async function claimRoomTimeout(room: FirebaseRoomDoc): Promise<void> {
  requireSignedInUser();
  if (room.timeControlSeconds <= 0 || room.status !== 'active') return;
  const ref = doc(db, 'rooms', room.roomCode);
  const winner: PieceColor = room.turn === 'w' ? 'b' : 'w';
  try {
    await updateDoc(ref, {
      status: 'ended',
      winner,
      endReason: 'timeout',
      whiteClockMs: room.turn === 'w' ? 0 : room.whiteClockMs,
      blackClockMs: room.turn === 'b' ? 0 : room.blackClockMs,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `rooms/${room.roomCode}`);
  }
}

export async function sendRoomEmote(room: FirebaseRoomDoc, emoteId: string): Promise<void> {
  const user = requireSignedInUser();
  const ref = doc(db, 'rooms', room.roomCode);
  try {
    await updateDoc(ref, {
      lastEmoteFrom: user.uid,
      lastEmoteId: emoteId,
      lastEmoteNonce: (room.lastEmoteNonce ?? 0) + 1,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `rooms/${room.roomCode}`);
  }
}

export async function requestRoomRematch(room: FirebaseRoomDoc): Promise<void> {
  const user = requireSignedInUser();
  const ref = doc(db, 'rooms', room.roomCode);
  const votes = Array.isArray(room.rematchVotes) ? room.rematchVotes : [];
  if (votes.includes(user.uid)) return;

  try {
    if (votes.length === 0) {
      await updateDoc(ref, {
        rematchVotes: [user.uid],
        updatedAt: serverTimestamp(),
      });
    } else {
      const resetState = getInitialStateStrForVariant(room.gameVariant);
      const clockMs = room.timeControlSeconds * 1000;
      await updateDoc(ref, {
        rematchVotes: [],
        status: 'active',
        whiteUid: room.blackUid,
        blackUid: room.whiteUid,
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
  const safeName = sanitizeNickname(rawUsername);
  if (safeName.length < 2) {
    throw new Error('Username must be at least 2 characters.');
  }
  const lowerName = safeName.toLowerCase();

  const usernameRef = doc(db, 'usernames', lowerName);
  try {
    const existingSnap = await getDoc(usernameRef);
    if (existingSnap.exists()) {
      const ownerUid = existingSnap.data().uid;
      if (ownerUid !== user.uid) {
        throw new Error(`Username "${safeName}" is already taken by another player. Please choose a unique username.`);
      }
    }

    const userRef = doc(db, 'users', user.uid);
    const userSnap = await getDoc(userRef);
    if (userSnap.exists()) {
      const oldUsername = userSnap.data().username;
      if (oldUsername && typeof oldUsername === 'string') {
        const oldLower = oldUsername.toLowerCase();
        if (oldLower !== lowerName) {
          await deleteDoc(doc(db, 'usernames', oldLower)).catch(() => {});
        }
      }
    }

    await setDoc(usernameRef, { uid: user.uid, updatedAt: serverTimestamp() });
    await setDoc(
      userRef,
      {
        uid: user.uid,
        username: safeName,
        email: user.email ?? '',
        updatedAt: serverTimestamp(),
      },
      { merge: true },
    );

    return safeName;
  } catch (error) {
    if (error instanceof Error && error.message.includes('already taken')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, `usernames/${lowerName}`);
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
        username: data.username || 'Commander',
        email: data.email || '',
        rating,
        peakRating,
        wins: typeof data.wins === 'number' ? data.wins : 0,
        losses: typeof data.losses === 'number' ? data.losses : 0,
        draws: typeof data.draws === 'number' ? data.draws : 0,
        totalMatches: typeof data.totalMatches === 'number' ? data.totalMatches : 0,
        winStreak: typeof data.winStreak === 'number' ? data.winStreak : 0,
        bestWinStreak: typeof data.bestWinStreak === 'number' ? data.bestWinStreak : 0,
        lastRatedRoomCode: data.lastRatedRoomCode,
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
): Promise<{ delta: number; newRating: number; opponentName: string; opponentRating: number } | null> {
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

  const { delta, newRating } = calculateEloDelta(myPrevRating, oppPrevRating, outcome);

  // Update profile in Firestore
  const userRef = doc(db, 'users', myUid);
  try {
    const userSnap = await getDoc(userRef);
    const prevProfile = userSnap.exists() ? userSnap.data() : null;

    // Prevent duplicate processing on the same room and move count
    if (prevProfile?.lastRatedRoomCode === room.roomCode && prevProfile?.lastMoveCount === room.moveCount) {
      return { delta, newRating: prevProfile.rating ?? newRating, opponentName: oppName, opponentRating: oppPrevRating };
    }

    const currentWins = prevProfile?.wins ?? 0;
    const currentLosses = prevProfile?.losses ?? 0;
    const currentDraws = prevProfile?.draws ?? 0;
    const currentTotal = prevProfile?.totalMatches ?? 0;
    const currentPeak = prevProfile?.peakRating ?? myPrevRating;
    const currentStreak = prevProfile?.winStreak ?? 0;
    const bestStreak = prevProfile?.bestWinStreak ?? 0;

    const nextWins = currentWins + (outcome === 'win' ? 1 : 0);
    const nextLosses = currentLosses + (outcome === 'loss' ? 1 : 0);
    const nextDraws = currentDraws + (outcome === 'draw' ? 1 : 0);
    const nextStreak = outcome === 'win' ? currentStreak + 1 : outcome === 'loss' ? 0 : currentStreak;
    const nextBestStreak = Math.max(bestStreak, nextStreak);
    const nextPeak = Math.max(currentPeak, newRating);

    await setDoc(
      userRef,
      {
        uid: myUid,
        username: prevProfile?.username || (isWhite ? room.hostName : room.guestName) || 'Commander',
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
        updatedAt: serverTimestamp(),
      },
      { merge: true },
    );

    // Save match entry to local history
    const historyItem: MatchHistoryEntry = {
      id: `${room.roomCode}_${Date.now()}`,
      timestamp: Date.now(),
      roomCode: room.roomCode,
      opponentName: oppName,
      opponentRating: oppPrevRating,
      myRatingBefore: myPrevRating,
      ratingDelta: delta,
      myRatingAfter: newRating,
      outcome,
      gameVariant: room.gameVariant,
      endReason: room.endReason,
    };
    const currentHistory = loadLocalMatchHistory();
    saveLocalMatchHistory([historyItem, ...currentHistory]);

    return { delta, newRating, opponentName: oppName, opponentRating: oppPrevRating };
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
