/** Data Dragon / Community Dragon asset URL helpers. */
import { localeDef } from "./locales";

// DDragon sürümü ARTIK ELLE PİNLİ DEĞİL (2026-08-02). Locke olayında pin
// 16.13.1'de unutulunca yeni şampiyonun sayfası ve sitemap girdisi hiç
// oluşmamıştı; aynı şey 16.14.1 pini ile tekrarlıyordu (canlı 16.15.1).
// Sürüm sunucuda versions.json'dan günlük çözülür (lib/ddVersion.ts), layout
// hem sunucu modül değişkenini set eder hem window.__DD_PATCH'i basar —
// istemci yardımcıları çağrı ANINDA okur, sunucu/istemci URL'leri aynı olur.
// Buradaki değer yalnız AĞ ERİŞİLEMEZSE kullanılan emniyet ağıdır.
export const DD_FALLBACK_PATCH = "16.15.1";

let serverPatch = DD_FALLBACK_PATCH;

declare global {
  interface Window {
    __DD_PATCH?: string;
  }
}

/** Geçerli DDragon sürümü — her varlık URL'i bunu çağrı anında okur. */
export function ddPatch(): string {
  if (typeof window !== "undefined") return window.__DD_PATCH ?? DD_FALLBACK_PATCH;
  return serverPatch;
}

/** Sunucu tarafında çözülen sürümü yerleştirir (layout'tan çağrılır). */
export function setDdPatch(v: string): void {
  if (v) serverPatch = v;
}

// Varlıklar KENDİ altyapımızdan servis edilir.
//
// NEXT_PUBLIC_CDN_URL doluysa (prod: https://cdn.report.gg) varlık alan adı
// kullanılır — tarayıcı ana alan adının çerezlerini görsel isteklerine
// eklemez ve bağlantılar sayfa isteklerinden ayrı havuzda açılır. Boşsa
// ana alan adı altındaki /dd yoluna düşer (dev + CDN kaydı hazır değilken).
//
// Build zamanı sabit olması bilinçli: sunucu render'ı ile istemci hidrasyonu
// AYNI src'yi üretmeli, aksi halde React uyuşmazlık verir.
const CDN = process.env.NEXT_PUBLIC_CDN_URL ?? "";
const ASSET_BASE = CDN || "/dd";
// Depodaki kendi varlıklarımız (public/ranks, public/classic): CDN varsa
// oradan, yoksa ana alan adından göreli. /dd ağacı DEĞİL — aynalanan bir
// üçüncü taraf kaynağı değiller, proxy bu önekleri rewrite etmeden geçirir.
const STATIC_BASE = CDN || "";

const DD = () => `${ASSET_BASE}/${ddPatch()}`;

// Veri dosyaları fetch ile çekilir (render edilmez): CDN yoksa sunucuda
// göreli yol çözülemeyeceğinden orada doğrudan Riot CDN'ine gidilir.
const DD_DATA = () =>
  CDN
    ? `${CDN}/${ddPatch()}`
    : typeof window === "undefined"
      ? `https://ddragon.leagueoflegends.com/cdn/${ddPatch()}`
      : `/dd/${ddPatch()}`;

/** Yamasız varlıklar (splash, perk-images) — blog/rün ikonları kullanır. */
export const assetBase = () => ASSET_BASE;

export const championIcon = (name: string) => `${DD()}/img/champion/${name}.png`;

// Splash art (yamasız yol). OG kartı bunu SUNUCUDA fetch ettiği için mutlak
// URL şart — göreli "/dd/..." çözülemez. CDN yoksa doğrudan Riot CDN'i
// (DD_DATA ile aynı mantık).
export const championSplash = (name: string) =>
  `${CDN || (typeof window === "undefined" ? "https://ddragon.leagueoflegends.com/cdn" : "/dd")}` +
  `/img/champion/splash/${name}_0.jpg`;
export const profileIcon = (id: number) => `${DD()}/img/profileicon/${id}.png`;
export const itemIcon = (id: number) => `${DD()}/img/item/${id}.png`;

