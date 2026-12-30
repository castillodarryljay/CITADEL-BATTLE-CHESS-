import type { AIDifficulty, GameOutcome, PieceColor, PieceOnSquare } from './types';

export interface DamaPiece {
  color: PieceColor;
  king: boolean;
}

export interface DamaMove {
  from: string;
  to: string;
  /** Square of the enemy piece jumped on this single step (if capture). */
  capturedSquare?: string;
  /** Whether applying this move continues a mandatory multi-jump chain for the same piece. */
  continuesChain?: boolean;
  /** Whether the piece gets promoted to a Flying Dama after this move ends its turn. */
  promotes?: boolean;
}

export interface DamaState {
  /** Keyed by algebraic square e.g. 'a1' */
  board: Record<string, DamaPiece>;
  turn: PieceColor;
  /** If non-null, player MUST continue capturing with the piece on this square. */
  chainSquare: string | null;
  moveCount: number;
  capturedByWhite: number;
  capturedByBlack: number;
}

const FILES = 'abcdefgh';
const DIRS: Array<[number, number]> = [
  [-1, 1],
  [1, 1],
  [-1, -1],
  [1, -1],
];

export function squareToCoords(square: string): [number, number] | null {
  if (square.length !== 2) return null;
  const c = square.charCodeAt(0) - 97;
  const r = Number(square[1]) - 1;
  if (c < 0 || c > 7 || r < 0 || r > 7 || !Number.isInteger(r)) return null;
  return [c, r];
}

export function coordsToSquare(c: number, r: number): string {
  return `${FILES[c]}${r + 1}`;
}

export function isDamaDarkSquare(c: number, r: number): boolean {
  return (c + r) % 2 === 0;
}

export function createInitialDamaState(): DamaState {
  const board: Record<string, DamaPiece> = {};
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      if (!isDamaDarkSquare(c, r)) continue;
      const sq = coordsToSquare(c, r);
      if (r <= 2) {
        board[sq] = { color: 'w', king: false };
      } else if (r >= 5) {
        board[sq] = { color: 'b', king: false };
      }
    }
  }
  return {
    board,
    turn: 'w',
    chainSquare: null,
    moveCount: 0,
    capturedByWhite: 0,
    capturedByBlack: 0,
  };
}

export function cloneDamaState(state: DamaState): DamaState {
  const board: Record<string, DamaPiece> = {};
  for (const [k, v] of Object.entries(state.board)) {
    board[k] = { color: v.color, king: v.king };
  }
  return {
    board,
    turn: state.turn,
    chainSquare: state.chainSquare,
    moveCount: state.moveCount,
    capturedByWhite: state.capturedByWhite,
    capturedByBlack: state.capturedByBlack,
  };
}

export function serializeDamaState(state: DamaState): string {
  const parts: string[] = [];
  const keys = Object.keys(state.board).sort();
  for (const sq of keys) {
    const p = state.board[sq];
    const code = p.color === 'w' ? (p.king ? 'W' : 'w') : p.king ? 'B' : 'b';
    parts.push(`${sq}${code}`);
  }
  const chain = state.chainSquare ?? '-';
  return `D:${state.turn}:${chain}:${state.capturedByWhite}:${state.capturedByBlack}:${parts.join(',')}`;
}

export function deserializeDamaState(str: string): DamaState {
  if (!str.startsWith('D:')) return createInitialDamaState();
  const segs = str.split(':');
  if (segs.length < 6) return createInitialDamaState();
  const turn: PieceColor = segs[1] === 'b' ? 'b' : 'w';
  const chainSquare = segs[2] && segs[2] !== '-' ? segs[2] : null;
  const capturedByWhite = Math.max(0, Number(segs[3]) || 0);
  const capturedByBlack = Math.max(0, Number(segs[4]) || 0);
  const board: Record<string, DamaPiece> = {};
  const listStr = segs[5];
  if (listStr) {
    for (const token of listStr.split(',')) {
      if (token.length !== 3) continue;
      const sq = token.slice(0, 2);
      const code = token[2];
      if (!squareToCoords(sq)) continue;
      if (code === 'w') board[sq] = { color: 'w', king: false };
      else if (code === 'W') board[sq] = { color: 'w', king: true };
      else if (code === 'b') board[sq] = { color: 'b', king: false };
      else if (code === 'B') board[sq] = { color: 'b', king: true };
    }
  }
  return {
    board,
    turn,
    chainSquare,
    moveCount: 0,
    capturedByWhite,
    capturedByBlack,
  };
}

export function damaStateToBoardPieces(state: DamaState): PieceOnSquare[] {
  return Object.entries(state.board).map(([square, piece]) => ({
    square,
    color: piece.color,
    type: piece.king ? 'k' : 'p',
    isDamaPiece: true,
    isDamaKing: piece.king,
  }));
}

