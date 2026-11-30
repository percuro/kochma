import { ComingSoon } from '../components/ComingSoon';
import { PantryIcon } from '../components/Icons';
import { useT } from '../i18n';

export function PantryPage() {
  const t = useT();
  return <ComingSoon title={t.pantry.title} text={t.pantry.soon} icon={<PantryIcon />} />;
}
