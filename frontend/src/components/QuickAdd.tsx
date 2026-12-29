import { useEffect, useRef, useState, type ChangeEvent, type FormEvent, type KeyboardEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { groupKey, useGroupId } from '../hooks/useGroupData';
import { useMeta } from '../hooks/useMeta';
import { useOpenSheet } from '../hooks/useOpenSheet';
import { useT } from '../i18n';
import { ApiError, apiFetch, errorText } from '../lib/api';
import { isSocialUrl, toBase64 } from '../lib/import-photos';
import { draftOfText, readInput, saveDraft, type ImportedState } from '../lib/quick-add';
import { newKey, shrinkImage } from '../lib/recipes';
import type { RecipeDraft } from '../lib/types';
import { useFeedback } from './feedback-context';
import { ChevronRightIcon, PlusIcon } from './Icons';
import { Sheet } from './Sheet';

/** Like the server (MAX_IMAGES). */
const MAX_IMAGES = 6;
const MAX_ROWS = 6;

/** What another app, the bookmark or the shortcut handed over (see SharePage). */
export interface Shared {
  url: string;
  text: string;
  page?: { url: string; html: string };
}

type Job =
  | { kind: 'input'; raw: string }
  /** ``post``: shared with the link of a post; when the text holds no recipe, the post itself is asked */
  | { kind: 'text'; text: string; link: string | null; post?: boolean }
  | { kind: 'photos'; files: File[] }
  | { kind: 'page'; page: { url: string; html: string } }
  | { kind: 'drafts'; drafts: RecipeDraft[] };

type Outcome =
  /** One recipe, saved: it opens */
  | { kind: 'saved'; id: number; imported: ImportedState }
  /** Several on one photo or in one text, saved together */
  | { kind: 'savedAll'; count: number }
  /** Several found: which ones? */
  | { kind: 'choice'; drafts: RecipeDraft[] }
  /** Nothing here can read it: the form opens with what there is */
  | { kind: 'form'; draft: RecipeDraft }
  /** The platform gives no text: say what to do, keep the link as the source */
  | { kind: 'needsText'; link: string };

/**
 * The one field of the recipes page: paste a link or a text, or take a photo, and the recipe is
 * read and saved at once. It opens with what was unclear on top; changing it or throwing it away
 * is one tap from there. Several recipes on one photo ask which to keep.
 */
export function QuickAdd({ shared }: { shared?: Shared | null }) {
  const t = useT();
  const q = t.quickAdd;
  const gid = useGroupId();
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const { toast } = useFeedback();
  const meta = useMeta();
  const ai = meta.data?.ai_import === true;
  const web = meta.data?.url_import !== false;
  // A demo saves no photos: every visitor would see them
  const demo = !!meta.data?.demo;
  const [value, setValue] = useState('');
  // The link of a post whose text has to be pasted: the source of what comes next
  const [link, setLink] = useState<string | null>(null);
  const [choice, setChoice] = useState<RecipeDraft[] | null>(null);
  // In the address: a shortcut at the app's icon leads here
  const [open, show] = useOpenSheet();
  const [focused, setFocused] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const base = `/v1/groups/${gid}/recipes`;

  const post = <T,>(path: string, body: unknown) => apiFetch<T>(`${base}/${path}`, { method: 'POST', body: JSON.stringify(body) });
  const model = async (body: { images: string[]; text: string | null; source_url: string | null }) =>
    (await post<{ recipes: RecipeDraft[] }>('import-ai', body)).recipes;

  /** The drafts a job leads to, or what to do instead. */
  const read = async (job: Job): Promise<RecipeDraft[] | Outcome> => {
    if (job.kind === 'drafts') return job.drafts;
    if (job.kind === 'page') return [await post<RecipeDraft>('import-page', job.page)];
    if (job.kind === 'photos') {
      const images = await Promise.all(job.files.slice(0, MAX_IMAGES).map(async (file) => toBase64(await shrinkImage(file))));
      return model({ images, text: null, source_url: link });
    }
    const input = job.kind === 'text' ? { kind: 'text' as const, text: job.text, link: job.link } : readInput(job.raw);
    if (input.kind === 'empty') return [];
    if (input.kind === 'text') {
      const source = input.link ?? link;
      if (!ai) return { kind: 'form', draft: draftOfText(input.text, source) };
      try {
        return await model({ images: [], text: input.text, source_url: source });
      } catch (error) {
        // "Look at this" and a link is no recipe: then what the platform gives for the post counts
        if (job.kind === 'text' && job.post && source && error instanceof ApiError && error.code === 'ai_no_recipe') return read({ kind: 'input', raw: source });
        throw error;
      }
    }
    if (!input.social) {
      // Reading pages is turned off on this instance: the address is kept as the source
      return web ? [await post<RecipeDraft>('import-url', { url: input.url })] : { kind: 'form', draft: draftOfText('', input.url) };
    }
    try {
      const found = await post<{ text: string; source_url: string }>('social-text', { url: input.url });
      return ai ? model({ images: [], text: found.text, source_url: found.source_url }) : { kind: 'form', draft: draftOfText(found.text, found.source_url) };
    } catch (error) {
      if (error instanceof ApiError && error.code === 'social_needs_text') return { kind: 'needsText', link: input.url };
      throw error;
    }
  };

  const run = useMutation({
    mutationFn: async (job: Job): Promise<Outcome> => {
      const found = await read(job);
      if (!Array.isArray(found)) return found;
      const drafts = found.filter((draft) => draft.title.trim());
      if (drafts.length === 0) return { kind: 'form', draft: found[0] ?? draftOfText('', link) };
      if (drafts.length > 1 && job.kind !== 'drafts') return { kind: 'choice', drafts };
      let last = null;
      for (const draft of drafts) last = { draft, ...(await saveDraft(gid, draft, newKey(), !demo)) };
      await queryClient.invalidateQueries({ queryKey: groupKey(gid) });
      if (drafts.length > 1) return { kind: 'savedAll', count: drafts.length };
      return { kind: 'saved', id: last!.recipe.id, imported: { warnings: last!.draft.warnings ?? [], photoFailed: last!.photoError !== null } };
    },
    onSuccess: (outcome) => {
      if (outcome.kind === 'needsText') {
        setLink(outcome.link);
        setValue('');
        return;
      }
      setChoice(outcome.kind === 'choice' ? outcome.drafts : null);
      if (outcome.kind === 'choice') return;
      setValue('');
      setLink(null);
      if (outcome.kind === 'saved') navigate(`/g/${gid}/recipes/${outcome.id}`, { state: { imported: outcome.imported } });
      else if (outcome.kind === 'savedAll') toast(q.savedAll(outcome.count));
      else navigate(`/g/${gid}/recipes/new`, { state: { draft: outcome.draft } });
    },
  });
  const { mutate } = run;

  // What was shared arrives once. The page forgets it at once, so coming back does not add it again
  const handled = useRef(false);
  useEffect(() => {
    if (handled.current || !shared || !meta.data) return;
    handled.current = true;
    navigate({ pathname: location.pathname, search: location.search }, { replace: true, state: null });
    // Most apps share a title with the link of a page: the link is what counts, as if it had been pasted alone
    if (shared.page) mutate({ kind: 'page', page: shared.page });
    // A post shared with its caption: the caption is read, the post is its source
    else if (shared.url && shared.text && meta.data.ai_import === true && isSocialUrl(shared.url)) mutate({ kind: 'text', text: shared.text, link: shared.url, post: true });
    else if (shared.url) mutate({ kind: 'input', raw: shared.url });
    else if (shared.text) mutate({ kind: 'text', text: shared.text, link: null });
  }, [shared, meta.data, mutate, navigate, location.pathname, location.search]);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (value.trim() && !run.isPending) mutate({ kind: 'input', raw: value });
  };
  // Enter sends a single line (a link); in a text it is a new line
  const onKey = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey && !value.includes('\n')) {
      event.preventDefault();
      event.currentTarget.form?.requestSubmit();
    }
  };
  const pick = (event: ChangeEvent<HTMLInputElement>) => {
    const files = [...(event.target.files ?? [])];
    event.target.value = '';
    if (files.length) mutate({ kind: 'photos', files });
  };

  const job = run.variables;
  const slow = run.isPending && ai && job !== undefined && (job.kind === 'photos' || job.kind === 'text' || (job.kind === 'input' && readInput(job.raw).kind !== 'url'));
  const refused = run.error instanceof ApiError && run.error.code === 'fetch_failed';
  const rows = Math.min(MAX_ROWS, Math.max(1, value.split('\n').length));

  return (
    <>
      <form className="quick-add" onSubmit={submit}>
        <div className="add-row">
          <textarea value={value} onChange={(event) => setValue(event.target.value)} onKeyDown={onKey} rows={rows} maxLength={20000}
            placeholder={ai ? q.placeholder : q.placeholderLink} aria-label={ai ? q.label : q.labelLink} aria-describedby="quick-add-hint"
            onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
            autoComplete="off" autoCapitalize="none" spellCheck={false} enterKeyHint="go" />
          <button type="submit" className="button primary icon" disabled={run.isPending || !value.trim()}
            aria-label={run.isPending ? q.adding : q.add} title={q.add}><PlusIcon /></button>
          <button type="button" className="button quiet" onClick={() => show('add')}>{q.otherWays}</button>
          {ai && <input ref={picker} type="file" hidden accept="image/jpeg,image/png,image/webp,image/avif,image/heic" multiple onChange={pick}
            aria-label={q.photoLabel} />}
        </div>
        {/* What happens: shown while typing; a screen reader hears it with the field */}
        <p className={focused || value ? 'subtle small m-0' : 'sr-only'} id="quick-add-hint">{ai ? q.hint : q.hintLink}</p>
        {link && !run.isPending && <p className="notice info m-0" role="status">{ai ? q.needsText : q.needsTextNoAi}</p>}
        {run.isPending && <p className="subtle m-0" role="status">{slow ? q.reading : q.loading}</p>}
        {run.isError && !run.isPending && (
          <p className="error m-0" role="alert">
            {refused ? q.refused : errorText(run.error)}
            {refused && <> <Link to="import?tab=browser">{q.fromBrowser}</Link></>}
          </p>
        )}
      </form>
      {open === 'add' && (
        <Sheet name={q.otherWaysTitle} onClose={() => show(null)}>
          <ul className="group more-list">
            {ai && (
              <li>
                <button type="button" className="row" disabled={run.isPending} onClick={() => { show(null); picker.current?.click(); }}>
                  <span className="main"><span className="title">{q.wayPhotos}</span><span className="meta">{q.wayPhotosHint}</span></span>
                  <ChevronRightIcon />
                </button>
              </li>
            )}
            <li>
              <Link className="row" to="new">
                <span className="main"><span className="title">{q.wayByHand}</span><span className="meta">{q.wayByHandHint}</span></span>
                <ChevronRightIcon />
              </Link>
            </li>
            <li>
              <Link className="row" to="import">
                <span className="main"><span className="title">{q.wayApp}</span><span className="meta">{q.wayAppHint}</span></span>
                <ChevronRightIcon />
              </Link>
            </li>
            <li>
              <Link className="row" to="import?tab=browser">
                <span className="main"><span className="title">{q.wayBrowser}</span><span className="meta">{q.wayBrowserHint}</span></span>
                <ChevronRightIcon />
              </Link>
            </li>
          </ul>
        </Sheet>
      )}
      {choice && (
        <Sheet name={q.severalTitle} onClose={() => setChoice(null)}>
          <p className="subtle small">{q.severalHint}</p>
          <ul className="group">
            {choice.map((draft, index) => (
              <li key={index}>
                <button type="button" className="row" disabled={run.isPending} onClick={() => mutate({ kind: 'drafts', drafts: [draft] })}>
                  <span className="main">
                    <span className="title dish">{draft.title}</span>
                    <span className="meta">{t.importer.draftFacts(draft.ingredients.length, draft.steps.length)}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {run.isError && <p className="error" role="alert">{errorText(run.error)}</p>}
          <div className="button-row">
            <button type="button" className="button primary" disabled={run.isPending} onClick={() => mutate({ kind: 'drafts', drafts: choice })}>
              {q.saveAll(choice.length)}
            </button>
            <button type="button" className="button" onClick={() => setChoice(null)}>{t.common.cancel}</button>
          </div>
        </Sheet>
      )}
    </>
  );
}
