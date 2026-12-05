import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useFeedback } from '../components/feedback-context';
import { ChevronLeftIcon } from '../components/Icons';
import { queryState } from '../components/queryState';
import { useFormat } from '../hooks/useFormat';
import { groupKey, useGroupId } from '../hooks/useGroupData';
import { useRecipe } from '../hooks/useKitchen';
import { useDemo } from '../hooks/useMeta';
import { useT } from '../i18n';
import { apiFetch, errorText } from '../lib/api';
import { parseFraction, showAmount } from '../lib/fraction';
import { intlLocale } from '../lib/format';
import { linesFromText, minutesFromText, stepsFromText, tagsFromText, textFromIngredients, textFromLines, textFromSteps } from '../lib/recipe-form';
import { importPhotos, type ImportPhoto } from '../lib/import-photos';
import { MAX_PHOTOS_PER_RECIPE, newKey, photoUrl, shrinkImage, uploadPhoto } from '../lib/recipes';
import type { MealKind, ParsedLine, Photo, Recipe, RecipeDraft, RecipeWrite } from '../lib/types';

const MEAL_KINDS: MealKind[] = ['breakfast', 'main', 'snack'];

interface Fields {
  title: string;
  description: string;
  servings: string;
  prep: string;
  cook: string;
  tags: string;
  ingredients: string;
  steps: string;
  notes: string;
  prepAhead: string;
  sourceUrl: string;
  sourceName: string;
}

const EMPTY: Fields = { title: '', description: '', servings: '4', prep: '', cook: '', tags: '', ingredients: '', steps: '', notes: '', prepAhead: '', sourceUrl: '', sourceName: '' };
const text = (value: string | number | null | undefined) => (value === null || value === undefined ? '' : String(value));

function fieldsOf(recipe: Recipe, locale: string): Fields {
  return {
    title: recipe.title,
    description: text(recipe.description),
    servings: String(recipe.servings),
    prep: text(recipe.prep_minutes),
    cook: text(recipe.cook_minutes),
    tags: recipe.tags.join(', '),
    ingredients: textFromIngredients(recipe.ingredients, locale),
    steps: textFromSteps(recipe.steps),
    notes: text(recipe.notes),
    prepAhead: text(recipe.prep_ahead),
    sourceUrl: text(recipe.source_url),
    sourceName: text(recipe.source_name),
  };
}

function fieldsOfDraft(draft: RecipeDraft): Fields {
  return {
    title: draft.title,
    description: text(draft.description),
    servings: String(draft.servings ?? 4),
    prep: text(draft.prep_minutes),
    cook: text(draft.cook_minutes),
    tags: draft.tags.join(', '),
    ingredients: textFromLines(draft.ingredients),
    steps: textFromSteps(draft.steps),
    notes: text(draft.notes),
    prepAhead: text(draft.prep_ahead),
    sourceUrl: text(draft.source_url),
    sourceName: text(draft.source_name),
  };
}

/** A new recipe (empty or filled by an import), or an existing one to change. */
export function RecipeFormPage() {
  const format = useFormat();
  const locale = intlLocale(format.lang);
  const id = Number(useParams().recipeId);
  const editing = Number.isInteger(id) && id > 0;
  const recipe = useRecipe(id, editing);
  const state = useLocation().state as { draft?: RecipeDraft; photosId?: string | null } | null;
  const draft = state?.draft ?? null;
  if (editing) {
    return queryState([recipe], !!recipe.data) ?? <RecipeForm key={recipe.data!.version} recipe={recipe.data!} draft={null} initial={fieldsOf(recipe.data!, locale)} sources={[]} />;
  }
  return <RecipeForm recipe={null} draft={draft} initial={draft ? fieldsOfDraft(draft) : EMPTY} sources={importPhotos(state?.photosId)} />;
}

interface Picked {
  key: string;
  blob: Blob;
  url: string;
}

