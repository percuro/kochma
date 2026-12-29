import { useState, type ReactNode } from 'react';

interface MoreFieldsProps {
  /** “More” */
  title: string;
  /** What holds as long as nobody opens it, in one line: “Today, once, whoever has time” */
  holds: string;
  /** Something in it differs from what is usual: then it is seen at once */
  open?: boolean;
  children: ReactNode;
}

/**
 * The second stage of a form: what is rarely needed, closed, with a line on what holds there. It opens by
 * itself when a field inside keeps the form from being sent.
 */
export function MoreFields({ title, holds, open = false, children }: MoreFieldsProps) {
  const [shown, setShown] = useState(open);
  const [differs, setDiffers] = useState(open);
  if (open !== differs) {
    // It became so after the page opened, for example because fresh data came in
    setDiffers(open);
    if (open) setShown(true);
  }
  return (
    <details
      className="more-fields"
      open={shown}
      onToggle={(event) => setShown(event.currentTarget.open)}
      onInvalidCapture={(event) => {
        // At once: the browser only takes somebody to a field that can be seen
        event.currentTarget.open = true;
      }}
    >
      <summary>
        <span className="main">
          <span className="title">{title}</span>
          {!shown && <span className="meta">{holds}</span>}
        </span>
      </summary>
      <div className="form">{children}</div>
    </details>
  );
}
