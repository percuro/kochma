import { QueryClient } from '@tanstack/react-query';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      // Fetch the current state when returning to the app (another device may have changed it)
      refetchOnWindowFocus: true,
      // Switching between pages within a few seconds shows what was just loaded without asking
      // again; changes made here invalidate their queries and are fetched at once regardless
      staleTime: 15 * 1000,
      // Kept in memory for a day, so the offline cache (lib/offline-cache.ts) still has the
      // group someone used this morning when they are back in the shop in the evening
      gcTime: 24 * 60 * 60 * 1000,
    },
  },
});
