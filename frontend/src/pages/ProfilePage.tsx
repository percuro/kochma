import { useEffect, useState, type ReactNode } from 'react';
import { APP_NAME } from '../app/brand';
import { AppearanceChoice } from '../components/AppearanceChoice';
import { useFeedback } from '../components/feedback-context';
import {
  BellIcon, CalendarIcon, ContrastIcon, DevicesIcon, DownloadIcon, GlobeIcon, KeyIcon, LinkIcon, LockIcon, LogoutIcon, MailIcon, PlusIcon,
  ShieldIcon, SlidersIcon, TrashIcon, UserIcon, UsersIcon,
} from '../components/Icons';
import { LegalLinks } from '../components/LegalLinks';
import { SettingGroup, SettingRow } from '../components/SettingRow';
import { Sheet } from '../components/Sheet';
import { useApiKeys } from '../hooks/useApiKeys';
import { useCallbackParams } from '../hooks/useCallbackParams';
import { useDevices } from '../hooks/useDevices';
import { useLogout } from '../hooks/useLogout';
import { useDemo, useMeta } from '../hooks/useMeta';
import { useNotifications } from '../hooks/useNotifications';
import { useOidcLabel } from '../hooks/useOidcLabel';
import { useOpenSheet, useSheetAfterReturn } from '../hooks/useOpenSheet';
import { useSession } from '../hooks/useSession';
import { useT } from '../i18n';
import { storedAppearance } from '../lib/appearance';
import { callbackErrorText } from '../lib/oidc';
import { ApiKeys } from './account/ApiKeys';
import { CalendarFeed } from './account/Calendar';
import { DeleteAccount } from './account/DeleteAccount';
import { Devices } from './account/Devices';
import { EmailForm } from './account/Email';
import { MyData } from './account/MyData';
import { Notifications } from './account/Notifications';
import { PasswordForm } from './account/Password';
import { LanguageChoice, NameForm } from './account/Personal';
import { ProviderLink } from './account/SignIn';
import { LatestEvent, OwnSecurityLog } from './SecurityLog';
import { CreateGroup, HouseholdImport } from './StartPage';

/** Everything a person sets for themselves: rows with what is set, each part in a sheet of its own. */
export function ProfilePage() {
  const t = useT();
  const me = useSession();
  const [open, show] = useOpenSheet();
  // Back from the provider: #oidc=linked, #reauth=ok or #error=<code>
  const callback = useCallbackParams();
  const [problem, setProblem] = useState(() => callbackErrorText(callback.error));
  useSheetAfterReturn(open, show, !!(callback.oidc || callback.reauth || callback.error));
  const provider = useOidcLabel();
  const demo = useDemo();
  const { toast } = useFeedback();
  useEffect(() => {
    if (callback.oidc === 'linked') toast(t.account.linked(provider));
    if (callback.reauth === 'ok') toast(t.account.reauthDone);
  }, [callback, provider, t, toast]);
  const close = () => {
    setProblem('');
    show(null);
  };
  const error = problem && <p className="error" role="alert">{problem}</p>;
  return (
    <>
      <h1>{t.profile.title}</h1>
      <p className="subtle">{t.profile.signedInAs(me.username)}</p>
      {!open && error}
      <div className="settings">
        <div>
          <Personal show={show} />
          <Households show={show} />
          {!demo && <Connections show={show} />}
        </div>
        <div>
          <Security show={show} />
          <Data show={show} />
        </div>
      </div>
      <p className="subtle version">{APP_NAME} {__APP_VERSION__}</p>
      <LegalLinks />
      {open && <OpenSheet name={open} error={error} show={show} onClose={close} />}
    </>
  );
}

interface GroupProps {
  show: (sheet: string) => void;
}

function Personal({ show }: GroupProps) {
  const p = useT().profile;
  const me = useSession();
  const demo = useDemo();
  return (
    <SettingGroup title={p.personal}>
      {!demo && <SettingRow icon={<UserIcon />} title={p.name} value={me.display_name} onOpen={() => show('name')} />}
      <SettingRow icon={<GlobeIcon />} title={p.language} value={me.locale ? p.languages[me.locale] : p.languageAuto} onOpen={() => show('language')} />
      <SettingRow icon={<ContrastIcon />} title={p.appearance} value={p.appearances[storedAppearance()]} onOpen={() => show('appearance')} />
    </SettingGroup>
  );
}

