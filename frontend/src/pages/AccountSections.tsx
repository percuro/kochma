import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, apiFetch, apiUrl, errorText } from '../lib/api';
import type { ApiKey, ApiKeyCreated, DeletionPreview, DeviceSession, NotificationsState, NotifySettings } from '../lib/types';
import { PushError, pushSupport, subscribe, unsubscribe } from '../lib/push';
import { ME_KEY } from '../hooks/useMe';
import { useFormat } from '../hooks/useFormat';
import { useMeta } from '../hooks/useMeta';
import { useSession } from '../hooks/useSession';
import { useFeedback } from '../components/feedback-context';
import { queryState } from '../components/queryState';
import { OidcButton } from '../components/OidcButton';
import { useOidcLabel } from '../hooks/useOidcLabel';
import { startOidc } from '../lib/oidc';
import { useI18n, useT } from '../i18n';

/** The server wants a fresh login at the provider before this change (accounts without a password). */
function needsReauth(error: unknown): boolean {
  return error instanceof ApiError && error.code === 'reauth_required';
}

/** "Confirm with …": the provider asks for the login again and sends the browser back here. */
export function ReauthPrompt() {
  const a = useT().account;
  const provider = useOidcLabel();
  return (
    <div className="form">
      <p className="m-0" role="alert">{a.reauthNeeded(provider)}</p>
      <OidcButton action="confirm" primary body={() => ({ purpose: 'reauth', return_to: '/profile' })} />
    </div>
  );
}

export function ChangePassword() {
  const t = useT();
  const a = t.account;
  const me = useSession();
  const meta = useMeta();
  const hasPassword = me.has_password !== false;
  const { toast } = useFeedback();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [repeat, setRepeat] = useState('');
  const [localError, setLocalError] = useState('');
  const queryClient = useQueryClient();
  const change = useMutation({
    mutationFn: () =>
      apiFetch<void>('/v1/account/password', {
        method: 'POST',
        body: JSON.stringify({ current_password: hasPassword ? current : null, new_password: next }),
      }),
    onSuccess: () => {
      setCurrent('');
      setNext('');
      setRepeat('');
      toast(hasPassword ? a.passwordChanged : a.passwordSet);
      void queryClient.invalidateQueries({ queryKey: ['sessions'] });
      void queryClient.invalidateQueries({ queryKey: ME_KEY });
    },
  });
  // PASSWORD_LOGIN=off: passwords are neither used nor set
  if (meta.data?.password_login === false) return null;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (next.length < 12) return setLocalError(t.auth.passwordTooShort);
    if (next !== repeat) return setLocalError(t.auth.passwordMismatch);
    setLocalError('');
    change.mutate();
  };
  const error = localError || (change.isError && !needsReauth(change.error) ? errorText(change.error) : '');
  return (
    <details className="card">
      <summary><h2 className="inline">{hasPassword ? a.password : a.setPassword}</h2></summary>
      <form className="form mt-1" onSubmit={submit}>
        {hasPassword && (
          <label className="field">
            <span>{a.currentPassword}</span>
            <input type="password" value={current} onChange={(e) => setCurrent(e.target.value)} required autoComplete="current-password" />
          </label>
        )}
        <label className="field">
          <span>{a.newPassword}</span>
          <input type="password" value={next} onChange={(e) => setNext(e.target.value)} required autoComplete="new-password" />
        </label>
        <label className="field">
          <span>{t.auth.passwordRepeat}</span>
          <input type="password" value={repeat} onChange={(e) => setRepeat(e.target.value)} required autoComplete="new-password" />
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        {needsReauth(change.error) && <ReauthPrompt />}
        <button type="submit" className="button" disabled={change.isPending}>{t.common.save}</button>
      </form>
    </details>
  );
}

