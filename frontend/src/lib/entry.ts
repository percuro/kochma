/**
 * Marks another app puts on the address when it opens this one (vorzimma, the household's
 * overview). They are read and taken off once, before the router starts: taken off later, they
 * undid the start page's redirect for people already signed in: a blank page up to fahrma 0.14,
 * kochma 1.2, machma 0.1.0-rc.2 and pomale 1.1.
 *
 * - `via=provider`: without a session, the login at the provider starts at once (AppLayout).
 * - `from=home`: opened from the overview in a browser tab. The tab keeps that, also through a
 *   login at the provider, and the top bar links back to the overview's configured address.
 *
 * This file is the same in fahrma, kochma, machma and pomale.
 */
const FROM_HOME = 'opened-from-home';

let viaProvider = false;

export interface EntryMarks {
  viaProvider: boolean;
  fromHome: boolean;
  /** The query without the marks: "?a=1", or "" when nothing is left */
  search: string;
}

export function readEntryMarks(search: string): EntryMarks {
  const params = new URLSearchParams(search);
  const marks = { viaProvider: params.get('via') === 'provider', fromHome: params.get('from') === 'home' };
  if (marks.viaProvider) params.delete('via');
  if (marks.fromHome) params.delete('from');
  const rest = params.toString();
  return { ...marks, search: rest ? `?${rest}` : '' };
}

/** Once, before the router is created: remember the marks and take them off the address. */
export function takeEntryMarks(): void {
  if (typeof window === 'undefined') return;
  const { pathname, search, hash } = window.location;
  const marks = readEntryMarks(search);
  viaProvider = marks.viaProvider;
  if (marks.fromHome) storage(() => window.sessionStorage.setItem(FROM_HOME, '1'));
  if (marks.search !== search) window.history.replaceState(window.history.state, '', pathname + marks.search + hash);
}

/** The page was opened with ?via=provider. */
export function openedViaProvider(): boolean {
  return viaProvider;
}

/** This tab came from the household's overview. */
export function openedFromHome(): boolean {
  return storage(() => window.sessionStorage.getItem(FROM_HOME)) === '1';
}

// Storage can be off (private mode, settings): then there is simply no link back
function storage<T>(act: () => T): T | null {
  try {
    return act();
  } catch {
    return null;
  }
}
