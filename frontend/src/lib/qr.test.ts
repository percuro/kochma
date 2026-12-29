/** The codes of this encoder were read back by an independent reader (jsQR) in all sizes; the two here are held on to. */
import { describe, expect, it } from 'vitest';
import { qrCode, qrPath } from './qr';

async function digest(text: string) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(qrPath(qrCode(text)!)));
  return [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, '0')).join('').slice(0, 16);
}

describe('QR code', () => {
  it('stays as it was read', async () => {
    expect(await digest('https://vorzimma.example.org/invite#token=abc')).toBe('489d1d38056e9726');
    expect(await digest('https://teilma.example.org/invite#token=0123456789abcdefghijklmnopqrstuvwxyzABCDEFG&more=0123456789abcdefghijklmnopqrstuvwxyz0123456789abcdefghijklmnopqrstuvwxyz')).toBe('2a3ed30a4a615052');
  });

  it('grows with the text and gives up where it would be too long', () => {
    expect(qrCode('a')).toHaveLength(21);
    expect(qrCode('a'.repeat(666))).toHaveLength(97);
    expect(qrCode('a'.repeat(667))).toBeNull();
  });
});
