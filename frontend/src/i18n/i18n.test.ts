/// <reference types="node" />
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { de } from './de';
import { en } from './en';

const BACKEND = join(import.meta.dirname, '..', '..', '..', 'backend', 'app');

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path);
    return name.endsWith('.py') ? [path] : [];
  });
}

/** Keys at every level, so a missing nested text is reported even where types are loose (Record<string, …>). */
function keys(value: unknown, prefix = ''): string[] {
  if (typeof value !== 'object' || value === null) return [prefix];
  return Object.entries(value).flatMap(([key, child]) => keys(child, prefix ? `${prefix}.${key}` : key));
}

describe('translations', () => {
  it('English has exactly the German keys', () => {
    expect(keys(en).sort()).toEqual(keys(de).sort());
  });

  it('covers every error code of the login through a provider', () => {
    // Callback errors travel in the URL fragment (/login#error=<code>), so they need a text too
    const codes = new Set<string>();
    for (const file of files(BACKEND).filter((path) => /oidc|account|auth|setup|invitation/.test(path))) {
      const source = readFileSync(file, 'utf8');
      for (const match of source.matchAll(/AppError\(\s*(?:status\.\w+|\d+),\s*"([a-z_]+)"/g)) codes.add(match[1]);
      for (const match of source.matchAll(/(?:OidcFlowError|OidcError)\(\s*"([a-z_]+)"/g)) codes.add(match[1]);
    }
    expect(codes.size).toBeGreaterThan(20);
    for (const messages of [de, en]) {
      expect([...codes].filter((code) => !messages.errors[code])).toEqual([]);
    }
  });

  it('names every event of the security log, every limiter and every way an account was made', () => {
    const events = new Set<string>();
    const limiters = new Set<string>();
    const ways = new Set<string>();
    for (const file of files(BACKEND)) {
      const source = readFileSync(file, 'utf8');
      for (const match of source.matchAll(/"((?:auth|account|admin|setup)\.[a-z_]+)"/g)) events.add(match[1]);
      for (const match of source.matchAll(/LoginRateLimiter\(\s*"([a-z_]+)"/g)) limiters.add(match[1]);
      for (const match of source.matchAll(/via="([a-z_]+)"/g)) ways.add(match[1]);
    }
    expect(events.size).toBeGreaterThan(20);
    // Not shown: anti-spam limits that never concern a login
    for (const quiet of ['push_test', 'account_mail', 'barcode_lookup', 'catalog_images', 'test']) limiters.delete(quiet);
    for (const messages of [de, en]) {
      expect([...events].filter((event) => !messages.security.events[event])).toEqual([]);
      expect([...limiters].filter((name) => !messages.security.limiters[name])).toEqual([]);
      expect([...ways].filter((way) => !messages.security.via[way])).toEqual([]);
    }
  });

  it('has no text left for an error code or an event the server no longer knows', () => {
    const known = new Set<string>();
    for (const file of files(BACKEND)) {
      for (const match of readFileSync(file, 'utf8').matchAll(/"([a-z][a-z0-9_.]+)"/g)) known.add(match[1]);
    }
    expect(Object.keys(de.errors).filter((code) => !known.has(code))).toEqual([]);
    expect(Object.keys(de.security.events).filter((event) => !known.has(event))).toEqual([]);
  });
});
