import { useState, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useFeedback } from '../../components/feedback-context';
import { DEVICES_KEY } from '../../hooks/useDevices';
import { ME_KEY } from '../../hooks/useMe';
import { useOidcLabel } from '../../hooks/useOidcLabel';
import { useSession } from '../../hooks/useSession';
import { useT } from '../../i18n';
import { apiFetch } from '../../lib/api';
import { Refusal } from './Reauth';

function useAfterChange(onDone: () => void) {
  const queryClient = useQueryClient();
  const { toast } = useFeedback();
  return (message: string) => {
    toast(message);
    void queryClient.invalidateQueries({ queryKey: DEVICES_KEY });
    void queryClient.invalidateQueries({ queryKey: ME_KEY });
    onDone();
  };
}

/** Change the password, or set the first one. */
export function PasswordForm({ onDone }: { onDone: () => void }) {
  const t = useT();
  const a = t.account;
  const me = useSession();
  const hasPassword = me.has_password !== false;
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [repeat, setRepeat] = useState('');
  const [problem, setProblem] = useState('');
  const done = useAfterChange(onDone);
  const change = useMutation({
    mutationFn: () =>
      apiFetch<void>('/v1/account/password', {
        method: 'POST',
        body: JSON.stringify({ current_password: hasPassword ? current : null, new_password: next }),
      }),
    onSuccess: () => done(hasPassword ? a.passwordChanged : a.passwordSet),
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (next.length < 12) return setProblem(t.auth.passwordTooShort);
    if (next !== repeat) return setProblem(t.auth.passwordMismatch);
    setProblem('');
    change.mutate();
  };
  return (
    <>
      <form className="form" onSubmit={submit}>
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
        {problem ? <p className="error m-0" role="alert">{problem}</p> : <Refusal error={change.error} />}
        <button type="submit" className="button primary" disabled={change.isPending}>{t.common.save}</button>
      </form>
      {me.oidc && hasPassword && <RemovePassword onDone={onDone} />}
    </>
  );
}

/** Log in with the provider only: needs a fresh login there (the server answers reauth_required). */
function RemovePassword({ onDone }: { onDone: () => void }) {
  const a = useT().account;
  const provider = useOidcLabel();
  const { confirm } = useFeedback();
  const done = useAfterChange(onDone);
  const remove = useMutation({
    mutationFn: () => apiFetch<void>('/v1/account/password', { method: 'DELETE' }),
    onSuccess: () => done(a.passwordRemoved(provider)),
  });
  const ask = async () => {
    if (await confirm(a.removePasswordConfirm(provider), { confirmLabel: a.removePassword, danger: true })) remove.mutate();
  };
  return (
    <section className="aside form">
      <h3>{a.withoutPassword}</h3>
      <p className="subtle small m-0">{a.removePasswordHint(provider)}</p>
      <Refusal error={remove.error} />
      <button type="button" className="button" onClick={() => void ask()} disabled={remove.isPending}>{a.removePassword}</button>
    </section>
  );
}