/** The link to the OIDC provider: link (with the password), see it, remove it. */
export function SignInSection({ returned = false }: { returned?: boolean }) {
  const t = useT();
  const a = t.account;
  const me = useSession();
  const meta = useMeta();
  const provider = useOidcLabel();
  const { toast, confirm } = useFeedback();
  const queryClient = useQueryClient();
  const [password, setPassword] = useState('');
  // Open when linked: removing the link must not fold the section away. Also open when the person
  // just came back from the provider: the account this device kept may still say "not linked" at
  // that moment, and what they came back for (linked, confirmed, an error) is in here. The account
  // may come from the cache first and learn of the link a moment later: then it opens.
  const [opened, setOpened] = useState(!!me.oidc || returned);
  const [knewLink, setKnewLink] = useState(!!me.oidc);
  if (me.oidc && !knewLink) {
    setKnewLink(true);
    setOpened(true);
  }
  const hasPassword = me.has_password !== false;
  const passwords = meta.data?.password_login !== false;
  const link = useMutation({
    mutationFn: () => startOidc('/v1/auth/oidc/start', { purpose: 'link', password: password || null, return_to: '/profile' }),
  });
  const unlink = useMutation({
    mutationFn: () => apiFetch<void>('/v1/account/oidc', { method: 'DELETE', body: JSON.stringify({ password }) }),
    onSuccess: () => {
      setPassword('');
      toast(a.unlinked);
      void queryClient.invalidateQueries({ queryKey: ME_KEY });
    },
  });
  // Log in with the provider only: needs a fresh login there (the server answers reauth_required)
  const removePassword = useMutation({
    mutationFn: () => apiFetch<void>('/v1/account/password', { method: 'DELETE' }),
    onSuccess: () => {
      toast(a.passwordRemoved(provider));
      void queryClient.invalidateQueries({ queryKey: ME_KEY });
      void queryClient.invalidateQueries({ queryKey: ['sessions'] });
    },
  });
  const askRemovePassword = async () => {
    if (await confirm(a.removePasswordConfirm(provider), { confirmLabel: a.removePassword, danger: true })) {
      removePassword.mutate();
    }
  };
  // Nothing to show without a provider, unless an old link is left
  if (!meta.data?.oidc && !me.oidc) return null;
  const who = me.oidc ? (me.oidc.email ?? me.oidc.preferred_username) : null;
  const canUnlink = !!me.oidc && hasPassword && passwords;
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!me.oidc) return link.mutate();
    if (await confirm(a.unlinkConfirm(provider), { confirmLabel: a.unlink, danger: true })) unlink.mutate();
  };
  const error = link.error ?? unlink.error ?? (needsReauth(removePassword.error) ? null : removePassword.error);
  const busy = link.isPending || link.isSuccess || unlink.isPending;
  return (
    <details className="card" open={opened || undefined} onToggle={(event) => setOpened(event.currentTarget.open)}>
      <summary><h2 className="inline">{a.signIn}</h2></summary>
      <form className="form mt-1" onSubmit={submit}>
        <p className="m-0">{me.oidc ? a.linkedAs(provider, who) : a.notLinked(provider)}</p>
        {!hasPassword && <p className="subtle small m-0">{a.onlyProvider(provider)}</p>}
        {(canUnlink || (!me.oidc && hasPassword)) && (
          <label className="field">
            <span>{me.oidc ? a.confirmPassword : a.linkPassword}</span>
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="current-password" />
          </label>
        )}
        {error && <p className="error" role="alert">{errorText(error)}</p>}
        {!me.oidc && (
          <button type="submit" className="button" disabled={busy || (hasPassword && !password)}>
            {busy ? t.oidc.redirecting(provider) : t.oidc.link(provider)}
          </button>
        )}
        {canUnlink && (
          <button type="submit" className="button" disabled={busy || !password}>{a.unlink}</button>
        )}
        {canUnlink && (
          <div className="form mt-1">
            <p className="subtle small m-0">{a.removePasswordHint(provider)}</p>
            {needsReauth(removePassword.error) && <ReauthPrompt />}
            <button type="button" className="button" onClick={askRemovePassword} disabled={removePassword.isPending}>
              {a.removePassword}
            </button>
          </div>
        )}
      </form>
    </details>
  );
}

