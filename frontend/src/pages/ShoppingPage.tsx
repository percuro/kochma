import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { HomeScreenHint } from '../components/HomeScreenHint';
import { BasketIcon, ChevronRightIcon, PencilIcon } from '../components/Icons';
import { PrintButton } from '../components/PrintButton';
import { queryState } from '../components/queryState';
import { ShoppingEntry } from '../components/ShoppingEntry';
import { Tick } from '../components/Tick';
import { useFormat } from '../hooks/useFormat';
import { groupKey, useGroupId, useGroupQuery, useParts } from '../hooks/useGroupData';
import { useMoney } from '../hooks/useMoney';
import { useAisles, useShopping, useStaples, useStores } from '../hooks/useKitchen';
import { useDemo } from '../hooks/useMeta';
import { useOnline } from '../hooks/useOnline';
import { PHOTO_TYPES, useProductPhoto } from '../hooks/useProductPhoto';
import { useWakeLock } from '../hooks/useWakeLock';
import { ProductPicture } from '../components/ProductPicture';
import { useT } from '../i18n';
import { apiFetch, errorText } from '../lib/api';
import { intlLocale } from '../lib/format';
import { inCart } from '../lib/pantry';
import { parseFraction } from '../lib/fraction';
import { amountText, ingredientLine, productName } from '../lib/recipes';
import { actionError, isLocal, removeAction, retryAction, type QueuedAction, type ShoppingAction } from '../lib/shopping-outbox';
import { byAisle, intervalsWith, readStore, writeStore } from '../lib/stores';
import type { Aisle, ListCost, ShoppingItem, ShoppingList } from '../lib/types';

/** While the list is open, it follows what the other person ticks in the next aisle. */
const REFRESH_MS = 5_000;
/** A line just ticked stays where it was for a moment, so the list does not move under the thumb. */
const SETTLE_MS = 1_500;
/** Nothing ticked for this long: no longer in the shop, and the screen may go dark again. */
const SHOPPING_MS = 10 * 60_000;

