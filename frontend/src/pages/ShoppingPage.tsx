import { ComingSoon } from '../components/ComingSoon';
import { BasketIcon } from '../components/Icons';
import { useT } from '../i18n';

export function ShoppingPage() {
  const t = useT();
  return <ComingSoon title={t.shopping.title} text={t.shopping.soon} icon={<BasketIcon />} />;
}
