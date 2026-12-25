import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CopyField } from '../../components/CopyField';
import { API_KEYS_KEY } from '../../hooks/useApiKeys';
import { useSession } from '../../hooks/useSession';
import { useT } from '../../i18n';
import { apiFetch, apiUrl, errorText } from '../../lib/api';
import type { ApiKeyCreated } from '../../lib/types';
import { HouseholdChoice } from './HouseholdChoice';

/**
 * The meal plan as a calendar: a key that opens only the feed, inside the address a calendar app
 * subscribes to. The key is listed with those for other apps, where it is revoked.
 */
export function CalendarFeed() {
  const t = useT();
  const c = t.calendar;
  const queryClient = useQueryClient();
  const [groupId, setGroupId] = useState(useSession().groups[0]?.id ?? 0);
  const make = useMutation({
    mutationFn: () =>
      apiFetch<ApiKeyCreated>('/v1/account/tokens', {
        method: 'POST',
        body: JSON.stringify({ label: c.label, group_id: groupId, scopes: ['calendar'] }),
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: API_KEYS_KEY }),
  });
  if (make.data) {
    const url = new URL(apiUrl(`/v1/groups/${make.data.group_id}/plan.ics`), window.location.origin);
    url.searchParams.set('key', make.data.token);
    const address = url.toString();
    return (
      <>
        <div className="notice key-box">
          <p className="m-0" role="status"><strong>{c.ready}</strong> {c.onlyNow}</p>
          <CopyField value={address} label={c.url} copy={t.common.copy} copied={t.common.copied}>
            <a className="button" href={address.replace(/^https?:/, 'webcal:')}>{c.open}</a>
          </CopyField>
        </div>
        <p className="hint">{c.hint}</p>
      </>
    );
  }
  return (
    <div className="form">
      <HouseholdChoice label={c.household} value={groupId} onChange={setGroupId} />
      {make.isError && <p className="error m-0" role="alert">{errorText(make.error)}</p>}
      <button type="button" className="button primary" disabled={make.isPending} onClick={() => make.mutate()}>{c.create}</button>
      <p className="hint m-0">{c.hint}</p>
    </div>
  );
}
