import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { APP_NAME } from '../app/brand';
import { useFeedback } from '../components/feedback-context';
import { ChevronLeftIcon, ClockIcon, PotIcon, SearchIcon } from '../components/Icons';
import { queryState } from '../components/queryState';
import { PhotoCredit, SourceLine } from '../components/SourceLine';
import { TasteMark, TasteNotice } from '../components/Tastes';
import { useFormat } from '../hooks/useFormat';
import { groupKey, useGroupId } from '../hooks/useGroupData';
import { useMeta } from '../hooks/useMeta';
import { useT } from '../i18n';
import { WebLinks } from './DiscoverWeb';
import { apiFetch, apiUrl, errorText } from '../lib/api';
import type { CatalogCard, CatalogPage, CatalogRecipe, MealKind, RecipeDraft } from '../lib/types';
import { tintOf } from '../lib/recipes';

type View = 'forYou' | 'search' | 'web';
type Language = '' | 'de' | 'en';
const MEALS: MealKind[] = ['breakfast', 'snack', 'main'];

function imageUrl(gid: number, id: string, size: 'small' | 'large'): string {
  return apiUrl(`/v1/groups/${gid}/discover/${id}/image${size === 'small' ? '?size=small' : ''}`);
}

/**
 * Discover recipes in the catalogue that ships with the app: suggestions that suit the household
 * (its pantry, whom they suit, a little chance every day) and a search. A recipe opens as a
 * preview; taking it over fills the ordinary form, so nothing is saved unasked.
 */
export function DiscoverPage() {
  const t = useT();
  const d = t.discover;
  const [params, setParams] = useSearchParams();
  const web = useMeta().data?.web_sources === true;
  const tab = params.get('tab');
  const view: View = tab === 'search' ? 'search' : tab === 'web' && web ? 'web' : 'forYou';
  const query = params.get('q') ?? '';
  const lang = (params.get('lang') ?? '') as Language;
  const wantedMeal = params.get('meal') as MealKind | null;
  const meal = wantedMeal && MEALS.includes(wantedMeal) ? wantedMeal : null;
  const mealParam: Record<string, string> = meal ? { meal } : {};
  const [typed, setTyped] = useState(query);
  const select = (next: View) => setParams((current) => ({ ...Object.fromEntries(current), tab: next }), { replace: true });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    setParams({ tab: 'search', q: typed.trim(), ...(lang ? { lang } : {}), ...mealParam }, { replace: true });
  };
  const choose = (next: Language) => setParams({ tab: 'search', q: query, ...(next ? { lang: next } : {}), ...mealParam }, { replace: true });
  const chooseMeal = (next: MealKind | null) =>
    setParams((current) => {
      const all = Object.fromEntries(current);
      delete all.meal;
      return { ...all, ...(next ? { meal: next } : {}) };
    }, { replace: true });
  const mealChips = (
    <div className="chips" role="group" aria-label={d.meal}>
      <button type="button" className="chip" aria-pressed={meal === null} onClick={() => chooseMeal(null)}>{d.allMeals}</button>
      {MEALS.map((kind) => (
        <button key={kind} type="button" className="chip" aria-pressed={meal === kind} onClick={() => chooseMeal(kind)}>{d.meals[kind]}</button>
      ))}
    </div>
  );

  return (
    <>
      <p className="m-0"><Link className="back" to=".." relative="path"><ChevronLeftIcon />{t.recipes.title}</Link></p>
      <h1>{d.title}</h1>
      <p className="subtle">{d.intro}</p>
      <div className="tabs-inline" role="group" aria-label={d.ways}>
        <button type="button" className="chip" aria-pressed={view === 'forYou'} onClick={() => select('forYou')}>{d.forYou}</button>
        <button type="button" className="chip" aria-pressed={view === 'search'} onClick={() => select('search')}>{d.search}</button>
        {web && <button type="button" className="chip" aria-pressed={view === 'web'} onClick={() => select('web')}>{d.web}</button>}
      </div>
      {view === 'web' ? (
        <WebLinks />
      ) : view === 'forYou' ? (
        <>
          <p className="subtle small">{d.forYouHint}</p>
          {mealChips}
          <Cards path="suggestions" params={mealParam} empty={d.noSuggestions} />
        </>
      ) : (
        <>
          <form className="search-row" onSubmit={submit} role="search">
            <label className="search">
              <SearchIcon />
              <input type="search" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={d.searchLabel}
                aria-label={d.searchLabel} maxLength={200} enterKeyHint="search" />
            </label>
            <button type="submit" className="button">{d.searchButton}</button>
          </form>
          <div className="chips" role="group" aria-label={d.language}>
            {([['', d.allLanguages], ['de', d.german], ['en', d.english]] as const).map(([key, label]) => (
              <button key={key} type="button" className="chip" aria-pressed={lang === key} onClick={() => choose(key)}>{label}</button>
            ))}
          </div>
          {mealChips}
          {query && <Cards path="search" params={{ q: query, ...(lang ? { lang } : {}), ...mealParam }} empty={d.noMatch} />}
        </>
      )}
    </>
  );
}

