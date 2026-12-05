import { Navigate, useLocation, useSearchParams } from 'react-router-dom';
import { useSession } from '../hooks/useSession';
import { sharedContent } from '../lib/import-photos';
import { readCapture } from '../lib/page-capture';
import { readLastGroup } from '../lib/storage';

/**
 * Where "Share" from another app lands (the web app's share target, or a shortcut that opens
 * /share?url=…, or a bookmarklet that opens /share#page=…): the link, text or page goes on to the
 * recipes of the household used last, where it is read and saved like something pasted there.
 */
export function SharePage() {
  const me = useSession();
  const [params] = useSearchParams();
  // A recipe page taken over in the browser (lib/page-capture.ts), after "#" so the server never sees it
  const page = readCapture(useLocation().hash);
  // The household used last on this device. The list of households may be the one this device
  // kept from an earlier start, so the remembered one counts even if it is not in it yet; a
  // household that no longer exists says so on the page it leads to
  const target = readLastGroup() ?? me.groups[0]?.id;
  if (!target) return <Navigate to="/" replace />;
  return <Navigate to={`/g/${target}/recipes`} replace state={{ shared: page ? { url: page.url, text: '', page } : sharedContent(params) }} />;
}
