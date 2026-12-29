import { useRef, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useFeedback } from './feedback-context';
import { CheckIcon, RepeatIcon, SkipIcon } from './Icons';
import { Sheet } from './Sheet';
import { TasteMark } from './Tastes';
import { useFormat } from '../hooks/useFormat';
import { groupKey, useGroupId, useParts } from '../hooks/useGroupData';
import { useMeta } from '../hooks/useMeta';
import { useMoney } from '../hooks/useMoney';
import { useT } from '../i18n';
import { apiFetch, errorText } from '../lib/api';
import { intlLocale } from '../lib/format';
import { addDays, dayOfMonth, proposalStart, reasonTexts, startingMeals, weekdayLong, weekdayShort, weekRange } from '../lib/plan';
import { newKey } from '../lib/recipes';
import type { PlanWeek, Proposal, Proposed, Wish } from '../lib/types';

/** The meals chosen last time, per household on this device. */
const mealsKey = (gid: number) => `app:proposal-meals:${gid}`;

function rememberedMeals(gid: number, week: PlanWeek): number[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(mealsKey(gid)) ?? 'null');
    const known = Array.isArray(stored) ? week.slots.filter((slot) => stored.includes(slot.id)).map((slot) => slot.id) : [];
    if (known.length) return known;
  } catch {
    // Without storage: the meals to start with
  }
  return startingMeals(week.slots);
}

/** How many weeks back "repeat a week" offers. */
const WEEKS_BACK = 4;

const placeOf = (item: Pick<Proposed, 'day' | 'slot_id'>) => `${item.day}:${item.slot_id ?? ''}`;

/**
 * "Suggest a week": a recipe for each free meal of the week shown, with the reasons; any of them can
 * be swapped for another or left out before the week is taken over. Nothing is saved until then.
 */
