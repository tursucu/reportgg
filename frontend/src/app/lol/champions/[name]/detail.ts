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

/**
 * Şampiyonun bu yamada toplam dereceli maç sayısı (tüm roller).
 *
 * Boş şablon sayfa ölçütü: DDragon'da var olan ama agregatta HİÇ maçı olmayan
 * şampiyon (yeni çıkan / rework'te devre dışı) sayfası açılır ama İNDEKSLENMEZ
 * — 404 vermiyoruz çünkü lansman haftasında "X build" araması gerçek ve sayfa
 * DDragon iskeletiyle (ikon, isim) hâlâ anlamlı; veri düşünce kendiliğinden
 * indekslenebilir hale gelir. Örneklem ince ama sıfır değilse indekslenir.
 */
export function detailGames(data: DetailPageData | null): number {
  return data?.championDetail?.roles?.reduce((s, r) => s + r.games, 0) ?? 0;
}

/** Veri yoksa noindex (ince şablon sayfa arama sonuçlarına girmesin). */
export function thinRobots(games: number) {
  return games > 0 ? undefined : { index: false, follow: true };
}
