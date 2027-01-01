import { useState } from 'react';
import {
  Check,
  Copy,
  Link2,
  Loader2,
  LogIn,
  LogOut,
  Radio,
  ShieldCheck,
  Smartphone,
  Swords,
  Trophy,
  X,
} from 'lucide-react';
import { VARIANT_LIST } from '../game/chessVariants';
import { getRankTier } from '../game/eloRating';
import {
  calculateMatchStakes,
  getMatchmakingStage,
  type QueueActivitySummary,
} from '../game/matchmaking';
import type { GameVariant, PieceColor, TimeControlSeconds } from '../game/types';

export interface MatchedOpponentPreview {
  myName: string;
  myRating: number;
  myColor: PieceColor;
  oppName: string;
  oppRating: number;
  gameVariant: GameVariant;
  timeControlSeconds: TimeControlSeconds;
}

interface MultiplayerModalProps {
  nickname: string;
  onNicknameChange: (name: string) => void;
  userRating?: number;
  onOpenProfile?: () => void;
  gameVariant: GameVariant;
  onGameVariantChange: (v: GameVariant) => void;
  timeControl: TimeControlSeconds;
  onTimeControlChange: (tc: TimeControlSeconds) => void;
  incrementSeconds?: 0 | 2 | 3;
  onIncrementSecondsChange?: (inc: 0 | 2 | 3) => void;
  onPlayBotFallback?: () => void;
  userEmail: string | null;
  authBusy: boolean;
  onSignIn: () => void;
  onSignOut: () => void;
  onSaveUsername?: () => void;
  waitingRoomCode: string | null;
  quickMatchSearching: boolean;
  searchSeconds?: number;
  searchWindow?: number;
  searchBroadened?: boolean;
  queueActivity?: QueueActivitySummary | null;
  matchedPreview?: MatchedOpponentPreview | null;
  onBroadenSearch?: () => void;
  busy: boolean;
  activeAction?: 'idle' | 'queue' | 'create' | 'join' | 'username';
  error: string | null;
  onCreateRoom: () => void;
  onJoinRoom: (code: string) => void;
  onQuickMatch: () => void;
  onCancelQuickMatch: () => void;
  onLeaveWaitingRoom: () => void;
  onClose: () => void;
}

const TIME_OPTIONS: Array<{ value: TimeControlSeconds; label: string }> = [
  { value: 180, label: '3m Blitz' },
  { value: 300, label: '5 min' },
  { value: 600, label: '10 min' },
  { value: 900, label: '15 min' },
  { value: 0, label: 'No Limit' },
];

