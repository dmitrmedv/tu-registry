import type { QueryClient, QueryKey } from '@tanstack/react-query';

/** How long a save waits for the page to catch up. */
export const REFRESH_WAIT_MS = 2_000;

/**
 * After a save: whatever is under these keys is asked for again. The window closes over fresh
 * data, so the save waits for it, but not for long (2026-12-26): one request without an answer
 * must not hold a window whose data is already saved. The rest comes in the background.
 */
export function refresh(queryClient: QueryClient, ...keys: QueryKey[]) {
  let timer: ReturnType<typeof setTimeout>;
  const refreshed = Promise.all(
    keys.map((queryKey) => queryClient.invalidateQueries({ queryKey })),
  ).then(() => undefined);
  const enough = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, REFRESH_WAIT_MS);
  });
  return Promise.race([refreshed, enough]).finally(() => clearTimeout(timer));
}
