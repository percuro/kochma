import { ComingSoon } from '../components/ComingSoon';
import { CalendarIcon } from '../components/Icons';
import { useT } from '../i18n';

export function PlanPage() {
  const t = useT();
  return <ComingSoon title={t.plan.title} text={t.plan.soon} icon={<CalendarIcon />} />;
}
