import { beforeAll, describe, expect, it } from 'vitest';
import { loadMessages } from '../i18n';
import { describeError, isErrorDetail } from './errors';
import { createFormat } from './format';

// Outside React the active language follows the browser; in Node there is none, so English applies.
const de = createFormat('de');

describe('describeError', () => {
  beforeAll(async () => {
    await loadMessages('en');
  });

  it('translates known codes with their parameters', () => {
    const detail = { code: 'limit_reached', params: { limit: 'members_per_group', max: 5 }, message: 'Limit reached: at most 5' };
    expect(describeError(detail, de)).toBe('Limit reached: a household can have at most 5 members here.');
  });

  it('falls back to the server message for unknown codes', () => {
    expect(describeError({ code: 'something_new', params: {}, message: 'Something new' })).toBe('Something new');
  });

  it('recognises coded details only', () => {
    expect(isErrorDetail({ code: 'x', params: {}, message: '' })).toBe(true);
    expect(isErrorDetail('text')).toBe(false);
    expect(isErrorDetail([{ loc: ['body'] }])).toBe(false);
  });
});
