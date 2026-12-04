import { describe, expect, it } from 'vitest';
import { mediaFor } from './appearance';

describe('mediaFor', () => {
  it('keeps the system choice', () => {
    expect(mediaFor('(prefers-color-scheme: dark)', 'auto')).toBe('(prefers-color-scheme: dark)');
  });
  it('makes the dark rules always or never apply', () => {
    expect(mediaFor('(prefers-color-scheme: dark)', 'dark')).toBe('(min-width: 0px)');
    expect(mediaFor('(prefers-color-scheme: dark)', 'light')).toBe('(max-width: -1px)');
    expect(mediaFor('(prefers-color-scheme: light)', 'light')).toBe('(min-width: 0px)');
  });
  it('keeps the rest of a combined query', () => {
    expect(mediaFor('(prefers-color-scheme: dark) and (min-width: 52.5rem)', 'light')).toBe('(max-width: -1px) and (min-width: 52.5rem)');
  });
});
