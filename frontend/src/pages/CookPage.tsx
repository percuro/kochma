import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useFeedback } from '../components/feedback-context';
import { ChevronLeftIcon, ChevronRightIcon, ClockIcon, MinusIcon, PlusIcon } from '../components/Icons';
import { StockState } from '../components/Gauge';
import { Tick } from '../components/Tick';
import { StarRating } from '../components/StarRating';
import { queryState } from '../components/queryState';
import { useFormat } from '../hooks/useFormat';
import { useRecipe } from '../hooks/useKitchen';
import { useBook } from '../hooks/usePantry';
import { useT } from '../i18n';
import { intlLocale } from '../lib/format';
import { amountText, clock, findDurations, ingredientName, sections, stepIngredients, type Duration } from '../lib/recipes';
import { parseFraction, scale, writeAmount } from '../lib/fraction';
import { coverage, daysUntil, isAmount } from '../lib/pantry';
import type { UsedLine } from '../lib/pantry-outbox';
import type { Ingredient, Recipe } from '../lib/types';

/** Keeps the screen on while cooking; the browser takes the lock back whenever the page is hidden. */
function useWakeLock() {
  useEffect(() => {
    const wakeLock = (navigator as Navigator & { wakeLock?: { request(type: 'screen'): Promise<{ release(): Promise<void> }> } }).wakeLock;
    if (!wakeLock) return;
    let lock: { release(): Promise<void> } | null = null;
    let active = true;
    const acquire = async () => {
      try {
        const next = await wakeLock.request('screen');
        if (active) lock = next;
        else void next.release();
      } catch {
        // Battery saver or no permission: the screen simply follows the device's setting
      }
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') void acquire();
    };
    void acquire();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      active = false;
      document.removeEventListener('visibilitychange', onVisible);
      void lock?.release().catch(() => undefined);
    };
  }, []);
}

interface Timer {
  id: number;
  label: string;
  /** Date.now() at which it is done */
  endsAt: number;
  done: boolean;
}

/** Three short tones; silent if the browser gives no audio (the timer still shows on screen). */
function beep() {
  try {
    const Audio = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Audio) return;
    const context = new Audio();
    for (const start of [0, 0.3, 0.6]) {
      const tone = context.createOscillator();
      const volume = context.createGain();
      tone.frequency.value = 880;
      volume.gain.setValueAtTime(0.2, context.currentTime + start);
      volume.gain.exponentialRampToValueAtTime(0.001, context.currentTime + start + 0.25);
      tone.connect(volume).connect(context.destination);
      tone.start(context.currentTime + start);
      tone.stop(context.currentTime + start + 0.25);
    }
    setTimeout(() => void context.close(), 1500);
  } catch {
    // no sound
  }
  navigator.vibrate?.([200, 100, 200]);
}

function useTimers() {
  const [timers, setTimers] = useState<Timer[]>([]);
  const [now, setNow] = useState(() => Date.now());
  const nextId = useRef(1);
  const running = timers.some((timer) => !timer.done);
  useEffect(() => {
    if (!running) return;
    const tick = setInterval(() => {
      const time = Date.now();
      setNow(time);
      setTimers((current) => {
        if (!current.some((timer) => !timer.done && timer.endsAt <= time)) return current;
        beep();
        return current.map((timer) => (timer.endsAt <= time ? { ...timer, done: true } : timer));
      });
    }, 500);
    return () => clearInterval(tick);
  }, [running]);
  return {
    timers,
    now,
    start: (duration: Duration) => {
      const time = Date.now();
      setNow(time);
      setTimers((current) => [...current, { id: nextId.current++, label: duration.label, endsAt: time + duration.seconds * 1000, done: false }]);
    },
    remove: (id: number) => setTimers((current) => current.filter((timer) => timer.id !== id)),
  };
}

export function CookPage() {
  const id = Number(useParams().recipeId);
  const recipe = useRecipe(id);
  return queryState([recipe], !!recipe.data) ?? <Cooking recipe={recipe.data!} />;
}

