import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { BasketIcon, ChevronRightIcon, PencilIcon, PlusIcon } from '../components/Icons';
import { queryState } from '../components/queryState';
import { useFormat } from '../hooks/useFormat';
import { groupKey, useGroupId } from '../hooks/useGroupData';
import { useAisles, useShopping } from '../hooks/useKitchen';
import { ScanButton } from '../components/ScanButton';
import { useT } from '../i18n';
import { apiFetch, errorText } from '../lib/api';
import { intlLocale } from '../lib/format';
import { inCart } from '../lib/pantry';
import { parseFraction } from '../lib/fraction';
import { amountText, ingredientLine, productName } from '../lib/recipes';
import { actionError, isLocal, removeAction, retryAction, type QueuedAction, type ShoppingAction } from '../lib/shopping-outbox';
import type { Aisle, ShoppingItem } from '../lib/types';

/** While the list is open, it follows what the other person ticks in the next aisle. */
const REFRESH_MS = 5_000;
/** A line just ticked stays where it was for a moment, so the list does not move under the thumb. */
const SETTLE_MS = 1_500;

interface Group {
  key: string;
  title: string | null;
  items: ShoppingItem[];
}

/** Open lines by aisle, in the order of the shop; lines without an aisle come last. */
function byAisle(items: ShoppingItem[], aisles: Aisle[], other: string): Group[] {
  const groups: Group[] = [];
  for (const aisle of aisles) {
    const own = items.filter((item) => item.aisle_id === aisle.id);
    if (own.length) groups.push({ key: String(aisle.id), title: aisle.name, items: own });
  }
  const known = new Set(aisles.map((aisle) => aisle.id));
  const rest = items.filter((item) => item.aisle_id === null || !known.has(item.aisle_id));
  if (rest.length) groups.push({ key: 'none', title: groups.length ? other : null, items: rest });
  return groups;
}

export function ShoppingPage() {
  const t = useT();
  const s = t.shopping;
  const { query, items, act: send, online, waiting, refused } = useShopping();
  const aisles = useAisles();
  const [text, setText] = useState('');
  const [editing, setEditing] = useState<number | null>(null);

  // Not while offline (nothing to fetch) and not while a line is being changed (it would move under the fingers)
  const refresh = online && editing === null;
  const { refetch } = query;
  useInterval(() => void refetch(), refresh ? REFRESH_MS : null);

  // Lines ticked a moment ago: still shown among the open ones, struck through
  const [settling, setSettling] = useState<ReadonlySet<number>>(new Set());
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());
  useEffect(() => {
    const pending = timers.current;
    return () => pending.forEach((timer) => clearTimeout(timer));
  }, []);
  const settle = (itemId: number, held: boolean) => {
    clearTimeout(timers.current.get(itemId));
    timers.current.delete(itemId);
    setSettling((now) => {
      const next = new Set(now);
      if (held) next.add(itemId);
      else next.delete(itemId);
      return next;
    });
    if (held) timers.current.set(itemId, setTimeout(() => settle(itemId, false), SETTLE_MS));
  };
  const act = (action: ShoppingAction) => {
    if (action.kind === 'check') settle(action.itemId, action.checked);
    send(action);
  };

  const open = useMemo(() => (items ?? []).filter((item) => !item.checked || settling.has(item.id)), [items, settling]);
  const done = useMemo(() => (items ?? []).filter((item) => item.checked && !settling.has(item.id)), [items, settling]);
  const cart = useMemo(() => inCart(items ?? []).length, [items]);
  const groups = useMemo(() => byAisle(open, aisles.data ?? [], s.noAisle), [open, aisles.data, s.noAisle]);

  const add = (event: FormEvent) => {
    event.preventDefault();
    const line = text.trim();
    if (!line) return;
    act({ kind: 'add', text: line });
    setText('');
  };

  const state = queryState([query], !!items);
  return (
    <>
      <h1>{s.title}</h1>
      <form className="add-row" onSubmit={add}>
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder={s.placeholder} aria-label={s.addLabel}
          maxLength={300} autoComplete="off" enterKeyHint="done" />
        <button type="submit" className="button primary icon" disabled={!text.trim()} aria-label={s.add} title={s.add}><PlusIcon /></button>
        <ScanButton mode="shopping" addToList={(line) => act({ kind: 'add', text: line })} />
      </form>
      {waiting > 0 && !online && <p className="notice info" role="status">{s.waiting(waiting)}</p>}
      {refused.map((queued) => <Refused key={queued.id} queued={queued} items={query.data?.items ?? []} />)}
      {state ?? (
        <>
          {open.length === 0 && done.length === 0 && (
            <div className="card soon">
              <BasketIcon />
              <p className="m-0">{s.empty}</p>
            </div>
          )}
          {open.length === 0 && done.length > 0 && cart === 0 && <p className="notice ok" role="status">{s.allDone}</p>}
          {groups.map((group) => (
            <section key={group.key} aria-label={group.title ?? s.title}>
              {group.title && <h2 className="label">{group.title}</h2>}
              <ul className="list dense">
                {group.items.map((item) =>
                  editing === item.id ? (
                    <EditRow key={item.id} item={item} aisles={aisles.data ?? []} act={act} onClose={() => setEditing(null)} />
                  ) : (
                    <ItemRow key={item.id} item={item} act={act} onEdit={() => setEditing(item.id)} />
                  ),
                )}
              </ul>
            </section>
          ))}
          {cart > 0 && (
            <div className="cart-bar" role="status">
              <BasketIcon />
              <span>{open.length === 0 && done.length > 0 ? `${s.allDone} ${t.pantry.inCartShort(cart)}` : t.pantry.inCartShort(cart)}</span>
              <Link className="button small quiet" to="put-away">{t.pantry.putAwayShort}<ChevronRightIcon /></Link>
            </div>
          )}
          {done.length > 0 && (
            <section aria-label={s.done}>
              <div className="head-row done-head">
                <h2 className="label">{s.doneCount(done.length)}</h2>
                <button type="button" className="button small" onClick={() => act({ kind: 'clear' })}>{s.clear}</button>
              </div>
              <ul className="list dense">
                {done.map((item) => <ItemRow key={item.id} item={item} act={act} />)}
              </ul>
            </section>
          )}
        </>
      )}
    </>
  );
}

