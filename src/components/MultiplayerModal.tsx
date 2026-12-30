import { useState } from 'react';
import { Check, Copy, Link2, ShieldCheck, Smartphone, Swords, Users, X } from 'lucide-react';
import type { TimeControlSeconds } from '../game/types';

interface MultiplayerModalProps {
  nickname: string;
  onNicknameChange: (name: string) => void;
  timeControl: TimeControlSeconds;
  onTimeControlChange: (tc: TimeControlSeconds) => void;
  connected: boolean;
  onlineUnavailable: boolean;
  waitingRoomCode: string | null;
  quickMatchSearching: boolean;
  error: string | null;
  onRetryConnect: () => void;
  onCreateRoom: () => void;
  onJoinRoom: (code: string) => void;
  onQuickMatch: () => void;
  onCancelQuickMatch: () => void;
  onLeaveWaitingRoom: () => void;
  onClose: () => void;
}

const TIME_OPTIONS: Array<{ value: TimeControlSeconds; label: string }> = [
  { value: 300, label: '5 min' },
  { value: 600, label: '10 min' },
  { value: 900, label: '15 min' },
  { value: 0, label: 'No Limit' },
];

export function MultiplayerModal({
  nickname,
  onNicknameChange,
  timeControl,
  onTimeControlChange,
  connected,
  onlineUnavailable,
  waitingRoomCode,
  quickMatchSearching,
  error,
  onRetryConnect,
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

        {/* Mode tabs */}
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
              How two different phones connect:
            </p>
            <ol className="list-decimal list-inside space-y-2">
              <li>
                <strong className="text-stone-100">Publish the app</strong> so both phones get a shared public HTTPS URL (instead of localhost).
              </li>
              <li>
                Open that published link on <strong className="text-stone-100">Phone 1</strong>, tap Online PvP, choose a timer, and press <strong className="text-stone-100">Create Room</strong>.
              </li>
              <li>
                Send the <strong className="text-stone-100">6-character room code</strong> or tap <strong className="text-stone-100">Copy Invite Link</strong> and send it to <strong className="text-stone-100">Phone 2</strong>.
              </li>
              <li>
                Phone 2 opens the invite link (or types the code) to join automatically. Each phone faces its own army, and the server keeps clocks &amp; validates every move.
              </li>
            </ol>
            <div className="p-3 rounded-lg bg-stone-950/75 border border-amber-500/20 flex items-start gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              <span>
                <strong className="text-stone-100">Deploying on Vercel?</strong> Vercel serves the frontend &amp; offline PWA cleanly, while persistent WebSockets require a Node host (Render, Railway, Fly.io, or Cloud Run) running <code className="text-amber-200">npm start</code>. Set <code className="text-amber-200">VITE_WS_URL</code> in Vercel to <code className="text-amber-200">wss://your-server/ws</code>.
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
              Time control: {timeControl === 0 ? 'Unlimited' : `${timeControl / 60} min`}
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
          <div className="space-y-4">
            {!connected && onlineUnavailable ? (
              <div className="text-xs px-3 py-2.5 rounded-lg bg-amber-950/70 border border-amber-500/40 text-amber-100 space-y-2">
                <p>
                  {typeof navigator !== 'undefined' && !navigator.onLine
                    ? 'You are offline. Reconnect to play online PvP — 2P Local and vs AI work offline right now.'
                    : 'Match server unreachable. If hosted on Vercel, configure VITE_WS_URL to point at the Node WebSocket server (npm start). Local 2P & vs AI work without it.'}
                </p>
                <button
                  type="button"
                  onClick={onRetryConnect}
                  className="btn-secondary-iron rounded px-2.5 py-1 text-[11px] font-semibold cursor-pointer"
                >
                  Retry Connection
                </button>
              </div>
            ) : !connected ? (
              <div className="text-xs px-3 py-2 rounded-lg bg-amber-950/70 border border-amber-500/35 text-amber-200">
                Connecting to match server...
              </div>
            ) : null}
            {error && (
              <div className="text-xs px-3 py-2 rounded-lg bg-red-950/80 border border-red-500/45 text-red-200" role="alert">
                {error}
              </div>
            )}

            <div>
              <label htmlFor="pvp-nickname" className="block text-[11px] uppercase tracking-wider text-stone-400 mb-1">
                Commander Nickname
              </label>
              <input
                id="pvp-nickname"
                type="text"
                maxLength={20}
                value={nickname}
                onChange={(e) => onNicknameChange(e.target.value)}
                placeholder="Enter your nickname"
                className="w-full rounded-lg bg-stone-950/90 border border-amber-500/30 px-3 py-2 text-sm text-stone-100 focus:outline-none focus:border-amber-400"
              />
            </div>

            <div>
              <span className="block text-[11px] uppercase tracking-wider text-stone-400 mb-1.5">
                Match Timer
              </span>
              <div className="grid grid-cols-4 gap-1.5">
                {TIME_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => onTimeControlChange(opt.value)}
                    className={`rounded-lg py-2 text-xs font-semibold cursor-pointer border ${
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
                disabled={!connected}
                onClick={onCreateRoom}
                className="btn-primary-gold rounded-lg py-2.5 text-sm font-bold cursor-pointer disabled:opacity-50"
              >
                Create Room
              </button>
              <button
                type="button"
                disabled={!connected}
                onClick={onQuickMatch}
                className="btn-secondary-iron rounded-lg py-2.5 text-sm font-semibold cursor-pointer disabled:opacity-50"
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
                  disabled={!connected || joinCode.length !== 6}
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
