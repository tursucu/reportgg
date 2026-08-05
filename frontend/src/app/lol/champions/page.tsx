import type { Metadata } from "next";
import { hreflangAlternates } from "@/lib/locales";
import { requestLang } from "@/lib/i18nServer";
import { seoFor } from "@/lib/seoStrings";
import ChampionsClient from "./ChampionsClient";
import { serverOp } from "@/lib/serverGql";
import type { ChampionStatsPage } from "@/lib/champstats";

// Şampiyon istatistikleri: ilk yük sunucudan (SSR/SEO) — default filtrelerle
// (GLOBAL, tüm tier'lar, güncel patch). Filtre değişimleri istemcide.

// Head istek dilinde (op.gg deseni). Öncesi TÜRKÇE sabitti — İngilizce
// aramada Türkçe başlık çıkıyordu; başlıklar da aranan terimlere göre
// yeniden yazıldı ("champion stats", "tier list", "leaderboard").
export async function generateMetadata(): Promise<Metadata> {
  const S = seoFor(await requestLang());
  const title = S.champs_t ?? "";
  const description = S.champs_d ?? "";
  return {
    title,
    description,
    alternates: { canonical: "/lol/champions", languages: hreflangAlternates("/lol/champions") },
    openGraph: { title, description, url: "/lol/champions", type: "website" },
  };
}

export default async function Page() {
  const initial = await serverOp<{ patches: string[]; championStats: ChampionStatsPage }>(
    "championStatsPage",
    { tier: "ALL", patch: null, region: "GLOBAL" },
  );
  return <ChampionsClient initial={initial} />;
}
