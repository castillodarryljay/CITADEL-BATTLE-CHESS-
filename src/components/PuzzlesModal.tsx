import { useMemo, useState } from 'react';
import { Chess, type Square } from 'chess.js';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Flame,
  Lightbulb,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react';
import {
  checkPuzzleMove,
  getDailyPuzzleIndex,
  TACTICAL_PUZZLES,
  type PuzzleProgress,
} from '../game/puzzles';
import { soundEngine } from '../scene/audio';
import { PieceGlyph } from './TitleEmblem';
import type { PieceColor, PieceType } from '../game/types';

interface PuzzlesModalProps {
  progress: PuzzleProgress;
  onSolved: (puzzleId: string) => void;
  onClose: () => void;
}

const FILES = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
const RANKS_WHITE = ['8', '7', '6', '5', '4', '3', '2', '1'];
const RANKS_BLACK = ['1', '2', '3', '4', '5', '6', '7', '8'];

export function PuzzlesModal({ progress, onSolved, onClose }: PuzzlesModalProps) {
  const dailyIdx = useMemo(() => getDailyPuzzleIndex(TACTICAL_PUZZLES.length), []);
  const [index, setIndex] = useState(dailyIdx);
  const [selectedSq, setSelectedSq] = useState<string | null>(null);
  const [showHint, setShowHint] = useState(false);
  const [status, setStatus] = useState<'playing' | 'solved' | 'wrong'>('playing');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [displayFen, setDisplayFen] = useState<string>(TACTICAL_PUZZLES[dailyIdx].fen);
  const [lastMove, setLastMove] = useState<[string, string] | null>(null);

  const puzzle = TACTICAL_PUZZLES[index];
  const chess = useMemo(() => new Chess(displayFen), [displayFen]);
  const sideToMove = new Chess(puzzle.fen).turn();
  const isFlipped = sideToMove === 'b';
  const ranks = isFlipped ? RANKS_BLACK : RANKS_WHITE;
  const files = isFlipped ? [...FILES].reverse() : FILES;

  const legalTargets = useMemo(() => {
    if (!selectedSq || status !== 'playing') return new Set<string>();
    try {
      const moves = chess.moves({ square: selectedSq as Square, verbose: true });
      return new Set(moves.map((m) => m.to));
    } catch {
      return new Set<string>();
    }
  }, [chess, selectedSq, status]);

  const loadPuzzle = (nextIdx: number) => {
    const safe = ((nextIdx % TACTICAL_PUZZLES.length) + TACTICAL_PUZZLES.length) % TACTICAL_PUZZLES.length;
    setIndex(safe);
    setDisplayFen(TACTICAL_PUZZLES[safe].fen);
    setSelectedSq(null);
    setShowHint(false);
    setStatus('playing');
    setFeedback(null);
    setLastMove(null);
  };

  const handleSquareClick = (sq: string) => {
    if (status === 'solved') return;
    soundEngine.unlock();
    const piece = chess.get(sq as Square);

    if (selectedSq === sq) {
      setSelectedSq(null);
      return;
    }

    if (selectedSq && legalTargets.has(sq)) {
      const res = checkPuzzleMove(puzzle, selectedSq, sq);
      if (res.legal && res.correct && res.nextFen) {
        setDisplayFen(res.nextFen);
        setLastMove([selectedSq, sq]);
        setSelectedSq(null);
        setStatus('solved');
        setFeedback(`${res.san ?? ''} — ${puzzle.explanation}`);
        soundEngine.playPuzzleSolved();
        onSolved(puzzle.id);
      } else if (res.legal) {
        setSelectedSq(null);
        setStatus('wrong');
        setFeedback(`"${res.san ?? sq}" is legal, but there is a stronger winning move. Try again!`);
        soundEngine.playCheck();
      }
      return;
    }

    if (piece && piece.color === chess.turn()) {
      setSelectedSq(sq);
      setStatus('playing');
      setFeedback(null);
      soundEngine.playSelect();
    }
  };

  const alreadySolved = progress.solvedIds.includes(puzzle.id);
  const hintFrom = showHint ? puzzle.solution[0]?.slice(0, 2) : null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4"
      style={{ background: 'rgba(10, 7, 6, 0.82)' }}
      role="dialog"
      aria-modal="true"
      aria-label="Daily Tactical Puzzles"
    >
      <div className="panel-stone rounded-2xl w-full max-w-2xl max-h-[92dvh] flex flex-col text-stone-100 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-amber-500/20 px-4 sm:px-5 py-3 bg-stone-950/75">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <Sparkles className="w-4 h-4 text-amber-400 shrink-0" />
              <h2 className="font-display text-base sm:text-lg font-extrabold tracking-wide text-amber-100 truncate">
                Tactical Puzzles
              </h2>
              <span className="text-xs text-stone-400">·</span>
              <span className="text-xs font-semibold text-amber-300 tabular-nums whitespace-nowrap">
                {progress.solvedIds.length}/{TACTICAL_PUZZLES.length} Solved
              </span>
            </div>
            <p className="text-[11px] text-stone-400">
              {index === dailyIdx ? 'Today’s Daily Challenge' : `Puzzle ${index + 1} of ${TACTICAL_PUZZLES.length}`} ·{' '}
              {sideToMove === 'w' ? 'White to move' : 'Black to move'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close tactical puzzles"
            className="p-1.5 rounded-lg text-stone-400 hover:text-amber-100 hover:bg-stone-800/80 cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-5 overflow-y-auto history-scroll flex-1 grid grid-cols-1 sm:grid-cols-[1fr_220px] gap-4 items-start">
          {/* Interactive Tactical Board */}
          <div className="w-full max-w-[360px] mx-auto">
            <div className="grid grid-cols-8 rounded-lg overflow-hidden border-2 border-amber-500/40 shadow-2xl aspect-square">
              {ranks.map((r, rIdx) =>
                files.map((f, fIdx) => {
                  const sq = `${f}${r}`;
                  const isLight = (rIdx + fIdx) % 2 === 0;
                  const piece = chess.get(sq as Square);
                  const isSelected = selectedSq === sq;
                  const isTarget = legalTargets.has(sq);
                  const isLast = lastMove && (lastMove[0] === sq || lastMove[1] === sq);
                  const isHint = hintFrom === sq;

                  let bgClass = isLight ? 'bg-[#d6c2a3]' : 'bg-[#6b4f3a]';
                  if (isLast) bgClass = isLight ? 'bg-amber-300/90' : 'bg-amber-600/85';
                  if (isSelected) bgClass = 'bg-amber-400/95';
                  if (isHint && !isSelected) bgClass = 'bg-sky-400/85';

                  return (
                    <button
                      key={sq}
                      type="button"
                      onClick={() => handleSquareClick(sq)}
                      aria-label={`${sq}${piece ? ` ${piece.color === 'w' ? 'White' : 'Black'} ${piece.type}` : ''}`}
                      className={`relative flex items-center justify-center cursor-pointer transition-colors ${bgClass}`}
                    >
                      {fIdx === 0 && (
                        <span
                          className={`absolute top-0.5 left-0.5 text-[8px] font-bold leading-none ${
                            isLight ? 'text-[#5b3f2b]/70' : 'text-[#e8d9be]/70'
                          }`}
                        >
                          {r}
                        </span>
                      )}
                      {rIdx === 7 && (
                        <span
                          className={`absolute bottom-0.5 right-0.5 text-[8px] font-bold leading-none ${
                            isLight ? 'text-[#5b3f2b]/70' : 'text-[#e8d9be]/70'
                          }`}
                        >
                          {f}
                        </span>
                      )}
                      {isTarget && !piece && (
                        <span className="w-2.5 h-2.5 rounded-full bg-emerald-500/80 shadow" />
                      )}
                      {isTarget && piece && (
                        <span className="absolute inset-0.5 rounded-full border-2 border-red-500/90 pointer-events-none" />
                      )}
                      {piece && (
                        <PieceGlyph
                          type={piece.type as PieceType}
                          color={piece.color as PieceColor}
                          className="text-[clamp(1.3rem,5vw,2.15rem)] leading-none select-none drop-shadow-[0_1px_1px_rgba(0,0,0,0.65)]"
                        />
                      )}
                    </button>
                  );
                }),
              )}
            </div>
          </div>

          {/* Info & Controls */}
          <div className="space-y-3">
            <div>
              <div className="flex items-center gap-1.5 text-[11px] text-stone-400">
                <span className="font-semibold text-amber-300">{puzzle.theme}</span>
                <span>·</span>
                <span>{puzzle.difficulty}</span>
              </div>
              <h3 className="font-display text-lg font-extrabold text-amber-100 mt-0.5 flex items-center gap-1.5">
                {puzzle.title}
                {alreadySolved && <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />}
              </h3>
            </div>

            <div className="flex items-center justify-between text-xs bg-stone-950/80 border border-amber-500/20 rounded-lg px-3 py-2">
              <span className="flex items-center gap-1.5 text-stone-300">
                <Flame className="w-3.5 h-3.5 text-orange-400" />
                Streak
              </span>
              <span className="font-display font-bold text-orange-300 tabular-nums">
                {progress.streak} (Best {progress.bestStreak})
              </span>
            </div>

            {feedback && (
              <div
                className={`rounded-lg px-3 py-2 text-xs leading-relaxed border ${
                  status === 'solved'
                    ? 'bg-emerald-950/60 border-emerald-500/40 text-emerald-200'
                    : 'bg-red-950/60 border-red-500/40 text-red-200'
                }`}
              >
                {feedback}
              </div>
            )}

            {showHint && status !== 'solved' && (
              <div className="rounded-lg px-3 py-2 text-xs leading-relaxed bg-sky-950/60 border border-sky-500/40 text-sky-200">
                <strong className="text-sky-300">Hint:</strong> {puzzle.hint}
              </div>
            )}

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setShowHint(true);
                  soundEngine.playHint();
                }}
                disabled={status === 'solved'}
                className="btn-secondary-iron rounded-lg py-2 px-2.5 text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Lightbulb className="w-3.5 h-3.5 text-sky-400" />
                Hint
              </button>
              <button
                type="button"
                onClick={() => loadPuzzle(index)}
                className="btn-secondary-iron rounded-lg py-2 px-2.5 text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset
              </button>
            </div>

            {status === 'solved' && (
              <button
                type="button"
                onClick={() => loadPuzzle(index + 1)}
                className="btn-primary-gold w-full rounded-lg py-2.5 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                Next Puzzle
                <ChevronRight className="w-4 h-4" />
              </button>
            )}

            <div className="flex items-center justify-between pt-2 border-t border-amber-500/15">
              <button
                type="button"
                onClick={() => loadPuzzle(index - 1)}
                className="text-xs font-semibold text-stone-300 hover:text-amber-200 inline-flex items-center gap-1 cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
                Prev
              </button>
              <button
                type="button"
                onClick={() => loadPuzzle(dailyIdx)}
                className="text-[11px] font-semibold text-amber-300 hover:text-amber-200 underline cursor-pointer"
              >
                Daily #{dailyIdx + 1}
              </button>
              <button
                type="button"
                onClick={() => loadPuzzle(index + 1)}
                className="text-xs font-semibold text-stone-300 hover:text-amber-200 inline-flex items-center gap-1 cursor-pointer"
              >
                Next
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
