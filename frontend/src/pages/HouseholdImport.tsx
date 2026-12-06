import { useRef, useState, type ChangeEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { ME_KEY } from '../hooks/useMe';
import { useFormat } from '../hooks/useFormat';
import { useT } from '../i18n';
import { apiFetch, errorText } from '../lib/api';
import { photosFromZip, type ImportDone, type ImportPreview } from '../lib/household-import';
import { newKey, uploadPhoto } from '../lib/recipes';

interface Progress {
  done: number;
  total: number;
  failed: number;
}

/** A new household from an export file (moving from another instance), photos included. */
export function HouseholdImport() {
  const t = useT();
  const h = t.householdImport;
  const f = useFormat();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [file, setFile] = useState<Blob | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [zip, setZip] = useState<File | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<Progress | null>(null);
  const run = useRef(newKey());

  const choose = async (event: ChangeEvent<HTMLInputElement>) => {
    const chosen = event.target.files?.[0];
    setPreview(null);
    setError('');
    if (!chosen) return;
    setBusy(true);
    try {
      setFile(chosen);
      setPreview(await apiFetch<ImportPreview>('/v1/groups/import/preview', { method: 'POST', body: chosen, headers: { 'Content-Type': 'application/json' } }));
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  };

  const start = async () => {
    if (!file) return;
    setBusy(true);
    setError('');
    try {
      const done = await apiFetch<ImportDone>('/v1/groups/import', { method: 'POST', body: file, headers: { 'Content-Type': 'application/json' } });
      if (zip) {
        const { photos } = photosFromZip(new Uint8Array(await zip.arrayBuffer()), done.recipes, done.products);
        const state: Progress = { done: 0, total: photos.length, failed: 0 };
        setProgress({ ...state });
        for (const [index, item] of photos.entries()) {
          try {
            if (item.productId !== undefined) {
              // A product's own photo: it replaces, so a repeat does no harm
              await apiFetch(`/v1/groups/${done.group_id}/products/${item.productId}/photo`, { method: 'PUT', body: item.photo, headers: { 'Content-Type': item.photo.type || 'image/jpeg' } });
            } else {
              await uploadPhoto(done.group_id, item.recipeId, item.photo, `${run.current.slice(0, 36)}-${index}`, done.photo_credits?.[item.key]);
            }
          } catch {
            state.failed += 1;
          }
          state.done += 1;
          setProgress({ ...state });
        }
      }
      await queryClient.invalidateQueries({ queryKey: ME_KEY });
      navigate(`/g/${done.group_id}/household`);
    } catch (failure) {
      setError(errorText(failure));
      setBusy(false);
    }
  };

  return (
    <div className="form">
      <p className="subtle m-0">{h.intro}</p>
      <label className="field">
        <span>{h.file}</span>
        <input type="file" accept="application/json,.json" onChange={(event) => void choose(event)} disabled={busy} />
      </label>
      {preview && (
        <div className="notice info" role="status">
          <p className="m-0">
            <strong>{preview.name}</strong>
            {preview.exported_at && <> · {h.exportedOn(f.date(preview.exported_at.slice(0, 10)))}</>}
            <br />
            {h.holds(preview.counts.recipes, preview.counts.products, preview.counts.stock, preview.counts.plan)}
            {preview.ratings_left_out > 0 && <><br />{h.ratingsLeftOut(preview.ratings_left_out)}</>}
          </p>
        </div>
      )}
      {preview && preview.counts.photos > 0 && (
        <label className="field">
          <span>{h.photos(preview.counts.photos)} <span className="hint">{h.photosHint}</span></span>
          <input type="file" accept="application/zip,.zip" onChange={(event) => setZip(event.target.files?.[0] ?? null)} disabled={busy} />
        </label>
      )}
      {progress && (
        <p role="status" className="m-0">
          <progress value={progress.done} max={progress.total} aria-label={h.uploading} /> {h.uploaded(progress.done, progress.total)}
          {progress.failed > 0 && <> · {h.photoFailed(progress.failed)}</>}
        </p>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      <div className="button-row mt-0">
        <button type="button" className="button primary" disabled={!preview || busy} onClick={() => void start()}>{h.start}</button>
      </div>
    </div>
  );
}
