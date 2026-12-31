import { Chess } from 'chess.js';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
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
): Promise<string> {
  const user = requireSignedInUser();
  const safeName = sanitizeNickname(nickname);
  const initialState = getInitialStateStrForVariant(gameVariant);
  const clockMs = timeControlSeconds * 1000;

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
): Promise<FirebaseRoomDoc> {
  const user = requireSignedInUser();
  const roomCode = rawCode.trim().toUpperCase();
  if (!ROOM_CODE_REGEX.test(roomCode)) {
    throw new Error('Room code must be 6 letters or numbers.');
  }
  const safeName = sanitizeNickname(nickname);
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

  try {
    await updateDoc(ref, {
      guestUid: user.uid,
      guestName: safeName,
      blackUid: user.uid,
      status: 'active',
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
    status: 'active',
  };
}

export async function findOrCreateQuickMatch(
  nickname: string,
  gameVariant: GameVariant,
  timeControlSeconds: TimeControlSeconds,
): Promise<{ roomCode: string; created: boolean }> {
  const user = requireSignedInUser();
  const roomsRef = collection(db, 'rooms');
  const q = query(
    roomsRef,
    where('status', '==', 'waiting'),
    where('gameVariant', '==', gameVariant),
    where('timeControlSeconds', '==', timeControlSeconds),
    limit(10),
  );

  let docs;
  try {
    docs = await getDocs(q);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'rooms');
  }

  for (const d of docs.docs) {
    const data = d.data() as FirebaseRoomDoc;
    if (data.hostUid !== user.uid && data.guestUid === '') {
      try {
        await joinOnlineRoom(data.roomCode, nickname);
        return { roomCode: data.roomCode, created: false };
      } catch {
        // Race condition: someone else joined first, try next waiting room
      }
    }
  }

  const roomCode = await createOnlineRoom(nickname, gameVariant, timeControlSeconds);
  return { roomCode, created: true };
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
