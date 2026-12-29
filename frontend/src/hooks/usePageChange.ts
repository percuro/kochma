import { useEffect, useRef } from 'react';
import { useLocation, useNavigationType } from 'react-router-dom';

/** The live region of the frame that says the name of a new page */
export const ANNOUNCER_ID = 'page-announcer';

function announce(text: string) {
  const region = document.getElementById(ANNOUNCER_ID);
  if (region) region.textContent = text;
}

/** The name of a page: its heading, or the shorter one in `data-title` (a page headed by a date or a sentence) */
function pageName(main: HTMLElement | null): string | undefined {
  const heading = main?.querySelector('h1');
  return (heading?.dataset.title ?? heading?.textContent)?.trim();
}

/**
 * A change of page in an app of one document, for everybody a browser would tell about a loaded one: the
 * focus goes to the start of the content, a new page starts at its top, its heading is announced and
 * becomes the title of the window. A field that asked for the focus itself (`autoFocus`) keeps it.
 * The frame has `<main id="content" tabIndex={-1}>` and an empty live region with `ANNOUNCER_ID`.
 */
export function usePageChange(appName: string) {
  const { pathname } = useLocation();
  const navigationType = useNavigationType();
  const firstPath = useRef(true);
  const announcePending = useRef(false);

  useEffect(() => {
    if (firstPath.current) {
      firstPath.current = false;
      return;
    }
    if (navigationType === 'REPLACE') return;
    const main = document.getElementById('content');
    const active = document.activeElement;
    if (!(active?.matches('input, select, textarea') && main?.contains(active))) main?.focus({ preventScroll: true });
    // Going back keeps the place
    if (navigationType === 'PUSH') window.scrollTo(0, 0);
    // A page that still loads its data gets its heading later; the observer below announces it then
    const name = pageName(main);
    announcePending.current = !name;
    announce(name ?? '');
  }, [pathname, navigationType]);

  useEffect(() => {
    const main = document.getElementById('content');
    if (!main) return;
    const update = () => {
      const name = pageName(main);
      const title = name ? `${name} · ${appName}` : appName;
      if (document.title !== title) document.title = title;
      if (name && announcePending.current) {
        announcePending.current = false;
        announce(name);
      }
    };
    update();
    const observer = new MutationObserver(update);
    observer.observe(main, { childList: true, subtree: true, characterData: true });
    return () => {
      observer.disconnect();
      document.title = appName;
    };
  }, [appName]);
}
