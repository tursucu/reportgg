/**
 * Champion aggregate stats — shared types, queries and scoring for the
 * /champions, /champions/[name] and /tiers pages.
 */

import type { Strings } from "./i18n";
import { regionByPlatform } from "./regions";

// --- API types (backend/graph/schema.graphqls) ---

export interface ChampionStat {
  champion: string;
  role: string; // TOP | JUNGLE | MIDDLE | BOTTOM | UTILITY
  games: number;
  wins: number;
  winrate: number;
  pickrate: number;
  banrate: number;
  kda: number;
  avgKills: number;
  avgDeaths: number;
  avgAssists: number;
  cspm: number;
  goldPerMin: number;
  damagePerMin: number;
  /** En düşük WR'li 3 eşleşme ("Weak against") — yalnız index sorgusunda dolu. */
  counters?: MatchupStat[];
}

export interface ChampionStatsPage {
  patch: string;
  tier: string;
  totalMatches: number;
  /** Agregatların en son ilerlediği an (RFC3339); null = henüz veri yok. */
  updatedAt: string | null;
  items: ChampionStat[];
}

export interface ItemCount {
  itemId: number;
  games: number;
  wins: number;
}

export interface RuneCount {
  keystone: number;
  subStyle: number;
  games: number;
  wins: number;
}

export interface SpellPair {
  spell1: number;
  spell2: number;
  games: number;
  wins: number;
}

export interface MatchupStat {
  opponent: string;
  role: string;
  games: number;
  wins: number;
  winrate: number;
}

export interface PerkCount {
  perk: number;
  games: number;
  wins: number;
}

export interface BuildCount {
  items: number[]; // çekirdek üçlü (id sıralı)
  games: number;
  wins: number;
}

export interface ChampionPlayer {
  puuid: string;
  gameName: string;
  tagLine: string;
  region: string;
  tier: string | null;
  games: number;
  wins: number;
  winrate: number;
}

// --- timeline türevleri (ability order + item timing + sıralı buildler) ---

export interface SkillLevelCount {
  level: number; // 1-18
  slot: number; // 1=Q 2=W 3=E 4=R
  games: number;
}

export interface MaxOrderCount {
  slots: number[]; // ör. [1,2,3] = Q→W→E
  games: number;
}

export interface ItemTiming {
  itemId: number;
  count: number;
  avgSec: number; // ilk satın alımın ortalama saniyesi
}

export interface SlotItemCount {
  slot: number; // 4 | 5 | 6
  itemId: number;
  games: number;
  wins: number;
}

export interface ChampionDetail {
  champion: string;
  patch: string;
  tier: string;
  totalMatches: number;
  roles: ChampionStat[];
  items: ItemCount[];
  runes: RuneCount[];
  spells: SpellPair[];
  perks: PerkCount[];
  builds: BuildCount[];
  matchups: MatchupStat[];
  topPlayers: ChampionPlayer[];
  /** Timeline'ı katlanmış maç sayısı — skill/timing alanlarının paydası. */
  timelineGames: number;
  skillLevels: SkillLevelCount[];
  maxOrders: MaxOrderCount[];
  starterItems: ItemCount[];
  itemTimings: ItemTiming[];
  /** Satın alma SIRALI çekirdek üçlüler (builds'in aksine sıra korunur). */
  buildOrders: BuildCount[];
  /** 4./5./6. eşya seçenekleri (slot başına games desc). */
  itemSlots: SlotItemCount[];
}

// Sorgu gövdeleri lib/gqlOps.server.ts kayıt defterine taşındı (SSR + op proxy).

// --- tier bucket options ---

/** op.gg paritesi: All + tekil tier'lar + "+"'lı kümeler (backend tekil
 * tier'ı tam eşleşmeyle, kümeleri tierSets ile karşılar). */
export const TIER_OPTIONS = [
  "ALL",
  "CHALLENGER",
  "GRANDMASTER",
  "MASTER+",
  "MASTER",
  "DIAMOND+",
  "DIAMOND",
  "EMERALD+",
  "EMERALD",
  "PLATINUM+",
  "PLATINUM",
  "GOLD+",
  "GOLD",
  "SILVER",
  "BRONZE",
  "IRON",
] as const;

export function tierOptionLabel(t: string, L: Strings): string {
  if (t === "ALL") return L.allRanks;
  const base = t.replace("+", "");
  return base.charAt(0) + base.slice(1).toLowerCase() + " +";
}

// --- region bucket options (platform ids must match riot.Platform) ---

/** Short codes for platforms not covered by lib/regions.ts. */
const REGION_CODE: Record<string, string> = {
  br1: "BR",
  la1: "LAN",
  la2: "LAS",
  oc1: "OCE",
  ru: "RU",
  me1: "MENA",
  sg2: "SEA",
  tw2: "TW",
  vn2: "VN",
};

