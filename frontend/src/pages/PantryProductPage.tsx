import { useState, type ChangeEvent, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { DateField } from '../components/DateField';
import { useFeedback } from '../components/feedback-context';
import { ChevronLeftIcon, MinusIcon, PlusIcon } from '../components/Icons';
import { PantryNotices } from '../components/PantryNotices';
import { ProductPicture } from '../components/ProductPicture';
import { queryState } from '../components/queryState';
import { useFormat } from '../hooks/useFormat';
import { groupKey, useGroupId, useGroupMutation, useGroupQuery } from '../hooks/useGroupData';
import { useUnits } from '../hooks/useKitchen';
import { useDemo } from '../hooks/useMeta';
import { useMoney } from '../hooks/useMoney';
import { useBook, useJournal, useLocations, useProductStock } from '../hooks/usePantry';
import { useT } from '../i18n';
import { apiFetch, errorText } from '../lib/api';
import { parseFraction, parseSigned, writeAmount } from '../lib/fraction';
import { intlLocale } from '../lib/format';
import { parseMoney } from '../lib/money';
import { isAmount, stockText } from '../lib/pantry';
import { shrinkImage } from '../lib/recipes';
import type { BarcodeCode, JournalLine, PantryProduct, StockEntry, StorageLocation, Unit } from '../lib/types';
import { TakeForm } from './PantryPage';

/** What the pantry may hold, to choose a picture from; any other emoji can be typed. */
const EMOJI = [
  '🍞', '🥖', '🥐', '🥨', '🥞', '🧇', '🌾', '🍚', '🍜', '🍝', '🥚', '🧀', '🥛', '🧈', '🍦',
  '🍎', '🍏', '🍐', '🍊', '🍋', '🍌', '🍉', '🍇', '🍓', '🫐', '🍒', '🍑', '🥭', '🍍', '🥝', '🥥',
  '🥑', '🍅', '🍆', '🥒', '🥕', '🌽', '🫑', '🌶️', '🥦', '🥬', '🧅', '🧄', '🥔', '🍠', '🎃', '🍄', '🫛', '🫘', '🫚', '🌿',
  '🥜', '🌰', '🌻', '🫒', '🥩', '🍗', '🥓', '🌭', '🐟', '🦐', '🥫', '🍯', '🧂', '🍫', '🍪', '🍰', '🍬', '🍿',
  '🍲', '🥣', '🥗', '🍕', '🥪', '🌮', '🥟', '🧊', '💧', '🧃', '🥤', '☕', '🍵', '🍺', '🍷', '🥃', '🍼',
  '🧻', '🧼', '🧽', '🧴',
];

/** How the product shows in the tiles: an emoji of the household's choice, or a photo of its own. */
function Picture({ product }: { product: PantryProduct }) {
  const p = useT().pantry;
  const gid = useGroupId();
  const demo = useDemo();
  const queryClient = useQueryClient();
  const id = product.product.id;
  const picture = product.picture;
  const [other, setOther] = useState('');
  const emoji = useGroupMutation<string | null>('PUT', () => `/products/${id}/picture`, (value) => ({ emoji: value }));
  const photo = useMutation({
    mutationFn: async (file: File | null) => {
      const path = `/v1/groups/${gid}/products/${id}/photo`;
      if (file === null) return apiFetch(path, { method: 'DELETE' });
      // Made smaller on the device, like the photo of a recipe
      const image = await shrinkImage(file);
      return apiFetch(path, { method: 'PUT', body: image, headers: { 'Content-Type': image.type || 'image/jpeg' } });
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: groupKey(gid) }),
  });
  const pick = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) photo.mutate(file);
  };
  const typed = (event: FormEvent) => {
    event.preventDefault();
    if (other.trim()) emoji.mutate(other.trim(), { onSuccess: () => setOther('') });
  };
  const error = emoji.error ?? photo.error;
  return (
    <section className="card" aria-labelledby="picture-heading">
      <h2 id="picture-heading" className="mt-0">{p.picture}</h2>
      <div className="picture-row">
        <ProductPicture name={product.product.name} picture={product.picture} size="large" />
        <p className="subtle small m-0">
          {p.pictureHint} {picture?.chosen ? p.pictureChosen : picture?.emoji ? p.pictureFromName : p.pictureNone}
        </p>
      </div>
      <details className="emoji-choice">
        <summary>{p.emojiChoose}</summary>
        <div className="emoji-grid" role="group" aria-label={p.emojiPalette}>
          {EMOJI.map((item) => (
            <button key={item} type="button" aria-pressed={picture?.emoji === item} disabled={emoji.isPending} onClick={() => emoji.mutate(item)}>{item}</button>
          ))}
        </div>
        <form className="add-row" onSubmit={typed}>
          <input value={other} onChange={(e) => setOther(e.target.value)} maxLength={16} aria-label={p.emojiOther} placeholder={p.emojiOtherHint} autoComplete="off" />
          <button type="submit" className="button" disabled={!other.trim() || emoji.isPending}>{p.emojiUse}</button>
        </form>
        {picture?.chosen && (
          <div className="button-row mt-0">
            <button type="button" className="button small" disabled={emoji.isPending} onClick={() => emoji.mutate(null)}>{p.emojiAuto}</button>
          </div>
        )}
      </details>
      {demo ? <p className="subtle small">{p.photoDemo}</p> : (
        <>
          <label className="field">
            <span>{p.photoChoose}</span>
            <input type="file" accept="image/jpeg,image/png,image/webp,image/avif,image/heic" onChange={pick} disabled={photo.isPending} />
          </label>
          {picture?.photo && (
            <div className="button-row">
              <button type="button" className="button small" disabled={photo.isPending} onClick={() => photo.mutate(null)}>{p.photoRemove}</button>
            </div>
          )}
        </>
      )}
      {error && <p className="error" role="alert">{errorText(error)}</p>}
    </section>
  );
}

