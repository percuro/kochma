import { useMemo, useState, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import { apiFetch, apiUrl, errorText } from '../lib/api';
import { isMoney, parseMoney } from '../lib/money';
import type { Group, GroupInviteCreated, Member } from '../lib/types';
import { useAudit, useGroup, useGroupMutation, useMemberNames } from '../hooks/useGroupData';
import { ME_KEY } from '../hooks/useMe';
import { useSession } from '../hooks/useSession';
import { useFormat } from '../hooks/useFormat';
import { useMoney } from '../hooks/useMoney';
import { useT } from '../i18n';
import { useFeedback } from '../components/feedback-context';
import { ChevronLeftIcon } from '../components/Icons';
import { queryState } from '../components/queryState';
import { LinkBox } from '../components/LinkBox';
import { useDemo, useMeta } from '../hooks/useMeta';

export function GroupPage() {
  const t = useT();
  const group = useGroup();
  // The demo's households stay as they are for the next visitor
  const demo = useDemo();
  const state = queryState([group], !!group.data);
  if (state) return state;
  const data = group.data!;
  const isAdmin = data.my_role === 'admin';
  return (
    <>
      <p className="m-0"><Link className="back" to="../more" relative="path"><ChevronLeftIcon />{t.nav.more}</Link></p>
      <h1>{data.name}</h1>
      <Members />
      {isAdmin && !demo && <Invite />}
      {isAdmin && <GroupSettings group={data} />}
      <Data groupId={data.id} />
      <AuditLog />
      {isAdmin && !demo && <DeleteGroup group={data} />}
    </>
  );
}

/** Everything the household keeps, to take along: one JSON document and the photos as a ZIP. */
/** The currencies the server takes: those counted in hundredths */
const CURRENCIES = ['EUR', 'CHF', 'USD', 'GBP', 'SEK', 'NOK', 'DKK', 'PLN', 'CZK', 'HUF', 'CAD', 'AUD'];

function Data({ groupId }: { groupId: number }) {
  const g = useT().group;
  return (
    <section className="card">
      <h2 className="mt-0">{g.data}</h2>
      <p className="subtle small">{g.dataHint}</p>
      <div className="button-row mt-0">
        <a className="button" href={apiUrl(`/v1/groups/${groupId}/export.json`)} download>{g.exportJson}</a>
        <a className="button" href={apiUrl(`/v1/groups/${groupId}/photos.zip`)} download>{g.exportPhotos}</a>
      </div>
    </section>
  );
}

function Members() {
  const t = useT();
  const g = t.group;
  const { confirm, toast } = useFeedback();
  const group = useGroup();
  const me = useSession();
  const update = useGroupMutation<{ userId: number; role?: string; active?: boolean }>(
    'PATCH', ({ userId }) => `/members/${userId}`, ({ role, active }) => ({ role, active }),
  );
  const isAdmin = group.data?.my_role === 'admin';
  const toggleActive = async (userId: number, name: string, active: boolean) => {
    if (active && !(await confirm(g.confirmRemove(name), { confirmLabel: g.removeMember, danger: true }))) return;
    update.mutate({ userId, active: !active }, { onSuccess: () => toast(t.common.saved) });
  };
  const describe = (m: Member) => {
    if (m.deleted) return [g.deletedAccount];
    return [`@${m.username}`, m.role === 'admin' && g.admin, !m.active && g.left];
  };
  return (
    <section className="card">
      <h2 className="mt-0">{g.members}</h2>
      <ul className="list">
        {group.data?.members.map((m) => (
          <li key={m.user_id} className="row wrap">
            <span className="main">
              <span className="title">{m.display_name}</span>
              <div className="meta">{describe(m).filter(Boolean).join(' · ')}</div>
            </span>
            {isAdmin && m.user_id !== me.id && !m.deleted && (
              <span className="chips">
                <button type="button" className="button small"
                  onClick={() => update.mutate({ userId: m.user_id, role: m.role === 'admin' ? 'member' : 'admin' })}>
                  {m.role === 'admin' ? g.revokeAdmin : g.makeAdmin}
                </button>
                <button type="button" className="button small" onClick={() => toggleActive(m.user_id, m.display_name, m.active)}>
                  {m.active ? g.removeMember : g.readdMember}
                </button>
              </span>
            )}
          </li>
        ))}
      </ul>
      {update.isError && <p className="error" role="alert">{errorText(update.error)}</p>}
    </section>
  );
}

/** A one-time link into the household, optionally sent to an e-mail address. */
function LinkCreator({ path, label, button, hint }: { path: string; label: string; button: string; hint?: string }) {
  const t = useT();
  const g = t.group;
  const meta = useMeta();
  const [email, setEmail] = useState('');
  const create = useGroupMutation<{ email: string | null }, GroupInviteCreated>('POST', () => path, (v) => v);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    create.mutate({ email: email.trim() || null });
  };
  const sentTo = create.data?.email_sent ? create.variables?.email : null;
  return (
    <div className="form">
      {hint && <p className="subtle small m-0">{hint}</p>}
      {create.data ? (
        <LinkBox url={create.data.url} expiresAt={create.data.expires_at} sentTo={sentTo} label={label}
          onNew={() => { create.reset(); setEmail(''); }} />
      ) : (
        <form className="form" onSubmit={submit}>
          {meta.data?.mail && (
            <label className="field">
              <span>{g.sendTo}</span>
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={254} autoComplete="off" />
            </label>
          )}
          <div className="button-row mt-0">
            <button type="submit" className="button primary" disabled={create.isPending}>{button}</button>
          </div>
        </form>
      )}
      {create.isError && <p className="error" role="alert">{errorText(create.error)}</p>}
    </div>
  );
}

