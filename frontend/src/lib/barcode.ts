/**
 * Barcodes as the server keeps them (app/services/barcode_service.py): digits with a valid GS1
 * check digit; UPC-A and UPC-E written out as EAN-13, the way Open Food Facts keeps them.
 */

/** The formats on food packs; QR codes and the like are not looked for. */
export const FOOD_FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e'] as const;

export function checkDigitValid(code: string): boolean {
  if (!/^\d+$/.test(code) || code.length < 8) return false;
  const digits = [...code].map(Number);
  const check = digits.pop()!;
  const total = digits.reverse().reduce((sum, digit, index) => sum + digit * (index % 2 === 0 ? 3 : 1), 0);
  return (10 - (total % 10)) % 10 === check;
}

/** UPC-E (8 digits: number system, six digits, check digit) written out as UPC-A. */
export function upcEToA(code: string): string | null {
  if (!/^[01]\d{7}$/.test(code)) return null;
  const system = code[0];
  const d = code.slice(1, 7);
  const check = code[7];
  const last = d[5];
  let middle: string;
  if ('012'.includes(last)) middle = `${d[0]}${d[1]}${last}0000${d[2]}${d[3]}${d[4]}`;
  else if (last === '3') middle = `${d[0]}${d[1]}${d[2]}00000${d[3]}${d[4]}`;
  else if (last === '4') middle = `${d[0]}${d[1]}${d[2]}${d[3]}00000${d[4]}`;
  else middle = `${d[0]}${d[1]}${d[2]}${d[3]}${d[4]}0000${last}`;
  return `${system}${middle}${check}`;
}

/**
 * The code to look up, or null when it cannot be one. ``format``: what the camera read it as;
 * typed digits of length 8 are taken as EAN-8 when they can be.
 */
export function normalizeCode(raw: string, format?: string): string | null {
  const code = raw.replace(/\s+/g, '');
  if (!/^\d+$/.test(code)) return null;
  if (format === 'upc_e' && code.length === 8) {
    const upc = upcEToA(code);
    return upc && checkDigitValid(upc) ? `0${upc}` : null;
  }
  if (code.length === 12 && checkDigitValid(code)) return `0${code}`;
  if ([8, 13, 14].includes(code.length) && checkDigitValid(code)) return code;
  if (code.length === 8) {
    const upc = upcEToA(code);
    if (upc && checkDigitValid(upc)) return `0${upc}`;
  }
  return null;
}
