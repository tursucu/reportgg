import { cache } from "react";
import { serverOp } from "@/lib/serverGql";
import type { ChampionDetail, ChampionStat } from "@/lib/champstats";

// Ana build sayfası + facet alt sayfaları (counters/runes/items/skills) aynı
// championDetail sorgusunu paylaşır — cache() sayesinde metadata ve render
// tek fetch kullanır, facet'ler ekstra backend yükü getirmez.

export const LANE_ROLE: Record<string, string> = {
  top: "TOP",
  jungle: "JUNGLE",
  mid: "MIDDLE",
  adc: "BOTTOM",
  support: "UTILITY",
};

export type LaneParam = "all" | "top" | "jungle" | "mid" | "adc" | "support";

export interface DetailPageData {
  patches: string[];
  championDetail: ChampionDetail;
  championStats: { items: ChampionStat[] };
}

export const fetchDetail = cache(async (champId: string, role: string | null, patch: string | null = null) =>
  serverOp<DetailPageData>("championDetailPage", {
    champ: champId,
    tier: "ALL",
    patch,
    region: "GLOBAL",
    role,
  }),
);
