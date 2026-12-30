import { Chess, type Move, type Square } from 'chess.js';
import type {
  AIDifficulty,
  GameOutcome,
  MoveEventPayload,
  PieceColor,
  PieceOnSquare,
  PieceType,
} from './types';

export const PIECE_VALUES: Record<PieceType, number> = {
  p: 100,
  n: 320,
  b: 330,
  r: 500,
  q: 900,
  k: 20000,
};

// Piece-square tables from White's perspective (index 0 = a8, index 63 = h1)
const PAWN_PST = [
  0, 0, 0, 0, 0, 0, 0, 0,
  50, 50, 50, 50, 50, 50, 50, 50,
  10, 10, 20, 30, 30, 20, 10, 10,
  5, 5, 10, 25, 25, 10, 5, 5,
  0, 0, 0, 20, 20, 0, 0, 0,
  5, -5, -10, 0, 0, -10, -5, 5,
  5, 10, 10, -20, -20, 10, 10, 5,
  0, 0, 0, 0, 0, 0, 0, 0,
];

const KNIGHT_PST = [
  -50, -40, -30, -30, -30, -30, -40, -50,
  -40, -20, 0, 0, 0, 0, -20, -40,
  -30, 0, 10, 15, 15, 10, 0, -30,
  -30, 5, 15, 20, 20, 15, 5, -30,
  -30, 0, 15, 20, 20, 15, 0, -30,
  -30, 5, 10, 15, 15, 10, 5, -30,
  -40, -20, 0, 5, 5, 0, -20, -40,
  -50, -40, -30, -30, -30, -30, -40, -50,
];

const BISHOP_PST = [
  -20, -10, -10, -10, -10, -10, -10, -20,
  -10, 0, 0, 0, 0, 0, 0, -10,
  -10, 0, 5, 10, 10, 5, 0, -10,
  -10, 5, 5, 10, 10, 5, 5, -10,
  -10, 0, 10, 10, 10, 10, 0, -10,
  -10, 10, 10, 10, 10, 10, 10, -10,
  -10, 5, 0, 0, 0, 0, 5, -10,
  -20, -10, -10, -10, -10, -10, -10, -20,
];

const ROOK_PST = [
  0, 0, 0, 0, 0, 0, 0, 0,
  5, 10, 10, 10, 10, 10, 10, 5,
  -5, 0, 0, 0, 0, 0, 0, -5,
  -5, 0, 0, 0, 0, 0, 0, -5,
  -5, 0, 0, 0, 0, 0, 0, -5,
  -5, 0, 0, 0, 0, 0, 0, -5,
  -5, 0, 0, 0, 0, 0, 0, -5,
  0, 0, 0, 5, 5, 0, 0, 0,
];

const QUEEN_PST = [
  -20, -10, -10, -5, -5, -10, -10, -20,
  -10, 0, 0, 0, 0, 0, 0, -10,
  -10, 0, 5, 5, 5, 5, 0, -10,
  -5, 0, 5, 5, 5, 5, 0, -5,
  0, 0, 5, 5, 5, 5, 0, -5,
  -10, 5, 5, 5, 5, 5, 0, -10,
  -10, 0, 5, 0, 0, 0, 0, -10,
  -20, -10, -10, -5, -5, -10, -10, -20,
];

const KING_PST = [
  -30, -40, -40, -50, -50, -40, -40, -30,
  -30, -40, -40, -50, -50, -40, -40, -30,
  -30, -40, -40, -50, -50, -40, -40, -30,
  -30, -40, -40, -50, -50, -40, -40, -30,
  -20, -30, -30, -40, -40, -30, -30, -20,
  -10, -20, -20, -20, -20, -20, -20, -10,
  20, 20, 0, 0, 0, 0, 20, 20,
  20, 30, 10, 0, 0, 10, 30, 20,
];

const PST_MAP: Record<PieceType, number[]> = {
  p: PAWN_PST,
  n: KNIGHT_PST,
  b: BISHOP_PST,
  r: ROOK_PST,
  q: QUEEN_PST,
  k: KING_PST,
};

