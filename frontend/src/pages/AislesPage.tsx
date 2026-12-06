import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useFeedback } from '../components/feedback-context';
import { ArrowDownIcon, ArrowUpIcon, ChevronLeftIcon, PencilIcon } from '../components/Icons';
import { queryState } from '../components/queryState';
import { useGroupMutation } from '../hooks/useGroupData';
import { useAisles, useStores } from '../hooks/useKitchen';
import { useT } from '../i18n';
import { errorText } from '../lib/api';
import type { Aisle, Store } from '../lib/types';

/**
 * The shops of the household and the departments in the order they are walked through: one order
 * for the household, and for each shop its own, with what it does not have left out.
 */
export function AislesPage() {
  const t = useT();
  const s = t.shopping;
  const aisles = useAisles();
  const stores = useStores();
  const state = queryState([aisles, stores], !!aisles.data && !!stores.data);
  return (
    <>
      <p className="m-0"><Link className="back" to="../../more" relative="path"><ChevronLeftIcon />{t.nav.more}</Link></p>
      <h1>{s.aislesTitle}</h1>
      {state ?? (
        <>
          <Stores stores={stores.data!} />
          <Aisles aisles={aisles.data!} stores={stores.data!} />
          <section className="card">
            <h2 className="mt-0">{s.products}</h2>
            <p className="subtle small">{s.productsHint}</p>
            <Link className="button small" to="../../household/kitchen" relative="path">{t.group.kitchenLink}</Link>
          </section>
        </>
      )}
    </>
  );
}

