import { useState, type FormEvent } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useFeedback } from '../../components/feedback-context';
import { useSession } from '../../hooks/useSession';
import { useSignedOut } from '../../hooks/useSignedOut';
import { useT } from '../../i18n';
import { apiFetch } from '../../lib/api';
import type { DeletionPreview } from '../../lib/types';
import { Refusal } from './Reauth';

/** Ends the account: what happens to the households is said before. */
export function DeleteAccount() {
  const a = useT().account;
  const { confirm } = useFeedback();
  const signedOut = useSignedOut();
  const hasPassword = useSession().has_password !== false;
  const [password, setPassword] = useState('');
  const preview = useQuery({
    queryKey: ['deletion-preview'],
    queryFn: () => apiFetch<DeletionPreview>('/v1/account/deletion-preview'),
  }).data;
  const remove = useMutation({
    mutationFn: () =>
      apiFetch<void>('/v1/account', { method: 'DELETE', body: JSON.stringify({ password: hasPassword ? password : null }) }),
    onSuccess: signedOut,
  });
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (await confirm(a.deleteConfirm, { confirmLabel: a.deleteSubmit, danger: true })) remove.mutate();
  };
  return (
    <form className="form" onSubmit={(event) => void submit(event)}>
      {preview && preview.groups_deleted.length > 0 && <p className="m-0">{a.deleteGroups(preview.groups_deleted.map((g) => g.name).join(', '))}</p>}
      {preview?.admin_handover.map((h) => <p key={h.group_id} className="m-0">{a.deleteHandover(h.group_name, h.new_admin_name)}</p>)}
      {hasPassword && (
        <label className="field">
          <span>{a.deleteConfirmPassword}</span>
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="current-password" />
        </label>
      )}
      <Refusal error={remove.error} />
      <button type="submit" className="button primary danger" disabled={remove.isPending || (hasPassword && !password)}>{a.deleteSubmit}</button>
    </form>
  );
}
