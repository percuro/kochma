import { useState, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useFeedback } from '../../components/feedback-context';
import { ME_KEY } from '../../hooks/useMe';
import { useMeta } from '../../hooks/useMeta';
import { useSession } from '../../hooks/useSession';
import { useT } from '../../i18n';
import { apiFetch } from '../../lib/api';
import { Refusal } from './Reauth';

/** The confirmed address (for "forgot password"), one waiting for confirmation, and changing it. */
export function EmailForm() {
  const a = useT().account;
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
  const submit = (event: FormEvent) => {
    event.preventDefault();
    change.mutate();
  };
  return (
    <>
      {me.email_pending && (
        <div className="notice">
          <p role="status">{a.emailPending(me.email_pending)}</p>
          <button type="button" className="button small" onClick={() => cancel.mutate()} disabled={cancel.isPending}>{a.emailCancel}</button>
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
        <Refusal error={change.error ?? cancel.error ?? remove.error} />
        <div className="button-row">
          {meta.data?.mail && (
            <button type="submit" className="button primary" disabled={change.isPending || !email.trim()}>{a.emailSend}</button>
          )}
          {me.email && (
            <button type="button" className="button" onClick={() => remove.mutate()} disabled={remove.isPending || (hasPassword && !password)}>{a.emailRemove}</button>
          )}
        </div>
      </form>
    </>
  );
}
