import { useState } from 'react';
import { APP_NAME } from '../app/brand';
import { useFormat } from '../hooks/useFormat';
import { useT } from '../i18n';

interface LinkBoxProps {
  url: string;
  expiresAt: string;
  sentTo?: string | null;
  label: string;
  onNew: () => void;
}

/** A one-time link that was just created: share or copy it, with its validity and where it was sent. */
export function LinkBox({ url, expiresAt, sentTo, label, onNew }: LinkBoxProps) {
  const g = useT().group;
  const f = useFormat();
  const [copied, setCopied] = useState(false);
  const share = async () => {
    try {
      if (navigator.share) {
        await navigator.share({ title: g.shareTitle(APP_NAME), url });
        return;
      }
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      // Sharing cancelled or not allowed; the field stays selectable
    }
  };
  return (
    <div className="notice key-box">
      <p className="m-0" role="status">{sentTo ? g.sentTo(sentTo) : g.linkReady} {g.validUntil(f.date(expiresAt))}</p>
      <input readOnly value={url} onFocus={(e) => e.target.select()} aria-label={label} spellCheck={false} />
      <div className="button-row">
        <button type="button" className="button primary" onClick={() => void share()}>{copied ? g.copied : g.share}</button>
        <button type="button" className="button" onClick={onNew}>{g.newLink}</button>
      </div>
    </div>
  );
}
