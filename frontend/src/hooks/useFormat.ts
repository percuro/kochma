import { useMemo } from 'react';
import { createFormat, type Format } from '../lib/format';
import { useI18n } from '../i18n';

/** Formatting in the interface language. */
export function useFormat(): Format {
  const { lang } = useI18n();
  return useMemo(() => createFormat(lang), [lang]);
}
