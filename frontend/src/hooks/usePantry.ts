import { useCallback, useMemo, useSyncExternalStore } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  allBookings,
  applyBookings,
  lastBooking,
  queueBooking,
  setLastBooking,
  subscribeBookings,
  subscribeLastBooking,
  syncBookings,
  waitingRating,
  type BookingOutcome,
  type PantryAction,
  type QueuedBooking,
} from '../lib/pantry-outbox';
import type { Journal, Pantry, PantryProduct, Recipe, RecipeSummary, StorageLocation } from '../lib/types';
import { groupKey, useGroupId, useGroupQuery } from './useGroupData';
import { useOnline } from './useOnline';
import { useSession } from './useSession';

export const useLocations = () => useGroupQuery<StorageLocation[]>('/locations');
export const useProductStock = (id: number) => useGroupQuery<PantryProduct>(`/pantry/products/${id}`, Number.isInteger(id) && id > 0);
export const useJournal = (productId?: number) =>
  useGroupQuery<Journal>(productId ? `/pantry/log?product_id=${productId}` : '/pantry/log');

/** Sends what waits in the pantry's queue; afterwards the pantry, the list (a minimum) and the recipes (what is there) are read again. */
export function usePantrySync(): () => Promise<void> {
  const me = useSession();
  const queryClient = useQueryClient();
  return useCallback(async () => {
    const groups = new Set<number>();
    const onSent = (gid: number, outcome: BookingOutcome) => {
      groups.add(gid);
      const booked = outcome.booked;
      if (booked?.batch && outcome.action.kind !== 'undo') {
        setLastBooking({ groupId: gid, kind: outcome.action.kind, batch: booked.batch, short: booked.short ?? [] });
      } else if (outcome.action.kind === 'undo') {
        setLastBooking(null);
      }
      // The stars leave the queue now; until the recipe is read again they must not fall back
      if (outcome.action.kind === 'rate') {
        const { recipe_id: recipeId, stars } = outcome.action;
        queryClient.setQueryData<Recipe>([...groupKey(gid), `/recipes/${recipeId}`], (recipe) => (recipe ? { ...recipe, my_rating: stars } : recipe));
        queryClient.setQueryData<RecipeSummary[]>([...groupKey(gid), '/recipes'], (recipes) =>
          recipes?.map((recipe) => (recipe.id === recipeId ? { ...recipe, my_rating: stars } : recipe)));
      }
    };
    const { failed } = await syncBookings(me.id, onSent);
    for (const queued of failed) groups.add(queued.groupId);
    for (const gid of groups) void queryClient.invalidateQueries({ queryKey: groupKey(gid) });
  }, [me.id, queryClient]);
}

/** The person's waiting or refused bookings in one household. */
export function usePantryQueue(gid: number): QueuedBooking[] {
  const me = useSession();
  const all = useSyncExternalStore(subscribeBookings, allBookings, allBookings);
  return useMemo(() => all.filter((q) => q.userId === me.id && q.groupId === gid), [all, me.id, gid]);
}

export function useLastBooking(gid: number) {
  const value = useSyncExternalStore(subscribeLastBooking, lastBooking, lastBooking);
  return value?.groupId === gid ? value : null;
}

/** Queue a booking and send it right away (or later, without a connection). */
export function useBook(): (action: PantryAction) => void {
  const gid = useGroupId();
  const me = useSession();
  const sync = usePantrySync();
  return useCallback(
    (action: PantryAction) => {
      queueBooking(me.id, gid, action);
      void sync();
    },
    [me.id, gid, sync],
  );
}

/** The pantry as the person sees it: what the server said, with the bookings that still wait applied. */
export function usePantry() {
  const gid = useGroupId();
  const online = useOnline();
  const book = useBook();
  const query = useGroupQuery<Pantry>('/pantry');
  const queue = usePantryQueue(gid);
  const pantry = useMemo(() => (query.data ? applyBookings(query.data, queue) : undefined), [query.data, queue]);
  return {
    query,
    pantry,
    book,
    online,
    // Ratings travel in the same queue but are not bookings of the pantry
    waiting: queue.filter((q) => !q.error && q.action.kind !== 'rate').length,
    refused: queue.filter((q) => q.error),
  };
}

/** The own stars of a recipe (a rating that still waits on the device wins) and a way to change them. */
export function useRating(recipe: RecipeSummary): { mine: number | null; rate: (stars: number | null) => void } {
  const gid = useGroupId();
  const book = useBook();
  const queue = usePantryQueue(gid);
  const waiting = waitingRating(queue, recipe.id);
  const rate = useCallback((stars: number | null) => book({ kind: 'rate', recipe_id: recipe.id, stars }), [book, recipe.id]);
  return { mine: waiting === undefined ? recipe.my_rating : waiting, rate };
}
