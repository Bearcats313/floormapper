// Acquires a screen wake lock while mounted (TRD §8: capture entry
// acquires on entering, releases on exit). Best-effort: silently no-ops on
// browsers without the API, or when the tab is backgrounded.

import { useEffect } from 'react';

export function useWakeLock(active: boolean): void {
  useEffect(() => {
    if (!active) return;
    if (!('wakeLock' in navigator)) return;

    let sentinel: WakeLockSentinel | null = null;
    let cancelled = false;

    async function acquire() {
      try {
        sentinel = await navigator.wakeLock.request('screen');
      } catch {
        // Permission denied, unsupported, or page not visible — ignore.
      }
    }

    function onVisibilityChange() {
      if (document.visibilityState === 'visible' && !cancelled) void acquire();
    }

    void acquire();
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisibilityChange);
      void sentinel?.release();
    };
  }, [active]);
}
