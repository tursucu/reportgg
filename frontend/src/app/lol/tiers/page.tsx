import type { Metadata } from "next";
import { hreflangAlternates } from "@/lib/locales";
import { requestLang } from "@/lib/i18nServer";
import { seoFor } from "@/lib/seoStrings";
import { fillSeo, seoFacts } from "@/lib/seoFacts";
import TiersClient from "./TiersClient";
import { serverOp } from "@/lib/serverGql";
import type { ChampionStatsPage } from "@/lib/champstats";

// Head istek dilinde (op.gg deseni). Öncesi TÜRKÇE sabitti — İngilizce
// aramada Türkçe başlık çıkıyordu; başlıklar da aranan terimlere göre
// yeniden yazıldı ("champion stats", "tier list", "leaderboard").
export async function generateMetadata(): Promise<Metadata> {
  const lang = await requestLang();
  const S = seoFor(lang);
  const facts = await seoFacts(lang);
  const title = fillSeo(S.tiers_t ?? "", facts);
  const description = fillSeo(S.tiers_d ?? "", facts);
  return {
    title,
    description,
    alternates: { canonical: "/lol/tiers", languages: hreflangAlternates("/lol/tiers") },
    openGraph: { title, description, url: "/lol/tiers", type: "website" },
  };
}

export default async function Page() {
  const initial = await serverOp<{ patches: string[]; championStats: ChampionStatsPage }>(
    "championStatsPage",
    { tier: "ALL", patch: null, region: "GLOBAL" },
  );
  return <TiersClient initial={initial} />;
}
