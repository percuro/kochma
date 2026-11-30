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
import { ApiError, apiRequest, isNetworkError } from './api';
import { newKey } from './recipes';
import type { ShoppingItem } from './types';

export type ShoppingAction =
  | { kind: 'add'; text: string }
  | { kind: 'check'; itemId: number; checked: boolean }
  | { kind: 'edit'; itemId: number; text: string; version: number }
  | { kind: 'delete'; itemId: number }
  | { kind: 'clear' };

export interface QueuedAction {
  /** Random; the Idempotency-Key of a new line */
  id: string;
  userId: number;
  groupId: number;
  action: ShoppingAction;
  createdAt: string;
  /** The server refused it (not a connection problem): shown until taken over or discarded */
  error?: { status: number; detail: unknown };
}

export const QUEUE_KEY = 'app:shopping-queue';
const SEND_TIMEOUT_MS = 20_000;

let queue: QueuedAction[] | null = null;
const listeners = new Set<() => void>();

function storage(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

function load(): QueuedAction[] {
  if (queue === null) {
    try {
      const parsed = JSON.parse(storage()?.getItem(QUEUE_KEY) ?? '[]') as unknown;
      queue = Array.isArray(parsed) ? (parsed as QueuedAction[]) : [];
    } catch {
      queue = [];
    }
  }
  return queue;
}

function store(next: QueuedAction[]): void {
  queue = next;
  try {
    storage()?.setItem(QUEUE_KEY, JSON.stringify(next));
  } catch {
    // Storage full or blocked: the queue lives until the page is closed
  }
  listeners.forEach((listener) => listener());
}

/** For useSyncExternalStore: the same array until something changes. */
export function allActions(): QueuedAction[] {
  return load();
}

export function subscribeActions(listener: () => void): () => void {
  listeners.add(listener);
  // Another tab changed the queue
  const onStorage = (event: StorageEvent) => {
    if (event.key !== QUEUE_KEY) return;
    queue = null;
    listener();
  };
  globalThis.addEventListener?.('storage', onStorage);
  return () => {
    listeners.delete(listener);
    globalThis.removeEventListener?.('storage', onStorage);
  };
}

export function queueAction(userId: number, groupId: number, action: ShoppingAction): QueuedAction {
  const current = load();
  // Ticking the same line again replaces the tick that still waits: only the last state counts
  const waiting = action.kind === 'check'
    ? current.filter((q) => !(q.action.kind === 'check' && q.action.itemId === action.itemId && q.groupId === groupId && !q.error))
    : current;
  const queued: QueuedAction = { id: newKey(), userId, groupId, action, createdAt: new Date().toISOString() };
  store([...waiting, queued]);
  return queued;
}

export function removeAction(id: string): void {
  store(load().filter((q) => q.id !== id));
}

/** Logged out: nothing of this person stays on the device. */
export function clearActions(): void {
  store([]);
}

/** Take a refused change over anyway: it is sent again with the version the list has now. */
export function retryAction(id: string, version?: number): void {
  store(
    load().map((q) => {
      if (q.id !== id) return q;
      const action = q.action.kind === 'edit' && version !== undefined ? { ...q.action, version } : q.action;
      return { ...q, action, error: undefined };
    }),
  );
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

function timeout(): AbortSignal | undefined {
  return typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal ? AbortSignal.timeout(SEND_TIMEOUT_MS) : undefined;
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
        signal: timeout(),
      });
      return { item: data };
    }
    if (action.kind === 'check') {
      const body = json({ checked: action.checked });
      return { item: (await apiRequest<ShoppingItem>(`${base}/${action.itemId}`, { method: 'PATCH', body, signal: timeout() })).data };
    }
    if (action.kind === 'edit') {
      const body = json({ text: action.text, version: action.version });
      return { item: (await apiRequest<ShoppingItem>(`${base}/${action.itemId}`, { method: 'PATCH', body, signal: timeout() })).data };
    }
    if (action.kind === 'delete') {
      await apiRequest(`${base}/${action.itemId}`, { method: 'DELETE', signal: timeout() });
      return { removed: action.itemId };
    }
    await apiRequest(`${base}/clear-checked`, { method: 'POST', signal: timeout() });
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

export interface SyncResult {
  sent: number;
  failed: QueuedAction[];
}

let running: Promise<SyncResult> | null = null;

/**
 * Send the person's waiting actions, oldest first; stops at the first connection problem.
 * ``onSent`` gets each answer before the action leaves the queue, so the list never jumps back.
 */
export function syncActions(userId: number, onSent: (groupId: number, outcome: Outcome) => void): Promise<SyncResult> {
  running ??= (async () => {
    const result: SyncResult = { sent: 0, failed: [] };
    for (;;) {
      const next = load().find((q) => q.userId === userId && !q.error);
      if (!next) break;
      try {
        const outcome = await send(next);
        onSent(next.groupId, outcome);
        removeAction(next.id);
        result.sent += 1;
      } catch (error) {
        if (isNetworkError(error) || !(error instanceof ApiError) || error.status === 401) break;
        const failed = { ...next, error: { status: error.status, detail: error.detail } };
        store(load().map((q) => (q.id === next.id ? failed : q)));
        result.failed.push(failed);
      }
    }
    return result;
  })().finally(() => {
    running = null;
  });
  return running;
}

/** Why the server refused an action, as an error that errorText() can describe. */
export function actionError(queued: QueuedAction): ApiError | null {
  if (!queued.error) return null;
  return new ApiError(`HTTP ${queued.error.status}`, queued.error.status, queued.error.detail);
}

/** For tests */
export function resetQueueForTests(): void {
  queue = null;
}
