import { useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { ME_KEY } from './useMe';

/** Logged out, or the account is gone: nothing of this person stays on the device, and the login page shows. */
export function useSignedOut() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  return useCallback(() => {
    window.dispatchEvent(new Event('app:logout'));
    queryClient.clear();
    queryClient.setQueryData(ME_KEY, null);
    void navigate('/', { replace: true });
  }, [navigate, queryClient]);
}