function getCapturesFromSquare(state: DamaState, square: string): DamaMove[] {
  const piece = state.board[square];
  if (!piece) return [];
  const coords = squareToCoords(square);
  if (!coords) return [];
  const [c, r] = coords;
  const moves: DamaMove[] = [];

  if (!piece.king) {
    // Ordinary piece in Filipino Dama captures diagonally in all 4 directions
    for (const [dc, dr] of DIRS) {
      const ec = c + dc;
      const er = r + dr;
      const lc = c + dc * 2;
      const lr = r + dr * 2;
      if (lc < 0 || lc > 7 || lr < 0 || lr > 7) continue;
      const enemySq = coordsToSquare(ec, er);
      const landSq = coordsToSquare(lc, lr);
      const enemy = state.board[enemySq];
      if (enemy && enemy.color !== piece.color && !state.board[landSq]) {
        moves.push({ from: square, to: landSq, capturedSquare: enemySq });
      }
    }
  } else {
    // Flying Dama: slide any distance, jump 1 enemy, land on any clear square beyond
    for (const [dc, dr] of DIRS) {
      let step = 1;
      let enemySq: string | null = null;
      while (true) {
        const nc = c + dc * step;
        const nr = r + dr * step;
        if (nc < 0 || nc > 7 || nr < 0 || nr > 7) break;
        const sq = coordsToSquare(nc, nr);
        const occupant = state.board[sq];
        if (!enemySq) {
          if (occupant) {
            if (occupant.color === piece.color) break;
            enemySq = sq;
          }
        } else {
          if (occupant) break;
          moves.push({ from: square, to: sq, capturedSquare: enemySq });
        }
        step++;
      }
    }
  }

  return moves;
}

function getQuietMovesFromSquare(state: DamaState, square: string): DamaMove[] {
  const piece = state.board[square];
  if (!piece) return [];
  const coords = squareToCoords(square);
  if (!coords) return [];
  const [c, r] = coords;
  const moves: DamaMove[] = [];

  if (!piece.king) {
    const forwardDir = piece.color === 'w' ? 1 : -1;
    for (const dc of [-1, 1]) {
      const nc = c + dc;
      const nr = r + forwardDir;
      if (nc < 0 || nc > 7 || nr < 0 || nr > 7) continue;
      const targetSq = coordsToSquare(nc, nr);
      if (!state.board[targetSq]) {
        moves.push({ from: square, to: targetSq });
      }
    }
  } else {
    // Flying Dama slides diagonally any unobstructed distance
    for (const [dc, dr] of DIRS) {
      let step = 1;
      while (true) {
        const nc = c + dc * step;
        const nr = r + dr * step;
        if (nc < 0 || nc > 7 || nr < 0 || nr > 7) break;
        const targetSq = coordsToSquare(nc, nr);
        if (state.board[targetSq]) break;
        moves.push({ from: square, to: targetSq });
        step++;
      }
    }
  }

  return moves;
}

/**
 * Returns ALL legal moves for the current player, enforcing:
 * - Multi-jump chain lock (`chainSquare`)
 * - Mandatory capture rule (captures override quiet moves)
 */
export function getLegalDamaMoves(state: DamaState): DamaMove[] {
  if (state.chainSquare) {
    return getCapturesFromSquare(state, state.chainSquare);
  }
  const captures: DamaMove[] = [];
  const quiets: DamaMove[] = [];
  for (const [sq, piece] of Object.entries(state.board)) {
    if (piece.color !== state.turn) continue;
    captures.push(...getCapturesFromSquare(state, sq));
    quiets.push(...getQuietMovesFromSquare(state, sq));
  }
  return captures.length > 0 ? captures : quiets;
}

export function getLegalDamaMovesForSquare(state: DamaState, square: string): DamaMove[] {
  return getLegalDamaMoves(state).filter((m) => m.from === square);
}

export function hasMandatoryDamaCapture(state: DamaState): boolean {
  if (state.chainSquare) return true;
  for (const [sq, piece] of Object.entries(state.board)) {
    if (piece.color === state.turn && getCapturesFromSquare(state, sq).length > 0) {
      return true;
    }
  }
  return false;
}

export function applyDamaMove(
  state: DamaState,
  from: string,
  to: string,
): { nextState: DamaState; move: DamaMove } | null {
  const legal = getLegalDamaMoves(state);
  const found = legal.find((m) => m.from === from && m.to === to);
  if (!found) return null;

  const next = cloneDamaState(state);
  const piece = next.board[from];
  delete next.board[from];
  next.board[to] = piece;
  next.moveCount += 1;

  let continuesChain = false;
  if (found.capturedSquare) {
    delete next.board[found.capturedSquare];
    if (piece.color === 'w') next.capturedByWhite += 1;
    else next.capturedByBlack += 1;

    // Check if the same piece has another jump available
    const followUps = getCapturesFromSquare(next, to);
    if (followUps.length > 0) {
      continuesChain = true;
      next.chainSquare = to;
    } else {
      next.chainSquare = null;
    }
  } else {
    next.chainSquare = null;
  }

  let promotes = false;
  if (!continuesChain) {
    const destCoords = squareToCoords(to);
    if (destCoords && !piece.king) {
      const rank = destCoords[1];
      if ((piece.color === 'w' && rank === 7) || (piece.color === 'b' && rank === 0)) {
        piece.king = true;
        promotes = true;
      }
    }
    next.turn = state.turn === 'w' ? 'b' : 'w';
  }

  return {
    nextState: next,
    move: {
      ...found,
      continuesChain,
      promotes,
    },
  };
}

