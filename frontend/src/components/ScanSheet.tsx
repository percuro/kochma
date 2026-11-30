import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { BarcodeCamera } from './BarcodeCamera';
import { useFeedback } from './feedback-context';
import { MinusIcon, PlusIcon } from './Icons';
import { Sheet } from './Sheet';
import { useFormat } from '../hooks/useFormat';
import { groupKey, useGroupId, useGroupQuery } from '../hooks/useGroupData';
import { useOnline } from '../hooks/useOnline';
import { useT } from '../i18n';
import { apiFetch, errorText } from '../lib/api';
import { normalizeCode } from '../lib/barcode';
import { parseFraction, toAmount } from '../lib/fraction';
import { intlLocale } from '../lib/format';
import { stockText } from '../lib/pantry';
import type { PantryAction } from '../lib/pantry-outbox';
import type { BarcodeCode, BarcodeLookup, Product, StorageLocation } from '../lib/types';

type Step =
  | { kind: 'scan' }
  | { kind: 'looking'; code: string }
  | { kind: 'known'; known: BarcodeCode }
  | { kind: 'teach'; found: BarcodeLookup };

interface Props {
  /** pantry: book the pack in; shopping: put the product on the list */
  mode: 'pantry' | 'shopping';
  places?: StorageLocation[];
  book?: (action: PantryAction) => void;
  addToList?: (text: string) => void;
  onClose: () => void;
}

/** Scan a pack (or type its number): a known code books it in at once, a new one is taught once. */
export function ScanSheet({ mode, places = [], book, addToList, onClose }: Props) {
  const s = useT().scan;
  const gid = useGroupId();
  const online = useOnline();
  const queryClient = useQueryClient();
  const known = useGroupQuery<BarcodeCode[]>('/barcodes');
  const [step, setStep] = useState<Step>({ kind: 'scan' });
  const [error, setError] = useState('');

  const found = async (code: string) => {
    setError('');
    const mine = known.data?.find((row) => row.code === code);
    if (mine) {
      setStep({ kind: 'known', known: mine });
      return;
    }
    if (!online) {
      setError(s.unknownOffline);
      setStep({ kind: 'scan' });
      return;
    }
    setStep({ kind: 'looking', code });
    try {
      const answer = await apiFetch<BarcodeLookup>(`/v1/groups/${gid}/barcodes/${code}`);
      if (answer.known && answer.product) {
        setStep({ kind: 'known', known: { code, product: answer.product, amount: answer.amount, unit: answer.unit } });
      } else {
        setStep({ kind: 'teach', found: answer });
      }
    } catch (failure) {
      setError(errorText(failure));
      setStep({ kind: 'scan' });
    }
  };
  const taught = (row: BarcodeCode) => {
    void queryClient.invalidateQueries({ queryKey: [...groupKey(gid), '/barcodes'] });
    setStep({ kind: 'known', known: row });
  };
  const again = () => {
    setError('');
    setStep({ kind: 'scan' });
  };

  return (
    <Sheet title={mode === 'pantry' ? s.titlePantry : s.titleShopping} onClose={onClose}>
      {step.kind === 'scan' && <ScanStep onCode={(code) => void found(code)} />}
      {step.kind === 'looking' && <p role="status">{s.looking}</p>}
      {step.kind === 'teach' && <TeachStep found={step.found} onSaved={taught} onCancel={again} />}
      {step.kind === 'known' && mode === 'pantry' && book && (
        <BookStep known={step.known} places={places} book={book} onDone={again} />
      )}
      {step.kind === 'known' && mode === 'shopping' && addToList && (
        <ListStep known={step.known} addToList={addToList} onDone={again} />
      )}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="button-row">
        <button type="button" className="button" onClick={onClose}>{s.done}</button>
      </div>
    </Sheet>
  );
}

function ScanStep({ onCode }: { onCode: (code: string) => void }) {
  const s = useT().scan;
  const [typed, setTyped] = useState('');
  const [wrong, setWrong] = useState(false);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    event.stopPropagation();
    const code = normalizeCode(typed);
    setWrong(!code);
    if (code) onCode(code);
  };
  return (
    <>
      <BarcodeCamera onCode={onCode} />
      <form className="add-row" onSubmit={submit}>
        <input value={typed} onChange={(e) => setTyped(e.target.value)} inputMode="numeric" autoComplete="off" maxLength={20}
          aria-label={s.typeCode} placeholder={s.typeCode} aria-invalid={wrong} />
        <button type="submit" className="button" disabled={!typed.trim()}>{s.take}</button>
      </form>
      {wrong && <p className="error" role="alert">{s.invalid}</p>}
    </>
  );
}

