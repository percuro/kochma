import { useQueryClient } from '@tanstack/react-query';
import { groupKey, useGroupId, useGroupQuery } from './useGroupData';
import { apiFetch } from '../lib/api';
import type { CookSuggestion, MealSlot, PlanWeek } from '../lib/types';

/** The week a day is in; without a day, this week (the household's today). */
export const usePlanWeek = (day?: string) => useGroupQuery<PlanWeek>(day ? `/plan?week=${day}` : '/plan');
export const useMealSlots = () => useGroupQuery<MealSlot[]>('/meal-slots');
/** "What can I cook?": every recipe, the ones the pantry covers best first; for a meal, what suits it first. */
export const useCookSuggestions = (enabled = true, slotId: number | null = null) =>
  useGroupQuery<CookSuggestion[]>(slotId === null ? '/plan/suggestions' : `/plan/suggestions?slot_id=${slotId}`, enabled);

/** Write to the plan, then read the household again (plan, pantry, list). */
export function usePlanWrite() {
  const gid = useGroupId();
  const queryClient = useQueryClient();
  return async <T,>(path: string, method: 'POST' | 'PATCH' | 'DELETE', body?: unknown, key?: string): Promise<T> => {
    try {
      return await apiFetch<T>(`/v1/groups/${gid}${path}`, {
        method,
        body: body === undefined ? undefined : JSON.stringify(body),
        headers: key ? { 'Idempotency-Key': key } : undefined,
      });
    } finally {
      void queryClient.invalidateQueries({ queryKey: groupKey(gid) });
    }
  };
}
