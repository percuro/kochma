import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useFeedback } from '../components/feedback-context';
import { ArrowDownIcon, ArrowUpIcon, ChevronLeftIcon, PencilIcon } from '../components/Icons';
import { queryState } from '../components/queryState';
import { useGroupMutation } from '../hooks/useGroupData';
import { useAisles } from '../hooks/useKitchen';
import { useT } from '../i18n';
import { errorText } from '../lib/api';
import type { Aisle } from '../lib/types';

/** The departments of the shop in the order they are walked through, and which product is found where. */
export function AislesPage() {
  const t = useT();
  const s = t.shopping;
  const aisles = useAisles();
  const state = queryState([aisles], !!aisles.data);
  return (
    <>
      <p className="m-0"><Link className="back" to="../../more" relative="path"><ChevronLeftIcon />{t.nav.more}</Link></p>
      <h1>{s.aislesTitle}</h1>
      {state ?? (
        <>
          <Aisles aisles={aisles.data!} />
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
