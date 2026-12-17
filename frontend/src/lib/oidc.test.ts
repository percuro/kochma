import { describe, expect, it } from 'vitest';
import { isViaProvider, loginReturnPath, parseHashParams, withoutVia } from './oidc';

describe('parseHashParams', () => {
  it('reads what the OIDC callback puts in the fragment', () => {
    expect(parseHashParams('#error=oidc_no_account')).toEqual({ error: 'oidc_no_account' });
    expect(parseHashParams('reauth=ok')).toEqual({ reauth: 'ok' });
    expect(parseHashParams('')).toEqual({});
  });
});

describe('?via=provider', () => {
  it('is read only with exactly that value', () => {
    expect(isViaProvider('?via=provider')).toBe(true);
    expect(isViaProvider('?a=1&via=provider')).toBe(true);
    expect(isViaProvider('?via=other')).toBe(false);
    expect(isViaProvider('')).toBe(false);
  });

  it('leaves the address without touching the rest of the query', () => {
    expect(withoutVia('?via=provider')).toBe('');
    expect(withoutVia('?a=1&via=provider&b=2')).toBe('?a=1&b=2');
  });

  it('comes back to this page only when it is a plain path', () => {
    expect(loginReturnPath('/g/1/today')).toBe('/g/1/today');
    expect(loginReturnPath('/')).toBe('/');
    expect(loginReturnPath('//evil.example')).toBe('/');
    expect(loginReturnPath('/\\evil.example')).toBe('/');
    expect(loginReturnPath('/a b')).toBe('/');
    expect(loginReturnPath(`/${'a'.repeat(64)}`)).toBe('/');
  });
});
