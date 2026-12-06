import { PhotoCredit, SourceLine } from '../components/SourceLine';
import { TasteNotice } from '../components/Tastes';
import { useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useFeedback } from '../components/feedback-context';
import { AlertIcon, BasketIcon, CalendarIcon, CheckIcon, ChevronLeftIcon, ClockIcon, MinusIcon, PencilIcon, PlusIcon, PotIcon } from '../components/Icons';
import { Nutrition } from '../components/Nutrition';
import { PlanRecipeSheet } from '../components/PlanRecipeSheet';
import { PrintButton } from '../components/PrintButton';
import { ShareRecipe } from '../components/ShareRecipe';
import { RatingBadge, StarRating } from '../components/StarRating';
import { queryState } from '../components/queryState';
import { useFormat } from '../hooks/useFormat';
import { groupKey, useGroupId, useGroupMutation } from '../hooks/useGroupData';
import { useRecipe } from '../hooks/useKitchen';
import { useOnline } from '../hooks/useOnline';
import { useRating } from '../hooks/usePantry';
import { useT } from '../i18n';
import { ApiError, apiFetch, errorText } from '../lib/api';
import { intlLocale } from '../lib/format';
import { amountText, ingredientName, photoUrl, sections, totalMinutes } from '../lib/recipes';
import { coverage, daysUntil } from '../lib/pantry';
import type { ImportedState } from '../lib/quick-add';
import type { CookNote, Ingredient, Recipe } from '../lib/types';

export function RecipePage() {
  const t = useT();
  const r = t.recipes;
  const id = Number(useParams().recipeId);
  const recipe = useRecipe(id);
  if (!Number.isInteger(id) || id <= 0 || (recipe.error instanceof ApiError && recipe.error.status === 404)) {
    return (
      <>
        <h1>{r.title}</h1>
        <div className="notice error-box" role="alert">
          <p className="m-0">{r.notFound}</p>
          <Link className="button small" to="..">{r.back}</Link>
        </div>
      </>
    );
  }
  return queryState([recipe], !!recipe.data) ?? <RecipeView recipe={recipe.data!} />;
}

/** From this many tags on, the line under the title shows the first ones and "+n". */
const MANY_TAGS = 5;

