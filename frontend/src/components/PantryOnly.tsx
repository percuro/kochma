import { Navigate, Outlet } from 'react-router-dom';
import { useGroupId, useParts } from '../hooks/useGroupData';

/** Around the pages of the pantry: a household that keeps none is led to its week instead. */
export function PantryOnly() {
  const gid = useGroupId();
  return useParts().pantry ? <Outlet /> : <Navigate to={`/g/${gid}/plan`} replace />;
}
