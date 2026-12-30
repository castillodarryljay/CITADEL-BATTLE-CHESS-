import { AlertTriangle, RotateCcw } from 'lucide-react';
import type { LoadProgressInfo } from '../scene/modelLoader';

interface LoadingOverlayProps {
  progress: LoadProgressInfo;
  error: string | null;
  onRetry: () => void;
}

export function LoadingOverlay({ progress, error, onRetry }: LoadingOverlayProps) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-6"
      style={{ background: 'rgba(19, 14, 12, 0.88)' }}
      role="status"
      aria-live="polite"
    >
      <div className="panel-stone rounded-xl w-full max-w-md p-6 text-center">
        {error ? (
          <div className="space-y-4">
            <div className="mx-auto w-12 h-12 rounded-full flex items-center justify-center bg-red-950/90 border border-red-500/50 text-red-300">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <h2 className="font-display text-xl font-bold text-amber-100">
              Model Loading Failed
            </h2>
            <p className="text-sm text-stone-300 leading-relaxed break-words">
              {error}
            </p>
            <p className="text-xs text-stone-400">
              Check your internet connection and verify the GLB model URLs in{' '}
              <code className="text-amber-200">src/game/modelConfig.ts</code>.
            </p>
            <button
              type="button"
              onClick={onRetry}
              className="btn-primary-gold rounded-lg px-5 py-2.5 text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
            >
              <RotateCcw className="w-4 h-4" />
              Retry Loading
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            <h2 className="font-display text-lg font-bold tracking-wider text-amber-100">
              Muster the Armies
            </h2>
            <div className="w-full h-3 rounded-full bg-stone-900 overflow-hidden border border-amber-500/30">
              <div
                className="h-full bg-amber-500 transition-[width] duration-200 ease-out"
                style={{ width: `${Math.max(4, progress.percent)}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-xs text-stone-300 tabular-nums">
              <span>{progress.currentLabel || 'Loading models...'}</span>
              <span>
                {progress.loaded}/{progress.total || 9} · {progress.percent}%
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