function RecipeView({ recipe }: { recipe: Recipe }) {
  const t = useT();
  const r = t.recipes;
  const gid = useGroupId();
  const format = useFormat();
  const locale = intlLocale(format.lang);
  const [servings, setServings] = useState(recipe.servings);
  const [picking, setPicking] = useState(false);
  const [planning, setPlanning] = useState(false);
  const online = useOnline();
  // Just saved unseen from a link, a text or a photo (QuickAdd): say so, with the way back
  const imported = (useLocation().state as { imported?: ImportedState } | null)?.imported;
  const minutes = totalMinutes(recipe);
  // Product name -> who avoids it, for the ingredient lines
  const avoided = (name: string): string | null => {
    const names = (recipe.tastes ?? []).filter((taste) => taste.items.includes(name)).map((taste) => taste.name);
    return names.length ? names.join(', ') : null;
  };
  // A long list of tags (imports bring a dozen) is cut short; the rest is one tap away
  const [allTags, setAllTags] = useState(false);
  const tags = allTags || recipe.tags.length <= MANY_TAGS ? recipe.tags : recipe.tags.slice(0, MANY_TAGS - 1);
  const moreTags = recipe.tags.length - tags.length;
  const facts = [
    minutes !== null && r.minutes(minutes),
    recipe.last_cooked_on && r.lastCooked(format.date(recipe.last_cooked_on)),
    ...(recipe.meals ?? []).map((meal) => t.plan.kinds[meal]),
    ...tags,
  ].filter(Boolean);

  return (
    <article>
      <p className="m-0"><Link className="back" to=".."><ChevronLeftIcon />{r.title}</Link></p>
      {recipe.photos.length > 0 && (
        <div className="photos">
          {recipe.photos.map((photo, index) => (
            <img key={photo.id} src={photoUrl(gid, photo.file)} width={photo.width} height={photo.height}
              alt={index === 0 ? r.photoOf(recipe.title) : ''} loading={index === 0 ? 'eager' : 'lazy'} />
          ))}
        </div>
      )}
      {recipe.photos.some((photo) => photo.credit || photo.license) && (
        <p className="subtle small m-0">
          {recipe.photos.filter((photo) => photo.credit || photo.license).map((photo, index) => (
            <span key={photo.id}>{index > 0 && ' · '}<PhotoCredit credit={photo.credit} license={photo.license} url={photo.source_url} /></span>
          ))}
        </p>
      )}
      <div className="head-row">
        <h1>{recipe.title}</h1>
        <Link className="icon-button" to="edit" aria-label={r.edit}><PencilIcon /></Link>
      </div>
      {imported && <Imported recipe={recipe} imported={imported} />}
      {(facts.length > 0 || recipe.rating !== null) && (
        <p className="facts">
          {minutes !== null && <ClockIcon />}{facts.join(' · ')}
          {moreTags > 0 && <>{' · '}<button type="button" className="link-button more-tags" aria-label={r.moreTags(moreTags)} onClick={() => setAllTags(true)}>+{moreTags}</button></>}
          {recipe.rating !== null && <>{facts.length > 0 && ' · '}<RatingBadge rating={recipe.rating} locale={locale} /></>}
        </p>
      )}
      {recipe.description && <p className="lead">{recipe.description}</p>}
      {recipe.prep_ahead && <p className="notice">{r.prepAhead(recipe.prep_ahead)}</p>}
      <TasteNotice tastes={recipe.tastes} />

      <div className="button-row">
        <Link className="button primary" to={`cook?servings=${servings}`}><PotIcon />{r.cook}</Link>
        <button type="button" className="button" disabled={!online} onClick={() => setPlanning(true)}><CalendarIcon />{r.planIt}</button>
      </div>
      {planning && <PlanRecipeSheet recipe={recipe} servings={servings} onClose={() => setPlanning(false)} />}

      <div className="cols">
        <section aria-labelledby="ingredients-heading">
          <div className="portions">
            <h2 id="ingredients-heading" className="m-0">{r.ingredients}</h2>
            <span className="spacer" />
            <span className="stepper" role="group" aria-label={r.servings}>
              <button type="button" className="button small" onClick={() => setServings((n) => Math.max(1, n - 1))}
                disabled={servings <= 1} aria-label={r.fewer}><MinusIcon /></button>
              <output aria-live="polite">{r.servingsCount(servings)}</output>
              <button type="button" className="button small" onClick={() => setServings((n) => Math.min(999, n + 1))}
                aria-label={r.more}><PlusIcon /></button>
            </span>
          </div>
          {picking ? (
            <ShoppingPicker recipe={recipe} servings={servings} locale={locale} onDone={() => setPicking(false)} />
          ) : recipe.ingredients.length === 0 ? <p className="subtle">{r.noIngredients}</p> : (
            sections(recipe.ingredients).map((section, index) => (
              <div key={index}>
                {section.title && <h3 className="label">{section.title}</h3>}
                <ul className="list ingredients">
                  {section.items.map((item) => (
                    <li key={item.id} className="row">
                      <span className="amount">{amountText(item, locale, servings, recipe.servings)}</span>
                      <span className="main">
                        <span className="title">{ingredientName(item, servings, recipe.servings)}</span>
                        {item.note && <span className="meta">, {item.note}</span>}
                        {avoided(item.product.name) && <span className="meta taste">{r.avoidedBy(avoided(item.product.name)!)}</span>}
                      </span>
                      <Cover item={item} servings={servings} base={recipe.servings} />
                    </li>
                  ))}
                </ul>
              </div>
            ))
          )}
          {/* Where the ingredients are read is where they are put on the list */}
          {!picking && recipe.ingredients.length > 0 && (
            <div className="button-row">
              <button type="button" className="button small" onClick={() => setPicking(true)}><BasketIcon />{r.toShopping}</button>
            </div>
          )}
          {!picking && <Nutrition recipeId={recipe.id} />}
        </section>
        <section aria-labelledby="steps-heading">
          <h2 id="steps-heading">{r.steps}</h2>
          {recipe.steps.length === 0 ? <p className="subtle">{r.noSteps}</p> : (
            <ol className="steps">
              {recipe.steps.map((step, index) => <li key={index}><p className="m-0 pre-line">{step}</p></li>)}
            </ol>
          )}
        </section>
      </div>

      {/* Rated after cooking (the cooking view asks); here to look up or change */}
      <Ratings recipe={recipe} locale={locale} />
      <CookNotes recipe={recipe} />
      {recipe.notes && (
        <section className="card">
          <h2 className="mt-0">{r.notes}</h2>
          <p className="m-0 pre-line">{recipe.notes}</p>
        </section>
      )}
      {recipe.source_license ? (
        <p className="subtle small">
          <SourceLine
            source={recipe.catalog_id?.startsWith('own-') ? 'own' : recipe.catalog_id?.startsWith('wb-') ? 'wikibooks' : null}
            url={recipe.source_url} credit={recipe.source_credit ?? null} license={recipe.source_license}
            licenseUrl={recipe.source_license_url ?? null} note={recipe.source_note} />
        </p>
      ) : recipe.source_url && (
        <p className="subtle small source">
          {r.source}: <a href={recipe.source_url} target="_blank" rel="noopener noreferrer">{recipe.source_name || new URL(recipe.source_url).hostname}</a>
        </p>
      )}
      <div className="print-link">
        <PrintButton />
        <ShareRecipe recipe={recipe} />
      </div>
    </article>
  );
}

