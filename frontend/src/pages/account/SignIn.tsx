import { useState, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useFeedback } from '../../components/feedback-context';
import { ME_KEY } from '../../hooks/useMe';
import { useMeta } from '../../hooks/useMeta';
import { useOidcLabel } from '../../hooks/useOidcLabel';
import { useSession } from '../../hooks/useSession';
import { useT } from '../../i18n';
import { apiFetch, errorText } from '../../lib/api';
import { startOidc } from '../../lib/oidc';

/** The link to the OIDC provider: make it (with the password), or remove it. */
export function ProviderLink() {
  const t = useT();
  const a = t.account;
  const me = useSession();
  const meta = useMeta();
  const provider = useOidcLabel();
  const { toast, confirm } = useFeedback();
  const queryClient = useQueryClient();
  const [password, setPassword] = useState('');
  const hasPassword = me.has_password !== false;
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
  // Without a password there would be no way in left
  if (me.oidc && (!hasPassword || meta.data?.password_login === false)) {
    return hasPassword ? null : <p className="subtle m-0">{a.onlyProvider(provider)}</p>;
  }
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!me.oidc) return link.mutate();
    if (await confirm(a.unlinkConfirm(provider), { confirmLabel: a.unlink, danger: true })) unlink.mutate();
  };
  const error = link.error ?? unlink.error;
  // Stays busy while the browser leaves the page
  const busy = link.isPending || link.isSuccess || unlink.isPending;
  return (
    <form className="form" onSubmit={(event) => void submit(event)}>
      {hasPassword && (
        <label className="field">
          <span>{me.oidc ? a.confirmPassword : a.linkPassword}</span>
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="current-password" />
        </label>
      )}
      {error && <p className="error m-0" role="alert">{errorText(error)}</p>}
      <button type="submit" className={me.oidc ? 'button' : 'button primary'} disabled={busy || (hasPassword && !password)}>
        {me.oidc ? a.unlink : busy ? t.oidc.redirecting(provider) : t.oidc.link(provider)}
      </button>
    </form>
  );
}
