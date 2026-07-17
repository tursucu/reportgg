import type { Metadata } from "next";
import { hreflangAlternates } from "@/lib/locales";
import ChampionsClient from "./ChampionsClient";
import { serverOp } from "@/lib/serverGql";
import type { ChampionStatsPage } from "@/lib/champstats";

// Şampiyon istatistikleri: ilk yük sunucudan (SSR/SEO) — default filtrelerle
// (GLOBAL, tüm tier'lar, güncel patch). Filtre değişimleri istemcide.

export const metadata: Metadata = {
  title: "LoL Şampiyon İstatistikleri — Winrate, Pickrate, Ban | report.gg",
  description:
    "League of Legends şampiyon istatistikleri: kazanma oranları, seçilme ve yasaklanma oranları, KDA ve dakika başına metrikler — güncel patch, tüm bölgeler.",
  alternates: { canonical: "/lol/champions", languages: hreflangAlternates("/lol/champions") },
};

export default async function Page() {
  const initial = await serverOp<{ patches: string[]; championStats: ChampionStatsPage }>(
    "championStatsPage",
    { tier: "ALL", patch: null, region: "GLOBAL" },
  );
  return <ChampionsClient initial={initial} />;
}
