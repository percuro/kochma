import { useEffect } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { isValidGroupId, useGroup, useGroupId } from '../hooks/useGroupData';
import { ApiError } from '../lib/api';
import { placeOf, writeLastGroup, writeLastPlace } from '../lib/storage';
import { GroupNotFound } from './GroupNotFound';
import { queryState } from './queryState';

/**
 * Around every page of a household: the household must exist and the person must be a member
 * (the server answers 404 for both), and the app starts here the next time, at the same place.
 */
export function HouseholdFrame() {
  const gid = useGroupId();
  const group = useGroup();

  useEffect(() => {
    if (group.data) writeLastGroup(gid);
  }, [gid, group.data]);

  const { pathname } = useLocation();
  useEffect(() => {
    const place = group.data && placeOf(pathname);
    if (place) writeLastPlace(place);
  }, [pathname, group.data]);

  const unknown = group.error instanceof ApiError && group.error.status === 404;
  if (!isValidGroupId(gid) || unknown) return <GroupNotFound />;
  // The household may come from the offline cache
  return queryState([group], !!group.data) ?? <Outlet />;
}
