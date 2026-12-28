import { describe, expect, it } from 'vitest';
import { declinedUrl, readConnectRequest } from './connect';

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

describe('declinedUrl', () => {
  it('goes back to the configured address', () => {
    expect(declinedUrl('https://home.example.org/', state)).toBe(`https://home.example.org/connected#error=declined&state=${state}`);
  });
});
