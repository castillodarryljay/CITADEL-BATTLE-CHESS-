import { Award, Copy, Crown, FileText, History, Palette, Play, RotateCcw, Swords, X } from 'lucide-react';
import { APP_CREATOR, APP_VERSION } from '../game/appMeta';
import type {
  GameMode,
  GameOutcome,
  GameSettings,
  GraphicsQuality,
  PieceColor,
  PieceType,
} from '../game/types';
import type { AboutLegalTab } from './AboutLegalModal';
import { PieceGlyph } from './TitleEmblem';
import { PWAInstallButton } from './PWAInstallButton';

export function PromotionModal({
  color,
  onSelect,
}: {
  color: PieceColor;
  onSelect: (piece: PieceType) => void;
}) {
  const options: Array<{ type: PieceType; label: string }> = [
    { type: 'q', label: 'Queen' },
    { type: 'r', label: 'Rook' },
    { type: 'b', label: 'Bishop' },
    { type: 'n', label: 'Knight' },
  ];
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: 'rgba(12, 9, 8, 0.78)' }}
      role="dialog"
      aria-modal="true"
      aria-label="Promote Pawn"
    >
      <div className="panel-stone rounded-xl p-5 w-full max-w-sm max-h-[90dvh] overflow-y-auto history-scroll text-center">
        <h2 className="font-display text-lg font-bold text-amber-100 mb-4">
          Promote Pawn
        </h2>
        <div className="grid grid-cols-4 gap-2.5">
          {options.map((opt) => (
            <button
              key={opt.type}
              type="button"
              onClick={() => onSelect(opt.type)}
              className="btn-secondary-iron rounded-lg py-3 flex flex-col items-center gap-1 cursor-pointer"
            >
              <PieceGlyph type={opt.type} color={color} className="text-3xl leading-none" />
              <span className="text-[11px] font-medium text-stone-200">{opt.label}</span>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

export function SettingsModal({
  settings,
  onChange,
  onOpenCustomize,
  onResetDefaults,
  onOpenAboutLegal,
  onClose,
}: {
  settings: GameSettings;
  onChange: (next: GameSettings) => void;
  onOpenCustomize?: () => void;
  onResetDefaults?: () => void;
  onOpenAboutLegal?: (tab: AboutLegalTab) => void;
  onClose: () => void;
}) {
  const qualities: GraphicsQuality[] = ['low', 'medium', 'high'];

  const toggle = (key: keyof Pick<GameSettings, 'battlesEnabled' | 'muted' | 'autoFlipCamera' | 'showFloatingIcons'>) => {
    onChange({ ...settings, [key]: !settings[key] });
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center p-4"
      style={{ background: 'rgba(12, 9, 8, 0.72)' }}
      role="dialog"
      aria-modal="true"
      aria-label="Game Settings"
    >
      <div className="panel-stone rounded-xl p-5 w-full max-w-sm max-h-[90dvh] overflow-y-auto history-scroll space-y-4">
        <div className="flex items-center justify-between border-b border-amber-500/20 pb-2.5">
          <h2 className="font-display text-lg font-bold text-amber-100">Settings</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="p-1 rounded-lg text-stone-400 hover:text-amber-100 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="space-y-2.5">
          {[
            { key: 'battlesEnabled' as const, label: 'Capture Battle Cutscenes' },
            { key: 'autoFlipCamera' as const, label: 'Flip Camera to Turn (2P Local)' },
            { key: 'showFloatingIcons' as const, label: 'Floating Piece Icons' },
            { key: 'muted' as const, label: 'Mute Sound Effects' },
          ].map((item) => (
            <label
              key={item.key}
              className="flex items-center justify-between text-sm text-stone-200 py-1.5 cursor-pointer"
            >
              <span>{item.label}</span>
              <button
                type="button"
                role="switch"
                aria-checked={settings[item.key]}
                aria-label={item.label}
                onClick={() => toggle(item.key)}
                className={`w-11 h-6 rounded-full transition-colors p-0.5 cursor-pointer ${
                  settings[item.key] ? 'bg-amber-500' : 'bg-stone-700'
                }`}
              >
                <span
                  className={`block w-5 h-5 rounded-full bg-stone-950 transition-transform ${
                    settings[item.key] ? 'translate-x-5' : 'translate-x-0'
                  }`}
                />
              </button>
            </label>
          ))}
        </div>

        <div className="pt-1 border-t border-amber-500/20">
          <span className="block text-[11px] uppercase tracking-wider text-stone-400 mb-2">
            Graphics Quality
          </span>
          <div className="grid grid-cols-3 gap-2">
            {qualities.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => onChange({ ...settings, graphicsQuality: q })}
                className={`py-2 rounded-lg text-xs font-semibold capitalize border cursor-pointer ${
                  settings.graphicsQuality === q
                    ? 'bg-amber-600 border-amber-300 text-stone-950'
                    : 'bg-stone-900 border-stone-700 text-stone-300 hover:border-amber-500/50'
                }`}
              >
                {q}
              </button>
            ))}
          </div>
        </div>

        <div className="pt-2.5 border-t border-amber-500/20 space-y-2">
          {onOpenCustomize && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenCustomize();
              }}
              className="btn-secondary-iron w-full rounded-lg py-2 text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Palette className="w-3.5 h-3.5 text-amber-400" />
              Customize Board, Sky &amp; Armies
            </button>
          )}
          {onResetDefaults && (
            <button
              type="button"
              onClick={onResetDefaults}
              className="btn-secondary-iron w-full rounded-lg py-2 text-xs font-semibold inline-flex items-center justify-center gap-1.5 text-stone-300 hover:text-amber-100 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset Settings to Default
            </button>
          )}
          <PWAInstallButton variant="settings" />
          <p className="text-[11px] text-stone-400 leading-snug text-center">
            Once loaded online once, 3D armies cache locally so 2P Local &amp; vs AI work offline.
          </p>
        </div>

        <div className="pt-2.5 border-t border-amber-500/20 space-y-2">
          <div className="flex items-center justify-between text-[11px] text-stone-400 px-0.5">
            <span>
              Version <strong className="font-mono text-amber-200">v{APP_VERSION}</strong>
            </span>
            <span>
              Creator: <strong className="text-amber-300 tracking-wide">{APP_CREATOR}</strong>
            </span>
          </div>
          {onOpenAboutLegal && (
            <div className="grid grid-cols-3 gap-1.5">
              <button
                type="button"
                onClick={() => onOpenAboutLegal('about')}
                className="btn-secondary-iron rounded-lg py-1.5 px-1 text-[11px] font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
              >
                <Crown className="w-3 h-3 text-amber-400 shrink-0" />
                About
              </button>
              <button
                type="button"
                onClick={() => onOpenAboutLegal('updates')}
                className="btn-secondary-iron rounded-lg py-1.5 px-1 text-[11px] font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
              >
                <History className="w-3 h-3 text-emerald-400 shrink-0" />
                Updates
              </button>
              <button
                type="button"
                onClick={() => onOpenAboutLegal('terms')}
                className="btn-secondary-iron rounded-lg py-1.5 px-1 text-[11px] font-semibold inline-flex items-center justify-center gap-1 cursor-pointer"
              >
                <FileText className="w-3 h-3 text-sky-400 shrink-0" />
                Terms
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function GameOverModal({
  outcome,
  mode,
  playerColor,
  moveCount,
  rematchVotes,
  captureCount = 0,
  whiteLabel = 'Adventurers',
  blackLabel = 'Skeletons',
  ratingDelta,
  newRating,
  onOpenProfile,
  onReviewMatch,
  onCopyPgn,
  onRestart,
  onRematch,
  onTitle,
}: {
  outcome: GameOutcome;
  mode: GameMode;
  playerColor: PieceColor;
  moveCount: number;
  rematchVotes: PieceColor[];
  captureCount?: number;
  whiteLabel?: string;
  blackLabel?: string;
  ratingDelta?: number;
  newRating?: number;
  onOpenProfile?: () => void;
  onReviewMatch?: () => void;
  onCopyPgn?: () => void;
  onRestart: () => void;
  onRematch: () => void;
  onTitle: () => void;
}) {
  const reasonLabel: Record<GameOutcome['reason'], string> = {
    checkmate: 'Checkmate',
    stalemate: 'Stalemate (Draw)',
    insufficient: 'Insufficient Material',
    threefold: 'Threefold Repetition',
    'fifty-move': '50-Move Rule',
    timeout: 'Time Expired',
    resign: 'Resignation',
    agreement: 'Draw by Agreement',
    disconnect: 'Opponent Forfeited',
    'king-of-hill': 'King Reached the Hill!',
    'three-check': 'Three Checks Delivered!',
    'dama-capture': 'All Opponent Pieces Captured!',
    'dama-blocked': 'No Legal Moves Left!',
  };

  const reasonDetail: Partial<Record<GameOutcome['reason'], string>> = {
    checkmate: 'The enemy King is in check with no way to escape.',
    stalemate: 'The King is NOT in check, but has no legal moves — a draw by official chess rules.',
    insufficient: 'Neither army has enough pieces left to force a checkmate.',
    threefold: 'The exact same board position was repeated three times.',
    'fifty-move': '50 moves passed without a pawn push or capture.',
  };

  const title =
    outcome.winner === 'draw'
      ? 'Draw'
      : mode === 'online'
        ? outcome.winner === playerColor
          ? 'Victory'
          : 'Defeat'
        : mode === 'ai'
          ? outcome.winner === 'w'
            ? 'Victory!'
            : 'AI Wins'
          : outcome.winner === 'w'
            ? `${whiteLabel} Win`
            : `${blackLabel} Win`;

  const alreadyVoted = rematchVotes.includes(playerColor);
  const detail = reasonDetail[outcome.reason];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: 'rgba(10, 7, 6, 0.8)' }}
      role="dialog"
      aria-modal="true"
      aria-label="Match Result"
    >
      <div className="panel-stone rounded-2xl p-6 w-full max-w-sm max-h-[90dvh] overflow-y-auto history-scroll text-center space-y-4">
        <div
          className={`mx-auto w-16 h-16 rounded-full flex items-center justify-center border-2 crest-pop ${
            outcome.winner === 'draw'
              ? 'bg-stone-900 border-stone-400/60 text-stone-200'
              : 'bg-amber-950/90 border-amber-400 text-amber-300 shadow-[0_0_24px_rgba(245,158,11,0.32)]'
          }`}
        >
          {outcome.winner === 'draw' ? <Swords className="w-8 h-8" /> : <Crown className="w-8 h-8" />}
        </div>
        <div>
          <h2 className="font-display text-2xl sm:text-3xl font-extrabold tracking-wide text-amber-100">
            {title}
          </h2>
          <p className="text-sm font-semibold text-amber-300/95 mt-1">{reasonLabel[outcome.reason]}</p>
          {detail && (
            <p className="text-xs text-stone-300/90 mt-1.5 leading-relaxed px-2">{detail}</p>
          )}
        </div>

        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="rounded-lg bg-stone-950/85 border border-amber-500/20 py-2">
            <div className="text-[9px] uppercase tracking-wider text-stone-400">Moves</div>
            <div className="font-display text-lg font-bold text-stone-100 tabular-nums">{moveCount}</div>
          </div>
          <div className="rounded-lg bg-stone-950/85 border border-amber-500/20 py-2">
            <div className="text-[9px] uppercase tracking-wider text-stone-400">Captures</div>
            <div className="font-display text-lg font-bold text-amber-200 tabular-nums">{captureCount}</div>
          </div>
          <div className="rounded-lg bg-stone-950/85 border border-amber-500/20 py-2">
            <div className="text-[9px] uppercase tracking-wider text-stone-400">Mode</div>
            <div className="font-display text-sm font-bold text-stone-100 capitalize pt-1">{mode}</div>
          </div>
        </div>

        {ratingDelta !== undefined && (
          <div className="rounded-xl bg-amber-950/40 border border-amber-500/30 p-2.5 text-center space-y-1">
            <div className="flex items-center justify-center gap-1.5 text-[10px] uppercase font-bold tracking-wider text-amber-300">
              <Award className="w-3.5 h-3.5 text-amber-400" />
              <span>Online Battle Points</span>
            </div>
            <div className="flex items-center justify-center gap-2">
              <span
                className={`font-display text-xl font-extrabold ${
                  ratingDelta > 0
                    ? 'text-emerald-400'
                    : ratingDelta < 0
                      ? 'text-red-400'
                      : 'text-stone-300'
                }`}
              >
                {ratingDelta > 0 ? `+${ratingDelta}` : ratingDelta} PTS
              </span>
              {newRating !== undefined && (
                <span className="text-xs text-stone-300 font-semibold">
                  (Total: {newRating.toLocaleString()} PTS)
                </span>
              )}
            </div>
            {onOpenProfile && (
              <button
                type="button"
                onClick={onOpenProfile}
                className="text-[11px] text-amber-300 hover:text-amber-200 underline font-medium cursor-pointer pt-0.5"
              >
                View Profile &amp; Rating Progress →
              </button>
            )}
          </div>
        )}

        <div className="flex flex-col gap-2">
          {mode === 'online' ? (
            <button
              type="button"
              onClick={onRematch}
              disabled={alreadyVoted}
              className="btn-primary-gold rounded-lg py-2.5 text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
            >
              <RotateCcw className="w-4 h-4" />
              {alreadyVoted
                ? `Waiting for Opponent (${rematchVotes.length}/2)`
                : rematchVotes.length > 0
                  ? 'Accept Rematch'
                  : 'Request Rematch'}
            </button>
          ) : (
            <button
              type="button"
              data-start="true"
              onClick={onRestart}
              className="btn-primary-gold rounded-lg py-2.5 text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              Play Again
            </button>
          )}
          {(onReviewMatch || onCopyPgn) && (
            <div className="grid grid-cols-2 gap-2">
              {onReviewMatch && (
                <button
                  type="button"
                  onClick={onReviewMatch}
                  className="btn-secondary-iron rounded-lg py-2 px-3 text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5 text-amber-400" />
                  Review 3D
                </button>
              )}
              {onCopyPgn && (
                <button
                  type="button"
                  onClick={onCopyPgn}
                  className="btn-secondary-iron rounded-lg py-2 px-3 text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5 text-sky-400" />
                  Copy PGN
                </button>
              )}
            </div>
          )}
          <button
            type="button"
            onClick={onTitle}
            className="btn-secondary-iron rounded-lg py-2 text-sm font-semibold cursor-pointer"
          >
            Return to Title
          </button>
        </div>
      </div>
    </div>
  );
}
