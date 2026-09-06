import { Suspense } from "react";
import type { Metadata } from "next";
import { OG_BRAND } from "@/lib/site";
import { requestLang, seoAlternates } from "@/lib/i18nServer";
import { seoFor } from "@/lib/seoStrings";
import { fillSeo, seoFacts } from "@/lib/seoFacts";
import LeaderboardClient from "./LeaderboardClient";
import { serverOp } from "@/lib/serverGql";
import type { LeaderboardRow } from "@/lib/graphql";
import RouteSpinner from "@/components/RouteSpinner";

// Head istek dilinde (op.gg deseni). Öncesi TÜRKÇE sabitti — İngilizce
// aramada Türkçe başlık çıkıyordu; başlıklar da aranan terimlere göre
// yeniden yazıldı ("champion stats", "tier list", "leaderboard").
export async function generateMetadata(): Promise<Metadata> {
  const lang = await requestLang();
  const S = seoFor(lang);
  const facts = await seoFacts(lang);
  const title = fillSeo(S.board_t ?? "", facts);
  const description = fillSeo(S.board_d ?? "", facts);
  return {
    title,
    description,
    alternates: await seoAlternates("/lol/leaderboard"),
    openGraph: { title, description, url: "/lol/leaderboard", type: "website", images: [OG_BRAND] },
  };
}

async function Content() {
  const data = await serverOp<{ leaderboard: LeaderboardRow[] }>("leaderboardTop", {
    r: "euw",
    n: 100,
  });
  return <LeaderboardClient initial={data?.leaderboard ?? null} />;
}

// loading.tsx yerine sayfa-içi Suspense: alt rota /lol/leaderboard/champions/
// [name] bilinmeyen şampiyonda gerçek 404 dönebilsin (bkz. RouteSpinner).
export default function Page() {
  return (
    <Suspense fallback={<RouteSpinner />}>
      <Content />
    </Suspense>
  );
}
