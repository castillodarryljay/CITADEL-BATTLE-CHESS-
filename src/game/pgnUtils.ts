import { Chess } from 'chess.js';
import type { GameOutcome, GameVariant, PieceOnSquare } from './types';
import { getBoardPieces } from './chessEngine';

export interface ReplayFrame {
  ply: number;
  fen: string;
  pieces: PieceOnSquare[];
  san: string | null;
  lastFrom: string | null;
  lastTo: string | null;
  inCheck: boolean;
  turn: 'w' | 'b';
}

export interface PgnMetadata {
  event?: string;
  white: string;
  black: string;
  whiteElo?: number;
  blackElo?: number;
  variant?: GameVariant;
  initialFen?: string;
  outcome?: GameOutcome | null;
  date?: Date;
}

export function outcomeToPgnResult(outcome?: GameOutcome | null): '1-0' | '0-1' | '1/2-1/2' | '*' {
  if (!outcome) return '*';
  if (outcome.winner === 'w') return '1-0';
  if (outcome.winner === 'b') return '0-1';
  return '1/2-1/2';
}

export function buildPgn(movesSan: string[], meta: PgnMetadata): string {
  const dateObj = meta.date ?? new Date();
  const dateStr = `${dateObj.getUTCFullYear()}.${String(dateObj.getUTCMonth() + 1).padStart(2, '0')}.${String(dateObj.getUTCDate()).padStart(2, '0')}`;
  const result = outcomeToPgnResult(meta.outcome);
  const standardStart = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

  const headers: string[] = [
    `[Event "${(meta.event ?? 'Citadel Battle Chess Match').replace(/"/g, "'")}"]`,
    `[Site "Citadel Battle Chess"]`,
    `[Date "${dateStr}"]`,
    `[White "${meta.white.replace(/"/g, "'")}"]`,
    `[Black "${meta.black.replace(/"/g, "'")}"]`,
    `[Result "${result}"]`,
  ];

  if (typeof meta.whiteElo === 'number') {
    headers.push(`[WhiteElo "${Math.round(meta.whiteElo)}"]`);
  }
  if (typeof meta.blackElo === 'number') {
    headers.push(`[BlackElo "${Math.round(meta.blackElo)}"]`);
  }
  if (meta.variant && meta.variant !== 'standard') {
    headers.push(`[Variant "${meta.variant}"]`);
  }
  if (meta.initialFen && meta.initialFen !== standardStart) {
    headers.push(`[SetUp "1"]`);
    headers.push(`[FEN "${meta.initialFen}"]`);
  }

  const parts: string[] = [];
  for (let i = 0; i < movesSan.length; i++) {
    if (i % 2 === 0) {
      parts.push(`${Math.floor(i / 2) + 1}. ${movesSan[i]}`);
    } else {
      parts.push(movesSan[i]);
    }
  }
  const movetext = `${parts.join(' ')} ${result}`.trim();

  return `${headers.join('\n')}\n\n${movetext}\n`;
}

export function buildReplayFrames(
  movesSan: string[],
  initialFen?: string,
): ReplayFrame[] {
  const chess = initialFen ? new Chess(initialFen) : new Chess();
  const frames: ReplayFrame[] = [
    {
      ply: 0,
      fen: chess.fen(),
      pieces: getBoardPieces(chess),
      san: null,
      lastFrom: null,
      lastTo: null,
      inCheck: chess.inCheck(),
      turn: chess.turn(),
    },
  ];

  for (let i = 0; i < movesSan.length; i++) {
    const san = movesSan[i];
    try {
      const m = chess.move(san);
      if (!m) break;
      frames.push({
        ply: i + 1,
        fen: chess.fen(),
        pieces: getBoardPieces(chess),
        san: m.san,
        lastFrom: m.from,
        lastTo: m.to,
        inCheck: chess.inCheck(),
        turn: chess.turn(),
      });
    } catch {
      break;
    }
  }

  return frames;
}

export async function copyTextSafely(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    if (typeof document !== 'undefined') {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    }
  } catch {
    return false;
  }
  return false;
}