export function moveToPayload(move: Move, fenAfter: string, moveNumber: number): MoveEventPayload {
  const isEnPassant = move.flags.includes('e');
  const isCastleKingSide = move.flags.includes('k');
  const isCastleQueenSide = move.flags.includes('q');
  let capturedSquare: string | undefined;
  if (move.captured) {
    if (isEnPassant) {
      const targetFile = move.to[0];
      const originRank = move.from[1];
      capturedSquare = `${targetFile}${originRank}`;
    } else {
      capturedSquare = move.to;
    }
  }
  return {
    from: move.from,
    to: move.to,
    piece: move.piece as PieceType,
    color: move.color as PieceColor,
    san: move.san,
    flags: move.flags,
    captured: move.captured as PieceType | undefined,
    capturedSquare,
    promotion: move.promotion as PieceType | undefined,
    isCastleKingSide,
    isCastleQueenSide,
    isEnPassant,
    fenAfter,
    moveNumber,
  };
}

export function getBoardPieces(chess: Chess): PieceOnSquare[] {
  const board = chess.board();
  const pieces: PieceOnSquare[] = [];
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const sq = board[r][c];
      if (sq) {
        pieces.push({
          square: sq.square,
          type: sq.type as PieceType,
          color: sq.color as PieceColor,
        });
      }
    }
  }
  return pieces;
}

export function getLegalMovesForSquare(chess: Chess, square: string): Move[] {
  try {
    return chess.moves({ square: square as Square, verbose: true });
  } catch {
    return [];
  }
}

export function needsPromotion(chess: Chess, from: string, to: string): boolean {
  const moves = getLegalMovesForSquare(chess, from);
  return moves.some((m) => m.to === to && Boolean(m.promotion));
}

export function getGameOutcome(chess: Chess): GameOutcome | null {
  if (chess.isCheckmate()) {
    return {
      winner: chess.turn() === 'w' ? 'b' : 'w',
      reason: 'checkmate',
    };
  }
  if (!chess.isGameOver()) return null;
  if (chess.isStalemate()) {
    return { winner: 'draw', reason: 'stalemate' };
  }
  if (chess.isInsufficientMaterial()) {
    return { winner: 'draw', reason: 'insufficient' };
  }
  if (chess.isThreefoldRepetition()) {
    return { winner: 'draw', reason: 'threefold' };
  }
  return { winner: 'draw', reason: 'fifty-move' };
}

export function getCapturedPieces(history: MoveEventPayload[]): {
  byWhite: PieceType[];
  byBlack: PieceType[];
} {
  const byWhite: PieceType[] = [];
  const byBlack: PieceType[] = [];
  const order: Record<PieceType, number> = { q: 0, r: 1, b: 2, n: 3, p: 4, k: 5 };
  for (const m of history) {
    if (m.captured) {
      if (m.color === 'w') byWhite.push(m.captured);
      else byBlack.push(m.captured);
    }
  }
  byWhite.sort((a, b) => order[a] - order[b]);
  byBlack.sort((a, b) => order[a] - order[b]);
  return { byWhite, byBlack };
}

export function getMaterialAdvantage(captured: {
  byWhite: PieceType[];
  byBlack: PieceType[];
}): number {
  const val = (list: PieceType[]) =>
    list.reduce((sum, p) => sum + Math.round(PIECE_VALUES[p] / 100), 0);
  return val(captured.byWhite) - val(captured.byBlack);
}

export function findKingSquare(chess: Chess, color: PieceColor): string | null {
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

export function evaluateBoard(chess: Chess): number {
  if (chess.isCheckmate()) {
    return chess.turn() === 'w' ? -99999 : 99999;
  }
  if (chess.isDraw()) return 0;

  let score = 0;
  const board = chess.board();
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const piece = board[r][c];
      if (!piece) continue;
      const type = piece.type as PieceType;
      const pstIndex = piece.color === 'w' ? r * 8 + c : (7 - r) * 8 + c;
      const value = PIECE_VALUES[type] + PST_MAP[type][pstIndex];
      score += piece.color === 'w' ? value : -value;
    }
  }
  return score;
}