function Invite() {
  const g = useT().group;
  return (
    <section className="card">
      <h2 className="mt-0">{g.invite}</h2>
      <LinkCreator path="/invites" label={g.inviteLink} button={g.createInvite} hint={g.inviteHint} />
    </section>
  );
}

/** All IANA zones the browser knows; the current value is always offered. */
function useTimezones(current: string | null): string[] {
  return useMemo(() => {
    const supported = (Intl as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf?.('timeZone') ?? [];
    const zones = new Set(supported);
    if (current) zones.add(current);
    return [...zones].sort();
  }, [current]);
}

function GroupSettings({ group }: { group: Group }) {
  const t = useT();
  const g = t.group;
  const { toast } = useFeedback();
  const queryClient = useQueryClient();
  const [name, setName] = useState(group.name);
  const [timezone, setTimezone] = useState(group.timezone ?? '');
  const [language, setLanguage] = useState(group.language);
  const money = useMoney();
  const [currency, setCurrency] = useState(group.currency);
  const [budget, setBudget] = useState(group.weekly_budget_cents === null ? '' : money.write(group.weekly_budget_cents));
  const budgetCents = budget.trim() ? parseMoney(budget) : null;
  const budgetValid = isMoney(budget);
  const timezones = useTimezones(group.timezone);
  const save = useGroupMutation<Record<string, unknown>>('PATCH', () => '', (v) => v);
  const changed = name.trim() !== group.name || (timezone || null) !== group.timezone || language !== group.language
    || currency !== group.currency || budgetCents !== group.weekly_budget_cents;
  // The default label shows the server's zone only while the group uses it
  const serverZone = group.timezone ? null : group.effective_timezone;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const body: Record<string, unknown> = { timezone: timezone || null };
    if (name.trim() !== group.name) body.name = name.trim();
    if (language !== group.language) body.language = language;
    if (currency !== group.currency) body.currency = currency;
    if (budgetCents !== group.weekly_budget_cents) body.weekly_budget_cents = budgetCents;
    save.mutate(body, {
      onSuccess: () => {
        toast(t.common.saved);
        void queryClient.invalidateQueries({ queryKey: ME_KEY });
      },
    });
  };
  return (
    <form className="card form" onSubmit={submit}>
      <h2 className="mt-0">{g.settings}</h2>
      <label className="field">
        <span>{g.rename}</span>
        <input value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} />
      </label>
      <label className="field">
        <span>{g.timezone}</span>
        <select value={timezone} onChange={(e) => setTimezone(e.target.value)} aria-describedby="timezone-hint">
          <option value="">{g.timezoneDefault(serverZone ?? '…')}</option>
          {timezones.map((zone) => <option key={zone} value={zone}>{zone.replace(/_/g, ' ')}</option>)}
        </select>
        <span id="timezone-hint" className="hint">{g.timezoneHint}</span>
      </label>
      <label className="field">
        <span>{g.language}</span>
        <select value={language} onChange={(e) => setLanguage(e.target.value as typeof language)} aria-describedby="language-hint">
          <option value="de">Deutsch</option>
          <option value="en">English</option>
        </select>
        <span id="language-hint" className="hint">{g.languageHint}</span>
      </label>
      <label className="field">
        <span>{t.cost.currency}</span>
        <select value={currency} onChange={(e) => setCurrency(e.target.value)}>
          {CURRENCIES.map((code) => <option key={code} value={code}>{code}</option>)}
        </select>
      </label>
      <label className="field">
        <span>{t.cost.budget} <span className="hint">({money.symbol})</span></span>
        <input value={budget} onChange={(e) => setBudget(e.target.value)} inputMode="decimal" aria-invalid={!budgetValid} aria-describedby="budget-hint" />
        <span id="budget-hint" className="hint">{budgetValid ? t.cost.budgetHint : t.cost.budgetInvalid}</span>
      </label>
      {save.isError && <p className="error" role="alert">{errorText(save.error)}</p>}
      <button type="submit" className="button" disabled={save.isPending || !changed || !budgetValid}>{t.common.save}</button>
    </form>
  );
}

