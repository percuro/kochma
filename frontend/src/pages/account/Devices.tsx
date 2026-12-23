import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useFeedback } from '../../components/feedback-context';
import { queryState } from '../../components/queryState';
import { DEVICES_KEY, useDevices } from '../../hooks/useDevices';
import { useFormat } from '../../hooks/useFormat';
import { useOidcLabel } from '../../hooks/useOidcLabel';
import { useT } from '../../i18n';
import { apiFetch, errorText } from '../../lib/api';

export function Devices() {
  const a = useT().account;
  const f = useFormat();
  const provider = useOidcLabel();
  const { toast } = useFeedback();
  const queryClient = useQueryClient();
  const devices = useDevices();
  const refresh = () => queryClient.invalidateQueries({ queryKey: DEVICES_KEY });
  const revoke = useMutation({
    mutationFn: (id: number) => apiFetch<void>(`/v1/account/sessions/${id}`, { method: 'DELETE' }),
    onSuccess: refresh,
  });
  const revokeOthers = useMutation({
    mutationFn: () => apiFetch<void>('/v1/account/sessions/revoke-others', { method: 'POST' }),
    onSuccess: () => {
      toast(a.signedOutOthers);
      void refresh();
    },
  });
  const state = queryState([devices], !!devices.data);
  if (state) return state;
  const others = devices.data!.filter((device) => !device.current).length;
  return (
    <>
      <ul className="list">
        {devices.data!.map((device) => (
          <li key={device.id} className="row wrap">
            <span className="main">
              <span className="title">{device.device ?? a.unknownDevice}</span>
              <span className="meta">
                {[
                  device.current && a.thisDevice,
                  device.auth_method === 'oidc' && a.viaProvider(provider),
                  a.lastSeen(f.date(device.last_seen_at ?? device.created_at)),
                ].filter(Boolean).join(' · ')}
              </span>
            </span>
            {!device.current && (
              <button type="button" className="button small" onClick={() => revoke.mutate(device.id)} disabled={revoke.isPending}>{a.signOutDevice}</button>
            )}
          </li>
        ))}
      </ul>
      {others > 1 && (
        <button type="button" className="button wide" onClick={() => revokeOthers.mutate()} disabled={revokeOthers.isPending}>{a.signOutOthers}</button>
      )}
      {(revoke.isError || revokeOthers.isError) && <p className="error" role="alert">{errorText(revoke.error ?? revokeOthers.error)}</p>}
    </>
  );
}