function orderMoves(moves: Move[]): Move[] {
  return [...moves].sort((a, b) => {
    const scoreMove = (m: Move) => {
      let s = 0;
      if (m.captured) {
        s += 10 * PIECE_VALUES[m.captured as PieceType] - PIECE_VALUES[m.piece as PieceType];
      }
      if (m.promotion) s += 800;
      if (m.san.includes('+')) s += 50;
      if (m.san.includes('#')) s += 10000;
      return s;
    };
    return scoreMove(b) - scoreMove(a);
  });
}

function minimax(
  chess: Chess,
  depth: number,
  alpha: number,
  beta: number,
  maximizing: boolean,
): number {
  if (depth === 0 || chess.isGameOver()) {
    const base = evaluateBoard(chess);
    // Prefer faster mates
    if (base > 90000) return base + depth * 100;
    if (base < -90000) return base - depth * 100;
    return base;
  }

  const moves = orderMoves(chess.moves({ verbose: true }));
  if (maximizing) {
    let maxEval = -Infinity;
    for (const move of moves) {
      chess.move(move);
      const evalScore = minimax(chess, depth - 1, alpha, beta, false);
      chess.undo();
      if (evalScore > maxEval) maxEval = evalScore;
      if (evalScore > alpha) alpha = evalScore;
      if (beta <= alpha) break;
    }
    return maxEval;
  } else {
    let minEval = Infinity;
    for (const move of moves) {
      chess.move(move);
      const evalScore = minimax(chess, depth - 1, alpha, beta, true);
      chess.undo();
      if (evalScore < minEval) minEval = evalScore;
      if (evalScore < beta) beta = evalScore;
      if (beta <= alpha) break;
    }
    return minEval;
  }
}

export function findBestMove(
  fen: string,
  difficulty: AIDifficulty,
  rng: () => number = Math.random,
): { from: string; to: string; promotion?: PieceType } | null {
  const chess = new Chess(fen);
  const moves = chess.moves({ verbose: true });
  if (moves.length === 0) return null;

  if (difficulty === 'easy') {
    // 45% chance to take a capture or check, otherwise random legal move
    const tactical = moves.filter((m) => m.captured || m.san.includes('#') || m.san.includes('+'));
    const mates = moves.filter((m) => m.san.includes('#'));
    if (mates.length > 0) {
      return { from: mates[0].from, to: mates[0].to, promotion: mates[0].promotion as PieceType | undefined };
    }
    const pool = tactical.length > 0 && rng() < 0.45 ? tactical : moves;
    const pick = pool[Math.floor(rng() * pool.length)];
    return { from: pick.from, to: pick.to, promotion: pick.promotion as PieceType | undefined };
  }

  const depth = difficulty === 'medium' ? 2 : 3;
  const maximizing = chess.turn() === 'w';
  const ordered = orderMoves(moves);

  let bestMoves: Move[] = [];
  let bestScore = maximizing ? -Infinity : Infinity;

  for (const move of ordered) {
    chess.move(move);
    const score = minimax(chess, depth - 1, -Infinity, Infinity, !maximizing);
    chess.undo();

    if (maximizing) {
      if (score > bestScore) {
        bestScore = score;
        bestMoves = [move];
      } else if (score === bestScore) {
        bestMoves.push(move);
      }
    } else {
      if (score < bestScore) {
        bestScore = score;
        bestMoves = [move];
      } else if (score === bestScore) {
        bestMoves.push(move);
      }
    }
  }

  const chosen = bestMoves[Math.floor(rng() * bestMoves.length)] || ordered[0];
  return {
    from: chosen.from,
    to: chosen.to,
    promotion: chosen.promotion as PieceType | undefined,
  };
}
