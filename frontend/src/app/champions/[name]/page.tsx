import { cache } from "react";
import type { Metadata } from "next";
import ChampionDetailClient from "./ChampionDetailClient";
import { serverOp } from "@/lib/serverGql";
import type { ChampionDetail, ChampionStat } from "@/lib/champstats";
import { championDisplayName, championIcon } from "@/lib/ddragon";
import { SITE_URL } from "@/lib/site";

const LANE_ROLE: Record<string, string> = {
  top: "TOP",
  jungle: "JUNGLE",
  mid: "MIDDLE",
  adc: "BOTTOM",
  support: "UTILITY",
};

const fetchDetail = cache(async (champId: string, role: string | null) =>
  serverOp<{
    patches: string[];
    championDetail: ChampionDetail;
    championStats: { items: ChampionStat[] };
  }>("championDetailPage", {
    champ: champId,
    tier: "ALL",
    patch: null,
    region: "GLOBAL",
    role,
  }),
);

export async function generateMetadata({
  params,
}: {
  params: Promise<{ name: string }>;
}): Promise<Metadata> {
  const { name } = await params;
  const champId = decodeURIComponent(name);
  const display = championDisplayName(champId);

  // fetchDetail React cache()'li: sayfa render'ıyla aynı veriyi paylaşır —
  // title/description'a gerçek patch + WR + örneklem girer ("ahri build"
  // aramasında canlı sayılarla listelenmek CTR'ı ve tazelik sinyalini yükseltir).
  // Metadata rol-bağımsız (canonical hep temel şampiyon URL'i).
  const data = await fetchDetail(champId, null);
  const detail = data?.championDetail;
  const primary = detail?.roles?.[0];
  const patch = detail?.patch ?? "";
  const games = detail?.roles?.reduce((s, r) => s + r.games, 0) ?? 0;

  const title = patch
    ? `${display} Build, Rünler ve Counterlar — LoL ${patch} | report.gg`
    : `${display} Build, Rünler ve Counterlar | report.gg`;
  const description = primary
    ? `${display} için Patch ${patch} en iyi build: eşya sırası, rün dizilimi, yetenek sırası, sihirdar büyüleri ve counterlar. ${games.toLocaleString(
        "tr-TR",
      )} maç analizinde %${primary.winrate.toFixed(1)} kazanma oranı.`
    : `${display} için güncel patch istatistikleri: en iyi buildler, rün dizilimleri, yetenek sırası, sihirdar büyüleri ve zorlu rakipler (counterlar).`;

  return {
    title,
    description,
    keywords: [
      `${display} build`,
      `${display} rün`,
      `${display} runes`,
      `${display} counter`,
      `${display} skill order`,
      "lol build",
      `lol ${patch}`,
    ],
    alternates: { canonical: `/champions/${champId}` },
    openGraph: {
      title,
      description,
      url: `/champions/${champId}`,
      images: [{ url: championIcon(champId), width: 120, height: 120, alt: display }],
    },
    twitter: { card: "summary", title, description, images: [championIcon(champId)] },
  };
}

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ name: string }>;
  searchParams: Promise<{ lane?: string }>;
}) {
  const { name } = await params;
  const { lane } = await searchParams;
  const champId = decodeURIComponent(name);
  const laneId = lane && lane in LANE_ROLE ? lane : "all";
  const initial = await fetchDetail(champId, LANE_ROLE[laneId] ?? null);
  const display = championDisplayName(champId);

  // BreadcrumbList: Google sonuçlarında "report.gg › Champions › Ahri" izi.
  const breadcrumbJsonLd = JSON.stringify({
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Champions", item: `${SITE_URL}/champions` },
      { "@type": "ListItem", position: 2, name: display, item: `${SITE_URL}/champions/${champId}` },
    ],
  });

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: breadcrumbJsonLd }} />
      <ChampionDetailClient
        key={name}
        name={name}
        initial={initial}
        initialLane={laneId as "all" | "top" | "jungle" | "mid" | "adc" | "support"}
      />
    </>
  );
}