function Cards({ path, params, empty }: { path: 'suggestions' | 'search'; params: Record<string, string>; empty: string }) {
  const d = useT().discover;
  const gid = useGroupId();
  const found = useInfiniteQuery({
    queryKey: [...groupKey(gid), 'discover', path, params],
    queryFn: ({ pageParam }) =>
      apiFetch<CatalogPage>(`/v1/groups/${gid}/discover/${path}?${new URLSearchParams({ ...params, offset: String(pageParam) })}`),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => (last.more ? pages.reduce((sum, page) => sum + page.recipes.length, 0) : undefined),
    staleTime: 5 * 60_000,
  });
  const state = queryState([found], !!found.data);
  if (state) return state;
  const cards = found.data!.pages.flatMap((page) => page.recipes);
  if (cards.length === 0) return <p className="empty">{empty}</p>;
  return (
    <>
      <ul className="list" aria-label={d.title}>
        {cards.map((card) => <CardRow key={card.id} card={card} gid={gid} />)}
      </ul>
      {found.hasNextPage && (
        <div className="button-row">
          <button type="button" className="button" onClick={() => void found.fetchNextPage()} disabled={found.isFetchingNextPage}>{d.more}</button>
        </div>
      )}
    </>
  );
}

function CardRow({ card, gid }: { card: CatalogCard; gid: number }) {
  const t = useT();
  const d = t.discover;
  const { lang } = useFormat();
  const facts = [
    card.minutes !== null ? t.recipes.minutes(card.minutes) : null,
    card.have !== null && card.of ? d.have(card.have, card.of) : null,
    card.source === 'own' ? d.own(APP_NAME) : d.wikibooks,
  ].filter(Boolean);
  return (
    <li>
      <Link className="row" to={card.id}>
        <span className={`thumb tint-${tintOf(card.title)}`}>
          {card.image ? <img src={imageUrl(gid, card.id, 'small')} alt="" loading="lazy" /> : <PotIcon />}
        </span>
        <span className="main">
          <span className="title dish">
            {card.title}
            {card.lang !== lang && <> <abbr className="badge" title={d.otherLabel}>{d.otherBadge}</abbr></>}
            {card.translated && <> <span className="badge">{d.translated}</span></>}
            {!card.reviewed && <> <span className="badge warn">{d.draft}</span></>}
          </span>
          <span className="meta">{card.minutes !== null && <ClockIcon />} {facts.join(' · ')}</span>
          {card.tastes.length > 0 && <span className="meta"><TasteMark tastes={card.tastes} /></span>}
        </span>
        {card.saved_recipe_id !== null && <span className="badge ok">{d.saved}</span>}
      </Link>
    </li>
  );
}

