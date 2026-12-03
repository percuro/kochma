import { useEffect, useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/** Fields a phone answers with a picker over the whole sheet as soon as they have the focus. */
const PICKER = 'input[type=date], input[type=time], input[type=datetime-local], input[type=month], input[type=week], select';

/**
 * A modal dialog; on a phone a sheet from the bottom. Escape and the backdrop's close button call ``onClose``.
 * It is placed at the end of the page, so that a sheet opened from inside a form has forms of its own.
 * ``showModal`` focuses the first field; when that is a date or a choice, the title takes the focus instead,
 * or the iPhone opens its picker before the sheet can be seen.
 */
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const id = useId();
  const closing = useRef(onClose);
  useEffect(() => {
    closing.current = onClose;
  });
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) {
      dialog.showModal();
      if (document.activeElement?.matches(PICKER)) heading.current?.focus();
    }
    return () => dialog?.close();
  }, []);
  return createPortal(
    <dialog ref={ref} className="dialog sheet" aria-labelledby={id} onCancel={(event) => { event.preventDefault(); closing.current(); }}>
      <h2 id={id} ref={heading} tabIndex={-1}>{title}</h2>
      {children}
    </dialog>,
    document.body,
  );
}
