/** The sheets of the plan page: planning something, an entry, and cooking ahead. Loaded when one opens. */
import { useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useFeedback } from './feedback-context';
import { CheckIcon, MinusIcon, PlusIcon, PotIcon } from './Icons';
import { queryState } from './queryState';
import { DayPick, MealPick } from './DayMealPick';
import { Sheet } from './Sheet';
import { TasteMark, TasteNotice } from './Tastes';
import { useFormat } from '../hooks/useFormat';
import { groupKey, useGroupId, useParts } from '../hooks/useGroupData';
import { useProducts, useUnits } from '../hooks/useKitchen';
import { useGroupQuery } from '../hooks/useGroupData';
import { useCookSuggestions, usePlanWrite } from '../hooks/usePlan';
import { useT } from '../i18n';
import { apiFetch, errorText } from '../lib/api';
import { parseFraction, showAmount } from '../lib/fraction';
import { intlLocale } from '../lib/format';
import { stockText } from '../lib/pantry';
import { addDays, cookLink, dayOfMonth, weekDays, weekdayShort } from '../lib/plan';
import { newKey } from '../lib/recipes';
import type { MealSlot, LeftoversInPantry, Pantry, PlanEntry, PlanKind, PlanWeek } from '../lib/types';

export interface Adding {
  day: string;
  slotId: number | null;
}

const fold = (text: string) => text.toLocaleLowerCase().normalize('NFKD').replace(/\p{M}/gu, '');

/** A snack is mostly something from the pantry: an apple, a yoghurt. */
const usualKind = (meal: Pick<MealSlot, 'kind'> | null): PlanKind => (meal?.kind === 'snack' ? 'product' : 'recipe');

