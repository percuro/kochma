import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AccountFields } from '../components/AccountFields';
import { useAccountForm } from '../components/account-form';
import { LegalLinks } from '../components/LegalLinks';
import { OidcButton } from '../components/OidcButton';
import { Loading } from '../components/Status';
import { useCallbackParams } from '../hooks/useCallbackParams';
import { ME_KEY } from '../hooks/useMe';
import { useMeta } from '../hooks/useMeta';
import { useI18n, useT } from '../i18n';
import { apiFetch, errorText } from '../lib/api';
import { agreedTo, connectRequest, declinedUrl, dropConnectRequest, keepConnectRequest, type ConnectRequest } from '../lib/connect';
import { callbackErrorText } from '../lib/oidc';
import type { InvitationInfo } from '../lib/types';
import { LoginPage } from './LoginPage';

/**
 * Somebody the household's overview invited, who has no account here yet: one page says what they get
 * into and what the overview may do, makes the account and connects. ConnectPage then finishes what
 * was agreed to here (lib/connect.ts).
 */
export function JoinConnectPage() {
  const t = useT();
  const meta = useMeta();
  const [request] = useState(connectRequest);
  const [haveAccount, setHaveAccount] = useState(false);
  const token = request?.invite ?? '';
  const info = useQuery({
    queryKey: ['invite', token],
    queryFn: () => apiFetch<InvitationInfo>('/v1/invites/inspect', { method: 'POST', body: JSON.stringify({ token }) }),
    enabled: token.length > 0,
    retry: false,
    staleTime: Infinity,
  });
  const home = meta.data?.vorzimma_url;

  if (meta.isPending || info.isPending) return <main className="center"><Loading /></main>;
  if (!request || !home || !info.data) {
    return (
      <main className="center">
        <div className="card login">
          <h1>{t.connect.title}</h1>
          <p className="m-0" role="alert">{home ? t.connect.expired : t.connect.off}</p>
          {home && <a className="button primary" href={home}>{t.connect.open}</a>}
          <button type="button" className="link-button" onClick={() => { dropConnectRequest(); window.location.replace('/'); }}>
            {t.invite.haveAccount}
          </button>
        </div>
      </main>
    );
  }
  if (haveAccount) return <LoginPage title={t.connect.title} />;
  return <NewAccount request={request} home={home} group={info.data.group_name ?? ''} onHaveAccount={() => setHaveAccount(true)} />;
}

function NewAccount({ request, home, group, onHaveAccount }: {
  request: ConnectRequest;
  home: string;
  group: string;
  onHaveAccount: () => void;
}) {
  const t = useT();
  const c = t.connect;
  const { lang } = useI18n();
  const meta = useMeta();
  const queryClient = useQueryClient();
  const callback = useCallbackParams();
  const form = useAccountForm(request.name, request.username);
  // What the overview knows already is not asked again, only shown
  const [named, setNamed] = useState(!!request.name && !!request.username && !callback.error);
  const oidc = !!meta.data?.oidc;
  const passwords = meta.data?.password_login !== false;
  // Whoever comes from the overview through the provider needs no password here either
  const [withPassword, setWithPassword] = useState(!oidc);
  const scopes = request.scopes.filter((scope) => scope in c.may && scope !== 'invite');
  const accept = useMutation({
    mutationFn: () =>
      apiFetch<{ group_id: number | null }>('/v1/invites/accept', {
        method: 'POST',
        body: JSON.stringify({ token: request.invite, ...form.body(), locale: lang }),
      }),
    onSuccess: async ({ group_id }) => {
      keepConnectRequest(agreedTo(request, scopes, group_id));
      // Signed in now: the frame shows ConnectPage, which confirms
      await queryClient.invalidateQueries({ queryKey: ME_KEY });
    },
    onError: () => setNamed(false),
  });
  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (withPassword && form.validate()) accept.mutate();
  };
  const throughProvider = () => {
    if (!form.validate({ withoutPassword: true })) {
      setNamed(false);
      return null;
    }
    keepConnectRequest(agreedTo(request, scopes));
    const { username, display_name } = form.body();
    return { token: request.invite, username, display_name, locale: lang };
  };
  const decline = () => {
    dropConnectRequest();
    window.location.replace(declinedUrl(home, request.state));
  };
  const error = form.error || (accept.isError ? errorText(accept.error) : callbackErrorText(callback.error));
  const busy = accept.isPending || accept.isSuccess;
  return (
    <main className="center">
      <form className="card login" onSubmit={onSubmit}>
        <h1>{group ? t.invite.titleFor(group) : c.title}</h1>
        <p className="m-0">{c.joinIntro(new URL(home).host)}</p>
        <ul className="m-0">{scopes.map((scope) => <li key={scope}>{c.may[scope]}</li>)}</ul>
        {named && (
          <p className="m-0">
            {c.joinAs(form.values.display_name, form.values.username)}{' '}
            <button type="button" className="link-button" onClick={() => setNamed(false)}>{c.change}</button>
          </p>
        )}
        <AccountFields form={form} passwordOnly={named} withoutPassword={!withPassword} />
        {error && <p className="error" role="alert">{error}</p>}
        {withPassword && <button type="submit" className="button primary" disabled={busy}>{c.joinSubmit}</button>}
        {oidc && !withPassword && <OidcButton action="continue" path="/v1/invites/oidc" primary body={throughProvider} />}
        {oidc && passwords && (
          <button type="button" className="link-button" onClick={() => setWithPassword(!withPassword)}>
            {withPassword ? c.withoutPassword : c.withPassword}
          </button>
        )}
        <button type="button" className="link-button" onClick={onHaveAccount}>{t.invite.haveAccount}</button>
        <button type="button" className="link-button" onClick={decline} disabled={busy}>{t.common.cancel}</button>
        <p className="subtle small m-0">{c.notMore}</p>
        <LegalLinks />
      </form>
    </main>
  );
}
