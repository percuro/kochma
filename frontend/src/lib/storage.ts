export const LAST_GROUP_KEY = 'app:last-group';

export function readLastGroup(): number | null {
  try {
    const value = localStorage.getItem(LAST_GROUP_KEY);
    return value ? Number(value) : null;
  } catch {
    return null;
  }
}

export function writeLastGroup(id: number): void {
  try {
    localStorage.setItem(LAST_GROUP_KEY, String(id));
  } catch {
    // without storage the app simply starts in the first household
  }
}

/** The four places of a household; the app opens where it was used last. */
const PLACES = ['plan', 'recipes', 'shopping', 'pantry'] as const;
export type Place = (typeof PLACES)[number];

export const LAST_PLACE_KEY = 'app:last-place';

/** Of "/g/3/shopping/aisles" it is "shopping"; null outside the four places. */
export const placeOf = (pathname: string): Place | null =>
  PLACES.find((place) => place === /^\/g\/\d+\/([a-z]+)/.exec(pathname)?.[1]) ?? null;

export function readLastPlace(): Place {
  try {
    const value = localStorage.getItem(LAST_PLACE_KEY);
    return PLACES.find((place) => place === value) ?? 'plan';
  } catch {
    return 'plan';
  }
}

export function writeLastPlace(place: Place): void {
  try {
    localStorage.setItem(LAST_PLACE_KEY, place);
  } catch {
    // without storage the app simply starts with the plan
  }
}
