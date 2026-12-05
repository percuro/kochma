import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useFeedback } from '../components/feedback-context';
import { SearchIcon } from '../components/Icons';
import { queryState } from '../components/queryState';
import { Sheet } from '../components/Sheet';
import { useFormat } from '../hooks/useFormat';
import { groupKey, useGroupId } from '../hooks/useGroupData';
import { useDemo } from '../hooks/useMeta';
import { useT } from '../i18n';
import { ApiError, apiFetch, errorText } from '../lib/api';
import { saveDraft, type ImportedState } from '../lib/quick-add';
import { newKey } from '../lib/recipes';
import type { RecipeDraft, WebLink, WebLinkPage, WebSource } from '../lib/types';

/**
 * Recipes on other sites: the newest titles of the sites the operator named, as links. Taking one
 * over reads it from its page and saves it, like a link pasted into the field above the list.
 * Shown on the recipes page, as its second view.
 */
export function WebLinks() {
  const d = useT().web;
  const gid = useGroupId();
  const [params, setParams] = useSearchParams();
  const site = params.get('site') ?? '';
  const query = params.get('wq') ?? '';
  const [typed, setTyped] = useState(query);
  const [choosing, setChoosing] = useState(false);
  const sources = useQuery({
    queryKey: [...groupKey(gid), 'web', 'sources'],
    queryFn: () => apiFetch<WebSource[]>(`/v1/groups/${gid}/web/sources`),
  });
  const shown = (sources.data ?? []).filter((source) => !source.hidden);
  const set = (next: { site?: string; wq?: string }) =>
    setParams((current) => {
      const all = { ...Object.fromEntries(current), ...next };
      for (const key of ['site', 'wq'] as const) if (!all[key]) delete all[key];
      return all;
    }, { replace: true });
  const submit = (event: FormEvent) => {
    event.preventDefault();
    set({ wq: typed.trim() });
  };

  return (
    <>
      <p className="subtle small">{d.webIntro}</p>
      <form className="search-row" onSubmit={submit} role="search">
        <label className="search">
          <SearchIcon />
          <input type="search" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={d.webSearchLabel}
            aria-label={d.webSearchLabel} maxLength={200} enterKeyHint="search" />
        </label>
        <button type="submit" className="button">{d.searchButton}</button>
      </form>
      <div className="chips" role="group" aria-label={d.webSites}>
        <button type="button" className="chip" aria-pressed={site === ''} onClick={() => set({ site: '' })}>{d.webAll}</button>
        {shown.map((source) => (
          <button key={source.key} type="button" className="chip" aria-pressed={site === source.key} onClick={() => set({ site: source.key })}>
            {source.name}
          </button>
        ))}
        <button type="button" className="chip" onClick={() => setChoosing(true)}>{d.webChoose}</button>
      </div>
      <Links site={shown.some((source) => source.key === site) ? site : ''} query={query} />
      <p className="subtle small">{d.webFooter}</p>
      {choosing && sources.data && <ChooseSites sources={sources.data} onClose={() => setChoosing(false)} />}
    </>
  );
}

function Links({ site, query }: { site: string; query: string }) {
  const d = useT().web;
  const gid = useGroupId();
  const params: Record<string, string> = { ...(site ? { source: site } : {}), ...(query ? { q: query } : {}) };
  const found = useInfiniteQuery({
    queryKey: [...groupKey(gid), 'web', 'links', params],
    queryFn: ({ pageParam }) =>
      apiFetch<WebLinkPage>(`/v1/groups/${gid}/web/links?${new URLSearchParams({ ...params, offset: String(pageParam) })}`),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => (last.more ? pages.reduce((sum, page) => sum + page.links.length, 0) : undefined),
    staleTime: 5 * 60_000,
  });
  const state = queryState([found], !!found.data);
  if (state) return state;
  const links = found.data!.pages.flatMap((page) => page.links);
  if (links.length === 0) return <p className="empty">{query ? d.noMatch : d.webNone}</p>;
  return (
    <>
      <ul className="list" aria-label={d.web}>
        {links.map((link) => <LinkRow key={link.id} link={link} />)}
      </ul>
      {found.hasNextPage && (
        <div className="button-row">
          <button type="button" className="button" onClick={() => void found.fetchNextPage()} disabled={found.isFetchingNextPage}>{d.more}</button>
        </div>
      )}
    </>
  );
}

