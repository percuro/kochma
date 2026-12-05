import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useFeedback } from '../components/feedback-context';
import { ArrowDownIcon, ArrowUpIcon, ChevronLeftIcon, PencilIcon } from '../components/Icons';
import { queryState } from '../components/queryState';
import { useGroupMutation } from '../hooks/useGroupData';
import { useLocations } from '../hooks/usePantry';
import { useT } from '../i18n';
import { errorText } from '../lib/api';
import type { StorageLocation } from '../lib/types';

/** The places the pantry is sorted by, in their order; a freezer notes when something went in. */
export function PlacesPage() {
  const t = useT();
  const p = t.pantry;
  const s = t.shopping;
  const { confirm } = useFeedback();
  const places = useLocations();
  const [name, setName] = useState('');
  const [editing, setEditing] = useState<{ id: number; name: string; frozen: boolean } | null>(null);
  const order = useGroupMutation<number[]>('PUT', () => '/locations/order', (ids) => ({ ids }));
  const create = useGroupMutation<string>('POST', () => '/locations', (value) => ({ name: value }));
  const update = useGroupMutation<{ id: number; name: string; frozen: boolean }>('PATCH', ({ id }) => `/locations/${id}`, ({ name: value, frozen }) => ({ name: value, frozen }));
  const remove = useGroupMutation<number>('DELETE', (id) => `/locations/${id}`);
  const failed = [order, create, update, remove].find((mutation) => mutation.isError);
  const list = places.data ?? [];

  const move = (index: number, by: number) => {
    const ids = list.map((place) => place.id);
    [ids[index], ids[index + by]] = [ids[index + by], ids[index]];
    order.mutate(ids);
  };
  const addPlace = (event: FormEvent) => {
    event.preventDefault();
    if (name.trim()) create.mutate(name.trim(), { onSuccess: () => setName('') });
  };
  const save = (event: FormEvent) => {
    event.preventDefault();
    if (editing?.name.trim()) update.mutate({ ...editing, name: editing.name.trim() }, { onSuccess: () => setEditing(null) });
  };
  const askRemove = async (place: StorageLocation) => {
    if (await confirm(p.confirmRemovePlace(place.name), { confirmLabel: s.remove, danger: true })) remove.mutate(place.id, { onSuccess: () => setEditing(null) });
  };

  return (
    <>
      <p className="m-0"><Link className="back" to="../../more" relative="path"><ChevronLeftIcon />{t.nav.more}</Link></p>
      <h1>{p.places}</h1>
      {queryState([places], !!places.data) ?? (
        <section className="card">
          <p className="subtle small mt-0">{p.placesHint}</p>
          <ol className="list">
            {list.map((place, index) => (
              <li key={place.id} className="row wrap">
                {editing?.id === place.id ? (
                  <form className="form grow" onSubmit={save}>
                    <input value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} maxLength={60} aria-label={p.placeName} autoFocus />
                    <label className="check">
                      <input type="checkbox" checked={editing.frozen} onChange={(e) => setEditing({ ...editing, frozen: e.target.checked })} />{p.freezer}
                    </label>
                    <div className="button-row mt-0">
                      <button type="submit" className="button small primary">{t.common.save}</button>
                      <button type="button" className="button small" onClick={() => setEditing(null)}>{t.common.cancel}</button>
                      <span className="spacer" />
                      <button type="button" className="button small danger" onClick={() => void askRemove(place)}>{s.remove}</button>
                    </div>
                  </form>
                ) : (
                  <>
                    <span className="main"><span className="title">{place.name}</span></span>
                    <button type="button" className="icon-button" disabled={index === 0 || order.isPending} onClick={() => move(index, -1)} aria-label={s.moveUp(place.name)}><ArrowUpIcon /></button>
                    <button type="button" className="icon-button" disabled={index === list.length - 1 || order.isPending} onClick={() => move(index, 1)} aria-label={s.moveDown(place.name)}><ArrowDownIcon /></button>
                    <button type="button" className="icon-button" onClick={() => setEditing({ id: place.id, name: place.name, frozen: place.frozen })} aria-label={p.editPlace(place.name)}><PencilIcon /></button>
                  </>
                )}
              </li>
            ))}
          </ol>
          <form className="add-row mt-1" onSubmit={addPlace}>
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder={p.newPlace} aria-label={p.newPlace} />
            <button type="submit" className="button" disabled={!name.trim() || create.isPending}>{s.add}</button>
          </form>
          {failed && <p className="error" role="alert">{errorText(failed.error)}</p>}
        </section>
      )}
    </>
  );
}
