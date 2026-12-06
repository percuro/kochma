import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeftIcon, PencilIcon, PlusIcon, RepeatIcon } from '../components/Icons';
import { queryState } from '../components/queryState';
import { useFormat } from '../hooks/useFormat';
import { useGroupMutation } from '../hooks/useGroupData';
import { useStaples } from '../hooks/useKitchen';
import { useT } from '../i18n';
import { errorText } from '../lib/api';
import { intlLocale } from '../lib/format';
import { ingredientLine } from '../lib/recipes';
import { INTERVALS, intervalsWith } from '../lib/stores';
import type { Staple } from '../lib/types';

/**
 * What the household buys regularly: milk every week, coffee every four. On its day the line goes
 * on the shopping list by itself, unless it is waiting there already.
 */
export function StaplesPage() {
  const t = useT();
  const s = t.shopping;
  const staples = useStaples();
  const [text, setText] = useState('');
  const [every, setEvery] = useState(INTERVALS[0]);
  const [editing, setEditing] = useState<number | null>(null);
  const create = useGroupMutation<{ text: string; every_days: number }>('POST', () => '/staples', (vars) => vars);
  const add = (event: FormEvent) => {
    event.preventDefault();
    if (text.trim()) create.mutate({ text: text.trim(), every_days: every }, { onSuccess: () => setText('') });
  };
  const state = queryState([staples], !!staples.data);
  return (
    <>
      <p className="m-0"><Link className="back" to="../../more" relative="path"><ChevronLeftIcon />{t.nav.more}</Link></p>
      <h1>{s.staplesTitle}</h1>
      <p className="subtle">{s.staplesHint}</p>
      <form className="add-row" onSubmit={add}>
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder={s.placeholder} aria-label={s.stapleWhat}
          maxLength={300} autoComplete="off" enterKeyHint="done" />
        <select className="interval" value={every} onChange={(e) => setEvery(Number(e.target.value))} aria-label={s.howOften}>
          {INTERVALS.map((days) => <option key={days} value={days}>{s.every(days)}</option>)}
        </select>
        <button type="submit" className="button primary icon" disabled={!text.trim() || create.isPending} aria-label={s.add} title={s.add}><PlusIcon /></button>
      </form>
      {create.isError && <p className="error" role="alert">{errorText(create.error)}</p>}
      {create.isSuccess && !text && <p className="notice ok" role="status">{s.stapleListed}</p>}
      {state ?? (staples.data!.length === 0 ? (
        <div className="card soon">
          <RepeatIcon />
          <p className="m-0">{s.staplesEmpty}</p>
        </div>
      ) : (
        <ul className="list card" aria-label={s.staplesTitle}>
          {staples.data!.map((staple) =>
            editing === staple.id
              ? <EditStaple key={staple.id} staple={staple} onClose={() => setEditing(null)} />
              : <StapleRow key={staple.id} staple={staple} onEdit={() => setEditing(staple.id)} />,
          )}
        </ul>
      ))}
    </>
  );
}

function useLine(staple: Staple): string {
  const format = useFormat();
  return ingredientLine(staple, intlLocale(format.lang));
}

function StapleRow({ staple, onEdit }: { staple: Staple; onEdit: () => void }) {
  const s = useT().shopping;
  const format = useFormat();
  const line = useLine(staple);
  return (
    <li className="row">
      <span className="main">
        <span className="title">{line}</span>
        <span className="meta">{staple.paused ? `${s.every(staple.every_days)} · ${s.paused}` : `${s.every(staple.every_days)} · ${s.nextOn(format.shortDate(staple.next_on, 0))}`}</span>
      </span>
      <button type="button" className="icon-button" onClick={onEdit} aria-label={s.editItem(line)}><PencilIcon /></button>
    </li>
  );
}

/** How often, a pause (holidays), or not at all any more. What it buys is changed by adding it again. */
function EditStaple({ staple, onClose }: { staple: Staple; onClose: () => void }) {
  const t = useT();
  const s = t.shopping;
  const line = useLine(staple);
  const change = useGroupMutation<{ every_days?: number; paused?: boolean }>('PATCH', () => `/staples/${staple.id}`, (vars) => vars);
  const remove = useGroupMutation<void>('DELETE', () => `/staples/${staple.id}`);
  const failed = [change, remove].find((mutation) => mutation.isError);
  const busy = change.isPending || remove.isPending;
  return (
    <li className="row edit-row">
      <div className="form">
        <label className="field">
          <span>{s.howOftenOf(line)}</span>
          <select value={staple.every_days} disabled={busy} onChange={(e) => change.mutate({ every_days: Number(e.target.value) })}>
            {intervalsWith(staple.every_days).map((days) => <option key={days} value={days}>{s.every(days)}</option>)}
          </select>
        </label>
        {failed && <p className="error" role="alert">{errorText(failed.error)}</p>}
        <div className="button-row mt-0">
          <button type="button" className="button primary" onClick={onClose}>{t.common.close}</button>
          <button type="button" className="button" disabled={busy} onClick={() => change.mutate({ paused: !staple.paused })}>{staple.paused ? s.resume : s.pause}</button>
          <span className="spacer" />
          <button type="button" className="button danger" disabled={busy} onClick={() => remove.mutate()}>{s.remove}</button>
        </div>
      </div>
    </li>
  );
}