function LinkRow({ link }: { link: WebLink }) {
  const t = useT();
  const d = t.web;
  const f = useFormat();
  const gid = useGroupId();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const demo = useDemo();
  // Read from its page and saved at once, like a link pasted on the recipes page
  const take = useMutation({
    mutationFn: async () => {
      const draft = await apiFetch<RecipeDraft>(`/v1/groups/${gid}/recipes/import-url`, { method: 'POST', body: JSON.stringify({ url: link.url }) });
      return { draft, ...(await saveDraft(gid, draft, newKey(), !demo)) };
    },
    onSuccess: async ({ draft, recipe, photoError }) => {
      const imported: ImportedState = { warnings: draft.warnings ?? [], photoFailed: photoError !== null };
      navigate(`/g/${gid}/recipes/${recipe.id}`, { state: { imported } });
      await queryClient.invalidateQueries({ queryKey: groupKey(gid) });
    },
  });
  return (
    <li className="row wrap">
      <span className="main web-title">
        <span className="title dish">{link.title}</span>
        <span className="meta">{link.site} · {f.date(link.date)}</span>
        {take.error && (
          <span className="error small" role="alert">
            {take.error instanceof ApiError && take.error.code === 'fetch_failed' ? d.webRefused : errorText(take.error)}
            {take.error instanceof ApiError && take.error.code === 'fetch_failed' && (
              <>
                {' '}<Link to={`/g/${gid}/recipes/import?tab=browser`}>{d.webFromBrowser}</Link>
              </>
            )}
          </span>
        )}
      </span>
      <span className="button-row m-0">
        {link.saved_recipe_id !== null ? (
          <Link className="button small" to={`/g/${gid}/recipes/${link.saved_recipe_id}`}>
            <span className="badge ok">{d.saved}</span> {d.webOpenSaved}
          </Link>
        ) : (
          <button type="button" className="button small primary" onClick={() => take.mutate()} disabled={take.isPending}
            aria-label={`${d.webTake}: ${link.title}`}>
            {take.isPending ? d.webTaking : d.webTake}
          </button>
        )}
        <a className="button small" href={link.url} target="_blank" rel="noopener noreferrer" aria-label={`${d.webView}: ${link.title}`}>
          {d.webView}
        </a>
      </span>
    </li>
  );
}

function ChooseSites({ sources, onClose }: { sources: WebSource[]; onClose: () => void }) {
  const t = useT();
  const d = t.web;
  const gid = useGroupId();
  const queryClient = useQueryClient();
  const { toast } = useFeedback();
  const toggle = useMutation({
    mutationFn: ({ key, hidden }: { key: string; hidden: boolean }) =>
      apiFetch<void>(`/v1/groups/${gid}/web/sources/${key}/hidden`, { method: hidden ? 'PUT' : 'DELETE' }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: [...groupKey(gid), 'web'] }),
    onError: (error) => toast(errorText(error)),
  });
  // What was just chosen shows at once, while it is saved and the list is read again
  const [chosen, setChosen] = useState<Record<string, boolean>>({});
  const shownHidden = (source: WebSource) => chosen[source.key] ?? source.hidden;
  const choose = (key: string, hidden: boolean) => {
    setChosen((current) => ({ ...current, [key]: hidden }));
    toggle.mutate({ key, hidden }, {
      onError: () => setChosen((current) => Object.fromEntries(Object.entries(current).filter(([other]) => other !== key))),
    });
  };
  return (
    <Sheet title={d.webChoose} onClose={onClose}>
      <p className="subtle small mt-0">{d.webChooseHint}</p>
      <ul className="list">
        {sources.map((source) => (
          <li key={source.key} className="row">
            <label className="check">
              <input type="checkbox" checked={!shownHidden(source)}
                onChange={(e) => choose(source.key, !e.target.checked)} aria-label={d.webShown(source.name)} />
              <span className="main">
                <span className="title">{source.name}</span>
                <span className="meta">
                  {d.webLinks(source.links)}
                  {source.ok === false && <> · <span className="warn">{d.webFailed}</span></>}
                </span>
              </span>
            </label>
          </li>
        ))}
      </ul>
      <div className="button-row">
        <button type="button" className="button primary" onClick={onClose}>{t.common.close}</button>
      </div>
    </Sheet>
  );
}