/** One recipe of the catalogue: read it, take it over into the form, or say it is not for us. */
export function CatalogRecipePage() {
  const t = useT();
  const d = t.discover;
  const r = t.recipes;
  const gid = useGroupId();
  const id = useParams().catalogId ?? '';
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { toast } = useFeedback();
  const { lang } = useFormat();
  const images = useMeta().data?.catalog_images !== false;
  const key = [...groupKey(gid), 'discover', 'recipe', id];
  const recipe = useQuery({
    queryKey: key,
    queryFn: () => apiFetch<CatalogRecipe>(`/v1/groups/${gid}/discover/${id}`),
  });
  const dismiss = useMutation({
    mutationFn: (dismissed: boolean) => apiFetch(`/v1/groups/${gid}/discover/${id}/dismissed`, { method: dismissed ? 'PUT' : 'DELETE' }),
    onSuccess: async (_, dismissed) => {
      await queryClient.invalidateQueries({ queryKey: [...groupKey(gid), 'discover'] });
      if (dismissed) {
        toast(d.dismissed);
        navigate('..', { relative: 'path' });
      }
    },
  });
  const state = queryState([recipe], !!recipe.data);
  if (state) return state;
  const found = recipe.data!;

  const takeOver = () => {
    const draft: RecipeDraft = {
      title: found.title,
      description: found.description,
      servings: found.servings,
      prep_minutes: found.prep_minutes,
      cook_minutes: found.cook_minutes,
      source_url: found.url,
      source_name: found.source === 'own' ? null : d.wikibooks,
      tags: found.tags,
      ingredients: found.ingredients,
      steps: found.steps,
      image_url: null,
      warnings: [],
      notes: found.notes,
      prep_ahead: found.prep_ahead,
      catalog_id: found.id,
      catalog_image: found.image && images,
      license: found.license,
      meals: found.meals ?? [],
    };
    navigate(`/g/${gid}/recipes/new`, { state: { draft, photosId: null } });
  };

  const sections: { title: string | null; lines: string[] }[] = [];
  for (const line of found.ingredients) {
    const last = sections[sections.length - 1];
    if (last && last.title === line.section) last.lines.push(line.text);
    else sections.push({ title: line.section, lines: [line.text] });
  }
  const minutes = (found.prep_minutes ?? 0) + (found.cook_minutes ?? 0);
  const facts = [
    minutes ? r.minutes(minutes) : null,
    found.servings ? d.servings(found.servings) : null,
    found.have !== null && found.of ? d.have(found.have, found.of) : null,
    ...found.tags,
  ].filter(Boolean);

  return (
    <article>
      <p className="m-0"><Link className="back" to=".." relative="path"><ChevronLeftIcon />{d.title}</Link></p>
      {found.image && (
        <figure className="photos m-0">
          <img src={imageUrl(gid, found.id, 'large')} alt={d.photoOf(found.title)} />
          {found.image_credit && (
            <figcaption className="subtle small">
              <PhotoCredit credit={found.image_credit.credit} license={found.image_credit.license} url={found.image_credit.page} />
            </figcaption>
          )}
        </figure>
      )}
      <h1>
        {found.title}
        {!found.reviewed && <> <span className="badge warn">{d.draft}</span></>}
      </h1>
      {facts.length > 0 && <p className="facts">{minutes > 0 && <ClockIcon />}{facts.join(' · ')}</p>}
      {found.description && <p className="lead">{found.description}</p>}
      {found.lang !== lang && <p className="notice info">{d.otherHint}</p>}
      {found.prep_ahead && <p className="notice">{r.prepAhead(found.prep_ahead)}</p>}
      <TasteNotice tastes={found.tastes} />

      <div className="button-row">
        {found.saved_recipe_id !== null ? (
          <Link className="button primary" to={`/g/${gid}/recipes/${found.saved_recipe_id}`}>{d.openSaved}</Link>
        ) : (
          <button type="button" className="button primary" onClick={takeOver}>{d.save}</button>
        )}
        <button type="button" className="button" disabled={dismiss.isPending} onClick={() => dismiss.mutate(!found.dismissed)}>
          {found.dismissed ? d.undismiss : d.dismiss}
        </button>
      </div>
      {dismiss.isError && <p className="error" role="alert">{errorText(dismiss.error)}</p>}

      <div className="cols">
        <section aria-labelledby="ingredients-heading">
          <h2 id="ingredients-heading">{r.ingredients}</h2>
          {sections.map((section, index) => (
            <div key={index}>
              {section.title && <h3 className="label">{section.title}</h3>}
              <ul className="plain-list ingredients">
                {section.lines.map((line, number) => <li key={number}>{line}</li>)}
              </ul>
            </div>
          ))}
        </section>
        <section aria-labelledby="steps-heading">
          <h2 id="steps-heading">{r.steps}</h2>
          <ol className="steps">
            {found.steps.map((step, index) => <li key={index}><p className="m-0 pre-line">{step}</p></li>)}
          </ol>
        </section>
      </div>
      {found.notes && (
        <section className="card">
          <h2 className="mt-0">{r.notes}</h2>
          <p className="m-0 pre-line">{found.notes}</p>
        </section>
      )}
      <p className="subtle small">
        <SourceLine source={found.source} url={found.url} credit={found.credit} license={found.license} licenseUrl={found.license_url}
          note={found.note} />
      </p>
    </article>
  );
}
