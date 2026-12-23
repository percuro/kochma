import { useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { apiFetch } from '../lib/api';
import type {
  OwnSecurityEventPage,
  SecurityDetails,
  SecurityEvent,
  SecurityEventPage,
} from '../lib/types';
import { useUsers } from '../hooks/useAdmin';
import { useFormat } from '../hooks/useFormat';
import { useOidcLabel } from '../hooks/useOidcLabel';
import { queryState } from '../components/queryState';
import { useT } from '../i18n';

const PAGE_SIZE = 50;
const OWN_PAGE_SIZE = 10;
const FAILURES = new Set(['auth.login_failed', 'auth.confirm_failed', 'auth.oidc_failed', 'auth.rate_limited', 'setup.failed']);

type SecurityTexts = ReturnType<typeof useT>['security'];

function title(s: SecurityTexts, event: string, details: SecurityDetails, provider: string): string {
  const text = s.events[event];
  return text ? text(details, provider) : event;
}

/** The parts after the title that do not depend on who looks: how, which limiter, from where. */
function extras(s: SecurityTexts, event: { ip_prefix: string | null; details: SecurityDetails }): string[] {
  const d = event.details;
  const parts: string[] = [];
  if (typeof d.via === 'string' && d.via !== 'cli') parts.push(s.via[d.via] ?? d.via);
  if (d.via === 'cli') parts.push(s.commandLine);
  if (d.by === 'inactive') parts.push(s.automatic);
  if (typeof d.limiter === 'string') parts.push(s.limiters[d.limiter] ?? d.limiter);
  if (event.ip_prefix) parts.push(s.from(event.ip_prefix));
  return parts;
}

/** Instance administration: every entry, filterable by account and by failures. */
export function AdminSecurityLog() {
  const s = useT().security;
  const f = useFormat();
  const provider = useOidcLabel();
  const [userId, setUserId] = useState('');
  const [failures, setFailures] = useState(false);
  const users = useUsers();
  const log = useInfiniteQuery({
    queryKey: ['admin', 'security-log', userId, failures],
    initialPageParam: null as number | null,
    queryFn: ({ pageParam }) => {
      const params = new URLSearchParams({ limit: String(PAGE_SIZE) });
      if (pageParam) params.set('before_id', String(pageParam));
      if (userId) params.set('user_id', userId);
      if (failures) params.set('failures', 'true');
      return apiFetch<SecurityEventPage>(`/v1/admin/security-log?${params}`);
    },
    getNextPageParam: (page) => page.next_before_id,
  });
  const state = queryState([log], !!log.data);
  const events = log.data?.pages.flatMap((page) => page.events) ?? [];
  const days = log.data?.pages[0]?.retention_days;

  const who = (event: SecurityEvent): string | null => {
    const actor = event.actor_username;
    const target = event.target_username;
    if (actor && target && event.actor_user_id !== event.target_user_id) return `@${actor} → @${target}`;
    if (target) return `@${target}`;
    if (actor) return `@${actor}`;
    return null;
  };

  return (
    <>
      {days !== undefined && <p className="subtle">{s.intro(days)}</p>}
      <div className="form">
        <label className="field">
          <span>{s.filterAccount}</span>
          <select value={userId} onChange={(e) => setUserId(e.target.value)}>
            <option value="">{s.allAccounts}</option>
            {users.data?.map((u) => (
              <option key={u.id} value={u.id}>@{u.username}</option>
            ))}
          </select>
        </label>
        <label className="check">
          <input type="checkbox" checked={failures} onChange={(e) => setFailures(e.target.checked)} />
          {s.onlyFailures}
        </label>
      </div>
      {state ?? (events.length === 0 ? (
        <p className="subtle">{s.empty}</p>
      ) : (
        <ul className="list security-log">
          {events.map((event) => (
            <Entry
              key={event.id}
              failed={FAILURES.has(event.event)}
              title={title(s, event.event, event.details, provider)}
              meta={[f.moment(event.created_at), who(event), ...extras(s, event)]}
            />
          ))}
        </ul>
      ))}
      <Older log={log} />
    </>
  );
}

function useOwnLog() {
  return useInfiniteQuery({
    queryKey: ['security-log'],
    initialPageParam: null as number | null,
    queryFn: ({ pageParam }) => {
      const params = new URLSearchParams({ limit: String(OWN_PAGE_SIZE) });
      if (pageParam) params.set('before_id', String(pageParam));
      return apiFetch<OwnSecurityEventPage>(`/v1/account/security-log?${params}`);
    },
    getNextPageParam: (page) => page.next_before_id,
  });
}

/** What happened last to the own account, for the row that leads to the log. */
export function LatestEvent() {
  const s = useT().security;
  const f = useFormat();
  const provider = useOidcLabel();
  const latest = useOwnLog().data?.pages[0]?.events[0];
  return latest ? <>{`${title(s, latest.event, latest.details, provider)} · ${f.moment(latest.created_at)}`}</> : null;
}

/** The entries about the own account. */
export function OwnSecurityLog() {
  const s = useT().security;
  const f = useFormat();
  const provider = useOidcLabel();
  const log = useOwnLog();
  const state = queryState([log], !!log.data);
  if (state) return state;
  return (
    <>
      <ul className="list security-log">
        {log.data!.pages.flatMap((page) => page.events).map((event) => (
          <Entry
            key={event.id}
            failed={FAILURES.has(event.event)}
            title={title(s, event.event, event.details, provider)}
            meta={[f.moment(event.created_at), event.actor === 'admin' && s.byAdmin, ...extras(s, event)]}
          />
        ))}
      </ul>
      <Older log={log} />
    </>
  );
}

function Entry({ failed, title: what, meta }: { failed: boolean; title: string; meta: (string | false | null)[] }) {
  return (
    <li className={failed ? 'row warn' : 'row'}>
      <span className="main">
        <span className="title">{what}</span>
        <span className="meta">{meta.filter(Boolean).join(' · ')}</span>
      </span>
    </li>
  );
}

function Older({ log }: { log: { hasNextPage: boolean; isFetchingNextPage: boolean; fetchNextPage: () => unknown } }) {
  const s = useT().security;
  if (!log.hasNextPage) return null;
  return <button type="button" className="button wide" onClick={() => void log.fetchNextPage()} disabled={log.isFetchingNextPage}>{s.more}</button>;
}
