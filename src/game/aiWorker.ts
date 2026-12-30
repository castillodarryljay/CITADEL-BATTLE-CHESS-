import { findBestMove } from './chessEngine';
import type { AIDifficulty } from './types';

interface WorkerRequest {
  id: number;
  fen: string;
  difficulty: AIDifficulty;
}

self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  const { id, fen, difficulty } = event.data;
  try {
    const move = findBestMove(fen, difficulty);
    self.postMessage({ id, move });
  } catch (err) {
    self.postMessage({ id, move: null, error: err instanceof Error ? err.message : 'AI error' });
  }
};
