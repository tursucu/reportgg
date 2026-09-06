/**
 * Data Dragon varlıkları + statik sözlükler.
 *
 * Masaüstünde CDN proxy'miz yok; doğrudan Riot'un DDragon'ına gidiyoruz
 * (tauri.conf.json CSP'sinde `img-src` ve `connect-src` yalnız bu host'a
 * açık). Sürüm uygulama açılışında versions.json'dan çözülür; ağ yoksa
 * FALLBACK devreye girer — ekranlar ikonsuz da olsa çalışmaya devam eder.
 */

export const DD = "https://ddragon.leagueoflegends.com";
export const DD_FALLBACK = "16.16.1";

let patch = DD_FALLBACK;
export const ddPatch = () => patch;

export interface ChampMeta {
  id: string; // "Kaisa"
  key: number; // 145
  name: string; // "Kai'Sa"
  title: string;
  tags: string[];
}

let champById = new Map<string, ChampMeta>();
let champByKey = new Map<number, ChampMeta>();
let perkIcons = new Map<number, { icon: string; name: string; longDesc: string }>();
let spellIcons = new Map<number, { image: string; name: string }>();
let itemNames = new Map<number, string>();

const j = async <T>(url: string): Promise<T | null> => {
  try {
    const r = await fetch(url);
    if (!r.ok) return null;
    return (await r.json()) as T;
  } catch {
    return null;
  }
};

/** Açılışta bir kez. Başarısız olursa uygulamayı DURDURMAZ. */
export async function loadDdragon(locale = "tr_TR"): Promise<string> {
  const versions = await j<string[]>(`${DD}/api/versions.json`);
  if (versions?.length) patch = versions[0];

  const [champs, runes, spells, items] = await Promise.all([
    j<{ data: Record<string, { id: string; key: string; name: string; title: string; tags: string[] }> }>(
      `${DD}/cdn/${patch}/data/${locale}/champion.json`,
    ),
    j<
      {
        id: number;
        icon: string;
        name: string;
        slots: { runes: { id: number; icon: string; name: string; longDesc: string }[] }[];
      }[]
    >(`${DD}/cdn/${patch}/data/${locale}/runesReforged.json`),
    j<{ data: Record<string, { key: string; name: string; image: { full: string } }> }>(
      `${DD}/cdn/${patch}/data/${locale}/summoner.json`,
    ),
    j<{ data: Record<string, { name: string }> }>(`${DD}/cdn/${patch}/data/${locale}/item.json`),
  ]);

  if (champs) {
    const byId = new Map<string, ChampMeta>();
    const byKey = new Map<number, ChampMeta>();
    for (const [id, c] of Object.entries(champs.data)) {
      // DDragon'da `Jade_*` gibi mod girdileri var — gerçek şampiyon id'sinde
      // alt çizgi olmaz (frontend `isRealChampionId` ile aynı kural).
      if (id.includes("_")) continue;
      const meta: ChampMeta = {
        id: c.id,
        key: Number(c.key),
        name: c.name,
        title: c.title,
        tags: c.tags ?? [],
      };
      byId.set(id, meta);
      byKey.set(meta.key, meta);
    }
    champById = byId;
    champByKey = byKey;
  }

  if (runes) {
    const m = new Map<number, { icon: string; name: string; longDesc: string }>();
    for (const tree of runes) {
      m.set(tree.id, { icon: tree.icon, name: tree.name, longDesc: "" });
      for (const slot of tree.slots) {
        for (const r of slot.runes) {
          m.set(r.id, { icon: r.icon, name: r.name, longDesc: r.longDesc ?? "" });
        }
      }
    }
    perkIcons = m;
  }

  if (spells) {
    const m = new Map<number, { image: string; name: string }>();
    for (const s of Object.values(spells.data)) {
      m.set(Number(s.key), { image: s.image.full, name: s.name });
    }
    spellIcons = m;
  }

  if (items) {
    const m = new Map<number, string>();
    for (const [id, it] of Object.entries(items.data)) m.set(Number(id), it.name);
    itemNames = m;
  }

  return patch;
}

/* ---------------------------------------------------------------- URL'ler */

export const championIcon = (id: string) => `${DD}/cdn/${patch}/img/champion/${id}.png`;
export const championSplash = (id: string) => `${DD}/cdn/img/champion/splash/${id}_0.jpg`;
export const championLoading = (id: string) => `${DD}/cdn/img/champion/loading/${id}_0.jpg`;
export const itemIcon = (id: number) => `${DD}/cdn/${patch}/img/item/${id}.png`;
export const profileIcon = (id: number) => `${DD}/cdn/${patch}/img/profileicon/${id}.png`;
export const perkIcon = (id: number) => {
  const p = perkIcons.get(id);
  return p ? `${DD}/cdn/img/${p.icon}` : "";
};
export const spellIcon = (id: number) => {
  const s = spellIcons.get(id);
  return s ? `${DD}/cdn/${patch}/img/spell/${s.image}` : "";
};
/** Stat shard ikonları perk-images altında; id → dosya eşlemesi sabit. */
const SHARD_FILES: Record<number, string> = {
  5001: "StatModsHealthScalingIcon.png",
  5002: "StatModsArmorIcon.png",
  5003: "StatModsMagicResIcon.png",
  5005: "StatModsAttackSpeedIcon.png",
  5007: "StatModsCDRScalingIcon.png",
  5008: "StatModsAdaptiveForceIcon.png",
  5010: "StatModsMovementSpeedIcon.png",
  5011: "StatModsHealthPlusIcon.png",
  5013: "StatModsTenacityIcon.png",
};
export const shardIcon = (id: number) => {
  const f = SHARD_FILES[id];
  return f ? `${DD}/cdn/img/perk-images/StatMods/${f}` : "";
};

export const rankEmblem = (tier: string) => `/ranks/${tier.toLowerCase()}.png`;

/* --------------------------------------------------------------- adlandırma */

export const champMeta = (id: string) => champById.get(id);
export const champMetaByKey = (key: number) => champByKey.get(key);
/** "Kaisa" → "Kai'Sa"; sözlük yüklenmediyse ham id. */
export const champName = (id: string) => champById.get(id)?.name ?? id;
export const perkName = (id: number) => perkIcons.get(id)?.name ?? String(id);
export const spellName = (id: number) => spellIcons.get(id)?.name ?? String(id);
export const itemName = (id: number) => itemNames.get(id) ?? `Eşya ${id}`;
export const allChampions = () => Array.from(champById.values());
