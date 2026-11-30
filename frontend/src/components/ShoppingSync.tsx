import { useEffect, useSyncExternalStore } from 'react';
import { useShoppingSync } from '../hooks/useKitchen';
import { useOnline } from '../hooks/useOnline';
import { useSession } from '../hooks/useSession';
import { allActions, subscribeActions } from '../lib/shopping-outbox';

const RETRY_MS = 20_000;

/**
 * Sends what waits in the shopping queue when the app starts, comes back online or into view,
 * and every 20 s while something waits. Part of the frame, so the list empties on any page.
 */
export function ShoppingSync() {
  const me = useSession();
  const online = useOnline();
  const sync = useShoppingSync();
  const all = useSyncExternalStore(subscribeActions, allActions, allActions);
  const waiting = all.some((q) => q.userId === me.id && !q.error);

  useEffect(() => {
    if (!waiting || !online) return;
    const run = () => void sync();
    const onVisible = () => {
      if (document.visibilityState === 'visible') run();
    };
    run();
    const timer = setInterval(run, RETRY_MS);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [waiting, online, sync]);

  return null;
}
