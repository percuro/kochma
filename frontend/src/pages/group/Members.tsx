import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useFeedback } from '../../components/feedback-context';
import { CheckIcon, LogoutIcon, SlidersIcon } from '../../components/Icons';
import { LinkBox } from '../../components/LinkBox';
import { SettingRow } from '../../components/SettingRow';
import { useGroupMutation } from '../../hooks/useGroupData';
import { useMeta } from '../../hooks/useMeta';
import { useSession } from '../../hooks/useSession';
import { useT } from '../../i18n';
import { errorText } from '../../lib/api';
import type { GroupInviteCreated, Member } from '../../lib/types';

/** Someone of the household: their part in it, and what an admin (the person looking) can do about it. */
export function MemberDetails({ member, isAdmin }: { member: Member; isAdmin: boolean }) {
  const g = useT().group;
  const isMe = useSession().id === member.user_id;
  return (
    <>
      <dl className="particulars">
        <dt>{g.role}</dt>
        <dd>{member.role === 'admin' ? g.roleAdmin : g.roleMember}</dd>
        {!member.active && <><dt>{g.state}</dt><dd>{member.deleted ? g.deletedAccount : g.left}</dd></>}
      </dl>
      {isMe && <p className="hint">{g.yourself} <Link to="/profile">{g.toProfile}</Link></p>}
      {isAdmin && !isMe && !member.deleted && <MemberActions member={member} />}
    </>
  );
}

function MemberActions({ member }: { member: Member }) {
  const t = useT();
  const g = t.group;
  const { confirm, toast } = useFeedback();
  const update = useGroupMutation<{ role?: string; active?: boolean }>('PATCH', () => `/members/${member.user_id}`, (change) => change);
  const change = (body: { role?: string; active?: boolean }) => update.mutate(body, { onSuccess: () => toast(t.common.saved) });
  const remove = async () => {
    if (await confirm(g.confirmRemove(member.display_name), { confirmLabel: g.removeMember, danger: true })) change({ active: false });
  };
  const busy = update.isPending;
  return (
    <>
      {update.isError && <p className="error" role="alert">{errorText(update.error)}</p>}
      <ul className="group">
        <SettingRow
          icon={<SlidersIcon />}
          title={member.role === 'admin' ? g.revokeAdmin : g.makeAdmin}
          value={member.role === 'admin' ? undefined : g.makeAdminHint}
          onAct={() => change({ role: member.role === 'admin' ? 'member' : 'admin' })}
          disabled={busy}
        />
        {member.active ? (
          <SettingRow icon={<LogoutIcon />} title={g.removeMember} value={g.removeHint} danger onAct={() => void remove()} disabled={busy} />
        ) : (
          <SettingRow icon={<CheckIcon />} title={g.readdMember} onAct={() => change({ active: true })} disabled={busy} />
        )}
      </ul>
    </>
  );
}

/** A link into the household for one person, by e-mail as well where the instance can. */
export function LinkCreator({ path, label }: { path: string; label: string }) {
  const g = useT().group;
  const mail = useMeta().data?.mail;
  const [email, setEmail] = useState('');
  const create = useGroupMutation<{ email: string | null }, GroupInviteCreated>('POST', () => path, (v) => v);
  if (create.data) {
    return (
      <LinkBox
        url={create.data.url}
        expiresAt={create.data.expires_at}
        sentTo={create.data.email_sent ? create.variables?.email : null}
        label={label}
        onNew={() => {
          create.reset();
          setEmail('');
        }}
      />
    );
  }
  const submit = (event: FormEvent) => {
    event.preventDefault();
    create.mutate({ email: email.trim() || null });
  };
  return (
    <form className="form" onSubmit={submit}>
      {mail && (
        <label className="field">
          <span>{g.sendTo}</span>
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={254} autoComplete="off" />
        </label>
      )}
      {create.isError && <p className="error m-0" role="alert">{errorText(create.error)}</p>}
      <button type="submit" className="button primary" disabled={create.isPending}>{g.createInvite}</button>
    </form>
  );
}
