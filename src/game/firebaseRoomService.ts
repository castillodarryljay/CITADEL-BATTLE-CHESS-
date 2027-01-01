import {
  collection,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType, reconnectFirestoreNetwork } from '../firebase';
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
import { runWithRetry } from './networkRetry';
import { buildPvpMatchKey, clampRating, resolvePvpRole } from './pvpEngine';
import { timestampToMs } from './pvpService';
import { hasServerClockCalibration, recordServerClockSample } from './serverClock';
import type { PvpRoomDoc } from './types';
import { normalizeUsernameKey, sanitizeNickname, validateUsername } from './usernameUtils';

function requireVerifiedUser() {
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Sign in with Google first to save your online profile.');
  }
  if (!user.emailVerified) {
    throw new Error('Your account email must be verified.');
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
    // Non-fatal fallback
  }
}

export async function getUserProfile(uid: string): Promise<string | null> {
  try {
    const snap = await getDoc(doc(db, 'users', uid));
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
  const user = requireVerifiedUser();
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
              throw new Error(
                `DUPLICATE_USERNAME:Username "${cleanName}" is already taken by another player. Please choose a different username.`,
              );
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
    const snap = await getDoc(doc(db, 'users', uid));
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
  room: PvpRoomDoc,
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
  const role = resolvePvpRole(room, myUid);
  if (!role.isParticipant) return null;

  const outcome: MatchOutcome =
    room.winner === 'draw'
      ? 'draw'
      : room.winner === role.myColor
        ? 'win'
        : 'loss';

  const myPrevRating = clampRating(role.myRating);
  const oppPrevRating = clampRating(role.oppRating);
  const oppName = role.oppName;
  const matchKey = buildPvpMatchKey(room);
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

          if (prevProfile?.lastRatedMatchKey === matchKey) {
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
              : role.myName || 'Commander',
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
              lastRatedMatchKey: matchKey,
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
      const historyItem: MatchHistoryEntry = {
        id: `${matchKey}_${Date.now()}`,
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
        myColor: role.myColor,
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

export async function getLeaderboard(
  limitCount = 10,
): Promise<Array<{ username: string; rating: number; wins: number; totalMatches: number; rankTier: string }>> {
  try {
    const q = query(collection(db, 'users'), orderBy('rating', 'desc'), limit(limitCount));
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
