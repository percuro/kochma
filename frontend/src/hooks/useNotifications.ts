import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '../lib/api';
import type { NotificationsState } from '../lib/types';
import { useMeta } from './useMeta';

export const NOTIFICATIONS_KEY = ['notifications'] as const;

/** Which devices of the account get notifications, and which ones; asks only where the instance can send any. */
export function useNotifications() {
  const vapidKey = useMeta().data?.vapid_public_key ?? null;
  return useQuery({
    queryKey: NOTIFICATIONS_KEY,
    queryFn: () => apiFetch<NotificationsState>('/v1/account/notifications'),
    enabled: vapidKey !== null,
  });
}
