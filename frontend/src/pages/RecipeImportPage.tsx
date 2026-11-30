import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { ChevronLeftIcon } from '../components/Icons';
import { useGroupId } from '../hooks/useGroupData';
import { useT } from '../i18n';
import { apiFetch, errorText } from '../lib/api';
import type { RecipeDraft } from '../lib/types';

/** Read a recipe from a web address; the result opens in the form to be read through. */
export function RecipeImportPage() {
  const t = useT();
  const r = t.recipes;
  const gid = useGroupId();
  const navigate = useNavigate();
  const [url, setUrl] = useState('');
  const load = useMutation({
    mutationFn: () => apiFetch<RecipeDraft>(`/v1/groups/${gid}/recipes/import-url`, { method: 'POST', body: JSON.stringify({ url: url.trim() }) }),
    onSuccess: (draft) => navigate('../new', { relative: 'path', state: { draft } }),
  });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (url.trim()) load.mutate();
  };
  return (
    <>
      <p className="m-0"><Link className="back" to=".." relative="path"><ChevronLeftIcon />{r.title}</Link></p>
      <h1>{r.importTitle}</h1>
      <form className="card form" onSubmit={submit}>
        <label className="field">
          <span>{r.importUrl}</span>
          <input type="url" inputMode="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" required
            maxLength={2000} autoComplete="off" autoCapitalize="none" spellCheck={false} />
          <span className="hint">{r.importHint}</span>
        </label>
        {load.isError && <p className="error" role="alert">{errorText(load.error)}</p>}
        <div className="button-row mt-0">
          <button type="submit" className="button primary" disabled={load.isPending}>{load.isPending ? r.importing : r.importLoad}</button>
        </div>
      </form>
      <p className="subtle small">{r.importNote}</p>
    </>
  );
}
