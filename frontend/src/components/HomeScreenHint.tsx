import { useSearchParams } from 'react-router-dom';
import { useT } from '../i18n';
import { isIos, isStandalone } from '../lib/push';

/**
 * After joining by an invitation (?joined=1), on a phone and in the browser: how the app gets
 * onto the home screen. Said once, where it is of use, and gone with one tap.
 */
export function HomeScreenHint() {
  const t = useT();
  const [params, setParams] = useSearchParams();
  const phone = isIos() || window.matchMedia?.('(pointer: coarse)').matches;
  if (!params.has('joined') || !phone || isStandalone()) return null;
  const close = () => {
    params.delete('joined');
    setParams(params, { replace: true });
  };
  return (
    <div className="notice info" role="note">
      <p>{t.shopping.homeScreen} {isIos() ? t.shopping.homeScreenIos : t.shopping.homeScreenOther}</p>
      <button type="button" className="button small" onClick={close}>{t.common.close}</button>
    </div>
  );
}
