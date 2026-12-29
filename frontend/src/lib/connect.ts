/**
 * The household's overview (vorzimma) asks to be connected: it opens /connect with its request in
 * the fragment, which no server sees. The request is read once, before the router starts, and kept
 * for this tab, so that a login in between (also one at a provider) does not lose it.
 *
 * What it says is not trusted: the page shows it, the person decides, and the way back only ever
 * goes to the configured address (VORZIMMA_URL).
 *
 * For somebody the overview invited it also brings a one-time link into this app (`invite`): then one
 * page makes the account and connects (pages/JoinConnectPage.tsx). The way through a login provider
 * leaves that page; that the person agreed there is kept with the request for a few minutes, and
 * coming back finishes it. A new request from the overview is never agreed to beforehand.
 *
 * This file is the same in all apps of the suite.
 */
const KEY = 'connect-request';
export const CONNECT_PATH = '/connect';
const AGREED_FOR_MS = 10 * 60_000;

export interface ConnectRequest {
  state: string;
  code_challenge: string;
  scopes: string[];
  /** One-time link into this app, and what the overview suggests for the new account */
  invite?: string;
  name?: string;
  username?: string;
  /** When the person agreed on the page that makes the account (ms since 1970) */
  agreed?: number;
  /** The group the link led into */
  group_id?: number;
}

export function readConnectRequest(hash: string): ConnectRequest | null {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const state = params.get('state') ?? '';
  const code_challenge = params.get('code_challenge') ?? '';
  const scopes = (params.get('scopes') ?? '').split(',').filter((scope) => /^[a-z]{1,20}$/.test(scope));
  if (!/^[A-Za-z0-9_-]{16,128}$/.test(state) || !/^[A-Za-z0-9_-]{43}$/.test(code_challenge) || !scopes.length) return null;
  const request: ConnectRequest = { state, code_challenge, scopes };
  const invite = params.get('invite') ?? '';
  if (/^[A-Za-z0-9_-]{16,128}$/.test(invite)) {
    request.invite = invite;
    const name = (params.get('name') ?? '').trim().slice(0, 80);
    const username = (params.get('username') ?? '').trim().toLowerCase();
    if (name) request.name = name;
    if (/^[a-z0-9._-]{3,32}$/.test(username)) request.username = username;
  }
  return request;
}

/**
 * Coming back from the provider to `address` (path and query): the request to go on with, or null
 * when nothing was agreed to (any more). In (/ or the group, where an app may greet who has just
 * joined on one of its pages: ?joined=1): it can be confirmed. Refused (/login#error=…): back to the
 * page it started from, which says why.
 */
export function afterProvider(kept: ConnectRequest | null, address: string, now = Date.now()): ConnectRequest | null {
  if (!kept?.agreed || Math.abs(now - kept.agreed) > AGREED_FOR_MS) return null;
  if (address === '/login') return { ...kept, agreed: undefined };
  const group = /^\/g\/(\d+)(?:\/[a-z]+\?joined=1)?$/.exec(address);
  if (group) return { ...kept, group_id: Number(group[1]) };
  return address === '/' ? kept : null;
}

/** Once, before the router is created: keep the request and take it off the address. */
export function takeConnectRequest(): void {
  if (typeof window === 'undefined') return;
  const { pathname, search, hash } = window.location;
  if (pathname === CONNECT_PATH) {
    const request = readConnectRequest(hash);
    if (!request) return;
    keepConnectRequest(request);
    window.history.replaceState(window.history.state, '', CONNECT_PATH + search);
    return;
  }
  const request = afterProvider(connectRequest(), pathname + search);
  if (!request) return;
  keepConnectRequest(request);
  window.history.replaceState(window.history.state, '', CONNECT_PATH + hash);
}

export function keepConnectRequest(request: ConnectRequest): void {
  storage(() => window.sessionStorage.setItem(KEY, JSON.stringify(request)));
}

/**
 * Agreed to on the page that makes the account, with the scopes it named. Only these go on: it can
 * turn out that the person has an account that may do more, and nobody said that to them.
 */
export function agreedTo(request: ConnectRequest, scopes: string[], group_id?: number | null, now = Date.now()): ConnectRequest {
  return { ...request, scopes, agreed: now, group_id: group_id ?? undefined };
}

/** What the app's server gets of it. */
export function connectBody({ state, code_challenge, scopes }: ConnectRequest) {
  return { state, code_challenge, scopes };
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
