import { useState, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CopyField } from '../../components/CopyField';
import { useFeedback } from '../../components/feedback-context';
import { queryState } from '../../components/queryState';
import { API_KEYS_KEY, useApiKeys } from '../../hooks/useApiKeys';
import { useFormat } from '../../hooks/useFormat';
import { useGroupChoice } from '../../hooks/useGroupChoice';
import { useSession } from '../../hooks/useSession';
import { useT } from '../../i18n';
import { apiFetch, errorText } from '../../lib/api';
import type { ApiKey, ApiKeyCreated } from '../../lib/types';
import { HouseholdChoice } from './HouseholdChoice';

/** Keys for other apps (Home Assistant, a shortcut): read one household, write its shopping list if allowed, nothing else. */
export function ApiKeys() {
  const t = useT();
  const k = t.apiKeys;
  const f = useFormat();
  const several = useSession().groups.length > 1;
  const { confirm } = useFeedback();
  const queryClient = useQueryClient();
  const keys = useApiKeys();
  const [adding, setAdding] = useState(false);
  const [created, setCreated] = useState<ApiKeyCreated | null>(null);
  const revoke = useMutation({
    mutationFn: (id: number) => apiFetch<void>(`/v1/account/tokens/${id}`, { method: 'DELETE' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: API_KEYS_KEY }),
  });
  const ask = async (key: ApiKey) => {
    if (await confirm(k.revokeConfirm(key.label), { confirmLabel: k.revoke, danger: true })) revoke.mutate(key.id);
  };
  return (
    <>
      {created && (
        <div className="notice key-box" role="status">
          <p className="m-0"><strong>{k.createdTitle(created.label)}</strong> {k.onlyNow}</p>
          <p className="m-0 small">{k.household}: {created.group_name} · {k.number(created.group_id)}</p>
          <CopyField value={created.token} label={k.theKey} copy={t.common.copy} copied={t.common.copied}>
            <button type="button" className="button" onClick={() => setCreated(null)}>{t.common.done}</button>
          </CopyField>
        </div>
      )}
      {queryState([keys], !!keys.data) ?? (keys.data!.length > 0 && (
        <ul className="list">
          {keys.data!.map((key) => (
            <li key={key.id} className="row wrap">
              <span className="main">
                <span className="title">{key.label}</span>
                <span className="meta">
                  {[
                    several && key.group_name,
                    key.scopes.map((scope) => k.scopes[scope] ?? scope).join(', '),
                    key.last_used_at ? k.lastUsed(f.date(key.last_used_at)) : k.neverUsed,
                    key.expires_at && k.expires(f.date(key.expires_at)),
                  ].filter(Boolean).join(' · ')}
                </span>
              </span>
              <button type="button" className="button small" onClick={() => void ask(key)} disabled={revoke.isPending}>{k.revoke}</button>
            </li>
          ))}
        </ul>
      ))}
      {revoke.isError && <p className="error" role="alert">{errorText(revoke.error)}</p>}
      {adding ? (
        <NewKey
          onCancel={() => setAdding(false)}
          onCreated={(key) => {
            setCreated(key);
            setAdding(false);
          }}
        />
      ) : !created && <button type="button" className="button wide" onClick={() => setAdding(true)}>{k.add}</button>}
    </>
  );
}

function NewKey({ onCreated, onCancel }: { onCreated: (key: ApiKeyCreated) => void; onCancel: () => void }) {
  const t = useT();
  const k = t.apiKeys;
  const queryClient = useQueryClient();
  const [label, setLabel] = useState('');
  const [groupId, setGroupId] = useGroupChoice();
  const [read, setRead] = useState(true);
  const [shopping, setShopping] = useState(true);
  const [expiry, setExpiry] = useState('');
  const create = useMutation({
    mutationFn: () =>
      apiFetch<ApiKeyCreated>('/v1/account/tokens', {
        method: 'POST',
        body: JSON.stringify({
          label: label.trim(),
          group_id: groupId,
          scopes: [read && 'read', shopping && 'shopping'].filter(Boolean),
          expires_in_days: expiry ? Number(expiry) : null,
        }),
      }),
    onSuccess: (key) => {
      void queryClient.invalidateQueries({ queryKey: API_KEYS_KEY });
      onCreated(key);
    },
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (label.trim() && (read || shopping)) create.mutate();
  };
  return (
    <form className="aside form" onSubmit={submit}>
      <h3>{k.add}</h3>
      <label className="field">
        <span>{k.label}</span>
        <input value={label} onChange={(e) => setLabel(e.target.value)} maxLength={80} required placeholder={k.labelHint} autoFocus />
      </label>
      <HouseholdChoice label={k.household} value={groupId} onChange={setGroupId} />
      <fieldset className="plain">
        <legend>{k.may}</legend>
        <label className="check"><input type="checkbox" checked={read} onChange={(e) => setRead(e.target.checked)} />{k.scopeHints.read}</label>
        <label className="check"><input type="checkbox" checked={shopping} onChange={(e) => setShopping(e.target.checked)} />{k.scopeHints.shopping}</label>
      </fieldset>
      <label className="field">
        <span>{k.validity}</span>
        <select value={expiry} onChange={(e) => setExpiry(e.target.value)}>
          <option value="">{k.untilRevoked}</option>
          {[30, 90, 365].map((days) => <option key={days} value={days}>{k.days(days)}</option>)}
        </select>
      </label>
      {!read && !shopping && <p className="error m-0" role="alert">{k.chooseOne}</p>}
      {create.isError && <p className="error m-0" role="alert">{errorText(create.error)}</p>}
      <div className="button-row">
        <button type="submit" className="button primary" disabled={create.isPending || !label.trim() || (!read && !shopping)}>{k.create}</button>
        <button type="button" className="button quiet" onClick={onCancel}>{t.common.cancel}</button>
      </div>
    </form>
  );
}
