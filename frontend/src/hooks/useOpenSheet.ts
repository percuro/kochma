import { useCallback, useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

const LEFT = 'open-sheet';

/**
 * Which sheet of a page is open. It stands in the address (`?open=name`), so that another page can lead
 * to it and a reload keeps it. The name is null when none is open, and `show(null)` closes it.
 */
export function useOpenSheet(): [string | null, (name: string | null) => void] {
  const navigate = useNavigate();
  const { pathname, search, state } = useLocation();
  const show = useCallback(
    (name: string | null) => {
      const params = new URLSearchParams(search);
      if (name) params.set('open', name);
      else params.delete('open');
      // The same place, not a new one: "back" leaves the page, and what the page before handed over stays
      void navigate({ pathname, search: params.toString() }, { replace: true, state });
    },
    [navigate, pathname, search, state],
  );
  return [new URLSearchParams(search).get('open'), show];
}

/**
 * For a page whose sheets send the browser to another site: that site only knows the way back to the page.
 * With `returned` the sheet it left from opens again.
 */
export function useSheetAfterReturn(open: string | null, show: (name: string | null) => void, returned: boolean): void {
  // Read once, before the effect below writes down that nothing is open yet
  const [left] = useState(() => {
    try {
      return returned ? sessionStorage.getItem(LEFT) : null;
    } catch {
      return null;
    }
  });
  useEffect(() => {
    if (left) show(left);
    // Only on arrival, not again when the person closes it
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    try {
      if (open) sessionStorage.setItem(LEFT, open);
      else sessionStorage.removeItem(LEFT);
    } catch {
      // Not allowed: the page then opens without the sheet
    }
  }, [open]);
}