/** The shops: add, rename, remove. Their order of the aisles is set below. */
function Stores({ stores }: { stores: Store[] }) {
  const t = useT();
  const s = t.shopping;
  const { confirm } = useFeedback();
  const [name, setName] = useState('');
  const [renaming, setRenaming] = useState<{ id: number; name: string } | null>(null);
  const create = useGroupMutation<string>('POST', () => '/stores', (value) => ({ name: value }));
  const rename = useGroupMutation<{ id: number; name: string }>('PATCH', ({ id }) => `/stores/${id}`, ({ name: value }) => ({ name: value }));
  const remove = useGroupMutation<number>('DELETE', (id) => `/stores/${id}`);
  const failed = [create, rename, remove].find((mutation) => mutation.isError);

  const add = (event: FormEvent) => {
    event.preventDefault();
    if (name.trim()) create.mutate(name.trim(), { onSuccess: () => setName('') });
  };
  const saveName = (event: FormEvent) => {
    event.preventDefault();
    if (renaming?.name.trim()) rename.mutate({ id: renaming.id, name: renaming.name.trim() }, { onSuccess: () => setRenaming(null) });
  };
  const askRemove = async (store: Store) => {
    if (await confirm(s.confirmRemoveStore(store.name), { confirmLabel: s.remove, danger: true })) remove.mutate(store.id, { onSuccess: () => setRenaming(null) });
  };

  return (
    <section className="card">
      <h2 className="mt-0">{s.stores}</h2>
      <p className="subtle small">{s.storesHint}</p>
      {stores.length > 0 && (
        <ul className="list" aria-label={s.stores}>
          {stores.map((store) => (
            <li key={store.id} className="row wrap">
              {renaming?.id === store.id ? (
                <form className="add-row grow" onSubmit={saveName}>
                  <input value={renaming.name} onChange={(e) => setRenaming({ id: store.id, name: e.target.value })} maxLength={60}
                    aria-label={s.storeName} autoFocus />
                  <button type="submit" className="button small primary">{t.common.save}</button>
                  <button type="button" className="button small" onClick={() => setRenaming(null)}>{t.common.cancel}</button>
                  <button type="button" className="button small danger" onClick={() => void askRemove(store)}>{s.remove}</button>
                </form>
              ) : (
                <>
                  <span className="main"><span className="title">{store.name}</span></span>
                  <button type="button" className="icon-button" onClick={() => setRenaming({ id: store.id, name: store.name })}
                    aria-label={s.editAisle(store.name)}><PencilIcon /></button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      <form className="add-row mt-1" onSubmit={add}>
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder={s.newStore} aria-label={s.newStore} />
        <button type="submit" className="button" disabled={!name.trim() || create.isPending}>{s.add}</button>
      </form>
      {failed && <p className="error" role="alert">{errorText(failed.error)}</p>}
    </section>
  );
}

/** The way through one store: every aisle, moved up and down, unticked where the store does not have it. */
function StoreOrder({ store, aisles }: { store: Store; aisles: Aisle[] }) {
  const s = useT().shopping;
  const names = new Map(aisles.map((aisle) => [aisle.id, aisle.name]));
  const order = store.aisles.filter((item) => names.has(item.aisle_id));
  const save = useGroupMutation<Store['aisles']>('PUT', () => `/stores/${store.id}/aisles`, (items) => ({ aisles: items }));
  const move = (index: number, by: number) => {
    const next = [...order];
    [next[index], next[index + by]] = [next[index + by], next[index]];
    save.mutate(next);
  };
  const toggle = (index: number) => save.mutate(order.map((item, at) => (at === index ? { ...item, hidden: !item.hidden } : item)));
  return (
    <>
      <p className="subtle small">{s.storeOrderHint(store.name)}</p>
      <ol className="list" aria-label={s.orderOf(store.name)}>
        {order.map((item, index) => {
          const name = names.get(item.aisle_id)!;
          return (
            <li key={item.aisle_id} className="row">
              <label className="store-aisle main-row">
                <input type="checkbox" checked={!item.hidden} disabled={save.isPending} onChange={() => toggle(index)} />
                <span className="main">
                  <span className="title">{name}</span>
                  {item.hidden && <span className="meta">{s.notHere}</span>}
                </span>
              </label>
              <button type="button" className="icon-button" disabled={index === 0 || save.isPending} onClick={() => move(index, -1)}
                aria-label={s.moveUp(name)}><ArrowUpIcon /></button>
              <button type="button" className="icon-button" disabled={index === order.length - 1 || save.isPending} onClick={() => move(index, 1)}
                aria-label={s.moveDown(name)}><ArrowDownIcon /></button>
            </li>
          );
        })}
      </ol>
      {save.isError && <p className="error" role="alert">{errorText(save.error)}</p>}
    </>
  );
}

function Aisles({ aisles, stores }: { aisles: Aisle[]; stores: Store[] }) {
  const t = useT();
  const s = t.shopping;
  const { confirm } = useFeedback();
  // Whose order is shown: the household's (null), or the way through one store
  const [storeId, setStoreId] = useState<number | null>(null);
  const store = stores.find((item) => item.id === storeId) ?? null;
  const [name, setName] = useState('');
  const [renaming, setRenaming] = useState<{ id: number; name: string } | null>(null);
  const order = useGroupMutation<number[]>('PUT', () => '/aisles/order', (ids) => ({ ids }));
  const create = useGroupMutation<string>('POST', () => '/aisles', (value) => ({ name: value }));
  const rename = useGroupMutation<{ id: number; name: string }>('PATCH', ({ id }) => `/aisles/${id}`, ({ name: value }) => ({ name: value }));
  const remove = useGroupMutation<number>('DELETE', (id) => `/aisles/${id}`);
  const failed = [order, create, rename, remove].find((mutation) => mutation.isError);

  const move = (index: number, by: number) => {
    const ids = aisles.map((aisle) => aisle.id);
    [ids[index], ids[index + by]] = [ids[index + by], ids[index]];
    order.mutate(ids);
  };
  const add = (event: FormEvent) => {
    event.preventDefault();
    if (name.trim()) create.mutate(name.trim(), { onSuccess: () => setName('') });
  };
  const saveName = (event: FormEvent) => {
    event.preventDefault();
    if (renaming?.name.trim()) rename.mutate({ id: renaming.id, name: renaming.name.trim() }, { onSuccess: () => setRenaming(null) });
  };
  const askRemove = async (aisle: Aisle) => {
    if (await confirm(s.confirmRemoveAisle(aisle.name), { confirmLabel: s.remove, danger: true })) remove.mutate(aisle.id);
  };

  return (
    <section className="card">
      <h2 className="mt-0">{s.aisles}</h2>
      {stores.length > 0 && (
        <div className="chips" role="group" aria-label={s.orderFor}>
          <button type="button" className="chip" aria-pressed={store === null} onClick={() => setStoreId(null)}>{s.everyStore}</button>
          {stores.map((item) => (
            <button key={item.id} type="button" className="chip" aria-pressed={item.id === store?.id} onClick={() => setStoreId(item.id)}>{item.name}</button>
          ))}
        </div>
      )}
      {store ? <StoreOrder store={store} aisles={aisles} /> : (
        <>
          <p className="subtle small">{stores.length > 0 ? s.aislesHintStores : s.aislesHint}</p>
          <ol className="list">
            {aisles.map((aisle, index) => (
              <li key={aisle.id} className="row wrap">
                {renaming?.id === aisle.id ? (
                  <form className="add-row grow" onSubmit={saveName}>
                    <input value={renaming.name} onChange={(e) => setRenaming({ id: aisle.id, name: e.target.value })} maxLength={60}
                      aria-label={s.aisleName} autoFocus />
                    <button type="submit" className="button small primary">{t.common.save}</button>
                    <button type="button" className="button small" onClick={() => setRenaming(null)}>{t.common.cancel}</button>
                    <button type="button" className="button small danger" onClick={() => void askRemove(aisle)}>{s.remove}</button>
                  </form>
                ) : (
                  <>
                    <span className="main"><span className="title">{aisle.name}</span></span>
                    <button type="button" className="icon-button" disabled={index === 0 || order.isPending} onClick={() => move(index, -1)}
                      aria-label={s.moveUp(aisle.name)}><ArrowUpIcon /></button>
                    <button type="button" className="icon-button" disabled={index === aisles.length - 1 || order.isPending} onClick={() => move(index, 1)}
                      aria-label={s.moveDown(aisle.name)}><ArrowDownIcon /></button>
                    <button type="button" className="icon-button" onClick={() => setRenaming({ id: aisle.id, name: aisle.name })}
                      aria-label={s.editAisle(aisle.name)}><PencilIcon /></button>
                  </>
                )}
              </li>
            ))}
          </ol>
          <form className="add-row mt-1" onSubmit={add}>
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder={s.newAisle} aria-label={s.newAisle} />
            <button type="submit" className="button" disabled={!name.trim() || create.isPending}>{s.add}</button>
          </form>
          {failed && <p className="error" role="alert">{errorText(failed.error)}</p>}
        </>
      )}
    </section>
  );
}
