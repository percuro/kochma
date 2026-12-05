import { useEffect, useRef, useState } from 'react';
import { useFormat } from '../hooks/useFormat';
import { useT } from '../i18n';
import { intlLocale } from '../lib/format';
import { addDays, dayOfMonth, weekdayLong, weekdayShort } from '../lib/plan';
import type { MealSlot } from '../lib/types';

/** A row of chips that scrolls sideways: the chosen one is brought into view. */
function useChosenInView(chosen: string) {
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const chip = row.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
    // Sideways only: the sheet itself stays where it is
    if (chip && row.current) row.current.scrollLeft = Math.max(0, chip.offsetLeft - row.current.offsetLeft - (row.current.clientWidth - chip.offsetWidth) / 2);
  }, [chosen]);
  return row;
}

/**
 * Which day: the days at hand as chips to tap ("today", "tomorrow", "Wed 9"), in one row that
 * scrolls. Any other date is behind the last chip; a date field on a phone opens a picker over
 * the whole sheet, which is too much for "tomorrow".
 */
export function DayPick({ day, onDay, days, today }: { day: string; onDay: (day: string) => void; days: string[]; today: string }) {
  const p = useT().plan;
  const format = useFormat();
  const locale = intlLocale(format.lang);
  const [other, setOther] = useState(!days.includes(day));
  const row = useChosenInView(other ? '' : day);
  const name = (iso: string) => (iso === today ? p.dayToday : iso === addDays(today, 1) ? p.dayTomorrow : `${weekdayShort(iso, locale)} ${dayOfMonth(iso)}.`);
  return (
    <div className="day-pick">
      <div className="chips scroll" role="group" aria-label={p.day} ref={row}>
        {days.map((iso) => (
          <button key={iso} type="button" className="chip" aria-pressed={!other && iso === day} title={`${weekdayLong(iso, locale)}, ${format.date(iso)}`}
            onClick={() => { setOther(false); onDay(iso); }}>
            {name(iso)}
          </button>
        ))}
        <button type="button" className="chip" aria-pressed={other} onClick={() => setOther(true)}>{p.otherDay}</button>
      </div>
      {other && (
        <label>{p.date}
          <input type="date" value={day} onChange={(event) => event.target.value && onDay(event.target.value)} required />
        </label>
      )}
    </div>
  );
}

/** Which meal of the day, or none: one row of chips. ``slot`` is the id as text, empty for none. */
export function MealPick({ slots, slot, onSlot }: { slots: MealSlot[]; slot: string; onSlot: (slot: string) => void }) {
  const p = useT().plan;
  const row = useChosenInView(slot);
  if (slots.length === 0) return null;
  return (
    <div className="chips scroll" role="group" aria-label={p.meal} ref={row}>
      {slots.map((item) => (
        <button key={item.id} type="button" className="chip" aria-pressed={slot === String(item.id)} onClick={() => onSlot(String(item.id))}>{item.name}</button>
      ))}
      <button type="button" className="chip" aria-pressed={slot === ''} onClick={() => onSlot('')}>{p.noMeal}</button>
    </div>
  );
}
