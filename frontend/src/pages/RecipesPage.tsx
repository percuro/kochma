import { TasteMark } from '../components/Tastes';
import { lazy, Suspense, useMemo, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { ClockIcon, PotIcon, SearchIcon } from '../components/Icons';
import { QuickAdd, type Shared } from '../components/QuickAdd';
import { queryState } from '../components/queryState';
import { Loading } from '../components/Status';
import { RatingBadge } from '../components/StarRating';
import { useFormat } from '../hooks/useFormat';
import { intlLocale } from '../lib/format';
import { useGroup, useGroupId, useParts } from '../hooks/useGroupData';
import { useRecipes } from '../hooks/useKitchen';
import { useMeta } from '../hooks/useMeta';
import { useCookSuggestions } from '../hooks/usePlan';
import { useT } from '../i18n';
import { photoUrl, tintOf, totalMinutes } from '../lib/recipes';
import type { RecipeSummary } from '../lib/types';

const QUICK_MINUTES = 30;
// "Liked": a mean of at least four stars
const LIKED_STARS = 4;
const LONG_AGO_DAYS = 30;
const TAG_CHIPS = 8;

// The links to other sites are their own chunk: most visits never open them
const WebLinks = lazy(() => import('./OtherSites').then((module) => ({ default: module.WebLinks })));

const fold = (text: string) => text.toLocaleLowerCase().normalize('NFKD').replace(/\p{M}/gu, '');

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** The tags most recipes carry, most used first. */
function commonTags(recipes: RecipeSummary[]): string[] {
  const counts = new Map<string, number>();
  for (const recipe of recipes) for (const tag of recipe.tags) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, TAG_CHIPS).map(([tag]) => tag);
}

