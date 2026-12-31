import { useState } from 'react';
import { BookOpen, Crown, MousePointerClick, Shield, Swords, Trophy, X } from 'lucide-react';

interface RulesGuideModalProps {
  onClose: () => void;
}

type GuideTab = 'modes' | 'rating' | 'controls';

export function RulesGuideModal({ onClose }: RulesGuideModalProps) {
  const [tab, setTab] = useState<GuideTab>('modes');

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4"
      style={{ background: 'rgba(10, 7, 6, 0.8)' }}
      role="dialog"
      aria-modal="true"
      aria-label="How to Play and Game Rules"
    >
      <div className="panel-stone rounded-2xl w-full max-w-lg max-h-[90dvh] flex flex-col text-stone-100 shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between border-b border-amber-500/20 px-4 sm:px-5 py-3.5 bg-stone-950/75">
          <div className="flex items-center gap-2.5">
            <BookOpen className="w-5 h-5 text-amber-400" />
            <div>
              <h2 className="font-display text-base sm:text-lg font-extrabold tracking-wide text-amber-100">
                How to Play
              </h2>
              <p className="text-[11px] text-stone-400">Game Modes, Rating Rules &amp; Controls</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close guide"
            className="p-1.5 rounded-lg text-stone-400 hover:text-amber-100 hover:bg-stone-800/80 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="grid grid-cols-3 gap-1 p-2 border-b border-amber-500/15 bg-stone-950/60">
          {[
            { id: 'modes' as const, label: 'Game Modes', icon: Swords },
            { id: 'rating' as const, label: 'Elo & Ranks', icon: Trophy },
            { id: 'controls' as const, label: 'Controls', icon: MousePointerClick },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`py-2 px-2 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer whitespace-nowrap ${
                  tab === item.id ? 'bg-amber-600 text-stone-950' : 'text-stone-300 hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                {item.label}
              </button>
            );
          })}
        </div>

        <div className="p-4 sm:p-5 overflow-y-auto history-scroll space-y-3 text-xs leading-relaxed text-stone-300">
          {tab === 'modes' && (
            <>
              <div className="pb-2.5 border-b border-amber-500/15">
                <div className="font-display text-sm font-bold text-amber-200 flex items-center gap-1.5">
                  <Crown className="w-4 h-4 text-amber-400" />
                  Classic Chess
                </div>
                <p className="mt-1">
                  Official FIDE rules including castling, en passant, pawn promotion, stalemate, threefold repetition, insufficient material, and the 50-move draw rule.
                </p>
              </div>
              <div className="pb-2.5 border-b border-amber-500/15">
                <div className="font-display text-sm font-bold text-amber-200">Filipino Dama</div>
                <p className="mt-1">
                  Played on dark squares with 12 pieces each. Captures are mandatory — if multiple jumps exist, you must take the maximum capture sequence. Flying kings (Dama) move and capture diagonally across multiple empty squares.
                </p>
              </div>
              <div className="pb-2.5 border-b border-amber-500/15">
                <div className="font-display text-sm font-bold text-amber-200">Chess960 (Fischer Random)</div>
                <p className="mt-1">
                  Back-rank pieces are randomized symmetrically with bishops on opposite colors and the king between both rooks.
                </p>
              </div>
              <div className="pb-2.5 border-b border-amber-500/15">
                <div className="font-display text-sm font-bold text-amber-200">King of the Hill (KOTH)</div>
                <p className="mt-1">
                  Standard chess plus an instant victory condition: march your King safely onto any of the four golden center squares (d4, e4, d5, e5).
                </p>
              </div>
              <div>
                <div className="font-display text-sm font-bold text-amber-200">3-Check</div>
                <p className="mt-1">
                  Deliver three legal checks against the enemy King to win immediately — or win normally by checkmate.
                </p>
              </div>
            </>
          )}

          {tab === 'rating' && (
            <>
              <div className="pb-2.5 border-b border-amber-500/15">
                <div className="font-display text-sm font-bold text-amber-200 flex items-center gap-1.5">
                  <Shield className="w-4 h-4 text-amber-400" />
                  Starting Rating: 1,200 PTS
                </div>
                <p className="mt-1">
                  Every commander starts at 1,200 Battle Points — the standard baseline so new players match evenly and move quickly to their true tier.
                </p>
              </div>
              <div className="pb-2.5 border-b border-amber-500/15">
                <div className="font-display text-sm font-bold text-amber-200">Dynamic K-Factor Calibration</div>
                <ul className="mt-1 space-y-1 text-stone-300">
                  <li>· First 10 matches (Provisional): <strong>K = 40</strong> — faster placement</li>
                  <li>· Standard players: <strong>K = 32</strong></li>
                  <li>· Established 1,800+ (30+ games): <strong>K = 20</strong></li>
                  <li>· Top tier 2,200+ (30+ games): <strong>K = 16</strong></li>
                </ul>
              </div>
              <div>
                <div className="font-display text-sm font-bold text-amber-200">Per-Mode Ratings &amp; Fair Play</div>
                <p className="mt-1">
                  Find Battle expands your Elo bracket automatically while searching. Each game mode also tracks its own separate rating, and active online matches include a 45-second server-clock disconnect grace timer.
                </p>
              </div>
            </>
          )}

          {tab === 'controls' && (
            <div className="space-y-2.5">
              <div className="flex justify-between gap-3 py-1.5 border-b border-amber-500/15">
                <span className="font-semibold text-amber-200">Tap / Click Piece</span>
                <span className="text-right">Select &amp; show legal moves</span>
              </div>
              <div className="flex justify-between gap-3 py-1.5 border-b border-amber-500/15">
                <span className="font-semibold text-amber-200">Drag / Pinch</span>
                <span className="text-right">Orbit 360° &amp; zoom camera</span>
              </div>
              <div className="flex justify-between gap-3 py-1.5 border-b border-amber-500/15">
                <span className="font-semibold text-amber-200">Right-Click Square</span>
                <span className="text-right">Mark/unmark tactical square</span>
              </div>
              <div className="flex justify-between gap-3 py-1.5 border-b border-amber-500/15">
                <span className="font-semibold text-amber-200">Online Premove</span>
                <span className="text-right">Tap your piece + target during opponent’s turn</span>
              </div>
              <div className="flex justify-between gap-3 py-1.5">
                <span className="font-semibold text-amber-200">Post-Game Replay</span>
                <span className="text-right">Review moves in 3D or copy PGN</span>
              </div>
            </div>
          )}
        </div>

        <div className="px-4 py-3 border-t border-amber-500/20 bg-stone-950/70 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="btn-primary-gold rounded-lg px-5 py-2 text-xs font-bold cursor-pointer"
          >
            Got It
          </button>
        </div>
      </div>
    </div>
  );
}
