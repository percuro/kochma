import { useQuery } from '@tanstack/react-query';
import { CheckIcon } from './Icons';
import { Gauge, StockState } from './Gauge';
import { groupKey, useGroupId } from '../hooks/useGroupData';
import { useT } from '../i18n';
import { apiFetch } from '../lib/api';
import { parseFraction } from '../lib/fraction';
import { stockText } from '../lib/pantry';
import { addDays, needsOf } from '../lib/plan';
import type { PlanNeed, PlanShoppingPreview, PlanWeek } from '../lib/types';

/** How many lines are shown: what is short comes first */
const SHOWN = 6;

/**
 * What the meals still to come in this week need, against the pantry. Counted by the server as for
 * shopping for the plan (PlanShoppingPage, the button at the head of the week); here every meal
 * counts, also one that has been shopped for, because the question is what is in the pantry. When
 * nothing is missing, that is one line. Without a connection, or when the pantry keeps count of
 * nothing the week needs, there is nothing to say.
 */
export function WeekPantry({ week, from, thisWeek, locale }: { week: PlanWeek; from: string; thisWeek: boolean; locale: string }) {
  const t = useT();
  const p = t.plan;
  const gid = useGroupId();
  const end = addDays(week.start, 6);
  const ids = week.entries
    .filter((entry) => entry.day >= from && !entry.done && (entry.kind === 'product' || (entry.kind === 'recipe' && entry.recipe)))
    .map((entry) => entry.id);
  const preview = useQuery({
    queryKey: [...groupKey(gid), 'plan-shopping', from, end, ids],
    queryFn: () =>
      apiFetch<PlanShoppingPreview>(`/v1/groups/${gid}/plan/shopping/preview`, {
        method: 'POST',
        body: JSON.stringify({ start: from, end, entry_ids: ids }),
      }),
    enabled: ids.length > 0 && from <= end && week.today <= end,
  });
  if (!preview.data) return null;
  const { known, there, unknown } = needsOf(preview.data);
  if (known.length === 0) return null;
  const amount = (line: PlanNeed, value: string | null) => stockText(parseFraction(value), line.unit, locale, t.pantry.pieces);
  const share = (line: PlanNeed): number => {
    const [have, need] = [parseFraction(line.in_stock), parseFraction(line.needed)];
    if (line.stock_state === 'enough') return 1;
    return have && need && need.n > 0 ? have.n / have.d / (need.n / need.d) : 0;
  };
  const title = thisWeek ? p.pantryForWeek : p.pantryForThatWeek;
  if (there === known.length) {
    return (
      <section className="week-pantry no-print" aria-label={title}>
        <p className="week-pantry-line"><CheckIcon /><span>{unknown > 0 ? p.pantryKnownThere(there, unknown) : p.pantryAllThere}</span></p>
      </section>
    );
  }
  return (
    <section className="week-pantry no-print" aria-labelledby="week-pantry">
      <h2 id="week-pantry" className="section">{title}</h2>
      <p className="sub">{p.pantryThere(there, known.length)}</p>
      <ul className="group needs">
        {known.slice(0, SHOWN).map((line) => {
          const have = parseFraction(line.in_stock);
          const meta = [
            line.needed === null ? null
              : line.stock_state === 'missing' || !have?.n ? p.needs(amount(line, line.needed)) : p.haveOf(amount(line, line.in_stock), amount(line, line.needed)),
            line.listed ? p.listed : null,
          ].filter(Boolean).join(' · ');
          return (
            <li key={`${line.product.id}:${line.unit?.id ?? ''}`} className="row">
              <span className="main">
                <span className="title">{line.product.name}</span>
                <Gauge level={share(line)} low={line.stock_state === 'short'} />
                {meta && <span className="meta">{meta}</span>}
              </span>
              <StockState state={line.stock_state ?? ''} />
            </li>
          );
        })}
      </ul>
      {(known.length > SHOWN || unknown > 0) && (
        <p className="subtle small">{[known.length > SHOWN && p.pantryMore(known.length - SHOWN), unknown > 0 && p.pantryUnknown(unknown)].filter(Boolean).join('. ')}</p>
      )}
    </section>
  );
}