/** A new code: which product it is, and what one pack holds. */
function TeachStep({ found, onSaved, onCancel }: { found: BarcodeLookup; onSaved: (row: BarcodeCode) => void; onCancel: () => void }) {
  const s = useT().scan;
  const gid = useGroupId();
  const products = useGroupQuery<Product[]>('/products');
  const suggestion = found.suggestion;
  const [name, setName] = useState(suggestion?.product?.name ?? suggestion?.name ?? '');
  const [pack, setPack] = useState(suggestion?.pack ?? '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const note = suggestion
    ? s.suggested([suggestion.name, suggestion.brand].filter(Boolean).join(' · '))
    : { off: s.lookupOff, not_found: s.notFound, failed: s.lookupFailed, limited: s.lookupFailed, found: '' }[found.lookup ?? 'not_found'];

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    event.stopPropagation();
    if (!name.trim() || busy) return;
    setBusy(true);
    setError('');
    try {
      const row = await apiFetch<BarcodeCode>(`/v1/groups/${gid}/barcodes/${found.code}`, {
        method: 'PUT',
        body: JSON.stringify({ name: name.trim(), pack: pack.trim() || null }),
      });
      onSaved(row);
    } catch (failure) {
      setError(errorText(failure));
      setBusy(false);
    }
  };
  return (
    <form className="form" onSubmit={(event) => void submit(event)}>
      <p className="m-0"><strong>{s.newCode}</strong> <span className="subtle small">{found.code}</span></p>
      {note && <p className="subtle small m-0">{note}</p>}
      <label className="field">
        <span>{s.product}</span>
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} list="scan-products" autoComplete="off" required />
        <datalist id="scan-products">
          {(products.data ?? []).map((product) => <option key={product.id} value={product.name} />)}
        </datalist>
        <span className="hint">{s.productHint}</span>
      </label>
      <label className="field">
        <span>{s.pack}</span>
        <input value={pack} onChange={(e) => setPack(e.target.value)} maxLength={40} placeholder={s.packPlaceholder} autoComplete="off" />
      </label>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="button-row">
        <button type="submit" className="button primary" disabled={!name.trim() || busy}>{s.remember}</button>
        <button type="button" className="button" onClick={onCancel}>{s.scanOther}</button>
      </div>
    </form>
  );
}

function packText(known: BarcodeCode, locale: string, pieces: string): string | null {
  const amount = parseFraction(known.amount);
  return amount ? stockText(amount, known.unit, locale, pieces) : null;
}

/** A known pack into the pantry: how many, where, until when. */
function BookStep({ known, places, book, onDone }: { known: BarcodeCode; places: StorageLocation[]; book: (action: PantryAction) => void; onDone: () => void }) {
  const t = useT();
  const s = t.scan;
  const p = t.pantry;
  const format = useFormat();
  const locale = intlLocale(format.lang);
  const { toast } = useFeedback();
  const [packs, setPacks] = useState(1);
  const [amount, setAmount] = useState('');
  const [place, setPlace] = useState('');
  const [date, setDate] = useState('');
  const pack = parseFraction(known.amount);
  const name = known.product.name;
  const valid = pack ? packs > 0 : amount.trim().length > 0;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    event.stopPropagation();
    if (!valid) return;
    const where = { location_id: place ? Number(place) : null, best_before: date || null };
    if (pack) {
      book({ kind: 'purchase', product_id: known.product.id, amount: toAmount({ n: pack.n * packs, d: pack.d }), unit_id: known.unit?.id ?? null, ...where });
    } else {
      // "500 g", "2": read like a typed line
      book({ kind: 'purchase', text: `${amount.trim()} ${name}`, ...where });
    }
    toast(s.booked(name));
    onDone();
  };
  return (
    <form className="form" onSubmit={submit}>
      <p className="m-0"><strong>{name}</strong>{pack && <span className="subtle"> · {s.perPack(packText(known, locale, p.pieces)!)}</span>}</p>
      {pack ? (
        <div className="portions">
          <span>{s.packs}</span>
          <span className="spacer" />
          <span className="stepper" role="group" aria-label={s.packs}>
            <button type="button" className="button small" disabled={packs <= 1} onClick={() => setPacks(packs - 1)} aria-label={s.fewer}><MinusIcon /></button>
            <output aria-live="polite">{s.packCount(packs)}</output>
            <button type="button" className="button small" onClick={() => setPacks(Math.min(99, packs + 1))} aria-label={s.more}><PlusIcon /></button>
          </span>
        </div>
      ) : (
        <label className="field">
          <span>{s.howMuch}</span>
          <input value={amount} onChange={(e) => setAmount(e.target.value)} placeholder={s.howMuchPlaceholder} maxLength={40} autoComplete="off" autoFocus />
        </label>
      )}
      <div className="add-row">
        <select value={place} onChange={(e) => setPlace(e.target.value)} aria-label={p.place}>
          <option value="">{p.usualPlace}</option>
          {places.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} aria-label={p.bestBefore} title={p.bestBefore} />
      </div>
      <div className="button-row">
        <button type="submit" className="button primary" disabled={!valid}>{s.book}</button>
        <Link className="button" to={String(known.product.id)}>{s.toProduct}</Link>
        <button type="button" className="button" onClick={onDone}>{s.scanOther}</button>
      </div>
    </form>
  );
}

/** A known pack onto the shopping list. */
function ListStep({ known, addToList, onDone }: { known: BarcodeCode; addToList: (text: string) => void; onDone: () => void }) {
  const s = useT().scan;
  const { toast } = useFeedback();
  const add = () => {
    addToList(known.product.name);
    toast(s.listed(known.product.name));
    onDone();
  };
  return (
    <>
      <p className="m-0"><strong>{known.product.name}</strong></p>
      <div className="button-row">
        <button type="button" className="button primary" onClick={add}>{s.addToList}</button>
        <button type="button" className="button" onClick={onDone}>{s.scanOther}</button>
      </div>
    </>
  );
}
