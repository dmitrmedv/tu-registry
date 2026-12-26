import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { refresh, REFRESH_WAIT_MS } from './refresh';

describe('refresh after a save', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  /** A query shown on the page: first loaded, then answered by `again`. */
  async function shown(again: () => Promise<string>) {
    const client = new QueryClient();
    const queryFn = vi.fn(again).mockResolvedValueOnce('before');
    const stop = new QueryObserver(client, { queryKey: ['a', 'b'], queryFn }).subscribe(() => {});
    await vi.advanceTimersByTimeAsync(0);
    expect(client.getQueryData(['a', 'b'])).toBe('before');
    return { client, stop };
  }

  it('waits for the fresh data', async () => {
    const { client, stop } = await shown(
      () => new Promise((resolve) => setTimeout(() => resolve('after'), 500)),
    );
    const done = vi.fn();
    void refresh(client, ['a']).then(done);
    await vi.advanceTimersByTimeAsync(499);
    expect(done).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(done).toHaveBeenCalledOnce();
    expect(client.getQueryData(['a', 'b'])).toBe('after');
    stop();
  });

  it('lets the save finish when a request gets no answer; the data comes later', async () => {
    let answer: (value: string) => void = () => {};
    const { client, stop } = await shown(() => new Promise((resolve) => (answer = resolve)));
    const done = vi.fn();
    void refresh(client, ['a']).then(done);
    await vi.advanceTimersByTimeAsync(REFRESH_WAIT_MS - 1);
    expect(done).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(done).toHaveBeenCalledOnce();
    answer('after');
    await vi.advanceTimersByTimeAsync(0);
    expect(client.getQueryData(['a', 'b'])).toBe('after');
    stop();
  });
});