function RecipeForm({ recipe, draft, initial, sources }: { recipe: Recipe | null; draft: RecipeDraft | null; initial: Fields; sources: ImportPhoto[] }) {
  const t = useT();
  const r = t.recipes;
  const f = t.recipeForm;
  const gid = useGroupId();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { toast, confirm } = useFeedback();
  const [fields, setFields] = useState(initial);
  // The meals it suits: the plan offers it first for those
  const [meals, setMeals] = useState<MealKind[]>(recipe?.meals ?? draft?.meals ?? []);
  const toggleMeal = (kind: MealKind) =>
    setMeals((current) => (current.includes(kind) ? current.filter((item) => item !== kind) : [...current, kind]));
  const [removed, setRemoved] = useState<number[]>([]);
  const [picked, setPicked] = useState<Picked[]>([]);
  // A demo takes no photos: every visitor would see them
  const demo = useDemo();
  const [takeImage, setTakeImage] = useState(!!draft?.image_url && !demo);
  // Photos the recipe was read from: a page of a book is rarely the picture of the dish, so none is taken unasked
  const [taken, setTaken] = useState<string[]>([]);
  const [key] = useState(newKey);
  const base = `/v1/groups/${gid}/recipes`;
  // Title, ingredients and steps are what a recipe needs; the rest is open when it says something
  const [more, setMore] = useState(
    () =>
      !!(initial.description || initial.prep || initial.cook || initial.tags || initial.notes || initial.prepAhead || initial.sourceUrl || initial.sourceName)
      || (recipe?.meals ?? draft?.meals ?? []).length > 0 || (recipe?.photos.length ?? 0) > 0 || !!draft?.image_url || sources.length > 0,
  );

  const set = (name: keyof Fields) => (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setFields((current) => ({ ...current, [name]: event.target.value }));

  // Previews of picked photos are released when the form goes
  const urls = useRef<string[]>([]);
  useEffect(() => () => urls.current.forEach((url) => URL.revokeObjectURL(url)), []);

  const kept = (recipe?.photos ?? []).filter((photo) => !removed.includes(photo.id));
  const room = MAX_PHOTOS_PER_RECIPE - kept.length - picked.length - taken.length - (takeImage ? 1 : 0);
  const pick = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = [...(event.target.files ?? [])].slice(0, Math.max(0, room));
    event.target.value = '';
    for (const file of files) {
      const blob = await shrinkImage(file);
      const url = URL.createObjectURL(blob);
      urls.current.push(url);
      setPicked((current) => [...current, { key: newKey(), blob, url }]);
    }
  };

  const save = useMutation({
    mutationFn: async () => {
      const body: RecipeWrite = {
        title: fields.title.trim(),
        description: fields.description.trim() || null,
        servings: Math.max(1, Math.round(Number(fields.servings)) || 1),
        prep_minutes: minutesFromText(fields.prep),
        cook_minutes: minutesFromText(fields.cook),
        source_url: fields.sourceUrl.trim() || null,
        source_name: fields.sourceName.trim() || null,
        notes: fields.notes.trim() || null,
        prep_ahead: fields.prepAhead.trim() || null,
        meals: MEAL_KINDS.filter((kind) => meals.includes(kind)),
        tags: tagsFromText(fields.tags),
        ingredients: linesFromText(fields.ingredients),
        steps: stepsFromText(fields.steps),
        version: recipe?.version ?? null,
      };
      const saved = recipe
        ? await apiFetch<Recipe>(`${base}/${recipe.id}`, { method: 'PUT', body: JSON.stringify(body) })
        : await apiFetch<Recipe>(base, { method: 'POST', body: JSON.stringify(body), headers: { 'Idempotency-Key': key } });
      // The recipe is saved; a photo that fails does not undo that
      let photoError: unknown = null;
      const attempt = async (run: () => Promise<unknown>) => {
        try {
          await run();
        } catch (error) {
          photoError ??= error;
        }
      };
      for (const photoId of removed) await attempt(() => apiFetch(`${base}/${saved.id}/photos/${photoId}`, { method: 'DELETE' }));
      for (const photo of picked) await attempt(() => uploadPhoto(gid, saved.id, photo.blob, photo.key));
      for (const photo of sources.filter((source) => taken.includes(source.key))) {
        await attempt(() => uploadPhoto(gid, saved.id, photo.blob, photo.key));
      }
      if (takeImage && draft?.image_url) {
        const url = draft.image_url;
        await attempt(() => apiFetch<Photo>(`${base}/${saved.id}/photos/from-url`, { method: 'POST', body: JSON.stringify({ url }) }));
      }
      return { saved, photoError };
    },
    onSuccess: async ({ saved, photoError }) => {
      await queryClient.invalidateQueries({ queryKey: groupKey(gid) });
      toast(photoError ? f.photoFailed(errorText(photoError)) : t.common.saved);
      navigate(`/g/${gid}/recipes/${saved.id}`, { replace: true });
    },
  });

  const remove = useMutation({
    mutationFn: () => apiFetch(`${base}/${recipe!.id}`, { method: 'DELETE' }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: groupKey(gid) });
      toast(t.common.deleted);
      navigate(`/g/${gid}/recipes`, { replace: true });
    },
  });
  const askRemove = async () => {
    if (await confirm(f.confirmDelete(recipe!.title), { confirmLabel: t.common.delete, danger: true })) remove.mutate();
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (fields.title.trim()) save.mutate();
  };

  return (
    <>
      <p className="m-0">
        <Link className="back" to={recipe ? `/g/${gid}/recipes/${recipe.id}` : `/g/${gid}/recipes`}><ChevronLeftIcon />{recipe ? recipe.title : r.title}</Link>
      </p>
      <h1>{recipe ? f.editTitle : draft ? f.importedTitle : f.newTitle}</h1>
      {draft && <p className="notice info">{f.importedHint}</p>}
      {draft && draft.warnings.length > 0 && (
        <div className="notice warn-box" role="note">
          <div>
            <p className="m-0"><strong>{f.unclear}</strong></p>
            <ul className="plain-list">{draft.warnings.map((warning, index) => <li key={index}>{warning}</li>)}</ul>
          </div>
        </div>
      )}
      <form className="form" onSubmit={submit}>
        <section className="card form">
          <label className="field">
            <span>{f.title}</span>
            <input value={fields.title} onChange={set('title')} required maxLength={160} autoComplete="off" />
          </label>
          <label className="field">
            <span>{r.ingredients}</span>
            <textarea value={fields.ingredients} onChange={set('ingredients')} rows={8} spellCheck={false} aria-describedby="ingredients-hint" />
            <span className="hint" id="ingredients-hint">{f.ingredientsHint}</span>
          </label>
          <IngredientPreview text={fields.ingredients} />
          <label className="field servings-field">
            <span>{f.servings}</span>
            <input type="number" inputMode="numeric" min={1} max={999} value={fields.servings} onChange={set('servings')} required />
          </label>
          <label className="field">
            <span>{r.steps}</span>
            <textarea value={fields.steps} onChange={set('steps')} rows={10} aria-describedby="steps-hint" />
            <span className="hint" id="steps-hint">{f.stepsHint}</span>
          </label>
        </section>

        {/* Everything a recipe may say besides: folded while there is nothing in it */}
        <details className="card more-fields" open={more} onToggle={(event) => setMore(event.currentTarget.open)}>
          <summary><h2 className="inline">{f.more}</h2><span className="subtle small">{f.moreHint}</span></summary>
          <div className="form">
            <label className="field">
              <span>{f.description} <span className="hint">{f.optional}</span></span>
              <textarea value={fields.description} onChange={set('description')} rows={2} maxLength={2000} />
            </label>
            <div className="grid-2">
              <label className="field">
                <span>{f.prep}</span>
                <input type="number" inputMode="numeric" min={0} max={10000} value={fields.prep} onChange={set('prep')} />
              </label>
              <label className="field">
                <span>{f.cookTime}</span>
                <input type="number" inputMode="numeric" min={0} max={10000} value={fields.cook} onChange={set('cook')} />
              </label>
            </div>
            <label className="field">
              <span>{f.tags} <span className="hint">{f.tagsHint}</span></span>
              <input value={fields.tags} onChange={set('tags')} autoComplete="off" autoCapitalize="none" />
            </label>
            <div className="field">
              <span id="recipe-meals">{f.meals} <span className="hint">{f.mealsHint}</span></span>
              <div className="chips" role="group" aria-labelledby="recipe-meals">
                {MEAL_KINDS.map((kind) => (
                  <button key={kind} type="button" className="chip" aria-pressed={meals.includes(kind)} onClick={() => toggleMeal(kind)}>
                    {t.plan.kinds[kind]}
                  </button>
                ))}
              </div>
            </div>
            {!demo && <>
            <h3 className="label m-0">{f.photos}</h3>
            {(kept.length > 0 || picked.length > 0) && (
              <ul className="photo-grid">
                {kept.map((photo) => (
                  <li key={photo.id}>
                    <img src={photoUrl(gid, photo.file, 'small')} alt="" />
                    <button type="button" className="button small" onClick={() => setRemoved((current) => [...current, photo.id])}>{f.removePhoto}</button>
                  </li>
                ))}
                {picked.map((photo) => (
                  <li key={photo.key}>
                    <img src={photo.url} alt="" />
                    <button type="button" className="button small" onClick={() => setPicked((current) => current.filter((p) => p.key !== photo.key))}>{f.removePhoto}</button>
                  </li>
                ))}
              </ul>
            )}
            {sources.length > 0 && (
              <fieldset className="plain">
                <legend>{f.sourcePhotos}</legend>
                <ul className="photo-grid">
                  {sources.map((photo, index) => (
                    <li key={photo.key}>
                      <img src={photo.url} alt="" />
                      <label className="check">
                        <input type="checkbox" checked={taken.includes(photo.key)} disabled={!taken.includes(photo.key) && room <= 0}
                          onChange={(e) => setTaken((current) => (e.target.checked ? [...current, photo.key] : current.filter((key) => key !== photo.key)))} />
                        <span>{f.takeSourcePhoto(index + 1)}</span>
                      </label>
                    </li>
                  ))}
                </ul>
              </fieldset>
            )}
            {draft?.image_url && (
              <label className="check">
                <input type="checkbox" checked={takeImage} onChange={(e) => setTakeImage(e.target.checked)} />
                <span>{f.takeImage}</span>
              </label>
            )}
            {room > 0 ? (
              <label className="field">
                <span>{f.addPhoto}</span>
                <input type="file" accept="image/jpeg,image/png,image/webp,image/avif,image/heic" multiple onChange={pick} />
              </label>
            ) : <p className="subtle small m-0">{f.photoLimit(MAX_PHOTOS_PER_RECIPE)}</p>}
            </>}
            <label className="field">
              <span>{r.notes} <span className="hint">{f.optional}</span></span>
              <textarea value={fields.notes} onChange={set('notes')} rows={3} maxLength={10000} />
            </label>
            <label className="field">
              <span>{f.prepAhead} <span className="hint">{f.optional}</span></span>
              <input value={fields.prepAhead} onChange={set('prepAhead')} maxLength={300} placeholder={f.prepAheadPlaceholder} />
              <span className="hint">{f.prepAheadHint}</span>
            </label>
            <div className="grid-2">
              <label className="field">
                <span>{f.sourceUrl} <span className="hint">{f.optional}</span></span>
                <input type="url" inputMode="url" value={fields.sourceUrl} onChange={set('sourceUrl')} maxLength={500} placeholder="https://" autoComplete="off" />
              </label>
              <label className="field">
                <span>{f.sourceName} <span className="hint">{f.optional}</span></span>
                <input value={fields.sourceName} onChange={set('sourceName')} maxLength={120} autoComplete="off" />
              </label>
            </div>
          </div>
        </details>

        {save.isError && <p className="error" role="alert">{errorText(save.error)}</p>}
        {remove.isError && <p className="error" role="alert">{errorText(remove.error)}</p>}
        <div className="button-row form-actions">
          <button type="submit" className="button primary" disabled={save.isPending}>{save.isPending ? f.saving : t.common.save}</button>
          <Link className="button" to={recipe ? `/g/${gid}/recipes/${recipe.id}` : `/g/${gid}/recipes`}>{t.common.cancel}</Link>
          {recipe && (
            <>
              <span className="spacer" />
              <button type="button" className="button danger" onClick={askRemove} disabled={remove.isPending}>{f.delete}</button>
            </>
          )}
        </div>
      </form>
    </>
  );
}