/** Each leads to the page of the household, where its members and settings are. */
function Households({ show }: GroupProps) {
  const p = useT().profile;
  const { groups } = useSession();
  const demo = useDemo();
  return (
    <SettingGroup title={p.households}>
      {groups.map((group) => (
        <SettingRow
          key={group.id}
          icon={<UsersIcon />}
          title={group.name}
          value={group.role === 'admin' ? p.groupAdmin : p.groupMember}
          to={`/g/${group.id}/household`}
        />
      ))}
      {!demo && <SettingRow icon={<PlusIcon />} title={groups.length ? p.newGroupName : p.firstGroupName} onOpen={() => show('household')} />}
    </SettingGroup>
  );
}

function Connections({ show }: GroupProps) {
  const t = useT();
  const { notifications: n, calendar: c, apiKeys: k } = t;
  const push = !!useMeta().data?.vapid_public_key;
  // Calendar and keys belong to a household
  const inHousehold = useSession().groups.length > 0;
  const notified = useNotifications().data;
  const keys = useApiKeys().data;
  if (!push && !inHousehold) return null;
  const said = notified && (
    notified.devices === 0 ? n.nowhere
      : !notified.this_device ? n.elsewhere
        : n.here
  );
  const calendars = keys?.filter((key) => key.scopes.includes('calendar')).length;
  return (
    <SettingGroup title={t.profile.connections}>
      {push && <SettingRow icon={<BellIcon />} title={n.title} value={said} onOpen={() => show('notifications')} />}
      {inHousehold && (
        <>
          <SettingRow icon={<CalendarIcon />} title={c.name} value={calendars === undefined ? undefined : calendars ? c.some(calendars) : c.none} onOpen={() => show('calendar')} />
          <SettingRow icon={<KeyIcon />} title={k.title} value={keys && k.count(keys.length)} onOpen={() => show('keys')} />
        </>
      )}
    </SettingGroup>
  );
}

/** The devices are asked for only where they can be shown. */
function DevicesRow({ show }: GroupProps) {
  const a = useT().account;
  const devices = useDevices().data;
  return <SettingRow icon={<DevicesIcon />} title={a.devicesName} value={devices && a.devicesCount(devices.length)} onOpen={() => show('devices')} />;
}

function Security({ show }: GroupProps) {
  const t = useT();
  const a = t.account;
  const me = useSession();
  const meta = useMeta().data;
  const provider = useOidcLabel();
  const demo = useDemo();
  return (
    <SettingGroup title={t.profile.security}>
      {!demo && hasEmail(meta, me) && (
        <SettingRow icon={<MailIcon />} title={a.email} value={me.email_pending ? a.emailWaiting : (me.email ?? a.noEmail)} onOpen={() => show('email')} />
      )}
      {!demo && (meta?.oidc || me.oidc) && (
        <SettingRow icon={<LinkIcon />} title={a.signInWith(provider)} value={me.oidc ? a.isLinked(linkedAs(me)) : a.isNotLinked} onOpen={() => show('signin')} />
      )}
      {!demo && meta?.password_login !== false && (
        <SettingRow icon={<LockIcon />} title={a.passwordName} value={me.has_password === false ? a.noPassword(provider) : a.hasPassword} onOpen={() => show('password')} />
      )}
      {!demo && <DevicesRow show={show} />}
      <SettingRow icon={<ShieldIcon />} title={t.security.ownName} value={<LatestEvent />} onOpen={() => show('log')} />
    </SettingGroup>
  );
}

function Data({ show }: GroupProps) {
  const t = useT();
  const a = t.account;
  const me = useSession();
  const logout = useLogout();
  const demo = useDemo();
  return (
    <SettingGroup title={t.profile.data}>
      <SettingRow icon={<DownloadIcon />} title={a.myData} value={a.myDataShort} onOpen={() => show('data')} />
      {me.role === 'admin' && <SettingRow icon={<SlidersIcon />} title={t.nav.admin} value={t.admin.short} to="/admin" />}
      <SettingRow icon={<LogoutIcon />} title={t.auth.logout} onAct={logout.ask} disabled={logout.busy} />
      {!demo && <SettingRow icon={<TrashIcon />} title={a.deleteTitle} danger onOpen={() => show('delete')} />}
    </SettingGroup>
  );
}

