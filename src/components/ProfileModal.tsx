import { useEffect, useState } from 'react';
import {
  Award,
  Check,
  Edit2,
  Flame,
  Globe,
  History,
  LogIn,
  Medal,
  Play,
  Sparkles,
  Swords,
  TrendingUp,
  Trophy,
  X,
} from 'lucide-react';
import {
  getKFactor,
  getRankTier,
  getVariantRating,
  isProvisional,
  loadLocalMatchHistory,
  type MatchHistoryEntry,
  type UserProfileData,
} from '../game/eloRating';
import { getAchievements } from '../game/progression';
import { getLeaderboard } from '../game/firebaseRoomService';
import { USERNAME_MAX_LENGTH, validateUsername } from '../game/usernameUtils';
import type { GameVariant } from '../game/types';

interface ProfileModalProps {
  userProfile: UserProfileData;
  userEmail: string | null;
  puzzlesSolved?: number;
  onReviewMatch?: (entry: MatchHistoryEntry) => void;
  onUpdateUsername: (newName: string) => Promise<void>;
  onSignIn?: () => void;
  onClose: () => void;
}

interface LeaderboardEntry {
  username: string;
  rating: number;
  wins: number;
  totalMatches: number;
  rankTier: string;
}

export function ProfileModal({
  userProfile,
  userEmail,
  puzzlesSolved = 0,
  onReviewMatch,
  onUpdateUsername,
  onSignIn,
  onClose,
}: ProfileModalProps) {
  const [tab, setTab] = useState<'stats' | 'history' | 'leaderboard'>('stats');
  const [isEditingName, setIsEditingName] = useState(false);
  const [editName, setEditName] = useState(userProfile.username);
  const [savingName, setSavingName] = useState(false);
  const [nameError, setNameError] = useState<string | null>(null);
  const [nameSuccess, setNameSuccess] = useState(false);

  const [matchHistory, setMatchHistory] = useState<MatchHistoryEntry[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [loadingLeaderboard, setLoadingLeaderboard] = useState(false);

  const rank = getRankTier(userProfile.rating);
  const isSignedIn = Boolean(userEmail);

  useEffect(() => {
    setMatchHistory(loadLocalMatchHistory());
  }, []);

  useEffect(() => {
    setEditName(userProfile.username);
  }, [userProfile.username]);

  useEffect(() => {
    if (tab === 'leaderboard') {
      setLoadingLeaderboard(true);
      getLeaderboard(15)
        .then((data) => {
          setLeaderboard(data);
          setLoadingLeaderboard(false);
        })
        .catch(() => setLoadingLeaderboard(false));
    }
  }, [tab]);

  const handleSaveName = async () => {
    const check = validateUsername(editName);
    if (!check.ok) {
      setNameError(check.error);
      return;
    }
    setSavingName(true);
    setNameError(null);
    try {
      await onUpdateUsername(check.username);
      setIsEditingName(false);
      setNameSuccess(true);
      window.setTimeout(() => setNameSuccess(false), 2500);
    } catch (err) {
      setNameError(err instanceof Error ? err.message : 'Could not save username.');
    } finally {
      setSavingName(false);
    }
  };

  const winRate =
    userProfile.totalMatches > 0
      ? Math.round((userProfile.wins / userProfile.totalMatches) * 100)
      : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6"
      style={{ background: 'rgba(12, 8, 7, 0.86)' }}
      role="dialog"
      aria-modal="true"
      aria-label="Commander Profile & Battle Points"
    >
      <div className="panel-stone rounded-2xl w-full max-w-xl max-h-[92dvh] flex flex-col shadow-2xl overflow-hidden text-stone-100 border border-amber-500/30">
        {/* Header Banner */}
        <div className="relative px-3.5 sm:px-5 py-3 sm:py-4 border-b border-amber-500/20 bg-gradient-to-r from-stone-950 via-stone-900 to-stone-950 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <div
              className="w-10 h-10 sm:w-11 sm:h-11 rounded-xl flex items-center justify-center border-2 shadow-lg text-lg sm:text-xl shrink-0"
              style={{
                borderColor: rank.accentHex,
                backgroundColor: 'rgba(20, 14, 12, 0.9)',
                boxShadow: `0 0 16px ${rank.accentHex}40`,
              }}
            >
              <span>{rank.badge}</span>
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <h2 className="font-display text-sm sm:text-lg font-bold text-amber-100 tracking-wide truncate">
                  Commander Profile
                </h2>
                <span className="text-stone-600 hidden sm:inline" aria-hidden="true">·</span>
                <span
                  className="text-[11px] font-bold tracking-wide shrink-0"
                  style={{ color: rank.accentHex }}
                >
                  {rank.name}
                </span>
              </div>
              <p className="text-[10px] sm:text-[11px] text-stone-400 truncate">
                Official Chess Elo Rating &amp; Online Battle Points
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close profile"
            className="p-1.5 rounded-lg text-stone-400 hover:text-amber-100 hover:bg-stone-800/80 cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Commander Identity Card */}
        <div className="p-3 sm:p-4 bg-stone-950/60 border-b border-amber-500/15 shrink-0 space-y-2.5 sm:space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            {/* Username Section */}
            <div className="flex-1 min-w-[180px]">
              {isEditingName ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleSaveName();
                  }}
                  className="space-y-1.5"
                >
                  <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                    <input
                      type="text"
                      maxLength={USERNAME_MAX_LENGTH}
                      value={editName}
                      onChange={(e) => {
                        setEditName(e.target.value);
                        if (nameError) setNameError(null);
                      }}
                      placeholder="Enter unique username"
                      aria-label="Edit unique username"
                      autoFocus
                      className="bg-stone-900 border border-amber-500/50 rounded-lg px-2.5 py-1.5 text-sm text-amber-100 focus:outline-none focus:border-amber-400 flex-1 min-w-[140px]"
                    />
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="submit"
                        disabled={savingName}
                        className="btn-primary-gold px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer disabled:opacity-50"
                      >
                        {savingName ? 'Checking...' : 'Save'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setIsEditingName(false);
                          setEditName(userProfile.username);
                          setNameError(null);
                        }}
                        className="btn-secondary-iron px-2.5 py-1.5 rounded-lg text-xs cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                  {nameError && (
                    <p className="text-[11px] text-rose-400 font-medium" role="alert">
                      {nameError}
                    </p>
                  )}
                </form>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-display text-base sm:text-lg font-extrabold text-stone-100 tracking-wide truncate max-w-full">
                    {userProfile.username}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setEditName(userProfile.username);
                      setNameError(null);
                      setIsEditingName(true);
                    }}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md border border-amber-500/30 text-[10px] font-semibold text-amber-300 hover:text-amber-100 hover:bg-stone-800/70 cursor-pointer"
                    aria-label="Edit username"
                    title="Edit unique username"
                  >
                    <Edit2 className="w-3 h-3" />
                    Edit
                  </button>
                  {nameSuccess && (
                    <span className="text-[11px] text-emerald-400 inline-flex items-center gap-1 font-semibold">
                      <Check className="w-3 h-3" /> Saved
                    </span>
                  )}
                </div>
              )}
              <div className="text-[11px] text-stone-400 mt-0.5">
                {isSignedIn ? (
                  <span className="text-emerald-300/90">Verified Commander · Unique Online Name</span>
                ) : (
                  <span className="text-amber-300/80">Local Commander (Sign in to claim online &amp; sync points)</span>
                )}
              </div>
            </div>

            {/* Battle Points Hero Badge */}
            <div className="flex items-baseline gap-1.5 px-3 py-1 sm:px-3.5 sm:py-1.5 rounded-xl bg-stone-900/90 border border-amber-500/30 shadow-inner shrink-0">
              <span className="text-[10px] uppercase tracking-wider text-amber-300 font-semibold">
                Points:
              </span>
              <span className="font-display text-xl sm:text-2xl font-black text-amber-200 tabular-nums">
                {userProfile.rating.toLocaleString()}
              </span>
              <span className="text-xs text-amber-400 font-bold">PTS</span>
            </div>
          </div>

          {/* Rating Tier Progress Bar */}
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-stone-300 font-medium flex items-center gap-1">
                <Trophy className="w-3 h-3 text-amber-400" />
                Rank: <strong className={rank.color}>{rank.name}</strong>
              </span>
              <span className="text-stone-400 tabular-nums">
                {rank.nextTierName
                  ? `${rank.pointsToNext} pts to ${rank.nextTierName}`
                  : 'Max Rank Achieved'}
              </span>
            </div>
            <div className="w-full h-2 rounded-full bg-stone-900 border border-stone-800 overflow-hidden relative">
              <div
                className="h-full rounded-full transition-all duration-500"
                style={{
                  width: `${rank.progress}%`,
                  backgroundColor: rank.accentHex,
                  boxShadow: `0 0 8px ${rank.accentHex}80`,
                }}
              />
            </div>
          </div>
        </div>

        {/* Tab Navigation */}
        <div className="grid grid-cols-3 bg-stone-950/90 border-b border-amber-500/20 text-[11px] sm:text-xs font-semibold shrink-0">
          <button
            type="button"
            onClick={() => setTab('stats')}
            className={`py-2.5 px-1 text-center border-b-2 transition-colors flex items-center justify-center gap-1 sm:gap-1.5 cursor-pointer ${
              tab === 'stats'
                ? 'border-amber-400 text-amber-200 bg-amber-500/10 font-bold'
                : 'border-transparent text-stone-400 hover:text-stone-200'
            }`}
          >
            <Award className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span className="truncate">Stats</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('history')}
            className={`py-2.5 px-1 text-center border-b-2 transition-colors flex items-center justify-center gap-1 sm:gap-1.5 cursor-pointer ${
              tab === 'history'
                ? 'border-amber-400 text-amber-200 bg-amber-500/10 font-bold'
                : 'border-transparent text-stone-400 hover:text-stone-200'
            }`}
          >
            <History className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span className="truncate">History</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('leaderboard')}
            className={`py-2.5 px-1 text-center border-b-2 transition-colors flex items-center justify-center gap-1 sm:gap-1.5 cursor-pointer ${
              tab === 'leaderboard'
                ? 'border-amber-400 text-amber-200 bg-amber-500/10 font-bold'
                : 'border-transparent text-stone-400 hover:text-stone-200'
            }`}
          >
            <Globe className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span className="truncate">Ranks</span>
          </button>
        </div>

        {/* Tab Body */}
        <div className="flex-1 overflow-y-auto history-scroll p-3 sm:p-4 space-y-3 sm:space-y-4">
          {tab === 'stats' && (
            <div className="space-y-4">
              {/* Stat Cards Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="panel-stone rounded-xl p-3 text-center border border-emerald-500/20 bg-stone-900/60">
                  <div className="text-[10px] uppercase tracking-wider text-emerald-400 font-semibold">
                    Victories
                  </div>
                  <div className="font-display text-2xl font-black text-emerald-200 tabular-nums">
                    {userProfile.wins}
                  </div>
                  <div className="text-[10px] text-stone-400">Wins</div>
                </div>

                <div className="panel-stone rounded-xl p-3 text-center border border-rose-500/20 bg-stone-900/60">
                  <div className="text-[10px] uppercase tracking-wider text-rose-400 font-semibold">
                    Defeats
                  </div>
                  <div className="font-display text-2xl font-black text-rose-200 tabular-nums">
                    {userProfile.losses}
                  </div>
                  <div className="text-[10px] text-stone-400">Losses</div>
                </div>

                <div className="panel-stone rounded-xl p-3 text-center border border-amber-500/20 bg-stone-900/60">
                  <div className="text-[10px] uppercase tracking-wider text-amber-400 font-semibold">
                    Draws
                  </div>
                  <div className="font-display text-2xl font-black text-amber-200 tabular-nums">
                    {userProfile.draws}
                  </div>
                  <div className="text-[10px] text-stone-400">Ties</div>
                </div>

                <div className="panel-stone rounded-xl p-3 text-center border border-sky-500/20 bg-stone-900/60">
                  <div className="text-[10px] uppercase tracking-wider text-sky-400 font-semibold">
                    Win Rate
                  </div>
                  <div className="font-display text-2xl font-black text-sky-200 tabular-nums">
                    {winRate}%
                  </div>
                  <div className="text-[10px] text-stone-400">
                    {userProfile.totalMatches} matches
                  </div>
                </div>
              </div>

              {/* Extra Highlights */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="p-3.5 rounded-xl bg-stone-950/80 border border-amber-500/20 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <TrendingUp className="w-5 h-5 text-amber-400 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-stone-200 truncate">Peak Battle Rating</div>
                      <div className="text-[11px] text-stone-400 truncate">All-time best</div>
                    </div>
                  </div>
                  <div className="font-display text-lg font-black text-amber-200 tabular-nums whitespace-nowrap shrink-0">
                    {userProfile.peakRating.toLocaleString()} PTS
                  </div>
                </div>

                <div className="p-3.5 rounded-xl bg-stone-950/80 border border-amber-500/20 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Flame className="w-5 h-5 text-orange-400 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-stone-200 truncate">Current Win Streak</div>
                      <div className="text-[11px] text-stone-400 truncate">
                        Best: {userProfile.bestWinStreak ?? 0} in a row
                      </div>
                    </div>
                  </div>
                  <div className="font-display text-lg font-black text-orange-300 tabular-nums whitespace-nowrap shrink-0">
                    {userProfile.winStreak ?? 0}
                  </div>
                </div>
              </div>

              {/* Calibration, Daily Streak & Per-Mode Ratings */}
              <div className="p-3.5 rounded-xl bg-stone-950/75 border border-amber-500/15 space-y-2.5">
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-semibold text-amber-200">
                    {isProvisional(userProfile.totalMatches)
                      ? `Calibrating · ${userProfile.totalMatches}/10 games (K=${getKFactor(userProfile.totalMatches, userProfile.rating)})`
                      : `Established · K=${getKFactor(userProfile.totalMatches, userProfile.rating)}`}
                  </span>
                  <span className="text-stone-400 whitespace-nowrap tabular-nums">
                    Daily Streak: {userProfile.dailyStreak ?? 0}d · Puzzles: {puzzlesSolved}
                  </span>
                </div>
                <div className="grid grid-cols-5 gap-1.5 text-center">
                  {(
                    [
                      ['standard', 'Classic'],
                      ['dama', 'Dama'],
                      ['chess960', '960'],
                      ['koth', 'KOTH'],
                      ['three_check', '3-Chk'],
                    ] as Array<[GameVariant, string]>
                  ).map(([id, label]) => (
                    <div key={id} className="rounded-lg bg-stone-900/70 border border-stone-800 py-1.5 px-1">
                      <div className="text-[9px] text-stone-400 truncate">{label}</div>
                      <div className="font-display text-xs font-bold text-amber-100 tabular-nums">
                        {getVariantRating(userProfile, id)}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Achievements */}
              <div className="space-y-2">
                <div className="text-[11px] font-semibold text-stone-400 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-amber-400" />
                  <span>Milestones</span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {getAchievements(userProfile, puzzlesSolved).map((ach) => (
                    <div
                      key={ach.id}
                      className={`rounded-lg px-2.5 py-2 border text-[11px] ${
                        ach.unlocked
                          ? 'bg-amber-950/40 border-amber-400/45 text-amber-100'
                          : 'bg-stone-950/60 border-stone-800 text-stone-500'
                      }`}
                    >
                      <div className="font-bold truncate">{ach.title}</div>
                      <div className="text-[10px] opacity-80 truncate">{ach.detail}</div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Call to action if not signed in */}
              {!isSignedIn && (
                <div className="p-3.5 rounded-xl bg-stone-900/90 border border-amber-500/30 text-center space-y-2">
                  <p className="text-xs text-stone-300 leading-snug">
                    Sign in with Google to protect your battle rating points and compete on the global leaderboard!
                  </p>
                  {onSignIn && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onSignIn();
                      }}
                      className="btn-primary-gold px-4 py-2 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <LogIn className="w-3.5 h-3.5" />
                      Sign in with Google
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {tab === 'history' && (
            <div className="space-y-2.5">
              {matchHistory.length === 0 ? (
                <div className="text-center py-10 space-y-2 text-stone-400">
                  <Swords className="w-10 h-10 mx-auto text-stone-500" />
                  <p className="text-xs font-medium">No online battles recorded yet.</p>
                  <p className="text-[11px] text-stone-500">
                    Play Online PvP matches to earn battle points and build your ranked history!
                  </p>
                </div>
              ) : (
                matchHistory.map((item) => {
                  const isWin = item.outcome === 'win';
                  const isLoss = item.outcome === 'loss';
                  const sign = item.ratingDelta > 0 ? '+' : '';
                  return (
                    <div
                      key={item.id}
                      className="p-3 rounded-xl bg-stone-900/70 border border-stone-800 hover:border-amber-500/30 flex items-center justify-between gap-3 transition-colors"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span
                          className={`w-8 h-8 rounded-lg flex items-center justify-center text-xs font-black uppercase shrink-0 ${
                            isWin
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                              : isLoss
                                ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                                : 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                          }`}
                        >
                          {isWin ? 'W' : isLoss ? 'L' : 'D'}
                        </span>
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-stone-200 truncate">
                            vs {item.opponentName}{' '}
                            <span className="text-[11px] text-stone-400 font-normal">
                              ({item.opponentRating} pts)
                            </span>
                          </div>
                          <div className="text-[10px] text-stone-400 capitalize">
                            {item.gameVariant} · {item.endReason || 'Completed'} ·{' '}
                            {new Date(item.timestamp).toLocaleDateString()}
                          </div>
                        </div>
                      </div>

                      <div className="text-right shrink-0 flex items-center gap-2.5">
                        {onReviewMatch && item.movesSan && item.movesSan.length > 0 && item.gameVariant !== 'dama' && (
                          <button
                            type="button"
                            onClick={() => {
                              onReviewMatch(item);
                              onClose();
                            }}
                            className="btn-secondary-iron rounded-md px-2 py-1 text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Play className="w-3 h-3 text-amber-400" />
                            Review
                          </button>
                        )}
                        <div>
                          <div
                            className={`font-display text-sm font-black tabular-nums ${
                              item.ratingDelta > 0
                                ? 'text-emerald-400'
                                : item.ratingDelta < 0
                                  ? 'text-rose-400'
                                  : 'text-stone-300'
                            }`}
                          >
                            {sign}
                            {item.ratingDelta} PTS
                          </div>
                          <div className="text-[10px] text-stone-400 tabular-nums">
                            {item.myRatingAfter} pts
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          )}

          {tab === 'leaderboard' && (
            <div className="space-y-2">
              {loadingLeaderboard ? (
                <div className="text-center py-10 space-y-2 text-stone-400">
                  <div className="w-6 h-6 border-2 border-amber-400 border-t-transparent rounded-full animate-spin mx-auto" />
                  <p className="text-xs">Loading Citadel Leaderboard...</p>
                </div>
              ) : leaderboard.length === 0 ? (
                <div className="text-center py-10 space-y-2 text-stone-400">
                  <Medal className="w-10 h-10 mx-auto text-stone-500" />
                  <p className="text-xs font-medium">No ranked commanders yet.</p>
                  <p className="text-[11px] text-stone-500">
                    Be the first commander to battle online and climb to Grandmaster!
                  </p>
                </div>
              ) : (
                <div className="space-y-1.5">
                  {leaderboard.map((entry, idx) => {
                    const isTop1 = idx === 0;
                    const isTop3 = idx < 3;
                    return (
                      <div
                        key={`${entry.username}_${idx}`}
                        className={`p-2.5 rounded-xl border flex items-center justify-between gap-3 ${
                          isTop1
                            ? 'bg-amber-600/15 border-amber-400/50 shadow-[0_0_12px_rgba(245,158,11,0.15)]'
                            : isTop3
                              ? 'bg-stone-900/90 border-amber-500/30'
                              : 'bg-stone-900/60 border-stone-800'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span
                            className={`w-6 text-center font-display text-sm font-black shrink-0 ${
                              idx === 0
                                ? 'text-amber-300'
                                : idx === 1
                                  ? 'text-stone-300'
                                  : idx === 2
                                    ? 'text-amber-500'
                                    : 'text-stone-500'
                            }`}
                          >
                            #{idx + 1}
                          </span>
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-stone-100 truncate">
                              {entry.username}
                            </div>
                            <div className="text-[10px] text-stone-400">
                              {entry.rankTier} · {entry.wins} wins
                            </div>
                          </div>
                        </div>

                        <div className="font-display text-sm font-black text-amber-200 tabular-nums shrink-0">
                          {entry.rating.toLocaleString()} PTS
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
