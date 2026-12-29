import { lazy, Suspense, useMemo, useState, type DragEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { loadChunk } from '../app/lazy';
import { useFeedback } from '../components/feedback-context';
import { BasketIcon, CheckIcon, ChevronLeftIcon, ChevronRightIcon, PlusIcon, PotIcon, WeekIcon } from '../components/Icons';
import { queryState } from '../components/queryState';
import { PrintButton } from '../components/PrintButton';
import { useFormat } from '../hooks/useFormat';
import { useParts } from '../hooks/useGroupData';
import { useOnline } from '../hooks/useOnline';
import { usePrinting } from '../hooks/usePrinting';
import { useMoney } from '../hooks/useMoney';
import { useLocations } from '../hooks/usePantry';
import { usePlanWeek, usePlanWrite } from '../hooks/usePlan';
import { useT } from '../i18n';
import { errorText } from '../lib/api';
import { parseFraction } from '../lib/fraction';
import { intlLocale } from '../lib/format';
import { daysUntil, stockText } from '../lib/pantry';
import {
  addDays, byDay, cookLink, dayOfMonth, daysBetween, lacking, mondayOf, nextFreeSlot, nextToday, proposalStart, slotName, weekDays, weekdayLong, weekdayShort, weekRange,
} from '../lib/plan';
import { totalMinutes } from '../lib/recipes';
import type { Adding } from '../components/PlanSheets';
import type { Expiring, MealSlot, PlanEntry, PlanWeek, TomorrowNote, WeekCost } from '../lib/types';

// Loaded when a week is to be suggested: it needs a connection anyway
const ProposeSheet = lazy(() => import('../components/ProposeSheet').then((module) => ({ default: module.ProposeSheet })));
// Loaded when something is planned or an entry opened: the week itself is read without them
const AddSheet = lazy(() => loadChunk(() => import('../components/PlanSheets')).then((module) => ({ default: module.AddSheet })));
// What the week needs against the pantry: below the week, and asked for on its own
const WeekPantry = lazy(() => loadChunk(() => import('../components/WeekPantry')).then((module) => ({ default: module.WeekPantry })));
const EntrySheet = lazy(() => loadChunk(() => import('../components/PlanSheets')).then((module) => ({ default: module.EntrySheet })));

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
  // Today stays on top whichever week is shown, so the arrows of the week keep their place
  const current = usePlanWeek().data;
  // What a sheet is about, and the week it belongs to: today's is this week
  const [adding, setAdding] = useState<(Adding & { today?: boolean }) | null>(null);
  const [acting, setActing] = useState<{ entry: PlanEntry; today?: boolean } | null>(null);
  const addingWeek = adding?.today ? current : data;
  const actingWeek = acting?.today ? current : data;
  const [proposing, setProposing] = useState(false);

  const goTo = (start: string | null) => setParams(start ? { week: start } : {}, { replace: true });
  // Something planned or moved into another week ("tomorrow" on a Sunday): that week is shown
  const show = (day: string) => {
    if (!data || mondayOf(day) === data.start) return;
    goTo(mondayOf(day) === mondayOf(data.today) ? null : mondayOf(day));
  };
  const today = current?.today;
  const state = queryState([week], !!data);

  return (
    <>
      <h1 className="sr-only">{p.title}</h1>
      {!online && data && <p className="notice info" role="status">{p.offline}</p>}
      {current && today && (
        <div className="today-row no-print">
          <TodayTile today={today} all={byDay(current.entries).get(today) ?? []} entry={nextToday(current.entries, today)} slots={current.slots}
            locale={locale} online={online}
            onAdd={() => setAdding({ day: today, slotId: nextFreeSlot(current.entries, current.slots, today), today: true })}
            onEntry={(entry) => setActing({ entry, today: true })} />
          {current.tomorrow?.length > 0 && <TomorrowCard notes={current.tomorrow} tomorrow={addDays(today, 1)} />}
        </div>
      )}
      {state ?? (
        <PlanWeekView data={data!} locale={locale} online={online} goTo={goTo}
          onAdd={(day, slotId) => setAdding({ day, slotId })} onEntry={(entry) => setActing({ entry })} onPropose={() => setProposing(true)} />
      )}
      {proposing && data && <Suspense fallback={null}><ProposeSheet week={data} onClose={() => setProposing(false)} /></Suspense>}
      {adding && addingWeek && <Suspense fallback={null}><AddSheet week={addingWeek} start={adding} show={show} onClose={() => setAdding(null)} /></Suspense>}
      {acting && actingWeek && <Suspense fallback={null}><EntrySheet week={actingWeek} entry={acting.entry} online={online} show={show} onClose={() => setActing(null)} /></Suspense>}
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
  const parts = useParts();
  const days = weekDays(data.start);
  const entries = byDay(data.entries);
  const thisWeek = mondayOf(data.today) === data.start;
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
      {/* Without a pantry there is no second column: the week takes the place */}
      <div className={parts.pantry ? 'cols' : undefined}>
        <div>
          <div className="week-head">
            <nav className="week-nav" aria-label={p.title}>
              <strong aria-live="polite">{weekRange(data.start, locale)}</strong>
              <button type="button" className="icon-button" onClick={() => goTo(addDays(data.start, -7))} aria-label={p.previousWeek}><ChevronLeftIcon /></button>
              <button type="button" className="icon-button" onClick={() => goTo(addDays(data.start, 7))} aria-label={p.nextWeek}><ChevronRightIcon /></button>
            </nav>
            {!thisWeek && <button type="button" className="button small" onClick={() => goTo(null)}>{p.thisWeek}</button>}
            {/* A week that is over has nothing left to suggest */}
            {proposalStart(data) && <button type="button" className="button small" disabled={!online} onClick={onPropose}><WeekIcon />{p.propose}</button>}
            <Link className="button small" to={`shopping?start=${shopFrom}&end=${addDays(data.start, 6)}`}><BasketIcon />{p.shop}</Link>
          </div>
          <ul className="group plan-week" aria-label={weekRange(data.start, locale)}>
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
                <li key={entry.id} className={index === 0 ? rowClass : `${rowClass} same-day`} {...drag.zone(day)}>
                  {index === 0 ? label : <span className="day" aria-hidden="true" />}
                  <EntryRow entry={entry} slots={data.slots} locale={locale} onOpen={() => onEntry(entry)} drag={drag.source(entry)} />
                  {index === own.length - 1 && dropHere(day)}
                  {index === own.length - 1 && plus}
                </li>
              ));
            })}
          </ul>
          {parts.costs && data.cost?.cents != null && <WeekCostLine cost={data.cost} />}
        </div>
        {parts.pantry && (
          <div>
            <Suspense fallback={null}><WeekPantry week={data} from={shopFrom} thisWeek={thisWeek} locale={locale} /></Suspense>
            <SoonColumn data={data} locale={locale} />
          </div>
        )}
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

