import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { apiFetch, errorText } from '../lib/api';
import type { Me } from '../lib/types';
import { ME_KEY } from '../hooks/useMe';
import { useSession } from '../hooks/useSession';
import { APP_NAME } from '../app/brand';
import { useFeedback } from '../components/feedback-context';
import { useT } from '../i18n';
import { CreateGroup } from './StartPage';
import { ApiKeys, ChangePassword, DeleteAccount, Devices, EmailAddress, MyData, Notifications, SignInSection } from './AccountSections';
import { useCallbackParams } from '../hooks/useCallbackParams';
import { useOidcLabel } from '../hooks/useOidcLabel';
import { callbackErrorText } from '../lib/oidc';
import { LegalLinks } from '../components/LegalLinks';
import { setAppearance, storedAppearance, type Appearance } from '../lib/appearance';
import { OwnSecurityLog } from './SecurityLog';

const LANGUAGE_NAMES = { de: 'Deutsch', en: 'English' } as const;

export function ProfilePage() {
  const t = useT();
  const me = useSession();
  // Back from the provider: #oidc=linked, #reauth=ok or #error=<code>
  const callback = useCallbackParams();
  const provider = useOidcLabel();
  const { toast } = useFeedback();
  useEffect(() => {
    if (callback.oidc === 'linked') toast(t.account.linked(provider));
    if (callback.reauth === 'ok') toast(t.account.reauthDone);
  }, [callback, provider, t, toast]);
  return (
    <>
      <h1>{t.profile.title}</h1>
      <p className="subtle">{t.profile.signedInAs(me.username)}</p>
      {callback.error && (
        <p className="error" role="alert">{callbackErrorText(callback.error)}</p>
      )}
      <ProfileForm me={me} />
      <AppearanceChoice />
      {me.groups.length > 0 && (
        <section>
          <h2>{t.profile.households}</h2>
          <ul className="list card">
            {me.groups.map((g) => (
              <li key={g.id} className="row">
                <Link className="main title" to={`/g/${g.id}`}>{g.name}</Link>
                <Link className="button small" to={`/g/${g.id}/household`}>{t.profile.manageHousehold}</Link>
              </li>
            ))}
          </ul>
        </section>
      )}
      <details className="mt-1">
        <summary className="link-button">{t.start.createAnother}</summary>
        <CreateGroup />
      </details>
      {me.role === 'admin' && (
        <p><Link className="button" to="/admin">{t.nav.admin}</Link></p>
      )}
      <Notifications />
      <EmailAddress />
      <SignInSection returned={!!(callback.oidc || callback.reauth || callback.error)} />
      <ChangePassword />
      <Devices />
      <ApiKeys />
      <OwnSecurityLog />
      <MyData />
      <Logout />
      <DeleteAccount />
      <p className="subtle version">{APP_NAME} {__APP_VERSION__}</p>
      <LegalLinks />
    </>
  );
}

/** Light or dark on this device; applies at once and is kept in this browser only. */
function AppearanceChoice() {
  const p = useT().profile;
  const [value, setValue] = useState<Appearance>(storedAppearance);
  const options: Appearance[] = ['auto', 'light', 'dark'];
  return (
    <section className="card" aria-labelledby="appearance-title">
      <h2 className="mt-0" id="appearance-title">{p.appearance}</h2>
      <div className="chips segmented" role="group" aria-labelledby="appearance-title">
        {options.map((option) => (
          <button key={option} type="button" className="chip" aria-pressed={value === option}
            onClick={() => { setValue(option); setAppearance(option); }}>
            {p.appearances[option]}
          </button>
        ))}
      </div>
      <p className="subtle small m-0">{p.appearanceHint}</p>
    </section>
  );
}

function ProfileForm({ me }: { me: Me }) {
  const t = useT();
  const { toast } = useFeedback();
  const queryClient = useQueryClient();
  const [name, setName] = useState(me.display_name);
  const [locale, setLocale] = useState<string>(me.locale ?? '');
  const save = useMutation({
    mutationFn: () =>
      apiFetch<Me>('/v1/auth/me', {
        method: 'PATCH',
        body: JSON.stringify({ display_name: name.trim(), locale: locale || null }),
      }),
    onSuccess: (updated) => {
      queryClient.setQueryData(ME_KEY, updated);
      void queryClient.invalidateQueries({ queryKey: ['group'] });
      toast(t.common.saved);
    },
  });
  const changed = name.trim() !== me.display_name || (locale || null) !== me.locale;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    save.mutate();
  };
  return (
    <form className="card form" onSubmit={submit}>
      <label className="field">
        <span>{t.profile.displayName}</span>
        <input value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} />
      </label>
      <label className="field">
        <span>{t.profile.language}</span>
        <select value={locale} onChange={(e) => setLocale(e.target.value)}>
          <option value="">{t.profile.languageAuto}</option>
          {Object.entries(LANGUAGE_NAMES).map(([code, label]) => (
            <option key={code} value={code} lang={code}>{label}</option>
          ))}
        </select>
      </label>
      {save.isError && <p className="error" role="alert">{errorText(save.error)}</p>}
      <button type="submit" className="button" disabled={save.isPending || !changed}>{t.common.save}</button>
    </form>
  );
}

function Logout() {
  const t = useT();
  const { confirm } = useFeedback();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const logout = useMutation({
    mutationFn: () => apiFetch<void>('/v1/auth/logout', { method: 'POST' }),
    onSuccess: () => {
      window.dispatchEvent(new Event('app:logout'));
      queryClient.clear();
      queryClient.setQueryData(ME_KEY, null);
      navigate('/');
    },
  });
  const onLogout = async () => {
    if (await confirm(t.auth.confirmLogout, { confirmLabel: t.auth.logout })) logout.mutate();
  };
  return (
    <div className="button-row">
      <button type="button" className="button" onClick={onLogout} disabled={logout.isPending}>{t.auth.logout}</button>
      {logout.isError && <p className="error" role="alert">{errorText(logout.error)}</p>}
    </div>
  );
}
