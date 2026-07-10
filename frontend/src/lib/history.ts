/** Recent searches + favorites, persisted in localStorage. */

export interface SearchEntry {
  name: string;
  tag: string;
  platform: string;
}

const RECENT_KEY = "rl-recent";
const FAV_KEY = "rl-favs";
const MAX_RECENT = 8;

const key = (e: SearchEntry) =>
  `${e.platform}:${e.name.toLowerCase()}#${e.tag.toLowerCase()}`;

function read(k: string): SearchEntry[] {
  try {
    return JSON.parse(localStorage.getItem(k) ?? "[]");
  } catch {
    return [];
  }
}

export const getRecents = () => read(RECENT_KEY);
export const getFavorites = () => read(FAV_KEY);

export function addRecent(e: SearchEntry) {
  const rest = getRecents().filter((r) => key(r) !== key(e));
  localStorage.setItem(RECENT_KEY, JSON.stringify([e, ...rest].slice(0, MAX_RECENT)));
}

export function removeRecent(e: SearchEntry) {
  localStorage.setItem(
    RECENT_KEY,
    JSON.stringify(getRecents().filter((r) => key(r) !== key(e))),
  );
}

export function isFavorite(e: SearchEntry): boolean {
  return getFavorites().some((f) => key(f) === key(e));
}

export function toggleFavorite(e: SearchEntry) {
  const favs = getFavorites();
  const without = favs.filter((f) => key(f) !== key(e));
  localStorage.setItem(
    FAV_KEY,
    JSON.stringify(without.length === favs.length ? [e, ...favs] : without),
  );
}

export function removeFavorite(e: SearchEntry) {
  localStorage.setItem(
    FAV_KEY,
    JSON.stringify(getFavorites().filter((f) => key(f) !== key(e))),
  );
}
