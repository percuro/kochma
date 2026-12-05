/** Formatting for display; depends on the interface language. */

export type Language = 'de' | 'en';

/** Intl locale for a language: the browser's regional variant if it matches (de-AT, en-US …). */
export function intlLocale(lang: Language): string {
  const browser = typeof navigator !== 'undefined' ? navigator.languages ?? [navigator.language] : [];
  return browser.find((l) => l?.toLowerCase().startsWith(lang)) ?? (lang === 'de' ? 'de-DE' : 'en-GB');
}

export interface Format {
  lang: Language;
  /** A calendar day ("2026-12-01" or the start of a timestamp): "01.12.2026" */
  date(iso: string | null | undefined): string;
  /** A moment stored by the server in UTC ("2026-12-01T07:00:00"), in the device's time zone: "01.12.2026, 08:00" */
  moment(utc: string): string;
  /** A day without its year for the next months ("25. Dez."), the month and year further off ("Mai 2027") */
  shortDate(iso: string, daysAway: number): string;
}

/** Up to this many days ahead a date is shown with its day, further off with month and year */
const NEAR_DAYS = 120;

const DASH = '–';

export function createFormat(lang: Language): Format {
  const locale = intlLocale(lang);
  const dates = new Intl.DateTimeFormat(locale, { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' });
  const moments = new Intl.DateTimeFormat(locale, {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  const dayMonth = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', timeZone: 'UTC' });
  const monthYear = new Intl.DateTimeFormat(locale, { month: 'short', year: 'numeric', timeZone: 'UTC' });
  const day = (iso: string) => {
    const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d));
  };
  return {
    lang,
    date: (iso) => {
      if (!iso) return DASH;
      const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
      return dates.format(new Date(Date.UTC(y, m - 1, d)));
    },
    moment: (utc) => moments.format(new Date(/[zZ]|[+-]\d\d:\d\d$/.test(utc) ? utc : `${utc}Z`)),
    shortDate: (iso, daysAway) => (Math.abs(daysAway) <= NEAR_DAYS ? dayMonth : monthYear).format(day(iso)),
  };
}
