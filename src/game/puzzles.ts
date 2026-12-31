import { Chess } from 'chess.js';

export interface ChessPuzzle {
  id: string;
  title: string;
  theme: string;
  difficulty: 'Easy' | 'Medium' | 'Hard';
  fen: string;
  /** UCI move strings, e.g. ['a1a8'] */
  solution: string[];
  hint: string;
  explanation: string;
}

export const TACTICAL_PUZZLES: ChessPuzzle[] = [
  {
    id: 'back-rank-rook',
    title: 'Back Rank Strike',
    theme: 'Back-Rank Mate',
    difficulty: 'Easy',
    fen: '6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1',
    solution: ['a1a8'],
    hint: 'The Black king has no escape square on the 7th rank.',
    explanation: 'Ra8# delivers an unstoppable back-rank checkmate.',
  },
  {
    id: 'scholars-mate-finish',
    title: 'Citadel Opening Trap',
    theme: 'Mate in 1',
    difficulty: 'Easy',
    fen: 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4',
    solution: ['h5f7'],
    hint: 'Attack the weak f7 pawn supported by your Bishop on c4.',
    explanation: 'Qxf7# wins instantly because the Queen is defended by the Bishop.',
  },
  {
    id: 'smothered-knight',
    title: 'Smothered Crown',
    theme: 'Smothered Mate',
    difficulty: 'Medium',
    fen: '6rk/6pp/7N/8/8/8/5PPP/6K1 w - - 0 1',
    solution: ['h6f7'],
    hint: 'Black’s king is completely boxed in by its own rook and pawns.',
    explanation: 'Nf7# is a classic smothered checkmate — no piece can capture the knight.',
  },
  {
    id: 'royal-fork',
    title: 'Knight’s Royal Fork',
    theme: 'Knight Fork',
    difficulty: 'Easy',
    fen: '4k3/8/8/3q4/4N3/8/8/4K3 w - - 0 1',
    solution: ['e4f6'],
    hint: 'A single knight leap can attack both the King and the Queen.',
    explanation: 'Nf6+ forks the Black King on e8 and Queen on d5, winning the Queen!',
  },
  {
    id: 'arabian-mate',
    title: 'Arabian Fortress',
    theme: 'Mate in 1',
    difficulty: 'Medium',
    fen: '7k/R7/5N2/8/8/8/6PP/6K1 w - - 0 1',
    solution: ['a7h7'],
    hint: 'Combine your Rook on the 7th rank with your Knight on f6.',
    explanation: 'Rh7# is the classic Arabian Mate: the knight guards h7 and cuts off g8.',
  },
  {
    id: 'ladder-finish',
    title: 'Double Rook Gate',
    theme: 'Ladder Mate',
    difficulty: 'Easy',
    fen: '4k3/R7/8/8/8/8/1R6/4K3 w - - 0 1',
    solution: ['b2b8'],
    hint: 'One rook seals the 7th rank; the other delivers mate on the 8th.',
    explanation: 'Rb8# completes the classic two-rook ladder checkmate.',
  },
  {
    id: 'queen-kiss',
    title: 'Protected Queen Mate',
    theme: 'Mate in 1',
    difficulty: 'Easy',
    fen: '6k1/5ppp/6Q1/8/8/8/1B3PPP/6K1 w - - 0 1',
    solution: ['g6g7'],
    hint: 'Your Bishop on b2 controls the long diagonal straight into Black’s king.',
    explanation: 'Qxg7# mates the king directly in front of the supporting bishop.',
  },
  {
    id: 'epaulette-mate',
    title: 'Epaulette Crown',
    theme: 'Mate in 1',
    difficulty: 'Medium',
    fen: '3rkr2/8/8/4Q3/8/8/5PPP/6K1 w - - 0 1',
    solution: ['e5e6'],
    hint: 'The Black rooks block their own king’s sideways escape squares.',
    explanation: 'Qe6# is the classic Epaulette Mate — Black’s own rooks trap the king on e8.',
  },
  {
    id: 'opera-finish',
    title: 'The Opera Game Finale',
    theme: 'Mate in 1',
    difficulty: 'Hard',
    fen: '1n2kb1r/p4ppp/8/4p1B1/4P3/8/PPP2PPP/2KR4 w k - 0 1',
    solution: ['d1d8'],
    hint: 'Your Bishop on g5 covers d8 and e7 — unleash the rook on the d-file!',
    explanation: 'Rd8# is Paul Morphy’s immortal Opera Game checkmate, supported by the Bishop on g5.',
  },
  {
    id: 'fools-mate-reverse',
    title: 'Shadow Counterstrike',
    theme: 'Mate in 1',
    difficulty: 'Easy',
    fen: 'rnbqkbnr/pppp1ppp/8/4p3/6P1/5P2/PPPPP2P/RNBQKBNR b KQkq - 0 2',
    solution: ['d8h4'],
    hint: 'White left the e1–h4 diagonal dangerously wide open.',
    explanation: 'Qh4# is the famous Fool’s Mate — the fastest possible checkmate in chess.',
  },
];

export const PUZZLE_PROGRESS_KEY = 'citadel_puzzles_progress_v1';

export interface PuzzleProgress {
  solvedIds: string[];
  streak: number;
  bestStreak: number;
  lastSolvedDate?: string;
}

export function loadPuzzleProgress(): PuzzleProgress {
  try {
    const raw = localStorage.getItem(PUZZLE_PROGRESS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        solvedIds: Array.isArray(parsed.solvedIds) ? parsed.solvedIds : [],
        streak: typeof parsed.streak === 'number' ? parsed.streak : 0,
        bestStreak: typeof parsed.bestStreak === 'number' ? parsed.bestStreak : 0,
        lastSolvedDate: typeof parsed.lastSolvedDate === 'string' ? parsed.lastSolvedDate : undefined,
      };
    }
  } catch {
    // Ignore storage error
  }
  return { solvedIds: [], streak: 0, bestStreak: 0 };
}

export function savePuzzleProgress(progress: PuzzleProgress): void {
  try {
    localStorage.setItem(PUZZLE_PROGRESS_KEY, JSON.stringify(progress));
  } catch {
    // Ignore storage error
  }
}

export function getDailyPuzzleIndex(total: number = TACTICAL_PUZZLES.length, nowMs: number = Date.now()): number {
  if (total <= 0) return 0;
  const dayNumber = Math.floor(nowMs / 86_400_000);
  return ((dayNumber % total) + total) % total;
}

export function checkPuzzleMove(
  puzzle: ChessPuzzle,
  from: string,
  to: string,
  promotion?: string,
): { legal: boolean; correct: boolean; uci: string; san?: string; nextFen?: string; isCheckmate?: boolean } {
  const chess = new Chess(puzzle.fen);
  try {
    const move = chess.move({
      from,
      to,
      promotion: promotion ?? 'q',
    });
    if (!move) return { legal: false, correct: false, uci: `${from}${to}` };
    const uci = `${move.from}${move.to}${move.promotion ?? ''}`;
    const expected = puzzle.solution[0] ?? '';
    const isCorrect = uci === expected || (puzzle.solution.length === 1 && chess.isCheckmate());
    return {
      legal: true,
      correct: isCorrect,
      uci,
      san: move.san,
      nextFen: chess.fen(),
      isCheckmate: chess.isCheckmate(),
    };
  } catch {
    return { legal: false, correct: false, uci: `${from}${to}` };
  }
}
