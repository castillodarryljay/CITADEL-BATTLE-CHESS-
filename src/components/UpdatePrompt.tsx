import { useEffect, useRef, useState } from 'react';
import { RefreshCw, X } from 'lucide-react';
import { useRegisterSW } from 'virtual:pwa-register/react';

const CHECK_INTERVAL_MS = 15 * 60 * 1000;

export function UpdatePrompt() {
  const [dismissed, setDismissed] = useState(false);

  const cleanupRef = useRef<(() => void) | null>(null);

  const {
    needRefresh: [needRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_swUrl, registration) {
      cleanupRef.current?.();
      if (!registration) return;
      const checkForUpdate = () => {
        if (typeof navigator !== 'undefined' && !navigator.onLine) return;
        void registration.update().catch(() => {
          // Ignore transient offline/network update check failures
        });
      };

      const intervalId = window.setInterval(checkForUpdate, CHECK_INTERVAL_MS);
      const onVisibilityChange = () => {
        if (document.visibilityState === 'visible') {
          checkForUpdate();
        }
      };
      document.addEventListener('visibilitychange', onVisibilityChange);
      cleanupRef.current = () => {
        window.clearInterval(intervalId);
        document.removeEventListener('visibilitychange', onVisibilityChange);
      };
    },
    onRegisterError(error) {
      console.warn('Service worker registration failed:', error);
    },
  });

  useEffect(() => {
    if (!import.meta.env.DEV || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) {
      return;
    }
    void navigator.serviceWorker.getRegistrations().then((regs) => {
      for (const reg of regs) {
        void reg.unregister();
      }
    });
  }, []);

  useEffect(() => {
    return () => {
      cleanupRef.current?.();
      cleanupRef.current = null;
    };
  }, []);

  // Reset dismissal whenever a newer update becomes ready
  useEffect(() => {
    if (needRefresh) {
      setDismissed(false);
    }
  }, [needRefresh]);

  if (!needRefresh || dismissed) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed top-14 sm:top-3 left-1/2 -translate-x-1/2 z-50 panel-stone rounded-lg px-3 py-2 border border-amber-400/60 shadow-2xl flex items-center gap-2.5 max-w-[calc(100vw-1.5rem)]"
    >
      <RefreshCw className="w-4 h-4 text-amber-300 shrink-0" />
      <span className="text-xs font-semibold text-amber-100 whitespace-nowrap">
        New update available
      </span>
      <button
        type="button"
        onClick={() => void updateServiceWorker(true)}
        className="btn-primary-gold rounded-md px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide whitespace-nowrap cursor-pointer shrink-0"
      >
        Refresh
      </button>
      <button
        type="button"
        onClick={() => setDismissed(true)}
        aria-label="Dismiss update reminder"
        className="p-0.5 rounded text-stone-400 hover:text-amber-100 cursor-pointer shrink-0"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}
