import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useFeedback } from '../../components/feedback-context';
import { queryState } from '../../components/queryState';
import { useWebSources, WEB_KEY } from '../../hooks/useAdmin';
import { useFormat } from '../../hooks/useFormat';
import { useT } from '../../i18n';
import { apiFetch, errorText } from '../../lib/api';
import type { WebRefreshOutcome } from '../../lib/types';

/** The sites of WEB_SOURCES: how their last reading went, and reading them now. */
export function WebSources() {
  const a = useT().admin;
  const f = useFormat();
  const { toast } = useFeedback();
  const queryClient = useQueryClient();
  const sources = useWebSources();
  const refresh = useMutation({
    mutationFn: () => apiFetch<WebRefreshOutcome[]>('/v1/admin/web-sources/refresh', { method: 'POST' }),
    onSuccess: () => toast(a.webRefreshed),
    onSettled: () => queryClient.invalidateQueries({ queryKey: WEB_KEY }),
  });
  return (
    <>
      {queryState([sources], !!sources.data) ?? (
        <ul className="list">
          {sources.data!.map((source) => (
            <li key={source.key} className="row">
              <span className="main">
                <span className="title">{source.name}</span>
                <span className="meta">{a.webLinks(source.links)} · {source.fetched_at ? a.webFetched(f.moment(source.fetched_at)) : a.webNever}</span>
                {source.ok === false && source.error && <span className="meta warn">{source.error}</span>}
              </span>
            </li>
          ))}
        </ul>
      )}
      {refresh.isError && <p className="error" role="alert">{errorText(refresh.error)}</p>}
      <button type="button" className="button wide" onClick={() => refresh.mutate()} disabled={refresh.isPending}>{a.webRefresh}</button>
    </>
  );
}