export function MultiplayerModal({
  nickname,
  onNicknameChange,
  userRating = 1200,
  onOpenProfile,
  gameVariant,
  onGameVariantChange,
  timeControl,
  onTimeControlChange,
  incrementSeconds = 0,
  onIncrementSecondsChange,
  onPlayBotFallback,
  userEmail,
  authBusy,
  onSignIn,
  onSignOut,
  onSaveUsername,
  waitingRoomCode,
  quickMatchSearching,
  searchSeconds = 0,
  searchWindow = 100,
  searchBroadened = false,
  queueActivity = null,
  matchedPreview = null,
  onBroadenSearch,
  busy,
  activeAction = 'idle',
  error,
  onCreateRoom,
  onJoinRoom,
  onQuickMatch,
  onCancelQuickMatch,
  onLeaveWaitingRoom,
  onClose,
}: MultiplayerModalProps) {
  const [tab, setTab] = useState<'play' | 'setup'>('play');
  const [joinCode, setJoinCode] = useState('');
  const [copiedType, setCopiedType] = useState<'code' | 'link' | null>(null);

  const rank = getRankTier(userRating);
  const stage = getMatchmakingStage(searchSeconds, searchBroadened);
  const isOpenBracket = stage.isOpen || searchWindow >= 1500;
  const activeMin = isOpenBracket ? 100 : Math.max(100, userRating - searchWindow);
  const activeMax = isOpenBracket ? 3000 : userRating + searchWindow;
  const stakesRefRating =
    queueActivity?.nearestRating !== null && queueActivity?.nearestRating !== undefined
      ? queueActivity.nearestRating
      : userRating;
  const stakes = calculateMatchStakes(userRating, stakesRefRating);

  // Visual gauge width: maps 0..1000 spread into 14%..100%
  const bandPercent = isOpenBracket
    ? 100
    : Math.max(18, Math.min(92, Math.round((searchWindow / 600) * 100)));

  const shareUrl = waitingRoomCode
    ? `${window.location.origin}${window.location.pathname}?room=${waitingRoomCode}`
    : '';

  const copyText = async (text: string, kind: 'code' | 'link') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedType(kind);
      window.setTimeout(() => setCopiedType(null), 1800);
    } catch {
      // clipboard blocked fallback
    }
  };

  const isSignedIn = Boolean(userEmail);
  const variantLabel = VARIANT_LIST.find((v) => v.id === gameVariant)?.name ?? 'Classic';
  const timerLabel = timeControl === 0 ? 'No Limit' : `${timeControl / 60} min`;

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center p-3 sm:p-4"
      style={{ background: 'rgba(12, 9, 8, 0.78)' }}
      role="dialog"
      aria-modal="true"
      aria-label="Online Multiplayer"
    >
      <div className="panel-stone rounded-xl w-full max-w-md max-h-[92dvh] overflow-y-auto history-scroll p-4 sm:p-5 text-stone-100">
        <div className="flex items-center justify-between border-b border-amber-500/20 pb-3 mb-3.5">
          <div className="flex items-center gap-2 min-w-0">
            <Swords className="w-5 h-5 text-amber-400 shrink-0" />
            <h2 className="font-display text-base sm:text-lg font-bold tracking-wide text-amber-100 truncate">
              Online PvP Arena
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close multiplayer modal"
            className="p-1.5 rounded-lg text-stone-400 hover:text-amber-100 hover:bg-stone-800/80 cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Matched VS Clash Transition */}
        {matchedPreview ? (
          <div className="py-5 px-2 space-y-5 text-center vs-slam">
            <div className="space-y-1">
              <div className="text-[11px] uppercase tracking-[0.22em] text-amber-300 font-bold">
                Opponent Found
              </div>
              <h3 className="font-display text-2xl font-extrabold text-amber-100 tracking-wide">
                Entering Arena
              </h3>
              <p className="text-xs text-stone-300">
                {VARIANT_LIST.find((v) => v.id === matchedPreview.gameVariant)?.name ?? 'Classic'} ·{' '}
                {matchedPreview.timeControlSeconds === 0
                  ? 'No Limit'
                  : `${matchedPreview.timeControlSeconds / 60} min`}
              </p>
            </div>

            <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
              <div className="panel-stone-subtle rounded-xl p-3 text-center space-y-1">
                <div className="text-2xl leading-none" aria-hidden="true">
                  {getRankTier(matchedPreview.myRating).badge}
                </div>
                <div className="font-display text-xs sm:text-sm font-bold text-stone-100 truncate">
                  {matchedPreview.myName}
                </div>
                <div className="font-mono text-xs font-bold text-amber-300 tabular-nums">
                  {matchedPreview.myRating.toLocaleString()} PTS
                </div>
                <div className="text-[10px] text-stone-400">
                  {matchedPreview.myColor === 'w' ? 'Blue / White' : 'Red / Black'}
                </div>
              </div>

              <div className="font-display text-lg font-black text-amber-400 tracking-widest">
                VS
              </div>

              <div className="panel-stone-subtle rounded-xl p-3 text-center space-y-1">
                <div className="text-2xl leading-none" aria-hidden="true">
                  {getRankTier(matchedPreview.oppRating).badge}
                </div>
                <div className="font-display text-xs sm:text-sm font-bold text-stone-100 truncate">
                  {matchedPreview.oppName}
                </div>
                <div className="font-mono text-xs font-bold text-amber-300 tabular-nums">
                  {matchedPreview.oppRating.toLocaleString()} PTS
                </div>
                <div className="text-[10px] text-stone-400">
                  {matchedPreview.myColor === 'w' ? 'Red / Black' : 'Blue / White'}
                </div>
              </div>
            </div>

            {(() => {
              const liveStakes = calculateMatchStakes(
                matchedPreview.myRating,
                matchedPreview.oppRating,
              );
              return (
                <div className="text-xs text-stone-300 tabular-nums flex items-center justify-center gap-3 border-t border-amber-500/20 pt-3">
                  <span>
                    Win{' '}
                    <strong className="text-emerald-400">
                      +{liveStakes.winDelta}
                    </strong>
                  </span>
                  <span aria-hidden="true" className="text-stone-600">
                    ·
                  </span>
                  <span>
                    Draw{' '}
                    <strong className="text-stone-200">
                      {liveStakes.drawDelta >= 0 ? `+${liveStakes.drawDelta}` : liveStakes.drawDelta}
                    </strong>
                  </span>
                  <span aria-hidden="true" className="text-stone-600">
                    ·
                  </span>
                  <span>
                    Loss{' '}
                    <strong className="text-rose-400">{liveStakes.lossDelta}</strong>
                  </span>
                </div>
              );
            })()}
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-1.5 mb-3 p-1 rounded-lg bg-stone-950/80 border border-amber-500/20">
              <button
                type="button"
                onClick={() => setTab('play')}
                className={`py-1.5 text-xs font-semibold rounded-md cursor-pointer whitespace-nowrap transition-colors ${
                  tab === 'play'
                    ? 'bg-amber-600 text-stone-950'
                    : 'text-stone-300 hover:text-white'
                }`}
              >
                Play Match
              </button>
              <button
                type="button"
                onClick={() => setTab('setup')}
                className={`py-1.5 text-xs font-semibold rounded-md inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
                  tab === 'setup'
                    ? 'bg-amber-600 text-stone-950'
                    : 'text-stone-300 hover:text-white'
                }`}
              >
                <Smartphone className="w-3.5 h-3.5 shrink-0" />
                Phone Setup
              </button>
            </div>

            {tab === 'play' && (
              <div className="mb-3.5 p-2.5 rounded-lg bg-stone-950/80 border border-amber-500/20 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="text-xl shrink-0" aria-hidden="true">
                    {rank.badge}
                  </span>
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-stone-100 truncate">
                      {nickname}{' '}
                      <span className={`text-[10px] font-semibold ${rank.color}`}>
                        · {rank.name}
                      </span>
                    </div>
                    <div className="text-[11px] text-stone-400 tabular-nums">
                      Rating{' '}
                      <strong className="text-amber-300 font-mono">
                        {userRating.toLocaleString()} PTS
                      </strong>
                    </div>
                  </div>
                </div>
                {onOpenProfile && (
                  <button
                    type="button"
                    onClick={onOpenProfile}
                    className="text-[11px] font-bold text-amber-300 hover:text-amber-100 hover:underline cursor-pointer shrink-0 inline-flex items-center gap-1 whitespace-nowrap"
                  >
                    <Trophy className="w-3 h-3" />
                    Profile
                  </button>
                )}
              </div>
            )}

            {tab === 'setup' ? (
              <div className="space-y-3 text-xs text-stone-300 leading-relaxed">
                <p className="text-amber-200 font-semibold">
                  How online matches connect across devices:
                </p>
                <ol className="list-decimal list-inside space-y-2">
                  <li>
                    Online PvP runs directly on{' '}
                    <strong className="text-stone-100">Firebase Firestore</strong> with live move sync and atomic matchmaking.
                  </li>
                  <li>
                    Open the game on two devices and select{' '}
                    <strong className="text-stone-100">Sign in with Google</strong>.
                  </li>
                  <li>
                    Tap <strong className="text-stone-100">Find Battle</strong> to match automatically by Elo rating, or tap{' '}
                    <strong className="text-stone-100">Create Private Room</strong> to share a code with a friend.
                  </li>
                  <li>
                    Private rooms stay isolated from public matchmaking so strangers never join your invite game.
                  </li>
                </ol>
                <div className="p-3 rounded-lg bg-stone-950/75 border border-amber-500/20 flex items-start gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  <span>
                    <strong className="text-stone-100">Hosting tip:</strong> Add your live domain under Firebase Authentication Authorized Domains so Google Sign-In works smoothly on mobile.
                  </span>
                </div>
              </div>
            ) : waitingRoomCode ? (
              <div className="space-y-4 text-center py-2">
                <p className="text-xs uppercase tracking-widest text-amber-300 font-semibold">
                  Private Room Ready
                </p>
                <div className="py-3 px-4 rounded-xl bg-stone-950/90 border border-amber-400/40">
                  <div className="font-display text-3xl font-extrabold tracking-[0.25em] text-amber-100 tabular-nums">
                    {waitingRoomCode}
                  </div>
                </div>
                <p className="text-[11px] text-stone-400">
                  {variantLabel} · {timerLabel} · Share this code with your friend.
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => void copyText(waitingRoomCode, 'code')}
                    className="btn-secondary-iron flex-1 rounded-lg py-2 text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    {copiedType === 'code' ? (
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    {copiedType === 'code' ? 'Copied Code' : 'Copy Code'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void copyText(shareUrl, 'link')}
                    className="btn-primary-gold flex-1 rounded-lg py-2 text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    {copiedType === 'link' ? (
                      <Check className="w-3.5 h-3.5" />
                    ) : (
                      <Link2 className="w-3.5 h-3.5" />
                    )}
                    {copiedType === 'link' ? 'Copied Link' : 'Copy Invite Link'}
                  </button>
                </div>
                <button
                  type="button"
                  onClick={onLeaveWaitingRoom}
                  className="text-xs text-stone-400 hover:text-stone-200 underline cursor-pointer"
                >
                  Cancel Room
                </button>
              </div>
            ) : quickMatchSearching ? (
              (() => {
                const mins = Math.floor(searchSeconds / 60);
                const secs = searchSeconds % 60;
                const formattedElapsed = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
                const stages = [
                  { key: 'exact', label: '±100', threshold: 0 },
                  { key: 'close', label: '±200', threshold: 5 },
                  { key: 'balanced', label: '±325', threshold: 10 },
                  { key: 'wide', label: '±500', threshold: 15 },
                  { key: 'open', label: 'Open', threshold: 23 },
                ];
                const currentStageIdx = isOpenBracket
                  ? 4
                  : searchSeconds >= 15
                    ? 3
                    : searchSeconds >= 10
                      ? 2
                      : searchSeconds >= 5
                        ? 1
                        : 0;
                const nextExpandThreshold =
                  currentStageIdx === 0
                    ? 5
                    : currentStageIdx === 1
                      ? 10
                      : currentStageIdx === 2
                        ? 15
                        : currentStageIdx === 3
                          ? 23
                          : null;
                const secsUntilExpand =
                  nextExpandThreshold !== null ? Math.max(1, nextExpandThreshold - searchSeconds) : null;
                const activeStatusLine = isOpenBracket
                  ? 'Scanning all online commanders in this mode...'
                  : `Scanning opponents within ${activeMin} – ${activeMax} PTS...`;

                return (
                  <div className="space-y-4 text-center py-2.5" role="status" aria-live="polite">
                    {/* Multi-ring Radar Battle Crest */}
                    <div className="relative w-20 h-20 mx-auto flex items-center justify-center">
                      <div
                        className="absolute inset-0 rounded-full border-2 border-dashed border-amber-400/50 radar-orbit"
                        aria-hidden="true"
                      />
                      <div
                        className="absolute inset-1.5 rounded-full border border-amber-400/40 animate-ping"
                        aria-hidden="true"
                      />
                      <div className="w-14 h-14 rounded-full bg-stone-950 border-2 border-amber-400 flex items-center justify-center text-amber-300 shadow-[0_0_24px_rgba(245,158,11,0.3)]">
                        <Swords className="w-7 h-7" />
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <div className="inline-flex items-center justify-center gap-2 text-amber-300">
                        <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                        <span className="text-[11px] font-bold uppercase tracking-[0.18em]">
                          Matchmaking Active
                        </span>
                      </div>
                      <h3 className="font-display text-lg font-bold text-amber-100 tracking-wide">
                        Finding Battle
                      </h3>
                      <p className="text-xs text-stone-300 tabular-nums">
                        {variantLabel} · {timerLabel} ·{' '}
                        <span className="font-mono font-bold text-amber-300">{formattedElapsed}</span>
                      </p>
                    </div>

                    {/* Sweeping Live Scanner Bar */}
                    <div className="space-y-1.5">
                      <div className="relative h-1.5 w-full rounded-full bg-stone-950 border border-amber-500/25 overflow-hidden">
                        <div className="radar-sweep h-full w-1/3 rounded-full bg-gradient-to-r from-transparent via-amber-400 to-transparent" />
                      </div>
                      <p className="text-[11px] text-amber-200/90 font-medium">{activeStatusLine}</p>
                    </div>

                    {/* Expanding Bracket Stages + Gauge */}
                    <div className="text-left space-y-2 pt-0.5">
                      <div className="grid grid-cols-5 gap-1">
                        {stages.map((st, idx) => {
                          const isCurrent = idx === currentStageIdx;
                          const isPassed = idx < currentStageIdx;
                          return (
                            <div
                              key={st.key}
                              className={`rounded py-1 text-center text-[10px] font-mono tabular-nums border transition-colors ${
                                isCurrent
                                  ? 'bg-amber-500/25 border-amber-400 text-amber-100 font-bold'
                                  : isPassed
                                    ? 'bg-stone-900/90 border-amber-500/35 text-amber-300/80'
                                    : 'bg-stone-950/70 border-stone-800 text-stone-500'
                              }`}
                            >
                              {st.label}
                            </div>
                          );
                        })}
                      </div>
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-stone-300 font-semibold">{stage.label}</span>
                        <span className="font-mono text-amber-200 font-bold tabular-nums">
                          {isOpenBracket ? 'Any Rating' : `${activeMin} – ${activeMax} PTS`}
                        </span>
                      </div>
                      <div className="relative h-2 w-full rounded-full bg-stone-950 border border-stone-800 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-amber-700 via-amber-400 to-amber-700 transition-all duration-500 mx-auto"
                          style={{ width: `${bandPercent}%` }}
                        />
                        <div
                          className="absolute top-0 bottom-0 w-0.5 bg-white/90 left-1/2 -translate-x-1/2"
                          aria-hidden="true"
                        />
                      </div>
                      <div className="flex items-center justify-between text-[10px] text-stone-400 tabular-nums">
                        <span>You: {userRating.toLocaleString()} PTS</span>
                        <span>
                          {secsUntilExpand !== null
                            ? `Broadens in ${secsUntilExpand}s`
                            : 'Full rating pool active'}
                        </span>
                      </div>
                    </div>

                    {/* Live Queue Radar + Estimated Stakes */}
                    <div className="border-t border-amber-500/20 pt-3 space-y-1.5 text-xs">
                      <div className="flex items-center justify-between text-stone-300 tabular-nums">
                        <span className="inline-flex items-center gap-1.5">
                          <Radio className="w-3.5 h-3.5 text-amber-400 animate-pulse shrink-0" />
                          <span>Queue radar</span>
                        </span>
                        <strong className="text-amber-200">
                          {queueActivity === null
                            ? 'Scanning queue...'
                            : queueActivity.sameQueue > 0
                              ? `${queueActivity.sameQueue} waiting (${queueActivity.closestDiff !== null ? `±${queueActivity.closestDiff} pts` : ''})`
                              : 'Waiting for challenger...'}
                        </strong>
                      </div>
                      {queueActivity && queueActivity.otherQueues > 0 && (
                        <div className="flex items-center justify-between text-[11px] text-stone-400 tabular-nums">
                          <span>Other modes active</span>
                          <span>{queueActivity.otherQueues} queued</span>
                        </div>
                      )}
                      <div className="flex items-center justify-between text-[11px] text-stone-400 tabular-nums">
                        <span>Estimated stakes</span>
                        <span>
                          <strong className="text-emerald-400">+{stakes.winDelta}</strong> /{' '}
                          <strong className="text-stone-300">{stakes.drawDelta}</strong> /{' '}
                          <strong className="text-rose-400">{stakes.lossDelta}</strong>
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-col gap-2 pt-1">
                      {onBroadenSearch && !isOpenBracket && searchSeconds >= 5 && (
                        <button
                          type="button"
                          onClick={onBroadenSearch}
                          className="btn-primary-gold w-full rounded-lg py-2 text-xs font-bold cursor-pointer"
                        >
                          Match Any Rating Now
                        </button>
                      )}
                      {onPlayBotFallback && searchSeconds >= 15 && (
                        <button
                          type="button"
                          onClick={onPlayBotFallback}
                          className="btn-secondary-iron w-full rounded-lg py-2 text-xs font-bold text-amber-200 border-amber-500/40 cursor-pointer"
                        >
                          Play Rating-Matched Bot Now
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={onCancelQuickMatch}
                        className="btn-secondary-iron w-full rounded-lg py-2 text-xs font-semibold cursor-pointer"
                      >
                        Cancel Search
                      </button>
                    </div>
                  </div>
                );
              })()
            ) : (
              <div className="space-y-3.5">
                {!isSignedIn ? (
                  <div className="p-3 rounded-lg bg-stone-950/85 border border-amber-500/35 text-center space-y-2.5">
                    <p className="text-xs text-stone-300">
                      Sign in with Google to enter ranked matchmaking and protect your Elo rating. Local 2P and vs AI work offline.
                    </p>
                    <button
                      type="button"
                      disabled={authBusy}
                      onClick={onSignIn}
                      className="btn-primary-gold w-full rounded-lg py-2 text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                    >
                      <LogIn className="w-4 h-4" />
                      {authBusy ? 'Signing in...' : 'Sign in with Google'}
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-stone-950/80 border border-emerald-500/30 text-xs">
                    <span className="text-emerald-200 truncate">
                      Signed in · <strong className="text-stone-100">Ranked Ready</strong>
                    </span>
                    <button
                      type="button"
                      onClick={onSignOut}
                      className="text-stone-300 hover:text-white inline-flex items-center gap-1 shrink-0 cursor-pointer whitespace-nowrap"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      Sign out
                    </button>
                  </div>
                )}

                {error && (
                  <div
                    className="text-xs px-3 py-2 rounded-lg bg-red-950/80 border border-red-500/45 text-red-200"
                    role="alert"
                  >
                    {error}
                  </div>
                )}

                <div>
                  <label
                    htmlFor="pvp-nickname"
                    className="block text-[11px] font-semibold text-stone-300 mb-1"
                  >
                    Commander Username (Unique)
                  </label>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (onSaveUsername && !busy) onSaveUsername();
                    }}
                    className="flex gap-2"
                  >
                    <input
                      id="pvp-nickname"
                      type="text"
                      maxLength={24}
                      value={nickname}
                      onChange={(e) => onNicknameChange(e.target.value)}
                      placeholder="Enter unique username"
                      className="flex-1 min-w-0 rounded-lg bg-stone-950/90 border border-amber-500/30 px-3 py-2 text-sm text-stone-100 focus:outline-none focus:border-amber-400"
                    />
                    {onSaveUsername && (
                      <button
                        type="submit"
                        disabled={busy}
                        className="btn-secondary-iron rounded-lg px-3.5 py-2 text-xs font-semibold shrink-0 cursor-pointer disabled:opacity-50 whitespace-nowrap inline-flex items-center gap-1.5"
                      >
                        {busy && activeAction === 'username' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                        {busy && activeAction === 'username' ? 'Saving...' : 'Save'}
                      </button>
                    )}
                  </form>
                  <p className="text-[10px] text-stone-400 mt-1">
                    Letters, numbers, spaces, hyphens, or underscores (2–24 chars). Duplicate names are blocked.
                  </p>
                </div>

                <div>
                  <span className="block text-[11px] font-semibold text-stone-300 mb-1.5">
                    Game Mode
                  </span>
                  <div className="grid grid-cols-3 sm:grid-cols-5 gap-1.5">
                    {VARIANT_LIST.map((v) => (
                      <button
                        key={v.id}
                        type="button"
                        onClick={() => onGameVariantChange(v.id)}
                        className={`rounded-lg py-1.5 px-1 text-[11px] font-semibold cursor-pointer border truncate transition-colors ${
                          gameVariant === v.id
                            ? 'bg-amber-600 border-amber-300 text-stone-950'
                            : 'bg-stone-900/90 border-stone-700 text-stone-300 hover:border-amber-500/50'
                        }`}
                      >
                        {v.shortName}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <span className="block text-[11px] font-semibold text-stone-300 mb-1.5">
                    Match Timer
                  </span>
                  <div className="grid grid-cols-3 sm:grid-cols-5 gap-1.5">
                    {TIME_OPTIONS.map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => onTimeControlChange(opt.value)}
                        className={`rounded-lg py-1.5 px-1 text-[11px] font-semibold cursor-pointer border whitespace-nowrap transition-colors ${
                          timeControl === opt.value
                            ? 'bg-amber-600 border-amber-300 text-stone-950'
                            : 'bg-stone-900/90 border-stone-700 text-stone-300 hover:border-amber-500/50'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                  {timeControl > 0 && onIncrementSecondsChange && (
                    <div className="flex items-center justify-between gap-2 mt-2">
                      <span className="text-[10px] text-stone-400">Bonus per move (Increment)</span>
                      <div className="inline-flex gap-1">
                        {([0, 2, 3] as Array<0 | 2 | 3>).map((inc) => (
                          <button
                            key={inc}
                            type="button"
                            onClick={() => onIncrementSecondsChange(inc)}
                            className={`px-2 py-1 rounded text-[10px] font-bold border cursor-pointer tabular-nums ${
                              incrementSeconds === inc
                                ? 'bg-amber-600 border-amber-300 text-stone-950'
                                : 'bg-stone-900 border-stone-700 text-stone-300 hover:border-amber-500/45'
                            }`}
                          >
                            +{inc}s
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                <div className="space-y-2 pt-1">
                  <button
                    type="button"
                    disabled={!isSignedIn || busy}
                    onClick={onQuickMatch}
                    className="btn-primary-gold w-full rounded-lg py-3 text-sm font-bold tracking-wide uppercase inline-flex items-center justify-center gap-2 cursor-pointer shadow-lg disabled:opacity-60 whitespace-nowrap"
                  >
                    {busy && activeAction === 'queue' ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                        Entering Queue...
                      </>
                    ) : (
                      <>
                        <Swords className="w-4 h-4 shrink-0" />
                        Find Battle ({userRating.toLocaleString()} PTS)
                      </>
                    )}
                  </button>
                  <p className="text-[10px] text-center text-stone-400 tabular-nums">
                    Starts at ±100 PTS and expands automatically · Equal match stakes +{stakes.winDelta} / {stakes.lossDelta}
                  </p>

                  <div className="grid grid-cols-2 gap-2 pt-0.5">
                    <button
                      type="button"
                      disabled={!isSignedIn || busy}
                      onClick={onCreateRoom}
                      className="btn-secondary-iron rounded-lg py-2 text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-45 whitespace-nowrap"
                    >
                      {busy && activeAction === 'create' && <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />}
                      {busy && activeAction === 'create' ? 'Creating...' : 'Create Private Room'}
                    </button>
                    {onOpenProfile && (
                      <button
                        type="button"
                        onClick={onOpenProfile}
                        className="btn-secondary-iron rounded-lg py-2 text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap"
                      >
                        <Trophy className="w-3.5 h-3.5 text-amber-400" />
                        Points &amp; Ranks
                      </button>
                    )}
                  </div>
                </div>

                <div className="border-t border-amber-500/20 pt-3">
                  <label
                    htmlFor="pvp-join-code"
                    className="block text-[11px] font-semibold text-stone-300 mb-1"
                  >
                    Join Friend with Code
                  </label>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      onJoinRoom(joinCode.trim().toUpperCase());
                    }}
                    className="flex gap-2"
                  >
                    <input
                      id="pvp-join-code"
                      type="text"
                      maxLength={6}
                      value={joinCode}
                      onChange={(e) =>
                        setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))
                      }
                      placeholder="ABC123"
                      className="flex-1 min-w-0 rounded-lg bg-stone-950/90 border border-amber-500/30 px-3 py-2 text-sm font-mono tracking-widest uppercase text-amber-100 focus:outline-none focus:border-amber-400"
                    />
                    <button
                      type="submit"
                      disabled={!isSignedIn || busy || joinCode.length !== 6}
                      className="btn-secondary-iron rounded-lg px-4 py-2 text-sm font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40 whitespace-nowrap"
                    >
                      {busy && activeAction === 'join' && <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />}
                      {busy && activeAction === 'join' ? 'Joining...' : 'Join'}
                    </button>
                  </form>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
