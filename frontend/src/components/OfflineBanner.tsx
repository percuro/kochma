import { useOnline } from '../hooks/useOnline';
import { useT } from '../i18n';

/** Shown while the device reports no network. */
export function OfflineBanner() {
  const t = useT();
  const online = useOnline();
  if (online) return null;
  return <div className="banner warn" role="status">{t.offline.banner}</div>;
}
