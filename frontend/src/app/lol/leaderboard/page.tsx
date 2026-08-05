import type { Metadata } from "next";
import { hreflangAlternates } from "@/lib/locales";
import { requestLang } from "@/lib/i18nServer";
import { seoFor } from "@/lib/seoStrings";
import { fillSeo, seoFacts } from "@/lib/seoFacts";
import LeaderboardClient from "./LeaderboardClient";
import { serverOp } from "@/lib/serverGql";
import type { LeaderboardRow } from "@/lib/graphql";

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
    alternates: { canonical: "/lol/leaderboard", languages: hreflangAlternates("/lol/leaderboard") },
    openGraph: { title, description, url: "/lol/leaderboard", type: "website" },
  };
}

export default async function Page() {
  const data = await serverOp<{ leaderboard: LeaderboardRow[] }>("leaderboardTop", {
    r: "euw",
    n: 100,
  });
  return <LeaderboardClient initial={data?.leaderboard ?? null} />;
}
