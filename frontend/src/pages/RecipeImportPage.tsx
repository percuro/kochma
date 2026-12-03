import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation } from '@tanstack/react-query';
import { ChevronLeftIcon } from '../components/Icons';
import { useGroupId } from '../hooks/useGroupData';
import { useMeta } from '../hooks/useMeta';
import { useT } from '../i18n';
import { ApiError, apiFetch, errorText } from '../lib/api';
import { isSocialUrl, keepImportPhotos, toBase64, type ImportPhoto } from '../lib/import-photos';
import { bookmarklet, captureScript } from '../lib/page-capture';
import { newKey, shrinkImage } from '../lib/recipes';
import { AppImport } from './AppImport';
import type { RecipeDraft } from '../lib/types';

type Way = 'url' | 'photo' | 'text' | 'app';
/** Like the server (MAX_IMAGES). */
const MAX_IMAGES = 6;

/**
 * Take a recipe from somewhere else: the page of a recipe site, photos (a cookbook page, a
 * handwritten card, screenshots of a post) or a pasted text. Whatever the way, the result
 * opens in the form to be read through; nothing is saved here.
 */
export function RecipeImportPage() {
  const t = useT();
  const r = t.recipes;
  const i = t.importer;
  const gid = useGroupId();
  const navigate = useNavigate();
  const meta = useMeta();
  const shared = (useLocation().state as { shared?: { url: string; text: string; page?: { url: string; html: string } } } | null)?.shared;
  const [params, setParams] = useSearchParams();
  const ai = meta.data?.ai_import === true;
  const web = meta.data?.url_import !== false;
  // An export of another app is read on this device: always possible
  const ways: Way[] = [...(web ? (['url'] as const) : []), ...(ai ? (['photo', 'text'] as const) : []), 'app'];
  // The way that is wanted, from the address or from what was shared. It takes effect as soon as the
  // instance is known to offer it: the answer to a shared link may arrive before that is known
  const [wanted, setWanted] = useState<Way | null>(
    () => (params.get('tab') as Way | null) ?? (shared && !shared.url && shared.text ? 'text' : null),
  );
  const way: Way = wanted && ways.includes(wanted) ? wanted : (ways[0] ?? 'url');
  const select = (next: Way) => {
    setWanted(next);
    setParams({ tab: next }, { replace: true, state: null });
  };

  const [url, setUrl] = useState(shared?.url ?? '');
  const [text, setText] = useState(shared?.text ?? '');
  const [link, setLink] = useState('');
  const [photos, setPhotos] = useState<ImportPhoto[]>([]);
  const [note, setNote] = useState<string | null>(null);
  // A post whose platform gives no text: what to say depends on whether text can be read here
  const [needsText, setNeedsText] = useState(false);
  const [choice, setChoice] = useState<{ drafts: RecipeDraft[]; photosId: string | null } | null>(null);
  const [importId] = useState(newKey);
  const base = `/v1/groups/${gid}/recipes`;

  const open = (draft: RecipeDraft, photosId: string | null) =>
    navigate('../new', { relative: 'path', state: { draft, photosId } });
  const offer = (drafts: RecipeDraft[], photosId: string | null) => {
    if (drafts.length === 1) open(drafts[0], photosId);
    else setChoice({ drafts, photosId });
  };

  /** A post on a platform: its text, if the platform gives one, goes to the text field with the link. */
  const social = useMutation({
    mutationFn: (address: string) =>
      apiFetch<{ text: string; source_url: string }>(`${base}/social-text`, { method: 'POST', body: JSON.stringify({ url: address }) }),
    onSuccess: (found) => {
      setText(found.text);
      setLink(found.source_url);
      setNote(i.socialFound);
      select('text');
    },
    onError: (error, address) => {
      if (!(error instanceof ApiError) || error.code !== 'social_needs_text') return;
      setLink(/^https?:\/\//i.test(address) ? address : `https://${address}`);
      setNeedsText(true);
      select('text');
    },
  });

  const fromPage = useMutation({
    mutationFn: () => apiFetch<RecipeDraft>(`${base}/import-url`, { method: 'POST', body: JSON.stringify({ url: url.trim() }) }),
    onSuccess: (draft) => open(draft, null),
  });

  /** A page read in the browser (bookmarklet or shortcut): the server reads it without fetching anything */
  const fromCapture = useMutation({
    mutationFn: (page: { url: string; html: string }) =>
      apiFetch<RecipeDraft>(`${base}/import-page`, { method: 'POST', body: JSON.stringify(page) }),
    onSuccess: (draft) => open(draft, null),
  });

  const read = useMutation({
    mutationFn: async (kind: 'photo' | 'text') => {
      const images = kind === 'photo' ? await Promise.all(photos.map((photo) => toBase64(photo.blob))) : [];
      const body = { images, text: kind === 'text' ? text : null, source_url: kind === 'text' && link.trim() ? link.trim() : null };
      const found = await apiFetch<{ recipes: RecipeDraft[] }>(`${base}/import-ai`, { method: 'POST', body: JSON.stringify(body) });
      return { drafts: found.recipes, photosId: kind === 'photo' ? keepImportPhotos(importId, photos) : null };
    },
    onSuccess: ({ drafts, photosId }) => offer(drafts, photosId),
  });

  // What another app shared arrives once: the text of a post is looked up; a plain text opens the
  // text tab (see `wanted` above), the address of a page is filled in
  const handled = useRef(false);
  const { mutate: lookUp } = social;
  const { mutate: readCaptured } = fromCapture;
  useEffect(() => {
    if (handled.current || !shared) return;
    handled.current = true;
    if (shared.page) readCaptured(shared.page);
    else if (shared.url && isSocialUrl(shared.url)) lookUp(shared.url);
  }, [shared, lookUp, readCaptured]);

  const submitUrl = (event: FormEvent) => {
    event.preventDefault();
    const address = url.trim();
    if (!address) return;
    setNote(null);
    setNeedsText(false);
    if (isSocialUrl(address)) social.mutate(address);
    else fromPage.mutate();
  };

  const pick = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = [...(event.target.files ?? [])].slice(0, MAX_IMAGES - photos.length);
    event.target.value = '';
    for (const file of files) {
      const blob = await shrinkImage(file);
      setPhotos((current) => [...current, { key: newKey(), blob, url: URL.createObjectURL(blob) }]);
    }
  };
  const remove = (key: string) =>
    setPhotos((current) => {
      current.filter((photo) => photo.key === key).forEach((photo) => URL.revokeObjectURL(photo.url));
      return current.filter((photo) => photo.key !== key);
    });

  const labels: Record<Way, string> = { url: i.wayUrl, photo: i.wayPhoto, text: i.wayText, app: i.wayApp };
  const busy = fromPage.isPending || fromCapture.isPending || social.isPending || read.isPending;
  const failed = [fromPage, fromCapture, read].find((mutation) => mutation.isError)?.error
    ?? (social.error instanceof ApiError && social.error.code === 'social_needs_text' ? null : social.error);

  if (choice) {
    return (
      <>
        <p className="m-0"><Link className="back" to=".." relative="path"><ChevronLeftIcon />{r.title}</Link></p>
        <h1>{i.severalTitle}</h1>
        <p className="subtle">{i.severalHint}</p>
        <ul className="list card">
          {choice.drafts.map((draft, index) => (
            <li key={index}>
              <button type="button" className="row" onClick={() => open(draft, choice.photosId)}>
                <span className="main">
                  <span className="title dish">{draft.title}</span>
                  <span className="meta">{i.draftFacts(draft.ingredients.length, draft.steps.length)}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
        <div className="button-row">
          <button type="button" className="button" onClick={() => setChoice(null)}>{t.common.cancel}</button>
        </div>
      </>
    );
  }

  return (
    <>
      <p className="m-0"><Link className="back" to=".." relative="path"><ChevronLeftIcon />{r.title}</Link></p>
      <h1>{i.title}</h1>
      {ways.length > 1 && (
        <div className="tabs-inline" role="group" aria-label={i.ways}>
          {ways.map((key) => (
            <button key={key} type="button" className="chip" aria-pressed={way === key} onClick={() => { setNote(null); setNeedsText(false); select(key); }}>
              {labels[key]}
            </button>
          ))}
        </div>
      )}
      {note && <p className="notice info" role="status">{note}</p>}
      {needsText && meta.data && <p className="notice info" role="status">{ai ? i.socialNeedsText : i.socialNoAi}</p>}

      {way === 'url' && web && (
        <form className="card form" onSubmit={submitUrl}>
          <label className="field">
            <span>{r.importUrl}</span>
            <input type="url" inputMode="url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://" required
              maxLength={2000} autoComplete="off" autoCapitalize="none" spellCheck={false} />
            <span className="hint">{r.importHint}</span>
          </label>
          <div className="button-row mt-0">
            <button type="submit" className="button primary" disabled={busy}>{busy ? r.importing : r.importLoad}</button>
          </div>
          <FromBrowser open={params.get('help') === 'browser'} />
        </form>
      )}

      {way === 'photo' && ai && (
        <form className="card form" onSubmit={(event) => { event.preventDefault(); if (photos.length) read.mutate('photo'); }}>
          <p className="subtle small m-0">{i.photoHint}</p>
          {photos.length > 0 && (
            <ul className="photo-grid">
              {photos.map((photo, index) => (
                <li key={photo.key}>
                  <img src={photo.url} alt={i.photoNumber(index + 1)} />
                  <button type="button" className="button small" onClick={() => remove(photo.key)}>{t.recipeForm.removePhoto}</button>
                </li>
              ))}
            </ul>
          )}
          {photos.length < MAX_IMAGES ? (
            <label className="field">
              <span>{photos.length ? i.morePhotos : i.choosePhotos}</span>
              <input type="file" accept="image/jpeg,image/png,image/webp,image/avif,image/heic" multiple onChange={pick} />
            </label>
          ) : <p className="subtle small m-0">{i.photoLimit(MAX_IMAGES)}</p>}
          <div className="button-row mt-0">
            <button type="submit" className="button primary" disabled={busy || photos.length === 0}>{read.isPending ? i.reading : i.read}</button>
          </div>
        </form>
      )}

      {way === 'text' && ai && (
        <form className="card form" onSubmit={(event) => { event.preventDefault(); if (text.trim()) read.mutate('text'); }}>
          <label className="field">
            <span>{i.text}</span>
            <textarea value={text} onChange={(e) => setText(e.target.value)} rows={10} maxLength={20000} required />
            <span className="hint">{i.textHint}</span>
          </label>
          <label className="field">
            <span>{i.link} <span className="hint">{t.recipeForm.optional}</span></span>
            <input type="url" inputMode="url" value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://" maxLength={500}
              autoComplete="off" autoCapitalize="none" spellCheck={false} />
          </label>
          <div className="button-row mt-0">
            <button type="submit" className="button primary" disabled={busy || !text.trim()}>{read.isPending ? i.reading : i.read}</button>
          </div>
        </form>
      )}

      {way === 'app' && <AppImport />}

      {read.isPending && <p className="subtle" role="status">{i.readingHint}</p>}
      {failed != null && !busy && <p className="error" role="alert">{errorText(failed)}</p>}
      <p className="subtle small">{way === 'url' ? r.importNote : way === 'app' ? t.appImport.privacy : i.privacy}</p>
    </>
  );
}

/** For sites that refuse the server: a bookmarklet and an iPhone shortcut that hand over the open page. */
function FromBrowser({ open }: { open: boolean }) {
  const i = useT().importer;
  const origin = window.location.origin;
  return (
    <details className="from-browser" open={open}>
      <summary>{i.browserTitle}</summary>
      <p className="subtle small">{i.browserIntro}</p>
      <h3>{i.browserComputer}</h3>
      <p className="small m-0">{i.browserComputerSteps}</p>
      <CopyField label={i.browserBookmarklet} value={bookmarklet(origin)} />
      <h3>{i.browserIphone}</h3>
      <ol className="small">
        {i.browserIphoneSteps.map((step) => <li key={step}>{step}</li>)}
      </ol>
      <CopyField label={i.browserScript} value={captureScript(origin, 'shortcut')} />
      <p className="subtle small m-0">{i.browserPhoto}</p>
    </details>
  );
}

function CopyField({ label, value }: { label: string; value: string }) {
  const t = useT();
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
    } catch {
      // Not allowed: the field stays selectable
    }
  };
  return (
    <div className="form mt-1">
      <label className="field m-0">
        <span>{label}</span>
        <textarea readOnly value={value} rows={3} spellCheck={false} onFocus={(e) => e.target.select()} />
      </label>
      <div className="button-row mt-0">
        <button type="button" className="button small" onClick={() => void copy()}>{copied ? t.importer.browserCopied : t.importer.browserCopy}</button>
      </div>
    </div>
  );
}