export function ProposeSheet({ week, onClose }: { week: PlanWeek; onClose: () => void }) {
  const t = useT();
  const p = t.plan;
  const gid = useGroupId();
  const queryClient = useQueryClient();
  const format = useFormat();
  const locale = intlLocale(format.lang);
  const { toast } = useFeedback();
  const meta = useMeta();
  // A wish in words is read by a model: only where the instance has a key, and not in a demo
  const ai = meta.data?.ai_import === true && !meta.data?.demo;
  const start = proposalStart(week) ?? week.start;
  const end = addDays(week.start, 6);

  const [meals, setMeals] = useState<number[]>(() => rememberedMeals(gid, week));
  const [wish, setWish] = useState('');
  // Only offered once the household has said what anything costs
  const priced = useParts().costs && week.cost?.priced === true;
  const [cheap, setCheap] = useState(false);
  const money = useMoney();
  const [hint, setHint] = useState<Wish | null>(null);
  const [wishError, setWishError] = useState('');
  const [proposal, setProposal] = useState<Proposal | null>(null);
  // A week repeated is taken as it was: there is no "another one" for it
  const [repeated, setRepeated] = useState(false);
  const [dropped, setDropped] = useState<string[]>([]);
  const [skip, setSkip] = useState<number[]>([]);
  const [seed, setSeed] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // One key per proposed meal: taking the week over twice (a lost answer) plans each meal once
  const keys = useRef(new Map<string, string>());

  const post = <T,>(path: string, body: unknown, key?: string) =>
    apiFetch<T>(`/v1/groups/${gid}${path}`, { method: 'POST', body: JSON.stringify(body), headers: key ? { 'Idempotency-Key': key } : undefined });
  const ask = (next: { seed: number; skip: number[]; keep: Proposed[]; hint: Wish | null }) =>
    post<Proposal>('/plan/proposal', {
      start,
      end,
      slot_ids: meals,
      seed: next.seed,
      skip: next.skip,
      keep: next.keep.flatMap((item) => (item.slot_id === null ? [] : [{ day: item.day, slot_id: item.slot_id, recipe_id: item.recipe.id }])),
      prefer: next.hint?.prefer ?? [],
      avoid: next.hint?.avoid ?? [],
      cheap: priced && cheap,
    });
  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await work();
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  };
  const show = (result: Proposal, again: boolean) => {
    setProposal(result);
    setRepeated(again);
    setDropped([]);
  };

  const propose = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      let read: Wish | null = null;
      setWishError('');
      if (ai && wish.trim()) {
        try {
          read = await post<Wish>('/plan/proposal/wish', { text: wish.trim() });
        } catch (failure) {
          // The rules still give a week; the wish is named as not heard
          setWishError(errorText(failure));
        }
      }
      setHint(read);
      setSkip([]);
      setSeed(0);
      show(await ask({ seed: 0, skip: [], keep: [], hint: read }), false);
      try {
        localStorage.setItem(mealsKey(gid), JSON.stringify(meals));
      } catch {
        // Not remembered, then
      }
    });
  };
  const repeat = (source: string) =>
    void run(async () => {
      setHint(null);
      setWishError('');
      show(await post<Proposal>('/plan/proposal/repeat', { source, start, end }), true);
    });

  const shown = (proposal?.items ?? []).filter((item) => !dropped.includes(placeOf(item)));
  const another = (item: Proposed) =>
    void run(async () => {
      const next = { seed: seed + 1, skip: [...skip, item.recipe.id], keep: shown.filter((other) => other !== item), hint };
      const result = await ask(next);
      setSkip(next.skip);
      setSeed(next.seed);
      setProposal(result);
    });
  const accept = () =>
    void run(async () => {
      try {
        for (const item of shown) {
          const id = `${placeOf(item)}:${item.recipe.id}`;
          const key = keys.current.get(id) ?? newKey();
          keys.current.set(id, key);
          await post('/plan/entries', { day: item.day, slot_id: item.slot_id, kind: 'recipe', recipe_id: item.recipe.id, servings: item.servings }, key);
        }
      } finally {
        void queryClient.invalidateQueries({ queryKey: groupKey(gid) });
      }
      toast(p.proposalPlanned(shown.length));
      onClose();
    });

  const toggleMeal = (id: number) => setMeals((current) => (current.includes(id) ? current.filter((meal) => meal !== id) : [...current, id]));
  const mealName = (id: number | null) => (week.slots.length > 1 ? (week.slots.find((slot) => slot.id === id)?.name ?? null) : null);
  const range = `${weekdayShort(start, locale)} ${dayOfMonth(start)}. – ${weekdayShort(end, locale)} ${dayOfMonth(end)}.`;

  if (proposal) {
    const open = proposal.open.filter((meal) => !dropped.includes(placeOf(meal))).length;
    return (
      <Sheet name={repeated ? p.repeatTitle : p.proposeTitle} onClose={onClose}>
        <div className="form">
          {hint?.note && <p className="notice info m-0">{hint.note}</p>}
          {wishError && <p className="notice warn-box m-0" role="status">{p.wishFailed(wishError)}</p>}
          {shown.length === 0 ? (
            <p className="empty">{repeated ? p.repeatNothing : open > 0 ? p.proposalNoRecipes : p.proposalNothing}</p>
          ) : (
            <ul className="list proposal" aria-label={p.proposalFor(range)}>
              {shown.map((item, index) => {
                const day = `${weekdayLong(item.day, locale)}, ${dayOfMonth(item.day)}.`;
                const reasons = reasonTexts(item.reasons, p, locale, (cents) => t.cost.reasonCheap(money.format(cents)));
                const lacks = item.cover.missing + item.cover.short;
                return (
                  <li key={`${placeOf(item)}:${item.recipe.id}`} className="row">
                    {shown[index - 1]?.day === item.day
                      ? <span className="day" aria-hidden="true" />
                      : <span className="day" aria-hidden="true">{weekdayShort(item.day, locale)}<b>{dayOfMonth(item.day)}</b></span>}
                    <span className="main">
                      <span className="sr-only">{day}: </span>
                      <span className="title">{item.recipe.title}</span>
                      {mealName(item.slot_id) && <span className="slot">{mealName(item.slot_id)}</span>}
                      {reasons.length > 0 && <span className="meta">{reasons.join(' · ')}</span>}
                      {item.recipe.tastes?.length ? <span className="meta"><TasteMark tastes={item.recipe.tastes} /></span> : null}
                    </span>
                    {lacks > 0 ? <span className="badge warn">{p.lacking(lacks)}</span>
                      : item.cover.all_there ? <span className="badge ok"><CheckIcon />{p.allThere}</span> : null}
                    {!repeated && (
                      <button type="button" className="icon-button small" disabled={busy} onClick={() => another(item)}
                        aria-label={p.anotherFor(item.recipe.title, day)} title={p.another}><RepeatIcon /></button>
                    )}
                    <button type="button" className="icon-button small" disabled={busy} onClick={() => setDropped((current) => [...current, placeOf(item)])}
                      aria-label={p.leaveOut(item.recipe.title, day)} title={p.leaveOutShort}><SkipIcon /></button>
                  </li>
                );
              })}
            </ul>
          )}
          {shown.length > 0 && open > 0 && <p className="subtle small m-0">{p.proposalOpen(open)}</p>}
          {error && <p className="error" role="alert">{error}</p>}
          <div className="button-row sheet-actions">
            <button type="button" className="button primary" disabled={busy || shown.length === 0} onClick={accept}>{p.proposalAccept(shown.length)}</button>
            <button type="button" className="button" disabled={busy} onClick={() => setProposal(null)}>{p.proposalBack}</button>
          </div>
        </div>
      </Sheet>
    );
  }

  return (
    <Sheet name={p.proposeTitle} onClose={onClose}>
      <form className="form" onSubmit={propose}>
        <p className="subtle m-0">{p.proposeHint(range)}</p>
        {week.slots.length === 0 ? <p className="notice info m-0">{p.proposeNoMeals}</p> : (
          <div className="chips" role="group" aria-label={p.meals}>
            {week.slots.map((slot) => (
              <button key={slot.id} type="button" className="chip" aria-pressed={meals.includes(slot.id)} onClick={() => toggleMeal(slot.id)}>{slot.name}</button>
            ))}
          </div>
        )}
        {ai && (
          <label>{p.wish}
            <input value={wish} onChange={(event) => setWish(event.target.value)} maxLength={500} placeholder={p.wishPlaceholder} aria-describedby="wish-hint" />
            <span id="wish-hint" className="hint">{p.wishHint}</span>
          </label>
        )}
        {priced && (
          <label className="check">
            <input type="checkbox" checked={cheap} onChange={(event) => setCheap(event.target.checked)} aria-describedby="cheap-hint" />
            <span>{t.cost.cheap} <span id="cheap-hint" className="hint">{t.cost.cheapHint}</span></span>
          </label>
        )}
        <details className="more-fields">
          <summary>{p.repeatWeek}</summary>
          <div className="chips" role="group" aria-label={p.repeatWeek}>
            {Array.from({ length: WEEKS_BACK }, (_, index) => addDays(week.start, -7 * (index + 1))).map((monday) => (
              <button key={monday} type="button" className="chip" disabled={busy} onClick={() => repeat(monday)}>{weekRange(monday, locale)}</button>
            ))}
          </div>
        </details>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="button-row sheet-actions">
          <button type="submit" className="button primary" disabled={busy || meals.length === 0}>{busy ? p.proposing : p.propose}</button>
          <button type="button" className="button" onClick={onClose}>{t.common.cancel}</button>
        </div>
      </form>
    </Sheet>
  );
}
