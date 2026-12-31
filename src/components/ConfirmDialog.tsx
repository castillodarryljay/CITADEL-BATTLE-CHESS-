import { AlertTriangle, HelpCircle, X } from 'lucide-react';

export interface ConfirmDialogProps {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'danger' | 'gold';
  detail?: string;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  tone = 'gold',
  detail,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const isDanger = tone === 'danger';

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center p-4"
      style={{ background: 'rgba(10, 7, 6, 0.78)' }}
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
      aria-describedby="confirm-dialog-desc"
      onClick={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div className="panel-stone rounded-xl p-5 w-full max-w-sm border border-amber-500/35 shadow-2xl space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div
              className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 border ${
                isDanger
                  ? 'bg-red-950/85 border-red-400/50 text-red-300'
                  : 'bg-amber-950/85 border-amber-400/50 text-amber-300'
              }`}
            >
              {isDanger ? <AlertTriangle className="w-4.5 h-4.5" /> : <HelpCircle className="w-4.5 h-4.5" />}
            </div>
            <h2
              id="confirm-dialog-title"
              className="font-display text-base sm:text-lg font-bold text-amber-100 leading-tight"
            >
              {title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Close confirmation"
            className="p-1 rounded-lg text-stone-400 hover:text-amber-100 cursor-pointer shrink-0"
          >
            <X className="w-4.5 h-4.5" />
          </button>
        </div>

        <div className="space-y-2">
          <p id="confirm-dialog-desc" className="text-sm text-stone-200 leading-relaxed">
            {message}
          </p>
          {detail && (
            <p className="text-xs text-amber-200/90 bg-stone-950/75 border border-amber-500/20 rounded-lg px-3 py-2 leading-relaxed">
              {detail}
            </p>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onCancel}
            className="btn-secondary-iron rounded-lg px-4 py-2 text-xs font-semibold cursor-pointer"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={`rounded-lg px-4 py-2 text-xs font-bold cursor-pointer transition-colors ${
              isDanger
                ? 'bg-red-700 hover:bg-red-600 text-red-50 border border-red-400/50 shadow-md'
                : 'btn-primary-gold'
            }`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
