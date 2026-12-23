import { useId, useLayoutEffect, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useSheet } from '../hooks/useSheet';
import { useT } from '../i18n';
import { useFeedback } from './feedback-context';
import { PlusIcon } from './Icons';

interface SheetProps {
  /** What it is about: small above a title, else the heading itself */
  name: string;
  /** What it says, large: "Who is away?" */
  title?: string;
  text?: ReactNode;
  /** A form: the first field has the focus */
  fields?: boolean;
  /** For a sheet that goes on to other content: which it is, so that the focus starts there */
  step?: string;
  onClose: () => void;
  children?: ReactNode;
}

/**
 * The details behind a row or a tile: a sheet from the bottom that a finger pulls down again by its head; in a
 * wide window it stands in the middle. Escape, the cross and a tap beside it close it as well. It is placed at the
 * end of the page, so that a sheet opened from inside a form has forms of its own.
 */
export function Sheet({ name, title, text, fields, step, onClose, children }: SheetProps) {
  const t = useT();
  const id = useId();
  const { dialog, panel, head, heading, close } = useSheet(onClose, { fields, step });
  const { setHost } = useFeedback();

  // Messages belong on top of the sheet: everything outside it is out of reach now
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
            <h2 id={id} ref={heading} tabIndex={-1}>{name}</h2>
            <button type="button" className="icon-button close" aria-label={t.common.close} onClick={close}><PlusIcon /></button>
          </div>
          {title && <p className="big">{title}</p>}
          {text && <p className="text">{text}</p>}
        </div>
        <div className="sheet-body">{children}</div>
      </div>
    </dialog>,
    document.body,
  );
}
