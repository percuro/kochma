import { useCallback, useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { isViaProvider, withoutVia } from '../lib/oidc';

/**
 * Opened from another app with ?via=provider (vorzimma's cards and dock): without a session, the
 * login at the provider starts at once. The parameter leaves the address right away, so neither a
 * reload nor the way back from a failed login starts it again; the answer is kept until `done`.
 */
export function useViaProvider(): [boolean, () => void] {
  const location = useLocation();
  const navigate = useNavigate();
  const [via, setVia] = useState(() => isViaProvider(location.search));
  useEffect(() => {
    if (!isViaProvider(location.search)) return;
    navigate({ pathname: location.pathname, search: withoutVia(location.search), hash: location.hash }, { replace: true });
  }, [location.pathname, location.search, location.hash, navigate]);
  const done = useCallback(() => setVia(false), []);
  return [via, done];
}
