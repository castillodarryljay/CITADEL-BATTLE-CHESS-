import { useState } from 'react';
import {
  Check,
  Copy,
  Link2,
  LogIn,
  LogOut,
  ShieldCheck,
  Smartphone,
  Swords,
  Users,
  X,
} from 'lucide-react';
import { VARIANT_LIST } from '../game/chessVariants';
import type { GameVariant, TimeControlSeconds } from '../game/types';

interface MultiplayerModalProps {
  nickname: string;
  onNicknameChange: (name: string) => void;
  gameVariant: GameVariant;
  onGameVariantChange: (v: GameVariant) => void;
  timeControl: TimeControlSeconds;
  onTimeControlChange: (tc: TimeControlSeconds) => void;
  userEmail: string | null;
  authBusy: boolean;
  onSignIn: () => void;
  onSignOut: () => void;
  onSaveUsername?: () => void;
  waitingRoomCode: string | null;
  quickMatchSearching: boolean;
  busy: boolean;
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
  gameVariant,
  onGameVariantChange,
  timeControl,
  onTimeControlChange,
  userEmail,
  authBusy,
  onSignIn,
  onSignOut,
  onSaveUsername,
  waitingRoomCode: waitingRoomCode,
  quickMatchSearching,
  busy,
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

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center p-4"
      style={{ background: 'rgba(12, 9, 8, 0.72)' }}
      role="dialog"
      aria-modal="true"
      aria-label="Online Multiplayer"
    >
      <div className="panel-stone rounded-xl w-full max-w-md max-h-[90dvh] overflow-y-auto history-scroll p-5 text-stone-100">
        <div className="flex items-center justify-between border-b border-amber-500/20 pb-3 mb-4">
          <div className="flex items-center gap-2">
            <Swords className="w-5 h-5 text-amber-400" />
            <h2 className="font-display text-lg font-bold tracking-wide text-amber-100">
              Online PvP Arena
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close multiplayer modal"
            className="p-1.5 rounded-lg text-stone-400 hover:text-amber-100 hover:bg-stone-800/80 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-1.5 mb-4 p-1 rounded-lg bg-stone-950/80 border border-amber-500/20">
          <button
            type="button"
            onClick={() => setTab('play')}
            className={`py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
              tab === 'play' ? 'bg-amber-600 text-stone-950' : 'text-stone-300 hover:text-white'
            }`}
          >
            Play Match
          </button>
          <button
            type="button"
            onClick={() => setTab('setup')}
            className={`py-1.5 text-xs font-semibold rounded-md inline-flex items-center justify-center gap-1.5 cursor-pointer ${
              tab === 'setup' ? 'bg-amber-600 text-stone-950' : 'text-stone-300 hover:text-white'
            }`}
          >
            <Smartphone className="w-3.5 h-3.5" />
            Phone Setup
          </button>
        </div>

