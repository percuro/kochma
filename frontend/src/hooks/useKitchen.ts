import { useCallback, useMemo, useSyncExternalStore } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  allActions,
  applyActions,
  applyOutcome,
  queueAction,
  subscribeActions,
  syncActions,
  type Outcome,
  type QueuedAction,
  type ShoppingAction,
} from '../lib/shopping-outbox';
import type { Aisle, FoodGroup, Product, Recipe, RecipeSummary, ShoppingItem, ShoppingList, Staple, Store, Unit } from '../lib/types';
import { groupKey, useGroupId, useGroupQuery } from './useGroupData';
import { useOnline } from './useOnline';
import { useSession } from './useSession';

export const useRecipes = () => useGroupQuery<RecipeSummary[]>('/recipes');
export const useRecipe = (id: number, enabled = true) => useGroupQuery<Recipe>(`/recipes/${id}`, enabled && Number.isInteger(id) && id > 0);
export const useAisles = () => useGroupQuery<Aisle[]>('/aisles');
export const useStores = () => useGroupQuery<Store[]>('/stores');
export const useStaples = () => useGroupQuery<Staple[]>('/staples');
export const useProducts = (enabled = true) => useGroupQuery<Product[]>('/products', enabled);
export const useUnits = () => useGroupQuery<Unit[]>('/units');
export const useFoodGroups = () => useGroupQuery<FoodGroup[]>('/food-groups');

export const shoppingKey = (gid: number) => [...groupKey(gid), '/shopping'] as const;

/** Sends what waits in the shopping queue and puts each answer into the list. */
export function useShoppingSync(): () => Promise<void> {
  const me = useSession();
  const queryClient = useQueryClient();
  return useCallback(async () => {
    const groups = new Set<number>();
    const onSent = (gid: number, outcome: Outcome) => {
      groups.add(gid);
      queryClient.setQueryData<ShoppingList>(shoppingKey(gid), (list) => (list ? { items: applyOutcome(list.items, outcome) } : list));
    };
    const { failed } = await syncActions(me.id, onSent);
    // A refused change is shown next to what the list holds now
    for (const queued of failed) groups.add(queued.groupId);
    // What the server answered is on screen; the full list follows (someone else may have added to it)
    for (const gid of groups) void queryClient.invalidateQueries({ queryKey: shoppingKey(gid) });
  }, [me.id, queryClient]);
}

/** The person's waiting or refused actions on the list of one household. */
export function useShoppingQueue(gid: number): QueuedAction[] {
  const me = useSession();
  const all = useSyncExternalStore(subscribeActions, allActions, allActions);
  return useMemo(() => all.filter((q) => q.userId === me.id && q.groupId === gid), [all, me.id, gid]);
}

/**
 * The shopping list as the person sees it, and the one way to change it: every action is kept
 * on the device first and sent right away, or later if there is no connection.
 */
export function useShopping() {
  const gid = useGroupId();
  const me = useSession();
  const online = useOnline();
  const sync = useShoppingSync();
  const query = useGroupQuery<ShoppingList>('/shopping');
  const queue = useShoppingQueue(gid);
  const items: ShoppingItem[] | undefined = useMemo(
    () => (query.data ? applyActions(query.data.items, queue) : undefined),
    [query.data, queue],
  );
  const act = useCallback(
    (action: ShoppingAction) => {
      queueAction(me.id, gid, action);
      void sync();
    },
    [me.id, gid, sync],
  );
  return {
    query,
    items,
    act,
    sync,
    online,
    waiting: queue.filter((q) => !q.error).length,
    refused: queue.filter((q) => q.error),
  };
}
