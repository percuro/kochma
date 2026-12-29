import { useEffect } from 'react';

interface Lock {
  release(): Promise<void>;
}

/** Keeps the screen on while ``active``; the browser takes the lock back whenever the page is hidden. */
export function useWakeLock(active = true): void {
  useEffect(() => {
    const wakeLock = (navigator as Navigator & { wakeLock?: { request(type: 'screen'): Promise<Lock> } }).wakeLock;
    if (!active || !wakeLock) return;
    let lock: Lock | null = null;
    let wanted = true;
    const acquire = async () => {
      try {
        const next = await wakeLock.request('screen');
        if (wanted) lock = next;
        else void next.release();
      } catch {
        // Battery saver or no permission: the screen simply follows the device's setting
      }
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') void acquire();
    };
    void acquire();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      wanted = false;
      document.removeEventListener('visibilitychange', onVisible);
      void lock?.release().catch(() => undefined);
    };
  }, [active]);
}
