import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRightIcon } from '../components/Icons';
import { Logout } from '../components/Logout';
import { useGroup, useGroupId } from '../hooks/useGroupData';
import { useDemo } from '../hooks/useMeta';
import { useSession } from '../hooks/useSession';
import { useT } from '../i18n';

/**
 * Everything of a household that is not one of its four places, one tap each: who eats with it,
 * what it has set up, its members and data, and the person's own account. Until 0.9 these were
 * behind the profile and in the corners of the other pages.
 */
export function MorePage() {
  const t = useT();
  const m = t.more;
  const gid = useGroupId();
  const group = useGroup();
  const me = useSession();
  const others = me.groups.filter((item) => item.id !== gid);
  // A demo takes no photos, and another app's export would be shared with every visitor
  const demo = useDemo();
  return (
    <>
      <h1>{m.title}</h1>
      <h2>{group.data?.name ?? m.household}</h2>
      <ul className="list card more-list" aria-label={group.data?.name ?? m.household}>
        <Entry to="../household/eaters" title={t.group.eatersLink} meta={m.eaters} />
        <Entry to="../plan/meals" title={m.mealsTitle} meta={m.meals} />
        <Entry to="../household/kitchen" title={t.group.kitchenLink} meta={m.kitchen} />
        <Entry to="../shopping/aisles" title={m.aislesTitle} meta={m.aisles} />
        <Entry to="../shopping/staples" title={m.staplesTitle} meta={m.staples} />
        <Entry to="../pantry/places" title={m.placesTitle} meta={m.places} />
        <Entry to="../pantry/inventory" title={m.inventoryTitle} meta={m.inventory} />
        {!demo && <Entry to="../recipes/import" title={m.importTitle} meta={m.import} />}
        <Entry to="../household" title={m.householdTitle} meta={m.householdMeta} />
      </ul>
      <h2>{m.account}</h2>
      <ul className="list card more-list" aria-label={m.account}>
        {others.map((item) => <Entry key={item.id} to={`/g/${item.id}`} title={m.switchTo(item.name)} />)}
        <Entry to="/profile" title={m.profileTitle} meta={m.profile(me.display_name)} />
        {me.role === 'admin' && <Entry to="/admin" title={t.nav.admin} />}
      </ul>
      <Logout />
    </>
  );
}

function Entry({ to, title, meta }: { to: string; title: string; meta?: ReactNode }) {
  return (
    <li>
      <Link className="row" to={to} relative="path">
        <span className="main">
          <span className="title">{title}</span>
          {meta && <span className="meta">{meta}</span>}
        </span>
        <ChevronRightIcon />
      </Link>
    </li>
  );
}
