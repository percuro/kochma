import { useDemo } from '../hooks/useMeta';
import { useT } from '../i18n';

/** On every page of a demo instance: everyone shares the account, and it starts afresh every hour. */
export function DemoBanner() {
  const t = useT();
  if (!useDemo()) return null;
  return <div className="banner" role="note">{t.demo.banner}</div>;
}
