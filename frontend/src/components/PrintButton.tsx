import { useT } from '../i18n';

/** "Print" at the end of a page that is worth having on paper; the print styles leave out everything to tap. */
export function PrintButton() {
  const t = useT();
  return <button type="button" className="link-button" onClick={() => window.print()}>{t.common.print}</button>;
}
