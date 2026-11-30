import { useEffect, useId, useRef, type ReactNode } from 'react';

/** A modal dialog; on a phone a sheet from the bottom. Escape and the backdrop's close button call ``onClose``. */
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  const closing = useRef(onClose);
  useEffect(() => {
    closing.current = onClose;
  });
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => dialog?.close();
  }, []);
  return (
    <dialog ref={ref} className="dialog sheet" aria-labelledby={id} onCancel={(event) => { event.preventDefault(); closing.current(); }}>
      <h2 id={id}>{title}</h2>
      {children}
    </dialog>
  );
}
