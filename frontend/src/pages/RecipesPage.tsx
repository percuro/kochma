import { ComingSoon } from '../components/ComingSoon';
import { BookIcon } from '../components/Icons';
import { useT } from '../i18n';

export function RecipesPage() {
  const t = useT();
  return <ComingSoon title={t.recipes.title} text={t.recipes.soon} icon={<BookIcon />} />;
}
