import { useMemo, useRef, useState, type ChangeEvent } from 'react';
import { Link } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { groupKey, useGroupId } from '../hooks/useGroupData';
import { useRecipes } from '../hooks/useKitchen';
import { useDemo } from '../hooks/useMeta';
import { useT } from '../i18n';
import { apiFetch, errorText } from '../lib/api';
import { readExport, type AppFormat, type ImportedRecipe } from '../lib/import-apps';
import { newKey, shrinkImage, uploadPhoto } from '../lib/recipes';
import type { Recipe } from '../lib/types';

const fold = (value: string) => value.toLocaleLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').replace(/\s+/g, ' ').trim();

interface Found {
  format: AppFormat;
  recipes: ImportedRecipe[];
  unreadable: number;
}

interface Progress {
  done: number;
  saved: number;
  total: number;
  failed: { title: string; reason: string }[];
  stopped: boolean;
  finished: boolean;
}

/**
 * Recipes from the export of another app: the file is read on this device, each chosen recipe is
 * saved like one typed in, with its photo. Saving again after a stop creates nothing twice.
 */
export function AppImport() {
  const t = useT();
  const a = t.appImport;
  const gid = useGroupId();
  const queryClient = useQueryClient();
  const recipes = useRecipes();
  // A demo takes no photos: every visitor would see them
  const demo = useDemo();
  const [found, setFound] = useState<Found | null>(null);
  // null: what is not in the collection yet (decided once the collection is known)
  const [picked, setPicked] = useState<Set<number> | null>(null);
  const [error, setError] = useState('');
  const [reading, setReading] = useState(false);
  const [progress, setProgress] = useState<Progress | null>(null);
  // One key per file chosen: saving again after a stop or a failure replays what was saved
  const [run, setRun] = useState(newKey);
  const stop = useRef(false);

  const existing = useMemo(() => new Set((recipes.data ?? []).map((recipe) => fold(recipe.title))), [recipes.data]);
  const known = (item: ImportedRecipe) => existing.has(fold(item.recipe.title));
  const chosen = picked ?? new Set((found?.recipes ?? []).flatMap((item, index) => (known(item) ? [] : [index])));
  const setChosen = setPicked;

  const pick = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setError('');
    setFound(null);
    setProgress(null);
    setReading(true);
    try {
      const read = readExport(new Uint8Array(await file.arrayBuffer()));
      if (!read.recipes.length) {
        setError(a.noneFound);
      } else {
        setFound(read);
        setPicked(null);
        setRun(newKey());
      }
    } catch {
      setError(a.unknown);
    } finally {
      setReading(false);
    }
  };

  const toggle = (index: number) => {
    const next = new Set(chosen);
    if (next.has(index)) next.delete(index);
    else next.add(index);
    setChosen(next);
  };

  const save = async () => {
    if (!found) return;
    const order = [...chosen].sort((x, y) => x - y);
    stop.current = false;
    const state: Progress = { done: 0, saved: 0, total: order.length, failed: [], stopped: false, finished: false };
    setProgress({ ...state });
    for (const index of order) {
      if (stop.current) {
        state.stopped = true;
        break;
      }
      const item = found.recipes[index];
      const key = `${run.slice(0, 36)}-${index}`;
      try {
        const saved = await apiFetch<Recipe>(`/v1/groups/${gid}/recipes`, {
          method: 'POST',
          body: JSON.stringify(item.recipe),
          headers: { 'Idempotency-Key': key },
        });
        state.saved += 1;
        if (item.photo && saved.photos.length === 0 && !demo) {
          try {
            await uploadPhoto(gid, saved.id, await shrinkImage(item.photo), `${key}-p`);
          } catch (failure) {
            state.failed.push({ title: item.recipe.title, reason: a.photoFailed(errorText(failure)) });
          }
        }
      } catch (failure) {
        state.failed.push({ title: item.recipe.title, reason: errorText(failure) });
      }
      state.done += 1;
      setProgress({ ...state });
    }
    state.finished = true;
    setProgress({ ...state });
    void queryClient.invalidateQueries({ queryKey: groupKey(gid) });
  };

  const saving = progress !== null && !progress.finished;
  const names: Record<AppFormat, string> = { paprika: 'Paprika', nextcloud: 'Nextcloud Cookbook', mealie: 'Mealie', tandoor: 'Tandoor' };
  return (
    <div className="card form">
      <p className="subtle small m-0">{a.hint}</p>
      <label className="field">
        <span>{a.choose}</span>
        <input type="file" accept=".paprikarecipes,.paprikarecipe,.zip,.json,application/zip,application/json" onChange={(event) => void pick(event)} disabled={saving || !recipes.data} />
        <span className="hint">{a.where}</span>
      </label>
      {reading && <p className="subtle" role="status">{a.reading}</p>}
      {error && <p className="error" role="alert">{error}</p>}

      {found && (
        <section aria-labelledby="app-import-found">
          <h2 id="app-import-found" className="label">{a.found(found.recipes.length, names[found.format])}</h2>
          {found.unreadable > 0 && <p className="notice m-0">{a.unreadable(found.unreadable)}</p>}
          <div className="button-row mt-0">
            <button type="button" className="button small" disabled={saving} onClick={() => setChosen(new Set(found.recipes.map((_, index) => index)))}>{a.all}</button>
            <button type="button" className="button small" disabled={saving} onClick={() => setChosen(new Set())}>{a.none}</button>
          </div>
          <ul className="list">
            {found.recipes.map((item, index) => (
              <li key={index}>
                <label className="row pick">
                  <input type="checkbox" checked={chosen.has(index)} disabled={saving} onChange={() => toggle(index)} />
                  <span className="main">
                    <span className="title dish">{item.recipe.title}</span>
                    <span className="meta">
                      {[
                        a.facts(item.recipe.ingredients.length, item.recipe.steps.length),
                        item.photo ? a.withPhoto : null,
                        item.shortened ? a.shortened : null,
                      ].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                  {known(item) && <span className="badge">{a.already}</span>}
                </label>
              </li>
            ))}
          </ul>
          <div className="button-row">
            {saving ? (
              <button type="button" className="button" onClick={() => { stop.current = true; }}>{a.stop}</button>
            ) : (
              <button type="button" className="button primary" disabled={chosen.size === 0} onClick={() => void save()}>{a.save(chosen.size)}</button>
            )}
          </div>
        </section>
      )}

      {progress && (
        <div role="status">
          <progress max={progress.total} value={progress.done} aria-label={a.progressLabel} />
          <p className="m-0">
            {progress.finished
              ? progress.stopped ? a.stopped(progress.saved) : a.finished(progress.saved)
              : a.progress(progress.done, progress.total)}
          </p>
        </div>
      )}
      {progress?.failed.length ? (
        <ul className="list" aria-label={a.failedList}>
          {progress.failed.map((failure, index) => (
            <li key={index} className="row"><span className="main"><span className="title">{failure.title}</span><span className="meta">{failure.reason}</span></span></li>
          ))}
        </ul>
      ) : null}
      {progress?.finished && <div className="button-row mt-0"><Link className="button" to=".." relative="path">{a.toRecipes}</Link></div>}
    </div>
  );
}