/** Full emblems bundled from the design handoff (public/ranks). */
export const rankCrest = (tier: string) => `${STATIC_BASE}/ranks/${tier.toLowerCase()}.png`;

// Mini crest'ler DDragon'da yok; Community Dragon'dan aynalanır. Doğrudan
// raw.communitydragon.org'a gitmek her skorbord satırında üçüncü taraf
// DNS+TLS el sıkışması demekti — /cdragon ad alanı aynı CDN'den servis eder.
export const miniCrest = (tier: string) =>
  `${ASSET_BASE}/cdragon/latest/plugins/rcp-fe-lol-static-assets/global/default/images/ranked-mini-crests/${tier.toLowerCase()}.svg`;

/** Depodaki statik varlık yolu (public/ altında) — CDN varsa oradan. */
export const staticAsset = (path: string) => `${STATIC_BASE}${path}`;

/** Deterministic fallback color behind champion portraits (from the prototype). */
export function nameColor(name: string): string {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) % 360;
  return `hsl(${h}, 32%, 52%)`;
}

/** Queue id → display name. */
export function queueName(queueId: number, lang: string): string {
  const map: Record<number, [string, string]> = {
    420: ["Ranked Solo", "Dereceli Solo"],
    440: ["Ranked Flex", "Dereceli Esnek"],
    400: ["Normal Draft", "Normal Seçmeli"],
    430: ["Normal Blind", "Normal Kör Seçim"],
    450: ["ARAM", "ARAM"],
    490: ["Quickplay", "Hızlı Oyun"],
    1700: ["Arena", "Arena"],
    1750: ["Arena", "Arena"],
    900: ["URF", "URF"],
  };
  const entry = map[queueId];
  return entry ? entry[lang === "tr" ? 1 : 0] : lang === "tr" ? "Özel" : "Custom";
}

/** "3 hours ago" style relative time. */
export function timeAgo(ts: number, lang: string): string {
  const rtf = new Intl.RelativeTimeFormat(lang, { numeric: "always" });
  const diffSec = (ts - Date.now()) / 1000;
  const abs = Math.abs(diffSec);
  if (abs < 60) return lang === "tr" ? "az önce" : "just now";
  if (abs < 3600) return rtf.format(Math.round(diffSec / 60), "minute");
  if (abs < 86400) return rtf.format(Math.round(diffSec / 3600), "hour");
  return rtf.format(Math.round(diffSec / 86400), "day");
}

export function fmtDuration(sec: number): string {
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
}

/** DDragon champion id → display name (special cases + camelCase split). */
const CHAMP_DISPLAY: Record<string, string> = {
  Kaisa: "Kai'Sa",
  Khazix: "Kha'Zix",
  Velkoz: "Vel'Koz",
  RekSai: "Rek'Sai",
  KogMaw: "Kog'Maw",
  Chogath: "Cho'Gath",
  DrMundo: "Dr. Mundo",
  JarvanIV: "Jarvan IV",
  Leblanc: "LeBlanc",
  Belveth: "Bel'Veth",
  KSante: "K'Sante",
  MonkeyKing: "Wukong",
  Nunu: "Nunu & Willump",
  Renata: "Renata Glasc",
};

/**
 * DDragon champion.json GERÇEK şampiyon olmayan girdiler de taşır: 16.15.1'de
 * 233 girdinin 60'ı `Jade_Ahri` gibi mod/etkinlik varyantı (16.14.1'de 173
 * girdi vardı). Sürüm otomatik çözülmeye başlayınca bunlar sitemap'e ve
 * şampiyon listelerine sızardı — gerçek id'lerde alt çizgi yoktur.
 */
export function isRealChampionId(id: string): boolean {
  return !id.includes("_");
}

export function championDisplayName(id: string): string {
  return CHAMP_DISPLAY[id] ?? id.replace(/([a-z])([A-Z])/g, "$1 $2");
}

