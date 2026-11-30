import { createContext, useContext } from 'react';
import type { Messages } from './de';
import type { Language } from '../lib/format';
import { activeMessages, currentLanguage } from './language';

export interface I18n {
  lang: Language;
  t: Messages;
}

export const I18nContext = createContext<I18n | null>(null);

// Outside the provider (not in the app): the language loaded at the start
export const useI18n = (): I18n => useContext(I18nContext) ?? { lang: currentLanguage(), t: activeMessages() };
export const useT = (): Messages => useI18n().t;
