import { useCallback, useEffect, useLayoutEffect, useRef, type MouseEvent, type PointerEvent, type SyntheticEvent } from 'react';
import { calm } from '../lib/touch';

/** Fields a phone answers with a picker over the whole sheet as soon as they have the focus. */
const PICKER = 'input[type=date], input[type=time], input[type=datetime-local], input[type=month], input[type=week], select';

/**
 * A modal <dialog class="sheet"> whose panel a finger pulls down again by its head (styles/glass.css).
 * Escape and a tap beside it close it as well. The focus goes to the field marked `data-first`, else to
 * the first field when `fields` is set and a phone would not cover the sheet with a picker, else to the
 * heading; so again when `step` changes, for a sheet that goes on to other content. Put `dialog`, `panel`,
 * `head` and `heading` on the elements of the same name.
 */
export function useSheet(onClose: () => void, { fields = false, step }: { fields?: boolean; step?: string } = {}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const drag = useRef<{ y: number; at: number; way: number } | null>(null);
  const leaving = useRef(false);
  const closing = useRef(onClose);
  useEffect(() => {
    closing.current = onClose;
  });

  // Before the first paint, still within the tap: a phone only opens its keyboard for a field then
  useLayoutEffect(() => {
    const element = dialog.current!;
    if (!element.open) element.showModal();
    return () => element.close();
  }, []);

  useLayoutEffect(() => {
    const element = dialog.current!;
    const first = element.querySelector<HTMLElement>('[data-first]') ?? (fields ? element.querySelector<HTMLElement>('.sheet-body :is(input:not([type=checkbox], [type=radio], [type=file], [type=hidden]), select, textarea)') : null);
    (first && !first.matches(PICKER) ? first : heading.current)?.focus({ preventScroll: true });
    element.querySelector('.sheet-body')?.scrollTo(0, 0);
  }, [fields, step]);

  // Text that scrolls and holds nothing to focus takes the focus itself, or no key would scroll it: Safari leaves that to the page
  useEffect(() => {
    const body = dialog.current!.querySelector<HTMLElement>('.sheet-body');
    if (!body) return;
    const check = () => {
      const alone = body.scrollHeight > body.clientHeight && !body.querySelector('a[href], :enabled, summary, [tabindex="0"]');
      if (alone) body.tabIndex = 0;
      else body.removeAttribute('tabindex');
    };
    const size = new ResizeObserver(check);
    const content = new MutationObserver(check);
    size.observe(body);
    content.observe(body, { childList: true, subtree: true });
    return () => {
      size.disconnect();
      content.disconnect();
    };
  }, []);

  const close = useCallback(() => {
    if (leaving.current) return;
    if (calm() || !panel.current) return closing.current();
    leaving.current = true;
    dialog.current?.classList.add('leaving');
    const from = panel.current.style.transform || 'none';
    panel.current
      .animate([{ transform: from }, { transform: 'translateY(105vh)' }], { duration: 260, easing: 'cubic-bezier(.4,0,1,1)', fill: 'forwards' })
      .finished.catch(() => undefined)
      .then(() => closing.current());
  }, []);

  const release = (event: PointerEvent<HTMLElement>) => {
    const held = drag.current;
    if (!held || !panel.current) return;
    drag.current = null;
    const speed = held.way / Math.max(1, event.timeStamp - held.at);
    if (event.type === 'pointerup' && (held.way > 120 || (held.way > 24 && speed > 0.5))) return close();
    panel.current.classList.remove('held');
    panel.current.style.transform = '';
  };

  return {
    close,
    heading,
    panel,
    dialog: {
      ref: dialog,
      // Only the sheet's own Escape: a field in it may cancel something too
      onCancel: (event: SyntheticEvent<HTMLDialogElement>) => {
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        close();
      },
      onClick: (event: MouseEvent<HTMLDialogElement>) => {
        if (event.target === event.currentTarget) close();
      },
    },
    head: {
      onPointerDown: (event: PointerEvent<HTMLElement>) => {
        if ((event.target as Element).closest('button, a, input') || (event.pointerType === 'mouse' && event.button !== 0)) return;
        drag.current = { y: event.clientY, at: event.timeStamp, way: 0 };
        event.currentTarget.setPointerCapture(event.pointerId);
        panel.current?.classList.add('held');
      },
      onPointerMove: (event: PointerEvent<HTMLElement>) => {
        if (!drag.current || !panel.current) return;
        const way = event.clientY - drag.current.y;
        drag.current.way = way;
        // Upwards there is nothing: it only gives a little
        panel.current.style.transform = `translateY(${way < 0 ? way * 0.15 : way}px)`;
      },
      onPointerUp: release,
      onPointerCancel: release,
    },
  };
}
