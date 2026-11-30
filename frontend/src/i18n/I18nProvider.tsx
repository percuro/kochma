import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Language } from '../lib/format';
import { I18nContext } from './context';
import { loadMessages, loadedLanguage, loadedMessages, setActiveLanguage } from './language';

export function I18nProvider({ language, children }: { language: Language; children: ReactNode }) {
  // Another language than the one loaded at the start: shown as soon as its texts are there
  const [, setLoaded] = useState(0);
  const ready = loadedMessages(language) !== undefined;
  useEffect(() => {
    if (ready) return;
    let current = true;
    loadMessages(language).then(
      () => current && setLoaded((count) => count + 1),
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [language, ready]);
  const shown = ready ? language : loadedLanguage();
  const value = useMemo(() => ({ lang: shown, t: loadedMessages(shown)! }), [shown]);
  // Idempotent: keeps error texts produced outside React in the language being rendered
  setActiveLanguage(shown);
  useEffect(() => {
    document.documentElement.lang = shown;
  }, [shown]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}
