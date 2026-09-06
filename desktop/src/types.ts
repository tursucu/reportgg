// Rust tarafındaki serde modelleriyle BİREBİR (camelCase) eşleşir.
// Kaynak: src-tauri/src/state.rs, settings.rs, build_plan.rs, lcu/apply.rs

export type Connection = "disconnected" | "connected";
export type ApplyMode = "auto" | "oneClick" | "off";
export type BuildSource = "mostPopular" | "highestWinrate" | "matchupSpecific";

export interface RunePlan {
  primaryStyle: number;
  primary: number[];
  subStyle: number;
  secondary: number[];
  shards: number[];
  games: number;
  wins: number;
}

export type PlanNote =
  | { matchupUnavailable: { opponent: string | null } }
  | "roleUnknown"
  | { lowSample: { games: number } };

export interface BuildPlan {
  champion: string;
  championId: number;
  role: string | null;
  patch: string;
  tier: string;
  source: BuildSource;
  runes: RunePlan | null;
  spells: [number, number] | null;
  starterItems: number[];
  coreItems: number[];
  lateItems: [number, number[]][];
  /** Yama+tier kesitinin toplam örneklemi (şampiyona özel değil). */
  totalMatches: number;
  notes: PlanNote[];
}

export interface ApplyOutcome {
  runesPageId: number | null;
  spells: [number, number] | null;
  itemSetTitle: string | null;
  warnings: string[];
}

export interface DesktopState {
  connection: Connection;
  port: number | null;
  summoner: string | null;
  phase: string;
  queueId: number | null;
  ranked: boolean;
  champion: string | null;
  championId: number | null;
  opponent: string | null;
  role: string | null;
  locked: boolean;
  plan: BuildPlan | null;
  lastApply: ApplyOutcome | null;
  message: string | null;
  error: string | null;
}

export interface Settings {
  mode: ApplyMode;
  source: BuildSource;
  applyRunes: boolean;
  applySpells: boolean;
  applyItemSets: boolean;
  recycleRunePageWhenFull: boolean;
  rankedOnly: boolean;
  tier: string;
  region: string;
  apiUrl: string;
}

export interface LockfileProbe {
  candidates: string[];
  found: string | null;
  credentials: { pid: number; port: number; protocol: string } | null;
  error: string | null;
}

export const QUEUE_NAMES: Record<number, string> = {
  420: "Dereceli Tekli/İkili",
  440: "Dereceli Esnek",
  400: "Normal Draft",
  430: "Normal Blind",
  450: "ARAM",
  700: "Clash",
  1700: "Arena",
  1900: "URF",
};

export const ROLE_NAMES: Record<string, string> = {
  TOP: "Üst koridor",
  JUNGLE: "Orman",
  MIDDLE: "Orta koridor",
  BOTTOM: "Alt koridor",
  UTILITY: "Destek",
};

export const SPELL_NAMES: Record<number, string> = {
  1: "Temizle",
  3: "Zayıflat",
  4: "Sıçra",
  6: "Hayalet",
  7: "İyileş",
  11: "Vur",
  12: "Işınlan",
  13: "Şeffaflık",
  14: "Tutuştur",
  21: "Kalkan",
  32: "İşaret",
};