export function getDamaOutcome(state: DamaState): GameOutcome | null {
  let wCount = 0;
  let bCount = 0;
  for (const p of Object.values(state.board)) {
    if (p.color === 'w') wCount++;
    else bCount++;
  }
  if (wCount === 0) return { winner: 'b', reason: 'dama-capture' };
  if (bCount === 0) return { winner: 'w', reason: 'dama-capture' };

  const legal = getLegalDamaMoves(state);
  if (legal.length === 0) {
    return { winner: state.turn === 'w' ? 'b' : 'w', reason: 'dama-blocked' };
  }
  return null;
}

export function evaluateDama(state: DamaState): number {
  let score = 0;
  for (const [sq, p] of Object.entries(state.board)) {
    const coords = squareToCoords(sq);
    const rank = coords ? coords[1] : 0;
    const base = p.king ? 360 : 100;
    const advancement = p.king ? 0 : p.color === 'w' ? rank * 7 : (7 - rank) * 7;
    const centerBonus = coords && coords[0] >= 2 && coords[0] <= 5 ? 8 : 0;
    const total = base + advancement + centerBonus;
    score += p.color === 'w' ? total : -total;
  }
  return score;
}

interface SearchBudget {
  nodes: number;
  maxNodes: number;
}

function damaMinimax(
  state: DamaState,
  depth: number,
  alpha: number,
  beta: number,
  budget: SearchBudget,
): number {
  budget.nodes++;
  if (budget.nodes >= budget.maxNodes) return evaluateDama(state);
  const outcome = getDamaOutcome(state);
  if (outcome) {
    if (outcome.winner === 'w') return 9999 + depth;
    if (outcome.winner === 'b') return -9999 - depth;
    return 0;
  }
  if (depth === 0) return evaluateDama(state);

  const moves = getLegalDamaMoves(state);
  const maximizing = state.turn === 'w';
  if (maximizing) {
    let best = -Infinity;
    for (const m of moves) {
      const res = applyDamaMove(state, m.from, m.to);
      if (!res) continue;
      // Preserve depth during chain jumps (capped by node budget) so combos evaluate accurately
      const nextDepth = res.move.continuesChain ? Math.min(depth, 3) : depth - 1;
      const val = damaMinimax(res.nextState, nextDepth, alpha, beta, budget);
      if (val > best) best = val;
      if (val > alpha) alpha = val;
      if (beta <= alpha || budget.nodes >= budget.maxNodes) break;
    }
    return best;
  } else {
    let best = Infinity;
    for (const m of moves) {
      const res = applyDamaMove(state, m.from, m.to);
      if (!res) continue;
      const nextDepth = res.move.continuesChain ? Math.min(depth, 3) : depth - 1;
      const val = damaMinimax(res.nextState, nextDepth, alpha, beta, budget);
      if (val < best) best = val;
      if (val < beta) beta = val;
      if (beta <= alpha || budget.nodes >= budget.maxNodes) break;
    }
    return best;
  }
}

export function findBestDamaMove(
  state: DamaState,
  difficulty: AIDifficulty,
  rng: () => number = Math.random,
): DamaMove | null {
  const moves = getLegalDamaMoves(state);
  if (moves.length === 0) return null;
  if (moves.length === 1) return moves[0];

  if (difficulty === 'easy') {
    const captures = moves.filter((m) => Boolean(m.capturedSquare));
    const pool = captures.length > 0 ? captures : moves;
    return pool[Math.floor(rng() * pool.length)];
  }

  const depth = difficulty === 'medium' ? 2 : 4;
  const budget: SearchBudget = { nodes: 0, maxNodes: difficulty === 'medium' ? 8000 : 40000 };
  const maximizing = state.turn === 'w';
  let bestScore = maximizing ? -Infinity : Infinity;
  let bestMoves: DamaMove[] = [];

  for (const m of moves) {
    const res = applyDamaMove(state, m.from, m.to);
    if (!res) continue;
    const nextDepth = res.move.continuesChain ? Math.min(depth, 3) : depth - 1;
    const score = damaMinimax(res.nextState, nextDepth, -Infinity, Infinity, budget);
    if (maximizing) {
      if (score > bestScore) {
        bestScore = score;
        bestMoves = [m];
      } else if (score === bestScore) {
        bestMoves.push(m);
      }
    } else {
      if (score < bestScore) {
        bestScore = score;
        bestMoves = [m];
      } else if (score === bestScore) {
        bestMoves.push(m);
      }
    }
    if (budget.nodes >= budget.maxNodes) break;
  }

  return bestMoves[Math.floor(rng() * bestMoves.length)] ?? moves[0];
}
