import { useState } from 'react';
import type { Me } from '../lib/types';
import { useSession } from './useSession';

/** The household picked, as long as it is one of the person's; otherwise their first one. */
export function chosenGroup(groups: Me['groups'], picked: number | null): number {
  return (groups.find((group) => group.id === picked) ?? groups[0])?.id ?? 0;
}

/**
 * Which household a key is for. Looked up anew each time: when the page opens, the list may still be
 * the one of the last visit (offline-cache), from before the household was made.
 */
export function useGroupChoice(first: () => number | null = () => null): [number, (id: number) => void] {
  const { groups } = useSession();
  const [picked, setPicked] = useState(first);
  return [chosenGroup(groups, picked), setPicked];
}
