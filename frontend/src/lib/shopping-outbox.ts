/**
 * What someone does on the shopping list goes through this queue: it is kept on the device,
 * shown at once, and sent in the order it was done as soon as the server can be reached. In a
 * shop without a signal the list keeps working; the queue empties at the checkout or at home.
 *
 * A new line carries a random id sent as Idempotency-Key: if the request arrived but its answer
 * got lost, sending it again returns the saved line instead of a second one. Ticking is a state
 * (the last one wins). Changing a line carries the version it was read with: if someone else
 * changed it in between, the server refuses and the change stays here with its error, to be
 * taken over on purpose or discarded. Nothing is overwritten silently.
 */
import { ApiError, apiRequest } from './api';
import { createOutbox, queuedError, sendTimeout, type Queued, type SyncResult as OutboxResult } from './outbox';
import type { ShoppingItem } from './types';

export type ShoppingAction =
  | { kind: 'add'; text: string }
  | { kind: 'check'; itemId: number; checked: boolean }
  | { kind: 'edit'; itemId: number; text: string; version: number }
  | { kind: 'delete'; itemId: number }
  | { kind: 'clear' };

export type QueuedAction = Queued<ShoppingAction>;

export const QUEUE_KEY = 'app:shopping-queue';

const outbox = createOutbox<ShoppingAction>(QUEUE_KEY);

/** For useSyncExternalStore: the same array until something changes. */
export const allActions = (): QueuedAction[] => outbox.all();
export const subscribeActions = (listener: () => void) => outbox.subscribe(listener);

export function queueAction(userId: number, groupId: number, action: ShoppingAction): QueuedAction {
  // Ticking the same line again replaces the tick that still waits: only the last state counts
  const replaces =
    action.kind === 'check'
      ? (q: QueuedAction) => q.action.kind === 'check' && q.action.itemId === action.itemId
      : undefined;
  return outbox.add(userId, groupId, action, replaces);
}

export const removeAction = (id: string) => outbox.remove(id);

/** Logged out: nothing of this person stays on the device. */
export const clearActions = () => outbox.clear();

/** Take a refused change over anyway: it is sent again with the version the list has now. */
export function retryAction(id: string, version?: number): void {
  outbox.retry(id, (action) => (action.kind === 'edit' && version !== undefined ? { ...action, version } : action));
}

/** Lines that exist only on this device so far have negative ids. */
export const isLocal = (item: ShoppingItem) => item.id < 0;

function localId(queued: QueuedAction): number {
  let hash = 0;
  for (const char of queued.id) hash = (hash * 31 + char.charCodeAt(0)) | 0;
  return -Math.abs(hash) - 1;
}

/** The list as the person sees it: what the server last said, with what waits here applied. */
export function applyActions(items: ShoppingItem[], waiting: QueuedAction[]): ShoppingItem[] {
  let result = items;
  for (const queued of waiting) {
    if (queued.error) continue;
    const action = queued.action;
    if (action.kind === 'add') {
      const line: ShoppingItem = {
        id: localId(queued),
        product: { id: 0, name: action.text },
        aisle_id: null,
        amount: null,
        unit: null,
        note: null,
        recipe: null,
        checked: false,
        version: 0,
        stocked: false,
        tracked: null,
      };
      result = [...result, line];
    } else if (action.kind === 'check') {
      result = result.map((item) => (item.id === action.itemId ? { ...item, checked: action.checked } : item));
    } else if (action.kind === 'edit') {
      result = result.map((item) =>
        item.id === action.itemId ? { ...item, product: { id: 0, name: action.text }, amount: null, unit: null, note: null } : item,
      );
    } else if (action.kind === 'delete') {
      result = result.filter((item) => item.id !== action.itemId);
    } else {
      result = result.filter((item) => !item.checked);
    }
  }
  return result;
}

/** What the server made of an action, to put into the list without loading it again. */
export type Outcome = { item: ShoppingItem } | { removed: number } | { cleared: true } | null;

async function send(queued: QueuedAction): Promise<Outcome> {
  const base = `/v1/groups/${queued.groupId}/shopping`;
  const action = queued.action;
  const json = (body: unknown) => JSON.stringify(body);
  try {
    if (action.kind === 'add') {
      const { data } = await apiRequest<ShoppingItem>(base, {
        method: 'POST',
        body: json({ text: action.text }),
        headers: { 'Idempotency-Key': queued.id },
        signal: sendTimeout(),
      });
      return { item: data };
    }
    if (action.kind === 'check') {
      const body = json({ checked: action.checked });
      return { item: (await apiRequest<ShoppingItem>(`${base}/${action.itemId}`, { method: 'PATCH', body, signal: sendTimeout() })).data };
    }
    if (action.kind === 'edit') {
      const body = json({ text: action.text, version: action.version });
      return { item: (await apiRequest<ShoppingItem>(`${base}/${action.itemId}`, { method: 'PATCH', body, signal: sendTimeout() })).data };
    }
    if (action.kind === 'delete') {
      await apiRequest(`${base}/${action.itemId}`, { method: 'DELETE', signal: sendTimeout() });
      return { removed: action.itemId };
    }
    await apiRequest(`${base}/clear-checked`, { method: 'POST', signal: sendTimeout() });
    return { cleared: true };
  } catch (error) {
    // The line is gone already: removing it is done, and a tick on it has nothing left to tick
    const gone = error instanceof ApiError && error.status === 404 && error.code === 'item_not_found';
    if (gone && action.kind === 'delete') return { removed: action.itemId };
    if (gone && action.kind === 'check') return null;
    throw error;
  }
}

/** The list after the server answered an action. */
export function applyOutcome(items: ShoppingItem[], outcome: Outcome): ShoppingItem[] {
  if (outcome === null) return items;
  if ('item' in outcome) {
    return items.some((item) => item.id === outcome.item.id)
      ? items.map((item) => (item.id === outcome.item.id ? outcome.item : item))
      : [...items, outcome.item];
  }
  if ('removed' in outcome) return items.filter((item) => item.id !== outcome.removed);
  return items.filter((item) => !item.checked);
}

export type SyncResult = OutboxResult<ShoppingAction>;

/**
 * Send the person's waiting actions, oldest first; stops at the first connection problem.
 * ``onSent`` gets each answer before the action leaves the queue, so the list never jumps back.
 */
export function syncActions(userId: number, onSent: (groupId: number, outcome: Outcome) => void): Promise<SyncResult> {
  return outbox.sync(userId, send, (queued, outcome) => onSent(queued.groupId, outcome));
}

/** Why the server refused an action, as an error that errorText() can describe. */
export const actionError = (queued: QueuedAction) => queuedError(queued);

/** For tests */
export function resetQueueForTests(): void {
  outbox.reset();
}
