import { useEffect, useState } from 'react';
import { flushSync } from 'react-dom';

/**
 * Whether the page is being printed. A page that folds things away on screen (the days of the week
 * that are over, today in its own card) uses it to lay itself out for paper instead. The browser
 * takes its picture right after "beforeprint", so the change is rendered at once.
 */
export function usePrinting(): boolean {
  const [printing, setPrinting] = useState(() => window.matchMedia?.('print').matches ?? false);
  useEffect(() => {
    const set = (value: boolean) => flushSync(() => setPrinting(value));
    const before = () => set(true);
    const after = () => set(false);
    const changed = (event: MediaQueryListEvent) => set(event.matches);
    const media = window.matchMedia?.('print');
    window.addEventListener('beforeprint', before);
    window.addEventListener('afterprint', after);
    media?.addEventListener('change', changed);
    return () => {
      window.removeEventListener('beforeprint', before);
      window.removeEventListener('afterprint', after);
      media?.removeEventListener('change', changed);
    };
  }, []);
  return printing;
}
