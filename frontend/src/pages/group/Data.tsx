import { useState, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { useFeedback } from '../../components/feedback-context';
import { queryState } from '../../components/queryState';
import { useFormat } from '../../hooks/useFormat';
import { useAudit, useMemberNames } from '../../hooks/useGroupData';
import { ME_KEY } from '../../hooks/useMe';
import { useT } from '../../i18n';
import { apiFetch, apiUrl, errorText } from '../../lib/api';
import type { Group } from '../../lib/types';

/** What an entry is about, where the server noted it: a title, or the two things that became one. */
function auditSubject(diff: Record<string, unknown> | null): string | null {
  if (typeof diff?.title === 'string') return diff.title;
  if (typeof diff?.from === 'string' && typeof diff?.into === 'string') return `${diff.from} → ${diff.into}`;
  return null;
}

/** Everything the household keeps, to take along: one JSON document and the photos as a ZIP. */
export function Downloads({ group }: { group: Group }) {
  const g = useT().group;
  const path = `/v1/groups/${group.id}`;
  return (
    <div className="form">
      <a className="button wide" href={apiUrl(`${path}/export.json`)} download>{g.exportJson}</a>
      <a className="button wide" href={apiUrl(`${path}/photos.zip`)} download>{g.exportPhotos}</a>
    </div>
  );
}

export function AuditLog() {
  const g = useT().group;
  const f = useFormat();
  const audit = useAudit();
  const name = useMemberNames();
  return queryState([audit], !!audit.data) ?? (
    <ul className="list">
      {audit.data!.map((entry) => (
        <li key={entry.id} className="row">
          <span className="main">
            <span className="title">{g.auditEntry(g.entities[entry.entity] ?? entry.entity, g.actions[entry.action] ?? entry.action)}</span>
            <span className="meta">{[auditSubject(entry.diff), name(entry.user_id), f.date(entry.created_at)].filter(Boolean).join(' · ')}</span>
          </span>
        </li>
      ))}
    </ul>
  );
}

export function DeleteGroup({ group }: { group: Group }) {
  const g = useT().group;
  const { toast } = useFeedback();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  // Not useGroupMutation: refetching the deleted group would flash "not found"
  const remove = useMutation({
    mutationFn: () => apiFetch<void>(`/v1/groups/${group.id}`, { method: 'DELETE', body: JSON.stringify({ name }) }),
    onSuccess: async () => {
      toast(g.deleted);
      navigate('/', { replace: true });
      queryClient.removeQueries({ queryKey: ['group', group.id] });
      await queryClient.invalidateQueries({ queryKey: ME_KEY });
    },
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    remove.mutate();
  };
  return (
    <form className="form" onSubmit={submit}>
      <label className="field">
        <span>{g.deleteConfirmName(group.name)}</span>
        <input value={name} onChange={(e) => setName(e.target.value)} required autoComplete="off" />
      </label>
      {remove.isError && <p className="error m-0" role="alert">{errorText(remove.error)}</p>}
      <button type="submit" className="button primary danger" disabled={remove.isPending || name.trim() !== group.name.trim()}>
        {g.deleteSubmit}
      </button>
    </form>
  );
}
