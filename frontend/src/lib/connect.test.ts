import { describe, expect, it } from 'vitest';
import { afterProvider, agreedTo, declinedUrl, readConnectRequest } from './connect';

const state = 's'.repeat(24);
const code_challenge = 'c'.repeat(43);

describe('readConnectRequest', () => {
  it('reads a complete request', () => {
    expect(readConnectRequest(`#state=${state}&code_challenge=${code_challenge}&scopes=read,tick`)).toEqual({
      state,
      code_challenge,
      scopes: ['read', 'tick'],
    });
  });

  it('refuses anything that is not one', () => {
    expect(readConnectRequest('')).toBeNull();
    expect(readConnectRequest(`#state=${state}&scopes=read`)).toBeNull();
    expect(readConnectRequest(`#state=<b>&code_challenge=${code_challenge}&scopes=read`)).toBeNull();
    expect(readConnectRequest(`#state=${state}&code_challenge=${code_challenge}&scopes=<b>`)).toBeNull();
  });
});

describe('an invitation of the overview', () => {
  const invite = 'i'.repeat(43);
  const hash = (more: string) => `#state=${state}&code_challenge=${code_challenge}&scopes=read&${more}`;

  it('comes with the request, with a name and a username to start from', () => {
    const request = readConnectRequest(hash(`invite=${invite}&name=Mia+M%C3%BCller&username=Mia`));
    expect(request).toEqual({ state, code_challenge, scopes: ['read'], invite, name: 'Mia Müller', username: 'mia' });
  });

  it('leaves out what does not fit, and agrees to nothing', () => {
    expect(readConnectRequest(hash('invite=<b>&name=Mia&username=mia'))).toEqual({ state, code_challenge, scopes: ['read'] });
    expect(readConnectRequest(hash(`invite=${invite}&username=a%20b&agreed=1&group_id=3`))).toEqual({ state, code_challenge, scopes: ['read'], invite });
  });
});

describe('afterProvider', () => {
  const kept = { state, code_challenge, scopes: ['read'], invite: 'i'.repeat(43), agreed: 1_000_000 };

  it('goes on in the group the link led into', () => {
    expect(afterProvider(kept, '/g/7', 1_060_000)).toEqual({ ...kept, group_id: 7 });
    expect(afterProvider(kept, '/g/7/today?joined=1', 1_060_000)).toEqual({ ...kept, group_id: 7 });
    expect(afterProvider(kept, '/', 1_060_000)).toEqual(kept);
  });

  it('starts over after a refusal', () => {
    expect(afterProvider(kept, '/login', 1_060_000)?.agreed).toBeUndefined();
    expect(afterProvider(kept, '/login', 1_060_000)?.invite).toBe(kept.invite);
  });

  it('leaves everything else alone', () => {
    expect(afterProvider(null, '/')).toBeNull();
    expect(afterProvider({ ...kept, agreed: undefined }, '/', 1_060_000)).toBeNull();
    expect(afterProvider(kept, '/g/7', 1_000_000 + 11 * 60_000)).toBeNull();
    expect(afterProvider(kept, '/g/7/today', 1_060_000)).toBeNull();
    expect(afterProvider(kept, '/profile', 1_060_000)).toBeNull();
  });
});

describe('agreedTo', () => {
  it('goes on with what the page named, and nothing else', () => {
    const request = { state, code_challenge, scopes: ['read', 'invite'], invite: 'i'.repeat(43) };
    expect(agreedTo(request, ['read'], null, 5)).toEqual({ ...request, scopes: ['read'], agreed: 5 });
    expect(agreedTo(request, ['read'], 7, 5).group_id).toBe(7);
  });
});

describe('declinedUrl', () => {
  it('goes back to the configured address', () => {
    expect(declinedUrl('https://home.example.org/', state)).toBe(`https://home.example.org/connected#error=declined&state=${state}`);
  });
});
