import { Navigate, useSearchParams } from 'react-router-dom';
import { useSession } from '../hooks/useSession';
import { sharedContent } from '../lib/import-photos';
import { readLastGroup } from '../lib/storage';

/**
 * Where "Share" from another app lands (the web app's share target, or a shortcut that opens
 * /share?url=…): the link or text goes on to the import of the household used last.
 */
export function SharePage() {
  const me = useSession();
  const [params] = useSearchParams();
  // The household used last on this device. The list of households may be the one this device
  // kept from an earlier start, so the remembered one counts even if it is not in it yet; a
  // household that no longer exists says so on the page it leads to
  const target = readLastGroup() ?? me.groups[0]?.id;
  if (!target) return <Navigate to="/" replace />;
  return <Navigate to={`/g/${target}/recipes/import`} replace state={{ shared: sharedContent(params) }} />;
}
