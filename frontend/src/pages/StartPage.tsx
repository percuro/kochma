import { lazy, Suspense, useState, type FormEvent } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { apiFetch, errorText } from '../lib/api';
import type { Group } from '../lib/types';
import { ME_KEY } from '../hooks/useMe';
import { useSession } from '../hooks/useSession';
import { readLastGroup, readLastPlace } from '../lib/storage';
import { useI18n, useT } from '../i18n';

export function StartPage() {
  const t = useT();
  const me = useSession();
  const [params] = useSearchParams();
  if (me.groups.length > 0) {
    const remembered = readLastGroup();
    const target = me.groups.find((g) => g.id === remembered) ?? me.groups[0];
    // The shortcuts at the app's icon (vite.config.ts) start here, where the household is known;
    // without one it goes on where the app was used last: in the shop that is the list
    const open = params.get('open');
    const last = readLastPlace();
    const place = last === 'pantry' && target.uses_pantry === false ? 'plan' : last;
    const page = open === 'shopping' ? '/shopping' : open === 'add' ? '/recipes?open=add' : `/${place}`;
    return <Navigate to={`/g/${target.id}${page}`} replace />;
  }
  return (
    <>
      <h1>{t.start.welcome}</h1>
      <p>{t.start.intro}</p>
      <div className="card"><CreateGroup /></div>
      <FoldedImport />
    </>
  );
}

// Moving a household is rare: its code (and the unzipping of photos) loads when it is opened
const ImportForm = lazy(() => import('./HouseholdImport').then((module) => ({ default: module.HouseholdImport })));

/** A household from an export file of another instance. */
export function HouseholdImport() {
  const t = useT();
  return <Suspense fallback={<p className="subtle">{t.common.loading}</p>}><ImportForm /></Suspense>;
}

/** Folded away under the form for a new one. */
function FoldedImport() {
  const h = useT().householdImport;
  const [open, setOpen] = useState(false);
  return (
    <details className="mt-1" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="link-button">{h.title}</summary>
      {open && (
        <div className="card">
          <p className="subtle mt-0">{h.intro}</p>
          <HouseholdImport />
        </div>
      )}
    </details>
  );
}

export function CreateGroup() {
  const t = useT();
  const { lang } = useI18n();
  const [name, setName] = useState('');
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const create = useMutation({
    // The household's first units and aisles are written in the language the person uses now
    mutationFn: () => apiFetch<Group>('/v1/groups', { method: 'POST', body: JSON.stringify({ name, language: lang }) }),
    onSuccess: (group) => {
      // Navigate first, then reload "me"; otherwise the start page redirects to the household first
      navigate(`/g/${group.id}/household`);
      void queryClient.invalidateQueries({ queryKey: ME_KEY });
    },
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    create.mutate();
  };
  return (
    <form className="form" onSubmit={submit}>
      <label className="field">
        <span>{t.start.groupName}</span>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder={t.start.groupNamePlaceholder} required maxLength={80} />
      </label>
      {create.isError && <p className="error" role="alert">{errorText(create.error)}</p>}
      <button type="submit" className="button primary" disabled={create.isPending}>{t.start.create}</button>
    </form>
  );
}
