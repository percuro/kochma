import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ClockIcon, PlusIcon, PotIcon, SearchIcon } from '../components/Icons';
import { queryState } from '../components/queryState';
import { useGroup, useGroupId } from '../hooks/useGroupData';
import { useRecipes } from '../hooks/useKitchen';
import { useMeta } from '../hooks/useMeta';
import { useCookSuggestions } from '../hooks/usePlan';
import { useT } from '../i18n';
import { photoUrl, totalMinutes } from '../lib/recipes';
import type { RecipeSummary } from '../lib/types';

const QUICK_MINUTES = 30;
const LONG_AGO_DAYS = 30;
const TAG_CHIPS = 8;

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
  const recipes = useRecipes();
  const suggestions = useCookSuggestions();
  const meta = useMeta();
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState<string[]>([]);
  const all = recipes.data;
  const tags = useMemo(() => commonTags(all ?? []), [all]);
  const today = group.data?.today;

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
        return recipe.tags.includes(filter.slice(4));
      });
    });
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
      <div className="head-row">
        <h1>{r.title}</h1>
        {(meta.data?.url_import !== false || meta.data?.ai_import) && <Link className="button" to="import">{r.import}</Link>}
        <Link className="button primary" to="new"><PlusIcon />{r.add}</Link>
      </div>
      {state ?? (all!.length === 0 ? (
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
            {suggestions.data && chip('cookable', r.cookable)}
            {chip('quick', r.quick)}
            {chip('longAgo', r.longAgo)}
            {tags.map((tag) => chip(`tag:${tag}`, tag))}
          </div>
          {shown.length === 0 ? <p className="empty">{r.noMatch}</p> : (
            <ul className="list" aria-label={r.title}>
              {shown.map((recipe) => {
                const cover = covers.get(recipe.id);
                return <RecipeRow key={recipe.id} recipe={recipe} gid={gid} lacking={cover ? cover.missing + cover.short : 0} />;
              })}
            </ul>
          )}
        </>
      ))}
    </>
  );
}

function RecipeRow({ recipe, gid, lacking }: { recipe: RecipeSummary; gid: number; lacking: number }) {
  const r = useT().recipes;
  const minutes = totalMinutes(recipe);
  return (
    <li>
      <Link className="row" to={String(recipe.id)}>
        <span className="thumb">
          {recipe.photo ? <img src={photoUrl(gid, recipe.photo, 'small')} alt="" loading="lazy" /> : <PotIcon />}
        </span>
        <span className="main">
          <span className="title dish">{recipe.title}</span>
          <span className="meta">
            {minutes !== null && <><ClockIcon /> {r.minutes(minutes)}</>}
            {minutes !== null && recipe.tags.length > 0 && ' · '}
            {recipe.tags.slice(0, 3).join(', ')}
          </span>
        </span>
        {lacking > 0 && <span className="badge warn">{r.lacking(lacking)}</span>}
      </Link>
    </li>
  );
}
