import { afterEach, describe, expect, it, vi } from 'vitest';
import { createFormat } from './format';

describe('createFormat', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('formats calendar days per language, without the device time zone', () => {
    expect(createFormat('de').date('2026-12-01')).toBe('01.12.2026');
    expect(createFormat('en').date('2026-12-01T23:30:00')).toBe('01/12/2026');
    expect(createFormat('de').date(null)).toBe('–');
  });

  it('shows a moment from the server (UTC) in the device time zone', () => {
    vi.stubEnv('TZ', 'Europe/Vienna');
    expect(createFormat('de').moment('2026-12-01T07:00:00')).toBe('01.12.2026, 08:00');
    expect(createFormat('de').moment('2026-12-01T07:00:00Z')).toBe('01.12.2026, 08:00');
  });
});
