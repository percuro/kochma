import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '../lib/api';
import type { ApiKey } from '../lib/types';

export const API_KEYS_KEY = ['apiKeys'] as const;

/** The person's keys for other apps that still open something; the calendar's key is one of them. */
export function useApiKeys() {
  return useQuery({
    queryKey: API_KEYS_KEY,
    queryFn: () => apiFetch<ApiKey[]>('/v1/account/tokens'),
    select: (keys) => keys.filter((key) => !key.revoked_at),
  });
}
