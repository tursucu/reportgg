import { Suspense } from "react";
import type { Metadata } from "next";
import { OG_BRAND } from "@/lib/site";
import { requestLang, seoAlternates } from "@/lib/i18nServer";
import { seoFor } from "@/lib/seoStrings";
import { fillSeo, seoFacts } from "@/lib/seoFacts";
import ChampionsClient from "./ChampionsClient";
import { serverOp } from "@/lib/serverGql";
import type { ChampionStatsPage } from "@/lib/champstats";
import RouteSpinner from "@/components/RouteSpinner";

// Şampiyon istatistikleri: ilk yük sunucudan (SSR/SEO) — default filtrelerle
// (GLOBAL, tüm tier'lar, güncel patch). Filtre değişimleri istemcide.

// Head istek dilinde (op.gg deseni). Öncesi TÜRKÇE sabitti — İngilizce
// aramada Türkçe başlık çıkıyordu; başlıklar da aranan terimlere göre
// yeniden yazıldı ("champion stats", "tier list", "leaderboard").
export async function generateMetadata(): Promise<Metadata> {
  const lang = await requestLang();
  const S = seoFor(lang);
  const facts = await seoFacts(lang);
  const title = fillSeo(S.champs_t ?? "", facts);
  const description = fillSeo(S.champs_d ?? "", facts);
  return {
    title,
    description,
    alternates: await seoAlternates("/lol/champions"),
    openGraph: { title, description, url: "/lol/champions", type: "website", images: [OG_BRAND] },
  };
}

async function Content() {
  const initial = await serverOp<{ patches: string[]; championStats: ChampionStatsPage }>(
    "championStatsPage",
    { tier: "ALL", patch: null, region: "GLOBAL" },
  );
  return <ChampionsClient initial={initial} />;
}

// Yükleme iskeleti artık loading.tsx değil, sayfa-İÇİ Suspense: loading.tsx
// bu segmentin ALTINDAKİ tüm rotaları (şampiyon detayı, facet'ler, vs,
// koridor) da sarıyordu ve yanıtı erken stream'lediği için oralardaki
// notFound()/redirect() HTTP durumunu değiştiremiyordu (yumuşak-404).
// Bkz. components/RouteSpinner.tsx.
export default function Page() {
  return (
    <Suspense fallback={<RouteSpinner />}>
      <Content />
    </Suspense>
  );
}
