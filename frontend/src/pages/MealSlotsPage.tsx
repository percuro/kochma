import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useFeedback } from '../components/feedback-context';
import { ArrowDownIcon, ArrowUpIcon, ChevronLeftIcon, PencilIcon } from '../components/Icons';
import { queryState } from '../components/queryState';
import { useGroupMutation } from '../hooks/useGroupData';
import { useMealSlots } from '../hooks/usePlan';
import { useT } from '../i18n';
import { errorText } from '../lib/api';
import type { MealKind, MealSlot } from '../lib/types';

const KINDS: MealKind[] = ['breakfast', 'main', 'snack'];

/** The meals of a day, in their order: breakfast, lunch, a snack, whatever the household plans.
 * What a meal is (breakfast, main meal, snack) decides which recipes the plan offers first. */
export function MealSlotsPage() {
  const t = useT();
  const p = t.plan;
  const s = t.shopping;
  const { confirm } = useFeedback();
  const slots = useMealSlots();
  const [name, setName] = useState('');
  const [kind, setKind] = useState('');
  const [editing, setEditing] = useState<{ id: number; name: string } | null>(null);
  const order = useGroupMutation<number[]>('PUT', () => '/meal-slots/order', (ids) => ({ ids }));
  const create = useGroupMutation<{ name: string; kind: string }>('POST', () => '/meal-slots', (value) => ({ name: value.name, kind: value.kind || null }));
  const rename = useGroupMutation<{ id: number; name: string }>('PATCH', ({ id }) => `/meal-slots/${id}`, ({ name: value }) => ({ name: value }));
  const retype = useGroupMutation<{ id: number; kind: string }>('PATCH', ({ id }) => `/meal-slots/${id}`, ({ kind: value }) => ({ kind: value || null }));
  const remove = useGroupMutation<number>('DELETE', (id) => `/meal-slots/${id}`);
  const failed = [order, create, rename, retype, remove].find((mutation) => mutation.isError);
  const list = slots.data ?? [];

  const move = (index: number, by: number) => {
    const ids = list.map((slot) => slot.id);
    [ids[index], ids[index + by]] = [ids[index + by], ids[index]];
    order.mutate(ids);
  };
  const add = (event: FormEvent) => {
    event.preventDefault();
    if (name.trim()) create.mutate({ name: name.trim(), kind }, { onSuccess: () => { setName(''); setKind(''); } });
  };
  const save = (event: FormEvent) => {
    event.preventDefault();
    if (editing?.name.trim()) rename.mutate({ ...editing, name: editing.name.trim() }, { onSuccess: () => setEditing(null) });
  };
  const askRemove = async (slot: MealSlot) => {
    if (await confirm(p.confirmRemoveMeal(slot.name), { confirmLabel: s.remove, danger: true })) remove.mutate(slot.id, { onSuccess: () => setEditing(null) });
  };

  return (
    <>
      <p className="m-0"><Link className="back" to="../../more" relative="path"><ChevronLeftIcon />{t.nav.more}</Link></p>
      <h1>{p.meals}</h1>
      {queryState([slots], !!slots.data) ?? (
        <section className="card">
          <p className="subtle small mt-0">{p.mealsHint}</p>
          <ol className="list">
            {list.map((slot, index) => (
              <li key={slot.id} className="row wrap">
                {editing?.id === slot.id ? (
                  <form className="form grow" onSubmit={save}>
                    <input value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} maxLength={60} aria-label={p.mealName} autoFocus />
                    <div className="button-row mt-0">
                      <button type="submit" className="button small primary">{t.common.save}</button>
                      <button type="button" className="button small" onClick={() => setEditing(null)}>{t.common.cancel}</button>
                      <span className="spacer" />
                      <button type="button" className="button small danger" onClick={() => void askRemove(slot)}>{s.remove}</button>
                    </div>
                  </form>
                ) : (
                  <>
                    <span className="main"><span className="title">{slot.name}</span></span>
                    <select value={slot.kind ?? ''} aria-label={p.kindOf(slot.name)} disabled={retype.isPending}
                      onChange={(e) => retype.mutate({ id: slot.id, kind: e.target.value })}>
                      {KINDS.map((item) => <option key={item} value={item}>{p.kinds[item]}</option>)}
                      <option value="">{p.kinds.other}</option>
                    </select>
                    <button type="button" className="icon-button" disabled={index === 0 || order.isPending} onClick={() => move(index, -1)} aria-label={s.moveUp(slot.name)}><ArrowUpIcon /></button>
                    <button type="button" className="icon-button" disabled={index === list.length - 1 || order.isPending} onClick={() => move(index, 1)} aria-label={s.moveDown(slot.name)}><ArrowDownIcon /></button>
                    <button type="button" className="icon-button" onClick={() => setEditing({ id: slot.id, name: slot.name })} aria-label={p.editMeal(slot.name)}><PencilIcon /></button>
                  </>
                )}
              </li>
            ))}
          </ol>
          <form className="add-row mt-1" onSubmit={add}>
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} placeholder={p.newMeal} aria-label={p.newMeal} />
            <select value={kind} onChange={(e) => setKind(e.target.value)} aria-label={p.kind}>
              {KINDS.map((item) => <option key={item} value={item}>{p.kinds[item]}</option>)}
              <option value="">{p.kinds.other}</option>
            </select>
            <button type="submit" className="button" disabled={!name.trim() || create.isPending}>{s.add}</button>
          </form>
          {failed && <p className="error" role="alert">{errorText(failed.error)}</p>}
        </section>
      )}
    </>
  );
}
