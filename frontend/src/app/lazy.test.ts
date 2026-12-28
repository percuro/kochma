import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadChunk } from './lazy';

const reload = vi.fn();
const gone = () => Promise.reject(new TypeError('Importing a module script failed.'));

beforeEach(() => {
  const kept = new Map<string, string>();
  const sessionStorage = {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
    removeItem: (key: string) => void kept.delete(key),
  };
  vi.useFakeTimers();
  vi.stubGlobal('window', { sessionStorage, location: { reload }, setTimeout: (run: () => void, ms: number) => setTimeout(run, ms) });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  reload.mockReset();
});

describe('loadChunk', () => {
  it('loads the page again when a part is gone, but leaves time for a page that is being left', async () => {
    void loadChunk(gone);
    // Safari cancels what is still loading as soon as a link leads away: a reload now would call the person back
    await vi.advanceTimersByTimeAsync(2000);
    expect(reload).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2000);
    expect(reload).toHaveBeenCalledOnce();
  });

  it('does so once, then says that it failed', async () => {
    void loadChunk(gone);
    await vi.advanceTimersByTimeAsync(4000);
    await expect(loadChunk(gone)).rejects.toThrow('Importing');
    expect(reload).toHaveBeenCalledOnce();
  });

  it('may do so again once a part has loaded', async () => {
    void loadChunk(gone);
    await vi.advanceTimersByTimeAsync(4000);
    await expect(loadChunk(async () => 'part')).resolves.toBe('part');
    void loadChunk(gone);
    await vi.advanceTimersByTimeAsync(4000);
    expect(reload).toHaveBeenCalledTimes(2);
  });
});