/**
 * A recipe that was read and saved in one step: what was unclear, and the two ways on from here.
 * "Discard" deletes it without asking, it has only just been made.
 */
function Imported({ recipe, imported }: { recipe: Recipe; imported: ImportedState }) {
  const t = useT();
  const q = t.quickAdd;
  const gid = useGroupId();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { toast } = useFeedback();
  const discard = useMutation({
    mutationFn: () => apiFetch(`/v1/groups/${gid}/recipes/${recipe.id}`, { method: 'DELETE' }),
    onSuccess: async () => {
      toast(q.discarded);
      navigate(`/g/${gid}/recipes`, { replace: true });
      await queryClient.invalidateQueries({ queryKey: groupKey(gid) });
    },
  });
  return (
    <div className="notice info imported" role="status">
      <div>
        <p className="m-0"><strong>{q.imported}</strong></p>
        {imported.warnings.length > 0 && (
          <>
            <p className="m-0">{t.recipeForm.unclear}</p>
            <ul className="plain-list">{imported.warnings.map((warning, index) => <li key={index}>{warning}</li>)}</ul>
          </>
        )}
        {imported.photoFailed && <p className="m-0">{q.importedPhotoFailed}</p>}
        {discard.isError && <p className="error m-0" role="alert">{errorText(discard.error)}</p>}
        <div className="button-row">
          <Link className="button small primary" to="edit">{q.edit}</Link>
          <button type="button" className="button small" disabled={discard.isPending} onClick={() => discard.mutate()}>{q.discard}</button>
          <button type="button" className="button small" onClick={() => navigate('.', { replace: true, state: null })}>{q.keep}</button>
        </div>
      </div>
    </div>
  );
}

/** The own stars, and everyone's in the household (with their mean once two or more rated). */
function Ratings({ recipe, locale }: { recipe: Recipe; locale: string }) {
  const r = useT().recipes;
  const { mine, rate } = useRating(recipe);
  const mean = recipe.rating !== null && recipe.rating_count > 1
    ? recipe.rating.toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 })
    : null;
  return (
    <div className="rating-box">
      <StarRating value={mine} onChange={rate} label={r.yourRating} />
      {recipe.ratings.length > 0 && (
        <p className="subtle small m-0">
          {mean && <>{r.ratingMean(mean, recipe.rating_count)} · </>}
          {recipe.ratings.map((rating) => r.ratingBy(rating.name, rating.stars)).join(', ')}
        </p>
      )}
    </div>
  );
}

