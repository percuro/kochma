import { useNavigate } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ME_KEY } from '../hooks/useMe';
import { useT } from '../i18n';
import { apiFetch, errorText } from '../lib/api';
import { useFeedback } from './feedback-context';

/** Log out of this device, after asking: nothing of the person stays on it (see AppLayout). */
export function Logout() {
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