/** Summoner spell id → DDragon asset key. */
const SPELL_KEY: Record<number, string> = {
  1: "SummonerBoost",
  3: "SummonerExhaust",
  4: "SummonerFlash",
  6: "SummonerHaste",
  7: "SummonerHeal",
  11: "SummonerSmite",
  12: "SummonerTeleport",
  14: "SummonerDot",
  21: "SummonerBarrier",
  32: "SummonerSnowball",
};

const SPELL_NAME: Record<number, string> = {
  1: "Cleanse",
  3: "Exhaust",
  4: "Flash",
  6: "Ghost",
  7: "Heal",
  11: "Smite",
  12: "Teleport",
  14: "Ignite",
  21: "Barrier",
  32: "Mark",
};

export const spellName = (id: number) => SPELL_NAME[id] ?? `Spell ${id}`;
export const spellIcon = (id: number): string | null =>
  SPELL_KEY[id] ? `${DD()}/img/spell/${SPELL_KEY[id]}.png` : null;

/** Rune assets — id → name + icon path (from DDragon runesReforged.json 16.13.1). */
const RUNE_IMG = `${ASSET_BASE}/img/`;

const KEYSTONE: Record<number, [string, string]> = {
  8005: ["Press the Attack", "Styles/Precision/PressTheAttack/PressTheAttack.png"],
  8008: ["Lethal Tempo", "Styles/Precision/LethalTempo/LethalTempoTemp.png"],
  8021: ["Fleet Footwork", "Styles/Precision/FleetFootwork/FleetFootwork.png"],
  8010: ["Conqueror", "Styles/Precision/Conqueror/Conqueror.png"],
  8112: ["Electrocute", "Styles/Domination/Electrocute/Electrocute.png"],
  8128: ["Dark Harvest", "Styles/Domination/DarkHarvest/DarkHarvest.png"],
  9923: ["Hail of Blades", "Styles/Domination/HailOfBlades/HailOfBlades.png"],
  8214: ["Summon Aery", "Styles/Sorcery/SummonAery/SummonAery.png"],
  8229: ["Arcane Comet", "Styles/Sorcery/ArcaneComet/ArcaneComet.png"],
  8230: ["Stormraider's Surge", "Styles/Sorcery/PhaseRush/StormraidersSurgeRuneIcon2.png"],
  8992: ["Deathfire Touch", "Styles/Sorcery/DeathfireTouch/DEATHFIRE_TOUCH_KEYSTONE.png"],
  8437: ["Grasp of the Undying", "Styles/Resolve/GraspOfTheUndying/GraspOfTheUndying.png"],
  8439: ["Aftershock", "Styles/Resolve/VeteranAftershock/VeteranAftershock.png"],
  8465: ["Guardian", "Styles/Resolve/Guardian/Guardian.png"],
  8351: ["Glacial Augment", "Styles/Inspiration/GlacialAugment/GlacialAugment.png"],
  8360: ["Unsealed Spellbook", "Styles/Inspiration/UnsealedSpellbook/UnsealedSpellbook.png"],
  8369: ["First Strike", "Styles/Inspiration/FirstStrike/FirstStrike.png"],
};

const RUNE_STYLE: Record<number, [string, string]> = {
  8000: ["Precision", "Styles/7201_Precision.png"],
  8100: ["Domination", "Styles/7200_Domination.png"],
  8200: ["Sorcery", "Styles/7202_Sorcery.png"],
  8300: ["Inspiration", "Styles/7203_Whimsy.png"],
  8400: ["Resolve", "Styles/7204_Resolve.png"],
};

export const keystoneName = (id: number) => KEYSTONE[id]?.[0] ?? `Rune ${id}`;
export const keystoneIcon = (id: number): string | null =>
  KEYSTONE[id] ? `${RUNE_IMG}perk-images/${KEYSTONE[id][1]}` : null;