type Session = ReturnType<typeof useSession>;

/** Without e-mail on the instance an address is useless; an old one can still be removed. */
const hasEmail = (meta: ReturnType<typeof useMeta>['data'], me: Session) => !!(meta?.mail || me.email);

const linkedAs = (me: Session) => me.oidc?.email ?? me.oidc?.preferred_username ?? null;

/** The demo's account is shared: what would change it for the next visitor is not offered. */
const IN_DEMO = ['language', 'appearance', 'log', 'data'];

interface OpenSheetProps extends GroupProps {
  name: string;
  error: ReactNode;
  onClose: () => void;
}

/** The sheet of that name; nothing for a name that is unknown or not for this person. */
function OpenSheet({ name, error, show, onClose }: OpenSheetProps) {
  const t = useT();
  const { profile: p, account: a } = t;
  const me = useSession();
  const meta = useMeta().data;
  const provider = useOidcLabel();
  const sheet = (row: string, title: string, children: ReactNode, more: { text?: string; fields?: boolean } = {}) => (
    <Sheet key={name.split('-')[0]} step={name} name={row} title={title} onClose={onClose} {...more}>{error}{children}</Sheet>
  );
  if (useDemo() && !IN_DEMO.includes(name)) return null;
  switch (name) {
    case 'name':
      return sheet(p.name, p.nameTitle, <NameForm onDone={onClose} />, { fields: true });
    case 'language':
      return sheet(p.language, p.languageTitle, <LanguageChoice />);
    case 'appearance':
      return sheet(p.appearance, p.appearanceTitle, <AppearanceChoice label={p.appearance} options={p.appearances} />, { text: p.appearanceHint });
    case 'household':
      return sheet(me.groups.length ? p.newGroupName : p.firstGroupName, p.newGroupTitle, (
        <>
          <CreateGroup />
          <ul className="group mt-1">
            <SettingRow icon={<DownloadIcon />} title={p.importHousehold} value={p.importShort} onOpen={() => show('household-import')} />
          </ul>
        </>
      ), { text: p.newGroupText, fields: true });
    // A step of the one above
    case 'household-import':
      return sheet(p.households, t.householdImport.title, <HouseholdImport />, { text: t.householdImport.intro });
    case 'notifications':
      if (!meta?.vapid_public_key) return null;
      return sheet(t.notifications.title, t.notifications.question, <Notifications />);
    case 'calendar':
      if (me.groups.length === 0) return null;
      return sheet(t.calendar.name, t.calendar.title, <CalendarFeed />, { text: t.calendar.intro });
    case 'keys':
      if (me.groups.length === 0) return null;
      return sheet(t.apiKeys.title, t.apiKeys.sheetTitle, <ApiKeys />, { text: t.apiKeys.intro });
    case 'email':
      if (!hasEmail(meta, me)) return null;
      return sheet(a.email, me.email ? a.emailCurrent(me.email) : a.emailNone, <EmailForm />, { text: a.emailHint });
    case 'signin':
      if (!meta?.oidc && !me.oidc) return null;
      return sheet(a.signInWith(provider), me.oidc ? a.linkedAs(provider, linkedAs(me)) : a.linkTitle(provider), <ProviderLink />, {
        text: me.oidc ? undefined : a.notLinked(provider),
      });
    case 'password':
      if (meta?.password_login === false) return null;
      return sheet(a.passwordName, me.has_password === false ? a.setPassword : a.password, <PasswordForm onDone={onClose} />, {
        text: me.has_password === false ? a.onlyProvider(provider) : undefined,
        fields: true,
      });
    case 'devices':
      return sheet(a.devicesName, a.devices, <Devices />);
    case 'log':
      return sheet(t.security.ownName, t.security.ownTitle, <OwnSecurityLog />, { text: t.security.ownIntro });
    case 'data':
      return sheet(a.myData, a.myDataTitle, <MyData />, { text: a.myDataHint });
    case 'delete':
      return sheet(a.deleteTitle, a.deleteQuestion, <DeleteAccount />, { text: a.deleteIntro });
    default:
      return null;
  }
}
