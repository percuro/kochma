import type { Messages } from './de';
import type { Language } from '../lib/format';

// Each language is a chunk of its own: an app start loads only the one it shows
const LOADERS: Record<Language, () => Promise<Messages>> = {
  de: () => import('./de').then((module) => module.de),
  en: () => import('./en').then((module) => module.en),
};
const loaded: Partial<Record<Language, Messages>> = {};

/** The texts of a language, loaded once. */
export async function loadMessages(language: Language): Promise<Messages> {
  const messages = loaded[language] ?? (await LOADERS[language]());
  loaded[language] = messages;
  return messages;
}

/** The texts of a language if they are loaded already. */
export const loadedMessages = (language: Language): Messages | undefined => loaded[language];

/** A language whose texts are there (the one the app started with). */
export function loadedLanguage(): Language {
  return (Object.keys(loaded) as Language[])[0] ?? browserLanguage();
}

/** First supported browser language; English for everything that is not German. */
export function browserLanguage(): Language {
  const preferred = typeof navigator !== 'undefined' ? navigator.languages ?? [navigator.language] : [];
  for (const tag of preferred) {
    const base = tag?.slice(0, 2).toLowerCase();
    if (base === 'de' || base === 'en') return base;
  }
  return 'en';
}

export function resolveLanguage(setting: string | null | undefined): Language {
  return setting === 'de' || setting === 'en' ? setting : browserLanguage();
}

// The language of the rendered interface, for code outside React (error texts in api.ts)
let activeLanguage: Language = browserLanguage();
export const currentLanguage = () => activeLanguage;
export const activeMessages = (): Messages => loaded[activeLanguage] ?? loaded[loadedLanguage()]!;
export function setActiveLanguage(language: Language) {
  activeLanguage = language;
}
