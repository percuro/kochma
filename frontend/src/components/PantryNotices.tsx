import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useFeedback } from './feedback-context';
import { useFormat } from '../hooks/useFormat';
import { groupKey, useGroupId } from '../hooks/useGroupData';
import { useBook, useLastBooking, usePantryQueue } from '../hooks/usePantry';
import { useT } from '../i18n';
import { apiFetch, errorText } from '../lib/api';
import { isErrorDetail } from '../lib/errors';
import { parseFraction } from '../lib/fraction';
import { intlLocale } from '../lib/format';
import { isAmount, stockText } from '../lib/pantry';
import { bookingError, removeBooking, retryBooking, setLastBooking, type PantryAction, type QueuedBooking } from '../lib/pantry-outbox';
import type { Pantry } from '../lib/types';

/**
 * What became of the person's bookings: the last one with "undo" and what was missing, and
 * every one the server refused, with what it needs to go through (an answer, a newer count).
 */
export function PantryNotices() {
  const gid = useGroupId();
  const queue = usePantryQueue(gid);
  const refused = queue.filter((q) => q.error);
  return (
    <>
      <LastBooking />
      {refused.map((queued) => <Refused key={queued.id} queued={queued} />)}
    </>
  );
}

function LastBooking() {
  const p = useT().pantry;
  const gid = useGroupId();
  const format = useFormat();
  const { toast } = useFeedback();
  const book = useBook();
  const last = useLastBooking(gid);
  if (!last) return null;
  const locale = intlLocale(format.lang);
  const short = last.short.map((item) => `${stockText(parseFraction(item.amount), item.unit, locale, p.pieces)} ${item.name}`).join(', ');
  const undo = () => {
    book({ kind: 'undo', batch: last.batch });
    setLastBooking(null);
    toast(p.undone);
  };
  return (
    <div className={short ? 'notice warn-box' : 'notice ok'} role="status">
      <p>{p.booked} {short && p.short(short)}</p>
      <button type="button" className="button small" onClick={undo}>{p.undo}</button>
    </div>
  );
}

/** The product, recipe line or shopping line the server asked about, for the question. */
function subject(action: PantryAction, params: Record<string, unknown>): string {
  if (typeof params.product === 'string') return params.product;
  if (action.kind === 'purchase' && action.text) return action.text;
  return '';
}

function Refused({ queued }: { queued: QueuedBooking }) {
  const t = useT();
  const p = t.pantry;
  const gid = useGroupId();
  const queryClient = useQueryClient();
  const [answer, setAnswer] = useState('');
  const [failed, setFailed] = useState<unknown>(null);
  const error = bookingError(queued);
  const action = queued.action;
  const params = isErrorDetail(error?.detail) ? error.detail.params ?? {} : {};
  const code = error?.code;
  const name = subject(action, params);
  const what = name ? `„${name}“` : p.aBooking;

  // The answer goes where the server asked: the booking itself, or the one line of it
  const withAnswer = (field: 'per_unit' | 'amount'): Partial<PantryAction> | null => {
    const value = answer.trim();
    if (action.kind === 'putAway') {
      const item = Number(params.item_id);
      return { lines: action.lines.map((line) => (line.item_id === item ? { ...line, [field]: value } : line)) };
    }
    if (action.kind === 'cooked') {
      const product = Number(params.product_id);
      return { used: action.used.map((line) => (line.product_id === product ? { ...line, [field]: value } : line)) };
    }
    if (field === 'amount' && action.kind === 'purchase' && action.text) return { text: `${value} ${action.text}` };
    return { [field]: value } as Partial<PantryAction>;
  };

  const presenceOnly = async () => {
    try {
      await apiFetch(`/v1/groups/${gid}/products/${Number(params.product_id)}`, { method: 'PATCH', body: JSON.stringify({ presence_only: true }) });
      void queryClient.invalidateQueries({ queryKey: groupKey(gid) });
      retryBooking(queued.id);
    } catch (problem) {
      setFailed(problem);
    }
  };

  const current = queryClient.getQueryData<Pantry>([...groupKey(gid), '/pantry'])?.products.find(
    (product) => action.kind === 'count' && product.product.id === action.product_id,
  );

  return (
    <div className="notice error-box" role="alert">
      <p>{p.refused(what)} {error ? errorText(error) : ''}</p>
      {(code === 'unit_unknown' || code === 'amount_needed') && (
        <form className="add-row" onSubmit={(event) => {
          event.preventDefault();
          const change = isAmount(answer) ? withAnswer(code === 'unit_unknown' ? 'per_unit' : 'amount') : null;
          if (change) retryBooking(queued.id, change);
        }}>
          <input value={answer} onChange={(e) => setAnswer(e.target.value)} inputMode="decimal"
            aria-label={code === 'unit_unknown' ? p.perUnit(String(params.unit ?? p.pieces), name) : p.howMuch(name)}
            placeholder={code === 'unit_unknown' ? String(params.stock_unit ?? p.pieces) : p.amount} />
          <button type="submit" className="button small primary" disabled={!isAmount(answer)}>{p.answer}</button>
        </form>
      )}
      {code === 'amount_needed' && (
        <button type="button" className="button small" onClick={() => void presenceOnly()}>{p.presenceOnly}</button>
      )}
      {code === 'changed_elsewhere' && action.kind === 'count' && current && (
        <button type="button" className="button small" onClick={() => retryBooking(queued.id, { version: current.version })}>{t.shopping.takeOver}</button>
      )}
      <button type="button" className="button small" onClick={() => removeBooking(queued.id)}>{p.discard}</button>
      {failed !== null && <p className="error">{errorText(failed)}</p>}
    </div>
  );
}