        {tab === 'setup' ? (
          <div className="space-y-3 text-xs text-stone-300 leading-relaxed">
            <p className="text-amber-200 font-semibold">
              How two phones connect online (Vercel Ready!):
            </p>
            <ol className="list-decimal list-inside space-y-2">
              <li>
                Online PvP runs directly on <strong className="text-stone-100">Firebase Firestore</strong> — no separate Node WebSocket server is needed on Vercel!
              </li>
              <li>
                Open your published HTTPS link on <strong className="text-stone-100">Phone 1</strong> and <strong className="text-stone-100">Phone 2</strong>, then tap <strong className="text-stone-100">Sign in with Google</strong>.
              </li>
              <li>
                Phone 1 picks a game mode (Classic, Filipino Dama, Chess960, KOTH, or 3-Check), selects a timer, and taps <strong className="text-stone-100">Create Room</strong>.
              </li>
              <li>
                Share the <strong className="text-stone-100">6-character room code</strong> or tap <strong className="text-stone-100">Copy Invite Link</strong>. Phone 2 opens it to join automatically!
              </li>
            </ol>
            <div className="p-3 rounded-lg bg-stone-950/75 border border-amber-500/20 flex items-start gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              <span>
                <strong className="text-stone-100">Vercel tip:</strong> In Firebase Console → Authentication → Settings → Authorized domains, add your <code className="text-amber-200">*.vercel.app</code> domain so Google Sign-In works smoothly after deployment.
              </span>
            </div>
          </div>
        ) : waitingRoomCode ? (
          <div className="space-y-4 text-center py-2">
            <p className="text-xs uppercase tracking-widest text-amber-300">
              Waiting for Opponent
            </p>
            <div className="py-3 px-4 rounded-xl bg-stone-950/90 border border-amber-400/40">
              <div className="font-display text-3xl font-extrabold tracking-[0.25em] text-amber-100 tabular-nums">
                {waitingRoomCode}
              </div>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => void copyText(waitingRoomCode, 'code')}
                className="btn-secondary-iron flex-1 rounded-lg py-2 text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                {copiedType === 'code' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedType === 'code' ? 'Copied Code' : 'Copy Code'}
              </button>
              <button
                type="button"
                onClick={() => void copyText(shareUrl, 'link')}
                className="btn-primary-gold flex-1 rounded-lg py-2 text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                {copiedType === 'link' ? <Check className="w-3.5 h-3.5" /> : <Link2 className="w-3.5 h-3.5" />}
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
          <div className="space-y-4 text-center py-4">
            <Users className="w-10 h-10 text-amber-400 mx-auto" />
            <h3 className="font-display text-base font-bold text-amber-100">
              Searching for Opponent...
            </h3>
            <p className="text-xs text-stone-400">
              Mode: {VARIANT_LIST.find((v) => v.id === gameVariant)?.name} ·{' '}
              {timeControl === 0 ? 'Unlimited' : `${timeControl / 60} min`}
            </p>
            <button
              type="button"
              onClick={onCancelQuickMatch}
              className="btn-secondary-iron rounded-lg px-5 py-2 text-xs font-semibold cursor-pointer"
            >
              Cancel Search
            </button>
          </div>
        ) : (
          <div className="space-y-3.5">
            {/* Firebase Google Auth Card */}
            {!isSignedIn ? (
              <div className="p-3 rounded-lg bg-stone-950/85 border border-amber-500/35 text-center space-y-2.5">
                <p className="text-xs text-stone-300">
                  Sign in with Google to host or join live online matches. Local 2P &amp; vs AI work offline with no sign-in!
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
              <div className="flex items-center justify-between px-3 py-2 rounded-lg bg-emerald-950/50 border border-emerald-500/30 text-xs">
                <span className="text-emerald-100 truncate pr-2">
                  Signed in as <strong className="text-white">{userEmail}</strong>
                </span>
                <button
                  type="button"
                  onClick={onSignOut}
                  className="text-stone-300 hover:text-white inline-flex items-center gap-1 shrink-0 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Sign out
                </button>
              </div>
            )}

            {error && (
              <div className="text-xs px-3 py-2 rounded-lg bg-red-950/80 border border-red-500/45 text-red-200" role="alert">
                {error}
              </div>
            )}

            <div>
              <label htmlFor="pvp-nickname" className="block text-[11px] uppercase tracking-wider text-stone-400 mb-1">
                Commander Username (Unique)
              </label>
              <div className="flex gap-2">
                <input
                  id="pvp-nickname"
                  type="text"
                  maxLength={24}
                  value={nickname}
                  onChange={(e) => onNicknameChange(e.target.value)}
                  placeholder="Enter unique username"
                  className="flex-1 rounded-lg bg-stone-950/90 border border-amber-500/30 px-3 py-2 text-sm text-stone-100 focus:outline-none focus:border-amber-400"
                />
                {isSignedIn && onSaveUsername && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={onSaveUsername}
                    className="btn-secondary-iron rounded-lg px-3 py-2 text-xs font-semibold shrink-0 cursor-pointer disabled:opacity-50"
                  >
                    Save
                  </button>
                )}
              </div>
              <p className="text-[10px] text-stone-400 mt-1">
                Your unique display username across online matches (no duplicate names allowed).
              </p>
            </div>

            <div>
              <span className="block text-[11px] uppercase tracking-wider text-stone-400 mb-1.5">
                Game Mode
              </span>
              <div className="grid grid-cols-3 sm:grid-cols-5 gap-1.5">
                {VARIANT_LIST.map((v) => (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => onGameVariantChange(v.id)}
                    className={`rounded-lg py-1.5 px-1 text-[11px] font-semibold cursor-pointer border truncate ${
                      gameVariant === v.id
                        ? 'bg-amber-600/95 border-amber-300 text-stone-950'
                        : 'bg-stone-900/90 border-stone-700 text-stone-300 hover:border-amber-500/50'
                    }`}
                  >
                    {v.shortName}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <span className="block text-[11px] uppercase tracking-wider text-stone-400 mb-1.5">
                Match Timer
              </span>
              <div className="grid grid-cols-3 sm:grid-cols-5 gap-1.5">
                {TIME_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => onTimeControlChange(opt.value)}
                    className={`rounded-lg py-1.5 px-1 text-[11px] font-semibold cursor-pointer border ${
                      timeControl === opt.value
                        ? 'bg-amber-600/95 border-amber-300 text-stone-950'
                        : 'bg-stone-900/90 border-stone-700 text-stone-300 hover:border-amber-500/50'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <button
                type="button"
                disabled={!isSignedIn || busy}
                onClick={onCreateRoom}
                className="btn-primary-gold rounded-lg py-2.5 text-sm font-bold cursor-pointer disabled:opacity-45"
              >
                {busy ? 'Creating...' : 'Create Room'}
              </button>
              <button
                type="button"
                disabled={!isSignedIn || busy}
                onClick={onQuickMatch}
                className="btn-secondary-iron rounded-lg py-2.5 text-sm font-semibold cursor-pointer disabled:opacity-45"
              >
                Quick Match
              </button>
            </div>

            <div className="border-t border-amber-500/20 pt-3">
              <label htmlFor="pvp-join-code" className="block text-[11px] uppercase tracking-wider text-stone-400 mb-1">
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
                  onChange={(e) => setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
                  placeholder="ABC123"
                  className="flex-1 rounded-lg bg-stone-950/90 border border-amber-500/30 px-3 py-2 text-sm font-mono tracking-widest uppercase text-amber-100 focus:outline-none focus:border-amber-400"
                />
                <button
                  type="submit"
                  disabled={!isSignedIn || busy || joinCode.length !== 6}
                  className="btn-secondary-iron rounded-lg px-4 py-2 text-sm font-semibold cursor-pointer disabled:opacity-40"
                >
                  Join
                </button>
              </form>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