export function AddSheet({ week, start, show, onClose }: { week: PlanWeek; start: Adding; show: (day: string) => void; onClose: () => void }) {
  const t = useT();
  const p = t.plan;
  const format = useFormat();
  const locale = intlLocale(format.lang);
  const { toast } = useFeedback();
  const write = usePlanWrite();
  const [day, setDay] = useState(start.day);
  const [slot, setSlot] = useState(start.slotId === null ? '' : String(start.slotId));
  const meal = week.slots.find((item) => String(item.id) === slot) ?? null;
  const [kind, setKind] = useState<PlanKind>(usualKind(meal));
  const suggestions = useCookSuggestions(kind === 'recipe', slot ? Number(slot) : null);
  const [search, setSearch] = useState('');
  const [recipeId, setRecipeId] = useState<number | null>(null);
  const [leftovers, setLeftovers] = useState<LeftoversInPantry | null>(null);
  const [productId, setProductId] = useState<number | null>(null);
  const [amount, setAmount] = useState('1');
  const [unit, setUnit] = useState('');
  const [servings, setServings] = useState<number | null>(null);
  const [note, setNote] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [key] = useState(newKey);

  const recipes = useMemo(() => {
    const words = fold(search).split(/\s+/).filter(Boolean);
    return (suggestions.data ?? []).filter(({ recipe }) => {
      const text = fold([recipe.title, ...recipe.tags, ...recipe.products].join(' '));
      return words.every((word) => text.includes(word));
    });
  }, [suggestions.data, search]);
  const chosen = suggestions.data?.find((item) => item.recipe.id === recipeId)?.recipe;
  // Someone cannot eat something in it: said before it is planned, and planned only on purpose
  const allergy = chosen?.tastes?.some((taste) => taste.level === 'allergy');
  const ready = kind === 'recipe' ? recipeId !== null : kind === 'leftovers' ? leftovers !== null
    : kind === 'product' ? productId !== null : note.trim().length > 0;

  /** Another meal: what is planned for it follows, unless something is chosen already. */
  const chooseMeal = (id: string) => {
    setSlot(id);
    if (!ready && kind === usualKind(meal)) setKind(usualKind(week.slots.find((item) => String(item.id) === id) ?? null));
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!ready || busy) return;
    setBusy(true);
    setError('');
    const body = {
      day,
      slot_id: slot ? Number(slot) : null,
      kind,
      ...(kind === 'recipe' ? { recipe_id: recipeId, servings } : {}),
      ...(kind === 'leftovers' ? { product_id: leftovers?.product_id, servings } : {}),
      ...(kind === 'product' ? { product_id: productId, amount: amount.trim() || null, unit_id: unit ? Number(unit) : null } : {}),
      ...(kind === 'note' ? { note: note.trim() } : {}),
    };
    try {
      const entry = await write<PlanEntry>('/plan/entries', 'POST', body, key);
      toast(p.planned(entry.title ?? ''));
      show(day);
      onClose();
    } catch (failure) {
      setError(errorText(failure));
      setBusy(false);
    }
  };

  const { pantry } = useParts();
  const kinds: [PlanKind, string][] = [
    ['recipe', p.tabRecipe], ['product', p.tabProduct], ...(pantry ? [['leftovers', p.tabLeftovers] as [PlanKind, string]] : []), ['note', p.tabNote],
  ];
  return (
    <Sheet name={p.addTitle} onClose={onClose}>
      <form className="form" onSubmit={(event) => void submit(event)}>
        <DayPick day={day} onDay={setDay} days={weekDays(week.start > week.today ? week.start : week.today)} today={week.today} />
        <MealPick slots={week.slots} slot={slot} onSlot={chooseMeal} />
        <div className="chips segmented" role="group" aria-label={p.what}>
          {kinds.map(([value, label]) => (
            <button key={value} type="button" className="chip" aria-pressed={kind === value} onClick={() => { setKind(value); setServings(null); }}>{label}</button>
          ))}
        </div>

        {kind === 'recipe' && (
          <>
            <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={p.searchRecipes} aria-label={p.searchRecipes} />
            <p className="subtle small m-0">{meal?.kind ? p.fitsFirst(meal.name) : p.bestFirst}</p>
            {queryState([suggestions], !!suggestions.data) ?? (
              recipes.length === 0 ? <p className="empty">{p.noRecipes}</p> : (
                <ul className="list pick-list" aria-label={p.tabRecipe}>
                  {recipes.map(({ recipe, cover, fits }) => {
                    const missing = cover.missing + cover.short;
                    return (
                      <li key={recipe.id}>
                        <label className="row pick">
                          <input type="radio" name="plan-recipe" checked={recipeId === recipe.id} onChange={() => { setRecipeId(recipe.id); setServings(recipe.servings); }} />
                          <span className="main">
                            <span className="title">{recipe.title}</span>
                            {fits && meal?.kind !== 'main' && <span className="meta">{p.fits(meal?.name ?? '')}</span>}
                            {cover.uses_soon.length > 0 && <span className="meta">{p.usesSoon(cover.uses_soon.join(', '))}</span>}
                            {recipe.tastes?.length ? <span className="meta"><TasteMark tastes={recipe.tastes} /></span> : null}
                          </span>
                          {missing > 0 ? <span className="badge warn">{p.lacking(missing)}</span>
                            : cover.all_there ? <span className="badge ok"><CheckIcon />{p.allThere}</span> : null}
                        </label>
                      </li>
                    );
                  })}
                </ul>
              )
            )}
          </>
        )}

        {kind === 'product' && (
          <ProductPick productId={productId} amount={amount} unit={unit} locale={locale}
            onProduct={(id, stockUnit) => { setProductId(id); setUnit(stockUnit === null ? '' : String(stockUnit)); setAmount(stockUnit === null ? '1' : ''); }}
            onAmount={setAmount} onUnit={setUnit} />
        )}

        {kind === 'leftovers' && (
          week.leftovers.length === 0 ? <p className="subtle">{p.noLeftovers}</p> : (
            <ul className="list pick-list" aria-label={p.tabLeftovers}>
              {week.leftovers.map((item) => {
                const portions = parseFraction(item.available);
                return (
                  <li key={item.product_id}>
                    <label className="row pick">
                      <input type="radio" name="plan-leftovers" checked={leftovers?.product_id === item.product_id}
                        onChange={() => { setLeftovers(item); setServings(portions ? Math.max(1, Math.floor(portions.n / portions.d)) : 1); }} />
                      <span className="main">
                        <span className="title">{item.name}</span>
                        <span className="meta">
                          {[portions ? p.portionsLeft(showAmount(portions, locale)) : null, item.best_before ? p.keeps(format.date(item.best_before)) : null].filter(Boolean).join(' · ')}
                        </span>
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          )
        )}

        {kind === 'note' && (
          <label>{p.note}
            <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder={p.notePlaceholder} autoFocus />
          </label>
        )}

        {(kind === 'recipe' || kind === 'leftovers') && servings !== null && (
          <Portions value={servings} onChange={setServings} label={chosen ? `${p.servings}: ${chosen.title}` : p.servings} />
        )}
        {kind === 'recipe' && allergy && <TasteNotice tastes={chosen?.tastes} />}
        {error && <p className="error" role="alert">{error}</p>}
        <div className="button-row sheet-actions">
          <button type="submit" className="button primary" disabled={!ready || busy}>{kind === 'recipe' && allergy ? p.planAnyway : p.addTitle}</button>
          <button type="button" className="button" onClick={onClose}>{t.common.cancel}</button>
        </div>
      </form>
    </Sheet>
  );
}

/** Something from the pantry as it is (an apple, a yoghurt): which product, and how much. */
function ProductPick({ productId, amount, unit, locale, onProduct, onAmount, onUnit }: {
  productId: number | null;
  amount: string;
  unit: string;
  locale: string;
  onProduct: (id: number, stockUnit: number | null) => void;
  onAmount: (value: string) => void;
  onUnit: (value: string) => void;
}) {
  const t = useT();
  const p = t.plan;
  const products = useProducts();
  const units = useUnits();
  const pantry = useGroupQuery<Pantry>('/pantry', useParts().pantry);
  const [search, setSearch] = useState('');
  const held = useMemo(() => new Map((pantry.data?.products ?? []).map((item) => [item.product.id, item])), [pantry.data]);
  const shown = useMemo(() => {
    const words = fold(search).split(/\s+/).filter(Boolean);
    const found = (products.data ?? []).filter((product) => words.every((word) => fold(product.name).includes(word)));
    // What is there first
    const there = (id: number) => (held.get(id)?.present ? 0 : 1);
    return found.sort((a, b) => there(a.id) - there(b.id)).slice(0, 60);
  }, [products.data, held, search]);
  return (
    <>
      <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={p.searchProducts} aria-label={p.searchProducts} />
      {queryState([products], !!products.data) ?? (
        shown.length === 0 ? <p className="empty">{p.noProducts}</p> : (
          <ul className="list pick-list" aria-label={p.tabProduct}>
            {shown.map((product) => {
              const stock = held.get(product.id);
              const there = stock
                ? stock.presence_only
                  ? (stock.present ? t.pantry.there : t.pantry.gone)
                  : stockText(parseFraction(stock.total), stock.unit, locale, t.pantry.pieces) || t.pantry.gone
                : null;
              return (
                <li key={product.id}>
                  <label className="row pick">
                    <input type="radio" name="plan-product" checked={productId === product.id}
                      onChange={() => onProduct(product.id, product.stock_unit?.id ?? null)} />
                    <span className="main">
                      <span className="title">{product.name}</span>
                      {there && <span className="meta">{p.inPantry(there)}</span>}
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        )
      )}
      {productId !== null && (
        <div className="add-row">
          <label className="grow">{p.amount}
            <input value={amount} onChange={(e) => onAmount(e.target.value)} inputMode="decimal" maxLength={20} placeholder={p.some} />
          </label>
          <label className="grow">{p.unit}
            <select value={unit} onChange={(e) => onUnit(e.target.value)}>
              <option value="">{t.pantry.pieces}</option>
              {(units.data ?? []).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </label>
        </div>
      )}
    </>
  );
}

function Portions({ value, onChange, label, title, min = 1 }: {
  value: number;
  onChange: (value: number) => void;
  label: string;
  /** Shown before the stepper; "Portions" when left out */
  title?: string;
  min?: number;
}) {
  const t = useT();
  const r = t.recipes;
  return (
    <div className="portions">
      <span>{title ?? t.plan.servings}</span>
      <span className="spacer" />
      <span className="stepper" role="group" aria-label={label}>
        <button type="button" className="button small" onClick={() => onChange(Math.max(min, value - 1))} disabled={value <= min} aria-label={r.fewer}><MinusIcon /></button>
        <output aria-live="polite">{r.servingsCount(value)}</output>
        <button type="button" className="button small" onClick={() => onChange(Math.min(999, value + 1))} aria-label={r.more}><PlusIcon /></button>
      </span>
    </div>
  );
}

// ---------- One entry: cook, move, eaten, remove ----------

export function EntrySheet({ week, entry, online, show, onClose }: { week: PlanWeek; entry: PlanEntry; online: boolean; show: (day: string) => void; onClose: () => void }) {
  const t = useT();
  const p = t.plan;
  const { toast, confirm } = useFeedback();
  const write = usePlanWrite();
  const [day, setDay] = useState(entry.day);
  const [slot, setSlot] = useState(entry.slot_id === null ? '' : String(entry.slot_id));
  const [servings, setServings] = useState(entry.servings ?? 1);
  const [note, setNote] = useState(entry.note ?? '');
  const [amount, setAmount] = useState(entry.amount ?? '');
  const [unit, setUnit] = useState(entry.unit ? String(entry.unit.id) : '');
  const units = useUnits();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const title = entry.title ?? '';
  const product = entry.kind === 'product';

  const run = async (work: () => Promise<unknown>, done: string) => {
    setBusy(true);
    setError('');
    try {
      await work();
      toast(done);
      onClose();
    } catch (failure) {
      setError(errorText(failure));
      setBusy(false);
    }
  };
  const changed = day !== entry.day || slot !== (entry.slot_id === null ? '' : String(entry.slot_id))
    || (entry.kind !== 'note' && !product && servings !== entry.servings) || (entry.kind === 'note' && note.trim() !== (entry.note ?? ''))
    || (product && (amount.trim() !== (entry.amount ?? '') || unit !== (entry.unit ? String(entry.unit.id) : '')));
  const save = (event: FormEvent) => {
    event.preventDefault();
    if (!changed || (entry.kind === 'note' && !note.trim())) return;
    const body = {
      day,
      slot_id: slot ? Number(slot) : null,
      version: entry.version,
      ...(entry.kind === 'note' ? { note: note.trim() }
        : product ? { amount: amount.trim() || null, unit_id: unit ? Number(unit) : null } : { servings }),
    };
    void run(async () => {
      await write(`/plan/entries/${entry.id}`, 'PATCH', body);
      show(day);
    }, p.moved);
  };
  const remove = async () => {
    const meals = entry.prep?.meals.filter((meal) => !meal.done).length ?? 0;
    const question = meals ? p.confirmRemovePrep(title, meals) : p.confirmRemove(title);
    if (await confirm(question, { confirmLabel: p.remove, danger: true })) {
      void run(() => write(`/plan/entries/${entry.id}`, 'DELETE'), p.removed);
    }
  };
  // Cooking ahead puts the portions into the pantry
  const { pantry } = useParts();
  const [prepping, setPrepping] = useState(false);
  if (prepping) return <PrepSheet week={week} entry={entry} onClose={onClose} />;
  const eaten = (done: boolean) => void run(() => write(`/plan/entries/${entry.id}/done`, 'POST', { done }), p.eatenDone);

  return (
    <Sheet name={title} onClose={onClose}>
      {entry.kind === 'recipe' && entry.recipe && (
        <div className="button-row mt-0">
          {!entry.done && (
            <Link className="button primary" to={cookLink(entry)}>
              <PotIcon />{p.cook}
            </Link>
          )}
          <Link className="button" to={`../recipes/${entry.recipe.id}`}>{p.recipe}</Link>
          {!entry.done && online && pantry && <button type="button" className="button" onClick={() => setPrepping(true)}>{p.prepButton}</button>}
        </div>
      )}
      {online ? (
        <form className="form" onSubmit={save}>
          <DayPick day={day} onDay={setDay} days={weekDays(week.start > week.today ? week.start : week.today)} today={week.today} />
          <MealPick slots={week.slots} slot={slot} onSlot={setSlot} />
          {entry.kind === 'note' ? (
            <label>{p.note}
              <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} />
            </label>
          ) : product ? (
            <div className="add-row">
              <label className="grow">{p.amount}
                <input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" maxLength={20} placeholder={p.some} />
              </label>
              <label className="grow">{p.unit}
                <select value={unit} onChange={(e) => setUnit(e.target.value)}>
                  <option value="">{t.pantry.pieces}</option>
                  {(units.data ?? []).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                </select>
              </label>
            </div>
          ) : (
            <Portions value={servings} onChange={setServings} label={p.servings} />
          )}
          <div className="button-row">
            <button type="submit" className="button primary" disabled={!changed || busy}>{t.common.save}</button>
            {(entry.kind !== 'recipe' || entry.done) && (
              <button type="button" className="button" disabled={busy} onClick={() => eaten(!entry.done)}>{entry.done ? p.notEaten : p.markEaten}</button>
            )}
            <span className="spacer" />
            <button type="button" className="button danger" disabled={busy} onClick={() => void remove()}>{p.remove}</button>
          </div>
        </form>
      ) : <p className="subtle">{p.offline}</p>}
      {error && <p className="error" role="alert">{error}</p>}
    </Sheet>
  );
}

// ---------- Meal prep: cooked on one day for later meals ----------

interface PrepMeal {
  day: string;
  slotId: number | null;
  servings: number;
}

/** How many days after cooking meals can be chosen */
const PREP_DAYS = 7;

function PrepSheet({ week, entry, onClose }: { week: PlanWeek; entry: PlanEntry; onClose: () => void }) {
  const t = useT();
  const p = t.plan;
  const format = useFormat();
  const locale = intlLocale(format.lang);
  const { toast } = useFeedback();
  const gid = useGroupId();
  const queryClient = useQueryClient();
  const open = (entry.prep?.meals ?? []).filter((meal) => !meal.done);
  const ahead = open.reduce((sum, meal) => sum + (meal.servings ?? 0), 0) + (entry.prep?.freeze ?? 0);
  // The portions for the meal it is cooked for stay as they are
  const own = Math.max(0, (entry.servings ?? 0) - ahead);
  const each = Math.max(1, own || entry.recipe?.servings || 2);
  const [meals, setMeals] = useState<PrepMeal[]>(() =>
    open.map((meal) => ({ day: meal.day, slotId: meal.slot_id, servings: meal.servings ?? each })),
  );
  const [freeze, setFreeze] = useState(entry.prep?.freeze ?? 0);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const slots = week.slots;
  const cookSlot = slots.findIndex((slot) => slot.id === entry.slot_id);
  // The meals after the cooking: later meals of the same day, then the days after it
  const choices: { day: string; slotId: number | null; label: string }[] = [];
  for (let offset = 0; offset <= PREP_DAYS; offset += 1) {
    const day = addDays(entry.day, offset);
    const dayLabel = `${weekdayShort(day, locale)} ${dayOfMonth(day)}.`;
    if (!slots.length) {
      if (offset > 0) choices.push({ day, slotId: null, label: dayLabel });
      continue;
    }
    slots.forEach((slot, index) => {
      if (offset === 0 && (cookSlot < 0 || index <= cookSlot)) return;
      choices.push({ day, slotId: slot.id, label: `${dayLabel} ${slot.name}` });
    });
  }
  const isChosen = (day: string, slotId: number | null) => meals.some((meal) => meal.day === day && meal.slotId === slotId);
  const toggle = (day: string, slotId: number | null) =>
    setMeals((current) =>
      isChosen(day, slotId)
        ? current.filter((meal) => !(meal.day === day && meal.slotId === slotId))
        : [...current, { day, slotId, servings: each }].sort((a, b) => a.day.localeCompare(b.day)),
    );
  const setServings = (index: number, servings: number) =>
    setMeals((current) => current.map((meal, i) => (i === index ? { ...meal, servings } : meal)));
  const total = own + meals.reduce((sum, meal) => sum + meal.servings, 0) + freeze;
  const labelOf = (meal: PrepMeal) => choices.find((choice) => choice.day === meal.day && choice.slotId === meal.slotId)?.label
    ?? weekdayShort(meal.day, locale);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await apiFetch<PlanEntry>(`/v1/groups/${gid}/plan/entries/${entry.id}/prep`, {
        method: 'PUT',
        body: JSON.stringify({
          meals: meals.map((meal) => ({ day: meal.day, slot_id: meal.slotId, servings: meal.servings })),
          freeze,
          version: entry.version,
        }),
      });
      toast(p.prepSaved);
      onClose();
    } catch (failure) {
      setError(errorText(failure));
      setBusy(false);
    } finally {
      void queryClient.invalidateQueries({ queryKey: groupKey(gid) });
    }
  };

  return (
    <Sheet name={`${p.prepTitle}: ${entry.title ?? ''}`} onClose={onClose}>
      <form className="form" onSubmit={(event) => void submit(event)}>
        <p className="subtle small m-0">{p.prepHint}</p>
        <fieldset>
          <legend>{p.prepMeals}</legend>
          <div className="chips">
            {choices.map((choice) => (
              <button key={`${choice.day}-${choice.slotId}`} type="button" className="chip" aria-pressed={isChosen(choice.day, choice.slotId)}
                onClick={() => toggle(choice.day, choice.slotId)}>{choice.label}</button>
            ))}
          </div>
        </fieldset>
        {meals.map((meal, index) => (
          <Portions key={`${meal.day}-${meal.slotId}`} value={meal.servings} onChange={(value) => setServings(index, value)}
            label={p.portionsFor(labelOf(meal))} title={labelOf(meal)} />
        ))}
        <Portions value={freeze} min={0} onChange={setFreeze} label={p.prepFreeze} title={p.prepFreeze} />
        <p className="m-0" aria-live="polite">{p.prepTotal(total)}</p>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="button-row">
          <button type="submit" className="button primary" disabled={busy}>{t.common.save}</button>
          {open.length > 0 && (
            <button type="button" className="button" disabled={busy} onClick={() => { setMeals([]); setFreeze(0); }}>{p.prepNone}</button>
          )}
          <button type="button" className="button" onClick={onClose}>{t.common.cancel}</button>
        </div>
      </form>
    </Sheet>
  );
}

/** What the week costs by the last prices, against the budget when the household has one. */
