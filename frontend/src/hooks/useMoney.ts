import { useMemo } from 'react';
import { intlLocale } from '../lib/format';
import { createMoney, type Money } from '../lib/money';
import { useFormat } from './useFormat';
import { useGroup } from './useGroupData';

/** Prices in the household's currency, written the way of the interface language. */
export function useMoney(): Money {
  const currency = useGroup().data?.currency ?? 'EUR';
  const locale = intlLocale(useFormat().lang);
  return useMemo(() => createMoney(currency, locale), [currency, locale]);
}