/** What the cooks wrote down after cooking ("less salt"): the latest in sight, older ones folded. */
function CookNotes({ recipe }: { recipe: Recipe }) {
  const t = useT();
  const r = t.recipes;
  const format = useFormat();
  const online = useOnline();
  const { toast } = useFeedback();
  const remove = useGroupMutation<number>('DELETE', (noteId) => `/recipes/${recipe.id}/cook-notes/${noteId}`);
  const notes = recipe.cook_notes ?? [];
  if (notes.length === 0) return null;
  const row = (note: CookNote) => {
    const date = format.shortDate(note.cooked_on, daysUntil(note.cooked_on));
    return (
      <li key={note.id} className="row">
        <span className="main">
          <span className="title">{note.note}</span>
          <span className="meta">{r.cookNoteBy(date, note.name)}</span>
        </span>
        <button type="button" className="button small" disabled={!online || remove.isPending} aria-label={r.removeNote(date)}
          onClick={() => remove.mutate(note.id, { onSuccess: () => toast(r.noteRemoved) })}>{t.common.delete}</button>
      </li>
    );
  };
  return (
    <section className="card" aria-labelledby="cook-notes">
      <h2 id="cook-notes" className="mt-0">{r.cookNotes}</h2>
      <ul className="list">{row(notes[0])}</ul>
      {notes.length > 1 && (
        <details>
          <summary>{r.olderNotes(notes.length - 1)}</summary>
          <ul className="list">{notes.slice(1).map(row)}</ul>
        </details>
      )}
      {remove.isError && <p className="error" role="alert">{errorText(remove.error)}</p>}
    </section>
  );
}

/** Choose what is missing at home; the rest goes on the shopping list for the chosen portions. */
function ShoppingPicker({ recipe, servings, locale, onDone }: { recipe: Recipe; servings: number; locale: string; onDone: () => void }) {
  const t = useT();
  const r = t.recipes;
  const gid = useGroupId();
  const { toast } = useFeedback();
  const queryClient = useQueryClient();
  const [chosen, setChosen] = useState(() => new Set(recipe.ingredients.map((item) => item.id)));
  const add = useMutation({
    mutationFn: () =>
      apiFetch<{ added: number }>(`/v1/groups/${gid}/recipes/${recipe.id}/shopping`, {
        method: 'POST',
        body: JSON.stringify({ servings, ingredient_ids: [...chosen] }),
      }),
    onSuccess: ({ added }) => {
      void queryClient.invalidateQueries({ queryKey: [...groupKey(gid), '/shopping'] });
      toast(r.addedToShopping(added));
      onDone();
    },
  });
  const toggle = (id: number) =>
    setChosen((current) => {
      const next = new Set(current);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  return (
    <form className="card form" onSubmit={(event) => { event.preventDefault(); add.mutate(); }}>
      <p className="subtle small m-0">{r.pickHint}</p>
      <ul className="list ingredients">
        {recipe.ingredients.map((item) => (
          <li key={item.id}>
            <label className="row pick">
              <input type="checkbox" checked={chosen.has(item.id)} onChange={() => toggle(item.id)} />
              <span className="main"><span className="title">{item.product.name}</span></span>
              <span className="amount">{amountText(item, locale, servings, recipe.servings)}</span>
            </label>
          </li>
        ))}
      </ul>
      {add.isError && <p className="error" role="alert">{errorText(add.error)}</p>}
      <div className="button-row mt-0">
        <button type="submit" className="button primary" disabled={add.isPending || chosen.size === 0}>{r.addToShopping(chosen.size)}</button>
        <button type="button" className="button" onClick={onDone}>{t.common.cancel}</button>
      </div>
    </form>
  );
}

/** Whether the pantry has what the ingredient needs for these portions: always a word with the symbol. */
function Cover({ item, servings, base }: { item: Ingredient; servings: number; base: number }) {
  const words = useT().recipes.cover;
  const state = coverage(item, servings, base);
  if (!state) return null;
  return (
    <span className={`cover ${state === 'enough' ? 'ok' : state}`}>
      {state === 'enough' ? <CheckIcon /> : <AlertIcon />}{words[state]}
    </span>
  );
}
