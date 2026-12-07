import { useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { DateField } from '../components/DateField';
import { useFeedback } from '../components/feedback-context';
import { MinusIcon, PantryIcon, PlusIcon } from '../components/Icons';
import { queryState } from '../components/queryState';
import { PantryNotices } from '../components/PantryNotices';
import { ProductPicture } from '../components/ProductPicture';
import { ScanButton } from '../components/ScanButton';
import { useFormat } from '../hooks/useFormat';
import { useUnits } from '../hooks/useKitchen';
import { usePantry } from '../hooks/usePantry';
import { useT } from '../i18n';
import { parseFraction } from '../lib/fraction';
import { intlLocale } from '../lib/format';
import { daysUntil, isAmount, level, nextDate, placeOf, stockText, unitChoices } from '../lib/pantry';
import type { PantryAction } from '../lib/pantry-outbox';
import type { PantryProduct, StorageLocation, Unit } from '../lib/types';

interface Group {
  key: string;
  title: string;
  items: PantryProduct[];
}

/** What is there, by place, in the order of the places; what is used up comes last. */
function byPlace(products: PantryProduct[], places: StorageLocation[], noPlace: string): Group[] {
  const groups: Group[] = [];
  for (const place of places) {
    const own = products.filter((product) => placeOf(product) === place.id);
    if (own.length) groups.push({ key: String(place.id), title: place.name, items: own });
  }
  const known = new Set(places.map((place) => place.id));
  const rest = products.filter((product) => {
    const place = placeOf(product);
    return place === null || !known.has(place);
  });
  if (rest.length) groups.push({ key: 'none', title: noPlace, items: rest });
  return groups;
}

/** List or tiles: the choice of this device */
type View = 'list' | 'tiles';
const VIEW_KEY = 'app:pantry-view';

function readView(): View {
  try {
    return localStorage.getItem(VIEW_KEY) === 'tiles' ? 'tiles' : 'list';
  } catch {
    return 'list';
  }
}

function writeView(view: View): void {
  try {
    localStorage.setItem(VIEW_KEY, view);
  } catch {
    // Private mode: the choice lasts as long as the page
  }
}

/** Up to this many days before its date a product says how many are left */
const SOON_DAYS = 7;

const isThere = (product: PantryProduct) => product.present || (parseFraction(product.total)?.n ?? 0) > 0;

export function PantryPage() {
  const t = useT();
  const p = t.pantry;
  const format = useFormat();
  const { query, pantry, book, online, waiting } = usePantry();
  const [place, setPlace] = useState<number | null>(null);
  const [view, setView] = useState<View>(readView);
  const show = (next: View) => {
    setView(next);
    writeView(next);
  };
  const locale = intlLocale(format.lang);

  const places = useMemo(() => pantry?.locations ?? [], [pantry]);
  const shown = useMemo(() => {
    const products = pantry?.products ?? [];
    if (place === null) return products;
    return products.filter((product) => product.entries.some((entry) => entry.location_id === place) || (!product.entries.length && product.location_id === place));
  }, [pantry, place]);
  const there = shown.filter(isThere);
  const gone = shown.filter((product) => !isThere(product));
  const groups = useMemo(() => byPlace(there, places, p.noPlace), [there, places, p.noPlace]);
  const soon = (pantry?.soon ?? []).map((item) => `${item.name} ${p.inDays(daysUntil(item.best_before))}`).join(', ');

  const state = queryState([query], !!pantry);
  return (
    <>
      <div className="head-row">
        <h1>{p.title}</h1>
        <span className="button-row mt-0">
          <span className="chips segmented view-switch" role="group" aria-label={p.view}>
            <button type="button" className="chip" aria-pressed={view === 'list'} onClick={() => show('list')}>{p.viewList}</button>
            <button type="button" className="chip" aria-pressed={view === 'tiles'} onClick={() => show('tiles')}>{p.viewTiles}</button>
          </span>
          <Link className="button small" to="inventory">{p.inventory}</Link>
        </span>
      </div>
      <AddForm places={places} book={book} />
      {waiting > 0 && !online && <p className="notice info" role="status">{p.waiting(waiting)}</p>}
      <PantryNotices />
      {state ?? (
        <>
          {places.length > 0 && (
            <div className="chips scroll" role="group" aria-label={p.placeFilter}>
              <button type="button" className="chip" aria-pressed={place === null} onClick={() => setPlace(null)}>{p.all}</button>
              {places.map((item) => (
                <button key={item.id} type="button" className="chip" aria-pressed={place === item.id} onClick={() => setPlace(item.id)}>{item.name}</button>
              ))}
            </div>
          )}
          {soon && <p className="notice" role="status">{p.soon(soon)}</p>}
          {shown.length === 0 && (
            <div className="card soon">
              <PantryIcon />
              <p className="m-0">{p.empty}</p>
            </div>
          )}
          {groups.map((group) => (
            <section key={group.key} aria-label={group.title}>
              <h2 className="label">{group.title}</h2>
              {view === 'tiles' ? (
                <ul className="tiles">
                  {group.items.map((product) => <PantryTile key={product.product.id} product={product} places={places} locale={locale} />)}
                </ul>
              ) : (
                <ul className="list card">
                  {group.items.map((product) => <PantryRow key={product.product.id} product={product} places={places} book={book} locale={locale} />)}
                </ul>
              )}
            </section>
          ))}
          {gone.length > 0 && (
            <section aria-label={p.usedUp}>
              <h2 className="label">{p.usedUp}</h2>
              {view === 'tiles' ? (
                <ul className="tiles">
                  {gone.map((product) => <PantryTile key={product.product.id} product={product} places={places} locale={locale} />)}
                </ul>
              ) : (
                <ul className="list card">
                  {gone.map((product) => <PantryRow key={product.product.id} product={product} places={places} book={book} locale={locale} />)}
                </ul>
              )}
            </section>
          )}
        </>
      )}
    </>
  );
}

/** A product at a glance: its picture, its name, how much is there, and what is urgent about it. Tapping opens the product. */
function PantryTile({ product, places, locale }: { product: PantryProduct; places: StorageLocation[]; locale: string }) {
  const p = useT().pantry;
  const total = parseFraction(product.total);
  const there = isThere(product);
  const first = product.entries[0];
  const freezer = places.find((place) => place.id === first?.location_id)?.frozen;
  const date = nextDate(product.entries);
  const days = date ? daysUntil(date) : null;
  const soon = !freezer && days !== null && days <= SOON_DAYS;
  const urgent = product.low || (soon && days <= 2);
  const amount = product.presence_only
    ? product.present ? p.there : p.gone
    : stockText(total, product.unit, locale, product.leftovers ? p.portions : p.pieces) || '0';
  // As in the list: the gauge says something only against a minimum, or once part of what was bought is used
  const filled = level(product);
  const gauge = there && !product.presence_only && (!!parseFraction(product.min_amount) || filled < 1);
  return (
    <li>
      <Link className={`tile${there ? '' : ' gone'}${urgent ? ' urgent' : ''}`} to={String(product.product.id)}>
        <ProductPicture name={product.product.name} picture={product.picture} />
        <span className="tile-name">{product.product.name}</span>
        <span className="tile-amount">{amount}</span>
        {soon && <span className={days <= 2 ? 'tile-note warn' : 'tile-note'}>{p.runsOut(days)}</span>}
        {product.low && <span className="tile-note warn">{p.low}</span>}
        {gauge && <span className={product.low ? 'gauge low' : 'gauge'} style={{ '--level': `${Math.round(filled * 100)}%` } as React.CSSProperties}><i /></span>}
      </Link>
    </li>
  );
}

/** Book in a typed line ("500 g Mehl"), into a place, with a date. */
function AddForm({ places, book }: { places: StorageLocation[]; book: (action: PantryAction) => void }) {
  const p = useT().pantry;
  const [text, setText] = useState('');
  const [place, setPlace] = useState('');
  const [date, setDate] = useState('');
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const line = text.trim();
    if (!line) return;
    book({ kind: 'purchase', text: line, location_id: place ? Number(place) : null, best_before: date || null });
    setText('');
    setDate('');
  };
  return (
    <form className="pantry-add" onSubmit={submit}>
      <div className="add-row">
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder={p.placeholder} aria-label={p.addLabel}
          maxLength={300} autoComplete="off" enterKeyHint="done" />
        <button type="submit" className="button primary icon" disabled={!text.trim()} aria-label={p.add} title={p.add}><PlusIcon /></button>
        <ScanButton mode="pantry" places={places} book={book} />
      </div>
      {/* Where and how long: only once there is something to book */}
      {text.trim() !== '' && <div className="add-row">
        <select value={place} onChange={(e) => setPlace(e.target.value)} aria-label={p.place}>
          <option value="">{p.usualPlace}</option>
          {places.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
        <DateField value={date} onChange={setDate} label={p.bestBefore} />
      </div>}
    </form>
  );
}

function PantryRow({ product, places, book, locale }: { product: PantryProduct; places: StorageLocation[]; book: (action: PantryAction) => void; locale: string }) {
  const p = useT().pantry;
  const format = useFormat();
  const { toast } = useFeedback();
  const [taking, setTaking] = useState(false);
  const name = product.product.name;
  const total = parseFraction(product.total);
  const minimum = parseFraction(product.min_amount);
  const first = product.entries[0];
  const freezer = places.find((place) => place.id === first?.location_id)?.frozen;
  const date = nextDate(product.entries);
  const days = date ? daysUntil(date) : null;
  // Soon: how many days are left, the last two marked; later: a short date
  const until = freezer && first?.frozen_on
    ? p.frozenOn(format.shortDate(first.frozen_on, daysUntil(first.frozen_on)))
    : date && days !== null && days > SOON_DAYS ? p.until(format.shortDate(date, days)) : null;
  const meta = [
    product.presence_only ? (product.present ? p.there : p.gone) : null,
    until,
    product.entries.some((entry) => entry.opened_on) ? p.opened : null,
    product.waiting ? p.notSent : null,
  ].filter(Boolean).join(' · ');
  const runsOut = !freezer && days !== null && days <= SOON_DAYS
    ? <span className={days <= 2 ? 'badge warn' : 'badge'}>{p.runsOut(days)}</span>
    : null;
  // The gauge says something only against a minimum, or once part of what was bought is used
  const filled = level(product);
  const gauge = !product.presence_only && (minimum || filled < 1);
  const take = () => {
    if (product.presence_only) {
      book({ kind: 'consume', product_id: product.product.id });
      toast(p.booked);
    } else setTaking(true);
  };
  return (
    <li className="row wrap">
      <ProductPicture name={product.product.name} picture={product.picture} size="small" />
      <Link className="main title-link" to={String(product.product.id)}>
        <span className="title">{name}{product.low && <> <span className="badge warn">{p.low}</span></>}</span>
        {(meta || runsOut) && <span className="meta">{runsOut}{runsOut && meta && ' '}{meta}</span>}
        {gauge && (
          <span className="gauge-row">
            <span className={product.low ? 'gauge low' : 'gauge'} style={{ '--level': `${Math.round(filled * 100)}%` } as React.CSSProperties}><i /></span>
            {minimum && <small>{p.minimum(stockText(minimum, product.unit, locale, p.pieces))}</small>}
          </span>
        )}
      </Link>
      {!product.presence_only && (
        <span className="stock">
          <b>{stockText(total, product.unit, locale, product.leftovers ? p.portions : p.pieces) || '0'}</b>
        </span>
      )}
      {isThere(product) && (
        <button type="button" className="icon-button" onClick={take} aria-label={p.take(name)} aria-expanded={taking}><MinusIcon /></button>
      )}
      {taking && <TakeForm product={product} book={book} onClose={() => setTaking(false)} />}
    </li>
  );
}

/** How much was taken: in the stock unit or one of the product's units; or all of it, or spoiled. */
export function TakeForm({ product, book, onClose }: { product: PantryProduct; book: (action: PantryAction) => void; onClose: () => void }) {
  const t = useT();
  const p = t.pantry;
  const { toast } = useFeedback();
  const units = useUnits();
  const choices = unitChoices(product, units.data ?? ([] as Unit[]));
  const [amount, setAmount] = useState('');
  const [unit, setUnit] = useState(String(choices[0]?.id ?? ''));
  const id = product.product.id;
  const done = () => {
    toast(p.booked);
    onClose();
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!isAmount(amount)) return;
    book({ kind: 'consume', product_id: id, amount: amount.trim(), unit_id: unit ? Number(unit) : null });
    done();
  };
  return (
    <form className="take-form" onSubmit={submit}>
      <div className="add-row">
        <input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" aria-label={p.amount} placeholder={p.amount} autoFocus />
        <select value={unit} onChange={(e) => setUnit(e.target.value)} aria-label={p.unit}>
          {choices.map((choice) => <option key={choice.id ?? 'pieces'} value={choice.id ?? ''}>{choice.name || p.pieces}</option>)}
        </select>
        <button type="submit" className="button primary" disabled={!isAmount(amount)}>{p.takeButton}</button>
      </div>
      <div className="button-row mt-0">
        <button type="button" className="button small" onClick={() => { book({ kind: 'consume', product_id: id }); done(); }}>{p.allUsed}</button>
        <button type="button" className="button small" onClick={() => { book({ kind: 'consume', product_id: id, spoiled: true }); done(); }}>{p.spoiled}</button>
        <span className="spacer" />
        <button type="button" className="button small" onClick={onClose}>{t.common.cancel}</button>
      </div>
    </form>
  );
}
