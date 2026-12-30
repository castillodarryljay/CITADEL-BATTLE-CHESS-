import { Chess } from 'chess.js';
import type { GameOutcome, GameVariant, PieceColor } from './types';

export const KOTH_CENTER_SQUARES = ['d4', 'd5', 'e4', 'e5'] as const;

export interface VariantMeta {
  id: GameVariant;
  name: string;
  shortName: string;
  description: string;
  accent: string;
}

export const VARIANT_META: Record<GameVariant, VariantMeta> = {
  standard: {
    id: 'standard',
    name: 'Classic Chess',
    shortName: 'Classic',
    description: 'Traditional rules with castling, en passant & promotion.',
    accent: '#f59e0b',
  },
  chess960: {
    id: 'chess960',
    name: 'Chess960',
    shortName: '960',
    description: 'Randomized back rank (Fischer Random) mirrored for both armies.',
    accent: '#38bdf8',
  },
  koth: {
    id: 'koth',
    name: 'King of the Hill',
    shortName: 'KOTH',
    description: 'Win by checkmate or marching your King to the golden center.',
    accent: '#eab308',
  },
  three_check: {
    id: 'three_check',
    name: 'Three-Check',
    shortName: '3-Check',
    description: 'First army to deliver 3 checks wins the battle immediately.',
    accent: '#f87171',
  },
  dama: {
    id: 'dama',
    name: 'Filipino Dama',
    shortName: 'Dama',
    description: 'Classic Pinoy 8x8 checkers: mandatory capture, chains & flying Dama!',
    accent: '#34d399',
  },
};

export const VARIANT_LIST: VariantMeta[] = [
  VARIANT_META.standard,
  VARIANT_META.dama,
  VARIANT_META.chess960,
  VARIANT_META.koth,
  VARIANT_META.three_check,
];

/**
 * Generates a legal Chess960 (Fischer Random) back rank array (8 lowercase letters):
 * - Bishops on opposite-colored squares
 * - King strictly between the two rooks
 */
export function generateChess960BackRank(rng: () => number = Math.random): string[] {
  const rank = new Array<string>(8).fill('');

  // 1. Place dark-square bishop (indices 0,2,4,6) and light-square bishop (indices 1,3,5,7)
  const darkIdx = [0, 2, 4, 6][Math.floor(rng() * 4)];
  const lightIdx = [1, 3, 5, 7][Math.floor(rng() * 4)];
  rank[darkIdx] = 'b';
  rank[lightIdx] = 'b';

  // 2. Remaining empty indices
  const emptyIndices = () =>
    rank.map((v, i) => (v === '' ? i : -1)).filter((i) => i !== -1);

  // 3. Place queen
  const qPool = emptyIndices();
  rank[qPool[Math.floor(rng() * qPool.length)]] = 'q';

  // 4. Place 2 knights
  for (let n = 0; n < 2; n++) {
    const nPool = emptyIndices();
    rank[nPool[Math.floor(rng() * nPool.length)]] = 'n';
  }

  // 5. Place Rook - King - Rook in the last 3 empty squares
  const lastThree = emptyIndices();
  rank[lastThree[0]] = 'r';
  rank[lastThree[1]] = 'k';
  rank[lastThree[2]] = 'r';

  return rank;
}

export function generateChess960Fen(rng: () => number = Math.random): string {
  const lower = generateChess960BackRank(rng).join('');
  const upper = lower.toUpperCase();
  // Enable castling rights only when pieces sit on standard squares for full chess.js compatibility
  const canWhiteCastle = lower[0] === 'r' && lower[4] === 'k' && lower[7] === 'r';
  const castling = canWhiteCastle ? 'KQkq' : '-';
  return `${lower}/pppppppp/8/8/8/8/PPPPPPPP/${upper} w ${castling} - 0 1`;
}

export function findKingSquareOfColor(chess: Chess, color: PieceColor): string | null {
  const board = chess.board();
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const sq = board[r][c];
      if (sq && sq.type === 'k' && sq.color === color) {
        return sq.square;
      }
    }
  }
  return null;
}

export function isKingOnHill(chess: Chess, color: PieceColor): boolean {
  const kingSq = findKingSquareOfColor(chess, color);
  if (!kingSq) return false;
  return (KOTH_CENTER_SQUARES as readonly string[]).includes(kingSq);
}

export function getVariantOutcome(
  chess: Chess,
  variant: GameVariant,
  whiteChecks: number,
  blackChecks: number,
): GameOutcome | null {
  if (variant === 'koth') {
    if (isKingOnHill(chess, 'w')) return { winner: 'w', reason: 'king-of-hill' };
    if (isKingOnHill(chess, 'b')) return { winner: 'b', reason: 'king-of-hill' };
  }
  if (variant === 'three_check') {
    if (whiteChecks >= 3) return { winner: 'w', reason: 'three-check' };
    if (blackChecks >= 3) return { winner: 'b', reason: 'three-check' };
  }
  // Always prioritize checkmate ahead of any draw rule (e.g. 50-move / repetition)
  if (chess.isCheckmate()) {
    return { winner: chess.turn() === 'w' ? 'b' : 'w', reason: 'checkmate' };
  }
  if (!chess.isGameOver()) return null;
  if (chess.isStalemate()) return { winner: 'draw', reason: 'stalemate' };
  if (chess.isInsufficientMaterial()) return { winner: 'draw', reason: 'insufficient' };
  if (chess.isThreefoldRepetition()) return { winner: 'draw', reason: 'threefold' };
  return { winner: 'draw', reason: 'fifty-move' };
}
