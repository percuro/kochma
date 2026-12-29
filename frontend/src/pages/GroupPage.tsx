import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  ChevronLeftIcon, ClockIcon, DownloadIcon, GlobeIcon, HomeIcon, ListIcon, PlusIcon, ReceiptIcon, SlidersIcon, TrashIcon, UserIcon,
} from '../components/Icons';
import { queryState } from '../components/queryState';
import { SettingGroup, SettingRow } from '../components/SettingRow';
import { Sheet } from '../components/Sheet';
import { useGroup, useParts } from '../hooks/useGroupData';
import { useDemo } from '../hooks/useMeta';
import { useMoney } from '../hooks/useMoney';
import { useOpenSheet } from '../hooks/useOpenSheet';
import { useT } from '../i18n';
import type { Group, Member } from '../lib/types';
import { AuditLog, DeleteGroup, Downloads } from './group/Data';
import { LinkCreator, MemberDetails } from './group/Members';
import { Budget, Currency, GroupLanguage, GroupName, PartSwitches, Timezone } from './group/Settings';

/** Who belongs to the household, and what is set for everyone. */
export function GroupPage() {
  const group = useGroup();
  return queryState([group], !!group.data) ?? <Household group={group.data!} />;
}

function Household({ group }: { group: Group }) {
  const t = useT();
  const [open, show] = useOpenSheet();
  const isAdmin = group.my_role === 'admin';
  return (
    <>
      <p className="m-0"><Link className="back" to="../more" relative="path"><ChevronLeftIcon />{t.nav.more}</Link></p>
      <h1>{group.name}</h1>
      <div className="settings">
        <div>
          <Members group={group} isAdmin={isAdmin} show={show} />
          {isAdmin && <Data isAdmin={isAdmin} show={show} />}
        </div>
        <div>
          {isAdmin ? <Settings group={group} show={show} /> : <Data isAdmin={isAdmin} show={show} />}
        </div>
      </div>
      {open && <OpenSheet name={open} group={group} isAdmin={isAdmin} onClose={() => show(null)} />}
    </>
  );
}

interface Show {
  show: (sheet: string) => void;
}

function Members({ group, isAdmin, show }: { group: Group; isAdmin: boolean } & Show) {
  const g = useT().group;
  const demo = useDemo();
  const describe = (m: Member) =>
    m.deleted ? g.deletedAccount : [`@${m.username}`, m.role === 'admin' && g.admin, !m.active && g.left].filter(Boolean).join(' · ');
  return (
    <SettingGroup title={g.members}>
      {group.members.map((m) => (
        <SettingRow key={m.user_id} icon={<UserIcon />} title={m.display_name} value={describe(m)} onOpen={() => show(`member-${m.user_id}`)} />
      ))}
      {isAdmin && !demo && <SettingRow icon={<PlusIcon />} title={g.invite} value={g.inviteShort} onOpen={() => show('invite')} />}
    </SettingGroup>
  );
}

function Settings({ group, show }: { group: Group } & Show) {
  const t = useT();
  const g = t.group;
  const money = useMoney();
  const parts = useParts();
  const zone = group.effective_timezone.replace(/_/g, ' ');
  return (
    <SettingGroup title={g.settings}>
      <SettingRow icon={<HomeIcon />} title={g.rename} value={group.name} onOpen={() => show('name')} />
      <SettingRow icon={<SlidersIcon />} title={g.parts} value={g.partsOn(parts)} onOpen={() => show('parts')} />
      <SettingRow icon={<GlobeIcon />} title={g.language} value={g.languages[group.language]} onOpen={() => show('language')} />
      <SettingRow icon={<ClockIcon />} title={g.timezone} value={group.timezone ? zone : g.timezoneDefault(zone)} onOpen={() => show('timezone')} />
      {parts.costs && (
        <>
          <SettingRow icon={<b>{money.symbol}</b>} title={t.cost.currency} value={group.currency} onOpen={() => show('currency')} />
          <SettingRow
            icon={<ReceiptIcon />}
            title={t.cost.budget}
            value={group.weekly_budget_cents === null ? g.noBudget : g.perWeek(money.format(group.weekly_budget_cents))}
            onOpen={() => show('budget')}
          />
        </>
      )}
    </SettingGroup>
  );
}

function Data({ isAdmin, show }: { isAdmin: boolean } & Show) {
  const g = useT().group;
  // The demo's households stay as they are for the next visitor
  const demo = useDemo();
  return (
    <SettingGroup title={g.data}>
      <SettingRow icon={<DownloadIcon />} title={g.download} value={g.dataShort} onOpen={() => show('data')} />
      <SettingRow icon={<ListIcon />} title={g.audit} value={g.auditShort} onOpen={() => show('log')} />
      {isAdmin && !demo && <SettingRow icon={<TrashIcon />} title={g.deleteTitle} danger onOpen={() => show('delete')} />}
    </SettingGroup>
  );
}

interface OpenSheetProps {
  name: string;
  group: Group;
  isAdmin: boolean;
  onClose: () => void;
}

/** The sheet of that name; nothing for one that is not there (any more) or not for this person. */
function OpenSheet({ name, group, isAdmin, onClose }: OpenSheetProps) {
  const t = useT();
  const g = t.group;
  const demo = useDemo();
  const [kind, id] = name.split('-');
  const sheet = (row: string, title: string, children: ReactNode, more: { text?: string; fields?: boolean } = {}) => (
    <Sheet key={name} name={row} title={title} onClose={onClose} {...more}>{children}</Sheet>
  );
  if (kind === 'member') {
    const member = group.members.find((m) => String(m.user_id) === id);
    return member
      ? sheet(member.deleted ? g.members : `@${member.username}`, member.display_name, <MemberDetails member={member} isAdmin={isAdmin} />)
      : null;
  }
  if (kind === 'data') return sheet(g.data, g.dataTitle, <Downloads group={group} />, { text: g.dataHint });
  if (kind === 'log') return sheet(g.data, g.audit, <AuditLog />);
  // Everyone may see what is switched off, so nobody looks for it
  if (kind === 'parts') return sheet(g.settings, g.parts, <PartSwitches group={group} isAdmin={isAdmin} />, { text: g.partsHint });
  if (!isAdmin) return null;
  switch (kind) {
    case 'invite':
      return demo ? null : sheet(g.members, g.inviteTitle, <LinkCreator path="/invites" label={g.inviteLink} />, { text: g.inviteHint, fields: true });
    case 'name':
      return sheet(g.settings, g.nameTitle, <GroupName group={group} onDone={onClose} />, { fields: true });
    case 'language':
      return sheet(g.language, g.languageTitle, <GroupLanguage group={group} />, { text: g.languageHint });
    case 'timezone':
      return sheet(g.timezone, g.timezoneTitle, <Timezone group={group} onDone={onClose} />, { text: g.timezoneHint });
    case 'currency':
      return sheet(t.cost.currency, g.currencyTitle, <Currency group={group} onDone={onClose} />, { text: g.currencyHint });
    case 'budget':
      return sheet(t.cost.budget, g.budgetTitle, <Budget group={group} onDone={onClose} />, { text: t.cost.budgetHint, fields: true });
    case 'delete':
      return demo ? null : sheet(g.deleteTitle, g.deleteQuestion(group.name), <DeleteGroup group={group} />, { text: g.deleteIntro, fields: true });
    default:
      return null;
  }
}
