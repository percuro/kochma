import { useEffect, useSyncExternalStore } from 'react';
import { useShoppingSync } from '../hooks/useKitchen';
import { useOnline } from '../hooks/useOnline';
import { usePantrySync } from '../hooks/usePantry';
import { useSession } from '../hooks/useSession';
import { allBookings, subscribeBookings } from '../lib/pantry-outbox';
import { allActions, subscribeActions } from '../lib/shopping-outbox';

const RETRY_MS = 20_000;

/**
 * Sends what waits in the queues of the shopping list and the pantry when the app starts, comes
 * back online or into view, and every 20 s while something waits. Part of the frame, so the
 * queues empty on any page.
 */
export function OutboxSync() {
  const me = useSession();
  const online = useOnline();
  const syncShopping = useShoppingSync();
  const syncPantry = usePantrySync();
  const actions = useSyncExternalStore(subscribeActions, allActions, allActions);
  const bookings = useSyncExternalStore(subscribeBookings, allBookings, allBookings);
  const waiting = [...actions, ...bookings].some((q) => q.userId === me.id && !q.error);

  useEffect(() => {
    if (!waiting || !online) return;
    // The list first: something put away may be a line that is still being ticked
    const run = () => void syncShopping().then(() => syncPantry());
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
  }, [waiting, online, syncShopping, syncPantry]);

  return null;
}