const PREVIEW_DELAY_MS = 500;

/** How the server understands the lines: amount, unit, product. A product the household does not have yet is marked. */
function IngredientPreview({ text }: { text: string }) {
  const f = useT().recipeForm;
  const gid = useGroupId();
  const format = useFormat();
  const locale = intlLocale(format.lang);
  const [settled, setSettled] = useState(text);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(text), PREVIEW_DELAY_MS);
    return () => clearTimeout(timer);
  }, [text]);
  const lines = useMemo(() => linesFromText(settled).map((line) => line.text), [settled]);
  const preview = useQuery({
    queryKey: [...groupKey(gid), 'parse', lines],
    queryFn: () => apiFetch<ParsedLine[]>(`/v1/groups/${gid}/recipes/parse`, { method: 'POST', body: JSON.stringify({ lines }) }),
    enabled: lines.length > 0,
    placeholderData: keepPreviousData,
    staleTime: 60_000,
    retry: false,
  });
  if (lines.length === 0 || !preview.data) return null;
  const fresh = preview.data.filter((line) => !line.known).length;
  return (
    <details className="preview">
      <summary>{f.understood(preview.data.length, fresh)}</summary>
      <div className="table-wrap">
        <table>
          <thead>
            <tr><th className="num">{f.amount}</th><th>{f.product}</th><th>{f.note}</th></tr>
          </thead>
          <tbody>
            {preview.data.map((line, index) => {
              const amount = parseFraction(line.amount);
              return (
                <tr key={index}>
                  <td className="num">{[amount ? showAmount(amount, locale) : '', line.unit].filter(Boolean).join(' ')}</td>
                  <td>{line.product} {!line.known && <span className="badge">{f.newProduct}</span>}</td>
                  <td>{line.note}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </details>
  );
}