export const runeStyleName = (id: number) => RUNE_STYLE[id]?.[0] ?? `${id}`;
export const runeStyleIcon = (id: number): string | null =>
  RUNE_STYLE[id] ? `${RUNE_IMG}perk-images/${RUNE_STYLE[id][1]}` : null;

// --- runesReforged.json: tam ağaç yapısı (build workbench rün görünümü) ---

export interface RuneInfo {
  id: number;
  name: string;
  icon: string; // perk-images/... yolu
}

export interface RuneStyleTree {
  id: number; // 8000/8100/8200/8300/8400
  name: string;
  icon: string;
  slots: { runes: RuneInfo[] }[]; // slot 0 = keystone satırı
}

/** perk-images yolu → tam CDN URL'i (runesReforged/champion.json 'icon' alanları). */
export const runeAssetUrl = (icon: string) => `${RUNE_IMG}${icon}`;

const runesCache = new Map<string, Promise<RuneStyleTree[]>>();

/** Rün ağaçları, locale başına tek fetch (item.json deseniyle aynı). */
export function loadRuneTrees(lang: string): Promise<RuneStyleTree[]> {
  const locale = localeDef(lang).dd;
  // Anahtar patch'i içerir: sürüm değişince eski yamanın verisi servis edilmez.
  const key = `${ddPatch()}|${locale}`;
  let p = runesCache.get(key);
  if (!p) {
    p = fetch(`${DD_DATA()}/data/${locale}/runesReforged.json`)
      .then((r) => r.json())
      .then((j: { id: number; name: string; icon: string; slots: { runes: { id: number; name: string; icon: string }[] }[] }[]) =>
        j.map((st) => ({
          id: st.id,
          name: st.name,
          icon: st.icon,
          slots: st.slots.map((sl) => ({
            runes: sl.runes.map((rn) => ({ id: rn.id, name: rn.name, icon: rn.icon })),
          })),
        })),
      );
    runesCache.set(key, p);
  }
  return p;
}

// --- champion.json: unvan + zorluk ("Related champions" kartları) ---

export interface ChampionMeta {
  /** Lokalize şampiyon adı (arama önerileri bu alanla da eşleşir). */
  name: string;
  title: string;
  difficulty: number; // info.difficulty 0-10
}

const champMetaCache = new Map<string, Promise<Record<string, ChampionMeta>>>();

export function loadChampionMeta(lang: string): Promise<Record<string, ChampionMeta>> {
  const locale = localeDef(lang).dd;
  const key = `${ddPatch()}|${locale}`;
  let p = champMetaCache.get(key);
  if (!p) {
    p = fetch(`${DD_DATA()}/data/${locale}/champion.json`)
      .then((r) => r.json())
      .then((j: { data: Record<string, { name: string; title: string; info: { difficulty: number } }> }) => {
        const out: Record<string, ChampionMeta> = {};
        for (const [id, c] of Object.entries(j.data)) {
          if (!isRealChampionId(id)) continue;
          out[id] = { name: c.name, title: c.title, difficulty: c.info.difficulty };
        }
        return out;
      });
    champMetaCache.set(key, p);
  }
  return p;
}

/** Tier label: "EMERALD" + "II" → "Emerald II". */
export function tierLabel(tier: string, rank?: string): string {
  const t = tier.charAt(0) + tier.slice(1).toLowerCase();
  const apex = ["Master", "Grandmaster", "Challenger"].includes(t);
  return apex || !rank ? t : `${t} ${rank}`;
}

/** Tier renkleri (handoff README: rozetler + grafikler). */
export const TIER_COLORS: Record<string, string> = {
  CHALLENGER: "#B08D2E",
  GRANDMASTER: "#A34A3A",
  MASTER: "#8A5A9E",
  DIAMOND: "#5F7E8C",
  EMERALD: "#4E7A62",
  PLATINUM: "#4F8A83",
  GOLD: "#9A7A4F",
  SILVER: "#8B8578",
  BRONZE: "#8A6A50",
  IRON: "#6B6456",
};

