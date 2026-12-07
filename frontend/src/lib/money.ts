/** Money is kept in whole hundredths of the household's currency. */

const WRITTEN = /^\d{1,6}([.,]\d{1,2})?$/;
/** The most the server takes (app.services.cost_service.MAX_CENTS): 100.000,00 */
export const MAX_CENTS = 100_000_00;

/** What a person typed as a price ("2,49", "2.5", "3") in hundredths; null when it is none. */
export function parseMoney(text: string): number | null {
  const typed = text.trim();
  if (!WRITTEN.test(typed)) return null;
  const [whole, part = ''] = typed.split(/[.,]/);
  const cents = Number(whole) * 100 + Number(part.padEnd(2, '0'));
  return cents <= MAX_CENTS ? cents : null;
}

/** Empty or a price */
export const isMoney = (text: string) => text.trim() === '' || parseMoney(text) !== null;

export interface Money {
  currency: string;
  /** "€" */
  symbol: string;
  /** "€ 2,49"; a whole amount without hundredths, "€ 90" */
  format(cents: number): string;
  /** For a field: "2,49" */
  write(cents: number): string;
}

export function createMoney(currency: string, locale: string): Money {
  const shown = new Intl.NumberFormat(locale, { style: 'currency', currency });
  const whole = new Intl.NumberFormat(locale, { style: 'currency', currency, minimumFractionDigits: 0, maximumFractionDigits: 0 });
  const written = new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: false });
  return {
    currency,
    symbol: shown.formatToParts(0).find((part) => part.type === 'currency')?.value ?? currency,
    format: (cents) => (cents % 100 === 0 ? whole : shown).format(cents / 100),
    write: (cents) => written.format(cents / 100),
  };
}
