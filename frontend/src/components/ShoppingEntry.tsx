import { useMemo, useRef, useState, type ClipboardEvent, type FocusEvent, type FormEvent } from 'react';
import { useProducts, useUnits } from '../hooks/useKitchen';
import { useT } from '../i18n';
import { boughtOften, severalLines, suggestions } from '../lib/suggest';
import { PlusIcon } from './Icons';
import { ScanButton } from './ScanButton';

/** Longer than the time between a finger on the list and its click: the list must not move in between. */
const FOLD_MS = 350;

/**
 * The field that puts things on the list. While it is in use it offers what the household has
 * bought before, one tap each; a copied or spoken list is shown first and goes on as one step.
 */
export function ShoppingEntry({ onList, add }: { onList: ReadonlySet<number>; add: (line: string) => void }) {
  const t = useT();
  const s = t.shopping;
  const field = useRef<HTMLInputElement>(null);
  const [text, setText] = useState('');
  const [inUse, setInUse] = useState(false);
  const [several, setSeveral] = useState<{ lines: string[]; from: string } | null>(null);
  const products = useProducts(inUse);
  const units = useUnits();
  const chips = useMemo(
    () => (text.trim() ? suggestions(text, products.data ?? [], units.data ?? []) : boughtOften(products.data ?? [], onList)),
    [text, products.data, units.data, onList],
  );

  const fold = useRef<ReturnType<typeof setTimeout>>(undefined);
  const enter = () => {
    clearTimeout(fold.current);
    setInUse(true);
  };
  const leave = (event: FocusEvent<HTMLElement>) => {
    if (event.currentTarget.contains(event.relatedTarget)) return;
    clearTimeout(fold.current);
    fold.current = setTimeout(() => setInUse(false), FOLD_MS);
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const line = text.trim();
    if (!line) return;
    const lines = severalLines(line);
    if (lines) setSeveral({ lines, from: line });
    else add(line);
    setText('');
  };
  const paste = (event: ClipboardEvent<HTMLInputElement>) => {
    // The field holds one line: a pasted list would become one long word soup
    const from = event.clipboardData.getData('text');
    const lines = /\n/.test(from.trim()) ? severalLines(from) : null;
    if (!lines) return;
    event.preventDefault();
    setSeveral({ lines, from: '' });
  };
  const close = (typed = '') => {
    setSeveral(null);
    setText(typed);
    field.current?.focus();
  };

  return (
    <div onFocus={enter} onBlur={leave}>
      <form className="add-row" onSubmit={submit}>
        <input ref={field} value={text} onChange={(e) => setText(e.target.value)} onPaste={paste} placeholder={s.placeholder} aria-label={s.addLabel}
          maxLength={300} autoComplete="off" enterKeyHint="done" />
        <button type="submit" className="button primary icon" disabled={!text.trim()} aria-label={s.add} title={s.add}><PlusIcon /></button>
        <ScanButton mode="shopping" addToList={add} />
      </form>
      {several ? (
        <section className="card several" aria-label={s.severalTitle}>
          <p className="label mt-0">{s.severalTitle}</p>
          <ul>{several.lines.map((line, index) => <li key={index}>{line}</li>)}</ul>
          <div className="button-row">
            <button type="button" className="button primary" autoFocus onClick={() => { several.lines.forEach(add); close(); }}>{s.addAll(several.lines.length)}</button>
            {several.from && <button type="button" className="button" onClick={() => { add(several.from); close(); }}>{s.asOne}</button>}
            <button type="button" className="button quiet" onClick={() => close(several.from)}>{t.common.cancel}</button>
          </div>
        </section>
      ) : inUse && !!products.data?.length && (chips.length > 0 || !!text.trim()) && (
        // Pressing one leaves the cursor, and with it the keyboard, where it is
        <div className="chips scroll suggest" role="group" aria-label={text.trim() ? s.suggestions : s.often} onMouseDown={(e) => e.preventDefault()}>
          {!text.trim() && <span className="label" aria-hidden="true">{s.often}</span>}
          {chips.map((chip) => (
            <button key={chip.id} type="button" className="chip" onClick={() => { add(chip.line); setText(''); }}>{chip.line}</button>
          ))}
        </div>
      )}
    </div>
  );
}