/** One product of the pantry: what is there of it, how it is kept, and what happened to it. */
export function PantryProductPage() {
  const id = Number(useParams().productId);
  const stock = useProductStock(id);
  const places = useLocations();
  const units = useUnits();
  const p = useT().pantry;
  const state = queryState([stock, places, units], !!stock.data && !!places.data && !!units.data);
  return (
    <>
      <p className="m-0"><Link className="back" to=".." relative="path"><ChevronLeftIcon />{p.backToPantry}</Link></p>
      {state ?? <Product product={stock.data!} places={places.data!} units={units.data!} />}
    </>
  );
}

function Product({ product, places, units }: { product: PantryProduct; places: StorageLocation[]; units: Unit[] }) {
  const p = useT().pantry;
  const format = useFormat();
  const book = useBook();
  const [taking, setTaking] = useState(false);
  const locale = intlLocale(format.lang);
  const total = product.presence_only
    ? product.present ? p.there : p.gone
    : stockText(parseFraction(product.total), product.unit, locale, p.pieces) || '0';
  return (
    <>
      <h1>{product.product.name}</h1>
      <PantryNotices />
      <section className="card">
        <div className="head-row">
          <h2 className="mt-0">{p.total}: {total} {product.low && <span className="badge warn">{p.low}</span>}</h2>
          {(product.present || !product.presence_only) && product.entries.length > 0 && (
            <button type="button" className="button small" onClick={() => setTaking((now) => !now)} aria-expanded={taking}>
              <MinusIcon />{p.takeButton}
            </button>
          )}
        </div>
        {taking && <TakeForm product={product} book={book} onClose={() => setTaking(false)} />}
        <h3 className="label">{p.entries}</h3>
        {product.entries.length === 0 ? <p className="subtle">{p.noEntries}</p> : (
          <ul className="list">
            {product.entries.map((entry) => <Entry key={entry.id} product={product} entry={entry} places={places} locale={locale} />)}
          </ul>
        )}
      </section>
      <Settings product={product} places={places} units={units} />
      <Picture product={product} />
      {!product.leftovers && <Price product={product} units={units} />}
      {!product.presence_only && <OwnUnits product={product} units={units} />}
      <Codes productId={product.product.id} />
      <History productId={product.product.id} unit={product.unit} />
    </>
  );
}

/** The date of an entry: sent when the field is left (typing a year passes through other valid dates), taken away at once. */
function EntryDate({ held, label, onCommit }: { held: string; label: string; onCommit: (value: string) => void }) {
  const [date, setDate] = useState(held);
  const commit = (value: string) => {
    if (value !== held) onCommit(value);
  };
  return (
    <DateField value={date} onChange={setDate} label={label} onBlur={() => commit(date)}
      onClear={() => {
        setDate('');
        commit('');
      }} />
  );
}

