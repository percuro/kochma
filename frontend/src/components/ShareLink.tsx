import { useState, type ReactNode } from 'react';

interface ShareLinkProps {
  url: string;
  /** What it is; read out for the field */
  label: string;
  /** What the share sheet of the phone calls it */
  title: string;
  words: { share: string; copy: string; copied: string; code: string; hideCode: string; codeHint: string };
  /** More buttons beside it */
  children?: ReactNode;
}

/** On a phone the share sheet, which can copy as well; with a mouse the clipboard */
const canShare = () => typeof navigator.share === 'function' && window.matchMedia('(pointer: coarse)').matches;

/**
 * A link for somebody else: sent on from the phone, copied at a desk, or as a QR code for whoever stands
 * beside you. The code is drawn in the browser (lib/qr.ts) and only when asked for.
 */
export function ShareLink({ url, label, title, words, children }: ShareLinkProps) {
  const [copied, setCopied] = useState('');
  const [code, setCode] = useState<{ url: string; size: number; path: string } | null>(null);
  const shares = canShare();
  const shown = code?.url === url ? code : null;

  const pass = async () => {
    try {
      if (shares) return await navigator.share({ title, url });
      await navigator.clipboard.writeText(url);
      setCopied(url);
    } catch {
      // Cancelled or not allowed: the field stays selectable
    }
  };
  const draw = async () => {
    if (shown) return setCode(null);
    const { qrCode, qrPath } = await import('../lib/qr');
    const dark = qrCode(url);
    if (dark) setCode({ url, size: dark.length, path: qrPath(dark) });
  };

  return (
    <>
      <input readOnly value={url} onFocus={(event) => event.target.select()} aria-label={label} spellCheck={false} />
      <div className="button-row">
        <button type="button" className="button primary" onClick={() => void pass()}>{shares ? words.share : copied === url ? words.copied : words.copy}</button>
        <button type="button" className="button" aria-expanded={!!shown} onClick={() => void draw()}>{shown ? words.hideCode : words.code}</button>
        {children}
      </div>
      {shown && (
        <figure className="qr">
          {/* Four modules of light around it belong to the code */}
          <svg viewBox={`-4 -4 ${shown.size + 8} ${shown.size + 8}`} role="img" aria-label={words.code} shapeRendering="crispEdges"><path d={shown.path} /></svg>
          <figcaption>{words.codeHint}</figcaption>
        </figure>
      )}
    </>
  );
}
