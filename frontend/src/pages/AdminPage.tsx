import type { ReactNode } from 'react';
import { Navigate } from 'react-router-dom';
import { AlertIcon, BookIcon, LinkIcon, PlusIcon, ShieldIcon, UserIcon } from '../components/Icons';
import { queryState } from '../components/queryState';
import { SettingGroup, SettingRow } from '../components/SettingRow';
import { Sheet } from '../components/Sheet';
import { useInvitations, useUsers, useWebSources } from '../hooks/useAdmin';
import { useFormat } from '../hooks/useFormat';
import { useMeta } from '../hooks/useMeta';
import { useOpenSheet } from '../hooks/useOpenSheet';
import { useSession } from '../hooks/useSession';
import { useT, type Messages } from '../i18n';
import type { AdminUser, InvitationRead } from '../lib/types';
import { InvitationDetails, InviteForm } from './admin/Invitations';
import { PersonDetails } from './admin/PersonDetails';
import { WebSources } from './admin/WebSources';
import { AdminSecurityLog } from './SecurityLog';

/** Instance administration: accounts and invitations; never what a household keeps. */
export function AdminPage() {
  const me = useSession();
  return me.role === 'admin' ? <Administration /> : <Navigate to="/profile" replace />;
}

function Administration() {
  const t = useT();
  const a = t.admin;
  const f = useFormat();
  const [open, show] = useOpenSheet();
  const users = useUsers();
  const invitations = useInvitations();
  const web = useMeta().data?.web_sources === true;
  const state = queryState([users, invitations], !!users.data && !!invitations.data);
  return (
    <>
      <h1>{a.title}</h1>
      <p className="subtle">{a.intro}</p>
      {state ?? (
        <div className="settings">
          <div>
            <SettingGroup
              title={a.people}
              action={<button type="button" className="button small quiet" onClick={() => show('invite')}><PlusIcon />{a.invite}</button>}
            >
              {users.data!.map((user) => (
                <SettingRow
                  key={user.id}
                  icon={<UserIcon />}
                  title={user.display_name}
                  value={`@${user.username} · ${user.last_seen_at ? a.lastSeen(f.date(user.last_seen_at)) : a.neverSeen}`}
                  badge={<Standing user={user} />}
                  onOpen={() => show(`person-${user.id}`)}
                />
              ))}
            </SettingGroup>
          </div>
          <div>
            {invitations.data!.length > 0 && (
              <SettingGroup title={a.openInvitations}>
                {invitations.data!.map((invitation) => (
                  <SettingRow
                    key={invitation.id}
                    icon={<LinkIcon />}
                    title={purpose(a, invitation)}
                    value={[invitation.email, a.validUntil(f.date(invitation.expires_at))].filter(Boolean).join(' · ')}
                    badge={invitation.role === 'admin' && <span className="badge">{a.adminRole}</span>}
                    onOpen={() => show(`invitation-${invitation.id}`)}
                  />
                ))}
              </SettingGroup>
            )}
            <SettingGroup title={a.security}>
              <SettingRow icon={<ShieldIcon />} title={t.security.title} value={a.securityShort} onOpen={() => show('log')} />
            </SettingGroup>
            {web && <Sources onOpen={() => show('web')} />}
          </div>
        </div>
      )}
      {open && !state && <OpenSheet name={open} users={users.data!} invitations={invitations.data!} onClose={() => show(null)} />}
    </>
  );
}

/** The sites of WEB_SOURCES, whose recipes everyone can look through. */
function Sources({ onOpen }: { onOpen: () => void }) {
  const a = useT().admin;
  const sources = useWebSources().data;
  const failed = sources?.some((source) => source.ok === false);
  return (
    <SettingGroup title={a.sites}>
      <SettingRow
        icon={<BookIcon />}
        title={a.web}
        value={sources && a.webCount(sources.length)}
        badge={failed && <span className="badge warn"><AlertIcon />{a.webFailed}</span>}
        onOpen={onOpen}
      />
    </SettingGroup>
  );
}

/** Only what is out of the ordinary. */
function Standing({ user }: { user: AdminUser }) {
  const a = useT().admin;
  if (user.deletion_due) return <span className="badge warn"><AlertIcon />{a.unused}</span>;
  if (!user.is_active) return <span className="badge warn">{a.inactive}</span>;
  return user.role === 'admin' ? <span className="badge">{a.adminRole}</span> : null;
}

const purpose = (a: Messages['admin'], invitation: InvitationRead) =>
  invitation.purpose === 'password_reset' ? a.resetFor(invitation.target_username ?? '?') : (invitation.note ?? a.signup);

interface OpenSheetProps {
  name: string;
  users: AdminUser[];
  invitations: InvitationRead[];
  onClose: () => void;
}

/** The sheet of that name; nothing for one that is not there (any more). */
function OpenSheet({ name, users, invitations, onClose }: OpenSheetProps) {
  const t = useT();
  const a = t.admin;
  const web = useMeta().data?.web_sources === true;
  const [kind, id] = name.split('-');
  const sheet = (row: string, title: string, children: ReactNode, more: { text?: string; fields?: boolean } = {}) => (
    <Sheet key={name} name={row} title={title} onClose={onClose} {...more}>{children}</Sheet>
  );
  switch (kind) {
    case 'invite':
      return sheet(a.invite, a.inviteTitle, <InviteForm />, { text: a.invitationsHint, fields: true });
    case 'log':
      return sheet(a.security, t.security.title, <AdminSecurityLog />);
    case 'web':
      return web ? sheet(a.web, a.webTitle, <WebSources />, { text: a.webHint }) : null;
    case 'person': {
      const user = users.find((entry) => String(entry.id) === id);
      return user ? sheet(`@${user.username}`, user.display_name, <PersonDetails user={user} onGone={onClose} />) : null;
    }
    case 'invitation': {
      const invitation = invitations.find((entry) => String(entry.id) === id);
      return invitation ? sheet(a.openInvitation, purpose(a, invitation), <InvitationDetails invitation={invitation} onGone={onClose} />) : null;
    }
    default:
      return null;
  }
}
