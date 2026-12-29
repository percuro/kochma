import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useFeedback } from '../components/feedback-context';
import { BasketIcon, CheckIcon, ChevronLeftIcon } from '../components/Icons';
import { queryState } from '../components/queryState';
import { useFormat } from '../hooks/useFormat';
import { groupKey, useGroupId, useParts } from '../hooks/useGroupData';
import { useT } from '../i18n';
import { apiFetch, errorText } from '../lib/api';
import { parseFraction, writeAmount } from '../lib/fraction';
import { intlLocale } from '../lib/format';
import { isAmount, stockText } from '../lib/pantry';
import { addDays, mondayOf, weekdayShort } from '../lib/plan';
import { newKey, unitName } from '../lib/recipes';
import type { PlanNeed, PlanShoppingPreview } from '../lib/types';

const DAY = /^\d{4}-\d{2}-\d{2}$/;

interface Row {
  take: boolean;
  amount: string;
}

/** Shopping for the plan: what the chosen days need, minus the pantry and what is on the list already. */
export function PlanShoppingPage() {
  const t = useT();
  const p = t.plan;
  const format = useFormat();
  const locale = intlLocale(format.lang);
  const gid = useGroupId();
  const parts = useParts();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { toast } = useFeedback();
  const [params, setParams] = useSearchParams();
  const today = new Date().toISOString().slice(0, 10);
  const start = DAY.test(params.get('start') ?? '') ? params.get('start')! : today;
  const end = DAY.test(params.get('end') ?? '') ? params.get('end')! : addDays(mondayOf(start), 6);
  // null: what the server counts by itself (everything not yet cooked and not yet shopped for)
  const [chosen, setChosen] = useState<number[] | null>(null);
  const [rows, setRows] = useState<Record<string, Row>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [key, setKey] = useState(newKey);

  const preview = useQuery({
    queryKey: [...groupKey(gid), 'plan-shopping', start, end, chosen],
    queryFn: () =>
      apiFetch<PlanShoppingPreview>(`/v1/groups/${gid}/plan/shopping/preview`, {
        method: 'POST',
        body: JSON.stringify({ start, end, entry_ids: chosen }),
      }),
  });
  const data = preview.data;
  const included = data?.entries.filter((entry) => entry.included).map((entry) => entry.id) ?? [];
  // Everything has been shopped for once; what was taken off the list again needs one more go
  const allShopped = !!data?.entries.length && included.length === 0 && data.entries.every((entry) => entry.shopped);
  const lineKey = (line: PlanNeed) => `${line.product.id}:${line.unit?.id ?? ''}`;
  const rowOf = (line: PlanNeed): Row => {
    const amount = parseFraction(line.to_buy);
    return rows[lineKey(line)] ?? { take: !line.covered, amount: amount && amount.n > 0 ? writeAmount(amount, locale) : '' };
  };
  const setRow = (line: PlanNeed, change: Partial<Row>) => setRows({ ...rows, [lineKey(line)]: { ...rowOf(line), ...change } });
  const taken = (data?.lines ?? []).filter((line) => rowOf(line).take);
  const valid = taken.every((line) => line.to_buy === null || isAmount(rowOf(line).amount));

  const setRange = (from: string, to: string) => {
    setParams({ start: from, end: to }, { replace: true });
    setChosen(null);
    setRows({});
  };
  const toggleEntry = (id: number) => {
    setChosen(included.includes(id) ? included.filter((entry) => entry !== id) : [...included, id]);
    setRows({});
  };
  const recipeOf = (line: PlanNeed): number | null => {
    const recipes = new Set(data?.entries.filter((entry) => line.entry_ids.includes(entry.id)).map((entry) => entry.recipe?.id ?? null));
    return recipes.size === 1 ? [...recipes][0] : null;
  };

  const submit = async () => {
    if (!data || !valid || busy) return;
    setBusy(true);
    setError('');
    const lines = taken.map((line) => ({
      product_id: line.product.id,
      ...(line.to_buy === null ? {} : { amount: rowOf(line).amount.trim(), unit_id: line.unit?.id ?? null }),
      recipe_id: recipeOf(line),
    }));
    try {
      const result = await apiFetch<{ added: number }>(`/v1/groups/${gid}/plan/shopping`, {
        method: 'POST',
        body: JSON.stringify({ lines, entry_ids: included }),
        headers: { 'Idempotency-Key': key },
      });
      toast(p.added(result.added));
      void queryClient.invalidateQueries({ queryKey: groupKey(gid) });
      navigate('../../shopping', { relative: 'path' });
    } catch (failure) {
      setError(errorText(failure));
      setKey(newKey());
      setBusy(false);
    }
  };

  return (
    <>
      <p className="m-0"><Link className="back" to=".." relative="path"><ChevronLeftIcon />{p.backToPlan}</Link></p>
      <h1>{p.shoppingTitle}</h1>
      <p className="subtle">{parts.pantry ? p.shoppingHint : p.shoppingHintPlain}</p>
      <div className="add-row">
        <label className="grow">{p.from}
          <input type="date" value={start} onChange={(e) => DAY.test(e.target.value) && setRange(e.target.value, end < e.target.value ? e.target.value : end)} />
        </label>
        <label className="grow">{p.to}
          <input type="date" value={end} min={start} onChange={(e) => DAY.test(e.target.value) && setRange(start, e.target.value)} />
        </label>
      </div>
      {queryState([preview], !!data) ?? (data!.entries.length === 0 ? <p className="empty">{p.noPlannedRecipes}</p> : (
        <>
          <section aria-labelledby="plan-cooking">
            <h2 id="plan-cooking" className="label">{p.cooking}</h2>
            <ul className="group">
              {data!.entries.map((entry) => (
                <li key={entry.id}>
                  <label className="row pick">
                    <input type="checkbox" checked={entry.included} onChange={() => toggleEntry(entry.id)} />
                    <span className="main">
                      <span className="title">{entry.title}</span>
                      <span className="meta">
                        {[`${weekdayShort(entry.day, locale)} ${format.date(entry.day)}`, entry.kind === 'product' ? stockText(parseFraction(entry.amount ?? null), entry.unit ?? null, locale, t.pantry.pieces) || null : entry.servings ? t.recipes.servingsCount(entry.servings) : null, entry.shopped ? p.shoppedBefore : null].filter(Boolean).join(' · ')}
                      </span>
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </section>
          <section aria-labelledby="plan-lines">
            <h2 id="plan-lines" className="label">{p.lines}</h2>
            {allShopped ? (
              <>
                <p>{p.allShopped}</p>
                <button type="button" className="button" onClick={() => setChosen(data!.entries.map((entry) => entry.id))}><BasketIcon />{p.shopAgain}</button>
              </>
            ) : data!.lines.length === 0 ? <p className="empty">{parts.pantry ? p.nothingToBuy : p.nothingToBuyPlain}</p> : (
              <ul className="group">
                {data!.lines.map((line) => {
                  const row = rowOf(line);
                  const show = (amount: string | null) => stockText(parseFraction(amount), line.unit, locale, t.pantry.pieces);
                  const meta = [
                    line.needed !== null ? p.needs(show(line.needed)) : null,
                    line.stock_known ? (line.in_stock && parseFraction(line.in_stock)!.n > 0 ? p.inStock(show(line.in_stock)) : null) : parts.pantry ? p.stockUnknown : null,
                    line.on_list ? p.onList(show(line.on_list)) : line.listed ? p.listed : null,
                    line.recipes.join(', '),
                  ].filter(Boolean).join(' · ');
                  return (
                    <li key={lineKey(line)} className="row wrap">
                      <label className="pick main-row">
                        <input type="checkbox" checked={row.take} onChange={(e) => setRow(line, { take: e.target.checked })} />
                        <span className="main">
                          <span className="title">{line.product.name}</span>
                          <span className="meta">{meta}</span>
                        </span>
                        {line.covered && <span className="stock-state enough"><CheckIcon />{p.covered}</span>}
                      </label>
                      {row.take && line.to_buy !== null && (
                        <span className="add-row mt-0">
                          <input className="count-input" value={row.amount} onChange={(e) => setRow(line, { amount: e.target.value })} inputMode="decimal"
                            aria-label={p.amountOf(line.product.name)} aria-invalid={!isAmount(row.amount)} />
                          <span>{line.unit ? unitName(line.unit, parseFraction(line.to_buy)) : t.pantry.pieces}</span>
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
          {error && <p className="error" role="alert">{error}</p>}
          {data!.lines.length > 0 && (
            <div className="button-row">
              <button type="button" className="button primary" disabled={!taken.length || !valid || busy} onClick={() => void submit()}>{p.addLines(taken.length)}</button>
            </div>
          )}
        </>
      ))}
    </>
  );
}
