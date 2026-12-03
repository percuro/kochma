import { useGroupQuery } from './useGroupData';
import type { CookSuggestion, MealSlot, PlanWeek } from '../lib/types';

/** The week a day is in; without a day, this week (the household's today). */
export const usePlanWeek = (day?: string) => useGroupQuery<PlanWeek>(day ? `/plan?week=${day}` : '/plan');
export const useMealSlots = () => useGroupQuery<MealSlot[]>('/meal-slots');
/** "What can I cook?": every recipe, the ones the pantry covers best first; for a meal, what suits it first. */
export const useCookSuggestions = (enabled = true, slotId: number | null = null) =>
  useGroupQuery<CookSuggestion[]>(slotId === null ? '/plan/suggestions' : `/plan/suggestions?slot_id=${slotId}`, enabled);
