import { useMutation } from '@tanstack/react-query';
import { useFeedback } from '../components/feedback-context';
import { useT } from '../i18n';
import { apiFetch, errorText } from '../lib/api';
import { useSignedOut } from './useSignedOut';

/** Log out of this device, after asking: nothing of the person stays on it (see AppLayout). */
export function useLogout() {
  const t = useT();
  const { confirm, toast } = useFeedback();
  const signedOut = useSignedOut();
  const logout = useMutation({
    mutationFn: () => apiFetch<void>('/v1/auth/logout', { method: 'POST' }),
    onSuccess: signedOut,
    onError: (error) => toast(errorText(error)),
  });
  const ask = async () => {
    if (await confirm(t.auth.confirmLogout, { confirmLabel: t.auth.logout })) logout.mutate();
  };
  return { ask: () => void ask(), busy: logout.isPending };
}
