import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { useGroupChoice } from '../hooks/useGroupChoice';
import { useMeta } from '../hooks/useMeta';
import { useSession } from '../hooks/useSession';
import { useT } from '../i18n';
import { apiFetch, errorText } from '../lib/api';
import { connectRequest, declinedUrl, dropConnectRequest } from '../lib/connect';
import { readLastGroup } from '../lib/storage';
import { Loading } from '../components/Status';
import { HouseholdChoice } from './account/HouseholdChoice';

/**
 * The household's overview (vorzimma) asks to act for the person here: says in words what it may
 * do, and hands it a one-time code when they agree (connect_service in the backend).
 */
export function ConnectPage() {
  const t = useT();
  const c = t.connect;
  const meta = useMeta();
  const { groups } = useSession();
  const [request] = useState(connectRequest);
  const [groupId, setGroupId] = useGroupChoice(readLastGroup);
  const confirm = useMutation({
    mutationFn: () =>
      apiFetch<{ redirect_to: string }>('/v1/connect', {
        method: 'POST',
        body: JSON.stringify({ ...request, group_id: groupId }),
      }),
    onSuccess: ({ redirect_to }) => {
      dropConnectRequest();
      window.location.replace(redirect_to);
    },
  });

  if (meta.isPending) return <Loading />;
  const home = meta.data?.vorzimma_url;
  const asked = request?.scopes.filter((scope) => scope in c.may) ?? [];
  if (!home || !request || !asked.length) {
    return (
      <>
        <h1>{c.title}</h1>
        <p>{home ? c.startThere : c.off}</p>
        {home ? <a className="button primary" href={home}>{c.open}</a> : <Link className="button" to="/">{t.app.toStart}</Link>}
      </>
    );
  }
  if (!groups.length) {
    return (
      <>
        <h1>{c.title}</h1>
        <p>{c.noHousehold}</p>
        <Link className="button" to="/">{t.app.toStart}</Link>
      </>
    );
  }
  const decline = () => {
    dropConnectRequest();
    window.location.replace(declinedUrl(home, request.state));
  };
  return (
    <>
      <h1>{c.title}</h1>
      <div className="card form">
        <p className="m-0">{c.intro(new URL(home).host)}</p>
        <ul className="m-0">{asked.map((scope) => <li key={scope}>{c.may[scope]}</li>)}</ul>
        <HouseholdChoice label={c.household} value={groupId} onChange={setGroupId} />
        <p className="subtle small m-0">{c.notMore}</p>
        {confirm.isError && <p className="error m-0" role="alert">{errorText(confirm.error)}</p>}
        <div className="button-row">
          <button type="button" className="button primary" onClick={() => confirm.mutate()} disabled={confirm.isPending || confirm.isSuccess}>
            {c.confirm}
          </button>
          <button type="button" className="button quiet" onClick={decline} disabled={confirm.isPending}>{t.common.cancel}</button>
        </div>
      </div>
    </>
  );
}
