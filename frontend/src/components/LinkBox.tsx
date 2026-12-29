import { APP_NAME } from '../app/brand';
import { useFormat } from '../hooks/useFormat';
import { useT } from '../i18n';
import { ShareLink } from './ShareLink';

interface LinkBoxProps {
  url: string;
  expiresAt: string;
  sentTo?: string | null;
  label: string;
  onNew: () => void;
}

/** A one-time link that was just created: share, copy or show it, with its validity and where it was sent. */
export function LinkBox({ url, expiresAt, sentTo, label, onNew }: LinkBoxProps) {
  const t = useT();
  const g = t.group;
  const f = useFormat();
  return (
    <div className="notice key-box">
      <p className="m-0" role="status">{sentTo ? g.sentTo(sentTo) : g.linkReady} {g.validUntil(f.date(expiresAt))}</p>
      <ShareLink url={url} label={label} title={g.shareTitle(APP_NAME)} words={t.common.link}>
        <button type="button" className="button" onClick={onNew}>{g.newLink}</button>
      </ShareLink>
    </div>
  );
}
