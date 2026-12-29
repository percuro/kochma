import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useParams } from 'react-router-dom';
import { apiFetch } from '../lib/api';
import type { AuditEntry, Group } from '../lib/types';

export function useGroupId(): number {
  const { groupId } = useParams();
  return Number(groupId);
}

/** Whether the household id in the URL is a usable number (not "abc" or a leftover path). */
export const isValidGroupId = (gid: number) => Number.isInteger(gid) && gid > 0;

export const groupKey = (gid: number) => ['group', gid] as const;

export function useGroupQuery<T>(path: string, enabled = true) {
  const gid = useGroupId();
  return useQuery({
    queryKey: [...groupKey(gid), path],
    queryFn: () => apiFetch<T>(`/v1/groups/${gid}${path}`),
    enabled: isValidGroupId(gid) && enabled,
  });
}

export const useGroup = () => useGroupQuery<Group>('');

export interface Parts {
  pantry: boolean;
  costs: boolean;
  nutrition: boolean;
}

/**
 * What the household uses beyond plan, recipes and shopping list. Pages ask here whether they
 * show it; the household's frame waits for the household, so the answer is there with the page.
 */
export function useParts(): Parts {
  const group = useGroup().data;
  return {
    pantry: group?.uses_pantry !== false,
    costs: group?.uses_costs !== false,
    nutrition: group?.uses_nutrition !== false,
  };
}

export const useAudit = () => useGroupQuery<AuditEntry[]>('/audit');

/** Write to the household, then reload all of its data. */
export function useGroupMutation<TVars, TResult = unknown>(
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  path: (vars: TVars) => string,
  body?: (vars: TVars) => unknown,
) {
  const gid = useGroupId();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (vars: TVars) =>
      apiFetch<TResult>(`/v1/groups/${gid}${path(vars)}`, {
        method,
        body: body ? JSON.stringify(body(vars)) : undefined,
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: groupKey(gid) }),
  });
}

export function useMemberNames(): (id: number | null | undefined) => string {
  const group = useGroup();
  const names = new Map(group.data?.members.map((m) => [m.user_id, m.display_name]) ?? []);
  return (id) => (id === null || id === undefined ? '–' : (names.get(id) ?? '?'));
}
