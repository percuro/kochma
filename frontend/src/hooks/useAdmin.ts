import { useQuery } from '@tanstack/react-query';
import { apiFetch } from '../lib/api';
import type { AdminUser, InvitationRead, WebSource } from '../lib/types';

/** Everything the administration shows; a change to one account may touch all of it. */
export const ADMIN_KEY = ['admin'] as const;
export const USERS_KEY = ['admin', 'users'] as const;
export const INVITATIONS_KEY = ['admin', 'invitations'] as const;
export const WEB_KEY = ['admin', 'web-sources'] as const;

export function useUsers() {
  return useQuery({ queryKey: USERS_KEY, queryFn: () => apiFetch<AdminUser[]>('/v1/admin/users') });
}

export function useInvitations() {
  return useQuery({ queryKey: INVITATIONS_KEY, queryFn: () => apiFetch<InvitationRead[]>('/v1/admin/invitations') });
}

/** The sites of WEB_SOURCES and how their last reading went. */
export function useWebSources() {
  return useQuery({ queryKey: WEB_KEY, queryFn: () => apiFetch<WebSource[]>('/v1/admin/web-sources') });
}