export const REGION_OPTIONS = [
  "GLOBAL",
  "tr1",
  "euw1",
  "eun1",
  "na1",
  "kr",
  "jp1",
  "br1",
  "la1",
  "la2",
  "oc1",
  "ru",
  "me1",
  "sg2",
  "tw2",
  "vn2",
] as const;

export function regionOptionLabel(r: string, L: Strings): string {
  if (r === "GLOBAL") return L.regionGlobal;
  return regionByPlatform(r)?.code ?? REGION_CODE[r] ?? r.toUpperCase();
}

// --- lanes (icon paths from the Riftline prototype's buildLaneTabs) ---

export type LaneId = "all" | "top" | "jungle" | "mid" | "adc" | "support";

export const LANES: { id: LaneId; role: string | null; p1: string; p2: string }[] = [
  { id: "all", role: null, p1: "M2 2h5.2v5.2H2zM8.8 2H14v5.2H8.8zM2 8.8h5.2V14H2zM8.8 8.8H14V14H8.8z", p2: "" },
  { id: "top", role: "TOP", p1: "M1 1h10.2L7.6 4.6H4.6v3L1 11.2V1z", p2: "M15 15H4.8l3.6-3.6h3v-3L15 4.8V15z" },
  { id: "jungle", role: "JUNGLE", p1: "M8 1c2.2 3 3.6 6.4 0 14C4.4 7.4 5.8 4 8 1z", p2: "M3.2 4.5c1.6 1.8 2.8 3.9 3.2 6.3-2.1-1.3-3.2-3.7-3.2-6.3zM12.8 4.5c-1.6 1.8-2.8 3.9-3.2 6.3 2.1-1.3 3.2-3.7 3.2-6.3z" },
  { id: "mid", role: "MIDDLE", p1: "M1 15v-4.5L10.5 1H15v4.5L5.5 15H1z", p2: "M1 1h6L1 7V1zM15 15H9l6-6v6z" },
  { id: "adc", role: "BOTTOM", p1: "M15 15H4.8l3.6-3.6h3v-3L15 4.8V15z", p2: "M1 1h10.2L7.6 4.6H4.6v3L1 11.2V1z" },
  { id: "support", role: "UTILITY", p1: "M8 1l6 2.5V8c0 3.5-2.5 6-6 7-3.5-1-6-3.5-6-7V3.5L8 1z", p2: "" },
];

export function laneOfRole(role: string): LaneId {
  const lane = LANES.find((l) => l.role === role);
  return lane ? lane.id : "mid";
}

export function laneLabel(id: LaneId, L: Strings): string {
  const map: Record<LaneId, string> = {
    all: L.laneAll,
    top: L.laneTop,
    jungle: L.laneJg,
    mid: L.laneMid,
    adc: L.laneAdc,
    support: L.laneSup,
  };
  return map[id];
}

// --- composite score → S/A/B/C/D bands ---

/** Winrate weighted by presence: (wr-50)*2 + log10(pick+1)*10. */
export function scoreOf(s: Pick<ChampionStat, "winrate" | "pickrate">): number {
  return (s.winrate - 50) * 2 + Math.log10(s.pickrate + 1) * 10;
}

export type TierBand = "S" | "A" | "B" | "C" | "D";

/** Absolute bands so the index, tier list and detail page always agree. */
export function bandOf(score: number): TierBand {
  if (score >= 13) return "S";
  if (score >= 8) return "A";
  if (score >= 4) return "B";
  if (score >= 0) return "C";
  return "D";
}

/** Band badge colors (S/A/B from the prototype; C/D from its palette). */
export const BAND_BG: Record<TierBand, string> = {
  S: "#BC5A3C",
  A: "#9A7A4F",
  B: "#8B8578",
  C: "#5F7E8C",
  D: "#6E675A",
};

/** Rows below this many games are noise, not stats. */
export function minGames(totalMatches: number): number {
  return totalMatches >= 2000 ? 10 : 3;
}

export const fmt1 = (n: number) => n.toFixed(1);
export const fmt2 = (n: number) => n.toFixed(2);

/** Winrate text color token, mirroring the prototype's wrc logic. */
export function wrColor(wr: number): string {
  return wr >= 52 ? "var(--win)" : wr < 50 ? "var(--loss)" : "var(--sub)";
}

// --- "Recent champions" chips (arama fokus paneli; localStorage) ---

const RECENT_KEY = "reportgg-recent-champs";

export function recentChampions(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    return Array.isArray(v) ? v.filter((x) => typeof x === "string").slice(0, 8) : [];
  } catch {
    return [];
  }
}

/** Şampiyon detayı ziyaretinde çağrılır; en yeni başa, 8 kayıt tavanı. */
export function pushRecentChampion(id: string) {
  if (typeof window === "undefined") return;
  const list = [id, ...recentChampions().filter((c) => c !== id)].slice(0, 8);
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(list));
  } catch {
    /* private mode vs. — kritik değil */
  }
}
