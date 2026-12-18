import { useCallback, useState } from 'react';
import { openedViaProvider } from '../lib/entry';

/**
 * Opened from another app with ?via=provider (vorzimma's cards and dock): without a session, the
 * login at the provider starts at once. lib/entry.ts took the parameter off before the router
 * started, so neither a reload nor the way back from a failed login starts it again; the answer
 * is kept until `done`.
 */
export function useViaProvider(): [boolean, () => void] {
  const [via, setVia] = useState(openedViaProvider);
  const done = useCallback(() => setVia(false), []);
  return [via, done];
}