export function RecipesPage() {
  const t = useT();
  const r = t.recipes;
  const gid = useGroupId();
  const group = useGroup();
  const parts = useParts();
  const recipes = useRecipes();
  const suggestions = useCookSuggestions();
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState<string[]>([]);
  const all = recipes.data;
  const tags = useMemo(() => commonTags(all ?? []), [all]);
  const today = group.data?.today;
  // The second view: new recipes of other sites, where the operator named some
  const web = useMeta().data?.web_sources === true;
  const [params, setParams] = useSearchParams();
  const view = web && params.get('tab') === 'web' ? 'web' : 'own';
  // Handed over by another app, the bookmark or the shortcut (SharePage): the field takes it from here
  const shared = (useLocation().state as { shared?: Shared } | null)?.shared;
  const show = (next: 'own' | 'web') => setParams(next === 'web' ? { tab: 'web' } : {}, { replace: true });

  // Recipe id -> what the pantry covers; in the order "what can I cook?" ranks them
  const covers = useMemo(() => new Map((suggestions.data ?? []).map((item, rank) => [item.recipe.id, { ...item.cover, rank }])), [suggestions.data]);
  const shown = useMemo(() => {
    const words = fold(search).split(/\s+/).filter(Boolean);
    const found = (all ?? []).filter((recipe) => {
      const text = fold([recipe.title, ...recipe.tags, ...recipe.products].join(' '));
      if (!words.every((word) => text.includes(word))) return false;
      return filters.every((filter) => {
        if (filter === 'quick') return (totalMinutes(recipe) ?? Infinity) <= QUICK_MINUTES;
        if (filter === 'longAgo') return !recipe.last_cooked_on || !today || daysBetween(recipe.last_cooked_on, today) > LONG_AGO_DAYS;
        if (filter === 'cookable') return !!covers.get(recipe.id)?.all_there;
        if (filter === 'liked') return (recipe.rating ?? 0) >= LIKED_STARS;
        if (filter === 'suitsAll') return !recipe.tastes?.length;
        return recipe.tags.includes(filter.slice(4));
      });
    });
    // Liked: the best first
    if (filters.includes('liked') && !filters.includes('cookable')) return found.sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0));
    if (!filters.includes('cookable')) return found;
    // What uses up food that runs out soon comes first
    return found.sort((a, b) => (covers.get(a.id)?.rank ?? 0) - (covers.get(b.id)?.rank ?? 0));
  }, [all, search, filters, today, covers]);

  const state = queryState([recipes], !!all);
  const toggle = (filter: string) => setFilters((current) => (current.includes(filter) ? current.filter((f) => f !== filter) : [...current, filter]));
  const chip = (filter: string, label: string) => (
    <button key={filter} type="button" className="chip" aria-pressed={filters.includes(filter)} onClick={() => toggle(filter)}>
      {label}
    </button>
  );

  return (
    <>
      <h1>{r.title}</h1>
      <QuickAdd shared={shared} />
      {web && (
        <div className="chips segmented" role="group" aria-label={r.views}>
          <button type="button" className="chip" aria-pressed={view === 'own'} onClick={() => show('own')}>{r.ours}</button>
          <button type="button" className="chip" aria-pressed={view === 'web'} onClick={() => show('web')}>{r.otherSites}</button>
        </div>
      )}
      {view === 'web' ? <Suspense fallback={<Loading />}><WebLinks /></Suspense> : state ?? (all!.length === 0 ? (
        <div className="card soon">
          <PotIcon />
          <p className="m-0">{r.none}</p>
        </div>
      ) : (
        <>
          <label className="search">
            <SearchIcon />
            <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={r.search} aria-label={r.search} />
          </label>
          <div className="chips scroll" role="group" aria-label={r.filter}>
            {parts.pantry && suggestions.data && chip('cookable', r.cookable)}
            {chip('quick', r.quick)}
            {chip('longAgo', r.longAgo)}
            {all!.some((recipe) => recipe.rating !== null) && chip('liked', r.liked)}
            {all!.some((recipe) => recipe.tastes?.length) && chip('suitsAll', r.suitsAll)}
            {tags.map((tag) => chip(`tag:${tag}`, tag))}
          </div>
          {shown.length === 0 ? <p className="empty">{r.noMatch}</p> : (
            <ul className="dishes" aria-label={r.title}>
              {shown.map((recipe) => {
                const cover = covers.get(recipe.id);
                return <RecipeCard key={recipe.id} recipe={recipe} gid={gid} lacking={cover ? cover.missing + cover.short : 0} />;
              })}
            </ul>
          )}
        </>
      ))}
    </>
  );
}

/** The first letter of a title, for the tile of a recipe without a photo ("Ä" stays "Ä"). */
function initialOf(title: string): string {
  return [...title.trim()][0]?.toLocaleUpperCase() ?? '';
}

function RecipeCard({ recipe, gid, lacking }: { recipe: RecipeSummary; gid: number; lacking: number }) {
  const r = useT().recipes;
  const locale = intlLocale(useFormat().lang);
  const minutes = totalMinutes(recipe);
  return (
    <li>
      <Link className={`dish-card tint-${tintOf(recipe.title)}`} to={String(recipe.id)}>
        {recipe.photo
          ? <img src={photoUrl(gid, recipe.photo, 'small')} alt="" loading="lazy" />
          : <span className="initial" aria-hidden="true">{initialOf(recipe.title)}</span>}
        <span className="main">
          <span className="title dish">{recipe.title}</span>
          <span className="meta">
            {minutes !== null && <><ClockIcon /> {r.minutes(minutes)}</>}
            {minutes !== null && recipe.tags.length > 0 && ' · '}
            {recipe.tags.slice(0, 3).join(', ')}
            {recipe.rating !== null && <>{(minutes !== null || recipe.tags.length > 0) && ' · '}<RatingBadge rating={recipe.rating} locale={locale} /></>}
          </span>
          {recipe.tastes?.length ? <span className="meta"><TasteMark tastes={recipe.tastes} /></span> : null}
        </span>
        {lacking > 0 && <span className="badge warn">{r.lacking(lacking)}</span>}
      </Link>
    </li>
  );
}