function Entry({ product, entry, places, locale }: { product: PantryProduct; entry: StockEntry; places: StorageLocation[]; locale: string }) {
  const p = useT().pantry;
  const format = useFormat();
  const book = useBook();
  const change = (fields: { location_id?: number | null; best_before?: string | null; opened?: boolean }) =>
    book({ kind: 'entry', entry_id: entry.id, product_id: product.product.id, ...fields });
  const freezer = places.find((place) => place.id === entry.location_id)?.frozen;
  const meta = [
    freezer && entry.frozen_on ? p.frozenOn(format.date(entry.frozen_on)) : null,
    p.entryOf(format.date(entry.created_at)),
  ].filter(Boolean).join(' · ');
  return (
    <li className="row wrap">
      <span className="main">
        <span className="title">{product.presence_only ? p.there : stockText(parseFraction(entry.amount), product.unit, locale, p.pieces)}</span>
        <span className="meta">{meta}</span>
      </span>
      <button type="button" className="button small" onClick={() => book({ kind: 'consume', product_id: product.product.id, entry_id: entry.id, spoiled: true })}>
        {p.spoiled}
      </button>
      <div className="entry-form">
        <select value={entry.location_id ?? ''} aria-label={p.place} onChange={(e) => change({ location_id: e.target.value ? Number(e.target.value) : null })}>
          <option value="">{p.noPlace}</option>
          {places.map((place) => <option key={place.id} value={place.id}>{place.name}</option>)}
        </select>
        {/* Keyed by what the server holds: after a booking or its undoing the field starts from there */}
        <EntryDate key={entry.best_before ?? ''} held={entry.best_before ?? ''} label={p.bestBefore} onCommit={(value) => change({ best_before: value || null })} />
        <label className="check">
          <input type="checkbox" checked={!!entry.opened_on} onChange={(e) => change({ opened: e.target.checked })} />
          {p.opened}
        </label>
      </div>
    </li>
  );
}