export function ShoppingPage() {
  const t = useT();
  const s = t.shopping;
  const { query, items, act: send, online, waiting, refused } = useShopping();
  const aisles = useAisles();
  const gid = useGroupId();
  // The shop the person stands in: its own way through the aisles. Chosen per device, sorted here
  const stores = useStores();
  const [storeId, setStoreId] = useState(() => readStore(gid));
  const store = stores.data?.find((item) => item.id === storeId) ?? null;
  const choose = (id: number) => {
    const next = id === storeId ? null : id;
    setStoreId(next);
    writeStore(gid, next);
  };
  const parts = useParts();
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
  // Someone is in the shop: from the first tick on the screen stays on, and what is read at home is out of the way
  const [ticked, setTicked] = useState(0);
  useEffect(() => {
    if (!ticked) return undefined;
    const timer = setTimeout(() => setTicked(0), SHOPPING_MS);
    return () => clearTimeout(timer);
  }, [ticked]);
  const inShop = ticked > 0;
  useWakeLock(inShop);

  const act = (action: ShoppingAction) => {
    if (action.kind === 'check') {
      settle(action.itemId, action.checked);
      if (action.checked) setTicked((n) => n + 1);
    }
    send(action);
  };

  const open = useMemo(() => (items ?? []).filter((item) => !item.checked || settling.has(item.id)), [items, settling]);
  const done = useMemo(() => (items ?? []).filter((item) => item.checked && !settling.has(item.id)), [items, settling]);
  const cart = useMemo(() => (parts.pantry ? inCart(items ?? []).length : 0), [items, parts.pantry]);
  const onList = useMemo(() => new Set((items ?? []).filter((item) => !item.checked).map((item) => item.product.id)), [items]);
  const groups = useMemo(
    () => byAisle(open, aisles.data ?? [], s.noAisle, store, store ? s.notAt(store.name) : ''),
    [open, aisles.data, s, store],
  );

  const state = queryState([query], !!items);
  return (
    <>
      <h1>{s.title}</h1>
      <HomeScreenHint />
      <ShoppingEntry onList={onList} add={(line) => act({ kind: 'add', text: line })} />
      {!!stores.data?.length && (
        <div className="chips scroll" role="group" aria-label={s.storeChoice}>
          {stores.data.map((item) => (
            <button key={item.id} type="button" className="chip" aria-pressed={item.id === store?.id} onClick={() => choose(item.id)}>{item.name}</button>
          ))}
        </div>
      )}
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
          {/* One block, so that paper can set the aisles in two columns */}
          <div className="aisles">
            {groups.map((group) => (
              <section key={group.key} aria-label={group.title ?? s.title} className="aisle">
                {group.title && <h2 className="label">{group.title}</h2>}
                <ul className="group lines">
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
          </div>
          {parts.costs && !inShop && <OpenCost open={open} list={query.data} />}
          {cart > 0 && (
            <div className="cart-bar" role="status">
              <BasketIcon />
              <span>{open.length === 0 && done.length > 0 ? `${s.allDone} ${t.pantry.inCartShort(cart)}` : t.pantry.inCartShort(cart)}</span>
              <Link className="button small quiet" to="put-away">{t.pantry.putAwayShort}<ChevronRightIcon /></Link>
            </div>
          )}
          {done.length > 0 && (
            <section aria-label={s.done} className="no-print">
              <div className="head-row done-head">
                <h2 className="label">{s.doneCount(done.length)}</h2>
                <button type="button" className="button small" onClick={() => act({ kind: 'clear' })}>{s.clear}</button>
              </div>
              <ul className="group lines">
                {done.map((item) => <ItemRow key={item.id} item={item} act={act} />)}
              </ul>
            </section>
          )}
          {open.length > 0 && !inShop && <p className="print-link"><PrintButton /></p>}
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
      <label className={item.checked ? 'main-row check-row done' : 'main-row check-row'}>
        <Tick checked={item.checked} disabled={local} onChange={(checked) => act({ kind: 'check', itemId: item.id, checked })} />
        <ProductPicture name={item.product.name} picture={item.picture} size="small" />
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
  // Bought regularly: the product goes on the list by itself. Only with a connection
  const staples = useStaples();
  const staple = staples.data?.find((entry) => entry.product.id === item.product.id);
  const before = staple?.every_days ?? null;
  const [every, setEvery] = useState<number | null | undefined>(undefined);
  const wanted = every === undefined ? before : every;
  const regular = useMutation({
    mutationFn: (line: string) =>
      wanted === null
        ? apiFetch(`/v1/groups/${gid}/staples/${staple!.id}`, { method: 'DELETE' })
        : apiFetch(`/v1/groups/${gid}/staples`, { method: 'POST', body: JSON.stringify({ item_id: item.id, text: line, every_days: wanted }) }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: groupKey(gid) }),
  });
  // The aisle belongs to the product, so it is remembered for the next time it is on the list
  const move = useMutation({
    mutationFn: (aisleId: number | null) =>
      apiFetch(`/v1/groups/${gid}/products/${item.product.id}`, { method: 'PATCH', body: JSON.stringify({ aisle_id: aisleId }) }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: groupKey(gid) }),
  });
  // "This one": a photo for whoever goes shopping. It belongs to the product and is there the next time too
  const online = useOnline();
  const demo = useDemo();
  const photo = useProductPhoto(item.product.id);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const line = text.trim();
    if (!line) return;
    const aisleId = aisle === '' ? null : Number(aisle);
    try {
      if (aisleId !== item.aisle_id) await move.mutateAsync(aisleId);
      if (staples.data && wanted !== before) await regular.mutateAsync(line);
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
        {staples.data && (
          <label className="field">
            <span>{s.regular}</span>
            <select value={wanted ?? ''} onChange={(e) => setEvery(e.target.value === '' ? null : Number(e.target.value))}>
              <option value="">{s.never}</option>
              {intervalsWith(before).map((days) => <option key={days} value={days}>{s.every(days)}</option>)}
            </select>
          </label>
        )}
        {online && !demo && (
          <div className="picture-row">
            {item.picture?.photo && <ProductPicture name={item.product.name} picture={item.picture} size="large" />}
            <label className="field">
              <span>{item.picture?.photo ? s.otherPhoto : s.photo}</span>
              <input type="file" accept={PHOTO_TYPES} onChange={photo.pick} disabled={photo.isPending} />
              <span className="hint">{s.photoHint}</span>
            </label>
          </div>
        )}
        {photo.isError && <p className="error" role="alert">{errorText(photo.error)}</p>}
        {move.isError && <p className="error" role="alert">{errorText(move.error)}</p>}
        {regular.isError && <p className="error" role="alert">{errorText(regular.error)}</p>}
        <div className="button-row mt-0">
          <button type="submit" className="button primary" disabled={move.isPending || regular.isPending}>{t.common.save}</button>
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

/**
 * What is still to buy will cost about this much, by the last price of each product. Said only
 * where a line has a price; lines added on the device since are counted once the server has them.
 */
function OpenCost({ open, list }: { open: ShoppingItem[]; list: ShoppingList | undefined }) {
  const c = useT().cost;
  const money = useMoney();
  const cost = useGroupQuery<ListCost>('/shopping/cost');
  const { refetch } = cost;
  // The list changed (someone added or ticked something): its prices are asked for again. A poll
  // that brings the same list keeps the same object (structural sharing), so it asks nothing.
  const seen = useRef(list);
  useEffect(() => {
    if (seen.current === list) return;
    seen.current = list;
    void refetch();
  }, [list, refetch]);
  const prices = useMemo(() => new Map((cost.data?.items ?? []).map((item) => [item.item_id, item.cents])), [cost.data]);
  const priced = open.filter((item) => prices.has(item.id));
  if (priced.length === 0) return null;
  const sum = priced.reduce((total, item) => total + prices.get(item.id)!, 0);
  return (
    <p className="list-cost subtle small no-print">
      {c.listOpen(money.format(sum))}
      {priced.length < open.length && ` · ${c.listPartly(priced.length, open.length)}`}
    </p>
  );
}
