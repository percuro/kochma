import { lazy, Suspense, useMemo, useState, type DragEvent, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { useFeedback } from '../components/feedback-context';
import { BasketIcon, CheckIcon, ChevronLeftIcon, ChevronRightIcon, MinusIcon, PlusIcon, PotIcon, WeekIcon } from '../components/Icons';
import { queryState } from '../components/queryState';
import { DayPick, MealPick } from '../components/DayMealPick';
import { PrintButton } from '../components/PrintButton';
import { Sheet } from '../components/Sheet';
import { TasteMark, TasteNotice } from '../components/Tastes';
import { useFormat } from '../hooks/useFormat';
import { groupKey, useGroupId } from '../hooks/useGroupData';
import { useOnline } from '../hooks/useOnline';
import { usePrinting } from '../hooks/usePrinting';
import { useProducts, useUnits } from '../hooks/useKitchen';
import { useGroupQuery } from '../hooks/useGroupData';
import { useMoney } from '../hooks/useMoney';
import { useLocations } from '../hooks/usePantry';
import { useCookSuggestions, usePlanWeek } from '../hooks/usePlan';
import { useT } from '../i18n';
import { apiFetch, errorText } from '../lib/api';
import { parseFraction, showAmount } from '../lib/fraction';
import { intlLocale } from '../lib/format';
import { daysUntil, stockText } from '../lib/pantry';
import {
  addDays, byDay, dayOfMonth, daysBetween, lacking, mondayOf, nextFreeSlot, nextToday, proposalStart, slotName, weekDays, weekdayLong, weekdayShort,
  weekRange,
} from '../lib/plan';
import { newKey, totalMinutes } from '../lib/recipes';
import type { Expiring, LeftoversInPantry, MealSlot, Pantry, PlanEntry, PlanKind, PlanWeek, TomorrowNote, WeekCost } from '../lib/types';

// Loaded when a week is to be suggested: it needs a connection anyway
const ProposeSheet = lazy(() => import('../components/ProposeSheet').then((module) => ({ default: module.ProposeSheet })));

const fold = (text: string) => text.toLocaleLowerCase().normalize('NFKD').replace(/\p{M}/gu, '');

/** Write to the plan, then read the household again (plan, pantry, list). */
function usePlanWrite() {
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

/** Into cooking mode for a planned recipe; cooked ahead, with the portions to keep and to freeze. */
function cookLink(entry: PlanEntry): string {
  const recipe = entry.recipe!;
  const ahead = entry.prep ? `&left=${entry.prep.leftovers}&freeze=${entry.prep.to_freezer}` : '';
  return `../recipes/${recipe.id}/cook?servings=${entry.servings ?? recipe.servings}&plan=${entry.id}${ahead}`;
}

/** A day within the coming week by its weekday ("Mo"), later ones as a short date ("25. Dez."). */
function shortDay(iso: string, locale: string, format: { shortDate: (iso: string, days: number) => string }): string {
  const days = daysUntil(iso);
  return days >= 0 && days < 7 ? weekdayShort(iso, locale) : format.shortDate(iso, days);
}

/** "1 Stück", "200 g": how much of something from the pantry is planned; empty for "some". */
function amountText(entry: PlanEntry, locale: string, pieces: string): string {
  return stockText(parseFraction(entry.amount ?? null), entry.unit ?? null, locale, pieces);
}

/** "Wed, Thu" for the meals a recipe is cooked ahead for. */
function prepDays(entry: PlanEntry, locale: string): string {
  const days = [...new Set((entry.prep?.meals ?? []).filter((meal) => !meal.done).map((meal) => meal.day))];
  return days.map((day) => weekdayShort(day, locale)).join(', ');
}

interface Adding {
  day: string;
  slotId: number | null;
}

export function PlanPage() {
  const t = useT();
  const p = t.plan;
  const format = useFormat();
  const locale = intlLocale(format.lang);
  const online = useOnline();
  const [params, setParams] = useSearchParams();
  const wanted = params.get('week');
  const week = usePlanWeek(wanted && /^\d{4}-\d{2}-\d{2}$/.test(wanted) ? wanted : undefined);
  const data = week.data;
  const [adding, setAdding] = useState<Adding | null>(null);
  const [acting, setActing] = useState<PlanEntry | null>(null);
  const [proposing, setProposing] = useState(false);

  const goTo = (start: string | null) => setParams(start ? { week: start } : {}, { replace: true });
  const state = queryState([week], !!data);

  return (
    <>
      <h1 className="sr-only">{p.title}</h1>
      {state ?? (
        <PlanWeekView data={data!} locale={locale} online={online} goTo={goTo}
          onAdd={(day, slotId) => setAdding({ day, slotId })} onEntry={setActing} onPropose={() => setProposing(true)} />
      )}
      {proposing && data && <Suspense fallback={null}><ProposeSheet week={data} onClose={() => setProposing(false)} /></Suspense>}
      {adding && data && <AddSheet week={data} start={adding} onClose={() => setAdding(null)} />}
      {acting && data && <EntrySheet week={data} entry={acting} online={online} onClose={() => setActing(null)} />}
    </>
  );
}

const DRAG_TYPE = 'application/x-plan-entry';

/** Moving entries to another day with the mouse: only with a fine pointer, and only online. */
function useDragToDay(data: PlanWeek, online: boolean, locale: string) {
  const p = useT().plan;
  const write = usePlanWrite();
  const { toast } = useFeedback();
  const fine = useMemo(() => typeof window !== 'undefined' && window.matchMedia?.('(pointer: fine)').matches, []);
  const [dragged, setDragged] = useState<PlanEntry | null>(null);
  const [target, setTarget] = useState<string | null>(null);
  const enabled = fine && online;

  const end = () => {
    setDragged(null);
    setTarget(null);
  };
  const move = async (entry: PlanEntry, day: string) => {
    end();
    if (entry.day === day) return;
    try {
      await write(`/plan/entries/${entry.id}`, 'PATCH', { day, slot_id: entry.slot_id, version: entry.version });
      toast(p.movedTo(entry.title ?? '', weekdayLong(day, locale)));
    } catch (failure) {
      toast(errorText(failure));
    }
  };
  return {
    enabled,
    dragged,
    target,
    /** On an entry: it can be picked up */
    source: (entry: PlanEntry) =>
      enabled
        ? {
            draggable: true,
            onDragStart: (event: DragEvent) => {
              event.dataTransfer.setData(DRAG_TYPE, String(entry.id));
              event.dataTransfer.effectAllowed = 'move';
              setDragged(entry);
            },
            onDragEnd: end,
          }
        : {},
    /** On a day: an entry can be put there */
    zone: (day: string) =>
      enabled && dragged
        ? {
            onDragOver: (event: DragEvent) => {
              event.preventDefault();
              event.dataTransfer.dropEffect = 'move';
              if (target !== day) setTarget(day);
            },
            onDrop: (event: DragEvent) => {
              event.preventDefault();
              const id = Number(event.dataTransfer.getData(DRAG_TYPE));
              const entry = data.entries.find((item) => item.id === id) ?? dragged;
              void move(entry, day);
            },
          }
        : {},
  };
}

function PlanWeekView({ data, locale, online, goTo, onAdd, onEntry, onPropose }: {
  data: PlanWeek;
  locale: string;
  online: boolean;
  goTo: (start: string | null) => void;
  onAdd: (day: string, slotId: number | null) => void;
  onEntry: (entry: PlanEntry) => void;
  onPropose: () => void;
}) {
  const p = useT().plan;
  const days = weekDays(data.start);
  const entries = byDay(data.entries);
  const thisWeek = mondayOf(data.today) === data.start;
  const today = thisWeek ? nextToday(data.entries, data.today) : null;
  const shopFrom = thisWeek ? data.today : data.start;
  const drag = useDragToDay(data, online, locale);
  // Days of this week that are over: one line, unfolded on request (or while dragging, to drop onto them)
  const [showPast, setShowPast] = useState(false);
  const past = thisWeek ? days.filter((day) => day < data.today) : [];
  const folded = past.length > 0 && !showPast && !drag.dragged;
  const pastCount = past.reduce((sum, day) => sum + (entries.get(day)?.length ?? 0), 0);
  const pastRange = past.length === 1
    ? weekdayShort(past[0], locale)
    : `${weekdayShort(past[0] ?? data.start, locale)}–${weekdayShort(past[past.length - 1] ?? data.start, locale)}`;
  // The day an entry is dragged over: marked by a frame and a word, not by colour alone
  const dropHere = (day: string) =>
    drag.dragged && drag.target === day && drag.dragged.day !== day ? <span className="drop-hint" aria-hidden="true">{p.dropHere}</span> : null;
  const zoneClass = (base: string, day: string) => (drag.dragged && drag.target === day && drag.dragged.day !== day ? `${base} drop-target` : base);
  // On paper: the whole week as a table, nothing folded away
  const printing = usePrinting();
  if (printing) return <PrintWeek data={data} locale={locale} />;

  return (
    <>
      <div className="week-head">
        <nav className="week-nav" aria-label={p.title}>
          <button type="button" className="icon-button" onClick={() => goTo(addDays(data.start, -7))} aria-label={p.previousWeek}><ChevronLeftIcon /></button>
          <strong aria-live="polite">{weekRange(data.start, locale)}</strong>
          <button type="button" className="icon-button" onClick={() => goTo(addDays(data.start, 7))} aria-label={p.nextWeek}><ChevronRightIcon /></button>
        </nav>
        {!thisWeek && <button type="button" className="button small" onClick={() => goTo(null)}>{p.thisWeek}</button>}
        {/* A week that is over has nothing left to suggest */}
        {proposalStart(data) && <button type="button" className="button small" disabled={!online} onClick={onPropose}><WeekIcon />{p.propose}</button>}
        <Link className="button small" to={`shopping?start=${shopFrom}&end=${addDays(data.start, 6)}`}><BasketIcon />{p.shop}</Link>
      </div>
      {data.cost?.cents != null && <WeekCostLine cost={data.cost} />}
      {!online && <p className="notice info" role="status">{p.offline}</p>}
      <div className="cols">
        <div>
          {thisWeek && <TodayCard today={data.today} entry={today} all={entries.get(data.today) ?? []} slots={data.slots} locale={locale} online={online}
            onAdd={() => onAdd(data.today, nextFreeSlot(data.entries, data.slots, data.today))} onEntry={onEntry} />}
          {thisWeek && data.tomorrow?.length > 0 && <TomorrowCard notes={data.tomorrow} tomorrow={addDays(data.today, 1)} />}
          <ul className="list card plan-week" aria-label={weekRange(data.start, locale)}>
            {past.length > 0 && (
              <li className="row past-toggle">
                <button type="button" className="main entry free" aria-expanded={!folded} onClick={() => setShowPast((now) => !now)}>
                  <span className="title">{folded ? p.pastShow : p.pastHide}</span>
                  <span className="meta">{p.pastDays(pastRange, pastCount)}</span>
                </button>
                <ChevronRightIcon />
              </li>
            )}
            {days.filter((day) => (!folded || day >= data.today) && (day !== data.today || !thisWeek || drag.dragged)).map((day) => {
              const own = entries.get(day) ?? [];
              const label = <span className="day" aria-hidden="true">{weekdayShort(day, locale)}<b>{dayOfMonth(day)}</b></span>;
              const plus = (
                <button type="button" className="icon-button small" disabled={!online} onClick={() => onAdd(day, nextFreeSlot(data.entries, data.slots, day))}
                  aria-label={p.planDay(`${weekdayLong(day, locale)}, ${dayOfMonth(day)}.`)}><PlusIcon /></button>
              );
              const rowClass = zoneClass(day === data.today ? 'row today' : 'row', day);
              if (!own.length) {
                return (
                  <li key={day} className={rowClass} {...drag.zone(day)}>
                    {label}
                    <span className="main free"><span className="sr-only">{weekdayLong(day, locale)}: </span>{p.nothingPlanned}</span>
                    {dropHere(day)}
                    {plus}
                  </li>
                );
              }
              return own.map((entry, index) => (
                <li key={entry.id} className={rowClass} {...drag.zone(day)}>
                  {index === 0 ? label : <span className="day" aria-hidden="true" />}
                  <EntryRow entry={entry} slots={data.slots} locale={locale} onOpen={() => onEntry(entry)} drag={drag.source(entry)} />
                  {index === own.length - 1 && dropHere(day)}
                  {index === own.length - 1 && plus}
                </li>
              ));
            })}
          </ul>
        </div>
        <SoonColumn data={data} locale={locale} />
      </div>
      <p className="print-link"><PrintButton /></p>
    </>
  );
}

/** The week for the fridge door: every day with its meals, in the order of the day. */
function PrintWeek({ data, locale }: { data: PlanWeek; locale: string }) {
  const t = useT();
  const entries = byDay(data.entries);
  return (
    <section className="print-week" aria-labelledby="print-week">
      <h2 id="print-week">{t.plan.title} · {weekRange(data.start, locale)}</h2>
      <table>
        <tbody>
          {weekDays(data.start).map((day) => (
            <tr key={day}>
              <th scope="row">{weekdayLong(day, locale)}, {dayOfMonth(day)}.</th>
              <td>
                {(entries.get(day) ?? []).map((entry) => {
                  const slot = slotName(entry, data.slots);
                  const portions = entry.kind === 'recipe' && entry.servings ? t.recipes.servingsCount(entry.servings) : null;
                  return (
                    <p key={entry.id}>
                      {slot && <span className="slot">{slot}: </span>}
                      {entry.title}
                      {portions && <span className="meta"> · {portions}</span>}
                    </p>
                  );
                })}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function EntryRow({ entry, slots, locale, onOpen, drag = {} }: {
  entry: PlanEntry;
  slots: MealSlot[];
  locale: string;
  onOpen: () => void;
  /** Mouse only: the entry can be dragged to another day (the sheet does the same for everyone) */
  drag?: object;
}) {
  const t = useT();
  const p = t.plan;
  const format = useFormat();
  const missing = lacking(entry);
  const slot = slotName(entry, slots);
  const keeps = entry.kind === 'leftovers' ? entry.leftovers?.best_before : null;
  const meta = [
    entry.kind === 'product' ? amountText(entry, locale, t.pantry.pieces) || null : null,
    entry.kind !== 'note' && entry.kind !== 'product' && entry.servings ? t.recipes.servingsCount(entry.servings) : null,
    keeps ? p.keeps(shortDay(keeps, locale, format)) : null,
    entry.prep && prepDays(entry, locale) ? p.prepFor(prepDays(entry, locale)) : null,
    entry.prep?.freeze ? p.prepFrozen(entry.prep.freeze) : null,
    entry.prep_entry && !entry.done
      ? (entry.prep_entry.done ? p.cookedOn : p.cooksOn)(weekdayShort(entry.prep_entry.day, locale))
      : null,
    entry.done ? p.eaten : null,
  ].filter(Boolean);
  return (
    <>
      <button type="button" className={entry.kind === 'note' ? 'main entry free' : 'main entry'} onClick={onOpen} {...drag}>
        <span className="title">{entry.title}</span>
        {/* Shown above the title; read after it, so the entry is named by what there is */}
        <span className="slot"><span className="sr-only">{weekdayLong(entry.day, locale)}{slot ? ' · ' : ''}</span>{slot}</span>
        {meta.length > 0 && <span className="meta">{meta.join(' · ')}</span>}
      </button>
      {entry.done ? (
        <span className="badge ok"><CheckIcon />{p.eaten}</span>
      ) : entry.kind === 'leftovers' ? null : entry.kind === 'product' ? (
        missing ? <span className="badge warn">{t.recipes.cover[entry.stock_state ?? 'missing']}</span> : null
      ) : missing ? (
        <span className="badge warn">{p.lacking(missing)}</span>
      ) : entry.cover?.all_there ? (
        <span className="badge ok"><CheckIcon />{p.allThere}</span>
      ) : null}
    </>
  );
}

function TodayCard({ today, entry, all, slots, locale, online, onAdd, onEntry }: {
  today: string;
  /** The next meal of the day still to come: what cooking and the big title are about */
  entry: PlanEntry | null;
  /** Everything planned for today, in the order of the meals */
  all: PlanEntry[];
  slots: MealSlot[];
  locale: string;
  online: boolean;
  onAdd: () => void;
  onEntry: (entry: PlanEntry) => void;
}) {
  const t = useT();
  const p = t.plan;
  const eyebrow = p.todayIs(weekdayLong(today, locale));
  if (!all.length) {
    return (
      <section className="card feature" aria-label={eyebrow}>
        <p className="eyebrow">{eyebrow}</p>
        <p className="meta">{p.nothingToday}</p>
        <div className="button-row">
          <button type="button" className="button primary" disabled={!online} onClick={onAdd}><PlusIcon />{p.addTitle}</button>
        </div>
      </section>
    );
  }
  const minutes = entry?.recipe ? totalMinutes(entry.recipe) : null;
  const missing = entry ? lacking(entry) : null;
  const product = entry?.kind === 'product';
  const meta = entry ? [
    product ? amountText(entry, locale, t.pantry.pieces) || null : null,
    !product && entry.servings ? t.recipes.servingsCount(entry.servings) : null,
    minutes !== null ? t.recipes.minutes(minutes) : null,
    missing ? (product ? t.recipes.cover[entry.stock_state ?? 'missing'] : p.lackingLong(missing)) : null,
    entry.prep && prepDays(entry, locale) ? p.prepFor(prepDays(entry, locale)) : null,
  ].filter(Boolean).join(' · ') : '';
  return (
    <section className="card feature" aria-label={eyebrow}>
      <p className="eyebrow">{eyebrow}</p>
      <ul className="today-meals">
        {all.map((item) => (
          <li key={item.id} className={item === entry ? 'next' : item.done ? 'done' : undefined}>
            <button type="button" onClick={() => onEntry(item)}>
              <span className={item === entry ? 'dish' : 'title'}>{item.title}</span>
              <span className="slot">{slotName(item, slots)}</span>
              {item.done && <span className="badge ok"><CheckIcon />{p.eaten}</span>}
              {item === entry && meta && <span className="meta">{meta}</span>}
            </button>
          </li>
        ))}
      </ul>
      <div className="button-row">
        {entry?.kind === 'recipe' && entry.recipe ? (
          <>
            <Link className="button primary" to={cookLink(entry)}>
              <PotIcon />{p.cook}
            </Link>
            <Link className="button" to={`../recipes/${entry.recipe.id}`}>{p.recipe}</Link>
          </>
        ) : entry ? (
          <button type="button" className="button primary" onClick={() => onEntry(entry)}>{p.markEaten}</button>
        ) : null}
        <button type="button" className="icon-button" disabled={!online} onClick={onAdd} aria-label={p.planDay(`${weekdayLong(today, locale)}, ${dayOfMonth(today)}.`)} title={p.addTitle}><PlusIcon /></button>
      </div>
    </section>
  );
}

/** What to do today for tomorrow's recipes: thaw, the recipe's own note, what is missing. */
function TomorrowCard({ notes, tomorrow }: { notes: TomorrowNote[]; tomorrow: string }) {
  const p = useT().plan;
  const missing = notes.some((note) => note.missing.length > 0);
  return (
    <section className="card" aria-labelledby="for-tomorrow">
      <h2 id="for-tomorrow" className="label mt-0">{p.forTomorrow}</h2>
      <ul className="list">
        {notes.map((note) => (
          <li key={note.entry_id} className="row">
            <span className="main">
              {note.recipe_id !== null
                ? <Link className="title" to={`../recipes/${note.recipe_id}`}>{note.title}</Link>
                : <span className="title">{note.title}</span>}
              {note.cook_ahead ? <span className="meta">{p.cookAhead(note.cook_ahead)}</span> : null}
              {note.thaw.length > 0 && <span className="meta">{p.thaw(note.thaw.join(', '))}</span>}
              {note.prep_ahead && <span className="meta">{note.prep_ahead}</span>}
              {note.missing.length > 0 && <span className="meta">{p.stillMissing(note.missing.join(', '))}</span>}
            </span>
          </li>
        ))}
      </ul>
      {missing && (
        <div className="button-row">
          <Link className="button small" to={`shopping?start=${tomorrow}&end=${tomorrow}`}>{p.shopForTomorrow}</Link>
        </div>
      )}
    </section>
  );
}

/** What runs out soon, and which planned meal uses it. */
function SoonColumn({ data, locale }: { data: PlanWeek; locale: string }) {
  const p = useT().plan;
  const pantry = useT().pantry;
  const places = useLocations();
  const placeName = (id: number | null) => places.data?.find((place) => place.id === id)?.name ?? null;
  const match = data.expiring.find((item) => item.planned.length > 0);
  const when = (day: string) => {
    const days = daysBetween(data.today, day);
    return days === 0 ? p.whenToday : days === 1 ? p.whenTomorrow : p.whenDay(weekdayLong(day, locale));
  };
  return (
    <section aria-labelledby="use-soon">
      <h2 id="use-soon" className="label">{p.useSoon}</h2>
      {data.expiring.length === 0 ? <p className="subtle small">{p.nothingSoon}</p> : (
        <ul className="list card">
          {data.expiring.map((item: Expiring) => {
            const days = daysBetween(data.today, item.best_before);
            const amount = stockText(parseFraction(item.amount), item.unit, locale, item.leftovers ? pantry.portions : pantry.pieces);
            const meta = [amount, placeName(item.location_id)].filter(Boolean).join(' · ');
            return (
              <li key={item.entry_id} className="row">
                <span className="main">
                  <span className="title">{item.name}</span>
                  {meta && <span className="meta">{meta}</span>}
                </span>
                <span className={days <= 2 ? 'badge warn' : 'badge'}>{p.soonIn(days)}</span>
              </li>
            );
          })}
        </ul>
      )}
      {match && (
        <p className="subtle small">
          {p.goesWith(match.planned.map((planned) => planned.title).join(', '), when(match.planned[0].day))}
        </p>
      )}
    </section>
  );
}

// ---------- Planning: a recipe, leftovers, or a note ----------

function AddSheet({ week, start, onClose }: { week: PlanWeek; start: Adding; onClose: () => void }) {
  const t = useT();
  const p = t.plan;
  const format = useFormat();
  const locale = intlLocale(format.lang);
  const { toast } = useFeedback();
  const write = usePlanWrite();
  const [day, setDay] = useState(start.day);
  const [slot, setSlot] = useState(start.slotId === null ? '' : String(start.slotId));
  const meal = week.slots.find((item) => String(item.id) === slot) ?? null;
  // A snack is mostly something from the pantry: an apple, a yoghurt
  const [kind, setKind] = useState<PlanKind>(meal?.kind === 'snack' ? 'product' : 'recipe');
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
      onClose();
    } catch (failure) {
      setError(errorText(failure));
      setBusy(false);
    }
  };

  const kinds: [PlanKind, string][] = [['recipe', p.tabRecipe], ['product', p.tabProduct], ['leftovers', p.tabLeftovers], ['note', p.tabNote]];
  return (
    <Sheet title={p.addTitle} onClose={onClose}>
      <form className="form" onSubmit={(event) => void submit(event)}>
        <DayPick day={day} onDay={setDay} days={weekDays(week.start > week.today ? week.start : week.today)} today={week.today} />
        <MealPick slots={week.slots} slot={slot} onSlot={setSlot} />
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
  const pantry = useGroupQuery<Pantry>('/pantry');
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

function EntrySheet({ week, entry, online, onClose }: { week: PlanWeek; entry: PlanEntry; online: boolean; onClose: () => void }) {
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
    void run(() => write(`/plan/entries/${entry.id}`, 'PATCH', body), p.moved);
  };
  const remove = async () => {
    const meals = entry.prep?.meals.filter((meal) => !meal.done).length ?? 0;
    const question = meals ? p.confirmRemovePrep(title, meals) : p.confirmRemove(title);
    if (await confirm(question, { confirmLabel: p.remove, danger: true })) {
      void run(() => write(`/plan/entries/${entry.id}`, 'DELETE'), p.removed);
    }
  };
  const [prepping, setPrepping] = useState(false);
  if (prepping) return <PrepSheet week={week} entry={entry} onClose={onClose} />;
  const eaten = (done: boolean) => void run(() => write(`/plan/entries/${entry.id}/done`, 'POST', { done }), p.eatenDone);

  return (
    <Sheet title={title} onClose={onClose}>
      {entry.kind === 'recipe' && entry.recipe && (
        <div className="button-row mt-0">
          {!entry.done && (
            <Link className="button primary" to={cookLink(entry)}>
              <PotIcon />{p.cook}
            </Link>
          )}
          <Link className="button" to={`../recipes/${entry.recipe.id}`}>{p.recipe}</Link>
          {!entry.done && online && <button type="button" className="button" onClick={() => setPrepping(true)}>{p.prepButton}</button>}
        </div>
      )}
      {online ? (
        <form className="form" onSubmit={save}>
          <div className="add-row">
            <label className="grow">{p.day}
              <input type="date" value={day} onChange={(e) => e.target.value && setDay(e.target.value)} required />
            </label>
            {week.slots.length > 0 && (
              <label className="grow">{p.meal}
                <select value={slot} onChange={(e) => setSlot(e.target.value)}>
                  {week.slots.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                  <option value="">{p.noMeal}</option>
                </select>
              </label>
            )}
          </div>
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
      <div className="button-row">
        <button type="button" className="button" onClick={onClose}>{t.common.close}</button>
      </div>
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
    <Sheet title={`${p.prepTitle}: ${entry.title ?? ''}`} onClose={onClose}>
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
function WeekCostLine({ cost }: { cost: WeekCost }) {
  const c = useT().cost;
  const money = useMoney();
  const sum = money.format(cost.cents ?? 0);
  const over = cost.budget_cents !== null && (cost.cents ?? 0) > cost.budget_cents;
  return (
    <p className="week-cost subtle small no-print">
      {cost.budget_cents === null ? c.week(sum) : c.weekOf(sum, money.format(cost.budget_cents))}
      {over && <> · <span className="badge warn">{c.over}</span></>}
      {cost.counted < cost.of && ` · ${c.partly(cost.counted, cost.of)}`}
    </p>
  );
}
