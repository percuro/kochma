import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useFeedback } from '../components/feedback-context';
import { ChevronLeftIcon, ChevronRightIcon, ClockIcon } from '../components/Icons';
import { queryState } from '../components/queryState';
import { useFormat } from '../hooks/useFormat';
import { groupKey, useGroupId } from '../hooks/useGroupData';
import { useRecipe } from '../hooks/useKitchen';
import { useT } from '../i18n';
import { apiFetch, isNetworkError } from '../lib/api';
import { intlLocale } from '../lib/format';
import { amountText, clock, findDurations, sections, type Duration } from '../lib/recipes';
import type { Recipe } from '../lib/types';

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
  const gid = useGroupId();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { toast } = useFeedback();
  const format = useFormat();
  const locale = intlLocale(format.lang);
  const [params] = useSearchParams();
  const wanted = Number(params.get('servings'));
  const servings = Number.isInteger(wanted) && wanted > 0 && wanted <= 999 ? wanted : recipe.servings;
  const [index, setIndex] = useState(0);
  const [used, setUsed] = useState<Set<number>>(() => new Set());
  const { timers, now, start, remove } = useTimers();
  const heading = useRef<HTMLParagraphElement>(null);
  useWakeLock();

  const steps = recipe.steps;
  const last = index >= steps.length - 1;
  const step = steps[index] ?? '';
  const go = (next: number) => {
    setIndex(next);
    // The new step is read out, and the next Tab starts at it
    requestAnimationFrame(() => heading.current?.focus());
  };

  const finish = useMutation({
    // Without a connection the meal is cooked all the same: leaving must not depend on the server
    mutationFn: () => apiFetch(`/v1/groups/${gid}/recipes/${recipe.id}/cooked`, { method: 'POST', body: JSON.stringify({ servings }) }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: groupKey(gid) });
      toast(c.enjoy);
    },
    onError: (error) => toast(isNetworkError(error) ? c.notNoted : c.enjoy),
    onSettled: () => navigate('..', { relative: 'path' }),
  });

  const toggle = (itemId: number) =>
    setUsed((current) => {
      const next = new Set(current);
      if (!next.delete(itemId)) next.add(itemId);
      return next;
    });

  return (
    <div className="cook">
      <p className="m-0"><Link className="back" to=".." relative="path"><ChevronLeftIcon />{c.leave}</Link></p>
      <h1 className="m-0">{recipe.title}</h1>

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

      <div className="pager">
        <button type="button" className="button" onClick={() => go(index - 1)} disabled={index === 0}>
          <ChevronLeftIcon />{c.previous}
        </button>
        {last ? (
          <button type="button" className="button primary" onClick={() => finish.mutate()} disabled={finish.isPending}>{c.done}</button>
        ) : (
          <button type="button" className="button primary" onClick={() => go(index + 1)}>{c.next}<ChevronRightIcon /></button>
        )}
      </div>

      {recipe.ingredients.length > 0 && (
        <details className="card" open={steps.length === 0}>
          <summary><h2 className="inline">{c.ingredients(servings)}</h2></summary>
          {sections(recipe.ingredients).map((section, number) => (
            <div key={number}>
              {section.title && <h3 className="label">{section.title}</h3>}
              <ul className="list ingredients">
                {section.items.map((item) => (
                  <li key={item.id}>
                    <label className="row tick">
                      <input type="checkbox" checked={used.has(item.id)} onChange={() => toggle(item.id)} />
                      <span className="amount">{amountText(item, locale, servings, recipe.servings)}</span>
                      <span className="main">
                        <span className="title">{item.product.name}</span>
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
    </div>
  );
}
