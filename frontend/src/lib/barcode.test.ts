import { describe, expect, it } from 'vitest';
import { checkDigitValid, normalizeCode, upcEToA } from './barcode';

describe('barcodes', () => {
  it('checks the GS1 check digit', () => {
    expect(checkDigitValid('4006381333931')).toBe(true);
    expect(checkDigitValid('4006381333932')).toBe(false);
    expect(checkDigitValid('96385074')).toBe(true);
    expect(checkDigitValid('036000291452')).toBe(true);
    expect(checkDigitValid('123')).toBe(false);
  });

  it('writes UPC-E out as UPC-A', () => {
    expect(upcEToA('01234565')).toBe('012345000065');
    expect(upcEToA('04252614')).toBe('042100005264');
    expect(upcEToA('21234565')).toBeNull();
  });

  it('keeps codes the way the server and Open Food Facts do', () => {
    expect(normalizeCode('4006381333931')).toBe('4006381333931');
    expect(normalizeCode(' 4006 3813 3393 1 ')).toBe('4006381333931');
    expect(normalizeCode('036000291452')).toBe('0036000291452');
    expect(normalizeCode('96385074')).toBe('96385074');
    expect(normalizeCode('01234565', 'upc_e')).toBe('0012345000065');
    expect(normalizeCode('4006381333932')).toBeNull();
    expect(normalizeCode('abc')).toBeNull();
  });
});
