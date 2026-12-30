import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed top-14 sm:top-3 left-1/2 -translate-x-1/2 z-40 panel-stone px-3 py-1 rounded-lg border border-amber-400/50 text-[11px] sm:text-xs font-semibold text-amber-100 flex items-center gap-1.5 whitespace-nowrap pointer-events-none"
    >
      <WifiOff className="w-3.5 h-3.5 text-amber-300 shrink-0" />
      <span>Offline · 2P &amp; AI ready</span>
    </div>
  );
}
