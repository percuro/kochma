import { afterEach, describe, expect, it, vi } from 'vitest';
import { createFormat } from './format';

describe('createFormat', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('formats calendar days per language, without the device time zone', () => {
    expect(createFormat('de').date('2026-12-01')).toBe('01.12.2026');
    expect(createFormat('en').date('2026-12-01T23:30:00')).toBe('01/12/2026');
    expect(createFormat('de').date(null)).toBe('–');
  });

  it('shortens a date: the day for the next months, month and year further off', () => {
    expect(createFormat('de').shortDate('2026-12-25', 20)).toBe('25. Dez.');
    expect(createFormat('en').shortDate('2026-12-25', 20)).toBe('25 Dec');
    expect(createFormat('de').shortDate('2027-05-04', 150)).toBe('Mai 2027');
    expect(createFormat('en').shortDate('2027-05-04', 150)).toBe('May 2027');
  });

  it('shows a moment from the server (UTC) in the device time zone', () => {
    vi.stubEnv('TZ', 'Europe/Vienna');
    expect(createFormat('de').moment('2026-12-01T07:00:00')).toBe('01.12.2026, 08:00');
    expect(createFormat('de').moment('2026-12-01T07:00:00Z')).toBe('01.12.2026, 08:00');
  });
});
