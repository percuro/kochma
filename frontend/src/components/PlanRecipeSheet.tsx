import { useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useFeedback } from './feedback-context';
import { Sheet } from './Sheet';
import { TasteNotice } from './Tastes';
import { groupKey, useGroup, useGroupId } from '../hooks/useGroupData';
import { useMealSlots } from '../hooks/usePlan';
import { useT } from '../i18n';
import { apiFetch, errorText } from '../lib/api';
import { newKey } from '../lib/recipes';
import type { PlanEntry, RecipeSummary } from '../lib/types';

/** Put a recipe on the meal plan: which day, which meal, how many portions. */
export function PlanRecipeSheet({ recipe, servings, onClose }: { recipe: RecipeSummary; servings: number; onClose: () => void }) {
  const t = useT();
  const p = t.plan;
  const gid = useGroupId();
  const group = useGroup();
  const slots = useMealSlots();
  const queryClient = useQueryClient();
  const { toast } = useFeedback();
  const [day, setDay] = useState(group.data?.today ?? new Date().toISOString().slice(0, 10));
  const [slot, setSlot] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [key] = useState(newKey);
  const list = slots.data ?? [];
  // Planned all the same, but not without having seen it
  const allergy = recipe.tastes?.some((taste) => taste.level === 'allergy');
  const chosenSlot = slot ?? (list[list.length - 1] ? String(list[list.length - 1].id) : '');

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await apiFetch<PlanEntry>(`/v1/groups/${gid}/plan/entries`, {
        method: 'POST',
        body: JSON.stringify({ day, slot_id: chosenSlot ? Number(chosenSlot) : null, kind: 'recipe', recipe_id: recipe.id, servings }),
        headers: { 'Idempotency-Key': key },
      });
      void queryClient.invalidateQueries({ queryKey: groupKey(gid) });
      toast(p.planned(recipe.title));
      onClose();
    } catch (failure) {
      setError(errorText(failure));
      setBusy(false);
    }
  };

  return (
    <Sheet title={p.addTitle} onClose={onClose}>
      <form className="form" onSubmit={(event) => void submit(event)}>
        <p className="m-0"><strong>{recipe.title}</strong> · {t.recipes.servingsCount(servings)}</p>
        <div className="add-row">
          <label className="grow">{p.day}
            <input type="date" value={day} onChange={(e) => e.target.value && setDay(e.target.value)} required />
          </label>
          {list.length > 0 && (
            <label className="grow">{p.meal}
              <select value={chosenSlot} onChange={(e) => setSlot(e.target.value)}>
                {list.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                <option value="">{p.noMeal}</option>
              </select>
            </label>
          )}
        </div>
        <TasteNotice tastes={recipe.tastes} />
        {error && <p className="error" role="alert">{error}</p>}
        <div className="button-row">
          <button type="submit" className="button primary" disabled={busy}>{allergy ? p.planAnyway : p.addTitle}</button>
          <button type="button" className="button" onClick={onClose}>{t.common.cancel}</button>
        </div>
      </form>
    </Sheet>
  );
}
