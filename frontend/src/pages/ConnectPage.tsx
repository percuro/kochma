import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useGroupChoice } from '../hooks/useGroupChoice';
import { ME_KEY } from '../hooks/useMe';
import { useMeta } from '../hooks/useMeta';
import { useSession } from '../hooks/useSession';
import { useT } from '../i18n';
import { ApiError, apiFetch, errorText } from '../lib/api';
import { connectBody, connectRequest, declinedUrl, dropConnectRequest, keepConnectRequest, type ConnectRequest } from '../lib/connect';
import { readLastGroup } from '../lib/storage';
import type { InvitationInfo } from '../lib/types';
import { Loading } from '../components/Status';
import { HouseholdChoice } from './account/HouseholdChoice';

/** Into the household of the link; who is in it already just gets its number. */
async function join(token: string): Promise<number> {
  const { group_id } = await apiFetch<{ group_id: number }>('/v1/invites/accept', { method: 'POST', body: JSON.stringify({ token }) });
  return group_id;
}

const isGone = (error: Error | null) => error instanceof ApiError && error.code === 'invite_invalid';

/**
 * The household's overview (vorzimma) asks to act for the person here: says in words what it may
 * do, and hands it a one-time code when they agree (connect_service in the backend).
 *
 * With a link into a household (`invite`) agreeing also joins it. Who agreed on JoinConnectPage a
 * moment ago, and got their account there, is not asked a second time.
 */
export function ConnectPage() {
  const t = useT();
  const c = t.connect;
  const meta = useMeta();
  const { groups } = useSession();
  const [request, setRequest] = useState(connectRequest);
  const [groupId, setGroupId] = useGroupChoice(readLastGroup);
  const token = request?.invite ?? '';
  // Which household it leads into is said before anybody agrees
  const invited = useQuery({
    queryKey: ['invite', token],
    queryFn: () => apiFetch<InvitationInfo>('/v1/invites/inspect', { method: 'POST', body: JSON.stringify({ token }) }),
    enabled: token.length > 0,
    retry: false,
    staleTime: Infinity,
  });
  const late = isGone(invited.error);
  const invite = late ? undefined : request?.invite;
  const queryClient = useQueryClient();
  const confirm = useMutation({
    mutationFn: async (asked: ConnectRequest) => {
      const group_id = asked.group_id ?? (asked.invite ? await join(asked.invite) : groupId);
      // Joined: from here on it is an ordinary request, also when the next step fails
      if (asked.invite) keepConnectRequest({ ...connectBody(asked), group_id });
      return apiFetch<{ redirect_to: string }>('/v1/connect', {
        method: 'POST',
        body: JSON.stringify({ ...connectBody(asked), group_id }),
      });
    },
    onSuccess: ({ redirect_to }) => {
      dropConnectRequest();
      window.location.replace(redirect_to);
    },
    onError: (error, asked) => {
      // Too late for the link: who is in a household already can still connect that one
      if (asked.invite && isGone(error)) keepConnectRequest(connectBody(asked));
      const left = connectRequest();
      setRequest(left);
      if (left?.group_id) setGroupId(left.group_id);
      void queryClient.invalidateQueries({ queryKey: ME_KEY });
    },
  });
  const { mutate } = confirm;
  const agreed = useRef(!!request?.agreed && !!request.group_id);
  useEffect(() => {
    if (!agreed.current || !request) return;
    agreed.current = false;
    mutate(request);
  }, [mutate, request]);

  if (meta.isPending || (token && invited.isPending)) return <Loading />;
  const home = meta.data?.vorzimma_url;
  const mayInvite = !invite && groups.find((group) => group.id === groupId)?.role === 'admin';
  const asked = request?.scopes.filter((scope) => scope in c.may && (scope !== 'invite' || mayInvite)) ?? [];
  if (!home || !request || !asked.length) {
    return (
      <>
        <h1>{c.title}</h1>
        <p>{home ? c.startThere : c.off}</p>
        {home ? <a className="button primary" href={home}>{c.open}</a> : <Link className="button" to="/">{t.app.toStart}</Link>}
      </>
    );
  }
  if (request.agreed && request.group_id && !confirm.isError) return <p role="status">{c.connecting}</p>;
  const expired = late || isGone(confirm.error);
  if (!groups.length && !invite) {
    return (
      <>
        <h1>{c.title}</h1>
        {expired ? <p role="alert">{c.expired}</p> : <p>{c.noHousehold}</p>}
        <div className="button-row">
          {expired && <a className="button primary" href={home}>{c.open}</a>}
          <Link className="button" to="/">{t.app.toStart}</Link>
        </div>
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
        {late && <p className="m-0">{c.expiredButHere}</p>}
        {invite ? <p className="m-0">{c.joins(invited.data?.group_name)}</p> : <HouseholdChoice label={c.household} value={groupId} onChange={setGroupId} />}
        <p className="subtle small m-0">{c.notMore}</p>
        {confirm.isError && <p className="error m-0" role="alert">{isGone(confirm.error) ? c.expiredButHere : errorText(confirm.error)}</p>}
        <div className="button-row">
          <button type="button" className="button primary" onClick={() => mutate({ ...request, invite, scopes: asked })} disabled={confirm.isPending || confirm.isSuccess}>
            {invite ? c.joinSubmit : c.confirm}
          </button>
          <button type="button" className="button quiet" onClick={decline} disabled={confirm.isPending}>{t.common.cancel}</button>
        </div>
      </div>
    </>
  );
}
