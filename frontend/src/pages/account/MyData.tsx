import { useMeta } from '../../hooks/useMeta';
import { useSession } from '../../hooks/useSession';
import { useT } from '../../i18n';
import { apiUrl } from '../../lib/api';

/** Everything about the person as a file; and when an unused account ends by itself. */
export function MyData() {
  const a = useT().account;
  const meta = useMeta().data;
  const me = useSession();
  const months = meta?.inactive_delete_months;
  return (
    <>
      <a className="button wide" href={apiUrl('/v1/account/export.json')} download>{a.download}</a>
      {/* Instance admins are never deleted for being unused */}
      {months && me.role !== 'admin' && (
        <p className="hint">
          {a.inactiveRule(months)} {!meta.mail ? a.inactiveNoMail : me.email ? a.inactiveWarnMail : a.inactiveAddMail}
        </p>
      )}
    </>
  );
}
