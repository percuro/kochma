/*
 * One thing has one name in all apps, in German and in English: the dictionary is in the README of the
 * design language ("Wörterbuch"). This file is identical in every app and reads all of its texts.
 */
import { describe, expect, it } from 'vitest';
import lock from '../../design-language.lock?raw';

interface Rule {
  not: RegExp;
  say: string;
  /** Right all the same in a text like this */
  unless?: RegExp;
  /** Apps in which the word means something else */
  except?: string[];
}

const RULES: Record<'de' | 'en', Rule[]> = {
  de: [
    { not: /\b[Kk]onto(s|en)?\b/, say: 'Zugang', unless: /Anbieter/, except: ['leistma', 'teilma'] },
    // … but people look for it with that word (the words of a search)
    { not: /Benachrichtigung/, say: 'Mitteilung', unless: /Benachrichtigungen Erinnerung/ },
    { not: /\bLogin\b|\b(ein|aus)(ge)?logg/i, say: 'Anmeldung, anmelden, abmelden' },
    { not: /API-(Schlüssel|Key)|\bAPI-Token/, say: 'Schlüssel für andere Apps', except: ['rennma'] },
    { not: /Fahrgemeinschaft/, say: 'Gruppe' },
    { not: /\b(User|Benutzer|Nutzer|Anwender)(n|s|in|innen)?\b/, say: 'Person' },
    { not: /Smartphone|Mobiltelefon/, say: 'Handy' },
    { not: /Startbildschirm|Home-?screen/i, say: 'Home-Bildschirm' },
    { not: /Administrator/, say: 'Admin' },
    { not: /Audit-?Log/i, say: 'Protokoll' },
  ],
  en: [
    { not: /\bsign(ed|ing|s)?[ -](in|out)\b/i, say: 'log in, log out' },
    { not: /\bpush (message|notification)/i, say: 'notification' },
    { not: /\bAPI (key|token)/i, say: 'key for other apps', except: ['rennma'] },
    { not: /\busers?\b/i, say: 'person, people' },
    { not: /\bemail/i, say: 'e-mail' },
    { not: /administrator/i, say: 'admin' },
    { not: /audit log/i, say: 'log' },
  ],
};

const app = /^app=(.+)$/m.exec(lock)![1];

/** What a text shows: of a function the quoted parts, without what is put in */
function shown(value: string | ((...args: never[]) => unknown)): string {
  if (typeof value === 'string') return value;
  const parts = String(value).match(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`/g) ?? [];
  return parts.map((part) => part.replace(/\$\{[^}]*\}/g, '…')).join(' ');
}

const texts: { language: 'de' | 'en'; path: string; text: string }[] = [];
const seen = new Set<unknown>();
function collect(value: unknown, path: string[]) {
  if (typeof value === 'string' || typeof value === 'function') {
    const language = path.find((part) => part === 'de' || part === 'en') as 'de' | 'en' | undefined;
    if (language) texts.push({ language, path: path.join('.'), text: shown(value as string) });
  } else if (value && typeof value === 'object' && !seen.has(value)) {
    seen.add(value);
    for (const [key, inside] of Object.entries(value)) collect(inside, [...path, key]);
  }
}
// Without the context: it holds the texts of one language as its default, under no name of a language
for (const [file, module] of Object.entries(import.meta.glob(['./*.ts', '!./*.test.ts', '!./context.ts'], { eager: true }))) {
  // A dynamic part of a module name would say nothing: the exports are called de, en, or hold both
  for (const [name, value] of Object.entries(module as Record<string, unknown>)) {
    collect(value, name === 'default' ? [file.replace(/^\.\/|\.ts$/g, '')] : [name]);
  }
}

describe('The words of the app', () => {
  it('finds the texts of both languages', () => {
    for (const language of ['de', 'en']) expect(texts.filter((text) => text.language === language).length).toBeGreaterThan(100);
  });

  it.each(['de', 'en'] as const)('calls things what they are called in every app (%s)', (language) => {
    const wrong = RULES[language]
      .filter((rule) => !rule.except?.includes(app))
      .flatMap((rule) => texts
        .filter((text) => text.language === language && rule.not.test(text.text) && !rule.unless?.test(text.text))
        .map((text) => `${text.path}: “${text.text}” → ${rule.say}`));
    expect(wrong).toEqual([]);
  });
});
