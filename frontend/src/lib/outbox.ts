/**
 * A queue of actions kept on the device: shown at once, sent in the order they were done as
 * soon as the server can be reached. The shopping list and the pantry each have one.
 *
 * Every action has a random id that goes along as Idempotency-Key: if a request arrived but its
 * answer got lost, sending it again does not do it twice. An action the server refuses (not a
 * connection problem) stays in the queue with its error, to be taken over on purpose or
 * discarded. Nothing is dropped silently.
 */
import { ApiError, isNetworkError } from './api';
import { newKey } from './recipes';

export interface Queued<A> {
  /** Random; the Idempotency-Key */
  id: string;
  userId: number;
  groupId: number;
  action: A;
  createdAt: string;
  /** The server refused it (not a connection problem): shown until taken over or discarded */
  error?: { status: number; detail: unknown };
}

export interface SyncResult<A> {
  sent: number;
  failed: Queued<A>[];
}

export interface Outbox<A> {
  /** For useSyncExternalStore: the same array until something changes. */
  all(): Queued<A>[];
  subscribe(listener: () => void): () => void;
  /** ``replaces``: a waiting action this one makes pointless (the earlier tick of the same line). */
  add(userId: number, groupId: number, action: A, replaces?: (waiting: Queued<A>) => boolean): Queued<A>;
  remove(id: string): void;
  /** Logged out: nothing of this person stays on the device. */
  clear(): void;
  /** Send a refused action again, changed by ``change`` (a newer version, an answer to a question). */
  retry(id: string, change?: (action: A) => A): void;
  /**
   * Send the person's waiting actions, oldest first; stops at the first connection problem.
   * ``onSent`` gets each answer before the action leaves the queue, so the screen never jumps back.
   */
  sync<O>(userId: number, send: (queued: Queued<A>) => Promise<O>, onSent: (queued: Queued<A>, outcome: O) => void): Promise<SyncResult<A>>;
  /** For tests */
  reset(): void;
}

function storage(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

export function createOutbox<A>(key: string): Outbox<A> {
  let queue: Queued<A>[] | null = null;
  let running: Promise<SyncResult<A>> | null = null;
  const listeners = new Set<() => void>();

  const load = (): Queued<A>[] => {
    if (queue === null) {
      try {
        const parsed = JSON.parse(storage()?.getItem(key) ?? '[]') as unknown;
        queue = Array.isArray(parsed) ? (parsed as Queued<A>[]) : [];
      } catch {
        queue = [];
      }
    }
    return queue;
  };

  const store = (next: Queued<A>[]) => {
    queue = next;
    try {
      storage()?.setItem(key, JSON.stringify(next));
    } catch {
      // Storage full or blocked: the queue lives until the page is closed
    }
    listeners.forEach((listener) => listener());
  };

  const remove = (id: string) => store(load().filter((q) => q.id !== id));

  return {
    all: load,
    subscribe(listener) {
      listeners.add(listener);
      // Another tab changed the queue
      const onStorage = (event: StorageEvent) => {
        if (event.key !== key) return;
        queue = null;
        listener();
      };
      globalThis.addEventListener?.('storage', onStorage);
      return () => {
        listeners.delete(listener);
        globalThis.removeEventListener?.('storage', onStorage);
      };
    },
    add(userId, groupId, action, replaces) {
      const current = load();
      const waiting = replaces ? current.filter((q) => q.error || q.groupId !== groupId || !replaces(q)) : current;
      const queued: Queued<A> = { id: newKey(), userId, groupId, action, createdAt: new Date().toISOString() };
      store([...waiting, queued]);
      return queued;
    },
    remove,
    clear: () => store([]),
    retry(id, change) {
      store(load().map((q) => (q.id === id ? { ...q, action: change ? change(q.action) : q.action, error: undefined } : q)));
    },
    sync(userId, send, onSent) {
      running ??= (async () => {
        const result: SyncResult<A> = { sent: 0, failed: [] };
        for (;;) {
          const next = load().find((q) => q.userId === userId && !q.error);
          if (!next) break;
          try {
            const outcome = await send(next);
            onSent(next, outcome);
            remove(next.id);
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
    },
    reset() {
      queue = null;
    },
  };
}

/** Why the server refused an action, as an error that errorText() can describe. */
export function queuedError<A>(queued: Queued<A>): ApiError | null {
  if (!queued.error) return null;
  return new ApiError(`HTTP ${queued.error.status}`, queued.error.status, queued.error.detail);
}

const SEND_TIMEOUT_MS = 20_000;

export function sendTimeout(): AbortSignal | undefined {
  return typeof AbortSignal !== 'undefined' && 'timeout' in AbortSignal ? AbortSignal.timeout(SEND_TIMEOUT_MS) : undefined;
}
