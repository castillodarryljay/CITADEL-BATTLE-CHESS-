import type { PieceOnSquare, PieceType } from './types';

export const MATERIAL_POINTS: Record<PieceType, number> = {
  p: 1,
  n: 3,
  b: 3,
  r: 5,
  q: 9,
  k: 0,
};

const CHESS_START_COUNTS: Record<Exclude<PieceType, 'k'>, number> = {
  q: 1,
  r: 2,
  b: 2,
  n: 2,
  p: 8,
};

const PIECE_SORT_ORDER: Exclude<PieceType, 'k'>[] = ['q', 'r', 'b', 'n', 'p'];

export interface MaterialSummary {
  capturedByWhite: PieceType[];
  capturedByBlack: PieceType[];
  whiteMaterial: number;
  blackMaterial: number;
  /** Positive = White leads, Negative = Black leads */
  advantage: number;
  /** Dama counts (men/kings remaining) when gameVariant === 'dama' */
  damaCapturedByWhite: number;
  damaCapturedByBlack: number;
}

/**
 * Computes captured pieces and live material advantage from the current board pieces.
 * Works reliably in Local, AI, Online (even on refresh/reconnect), Chess960, and Replay!
 */
export function computeMaterialFromPieces(
  pieces: PieceOnSquare[],
  isDama: boolean = false,
): MaterialSummary {
  if (isDama) {
    let wCount = 0;
    let bCount = 0;
    let wValue = 0;
    let bValue = 0;
    for (const p of pieces) {
      const val = p.isDamaKing ? 2 : 1;
      if (p.color === 'w') {
        wCount += 1;
        wValue += val;
      } else {
        bCount += 1;
        bValue += val;
      }
    }
    const damaCapturedByWhite = Math.max(0, 12 - bCount);
    const damaCapturedByBlack = Math.max(0, 12 - wCount);
    return {
      capturedByWhite: Array(damaCapturedByWhite).fill('p'),
      capturedByBlack: Array(damaCapturedByBlack).fill('p'),
      whiteMaterial: wValue,
      blackMaterial: bValue,
      advantage: wValue - bValue,
      damaCapturedByWhite,
      damaCapturedByBlack,
    };
  }

  const wCounts: Record<PieceType, number> = { q: 0, r: 0, b: 0, n: 0, p: 0, k: 0 };
  const bCounts: Record<PieceType, number> = { q: 0, r: 0, b: 0, n: 0, p: 0, k: 0 };

  let whiteMaterial = 0;
  let blackMaterial = 0;

  for (const p of pieces) {
    if (p.color === 'w') {
      wCounts[p.type] += 1;
      whiteMaterial += MATERIAL_POINTS[p.type];
    } else {
      bCounts[p.type] += 1;
      blackMaterial += MATERIAL_POINTS[p.type];
    }
  }

  const capturedByWhite: PieceType[] = [];
  const capturedByBlack: PieceType[] = [];

  for (const type of PIECE_SORT_ORDER) {
    const missingBlack = Math.max(0, CHESS_START_COUNTS[type] - bCounts[type]);
    for (let i = 0; i < missingBlack; i++) capturedByWhite.push(type);

    const missingWhite = Math.max(0, CHESS_START_COUNTS[type] - wCounts[type]);
    for (let i = 0; i < missingWhite; i++) capturedByBlack.push(type);
  }

  return {
    capturedByWhite,
    capturedByBlack,
    whiteMaterial,
    blackMaterial,
    advantage: whiteMaterial - blackMaterial,
    damaCapturedByWhite: 0,
    damaCapturedByBlack: 0,
  };
}

export function getPieceUnicode(type: PieceType, color: 'w' | 'b', isDama = false): string {
  if (isDama) return color === 'w' ? '●' : '○';
  const map: Record<'w' | 'b', Record<PieceType, string>> = {
    w: { k: '♔', q: '♕', r: '♖', b: '♗', n: '♘', p: '♙' },
    b: { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' },
  };
  return map[color][type];
}
