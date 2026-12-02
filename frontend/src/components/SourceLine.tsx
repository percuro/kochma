import { APP_NAME } from '../app/brand';
import { useT } from '../i18n';

/** Where a recipe is from and under which licence: what CC BY-SA asks to be named. */
export function SourceLine({ source, url, credit, license, licenseUrl, note }: {
  source: string | null;
  url: string | null;
  credit: string | null;
  license: string | null;
  licenseUrl: string | null;
  note?: string | null;
}) {
  const t = useT();
  const r = t.recipes;
  const d = t.discover;
  const parts = [];
  if (source === 'own') parts.push(<span key="own">{r.ownCollection(APP_NAME)}</span>);
  else if (url) {
    parts.push(
      <span key="source">
        {r.source}: <a href={url} target="_blank" rel="noopener noreferrer">{source === 'wikibooks' ? d.wikibooks : new URL(url).hostname}</a>
      </span>,
    );
  }
  if (credit) {
    parts.push(
      <span key="credit">
        {credit}
        {url && /wikibooks\.org\/wiki\//.test(url) && <> (<a href={`${url}?action=history`} target="_blank" rel="noopener noreferrer">{d.history}</a>)</>}
      </span>,
    );
  }
  if (license) {
    parts.push(
      <span key="license">
        {r.license}: {licenseUrl ? <a href={licenseUrl} target="_blank" rel="noopener noreferrer license">{license}</a> : license}
      </span>,
    );
  }
  if (note) parts.push(<span key="note">{note}</span>);
  return <>{parts.flatMap((part, index) => (index ? [' · ', part] : [part]))}</>;
}

/** "Photo: Burkhard Mücke, CC BY-SA 4.0", linked to the picture's page. */
export function PhotoCredit({ credit, license, url }: { credit: string | null | undefined; license: string | null | undefined; url: string | null | undefined }) {
  const r = useT().recipes;
  const text = r.photoCredit(credit ?? '', license ?? '');
  return url ? <a href={url} target="_blank" rel="noopener noreferrer">{text}</a> : <>{text}</>;
}