function AuditLog() {
  const t = useT();
  const [open, setOpen] = useState(false);
  return (
    <section>
      <h2>{t.group.audit}</h2>
      {!open && <button type="button" className="button small" onClick={() => setOpen(true)}>{t.group.showAudit}</button>}
      {open && <AuditList />}
    </section>
  );
}

/** What an entry is about, where the server noted it: a recipe's title, or the two products that became one. */
function auditSubject(diff: Record<string, unknown> | null): string | null {
  if (typeof diff?.title === 'string') return diff.title;
  if (typeof diff?.from === 'string' && typeof diff?.into === 'string') return `${diff.from} → ${diff.into}`;
  return null;
}

function AuditList() {
  const t = useT();
  const g = t.group;
  const f = useFormat();
  const audit = useAudit();
  const name = useMemberNames();
  const state = queryState([audit], !!audit.data);
  if (state) return state;
  return (
    <ul className="list card">
      {audit.data!.map((a) => (
        <li key={a.id} className="row">
          <span className="main">
            <span className="title">{g.auditEntry(g.entities[a.entity] ?? a.entity, g.actions[a.action] ?? a.action)}</span>
            <div className="meta">{[auditSubject(a.diff), name(a.user_id), f.date(a.created_at)].filter(Boolean).join(' · ')}</div>
          </span>
        </li>
      ))}
    </ul>
  );
}

function DeleteGroup({ group }: { group: Group }) {
  const t = useT();
  const g = t.group;
  const { toast } = useFeedback();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  // Not useGroupMutation: refetching the deleted group would flash "not found"
  const remove = useMutation({
    mutationFn: () => apiFetch<void>(`/v1/groups/${group.id}`, { method: 'DELETE', body: JSON.stringify({ name }) }),
    onSuccess: async () => {
      toast(g.deleted);
      navigate('/', { replace: true });
      queryClient.removeQueries({ queryKey: ['group', group.id] });
      await queryClient.invalidateQueries({ queryKey: ME_KEY });
    },
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    remove.mutate();
  };
  return (
    <details className="card danger-zone">
      <summary><h2 className="inline">{g.deleteTitle}</h2></summary>
      <form className="form mt-1" onSubmit={submit}>
        <p className="m-0">{g.deleteIntro}</p>
        <label className="field">
          <span>{g.deleteConfirmName(group.name)}</span>
          <input value={name} onChange={(e) => setName(e.target.value)} required autoComplete="off" />
        </label>
        {remove.isError && <p className="error" role="alert">{errorText(remove.error)}</p>}
        <button type="submit" className="button primary danger" disabled={remove.isPending || name.trim() !== group.name.trim()}>
          {g.deleteSubmit}
        </button>
      </form>
    </details>
  );
}