function TodayTile({ today, entry, all, slots, locale, online, onAdd, onEntry }: {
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
  const name = p.todayIs(weekdayLong(today, locale));
  const minutes = entry?.recipe ? totalMinutes(entry.recipe) : null;
  const missing = entry ? lacking(entry) : null;
  const product = entry?.kind === 'product';
  const meta = entry ? [
    slotName(entry, slots),
    product ? amountText(entry, locale, t.pantry.pieces) || null : null,
    !product && entry.servings ? t.recipes.servingsCount(entry.servings) : null,
    minutes !== null ? t.recipes.minutes(minutes) : null,
    entry.prep && prepDays(entry, locale) ? p.prepFor(prepDays(entry, locale)) : null,
  ].filter(Boolean).join(' · ') : '';
  const others = all.filter((item) => item !== entry);
  return (
    <section className="card feature tile full today" aria-label={name}>
      <h2 className="tile-head"><PotIcon />{name}</h2>
      {entry && <Steam />}
      {entry ? (
        <button type="button" className="next" onClick={() => onEntry(entry)}>
          <span className="txt">{entry.title}</span>
          {meta && <span className="sub">{meta}</span>}
          {missing !== null && <span className="sub late">{product ? t.recipes.cover[entry.stock_state ?? 'missing'] : p.lackingLong(missing)}</span>}
        </button>
      ) : (
        <p className="txt">{all.length === 0 ? p.nothingToday : all.some((item) => item.done) ? p.allEaten : p.nothingToCook}</p>
      )}
      {others.length > 0 && (
        <ul className="today-meals">
          {others.map((item) => (
            <li key={item.id}>
              <button type="button" className={item.done ? 'done' : undefined} onClick={() => onEntry(item)}>
                <span className="title">{item.title}</span>
                <span className="slot">{slotName(item, slots)}</span>
                {item.done && <span className="badge ok"><CheckIcon />{p.eaten}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="button-row">
        {entry?.kind === 'recipe' && entry.recipe ? (
          <>
            <Link className="button primary" to={cookLink(entry)}><PotIcon />{p.cook}</Link>
            <Link className="button" to={`../recipes/${entry.recipe.id}`}>{p.recipe}</Link>
          </>
        ) : entry ? (
          <button type="button" className="button primary" onClick={() => onEntry(entry)}>{p.markEaten}</button>
        ) : null}
        {all.length === 0
          ? <button type="button" className="button primary" disabled={!online} onClick={onAdd}><PlusIcon />{p.addTitle}</button>
          : <button type="button" className="icon-button" disabled={!online} onClick={onAdd} aria-label={p.planDay(`${weekdayLong(today, locale)}, ${dayOfMonth(today)}.`)} title={p.addTitle}><PlusIcon /></button>}
      </div>
    </section>
  );
}

/** Steam over the meal that comes next: the instrument of the tile, nothing to read. */
function Steam() {
  return (
    <svg className="steam" viewBox="0 0 92 100" aria-hidden="true">
      <linearGradient id="steam" x1="0" y1="1" x2="0" y2="0"><stop className="a" /><stop offset=".55" className="b" /><stop offset="1" className="b" stopOpacity="0" /></linearGradient>
      {Array.from({ length: 7 }, (_, i) => (
        <path key={i} style={{ animationDelay: `${i * 90}ms`, opacity: 1 - Math.abs(i - 3) * 0.24 }} d={`M${28 + i * 6} 98C${4 + i * 9} 74 ${70 - i * 3} 58 ${34 + i * 6} 34S${50 + i * 4} 12 ${44 + i * 5} 0`} />
      ))}
    </svg>
  );
}

/** What to do today for tomorrow's recipes: thaw, the recipe's own note, what is missing. */
function TomorrowCard({ notes, tomorrow }: { notes: TomorrowNote[]; tomorrow: string }) {
  const p = useT().plan;
  const missing = notes.some((note) => note.missing.length > 0);
  return (
    <section className="card" aria-labelledby="for-tomorrow">
      <h2 id="for-tomorrow" className="section mt-0">{p.forTomorrow}</h2>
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
      <h2 id="use-soon" className="section">{p.useSoon}</h2>
      {data.expiring.length === 0 ? <p className="subtle small">{p.nothingSoon}</p> : (
        <ul className="group">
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