function Cooking({ recipe }: { recipe: Recipe }) {
  const t = useT();
  const c = t.cook;
  const navigate = useNavigate();
  const { toast } = useFeedback();
  const format = useFormat();
  const locale = intlLocale(format.lang);
  const [params] = useSearchParams();
  const wanted = Number(params.get('servings'));
  const servings = Number.isInteger(wanted) && wanted > 0 && wanted <= 999 ? wanted : recipe.servings;
  // Cooked for an entry of the meal plan: that entry is done
  const planned = Number(params.get('plan'));
  const planEntry = Number.isInteger(planned) && planned > 0 ? planned : null;
  // Cooked ahead for later meals: the plan says how many portions to keep, and how many of them to freeze
  const portions = (name: string) => {
    const value = Number(params.get(name));
    return Number.isInteger(value) && value > 0 && value <= 99 ? value : 0;
  };
  const [leftovers, setLeftovers] = useState(() => portions('left'));
  const [freeze, setFreeze] = useState(() => Math.min(portions('freeze'), portions('left')));
  const [index, setIndex] = useState(0);
  const [used, setUsed] = useState<Set<number>>(() => new Set());
  const [confirming, setConfirming] = useState(false);
  // What finishing asks appears under the buttons: brought into view
  const finishing = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (confirming) finishing.current?.scrollIntoView({ block: 'start', behavior: 'instant' });
  }, [confirming]);
  const [stars, setStars] = useState<number | null>(null);
  const [note, setNote] = useState('');
  const book = useBook();
  const { timers, now, start, remove } = useTimers();
  const heading = useRef<HTMLParagraphElement>(null);
  useWakeLock();

  const steps = recipe.steps;
  const last = index >= steps.length - 1;
  const step = steps[index] ?? '';
  // What this step uses, so the list below need not be opened
  const named = useMemo(() => stepIngredients(step, recipe.ingredients), [step, recipe.ingredients]);
  const go = (next: number) => {
    setIndex(next);
    // The new step is read out, and the next Tab starts at it
    requestAnimationFrame(() => heading.current?.focus());
  };

  // Arrow keys move between the steps (a keyboard on the counter, a page turner), except while
  // typing in a field or with a dialog open
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.defaultPrevented) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, [contenteditable], dialog')) return;
      if (event.key === 'ArrowRight' && index < steps.length - 1) {
        event.preventDefault();
        go(index + 1);
      } else if (event.key === 'ArrowLeft' && index > 0) {
        event.preventDefault();
        go(index - 1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // Noting that it was cooked (and what it took from the pantry) waits on the device without a connection
  const finish = (used: UsedLine[]) => {
    book({
      kind: 'cooked',
      recipe_id: recipe.id,
      servings,
      used,
      leftovers: leftovers > 0 ? { servings: leftovers, ...(freeze > 0 ? { freeze: Math.min(freeze, leftovers) } : {}) } : null,
      plan_entry_id: planEntry,
      ...(note.trim() ? { note: note.trim() } : {}),
    });
    if (stars !== null) book({ kind: 'rate', recipe_id: recipe.id, stars });
    toast(c.enjoy);
    navigate(planEntry ? '../../../plan' : '..', { relative: 'path' });
  };
  const kept = recipe.ingredients.filter((item) => item.stock);
  const lastNote = recipe.cook_notes?.[0] ?? null;
  const noteField = (
    <label>{c.note}
      <input value={note} onChange={(event) => setNote(event.target.value)} maxLength={300} placeholder={c.notePlaceholder} />
    </label>
  );

  const toggle = (itemId: number) =>
    setUsed((current) => {
      const next = new Set(current);
      if (!next.delete(itemId)) next.add(itemId);
      return next;
    });

  return (
    <div className="cook">
      {/* The app's bars are away while cooking (AppLayout): this is the way out */}
      <header className="cook-head">
        <h1 className="m-0">{recipe.title}</h1>
        <Link className="button small" to=".." relative="path" aria-label={c.leave}>{c.leaveShort}</Link>
      </header>
      {/* What the cook wrote down last time is read before starting */}
      {lastNote && <p className="notice info cook-note">{c.lastNote(format.shortDate(lastNote.cooked_on, daysUntil(lastNote.cooked_on)), lastNote.note)}</p>}

      {timers.length > 0 && (
        <ul className="timers" aria-label={c.timers}>
          {timers.map((timer) => (
            <li key={timer.id} className={timer.done ? 'timer done' : 'timer'}>
              <ClockIcon />
              <span className="main">{timer.label}</span>
              <strong role={timer.done ? 'alert' : 'timer'}>{timer.done ? c.timerDone : clock((timer.endsAt - now) / 1000)}</strong>
              <button type="button" className="button small" onClick={() => remove(timer.id)}>{timer.done ? c.dismiss : c.stop}</button>
            </li>
          ))}
        </ul>
      )}

      {steps.length > 0 ? (
        <section className="card" aria-label={c.step}>
          <p className="progress" ref={heading} tabIndex={-1}>{c.stepOf(index + 1, steps.length)}</p>
          <p className="step pre-line">{step}</p>
          {named.length > 0 && (
            <ul className="step-ingredients" aria-label={c.forStep}>
              {named.map((item) => (
                <li key={item.id}>
                  {amountText(item, locale, servings, recipe.servings) && <b>{amountText(item, locale, servings, recipe.servings)}</b>}{' '}
                  {ingredientName(item, servings, recipe.servings)}
                </li>
              ))}
            </ul>
          )}
          {findDurations(step).length > 0 && (
            <div className="chips">
              {findDurations(step).map((duration) => (
                <button key={duration.seconds} type="button" className="chip" onClick={() => start(duration)}>
                  <ClockIcon /> {c.startTimer(duration.label)}
                </button>
              ))}
            </div>
          )}
        </section>
      ) : <p className="subtle">{t.recipes.noSteps}</p>}

      {recipe.ingredients.length > 0 && (
        <details className="card" open={steps.length === 0}>
          <summary><h2 className="inline">{c.ingredients(servings)}</h2></summary>
          {sections(recipe.ingredients).map((section, number) => (
            <div key={number}>
              {section.title && <h3 className="label">{section.title}</h3>}
              <ul className="list ingredients">
                {section.items.map((item) => (
                  <li key={item.id}>
                    <label className={used.has(item.id) ? 'row check-row done' : 'row check-row'}>
                      <Tick checked={used.has(item.id)} onChange={() => toggle(item.id)} />
                      <span className="amount">{amountText(item, locale, servings, recipe.servings)}</span>
                      <span className="main">
                        <span className="title">{ingredientName(item, servings, recipe.servings)}</span>
                        {item.note && <span className="meta">, {item.note}</span>}
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </details>
      )}

      {/* In reach of a thumb at the bottom of the screen, whatever the length of the step */}
      <div className={confirming ? 'pager' : 'pager stuck'}>
        <button type="button" className="button" onClick={() => go(index - 1)} disabled={index === 0}>
          <ChevronLeftIcon />{c.previous}
        </button>
        {last ? (
          <button type="button" className="button primary" onClick={() => setConfirming(true)} aria-expanded={confirming}>{c.done}</button>
        ) : (
          <button type="button" className="button primary" onClick={() => go(index + 1)}>{c.next}<ChevronRightIcon /></button>
        )}
      </div>

      {confirming && (
        <div ref={finishing} className="finishing">
          {kept.length ? (
        <FromPantry recipe={recipe} servings={servings} locale={locale} onFinish={finish}>
          <Leftovers value={leftovers} onChange={setLeftovers} freeze={freeze} onFreeze={setFreeze} />
          <StarRating value={stars} onChange={setStars} label={c.howWasIt} />
          {noteField}
        </FromPantry>
      ) : (
        <section className="card" aria-labelledby="finish">
          <h2 id="finish" className="mt-0">{c.done}</h2>
          <Leftovers value={leftovers} onChange={setLeftovers} freeze={freeze} onFreeze={setFreeze} />
          <StarRating value={stars} onChange={setStars} label={c.howWasIt} />
          {noteField}
          <div className="button-row">
            <button type="button" className="button primary" onClick={() => finish([])}>{c.finish}</button>
          </div>
        </section>
      )}
        </div>
      )}
    </div>
  );
}

interface Taken {
  take: boolean;
  amount: string;
}

/** What cooking took from the pantry: ticked lines are booked out, with the amount as changed. */
/** How many portions are left over: they go into the pantry as the recipe's leftovers. */
function Leftovers({ value, onChange, freeze, onFreeze }: {
  value: number;
  onChange: (value: number) => void;
  /** Of these, how many go into the freezer */
  freeze: number;
  onFreeze: (value: number) => void;
}) {
  const t = useT();
  const c = t.cook;
  const change = (next: number) => {
    onChange(next);
    if (freeze > next) onFreeze(next);
  };
  return (
    <div className="leftovers">
      <div className="portions">
        <span>{c.leftovers}</span>
        <span className="spacer" />
        <span className="stepper" role="group" aria-label={c.leftovers}>
          <button type="button" className="button small" onClick={() => change(Math.max(0, value - 1))} disabled={value <= 0} aria-label={c.fewerLeft}><MinusIcon /></button>
          <output aria-live="polite">{t.recipes.servingsCount(value)}</output>
          <button type="button" className="button small" onClick={() => change(Math.min(99, value + 1))} aria-label={c.moreLeft}><PlusIcon /></button>
        </span>
      </div>
      {value > 0 && (
        <div className="portions">
          <span>{c.freeze}</span>
          <span className="spacer" />
          <span className="stepper" role="group" aria-label={c.freeze}>
            <button type="button" className="button small" onClick={() => onFreeze(Math.max(0, freeze - 1))} disabled={freeze <= 0} aria-label={c.fewerFrozen}><MinusIcon /></button>
            <output aria-live="polite">{t.recipes.servingsCount(freeze)}</output>
            <button type="button" className="button small" onClick={() => onFreeze(Math.min(value, freeze + 1))} disabled={freeze >= value} aria-label={c.moreFrozen}><PlusIcon /></button>
          </span>
        </div>
      )}
      <p className="subtle small m-0">{c.leftoversHint}</p>
    </div>
  );
}

function FromPantry({ recipe, servings, locale, onFinish, children }: { recipe: Recipe; servings: number; locale: string; onFinish: (used: UsedLine[]) => void; children?: ReactNode }) {
  const t = useT();
  const c = t.cook;
  const kept = recipe.ingredients.filter((item) => item.stock);
  const start = (item: Ingredient): Taken => {
    const amount = parseFraction(item.amount);
    const scaled = amount ? writeAmount(scale(amount, servings, recipe.servings), locale) : '';
    // Something only kept as there or not is still there unless it is said to be used up
    if (item.stock?.presence_only) return { take: false, amount: '' };
    return { take: !!item.stock?.present && !!scaled, amount: scaled };
  };
  const [rows, setRows] = useState<Record<number, Taken>>(() => Object.fromEntries(kept.map((item) => [item.id, start(item)])));
  const set = (id: number, change: Partial<Taken>) => setRows({ ...rows, [id]: { ...rows[id], ...change } });
  const valid = kept.every((item) => !rows[item.id].take || item.stock?.presence_only || isAmount(rows[item.id].amount));
  const submit = () => {
    const used: UsedLine[] = kept
      .filter((item) => rows[item.id].take)
      .map((item) =>
        item.stock?.presence_only
          ? { product_id: item.product.id }
          : { product_id: item.product.id, amount: rows[item.id].amount.trim(), ...(item.unit ? { unit_id: item.unit.id } : { pieces: true }) },
      );
    onFinish(used);
  };
  return (
    <section className="card" aria-labelledby="from-pantry">
      <h2 id="from-pantry" className="mt-0">{c.fromPantry}</h2>
      <p className="subtle small">{c.fromPantryHint}</p>
      <ul className="list ingredients">
        {kept.map((item) => {
          const row = rows[item.id];
          const state = coverage(item, servings, recipe.servings);
          return (
            <li key={item.id} className="row wrap">
              <label className="pick main-row">
                <input type="checkbox" checked={row.take} onChange={(e) => set(item.id, { take: e.target.checked })} />
                <span className="main"><span className="title">{item.stock?.presence_only ? c.usedUp(item.product.name) : item.product.name}</span></span>
                {state && !item.stock?.presence_only && <StockState state={state} />}
              </label>
              {!item.stock?.presence_only && row.take && (
                <span className="add-row mt-0">
                  <input className="count-input" value={row.amount} onChange={(e) => set(item.id, { amount: e.target.value })} inputMode="decimal"
                    aria-label={c.amountOf(item.product.name)} aria-invalid={!isAmount(row.amount)} />
                  <span>{item.unit?.name ?? ''}</span>
                </span>
              )}
            </li>
          );
        })}
      </ul>
      {children}
      <div className="button-row">
        <button type="button" className="button primary" disabled={!valid} onClick={submit}>{c.bookAndDone}</button>
        <button type="button" className="button" onClick={() => onFinish([])}>{c.doneWithout}</button>
      </div>
    </section>
  );
}
