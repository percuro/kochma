import { describe, expect, it } from 'vitest';
import { loginReturnPath, parseHashParams } from './oidc';

describe('parseHashParams', () => {
  it('reads what the OIDC callback puts in the fragment', () => {
    expect(parseHashParams('#error=oidc_no_account')).toEqual({ error: 'oidc_no_account' });
    expect(parseHashParams('reauth=ok')).toEqual({ reauth: 'ok' });
    expect(parseHashParams('')).toEqual({});
  });
});

describe('loginReturnPath', () => {
  it('comes back to this page only when it is a plain path', () => {
    expect(loginReturnPath('/g/1/today')).toBe('/g/1/today');
    expect(loginReturnPath('/')).toBe('/');
    expect(loginReturnPath('//evil.example')).toBe('/');
    expect(loginReturnPath('/\\evil.example')).toBe('/');
    expect(loginReturnPath('/a b')).toBe('/');
    expect(loginReturnPath(`/${'a'.repeat(64)}`)).toBe('/');
  });
});
