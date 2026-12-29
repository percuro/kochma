import { useState, type ReactNode } from 'react';

interface CopyFieldProps {
  value: string;
  /** What it is; read out for the field */
  label: string;
  /** The words of the button, before and after */
  copy: string;
  copied: string;
  /** More than one line */
  rows?: number;
  /** More buttons beside it */
  children?: ReactNode;
}

/** A link or a key to take elsewhere: the whole of it is selected with a tap, the button copies it. */
export function CopyField({ value, label, copy, copied, rows, children }: CopyFieldProps) {
  const [done, setDone] = useState(false);
  const take = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setDone(true);
    } catch {
      // Not allowed: the field stays selectable
    }
  };
  const field = { readOnly: true, value, 'aria-label': label, spellCheck: false };
  return (
    <>
      {rows ? <textarea rows={rows} {...field} onFocus={(e) => e.target.select()} /> : <input {...field} onFocus={(e) => e.target.select()} />}
      <div className="button-row">
        <button type="button" className="button primary" onClick={() => void take()}>{done ? copied : copy}</button>
        {children}
      </div>
    </>
  );
}
