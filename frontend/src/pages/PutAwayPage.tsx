import { useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { DateField } from '../components/DateField';
import { useFeedback } from '../components/feedback-context';
import { ChevronLeftIcon } from '../components/Icons';
import { PantryNotices } from '../components/PantryNotices';
import { queryState } from '../components/queryState';
import { useFormat } from '../hooks/useFormat';
import { useParts } from '../hooks/useGroupData';
import { useShopping, useUnits } from '../hooks/useKitchen';
import { useMoney } from '../hooks/useMoney';
import { useBook, useLocations } from '../hooks/usePantry';
import { useT } from '../i18n';
import { parseFraction, writeAmount } from '../lib/fraction';
import { intlLocale } from '../lib/format';
import { isMoney, parseMoney } from '../lib/money';
import { inCart, isAmount } from '../lib/pantry';
import type { PutAwayLine } from '../lib/pantry-outbox';
import type { ShoppingItem, StorageLocation, Unit } from '../lib/types';

interface Line {
  amount: string;
  unit: string;
  place: string;
  date: string;
  /** What was paid for the line, as typed */
  price: string;
  choice: 'in' | 'notNow' | 'never';
}

/** After shopping: what was bought goes into the pantry, with amount, place and date. */
export function PutAwayPage() {
  const t = useT();
  const p = t.pantry;
  const format = useFormat();
  const locale = intlLocale(format.lang);
  const navigate = useNavigate();
  const { toast } = useFeedback();
  const { query, items } = useShopping();
  const places = useLocations();
  const units = useUnits();
  const book = useBook();
  const cart = useMemo(() => inCart(items ?? []), [items]);
  const initial = (item: ShoppingItem): Line => {
    const amount = parseFraction(item.amount);
    return { amount: amount ? writeAmount(amount, locale) : '', unit: String(item.unit?.id ?? ''), place: '', date: '', price: '', choice: 'in' };
  };
  const [lines, setLines] = useState<Record<number, Line>>({});
  const line = (item: ShoppingItem) => lines[item.id] ?? initial(item);
  const set = (item: ShoppingItem, change: Partial<Line>) => setLines({ ...lines, [item.id]: { ...line(item), ...change } });
  const valid = cart.every((item) => line(item).choice !== 'in' || ((line(item).amount === '' || isAmount(line(item).amount)) && isMoney(line(item).price)));

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!valid || !cart.length) return;
    const sent: PutAwayLine[] = cart.map((item) => {
      const current = line(item);
      const start = initial(item);
      const result: PutAwayLine = { item_id: item.id };
      if (current.choice === 'notNow') return { ...result, skip: true };
      if (current.choice === 'never') return { ...result, never: true };
      if (current.amount !== start.amount || current.unit !== start.unit) {
        if (current.amount) {
          result.amount = current.amount.trim();
          result.unit_id = current.unit ? Number(current.unit) : null;
        }
      }
      if (current.place) result.location_id = Number(current.place);
      if (current.date) result.best_before = current.date;
      const paid = parseMoney(current.price);
      if (paid !== null) result.price_cents = paid;
      return result;
    });
    book({ kind: 'putAway', lines: sent });
    toast(p.putAwayDone);
    navigate('..', { relative: 'path' });
  };

  const state = queryState([query, places, units], !!items && !!places.data && !!units.data);
  return (
    <>
      <p className="m-0"><Link className="back" to=".." relative="path"><ChevronLeftIcon />{t.shopping.title}</Link></p>
      <h1>{p.putAway}</h1>
      <p className="subtle">{p.putAwayHint}</p>
      <PantryNotices />
      {state ?? (cart.length === 0 ? <p className="notice ok" role="status">{p.nothingToPutAway}</p> : (
        <form onSubmit={submit}>
          <ul className="group">
            {cart.map((item) => (
              <CartLine key={item.id} item={item} line={line(item)} places={places.data!} units={units.data!} onChange={(change) => set(item, change)} />
            ))}
          </ul>
          <div className="button-row">
            <button type="submit" className="button primary" disabled={!valid}>{p.putAway}</button>
          </div>
        </form>
      ))}
    </>
  );
}

function CartLine({ item, line, places, units, onChange }: {
  item: ShoppingItem;
  line: Line;
  places: StorageLocation[];
  units: Unit[];
  onChange: (change: Partial<Line>) => void;
}) {
  const t = useT();
  const p = t.pantry;
  const money = useMoney();
  const { costs } = useParts();
  const name = item.product.name;
  const off = line.choice !== 'in';
  return (
    <li className="row wrap">
      <span className="main"><span className="title">{name}</span></span>
      <select value={line.choice} onChange={(e) => onChange({ choice: e.target.value as Line['choice'] })} aria-label={name}>
        <option value="in">{p.add}</option>
        <option value="notNow">{p.notNow}</option>
        <option value="never">{p.never}</option>
      </select>
      {!off && (
        <div className="entry-form">
          <input className="count-input" value={line.amount} onChange={(e) => onChange({ amount: e.target.value })} inputMode="decimal"
            aria-label={p.howMuch(name)} placeholder={p.amount} aria-invalid={line.amount !== '' && !isAmount(line.amount)} />
          <select value={line.unit} onChange={(e) => onChange({ unit: e.target.value })} aria-label={p.unit}>
            <option value="">{p.pieces}</option>
            {units.map((unit) => <option key={unit.id} value={unit.id}>{unit.name}</option>)}
          </select>
          <select value={line.place} onChange={(e) => onChange({ place: e.target.value })} aria-label={p.place}>
            <option value="">{p.usualPlace}</option>
            {places.map((place) => <option key={place.id} value={place.id}>{place.name}</option>)}
          </select>
          {costs && (
            <input className="money-input" value={line.price} onChange={(e) => onChange({ price: e.target.value })} inputMode="decimal"
              aria-label={t.cost.priceOf(name)} placeholder={t.cost.pricePlaceholder(money.symbol)} aria-invalid={!isMoney(line.price)} />
          )}
          {/* Last, on a line of its own: the date needs the width for its name and the way back to none */}
          <DateField value={line.date} onChange={(date) => onChange({ date })} label={p.bestBefore} />
        </div>
      )}
    </li>
  );
}
