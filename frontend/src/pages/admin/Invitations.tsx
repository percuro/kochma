import { useState, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { APP_NAME } from '../../app/brand';
import { useFeedback } from '../../components/feedback-context';
import { ShareLink } from '../../components/ShareLink';
import { INVITATIONS_KEY } from '../../hooks/useAdmin';
import { useFormat } from '../../hooks/useFormat';
import { useMeta } from '../../hooks/useMeta';
import { useT } from '../../i18n';
import { apiFetch, errorText } from '../../lib/api';
import type { InvitationCreated, InvitationRead } from '../../lib/types';

/** A link for one person; it can be read only here, right after it was made. */
export function InviteForm() {
  const t = useT();
  const a = t.admin;
  const f = useFormat();
  const queryClient = useQueryClient();
  const mail = useMeta().data?.mail;
  const [role, setRole] = useState<'user' | 'admin'>('user');
  const [note, setNote] = useState('');
  const [email, setEmail] = useState('');
  const create = useMutation({
    mutationFn: (to: string | null) =>
      apiFetch<InvitationCreated>('/v1/admin/invitations', { method: 'POST', body: JSON.stringify({ role, note: note.trim() || null, email: to }) }),
    onSuccess: () => {
      setNote('');
      setEmail('');
      setRole('user');
      void queryClient.invalidateQueries({ queryKey: INVITATIONS_KEY });
    },
  });
  if (create.data) {
    return (
      <div className="notice key-box">
        <p className="m-0" role="status">
          {create.data.email_sent && create.variables ? a.sentTo(create.variables) : a.linkReady} {a.validUntil(f.date(create.data.expires_at))}
        </p>
        <ShareLink url={create.data.url} label={a.link} title={APP_NAME} words={t.common.link}>
          <button type="button" className="button" onClick={() => create.reset()}>{a.inviteAnother}</button>
        </ShareLink>
      </div>
    );
  }
  const submit = (event: FormEvent) => {
    event.preventDefault();
    create.mutate(email.trim() || null);
  };
  return (
    <form className="form" onSubmit={submit}>
      <label className="field">
        <span>{a.note}</span>
        <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={80} />
      </label>
      {mail && (
        <label className="field">
          <span>{a.sendTo}</span>
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={254} autoComplete="off" />
        </label>
      )}
      <label className="field">
        <span>{a.role}</span>
        <select value={role} onChange={(e) => setRole(e.target.value as 'user' | 'admin')}>
          <option value="user">{a.roleUser}</option>
          <option value="admin">{a.roleAdmin}</option>
        </select>
      </label>
      {create.isError && <p className="error m-0" role="alert">{errorText(create.error)}</p>}
      <button type="submit" className="button primary" disabled={create.isPending}>{a.createInvitation}</button>
    </form>
  );
}

/** An open link: whom it is for, and taking it back. */
export function InvitationDetails({ invitation, onGone }: { invitation: InvitationRead; onGone: () => void }) {
  const a = useT().admin;
  const f = useFormat();
  const { toast } = useFeedback();
  const queryClient = useQueryClient();
  const revoke = useMutation({
    mutationFn: () => apiFetch<void>(`/v1/admin/invitations/${invitation.id}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast(a.revoked);
      void queryClient.invalidateQueries({ queryKey: INVITATIONS_KEY });
      onGone();
    },
  });
  return (
    <>
      <dl className="particulars">
        {invitation.purpose !== 'password_reset' && <><dt>{a.role}</dt><dd>{invitation.role === 'admin' ? a.roleAdmin : a.roleUser}</dd></>}
        {invitation.email && <><dt>{a.email}</dt><dd>{invitation.email}</dd></>}
        <dt>{a.valid}</dt>
        <dd>{f.date(invitation.expires_at)}</dd>
      </dl>
      {revoke.isError && <p className="error" role="alert">{errorText(revoke.error)}</p>}
      <button type="button" className="button wide" onClick={() => revoke.mutate()} disabled={revoke.isPending}>{a.revoke}</button>
    </>
  );
}
