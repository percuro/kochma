import { describe, expect, it } from 'vitest';
import { readEntryMarks } from './entry';

describe('readEntryMarks', () => {
  it('reads the marks only with exactly their value', () => {
    expect(readEntryMarks('?via=provider&from=home')).toEqual({ viaProvider: true, fromHome: true, search: '' });
    expect(readEntryMarks('?via=other&from=elsewhere')).toEqual({
      viaProvider: false,
      fromHome: false,
      search: '?via=other&from=elsewhere',
    });
    expect(readEntryMarks('')).toEqual({ viaProvider: false, fromHome: false, search: '' });
  });

  it('takes them off without touching the rest of the query', () => {
    expect(readEntryMarks('?a=1&via=provider&b=2').search).toBe('?a=1&b=2');
    expect(readEntryMarks('?from=home&tab=web')).toEqual({ viaProvider: false, fromHome: true, search: '?tab=web' });
  });
});