/** Calls ``run`` every ``ms`` while the page is visible; null pauses. */
function useInterval(run: () => void, ms: number | null) {
  const latest = useRef(run);
  useEffect(() => {
    latest.current = run;
  });
  useEffect(() => {
    if (ms === null) return undefined;
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') latest.current();
    }, ms);
    return () => clearInterval(timer);
  }, [ms]);
}

function ItemRow({ item, act, onEdit }: { item: ShoppingItem; act: (action: ShoppingAction) => void; onEdit?: () => void }) {
  const s = useT().shopping;
  const format = useFormat();
  const local = isLocal(item);
  const amount = amountText(item, intlLocale(format.lang));
  const details = [item.note, item.recipe && s.forRecipe(item.recipe.title), local && s.notSent].filter(Boolean).join(' · ');
  return (
    <li className="row">
      <label className="tick main-row">
        <input type="checkbox" checked={item.checked} disabled={local}
          onChange={(e) => act({ kind: 'check', itemId: item.id, checked: e.target.checked })} />
        <span className="main">
          <span className="title">{productName(item.product, parseFraction(item.amount), item.unit)}</span>
          {details && <span className="meta">{details}</span>}
        </span>
        {amount && <span className="amount">{amount}</span>}
      </label>
      {onEdit && !local && (
        <button type="button" className="icon-button quiet-edit" onClick={onEdit} aria-label={s.editItem(item.product.name)}><PencilIcon /></button>
      )}
    </li>
  );
}

/** Change a line as text ("3 l Milch"), choose the aisle of its product, or remove it. */
function EditRow({ item, aisles, act, onClose }: { item: ShoppingItem; aisles: Aisle[]; act: (action: ShoppingAction) => void; onClose: () => void }) {
  const t = useT();
  const s = t.shopping;
  const gid = useGroupId();
  const format = useFormat();
  const queryClient = useQueryClient();
  const initial = ingredientLine(item, intlLocale(format.lang));
  const [text, setText] = useState(initial);
  const [aisle, setAisle] = useState(item.aisle_id === null ? '' : String(item.aisle_id));
  // The aisle belongs to the product, so it is remembered for the next time it is on the list
  const move = useMutation({
    mutationFn: (aisleId: number | null) =>
      apiFetch(`/v1/groups/${gid}/products/${item.product.id}`, { method: 'PATCH', body: JSON.stringify({ aisle_id: aisleId }) }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: groupKey(gid) }),
  });
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const line = text.trim();
    if (!line) return;
    const aisleId = aisle === '' ? null : Number(aisle);
    try {
      if (aisleId !== item.aisle_id) await move.mutateAsync(aisleId);
    } catch {
      return; // shown below; the line stays open
    }
    if (line !== initial) act({ kind: 'edit', itemId: item.id, text: line, version: item.version });
    onClose();
  };
  return (
    <li className="row edit-row">
      <form className="form" onSubmit={submit}>
        <label className="field">
          <span>{s.line}</span>
          <input value={text} onChange={(e) => setText(e.target.value)} maxLength={300} autoComplete="off" autoFocus />
        </label>
        <label className="field">
          <span>{s.aisle}</span>
          <select value={aisle} onChange={(e) => setAisle(e.target.value)}>
            <option value="">{s.noAisle}</option>
            {aisles.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </label>
        {move.isError && <p className="error" role="alert">{errorText(move.error)}</p>}
        <div className="button-row mt-0">
          <button type="submit" className="button primary" disabled={move.isPending}>{t.common.save}</button>
          <button type="button" className="button" onClick={onClose}>{t.common.cancel}</button>
          <span className="spacer" />
          <button type="button" className="button danger" onClick={() => { act({ kind: 'delete', itemId: item.id }); onClose(); }}>{s.remove}</button>
        </div>
      </form>
    </li>
  );
}

/** A change the server refused: it is told, and taken over on purpose or dropped. */
function Refused({ queued, items }: { queued: QueuedAction; items: ShoppingItem[] }) {
  const s = useT().shopping;
  const action = queued.action;
  const error = actionError(queued);
  const current = action.kind === 'edit' ? items.find((item) => item.id === action.itemId) : undefined;
  const what = action.kind === 'add' || action.kind === 'edit' ? `„${action.text}“` : s.change;
  return (
    <div className="notice error-box" role="alert">
      <p>{s.refused(what)} {error ? errorText(error) : ''}</p>
      {action.kind === 'edit' && current && (
        <button type="button" className="button small" onClick={() => retryAction(queued.id, current.version)}>{s.takeOver}</button>
      )}
      <button type="button" className="button small" onClick={() => removeAction(queued.id)}>{s.discard}</button>
    </div>
  );
}
