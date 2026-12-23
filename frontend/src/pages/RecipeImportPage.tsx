import { useState } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { ChevronLeftIcon } from '../components/Icons';
import { useMeta } from '../hooks/useMeta';
import { useT } from '../i18n';
import { bookmarklet, captureScript } from '../lib/page-capture';
import { AppImport } from './AppImport';

/**
 * The ways to a recipe besides the field on the recipes page (a link, a text, a photo): the
 * export of another recipe app, and taking a page over from the browser when its site refuses
 * the server. Links of earlier releases (?tab=url, ?tab=text, ?tab=photo) lead to the field.
 */
export function RecipeImportPage() {
  const t = useT();
  const i = t.importer;
  const [params] = useSearchParams();
  const web = useMeta().data?.url_import !== false;
  const tab = params.get('tab');
  // Until 0.8 the address, the text and the photos had tabs here; the browser's help was under the address
  if (tab === 'text' || tab === 'photo' || (tab === 'url' && params.get('help') !== 'browser')) return <Navigate to=".." relative="path" replace />;
  return (
    <>
      <p className="m-0"><Link className="back" to=".." relative="path"><ChevronLeftIcon />{t.recipes.title}</Link></p>
      <h1>{i.title}</h1>
      <p className="subtle">{i.intro}</p>
      <h2>{i.wayApp}</h2>
      <AppImport />
      <p className="subtle small">{t.appImport.privacy}</p>
      {web && (
        <>
          <h2>{i.wayBrowser}</h2>
          <div className="card">
            <FromBrowser open={tab === 'browser' || tab === 'url'} />
          </div>
        </>
      )}
      <p className="subtle small">{i.household} <Link to="/profile?open=household-import">{i.householdLink}</Link></p>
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