/** How the pantry keeps the product; saved on the server right away (it needs a connection). */
function Settings({ product, places, units }: { product: PantryProduct; places: StorageLocation[]; units: Unit[] }) {
  const t = useT();
  const p = t.pantry;
  const format = useFormat();
  const { toast } = useFeedback();
  const locale = intlLocale(format.lang);
  const minimum = parseFraction(product.min_amount);
  const [tracked, setTracked] = useState(product.tracked !== false);
  const [presence, setPresence] = useState(product.presence_only);
  const [unit, setUnit] = useState(String(product.unit?.id ?? ''));
  const [min, setMin] = useState(product.presence_only ? (product.min_amount ? '1' : '') : minimum ? writeAmount(minimum, locale) : '');
  const [place, setPlace] = useState(String(product.location_id ?? ''));
  const [days, setDays] = useState(product.shelf_days ? String(product.shelf_days) : '');
  const save = useGroupMutation<Record<string, unknown>>('PATCH', () => `/products/${product.product.id}`, (fields) => fields);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const fields: Record<string, unknown> = {
      tracked,
      presence_only: presence,
      location_id: place ? Number(place) : null,
      shelf_days: days ? Number(days) : null,
    };
    if (presence) fields.min_amount = min ? '1' : null;
    else {
      fields.min_amount = isAmount(min) ? min.trim() : null;
      if (unit !== String(product.unit?.id ?? '')) fields.stock_unit_id = unit ? Number(unit) : null;
    }
    save.mutate(fields, { onSuccess: () => toast(p.saved) });
  };
  return (
    <section className="card" aria-labelledby="settings-heading">
      <h2 id="settings-heading" className="mt-0">{p.settings}</h2>
      <form className="form" onSubmit={submit}>
        <label className="check"><input type="checkbox" checked={tracked} onChange={(e) => setTracked(e.target.checked)} />{p.tracked}</label>
        <label className="check"><input type="checkbox" checked={presence} onChange={(e) => setPresence(e.target.checked)} />{p.presenceOnlyLabel}</label>
        {presence ? (
          <label className="check"><input type="checkbox" checked={!!min} onChange={(e) => setMin(e.target.checked ? '1' : '')} />{p.minHint}</label>
        ) : (
          <>
            <label className="field">
              <span>{p.stockUnit}</span>
              <select value={unit} onChange={(e) => setUnit(e.target.value)}>
                <option value="">{p.pieces}</option>
                {units.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </label>
            <label className="field">
              <span>{p.minAmount} <span className="hint">({product.unit?.name ?? p.pieces}) {p.minHint}</span></span>
              <input value={min} onChange={(e) => setMin(e.target.value)} inputMode="decimal" />
            </label>
          </>
        )}
        <label className="field">
          <span>{p.usualPlace}</span>
          <select value={place} onChange={(e) => setPlace(e.target.value)}>
            <option value="">{p.noPlace}</option>
            {places.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
        <label className="field">
          <span>{p.shelfDays} <span className="hint">{p.shelfHint}</span></span>
          <input type="number" min={1} max={3650} value={days} onChange={(e) => setDays(e.target.value)} inputMode="numeric" />
        </label>
        <div className="button-row mt-0">
          <button type="submit" className="button primary" disabled={save.isPending || (!presence && !!min && !isAmount(min))}>{t.common.save}</button>
        </div>
        {save.isError && <p className="error" role="alert">{errorText(save.error)}</p>}
      </form>
    </section>
  );
}

/** What the product costs: the last price, for an amount in any unit that converts. Saved right away, like the settings. */
function Price({ product, units }: { product: PantryProduct; units: Unit[] }) {
  const t = useT();
  const c = t.cost;
  const p = t.pantry;
  const format = useFormat();
  const money = useMoney();
  const { toast } = useFeedback();
  const locale = intlLocale(format.lang);
  const known = product.price ?? null;
  const knownAmount = known ? parseFraction(known.amount) : null;
  const [price, setPrice] = useState(known ? money.write(known.cents) : '');
  const [amount, setAmount] = useState(knownAmount ? writeAmount(knownAmount, locale) : '1');
  const [unit, setUnit] = useState(String(product.unit?.id ?? ''));
  const save = useGroupMutation<Record<string, unknown>>('PUT', () => `/products/${product.product.id}/price`, (fields) => fields);
  const cents = parseMoney(price);
  const valid = cents !== null && isAmount(amount);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!valid) return;
    save.mutate({ price_cents: cents, amount: amount.trim(), unit_id: unit ? Number(unit) : null }, { onSuccess: () => toast(p.saved) });
  };
  const forget = () =>
    save.mutate({ price_cents: null }, {
      onSuccess: () => {
        setPrice('');
        toast(p.saved);
      },
    });
  return (
    <section className="card" aria-labelledby="price-heading">
      <h2 id="price-heading" className="mt-0">{c.price}</h2>
      <p className="subtle small">{c.hint}</p>
      <p className="m-0">{known && knownAmount ? c.current(money.format(known.cents), stockText(knownAmount, product.unit, locale, p.pieces)) : c.none}</p>
      <form className="form" onSubmit={submit}>
        <div className="add-row price-row">
          <input className="money-input" value={price} onChange={(e) => setPrice(e.target.value)} inputMode="decimal"
            aria-label={c.priceOf(product.product.name)} placeholder={c.pricePlaceholder(money.symbol)} aria-invalid={price !== '' && cents === null} />
          <span>{c.for}</span>
          <input className="count-input" value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" aria-label={c.amountLabel}
            aria-invalid={!isAmount(amount)} />
          <select value={unit} onChange={(e) => setUnit(e.target.value)} aria-label={p.unit}>
            <option value="">{p.pieces}</option>
            {units.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </div>
        <div className="button-row mt-0">
          {known && <button type="button" className="button small" disabled={save.isPending} onClick={forget}>{c.forget}</button>}
          <span className="spacer" />
          <button type="submit" className="button primary" disabled={!valid || save.isPending}>{t.common.save}</button>
        </div>
        {save.isError && <p className="error" role="alert">{errorText(save.error)}</p>}
      </form>
    </section>
  );
}

/** "1 Packung = 250 g": what one of another unit is in the stock unit. */
/** The barcodes a scan books in as this product. */
function Codes({ productId }: { productId: number }) {
  const t = useT();
  const s = t.scan;
  const format = useFormat();
  const locale = intlLocale(format.lang);
  const codes = useGroupQuery<BarcodeCode[]>('/barcodes');
  const remove = useGroupMutation<string>('DELETE', (code) => `/barcodes/${code}`);
  const own = (codes.data ?? []).filter((row) => row.product.id === productId);
  if (!own.length) return null;
  return (
    <section className="card" aria-labelledby="codes-heading">
      <h2 id="codes-heading" className="mt-0">{s.codes}</h2>
      <p className="subtle small">{s.codesHint}</p>
      <ul className="list">
        {own.map((row) => {
          const amount = parseFraction(row.amount);
          return (
            <li key={row.code} className="row">
              <span className="main">
                <span className="title">{row.code}</span>
                {amount && <span className="meta">{s.perPack(stockText(amount, row.unit, locale, t.pantry.pieces))}</span>}
              </span>
              <button type="button" className="icon-button" disabled={remove.isPending} onClick={() => remove.mutate(row.code)} aria-label={s.removeCode(row.code)}><MinusIcon /></button>
            </li>
          );
        })}
      </ul>
      {remove.isError && <p className="error" role="alert">{errorText(remove.error)}</p>}
    </section>
  );
}

