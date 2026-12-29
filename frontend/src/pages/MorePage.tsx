import {
  BasketIcon, BookIcon, CalendarIcon, ChecklistIcon, HomeIcon, LinkIcon, LogoutIcon, PantryIcon, RepeatIcon, ScaleIcon, SlidersIcon, UserIcon, UsersIcon,
} from '../components/Icons';
import { SettingGroup, SettingRow } from '../components/SettingRow';
import { useGroupId, useParts } from '../hooks/useGroupData';
import { useLogout } from '../hooks/useLogout';
import { useDemo } from '../hooks/useMeta';
import { useSession } from '../hooks/useSession';
import { useT } from '../i18n';

/**
 * Everything of a household that is not one of its four places, one tap each: who eats with it,
 * what it has set up, its members and data, and the person's own account.
 */
export function MorePage() {
  const t = useT();
  const m = t.more;
  const gid = useGroupId();
  const parts = useParts();
  const me = useSession();
  const logout = useLogout();
  const household = me.groups.find((item) => item.id === gid);
  const others = me.groups.filter((item) => item.id !== gid);
  // A demo takes no photos, and another app's export would be shared with every visitor
  const demo = useDemo();
  const place = (path: string) => `/g/${gid}/${path}`;
  return (
    <>
      <h1>{m.title}</h1>
      <div className="settings">
        <div>
          <SettingGroup title={m.eating}>
            <SettingRow icon={<UsersIcon />} title={t.group.eatersLink} value={m.eaters} to={place('household/eaters')} />
            <SettingRow icon={<CalendarIcon />} title={m.mealsTitle} value={m.meals} to={place('plan/meals')} />
            <SettingRow icon={<ScaleIcon />} title={t.group.kitchenLink} value={m.kitchen} to={place('household/kitchen')} />
            {!demo && <SettingRow icon={<BookIcon />} title={m.importTitle} value={m.import} to={place('recipes/import')} />}
          </SettingGroup>
          <SettingGroup title={parts.pantry ? m.supplies : m.shopping}>
            <SettingRow icon={<BasketIcon />} title={m.aislesTitle} value={m.aisles} to={place('shopping/aisles')} />
            <SettingRow icon={<RepeatIcon />} title={m.staplesTitle} value={m.staples} to={place('shopping/staples')} />
            {!demo && <SettingRow icon={<LinkIcon />} title={t.assistants.title} value={m.assistants} to={place('household/assistants')} />}
            {parts.pantry && (
              <>
                <SettingRow icon={<PantryIcon />} title={m.placesTitle} value={m.places} to={place('pantry/places')} />
                <SettingRow icon={<ChecklistIcon />} title={m.inventoryTitle} value={m.inventory} to={place('pantry/inventory')} />
              </>
            )}
          </SettingGroup>
        </div>
        <div>
          <SettingGroup title={household?.name ?? t.profile.households}>
            <SettingRow icon={<HomeIcon />} title={m.householdTitle} value={parts.costs ? m.householdMeta : m.householdMetaPlain} to={place('household')} />
            <SettingRow icon={<PantryIcon />} title={t.group.parts} value={t.group.partsOn(parts)} to={place('household?open=parts')} />
            {others.map((item) => <SettingRow key={item.id} icon={<UsersIcon />} title={m.switchTo(item.name)} to={`/g/${item.id}`} />)}
          </SettingGroup>
          <SettingGroup title={m.account}>
            <SettingRow icon={<UserIcon />} title={m.profileTitle} value={m.profileMeta} to="/profile" />
            {me.role === 'admin' && <SettingRow icon={<SlidersIcon />} title={t.nav.admin} value={t.admin.short} to="/admin" />}
            <SettingRow icon={<LogoutIcon />} title={t.auth.logout} onAct={logout.ask} disabled={logout.busy} />
          </SettingGroup>
        </div>
      </div>
    </>
  );
}
