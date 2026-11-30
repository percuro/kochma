import { useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useFeedback } from '../components/feedback-context';
import { ArrowDownIcon, ArrowUpIcon, ChevronLeftIcon, PencilIcon, SearchIcon } from '../components/Icons';
import { queryState } from '../components/queryState';
import { useGroupMutation } from '../hooks/useGroupData';
import { useAisles, useProducts } from '../hooks/useKitchen';
import { useT } from '../i18n';
import { errorText } from '../lib/api';
import type { Aisle, Product } from '../lib/types';

/** The departments of the shop in the order they are walked through, and which product is found where. */
export function AislesPage() {
  const s = useT().shopping;
  const aisles = useAisles();
  const products = useProducts();
  const state = queryState([aisles, products], !!aisles.data && !!products.data);
  return (
    <>
      <p className="m-0"><Link className="back" to=".." relative="path"><ChevronLeftIcon />{s.title}</Link></p>
      <h1>{s.aislesTitle}</h1>
      {state ?? (
        <>
          <Aisles aisles={aisles.data!} />
          <Products products={products.data!} aisles={aisles.data!} />
        </>
      )}
    </>
  );
}

function Aisles({ aisles }: { aisles: Aisle[] }) {
  const t = useT();
  const s = t.shopping;
  const { confirm } = useFeedback();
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
      <p className="subtle small">{s.aislesHint}</p>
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
    </section>
  );
}

const SHOWN = 60;

function Products({ products, aisles }: { products: Product[]; aisles: Aisle[] }) {
  const s = useT().shopping;
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<number | null>(null);
  const shown = useMemo(() => {
    const word = search.trim().toLocaleLowerCase();
    return word ? products.filter((product) => product.name.toLocaleLowerCase().includes(word)) : products;
  }, [products, search]);
  return (
    <section className="card">
      <h2 className="mt-0">{s.products}</h2>
      <p className="subtle small">{s.productsHint}</p>
      {products.length === 0 ? <p className="empty">{s.noProducts}</p> : (
        <>
          <label className="search">
            <SearchIcon />
            <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={s.searchProducts} aria-label={s.searchProducts} />
          </label>
          <ul className="list">
            {shown.slice(0, SHOWN).map((product) =>
              editing === product.id ? (
                <ProductEditor key={product.id} product={product} products={products} onClose={() => setEditing(null)} />
              ) : (
                <ProductRow key={product.id} product={product} aisles={aisles} onEdit={() => setEditing(product.id)} />
              ),
            )}
          </ul>
          {shown.length > SHOWN && <p className="subtle small">{s.moreProducts(shown.length - SHOWN)}</p>}
        </>
      )}
    </section>
  );
}

function ProductRow({ product, aisles, onEdit }: { product: Product; aisles: Aisle[]; onEdit: () => void }) {
  const s = useT().shopping;
  const move = useGroupMutation<number | null>('PATCH', () => `/products/${product.id}`, (aisleId) => ({ aisle_id: aisleId }));
  return (
    <li className="row wrap">
      <span className="main">
        <span className="title">{product.name}</span>
        {product.recipes > 0 && <span className="meta">{s.inRecipes(product.recipes)}</span>}
      </span>
      <select className="aisle-select" value={product.aisle_id ?? ''} disabled={move.isPending} aria-label={s.aisleOf(product.name)}
        onChange={(e) => move.mutate(e.target.value === '' ? null : Number(e.target.value))}>
        <option value="">{s.noAisle}</option>
        {aisles.map((aisle) => <option key={aisle.id} value={aisle.id}>{aisle.name}</option>)}
      </select>
      <button type="button" className="icon-button" onClick={onEdit} aria-label={s.editProduct(product.name)}><PencilIcon /></button>
      {move.isError && <p className="error" role="alert">{errorText(move.error)}</p>}
    </li>
  );
}

/** Rename a product, merge it into another name for the same thing, or delete it if nothing uses it. */
function ProductEditor({ product, products, onClose }: { product: Product; products: Product[]; onClose: () => void }) {
  const t = useT();
  const s = t.shopping;
  const { toast } = useFeedback();
  const [name, setName] = useState(product.name);
  const [into, setInto] = useState('');
  const rename = useGroupMutation<string>('PATCH', () => `/products/${product.id}`, (value) => ({ name: value }));
  const merge = useGroupMutation<number>('POST', () => `/products/${product.id}/merge`, (id) => ({ into: id }));
  const remove = useGroupMutation<void>('DELETE', () => `/products/${product.id}`);
  const failed = [rename, merge, remove].find((mutation) => mutation.isError);
  const done = (message: string) => () => {
    toast(message);
    onClose();
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (name.trim() && name.trim() !== product.name) rename.mutate(name.trim(), { onSuccess: done(t.common.saved) });
    else onClose();
  };
  return (
    <li className="row edit-row">
      <form className="form" onSubmit={submit}>
        <label className="field">
          <span>{t.common.name}</span>
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} autoFocus />
        </label>
        <div className="button-row mt-0">
          <button type="submit" className="button primary" disabled={rename.isPending}>{t.common.save}</button>
          <button type="button" className="button" onClick={onClose}>{t.common.cancel}</button>
          <span className="spacer" />
          <button type="button" className="button danger" disabled={remove.isPending} onClick={() => remove.mutate(undefined, { onSuccess: done(t.common.deleted) })}>
            {t.common.delete}
          </button>
        </div>
        <label className="field">
          <span>{s.mergeInto} <span className="hint">{s.mergeHint}</span></span>
          <select value={into} onChange={(e) => setInto(e.target.value)}>
            <option value="">–</option>
            {products.filter((other) => other.id !== product.id).map((other) => <option key={other.id} value={other.id}>{other.name}</option>)}
          </select>
        </label>
        <div className="button-row mt-0">
          <button type="button" className="button" disabled={!into || merge.isPending} onClick={() => merge.mutate(Number(into), { onSuccess: done(s.merged) })}>
            {s.merge}
          </button>
        </div>
        {failed && <p className="error" role="alert">{errorText(failed.error)}</p>}
      </form>
    </li>
  );
}
