import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '../lib/api';
import type { DeviceSession } from '../lib/types';

export const DEVICES_KEY = ['sessions'] as const;

/** Where the person is signed in, this device included. */
export function useDevices() {
  return useQuery({ queryKey: DEVICES_KEY, queryFn: () => apiFetch<DeviceSession[]>('/v1/account/sessions') });
}
