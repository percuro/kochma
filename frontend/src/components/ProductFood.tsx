import { useEffect, useState } from 'react';
import { useGroupMutation, useGroupQuery } from '../hooks/useGroupData';
import { useT } from '../i18n';
import { errorText } from '../lib/api';
import type { FoodHit, Product } from '../lib/types';

type Choice = { choice: 'food' | 'nothing' | 'none' | 'auto'; code?: string };

/** The text only after typing has paused. */
function useSettled(value: string, wait = 250): string {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setSettled(value), wait);
    return () => window.clearTimeout(timer);
  }, [value, wait]);
  return settled;
}

/**
 * Which food of the food composition table a product is, for the nutrition values of recipes. The app
 * takes it from the name where the name is a sure one; here the household looks one up or says that the
 * product counts as nothing. Each choice is saved at once.
 */
export function ProductFood({ product }: { product: Product }) {
  const n = useT().nutrition;
  const now = product.nutrition;
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(product.name);
  const word = useSettled(text.trim());
  const hits = useGroupQuery<FoodHit[]>(`/nutrition/foods?q=${encodeURIComponent(word)}`, open && word.length >= 2);
  const choose = useGroupMutation<Choice>('PUT', () => `/products/${product.id}/nutrition`, (value) => value);
  const pick = (value: Choice) => choose.mutate(value, { onSuccess: () => setOpen(false) });
  const current = now?.nothing ? n.nothing : now?.code ? n.per100(now.name ?? '', now.kcal ?? 0) : now?.set ? n.noValues : n.noFood;
  return (
    <fieldset className="field">
      <legend>
        {n.food} {now && !now.set && (now.code || now.nothing) && <span className="hint">({n.fromName})</span>}
      </legend>
      <p className="m-0">{current}</p>
      {!open ? (
        <div className="button-row mt-0">
          <button type="button" className="button small" onClick={() => setOpen(true)}>{n.change}</button>
        </div>
      ) : (
        <>
          <label className="field">
            <span>{n.search}</span>
            <input type="search" value={text} onChange={(event) => setText(event.target.value)} maxLength={60} />
          </label>
          {hits.data && (hits.data.length === 0 ? <p className="subtle small m-0" role="status">{n.noHits}</p> : (
            <ul className="list dense food-hits" aria-label={n.hits}>
              {hits.data.map((food) => (
                <li key={food.code}>
                  <button type="button" className="row" disabled={choose.isPending} aria-pressed={now?.set === true && now.code === food.code}
                    onClick={() => pick({ choice: 'food', code: food.code })}>
                    <span className="main"><span className="title">{food.name}</span></span>
                    <span className="meta">{n.kcal(Math.round(food.kcal))}</span>
                  </button>
                </li>
              ))}
            </ul>
          ))}
          <div className="button-row mt-0">
            <button type="button" className="button small" disabled={choose.isPending} onClick={() => pick({ choice: 'nothing' })}>{n.countNothing}</button>
            <button type="button" className="button small" disabled={choose.isPending} onClick={() => pick({ choice: 'none' })}>{n.noValues}</button>
            {now?.set && <button type="button" className="button small" disabled={choose.isPending} onClick={() => pick({ choice: 'auto' })}>{n.auto}</button>}
          </div>
        </>
      )}
      {choose.isError && <p className="error" role="alert">{errorText(choose.error)}</p>}
    </fieldset>
  );
}
