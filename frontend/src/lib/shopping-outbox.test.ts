import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  actionError,
  allActions,
  applyActions,
  applyOutcome,
  clearActions,
  isLocal,
  queueAction,
  resetQueueForTests,
  retryAction,
  syncActions,
  type Outcome,
} from './shopping-outbox';
import type { ShoppingItem } from './types';

const item = (id: number, name: string, checked = false, version = 1): ShoppingItem => ({
  id, product: { id, name }, aisle_id: null, amount: null, unit: null, note: null, recipe: null, checked, version, stocked: false, tracked: null,
});

function answer(status: number, body: unknown): Response {
  return new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

const requests = () => vi.mocked(fetch).mock.calls.map(([url, init]) => [init?.method, String(url).replace('/api/v1/groups/7', ''), init?.body]);

const stored = new Map<string, string>();

beforeEach(() => {
  stored.clear();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value),
    removeItem: (key: string) => stored.delete(key),
  });
  resetQueueForTests();
  vi.stubGlobal('fetch', vi.fn());
  vi.stubGlobal('window', { dispatchEvent: () => true });
});

describe('the list as it is shown', () => {
  it('applies what waits on the device to what the server last said', () => {
    queueAction(1, 7, { kind: 'add', text: '2 l Milch' });
    queueAction(1, 7, { kind: 'check', itemId: 11, checked: true });
    queueAction(1, 7, { kind: 'delete', itemId: 12 });
    const shown = applyActions([item(11, 'Brot'), item(12, 'Butter'), item(13, 'Salz')], allActions());
    expect(shown.map((i) => [i.product.name, i.checked])).toEqual([['Brot', true], ['Salz', false], ['2 l Milch', false]]);
    expect(isLocal(shown[2])).toBe(true);
    expect(isLocal(shown[0])).toBe(false);
  });

  it('keeps only the last tick of a line', () => {
    queueAction(1, 7, { kind: 'check', itemId: 11, checked: true });
    queueAction(1, 7, { kind: 'check', itemId: 11, checked: false });
    queueAction(1, 7, { kind: 'check', itemId: 12, checked: true });
    expect(allActions().map((q) => q.action)).toEqual([
      { kind: 'check', itemId: 11, checked: false },
      { kind: 'check', itemId: 12, checked: true },
    ]);
  });

  it('clears what is ticked, including ticks that still wait', () => {
    queueAction(1, 7, { kind: 'check', itemId: 11, checked: true });
    queueAction(1, 7, { kind: 'clear' });
    expect(applyActions([item(11, 'Brot'), item(12, 'Butter', true), item(13, 'Salz')], allActions()).map((i) => i.product.name)).toEqual(['Salz']);
  });

  it('puts the server\'s answer into the list', () => {
    const list = [item(11, 'Brot'), item(12, 'Butter', true)];
    expect(applyOutcome(list, { item: item(11, 'Brot', true) })[0].checked).toBe(true);
    expect(applyOutcome(list, { item: item(14, 'Milch') }).map((i) => i.id)).toEqual([11, 12, 14]);
    expect(applyOutcome(list, { removed: 11 }).map((i) => i.id)).toEqual([12]);
    expect(applyOutcome(list, { cleared: true }).map((i) => i.id)).toEqual([11]);
    expect(applyOutcome(list, null)).toBe(list);
  });
});

describe('sending', () => {
  it('sends in order, a new line with its key', async () => {
    const added = queueAction(1, 7, { kind: 'add', text: '2 l Milch' });
    queueAction(1, 7, { kind: 'check', itemId: 11, checked: true });
    queueAction(2, 7, { kind: 'add', text: 'of someone else' });
    vi.mocked(fetch).mockResolvedValueOnce(answer(201, item(14, 'Milch'))).mockResolvedValueOnce(answer(200, item(11, 'Brot', true)));
    const outcomes: [number, Outcome][] = [];
    const result = await syncActions(1, (gid, outcome) => outcomes.push([gid, outcome]));
    expect(result).toEqual({ sent: 2, failed: [] });
    expect(requests()).toEqual([
      ['POST', '/shopping', '{"text":"2 l Milch"}'],
      ['PATCH', '/shopping/11', '{"checked":true}'],
    ]);
    expect(new Headers(vi.mocked(fetch).mock.calls[0][1]?.headers).get('Idempotency-Key')).toBe(added.id);
    expect(outcomes.map(([gid, outcome]) => [gid, outcome && 'item' in outcome && outcome.item.id])).toEqual([[7, 14], [7, 11]]);
    expect(allActions().map((q) => q.userId)).toEqual([2]);
  });

  it('stops without a connection and keeps everything', async () => {
    queueAction(1, 7, { kind: 'add', text: 'Milch' });
    queueAction(1, 7, { kind: 'add', text: 'Brot' });
    vi.mocked(fetch).mockRejectedValue(new TypeError('Failed to fetch'));
    expect(await syncActions(1, () => undefined)).toEqual({ sent: 0, failed: [] });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(allActions()).toHaveLength(2);
    // Kept for the next start of the app as well
    resetQueueForTests();
    expect(allActions()).toHaveLength(2);
  });

  it('keeps a refused change with its error instead of overwriting or dropping it', async () => {
    const edit = queueAction(1, 7, { kind: 'edit', itemId: 11, text: '3 l Milch', version: 1 });
    queueAction(1, 7, { kind: 'check', itemId: 12, checked: true });
    const conflict = { detail: { code: 'changed_elsewhere', params: { version: 2 }, message: 'changed' } };
    vi.mocked(fetch).mockResolvedValueOnce(answer(409, conflict)).mockResolvedValueOnce(answer(200, item(12, 'Butter', true)));
    const result = await syncActions(1, () => undefined);
    expect(result.sent).toBe(1);
    expect(result.failed.map((q) => q.id)).toEqual([edit.id]);
    const [kept] = allActions();
    expect(actionError(kept)?.code).toBe('changed_elsewhere');
    // Not applied to what is shown while it is refused
    expect(applyActions([item(11, 'Milch', false, 2)], allActions())[0].product.name).toBe('Milch');

    // Taken over on purpose: sent again with the version the list has now
    retryAction(edit.id, 2);
    vi.mocked(fetch).mockResolvedValueOnce(answer(200, item(11, 'Milch', false, 3)));
    expect((await syncActions(1, () => undefined)).sent).toBe(1);
    expect(requests().at(-1)).toEqual(['PATCH', '/shopping/11', '{"text":"3 l Milch","version":2}']);
    expect(allActions()).toEqual([]);
  });

  it('treats a line that is gone as removed, and a tick on it as nothing', async () => {
    queueAction(1, 7, { kind: 'delete', itemId: 11 });
    queueAction(1, 7, { kind: 'check', itemId: 12, checked: true });
    const gone = { detail: { code: 'item_not_found', params: {}, message: 'gone' } };
    vi.mocked(fetch).mockImplementation(async () => answer(404, gone));
    const outcomes: Outcome[] = [];
    expect(await syncActions(1, (_, outcome) => outcomes.push(outcome))).toEqual({ sent: 2, failed: [] });
    expect(outcomes).toEqual([{ removed: 11 }, null]);
  });

  it('leaves nothing behind after logging out', () => {
    queueAction(1, 7, { kind: 'add', text: 'Milch' });
    clearActions();
    resetQueueForTests();
    expect(allActions()).toEqual([]);
  });
});
