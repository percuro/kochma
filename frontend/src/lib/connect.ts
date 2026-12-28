/**
 * The household's overview (vorzimma) asks to be connected: it opens /connect with its request in
 * the fragment, which no server sees. The request is read once, before the router starts, and kept
 * for this tab, so that a login in between (also one at a provider) does not lose it.
 *
 * What it says is not trusted: the page shows it, the person decides, and the way back only ever
 * goes to the configured address (VORZIMMA_URL).
 *
 * This file is the same in all apps of the suite.
 */
const KEY = 'connect-request';
const PATH = '/connect';

export interface ConnectRequest {
  state: string;
  code_challenge: string;
  scopes: string[];
}

export function readConnectRequest(hash: string): ConnectRequest | null {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const state = params.get('state') ?? '';
  const code_challenge = params.get('code_challenge') ?? '';
  const scopes = (params.get('scopes') ?? '').split(',').filter((scope) => /^[a-z]{1,20}$/.test(scope));
  if (!/^[A-Za-z0-9_-]{16,128}$/.test(state) || !/^[A-Za-z0-9_-]{43}$/.test(code_challenge) || !scopes.length) return null;
  return { state, code_challenge, scopes };
}

/** Once, before the router is created: keep the request and take it off the address. */
export function takeConnectRequest(): void {
  if (typeof window === 'undefined' || window.location.pathname !== PATH) return;
  const request = readConnectRequest(window.location.hash);
  if (!request) return;
  storage(() => window.sessionStorage.setItem(KEY, JSON.stringify(request)));
  window.history.replaceState(window.history.state, '', PATH + window.location.search);
}

/** What the overview asked for in this tab, until it is answered. */
export function connectRequest(): ConnectRequest | null {
  const kept = storage(() => window.sessionStorage.getItem(KEY));
  return kept ? (JSON.parse(kept) as ConnectRequest) : null;
}

export function dropConnectRequest(): void {
  storage(() => window.sessionStorage.removeItem(KEY));
}

/** Back to the overview without a connection. */
export function declinedUrl(home: string, state: string): string {
  return `${home.replace(/\/+$/, '')}/connected#error=declined&state=${state}`;
}

// Storage can be off (private mode, settings): then the page says to start again in the overview
function storage<T>(act: () => T): T | null {
  try {
    return act();
  } catch {
    return null;
  }
}
