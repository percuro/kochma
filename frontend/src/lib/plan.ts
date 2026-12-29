import type { Messages } from '../i18n/de';
import type { MealSlot, PlanEntry, PlanNeed, PlanShoppingPreview, PlanWeek, ProposalReason } from './types';

const DAY_MS = 86_400_000;

const toTime = (iso: string) => Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);
const toIso = (time: number) => new Date(time).toISOString().slice(0, 10);

/** A calendar day ``days`` later (or earlier): "2026-11-30" + 1 = "2026-12-01". */
export function addDays(iso: string, days: number): string {
  return toIso(toTime(iso) + days * DAY_MS);
}

/** The Monday of the week a day is in. */
export function mondayOf(iso: string): string {
  const weekday = (new Date(toTime(iso)).getUTCDay() + 6) % 7;
  return addDays(iso, -weekday);
}

/** The seven days from a Monday. */
export function weekDays(start: string): string[] {
  return Array.from({ length: 7 }, (_, index) => addDays(start, index));
}

/** "Di" / "Tue": the short name of the weekday, without a full stop. */
export function weekdayShort(iso: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' }).format(toTime(iso)).replace(/\.$/, '');
}

export function weekdayLong(iso: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: 'UTC' }).format(toTime(iso));
}

export function dayOfMonth(iso: string): number {
  return new Date(toTime(iso)).getUTCDate();
}

/** "23. Nov. – 29. Nov." / "Nov 23 – Nov 29" */
export function weekRange(start: string, locale: string): string {
  const format = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', timeZone: 'UTC' });
  return `${format.format(toTime(start))} – ${format.format(toTime(addDays(start, 6)))}`;
}

/** The entries of each day, in the order of the meals (the server sends them so). */
export function byDay(entries: PlanEntry[]): Map<string, PlanEntry[]> {
  const days = new Map<string, PlanEntry[]>();
  for (const entry of entries) days.set(entry.day, [...(days.get(entry.day) ?? []), entry]);
  return days;
}

/** What today's card shows: the first meal of today that is not eaten yet. */
export function nextToday(entries: PlanEntry[], today: string): PlanEntry | null {
  return entries.find((entry) => entry.day === today && !entry.done && entry.kind !== 'note') ?? null;
}

/** The meal's name, when the household has more than one. */
export function slotName(entry: PlanEntry, slots: MealSlot[]): string | null {
  if (slots.length < 2) return null;
  return slots.find((slot) => slot.id === entry.slot_id)?.name ?? null;
}

/** How many ingredients the pantry lacks for the entry (something from the pantry: 1 when it is
 * missing or not enough); null when it cannot tell or nothing to say. */
export function lacking(entry: Pick<PlanEntry, 'cover'> & Partial<Pick<PlanEntry, 'stock_state'>>): number | null {
  if (entry.stock_state === 'missing' || entry.stock_state === 'short') return 1;
  if (!entry.cover) return null;
  const count = entry.cover.missing + entry.cover.short;
  return count > 0 ? count : null;
}

/**
 * The meal "+" plans for on a day: of those that have nothing yet, the one the household plans most
 * often in this week, else its dinner. A household that only plans its evenings is not asked about
 * breakfast. Null without meals.
 */
export function nextFreeSlot(entries: PlanEntry[], slots: MealSlot[], day: string): number | null {
  const taken = new Set(entries.filter((entry) => entry.day === day).map((entry) => entry.slot_id));
  const free = slots.filter((slot) => !taken.has(slot.id));
  const usual = startingMeals(slots);
  // How often it is planned, then the usual main meal, then any main meal
  const weight = (slot: MealSlot) =>
    entries.filter((entry) => entry.slot_id === slot.id).length * 4 + (usual.includes(slot.id) ? 2 : 0) + (slot.kind === 'main' ? 1 : 0);
  const [best] = [...(free.length ? free : slots)].sort((a, b) => weight(b) - weight(a));
  return best?.id ?? null;
}

/** Days between two calendar days: ``to`` minus ``from``. */
export function daysBetween(from: string, to: string): number {
  return Math.round((toTime(to) - toTime(from)) / DAY_MS);
}

/** The first day a proposal fills: today in this week, the Monday of a later one; null when the week is over. */
export function proposalStart(week: Pick<PlanWeek, 'start' | 'today'>): string | null {
  if (addDays(week.start, 6) < week.today) return null;
  return week.start < week.today ? week.today : week.start;
}

/** The meals a proposal fills to start with: the last main meal of the day (dinner), else the last meal. */
export function startingMeals(slots: MealSlot[]): number[] {
  const main = slots.filter((slot) => slot.kind === 'main');
  const meal = main[main.length - 1] ?? slots[slots.length - 1];
  return meal ? [meal.id] : [];
}

/** How many reasons a proposed recipe shows. */
const REASONS_SHOWN = 3;

/** Why a recipe is proposed, in words: "uses up spinach", "last cooked 5 weeks ago", "suits everyone". */
export function reasonTexts(reasons: ProposalReason[], p: Messages['plan'], locale: string, cheap?: (cents: number) => string): string[] {
  const texts = reasons.map((reason) => {
    switch (reason.code) {
      case 'wished': return p.reasonWished;
      case 'uses_soon': return p.usesSoon((reason.names ?? []).join(', '));
      case 'all_there': return p.allThere;
      case 'liked': return p.reasonLiked((reason.rating ?? 0).toLocaleString(locale, { maximumFractionDigits: 1 }));
      case 'long_ago': return p.reasonLongAgo(reason.days ?? 0);
      case 'never': return p.reasonNever;
      case 'quick': return p.reasonQuick(reason.minutes ?? 0);
      case 'suits_all': return p.reasonSuitsAll;
      case 'cheap': return cheap ? cheap(reason.cents ?? 0) : '';
      default: return '';
    }
  });
  return texts.filter(Boolean).slice(0, REASONS_SHOWN);
}

/** Into cooking mode for a planned recipe; cooked ahead, with the portions to keep and to freeze. */
export function cookLink(entry: PlanEntry): string {
  const recipe = entry.recipe!;
  const ahead = entry.prep ? `&left=${entry.prep.leftovers}&freeze=${entry.prep.to_freezer}` : '';
  return `../recipes/${recipe.id}/cook?servings=${entry.servings ?? recipe.servings}&plan=${entry.id}${ahead}`;
}

const STATE_ORDER = ['missing', 'short', 'enough'];

/**
 * What the pantry has towards the needs of a week (from the server's list for shopping): the lines it
 * keeps count of, what is missing first, then what is not enough; how many are there, how many it
 * cannot tell about, and whether something of a meal not shopped for yet is still to buy.
 */
export function needsOf(preview: PlanShoppingPreview): { known: PlanNeed[]; there: number; unknown: number } {
  const rank = (line: PlanNeed) => STATE_ORDER.indexOf(line.stock_state ?? '');
  const known = preview.lines.filter((line) => rank(line) >= 0).sort((a, b) => rank(a) - rank(b));
  return {
    known,
    there: known.filter((line) => line.stock_state === 'enough').length,
    unknown: preview.lines.length - known.length,
  };
}
