import { activeMessages, currentLanguage } from '../i18n';
import { createFormat, type Format } from './format';

export interface ErrorDetail {
  code: string;
  params: Record<string, unknown>;
  message: string;
}

export function isErrorDetail(value: unknown): value is ErrorDetail {
  return typeof value === 'object' && value !== null && typeof (value as ErrorDetail).code === 'string';
}

const DATE_PARAMS = new Set(['date']);

/** The server sends raw values; texts get them formatted (dates in local style). */
function formatParams(params: Record<string, unknown>, format: Format): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(params).map(([key, value]) => {
      if (DATE_PARAMS.has(key) && typeof value === 'string') return [key, format.date(value)];
      return [key, value];
    }),
  );
}

/** Text for a coded server error; the English server message if the code is unknown. */
export function describeError(detail: ErrorDetail, format: Format = createFormat(currentLanguage())): string {
  const text = activeMessages().errors[detail.code];
  return text ? text(formatParams(detail.params ?? {}, format)) : detail.message;
}