const TIER_ORDER = [
  "IRON", "BRONZE", "SILVER", "GOLD", "PLATINUM",
  "EMERALD", "DIAMOND", "MASTER", "GRANDMASTER", "CHALLENGER",
];
const DIV_ORDER: Record<string, number> = { IV: 0, III: 1, II: 2, I: 3 };
const TIER_SHORT: Record<string, string> = {
  IRON: "Fe", BRONZE: "B", SILVER: "S", GOLD: "G", PLATINUM: "P",
  EMERALD: "E", DIAMOND: "D", MASTER: "M", GRANDMASTER: "GM", CHALLENGER: "C",
};

/** Mutlak LP ekseni: kademe 100, tier 400; Master+ divisionsız LP ile sürer. */
export function rankAbs(tier: string, division: string, lp: number): number {
  const t = TIER_ORDER.indexOf(tier);
  if (t < 0) return lp;
  if (t >= 7) return 7 * 400 + lp; // apex
  return t * 400 + (DIV_ORDER[division] ?? 0) * 100 + lp;
}

/** Kompakt kademe adı: ("EMERALD","II") → "E II"; apex → "M". */
export function compactRank(tier: string, division: string): string {
  const t = TIER_ORDER.indexOf(tier);
  const s = TIER_SHORT[tier] ?? tier.charAt(0);
  return t >= 7 ? s : `${s} ${division}`;
}

/** Koridor rozeti SVG path çiftleri (prototip lanePaths — ana + soluk katman). */
export const LANE_PATHS: Record<string, [string, string]> = {
  TOP: ["M1 1h10.2L7.6 4.6H4.6v3L1 11.2V1z", "M15 15H4.8l3.6-3.6h3v-3L15 4.8V15z"],
  JUNGLE: [
    "M8 1c2.2 3 3.6 6.4 0 14C4.4 7.4 5.8 4 8 1z",
    "M3.2 4.5c1.6 1.8 2.8 3.9 3.2 6.3-2.1-1.3-3.2-3.7-3.2-6.3zM12.8 4.5c-1.6 1.8-2.8 3.9-3.2 6.3 2.1-1.3 3.2-3.7 3.2-6.3z",
  ],
  MIDDLE: ["M1 15v-4.5L10.5 1H15v4.5L5.5 15H1z", "M1 1h6L1 7V1zM15 15H9l6-6v6z"],
  BOTTOM: ["M15 15H4.8l3.6-3.6h3v-3L15 4.8V15z", "M1 1h10.2L7.6 4.6H4.6v3L1 11.2V1z"],
  UTILITY: ["M8 1l6 2.5V8c0 3.5-2.5 6-6 7-3.5-1-6-3.5-6-7V3.5L8 1z", ""],
};

export function laneLabel(pos: string, lang: string): string {
  const map: Record<string, [string, string]> = {
    TOP: ["Top", "Üst"],
    JUNGLE: ["Jungle", "Orman"],
    MIDDLE: ["Mid", "Orta"],
    BOTTOM: ["Bot", "Alt"],
    UTILITY: ["Support", "Destek"],
  };
  const e = map[pos];
  return e ? e[lang === "tr" ? 1 : 0] : pos;
}

/** Mutlak eksen değerinden kademe sınır etiketi + tier rengi (sparkline).
 * Apex (abs ≥ 2800) tek eksende LP ile sürer — GM/C sınırı LP'den bilinemez,
 * o yüzden apex her zaman "M {lp}" olarak etiketlenir. */
export function absDivLabel(abs: number): { label: string; color: string } {
  if (abs >= 7 * 400) {
    return { label: `M ${abs - 7 * 400}`, color: TIER_COLORS.MASTER };
  }
  const t = Math.max(0, Math.floor(abs / 400));
  const tier = TIER_ORDER[t];
  const div = ["IV", "III", "II", "I"][Math.floor((abs % 400) / 100)];
  return { label: `${TIER_SHORT[tier]} ${div}`, color: TIER_COLORS[tier] };
}