function OwnUnits({ product, units }: { product: PantryProduct; units: Unit[] }) {
  const t = useT();
  const p = t.pantry;
  const format = useFormat();
  const { toast } = useFeedback();
  const locale = intlLocale(format.lang);
  const stockUnit = product.unit?.name ?? p.pieces;
  const [rows, setRows] = useState(() =>
    product.units.map((own) => ({ unit: String(own.unit.id), amount: writeAmount(parseFraction(own.amount)!, locale) })),
  );
  const save = useGroupMutation<{ unit_id: number; amount: string }[]>('PUT', () => `/products/${product.product.id}/units`, (list) => ({ units: list }));
  const valid = rows.every((row) => row.unit && isAmount(row.amount));
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!valid) return;
    save.mutate(rows.map((row) => ({ unit_id: Number(row.unit), amount: row.amount.trim() })), { onSuccess: () => toast(p.saved) });
  };
  const others = units.filter((unit) => unit.id !== product.unit?.id);
  return (
    <section className="card" aria-labelledby="units-heading">
      <h2 id="units-heading" className="mt-0">{p.ownUnits}</h2>
      <p className="subtle small">{p.ownUnitsHint(stockUnit)}</p>
      <form className="form" onSubmit={submit}>
        {rows.map((row, index) => {
          const name = units.find((unit) => String(unit.id) === row.unit)?.name ?? '';
          return (
            <div key={index} className="add-row">
              <span className="unit-one">1</span>
              <select value={row.unit} aria-label={p.unit} onChange={(e) => setRows(rows.map((r, i) => (i === index ? { ...r, unit: e.target.value } : r)))}>
                <option value="">–</option>
                {others.map((unit) => <option key={unit.id} value={unit.id}>{unit.name}</option>)}
              </select>
              <span>=</span>
              <input value={row.amount} onChange={(e) => setRows(rows.map((r, i) => (i === index ? { ...r, amount: e.target.value } : r)))}
                inputMode="decimal" aria-label={p.ownUnit(name, stockUnit)} />
              <span>{stockUnit}</span>
              <button type="button" className="icon-button" onClick={() => setRows(rows.filter((_, i) => i !== index))} aria-label={p.removeUnit(name)}><MinusIcon /></button>
            </div>
          );
        })}
        <div className="button-row mt-0">
          <button type="button" className="button small" onClick={() => setRows([...rows, { unit: '', amount: '' }])}><PlusIcon />{p.addUnit}</button>
          <span className="spacer" />
          <button type="submit" className="button primary" disabled={!valid || save.isPending}>{t.common.save}</button>
        </div>
        {save.isError && <p className="error" role="alert">{errorText(save.error)}</p>}
      </form>
    </section>
  );
}

function History({ productId, unit }: { productId: number; unit: Unit | null }) {
  const p = useT().pantry;
  const journal = useJournal(productId);
  const lines = journal.data?.lines ?? [];
  return (
    <section className="card" aria-labelledby="journal-heading">
      <h2 id="journal-heading" className="mt-0">{p.journal}</h2>
      {queryState([journal], !!journal.data) ?? (lines.length === 0 ? <p className="subtle">{p.noJournal}</p> : (
        <ul className="list journal">
          {lines.map((line, index) => (
            <Line key={line.id} line={line} unit={unit} first={lines.findIndex((other) => other.batch === line.batch) === index} />
          ))}
        </ul>
      ))}
    </section>
  );
}

function Line({ line, unit, first }: { line: JournalLine; unit: Unit | null; first: boolean }) {
  const t = useT();
  const p = t.pantry;
  const format = useFormat();
  const book = useBook();
  const money = useMoney();
  const locale = intlLocale(format.lang);
  const change = parseSigned(line.change);
  const amount = change ? `${change.n < 0 ? '−' : '+'}${stockText({ n: Math.abs(change.n), d: change.d }, unit, locale, p.pieces)}` : '';
  return (
    <li className={line.undone ? 'row undone' : 'row'}>
      <span className="main">
        <span className="title">{p.kinds[line.kind] ?? line.kind} {amount}</span>
        <span className="meta">
          {[
            line.price_cents != null ? t.cost.paid(money.format(line.price_cents)) : null,
            format.moment(line.created_at),
            line.user ? p.by(line.user) : null,
            line.undone ? p.undoneMark : null,
          ].filter(Boolean).join(' · ')}
        </span>
      </span>
      {first && !line.undone && (
        <button type="button" className="button small" onClick={() => book({ kind: 'undo', batch: line.batch })}>{p.undo}</button>
      )}
    </li>
  );
}
