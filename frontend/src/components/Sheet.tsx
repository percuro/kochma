import { useId, useLayoutEffect, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useSheet } from '../hooks/useSheet';
import { useT } from '../i18n';
import { useFeedback } from './feedback-context';
import { PlusIcon } from './Icons';

/**
 * A sheet from the bottom that a finger pulls down again by its head; in a wide window it stands in the
 * middle. Escape, the cross and a tap beside it close it as well. It is placed at the end of the page, so
 * that a sheet opened from inside a form has forms of its own.
 * The heading takes the focus: a field would open the keyboard, a date or a choice its picker, over a sheet
 * nobody has seen yet. A sheet that starts with typing marks its field with ``data-first``.
 */
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const t = useT();
  const id = useId();
  const { dialog, panel, head, heading, close } = useSheet(onClose);
  const { setHost } = useFeedback();

  const { ref } = dialog;
  useLayoutEffect(() => {
    setHost(ref.current);
    return () => setHost(null);
  }, [ref, setHost]);

  return createPortal(
    <dialog {...dialog} className="sheet" aria-labelledby={id}>
      <div className="panel" ref={panel}>
        <div className="grab" {...head}>
          <div className="sheet-head">
            <h2 id={id} ref={heading} tabIndex={-1}>{title}</h2>
            <button type="button" className="icon-button close" aria-label={t.common.close} onClick={close}><PlusIcon /></button>
          </div>
        </div>
        <div className="sheet-body">{children}</div>
      </div>
    </dialog>,
    document.body,
  );
}
