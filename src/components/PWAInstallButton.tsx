import { useState } from 'react';
import { Download, Plus, Share, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'title' | 'settings';
}

export function PWAInstallButton({ variant = 'title' }: PWAInstallButtonProps) {
  const { canInstall, hasNativePrompt, isInstalled, isIOS, isInstalling, promptInstall } =
    usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled || !canInstall) return null;

  const handleClick = async () => {
    if (hasNativePrompt) {
      await promptInstall();
    } else {
      // Try triggering browser install if supported or show instructions
      const success = await promptInstall();
      if (!success) {
        setShowGuide(true);
      }
    }
  };

  return (
    <>
      {variant === 'title' ? (
        <button
          type="button"
          onClick={() => void handleClick()}
          disabled={isInstalling}
          className="panel-stone-subtle rounded-lg py-1.5 px-3.5 text-xs font-semibold text-amber-200 hover:text-amber-100 hover:border-amber-400/50 inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
        >
          <Download className="w-3.5 h-3.5" />
          {isInstalling ? 'Installing...' : 'Install App (Offline Ready)'}
        </button>
      ) : (
        <button
          type="button"
          onClick={() => void handleClick()}
          disabled={isInstalling}
          className="btn-secondary-iron w-full rounded-lg py-2 px-3 text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
        >
          <Download className="w-3.5 h-3.5 text-amber-300" />
          {isInstalling ? 'Installing...' : 'Install Citadel Battle Chess'}
        </button>
      )}

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ background: 'rgba(12, 9, 8, 0.82)' }}
          role="dialog"
          aria-modal="true"
          aria-label="Install Citadel Battle Chess App"
        >
          <div className="panel-stone rounded-xl p-5 w-full max-w-sm text-stone-100 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-amber-500/20 pb-2.5">
              <h3 className="font-display text-base font-bold text-amber-100">
                {isIOS ? 'Install on iPhone / iPad' : 'Install Citadel Battle Chess'}
              </h3>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="Close install guide"
                className="p-1 rounded-lg text-stone-400 hover:text-amber-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {isIOS ? (
              <ol className="space-y-3 text-xs text-stone-200 leading-relaxed">
                <li className="flex items-start gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-amber-600/25 border border-amber-400/40 text-amber-200 font-bold flex items-center justify-center shrink-0">
                    1
                  </span>
                  <span>
                    Tap the <Share className="w-3.5 h-3.5 inline mx-0.5 text-amber-300" />{' '}
                    <strong>Share</strong> button in Safari.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-amber-600/25 border border-amber-400/40 text-amber-200 font-bold flex items-center justify-center shrink-0">
                    2
                  </span>
                  <span>
                    Scroll down and tap <Plus className="w-3.5 h-3.5 inline mx-0.5 text-amber-300" />{' '}
                    <strong>Add to Home Screen</strong>.
                  </span>
                </li>
                <li className="flex items-start gap-2.5">
                  <span className="w-5 h-5 rounded-full bg-amber-600/25 border border-amber-400/40 text-amber-200 font-bold flex items-center justify-center shrink-0">
                    3
                  </span>
                  <span>
                    Tap <strong>Add</strong>. Play offline anytime!
                  </span>
                </li>
              </ol>
            ) : (
              <div className="space-y-3 text-xs text-stone-200 leading-relaxed">
                <p>
                  To install Citadel Battle Chess as a standalone desktop or mobile app for offline play:
                </p>
                <ol className="space-y-2 pl-4 list-decimal text-stone-300">
                  <li>
                    Open your browser menu (top-right <strong className="text-amber-300">⋮</strong> or{' '}
                    <strong className="text-amber-300">⋯</strong> icon).
                  </li>
                  <li>
                    Select <strong className="text-amber-200">Install app</strong> or{' '}
                    <strong className="text-amber-200">Add to Home screen</strong>.
                  </li>
                  <li>Enjoy seamless fullscreen gaming with full offline 3D caching!</li>
                </ol>
              </div>
            )}
            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="btn-primary-gold w-full rounded-lg py-2 text-xs font-bold cursor-pointer"
            >
              Got It
            </button>
          </div>
        </div>
      )}
    </>
  );
}
