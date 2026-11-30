import { useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useFeedback } from '../components/feedback-context';
import { ChevronLeftIcon } from '../components/Icons';
import { PantryNotices } from '../components/PantryNotices';
import { queryState } from '../components/queryState';
import { useFormat } from '../hooks/useFormat';
import { usePantry } from '../hooks/usePantry';
import { useT } from '../i18n';
import { add, compare, parseFraction, writeAmount, ZERO, type Fraction } from '../lib/fraction';
import { intlLocale } from '../lib/format';
import { isAmount } from '../lib/pantry';
import type { PantryProduct } from '../lib/types';

/** What is there of a product, in one place or everywhere. */
function amountIn(product: PantryProduct, place: number | null): Fraction {
  return product.entries
    .filter((entry) => place === null || entry.location_id === place)
    .reduce((sum, entry) => add(sum, parseFraction(entry.amount) ?? ZERO), ZERO);
}

/** Stocktaking: the real amount of each product, in one place or everywhere; the difference is booked. */
export function InventoryPage() {
  const t = useT();
  const p = t.pantry;
  const format = useFormat();
  const locale = intlLocale(format.lang);
  const { toast } = useFeedback();
  const { query, pantry, book } = usePantry();
  const [place, setPlace] = useState<number | null>(null);
  const [counts, setCounts] = useState<Record<number, string>>({});
  const [present, setPresent] = useState<Record<number, boolean>>({});

  const products = useMemo(() => {
    const all = pantry?.products ?? [];
    if (place === null) return all;
    return all.filter((product) => product.entries.some((entry) => entry.location_id === place) || product.location_id === place);
  }, [pantry, place]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    let counted = 0;
    for (const product of products) {
      const id = product.product.id;
      if (product.presence_only) {
        if (present[id] === undefined || present[id] === product.present) continue;
        book({ kind: 'count', product_id: id, version: product.version, present: present[id], location_id: place });
      } else {
        const text = counts[id];
        if (text === undefined) continue;
        const now = amountIn(product, place);
        const zero = text.trim() === '' || /^0+([.,]0+)?$/.test(text.trim());
        if (!zero && !isAmount(text)) continue;
        if (zero ? now.n === 0 : false) continue;
        book({ kind: 'count', product_id: id, version: product.version, amount: zero ? undefined : text.trim(), location_id: place });
      }
      counted += 1;
    }
    setCounts({});
    setPresent({});
    toast(counted ? p.counted(counted) : p.nothingChanged);
  };

  const state = queryState([query], !!pantry);
  return (
    <>
      <p className="m-0"><Link className="back" to=".." relative="path"><ChevronLeftIcon />{p.backToPantry}</Link></p>
      <h1>{p.inventory}</h1>
      <p className="subtle">{p.inventoryHint}</p>
      <PantryNotices />
      {state ?? (
        <form onSubmit={submit}>
          <div className="chips scroll" role="group" aria-label={p.placeFilter}>
            <button type="button" className="chip" aria-pressed={place === null} onClick={() => setPlace(null)}>{p.all}</button>
            {pantry!.locations.map((item) => (
              <button key={item.id} type="button" className="chip" aria-pressed={place === item.id} onClick={() => setPlace(item.id)}>{item.name}</button>
            ))}
          </div>
          <ul className="list card">
            {products.map((product) => {
              const id = product.product.id;
              const name = product.product.name;
              const now = amountIn(product, place);
              return (
                <li key={id} className="row">
                  <span className="main"><span className="title">{name}</span></span>
                  {product.presence_only ? (
                    <label className="check">
                      <input type="checkbox" checked={present[id] ?? product.present} onChange={(e) => setPresent({ ...present, [id]: e.target.checked })} />
                      {p.there}
                    </label>
                  ) : (
                    <>
                      <input className="count-input" value={counts[id] ?? (compare(now, ZERO) > 0 ? writeAmount(now, locale) : '0')} inputMode="decimal"
                        aria-label={p.countOf(name)} onChange={(e) => setCounts({ ...counts, [id]: e.target.value })} />
                      <span className="unit-name">{product.unit?.name ?? p.pieces}</span>
                    </>
                  )}
                </li>
              );
            })}
          </ul>
          <div className="button-row">
            <button type="submit" className="button primary">{p.bookCount}</button>
          </div>
        </form>
      )}
    </>
  );
}
