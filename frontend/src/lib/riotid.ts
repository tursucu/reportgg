/** Riot ID ("Name#TAG") parsing + URL segment helpers. */

export interface RiotId {
  name: string;
  tag: string;
}

export function parseRiotId(input: string): RiotId | null {
  const [name, tag] = input.split("#");
  if (!name?.trim() || !tag?.trim()) return null;
  return { name: name.trim(), tag: tag.trim() };
}

/** URL segment "Name-TAG" → RiotId (tag = part after the LAST dash). */
export function riotIdFromSlug(slug: string): RiotId | null {
  const decoded = decodeURIComponent(slug);
  const i = decoded.lastIndexOf("-");
  if (i <= 0 || i === decoded.length - 1) return null;
  return { name: decoded.slice(0, i), tag: decoded.slice(i + 1) };
}

export const riotIdToSlug = (id: RiotId) =>
  encodeURIComponent(`${id.name}-${id.tag}`);