export function Devices() {
  const t = useT();
  const a = t.account;
  const f = useFormat();
  const provider = useOidcLabel();
  const { toast } = useFeedback();
  const queryClient = useQueryClient();
  const sessions = useQuery({
    queryKey: ['sessions'],
    queryFn: () => apiFetch<DeviceSession[]>('/v1/account/sessions'),
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['sessions'] });
  const revoke = useMutation({
    mutationFn: (id: number) => apiFetch<void>(`/v1/account/sessions/${id}`, { method: 'DELETE' }),
    onSuccess: refresh,
  });
  const revokeOthers = useMutation({
    mutationFn: () => apiFetch<void>('/v1/account/sessions/revoke-others', { method: 'POST' }),
    onSuccess: () => {
      toast(a.signedOutOthers);
      void refresh();
    },
  });
  const state = queryState([sessions], !!sessions.data);
  const others = sessions.data?.filter((s) => !s.current).length ?? 0;
  return (
    <section className="card">
      <h2 className="mt-0">{a.devices}</h2>
      {state ?? (
        <ul className="list">
          {sessions.data!.map((s) => (
            <li key={s.id} className="row wrap">
              <span className="main">
                <span className="title">{s.device ?? a.unknownDevice}</span>
                <div className="meta">
                  {[
                    s.current && a.thisDevice,
                    s.auth_method === 'oidc' && a.viaProvider(provider),
                    a.lastSeen(f.date(s.last_seen_at ?? s.created_at)),
                  ].filter(Boolean).join(' · ')}
                </div>
              </span>
              {!s.current && (
                <button type="button" className="button small" onClick={() => revoke.mutate(s.id)} disabled={revoke.isPending}>
                  {a.signOutDevice}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {others > 1 && (
        <button type="button" className="button" onClick={() => revokeOthers.mutate()} disabled={revokeOthers.isPending}>
          {a.signOutOthers}
        </button>
      )}
      {(revoke.isError || revokeOthers.isError) && (
        <p className="error" role="alert">{errorText(revoke.error ?? revokeOthers.error)}</p>
      )}
    </section>
  );
}

const KEYS = ['apiKeys'] as const;

/** Keys for other apps (Home Assistant, a shortcut): one household, reading and/or the shopping list. */
export function ApiKeys() {
  const t = useT();
  const k = t.apiKeys;
  const f = useFormat();
  const me = useSession();
  const { confirm } = useFeedback();
  const queryClient = useQueryClient();
  const keys = useQuery({ queryKey: KEYS, queryFn: () => apiFetch<ApiKey[]>('/v1/account/tokens') });
  const [label, setLabel] = useState('');
  const [groupId, setGroupId] = useState(me.groups[0]?.id ?? 0);
  const [read, setRead] = useState(true);
  const [shopping, setShopping] = useState(true);
  const [expiry, setExpiry] = useState('');
  const [created, setCreated] = useState<ApiKeyCreated | null>(null);
  const [copied, setCopied] = useState(false);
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
      setCreated(key);
      setCopied(false);
      setLabel('');
      void queryClient.invalidateQueries({ queryKey: KEYS });
    },
  });
  const revoke = useMutation({
    mutationFn: (id: number) => apiFetch<void>(`/v1/account/tokens/${id}`, { method: 'DELETE' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: KEYS }),
  });
  // The plan as a calendar: a key that opens only the feed, inside the address a calendar app subscribes to
  const [feed, setFeed] = useState<string | null>(null);
  const subscribe = useMutation({
    mutationFn: () =>
      apiFetch<ApiKeyCreated>('/v1/account/tokens', {
        method: 'POST',
        body: JSON.stringify({ label: k.calendarLabel, group_id: groupId, scopes: ['calendar'] }),
      }),
    onSuccess: (key) => {
      const url = new URL(apiUrl(`/v1/groups/${key.group_id}/plan.ics`), window.location.origin);
      url.searchParams.set('key', key.token);
      setFeed(url.toString());
      setCopied(false);
      void queryClient.invalidateQueries({ queryKey: KEYS });
    },
  });
  if (me.groups.length === 0) return null;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (label.trim() && (read || shopping)) create.mutate();
  };
  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      // Not allowed: the field stays selectable
    }
  };
  const ask = async (key: ApiKey) => {
    if (await confirm(k.revokeConfirm(key.label), { confirmLabel: k.revoke, danger: true })) revoke.mutate(key.id);
  };
  const active = keys.data?.filter((key) => !key.revoked_at) ?? [];
  const state = queryState([keys], !!keys.data);

  return (
    <section className="card" aria-labelledby="api-keys">
      <h2 id="api-keys" className="mt-0">{k.title}</h2>
      <p className="subtle">{k.intro}</p>
      {created && (
        <div className="notice key-box" role="status">
          <p className="m-0"><strong>{k.createdTitle(created.label)}</strong> {k.onlyNow}</p>
          <input readOnly value={created.token} onFocus={(e) => e.target.select()} aria-label={k.theKey} className="mono" spellCheck={false} />
          <div className="button-row mt-0">
            <button type="button" className="button primary" onClick={() => void copy(created.token)}>{copied ? k.copied : k.copy}</button>
            <button type="button" className="button" onClick={() => setCreated(null)}>{t.common.close}</button>
          </div>
        </div>
      )}
      {feed && (
        <div className="notice key-box" role="status">
          <p className="m-0"><strong>{k.calendarTitle}</strong> {k.calendarOnlyNow}</p>
          <input readOnly value={feed} onFocus={(e) => e.target.select()} aria-label={k.calendarUrl} className="mono" spellCheck={false} />
          <div className="button-row mt-0">
            <a className="button primary" href={feed.replace(/^https?:/, 'webcal:')}>{k.calendarOpen}</a>
            <button type="button" className="button" onClick={() => void copy(feed)}>{copied ? k.copied : k.copy}</button>
            <button type="button" className="button" onClick={() => setFeed(null)}>{t.common.close}</button>
          </div>
        </div>
      )}
      {state ?? (active.length > 0 && (
        <ul className="list">
          {active.map((key) => (
            <li key={key.id} className="row wrap">
              <span className="main">
                <span className="title">{key.label}</span>
                <span className="meta">
                  {[
                    me.groups.length > 1 && key.group_name,
                    key.scopes.map((scope) => k.scopes[scope]).join(', '),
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
      <details>
        <summary className="link-button">{k.add}</summary>
        <form className="form" onSubmit={submit}>
          <label className="field">
            <span>{k.label}</span>
            <input value={label} onChange={(e) => setLabel(e.target.value)} maxLength={80} required placeholder={k.labelHint} />
          </label>
          {me.groups.length > 1 && (
            <label className="field">
              <span>{k.household}</span>
              <select value={groupId} onChange={(e) => setGroupId(Number(e.target.value))}>
                {me.groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
              </select>
            </label>
          )}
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
          {!read && !shopping && <p className="error" role="alert">{k.chooseOne}</p>}
          <div className="button-row mt-0">
            <button type="submit" className="button primary" disabled={create.isPending || !label.trim() || (!read && !shopping)}>{k.create}</button>
          </div>
        </form>
      </details>
      <details>
        <summary className="link-button">{k.calendarAdd}</summary>
        <div className="form">
          <p className="subtle small m-0">{k.calendarHint}</p>
          {me.groups.length > 1 && (
            <label className="field">
              <span>{k.household}</span>
              <select value={groupId} onChange={(e) => setGroupId(Number(e.target.value))}>
                {me.groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
              </select>
            </label>
          )}
          <div className="button-row mt-0">
            <button type="button" className="button primary" disabled={subscribe.isPending} onClick={() => subscribe.mutate()}>{k.calendarCreate}</button>
          </div>
        </div>
      </details>
      {(create.isError || revoke.isError || subscribe.isError) && (
        <p className="error" role="alert">{errorText(create.error ?? revoke.error ?? subscribe.error)}</p>
      )}
    </section>
  );
}

export function MyData() {
  const a = useT().account;
  const meta = useMeta();
  const me = useSession();
  const months = meta.data?.inactive_delete_months;
  // Instance admins are never deleted for being unused
  const inactive = months && me.role !== 'admin'
    ? `${a.inactiveRule(months)} ${!meta.data?.mail ? a.inactiveNoMail : me.email ? a.inactiveWarnMail : a.inactiveAddMail}`
    : null;
  return (
    <section>
      <h2>{a.myData}</h2>
      <p className="subtle small">{a.myDataHint}</p>
      {inactive && <p className="subtle small">{inactive}</p>}
      <p><a className="button" href={apiUrl('/v1/account/export.json')} download>{a.download}</a></p>
    </section>
  );
}

export function DeleteAccount() {
  const t = useT();
  const a = t.account;
  const { confirm } = useFeedback();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const me = useSession();
  const hasPassword = me.has_password !== false;
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const preview = useQuery({
    queryKey: ['deletion-preview'],
    queryFn: () => apiFetch<DeletionPreview>('/v1/account/deletion-preview'),
    enabled: open,
  });
  const remove = useMutation({
    mutationFn: () =>
      apiFetch<void>('/v1/account', { method: 'DELETE', body: JSON.stringify({ password: hasPassword ? password : null }) }),
    onSuccess: () => {
      window.dispatchEvent(new Event('app:logout'));
      queryClient.clear();
      queryClient.setQueryData(ME_KEY, null);
      navigate('/', { replace: true });
    },
  });
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (await confirm(a.deleteConfirm, { confirmLabel: a.deleteSubmit, danger: true })) remove.mutate();
  };
  return (
    <details className="card danger-zone" onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
      <summary><h2 className="inline">{a.deleteTitle}</h2></summary>
      <form className="form mt-1" onSubmit={submit}>
        <p className="m-0">{a.deleteIntro}</p>
        {preview.data && preview.data.groups_deleted.length > 0 && (
          <p className="m-0">{a.deleteGroups(preview.data.groups_deleted.map((g) => g.name).join(', '))}</p>
        )}
        {preview.data?.admin_handover.map((h) => (
          <p key={h.group_id} className="m-0">{a.deleteHandover(h.group_name, h.new_admin_name)}</p>
        ))}
        {hasPassword && (
          <label className="field">
            <span>{a.deleteConfirmPassword}</span>
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="current-password" />
          </label>
        )}
        {remove.isError && !needsReauth(remove.error) && <p className="error" role="alert">{errorText(remove.error)}</p>}
        {needsReauth(remove.error) && <ReauthPrompt />}
        <button type="submit" className="button primary danger" disabled={remove.isPending || (hasPassword && !password)}>{a.deleteSubmit}</button>
      </form>
    </details>
  );
}

/** The confirmed address (for "forgot password"), one waiting for confirmation, and changing it. */
export function EmailAddress() {
  const t = useT();
  const a = t.account;
  const me = useSession();
  const meta = useMeta();
  const { toast } = useFeedback();
  const queryClient = useQueryClient();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const hasPassword = me.has_password !== false;
  const confirmation = hasPassword ? password : null;
  const refresh = () => queryClient.invalidateQueries({ queryKey: ME_KEY });
  const change = useMutation({
    mutationFn: () =>
      apiFetch<void>('/v1/account/email', { method: 'POST', body: JSON.stringify({ email: email.trim(), password: confirmation }) }),
    onSuccess: () => {
      setEmail('');
      setPassword('');
      toast(a.emailSent);
      void refresh();
    },
  });
  const cancel = useMutation({
    mutationFn: () => apiFetch<void>('/v1/account/email/pending', { method: 'DELETE' }),
    onSuccess: refresh,
  });
  const remove = useMutation({
    mutationFn: () => apiFetch<void>('/v1/account/email', { method: 'DELETE', body: JSON.stringify({ password: confirmation }) }),
    onSuccess: () => {
      setPassword('');
      toast(a.emailRemoved);
      void refresh();
    },
  });
  // Without e-mail on the instance an address is useless; an old one can still be removed
  if (!meta.data?.mail && !me.email) return null;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    change.mutate();
  };
  const error = change.error ?? cancel.error ?? remove.error;
  return (
    <details className="card" open={!!me.email_pending || undefined}>
      <summary><h2 className="inline">{a.email}</h2></summary>
      <div className="form mt-1">
        <p className="subtle small m-0">{a.emailHint}</p>
        <p className="m-0">{me.email ? a.emailCurrent(me.email) : a.emailNone}</p>
        {me.email_pending && (
          <div className="button-row mt-0">
            <p className="m-0" role="status">{a.emailPending(me.email_pending)}</p>
            <button type="button" className="button small" onClick={() => cancel.mutate()} disabled={cancel.isPending}>
              {a.emailCancel}
            </button>
          </div>
        )}
        <form className="form" onSubmit={submit}>
          {meta.data?.mail && (
            <label className="field">
              <span>{a.emailNew}</span>
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={254} autoComplete="email" />
            </label>
          )}
          {hasPassword && (
            <label className="field">
              <span>{a.confirmPassword}</span>
              <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="current-password" />
            </label>
          )}
          {error && !needsReauth(error) && <p className="error" role="alert">{errorText(error)}</p>}
          {needsReauth(error) && <ReauthPrompt />}
          <div className="button-row mt-0">
            {meta.data?.mail && (
              <button type="submit" className="button primary" disabled={change.isPending || !email.trim()}>{a.emailSend}</button>
            )}
            {me.email && (
              <button type="button" className="button" onClick={() => remove.mutate()} disabled={remove.isPending || (hasPassword && !password)}>
                {a.emailRemove}
              </button>
            )}
          </div>
        </form>
      </div>
    </details>
  );
}

const NOTIFICATIONS_KEY = ['notifications'] as const;

/** Push notifications: on this device, and which ones (for every device of the account). */
export function Notifications() {
  const t = useT();
  const n = t.notifications;
  const { lang } = useI18n();
  const { toast } = useFeedback();
  const queryClient = useQueryClient();
  const meta = useMeta();
  const vapidKey = meta.data?.vapid_public_key ?? null;
  const state = useQuery({
    queryKey: NOTIFICATIONS_KEY,
    queryFn: () => apiFetch<NotificationsState>('/v1/account/notifications'),
    enabled: vapidKey !== null,
  });
  const support = pushSupport();
  const [problem, setProblem] = useState('');
  const describe = (error: unknown) =>
    error instanceof PushError ? (error.reason === 'denied' ? n.blocked : n.noWorker) : errorText(error);

  const toggle = useMutation({
    mutationFn: async (on: boolean): Promise<NotificationsState | null> => {
      if (on) return subscribe(vapidKey!, lang);
      await unsubscribe();
      return null;
    },
    onMutate: () => setProblem(''),
    onSuccess: (data, on) => {
      if (data) queryClient.setQueryData(NOTIFICATIONS_KEY, data);
      else void queryClient.invalidateQueries({ queryKey: NOTIFICATIONS_KEY });
      toast(on ? n.on : n.off);
    },
    onError: (error) => setProblem(describe(error)),
  });
  // The switch moves at once; a refusal puts it back
  const save = useMutation({
    mutationFn: (settings: NotifySettings) =>
      apiFetch<NotificationsState>('/v1/account/notifications', { method: 'PUT', body: JSON.stringify(settings) }),
    onMutate: (settings) => {
      setProblem('');
      const before = queryClient.getQueryData<NotificationsState>(NOTIFICATIONS_KEY);
      if (before) queryClient.setQueryData(NOTIFICATIONS_KEY, { ...before, settings });
      return { before };
    },
    onSuccess: (data) => {
      queryClient.setQueryData(NOTIFICATIONS_KEY, data);
      toast(n.saved);
    },
    onError: (error, _settings, context) => {
      if (context?.before) queryClient.setQueryData(NOTIFICATIONS_KEY, context.before);
      setProblem(describe(error));
    },
  });
  const test = useMutation({
    mutationFn: () => apiFetch<void>('/v1/account/push-test', { method: 'POST' }),
    onSuccess: () => toast(n.testSent),
    onError: (error) => setProblem(describe(error)),
  });

  if (vapidKey === null) return null;
  const data = state.data;
  const others = data ? data.devices - (data.this_device ? 1 : 0) : 0;
  const blocked = support === 'supported' && Notification.permission === 'denied';

  return (
    <section className="card">
      <h2 className="mt-0">{n.title}</h2>
      {queryState([state], !!data) ?? (
        <div className="form">
          {support === 'supported' ? (
            <>
              <label className="check">
                <input type="checkbox" checked={data!.this_device} disabled={toggle.isPending}
                  onChange={(e) => toggle.mutate(e.target.checked)} />
                {n.thisDevice}
              </label>
              <p className="subtle small m-0">{n.thisDeviceHint}</p>
              {blocked && !data!.this_device && <p className="notice m-0">{n.blocked}</p>}
            </>
          ) : (
            <p className="notice m-0">{support === 'install-first' ? n.installFirst : n.unsupported}</p>
          )}
          {others > 0 && <p className="subtle small m-0">{n.otherDevices(others)}</p>}
          {(data!.this_device || others > 0) && (
            <Reminders settings={data!.settings} onChange={(settings, done) => save.mutate(settings, { onSettled: done })} />
          )}
          {problem && <p className="error" role="alert">{problem}</p>}
          {data!.this_device && (
            <div className="button-row">
              <button type="button" className="button" onClick={() => test.mutate()} disabled={test.isPending}>{n.test}</button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

const HOURS = Array.from({ length: 24 }, (_, hour) => hour);

/** Which reminders, and when. */
function Reminders({ settings: saved, onChange }: { settings: NotifySettings; onChange: (settings: NotifySettings, done: () => void) => void }) {
  const n = useT().notifications;
  // What was just chosen shows at once, until the server has answered
  const [chosen, setChosen] = useState<NotifySettings | null>(null);
  const settings = chosen ?? saved;
  const change = (next: NotifySettings) => {
    setChosen(next);
    onChange(next, () => setChosen(null));
  };
  const check = (key: 'expiring' | 'prep' | 'missing', label: string) => (
    <label className="check">
      <input type="checkbox" checked={settings[key]} onChange={(e) => change({ ...settings, [key]: e.target.checked })} />
      {label}
    </label>
  );
  const hour = (key: 'morning_hour' | 'evening_hour', label: string, off: boolean) => (
    <label className="field">
      <span>{label}</span>
      <select value={settings[key]} disabled={off} onChange={(e) => change({ ...settings, [key]: Number(e.target.value) })}>
        {HOURS.map((h) => <option key={h} value={h}>{n.hour(h)}</option>)}
      </select>
    </label>
  );
  return (
    <fieldset className="plain form">
      <legend>{n.which}</legend>
      <p className="subtle small m-0">{n.whichHint}</p>
      {check('expiring', n.expiring)}
      {check('prep', n.prep)}
      {check('missing', n.missing)}
      <div className="grid-2">
        {hour('morning_hour', n.morningHour, !settings.expiring)}
        {hour('evening_hour', n.eveningHour, !settings.prep && !settings.missing)}
      </div>
    </fieldset>
  );
}
